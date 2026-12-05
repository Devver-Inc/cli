import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const effectDirective = ["@effect", "diagnostics"].join("-");

test("the Oxlint rule rejects missing and blank command descriptions", () => {
  const output = execFileSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `import { RuleTester } from "oxlint/plugins-dev";
       import plugin from "./scripts/oxlint-devver.mjs";
       new RuleTester().run("command-description", plugin.rules["command-description"], {
         valid: [
           'Command.make("deploy").pipe(Command.withDescription("Deploy a project"));',
           'Command.make("deploy").pipe(Command.withDescription("Deploy a project"), Command.withSubcommands([]));',
           'import { cliMessages } from "../../core/messages/cli"; Command.make("init").pipe(Command.withDescription(cliMessages.init.description));',
           'import { cliMessages as messages } from "../../core/messages/cli"; Command.make("init").pipe(Command.withDescription(messages.init.description));',
           { code: 'const cliMessages = { init: { description: "Initialize a project" } };', filename: '/packages/cli/src/core/messages/cli.ts' }
         ],
         invalid: [
           { code: 'Command.make("deploy");', errors: [{ message: /Add .pipe/u }] },
           { code: 'Command.make("deploy").pipe(Command.withDescription("   "));', errors: [{ message: /Add .pipe/u }] },
           { code: 'Command.make("deploy").pipe(Command.withSubcommands([]));', errors: [{ message: /Add .pipe/u }] },
           { code: 'Command.make("init").pipe(Command.withDescription(cliMessages.init.description));', errors: [{ message: /Add .pipe/u }] },
           { code: 'import { cliMessages } from "../../other"; Command.make("init").pipe(Command.withDescription(cliMessages.init.description));', errors: [{ message: /Add .pipe/u }] },
           { code: 'import { cliMessages } from "../../core/messages/cli"; Command.make("init").pipe(Command.withDescription(cliMessages.init.runCommand));', errors: [{ message: /Add .pipe/u }] },
           { code: 'import { cliMessages } from "../../core/messages/cli"; Command.make("init").pipe(Command.withDescription(cliMessages["init"].description));', errors: [{ message: /Add .pipe/u }] },
           { code: 'const cliMessages = { init: { description: "  " } };', filename: '/packages/cli/src/core/messages/cli.ts', errors: [{ message: /Catalog command descriptions/u }] }
         ]
       });`,
    ],
    { cwd: root, encoding: "utf-8" }
  );
  expect(output).toBe("");
});

test("the Oxlint rule rejects every comment except tool directives", () => {
  const output = execFileSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `import { RuleTester } from "oxlint/plugins-dev";
       import plugin from "./scripts/oxlint-devver.mjs";
       const errors = [{ message: /Remove this comment/u }];
       new RuleTester().run("no-comments", plugin.rules["no-comments"], {
         valid: [
           "#!/usr/bin/env bun\\nconst a = 1;",
           "// oxlint-disable-next-line no-console -- CLI output\\nconsole.log(1);",
           "/* eslint-disable no-console */\\nconsole.log(1);",
           "// ${effectDirective}-next-line strictEffectProvide:off\\nconst a = 1;",
           "/**\\n * @effect-expect-leaking Spawner\\n */\\nconst a = 1;",
           "const s = '// not a comment';"
         ],
         invalid: [
           { code: "// explains a thing\\nconst a = 1;", errors },
           { code: "const a = 1; // trailing", errors },
           { code: "// TODO: later\\nconst a = 1;", errors },
           { code: "/** Docs. */\\nconst a = 1;", errors },
           { code: "/**\\n * Leaks it on purpose.\\n * @effect-expect-leaking Spawner\\n */\\nconst a = 1;", errors },
           { code: "/** */\\nconst a = 1;", errors },
           { code: "// see oxlint-disable usage\\nconst a = 1;", errors }
         ]
       });`,
    ],
    { cwd: root, encoding: "utf-8" }
  );
  expect(output).toBe("");
});
