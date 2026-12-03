// Настройки, които се сменят от админа без рестарт: data/settings.json
//   hiddenAreas – курорти, които не се показват на сайта и не се търсят при операторите
//                 (по подразбиране Истанбул – ще се пусне по-късно)
//   markupPct   – надценка върху нетната цена на оператора, % (по подразбиране 13)
//   promoCodes  – промо кодове: [{ code, type: 'pct'|'eur', value, until, active, note, createdAt, by }]
//   popularHotels – „Популярни хотели“ на заглавната страница, в този ред: [{ hotelId, by, addedAt }]
//   promotions  – промоции на началната страница: [{ id, hotelId, title, badge, text, code, until, image, active, createdAt, by }]
//   contacts    – контактите в долната част на сайта: { phone, viber, whatsapp, email, address, hours, license }
//                 и фирмените данни: { company, eik, seat, emergency, bank } –
//                 в долната част на сайта. Докато не са записани от админа – LEGAL_DEFAULTS (от tours-club.com)
//   offices     – офисите в долната част на сайта и на „Контакти“: [{ name, city, address, phones, email, hours, geo }]; без запис – OFFICE_DEFAULTS
//   banner      – лентата под търсачката: { text, code, active }
//   areaImages  – снимка на курорт на началната страница: { SIDE: 'https://www.tours-club.com/…' }
//   areaVideos  – видео горе на страницата на курорта (само на компютър): { KEMER: 'media/….mp4' }
//   areaVideoCredits – източник на видеото, на сайта „Видео: …“: { KEMER: 'GoTürkiye' }
//   hotEnabled  – „Горещи цени“ на началната страница (по подразбиране да)
//   coverHotel  – хотелът със снимката на първия екран (H-номер; по подразбиране Letoonia Club & Hotel, Фетие)
//   hotDates    – датите за „Горещи цени“ от админа: [{ id, date, nights, adults, label, hotels: [H…] }]; празно – автоматично
const fs = require('fs');
const path = require('path');
const { promoValid, normCode } = require('./promo');
const { isMediaUrl, isVideoUrl } = require('./media');

const DEFAULTS = { hiddenAreas: ['ISTANBUL'], markupPct: 13, promoCodes: [], popularHotels: [], promotions: [], contacts: {}, banner: { text: '', code: '', active: false }, areaImages: {}, hotEnabled: true, hotDates: [], coverHotel: 'H545' };
const MAX_POPULAR = 12;
const CONTACT_FIELDS = ['phone', 'viber', 'whatsapp', 'email', 'address', 'hours', 'emergency', 'license', 'company', 'eik', 'seat', 'bank'];
const LONG_FIELDS = { address: 200, seat: 200, bank: 200 };
const PHONE_RE = /^\+?[\d\s()/-]{6,20}$/;

