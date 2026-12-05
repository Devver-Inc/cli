import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Schema } from "effect";

import pkg from "../package.json" with { type: "json" };
import { idToken } from "./jwt";

const PublishPayload = Schema.Struct({
  shareToken: Schema.optional(Schema.String),
});

const decodePublishPayload = Schema.decodeUnknownSync(PublishPayload);

const repo = join(import.meta.dir, "..");
const cli = join(repo, "packages", "cli", "src", "cli", "index.ts");

function workspace() {
  const root = mkdtempSync(join(tmpdir(), "devver-publish-cli-"));
  const env = {
    ...process.env,
    XDG_DATA_HOME: root,
    XDG_CONFIG_HOME: root,
    XDG_CACHE_HOME: root,
    XDG_STATE_HOME: root,
  };
  const run = async (args: string[]) => {
    const child = Bun.spawn(["bun", "run", cli, ...args], {
      cwd: root,
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [status, out, err] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { status, output: `${out}${err}` };
  };
  return { root, env, run };
}

function isTcpAddress(
  address: string | AddressInfo | null
): address is AddressInfo {
  return address !== null && typeof address !== "string";
}

const DEPLOYMENT_ID = "11111111-2222-4333-8444-555555555555";

test("publish forwards the share token and unpublish clears the public URL", async () => {
  const ws = workspace();
  let shareToken: string | undefined;
  let published = false;
  const control = createServer((request, response) => {
    const respond = (json: string) => {
      response.setHeader("content-type", "application/json");
      response.end(json);
    };
    if (request.url === "/api/v1/identity") {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          instanceId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
          name: "publish-cli-test",
          serverVersion: pkg.version,
          controlProtocolVersion: 1,
        })
      );
      return;
    }
    if (request.method === "GET" && request.url === "/api/v1/deployments") {
      respond(
        JSON.stringify([
          {
            deploymentId: DEPLOYMENT_ID,
            status: "ready",
            stage: null,
            url: "http://app.instance.localhost:4100/",
            publicUrl: published
              ? "https://d11111111111142222144444555555555.share.dev.devver.app"
              : null,
          },
        ])
      );
      return;
    }
    if (
      request.method === "POST" &&
      request.url === `/api/v1/deployments/${DEPLOYMENT_ID}/public`
    ) {
      let data = "";
      request.on("data", (chunk: Buffer) => {
        data += chunk.toString("utf-8");
      });
      request.on("end", () => {
        const payload = decodePublishPayload(JSON.parse(data || "{}"));
        const { shareToken: token } = payload;
        shareToken = token;
        published = true;
        respond(
          JSON.stringify({
            url: "https://d11111111111142222144444555555555.share.dev.devver.app",
          })
        );
      });
      return;
    }
    if (
      request.method === "DELETE" &&
      request.url === `/api/v1/deployments/${DEPLOYMENT_ID}/public`
    ) {
      published = false;
      respond(JSON.stringify({ unpublished: true }));
      return;
    }
    response.writeHead(405);
    response.end();
  });
  try {
    await new Promise<void>((resolve) => {
      control.listen(0, "127.0.0.1", resolve);
    });
    const address = control.address();
    if (!isTcpAddress(address)) {
      throw new Error("Control server did not bind");
    }
    const attach = await ws.run([
      "attach",
      `http://127.0.0.1:${address.port}/api/v1`,
    ]);
    expect(attach.status, attach.output).toBe(0);

    const publish = await ws.run(["publish"]);
    expect(publish.status, publish.output).toBe(0);
    expect(publish.output).toContain("Public URL:");
    expect(publish.output).toContain("share.dev.devver.app");
    expect(shareToken).toBeUndefined();

    const listed = await ws.run(["server", "status"]);
    expect(listed.status, listed.output).toBe(0);

    const unpublish = await ws.run(["unpublish", DEPLOYMENT_ID]);
    expect(unpublish.status, unpublish.output).toBe(0);
    expect(unpublish.output).toContain("Unpublished deployment");
    expect(published).toBe(false);
  } finally {
    await new Promise<void>((resolve) => {
      control.close(() => {
        resolve();
      });
    });
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test("publish reports enrollment refusal with a login hint", async () => {
  const ws = workspace();
  const control = createServer((request, response) => {
    if (request.url === "/api/v1/identity") {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          instanceId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
          name: "publish-cli-test",
          serverVersion: pkg.version,
          controlProtocolVersion: 1,
        })
      );
      return;
    }
    if (
      request.method === "POST" &&
      request.url === `/api/v1/deployments/${DEPLOYMENT_ID}/public`
    ) {
      response.writeHead(409, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          code: "server-deploy-failure",
          message:
            "server: the deployment could not be published (route-rejected)",
        })
      );
      return;
    }
    response.writeHead(405);
    response.end();
  });
  try {
    await new Promise<void>((resolve) => {
      control.listen(0, "127.0.0.1", resolve);
    });
    const address = control.address();
    if (!isTcpAddress(address)) {
      throw new Error("Control server did not bind");
    }
    const attach = await ws.run([
      "attach",
      `http://127.0.0.1:${address.port}/api/v1`,
    ]);
    expect(attach.status, attach.output).toBe(0);
    const publish = await ws.run(["publish", DEPLOYMENT_ID]);
    expect(publish.status).not.toBe(0);
    expect(publish.output).toContain("devver auth login");
  } finally {
    await new Promise<void>((resolve) => {
      control.close(() => {
        resolve();
      });
    });
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test("a signed-in publish survives an unusable token refresh", async () => {
  const ws = workspace();
  let shareToken: string | undefined;
  const control = createServer((request, response) => {
    if (request.url === "/api/v1/identity") {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          instanceId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
          name: "publish-cli-test",
          serverVersion: pkg.version,
          controlProtocolVersion: 1,
        })
      );
      return;
    }
    if (
      request.method === "POST" &&
      request.url === `/api/v1/deployments/${DEPLOYMENT_ID}/public`
    ) {
      let data = "";
      request.on("data", (chunk: Buffer) => {
        data += chunk.toString("utf-8");
      });
      request.on("end", () => {
        const { shareToken: received } = decodePublishPayload(
          JSON.parse(data || "{}")
        );
        shareToken = received;
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            url: "https://d11111111111142222144444555555555.share.dev.devver.app",
          })
        );
      });
      return;
    }
    response.writeHead(405);
    response.end();
  });
  try {
    await new Promise<void>((resolve) => {
      control.listen(0, "127.0.0.1", resolve);
    });
    const address = control.address();
    if (!isTcpAddress(address)) {
      throw new Error("Control server did not bind");
    }
    const attach = await ws.run([
      "attach",
      `http://127.0.0.1:${address.port}/api/v1`,
    ]);
    expect(attach.status, attach.output).toBe(0);

    const logto = join(ws.root, "devver", "logto");
    mkdirSync(logto, { recursive: true });
    writeFileSync(
      join(logto, "idToken"),
      idToken({ organizations: ["org-1"] })
    );

    const publish = await ws.run(["publish", DEPLOYMENT_ID]);
    expect(publish.status, publish.output).toBe(0);
    expect(publish.output).toContain("Public URL:");
    expect(shareToken).toBeUndefined();
  } finally {
    await new Promise<void>((resolve) => {
      control.close(() => {
        resolve();
      });
    });
    rmSync(ws.root, { recursive: true, force: true });
  }
});
