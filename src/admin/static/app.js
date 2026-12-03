// Админ – резервации. Без библиотеки. Всички адреси са относителни (работи и зад Caddy с префикс).
// Данните от клиентите се слагат само като текст (textContent), никога като HTML.
'use strict';

const STATUS = { pending: 'За потвърждение', confirmed: 'Потвърдена', rejected: 'Отказана', cancelled: 'Анулирана' };
const TABS = [['pending', 'За потвърждение'], ['confirmed', 'Потвърдени'], ['rejected', 'Отказани'], ['cancelled', 'Анулирани'], ['', 'Всички']];
const REFRESH_MS = 60000;

const state = { view: 'bookings', user: null, role: null, status: 'pending', q: '', list: [], counts: {}, total: 0, selected: null, detail: null, timer: null };
const $app = document.getElementById('app');
// replaceChildren(null) пише „null“ в страницата – празните се махат
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

// ---------- помощни ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

const money = (n, cur) => {
  if (n == null) return '–';
  const d = Number.isInteger(Number(n)) ? 0 : 2; // 2227.5 -> 2227,50; 1980 -> 1980
  return `${Number(n).toLocaleString('bg-BG', { minimumFractionDigits: d, maximumFractionDigits: d })} ${cur || ''}`.trim();
};
const day = (d) => (d ? d.split('-').reverse().join('.') : '');
const when = (iso) => new Date(iso).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(' г.,', ',');
const pax = (adults, children) => `${adults} възр.${children ? ` + ${children} дете${children > 1 ? 'ца' : ''}` : ''}`;
const badge = (status) => h('span', { class: `badge s-${status}` }, STATUS[status] || status);

// Качване на снимка (оригинал от хотела) – връща { url, width, height, bytes }
async function uploadVideo(file) {
  const r = await fetch('api/media-video', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'video/mp4' }, body: file });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Грешка ${r.status}`);
  return data;
}
async function uploadImage(file) {
  const r = await fetch('api/media', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type || 'image/jpeg' }, body: file });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Грешка ${r.status}`);
  return data;
}
// адресът на качена снимка, гледан от админа (/admin/ -> /media/…)
const mediaSrc = (u) => (/^media\//.test(u) ? `../${u}` : u);
// поле за файл: качва и вика done(резултат)
function fileButton(label, done, video = false) {
  const inp = h('input', { type: 'file', accept: video ? 'video/mp4' : 'image/jpeg,image/png,image/webp', class: 'vh-file', onchange: async () => {
    const f = inp.files[0];
    if (!f) return;
    btn.disabled = true;
    btn.textContent = 'Качваме…';
    try {
      const res = video ? await uploadVideo(f) : await uploadImage(f);
      toast(video ? `Качено видео: ${(res.bytes / 1024 / 1024).toFixed(1)} MB` : `Качена: ${res.width}×${res.height} px, ${Math.round(res.bytes / 1024)} KB`);
      await done(res);
    } catch (e) {
      toast(e.message, 'bad');
    }
    btn.disabled = false;
    btn.textContent = label;
    inp.value = '';
  } });
  const btn = h('button', { type: 'button', class: 'small-btn', onclick: () => inp.click() }, label);
  return h('span', null, inp, btn);
}

async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const r = await fetch(path, { credentials: 'same-origin', ...opt });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'api/login') {
    stopRefresh();
    state.user = null;
    renderLogin('Сесията изтече – влезте отново.');
    throw new Error('401');
  }
  if (!r.ok) throw new Error(data.error || `Грешка ${r.status}`);
  return data;
}

function toast(msg, kind = 'ok') {
  let box = document.querySelector('.toasts');
  if (!box) document.body.append((box = h('div', { class: 'toasts', 'aria-live': 'polite' })));
  const t = h('div', { class: `toast ${kind}`, role: 'status' }, msg);
  box.append(t);
  setTimeout(() => t.remove(), 3500);
}

// ---------- вход ----------
function renderLogin(message) {
  const err = h('p', { class: 'error', 'aria-live': 'polite' }, message || '');
  const user = h('input', { name: 'user', autocomplete: 'username', required: true, autofocus: true });
  const pass = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { type: 'submit', class: 'primary' }, 'Вход');
  const form = h('form', { class: 'login', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    err.textContent = '';
    try {
      const r = await api('api/login', { user: user.value, password: pass.value });
      state.user = r.user;
      state.role = r.role;
      renderMain();
    } catch (x) {
      err.textContent = x.message;
      pass.value = '';
      pass.focus();
    } finally {
      btn.disabled = false;
    }
  } },
  h('h1', null, 'TC Booking'),
  h('p', { class: 'muted' }, 'Вход за служителите'),
  h('label', null, 'Потребител', user),
  h('label', null, 'Парола', pass),
  btn,
  err);
  fill($app, form);
  user.focus();
}

// ---------- основен изглед ----------
let $tabs, $list, $detail, $search;

function header() {
  const nav = (v, label) => h('button', { class: `view${state.view === v ? ' on' : ''}`, 'aria-current': state.view === v ? 'page' : null, onclick: () => {
    if (state.view === v) return;
    state.view = v;
    renderMain();
  } }, label);
  return h('header', { class: 'top' },
    h('strong', null, 'TC Booking'),
    h('nav', { class: 'views' }, nav('bookings', 'Резервации'), nav('catalog', 'Каталог'), nav('content', 'Снимки от сайта'), nav('rooms', 'Стаи'), nav('home', 'Начална страница'), nav('areas', 'Настройки'),
      state.role === 'admin' ? nav('users', 'Потребители') : null),
    h('span', { class: 'spacer' }),
    h('button', { class: `link me${state.view === 'me' ? ' on' : ''}`, title: 'Смяна на паролата', onclick: () => {
      state.view = 'me';
      renderMain();
    } }, state.user),
    h('button', { class: 'link', onclick: logout }, 'Изход'));
}

function renderMain() {
  stopRefresh();
  if (state.view === 'content') return renderContentView();
  if (state.view === 'catalog') return renderCatalogView();
  if (state.view === 'areas') return renderAreasView();
  if (state.view === 'home') return renderHomeView();
  if (state.view === 'rooms') return renderRoomsView();
  if (state.view === 'users') return renderUsersView();
  if (state.view === 'me') return renderMeView();
  $tabs = h('nav', { class: 'tabs', 'aria-label': 'Статус' });
  $search = h('input', { type: 'search', placeholder: 'Търсене: номер, име, имейл, хотел…', value: state.q, oninput: debounce(() => {
    state.q = $search.value;
    loadList();
  }, 300) });
  $list = h('section', { class: 'list' });
  $detail = h('section', { class: 'detail' }, h('p', { class: 'muted empty' }, 'Изберете резервация от списъка.'));
  fill($app, 
    header(),
    h('div', { class: 'toolbar' }, $tabs, $search),
    h('main', { class: 'grid' }, $list, $detail));
  loadList();
  startRefresh();
}

function renderTabs() {
  const all = Object.values(state.counts).reduce((a, b) => a + b, 0);
  fill($tabs, ...TABS.map(([s, label]) => {
    const n = s ? state.counts[s] || 0 : all;
    return h('button', { class: `tab${state.status === s ? ' active' : ''}${s === 'pending' && n ? ' attention' : ''}`, 'aria-pressed': String(state.status === s), onclick: () => {
      state.status = s;
      loadList();
    } }, label, h('span', { class: 'count' }, n));
  }));
  const pending = state.counts.pending || 0;
  document.title = `${pending ? `(${pending}) ` : ''}TC Booking · Резервации`;
}

