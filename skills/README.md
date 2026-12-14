# SendMQ Agent Skills

Installable Agent Skills (`SKILL.md`) that teach AI coding tools (Antigravity, Claude Code, Cursor, Codex, Windsurf) how to set up, configure, and debug SendMQ accurately.

## Included Skills

| Skill | Purpose |
| --- | --- |
| [`sendmq-setup`](sendmq-setup/SKILL.md) | Choose between `@sendmq/sdk`, `@sendmq/cli`, MCP, and `sendmq.yaml`; configure scoped API keys and env vars. |
| [`sendmq-jobs-schedules`](sendmq-jobs-schedules/SKILL.md) | Enqueue idempotent HTTP jobs, create timezone-aware schedules without strict-JSON mistakes, and manage schedules declaratively with `sendmq.yaml`. |
| [`sendmq-webhooks`](sendmq-webhooks/SKILL.md) | Register webhook endpoints, publish events, and verify Standard Webhooks / `X-SendMQ-Signature` signatures in Node.js, Go, and Python. |
| [`sendmq-debug`](sendmq-debug/SKILL.md) | Investigate failed jobs, inspect HTTP attempts, replay deliveries, and trace AI callback deliveries via MCP or CLI. |

## How to Use

### Option 1: Copy into your project
Copy the skill folders into your AI tool's skills directory:
- **Antigravity:** `.agents/skills/` or `~/.gemini/antigravity/skills/`
- **Claude Code / Codex:** `.agents/skills/` or `.claude/skills/`
- **Cursor:** `.cursor/skills/`

### Option 2: Pair with SendMQ MCP & CLI
For live workspace inspection and setup from your AI coding tool:
1. Connect `@sendmq/mcp` (read-only by default, opt-in writes via `SENDMQ_MCP_ENABLE_WRITES=true`).
2. Or install `@sendmq/cli` (`npx @sendmq/cli`) and manage resources declaratively via `sendmq.yaml`.
