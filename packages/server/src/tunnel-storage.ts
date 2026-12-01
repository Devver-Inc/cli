import type {
  OpenTunnelClientOptions,
  OpenTunnelIdentity,
  OpenTunnelPendingIdentity,
  OpenTunnelStoredTunnel,
} from "@opentunnel/client/effect";
import { OpenTunnelStorageError } from "@opentunnel/client/effect";
import { Effect } from "effect";

import { TUNNEL_PROFILE } from "./tunnel-machine";
import type {
  MachineTunnelService,
  TunnelIdentityUnusable,
} from "./tunnel-machine";

type MachineStorage = NonNullable<OpenTunnelClientOptions["storage"]>;

const unusable = (cause: TunnelIdentityUnusable) =>
  new OpenTunnelStorageError({
    message: cause.message,
    cause,
  });

export const machineTunnelStorage = (
  machine: MachineTunnelService
): MachineStorage => ({
  profiles: () =>
    Effect.map(machine.read, (state) =>
      state.identity === undefined ? [] : [TUNNEL_PROFILE]
    ).pipe(Effect.mapError(unusable)),
  load: () =>
    Effect.map(
      machine.read,
      (state): OpenTunnelIdentity | undefined => state.identity
    ).pipe(Effect.mapError(unusable)),
  save: (_profile, identity) =>
    Effect.mapError(machine.saveIdentity(identity), unusable),
  loadPending: () =>
    Effect.map(
      machine.read,
      (state): OpenTunnelPendingIdentity | undefined => state.pending
    ).pipe(Effect.mapError(unusable)),
  savePending: (_profile, pending) =>
    Effect.mapError(
      machine.savePending({
        id: pending.id,
        hostname: pending.hostname,
        token: pending.token,
        privateKey: pending.privateKey,
        csr: pending.csr,
      }),
      unusable
    ),
  remove: () => Effect.mapError(machine.clearPending, unusable),
  list: () =>
    Effect.map(machine.read, (state): readonly OpenTunnelStoredTunnel[] =>
      state.identity === undefined
        ? []
        : [
            {
              profile: TUNNEL_PROFILE,
              tunnel: state.identity,
            },
          ]
    ).pipe(Effect.mapError(unusable)),
});
