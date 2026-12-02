import { styleText } from "node:util";

import { Effect } from "effect";

const logo = "[❯❯❯";
const accents = [[0, 1], [1, 2], [2, 3], [3], [], [0]];
export const deploySpinnerInterval = 160;

export const deploySpinnerFrame = (
  elapsed: number,
  target: "local" | "cloud"
) => {
  if (process.env.NO_COLOR !== undefined) {
    return logo;
  }
  const accent =
    accents[Math.floor(elapsed / deploySpinnerInterval) % accents.length] ?? [];
  const color = target === "local" ? "cyan" : "magenta";
  return logo
    .split("")
    .map((character, index) =>
      styleText(accent.includes(index) ? color : "white", character, {
        validateStream: false,
      })
    )
    .join("");
};

export const withDeploySpinner = <A, E, R>(
  target: "local" | "cloud",
  operation: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    if (
      !process.stdout.isTTY ||
      !process.stderr.isTTY ||
      process.env.TERM === "dumb"
    ) {
      return operation;
    }
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        const start = performance.now();
        const render = () => {
          process.stderr.write(
            `\r\u001B[2K  ${deploySpinnerFrame(performance.now() - start, target)} Deploying · ${target}`
          );
        };
        render();
        return setInterval(render, deploySpinnerInterval);
      }),
      () => operation,
      (timer) =>
        Effect.sync(() => {
          clearInterval(timer);
          process.stderr.write("\r\u001B[2K");
        })
    );
  });
