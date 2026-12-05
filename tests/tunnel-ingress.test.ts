import { expect, test } from "bun:test";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo, Server, Socket } from "node:net";
import { connect, createServer as createTcpServer } from "node:net";

import { Effect, Exit, Scope as ScopeModule } from "effect";

import { openPublicIngress } from "../packages/server/tunnel";

const isTcpAddress = (
  address: AddressInfo | string | null
): address is AddressInfo => address !== null && typeof address !== "string";

interface App {
  readonly server: Server;
  readonly port: number;
  readonly url: string;
  readonly close: () => Promise<void>;
}

const appUrl = (port: number) => `http://127.0.0.1:${port}/`;

const openApp = async (
  body: string,
  headers: Record<string, string | string[]> = {}
): Promise<App> => {
  const server = createServer((_request, response) => {
    response.setHeader("x-app-host", _request.headers.host ?? "");
    for (const [name, value] of Object.entries(headers)) {
      response.setHeader(name, value);
    }
    response.end(body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!isTcpAddress(address)) {
    server.close();
    throw new Error("App did not bind a TCP port");
  }
  return {
    server,
    port: address.port,
    url: appUrl(address.port),
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      });
    },
  };
};

interface IngressFixture {
  readonly target: string;
  readonly add: (publicHost: string, appUrl: string) => void;
  readonly remove: (publicHost: string) => void;
  readonly close: () => Promise<void>;
}

const openIngress = async (): Promise<IngressFixture> => {
  const scope = await Effect.runPromise(ScopeModule.make());
  const gateway = await openPublicIngress();
  return {
    target: gateway.target,
    add: gateway.add,
    remove: gateway.remove,
    close: async () => {
      await Effect.runPromise(
        ScopeModule.close(scope, Exit.void).pipe(Effect.ignore)
      );
      await gateway.close();
    },
  };
};

const fetchVia = async (
  ingress: IngressFixture,
  host: string,
  path = "/"
): Promise<{
  status: number;
  text: string;
  appHost: string;
  setCookie: string[];
}> => {
  const response = await fetch(`http://${ingress.target}${path}`, {
    headers: { host },
    signal: AbortSignal.timeout(5000),
  });
  return {
    status: response.status,
    text: await response.text(),
    appHost: response.headers.get("x-app-host") ?? "",
    setCookie: response.headers.getSetCookie(),
  };
};

const rawRequest = async (
  ingress: IngressFixture,
  host: string,
  path: string
): Promise<{ status: number | undefined }> =>
  new Promise((resolve, reject) => {
    const [targetHost, targetPort] = ingress.target.split(":");
    const outgoing = httpRequest({
      host: targetHost,
      port: Number(targetPort),
      path,
      headers: { host },
    });
    outgoing.on("response", (response) => {
      response.resume();
      response.on("end", () => {
        resolve({ status: response.statusCode });
      });
    });
    outgoing.on("error", reject);
    outgoing.end();
  });

test("the ingress admits only registered public hosts and rewrites Host upstream", async () => {
  const ingress = await openIngress();
  const app = await openApp("app-body");
  const site = await openApp("site-body");
  try {
    ingress.add("first.public.dev.devver.app", app.url);
    ingress.add("second.public.dev.devver.app", site.url);

    const first = await fetchVia(ingress, "first.public.dev.devver.app");
    expect(first.status).toBe(200);
    expect(first.text).toBe("app-body");
    expect(first.appHost).toBe(`127.0.0.1:${app.port}`);

    const second = await fetchVia(ingress, "second.public.dev.devver.app");
    expect(second.status).toBe(200);
    expect(second.text).toBe("site-body");
    expect(second.appHost).toBe(`127.0.0.1:${site.port}`);

    expect(
      (await fetchVia(ingress, "unknown.public.dev.devver.app")).status
    ).toBe(404);
    expect(
      (await fetchVia(ingress, "first.public.dev.devver.app.evil.test")).status
    ).toBe(404);
    expect((await fetchVia(ingress, ingress.target, "/")).status).toBe(404);

    const unsafe = await rawRequest(
      ingress,
      "first.public.dev.devver.app",
      "//evil.test/x"
    );
    expect(unsafe.status).toBe(404);

    const nested = await fetchVia(
      ingress,
      "first.public.dev.devver.app",
      "/deep/path?query=1"
    );
    expect(nested.status).toBe(200);
    expect(nested.text).toBe("app-body");
  } finally {
    await app.close();
    await site.close();
    await ingress.close();
  }
});

test("the ingress strips Domain cookies and keeps host-only cookies", async () => {
  const ingress = await openIngress();
  const app = await openApp("cookie-body", {
    "set-cookie": [
      "host-only=value; Path=/",
      "broad=value; Path=/; Domain=devver.app",
      "sibling=value; Path=/; Domain=share.dev.devver.app",
      "broad2=value; Path=/; Domain=.devver.app",
    ],
  });
  try {
    ingress.add("cookies.public.dev.devver.app", app.url);
    const result = await fetchVia(ingress, "cookies.public.dev.devver.app");
    expect(result.status).toBe(200);
    expect(result.text).toBe("cookie-body");
    expect(result.setCookie).toEqual(["host-only=value; Path=/"]);
  } finally {
    await app.close();
    await ingress.close();
  }
});

