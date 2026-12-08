'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { selectLabel, selectAssignees, syncMetadata } = require('../.github/scripts/metadata.cjs');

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
