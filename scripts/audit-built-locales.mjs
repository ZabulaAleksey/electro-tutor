import { translatedStagingPath } from "./locale-edge.mjs";
import accepted from "./accepted-routes.json" with { type: "json" };
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { searchOrigin, searchRedirectTargets } from "./search-policy.mjs";

const root = resolve(process.env.BUILD_OUTPUT_DIR || "dist");
const htmlFiles = [];
async function walk(directory) {
  for (const name of await readdir(directory)) {
    const path = join(directory, name);
    const info = await stat(path);
    if (info.isDirectory()) await walk(path);
    else if (name === "index.html") htmlFiles.push(path);
  }
}
await walk(root);

const routes = new Set(htmlFiles.map((file) => `/${relative(root, file).split(sep).slice(0, -1).join("/")}/`.replace("//", "/")));
const localizedRoutes = [...routes].filter((route) => /^\/(ru|uk|en)\//.test(route));
const ruOnlyRoutes = new Set(["/ru/interactive/mesh-current/"]);
const errors = [];
const titles = new Set();
const descriptions = new Set();
for (const route of routes) {
  if (route !== "/" && !/^\/(ru|uk|en)\//.test(route)) errors.push(`unexpected locale route in artifact: ${route}`);
}

for (const route of localizedRoutes) {
  const language = route.split("/")[1];
  const semanticPath = route.replace(/^\/(ru|uk|en)/, "");
  const english = accepted.paired.includes(semanticPath) || translatedStagingPath(semanticPath);
  const canonicalPath = searchRedirectTargets.get(semanticPath) ?? semanticPath;
  const htmlPath = join(root, ...route.split("/").filter(Boolean), "index.html");
  const html = await readFile(htmlPath, "utf8");
  if (!new RegExp(`<html[^>]+lang=["']${language}["']`).test(html)) errors.push(`${route}: incorrect html lang`);
  if (process.env.PUBLIC_EDUCATION_MODE === "true" && accepted.paired.includes(semanticPath)) {
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1]?.trim();
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1]?.trim();
    const locale = { ru: "ru_RU", uk: "uk_UA", en: "en_US" }[language];
    if (!title || titles.has(title)) errors.push(route + ": missing or repeated title");
    if (!description || descriptions.has(description)) errors.push(route + ": missing or repeated description");
    if (!html.includes(`property="og:locale" content="${locale}"`)) errors.push(route + ": incorrect Open Graph locale");
    titles.add(title);
    descriptions.add(description);
  }
  if (ruOnlyRoutes.has(route) && /hreflang=["']uk["']|<a[^>]+data-language-link/.test(html)) errors.push(`${route}: advertises unavailable translation`);
  for (const targetLanguage of ruOnlyRoutes.has(route) ? ["ru"] : english ? ["ru", "uk", "en"] : ["ru", "uk"]) {
    const target = `/${targetLanguage}${canonicalPath}`;
    const publicTarget = searchOrigin + target;
    if (!routes.has(target)) errors.push(`${route}: alternate target is absent: ${target}`);
    if (!new RegExp(`<link[^>]+rel=["']alternate["'][^>]+hreflang=["']${targetLanguage}["'][^>]+href=["'][^"']*${publicTarget.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`).test(html)) {
      errors.push(`${route}: missing hreflang ${targetLanguage}`);
    }
  }
  const canonicalMatches = [...html.matchAll(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/g)];
  if (canonicalMatches.length !== 1) errors.push(`${route}: expected one canonical, found ${canonicalMatches.length}`);
  else if (canonicalMatches[0][1] !== searchOrigin + `/${language}${canonicalPath}`) errors.push(`${route}: canonical points to ${canonicalMatches[0][1]}`);
  const xDefault = html.match(/<link[^>]+rel=["']alternate["'][^>]+hreflang=["']x-default["'][^>]+href=["']([^"']+)["']/);
  const expectedDefault = searchOrigin + `/${english ? "en" : "ru"}${canonicalPath}`;
  if (!xDefault) errors.push(`${route}: missing x-default`);
  else if (xDefault[1] !== expectedDefault) errors.push(`${route}: x-default points to ${xDefault[1]}`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Locale artifact audit passed: ${localizedRoutes.length} localized routes.`);
}
