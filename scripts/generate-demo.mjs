#!/usr/bin/env node

import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfig } from "../dist/config.js";
import { EvidenceReceiptService } from "../dist/service.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const fixture = await fs.readFile(
  path.join(repositoryRoot, "tests", "fixtures", "article.html"),
  "utf8"
);
const dataDir = path.join(repositoryRoot, ".evidence-receipt-demo");
await fs.rm(dataDir, { recursive: true, force: true });

const server = http.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(fixture);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

try {
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not start the demo source server.");
  }

  const service = new EvidenceReceiptService(
    loadConfig({
      dataDir,
      allowPrivateNetworks: true
    })
  );
  const captured = await service.captureSources({
    question: "EvidenceReceiptは何と何を結び付けるのか",
    urls: [`http://127.0.0.1:${address.port}/article`],
    renderDynamic: false,
    maxEvidence: 5
  });
  const evidence = captured.evidence.find(({ quote }) =>
    quote.includes("根拠原文")
  );
  if (!evidence) {
    throw new Error("Demo evidence was not ranked as expected.");
  }

  const receipt = await service.publishReceipt({
    runId: captured.runId,
    title: "EvidenceReceipt デモ",
    claims: [
      {
        text: "EvidenceReceiptは、AIの回答とWebページの根拠原文を主張単位で結び付ける。",
        type: "direct",
        evidenceIds: [evidence.id],
        key: true
      },
      {
        text: "情報源自体の正確性とAIの解釈は、人間が最終的に判断する。",
        type: "synthesis",
        evidenceIds: captured.evidence
          .filter(({ quote }) => quote.includes("人間"))
          .slice(0, 2)
          .map(({ id }) => id)
      }
    ]
  });

  process.stdout.write(`Demo report: ${receipt.reportPath}\n`);
  process.stdout.write(`Open: ${receipt.reportUrl}\n`);
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
