import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { buildClaimCitations } from "../src/citations.js";
import { createTextFragmentUrl, rankEvidence } from "../src/ranker.js";
import { findTextRange } from "../src/text-match.js";
import { validateEvidenceQuotes } from "../src/validation.js";
import { readerRun, directClaim } from "./reader-fixture.js";

describe("robust evidence markers", () => {
  it("preserves the existing three claim-specific segment selections", () => {
    const segments = ["映画ドラえもん のび太の蒸気時間車", "公開時期：2027年春公開", "出演：ドラえもん、のび太"];
    const run = readerRun(segments.join(" "), segments);
    const result = buildClaimCitations(run, [
      directClaim("次の映画のタイトルは『映画ドラえもん のび太の蒸気時間車』です。"),
      directClaim("公開時期は2027年春です。"), directClaim("ドラえもんとのび太が出演します。")
    ]);
    assert.deepEqual(result.map(c => c.exactText), segments);
    assert.equal(new Set(result.map(c => c.textFragmentUrl)).size, 3);
  });
  it("reuses the strongest marker rather than choosing a weaker unused match", () => {
    const segments = ["公開時期は2027年春です。", "映画は友達と楽しく鑑賞できます。"];
    const result = buildClaimCitations(readerRun(segments.join(" "), segments), [
      directClaim("公開時期は2027年春です。"), directClaim("映画の公開時期は2027年春と記載されています。")
    ]);
    assert.equal(result[0]?.exactText, segments[0]);
    assert.equal(result[1]?.exactText, segments[0]);
  });
  it("does not turn an unrelated claim into a successful marker", () => {
    const result = buildClaimCitations(readerRun(), [directClaim("監督はテスト太郎です。")]);
    assert.equal(result[0]?.exactText, undefined);
    assert.equal(result[0]?.textFragmentUrl, undefined);
    assert.equal(result[0]?.snapshotUrl, "sources/S1.html#B1");
  });
  it("accepts a verified original-language selection for a translated claim", () => {
    const text = "The service retains audit records for thirty days.";
    const run = readerRun(text);
    const claims = [directClaim("監査記録の保存期間は30日だ。", { evidenceQuotes: { E1: text } })];
    validateEvidenceQuotes(claims, run.evidence);
    const citation = buildClaimCitations(run, claims)[0]!;
    assert.equal(citation.exactText, text);
    assert.equal(citation.matchMethod, "provided");
    assert.equal(citation.matchScore, 0);
    assert.ok(citation.textFragmentUrl);
    assert.ok(citation.snapshotUrl.endsWith("#B1"));
  });
  it("rejects invented, translated, out-of-excerpt, and uncited selections", () => {
    const run = readerRun("The service retains audit records for thirty days.");
    for (const text of ["監査記録の保存期間は30日だ。", "The service retains audit records forever.", "short"]) {
      assert.throws(() => validateEvidenceQuotes([directClaim("回答", { evidenceQuotes: { E1: text } })], run.evidence));
    }
    run.evidence[0]!.quote = "The service retains audit records";
    assert.throws(() => validateEvidenceQuotes([directClaim("回答", { evidenceQuotes: { E1: "for thirty days." } })], run.evidence));
    assert.throws(() => validateEvidenceQuotes([directClaim("回答", { evidenceQuotes: { E2: "The service" } })], run.evidence));
  });
  it("supports a clipped excerpt that overlaps two segments", () => {
    const segments = ["前の説明が続きます。保存期間は30日です。", "公開時期は2027年春と記載されています。次の説明が続きます。"];
    const run = readerRun(segments.join(" "), segments);
    run.evidence[0]!.quote = "…保存期間は30日です。 公開時期は2027年春と記載されています。…";
    const citation = buildClaimCitations(run, [directClaim("公開時期は2027年春と記載されています。")])[0]!;
    assert.equal(citation.exactText, "公開時期は2027年春と記載されています。");
    assert.ok(citation.textFragmentUrl);
  });
  it("keeps ambiguous duplicates local unless context really disambiguates them", () => {
    const text = "同じ引用文章が繰り返されています。";
    const run = readerRun(`${text} ${text}`, [text, text]);
    const citation = buildClaimCitations(run, [directClaim(text)])[0]!;
    assert.equal(citation.exactText, text);
    assert.equal(citation.textFragmentUrl, undefined);
    assert.ok(citation.snapshotUrl.includes("start=0"));
  });
  it("uses verified prefix/suffix context for repeated source text", () => {
    const text = "公開時期は2027年春です。";
    const first = `第一の映画について。${text}字幕版の情報です。`;
    const second = `第二の映画について。${text}吹替版の情報です。`;
    const run = readerRun(`${first} ${second}`, [first, second]);
    const claims = [directClaim("公開時期の説明", { evidenceQuotes: { E1: text } })];
    const citation = buildClaimCitations(run, claims)[0]!;
    assert.ok(citation.prefix);
    assert.ok(citation.textFragmentUrl);
  });
  it("does not assume duplicate text is unique merely because context exists", () => {
    const phrase = "公開時期は2027年春です。";
    const repeated = `共通の説明です。${phrase}共通の後続です。`;
    const run = readerRun(`${repeated} ${repeated}`, [repeated, repeated]);
    const citation = buildClaimCitations(run, [directClaim("公開時期", { evidenceQuotes: { E1: phrase } })])[0]!;
    assert.ok(citation.prefix);
    assert.equal(citation.textFragmentUrl, undefined);
  });
  it("addresses the occurrence inside the captured excerpt, not an earlier duplicate", () => {
    const phrase = "保存期間は30日です。";
    const block = `${phrase} 前の話は終わりです。次の仕様では${phrase}重要な補足です。`;
    const run = readerRun(block);
    run.evidence[0]!.quote = `…次の仕様では${phrase}重要な補足です。`;
    const citation = buildClaimCitations(run, [directClaim(phrase, { evidenceQuotes: { E1: phrase } })])[0]!;
    const url = new URL(citation.snapshotUrl, "https://example.com/");
    assert.equal(Number(url.searchParams.get("start")), block.lastIndexOf(phrase));
  });
  it("supports legacy runs with missing or inconsistent segment metadata", () => {
    const run = readerRun("日本語の文章は装飾タグの前後にも空白がありません。", ["日本語の 文章は 装飾タグの前後にも空白がありません。"]);
    const claim = directClaim(run.evidence[0]!.quote);
    assert.ok(buildClaimCitations(run, [claim])[0]?.exactText);
    assert.equal(buildClaimCitations(run, [claim])[0]?.textFragmentUrl, undefined);
    delete run.sources[0]!.blocks[0]!.segments;
    assert.ok(buildClaimCitations(run, [claim])[0]?.textFragmentUrl);
  });
  it("avoids external links that start in the middle of an English word", () => {
    const run = readerRun("Internationalization improves accessibility.");
    const citation = buildClaimCitations(run, [directClaim("説明", { evidenceQuotes: { E1: "nationalization improves" } })])[0]!;
    assert.ok(citation.exactText);
    assert.equal(citation.textFragmentUrl, undefined);
  });
  it("retains ordinary anchors while replacing stale text directives", () => {
    const url = createTextFragmentUrl("https://example.com/page#section:~:text=old", "exact-text, please");
    assert.ok(url.includes("#section:~:text=exact%2Dtext%2C%20please"));
    assert.equal(url.split(":~:").length, 2);
  });
  it("deduplicates before the four-block per-source limit", () => {
    const run = readerRun();
    const duplicate = "Evidence marker evidence marker evidence marker repeated paragraph.";
    run.sources[0]!.blocks = [
      ...Array.from({ length: 5 }, (_, n) => ({ id: `D${n}`, tag: "p", text: duplicate })),
      ...Array.from({ length: 3 }, (_, n) => ({ id: `U${n}`, tag: "p", text: `Evidence marker distinct information number ${n}.` }))
    ];
    assert.equal(rankEvidence("evidence marker", run.sources, 10).length, 4);
  });
});

describe("original-text offsets", () => {
  it("preserves Unicode, NBSP, repeated whitespace, and combining accents", () => {
    const text = "🧪前 ＡＰＩ\u00a0\n\t保持 Cafe\u0301 ｶﾞ 後";
    const range = findTextRange(text, "API 保持 Café ガ")!;
    assert.ok(range);
    assert.equal(text.slice(range.start, range.end), "ＡＰＩ\u00a0\n\t保持 Cafe\u0301 ｶﾞ");
  });
  it("ignores invisible layout characters, but not ordinary word spaces or numbers", () => {
    assert.ok(findTextRange("re\u00adten\u200btion period", "retention period"));
    assert.equal(findTextRange("not allowed", "notallowed"), undefined);
    assert.equal(findTextRange("30 days", "300 days"), undefined);
    assert.equal(findTextRange("anything", ""), undefined);
  });
});