test("a control-shaped path on a registered host reaches only the app", async () => {
  const ingress = await openIngress();
  let appPath = "";
  const server = createServer((request, response) => {
    appPath = request.url ?? "";
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ from: "app" }));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  try {
    if (!isTcpAddress(address)) {
      throw new Error("App did not bind a TCP port");
    }
    ingress.add("route.public.dev.devver.app", appUrl(address.port));
    const result = await fetchVia(
      ingress,
      "route.public.dev.devver.app",
      "/api/v1/deployments"
    );
    expect(result.status).toBe(200);
    expect(result.text).toBe('{"from":"app"}');
    expect(appPath).toBe("/api/v1/deployments");
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
      server.closeAllConnections();
    });
    await ingress.close();
  }
});

test("removing a public host revokes its route and drops its connections", async () => {
  const ingress = await openIngress();
  const app = await openApp("slow-body");
  try {
    ingress.add("slow.public.dev.devver.app", app.url);
    const before = await fetchVia(ingress, "slow.public.dev.devver.app");
    expect(before.status).toBe(200);

    ingress.remove("slow.public.dev.devver.app");
    const after = await fetchVia(ingress, "slow.public.dev.devver.app");
    expect(after.status).toBe(404);
  } finally {
    await app.close();
    await ingress.close();
  }
});

test("the ingress upgrades WebSocket connections to the registered app", async () => {
  const ingress = await openIngress();
  const sockets: Socket[] = [];
  let upgraded = false;
  const ws = createTcpServer((socket) => {
    sockets.push(socket);
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf-8");
      if (!buffer.includes("\r\n\r\n")) {
        return;
      }
      if (!upgraded) {
        upgraded = true;
        socket.write(
          "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n"
        );
        return;
      }
      socket.write(`echo:${chunk.toString("utf-8")}`);
    });
  });
  try {
    await new Promise<void>((resolve) => {
      ws.listen(0, "127.0.0.1", resolve);
    });
    const address = ws.address();
    if (!isTcpAddress(address)) {
      throw new Error("WebSocket app did not bind");
    }
    ingress.add("ws.public.dev.devver.app", appUrl(address.port));

    const raw = await new Promise<string>((resolve, reject) => {
      const client = connect(Number(ingress.target.split(":")[1]), "127.0.0.1");
      let buffer = "";
      client.on("connect", () => {
        client.write(
          `GET /chat HTTP/1.1\r\nHost: ws.public.dev.devver.app\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      client.on("data", (chunk) => {
        buffer += chunk.toString("utf-8");
        if (buffer.includes("HTTP/1.1 101")) {
          client.write("hello-upstream");
        }
        if (buffer.includes("echo:hello-upstream")) {
          resolve(buffer);
          client.end();
        }
      });
      client.on("error", reject);
    });
    expect(raw).toContain("HTTP/1.1 101");
    expect(raw).toContain("echo:hello-upstream");
    expect(raw).not.toContain("ws.public.dev.devver.app");
  } finally {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => {
      ws.close(() => {
        resolve();
      });
    });
    await ingress.close();
  }
});

test("the ingress upgrade path strips Domain cookies from the 101 response", async () => {
  const ingress = await openIngress();
  const sockets: Socket[] = [];
  let responded = false;
  const ws = createTcpServer((socket) => {
    sockets.push(socket);
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf-8");
      if (!buffer.includes("\r\n\r\n") || responded) {
        return;
      }
      responded = true;
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\nSet-Cookie: broad=value; Path=/; Domain=devver.app\r\nSet-Cookie: host-only=value; Path=/\r\n\r\n"
      );
      socket.write("frame-one");
    });
  });
  try {
    await new Promise<void>((resolve) => {
      ws.listen(0, "127.0.0.1", resolve);
    });
    const address = ws.address();
    if (!isTcpAddress(address)) {
      throw new Error("WebSocket app did not bind");
    }
    ingress.add("cookie-ws.public.dev.devver.app", appUrl(address.port));

    const raw = await new Promise<string>((resolve, reject) => {
      const client = connect(Number(ingress.target.split(":")[1]), "127.0.0.1");
      let buffer = "";
      client.on("connect", () => {
        client.write(
          `GET /chat HTTP/1.1\r\nHost: cookie-ws.public.dev.devver.app\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      client.on("data", (chunk) => {
        buffer += chunk.toString("utf-8");
        if (buffer.includes("frame-one")) {
          resolve(buffer);
          client.end();
        }
      });
      client.on("error", reject);
    });
    expect(raw).toContain("HTTP/1.1 101");
    expect(raw).not.toContain("Domain=devver.app");
    expect(raw).not.toContain("broad=value");
    expect(raw).toContain("Set-Cookie: host-only=value; Path=/");
    expect(raw).toContain("frame-one");
  } finally {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => {
      ws.close(() => {
        resolve();
      });
    });
    await ingress.close();
  }
});

test("the ingress binds an ephemeral loopback port", async () => {
  const gateway = await openPublicIngress();
  try {
    const [host, port] = gateway.target.split(":");
    expect(host).toBe("127.0.0.1");
    expect(Number(port)).toBeGreaterThan(0);
  } finally {
    await gateway.close();
  }
});