// Фирмените данни и офисите от tours-club.com (Контакти, За нас; проверено 30.11.2026).
// Общите условия и политиката за поверителност са страници на този сайт (src/site/legal.js).
// Важат, докато не се запишат от админа (Начална страница → Контакти и фирмени данни / Офиси).
const LEGAL_DEFAULTS = {
  company: 'Турс Клуб Елада ООД',
  eik: '130866294',
  seat: 'Мездра, ул. „Св. св. Кирил и Методий“ 52В',
  license: 'РК-01-6600',
  emergency: '+359 885 00 89 89',
  bank: 'Първа инвестиционна банка АД · IBAN BG16FINV91501004042182 · BIC FINVBGSF',
};
const OFFICE_DEFAULTS = [
  { name: 'Централен офис – София', city: 'София', address: 'ул. „Странджа“ № 97 (ъгъла с бул. „Сливница“ № 187), 1233 София', phones: '02 931 30 72, 0888 35 30 55', email: 'office@tours-club.com', hours: 'Пн–Пт 9:00–18:00, Сб 10:00–14:00', geo: '42.70603, 23.31408' },
  { name: 'Офис Пловдив', city: 'Пловдив', address: 'ул. „Капитан Райчо“ № 56, ТЦ „Гранд“, ет. 1, офис 63 и ет. 3, офис 50', phones: '032 660 274, 032 331 044, 0886 06 87 78, 0886 66 88 88', email: 'plovdiv@tours-club.com', hours: 'Пн–Пт 10:00–18:00, Сб 10:00–14:00', geo: '42.14182, 24.75592' },
  { name: 'Офис Варна', city: 'Варна', address: 'бул. „Христо Ботев“ № 8', phones: '052 801 785, 0885 35 30 35', email: 'varna@tours-club.com', hours: 'Пн–Пт 9:00–18:00', geo: '43.20441, 27.90455' },
  { name: 'Офис Враца', city: 'Враца', address: 'ул. „Никола Войводов“ № 1, 3000 Враца', phones: '0885 06 55 42', email: 'vratsa@tours-club.com', hours: 'Пн–Пт 9:00–17:00, Сб 9:00–13:00', geo: '43.20458, 23.55002' },
  { name: 'Офис Бургас', city: 'Бургас', address: 'ул. „Конт Андрованти“ № 2 (под високата сграда на НАП)', phones: '056 99 21 52, 0876 830 814, 0877 830 814', email: 'burgas@tours-club.com', hours: 'Пн–Пт 10:00–17:00', geo: '42.49258, 27.47197' },
];
const OFFICE_FIELDS = { name: 60, city: 40, address: 200, phones: 120, email: 100, hours: 120, geo: 40 };
// координатите за картата на „Контакти“: „42.70603, 23.31408“ (ширина, дължина – от Google Maps или OpenStreetMap)
const GEO_RE = /^(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/;
function parseGeo(s) {
  const m = GEO_RE.exec(String(s || '').trim());
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
const MAX_OFFICES = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Settings {
  constructor(file) {
    this.file = file;
    this.data = { ...DEFAULTS };
    if (file && fs.existsSync(file)) this.data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    this.index();
  }

  index() {
    this.hidden = new Set((this.data.hiddenAreas || []).map((a) => String(a).toUpperCase()));
  }

  save() {
    this.version = (this.version || 0) + 1; // началната страница (api/home) се смята наново
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 1));
    fs.renameSync(this.file + '.tmp', this.file);
  }

  get markupPct() {
    const n = Number(this.data.markupPct);
    return Number.isFinite(n) ? n : DEFAULTS.markupPct;
  }

  // Надценка 0–100 %, до една десета; onChange (сървърът) я подава на търсачката веднага
  setMarkup(pct) {
    const raw = String(pct == null ? '' : pct).trim().replace(',', '.');
    const n = Math.round(Number(raw) * 10) / 10;
    if (!raw || !Number.isFinite(n) || n < 0 || n > 100) throw new Error('Надценката трябва да е число между 0 и 100 %');
    this.data.markupPct = n;
    this.save();
    if (this.onChange) this.onChange();
    return n;
  }

  // ---------- промо кодове ----------
  promos() {
    return this.data.promoCodes || [];
  }

  // Важащ днес промо код (без значение главни/малки) или null
  findPromo(code) {
    const c = normCode(code);
    const p = c && this.promos().find((x) => x.code === c);
    return promoValid(p) ? p : null;
  }

  addPromo(p, by = '') {
    if (this.promos().some((x) => x.code === p.code)) throw new Error(`Код ${p.code} вече има`);
    this.data.promoCodes = [...this.promos(), { ...p, createdAt: new Date().toISOString(), by }];
    this.save();
  }

  updatePromo(code, patch) {
    const p = this.promos().find((x) => x.code === normCode(code));
    if (!p) throw new Error('Няма такъв промо код');
    if ('active' in patch) p.active = Boolean(patch.active);
    this.save();
    return p;
  }

  removePromo(code) {
    const c = normCode(code);
    if (!this.promos().some((x) => x.code === c)) throw new Error('Няма такъв промо код');
    this.data.promoCodes = this.promos().filter((x) => x.code !== c);
    this.save();
  }

  // ---------- популярни хотели (заглавната страница) ----------
  popular() {
    return this.data.popularHotels || [];
  }

  addPopular(hotelId, by = '') {
    const id = String(hotelId || '').toUpperCase();
    if (!/^H\d+$/.test(id)) throw new Error('Невалиден хотел');
    if (this.popular().some((x) => x.hotelId === id)) throw new Error(`${id} вече е в популярните`);
    if (this.popular().length >= MAX_POPULAR) throw new Error(`Най-много ${MAX_POPULAR} популярни хотела`);
    this.data.popularHotels = [...this.popular(), { hotelId: id, by, addedAt: new Date().toISOString() }];
    this.save();
  }

  // up | down – с едно място; delete – маха го
  popularAction(hotelId, action) {
    const list = [...this.popular()];
    const i = list.findIndex((x) => x.hotelId === hotelId);
    if (i < 0) throw new Error('Хотелът не е в популярните');
    if (action === 'delete') list.splice(i, 1);
    else {
      const j = action === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    }
    this.data.popularHotels = list;
    this.save();
  }

  // ---------- промоции на началната страница ----------
  promotions() {
    return this.data.promotions || [];
  }

  addPromotion(p, by = '') {
    const id = `P${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const rec = { id, ...p, active: p.active !== false, createdAt: new Date().toISOString(), by };
    this.data.promotions = [rec, ...this.promotions()];
    this.save();
    return rec;
  }

  updatePromotion(id, patch) {
    const p = this.promotions().find((x) => x.id === id);
    if (!p) throw new Error('Няма такава промоция');
    Object.assign(p, patch);
    this.save();
    return p;
  }

  removePromotion(id) {
    if (!this.promotions().some((x) => x.id === id)) throw new Error('Няма такава промоция');
    this.data.promotions = this.promotions().filter((x) => x.id !== id);
    this.save();
  }

  // една нагоре/надолу в списъка (редът е редът на началната страница)
  movePromotion(id, dir) {
    const list = this.promotions();
    const i = list.findIndex((x) => x.id === id);
    const j = i + (dir === 'up' ? -1 : 1);
    if (i < 0) throw new Error('Няма такава промоция');
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.save();
  }

  // ---------- контакти, лента, снимки на курортите ----------
  get contacts() {
    // ключ, който никога не е записван от админа – от LEGAL_DEFAULTS; записан (и празен) – както е записан
    const c = { ...LEGAL_DEFAULTS, ...(this.data.contacts || {}) };
    return Object.fromEntries(CONTACT_FIELDS.map((k) => [k, c[k] || ''])); // само известните полета (старите адреси на документи – не)
  }

  setContacts(c) {
    const out = {};
    for (const k of CONTACT_FIELDS) out[k] = String((c && c[k]) || '').replace(/\s+/g, ' ').trim().slice(0, LONG_FIELDS[k] || 100);
    // ЕИК: 9 цифри (13 – за клон); без „BG“ – това е ДДС номерът
    out.eik = out.eik.replace(/\s/g, '');
    if (out.eik && !/^\d{9}(\d{4})?$/.test(out.eik)) throw new Error('ЕИК: 9 или 13 цифри (без BG)');
    if (out.email && !EMAIL_RE.test(out.email)) throw new Error('Невалиден имейл');
    for (const k of ['phone', 'viber', 'whatsapp', 'emergency']) if (out[k] && !PHONE_RE.test(out[k])) throw new Error('Телефонът: цифри, интервали, +, -');
    this.data.contacts = out;
    this.save();
    return out;
  }

  // записаните преди полето „geo“ – координатите от OFFICE_DEFAULTS, ако е същият офис (същият град и имейл)
  get offices() {
    if (!Array.isArray(this.data.offices)) return OFFICE_DEFAULTS;
    return this.data.offices.map((o) => {
      if (o.geo || !o.email) return o;
      const d = OFFICE_DEFAULTS.find((x) => x.email === o.email && x.city === o.city);
      return d ? { ...o, geo: d.geo } : o;
    });
  }

  // Целият списък наведнъж (редът е като на сайта); празен ред се пропуска
  setOffices(list) {
    if (!Array.isArray(list)) throw new Error('Няма офиси');
    const out = [];
    for (const o of list) {
      const x = Object.fromEntries(Object.entries(OFFICE_FIELDS).map(([k, n]) => [k, String((o && o[k]) || '').replace(/\s+/g, ' ').trim().slice(0, n)]));
      if (!Object.values(x).some(Boolean)) continue;
      if (!x.name) throw new Error('Всеки офис трябва да има име');
      if (x.email && !EMAIL_RE.test(x.email)) throw new Error(`${x.name}: невалиден имейл`);
      for (const p of x.phones ? x.phones.split(',') : []) if (!PHONE_RE.test(p.trim())) throw new Error(`${x.name}: телефоните – цифри, разделени със запетая`);
      if (x.geo && !parseGeo(x.geo)) throw new Error(`${x.name}: координатите – две числа със запетая, напр. 42.70603, 23.31408`);
      out.push(x);
    }
    if (out.length > MAX_OFFICES) throw new Error(`Най-много ${MAX_OFFICES} офиса`);
    this.data.offices = out;
    this.save();
    return out;
  }


  get coverHotel() {
    return this.data.coverHotel || '';
  }

  // снимката на първия екран – качен оригинал (media/…); празно – първата снимка на хотела от сайта
  get coverImage() {
    return this.data.coverImage || '';
  }

  setCoverHotel(id, image) {
    const v = String(id || '').trim().toUpperCase();
    if (v && !/^H\d+$/.test(v)) throw new Error('Хотелът: H-номер, напр. H545');
    if (image !== undefined && image && !isMediaUrl(image)) throw new Error('Снимката: качен файл (media/…)');
    this.data.coverHotel = v;
    if (image !== undefined) this.data.coverImage = v ? String(image || '') : '';
    this.save();
    return v;
  }

  get banner() {
    return { text: '', code: '', active: false, ...(this.data.banner || {}) };
  }

  setBanner(b) {
    const text = String((b && b.text) || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const code = String((b && b.code) || '').trim().toUpperCase().slice(0, 20);
    if (code && !this.findPromo(code)) throw new Error(`Промо код ${code} не важи – добавете го първо в „Промо кодове“`);
    if (b && b.active && !text) throw new Error('Напишете текст на лентата');
    this.data.banner = { text, code, active: Boolean(b && b.active) };
    this.save();
    return this.data.banner;
  }

  areaImage(area) {
    return (this.data.areaImages || {})[String(area || '').toUpperCase()] || '';
  }

  setAreaImage(area, url, siteUrl = '') {
    const a = String(area || '').trim().toUpperCase();
    const u = String(url || '').trim();
    if (!a) throw new Error('Няма курорт');
    if (u && !isMediaUrl(u) && !(siteUrl && u.startsWith(`${siteUrl}/`))) throw new Error(`Снимката трябва да е от ${siteUrl || 'нашия сайт'} или качена тук`);
    this.data.areaImages = { ...(this.data.areaImages || {}) };
    if (u) this.data.areaImages[a] = u;
    else delete this.data.areaImages[a];
    this.save();
  }

  areaVideo(area) {
    return (this.data.areaVideos || {})[String(area || '').toUpperCase()] || '';
  }

  areaVideoCredit(area) {
    return (this.data.areaVideoCredits || {})[String(area || '').toUpperCase()] || '';
  }

  // само качено тук (media/….mp4) – не от чужди сайтове; credit – източникът („GoTürkiye“), без него – без надпис
  setAreaVideo(area, url, credit = '') {
    const a = String(area || '').trim().toUpperCase();
    const u = String(url || '').trim();
    const c = String(credit || '').replace(/\s+/g, ' ').trim().replace(/^видео:\s*/i, '');
    if (!a) throw new Error('Няма курорт');
    if (u && !isVideoUrl(u)) throw new Error('Първо качете видеото (MP4)');
    if (c.length > 60) throw new Error('Източникът е до 60 знака');
    this.data.areaVideos = { ...(this.data.areaVideos || {}) };
    this.data.areaVideoCredits = { ...(this.data.areaVideoCredits || {}) };
    if (u) this.data.areaVideos[a] = u;
    else delete this.data.areaVideos[a];
    if (u && c) this.data.areaVideoCredits[a] = c;
    else delete this.data.areaVideoCredits[a];
    this.save();
  }

  get hotEnabled() {
    return this.data.hotEnabled !== false;
  }

  setHotEnabled(on) {
    this.data.hotEnabled = Boolean(on);
    this.save();
  }

  // ---------- дати и хотели за „Горещи цени“ ----------
  get hotDates() {
    return this.data.hotDates || [];
  }

  addHotDate(d) {
    const { parseDate } = require('./promotions');
    const date = parseDate(d && d.date);
    if (!date) throw new Error('Дата на настаняване: дд.мм.гггг');
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' });
    if (date <= today) throw new Error('Датата трябва да е в бъдещето');
    const nights = Number(d.nights || 7);
    const adults = Number(d.adults || 2);
    if (!Number.isInteger(nights) || nights < 1 || nights > 30) throw new Error('Нощувки: от 1 до 30');
    if (!Number.isInteger(adults) || adults < 1 || adults > 6) throw new Error('Възрастни: от 1 до 6');
    if (this.hotDates.length >= 8) throw new Error('Най-много 8 дати');
    if (this.hotDates.some((x) => x.date === date && x.nights === nights && x.adults === adults)) throw new Error('Тази дата вече я има');
    const rec = { id: `D${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, date, nights, adults, label: String(d.label || '').replace(/\s+/g, ' ').trim().slice(0, 30), hotels: [] };
    this.data.hotDates = [...this.hotDates, rec].sort((a, b) => a.date.localeCompare(b.date));
    this.save();
    return rec;
  }

  hotDate(id) {
    const d = this.hotDates.find((x) => x.id === id);
    if (!d) throw new Error('Няма такава дата');
    return d;
  }

  removeHotDate(id) {
    this.hotDate(id);
    this.data.hotDates = this.hotDates.filter((x) => x.id !== id);
    this.save();
  }

  // хотелите за датата: add | delete | up | down (на сайта са в този ред)
  hotDateHotel(id, hotelId, action) {
    const d = this.hotDate(id);
    const h = String(hotelId || '').toUpperCase();
    const i = d.hotels.indexOf(h);
    if (action === 'add') {
      if (!/^H\d+$/.test(h)) throw new Error('Невалиден хотел');
      if (i >= 0) throw new Error(`${h} вече е избран за тази дата`);
      if (d.hotels.length >= 12) throw new Error('Най-много 12 хотела за дата');
      d.hotels.push(h);
    } else {
      if (i < 0) throw new Error('Хотелът не е избран за тази дата');
      if (action === 'delete') d.hotels.splice(i, 1);
      else {
        const j = action === 'up' ? i - 1 : i + 1;
        if (j < 0 || j >= d.hotels.length) return d;
        [d.hotels[i], d.hotels[j]] = [d.hotels[j], d.hotels[i]];
      }
    }
    this.save();
    return d;
  }

  // Хотел from е слят с into (дубликат в каталога) – популярните, промоциите и горещите цени сочат вече към into
  replaceHotel(from, into) {
    let changed = false;
    const swap = (list) => {
      if (!list.includes(from)) return list;
      changed = true;
      return [...new Set(list.map((x) => (x === from ? into : x)))];
    };
    if (this.popular().some((p) => p.hotelId === from)) {
      const seen = new Set();
      this.data.popularHotels = this.popular()
        .map((p) => (p.hotelId === from ? { ...p, hotelId: into } : p))
        .filter((p) => !seen.has(p.hotelId) && seen.add(p.hotelId));
      changed = true;
    }
    for (const p of this.promotions()) if (p.hotelId === from) (p.hotelId = into), (changed = true);
    for (const d of this.hotDates) d.hotels = swap(d.hotels);
    if (changed) this.save();
    return changed;
  }

  isHidden(area) {
    return this.hidden.has(String(area || '').toUpperCase());
  }

  setHidden(area, hidden) {
    const a = String(area || '').trim().toUpperCase();
    if (!a) throw new Error('Няма курорт');
    const set = new Set(this.data.hiddenAreas.map((x) => String(x).toUpperCase()));
    if (hidden) set.add(a);
    else set.delete(a);
    this.data.hiddenAreas = [...set].sort();
    this.index();
    this.save();
  }
}

module.exports = { Settings, MAX_POPULAR, LEGAL_DEFAULTS, OFFICE_DEFAULTS, parseGeo };
