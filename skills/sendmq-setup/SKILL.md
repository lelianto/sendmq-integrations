---
name: sendmq-setup
description: Set up SendMQ in a codebase or CI pipeline — choose between @sendmq/sdk, @sendmq/cli, sendmq.yaml GitOps sync, and @sendmq/mcp; configure scoped API keys and environment variables safely.
---

# SendMQ Setup

Use this skill when adding SendMQ to an application, setting up a workspace connection for an AI coding tool, or wiring SendMQ into CI/CD.

## 1. Pick the Right Integration Surface

| Goal | Recommended Tool |
| --- | --- |
| Enqueue jobs / publish webhooks from app code (Node/TS) | `@sendmq/sdk` |
| Enqueue jobs / publish webhooks from Python, Go, or other languages | Direct HTTPS requests using [OpenAPI 3.1](https://sendmq.com/docs/openapi.yaml) |
| Manage schedules & webhook endpoints as code (GitOps / CI) | `sendmq.yaml` + `@sendmq/cli` (`sendmq diff` / `sendmq apply`) + `sendmq/sync` GitHub Action |
| Trigger a job or webhook event from GitHub Actions | `sendmq/trigger-job` GitHub Action or `npx @sendmq/cli jobs create` |
| Inspect failed jobs & attempts interactively from an AI coding tool | `@sendmq/mcp` (workspace stdio server) + `https://sendmq.com/mcp` (public docs server) |

## 2. Environment Variables

Always read credentials from environment variables — never hardcode API keys in code or `sendmq.yaml`.

```bash
SENDMQ_API_KEY="smq_live_..."      # Scoped workspace API key
SENDMQ_API_URL="https://sendmq.com" # Optional; override for self-hosted or local (http://localhost:8080)
SENDMQ_WEBHOOK_SECRET="whsec_..."   # Returned once when creating a webhook endpoint
```

## 3. Principle of Least Privilege (API Key Scopes)

Recommend separate, narrowly scoped keys per integration:
- **AI Read-Only Inspector (MCP):** `jobs:read`, `schedules:read`, `usage:read`, `ai:read`
- **App Producer (Jobs & Webhooks):** `jobs:write`, `jobs:read`, `webhooks:write`
- **CI/CD Declarative Sync (`sendmq.yaml`):** `schedules:read`, `schedules:write`, `webhooks:read`, `webhooks:write`
- **AI Jobs & Batches:** `ai:read`, `ai:write` (and `SENDMQ_MCP_ENABLE_AI_WRITES=true` when using MCP)

> Control-plane routes (`/v1/members*`, `/v1/secrets*`, `/v1/audit-logs`, `/v1/billing/*` mutations) and `secret_references` require a signed-in owner/admin session, not an API key.

## 4. Quick Install Commands

### TypeScript SDK
```bash
npm install @sendmq/sdk
```

```ts
import { SendMQ } from "@sendmq/sdk";

export const sendmq = new SendMQ({
  apiKey: process.env.SENDMQ_API_KEY!,
  baseURL: process.env.SENDMQ_API_URL, // defaults to https://sendmq.com
});
```

### CLI & Declarative Config
```bash
npx @sendmq/cli init
npx @sendmq/cli diff
npx @sendmq/cli apply --dry-run
```

### Workspace MCP Client Config
```json
{
  "mcpServers": {
    "sendmq-workspace": {
      "command": "npx",
      "args": ["--yes", "--package=@sendmq/mcp@1.0.0", "sendmq-mcp"],
      "env": {
        "SENDMQ_API_KEY": "${SENDMQ_API_KEY}"
      }
    }
  }
}
```
Set `SENDMQ_MCP_ENABLE_WRITES=true` only when the user explicitly wants the MCP client to enqueue jobs or create schedules.

## 5. Production Destination Rules

- Target URLs in production must be publicly reachable **HTTPS** endpoints on port **443** (SendMQ enforces SSRF protection and blocks private/loopback IPs in production).
- Request bodies are decoded **strictly**: unknown JSON fields are rejected with `400 INVALID_JSON`.
