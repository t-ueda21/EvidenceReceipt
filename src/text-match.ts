/** A whitespace/Unicode tolerant lookup that returns offsets in the ORIGINAL text.
 * It never deletes ordinary spaces or changes case, numbers, or punctuation.
 * Shared by report rendering and the offline snapshot, not a semantic matcher.
 */
export function findTextRange(text: string, needle: string): { start: number; end: number } | undefined {
  if (!needle.trim()) return undefined;
  const exact = text.indexOf(needle);
  if (exact >= 0) return { start: exact, end: exact + needle.length };

  function indexed(value: string): { value: string; starts: number[]; ends: number[] } {
    let normalized = "";
    const starts: number[] = [];
    const ends: number[] = [];
    // Graphemes keep combining accents and half-width kana aligned with their base.
    let offset = 0;
    const segments = typeof Intl.Segmenter === "function"
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)
      : Array.from(value, (segment) => {
          const part = { segment, index: offset };
          offset += segment.length;
          return part;
        });
    for (const part of segments) {
      for (const character of part.segment.normalize("NFKC")) {
        if (/[\u00ad\u200b\ufeff]/u.test(character)) continue;
        const next = /\s/u.test(character) ? " " : character;
        if (next === " " && normalized.endsWith(" ")) {
          ends[ends.length - 1] = part.index + part.segment.length;
          continue;
        }
        normalized += next;
        // JS indexes strings in UTF-16 code units, including surrogate pairs.
        for (let unit = 0; unit < next.length; unit += 1) {
          starts.push(part.index);
          ends.push(part.index + part.segment.length);
        }
      }
    }
    return { value: normalized, starts, ends };
  }

  const source = indexed(text);
  const target = indexed(needle).value.trim();
  if (!target) return undefined;
  const index = source.value.indexOf(target);
  if (index < 0) return undefined;
  return { start: source.starts[index]!, end: source.ends[index + target.length - 1]! };
}
