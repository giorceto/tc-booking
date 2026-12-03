// Търсене и резервация на хотели (busrent.eu/book/). Без библиотеки, само относителни адреси.
// Данните идват от API-то (docs/api.md) – в тях няма нищо за доставчиците.
'use strict';

// ---------- помощни ----------
const $ = (id) => document.getElementById(id);
// страницата, отворена от сървъра: home | area (data-area) | hotel (data-hotel) | info (контакти, условия…) | notfound – src/site/seo.js
const PAGE = document.body.dataset;
// replaceChildren(null) пише „null“ в страницата – празните се махат
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const money = (n, cur = 'EUR') => `${Number(n).toLocaleString('bg-BG', { maximumFractionDigits: 0 })} ${cur === 'EUR' ? '€' : cur}`;
const day = (d) => d.split('-').reverse().join('.');
const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' });
// Цена; ако има промо код – старата задраскана до новата
const priceNode = (price, before, cur) => (before && before > price
  ? h('span', { class: 'pp' }, h('s', { class: 'was', 'aria-label': `вместо ${money(before, cur)}` }, money(before, cur)), ' ', h('span', { class: 'now' }, money(price, cur)))
  : money(price, cur));
// „LETOONIA CLUB & HOTEL“ -> „Letoonia Club & Hotel“ (имената в каталога са с главни букви)
const niceName = (n) => String(n || '').toLowerCase().replace(/(^|[\s(/&.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'];
const wdOf = (d) => WD[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7];
const dShort = (d) => `${wdOf(d)} ${d.slice(8, 10)}.${d.slice(5, 7)}`; // „пт 01.05“
const dLong = (d) => `${wdOf(d)}, ${day(d)}`; // „пт, 01.05.2027“
const nb = (t) => String(t).replace(/ /g, '\u00a0'); // „5 нощувки“ – на един ред
const stayText = (a, b) => `${dShort(a)} – ${dShort(b)}.${b.slice(0, 4)}`; // „пт 01.05 – ср 06.05.2027“
// началната страница (първият екран със снимката) – само без търсене и само на началния адрес
function setMode() {
  document.body.classList.toggle('is-home', !S.params && (!PAGE.page || PAGE.page === 'home'));
}
const pax = (adults, kids) => [plural(adults, 'възрастен', 'възрастни'), kids ? plural(kids, 'дете', 'деца') : ''].filter(Boolean).join(' + ');

const AREA_BG = {
  ANTALYA: 'Анталия', BELEK: 'Белек', SIDE: 'Сиде', ALANYA: 'Алания', KEMER: 'Кемер', BODRUM: 'Бодрум', MARMARIS: 'Мармарис',
  FETHIYE: 'Фетие', DALAMAN: 'Даламан', KUSADASI: 'Кушадасъ', DIDIM: 'Дидим', CESME: 'Чешме', IZMIR: 'Измир', AYVALIK: 'Айвалък',
  ISTANBUL: 'Истанбул', KAPADOKYA: 'Кападокия', CANAKKALE: 'Чанаккале', EDREMIT: 'Едремит', SEFERIHISAR: 'Сеферихисар', TEKIRDAG: 'Текирдаг', CORLU: 'Чорлу', AYDIN: 'Айдън', BALIKESIR: 'Балъкесир',
};
const areaName = (a) => AREA_BG[a] || (a ? a.charAt(0) + a.slice(1).toLowerCase() : '');

// Икони на удобствата – тънки линии 24×24 (пътищата са постоянни, не идват отвън)
const ICONS = {
  beach: 'M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9z M12 12v9 M7 21h10',
  sea: 'M2 10c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2 M2 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2 M2 20c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2',
  sand: 'M3 18c4-4 14-4 18 0 M12 4v4 M6 6l2 2 M18 6l-2 2 M8 13a4 4 0 0 1 8 0',
  pool: 'M8 3v11 M15 3v11 M8 7h7 M8 11h7 M2 17c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2 M2 21c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2',
  indoor: 'M3 10l9-6 9 6 M5 9v4 M19 9v4 M3 16c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2 M3 20c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2',
  slides: 'M5 21V6a2 2 0 0 1 4 0 M9 6c4 1 4 6 7 9s3 4 5 4 M3 21h18',
  spa: 'M12 20c-5 0-8-3-8-8 4 0 8 3 8 8z M12 20c5 0 8-3 8-8-4 0-8 3-8 8z M12 20c-2-4-2-9 0-13 2 4 2 9 0 13z',
  steam: 'M8 3c-1 2 1 3 0 5 M12 3c-1 2 1 3 0 5 M16 3c-1 2 1 3 0 5 M4 12h16v8H4z',
  fitness: 'M6 7v10 M3 9v6 M18 7v10 M21 9v6 M6 12h12',
  kids: 'M12 3a5 6 0 0 1 5 6c0 4-3 6-5 6s-5-2-5-6a5 6 0 0 1 5-6z M12 15l-1 2h2z M12 17c0 2-2 2-2 4',
  animation: 'M12 3l2.6 5.6 6 .6-4.5 4 1.3 6L12 16l-5.4 3.2 1.3-6-4.5-4 6-.6z',
  alacarte: 'M7 3v8 M5 3v5a2 2 0 0 0 4 0V3 M7 11v10 M17 3c-2 1-3 4-3 7h3v11',
  wifi: 'M2 9a15 15 0 0 1 20 0 M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 19.5h.01',
  tennis: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M5.6 5.6c3 3 3 9.8 0 12.8 M18.4 5.6c-3 3-3 9.8 0 12.8',
  watersports: 'M12 3v13 M12 4l7 11h-7 M12 7l-6 8h6 M3 19c2 0 2-1 4-1s2 1 4 1 2-1 4-1 2 1 4 1 2-1 2-1',
  golf: 'M8 21V3l9 4-9 4 M4 21h9',
  disco: 'M9 18V5l11-2v13 M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M17 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  adults: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M8 9v6 M12 9h3l-3 6',
  accessible: 'M12 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M11 8l1 6h5l2 5 M11 11h5 M9 11.5a5 5 0 1 0 6 6',
  parking: 'M5 3h14v18H5z M9 17V7h4a3 3 0 0 1 0 6H9',
};
function icon(key, cls = 'ai') {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[key] || ICONS.animation);
  svg.append(p);
  return svg;
}
const amenList = (list, cls) => h('ul', { class: cls }, list.map((a) => h('li', null, icon(a.key), a.label)));

// ---------- състояние ----------
const S = {
  areas: [],
  target: null, // { area } | { hotel, label }
  params: null,
  results: new Map(), // hotelId -> хотел от API-то
  done: false,
  incomplete: false,
  ctrl: null,
  shown: 20,
  expanded: new Set(),
  f: null, // филтрите вляво (newFilters)
  sort: 'price',
  dragging: false, // мести се плъзгачът на цената
  view: 'list', // 'list' – резултати по курорт; 'hotel' – страницата на един хотел
  hotelId: null,
  prev: null, // запазеният списък, от който е отворен хотелът (за „← Всички хотели“ и Назад)
  roomSel: new Map(), // стая -> избран offerKey (изхранване)
  promo: null, // { code, label } – приложен промо код (цените с отстъпка ги смята сървърът)
  promoOpen: false,
  flex: false, // „Датите ми са гъвкави“ – на страницата на хотела проверяваме и ±3 дни (api/flex)
  flexRes: null, // { key, loading } | { key, data } | { key, error }
  flexCtrl: null,
};
const infoCache = new Map(); // H -> Promise със снимките и описанието от сайта
const infoData = new Map(); // H -> заредените данни (null – няма); липсва – още се зарежда

// ---------- формата ----------
// Дати и гости са в S (не в полета): S.checkIn, S.checkOut (ГГГГ-ММ-ДД), S.adults, S.childAges ('' = неизбрана възраст)
Object.assign(S, { checkIn: null, checkOut: null, adults: 2, childAges: [] });
const MAX_NIGHTS = 30;
const nightsOf = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

function initForm() {
  $('search').addEventListener('submit', onSubmit);
  initSuggest();
  $('dates-btn').addEventListener('click', () => (CAL.open ? closeCal() : openCal()));
  $('pax-btn').addEventListener('click', () => ($('pax').hidden ? openPax() : closePax()));
  // клик извън прозорчетата и Escape ги затварят
  document.addEventListener('mousedown', (e) => {
    if (CAL.open && !e.target.closest('.seg.dates')) closeCal();
    if (!$('pax').hidden && !e.target.closest('.seg.pax')) closePax();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (CAL.open) closeCal(true);
    if (!$('pax').hidden) closePax(true);
  });
  $('cal').addEventListener('keydown', calKey);
  // с Tab извън календара/гостите – затварят се (relatedTarget е null при прерисуване – тогава не)
  const closeOnLeave = (seg, isOpen, close) => seg.addEventListener('focusout', (e) => {
    if (isOpen() && e.relatedTarget && !seg.contains(e.relatedTarget)) close();
  });
  closeOnLeave(document.querySelector('.seg.dates'), () => CAL.open, () => closeCal());
  closeOnLeave(document.querySelector('.seg.pax'), () => !$('pax').hidden, () => closePax());
  renderDatesText();
  renderPaxText();
  renderPromo();
}

function readForm() {
  if (!S.target) S.target = resolveTyped($('where').value);
  if (!S.target) return { error: $('where').value.trim() ? 'Изберете курорт или хотел от списъка' : 'Напишете курорт или хотел', focus: 'where', field: 'where' };
  if (!S.checkIn) return { error: 'Изберете дата на настаняване', focus: 'dates-btn', field: 'dates' };
  if (!S.checkOut) return { error: 'Изберете дата на напускане', focus: 'dates-btn', field: 'dates' };
  if (S.checkIn < today()) return { error: 'Датата на настаняване е минала – изберете нова', focus: 'dates-btn', field: 'dates' };
  if (S.childAges.some((a) => a === '')) return { error: 'Изберете възрастта на всяко дете', focus: 'pax-btn', field: 'pax' };
  return {
    params: {
      ...(S.target.hotel ? { hotel: S.target.hotel } : { area: S.target.area }),
      date: S.checkIn,
      nights: nightsOf(S.checkIn, S.checkOut),
      adults: S.adults,
      childAges: S.childAges.map(Number),
    },
  };
}

// Грешката – до полето (въведеното остава); празно – маха всички
function fieldError(field, msg = '') {
  for (const f of ['where', 'dates', 'pax']) {
    const on = f === field && msg;
    const el = $(`${f}-err`);
    el.hidden = !on;
    el.textContent = on ? msg : '';
    el.closest('.sf-field').classList.toggle('has-err', Boolean(on));
  }
}

function onSubmit(e) {
  e.preventDefault();
  hideSuggest();
  closeCal();
  closePax();
  const r = readForm();
  $('form-error').textContent = '';
  fieldError(r.field, r.error);
  if (r.error) {
    S.paxNeed = r.field === 'pax';
    if (r.focus) $(r.focus).focus();
    if (r.focus === 'dates-btn') openCal();
    if (r.focus === 'pax-btn') openPax();
    return;
  }
  search(r.params);
}

// На телефон: прозорчето е под полето си – превърта се така, че да се вижда цялото
function placePop(pop) {
  if (!window.matchMedia('(max-width: 700px)').matches) {
    pop.style.top = '';
    return;
  }
  pop.style.top = '';
  // да се вижда цялото (и при отворена клавиатура – viewport-ът е по-нисък)
  requestAnimationFrame(() => {
    const r = pop.getBoundingClientRect();
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    if (r.bottom > vh || r.top < 0) window.scrollBy({ top: Math.min(r.top - 8, r.bottom - vh + 12), behavior: 'instant' });
  });
}

// ---------- календар: от – до, дд.мм.гггг ----------
const MONTHS = ['Януари', 'Февруари', 'Март', 'Април', 'Май', 'Юни', 'Юли', 'Август', 'Септември', 'Октомври', 'Ноември', 'Декември'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const CAL = { open: false, y: 0, m: 0, focus: null }; // focus – денят, на който е Tab (стрелките го местят)
const isoOf = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function renderDatesText() {
  const el = $('dates-text');
  const sub = $('dates-sub');
  el.classList.toggle('placeholder', !S.checkIn);
  if (!S.checkIn) el.textContent = 'Настаняване – напускане';
  else if (!S.checkOut) el.textContent = `${dShort(S.checkIn)} – изберете напускане`;
  else el.textContent = stayText(S.checkIn, S.checkOut);
  sub.hidden = !(S.checkIn && S.checkOut);
  if (!sub.hidden) sub.textContent = plural(nightsOf(S.checkIn, S.checkOut), 'нощувка', 'нощувки') + (S.flex ? ' · ±3 дни' : '');
}

function openCal() {
  closePax();
  hideSuggest();
  const base = S.checkIn || today();
  CAL.y = Number(base.slice(0, 4));
  CAL.m = Number(base.slice(5, 7)) - 1;
  CAL.open = true;
  $('cal').hidden = false;
  $('dates-btn').setAttribute('aria-expanded', 'true');
  CAL.focus = S.checkIn && S.checkIn >= today() ? S.checkIn : null;
  renderCal();
  placePop($('cal'));
  const first = $('cal').querySelector('.day[tabindex="0"]');
  if (first) first.focus();
}

// Календарът с клавиатура: ← → ден, ↑ ↓ седмица, PageUp/PageDown месец, Home/End – начало/край на седмицата
function calKey(e) {
  const b = e.target.closest && e.target.closest('.day');
  if (!b) return;
  const d = b.dataset.date;
  const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -dow, End: 6 - dow }[e.key];
  let nd = null;
  if (step != null) nd = addDays(d, step);
  else if (e.key === 'PageUp' || e.key === 'PageDown') {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCMonth(x.getUTCMonth() + (e.key === 'PageUp' ? -1 : 1));
    nd = x.toISOString().slice(0, 10);
  }
  if (!nd) return;
  e.preventDefault();
  if (nd < today()) nd = today();
  CAL.focus = nd;
  // денят не е в показаните месеци – показваме неговия месец
  if (!$('cal').querySelector(`.day[data-date="${nd}"]`)) {
    CAL.y = Number(nd.slice(0, 4));
    CAL.m = Number(nd.slice(5, 7)) - 1;
  }
  renderCal();
  const nb = $('cal').querySelector(`.day[data-date="${nd}"]`);
  if (nb && !nb.disabled) nb.focus();
  else if (nb) {
    // извън разрешените (след 30 нощувки) – остава на предния
    CAL.focus = d;
    renderCal();
    $('cal').querySelector(`.day[data-date="${d}"]`)?.focus();
  }
}

function closeCal(focusBack) {
  if (!CAL.open) return;
  CAL.open = false;
  $('cal').hidden = true;
  $('dates-btn').setAttribute('aria-expanded', 'false');
  if (focusBack) $('dates-btn').focus();
}

function shiftMonth(k) {
  const d = new Date(Date.UTC(CAL.y, CAL.m + k, 1));
  const t = today();
  if (d.getUTCFullYear() * 12 + d.getUTCMonth() < Number(t.slice(0, 4)) * 12 + Number(t.slice(5, 7)) - 1) return;
  CAL.y = d.getUTCFullYear();
  CAL.m = d.getUTCMonth();
  renderCal();
}

function renderCal() {
  const months = window.matchMedia('(max-width: 700px)').matches ? 1 : 2;
  const t = today();
  const maxDate = addDays(t, 729);
  // при избор на напускане – до 30 нощувки след настаняването
  const pickingOut = S.checkIn && !S.checkOut;
  const limit = pickingOut ? addDays(S.checkIn, MAX_NIGHTS) : maxDate;
  const grids = [];
  for (let k = 0; k < months; k++) {
    const first = new Date(Date.UTC(CAL.y, CAL.m + k, 1));
    const y = first.getUTCFullYear();
    const m = first.getUTCMonth();
    const offset = (first.getUTCDay() + 6) % 7; // понеделник първи
    const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < offset; i++) cells.push(h('span', { class: 'blank' }));
    for (let d = 1; d <= count; d++) {
      const id = isoOf(y, m, d);
      const cls = ['day'];
      if (id === t) cls.push('today');
      if (id === S.checkIn) cls.push('start');
      if (id === S.checkOut) cls.push('end');
      if (S.checkIn && S.checkOut && id > S.checkIn && id < S.checkOut) cls.push('in');
      const off = id < t || id > limit || (pickingOut && id === S.checkIn);
      cells.push(h('button', {
        type: 'button', class: cls.join(' '), 'data-date': id, disabled: off && id !== S.checkIn, tabindex: '-1',
        'aria-label': `${d} ${MONTHS[m].toLowerCase()} ${y}`, 'aria-pressed': String(id === S.checkIn || id === S.checkOut),
        onclick: () => pickDay(id),
        onmouseenter: () => hoverDay(id),
        onfocus: () => hoverDay(id),
      }, d));
    }
    grids.push(h('div', { class: 'month' },
      h('div', { class: 'mtitle' }, `${MONTHS[m]} ${y}`),
      h('div', { class: 'grid' }, WEEKDAYS.map((w) => h('span', { class: 'wd' }, w)), cells)));
  }
  const n = S.checkIn && S.checkOut ? nightsOf(S.checkIn, S.checkOut) : 0;
  const hint = !S.checkIn ? 'Изберете дата на настаняване' : !S.checkOut ? `Изберете дата на напускане (до ${MAX_NIGHTS} нощувки)` : [h('strong', null, plural(n, 'нощувка', 'нощувки')), ` · ${stayText(S.checkIn, S.checkOut)}`];
  // кое се избира сега: настаняване или напускане
  const now = !S.checkIn || S.checkOut ? 'in' : 'out';
  const step = (k, label, v) => h('div', { class: `cal-step${now === k && !(S.checkIn && S.checkOut) ? ' on' : ''}` },
    h('span', null, label), v ? h('strong', null, dLong(v)) : h('strong', { class: 'unset' }, 'изберете'));
  fill($('cal'),
    h('div', { class: 'cal-steps', 'aria-live': 'polite' }, step('in', 'Настаняване', S.checkIn), step('out', 'Напускане', S.checkOut)),
    h('div', { class: 'cal-body' },
      h('div', { class: 'cal-head' },
        h('button', { type: 'button', class: 'nav', 'aria-label': 'Предишен месец', onclick: () => shiftMonth(-1) }, '‹'),
        h('button', { type: 'button', class: 'nav', 'aria-label': 'Следващ месец', onclick: () => shiftMonth(1) }, '›')),
      h('div', { class: 'months', role: 'group', 'aria-label': 'Дни – със стрелките' }, grids)),
    h('label', { class: 'flex-opt' },
      h('input', { type: 'checkbox', checked: S.flex, onchange: (e) => setFlex(e.target.checked) }),
      h('span', null, h('strong', null, 'Датите ми са гъвкави'), h('small', null, 'Ще ви покажем по-изгодни периоди до 3 дни по-рано или по-късно – със същите нощувки и гости'))),
    h('div', { class: 'cal-foot' },
      h('span', { class: 'hint' }, hint),
      S.checkIn ? h('button', { type: 'button', class: 'link', onclick: () => { S.checkIn = S.checkOut = null; renderDatesText(); renderCal(); } }, 'Изчисти') : null,
      h('button', { type: 'button', class: 'primary small', disabled: !n, onclick: () => closeCal(true) }, 'Готово')));
  // само един ден е в реда на Tab (избраният или първият свободен); до другите – със стрелките
  const days = [...$('cal').querySelectorAll('.day:not([disabled])')];
  const cur = days.find((x) => x.dataset.date === CAL.focus) || days.find((x) => x.classList.contains('start')) || days[0];
  if (cur) cur.tabIndex = 0;
}

// преглед на периода, докато се избира напускането
function hoverDay(id) {
  if (!S.checkIn || S.checkOut) return;
  for (const b of $('cal').querySelectorAll('.day')) b.classList.toggle('in', b.dataset.date > S.checkIn && b.dataset.date <= id && !b.disabled);
}

function pickDay(id) {
  if (!S.checkIn || S.checkOut || id <= S.checkIn) {
    S.checkIn = id;
    S.checkOut = null;
  } else S.checkOut = id;
  $('form-error').textContent = '';
  fieldError();
  renderDatesText();
  CAL.focus = id;
  renderCal();
  const again = $('cal').querySelector(`.day[data-date="${id}"]`);
  if (again) again.focus();
  if (S.checkOut) setTimeout(() => closeCal(true), 250);
}

// ---------- гости ----------
function paxSummary() {
  const k = S.childAges.length;
  const ages = S.childAges.map((a) => (Number(a) === 0 ? 'под 1' : a));
  const kids = !k ? '' : S.childAges.some((a) => a === '') ? `, ${plural(k, 'дете', 'деца')} – изберете възраст` : `, ${plural(k, 'дете', 'деца')} (${ages.join(', ')} г.)`;
  return `${plural(S.adults, 'възрастен', 'възрастни')}${kids}`;
}

function renderPaxText() {
  $('pax-text').textContent = paxSummary();
}

function openPax() {
  closeCal();
  hideSuggest();
  $('pax').hidden = false;
  $('pax-btn').setAttribute('aria-expanded', 'true');
  renderPax();
  placePop($('pax'));
  const b = $('pax').querySelector('button');
  if (b) b.focus();
}

function closePax(focusBack) {
  if ($('pax').hidden) return;
  $('pax').hidden = true;
  $('pax-btn').setAttribute('aria-expanded', 'false');
  if (focusBack) $('pax-btn').focus();
}

function renderPax() {
  const upd = () => { renderPax(); renderPaxText(); };
  const stepper = (label, sub, value, min, max, set) => h('div', { class: 'step-row' },
    h('div', null, h('strong', null, label), sub ? h('small', null, sub) : null),
    h('div', { class: 'stepper', role: 'group', 'aria-label': label },
      h('button', { type: 'button', 'aria-label': `${label}: по-малко`, disabled: value <= min, onclick: () => { set(value - 1); upd(); } }, '−'),
      h('output', { 'aria-live': 'polite' }, value),
      h('button', { type: 'button', 'aria-label': `${label}: повече`, disabled: value >= max, onclick: () => { set(value + 1); upd(); } }, '+')));
  const focused = document.activeElement && $('pax').contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
  fill($('pax'),
    stepper('Възрастни', 'от 18 години', S.adults, 1, 6, (v) => (S.adults = v)),
    stepper('Деца', 'до 17 години, до 3 деца', S.childAges.length, 0, 3, (v) => (S.childAges = v > S.childAges.length ? [...S.childAges, ''] : S.childAges.slice(0, v))),
    S.childAges.length ? h('div', { class: 'ages' }, S.childAges.map((a, i) => {
      const sel = h('select', { 'aria-label': `Възраст на дете ${i + 1}`, onchange: () => { S.childAges[i] = sel.value; $('form-error').textContent = ''; fieldError(); renderPaxText(); sel.parentElement.classList.remove('need'); } },
        h('option', { value: '' }, 'Изберете'));
      for (let y = 0; y <= 17; y++) sel.append(h('option', { value: y }, y === 0 ? 'под 1 година' : plural(y, 'година', 'години')));
      sel.value = String(a);
      return h('label', { class: S.paxNeed && a === '' ? 'need' : '' }, `Възраст на дете ${i + 1}`, sel);
    })) : null,
    h('p', { class: 'room-note' }, 'Търсим и резервираме една стая. За повече стаи изпратете отделна заявка за всяка.'),
    h('div', { class: 'pax-foot' }, h('span', { class: 'sum' }, h('strong', null, paxSummary()), ', 1 стая'), h('button', { type: 'button', class: 'primary small', onclick: () => closePax(true) }, 'Готово')));
  // след + / − фокусът остава на същия бутон (рисува се наново)
  if (focused) {
    const b = [...$('pax').querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === focused && !x.disabled);
    (b || $('pax').querySelector('button:not([disabled])')).focus();
  }
}

// ---------- предложения: курорт или хотел ----------
let sugg = [];
let active = -1;
let hotelTimer = null;
let hotelSeq = 0;

function areaMatches(q) {
  const lo = q.toLowerCase();
  const up = q.toUpperCase();
  return S.areas.filter((a) => a.area.startsWith(up) || areaName(a.area).toLowerCase().startsWith(lo));
}

function resolveTyped(text) {
  const q = text.trim();
  if (!q) return null;
  const exact = S.areas.find((a) => a.area === q.toUpperCase() || areaName(a.area).toLowerCase() === q.toLowerCase());
  if (exact) return { area: exact.area };
  if (sugg.length) return sugg[0].value;
  return null;
}

// Избраното (курорт или хотел) – под полето на няколко реда, с курорта на хотела; при писане – отново полето
function syncWhere() {
  const t = S.target;
  const box = $('where').closest('.seg.where');
  const v = $('where').value.trim();
  box.classList.toggle('has-sel', Boolean(t && v));
  if (!t || !v) return fill($('where-sel'));
  const sub = t.area ? 'курорт' : t.sub || 'хотел';
  fill($('where-sel'), h('strong', null, t.hotel ? niceName(v) : v), h('span', null, sub));
}

function initSuggest() {
  const input = $('where');
  input.addEventListener('input', () => {
    S.target = null;
    syncWhere();
    fieldError();
    const q = input.value.trim();
    sugg = areaMatches(q).slice(0, 5).map((a) => ({ type: 'area', label: areaName(a.area), hint: `курорт · ${plural(a.hotels, 'хотел', 'хотела')}`, value: { area: a.area } }));
    showSuggest();
    clearTimeout(hotelTimer);
    if (q.length < 2) return;
    hotelTimer = setTimeout(async () => {
      const seq = ++hotelSeq;
      try {
        const r = await fetch(`api/hotels?q=${encodeURIComponent(q)}`);
        if (!r.ok || seq !== hotelSeq) return;
        const { hotels } = await r.json();
        const areas = sugg.filter((x) => x.value.area);
        sugg = [...areas, ...hotels.slice(0, 8).map((x) => ({ type: 'hotel', label: x.name, hint: areaName(x.area), stars: x.stars, value: { hotel: x.hotelId, label: x.name, sub: `хотел в ${areaName(x.area)}` } }))];
        showSuggest();
      } catch {
        /* без предложения за хотели */
      }
    }, 250);
  });
  input.addEventListener('keydown', (e) => {
    if ($('suggest').hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + sugg.length) % sugg.length;
      showSuggest();
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(sugg[active]);
    } else if (e.key === 'Escape') hideSuggest();
  });
  input.addEventListener('blur', () => setTimeout(() => { hideSuggest(); syncWhere(); }, 150));
}

function showSuggest() {
  const list = $('suggest');
  if (!sugg.length || document.activeElement !== $('where')) return hideSuggest();
  if (active >= sugg.length) active = -1;
  // курортите и хотелите – в отделни групи; под хотела – курортът му
  const items = [];
  sugg.forEach((s, i) => {
    if (i === 0 || s.type !== sugg[i - 1].type) items.push(h('li', { class: 'sg-head', role: 'presentation' }, s.type === 'hotel' ? 'Хотели' : 'Курорти'));
    items.push(h('li', {
      id: `sg-${i}`, role: 'option', class: `sg${i === active ? ' on' : ''}`, 'aria-selected': String(i === active),
      onmousedown: (e) => {
        e.preventDefault();
        pick(s);
      },
    }, h('strong', null, s.type === 'hotel' ? niceName(s.label) : s.label),
    h('small', null, s.hint, s.stars ? h('span', { class: 'stars', 'aria-label': `${s.stars} звезди` }, ` · ${'★'.repeat(s.stars)}`) : null)));
  });
  fill(list, items);
  list.hidden = false;
  placePop(list);
  $('where').setAttribute('aria-expanded', 'true');
  if (active >= 0) {
    $('where').setAttribute('aria-activedescendant', `sg-${active}`);
    const el = $(`sg-${active}`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  } else $('where').removeAttribute('aria-activedescendant');
}

function hideSuggest() {
  $('suggest').hidden = true;
  $('where').setAttribute('aria-expanded', 'false');
  $('where').removeAttribute('aria-activedescendant');
  active = -1;
}

function pick(s) {
  // закъснелият отговор за хотелите не отваря списъка наново след избора
  clearTimeout(hotelTimer);
  hotelSeq++;
  S.target = s.value;
  $('where').value = s.label;
  hideSuggest();
  $('form-error').textContent = '';
  fieldError();
  syncWhere();
}

// ---------- търсене (поток от събития, SSE през fetch) ----------
function setBusy(on) {
  const go = $('search').querySelector('.go');
  if (on === (go.getAttribute('aria-busy') === 'true')) return;
  if (on) {
    go.style.width = `${go.offsetWidth}px`; // същият размер – нищо не скача
    go.setAttribute('aria-busy', 'true');
    fill(go, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { class: 'go-txt' }, 'Проверяваме…'));
  } else {
    go.removeAttribute('aria-busy');
    go.style.width = '';
    fill(go, h('span', { class: 'go-txt' }, 'Търси'));
  }
}

async function search(params) {
  if (S.ctrl) S.ctrl.abort();
  setBusy(true);
  const ctrl = (S.ctrl = new AbortController());
  // от началната страница – нов запис в историята („Назад“ връща там); отворен направо линк с търсене (?…&date=) – не,
  // иначе първото „Назад“ остава на същия адрес
  const fromHome = !S.params && !new URLSearchParams(location.search).has('date');
  Object.assign(S, { params, done: false, incomplete: false, error: '', shown: 20, f: newFilters(), sort: 'price', amenMore: false });
  closeSide();
  $('home').hidden = true;
  S.results = new Map(); // нов – запазеният списък (S.prev) остава непокътнат
  S.expanded.clear();
  S.roomSel.clear();
  S.view = params.hotel ? 'hotel' : 'list';
  S.hotelId = params.hotel || null;
  if (!params.hotel) S.prev = null;
  saveUrl(params, fromHome);
  renderAll();

  const qs = new URLSearchParams({ date: params.date, nights: params.nights, adults: params.adults, stream: '1' });
  if (params.hotel) qs.set('hotel', params.hotel);
  else qs.set('area', params.area);
  if (params.childAges.length) qs.set('childAges', params.childAges.join(','));
  if (S.promo) qs.set('promo', S.promo.code);

  try {
    const r = await fetch(`api/search?${qs}`, { headers: { Accept: 'text/event-stream' }, signal: ctrl.signal });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      return fail(j.error || 'Търсенето не успя. Опитайте отново.');
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        onEvent(buf.slice(0, i));
        buf = buf.slice(i + 2);
      }
    }
    if (!S.done && S.ctrl === ctrl) fail('Връзката прекъсна. Опитайте отново.');
  } catch (e) {
    if (e.name !== 'AbortError') fail('Няма връзка. Проверете интернета и опитайте отново.');
    else if (S.ctrl === ctrl) setBusy(false);
  }
}

