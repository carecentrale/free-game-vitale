// The Android app icon (parent's choice, 17 Nov 2026): the files in www/app-icon/ and the step that puts them into the app.
//   www/app-icon/icon-512.png        the same picture as the Google Play store icon (512 x 512, under 1 MB)
//   www/app-icon/android-res/        the icon in every size Android asks for, copied over the Android project's res folder
//   package.json "capacitor:sync:after"  does the copying whenever `npx cap sync android` runs (the build runs it)
<<<<<<< HEAD
// Since SPEC-112 (9 Dec 2026) every file is built by scripts/app-icon.py from the art layers in www/app-icon/source/
// (the 3D hero with a wand): nothing is drawn by the script. Run from the repository root:  node --test scripts/tests/app-icon.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
=======
// The pictures are drawn by scripts/app-icon.py. Run from the repository root:  node --test scripts/tests/app-icon.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.join(root, 'www', 'app-icon');
const pngSize = file => {
  const b = fs.readFileSync(file);
  assert.equal(b.subarray(1, 4).toString(), 'PNG', file + ' is not a PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
<<<<<<< HEAD
// A small PNG reader (8-bit RGB or RGBA, not interlaced): chunk names, colour type and the pixels.
const pngRead = file => {
  const b = fs.readFileSync(file);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24], type = b[25];
  const chunks = [], idat = [];
  for (let o = 8; o < b.length;) {
    const len = b.readUInt32BE(o), name = b.subarray(o + 4, o + 8).toString();
    chunks.push(name); if (name === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  assert.equal(depth, 8, file); assert.ok(type === 2 || type === 6, file + ' colour type ' + type);
  const bpp = type === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0, up = y ? px[(y - 1) * stride + x] : 0, c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
      px[y * stride + x] = (row[x] + pred) & 255;
    }
  }
  return { w, h, type, bpp, chunks, px };
};

test('the store icon follows Google Play\'s rules: 512 x 512, 32-bit PNG, sRGB, under 1024 KB, no transparent pixel (SPEC-112)', () => {
  const f = path.join(dir, 'icon-512.png');
  assert.deepEqual(pngSize(f), [512, 512]);
  assert.ok(fs.statSync(f).size < 1024 * 1024);
  const p = pngRead(f);
  assert.equal(p.type, 6, '32-bit PNG (RGBA)');
  assert.ok(p.chunks.includes('sRGB'), 'marked sRGB');
  for (let i = 3; i < p.px.length; i += 4) assert.equal(p.px[i], 255, 'transparent pixel at ' + (i >> 2));
});

test('the art layers are the 108 dp canvas, and the store icon looks the same as the PM\'s preview (SPEC-112)', () => {
  const src = path.join(dir, 'source');
  for (const f of ['icon-background.png', 'icon-foreground.png', 'icon-monochrome.png']) assert.deepEqual(pngSize(path.join(src, f)), [1536, 1536], f);
  const a = pngRead(path.join(dir, 'icon-512.png')), b = pngRead(path.join(src, 'icon-512-preview.png'));
  let worst = 0;
  for (let i = 0, n = 512 * 512; i < n; i++) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(a.px[i * a.bpp + k] - b.px[i * b.bpp + k]));
  assert.ok(worst <= 8, 'icon-512.png differs from icon-512-preview.png by ' + worst);
});

