export const RECEIPT_SCHEMA_VERSION = 2 as const;

export type ClaimType = "direct" | "synthesis" | "inference" | "unsupported";

export interface AppConfig {
  dataDir: string;
  fetchTimeoutMs: number;
  maxResponseBytes: number;
  allowPrivateNetworks: boolean;
  browserExecutablePath?: string;
}

export interface CaptureSourcesInput {
  question: string;
  urls: string[];
  maxEvidence?: number;
  renderDynamic?: boolean;
}

export interface PublishReceiptInput {
  runId: string;
  title?: string;
  claims: ClaimInput[];
}

export interface ClaimInput {
  text: string;
  type: ClaimType;
  evidenceIds: string[];
  key?: boolean;
  /** Optional verbatim selections from the cited excerpts, keyed by evidence ID. */
  evidenceQuotes?: Record<string, string>;
}

export interface SourceBlock {
  id: string;
  tag: string;
  text: string;
  heading?: string;
  segments?: string[];
}

export interface ClaimCitation {
  claimIndex: number;
  evidenceId: string;
  exactText?: string;
  prefix?: string;
  suffix?: string;
  textFragmentUrl?: string;
  snapshotUrl: string;
  matchScore: number;
  /** Position selection method, not a truth/confidence rating. */
  matchMethod?: "lexical" | "provided";
}

export interface SourceRecord {
  id: string;
  requestedUrl: string;
  finalUrl: string;
  title: string;
  retrievedAt: string;
  contentType: string;
  contentHash: string;
  fetchMode: "http" | "browser";
  blocks: SourceBlock[];
  snapshotFile: string;
  textFile: string;
}

export interface SourceFailure {
  url: string;
  error: string;
}

export interface EvidenceItem {
  id: string;
  sourceId: string;
  blockId: string;
  sourceTitle: string;
  quote: string;
  before: string;
  after: string;
  heading?: string;
  originalUrl: string;
  textFragmentUrl: string;
  snapshotFile: string;
  snapshotAnchor: string;
  score: number;
}

export interface RunRecord {
  schemaVersion: typeof RECEIPT_SCHEMA_VERSION;
  id: string;
  question: string;
  createdAt: string;
  sources: SourceRecord[];
  failures: SourceFailure[];
  evidence: EvidenceItem[];
}

export interface ReceiptRecord {
  schemaVersion: typeof RECEIPT_SCHEMA_VERSION;
  runId: string;
  title: string;
  question: string;
  publishedAt: string;
  claims: ClaimInput[];
  citations: ClaimCitation[];
  reportFile: string;
}

export interface CaptureSourcesResult {
  runId: string;
  question: string;
  evidence: EvidenceItem[];
  sources: Array<Pick<SourceRecord, "id" | "title" | "finalUrl" | "retrievedAt">>;
  failures: SourceFailure[];
  runDirectory: string;
}

export interface PublishReceiptResult {
  runId: string;
  reportPath: string;
  reportUrl: string;
  receiptPath: string;
  historyPath: string;
  historyUrl: string;
}

export interface FetchedPage {
  requestedUrl: string;
  finalUrl: string;
  html: string;
  contentType: string;
  fetchMode: "http" | "browser";
}

export interface ExtractedPage {
  title: string;
  blocks: SourceBlock[];
  text: string;
}
