// Админ за служителите: резервации с доставчика и нетната цена, смяна на статуса.
//
//   GET  /admin/                              страницата (src/admin/static)
//   POST /admin/api/login  { user, password }  вход – бисквитка tcb_sid (HttpOnly, SameSite=Strict)
//   POST /admin/api/logout
//   GET  /admin/api/me
//   GET  /admin/api/bookings?status=pending&q=…
//   GET  /admin/api/bookings/:id
//   POST /admin/api/bookings/:id/status  { status, supplierRef?, comment? }
//   POST /admin/api/bookings/:id/comment { comment }
//   GET  /admin/api/users                     потребители (само администратор)
//   POST /admin/api/users { name, password, role }        нов потребител (само администратор)
//   POST /admin/api/users/:name/password|role|delete     (само администратор)
//   POST /admin/api/password { current, password }       собствената парола (всеки)
//   GET  /admin/api/home                      промоции, лента, контакти, снимки на курортите (началната страница)
//   POST /admin/api/promotions, /promotions/:id/on|off|delete|up|down, /banner, /contacts, /offices, /area-image
//   GET  /admin/api/hot, POST /admin/api/hot/run|on|off      „Горещи цени“
//   POST /admin/api/hot/dates, /hot/dates/:id/delete, /hot/dates/:id/hotels { hotelId, action }
//
// Страницата ползва само относителни адреси – работи и зад Caddy с handle_path (напр. /booking/admin/).
const fs = require('fs');
const path = require('path');
const { HttpError, sendJson, readJson, readRaw, clientIp, isHttps, parseCookies } = require('../api/http');
const { MAX_BYTES: MEDIA_MAX, VIDEO_MAX, isMediaUrl, isVideoUrl } = require('../media');
const { Sessions, LoginGuard, ROLES } = require('../auth');
const { NEXT, STATUSES } = require('../bookings/store');
const { toLatin } = require('./translit');
const { parsePromo, promoLabel, promoValid } = require('../promo');
const { parsePromotion, promotionLive } = require('../promotions');

const COOKIE = 'tcb_sid';
const STATIC_DIR = path.join(__dirname, 'static');
const STATIC = {
  '/admin/': ['index.html', 'text/html; charset=utf-8'],
  '/admin/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/admin/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const pageHeaders = (siteUrl) => ({
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:${siteUrl ? ` ${new URL(siteUrl).origin}` : ''}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
});