function onEvent(block) {
  let event = 'message';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('event: ')) event = line.slice(7);
    else if (line.startsWith('data: ')) data += line.slice(6);
  }
  if (!data) return;
  const d = JSON.parse(data);
  if (event === 'part') {
    for (const x of d.hotels) S.results.set(x.hotelId, x);
    if (S.target && S.target.hotel && !$('where').value && d.hotels[0]) {
      $('where').value = d.hotels[0].name;
      S.target.label = d.hotels[0].name;
      S.target.sub = `хотел в ${areaName(d.hotels[0].area)}`;
      syncWhere();
    }
    scheduleRender();
  } else if (event === 'done') {
    S.done = true;
    setBusy(false);
    S.incomplete = d.incomplete;
    if (S.promo && !d.promo) {
      S.promo = null; // кодът вече не важи – цените са без отстъпка
      renderPromo('Промо кодът вече не важи.');
    }
    renderAll();
  } else if (event === 'error') fail(d.error);
}

function fail(msg) {
  S.done = true;
  S.error = msg;
  setBusy(false);
  fill($('status'), h('p', { class: 'error' }, msg));
  if (S.view === 'hotel') renderHotelPage();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(() => {
    renderQueued = false;
    renderAll();
  }, 150);
}

// ---------- резултати: филтри вляво, подредба, карта ----------
const newFilters = () => ({ q: '', min: null, max: null, stars: new Set(), rating: 0, boards: new Set(), amen: new Set(), onlyAvailable: false });
const copyFilters = (f) => ({ ...f, stars: new Set(f.stars), boards: new Set(f.boards), amen: new Set(f.amen) });
// същите като в src/content/amenities.js (тестът го проверява)
const AMEN_LABEL = {
  beach: 'Собствен плаж', sea: 'На брега на морето', sand: 'Пясъчен плаж', pool: 'Открит басейн', indoor: 'Закрит басейн',
  slides: 'Водни пързалки', spa: 'СПА център', steam: 'Хамам и сауна', fitness: 'Фитнес', kids: 'Детски клуб',
  animation: 'Анимация', alacarte: 'Ресторанти а ла карт', wifi: 'Wi-Fi', tennis: 'Тенис корт', watersports: 'Водни спортове',
  golf: 'Голф', disco: 'Дискотека', adults: 'Само за възрастни', accessible: 'Стаи за хора с увреждания', parking: 'Паркинг',
};
const RATINGS = [[0, 'Всички'], [4.5, '4,5+ Отлична'], [4, '4+ Много добра'], [3.5, '3,5+ Добра']];
const SORTS = [['price', 'Цена: от ниска към висока'], ['price-desc', 'Цена: от висока към ниска'], ['rating', 'Оценка на гостите'], ['stars', 'Звезди']];
const BOARD_ORDER = ['UAI', 'AI', 'FB+', 'FB', 'HB+', 'HB', 'BB', 'RO'];
const PRICE_STEP = 50;
const hasGeo = (x) => x && x.lat != null && x.lon != null;
const bestOf = (x) => x.options.find((o) => o.available) || x.options[0];

