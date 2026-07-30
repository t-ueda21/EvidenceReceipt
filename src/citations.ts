import { createTextFragmentUrl, tokenize } from "./ranker.js";
import type {
  ClaimCitation,
  ClaimInput,
  EvidenceItem,
  RunRecord,
  SourceBlock,
  SourceRecord
} from "./types.js";
import { normalizeWhitespace } from "./utils.js";

const MIN_MARKER_LENGTH = 8;
const MAX_MARKER_LENGTH = 150;
const MIN_MATCH_SCORE = 0.16;

interface MarkerCandidate {
  exactText: string;
  segment: string;
  score: number;
}

function characterSlice(value: string, start: number, end?: number): string {
  return [...value].slice(start, end).join("");
}

function characterLength(value: string): number {
  return [...value].length;
}

function sentenceCandidates(segment: string): string[] {
  const normalized = normalizeWhitespace(segment);
  const sentences =
    normalized.match(/[^。！？!?]+(?:[。！？!?]+|$)/gu)?.map(normalizeWhitespace) ?? [];
  return sentences.length > 0 ? sentences : [normalized];
}

function bestWindow(text: string, claim: string): string {
  if (characterLength(text) <= MAX_MARKER_LENGTH) {
    return text;
  }

  const lowered = text.normalize("NFKC").toLowerCase();
  const positions = tokenize(claim)
    .map((token) => lowered.indexOf(token))
    .filter((position) => position >= 0);
  const center = positions.length > 0 ? Math.min(...positions) : 0;
  const characters = [...text];
  const start = Math.max(0, Math.min(center - 30, characters.length - MAX_MARKER_LENGTH));
  return characterSlice(text, start, start + MAX_MARKER_LENGTH).trim();
}

function markerScore(claim: string, candidate: string): number {
  const claimTokens = new Set(tokenize(claim));
  const candidateTokens = new Set(tokenize(candidate));
  if (claimTokens.size === 0 || candidateTokens.size === 0) {
    return 0;
  }

  let shared = 0;
  for (const token of claimTokens) {
    if (candidateTokens.has(token)) {
      shared += 1;
    }
  }
  const recall = shared / claimTokens.size;
  const precision = shared / candidateTokens.size;
  const normalizedClaim = normalizeWhitespace(claim).normalize("NFKC").toLowerCase();
  const normalizedCandidate = normalizeWhitespace(candidate).normalize("NFKC").toLowerCase();
  const exactBonus = normalizedClaim.includes(normalizedCandidate) ? 0.45 : 0;
  return recall * 0.65 + precision * 0.25 + exactBonus;
}

function blockSegments(block: SourceBlock): string[] {
  const rawSegments = block.segments?.length ? block.segments : [block.text];
  const candidates = rawSegments.flatMap((segment) => sentenceCandidates(segment));
  return [
    ...new Set(
      candidates
        .map(normalizeWhitespace)
        .filter((segment) => characterLength(segment) >= MIN_MARKER_LENGTH)
    )
  ];
}

function markerCandidates(
  claim: ClaimInput,
  evidence: EvidenceItem,
  block: SourceBlock
): MarkerCandidate[] {
  const quote = evidence.quote.replace(/^…|…$/gu, "");
  return blockSegments(block)
    .filter((segment) => quote.includes(segment) || segment.includes(quote))
    .map((segment) => {
      // Never create a marker from text outside the excerpt that the host model saw.
      const visibleSegment = quote.includes(segment) ? segment : quote;
      const exactText = bestWindow(visibleSegment, claim.text);
      return {
        exactText,
        segment: visibleSegment,
        score: markerScore(claim.text, exactText)
      };
    })
    .filter(({ exactText }) => characterLength(exactText) <= MAX_MARKER_LENGTH)
    .sort((left, right) => right.score - left.score);
}

function countOccurrences(source: SourceRecord, exactText: string): number {
  let count = 0;
  for (const block of source.blocks) {
    for (const segment of block.segments?.length ? block.segments : [block.text]) {
      let position = normalizeWhitespace(segment).indexOf(exactText);
      while (position >= 0) {
        count += 1;
        position = normalizeWhitespace(segment).indexOf(
          exactText,
          position + exactText.length
        );
      }
    }
  }
  return count;
}

