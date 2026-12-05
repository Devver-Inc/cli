export const cliMessages = {
  prompts: {
    yes: "Yes",
    no: "No",
  },
  init: {
    description: "Detect the project and write local deployment configuration",
    configExists: "✓ Config file already exists (.devver.yaml)",
    detection: "\nProject detection:",
    project: ({
      root,
      framework,
      category,
    }: {
      readonly root: string;
      readonly framework: string | null;
      readonly category: string;
    }) => `  ${root}: ${framework ?? "unknown"} (${category})`,
    cloudUnsupported:
      "Devver can't generate cloud configuration yet. Create .devver.yaml manually. No config was written.",
    noTarget:
      "No target selected. Run 'devver attach <url>' to select a local server, then run 'devver init' again. No config was written.",
    runCommand: "Run command",
    cancelled: "Config creation cancelled. No config was written.",
    fileToCreate: ({ path }: { readonly path: string }) =>
      `\nFile to create: ${path}\n`,
    confirm: "Create .devver.yaml?",
    configWritten: ({ path }: { readonly path: string }) =>
      `\nConfig written to ${path}`,
  },
  watch: {
    description: "Redeploy when the committed .devver.yaml changes",
    onlyLocal:
      "--watch is only supported for local deployments. Select a local server with 'devver attach' first.",
    started: ({ root }: { readonly root: string }) =>
      `\n  Watching ${root} for configuration changes\n    Deploys apply committed state: commit an edited .devver.yaml to deploy it\n    Press Ctrl+C to stop`,
    configUncommitted:
      "  ⚠ .devver.yaml has uncommitted changes. Devver deploys committed state; commit the edit to apply it.",
    gitUnwatchable:
      "  ⚠ Could not watch this checkout's .git directory, so commits are only noticed when watched files change.",
    redeploying: "\n  Committed .devver.yaml changed — redeploying",
    gitFailed: ({ message }: { readonly message: string }) =>
      `\n  ✗ ${message}\n  Still watching`,
    redeployFailed: ({ message }: { readonly message: string }) =>
      `\n  ✗ Redeploy failed: ${message}\n  The previous deployment keeps serving; still watching`,
    unreadableFailure: "the deployment failed without a readable error message",
  },
} as const;
