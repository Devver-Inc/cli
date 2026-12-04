import { Console, Data, Effect } from "effect";
import { Command } from "effect/cli";

import { createRepository, listRepos } from "../../infra/api/deploy.requests";
import { getCurrentProjectId } from "../../infra/state/project";
import {
  getLinkedRepoForCwd,
  linkRepoForCwd,
} from "../../infra/state/repository";
import { withApi } from "../api";
import { Prompt } from "../prompts";

class RepositorySelectionError extends Data.TaggedError(
  "RepositorySelectionError"
)<{ message: string }> {}

const newRepo = "new_repo";
const list = Command.make("list", {}, () =>
  Effect.gen(function* () {
    const projectId = yield* Effect.tryPromise(getCurrentProjectId);
    if (projectId === null || projectId === "") {
      yield* Console.log("✗ No projects found");
      return;
    }
    yield* withApi(
      Effect.gen(function* () {
        const repositories = yield* listRepos(projectId);
        const linked = yield* Effect.tryPromise(getLinkedRepoForCwd);
        yield* Prompt.intro("Select active repository");
        const choice = yield* Prompt.select({
          message: "Select active repository",
          options: [
            ...repositories.map((repo) => ({
              value: repo.name,
              label:
                linked?.repoName === repo.name
                  ? `${repo.name} (linked)`
                  : repo.name,
            })),
            { value: newRepo, label: "Create a new repository" },
          ],
        });
        if (choice === Prompt.cancelled) {
          yield* Prompt.outro("Selection canceled");
          return;
        }
        if (choice === newRepo) {
          const name = yield* Prompt.input("What is the name of the new repo?");
          if (name === "" || name === Prompt.cancelled) {
            yield* Prompt.outro("Selection canceled");
            return;
          }
          const created = yield* createRepository(projectId, { name });
          yield* Effect.tryPromise(async () =>
            linkRepoForCwd(created.name, created.pushUrl)
          );
          yield* Prompt.outro(`Now using repository: ${created.name}`);
          return;
        }
        const repo = repositories.find((item) => item.name === choice);
        if (repo === undefined) {
          // oxlint-disable-next-line typescript/consistent-return -- A vanished selection must fail, not link a different repository.
          return yield* new RepositorySelectionError({
            message: "Repository selection is no longer valid",
          });
        }
        yield* Effect.tryPromise(async () =>
          linkRepoForCwd(repo.name, repo.pushUrl)
        );
        yield* Prompt.outro(`Now using repository: ${repo.name}`);
      })
    );
  })
).pipe(Command.withDescription("List and select a repository"));

export const repos = Command.make("repos").pipe(
  Command.withDescription("Manage repositories"),
  Command.withSubcommands([list])
);
