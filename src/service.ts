import { pathToFileURL } from "node:url";

import { fetchBrowserPage, findBrowserExecutable } from "./browser.js";
import { buildClaimCitations } from "./citations.js";
import { extractPage } from "./extractor.js";
import { fetchHttpPage } from "./fetcher.js";
import { rankEvidence } from "./ranker.js";
import { renderReceiptHtml } from "./report.js";
import {
  loadRun,
  resolveRunDirectory,
  saveReceipt,
  saveRun
} from "./storage.js";
import {
  RECEIPT_SCHEMA_VERSION,
  type AppConfig,
  type CaptureSourcesInput,
  type CaptureSourcesResult,
  type ClaimInput,
  type FetchedPage,
  type PublishReceiptInput,
  type PublishReceiptResult,
  type RunRecord,
  type SourceFailure,
  type SourceRecord
} from "./types.js";
import { createRunId, sha256 } from "./utils.js";
import { validateEvidenceQuotes } from "./validation.js";

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  operation: (value: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      const value = values[index];
      if (value !== undefined) {
        results[index] = await operation(value, index);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, () => worker())
  );
  return results;
}

function validateCaptureInput(input: CaptureSourcesInput): {
  question: string;
  urls: string[];
  maxEvidence: number;
  renderDynamic: boolean;
} {
  const question = input.question.trim();
  if (question.length < 2 || question.length > 2_000) {
    throw new Error("question must contain between 2 and 2,000 characters.");
  }

  const urls = [...new Set(input.urls.map((url) => url.trim()).filter(Boolean))];
  if (urls.length === 0 || urls.length > 10) {
    throw new Error("Provide between 1 and 10 unique source URLs.");
  }

  return {
    question,
    urls,
    maxEvidence: Math.max(1, Math.min(input.maxEvidence ?? 12, 30)),
    renderDynamic: input.renderDynamic ?? true
  };
}

function validateClaims(claims: ClaimInput[], evidenceIds: Set<string>): ClaimInput[] {
  if (claims.length === 0 || claims.length > 50) {
    throw new Error("Provide between 1 and 50 claims.");
  }

  const seenClaims = new Map<string, number>();
  let keyClaimCount = 0;

  return claims.map((claim, index) => {
    const text = claim.text.trim();
    if (!text || text.length > 4_000) {
      throw new Error(`Claim ${index + 1} must contain between 1 and 4,000 characters.`);
    }

    const ids = [...new Set(claim.evidenceIds)];
    for (const evidenceId of ids) {
      if (!evidenceIds.has(evidenceId)) {
        throw new Error(`Claim ${index + 1} references unknown evidence ID: ${evidenceId}`);
      }
    }
    if (claim.type === "direct" && ids.length === 0) {
      throw new Error(`Direct claim ${index + 1} must reference at least one evidence ID.`);
    }
    if (claim.type === "unsupported" && ids.length > 0) {
      throw new Error(`Unsupported claim ${index + 1} must not reference evidence.`);
    }

    const duplicateKey = text.normalize("NFKC").toLowerCase();
    const previousIndex = seenClaims.get(duplicateKey);
    if (previousIndex !== undefined) {
      throw new Error(
        `Claim ${index + 1} duplicates claim ${previousIndex + 1}. Merge duplicate claims before publishing.`
      );
    }
    seenClaims.set(duplicateKey, index);

    if (claim.key) {
      keyClaimCount += 1;
      if (keyClaimCount > 3) {
        throw new Error("Mark at most 3 claims as key conclusions.");
      }
    }

    return {
      text,
      type: claim.type,
      evidenceIds: ids,
      ...(claim.key ? { key: true } : {}),
      ...(claim.evidenceQuotes !== undefined ? { evidenceQuotes: claim.evidenceQuotes } : {})
    };
  });
}

export class EvidenceReceiptService {
  public constructor(private readonly config: AppConfig) {}

