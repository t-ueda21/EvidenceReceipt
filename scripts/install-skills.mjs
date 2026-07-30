#!/usr/bin/env node

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const argumentsSet = new Set(process.argv.slice(2));
const hostArgumentIndex = process.argv.indexOf("--host");
const host = hostArgumentIndex >= 0 ? process.argv[hostArgumentIndex + 1] : "all";
const force = argumentsSet.has("--force");
const installHome = process.env.EVIDENCE_RECEIPT_INSTALL_HOME || os.homedir();

if (!["all", "claude", "codex"].includes(host)) {
  throw new Error("--host must be one of: all, claude, codex");
}

const targets = [];
if (host === "all" || host === "claude") {
  targets.push({
    label: "Claude Code",
    source: path.join(repositoryRoot, "integrations", "claude", "evidence-search"),
    destination: path.join(installHome, ".claude", "skills", "evidence-search")
  });
}
if (host === "all" || host === "codex") {
  targets.push({
    label: "Codex",
    source: path.join(repositoryRoot, "integrations", "codex", "evidence-search"),
    destination: path.join(installHome, ".agents", "skills", "evidence-search")
  });
}

for (const target of targets) {
  try {
    await fs.access(target.destination);
    if (!force) {
      throw new Error(
        `${target.label} skill already exists at ${target.destination}. Re-run with --force to replace it.`
      );
    }
    await fs.rm(target.destination, { recursive: true });
  } catch (error) {
    if (error instanceof Error && !("code" in error && error.code === "ENOENT")) {
      throw error;
    }
  }

  await fs.mkdir(path.dirname(target.destination), { recursive: true });
  await fs.cp(target.source, target.destination, { recursive: true });
  process.stdout.write(`Installed ${target.label} skill: ${target.destination}\n`);
}
