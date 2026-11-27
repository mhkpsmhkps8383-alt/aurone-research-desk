import { recommend as oaRecommend, citedBy as oaCitedBy } from '/openalex.js?v=27';
import { bestSummary, summarize, keywords as kwOf } from '/summarize.js?v=27';

/** برچسب فارسی وضعیت‌هایی که Crossref گزارش می‌کند (بازپس‌گیری، اصلاحیه و …). */
const FLAG_FA = {
  retraction: 'بازپس‌گرفته شده', expression_of_concern: 'ابراز نگرانی',
  correction: 'اصلاحیه خورده', corrigendum: 'اصلاحیه خورده', erratum: 'اصلاحیه خورده',
  withdrawal: 'پس گرفته شده', removal: 'حذف شده',
  partial_retraction: 'بازپس‌گیری جزئی', new_edition: 'ویرایش تازه دارد',
};

const $ = (s) => document.querySelector(s);
const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const api = async (url, opts) => {
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({ error: 'پاسخ سرور خوانده نشد' }));
  if (!r.ok) throw new Error(data.error || 'خطای ' + r.status);
  return data;
};
const post = (url, body) => api(url, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

let TEMPLATES = [];

/** واژه‌های الزامی را جدا می‌کند. خط تیره جداکننده نیست چون در نام شیمیایی می‌آید. */
const splitTerms = (v) => String(v || '').split(/[,،;؛+\n]/)
  .map((t) => t.trim()).filter((t) => t.length > 1);

/** زیر فیلد نشان می‌دهد چه واژه‌هایی واقعاً الزامی شده‌اند. */
function wireTermPreview(inputSel, noteSel) {
  const input = $(inputSel), note = $(noteSel);
  if (!input || !note) return;
  const draw = () => {
    const t = splitTerms(input.value);
    if (!input.value.trim()) { note.textContent = ''; return; }
    note.textContent = t.length
      ? 'الزامی: ' + t.map((x) => '«' + x + '»').join(' و ') +
        (t.length === 1 ? ' — اگر دو واژه می‌خواهید، با کاما جدا کنید' : '')
      : 'واژه‌ای شناسایی نشد';
  };
  input.addEventListener('input', draw);
  draw();
}
let FIGIDX = {};   // شمارهٔ تصویرهای ذخیره‌شدهٔ هر مقاله

/* ───── مسیریابی */
const VIEWS = ['add', 'discover', 'library', 'infiles', 'draw', 'translate', 'matrix', 'templates', 'chem'];
function route() {
  let v = (location.hash || '#add').slice(1);
  if (!VIEWS.includes(v)) v = 'add';
  VIEWS.forEach((k) => { $('#v-' + k).hidden = k !== v; });
  document.querySelectorAll('#nav a').forEach((a) => {
    a.toggleAttribute('aria-current', a.dataset.v === v);
    if (a.dataset.v === v) a.setAttribute('aria-current', 'page');
  });
  if (v === 'library') { loadLibrary(); enrichStatus(); textStatus(); }
  if (v === 'discover') loadWatches();
  if (v === 'matrix') fillMatrixTemplates();
  if (v === 'draw') bootSketcher();
  if (v === 'templates') renderTemplates();
  if (v === 'chem') loadChem();
}
addEventListener('hashchange', route);

/* ───── وضعیت سرور */
async function health() {
  const s = $('#status');
  try {
    const h = await api('/api/health');
    s.textContent = fa(h.papers) + ' مقاله در کتابخانه';
    s.className = 'status ok';
  } catch { s.textContent = 'سرور در دسترس نیست'; s.className = 'status warn'; }
}

/* ───── قالب‌ها */
async function loadTemplates() {
  TEMPLATES = await api('/api/templates');
  const sel = $('#tplSel');
  sel.innerHTML = '';
  TEMPLATES.forEach((t) => {
    const o = el('option', null, t.name + (t.builtin ? '' : ' (شخصی)'));
    o.value = t.key; sel.appendChild(o);
  });
}

function fillMatrixTemplates() {
  const sel = $('#mxTpl');
  if (sel.options.length) return;
  const none = el('option', null, 'بدون ستون‌های قالب');
  none.value = '';
  sel.appendChild(none);
  TEMPLATES.forEach((t) => { const o = el('option', null, t.name); o.value = t.key; sel.appendChild(o); });
}

function renderTemplates() {
  const w = $('#tplList'); w.innerHTML = '';
  TEMPLATES.forEach((t) => {
    const c = el('div', 'card');
    const head = el('div', 'tags');
    head.appendChild(el('span', 'tag id', t.key));
    head.appendChild(el('span', 'tag', t.builtin ? 'آماده' : 'شخصی'));
    c.appendChild(head);
    c.appendChild(el('h3', null, t.name));
    if (t.description) c.appendChild(el('div', 'hint', t.description));
    const dl = el('dl', 'kv');
    t.fields.forEach((f) => {
      dl.appendChild(el('dt', null, f.label));
      dl.appendChild(el('dd', null, f.hint || '—'));
    });
    c.appendChild(dl);
    if (!t.builtin) {
      const row = el('div', 'row');
      const del = el('button', 'btn danger sm', 'حذف قالب');
      del.onclick = async () => {
        await fetch('/api/templates/' + encodeURIComponent(t.key), { method: 'DELETE' });
        await loadTemplates(); renderTemplates();
      };
      row.appendChild(del); c.appendChild(row);
    }
    w.appendChild(c);
  });
}

$('#saveTpl').onclick = async () => {
  const st = $('#tplState');
  const fields = $('#ntFields').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [key, label, hint] = l.split('|').map((s) => (s || '').trim());
    return { key, label: label || key, hint: hint || '' };
  }).filter((f) => f.key);
  if (!$('#ntKey').value.trim() || !$('#ntName').value.trim() || !fields.length) {
    st.textContent = 'کلید، نام و دست‌کم یک فیلد لازم است'; return;
  }
  st.textContent = 'در حال ذخیره…';
  try {
    await post('/api/templates', {
      key: $('#ntKey').value.trim(), name: $('#ntName').value.trim(),
      description: $('#ntDesc').value.trim(), fields,
    });
    $('#ntKey').value = $('#ntName').value = $('#ntDesc').value = $('#ntFields').value = '';
    await loadTemplates(); renderTemplates();
    st.textContent = 'ذخیره شد';
  } catch (e) { st.textContent = e.message; }
};

/* ───── افزودن فایل مقاله */
if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

const QUEUE = [];

async function textFromFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) {
    if (!window.pdfjsLib) throw new Error('خوانندهٔ PDF بارگذاری نشد');
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const max = Math.min(pdf.numPages, 25);
    const parts = [];
    for (let i = 1; i <= max; i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      parts.push(tc.items.map((it) => it.str).join(' '));
    }
    // \f مرز صفحه است: بعداً می‌شود گفت هر عبارت در کدام صفحه پیدا شده
    return { text: parts.join('\n\f\n').replace(/[ \t]{2,}/g, ' ').trim(), pages: pdf.numPages };
  }
  if (name.endsWith('.docx')) {
    if (!window.mammoth) throw new Error('خوانندهٔ Word بارگذاری نشد');
    const out = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { text: (out.value || '').trim(), pages: null };
  }
  if (name.endsWith('.txt') || name.endsWith('.md')) return { text: (await file.text()).trim(), pages: null };
  throw new Error('فقط PDF، Word، txt و md پشتیبانی می‌شود');
}

