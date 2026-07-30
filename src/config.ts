import os from "node:os";
import path from "node:path";

import type { AppConfig } from "./types.js";

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function enabled(value: string | undefined): boolean {
  return value === "1" || value?.toLowerCase() === "true";
}

export function loadConfig(
  overrides: Partial<AppConfig> = {},
  environment: NodeJS.ProcessEnv = process.env
): AppConfig {
  const browserExecutablePath =
    overrides.browserExecutablePath ?? environment.EVIDENCE_RECEIPT_BROWSER_PATH;

  return {
    dataDir:
      overrides.dataDir ??
      environment.EVIDENCE_RECEIPT_DATA_DIR ??
      path.join(os.homedir(), ".evidence-receipt"),
    fetchTimeoutMs:
      overrides.fetchTimeoutMs ??
      positiveInteger(environment.EVIDENCE_RECEIPT_FETCH_TIMEOUT_MS, 15_000),
    maxResponseBytes:
      overrides.maxResponseBytes ??
      positiveInteger(environment.EVIDENCE_RECEIPT_MAX_RESPONSE_BYTES, 5 * 1024 * 1024),
    allowPrivateNetworks:
      overrides.allowPrivateNetworks ??
      enabled(environment.EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS),
    ...(browserExecutablePath ? { browserExecutablePath } : {})
  };
}
