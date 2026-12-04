# AI-supported development lifecycle

This repository includes GitHub Agentic Workflows for issue clarification,
implementation, and advisory PR review, plus conventional .NET CI.
**Automation is disabled until an administrator sets `AI_LIFECYCLE_ENABLED=true`.**
Adding the files alone does not configure GitHub policies or the inference secret, or
prove that the workflows run successfully in this organization.

## What contributors experience

| Event | Behavior |
|---|---|
| Maintainer applies `ai-ready` to an issue | Developer agent reads the issue and repository. |
| Requirements are ambiguous | Agent asks targeted questions and adds `ai-needs-info`; no speculative PR. |
| Requirements are clear | Agent implements a bounded change and opens one **non-draft** `[ai]` PR. |
| Issue author or maintainer creates/edits an issue comment | Agent reconciles current requirements and updates the same linked PR if needed. |
| Maintainer comments/reviews on an agent PR | Developer agent can address the feedback. |
| Non-draft human same-repository PR opens or receives commits | Reviewer posts an advisory PR comment. |
| Developer publishes a new PR or follow-up commits | A trusted follow-up job explicitly dispatches pinned-revision CI and advisory feedback. |
| Maintainer applies `ai-review` to a fork PR | Reviewer may inspect the fork diff/source as data, without executing it. |

The developer updates only a `github-actions[bot]`-created PR, with matching
issue linkage, `ai-generated` label, title prefix, and branch. It does not rewrite
human-authored PRs. Bot comments/reviews do not trigger implementation, so an AI
finding needs a maintainer's human instruction before automatic repair.

Human approval and merge remain required. There is no automatic deployment,
release, Teams login, model-resource access, or Cloud PC checkout.

## Files and permission boundaries

- `.github/workflows/ai-lifecycle-router.yml`: trusted default-branch event routing.
  Its only write authority is Actions dispatch; it never checks out PR-head code.
- `.github/scripts/ai-lifecycle-router.cjs`: live permission, opt-in provenance,
  linkage, ownership, revision, and deduplication checks.
- `.github/workflows/ai-issue-developer.md`: Copilot implementation instructions.
- `.github/workflows/ai-pr-review.md`: Copilot advisory review instructions.
- Matching `.lock.yml` files: compiled GitHub Actions workflows; do not edit directly.
- `.github/workflows/ci.yml`: .NET 10 build/xUnit tests and router regression tests.

Agent jobs have repository read permissions, plus Copilot inference access.
Write operations run through safe outputs after threat detection. Output targets
are bound to numeric issue/PR identifiers from trusted preflight job outputs;
the model cannot choose an unrelated destination.

Both implementation and feedback publication use the built-in `GITHUB_TOKEN`,
as `github-actions[bot]`. Feedback is an ordinary PR comment, not a formal review,
avoiding self-review restrictions. No publication App or repository-write PAT is
required. Copilot inference uses a separate personal fine-grained PAT stored as
`COPILOT_GITHUB_TOKEN`; it does not authorize repository publication.

GitHub normally suppresses follow-on workflow events from `GITHUB_TOKEN` writes.
After successful safe outputs, the trusted `follow_up` job finds the live owned PR
and explicitly dispatches CI and review on `main` with its numeric PR ID and SHA.
No changed PR means no dispatch. Dispatch failures fail the job rather than
claiming successful validation. CI resolves the live same-repository PR, checks
the requested SHA, and tests that pinned revision with a read-only token and no
inference secret. A separate reporting job publishes the `Build and test` check
on the tested SHA using `checks: write`, without executing PR code. An advanced
head requires fresh validation; the old SHA's result never certifies the new head.

Developer changes are restricted to application source/tests and documentation.
Automation policy and agent-instruction files remain protected. Local
`launchSettings.json`, `a365*.json`, and `appsettings*.json` are excluded from
publication. Configuration-file changes require a human follow-up.
The `.gitignore` preserves private local `.github` instructions while allowing
only these named automation files to be tracked.

## Administrator setup checklist

