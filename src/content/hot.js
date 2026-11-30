// „Горещи цени“ на началната страница.
// Всяка нощ търси при операторите за няколко дати през лятото (средата на юни, юли, август, септември; 7 нощувки,
// 2 възрастни) в най-големите курорти и пази най-изгодните 4–5* хотели със снимки на нашия сайт.
// На сайта цената е „от … €, проверена на …“ – при клик се търси наново, така че клиентът вижда цената на живо.
// data/hot.json: { at, ms, dates: [{ date, nights, adults }], items: [...], errors: { 'SIDE 2027-06-12': '…' } }
// Датите и хотелите може да се изберат в админа (settings.hotDates): за дата с избрани хотели се търсят точно те
// и се показват в този ред; дата без хотели – най-евтините автоматично; без дати в админа – автоматичните дати.
// Търсенията са едно след друго (лимитът на Summer Tour е общ с TC Prices).
const fs = require('fs');
const path = require('path');
const { hotelPath } = require('../site/seo');
const { parseStars } = require('../catalog/normalize');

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
  constructor({ file, engine, catalog, content = null, settings = null, searchable = () => true, log = console }) {
    Object.assign(this, { file, engine, catalog, content, settings, searchable, log });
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

  // Избран от админа хотел: показва се и без снимка, и по запитване (служителят го е избрал)
  chosen(result, params) {
    const h = result.hotels[0];
    if (!h || !h.options.length) return null;
    const ch = this.catalog.get(h.hotelId);
    if (!ch || !this.searchable(ch)) return null;
    const best = h.options.find((o) => o.available) || h.options[0];
    const s = this.content ? this.content.summary(h.hotelId) : null;
    return {
      hotelId: h.hotelId, url: hotelPath(ch), name: h.name, area: h.area, stars: h.stars, image: s ? s.big : null, thumb: s ? s.thumb : null, rating: (s && s.rating) || null, reviews: (s && s.reviews) || 0,
      date: params.date, nights: params.nights, adults: params.adults,
      price: best.price, currency: best.currency, eb: best.eb || 0, room: best.room, boardLabel: best.boardLabel, available: best.available,
    };
  }

  // Какво се търси: датите от админа (само бъдещите), иначе автоматичните
  plan() {
    const today = sofiaToday();
    const own = ((this.settings && this.settings.hotDates) || []).filter((d) => d.date > today);
    if (own.length) return own.map((d) => ({ date: d.date, nights: d.nights, adults: d.adults, label: d.label || '', hotels: d.hotels || [] }));
    return seasonDates().map((date) => ({ date, nights: NIGHTS, adults: ADULTS, label: '', hotels: [] }));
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

  /** Търси наново (нощем или от админа). false – вече върви. dates – само за тестове (автоматичен режим) */
  async run({ dates, plan = dates ? dates.map((date) => ({ date, nights: NIGHTS, adults: ADULTS, label: '', hotels: [] })) : this.plan(), areas = this.areas() } = {}) {
    if (this.running) return false;
    this.running = true;
    const t0 = Date.now();
    const items = [];
    const errors = {};
    try {
      let done = 0;
      const total = plan.reduce((n, d) => n + (d.hotels.length || areas.length), 0);
      for (const d of plan) {
        const { date } = d;
        const params = { date, nights: d.nights, adults: d.adults, childAges: [] };
        const key = `${date}|${d.nights}|${d.adults}`;
        if (d.hotels.length) {
          // избраните от админа – в техния ред
          for (const id of d.hotels) {
            this.progress = { done: done++, total, now: `${id} ${date}` };
            const ch = this.catalog.get(id);
            if (!ch || !this.searchable(ch)) continue;
            try {
              const r = await this.engine.searchHotel(id, params, { force: true });
              const x = this.chosen(r, params);
              if (x) items.push({ ...x, key });
            } catch (e) {
              errors[`${id} ${date}`] = e.message;
              this.log.warn(`[горещи] ${id} ${date}: ${e.message}`);
            }
          }
          continue;
        }
        const all = [];
        for (const area of areas) {
          this.progress = { done: done++, total, now: `${area} ${date}` };
          try {
            const r = await this.engine.searchArea(area, params, { force: true });
            for (const [op, e] of Object.entries(r.errors || {})) this.log.warn(`[горещи] ${area} ${date} ${op}: ${e}`);
            all.push(...this.candidates(r, params));
          } catch (e) {
            errors[`${area} ${date}`] = e.message;
            this.log.warn(`[горещи] ${area} ${date}: ${e.message}`);
          }
        }
        items.push(...this.pick(all).map((x) => ({ ...x, key, available: true })));
      }
      this.data = { at: new Date().toISOString(), ms: Date.now() - t0, dates: plan.map((d) => ({ key: `${d.date}|${d.nights}|${d.adults}`, date: d.date, nights: d.nights, adults: d.adults, label: d.label, chosen: d.hotels.length > 0 })), items, errors };
      this.save();
      this.log.info(`[горещи] ${items.length} хотела за ${plan.length} дати за ${Math.round((Date.now() - t0) / 1000)} сек`);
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
    // по-старите записи са без key – по датата (7 нощувки, 2 възрастни)
    const keyOf = (x) => x.key || `${x.date}|${x.nights || NIGHTS}|${x.adults || ADULTS}`;
    const dates = this.data.dates.filter((d) => d.date > today).map((d) => ({ ...d, key: keyOf(d), label: d.label || '' }));
    const ok = new Set(dates.map((d) => d.key));
    // звездите и името – от каталога сега (може да са поправени в админа след търсенето)
    const items = this.data.items
      .filter((x) => ok.has(keyOf(x)) && this.catalog.get(x.hotelId) && this.searchable(this.catalog.get(x.hotelId)))
      .map((x) => {
        const ch = this.catalog.get(x.hotelId);
        return { ...x, key: keyOf(x), available: x.available !== false, name: ch.name, stars: ch.stars || parseStars(ch.cat).stars || null };
      });
    return { at: this.data.at, dates: dates.filter((d) => items.some((x) => x.key === d.key)), items };
  }

  status() {
    const own = this.settings ? this.settings.hotDates : [];
    return { at: this.data.at, ms: this.data.ms, items: this.data.items.length, dates: this.data.dates.map((d) => d.date), errors: this.data.errors, running: this.running, progress: this.progress, areas: this.areas(), auto: !own.some((d) => d.date > sofiaToday()), autoDates: seasonDates() };
  }
}

module.exports = { HotDeals, seasonDates };
