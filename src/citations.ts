import { createTextFragmentUrl, tokenize } from "./ranker.js";
import { findTextRange } from "./text-match.js";
import type { ClaimCitation, ClaimInput, EvidenceItem, RunRecord, SourceBlock, SourceRecord } from "./types.js";
import { normalizeWhitespace } from "./utils.js";

const MIN_MARKER_LENGTH = 8;
const MAX_MARKER_LENGTH = 150;
const MIN_MATCH_SCORE = 0.16;
const isWord = (value: string | undefined): boolean => /[\p{Script=Latin}\p{N}_]/u.test(value ?? "");

interface MarkerCandidate {
  exactText: string;
  segment: string;
  score: number;
  method: "lexical" | "provided";
}

function markerScore(claim: string, candidate: string): number {
  const claimTokens = new Set(tokenize(claim));
  const candidateTokens = new Set(tokenize(candidate));
  if (claimTokens.size === 0 || candidateTokens.size === 0) return 0;
  let shared = 0;
  for (const token of claimTokens) if (candidateTokens.has(token)) shared += 1;
  const normalizedClaim = normalizeWhitespace(claim).normalize("NFKC").toLowerCase();
  const normalizedCandidate = normalizeWhitespace(candidate).normalize("NFKC").toLowerCase();
  return shared / claimTokens.size * 0.65 + shared / candidateTokens.size * 0.25 +
    (normalizedClaim.includes(normalizedCandidate) ? 0.45 : 0);
}

function windows(text: string): string[] {
  const characters = [...text];
  if (characters.length <= MAX_MARKER_LENGTH) return [text];
  const result: string[] = [];
  for (let offset = 0; offset < characters.length; offset += 70) {
    let start = offset;
    let end = Math.min(start + MAX_MARKER_LENGTH, characters.length);
    // Text fragments must not start/end in the middle of an English word.
    while (start < end && isWord(characters[start - 1]) && isWord(characters[start])) start += 1;
    while (end > start && isWord(characters[end - 1]) && isWord(characters[end])) end -= 1;
    const value = characters.slice(start, end).join("").trim();
    if ([...value].length >= MIN_MARKER_LENGTH) result.push(value);
  }
  return result;
}

