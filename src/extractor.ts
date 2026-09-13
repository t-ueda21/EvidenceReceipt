import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";

import type { ExtractedPage, FetchedPage, SourceBlock } from "./types.js";
import { normalizeWhitespace } from "./utils.js";

const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,td,th,dt,dd,caption";
const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);
const SEGMENT_BOUNDARIES = new Set([
  "BR", "DIV", "P", "LI", "BLOCKQUOTE", "PRE", "TD", "TH", "DT", "DD",
  "H1", "H2", "H3", "H4", "H5", "H6", "SECTION", "ARTICLE"
]);
const IGNORED_SEGMENT_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);

function segmentsFromElement(element: Element): string[] {
  const segments: string[] = [];
  let buffer = "";
  const flush = (): void => {
    const normalized = normalizeWhitespace(buffer);
    // Short runs and repeated runs are part of the original text too.
    if (normalized) segments.push(normalized);
    buffer = "";
  };
  const visit = (node: Node): void => {
    if (node.nodeType === node.TEXT_NODE) {
      // Inline markup does NOT introduce whitespace (日<strong>本</strong>語).
      buffer += node.textContent ?? "";
      return;
    }
    if (!(node instanceof element.ownerDocument.defaultView!.Element)) return;
    if (IGNORED_SEGMENT_TAGS.has(node.tagName)) return;
    const boundary = SEGMENT_BOUNDARIES.has(node.tagName);
    if (boundary) flush();
    for (const child of node.childNodes) visit(child);
    if (boundary) flush();
  };
  for (const child of element.childNodes) visit(child);
  flush();
  return segments;
}

function blocksFromDocument(document: Document): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  const seen = new Set<string>();
  let currentHeading: string | undefined;
  for (const element of document.querySelectorAll(BLOCK_SELECTOR)) {
    const segments = segmentsFromElement(element);
    // Quotes, segments, and safe snapshots must use the same canonical text.
    const text = normalizeWhitespace(segments.join(" "));
    if (!text) continue;
    if (HEADING_TAGS.has(element.tagName)) currentHeading = text;
    if (text.length < 12 && !HEADING_TAGS.has(element.tagName)) continue;
    const duplicateKey = `${element.tagName}:${text}`;
    if (seen.has(duplicateKey)) continue;
    seen.add(duplicateKey);
    blocks.push({
      id: `B${blocks.length + 1}`,
      tag: element.tagName.toLowerCase(),
      text,
      ...(currentHeading && !HEADING_TAGS.has(element.tagName) ? { heading: currentHeading } : {}),
      ...(segments.length > 0 ? { segments } : {})
    });
  }
  return blocks;
}

function plainTextPage(page: FetchedPage): ExtractedPage {
  const text = normalizeWhitespace(page.html);
  return {
    title: new URL(page.finalUrl).hostname,
    blocks: text ? [{ id: "B1", tag: "p", text }] : [],
    text
  };
}

export function extractPage(page: FetchedPage): ExtractedPage {
  if (page.contentType.toLowerCase().startsWith("text/plain")) return plainTextPage(page);
  const dom = new JSDOM(page.html, { url: page.finalUrl });
  const document = dom.window.document;
  // These nodes are not evidence and must not leak into textContent fallbacks.
  document.querySelectorAll("script,style,noscript,template,[hidden],[aria-hidden='true']")
    .forEach((element) => element.remove());
  const readability = new Readability(document.cloneNode(true) as Document).parse();
  let workingDocument = document;
  let readableDom: JSDOM | undefined;
  if (readability?.content) {
    readableDom = new JSDOM(readability.content, { url: page.finalUrl });
    workingDocument = readableDom.window.document;
  }
  let blocks = blocksFromDocument(workingDocument);
  if (blocks.length === 0) blocks = blocksFromDocument(document);
  const title = normalizeWhitespace(readability?.title ?? "") ||
    normalizeWhitespace(document.title) || new URL(page.finalUrl).hostname;
  const text = blocks.map(({ text: blockText }) => blockText).join("\n\n");
  readableDom?.window.close();
  dom.window.close();
  return { title, blocks, text };
}
