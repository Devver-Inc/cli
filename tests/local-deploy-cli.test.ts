import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pkg from "../package.json" with { type: "json" };

const repo = join(import.meta.dir, "..");
const cli = join(repo, "packages", "cli", "src", "cli", "index.ts");
const server = join(repo, "packages", "server", "src", "main.ts");
const CONTROL_URL = /^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/u;
const APP_URL =
  /App URL: (?<url>http:\/\/(?<id>[0-9a-f-]{36})\.(?<project>[a-z0-9-]+)\.localhost:(?<port>\d+)\/)/u;

function packagedTools() {
  const tools = join(repo, "servers", pkg.version);
  if (
    !existsSync(
      join(tools, `ferron${process.platform === "win32" ? ".exe" : ""}`)
    )
  ) {
    const build = Bun.spawnSync(["bun", "run", "build"], {
      cwd: repo,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(build.exitCode, build.stderr.toString()).toBe(0);
  }
}

function workspace() {
  const root = mkdtempSync(join(tmpdir(), "devver-local-deploy-"));
  const env = {
    ...process.env,
    XDG_DATA_HOME: root,
    XDG_CONFIG_HOME: root,
    XDG_CACHE_HOME: root,
    XDG_STATE_HOME: root,
  };
  const run = async (args: string[], cwd = root) => {
    const child = Bun.spawn(["bun", "run", cli, ...args], {
      cwd,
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

function git(cwd: string, ...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Devver Test",
      GIT_AUTHOR_EMAIL: "test@devver.invalid",
      GIT_COMMITTER_NAME: "Devver Test",
      GIT_COMMITTER_EMAIL: "test@devver.invalid",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return result.stdout.toString().trim();
}

function checkout(root: string) {
  const directory = join(root, "site-checkout");
  mkdirSync(join(directory, "assets"), { recursive: true });
  writeFileSync(join(directory, "index.html"), "<h1>committed site</h1>");
  writeFileSync(join(directory, "assets", "app.css"), "body{color:#0f0}");
  git(directory, "init", "-q", "-b", "main");
  git(directory, "add", ".");
  git(directory, "commit", "-q", "-m", "committed site");
  const commit = git(directory, "rev-parse", "HEAD");
  writeFileSync(join(directory, "index.html"), "<h1>uncommitted edit</h1>");
  writeFileSync(join(directory, "secret.txt"), "uncommitted secret");
  return { directory, commit };
}

async function foreground(
  env: Record<string, string | undefined>,
  name: string
) {
  const child = Bun.spawn(["bun", "run", server, name, "0"], {
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  try {
    const reader = child.stdout.getReader();
    const output = await Promise.race([
      reader.read(),
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => {
          reject(new Error("Server did not start"));
        }, 60_000);
      }),
    ]);
    reader.releaseLock();
    const url = new TextDecoder().decode(output.value).trim();
    if (!CONTROL_URL.test(url)) {
      throw new Error(`Server did not announce a control URL: ${url}`);
    }
    return { child, url };
  } catch (error) {
    child.kill();
    await child.exited;
    throw error;
  }
}

const stop = async (child: ReturnType<typeof Bun.spawn>) => {
  child.kill();
  await child.exited;
};

async function body(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, text: await response.text() };
}

async function waitUntil(
  output: { text: string },
  condition: (text: string) => boolean,
  timeout: number,
  description: string
) {
  const deadline = Date.now() + timeout;
  while (!condition(output.text)) {
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out waiting for ${description}. Watch output:\n${output.text}`
      );
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
  }
}

function isTcpAddress(
  address: string | AddressInfo | null
): address is AddressInfo {
  return address !== null && typeof address !== "string";
}

test("server status identifies older same-version servers without deployment listing", async () => {
  const ws = workspace();
  const instanceId = crypto.randomUUID();
  const older = createServer((request, response) => {
    if (request.url === "/api/v1/identity") {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          instanceId,
          name: "older",
          serverVersion: pkg.version,
          controlProtocolVersion: 1,
        })
      );
    } else {
      response.writeHead(405);
      response.end();
    }
  });
  await new Promise<void>((resolve) => {
    older.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = older.address();
    if (!isTcpAddress(address)) {
      throw new Error("Old server did not bind a TCP port");
    }
    const attached = await ws.run([
      "attach",
      `http://127.0.0.1:${address.port}/api/v1`,
    ]);
    expect(attached.status, attached.output).toBe(0);
    const status = await ws.run(["server", "status"]);
    expect(status.status, status.output).toBe(0);
    expect(status.output).toContain(": reachable");
    expect(status.output).toContain("Deployment status unavailable");
  } finally {
    await new Promise<void>((resolve) => {
      older.close(() => {
        resolve();
      });
    });
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test("deploy serves the committed HEAD of an attached local target at a loopback app URL", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const source = checkout(ws.root);
  const running = await foreground(ws.env, "deployer");
  let appUrl: string | undefined;
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);

    const deployed = await ws.run(["deploy", "--verbose"], source.directory);
    expect(deployed.status, deployed.output).toBe(0);
    expect(deployed.output).toContain(source.commit);
    expect(deployed.output.toLowerCase()).not.toContain("not sandboxed");
    expect(deployed.output).not.toContain("Deploying · local");
    expect(deployed.output).not.toContain("\u001B[2K");
    const match = APP_URL.exec(deployed.output);
    expect(match?.groups?.url, deployed.output).toBeDefined();
    const { url, id, project, port } = match?.groups ?? {};
    if (url === undefined || id === undefined || port === undefined) {
      throw new Error("Deploy did not print an app URL");
    }
    appUrl = url;
    expect(project).toBe("deployer");
    expect(deployed.output).toContain(id);
    expect(url).not.toBe(running.url);

    const index = await body(url);
    expect(index.status).toBe(200);
    expect(index.text).toBe("<h1>committed site</h1>");
    const asset = await body(`${url}assets/app.css`);
    expect(asset.status).toBe(200);
    expect(asset.text).toBe("body{color:#0f0}");
    expect((await body(`${url}secret.txt`)).status).not.toBe(200);
    expect(index.text).not.toContain("uncommitted");

    for (const host of [
      `${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}.deployer.localhost:${port}`,
      `127.0.0.1:${port}`,
      `${id}.deployer.localhost.example.com:${port}`,
    ]) {
      const unknown = await body(`http://127.0.0.1:${port}/`, { Host: host });
      expect(unknown.status, host).not.toBe(200);
      expect(unknown.text, host).not.toContain("committed site");
    }
    const control = new URL(running.url).origin;
    expect((await body(`${control}/index.html`)).status).not.toBe(200);
    expect((await body(`${control}/api/v1/identity`)).status).toBe(200);

    writeFileSync(join(source.directory, "index.html"), "<h1>later</h1>");
    git(source.directory, "add", ".");
    git(source.directory, "commit", "-q", "-m", "later revision");
    expect((await body(url)).text).toBe("<h1>committed site</h1>");
  } finally {
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
  if (appUrl !== undefined) {
    const orphan = await body(appUrl).catch(() => ({ status: 0, text: "" }));
    expect(orphan.status).not.toBe(200);
  }
}, 180_000);

test("deploy runs a committed process recipe on the reserved loopback port", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const source = join(ws.root, "process-checkout");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "build.mjs"),
    'import { writeFileSync } from "node:fs";\nwriteFileSync("built.txt", "built");\n'
  );
  writeFileSync(
    join(source, "server.mjs"),
    'import { readFileSync } from "node:fs";\nimport { createServer } from "node:http";\ncreateServer((_request, response) => response.end(process.env.PORT + ":" + readFileSync("built.txt", "utf8"))).listen(Number(process.env.PORT), process.env.HOST);\n'
  );
  writeFileSync(
    join(source, ".devver.yaml"),
    'process:\n  install: "true"\n  build: node build.mjs\n  run: node server.mjs\n'
  );
  git(source, "init", "-q", "-b", "main");
  git(source, "add", ".");
  git(source, "commit", "-q", "-m", "process recipe");
  const running = await foreground(ws.env, "process-deployer");
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    const deployed = await ws.run(["deploy"], source);
    expect(deployed.status, deployed.output).toBe(0);
    const match = APP_URL.exec(deployed.output);
    const url = match?.groups?.url;
    const port = match?.groups?.port;
    if (url === undefined || port === undefined) {
      throw new Error("Deploy did not print an app URL");
    }
    const response = await body(url);
    expect(response.status).toBe(200);
    expect(response.text).toMatch(/^\d+:built$/u);
    expect(response.text).not.toBe(`${port}:built`);
  } finally {
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 180_000);

