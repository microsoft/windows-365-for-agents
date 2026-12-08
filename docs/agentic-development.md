# AI-supported development lifecycle

This repository includes GitHub Agentic Workflows for issue clarification,
Copilot coding agent handoff preparation (`ai-ready-for-copilot`), and advisory PR
review, plus conventional .NET CI.
**Automation is disabled until an administrator sets `AI_LIFECYCLE_ENABLED=true`.**
Adding the files alone does not configure GitHub policies or the inference secret,
or prove that the workflows run successfully in this organization.

## Workflow overview

**Amber = Human / Maintainer** · **Blue = AI / Automation**

```mermaid
flowchart LR
    classDef human fill:#fef3c7,stroke:#d97706,stroke-width:2px,color:#78350f
    classDef ai fill:#eff6ff,stroke:#2563eb,stroke-width:1.5px,color:#1e3a8a

    A["Human<br/>Add ai-ready to Issue"]:::human
    B["AI<br/>Analyze Issue"]:::ai
    C["Human<br/>Reply to Questions<br/>(ai-needs-info)"]:::human
    D["AI<br/>Post Plan & Add<br/>ai-ready-for-copilot"]:::ai
    E["Human<br/>Assign copilot<br/>(1 click)"]:::human
    F["AI<br/>Code, Open PR,<br/>Run CI & AI Review"]:::ai
    G["Human<br/>Review, Approve<br/>& Merge"]:::human

    A --> B
    B -- Unclear --> C --> B
    B -- Clear --> D --> E --> F --> G
```

*Human-authored same-repo PRs also trigger CI & AI Review automatically (external fork PRs require a Human maintainer to add `ai-review`).*

## What contributors experience

| Event | Behavior |
|---|---|
| Maintainer applies `ai-ready` to an issue | Triage/handoff agent reads the issue and repository (read-only). |
| Requirements are ambiguous | Agent asks targeted questions and adds `ai-needs-info` (removing `ai-ready-for-copilot` if present). |
| Requirements are clear | Agent removes `ai-needs-info`, posts a structured **Copilot Implementation Handoff** comment (target files, boundaries, exact test command), and adds `ai-ready-for-copilot`. |
| Maintainer assigns `copilot` on the issue (1 click) | GitHub Copilot coding agent reads the handoff spec, implements changes, and opens a PR natively. |
| Issue author or maintainer replies on the issue | Agent reconciles updated requirements and updates the handoff comment (or posts a brief summary if Copilot is already assigned). |
| Maintainer comments/reviews on a Copilot PR | Maintainers instruct Copilot directly via `@copilot` on the PR. |
| Non-draft same-repository PR opens or updates (human or Copilot) | Conventional CI runs and the advisory reviewer posts a PR comment. |
| Maintainer applies `ai-review` to a fork PR | Reviewer may inspect the fork diff/source as data, without executing it. |

Human approval and merge remain required. There is no automatic deployment,
release, Teams login, model-resource access, or Cloud PC checkout.

## Files and permission boundaries

- `.github/workflows/ai-lifecycle-router.yml`: trusted default-branch event routing.
  Its only write authority is Actions dispatch; it never checks out PR-head code.
- `.github/scripts/ai-lifecycle-router.cjs`: live permission, opt-in provenance,
  assignee check, revision, and deduplication checks.
- `.github/workflows/ai-issue-developer.md`: Copilot issue clarification and
  `ai-ready-for-copilot` handoff instructions.
- `.github/workflows/ai-pr-review.md`: Copilot advisory review instructions.
- Matching `.lock.yml` files: compiled GitHub Actions workflows; do not edit directly.
- `.github/workflows/ci.yml`: .NET 10 build/xUnit tests and router regression tests.

