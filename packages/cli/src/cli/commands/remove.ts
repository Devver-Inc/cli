import { Console, Data, Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";

import { removeLocalDeployment } from "../../infra/api/local-deploy.requests";
import { readConfig } from "../../infra/config/api";
import { withLocalApi } from "../api";
import { withSpinner } from "../spinner";

class RemoveError extends Data.TaggedError("RemoveError")<{
  message: string;
}> {}

export const remove = Command.make(
  "remove",
  {
    deploymentId: Argument.String("deploymentId").pipe(
      Argument.withSchema(Schema.String.check(Schema.isUUID(4)))
    ),
  },
  ({ deploymentId }) =>
    Effect.gen(function* () {
      const target = (yield* Effect.tryPromise(readConfig))["local-target"];
      if (target === undefined) {
        return yield* new RemoveError({
          message: "Attach a local server before removing deployments",
        });
      }
      const result = yield* withLocalApi(
        target,
        removeLocalDeployment(deploymentId)
      ).pipe(withSpinner("Removing", "local"));
      return yield* Console.log(`Removed deployment ${result.removed}`);
    })
).pipe(
  Command.withDescription(
    "Remove a local deployment unless another deployment depends on it"
  )
);
