// Снимки на хотелите от папките на хотелите в Google Drive (материали за туроператори и агенции):
// за хотели без снимки (или с 1–2) на нашия сайт. Тегли ги scripts/import-photos.js, пазят се на нашия сървър
// (data/media/<sha1>.jpg, както качените от админа) и сайтът ги дава от /media/ – откъде са, не се вижда.
//
// data/hotel-photos.json: { updatedAt, hotels: { H123: { folders, at, total, photos: [{ big, thumb, w, h }] } } }
// data/seed/photo-folders.json: { H123: "ALANYA/AQUA PLAZA HOTEL" | [ … ] } – курорт/папка в Drive (без кода на туроператора)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { translit } = require('../catalog/normalize');
const { folderName } = require('./drive');
const { probe } = require('../media');

const MAX_PHOTOS = 16; // на хотел
const MAX_CANDIDATES = 48; // колко мънички се гледат, за да се изберат 16
const BIG = 1600; // px – за галерията и първия екран на хотела
const THUMB = 640; // px – за картите в резултатите
const MIN_WIDTH = 900; // по-малките не си струват
const SAME = 10; // от 64 бита: по-близки „отпечатъци“ – почти същият кадър

// папки, в които няма снимки на хотела (документи, лога, стари снимки…)
const SKIP_DIR = /DOC|DOKUMAN|BELGE|KONSEPT|CONCEPT|FACT|SERTIF|CERTIF|LOGO|VIDEO|MENU|OLD\b|ESKI|FIYAT|PRICE|CONTRACT|SOZLESME|SUNUM|PRESENT|BROSUR|BROCHURE|KATALOG|CATALOG|HARITA|MAP\b|PLAN\b|VEKTOR|VECTOR|BANNER|SOSYAL|SOCIAL|INSTAGRAM|REKLAM/;
const SKIP_FILE = /LOGO|MENU|MAP\b|HARITA|PLAN\b|KROKI|VAZIYET|SERTIF|CERTIF|BELGE|AWARD|ODUL|QR|ICON|BANNER|FLYER|BROSUR|VEKTOR|VECTOR|TEXT|YAZI|POSTER|AFIS/;
const IMG = /\.(JPE?G|PNG|WEBP)$/;
// категории по името на папката/файла – за първата снимка и за разнообразие
const CATS = [
  ['outside', /GENEL|GENERAL|DIS MEKAN|DIS RESIM|DIS ALAN|EXTERIOR|OUTDOOR|OUTSIDE|AERIAL|DRONE|HAVADAN|FACADE|CEPHE|BAHCE|GARDEN|OVERVIEW|PANORAMA|BIRD/],
  ['pool', /HAVUZ|POOL|AQUA|AKUA|SLIDE|KAYDIRAK/],
  ['beach', /PLAJ|SAHIL|BEACH|ISKELE|PIER|DENIZ|\bSEA\b|COAST/],
  ['room', /\bODA|ROOM|SUIT|VILLA|AILE|DELUXE|STANDART|STANDARD|BED|BATH|BANYO|APART|BUNGALOV|BUNGALOW/],
  ['food', /RESTORAN|RESTAURANT|F ?& ?B|\bFB\b|\bBAR\b|YEMEK|FOOD|A ?LA ?CARTE|CAFE|KAHVALTI|BUFFET|BUFE|SNACK|PASTANE/],
  ['spa', /\bSPA\b|HAMAM|SAUNA|FITNESS|GYM|WELLNESS|MASAJ|MASSAGE/],
  ['kids', /KIDS|COCUK|MINI ?CLUB|MINI ?KULUP|CHILD|PLAYGROUND|OYUN/],
];
const COVER_CATS = new Set(['outside', 'pool', 'beach']);
const ORDER = ['outside', 'pool', 'beach', 'room', 'food', 'spa', 'kids', 'other'];

const category = (rel) => {
  const s = translit(rel);
  for (const [k, re] of CATS) if (re.test(s)) return k;
  return 'other';
};

// Всички снимки в папката на хотела: [{ id, rel, cat }] (rel – пътят под папката на хотела)
async function imagesIn(drive, folderId, depth = 3, rel = '') {
  const out = [];
  for (const x of await drive.list(folderId)) {
    const n = translit(x.name);
    const p = rel ? `${rel}/${x.name}` : x.name;
    if (x.kind === 'folder') {
      if (depth > 0 && !SKIP_DIR.test(n)) out.push(...(await imagesIn(drive, x.id, depth - 1, p)));
    } else if (IMG.test(n) && !SKIP_FILE.test(n)) out.push({ id: x.id, rel: p, cat: category(p) });
  }
  return out;
}

