// „Горещи цени“: дати за сезона, кои хотели влизат, запис, сайтът и админът – без мрежа
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Catalog = require('../src/catalog/catalog');
const { HotDeals, seasonDates } = require('../src/content/hot');
const { Settings } = require('../src/settings');
const { BookingStore } = require('../src/bookings/store');
const { Users } = require('../src/auth');
const { createAdmin } = require('../src/admin/routes');
const { createServer } = require('../src/api/app');

const SITE = 'https://www.example.com';
const quiet = { info() {}, warn() {}, error() {} };

test('датите: средата на юни, юли, август, септември – съботи, поне 14 дни напред', () => {
  assert.deepStrictEqual(seasonDates('2026-11-30'), ['2027-06-19', '2027-07-17', '2027-08-14', '2027-09-18']);
  assert.deepStrictEqual(seasonDates('2027-07-10'), ['2027-08-14', '2027-09-18', '2028-06-17', '2028-07-15'], 'юли 2027 е по-малко от 14 дни напред');
  for (const d of seasonDates('2026-11-30')) assert.strictEqual(new Date(`${d}T00:00:00Z`).getUTCDay(), 6);
});

// 2 курорта; в Сиде 5 хотела, в Белек 2; H6 е 3*, H5 е само по запитване, H7 няма снимка
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcb-hot-'));
  const hotels = [
    ...[1, 2, 3, 4, 5, 6].map((i) => ({ id: `H${i}`, name: `SIDE ${i}`, area: 'SIDE', stars: i === 6 ? 3 : 5, links: { AAA: { code: `S${i}`, name: `SIDE ${i}`, state: 'ok' } } })),
    { id: 'H7', name: 'BELEK 7', area: 'BELEK', stars: 5, links: { AAA: { code: 'B7', name: 'BELEK 7', state: 'ok' } } },
    { id: 'H8', name: 'BELEK 8', area: 'BELEK', stars: 4, links: { AAA: { code: 'B8', name: 'BELEK 8', state: 'ok' } } },
  ];
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ hotels, blocked: [], nextId: 9 }));
  const catalog = new Catalog(path.join(dir, 'catalog.json'));
  const content = { summary: (id) => (id === 'H7' ? null : { big: `${SITE}/img/${id}.jpg`, thumb: `${SITE}/img/t${id}.jpg`, rating: id === 'H1' ? 4.8 : null, reviews: 3 }) };
  const price = { H1: 1500, H2: 900, H3: 1100, H4: 1000, H5: 700, H6: 500, H7: 800, H8: 1200 };
  const calls = [];
  const engine = {
    async searchArea(area, params) {
      calls.push(`${area} ${params.date}`);
      if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
      const list = hotels.filter((h) => h.area === area).map((h) => ({
        hotelId: h.id, name: h.name, area: h.area, stars: h.stars, fromPrice: price[h.id], currency: 'EUR',
        options: [{ room: 'Стандартна стая', boardLabel: 'All Inclusive', price: price[h.id] + (params.date.endsWith('07-17') ? 100 : 0), currency: 'EUR', eb: h.id === 'H4' ? 15 : 0, available: h.id !== 'H5' }],
      }));
      return { hotels: list, errors: {} };
    },
    async searchHotel(id, params) {
      calls.push(`${id} ${params.date} ${params.nights}н ${params.adults}в`);
      const h = hotels.find((x) => x.id === id);
      return { hotels: [{ hotelId: h.id, name: h.name, area: h.area, stars: h.stars, fromPrice: price[h.id], currency: 'EUR',
        options: [{ room: 'Стандартна стая', boardLabel: 'All Inclusive', price: price[h.id] * params.nights / 7, currency: 'EUR', eb: 0, available: h.id !== 'H5' }] }], errors: {} };
    },
    activeOps: () => ['AAA'],
    trusted: () => true,
    supplierHotels: () => [],
    resolveOffer: () => null,
  };
  const settings = new Settings(path.join(dir, 'settings.json'));
  const searchable = (h) => !settings.isHidden(h.area);
  const hot = new HotDeals({ file: path.join(dir, 'hot.json'), engine, catalog, content, settings, searchable, log: quiet });
  return { dir, catalog, engine, settings, hot, calls, content };
}

