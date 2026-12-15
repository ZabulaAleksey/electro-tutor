import { expect, it } from "vitest";
import worker from "./staging-worker.mjs";
import { securityHeaders } from "./release-policy.mjs";

it("permits Jitsi only on the authenticated class document", async () => {
  const password = "test".repeat(12);
  const csp = securityHeaders([], "/", { education: true }).match(/Content-Security-Policy: (.+)/)[1];
  function load(path, authorized = true, policy = csp) {
    return worker.fetch(new Request("https://staging.electrotutor.org" + path, {
      headers: authorized ? { Authorization: "Basic " + btoa("staging:" + password) } : {},
    }), { STAGING_PASSWORD: password, ASSETS: { fetch: () => new Response("html", {
      headers: { "Content-Type": "text/html", "Content-Security-Policy": policy },
    }) } });
  }
  expect((await load("/ru/classroom/", false)).status).toBe(401);
  expect((await load("/ru/classroom/", true, "")).status).toBe(503);
  for (const lang of ["ru", "uk", "en"]) {
    const { headers } = await load("/" + lang + "/classroom/");
    expect(headers.get("Content-Security-Policy")).toContain("frame-src https://meet.jit.si");
    expect(headers.get("Permissions-Policy")).toContain('microphone=("https://meet.jit.si")');
  }
  for (const path of ["/ru/", "/uk/board/", "/ru/classroom/extra/"]) {
    expect((await load(path)).headers.get("Content-Security-Policy")).toBe(csp);
  }
});