// n равномерно разпределени от списъка (не първите n – често са 5 снимки на една и съща стая)
function spread(list, n) {
  if (list.length <= n) return list.slice();
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[Math.floor((i * list.length) / n)]);
  return out;
}

// кандидатите: от всяка категория според дела ѝ, общо до max
function candidates(all, max = MAX_CANDIDATES) {
  const by = new Map();
  for (const x of all) (by.get(x.cat) || by.set(x.cat, []).get(x.cat)).push(x);
  // от всяка категория според дела ѝ (поне 2), после поред по една от всяка – редките (басейн, плаж) не отпадат
  const lists = [...by.values()].map((list) => spread(list, Math.max(2, Math.round((list.length / all.length) * max))));
  const out = [];
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length && out.length < max) out.push(l[i]);
  return out;
}

// 16×16 RGB (768 байта) -> показатели на снимката
function measure(rgb, w, h) {
  let blue = 0;
  let sky = 0; // синьо в горната четвърт – небе (външен кадър)
  let green = 0; // зеленина – градина, палми
  let lum = 0;
  let sat = 0;
  const gray = [];
  for (let i = 0; i < 256; i++) {
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (b >= r + 20 && (b + g) / 2 > 95) blue++; // небе, море, басейн
    // небе в горната четвърт: по-синьо, отколкото зелено, и не наситено тюркоазено (неон на тавана в лобито)
    if (i < 64 && b >= g + 8 && b >= r + 30 && b > 140 && r > 55) sky++;
    if (g >= r + 12 && g >= b - 5 && g > 60) green++;
    lum += 0.299 * r + 0.587 * g + 0.114 * b;
    sat += mx - mn;
    gray.push(0.299 * r + 0.587 * g + 0.114 * b);
  }
  // 8×8 „отпечатък“: всяко квадратче 2×2 над/под средното
  const cells = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) cells.push((gray[y * 32 + x * 2] + gray[y * 32 + x * 2 + 1] + gray[y * 32 + 16 + x * 2] + gray[y * 32 + 17 + x * 2]) / 4);
  const avg = cells.reduce((a, b) => a + b, 0) / 64;
  return { blue: blue / 256, sky: sky / 64, green: green / 256, bright: lum / 256 / 255, sat: sat / 256 / 255, hash: cells.map((c) => (c > avg ? 1 : 0)), landscape: w >= h * 1.15 };
}

const distance = (a, b) => {
  let d = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i]) d++;
  return d;
};
const quality = (x) => (x.landscape ? 1 : 0.6) * (x.bright > 0.22 && x.bright < 0.85 ? 1 : 0.6) * (x.sat > 0.1 ? 1 : 0.8);
// първата снимка: външен кадър – небе горе, вода и зеленина; хоризонтална
// (кадър, който е почти целият син, е по-скоро стая, осветена в синьо, или само небе/море)
const coverScore = (x) => (COVER_CATS.has(x.cat) ? 2 : 0) + (x.sky || 0) * 2 + x.blue * 1.5 + (x.green || 0) * 3 - Math.max(0, x.blue - 0.7) * 4 + (x.landscape ? 1 : -4) + quality(x);

/**
 * Кои снимки и в какъв ред: първата – външна, басейн или море (по папката и по синьото в кадъра), после
 * по ред от всяка категория, всеки път най-различната от вече избраните; почти еднаквите кадри отпадат.
 * @param list [{ id, cat, blue, bright, sat, hash, landscape }]
 */
function choose(list, max = MAX_PHOTOS) {
  const uniq = [];
  for (const x of list) if (!uniq.some((u) => distance(u.hash, x.hash) <= SAME)) uniq.push(x);
  if (!uniq.length) return [];
  const cover = uniq.slice().sort((a, b) => coverScore(b) - coverScore(a))[0];
  const picked = [cover];
  const rest = new Map(ORDER.map((k) => [k, uniq.filter((x) => x !== cover && x.cat === k)]));
  while (picked.length < max && [...rest.values()].some((l) => l.length)) {
    for (const k of ORDER) {
      const l = rest.get(k);
      if (!l.length || picked.length >= max) continue;
      // най-различната от избраните (и по-хубава)
      let best = 0;
      let bestScore = -1;
      l.forEach((x, i) => {
        const s = Math.min(...picked.map((p) => distance(p.hash, x.hash))) * quality(x);
        if (s > bestScore) [best, bestScore] = [i, s];
      });
      picked.push(l.splice(best, 1)[0]);
    }
  }
  return picked;
}

