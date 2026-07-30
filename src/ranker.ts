import type { EvidenceItem, SourceBlock, SourceRecord } from "./types.js";
import { clip, normalizeWhitespace } from "./utils.js";

const STOP_WORDS = new Set([
  "about",
  "after",
  "also",
  "and",
  "are",
  "from",
  "have",
  "into",
  "that",
  "the",
  "their",
  "this",
  "with",
  "what",
  "when",
  "where",
  "which",
  "will",
  "から",
  "こと",
  "これ",
  "して",
  "その",
  "ため",
  "です",
  "ます",
  "もの"
]);

function cjkNgrams(sequence: string): string[] {
  const characters = [...sequence];
  if (characters.length <= 2) {
    return sequence ? [sequence] : [];
  }

  const grams: string[] = [];
  for (let index = 0; index < characters.length - 1; index += 1) {
    grams.push(`${characters[index]}${characters[index + 1]}`);
  }
  return grams;
}

export function tokenize(value: string): string[] {
  const normalized = value.normalize("NFKC").toLowerCase();
  const tokens: string[] = [];

  for (const match of normalized.matchAll(/[\p{Script=Latin}\p{N}_-]{2,}/gu)) {
    const token = match[0];
    if (!STOP_WORDS.has(token)) {
      tokens.push(token);
    }
  }
  for (const match of normalized.matchAll(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu
  )) {
    tokens.push(...cjkNgrams(match[0]).filter((token) => !STOP_WORDS.has(token)));
  }

  return [...new Set(tokens)];
}

function scoreBlock(block: SourceBlock, queryTokens: string[]): number {
  if (queryTokens.length === 0) {
    return 1;
  }

  const haystack = `${block.heading ?? ""} ${block.text}`.normalize("NFKC").toLowerCase();
  let matches = 0;
  let frequency = 0;

  for (const token of queryTokens) {
    let position = haystack.indexOf(token);
    if (position < 0) {
      continue;
    }

    matches += 1;
    while (position >= 0) {
      frequency += 1;
      position = haystack.indexOf(token, position + token.length);
    }
  }

  const coverage = matches / queryTokens.length;
  const headingBoost =
    block.heading &&
    queryTokens.some((token) => block.heading?.normalize("NFKC").toLowerCase().includes(token))
      ? 1.5
      : 0;
  const tagBoost = /^h[1-6]$/u.test(block.tag) ? 0.4 : 0;
  return coverage * 8 + Math.log1p(frequency) + headingBoost + tagBoost;
}

function relevantQuote(text: string, queryTokens: string[], maximum = 900): string {
  const normalized = normalizeWhitespace(text);
  if (normalized.length <= maximum) {
    return normalized;
  }

  const lowered = normalized.normalize("NFKC").toLowerCase();
  const positions = queryTokens
    .map((token) => lowered.indexOf(token))
    .filter((position) => position >= 0);
  const center = positions.length > 0 ? Math.min(...positions) : 0;
  const start = Math.max(0, center - Math.floor(maximum * 0.3));
  const end = Math.min(normalized.length, start + maximum);
  return `${start > 0 ? "…" : ""}${normalized.slice(start, end).trim()}${
    end < normalized.length ? "…" : ""
  }`;
}

function encodeTextDirectivePart(value: string): string {
  return encodeURIComponent(value).replaceAll("-", "%2D");
}

export function createTextFragmentUrl(
  urlValue: string,
  exactValue: string,
  context: { prefix?: string; suffix?: string } = {}
): string {
  const url = new URL(urlValue);
  url.hash = "";
  const exact = normalizeWhitespace(exactValue).replace(/^…|…$/gu, "");
  const prefix = context.prefix ? normalizeWhitespace(context.prefix) : "";
  const suffix = context.suffix ? normalizeWhitespace(context.suffix) : "";
  const directive = [
    prefix ? `${encodeTextDirectivePart(prefix)}-,` : "",
    encodeTextDirectivePart(exact),
    suffix ? `,-${encodeTextDirectivePart(suffix)}` : ""
  ].join("");
  return `${url.toString()}#:~:text=${directive}`;
}

function markerText(block: SourceBlock, queryTokens: string[], quote: string): string {
  const candidates = (block.segments ?? [])
    .map((segment) => normalizeWhitespace(segment))
    .filter((segment) => segment.length >= 8 && segment.length <= 160)
    .filter((segment) => quote.includes(segment));
  if (candidates.length === 0) {
    return quote.length <= 160 ? quote : quote.slice(0, 120).trim();
  }
  return candidates.sort(
    (left, right) =>
      scoreBlock({ id: "", tag: "p", text: right }, queryTokens) -
      scoreBlock({ id: "", tag: "p", text: left }, queryTokens)
  )[0]!;
}

interface Candidate {
  source: SourceRecord;
  block: SourceBlock;
  blockIndex: number;
  score: number;
}

export function rankEvidence(
  question: string,
  sources: SourceRecord[],
  maximumEvidence: number
): EvidenceItem[] {
  const queryTokens = tokenize(question);
  const candidates: Candidate[] = [];

  for (const source of sources) {
    const sourceCandidates = source.blocks
      .map((block, blockIndex) => ({
        source,
        block,
        blockIndex,
        score: scoreBlock(block, queryTokens)
      }))
      .filter(({ block }) => block.text.length >= 20)
      .sort((left, right) => right.score - left.score)
      .slice(0, 4);
    candidates.push(...sourceCandidates);
  }

  const ranked = candidates
    .sort((left, right) => right.score - left.score)
    .filter(
      (candidate, index, all) =>
        all.findIndex(
          (other) =>
            other.source.id === candidate.source.id &&
            normalizeWhitespace(other.block.text).toLowerCase() ===
              normalizeWhitespace(candidate.block.text).toLowerCase()
        ) === index
    )
    .slice(0, Math.max(1, Math.min(maximumEvidence, 30)));

  return ranked.map(({ source, block, blockIndex, score }, index) => {
    const quote = relevantQuote(block.text, queryTokens);
    return {
      id: `E${index + 1}`,
      sourceId: source.id,
      blockId: block.id,
      sourceTitle: source.title,
      quote,
      before: clip(source.blocks[blockIndex - 1]?.text ?? "", 350),
      after: clip(source.blocks[blockIndex + 1]?.text ?? "", 350),
      ...(block.heading ? { heading: block.heading } : {}),
      originalUrl: source.finalUrl,
      textFragmentUrl: createTextFragmentUrl(
        source.finalUrl,
        markerText(block, queryTokens, quote)
      ),
      snapshotFile: source.snapshotFile,
      snapshotAnchor: block.id,
      score: Number(score.toFixed(3))
    };
  });
}
