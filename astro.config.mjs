import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { loadEnv } from "vite";
import { themeConfiguration } from "./src/theme-configuration.mjs";
import { normalizeBasePath, normalizeSiteOrigin } from "./scripts/site-contract.mjs";

const mode = process.env.NODE_ENV === "production" ? "production" : "development";
const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
import { mvpMode } from "./scripts/public-mvp-contract.mjs";
import { mvpWorkerIntegration } from "./scripts/mvp-worker.mjs";
import { releaseHeadersIntegration } from "./scripts/release-policy.mjs";
import { educationRoutesIntegration, restrictedEducationPaths } from "./scripts/education-routes.mjs";
import { educationReleaseIntegration } from "./scripts/education-release.mjs";
import { indexableBuild, isSearchPage } from "./scripts/search-policy.mjs";
const education = env.PUBLIC_EDUCATION_MODE === "true";
const mvp = !education && mvpMode(env.PUBLIC_MVP_MODE);
const site = normalizeSiteOrigin(env.SITE_URL || "https://electrotutor.example");
const base = normalizeBasePath(env.BASE_PATH);
const staging = env.PUBLIC_STAGING === "true";
if (staging && (!education || site !== "https://staging.electrotutor.org" || base !== "/" || env.BUILD_OUTPUT_DIR !== ".staging-dist")) {
  throw new Error("Invalid Staging target");
}
const indexable = indexableBuild(site, base, education);

const lightThemeStyles = {
  postcssPlugin: "electrotutor-light-theme",
  Once(root) {
    root.walkAtRules("media", rule => {
      if (/prefers-color-scheme\s*:\s*dark/.test(rule.params)) rule.remove();
    });
    root.walkRules(rule => {
      const selectors = rule.selectors;
      const lightSelectors = selectors.filter(selector => !/\[data-theme\s*=\s*["']?dark["']?\s*\]/.test(selector));
      if (lightSelectors.length === 0) rule.remove();
      else if (lightSelectors.length !== selectors.length) rule.selectors = lightSelectors;
    });
  },
};

export default defineConfig({
  site,
  ...(mvp ? {srcDir:"./src/mvp",publicDir:"./src/mvp/static"} : {}),
  ...(education ? { srcDir: "./src/education", publicDir: env.ET_CANDIDATE_PUBLIC || "./public" } : {}),
  vite: {
    define: {
      "import.meta.env.PUBLIC_MVP_MODE": JSON.stringify(String(mvp)),
      "import.meta.env.PUBLIC_EDUCATION_MODE": JSON.stringify(String(education)),
      "import.meta.env.PUBLIC_SEARCH_INDEXABLE": JSON.stringify(String(indexable)),
      ...(mvp || education ? {"import.meta.env.PUBLIC_API_ORIGIN":JSON.stringify("")} : {}),
    },
    ...(themeConfiguration.allowDark ? {} : { css: { postcss: { plugins: [lightThemeStyles] } } }),
  },
  base,
  trailingSlash: "always",
  outDir: env.BUILD_OUTPUT_DIR || "./dist",
  output: "static",
  integrations: [
    react(), mdx(),
    ...(indexable ? [sitemap({ filter: page => isSearchPage(new URL(page).pathname, restrictedEducationPaths) })] : []),
    ...(mvp ? [releaseHeadersIntegration(base), mvpWorkerIntegration(base)] : []),
    ...(education ? [educationRoutesIntegration] : []),
    ...(education && !staging ? [educationReleaseIntegration(base, indexable)] : []),
  ],
  build: {
    format: "directory",
  },
});