Agent jobs have repository read permissions plus `copilot-requests: write`
for organization-billed Copilot inference. All repository writes (issue comments,
labels, and advisory PR comments) use only the built-in `GITHUB_TOKEN` after
threat detection. **Zero repository secrets, zero PATs, and zero GitHub Apps are
required:**
- Microsoft enterprise policy disables `GITHUB_TOKEN` PR creation and forbids
  classic PATs, and GitHub's Copilot assignment API rejects GitHub App tokens.
- Keeping the final `Assignees → copilot` step as a 1-click maintainer action
  remains 100% SFI-compliant while letting Copilot coding agent open PRs natively
  and trigger normal CI and `ai-pr-review` automatically.
- Because `copilot-requests: write` is enabled on `microsoft/windows-365-for-agents`,
  `gh-aw` uses `${{ github.token }}` for organization-billed Copilot inference
  (no `COPILOT_GITHUB_TOKEN` secret is needed or used).

## Administrator setup checklist

Repository administrators configure one repository variable and four labels.
Maintainers with write access can opt in issues, assign `copilot`, and run manual
recovery workflows.

### 1. Confirm repository access and Actions support

1. Confirm `microsoft/windows-365-for-agents` uses `main` as its default branch.
2. Confirm **GitHub Copilot coding agent** is enabled for this repository
   (verifiable if issues can be assigned to `copilot`).
3. Confirm organization-billed Copilot CLI (`copilot-requests: write`) is enabled
   (verified on `microsoft/windows-365-for-agents`).
4. In repository **Settings > Actions > General**, ensure Actions and approved
   hosted Linux runners are available. Keep default workflow token permissions
   read-only. **You do not need to enable "Allow GitHub Actions to create and
   approve pull requests".**
5. Permit the full-SHA-pinned actions referenced by the lock-file `gh-aw-manifest`,
   including `github/gh-aw-actions/setup`, checkout, setup-node, setup-dotnet,
   github-script, and artifact actions.

### 2. Configure repository variable (zero secrets required)

In repository **Settings > Secrets and variables > Actions > Variables**, add:

| Type | Name | Value |
|---|---|---|
| Variable | `AI_LIFECYCLE_ENABLED` | `false` until bootstrap review and merge are complete, then `true` |
| Variable *(optional)* | `GH_AW_MODEL_AGENT_COPILOT` | Omit to use Copilot CLI `auto` default, or set a specific model ID (e.g., `claude-sonnet-5.5`, `gpt-5.3-codex`) without recompiling |

Notes:
- Both `ai-issue-developer.md` and `ai-pr-review.md` declare
  `permissions: copilot-requests: write`, so `gh-aw` uses `${{ github.token }}`
  for organization-billed inference (the default per-run cap is **1,000 AIC**;
  set `max-ai-credits` in the Markdown sources and recompile to change it).
- **No `COPILOT_GITHUB_TOKEN`, `GH_AW_AGENT_TOKEN`, classic PAT, repository-write
  PAT, GitHub App, Azure model key, Blueprint secret, Viewer secret, MCP token,
  or Teams state file is required.**

### 3. Create labels and protect `main`

Create these labels under repository **Issues > Labels**:

- `ai-ready`: persistent maintainer opt-in for issue triage and Copilot handoff.
- `ai-needs-info`: clarification needed before implementation.
- `ai-ready-for-copilot`: handoff spec is ready for a maintainer to assign `copilot`.
- `ai-review`: maintainer opt-in for advisory review on an external fork PR.

Only admin/maintain/write maintainers grant opt-in. The router verifies the latest
label event and the actor's live repository permissions.

Retain or strengthen `main` branch rules: require independent **human** approval,
the `Build and test` CI check, and no force push or bypass. Do not count advisory
bot feedback as human approval.

### 4. Review, validate, and merge bootstrap PR

The compiler used here is **gh-aw v1.2.2**. Reproduce and validate locks locally:

