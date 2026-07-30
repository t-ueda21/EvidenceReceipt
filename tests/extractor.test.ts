import { describe, expect, it } from "vitest";

import { extractPage } from "../src/extractor.js";
import type { FetchedPage } from "../src/types.js";

describe("extractPage", () => {
  it("extracts article blocks and headings from HTML", () => {
    const page: FetchedPage = {
      requestedUrl: "https://example.com/article",
      finalUrl: "https://example.com/article",
      contentType: "text/html; charset=utf-8",
      fetchMode: "http",
      html: `<!doctype html><title>根拠テスト</title><article>
        <h1>概要</h1>
        <p>EvidenceReceiptは回答と根拠原文を結び付けます。</p>
        <p>利用者は該当する文章を後から確認できます。</p>
      </article>`
    };

    const extracted = extractPage(page);

    expect(extracted.title).toContain("根拠テスト");
    expect(extracted.blocks.some(({ text }) => text.includes("根拠原文"))).toBe(true);
    expect(extracted.text).toContain("後から確認");
  });

  it("supports plain text sources", () => {
    const extracted = extractPage({
      requestedUrl: "https://example.com/readme.txt",
      finalUrl: "https://example.com/readme.txt",
      contentType: "text/plain; charset=utf-8",
      fetchMode: "http",
      html: "This is a plain text evidence source."
    });

    expect(extracted.blocks).toHaveLength(1);
    expect(extracted.text).toContain("plain text evidence");
  });

  it("preserves meaningful inline and line-break segments for precise markers", () => {
    const extracted = extractPage({
      requestedUrl: "https://example.com/movie",
      finalUrl: "https://example.com/movie",
      contentType: "text/html; charset=utf-8",
      fetchMode: "http",
      html: `<!doctype html><title>映画情報</title><main>
        <p><strong>映画ドラえもん のび太の蒸気時間車</strong><br>
        公開時期：2027年春公開<br>
        出演：ドラえもん、のび太</p>
      </main>`
    });
    const movieBlock = extracted.blocks.find(({ text }) =>
      text.includes("蒸気時間車")
    );

    expect(movieBlock?.segments).toEqual(
      expect.arrayContaining([
        "映画ドラえもん のび太の蒸気時間車",
        "公開時期：2027年春公開",
        "出演：ドラえもん、のび太"
      ])
    );
  });
});
