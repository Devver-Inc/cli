import { Console, Data, Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";

import {
  listLocalApps,
  listLocalServices,
  removeLocalService,
} from "../../infra/api/local-deploy.requests";
import { readConfig } from "../../infra/config/api";
import { withLocalApi } from "../api";

class ServiceError extends Data.TaggedError("ServiceError")<{
  message: string;
}> {}

const list = Command.make("list", {}, () =>
  Effect.gen(function* () {
    const target = (yield* Effect.tryPromise(readConfig))["local-target"];
    if (target === undefined) {
      return yield* new ServiceError({
        message: "Attach a local server before listing services",
      });
    }
    const { apps, services } = yield* withLocalApi(
      target,
      Effect.all({ apps: listLocalApps, services: listLocalServices })
    );
    if (services.length === 0) {
      return yield* Console.log("No services found");
    }
    const appNames = new Map(apps.map((app) => [app.appId, app.appName]));
    for (const entry of services) {
      yield* Console.log(
        `${appNames.get(entry.appId) ?? entry.appId}/${entry.serviceName} (${entry.serviceId})`
      );
    }
    return undefined;
  })
).pipe(
  Command.withDescription(
    "List local services and their removal IDs, including empty services"
  )
);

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
  Command.withSubcommands([list, remove])
);
