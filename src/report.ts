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
      return "直接根拠";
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
      )}" target="_blank" rel="noreferrer noopener">元ページの該当箇所（マーカー）↗</a>`
    : `<span class="button disabled" title="主張に対応する一意な文字列を特定できませんでした">元ページでは位置を特定できません</span>`;
  const snapshotUrl =
    citation?.snapshotUrl ??
    `${evidence.snapshotFile}#${encodeURIComponent(evidence.snapshotAnchor)}`;

  return `<article class="evidence-card">
    <div class="evidence-meta">
      <span class="evidence-id">${escapeHtml(evidence.id)}</span>
      <div>
        <div class="source-title">${escapeHtml(evidence.sourceTitle)}</div>
        <div class="source-kind">取得済みの原文</div>
      </div>
    </div>
    ${shared}
    <blockquote>${highlightedQuote(evidence.quote, citation?.exactText)}</blockquote>
    ${
      context
        ? `<details class="context-details">
            <summary>前後の文章を見る</summary>
            <div class="context">${escapeHtml(context)}</div>
          </details>`
        : ""
    }
    <div class="actions">
      ${originalAction}
      <a class="button" href="${escapeHtml(
        snapshotUrl
      )}" target="_blank" rel="noreferrer noopener">保存版の正確な位置</a>
    </div>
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

function keyClaimIndexes(claims: ClaimInput[]): number[] {
  const explicit = claims
    .map((claim, index) => (claim.key ? index : -1))
    .filter((index) => index >= 0);
  if (explicit.length > 0) {
    return explicit;
  }

  const supported = claims
    .map((claim, index) =>
      claim.type === "direct" || claim.type === "synthesis" ? index : -1
    )
    .filter((index) => index >= 0)
    .slice(0, 2);
  return supported.length > 0 ? supported : [0];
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

  const keys = keyClaimIndexes(claims);
  const primaryKey = claims[keys[0] ?? 0] ?? claims[0]!;
  const supportingKeys = keys
    .slice(1)
    .map((index) => `<li>${escapeHtml(claims[index]!.text)}</li>`)
    .join("");

  const claimButtons = claims
    .map(
      (claim, index) => `<button class="claim${
        index === 0 ? " active" : ""
      }" type="button" data-claim="${index}">
        <span class="claim-number">C${index + 1}</span>
        <span class="claim-text">${escapeHtml(claim.text)}</span>
        <span class="claim-footer">
          <span class="badge badge-${escapeHtml(claim.type)}">${escapeHtml(
            claimTypeLabel(claim.type)
          )}</span>
          ${keys.includes(index) ? '<span class="key-mark">● 結論に掲載</span>' : ""}
        </span>
      </button>`
    )
    .join("\n");

  const panels = claims
    .map((claim, claimIndex) => {
      const evidence = claim.evidenceIds
        .map((evidenceId) => evidenceById.get(evidenceId))
        .filter((item): item is EvidenceItem => Boolean(item));
      const content =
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
      return `<section class="panel${
        claimIndex === 0 ? " active" : ""
      }" data-panel="${claimIndex}">
        <header class="panel-header">
          <div class="panel-kicker">
            <span>C${claimIndex + 1}</span>
            <span class="badge badge-${escapeHtml(claim.type)}">${escapeHtml(
              claimTypeLabel(claim.type)
            )}</span>
            <span>${evidence.length}件の根拠</span>
          </div>
          <h2>${escapeHtml(claim.text)}</h2>
        </header>
        <div class="evidence-stack">${content}</div>
      </section>`;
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
  const inferenceCount = claims.filter(({ type }) => type === "inference").length;
  const unsupportedCount = claims.filter(
    ({ type }) => type === "unsupported"
  ).length;

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)} - EvidenceReceipt</title>
  <style>
    :root {
      color-scheme: light;
      --page: #eef1f8; --surface: #fff; --soft: #f7f8fc; --ink: #172033;
      --muted: #667085; --line: #dce2ee; --accent: #5d5fef;
      --accent-strong: #4547d9; --accent-soft: #eeefff;
      --success: #147d68; --success-soft: #e5f7f2;
      --warning: #98600c; --warning-soft: #fff4d8;
      --danger: #a13a33; --danger-soft: #ffebe8;
      --shadow: 0 14px 36px rgba(40,48,79,.09);
      font-family: Inter, "Noto Sans JP", "Yu Gothic UI", system-ui, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        color-scheme: dark; --page: #0f1320; --surface: #181d2b; --soft: #202636;
        --ink: #f3f5fa; --muted: #aab2c3; --line: #323a4f;
        --accent: #a5a6ff; --accent-strong: #c0c1ff; --accent-soft: #2c2d56;
        --success: #75d9c5; --success-soft: #193e39;
        --warning: #f4c56f; --warning-soft: #49391e;
        --danger: #ffaaa4; --danger-soft: #4c2828;
        --shadow: 0 14px 36px rgba(0,0,0,.24);
      }
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; }
    body { margin: 0; background: var(--page); color: var(--ink); overflow: hidden; }
    button, a { font: inherit; }
    button { color: inherit; }
    a { color: var(--accent-strong); }
    .app { display: grid; grid-template-rows: auto auto minmax(0,1fr); height: 100%; }
    .topbar {
      align-items: center; background: var(--surface); border-bottom: 1px solid var(--line);
      display: flex; gap: 18px; justify-content: space-between; min-height: 62px;
      padding: 10px clamp(18px,3vw,42px);
    }
    .brand { align-items: center; display: flex; gap: 12px; min-width: 0; }
    .brand-mark {
      align-items: center; background: linear-gradient(135deg,var(--accent),#8b5cf6);
      border-radius: 11px; color: #fff; display: inline-flex; font-weight: 900;
      height: 38px; justify-content: center; width: 38px;
    }
    .brand-name { font-weight: 850; }
    .brand-note { color: var(--muted); font-size: .72rem; margin-top: 3px; }
    .top-actions, .summary-actions, .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .button {
      align-items: center; background: var(--surface); border: 1px solid var(--line);
      border-radius: 10px; cursor: pointer; display: inline-flex; font-size: .78rem;
      font-weight: 750; justify-content: center; min-height: 36px; padding: 7px 11px;
      text-decoration: none;
    }
    .button:hover { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .button.disabled { color: var(--muted); cursor: not-allowed; }
    .answer-summary {
      align-items: stretch; background: radial-gradient(circle at 85% 10%,rgba(139,92,246,.13),transparent 32%),var(--surface);
      border-bottom: 1px solid var(--line); display: grid; gap: 24px;
      grid-template-columns: minmax(0,1fr) minmax(280px,390px);
      padding: 20px clamp(18px,3vw,42px);
    }
    .summary-main { align-self: center; min-width: 0; }
    .eyebrow {
      color: var(--accent-strong); font-size: .72rem; font-weight: 900;
      letter-spacing: .13em; margin-bottom: 7px; text-transform: uppercase;
    }
    .summary-main h1 {
      font-size: clamp(1.35rem,2.15vw,1.95rem); letter-spacing: -.03em;
      line-height: 1.4; margin: 0; max-width: 980px;
    }
    .summary-list { color: var(--muted); font-size: .86rem; line-height: 1.55; margin: 7px 0 0; padding-left: 21px; }
    .question { color: var(--muted); font-size: .76rem; margin: 8px 0 0; }
    .summary-actions { margin-top: 13px; }
    .verification {
      align-self: center; background: color-mix(in srgb,var(--surface) 86%,var(--accent-soft));
      border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow); padding: 15px;
    }
    .verification-head {
      align-items: center; display: flex; font-size: .82rem; font-weight: 850;
      justify-content: space-between; margin-bottom: 11px;
    }
    .verified { color: var(--success); font-size: .7rem; }
    .metrics { display: grid; gap: 8px; grid-template-columns: repeat(4,1fr); }
    .metric {
      background: var(--surface); border: 1px solid var(--line); border-radius: 11px;
      min-width: 0; padding: 8px 5px; text-align: center;
    }
    .metric strong { display: block; font-size: 1.08rem; }
    .metric span { color: var(--muted); display: block; font-size: .62rem; margin-top: 3px; white-space: nowrap; }
    .workspace { display: grid; grid-template-columns: minmax(330px,390px) minmax(0,1fr); min-height: 0; }
    .claims-pane, .viewer { min-height: 0; min-width: 0; overflow: auto; scrollbar-color: var(--line) transparent; }
    .claims-pane {
      background: color-mix(in srgb,var(--page) 82%,var(--surface));
      border-right: 1px solid var(--line); padding: 18px;
    }
    .pane-head {
      align-items: end; display: flex; gap: 12px; justify-content: space-between; margin-bottom: 11px;
    }
    .pane-head h2 { font-size: .92rem; margin: 0; }
    .pane-head span { color: var(--muted); font-size: .68rem; }
    .claim-list { display: grid; gap: 8px; }
    .claim {
      background: var(--surface); border: 1px solid var(--line); border-radius: 13px;
      cursor: pointer; display: grid; gap: 6px 9px; grid-template-columns: auto 1fr;
      padding: 12px; text-align: left; width: 100%;
    }
    .claim:hover, .claim.active { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .claim.active { background: color-mix(in srgb,var(--surface) 80%,var(--accent-soft)); }
    .claim-number { color: var(--accent-strong); font-size: .78rem; font-weight: 900; line-height: 1.55; }
    .claim-text { font-size: .79rem; line-height: 1.5; }
    .claim-footer { align-items: center; display: flex; gap: 6px; grid-column: 2; }
    .badge { border-radius: 999px; display: inline-flex; font-size: .62rem; font-weight: 850; padding: 3px 8px; }
    .badge-direct { background: var(--success-soft); color: var(--success); }
    .badge-synthesis, .badge-inference { background: var(--warning-soft); color: var(--warning); }
    .badge-unsupported { background: var(--danger-soft); color: var(--danger); }
    .key-mark { color: var(--accent-strong); font-size: .61rem; font-weight: 850; }
    .viewer { padding: 20px clamp(20px,3vw,42px) 40px; }
    .panel { display: none; margin: 0 auto; max-width: 1040px; }
    .panel.active { display: block; }
    .panel-header { margin-bottom: 14px; }
    .panel-kicker {
      align-items: center; color: var(--accent-strong); display: flex;
      font-size: .7rem; font-weight: 900; gap: 7px; letter-spacing: .04em;
    }
    .panel-header h2 { font-size: clamp(1.08rem,1.7vw,1.45rem); line-height: 1.5; margin: 6px 0 0; }
    .evidence-stack { display: grid; gap: 13px; }
    .evidence-card {
      background: var(--surface); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: var(--shadow); padding: clamp(15px,2vw,21px);
    }
    .evidence-meta { align-items: flex-start; display: flex; gap: 9px; }
    .evidence-id {
      background: var(--accent); border-radius: 8px; color: #fff;
      flex: 0 0 auto; font-size: .72rem; font-weight: 900; padding: 5px 8px;
    }
    .source-title { font-size: .81rem; font-weight: 800; line-height: 1.4; }
    .source-kind { color: var(--muted); font-size: .67rem; margin-top: 2px; }
    .shared {
      background: var(--accent-soft); border-radius: 8px; color: var(--accent-strong);
      display: inline-block; font-size: .66rem; font-weight: 800; margin-top: 11px; padding: 5px 8px;
    }
    blockquote {
      background: var(--soft); border-left: 4px solid var(--accent); border-radius: 0 12px 12px 0;
      font-size: clamp(.88rem,1.1vw,.98rem); font-weight: 630; line-height: 1.75;
      margin: 14px 0; padding: 14px 16px;
    }
    blockquote mark {
      background: #d9c7ff; border-radius: 3px; color: #1f1740; outline: 2px solid #7c5ce5; padding: 1px 2px;
    }
    .context-details, .url-details {
      border-top: 1px solid var(--line); color: var(--muted);
      font-size: .79rem; line-height: 1.65; margin-top: 12px; padding-top: 10px;
    }
    details summary { color: var(--ink); cursor: pointer; font-weight: 750; }
    .context { background: var(--soft); border-radius: 9px; margin-top: 9px; padding: 11px; white-space: pre-line; }
    .actions { margin-top: 13px; }
    .raw-url { display: block; font-size: .72rem; margin-top: 7px; overflow-wrap: anywhere; }
    .empty { background: var(--surface); border: 1px dashed var(--line); border-radius: 14px; color: var(--muted); padding: 22px; }
    dialog {
      background: var(--surface); border: 1px solid var(--line); border-radius: 18px;
      box-shadow: 0 24px 80px rgba(20,26,48,.28); color: var(--ink);
      max-width: min(680px,calc(100vw - 32px)); padding: 0; width: 100%;
    }
    dialog::backdrop { background: rgba(15,19,32,.56); backdrop-filter: blur(3px); }
    .dialog-head {
      align-items: center; border-bottom: 1px solid var(--line); display: flex;
      justify-content: space-between; padding: 17px 19px;
    }
    .dialog-head h2 { font-size: 1rem; margin: 0; }
    .icon-button {
      background: var(--soft); border: 1px solid var(--line); border-radius: 9px;
      cursor: pointer; font-size: 1rem; height: 34px; width: 34px;
    }
    .source-list { display: grid; gap: 9px; margin: 0; padding: 17px 19px 21px; }
    .source-list li { background: var(--soft); border: 1px solid var(--line); border-radius: 11px; list-style: none; padding: 12px; }
    .source-list a { font-size: .82rem; font-weight: 780; line-height: 1.45; }
    .source-list time { color: var(--muted); display: block; font-size: .67rem; margin-top: 4px; }
    .disclaimer { color: var(--muted); font-size: .72rem; line-height: 1.55; padding: 0 19px 18px; }
    @media (max-width: 900px) {
      body { overflow: auto; }
      .app { display: block; height: auto; }
      .answer-summary, .workspace { grid-template-columns: 1fr; min-width: 0; width: 100%; }
      .claims-pane, .viewer { overflow: visible; }
      .claims-pane { border-bottom: 1px solid var(--line); border-right: 0; }
      .claim-list { display: flex; max-width: 100%; overflow-x: auto; padding-bottom: 5px; scroll-snap-type: x mandatory; }
      .claim { flex: 0 0 min(82vw,330px); scroll-snap-align: start; }
    }
    @media (max-width: 620px) {
      .brand-note, .history-button { display: none; }
      .topbar, .answer-summary, .claims-pane, .viewer { padding-left: 14px; padding-right: 14px; }
      .answer-summary { gap: 15px; }
      .metrics { grid-template-columns: repeat(2,1fr); }
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">E</div>
        <div>
          <div class="brand-name">EvidenceReceipt</div>
          <div class="brand-note">${escapeHtml(title)}</div>
        </div>
      </div>
      <div class="top-actions">
        <a class="button history-button" href="../../index.html">保存履歴</a>
        <button class="button" type="button" data-open-sources>ソース ${run.sources.length}件</button>
      </div>
    </header>
    <section class="answer-summary" aria-labelledby="answer-title">
      <div class="summary-main">
        <div class="eyebrow">結論</div>
        <h1 id="answer-title">${escapeHtml(primaryKey.text)}</h1>
        ${supportingKeys ? `<ul class="summary-list">${supportingKeys}</ul>` : ""}
        <p class="question">質問: ${escapeHtml(run.question)}</p>
        <div class="summary-actions">
          <button class="button primary" type="button" data-focus-evidence>結論の根拠を見る</button>
          <button class="button" type="button" data-open-sources>使ったソース</button>
        </div>
      </div>
      <aside class="verification" aria-label="検証状況">
        <div class="verification-head">
          <span>検証状況</span><span class="verified">● レポート作成済み</span>
        </div>
        <div class="metrics">
          <div class="metric"><strong>${claims.length}</strong><span>主張</span></div>
          <div class="metric"><strong>${directCount}</strong><span>直接根拠</span></div>
          <div class="metric"><strong>${inferenceCount}</strong><span>AI推論</span></div>
          <div class="metric"><strong>${unsupportedCount}</strong><span>根拠不足</span></div>
        </div>
      </aside>
    </section>
    <main class="workspace">
      <nav class="claims-pane" aria-label="検証済みの主張">
        <div class="pane-head"><h2>検証済みの主張</h2><span>選ぶと根拠を表示</span></div>
        <div class="claim-list">${claimButtons}</div>
      </nav>
      <section class="viewer" id="evidence-viewer" aria-live="polite">${panels}</section>
    </main>
  </div>
  <dialog id="sources-dialog">
    <div class="dialog-head">
      <h2>この回答で使ったソース</h2>
      <button class="icon-button" type="button" aria-label="閉じる" data-close-sources>×</button>
    </div>
    <ul class="source-list">${sources}</ul>
    <p class="disclaimer">このレポートは引用箇所との対応を示します。情報源の正確性とAIの解釈が妥当かどうかは、人間が確認してください。</p>
  </dialog>
  <script>
    const claims = [...document.querySelectorAll("[data-claim]")];
    const panels = [...document.querySelectorAll("[data-panel]")];
    const viewer = document.querySelector("#evidence-viewer");
    function selectClaim(index, scrollOnMobile) {
      for (const item of claims) item.classList.toggle("active", item.dataset.claim === String(index));
      for (const panel of panels) panel.classList.toggle("active", panel.dataset.panel === String(index));
      viewer.scrollTop = 0;
      if (scrollOnMobile && matchMedia("(max-width: 900px)").matches) {
        viewer.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    for (const claim of claims) {
      claim.addEventListener("click", () => selectClaim(Number(claim.dataset.claim), true));
    }
    document.querySelector("[data-focus-evidence]").addEventListener("click", () => selectClaim(0, true));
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
