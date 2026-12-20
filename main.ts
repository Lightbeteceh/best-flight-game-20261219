/* EMBER SKY — Ring Runner: entry builder.
   Copies game/ and screenshots/ into the output directory and writes
   dossier.json with the kit's buildDossier, exactly as the scorer does.
   Node 22 standard library only; run with `node main.ts`. */
import { cpSync, mkdirSync, writeFileSync, statSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(out, 'dossier.json'), dossier);

function treeBytes(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    total += entry.isDirectory() ? treeBytes(p) : statSync(p).size;
  }
  return total;
}

console.log('EMBER SKY dossier written to ' + join(out, 'dossier.json'));
console.log('  game/        ' + treeBytes(join(out, 'game')) + ' bytes');
console.log('  screenshots/ ' + treeBytes(join(out, 'screenshots')) + ' bytes');
console.log('  dossier.json ' + statSync(join(out, 'dossier.json')).size + ' bytes');