// Хотелите след филтрите; skip – филтърът, който не се прилага (за броя до неговите опции)
function filtered(skip) {
  const f = S.f;
  const q = f.q.trim().toUpperCase();
  const out = [];
  for (const x of S.results.values()) {
    if (q && !x.name.toUpperCase().includes(q)) continue;
    if (skip !== 'stars' && f.stars.size && !f.stars.has(x.stars || 0)) continue;
    if (skip !== 'rating' && f.rating && !(x.rating >= f.rating)) continue;
    if (skip !== 'amen' && f.amen.size && ![...f.amen].every((k) => (x.amenityKeys || []).includes(k))) continue;
    const options = x.options.filter((o) => (skip === 'boards' || !f.boards.size || f.boards.has(o.board)) && (skip === 'avail' || !f.onlyAvailable || o.available));
    if (!options.length) continue;
    const best = options.find((o) => o.available) || options[0];
    if (skip !== 'price' && ((f.min != null && best.price < f.min) || (f.max != null && best.price > f.max))) continue;
    out.push({ ...x, options, from: best.price, fromBefore: best.priceBefore, fromAvailable: best.available });
  }
  return out;
}

function visibleHotels() {
  const by = {
    'price-desc': (a, b) => b.from - a.from,
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || a.from - b.from,
    stars: (a, b) => (b.stars || 0) - (a.stars || 0) || a.from - b.from,
  }[S.sort] || ((a, b) => a.from - b.from);
  return filtered().sort(by);
}

const activeFilters = () => {
  const f = S.f;
  return (f.q.trim() ? 1 : 0) + (f.min != null || f.max != null ? 1 : 0) + f.stars.size + (f.rating ? 1 : 0) + f.boards.size + f.amen.size + (f.onlyAvailable ? 1 : 0);
};
function setFilter(fn) {
  fn(S.f);
  S.shown = 20;
  renderAll();
}
function clearFilters() {
  S.f = newFilters();
  S.shown = 20;
  renderAll();
}

function renderAll() {
  const p = S.params;
  setMode();
  syncWhere();
  if (!p) return;
  if (!S.f) S.f = newFilters();
  document.body.classList.toggle('view-hotel', S.view === 'hotel');
  $('hotel').hidden = S.view !== 'hotel';
  $('home').hidden = true;
  if ($('seo')) $('seo').hidden = true;
  renderBanner();
  if (S.view === 'hotel') return renderHotelPage();
  const list = visibleHotels();
  const where = p.hotel ? $('where').value || 'хотела' : areaName(p.area);
  const when = `${day(p.date)} – ${day(addDays(p.date, p.nights))}, ${plural(p.nights, 'нощувка', 'нощувки')}, ${pax(p.adults, p.childAges.length)}`;

  // статус
  const st = [];
  if (!S.done) st.push(h('p', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), S.results.size ? `Проверяваме още… засега ${plural(S.results.size, 'хотел', 'хотела')} със свободни стаи` : `Проверяваме свободните стаи и цените при туроператорите – ${where}, ${when}`));
  else if (!S.results.size) st.push(noResults(where, when));
  else st.push(h('p', null, h('strong', null, where), ` · ${when}`));
  if (S.promo && S.results.size) st.push(h('p', { class: 'promo-on' }, `Промо код ${S.promo.code} (${S.promo.label}) е приложен – цените са с отстъпката.`));
  if (S.done && S.incomplete) st.push(h('p', { class: 'note' }, 'Част от цените не се заредиха. Опитайте отново след малко за пълен списък.'));
  if (S.flex && S.results.size) st.push(h('p', { class: 'note flex-note' }, 'Гъвкави дати: отворете хотел – там ще видите по-изгодните периоди до 3 дни по-рано или по-късно.'));
  fill($('status'), ...st);

  $('list').hidden = !S.results.size;
  if (!S.results.size) return;
  if (!S.dragging) renderSide(list); // докато се мести плъзгачът на цената, панелът не се пренарежда
  renderSortbar(list);
  renderList(list);
}

// Няма свободни: връщане към датите или към курорта – избраното остава
function noResults(where, when, area = '') {
  const again = () => {
    const r = readForm();
    if (r.params) search(r.params);
  };
  return h('div', { class: 'none' },
    h('h2', null, S.error ? 'Търсенето не успя' : `Няма свободни стаи – ${where}`),
    h('p', null, S.error ? S.error : `за ${when}. Опитайте с други дати или друг курорт; останалото от търсенето се запазва.`),
    h('div', { class: 'none-acts' },
      S.error ? h('button', { type: 'button', class: 'primary', onclick: again }, 'Опитай отново') : null,
      h('button', { type: 'button', class: S.error ? 'secondary' : 'primary', onclick: () => { $('dates-btn').focus(); openCal(); } }, 'Промени датите'),
      area
        ? h('button', { type: 'button', class: 'secondary', onclick: () => goArea(area) }, `Всички хотели в ${areaName(area)}`)
        : h('button', { type: 'button', class: 'secondary', onclick: () => { const w = $('where'); w.focus(); w.select(); } }, 'Друг курорт или хотел')));
}

function renderList(list) {
  const shown = list.slice(0, S.shown);
  fill($('results'), ...(list.length ? shown.map(hotelCard) : [h('div', { class: 'no-match' },
    h('p', null, 'Няма хотели с тези филтри.'),
    h('button', { type: 'button', class: 'secondary', onclick: clearFilters }, 'Изчисти филтрите'))]));
  fill($('more'),
    ...(list.length > S.shown ? [h('button', { class: 'secondary', onclick: () => { S.shown += 20; renderAll(); } }, `Покажи още (${list.length - S.shown})`)] : [])
  );
}

function renderSortbar(list) {
  const n = activeFilters();
  const total = S.results.size;
  fill($('sortbar'),
    h('div', { class: 'sb-count', 'aria-live': 'polite' }, list.length === total ? plural(total, 'хотел', 'хотела') : `${list.length} от ${plural(total, 'хотел', 'хотела')}`),
    h('div', { class: 'sb-actions' },
      h('button', { type: 'button', class: 'sb-btn only-narrow', 'aria-controls': 'filters', 'aria-expanded': String(document.body.classList.contains('side-open')), onclick: () => openSide('filters') }, 'Филтри', n ? h('span', { class: 'sb-n' }, n) : null),
      TCMap.enabled && list.some(hasGeo) ? h('button', { type: 'button', class: 'sb-btn only-narrow', onclick: () => openMap() }, 'Карта') : null,
      h('label', { class: 'sb-sort' }, h('span', null, 'Подреди по'),
        h('select', { onchange: (e) => { S.sort = e.target.value; S.shown = 20; renderAll(); } }, SORTS.map(([v, l]) => h('option', { value: v, selected: S.sort === v }, l))))));
}

// на телефона панелът с филтрите е отделен екран
// (същият панел и за страницата на курорта – id 'area-filters')
function openSide(id = 'filters') {
  const box = $(typeof id === 'string' ? id : 'filters');
  S.sideOpener = document.activeElement;
  S.sideId = box.id;
  box.classList.add('open');
  document.body.classList.add('side-open');
  document.querySelectorAll(`.sb-btn[aria-controls="${box.id}"]`).forEach((b) => b.setAttribute('aria-expanded', 'true'));
  const first = box.querySelector('input, button');
  if (first) first.focus({ preventScroll: true });
}
function closeSide() {
  const was = document.body.classList.contains('side-open');
  const id = S.sideId || 'filters';
  document.querySelectorAll('.side.open').forEach((x) => x.classList.remove('open'));
  document.body.classList.remove('side-open');
  document.querySelectorAll(`.sb-btn[aria-controls="${id}"]`).forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (!was) return;
  // обратно на бутона „Филтри“ (ако списъкът е прерисуван – на новия)
  const back = S.sideOpener && S.sideOpener.isConnected ? S.sideOpener : document.querySelector(`.sb-btn[aria-controls="${id}"]`);
  S.sideOpener = null;
  if (back && back.offsetParent) back.focus({ preventScroll: true });
}
document.addEventListener('keydown', (e) => {
  if (!document.body.classList.contains('side-open')) return;
  if (e.key === 'Escape') return closeSide();
  if (e.key !== 'Tab') return;
  // панелът е на целия екран – Tab не излиза от него
  const f = [...(document.querySelector('.side.open') || $('filters')).querySelectorAll('button, input, select, a[href]')].filter((x) => !x.disabled && x.offsetParent);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement);
  if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
});
// „Още курорти“ в горната лента: затваря се при клик извън него и с Escape
const closeMore = (keep) => document.querySelectorAll('details.topnav-more[open]').forEach((d) => d !== keep && (d.open = false));
document.addEventListener('click', (e) => closeMore(e.target.closest && e.target.closest('details.topnav-more')));
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMore(null));
window.addEventListener('pointerup', () => {
  if (!S.dragging) return;
  S.dragging = false;
  renderAll();
});

function renderSide(list) {
  const box = $('filters');
  const f = S.f;
  // резултатите идват на части и панелът се рисува наново – фокусът и курсорът остават
  const act = document.activeElement;
  const fk = act && box.contains(act) && act.dataset ? act.dataset.k : null;
  const caret = fk && typeof act.selectionStart === 'number' ? act.selectionStart : null;
  const sect = (title, ...kids) => h('section', { class: 'f-sec' }, h('h3', null, title), ...kids);
  const check = (k, checked, label, n, onchange) => h('label', { class: `f-check${n === 0 && !checked ? ' zero' : ''}` },
    h('input', { type: 'checkbox', checked, 'data-k': k, onchange }), h('span', null, label), n == null ? null : h('span', { class: 'n' }, n));
  const parts = [];

  // карта
  const geo = list.filter(hasGeo);
  if (TCMap.enabled && geo.length) {
    parts.push(h('div', { class: 'f-map' },
      mapEl('side', 'f-map-el', 'small', geo.map((x) => ({ id: x.hotelId, lat: x.lat, lon: x.lon, dot: true }))),
      h('button', { type: 'button', class: 'f-map-btn', onclick: () => openMap() }, 'Покажи на картата')));
  }

  // име
  parts.push(sect('Търсене по име', h('input', { type: 'search', class: 'f-name', placeholder: 'Име на хотела', value: f.q, 'data-k': 'q', 'aria-label': 'Търсене по име на хотела', oninput: (e) => { f.q = e.target.value; S.shown = 20; scheduleRender(); } })));

  // цена
  const pl = filtered('price').map((x) => x.from);
  if (pl.length > 1) {
    const lo = Math.floor(Math.min(...pl) / PRICE_STEP) * PRICE_STEP;
    const hi = Math.ceil(Math.max(...pl) / PRICE_STEP) * PRICE_STEP;
    if (hi > lo) {
      const label = (a, b) => `${money(a)} – ${money(b)}`;
      const rmin = h('input', { type: 'range', min: lo, max: hi, step: PRICE_STEP, value: Math.max(lo, f.min ?? lo), 'data-k': 'pmin', 'aria-label': 'Цена от' });
      const rmax = h('input', { type: 'range', min: lo, max: hi, step: PRICE_STEP, value: Math.min(hi, f.max ?? hi), 'data-k': 'pmax', 'aria-label': 'Цена до' });
      const out = h('div', { class: 'f-price-val' }, label(Number(rmin.value), Number(rmax.value)));
      const bar = h('div', { class: 'f-range-fill' });
      const paint = () => {
        bar.style.left = `${((rmin.value - lo) / (hi - lo)) * 100}%`;
        bar.style.right = `${100 - ((rmax.value - lo) / (hi - lo)) * 100}%`;
      };
      paint();
      const upd = (final) => (e) => {
        let a = Number(rmin.value);
        let b = Number(rmax.value);
        if (a > b) {
          if (e.target === rmin) rmin.value = a = b;
          else rmax.value = b = a;
        }
        f.min = a <= lo ? null : a;
        f.max = b >= hi ? null : b;
        out.textContent = label(a, b);
        paint();
        S.shown = 20;
        if (final) {
          S.dragging = false;
          renderAll();
        } else {
          const l = visibleHotels();
          renderSortbar(l);
          renderList(l);
        }
      };
      for (const r of [rmin, rmax]) {
        r.addEventListener('input', upd(false));
        r.addEventListener('change', upd(true));
        r.addEventListener('pointerdown', () => (S.dragging = true));
      }
      parts.push(sect('Цена за престоя', out, h('div', { class: 'f-range' }, h('div', { class: 'f-range-track' }, bar), rmin, rmax)));
    }
  }

  // изхранване
  const bl = filtered('boards');
  const boards = new Map();
  for (const x of S.results.values()) for (const o of x.options) if (!boards.has(o.board)) boards.set(o.board, o.boardGroupLabel || o.boardLabel);
  if (boards.size > 1 || f.boards.size) {
    const sorted = [...boards].sort((a, b) => ((BOARD_ORDER.indexOf(a[0]) + 99) % 99) - ((BOARD_ORDER.indexOf(b[0]) + 99) % 99));
    parts.push(sect('Изхранване', sorted.map(([v, l]) => check(`b-${v}`, f.boards.has(v), l, bl.filter((x) => x.options.some((o) => o.board === v)).length,
      () => setFilter((ff) => (ff.boards.has(v) ? ff.boards.delete(v) : ff.boards.add(v)))))));
  }

  // оценка на гостите (от нашия сайт, от 5)
  const rl = filtered('rating');
  if ([...S.results.values()].some((x) => x.rating)) {
    parts.push(sect('Оценка на гостите', h('div', { role: 'radiogroup', 'aria-label': 'Оценка на гостите' }, RATINGS.map(([v, l]) => h('label', { class: 'f-check' },
      h('input', { type: 'radio', name: 'f-rating', checked: f.rating === v, 'data-k': `r${v}`, onchange: () => setFilter((ff) => (ff.rating = v)) }),
      h('span', null, l), h('span', { class: 'n' }, v ? rl.filter((x) => x.rating >= v).length : rl.length))))));
  }

  // звезди
  const sl = filtered('stars');
  const starVals = [5, 4, 3, 2, 1].filter((v) => f.stars.has(v) || [...S.results.values()].some((x) => x.stars === v));
  if (starVals.length > 1 || f.stars.size) {
    parts.push(sect('Звезди', h('div', { class: 'f-stars' }, starVals.map((v) => h('button', {
      type: 'button', class: `f-star${f.stars.has(v) ? ' on' : ''}`, 'aria-pressed': String(f.stars.has(v)), 'data-k': `s${v}`, 'aria-label': `${v} звезди`,
      onclick: () => setFilter((ff) => (ff.stars.has(v) ? ff.stars.delete(v) : ff.stars.add(v))),
    }, `${v} ★`, h('small', null, sl.filter((x) => x.stars === v).length))))));
  }

  // удобства (от описанието на сайта)
  const al = filtered('amen');
  const amen = new Map();
  for (const x of S.results.values()) for (const k of x.amenityKeys || []) if (AMEN_LABEL[k]) amen.set(k, 0);
  for (const x of al) {
    const keys = x.amenityKeys || [];
    if (![...f.amen].every((k) => keys.includes(k))) continue;
    for (const k of keys) if (amen.has(k)) amen.set(k, amen.get(k) + 1);
  }
  if (amen.size) {
    const order = [...amen].sort((a, b) => b[1] - a[1] || AMEN_LABEL[a[0]].localeCompare(AMEN_LABEL[b[0]]));
    const showAll = S.amenMore || order.length <= 8;
    const shown = showAll ? order : order.slice(0, 8).concat(order.slice(8).filter(([k]) => f.amen.has(k)));
    parts.push(sect('Удобства', shown.map(([k, n]) => check(`a-${k}`, f.amen.has(k), AMEN_LABEL[k], n, () => setFilter((ff) => (ff.amen.has(k) ? ff.amen.delete(k) : ff.amen.add(k))))),
      order.length > 8 ? h('button', { type: 'button', class: 'link f-more', 'data-k': 'amore', onclick: () => { S.amenMore = !S.amenMore; renderAll(); } }, S.amenMore ? 'По-малко' : `Още ${order.length - 8}`) : null));
  }

  // наличност
  const vl = filtered('avail');
  parts.push(sect('Наличност', check('avail', f.onlyAvailable, 'Само с потвърдени места', vl.filter((x) => x.options.some((o) => o.available)).length,
    () => setFilter((ff) => (ff.onlyAvailable = !ff.onlyAvailable)))));

  const n = activeFilters();
  fill(box,
    h('div', { class: 'f-head' }, h('h2', null, 'Филтри'),
      n ? h('button', { type: 'button', class: 'link', 'data-k': 'clear', onclick: clearFilters }, 'Изчисти') : null,
      h('button', { type: 'button', class: 'f-close only-narrow', 'aria-label': 'Затвори филтрите', onclick: closeSide }, '×')),
    ...parts,
    h('div', { class: 'f-done only-narrow' }, h('button', { type: 'button', class: 'primary', onclick: () => { closeSide(); window.scrollTo({ top: $('list').offsetTop - 10 }); } }, `Покажи ${plural(list.length, 'хотел', 'хотела')}`)));
  if (fk) {
    const e = box.querySelector(`[data-k="${CSS.escape(fk)}"]`);
    if (e) {
      e.focus({ preventScroll: true });
      if (caret != null && e.setSelectionRange) {
        try {
          e.setSelectionRange(caret, caret);
        } catch {
          /* полето не поддържа курсор */
        }
      }
    }
  }
}

