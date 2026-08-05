import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadConfig } from "../src/config.js";
import { EvidenceReceiptService } from "../src/service.js";
import { startTestServer, type RunningTestServer } from "./test-server.js";

describe("EvidenceReceiptService integration", () => {
  const temporaryDirectories: string[] = [];
  const servers: RunningTestServer[] = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map(({ close }) => close()));
    await Promise.all(
      temporaryDirectories.splice(0).map((directory) =>
        fs.rm(directory, { recursive: true, force: true })
      )
    );
  });

  it("captures a source, validates claims, and writes an interactive report", async () => {
    const testServer = await startTestServer();
    servers.push(testServer);
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "evidence-receipt-"));
    temporaryDirectories.push(dataDir);
    const service = new EvidenceReceiptService(
      loadConfig({
        dataDir,
        allowPrivateNetworks: true,
        maxResponseBytes: 100_000,
        fetchTimeoutMs: 5_000
      })
    );

    const capture = await service.captureSources({
      question: "MCPはClaude CodeまたはCodexから何を受け取るのか",
      urls: [`${testServer.url}/redirect`],
      renderDynamic: false,
      maxEvidence: 6
    });

    expect(capture.sources).toHaveLength(1);
    expect(capture.evidence.length).toBeGreaterThan(0);
    expect(capture.evidence[0]?.quote).toMatch(/MCP|Claude|Codex/iu);

    const directEvidence = capture.evidence[0];
    if (!directEvidence) {
      throw new Error("Expected at least one evidence item.");
    }
    const published = await service.publishReceipt({
      runId: capture.runId,
      title: 'MCP接続の証拠レシート <script>alert("x")</script>',
      claims: [
        {
          text: "MCPサーバーはClaude CodeまたはCodexからURLを受け取る。",
          type: "direct",
          evidenceIds: [directEvidence.id],
          key: true
        },
        {
          text: "この仕組みだけで情報源の真偽まで保証できる。",
          type: "unsupported",
          evidenceIds: []
        }
      ]
    });

    const report = await fs.readFile(published.reportPath, "utf8");
    expect(report).toContain("MCP接続の証拠レシート");
    expect(report).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(report).toContain("AIの回答");
    expect(report).toContain("回答を文ごとに照合");
    expect(report).toContain("元ページの該当箇所");
    expect(report).toContain("取得時点の保存版");
    expect(report).toContain("根拠不足");
    expect(report).not.toContain('<script>alert("x")</script>');
    await expect(fs.access(published.receiptPath)).resolves.toBeUndefined();
    const receipt = JSON.parse(await fs.readFile(published.receiptPath, "utf8")) as {
      schemaVersion: number;
      citations: Array<{ exactText?: string; snapshotUrl: string }>;
    };
    expect(receipt.schemaVersion).toBe(2);
    expect(receipt.citations[0]?.exactText).toBeTruthy();
    expect(receipt.citations[0]?.snapshotUrl).toContain("?block=");
    const history = await fs.readFile(published.historyPath, "utf8");
    expect(history).toContain("MCP接続の証拠レシート");
    expect(history).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(history).toContain(`${capture.runId}/report.html`);
    await expect(
      fs.access(path.join(capture.runDirectory, "sources", "S1.html"))
    ).resolves.toBeUndefined();
  });

  it("rejects unknown evidence IDs", async () => {
    const testServer = await startTestServer();
    servers.push(testServer);
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "evidence-receipt-"));
    temporaryDirectories.push(dataDir);
    const service = new EvidenceReceiptService(
      loadConfig({ dataDir, allowPrivateNetworks: true })
    );
    const capture = await service.captureSources({
      question: "回答と根拠を確認する",
      urls: [`${testServer.url}/article`],
      renderDynamic: false
    });

    await expect(
      service.publishReceipt({
        runId: capture.runId,
        claims: [
          {
            text: "存在しない根拠を参照する。",
            type: "direct",
            evidenceIds: ["E999"]
          }
        ]
      })
    ).rejects.toThrow(/unknown evidence ID/iu);
  });

  it("rejects duplicate claims instead of rendering redundant cards", async () => {
    const testServer = await startTestServer();
    servers.push(testServer);
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "evidence-receipt-"));
    temporaryDirectories.push(dataDir);
    const service = new EvidenceReceiptService(
      loadConfig({ dataDir, allowPrivateNetworks: true })
    );
    const capture = await service.captureSources({
      question: "回答と根拠を確認する",
      urls: [`${testServer.url}/article`],
      renderDynamic: false
    });
    const evidenceId = capture.evidence[0]?.id;
    if (!evidenceId) {
      throw new Error("Expected evidence.");
    }

    await expect(
      service.publishReceipt({
        runId: capture.runId,
        claims: [
          { text: "同じ主張です。", type: "direct", evidenceIds: [evidenceId] },
          { text: "  同じ主張です。 ", type: "direct", evidenceIds: [evidenceId] }
        ]
      })
    ).rejects.toThrow(/duplicate claim/iu);
  });
});
