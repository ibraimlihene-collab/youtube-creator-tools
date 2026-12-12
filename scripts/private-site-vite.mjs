import { loadEnv } from "vite";
import { createSiteGate, privateHeaders } from "../server/private-site.mjs";
export function privateSitePreview() {
  const gate = createSiteGate();
  let env = {};
  function install(server) {
    server.middlewares.use(async (req, res, next) => {
      try {
        const protocol =
          req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
        const url = new URL(
          req.url || "/",
          `${protocol}://${req.headers.host}`,
        );
        const options = { method: req.method, headers: req.headers };
        if (!["GET", "HEAD"].includes(req.method)) {
          options.body = req;
          options.duplex = "half";
        }
        const denied = await gate(new Request(url, options), env, {
          clientIp: req.socket.remoteAddress || "unknown",
        });
        if (denied) {
          const headers = Object.fromEntries(denied.headers);
          const cookies = denied.headers.getSetCookie();
          if (cookies.length) headers["set-cookie"] = cookies;
          res.writeHead(denied.status, headers);
          res.end(req.method === "HEAD" ? undefined : await denied.text());
          return;
        }
        // Apply privacy headers last, even when Vite supplies its own asset cache headers.
        const writeHead = res.writeHead;
        res.writeHead = function (status, message, headers) {
          const supplied = typeof message === "string" ? headers : message;
          const outgoing = privateHeaders(this.getHeaders());
          if (Array.isArray(supplied)) {
            for (let i = 0; i < supplied.length; i += 2)
              outgoing.set(supplied[i], supplied[i + 1]);
          } else
            for (const [name, value] of Object.entries(supplied || {}))
              outgoing.set(name, String(value));
          const secured = Object.fromEntries(privateHeaders(outgoing));
          return typeof message === "string"
            ? writeHead.call(this, status, message, secured)
            : writeHead.call(this, status, secured);
        };
        next();
      } catch {
        res.writeHead(503, Object.fromEntries(privateHeaders()));
        res.end();
      }
    });
  }
  return {
    name: "private-site-access",
    enforce: "pre",
    config() {
      return { server: { hmr: false } };
    },
    configResolved(config) {
      env = {
        ...loadEnv(config.mode, config.root, "KNOWLEDGE_"),
        ...process.env,
      };
    },
    configureServer: install,
    configurePreviewServer: install,
  };
}
