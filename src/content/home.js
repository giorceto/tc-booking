// Началната страница (GET /api/home): няколко големи снимки, курорти със снимка, колекции по удобства,
// промоции и популярни хотели от админа, лентата под търсачката и контактите. Само хотели, които могат да се търсят и имат
// снимки на нашия сайт. Нищо от доставчиците (кодове, цени) не излиза.
const { parseStars } = require('../catalog/normalize');
const { promotionLive } = require('../promotions');
const { hotelPath, areaPath } = require('../site/seo');

// Колекциите: по удобствата от описанията на сайта (src/content/amenities.js) и по изхранването
const COLLECTIONS = [
  { key: 'slides', title: 'С аквапарк за децата', sub: 'Водни пързалки, детски клуб и анимация', test: (x) => x.keys.has('slides') },
  { key: 'beach', title: 'На първа линия', sub: 'Собствен плаж на брега на морето', test: (x) => x.keys.has('sea') && (x.keys.has('beach') || x.keys.has('sand')) },
  { key: 'adults', title: 'Само за възрастни', sub: 'Спокойна почивка без деца', test: (x) => x.keys.has('adults') },
  { key: 'uai', title: 'Ultra All Inclusive', sub: 'Всичко включено – и още повече', test: (x) => x.uai },
  { key: 'spa', title: 'СПА и уелнес', sub: 'Хамам, сауна, масажи и закрит басейн', test: (x) => x.keys.has('spa') && (x.keys.has('steam') || x.keys.has('indoor')) },
];
// етикетите на картичката – по този ред, до 3
const TAG_ORDER = ['adults', 'slides', 'beach', 'sea', 'sand', 'spa', 'kids', 'alacarte', 'indoor'];
const UAI_RE = /ULTRA|ULTIMATE/i; // в имената на изхранванията при оператора
const UAI_TEXT_RE = /ULTRA\s+ALL|ULTIMATE\s+ALL|УЛТРА\s+(?:ALL|ВСИЧКО)/i; // в описанието на сайта

const starsOf = (h) => h.stars || parseStars(h.cat).stars || null;

// „Само за възрастни“ по името в каталога или при оператор (ADULT ONLY, +16) – описанието на сайта често не го казва
const ADULTS_RE = /ADULTS?[\s-]*ONLY|ONLY[\s-]*ADULTS?|\+\s*1[2-8](?!\d)|(?<!\d)1[2-8]\s*\+/i;
const isAdultsOnly = (h) => ADULTS_RE.test(h.name) || Object.values(h.links || {}).some((l) => l && ADULTS_RE.test(l.name || ''));

// малко разбъркване всеки ден – началната страница не е една и съща
const jitter = (id, day) => {
  let x = 2166136261;
  for (const c of `${id}|${day}`) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  return ((x >>> 0) % 1000) / 1000;
};

// Колко „добър“ е хотелът за показване: звезди, оценка от сайта, снимки
function score(h, s) {
  const stars = starsOf(h) || 3;
  const rating = s.rating ? (s.rating - 4) * 4 : 0;
  return stars * 2 + rating + Math.min(s.photos, 20) / 10 + Math.min(s.reviews || 0, 20) / 20;
}

// Първите n, най-много perArea от един курорт (иначе всички са от Сиде);
// used – вече показаните в друга колекция идват след непоказаните
function pick(list, n, perArea, used = new Set()) {
  const per = new Map();
  const out = [];
  const order = [...list.filter((y) => !used.has(y.h.id)), ...list.filter((y) => used.has(y.h.id))];
  for (const x of order) {
    const k = x.h.area;
    if ((per.get(k) || 0) >= perArea) continue;
    per.set(k, (per.get(k) || 0) + 1);
    out.push(x);
    if (out.length >= n) break;
  }
  // малко курорти (напр. всички в Сиде) – допълваме и без ограничението
  for (const x of order) {
    if (out.length >= n) break;
    if (!out.includes(x)) out.push(x);
  }
  for (const x of out) used.add(x.h.id);
  return out;
}

/**
 * @param searchable (h) => дали хотелът може да се търси (активен оператор, курортът не е скрит)
 * @param hotelsOf   (op) => списъкът хотели при оператора (Summer дава изхранванията – за Ultra All Inclusive)
 * @param trusted    (link) => проверена ли е връзката
 */
