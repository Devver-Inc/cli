import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const cli = join(
  import.meta.dir,
  "..",
  "packages",
  "cli",
  "src",
  "cli",
  "index.ts"
);

const localTarget = {
  "local-target": {
    url: "http://127.0.0.1:49152/api/v1",
    instanceId: "75758c56-340d-44a2-a709-a52066752456",
    name: "test",
    serverVersion: "0.0.0",
    controlProtocolVersion: 1,
  },
};

test("init and cloud deploy reject unsupported or missing configs without writing or connecting", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-init-config-"));
  const project = join(root, "project");
  const configDir = join(root, "devver", "cli-state");
  const configPath = join(configDir, "config%2Fcli");
  const env = {
    ...process.env,
    XDG_DATA_HOME: root,
    XDG_CONFIG_HOME: root,
    XDG_CACHE_HOME: root,
    XDG_STATE_HOME: root,
    HTTP_PROXY: "http://127.0.0.1:1",
    HTTPS_PROXY: "http://127.0.0.1:1",
  };
  const run = async (command: string, args: string[] = []) => {
    const child = Bun.spawn(["bun", "run", cli, command, ...args], {
      cwd: project,
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [status, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { status, output: stdout + stderr };
  };
  try {
    mkdirSync(project);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(configPath, JSON.stringify({ "cloud-target": true }));
    const missing = await run("deploy");
    expect(missing.status).not.toBe(0);
    expect(missing.output).toContain(
      "Config file not found. Run 'devver init'"
    );
    expect(missing.output).not.toContain("fetch failed");
    expect(existsSync(join(project, ".devver.yaml"))).toBe(false);
    expect(existsSync(join(project, ".gitignore"))).toBe(false);

    const unsupportedSelector = await run("deploy", ["--service", "frontend"]);
    expect(unsupportedSelector.status).not.toBe(0);
    expect(unsupportedSelector.output).toContain(
      "--service is only supported for local deployments"
    );
    expect(unsupportedSelector.output).not.toContain("fetch failed");

    const cloudInit = await run("init");
    expect(cloudInit.status).not.toBe(0);
    expect(cloudInit.output).toContain(
      "Devver can't generate cloud configuration yet. Create .devver.yaml manually."
    );
    expect(existsSync(join(project, ".devver.yaml"))).toBe(false);
    expect(readFileSync(configPath, "utf-8")).toBe('{"cloud-target":true}');

    writeFileSync(configPath, "{}");
    const noTarget = await run("init");
    expect(noTarget.status).not.toBe(0);
    expect(noTarget.output).toContain(
      "No target selected. Run 'devver attach <url>'"
    );
    expect(readFileSync(configPath, "utf-8")).toBe("{}");

    const id = localTarget["local-target"].instanceId;
    const noTargetRemove = await run("remove", [id]);
    expect(noTargetRemove.status).not.toBe(0);
    expect(noTargetRemove.output).toContain(
      "Attach a local server before removing deployments"
    );
    const noTargetServiceRemove = await run("service", ["remove", id]);
    expect(noTargetServiceRemove.status).not.toBe(0);
    expect(noTargetServiceRemove.output).toContain(
      "Attach a local server before removing services"
    );

    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({
        dependencies: { vite: "1", react: "1" },
        scripts: { build: "vite build", preview: "vite preview" },
      })
    );
    writeFileSync(configPath, JSON.stringify(localTarget));
    const before = readFileSync(configPath, "utf-8");
    const unsupported = await run("init");
    expect(unsupported.status).not.toBe(0);
    expect(unsupported.output).toContain(".: vite (vite)");
    expect(unsupported.output).toContain(
      "Devver couldn't determine how to run this project."
    );
    expect(unsupported.output).not.toContain("UnknownError");
    expect(unsupported.output).not.toContain("at writeConfigFile");
    expect(existsSync(join(project, ".devver.yaml"))).toBe(false);
    expect(existsSync(join(project, ".gitignore"))).toBe(false);
    expect(readFileSync(configPath, "utf-8")).toBe(before);

    rmSync(join(project, "package.json"));
    writeFileSync(join(project, "index.html"), "<h1>ok</h1>");
    const staticInit = await run("init");
    expect(staticInit.status).toBe(0);
    expect(readFileSync(join(project, ".devver.yaml"), "utf-8")).toBe(
      "static:\n  directory: .\n"
    );
    expect(readFileSync(configPath, "utf-8")).toBe(before);

    const preserved = await run("init");
    expect(preserved.status).toBe(0);
    expect(readFileSync(join(project, ".devver.yaml"), "utf-8")).toBe(
      "static:\n  directory: .\n"
    );
    writeFileSync(join(project, ".devver.yaml"), "not: valid config\n");
    const invalid = await run("init");
    expect(invalid.status).not.toBe(0);
    expect(invalid.output).toContain("Invalid devver config");
    expect(readFileSync(join(project, ".devver.yaml"), "utf-8")).toBe(
      "not: valid config\n"
    );
    const named =
      "app: demo\nservice: frontend\nroot: apps/web\nprocess:\n  run: npm run dev\n";
    writeFileSync(join(project, ".devver.yaml"), named);
    expect((await run("init")).status).toBe(0);
    expect(readFileSync(join(project, ".devver.yaml"), "utf-8")).toBe(named);
    expect(readFileSync(configPath, "utf-8")).toBe(before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test.each([
  { answer: "Yes", run: "npm run start:dev" },
  { answer: "No", run: "npm run start:dev" },
  { answer: "Yes", run: "Canceled" },
  { answer: "Cancel", run: "npm run start:dev" },
  { answer: "Cancel input", run: "npm run start:dev" },
])(
  "init previews the edited config before confirmation: %j",
  async ({ answer, run }) => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "devver-init-preview-"))
    );
    const project = join(root, "apps", "nestjs");
    const configDir = join(root, "devver", "cli-state");
    const destination = join(project, ".devver.yaml");
    let output = "";
    let enteredRun = false;
    let confirmed = false;
    let existedBeforeConfirmation = false;
    const expected = `process:\n  run: ${run}\n`;
    mkdirSync(project, { recursive: true });
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "config%2Fcli"), JSON.stringify(localTarget));
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({
        dependencies: { "@nestjs/core": "1" },
        scripts: { "start:dev": "nest start --watch" },
        packageManager: "npm@10.0.0",
      })
    );
    const child = Bun.spawn(["bun", "run", cli, "init"], {
      cwd: project,
      env: {
        ...process.env,
        XDG_DATA_HOME: root,
        XDG_CONFIG_HOME: root,
        XDG_CACHE_HOME: root,
        XDG_STATE_HOME: root,
        NO_COLOR: "1",
      },
      terminal: {
        cols: 160,
        rows: 40,
        data(terminal, data) {
          output += stripVTControlCharacters(Buffer.from(data).toString());
          if (!enteredRun && output.includes("Run command")) {
            enteredRun = true;
            terminal.write(answer === "Cancel input" ? "\u0003" : `${run}\r`);
          }
          if (!confirmed && output.includes("Create .devver.yaml?")) {
            existedBeforeConfirmation = existsSync(destination);
            confirmed = true;
            if (answer === "Cancel") {
              terminal.write("\u0003");
            } else {
              terminal.write(answer === "Yes" ? "\r" : "\u001B[B\r");
            }
          }
        },
      },
    });
    try {
      const status = await child.exited;
      const normalized = output.replaceAll("\r\n", "\n");
      if (answer === "Cancel input") {
        expect(status, normalized).not.toBe(0);
        expect(confirmed).toBe(false);
        expect(existsSync(destination)).toBe(false);
        expect(normalized).toContain("Config creation cancelled");
        return;
      }
      const preview = `File to create: ${destination}`;
      const displayedCode = normalized
        .split("\n")
        .filter((line) => line.startsWith("    │ "))
        .map((line) => line.slice(6))
        .join("\n");
      expect(confirmed).toBe(true);
      expect(existedBeforeConfirmation).toBe(false);
      expect(normalized).toContain(preview);
      expect(`${displayedCode}\n`).toBe(expected);
      expect(normalized.indexOf(preview)).toBeLessThan(
        normalized.indexOf("Create .devver.yaml?")
      );
      if (answer === "Yes") {
        expect(status, normalized).toBe(0);
        expect(readFileSync(destination, "utf-8")).toBe(expected);
      } else {
        expect(status, normalized).not.toBe(0);
        expect(existsSync(destination)).toBe(false);
        expect(normalized).toContain("Config creation cancelled");
      }
    } finally {
      child.kill();
      child.terminal?.close();
      rmSync(root, { recursive: true, force: true });
    }
  }
);
