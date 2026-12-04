import { ConfigProvider, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

import pkg from "../../../package.json" with { type: "json" };

const environment = ConfigProvider.orElse(
  ConfigProvider.fromEnv(),
  ConfigProvider.fromEnv({ env: { OTEL_TRACES_EXPORTER: "otlp" } })
);

export const tracingLayer = (serviceName: "devver-cli" | "devver-server") =>
  OtlpTracer.layerFromConfig({
    resource: { serviceName, serviceVersion: pkg.version },
  }).pipe(
    Layer.provide(OtlpSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(ConfigProvider.layer(environment)),
    Layer.catchCause(() => Layer.empty)
  );