// content/catalog – по желание: преглед на снимките от сайта и връзките им с каталога
function createAdmin({ bookings, users, content, catalog, catalogJob, settings, media = null, rooms, hot = null, opNames = {}, siteUrl = '', sessions = new Sessions(), guard = new LoginGuard(), log = console }) {
  const PAGE_HEADERS = pageHeaders(siteUrl);
  const files = Object.fromEntries(Object.entries(STATIC).map(([url, [f, type]]) => [url, { body: fs.readFileSync(path.join(STATIC_DIR, f)), type }]));

  const routes = [
    ['POST', /^\/admin\/api\/login$/, login, { public: true }],
    ['POST', /^\/admin\/api\/logout$/, logout, { public: true }],
    ['GET', /^\/admin\/api\/me$/, ({ user, role }) => ({ user, role })],
    ['POST', /^\/admin\/api\/password$/, ownPassword],
    ['GET', /^\/admin\/api\/users$/, userList, { admin: true }],
    ['POST', /^\/admin\/api\/users$/, userAdd, { admin: true }],
    ['POST', /^\/admin\/api\/users\/([a-z0-9._-]{2,32})\/(password|role|delete)$/, userAction, { admin: true }],
    ['GET', /^\/admin\/api\/bookings$/, list],
    ['GET', /^\/admin\/api\/bookings\/(TCB-\d+)$/, detail],
    ['POST', /^\/admin\/api\/bookings\/(TCB-\d+)\/status$/, setStatus],
    ['POST', /^\/admin\/api\/bookings\/(TCB-\d+)\/comment$/, comment],
    ['GET', /^\/admin\/api\/content$/, contentList],
    ['POST', /^\/admin\/api\/content\/(\d+)\/(confirm|unlink|link)$/, contentAction],
    ['GET', /^\/admin\/api\/catalog$/, catalogSearch],
    ['GET', /^\/admin\/api\/catalog\/review$/, catalogReview],
    ['GET', /^\/admin\/api\/catalog\/duplicates$/, dupList],
    ['POST', /^\/admin\/api\/catalog\/duplicates\/(merge|ignore)$/, dupAction],
    ['GET', /^\/admin\/api\/rooms$/, roomsList],
    ['POST', /^\/admin\/api\/rooms\/(H\d+)\/(map|name|reviewed)$/, roomsAction],
    ['GET', /^\/admin\/api\/areas$/, areaList],
    ['POST', /^\/admin\/api\/markup$/, markupSet],
    ['GET', /^\/admin\/api\/promos$/, promoList],
    ['POST', /^\/admin\/api\/promos$/, promoAdd],
    ['POST', /^\/admin\/api\/promos\/([^/]{1,60})\/(on|off|delete)$/, promoAction],
    ['GET', /^\/admin\/api\/home$/, homeSettings],
    ['POST', /^\/admin\/api\/promotions$/, promotionAdd],
    ['POST', /^\/admin\/api\/promotions\/(P[a-z0-9]{3,20})\/(on|off|delete|up|down)$/, promotionAction],
    ['POST', /^\/admin\/api\/banner$/, bannerSet],
    ['POST', /^\/admin\/api\/contacts$/, contactsSet],
    ['POST', /^\/admin\/api\/offices$/, officesSet],
    ['POST', /^\/admin\/api\/area-image$/, areaImageSet],
    ['POST', /^\/admin\/api\/cover$/, coverSet],
    ['POST', /^\/admin\/api\/media$/, mediaUpload, { raw: true }],
    ['POST', /^\/admin\/api\/media-video$/, videoUpload, { raw: 'video' }],
    ['POST', /^\/admin\/api\/area-video$/, areaVideoSet],
    ['GET', /^\/admin\/api\/hotel-photos\/(H\d+)$/, hotelPhotos],
    ['GET', /^\/admin\/api\/hot$/, hotStatus],
    ['POST', /^\/admin\/api\/hot\/(run|on|off)$/, hotAction],
    ['POST', /^\/admin\/api\/hot\/dates$/, hotDateAdd],
    ['POST', /^\/admin\/api\/hot\/dates\/(D[a-z0-9]{3,20})\/delete$/, hotDateDelete],
    ['POST', /^\/admin\/api\/hot\/dates\/(D[a-z0-9]{3,20})\/hotels$/, hotDateHotels],
    ['POST', /^\/admin\/api\/areas\/([A-Z ]{2,40})$/, areaSet],
    ['GET', /^\/admin\/api\/popular$/, popularList],
    ['POST', /^\/admin\/api\/popular$/, popularAdd],
    ['POST', /^\/admin\/api\/popular\/(H\d+)\/(up|down|delete)$/, popularAction],
    ['GET', /^\/admin\/api\/catalog\/refresh$/, refreshStatus],
    ['POST', /^\/admin\/api\/catalog\/refresh$/, refreshStart],
    ['POST', /^\/admin\/api\/catalog\/(H\d+)\/(confirm|split|move)$/, catalogAction],
    ['POST', /^\/admin\/api\/catalog\/(H\d+)\/stars$/, catalogStars],
  ];

  async function admin(req, res, url) {
    try {
      if (url.pathname === '/admin') {
        // относително – запазва префикса на Caddy (/booking/admin -> /booking/admin/)
        res.writeHead(301, { Location: 'admin/' }).end();
        return;
      }
      const f = files[url.pathname];
      if (f) {
        if (req.method !== 'GET') throw new HttpError(405, 'Методът не е разрешен');
        res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length, ...PAGE_HEADERS });
        res.end(f.body);
        return;
      }
      let wrongMethod = false;
      for (const [method, re, fn, opt = {}] of routes) {
        const m = url.pathname.match(re);
        if (!m) continue;
        if (req.method !== method) {
          wrongMethod = true; // същият адрес може да е по-долу с друг метод (GET и POST на /catalog/refresh)
          continue;
        }
        const token = parseCookies(req)[COOKIE];
        const s = sessions.get(token);
        // потребител, изтрит от data/users.json, излиза веднага; правата се четат при всяка заявка
        const me = s ? users.get(s.user) : null;
        const user = me ? me.name : null;
        const role = me ? me.role : null;
        if (!user && !opt.public) throw new HttpError(401, 'Влезте отново');
        if (opt.admin && role !== 'admin') throw new HttpError(403, 'Само за администратор');
        const body = method !== 'POST' ? undefined : opt.raw === 'video' ? await readRaw(req, VIDEO_MAX + 1024, /^video\/mp4$/) : opt.raw ? await readRaw(req, MEDIA_MAX + 1024, /^image\//) : await readJson(req);
        const out = await fn({ req, res, url, query: Object.fromEntries(url.searchParams), match: m, body, user, role, token });
        sendJson(res, 200, out);
        return;
      }
      throw wrongMethod ? new HttpError(405, 'Методът не е разрешен') : new HttpError(404, 'Няма такъв адрес');
    } catch (e) {
      if (res.headersSent) return void res.end();
      if (e instanceof HttpError) sendJson(res, e.status, { error: e.message });
      else {
        log.error(`[admin] ${req.method} ${url.pathname}:`, e);
        sendJson(res, 500, { error: 'Вътрешна грешка' });
      }
    }
  }

  // ---------- вход ----------
  async function login({ req, res, body }) {
    const name = String((body && body.user) || '').trim().toLowerCase();
    const ip = clientIp(req);
    const keys = [`ip:${ip}`, `user:${name}`];
    if (guard.blocked(...keys)) {
      log.warn(`[admin] вход спрян за ${name} от ${ip} – много грешни опити`);
      throw new HttpError(429, 'Много грешни опити. Опитайте пак след 15 минути.');
    }
    const user = users.check(name, body && body.password);
    if (!user) {
      guard.fail(...keys);
      log.warn(`[admin] грешна парола за ${name} от ${ip}`);
      throw new HttpError(401, 'Грешно име или парола');
    }
    guard.reset(...keys);
    const token = sessions.create(user);
    const cookie = [`${COOKIE}=${token}`, 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=604800'];
    if (isHttps(req)) cookie.push('Secure');
    res.setHeader('Set-Cookie', cookie.join('; '));
    users.touch(user);
    log.info(`[admin] вход: ${user} от ${ip}`);
    return { user, role: users.get(user).role };
  }

  function logout({ res, token, user }) {
    sessions.destroy(token);
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    if (user) log.info(`[admin] изход: ${user}`);
    return { ok: true };
  }

  // ---------- потребители ----------
  const asBad = (fn) => {
    try {
      return fn();
    } catch (e) {
      throw new HttpError(400, e.message);
    }
  };

  function userList({ user }) {
    return { users: users.details().map((u) => ({ ...u, sessions: sessions.count(u.name), me: u.name === user })), roles: ROLES };
  }

  function userAdd({ body, user }) {
    const b = body || {};
    const u = asBad(() => users.create(b.name, b.password, b.role || 'staff', user));
    log.info(`[admin] ${user}: нов потребител ${u.name} (${u.role})`);
    return userList({ user });
  }

  function userAction({ match, body, user, token }) {
    const [, name, action] = match;
    const target = users.get(name);
    if (!target) throw new HttpError(404, 'Няма такъв потребител');
    const lastAdmin = target.role === 'admin' && users.admins().length === 1;
    const b = body || {};
    if (action === 'password') {
      asBad(() => users.setPassword(name, b.password));
      sessions.destroyUser(name, name === user ? token : null); // излиза навсякъде със старата парола
      log.info(`[admin] ${user}: нова парола на ${name}`);
    } else if (action === 'role') {
      if (name === user) throw new HttpError(400, 'Не можете да смените собствените си права');
      if (lastAdmin && b.role !== 'admin') throw new HttpError(400, 'Трябва да остане поне един администратор');
      asBad(() => users.setRole(name, b.role));
      log.info(`[admin] ${user}: права на ${name} -> ${b.role}`);
    } else if (action === 'delete') {
      if (name === user) throw new HttpError(400, 'Не можете да изтриете себе си');
      if (lastAdmin) throw new HttpError(400, 'Трябва да остане поне един администратор');
      users.remove(name);
      sessions.destroyUser(name);
      log.info(`[admin] ${user}: изтрит потребител ${name}`);
    }
    return userList({ user });
  }

  // собствената парола – със сегашната; грешните опити се броят като при входа
  function ownPassword({ req, body, user, token }) {
    const b = body || {};
    const keys = [`ip:${clientIp(req)}`, `user:${user}`];
    if (guard.blocked(...keys)) throw new HttpError(429, 'Много грешни опити. Опитайте пак след 15 минути.');
    if (!users.check(user, b.current)) {
      guard.fail(...keys);
      log.warn(`[admin] ${user}: грешна сегашна парола при смяна`);
      throw new HttpError(400, 'Грешна сегашна парола');
    }
    if (String(b.password || '') === String(b.current || '')) throw new HttpError(400, 'Новата парола е същата като старата');
    asBad(() => users.setPassword(user, b.password));
    sessions.destroyUser(user, token); // другите сесии излизат, тази остава
    log.info(`[admin] ${user}: смени паролата си`);
    return { ok: true };
  }

  // ---------- резервации ----------
  function list({ query }) {
    const status = STATUSES.includes(query.status) ? query.status : undefined;
    const all = bookings.list({ status, q: query.q });
    return { counts: bookings.counts(), total: all.length, bookings: all.slice(0, 500).map(summary) };
  }

  const get = (id) => {
    const b = bookings.get(id);
    if (!b) throw new HttpError(404, 'Няма такава резервация');
    return b;
  };

  function detail({ match }) {
    return full(get(match[1]));
  }

  function setStatus({ match, body, user }) {
    const b = get(match[1]);
    const status = String(body.status || '');
    try {
      bookings.setStatus(b.id, status, { by: user, supplierRef: body.supplierRef, comment: body.comment ? String(body.comment).slice(0, 2000) : '' });
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: ${b.id} -> ${status}${b.internal.supplierRef ? ` (${b.internal.supplierRef})` : ''}`);
    return full(b);
  }

  function comment({ match, body, user }) {
    const b = get(match[1]);
    try {
      bookings.addComment(b.id, String(body.comment || '').slice(0, 2000), { by: user });
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    return full(b);
  }

  // ---------- снимки от сайта ↔ каталог ----------
  const needContent = () => {
    if (!content || !catalog) throw new HttpError(404, 'Снимките от сайта не са включени');
  };
  const catHotel = (id) => {
    const h = catalog.get(id);
    return h ? { id: h.id, name: h.name, area: h.area, stars: h.stars || null, ops: Object.keys(h.links) } : null;
  };

  function contentList({ query }) {
    needContent();
    content.maybeReload();
    const state = ['check', 'none', 'linked'].includes(query.state) ? query.state : 'check';
    const all = content.list(state, query.q);
    return {
      counts: content.counts(),
      updatedAt: content.data.updatedAt,
      total: all.length,
      items: all.slice(0, 300).map(({ site: x, link, state: st }) => ({
        state: st,
        site: { siteId: x.siteId, name: x.name, stars: x.stars, locality: x.locality, url: x.url, thumb: x.photos[0] ? x.photos[0].thumb : null, photos: x.photos.length },
        link: link ? { ...link, hotel: catHotel(link.hotelId), why: whyText(link, x) } : null,
      })),
    };
  }

  // Защо връзката е за проверка – на човешки език
  function whyText(l, x) {
    if (l.state !== 'check' || !l.why) return '';
    if (l.why.startsWith('taken:')) {
      const o = content.data.site[l.why.slice(6)];
      return `Същият хотел от каталога вече е вързан с друга страница от сайта${o ? `: ${o.name} (${o.locality}, №${o.siteId})` : ''}. Изберете коя е вярната.`;
    }
    if (l.why === 'area') {
      const h = catalog.get(l.hotelId);
      return `Курортът е различен: на сайта ${x.locality}, в каталога ${h ? h.area : '?'}.`;
    }
    if (l.why === 'catalog') return 'Името съвпада само с непроверена връзка в каталога (при някой оператор) – възможно е и каталогът да е сбъркан.';
    return 'Имената са близки, но не еднакви.';
  }

  function contentAction({ match, body, user }) {
    needContent();
    const [, siteId, action] = match;
    try {
      if (action === 'confirm') content.confirm(siteId);
      else if (action === 'unlink') content.unlink(siteId);
      else {
        const hid = String((body && body.hotelId) || '').trim().toUpperCase();
        if (!catalog.get(hid)) throw new Error('Няма такъв хотел в каталога');
        content.link(siteId, hid);
      }
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: снимки ${siteId} ${action}${body && body.hotelId ? ` ${body.hotelId}` : ''}`);
    return { ok: true, counts: content.counts() };
  }

  function catalogSearch({ query }) {
    needContent();
    const q = String(query.q || '').trim();
    if (q.length < 2) return { hotels: [] };
    const list = /^H\d+$/i.test(q) ? [catalog.get(q.toUpperCase())].filter(Boolean) : catalog.search(q, 15);
    return { hotels: list.map((h) => catHotel(h.id)) };
  }

  // ---------- каталог: връзки към операторите ----------
  const needCatalog = () => {
    if (!catalog) throw new HttpError(404, 'Каталогът не е включен');
  };

  function linkWhy(h, op, l) {
    if (l.state !== 'check') return '';
    if (l.why && l.why.startsWith('chain:')) {
      const via = l.why.slice(6);
      return `Вързан автоматично през непроверената връзка на ${opNames[via] || via} – прегледайте ги заедно.`;
    }
    return `Името е подобно (${Math.round((l.score || 0) * 100)}%), но не е сигурно, че е същият хотел.`;
  }

  function reviewItem(h) {
    const c = content && content.card(h.id);
    // групи: първата непроверена връзка води; останалите от групата (верижни, същото име) – „заедно с“ нея
    const leaderOf = {};
    for (const [op, l] of Object.entries(h.links)) {
      if (l.state !== 'check' || leaderOf[op] || (l.why && l.why.startsWith('chain:'))) continue;
      for (const o of catalog.withChain(h.id, [op])) if (!leaderOf[o]) leaderOf[o] = op;
    }
    return {
      id: h.id,
      name: h.name,
      area: h.area,
      stars: h.stars || null,
      starsManual: Boolean(h.starsManual),
      cat: h.cat || '',
      thumb: c ? c.image : null,
      siteUrl: c ? c.siteUrl : null,
      links: Object.entries(h.links).map(([op, l]) => ({
        op,
        opName: opNames[op] || op,
        code: l.code,
        name: l.name,
        area: l.area || '',
        category: l.category || '',
        state: l.state,
        score: l.score,
        chainOf: l.why && l.why.startsWith('chain:') ? l.why.slice(6) : null,
        leader: l.state === 'check' && (leaderOf[op] || op) === op,
        with: leaderOf[op] && leaderOf[op] !== op ? leaderOf[op] : null,
        why: linkWhy(h, op, l),
      })),
    };
  }

  // ---------- стаи: една и съща стая при различните оператори ----------
  function roomItem(id, t) {
    const h = catalog && catalog.get(id);
    const c = content && content.card(id);
    return {
      hotelId: id,
      name: h ? h.name : id,
      area: h ? h.area : '',
      thumb: c ? c.image : null,
      ops: t.ops.map((op) => ({ op, name: opNames[op] || op })),
      rows: t.rows,
      single: t.single,
      raw: t.raw,
      reviewedAt: t.reviewedAt,
    };
  }

  function roomsList({ query }) {
    if (!rooms) throw new HttpError(404, 'Няма данни за стаите');
    const q = String(query.q || '').trim();
    if (q.length >= 2) {
      const ids = /^H\d+$/i.test(q) ? [q.toUpperCase()] : catalog ? catalog.search(q, 20).map((h) => h.id) : [];
      const items = ids.map((id) => ({ id, t: rooms.table(id) })).filter((x) => x.t).map((x) => roomItem(x.id, x.t));
      return { counts: { todo: rooms.review({ state: 'todo' }).length, done: rooms.review({ state: 'done' }).length }, total: items.length, items };
    }
    const state = query.state === 'done' ? 'done' : 'todo';
    const list = rooms.review({ state });
    return {
      counts: { todo: state === 'todo' ? list.length : rooms.review({ state: 'todo' }).length, done: state === 'done' ? list.length : rooms.review({ state: 'done' }).length },
      total: list.length,
      items: list.slice(0, 60).map((x) => roomItem(x.hotelId, x)),
    };
  }

  function roomsAction({ match, body, user }) {
    if (!rooms) throw new HttpError(404, 'Няма данни за стаите');
    const [, id, action] = match;
    try {
      if (action === 'map') rooms.setMap(id, String(body.sig || ''), body.key ? String(body.key) : null);
      else if (action === 'name') rooms.setName(id, String(body.key || ''), body.name);
      else rooms.setReviewed(id);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: стаи ${id} ${action}${body.key ? ` -> ${body.key}` : ''}${body.name ? ` „${body.name}“` : ''}`);
    const t = rooms.table(id);
    return t ? roomItem(id, t) : { hotelId: id };
  }

  // ---------- курорти: кои се показват на сайта ----------
  function areaList() {
    if (!catalog || !settings) throw new HttpError(404, 'Няма настройки');
    const count = new Map();
    for (const h of catalog.data.hotels) if (h.area) count.set(h.area, (count.get(h.area) || 0) + 1);
    const list = [...count].filter(([area, n]) => n >= 3 || settings.isHidden(area)).map(([area, hotels]) => ({ area, hotels, hidden: settings.isHidden(area) }));
    return { areas: list.sort((x, y) => y.hotels - x.hotels), markupPct: settings.markupPct };
  }

  // ---------- началната страница: промоции, лента, контакти, снимки на курортите ----------
  const needSettings = () => {
    if (!settings || !catalog) throw new HttpError(404, 'Няма настройки');
  };
  const bad = (fn) => {
    try {
      return fn();
    } catch (e) {
      throw new HttpError(400, e.message);
    }
  };

  function homeSettings() {
    needSettings();
    const thumbOf = (id) => {
      const c = content && content.summary(id);
      return c ? c.thumb : null;
    };
    return {
      promotions: settings.promotions().map((p) => {
        const h = catalog.get(p.hotelId);
        return { ...p, name: h ? h.name : '(изтрит хотел)', area: h ? h.area : '', thumb: p.image || thumbOf(p.hotelId), live: promotionLive(p, settings) };
      }),
      banner: settings.banner,
      contacts: settings.contacts,
      offices: settings.offices,
      areaImages: settings.data.areaImages || {},
      areaVideos: settings.data.areaVideos || {},
      areaVideoCredits: settings.data.areaVideoCredits || {},
      cover: (() => {
        const h = settings.coverHotel && catalog.get(settings.coverHotel);
        return { hotelId: settings.coverHotel, image: settings.coverImage, name: h ? h.name : '', area: h ? h.area : '', thumb: h ? thumbOf(h.id) : null };
      })(),
      siteUrl,
    };
  }

  function promotionAdd({ body, user }) {
    needSettings();
    const p = bad(() => parsePromotion(body, { catalog, settings, siteUrl }));
    const rec = settings.addPromotion(p, user);
    log.info(`[admin] ${user}: нова промоция ${rec.id} ${p.hotelId} „${p.title}“${p.code ? ` (код ${p.code})` : ''}`);
    return homeSettings();
  }

  function promotionAction({ match, user }) {
    needSettings();
    const [, id, action] = match;
    bad(() => {
      if (action === 'delete') settings.removePromotion(id);
      else if (action === 'up' || action === 'down') settings.movePromotion(id, action);
      else settings.updatePromotion(id, { active: action === 'on' });
    });
    log.info(`[admin] ${user}: промоция ${id} ${action}`);
    return homeSettings();
  }

  function bannerSet({ body, user }) {
    needSettings();
    const b = bad(() => settings.setBanner(body));
    log.info(`[admin] ${user}: лента ${b.active ? `„${b.text}“` : 'скрита'}`);
    return homeSettings();
  }

  function contactsSet({ body, user }) {
    needSettings();
    bad(() => settings.setContacts(body));
    log.info(`[admin] ${user}: контакти на сайта`);
    return homeSettings();
  }

  function officesSet({ body, user }) {
    needSettings();
    const list = bad(() => settings.setOffices(body && body.offices));
    log.info(`[admin] ${user}: офиси на сайта (${list.length})`);
    return homeSettings();
  }

  // снимката на първия екран: хотелът (името и курортът под снимката) и по желание оригинал от хотела (качен тук)
  function coverSet({ body, user }) {
    needSettings();
    const id = String((body && body.hotelId) || '').trim().toUpperCase();
    if (id && !catalog.get(id)) throw new HttpError(400, 'Няма такъв хотел в каталога');
    const image = String((body && body.image) || '').trim();
    if (image && !(isMediaUrl(image) && media && media.has(image))) throw new HttpError(400, 'Първо качете снимката');
    bad(() => settings.setCoverHotel(id, image));
    log.info(`[admin] ${user}: снимка на първия екран – ${id || 'автоматично'}${image ? ` (${image})` : ''}`);
    return homeSettings();
  }

  // качване на оригинал от хотела (JPEG/PNG/WebP, поне 1600 px) – връща адреса media/…
  function mediaUpload({ body, user }) {
    if (!media) throw new HttpError(404, 'Качването не е включено');
    const r = bad(() => media.save(body));
    log.info(`[admin] ${user}: качена снимка ${r.url} ${r.width}×${r.height}, ${Math.round(r.bytes / 1024)} KB`);
    return r;
  }

  function videoUpload({ body, user }) {
    if (!media) throw new HttpError(404, 'Качването не е включено');
    const r = bad(() => media.saveVideo(body));
    log.info(`[admin] ${user}: качено видео ${r.url}, ${Math.round(r.bytes / 1024 / 1024)} MB`);
    return r;
  }

  function areaVideoSet({ body, user }) {
    needSettings();
    const area = String((body && body.area) || '').toUpperCase();
    const url = String((body && body.url) || '');
    if (url && !(isVideoUrl(url) && media && media.has(url))) throw new HttpError(400, 'Първо качете видеото');
    const credit = String((body && body.credit) || '');
    bad(() => settings.setAreaVideo(area, url, credit));
    log.info(`[admin] ${user}: видео на курорт ${area}${url ? ` (${url}${credit ? `, източник: ${credit}` : ''})` : ' – махнато'}`);
    return homeSettings();
  }

  function areaImageSet({ body, user }) {
    needSettings();
    const area = String((body && body.area) || '').toUpperCase();
    bad(() => settings.setAreaImage(area, body && body.url, siteUrl));
    log.info(`[admin] ${user}: снимка на курорт ${area}`);
    return homeSettings();
  }

  // „Горещи цени“: кога е търсено, колко хотела, дали са на сайта; „Обнови сега“
  function hotStatus() {
    if (!hot || !settings) throw new HttpError(404, 'Горещите цени не са включени');
    // датите от админа с имената на хотелите (plan); празно – автоматично
    const plan = settings.hotDates.map((d) => ({ ...d, hotels: d.hotels.map((id) => {
      const h = catalog && catalog.get(id);
      return { id, name: h ? h.name : '(няма го в каталога)', area: h ? h.area : '' };
    }) }));
    return { ...hot.status(), enabled: settings.hotEnabled, plan };
  }

  function hotDateAdd({ body, user }) {
    if (!hot || !settings) throw new HttpError(404, 'Горещите цени не са включени');
    const d = bad(() => settings.addHotDate(body || {}));
    log.info(`[admin] ${user}: дата за горещите цени ${d.date}, ${d.nights} нощ., ${d.adults} възр.${d.label ? ` „${d.label}“` : ''}`);
    return hotStatus();
  }

  function hotDateDelete({ match, user }) {
    if (!hot || !settings) throw new HttpError(404, 'Горещите цени не са включени');
    bad(() => settings.removeHotDate(match[1]));
    log.info(`[admin] ${user}: изтрита дата за горещите цени ${match[1]}`);
    return hotStatus();
  }

  function hotDateHotels({ match, body, user }) {
    if (!hot || !settings) throw new HttpError(404, 'Горещите цени не са включени');
    const b = body || {};
    const action = ['add', 'delete', 'up', 'down'].includes(b.action) ? b.action : 'add';
    const id = String(b.hotelId || '').toUpperCase();
    if (action === 'add' && !(catalog && catalog.get(id))) throw new HttpError(400, 'Изберете хотел от каталога');
    bad(() => settings.hotDateHotel(match[1], id, action));
    log.info(`[admin] ${user}: горещи цени ${match[1]} ${action} ${id}`);
    return hotStatus();
  }

  function hotAction({ match, user }) {
    if (!hot || !settings) throw new HttpError(404, 'Горещите цени не са включени');
    const action = match[1];
    if (action === 'run') {
      if (hot.running) throw new HttpError(409, 'Търсенето вече върви');
      hot.run().catch((e) => log.error('[горещи]', e));
      log.info(`[admin] ${user}: търсене на горещите цени`);
    } else {
      settings.setHotEnabled(action === 'on');
      log.info(`[admin] ${user}: горещи цени ${action === 'on' ? 'на сайта' : 'скрити'}`);
    }
    return hotStatus();
  }

  // Снимките на хотела от нашия сайт – за избор на снимка на промоцията
  function hotelPhotos({ match }) {
    const c = content && content.full(match[1]);
    return { photos: c ? c.photos.slice(0, 24) : [] };
  }

  // ---------- промо кодове ----------
  function promoList() {
    if (!settings) throw new HttpError(404, 'Няма настройки');
    const uses = new Map();
    for (const b of bookings.list()) if (b.public.promo) uses.set(b.public.promo.code, (uses.get(b.public.promo.code) || 0) + 1);
    return {
      promos: settings.promos().map((p) => ({ ...p, label: promoLabel(p), valid: promoValid(p), uses: uses.get(p.code) || 0 })),
    };
  }

  function promoAdd({ body, user }) {
    if (!settings) throw new HttpError(404, 'Няма настройки');
    let p;
    try {
      p = parsePromo(body);
      settings.addPromo(p, user);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: нов промо код ${p.code} ${promoLabel(p)}${p.until ? ` до ${p.until}` : ''}`);
    return promoList();
  }

  function promoAction({ match, user }) {
    if (!settings) throw new HttpError(404, 'Няма настройки');
    const code = decodeURIComponent(match[1]);
    const action = match[2];
    try {
      if (action === 'delete') settings.removePromo(code);
      else settings.updatePromo(code, { active: action === 'on' });
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: промо код ${code} ${action === 'delete' ? 'изтрит' : action === 'on' ? 'пуснат' : 'спрян'}`);
    return promoList();
  }

  function markupSet({ body, user }) {
    if (!settings) throw new HttpError(404, 'Няма настройки');
    const before = settings.markupPct;
    let pct;
    try {
      pct = settings.setMarkup(body && body.markupPct);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: надценка ${before}% -> ${pct}%`);
    return { markupPct: pct };
  }

  // ---------- популярни хотели на заглавната страница ----------
  const needPopular = () => {
    if (!catalog || !settings) throw new HttpError(404, 'Няма настройки');
  };
  function popularList() {
    needPopular();
    return {
      hotels: settings.popular().map((p) => {
        const h = catalog.get(p.hotelId);
        const c = h && content ? content.card(h.id) : null;
        // защо не се вижда на сайта (празно – вижда се)
        const problem = !h ? 'няма го в каталога' : settings.isHidden(h.area) ? 'курортът е скрит' : '';
        return { hotelId: p.hotelId, name: h ? h.name : p.hotelId, area: h ? h.area : '', stars: h ? h.stars || null : null, image: c ? c.image : null, problem, by: p.by, addedAt: p.addedAt };
      }),
    };
  }

  function popularAdd({ body, user }) {
    needPopular();
    const id = String((body && body.hotelId) || '').toUpperCase();
    const h = catalog.get(id);
    if (!h) throw new HttpError(400, 'Няма такъв хотел в каталога');
    try {
      settings.addPopular(id, user);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: популярен хотел + ${id} ${h.name}`);
    return popularList();
  }

  function popularAction({ match, user }) {
    needPopular();
    const [, id, action] = match;
    try {
      settings.popularAction(id, action);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    log.info(`[admin] ${user}: популярен хотел ${id} ${action === 'delete' ? 'махнат' : action === 'up' ? 'нагоре' : 'надолу'}`);
    return popularList();
  }

  function areaSet({ match, body, user }) {
    if (!settings) throw new HttpError(404, 'Няма настройки');
    const area = decodeURIComponent(match[1]);
    const hidden = Boolean(body && body.hidden);
    settings.setHidden(area, hidden);
    log.info(`[admin] ${user}: курорт ${area} ${hidden ? 'скрит' : 'показан'} на сайта`);
    return { area, hidden };
  }

  // Обновяване от операторите (нощно; оттук – на ръка). Върви във фона, страницата пита за състоянието.
  function refreshStatus() {
    if (!catalogJob) throw new HttpError(404, 'Няма обновяване');
    return { running: catalogJob.running, last: catalogJob.last };
  }

  function refreshStart({ user }) {
    if (!catalogJob) throw new HttpError(404, 'Няма обновяване');
    if (catalogJob.running) return { running: true, started: false };
    log.info(`[admin] ${user}: обнови каталога от операторите`);
    catalogJob.run();
    return { running: true, started: true };
  }

  // Без q – хотелите с връзки за проверка; с q – търсене в целия каталог (за поправки)
  function catalogReview({ query }) {
    needCatalog();
    const q = String(query.q || '').trim();
    const pending = catalog.data.hotels.filter((h) => Object.values(h.links).some((l) => l.state === 'check'));
    const counts = { hotels: pending.length, links: pending.reduce((n, h) => n + Object.values(h.links).filter((l) => l.state === 'check').length, 0) };
    let list;
    if (q.length >= 2) list = /^H\d+$/i.test(q) ? [catalog.get(q.toUpperCase())].filter(Boolean) : catalog.search(q, 30);
    else list = [...pending].sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
    return { counts, total: list.length, items: list.slice(0, 150).map(reviewItem) };
  }

  // ---------- каталог: възможни дубликати (един хотел два пъти – операторите пишат името различно) ----------
  function dupList() {
    needCatalog();
    const item = (h) => {
      const s = content && content.summary(h.id);
      return { id: h.id, name: h.name, area: h.area, stars: h.stars || null, thumb: s ? s.thumb : null, content: Boolean(s), ops: Object.entries(h.links).map(([op, l]) => ({ op, opName: opNames[op] || op, name: l.name, state: l.state })) };
    };
    const items = catalog.duplicates().map((g) => {
      const list = g.map(item);
      // основният: със снимки на сайта, после с повече оператори, после по-старият
      const target = [...list].sort((a, b) => b.content - a.content || b.ops.length - a.ops.length || Number(a.id.slice(1)) - Number(b.id.slice(1)))[0].id;
      const seen = new Map();
      for (const x of list) for (const o of x.ops) seen.set(o.op, (seen.get(o.op) || 0) + 1);
      return { hotels: list, target, shared: [...seen].filter(([, n]) => n > 1).map(([op]) => opNames[op] || op) };
    });
    return { total: items.length, items };
  }

  function dupAction({ match, body, user }) {
    needCatalog();
    const b = body || {};
    if (match[1] === 'ignore') {
      bad(() => catalog.notDuplicate(String(b.a || '').toUpperCase(), String(b.b || '').toUpperCase()));
      log.info(`[admin] ${user}: каталог – ${b.a} и ${b.b} не са един хотел`);
      return dupList();
    }
    const from = String(b.from || '').toUpperCase();
    const into = String(b.into || '').toUpperCase();
    const h = catalog.get(from);
    if (!h || !catalog.get(into)) throw new HttpError(400, 'Няма такъв хотел');
    bad(() => catalog.move(from, Object.keys(h.links), into));
    if (content) content.match(catalog, { affected: [into] });
    if (settings) settings.replaceHotel(from, into);
    if (rooms) rooms.mergeHotel(from, into);
    log.info(`[admin] ${user}: каталог – слят ${from} в ${into}`);
    return dupList();
  }

  // Звездите на хотела на ръка (1–5); празно – обратно автоматично (от категорията при операторите)
  function catalogStars({ match, body, user }) {
    needCatalog();
    const v = body && body.stars;
    const h = bad(() => catalog.setStars(match[1], v === '' || v == null ? null : Number(v)));
    log.info(`[admin] ${user}: звезди ${h.id} -> ${h.starsManual ? h.stars : `автоматично (${h.stars || '–'})`}`);
    return { hotel: reviewItem(h) };
  }

  function catalogAction({ match, body, user }) {
    needCatalog();
    const [, id, action] = match;
    // действието е за избраната връзка заедно с верижните, станали през нея
    const ops = catalog.withChain(id, Array.isArray(body && body.ops) ? body.ops.map(String) : []);
    const to = String((body && body.to) || '').trim().toUpperCase();
    let out = {};
    try {
      if (action === 'confirm') catalog.confirmMany(id, ops);
      else if (action === 'split') out = { newId: catalog.split(id, ops).id };
      else out = { toId: catalog.move(id, ops, to).id };
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const other = out.newId || out.toId;
    // снимките от сайта – наново за засегнатите хотели (напр. отделеният получава своите)
    if (content) content.match(catalog, { affected: [id, other].filter(Boolean) });
    log.info(`[admin] ${user}: каталог ${id} ${action} ${ops.join(',') || 'всички за проверка'}${other ? ` -> ${other}` : ''}`);
    const h = catalog.get(id);
    return { ok: true, ops, ...out, hotel: h ? reviewItem(h) : null, other: other ? reviewItem(catalog.get(other)) : null };
  }

  return admin;
}

// ---------- изгледи ----------
const margin = (b) => (b.internal.currency === b.public.currency && b.internal.net != null ? Math.round((b.public.price - b.internal.net) * 100) / 100 : null);

function summary(b) {
  const g = b.guests[0] || {};
  return {
    id: b.id,
    createdAt: b.createdAt,
    status: b.status,
    hotelName: b.public.hotelName,
    area: b.public.area,
    checkIn: b.public.checkIn,
    nights: b.public.nights,
    adults: b.public.adults,
    children: (b.public.childAges || []).length,
    guest: [g.firstName, g.lastName].filter(Boolean).join(' '),
    contactName: b.contact.name,
    price: b.public.price,
    currency: b.public.currency,
    net: b.internal.net,
    netCurrency: b.internal.currency,
    margin: margin(b),
    op: b.internal.op,
    opName: b.internal.opName,
    onRequest: b.public.onRequest,
    supplierRef: b.internal.supplierRef || '',
  };
}

function full(b) {
  const { sig, ...internal } = b.internal;
  return { ...b, internal, margin: margin(b), next: NEXT[b.status], portalText: portalText(b) };
}

const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

// Текст за служителя – какво да въведе в портала на доставчика. Имената на гостите – на латиница, главни букви.
function portalText(b) {
  const p = b.public;
  const i = b.internal;
  const ages = p.childAges || [];
  const pax = `${p.adults} възр.${ages.length ? ` + ${ages.length} дете/деца (${ages.join(', ')} г.)` : ''}`;
  return [
    `Доставчик: ${i.opName} (${i.op})`,
    `Хотел: ${i.supplierHotelName || p.hotelName} [${i.hotelCode}]`,
    `Стая: ${i.room || ''}${i.roomCode ? ` [${i.roomCode}]` : ''}`,
    `Изхранване: ${i.boardName || i.board || ''}${i.board ? ` [${i.board}]` : ''}`,
    `Настаняване: ${p.checkIn} – ${addDays(p.checkIn, p.nights)}, ${p.nights} нощ.`,
    `Гости: ${pax}`,
    ...b.guests.map((g, n) => `  ${n + 1}. ${toLatin(g.lastName).toUpperCase()} ${toLatin(g.firstName).toUpperCase()}${g.birthDate ? ` – ${g.birthDate}` : ''}`),
    `Нетна цена при проверката: ${i.net} ${i.currency}${i.eb ? ` (EB ${i.eb}%)` : ''}${p.onRequest ? ', по запитване' : ''}`,
    `Наш номер: ${b.id}`,
  ].join('\n');
}

module.exports = { createAdmin, portalText };