// ---------- карти ----------
// Картата се пази между прерисуванията (иначе се зарежда наново и губи мащаба): key -> { el, map, sig }
const maps = new Map();
function mapEl(key, cls, mode, points, opts = {}) {
  const sig = JSON.stringify(points.map((p) => [p.id, p.lat, p.lon, p.label || '']));
  let m = maps.get(key);
  if (!m) {
    const el = h('div', { class: cls, 'aria-label': opts.label || 'Карта' });
    m = { el, map: TCMap.create(el, { points, mode, onPick: opts.onPick, maxFit: opts.maxFit }), sig };
    maps.set(key, m);
    if (maps.size > 8) {
      const [k0, old] = maps.entries().next().value;
      old.map.destroy();
      maps.delete(k0);
    }
  } else if (m.sig !== sig) {
    m.map.setPoints(points);
    m.sig = sig;
  }
  return m.el;
}
const gmaps = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;

// Голямата карта: всички хотели от списъка с цените им, или само един (от страницата на хотела)
function openMap(only) {
  const dlg = $('mapdlg');
  const list = only ? [only] : visibleHotels();
  const pts = list.filter(hasGeo);
  if (!TCMap.enabled || !pts.length) return;
  const card = h('div', { class: 'md-card', hidden: true });
  const el = h('div', { class: 'md-map', 'aria-label': only ? `Карта – ${only.name}` : 'Карта на хотелите' });
  const missing = list.length - pts.length;
  fill(dlg,
    h('div', { class: 'md-head' },
      h('div', null,
        h('strong', null, only ? only.name : `${areaName(S.params.area || '')} · ${plural(pts.length, 'хотел', 'хотела')} на картата`),
        !only && missing ? h('small', { class: 'muted' }, ` · ${missing} без отбелязано място`) : null,
        only ? h('a', { class: 'md-gm', href: gmaps(only.lat, only.lon), target: '_blank', rel: 'noopener' }, 'Google Maps ↗') : null),
      h('button', { type: 'button', class: 'close', 'aria-label': 'Затвори картата', onclick: () => dlg.close() }, '×')),
    el,
    card);
  dlg.showModal();
  const show = (id) => {
    const x = list.find((y) => y.hotelId === id);
    if (!x || only) return;
    const b = x.from != null ? { price: x.from, priceBefore: x.fromBefore, currency: x.currency } : bestOf(x);
    card.hidden = false;
    fill(card,
      x.image ? h('img', { src: x.image, alt: '' }) : null,
      h('div', { class: 'md-info' },
        h('strong', null, x.name, x.stars ? h('span', { class: 'stars' }, ' ', '★'.repeat(x.stars)) : null),
        h('div', { class: 'area' }, areaName(x.area), x.rating ? ` · ★ ${x.rating.toFixed(1)}` : ''),
        h('div', { class: 'md-price' }, h('small', null, 'от '), h('strong', null, priceNode(b.price, b.priceBefore, b.currency)))),
      h('button', { type: 'button', class: 'primary', onclick: () => { dlg.close(); openHotel(x); } }, 'Виж хотела'));
  };
  const m = TCMap.create(el, {
    mode: 'full',
    maxFit: only ? 15 : 14,
    points: pts.map((x) => ({ id: x.hotelId, lat: x.lat, lon: x.lon, title: x.name, label: x.from != null ? money(x.from, x.currency) : '' })),
    onPick: show,
  });
  dlg.addEventListener('close', () => m.destroy(), { once: true });
  el.focus({ preventScroll: true });
}

function hotelCard(x) {
  const opts = x.options.slice(0, 3);
  const open = () => openHotel(x);
  return h('article', { class: `hotel${x.image ? ' with-photo' : ''}`, 'data-h': x.hotelId },
    x.image ? h('button', { class: 'photo', type: 'button', 'aria-label': `${x.name} – виж хотела`, onclick: open },
      h('img', { src: x.image, alt: '', loading: 'lazy', decoding: 'async' }),
      x.promotion ? h('span', { class: 'ribbon' }, x.promotion.badge || 'Промоция') : null,
      x.photos > 1 ? h('span', { class: 'count' }, `${x.photos} снимки`) : null) : null,
    h('div', { class: 'body' },
    h('header', null,
      h('div', null,
        h('h3', null, h('button', { type: 'button', class: 'hname', onclick: open }, niceName(x.name)), x.stars ? h('span', { class: 'stars', 'aria-label': `${x.stars} звезди` }, ' ', '★'.repeat(x.stars)) : null),
        h('div', { class: 'area' }, areaName(x.area),
          x.rating ? h('span', { class: 'rating', title: `${x.reviews} отзива` }, ` · ★ ${x.rating.toFixed(1)}`, h('small', null, ` (${x.reviews})`)) : null),
        x.promotion ? h('div', { class: 'promo-line' }, x.promotion.title) : null,
        x.amenities && x.amenities.length ? amenList(x.amenities, 'amen') : null),
      h('div', { class: 'from' }, h('small', null, 'от'), h('strong', null, priceNode(x.from, x.fromBefore, x.currency)), h('small', null, `за ${plural(S.params.nights, 'нощувка', 'нощувки')}`))),
    h('ul', { class: 'options' }, opts.map((o) => h('li', null,
      h('div', { class: 'room' },
        h('span', null, o.room || o.roomGroup),
        h('span', { class: 'tags' },
          h('span', { class: 'board' }, o.boardLabel),
          o.eb ? h('span', { class: 'tag eb' }, `ранно записване −${o.eb}%`) : null,
          o.available ? null : h('span', { class: 'tag rq' }, 'по запитване'))),
      h('div', { class: 'price' }, priceNode(o.price, o.priceBefore, o.currency)),
      h('button', { class: 'primary small', onclick: () => openBooking(x, o) }, 'Резервирай')))),
    h('button', { class: 'see-hotel', type: 'button', onclick: open }, x.options.length > 3 ? `Виж хотела и всички ${x.options.length} варианта →` : 'Виж хотела →')));
}

