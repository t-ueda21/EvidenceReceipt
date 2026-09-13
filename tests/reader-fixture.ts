import type { ClaimInput, RunRecord } from "../src/types.js";

export function readerRun(text = "根拠原文を保存すると、後から引用箇所を確認できます。", segments = [text]): RunRecord {
  return {
    schemaVersion: 2, id: "reader-test", question: "根拠を読みやすく確認するには？",
    createdAt: "2026-09-14T00:00:00Z", failures: [],
    sources: [{
      id: "S1", requestedUrl: "https://example.com/article", finalUrl: "https://example.com/article#section",
      title: "Reader test source", retrievedAt: "2026-09-14T00:00:00Z", contentType: "text/html",
      contentHash: "fixture", fetchMode: "http", snapshotFile: "sources/S1.html", textFile: "sources/S1.txt",
      blocks: [{ id: "B1", tag: "p", text, segments }]
    }],
    evidence: [{
      id: "E1", sourceId: "S1", blockId: "B1", sourceTitle: "Reader test source", quote: text,
      before: "直前の文脈です。", after: "直後の文脈です。", originalUrl: "https://example.com/article#section",
      textFragmentUrl: "https://example.com/article", snapshotFile: "sources/S1.html", snapshotAnchor: "B1", score: 1
    }]
  };
}

export const directClaim = (text: string, extra: Partial<ClaimInput> = {}): ClaimInput => ({
  text, type: "direct", evidenceIds: ["E1"], ...extra
});
