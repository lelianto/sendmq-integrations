import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

const execFileAsync = promisify(execFile);
const TRIGGER_SCRIPT = resolve(import.meta.dirname, "../trigger-job/index.mjs");
const SYNC_SCRIPT = resolve(import.meta.dirname, "../sync/index.mjs");

test("trigger dry run keeps request secrets out of logs and outputs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sendmq-dry-run-"));
  try {
    const outFile = join(dir, "output.txt");
    const { stdout } = await execFileAsync(process.execPath, [TRIGGER_SCRIPT], {
      env: {
        ...process.env,
        "INPUT_API-KEY": "test-key",
        "INPUT_DRY-RUN": "true",
        INPUT_MODE: "job",
        INPUT_URL: "https://example.com/?token=sensitive-url-value",
        INPUT_HEADERS: '{"Authorization":"sensitive-header-value"}',
        INPUT_BODY: '{"value":"sensitive-body-value"}',
        "INPUT_IDEMPOTENCY-KEY": "sensitive-idempotency-value",
        GITHUB_OUTPUT: outFile,
        GITHUB_STEP_SUMMARY: "",
      },
    });
    assert.match(stdout, /"dry_run": true/);
    assert.doesNotMatch(stdout + readFileSync(outFile, "utf8"), /sensitive-/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sync ignores an API URL from the checked-out config", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sendmq-sync-url-"));
  try {
    writeFileSync(join(dir, "sendmq.json"), JSON.stringify({
      version: 1,
      api_url: "https://untrusted.example",
      schedules: [{ schedule_type: "cron", expression: "rate(1 hour)", url: "https://destination.example" }],
    }));
    const capture = join(dir, "capture.mjs");
    writeFileSync(capture, `
      import assert from "node:assert/strict";
      globalThis.fetch = async (url, options) => {
        assert.equal(url, "https://sendmq.com/v1/schedules");
        assert.equal(options.headers.Authorization, "Bearer test-key");
        return Response.json({ schedules: [] });
      };
    `);
    const { stdout } = await execFileAsync(process.execPath, ["--import", pathToFileURL(capture).href, SYNC_SCRIPT], {
      cwd: dir,
      env: {
        ...process.env,
        "INPUT_API-KEY": "test-key",
        "INPUT_API-URL": "",
        SENDMQ_API_URL: "",
        INPUT_FILE: "sendmq.json",
        INPUT_MODE: "diff",
        INPUT_PRUNE: "false",
        GITHUB_OUTPUT: "",
        GITHUB_STEP_SUMMARY: "",
      },
    });
    assert.match(stdout, /create=1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sync only interpolates allowlisted variables and omits values from CI output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sendmq-sync-env-"));
  try {
    const configPath = join(dir, "sendmq.json");
    const summaryFile = join(dir, "summary.md");
    const outputFile = join(dir, "output.txt");
    writeFileSync(configPath, JSON.stringify({
      version: 1,
      schedules: [{
        schedule_type: "cron",
        expression: "rate(1 hour)",
        url: "https://destination.example/${APP_TOKEN}",
        headers: { Authorization: "${OTHER_SECRET:-fallback}" },
      }],
    }));
    const capture = join(dir, "capture.mjs");
    writeFileSync(capture, `
      import assert from "node:assert/strict";
      globalThis.fetch = async (_url, options) => {
        if (options.method === "GET") return Response.json({ schedules: [] });
        const payload = JSON.parse(options.body);
        assert.equal(payload.url, "https://destination.example/sensitive-url");
        assert.equal(payload.headers.Authorization, "fallback");
        return Response.json({ id: "sched_1" });
      };
    `);
    const { stdout } = await execFileAsync(process.execPath, ["--import", pathToFileURL(capture).href, SYNC_SCRIPT], {
      env: {
        ...process.env,
        "INPUT_API-KEY": "test-key",
        "INPUT_CONFIG-ENV": "APP_TOKEN",
        APP_TOKEN: "sensitive-url",
        OTHER_SECRET: "sensitive-runner-secret",
        INPUT_FILE: configPath,
        INPUT_MODE: "apply",
        INPUT_PRUNE: "false",
        "INPUT_DRY-RUN": "false",
        GITHUB_OUTPUT: outputFile,
        GITHUB_STEP_SUMMARY: summaryFile,
      },
    });
    assert.match(stdout, /create=1/);
    assert.doesNotMatch(stdout + readFileSync(summaryFile, "utf8") + readFileSync(outputFile, "utf8"), /sensitive-|destination\.example/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function startMockServer() {
  const requests = [];
  const schedules = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : null;
    requests.push({ method: req.method, path: req.url, headers: req.headers, body });

    const json = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };

    if (req.method === "POST" && req.url === "/v1/jobs") {
      return json(202, {
        id: "job_ci_1",
        queue: body.queue ?? "default",
        status: "pending",
        status_url: "/v1/jobs/job_ci_1",
        delivery_id: "del_ci_1",
      });
    }
    if (req.method === "POST" && req.url === "/v1/webhooks/deliver") {
      return json(202, {
        event_id: "evt_ci_1",
        event_type: body.event_type,
        deliveries: [{ id: "job_w1", delivery_id: "del_w1", endpoint_id: "ep_1", status: "pending" }],
      });
    }
    if (req.method === "GET" && req.url === "/v1/schedules") {
      return json(200, { schedules });
    }
    if (req.method === "POST" && req.url === "/v1/schedules") {
      const created = {
        id: `sch_${schedules.length + 1}`,
        schedule_type: body.schedule_type,
        expression: body.expression,
        timezone: body.timezone ?? "UTC",
        target_url: body.url,
        http_method: body.method ?? "POST",
        status: body.status ?? "active",
      };
      schedules.push(created);
      return json(201, created);
    }
    return json(404, { error: { code: "NOT_FOUND", message: "Not found" } });
  });

  return new Promise((resolveServer) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolveServer({
        baseURL: `http://127.0.0.1:${port}`,
        requests,
        schedules,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(r);
          }),
      });
    });
  });
}