function contextAround(
  segment: string,
  exactText: string
): { prefix?: string; suffix?: string } {
  const index = segment.indexOf(exactText);
  if (index < 0) {
    return {};
  }

  const prefix = characterSlice(segment.slice(0, index), -24).trim();
  const suffix = characterSlice(segment.slice(index + exactText.length), 0, 24).trim();
  return {
    ...(characterLength(prefix) >= 4 ? { prefix } : {}),
    ...(characterLength(suffix) >= 4 ? { suffix } : {})
  };
}

function snapshotUrl(evidence: EvidenceItem, exactText?: string): string {
  if (!exactText) {
    return `${evidence.snapshotFile}#${encodeURIComponent(evidence.snapshotAnchor)}`;
  }
  const parameters = new URLSearchParams({
    block: evidence.snapshotAnchor,
    text: exactText
  });
  return `${evidence.snapshotFile}?${parameters.toString()}`;
}

function chooseMarker(
  claim: ClaimInput,
  evidence: EvidenceItem,
  block: SourceBlock,
  source: SourceRecord,
  usedMarkers: Set<string>
): Omit<ClaimCitation, "claimIndex" | "evidenceId" | "snapshotUrl"> & {
  snapshotUrl: string;
} {
  const candidates = markerCandidates(claim, evidence, block);
  const uniqueCandidate = candidates.find(
    ({ exactText, score }) =>
      score >= MIN_MATCH_SCORE && !usedMarkers.has(normalizeWhitespace(exactText))
  );
  const candidate =
    uniqueCandidate ?? candidates.find(({ score }) => score >= MIN_MATCH_SCORE);

  if (!candidate) {
    return {
      matchScore: 0,
      snapshotUrl: snapshotUrl(evidence)
    };
  }

  const key = normalizeWhitespace(candidate.exactText);
  usedMarkers.add(key);
  const occurrenceCount = countOccurrences(source, candidate.exactText);
  const context =
    occurrenceCount > 1 ? contextAround(candidate.segment, candidate.exactText) : {};
  const canLinkExternally =
    occurrenceCount > 0 &&
    (occurrenceCount === 1 || Boolean(context.prefix || context.suffix));

  return {
    exactText: candidate.exactText,
    ...(context.prefix ? { prefix: context.prefix } : {}),
    ...(context.suffix ? { suffix: context.suffix } : {}),
    ...(canLinkExternally
      ? {
          textFragmentUrl: createTextFragmentUrl(
            source.finalUrl,
            candidate.exactText,
            context
          )
        }
      : {}),
    snapshotUrl: snapshotUrl(evidence, candidate.exactText),
    matchScore: Number(candidate.score.toFixed(3))
  };
}

export function buildClaimCitations(
  run: RunRecord,
  claims: ClaimInput[]
): ClaimCitation[] {
  const evidenceById = new Map(
    run.evidence.map((evidence) => [evidence.id, evidence])
  );
  const sourceById = new Map(run.sources.map((source) => [source.id, source]));
  const usedMarkersByEvidence = new Map<string, Set<string>>();
  const citations: ClaimCitation[] = [];

  claims.forEach((claim, claimIndex) => {
    for (const evidenceId of claim.evidenceIds) {
      const evidence = evidenceById.get(evidenceId);
      const source = evidence ? sourceById.get(evidence.sourceId) : undefined;
      const block = source?.blocks.find(({ id }) => id === evidence?.blockId);
      if (!evidence || !source || !block) {
        continue;
      }

      const usedMarkers = usedMarkersByEvidence.get(evidenceId) ?? new Set<string>();
      usedMarkersByEvidence.set(evidenceId, usedMarkers);
      citations.push({
        claimIndex,
        evidenceId,
        ...chooseMarker(claim, evidence, block, source, usedMarkers)
      });
    }
  });

  return citations;
}
