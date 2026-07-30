import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

import { loadConfig } from "./config.js";
import { startStdioServer } from "./mcp-server.js";
import { startSetupServer, type EmbeddedSkills } from "./setup.js";
import { determineStandaloneMode } from "./standalone-mode.js";
import { APP_VERSION } from "./version.js";

declare const __EMBEDDED_CLAUDE_SKILL__: string;
declare const __EMBEDDED_CODEX_SKILL__: string;
declare const __EMBEDDED_CODEX_AGENT__: string;

function launchedFromExplorer(): boolean {
  if (os.platform() !== "win32") {
    return false;
  }
  const result = spawnSync(
    "tasklist.exe",
    ["/fi", `PID eq ${process.ppid}`, "/fo", "csv", "/nh"],
    { encoding: "utf8", windowsHide: true }
  );
  return result.status === 0 && /"explorer\.exe"/iu.test(result.stdout);
}

function embeddedSkills(): EmbeddedSkills {
  if (
    typeof __EMBEDDED_CLAUDE_SKILL__ !== "string" ||
    typeof __EMBEDDED_CODEX_SKILL__ !== "string" ||
    typeof __EMBEDDED_CODEX_AGENT__ !== "string"
  ) {
    throw new Error("This build does not contain embedded setup assets.");
  }
  return {
    claudeSkill: __EMBEDDED_CLAUDE_SKILL__,
    codexSkill: __EMBEDDED_CODEX_SKILL__,
    codexAgent: __EMBEDDED_CODEX_AGENT__
  };
}

async function main(): Promise<void> {
  const argumentsList = process.argv.slice(2);
  if (argumentsList.includes("--help") || argumentsList.includes("-h")) {
    process.stdout.write(`EvidenceReceipt ${APP_VERSION}

Double-click the executable or run with --setup to open setup.
Use --mcp to run the stdio MCP server.
`);
    return;
  }

  const mode = determineStandaloneMode({
    arguments: argumentsList,
    platform: os.platform(),
    stdinIsTerminal: Boolean(process.stdin.isTTY),
    stdoutIsTerminal: Boolean(process.stdout.isTTY),
    launchedFromExplorer: launchedFromExplorer()
  });
  if (mode === "mcp") {
    await startStdioServer();
    return;
  }

  const config = loadConfig();
  const localAppData =
    process.env.LOCALAPPDATA ??
    path.join(os.homedir(), "AppData", "Local");
  const setup = await startSetupServer({
    executablePath: process.execPath,
    localAppData,
    userHome: os.homedir(),
    dataDir: config.dataDir,
    skills: embeddedSkills(),
    version: APP_VERSION,
    openBrowser: !argumentsList.includes("--no-open")
  });
  process.stdout.write(`Setup URL: ${setup.url}\n`);
  await setup.closed;
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