function buildHome({ catalog, content, settings, searchable, hotelsOf = () => [], trusted = () => true, heroImage = '', today = new Date().toISOString().slice(0, 10) }) {
  // изхранванията по хотел при операторите: op -> Map(код -> [имена])
  const lists = new Map();
  const boardsAt = (op, code) => {
    if (!lists.has(op)) lists.set(op, new Map((hotelsOf(op) || []).map((x) => [String(x.code), Object.values(x.boards || {})])));
    return lists.get(op).get(String(code)) || [];
  };
  const uaiOf = (h, s) => UAI_TEXT_RE.test(s.text) ||
    Object.entries(h.links || {}).some(([op, l]) => l && trusted(l) && boardsAt(op, l.code).some((b) => UAI_RE.test(b)));

  const items = [];
  for (const id of content ? content.hotelIds() : []) {
    const h = catalog.get(id);
    if (!h || !searchable(h)) continue;
    const s = content.summary(id);
    if (!s || !s.big) continue;
    const keys = new Set(s.amenityKeys);
    if (isAdultsOnly(h)) keys.add('adults');
    items.push({ h, s, keys, uai: uaiOf(h, s), score: score(h, s) + jitter(h.id, today) * 2 });
  }
  items.sort((a, b) => b.score - a.score || a.h.name.localeCompare(b.h.name));

  const card = (x) => ({
    hotelId: x.h.id,
    url: hotelPath(x.h),
    name: x.h.name,
    area: x.h.area,
    stars: starsOf(x.h),
    image: x.s.big,
    thumb: x.s.thumb,
    rating: x.s.rating || null,
    reviews: x.s.reviews || 0,
    tags: TAG_ORDER.filter((k) => x.keys.has(k)).filter((k, i, a) => !(k === 'sea' && a.includes('beach')) && !(k === 'sand' && a.includes('beach'))).slice(0, 3),
  });

  // големите снимки: първата е тази от началото на сайта, после 5-звездни хотели с много снимки от различни курорти
  const hero = [
    ...(heroImage ? [{ image: heroImage }] : []),
    ...pick(items.filter((x) => (starsOf(x.h) || 0) >= 5 && x.s.photos >= 8), 5, 1).map((x) => ({ image: x.s.big, hotelId: x.h.id, name: x.h.name, area: x.h.area })),
  ];

  // първият екран: една снимка на конкретен хотел (админ → Начална страница), с името и курорта му отдолу.
  // Снимката е първата от страницата на хотела в нашия сайт – значи е от този хотел. Без него – първият от горните.
  let cover = null;
  const ch = settings.coverHotel && catalog.get(settings.coverHotel);
  const cs = ch && searchable(ch) && content ? content.summary(ch.id) : null;
  // оригиналът от хотела (качен в админа) – ако има; иначе първата снимка от страницата му в сайта (до 1000 px)
  if (cs && (cs.big || settings.coverImage)) cover = { image: settings.coverImage || cs.big, hotelId: ch.id, name: ch.name, area: ch.area, url: hotelPath(ch) };
  else {
    const x = hero.find((y) => y.hotelId);
    if (x) cover = { image: x.image, hotelId: x.hotelId, name: x.name, area: x.area, url: hotelPath(catalog.get(x.hotelId)) };
  }

  // курортите: броят хотели, които могат да се търсят; снимката – от админа или на най-добрия хотел там
  const count = new Map();
  for (const h of catalog.data.hotels) if (h.area && searchable(h)) count.set(h.area, (count.get(h.area) || 0) + 1);
  const bestIn = new Map();
  for (const x of items) if (!bestIn.has(x.h.area)) bestIn.set(x.h.area, x);
  const areas = [...count]
    .filter(([, n]) => n >= 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([area, hotels]) => {
      const own = settings.areaImage(area);
      const b = bestIn.get(area);
      // imageHotel – от кой хотел е снимката (за надписа под нея); снимка от админа – без надпис
      return { area, hotels, url: areaPath(area), image: own || (b ? b.s.big : null), imageHotel: !own && b ? b.h.name : null };
    });

  // „Популярни хотели“ – избрани и подредени от админа (Настройки → Популярни хотели)
  const byId = new Map(items.map((x) => [x.h.id, x]));
  const popular = (settings.popular ? settings.popular() : [])
    .map((p) => catalog.get(p.hotelId))
    .filter((h) => h && searchable(h))
    .map((h) => (byId.has(h.id) ? card(byId.get(h.id)) : { hotelId: h.id, url: hotelPath(h), name: h.name, area: h.area, stars: starsOf(h), image: null, thumb: null, rating: null, reviews: 0, tags: [] }));

  const used = new Set([...hero.map((x) => x.hotelId).filter(Boolean), ...popular.map((x) => x.hotelId)]);
  const collections = COLLECTIONS.map((c) => ({ key: c.key, title: c.title, sub: c.sub, hotels: pick(items.filter(c.test), 12, 3, used).map(card) })).filter((c) => c.hotels.length >= 4);

  const promos = settings
    .promotions()
    .filter((p) => promotionLive(p, settings))
    .map((p) => {
      const h = catalog.get(p.hotelId);
      if (!h || !searchable(h)) return null;
      const s = content ? content.summary(h.id) : null;
      return { id: p.id, hotelId: h.id, url: hotelPath(h), name: h.name, area: h.area, stars: starsOf(h), image: p.image || (s && s.big) || null, title: p.title, badge: p.badge, text: p.text, code: p.code || '', until: p.until || null };
    })
    .filter(Boolean);

  const b = settings.banner;
  const banner = b.active && b.text ? { text: b.text, code: b.code && settings.findPromo(b.code) ? b.code : '' } : null;
  const contacts = Object.fromEntries(Object.entries(settings.contacts).filter(([, v]) => v));

  const offices = settings.offices;

  return { hero, cover, areas, collections, promos, popular, banner, contacts, offices };
}

// Промоцията на хотела за резултатите и страницата му (етикетът и заглавието), или null
function promotionFor(hotelId, settings) {
  const p = settings.promotions().find((x) => x.hotelId === hotelId && promotionLive(x, settings));
  return p ? { title: p.title, badge: p.badge || '', code: p.code || '', until: p.until || null } : null;
}

module.exports = { buildHome, promotionFor, isAdultsOnly, COLLECTIONS };
