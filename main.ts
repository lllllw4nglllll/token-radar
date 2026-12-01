import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const arg = (name: string, fallback: string): string => {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1]!;
  const equals = process.argv.find((value) => value.startsWith(`--${name}=`));
  return equals === undefined ? fallback : equals.slice(name.length + 3);
};

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}

const output = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(output, 'data.js'), dataScript(radar));

function copyDirectory(source: string, destination: string): string[] {
  if (!existsSync(source)) return [];
  mkdirSync(destination, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(source)) {
    if (name.startsWith('.')) continue;
    const sourcePath = join(source, name);
    if (statSync(sourcePath).isFile()) {
      copyFileSync(sourcePath, join(destination, name));
      copied.push(name);
    }
  }
  return copied;
}

copyDirectory(join(root, 'dashboard'), join(output, 'dashboard'));
const screenshots = copyDirectory(join(root, 'screenshots'), join(output, 'screenshots'));
if (screenshots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${screenshots.length}; expected at least 3\n`);
  process.exit(1);
}

writeFileSync(join(output, 'dossier.json'), buildDossier(output, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
}));

process.stdout.write(`token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored\n`);
