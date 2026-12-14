import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { fullVerifySteps } from "./full-verify.mjs";

const fullSha = /^[0-9a-f]{40}$/;
const requiredRuns = [
  "pnpm install --frozen-lockfile",
  "pnpm run backend:check",
  "pnpm exec playwright install --with-deps chromium",
  "pnpm run verify:full -- --skip-install",
  'SITE_URL=https://electrotutor.org BASE_PATH=/ BUILD_OUTPUT_DIR="$RUNNER_TEMP/electrotutor-production-seo" pnpm run build',
  "pnpm check:staging",
];
const requiredActions = [
  "actions/checkout",
  "pnpm/setup",
  "astral-sh/setup-uv",
  "actions/configure-pages",
  "actions/upload-pages-artifact",
  "actions/deploy-pages",
];
const requiredFullVerifyCommands = [
  "install --frozen-lockfile",
  "run check:hygiene",
  "run check:ci-workflow",
  "run check",
  "run lint",
  "run test",
  "run test:e2e:root",
  "run build",
  "run test:e2e:production-smoke",
  "audit --audit-level high",
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function actionRef(step) {
  if (typeof step?.uses !== "string") return null;
  const separator = step.uses.lastIndexOf("@");
  if (separator < 1) return null;
  return { action: step.uses.slice(0, separator), ref: step.uses.slice(separator + 1) };
}

export function validateFullVerifyContract(steps) {
  const commands = steps.map((args) => args.join(" "));
  assert(
    commands.length === requiredFullVerifyCommands.length &&
      requiredFullVerifyCommands.every((command, index) => commands[index] === command),
    "Full verification steps must preserve the required gate order.",
  );
}

export function validatePagesWorkflow(source, fullVerificationSteps = fullVerifySteps) {
  validateFullVerifyContract(fullVerificationSteps);
  const workflow = parse(source);
  const verify = workflow?.jobs?.verify;
  const deploy = workflow?.jobs?.deploy;
  assert(verify, "Workflow must define a verify job.");
  assert(deploy, "Workflow must define a deploy job.");
  assert(deploy.needs === "verify", "Deploy must depend directly on verify.");
  const manual = "github.ref == 'refs/heads/main' && github.event_name == 'workflow_dispatch' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner && inputs.accepted_sha == github.sha";
  assert(Object.keys(workflow.on ?? {}).join() === "workflow_dispatch"
    && workflow.on.workflow_dispatch?.inputs?.accepted_sha?.required === true
    && verify.if === manual && deploy.if === manual && deploy.environment?.name === "github-pages",
    "Only manual publication by the owner for the accepted main SHA is allowed.");
  assert(workflow?.concurrency?.["cancel-in-progress"] === true, "Stale runs must be cancelled.");
  assert(workflow.permissions == null, "Permissions must be scoped to individual jobs.");
  assert(verify.permissions?.contents === "read", "Verify must have contents: read.");
  assert(verify.permissions?.pages === "read", "Verify must have pages: read for Pages configuration.");
  assert(Object.keys(verify.permissions).length === 2, "Verify permissions must be minimal.");
  assert(deploy.permissions?.pages === "write", "Deploy must have pages: write.");
  assert(deploy.permissions?.["id-token"] === "write", "Deploy must have id-token: write.");
  assert(deploy.permissions?.actions === "read", "Deploy must have actions: read.");
  assert(Object.keys(deploy.permissions).length === 3, "Deploy permissions must be minimal.");

  const verifySteps = verify.steps ?? [];
  const deploySteps = deploy.steps ?? [];
  const allSteps = [...verifySteps, ...deploySteps];
  const runs = verifySteps.map((step) => step.run).filter(Boolean);
  for (const [index, command] of requiredRuns.entries()) {
    assert(runs.includes(command), `Verify is missing required command: ${command}`);
    if (index > 0) {
      assert(
        runs.indexOf(requiredRuns[index - 1]) < runs.indexOf(command),
        "Verify prerequisite commands must preserve the required order.",
      );
    }
  }

  const checkout = verifySteps.find((step) => actionRef(step)?.action === "actions/checkout");
  assert(checkout?.with?.["persist-credentials"] === false, "Checkout credentials must not persist.");

  const uploadIndex = verifySteps.findIndex(
    (step) => actionRef(step)?.action === "actions/upload-pages-artifact",
  );
  const verificationIndex = verifySteps.findIndex(
    (step) => step.run === "pnpm run verify:full -- --skip-install",
  );
  assert(uploadIndex > verifySteps.findIndex(step => step.run === "pnpm check:staging"), "Isolation must precede upload.");
  assert(uploadIndex > verificationIndex, "Pages artifact must be uploaded only after full verification.");
  assert(verifySteps[uploadIndex]?.with?.path === "./dist", "Only dist must be uploaded.");
  assert(
    deploySteps.some((step) => actionRef(step)?.action === "actions/deploy-pages"),
    "Deploy must consume the uploaded Pages artifact.",
  );
  assert(
    deploySteps.length === 1 && actionRef(deploySteps[0])?.action === "actions/deploy-pages",
    "Deploy must contain only deploy-pages and must not checkout, install or rebuild.",
  );

  const actionRefs = allSteps.map(actionRef).filter(Boolean);
  for (const action of requiredActions) {
    assert(actionRefs.some((entry) => entry.action === action), `Workflow is missing ${action}.`);
  }
  for (const { action, ref } of actionRefs) {
    assert(fullSha.test(ref), `${action} must be pinned to a full commit SHA.`);
  }

  const browser = verifySteps.find((step) => step.name === "Start reproducible Chromium");
  assert(browser && verifySteps.indexOf(browser) < verificationIndex,
    "Pinned Chromium must start before full verification.");
  assert(/mcr\.microsoft\.com\/playwright:v[\d.]+-noble@sha256:[0-9a-f]{64}/.test(browser.run),
    "Chromium image must use a version and immutable digest.");
  assert(browser.run.includes("--publish 127.0.0.1:49301:3000") &&
    browser.run.includes('dst=/opt/playwright-core,readonly') && browser.run.includes("--user pwuser"),
    "Chromium must bind loopback and mount only locked core read-only as pwuser.");
  assert(verifySteps[verificationIndex].env?.PW_TEST_CONNECT_WS_ENDPOINT === "ws://127.0.0.1:49301/",
    "Full verification must use the owned loopback Chromium endpoint.");
  assert(verifySteps.some((step) => step.name === "Stop owned Chromium" && step.if === "always()" &&
    step.run.includes("docker rm --force electro-tutor-ci-chromium")),
    "Owned Chromium must have unconditional cleanup.");

  return workflow;
}

export async function validatePagesWorkflowFile(path = ".github/workflows/pages.yml") {
  return validatePagesWorkflow(await readFile(path, "utf8"));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await validatePagesWorkflowFile();
  console.log("GitHub Pages workflow contract passed.");
}