test("service bindings survive restart and empty services remain discoverable for cleanup", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const backend = join(ws.root, "backend");
  const frontend = join(ws.root, "frontend");
  mkdirSync(backend);
  mkdirSync(frontend);
  writeFileSync(join(backend, "index.html"), "backend A");
  writeFileSync(
    join(backend, ".devver.yaml"),
    "app: composed\nservice: backend\nstatic: {}\n"
  );
  writeFileSync(
    join(frontend, ".devver.yaml"),
    "app: composed\nservice: frontend\nbindings:\n  runtime:\n    api_url:\n      service: backend\n      output: url\nprocess:\n  run: node server.mjs\n"
  );
  writeFileSync(
    join(frontend, "server.mjs"),
    `import { createServer, get } from "node:http";
const endpoint = new URL(process.env.api_url);
createServer((_request, response) => {
  get({ hostname: "127.0.0.1", port: endpoint.port, path: "/", headers: { Host: endpoint.host } }, (upstream) => {
    response.write(process.env.api_url + "|");
    upstream.pipe(response);
  }).on("error", () => {
    response.statusCode = 502;
    response.end("Backend unavailable");
  });
}).listen(Number(process.env.PORT), process.env.HOST);
`
  );
  for (const directory of [backend, frontend]) {
    git(directory, "init", "-q", "-b", "main");
    git(directory, "add", ".");
    git(directory, "commit", "-q", "-m", "service fixture");
  }
  let running = await foreground(ws.env, "composing");
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    const empty = await ws.run(["service", "list"]);
    expect(empty.status, empty.output).toBe(0);
    expect(empty.output).toContain("No services found");
    const producer = await ws.run(["deploy"], backend);
    expect(producer.status, producer.output).toBe(0);
    const first = APP_URL.exec(producer.output)?.groups;
    const consumer = await ws.run(["deploy"], frontend);
    expect(consumer.status, consumer.output).toBe(0);
    const linked = APP_URL.exec(consumer.output)?.groups;
    if (
      first?.url === undefined ||
      first.id === undefined ||
      linked?.url === undefined ||
      linked.id === undefined
    ) {
      throw new Error("Service deployments did not print their URLs and IDs");
    }
    const expected = `${first.url}|backend A`;
    expect(await body(linked.url)).toEqual({ status: 200, text: expected });
    writeFileSync(join(backend, "index.html"), "backend B");
    git(backend, "add", ".");
    git(backend, "commit", "-q", "-m", "new backend");
    const newer = await ws.run(["deploy"], backend);
    expect(newer.status, newer.output).toBe(0);
    const second = APP_URL.exec(newer.output)?.groups;
    if (second?.url === undefined || second.id === undefined) {
      throw new Error("New backend deployment did not print its URL and ID");
    }
    expect((await body(second.url)).text).toBe("backend B");
    expect(await body(linked.url)).toEqual({ status: 200, text: expected });
    await stop(running.child);
    running = await foreground(ws.env, "composing");
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    expect(await body(linked.url)).toEqual({ status: 200, text: expected });
    expect((await ws.run(["remove", first.id])).status).not.toBe(0);
    expect((await ws.run(["remove", linked.id])).status).toBe(0);
    expect((await ws.run(["remove", first.id])).status).toBe(0);
    expect((await ws.run(["remove", second.id])).status).toBe(0);
    const services = await ws.run(["service", "list"]);
    expect(services.status, services.output).toBe(0);
    for (const name of ["backend", "frontend"]) {
      const line = services.output
        .split("\n")
        .find((entry) => entry.includes(`composed/${name}`));
      const serviceId = /[0-9a-f-]{36}/u.exec(line ?? "")?.[0];
      if (serviceId === undefined) {
        throw new Error(`Empty ${name} service has no discoverable ID`);
      }
      const removed = await ws.run(["service", "remove", serviceId]);
      expect(removed.status, removed.output).toBe(0);
    }
    expect((await ws.run(["service", "list"])).output).toContain(
      "No services found"
    );
    expect(await body(`${running.url}/apps`)).toEqual({
      status: 200,
      text: "[]",
    });
  } finally {
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 180_000);

