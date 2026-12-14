import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

function getInput(name, { required = false, defaultValue = "" } = {}) {
  const envKey = `INPUT_${name.replace(/ /g, "_").toUpperCase()}`;
  const raw = process.env[envKey] ?? "";
  const val = raw.trim() || defaultValue;
  if (required && !val) {
    throw new Error(`Missing required input: ${name}`);
  }
  return val;
}

function setOutput(name, value) {
  if (value === undefined || value === null) return;
  const outputPath = process.env.GITHUB_OUTPUT;
  const str = String(value);
  if (outputPath) {
    if (str.includes("\n")) {
      const delimiter = `SENDMQ_EOF_${randomUUID()}`;
      appendFileSync(outputPath, `${name}<<${delimiter}\n${str}\n${delimiter}\n`);
    } else {
      appendFileSync(outputPath, `${name}=${str}\n`);
    }
  }
}

function writeSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    appendFileSync(summaryPath, `${markdown}\n`);
  }
}

function parseOptionalJSON(raw, inputName) {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in input '${inputName}'`);
  }
}

async function run() {
  const apiKey = getInput("api-key", { required: true });
  const apiUrl = getInput("api-url", { defaultValue: "https://sendmq.com" }).replace(/\/+$/, "");
  const mode = getInput("mode", { defaultValue: "job" });
  const dryRun = getInput("dry-run", { defaultValue: "false" }).toLowerCase() === "true";

  const defaultIdem = [
    process.env.GITHUB_REPOSITORY || "local",
    process.env.GITHUB_RUN_ID || "0",
    process.env.GITHUB_RUN_ATTEMPT || "1",
    process.env.GITHUB_JOB || "job",
  ].join(":");
  const idempotencyKey = getInput("idempotency-key") || defaultIdem;

  let endpoint;
  let body;

  if (mode === "job") {
    const url = getInput("url", { required: true });
    body = {
      url,
      method: getInput("method", { defaultValue: "POST" }).toUpperCase(),
    };
    const headers = parseOptionalJSON(getInput("headers"), "headers");
    if (headers) body.headers = headers;
    const payload = parseOptionalJSON(getInput("body"), "body");
    if (payload !== undefined) body.body = payload;
    const queue = getInput("queue");
    if (queue) body.queue = queue;
    const delay = getInput("delay-seconds");
    if (delay) body.delay_seconds = Number.parseInt(delay, 10);
    const maxAttempts = getInput("max-attempts");
    if (maxAttempts) body.retry = { max_attempts: Number.parseInt(maxAttempts, 10) };
    endpoint = "/v1/jobs";
  } else if (mode === "webhook") {
    const eventType = getInput("event-type", { required: true });
    const payload = parseOptionalJSON(getInput("payload", { required: true }), "payload");
    body = { event_type: eventType, payload };
    const endpointIds = getInput("endpoint-ids");
    if (endpointIds) {
      body.endpoint_ids = endpointIds
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    endpoint = "/v1/webhooks/deliver";
  } else {
    throw new Error(`Invalid mode '${mode}'. Expected 'job' or 'webhook'.`);
  }

  if (dryRun) {
    const preview = { dry_run: true, endpoint };
    console.log(JSON.stringify(preview, null, 2));
    setOutput("response_json", JSON.stringify(preview));
    writeSummary(`### SendMQ Trigger (Dry-Run)\n\n- **Endpoint:** \`POST ${endpoint}\``);
    return;
  }

  const maxRetries = 2;
  let res;
  let text = "";
  let data = {};
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`${apiUrl}${endpoint}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": idempotencyKey,
          "User-Agent": "sendmq-github-action/0.1.0",
        },
        body: JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(35_000),
      });
    } catch (err) {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
        continue;
      }
      throw err;
    }

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      throw new Error(`SendMQ ${endpoint} returned HTTP ${res.status}. Check the configured API URL.`);
    }
    text = await res.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    } else {
      data = {};
    }

    if (res.ok) break;

    if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
      const retryAfter = Number.parseInt(res.headers.get("retry-after") ?? "", 10);
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 200 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, Math.min(delayMs, 5000)));
      continue;
    }

    throw new Error(`SendMQ ${endpoint} failed with HTTP ${res.status}`);
  }

  setOutput("response_json", JSON.stringify(data));
  if (mode === "job") {
    setOutput("job_id", data.id);
    setOutput("status", data.status);
    setOutput("status_url", data.status_url);
    setOutput("delivery_id", data.delivery_id);
    console.log("Enqueued SendMQ job.");
    writeSummary(
      "### SendMQ Job Enqueued",
    );
  } else {
    setOutput("event_id", data.event_id);
    console.log("Published SendMQ webhook event.");
    writeSummary(
      "### SendMQ Webhook Published",
    );
  }
}

run().catch((err) => {
  const message = err.message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  console.error(`::error::${message}`);
  process.exit(1);
});
