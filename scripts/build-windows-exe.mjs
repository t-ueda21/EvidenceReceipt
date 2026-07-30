#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { inject } from "postject";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const buildDirectory = path.join(repositoryRoot, ".build", "windows-exe");
const artifactDirectory = path.join(repositoryRoot, "artifacts");
const bundlePath = path.join(buildDirectory, "evidence-receipt-mcp.cjs");
const seaConfigPath = path.join(buildDirectory, "sea-config.json");
const blobPath = path.join(buildDirectory, "evidence-receipt-mcp.blob");
const executablePath = path.join(
  artifactDirectory,
  "evidence-receipt-mcp-windows-x64.exe"
);
const defaultStylesheetPath = path.join(
  repositoryRoot,
  "node_modules",
  "jsdom",
  "lib",
  "jsdom",
  "browser",
  "default-stylesheet.css"
);
const claudeSkillPath = path.join(
  repositoryRoot,
  "integrations",
  "claude",
  "evidence-search",
  "SKILL.md"
);
const codexSkillPath = path.join(
  repositoryRoot,
  "integrations",
  "codex",
  "evidence-search",
  "SKILL.md"
);
const codexAgentPath = path.join(
  repositoryRoot,
  "integrations",
  "codex",
  "evidence-search",
  "agents",
  "openai.yaml"
);

function assertInsideRepository(targetPath) {
  const relative = path.relative(repositoryRoot, targetPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write outside the repository: ${targetPath}`);
  }
}

async function setWindowsGuiSubsystem(targetPath) {
  const handle = await fs.open(targetPath, "r+");
  try {
    const dosHeader = Buffer.alloc(64);
    await handle.read(dosHeader, 0, dosHeader.length, 0);
    if (dosHeader.toString("ascii", 0, 2) !== "MZ") {
      throw new Error("The standalone executable has no DOS header.");
    }

    const peOffset = dosHeader.readUInt32LE(0x3c);
    const peHeader = Buffer.alloc(96);
    await handle.read(peHeader, 0, peHeader.length, peOffset);
    if (peHeader.toString("ascii", 0, 4) !== "PE\u0000\u0000") {
      throw new Error("The standalone executable has no PE header.");
    }

    const optionalHeaderOffset = peOffset + 4 + 20;
    const subsystemOffset = optionalHeaderOffset + 0x44;
    const subsystem = Buffer.alloc(2);
    await handle.read(subsystem, 0, subsystem.length, subsystemOffset);
    const current = subsystem.readUInt16LE(0);
    if (current !== 2 && current !== 3) {
      throw new Error(`Unexpected Windows subsystem value: ${current}`);
    }
    subsystem.writeUInt16LE(2, 0);
    await handle.write(subsystem, 0, subsystem.length, subsystemOffset);
  } finally {
    await handle.close();
  }
}

for (const targetPath of [buildDirectory, artifactDirectory, executablePath]) {
  assertInsideRepository(targetPath);
}
if (process.platform !== "win32" || process.arch !== "x64") {
  throw new Error("The Windows executable must be built on Windows x64.");
}

await fs.rm(buildDirectory, { recursive: true, force: true });
await fs.mkdir(buildDirectory, { recursive: true });
await fs.mkdir(artifactDirectory, { recursive: true });

const [defaultStylesheet, claudeSkill, codexSkill, codexAgent] =
  await Promise.all([
    fs.readFile(defaultStylesheetPath, "utf8"),
    fs.readFile(claudeSkillPath, "utf8"),
    fs.readFile(codexSkillPath, "utf8"),
    fs.readFile(codexAgentPath, "utf8")
  ]);
await build({
  entryPoints: [path.join(repositoryRoot, "src", "standalone.ts")],
  outfile: bundlePath,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: false,
  minify: true,
  define: {
    "import.meta.url": JSON.stringify(
      "file:///evidence-receipt-standalone-imported.mjs"
    ),
    __EMBEDDED_CLAUDE_SKILL__: JSON.stringify(claudeSkill),
    __EMBEDDED_CODEX_SKILL__: JSON.stringify(codexSkill),
    __EMBEDDED_CODEX_AGENT__: JSON.stringify(codexAgent)
  },
  plugins: [
    {
      name: "inline-jsdom-default-stylesheet",
      setup(buildContext) {
        buildContext.onLoad(
          { filter: /jsdom[\\/]lib[\\/]jsdom[\\/]living[\\/]css[\\/]helpers[\\/]computed-style\.js$/ },
          async ({ path: sourcePath }) => {
            const source = await fs.readFile(sourcePath, "utf8");
            const contents = source.replace(
              /const defaultStyleSheet = fs\.readFileSync\([\s\S]*?\n\);/u,
              `const defaultStyleSheet = ${JSON.stringify(defaultStylesheet)};`
            );
            if (contents === source) {
              throw new Error("Could not inline jsdom's default stylesheet.");
            }
            return { contents, loader: "js" };
          }
        );
      }
    },
    {
      name: "bundle-css-tree-data",
      setup(buildContext) {
        buildContext.onLoad(
          { filter: /css-tree[\\/]lib[\\/](?:version|data|data-patch)\.js$/ },
          async ({ path: sourcePath }) => {
            const source = await fs.readFile(sourcePath, "utf8");
            const contents = source
              .replace("import { createRequire } from 'module';", "")
              .replace("const require = createRequire(import.meta.url);", "");
            return { contents, loader: "js" };
          }
        );
      }
    },
    {
      name: "disable-unused-jsdom-sync-xhr-worker",
      setup(buildContext) {
        buildContext.onLoad(
          { filter: /jsdom[\\/]lib[\\/]jsdom[\\/]living[\\/]xhr[\\/]XMLHttpRequest-impl\.js$/ },
          async ({ path: sourcePath }) => {
            const source = await fs.readFile(sourcePath, "utf8");
            const contents = source.replace(
              'const syncWorkerFile = require.resolve("./xhr-sync-worker.js");',
              'const syncWorkerFile = "";'
            );
            return { contents, loader: "js" };
          }
        );
      }
    }
  ],
  external: [
    // Optional runtime features. The standalone build always retains static HTTP fetching.
    "canvas",
    "playwright-core"
  ]
});

await fs.writeFile(
  seaConfigPath,
  `${JSON.stringify(
    {
      main: bundlePath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false
    },
    null,
    2
  )}\n`,
  "utf8"
);

const { spawnSync } = await import("node:child_process");
const seaResult = spawnSync(
  process.execPath,
  ["--experimental-sea-config", seaConfigPath],
  {
    cwd: repositoryRoot,
    encoding: "utf8"
  }
);
if (seaResult.status !== 0) {
  throw new Error(
    `Node SEA blob generation failed:\n${seaResult.stderr || seaResult.stdout}`
  );
}

await fs.copyFile(process.execPath, executablePath);
await inject(executablePath, "NODE_SEA_BLOB", await fs.readFile(blobPath), {
  sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"
});
await setWindowsGuiSubsystem(executablePath);

const stats = await fs.stat(executablePath);
process.stdout.write(
  `Built ${executablePath} (${(stats.size / 1024 / 1024).toFixed(1)} MiB)\n`
);