  private async retrieve(url: string, renderDynamic: boolean): Promise<{
    fetched: FetchedPage;
    title: string;
    text: string;
    blocks: ReturnType<typeof extractPage>["blocks"];
  }> {
    const httpPage = await fetchHttpPage(url, this.config);
    const httpExtracted = extractPage(httpPage);
    const needsBrowser = httpExtracted.text.length < 240 || httpExtracted.blocks.length < 2;

    if (renderDynamic && needsBrowser && (await findBrowserExecutable(this.config))) {
      try {
        const browserPage = await fetchBrowserPage(url, this.config);
        const browserExtracted = extractPage(browserPage);
        if (browserExtracted.text.length > httpExtracted.text.length) {
          return {
            fetched: browserPage,
            ...browserExtracted
          };
        }
      } catch {
        // Keep the valid HTTP result. Browser rendering is a best-effort fallback.
      }
    }

    if (httpExtracted.blocks.length === 0) {
      throw new Error("No readable text was found on the page.");
    }
    return {
      fetched: httpPage,
      ...httpExtracted
    };
  }

  public async captureSources(input: CaptureSourcesInput): Promise<CaptureSourcesResult> {
    const validated = validateCaptureInput(input);
    const runId = createRunId();

    const outcomes = await mapWithConcurrency(
      validated.urls,
      4,
      async (url, index): Promise<SourceRecord | SourceFailure> => {
        try {
          const result = await this.retrieve(url, validated.renderDynamic);
          const id = `S${index + 1}`;
          return {
            id,
            requestedUrl: url,
            finalUrl: result.fetched.finalUrl,
            title: result.title,
            retrievedAt: new Date().toISOString(),
            contentType: result.fetched.contentType,
            contentHash: sha256(result.text),
            fetchMode: result.fetched.fetchMode,
            blocks: result.blocks,
            snapshotFile: `sources/${id}.html`,
            textFile: `sources/${id}.txt`
          };
        } catch (error) {
          return {
            url,
            error: error instanceof Error ? error.message : String(error)
          };
        }
      }
    );

    const sources = outcomes.filter(
      (outcome): outcome is SourceRecord => "id" in outcome
    );
    const failures = outcomes.filter(
      (outcome): outcome is SourceFailure => "error" in outcome
    );
    if (sources.length === 0) {
      throw new Error(
        `Every source failed: ${failures.map(({ url, error }) => `${url}: ${error}`).join("; ")}`
      );
    }

    const run: RunRecord = {
      schemaVersion: RECEIPT_SCHEMA_VERSION,
      id: runId,
      question: validated.question,
      createdAt: new Date().toISOString(),
      sources,
      failures,
      evidence: rankEvidence(validated.question, sources, validated.maxEvidence)
    };
    const directory = await saveRun(this.config, run);

    return {
      runId,
      question: run.question,
      evidence: run.evidence,
      sources: run.sources.map(({ id, title, finalUrl, retrievedAt }) => ({
        id,
        title,
        finalUrl,
        retrievedAt
      })),
      failures: run.failures,
      runDirectory: directory
    };
  }

  public async publishReceipt(input: PublishReceiptInput): Promise<PublishReceiptResult> {
    const run = await loadRun(this.config, input.runId);
    const evidenceIds = new Set(run.evidence.map(({ id }) => id));
    const claims = validateClaims(input.claims, evidenceIds);
    validateEvidenceQuotes(claims, run.evidence);

    for (const evidence of run.evidence) {
      const source = run.sources.find(({ id }) => id === evidence.sourceId);
      const block = source?.blocks.find(({ id }) => id === evidence.blockId);
      const quoteWithoutEllipsis = evidence.quote.replace(/^…|…$/gu, "");
      if (!source || !block || !block.text.includes(quoteWithoutEllipsis)) {
        throw new Error(`Stored evidence ${evidence.id} no longer matches its source snapshot.`);
      }
    }

    const title = input.title?.trim() || run.question;
    const citations = buildClaimCitations(run, claims);
    const receipt = {
      schemaVersion: RECEIPT_SCHEMA_VERSION,
      runId: run.id,
      title,
      question: run.question,
      publishedAt: new Date().toISOString(),
      claims,
      citations,
      reportFile: "report.html"
    };
    const reportHtml = renderReceiptHtml(run, claims, citations, title);
    // Republish upgrades the safe viewer of older runs without re-fetching source data.
    await saveRun(this.config, run);
    const { reportPath, receiptPath, historyPath } = await saveReceipt(
      this.config,
      receipt,
      reportHtml
    );

    return {
      runId: run.id,
      reportPath,
      reportUrl: pathToFileURL(reportPath).toString(),
      receiptPath,
      historyPath,
      historyUrl: pathToFileURL(historyPath).toString()
    };
  }

  public runDirectory(runId: string): string {
    return resolveRunDirectory(this.config, runId);
  }
}
