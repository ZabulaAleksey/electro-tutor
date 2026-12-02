import { robotsContent } from "../../../scripts/search-policy.mjs";

export const GET = () => new Response(robotsContent(false), {
  headers: { "Content-Type": "text/plain; charset=utf-8" },
});