/** از روی متن مقاله، شناسه‌ها را بدون هیچ سرویس بیرونی حدس می‌زند. */
function guessMeta(text, filename) {
  const head = text.slice(0, 4000);
  const doi = (head.match(/\b10\.\d{4,9}\/[^\s"'<>,;)\]]+/i) || [])[0] || '';
  const years = [...head.matchAll(/\b(19[89]\d|20[0-4]\d)\b/g)].map((m) => +m[1]);
  const year = years.length ? Math.max(...years) : null;

  const SKIP = /^(abstract|introduction|keywords?|contents|available online|journal homepage|research (article|paper)|review|original|http|www\.|doi|©|received|accepted|published|elsevier|springer|wiley|open access)/i;
  let title = '';
  for (const raw of head.split(/\n+/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line.length < 25 || line.length > 220) continue;
    if (SKIP.test(line)) continue;
    if ((line.match(/\d/g) || []).length > line.length / 4) continue;
    title = line;
    break;
  }
  if (!title) title = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

  const journal = (head.match(/\b(Journal|Bioorganic|European Journal|Molecules|RSC Advances|Tetrahedron|Phytochemistry|Food Chemistry|Chemistry)[^\n|]{0,60}/i) || [])[0] || '';
  return { doi, year, title, journal: journal.replace(/\s+/g, ' ').trim().slice(0, 90) };
}

function fieldInput(it, key, label, value, type) {
  const l = el('label', 'fld', null);
  l.textContent = label;
  const i = document.createElement(type === 'area' ? 'textarea' : 'input');
  if (type === 'num') i.type = 'number';
  if (type === 'area') i.rows = 3;
  i.value = value || '';
  i.oninput = () => { it.rec[key] = i.value; };
  l.appendChild(i);
  return l;
}

function renderQueue() {
  $('#queueBar').hidden = QUEUE.length === 0;
  const w = $('#queue');
  w.innerHTML = '';
  QUEUE.forEach((it, idx) => {
    const c = el('div', 'card' + (it.state === 'saved' ? ' savedCard' : ''));
    const head = el('div', 'tags');
    head.appendChild(el('span', 'tag id', it.file.name));
    if (it.rec.pages) head.appendChild(el('span', 'tag', fa(it.rec.pages) + ' صفحه'));
    if (it.state === 'reading') head.appendChild(el('span', 'tag', 'در حال خواندن…'));
    if (it.ocr) head.appendChild(el('span', 'tag warn', it.ocr));
    if (it.enriched) head.appendChild(el('span', 'tag nrf', 'تکمیل‌شده از ' + it.enriched));
    if (it.summaryKind === 'abstract') head.appendChild(el('span', 'tag ok', 'چکیدهٔ خود مقاله'));
    if (it.summaryKind === 'extract') head.appendChild(el('span', 'tag', 'خلاصهٔ استخراجی'));
    if (it.state === 'saved') head.appendChild(el('span', 'tag ok', 'در کتابخانه ✓'));
    if (it.textState) head.appendChild(el('span', 'tag', it.textState));
    if (it.state === 'err') head.appendChild(el('span', 'tag no', it.error));
    const x = el('button', 'x', '×');
    x.title = 'حذف از فهرست';
    x.onclick = () => { QUEUE.splice(idx, 1); renderQueue(); };
    head.appendChild(x);
    c.appendChild(head);

    if (it.state === 'ready' || it.state === 'saved') {
      const r1 = el('div', 'row');
      r1.appendChild(fieldInput(it, 'title', 'عنوان', it.rec.title));
      r1.querySelector('.fld').classList.add('grow');
      r1.appendChild(fieldInput(it, 'year', 'سال', it.rec.year, 'num'));
      c.appendChild(r1);
      const r2 = el('div', 'row');
      r2.appendChild(fieldInput(it, 'doi', 'DOI', it.rec.doi));
      r2.querySelector('.fld').classList.add('grow');
      r2.appendChild(fieldInput(it, 'journal', 'مجله', it.rec.journal));
      c.appendChild(r2);
      c.appendChild(fieldInput(it, 'summary', 'یادداشت یا خلاصه', it.rec.summary, 'area'));

      const tpl = TEMPLATES.find((t) => t.key === $('#tplSel').value);
      if (tpl) {
        const r3 = el('div', 'row');
        tpl.fields.forEach((f) => {
          const l = el('label', 'fld', null);
          l.textContent = f.label;
          const i = document.createElement('input');
          i.placeholder = f.hint || '';
          i.value = (it.rec.fields || {})[f.key] || '';
          i.oninput = () => { it.rec.fields = it.rec.fields || {}; it.rec.fields[f.key] = i.value; };
          l.appendChild(i);
          r3.appendChild(l);
        });
        c.appendChild(r3);
      }
      if (it.figs?.length) c.appendChild(figureGallery(it));
      const bar = el('div', 'row');
      const one = el('button', 'btn sm', it.state === 'saved' ? 'ذخیرهٔ دوباره' : 'ذخیرهٔ همین یکی');
      one.onclick = () => saveOne(it);
      bar.appendChild(one);
      if (/\.pdf$/i.test(it.file.name)) {
        const fig = el('button', 'btn ghost sm',
          it.figs ? 'ساختارها (' + fa(it.figs.length) + ')' : 'استخراج ساختارها');
        fig.onclick = () => pullFigures(it, fig);
        bar.appendChild(fig);
      }
      if (it.rec.raw_text) {
        const longer = el('button', 'btn ghost sm', 'خلاصهٔ بلندتر');
        longer.onclick = () => {
          const n = (it.summaryLen = Math.min(14, (it.summaryLen || 5) + 3));
          it.rec.summary = summarize(it.rec.raw_text, { count: n, title: it.rec.title });
          it.summaryKind = 'extract';
          renderQueue();
        };
        bar.appendChild(longer);
      }
      c.appendChild(bar);
    }
    w.appendChild(c);
  });
}

/** متن را با gzip فشرده می‌کند تا روی شبکه‌های کند هم بالا برود. */
async function gzipBlob(str) {
  const plain = new Blob([str]);
  if (typeof CompressionStream === 'undefined') return { body: plain, type: 'application/octet-stream' };
  const packed = await new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return { body: packed, type: 'application/gzip' };
}

/** متن کامل را جدا و فشرده می‌فرستد؛ شکستش مقاله را از بین نمی‌برد. */
async function uploadText(id, text, it) {
  if (!text) return;
  const { body, type } = await gzipBlob(text.slice(0, 120000));
  it.textState = 'در حال فرستادن متن کامل (' + fa(Math.round(body.size / 1024)) + ' کیلوبایت)…';
  renderQueue();
  try {
    const r = await fetch('/api/papers/' + id + '/text', {
      method: 'POST', headers: { 'content-type': type }, body,
    });
    if (!r.ok) throw new Error('سرور متن را نپذیرفت');
    it.textState = 'متن کامل ذخیره شد';
  } catch {
    it.textState = 'متن کامل فرستاده نشد — مقاله و خلاصه‌اش ذخیره شده‌اند';
  }
  renderQueue();
}

/* ───── ساختارهای داخل PDF */
async function pullFigures(it, btn) {
  btn.disabled = true;
  try {
    const { extractFigures } = await import('/figures.js?v=27');
    const figs = await extractFigures(await it.file.arrayBuffer(), {
      onProgress: (n, total) => { btn.textContent = 'صفحهٔ ' + fa(n) + ' از ' + fa(total) + '…'; },
    });
    it.figs = figs.map((f, i) => ({ ...f, pick: true, i }));
    it.figState = figs.length
      ? fa(figs.length) + ' تصویر پیدا شد — آنهایی که ساختارند را نگه دارید'
      : 'تصویری پیدا نشد (شاید ساختارها به‌صورت خط رسم شده‌اند، نه عکس)';
  } catch (e) { it.figState = e.message; }
  renderQueue();
}

function figureGallery(it) {
  const box = el('div');
  box.appendChild(el('div', 'hint', it.figState || ''));
  const grid = el('div', 'figGrid');
  it.figs.forEach((f) => {
    const cell = el('label', 'figCell' + (f.pick ? ' on' : ''));
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = f.pick;
    cb.onchange = () => { f.pick = cb.checked; cell.classList.toggle('on', cb.checked); };
    cell.appendChild(cb);
    const im = document.createElement('img');
    im.src = f.canvas.toDataURL('image/png');
    im.alt = 'تصویر صفحهٔ ' + f.page;
    cell.appendChild(im);
    cell.appendChild(el('span', null, 'ص' + fa(f.page) + ' · ' + fa(f.width) + '×' + fa(f.height)));
    grid.appendChild(cell);
  });
  box.appendChild(grid);
  return box;
}

/** تصویرهای انتخاب‌شده را فشرده و یکی‌یکی بالا می‌فرستد. */
async function uploadFigures(id, it) {
  const picks = (it.figs || []).filter((f) => f.pick);
  if (!picks.length) return;
  const { toCompact } = await import('/figures.js?v=27');
  let done = 0;
  for (const f of picks) {
    try {
      const { blob, width, height } = await toCompact(f.canvas);
      const p = new URLSearchParams({ idx: String(f.i), page: String(f.page), w: String(width), h: String(height) });
      const r = await fetch('/api/papers/' + id + '/figures?' + p, {
        method: 'POST', headers: { 'content-type': blob.type }, body: blob,
      });
      if (r.ok) done++;
    } catch { /* یکی نشد، بقیه ادامه */ }
    it.figState = 'ذخیرهٔ ساختارها: ' + fa(done) + ' از ' + fa(picks.length);
    renderQueue();
  }
  it.figState = fa(done) + ' ساختار در مقاله ذخیره شد';
  renderQueue();
}

async function saveOne(it) {
  const st = $('#qState');
  try {
    it.rec.tag = $('#tagIn').value.trim() || it.rec.tag || null;
    it.rec.template = $('#tplSel').value;
    it.rec.source = 'file';
    if (!it.rec.title) { st.textContent = 'عنوان نمی‌تواند خالی باشد'; return false; }
    // متن کامل همراه رکورد نمی‌رود؛ درخواست را سنگین و شکننده می‌کند
    const { raw_text, ...light } = it.rec;
    const saved = await post('/api/papers', light);
    it.state = 'saved';
    it.savedId = saved.id;
    renderQueue();
    health();
    uploadText(saved.id, raw_text, it);       // در پس‌زمینه؛ منتظرشان نمی‌مانیم
    uploadFigures(saved.id, it);
    return true;
  } catch (e) { it.state = 'err'; it.error = e.message; renderQueue(); return false; }
}

async function addFiles(files) {
  for (const file of [...files]) {
    if (QUEUE.some((it) => it.file.name === file.name && it.file.size === file.size)) continue;
    const it = { file, state: 'reading', error: '', rec: {} };
    QUEUE.push(it);
    renderQueue();
    try {
      let { text, pages } = await textFromFile(file);

      // PDF اسکنی متن ندارد؛ با OCR داخل همین مرورگر می‌خوانیمش
      const { looksScanned, ocrPdf } = await import('/ocr.js?v=27');
      if (/\.pdf$/i.test(file.name) && looksScanned(text, pages)) {
        it.ocr = 'اسکن تصویری — OCR لازم است';
        renderQueue();
        const res = await ocrPdf(await file.arrayBuffer(), {
          onProgress: (done, total, note) => {
            it.ocr = 'OCR: ' + note + (total > 1 ? ' (' + fa(Math.round(100 * done / total)) + '٪)' : '');
            renderQueue();
          },
        });
        text = res.text;
        pages = res.pages;
        it.ocr = res.text.length
          ? 'با OCR خوانده شد — ' + fa(res.ocrPages) + ' صفحه'
          : 'OCR چیزی نخواند';
        if (!text.length) throw new Error('حتی با OCR متنی خوانده نشد');
      }

      if (text.length < 40) throw new Error('متنی استخراج نشد — احتمالاً اسکن تصویری است');
      const g = guessMeta(text, file.name);
      // خلاصه را همین‌جا در مرورگر از خود متن می‌سازیم — چه DOI داشته باشد چه نداشته باشد
      const sum = bestSummary(text, g.title);
      it.rec = {
        ...g, pages, filename: file.name, raw_text: text,
        summary: sum.text,
        fields: { 'واژه‌های کلیدی': kwOf(text, 8).join('، ') },
      };
      it.summaryKind = sum.kind;
      it.state = 'ready';
      renderQueue();
      // اگر DOI در متن بود، بقیهٔ اطلاعات را از پایگاه‌های باز می‌گیریم — حدسِ متنی جای این را نمی‌گیرد
      if (g.doi) {
        try {
          const d = await api('/api/scholar/enrich?doi=' + encodeURIComponent(g.doi));
          if (!d.error) {
            it.rec = {
              ...it.rec,
              title: d.title || it.rec.title,
              journal: d.journal || it.rec.journal,
              year: d.year || it.rec.year,
              authors: d.authors || null,
              abstract: d.abstract || null,
              // چکیدهٔ رسمیِ خود مقاله بر خلاصهٔ استخراجی اولویت دارد
              summary: d.abstract || it.rec.summary || '',
            };
            if (d.abstract) it.summaryKind = 'abstract';
            it.enriched = (d.found_in || []).join(' + ');
          }
        } catch { /* بدون اینترنت هم همان حدسِ متنی می‌ماند */ }
      }
    } catch (e) {
      it.state = 'err';
      it.error = e.message;
      it.rec = { title: file.name.replace(/\.[^.]+$/, ''), filename: file.name, fields: {} };
    }
    renderQueue();
  }
}

const drop = $('#drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
  e.preventDefault(); drop.classList.add('over');
}));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
  e.preventDefault();
  if (ev === 'dragleave' && drop.contains(e.relatedTarget)) return;
  drop.classList.remove('over');
}));
drop.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
$('#pickBtn').onclick = () => $('#fileIn').click();
$('#fileIn').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
$('#clearQueue').onclick = () => { QUEUE.length = 0; renderQueue(); $('#qState').textContent = ''; };
$('#tplSel').addEventListener('change', renderQueue);

$('#saveAll').onclick = async () => {
  const btn = $('#saveAll'), st = $('#qState');
  btn.disabled = true;
  let n = 0;
  for (const it of QUEUE.filter((x) => x.state === 'ready')) if (await saveOne(it)) n++;
  btn.disabled = false;
  st.textContent = n ? fa(n) + ' مقاله به کتابخانه اضافه شد' : 'چیزی برای ذخیره نبود';
};

/* ───── وارد کردن خروجی پایگاه‌های دیگر (Reaxys، EndNote، …) */
let IMPORTED = [];

