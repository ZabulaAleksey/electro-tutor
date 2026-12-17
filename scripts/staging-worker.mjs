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
    // Never pass browser credentials or cookies to the assets binding.
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }));
    const response = new Response(asset.body, asset);
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    return response;
  },
});

// Password-protected entry retained for the rollback contract.
export default /* @__PURE__ */ stagingWorker(
  (request, env) => allowed(request.headers.get("Authorization"), env.STAGING_PASSWORD),
  { status: 401, headers: { "WWW-Authenticate": 'Basic realm="ElectroTutor Staging"' } },
);
