import { createRemoteJWKSet, jwtVerify } from "jose";
import { stagingWorker } from "./staging-worker.mjs";

// Public Access identifiers for this application only. Never resolve a URL from a token.
const issuer = "https://steep-star-862d.cloudflareaccess.com";
const audience = "8d0435a05d2cec110efc62d0fd0bea8dd1940c9017866dfbc3d60eaf7fc3be3d";
const keys = createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"), { timeoutDuration: 3000 });

async function verified(request) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer, audience, algorithms: ["RS256"], requiredClaims: ["exp", "email"],
    });
    // The exact address and required OTP are enforced by the application's Allow policy.
    return payload.type === "app" && typeof payload.email === "string" && payload.email.length > 0;
  } catch {
    return false;
  }
}

export default stagingWorker(verified, { status: 403 });
