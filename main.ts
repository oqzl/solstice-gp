// SOLSTICE GP — make.fun entry point (Node 22, no build step).
// Copies game/ and screenshots/ into the output directory, checks the
// whole hand-in against the bounty's caps (reporting every problem at
// once, not just the first), then writes the dossier the scorer reads.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const root = new URL('.', import.meta.url).pathname;
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function listFiles(dir, base = dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) found.push(...listFiles(path, base));
    else found.push({ path, rel: path.slice(base.length + 1), bytes: st.size });
  }
  return found;
}

function collectProblems() {
  const problems = [];
  const gameDir = join(root, 'game');
  const shotsDir = join(root, 'screenshots');
  if (!existsSync(join(gameDir, 'index.html'))) {
    problems.push('game/index.html is missing');
    return problems;
  }
  const gameFiles = listFiles(gameDir);
  if (gameFiles.length > CAPS.game_max_files) {
    problems.push(`game/ holds ${gameFiles.length} files, over the ${CAPS.game_max_files} cap`);
  }
  const totalBytes = gameFiles.reduce((sum, f) => sum + f.bytes, 0);
  if (totalBytes > CAPS.game_max_bytes) {
    problems.push(`game/ totals ${totalBytes} bytes, over the ${CAPS.game_max_bytes} cap`);
  }
  for (const f of gameFiles) {
    if (Buffer.byteLength(f.rel, 'utf8') > CAPS.game_path_max_bytes) {
      problems.push(`game/${f.rel} has a path over ${CAPS.game_path_max_bytes} bytes`);
    }
  }
  if (!existsSync(shotsDir)) {
    problems.push('screenshots/ is missing');
    return problems;
  }
  const shots = listFiles(shotsDir).filter((f) => /\.jpe?g$/i.test(f.rel));
  if (shots.length > CAPS.screenshots.max) {
    problems.push(`${shots.length} screenshots, over the max of ${CAPS.screenshots.max}`);
  }
  for (const shot of shots) {
    if (shot.bytes > CAPS.screenshots.max_bytes) {
      problems.push(`screenshots/${shot.rel} is ${shot.bytes} bytes, over the ${CAPS.screenshots.max_bytes} cap`);
    }
  }
  return problems;
}

const problems = collectProblems();
if (problems.length) {
  console.error('SOLSTICE GP hand-in refused:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(root, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, CAPS));
console.log(`SOLSTICE GP: game/ and screenshots/ copied to ${outDir}, dossier.json written`);