test("an unusable Aube lock falls back to the project's npm install", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const source = join(ws.root, "fallback-checkout");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "fallback-proof",
      version: "1.0.0",
      scripts: { "start:dev": "node server.mjs" },
      dependencies: { "local-dependency": "file:./dependency" },
    })
  );
  const dependency = join(source, "dependency");
  mkdirSync(dependency);
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({
      name: "local-dependency",
      version: "1.0.0",
      type: "module",
    })
  );
  writeFileSync(
    join(dependency, "index.js"),
    'export const greeting = "native fallback";\n'
  );
  writeFileSync(
    join(source, "package-lock.json"),
    JSON.stringify({
      name: "fallback-proof",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": {
          name: "fallback-proof",
          version: "1.0.0",
          dependencies: { "local-dependency": "file:./dependency" },
        },
        dependency: { name: "local-dependency", version: "1.0.0" },
        "node_modules/local-dependency": {
          resolved: "dependency",
          link: true,
        },
      },
    })
  );
  writeFileSync(join(source, "aube-lock.yaml"), "not: [valid:\n");
  writeFileSync(
    join(source, "server.mjs"),
    'import { greeting } from "local-dependency";\nimport { createServer } from "node:http";\ncreateServer((_request, response) => response.end(greeting)).listen(Number(process.env.PORT), process.env.HOST);\n'
  );
  writeFileSync(
    join(source, ".devver.yaml"),
    "process:\n  run: npm run start:dev\n"
  );
  git(source, "init", "-q", "-b", "main");
  git(source, "add", ".");
  git(source, "commit", "-q", "-m", "native fallback");
  const running = await foreground(ws.env, "fallback-deployer");
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    const deployed = await ws.run(["deploy"], source);
    expect(deployed.status, deployed.output).toBe(0);
    const url = APP_URL.exec(deployed.output)?.groups?.url;
    if (url === undefined) {
      throw new Error("Fallback deployment did not print an app URL");
    }
    expect((await body(url)).text).toBe("native fallback");
  } finally {
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 180_000);

