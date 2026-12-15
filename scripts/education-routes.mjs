import routes from "./accepted-routes.json" with { type: "json" };
import { publicPath } from "./public-mvp-contract.mjs";
import { searchMetadataPaths } from "./search-policy.mjs";

const learningPages = [
  "interactive", "interactive/beam", "interactive/circuit-editor", "interactive/circuit-editor/topology", "interactive/circular-diagram", "interactive/fourier", "interactive/fourier/bases", "interactive/fourier/polygon-motion", "interactive/reactive-two-port", "interactive/reactive-two-port-graph", "interactive/reactive-two-port-graph/experiment", "interactive/power-system",
  "interactive/star-neutral", "interactive/three-phase-sequences", "interactive/transmission-line", "interactive/transmission-line/experiment", "interactive/transmission-line-reference", "interactive/transmission-line-steady", "interactive/transmission-line-steady/experiment", "interactive/transmission-line-variable",
  "interactive/experiments/[family]/[slug]", "board", "engineering-board", "micro-labs",
  "showcase", "solutions", "tools",
];

export const restrictedEducationPaths = [
  ...["ru", "uk"].flatMap(language =>
    routes.stagingOnly.map(section => `/${language}/${section}`)),
  "/api", "/auth", "/checkout", "/payments",
];

export function educationRestrictedEdgePaths(base) {
  return restrictedEducationPaths.flatMap(route => {
    const path = publicPath(route, base);
    return [path, path + "/*"];
  });
}

export function educationEdgeRoutes(base = "/") {
  return {
    version: 1,
    include: [...educationRestrictedEdgePaths(base), ...searchMetadataPaths.map(path => publicPath(path, base))],
    exclude: [],
  };
}

export const educationRoutesIntegration = {
  name: "electrotutor-education-routes",
  hooks: {
    "astro:config:setup": ({ injectRoute }) => {
      const entries = [
        ["/", "index"],
        ["/[lang]", "[lang]/index"],
        ...learningPages.map(page => [`/[lang]/${page}`, `[lang]/${page}`]),
        ["/[lang]/topics", "[lang]/topics/index"],
        ["/[lang]/topics/[section]/[slug]", "[lang]/topics/[section]/[slug]"],
        ...["examples", "lab"].map(page => {
          const path = `ru/topics/dc/mesh-current-method/${page}`;
          return [`/${path}`, `${path}/index`];
        }),
      ];
      if (process.env.PUBLIC_STAGING === "true") {
        for (const page of routes.stagingOnly) {
          entries.push([`/[lang]/${page}`, `[lang]/${page}` + (page === "lesson" ? "/index" : "")]);
        }
      }
      for (const [pattern, source] of entries) {
        injectRoute({ pattern, entrypoint: new URL(`../src/pages/${source}.astro`, import.meta.url), prerender: true });
      }
    },
  },
};
