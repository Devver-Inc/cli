import { createHash } from "node:crypto";

const DEFAULT_ENDPOINT = "https://auth.devver.app/";
const DEFAULT_APP_ID = "ihq9chjvnkq0x81qeoi4m";
const DEFAULT_SHARE_API = "https://share.dev.devver.app";
const applications = new Map([
  [DEFAULT_ENDPOINT, DEFAULT_APP_ID],
  ["https://auth.dev.devver.app/", "yu4p6xn8yzpj72c6o95km"],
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
  const legacyEndpoint = env.DEVVER_AUTH_ENDPOINT;
  if (legacyEndpoint !== undefined && legacyEndpoint !== "") {
    return {
      endpoint: legacyEndpoint,
      appId: DEFAULT_APP_ID,
      shareApi: DEFAULT_SHARE_API,
      shareResource: `${DEFAULT_SHARE_API}/api`,
      resources: ["http://localhost:9999"],
      namespace: "",
    };
  }
  const endpoint = `${httpsOrigin(env.DEVVER_LOGTO_ENDPOINT ?? DEFAULT_ENDPOINT, "DEVVER_LOGTO_ENDPOINT")}/`;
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
    endpoint === DEFAULT_ENDPOINT && appId === DEFAULT_APP_ID
      ? ""
      : `sessions/${createHash("sha256")
          .update(JSON.stringify([endpoint, appId]))
          .digest("hex")}/`;
  const shareResource = `${shareApi}/api`;
  const resources =
    endpoint !== DEFAULT_ENDPOINT || env.DEVVER_SHARE_API !== undefined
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
