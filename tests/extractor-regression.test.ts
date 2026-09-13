import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { extractPage } from "../src/extractor.js";
import { buildClaimCitations } from "../src/citations.js";
import { readerRun, directClaim } from "./reader-fixture.js";

const extract = (html: string) => extractPage({ requestedUrl: "https://example.com/article", finalUrl: "https://example.com/article", contentType: "text/html", fetchMode: "http", html: `<!doctype html><title>Test</title><main>${html}</main>` });

describe("original inline text fidelity", () => {
  it("does not insert spaces at Japanese or English inline markup boundaries", () => {
    const text = "日本語の保存期間は30日です。Internationalization is supported.";
    const page = extract('<p>日<strong>本</strong>語の保存期間は<a href="#">30</a>日です。Inter<em>nationalization</em> is supported.</p>');
    const block = page.blocks.find(b => b.text === text)!;
    assert.ok(block);
    assert.deepEqual(block.segments, [text]);
    const citation = buildClaimCitations(readerRun(block.text, block.segments), [directClaim("日本語の保存期間は30日です。")])[0]!;
    assert.equal(citation.exactText, "日本語の保存期間は30日です。");
    assert.ok(citation.textFragmentUrl);
  });
  it("preserves BR boundaries, short segments, and repeated segments in canonical text", () => {
    const page = extract('<p>A<br>保存期間は30日です。<br>保存期間は30日です。<br>B</p>');
    const block = page.blocks.find(b => b.segments?.includes("A"))!;
    assert.deepEqual(block.segments, ["A", "保存期間は30日です。", "保存期間は30日です。", "B"]);
    assert.equal(block.text, block.segments!.join(" "));
  });
  it("excludes scripts and explicitly hidden content from evidence", () => {
    const page = extract('<p>読者が確認できる本文を保存します。<span hidden>秘密の非表示文章</span><script>window.untrusted = true</script></p>');
    assert.ok(page.text.includes("読者が確認"));
    assert.equal(page.text.includes("秘密の非表示文章"), false);
    assert.equal(page.text.includes("untrusted"), false);
  });
});
