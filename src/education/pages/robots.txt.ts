import type { APIRoute } from "astro";
import { robotsContent } from "../../../scripts/search-policy.mjs";

export const GET: APIRoute = () => new Response(
  robotsContent(import.meta.env.PUBLIC_SEARCH_INDEXABLE === "true"),
  { headers: { "Content-Type": "text/plain; charset=utf-8" } },
);
