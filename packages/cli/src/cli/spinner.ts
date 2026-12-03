import { styleText } from "node:util";

import { Effect } from "effect";
import { TerminalCapabilities } from "effect/cli";

type Target = "local" | "cloud";

const logo = "[❯❯❯";
const accents = [[0, 1], [1, 2], [2, 3], [3], [], [0]];
export const spinnerInterval = 160;

export const spinnerFrame = (
  elapsed: number,
  target: Target,
  canColor: boolean
) => {
  if (!canColor) {
    return logo;
  }
  const accent =
    accents[Math.floor(elapsed / spinnerInterval) % accents.length] ?? [];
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

export const withSpinner =
  (message: string, target: Target) =>
  <A, E, R>(operation: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.gen(function* () {
      const { canAnimate, canColor } =
        yield* TerminalCapabilities.TerminalCapabilities;
      if (!canAnimate || !process.stderr.isTTY) {
        return yield* operation;
      }
      return yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          const start = performance.now();
          const render = () => {
            process.stderr.write(
              `\r\u001B[2K  ${spinnerFrame(performance.now() - start, target, canColor)} ${message} · ${target}`
            );
          };
          render();
          return setInterval(render, spinnerInterval);
        }),
        () => operation,
        (timer) =>
          Effect.sync(() => {
            clearInterval(timer);
            process.stderr.write("\r\u001B[2K");
          })
      );
    });
