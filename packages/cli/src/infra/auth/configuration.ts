import { createHash } from "node:crypto";

const DEFAULT_ENDPOINT = "https://auth.dev.devver.app/";
const PRODUCTION_ENDPOINT = "https://auth.devver.app/";
const PRODUCTION_APP_ID = "ihq9chjvnkq0x81qeoi4m";
const DEFAULT_SHARE_API = "https://share.dev.devver.app";
const applications = new Map([
  [PRODUCTION_ENDPOINT, PRODUCTION_APP_ID],
  [DEFAULT_ENDPOINT, "yu4p6xn8yzpj72c6o95km"],
]);

function httpsOrigin(value: string, setting: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${setting} must be an HTTPS origin`);
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error(`${setting} must be an HTTPS origin`);
  }
  return url.origin;
}

export function authConfiguration(env: NodeJS.ProcessEnv = process.env) {
  const endpointSetting =
    (env.DEVVER_AUTH_ENDPOINT ?? "") === ""
      ? "DEVVER_LOGTO_ENDPOINT"
      : "DEVVER_AUTH_ENDPOINT";
  const endpoint = `${httpsOrigin(env[endpointSetting] ?? DEFAULT_ENDPOINT, endpointSetting)}/`;
  const appId = env.DEVVER_LOGTO_APP_ID ?? applications.get(endpoint);
  if (appId === undefined) {
    throw new Error(
      "Set DEVVER_LOGTO_APP_ID for the configured Logto endpoint"
    );
  }
  if (appId.trim() === "") {
    throw new Error("DEVVER_LOGTO_APP_ID must not be empty");
  }
  const shareApi = httpsOrigin(
    env.DEVVER_SHARE_API ?? DEFAULT_SHARE_API,
    "DEVVER_SHARE_API"
  );
  const namespace =
    endpoint === PRODUCTION_ENDPOINT && appId === PRODUCTION_APP_ID
      ? ""
      : `sessions/${createHash("sha256")
          .update(JSON.stringify([endpoint, appId]))
          .digest("hex")}/`;
  const shareResource = `${shareApi}/api`;
  const resources =
    endpoint !== PRODUCTION_ENDPOINT || env.DEVVER_SHARE_API !== undefined
      ? ["http://localhost:9999", shareResource]
      : ["http://localhost:9999"];
  return {
    endpoint,
    appId,
    shareApi,
    shareResource,
    resources,
    namespace,
  };
}

export const authStatePath = (path: string) =>
  `${authConfiguration().namespace}${path}`;
