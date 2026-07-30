import { createHash, randomUUID } from "node:crypto";

export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

export function clip(value: string, maximum: number): string {
  if (value.length <= maximum) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maximum - 1)).trimEnd()}…`;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function createRunId(now = new Date()): string {
  const stamp = now.toISOString().replace(/\D/gu, "").slice(0, 14);
  return `${stamp}-${randomUUID().slice(0, 8)}`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
