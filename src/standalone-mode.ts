export interface StandaloneModeInput {
  arguments: string[];
  platform: NodeJS.Platform;
  stdinIsTerminal: boolean;
  stdoutIsTerminal: boolean;
  launchedFromExplorer: boolean;
}

export type StandaloneMode = "mcp" | "setup";

export function determineStandaloneMode(input: StandaloneModeInput): StandaloneMode {
  const explicitSetup =
    input.arguments.includes("--setup") || input.arguments.includes("setup");
  const explicitMcp =
    input.arguments.includes("--mcp") || input.arguments.includes("mcp");

  if (explicitSetup && explicitMcp) {
    throw new Error("Choose either --setup or --mcp, not both.");
  }
  if (explicitSetup) {
    return "setup";
  }
  if (explicitMcp || input.platform !== "win32") {
    return "mcp";
  }

  return input.stdinIsTerminal ||
    input.stdoutIsTerminal ||
    input.launchedFromExplorer
    ? "setup"
    : "mcp";
}
