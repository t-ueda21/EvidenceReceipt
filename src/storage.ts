import fs from "node:fs/promises";
import path from "node:path";

import type { AppConfig, ReceiptRecord, RunRecord, SourceRecord } from "./types.js";
import { escapeHtml } from "./utils.js";

function runDirectory(config: AppConfig, runId: string): string {
  if (!/^[a-zA-Z0-9-]+$/u.test(runId)) {
    throw new Error("Invalid run ID.");
  }
  return path.join(config.dataDir, "runs", runId);
}

async function atomicWrite(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(temporary, content, "utf8");
  await fs.rename(temporary, filePath);
}

async function rebuildHistory(config: AppConfig): Promise<string> {
  const runsDirectory = path.join(config.dataDir, "runs");
  let directories: string[] = [];
  try {
    directories = (await fs.readdir(runsDirectory, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^[a-zA-Z0-9-]+$/u.test(entry.name))
      .map(({ name }) => name);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
      throw error;
    }
  }

  const receipts = (
    await Promise.all(
      directories.map(async (directory): Promise<ReceiptRecord | undefined> => {
        try {
          const content = await fs.readFile(
            path.join(runsDirectory, directory, "receipt.json"),
            "utf8"
          );
          return JSON.parse(content) as ReceiptRecord;
        } catch {
          return undefined;
        }
      })
    )
  )
    .filter((receipt): receipt is ReceiptRecord => Boolean(receipt))
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));

  const cards =
    receipts.length > 0
      ? receipts
          .map(
            (receipt) => `<li>
              <a href="runs/${escapeHtml(receipt.runId)}/${escapeHtml(
                receipt.reportFile
              )}">${escapeHtml(receipt.title)}</a>
              <p>${escapeHtml(receipt.question)}</p>
              <time datetime="${escapeHtml(receipt.publishedAt)}">${escapeHtml(
                receipt.publishedAt
              )}</time>
            </li>`
          )
          .join("\n")
      : "<li>保存済みのレポートはありません。</li>";
  const historyPath = path.join(config.dataDir, "index.html");
  await atomicWrite(
    historyPath,
    `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>EvidenceReceipt 履歴</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { max-width: 920px; margin: 0 auto; padding: 32px 20px 80px; line-height: 1.65; }
    ul { list-style: none; padding: 0; }
    li { border: 1px solid #8885; border-radius: 14px; margin: 14px 0; padding: 18px; }
    a { font-size: 1.1rem; font-weight: 750; }
    p { margin: 8px 0; }
    time { color: #777; font-size: .85rem; }
  </style>
</head>
<body>
  <h1>EvidenceReceipt 履歴</h1>
  <p>保存済みの証拠レポートを新しい順に表示しています。</p>
  <ul>${cards}</ul>
</body>
</html>`
  );
  return historyPath;
}

function sourceSnapshot(source: SourceRecord): string {
  const blocks = source.blocks
    .map(({ id, tag, text, heading }) => {
      const safeTag = /^h[1-6]$/u.test(tag) ? tag : tag === "pre" ? "pre" : "p";
      const headingAttribute = heading
        ? ` data-heading="${escapeHtml(heading)}"`
        : "";
      return `<${safeTag} id="${escapeHtml(id)}"${headingAttribute}>${escapeHtml(
        text
      )}</${safeTag}>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(source.title)} - EvidenceReceipt snapshot</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { max-width: 860px; margin: 0 auto; padding: 32px 20px 80px; line-height: 1.85; }
    header { border-bottom: 1px solid #8885; margin-bottom: 28px; padding-bottom: 20px; }
    a { overflow-wrap: anywhere; }
    p, pre, h1, h2, h3, h4, h5, h6 { border-radius: 8px; padding: 8px 10px; }
    :target { background: #ffe68a; color: #201b00; outline: 3px solid #f2b705; }
    mark.citation-target { background: #d9c7ff; color: #1f1740; border-radius: 3px; padding: 1px 2px; outline: 3px solid #7c5ce5; }
    .meta { color: #777; font-size: .9rem; }
    pre { overflow-x: auto; white-space: pre-wrap; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(source.title)}</h1>
    <p><a href="${escapeHtml(source.finalUrl)}">${escapeHtml(source.finalUrl)}</a></p>
    <p class="meta">取得日時: ${escapeHtml(source.retrievedAt)} / 保存形式: 安全化した本文スナップショット</p>
  </header>
  <main>${blocks}</main>
  <script>
    const parameters = new URLSearchParams(location.search);
    const blockId = parameters.get("block");
    const exactText = parameters.get("text");
    if (blockId && exactText) {
      const block = document.getElementById(blockId);
      const original = block?.textContent ?? "";
      const index = original.indexOf(exactText);
      if (block && index >= 0) {
        const before = document.createTextNode(original.slice(0, index));
        const marker = document.createElement("mark");
        marker.className = "citation-target";
        marker.textContent = exactText;
        const after = document.createTextNode(original.slice(index + exactText.length));
        block.replaceChildren(before, marker, after);
        marker.scrollIntoView({ block: "center" });
      }
    }
  </script>
</body>
</html>`;
}

export async function saveRun(config: AppConfig, run: RunRecord): Promise<string> {
  const directory = runDirectory(config, run.id);
  await fs.mkdir(path.join(directory, "sources"), { recursive: true });

  await Promise.all(
    run.sources.flatMap((source) => [
      atomicWrite(path.join(directory, source.snapshotFile), sourceSnapshot(source)),
      atomicWrite(
        path.join(directory, source.textFile),
        source.blocks.map(({ text }) => text).join("\n\n")
      )
    ])
  );
  await atomicWrite(path.join(directory, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
  return directory;
}

export async function loadRun(config: AppConfig, runId: string): Promise<RunRecord> {
  const content = await fs.readFile(path.join(runDirectory(config, runId), "run.json"), "utf8");
  return JSON.parse(content) as RunRecord;
}

export async function saveReceipt(
  config: AppConfig,
  receipt: ReceiptRecord,
  reportHtml: string
): Promise<{ reportPath: string; receiptPath: string; historyPath: string }> {
  const directory = runDirectory(config, receipt.runId);
  const reportPath = path.join(directory, receipt.reportFile);
  const receiptPath = path.join(directory, "receipt.json");
  await Promise.all([
    atomicWrite(reportPath, reportHtml),
    atomicWrite(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  ]);
  const historyPath = await rebuildHistory(config);
  return {
    reportPath,
    receiptPath,
    historyPath
  };
}

export function resolveRunDirectory(config: AppConfig, runId: string): string {
  return runDirectory(config, runId);
}
