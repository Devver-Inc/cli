import { createServer, request } from "node:http";

const address = process.env.DEVVER_URL;
if (address === undefined) {
  throw new Error("Missing demo deployment URL");
}
const endpoint = new URL(address);
createServer((incoming, outgoing) => {
  const upstream = request(
    {
      hostname: "127.0.0.1",
      port: endpoint.port,
      path: incoming.url,
      method: incoming.method,
      headers: { ...incoming.headers, host: endpoint.host },
    },
    (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    }
  );
  upstream.on("error", () => {
    outgoing.writeHead(502);
    outgoing.end("The demo deployment is not available.");
  });
  incoming.pipe(upstream);
}).listen(Number(process.env.PORT), "0.0.0.0");
