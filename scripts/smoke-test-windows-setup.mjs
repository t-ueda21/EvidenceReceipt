#!/usr/bin/env node

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const packageJson = JSON.parse(
  await fs.readFile(path.join(repositoryRoot, "package.json"), "utf8")
);
const executablePath = path.join(
  repositoryRoot,
  "artifacts",
  "evidence-receipt-mcp-windows-x64.exe"
);
const child = spawn(executablePath, ["--setup", "--no-open"], {
  cwd: repositoryRoot,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"]
});
let stdout = "";
let stderr = "";

const setupUrl = await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    child.kill();
    reject(new Error(`Setup URL was not reported.\n${stderr}`));
  }, 15_000);
  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString("utf8");
    const match = stdout.match(/Setup URL: (http:\/\/127\.0\.0\.1:\d+\/\?token=[a-f0-9]+)/u);
    if (match?.[1]) {
      clearTimeout(timeout);
      resolve(match[1]);
    }
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });
  child.once("error", (error) => {
    clearTimeout(timeout);
    reject(error);
  });
  child.once("exit", (code) => {
    clearTimeout(timeout);
    reject(
      new Error(`Setup executable exited early (${code}).\n${stderr}`)
    );
  });
});

try {
  const page = await fetch(setupUrl);
  const html = await page.text();
  if (
    !page.ok ||
    !html.includes("Codexへセットアップ") ||
    !html.includes("Claude Codeへセットアップ")
  ) {
    throw new Error("The standalone setup page did not contain the expected controls.");
  }

  const url = new URL(setupUrl);
  const token = url.searchParams.get("token");
  const forbidden = await fetch(new URL("/health", url));
  if (forbidden.status !== 403) {
    throw new Error("The standalone setup server accepted a request without its token.");
  }
  const healthUrl = new URL("/health", url);
  healthUrl.searchParams.set("token", token);
  const health = await fetch(healthUrl);
  const healthResult = await health.json();
  if (!health.ok || healthResult.version !== packageJson.version) {
    throw new Error("The standalone setup health check failed.");
  }

  const shutdown = await fetch(new URL("/shutdown", url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token })
  });
  if (!shutdown.ok) {
    throw new Error("The standalone setup server did not shut down cleanly.");
  }
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error("The setup executable stayed open after shutdown."));
    }, 5_000);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      code === 0
        ? resolve()
        : reject(new Error(`Setup executable exited with ${code}.\n${stderr}`));
    });
  });
  process.stdout.write("Standalone Windows setup UI passed.\n");
} finally {
  if (child.exitCode === null) {
    child.kill();
  }
}
