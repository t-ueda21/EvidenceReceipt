import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, it } from "vitest";

import { startTestServer, type RunningTestServer } from "./test-server.js";

function stringEnvironment(extra: Record<string, string>): Record<string, string> {
  const current = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  );
  return {
    ...current,
    ...extra
  };
}

describe("stdio MCP integration", () => {
  const temporaryDirectories: string[] = [];
  const servers: RunningTestServer[] = [];
  const clients: Client[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
    await Promise.all(servers.splice(0).map(({ close }) => close()));
    await Promise.all(
      temporaryDirectories.splice(0).map((directory) =>
        fs.rm(directory, { recursive: true, force: true })
      )
    );
  });

  it("lists two tools and completes the capture-to-report workflow over stdio", async () => {
    const testServer = await startTestServer();
    servers.push(testServer);
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "evidence-receipt-mcp-"));
    temporaryDirectories.push(dataDir);

    const client = new Client({
      name: "evidence-receipt-test",
      version: "1.0.0"
    });
    clients.push(client);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.resolve("dist/mcp-server.js")],
      env: stringEnvironment({
        EVIDENCE_RECEIPT_DATA_DIR: dataDir,
        EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS: "1"
      }),
      stderr: "pipe"
    });
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map(({ name }) => name).sort()).toEqual([
      "capture_sources",
      "publish_receipt"
    ]);

    const capture = await client.callTool({
      name: "capture_sources",
      arguments: {
        question: "回答と根拠原文をどのように確認するか",
        urls: [`${testServer.url}/article`],
        maxEvidence: 4,
        renderDynamic: false
      }
    });
    expect(capture.isError).not.toBe(true);
    const captureContent = capture.structuredContent as {
      runId: string;
      evidence: Array<{ id: string }>;
    };
    expect(captureContent.evidence.length).toBeGreaterThan(0);

    const publish = await client.callTool({
      name: "publish_receipt",
      arguments: {
        runId: captureContent.runId,
        title: "MCP統合テスト",
        claims: [
          {
            text: "回答を選ぶと根拠原文を確認できる。",
            type: "direct",
            evidenceIds: [captureContent.evidence[0]?.id]
          }
        ]
      }
    });
    expect(publish.isError).not.toBe(true);
    const publishContent = publish.structuredContent as {
      reportPath: string;
      reportUrl: string;
      historyPath: string;
    };
    await expect(fs.access(publishContent.reportPath)).resolves.toBeUndefined();
    await expect(fs.access(publishContent.historyPath)).resolves.toBeUndefined();
    expect(publishContent.reportUrl).toMatch(/^file:/u);
  });
});
