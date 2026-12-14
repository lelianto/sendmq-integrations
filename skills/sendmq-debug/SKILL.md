---
name: sendmq-debug
description: Diagnose failed SendMQ HTTP jobs, inspect delivery attempts, trace AI callback deliveries, and replay or retry failed deliveries safely via MCP or CLI.
---

# SendMQ Debugging & Incident Triage

Use this skill when investigating failed jobs, webhook delivery failures, schedule sync issues, or AI job callbacks.

## 1. Diagnostic Workflow

Follow this read-only-first workflow before retrying anything:

1. **List failed or retrying jobs**
   - MCP: use the workspace read tools to list jobs with `status: "failed"` or `status: "retrying"`.
   - CLI: `npx @sendmq/cli jobs list --status failed --limit 20 --json`
2. **Inspect job metadata & attempts**
   - CLI:
     ```bash
     npx @sendmq/cli jobs get <job_id> --json
     npx @sendmq/cli jobs attempts <job_id> --json
     ```
   - Check `http_status`, `duration_ms`, `error_code`, `error_message`, and `response_excerpt`.
3. **Classify the root cause**
   - `400` / `401` / `403` / `404` / `422`: Receiver rejected the request (auth header, payload schema, or signature mismatch). Fix receiver or headers before retrying.
   - `408` / `429` / `5xx` / timeout: Transient receiver or rate-limit failure. Safe to retry once receiver recovers.
   - SSRF / DNS / TLS error: Verify the target URL is publicly reachable HTTPS on port 443.
4. **Trace AI job + callback together**
   - MCP: call `sendmq_inspect_ai_delivery` (requires `ai:read` + `jobs:read`).
5. **Check schedule sync health**
   - CLI: `npx @sendmq/cli schedules get <schedule_id> --json`
   - Look at `sync_status` (`synced` vs `sync_error`) and `sync_error`.

## 2. Safe Recovery Actions

Only after confirming the receiver is healthy and idempotent:
- Retry a single job: `npx @sendmq/cli jobs retry <job_id> --json`
- Cancel an unwanted retrying job: `npx @sendmq/cli jobs cancel <job_id> --json`
- Run a paused schedule once to verify fix: `npx @sendmq/cli schedules run-once <schedule_id> --json`
