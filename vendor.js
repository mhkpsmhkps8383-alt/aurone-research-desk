/**
 * سرو کردن ReShiki از همان دامنهٔ خودمان.
 *
 * ReShiki کتابخانهٔ WebAssembly است و دو قید دارد:
 *  ۱) مرورگر Web Worker را فقط از origin خودِ صفحه اجرا می‌کند، پس نمی‌شود
 *     از CDN بارش کرد؛ باید از سرور خودمان بیاید.
 *  ۲) فایل wasm ادیتور ۳۱ مگابایت است. فشرده‌سازی لحظه‌ای برای هر درخواست،
 *     روی پلن رایگانِ Render چند ثانیه CPU می‌خورد. پس یک‌بار در شروعِ کار
 *     فشرده‌اش می‌کنیم و بعد همان فایلِ آمادهٔ .gz را می‌دهیم.
 *
 * نسخهٔ فایل‌ها با نسخهٔ بسته ثابت است، پس اجازهٔ کش طولانی می‌دهیم.
 */

import express from 'express';
import { createReadStream, createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ریشهٔ یک بسته را پیدا می‌کند.
 *
 * require.resolve کار نمی‌کند: این بسته‌ها در فیلد exports خود «./package.json»
 * را اعلام نکرده‌اند، پس Node اجازهٔ resolve نمی‌دهد. به‌جایش از پوشهٔ همین
 * فایل بالا می‌رویم و node_modules را می‌گردیم — همان کاری که خود Node می‌کند.
 */
function packageRoot(name) {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

const WASM = [
  ['@ameyanagi/reshiki', 'dist/editor/reshiki_bg.wasm'],
  ['@ameyanagi/reshiki', 'dist/worker/reshiki_web_worker_bg.wasm'],
  ['@ameyanagi/reshiki-headless', 'dist/wasm/reshiki_web_bg.wasm'],
];

/** هر wasm را یک‌بار فشرده می‌کند. در پس‌زمینه، تا بالا آمدن سرور را عقب نیندازد. */
export async function precompress() {
  for (const [pkg, rel] of WASM) {
    const root = packageRoot(pkg);
    if (!root) continue;
    const src = join(root, rel);
    const gz = src + '.gz';
    if (!existsSync(src)) continue;
    if (existsSync(gz) && statSync(gz).mtimeMs >= statSync(src).mtimeMs) continue;
    try {
      await pipeline(createReadStream(src), createGzip({ level: 6 }), createWriteStream(gz));
      console.log('precompressed ' + rel + ' → ' + Math.round(statSync(gz).size / 1e6) + 'MB');
    } catch (e) { console.warn('gzip failed for ' + rel + ': ' + e.message); }
  }
}

/** مسیر /vendor/… را به بسته‌های نصب‌شده وصل می‌کند. */
export function mountVendor(app) {
  for (const [name, mount] of [['@ameyanagi/reshiki', 'reshiki'],
    ['@ameyanagi/reshiki-headless', 'reshiki-headless']]) {
    const root = packageRoot(name);
    if (!root) { console.warn(name + ' نصب نیست؛ /vendor/' + mount + ' سرو نمی‌شود'); continue; }

    // اگر نسخهٔ .gz آماده است و مرورگر gzip می‌پذیرد، همان را بده
    app.get('/vendor/' + mount + '/*.wasm', (req, res, next) => {
      if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
      const gz = join(root, req.path.replace('/vendor/' + mount + '/', '')) + '.gz';
      if (!existsSync(gz)) return next();
      res.setHeader('Content-Type', 'application/wasm');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      createReadStream(gz).pipe(res);
    });

    app.use('/vendor/' + mount, express.static(root, {
      etag: true,
      // فایل‌های یک نسخهٔ معین هیچ‌وقت عوض نمی‌شوند
      setHeaders: (res, path) => res.setHeader('Cache-Control',
        /\.(wasm|ttf|otf|otc)$/.test(path) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400'),
    }));
  }
}

/** نسخهٔ نصب‌شده، تا در رابط کاربری نشان دهیم. */
export function reshikiVersion() {
  const root = packageRoot('@ameyanagi/reshiki-headless');
  if (!root) return null;
  try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version; }
  catch { return null; }
}
