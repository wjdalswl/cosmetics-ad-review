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
    .filter((line) => !/^\s*(?:#{1,6}\s|>|담당\s*:)/.test(line))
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
  if (files.length && files.every((path) => /^(?:tests\/|evals\/)|\.(?:test|spec)\.[cm]?[jt]s$/.test(path))) return labels.test;
  if (files.length && files.every((path) => /^\.github\/(?:workflows\/|scripts\/|labels\.json$)/.test(path))) return labels.ci;
  // Ambiguous changes retain their existing labels; do not guess that all src changes are features.
  return undefined;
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
  let selected = selectLabel(item);
  if (!selected && pr) {
    const files = await github.paginate(github.rest.pulls.listFiles, {
      ...context.repo, pull_number: pr.number, per_page: 100,
    });
    selected = selectLabel({ ...item, files: files.map((file) => file.filename) });
  }
  const currentLabels = (item.labels || []).map((label) => typeof label === 'string' ? label : label.name);
  if (selected) {
    // Change only the seven managed type labels, preserving any manually added labels.
    if (!currentLabels.includes(selected)) {
      await github.rest.issues.addLabels({ ...issueParams, labels: [selected] });
    }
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
  core.info(`Metadata checked for #${item.number}: type=${selected || 'unchanged'}, assignee=${assignees.join(',') || 'unchanged'}`);
}

module.exports = { selectLabel, selectAssignees, syncMetadata };