$('#impPick').onclick = () => $('#impIn').click();
$('#impIn').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  const st = $('#impState');
  st.textContent = 'در حال خواندن…';
  IMPORTED = [];
  const kinds = [];
  try {
    const imp = await import('/import.js?v=27');
    for (const f of files) {
      try {
        const { kind, records } = await imp.parseFile(f);
        kinds.push(f.name + ' → ' + kind + ' (' + fa(records.length) + ')');
        IMPORTED.push(...records);
      } catch (err) { kinds.push(f.name + ' → ' + err.message); }
    }
    // منابع تکراری را یکی می‌کنیم
    const seen = new Set();
    IMPORTED = IMPORTED.filter((r) => {
      const k = (r.doi || r.title).toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    st.textContent = kinds.join(' · ') + ' — ' + fa(IMPORTED.length) + ' منبع یکتا';
    renderImport();
  } catch (err) { st.textContent = err.message; }
};

function renderImport() {
  const w = $('#impPreview');
  w.innerHTML = '';
  $('#impBar').hidden = !IMPORTED.length;
  if (!IMPORTED.length) return;
  const wrap = el('div', 'tw');
  const table = el('table');
  const htr = el('tr');
  ['', 'عنوان', 'مجله', 'سال', 'DOI'].forEach((h) => htr.appendChild(el('th', null, h)));
  const thead = el('thead'); thead.appendChild(htr); table.appendChild(thead);
  const tb = el('tbody');
  IMPORTED.slice(0, 200).forEach((r, i) => {
    const tr = el('tr');
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = r.pick !== false;
    cb.onchange = () => { r.pick = cb.checked; };
    const td0 = el('td'); td0.appendChild(cb); tr.appendChild(td0);
    tr.appendChild(el('td', null, r.title || '—'));
    tr.appendChild(el('td', null, r.journal || '—'));
    tr.appendChild(el('td', 'n', r.year ? fa(r.year) : '—'));
    tr.appendChild(el('td', null, r.doi || '—'));
    tb.appendChild(tr);
  });
  table.appendChild(tb);
  wrap.appendChild(table);
  w.appendChild(wrap);
  if (IMPORTED.length > 200) w.appendChild(el('div', 'hint', 'نمایش ۲۰۰ مورد اول؛ همه ذخیره می‌شوند.'));
}

$('#impSave').onclick = async () => {
  const btn = $('#impSave'), st = $('#impState');
  const picks = IMPORTED.filter((r) => r.pick !== false);
  if (!picks.length) { st.textContent = 'موردی انتخاب نشده'; return; }
  btn.disabled = true;
  const tag = $('#impTag').value.trim() || null;
  let n = 0;
  for (const r of picks) {
    try {
      await post('/api/papers', { ...r, tag: tag || r.tag, source: 'import' });
      n++;
      if (n % 5 === 0) st.textContent = fa(n) + ' از ' + fa(picks.length) + ' اضافه شد…';
    } catch { /* یکی نشد، بقیه ادامه */ }
  }
  st.textContent = fa(n) + ' منبع به کتابخانه اضافه شد';
  IMPORTED = [];
  renderImport();
  btn.disabled = false;
  health();
};

/* ───── افزودن دستی */
$('#saveManual').onclick = async () => {
  const st = $('#mState');
  const title = $('#mTitle').value.trim();
  if (!title) { st.textContent = 'عنوان لازم است'; return; }
  st.textContent = 'در حال ذخیره…';
  try {
    await post('/api/papers', {
      title,
      doi: $('#mDoi').value.trim() || null,
      journal: $('#mJournal').value.trim() || null,
      year: Number($('#mYear').value) || null,
      tag: $('#mTag').value.trim() || null,
      summary: $('#mSummary').value.trim() || null,
      source: 'manual',
    });
    ['#mTitle', '#mDoi', '#mJournal', '#mYear', '#mTag', '#mSummary'].forEach((s2) => { $(s2).value = ''; });
    st.textContent = 'اضافه شد';
    health();
  } catch (e) { st.textContent = e.message; }
};

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

/* ═════════ پایگاه‌های علمیِ باز ═════════ */

/** کارت یک مقالهٔ بیرونی، با دکمهٔ افزودن به کتابخانه. */
function resultCard(r, extra) {
  const c = el('div', 'card');
  const head = el('div', 'tags');
  if (r.year) head.appendChild(el('span', 'tag id', fa(r.year)));
  if (Number.isFinite(r.citations)) head.appendChild(el('span', 'tag', fa(r.citations) + ' استناد'));
  if (r.shared) head.appendChild(el('span', 'tag nrf', fa(r.shared) + ' مقالهٔ شما به آن استناد کرده'));
  if (r.oa_url || r.is_oa) head.appendChild(el('span', 'tag ok', 'متن کامل رایگان'));
  for (const f of r.flags || []) {
    const label = FLAG_FA[f];
    if (!label) continue;
    const grave = ['retraction', 'withdrawal', 'removal', 'partial_retraction'].includes(f);
    head.appendChild(el('span', grave ? 'tag danger' : 'tag warn', label));
  }
  if (r.sources?.length) head.appendChild(el('span', 'tag id', r.sources.join(' + ')));
  if (extra) head.appendChild(el('span', 'tag', extra));
  c.appendChild(head);

  c.appendChild(el('h3', null, r.title || '—'));
  if (r.authors) c.appendChild(el('div', 'hint', r.authors.split(',').slice(0, 8).join('،')));
  const meta = [r.journal, r.doi].filter(Boolean).join(' · ');
  if (meta) c.appendChild(el('div', 'doi', meta));
  for (const f of r.foundTerms || []) {
    const sn = el('div', 'snippet');
    sn.appendChild(el('span', 'hint', '«' + f.term + '» در ' + f.where + ': '));
    sn.appendChild(document.createTextNode('…' + f.snippet + '…'));
    c.appendChild(sn);
  }
  if (!r.foundTerms && r.matchedIn && r.snippet) {
    const sn = el('div', 'snippet');
    sn.appendChild(el('span', 'hint', 'در ' + r.matchedIn + ': '));
    sn.appendChild(document.createTextNode('…' + r.snippet + '…'));
    c.appendChild(sn);
  }
  if (r.abstract || (!r.matchedIn && r.snippet)) {
    const d = el('details');
    d.appendChild(el('summary', null, 'چکیده'));
    d.appendChild(el('div', 'body', r.abstract || r.snippet));
    c.appendChild(d);
  }

  const row = el('div', 'row');
  const add = el('button', 'btn primary sm', 'افزودن به کتابخانه');
  add.onclick = async () => {
    add.disabled = true; add.textContent = 'در حال افزودن…';
    try {
      await post('/api/papers', {
        title: r.title, doi: r.doi || null, journal: r.journal || null, year: r.year || null,
        authors: r.authors || null, summary: r.abstract || r.snippet || null, source: 'scholar',
      });
      add.className = 'btn sm'; add.textContent = 'در کتابخانه ✓';
      health();
    } catch (e) { add.disabled = false; add.textContent = e.message; }
  };
  row.appendChild(add);
  if (r.oa_url) {
    const a = el('a', 'btn ghost sm', 'متن کامل');
    a.href = r.oa_url; a.target = '_blank'; a.rel = 'noopener';
    row.appendChild(a);
  }
  if (r.doi) {
    const a = el('a', 'btn ghost sm', 'صفحهٔ ناشر');
    a.href = 'https://doi.org/' + r.doi; a.target = '_blank'; a.rel = 'noopener';
    row.appendChild(a);
    const cb = el('button', 'btn ghost sm', 'چه کسانی استنادش کرده‌اند');
    cb.onclick = async () => {
      cb.disabled = true; cb.textContent = 'در حال خواندن…';
      try {
        const j = await oaCitedBy(r.doi);
        cb.remove();
        const box = el('div', 'stack sub-stack');
        box.appendChild(el('div', 'hint', fa(j.total) + ' مقاله به این کار استناد کرده‌اند؛ پراستنادترین‌هایشان:'));
        (j.results || []).forEach((x) => box.appendChild(resultCard(x)));
        c.appendChild(box);
      } catch (e) { cb.disabled = false; cb.textContent = e.message; }
    };
    row.appendChild(cb);
  }
  c.appendChild(row);
  return c;
}

/* ───── تب‌های بخش کشف */
document.querySelectorAll('#dTabs .tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('#dTabs .tab').forEach((x) => x.classList.toggle('on', x === t));
    ['search', 'rec', 'watch'].forEach((k) => { $('#d-' + k).hidden = k !== t.dataset.d; });
  };
});

/* ───── جست‌وجوی آنلاین */
let sPage = 1, broadSearch = false;
const pickedSources = new Set(['openalex', 'europepmc', 'crossref']);

document.querySelectorAll('.chip.src').forEach((b) => {
  b.onclick = () => {
    const k = b.dataset.src;
    if (pickedSources.has(k) && pickedSources.size > 1) pickedSources.delete(k);
    else pickedSources.add(k);
    b.setAttribute('aria-pressed', String(pickedSources.has(k)));
    if ($('#sQ').value.trim()) runSearch(true);
  };
});
$('#broadChip').onclick = (e) => {
  broadSearch = !broadSearch;
  e.target.setAttribute('aria-pressed', String(broadSearch));
  if ($('#sQ').value.trim()) runSearch(true);
};
let exactOnly = false, readFullText = true;
$('#exactChip').onclick = (e) => {
  exactOnly = !exactOnly;
  e.target.setAttribute('aria-pressed', String(exactOnly));
  if ($('#sQ').value.trim()) runSearch(true);
};
$('#ftChip').onclick = (e) => {
  readFullText = !readFullText;
  e.target.setAttribute('aria-pressed', String(readFullText));
};

async function runSearch(reset = true) {
  const qv = $('#sQ').value.trim();
  if (qv.length < 2) { $('#sState').textContent = 'عبارت را کامل‌تر بنویسید'; return; }
  if (reset) { sPage = 1; $('#sList').innerHTML = ''; }
  $('#sState').textContent = 'در حال پرسیدن از ' + fa(pickedSources.size) + ' پایگاه…';
  $('#sMore').hidden = true;
  try {
    const { searchAll } = await import('/sources.js?v=27');

    // در حالت دقیق، نام ترکیب را اول به مترادف‌هایش گسترش می‌دهیم: مقالات
    // معمولاً نام رایج را می‌نویسند، نه املایی که کاربر تایپ کرده
    let names = [qv], chem = null;
    if (exactOnly) {
      if (FORCED_NAMES?.names?.length) {
        // نام‌ها از ساختاری که کشیده‌اید آمده‌اند؛ دوباره پرسیدن لازم نیست
        names = [...new Set([qv, ...FORCED_NAMES.names])];
        chem = { resolved: true, cid: FORCED_NAMES.cid, names, synonymCount: names.length - 1 };
        FORCED_NAMES = null;
      } else {
        $('#sState').textContent = 'بررسی نام ترکیب در PubChem…';
        const { expandChemicalName } = await import('/phrase.js?v=27');
        chem = await expandChemicalName(qv);
        names = chem.names;
      }
    }
    const queryUsed = chem?.resolved ? (names[1] || qv) : qv;

    const j = await searchAll(queryUsed, {
      page: sPage, years: $('#sYear').value || '', broad: broadSearch,
      use: [...pickedSources], exact: exactOnly,
    });
    const per = Object.entries(j.counts).map(([k, v]) => k + ' ' + fa(v)).join(' · ');
    const dupes = j.raw - j.results.length;

    let rows = j.results, exactNote = '';

    // واژه‌های الزامی: مقاله‌ای که همهٔ آنها را نداشته باشد کنار می‌رود
    const andTerms = splitTerms($('#sAnd').value);
    if (andTerms.length) {
      const { keepOnlyExact } = await import('/phrase.js?v=27');
      let pool = rows, missing = 0;
      for (const term of andTerms) {
        $('#sState').textContent = 'بررسی واژهٔ «' + term + '» در ' + fa(pool.length) + ' نتیجه…';
        const res = await keepOnlyExact(pool, [term], {
          fullText: readFullText,
          onProgress: (n, total) => {
            $('#sState').textContent = '«' + term + '»: ' + fa(n) + ' از ' + fa(total);
          },
        });
        missing += res.droppedCount;
        // جای یافتن هر واژه را نگه می‌داریم تا روی کارت نشان دهیم
        pool = res.kept.map((r) => ({
          ...r,
          foundTerms: [...(r.foundTerms || []), { term, where: r.matchedIn, snippet: r.snippet }],
        }));
      }
      rows = pool;
      exactNote += ' · همهٔ واژه‌ها لازم بود؛ ' + fa(missing) + ' نتیجه کنار رفت';
    }
    if (exactOnly) {
      // پایگاه‌ها عبارت را می‌شکنند، پس درستی را خودمان می‌سنجیم
      const { keepOnlyExact } = await import('/phrase.js?v=27');
      $('#sState').textContent = 'بررسی عبارت دقیق در ' + fa(rows.length) + ' نتیجه…';
      const res = await keepOnlyExact(rows, names, {
        fullText: readFullText,
        onProgress: (n, total) => {
          $('#sState').textContent = 'بررسی عبارت دقیق: ' + fa(n) + ' از ' + fa(total);
        },
      });
      rows = res.kept;
      exactNote = ' · ' + fa(res.droppedCount) + ' نتیجه بی‌ربط کنار گذاشته شد' +
        (res.checkedFullText ? ' · متن کامل ' + fa(res.checkedFullText) + ' مقاله خوانده شد' : '');
      if (chem?.resolved) {
        const note = el('div', 'note');
        note.appendChild(el('b', null, 'نام‌های پذیرفته‌شده برای این ترکیب'));
        note.appendChild(el('div', 'hint',
          (chem.cid ? 'PubChem آن را CID ' + fa(chem.cid) + ' شناخت و ' : 'این ترکیب ') +
          fa(chem.synonymCount) + ' نام دیگر دارد. جست‌وجو با «' + queryUsed +
          '» انجام شد و هر کدام از این نام‌ها پذیرفته می‌شود:'));
        note.appendChild(el('div', 'doi', names.slice(0, 10).join('  ·  ')));
        $('#sList').appendChild(note);
      }
    }

    $('#sState').textContent = rows.length
      ? fa(rows.length) + (exactOnly ? ' نتیجهٔ دقیق' : ' نتیجهٔ یکتا') +
        (!exactOnly && dupes > 0 ? ' (' + fa(dupes) + ' تکراری ادغام شد)' : '') +
        (per ? ' — ' + per : '') + exactNote +
        (j.errors.length ? ' · ' + j.errors.join('، ') : '')
      : (exactOnly ? 'هیچ نتیجه‌ای عینِ این عبارت را نداشت' + exactNote
        : (j.errors.length ? j.errors.join('، ') : 'نتیجه‌ای نبود'));

    if (!rows.length && exactOnly) {
      const esc = el('div', 'note');
      esc.appendChild(el('div', 'hint',
        'حالت دقیق فقط مقاله‌ای را نگه می‌دارد که عینِ یکی از این نام‌ها در آن آمده باشد. ' +
        'اگر ترکیب تازه است یا مقالات نام دیگری به کار برده‌اند، چیزی نمی‌ماند.'));
      const back = el('button', 'btn primary sm', 'بدون حالت دقیق دوباره بگرد');
      back.onclick = () => {
        exactOnly = false;
        $('#exactChip').setAttribute('aria-pressed', 'false');
        runSearch(true);
      };
      esc.appendChild(back);
      $('#sList').appendChild(esc);
    }
    const w = $('#sList');
    rows.forEach((r) => w.appendChild(resultCard(r, r.matchedIn ? 'در ' + r.matchedIn : null)));
    $('#sMore').hidden = j.results.length < 12;
  } catch (e) { $('#sState').textContent = e.message; }
}
$('#sGo').onclick = () => runSearch(true);
$('#sQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(true); });
$('#sAnd').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(true); });
$('#sYear').onchange = () => { if ($('#sQ').value.trim()) runSearch(true); };
$('#sNext').onclick = () => { sPage++; runSearch(false); };
document.querySelectorAll('.chip.ex').forEach((b) => {
  b.onclick = () => { $('#sQ').value = b.textContent; runSearch(true); };
});

