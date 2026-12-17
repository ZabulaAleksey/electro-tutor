import { expect, it } from "vitest";
import worker from "./staging-worker.mjs";
import { experiments, experimentPath } from "../src/learning/experiment-routes";
import { localeRedirect } from "./locale-edge.mjs";
import routes from "./accepted-routes.json" with { type: "json" };

it("keeps all translated micro labs out of the release profile", async () => {
  const password = "ephemeral".repeat(4);
  expect(experiments.length).toBeGreaterThan(0);
  for (const { family, model } of experiments) {
    const path = experimentPath(family, model.id);
    for (const copy of [model.title, family === "micro" ? model.assumption : model.description]) {
      expect(copy.en.trim().length).toBeGreaterThan(0);
      expect(copy.en).not.toMatch(/\p{Script=Cyrillic}/u);
    }
    const request = new Request("https://staging.electrotutor.org" + path + "?probe=1", {
      headers: { Authorization: "Basic " + btoa("staging:" + password), "Accept-Language": "en-GB" },
    });
    expect(localeRedirect(request, routes.paired)).toBeNull();
    const response = await worker.fetch(request, { STAGING_PASSWORD: password });
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("https://staging.electrotutor.org/en" + path + "?probe=1");
  }
});
