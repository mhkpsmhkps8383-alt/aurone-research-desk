/**
 * ReShiki — موتور شیمیِ رایگان و آفلاین (Rust، کامپایل‌شده به WebAssembly).
 *
 * همهٔ کار روی خودِ دستگاه انجام می‌شود: هیچ ساختاری به هیچ سروری فرستاده
 * نمی‌شود، سقف درخواست ندارد، و بی‌اینترنت هم کار می‌کند. پروانه MIT/Apache-2.0.
 *
 * دو بخش دارد و هر کدام جداگانه و فقط در صورت نیاز بار می‌شود:
 *
 *  • کتابخانهٔ بی‌رابط (headless) — ۶٫۴ مگابایت فشرده. SMILES کانونی، InChI،
 *    تبدیل میان فرمت‌ها (MOL، CDXML، CDX، RXN، SMILES واکنش)، رسم SVG/PNG
 *    و پیش‌بینی شیفت NMR. روی گوشی هم اجرا می‌شود.
 *
 *  • ادیتور کامل — ۱۲ مگابایت فشرده، به‌علاوهٔ ۱۱ مگابایت برای نام‌گذاری.
 *    همان پنجرهٔ برنامهٔ دسکتاپ داخل صفحه، با WebGPU یا WebGL2. حداقل
 *    ۱۰۴۰×۶۸۰ پیکسل لازم دارد، پس روی گوشی به‌جایش JSME می‌ماند.
 *
 * نسخهٔ نصب‌شده: ۰٫۱۷٫۱
 */

const HEADLESS = '/vendor/reshiki-headless/src/index.js';
const EDITOR = '/vendor/reshiki/src/editor.js';

/* ───────── کتابخانهٔ بی‌رابط */

let libPromise = null;

/** کتابخانه را یک‌بار بار می‌کند. بار اول چند ثانیه طول می‌کشد. */
export function lib() {
  if (!libPromise) {
    libPromise = import(HEADLESS).catch((e) => {
      libPromise = null;
      throw new Error('بارگذاری موتور شیمی شکست خورد: ' + e.message);
    });
  }
  return libPromise;
}

/** آیا موتور از قبل بار شده؟ برای اینکه در رابط کاربری هشدار حجم بدهیم. */
export const isLoaded = () => libPromise !== null;

/**
 * خواصی که بی‌اینترنت و بی‌سقف از خودِ ساختار درمی‌آیند.
 * PubChem نام رایج و مقالات را می‌دهد ولی سقف درخواست دارد و باید آنلاین باشد؛
 * این‌ها همیشه در دسترس‌اند.
 */
export async function describe(data, format = 'auto') {
  const r = await lib();
  const [canonical, std, mol] = await Promise.all([
    r.smiles(data, format),
    r.inchi(data, format),
    r.convert(data, format, 'mol'),
  ]);
  return {
    smiles: canonical,
    inchi: std,
    mol,
    formula: formulaOf(std),
    mass: massOf(formulaOf(std)),
    ...countsOf(mol),
  };
}

/**
 * فرمول را از خودِ InChI برمی‌داریم.
 * از molblock درنمی‌آید، چون هیدروژن‌ها در molblock ضمنی‌اند و شمرده نمی‌شوند.
 * لایهٔ اولِ InChI دقیقاً همان فرمول مولکولی است: «InChI=1S/C15H11NO2/c…».
 */
function formulaOf(inchi) {
  const m = /^InChI=1S?\/([^/]+)/.exec(String(inchi));
  return m ? m[1] : null;
}

/** وزن اتمی عنصرهایی که در شیمی دارویی پیش می‌آیند (IUPAC 2021). */
const WEIGHTS = {
  H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.990,
  Mg: 24.305, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078,
  Fe: 55.845, Cu: 63.546, Zn: 65.38, Br: 79.904, I: 126.904, Se: 78.971,
};

/** جرم مولکولی از روی فرمول. اگر عنصری را نشناسیم، چیزی نمی‌گوییم. */
function massOf(formula) {
  if (!formula) return null;
  let total = 0;
  const re = /([A-Z][a-z]?)(\d*)/g;
  let m;
  while ((m = re.exec(formula))) {
    if (!m[1]) continue;
    const w = WEIGHTS[m[1]];
    if (w === undefined) return null;
    total += w * (m[2] ? Number(m[2]) : 1);
  }
  return total ? Math.round(total * 1000) / 1000 : null;
}

/** شمار اتم‌های سنگین و پیوندها، از سرسطرِ molblock. */
function countsOf(mol) {
  const counts = String(mol).split('\n')[3] || '';
  return {
    heavyAtoms: Number(counts.slice(0, 3)) || null,
    bonds: Number(counts.slice(3, 6)) || null,
  };
}

/** ساختار را به فرمت دیگری می‌دهد. */
export async function toFormat(data, to, format = 'auto') {
  const r = await lib();
  return r.convert(data, format, to);
}

/** تصویر SVG ساختار — همان ظاهری که ادیتور می‌کشد. */
export async function svg(data, format = 'auto', { live = false } = {}) {
  const r = await lib();
  return r.renderSvg(data, format, live ? { svgText: 'live' } : undefined);
}

/** تصویر PNG، به‌عنوان بایت. */
export async function png(data, format = 'auto', { maxWidth = 900, maxHeight = 700 } = {}) {
  const r = await lib();
  return r.renderPng(data, format, { maxWidth, maxHeight });
}

/**
 * پیش‌بینی شیفت NMR. آفلاین، از دادهٔ مرجعِ nmrshiftdb2.
 * فقط یک مولکول، در CDCl₃، بدون کوپلینگ و بدون شکل پیک.
 * مقدارِ منتشرشده را باید با credit برگشتی ارجاع داد.
 */
export async function nmr(data, nucleus = '13C', format = 'auto') {
  const r = await lib();
  return r.predictNmr(data, format, nucleus);
}

/** هشدارهای ورودی (مثل پیوند با مرتبهٔ نامعلوم) را هم برمی‌گرداند. */
export async function read(data, format = 'auto') {
  const r = await lib();
  return r.read(data, format);
}

/* ───────── ادیتور کامل */

/**
 * ادیتور حداقل ۱۰۴۰×۶۸۰ پیکسل می‌خواهد؛ زیر آن پالت ابزار و پانل ۳۰۰ پیکسلی
 * جایی برای کشیدن نمی‌گذارند. پس روی گوشی پیشنهادش نمی‌کنیم.
 */
export function editorFits() {
  return window.innerWidth >= 1040 && window.innerHeight >= 560;
}

let editorPromise = null;

/**
 * ادیتور را در یک عنصر صفحه سوار می‌کند. در هر صفحه فقط یکی ممکن است.
 * @param el عنصری در body (نه داخل shadow DOM)
 * @param opt {data, format, onChange}
 */
export async function mountEditor(el, { data, format = 'smiles', onChange } = {}) {
  if (editorPromise) return editorPromise;
  editorPromise = (async () => {
    const { mount } = await import(EDITOR);
    return mount(el, { data, format, onChange });
  })().catch((e) => {
    editorPromise = null;
    throw new Error('بارگذاری ادیتور شکست خورد: ' + e.message);
  });
  return editorPromise;
}

/** ادیتورِ سوارشده، اگر هست. */
export const mountedEditor = () => editorPromise;

/** ادیتور را برمی‌دارد، تا بشود دوباره سوارش کرد. */
export async function destroyEditor() {
  if (!editorPromise) return;
  const p = editorPromise;
  editorPromise = null;
  try { (await p).destroy(); } catch { /* همین که برداشته شد کافی است */ }
}
