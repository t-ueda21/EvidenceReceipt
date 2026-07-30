import { describe, expect, it } from "vitest";

import { buildClaimCitations } from "../src/citations.js";
import type { ClaimInput, RunRecord } from "../src/types.js";

describe("buildClaimCitations", () => {
  const run: RunRecord = {
    schemaVersion: 2,
    id: "run-test",
    question: "次の映画ドラえもんについて",
    createdAt: "2026-07-30T00:00:00.000Z",
    failures: [],
    sources: [
      {
        id: "S1",
        requestedUrl: "https://example.com/movie",
        finalUrl: "https://example.com/movie",
        title: "映画情報",
        retrievedAt: "2026-07-30T00:00:00.000Z",
        contentType: "text/html",
        contentHash: "hash",
        fetchMode: "http",
        snapshotFile: "sources/S1.html",
        textFile: "sources/S1.txt",
        blocks: [
          {
            id: "B1",
            tag: "p",
            text:
              "映画ドラえもん のび太の蒸気時間車 公開時期：2027年春公開 出演：ドラえもん、のび太",
            segments: [
              "映画ドラえもん のび太の蒸気時間車",
              "公開時期：2027年春公開",
              "出演：ドラえもん、のび太"
            ]
          }
        ]
      }
    ],
    evidence: [
      {
        id: "E1",
        sourceId: "S1",
        blockId: "B1",
        sourceTitle: "映画情報",
        quote:
          "映画ドラえもん のび太の蒸気時間車 公開時期：2027年春公開 出演：ドラえもん、のび太",
        before: "",
        after: "",
        originalUrl: "https://example.com/movie",
        textFragmentUrl: "https://example.com/movie",
        snapshotFile: "sources/S1.html",
        snapshotAnchor: "B1",
        score: 10
      }
    ]
  };

  it("selects a distinct, claim-specific exact marker from shared evidence", () => {
    const claims: ClaimInput[] = [
      {
        text: "次の映画のタイトルは『映画ドラえもん のび太の蒸気時間車』です。",
        type: "direct",
        evidenceIds: ["E1"],
        key: true
      },
      {
        text: "公開時期は2027年春です。",
        type: "direct",
        evidenceIds: ["E1"]
      },
      {
        text: "ドラえもんとのび太が出演します。",
        type: "direct",
        evidenceIds: ["E1"]
      }
    ];

    const citations = buildClaimCitations(run, claims);

    expect(citations.map(({ exactText }) => exactText)).toEqual([
      "映画ドラえもん のび太の蒸気時間車",
      "公開時期：2027年春公開",
      "出演：ドラえもん、のび太"
    ]);
    expect(new Set(citations.map(({ textFragmentUrl }) => textFragmentUrl)).size).toBe(3);
    expect(citations.every(({ snapshotUrl }) => snapshotUrl.includes("?block=B1"))).toBe(
      true
    );
  });

  it("omits a misleading external marker when no text matches the claim", () => {
    const citations = buildClaimCitations(run, [
      {
        text: "監督はテスト太郎です。",
        type: "direct",
        evidenceIds: ["E1"]
      }
    ]);

    expect(citations[0]?.exactText).toBeUndefined();
    expect(citations[0]?.textFragmentUrl).toBeUndefined();
    expect(citations[0]?.snapshotUrl).toBe("sources/S1.html#B1");
  });
});
