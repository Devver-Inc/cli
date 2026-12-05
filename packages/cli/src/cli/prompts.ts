import {
  intro as clackIntro,
  outro as clackOutro,
  select as clackSelect,
  spinner as clackSpinner,
  isCancel,
  password,
  text,
} from "@clack/prompts";
import { Effect } from "effect";

import { cliMessages } from "../core/messages/cli";

const cancelled = Symbol("Prompt.cancelled");
const YNOpts = [
  { value: true, label: cliMessages.prompts.yes },
  { value: false, label: cliMessages.prompts.no },
];
const Questions = { YNOpts };

const intro = (msg: string) =>
  Effect.sync(() => {
    clackIntro(msg);
  });
const outro = (msg: string) =>
  Effect.sync(() => {
    clackOutro(msg);
  });

const select = <Value>(opts: Parameters<typeof clackSelect<Value>>[0]) =>
  Effect.tryPromise(async () => clackSelect(opts)).pipe(
    Effect.map((result) => (isCancel(result) ? cancelled : result))
  );

const spinner = () => {
  const s = clackSpinner();
  return {
    start: (msg: string) =>
      Effect.sync(() => {
        s.start(msg);
      }),
    stop: (msg: string) =>
      Effect.sync(() => {
        s.stop(msg);
      }),
  };
};

const input = (message: string, initialValue?: string) =>
  Effect.tryPromise(async () =>
    text(initialValue === undefined ? { message } : { message, initialValue })
  ).pipe(Effect.map((result) => (isCancel(result) ? cancelled : result)));

const secretInput = (message: string) =>
  Effect.tryPromise(async () => password({ message })).pipe(
    Effect.map((result) => (isCancel(result) ? cancelled : result))
  );

export const Prompt = {
  cancelled,
  intro,
  outro,
  select,
  spinner,
  input,
  secretInput,
  Questions,
} as const;
