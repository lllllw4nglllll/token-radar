#!/usr/bin/env node

import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { buildDossier } from "./vendor/makefun-board.ts";
import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const input = arg("input") ?? join(resolve("/input"), "snapshot.json");
const output = arg("output") ?? process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const snapshot = parseSnapshot(await readFile(input, "utf8"));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) throw new Error(issue);

await mkdir(output, { recursive: true });
await writeFile(join(output, "board.json"), JSON.stringify({ rows: board }, null, 2) + "\n");
await writeFile(join(output, "data.js"), dataScript(radar));
for (const dir of ["dashboard", "screenshots"]) {
  await cp(dir, join(output, dir), { recursive: true });
}
await writeFile(
  join(output, "dossier.json"),
  await buildDossier(output, { text_max_bytes: 65536 }),
);

console.log(`[token-radar] wrote board.json, data.js, dashboard/, screenshots/, dossier.json to ${output}`);
