const test = require('node:test');
const assert = require('node:assert/strict');
const { route, developerContext, reviewContext, ciContext, isCopilotAssigned } = require('./ai-lifecycle-router.cjs');

const repository = 'microsoft/windows-365-for-agents';
const publisherLogin = 'github-actions[bot]';
const human = login => ({ login, type: 'User' });
const bot = login => ({ login, type: 'Bot' });
const sha = 'a'.repeat(40);
const issue = () => ({ number: 7, state: 'open', user: human('submitter'), labels: [{ name: 'ai-ready' }], assignees: [] });
const pr = () => ({
  number: 12, state: 'open', draft: false,
  user: bot('copilot-swe-agent[bot]'), title: 'Fix issue', body: 'Fixes #7',
  labels: [],
  head: { ref: 'copilot/fix-7', sha, repo: { full_name: repository } },
  base: { ref: 'main', repo: { full_name: repository } },
});

function fixture(overrides = {}) {
  const data = {
    issue: issue(), pr: pr(), comments: [], dispatches: [],
    events: [{ event: 'labeled', label: { name: 'ai-ready' }, actor: human('maintainer') }],
    permissions: { maintainer: 'maintain', admin: 'admin', writer: 'write', submitter: 'read', stranger: 'read', triager: 'triage' },
    ...overrides,
  };
  return {
    data,
    async get(path) {
      if (path === '/issues/7') return data.issue;
      if (path === '/pulls/12') return data.pr;
      const login = /^\/collaborators\/([^/]+)\/permission$/.exec(path)?.[1];
      if (login) return { permission: data.permissions[login] || 'read' };
      throw new Error(`Unexpected GET ${path}`);
    },
    async list(path) {
      if (path === '/issues/7/events?per_page=100' || path === '/issues/12/events?per_page=100') return data.events;
      if (path === '/issues/12/comments?per_page=100') return data.comments;
      throw new Error(`Unexpected LIST ${path}`);
    },
    async dispatch(workflow, ref, inputs) {
      data.dispatches.push({ workflow, ref, inputs });
    },
  };
}

test('maintainer opt-in dispatches issue developer, not an unrelated label', async () => {
  const api = fixture();
  const event = { action: 'labeled', sender: human('maintainer'), issue: issue(), label: { name: 'ai-ready' } };
  const decision = await route(api, 'issues', event, repository);
  assert.deepEqual(decision, { workflow: 'ai-issue-developer.lock.yml', inputs: { issue_number: '7', source_actor: 'maintainer' } });
  assert.equal(await route(api, 'issues', { ...event, label: { name: 'bug' } }, repository), null);
  assert.equal(await route(api, 'issues', { ...event, sender: human('triager') }, repository), null);
});

test('issue-author created or edited clarification resumes work; strangers and bot replies do not', async () => {
  for (const action of ['created', 'edited']) {
    const event = { action, sender: human('submitter'), issue: issue(), comment: { user: human('submitter') } };
    assert.ok(await route(fixture(), 'issue_comment', event, repository));
    assert.equal(await route(fixture(), 'issue_comment', { ...event, sender: human('stranger') }, repository), null);
    assert.equal(await route(fixture(), 'issue_comment', { ...event, sender: bot(publisherLogin) }, repository), null);
  }
});

test('PR comments do not dispatch issue developer (handled directly via @copilot on PR)', async () => {
  const event = { action: 'created', sender: human('maintainer'), issue: { number: 12, pull_request: {} }, comment: { user: human('maintainer') } };
  assert.equal(await route(fixture(), 'issue_comment', event, repository), null);
});

test('opt-in must be applied by a maintainer, not merely present or spoofed by a triager', async () => {
  for (const events of [
    [],
    [{ event: 'labeled', label: { name: 'ai-ready' }, actor: human('triager') }],
    [{ event: 'labeled', label: { name: 'ai-ready' }, actor: bot(publisherLogin) }],
    [{ event: 'unlabeled', label: { name: 'ai-ready' }, actor: human('maintainer') }],
  ]) assert.equal(await developerContext(fixture({ events }), 7, repository), null);
});

test('removed label and closed issue stop development', async () => {
  assert.equal(await developerContext(fixture({ issue: { ...issue(), labels: [] } }), 7, repository), null);
  assert.equal(await developerContext(fixture({ issue: { ...issue(), state: 'closed' } }), 7, repository), null);
});

