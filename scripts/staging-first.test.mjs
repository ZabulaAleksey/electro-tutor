import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import worker from "./staging-worker.mjs";
import { verifyAcceptedRoutes } from "./education-release.mjs";
import { validatePagesWorkflow } from "./ci-workflow-contract.mjs";

const origin = "https://staging.electrotutor.org";
const password = "test".repeat(12);
const auth = "Basic " + btoa("staging:" + password);
const load = (path, authorization = auth, method = "GET", secret = password) =>
  worker.fetch(new Request(new URL(path, origin), {
    method, headers: { Authorization: authorization, Cookie: "example=local" },
  }), {
    STAGING_PASSWORD: secret,
    ASSETS: { fetch: request => {
      expect([...request.headers]).toEqual([]);
      return new Response("stage");
    } },
  });

describe("Staging First", () => {
  it("binds only the dedicated Worker and checks credentials before every asset", async () => {
    const config = JSON.parse(readFileSync("wrangler.staging.json", "utf8"));
    expect(config.routes).toEqual([{ pattern: new URL(origin).host, custom_domain: true }]);
    expect(config.workers_dev || config.preview_urls).toBe(false);
    expect(config.assets).toMatchObject({ run_worker_first: true, directory: "./.staging-dist" });
    for (const path of ["/", "/ru/", "/_astro/file.js", "/icons/potential.svg"]) {
      expect((await load(path, "")).status).toBe(401);
      expect((await load(path, auth + "!")).status).toBe(401);
      expect((await load(path, auth, "GET", "")).status).toBe(401);
      const response = await load(path);
      if (path === "/") {
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe(origin + "/en/");
      } else expect(await response.text()).toBe("stage");
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    }
  });
  it("cannot proxy production, serve offline code or accept mutations", async () => {
    for (const path of ["https://electrotutor.org/", "/api/me", "/auth", "/payments/", "/sw.js", "/sitemap.xml"]) {
      expect((await load(path)).status).toBe(404);
    }
    expect((await load("/", auth, "POST")).status).toBe(405);
  });
  it("rejects unreviewed content and automatic publication", () => {
    expect(() => verifyAcceptedRoutes(["ru/prototype/index.html"])).toThrow(/Unreviewed/);
    const source = readFileSync(".github/workflows/pages.yml", "utf8");
    for (const broken of [
      source.replace("on:\n", "on:\n  push:\n"),
      source.replaceAll("inputs.accepted_sha == github.sha", "true"),
      source.replaceAll("github.actor == github.repository_owner", "true"),
    ]) expect(() => validatePagesWorkflow(broken)).toThrow(/owner|manual/i);
  });
});
