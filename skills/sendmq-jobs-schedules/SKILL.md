---
name: sendmq-jobs-schedules
description: Enqueue idempotent HTTP background jobs, configure retry policies, create timezone-aware cron/one-time schedules, and manage them declaratively with sendmq.yaml.
---

# SendMQ Jobs & Schedules

Use this skill when creating HTTP background jobs, recurring cron schedules, one-time delayed runs, or declarative `sendmq.yaml` configs.

## 1. Enqueuing HTTP Jobs (`POST /v1/jobs`)

Always supply a deterministic `Idempotency-Key` so retries never create duplicate jobs.

```ts
import { SendMQ } from "@sendmq/sdk";

const sendmq = new SendMQ({ apiKey: process.env.SENDMQ_API_KEY! });

const job = await sendmq.jobs.create(
  {
    url: "https://api.example.com/internal/process-order",
    method: "POST",
    headers: { "X-Internal-Token": process.env.INTERNAL_TOKEN! },
    body: { order_id: "ord_123" },
    queue: "orders",
    delay_seconds: 0,
    retry: {
      max_attempts: 5,
      initial_backoff_ms: 1000,
      max_backoff_ms: 60000,
    },
  },
  { idempotencyKey: `order-process:ord_123` },
);
```

### Delivery & Retry Rules
- Delivery is **at-least-once**; receivers MUST be idempotent.
- Automatic exponential backoff retries trigger on network errors, timeouts, `408`, `429`, and `5xx`.
- Reusing an `Idempotency-Key` with a different payload returns `409 IDEMPOTENCY_CONFLICT`.

## 2. Creating Schedules (`POST /v1/schedules`) — Critical Field Names

SendMQ uses **strict JSON decoding** (unknown fields fail with `400 INVALID_JSON`). Pay close attention to request vs. response field names:
- **Request fields:** `url` and `method`
- **Response fields:** `target_url` and `http_method`
- Never send `target_url` or `http_method` in `POST /v1/schedules` or `PATCH /v1/schedules/{id}`.

### Expression Formats
- `schedule_type: "cron"` → AWS EventBridge format: `cron(0 9 * * ? *)` or `rate(15 minutes)`
- `schedule_type: "one_time"` → RFC3339 timestamp or `at(2026-12-31T23:59:00)`
- `timezone` → IANA timezone string (e.g., `Asia/Jakarta`, `UTC`, `America/New_York`).

### Safe Rollout Pattern
Create new schedules with `status: "paused"`, run a manual test via `POST /v1/schedules/{id}/run-once` (or `sendmq schedules run-once <id>`), then activate (`status: "active"`).

## 3. Declarative Setup via `sendmq.yaml` (Recommended for Repos & CI)

Define schedules and webhook endpoints in `sendmq.yaml` at the repo root:

```yaml
# yaml-language-server: $schema=https://sendmq.com/schemas/sendmq.v1.json
version: 1

schedules:
  - name: nightly-reconciliation
    schedule_type: cron
    expression: "cron(0 2 * * ? *)"
    timezone: Asia/Jakarta
    url: "${APP_BASE_URL}/api/jobs/reconcile"
    method: POST
    status: active
    headers:
      Authorization: "Bearer ${INTERNAL_JOB_TOKEN}"
    retry:
      max_attempts: 5

webhook_endpoints:
  - url: "${APP_BASE_URL}/api/webhooks/sendmq"
    enabled: true
    event_types:
      - "order.created"
      - "order.paid"
```

Preview and apply changes safely:
```bash
npx @sendmq/cli diff -f sendmq.yaml
npx @sendmq/cli apply -f sendmq.yaml --dry-run
npx @sendmq/cli apply -f sendmq.yaml
```
