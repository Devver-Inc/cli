import { Console, Data, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import { cliMessages } from "../../core/messages/cli";
import {
  createDeployment,
  createRepository,
  listMongoDatabases,
  listRepos,
} from "../../infra/api/deploy.requests";
import { getProjectById } from "../../infra/api/projects.requests";
import { readConfigFile } from "../../infra/config";
import { readConfig } from "../../infra/config/api";
import { getDeploymentEnv, mergeEnv } from "../../infra/config/secrets";
import { getCurrentProjectId } from "../../infra/state/project";
import {
  getLinkedRepoForCwd,
  linkRepoForCwd,
} from "../../infra/state/repository";
import { withApi } from "../api";
import {
  checkForConflicts,
  checkForGitRepo,
  checkRemoteBranch,
  getCurrentBranch,
  getCurrentCommit,
  pushBranch,
} from "../git";
import { Prompt } from "../prompts";
import { withSpinner } from "../spinner";
import { localDeploy } from "./local-deploy";
import { localDeployWatch } from "./local-watch";

class DeploymentError extends Data.TaggedError("DeploymentError")<{
  message: string;
}> {}

const resolveRepository = Effect.gen(function* () {
  const projectId = yield* Effect.tryPromise(getCurrentProjectId);
  if (projectId === null || projectId === "") {
    return yield* new DeploymentError({ message: "No projects found" });
  }
  const linked = yield* Effect.tryPromise(getLinkedRepoForCwd);
  const repositories = yield* listRepos(projectId);
  const current = repositories.find((repo) => repo.name === linked?.repoName);
  if (current !== undefined) {
    yield* Console.log(`  Linked repository: ${current.name}`);
    return { projectId, repoName: current.name, pushUrl: current.pushUrl };
  }
  yield* Console.log(
    linked === null
      ? "  No repository linked to this folder."
      : `  ⚠ Repository '${linked.repoName}' no longer exists on the server.`
  );
  const choice = yield* Prompt.select({
    message: "Select a repository to link to this folder",
    options: [
      ...repositories.map((repo) => ({ value: repo.name, label: repo.name })),
      { value: "new_repo", label: "Create a new repository" },
    ],
  });
  if (choice === Prompt.cancelled) {
    return yield* new DeploymentError({
      message: "Repository selection cancelled.",
    });
  }
  if (choice === "new_repo") {
    const name = yield* Prompt.input("What is the name of the new repository?");
    if (name === "" || name === Prompt.cancelled) {
      return yield* new DeploymentError({
        message: "Repository creation cancelled.",
      });
    }
    const created = yield* createRepository(projectId, { name });
    yield* Effect.tryPromise(async () =>
      linkRepoForCwd(created.name, created.pushUrl)
    );
    return { projectId, repoName: created.name, pushUrl: created.pushUrl };
  }
  const repo = repositories.find((item) => item.name === choice);
  if (repo === undefined) {
    return yield* new DeploymentError({
      message: `Repository '${choice}' not found.`,
    });
  }
  yield* Effect.tryPromise(async () => linkRepoForCwd(repo.name, repo.pushUrl));
  return { projectId, repoName: repo.name, pushUrl: repo.pushUrl };
});

const readDbName = (message: string) =>
  Prompt.input(message).pipe(
    Effect.map((name) =>
      name !== "" && name !== Prompt.cancelled ? { MONGO_URL: name } : undefined
    )
  );

export const resolveDbLinks = (projectId: string) =>
  Effect.gen(function* () {
    const project = yield* getProjectById(projectId);
    if (project.databaseConfiguration?.enabled !== true) {
      return undefined;
    }
    yield* Console.log(
      `\n  Database detected: ${project.databaseConfiguration.type} (enabled)`
    );
    if (project.databaseConfiguration.type !== "mongo") {
      yield* Console.log("  Database type linking not yet supported.");
      return undefined;
    }
    const databases = yield* listMongoDatabases(projectId);
    if (databases.length === 0) {
      yield* Console.log(
        "  No databases found on this project's MongoDB instance."
      );
      const create = yield* Prompt.select({
        message: "Would you like to specify a database name?",
        options: Prompt.Questions.YNOpts,
      });
      if (create !== true) {
        return undefined;
      }
      return yield* readDbName("Database name for MONGO_URL");
    }
    const choice = yield* Prompt.select({
      message: "Select a database to link:",
      options: [
        ...databases.map((db) => ({
          value: db.name,
          label: db.empty ? `${db.name} (empty)` : db.name,
        })),
        { value: "__new__", label: "Enter a new database name…" },
        { value: "__skip__", label: "Skip database linking" },
      ],
    });
    if (choice === Prompt.cancelled || choice === "__skip__") {
      return undefined;
    }
    return choice === "__new__"
      ? yield* readDbName("New database name for MONGO_URL")
      : { MONGO_URL: choice };
  });

const cloudDeploy = Effect.gen(function* () {
  const config = yield* Effect.try(() => readConfigFile()).pipe(
    Effect.withSpan("deploy.config")
  );
  if (config === null) {
    return yield* new DeploymentError({
      message: "Config file not found. Run 'devver init' to create one.",
    });
  }
  if (!("project" in config)) {
    return yield* new DeploymentError({
      message:
        "Local config is only supported for local deployments. Select a local server with 'devver attach' before deploying.",
    });
  }
  yield* checkForGitRepo.pipe(Effect.withSpan("deploy.git"));
  const { projectId, repoName, pushUrl } = yield* resolveRepository;
  const { branch, commit } = yield* Effect.gen(function* () {
    const current = yield* getCurrentBranch;
    const remoteBranchExists = yield* checkRemoteBranch(pushUrl, current);
    yield* checkForConflicts(pushUrl, current, remoteBranchExists);
    return { branch: current, commit: yield* getCurrentCommit };
  }).pipe(Effect.withSpan("deploy.git"));
  yield* Console.log(
    `\n  Deployment Summary:\n    Repository: ${repoName}\n    Branch: ${branch}\n    Commit: ${commit.slice(0, 7)}\n    Push URL: ${pushUrl}`
  );
  const confirm = yield* Prompt.select({
    message: "Proceed with deployment?",
    options: Prompt.Questions.YNOpts,
  });
  if (confirm !== true) {
    yield* Console.log("Deployment cancelled.");
    // oxlint-disable-next-line typescript/consistent-return -- Declined confirmation stops before pushing the branch.
    return;
  }
  yield* pushBranch(pushUrl, branch).pipe(
    Effect.withSpan("deploy.push"),
    withSpinner("Pushing", "cloud")
  );
  yield* Console.log(`Successfully pushed to ${repoName}`);
  const env = mergeEnv(config.env ?? {}, getDeploymentEnv(repoName));
  const dbLinks = yield* resolveDbLinks(projectId);
  const start = performance.now();
  const result = yield* createDeployment(projectId, {
    repo: repoName,
    branch,
    commit,
    service: config.services,
    env: Object.keys(env).length === 0 ? undefined : env,
    dbLinks,
  }).pipe(Effect.withSpan("deploy.api"), withSpinner("Deploying", "cloud"));
  yield* Console.log(
    `Deployment created successfully! (${((performance.now() - start) / 1000).toFixed(1)}s)`
  );
  yield* Console.log(`    Deployment ID: ${result.deploymentId}`);
  if (result.service.web !== undefined) {
    yield* Console.log(`    Web URL: ${result.service.web.url}`);
  }
  if (result.service.api !== undefined) {
    yield* Console.log(`    API URL: ${result.service.api.url}`);
  }
});

export const deploy = Command.make(
  "deploy",
  {
    verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
    open: Flag.Boolean("open").pipe(Flag.withDefault(false)),
    service: Flag.String("service").pipe(Flag.optional),
    watch: Flag.Boolean("watch").pipe(
      Flag.withDescription(cliMessages.watch.description),
      Flag.withDefault(false)
    ),
  },
  ({ verbose, open, service, watch }) =>
    Effect.gen(function* () {
      const target = (yield* Effect.tryPromise(readConfig).pipe(
        Effect.withSpan("deploy.config")
      ))["local-target"];
      if (target !== undefined) {
        if (watch) {
          return yield* localDeployWatch(
            target,
            verbose,
            open,
            Option.getOrUndefined(service)
          );
        }
        return yield* localDeploy(
          target,
          verbose,
          open,
          Option.getOrUndefined(service)
        );
      }
      if (Option.isSome(service)) {
        return yield* new DeploymentError({
          message:
            "--service is only supported for local deployments. Select a local server with 'devver attach' first.",
        });
      }
      if (open) {
        return yield* new DeploymentError({
          message:
            "--open is only supported for local deployments. Select a local server with 'devver attach' first.",
        });
      }
      if (watch) {
        return yield* new DeploymentError({
          message: cliMessages.watch.onlyLocal,
        });
      }
      const config = yield* Effect.try(() => readConfigFile());
      if (config === null) {
        return yield* new DeploymentError({
          message:
            "Config file not found. Run 'devver init' to create one for a supported target, or add a verified .devver.yaml manually.",
        });
      }
      if (!("project" in config)) {
        return yield* new DeploymentError({
          message:
            "Local config is only supported for local deployments. Select a local server with 'devver attach' before deploying.",
        });
      }
      return yield* withApi(cloudDeploy);
    })
).pipe(Command.withDescription("Deploy the current Git revision"));
