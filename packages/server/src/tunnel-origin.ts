import { Config, Context, Effect, Layer } from "effect";

const DEFAULT_SHARE_API = "https://share.dev.devver.app";

const invalidOrigin = (value: string) =>
  new Error(`DEVVER_SHARE_API must be an HTTPS origin, got '${value}'`);

const httpsOrigin = (value: string): string => {
  if (value === DEFAULT_SHARE_API) {
    return value;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalidOrigin(value);
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw invalidOrigin(value);
  }
  return url.origin;
};

export interface ShareOriginService {
  readonly api: string;
}

export const ShareOrigin = Context.Service<ShareOriginService>(
  "devver/server/tunnel-origin/ShareOrigin"
);

export const shareOriginLayer = Layer.effect(
  ShareOrigin,
  Effect.map(
    Effect.gen(function* () {
      const configured = yield* Config.String("DEVVER_SHARE_API").pipe(
        Config.withDefault(DEFAULT_SHARE_API)
      );
      return httpsOrigin(configured);
    }),
    (api) => ShareOrigin.of({ api })
  )
);
