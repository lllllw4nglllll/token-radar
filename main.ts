#!/usr/bin/env node

import { chmod, cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { buildDossier } from "./vendor/makefun-board.ts";
import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

/** The grader runs this file as `node /bot/main.ts` from a working directory that is not the
 * repository, so every file it needs is found relative to this program's own location. */
const here = fileURLToPath(new URL(".", import.meta.url));
const input = arg("input") ?? join("/input", "snapshot.json");
const output = arg("output") ?? process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

/** /bot is read-only, so a copy keeps its 0444 mode; make the copy writable tree by tree. */
async function makeWritable(root: string): Promise<void> {
  await chmod(root, 0o755);
  for (const name of await readdir(root)) {
    const path = join(root, name);
    const isDir = (await stat(path)).isDirectory();
    if (isDir) await makeWritable(path);
    else await chmod(path, 0o644);
  }
}

const snapshot = parseSnapshot(await readFile(input, "utf8"));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) throw new Error(issue);

await mkdir(output, { recursive: true });
await writeFile(join(output, "board.json"), JSON.stringify({ rows: board }, null, 2) + "\n");
await writeFile(join(output, "data.js"), dataScript(radar));
for (const dir of ["dashboard", "screenshots"]) {
  await cp(join(here, dir), join(output, dir), { recursive: true });
  await makeWritable(join(output, dir));
}
await writeFile(join(output, "dossier.json"), await buildDossier(output, { text_max_bytes: 65536 }));

console.log(`[token-radar] wrote board.json, data.js, dashboard/, screenshots/, dossier.json to ${output}`);
