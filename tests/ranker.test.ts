import { describe, expect, it } from "vitest";

import { createTextFragmentUrl, rankEvidence, tokenize } from "../src/ranker.js";
import type { SourceRecord } from "../src/types.js";

describe("rankEvidence", () => {
  const source: SourceRecord = {
    id: "S1",
    requestedUrl: "https://example.com/page",
    finalUrl: "https://example.com/page",
    title: "テスト",
    retrievedAt: "2026-07-30T00:00:00.000Z",
    contentType: "text/html",
    contentHash: "hash",
    fetchMode: "http",
    snapshotFile: "sources/S1.html",
    textFile: "sources/S1.txt",
    blocks: [
      { id: "B1", tag: "p", text: "これは一般的な説明だけを含む段落です。" },
      {
        id: "B2",
        tag: "p",
        heading: "根拠確認",
        text: "AIの回答とWebページの根拠原文を主張単位で結び付けます。"
      },
      { id: "B3", tag: "p", text: "利用者は原文の前後も確認できます。" }
    ]
  };

  it("uses CJK n-grams to rank Japanese evidence", () => {
    const evidence = rankEvidence("AI回答の根拠原文を確認したい", [source], 2);

    expect(evidence[0]?.blockId).toBe("B2");
    expect(evidence[0]?.quote).toContain("根拠原文");
  });

  it("generates tokens for Japanese and English", () => {
    const tokens = tokenize("Evidence Receiptで根拠確認");

    expect(tokens).toContain("evidence");
    expect(tokens).toContain("根拠");
  });

  it("creates an exact-text deep link with an ordinary anchor fallback", () => {
    const url = createTextFragmentUrl(
      "https://example.com/page#old",
      "根拠となる文章",
      { prefix: "前の文", suffix: "次の文" }
    );

    expect(url).toContain("#old:~:text=%E5%89%8D%E3%81%AE%E6%96%87-,");
    expect(url).toContain(",-%E6%AC%A1%E3%81%AE%E6%96%87");
    expect(url).toContain("#old");
  });

  it("does not return duplicate blocks from one source", () => {
    const duplicateSource: SourceRecord = {
      ...source,
      blocks: [
        ...source.blocks,
        {
          id: "B4",
          tag: "p",
          text: "AIの回答とWebページの根拠原文を主張単位で結び付けます。"
        }
      ]
    };

    const evidence = rankEvidence("AI回答の根拠原文", [duplicateSource], 10);
    const normalizedQuotes = evidence.map(({ quote }) => quote.toLowerCase());

    expect(new Set(normalizedQuotes).size).toBe(normalizedQuotes.length);
  });
});
