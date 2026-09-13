import type { SourceRecord } from "./types.js";
import { findTextRange } from "./text-match.js";
import { escapeHtml } from "./utils.js";

/** Only our own code and escaped text are saved. Captured page scripts are never replayed. */
export function renderSourceSnapshot(source: SourceRecord): string {
  const blocks = source.blocks.map(({ id, tag, text, heading }) => {
    const safeTag = /^h[1-6]$/u.test(tag) ? tag : tag === "pre" ? "pre" : "p";
    return `<${safeTag} id="${escapeHtml(id)}" data-source-block${heading ? ` data-heading="${escapeHtml(heading)}"` : ""}>${escapeHtml(text)}</${safeTag}>`;
  }).join("\n");
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(source.title)} - EvidenceReceipt snapshot</title>
  <style>
    :root { color-scheme:light; font-family:system-ui,"Yu Gothic UI",sans-serif; color:#17243b; background:#fff; }
    * { box-sizing:border-box; }
    body { max-width:900px; margin:0 auto; padding:24px 24px 80px; line-height:1.85; }
    header { border-bottom:1px solid #cbd5e1; margin-bottom:24px; padding-bottom:16px; }
    h1 { font-size:1.4rem; line-height:1.5; }
    a { color:#123e91; overflow-wrap:anywhere; }
    [data-source-block] { border-radius:6px; padding:8px 12px; scroll-margin-top:100px; overflow-wrap:anywhere; }
    :target,.block-target { background:#fff4d0; color:#392a00; outline:2px solid #a87915; }
    mark.citation-target { background:#ffe38d; color:#201b00; border-radius:2px; outline:2px solid #a87915; }
    .meta { color:#526175; font-size:.85rem; }
    #marker-status { position:sticky; top:0; background:#edf3ff; border:1px solid #c0d0ec; padding:10px 14px; z-index:1; }
    pre { overflow-x:auto; white-space:pre-wrap; }
    @media print { #marker-status { position:static; } }
  </style>
</head>
<body>
  <header>
    <a href="../report.html">← レポートに戻る</a>
    <h1>${escapeHtml(source.title)}</h1>
    <a href="${escapeHtml(source.finalUrl)}" target="_blank" rel="noopener noreferrer">元ページを開く ↗</a>
    <p class="meta">取得日時: ${escapeHtml(source.retrievedAt)} / 保存形式: 安全化した本文スナップショット</p>
  </header>
  <p id="marker-status" role="status">取得時点の本文。色付きの箇所は引用位置で、主張の正しさを保証するものではありません。</p>
  <main>${blocks}</main>
  <script>
    const findTextRange = ${findTextRange.toString()};
    function showCitation() {
      document.querySelectorAll('mark.citation-target').forEach(mark => mark.replaceWith(document.createTextNode(mark.textContent || '')));
      document.querySelectorAll('.block-target').forEach(block => block.classList.remove('block-target'));
      const parameters = new URLSearchParams(location.search);
      let anchor = '';
      try { anchor = decodeURIComponent(location.hash.slice(1)); } catch {}
      const blockId = parameters.get('block') || anchor;
      const exactText = parameters.get('text');
      const status = document.getElementById('marker-status');
      if (!blockId) return;
      const block = document.getElementById(blockId);
      if (!block || !block.hasAttribute('data-source-block')) {
        status.textContent = '指定された引用位置が見つかりません。下の保存本文を確認してください。';
        return;
      }
      const original = block.textContent || '';
      const startValue = parameters.get('start');
      const start = startValue === null ? undefined : Number(startValue);
      let range;
      if (exactText && start === undefined) range = findTextRange(original, exactText);
      else if (exactText && Number.isSafeInteger(start) && start >= 0 && start < original.length) {
        const found = findTextRange(original.slice(start), exactText);
        if (found && found.start === 0) range = { start, end:start + found.end };
      }
      if (range) {
        const marker = document.createElement('mark');
        marker.className = 'citation-target';
        marker.textContent = original.slice(range.start, range.end);
        block.replaceChildren(document.createTextNode(original.slice(0, range.start)), marker,
          document.createTextNode(original.slice(range.end)));
        status.textContent = '引用位置を表示しています。前後の文脈も含めて確認してください。';
        if (marker.scrollIntoView) marker.scrollIntoView({ block:'center' });
      } else {
        block.classList.add('block-target');
        status.textContent = exactText
          ? '指定の文字列を完全には照合できないため、引用元の段落全体を表示しています。'
          : '細かい対応箇所は未特定です。引用元の段落全体を表示しています。';
        if (block.scrollIntoView) block.scrollIntoView({ block:'center' });
      }
    }
    showCitation();
    addEventListener('hashchange', showCitation);
    addEventListener('popstate', showCitation);
  </script>
</body>
</html>`;
}