/* ───── پیشنهاد بر پایهٔ گراف استناد */
$('#recGo').onclick = async () => {
  const st = $('#recState'), w = $('#recList');
  $('#recGo').disabled = true;
  st.textContent = 'در حال خواندن گرافِ استناد…';
  w.innerHTML = '';
  try {
    const rows = await api('/api/papers');
    const dois = rows.map((r) => r.doi).filter(Boolean);
    const j = await oaRecommend(dois, 20, (i, n, what) => {
      st.textContent = what + ' — گام ' + fa(i) + ' از ' + fa(n);
    });
    const n = (j.results || []).length;
    st.textContent = n
      ? fa(n) + ' مقاله که احتمالاً باید در کتابخانه‌تان باشد (از میان ' + fa(j.seen) + ' منبعِ بررسی‌شده)'
      : 'چیز تازه‌ای پیدا نشد';
    (j.results || []).forEach((r) => w.appendChild(resultCard(r)));
  } catch (e) { st.textContent = e.message; }
  $('#recGo').disabled = false;
};

/* ───── دیده‌بانی */
async function loadWatches() {
  try {
    const rows = await api('/api/watches');
    const w = $('#wList'); w.innerHTML = '';
    if (!rows.length) { w.appendChild(el('div', 'note', 'هنوز دیده‌بانی ندارید.')); return; }
    rows.forEach((r) => {
      const c = el('div', 'card');
      const head = el('div', 'tags');
      head.appendChild(el('span', 'tag id', r.label));
      head.appendChild(el('span', 'tag', fa(r.seen) + ' مقالهٔ دیده‌شده'));
      const x = el('button', 'x', '×');
      x.title = 'حذف دیده‌بان';
      x.onclick = async () => { await fetch('/api/watches/' + r.id, { method: 'DELETE' }); loadWatches(); };
      head.appendChild(x);
      c.appendChild(head);
      c.appendChild(el('div', 'doi', r.query));
      w.appendChild(c);
    });
  } catch { /* سرور خواب است */ }
}

$('#wAdd').onclick = async () => {
  const st = $('#wState');
  const query = $('#wQ').value.trim();
  if (!query) { st.textContent = 'عبارت لازم است'; return; }
  st.textContent = 'در حال ثبت و خواندن وضعیت فعلی…';
  try {
    const j = await post('/api/watches', { query, label: $('#wLabel').value.trim() || query });
    $('#wQ').value = $('#wLabel').value = '';
    st.textContent = 'ثبت شد — ' + fa(j.baseline) + ' مقالهٔ فعلی به‌عنوان «دیده‌شده» علامت خورد';
    loadWatches();
  } catch (e) { st.textContent = e.message; }
};

async function checkWatches(silent = false) {
  const st = $('#wState'), w = $('#wFresh');
  if (!silent) st.textContent = 'در حال بررسی…';
  try {
    const j = await post('/api/watches/check', {});
    const badge = $('#newBadge');
    badge.hidden = !j.newCount;
    badge.textContent = fa(j.newCount);
    if (silent) return j.newCount;
    w.innerHTML = '';
    st.textContent = j.newCount ? fa(j.newCount) + ' مقالهٔ تازه' : 'چیز تازه‌ای نیست';
    j.watches.forEach((wa) => {
      if (!wa.fresh?.length) return;
      w.appendChild(el('h2', 'sub', 'تازه در «' + wa.label + '»'));
      wa.fresh.forEach((r) => w.appendChild(resultCard(r, 'تازه')));
    });
    return j.newCount;
  } catch (e) { if (!silent) st.textContent = e.message; return 0; }
}
$('#wCheck').onclick = () => checkWatches(false);

/* ───── آوردن مقاله با DOI */
function doiPreview(d) {
  const w = $('#doiCard'); w.innerHTML = '';
  const c = resultCard(d, (d.found_in || []).join(' + '));
  c.classList.add('found');
  w.appendChild(c);
}
$('#doiGo').onclick = async () => {
  const st = $('#doiState'), v = $('#doiIn').value.trim();
  if (!v) { st.textContent = 'یک DOI بنویسید'; return; }
  st.textContent = 'در حال خواندن از پایگاه‌ها…';
  $('#doiCard').innerHTML = '';
  try {
    const d = await api('/api/scholar/enrich?doi=' + encodeURIComponent(v));
    st.textContent = 'پیدا شد — بررسی کنید و اگر درست است اضافه کنید.';
    doiPreview(d);
  } catch (e) { st.textContent = e.message; }
};
$('#doiIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#doiGo').click(); });

/* ───── تکمیل خودکار کتابخانهٔ موجود */
async function enrichStatus() {
  try {
    const s = await api('/api/enrich-status');
    const left = s.with_doi - Math.min(s.done, s.with_doi);
    $('#enrichHint').textContent = left > 0
      ? fa(left) + ' مقالهٔ DOI‌دار هنوز تکمیل نشده. با یک دکمه چکیده، نویسنده‌ها، تعداد استناد و لینک PDF رایگانشان را می‌آورم.'
      : fa(s.abstracts) + ' چکیده و ' + fa(s.free_pdf) + ' لینک متن کاملِ رایگان آمده. همه تکمیل‌اند.';
    $('#enrichGo').disabled = left === 0;
  } catch { /* بی‌خیال */ }
}

/* ───── آوردن متن کامل مقالات رایگان، تا جست‌وجو در متن معنا پیدا کند */
async function textStatus() {
  try {
    const s2 = await api('/api/text-status');
    $('#textHint').textContent = s2.fetchable > 0
      ? fa(s2.have) + ' مقاله متن کامل دارد. ' + fa(s2.fetchable) +
        ' مقالهٔ دیگر در PMC آزاد است و متنشان را می‌شود آورد — بعدش جست‌وجو داخل خودِ متن کار می‌کند.'
      : fa(s2.have) + ' مقاله متن کامل دارد. بقیه یا آزاد نیستند یا در PMC نیستند؛ ' +
        'برای آنها می‌توانید PDF را خودتان آپلود کنید.';
    $('#textGo').disabled = s2.fetchable === 0;
  } catch { /* بی‌خیال */ }
}

$('#textGo').onclick = async () => {
  const btn = $('#textGo'), bar = $('#textBar'), hint = $('#textHint');
  btn.disabled = true; bar.hidden = false;
  let got = 0, total = 0;
  try {
    total = (await api('/api/text-status')).fetchable || 1;
    for (let guard = 0; guard < 40; guard++) {
      const j = await post('/api/fetch-texts', { limit: 4 });
      got += j.done.filter((d) => d.ok).length;
      const pct = Math.round(100 * (total - j.remaining) / total);
      bar.firstElementChild.style.width = Math.min(100, Math.max(4, pct)) + '%';
      hint.textContent = 'متن ' + fa(got) + ' مقاله آورده شد… (' + fa(j.remaining) + ' مانده)';
      if (!j.remaining || !j.done.length) break;
    }
    hint.textContent = 'متن کامل ' + fa(got) + ' مقاله ذخیره شد.';
  } catch (e) { hint.textContent = e.message; }
  bar.hidden = true;
  textStatus();
};

$('#enrichGo').onclick = async () => {
  const btn = $('#enrichGo'), bar = $('#enrichBar'), hint = $('#enrichHint');
  btn.disabled = true; bar.hidden = false;
  let total = 0, ok = 0;
  try {
    const s = await api('/api/enrich-status');
    total = Math.max(1, s.with_doi - s.done);
    for (let guard = 0; guard < 60; guard++) {
      const j = await post('/api/enrich-batch', { limit: 6 });
      ok += j.done.filter((d) => d.ok).length;
      const pct = Math.round(100 * (total - j.remaining) / total);
      bar.firstElementChild.style.width = Math.min(100, Math.max(4, pct)) + '%';
      hint.textContent = fa(total - j.remaining) + ' از ' + fa(total) + ' تکمیل شد…';
      if (!j.remaining || !j.done.length) break;
    }
    hint.textContent = fa(ok) + ' مقاله تکمیل شد.';
    loadLibrary();
  } catch (e) { hint.textContent = e.message; }
  bar.hidden = true;
  enrichStatus();
};

/** از هر جای برنامه: برو به کتابخانه و همین مقاله را نشان بده. */
function showInLibrary(p) {
  location.hash = '#library';
  $('#qLib').value = p.doi || (p.title || '').slice(0, 60);
  $('#qLib').dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => {
    const card = [...document.querySelectorAll('#libList .card')]
      .find((c) => c.querySelector('.tag.id')?.textContent === '#' + fa(p.id))
      || document.querySelector('#libList .card');
    if (card) {
      card.classList.add('flash');
      card.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => card.classList.remove('flash'), 2600);
    }
  }, 700);
}

/* ═════════ رسم ساختار و جست‌وجو بر اساس آن ═════════ */
let JSME_APPLET = null;
let FORCED_NAMES = null;   // نام‌های ترکیبی که از روی ساختار شناسایی شده

async function bootSketcher() {
  if (JSME_APPLET) return;
  const st = $('#dwState');
  st.textContent = 'در حال بار کردن ویرایشگر ساختار…';
  try {
    const { sketcher } = await import('/sketch.js?v=27');
    JSME_APPLET = await sketcher('jsme', { height: '360px' });
    st.textContent = 'ساختار را بکشید و «شناسایی کن» را بزنید.';
  } catch (e) {
    st.textContent = e.message + ' — می‌توانید به‌جایش SMILES را در کادر زیر بچسبانید.';
  }
}

/* ───── دو ویرایشگر: ساده روی گوشی، حرفه‌ای روی دسکتاپ */

let ENGINE = 'jsme';        // کدام ویرایشگر جلوی چشم است
let RESHIKI_EDITOR = null;  // نمونهٔ ادیتور ReShiki، وقتی بار شد

/**
 * ReShiki همان برنامهٔ دسکتاپ است که داخل صفحه اجرا می‌شود: رسم واکنش،
 * قالب‌های آماده، سبک نشر (JACS/ACS)، نام‌گذاری آفلاین و خروجی SVG/PDF.
 * ولی ۱۲ مگابایت است و حداقل ۱۰۴۰×۶۸۰ پیکسل می‌خواهد، پس خودکار بار نمی‌شود
 * و روی گوشی اصلاً پیشنهاد نمی‌شود.
 */
async function showReshikiEditor() {
  const note = $('#dwEngineNote'), st = $('#dwState');
  const R = await import('/reshiki.js?v=27');
  if (!R.editorFits()) {
    note.textContent = 'صفحهٔ این دستگاه برای ادیتور حرفه‌ای کوچک است (حداقل ۱۰۴۰×۶۸۰).';
    return;
  }
  $('#jsme').hidden = true;
  $('#reshiki').hidden = false;
  $('#dwUseJsme').setAttribute('aria-pressed', 'false');
  $('#dwUseReshiki').setAttribute('aria-pressed', 'true');
  ENGINE = 'reshiki';

  if (RESHIKI_EDITOR) return;
  note.textContent = 'بار اول حدود ۱۲ مگابایت دانلود می‌شود؛ بعد از آن در حافظهٔ مرورگر می‌ماند.';
  try {
    RESHIKI_EDITOR = await R.mountEditor($('#reshiki'), {
      data: $('#dwSmiles').value.trim() || undefined,
      format: 'smiles',
    });
    note.textContent = 'ReShiki آماده است.';
    st.textContent = 'بکشید، بعد «از روی نقاشی» را بزنید. Import → Name هم اسم شیمیایی را آفلاین می‌خواند.';
  } catch (e) {
    note.textContent = e.message;
    showJsmeEditor();
  }
}

