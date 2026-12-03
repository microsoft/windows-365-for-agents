const fs = require('node:fs');

const MAINTAINER_ROLES = new Set(['admin', 'maintain', 'write']);
const DEVELOPER_WORKFLOW = 'ai-issue-developer.lock.yml';
const REVIEW_WORKFLOW = 'ai-pr-review.lock.yml';
const PUBLISHER_LOGIN = 'github-actions[bot]';
const MARKER = /<!-- ai-lifecycle:issue=(\d+) -->/g;
const PROTECTED = /(^|\/)(\.github|\.git|\.vscode|\.copilot|\.agents|\.claude|\.codex)(\/|$)|(^|\/)(AGENTS\.md|CLAUDE\.md|GEMINI\.md|CODEOWNERS|\.gitattributes|\.gitmodules|\.env(?:\..*)?|a365(?:\..*)?\.json|launchSettings\.json)$/i;

function number(value) {
  if (!/^[1-9]\d*$/.test(String(value))) throw new Error('Invalid item number.');
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result <= 0) throw new Error('Invalid item number.');
  return result;
}

function hasLabel(item, name) {
  return item.labels?.some(label => label.name === name) === true;
}

function linkedIssue(pr) {
  const matches = [...(pr.body || '').matchAll(MARKER)];
  return matches.length === 1 ? number(matches[0][1]) : null;
}

function ownedPr(pr, issueNumber, repository) {
  return pr.user?.type === 'Bot' && pr.user.login === PUBLISHER_LOGIN
    && pr.head?.repo?.full_name === repository && pr.base?.repo?.full_name === repository
    && pr.head.ref === `ai/issue-${issueNumber}` && pr.base.ref === 'main'
    && hasLabel(pr, 'ai-generated') && pr.title?.startsWith('[ai] ')
    && linkedIssue(pr) === issueNumber;
}

function isBot(user) {
  return !user || user.type === 'Bot' || user.login?.endsWith('[bot]');
}

