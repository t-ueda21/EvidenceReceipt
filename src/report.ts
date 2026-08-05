import type {
  ClaimCitation,
  ClaimInput,
  EvidenceItem,
  RunRecord
} from "./types.js";
import { assertNever, escapeHtml } from "./utils.js";

function claimTypeLabel(type: ClaimInput["type"]): string {
  switch (type) {
    case "direct":
      return "原文が直接記載";
    case "synthesis":
      return "複数根拠の統合";
    case "inference":
      return "AIの推論";
    case "unsupported":
      return "根拠不足";
    default:
      return assertNever(type);
  }
}

function highlightedQuote(quote: string, exactText?: string): string {
  if (!exactText) {
    return escapeHtml(quote);
  }
  const index = quote.indexOf(exactText);
  if (index < 0) {
    return escapeHtml(quote);
  }
  return `${escapeHtml(quote.slice(0, index))}<mark>${escapeHtml(
    exactText
  )}</mark>${escapeHtml(quote.slice(index + exactText.length))}`;
}

function evidenceCard(
  evidence: EvidenceItem,
  citation: ClaimCitation | undefined,
  sharedClaims: number[]
): string {
  const context = [evidence.before, evidence.after].filter(Boolean).join("\n\n");
  const shared =
    sharedClaims.length > 1
      ? `<div class="shared">この原文は ${sharedClaims
          .map((index) => `C${index + 1}`)
          .join("・")} で共有</div>`
      : "";
  const originalAction = citation?.textFragmentUrl
    ? `<a class="button" href="${escapeHtml(
        citation.textFragmentUrl
      )}" target="_blank" rel="noreferrer noopener">元ページの該当箇所 ↗</a>`
    : `<span class="button disabled" title="主張に対応する一意な文字列を特定できませんでした">元ページでは位置を特定できません</span>`;
  const snapshotUrl =
    citation?.snapshotUrl ??
    `${evidence.snapshotFile}#${encodeURIComponent(evidence.snapshotAnchor)}`;
  const matchLabel = citation?.exactText
    ? "対応箇所を特定済み"
    : "ブロック単位で確認";

  return `<article class="evidence-card">
    <div class="source-line">
      <div class="source-heading">
        <span class="evidence-id">${escapeHtml(evidence.id)}</span>
        <div>
          <div class="source-title">${escapeHtml(evidence.sourceTitle)}</div>
          <div class="source-meta">取得済みの原文</div>
        </div>
      </div>
      <span class="match-badge">${matchLabel}</span>
    </div>
    ${shared}
    <blockquote>${highlightedQuote(evidence.quote, citation?.exactText)}</blockquote>
    <div class="evidence-actions">
      ${originalAction}
      <a class="button" href="${escapeHtml(
        snapshotUrl
      )}" target="_blank" rel="noreferrer noopener">取得時点の保存版</a>
    </div>
    ${
      context
        ? `<details class="context-details">
            <summary>前後の文章を見る</summary>
            <div class="context">${escapeHtml(context)}</div>
          </details>`
        : ""
    }
    <details class="url-details">
      <summary>URLを確認</summary>
      <a class="raw-url" href="${escapeHtml(
        evidence.originalUrl
      )}" target="_blank" rel="noreferrer noopener">${escapeHtml(
        evidence.originalUrl
      )}</a>
    </details>
  </article>`;
}