test("two Vite development deployments use their reserved ports without a build", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const source = join(ws.root, "vite-checkout");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      devDependencies: { vite: "^7.1.7" },
      scripts: { dev: "vite", build: "node -e process.exit(1)" },
    })
  );
  writeFileSync(join(source, "index.html"), "<h1>first Vite deployment</h1>");
  writeFileSync(join(source, ".devver.yaml"), "process:\n  run: npm run dev\n");
  git(source, "init", "-q", "-b", "main");
  git(source, "add", ".");
  git(source, "commit", "-q", "-m", "first Vite deployment");
  const running = await foreground(ws.env, "vite-deployer");
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    const first = await ws.run(["deploy"], source);
    expect(first.status, first.output).toBe(0);
    const firstUrl = APP_URL.exec(first.output)?.groups?.url;
    if (firstUrl === undefined) {
      throw new Error("First Vite deployment did not print an app URL");
    }
    writeFileSync(
      join(source, "index.html"),
      "<h1>second Vite deployment</h1>"
    );
    git(source, "add", "index.html");
    git(source, "commit", "-q", "-m", "second Vite deployment");
    const second = await ws.run(["deploy"], source);
    expect(second.status, second.output).toBe(0);
    const secondUrl = APP_URL.exec(second.output)?.groups?.url;
    if (secondUrl === undefined) {
      throw new Error("Second Vite deployment did not print an app URL");
    }
    expect(firstUrl).not.toBe(secondUrl);
    const manifest = readFileSync(
      join(ws.root, "devver", "servers", "vite-deployer", "pitchfork.toml"),
      "utf-8"
    );
    const ports = [...manifest.matchAll(/expect = \[(?<port>\d+)\]/gu)].map(
      ({ groups }) => groups?.port
    );
    expect(new Set(ports).size).toBe(2);
    expect((await body(firstUrl)).text).toContain("first Vite deployment");
    expect((await body(secondUrl)).text).toContain("second Vite deployment");
  } finally {
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 300_000);

