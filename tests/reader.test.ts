import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { JSDOM } from "jsdom";
import { describe, it } from "vitest";
import { buildClaimCitations } from "../src/citations.js";
import { renderReceiptHtml } from "../src/report.js";
import { renderSourceSnapshot } from "../src/snapshot.js";
import { loadConfig } from "../src/config.js";
import { EvidenceReceiptService } from "../src/service.js";
import { saveRun } from "../src/storage.js";
import { readerRun, directClaim } from "./reader-fixture.js";

function reader(hash = "", scripts = true) {
  const run = readerRun();
  const claims = [directClaim("背景の説明です。"), directClaim(run.evidence[0]!.quote, { key: true }),
    { text: "この記録だけで真実を保証できます。", type: "unsupported" as const, evidenceIds: [] }];
  return new JSDOM(renderReceiptHtml(run, claims, buildClaimCitations(run, claims), "読みやすいレポート"), {
    url: `https://example.com/runs/reader-test/report.html${hash}`, ...(scripts ? { runScripts: "dangerously" as const } : {})
  });
}

describe("progressive-disclosure reader", () => {
  it("opens the first key claim only, filters, resets, and follows deep links", () => {
    const dom = reader();
    try {
      const d = dom.window.document;
      const panels = () => d.querySelectorAll(".mapping:not([hidden])");
      assert.equal(panels().length, 1);
      assert.equal(panels()[0]?.id, "claim-2");
      const search = d.querySelector<HTMLInputElement>("#claim-search")!;
      search.value = "Reader source";
      search.dispatchEvent(new dom.window.Event("input"));
      assert.ok(d.querySelector("#result-count")!.textContent!.includes("2件を表示"));
      search.value = "存在しないキーワード";
      search.dispatchEvent(new dom.window.Event("input"));
      assert.equal(panels().length, 0);
      assert.equal(d.querySelector<HTMLElement>("#empty-state")!.hidden, false);
      d.querySelector<HTMLButtonElement>("#reset-filters")!.click();
      d.querySelector<HTMLButtonElement>("#show-all")!.click();
      assert.equal(panels().length, 3);
      d.querySelector<HTMLButtonElement>("#show-all")!.click();
      d.querySelector<HTMLAnchorElement>('.claim-link[data-select="2"]')!.click();
      assert.equal(panels()[0]?.id, "claim-3");
      assert.equal(dom.window.location.hash, "#claim-3");
      dom.window.history.replaceState(null, "", dom.window.location.pathname);
      dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate"));
      assert.equal(panels()[0]?.id, "claim-2");
    } finally { dom.window.close(); }
  });
  it("honors an incoming claim link and keeps all content available without JS", () => {
    const dom = reader("#claim-3");
    const noJs = reader("", false);
    try {
      assert.equal(dom.window.document.querySelector(".mapping:not([hidden])")?.id, "claim-3");
      assert.equal(noJs.window.document.querySelectorAll(".mapping:not([hidden])").length, 3);
      assert.equal(noJs.window.document.querySelectorAll(".claim-link[href^='#claim-']").length, 3);
    } finally { dom.window.close(); noJs.window.close(); }
  });
  it("exposes copy fallback and restores detail disclosure after printing", async () => {
    const dom = reader();
    try {
      const d = dom.window.document;
      d.querySelector<HTMLButtonElement>(".mapping:not([hidden]) [data-copy-quote]")!.click();
      await Promise.resolve();
      assert.equal(d.querySelector<HTMLElement>(".mapping:not([hidden]) .copy-fallback")!.hidden, false);
      const initial = [...d.querySelectorAll("details")].map(e => e.open);
      dom.window.dispatchEvent(new dom.window.Event("beforeprint"));
      assert.ok([...d.querySelectorAll("details")].every(e => e.open));
      dom.window.dispatchEvent(new dom.window.Event("afterprint"));
      assert.deepEqual([...d.querySelectorAll("details")].map(e => e.open), initial);
    } finally { dom.window.close(); }
  });
  it("escapes captured HTML and renders source failures instead of hiding uncertainty", () => {
    const run = readerRun('<script>alert("source")</script> Source evidence text.');
    run.failures.push({ url: "https://example.com/failed", error: '<img src=x onerror="alert(1)">' });
    const claims = [directClaim('<img src=x onerror="alert(1)">')];
    const dom = new JSDOM(renderReceiptHtml(run, claims, [], '<script>alert("title")</script>'));
    try {
      assert.equal(dom.window.document.querySelectorAll("img").length, 0);
      assert.equal(dom.window.document.querySelectorAll("script").length, 1);
      assert.ok(dom.window.document.querySelector(".failures")?.textContent?.includes("未確認"));
      assert.ok(dom.window.document.querySelector(".quote-preview")?.textContent?.includes("<script>"));
    } finally { dom.window.close(); }
  });
});

describe("offline snapshot markers", () => {
  it("highlights normalized text without rewriting the original source text", () => {
    const run = readerRun("🧪先頭 ＡＰＩ\u00a0  保持期間は30日です。後の説明です。");
    const params = new URLSearchParams({ block: "B1", text: "API 保持期間は30日です。" });
    const dom = new JSDOM(renderSourceSnapshot(run.sources[0]!), {
      url: `https://example.com/sources/S1.html?${params}#B1`, runScripts: "dangerously"
    });
    try {
      assert.equal(dom.window.document.querySelector("#B1")!.textContent, run.sources[0]!.blocks[0]!.text);
      assert.equal(dom.window.document.querySelector("mark")!.textContent, "ＡＰＩ\u00a0  保持期間は30日です。");
    } finally { dom.window.close(); }
  });
  it("falls back to the correct paragraph on a failed match or invalid offset", () => {
    for (const query of ["block=B1&text=missing", "block=B1&text=missing&start=-1", "block=B1&text=missing&start=99999", ""]) {
      const dom = new JSDOM(renderSourceSnapshot(readerRun().sources[0]!), {
        url: `https://example.com/sources/S1.html?${query}#B1`, runScripts: "dangerously"
      });
      try {
        assert.equal(dom.window.document.querySelectorAll("mark").length, 0);
        assert.ok(dom.window.document.querySelector("#B1.block-target"));
        assert.ok(dom.window.document.querySelector("#marker-status")!.textContent!.includes("段落全体"));
      } finally { dom.window.close(); }
    }
  });
});

describe("publish compatibility", () => {
  it("persists verified quote hints and upgrades saved viewers without fetching again", async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "receipt-reader-"));
    try {
      const config = loadConfig({ dataDir });
      const run = readerRun("The service retains audit records for thirty days.");
      const directory = await saveRun(config, run);
      await fs.writeFile(path.join(directory, "sources/S1.html"), "old viewer");
      const service = new EvidenceReceiptService(config);
      const result = await service.publishReceipt({ runId: run.id, claims: [
        directClaim("監査記録の保存期間は30日だ。", { key: true, evidenceQuotes: { E1: run.evidence[0]!.quote } })
      ] });
      const receipt = JSON.parse(await fs.readFile(result.receiptPath, "utf8"));
      assert.equal(receipt.schemaVersion, 2);
      assert.equal(receipt.claims[0].evidenceQuotes.E1, run.evidence[0]!.quote);
      assert.equal(receipt.citations[0].matchMethod, "provided");
      assert.ok((await fs.readFile(path.join(directory, "sources/S1.html"), "utf8")).includes("marker-status"));
      await assert.rejects(service.publishReceipt({ runId: run.id, claims: [
        directClaim("誤った引用", { evidenceQuotes: { E1: "Imaginary evidence absent from the source." } })
      ] }), /verbatim selection/);
    } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
  });
});