export function renderReceiptHtml(
  run: RunRecord,
  claims: ClaimInput[],
  citations: ClaimCitation[],
  title: string
): string {
  const evidenceById = new Map(
    run.evidence.map((evidence) => [evidence.id, evidence])
  );
  const citationByPair = new Map(
    citations.map((citation) => [
      `${citation.claimIndex}:${citation.evidenceId}`,
      citation
    ])
  );
  const sharedClaimsByEvidence = new Map<string, number[]>();
  for (const citation of citations) {
    const indexes = sharedClaimsByEvidence.get(citation.evidenceId) ?? [];
    if (!indexes.includes(citation.claimIndex)) {
      indexes.push(citation.claimIndex);
    }
    sharedClaimsByEvidence.set(citation.evidenceId, indexes);
  }

  const answer = claims
    .map(
      (claim, index) => `<span class="answer-claim" data-answer-claim="${index}">${escapeHtml(
        claim.text
      )}<button class="reference" type="button" data-reference="${index}" aria-label="主張${
        index + 1
      }の根拠を見る">${index + 1}</button></span>`
    )
    .join("\n");

  const mappings = claims
    .map((claim, claimIndex) => {
      const evidence = claim.evidenceIds
        .map((evidenceId) => evidenceById.get(evidenceId))
        .filter((item): item is EvidenceItem => Boolean(item));
      const evidenceContent =
        evidence.length > 0
          ? evidence
              .map((item) =>
                evidenceCard(
                  item,
                  citationByPair.get(`${claimIndex}:${item.id}`),
                  sharedClaimsByEvidence.get(item.id) ?? [claimIndex]
                )
              )
              .join("\n")
          : `<div class="empty">
              <strong>この主張に結び付いた根拠はありません。</strong>
              <p>根拠不足として、人間による追加確認が必要です。</p>
            </div>`;

      return `<article class="mapping" id="claim-${claimIndex + 1}" data-mapping="${claimIndex}">
        <section class="claim-side" aria-labelledby="claim-title-${claimIndex + 1}">
          <div class="map-label"><span class="map-number">${claimIndex + 1}</span><span>AI回答の主張</span></div>
          <h2 class="claim-copy" id="claim-title-${claimIndex + 1}">${escapeHtml(
            claim.text
          )}</h2>
          <span class="type-pill type-${escapeHtml(claim.type)}">${escapeHtml(
            claimTypeLabel(claim.type)
          )}</span>
        </section>
        <div class="connector" aria-hidden="true"><span class="connector-icon">→</span></div>
        <section class="evidence-side" aria-label="主張${claimIndex + 1}に対応する根拠">
          <div class="map-label"><span class="map-number evidence-number">${
            claimIndex + 1
          }</span><span>${claim.type === "inference" ? "推論に使った根拠" : "対応する根拠原文"}</span></div>
          <div class="evidence-stack">${evidenceContent}</div>
        </section>
      </article>`;
    })
    .join("\n");

  const sources = run.sources
    .map(
      (source) => `<li>
        <a href="${escapeHtml(
          source.finalUrl
        )}" target="_blank" rel="noreferrer noopener">${escapeHtml(
          source.title
        )}</a>
        <time datetime="${escapeHtml(source.retrievedAt)}">${escapeHtml(
          source.retrievedAt
        )}</time>
      </li>`
    )
    .join("\n");

  const directCount = claims.filter(({ type }) => type === "direct").length;
  const reasoningCount = claims.filter(
    ({ type }) => type === "synthesis" || type === "inference"
  ).length;
  const unsupportedCount = claims.filter(
    ({ type }) => type === "unsupported"
  ).length;
  const additionalStatuses = [
    reasoningCount > 0
      ? `<span class="type-pill type-inference">AIの判断 ${reasoningCount}</span>`
      : "",
    unsupportedCount > 0
      ? `<span class="type-pill type-unsupported">根拠不足 ${unsupportedCount}</span>`
      : ""
  ]
    .filter(Boolean)
    .join("\n          ");

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)} - EvidenceReceipt</title>
  <style>
    :root {
      color-scheme: light;
      --bg:#f4f6fb; --surface:#fff; --surface-soft:#f8f9fc; --ink:#162033;
      --muted:#667085; --line:#dfe4ee; --line-strong:#c7cfdd;
      --brand:#5b4ce6; --brand-strong:#4338ca; --brand-soft:#eeecff;
      --answer:#293a63; --answer-soft:#eef2ff; --evidence:#087c67;
      --evidence-soft:#e8f7f2; --warning:#9a5b08; --warning-soft:#fff3d8;
      --danger:#a13a33; --danger-soft:#ffebe8; --mark:#ffe37d;
      --shadow:0 14px 40px rgba(28,39,67,.08); --shadow-small:0 5px 18px rgba(28,39,67,.07);
      font-family:Inter,"Noto Sans JP","Yu Gothic UI","Hiragino Sans",system-ui,sans-serif;
    }
    * { box-sizing:border-box; }
    html { scroll-behavior:smooth; }
    body {
      background:radial-gradient(circle at 8% -10%,rgba(91,76,230,.12),transparent 30rem),
        radial-gradient(circle at 100% 12%,rgba(8,124,103,.08),transparent 25rem),var(--bg);
      color:var(--ink); margin:0; min-height:100vh;
    }
    button,a { font:inherit; }
    button { color:inherit; }
    a { color:inherit; }
    .topbar {
      backdrop-filter:blur(14px); background:rgba(255,255,255,.88);
      border-bottom:1px solid rgba(223,228,238,.9); position:sticky; top:0; z-index:20;
    }
    .topbar-inner {
      align-items:center; display:flex; gap:18px; justify-content:space-between;
      margin:0 auto; max-width:1280px; min-height:68px; padding:10px 24px;
    }
    .brand,.answer-title-group,.source-heading { align-items:center; display:flex; gap:11px; min-width:0; }
    .brand-mark {
      align-items:center; background:linear-gradient(135deg,var(--brand),#876cf4);
      border-radius:13px; box-shadow:0 8px 20px rgba(91,76,230,.22); color:#fff;
      display:flex; flex:0 0 auto; font-weight:900; height:42px; justify-content:center; width:42px;
    }
    .brand-name { font-size:.98rem; font-weight:880; letter-spacing:-.02em; }
    .brand-note,.answer-meta { color:var(--muted); font-size:.72rem; margin-top:2px; }
    .top-actions,.answer-status,.evidence-actions { align-items:center; display:flex; flex-wrap:wrap; gap:8px; }
    .status-pill,.type-pill {
      align-items:center; border-radius:999px; display:inline-flex; font-size:.7rem;
      font-weight:820; gap:6px; padding:6px 10px; white-space:nowrap;
    }
    .status-pill { background:var(--evidence-soft); color:var(--evidence); }
    .status-dot { background:currentColor; border-radius:50%; height:7px; width:7px; }
    .button {
      align-items:center; background:var(--surface); border:1px solid var(--line);
      border-radius:10px; cursor:pointer; display:inline-flex; font-size:.74rem;
      font-weight:780; gap:6px; justify-content:center; min-height:34px;
      padding:6px 10px; text-decoration:none; transition:border-color .16s,box-shadow .16s,transform .16s;
    }
    .button:hover { border-color:var(--brand); box-shadow:0 0 0 3px var(--brand-soft); transform:translateY(-1px); }
    .button.disabled { color:var(--muted); cursor:not-allowed; }
    .page { margin:0 auto; max-width:1180px; padding:28px 24px 80px; }
    .question-card {
      align-items:flex-start; background:rgba(255,255,255,.66); border:1px solid var(--line);
      border-radius:15px; display:flex; gap:12px; padding:14px 17px;
    }
    .question-icon {
      align-items:center; background:var(--brand-soft); border-radius:9px; color:var(--brand-strong);
      display:flex; flex:0 0 auto; font-weight:900; height:31px; justify-content:center; width:31px;
    }
    .section-label,.map-label {
      color:var(--muted); font-size:.68rem; font-weight:880; letter-spacing:.06em; text-transform:uppercase;
    }
    .question-text { font-size:.9rem; font-weight:700; line-height:1.6; margin:3px 0 0; }
    .answer-card {
      background:var(--surface); border:1px solid var(--line); border-radius:22px;
      box-shadow:var(--shadow); margin-top:15px; overflow:hidden;
    }
    .answer-head {
      align-items:center; border-bottom:1px solid var(--line); display:flex; gap:14px;
      justify-content:space-between; padding:17px 22px;
    }
    .answer-avatar {
      align-items:center; background:var(--answer); border-radius:10px; color:#fff;
      display:flex; font-size:.75rem; font-weight:900; height:34px; justify-content:center; width:34px;
    }
    .answer-head h1 { font-size:1rem; margin:0; }
    .answer-body { padding:clamp(23px,4vw,38px); }
    .answer-lead {
      color:var(--ink); font-size:clamp(1.03rem,1.65vw,1.22rem); font-weight:610;
      letter-spacing:.005em; line-height:2; margin:0; max-width:980px;
    }
    .answer-claim {
      -webkit-box-decoration-break:clone; box-decoration-break:clone; border-radius:4px;
      cursor:pointer; margin-right:.12em; padding:.08em .08em .16em;
      text-decoration-color:rgba(91,76,230,.46); text-decoration-line:underline;
      text-decoration-skip-ink:none; text-decoration-thickness:2px; text-underline-offset:5px;
      transition:background-color .16s,text-decoration-color .16s;
    }
    .answer-claim:hover { background:rgba(91,76,230,.07); text-decoration-color:var(--brand); }
    .reference {
      align-items:center; background:var(--brand); border:0; border-radius:7px; color:#fff;
      cursor:pointer; display:inline-flex; font-size:.62rem; font-weight:900; height:21px;
      justify-content:center; margin:0 2px 0 3px; padding:0; position:relative; top:-.35em;
      transition:transform .16s,box-shadow .16s; width:21px;
    }
    .reference:hover { box-shadow:0 0 0 4px var(--brand-soft); transform:translateY(-1px); }
    .reference:focus:not(:focus-visible) { box-shadow:none; outline:none; transform:none; }
    .reference:focus-visible { outline:3px solid var(--brand-soft); outline-offset:2px; }
    .answer-note {
      align-items:flex-start; background:var(--surface-soft); border-radius:12px; color:var(--muted);
      display:flex; font-size:.75rem; gap:8px; line-height:1.55; margin-top:22px; padding:11px 13px;
    }
    .answer-note strong { color:var(--ink); }
    .verification-header { align-items:end; display:flex; gap:18px; justify-content:space-between; margin:34px 0 13px; }
    .verification-header h2 { font-size:1.08rem; margin:0; }
    .verification-header p { color:var(--muted); font-size:.75rem; line-height:1.5; margin:4px 0 0; }
    .legend { align-items:center; color:var(--muted); display:flex; flex-wrap:wrap; font-size:.7rem; gap:12px; }
    .legend-item { align-items:center; display:flex; gap:5px; }
    .legend-swatch { border-radius:3px; height:10px; width:18px; }
    .legend-swatch.claim { background:var(--answer-soft); border:1px solid #aeb9dc; }
    .legend-swatch.evidence { background:var(--evidence-soft); border:1px solid #96cbbf; }
    .mapping-list { display:grid; gap:12px; }
    .mapping {
      background:var(--surface); border:1px solid var(--line); border-radius:17px;
      box-shadow:var(--shadow-small); display:grid;
      grid-template-columns:minmax(0,.88fr) 44px minmax(0,1.12fr);
      overflow:hidden; scroll-margin-top:90px;
    }
    .claim-side,.evidence-side { min-width:0; padding:20px; }
    .claim-side { background:linear-gradient(145deg,var(--answer-soft),#f8f9ff 80%); }
    .evidence-side { background:linear-gradient(145deg,var(--evidence-soft),#fbfffd 82%); }
    .map-label { align-items:center; display:flex; gap:7px; }
    .map-number {
      align-items:center; background:var(--answer); border-radius:7px; color:#fff;
      display:inline-flex; font-size:.68rem; height:25px; justify-content:center; width:25px;
    }
    .evidence-number { background:var(--evidence); }
    .claim-copy { font-size:.91rem; font-weight:720; line-height:1.7; margin:12px 0 0; }
    .type-pill { margin-top:14px; padding:5px 8px; }
    .type-direct { background:rgba(8,124,103,.12); color:var(--evidence); }
    .type-synthesis,.type-inference { background:var(--warning-soft); color:var(--warning); }
    .type-unsupported { background:var(--danger-soft); color:var(--danger); }
    .connector { align-items:center; background:var(--surface); display:flex; justify-content:center; position:relative; }
    .connector::before { background:var(--line-strong); content:""; height:1px; left:0; position:absolute; right:0; }
    .connector-icon {
      align-items:center; background:var(--surface); border:1px solid var(--line-strong);
      border-radius:50%; color:var(--evidence); display:flex; font-size:.9rem; font-weight:900;
      height:28px; justify-content:center; position:relative; width:28px; z-index:1;
    }
    .evidence-stack { display:grid; gap:10px; margin-top:12px; }
    .evidence-card { background:rgba(255,255,255,.78); border:1px solid rgba(150,203,191,.78); border-radius:12px; padding:14px; }
    .source-line { align-items:flex-start; display:flex; gap:9px; justify-content:space-between; }
    .evidence-id {
      background:var(--evidence); border-radius:7px; color:#fff; flex:0 0 auto;
      font-size:.66rem; font-weight:900; padding:4px 7px;
    }
    .source-title { font-size:.76rem; font-weight:820; line-height:1.45; }
    .source-meta { color:var(--muted); font-size:.65rem; margin-top:2px; }
    .match-badge {
      background:#fff; border:1px solid #b9dcd4; border-radius:999px; color:var(--evidence);
      flex:0 0 auto; font-size:.62rem; font-weight:850; padding:4px 7px;
    }
    .shared { background:var(--brand-soft); border-radius:8px; color:var(--brand-strong); display:inline-block; font-size:.65rem; font-weight:800; margin-top:10px; padding:4px 7px; }
    blockquote {
      background:rgba(255,255,255,.9); border:1px solid rgba(150,203,191,.75);
      border-left:4px solid var(--evidence); border-radius:0 11px 11px 0;
      font-size:.83rem; font-weight:590; line-height:1.8; margin:13px 0 0; padding:12px 14px;
    }
    mark { background:var(--mark); border-radius:3px; box-shadow:0 0 0 2px rgba(239,185,0,.32); color:#2d2600; font-weight:800; padding:1px 2px; }
    .evidence-actions { margin-top:12px; }
    .evidence-actions .button { background:rgba(255,255,255,.9); font-size:.68rem; min-height:32px; padding:5px 9px; }
    .context-details,.url-details { border-top:1px solid rgba(150,203,191,.65); color:var(--muted); font-size:.72rem; line-height:1.7; margin-top:12px; padding-top:9px; }
    details summary { color:var(--ink); cursor:pointer; font-weight:760; }
    .context { background:rgba(255,255,255,.7); border-radius:8px; margin-top:8px; padding:9px 10px; white-space:pre-line; }
    .raw-url { color:var(--brand-strong); display:block; margin-top:7px; overflow-wrap:anywhere; }
    .empty { background:rgba(255,255,255,.75); border:1px dashed var(--line-strong); border-radius:11px; color:var(--muted); padding:16px; }
    .empty p { margin:6px 0 0; }
    .report-footer { align-items:flex-start; border-top:1px solid var(--line); color:var(--muted); display:flex; font-size:.7rem; gap:20px; justify-content:space-between; line-height:1.6; margin-top:25px; padding-top:16px; }
    dialog { background:var(--surface); border:1px solid var(--line); border-radius:18px; box-shadow:0 24px 80px rgba(20,26,48,.28); color:var(--ink); max-width:min(640px,calc(100vw - 32px)); padding:0; width:100%; }
    dialog::backdrop { backdrop-filter:blur(3px); background:rgba(15,19,32,.56); }
    .dialog-head { align-items:center; border-bottom:1px solid var(--line); display:flex; justify-content:space-between; padding:17px 19px; }
    .dialog-head h2 { font-size:1rem; margin:0; }
    .icon-button { background:var(--surface-soft); border:1px solid var(--line); border-radius:9px; cursor:pointer; font-size:1rem; height:34px; width:34px; }
    .source-list { display:grid; gap:9px; margin:0; padding:17px 19px 21px; }
    .source-list li { background:var(--surface-soft); border:1px solid var(--line); border-radius:11px; list-style:none; padding:12px; }
    .source-list a { color:var(--brand-strong); font-size:.82rem; font-weight:800; text-decoration:none; }
    .source-list time { color:var(--muted); display:block; font-size:.67rem; margin-top:4px; }
    .dialog-note { color:var(--muted); font-size:.71rem; line-height:1.55; margin:0; padding:0 19px 18px; }
    @media (max-width:820px) {
      .mapping { grid-template-columns:1fr; }
      .connector { height:38px; }
      .connector::before { bottom:0; height:auto; left:50%; right:auto; top:0; width:1px; }
      .connector-icon { transform:rotate(90deg); }
      .verification-header { align-items:flex-start; flex-direction:column; gap:10px; }
      .claim-side,.evidence-side { padding:17px; }
      .report-footer { flex-direction:column; gap:8px; }
    }
    @media (max-width:620px) {
      .topbar-inner,.page { padding-left:14px; padding-right:14px; }
      .brand-note,.top-actions .button { display:none; }
      .answer-head { align-items:flex-start; padding:15px; }
      .answer-status { align-items:flex-end; flex-direction:column; }
      .answer-body { padding:21px 17px; }
      .answer-lead { font-size:.97rem; line-height:1.9; }
      .question-card { padding:12px 13px; }
      .source-line { flex-direction:column; }
      .match-badge { align-self:flex-start; }
    }
    @media (prefers-reduced-motion:reduce) { * { scroll-behavior:auto !important; transition:none !important; } }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">E</div>
        <div>
          <div class="brand-name">EvidenceReceipt</div>
          <div class="brand-note">回答と根拠の照合レポート</div>
        </div>
      </div>
      <div class="top-actions">
        <span class="status-pill"><span class="status-dot"></span>${claims.length}件を照合</span>
        <a class="button" href="../../index.html">保存履歴</a>
        <button class="button" type="button" data-open-sources>使用ソース ${run.sources.length}件</button>
      </div>
    </div>
  </header>

  <main class="page">
    <section class="question-card" aria-labelledby="question-label">
      <div class="question-icon" aria-hidden="true">Q</div>
      <div>
        <div class="section-label" id="question-label">あなたの質問</div>
        <p class="question-text">${escapeHtml(run.question)}</p>
      </div>
    </section>

    <section class="answer-card" aria-labelledby="answer-title">
      <header class="answer-head">
        <div class="answer-title-group">
          <div class="answer-avatar" aria-hidden="true">AI</div>
          <div>
            <h1 id="answer-title">AIの回答</h1>
            <div class="answer-meta">質問に対する最終回答・全文</div>
          </div>
        </div>
        <div class="answer-status">
          <span class="status-pill"><span class="status-dot"></span>直接根拠 ${directCount}</span>
${additionalStatuses ? `          ${additionalStatuses}` : ""}
        </div>
      </header>
      <div class="answer-body">
        <p class="answer-lead">${answer}</p>
        <div class="answer-note">
          <span aria-hidden="true">↳</span>
          <span><strong>下線ひとつが、右端の番号ひとつに対応する範囲です。</strong> 下線部分または番号を押すと、その主張と根拠へ移動します。</span>
        </div>
      </div>
    </section>

    <section aria-labelledby="verification-title">
      <header class="verification-header">
        <div>
          <h2 id="verification-title">回答を文ごとに照合</h2>
          <p>左がAIの主張、右がその主張を支える原文です。同じ番号で対応を固定しています。</p>
        </div>
        <div class="legend" role="group" aria-label="色の説明">
          <span class="legend-item"><span class="legend-swatch claim"></span>AI回答の主張</span>
          <span class="legend-item"><span class="legend-swatch evidence"></span>取得した根拠</span>
        </div>
      </header>
      <div class="mapping-list">${mappings}</div>
    </section>

    <footer class="report-footer">
      <span>このレポートは「AI回答と原文の対応」を示します。情報源の正確性や回答全体の妥当性は、必要に応じて人間が確認してください。</span>
      <span>${escapeHtml(title)}</span>
    </footer>
  </main>

  <dialog id="sources-dialog">
    <div class="dialog-head">
      <h2>この回答で使ったソース</h2>
      <button class="icon-button" type="button" aria-label="閉じる" data-close-sources>×</button>
    </div>
    <ul class="source-list">${sources}</ul>
    <p class="dialog-note">元ページと取得時点の保存版を使い、AI回答と原文の対応を確認できます。</p>
  </dialog>

  <script>
    const references = [...document.querySelectorAll("[data-reference]")];
    const answerClaims = [...document.querySelectorAll("[data-answer-claim]")];
    const mappings = [...document.querySelectorAll("[data-mapping]")];

    function showMapping(index) {
      const target = mappings[index];
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    for (const reference of references) {
      reference.addEventListener("click", (event) => {
        event.stopPropagation();
        showMapping(Number(reference.dataset.reference));
        reference.blur();
      });
    }
    for (const answerClaim of answerClaims) {
      answerClaim.addEventListener("click", () => showMapping(Number(answerClaim.dataset.answerClaim)));
    }

    const dialog = document.querySelector("#sources-dialog");
    for (const button of document.querySelectorAll("[data-open-sources]")) {
      button.addEventListener("click", () => dialog.showModal());
    }
    document.querySelector("[data-close-sources]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  </script>
</body>
</html>`;
}
