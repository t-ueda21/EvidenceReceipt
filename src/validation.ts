import type { ClaimInput, EvidenceItem } from "./types.js";
import { findTextRange } from "./text-match.js";

/** Validate optional host-selected quotations, including CLI callers outside the MCP schema. */
export function validateEvidenceQuotes(claims: ClaimInput[], evidence: EvidenceItem[]): void {
  const byId = new Map(evidence.map((item) => [item.id, item]));
  claims.forEach((claim, index) => {
    if (claim.evidenceQuotes === undefined) return;
    if (!claim.evidenceQuotes || typeof claim.evidenceQuotes !== "object" || Array.isArray(claim.evidenceQuotes)) {
      throw new Error(`Claim ${index + 1}: evidenceQuotes must be an object keyed by evidence ID.`);
    }
    for (const [id, text] of Object.entries(claim.evidenceQuotes)) {
      if (!claim.evidenceIds.includes(id)) {
        throw new Error(`Claim ${index + 1}: evidenceQuotes.${id} is not a cited evidence ID.`);
      }
      if (typeof text !== "string" || [...text.trim()].length < 8 || [...text.trim()].length > 150) {
        throw new Error(`Claim ${index + 1}: evidenceQuotes.${id} must contain 8–150 characters.`);
      }
      const excerpt = byId.get(id)?.quote.replace(/^…|…$/gu, "") ?? "";
      const range = findTextRange(excerpt, text.trim());
      if (!range || [...excerpt.slice(range.start, range.end)].length > 150) {
        throw new Error(`Claim ${index + 1}: evidenceQuotes.${id} must be a verbatim selection from the captured excerpt. Do not translate or invent quote text.`);
      }
    }
  });
}
