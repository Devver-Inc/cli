import { readFileSync } from "node:fs";
import { createServer, get } from "node:http";

const backend = process.env.BACKEND_URL;
if (backend === undefined) {
  throw new Error("Missing BACKEND_URL binding");
}
const endpoint = new URL(backend);
const html = readFileSync("index.html");
createServer((incoming, response) => {
  if (incoming.url === "/api") {
    get(
      {
        hostname: "127.0.0.1",
        port: endpoint.port,
        path: endpoint.pathname,
        headers: { Host: endpoint.host },
      },
      (upstream) => {
        response.writeHead(upstream.statusCode ?? 502, {
          ...upstream.headers,
          "x-devver-backend": endpoint.href,
        });
        upstream.pipe(response);
      }
    ).on("error", () => {
      response.writeHead(502, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "Backend unavailable" }));
    });
    return;
  }
  response.writeHead(200, {
    "content-type": "text/html",
    "cache-control": "no-store",
  });
  response.end(html);
}).listen(Number(process.env.PORT), process.env.HOST);
