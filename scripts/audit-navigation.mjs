import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { filesUnder } from "./release-policy.mjs";
import { searchRedirectTargets } from "./search-policy.mjs";
import { normalizeBasePath } from "./site-contract.mjs";
import accepted from "./accepted-routes.json" with { type: "json" };

const root = process.env.BUILD_OUTPUT_DIR || "dist";
const staging = process.env.PUBLIC_STAGING === "true";
const base = normalizeBasePath(process.env.BASE_PATH);
const origin = process.env.SITE_URL || "https://electrotutor.example";
const pages = new Map();
for (const file of await filesUnder(root)) {
  if (!staging) assert.doesNotMatch(file, /^(transient-core\/|lab-illustrations\/(?!advanced-(star-neutral|circular-diagram)-))/);
  if (!file.endsWith("/index.html")) continue;
  const path = base + file.slice(0, -"index.html".length);
  assert.doesNotMatch(path, /\/(?:topics|solutions)\//);
  const html = await readFile(join(root, file), "utf8");
  if (!staging) assert.doesNotMatch(html, /staging\.electrotutor\.org|meet\.jit\.si/);
  const links = new Set();
  for (const [, href] of html.matchAll(/<a\b[^>]*?\shref="([^"]+)"/gi)) {
    const target = new URL(href, new URL(path, origin));
    if (target.origin === new URL(origin).origin && target.pathname.endsWith("/")) links.add(target.pathname);
  }
  pages.set(path, links);
}
for (const lang of ["en", "ru", "uk"]) {
  const home = base + lang + "/";
  const seen = new Set([home]);
  for (const page of seen) {
    assert(pages.has(page), "Missing page: " + page);
    for (const target of pages.get(page)) {
      assert(pages.has(target), page + " links to missing " + target);
      if (target.startsWith(home)) seen.add(target);
    }
  }
  for (const path of pages.keys()) {
    if (!path.startsWith(home)) continue;
    const semantic = path.slice(home.length - 1);
    const redirect = searchRedirectTargets.get(semantic);
    if (redirect) {
      assert(!searchRedirectTargets.has(redirect) && seen.has(home + redirect.slice(1)), "Broken alias: " + path);
    } else assert(seen.has(path), "Orphan: " + path);
    if (!staging) assert(accepted.paired.includes(semantic), "Non-public path: " + path);
  }
  if (!staging) {
    const labs = [...pages.get(home + "interactive/")].filter(path => path.startsWith(home + "interactive/") && path !== home + "interactive/");
    assert.deepEqual(labs.sort(), ["circular-diagram", "star-neutral"].map(name => home + "interactive/" + name + "/"));
  }
  console.log(lang, seen.size, "reachable pages from", home);
}

for (const lang of ["en", "ru", "uk"]) {
  for (const old of ["topics/", "solutions/", "topics/dc/mesh-current-method/", "topics/dc/mesh-current-method/examples/", "topics/dc/mesh-current-method/lab/"]) {
    assert(!pages.has(base + lang + "/" + old), "Retired page returned: " + old);
  }
}
