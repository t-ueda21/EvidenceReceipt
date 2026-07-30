#!/usr/bin/env node

import fs from "node:fs/promises";

import { loadConfig } from "./config.js";
import { EvidenceReceiptService } from "./service.js";
import type { ClaimInput } from "./types.js";

interface ParsedArguments {
  command?: string;
  values: Map<string, string[]>;
  flags: Set<string>;
}

function parseArguments(argumentsList: string[]): ParsedArguments {
  const [command, ...rest] = argumentsList;
  const values = new Map<string, string[]>();
  const flags = new Set<string>();

  for (let index = 0; index < rest.length; index += 1) {
    const item = rest[index];
    if (!item?.startsWith("--")) {
      throw new Error(`Unexpected argument: ${item ?? ""}`);
    }

    const name = item.slice(2);
    const next = rest[index + 1];
    if (!next || next.startsWith("--")) {
      flags.add(name);
      continue;
    }

    const existing = values.get(name) ?? [];
    existing.push(next);
    values.set(name, existing);
    index += 1;
  }

  return {
    ...(command ? { command } : {}),
    values,
    flags
  };
}

function first(argumentsValue: ParsedArguments, name: string): string | undefined {
  return argumentsValue.values.get(name)?.[0];
}

function required(argumentsValue: ParsedArguments, name: string): string {
  const value = first(argumentsValue, name);
  if (!value) {
    throw new Error(`Missing required option: --${name}`);
  }
  return value;
}

function help(): string {
  return `EvidenceReceipt CLI

Commands:
  capture --question "..." --url https://... [--url https://...]
          [--max-evidence 8] [--no-browser] [--data-dir PATH]

  publish --run-id ID --claims claims.json [--title "..."] [--data-dir PATH]

The MCP server entry point is evidence-receipt-mcp.
`;
}

async function readClaims(filePath: string): Promise<ClaimInput[]> {
  const parsed = JSON.parse(await fs.readFile(filePath, "utf8")) as
    | ClaimInput[]
    | { claims?: ClaimInput[] };
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (Array.isArray(parsed.claims)) {
    return parsed.claims;
  }
  throw new Error("Claims file must be an array or an object containing a claims array.");
}

async function main(): Promise<void> {
  const parsed = parseArguments(process.argv.slice(2));
  if (!parsed.command || parsed.flags.has("help") || parsed.command === "help") {
    process.stdout.write(help());
    return;
  }

  const dataDir = first(parsed, "data-dir");
  const service = new EvidenceReceiptService(loadConfig(dataDir ? { dataDir } : {}));

  if (parsed.command === "capture") {
    const maximum = Number.parseInt(first(parsed, "max-evidence") ?? "8", 10);
    const result = await service.captureSources({
      question: required(parsed, "question"),
      urls: parsed.values.get("url") ?? [],
      maxEvidence: maximum,
      renderDynamic: !parsed.flags.has("no-browser")
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  if (parsed.command === "publish") {
    const title = first(parsed, "title");
    const result = await service.publishReceipt({
      runId: required(parsed, "run-id"),
      claims: await readClaims(required(parsed, "claims")),
      ...(title ? { title } : {})
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  throw new Error(`Unknown command: ${parsed.command}`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
