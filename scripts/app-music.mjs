// SPEC-069 (More music): the Android app carries only the music marked "In the app" in docs/ASSETS.md (one piece of each
// kind). Run by the capacitor:sync:after step in package.json, after `npx cap sync android` has copied www/ into the app:
// it removes the other music files from the app's copy. The game downloads them from the site while music plays.
//   node scripts/app-music.mjs [appPublicFolder]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioRows, siteOnlyMusic } from './audio-credits.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function trimAppMusic(publicDir, rows) {
  const gone = [];
  for (const f of siteOnlyMusic(rows)) {
    const p = path.join(publicDir, 'audio', ...f.split('/'));
    if (fs.existsSync(p)) { fs.rmSync(p); gone.push(f); }
  }
  return gone;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] || path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public');
  if (!fs.existsSync(dir)) { console.log('No Android app copy at ' + dir + ': nothing to trim'); process.exit(0); }
  const gone = trimAppMusic(dir, audioRows(fs.readFileSync(path.join(root, 'docs', 'ASSETS.md'), 'utf8')));
  console.log(`Music in the app: ${gone.length} piece(s) left out (they download from the site while music plays)`);
}
