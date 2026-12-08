'use strict';

const definitions = require('../labels.json');
const typeDefinitions = definitions.filter(({ name }) => /^(Setting|Feat|Fix|Refactor|Test|Docs|CI) /.test(name));
const labels = Object.fromEntries(typeDefinitions.map((item) => [item.name.split(' ')[0].toLowerCase(), item.name]));
const members = { A: 'wjdalswl', B: 'sunnny619' };
const allowed = new Set(Object.values(members));

function withoutComments(text = '') {
  return typeof text === 'string' ? text.replace(/<!--[\s\S]*?-->/g, '') : '';
}

function contentLines(body = '') {
  // Template headings, example blocks and unchecked placeholder text are not task content.
  return withoutComments(body).replace(/```[\s\S]*?```/g, '').split('\n')
    .map((line) => line.replace(/^\s*(?:>\s*)+/, ''))
    .filter((line) => !/^\s*(?:#{1,6}\s|\[![A-Z]+\]|담당\s*:|\|)/.test(line))
    .filter((line) => !/예시|예\)|선택 사항|작성해|기입해|입력해/.test(line))
    .filter((line) => !/^\s*-\s*\[[ x]\]\s*(?:작업\s*\d*|테스트|검증|내용|할 일)?\s*$/.test(line))
    .join('\n');
}

function inferTextType(text) {
  const rules = [
    ['fix', /\bfix(?:es)?\b|버그|오류\s*(?:수정|해결)|문제\s*(?:수정|해결)|회귀\s*(?:오류|수정)/iu],
    ['refactor', /\brefactor\b|리팩토링|리팩터링/iu],
    ['ci', /\bgithub actions\b|\bworkflow\b|\bci\b|워크플로|자동\s*(?:라벨|담당자)/iu],
    ['test', /\btests?\b|테스트\s*(?:추가|작성|구축|개선)|성능\s*평가|골든셋/iu],
    ['docs', /\bdocs?\b|\breadme\b|문서화|문서\s*(?:수정|추가|작성|정리)|사용\s*가이드/iu],
    ['setting', /\bsetting\b|초기\s*(?:설정|구성|세팅)|폴더\s*(?:구조|구성)|환경\s*(?:설정|구성)/iu],
    ['feat', /\bfeat\b|기능\s*(?:추가|구현)|(?:OCR|검색|청킹|임베딩|광고|보고서).{0,35}(?:추가|구현|개발)/iu],
  ];
  return rules.find(([, pattern]) => pattern.test(text))?.[0];
}

function selectLabel({ title = '', body = '', files = [] }) {
  const explicit = title.match(/^\s*\[(Setting|Feat|Fix|Refactor|Test|Docs|CI)\]/i);
  if (explicit) return labels[explicit[1].toLowerCase()];
  const inferred = inferTextType(title) || inferTextType(contentLines(body));
  if (inferred) return labels[inferred];
  if (files.length && files.every((path) => /^(?:docs\/|.*\.md$)/i.test(path))) return labels.docs;
  if (files.length && files.every((path) => /^(?:tests\/|evals\/|src\/test\/java\/)|\.(?:test|spec)\.[cm]?[jt]s$/.test(path))) return labels.test;
  if (files.length && files.every((path) => /^\.github\/(?:workflows\/|scripts\/|labels\.json$)/.test(path))) return labels.ci;
  // Ambiguous changes retain their existing labels; do not guess that all src changes are features.
  return undefined;
}

const domainRules = [
  ['ad-review', /(?:^|\/)(?:ad-review|adreview)(?:\/|[.-])/, /광고(?:\s*(?:문구|주장|표현|포스터|이미지))?\s*(?:OCR|분석|검사|검토|수정|추출)|주장\s*추출|규칙\s*매칭|문맥\s*판단|수정안|재검사/iu],
  ['rules', /(?:^|\/)(?:rules|regulatory|regulations|functional-scope)(?:\/|[.-])/, /법령|규정|지침|기능성\s*범위|실증\s*요건|처분\s*사례|규칙\s*(?:데이터|사전|기준)/iu],
  ['ocr', /(?:^|[\/-])ocr(?:\/|[.-])/, /\bOCR\b|스캔\s*(?:PDF|문서|이미지)|이미지.{0,12}(?:문구|텍스트)\s*추출/iu],
  ['retrieval', /(?:^|\/)(?:retrieval)(?:\/|[.-])/, /청킹|임베딩|인덱싱|(?:근거|규정|벡터|의미)\s*검색|검색\s*(?:API|기능|결과|정확도|평가)|\b(?:RAG|retrieval)\b/iu],
  ['evidence', /(?:^|\/)(?:evidence)(?:\/|[.-])/, /시험\s*(?:보고서|정보|조건)|증빙|보고서\s*(?:분석|추출|대조|검증)/iu],
  ['builder', /(?:^|\/)(?:builder)(?:\/|[.-])/, /빌더|\bbe[\s-]*my[\s-]*agent\b|프롬프트|최종\s*의견서/iu],
  ['integration', /^(?:src\/(?:mcp|shared\/contracts)\/|src\/(?:main|test)\/java\/io\/github\/cosmeticsadreview\/(?:mcp|shared\/contracts)\/|docs\/contracts\/)|(?:^|\/)(?:wrangler|api-contract|protocol)(?:\/|[.-])|^\.github\/workflows\/deploy[.-]/, /\bMCP\b|\bCloudflare\b|공통\s*(?:계약|입출력)|A\s*(?:↔|→|<->)\s*B|API\s*인증|인증\s*(?:토큰|연결|설정)|배포/iu],
  ['evaluation', /^(?:evals\/)|(?:^|\/)(?:evaluation|eval|check-leak)(?:\/|[.-])/, /골든\s*셋|성능\s*(?:평가|측정)|모델\s*비교|평가\s*(?:기준|스크립트|데이터|체계)|\bevaluation\b/iu],
];
const domainNames = new Set(definitions.map(({ name }) => name));

function filePaths(files = []) {
  return files.flatMap((file) => typeof file === 'string' ? [file] : [file.filename, file.previous_filename])
    .filter((path) => typeof path === 'string');
}

function domainText(text) {
  return contentLines(text).split(/\n|(?<=[.!?])\s+/u)
    // Label lists and explicitly excluded work do not describe product changes.
    .filter((line) => !/라벨|\blabels?\b|범위\s*외|대상\s*아님|제외|미포함|변경\s*없|다루지\s*않|no changes to|(?:변경|수정|구현|추가|적용|포함)\s*하지\s*않|out of scope|\bunchanged\b|\bexcluded\b|\bnot (?:change|modify|include|implement)\b/iu.test(line))
    .join('\n');
}

function selectDomainLabels({ title = '', body = '', files = [] } = {}) {
  const paths = filePaths(files);
  const fromPaths = domainRules.filter(([, pattern]) => paths.some((path) => pattern.test(path))).map(([name]) => name);
  // Specific changed paths are stronger evidence than incidental prose in a PR.
  // Its title may refine cross-cutting concerns such as OCR within ad-review.
  const text = domainText(title) + (fromPaths.length ? '' : '\n' + domainText(body));
  return domainRules.filter(([name, , pattern]) => domainNames.has(name) && (fromPaths.includes(name) || pattern.test(text)))
    .map(([name]) => name);
}

function selectAssignees({ body = '', branch = '', author, authorType = 'User', assignees = [], isFork = false }) {
  if (assignees.length || isFork || authorType !== 'User' || !allowed.has(author)) return [];
  const specified = withoutComments(body).match(/^\s*(?:[-*]\s*)?담당\s*:\s*(A|B|@[a-z\d-]+)(?:\s*\([^\n)]*\))?\s*$/im)?.[1];
  if (specified) {
    const user = specified.startsWith('@') ? specified.slice(1) : members[specified.toUpperCase()];
    if (allowed.has(user)) return [user];
  }
  const role = branch.match(/^#[1-9]\d*\/(a|b)-[a-z0-9]+(?:-[a-z0-9]+)*$/)?.[1];
  return [role ? members[role.toUpperCase()] : author];
}

async function syncMetadata({ github, context, core }) {
  const eventItem = context.payload.pull_request || context.payload.issue;
  if (!eventItem) throw new Error('Only issue and pull request events are supported.');
  const issueParams = { ...context.repo, issue_number: eventItem.number };
  // Read current state so delayed edits do not overwrite newer labels/assignees.
  const { data: item } = await github.rest.issues.get(issueParams);
  const pr = context.payload.pull_request;
  // Always inspect every changed-file page, even with an explicit type title.
  const files = pr ? await github.paginate(github.rest.pulls.listFiles, {
    ...context.repo, pull_number: pr.number, per_page: 100,
  }) : [];
  const selected = selectLabel({ ...item, files: filePaths(files) });
  const domains = selectDomainLabels({ ...item, files });
  const currentLabels = (item.labels || []).map((label) => typeof label === 'string' ? label : label.name);
  const additions = [selected, ...domains].filter((label) => label && !currentLabels.includes(label));
  if (additions.length) await github.rest.issues.addLabels({ ...issueParams, labels: additions });
  if (selected) {
    // Change only the seven managed type labels. Domain labels are additive,
    // preserving manual selections and labels from earlier review iterations.
    for (const label of currentLabels) {
      if (label !== selected && typeDefinitions.some((definition) => definition.name === label)) {
        try { await github.rest.issues.removeLabel({ ...issueParams, name: label }); }
        catch (error) { if (error.status !== 404) throw error; }
      }
    }
  }
  // Only initial creation assigns a teammate. A later edit must preserve an
  // intentionally empty assignee list just as it preserves an existing one.
  const assignees = context.payload.action === 'opened' ? selectAssignees({
    body: item.body || '', branch: pr?.head?.ref || '', author: item.user?.login,
    authorType: item.user?.type, assignees: item.assignees || [],
    isFork: Boolean(pr && pr.head?.repo?.full_name !== `${context.repo.owner}/${context.repo.repo}`),
  }) : [];
  if (assignees.length) await github.rest.issues.addAssignees({ ...issueParams, assignees });
  core.info(`Metadata checked for #${item.number}: type=${selected || 'unchanged'}, domains=${domains.join(',') || 'none'}, assignee=${assignees.join(',') || 'unchanged'}`);
}

module.exports = { selectLabel, selectDomainLabels, selectAssignees, syncMetadata };