// ImageMagick (convert/identify) – на сървъра: apt-get install -y imagemagick
const magick = {
  ok() {
    const r = spawnSync('convert', ['-version'], { encoding: 'utf8' });
    return r.status === 0;
  },
  // [buffer] -> [{ w, h, rgb }] (rgb – 16×16, 768 байта); null за файл, който не е снимка
  analyze(bufs) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-photos-'));
    try {
      const files = bufs.map((b, i) => {
        const f = path.join(dir, `${i}.img`);
        fs.writeFileSync(f, b);
        return f;
      });
      return files.map((f) => {
        const info = spawnSync('identify', ['-format', '%w %h', `${f}[0]`], { encoding: 'utf8' });
        const [w, h] = String(info.stdout || '').trim().split(/\s+/).map(Number);
        if (info.status !== 0 || !w || !h) return null;
        const r = spawnSync('convert', [`${f}[0]`, '-auto-orient', '-resize', '16x16!', '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 20 });
        return r.status === 0 && r.stdout.length === 768 ? { w, h, rgb: r.stdout } : null;
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
  // JPEG до max px по по-дългата страна, без метаданни (EXIF, авторски коментари на туроператора и т.н.)
  jpeg(buf, max, q) {
    const r = spawnSync('convert', ['-', '-auto-orient', '-resize', `${max}x${max}>`, '-strip', '-interlace', 'Plane', '-sampling-factor', '4:2:0', '-quality', String(q), 'jpg:-'], { input: buf, maxBuffer: 64 << 20 });
    return r.status === 0 && r.stdout.length ? r.stdout : null;
  },
};

class HotelPhotos {
  constructor(file) {
    this.file = file;
    this.data = { updatedAt: null, hotels: {} };
    if (file && fs.existsSync(file)) {
      try {
        this.data = { ...this.data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
      } catch {
        /* развален файл – започваме наново */
      }
    }
  }

  get(id) {
    return this.data.hotels[id] || null;
  }

  set(id, rec) {
    this.data.hotels[id] = rec;
  }

  save() {
    this.data.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }
}

// "ALANYA/AQUA PLAZA HOTEL" -> [id на папката] във всички корени (курортът и името – без значение малки/главни букви)
async function resolveFolders(drive, roots, wanted, cache = new Map()) {
  const list = async (id) => {
    if (!cache.has(id)) cache.set(id, drive.list(id));
    return cache.get(id);
  };
  const out = [];
  for (const w of [].concat(wanted)) {
    const [region, ...rest] = String(w).split('/');
    const name = rest.join('/').trim().toUpperCase();
    for (const root of roots) {
      const r = (await list(root)).find((x) => x.kind === 'folder' && x.name.trim().toUpperCase() === region.trim().toUpperCase());
      if (!r) continue;
      for (const x of await list(r.id)) if (x.kind === 'folder' && folderName(x.name).toUpperCase() === name) out.push({ id: x.id, path: w });
    }
  }
  return out;
}

/**
 * Снимките на един хотел: намира папките, избира до 16 снимки, смалява ги и ги записва в media.
 * @returns { folders, at, total, photos: [{ big, thumb, w, h }] }
 */
async function importHotel({ drive, roots, wanted, media, tools = magick, cache, log = () => {} }) {
  const folders = await resolveFolders(drive, roots, wanted, cache);
  const all = [];
  for (const f of folders) all.push(...(await imagesIn(drive, f.id)));
  const rec = { folders: folders.map((f) => f.path), at: new Date().toISOString(), total: all.length, photos: [] };
  if (!all.length) return rec;
  const cands = candidates(all);
  const tiny = [];
  for (const c of cands) tiny.push(await drive.image(c.id, 64).catch(() => null));
  const info = tools.analyze(tiny.map((b) => b || Buffer.alloc(0)));
  const measured = cands.map((c, i) => (info[i] ? { ...c, ...measure(info[i].rgb, info[i].w, info[i].h) } : null)).filter(Boolean);
  for (const x of choose(measured, MAX_PHOTOS + 4)) {
    if (rec.photos.length >= MAX_PHOTOS) break;
    const buf = await drive.image(x.id, BIG).catch(() => null);
    const p = buf && probe(buf);
    if (!p || p.width < MIN_WIDTH) continue;
    const big = tools.jpeg(buf, BIG, 80);
    const thumb = big && tools.jpeg(big, THUMB, 76);
    if (!big || !thumb) continue;
    const b = media.save(big, { minWidth: MIN_WIDTH });
    const t = media.save(thumb, { minWidth: 1 });
    rec.photos.push({ big: b.url, thumb: t.url, w: b.width, h: b.height });
  }
  log(`  ${[].concat(wanted).join(' + ')}: ${all.length} снимки в папката -> ${rec.photos.length}`);
  return rec;
}

module.exports = { HotelPhotos, importHotel, imagesIn, resolveFolders, candidates, choose, measure, category, spread, magick, MAX_PHOTOS };