function markerCandidates(claim: ClaimInput, evidence: EvidenceItem, block: SourceBlock): MarkerCandidate[] {
  const quote = normalizeWhitespace(evidence.quote.replace(/^…|…$/gu, ""));
  const blockText = normalizeWhitespace(block.text);
  const quoteRange = findTextRange(blockText, quote);
  if (!quoteRange) return [];
  const segments = (block.segments?.length ? block.segments : [blockText]).map(normalizeWhitespace);
  const supplied = claim.evidenceQuotes?.[evidence.id];
  if (supplied) {
    const range = findTextRange(quote, supplied);
    if (range) {
      const exactText = quote.slice(range.start, range.end);
      if ([...exactText].length >= MIN_MARKER_LENGTH && [...exactText].length <= MAX_MARKER_LENGTH) {
        return [{ exactText, segment: segments.find((s) => s.includes(exactText)) ?? quote,
          score: markerScore(claim.text, exactText), method: "provided" }];
      }
    }
  }
  const visible: Array<{ text: string; segment: string }> = [];
  for (const segment of segments) {
    let offset = blockText.indexOf(segment);
    while (segment && offset >= 0) {
      const start = Math.max(offset, quoteRange.start);
      const end = Math.min(offset + segment.length, quoteRange.end);
      if (end > start) visible.push({ text: blockText.slice(start, end), segment });
      offset = blockText.indexOf(segment, offset + segment.length);
    }
  }
  // Old runs can contain incorrect segment whitespace. The stored quote is still usable
  // locally; an external link is issued only when the candidate exists in source segments.
  if (visible.length === 0) visible.push({ text: quote, segment: quote });
  const candidates = visible.flatMap(({ text, segment }) => {
    const sentences = text.split(/(?<=[。！？!?])\s*|(?<=\.)\s+(?=[A-Z0-9"“])/u);
    return sentences.flatMap(windows).map((exactText) => ({
      exactText: exactText.trim(), segment, score: markerScore(claim.text, exactText), method: "lexical" as const
    }));
  }).filter(({ exactText }) => [...exactText].length >= MIN_MARKER_LENGTH && quote.includes(exactText));
  return candidates.sort((a, b) => b.score - a.score);
}

function occurrences(source: SourceRecord, exact: string, context: { prefix?: string; suffix?: string } = {}): number {
  let count = 0;
  for (const block of source.blocks) {
    for (const raw of block.segments?.length ? block.segments : [block.text]) {
      const segment = normalizeWhitespace(raw).toLowerCase();
      const needle = exact.toLowerCase();
      let position = segment.indexOf(needle);
      while (position >= 0) {
        const before = segment.slice(0, position).trimEnd();
        const after = segment.slice(position + needle.length).trimStart();
        const bounded = !(isWord(segment[position - 1]) && isWord(needle[0])) &&
          !(isWord(needle.at(-1)) && isWord(segment[position + needle.length]));
        if (bounded && (!context.prefix || before.endsWith(context.prefix.toLowerCase())) &&
          (!context.suffix || after.startsWith(context.suffix.toLowerCase()))) count += 1;
        position = segment.indexOf(needle, position + needle.length);
      }
    }
  }
  return count;
}

function contextAround(segment: string, exact: string): { prefix?: string; suffix?: string } {
  const index = segment.indexOf(exact);
  if (index < 0) return {};
  const before = [...segment.slice(0, index).trimEnd()];
  const after = [...segment.slice(index + exact.length).trimStart()];
  let start = Math.max(0, before.length - 48);
  let end = Math.min(48, after.length);
  while (start < before.length && isWord(before[start - 1]) && isWord(before[start])) start += 1;
  while (end > 0 && isWord(after[end - 1]) && isWord(after[end])) end -= 1;
  const prefix = before.slice(start).join("").trim();
  const suffix = after.slice(0, end).join("").trim();
  return { ...(prefix.length >= 4 ? { prefix } : {}), ...(suffix.length >= 4 ? { suffix } : {}) };
}

function snapshotUrl(evidence: EvidenceItem, exactText?: string, block?: SourceBlock): string {
  const anchor = `#${encodeURIComponent(evidence.snapshotAnchor)}`;
  if (!exactText) return `${evidence.snapshotFile}${anchor}`;
  const parameters = new URLSearchParams({ block: evidence.snapshotAnchor, text: exactText });
  if (block) {
    const excerpt = findTextRange(block.text, evidence.quote.replace(/^…|…$/gu, ""));
    const selection = excerpt ? findTextRange(block.text.slice(excerpt.start, excerpt.end), exactText) : undefined;
    if (excerpt && selection) parameters.set("start", String(excerpt.start + selection.start));
  }
  // The anchor also works with JavaScript disabled and with old saved snapshots.
  return `${evidence.snapshotFile}?${parameters.toString()}${anchor}`;
}

export function buildClaimCitations(run: RunRecord, claims: ClaimInput[]): ClaimCitation[] {
  const evidenceById = new Map(run.evidence.map((evidence) => [evidence.id, evidence]));
  const sourceById = new Map(run.sources.map((source) => [source.id, source]));
  const citations: ClaimCitation[] = [];
  claims.forEach((claim, claimIndex) => {
    for (const evidenceId of claim.evidenceIds) {
      const evidence = evidenceById.get(evidenceId);
      const source = evidence ? sourceById.get(evidence.sourceId) : undefined;
      const block = source?.blocks.find(({ id }) => id === evidence?.blockId);
      if (!evidence || !source || !block) continue;
      // Reuse the BEST matching text. Do not choose a weaker match just for uniqueness.
      const candidate = markerCandidates(claim, evidence, block).find(({ score, method }) =>
        method === "provided" || score >= MIN_MATCH_SCORE);
      if (!candidate) {
        citations.push({ claimIndex, evidenceId, matchScore: 0, snapshotUrl: snapshotUrl(evidence) });
        continue;
      }
      const count = occurrences(source, candidate.exactText);
      const context = count > 1 ? contextAround(candidate.segment, candidate.exactText) : {};
      const canLink = count === 1 || (count > 1 && Boolean(context.prefix || context.suffix) &&
        occurrences(source, candidate.exactText, context) === 1);
      citations.push({
        claimIndex, evidenceId, exactText: candidate.exactText, ...context,
        ...(canLink ? { textFragmentUrl: createTextFragmentUrl(source.finalUrl, candidate.exactText, context) } : {}),
        snapshotUrl: snapshotUrl(evidence, candidate.exactText, block),
        matchScore: Number(candidate.score.toFixed(3)), matchMethod: candidate.method
      });
    }
  });
  return citations;
}