// ---------- страницата на хотела ----------
function hotelInfo(id) {
  if (!infoCache.has(id)) {
    infoCache.set(id, fetch(`api/hotel/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        infoData.set(id, d);
        if (S.view === 'hotel' && S.hotelId === id) renderHotelPage();
        return d;
      }));
  }
  return infoCache.get(id);
}

function hotelUrl(id) {
  const p = S.params;
  const qs = new URLSearchParams({ hotel: id, date: p.date, nights: p.nights, adults: p.adults });
  if (p.childAges.length) qs.set('childAges', p.childAges.join(','));
  if (S.promo) qs.set('promo', S.promo.code);
  return `?${qs}`;
}

// Страницата на хотела без дати (от началната страница, от връзка ?hotel=H): снимки, описание, карта и „Изберете дати“
function openHotelInfo(id, name, { push = true, url = '' } = {}) {
  if (S.ctrl) S.ctrl.abort();
  Object.assign(S, { params: { hotel: id, date: null, nights: 7, adults: S.adults, childAges: S.childAges }, results: new Map(), done: true, incomplete: false, error: '', view: 'hotel', hotelId: id, prev: null, f: newFilters() });
  S.roomSel.clear();
  S.target = { hotel: id, label: name || '' };
  if (name) $('where').value = name;
  if (push) history.pushState({ v: 'hotel' }, '', url || `?hotel=${encodeURIComponent(id)}`);
  renderAll();
  window.scrollTo(0, 0);
  if (push) focusTitle();
}

// Обратно към началната страница
function showHome() {
  if (S.ctrl) S.ctrl.abort();
  Object.assign(S, { params: null, view: 'list', hotelId: null, results: new Map() });
  document.body.classList.remove('view-hotel');
  $('hotel').hidden = true;
  $('list').hidden = true;
  fill($('status'));
  if ($('seo')) $('seo').hidden = false;
  setMode();
  setBusy(false);
  renderBanner();
  renderHome();
  renderCover();
}

// Изберете дати: нагоре към търсачката и календара
function askDates() {
  window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  openCal();
}

// От списъка към хотела – без ново търсене (цените вече са тук)
function openHotel(x, { push = true } = {}) {
  if (S.view === 'list') {
    S.prev = { params: S.params, results: S.results, done: S.done, incomplete: S.incomplete, shown: S.shown, f: copyFilters(S.f), sort: S.sort, scroll: window.scrollY, target: S.target, where: $('where').value, promo: S.promo ? S.promo.code : '' };
  }
  S.view = 'hotel';
  S.hotelId = x.hotelId;
  // търсенето вече е за този хотел (ново търсене оттук – промо код, дати – остава на страницата му)
  const { area, ...rest } = S.params;
  S.params = { ...rest, hotel: x.hotelId };
  S.roomSel.clear();
  S.target = { hotel: x.hotelId, label: x.name };
  $('where').value = x.name;
  if (push) history.pushState({ v: 'hotel' }, '', hotelUrl(x.hotelId));
  renderAll();
  window.scrollTo(0, 0);
  focusTitle();
}

// Нова „страница“ без презареждане: фокусът – на заглавието ѝ (иначе остава на изчезналия бутон)
function focusTitle() {
  const t = $('hotel').querySelector('h1');
  if (!t) return;
  t.tabIndex = -1;
  t.focus({ preventScroll: true });
}

// Обратно към списъка – запазения, ако е за същите дати и хора; иначе ново търсене по курорта
function backToList() {
  const from = S.hotelId;
  const x = S.results.get(S.hotelId);
  const p = S.params;
  if (!p.date) {
    // страницата е без дати – към началната страница с избран курорт и календара
    const info = infoData.get(S.hotelId);
    const area = (x && x.area) || (info && info.area);
    // страницата на курорта – с всички хотели в него
    location.assign(area ? `kurort/${area.toLowerCase().replace(/[^a-z0-9]+/g, '-')}/` : './');
    return;
  }
  // запазеният списък – само ако е за същите дати, хора и промо код (иначе цените в него са други)
  const same = S.prev && ['date', 'nights', 'adults'].every((k) => S.prev.params[k] === p[k]) && S.prev.params.childAges.join() === p.childAges.join() && S.prev.promo === (S.promo ? S.promo.code : '');
  if (same) {
    Object.assign(S, { params: S.prev.params, results: S.prev.results, done: S.prev.done, incomplete: S.prev.incomplete, shown: S.prev.shown, f: copyFilters(S.prev.f), sort: S.prev.sort, target: S.prev.target, view: 'list', hotelId: null });
    $('where').value = S.prev.where;
    const y = S.prev.scroll;
    saveUrl(S.params);
    renderAll();
    window.scrollTo(0, y);
    // фокусът – на хотела, от който се връщаме
    const card = document.querySelector(`article.hotel[data-h="${from}"] .hname`);
    if (card) card.focus({ preventScroll: true });
    return;
  }
  const area = (S.prev && S.prev.params.area) || (x && x.area);
  if (!area) return;
  S.target = { area };
  $('where').value = areaName(area);
  const { hotel, ...rest } = p;
  search({ ...rest, area });
}

window.addEventListener('popstate', () => {
  const q = new URLSearchParams(location.search);
  const hotel = q.get('hotel');
  if (!hotel && S.view === 'hotel' && S.prev) return backToList();
  if (hotel && S.view === 'list' && S.results.has(hotel)) return openHotel(S.results.get(hotel), { push: false });
  loadUrl();
});

// Карта = една и съща стая (roomKey – по характеристики, не по името при оператора);
// изхранванията ѝ – като избор с радио бутони, цената се сменя
// ---------- гъвкави дати ----------
function setFlex(on) {
  S.flex = on;
  renderDatesText();
  if (S.params && S.params.date) saveUrl(S.params);
  if (S.view === 'hotel' && S.params && S.params.date) renderHotelPage();
  else if (S.params && S.params.date) renderAll();
}

const flexKey = (p) => [S.hotelId, p.date, p.nights, p.adults, p.childAges.join(','), S.promo ? S.promo.code : ''].join('|');

// съседните дати за отворения хотел – веднъж за дати/гости/промо код
function ensureFlex() {
  const p = S.params;
  if (!S.flex || S.view !== 'hotel' || !p || !p.date || !S.hotelId) return;
  const key = flexKey(p);
  if (S.flexRes && S.flexRes.key === key) return;
  if (S.flexCtrl) S.flexCtrl.abort();
  const ctrl = (S.flexCtrl = new AbortController());
  S.flexRes = { key, loading: true };
  const qs = new URLSearchParams({ hotel: S.hotelId, date: p.date, nights: p.nights, adults: p.adults });
  if (p.childAges.length) qs.set('childAges', p.childAges.join(','));
  if (S.promo) qs.set('promo', S.promo.code);
  const done = (res) => {
    if (S.flexCtrl !== ctrl) return;
    S.flexRes = { key, ...res };
    if (S.view === 'hotel') renderHotelPage();
  };
  fetch(`api/flex?${qs}`, { signal: ctrl.signal })
    .then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'flex');
      done({ data: j });
    })
    .catch((e) => e.name !== 'AbortError' && done({ error: true }));
}

// избран период от „Гъвкави дати“ – ново търсене за него (при всички туроператори)
function pickFlex(q) {
  S.checkIn = q.date;
  S.checkOut = q.checkOut;
  renderDatesText();
  const r = readForm();
  if (!r.params) return;
  search(r.params);
  const rooms = $('h-rooms');
  if (rooms) rooms.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// x – хотелът за избраните дати (null – няма свободни стаи)
function flexBlock(x) {
  const p = S.params;
  const r = S.flexRes;
  if (!S.flex || !p || !p.date || !r || r.key !== flexKey(p)) return null;
  const box = (...kids) => h('section', { class: 'flex-box', 'aria-live': 'polite' },
    h('div', { class: 'flex-head' }, h('h3', null, 'Гъвкави дати'),
      h('span', { class: 'muted' }, `до 3 дни по-рано или по-късно · ${plural(p.nights, 'нощувка', 'нощувки')} · ${pax(p.adults, p.childAges.length)} · 1 стая`)),
    ...kids);
  if (r.loading || !S.done) return box(h('p', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Проверяваме съседните дати…'));
  if (r.error) return box(h('p', { class: 'note' }, 'Не успяхме да проверим съседните дати. Опитайте отново след малко.'));
  if (r.data.unsupported) return box(h('p', { class: 'muted' }, 'За този хотел не можем да проверим съседните дати автоматично. Пишете ни и ще ги проверим.'));

  const base = x ? x.options.find((o) => o.available) : null;
  const basePrice = base ? base.price : null;
  const ok = r.data.periods.filter((q) => q.status === 'ok');
  const cheaper = ok.filter((q) => basePrice == null || q.price < basePrice).sort((a, b) => a.price - b.price).slice(0, 3);
  const lead = cheaper.length
    ? h('p', { class: 'flex-lead' }, basePrice == null ? 'Свободни стаи в съседни дати:' : `${cheaper.length === 1 ? 'По-изгоден период' : 'По-изгодни периоди'} от вашите дати (${money(basePrice, base.currency)}):`)
    : basePrice != null && ok.length ? h('p', { class: 'flex-lead' }, 'Вашите дати са с най-ниската цена от проверените периоди.')
    : !ok.length ? h('p', { class: 'flex-lead' }, 'Не намерихме свободни стаи и в съседните дати.') : null;
  const cards = cheaper.length ? h('div', { class: 'flex-cards' }, cheaper.map((q) => h('button', { type: 'button', class: 'flex-card', onclick: () => pickFlex(q), 'aria-label': `${stayText(q.date, q.checkOut)}, общо ${money(q.price, q.currency)} – избери тези дати` },
    h('span', { class: 'fc-dates' }, stayText(q.date, q.checkOut)),
    h('strong', { class: 'fc-price' }, money(q.price, q.currency), h('small', null, ' общо')),
    basePrice != null ? h('span', { class: 'fc-save' }, `с ${money(basePrice - q.price, q.currency)} по-малко`) : null,
    q.board ? h('span', { class: 'fc-meta' }, q.board) : null,
    h('span', { class: 'fc-go' }, 'Избери тези дати →')))) : null;

  // всички проверени периоди – с общата цена
  const rows = [...r.data.periods, { date: p.date, checkOut: addDays(p.date, p.nights), status: base ? 'ok' : 'none', price: basePrice, currency: base && base.currency, mine: true }]
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const val = (q) => (q.status === 'ok' ? money(q.price, q.currency) : q.status === 'none' ? 'няма свободни стаи' : 'не успяхме да проверим');
  const table = h('details', { class: 'flex-all', open: !cheaper.length && ok.length > 0 },
    h('summary', null, `Всички проверени периоди (${rows.length})`),
    h('ul', null, rows.map((q) => h('li', { class: `${q.mine ? 'mine ' : ''}fa-${q.status}` },
      h('span', null, stayText(q.date, q.checkOut), q.mine ? h('small', null, ' · вашите дати') : null),
      q.mine || q.status !== 'ok' ? h('span', { class: 'fa-val' }, val(q)) : h('button', { type: 'button', class: 'link fa-val', onclick: () => pickFlex(q) }, val(q))))));
  return box(lead, cards, table,
    h('p', { class: 'muted small flex-foot' }, 'Цената е общо за престоя – най-ниската свободна стая. За другите дати проверяваме при част от туроператорите; щом изберете период, търсим при всички.'));
}

function roomGroups(options) {
  const m = new Map();
  for (const o of options) {
    const k = o.roomKey || o.room;
    if (!m.has(k)) m.set(k, { room: o.room, opts: [] });
    m.get(k).opts.push(o);
  }
  return [...m.values()].map((g) => ({ ...g, opts: g.opts.sort((a, b) => a.price - b.price) })).sort((a, b) => a.opts[0].price - b.opts[0].price);
}

const firstSentence = (t) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^.{20,220}?[.!?](\s|$)/);
  return m ? m[0].trim() : s.slice(0, 200);
};

function renderHotelPage() {
  const id = S.hotelId;
  const x = S.results.get(id);
  const p = S.params;
  const box = $('hotel');
  hotelInfo(id); // снимките и описанието – щом дойдат, страницата се рисува пак
  ensureFlex();
  const info = infoData.get(id);

  const name = (x && x.name) || (info && info.name) || (S.target && S.target.label) || '';
  const stars = (x && x.stars) || (info && info.stars) || 0;
  const area = (x && x.area) || (info && info.area) || '';
  const photos = info && info.photos && info.photos.length ? info.photos : x && x.image ? [{ big: x.image, thumb: x.image }] : [];
  const sections = (info && info.sections) || [];
  const rating = (x && x.rating) || (info && info.rating);
  const reviews = (x && x.reviews) || (info && info.reviews) || 0;
  const siteUrl = (x && x.siteUrl) || (info && info.siteUrl);
  const groups = x ? roomGroups(x.options) : [];
  const best = x ? x.options.find((o) => o.available) || x.options[0] : null;
  const dated = Boolean(p.date); // без дати – страницата е само с описанието и „Изберете дати“
  const when = dated ? `${day(p.date)} – ${day(addDays(p.date, p.nights))} · ${plural(p.nights, 'нощувка', 'нощувки')} · ${pax(p.adults, p.childAges.length)}` : '';
  const promotion = (x && x.promotion) || (info && info.promotion);
  if (name && !$('where').value) $('where').value = name;
  const go = (sel) => () => box.querySelector(sel).scrollIntoView({ behavior: 'smooth', block: 'start' });
  const boards = x ? [...new Set(x.options.map((o) => o.boardLabel))] : [];
  const sec = (re) => sections.find((s) => re.test(s.title));
  // къде е хотелът: от страницата му (api/hotel) или от резултатите
  const lat = info && info.lat != null ? info.lat : x && x.lat;
  const lon = info && info.lon != null ? info.lon : x && x.lon;
  const geo = TCMap.enabled && lat != null && lon != null ? { hotelId: id, name, lat, lon } : null;
  const bigMap = () => openMap(geo);

  const mosaic = photos.length
    ? h('div', { class: `mosaic n${Math.min(photos.length, 5)}` },
        photos.slice(0, 5).map((ph, i) => h('button', { type: 'button', class: `m${i}`, 'aria-label': `Снимка ${i + 1}`, onclick: () => openGallery(name, photos, i) },
          h('img', { src: i === 0 ? ph.big : ph.thumb, alt: i === 0 ? name : '', loading: i === 0 ? 'eager' : 'lazy' }))),
        photos.length > 1 ? h('button', { type: 'button', class: 'all-photos', onclick: () => openGallery(name, photos, 0) }, `Всички снимки (${photos.length})`) : null)
    : null;

  const roomsBody = [];
  if (!dated) {
    roomsBody.push(h('div', { class: 'pick-dates' },
      h('p', null, 'Изберете дати и гости, за да видим свободните стаи и най-добрите цени при туроператорите.'),
      h('button', { type: 'button', class: 'primary', onclick: askDates }, 'Изберете дати')));
  } else if (!x && !S.done) roomsBody.push(h('p', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Търсим свободни стаи и най-добрите цени…'));
  else if (!x) {
    if (dealNote(id, null)) roomsBody.push(dealNote(id, null));
    roomsBody.push(noResults(niceName(name), when.replace(/ · /g, ', '), area));
    roomsBody.push(flexBlock(null));
  }
  else {
    if (!S.done) roomsBody.push(h('p', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Търсим още цени…'));
    if (S.done && S.incomplete) roomsBody.push(h('p', { class: 'note' }, 'Част от цените не се заредиха. Опитайте отново след малко.'));
    if (S.done && dealNote(id, x)) roomsBody.push(dealNote(id, x));
    roomsBody.push(flexBlock(x));
    roomsBody.push(h('div', { class: 'rooms' }, groups.map((g) => roomCard(x, g))));
  }

  // снимките идват по-късно и страницата се рисува пак – ако фокусът е на заглавието, остава там
  const titleFocus = document.activeElement && document.activeElement.tagName === 'H1' && box.contains(document.activeElement);
  fill(box,
    h('nav', { class: 'crumbs' },
      area ? h('button', { type: 'button', class: 'link back', onclick: () => (S.prev && history.state && history.state.v === 'hotel' ? history.back() : backToList()) }, `← Всички хотели в ${areaName(area)}`) : null),
    mosaic,
    h('div', { class: 'h-tabs', role: 'navigation', 'aria-label': 'Раздели' },
      [['#h-overview', 'Общ преглед'], ['#h-rooms', 'Стаи'], ['#h-about', 'За хотела'], ['#h-location', 'Местоположение'], ['#h-policies', 'Условия']].map(([sel, label]) => h('button', { type: 'button', onclick: go(sel) }, label))),
    h('section', { id: 'h-overview', class: 'h-overview' },
      h('div', null,
        h('h1', null, niceName(name) || 'Хотел', stars ? h('span', { class: 'stars', 'aria-label': `${stars} звезди` }, ' ', '★'.repeat(stars)) : null),
        h('div', { class: 'area' }, `${areaName(area)}, Турция`),
        rating ? h('div', { class: 'score' }, h('span', { class: 'score-badge' }, rating.toFixed(1)), h('span', null, h('strong', null, rating >= 4.5 ? 'Отличен' : rating >= 4 ? 'Много добър' : 'Добър'), h('small', { class: 'muted' }, ` · ${plural(reviews, 'отзив', 'отзива')} на нашия сайт`))) : null,
        h('ul', { class: 'highlights' },
          boards.length ? h('li', null, h('strong', null, 'Изхранване: '), boards.join(', ')) : null,
          sec(/Плаж/i) ? h('li', null, h('strong', null, 'Плаж: '), firstSentence(sec(/Плаж/i).text)) : null,
          sec(/Разположение/i) ? h('li', null, h('strong', null, 'Разположение: '), firstSentence(sec(/Разположение/i).text)) : null),
        geo ? h('div', { class: 'h-mini' },
          h('button', { type: 'button', class: 'h-mini-btn', 'aria-label': 'Виж хотела на картата', onclick: bigMap }, mapEl(`mini:${id}`, 'h-mini-map', 'small', [{ id, lat, lon }], { maxFit: 12 })),
          h('div', null, h('strong', null, `${areaName(area)}, Турция`), h('button', { type: 'button', class: 'link', onclick: bigMap }, 'Виж на картата'))) : null,
        amenitiesBlock(info)),
      h('aside', { class: 'price-box' },
        promotion ? h('div', { class: 'h-promo' }, promotion.badge ? h('span', { class: 'ribbon' }, promotion.badge) : null, h('strong', null, promotion.title),
          promotion.code ? h('span', { class: 'code-chip' }, `Код ${promotion.code}`) : null) : null,
        !dated ? [h('small', { class: 'muted' }, 'Цената зависи от датите и гостите'), h('button', { type: 'button', class: 'primary', onclick: askDates }, 'Изберете дати')] :
        best ? [h('small', { class: 'muted' }, 'от'), h('div', { class: 'big' }, priceNode(best.price, best.priceBefore, best.currency)), h('small', { class: 'muted' }, `общо за ${plural(p.nights, 'нощувка', 'нощувки')}, ${pax(p.adults, p.childAges.length)}`),
          S.promo && best.priceBefore ? h('span', { class: 'tag promo' }, `промо код ${S.promo.code} ${S.promo.label}`) : null]
          : h('small', { class: 'muted' }, S.done ? 'Няма свободни стаи за тези дати' : 'Търсим цени…'),
        dated ? h('button', { type: 'button', class: 'primary', onclick: go('#h-rooms') }, 'Изберете стая') : null)),
    h('section', { id: 'h-rooms', class: 'h-section' },
      h('div', { class: 'h-head' }, h('h2', null, 'Изберете стая'),
        dated ? h('div', { class: 'when' }, when, h('button', { type: 'button', class: 'link', onclick: askDates }, 'Промени')) : null),
      roomsBody),
    h('section', { id: 'h-about', class: 'h-section' },
      h('h2', null, 'За хотела'),
      sections.length ? h('dl', { class: 'about' }, sections.map((s2) => [h('dt', null, s2.title), h('dd', null, s2.text)])) : h('p', { class: 'muted' }, info === undefined ? 'Зареждане…' : 'Още няма описание.'),
      info && info.source ? h('p', { class: 'muted small src-note' }, 'По информация от ', h('a', { href: info.source, target: '_blank', rel: 'noopener' }, 'официалния сайт на хотела'), '. Услугите и часовете може да се променят – уточняваме ги при потвърждението.')
        : info && info.basis === 'concept' ? h('p', { class: 'muted small src-note' }, `По информация от хотела${info.year ? ` (концепция за ${info.year} г.)` : ''}. Услугите и часовете може да се променят – уточняваме ги при потвърждението.`) : null,
      siteUrl ? h('p', null, h('a', { href: siteUrl, target: '_blank', rel: 'noopener' }, 'Виж хотела на сайта на Tours Club ↗')) : null),
    h('section', { id: 'h-location', class: 'h-section' },
      h('h2', null, 'Местоположение'),
      h('p', null, `${areaName(area)}, Турция`),
      geo ? [
        mapEl(`loc:${id}`, 'h-map', 'embed', [{ id, lat, lon, title: name }], { label: `Карта – ${name}`, maxFit: 15 }),
        h('p', { class: 'h-map-links' },
          h('button', { type: 'button', class: 'link', onclick: bigMap }, 'Голяма карта'),
          h('a', { href: gmaps(lat, lon), target: '_blank', rel: 'noopener' }, 'Отвори в Google Maps ↗')),
      ] : info !== undefined ? h('p', { class: 'muted' }, 'Точното място на хотела още не е отбелязано на картата.') : null),
    h('section', { id: 'h-policies', class: 'h-section' },
      h('h2', null, 'Условия'),
      h('ul', { class: 'policies' },
        h('li', null, 'Цената е за целия престой в една стая за избраните гости. Отстъпката за ранно записване вече е включена.'),
        h('li', null, 'Заявката не е плащане. Проверяваме наличността при хотела и се свързваме с вас до края на работния ден.'),
        h('li', null, 'Стаите „по запитване“ се потвърждават допълнително.'),
        h('li', null, 'Имената на гостите трябва да са както в паспорта.'))));
  if (titleFocus) focusTitle();
}

// Удобствата от описанието: първите 8, „Всички удобства“ разгъва
function amenitiesBlock(info) {
  const list = (info && info.amenities) || [];
  if (!list.length) return null;
  const all = S.amenAll === S.hotelId;
  return h('div', { class: 'amenities' },
    h('h2', null, 'Удобства'),
    amenList(all ? list : list.slice(0, 8), 'amen-grid'),
    list.length > 8 ? h('button', { type: 'button', class: 'link', onclick: () => { S.amenAll = all ? null : S.hotelId; renderHotelPage(); } }, all ? 'По-малко' : `Всички удобства (${list.length})`) : null,
    h('p', { class: 'muted amen-note' }, 'По описанието на хотела. Някои услуги може да са платени или сезонни.'));
}

function roomCard(x, g) {
  const key = S.roomSel.get(g.opts[0].roomKey || g.room);
  const sel = g.opts.find((o) => o.offerKey === key) || g.opts.find((o) => o.available) || g.opts[0];
  const base = g.opts[0].price;
  const nm = `r-${sel.roomKey || g.room}`;
  return h('article', { class: 'room-card' },
    h('h3', null, g.room),
    h('ul', { class: 'facts' }, h('li', null, `За ${pax(S.params.adults, S.params.childAges.length)}`)),
    h('fieldset', { class: 'boards' },
      h('legend', null, 'Изхранване'),
      g.opts.map((o) => h('label', { class: o === sel ? 'on' : '' },
        h('input', { type: 'radio', name: nm, checked: o === sel, onchange: () => { S.roomSel.set(o.roomKey || g.room, o.offerKey); renderHotelPage(); } }),
        h('span', null, o.boardLabel, o.available ? null : h('small', { class: 'rq-text' }, ' · по запитване')),
        h('span', { class: 'diff' }, o === g.opts[0] ? money(o.price, o.currency) : `+${money(o.price - base, o.currency)}`)))),
    h('div', { class: 'tags' },
      sel.eb ? h('span', { class: 'tag eb' }, `ранно записване −${sel.eb}%`) : null,
      sel.priceBefore && S.promo ? h('span', { class: 'tag promo' }, `промо ${S.promo.label}`) : null,
      sel.available ? h('span', { class: 'tag ok' }, 'потвърдени места') : h('span', { class: 'tag rq' }, 'по запитване')),
    h('div', { class: 'room-foot' },
      h('div', null, h('div', { class: 'big' }, priceNode(sel.price, sel.priceBefore, sel.currency)), h('small', { class: 'muted' }, `общо за ${plural(S.params.nights, 'нощувка', 'нощувки')}`)),
      h('button', { type: 'button', class: 'primary', onclick: () => openBooking(x, sel) }, 'Резервирай')));
}

// Снимките на цял екран
function openGallery(name, photos, start = 0) {
  const dlg = $('gallery');
  let i = start;
  const big = h('img', { class: 'g-big', alt: '' });
  const num = h('span', { class: 'g-num' });
  const thumbs = photos.map((p, k) => h('button', { type: 'button', class: 'g-thumb', 'aria-label': `Снимка ${k + 1}`, onclick: () => show(k) }, h('img', { src: p.thumb, alt: '', loading: 'lazy' })));
  const show = (k) => {
    i = (k + photos.length) % photos.length;
    big.src = photos[i].big;
    big.alt = `${name} – снимка ${i + 1}`;
    num.textContent = `${i + 1} / ${photos.length}`;
    thumbs.forEach((t, n) => t.classList.toggle('on', n === i));
    thumbs[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const close = h('button', { class: 'close', 'aria-label': 'Затвори', onclick: () => dlg.close() }, '×');
  dlg.onkeydown = (e) => {
    if (e.key === 'ArrowRight') show(i + 1);
    else if (e.key === 'ArrowLeft') show(i - 1);
  };
  fill(dlg,
    h('div', { class: 'b-head' }, h('h2', null, name), close),
    h('div', { class: 'gallery' },
      h('div', { class: 'g-stage' }, big,
        photos.length > 1 ? [h('button', { type: 'button', class: 'g-nav prev', 'aria-label': 'Предишна', onclick: () => show(i - 1) }, '‹'), h('button', { type: 'button', class: 'g-nav next', 'aria-label': 'Следваща', onclick: () => show(i + 1) }, '›'), num] : null),
      photos.length > 1 ? h('div', { class: 'g-strip' }, thumbs) : null));
  dlg.showModal();
  show(start);
  close.focus();
}

// ---------- адрес на страницата: /book/?area=SIDE&date=…  (сайтът може да води направо към хотел: ?hotel=H123) ----------
function saveUrl(p, push = false) {
  const qs = new URLSearchParams();
  if (p.hotel) qs.set('hotel', p.hotel);
  else qs.set('area', p.area);
  qs.set('date', p.date);
  qs.set('nights', p.nights);
  qs.set('adults', p.adults);
  if (p.childAges.length) qs.set('childAges', p.childAges.join(','));
  if (S.promo) qs.set('promo', S.promo.code);
  if (S.flex) qs.set('flex', '1');
  if (push) history.pushState(null, '', `?${qs}`);
  else history.replaceState(null, '', `?${qs}`);
}

function loadUrl() {
  const q = new URLSearchParams(location.search);
  const area = (q.get('area') || (PAGE.page === 'area' ? PAGE.area : '') || '').toUpperCase();
  const hotel = q.get('hotel') || (PAGE.page === 'hotel' ? PAGE.hotel : '') || '';
  // „Назад“ до страница без търсене (началната, на курорт, на хотел без дати)
  if (!q.get('date') && S.params) showHome();
  if (!/^H\d+$/.test(hotel) && !area) {
    // началната страница: без избран хотел/курорт – иначе търсенето тръгва само
    S.target = null;
    $('where').value = '';
  }
  if (/^H\d+$/.test(hotel)) S.target = { hotel };
  else if (area) {
    S.target = { area };
    $('where').value = areaName(area);
  }
  const date = q.get('date') || '';
  const nights = Number(q.get('nights')) || 7;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today() && nights >= 1 && nights <= MAX_NIGHTS) {
    S.checkIn = date;
    S.checkOut = addDays(date, nights);
  }
  const adults = Number(q.get('adults'));
  if (adults >= 1 && adults <= 6) S.adults = adults;
  S.flex = q.get('flex') === '1';
  S.childAges = (q.get('childAges') || '').split(',').filter((x) => /^\d+$/.test(x) && Number(x) <= 17).slice(0, 3);
  renderDatesText();
  renderPaxText();
  const go = () => {
    // търсене само ако адресът е с дати (иначе „Назад“ до страница без търсене пак ще търси – датите остават избрани)
    if (S.target && S.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const r = readForm();
      if (r.params) search(r.params);
    } else if (S.target && S.target.hotel) openHotelInfo(S.target.hotel, PAGE.hotel === S.target.hotel ? PAGE.name : '', { push: false });
  };
  // промо код от адреса (реклами, бюлетини): първо се проверява, после се търси
  const promo = q.get('promo');
  if (promo && !S.promo) applyPromo(promo, { search: false }).then(go);
  else go();
}

// ---------- резервация ----------
const B = { hotel: null, option: null, price: null, sending: false };

function openBooking(x, o) {
  Object.assign(B, { hotel: x, option: o, price: o.price, priceBefore: o.priceBefore, sending: false });
  const p = S.params;
  const dlg = $('book');
  const priceBox = h('div', { class: 'b-price' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Проверяваме цената…');
  const notice = h('div', { class: 'b-notice', role: 'status' });
  const form = bookingForm(p);
  fill(dlg,
    h('div', { class: 'b-head' }, h('h2', { id: 'book-title' }, 'Заявка за резервация'), h('button', { class: 'close', 'aria-label': 'Затвори', onclick: () => dlg.close() }, '×')),
    h('div', { class: 'b-sum' },
      h('strong', null, x.name, x.stars ? ` ${'★'.repeat(x.stars)}` : ''), h('div', { class: 'muted' }, areaName(x.area)),
      h('div', null, `${o.room || o.roomGroup} · ${o.boardLabel}`),
      h('div', null, `${day(p.date)} – ${day(addDays(p.date, p.nights))} · ${plural(p.nights, 'нощувка', 'нощувки')} · ${pax(p.adults, p.childAges.length)}${p.childAges.length ? ` (${p.childAges.join(', ')} г.)` : ''}`)),
    priceBox, notice, form);
  dlg.showModal();
  recheck(priceBox, notice, form);
}

async function recheck(priceBox, notice, form) {
  const o = B.option;
  const showPrice = () => fill(priceBox, h('span', null, 'Обща цена', S.promo && B.priceBefore ? h('small', { class: 'muted' }, ` · промо код ${S.promo.code}`) : null), h('strong', null, priceNode(B.price, B.priceBefore, o.currency)));
  try {
    const r = await fetch(`api/offer/${encodeURIComponent(o.offerKey)}/recheck${S.promo ? `?promo=${encodeURIComponent(S.promo.code)}` : ''}`, { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (r.status === 410) {
      fill(priceBox, );
      fill(notice, h('p', { class: 'error' }, j.error || 'Тази оферта вече не е налична.'));
      form.hidden = true;
      return;
    }
    if (!r.ok) {
      showPrice();
      fill(notice, h('p', { class: 'note' }, 'Не успяхме да проверим цената сега – ще я проверим отново при изпращане.'));
      return;
    }
    B.price = j.price;
    B.priceBefore = j.priceBefore;
    showPrice();
    const msgs = [];
    if (j.changed) msgs.push(h('p', { class: 'note' }, `Цената току-що се промени: беше ${money(j.previousPrice, j.currency)}, сега е ${money(j.price, j.currency)}.`));
    if (j.onRequest) msgs.push(h('p', { class: 'note' }, 'Тази стая е по запитване – ще потвърдим свободните места и ще ви се обадим.'));
    fill(notice, ...msgs);
  } catch {
    showPrice();
  }
}

function bookingForm(p) {
  const field = (label, attrs) => h('label', { class: 'f' }, h('span', null, label), h('input', attrs));
  const guestRows = [];
  for (let i = 0; i < p.adults; i++) {
    guestRows.push(h('fieldset', { class: 'guest' }, h('legend', null, `Възрастен ${i + 1}`),
      field('Име', { name: `g${i}-first`, required: true, maxlength: 60, autocomplete: i === 0 ? 'given-name' : 'off' }),
      field('Фамилия', { name: `g${i}-last`, required: true, maxlength: 60, autocomplete: i === 0 ? 'family-name' : 'off' })));
  }
  p.childAges.forEach((age, k) => {
    const i = p.adults + k;
    guestRows.push(h('fieldset', { class: 'guest' }, h('legend', null, `Дете ${k + 1} (${age} г.)`),
      field('Име', { name: `g${i}-first`, required: true, maxlength: 60 }),
      field('Фамилия', { name: `g${i}-last`, required: true, maxlength: 60 }),
      field('Дата на раждане', { name: `g${i}-birth`, required: true, placeholder: 'дд.мм.гггг', inputmode: 'numeric', maxlength: 10, oninput: maskDate })));
  });
  const err = h('p', { class: 'error', role: 'alert' });
  const send = h('button', { type: 'submit', class: 'primary' }, 'Изпрати заявката');
  const form = h('form', { class: 'b-form', novalidate: true, onsubmit: (e) => submitBooking(e, form, err, send) },
    h('h3', null, 'За контакт'),
    h('div', { class: 'grid2' },
      field('Име и фамилия', { name: 'name', required: true, maxlength: 200, autocomplete: 'name' }),
      field('Телефон', { name: 'phone', type: 'tel', required: true, maxlength: 40, autocomplete: 'tel', placeholder: '+359 …' }),
      field('Имейл', { name: 'email', type: 'email', required: true, maxlength: 254, autocomplete: 'email' })),
    h('h3', null, 'Гости ', h('small', { class: 'muted' }, 'имената както са в паспорта')),
    guestRows,
    h('label', { class: 'f' }, h('span', null, 'Бележка (по желание)'), h('textarea', { name: 'note', rows: 2, maxlength: 1000 })),
    err,
    h('div', { class: 'b-actions' }, send, h('small', { class: 'muted' }, 'Заявката не е плащане. Ще се свържем с вас за потвърждение.')));
  return form;
}

async function submitBooking(e, form, err, send) {
  e.preventDefault();
  if (B.sending) return;
  const missing = [...form.querySelectorAll('[required]')].find((x) => !x.value.trim());
  if (missing) {
    err.textContent = 'Попълнете всички полета.';
    missing.focus();
    return;
  }
  const v = (n) => form.elements[n].value.trim();
  const p = S.params;
  const guests = Array.from({ length: p.adults + p.childAges.length }, (_, i) => ({
    firstName: v(`g${i}-first`),
    lastName: v(`g${i}-last`),
    ...(form.elements[`g${i}-birth`] ? { birthDate: isoDate(v(`g${i}-birth`)) } : {}),
  }));
  const badBirth = guests.findIndex((g) => g.birthDate === null);
  if (badBirth >= 0) {
    err.textContent = 'Датата на раждане трябва да е във формат дд.мм.гггг (напр. 02.03.2021).';
    form.elements[`g${badBirth}-birth`].focus();
    return;
  }
  const body = { offerKey: B.option.offerKey, expectedPrice: B.price, contact: { name: v('name'), email: v('email'), phone: v('phone') }, guests, note: v('note'), ...(S.promo ? { promo: S.promo.code } : {}) };
  B.sending = true;
  send.disabled = true;
  err.textContent = '';
  try {
    const r = await fetch('api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 201 || r.status === 200) return done(j);
    if (r.status === 409 && (j.reason === 'price_changed' || j.reason === 'promo_invalid')) {
      B.price = j.price;
      B.priceBefore = j.priceBefore;
      if (j.reason === 'promo_invalid') {
        S.promo = null;
        renderPromo('Промо кодът вече не важи.');
      }
      fill(document.querySelector('.b-price'), h('span', null, 'Обща цена'), h('strong', null, priceNode(j.price, j.priceBefore, j.currency)));
      err.textContent = `${j.reason === 'promo_invalid' ? 'Промо кодът вече не важи. ' : 'Цената току-що се промени. '}Новата цена е ${money(j.price, j.currency)}. Натиснете „Изпрати заявката“ отново, за да я потвърдите.`;
    } else {
      err.textContent = j.error || 'Заявката не беше изпратена. Опитайте отново.';
      if (r.status === 410) send.hidden = true;
    }
  } catch {
    err.textContent = 'Няма връзка. Проверете интернета и опитайте отново.';
  } finally {
    B.sending = false;
    send.disabled = false;
  }
}

// дд.мм.гггг: точките се слагат сами, докато се пише
function maskDate(e) {
  const d = e.target.value.replace(/\D/g, '').slice(0, 8);
  e.target.value = [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('.');
}
// дд.мм.гггг -> ГГГГ-ММ-ДД (null, ако не е истинска дата в миналото)
function isoDate(s) {
  const m = String(s).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso && iso <= today() ? iso : null;
}

function done(j) {
  const dlg = $('book');
  fill(dlg,
    h('div', { class: 'b-head' }, h('h2', { id: 'book-title' }, 'Заявката е изпратена'), h('button', { class: 'close', 'aria-label': 'Затвори', onclick: () => dlg.close() }, '×')),
    h('div', { class: 'b-done' },
      h('p', null, 'Номер на заявката: ', h('strong', { class: 'ref' }, j.bookingId)),
      h('p', null, `${j.hotelName} · ${day(j.checkIn)}, ${plural(j.nights, 'нощувка', 'нощувки')} · `, priceNode(j.price, j.priceBefore, j.currency), j.promo ? ` (промо код ${j.promo.code})` : ''),
      h('p', null, j.onRequest
        ? 'Стаята е по запитване. Ще проверим свободните места и ще се свържем с вас до края на работния ден.'
        : 'Ще потвърдим резервацията при хотела и ще се свържем с вас до края на работния ден.'),
      h('button', { class: 'primary', onclick: () => dlg.close() }, 'Добре')));
}

// ---------- промо код ----------
function renderPromo(msg = '', typed = '') {
  const box = $('promo');
  if (S.promo) {
    // приложен: кодът е проверен от системата – чак тогава и размерът на отстъпката
    fill(box, h('span', { class: 'promo-chip', role: 'status' }, h('span', null, 'Промокод ', h('strong', null, S.promo.code), ` (${S.promo.label}) е приложен`),
      h('button', { type: 'button', class: 'link-btn', onclick: removePromo }, 'Махни')));
    return;
  }
  if (!S.promoOpen) {
    fill(box, h('button', { type: 'button', class: 'link-btn', 'aria-expanded': 'false', onclick: () => { S.promoOpen = true; renderPromo(); $('promo-input').focus(); } }, 'Имам промокод'),
      msg ? h('span', { class: 'promo-err', role: 'alert' }, msg) : null);
    return;
  }
  const hint = h('span', { class: 'promo-hint', id: 'promo-hint' });
  const input = h('input', { id: 'promo-input', type: 'text', placeholder: 'Промокод', maxlength: '20', 'aria-label': 'Промокод', 'aria-describedby': 'promo-hint', autocomplete: 'off', spellcheck: 'false', value: typed,
    oninput: () => { hint.textContent = input.value.trim() ? 'Кодът още не е приложен – натиснете „Приложи“.' : ''; err.textContent = ''; },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); btn.click(); } if (e.key === 'Escape') { S.promoOpen = false; renderPromo(); box.querySelector('button').focus(); } } });
  const err = h('span', { class: 'promo-err', role: 'alert' }, msg);
  const btn = h('button', { type: 'button', class: 'secondary small', onclick: async () => {
    if (!input.value.trim()) return input.focus();
    btn.disabled = true;
    hint.textContent = 'Проверяваме кода…';
    const res = await applyPromo(input.value);
    btn.disabled = false;
    if (res !== true) {
      hint.textContent = '';
      err.textContent = res;
      input.select();
    }
  } }, 'Приложи');
  fill(box, h('span', { class: 'promo-form' }, input, btn, h('button', { type: 'button', class: 'link-btn', onclick: () => { S.promoOpen = false; renderPromo(); box.querySelector('button').focus(); } }, 'Отказ')), hint, err);
  if (typed) hint.textContent = 'Проверяваме кода…';
}

// Проверява кода при сървъра; при успех – търси наново (цените с отстъпка ги смята сървърът)
async function applyPromo(code, { search: again = true } = {}) {
  try {
    const r = await fetch(`api/promo/${encodeURIComponent(String(code).trim())}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = r.status === 429 ? 'Твърде много опити. Опитайте след минута.' : j.error || 'Невалиден промо код';
      if (!again) renderPromo(msg);
      return msg;
    }
    S.promo = { code: j.code, label: j.label };
    S.promoOpen = false;
    renderPromo();
    renderBanner();
    if (again && S.params) search(S.params);
    return true;
  } catch {
    return 'Няма връзка. Опитайте отново.';
  }
}

function removePromo() {
  S.promo = null;
  renderPromo();
  renderBanner();
  if (S.params) search(S.params);
}

// ---------- началната страница (api/home) ----------
// Връзка, която без JavaScript (и за Google) води към страницата, а с обикновен клик остава в сайта.
// Ctrl/Cmd/Shift-клик – браузърът я отваря сам (нов раздел).
const spa = (fn) => (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  fn();
};
const HOME = { data: null, slide: 0, timer: null };
const TAG_LABEL = { adults: 'Само за възрастни', slides: 'Аквапарк', beach: 'Собствен плаж', sea: 'Първа линия', sand: 'Пясъчен плаж', spa: 'СПА', kids: 'Детски клуб', alacarte: 'А ла карт', indoor: 'Закрит басейн' };
const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

async function loadHome() {
  try {
    const r = await fetch('api/home');
    HOME.data = r.ok ? await r.json() : null;
  } catch {
    HOME.data = null;
  }
  renderHome();
  renderCover();
  renderBanner();
  renderFooter();
}

// Хотел от началната страница: с избрани дати – търсене направо; без дати – страницата му с „Изберете дати“
function goHotel(id, name, url) {
  pick({ label: name, value: { hotel: id } });
  if (S.checkIn && S.checkOut) {
    const r = readForm();
    if (r.params) return search(r.params);
  }
  openHotelInfo(id, name, { url });
}

function goArea(area) {
  pick({ label: areaName(area), value: { area } });
  $('search').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (S.checkIn && S.checkOut) $('search').requestSubmit();
  else openCal();
}

const sectionHead = (title, sub) => h('div', { class: 'sec-head' }, h('h2', null, title), sub ? h('p', null, sub) : null);
const scoreWord = (r) => (r >= 4.5 ? 'Отлично' : r >= 4 ? 'Много добро' : r >= 3.5 ? 'Добро' : '');
const scoreEl = (r, n) => (r ? h('span', { class: 'score', 'aria-label': `Оценка ${r.toFixed(1).replace('.', ',')} от 5${n ? `, ${plural(n, 'отзив', 'отзива')}` : ''}` },
  h('b', { 'aria-hidden': 'true' }, r.toFixed(1).replace('.', ',')), h('span', { 'aria-hidden': 'true' }, h('strong', null, scoreWord(r)), n ? ` · ${plural(n, 'отзив', 'отзива')}` : '')) : null);
const starStr = (n) => (n ? h('span', { class: 'stars', 'aria-label': `${n} звезди` }, '★'.repeat(n)) : null);

function promoCard(p) {
  const open = async () => {
    if (p.code && (!S.promo || S.promo.code !== p.code)) await applyPromo(p.code, { search: false });
    goHotel(p.hotelId, p.name, p.url);
  };
  return h('article', { class: 'pcard' },
    h('a', { class: 'pcard-img', href: p.url, 'aria-label': `${p.title} – ${p.name}`, onclick: spa(open) },
      p.image ? h('img', { src: p.image, alt: '', loading: 'lazy' }) : null,
      p.badge ? h('span', { class: 'ribbon' }, p.badge) : null),
    h('div', { class: 'pcard-body' },
      h('h3', null, p.title),
      h('div', { class: 'pcard-hotel' }, h('strong', null, p.name), ' ', starStr(p.stars), h('span', { class: 'muted' }, ` · ${areaName(p.area)}`)),
      p.text ? h('p', { class: 'pcard-text' }, p.text) : null,
      h('div', { class: 'pcard-foot' },
        p.code ? h('span', { class: 'code-chip', title: 'Промо код' }, p.code, p.label ? ` ${p.label}` : '') : null,
        p.until ? h('span', { class: 'muted small' }, `до ${day(p.until)}`) : null,
        h('a', { class: 'btn-primary small', href: p.url, onclick: spa(open) }, 'Виж хотела'))));
}

// „Горещи цени“: най-евтините хотели за няколко летни дати (търсени през нощта); клик – търсене на живо с тези дати
function goDeal(x) {
  // цената от „Горещи цени“ – за сравнение с проверката сега (страницата на хотела)
  S.deal = { hotelId: x.hotelId, price: x.price, currency: x.currency, date: x.date, nights: x.nights, adults: x.adults, at: HOME.data && HOME.data.hot ? HOME.data.hot.at : '' };
  S.checkIn = x.date;
  S.checkOut = addDays(x.date, x.nights);
  S.adults = x.adults;
  S.childAges = [];
  renderDatesText();
  renderPaxText();
  pick({ label: x.name, value: { hotel: x.hotelId, sub: `хотел в ${areaName(x.area)}` } });
  const r = readForm();
  if (r.params) search(r.params);
}

// След „Провери цената“: сегашната цена до последно проверената – за същия престой
function dealNote(id, x) {
  const d = S.deal;
  const p = S.params;
  if (!d || d.hotelId !== id || !p || p.date !== d.date || p.nights !== d.nights || p.adults !== d.adults || p.childAges.length) return null;
  const stay = stayText(d.date, addDays(d.date, d.nights));
  const was = money(d.price, d.currency);
  if (!x) return h('p', { class: 'deal-note warn' }, `Вече няма свободни стаи за ${stay}.`);
  const best = x.options.find((o) => o.available) || x.options[0];
  const now = best.price;
  // същата цена – без бележка; само ако се е променила
  if (now === d.price) return null;
  return h('p', { class: 'deal-note warn' }, h('strong', null, `Цената се промени: сега ${money(now, best.currency)}`), ` (беше ${was}).`);
}

// „Горещи цени“: подбрани предложения; периодът – до заглавието. Цената е последно проверената – при клик проверяваме отново.
function hotBand(hot) {
  const list = h('ul', { class: 'offers', id: 'hot-list', role: 'tabpanel', 'aria-labelledby': 'h-hot' });
  const tabs = h('div', { class: 'periods', role: 'tablist', 'aria-label': 'Период' });
  const keyOf = (x) => x.key || x.date;
  const checked = day(hot.at.slice(0, 10));
  const draw = (sel, focus) => {
    HOME.hotDate = sel;
    fill(tabs, hot.dates.map((d) => {
      const on = keyOf(d) === sel;
      return h('button', {
        type: 'button', role: 'tab', class: 'period', 'aria-selected': String(on), tabindex: on ? '0' : '-1', 'aria-controls': 'hot-list', 'data-k': keyOf(d),
        onclick: () => draw(keyOf(d)),
        onkeydown: (e) => {
          const i = hot.dates.findIndex((y) => keyOf(y) === sel);
          const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!k) return;
          e.preventDefault();
          draw(keyOf(hot.dates[(i + k + hot.dates.length) % hot.dates.length]), true);
        },
      }, h('strong', null, d.label || MONTHS[Number(d.date.slice(5, 7)) - 1]), h('span', null, `${day(d.date).slice(0, 5)} – ${day(addDays(d.date, d.nights)).slice(0, 5)}`));
    }));
    fill(list, hot.items.filter((x) => keyOf(x) === sel).map((x) => offerCard(x, checked)));
    if (focus) tabs.querySelector('[aria-selected="true"]').focus();
  };
  const first = hot.dates.some((d) => keyOf(d) === HOME.hotDate) ? HOME.hotDate : keyOf(hot.dates[0]);
  draw(first);
  return h('section', { class: 'sec', 'aria-labelledby': 'h-hot' },
    h('div', { class: 'wrap' },
      h('div', { class: 'sec-head' }, h('h2', { id: 'h-hot' }, 'Горещи цени'), tabs),
      list));
}

