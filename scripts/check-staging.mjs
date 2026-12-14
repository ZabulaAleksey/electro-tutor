import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { filesUnder } from "./release-policy.mjs";
import { verifyAcceptedRoutes } from "./education-release.mjs";

const root = process.env.BUILD_OUTPUT_DIR || "dist";
async function snapshot() {
  const files = (await filesUnder(root)).sort();
  verifyAcceptedRoutes(files);
  const hashes = {};
  for (const file of files) {
    hashes[file] = createHash("sha256").update(await readFile(join(root, file))).digest("hex");
  }
  return hashes;
}

const before = await snapshot();
execFileSync(process.execPath, ["scripts/build-site.mjs", "--education", "--staging"], { stdio: "inherit" });
assert.deepEqual(await snapshot(), before, "Staging changed the release artifact");
console.log("Staging left all %d release files unchanged", Object.keys(before).length);
