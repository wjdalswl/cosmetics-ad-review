'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { selectLabel, selectDomainLabels, selectAssignees, syncMetadata } = require('../.github/scripts/metadata.cjs');

test('explicit title type takes priority over body keywords', () => {
  assert.equal(selectLabel({ title: '[Feat] OCR 기능 구현하기', body: '테스트 추가와 오류 수정' }), 'Feat ✨');
  assert.equal(selectLabel({ title: '[Fix] 인용 페이지 고치기', files: ['docs/guide.md'] }), 'Fix 🐛');
});

test('blank template comments and headings do not cause labels', () => {
  assert.equal(selectLabel({ title: '검토 요청', body: '<!-- 예시: [Fix] 오류 수정하기 -->\n## 검증\n## 테스트\n- [ ] 작업\n> 테스트 추가 예시' }), undefined);
});

test('GitHub null bodies are treated as empty content', () => {
  assert.equal(selectLabel({ title: '검토 요청', body: null }), undefined);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', body: null }), ['wjdalswl']);
});

test('content classification and conservative path fallback work', () => {
  assert.equal(selectLabel({ title: '보고서 검색 기능 추가하기' }), 'Feat ✨');
  assert.equal(selectLabel({ title: '인용 오류 수정하기' }), 'Fix 🐛');
  assert.equal(selectLabel({ files: ['docs/architecture.md', 'README.md'] }), 'Docs 📃');
  assert.equal(selectLabel({ files: ['tests/ocr.test.ts', 'evals/dev/case.json'] }), 'Test ✅');
  assert.equal(selectLabel({ files: ['src/retrieval/search.ts', 'docs/api.md'] }), undefined);
});

test('Java test paths infer Test while title types keep priority', () => {
  const files = [
    'src/test/java/io/github/cosmeticsadreview/adreview/ClaimExtractorTest.java',
    'src/test/java/io/github/cosmeticsadreview/retrieval/SearchTest.java',
  ];
  assert.equal(selectLabel({ files }), 'Test ✅');
  assert.equal(selectLabel({ files: [...files, 'tests/metadata.test.cjs'] }), 'Test ✅');
  assert.equal(selectLabel({ title: '[Fix] 인용 페이지 수정하기', files }), 'Fix 🐛');
  assert.equal(selectLabel({ title: '초기 환경 구성하기', files }), 'Setting ⚙️');
  assert.equal(selectLabel({ files: [...files, 'src/main/java/io/github/cosmeticsadreview/retrieval/Search.java'] }), undefined);
});

test('explicit teammate assignment precedes valid branch role and author', () => {
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', body: '담당: B', branch: '#12/a-ad-ocr' }), ['sunnny619']);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', body: '담당: @sunnny619' }), ['sunnny619']);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', branch: '#12/b-document-parser' }), ['sunnny619']);
  assert.deepEqual(selectAssignees({ author: 'sunnny619', branch: '#13/a-ad-ocr' }), ['wjdalswl']);
  assert.deepEqual(selectAssignees({ author: 'sunnny619', branch: 'main' }), ['sunnny619']);
});

test('existing assignees and non-team/fork authors are not reassigned', () => {
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', body: '담당: B', assignees: [{ login: 'wjdalswl' }] }), []);
  assert.deepEqual(selectAssignees({ author: 'outsider', body: '담당: B' }), []);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', authorType: 'Bot', body: '담당: B' }), []);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', isFork: true, body: '담당: B' }), []);
});

test('invalid role branches and commented assignments cannot choose another user', () => {
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', branch: '#0/b-parser' }), ['wjdalswl']);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', branch: '#1/b-parser;echo' }), ['wjdalswl']);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', body: '<!-- 담당: B -->' }), ['wjdalswl']);
  assert.deepEqual(selectAssignees({ author: 'wjdalswl', body: '담당: @outsider' }), ['wjdalswl']);
});

test('sync changes only type labels and preserves area labels and an existing assignee', async () => {
  const calls = [];
  const github = { rest: { issues: {
    get: async () => ({ data: { number: 7, title: '[Fix] OCR 오류 수정하기', labels: [{ name: 'Feat ✨' }, { name: 'ocr' }, { name: 'ad-review' }], assignees: [{ login: 'sunnny619' }], user: { login: 'wjdalswl', type: 'User' } } }),
    addLabels: async (input) => calls.push(['addLabels', input.labels]),
    removeLabel: async (input) => calls.push(['removeLabel', input.name]),
    addAssignees: async (input) => calls.push(['addAssignees', input.assignees]),
  } } };
  await syncMetadata({ github, context: { repo: { owner: 'wjdalswl', repo: 'cosmetics-ad-review' }, payload: { issue: { number: 7 } } }, core: { info() {} } });
  assert.deepEqual(calls, [['addLabels', ['Fix 🐛']], ['removeLabel', 'Feat ✨']]);
});

