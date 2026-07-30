import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  installStandalone,
  renderSetupPage,
  uninstallStandalone,
  windowsOpenCommand,
  type CommandRunner
} from "../src/setup.js";
import { APP_VERSION } from "../src/version.js";

describe("standalone setup", () => {
  const temporaryDirectories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      temporaryDirectories.splice(0).map((directory) =>
        fs.rm(directory, { recursive: true, force: true })
      )
    );
  });

  it("renders one-click controls and the current version", () => {
    const html = renderSetupPage("safe-token", APP_VERSION);

    expect(html).toContain("Codexへセットアップ");
    expect(html).toContain("Claude Codeへセットアップ");
    expect(html).toContain("両方へセットアップ");
    expect(html).toContain("選んだ登録を解除");
    expect(html).toContain(`v${APP_VERSION}`);
  });

  it("opens the loopback setup URL through the Windows URL handler", () => {
    const setupUrl =
      "http://127.0.0.1:49152/?token=" + "a".repeat(48);

    expect(windowsOpenCommand(setupUrl)).toEqual({
      command: process.env.ComSpec ?? "cmd.exe",
      argumentsList: ["/d", "/s", "/c", "start", "", setupUrl]
    });
    expect(windowsOpenCommand("C:\\reports\\index.html")).toEqual({
      command: "explorer.exe",
      argumentsList: ["C:\\reports\\index.html"]
    });
  });

  it("copies the executable, installs embedded skills, and registers MCP mode", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "evidence-setup-test-"));
    temporaryDirectories.push(root);
    const executablePath = path.join(root, "downloaded.exe");
    const localAppData = path.join(root, "local");
    const userHome = path.join(root, "home");
    await fs.writeFile(executablePath, "standalone-binary");
    const calls: Array<{ command: string; argumentsList: string[] }> = [];
    const runCommand: CommandRunner = async (command, argumentsList) => {
      calls.push({ command, argumentsList });
      return {
        exitCode:
          argumentsList[0] === "mcp" && argumentsList[1] === "get" ? 1 : 0,
        stdout: "",
        stderr: ""
      };
    };

    const result = await installStandalone("all", {
      executablePath,
      localAppData,
      userHome,
      version: APP_VERSION,
      skills: {
        claudeSkill: "claude skill",
        codexSkill: "codex skill",
        codexAgent: "interface: {}"
      },
      runCommand
    });

    await expect(fs.readFile(result.installedExecutable, "utf8")).resolves.toBe(
      "standalone-binary"
    );
    expect(result.installedExecutable).toContain(
      path.join("EvidenceReceipt", "versions", APP_VERSION)
    );
    await expect(
      fs.readFile(
        path.join(userHome, ".agents", "skills", "evidence-search", "SKILL.md"),
        "utf8"
      )
    ).resolves.toBe("codex skill\n");
    await expect(
      fs.readFile(
        path.join(userHome, ".claude", "skills", "evidence-search", "SKILL.md"),
        "utf8"
      )
    ).resolves.toBe("claude skill\n");
    expect(result.results.every(({ ok }) => ok)).toBe(true);
    const addCalls = calls.filter(
      ({ argumentsList }) =>
        argumentsList[0] === "mcp" && argumentsList[1] === "add"
    );
    expect(addCalls).toHaveLength(2);
    expect(
      addCalls.every(({ argumentsList }) => argumentsList.at(-1) === "--mcp")
    ).toBe(true);
    expect(
      addCalls.every(({ argumentsList }) =>
        argumentsList.includes(result.installedExecutable)
      )
    ).toBe(true);
  });

  it("removes the selected MCP registration and embedded skill", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "evidence-remove-test-"));
    temporaryDirectories.push(root);
    const userHome = path.join(root, "home");
    const skillDirectory = path.join(
      userHome,
      ".agents",
      "skills",
      "evidence-search"
    );
    await fs.mkdir(skillDirectory, { recursive: true });
    await fs.writeFile(path.join(skillDirectory, "SKILL.md"), "installed");
    const calls: string[][] = [];
    const runCommand: CommandRunner = async (_command, argumentsList) => {
      calls.push(argumentsList);
      return { exitCode: 0, stdout: "", stderr: "" };
    };

    const result = await uninstallStandalone("codex", {
      userHome,
      runCommand
    });

    expect(result.results[0]?.ok).toBe(true);
    await expect(fs.access(skillDirectory)).rejects.toThrow();
    expect(calls).toContainEqual(["mcp", "remove", "evidence-receipt"]);
  });
});
