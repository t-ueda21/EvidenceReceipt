import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { it } from "vitest";
import { readerRun } from "./reader-fixture.js";

it("keeps the snapshot matcher self-contained after Windows-style minification", async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("../src/snapshot.ts", import.meta.url))],
    bundle: true, platform: "node", format: "cjs", target: "node22", minify: true, write: false
  });
  const module = { exports: {} as Record<string, (source: unknown) => string> };
  runInNewContext(bundle.outputFiles[0]!.text, { module, exports: module.exports, require: createRequire(import.meta.url) });
  const run = readerRun("🧪 ＡＰＩ\u00a0  保持期間は30日です。後の説明です。");
  const html = module.exports.renderSourceSnapshot!(run.sources[0]);
  const parameters = new URLSearchParams({ block: "B1", text: "API 保持期間は30日です。" });
  const dom = new JSDOM(html, { url: `https://example.com/S1.html?${parameters}#B1`, runScripts: "dangerously" });
  try {
    assert.equal(dom.window.document.querySelector("mark")?.textContent, "ＡＰＩ\u00a0  保持期間は30日です。");
    assert.equal(dom.window.document.querySelector("#B1")?.textContent, run.sources[0]!.blocks[0]!.text);
  } finally { dom.window.close(); }
});
