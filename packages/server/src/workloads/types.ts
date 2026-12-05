import type { DaemonSlot } from "../deployment-host";

export interface WorkloadTarget extends DaemonSlot {
  readonly worktree: string;
  readonly root?: string | undefined;
  readonly buildEnv?: Readonly<Record<string, string>> | undefined;
  readonly runtimeEnv?: Readonly<Record<string, string>> | undefined;
  readonly fnoxConfigDirectory?: string | undefined;
}

export type { DaemonSlot, DaemonSpec } from "../deployment-host";
