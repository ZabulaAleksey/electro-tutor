import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { loadEnv } from 'vite';
import { mvpMode } from './public-mvp-contract.mjs';
const environment={...loadEnv('production',process.cwd(),''),...process.env};
const staging = process.argv.includes("--staging");
environment.PUBLIC_STAGING = String(staging);
if (staging) {
  Object.assign(environment, {
    SITE_URL: "https://staging.electrotutor.org", BASE_PATH: "/", BUILD_OUTPUT_DIR: ".staging-dist",
    PUBLIC_API_ORIGIN: "", PUBLIC_CALCOM_URL: "",
  });
}
environment.PUBLIC_EDUCATION_MODE=String(process.argv.includes("--education"));
environment.PUBLIC_MVP_MODE=String(process.argv.includes("--full") || process.argv.includes("--education") ? false : process.argv.includes("--mvp") ? true : mvpMode(environment.PUBLIC_MVP_MODE,true));
async function run(file,args=[]) {
 const child=spawn(process.execPath,[resolve(file),...args],{env:environment,stdio:'inherit'});
 const [code]=await once(child,'exit');if(code!==0)throw new Error(`${file}: exit ${code}`);
}
await run('scripts/transient-wasm.mjs',['check']);
await run('scripts/validate-locales.mjs');
if (environment.PUBLIC_EDUCATION_MODE === "true" && !staging) {
  const { mkdtemp, cp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { basename } = await import("node:path");
  const { default: routes } = await import("./accepted-routes.json", { with: { type: "json" } });
  environment.ET_CANDIDATE_PUBLIC = await mkdtemp(resolve(tmpdir(), "et-candidate-"));
  await cp("public", environment.ET_CANDIDATE_PUBLIC, { recursive: true, filter: path => {
    const name = basename(path);
    if (name === "transient-core") return false;
    if (basename(resolve(path, "..")) !== "lab-illustrations") return true;
    return routes.paired.some(route => route.startsWith("/interactive/") && route.split("/")[2] && name.startsWith("advanced-" + route.split("/")[2] + "-"));
  } });
}
async function cleanCandidateAssets(targetPath) {
  const { rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { dirname, basename } = await import("node:path");
  const target = resolve(targetPath);
  if (dirname(target) !== resolve(tmpdir()) || !/^et-candidate-[a-zA-Z0-9]{6}$/.test(basename(target))) {
    throw new Error("Unexpected temporary path");
  }
  await rm(target, { recursive: true });
}
try {
  await run('node_modules/astro/bin/astro.mjs',['build']);
} finally {
  if (environment.PUBLIC_EDUCATION_MODE === "true" && !staging) {
    await cleanCandidateAssets(environment.ET_CANDIDATE_PUBLIC);
  }
}
if(environment.PUBLIC_MVP_MODE==='true') await run('scripts/audit-built-mvp.mjs');
else { await run('scripts/audit-built-locales.mjs');if(environment.PUBLIC_EDUCATION_MODE !== 'true') await run('scripts/audit-built-lessons.mjs'); }
await run('scripts/audit-built-site.mjs');
if (environment.PUBLIC_EDUCATION_MODE === 'true') await run('scripts/audit-navigation.mjs');
if (staging) await run('scripts/staging-artifact.mjs');
else if (environment.PUBLIC_EDUCATION_MODE === 'true') await run('scripts/education-release.mjs');
