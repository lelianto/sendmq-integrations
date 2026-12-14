---
name: sendmq-webhooks
description: Register SendMQ webhook endpoints, publish webhook events, and implement Standard Webhooks / X-SendMQ-Signature verification in Node.js, Go, or Python.
---

# SendMQ Webhooks

Use this skill when publishing outbound webhooks through SendMQ or implementing a webhook receiver endpoint.

## 1. Publishing Events

Use `POST /v1/webhooks/deliver` (or `sendmq.webhooks.publishEvent`) with a deterministic `Idempotency-Key`:

```ts
const published = await sendmq.webhooks.publishEvent(
  {
    event_type: "invoice.paid",
    payload: { invoice_id: "inv_456", amount_cents: 1900 },
  },
  { idempotencyKey: "invoice.paid:inv_456" },
);
```

## 2. Verifying Incoming Signatures (Required for Receivers)

SendMQ dual-emits:
- **Standard Webhooks headers:** `webhook-id`, `webhook-timestamp`, `webhook-signature`
- **SendMQ header:** `X-SendMQ-Signature` (and `X-SendMQ-Signature-Next` during zero-downtime secret rotation)

**CRITICAL:** Always verify against the **raw request body bytes/string** BEFORE parsing JSON.

### Node.js / TypeScript (Next.js App Router)
```ts
import { verifyWebhookSignature } from "@sendmq/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const valid = await verifyWebhookSignature({
    rawBody,
    headers: req.headers,
    secret: process.env.SENDMQ_WEBHOOK_SECRET!,
    toleranceSeconds: 300,
  });

  if (!valid) {
    return new Response("Invalid signature", { status: 401 });
  }

  const event = JSON.parse(rawBody);
  // Process idempotently using webhook-id header
  return Response.json({ ok: true });
}
```

### Receiver Best Practices
1. Read raw body first (`req.text()` in Fetch/Next.js, `express.raw({ type: "application/json" })` in Express).
2. Deduplicate using the `webhook-id` header (delivery is at-least-once).
3. Return `2xx` quickly (under timeout); offload slow work to a background job if needed.
4. During secret rotation, accept both current and next secret until cutover completes.

## 3. Testing Endpoints

Send a signed test delivery via CLI:
```bash
npx @sendmq/cli webhooks endpoints test <endpoint_id> --json
```
Or register endpoints declaratively in `sendmq.yaml` and sync with `npx @sendmq/cli apply`.
