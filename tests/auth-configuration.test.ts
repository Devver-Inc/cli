import { expect, test } from "bun:test";

import { authConfiguration } from "@devver-inc/cli";

test("login defaults to the dev application and share audience through either endpoint setting", () => {
  const configured = authConfiguration({});
  expect(configured.endpoint).toBe("https://auth.dev.devver.app/");
  expect(configured.appId).toBe("yu4p6xn8yzpj72c6o95km");
  expect(configured.shareApi).toBe("https://share.dev.devver.app");
  expect(configured.shareResource).toBe("https://share.dev.devver.app/api");
  expect(configured.resources).toEqual([
    "http://localhost:9999",
    "https://share.dev.devver.app/api",
  ]);
  expect(configured.namespace).not.toBe("");
  for (const env of [
    { DEVVER_AUTH_ENDPOINT: "" },
    { DEVVER_AUTH_ENDPOINT: "https://auth.dev.devver.app" },
    { DEVVER_LOGTO_ENDPOINT: "https://auth.dev.devver.app/" },
    {
      DEVVER_AUTH_ENDPOINT: "https://auth.dev.devver.app/",
      DEVVER_LOGTO_ENDPOINT: "https://auth.devver.app/",
    },
  ]) {
    expect(authConfiguration(env)).toEqual(configured);
  }
});

test("Logto settings preserve production sessions and isolate other issuers and clients", () => {
  const production = authConfiguration({
    DEVVER_LOGTO_ENDPOINT: "https://auth.devver.app",
  });
  expect(production.endpoint).toBe("https://auth.devver.app/");
  expect(production.appId).toBe("ihq9chjvnkq0x81qeoi4m");
  expect(production.namespace).toBe("");
  expect(production.resources).toEqual(["http://localhost:9999"]);
  expect(
    authConfiguration({ DEVVER_LOGTO_ENDPOINT: "https://auth.dev.devver.app" })
      .appId
  ).toBe("yu4p6xn8yzpj72c6o95km");

  const dev = {
    DEVVER_LOGTO_ENDPOINT: "https://auth.dev.devver.app",
    DEVVER_LOGTO_APP_ID: "dev-app",
    DEVVER_SHARE_API: "https://share.dev.devver.app/",
  };
  const configured = authConfiguration(dev);
  expect(configured.endpoint).toBe("https://auth.dev.devver.app/");
  expect(configured.shareResource).toBe("https://share.dev.devver.app/api");
  expect(configured.resources).toEqual([
    "http://localhost:9999",
    "https://share.dev.devver.app/api",
  ]);
  expect(configured.namespace).not.toBe("");
  expect(
    authConfiguration({
      ...dev,
      DEVVER_LOGTO_ENDPOINT: `${dev.DEVVER_LOGTO_ENDPOINT}/`,
    }).namespace
  ).toBe(configured.namespace);
  expect(
    authConfiguration({ ...dev, DEVVER_LOGTO_APP_ID: "another-app" }).namespace
  ).not.toBe(configured.namespace);
  expect(
    authConfiguration({
      DEVVER_AUTH_ENDPOINT: "https://auth.custom.devver.app",
      DEVVER_LOGTO_APP_ID: "custom-app",
      DEVVER_SHARE_API: "https://share.custom.devver.app",
    })
  ).toEqual(
    authConfiguration({
      DEVVER_LOGTO_ENDPOINT: "https://auth.custom.devver.app/",
      DEVVER_LOGTO_APP_ID: "custom-app",
      DEVVER_SHARE_API: "https://share.custom.devver.app",
    })
  );
});

test("invalid auth settings fail without exposing their contents", () => {
  expect(() =>
    authConfiguration({
      DEVVER_LOGTO_ENDPOINT: "https://auth.custom.devver.app",
    })
  ).toThrow("Set DEVVER_LOGTO_APP_ID");
  expect(() =>
    authConfiguration({
      DEVVER_AUTH_ENDPOINT: "https://auth.custom.devver.app",
    })
  ).toThrow("Set DEVVER_LOGTO_APP_ID");
  expect(() => authConfiguration({ DEVVER_LOGTO_APP_ID: " " })).toThrow(
    "DEVVER_LOGTO_APP_ID must not be empty"
  );
  for (const invalid of [
    "http://auth.dev.devver.app",
    "https://user:private-password@auth.dev.devver.app",
    "https://auth.dev.devver.app/path",
    "https://auth.dev.devver.app?token=private-token",
    "https://auth.dev.devver.app#fragment",
    "not a URL",
  ]) {
    expect(() => authConfiguration({ DEVVER_LOGTO_ENDPOINT: invalid })).toThrow(
      "DEVVER_LOGTO_ENDPOINT must be an HTTPS origin"
    );
    expect(() => authConfiguration({ DEVVER_AUTH_ENDPOINT: invalid })).toThrow(
      "DEVVER_AUTH_ENDPOINT must be an HTTPS origin"
    );
    expect(() => authConfiguration({ DEVVER_SHARE_API: invalid })).toThrow(
      "DEVVER_SHARE_API must be an HTTPS origin"
    );
  }
});