Repository administrators configure secrets, variables, and write/PR-creation
policies. Maintainers with write access can opt in issues and run recovery workflows.
No organization billing administrator or Entra Global Administrator is needed for
this personal-token inference path, but organization security and spending policies
still apply. Obtain approval under the organization's existing policy.
The initial local repository access check was blocked by SAML; remote settings
have not been verified or changed.

### 1. Confirm repository access and Actions support

1. Confirm `microsoft/windows-365-for-agents` uses `main` as its default branch.
   Routing and trusted checkouts intentionally fail rather than silently use a
   different branch.
2. Grant the developer appropriate contribution/workflow permissions. Authorize
   their GitHub CLI credential for the organization's SAML SSO using GitHub's
   normal authorization flow. Do not share an administrator's token.
3. In repository **Settings > Actions > General**, ensure Actions and approved
   hosted Linux runners are available. Honor enterprise restrictions and the
   organization's `pull_request_target` policy.
4. Permit the pinned actions referenced by the lock-file `gh-aw-manifest`,
   including `github/gh-aw-actions/setup`, checkout, setup-node, setup-dotnet,
   github-script, and artifact actions. Generated locks
   include compiler-managed action versions in addition to handwritten ones.
5. Keep default workflow token permissions read-only. Allow only declared
   downstream write permissions and PR creation under repository policy; enable
   **Allow GitHub Actions to create and approve pull requests** if required by
   policy. These workflows do **not** request AI PR approval.

The router uses `pull_request_target` only to inspect metadata through trusted
`main` code. Fork code is never checked out/executed by that job or the reviewer.
Ordinary fork CI is a separate `pull_request` workflow with no application secrets;
retain the organization's contributor-run approval requirements.

### 2. Configure approved personal-token Copilot inference

1. Use a GitHub account with an eligible Copilot subscription and approved CLI access.
   Confirm whose entitlement/quota is consumed and who owns any resulting charges.
   Personal-token inference is not a bypass for organization restrictions.
2. In the account's **Settings > Developer settings > Personal access tokens >
   Fine-grained tokens**, create an expiring PAT with **Account permissions >
   Copilot Requests: Read**. Do not grant repository-write permissions for inference.
   The GitHub CLI OAuth login token (`gho_...`) is not this fine-grained PAT.
3. Have a repository administrator store the PAT as `COPILOT_GITHUB_TOKEN` under
   **Settings > Secrets and variables > Actions**. Never put it in source, chat,
   an issue, a command-line argument, or an artifact. Assign a rotation/revocation owner.
4. Both agentic sources intentionally omit `copilot-requests: write`, so the compiler
   selects PAT inference for the agent and threat-detection runtime. Adding that
   permission later would switch to organization billing and ignore this secret.
5. Approve inference and Actions spending limits before enabling automation.
   The gh-aw documented default per-run inference cap is **1,000 AIC ($10
   estimated inference)**; this is not an organization-wide spending cap or a cap
   on all Actions costs. For a different approved limit, an authorized maintainer
   sets `max-ai-credits` in the Markdown sources and recompiles the locks.

### 3. Verify built-in-token publication is permitted

No GitHub App registration, installation, Client ID, bot-login variable, or private
key is needed. Developer safe-output jobs request Contents, Issues, and Pull requests
write access; reviewer safe outputs request only the permissions needed for comments.
Trusted routing/follow-up jobs request Actions write for explicit dispatch. Pinned
CI reporting requests Checks write only in a separate non-execution job.

An administrator must still permit these declared permissions and **Allow GitHub
Actions to create and approve pull requests** under applicable repository/organization
policy. This workflow never approves a PR. If policy blocks PR creation or Actions,
the personal inference token cannot fix it. Keep the lifecycle disabled until the
restriction is resolved, or use local validation without remote publication.

### 4. Configure repository variables and secret

In repository **Settings > Secrets and variables > Actions**, add:

| Type | Name | Value |
|---|---|---|
| Secret | `COPILOT_GITHUB_TOKEN` | Approved fine-grained personal PAT with Copilot Requests: Read |
| Variable | `AI_LIFECYCLE_ENABLED` | `false` until bootstrap review and configuration are complete |

