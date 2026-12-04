# Windows 365 for Agents Playground

A .NET 10 sample agent that drives a [Windows 365](https://learn.microsoft.com/en-us/windows-365/)
Cloud PC via natural language. Built on the
[Microsoft 365 Agents SDK](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/) for hosting,
[Microsoft Agent 365](https://learn.microsoft.com/en-us/microsoft-agent-365/) for the
agent blueprint and MCP tooling, and the
[Microsoft Agent Framework](https://learn.microsoft.com/en-us/agent-framework/) for tool
registration — with the **`mcp_W365ComputerUse`** MCP server wired up so the agent can take
screenshots, click, type, and run shell commands inside a Cloud PC.

> **Customizing this sample with a coding agent? Start with
> [Fork and customize with a coding agent](#fork-and-customize-with-a-coding-agent).**
> For live-service setup and troubleshooting, see the
> [tutorial](step-by-step-tutorial.md) and its
> [CLI compatibility caveats](#dependency-baseline-and-agent-365-sdk-20).

## What you'll learn

By following this sample end-to-end, you will:

- Build an agent on the Microsoft 365 Agents SDK and run it locally for debugging.
- Wire up the `mcp_W365ComputerUse` MCP tool so your agent can drive a Windows 365 Cloud PC.
- Forward Cloud PC screenshots back to the user as message attachments while the model
  reasons over them.
- Use `UserManagedIdentity` auth in A365 production (managed identity + Federated Identity Credential).
- Cap abuse with a **two-gate throttle**: 5 req/min global HTTP rate limit + per-user
  100 turns / 24 h rolling quota — so a runaway script can't burn unbounded LLM tokens.
- Use the **`a365` CLI** to provision the agent blueprint, grant permissions, and prepare
  the agent package. Provision and deploy Azure hosting separately.

## Prerequisites (high level)

| Goal | What you need |
|---|---|
| Build and run automated tests | .NET 10 SDK and NuGet access for initial package restore; no cloud credentials |
| Run locally with model access | + your own Azure OpenAI resource and a deployment supporting the Responses API and the sample's computer-use tools |
| Full A365 production deployment | + Azure subscription, [`a365` CLI](https://learn.microsoft.com/en-us/microsoft-agent-365/developer/agent-365-cli), Entra tenant admin (or Agent ID Developer role) |
| Full Cloud PC computer use | + [Agent 365 Frontier Program](https://adoption.microsoft.com/copilot/frontier-program/) enrollment + provisioned [Windows 365 Cloud PC agent pool](../docs/cloud-pc-pools.md) |

For exact versions, links, and the full prerequisite list, see [step-by-step-tutorial.md](step-by-step-tutorial.md).
For CLI compatibility caveats, see [Dependency baseline and Agent 365 SDK 2.0](#dependency-baseline-and-agent-365-sdk-20).

## Fork and customize with a coding agent

This workflow is for a human developer using a local coding agent. You define the
goal, choose your environment, review the changes, and approve live operations.
The coding agent helps inspect the code, plan and implement a bounded change, and
run validation. It should not need your credentials to explore, build, or test.

### 1. Fork the whole repository

This directory is a sample within
[`microsoft/windows-365-for-agents`](https://github.com/microsoft/windows-365-for-agents),
not a standalone repository. Fork the parent repository so the platform documentation,
relative links, licenses, and root .NET tool manifest remain available.

Create the fork under your chosen GitHub account or organization. You or your
coding agent can then clone it and create a working branch. For a new checkout,
replace `<your-account>` with your fork's owner:

```powershell
git clone "https://github.com/<your-account>/windows-365-for-agents.git"
Set-Location .\windows-365-for-agents
git remote add upstream https://github.com/microsoft/windows-365-for-agents.git
git switch -c customize-playground
Set-Location .\W365A-Playground-Agent
```

`origin` is your fork; `upstream` is Microsoft's source repository. Use a branch for
your changes so they stay separate from the upstream baseline.

Open the repository root in your editor and ask the coding agent to read the
[root AGENTS.md](../AGENTS.md) and [sample AGENTS.md](AGENTS.md) before proposing
changes. Both are fork-neutral guidance, not the application's runtime prompt.

### 2. Verify the unchanged checkout

Ask the coding agent to establish the unchanged baseline and explain any failures
before editing. These are the commands it should run from `W365A-Playground-Agent`:

```powershell
dotnet --version
dotnet build .\W365APlaygroundAgent.sln
dotnet test .\tests\W365APlaygroundAgent.Tests.csproj
```

Install the **.NET 10 SDK** if needed; the .NET 10 runtime alone cannot compile this
project. These build/tests need no cloud accounts or Agent 365 CLI. The tests use
fakes rather than live model or MCP endpoints.

**The solution does not include the test project.** Run the explicit test command,
not just a solution build or solution-level `dotnet test`. Record existing warnings
or failures before changing code so they can be distinguished from regressions.

### 3. Plan, implement, and review one change

You do not need cloud credentials to start changing code. Give the coding agent
one specific goal and acceptance criteria. For example:

```text
Read the root and playground AGENTS.md files. I want to change [one behavior]
so that [expected result]. Preserve [behavior that must remain unchanged].

Inspect the relevant code and propose the files to change and regression tests.
After I approve the plan, implement it and run the documented build and tests.
Explain the result and any warnings. Do not provision resources, grant permissions,
deploy, or make live model, Teams, MCP, or Cloud PC calls.
```

Use this map to discuss the scope with the coding agent:

| Customization | Starting point |
|---|---|
| Agent personality, instructions, and greetings | `AgentInstructionsTemplate` and message fields in [PlaygroundAgent.cs](src/Agent/PlaygroundAgent.cs) |
| Model/tool orchestration and computer actions | [ResponsesOrchestrator.cs](src/ComputerUse/ResponsesOrchestrator.cs); preserve the distinction between MCP transport recovery and Cloud PC session lifecycle |
| Screenshot history and Teams image delivery | [ScreenshotHistory.cs](src/ComputerUse/ScreenshotHistory.cs) and [TeamsScreenshotDelivery.cs](src/ComputerUse/TeamsScreenshotDelivery.cs) |
| User quota and global HTTP rate limit | [UserTurnLimiter.cs](src/Throttling/UserTurnLimiter.cs) and [Program.cs](src/Program.cs) |
| Viewer experience and access policy | [Screenshare/](src/Screenshare/) and the tenant/hirer checks in [PlaygroundAgent.cs](src/Agent/PlaygroundAgent.cs) |

Have the coding agent add focused regression tests in [tests/](tests/) and rerun
the build and explicit test command. Review the diff and validation results before
committing or pushing. Keep unrelated dependency upgrades and deployment changes
separate so behavior changes are easier to review.

If you are only developing and reviewing code, you can stop here. Live environment
setup is not a prerequisite for this edit/build/test loop.

### 4. Configure your environment when ready for live use

Continue here only when you need to run against real services. Build/test success
does not configure a working agent. Ask the coding agent to identify which settings
your customization needs, using the checklist below. You choose the resources and
permissions and supply any credentials directly through local or hosting
configuration, not in chat.

| Concern | Configuration to review |
|---|---|
| Model access | `AIServices:AzureOpenAI:Endpoint`, `DeploymentName`, and `ApiKey` in [appsettings.json](src/appsettings.json). Use your own resource and compatible model deployment. The orchestrator calls `/openai/v1/responses`; it does not read an `ApiVersion` setting. |
| Agent identity and permissions | Your tenant and agent blueprint, `Connections:ServiceConnection:Settings`, and `TokenValidation`. Identity creation and consent are live setup steps, not part of building the sample. |
| Available tools | [ToolingManifest.json](src/ToolingManifest.json) declares Mail and Teams as well as Windows 365 computer use. Review which capabilities you need and arrange the corresponding permissions; editing the manifest alone does not grant access. Published service audiences/scopes are not your tenant or blueprint IDs. |
| Classic Teams identity and branding | [appPackage/manifest.json](src/appPackage/manifest.json) is the checked-in classic Teams template, not the A365 publishing input. Review its app and bot IDs, names, developer information, domains, privacy/terms URLs, and referenced icons only for that packaging path. |
| A365 package identity and branding | The generated `<deploymentProjectPath>/manifest/manifest.json` and icons in the same directory are the A365 publishing inputs. Customize names, descriptions, developer information, privacy/terms URLs, and icons there; the CLI stamps identity fields from your configured blueprint. |
| Optional Watch live viewer | `Screenshare:PublicBaseUrl`, `Screenshare:AllowedTenantIds`, and `AzureAd` in [appsettings.json](src/appsettings.json). The empty tenant allowlist disables card offers; setting it does not make the viewer a general multi-tenant application. |

For the pinned Agent 365 CLI **2.0.1**, `a365 publish` resolves
`deploymentProjectPath` relative to the CLI's working directory and uses its
`manifest` subdirectory. With the templates' `"deploymentProjectPath": "."` and
the CLI run from `src`, this is `src/manifest/manifest.json`. If the directory is
absent, the CLI extracts embedded templates there. During an explicitly authorized
interactive publish, use its edit prompt to review and customize that manifest
and its icons before continuing to create `manifest/manifest.zip`.
Edits to `src/appPackage/manifest.json` are not copied into that A365 package.
See the [pinned CLI's publishing implementation](https://github.com/microsoft/Agent365-devTools/blob/v2.0.1/src/Microsoft.Agents.A365.DevTools.Cli/Commands/PublishCommand.cs#L187-L273).

Keep local credentials in .NET user secrets and deployed credentials in environment
or hosting settings, not source files. Configuration keys use `:` in user secrets
and `__` in environment variables. See [Quick start](#quick-start) for model settings.

Both [appsettings.json](src/appsettings.json) and
[launchSettings.json](src/Properties/launchSettings.json) are **tracked** templates:
ignore rules do not protect edits to them. Keep committed placeholders intact and
review any files changed by setup tooling before committing. Never commit real
API keys, client secrets, or bearer tokens.

### 5. Treat live validation and deployment separately

Live model requests, Teams messaging, MCP permissions, and Cloud PC operations need
your configured services and can consume resources or affect real data. Review and
explicitly authorize each live setup or validation step before asking the coding
agent to perform it. Follow the
[setup tutorial](step-by-step-tutorial.md) with the
[CLI compatibility caveats](#dependency-baseline-and-agent-365-sdk-20) in mind.
The [platform documentation](../docs/) explains the identity and Cloud PC lifecycle.

Before production use, enable incoming-token validation, keep development bypasses
out of production, and review viewer access and telemetry redaction. Conversation
state, per-user quotas, and screen-sharing tickets are in memory and reset on process
restart; multiple instances need an appropriate shared-state design. This sample's
local build/tests do not establish production readiness. A response from
`/api/health` only establishes that the host responds, not that model or MCP access works.

## Quick start

The following configures model access and launches the local development profile.
It is not needed for build/tests and does not provision an identity, grant MCP
permissions, or supply real development bearer tokens. For live tool use, complete
the corresponding setup in [step-by-step-tutorial.md](step-by-step-tutorial.md),
noting the [CLI compatibility caveats](#dependency-baseline-and-agent-365-sdk-20).

```powershell
# Start in W365A-Playground-Agent.
Set-Location .\src

# Keep overrides local rather than changing tracked templates.
dotnet user-secrets set "AIServices:AzureOpenAI:Endpoint" "https://<your-resource>.openai.azure.com"
dotnet user-secrets set "AIServices:AzureOpenAI:DeploymentName" "<your-model-deployment>"
dotnet user-secrets set "AIServices:AzureOpenAI:ApiKey" "<your-api-key>"

# Only run when ready to use your configured services.
dotnet run --launch-profile DevelopmentMode
```

The checked-in model settings are placeholders, not a shared demo deployment.
The orchestrator uses the v1 Responses API and does not need an `ApiVersion` setting.
The launch profile supplies placeholder bearer-token environment variables, not
working credentials.

The agent listens on `http://localhost:3978/api/messages`.

## Architecture at a glance

| Stack layer | Component | What it does |
|---|---|---|
| Hosting | `Microsoft.Agents.Hosting.AspNetCore` | Bot Framework adapter, Teams channel |
| Agent | `PlaygroundAgent : AgentApplication` (`src/Agent/PlaygroundAgent.cs`) | Turn handlers, install/uninstall, welcome message |
| LLM loop | `ResponsesOrchestrator` (`src/ComputerUse/`) | OpenAI Responses API, tool-call dispatch, screenshot forwarding |
| Tools | `ToolingManifest.json` | MCP servers (`mcp_W365ComputerUse`, etc.) |
| Throttling | `src/Throttling/` | Per-user turn quota (100 / 24h) + global HTTP rate limit (5 / min) on `/api/messages` |
| Platform | `Microsoft.Agents.A365.*` | Agent blueprint, MCP tooling, observability |

## Teams screenshot preferences

Screenshots are posted to Teams by default. Ask the agent to "stop sending screenshots"
or "show screenshots again" to change that preference for the current conversation.
The change is confirmed after the agent updates the preference; interrupting an already
running task is not guaranteed.

Text updates and Computer View are unchanged. Screenshots continue to be captured and
provided to the model, so this reduces Teams image posts, not model image processing.
Other channels and non-computer-use images retain their existing behavior.

Computer View access is provided by the application-owned **Watch live** card.
The backend `screenShareUrl` stays available to the card issuer but is omitted from
model-facing session results, so completion replies should not repeat a viewer link.
Ordinary task-related web links are unaffected.

The preference shares the conversation's in-memory lifetime and resets after a process
restart or conversation eviction. It is not a tenant-wide or permanent user setting.

Run the focused tests from this sample directory:

```powershell
dotnet test .\tests\W365APlaygroundAgent.Tests.csproj
```

## Screenshot history budget

Each model request contains at most 50 images. When necessary, the oldest completed
response/tool groups are removed together, including their screenshots and reasoning.
User instructions and the newest group are preserved; older visual/tool context may be lost.
Turns within one conversation execute serially; other conversations remain independent.
This limits images per request, not the number of screenshots a workflow can take.

## How Agent 365 concepts map to this sample

| Agent 365 concept | In this sample |
|---|---|
| Agent identity blueprint | `Connections:ServiceConnection` in `appsettings.json` (provisioned by `a365 setup all`) |
| Work IQ MCP servers | `ToolingManifest.json` (gateway scopes granted via `a365 setup permissions mcp`) |
| Agentic auth | `AgentApplication:AgenticAuthHandlerName: "agentic"` in `appsettings.json` |
| Observability baggage | `src/Telemetry/Agent365ActivityTelemetry.cs` (per-turn tenant + agent ID) |

## Dependency baseline and Agent 365 SDK 2.0

The direct package references use stable releases. Agent 365 tooling still brings
required preview transitive dependencies; the redundant direct `Azure.AI.OpenAI`
reference is intentionally omitted. Patched cryptography versions are pinned.

Agent 365 SDK 2.0 exports observability through its app-only S2S endpoint.
`Agent365ObservabilityTokenProvider` uses the configured service connection and
caches validated tokens separately for each runtime agent and tenant. It does not
retain a turn context or reuse workload OBO tokens for telemetry. MCP, Graph, Watch
live, and incoming JWT authentication remain separate and unchanged.

Azure Monitor is configured for complete trace and summary-log collection rather
than its default rate-limited sampler. Keep telemetry payload redaction enabled.

The repository-local tool manifest pins Agent 365 CLI 2.0.1. From this checkout:

```powershell
dotnet tool restore
dotnet tool run a365 --version
```

CLI 2.0.1 manages agent setup and packaging, not Azure hosting deployment. The
step-by-step tutorial was written for an older CLI; consult the
[current command reference](https://learn.microsoft.com/microsoft-agent-365/developer/reference/cli/setup)
for current setup and permission commands. Its older configuration examples also
refer to demo model values and an `ApiVersion` setting; use the current
[appsettings.json](src/appsettings.json) and [Quick start](#quick-start) above as the
model-configuration reference.

## Conversation-state retention

`ConversationState:MaxCachedConversations` sets the process-local conversation
cache's soft limit (default **100**, must be positive). Admission evicts the least
recently used idle conversations only when they have no tracked Cloud PC session
IDs. Active or queued turns and conversations tracking Cloud PCs are preserved.
If no state is eligible, the cache exceeds the limit and logs a warning.

This is not a hard memory bound or durable storage. Externally expired sessions
still need reconciliation, and a process restart loses the in-memory state.

## Throttling

Admission controls limit incoming messages, not the number of model or tool calls
one message can generate. All counters are process-local and reset on restart.

| Gate | Scope | Limit | Mechanism | Response on overflow |
|---|---|---|---|---|
| **HTTP rate limit** | All callers on one instance | Configurable, default 5 req / 1 min | Fixed-window limiter on `/api/messages`, no queue | HTTP `429 Too Many Requests` |
| **Per-caller burst limit** | Same caller identity as the turn quota, never IP | Disabled by default; optional 5 tokens/min, capacity 2 | Partitioned token buckets; one token refills every 12 seconds | Friendly retry-interval reply, not HTTP 429 |
| **Per-user turn quota** | Per `Activity.From.AadObjectId` | 100 turns / rolling 24 h | In-memory `Queue<DateTime>` per OID, prune-on-read | Friendly text reply, not 429 |

Burst rejection occurs before charging the daily quota and before model/tool work.
The per-caller limits are skipped in `BEARER_TOKEN` development mode or when
caller identity is missing; HTTP admission remains enforced. The daily quota
remains **100 turns per rolling 24 hours**.

### Admission configuration

Configure admission limits for the deployment's expected traffic and downstream
capacity through application configuration or environment variables. The same
options apply to every deployment; no environment-specific preset is required.

| Startup configuration | Default |
|---|---|
| `Throttling:MessagesPerMinute` | 5 |
| `Throttling:UserBurst:Enabled` | false |
| `Throttling:UserBurst:TokensPerMinute` | 5 |
| `Throttling:UserBurst:BurstCapacity` | 2 |

Use `__` in place of `:` for environment variables, such as
`Throttling__MessagesPerMinute`. Nonpositive rates or capacities fail startup
validation. Settings are read at startup, so changing them requires a restart.
Raising admission limits does not increase backend capacity or bound the number
of actions inside one turn.

See [step-by-step-tutorial.md → Throttling — operational notes](step-by-step-tutorial.md#throttling--operational-notes) for caveats and tuning knobs.

## Project layout

```
W365A-Playground-Agent/
├── README.md                          ← you are here
├── AGENTS.md                          ← coding-agent commands and boundaries
├── step-by-step-tutorial.md           ← step-by-step setup, deploy, troubleshoot
├── LICENSE                            ← MIT (sample code)
├── W365APlaygroundAgent.sln
├── tests/                            ← xUnit regression tests (not in the solution)
├── .gitignore                         ← C#-specific ignore rules
└── src/
    ├── W365APlaygroundAgent.csproj
    ├── Program.cs                     ← DI + endpoint mapping
    ├── Agent/PlaygroundAgent.cs       ← agent logic
    ├── Auth/                          ← JWT validation
    ├── ComputerUse/                   ← Responses API + screenshot forwarding
    ├── Screenshare/                   ← Watch live cards, viewer, and tickets
    ├── Throttling/                    ← per-user turn quota + global HTTP rate limit
    ├── Telemetry/                     ← OpenTelemetry + A365 observability
    ├── Properties/launchSettings.json ← <<PLACEHOLDER>> values (force-tracked)
    ├── appsettings.json               ← <<PLACEHOLDER>> values
    ├── a365.config.min.json           ← a365 CLI config template (minimal)
    ├── a365.config.full.json          ← a365 CLI config template (all fields)
    ├── ToolingManifest.json           ← MCP server declarations
    └── appPackage/manifest.json       ← Teams app manifest
```

## Documentation

- **[step-by-step-tutorial.md](step-by-step-tutorial.md)** — full setup, deploy, common issues
- **[Windows 365 for Agents docs](../docs/)** — platform reference (sessions, MCP tools, screen sharing)
- **MCP server references (Preview)** — the three MCP servers wired up by this sample (see `src/ToolingManifest.json`):
  - [Windows 365 for Agents](https://learn.microsoft.com/en-us/microsoft-agent-365/mcp-server-reference/windows-365-agents) — `mcp_W365ComputerUse`
  - [Work IQ Mail](https://learn.microsoft.com/en-us/microsoft-agent-365/mcp-server-reference/mail) — `mcp_MailTools`
  - [Work IQ Teams](https://learn.microsoft.com/en-us/microsoft-agent-365/mcp-server-reference/teams) — `mcp_TeamsServer`
- [Microsoft Agent 365 Developer Docs](https://learn.microsoft.com/en-us/microsoft-agent-365/developer/)
- [Microsoft 365 Agents SDK](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/)
- [Microsoft Agent Framework](https://learn.microsoft.com/en-us/agent-framework/)

## Contributing & license

See [CONTRIBUTING.md](../CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) at the repo root.

Code in this sample folder is licensed under the [MIT License](LICENSE). Documentation across the rest of the repo is under [CC-BY-4.0](../LICENSE.md).