test('one script builds every icon from the layers and draws nothing itself (SPEC-112)', () => {
  const py = fs.readFileSync(path.join(root, 'scripts', 'app-icon.py'), 'utf8');
  for (const f of ['icon-background.png', 'icon-foreground.png', 'icon-monochrome.png']) assert.ok(py.includes(f), f);
  assert.doesNotMatch(py, /\.(ellipse|polygon|rectangle|pieslice|line)\((?!\[0, 0, SHOW)/, 'the script should not draw the picture');
  assert.match(py, /LANCZOS/);
});

test('running scripts/app-icon.py again gives the same files (when Python with Pillow is here)', t => {
  const python = ['python3', 'python'].find(p => { try { execFileSync(p, ['-c', 'import PIL'], { stdio: 'ignore' }); return true; } catch { return false; } });
  if (!python) return t.skip('no Python with Pillow');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icon-again-'));
  try {
    fs.mkdirSync(path.join(tmp, 'www', 'app-icon'), { recursive: true });
    fs.cpSync(path.join(dir, 'source'), path.join(tmp, 'www', 'app-icon', 'source'), { recursive: true });
    execFileSync(python, [path.join(root, 'scripts', 'app-icon.py'), path.join(tmp, 'www', 'app-icon')], { stdio: 'ignore' });
    const files = d => fs.readdirSync(d, { recursive: true }).filter(f => !f.startsWith('source') && fs.statSync(path.join(d, f)).isFile());
    const made = files(path.join(tmp, 'www', 'app-icon'));
    assert.equal(made.length, 28, 'icon-512, 5 sizes x 5 pictures and 2 XML files');
    for (const f of made) assert.ok(fs.readFileSync(path.join(tmp, 'www', 'app-icon', f)).equals(fs.readFileSync(path.join(dir, f))), f + ' changed');
    for (const f of ['favicon.ico', 'icon-96.png', 'icon-192.png', 'apple-touch-icon.png'])
      assert.ok(fs.readFileSync(path.join(tmp, 'www', f)).equals(fs.readFileSync(path.join(root, 'www', f))), f + ' changed');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
=======

test('the store icon is 512 x 512 and under 1 MB', () => {
  const f = path.join(dir, 'icon-512.png');
  assert.deepEqual(pngSize(f), [512, 512]);
  assert.ok(fs.statSync(f).size < 1024 * 1024);
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
});

test('the Android icon exists in every size, square, round and in two layers', () => {
  const scale = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, s] of Object.entries(scale)) {
    const d = path.join(dir, 'android-res', 'mipmap-' + name);
    for (const f of ['ic_launcher.png', 'ic_launcher_round.png']) assert.deepEqual(pngSize(path.join(d, f)), [48 * s, 48 * s], name + '/' + f);
<<<<<<< HEAD
    for (const f of ['ic_launcher_foreground.png', 'ic_launcher_background.png', 'ic_launcher_monochrome.png']) assert.deepEqual(pngSize(path.join(d, f)), [108 * s, 108 * s], name + '/' + f);
=======
    for (const f of ['ic_launcher_foreground.png', 'ic_launcher_background.png']) assert.deepEqual(pngSize(path.join(d, f)), [108 * s, 108 * s], name + '/' + f);
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
  }
  for (const f of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const xml = fs.readFileSync(path.join(dir, 'android-res', 'mipmap-anydpi-v26', f), 'utf8');
    assert.match(xml, /@mipmap\/ic_launcher_background/);
    assert.match(xml, /@mipmap\/ic_launcher_foreground/);
<<<<<<< HEAD
    assert.match(xml, /<monochrome android:drawable="@mipmap\/ic_launcher_monochrome"\/>/, 'themed icons (Android 13) need the monochrome layer');
=======
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
  }
});

test('syncing the Android project copies the icon into it', () => {
  const hook = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['capacitor:sync:after'];
  assert.ok(hook, 'package.json has no capacitor:sync:after step');
  assert.match(hook, /www\/app-icon\/android-res/);
  assert.match(hook, /android\/app\/src\/main\/res/);
  // Run the step on a stand-in Android project and look at what it left
  const tmp = fs.mkdtempSync(path.join(root, '.icon-test-'));
  try {
    fs.cpSync(path.join(root, 'www', 'app-icon'), path.join(tmp, 'www', 'app-icon'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'android/app/src/main/res'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'android/app/src/main/assets/public/app-icon'), { recursive: true });
    const code = hook.match(/^node -e "(.*)"$/s)[1];
    new Function('require', 'process', code)(m => (m === 'fs' ? { ...fs, existsSync: p => fs.existsSync(path.join(tmp, p)), cpSync: (a, b, o) => fs.cpSync(path.join(tmp, a), path.join(tmp, b), o), rmSync: (p, o) => fs.rmSync(path.join(tmp, p), o) } : null), process);
    assert.deepEqual(pngSize(path.join(tmp, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')), [192, 192]);
<<<<<<< HEAD
    assert.deepEqual(pngSize(path.join(tmp, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_monochrome.png')), [432, 432]);
    assert.match(fs.readFileSync(path.join(tmp, 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'), 'utf8'), /monochrome/);
=======
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
    assert.ok(!fs.existsSync(path.join(tmp, 'android/app/src/main/assets/public/app-icon')), 'the icon files should not stay inside the app\'s web files');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