The workflow supplies `GITHUB_TOKEN` automatically; do not create it yourself.
The old `AI_LIFECYCLE_APP_*` settings are no longer referenced.
Restrict any organization-secret alternative to this repository. No Azure model
key, Blueprint secret, Viewer secret, MCP token, or Teams browser-state file is
required. Avoid broad magic token overrides such as `GH_AW_GITHUB_TOKEN` unless
an administrator has reviewed their effect on every generated job.

### 5. Create labels and protect main

Create these labels under repository **Issues > Labels**:

- `ai-ready`: persistent maintainer opt-in to implementation.
- `ai-needs-info`: clarification needed.
- `ai-generated`: linked Actions-bot-generated PR.
- `ai-review`: maintainer opt-in for an external fork review.

Only admin/maintain/write maintainers grant opt-in. The router checks the latest
label event and the actor's current repository permissions; the mere presence
of a label added by an unauthorized actor does not authorize automation.

Retain or strengthen `main` branch rules: require independent **human** approval,
the `Build and test` CI check, and no force push or automation bypass. Obtain the exact
reported check name after the first CI run before adding it as required.
Verify the explicitly dispatched CI reporter attaches this check to the tested PR
SHA, not merely to `main`. Do not count advisory bot feedback as human approval. Preserve any stricter
organization rules.

### 6. Review and merge bootstrap changes

Use a human-authored bootstrap PR to review sources, router, tests, CI, and locks.
The compiler used here is **gh-aw v1.2.2**. Install that version for reproducing
the locks, without upgrading another developer's global tooling implicitly:

```powershell
gh extension install github/gh-aw --pin v1.2.2
gh aw version
Set-Location 'C:\ZZ\windows-365-for-agents'
gh aw compile ai-issue-developer ai-pr-review --validate --no-check-update
node --test .\.github\scripts\ai-lifecycle-router.test.cjs
dotnet test .\W365A-Playground-Agent\tests\W365APlaygroundAgent.Tests.csproj --configuration Release
```

If gh-aw is already installed, verify its version and use an approved tooling
environment for v1.2.2 rather than blindly installing/upgrading over it.

Review the generated manifest and job permissions, particularly the
`COPILOT_GITHUB_TOKEN` inference references, built-in-token safe outputs, and trusted
post-publication dispatch. The inference PAT must not reach PR CI or publication
jobs. Confirm action and container allowlists under
enterprise policy; successful local compilation does not prove those policies.

Merge reviewed sources and locks into `main`. GitHub must register the compiled
workflows on the default branch before the router can dispatch them.
Automation cannot edit its own protected workflow files.

### 7. Enable and smoke-test the complete chain

After the previous steps, set `AI_LIFECYCLE_ENABLED` to `true`.

1. Create a disposable, clear issue proposing a small documentation improvement
   under `docs/`. Have a maintainer apply `ai-ready`.
2. Verify router, preflight, agent, threat detection, and safe-output jobs run.
   Verify the PR is **non-draft**, authored by `github-actions[bot]`, labeled
   `ai-generated`, and linked to the issue.
3. Confirm `follow_up` explicitly starts CI and the reviewer. Verify CI checks out
   the pinned PR SHA and reports `Build and test` on that SHA. Verify the Actions
   bot publishes an ordinary advisory PR comment, not a self-review.
4. Add a requirement comment as the issue submitter. Verify follow-up commits
   update the **same PR**, then start fresh CI and review.
5. Edit that comment, and test a maintainer PR comment/review. Verify current
   requirements are reconciled without duplicate PRs or overwriting human edits.
6. Test an ambiguous issue: questions and `ai-needs-info`, then an issue-author
   reply that resumes work.
7. Verify a human same-repository non-draft PR receives advisory feedback. Verify a fork PR
   remains unreviewed until a maintainer applies `ai-review`.
8. Remove `ai-ready`; verify subsequent comments do not authorize development.
   Verify unauthorized comments/bot reviews do not create implementation loops.