// Предложение: кой е хотелът, къде е и за какво точно е цената
function offerCard(x, checked) {
  const end = addDays(x.date, x.nights);
  const name = niceName(x.name);
  return h('li', { class: 'offer' },
    h('span', { class: 'offer-img' }, x.image ? h('img', { src: x.image, alt: '', loading: 'lazy', decoding: 'async' }) : null),
    h('div', { class: 'offer-body' },
      h('h3', { class: 'offer-name' }, h('a', { href: `${x.url}?date=${x.date}&nights=${x.nights}&adults=${x.adults}`, onclick: spa(() => goDeal(x)) }, name, h('span', { class: 'vh' }, ` – провери цената за ${stayText(x.date, end)}`))),
      h('div', { class: 'offer-where' }, areaName(x.area), x.stars ? [' · ', starStr(x.stars)] : null),
      scoreEl(x.rating, x.reviews),
      h('div', { class: 'offer-stay' }, stayText(x.date, end), ` · ${nb(plural(x.nights, 'нощувка', 'нощувки'))} · ${nb(pax(x.adults, 0))}`),
      h('div', { class: 'offer-room' }, [x.boardLabel, x.room].filter(Boolean).join(' · ')),
      x.eb || x.available === false ? h('div', { class: 'offer-flags' },
        x.eb ? h('span', { class: 'eb' }, `Отстъпка за ранно записване −${x.eb}% – вече е в цената`) : null,
        x.available === false ? h('span', { class: 'rq' }, 'Стаята е по запитване – потвърждаваме я допълнително') : null) : null,
      h('div', { class: 'offer-foot' },
        h('div', { class: 'offer-price' },
          h('span', { class: 'line' }, h('span', { class: 'sum' }, money(x.price, x.currency)), h('span', { class: 'unit' }, 'общо за престоя, 1 стая')),
          h('span', { class: 'checked' }, `проверена на ${checked}`)),
        h('div', { class: 'offer-act', 'aria-hidden': 'true' }, h('span', { class: 'btn-line' }, 'Провери цената')))));
}

