import type React from "react";

import { tuiMessages } from "../../core/messages/tui";
import { theme } from "../theme";

export function ListPlaceholder({
  kind,
  empty,
  repositoryId,
}: {
  readonly kind: "loading" | "loaded" | "failed" | "unsupported";
  readonly empty: boolean;
  readonly repositoryId: string | undefined;
}): React.ReactNode {
  if (kind === "loading") {
    return <text fg={theme.muted}>{tuiMessages.deployments.loading}</text>;
  }
  if (kind === "failed") {
    return <text fg={theme.rose}>{tuiMessages.deployments.failed}</text>;
  }
  if (kind === "unsupported") {
    return <text fg={theme.muted}>{tuiMessages.deployments.unsupported}</text>;
  }
  if (!empty) {
    return null;
  }
  return (
    <text fg={theme.muted}>
      {repositoryId === undefined
        ? tuiMessages.deployments.emptyServer
        : tuiMessages.deployments.emptyRepository}
    </text>
  );
}
