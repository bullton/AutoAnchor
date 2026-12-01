import http from "node:http";
import { setupState } from "../pipeline/private.mjs";
import { sendJson } from "./context.mjs";
import { handleEpisodeRoutes } from "./routes/episodes.mjs";
import { handleMediaRoutes } from "./routes/media.mjs";
import { handlePlanRoutes } from "./routes/plan.mjs";
import { handleRunRoutes } from "./routes/run.mjs";
import { handleSetupAdminRoutes } from "./routes/setup-admin.mjs";
import { handleStaticRoutes } from "./routes/static.mjs";

const ROUTE_HANDLERS = [
  handleSetupAdminRoutes,
  handleEpisodeRoutes,
  handleMediaRoutes,
  handlePlanRoutes,
  handleRunRoutes,
  handleStaticRoutes,
];

export function createAppServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = decodeURIComponent(url.pathname);

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if ((pathname === "/" || pathname === "/index.html") && !setupState().completed) {
        res.writeHead(302, { Location: "/setup" });
        res.end();
        return;
      }

      const ctx = { pathname, url };
      for (const handle of ROUTE_HANDLERS) {
        if (await handle(req, res, ctx)) return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (!res.headersSent) sendJson(res, 500, { error: err?.message || String(err) });
      else res.end();
    }
  });
}
