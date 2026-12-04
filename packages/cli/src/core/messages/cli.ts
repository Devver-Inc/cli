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
} as const;
