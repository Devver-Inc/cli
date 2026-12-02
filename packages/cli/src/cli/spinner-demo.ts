import { styleText } from "node:util";

import { NodeRuntime } from "@effect/platform-node";
import { Console, Effect } from "effect";

import { codeBlock } from "./code-block";
import { deploySpinnerFrame, deploySpinnerInterval } from "./deploy-spinner";

const deploySpinners = [
  { name: "Braille", frames: "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏".split(""), interval: 80 },
  { name: "Orbit", frames: "⠁⠂⠄⡀⢀⠠⠐⠈".split(""), interval: 100 },
  { name: "Quadrants", frames: "◴◷◶◵".split(""), interval: 140 },
  { name: "Circle", frames: "◐◓◑◒".split(""), interval: 140 },
  { name: "Arc", frames: "◜◝◞◟".split(""), interval: 120 },
  { name: "Sweep", frames: "|/-\\".split(""), interval: 120 },
  { name: "Pulse", frames: "·•●•".split(""), interval: 180 },
  { name: "Blocks", frames: "▁▂▃▄▅▆▇█▇▆▅▄▃▂".split(""), interval: 90 },
  { name: "Shades", frames: "░▒▓█▓▒".split(""), interval: 140 },
  {
    name: "Bounce",
    frames: ["●···", "·●··", "··●·", "···●", "··●·", "·●··"],
    interval: 130,
  },
  {
    name: "Scanner",
    frames: ["▰▱▱▱", "▱▰▱▱", "▱▱▰▱", "▱▱▱▰", "▱▱▰▱", "▱▰▱▱"],
    interval: 130,
  },
  { name: "Ellipsis", frames: ["·  ", "·· ", "···", "   "], interval: 240 },
  { name: "Diamond", frames: "◇◈◆◈".split(""), interval: 180 },
  { name: "Corners", frames: "┌┐┘└".split(""), interval: 140 },
  {
    name: "Wave",
    frames: ["▁▃▅▇▅▃", "▃▅▇▅▃▁", "▅▇▅▃▁▃", "▇▅▃▁▃▅", "▅▃▁▃▅▇", "▃▁▃▅▇▅"],
    interval: 110,
  },
  {
    name: "Logo build",
    frames: ["❯  ", "❯❯ ", "❯❯❯", "   "],
    interval: 220,
  },
  {
    name: "Logo breathe",
    frames: ["❯  ", "❯❯ ", "❯❯❯", "❯❯ "],
    interval: 220,
  },
  {
    name: "Logo chase",
    frames: ["[❯❯❯"],
    interval: deploySpinnerInterval,
  },
] as const;

const spinnerFrame = (
  spinner: (typeof deploySpinners)[number],
  elapsed: number,
  target: "local" | "cloud"
) => {
  if (spinner.name === "Logo chase") {
    return deploySpinnerFrame(elapsed, target);
  }
  const frame =
    spinner.frames[
      Math.floor(elapsed / spinner.interval) % spinner.frames.length
    ] ?? "";
  return process.env.NO_COLOR === undefined
    ? styleText(target === "local" ? "cyan" : "magenta", frame, {
        validateStream: false,
      })
    : frame;
};

const logoOnly = process.argv.includes("--logo");
const candidates = deploySpinners
  .map((spinner, index) => ({ spinner, number: index + 1 }))
  .filter(({ number }) => !logoOnly || number === 18);

const rows = (elapsed: number) =>
  candidates.map(({ spinner, number }) => {
    const label = `${String(number).padStart(2)} ${spinner.name.padEnd(12)}`;
    const padding = " ".repeat(6 - (spinner.frames[0]?.length ?? 0));
    return `  ${label} ${spinnerFrame(spinner, elapsed, "local")}${padding} Deploying · local     ${spinnerFrame(spinner, elapsed, "cloud")}${padding} Deploying · cloud`;
  });

const demo = Effect.gen(function* () {
  const heading = [
    `${logoOnly ? "Bracketed logo chase" : "Deploy spinner candidates"} · cyan = local · magenta = cloud\n`,
    codeBlock("Logo chase is the default", "devver deploy"),
    "\nCtrl-C exits.\n",
  ].join("\n");
  if (
    !process.stdout.isTTY ||
    !process.stderr.isTTY ||
    process.env.TERM === "dumb"
  ) {
    return yield* Console.log(
      `${heading}\n${candidates
        .map(
          ({ spinner, number }) =>
            `${number}. ${spinner.name}: ${spinner.frames.join(" ")}`
        )
        .join("\n")}`
    );
  }
  return yield* Effect.acquireUseRelease(
    Effect.sync(() => {
      const start = performance.now();
      process.stderr.write(`${heading}\n${rows(0).join("\n")}\n`);
      return setInterval(() => {
        process.stderr.write(
          `\u001B[${candidates.length}A${rows(performance.now() - start)
            .map((row) => `\r\u001B[2K${row}`)
            .join("\n")}\n`
        );
      }, 40);
    }),
    () => Effect.never,
    (timer) =>
      Effect.sync(() => {
        clearInterval(timer);
      })
  );
});

NodeRuntime.runMain(demo);
