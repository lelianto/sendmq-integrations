import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { loadConfig, SendMQCLIClient, planSync, applySync, formatPlanMarkdown } from "../../cli/src/index.mjs";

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

async function run() {
  const apiKey = getInput("api-key", { required: true });
  const file = getInput("file") || undefined;
  const mode = getInput("mode", { defaultValue: "diff" });
  const dryRun = getInput("dry-run", { defaultValue: "false" }).toLowerCase() === "true";
  const prune = getInput("prune", { defaultValue: "false" }).toLowerCase() === "true";

  if (mode !== "diff" && mode !== "apply") {
    throw new Error(`Invalid mode '${mode}'. Expected 'diff' or 'apply'.`);
  }

  const allowedEnvNames = getInput("config-env").split(/\s+/).filter(Boolean);
  if (allowedEnvNames.some((name) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.startsWith("INPUT_") || name === "SENDMQ_API_KEY")) {
    throw new Error("Invalid config-env variable name");
  }
  const env = Object.fromEntries(allowedEnvNames.map((name) => [name, process.env[name]]));
  const { config } = loadConfig(file, { env });
  // The checked-out configuration can be edited independently of the workflow's trusted inputs.
  const apiUrl = getInput("api-url") || process.env.SENDMQ_API_URL || "https://sendmq.com";
  const client = new SendMQCLIClient({ apiKey, baseURL: apiUrl });

  const plan = await planSync(config, client, { prune });
  const applied = mode === "apply";
  if (applied) {
    await applySync(plan, client, { dryRun });
  }

  const markdown = formatPlanMarkdown(plan, { applied, dryRun, includeDetails: false });
  const changesCount = plan.summary.create + plan.summary.update + plan.summary.delete;
  console.log(`SendMQ sync plan (create=${plan.summary.create}, update=${plan.summary.update}, delete=${plan.summary.delete}).`);

  setOutput("changes_count", changesCount);
  setOutput("create_count", plan.summary.create);
  setOutput("update_count", plan.summary.update);
  setOutput("delete_count", plan.summary.delete);
  setOutput("summary", markdown);

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
}

run().catch(() => {
  console.error("::error::SendMQ sync failed. Check the configuration, API URL, and key permissions.");
  process.exit(1);
});