test('only opened events auto-assign; edits and reopening preserve an empty list', async () => {
  for (const action of ['opened', 'edited', 'reopened', 'synchronize', 'ready_for_review']) {
    const calls = [];
    const github = { rest: { issues: {
      get: async () => ({ data: { number: 9, title: '[Docs] 안내 문서 작성하기', body: null, labels: [], assignees: [], user: { login: 'wjdalswl', type: 'User' } } }),
      addLabels: async (input) => calls.push(['addLabels', input.labels]),
      removeLabel: async (input) => calls.push(['removeLabel', input.name]),
      addAssignees: async (input) => calls.push(['addAssignees', input.assignees]),
    } } };
    await syncMetadata({ github, context: { repo: { owner: 'wjdalswl', repo: 'cosmetics-ad-review' }, payload: { action, issue: { number: 9 } } }, core: { info() {} } });
    assert.deepEqual(calls.filter(([method]) => method === 'addAssignees'), action === 'opened' ? [['addAssignees', ['wjdalswl']]] : [], action);
    assert.deepEqual(calls.filter(([method]) => method === 'addLabels'), [['addLabels', ['Docs 📃']]], action);
  }
});


test('all eight product domains have specific path evidence', () => {
  const cases = [
    ['src/ad-review/claim-extractor.ts', ['ad-review']],
    ['src/ad-review/rules/index.ts', ['ad-review', 'rules']],
    ['src/shared/ocr/client.ts', ['ocr']],
    ['src/retrieval/chunk-document.ts', ['retrieval']],
    ['src/evidence/parse-report.ts', ['evidence']],
    ['builder/instructions.md', ['builder']],
    ['src/shared/contracts/evidence.ts', ['evidence', 'integration']],
    ['evals/holdout/search.jsonl', ['evaluation']],
  ];
  for (const [path, expected] of cases) {
    assert.deepEqual(selectDomainLabels({ files: [path] }), expected, path);
  }
});

test('Java source and test packages map to their product domains', () => {
  const cases = [
    ['adreview/ClaimExtractor', ['ad-review']],
    ['adreview/rules/RuleMatcher', ['ad-review', 'rules']],
    ['retrieval/Search', ['retrieval']],
    ['evidence/ReportParser', ['evidence']],
    ['mcp/ToolRegistry', ['integration']],
    ['shared/contracts/ReviewRequest', ['integration']],
    ['shared/ocr/OcrClient', ['ocr']],
    ['regulatory/Regulation', ['rules']],
    ['regulatory/rules/Rule', ['rules']],
  ];
  for (const sourceSet of ['main', 'test']) {
    for (const [packagePath, expected] of cases) {
      const path = `src/${sourceSet}/java/io/github/cosmeticsadreview/${packagePath}${sourceSet === 'test' ? 'Test' : ''}.java`;
      assert.deepEqual(selectDomainLabels({ files: [path] }), expected, path);
    }
  }
});

test('contract examples retain integration labels after moving to docs', () => {
  const path = 'docs/contracts/review-request.example.json';
  assert.deepEqual(selectDomainLabels({ files: [path] }), ['integration']);
  assert.equal(selectLabel({ files: [path] }), 'Docs 📃');
  assert.deepEqual(selectDomainLabels({ files: [{ filename: path, previous_filename: 'src/shared/contracts/review-request.example.json' }] }), ['integration']);
});

test('Gradle and application scaffold changes do not imply product domains', () => {
  const files = [
    'build.gradle', 'settings.gradle', 'gradlew', 'gradlew.bat',
    'gradle/wrapper/gradle-wrapper.properties', 'gradle/wrapper/gradle-wrapper.jar',
    'src/main/java/io/github/cosmeticsadreview/CosmeticsAdReviewApplication.java',
    'src/test/java/io/github/cosmeticsadreview/CosmeticsAdReviewApplicationTests.java',
    'src/main/resources/application.yml',
  ];
  assert.deepEqual(selectDomainLabels({ title: '[Setting] Spring Boot 초기 환경 구성하기', files }), []);
  assert.equal(selectLabel({ files }), undefined);
  assert.equal(selectLabel({ title: '[Setting] Spring Boot 초기 환경 구성하기', files }), 'Setting ⚙️');
});

