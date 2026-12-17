import { localeRedirect, translatedStagingPath } from "./locale-edge.mjs";
import routes from "./accepted-routes.json" with { type: "json" };

const encoder = new TextEncoder();
const digest = value => crypto.subtle.digest("SHA-256", encoder.encode(value));

async function allowed(header, password) {
  if (!password || password.length < 32 || !header) return false;
  const [a, b] = await Promise.all([digest(header), digest("Basic " + btoa("staging:" + password))]);
  const expected = new Uint8Array(b);
  return new Uint8Array(a).reduce((diff, byte, i) => diff | (byte ^ expected[i]), 0) === 0;
}

export const stagingWorker = (authorize, denial) => ({
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    };
    if (url.origin !== "https://staging.electrotutor.org") return new Response(null, { status: 404, headers });
    if (!await authorize(request, env)) {
      return new Response(null, { status: denial.status, headers: { ...headers, ...denial.headers } });
    }
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers });
    if (/^\/(?:api|auth|checkout|payments|sw\.js|sitemap[^/]*\.xml)(?:\/|$)/i.test(url.pathname)) {
      return new Response(null, { status: 404, headers });
    }
    if (/^\/(?:ru|uk|en)\/(?:topics|solutions)(?:\/|$)/i.test(url.pathname)) {
      return new Response(null, { status: 404, headers });
    }
    const path = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
    const redirect = localeRedirect(request, translatedStagingPath(path) ? [path] : routes.paired);
    if (redirect) {
      for (const [key, value] of Object.entries(headers)) redirect.headers.set(key, value);
      return redirect;
    }
    // Never pass browser credentials or cookies to the assets binding.
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }));
    const response = new Response(asset.body, asset);
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    // A client-side navigation retains the previous document's CSP. Enter
    // and leave the meeting through full document loads only.
    if (/^\/(?:ru|uk|en)\/classroom\/$/.test(url.pathname) && response.ok &&
        response.headers.get("content-type")?.startsWith("text/html")) {
      const policy = response.headers.get("Content-Security-Policy");
      if (!policy?.includes("frame-src 'none'") || !policy.includes("script-src 'self'")) {
        return new Response(null, { status: 503, headers });
      }
      response.headers.set("Content-Security-Policy", policy
        .replace("frame-src 'none'", "frame-src https://meet.jit.si")
        .replace("script-src 'self'", "script-src 'self' https://meet.jit.si/external_api.js"));
      response.headers.set("Permissions-Policy",
        'camera=("https://meet.jit.si"), microphone=("https://meet.jit.si"), geolocation=(), payment=(), usb=()');
    }
    return response;
  },
});

// Password-protected entry retained for the rollback contract.
export default /* @__PURE__ */ stagingWorker(
  (request, env) => allowed(request.headers.get("Authorization"), env.STAGING_PASSWORD),
  { status: 401, headers: { "WWW-Authenticate": 'Basic realm="ElectroTutor Staging"' } },
);
