export const cliMessages = {
  git: {
    noRepository: "✗ No git repository found in current directory",
    initialize: "Would you like to initialize a git repository?",
    initialized: "  ✓ Git repository initialized",
    noCommits: "✗ No commits found in this repository",
    initialCommit: "Would you like to create an initial commit?",
    committed: "  ✓ Initial commit created",
    branch: ({ branch }: { readonly branch: string }) =>
      `  Current branch: ${branch}`,
    remoteExists: ({ branch }: { readonly branch: string }) =>
      `  ✓ Branch '${branch}' exists on remote`,
    remoteMissing: ({ branch }: { readonly branch: string }) =>
      `  Branch '${branch}' does not exist on remote yet`,
    createRemote: ({ branch }: { readonly branch: string }) =>
      `Would you like to create branch '${branch}' on the remote?`,
    remotePlanned: ({ branch }: { readonly branch: string }) =>
      `  ✓ Branch '${branch}' will be created with the deployment`,
    behind: ({ behind }: { readonly behind: number }) =>
      `  ⚠ Your branch is ${behind} commit(s) behind the remote`,
    noConflicts: ({ branch }: { readonly branch: string }) =>
      `  ✓ No conflicts with remote ${branch}`,
  },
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
} as const;