test("trigger-job action enqueues job with auto Idempotency-Key and writes GITHUB_OUTPUT", async () => {
  const mock = await startMockServer();
  const dir = mkdtempSync(join(tmpdir(), "sendmq-act-"));
  try {
    const outFile = join(dir, "output.txt");
    const summaryFile = join(dir, "summary.md");
    writeFileSync(outFile, "");
    writeFileSync(summaryFile, "");

    await execFileAsync(process.execPath, [TRIGGER_SCRIPT], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: outFile,
        GITHUB_STEP_SUMMARY: summaryFile,
        GITHUB_REPOSITORY: "acme/app",
        GITHUB_RUN_ID: "42",
        GITHUB_RUN_ATTEMPT: "2",
        GITHUB_JOB: "deploy",
        "INPUT_API-KEY": "smq_test",
        "INPUT_API-URL": mock.baseURL,
        INPUT_MODE: "job",
        INPUT_URL: "https://api.acme.com/warm-cache",
        INPUT_BODY: '{"sha":"abc"}',
      },
    });

    assert.equal(mock.requests.length, 1);
    assert.equal(mock.requests[0].headers["idempotency-key"], "acme/app:42:2:deploy");
    const outputs = readFileSync(outFile, "utf8");
    assert.match(outputs, /job_id=job_ci_1/);
    assert.match(readFileSync(summaryFile, "utf8"), /SendMQ Job Enqueued/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await mock.close();
  }
});

test("sync action diffs and applies sendmq.yaml and writes step summary", async () => {
  const mock = await startMockServer();
  const dir = mkdtempSync(join(tmpdir(), "sendmq-sync-act-"));
  try {
    const cfgFile = join(dir, "sendmq.yaml");
    const outFile = join(dir, "output.txt");
    const summaryFile = join(dir, "summary.md");
    writeFileSync(outFile, "");
    writeFileSync(summaryFile, "");
    writeFileSync(
      cfgFile,
      `version: 1
schedules:
  - name: hourly-sync
    schedule_type: cron
    expression: "rate(1 hour)"
    url: "\${APP_URL}/api/sync"
    method: POST
`,
    );

    await execFileAsync(process.execPath, [SYNC_SCRIPT], {
      cwd: dir,
      env: {
        ...process.env,
        APP_URL: "https://api.acme.com",
        "INPUT_CONFIG-ENV": "APP_URL",
        GITHUB_OUTPUT: outFile,
        GITHUB_STEP_SUMMARY: summaryFile,
        "INPUT_API-KEY": "smq_test",
        "INPUT_API-URL": mock.baseURL,
        INPUT_FILE: "sendmq.yaml",
        INPUT_MODE: "apply",
      },
    });

    assert.equal(mock.schedules.length, 1);
    const outputs = readFileSync(outFile, "utf8");
    assert.match(outputs, /create_count=1/);
    assert.match(outputs, /changes_count=1/);
    assert.match(readFileSync(summaryFile, "utf8"), /SendMQ Sync \(Applied\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await mock.close();
  }
});