Inspect actual head SHAs, creator/reviewer identities, output results, and CI
runs. A passed compiler or router test is not a passed live lifecycle.
If organizational event policy blocks automatic fork reviews, retain the explicit
maintainer manual review path rather than relaxing privileges.

## Maintainer operations

For manual recovery, use **Actions > AI lifecycle router > Run workflow**, select
`main`, and supply `develop` plus the issue number or `review` plus the PR number.
The same live authorization and ownership checks apply.

CLI equivalent:

```powershell
$IssueNumber = Read-Host 'Issue number to develop'
gh workflow run ai-lifecycle-router.yml --repo microsoft/windows-365-for-agents --ref main -f operation=develop -f "item_number=$IssueNumber"
$PrNumber = Read-Host 'PR number to review'
gh workflow run ai-lifecycle-router.yml --repo microsoft/windows-365-for-agents --ref main -f operation=review -f "item_number=$PrNumber"
$HeadSha = gh pr view "$PrNumber" --repo microsoft/windows-365-for-agents --json headRefOid --jq .headRefOid
gh workflow run ci.yml --repo microsoft/windows-365-for-agents --ref main -f "pr_number=$PrNumber" -f "head_sha=$HeadSha"
gh aw logs ai-issue-developer
$RunId = Read-Host 'Workflow run ID to audit'
gh aw audit "$RunId"
```

Run only the recovery operation you need. The CI recovery command accepts only
open non-draft same-repository PRs and rejects stale SHAs. Ordinary fork CI remains
the separate `pull_request` path. A manual CI run with no inputs validates `main`.
If explicit dispatch fails after publication, use these commands rather than
assuming suppressed PR events started validation.
Bot comments/reviews are ignored for
implementation. To adopt an AI review finding, add a concrete maintainer instruction
to the linked PR or issue. AI review reruns only for unreviewed heads; it does not
replace an existing human review.

Development is serialized per issue; review is serialized per PR. GitHub may
coalesce pending runs, so the surviving developer run reads the latest discussion.
This is not exactly-once processing or an atomic issue-state-to-commit transaction.
Closed linked PRs, duplicate mappings, protected changes, API evidence failures,
push conflicts, and deleted branches require human reconciliation. No force push
or fallback-PR proliferation is allowed.

To disable new work, set `AI_LIFECYCLE_ENABLED=false` or disable the workflows.
Remove `ai-ready` for a single issue. These actions do not undo an already-started
publication; inspect/cancel active runs and, if necessary, disable Actions or restrict
workflow writes to prevent publication. Revoke the inference PAT to stop its future
use; this alone does not stop an already-running safe-output job from writing.
Recover/revert any already-published change
through normal human review.

## Validation and limitations

CI explicitly targets `W365APlaygroundAgent.Tests.csproj`: the existing solution
contains only the application, so solution-only testing would omit xUnit tests.
The baseline passes 80 tests with existing dependency/analyzer warnings.
Repository-wide `dotnet format --verify-no-changes` has pre-existing failures;
it is not added as a new mandatory whole-repository gate. Developer runs should
check relevant changed files and report any baseline limitations accurately.

The automation does not run the deployed Agent, Teams E2E, real MCP tools, or
Cloud PC sessions. It does not certify application functionality merely because a
review is clean. Live organizational access, personal-token inference, built-in-token
publication, issue-driven follow-up pushes and explicit CI/review dispatch require
the repository smoke test.

## References

- [Creating GitHub Agentic Workflows](https://docs.github.com/en/copilot/how-tos/github-agentic-workflows/creating-github-agentic-workflows)
- [Authentication and GitHub Apps](https://github.github.com/gh-aw/reference/auth/)
- [Triggers and actor filtering](https://github.github.com/gh-aw/reference/triggers/)
- [PR safe outputs](https://github.github.com/gh-aw/reference/safe-outputs-pull-requests/)
- [Triggering CI after agent-created PRs](https://github.github.com/gh-aw/reference/triggering-ci/)