```powershell
gh extension install github/gh-aw --pin v1.2.2
gh aw version
Set-Location '<path-to-repo>'
gh aw compile ai-issue-developer ai-pr-review --validate --no-check-update
node --test .\.github\scripts\ai-lifecycle-router.test.cjs
dotnet build .\W365A-Playground-Agent\W365APlaygroundAgent.sln --configuration Release
dotnet test .\W365A-Playground-Agent\tests\W365APlaygroundAgent.Tests.csproj --configuration Release
```

Merge the reviewed PR (`#58`) into `main`. GitHub must register the compiled
workflows on the default branch before the router can dispatch them.

### 5. Enable and smoke-test the complete chain

After merging to `main` and creating the 4 labels, set `AI_LIFECYCLE_ENABLED`
to `true`:

1. Create a small, clear disposable issue (e.g., a minor doc update under `docs/`).
   Have a maintainer apply `ai-ready`.
2. Verify `AI lifecycle router` dispatches `AI issue developer`, and the agent
   posts the **Copilot Implementation Handoff** comment and adds `ai-ready-for-copilot`.
3. As a maintainer, click **Assignees → `copilot`** on the issue.
4. Verify GitHub Copilot coding agent opens a PR natively, and once ready for
   review, verify **CI (`Build and test`)** and **`AI PR review`** run cleanly.
5. Test an ambiguous issue: verify the agent asks concise clarifying questions
   and adds `ai-needs-info` (without adding `ai-ready-for-copilot`) until the author replies.
6. Verify a human same-repository non-draft PR receives an advisory review comment,
   and a fork PR stays unreviewed until a maintainer applies `ai-review`.
7. Remove `ai-ready` from a test issue and verify subsequent comments do not trigger
   triage.

## Maintainer operations

For manual recovery, use **Actions > AI lifecycle router > Run workflow** on `main`
with `develop` + issue number or `review` + PR number:

```powershell
$IssueNumber = Read-Host 'Issue number to develop'
gh workflow run ai-lifecycle-router.yml --repo microsoft/windows-365-for-agents --ref main -f operation=develop -f "item_number=$IssueNumber"
$PrNumber = Read-Host 'PR number to review'
gh workflow run ai-lifecycle-router.yml --repo microsoft/windows-365-for-agents --ref main -f operation=review -f "item_number=$PrNumber"
gh aw logs ai-issue-developer
$RunId = Read-Host 'Workflow run ID to audit'
gh aw audit "$RunId"
```

To disable automation immediately, set `AI_LIFECYCLE_ENABLED` to `false` or
disable the workflows under **Actions**. Remove `ai-ready` to stop triage on a
single issue. These actions do not cancel an already-running workflow; inspect
and cancel active runs in **Actions** if needed.

Triage is serialized per issue and review is serialized per PR. GitHub may
coalesce pending events, so the surviving run reads the latest live discussion.
This is not exactly-once processing or an atomic transaction.

## Validation and limitations

CI builds both `W365APlaygroundAgent.sln` and `W365APlaygroundAgent.Tests.csproj`
(matching `W365A-Playground-Agent/AGENTS.md`, since the solution omits the test
project). The baseline passes 80 tests with existing dependency/analyzer warnings.
Repository-wide `dotnet format --verify-no-changes` has pre-existing failures;
it is not added as a mandatory whole-repository gate.

The automation does not run the deployed Agent, Teams E2E, real MCP tools, or
Cloud PC sessions. A clean advisory review never certifies runtime functionality
or replaces required human approval.

## References

- [Creating GitHub Agentic Workflows](https://docs.github.com/en/copilot/how-tos/github-agentic-workflows/creating-github-agentic-workflows)
- [Authentication and `copilot-requests: write`](https://github.github.com/gh-aw/reference/auth/)
- [Billing and AI Credits](https://github.github.com/gh-aw/reference/billing/)
- [Triggers and actor filtering](https://github.github.com/gh-aw/reference/triggers/)
- [Safe outputs reference](https://github.github.com/gh-aw/reference/safe-outputs/)
