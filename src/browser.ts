import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { validateFetchUrl } from "./security.js";
import type { AppConfig, FetchedPage } from "./types.js";

const BROWSER_CANDIDATES: Record<NodeJS.Platform, string[]> = {
  win32: [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
  ],
  linux: [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge"
  ],
  aix: [],
  android: [],
  freebsd: [],
  haiku: [],
  openbsd: [],
  sunos: [],
  cygwin: [],
  netbsd: []
};

async function existingFile(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

export async function findBrowserExecutable(config: AppConfig): Promise<string | undefined> {
  if (config.browserExecutablePath) {
    if (!(await existingFile(config.browserExecutablePath))) {
      throw new Error(
        `EVIDENCE_RECEIPT_BROWSER_PATH does not exist: ${config.browserExecutablePath}`
      );
    }
    return config.browserExecutablePath;
  }

  const candidates = [...(BROWSER_CANDIDATES[os.platform()] ?? [])];
  if (os.platform() === "win32") {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      candidates.unshift(
        path.join(localAppData, "Google/Chrome/Application/chrome.exe"),
        path.join(localAppData, "Microsoft/Edge/Application/msedge.exe")
      );
    }
  }

  for (const candidate of candidates) {
    if (await existingFile(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export async function fetchBrowserPage(
  requestedUrl: string,
  config: AppConfig
): Promise<FetchedPage> {
  const initialUrl = await validateFetchUrl(requestedUrl, config);
  const executablePath = await findBrowserExecutable(config);
  if (!executablePath) {
    throw new Error(
      "No supported Chrome or Edge executable was found. Set EVIDENCE_RECEIPT_BROWSER_PATH."
    );
  }

  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    executablePath,
    headless: true
  });

  try {
    const context = await browser.newContext({
      javaScriptEnabled: true,
      locale: "ja-JP",
      userAgent: "EvidenceReceipt/0.1"
    });
    const approvedHosts = new Map<string, Promise<boolean>>();
    const page = await context.newPage();

    await page.route("**/*", async (route) => {
      const requestUrl = route.request().url();
      if (
        requestUrl.startsWith("data:") ||
        requestUrl.startsWith("blob:") ||
        requestUrl === "about:blank"
      ) {
        await route.continue();
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(requestUrl);
      } catch {
        await route.abort("blockedbyclient");
        return;
      }

      const cacheKey = `${parsed.protocol}//${parsed.host}`;
      const approval =
        approvedHosts.get(cacheKey) ??
        validateFetchUrl(requestUrl, config)
          .then(() => true)
          .catch(() => false);
      approvedHosts.set(cacheKey, approval);

      if (await approval) {
        await route.continue();
      } else {
        await route.abort("blockedbyclient");
      }
    });

    await page.goto(initialUrl.toString(), {
      waitUntil: "domcontentloaded",
      timeout: config.fetchTimeoutMs
    });
    await page
      .waitForLoadState("networkidle", {
        timeout: Math.min(config.fetchTimeoutMs, 4_000)
      })
      .catch(() => undefined);

    const finalUrl = page.url();
    await validateFetchUrl(finalUrl, config);
    const html = await page.content();
    if (Buffer.byteLength(html, "utf8") > config.maxResponseBytes) {
      throw new Error(`Rendered page is larger than ${config.maxResponseBytes} bytes.`);
    }

    return {
      requestedUrl,
      finalUrl,
      html,
      contentType: "text/html; charset=utf-8",
      fetchMode: "browser"
    };
  } finally {
    await browser.close();
  }
}