function hotelTile(x, group = '') {
  // етикетът върху снимката – първото удобство, което не е самият раздел (напр. в „Аквапарк“ – „Собствен плаж“)
  const tag = (x.tags || []).find((k) => k !== group && !(group === 'beach' && (k === 'sea' || k === 'sand')));
  return h('article', { class: 'tile' },
    h('a', { class: 'tile-btn', href: x.url, onclick: spa(() => goHotel(x.hotelId, x.name, x.url)) },
      h('span', { class: 'tile-img' }, x.image ? h('img', { src: x.image, alt: '', loading: 'lazy', decoding: 'async' }) : null,
        tag ? h('span', { class: 'tile-badge' }, TAG_LABEL[tag] || tag) : null),
      h('span', { class: 'tile-body' },
        h('strong', { class: 'tile-name' }, niceName(x.name)),
        h('span', { class: 'tile-meta' }, `${areaName(x.area)}, Турция`, x.stars ? [' · ', starStr(x.stars)] : null),
        scoreEl(x.rating, x.reviews))));
}

// „Хотели за всеки стил почивка“: раздели (подчертани), под тях – ред от карти
function styleBand(groups) {
  const body = h('div', { id: 'style-panel', role: 'tabpanel', 'aria-labelledby': 'h-style' });
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Стил почивка' });
  const draw = (key, focus) => {
    HOME.style = key;
    const g = groups.find((x) => x.key === key) || groups[0];
    fill(tabs, groups.map((x) => h('button', {
      type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(x.key === g.key), tabindex: x.key === g.key ? '0' : '-1', 'aria-controls': 'style-panel',
      onclick: () => draw(x.key),
      onkeydown: (e) => {
        const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!k) return;
        e.preventDefault();
        const i = groups.findIndex((y) => y.key === g.key);
        draw(groups[(i + k + groups.length) % groups.length].key, true);
      },
    }, x.key === 'popular' ? 'Популярни' : x.title)));
    fill(body, g.sub ? h('p', { class: 'sec-note' }, g.sub) : null, scroller(g.hotels.map((x) => hotelTile(x, g.key))));
    if (focus) tabs.querySelector('[aria-selected="true"]').focus();
  };
  draw(groups.some((x) => x.key === HOME.style) ? HOME.style : groups[0].key);
  return h('section', { class: 'sec', 'aria-labelledby': 'h-style' },
    h('div', { class: 'wrap' }, h('div', { class: 'sec-head' }, h('h2', { id: 'h-style' }, 'Хотели за всеки стил почивка')), tabs, body));
}

// Хоризонтален ред с картички и стрелки (на телефона – с пръст)
function scroller(items, cls = '') {
  const row = h('div', { class: `hrow${cls ? ` ${cls}` : ''}`, tabindex: '0', role: 'group' }, items);
  const by = (d) => () => row.scrollBy({ left: d * row.clientWidth * 0.9, behavior: reduceMotion() ? 'auto' : 'smooth' });
  // стрелките – само когато има какво да се плъзга
  const wrap = h('div', { class: 'hrow-wrap' });
  new ResizeObserver(() => wrap.classList.toggle('fits', row.scrollWidth <= row.clientWidth + 2)).observe(row);
  fill(wrap,
    h('button', { type: 'button', class: 'hrow-btn prev', 'aria-label': 'Назад', onclick: by(-1) }, '‹'),
    row,
    h('button', { type: 'button', class: 'hrow-btn next', 'aria-label': 'Напред', onclick: by(1) }, '›'));
  return wrap;
}

function renderHome() {
  const box = $('home');
  const d = HOME.data;
  box.hidden = Boolean(S.params) || S.view === 'hotel' || PAGE.page === 'area' || PAGE.page === 'info';
  if (box.hidden) return;
  const sec = (id, title, note, ...kids) => h('section', { class: 'sec', 'aria-labelledby': id },
    h('div', { class: 'wrap' }, h('div', { class: 'sec-head' }, h('h2', { id }, title)), note ? h('p', { class: 'sec-note' }, note) : null, ...kids));
  const bands = [];
  if (d && d.hot && d.hot.items.length) bands.push(hotBand(d.hot));
  if (d && d.promos.length) bands.push(sec('h-promos', 'Промоции', '', h('div', { class: 'promo-grid' }, d.promos.map(promoCard))));
  // курорти: кръгли снимки с името и броя хотели отдолу – истинските имена и адреси
  const areas = d && d.areas.length ? d.areas : S.areas.slice(0, 12).map((a) => ({ ...a, image: null }));
  if (areas.length) {
    bands.push(sec('h-areas', 'Курорти в Турция', null,
      // всички наведнъж, в кръгчета – без плъзгане и стрелки
      h('div', { class: 'dests' }, areas.map((a) => h('a', { class: 'dest', href: a.url || `kurort/${a.area.toLowerCase()}/`, onclick: spa(() => goArea(a.area)) },
        h('span', { class: 'dest-img' }, a.image ? h('img', { src: a.image, alt: '', loading: 'lazy', decoding: 'async' }) : null),
        h('strong', null, areaName(a.area)), h('small', null, plural(a.hotels, 'хотел', 'хотела'))))),
      S.areas.length > areas.length ? h('p', { class: 'resorts-more' }, `Още ${plural(S.areas.length - areas.length, 'курорт', 'курорта')} – в менюто горе или в търсачката.`) : null));
  }
  // хотели за всеки стил почивка: една секция с раздели – популярните и колекциите
  const groups = [];
  if (d && d.popular && d.popular.length) groups.push({ key: 'popular', title: 'Популярни', hotels: d.popular });
  for (const c of (d && d.collections) || []) groups.push(c);
  if (groups.length) bands.push(styleBand(groups));
  fill(box, bands);
}

// Кампания: една тясна лента; кодът се проверява в полето „Промокод“ – отстъпката се показва само след проверката
function renderBanner() {
  const b = HOME.data && HOME.data.banner;
  const box = $('banner');
  box.hidden = !b || S.view === 'hotel';
  if (box.hidden) return;
  const used = S.promo && b.code && S.promo.code === b.code;
  fill(box, h('span', { class: 'camp-ico', 'aria-hidden': 'true' }, '%'), h('strong', null, b.text),
    b.code ? (used
      ? h('span', { class: 'on' }, `Код ${b.code} е приложен`)
      : h('button', { type: 'button', class: 'camp-btn', 'aria-controls': 'promo-input', onclick: () => usePromoCode(b.code) }, `Използвай код ${b.code}`)) : null);
}

// Кодът от кампанията – в полето за промокод и проверка
async function usePromoCode(code) {
  S.promoOpen = true;
  renderPromo();
  const input = $('promo-input');
  if (input) input.value = code;
  const res = await applyPromo(code);
  if (res !== true) renderPromo(res, code);
  renderBanner();
}

// Снимката на първия екран: един конкретен хотел, името и курортът – под нея
function renderCover() {
  const c = HOME.data && HOME.data.cover;
  const box = $('cover');
  if (!c || !c.image) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (box.dataset.id === c.hotelId) return;
  box.dataset.id = c.hotelId;
  const name = niceName(c.name);
  fill(box,
    h('img', { class: 'cover-img', src: c.image, alt: `${name}, ${areaName(c.area)}`, fetchpriority: 'high', decoding: 'async' }),
    h('figcaption', null,
      h('span', null, h('a', { href: c.url, onclick: spa(() => goHotel(c.hotelId, c.name, c.url)) }, name), `, ${areaName(c.area)}`)));
}

// Телефон за tel: – 02 931 30 72 -> +35929313072, 0888 35 30 55 -> +359888353055
function telHref(x) {
  let n = String(x).replace(/[^\d+]/g, '');
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  else if (n.startsWith('0')) n = `+359${n.slice(1)}`;
  else if (!n.startsWith('+')) n = `+${n}`;
  return `tel:${n}`;
}

