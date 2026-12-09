require("pg");
const fs = require("fs");
const path = require("path");

module.exports = async (req, res) => {
  try {
    const rawPath = (req.url || "/").split("?")[0];
    const cleaned = rawPath
      .replace(/^\/api\/router\/?/, "")
      .replace(/^\/router\/?/, "")
      .replace(/^\/api\/?/, "")
      .replace(/^\/+|\/+$/g, "");

    const candidates = cleaned
      ? [
          path.join(__dirname, "_routes", `${cleaned}.js`),
          path.join(__dirname, "_routes", cleaned, "index.js"),
        ]
      : [path.join(__dirname, "_routes", "index.js")];

    const target = candidates.find((p) => fs.existsSync(p));
    if (!target) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: "API route not found",
          route: rawPath,
          resolved: cleaned || "index",
        })
      );
      return;
    }

    const mod = require(target);
    const handler = typeof mod === "function" ? mod : mod.default || mod.handler;
    if (typeof handler !== "function") {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Invalid route handler", route: rawPath }));
      return;
    }

    return await handler(req, res);
  } catch (err) {
    console.error("Router error:", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: "Router execution failed",
          message: err && err.message ? err.message : String(err),
        })
      );
    }
  }
};
