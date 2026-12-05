import { Schema } from "effect";

import { errorMessages } from "../../core/messages/errors";

export const BackendErrorBodySchema = Schema.Struct({
  message: Schema.optional(
    Schema.Union([Schema.String, Schema.Array(Schema.String)])
  ),
  error: Schema.optional(Schema.String),
  statusCode: Schema.optional(Schema.Finite),
  field: Schema.optional(Schema.String),
  value: Schema.optional(Schema.String),
  errors: Schema.optional(
    Schema.Array(
      Schema.Struct({
        field: Schema.String,
        message: Schema.String,
        value: Schema.optional(Schema.String),
      })
    )
  ),
});

export type BackendErrorBody = typeof BackendErrorBodySchema.Type;

const isCode = (message: BackendErrorBody["message"]): message is string =>
  typeof message === "string";

const isKnownCode = (
  code: string
): code is keyof typeof errorMessages.backend =>
  Object.hasOwn(errorMessages.backend, code);

export function getErrorMessage(code: string, fallback?: string): string {
  return isKnownCode(code) ? errorMessages.backend[code] : (fallback ?? code);
}

export function errorCode(
  body: BackendErrorBody | undefined
): string | undefined {
  return isCode(body?.message) ? body.message : undefined;
}

export function formatBackendError(body: BackendErrorBody): string {
  const code = errorCode(body);
  const statusLabel =
    body.statusCode === undefined ? "" : `(${body.statusCode})`;

  if (body.errors !== undefined && body.errors.length > 0) {
    const details = body.errors
      .map(
        (e: NonNullable<BackendErrorBody["errors"]>[number]) =>
          `${e.field}: ${e.message}`
      )
      .join("; ");
    return `${errorMessages.request.validationFailed({ details })} ${statusLabel}`.trim();
  }

  if (
    code === "UNIQUE_CONSTRAINT_VIOLATION" &&
    body.field !== undefined &&
    body.field !== ""
  ) {
    const friendly = getErrorMessage("UNIQUE_CONSTRAINT");
    return `${errorMessages.request.field({ message: friendly, field: body.field })} ${statusLabel}`.trim();
  }

  if (code !== undefined && code !== "") {
    const friendly = getErrorMessage(code);
    if (friendly !== code) {
      return `${friendly} ${statusLabel}`.trim();
    }
    if (body.error !== undefined && body.error !== "") {
      return `${code} — ${body.error} ${statusLabel}`.trim();
    }
    return `${code} ${statusLabel}`.trim();
  }

  if (Array.isArray(body.message) && body.message.length > 0) {
    return `${body.message.join("; ")} ${statusLabel}`.trim();
  }

  if (body.error !== undefined && body.error !== "") {
    return `${body.error} ${statusLabel}`.trim();
  }

  return `${errorMessages.request.failed} ${statusLabel}`.trim();
}
