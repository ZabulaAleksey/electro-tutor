import { expect, it } from "vitest";
import { localeRedirect } from "./locale-edge.mjs";
import routes from "./accepted-routes.json" with { type: "json" };

const origin = "https://electrotutor.org";
for (const cookie of ["uk", "ru", "en", "bogus", ""]) {
  for (const [header, expected] of [
    ["uk-UA", "uk"], ["ru-RU", "ru"], ["en-US", "en"], ["en-GB", "en"],
    ["fr,ru;q=0.1,uk;q=0.9", "uk"], ["uk;q=0,ru", "ru"], ["uk,ru", "uk"],
    ["de", "en"], ["en;q=0,*", "uk"], ["ru;q=1.1,en;q=0.8", "en"],
  ]) {
    it("resolves " + cookie + " / " + header, () => {
      const headers = { Cookie: "x=1; et_lang=" + cookie, "Accept-Language": header };
      const resolve = path => localeRedirect(new Request(origin + path, { headers }), routes.paired);
      for (const prefix of ["uk", "ru", "en"]) expect(resolve("/" + prefix + "/")).toBeNull();
      const response = resolve("/board/?a=1");
      expect(response.status).toBe(302);
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      expect(response.headers.has("Set-Cookie")).toBe(false);
      const lang = ["uk", "ru", "en"].includes(cookie) ? cookie : expected;
      expect(response.headers.get("Location")).toBe(origin + "/" + lang + "/board/?a=1");
      expect(resolve("/api/")).toBeNull();
    });
  }
}