test('developerContext reports copilotAssigned state from live assignees', async () => {
  const unassigned = await developerContext(fixture(), 7, repository);
  assert.equal(unassigned.copilotAssigned, false);
  for (const login of ['copilot', 'copilot-swe-agent', 'copilot-swe-agent[bot]']) {
    const assigned = await developerContext(fixture({ issue: { ...issue(), assignees: [{ login }] } }), 7, repository);
    assert.equal(assigned.copilotAssigned, true);
    assert.equal(isCopilotAssigned({ assignees: [{ login }] }), true);
  }
  assert.equal(isCopilotAssigned({ assignees: [human('maintainer')] }), false);
});

test('human and bot same-repository PR updates dispatch review on exact head', async () => {
  for (const sender of [human('submitter'), bot('copilot-swe-agent[bot]'), bot(publisherLogin), bot('dependabot[bot]')]) {
    const event = { action: 'synchronize', sender, pull_request: pr() };
    const decision = await route(fixture(), 'pull_request_target', event, repository);
    assert.deepEqual(decision.inputs, { pr_number: '12', head_sha: sha });
  }
});

test('draft, stale, closed and already-reviewed revisions are skipped', async () => {
  for (const value of [{ ...pr(), draft: true }, { ...pr(), state: 'closed' }]) {
    assert.equal(await reviewContext(fixture({ pr: value }), 12, repository, sha), null);
  }
  assert.equal(await reviewContext(fixture(), 12, repository, 'b'.repeat(40)), null);
  const comments = [{ user: bot(publisherLogin), body: `<!-- ai-review:head=${sha} -->` }];
  assert.equal(await reviewContext(fixture({ comments }), 12, repository, sha), null);
  assert.ok(await reviewContext(fixture({ comments: [{ user: human('stranger'), body: comments[0].body }] }), 12, repository, sha));
  assert.ok(await reviewContext(fixture({ comments: [{ user: bot('another-app[bot]'), body: comments[0].body }] }), 12, repository, sha));
});

test('fork reviews require live maintainer opt-in and cannot be enabled by a spoofed label', async () => {
  const fork = { ...pr(), head: { ...pr().head, repo: { full_name: 'contributor/fork' } } };
  assert.equal(await reviewContext(fixture({ pr: fork }), 12, repository, sha), null);
  const approved = { ...fork, labels: [{ name: 'ai-review' }] };
  assert.equal(await reviewContext(fixture({ pr: approved, events: [] }), 12, repository, sha), null);
  const events = [{ event: 'labeled', label: { name: 'ai-review' }, actor: human('maintainer') }];
  assert.ok(await reviewContext(fixture({ pr: approved, events }), 12, repository, sha));
});

test('manual recovery requires maintainer authority and rejects malformed identifiers', async () => {
  const event = { sender: human('admin'), inputs: { operation: 'review', item_number: '12' } };
  assert.ok(await route(fixture(), 'workflow_dispatch', event, repository));
  assert.equal(await route(fixture(), 'workflow_dispatch', { ...event, sender: human('stranger') }, repository), null);
  for (const item_number of ['12\nmalicious', ' 12', '12\n', '0xc', '12e0']) {
    await assert.rejects(route(fixture(), 'workflow_dispatch', { ...event, inputs: { ...event.inputs, item_number } }, repository), /Invalid/);
  }
});

test('API permission failures fail closed instead of accepting unverified actors', async () => {
  const api = fixture();
  api.get = async () => { throw Object.assign(new Error('Unavailable evidence'), { status: 403 }); };
  await assert.rejects(route(api, 'issues', { sender: human('maintainer') }, repository), /Unavailable/);
});

test('CI resolves only an open non-draft same-repository PR at the exact requested SHA', async () => {
  assert.equal((await ciContext(fixture(), 12, repository, sha)).pr.head.sha, sha);
  for (const value of [
    { ...pr(), state: 'closed' },
    { ...pr(), draft: true },
    { ...pr(), head: { ...pr().head, repo: { full_name: 'contributor/fork' } } },
    { ...pr(), base: { ...pr().base, ref: 'release' } },
    { ...pr(), base: { ...pr().base, repo: { full_name: 'other/repo' } } },
  ]) assert.equal(await ciContext(fixture({ pr: value }), 12, repository, sha), null);
  assert.equal(await ciContext(fixture(), 12, repository, 'b'.repeat(40)), null);
  for (const invalid of ['', 'main', `${sha}\n`]) {
    await assert.rejects(ciContext(fixture(), 12, repository, invalid), /Invalid CI revision/);
  }
});