test("server migrates existing deployment records to nullable second-parent lineage", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const source = checkout(ws.root);
  const running = await foreground(ws.env, "older-store");
  let stopped = false;
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    const deployed = await ws.run(["deploy"], source.directory);
    expect(deployed.status, deployed.output).toBe(0);
    const url = APP_URL.exec(deployed.output)?.groups?.url;
    expect(url).toBeDefined();
    await stop(running.child);
    stopped = true;
    const db = new Database(
      join(ws.root, "devver", "servers", "older-store", "deployments.sqlite")
    );
    try {
      db.run("ALTER TABLE deployments DROP COLUMN secondParentDeploymentId");
    } finally {
      db.close();
    }
    const restarted = await foreground(ws.env, "older-store");
    try {
      const listing = await body(`${restarted.url}/deployments`);
      expect(listing.status).toBe(200);
      expect(listing.text).toContain('"secondParentDeploymentId":null');
      if (url !== undefined) {
        expect((await body(url)).text).toBe("<h1>committed site</h1>");
      }
    } finally {
      await stop(restarted.child);
    }
  } finally {
    if (!stopped) {
      await stop(running.child);
    }
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 180_000);

async function assertSameRevisionRejected(
  ws: ReturnType<typeof workspace>,
  site: string,
  url: string,
  firstId: string,
  firstCommit: string
) {
  git(site, "checkout", "-q", "--detach", firstCommit);
  const deployed = await ws.run(["deploy"], site);
  expect(deployed.status, deployed.output).toBe(0);
  const sameRevision = APP_URL.exec(deployed.output)?.groups?.id;
  expect(sameRevision).toBeDefined();
  const before = await body(`${url}/deployments`);
  const identical = await ws.run(["merge", firstId, sameRevision ?? ""], site);
  expect(identical.status).not.toBe(0);
  expect(identical.output).toContain("same revision");
  expect((await body(`${url}/deployments`)).text).toBe(before.text);
}

