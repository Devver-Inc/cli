import { Console, Data, Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";

import { removeLocalService } from "../../infra/api/local-deploy.requests";
import { readConfig } from "../../infra/config/api";
import { withLocalApi } from "../api";

class ServiceError extends Data.TaggedError("ServiceError")<{
  message: string;
}> {}

const remove = Command.make(
  "remove",
  {
    serviceId: Argument.String("serviceId").pipe(
      Argument.withSchema(Schema.String.check(Schema.isUUID(4)))
    ),
  },
  ({ serviceId }) =>
    Effect.gen(function* () {
      const target = (yield* Effect.tryPromise(readConfig))["local-target"];
      if (target === undefined) {
        return yield* new ServiceError({
          message: "Attach a local server before removing services",
        });
      }
      const result = yield* withLocalApi(target, removeLocalService(serviceId));
      return yield* Console.log(`Removed service ${result.removed}`);
    })
).pipe(Command.withDescription("Remove an empty local service"));

export const service = Command.make("service").pipe(
  Command.withDescription("Manage local services"),
  Command.withSubcommands([remove])
);
