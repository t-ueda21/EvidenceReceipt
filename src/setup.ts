import { spawn, spawnSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import http, {
  type IncomingMessage,
  type Server,
  type ServerResponse
} from "node:http";
import os from "node:os";
import path from "node:path";

export type SetupHost = "claude" | "codex";
export type SetupTarget = SetupHost | "all";

export interface EmbeddedSkills {
  claudeSkill: string;
  codexSkill: string;
  codexAgent: string;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (
  command: string,
  argumentsList: string[]
) => Promise<CommandResult>;

export interface SetupInstallOptions {
  executablePath: string;
  localAppData: string;
  userHome: string;
  version: string;
  skills: EmbeddedSkills;
  runCommand?: CommandRunner;
}

export interface HostInstallResult {
  host: SetupHost;
  label: string;
  ok: boolean;
  message: string;
}

export interface SetupInstallResult {
  installedExecutable: string;
  results: HostInstallResult[];
}

export interface SetupUninstallResult {
  results: HostInstallResult[];
}

export interface SetupServerOptions extends SetupInstallOptions {
  dataDir: string;
  version: string;
  openBrowser?: boolean;
  openExternal?: (target: string) => Promise<void>;
  port?: number;
}

export interface RunningSetupServer {
  url: string;
  closed: Promise<void>;
  close: () => Promise<void>;
}

export interface WindowsOpenCommand {
  command: string;
  argumentsList: string[];
}

const ASSET_NAME = "evidence-receipt-mcp-windows-x64.exe";
const MAX_REQUEST_BYTES = 16 * 1024;
const SETUP_URL_PATTERN =
  /^http:\/\/127\.0\.0\.1:\d+\/\?token=[a-f0-9]{48}$/u;
const HOST_LABELS: Record<SetupHost, string> = {
  codex: "Codex",
  claude: "Claude Code"
};

function withinDirectory(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

function normalizedFile(value: string): string {
  const resolved = path.resolve(value);
  return os.platform() === "win32" ? resolved.toLowerCase() : resolved;
}

async function copyStandaloneExecutable(
  sourcePath: string,
  localAppData: string,
  version: string
): Promise<string> {
  if (!/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/u.test(version)) {
    throw new Error("実行ファイルのバージョンが不正です。");
  }
  const installDirectory = path.join(
    localAppData,
    "EvidenceReceipt",
    "versions",
    version
  );
  const destination = path.join(installDirectory, ASSET_NAME);
  if (!withinDirectory(localAppData, destination)) {
    throw new Error("インストール先がLocalAppDataの外側になっています。");
  }

  await fs.mkdir(installDirectory, { recursive: true });
  if (normalizedFile(sourcePath) !== normalizedFile(destination)) {
    await fs.copyFile(sourcePath, destination);
  }
  return destination;
}

function ensureTrailingNewline(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function skillDestination(host: SetupHost, userHome: string): string {
  return host === "codex"
    ? path.join(userHome, ".agents", "skills", "evidence-search")
    : path.join(userHome, ".claude", "skills", "evidence-search");
}

async function writeEmbeddedSkill(
  host: SetupHost,
  userHome: string,
  skills: EmbeddedSkills
): Promise<string> {
  const destination = skillDestination(host, userHome);
  if (!withinDirectory(userHome, destination)) {
    throw new Error("Skillの配置先がユーザーフォルダの外側になっています。");
  }

  await fs.mkdir(destination, { recursive: true });
  await fs.writeFile(
    path.join(destination, "SKILL.md"),
    ensureTrailingNewline(
      host === "codex" ? skills.codexSkill : skills.claudeSkill
    ),
    "utf8"
  );
  if (host === "codex") {
    const agentDirectory = path.join(destination, "agents");
    await fs.mkdir(agentDirectory, { recursive: true });
    await fs.writeFile(
      path.join(agentDirectory, "openai.yaml"),
      ensureTrailingNewline(skills.codexAgent),
      "utf8"
    );
  }
  return destination;
}

async function removeEmbeddedSkill(
  host: SetupHost,
  userHome: string
): Promise<void> {
  const destination = skillDestination(host, userHome);
  if (!withinDirectory(userHome, destination)) {
    throw new Error("Skillの削除先がユーザーフォルダの外側になっています。");
  }
  await fs.rm(destination, { recursive: true, force: true });
}

function usefulError(result: CommandResult): string {
  const value = (result.stderr || result.stdout).trim();
  return value ? value.slice(0, 600) : `終了コード ${result.exitCode}`;
}

export const runSetupCommand: CommandRunner = (
  command,
  argumentsList
): Promise<CommandResult> =>
  new Promise((resolve) => {
    let executable = command;
    let spawnArguments = argumentsList;
    if (os.platform() === "win32") {
      const where = spawnSync("where.exe", [command], {
        encoding: "utf8",
        windowsHide: true
      });
      const candidates =
        where.status === 0
          ? where.stdout
              .split(/\r?\n/u)
              .map((item) => item.trim())
              .filter(Boolean)
          : [];
      const resolved =
        candidates.find((item) => /\.(?:cmd|exe|com)$/iu.test(item)) ??
        candidates[0];
      if (resolved?.toLowerCase().endsWith(".cmd")) {
        executable = process.env.ComSpec ?? "cmd.exe";
        spawnArguments = ["/d", "/s", "/c", resolved, ...argumentsList];
      } else if (resolved) {
        executable = resolved;
      }
    }

    const child = spawn(executable, spawnArguments, {
      windowsHide: true,
      shell: false,
      env: process.env
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: CommandResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    const timeout = setTimeout(() => {
      child.kill();
      finish({
        exitCode: 1,
        stdout,
        stderr: `${stderr}\nコマンドが30秒以内に完了しませんでした。`.trim()
      });
    }, 30_000);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 100_000) {
        stdout += chunk.toString("utf8");
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 100_000) {
        stderr += chunk.toString("utf8");
      }
    });
    child.once("error", (error) => {
      finish({ exitCode: 1, stdout, stderr: error.message });
    });
    child.once("close", (code) => {
      finish({ exitCode: code ?? 1, stdout, stderr });
    });
  });

async function registerMcpServer(
  host: SetupHost,
  executablePath: string,
  runCommand: CommandRunner
): Promise<void> {
  const command = host === "codex" ? "codex" : "claude";
  const version = await runCommand(command, ["--version"]);
  if (version.exitCode !== 0) {
    throw new Error(
      `${HOST_LABELS[host]} CLIが見つかりません。先に${HOST_LABELS[host]}をインストールしてください。`
    );
  }

  const existing = await runCommand(command, [
    "mcp",
    "get",
    "evidence-receipt"
  ]);
  if (existing.exitCode === 0) {
    const removeArguments =
      host === "codex"
        ? ["mcp", "remove", "evidence-receipt"]
        : ["mcp", "remove", "--scope", "user", "evidence-receipt"];
    const removed = await runCommand(command, removeArguments);
    if (removed.exitCode !== 0) {
      throw new Error(
        `既存のMCP登録を更新できませんでした: ${usefulError(removed)}`
      );
    }
  }

  const addArguments =
    host === "codex"
      ? ["mcp", "add", "evidence-receipt", "--", executablePath, "--mcp"]
      : [
          "mcp",
          "add",
          "--transport",
          "stdio",
          "--scope",
          "user",
          "evidence-receipt",
          "--",
          executablePath,
          "--mcp"
        ];
  const added = await runCommand(command, addArguments);
  if (added.exitCode !== 0) {
    throw new Error(`MCPへ登録できませんでした: ${usefulError(added)}`);
  }
}

async function unregisterMcpServer(
  host: SetupHost,
  runCommand: CommandRunner
): Promise<void> {
  const command = host === "codex" ? "codex" : "claude";
  const version = await runCommand(command, ["--version"]);
  if (version.exitCode !== 0) {
    throw new Error(
      `${HOST_LABELS[host]} CLIが見つからないため、MCP登録を確認できませんでした。`
    );
  }
  const existing = await runCommand(command, [
    "mcp",
    "get",
    "evidence-receipt"
  ]);
  if (existing.exitCode !== 0) {
    return;
  }
  const removeArguments =
    host === "codex"
      ? ["mcp", "remove", "evidence-receipt"]
      : ["mcp", "remove", "--scope", "user", "evidence-receipt"];
  const removed = await runCommand(command, removeArguments);
  if (removed.exitCode !== 0) {
    throw new Error(`MCP登録を解除できませんでした: ${usefulError(removed)}`);
  }
}

export async function installStandalone(
  target: SetupTarget,
  options: SetupInstallOptions
): Promise<SetupInstallResult> {
  const installedExecutable = await copyStandaloneExecutable(
    options.executablePath,
    options.localAppData,
    options.version
  );
  const runCommand = options.runCommand ?? runSetupCommand;
  const hosts: SetupHost[] =
    target === "all" ? ["codex", "claude"] : [target];
  const results: HostInstallResult[] = [];

  for (const host of hosts) {
    try {
      const skillPath = await writeEmbeddedSkill(
        host,
        options.userHome,
        options.skills
      );
      await registerMcpServer(host, installedExecutable, runCommand);
      results.push({
        host,
        label: HOST_LABELS[host],
        ok: true,
        message: `登録完了（Skill: ${skillPath}）`
      });
    } catch (error) {
      results.push({
        host,
        label: HOST_LABELS[host],
        ok: false,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return { installedExecutable, results };
}

export async function uninstallStandalone(
  target: SetupTarget,
  options: Pick<SetupInstallOptions, "userHome" | "runCommand">
): Promise<SetupUninstallResult> {
  const runCommand = options.runCommand ?? runSetupCommand;
  const hosts: SetupHost[] =
    target === "all" ? ["codex", "claude"] : [target];
  const results: HostInstallResult[] = [];

  for (const host of hosts) {
    try {
      await unregisterMcpServer(host, runCommand);
      await removeEmbeddedSkill(host, options.userHome);
      results.push({
        host,
        label: HOST_LABELS[host],
        ok: true,
        message: "MCP登録とSkillを解除しました。"
      });
    } catch (error) {
      results.push({
        host,
        label: HOST_LABELS[host],
        ok: false,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return { results };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderSetupPage(token: string, version: string): string {
  const safeToken = JSON.stringify(token).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>EvidenceReceipt セットアップ</title>
  <style>
    :root {
      color-scheme: light;
      font-family: Inter, "Yu Gothic UI", system-ui, sans-serif;
      --page: #f1f3f9; --surface: #fff; --ink: #172033; --muted: #667085;
      --line: #dce2ee; --accent: #5d5fef; --accent-dark: #4547d9;
      --soft: #eeefff; --good: #147d68; --bad: #a13a33;
    }
    * { box-sizing: border-box; }
    body {
      background:
        radial-gradient(circle at 80% 0,rgba(139,92,246,.14),transparent 32%),
        var(--page);
      color: var(--ink); margin: 0; min-height: 100vh;
    }
    main { margin: 0 auto; max-width: 920px; padding: 48px 20px 80px; }
    header { align-items: center; display: flex; gap: 14px; margin-bottom: 30px; }
    .logo {
      align-items: center; background: linear-gradient(135deg,var(--accent),#8b5cf6);
      border-radius: 15px; color: #fff; display: flex; font-size: 1.35rem;
      font-weight: 900; height: 54px; justify-content: center; width: 54px;
    }
    h1 { font-size: clamp(1.65rem,4vw,2.4rem); letter-spacing: -.04em; margin: 0; }
    .version { color: var(--muted); font-size: .78rem; margin-top: 4px; }
    .intro {
      background: var(--surface); border: 1px solid var(--line); border-radius: 20px;
      box-shadow: 0 18px 50px rgba(40,48,79,.08); padding: clamp(22px,4vw,34px);
    }
    .intro h2 { font-size: 1.25rem; margin: 0 0 8px; }
    .intro p { color: var(--muted); line-height: 1.75; margin: 0; }
    .steps {
      display: grid; gap: 10px; grid-template-columns: repeat(3,1fr);
      margin: 22px 0 0; padding: 0;
    }
    .steps li {
      background: var(--page); border-radius: 12px; font-size: .8rem;
      line-height: 1.5; list-style: none; padding: 12px;
    }
    .steps strong { color: var(--accent-dark); display: block; margin-bottom: 3px; }
    .choices { display: grid; gap: 14px; grid-template-columns: repeat(3,1fr); margin-top: 22px; }
    button {
      background: var(--surface); border: 1px solid var(--line); border-radius: 15px;
      color: var(--ink); cursor: pointer; font: inherit; min-height: 96px; padding: 17px;
      text-align: left; transition: .15s ease;
    }
    button:hover { border-color: var(--accent); box-shadow: 0 0 0 4px var(--soft); transform: translateY(-1px); }
    button strong { display: block; font-size: 1rem; margin-bottom: 5px; }
    button span { color: var(--muted); font-size: .74rem; line-height: 1.5; }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    button.primary span { color: #eeeeff; }
    button:disabled { cursor: wait; opacity: .55; transform: none; }
    .status {
      background: var(--surface); border: 1px solid var(--line); border-radius: 15px;
      display: none; line-height: 1.65; margin-top: 18px; padding: 16px;
      white-space: pre-wrap;
    }
    .status.visible { display: block; }
    .status.good { border-color: color-mix(in srgb,var(--good) 45%,var(--line)); color: var(--good); }
    .status.bad { border-color: color-mix(in srgb,var(--bad) 45%,var(--line)); color: var(--bad); }
    .utilities {
      align-items: center; display: flex; flex-wrap: wrap; gap: 10px;
      justify-content: space-between; margin-top: 20px;
    }
    .utilities button { min-height: 42px; padding: 9px 13px; text-align: center; }
    select {
      background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
      color: var(--ink); font: inherit; min-height: 42px; padding: 8px 10px;
    }
    .note { color: var(--muted); font-size: .72rem; line-height: 1.6; }
    @media (max-width: 700px) {
      main { padding-top: 26px; }
      .choices, .steps { grid-template-columns: 1fr; }
      button { min-height: 76px; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div class="logo" aria-hidden="true">E</div>
      <div>
        <h1>EvidenceReceipt</h1>
        <div class="version">ワンクリックセットアップ v${escapeHtml(version)}</div>
      </div>
    </header>
    <section class="intro">
      <h2>使うAIを選ぶだけで準備完了です</h2>
      <p>この画面が、実行ファイルの配置・MCP登録・手動実行専用Skillの導入をまとめて行います。</p>
      <ol class="steps">
        <li><strong>1. 選択</strong>Codex、Claude Code、または両方を選ぶ</li>
        <li><strong>2. 自動設定</strong>必要なファイルと接続を安全に登録</li>
        <li><strong>3. 再起動</strong>AIを開き直して evidence-search を使う</li>
      </ol>
      <div class="choices">
        <button type="button" data-target="codex">
          <strong>Codexへセットアップ</strong>
          <span>$evidence-search で呼び出せるようにします</span>
        </button>
        <button type="button" data-target="claude">
          <strong>Claude Codeへセットアップ</strong>
          <span>/evidence-search で呼び出せるようにします</span>
        </button>
        <button class="primary" type="button" data-target="all">
          <strong>両方へセットアップ</strong>
          <span>CodexとClaude Codeをまとめて更新します</span>
        </button>
      </div>
      <div class="status" role="status" aria-live="polite"></div>
      <div class="utilities">
        <div>
          <button type="button" data-open-reports>保存したレポートを開く</button>
          <button type="button" data-finish>セットアップを終了</button>
        </div>
        <div class="note">既存のEvidenceReceipt登録とSkillは、選択した最新版へ更新されます。</div>
      </div>
      <div class="utilities">
        <div>
          <select data-uninstall-target aria-label="解除するAI">
            <option value="codex">Codex</option>
            <option value="claude">Claude Code</option>
            <option value="all">両方</option>
          </select>
          <button type="button" data-uninstall>選んだ登録を解除</button>
        </div>
        <div class="note">解除するとMCP登録とevidence-search Skillを削除します。保存済みレポートは残ります。</div>
      </div>
    </section>
  </main>
  <script>
    const token = ${safeToken};
    const status = document.querySelector(".status");
    const buttons = [...document.querySelectorAll("button")];
    const show = (message, good) => {
      status.textContent = message;
      status.className = "status visible " + (good ? "good" : "bad");
    };
    const request = async (path, body = {}) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, ...body })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "処理に失敗しました。");
      return result;
    };
    document.querySelectorAll("[data-target]").forEach((button) => {
      button.addEventListener("click", async () => {
        if (!confirm("選択したAIの既存EvidenceReceipt設定を最新版へ更新します。続けますか？")) return;
        buttons.forEach((item) => item.disabled = true);
        show("セットアップしています…", true);
        try {
          const result = await request("/install", { target: button.dataset.target });
          const lines = result.results.map((item) =>
            (item.ok ? "✓ " : "× ") + item.label + ": " + item.message
          );
          const succeeded = result.results.every((item) => item.ok);
          show(lines.join("\\n") + (succeeded
            ? "\\n\\n完了！選択したAIを再起動してください。このタブは閉じて大丈夫です。"
            : "\\n\\n失敗した項目を確認して、もう一度お試しください。"), succeeded);
        } catch (error) {
          show(error.message, false);
        } finally {
          buttons.forEach((item) => item.disabled = false);
        }
      });
    });
    document.querySelector("[data-open-reports]").addEventListener("click", async () => {
      try {
        const result = await request("/open-reports");
        show(result.message, true);
      } catch (error) {
        show(error.message, false);
      }
    });
    document.querySelector("[data-uninstall]").addEventListener("click", async () => {
      const target = document.querySelector("[data-uninstall-target]").value;
      if (!confirm("選択したAIからEvidenceReceiptのMCP登録とSkillを削除します。続けますか？")) return;
      buttons.forEach((item) => item.disabled = true);
      show("登録を解除しています…", true);
      try {
        const result = await request("/uninstall", { target });
        const lines = result.results.map((item) =>
          (item.ok ? "✓ " : "× ") + item.label + ": " + item.message
        );
        const succeeded = result.results.every((item) => item.ok);
        show(lines.join("\\n") + (succeeded
          ? "\\n\\n解除しました。選択したAIを再起動してください。"
          : "\\n\\n失敗した項目を確認してください。"), succeeded);
      } catch (error) {
        show(error.message, false);
      } finally {
        buttons.forEach((item) => item.disabled = false);
      }
    });
    document.querySelector("[data-finish]").addEventListener("click", async () => {
      try {
        await request("/shutdown");
        show("セットアップを終了しました。このタブを閉じて大丈夫です。", true);
      } catch (error) {
        show(error.message, false);
      }
    });
  </script>
</body>
</html>`;
}

function writeJson(
  response: ServerResponse,
  statusCode: number,
  value: unknown
): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(`${JSON.stringify(value)}\n`);
}

function validToken(value: unknown, expected: string): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const left = Buffer.from(value);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const declaredLength = Number.parseInt(request.headers["content-length"] ?? "0", 10);
  if (declaredLength > MAX_REQUEST_BYTES) {
    throw new Error("リクエストが大きすぎます。");
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_REQUEST_BYTES) {
      throw new Error("リクエストが大きすぎます。");
    }
    chunks.push(buffer);
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSONオブジェクトが必要です。");
  }
  return parsed as Record<string, unknown>;
}

export function windowsOpenCommand(target: string): WindowsOpenCommand {
  if (SETUP_URL_PATTERN.test(target)) {
    return {
      command: process.env.ComSpec ?? "cmd.exe",
      argumentsList: ["/d", "/s", "/c", "start", "", target]
    };
  }
  return {
    command: "explorer.exe",
    argumentsList: [target]
  };
}

export async function openWithSystem(target: string): Promise<void> {
  if (os.platform() !== "win32") {
    throw new Error("このセットアップ画面はWindows版専用です。");
  }
  const openCommand = windowsOpenCommand(target);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(openCommand.command, openCommand.argumentsList, {
      detached: true,
      stdio: "ignore",
      windowsHide: true
    });
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
    child.once("error", reject);
  });
}

export async function startSetupServer(
  options: SetupServerOptions
): Promise<RunningSetupServer> {
  const token = randomBytes(24).toString("hex");
  const openExternal = options.openExternal ?? openWithSystem;
  let closePromise: Promise<void> | undefined;
  let idleTimer: NodeJS.Timeout | undefined;

  const server: Server = http.createServer(
    async (request, response): Promise<void> => {
      response.setHeader(
        "content-security-policy",
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'"
      );
      try {
        const requestUrl = new URL(
          request.url ?? "/",
          "http://127.0.0.1"
        );
        if (request.method === "GET" && requestUrl.pathname === "/") {
          if (!validToken(requestUrl.searchParams.get("token"), token)) {
            writeJson(response, 403, { error: "無効なセットアップURLです。" });
            return;
          }
          response.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff"
          });
          response.end(renderSetupPage(token, options.version));
          return;
        }
        if (request.method === "GET" && requestUrl.pathname === "/health") {
          if (!validToken(requestUrl.searchParams.get("token"), token)) {
            writeJson(response, 403, { error: "Forbidden" });
            return;
          }
          writeJson(response, 200, { ok: true, version: options.version });
          return;
        }
        if (request.method !== "POST") {
          writeJson(response, 404, { error: "Not found" });
          return;
        }

        const body = await readJson(request);
        if (!validToken(body.token, token)) {
          writeJson(response, 403, { error: "無効なセットアップ操作です。" });
          return;
        }

        if (requestUrl.pathname === "/install") {
          const target = body.target;
          if (target !== "codex" && target !== "claude" && target !== "all") {
            writeJson(response, 400, { error: "登録先を選び直してください。" });
            return;
          }
          const result = await installStandalone(target, options);
          writeJson(response, 200, result);
          if (result.results.every(({ ok }) => ok)) {
            setTimeout(() => {
              void closeServer();
            }, 1_500);
          }
          return;
        }
        if (requestUrl.pathname === "/open-reports") {
          const historyPath = path.join(options.dataDir, "index.html");
          try {
            await fs.access(historyPath);
          } catch {
            writeJson(response, 404, {
              error: "保存済みレポートはまだありません。"
            });
            return;
          }
          await openExternal(historyPath);
          writeJson(response, 200, { message: "保存履歴を開きました。" });
          return;
        }
        if (requestUrl.pathname === "/uninstall") {
          const target = body.target;
          if (target !== "codex" && target !== "claude" && target !== "all") {
            writeJson(response, 400, { error: "解除先を選び直してください。" });
            return;
          }
          const result = await uninstallStandalone(target, options);
          writeJson(response, 200, result);
          return;
        }
        if (requestUrl.pathname === "/shutdown") {
          writeJson(response, 200, { message: "セットアップを終了します。" });
          setTimeout(() => {
            void closeServer();
          }, 100);
          return;
        }
        writeJson(response, 404, { error: "Not found" });
      } catch (error) {
        writeJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  );
  server.on("clientError", (_error, socket) => {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  const closeServer = (): Promise<void> => {
    if (closePromise) {
      return closePromise;
    }
    closePromise = new Promise<void>((resolve, reject) => {
      if (idleTimer) {
        clearTimeout(idleTimer);
      }
      const forceTimer = setTimeout(() => {
        server.closeAllConnections();
      }, 750);
      server.closeIdleConnections();
      server.close((error) => {
        clearTimeout(forceTimer);
        error ? reject(error) : resolve();
      });
    });
    return closePromise;
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    await closeServer();
    throw new Error("セットアップ画面を開始できませんでした。");
  }

  const url = `http://127.0.0.1:${address.port}/?token=${token}`;
  idleTimer = setTimeout(() => {
    void closeServer();
  }, 30 * 60 * 1000);
  const closed = new Promise<void>((resolve) => {
    server.once("close", resolve);
  });

  if (options.openBrowser !== false) {
    try {
      await openExternal(url);
    } catch (error) {
      await closeServer();
      throw error;
    }
  }
  return { url, closed, close: closeServer };
}
