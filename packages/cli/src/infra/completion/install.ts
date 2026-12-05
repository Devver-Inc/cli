import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";

import { Data, Runtime } from "effect";

export class CompletionInstallError extends Data.TaggedError(
  "CompletionInstallError"
)<{
  message: string;
}> {
  [Runtime.errorReported] = true;
}

export type Shell = "bash" | "zsh" | "fish";

export const detectShell = (): Shell => {
  const shell = basename(process.env.SHELL ?? "");
  if (shell === "bash" || shell === "zsh" || shell === "fish") {
    return shell;
  }
  throw new CompletionInstallError({
    message: "Cannot detect a supported shell. Pass --shell bash, zsh or fish.",
  });
};

const readOptional = async (path: string) => {
  try {
    return await readFile(path, "utf-8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
};

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
const DOUBLE_QUOTED_SHELL_CHARACTER = /[\\$`"]/gu;

export const planCompletionInstall = async (shell: Shell, script: string) => {
  const home = homedir();
  const data = process.env.XDG_DATA_HOME;
  const config = process.env.XDG_CONFIG_HOME;
  const dataHome =
    data !== undefined && isAbsolute(data) ? data : join(home, ".local/share");
  const configHome =
    config !== undefined && isAbsolute(config) ? config : join(home, ".config");
  const file =
    shell === "fish"
      ? join(configHome, "fish/completions/devver.fish")
      : join(
          dataHome,
          "devver/completions",
          shell === "zsh" ? "_devver" : "devver.bash"
        );
  const changes = [
    {
      path: file,
      before: await readOptional(file),
      after: script,
      startup: false,
    },
  ];
  const startup: string[] = [];
  if (shell === "zsh") {
    startup.push(join(process.env.ZDOTDIR ?? home, ".zshrc"));
  } else if (shell === "bash") {
    startup.push(join(home, ".bashrc"));
    const profiles = [".bash_profile", ".bash_login", ".profile"].map((name) =>
      join(home, name)
    );
    let [login] = profiles;
    for (const profile of profiles) {
      if ((await readOptional(profile)) !== null) {
        login = profile;
        break;
      }
    }
    if (login !== undefined) {
      startup.push(login);
    }
  }
  const location = file.startsWith(`${home}/`)
    ? `"$HOME/${file.slice(home.length + 1).replaceAll(DOUBLE_QUOTED_SHELL_CHARACTER, (character) => `\\${character}`)}"`
    : quote(file);
  const source = `  . ${location}`;
  const load = `if [ -r ${location} ]; then\n${source}\nfi`;
  const setup =
    shell === "zsh"
      ? `if ! (( $+functions[compdef] )); then\n  autoload -Uz compinit\n  compinit\nfi\n\n${load}`
      : load;
  for (const path of startup) {
    const before = await readOptional(path);
    if (!(before ?? "").split("\n").includes(source)) {
      changes.push({
        path,
        before,
        after: `${before ?? ""}\n${setup}\n`,
        startup: true,
      });
    }
  }
  return changes.filter(({ before, after }) => before !== after);
};

export const applyCompletionInstall = async (
  changes: Awaited<ReturnType<typeof planCompletionInstall>>
) => {
  for (const change of changes) {
    if ((await readOptional(change.path)) !== change.before) {
      throw new CompletionInstallError({
        message: `File changed since preview: ${change.path}. Run the command again.`,
      });
    }
  }
  for (const change of changes) {
    await mkdir(dirname(change.path), { recursive: true });
    await (change.startup
      ? appendFile(
          change.path,
          change.after.slice((change.before ?? "").length),
          { mode: 0o600 }
        )
      : writeFile(change.path, change.after, { mode: 0o600 }));
  }
};