test('titles and real blockquote content infer relevant domains', () => {
  const cases = [
    ['[Feat] 광고 포스터 OCR 구현하기', ['ad-review', 'ocr']],
    ['[Docs] 기능성 범위와 법령 지침 정리하기', ['rules']],
    ['[Feat] 청킹과 임베딩 구현하기', ['retrieval']],
    ['[Fix] 시험보고서 추출 오류 수정하기', ['evidence']],
    ['[Feat] 빌더 프롬프트 설정하기', ['builder']],
    ['[Feat] MCP 서버 연결하기', ['integration']],
    ['[Test] 검색 평가용 골든셋 만들기', ['retrieval', 'evaluation']],
  ];
  for (const [title, expected] of cases) {
    assert.deepEqual(selectDomainLabels({ title }), expected, title);
  }
  assert.deepEqual(selectDomainLabels({ body: '> [!NOTE]\n> ### [해결 방법]\n> 시험보고서에서 사용 조건을 추출합니다.' }), ['evidence']);
  assert.deepEqual(selectDomainLabels({ title: '[Feat] OCR 결과 보존하기', files: ['src/ad-review/extract.ts'], body: '부가 설명: 골든셋과 시험보고서 사례' }), ['ad-review', 'ocr']);
});

test('template examples, labels tables, code samples, exclusions and generic tests do not infer domains', () => {
  const body = '<!-- OCR, 청킹, 시험보고서, MCP, 법령, 빌더, 골든셋, 광고 검사 -->\n'
    + '## OCR\n> OCR 구현 예시\n```text\nOCR 구현하기\n```\n'
    + '| ocr | 이미지 추출 |\n기능 라벨: OCR, 청킹, MCP, 골든셋\n'
    + 'OCR은 이번 범위에서 제외합니다.\n시험보고서는 변경하지 않습니다.\n빌더 변경 없음\n';
  assert.deepEqual(selectDomainLabels({ title: '[CI] 라벨 자동 분류 구현하기', body, files: ['.github/scripts/metadata.cjs', 'tests/metadata.test.cjs'] }), []);
  assert.deepEqual(selectDomainLabels({ title: '[Test] 단위 테스트 추가하기', files: ['tests/helpers.test.cjs', 'docs/testing.md'] }), []);
  assert.deepEqual(selectDomainLabels({ body: null }), []);
});

test('file moves retain both relevant domains and ambiguous requests add nothing', () => {
  assert.deepEqual(selectDomainLabels({ files: [{ filename: 'src/evidence/parser.ts', previous_filename: 'src/retrieval/parser.ts' }] }), ['retrieval', 'evidence']);
  assert.deepEqual(selectDomainLabels({ title: '구조 정리', files: ['src/shared/util.ts'] }), []);
});

test('PR sync paginates files even with explicit type, adds domains, and preserves manual labels', async () => {
  const calls = [];
  const endpoint = () => {};
  const github = {
    rest: {
      pulls: { listFiles: endpoint },
      issues: {
        get: async () => ({ data: { number: 12, title: '[Feat] 광고 OCR 추가하기', body: null, labels: [{ name: 'Fix 🐛' }, { name: 'rules' }, { name: 'custom' }], assignees: [{ login: 'sunnny619' }], user: { login: 'wjdalswl', type: 'User' } } }),
        addLabels: async (input) => calls.push(['addLabels', input.labels]),
        removeLabel: async (input) => calls.push(['removeLabel', input.name]),
        addAssignees: async (input) => calls.push(['addAssignees', input.assignees]),
      },
    },
    paginate: async (method, args) => {
      assert.equal(method, endpoint);
      assert.deepEqual(args, { owner: 'wjdalswl', repo: 'cosmetics-ad-review', pull_number: 12, per_page: 100 });
      calls.push(['paginate']);
      // Octokit's paginate returns files collected across all API pages.
      return [{ filename: 'src/ad-review/ocr.ts' }, { filename: 'src/retrieval/search.ts' }];
    },
  };
  await syncMetadata({ github, context: { repo: { owner: 'wjdalswl', repo: 'cosmetics-ad-review' }, payload: { action: 'synchronize', pull_request: { number: 12 } } }, core: { info() {} } });
  assert.deepEqual(calls, [
    ['paginate'],
    ['addLabels', ['Feat ✨', 'ad-review', 'ocr', 'retrieval']],
    ['removeLabel', 'Fix 🐛'],
  ]);
});