// Долната част (админ → Начална страница): връзка с нас и офисите горе; фирмените данни и документите – на един ред долу.
// Във футъра – само по един телефон на офис (мобилният); адресите, имейлите, всички телефони и банковата сметка са на страницата kontakti/.
function renderFooter() {
  const d = HOME.data || {};
  const c = d.contacts || {};
  const offices = d.offices || [];
  const sep = (list) => list.flatMap((x, i) => (i ? [h('span', { class: 'dot', 'aria-hidden': 'true' }, ' · '), x] : [x]));
  // мобилен: 087…/088…/089… (и +359 8…); ако офисът няма мобилен – първият телефон
  const isMobile = (p) => /^\+3598[789]/.test(telHref(p).slice(4));
  const firstPhone = (list) => {
    const all = String(list || '').split(',').map((x) => x.trim()).filter(Boolean);
    return all.find(isMobile) || all[0];
  };

  const quick = [
    c.phone ? h('li', null, h('a', { href: telHref(c.phone) }, c.phone)) : null,
    c.email ? h('li', null, h('a', { href: `mailto:${c.email}` }, c.email)) : null,
    c.emergency ? h('li', null, h('small', null, 'Спешни случаи: '), h('a', { href: telHref(c.emergency) }, c.emergency)) : null,
    !offices.length && c.address ? h('li', null, c.address) : null,
  ].filter(Boolean);

  // офисите – само град и телефон; адресите, имейлите и всички телефони са на страницата „Контакти“
  const officeList = offices.filter((o) => firstPhone(o.phones)).length ? h('ul', { class: 'foot-offices' }, offices.map((o) => {
    const ph = firstPhone(o.phones);
    return ph ? h('li', null, h('span', null, o.city || o.name), h('a', { href: telHref(ph) }, ph)) : null;
  })) : null;

  const legal = [c.company ? `© ${new Date().getFullYear()} ${c.company}` : `© ${new Date().getFullYear()} Tours Club`, c.eik ? `ЕИК ${c.eik}` : null, c.license ? `Лиценз за туроператор ${c.license}` : null, c.seat || null].filter(Boolean);
  // страниците на този сайт (src/site/legal.js); адресите – спрямо <base>
  const docs = [['kontakti/', 'Контакти'], ['obshti-usloviya/', 'Общи условия'], ['poveritelnost/', 'Политика за поверителност'], ['biskvitki/', 'Бисквитки']]
    .map(([href, text]) => h('a', { href }, text));

  fill($('foot').querySelector('.foot-in'),
    h('div', { class: 'foot-grid' },
      h('section', { class: 'foot-brand' }, h('strong', null, 'Tours Club'), quick.length ? h('ul', { class: 'foot-contacts' }, quick) : null),
      officeList ? h('section', { 'aria-label': 'Офиси' }, officeList) : null),
    h('div', { class: 'foot-bottom' },
      h('p', { class: 'foot-docs' }, sep(docs)),
      h('p', { class: 'foot-legal' }, sep(legal))));
}


// Началната страница: снимката стига до първия раздел под търсачката (обикновено „Горещи цени“).
// Мери се при всяка промяна на размера (ширина, промокод, грешка, заредени раздели); снимката е извън потока – нищо не се мести.
function fitCover() {
  const first = $('first');
  const band = $('home') && !$('home').hidden ? $('home').firstElementChild : null;
  if (!first) return;
  const on = document.body.classList.contains('is-home') && band && first.offsetHeight;
  const ext = on ? Math.max(0, Math.round(band.getBoundingClientRect().top - first.getBoundingClientRect().bottom)) : 0;
  first.style.setProperty('--cover-ext', `${ext}px`);
  first.classList.toggle('ext', ext > 0);
}

// ---------- видеото горе на страницата на курорта: само на компютър, без „пести данни“ и без „по-малко движение“ ----------
function initAreaVideo() {
  const v = document.querySelector('.ah-video[data-src]');
  if (!v) return;
  const ok = matchMedia('(min-width: 900px)').matches && !reduceMotion() && !(navigator.connection && navigator.connection.saveData);
  if (!ok) return;
  v.addEventListener('playing', () => v.closest('.area-hero').classList.add('playing'), { once: true });
  v.src = v.dataset.src;
  v.play().catch(() => {});
}

// ---------- „Контакти“: картата на офисите (src/site/legal.js дава data-lat/data-lon на всеки офис) ----------
// Без плочки (TCMap.enabled) картата и бутоните „Покажи на картата“ остават скрити – връзките към Google Maps работят и така.
function initOfficeMap() {
  const el = $('office-map');
  if (!el || !TCMap.enabled) return;
  const cards = [...document.querySelectorAll('.office[data-lat]')];
  const pts = cards.map((c) => ({ id: c.id, lat: Number(c.dataset.lat), lon: Number(c.dataset.lon), label: c.dataset.city, title: c.querySelector('h3').textContent }));
  if (!pts.length) return;
  el.hidden = false;
  const mark = (id) => cards.forEach((c) => c.classList.toggle('on', c.id === id));
  const map = TCMap.create(el, {
    points: pts,
    mode: 'embed',
    maxFit: 15,
    onPick(id) {
      mark(id);
      const c = $(id);
      const r = c.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) c.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
    },
  });
  for (const b of document.querySelectorAll('.ct-show')) {
    b.hidden = false;
    b.addEventListener('click', () => {
      const p = pts.find((x) => x.id === b.dataset.office);
      if (!p) return;
      map.select(p.id);
      map.center(p.lat, p.lon, 16);
      mark(p.id);
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    });
  }
  const all = h('button', { type: 'button', class: 'ct-all' }, 'Всички офиси');
  all.addEventListener('click', () => { map.select(null); map.fit(); mark(null); });
  el.after(h('div', { class: 'ct-map-bar' }, all));
}

// ---------- страницата на курорта (/kurort/…): филтри вляво и подредба на списъка ----------
// Списъкът е от сървъра (src/site/seo.js) с data-stars, data-boards, data-am, data-rating – тук само се скрива и подрежда.
// Изборът се пази в адреса след # (връщане „Назад“ от хотела, споделяне).
const AREA_BOARDS = [['UAI', 'Ultra All Inclusive'], ['AI', 'All Inclusive'], ['FB', 'Full Board'], ['HB', 'Half Board'], ['BB', 'Закуска'], ['RO', 'Само нощувка']];
const AREA_SORTS = [['pop', 'Препоръчани'], ['stars', 'Звезди'], ['rating', 'Оценка на гостите'], ['name', 'Име (А–Я)']];
function initAreaFilters() {
  const box = $('area-filters');
  const ul = document.querySelector('#seo .seo-list');
  if (!box || !ul) return;
  const items = [...ul.children].map((li, i) => {
    const d = li.dataset;
    const words = (v) => String(v || '').split(' ').filter(Boolean);
    return { li, i, stars: Number(d.stars) || 0, boards: words(d.boards), am: words(d.am), rating: Number(d.rating) || 0, name: (li.querySelector('strong') || li).textContent.toLowerCase() };
  });
  if (items.length < 2) return;
  const A = { q: '', stars: new Set(), boards: new Set(), amen: new Set(), rating: 0, sort: 'pop', more: false };
  // от адреса: #stars=5,4&board=AI&am=slides,sea&r=4&q=…&sort=stars
  const hp = new URLSearchParams(location.hash.slice(1));
  const list = (k) => (hp.get(k) || '').split(',').filter(Boolean);
  list('stars').forEach((v) => A.stars.add(Number(v)));
  list('board').forEach((v) => A.boards.add(v));
  list('am').forEach((v) => A.amen.add(v));
  A.rating = Number(hp.get('r')) || 0;
  A.q = hp.get('q') || '';
  if (AREA_SORTS.some(([v]) => v === hp.get('sort'))) A.sort = hp.get('sort');

  const match = (x, skip) => (skip === 'q' || !A.q || x.name.includes(A.q.trim().toLowerCase()))
    && (skip === 'stars' || !A.stars.size || A.stars.has(x.stars))
    && (skip === 'boards' || !A.boards.size || x.boards.some((b) => A.boards.has(b)))
    && (skip === 'amen' || [...A.amen].every((k) => x.am.includes(k)))
    && (skip === 'rating' || !A.rating || x.rating >= A.rating);
  const active = () => A.stars.size + A.boards.size + A.amen.size + (A.rating ? 1 : 0) + (A.q.trim() ? 1 : 0);
  const saveHash = () => {
    const p = new URLSearchParams();
    if (A.stars.size) p.set('stars', [...A.stars].join(','));
    if (A.boards.size) p.set('board', [...A.boards].join(','));
    if (A.amen.size) p.set('am', [...A.amen].join(','));
    if (A.rating) p.set('r', A.rating);
    if (A.q.trim()) p.set('q', A.q.trim());
    if (A.sort !== 'pop') p.set('sort', A.sort);
    const h2 = p.toString();
    history.replaceState(history.state, '', `${location.pathname}${location.search}${h2 ? `#${h2}` : ''}`);
  };
  const sorters = {
    pop: (a, b) => a.i - b.i,
    stars: (a, b) => b.stars - a.stars || b.rating - a.rating || a.i - b.i,
    rating: (a, b) => b.rating - a.rating || b.stars - a.stars || a.i - b.i,
    name: (a, b) => a.name.localeCompare(b.name, 'bg'),
  };
  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  const change = (fn) => () => { fn(); render(); };

  function render() {
    // фокусът в панела остава след прерисуването (търсенето по име)
    const act = document.activeElement;
    const fk = act && box.contains(act) && act.dataset ? act.dataset.k : null;
    const caret = fk === 'q' ? act.selectionStart : null;
    const shown = items.filter((x) => match(x));
    // списъкът
    const order = items.slice().sort(sorters[A.sort]);
    for (const x of order) {
      x.li.hidden = !shown.includes(x);
      ul.append(x.li);
    }
    $('area-empty').hidden = shown.length > 0;
    // лентата отгоре
    const n = active();
    fill($('area-bar'),
      h('div', { class: 'sb-count', 'aria-live': 'polite' }, shown.length === items.length ? plural(items.length, 'хотел', 'хотела') : `${shown.length} от ${plural(items.length, 'хотел', 'хотела')}`),
      h('div', { class: 'sb-actions' },
        h('button', { type: 'button', class: 'sb-btn only-narrow', 'aria-controls': 'area-filters', 'aria-expanded': String(box.classList.contains('open')), onclick: () => openSide('area-filters') }, 'Филтри', n ? h('span', { class: 'sb-n' }, n) : null),
        h('label', { class: 'sb-sort' }, h('span', null, 'Подреди по'),
          h('select', { onchange: (e) => { A.sort = e.target.value; render(); } }, AREA_SORTS.map(([v, l]) => h('option', { value: v, selected: A.sort === v }, l))))));
    // панелът
    const sect = (title, ...kids) => h('section', { class: 'f-sec' }, h('h3', null, title), ...kids);
    const check = (k, checked, label, cnt, onchange) => h('label', { class: `f-check${cnt === 0 && !checked ? ' zero' : ''}` },
      h('input', { type: 'checkbox', checked, 'data-k': k, onchange }), h('span', null, label), h('span', { class: 'n' }, cnt));
    const parts = [];
    parts.push(sect('Търсене по име', h('input', { type: 'search', class: 'f-name', placeholder: 'Име на хотела', value: A.q, 'data-k': 'q', 'aria-label': 'Търсене по име на хотела', oninput: (e) => { A.q = e.target.value; render(); } })));
    const sl = items.filter((x) => match(x, 'stars'));
    const starVals = [5, 4, 3, 2, 1].filter((v) => A.stars.has(v) || items.some((x) => x.stars === v));
    if (starVals.length > 1 || A.stars.size) {
      parts.push(sect('Звезди', h('div', { class: 'f-stars' }, starVals.map((v) => h('button', {
        type: 'button', class: `f-star${A.stars.has(v) ? ' on' : ''}`, 'aria-pressed': String(A.stars.has(v)), 'data-k': `s${v}`, 'aria-label': `${v} звезди`,
        onclick: change(() => toggle(A.stars, v)),
      }, `${v} ★`, h('small', null, sl.filter((x) => x.stars === v).length))))));
    }
    const bl = items.filter((x) => match(x, 'boards'));
    const boards = AREA_BOARDS.filter(([v]) => A.boards.has(v) || items.some((x) => x.boards.includes(v)));
    if (boards.length) {
      const unknown = bl.filter((x) => !x.boards.length).length;
      parts.push(sect('Изхранване', boards.map(([v, l]) => check(`b-${v}`, A.boards.has(v), l, bl.filter((x) => x.boards.includes(v)).length, change(() => toggle(A.boards, v)))),
        unknown && A.boards.size ? h('p', { class: 'f-hint' }, `За ${plural(unknown, 'хотел', 'хотела')} изхранването се вижда при търсене с дати.`) : null));
    }
    const rl = items.filter((x) => match(x, 'rating'));
    if (items.some((x) => x.rating)) {
      parts.push(sect('Оценка на гостите', h('div', { role: 'radiogroup', 'aria-label': 'Оценка на гостите' }, RATINGS.map(([v, l]) => h('label', { class: 'f-check' },
        h('input', { type: 'radio', name: 'a-rating', checked: A.rating === v, 'data-k': `r${v}`, onchange: change(() => (A.rating = v)) }),
        h('span', null, l), h('span', { class: 'n' }, v ? rl.filter((x) => x.rating >= v).length : rl.length))))));
    }
    const al = items.filter((x) => match(x, 'amen'));
    const amen = new Map();
    for (const x of items) for (const k of x.am) if (AMEN_LABEL[k] && !amen.has(k)) amen.set(k, 0);
    for (const x of al) for (const k of x.am) if (amen.has(k)) amen.set(k, amen.get(k) + 1);
    if (amen.size) {
      const order2 = [...amen].sort((a, b) => b[1] - a[1] || AMEN_LABEL[a[0]].localeCompare(AMEN_LABEL[b[0]]));
      const all = A.more || order2.length <= 8;
      const vis = all ? order2 : order2.slice(0, 8).concat(order2.slice(8).filter(([k]) => A.amen.has(k)));
      parts.push(sect('Удобства', vis.map(([k, cnt]) => check(`a-${k}`, A.amen.has(k), AMEN_LABEL[k], cnt, change(() => toggle(A.amen, k)))),
        order2.length > 8 ? h('button', { type: 'button', class: 'link f-more', 'data-k': 'amore', onclick: change(() => (A.more = !A.more)) }, A.more ? 'По-малко' : `Още ${order2.length - 8}`) : null));
    }
    fill(box,
      h('div', { class: 'f-head' }, h('h2', null, 'Филтри'),
        n ? h('button', { type: 'button', class: 'link', 'data-k': 'clear', onclick: change(() => Object.assign(A, { q: '', stars: new Set(), boards: new Set(), amen: new Set(), rating: 0 })) }, 'Изчисти') : null,
        h('button', { type: 'button', class: 'f-close only-narrow', 'aria-label': 'Затвори филтрите', onclick: closeSide }, '×')),
      ...parts,
      h('div', { class: 'f-done only-narrow' }, h('button', { type: 'button', class: 'primary', onclick: () => { closeSide(); window.scrollTo({ top: $('area-bar').getBoundingClientRect().top + window.scrollY - 10 }); } }, `Покажи ${plural(shown.length, 'хотел', 'хотела')}`)));
    if (fk) {
      const e = box.querySelector(`[data-k="${CSS.escape(fk)}"]`);
      if (e) {
        e.focus({ preventScroll: true });
        if (caret != null && e.setSelectionRange) e.setSelectionRange(caret, caret);
      }
    }
    saveHash();
  }
  render();
  box.closest('.area-layout').classList.add('on'); // колоната с филтрите – чак сега (без JavaScript – само списъкът)
}

// ---------- старт ----------
(async () => {
  setMode();
  initForm();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(fitCover);
    for (const el of [document.querySelector('main'), $('home')]) if (el) ro.observe(el);
  }
  window.addEventListener('resize', fitCover);
  try {
    const r = await fetch('api/areas');
    S.areas = r.ok ? (await r.json()).areas : [];
  } catch {
    S.areas = [];
  }
  if (!S.areas.length) fill($('status'), h('p', { class: 'note' }, 'Търсенето временно не работи. Моля, опитайте по-късно.'));
  loadUrl();
  loadHome();
  if (PAGE.page === 'area') {
    initAreaFilters();
    initAreaVideo();
  }
  if (PAGE.page === 'info') initOfficeMap();
})();
