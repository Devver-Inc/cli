import { Console, Effect } from "effect";

import { createLocalDeployment } from "../../infra/api/local-deploy.requests";
import { openBrowser } from "../../infra/auth/browser";
import type { LocalTargetSchema } from "../../infra/config/api";
import { withLocalApi } from "../api";
import { getCurrentCommit, getRepositoryRoot } from "../git";

const MILLISECONDS = 1000;

export const localDeploy = (
  target: typeof LocalTargetSchema.Type,
  verbose: boolean,
  open: boolean,
  service?: string
) =>
  withLocalApi(
    target,
    Effect.gen(function* () {
      const { source, commit } = yield* Effect.all({
        source: getRepositoryRoot,
        commit: getCurrentCommit,
      }).pipe(Effect.withSpan("deploy.git"));
      if (verbose) {
        yield* Console.log(
          `\n  Deploying to ${target.name} (${target.instanceId})\n    Repository: ${source}\n    Commit: ${commit}`
        );
      }
      yield* Console.log(
        "  ⚠ Local deployments are not sandboxed: deployed code runs with your own user's access."
      );
      const start = performance.now();
      const deployment = yield* createLocalDeployment({
        source,
        commit,
        service,
      }).pipe(Effect.withSpan("deploy.api"));
      if (verbose) {
        yield* Console.log(
          `\nDeployment ready (${((performance.now() - start) / MILLISECONDS).toFixed(1)}s)`
        );
        yield* Console.log(`    Deployment ID: ${deployment.deploymentId}`);
        yield* Console.log(`    Commit: ${deployment.commit}`);
      } else {
        yield* Console.log("\nDeployment ready");
      }
      yield* Console.log(`    App URL: ${deployment.url}`);
      if (deployment.composition !== undefined) {
        yield* Console.log(
          `    Service: ${deployment.composition.appName}/${deployment.composition.serviceName}`
        );
        for (const pin of deployment.composition.pins) {
          yield* Console.log(
            `    Depends on ${pin.service}: ${pin.deploymentId}`
          );
        }
      }
      if (
        open &&
        !(yield* Effect.promise(async () => openBrowser(deployment.url)))
      ) {
        yield* Console.log("  ⚠ Could not open the app URL in a browser.");
      }
    })
  );
