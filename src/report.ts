import type { ClaimInput, EvidenceItem, RunRecord } from "./types.js";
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

function evidenceCard(evidence: EvidenceItem): string {
  const contextBefore = evidence.before
    ? `<p class="context">${escapeHtml(evidence.before)}</p>`
    : "";
  const contextAfter = evidence.after
    ? `<p class="context">${escapeHtml(evidence.after)}</p>`
    : "";
  const heading = evidence.heading
    ? `<p class="heading">${escapeHtml(evidence.heading)}</p>`
    : "";
  const snapshotUrl = `${evidence.snapshotFile}#${encodeURIComponent(evidence.snapshotAnchor)}`;

  return `<article class="evidence-card">
    <div class="evidence-meta">
      <span class="evidence-id">${escapeHtml(evidence.id)}</span>
      <span>${escapeHtml(evidence.sourceTitle)}</span>
    </div>
    ${heading}
    ${contextBefore}
    <blockquote>${escapeHtml(evidence.quote)}</blockquote>
    ${contextAfter}
    <div class="actions">
      <a href="${escapeHtml(evidence.textFragmentUrl)}" target="_blank" rel="noreferrer noopener">元ページの該当箇所</a>
      <a href="${escapeHtml(snapshotUrl)}" target="_blank" rel="noreferrer noopener">取得時点の保存版</a>
    </div>
    <details>
      <summary>URLを確認</summary>
      <a class="raw-url" href="${escapeHtml(evidence.originalUrl)}" target="_blank" rel="noreferrer noopener">${escapeHtml(evidence.originalUrl)}</a>
    </details>
  </article>`;
}

