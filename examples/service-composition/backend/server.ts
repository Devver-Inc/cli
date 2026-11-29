import { createServer } from "node:http";

const revision = "backend-v1";
createServer((_request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      app: "poopeedoo",
      service: "backend",
      revision,
      message: "Hello from a separate repository!",
      timestamp: new Date().toISOString(),
    })
  );
}).listen(Number(process.env.PORT), process.env.HOST);