test('търсене: 4–5*, с потвърдени места и снимка; най-евтините, до 3 от курорт; записва се', async () => {
  const { hot, calls, dir } = setup();
  assert.deepStrictEqual(hot.areas(), ['SIDE', 'BELEK']);
  const ok = await hot.run({ dates: ['2027-06-19', '2027-07-17'] });
  assert.strictEqual(ok, true);
  assert.deepStrictEqual(calls, ['SIDE 2027-06-19', 'BELEK 2027-06-19', 'SIDE 2027-07-17', 'BELEK 2027-07-17'], 'едно след друго');
  const june = hot.data.items.filter((x) => x.date === '2027-06-19');
  assert.deepStrictEqual(june.map((x) => [x.hotelId, x.price]), [['H2', 900], ['H4', 1000], ['H3', 1100], ['H8', 1200]],
    'без H6 (3*), H5 (по запитване), H7 (без снимка); от Сиде само 3 (H1 е най-скъп и остава вън)');
  assert.strictEqual(june[1].eb, 15);
  assert.deepStrictEqual([june[0].nights, june[0].adults, june[0].image], [7, 2, `${SITE}/img/H2.jpg`]);
  assert.strictEqual(hot.data.items.find((x) => x.date === '2027-07-17' && x.hotelId === 'H2').price, 1000);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'hot.json'), 'utf8'));
  assert.strictEqual(saved.items.length, 8);
  assert.ok(!JSON.stringify(saved).includes('AAA'), 'нищо от доставчика');
  assert.ok(hot.ageHours() < 1);
});

test('за сайта: звездите и името – от каталога сега (поправени след търсенето)', async () => {
  const { hot, catalog } = setup();
  await hot.run({ dates: ['2099-06-20'] });
  catalog.get('H2').stars = 3;
  catalog.get('H2').name = 'SIDE 2 RENAMED';
  const x = hot.view().items.find((y) => y.hotelId === 'H2');
  assert.deepStrictEqual([x.stars, x.name], [3, 'SIDE 2 RENAMED']);
});

test('за сайта: само бъдещи дати и хотели в показвани курорти; api/home и админът', async (t) => {
  const s = setup();
  await s.hot.run({ dates: ['2020-06-20', '2099-06-20'] });
  assert.deepStrictEqual(s.hot.view().dates.map((d) => d.date), ['2099-06-20'], 'минала дата не се показва');
  s.settings.setHidden('BELEK', true);
  assert.ok(s.hot.view().items.every((x) => x.area === 'SIDE'), 'скрит курорт – не');
  s.settings.setHidden('BELEK', false);

  const users = new Users(path.join(s.dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const admin = createAdmin({ bookings: new BookingStore(path.join(s.dir, 'b.json')), users, catalog: s.catalog, settings: s.settings, hot: s.hot, siteUrl: SITE, log: quiet });
  const server = createServer({ engine: s.engine, catalog: s.catalog, bookings: null, admin, settings: s.settings, hot: s.hot, siteUrl: SITE, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let j = await (await fetch(base + '/api/home')).json();
  assert.deepStrictEqual(j.hot.dates.map((d) => d.date), ['2099-06-20']);
  assert.strictEqual(j.hot.items.length, 4);

  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const post = async (p) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: '{}' });
  let r = await (await fetch(base + '/admin/api/hot', { headers: { Cookie } })).json();
  assert.deepStrictEqual([r.enabled, r.items, r.running, r.areas], [true, 8, false, ['SIDE', 'BELEK']], 'в админа – всички запазени');
  r = await (await post('/admin/api/hot/off')).json();
  assert.strictEqual(r.enabled, false);
  j = await (await fetch(base + '/api/home')).json();
  assert.strictEqual(j.hot, null, 'изключени – не се показват');
  await post('/admin/api/hot/on');
  // „Обнови сега“ – върви на заден план; второ натискане докато върви – 409
  s.engine.delay = 40;
  r = await post('/admin/api/hot/run');
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await post('/admin/api/hot/run')).status, 409);
  while (s.hot.running) await new Promise((res) => setTimeout(res, 10));
  j = await (await fetch(base + '/api/home')).json();
  assert.deepStrictEqual(j.hot.dates.map((d) => d.date), seasonDates(), 'началната страница вижда новото търсене веднага');
});

