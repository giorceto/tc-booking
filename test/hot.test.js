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
    activeOps: () => ['AAA'],
    trusted: () => true,
    supplierHotels: () => [],
    resolveOffer: () => null,
  };
  const settings = new Settings(path.join(dir, 'settings.json'));
  const searchable = (h) => !settings.isHidden(h.area);
  const hot = new HotDeals({ file: path.join(dir, 'hot.json'), engine, catalog, content, searchable, log: quiet });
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
