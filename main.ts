#!/usr/bin/env node
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { buildDossier } from "./vendor/makefun-board.ts";
import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";

function flag(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

async function inputFile(input: string): Promise<string> {
  const candidate = resolve(input);
  try {
    if ((await stat(candidate)).isDirectory()) return join(candidate, "snapshot.json");
  } catch {
    return join(candidate, "snapshot.json");
  }
  return candidate;
}

async function main(): Promise<void> {
  const source = JSON.parse(await readFile(await inputFile(flag("--input", "/input")), "utf8"));
  const radar = buildRadar(parseSnapshot(source));
  const issue = boardIssue(radar);
  if (issue) throw new Error(`Refusing to write invalid board: ${issue}`);
  const output = resolve(process.env.MAKEFUN_OUTPUT_DIR || "/output");
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "board.json"), `${JSON.stringify({ rows: radar.board }, null, 2)}\n`);
  await writeFile(join(output, "data.js"), dataScript(radar));
  await cp(resolve("dashboard"), join(output, "dashboard"), { recursive: true, force: true });
  await cp(resolve("screenshots"), join(output, "screenshots"), { recursive: true, force: true });
  const dossier = buildDossier(output, { text_max_bytes: 65536 });
  await writeFile(join(output, "dossier.json"), dossier);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