function showJsmeEditor() {
  $('#reshiki').hidden = true;
  $('#jsme').hidden = false;
  $('#dwUseReshiki').setAttribute('aria-pressed', 'false');
  $('#dwUseJsme').setAttribute('aria-pressed', 'true');
  ENGINE = 'jsme';
  bootSketcher();
}

$('#dwUseReshiki').onclick = () => showReshikiEditor();
$('#dwUseJsme').onclick = () => showJsmeEditor();

/** SMILES را از هر ویرایشگری که جلوی چشم است می‌خواند. */
async function smilesFromEditor() {
  if (ENGINE === 'reshiki' && RESHIKI_EDITOR) return (await RESHIKI_EDITOR.save('smiles')).trim();
  if (JSME_APPLET) return (JSME_APPLET.smiles() || '').trim();
  return '';
}

$('#dwFromSketch').onclick = async () => {
  try {
    const s = await smilesFromEditor();
    if (!s) { $('#dwState').textContent = 'چیزی کشیده نشده'; return; }
    $('#dwSmiles').value = s;
    $('#dwState').textContent = 'SMILES از نقاشی خوانده شد.';
    identifyDrawn();
  } catch (e) { $('#dwState').textContent = 'خواندن نقاشی نشد: ' + e.message; }
};

document.querySelectorAll('.chip.dwEx').forEach((b) => {
  b.onclick = () => { $('#dwSmiles').value = b.dataset.s; identifyDrawn(); };
});
$('#dwGo').onclick = () => identifyDrawn();
$('#dwSmiles').addEventListener('keydown', (e) => { if (e.key === 'Enter') identifyDrawn(); });

async function identifyDrawn() {
  const st = $('#dwState'), card = $('#dwCard'), papers = $('#dwPapers');
  // اگر چیزی در کادر نیست ولی نقاشی هست، از نقاشی بخوان
  let smiles = $('#dwSmiles').value.trim();
  if (!smiles) { try { smiles = await smilesFromEditor(); $('#dwSmiles').value = smiles; } catch { /* */ } }
  if (!smiles) { st.textContent = 'اول ساختاری بکشید یا SMILES بدهید'; return; }

  card.innerHTML = ''; papers.innerHTML = '';
  // اول آنچه بی‌اینترنت و بی‌سقف از خودِ ساختار درمی‌آید؛ بعد سراغ PubChem
  localStructureCard(smiles);

  st.textContent = 'در حال شناسایی در PubChem…';
  try {
    const sk = await import('/sketch.js?v=27');
    const c = await sk.identify(smiles);

    if (!c.found) {
      st.textContent = 'این ساختار دقیقاً در PubChem نیست — شاید ترکیب تازه‌ای باشد.';
      const near = await sk.closest(smiles);
      if (near.length) {
        card.appendChild(el('div', 'note', 'نزدیک‌ترین ترکیب‌های شناخته‌شده:'));
        card.appendChild(thumbGrid(near));
      }
      return;
    }

    card.appendChild(compoundCard(c));
    st.textContent = 'شناسایی شد — حالا می‌توانید در مقالات دنبالش بگردید.';
  } catch (e) { st.textContent = e.message; }
}

/* ───── آنچه بدون اینترنت از خودِ ساختار درمی‌آید (ReShiki، روی همین دستگاه) */

/**
 * یک فایل را برای دانلود می‌دهد.
 * با download() پایین‌تر یکی نیست: آن BOM به اولِ متن می‌چسباند (برای CSV لازم
 * است)، ولی اینجا خروجی می‌تواند PDF یا PNG باشد و یک بایتِ اضافه خرابش می‌کند.
 */
function downloadBytes(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * برخلاف PubChem، این‌ها سقف درخواست ندارند، آفلاین کار می‌کنند، و برای
 * ترکیبِ تازه‌ای که هنوز هیچ‌جا ثبت نشده هم جواب می‌دهند — یعنی دقیقاً
 * همان حالتی که مولکول‌های پیشنهادی ما در آن‌اند.
 */
async function localStructureCard(smiles) {
  const box = $('#dwLocal');
  box.innerHTML = '';
  const card = el('div', 'card');
  card.appendChild(el('div', 'hint', 'محاسبهٔ روی دستگاه خودتان — بی‌اینترنت، بی‌سقف (ReShiki)'));
  const wait = el('div', 'note', 'در حال محاسبه…');
  card.appendChild(wait);
  box.appendChild(card);

  try {
    const R = await import('/reshiki.js?v=27');
    const d = await R.describe(smiles, 'smiles');
    wait.remove();

    const split = el('div', 'molRow');
    const pic = el('div', 'mol');
    pic.innerHTML = await R.svg(d.mol, 'mol');   // SVG، نه عکسِ کمحجمِ وب
    split.appendChild(pic);

    const dl = el('dl', 'kv grow');
    // فرمول با رقم فارسی نوشته نمی‌شود: C15H11NO2 یک نماد شیمیایی است، نه عدد
    dl.appendChild(el('dt', null, 'فرمول'));
    dl.appendChild(el('dd', 'ltr', d.formula || '—'));
    [['جرم مولکولی', d.mass], ['اتم سنگین', d.heavyAtoms], ['پیوند', d.bonds]]
      .forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v == null ? '—' : fa(v))); });
    split.appendChild(dl);
    card.appendChild(split);

    card.appendChild(el('div', 'doi ltr', d.smiles));
    card.appendChild(el('div', 'hint ltr', d.inchi));

    const row = el('div', 'row');
    for (const [label, fmt, mime, ext] of [
      ['MOL', 'mol', 'chemical/x-mdl-molfile', 'mol'],
      ['CDXML', 'cdxml', 'application/xml', 'cdxml'],
      ['SVG', 'svg', 'image/svg+xml', 'svg'],
      ['PDF', 'pdf', 'application/pdf', 'pdf'],
    ]) {
      const b = el('button', 'btn ghost sm', label);
      b.onclick = async () => {
        b.disabled = true;
        try { downloadBytes('structure.' + ext, await R.toFormat(d.mol, fmt, 'mol'), mime); }
        catch (e) { $('#dwState').textContent = 'خروجی ' + label + ' نشد: ' + e.message; }
        finally { b.disabled = false; }
      };
      row.appendChild(b);
    }

    for (const nuc of ['13C', '1H']) {
      const b = el('button', 'btn ghost sm', 'پیش‌بینی NMR ' + nuc);
      b.onclick = async () => {
        b.disabled = true; b.textContent = 'محاسبه…';
        try { card.appendChild(nmrTable(await R.nmr(d.mol, nuc, 'mol'), nuc)); }
        catch (e) { card.appendChild(el('div', 'note', 'پیش‌بینی نشد: ' + e.message)); }
        finally { b.remove(); }
      };
      row.appendChild(b);
    }
    card.appendChild(row);
  } catch (e) {
    wait.textContent = 'موتور شیمی بار نشد: ' + e.message;
  }
}

/** جدول شیفت‌های پیش‌بینی‌شده. ردیفِ بی‌داده هم می‌ماند، تا معلوم باشد کجا ساکت است. */
function nmrTable(p, nuc) {
  const d = el('details');
  d.open = true;
  const known = p.rows.filter((r) => r.ppm != null).length;
  d.appendChild(el('summary', null,
    `پیش‌بینی ${nuc === '13C' ? '¹³C' : '¹H'} — ${fa(known)} جایگاه از ${fa(p.rows.length)} دادهٔ مرجع داشت`));

  const t = el('table', 'kvTable');
  const head = el('tr');
  ['اتم', 'شیفت (ppm)', 'انحراف معیار', 'بازه', 'مرجع'].forEach((h) => head.appendChild(el('th', null, h)));
  t.appendChild(head);
  for (const r of p.rows) {
    const tr = el('tr');
    const label = (nuc === '1H' && r.hydrogen_count ? `H روی C${r.atom} (${fa(r.hydrogen_count)}H)` : 'اتم ' + r.atom);
    tr.appendChild(el('td', null, label));
    tr.appendChild(el('td', null, r.ppm == null ? '—' : fa(r.ppm.toFixed(2))));
    tr.appendChild(el('td', null, r.sd == null ? '—' : fa(r.sd.toFixed(2))));
    tr.appendChild(el('td', null, r.min == null ? '—' : fa(r.min.toFixed(1)) + '–' + fa(r.max.toFixed(1))));
    tr.appendChild(el('td', null, r.references == null ? '—' : fa(r.references)));
    t.appendChild(tr);
  }
  d.appendChild(t);
  // شرط‌ها و محدودیت‌ها را پنهان نمی‌کنیم: این عدد جای طیف واقعی را نمی‌گیرد
  d.appendChild(el('div', 'hint', [p.conditions, p.limitations].filter(Boolean).join(' · ')));
  d.appendChild(el('div', 'hint ltr', p.credit || ''));
  return d;
}

function thumbGrid(list) {
  const box = el('div', 'simGrid');
  list.forEach((s) => {
    const a = el('a', 'simCell');
    a.href = s.page; a.target = '_blank'; a.rel = 'noopener';
    const im = document.createElement('img');
    im.src = s.image; im.alt = s.formula || ''; im.loading = 'lazy';
    a.appendChild(im);
    a.appendChild(el('span', null, s.formula || ('CID ' + s.cid)));
    box.appendChild(a);
  });
  return box;
}

function compoundCard(c) {
  const card = el('div', 'card found');
  const head = el('div', 'tags');
  head.appendChild(el('span', 'tag id', 'CID ' + fa(c.cid)));
  if (c.formula) head.appendChild(el('span', 'tag', c.formula));
  head.appendChild(el('span', c.drugLike ? 'tag ok' : 'tag no',
    c.drugLike ? 'دارومانند' : fa(c.lipinskiViolations) + ' نقض لیپینسکی'));
  card.appendChild(head);

  card.appendChild(el('h3', null, c.common || c.iupac || ('CID ' + c.cid)));
  if (c.iupac && c.iupac !== c.common) card.appendChild(el('div', 'hint ltr', c.iupac));

  const split = el('div', 'molRow');
  const img = document.createElement('img');
  img.className = 'mol'; img.src = c.image; img.alt = '';
  split.appendChild(img);
  const dl = el('dl', 'kv grow');
  [['جرم مولکولی', c.mw], ['logP', c.logp], ['TPSA', c.tpsa],
   ['دهندهٔ H', c.hbd], ['گیرندهٔ H', c.hba], ['پیوند چرخان', c.rotb]]
    .forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v == null ? '—' : fa(v))); });
  split.appendChild(dl);
  card.appendChild(split);
  card.appendChild(el('div', 'doi ltr', c.smiles));
  if (c.synonyms.length) {
    const d = el('details');
    d.appendChild(el('summary', null, 'نام‌های دیگر (' + fa(c.synonyms.length) + ')'));
    d.appendChild(el('div', 'body ltr', c.synonyms.join('  ·  ')));
    card.appendChild(d);
  }

  const row = el('div', 'row');
  const find = el('button', 'btn primary sm', 'مقالاتش را پیدا کن');
  find.onclick = () => {
    find.disabled = true;
    find.textContent = 'می‌روم به کشف مقاله…';
    searchFromStructure(c).finally(() => {
      find.disabled = false;
      find.textContent = 'مقالاتش را پیدا کن';
    });
  };
  row.appendChild(find);

  const bio = el('button', 'btn ghost sm', 'فعالیت زیستی');
  bio.onclick = async () => {
    bio.disabled = true; bio.textContent = 'در حال خواندن…';
    try {
      const cl = await import('/chembl.js?v=27');
      const mol = await cl.findMolecule(c.smiles);
      const { rows } = await cl.activitiesOf(mol.id);
      bio.remove();
      if (!rows.length) card.appendChild(el('div', 'note', 'در ChEMBL اندازه‌گیری‌ای برایش ثبت نشده.'));
      else card.appendChild(actTable(rows, false));
    } catch (e) { bio.disabled = false; bio.textContent = e.message; }
  };
  row.appendChild(bio);

  const a = el('a', 'btn ghost sm', 'صفحهٔ PubChem');
  a.href = c.page; a.target = '_blank'; a.rel = 'noopener';
  row.appendChild(a);
  card.appendChild(row);
  return card;
}

