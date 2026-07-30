import iconv from "iconv-lite";

import { validateFetchUrl } from "./security.js";
import type { AppConfig, FetchedPage } from "./types.js";

const ACCEPTED_CONTENT_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain"
];

function detectCharset(contentType: string, body: Buffer): string {
  const headerMatch = contentType.match(/charset\s*=\s*["']?([^;"'\s]+)/iu);
  if (headerMatch?.[1]) {
    return headerMatch[1];
  }

  const head = body.subarray(0, 4096).toString("ascii");
  const direct = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([^"'\s/>]+)/iu);
  if (direct?.[1]) {
    return direct[1];
  }

  const httpEquiv = head.match(
    /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([^"'\s;>]+)/iu
  );
  return httpEquiv?.[1] ?? "utf-8";
}

async function readLimitedBody(response: Response, maximumBytes: number): Promise<Buffer> {
  const contentLength = Number.parseInt(response.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new Error(`Response is larger than ${maximumBytes} bytes.`);
  }

  if (!response.body) {
    return Buffer.alloc(0);
  }

  const chunks: Buffer[] = [];
  let size = 0;
  const reader = response.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      const chunk = Buffer.from(value);
      size += chunk.length;
      if (size > maximumBytes) {
        await reader.cancel();
        throw new Error(`Response is larger than ${maximumBytes} bytes.`);
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks);
}

function decodeBody(contentType: string, body: Buffer): string {
  const charset = detectCharset(contentType, body).toLowerCase();
  try {
    return iconv.decode(body, charset);
  } catch {
    return body.toString("utf8");
  }
}

export async function fetchHttpPage(
  requestedUrl: string,
  config: AppConfig
): Promise<FetchedPage> {
  let currentUrl = await validateFetchUrl(requestedUrl, config);

  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(config.fetchTimeoutMs),
      headers: {
        accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
        "accept-language": "ja,en-US;q=0.8,en;q=0.6",
        "user-agent":
          "EvidenceReceipt/0.1 (+https://github.com/t-ueda21/EvidenceReceipt)"
      }
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`Redirect response did not include a Location header (${response.status}).`);
      }
      currentUrl = await validateFetchUrl(new URL(location, currentUrl).toString(), config);
      continue;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }

    const contentType = response.headers.get("content-type") ?? "text/html; charset=utf-8";
    const normalizedType = contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    if (!ACCEPTED_CONTENT_TYPES.includes(normalizedType)) {
      throw new Error(`Unsupported content type: ${contentType}`);
    }

    const body = await readLimitedBody(response, config.maxResponseBytes);
    return {
      requestedUrl,
      finalUrl: currentUrl.toString(),
      html: decodeBody(contentType, body),
      contentType,
      fetchMode: "http"
    };
  }

  throw new Error("Too many redirects.");
}