test("merge creates a two-parent revision without changing either source checkout or app", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const site = join(ws.root, "merge-site");
  mkdirSync(site);
  writeFileSync(join(site, "index.html"), "<h1>base</h1>");
  git(site, "init", "-q", "-b", "main");
  git(site, "add", ".");
  git(site, "commit", "-q", "-m", "base");
  const base = git(site, "rev-parse", "HEAD");
  writeFileSync(join(site, "first.txt"), "first");
  git(site, "add", ".");
  git(site, "commit", "-q", "-m", "first");
  const firstCommit = git(site, "rev-parse", "HEAD");
  const running = await foreground(ws.env, "merging");
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    const first = await ws.run(["deploy"], site);
    expect(first.status, first.output).toBe(0);
    const firstMatch = APP_URL.exec(first.output)?.groups;
    expect(firstMatch?.id).toBeDefined();
    git(site, "checkout", "-q", "-b", "second", base);
    writeFileSync(join(site, "second.txt"), "second");
    git(site, "add", ".");
    git(site, "commit", "-q", "-m", "second");
    const secondCommit = git(site, "rev-parse", "HEAD");
    const second = await ws.run(["deploy"], site);
    expect(second.status, second.output).toBe(0);
    const secondMatch = APP_URL.exec(second.output)?.groups;
    expect(secondMatch?.id).toBeDefined();
    if (firstMatch?.id === undefined || secondMatch?.id === undefined) {
      throw new Error("Deployments did not return IDs");
    }
    const firstId = firstMatch.id;
    const merged = await ws.run(["merge", firstMatch.id, secondMatch.id], site);
    expect(merged.status, merged.output).toBe(0);
    const id = /Merged deployment (?<id>[0-9a-f-]{36})/u.exec(merged.output)
      ?.groups?.id;
    const commit = /Commit: (?<commit>[0-9a-f]{40})/u.exec(merged.output)
      ?.groups?.commit;
    const url = /App URL: (?<url>http:\/\/[^\s]+)/u.exec(merged.output)?.groups
      ?.url;
    expect(id).toBeDefined();
    expect(commit).toBeDefined();
    expect(url).toBeDefined();
    if (id === undefined || commit === undefined || url === undefined) {
      throw new Error("Merge did not return a revision and URL");
    }
    expect(git(site, "rev-parse", "HEAD")).toBe(secondCommit);
    expect(git(site, "status", "--porcelain")).toBe("");
    const repositoryId = createHash("sha256")
      .update(realpathSync(site))
      .digest("hex");
    const bare = join(
      ws.root,
      "devver",
      "servers",
      "merging",
      "repositories",
      `${repositoryId}.git`
    );
    expect(git(bare, "rev-list", "--parents", "-n", "1", commit)).toBe(
      `${commit} ${firstCommit} ${secondCommit}`
    );
    expect((await body(`${url}first.txt`)).text).toBe("first");
    expect((await body(`${url}second.txt`)).text).toBe("second");
    expect((await body(`${firstMatch.url}second.txt`)).status).not.toBe(200);
    expect((await body(`${secondMatch.url}first.txt`)).status).not.toBe(200);
    const listing = await body(`${running.url}/deployments`);
    expect(listing.status).toBe(200);
    const rows: unknown = JSON.parse(listing.text);
    expect(Array.isArray(rows)).toBe(true);
    if (!Array.isArray(rows)) {
      throw new TypeError("Deployment list is not an array");
    }
    expect(rows).toContainEqual(
      expect.objectContaining({
        deploymentId: secondMatch.id,
        parentDeploymentId: null,
      })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        deploymentId: id,
        parentDeploymentId: firstMatch.id,
        secondParentDeploymentId: secondMatch.id,
        commit,
        status: "ready",
      })
    );
    const duplicate = await ws.run(
      ["merge", firstMatch.id, firstMatch.id],
      site
    );
    expect(duplicate.status).not.toBe(0);
    await assertSameRevisionRejected(
      ws,
      site,
      running.url,
      firstId,
      firstCommit
    );

    await (async () => {
      git(site, "checkout", "-q", "-b", "conflict-a", base);
      writeFileSync(join(site, "index.html"), "<h1>conflict A</h1>");
      git(site, "add", ".");
      git(site, "commit", "-q", "-m", "conflict A");
      const conflictA = APP_URL.exec((await ws.run(["deploy"], site)).output)
        ?.groups?.id;
      git(site, "checkout", "-q", "-b", "conflict-b", base);
      writeFileSync(join(site, "index.html"), "<h1>conflict B</h1>");
      git(site, "add", ".");
      git(site, "commit", "-q", "-m", "conflict B");
      const conflictB = APP_URL.exec((await ws.run(["deploy"], site)).output)
        ?.groups?.id;
      if (conflictA === undefined || conflictB === undefined) {
        throw new Error("Conflicting source deployments were not created");
      }
      const beforeConflict = await body(`${running.url}/deployments`);
      const conflict = await ws.run(["merge", conflictA, conflictB], site);
      expect(conflict.status).not.toBe(0);
      expect(conflict.output).toContain(
        "Merge conflicts prevent combining these revisions"
      );
      expect((await body(`${running.url}/deployments`)).text).toBe(
        beforeConflict.text
      );
      expect(git(site, "status", "--porcelain")).toBe("");
      git(site, "checkout", "-q", "-b", "descendant", firstCommit);
      writeFileSync(join(site, "third.txt"), "third");
      git(site, "add", ".");
      git(site, "commit", "-q", "-m", "descendant");
      const descendantCommit = git(site, "rev-parse", "HEAD");
      const descendant = APP_URL.exec((await ws.run(["deploy"], site)).output)
        ?.groups?.id;
      if (descendant === undefined) {
        throw new Error("Descendant deployment was not created");
      }
      const ancestorMerge = await ws.run(["merge", firstId, descendant], site);
      expect(ancestorMerge.status, ancestorMerge.output).toBe(0);
      const ancestorCommit = /Commit: (?<commit>[0-9a-f]{40})/u.exec(
        ancestorMerge.output
      )?.groups?.commit;
      expect(ancestorCommit).toBeDefined();
      if (ancestorCommit !== undefined) {
        expect(
          git(bare, "rev-list", "--parents", "-n", "1", ancestorCommit)
        ).toBe(`${ancestorCommit} ${firstCommit} ${descendantCommit}`);
      }
      git(site, "checkout", "-q", "--orphan", "orphan");
      git(site, "rm", "-qrf", ".");
      writeFileSync(join(site, "index.html"), "<h1>orphan</h1>");
      git(site, "add", ".");
      git(site, "commit", "-q", "-m", "orphan");
      const orphan = APP_URL.exec((await ws.run(["deploy"], site)).output)
        ?.groups?.id;
      if (orphan === undefined) {
        throw new Error("Orphan deployment was not created");
      }
      const beforeUnrelated = await body(`${running.url}/deployments`);
      const unrelated = await ws.run(["merge", firstId, orphan], site);
      expect(unrelated.status).not.toBe(0);
      expect(unrelated.output).toContain(
        "Git histories are unrelated or unavailable"
      );
      expect((await body(`${running.url}/deployments`)).text).toBe(
        beforeUnrelated.text
      );
      const other = join(ws.root, "other-site");
      mkdirSync(other);
      writeFileSync(join(other, "index.html"), "<h1>other repo</h1>");
      git(other, "init", "-q", "-b", "main");
      git(other, "add", ".");
      git(other, "commit", "-q", "-m", "other repo");
      const otherId = APP_URL.exec((await ws.run(["deploy"], other)).output)
        ?.groups?.id;
      if (otherId === undefined) {
        throw new Error("Other repository was not deployed");
      }
      const crossRepo = await ws.run(["merge", firstId, otherId], other);
      expect(crossRepo.status).not.toBe(0);
      expect(crossRepo.output).toContain(
        "Both deployments must belong to the same repository"
      );
      expect((await body(`${running.url}/deployments`)).text).toContain(
        `"deploymentId":"${otherId}"`
      );
    })();
    await stop(running.child);
    const restarted = await foreground(ws.env, "merging");
    try {
      expect((await body(`${url}first.txt`)).text).toBe("first");
      expect((await body(`${url}second.txt`)).text).toBe("second");
      const afterRestart = await body(`${restarted.url}/deployments`);
      expect(afterRestart.text).toContain(
        `"secondParentDeploymentId":"${secondMatch.id}"`
      );
    } finally {
      await stop(restarted.child);
    }
  } finally {
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 180_000);

