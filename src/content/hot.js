// „Горещи цени“ на началната страница.
// Всяка нощ търси при операторите за няколко дати през лятото (средата на юни, юли, август, септември; 7 нощувки,
// 2 възрастни) в най-големите курорти и пази най-изгодните 4–5* хотели със снимки на нашия сайт.
// На сайта цената е „от … €, проверена на …“ – при клик се търси наново, така че клиентът вижда цената на живо.
// data/hot.json: { at, ms, dates: [{ date, nights, adults }], items: [...], errors: { 'SIDE 2027-06-12': '…' } }
// Търсенията са едно след друго (лимитът на Summer Tour е общ с TC Prices).
const fs = require('fs');
const path = require('path');
const { hotelPath } = require('../site/seo');

const MONTHS = [6, 7, 8, 9];
const NIGHTS = 7;
const ADULTS = 2;
const AREAS = 6; // толкова най-големи курорта
const PER_DATE = 12; // хотела за дата
const PER_AREA = 3; // от един курорт за дата

const sofiaToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Датите за сезона: първата събота от 14-о число нататък във всеки летен месец, поне 14 дни напред */
function seasonDates(today = sofiaToday(), count = MONTHS.length) {
  const out = [];
  const y0 = Number(today.slice(0, 4));
  for (let y = y0; y <= y0 + 1 && out.length < count; y++) {
    for (const m of MONTHS) {
      const d = new Date(Date.UTC(y, m - 1, 14));
      while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
      const iso = d.toISOString().slice(0, 10);
      if (iso >= addDays(today, 14) && out.length < count) out.push(iso);
    }
  }
  return out;
}

class HotDeals {
  /**
   * @param searchable (h) => дали хотелът може да се търси (курортът не е скрит, има активен оператор)
   */
  constructor({ file, engine, catalog, content = null, searchable = () => true, log = console }) {
    Object.assign(this, { file, engine, catalog, content, searchable, log });
    this.running = false;
    this.progress = null;
    this.data = { at: null, ms: 0, dates: [], items: [], errors: {} };
    if (file && fs.existsSync(file)) this.data = { ...this.data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
    fs.renameSync(this.file + '.tmp', this.file);
  }

  // Най-големите курорти, които могат да се търсят
  areas(n = AREAS) {
    const count = new Map();
    for (const h of this.catalog.data.hotels) if (h.area && this.searchable(h)) count.set(h.area, (count.get(h.area) || 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).slice(0, n).map(([a]) => a);
  }

  // От резултатите за курорт и дата: 4–5* хотели с потвърдени места и снимка на сайта
  candidates(result, params) {
    const out = [];
    for (const h of result.hotels) {
      if (!h.stars || h.stars < 4) continue;
      const best = h.options.find((o) => o.available);
      if (!best) continue;
      const s = this.content ? this.content.summary(h.hotelId) : null;
      if (!s || !s.big) continue;
      const ch = this.catalog.get(h.hotelId);
      if (!ch || !this.searchable(ch)) continue;
      out.push({
        hotelId: h.hotelId, url: hotelPath(ch), name: h.name, area: h.area, stars: h.stars, image: s.big, thumb: s.thumb, rating: s.rating || null, reviews: s.reviews || 0,
        date: params.date, nights: params.nights, adults: params.adults,
        price: best.price, currency: best.currency, eb: best.eb || 0, room: best.room, boardLabel: best.boardLabel,
      });
    }
    return out;
  }

  // Най-евтините, най-много PER_AREA от курорт; при равна цена – по-голямото ранно записване и повече звезди
  pick(list) {
    const sorted = [...list].sort((a, b) => a.price - b.price || b.eb - a.eb || b.stars - a.stars);
    const per = new Map();
    const out = [];
    for (const x of sorted) {
      if ((per.get(x.area) || 0) >= PER_AREA) continue;
      per.set(x.area, (per.get(x.area) || 0) + 1);
      out.push(x);
      if (out.length >= PER_DATE) break;
    }
    return out;
  }

  /** Търси наново (нощем или от админа). false – вече върви */
  async run({ dates = seasonDates(), areas = this.areas() } = {}) {
    if (this.running) return false;
    this.running = true;
    const t0 = Date.now();
    const items = [];
    const errors = {};
    try {
      let done = 0;
      for (const date of dates) {
        const params = { date, nights: NIGHTS, adults: ADULTS, childAges: [] };
        const all = [];
        for (const area of areas) {
          this.progress = { done: done++, total: dates.length * areas.length, now: `${area} ${date}` };
          try {
            const r = await this.engine.searchArea(area, params, { force: true });
            for (const [op, e] of Object.entries(r.errors || {})) this.log.warn(`[горещи] ${area} ${date} ${op}: ${e}`);
            all.push(...this.candidates(r, params));
          } catch (e) {
            errors[`${area} ${date}`] = e.message;
            this.log.warn(`[горещи] ${area} ${date}: ${e.message}`);
          }
        }
        items.push(...this.pick(all));
      }
      this.data = { at: new Date().toISOString(), ms: Date.now() - t0, dates: dates.map((date) => ({ date, nights: NIGHTS, adults: ADULTS })), items, errors };
      this.save();
      this.log.info(`[горещи] ${items.length} хотела за ${dates.length} дати в ${areas.join(', ')} за ${Math.round((Date.now() - t0) / 1000)} сек`);
      return true;
    } finally {
      this.running = false;
      this.progress = null;
    }
  }

  // Колко стар е последният резултат (за пускане при старт на сървъра)
  ageHours() {
    return this.data.at ? (Date.now() - Date.parse(this.data.at)) / 3600000 : Infinity;
  }

  /** За сайта: само бъдещи дати и хотели, които още могат да се търсят */
  view() {
    const today = sofiaToday();
    const dates = this.data.dates.filter((d) => d.date > today);
    const ok = new Set(dates.map((d) => d.date));
    const items = this.data.items.filter((x) => ok.has(x.date) && this.catalog.get(x.hotelId) && this.searchable(this.catalog.get(x.hotelId)));
    return { at: this.data.at, dates: dates.filter((d) => items.some((x) => x.date === d.date)), items };
  }

  status() {
    return { at: this.data.at, ms: this.data.ms, items: this.data.items.length, dates: this.data.dates.map((d) => d.date), errors: this.data.errors, running: this.running, progress: this.progress, areas: this.areas() };
  }
}

module.exports = { HotDeals, seasonDates };
