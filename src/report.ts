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
    <h3 class="source-title">${escapeHtml(evidence.sourceTitle)}</h3>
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
    <span class="card-eyebrow">${keyIndexes.length ? "要点" : "冒頭の主張"} ${overviewIndexes.indexOf(index) + 1}<span class="type-pill type-${claims[index]!.type}">${claimTypeLabel(claims[index]!.type)}</span></span>
    <span class="takeaway-text">${escapeHtml(preview(claims[index]!.text))}</span>
    <span class="card-link">C${index + 1} の全文と根拠を見る →</span>
  </a>`).join("\n");
  const navigation = claims.map((claim, index) => `<a class="claim-link" href="#claim-${index + 1}" data-select="${index}" data-key="${Boolean(claim.key)}" data-type="${claim.type}" data-review="${needsReview(claim, index)}">
    <span class="nav-meta"><span class="claim-number">C${index + 1}</span>${claim.key ? '<span class="key-label">要点</span>' : ""}<span class="type-pill type-${claim.type}">${claimTypeLabel(claim.type)}</span></span>
    <span class="nav-copy">${escapeHtml(preview(claim.text, 90))}</span>
    <span class="nav-count">根拠 ${claim.evidenceIds.length}件${needsReview(claim, index) ? " ・要確認" : ""}</span>
  </a>`).join("\n");
  const mappings = claims.map((claim, index) => {
    const evidence = claim.evidenceIds.map((id) => evidenceById.get(id)).filter((item): item is EvidenceItem => Boolean(item));
    return `<article class="mapping" id="claim-${index + 1}" data-mapping="${index}" tabindex="-1" aria-labelledby="claim-title-${index + 1}">
      <header class="claim-head"><span class="section-label">C${index + 1} / ${claims.length}　AIの回答</span><span class="type-pill type-${claim.type}">${claimTypeLabel(claim.type)}</span></header>
      <h2 id="claim-title-${index + 1}">この主張と根拠</h2>
      <p class="claim-copy" data-answer-claim="${index}">${escapeHtml(claim.text)}</p>
      ${claim.type === "inference" ? '<p class="notice">ここはAIの解釈です。原文がこの結論を直接述べているとは限りません。</p>' : ""}
      <div class="evidence-heading"><h2>対応する根拠原文</h2><span>${evidence.length}件</span></div>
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
    :root { color-scheme:light; --bg:#f5f7fb; --paper:#fff; --ink:#17243b; --muted:#526175; --line:#d5deeb; --blue:#123e91; --blue-soft:#edf3ff; --warn:#775514; --warn-soft:#fff4d0; font-family:"Noto Sans JP","Yu Gothic UI","Hiragino Sans",system-ui,sans-serif; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--ink); font-size:16px; line-height:1.7; }
    [hidden] { display:none!important; }
    a { color:var(--blue); }
    button,input,textarea { font:inherit; }
    button,a,input,summary,textarea { -webkit-tap-highlight-color:transparent; }
    :focus-visible { outline:3px solid var(--blue); outline-offset:3px; }
    button,summary { cursor:pointer; }
    .topbar { background:var(--paper); border-bottom:1px solid var(--line); }
    .topbar-inner { max-width:1440px; margin:auto; padding:13px 28px; display:flex; justify-content:space-between; align-items:center; gap:20px; }
    .brand { font-size:1rem; font-weight:800; letter-spacing:.01em; }
    .brand span { color:var(--blue); margin-right:8px; }
    .top-note { color:var(--muted); font-size:.8rem; }
    .page { max-width:1440px; margin:0 auto; padding:28px 28px 72px; }
    .section-label { font-size:.75rem; font-weight:750; color:var(--muted); letter-spacing:.04em; }
    h1 { font-size:clamp(1.4rem,2.3vw,2rem); line-height:1.5; margin:5px 0 8px; overflow-wrap:anywhere; }
    .question { color:var(--muted); margin:0; max-width:100ch; font-size:.9rem; overflow-wrap:anywhere; }
    .question summary { color:var(--muted); font-size:.9rem; }
    .stats { display:flex; flex-wrap:wrap; gap:8px; margin:16px 0 24px; }
    .stat { border:1px solid var(--line); background:var(--paper); padding:5px 12px; border-radius:6px; font-size:.83rem; }
    .stat strong { font-size:1.05rem; margin-right:5px; }
    .stat.warning { background:var(--warn-soft); color:var(--warn); border-color:#d7c48a; }
    .overview-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin-bottom:10px; }
    .overview-head h2 { font-size:1rem; margin:0; }
    .overview-head p { color:var(--muted); font-size:.78rem; margin:0; }
    .overview { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr)); gap:12px; margin-bottom:26px; }
    .takeaway { display:flex; flex-direction:column; gap:10px; border:1px solid var(--line); border-top:3px solid var(--blue); border-radius:8px; background:var(--paper); padding:16px 18px; text-decoration:none; color:var(--ink); }
    .takeaway:hover,.takeaway[aria-current="true"] { background:var(--blue-soft); border-color:var(--blue); }
    .card-eyebrow { display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between; gap:6px; color:var(--muted); font-size:.76rem; font-weight:750; }
    .takeaway-text { font-weight:700; line-height:1.7; overflow-wrap:anywhere; }
    .card-link { color:var(--blue); font-size:.78rem; margin-top:auto; }
    .type-pill { display:inline-block; padding:2px 7px; border:1px solid var(--line); border-radius:4px; font-size:.7rem; line-height:1.6; font-weight:700; background:var(--bg); color:var(--muted); }
    .type-direct { color:var(--blue); border-color:#c0d0ec; background:var(--blue-soft); }
    .type-inference,.type-unsupported { color:var(--warn); background:var(--warn-soft); border-color:#d7c48a; }
    .reader-heading { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin:0 0 12px; }
    .reader-heading h2 { font-size:1.15rem; margin:0; }
    .reader-heading p { font-size:.82rem; margin:0; color:var(--muted); }
    .reader { display:grid; grid-template-columns:330px minmax(0,1fr); gap:20px; align-items:start; }
    .sidebar { position:sticky; top:16px; background:var(--paper); border:1px solid var(--line); border-radius:8px; overflow:hidden; }
    .controls { padding:16px; border-bottom:1px solid var(--line); }
    .search-label { display:block; font-size:.8rem; font-weight:700; }
    .search-input { display:block; margin:6px 0 12px; width:100%; min-height:44px; padding:8px 10px; border:1px solid #9bacc4; border-radius:5px; background:var(--paper); color:var(--ink); font-size:.86rem; }
    .filters { display:flex; gap:5px; flex-wrap:wrap; }
    .filter { background:var(--paper); color:var(--muted); border:1px solid var(--line); border-radius:5px; padding:7px 10px; min-height:40px; font-size:.78rem; }
    .filter[aria-pressed="true"] { background:var(--blue); color:white; border-color:var(--blue); }
    #result-count { color:var(--muted); font-size:.75rem; margin:10px 0 0; }
    .claim-list { display:flex; flex-direction:column; max-height:60vh; overflow-y:auto; }
    .claim-link { padding:14px 16px; border-left:4px solid transparent; border-bottom:1px solid var(--line); text-decoration:none; color:var(--ink); }
    .claim-link:last-child { border-bottom:0; }
    .claim-link:hover { background:var(--bg); }
    .claim-link[aria-current="true"] { background:var(--blue-soft); border-left-color:var(--blue); }
    .nav-meta { display:flex; gap:7px; align-items:center; flex-wrap:wrap; margin-bottom:7px; }
    .claim-number { font-size:.8rem; font-weight:800; color:var(--blue); }
    .key-label { font-size:.68rem; font-weight:700; color:var(--blue); }
    .nav-copy { display:block; font-size:.86rem; line-height:1.65; overflow-wrap:anywhere; }
    .nav-count { display:block; color:var(--muted); font-size:.72rem; margin-top:7px; }
    .mapping { background:var(--paper); border:1px solid var(--line); border-radius:8px; padding:24px; margin-bottom:18px; scroll-margin-top:20px; min-width:0; }
    .claim-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
    .mapping h2 { font-size:1rem; margin:12px 0 6px; }
    .claim-copy { font-size:1.04rem; line-height:1.9; margin:0 0 20px; white-space:pre-wrap; overflow-wrap:anywhere; }
    .notice,.empty { border-left:3px solid #a87915; background:var(--warn-soft); padding:12px 16px; font-size:.86rem; }
    .evidence-heading { border-top:1px solid var(--line); padding-top:17px; display:flex; align-items:baseline; justify-content:space-between; gap:10px; }
    .evidence-heading h2 { margin:0 0 12px; }
    .evidence-heading span { font-size:.8rem; color:var(--muted); }
    .evidence-card { border:1px solid var(--line); border-radius:6px; padding:16px 18px; margin:0 0 14px; min-width:0; }
    .source-line { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:.72rem; }
    .evidence-id { color:var(--blue); font-weight:800; background:var(--blue-soft); padding:2px 6px; border-radius:3px; }
    .domain { color:var(--muted); overflow-wrap:anywhere; }
    .match-badge { color:var(--blue); margin-left:auto; font-weight:700; }
    .match-badge.warning { color:var(--warn); }
    .source-title { font-size:.9rem; line-height:1.6; margin:8px 0; overflow-wrap:anywhere; }
    .source-section { color:var(--muted); font-size:.78rem; margin:0 0 6px; }
    blockquote { border-left:3px solid #aebed8; margin:12px 0; padding:4px 0 4px 14px; font-size:.92rem; line-height:1.9; overflow-wrap:anywhere; white-space:pre-wrap; }
    mark { background:#ffe38d; color:#201b00; padding:1px 2px; box-decoration-break:clone; -webkit-box-decoration-break:clone; }
    .evidence-actions { display:flex; gap:7px; flex-wrap:wrap; margin:12px 0 4px; }
    .button { display:inline-flex; align-items:center; justify-content:center; min-height:42px; border:1px solid #9bacc4; border-radius:5px; padding:8px 12px; text-decoration:none; color:var(--blue); background:var(--paper); font-size:.78rem; font-weight:700; }
    .button:hover { background:var(--blue-soft); }
    .button.primary { background:var(--blue); color:white; border-color:var(--blue); }
    .button.primary:hover { background:#092b6d; }
    details { margin-top:10px; font-size:.85rem; overflow-wrap:anywhere; }
    summary { color:var(--blue); padding:6px 0; min-height:34px; }
    details p { color:var(--muted); white-space:pre-wrap; }
    .url-details a { font-size:.75rem; overflow-wrap:anywhere; }
    .copy-fallback { font-size:.82rem; margin-top:10px; }
    .copy-text { width:100%; min-height:110px; display:block; border:1px solid var(--line); padding:10px; }
    #empty-state { background:var(--paper); border:1px solid var(--line); padding:30px; border-radius:8px; }
    .reader-note { font-size:.78rem; color:var(--muted); margin:16px 0 0; }
    .sources,.failures { border:1px solid var(--line); background:var(--paper); padding:10px 16px; border-radius:6px; margin:18px 0; }
    .sources ul,.failures ul { padding-left:22px; }
    .sources li,.failures li { margin:12px 0; }
    .sources li span,.sources time { display:block; color:var(--muted); font-size:.76rem; }
    .failures { border-color:#d7c48a; background:var(--warn-soft); }
    .failures summary { color:var(--warn); font-weight:700; }
    .footer { border-top:1px solid var(--line); margin-top:24px; padding-top:16px; display:flex; justify-content:space-between; gap:15px; flex-wrap:wrap; font-size:.75rem; color:var(--muted); }
    .js-only { display:none; }
    .enhanced .js-only { display:inline-flex; }
    .enhanced .controls.js-only { display:block; }
    .sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
    @media (max-width:900px) {
      .page { padding:20px 16px 50px; }
      .topbar-inner { padding:12px 16px; }
      .reader { grid-template-columns:1fr; }
      .sidebar { position:static; }
      .claim-list { max-height:280px; }
      .mapping { padding:18px; }
      .overview-head { display:block; }
    }
    @media (max-width:520px) {
      .top-note { display:none; }
      .overview { grid-template-columns:1fr; }
      .evidence-card { padding:13px; }
      .match-badge { margin-left:0; }
      .button { min-height:44px; }
    }
    @media (prefers-reduced-motion:reduce) { * { scroll-behavior:auto!important; } }
    @media print {
      body { background:white; font-size:11pt; }
      .topbar,.sidebar,.overview,.overview-head,.js-only,.evidence-actions,.footer,.copy-fallback { display:none!important; }
      .page { padding:0; max-width:none; }
      .reader { display:block; }
      .mapping[hidden] { display:block!important; }
      #empty-state { display:none!important; }
      .mapping { border:0; border-top:1px solid #888; border-radius:0; padding:16px 0; }
      .evidence-card { break-inside:avoid; }
      details>* { display:block!important; }
      mark { print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      a { color:inherit; }
    }
  </style>
</head>
<body>
  <header class="topbar"><div class="topbar-inner"><div class="brand"><span>ER</span>EvidenceReceipt</div><span class="top-note">要点から読む。原文で確かめる。</span><a class="button" href="../../index.html">調査履歴</a></div></header>
  <main class="page">
    <div class="section-label">調査レポート</div><h1>${escapeHtml(title)}</h1>
    ${title !== run.question ? `<details class="question"><summary>調査した質問</summary><p>${escapeHtml(run.question)}</p></details>` : ""}
    <div class="stats"><span class="stat"><strong>${claims.length}</strong>主張</span><span class="stat"><strong>${run.sources.length}</strong>取得ソース</span><span class="stat${reviewCount ? " warning" : ""}"><strong>${reviewCount}</strong>要確認の主張</span></div>
    <div class="overview-head"><h2>${keyIndexes.length ? "まず押さえる要点" : "最初に読む主張"}</h2><p>各主張の冒頭を表示。選ぶと全文と根拠が開きます。</p></div>
    <section class="overview" aria-label="要点">${overview}</section>
    ${failures}
    <div class="reader-heading"><div><h2>回答を文ごとに照合</h2><p>左で主張を選び、右で根拠を確認します。</p></div><div><button id="show-all" type="button" class="button js-only" aria-pressed="false">全件を展開</button> <button id="print-report" type="button" class="button js-only">印刷</button></div></div>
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