export function renderReceiptHtml(
  run: RunRecord,
  claims: ClaimInput[],
  title: string
): string {
  const evidenceById = new Map(run.evidence.map((evidence) => [evidence.id, evidence]));

  const claimButtons = claims
    .map(
      (claim, index) => `<button class="claim${index === 0 ? " active" : ""}" data-claim="${index}">
        <span class="claim-number">C${index + 1}</span>
        <span class="claim-text">${escapeHtml(claim.text)}</span>
        <span class="badge badge-${escapeHtml(claim.type)}">${escapeHtml(
          claimTypeLabel(claim.type)
        )}</span>
      </button>`
    )
    .join("\n");

  const panels = claims
    .map((claim, index) => {
      const evidence = claim.evidenceIds
        .map((evidenceId) => evidenceById.get(evidenceId))
        .filter((item): item is EvidenceItem => Boolean(item));
      const content =
        evidence.length > 0
          ? evidence.map(evidenceCard).join("\n")
          : `<div class="empty">
              <strong>この主張に直接結び付いた根拠はないよ。</strong>
              <p>推論または根拠不足として、人間による追加確認が必要です。</p>
            </div>`;

      return `<section class="panel${index === 0 ? " active" : ""}" data-panel="${index}">
        <header class="panel-header">
          <span>C${index + 1}</span>
          <h2>${escapeHtml(claim.text)}</h2>
        </header>
        ${content}
      </section>`;
    })
    .join("\n");

  const sources = run.sources
    .map(
      (source) => `<li>
        <a href="${escapeHtml(source.finalUrl)}" target="_blank" rel="noreferrer noopener">${escapeHtml(source.title)}</a>
        <span>${escapeHtml(source.retrievedAt)}</span>
      </li>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)} - EvidenceReceipt</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f4f6fb;
      --panel: #fff;
      --text: #19202c;
      --muted: #667085;
      --line: #dce2ec;
      --accent: #635bff;
      --accent-soft: #eeecff;
      --quote: #f7f8fc;
      font-family: Inter, "Noto Sans JP", system-ui, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #101218;
        --panel: #191d27;
        --text: #eef1f7;
        --muted: #a8b0c0;
        --line: #303747;
        --accent: #9d98ff;
        --accent-soft: #282445;
        --quote: #212632;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); }
    a { color: var(--accent); }
    .page-header { padding: 28px clamp(20px, 5vw, 64px); background: var(--panel); border-bottom: 1px solid var(--line); }
    .eyebrow { color: var(--accent); font-size: .78rem; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
    h1 { margin: 8px 0; font-size: clamp(1.5rem, 3vw, 2.35rem); }
    .question { color: var(--muted); margin: 0; }
    .layout { display: grid; grid-template-columns: minmax(300px, 42%) minmax(0, 58%); min-height: calc(100vh - 150px); }
    .claims { border-right: 1px solid var(--line); padding: 22px; }
    .claims h2 { font-size: .9rem; color: var(--muted); margin: 0 0 14px; }
    .claim { width: 100%; border: 1px solid var(--line); border-radius: 14px; background: var(--panel); color: var(--text); display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; padding: 16px; margin-bottom: 12px; text-align: left; cursor: pointer; }
    .claim:hover, .claim.active { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .claim-number { color: var(--accent); font-weight: 800; }
    .claim-text { line-height: 1.65; }
    .badge { grid-column: 2; justify-self: start; border-radius: 999px; padding: 3px 9px; font-size: .72rem; font-weight: 700; background: var(--accent-soft); }
    .badge-unsupported { background: #ffe4e2; color: #9a2217; }
    .viewer { padding: 22px clamp(20px, 4vw, 48px) 60px; overflow: auto; }
    .panel { display: none; }
    .panel.active { display: block; }
    .panel-header { margin-bottom: 20px; }
    .panel-header span { color: var(--accent); font-weight: 800; }
    .panel-header h2 { font-size: 1.25rem; line-height: 1.6; margin: 6px 0; }
    .evidence-card { border: 1px solid var(--line); border-radius: 16px; background: var(--panel); margin-bottom: 18px; padding: 20px; }
    .evidence-meta { display: flex; gap: 10px; align-items: center; color: var(--muted); font-size: .86rem; }
    .evidence-id { border-radius: 7px; background: var(--accent); color: #fff; font-weight: 800; padding: 3px 7px; }
    .heading { font-weight: 750; margin: 18px 0 8px; }
    blockquote { background: var(--quote); border-left: 4px solid var(--accent); border-radius: 0 10px 10px 0; line-height: 1.8; margin: 10px 0; padding: 14px 16px; }
    .context { color: var(--muted); line-height: 1.65; font-size: .9rem; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
    .actions a { border: 1px solid var(--accent); border-radius: 9px; padding: 8px 11px; text-decoration: none; font-weight: 700; }
    details { margin-top: 14px; color: var(--muted); }
    .raw-url { display: block; overflow-wrap: anywhere; margin-top: 8px; font-size: .8rem; }
    .empty { border: 1px dashed var(--line); border-radius: 14px; padding: 24px; color: var(--muted); }
    .sources { background: var(--panel); border-top: 1px solid var(--line); padding: 28px clamp(20px, 5vw, 64px); }
    .sources li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin: 10px 0; }
    .sources span { color: var(--muted); font-size: .82rem; }
    @media (max-width: 800px) {
      .layout { grid-template-columns: 1fr; }
      .claims { border-right: 0; border-bottom: 1px solid var(--line); }
    }
  </style>
</head>
<body>
  <header class="page-header">
    <div class="eyebrow">EvidenceReceipt</div>
    <h1>${escapeHtml(title)}</h1>
    <p class="question">質問: ${escapeHtml(run.question)}</p>
    <p><a href="../../index.html">保存済みレポートの一覧</a></p>
  </header>
  <main class="layout">
    <nav class="claims" aria-label="回答の主張">
      <h2>回答を選ぶと対応する原文を表示</h2>
      ${claimButtons}
    </nav>
    <div class="viewer">${panels}</div>
  </main>
  <footer class="sources">
    <h2>取得したソース</h2>
    <ul>${sources}</ul>
    <p>このレポートは引用箇所との対応を示します。情報源自体の正確性と、AIの解釈が妥当かどうかは人間が確認してください。</p>
  </footer>
  <script>
    const claims = [...document.querySelectorAll("[data-claim]")];
    const panels = [...document.querySelectorAll("[data-panel]")];
    for (const claim of claims) {
      claim.addEventListener("click", () => {
        const selected = claim.getAttribute("data-claim");
        for (const item of claims) item.classList.toggle("active", item === claim);
        for (const panel of panels) panel.classList.toggle("active", panel.getAttribute("data-panel") === selected);
      });
    }
  </script>
</body>
</html>`;
}
