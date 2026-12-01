import { Console, Data, Effect, Option, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import type { ApiRequestError } from "../../infra/api/client";
import { ApiError } from "../../infra/api/client";
import {
  listLocalDeployments,
  publishLocalDeployment,
} from "../../infra/api/local-deploy.requests";
import { openBrowser } from "../../infra/auth/browser";
import { getShareAccessToken } from "../../infra/auth/session";
import { readConfig } from "../../infra/config/api";
import { withLocalApi } from "../api";

class PublishError extends Data.TaggedError("PublishError")<{
  message: string;
}> {}

const latestReadyDeployment = Effect.gen(function* () {
  const statuses = yield* listLocalDeployments;
  return statuses.findLast((status) => status.status === "ready")?.deploymentId;
});

export const publish = Command.make(
  "publish",
  {
    deploymentId: Argument.String("deploymentId").pipe(
      Argument.withSchema(Schema.String.check(Schema.isUUID(4))),
      Argument.optional
    ),
    open: Flag.Boolean("open").pipe(Flag.withDefault(false)),
  },
  ({ deploymentId, open }) =>
    Effect.gen(function* () {
      const target = (yield* Effect.tryPromise(readConfig))["local-target"];
      if (target === undefined) {
        return yield* new PublishError({
          message: "Attach a local server before publishing a deployment",
        });
      }
      const id =
        Option.getOrUndefined(deploymentId) ??
        (yield* withLocalApi(target, latestReadyDeployment));
      if (id === undefined) {
        return yield* new PublishError({
          message:
            "No deployment id given and no ready deployment exists on the attached server",
        });
      }
      const shareToken = yield* Effect.tryPromise(async () =>
        getShareAccessToken()
      ).pipe(Effect.orElseSucceed(() => null));
      const result = yield* withLocalApi(
        target,
        publishLocalDeployment(id, shareToken ?? undefined)
      ).pipe(
        Effect.catch(
          (error: ApiRequestError) =>
            new PublishError({
              message:
                error instanceof ApiError &&
                error.status >= 400 &&
                error.status < 500
                  ? `${error.message} Log in with 'devver auth login' and publish again.`
                  : error.message,
            })
        )
      );
      yield* Console.log(
        `Published deployment ${id}\n    Public URL: ${result.url}`
      );
      if (
        open &&
        !(yield* Effect.promise(async () => await openBrowser(result.url)))
      ) {
        yield* Console.log("  ⚠ Could not open the public URL in a browser.");
      }
      return yield* Effect.void;
    })
).pipe(
  Command.withDescription(
    "Publish a ready local deployment on its public HTTPS URL"
  )
);