async function maintainer(api, login) {
  if (!login) return false;
  try {
    const result = await api.get(`/collaborators/${encodeURIComponent(login)}/permission`);
    return MAINTAINER_ROLES.has(result.permission);
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

async function optedIn(api, item, label) {
  if (!hasLabel(item, label)) return false;
  const events = await api.list(`/issues/${item.number}/events?per_page=100`);
  const last = events.filter(event => event.label?.name === label && ['labeled', 'unlabeled'].includes(event.event)).at(-1);
  return last?.event === 'labeled' && !isBot(last.actor) && await maintainer(api, last.actor.login);
}

async function developerContext(api, issueNumber, repository) {
  const issue = await api.get(`/issues/${number(issueNumber)}`);
  if (issue.pull_request || issue.state !== 'open' || !await optedIn(api, issue, 'ai-ready')) return null;
  const prs = await api.list('/pulls?state=all&per_page=100');
  const linked = prs.filter(pr => ownedPr(pr, issue.number, repository));
  if (linked.length > 1) throw new Error('Multiple owned PRs require maintainer reconciliation.');
  const pr = linked.length ? await api.get(`/pulls/${linked[0].number}`) : null;
  if (pr && (pr.state !== 'open' || !ownedPr(pr, issue.number, repository))) return null;
  if (pr) {
    const files = await api.list(`/pulls/${pr.number}/files?per_page=100`);
    if (files.length !== pr.changed_files) throw new Error('Incomplete PR file evidence.');
    if (files.some(file => PROTECTED.test(file.filename) || PROTECTED.test(file.previous_filename || ''))) {
      throw new Error('Agent PR changes protected automation or credential files.');
    }
  }
  return { issue, pr };
}

async function reviewContext(api, prNumber, repository, expectedSha) {
  const pr = await api.get(`/pulls/${number(prNumber)}`);
  if (pr.state !== 'open' || pr.draft || pr.base?.repo?.full_name !== repository) return null;
  if (pr.head?.repo?.full_name !== repository && !await optedIn(api, pr, 'ai-review')) return null;
  if (!/^[a-f0-9]{40}$/.test(pr.head?.sha || '')) throw new Error('Invalid PR revision.');
  if (expectedSha && expectedSha !== pr.head.sha) return null;
  const comments = await api.list(`/issues/${pr.number}/comments?per_page=100`);
  const marker = `<!-- ai-review:head=${pr.head.sha} -->`;
  if (comments.some(comment => comment.user?.login === PUBLISHER_LOGIN && comment.body?.includes(marker))) return null;
  return { pr };
}

async function route(api, eventName, event, repository) {
  const actor = event.sender;
  const trusted = !isBot(actor) && await maintainer(api, actor.login);
  let issueNumber;
  let prNumber;
  let expectedSha;

  if (eventName === 'workflow_dispatch') {
    if (!trusted) return null;
    if (event.inputs.operation === 'review') prNumber = number(event.inputs.item_number);
    else if (event.inputs.operation === 'develop') issueNumber = number(event.inputs.item_number);
    else return null;
  } else if (eventName === 'issues') {
    if (!trusted || !['labeled', 'edited'].includes(event.action)) return null;
    if (event.action === 'labeled' && event.label?.name !== 'ai-ready') return null;
    issueNumber = event.issue.number;
  } else if (eventName === 'issue_comment') {
    if (isBot(actor) || isBot(event.comment?.user) || !['created', 'edited'].includes(event.action)) return null;
    if (event.issue.pull_request) {
      if (!trusted) return null;
      const pr = await api.get(`/pulls/${number(event.issue.number)}`);
      issueNumber = linkedIssue(pr);
      if (!issueNumber || !ownedPr(pr, issueNumber, repository)) return null;
    } else {
      const issue = await api.get(`/issues/${number(event.issue.number)}`);
      if (!trusted && actor.login !== issue.user?.login) return null;
      issueNumber = issue.number;
    }
  } else if (['pull_request_review', 'pull_request_review_comment'].includes(eventName)) {
    if (!trusted || isBot(event.review?.user || event.comment?.user)) return null;
    if (!['submitted', 'created', 'edited'].includes(event.action)) return null;
    const pr = await api.get(`/pulls/${number(event.pull_request.number)}`);
    issueNumber = linkedIssue(pr);
    if (!issueNumber || !ownedPr(pr, issueNumber, repository)) return null;
  } else if (eventName === 'pull_request_target') {
    if (!['opened', 'synchronize', 'ready_for_review', 'labeled'].includes(event.action)) return null;
    if (event.action === 'labeled' && (!trusted || event.label?.name !== 'ai-review')) return null;
    const sameRepo = event.pull_request.head?.repo?.full_name === repository;
    if (!sameRepo && !trusted && !hasLabel(event.pull_request, 'ai-review')) return null;
    prNumber = event.pull_request.number;
    expectedSha = event.pull_request.head.sha;
  } else return null;

  if (issueNumber) {
    const context = await developerContext(api, issueNumber, repository);
    if (!context) return null;
    return { workflow: DEVELOPER_WORKFLOW, inputs: { issue_number: String(issueNumber), source_actor: actor.login } };
  }
  if (prNumber) {
    const context = await reviewContext(api, prNumber, repository, expectedSha);
    if (!context) return null;
    return { workflow: REVIEW_WORKFLOW, inputs: { pr_number: String(prNumber), head_sha: context.pr.head.sha } };
  }
  return null;
}

async function ciContext(api, prNumber, repository, expectedSha) {
  const pr = await api.get(`/pulls/${number(prNumber)}`);
  if (pr.state !== 'open' || pr.draft || pr.head?.repo?.full_name !== repository
    || pr.base?.repo?.full_name !== repository || pr.base.ref !== 'main') return null;
  if (!/^[a-f0-9]{40}$/.test(expectedSha || '')) throw new Error('Invalid CI revision.');
  if (pr.head?.sha !== expectedSha) return null;
  return { pr };
}

async function followUp(api, issueNumber, repository, previousSha) {
  const context = await developerContext(api, issueNumber, repository);
  if (!context?.pr || context.pr.draft || context.pr.head.sha === previousSha) return false;
  const { pr } = context;
  if (!/^[a-f0-9]{40}$/.test(pr.head.sha || '')) throw new Error('Invalid publication revision.');
  await api.dispatch('ci.yml', 'main', { pr_number: String(pr.number), head_sha: pr.head.sha });
  const review = await reviewContext(api, pr.number, repository, pr.head.sha);
  if (review) await api.dispatch(REVIEW_WORKFLOW, 'main', { pr_number: String(pr.number), head_sha: pr.head.sha });
  return true;
}

function client(repository, token) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !token) throw new Error('Missing repository or API credential.');
  const base = `https://api.github.com/repos/${repository}`;
  async function request(path, method = 'GET', body) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'windows-365-ai-lifecycle',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const error = new Error(`GitHub ${method} failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }
  return {
    get: path => request(path),
    async list(path) {
      const result = [];
      for (let page = 1; page <= 30; page++) {
        const rows = await request(`${path}&page=${page}`);
        if (!Array.isArray(rows)) throw new Error('Invalid paginated evidence.');
        result.push(...rows);
        if (rows.length < 100) return result;
      }
      throw new Error('Pagination bound exceeded; maintainer action required.');
    },
    dispatch: (workflow, ref, inputs) => request(`/actions/workflows/${workflow}/dispatches`, 'POST', { ref, inputs }),
  };
}

function output(values) {
  if (!process.env.GITHUB_OUTPUT) throw new Error('Missing Actions output path.');
  for (const [key, value] of Object.entries(values)) {
    if (/[\r\n]/.test(String(value))) throw new Error('Invalid multiline output.');
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}

async function main() {
  const { GITHUB_REPOSITORY: repository, GH_TOKEN: token } = process.env;
  const api = client(repository, token);
  const mode = process.argv[2];
  const repo = await api.get('');
  if (repo.default_branch !== 'main') throw new Error('This lifecycle is configured for main.');
  if (mode === 'route') {
    const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    const decision = await route(api, process.env.GITHUB_EVENT_NAME, event, repository);
    if (decision) await api.dispatch(decision.workflow, repo.default_branch, decision.inputs);
    console.log(decision ? 'Dispatched authorized lifecycle work.' : 'No eligible lifecycle work.');
    return;
  }
  const actor = process.env.GITHUB_ACTOR;
  if (actor !== 'github-actions[bot]' && !await maintainer(api, actor)) throw new Error('Unauthorized dispatcher.');
  if (mode === 'develop') {
    const context = await developerContext(api, process.env.ISSUE_NUMBER, repository);
    if (!context) return output({ eligible: 'false' });
    const source = actor === 'github-actions[bot]' ? process.env.SOURCE_ACTOR : actor;
    if (source !== context.issue.user?.login && !await maintainer(api, source)) throw new Error('Unauthorized requirements source.');
    output({
      eligible: 'true',
      issue_number: context.issue.number,
      pr_number: context.pr?.number || '',
      head_sha: context.pr?.head.sha || '',
      head_ref: context.pr?.head.ref || '',
    });
  } else if (mode === 'review') {
    const context = await reviewContext(api, process.env.PR_NUMBER, repository, process.env.HEAD_SHA);
    output(context ? { eligible: 'true', pr_number: context.pr.number, head_sha: context.pr.head.sha } : { eligible: 'false' });
  } else if (mode === 'ci') {
    const context = await ciContext(api, process.env.PR_NUMBER, repository, process.env.HEAD_SHA);
    if (!context) throw new Error('CI target is closed, draft, external, or no longer at the requested revision.');
    output({ head_sha: context.pr.head.sha });
  } else if (mode === 'follow-up') {
    const dispatched = await followUp(api, process.env.ISSUE_NUMBER, repository, process.env.PREVIOUS_HEAD_SHA);
    console.log(dispatched ? 'Dispatched CI and eligible advisory feedback.' : 'No changed eligible PR for follow-up.');
  } else throw new Error('Invalid lifecycle mode.');
}

module.exports = { route, developerContext, reviewContext, ciContext, followUp, ownedPr, linkedIssue, PROTECTED };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
