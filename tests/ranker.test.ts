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

  it("creates an exact-text deep link", () => {
    const url = createTextFragmentUrl(
      "https://example.com/page#old",
      "根拠となる文章"
    );

    expect(url).toContain("#:~:text=");
    expect(url).not.toContain("#old");
  });
});