test("deploy --watch redeploys when the committed .devver.yaml changes", async () => {
  if (process.platform === "win32") {
    return;
  }
  packagedTools();
  const ws = workspace();
  const source = checkout(ws.root);
  const running = await foreground(ws.env, "watcher");
  let watchChild: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
  try {
    expect((await ws.run(["attach", running.url])).status).toBe(0);
    watchChild = Bun.spawn(["bun", "run", cli, "deploy", "--watch"], {
      cwd: source.directory,
      env: ws.env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = { text: "" };
    for (const stream of [watchChild.stdout, watchChild.stderr]) {
      void (async () => {
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            return;
          }
          output.text += decoder.decode(value);
        }
      })();
    }
    await waitUntil(
      output,
      (text) => text.includes("Deployment ready"),
      120_000,
      "the first deployment"
    );
    const noteDeadline = Date.now() + 30_000;
    while (!output.text.includes("has uncommitted changes")) {
      if (Date.now() > noteDeadline) {
        throw new Error(
          `The watcher never reported the uncommitted .devver.yaml. Watch output:\n${output.text}`
        );
      }
      writeFileSync(
        join(source.directory, ".devver.yaml"),
        "static:\n  directory: assets\n"
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
    }
    writeFileSync(
      join(source.directory, "assets", "index.html"),
      "<h1>scoped site</h1>"
    );
    git(source.directory, "add", "-A");
    git(source.directory, "commit", "-q", "-m", "scoped static config");
    await waitUntil(
      output,
      (text) => (text.match(/Deployment ready/gu) ?? []).length >= 2,
      180_000,
      "the configuration redeploy"
    );
    const urls = [...output.text.matchAll(/App URL: (?<url>http:\S+)/gu)].map(
      (match) => match.groups?.url ?? ""
    );
    expect(urls).toHaveLength(2);
    const [first, scoped] = urls;
    if (first === undefined || scoped === undefined) {
      throw new Error("The watch output is missing an app URL");
    }
    expect((await body(scoped)).text).toBe("<h1>scoped site</h1>");
    expect((await body(`${scoped}app.css`)).text).toBe("body{color:#0f0}");
    expect((await body(first)).text).toBe("<h1>committed site</h1>");
    const listing = (await body(`${running.url}/deployments`)).text;
    expect((listing.match(/"status":"ready"/gu) ?? []).length).toBe(2);
    expect(listing).toContain(source.commit);
    expect(listing).toContain(git(source.directory, "rev-parse", "HEAD"));
  } finally {
    watchChild?.kill();
    await watchChild?.exited;
    await stop(running.child);
    rmSync(ws.root, { recursive: true, force: true });
  }
}, 240_000);