test('датите и хотелите от админа: избраните хотели в техния ред (и по запитване, и без снимка); дата без хотели – автоматично', async () => {
  const { settings, hot, calls } = setup();
  assert.throws(() => settings.addHotDate({ date: '01.01.2020' }), /бъдещето/);
  assert.throws(() => settings.addHotDate({ date: '2099-06-20', nights: 40 }), /Нощувки/);
  assert.throws(() => settings.addHotDate({ date: '20/06/2099' }), /дд\.мм\.гггг/);
  const may = settings.addHotDate({ date: '01.05.2099', nights: 5, adults: 2, label: 'Майски празници' });
  const july = settings.addHotDate({ date: '2099-07-11' });
  assert.throws(() => settings.addHotDate({ date: '2099-07-11' }), /вече я има/);
  assert.deepStrictEqual(settings.hotDates.map((d) => [d.date, d.nights, d.adults, d.label]), [['2099-05-01', 5, 2, 'Майски празници'], ['2099-07-11', 7, 2, '']]);
  for (const id of ['H5', 'H1', 'H7']) settings.hotDateHotel(may.id, id, 'add');
  settings.hotDateHotel(may.id, 'H1', 'up');
  assert.throws(() => settings.hotDateHotel(may.id, 'H1', 'add'), /вече е избран/);
  assert.deepStrictEqual(settings.hotDate(may.id).hotels, ['H1', 'H5', 'H7']);

  await hot.run();
  assert.deepStrictEqual(calls.slice(0, 3), ['H1 2099-05-01 5н 2в', 'H5 2099-05-01 5н 2в', 'H7 2099-05-01 5н 2в'], 'само избраните, с нощувките на датата');
  assert.deepStrictEqual(calls.slice(3), ['SIDE 2099-07-11', 'BELEK 2099-07-11'], 'датата без хотели – автоматично');
  const v = hot.view();
  assert.deepStrictEqual(v.dates.map((d) => [d.key, d.label]), [['2099-05-01|5|2', 'Майски празници'], ['2099-07-11|7|2', '']]);
  const mayItems = v.items.filter((x) => x.key === '2099-05-01|5|2');
  assert.deepStrictEqual(mayItems.map((x) => [x.hotelId, x.available, Boolean(x.image), x.price]), [['H1', true, true, 1500 * 5 / 7], ['H5', false, true, 500], ['H7', true, false, 800 * 5 / 7]]);
  assert.strictEqual(v.items.filter((x) => x.key === '2099-07-11|7|2').length, 4);
  assert.strictEqual(hot.status().auto, false);

  // всички избрани дати минали/изтрити – пак автоматично
  settings.removeHotDate(may.id);
  settings.removeHotDate(july.id);
  assert.strictEqual(hot.status().auto, true);
  assert.deepStrictEqual(hot.plan().map((d) => d.date), seasonDates());
});

test('админ: дати и хотели за горещите цени', async (t) => {
  const s = setup();
  const users = new Users(path.join(s.dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const admin = createAdmin({ bookings: new BookingStore(path.join(s.dir, 'b.json')), users, catalog: s.catalog, settings: s.settings, hot: s.hot, siteUrl: SITE, log: quiet });
  const server = createServer({ engine: s.engine, catalog: s.catalog, bookings: null, admin, settings: s.settings, hot: s.hot, siteUrl: SITE, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const post = async (p, body) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  let r = await post('/admin/api/hot/dates', { date: '15.06.2099', nights: 7, adults: 2, label: 'Юни' });
  assert.strictEqual(r.status, 200);
  const d = r.json.plan[0];
  assert.deepStrictEqual([d.date, d.label, d.hotels], ['2099-06-15', 'Юни', []]);
  assert.match((await post('/admin/api/hot/dates', { date: 'утре' })).json.error, /дд\.мм\.гггг/);
  assert.match((await post(`/admin/api/hot/dates/${d.id}/hotels`, { hotelId: 'H999' })).json.error, /каталога/);
  await post(`/admin/api/hot/dates/${d.id}/hotels`, { hotelId: 'h2' });
  r = await post(`/admin/api/hot/dates/${d.id}/hotels`, { hotelId: 'H8' });
  assert.deepStrictEqual(r.json.plan[0].hotels.map((x) => [x.id, x.name, x.area]), [['H2', 'SIDE 2', 'SIDE'], ['H8', 'BELEK 8', 'BELEK']]);
  r = await post(`/admin/api/hot/dates/${d.id}/hotels`, { hotelId: 'H8', action: 'up' });
  assert.deepStrictEqual(r.json.plan[0].hotels.map((x) => x.id), ['H8', 'H2']);
  r = await post(`/admin/api/hot/dates/${d.id}/hotels`, { hotelId: 'H2', action: 'delete' });
  assert.deepStrictEqual(r.json.plan[0].hotels.map((x) => x.id), ['H8']);
  r = await post(`/admin/api/hot/dates/${d.id}/delete`, {});
  assert.deepStrictEqual([r.json.plan, r.json.auto], [[], true]);
});
