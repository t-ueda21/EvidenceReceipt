#!/usr/bin/env node

import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const executablePath = path.join(
  repositoryRoot,
  "artifacts",
  "evidence-receipt-mcp-windows-x64.exe"
);
const dataDirectory = await fs.mkdtemp(
  path.join(os.tmpdir(), "evidence-receipt-exe-smoke-")
);
const server = http.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>単体版テスト</title><main>
    <h1>EvidenceReceipt</h1>
    <p>Windows単体版はNode.jsなしでMCPサーバーとして動作します。</p>
  </main>`);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const address = server.address();
if (!address || typeof address === "string") {
  throw new Error("Could not start the smoke-test source server.");
}

const environment = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry) => typeof entry[1] === "string"
  )
);
const client = new Client({
  name: "evidence-receipt-exe-smoke-test",
  version: "1.0.0"
});

try {
  await client.connect(
    new StdioClientTransport({
      command: executablePath,
      args: ["--mcp"],
      env: {
        ...environment,
        EVIDENCE_RECEIPT_DATA_DIR: dataDirectory,
        EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS: "1"
      },
      stderr: "pipe"
    })
  );

  const tools = await client.listTools();
  const names = tools.tools.map(({ name }) => name).sort();
  if (names.join(",") !== "capture_sources,publish_receipt") {
    throw new Error(`Unexpected MCP tools: ${names.join(", ")}`);
  }

  const capture = await client.callTool({
    name: "capture_sources",
    arguments: {
      question: "Windows単体版はどのように動作するか",
      urls: [`http://127.0.0.1:${address.port}/article`],
      renderDynamic: false
    }
  });
  if (capture.isError) {
    throw new Error("The standalone executable failed to capture a source.");
  }
  const captureResult = capture.structuredContent;
  const runId =
    captureResult && typeof captureResult.runId === "string"
      ? captureResult.runId
      : undefined;
  const evidenceId =
    captureResult &&
    Array.isArray(captureResult.evidence) &&
    typeof captureResult.evidence[0]?.id === "string"
      ? captureResult.evidence[0].id
      : undefined;
  if (!runId || !evidenceId) {
    throw new Error("The standalone executable returned an invalid capture result.");
  }

  const publish = await client.callTool({
    name: "publish_receipt",
    arguments: {
      runId,
      title: "Windows単体版スモークテスト",
      claims: [
        {
          text: "Windows単体版はNode.jsなしでMCPサーバーとして動作する。",
          type: "direct",
          evidenceIds: [evidenceId],
          key: true
        }
      ]
    }
  });
  if (publish.isError) {
    throw new Error("The standalone executable failed to publish a report.");
  }

  process.stdout.write("Standalone Windows MCP workflow passed.\n");
} finally {
  await client.close().catch(() => undefined);
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await fs.rm(dataDirectory, { recursive: true, force: true });
}
