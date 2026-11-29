import type { ClaimCitation, ClaimInput, EvidenceItem, RunRecord } from "./types.js";
import { findTextRange } from "./text-match.js";
import { assertNever, escapeHtml } from "./utils.js";

function claimTypeLabel(type: ClaimInput["type"]): string {
  switch (type) {
    case "direct": return "原文が直接記載";
    case "synthesis": return "複数根拠の統合";
    case "inference": return "AIの推論";
    case "unsupported": return "根拠不足";
    default: return assertNever(type);
  }
}

function shorten(text: string, maximum: number): string {
  const characters = [...text.trim()];
  return characters.length <= maximum ? text.trim() : `${characters.slice(0, maximum).join("").trimEnd()}…`;
}

function preview(text: string, maximum = 105): string {
  const first = text.match(/^.*?[。！？!?](?:\s|$)|^.*?。/su)?.[0]?.trim();
  return shorten(first || text, maximum);
}

function webUrl(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "#";
  } catch { return "#"; }
}

function snapshotLink(value: string): string {
  return /^sources\/[A-Za-z0-9_-]+\.html(?:[?#].*)?$/u.test(value) ? value : "#";
}

function domain(value: string): string {
  try { return new URL(value).hostname; } catch { return "取得済みソース"; }
}

function quoteView(quote: string, exact?: string): { html: string; clipped: boolean } {
  const range = exact ? findTextRange(quote, exact) : undefined;
  if (!range) {
    const text = shorten(quote, 230);
    return { html: escapeHtml(text), clipped: text !== quote.trim() };
  }
  const before = [...quote.slice(0, range.start)];
  const after = [...quote.slice(range.end)];
  const leading = before.slice(-65).join("");
  const trailing = after.slice(0, 80).join("");
  return {
    html: `${before.length > 65 ? "…" : ""}${escapeHtml(leading)}<mark>${escapeHtml(quote.slice(range.start, range.end))}</mark>${escapeHtml(trailing)}${after.length > 80 ? "…" : ""}`,
    clipped: before.length > 65 || after.length > 80
  };
}

function evidenceCard(evidence: EvidenceItem, citation: ClaimCitation | undefined): string {
  const view = quoteView(evidence.quote, citation?.exactText);
  const matched = Boolean(citation?.exactText && findTextRange(evidence.quote, citation.exactText));
  const snapshot = snapshotLink(citation?.snapshotUrl ??
    `${evidence.snapshotFile}#${encodeURIComponent(evidence.snapshotAnchor)}`);
  const matchLabel = matched
    ? citation?.matchMethod === "provided" ? "AI指定の引用範囲" : "文字列の対応候補"
    : "段落で確認・細部は未特定";
  return `<article class="evidence-card">
    <div class="source-line"><span class="evidence-id">${escapeHtml(evidence.id)}</span>
      <span class="domain">${escapeHtml(domain(evidence.originalUrl))}</span>
      <span class="match-badge${matched ? "" : " warning"}">${matchLabel}</span></div>
    <h4 class="source-title">${escapeHtml(evidence.sourceTitle)}</h4>
    ${evidence.heading ? `<p class="source-section">${escapeHtml(evidence.heading)}</p>` : ""}
    <blockquote class="quote-preview">${view.html}</blockquote>
    ${view.clipped ? `<details class="full-quote"><summary>引用の全文を読む</summary><blockquote>${escapeHtml(evidence.quote)}</blockquote></details>` : ""}
    <div class="evidence-actions">
      <a class="button primary" href="${escapeHtml(snapshot)}" target="_blank" rel="noopener noreferrer" title="取得時点の保存版">${matched ? "保存版でマーカーを見る" : "保存版で段落を確認"} ↗</a>
      <a class="button" href="${escapeHtml(webUrl(citation?.textFragmentUrl ?? evidence.originalUrl))}" target="_blank" rel="noopener noreferrer">${citation?.textFragmentUrl ? "元ページの該当箇所を試す" : "元ページを開く"} ↗</a>
      <button type="button" class="button js-only" data-copy-quote>原文をコピー</button>
    </div>
    <div class="copy-fallback" hidden><label>原文を選択してコピー<textarea class="copy-text" readonly>${escapeHtml(evidence.quote)}</textarea></label></div>
    ${evidence.before || evidence.after ? `<details class="context-details"><summary>前後の文脈を読む</summary>${evidence.before ? `<p><strong>直前</strong><br>${escapeHtml(evidence.before)}</p>` : ""}${evidence.after ? `<p><strong>直後</strong><br>${escapeHtml(evidence.after)}</p>` : ""}</details>` : ""}
    <details class="url-details"><summary>出典URL</summary><a href="${escapeHtml(webUrl(evidence.originalUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(evidence.originalUrl)}</a></details>
  </article>`;
}

export function renderReceiptHtml(run: RunRecord, claims: ClaimInput[], citations: ClaimCitation[], title: string): string {
  const evidenceById = new Map(run.evidence.map((evidence) => [evidence.id, evidence]));
  const citationByPair = new Map(citations.map((citation) => [`${citation.claimIndex}:${citation.evidenceId}`, citation]));
  const needsReview = (claim: ClaimInput, index: number): boolean =>
    claim.type === "unsupported" || claim.type === "inference" || claim.evidenceIds.length === 0 ||
    claim.evidenceIds.some((id) => !citationByPair.get(`${index}:${id}`)?.exactText);
  const keyIndexes = claims.flatMap((claim, index) => claim.key ? [index] : []);
  const overviewIndexes = (keyIndexes.length ? keyIndexes : claims.map((_, index) => index)).slice(0, 3);
  const reviewCount = claims.filter(needsReview).length;
  const overview = overviewIndexes.map((index) => `<a class="takeaway" href="#claim-${index + 1}" data-select="${index}">
    <span class="type-pill type-${claims[index]!.type}">${claimTypeLabel(claims[index]!.type)}</span>
    <span class="takeaway-text">${escapeHtml(preview(claims[index]!.text))}</span>
    <span class="card-link">C${index + 1} の全文と根拠</span>
  </a>`).join("\n");
  const navigation = claims.map((claim, index) => `<a class="claim-link" href="#claim-${index + 1}" data-select="${index}" data-key="${Boolean(claim.key)}" data-type="${claim.type}" data-review="${needsReview(claim, index)}">
    <span class="nav-meta"><span class="claim-number">C${index + 1}</span>${claim.key ? '<span class="key-label">要点</span>' : ""}<span class="type-pill type-${claim.type}">${claimTypeLabel(claim.type)}</span></span>
    <span class="nav-copy">${escapeHtml(preview(claim.text, 90))}</span>
    <span class="nav-count">根拠 ${claim.evidenceIds.length}件${needsReview(claim, index) ? " ・要確認" : ""}</span>
  </a>`).join("\n");
  const mappings = claims.map((claim, index) => {
    const evidence = claim.evidenceIds.map((id) => evidenceById.get(id)).filter((item): item is EvidenceItem => Boolean(item));
    return `<article class="mapping" id="claim-${index + 1}" data-mapping="${index}" tabindex="-1" aria-labelledby="claim-title-${index + 1}">
      <header class="claim-head"><span class="section-label">C${index + 1}　AIの回答</span><span class="type-pill type-${claim.type}">${claimTypeLabel(claim.type)}</span></header>
      <h2 id="claim-title-${index + 1}" class="claim-copy" data-answer-claim="${index}">${escapeHtml(claim.text)}</h2>
      ${claim.type === "inference" ? '<p class="notice">ここはAIの解釈です。原文がこの結論を直接述べているとは限りません。</p>' : ""}
      <div class="evidence-heading"><h3>対応する根拠原文</h3><span>${evidence.length}件</span></div>
      ${evidence.length ? evidence.map((item) => evidenceCard(item, citationByPair.get(`${index}:${item.id}`))).join("\n") : '<div class="empty"><strong>この主張に結び付いた根拠はありません。</strong><p>根拠不足として、人間による追加確認が必要です。</p></div>'}
    </article>`;
  }).join("\n");
  const sources = run.sources.map((source) => `<li><a href="${escapeHtml(webUrl(source.finalUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a><span>${escapeHtml(domain(source.finalUrl))}</span><time datetime="${escapeHtml(source.retrievedAt)}">取得 ${escapeHtml(source.retrievedAt)}</time></li>`).join("\n");
  const failures = run.failures.length ? `<details class="failures"><summary>取得できなかったソース ${run.failures.length}件 — 未確認の範囲があります</summary><ul>${run.failures.map((failure) => `<li><a href="${escapeHtml(webUrl(failure.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(failure.url)}</a><p>${escapeHtml(failure.error)}</p></li>`).join("")}</ul></details>` : "";
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)} - EvidenceReceipt</title>
  <style>
    :root {
      color-scheme: light;
      --canvas: #eef3f1;
      --paper: #fff;
      --ink: #172a29;
      --muted: #4c615d;
      --line: #d0dcd7;
      --control: #819992;
      --accent: #096357;
      --accent-dark: #074c43;
      --accent-soft: #e1f1eb;
      --warning: #704713;
      --warning-soft: #fff2d9;
      --warning-line: #d8bc86;
      --quote: #f8f6ef;
      --heading-font: "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", Georgia, serif;
      font-family: "Yu Gothic UI", "Hiragino Sans", "Noto Sans CJK JP", system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--canvas); color: var(--ink); line-height: 1.65; }
    [hidden] { display: none !important; }
    a { color: var(--accent); }
    button, input, textarea { font: inherit; }
    :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
    button, summary { cursor: pointer; }
    .topbar { background: var(--paper); border-block: 4px solid var(--accent-dark); border-bottom-width: 1px; border-bottom-color: var(--line); }
    .topbar-inner, .page { width: min(100%, 76rem); margin-inline: auto; padding-inline: clamp(1rem, 4vw, 2.5rem); }
    .topbar-inner { display: flex; align-items: center; justify-content: space-between; gap: .75rem; padding-block: .6rem; }
    .brand { color: var(--accent-dark); font: 700 clamp(1.2rem, 2.6vw, 1.52rem)/1.15 Georgia, serif; }
    .page { padding-block: clamp(1.5rem, 4vw, 3rem) 4rem; }
    .report-intro { margin-bottom: 1.75rem; }
    .section-label { color: var(--muted); font-size: .8125rem; font-weight: 700; }
    h1 { max-width: 32ch; margin: 0 0 .75rem; font: 700 clamp(1.75rem, 3.5vw, 3.25rem)/1.3 var(--heading-font); overflow-wrap: anywhere; }
    .question { max-width: 72ch; }
    .stats { display: flex; flex-wrap: wrap; gap: .25rem .8rem; margin-top: .85rem; }
    .stat { color: var(--muted); font-size: .875rem; padding: .16rem .5rem; border-radius: .25rem; }
    .stat:first-child { padding-inline-start: 0; }
    .stat strong { color: var(--ink); margin-inline-end: .25rem; font-variant-numeric: tabular-nums; }
    .stat.warning, .stat.warning strong { color: var(--warning); }
    .stat.warning { background: var(--warning-soft); }
    .overview-head { margin: 0 0 .6rem; font-size: 1.1rem; }
    .overview { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr)); gap: 1px; margin-bottom: 2rem; border: 1px solid var(--line); border-top: 3px solid var(--accent); border-radius: .75rem; background: var(--line); }
    .takeaway { display: flex; flex-direction: column; align-items: flex-start; gap: .55rem; min-width: 0; background: var(--paper); padding: .9rem 1.1rem; text-decoration: none; color: var(--ink); }
    .takeaway:first-child { border-start-start-radius: .55rem; border-end-start-radius: .7rem; }
    .takeaway:last-child { border-start-end-radius: .55rem; border-end-end-radius: .7rem; }
    .takeaway:is(:hover, [aria-current="true"]) { background: var(--accent-soft); }
    .takeaway:focus-visible { outline-offset: -4px; }
    .takeaway-text { max-width: 68ch; font-size: 1.0625rem; font-weight: 700; line-height: 1.55; overflow-wrap: anywhere; }
    .card-link { margin-top: auto; color: var(--accent); font-size: .8125rem; font-weight: 650; }
    .takeaway:hover .card-link { text-decoration: underline; }
    .type-pill { display: inline-block; padding: .15rem .5rem; border-radius: .25rem; font-size: .75rem; line-height: 1.4; font-weight: 700; background: var(--canvas); color: var(--muted); }
    .type-direct { color: var(--accent-dark); background: var(--accent-soft); }
    .type-inference, .type-unsupported { color: var(--warning); background: var(--warning-soft); }
    .reader-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .5rem 1rem; margin-bottom: .65rem; }
    .reader-heading h2 { font-size: 1.2rem; margin: 0; }
    .reader-actions { display: flex; flex-wrap: wrap; gap: .4rem; }
    .reader { display: grid; grid-template-columns: minmax(15rem, 1fr) minmax(0, 2.7fr); gap: 1.15rem; align-items: start; }
    .sidebar, .mapping, #empty-state { min-width: 0; background: var(--paper); border: 1px solid var(--line); border-radius: .75rem; }
    .sidebar { position: sticky; top: 1rem; overflow: hidden; }
    .controls { padding: .95rem; border-bottom: 1px solid var(--line); }
    .search-label { display: block; font-size: .875rem; font-weight: 700; }
    .search-input { display: block; margin: .3rem 0 .6rem; width: 100%; min-height: 44px; padding: .4rem .55rem; border: 1px solid var(--control); border-radius: .4rem; background: var(--paper); color: var(--ink); font-size: .875rem; }
    .search-input::placeholder { color: var(--muted); }
    .filters { display: flex; gap: .3rem; flex-wrap: wrap; }
    .filter { background: var(--paper); color: var(--muted); border: 1px solid var(--control); border-radius: .4rem; padding: .3rem .47rem; min-height: 36px; font-size: .8125rem; }
    .filter:hover { background: var(--accent-soft); }
    .filter[aria-pressed="true"] { background: var(--accent); color: var(--paper); border-color: var(--accent); }
    #result-count { color: var(--muted); font-size: .75rem; margin: .55rem 0 0; }
    .claim-list { display: flex; flex-direction: column; max-height: 56vh; overflow-y: auto; }
    .claim-link { flex-shrink: 0; padding: .7rem .95rem; border-inline-start: 4px solid transparent; border-bottom: 1px solid var(--line); text-decoration: none; color: var(--ink); }
    .claim-link:last-child { border-bottom: 0; }
    .claim-link:hover { background: var(--canvas); }
    .claim-link[aria-current="true"] { background: var(--accent-soft); border-inline-start-color: var(--accent); }
    .claim-link[aria-current="true"] .nav-copy { font-weight: 700; }
    .claim-link[aria-current="true"] .type-direct, .takeaway[aria-current="true"] .type-direct { background: var(--paper); }
    .claim-link:focus-visible { outline-offset: -4px; }
    .nav-meta { display: flex; gap: .4rem; align-items: center; flex-wrap: wrap; margin-bottom: .25rem; }
    .claim-number, .key-label { color: var(--accent-dark); font-size: .75rem; font-weight: 750; }
    .nav-copy { display: block; font-size: .9rem; line-height: 1.55; overflow-wrap: anywhere; }
    .nav-count { display: block; color: var(--muted); font-size: .75rem; margin-top: .25rem; }
    .mapping, #empty-state { padding: clamp(1rem, 3vw, 1.75rem); }
    .mapping { margin-bottom: 1rem; scroll-margin-top: 1rem; }
    .claim-head, .evidence-heading { display: flex; align-items: baseline; justify-content: space-between; gap: .4rem .75rem; flex-wrap: wrap; }
    .claim-copy { max-width: 68ch; font: 700 clamp(1.2rem, 2.3vw, 1.55rem)/1.55 var(--heading-font); margin: .55rem 0 1.15rem; white-space: pre-wrap; overflow-wrap: anywhere; }
    .notice, .empty, .failures { color: var(--warning); background: var(--warning-soft); border: 1px solid var(--warning-line); border-radius: .4rem; }
    .notice, .empty { padding: .65rem .85rem; font-size: .875rem; }
    .evidence-heading { border-top: 1px solid var(--line); padding-top: .9rem; }
    .evidence-heading h3, .source-title { font-size: 1rem; margin: 0; }
    .evidence-heading span { font-size: .8125rem; color: var(--muted); }
    .evidence-card { min-width: 0; padding-block: .9rem; border-bottom: 1px solid var(--line); }
    .evidence-card:last-child { border-bottom: 0; padding-bottom: 0; }
    .source-line { display: flex; align-items: center; gap: .35rem .55rem; flex-wrap: wrap; font-size: .75rem; }
    .evidence-id { color: var(--accent-dark); font-weight: 750; }
    .domain { color: var(--muted); overflow-wrap: anywhere; }
    .match-badge { color: var(--accent-dark); font-weight: 700; }
    .match-badge.warning { color: var(--warning); }
    .source-title { margin-top: .2rem; overflow-wrap: anywhere; }
    .source-section { color: var(--muted); font-size: .8125rem; margin: .15rem 0 0; }
    blockquote { max-width: 76ch; background: var(--quote); border-inline-start: 3px solid var(--accent); margin: .65rem 0; padding: .65rem .9rem; border-radius: 0 .4rem .4rem 0; font-size: .975rem; line-height: 1.8; overflow-wrap: anywhere; white-space: pre-wrap; }
    mark { background: #ffe287; color: #2a2110; padding: 1px 2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
    .evidence-actions { display: flex; gap: .4rem; flex-wrap: wrap; margin: .75rem 0 .35rem; }
    .button { display: inline-flex; align-items: center; justify-content: center; text-align: center; max-width: 100%; min-height: 40px; border: 1px solid var(--control); border-radius: .4rem; padding: .4rem .7rem; text-decoration: none; color: var(--accent-dark); background: var(--paper); font-size: .8125rem; font-weight: 700; }
    .button:is(:hover, [aria-pressed="true"]) { background: var(--accent-soft); }
    .button.primary { background: var(--accent); color: var(--paper); border-color: var(--accent); }
    .button.primary:hover { background: var(--accent-dark); }
    details { margin-top: .4rem; font-size: .875rem; overflow-wrap: anywhere; }
    summary { color: var(--accent-dark); padding-block: .35rem; min-height: 34px; font-weight: 650; }
    details p { color: var(--muted); white-space: pre-wrap; }
    .copy-fallback { font-size: .875rem; margin-top: .6rem; }
    .copy-text { width: 100%; min-height: 7rem; display: block; border: 1px solid var(--control); padding: .55rem; }
    .reader-note { font-size: .8125rem; color: var(--muted); margin: .9rem 0; max-width: 74ch; }
    .sources, .failures { padding: .35rem .9rem; margin: .9rem 0; }
    .sources { border: 1px solid var(--line); border-radius: .5rem; background: var(--paper); }
    .sources ul, .failures ul { padding-inline-start: 1.25rem; }
    .sources li, .failures li { margin-block: .6rem; }
    .sources li span, .sources time { display: block; color: var(--muted); font-size: .75rem; }
    .failures summary, .failures a { color: var(--warning); }
    .footer { border-top: 1px solid var(--line); margin-top: 1.3rem; padding-top: .65rem; display: flex; justify-content: space-between; gap: .35rem 1rem; flex-wrap: wrap; font-size: .75rem; color: var(--muted); }
    .js-only { display: none; }
    .enhanced .js-only { display: inline-flex; }
    .enhanced .controls.js-only { display: block; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    @media (max-width: 900px) {
      .reader { grid-template-columns: minmax(0, 1fr); gap: .85rem; }
      .sidebar { position: static; }
      .claim-list { max-height: 15rem; }
    }
    @media (max-width: 760px) {
      .overview { grid-template-columns: minmax(0, 1fr); }
      .takeaway:first-child { border-radius: .55rem .55rem 0 0; }
      .takeaway:last-child { border-radius: 0 0 .7rem .7rem; }
      .takeaway:only-child { border-radius: .55rem .55rem .7rem .7rem; }
      .button, .filter { min-height: 44px; }
      .search-input { font-size: 1rem; }
    }
    @media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important; } }
    @media print {
      body { background: white; font-size: 11pt; }
      .topbar, .sidebar, .overview, .overview-head, .js-only, .evidence-actions, .footer, .copy-fallback { display: none !important; }
      .page { padding: 0; width: auto; }
      .reader { display: block; }
      .mapping[hidden] { display: block !important; }
      #empty-state { display: none !important; }
      .mapping { border: 0; border-top: 1px solid #888; border-radius: 0; padding: 16px 0; }
      .evidence-card { break-inside: avoid; }
      details > * { display: block !important; }
      mark { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      a { color: inherit; }
    }
  </style>
</head>
<body>
  <header class="topbar"><div class="topbar-inner"><div class="brand">EvidenceReceipt</div><a class="button" href="../../index.html">調査履歴</a></div></header>
  <main class="page">
    <div class="report-intro">
      <h1>${escapeHtml(title)}</h1>
      ${title !== run.question ? `<details class="question"><summary>調査した質問</summary><p>${escapeHtml(run.question)}</p></details>` : ""}
      <div class="stats"><span class="stat"><strong>${claims.length}</strong>主張</span><span class="stat"><strong>${run.sources.length}</strong>取得ソース</span><span class="stat${reviewCount ? " warning" : ""}"><strong>${reviewCount}</strong>要確認の主張</span></div>
    </div>
    <h2 class="overview-head" id="overview-heading">${keyIndexes.length ? "要点" : "冒頭の主張"}</h2>
    <section class="overview" aria-labelledby="overview-heading">${overview}</section>
    ${failures}
    <div class="reader-heading"><h2>回答を文ごとに照合</h2><div class="reader-actions"><button id="show-all" type="button" class="button js-only" aria-pressed="false">全件を展開</button><button id="print-report" type="button" class="button js-only">印刷</button></div></div>
    <div class="reader" id="reader">
      <aside class="sidebar" aria-label="主張の一覧">
        <div class="controls js-only"><label class="search-label" for="claim-search">主張・原文・出典を検索</label><input class="search-input" id="claim-search" type="search" placeholder="キーワードで絞り込み" autocomplete="off">
          <div class="filters" aria-label="主張を絞り込む"><button class="filter" type="button" data-filter="all" aria-pressed="true">すべて</button><button class="filter" type="button" data-filter="key" aria-pressed="false">要点</button><button class="filter" type="button" data-filter="direct" aria-pressed="false">直接記載</button><button class="filter" type="button" data-filter="review" aria-pressed="false">要確認</button></div>
          <p id="result-count" role="status"></p>
        </div>
        <nav class="claim-list" aria-label="主張を選ぶ">${navigation}</nav>
      </aside>
      <div class="detail-panels"><div id="empty-state" hidden><h2>該当する主張がありません</h2><p>検索語を変えるか、絞り込みを解除してください。</p><button class="button" id="reset-filters" type="button">絞り込みを解除</button></div>${mappings}</div>
    </div>
    <p class="reader-note">マーカーは引用位置を示すもので、主張の正しさの保証ではありません。「要確認」は推論・根拠不足・細かい引用位置が未特定の主張です。元ページは更新・動的表示・ブラウザ設定などでマーカーが出ない場合があります。その場合は保存版、または原文コピーで確認してください。</p>
    <details class="sources"><summary>調査に使ったソースと取得日時 ${run.sources.length}件</summary><ul>${sources}</ul></details>
    <div class="footer"><span>EvidenceReceipt / 取得 ${escapeHtml(run.createdAt)}</span><span>取得時点の記録。外部の生成AIへの追加送信なし。</span></div>
    <p class="sr-only" id="copy-status" role="status"></p>
    <noscript><p>JavaScriptが無効のため全件を表示しています。主張一覧のリンクと保存版の段落アンカーは利用できます。</p></noscript>
  </main>
  <script>
    (() => {
      const links = Array.from(document.querySelectorAll('.claim-link'));
      const panels = Array.from(document.querySelectorAll('[data-mapping]'));
      const selectors = Array.from(document.querySelectorAll('[data-select]'));
      const filters = Array.from(document.querySelectorAll('[data-filter]'));
      const search = document.getElementById('claim-search');
      const count = document.getElementById('result-count');
      const allButton = document.getElementById('show-all');
      const normalize = text => text.normalize('NFKC').toLowerCase();
      const index = new Map(panels.map(panel => [panel.dataset.mapping, normalize(panel.textContent || '')]));
      const preferred = links.find(link => link.dataset.key === 'true') || links[0];
      let active = preferred ? preferred.dataset.select : '';
      let filter = 'all';
      let showAll = false;
      const matches = link => {
        const kind = filter === 'all' || (filter === 'key' ? link.dataset.key === 'true' :
          filter === 'review' ? link.dataset.review === 'true' : link.dataset.type === filter);
        const terms = normalize(search.value).trim().split(/\\s+/u).filter(Boolean);
        return kind && terms.every(term => (index.get(link.dataset.select) || '').includes(term));
      };
      const apply = () => {
        const visible = links.filter(matches);
        if (!visible.some(link => link.dataset.select === active)) active = visible[0]?.dataset.select || '';
        const ids = new Set(visible.map(link => link.dataset.select));
        links.forEach(link => { link.hidden = !ids.has(link.dataset.select); });
        selectors.forEach(link => { if (link.dataset.select === active) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current'); });
        panels.forEach(panel => { panel.hidden = showAll ? !ids.has(panel.dataset.mapping) : panel.dataset.mapping !== active; });
        filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
        allButton.setAttribute('aria-pressed', String(showAll));
        allButton.textContent = showAll ? '1件ずつ見る' : '全件を展開';
        document.getElementById('empty-state').hidden = visible.length !== 0;
        count.textContent = links.length + '件中 ' + visible.length + '件を表示';
      };
      const select = (value, navigate, focus) => {
        const link = links.find(item => item.dataset.select === value);
        if (!link) return;
        if (!matches(link)) { filter = 'all'; search.value = ''; }
        active = value;
        apply();
        const panel = panels.find(item => item.dataset.mapping === value);
        if (navigate && location.hash !== link.hash) {
          try { history.pushState(null, '', link.hash); } catch { location.hash = link.hash; }
        }
        if (focus && panel) {
          panel.focus({ preventScroll:true });
          if (window.matchMedia && window.matchMedia('(max-width:900px)').matches && panel.scrollIntoView) panel.scrollIntoView({ block:'start' });
        }
      };
      selectors.forEach(link => link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); select(link.dataset.select, true, true);
      }));
      const fromHash = () => {
        const link = links.find(item => item.hash === location.hash);
        if (link) select(link.dataset.select, false, false);
        else if (!location.hash && preferred) select(preferred.dataset.select, false, false);
      };
      search.addEventListener('input', apply);
      filters.forEach(button => button.addEventListener('click', () => { filter = button.dataset.filter; apply(); }));
      document.getElementById('reset-filters').addEventListener('click', () => { filter = 'all'; search.value = ''; apply(); search.focus(); });
      allButton.addEventListener('click', () => { showAll = !showAll; apply(); });
      document.getElementById('print-report').addEventListener('click', () => window.print());
      let printState = [];
      window.addEventListener('beforeprint', () => {
        printState = Array.from(document.querySelectorAll('details')).map(detail => [detail, detail.open]);
        printState.forEach(([detail]) => { detail.open = true; });
      });
      window.addEventListener('afterprint', () => { printState.forEach(([detail, wasOpen]) => { detail.open = wasOpen; }); printState = []; });
      document.querySelectorAll('[data-copy-quote]').forEach(button => button.addEventListener('click', async () => {
        const card = button.closest('.evidence-card');
        const field = card.querySelector('.copy-text');
        try {
          if (!navigator.clipboard) throw new Error('Clipboard unavailable');
          await navigator.clipboard.writeText(field.value);
          document.getElementById('copy-status').textContent = '原文をコピーしました。';
          button.textContent = 'コピー済み';
        } catch {
          card.querySelector('.copy-fallback').hidden = false;
          field.focus(); field.select();
          document.getElementById('copy-status').textContent = '原文を選択しました。Ctrl+C、またはコピー操作で保存してください。';
        }
      }));
      addEventListener('hashchange', fromHash);
      addEventListener('popstate', fromHash);
      fromHash(); apply();
      document.documentElement.classList.add('enhanced');
    })();
  </script>
</body>
</html>`;
}