async function loadList() {
  if (state.view !== 'bookings') return;
  try {
    const qs = new URLSearchParams();
    if (state.status) qs.set('status', state.status);
    if (state.q.trim()) qs.set('q', state.q.trim());
    const r = await api(`api/bookings?${qs}`);
    Object.assign(state, { list: r.bookings, counts: r.counts, total: r.total });
    renderTabs();
    renderList();
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

function renderList() {
  if (!state.list.length) {
    fill($list, h('p', { class: 'muted empty' }, state.q ? 'Няма резервации, които да отговарят на търсенето.' : 'Няма резервации тук.'));
    return;
  }
  const rows = state.list.map((b) => h('tr', { class: b.id === state.selected ? 'sel' : '', tabindex: '0', onclick: () => select(b.id), onkeydown: (e) => e.key === 'Enter' && select(b.id) },
    h('td', { class: 'nowrap' }, h('div', { class: 'mono' }, b.id), h('div', { class: 'muted small' }, when(b.createdAt))),
    h('td', null, h('div', null, b.hotelName), h('div', { class: 'muted small' }, b.area)),
    h('td', null, h('div', null, day(b.checkIn)), h('div', { class: 'muted small' }, `${b.nights} нощ. · ${pax(b.adults, b.children)}`)),
    h('td', null, h('div', null, b.guest || b.contactName)),
    h('td', { class: 'num' }, h('div', null, money(b.price, b.currency)), h('div', { class: 'muted small' }, `нетна ${money(b.net, b.netCurrency)}`),
      b.margin == null ? null : h('div', { class: 'small margin' }, `+${money(b.margin, b.currency)}`)),
    h('td', null, b.opName, b.supplierRef ? h('div', { class: 'muted small mono nowrap' }, b.supplierRef) : null),
    h('td', null, badge(b.status), b.onRequest ? h('div', { class: 'flag' }, 'по запитване') : null)));
  const more = state.total > state.list.length ? [h('p', { class: 'muted small more' }, `Показани са първите ${state.list.length} от ${state.total}.`)] : [];
  fill($list, 
    h('table', null,
      h('thead', null, h('tr', null, ...['Номер', 'Хотел', 'Настаняване', 'Гост', 'Цена / нетна / печалба', 'Доставчик', 'Статус'].map((t, i) => h('th', { class: i === 4 ? 'num' : '' }, t)))),
      h('tbody', null, rows)),
    ...more);
}

async function select(id) {
  state.selected = id;
  renderList();
  try {
    state.detail = await api(`api/bookings/${encodeURIComponent(id)}`);
    renderDetail();
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

// ---------- детайл ----------
function renderDetail() {
  const b = state.detail;
  const p = b.public;
  const i = b.internal;
  const dl = (pairs) => h('dl', null, pairs.filter(Boolean).map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));

  const portal = h('pre', { class: 'portal' }, b.portalText);
  const copy = h('button', { class: 'small-btn', onclick: () => copyText(b.portalText) }, 'Копирай');

  const ref = h('input', { placeholder: 'Номер при доставчика', value: i.supplierRef || '', 'aria-label': 'Номер на резервацията при доставчика' });
  const note = h('textarea', { rows: '2', placeholder: 'Бележка (по желание – записва се в историята)', 'aria-label': 'Бележка' });
  const act = async (status) => {
    if (status === 'cancelled' && !confirm(`Да анулирам ли ${b.id}?`)) return;
    if (status === 'rejected' && !note.value.trim() && !confirm('Без бележка защо е отказана?')) return;
    try {
      state.detail = await api(`api/bookings/${encodeURIComponent(b.id)}/status`, { status, supplierRef: ref.value, comment: note.value });
      toast(`${b.id}: ${STATUS[status]}`);
      renderDetail();
      loadList();
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const addNote = async () => {
    try {
      state.detail = await api(`api/bookings/${encodeURIComponent(b.id)}/comment`, { comment: note.value });
      toast('Бележката е записана');
      renderDetail();
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const buttons = {
    confirmed: h('button', { class: 'primary', onclick: () => act('confirmed') }, 'Потвърдена'),
    rejected: h('button', { class: 'warn', onclick: () => act('rejected') }, 'Отказана'),
    cancelled: h('button', { class: 'danger', onclick: () => act('cancelled') }, 'Анулирай'),
    pending: h('button', { onclick: () => act('pending') }, 'Върни за потвърждение'),
  };

  fill($detail, 
    h('div', { class: 'd-head' }, h('h2', { class: 'mono' }, b.id), badge(b.status), p.onRequest ? h('span', { class: 'flag' }, 'по запитване') : null),
    h('p', { class: 'muted small' }, `Получена ${when(b.createdAt)}`),

    h('div', { class: 'cards' },
      h('div', { class: 'card' }, h('h3', null, 'Клиент'), dl([
        ['Име', b.contact.name],
        ['Имейл', h('a', { href: `mailto:${b.contact.email}` }, b.contact.email)],
        ['Телефон', h('a', { href: `tel:${b.contact.phone.replace(/[^\d+]/g, '')}` }, b.contact.phone)],
        b.note ? ['Бележка', h('span', { class: 'pre' }, b.note)] : null,
      ])),
      h('div', { class: 'card' }, h('h3', null, 'Цена'), dl([
        ['Продажна', h('strong', null, money(p.price, p.currency))],
        p.promo ? ['Промо код', `${p.promo.code} ${p.promo.label} (без него ${money(p.priceBefore, p.currency)})`] : null,
        ['Нетна', money(i.net, i.currency)],
        ['Печалба', b.margin == null ? '– (различна валута)' : money(b.margin, p.currency)],
        ['Надценка', `${i.markupPct || 0}%`],
        i.eb ? ['EB', `${i.eb}% (включено)`] : null,
        ['Проверена', i.checkedAt ? when(i.checkedAt) : '–'],
      ]))),

    h('div', { class: 'card' }, h('h3', null, 'Какво е видял клиентът'), dl([
      ['Хотел', `${p.hotelName}${p.stars ? ` ${p.stars}*` : ''} · ${p.area} (${p.hotelId})`],
      ['Стая', p.room],
      ['Изхранване', p.boardLabel],
      ['Настаняване', `${day(p.checkIn)}, ${p.nights} нощ.`],
      ['Гости', `${pax(p.adults, (p.childAges || []).length)}${(p.childAges || []).length ? ` (${p.childAges.join(', ')} г.)` : ''}`],
    ])),

    h('div', { class: 'card' }, h('h3', null, 'Гости'), h('ol', { class: 'guests' }, b.guests.map((g) => h('li', null, `${g.firstName} ${g.lastName}`, g.birthDate ? h('span', { class: 'muted' }, ` · ${day(g.birthDate)}`) : null)))),

    h('div', { class: 'card internal' }, h('div', { class: 'card-head' }, h('h3', null, 'За портала на доставчика'), copy), portal),

    b.next.length ? h('div', { class: 'card' }, h('h3', null, 'Действия'),
      b.next.includes('confirmed') ? ref : null,
      note,
      h('div', { class: 'actions' }, b.next.map((s) => buttons[s]), h('span', { class: 'spacer' }), h('button', { class: 'link', onclick: addNote }, 'Само бележка'))) :
      h('div', { class: 'card' }, h('h3', null, 'Бележка'), note, h('div', { class: 'actions' }, h('button', { onclick: addNote }, 'Добави бележка'))),

    h('div', { class: 'card' }, h('h3', null, 'История'), h('ul', { class: 'history' }, [...b.history].reverse().map((x) => h('li', null,
      h('span', { class: 'muted small' }, when(x.at)), ' ',
      h('strong', null, x.by || '–'), ' ',
      x.status ? badge(x.status) : null,
      x.supplierRef ? h('span', { class: 'mono small' }, ` № ${x.supplierRef}`) : null,
      x.comment ? h('div', { class: 'pre' }, x.comment) : null)))));
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = h('textarea', { class: 'offscreen' });
    t.value = text;
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast('Копирано');
}

// ---------- снимки от сайта ↔ каталог ----------
const CTABS = [['check', 'За проверка'], ['none', 'Без връзка'], ['linked', 'Вързани']];
const cs = { state: 'check', q: '', items: [], counts: {}, total: 0, updatedAt: null, picker: null };
let $ctabs, $clist;

function renderContentView() {
  $ctabs = h('nav', { class: 'tabs', 'aria-label': 'Връзки' });
  const search = h('input', { type: 'search', placeholder: 'Търсене: име, курорт, H-номер…', value: cs.q, oninput: debounce(() => {
    cs.q = search.value;
    loadContent();
  }, 300) });
  $clist = h('section', { class: 'clist' });
  fill($app, header(),
    h('div', { class: 'toolbar' }, $ctabs, search),
    h('p', { class: 'muted small hint' }, 'Снимките и описанията идват от нашия сайт (npm run import-site, всяка нощ). Показват се на клиентите само при вързаните хотели. „За проверка“ са несигурни съвпадения – потвърдете или разкачете.'),
    $clist);
  loadContent();
}

async function loadContent() {
  try {
    const qs = new URLSearchParams({ state: cs.state });
    if (cs.q.trim()) qs.set('q', cs.q.trim());
    const r = await api(`api/content?${qs}`);
    Object.assign(cs, { items: r.items, counts: r.counts, total: r.total, updatedAt: r.updatedAt });
    renderContent();
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

async function contentAction(siteId, action, body = {}) {
  try {
    await api(`api/content/${siteId}/${action}`, body);
    cs.picker = null;
    toast(action === 'unlink' ? 'Разкачено' : 'Записано');
    loadContent();
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

function renderContent() {
  fill($ctabs, ...CTABS.map(([s, label]) => h('button', { class: `tab${cs.state === s ? ' active' : ''}${s === 'check' && cs.counts.check ? ' attention' : ''}`, 'aria-pressed': String(cs.state === s), onclick: () => {
    cs.state = s;
    cs.picker = null;
    loadContent();
  } }, label, h('span', { class: 'count' }, cs.counts[s] || 0))));
  if (!cs.items.length) {
    fill($clist, h('p', { class: 'muted empty' }, cs.updatedAt ? 'Няма нищо тук.' : 'Още няма внос от сайта – на сървъра: npm run import-site'));
    return;
  }
  const stars = (n) => (n ? ` ${'★'.repeat(n)}` : '');
  fill($clist, ...cs.items.map((it) => {
    const s = it.site;
    const l = it.link;
    const hot = l && l.hotel;
    const actions = [];
    if (it.state === 'check') actions.push(h('button', { class: 'primary', onclick: () => contentAction(s.siteId, 'confirm') }, 'Потвърди'));
    if (l) actions.push(h('button', { class: 'warn', onclick: () => contentAction(s.siteId, 'unlink') }, 'Разкачи'));
    actions.push(h('button', { onclick: () => {
      cs.picker = cs.picker === s.siteId ? null : s.siteId;
      renderContent();
    } }, l ? 'Свържи с друг…' : 'Свържи с…'));
    return h('article', { class: `crow s-${it.state}` },
      s.thumb ? h('img', { class: 'cthumb', src: s.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'cthumb' }),
      h('div', { class: 'cside' },
        h('div', { class: 'small muted' }, 'На сайта'),
        h('strong', null, s.name, stars(s.stars)),
        h('div', { class: 'muted small' }, `${s.locality} · ${s.photos} снимки · `, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, 'страницата ↗'))),
      h('div', { class: 'carrow', 'aria-hidden': 'true' }, '→'),
      h('div', { class: 'cside' },
        h('div', { class: 'small muted' }, 'В каталога'),
        hot ? [h('strong', null, hot.name, stars(hot.stars)), h('div', { class: 'muted small' }, `${hot.area} · ${hot.id} · ${hot.ops.length} оператора · съвпадение ${Math.round(l.score * 100)}%`)] : h('span', { class: 'muted' }, '— няма —')),
      h('div', { class: 'cactions' }, actions),
      l && l.why ? h('div', { class: 'cwhy small' }, l.why) : null,
      cs.picker === s.siteId ? picker(s) : null);
  }), ...(cs.total > cs.items.length ? [h('p', { class: 'muted small' }, `Показани са първите ${cs.items.length} от ${cs.total}.`)] : []));
}

// Избор на хотел от каталога (по име или H-номер)
function picker(s) {
  const results = h('div', { class: 'presults' });
  const input = h('input', { type: 'search', placeholder: 'Хотел от каталога: име или H-номер', value: s.name, oninput: debounce(find, 250) });
  async function find() {
    try {
      const r = await api(`api/catalog?q=${encodeURIComponent(input.value)}`);
      fill(results, ...(r.hotels.length ? r.hotels.map((x) => h('button', { class: 'pick', onclick: () => contentAction(s.siteId, 'link', { hotelId: x.id }) },
        h('strong', null, x.name), ` ${x.stars ? '★'.repeat(x.stars) : ''} · ${x.area} · ${x.id} · ${x.ops.length} опер.`)) : [h('span', { class: 'muted small' }, 'Няма такъв хотел в каталога.')]));
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  }
  setTimeout(() => {
    input.focus();
    find();
  });
  return h('div', { class: 'picker' }, input, results);
}

// ---------- каталог: връзки към операторите ----------
const kat = { q: '', items: [], counts: {}, total: 0, picker: null }; // picker: 'H:OP' – отворен избор „Премести към…“
let $klist, $kcount;
const LINK_STATE = { ok: 'проверена', auto: 'автоматична', check: 'за проверка' };

let $krefresh;
function refreshText(st) {
  const l = st.last;
  if (st.running) return 'Обновяване от операторите… (1–3 мин)';
  if (!l) return 'От операторите: още не е обновяван';
  if (l.error) return `От операторите: грешка ${when(l.at)} – ${l.error}`;
  const ops = Object.entries(l.ops || {});
  const created = ops.reduce((n, [, s]) => n + (s.created || 0), 0);
  const bad = ops.filter(([, s]) => s.error || s.skipped).map(([op]) => op);
  return `От операторите: ${when(l.at)} · +${created} нови хотела${bad.length ? ` · без ${bad.join(', ')}` : ''}`;
}
async function loadRefresh(poll = false) {
  try {
    const st = await api('api/catalog/refresh');
    if (!$krefresh || !document.body.contains($krefresh)) return;
    $krefresh.querySelector('span').textContent = refreshText(st);
    $krefresh.querySelector('button').disabled = st.running;
    if (st.running) setTimeout(() => loadRefresh(true), 3000);
    else if (poll) {
      toast('Каталогът е обновен');
      loadCatalog();
    }
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

function renderCatalogView() {
  $kcount = h('span', { class: 'muted' });
  $krefresh = h('div', { class: 'krefresh muted small' }, h('span', null, ''), h('button', { class: 'small-btn', onclick: async () => {
    try {
      await api('api/catalog/refresh', {});
      loadRefresh(true);
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  } }, 'Обнови сега'));
  const search = h('input', { type: 'search', placeholder: 'Търсене в целия каталог: име, код, H-номер…', value: kat.q, oninput: debounce(() => {
    kat.q = search.value;
    loadCatalog();
  }, 300) });
  $klist = h('section', { class: 'clist' });
  const dups = h('section', { class: 'dups' });
  fill($app, header(),
    h('div', { class: 'toolbar' }, $kcount, search, h('span', { class: 'spacer' }), $krefresh),
    dups,
    h('p', { class: 'muted small hint' },
      'Връзките „за проверка“ НЕ се ползват за цени, докато не ги потвърдите. Ако операторът продава друг хотел – „Премести към…“ (ако хотелът вече е в каталога) или „Отдели в нов хотел“. ',
      'Верижните връзки следват връзката, през която са станали.'),
    $klist);
  loadCatalog();
  loadRefresh();
  loadDups(dups);
}

// Възможни дубликати: един хотел два пъти в каталога (операторите пишат името различно – „VON RESORT“ / „VONRESORT“)
const dupState = { open: false };
async function loadDups(box, r) {
  try {
    r = r || (await api('api/catalog/duplicates'));
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
    return;
  }
  if (!r.total) return fill(box);
  const act = async (path, body, msg) => {
    try {
      const res = await api(`api/catalog/duplicates/${path}`, body);
      toast(msg);
      loadDups(box, res);
      loadCatalog();
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const card = (g, gi) => {
    let target = g.target;
    const name = `dup-${gi}`;
    const merge = async () => {
      const others = g.hotels.filter((x) => x.id !== target);
      for (const [i, x] of others.entries()) {
        try {
          const res = await api('api/catalog/duplicates/merge', { from: x.id, into: target });
          if (i === others.length - 1) {
            toast(`Слят в ${target}`);
            loadDups(box, res);
            loadCatalog();
          }
        } catch (e) {
          if (e.message !== '401') toast(e.message, 'bad');
          return;
        }
      }
    };
    return h('article', { class: 'dup-card' },
      g.hotels.map((x) => h('label', { class: 'dup-row' },
        h('input', { type: 'radio', name, checked: x.id === target, onchange: () => (target = x.id) }),
        x.thumb ? h('img', { class: 'dup-img', src: x.thumb, alt: '' }) : h('span', { class: 'dup-img' }),
        h('span', null, h('strong', null, x.name), h('span', { class: 'muted small' }, ` · ${x.id}`),
          h('div', { class: 'small' }, x.ops.map((o) => o.opName).join(', '), ' · ', x.content ? h('span', { class: 'ok-text' }, 'снимки от сайта ✓') : h('span', { class: 'muted' }, 'без снимки'))))),
      g.shared.length ? h('p', { class: 'warn-text small' }, `И двата са при ${g.shared.join(', ')} – вероятно са различни хотели (или операторът ги има два пъти). Проверете ги в каталога.`) : null,
      h('div', { class: 'dup-acts' },
        h('button', { class: 'primary', disabled: g.shared.length > 0, onclick: merge }, 'Слей в избрания'),
        h('button', { onclick: async () => {
          for (let i = 0; i < g.hotels.length; i++) for (let j = i + 1; j < g.hotels.length; j++) await api('api/catalog/duplicates/ignore', { a: g.hotels[i].id, b: g.hotels[j].id }).catch(() => {});
          act('ignore', { a: g.hotels[0].id, b: g.hotels[1].id }, 'Отбелязани като различни');
        } }, 'Не са същите')));
  };
  fill(box,
    h('div', { class: 'dups-head' },
      h('strong', null, `Възможни дубликати: ${r.total}`),
      h('span', { class: 'muted small' }, ' – един хотел два пъти, защото операторите пишат името различно. Сливането събира цените и снимките.'),
      h('button', { class: 'link', onclick: () => { dupState.open = !dupState.open; loadDups(box, r); } }, dupState.open ? 'Скрий' : 'Покажи')),
    dupState.open ? h('div', { class: 'dup-list' }, r.items.map(card)) : null);
}

async function loadCatalog() {
  try {
    const r = await api(`api/catalog/review${kat.q.trim() ? `?q=${encodeURIComponent(kat.q.trim())}` : ''}`);
    Object.assign(kat, { items: r.items, counts: r.counts, total: r.total });
    renderCatalog();
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

function renderCatalog() {
  $kcount.textContent = `За проверка: ${kat.counts.hotels || 0} хотела, ${kat.counts.links || 0} връзки`;
  if (!kat.items.length) {
    fill($klist, h('p', { class: 'muted empty' }, kat.q ? 'Няма такъв хотел в каталога.' : 'Няма връзки за проверка. 👍'));
    return;
  }
  fill($klist, ...kat.items.map(catalogCard), ...(kat.total > kat.items.length ? [h('p', { class: 'muted small' }, `Показани са първите ${kat.items.length} от ${kat.total}.`)] : []));
}

function catalogCard(x) {
  const act = async (action, ops, extra = {}) => {
    if (action === 'split' && !confirm('Да отделя ли тази връзка (и верижните през нея) в нов хотел?')) return;
    try {
      const r = await api(`api/catalog/${x.id}/${action}`, { ops, ...extra });
      toast(action === 'split' ? `Отделено в нов хотел ${r.newId}: ${r.other.name}` : action === 'move' ? `Преместено към ${r.toId}: ${r.other.name}` : `Потвърдено (${r.ops.length})`);
      kat.picker = null;
      loadCatalog(); // списъкът и броячите – наново от сървъра (прегледаният хотел изчезва от „за проверка“)
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const opName = (op) => x.links.find((y) => y.op === op)?.opName || op;
  const rows = x.links.map((l) => {
    const followers = x.links.filter((y) => y.with === l.op).map((y) => y.opName);
    const isPicker = kat.picker === `${x.id}:${l.op}`;
    const buttons = l.leader
      ? h('div', { class: 'kbtns' },
          h('button', { class: 'primary', onclick: () => act('confirm', [l.op]) }, 'Потвърди'),
          h('button', { onclick: () => { kat.picker = isPicker ? null : `${x.id}:${l.op}`; renderCatalog(); } }, 'Премести към…'),
          h('button', { class: 'warn', onclick: () => act('split', [l.op]) }, 'Отдели в нов хотел'))
      : null;
    return [
      h('tr', { class: l.state === 'check' ? 'kcheck' : '' },
        h('td', null, h('strong', null, l.opName), h('div', { class: 'muted small mono' }, l.code)),
        h('td', null, l.name, h('div', { class: 'muted small' }, [l.area, l.category].filter(Boolean).join(' · '))),
        h('td', null,
          h('span', { class: `lstate l-${l.with ? 'chain' : l.state}` }, l.chainOf ? `верижна ← ${opName(l.chainOf)}` : l.with ? `заедно с ${opName(l.with)}` : LINK_STATE[l.state] || l.state),
          l.why ? h('div', { class: 'muted small' }, l.why) : null,
          followers.length ? h('div', { class: 'muted small' }, `Заедно с нея: ${followers.join(', ')}`) : null),
        h('td', null, buttons)),
      isPicker ? h('tr', null, h('td', { colspan: '4' }, movePicker(x, l, (to) => act('move', [l.op], { to })))) : null,
    ];
  });
  const checks = x.links.filter((l) => l.leader);
  return h('article', { class: 'kcard' },
    h('div', { class: 'khead' },
      x.thumb ? h('img', { class: 'cthumb', src: x.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'cthumb' }),
      h('div', null,
        h('strong', null, x.name, x.stars ? ` ${'★'.repeat(x.stars)}` : ''),
        h('div', { class: 'muted small' }, `${x.id} · ${x.area}`, x.siteUrl ? [' · ', h('a', { href: x.siteUrl, target: '_blank', rel: 'noopener' }, 'на сайта ↗')] : null),
        starsSelect(x)),
      h('span', { class: 'spacer' }),
      checks.length > 1 ? h('button', { onclick: () => confirm('Всички връзки за проверка в този хотел са верни?') && act('confirm', checks.map((l) => l.op)) }, 'Всички са верни') : null),
    h('table', { class: 'ktable' }, h('tbody', null, rows)));
}

// Звездите на хотела: автоматично (от категорията при операторите) или на ръка 1–5 – на ръка не се презаписват нощем
function starsSelect(x) {
  const auto = x.starsManual ? 'автоматично' : `автоматично (${x.stars ? `${x.stars}★` : 'няма'}${x.cat && !/^\d\*?$/.test(x.cat) ? `, ${x.cat}` : ''})`;
  const sel = h('select', { 'aria-label': `Звезди на ${x.name}`, onchange: async () => {
    try {
      await api(`api/catalog/${x.id}/stars`, { stars: sel.value });
      toast(sel.value ? `Звезди: ${sel.value}★ (на ръка)` : 'Звездите са автоматични');
      loadCatalog();
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  } },
  h('option', { value: '', selected: !x.starsManual }, auto),
  [5, 4, 3, 2, 1].map((n) => h('option', { value: String(n), selected: x.starsManual && x.stars === n }, `${'★'.repeat(n)} ${n} – на ръка`)));
  return h('label', { class: 'kstars small' }, 'Звезди: ', sel);
}

// Избор на хотел от каталога, към който да се премести връзката
function movePicker(x, l, onPick) {
  const results = h('div', { class: 'presults' });
  const input = h('input', { type: 'search', placeholder: 'Към кой хотел: име или H-номер', value: l.name, oninput: debounce(find, 250) });
  async function find() {
    try {
      const r = await api(`api/catalog?q=${encodeURIComponent(input.value)}`);
      const list = r.hotels.filter((y) => y.id !== x.id);
      fill(results, ...(list.length ? list.map((y) => h('button', { class: 'pick', onclick: () => onPick(y.id) },
        h('strong', null, y.name), ` ${y.stars ? '★'.repeat(y.stars) : ''} · ${y.area} · ${y.id} · ${y.ops.join(', ')}`)) : [h('span', { class: 'muted small' }, 'Няма такъв хотел.')]));
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  }
  setTimeout(() => {
    input.focus();
    find();
  });
  return h('div', { class: 'picker' }, input, results);
}

// ---------- стаи: една и съща стая при различните оператори ----------
const rm = { state: 'todo', q: '', items: [], counts: {}, total: 0 };
let $rtabs, $rlist;

function renderRoomsView() {
  $rtabs = h('nav', { class: 'tabs', 'aria-label': 'Стаи' });
  const search = h('input', { type: 'search', placeholder: 'Хотел: име или H-номер…', value: rm.q, oninput: debounce(() => {
    rm.q = search.value;
    loadRooms();
  }, 300) });
  $rlist = h('section', { class: 'clist' });
  fill($app, header(),
    h('div', { class: 'toolbar' }, $rtabs, search),
    h('p', { class: 'muted small hint' },
      'Стаите се разпознават по характеристики (вид, ниво, изглед) и еднаквите при различните оператори се показват на сайта като една стая с най-добрата цена. ',
      'Тук са хотелите, при които операторите описват стаите различно. Ако две имена са една и съща стая – изберете „Същата като…“. Списъкът се пълни от търсенията на сайта.'),
    $rlist);
  loadRooms();
}

async function loadRooms() {
  try {
    const qs = new URLSearchParams({ state: rm.state });
    if (rm.q.trim()) qs.set('q', rm.q.trim());
    const r = await api(`api/rooms?${qs}`);
    Object.assign(rm, { items: r.items, counts: r.counts, total: r.total });
    renderRooms();
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

function renderRooms() {
  fill($rtabs, ...[['todo', 'За преглед'], ['done', 'Прегледани']].map(([s, label]) => h('button', {
    class: `tab${rm.state === s && !rm.q ? ' active' : ''}${s === 'todo' && rm.counts.todo ? ' attention' : ''}`,
    onclick: () => { rm.state = s; loadRooms(); },
  }, label, h('span', { class: 'count' }, rm.counts[s] || 0))));
  if (!rm.items.length) {
    fill($rlist, h('p', { class: 'muted empty' }, rm.q ? 'Няма данни за стаите на този хотел – още не е търсен на сайта.' : 'Няма хотели за преглед.'));
    return;
  }
  fill($rlist, ...rm.items.map(roomCard), ...(rm.total > rm.items.length ? [h('p', { class: 'muted small' }, `Показани са първите ${rm.items.length} от ${rm.total}.`)] : []));
}

function roomCard(x) {
  const act = async (action, body) => {
    try {
      const r = await api(`api/rooms/${x.hotelId}/${action}`, body);
      const i = rm.items.findIndex((y) => y.hotelId === x.hotelId);
      if (action === 'reviewed' && !rm.q) {
        rm.items.splice(i, 1);
        rm.counts.todo = Math.max(0, (rm.counts.todo || 1) - 1);
        rm.counts.done = (rm.counts.done || 0) + 1;
        toast('Отбелязан като прегледан');
      } else rm.items[i] = r;
      renderRooms();
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const rowsByKey = x.rows.map((r) => [r.key, r.label]);
  const cell = (r, op) => (r.cells[op] || []).map((c) => {
    const type = c.roomType && c.roomType !== c.room ? c.roomType : ''; // при Summer името често е и в двете полета
    const sel = h('select', { 'aria-label': `Стая „${c.room}${type ? ` / ${type}` : ''}“ – същата като`, onchange: () => act('map', { sig: c.sig, key: sel.value === '__auto' ? null : sel.value }) },
      h('option', { value: '__auto' }, c.manual ? '↩ по разпознаването' : 'Същата като…'),
      rowsByKey.filter(([k]) => k !== r.key).map(([k, l]) => h('option', { value: k }, l)));
    return h('div', { class: `rc${c.isNew ? ' new' : ''}` },
      h('span', { class: 'rname' }, c.room, type ? h('span', { class: 'muted' }, ` / ${type}`) : null),
      c.manual ? h('span', { class: 'lstate l-ok' }, 'ръчно') : null,
      sel);
  });
  return h('article', { class: 'kcard' },
    h('div', { class: 'khead' },
      x.thumb ? h('img', { class: 'cthumb', src: x.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'cthumb' }),
      h('div', null, h('strong', null, x.name), h('div', { class: 'muted small' }, `${x.hotelId} · ${x.area} · ${x.ops.length} оператора · ${x.single} стаи само при един оператор${x.raw ? ` · ${x.raw} неразпознати` : ''}`)),
      h('span', { class: 'spacer' }),
      h('button', { onclick: () => act('reviewed', {}) }, 'Прегледано')),
    h('table', { class: 'rtable' },
      h('thead', null, h('tr', null, h('th', null, 'Наша стая (на сайта)'), x.ops.map((o) => h('th', null, o.name)))),
      h('tbody', null, x.rows.map((r) => h('tr', { class: Object.keys(r.cells).length === 1 ? 'one' : '' },
        h('td', null, h('strong', null, r.label), r.custom ? h('span', { class: 'muted small' }, ' (наше име)') : null,
          h('div', null, h('button', { class: 'link small', onclick: () => {
            const n = prompt('Име на стаята на сайта (празно – автоматичното):', r.custom ? r.label : '');
            if (n !== null) act('name', { key: r.key, name: n });
          } }, 'Преименувай'))),
        x.ops.map((o) => h('td', null, cell(r, o.op))))))));
}

// ---------- курорти: кои се показват на сайта ----------
const AREA_BG = { ANTALYA: 'Анталия', BELEK: 'Белек', SIDE: 'Сиде', ALANYA: 'Алания', KEMER: 'Кемер', BODRUM: 'Бодрум', MARMARIS: 'Мармарис', FETHIYE: 'Фетие', DALAMAN: 'Даламан', KUSADASI: 'Кушадасъ', DIDIM: 'Дидим', CESME: 'Чешме', IZMIR: 'Измир', AYVALIK: 'Айвалък', ISTANBUL: 'Истанбул', KAPADOKYA: 'Кападокия', CANAKKALE: 'Чанаккале', EDREMIT: 'Едремит', SEFERIHISAR: 'Сеферихисар', TEKIRDAG: 'Текирдаг', CORLU: 'Чорлу' };

async function renderAreasView() {
  const list = h('section', { class: 'clist' }, h('p', { class: 'muted empty' }, 'Зареждане…'));
  const markup = h('section', { class: 'markup-box' });
  const promoBox = h('section', { class: 'markup-box' });
  const popularBox = h('section', { class: 'markup-box' });
  fill($app, header(),
    markup,
    promoBox,
    popularBox,
    h('h2', { class: 'set-title' }, 'Курорти'),
    h('p', { class: 'muted small hint top-hint' }, 'Скритите курорти не се показват на сайта и за тях не се пращат заявки към операторите. Промяната важи веднага.'),
    list);
  try {
    const r = await api('api/areas');
    const inp = h('input', { type: 'number', min: '0', max: '100', step: '0.5', value: r.markupPct, 'aria-label': 'Надценка в проценти' });
    const ex = () => {
      const p = Number(inp.value);
      return Number.isFinite(p) ? `Пример: нетна 1000 € → на сайта ${Math.ceil(Math.round(1000 * (1 + p / 100) * 100) / 100)} €` : '';
    };
    const exEl = h('span', { class: 'muted small' }, ex());
    inp.addEventListener('input', () => (exEl.textContent = ex()));
    fill(markup, 
      h('h2', { class: 'set-title' }, 'Надценка'),
      h('div', { class: 'markup-row' },
        h('label', null, inp, ' % върху нетната цена на оператора'),
        h('button', { class: 'primary', onclick: async () => {
          try {
            const res = await api('api/markup', { markupPct: inp.value });
            inp.value = res.markupPct;
            exEl.textContent = ex();
            toast(`Надценка ${res.markupPct}% – важи за новите търсения веднага`);
          } catch (e) {
            if (e.message !== '401') toast(e.message, 'bad');
          }
        } }, 'Запази'),
        exEl),
      h('p', { class: 'muted small' }, 'Важи за всички хотели и оператори. Цената на сайта се закръгля нагоре до цяло евро. Вече направените резервации не се променят.'));
    renderPromos(promoBox);
    renderPopular(popularBox);
    fill(list, h('div', { class: 'areas-grid' }, r.areas.map((a) => h('label', { class: `area-row${a.hidden ? ' off' : ''}` },
      h('input', { type: 'checkbox', checked: !a.hidden, onchange: async (e) => {
        const show = e.target.checked;
        try {
          await api(`api/areas/${encodeURIComponent(a.area)}`, { hidden: !show });
          toast(`${AREA_BG[a.area] || a.area}: ${show ? 'показва се на сайта' : 'скрит'}`);
          renderAreasView();
        } catch (x) {
          e.target.checked = !show;
          if (x.message !== '401') toast(x.message, 'bad');
        }
      } }),
      h('span', null, h('strong', null, AREA_BG[a.area] || a.area), h('small', { class: 'muted' }, ` ${a.area} · ${a.hotels} хотела`)),
      h('span', { class: `badge ${a.hidden ? 's-cancelled' : 's-confirmed'}` }, a.hidden ? 'скрит' : 'на сайта')))));
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
  }
}

// ---------- потребители (само администратор) ----------
const ROLE_LABEL = { admin: 'Администратор', staff: 'Служител' };

// случайна парола без букви, които се бъркат (l/1, O/0): xxxx-xxxx-xxxx
function genPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint32Array(12));
  const s = [...r].map((x) => abc[x % abc.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

async function renderUsersView() {
  const list = h('section', { class: 'markup-box' }, h('p', { class: 'muted' }, 'Зареждане…'));
  const name = h('input', { placeholder: 'име, напр. maria', maxlength: '32', autocomplete: 'off', 'aria-label': 'Потребителско име', class: 'u-name' });
  const pass = h('input', { placeholder: 'парола (поне 10 знака)', maxlength: '200', autocomplete: 'new-password', 'aria-label': 'Парола', class: 'u-pass mono' });
  const role = h('select', { 'aria-label': 'Права' }, h('option', { value: 'staff' }, ROLE_LABEL.staff), h('option', { value: 'admin' }, ROLE_LABEL.admin));
  const add = h('form', { class: 'promo-form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      const r = await api('api/users', { name: name.value, password: pass.value, role: role.value });
      toast(`Добавен: ${name.value.trim().toLowerCase()}. Предайте паролата лично.`);
      name.value = '';
      pass.value = '';
      drawUsers(list, r);
    } catch (x) {
      if (x.message !== '401') toast(x.message, 'bad');
    }
  } }, name, pass, h('button', { type: 'button', class: 'small-btn', onclick: () => (pass.value = genPassword()) }, 'Генерирай'), role, h('button', { class: 'primary', type: 'submit' }, 'Добави'));
  fill($app, header(),
    h('section', { class: 'markup-box' },
      h('h2', { class: 'set-title' }, 'Нов потребител'),
      add,
      h('p', { class: 'muted small' }, 'Името е с латински букви, с него служителят влиза. Паролата не се пази в четим вид и после не може да се види – запишете я или я предайте лично. Служителят може да си я смени от името си горе вдясно.')),
    list,
    h('p', { class: 'muted small hint top-hint' }, '„Служител“ вижда и прави всичко без тази страница. „Администратор“ може и да управлява потребителите. Трябва да остане поне един администратор.'));
  try {
    drawUsers(list, await api('api/users'));
  } catch (e) {
    if (e.message === '401') return;
    toast(e.message, 'bad');
    state.view = 'bookings'; // напр. правата са сменени междувременно
    renderMain();
  }
}

function drawUsers(box, r) {
  const act = async (u, action, body = {}, done) => {
    try {
      drawUsers(box, await api(`api/users/${encodeURIComponent(u.name)}/${action}`, body));
      if (done) toast(done);
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const rows = r.users.map((u) => h('tr', null,
    h('td', null, h('strong', null, u.name), u.me ? h('span', { class: 'muted small' }, ' (вие)') : null),
    h('td', null, u.me ? ROLE_LABEL[u.role] : h('select', { 'aria-label': `Права на ${u.name}`, onchange: (e) => act(u, 'role', { role: e.target.value }, 'Правата са сменени') },
      Object.entries(ROLE_LABEL).map(([v, l]) => h('option', { value: v, selected: v === u.role }, l)))),
    h('td', null, u.lastLoginAt ? when(u.lastLoginAt) : h('span', { class: 'muted' }, 'не е влизал'), u.sessions ? h('div', { class: 'muted small' }, `в момента: ${u.sessions} ${u.sessions === 1 ? 'сесия' : 'сесии'}`) : null),
    h('td', { class: 'muted small' }, u.createdAt ? `създаден ${when(u.createdAt)}${u.createdBy ? ` от ${u.createdBy}` : ''}` : ''),
    h('td', { class: 'num' },
      h('button', { class: 'small-btn', onclick: () => {
        const p = prompt(`Нова парола за ${u.name} (поне 10 знака). Запишете я – после не се вижда.${u.me ? '' : ' Ще излезе от админа на всички устройства.'}`, genPassword());
        if (p !== null) act(u, 'password', { password: p }, `Паролата на ${u.name} е сменена`);
      } }, 'Нова парола'), ' ',
      u.me ? null : h('button', { class: 'small-btn danger', onclick: () => confirm(`Да изтрия ли потребителя ${u.name}? Излиза от админа веднага.`) && act(u, 'delete', {}, `Изтрит: ${u.name}`) }, 'Изтрий'))));
  fill(box, 
    h('h2', { class: 'set-title' }, 'Потребители'),
    h('table', { class: 'promo-table' },
      h('thead', null, h('tr', null, h('th', null, 'Име'), h('th', null, 'Права'), h('th', null, 'Последен вход'), h('th', null, ''), h('th', null, ''))),
      h('tbody', null, rows)));
}

// ---------- моята парола (всеки служител) ----------
function renderMeView() {
  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const p1 = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '10' });
  const p2 = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '10' });
  const err = h('p', { class: 'error', 'aria-live': 'polite' });
  const btn = h('button', { type: 'submit', class: 'primary' }, 'Смени паролата');
  fill($app, header(),
    h('form', { class: 'login pw', onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (p1.value !== p2.value) {
        err.textContent = 'Новите пароли не съвпадат';
        return;
      }
      btn.disabled = true;
      try {
        await api('api/password', { current: cur.value, password: p1.value });
        toast('Паролата е сменена. Другите ви устройства излизат от админа.');
        state.view = 'bookings';
        renderMain();
      } catch (x) {
        if (x.message !== '401') err.textContent = x.message;
      } finally {
        btn.disabled = false;
      }
    } },
    h('h1', null, 'Моята парола'),
    h('p', { class: 'muted' }, `Потребител: ${state.user} · ${ROLE_LABEL[state.role] || ''}`),
    h('label', null, 'Сегашна парола', cur),
    h('label', null, 'Нова парола (поне 10 знака)', p1),
    h('label', null, 'Новата още веднъж', p2),
    btn,
    err));
  cur.focus();
}

// ---------- началната страница: лента, промоции, контакти, снимки на курортите ----------
const AREA_NAMES = { SIDE: 'Сиде', BELEK: 'Белек', ANTALYA: 'Анталия', ALANYA: 'Алания', KEMER: 'Кемер', BODRUM: 'Бодрум', MARMARIS: 'Мармарис', FETHIYE: 'Фетие', KUSADASI: 'Кушадасъ', DIDIM: 'Дидим', CESME: 'Чешме', IZMIR: 'Измир', DALAMAN: 'Даламан', CANAKKALE: 'Чанаккале', AYDIN: 'Айдън', BALIKESIR: 'Балъкесир' };
const isoToBg = (d) => (d ? d.split('-').reverse().join('.') : '');

async function renderHomeView() {
  const box = h('div', null, h('p', { class: 'muted empty' }, 'Зареждане…'));
  fill($app, header(), box);
  let r;
  try {
    r = await api('api/home');
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
    return;
  }
  drawHome(box, r);
}

function drawHome(box, r) {
  const act = async (path, body, msg) => {
    try {
      const res = await api(path, body);
      drawHome(box, res);
      if (msg) toast(msg);
      return true;
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
      return false;
    }
  };

  // лентата под търсачката
  const bText = h('input', { value: r.banner.text, maxlength: '160', placeholder: 'напр. Ранни записвания Лято 2027 – до −25%', 'aria-label': 'Текст на лентата', class: 'h-wide' });
  const bCode = h('input', { value: r.banner.code, maxlength: '20', placeholder: 'промо код (по желание)', 'aria-label': 'Промо код на лентата', class: 'promo-code h-code' });
  const bOn = h('input', { type: 'checkbox', checked: r.banner.active });
  const banner = h('section', { class: 'markup-box' },
    h('h2', { class: 'set-title' }, 'Лента под търсачката'),
    h('form', { class: 'promo-form', onsubmit: (e) => { e.preventDefault(); act('api/banner', { text: bText.value, code: bCode.value, active: bOn.checked }, 'Лентата е записана'); } },
      bText, bCode, h('label', { class: 'inline' }, bOn, ' показвай'), h('button', { class: 'primary', type: 'submit' }, 'Запиши')),
    h('p', { class: 'muted small' }, 'Цветна лента най-горе на сайта. С промо код до нея има бутон „Използвай кода“.'));

  // промоции
  const sel = { hotel: null, image: '' };
  const hq = h('input', { placeholder: 'Хотел: име или H-номер…', 'aria-label': 'Хотел за промоцията', class: 'h-wide' });
  const hres = h('div', { class: 'picker' });
  const chosen = h('div', { class: 'h-chosen' });
  const photos = h('div', { class: 'h-photos' });
  const title = h('input', { maxlength: '80', placeholder: 'Заглавие, напр. Дете до 12 г. безплатно', 'aria-label': 'Заглавие', class: 'h-wide' });
  const badge = h('input', { maxlength: '30', placeholder: 'Етикет, напр. −20%', 'aria-label': 'Етикет', class: 'h-badge' });
  const text = h('textarea', { maxlength: '300', rows: '2', placeholder: 'Кратко описание (по желание)', 'aria-label': 'Описание' });
  const code = h('input', { maxlength: '20', placeholder: 'промо код (по желание)', 'aria-label': 'Промо код', class: 'promo-code h-code' });
  const until = h('input', { maxlength: '10', placeholder: 'валидна до дд.мм.гггг', 'aria-label': 'Валидна до', class: 'promo-until' });
  const choose = async (x) => {
    sel.hotel = x;
    sel.image = '';
    fill(hres);
    hq.value = '';
    fill(chosen, h('strong', null, x.name), h('span', { class: 'muted' }, ` · ${x.id} · ${AREA_NAMES[x.area] || x.area}`));
    fill(photos, h('span', { class: 'muted small' }, 'Снимки…'));
    try {
      const p = await api(`api/hotel-photos/${x.id}`);
      if (!p.photos.length) return fill(photos, h('span', { class: 'muted small' }, 'Хотелът няма снимки на сайта – промоцията ще е без снимка.'));
      const pickPhoto = (ph, el) => {
        sel.image = ph.big;
        for (const b of photos.querySelectorAll('button')) b.classList.toggle('on', b === el);
      };
      fill(photos, h('span', { class: 'muted small' }, 'Снимка:'), p.photos.map((ph, i) => {
        const b = h('button', { type: 'button', class: `h-ph${i === 0 ? ' on' : ''}`, 'aria-label': `Снимка ${i + 1}`, onclick: () => pickPhoto(ph, b) }, h('img', { src: ph.thumb, alt: '' }));
        return b;
      }));
      sel.image = p.photos[0].big;
    } catch (e) {
      if (e.message !== '401') fill(photos, h('span', { class: 'error' }, e.message));
    }
  };
  hq.addEventListener('input', debounce(async () => {
    const q = hq.value.trim();
    if (q.length < 2) return fill(hres);
    try {
      const res = await api(`api/catalog?q=${encodeURIComponent(q)}`);
      fill(hres, res.hotels.length ? res.hotels.slice(0, 8).map((x) => h('button', { type: 'button', class: 'pick', onclick: () => choose(x) }, h('strong', null, x.name), ` · ${x.id} · ${AREA_NAMES[x.area] || x.area}`)) : h('span', { class: 'muted small' }, 'Няма такъв хотел.'));
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  }, 300));
  const addForm = h('form', { class: 'promo-add', onsubmit: async (e) => {
    e.preventDefault();
    if (!sel.hotel) return toast('Изберете хотел', 'bad');
    await act('api/promotions', { hotelId: sel.hotel.id, title: title.value, badge: badge.value, text: text.value, code: code.value, until: until.value, image: sel.image }, 'Промоцията е добавена');
  } },
  hq, hres, chosen, photos,
  h('div', { class: 'promo-form' }, title, badge),
  text,
  h('div', { class: 'promo-form' }, code, until, h('button', { class: 'primary', type: 'submit' }, 'Добави промоция')));

  const rows = r.promotions.map((p, i) => h('tr', { class: p.live ? '' : 'muted' },
    h('td', null, p.thumb ? h('img', { class: 'cthumb', src: p.thumb, alt: '' }) : h('div', { class: 'cthumb' })),
    h('td', null, h('strong', null, p.title), p.badge ? h('span', { class: 'badge s-pending' }, ` ${p.badge}`) : null,
      h('div', { class: 'muted small' }, `${p.name} · ${AREA_NAMES[p.area] || p.area}`),
      p.text ? h('div', { class: 'small' }, p.text) : null),
    h('td', null, p.code ? h('span', { class: 'mono' }, p.code) : h('span', { class: 'muted' }, 'без код'), h('div', { class: 'muted small' }, p.until ? `до ${isoToBg(p.until)}` : 'без срок')),
    h('td', null, h('span', { class: `badge ${p.live ? 's-confirmed' : 's-cancelled'}` }, p.live ? 'на сайта' : p.active === false ? 'спряна' : 'изтекла')),
    h('td', { class: 'num' },
      h('button', { class: 'small-btn', disabled: i === 0, 'aria-label': 'По-нагоре', onclick: () => act(`api/promotions/${p.id}/up`, {}) }, '↑'), ' ',
      h('button', { class: 'small-btn', disabled: i === r.promotions.length - 1, 'aria-label': 'По-надолу', onclick: () => act(`api/promotions/${p.id}/down`, {}) }, '↓'), ' ',
      h('button', { class: 'small-btn', onclick: () => act(`api/promotions/${p.id}/${p.active === false ? 'on' : 'off'}`, {}) }, p.active === false ? 'Пусни' : 'Спри'), ' ',
      h('button', { class: 'small-btn danger', onclick: () => confirm(`Да изтрия ли промоцията „${p.title}“?`) && act(`api/promotions/${p.id}/delete`, {}, 'Изтрита') }, 'Изтрий'))));
  const promos = h('section', { class: 'markup-box' },
    h('h2', { class: 'set-title' }, 'Промоции'),
    h('p', { class: 'muted small' }, 'Показват се на началната страница по този ред, а хотелът получава етикет в резултатите и на страницата си. Промоцията не сменя цената сама – отстъпката е в промо кода (ако има) или в цената на оператора.'),
    addForm,
    r.promotions.length ? h('table', { class: 'promo-table' }, h('tbody', null, rows)) : h('p', { class: 'muted small' }, 'Още няма промоции.'));

  // контакти
  const C = [['phone', 'Телефон'], ['viber', 'Viber'], ['whatsapp', 'WhatsApp'], ['email', 'Имейл'], ['emergency', 'Телефон за спешни случаи'], ['hours', 'Работно време (общо)'], ['address', 'Адрес (ако няма офиси по-долу)']];
  const L = [['company', 'Юридическо име, напр. „… ООД“'], ['eik', 'ЕИК'], ['license', 'Лиценз на туроператор'], ['seat', 'Седалище, кратко: град, улица, №'], ['bank', 'Банкова сметка: банка · IBAN · BIC']];
  const LONG = { address: '200', seat: '200', bank: '200' };
  const cIn = Object.fromEntries([...C, ...L].map(([k, l]) => [k, h('input', { value: r.contacts[k] || '', 'aria-label': l, placeholder: l, maxlength: LONG[k] || '100' })]));
  const missing = L.filter(([k]) => ['company', 'eik', 'license'].includes(k) && !r.contacts[k]).map(([, l]) => l.split(/[,–(]/)[0].trim());
  const contacts = h('section', { class: 'markup-box' },
    h('h2', { class: 'set-title' }, 'Контакти и фирмени данни'),
    h('form', { class: 'h-contacts', novalidate: true, onsubmit: (e) => { e.preventDefault(); act('api/contacts', Object.fromEntries([...C, ...L].map(([k]) => [k, cIn[k].value])), 'Записано'); } },
      C.map(([k, l]) => h('label', null, h('span', { class: 'muted small' }, l), cIn[k])),
      h('h3', { class: 'h-sub' }, 'Фирмени данни'),
      L.map(([k, l]) => h('label', { class: /seat|bank/.test(k) ? 'h-span2' : null }, h('span', { class: 'muted small' }, l), cIn[k])),
      h('div', null, h('button', { class: 'primary', type: 'submit' }, 'Запиши'))),
    missing.length ? h('p', { class: 'flag' }, `Липсва: ${missing.join(', ')}. Без тях футърът не показва кой получава данните на клиента.`) : null,
    h('p', { class: 'muted small' }, 'Във футъра и на страницата „Контакти“ на сайта (kontakti/). Общите условия и политиката за поверителност са страници на сайта – текстът им е в src/site/legal/. Празните полета не се показват.'));

  // офисите – в долната част на сайта, в този ред
  const OF = [['name', 'Име, напр. Офис Варна', 60], ['city', 'Град', 40], ['address', 'Адрес', 200], ['phones', 'Телефони, със запетая', 120], ['email', 'Имейл', 100], ['hours', 'Работно време', 120], ['geo', 'Координати за картата, напр. 42.70603, 23.31408', 40]];
  const rowsOf = r.offices.map((o) => ({ ...o }));
  const officeBox = h('div', { class: 'h-offices' });
  const drawOffices = () => fill(officeBox, rowsOf.map((o, i) => h('fieldset', { class: 'h-office' },
    h('legend', null, o.name || `Офис ${i + 1}`),
    OF.map(([k, l, n]) => h('label', { class: k === 'address' || k === 'phones' ? 'h-span2' : null }, h('span', { class: 'muted small' }, l),
      h('input', { value: o[k] || '', maxlength: String(n), 'aria-label': l, oninput: (e) => (o[k] = e.target.value) }))),
    h('div', { class: 'h-office-btns' },
      h('button', { type: 'button', class: 'small-btn', disabled: i === 0, 'aria-label': 'По-нагоре', onclick: () => { [rowsOf[i - 1], rowsOf[i]] = [rowsOf[i], rowsOf[i - 1]]; drawOffices(); } }, '↑'), ' ',
      h('button', { type: 'button', class: 'small-btn', disabled: i === rowsOf.length - 1, 'aria-label': 'По-надолу', onclick: () => { [rowsOf[i + 1], rowsOf[i]] = [rowsOf[i], rowsOf[i + 1]]; drawOffices(); } }, '↓'), ' ',
      h('button', { type: 'button', class: 'small-btn danger', onclick: () => { rowsOf.splice(i, 1); drawOffices(); } }, 'Махни')))));
  drawOffices();
  const offices = h('section', { class: 'markup-box' },
    h('h2', { class: 'set-title' }, 'Офиси'),
    h('p', { class: 'muted small' }, 'В долната част на сайта, в този ред – само градът и един телефон – мобилният (087…, 088…, 089…), а ако няма – първият. На страницата „Контакти“ – всичко и карта с офисите (координатите: десен бутон върху мястото в Google Maps → първият ред). Промените важат след „Запиши офисите“.'),
    officeBox,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'small-btn', onclick: () => { rowsOf.push({}); drawOffices(); } }, '+ Добави офис'),
      h('button', { type: 'button', class: 'primary', onclick: () => act('api/offices', { offices: rowsOf }, 'Офисите са записани') }, 'Запиши офисите')));

  // снимки на курортите
  const aSel = h('select', { 'aria-label': 'Курорт' }, Object.entries(AREA_NAMES).map(([k, n]) => h('option', { value: k }, n)));
  const aUrl = h('input', { placeholder: `${r.siteUrl}/img/…jpg`, 'aria-label': 'Адрес на снимката', class: 'h-wide' });
  const custom = Object.entries(r.areaImages);
  const videos = Object.entries(r.areaVideos || {});
  const credits = r.areaVideoCredits || {};
  const vCredit = h('input', { placeholder: 'Източник, напр. GoTürkiye', maxlength: '60', 'aria-label': 'Източник на видеото' });
  // снимката на първия екран
  const cIn2 = h('input', { value: r.cover.hotelId || '', placeholder: 'H-номер, напр. H545', 'aria-label': 'Хотел за първия екран', class: 'promo-code' });
  const coverBox = h('section', { class: 'markup-box' },
    h('h2', { class: 'set-title' }, 'Снимка на първия екран'),
    h('p', { class: 'muted small' }, 'Хотелът, чиято снимка е на първия екран (името и курортът му са върху нея). Снимките от нашия сайт са до 1000 px и на широк екран са размазани – качете оригинал от хотела: JPEG, 2400–3000 px широк, до 6 MB. Кадър с плажа, архитектурата или гледката; без 3D визуализации. Празно – автоматично.'),
    r.cover.hotelId ? h('p', null, h('img', { src: mediaSrc(r.cover.image || r.cover.thumb || ''), alt: '', class: 'cover-thumb' }),
      h('small', { class: 'muted' }, `${r.cover.name} · ${AREA_NAMES[r.cover.area] || r.cover.area} · ${r.cover.image ? 'оригинал от хотела' : 'снимка от нашия сайт (до 1000 px)'}`)) : null,
    h('form', { class: 'promo-form', onsubmit: (e) => { e.preventDefault(); act('api/cover', { hotelId: cIn2.value, image: r.cover.hotelId === cIn2.value.trim().toUpperCase() ? r.cover.image || '' : '' }, 'Записано'); } }, cIn2, h('button', { class: 'primary', type: 'submit' }, 'Запиши'),
      r.cover.hotelId ? fileButton('Качи оригинал от хотела', (res) => act('api/cover', { hotelId: r.cover.hotelId, image: res.url }, 'Снимката е на първия екран')) : null,
      r.cover.image ? h('button', { type: 'button', class: 'small-btn', onclick: () => act('api/cover', { hotelId: r.cover.hotelId, image: '' }, 'Пак снимката от сайта') }, 'Махни оригинала') : null));

  const areaImgs = h('section', { class: 'markup-box' },
    h('h2', { class: 'set-title' }, 'Снимки на курортите'),
    h('p', { class: 'muted small' }, `По подразбиране е снимката на най-добрия хотел в курорта. Тук може да се сложи друга – от нашия сайт (${r.siteUrl}) или качен оригинал (JPEG, поне 1600 px, до 6 MB). Празен адрес връща подразбиращата се.`),
    h('form', { class: 'promo-form', onsubmit: (e) => { e.preventDefault(); act('api/area-image', { area: aSel.value, url: aUrl.value }, 'Записано'); } }, aSel, aUrl, h('button', { class: 'primary', type: 'submit' }, 'Запиши'),
      fileButton('Качи оригинал за курорта', (res) => act('api/area-image', { area: aSel.value, url: res.url }, `${AREA_NAMES[aSel.value] || aSel.value}: снимката е сменена`)),
      vCredit,
      fileButton('Качи видео за курорта', (res) => act('api/area-video', { area: aSel.value, url: res.url, credit: vCredit.value }, `${AREA_NAMES[aSel.value] || aSel.value}: видеото е горе на страницата на курорта`), true)),
    h('p', { class: 'muted small' }, 'Видеото (MP4, до 40 MB, най-добре 1920 px и 15–30 секунди без звук) е горе на страницата на курорта, под заглавието – само на компютър; на телефона остава снимката. Качвайте само видео, за което имаме права. Източникът (напр. GoTürkiye) е долу вдясно на видеото – „Видео: GoTürkiye“; празно – без надпис.'),
    videos.length ? h('ul', { class: 'h-imgs' }, videos.map(([a, u]) => {
      const cr = h('input', { value: credits[a] || '', placeholder: 'Източник', maxlength: '60', 'aria-label': `Източник на видеото – ${AREA_NAMES[a] || a}` });
      return h('li', null, h('video', { src: mediaSrc(u), muted: '', preload: 'metadata' }), h('span', null, `${AREA_NAMES[a] || a} – видео`), cr,
        h('button', { class: 'small-btn', onclick: () => act('api/area-video', { area: a, url: u, credit: cr.value }, 'Записано') }, 'Запиши'), ' ',
        h('button', { class: 'small-btn', onclick: () => act('api/area-video', { area: a, url: '' }, 'Видеото е махнато') }, 'Махни'));
    })) : null,
    custom.length ? h('ul', { class: 'h-imgs' }, custom.map(([a, u]) => h('li', null, h('img', { src: mediaSrc(u), alt: '' }), h('span', null, AREA_NAMES[a] || a),
      h('button', { class: 'small-btn', onclick: () => act('api/area-image', { area: a, url: '' }, 'Махната') }, 'Махни')))) : null);

  const hotBox = h('section', { class: 'markup-box' });
  fill(box, banner, coverBox, promos, hotBox, contacts, offices, areaImgs);
  drawHot(hotBox);
}

// „Горещи цени“: състояние, на сайта или не, „Обнови сега“ (докато върви – опресняване на 5 сек)
let hotTimer = null;
async function drawHot(box) {
  clearTimeout(hotTimer);
  let r;
  try {
    r = await api('api/hot');
  } catch (e) {
    if (e.message !== '401') fill(box, h('p', { class: 'error' }, e.message));
    return;
  }
  const act = async (path, body = {}, msg) => {
    try {
      await api(`api/hot/${path}`, body);
      if (msg) toast(msg);
      drawHot(box);
      return true;
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
      return false;
    }
  };
  const errs = Object.entries(r.errors || {});
  const areas = r.areas.map((a) => AREA_NAMES[a] || a).join(', ');
  const plusDays = (iso, n) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  // датите от админа – всяка с хотелите си
  const dateCard = (d) => {
    const q = h('input', { placeholder: 'Добави хотел: име или H-номер…', 'aria-label': `Хотел за ${isoToBg(d.date)}` });
    const res = h('div', { class: 'picker' });
    q.addEventListener('input', debounce(async () => {
      const v = q.value.trim();
      if (v.length < 2) return fill(res);
      try {
        const c = await api(`api/catalog?q=${encodeURIComponent(v)}`);
        fill(res, c.hotels.length ? c.hotels.slice(0, 8).map((x) => h('button', { type: 'button', class: 'pick', onclick: () => act(`dates/${d.id}/hotels`, { hotelId: x.id, action: 'add' }) },
          h('strong', null, x.name), ` · ${x.id} · ${AREA_NAMES[x.area] || x.area}`)) : h('span', { class: 'muted small' }, 'Няма такъв хотел.'));
      } catch (e) {
        if (e.message !== '401') toast(e.message, 'bad');
      }
    }, 300));
    return h('article', { class: 'hd-card' },
      h('div', { class: 'hd-head' },
        h('strong', null, `${isoToBg(d.date)} – ${isoToBg(plusDays(d.date, d.nights))}`),
        h('span', { class: 'muted' }, ` · ${d.nights} нощ. · ${d.adults} възр.`),
        d.label ? h('span', { class: 'badge s-pending' }, d.label) : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'small-btn danger', onclick: () => confirm(`Да изтрия ли датата ${isoToBg(d.date)}?`) && act(`dates/${d.id}/delete`, {}, 'Датата е изтрита') }, 'Изтрий датата')),
      d.hotels.length
        ? h('ol', { class: 'hd-hotels' }, d.hotels.map((x, i) => h('li', null,
          h('span', null, h('strong', null, x.name), h('span', { class: 'muted small' }, ` · ${x.id} · ${AREA_NAMES[x.area] || x.area}`)),
          h('span', { class: 'hd-acts' },
            h('button', { class: 'small-btn', disabled: i === 0, 'aria-label': 'По-нагоре', onclick: () => act(`dates/${d.id}/hotels`, { hotelId: x.id, action: 'up' }) }, '↑'),
            h('button', { class: 'small-btn', disabled: i === d.hotels.length - 1, 'aria-label': 'По-надолу', onclick: () => act(`dates/${d.id}/hotels`, { hotelId: x.id, action: 'down' }) }, '↓'),
            h('button', { class: 'small-btn danger', 'aria-label': `Махни ${x.name}`, onclick: () => act(`dates/${d.id}/hotels`, { hotelId: x.id, action: 'delete' }) }, '×')))))
        : h('p', { class: 'muted small' }, `Хотели: автоматично – най-евтините 4–5* в ${areas}. Или изберете сами:`),
      q, res);
  };

  const dIn = h('input', { placeholder: 'настаняване дд.мм.гггг', maxlength: '10', 'aria-label': 'Дата на настаняване', class: 'promo-until' });
  const nIn = h('input', { type: 'number', min: '1', max: '30', value: '7', 'aria-label': 'Нощувки', class: 'promo-val' });
  const aIn = h('input', { type: 'number', min: '1', max: '6', value: '2', 'aria-label': 'Възрастни', class: 'promo-val' });
  const lIn = h('input', { maxlength: '30', placeholder: 'надпис (по желание), напр. Майски празници', 'aria-label': 'Надпис', class: 'promo-note' });
  const addForm = h('form', { class: 'promo-form', onsubmit: async (e) => {
    e.preventDefault();
    if (await act('dates', { date: dIn.value, nights: nIn.value, adults: aIn.value, label: lIn.value }, 'Датата е добавена')) dIn.value = '';
  } }, dIn, h('label', { class: 'inline' }, nIn, ' нощ.'), h('label', { class: 'inline' }, aIn, ' възр.'), lIn, h('button', { class: 'primary', type: 'submit' }, 'Добави дата'));

  fill(box,
    h('h2', { class: 'set-title' }, 'Горещи цени'),
    h('p', { class: 'muted small' }, 'Всяка нощ сървърът търси цените за датите по-долу и ги показва на началната страница (всяка дата е отделен раздел). При клик клиентът вижда цената на живо.'),
    h('div', { class: 'markup-row' },
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: r.enabled, onchange: (e) => act(e.target.checked ? 'on' : 'off') }), ' показвай на сайта'),
      h('button', { class: 'primary', disabled: r.running, onclick: () => act('run') }, r.running ? 'Търси…' : 'Обнови сега'),
      h('span', { class: 'muted small' }, r.running && r.progress ? `${r.progress.now} (${r.progress.done + 1} от ${r.progress.total})` : r.at ? `Последно: ${when(r.at)}, ${r.items} хотела, ${Math.round(r.ms / 60000) || '<1'} мин` : 'Още не е търсено')),
    errs.length ? h('p', { class: 'error small' }, `Неуспешни: ${errs.map(([k, v]) => `${k} – ${v}`).join('; ')}`) : null,
    h('h3', { class: 'hd-title' }, 'Дати'),
    r.plan.length ? h('div', { class: 'hd-list' }, r.plan.map(dateCard))
      : h('p', { class: 'muted small' }, `Няма избрани дати – търси автоматично за ${r.autoDates.map(isoToBg).join(', ')} (7 нощувки, 2 възрастни), най-евтините 4–5* в ${areas}.`),
    addForm,
    h('p', { class: 'muted small' }, 'Промените влизат при следващото търсене (всяка нощ) – или натиснете „Обнови сега“. Минала дата не се показва; когато всички избрани дати минат, търси пак автоматично.'));
  if (r.running) hotTimer = setTimeout(() => document.body.contains(box) && drawHot(box), 5000);
}

// ---------- промо кодове ----------
async function renderPromos(box) {
  let r;
  try {
    r = await api('api/promos');
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
    return;
  }
  const code = h('input', { placeholder: 'КОД, напр. ЛЯТО10', maxlength: '20', 'aria-label': 'Промо код', class: 'promo-code' });
  const type = h('select', { 'aria-label': 'Вид отстъпка' }, h('option', { value: 'pct' }, '%'), h('option', { value: 'eur' }, '€'));
  const value = h('input', { type: 'number', min: '1', step: '0.5', placeholder: '10', 'aria-label': 'Отстъпка', class: 'promo-val' });
  const until = h('input', { placeholder: 'валиден до дд.мм.гггг', maxlength: '10', 'aria-label': 'Валиден до', class: 'promo-until' });
  const note = h('input', { placeholder: 'бележка (по желание)', maxlength: '200', 'aria-label': 'Бележка', class: 'promo-note' });
  const act = async (path, body = {}) => {
    try {
      await api(path, body);
      renderPromos(box);
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const rows = r.promos.map((p) => h('tr', { class: p.valid ? '' : 'muted' },
    h('td', null, h('strong', { class: 'mono' }, p.code), p.note ? h('div', { class: 'muted small' }, p.note) : null),
    h('td', null, p.label),
    h('td', null, p.until ? `до ${day(p.until)}` : 'без срок'),
    h('td', null, h('span', { class: `badge ${p.valid ? 's-confirmed' : 's-cancelled'}` }, p.valid ? 'важи' : p.active === false ? 'спрян' : 'изтекъл')),
    h('td', { class: 'num' }, `${p.uses} рез.`),
    h('td', { class: 'num' },
      h('button', { class: 'small-btn', onclick: () => act(`api/promos/${encodeURIComponent(p.code)}/${p.active === false ? 'on' : 'off'}`) }, p.active === false ? 'Пусни' : 'Спри'), ' ',
      h('button', { class: 'small-btn danger', onclick: () => confirm(`Да изтрия ли ${p.code}?`) && act(`api/promos/${encodeURIComponent(p.code)}/delete`) }, 'Изтрий'))));
  fill(box, 
    h('h2', { class: 'set-title' }, 'Промо кодове'),
    h('form', { class: 'promo-form', onsubmit: (e) => {
      e.preventDefault();
      act('api/promos', { code: code.value, type: type.value, value: value.value, until: until.value, note: note.value });
    } }, code, h('span', { class: 'promo-val-wrap' }, '−', value, type), until, note, h('button', { class: 'primary', type: 'submit' }, 'Добави')),
    r.promos.length ? h('table', { class: 'promo-table' }, h('tbody', null, rows)) : h('p', { class: 'muted small' }, 'Още няма промо кодове.'),
    h('p', { class: 'muted small' }, 'Отстъпката е от цената на сайта (с надценката). Цената с промо код никога не пада под нетната цена на оператора.'));
}

// ---------- популярни хотели на заглавната страница ----------
async function renderPopular(box) {
  let r;
  try {
    r = await api('api/popular');
  } catch (e) {
    if (e.message !== '401') toast(e.message, 'bad');
    return;
  }
  const act = async (path, body = {}, msg = '') => {
    try {
      await api(path, body);
      if (msg) toast(msg);
      renderPopular(box);
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  };
  const results = h('div', { class: 'presults' });
  const taken = new Set(r.hotels.map((x) => x.hotelId));
  const input = h('input', { type: 'search', placeholder: 'Добави хотел: име или H-номер', 'aria-label': 'Добави популярен хотел', oninput: debounce(find, 250) });
  async function find() {
    if (input.value.trim().length < 2) return fill(results);
    try {
      const f = await api(`api/catalog?q=${encodeURIComponent(input.value)}`);
      const list = f.hotels.filter((y) => !taken.has(y.id));
      fill(results, ...(list.length ? list.map((y) => h('button', { class: 'pick', onclick: () => act('api/popular', { hotelId: y.id }, `${y.name} е в популярните`) },
        h('strong', null, y.name), ` ${y.stars ? '★'.repeat(y.stars) : ''} · ${AREA_BG[y.area] || y.area} · ${y.id}`)) : [h('span', { class: 'muted small' }, 'Няма такъв хотел в каталога.')]));
    } catch (e) {
      if (e.message !== '401') toast(e.message, 'bad');
    }
  }
  const n = r.hotels.length;
  const rows = r.hotels.map((x, i) => h('div', { class: `pop-row${x.problem ? ' off' : ''}` },
    h('span', { class: 'pop-n muted' }, String(i + 1)),
    x.image ? h('img', { class: 'cthumb', src: x.image, alt: '', loading: 'lazy' }) : h('div', { class: 'cthumb' }),
    h('span', { class: 'pop-name' }, h('strong', null, x.name), x.stars ? ` ${'★'.repeat(x.stars)}` : '',
      h('small', { class: 'muted' }, ` · ${AREA_BG[x.area] || x.area} · ${x.hotelId}`),
      x.problem ? h('span', { class: 'flag pop-flag' }, `не се вижда: ${x.problem}`) : !x.image ? h('span', { class: 'flag pop-flag' }, 'без снимка') : null),
    h('span', { class: 'pop-btns' },
      h('button', { class: 'small-btn', disabled: i === 0, 'aria-label': 'Нагоре', onclick: () => act(`api/popular/${x.hotelId}/up`) }, '↑'), ' ',
      h('button', { class: 'small-btn', disabled: i === n - 1, 'aria-label': 'Надолу', onclick: () => act(`api/popular/${x.hotelId}/down`) }, '↓'), ' ',
      h('button', { class: 'small-btn danger', onclick: () => confirm(`Да махна ли ${x.name} от популярните?`) && act(`api/popular/${x.hotelId}/delete`) }, 'Махни'))));
  fill(box,
    h('h2', { class: 'set-title' }, 'Популярни хотели'),
    h('p', { class: 'muted small' }, 'Показват се на заглавната страница на сайта в този ред (до 12). Клиентът избира хотел и дати и търси направо в него.'),
    h('div', { class: 'picker' }, input, results),
    n ? h('div', { class: 'pop-list' }, rows) : h('p', { class: 'muted small' }, 'Още няма популярни хотели – секцията не се показва на сайта.'));
}

// ---------- общи ----------
async function logout() {
  stopRefresh();
  await api('api/logout', {}).catch(() => {});
  state.user = null;
  state.role = null;
  state.view = 'bookings';
  renderLogin();
}

function startRefresh() {
  stopRefresh();
  state.timer = setInterval(() => document.visibilityState === 'visible' && loadList(), REFRESH_MS);
}
function stopRefresh() {
  clearInterval(state.timer);
}

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

// ---------- старт ----------
(async () => {
  try {
    const r = await fetch('api/me', { credentials: 'same-origin' });
    if (r.ok) {
      const me = await r.json();
      state.user = me.user;
      state.role = me.role;
      renderMain();
    } else renderLogin();
  } catch {
    renderLogin('Няма връзка със сървъра.');
  }
})();