/**
 * جست‌وجو را به بخش «کشف مقاله» می‌سپارد، با نام‌های همین ترکیب.
 * آنجا کلیدهای پایگاه، حالت دقیق و صفحه‌بندی هست؛ ساختن جست‌وجوی دوم
 * فقط کار را دوتکه می‌کرد.
 */
async function searchFromStructure(c) {
  const names = [c.common, c.iupac, ...(c.synonyms || [])].filter(Boolean);
  FORCED_NAMES = { names: [...new Set(names)].slice(0, 14), cid: c.cid };
  location.hash = '#discover';
  const tab = document.querySelector('#dTabs .tab[data-d="search"]');
  if (tab) tab.click();
  $('#sQ').value = c.common || c.iupac || '';
  exactOnly = true;
  $('#exactChip').setAttribute('aria-pressed', 'true');
  $('#sAnd').value = '';
  $('#sAnd').dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#v-discover')?.scrollIntoView({ block: 'start' });
  await runSearch(true);
}

/* ═════════ ترجمهٔ مقاله ═════════ */
let TR = { paper: null, sections: [], engine: 'auto' };

/** از هر جای برنامه می‌شود گفت «این مقاله را ترجمه کن». */
async function openTranslator(paper) {
  location.hash = '#translate';
  $('#trQ').value = paper.title || paper.doi || '';
  await loadForTranslation(paper);
}

$('#trFind').onclick = async () => {
  const st = $('#trState'), picks = $('#trPicks');
  const qv = $('#trQ').value.trim();
  if (qv.length < 3) { st.textContent = 'بخشی از عنوان یا DOI را بنویسید'; return; }
  st.textContent = 'در حال گشتن در کتابخانه…';
  picks.innerHTML = ''; $('#trPaper').innerHTML = ''; $('#trOut').innerHTML = '';
  try {
    const rows = await api('/api/papers?search=' + encodeURIComponent(qv));
    if (!rows.length) { st.textContent = 'در کتابخانه پیدا نشد'; return; }
    if (rows.length === 1) { await loadForTranslation(rows[0]); return; }
    st.textContent = fa(rows.length) + ' مقاله پیدا شد — کدام؟';
    rows.slice(0, 12).forEach((r) => {
      const b = el('button', 'chip sm', (r.title || r.doi || '').slice(0, 70));
      b.onclick = () => loadForTranslation(r);
      picks.appendChild(b);
    });
  } catch (e) { st.textContent = e.message; }
};
$('#trQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#trFind').click(); });

async function loadForTranslation(paper) {
  const st = $('#trState'), head = $('#trPaper'), out = $('#trOut');
  $('#trPicks').innerHTML = '';
  out.innerHTML = '';
  st.textContent = 'در حال خواندن متن مقاله…';
  try {
    const { sections } = await import('/translate.js?v=27');
    let full = '';
    try { full = (await api('/api/papers/' + paper.id + '/text')).raw_text || ''; } catch { /* ندارد */ }
    TR.paper = paper;
    TR.sections = full.length > 200 ? sections(full) : [];

    head.innerHTML = '';
    const c = el('div', 'card found');
    const tags = el('div', 'tags');
    tags.appendChild(el('span', 'tag id', '#' + fa(paper.id)));
    tags.appendChild(el('span', full.length > 200 ? 'tag ok' : 'tag no',
      full.length > 200 ? 'متن کامل دارد' : 'متن کامل ندارد'));
    c.appendChild(tags);
    c.appendChild(el('h3', null, paper.title));
    if (paper.doi) c.appendChild(el('div', 'doi', paper.doi));

    const bar = el('div', 'row');
    const engines = await (await import('/translate.js?v=27')).availableEngines();
    const sel = document.createElement('select');
    engines.forEach((en) => {
      const o = el('option', null, en.label + ' — ' + en.note);
      o.value = en.key; sel.appendChild(o);
    });
    sel.onchange = () => { TR.engine = sel.value; };
    TR.engine = engines[0]?.key || 'mymemory';
    const lab = el('label', 'fld grow', 'موتور ترجمه');
    lab.appendChild(sel);
    bar.appendChild(lab);
    c.appendChild(bar);
    head.appendChild(c);

    // چکیده همیشه هست، حتی وقتی متن کامل نداریم
    const blocks = [];
    if (paper.abstract) blocks.push({ i: -2, title: 'چکیده', text: paper.abstract });
    if (paper.summary && paper.summary !== paper.abstract)
      blocks.push({ i: -1, title: 'خلاصه', text: paper.summary });
    blocks.push(...TR.sections);

    if (!blocks.length) {
      st.textContent = 'این مقاله نه متن کامل دارد نه چکیده. فایلش را از «افزودن مقاله» بدهید.';
      return;
    }
    st.textContent = fa(blocks.length) + ' بخش آمادهٔ ترجمه — روی هرکدام بزنید';
    blocks.forEach((b) => out.appendChild(sectionCard(b)));
  } catch (e) { st.textContent = e.message; }
}

function sectionCard(block) {
  const c = el('div', 'card');
  const head = el('div', 'tags');
  head.appendChild(el('span', 'tag id', block.title));
  head.appendChild(el('span', 'tag', fa(block.text.length) + ' نویسه'));
  c.appendChild(head);

  const orig = el('details');
  orig.appendChild(el('summary', null, 'متن اصلی'));
  orig.appendChild(el('div', 'body ltr', block.text));
  c.appendChild(orig);

  const row = el('div', 'row');
  const go = el('button', 'btn primary sm', 'ترجمه کن');
  const note = el('span', 'hint');
  go.onclick = async () => {
    go.disabled = true;
    try {
      const { translate } = await import('/translate.js?v=27');
      const res = await translate(block.text, {
        engine: TR.engine,
        onProgress: (done, total, msg) => {
          note.textContent = msg || (total ? fa(done) + ' از ' + fa(total) : '');
        },
      });
      note.textContent = 'با ' + res.engine;
      const fa_ = el('div', 'persianOut');
      fa_.appendChild(el('span', 'hint', 'ترجمهٔ فارسی — پیش‌نویس ماشینی، اصطلاحات تخصصی را بازبینی کنید'));
      fa_.appendChild(el('div', 'body', res.text));
      const copy = el('button', 'btn ghost sm', 'رونوشت');
      copy.onclick = () => {
        navigator.clipboard?.writeText(res.text).then(
          () => { copy.textContent = 'رونوشت شد ✓'; },
          () => { copy.textContent = 'نشد'; });
      };
      fa_.appendChild(copy);
      c.appendChild(fa_);
      go.textContent = 'دوباره ترجمه کن';
      go.disabled = false;
    } catch (e) { note.textContent = e.message; go.disabled = false; }
  };
  row.appendChild(go);
  row.appendChild(note);
  c.appendChild(row);
  return c;
}

/* ═════════ جست‌وجو در متن فایل‌های کتابخانه ═════════ */
async function searchInFiles() {
  const st = $('#ifState'), out = $('#ifOut');
  const main = $('#ifQ').value.trim();
  if (main.length < 2) { st.textContent = 'عبارت را کامل‌تر بنویسید'; return; }
  const extra = splitTerms($('#ifAnd').value);
  const terms = [main, ...extra];
  st.textContent = 'در حال گشتن…';
  out.innerHTML = '';
  try {
    // نام ترکیب را به مترادف‌هایش گسترش می‌دهیم: فایل ممکن است املای دیگری داشته باشد
    const { expandChemicalName } = await import('/phrase.js?v=27');
    const groups = [];
    let synNote = '';
    for (const t of terms) {
      const chem = await expandChemicalName(t);
      if (chem.resolved && chem.names.length > 1) {
        groups.push(chem.names.slice(0, 12).join('~'));
        synNote += ' · «' + t + '» با ' + fa(chem.names.length - 1) + ' نام دیگرش هم سنجیده شد';
      } else groups.push(t);
    }
    const j = await api('/api/search-text?q=' + encodeURIComponent(groups.join('|')));
    if (!j.papers.length) {
      st.textContent = terms.length > 1
        ? 'هیچ مقاله‌ای هر ' + fa(terms.length) + ' واژه را با هم نداشت (از ' + fa(j.searched) + ' مقاله)'
        : 'در هیچ‌کدام از ' + fa(j.searched) + ' مقالهٔ کتابخانه پیدا نشد';
      if (j.withText === 0) out.appendChild(el('div', 'note',
        'عنوان و چکیده و خلاصهٔ همهٔ مقالات گشته شد، ولی هنوز هیچ مقاله‌ای متن کامل ندارد. ' +
        'برای گشتن در متن مقاله، فایل PDF آن را از بخش «افزودن مقاله» بدهید.'));
      return;
    }
    st.textContent = fa(j.totalHits) + ' مورد در ' + fa(j.papers.length) + ' مقاله — کل کتابخانه (' +
      fa(j.searched) + ' مقاله، ' + fa(j.withText) + ' تا با متن کامل) گشته شد' + synNote;

    j.papers.forEach((p) => {
      const c = el('div', 'card');
      const head = el('div', 'tags');
      head.appendChild(el('span', 'tag id', '#' + fa(p.id)));
      if (p.filename) head.appendChild(el('span', 'tag', p.filename));
      if (p.pages) head.appendChild(el('span', 'tag', fa(p.pages) + ' صفحه'));
      head.appendChild(el('span', p.hasText ? 'tag ok' : 'tag',
        p.hasText ? 'متن کامل دارد' : 'فقط عنوان و چکیده'));
      head.appendChild(el('span', 'tag ok', fa(p.count) + ' مورد'));
      c.appendChild(head);
      c.appendChild(el('h3', null, p.title));

      const nav = el('div', 'row');
      const open = el('button', 'btn ghost sm', 'باز کردن در کتابخانه');
      open.onclick = () => showInLibrary(p);
      nav.appendChild(open);
      const tr = el('button', 'btn ghost sm', 'ترجمه‌اش کن');
      tr.onclick = async () => {
        try {
          const rows = await api('/api/papers?search=' + encodeURIComponent(p.title.slice(0, 60)));
          const full = rows.find((x) => String(x.id) === String(p.id)) || rows[0];
          if (full) openTranslator(full);
        } catch (e) { nav.appendChild(el('span', 'hint', e.message)); }
      };
      nav.appendChild(tr);
      c.appendChild(nav);

      p.terms.forEach((t) => {
        if (terms.length > 1 || t.matched !== t.term) {
          c.appendChild(el('div', 'hint', '«' + (t.matched || t.term) + '» — ' + fa(t.hits.length) + ' بار'));
        }
        t.hits.forEach((h) => {
          const sn = el('div', 'snippet');
          const label = h.where === 'متن کامل'
            ? (h.page ? 'متن کامل، صفحهٔ ' + fa(h.page) + (h.exact ? '' : ' (تخمینی)') + ': ' : 'متن کامل: ')
            : (h.where ? h.where + ': ' : '');
          sn.appendChild(el('span', 'hint', label));
          sn.appendChild(document.createTextNode('…' + h.snippet + '…'));
          if (h.loose) sn.appendChild(el('span', 'hint', ' — با نادیده گرفتن نشانه‌ها'));
          c.appendChild(sn);
        });
      });
      out.appendChild(c);
    });
  } catch (e) { st.textContent = e.message; }
}
$('#ifGo').onclick = searchInFiles;
['#ifQ', '#ifAnd'].forEach((s) => $(s).addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchInFiles();
}));

/* ═════════ جدول شواهد ═════════ */
let MX = { head: [], rows: [] };

