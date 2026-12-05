import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = join(import.meta.dir, "..");

test.each([
  [undefined, "https://auth.devver.app/oidc/.well-known/openid-configuration"],
  ["", "https://auth.devver.app/oidc/.well-known/openid-configuration"],
  [
    "https://auth.example.com/tenant/",
    "https://auth.example.com/tenant/oidc/.well-known/openid-configuration",
  ],
])("auth discovery respects DEVVER_AUTH_ENDPOINT=%s", (endpoint, expected) => {
  const root = mkdtempSync(join(tmpdir(), "devver-auth-endpoint-"));
  try {
    const result = Bun.spawnSync(
      [
        "bun",
        "-e",
        `
          import { createLogtoClient } from "./packages/cli/index.ts";
          globalThis.fetch = async (input) => {
            process.stdout.write(String(input));
            throw new Error("discovery probe");
          };
          await createLogtoClient().signIn({
            redirectUri: "http://localhost:9999/callback",
          }).catch((error) => {
            if (error.message !== "discovery probe") throw error;
          });
        `,
      ],
      {
        cwd: repo,
        env: {
          ...process.env,
          DEVVER_AUTH_ENDPOINT: endpoint,
          XDG_DATA_HOME: join(root, "data"),
          XDG_CONFIG_HOME: join(root, "config"),
          XDG_CACHE_HOME: join(root, "cache"),
          XDG_STATE_HOME: join(root, "state"),
        },
        stdout: "pipe",
        stderr: "pipe",
      }
    );
    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toBe(expected);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
