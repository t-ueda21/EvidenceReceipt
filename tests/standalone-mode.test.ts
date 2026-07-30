import fs from "node:fs";

import { describe, expect, it } from "vitest";

import { determineStandaloneMode } from "../src/standalone-mode.js";
import { APP_VERSION } from "../src/version.js";

describe("determineStandaloneMode", () => {
  it("opens setup for an interactive Windows double-click", () => {
    expect(
      determineStandaloneMode({
        arguments: [],
        platform: "win32",
        stdinIsTerminal: false,
        stdoutIsTerminal: false,
        launchedFromExplorer: true
      })
    ).toBe("setup");
  });

  it("keeps no-argument piped launches backward compatible with MCP", () => {
    expect(
      determineStandaloneMode({
        arguments: [],
        platform: "win32",
        stdinIsTerminal: false,
        stdoutIsTerminal: false,
        launchedFromExplorer: false
      })
    ).toBe("mcp");
  });

  it("honors explicit setup and MCP modes", () => {
    expect(
      determineStandaloneMode({
        arguments: ["--setup"],
        platform: "win32",
        stdinIsTerminal: false,
        stdoutIsTerminal: false,
        launchedFromExplorer: false
      })
    ).toBe("setup");
    expect(
      determineStandaloneMode({
        arguments: ["--mcp"],
        platform: "win32",
        stdinIsTerminal: true,
        stdoutIsTerminal: true,
        launchedFromExplorer: true
      })
    ).toBe("mcp");
  });

  it("keeps the server version aligned with package metadata", () => {
    const packageJson = JSON.parse(
      fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
    ) as { version: string };

    expect(APP_VERSION).toBe(packageJson.version);
  });
});
