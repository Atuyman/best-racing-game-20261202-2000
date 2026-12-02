// Ember Apex Circuit — entry program for best-racing-game-20261202-2000.
// Node 22, standard library only. Copies game/ and screenshots/ beside this
// file into /output (or $MAKEFUN_OUTPUT_DIR) and writes /output/dossier.json,
// the summary the judge reads, using the vendored make.fun library.
//
// Serve the game locally with `node serve.ts`, then open http://localhost:8080.
// Run the hand-in locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps for this competition: at most 4 screenshots of 256 KiB,
// at most 993 files / 48 MiB under game/, paths under 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('dossier written to', join(out, 'dossier.json'));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('dossier refused:');
  console.error(listRefusals(join(out, 'game'), caps));
  console.error(String(err.message ?? err));
  process.exitCode = 1;
}

// Every refusal buildDossier would make of the game tree: one line per file
// over a cap, so a local run shows them all instead of stopping at the first.
function listRefusals(gameDir: string, caps: DossierCaps): string {
  const lines: string[] = [];
  const stack: string[] = [''];
  let files = 0;
  let bytes = 0;
  while (stack.length > 0) {
    const rel = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(rel === '' ? gameDir : join(gameDir, rel), { withFileTypes: true });
    } catch {
      lines.push(`dossier: game/${rel} cannot be read`);
      continue;
    }
    for (const e of entries) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? 1000)) {
        lines.push(`dossier cap: game/${path} path over ${caps.game_path_max_bytes} bytes`);
      }
      if (e.isDirectory()) { stack.push(path); continue; }
      files += 1;
      try {
        bytes += lstatSync(join(gameDir, path)).size;
      } catch { /* unreadable file: buildDossier reports it */ }
    }
  }
  if (files > (caps.game_max_files ?? Infinity)) {
    lines.push(`dossier cap: game/ holds ${files} files, over ${caps.game_max_files}`);
  }
  if (bytes > (caps.game_max_bytes ?? Infinity)) {
    lines.push(`dossier cap: game/ holds ${bytes} bytes, over ${caps.game_max_bytes}`);
  }
  return lines.length ? lines.join('\n') : '(no file-level refusal found; see the error above)';
}