async function buildMatrix() {
  const st = $('#mxState'), wrap = $('#mxWrap');
  st.textContent = 'در حال ساختن…';
  wrap.innerHTML = '';
  try {
    const ex = await import('/extract.js?v=27');
    const p = new URLSearchParams();
    if ($('#mxQ').value.trim()) p.set('search', $('#mxQ').value.trim());
    const rows = await api('/api/papers?' + p);
    const tpl = TEMPLATES.find((t) => t.key === $('#mxTpl').value);
    const wantNums = $('#mxNums').getAttribute('aria-pressed') === 'true';
    const wantAssay = $('#mxAssay').getAttribute('aria-pressed') === 'true';

    const head = ['#', 'عنوان', 'سال', 'مجله'];
    if (tpl) head.push(...tpl.fields.map((f) => f.label));
    if (wantAssay) head.push('آزمون‌ها');
    if (wantNums) head.push('اعداد کلیدی');
    head.push('DOI');

    // متن کامل فقط برای مقالاتی که فایلشان را داده‌اید موجود است
    const needText = (wantNums || wantAssay) && rows.filter((r) => r.source === 'file' || r.filename);
    const texts = new Map();
    if (needText && needText.length) {
      st.textContent = 'خواندن متن ' + fa(needText.length) + ' مقاله…';
      for (const r of needText) {
        try {
          const t = await api('/api/papers/' + r.id + '/text');
          if (t.raw_text) texts.set(r.id, t.raw_text);
        } catch { /* رد شو */ }
      }
    }

    let numbered = 0;
    const out = rows.map((r, i) => {
      const body = texts.get(r.id) || r.abstract || r.summary || '';
      const cells = [fa(i + 1), r.title || '—', r.year ? fa(r.year) : '—', r.journal || '—'];
      if (tpl) tpl.fields.forEach((f) => cells.push((r.fields || {})[f.key] || '—'));
      if (wantAssay) cells.push(ex.detectAssays(body).join('، ') || '—');
      if (wantNums) {
        const best = ex.bestPerAssay(ex.extractMeasures(body));
        if (best.length) numbered++;
        cells.push(best.map((b) =>
          `${b.metric} ${b.value} ${b.unit}${b.assay !== '—' ? ' (' + b.assay + ')' : ''}${b.compound ? ' — ترکیب ' + b.compound : ''}`
        ).join(' ؛ ') || '—');
      }
      cells.push(r.doi || '—');
      return cells;
    });

    MX = { head, rows: out };
    const table = el('table');
    const thead = el('thead'), htr = el('tr');
    head.forEach((h) => htr.appendChild(el('th', null, h)));
    thead.appendChild(htr); table.appendChild(thead);
    const tb = el('tbody');
    out.forEach((cells) => {
      const tr = el('tr');
      cells.forEach((c) => tr.appendChild(el('td', null, String(c))));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    wrap.appendChild(table);

    st.textContent = fa(out.length) + ' مقاله در جدول' +
      (wantNums ? ' — عدد زیست‌سنجی برای ' + fa(numbered) + ' مقاله پیدا شد' : '') +
      (needText && !needText.length ? ' · برای اعداد، فایل مقاله لازم است' : '');
  } catch (e) { st.textContent = e.message; }
}

$('#mxGo').onclick = buildMatrix;
['#mxNums', '#mxAssay'].forEach((s) => {
  $(s).onclick = (e) => e.target.setAttribute('aria-pressed',
    String(e.target.getAttribute('aria-pressed') !== 'true'));
});

function download(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Word و Excel هر دو جدولِ HTML را می‌خوانند — بدون هیچ کتابخانهٔ بیرونی. */
function matrixHtml(title) {
  if (!MX.head.length) return null;
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8">
<style>
 body{font-family:Tahoma,'Times New Roman',serif;direction:rtl}
 h1{font-size:16pt}
 table{border-collapse:collapse;width:100%;font-size:9pt}
 th,td{border:1px solid #666;padding:5px 7px;text-align:right;vertical-align:top}
 th{background:#dbe5f1;font-weight:bold}
</style></head><body dir="rtl">
<h1>${esc(title)}</h1>
<table><thead><tr>${MX.head.map((h) => '<th>' + esc(h) + '</th>').join('')}</tr></thead>
<tbody>${MX.rows.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('')}</tbody>
</table></body></html>`;
}

$('#mxWord').onclick = () => {
  const html = matrixHtml('جدول شواهد — کتابخانهٔ مقالات');
  if (!html) { $('#mxState').textContent = 'اول جدول را بسازید'; return; }
  download('جدول-شواهد.doc', html, 'application/msword');
};

$('#mxExcel').onclick = () => {
  const html = matrixHtml('جدول شواهد');
  if (!html) { $('#mxState').textContent = 'اول جدول را بسازید'; return; }
  download('جدول-شواهد.xls', html, 'application/vnd.ms-excel');
};

/* ───── جست‌وجوی ترکیب در PubChem */
const FA_NUM = (v, d = 2) => (v == null ? '—' : fa(Number(v).toFixed(d).replace(/\.?0+$/, '')));

async function pcLookup(qv) {
  const st = $('#pcState'), w = $('#pcCard');
  st.textContent = 'در حال خواندن از PubChem…';
  w.innerHTML = '';
  try {
    const pc = await import('/pubchem.js?v=27');
    const c = await pc.lookup(qv);
    const card = el('div', 'card found');

    const head = el('div', 'tags');
    head.appendChild(el('span', 'tag id', 'CID ' + fa(c.cid)));
    if (c.formula) head.appendChild(el('span', 'tag', c.formula));
    head.appendChild(el('span', c.drugLike ? 'tag ok' : 'tag no',
      c.drugLike ? 'دارومانند' : fa(c.lipinskiViolations) + ' نقض لیپینسکی'));
    card.appendChild(head);
    card.appendChild(el('h3', null, c.name));
    if (c.synonyms.length > 1) card.appendChild(el('div', 'hint', c.synonyms.slice(1).join('، ')));

    const split = el('div', 'molRow');
    const img = document.createElement('img');
    img.className = 'mol'; img.src = c.image; img.alt = 'ساختار ' + c.name;
    split.appendChild(img);

    const dl = el('dl', 'kv grow');
    [['جرم مولکولی', FA_NUM(c.mw)], ['logP', FA_NUM(c.logp)], ['TPSA', FA_NUM(c.tpsa, 1)],
     ['دهندهٔ پیوند هیدروژنی', fa(c.hbd)], ['گیرندهٔ پیوند هیدروژنی', fa(c.hba)],
     ['پیوند چرخان', fa(c.rotb)], ['اتم سنگین', fa(c.heavy)], ['InChIKey', c.inchikey || '—']]
      .forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, String(v))); });
    split.appendChild(dl);
    card.appendChild(split);

    if (c.smiles) card.appendChild(el('div', 'doi', c.smiles));

    const row = el('div', 'row');
    const a = el('a', 'btn ghost sm', 'صفحهٔ PubChem');
    a.href = c.page; a.target = '_blank'; a.rel = 'noopener';
    row.appendChild(a);
    if (c.smiles) {
      const sim = el('button', 'btn ghost sm', 'ترکیب‌های مشابه');
      sim.onclick = async () => {
        sim.disabled = true; sim.textContent = 'در حال جست‌وجو…';
        try {
          const list = await pc.similar(c.smiles, 12);
          sim.remove();
          const box = el('div', 'simGrid');
          list.forEach((s) => {
            const a2 = el('a', 'simCell');
            a2.href = s.page; a2.target = '_blank'; a2.rel = 'noopener';
            const im = document.createElement('img');
            im.src = s.image; im.alt = s.formula; im.loading = 'lazy';
            a2.appendChild(im);
            a2.appendChild(el('span', null, s.formula));
            box.appendChild(a2);
          });
          card.appendChild(box);
        } catch (e) { sim.disabled = false; sim.textContent = e.message; }
      };
      row.appendChild(sim);
    }
    card.appendChild(row);
    w.appendChild(card);
    st.textContent = '';
  } catch (e) { st.textContent = e.message; }
}
$('#pcGo').onclick = () => pcLookup($('#pcQ').value);
$('#pcQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') pcLookup($('#pcQ').value); });
document.querySelectorAll('.chip.pcEx').forEach((b) => {
  b.onclick = () => { $('#pcQ').value = b.textContent; pcLookup(b.textContent); };
});

/* ═════════ فعالیت زیستی از ChEMBL ═════════ */
document.querySelectorAll('#clTabs .tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('#clTabs .tab').forEach((x) => x.classList.toggle('on', x === t));
    $('#cl-mol').hidden = t.dataset.cl !== 'mol';
    $('#cl-tgt').hidden = t.dataset.cl !== 'tgt';
  };
});

/** مقالهٔ مرجعِ یک اندازه‌گیری را وارد کتابخانه می‌کند. */
function refButton(r) {
  if (!r.doi && !r.refTitle) return null;
  const b = el('button', 'btn ghost sm', 'افزودن مرجع به کتابخانه');
  b.onclick = async () => {
    b.disabled = true; b.textContent = 'در حال افزودن…';
    try {
      await post('/api/papers', {
        title: r.refTitle || ('مرجع ' + (r.doi || '')),
        doi: r.doi || null, journal: r.journal || null, year: r.year || null,
        source: 'chembl', tag: r.target || null,
        summary: [r.assay, r.type && `${r.type} ${r.relation} ${r.value} ${r.units || ''}`.trim()]
          .filter(Boolean).join(' — ') || null,
      });
      b.className = 'btn sm'; b.textContent = 'در کتابخانه ✓';
      health();
    } catch (e) { b.disabled = false; b.textContent = e.message; }
  };
  return b;
}

function actTable(rows, withMol) {
  const wrap = el('div', 'tw');
  const table = el('table');
  const head = ['معیار', 'مقدار', 'pChEMBL'];
  if (withMol) head.unshift('ترکیب'); else head.push('هدف');
  head.push('مرجع', '');
  const htr = el('tr');
  head.forEach((h) => htr.appendChild(el('th', null, h)));
  const thead = el('thead'); thead.appendChild(htr); table.appendChild(thead);

  const tb = el('tbody');
  rows.forEach((r) => {
    const tr = el('tr');
    if (withMol) {
      const td = el('td');
      if (r.mol) {
        const a = el('a', null, r.mol.name || r.molecule);
        a.href = r.mol.page; a.target = '_blank'; a.rel = 'noopener';
        td.appendChild(a);
        const im = document.createElement('img');
        im.src = r.mol.image; im.className = 'molMini'; im.loading = 'lazy'; im.alt = '';
        td.appendChild(im);
      } else td.textContent = r.molecule;
      tr.appendChild(td);
    }
    tr.appendChild(el('td', null, r.type || '—'));
    tr.appendChild(el('td', 'n', r.value == null ? '—'
      : `${r.relation === '=' ? '' : r.relation} ${fa(r.value)} ${r.units || ''}`.trim()));
    tr.appendChild(el('td', 'n', r.pchembl == null ? '—' : fa(r.pchembl.toFixed(2))));
    if (!withMol) tr.appendChild(el('td', null,
      (r.target || '—') + (r.organism ? ' · ' + r.organism : '')));

    const ref = el('td');
    if (r.doi) {
      const a = el('a', null, (r.journal || 'مرجع') + ' ' + (r.year ? fa(r.year) : ''));
      a.href = 'https://doi.org/' + r.doi; a.target = '_blank'; a.rel = 'noopener';
      ref.appendChild(a);
    } else ref.textContent = r.journal ? r.journal + ' ' + fa(r.year || '') : '—';
    tr.appendChild(ref);

    const act = el('td');
    const b = refButton(r);
    if (b) act.appendChild(b);
    tr.appendChild(act);
    tb.appendChild(tr);
  });
  table.appendChild(tb);
  wrap.appendChild(table);
  return wrap;
}

$('#clGo').onclick = async () => {
  const st = $('#clState'), out = $('#clOut');
  st.textContent = 'در حال خواندن از ChEMBL…';
  out.innerHTML = '';
  try {
    const cl = await import('/chembl.js?v=27');
    const mol = await cl.findMolecule($('#clQ').value);
    const { total, rows } = await cl.activitiesOf(mol.id);

    const card = el('div', 'card found');
    const head = el('div', 'tags');
    head.appendChild(el('span', 'tag id', mol.id));
    if (mol.maxPhase === 4) head.appendChild(el('span', 'tag ok', 'داروی تأییدشده'));
    else if (mol.maxPhase > 0) head.appendChild(el('span', 'tag nrf', 'فاز بالینی ' + fa(mol.maxPhase)));
    if (mol.ro5 != null) head.appendChild(el('span', mol.ro5 <= 1 ? 'tag ok' : 'tag no',
      mol.ro5 === 0 ? 'بدون نقض لیپینسکی' : fa(mol.ro5) + ' نقض لیپینسکی'));
    card.appendChild(head);
    card.appendChild(el('h3', null, mol.name || mol.id));

    const split = el('div', 'molRow');
    const im = document.createElement('img');
    im.className = 'mol'; im.src = mol.image; im.alt = '';
    split.appendChild(im);
    const dl = el('dl', 'kv grow');
    [['جرم مولکولی', mol.mw], ['logP', mol.logp], ['TPSA', mol.tpsa],
     ['دهندهٔ H', mol.hbd], ['گیرندهٔ H', mol.hba]]
      .forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v == null ? '—' : fa(v))); });
    split.appendChild(dl);
    card.appendChild(split);
    if (mol.smiles) card.appendChild(el('div', 'doi', mol.smiles));
    out.appendChild(card);

    if (rows.length) out.appendChild(actTable(rows, false));
    st.textContent = fa(total) + ' اندازه‌گیری ثبت شده' +
      (rows.length < total ? ` — ${fa(rows.length)} مورد قوی‌تر نشان داده شد` : '');
  } catch (e) { st.textContent = e.message; }
};
$('#clQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#clGo').click(); });

$('#clTGo').onclick = async () => {
  const st = $('#clState'), out = $('#clOut'), picks = $('#clTargets');
  st.textContent = 'در حال یافتن هدف…';
  out.innerHTML = ''; picks.innerHTML = '';
  try {
    const cl = await import('/chembl.js?v=27');
    const targets = await cl.findTargets($('#clT').value);
    if (!targets.length) { st.textContent = 'هدفی با این نام پیدا نشد'; return; }

    const load = async (t) => {
      st.textContent = 'خواندن داده‌های ' + t.name + '…';
      out.innerHTML = '';
      const { total, rows } = await cl.activitiesForTarget(t.id, { type: $('#clType').value });
      out.appendChild(actTable(rows, true));
      st.textContent = `${t.name} (${t.organism || '—'}) — ${fa(total)} اندازه‌گیریِ ${$('#clType').value}، قوی‌ترین‌ها اول`;
    };

    targets.forEach((t, i) => {
      const b = el('button', 'chip sm', t.name + (t.organism ? ' · ' + t.organism : ''));
      b.onclick = () => {
        picks.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', 'false'));
        b.setAttribute('aria-pressed', 'true');
        load(t).catch((e) => { st.textContent = e.message; });
      };
      if (i === 0) b.setAttribute('aria-pressed', 'true');
      picks.appendChild(b);
    });
    await load(targets[0]);
  } catch (e) { st.textContent = e.message; }
};
$('#clT').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#clTGo').click(); });

/* ───── کتابخانه */
let onlyNrf2 = false, onlyFiles = false, deepSearch = false;
$('#deepChip').onclick = (e) => {
  deepSearch = !deepSearch;
  e.target.setAttribute('aria-pressed', String(deepSearch));
  loadLibrary();
};
$('#nrfChip').onclick = (e) => {
  onlyNrf2 = !onlyNrf2;
  e.target.setAttribute('aria-pressed', String(onlyNrf2));
  loadLibrary();
};
$('#fileChip').onclick = (e) => {
  onlyFiles = !onlyFiles;
  e.target.setAttribute('aria-pressed', String(onlyFiles));
  loadLibrary();
};
['#qLib', '#aoSel'].forEach((s) => $(s).addEventListener('input', () => loadLibrary()));

let libTimer;
async function loadLibrary() {
  clearTimeout(libTimer);
  libTimer = setTimeout(async () => {
    const p = new URLSearchParams();
    if ($('#qLib').value.trim()) p.set('search', $('#qLib').value.trim());
    if ($('#aoSel').value) p.set('ao', $('#aoSel').value);
    if (onlyNrf2) p.set('nrf2', '1');
    if (onlyFiles) p.set('files', '1');
    if (deepSearch && $('#qLib').value.trim()) p.set('deep', '1');
    const [rows] = await Promise.all([
      api('/api/papers?' + p),
      api('/api/figure-index').then((m) => { FIGIDX = m; }).catch(() => {}),
    ]);
    $('#libCount').textContent = fa(rows.length) + ' مقاله';
    const w = $('#libList'); w.innerHTML = '';
    if (!rows.length) { w.appendChild(el('div', 'note', 'چیزی پیدا نشد.')); return; }
    rows.forEach((r) => w.appendChild(paperCard(r)));
  }, 180);
}

function paperCard(r) {
  const c = el('div', 'card');
  const head = el('div', 'tags');
  head.appendChild(el('span', 'tag id', '#' + fa(r.id)));
  if (r.tag) head.appendChild(el('span', 'tag', r.tag));
  if (r.antioxidant === 'yes') head.appendChild(el('span', 'tag ok', 'آنتی‌اکسیدان'));
  if (r.antioxidant === 'no') head.appendChild(el('span', 'tag no', 'بررسی نشده'));
  if (r.nrf2) head.appendChild(el('span', 'tag nrf', 'Nrf2'));
  if (r.source === 'seed-59') head.appendChild(el('span', 'tag', 'کتابخانهٔ پایه'));
  if (r.source === 'file') head.appendChild(el('span', 'tag id', 'از فایل'));
  if (r.source === 'scholar') head.appendChild(el('span', 'tag id', 'از جست‌وجو'));
  for (const f of r.flags || []) {
    const label = FLAG_FA[f];
    if (!label) continue;
    const grave = f === 'retraction' || f === 'withdrawal' || f === 'removal' || f === 'partial_retraction';
    head.appendChild(el('span', grave ? 'tag danger' : 'tag warn', label));
  }
  if (Number.isFinite(r.citations)) head.appendChild(el('span', 'tag', fa(r.citations) + ' استناد'));
  if (r.oa_url) head.appendChild(el('span', 'tag ok', 'متن کامل رایگان'));
  if (r.filename) head.appendChild(el('span', 'tag', r.filename + (r.pages ? ' · ' + fa(r.pages) + ' صفحه' : '')));
  c.appendChild(head);
  c.appendChild(el('h3', null, r.title));
  if (r.authors) c.appendChild(el('div', 'hint', r.authors.split(',').slice(0, 8).join('،')));
  const meta2 = [r.journal, r.year ? fa(r.year) : '', r.doi].filter(Boolean).join(' · ');
  if (meta2) c.appendChild(el('div', 'doi', meta2));
  if (r.flags?.includes('retraction')) {
    c.appendChild(el('div', 'alert',
      'این مقاله پس از انتشار بازپس‌گرفته شده است. به آن استناد نکنید مگر اینکه موضوعِ بحثتان خودِ همین بازپس‌گیری باشد.'));
  }
  if (r.snippet) {
    const d = el('div', 'snippet');
    d.appendChild(el('span', 'hint', 'در متن مقاله: '));
    d.appendChild(document.createTextNode('…' + r.snippet.replace(/\s+/g, ' ').trim() + '…'));
    c.appendChild(d);
  }
  if (r.abstract) {
    const d = el('details');
    d.appendChild(el('summary', null, 'چکیده'));
    d.appendChild(el('div', 'body', r.abstract));
    c.appendChild(d);
  }
  if (r.best_compound) {
    const d = el('details');
    d.appendChild(el('summary', null, 'بهترین ترکیب'));
    d.appendChild(el('div', 'body', r.best_compound));
    c.appendChild(d);
  }
  if (r.summary) c.appendChild(el('div', 'body', r.summary));
  const f = Object.entries(r.fields || {}).filter(([, v]) => v);
  if (f.length) {
    const dl = el('dl', 'kv');
    f.forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, String(v))); });
    c.appendChild(dl);
  }
  const figIdx = FIGIDX[r.id] || [];
  if (figIdx.length) {
    const grid = el('div', 'figGrid saved');
    for (const i of figIdx.slice(0, 24)) {
      const a = el('a', 'figCell on');
      a.href = '/api/papers/' + r.id + '/figures/' + i;
      a.target = '_blank'; a.rel = 'noopener';
      const im = document.createElement('img');
      im.src = a.href; im.loading = 'lazy'; im.alt = 'ساختار';
      im.onerror = () => a.remove();
      a.appendChild(im);
      grid.appendChild(a);
    }
    c.appendChild(grid);
  }

  const row = el('div', 'row');
  if (r.filename || r.source === 'file') {
    const sm = el('button', 'btn ghost sm', r.summary ? 'خلاصهٔ تازه بساز' : 'خلاصه بساز');
    sm.onclick = async () => {
      sm.disabled = true; sm.textContent = 'در حال خواندن متن…';
      try {
        const t = await api('/api/papers/' + r.id + '/text');
        if (!t.raw_text) throw new Error('متن این مقاله ذخیره نشده');
        const s = bestSummary(t.raw_text, r.title);
        if (!s.text) throw new Error('متن برای خلاصه کردن کافی نیست');
        await api('/api/papers/' + r.id, {
          method: 'PATCH', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ summary: s.text }),
        });
        loadLibrary();
      } catch (e) { sm.disabled = false; sm.textContent = e.message; }
    };
    row.appendChild(sm);
  }
  if (r.oa_url) {
    const a = el('a', 'btn ghost sm', 'متن کامل');
    a.href = r.oa_url; a.target = '_blank'; a.rel = 'noopener';
    row.appendChild(a);
  }
  if (r.doi) {
    const a = el('a', 'btn ghost sm', 'صفحهٔ ناشر');
    a.href = 'https://doi.org/' + r.doi; a.target = '_blank'; a.rel = 'noopener';
    row.appendChild(a);
    const en = el('button', 'btn ghost sm', r.abstract ? 'به‌روزرسانی از پایگاه‌ها' : 'تکمیل از پایگاه‌ها');
    en.onclick = async () => {
      en.disabled = true; en.textContent = 'در حال خواندن…';
      try { await post('/api/papers/' + r.id + '/enrich', {}); loadLibrary(); }
      catch (e) { en.disabled = false; en.textContent = e.message; }
    };
    row.appendChild(en);
  }
  const trb = el('button', 'btn ghost sm', 'ترجمه');
  trb.onclick = () => openTranslator(r);
  row.appendChild(trb);
  const del = el('button', 'btn danger sm', 'حذف');
  let armed = false;
  del.onclick = async () => {
    if (!armed) { armed = true; del.textContent = 'مطمئنید؟ دوباره بزنید'; setTimeout(() => { armed = false; del.textContent = 'حذف'; }, 4000); return; }
    await fetch('/api/papers/' + r.id, { method: 'DELETE' });
    loadLibrary(); health();
  };
  row.appendChild(del);
  c.appendChild(row);
  return c;
}

/* ───── ترکیبات */
let cDrug = false, cCat = false;
$('#cDrug').onclick = (e) => { cDrug = !cDrug; e.target.setAttribute('aria-pressed', String(cDrug)); loadChem(); };
$('#cCat').onclick = (e) => { cCat = !cCat; e.target.setAttribute('aria-pressed', String(cCat)); loadChem(); };
$('#cSort').onchange = () => loadChem();

async function loadChem() {
  const p = new URLSearchParams({ sort: $('#cSort').value });
  if (cDrug) p.set('drug', '1');
  if (cCat) p.set('cat', '1');
  const rows = await api('/api/compounds?' + p);
  const tb = $('#cTable tbody'); tb.innerHTML = '';
  rows.slice(0, 120).forEach((r) => {
    const tr = el('tr');
    [[r.id, 'n'], [r.ring_a_fa], [r.ring_b_fa], [Number(r.score_direct).toFixed(1), 'n'],
     [Number(r.score_nrf2).toFixed(1), 'n'], [Number(r.logp).toFixed(2), 'n'], [fa(r.n_oh), 'n']]
      .forEach(([v, c]) => tr.appendChild(el('td', c || null, String(v))));
    tb.appendChild(tr);
  });

  const qm = await api('/api/qm');
  const qb = $('#qTable tbody'); qb.innerHTML = '';
  qm.forEach((m) => {
    const tr = el('tr');
    [[m.name, 'n'], [m.label_fa], [m.bde_min == null ? '—' : Number(m.bde_min).toFixed(1), 'n'],
     [m.ip_ev == null ? '—' : Number(m.ip_ev).toFixed(2), 'n'], [fa(m.n_oh), 'n']]
      .forEach(([v, c]) => tr.appendChild(el('td', c || null, String(v))));
    qb.appendChild(tr);
  });
  if (qm.length) $('#qLevel').textContent = 'سطح محاسبه: ' + qm[0].level;
}

/* ───── راه‌اندازی */
(async () => {
  health();
  wireTermPreview('#sAnd', '#sAndNote');
  wireTermPreview('#ifAnd', '#ifAndNote');
  try { await loadTemplates(); } catch (e) { console.error(e); }
  route();
  // بررسی بی‌صدای دیده‌بانی‌ها، تا نشانِ «تازه» کنار «کشف مقاله» بنشیند
  setTimeout(() => checkWatches(true).catch(() => {}), 1500);
})();
