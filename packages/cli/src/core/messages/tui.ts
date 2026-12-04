export const tuiMessages = {
  deployments: {
    loading: "Loading deployments…",
    failed:
      "Could not load deployments from this server. Run devver server status.",
    unsupported:
      "Deployment listing is unavailable on this server. Use a server created with a current build.",
    emptyServer:
      "No deployments on this server. Run devver deploy from a Git checkout.",
    emptyRepository:
      "No deployments for this repository. Run devver deploy here.",
  },
} as const;
