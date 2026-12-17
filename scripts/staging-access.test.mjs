import { readFileSync } from "node:fs";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
let worker;

const origin = "https://staging.electrotutor.org";
const iss = "https://steep-star-862d.cloudflareaccess.com";
const aud = ["8d0435a05d2cec110efc62d0fd0bea8dd1940c9017866dfbc3d60eaf7fc3be3d"];
const keys = await generateKeyPair("RS256");
const now = Math.floor(Date.now() / 1000);
const sign = (claims = {}, key = keys.privateKey) =>
  new SignJWT({ iss, aud, type: "app", email: "owner@example.test", exp: now + 300, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "local" }).sign(key);
const assets = vi.fn(() => new Response("private"));
const load = (jwt, url = origin + "/ru/") => worker.fetch(new Request(url, {
  headers: {
    Authorization: "Basic " + btoa("staging:" + "x".repeat(48)),
    Cookie: "CF_Authorization=untrusted",
    "Cf-Access-Authenticated-User-Email": "owner@example.test",
    ...(jwt && { "Cf-Access-Jwt-Assertion": jwt }),
  },
}), { ASSETS: { fetch: assets }, STAGING_PASSWORD: "x".repeat(48) });

const certs = vi.fn();
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("fetch", certs);
  const jwk = { ...await exportJWK(keys.publicKey), kid: "local", alg: "RS256" };
  certs.mockImplementation(() => Promise.resolve(Response.json({ keys: [jwk] })));
  worker = (await import("./staging-access-worker.mjs")).default;
});
afterEach(() => vi.unstubAllGlobals());

it("deploys only the Access entry and rejects direct URLs, Basic and forged identity", async () => {
  const config = JSON.parse(readFileSync("wrangler.staging.json", "utf8"));
  expect(config.main).toBe("scripts/staging-access-worker.mjs");
  expect(config.workers_dev).toBe(false);
  expect(config.preview_urls).toBe(false);
  expect((await load(await sign(), "https://preview.example.workers.dev/")).status).toBe(404);
  for (const token of ["", "not-a-token"]) {
    const response = await load(token);
    expect(response.status).toBe(403);
    expect(response.headers.has("WWW-Authenticate")).toBe(false);
  }
  expect(certs).not.toHaveBeenCalled();
  expect(assets).not.toHaveBeenCalled();
});

it("fails closed on unavailable keys and rejects invalid signatures and claims", async () => {
  certs.mockRejectedValueOnce(new Error("offline"));
  expect((await load(await sign())).status).toBe(403);
  const other = await generateKeyPair("RS256");
  expect((await load(await sign({}, other.privateKey))).status).toBe(403);
  for (const claims of [{ iss: origin }, { aud: ["other"] }, { exp: now - 1 }, { exp: undefined },
    { nbf: now + 120 }, { type: "meta" }, { email: undefined }]) {
    expect((await load(await sign(claims))).status).toBe(403);
  }
  expect(assets).not.toHaveBeenCalled();
});

it("serves assets without identity headers only after successful Access verification", async () => {
  const response = await load(await sign());
  expect(await response.text()).toBe("private");
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
  expect([...assets.mock.calls[0][0].headers]).toEqual([]);
  expect(String(certs.mock.calls[0][0])).toBe(iss + "/cdn-cgi/access/certs");
  expect((await load(await sign(), origin + "/api/")).status).toBe(404);
});
