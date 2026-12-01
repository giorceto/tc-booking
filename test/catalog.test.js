// Каталог: верижни връзки, отделяне в нов хотел, преглед в админа (без мрежа)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Catalog = require('../src/catalog/catalog');
const { ContentStore } = require('../src/content/store');
const { BookingStore } = require('../src/bookings/store');
const { Users } = require('../src/auth');
const { createAdmin } = require('../src/admin/routes');
const { createServer } = require('../src/api/app');

// Като в истинския каталог: AQI PEGASOS ROYAL е слят с AQI PEGASOS RESORT (друг хотел) –
// IRELS е „за проверка“, а ANEA и SONAR са станали „автоматични“ през името на IRELS
function pegasos(dir) {
  const f = path.join(dir, 'catalog.json');
  fs.writeFileSync(f, JSON.stringify({
    hotels: [
      { id: 'H1', name: 'AQI PEGASOS ROYAL', area: 'ALANYA', links: {
        SUMMER: { code: 'PEGROY', name: 'AQI PEGASOS ROYAL', state: 'ok' },
        IRELS: { code: 'PEGRES', name: 'AQI PEGASOS RESORT', state: 'check', score: 0.9 },
        ANEA: { code: 'AQIRES', name: 'AQI PEGASOS RESORT', state: 'auto', score: 1 },
        SONAR: { code: 'PEGARE', name: 'AQI PEGASOS RESORT', state: 'auto', score: 1 },
        AKAY: { code: 'AQIR', name: 'AQI PEGASOS ROYAL HOTEL', state: 'auto', score: 1 },
      } },
      { id: 'H2', name: 'ARIN RESORT BODRUM', area: 'BODRUM', links: {
        SUMMER: { code: 'ARIN', name: 'ARIN RESORT BODRUM', state: 'ok' },
        IRELS: { code: 'SUND', name: 'ARIN RESORT (EX. SUNDANCE RESORT HOTEL)', state: 'check', score: 0.9 },
      } },
    ],
    blocked: [], nextId: 3,
  }));
  return f;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tcb-cat-'));

test('верижни връзки -> за проверка (само те), второ пускане не променя нищо', () => {
  const c = new Catalog(pegasos(tmp()));
  assert.strictEqual(c.markChains(), 2);
  const L = c.get('H1').links;
  assert.deepStrictEqual([L.ANEA.state, L.ANEA.why, L.SONAR.why], ['check', 'chain:IRELS', 'chain:IRELS']);
  assert.strictEqual(L.AKAY.state, 'auto', 'прилича на основното име – не е верига');
  assert.strictEqual(c.markChains(), 0);
});

test('отделяне: избраните връзки -> един нов хотел, блокирани за старата двойка', () => {
  const c = new Catalog(pegasos(tmp()));
  c.markChains();
  const n = c.split('H1', ['IRELS', 'ANEA', 'SONAR']);
  assert.strictEqual(n.name, 'AQI PEGASOS RESORT');
  assert.deepStrictEqual(Object.keys(n.links).sort(), ['ANEA', 'IRELS', 'SONAR']);
  assert.ok(Object.values(n.links).every((l) => l.state === 'ok' && !l.why));
  assert.deepStrictEqual(Object.keys(c.get('H1').links).sort(), ['AKAY', 'SUMMER']);
  assert.ok(c.data.blocked.includes('ANEA:AQIRES|H1'));
  assert.strictEqual(c.byLink.get('SONAR:PEGARE').id, n.id);
  assert.throws(() => c.split('H1', ['SUMMER', 'AKAY']), /Всички връзки/);
  c.confirmMany('H2');
  assert.strictEqual(c.get('H2').links.IRELS.state, 'ok');
});

test('build: нов оператор не се връзва „автоматично“ през непроверено име', () => {
  const dir = tmp();
  const c = new Catalog(pegasos(dir));
  c.split('H1', ['ANEA', 'SONAR']); // махаме старите вериги, остава IRELS (check) с името RESORT
  const st = c.build({ PENINSULA: [{ code: 'PRES', name: 'AQI PEGASOS RESORT', area: 'ALANYA' }] });
  const h = c.byLink.get('PENINSULA:PRES');
  // най-близкият е новият хотел от отделянето (там RESORT е проверено) – не H1 през IRELS
  assert.notStrictEqual(h.id, 'H1');
  assert.strictEqual(st.PENINSULA.auto, 1);
});

test('админ: преглед, потвърждаване, отделяне – снимките от сайта отиват при новия хотел', async (t) => {
  const dir = tmp();
  const catalog = new Catalog(pegasos(dir));
  catalog.markChains();
  const content = new ContentStore(path.join(dir, 'content.json'), null);
  const site = (siteId, name) => ({ siteId, name, stars: 5, country: 'Турция', locality: 'Алания', url: `https://x/h/${siteId}`, photos: [{ big: 'b', thumb: `t${siteId}` }], sections: [], rating: null, reviews: 0 });
  content.put(site('10', 'AQI PEGASOS ROYAL'));
  content.put(site('11', 'AQI PEGASOS RESORT'));
  content.match(catalog);
  assert.strictEqual(content.data.links['11'].state, 'check', 'преди: RESORT няма свой хотел');

  const users = new Users(path.join(dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const quiet = { info() {}, warn() {}, error() {} };
  const admin = createAdmin({ bookings: new BookingStore(path.join(dir, 'b.json')), users, content, catalog, opNames: { IRELS: 'Irels Travel', ANEA: 'Anea Travel' }, log: quiet });
  const server = createServer({ engine: { activeOps: () => [] }, catalog, bookings: null, admin, content, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const get = async (p) => (await fetch(base + p, { headers: { Cookie } })).json();
  const post = async (p, body) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify(body) });
    return { status: r.status, j: await r.json() };
  };

  let j = await get('/admin/api/catalog/review');
  assert.deepStrictEqual(j.counts, { hotels: 2, links: 4 });
  const h1 = j.items.find((x) => x.id === 'H1');
  const anea = h1.links.find((l) => l.op === 'ANEA');
  assert.strictEqual(anea.chainOf, 'IRELS');
  assert.match(anea.why, /през непроверената връзка на Irels Travel/);

  let r = await post('/admin/api/catalog/H1/split', { ops: ['IRELS'] }); // верижните ANEA и SONAR тръгват с нея
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.j.ops.sort(), ['ANEA', 'IRELS', 'SONAR']);
  assert.ok(/^H\d+$/.test(r.j.newId));
  assert.strictEqual(content.data.links['11'].hotelId, r.j.newId, 'страницата на RESORT вече сочи новия хотел');
  assert.strictEqual(content.data.links['11'].state, 'auto');
  assert.strictEqual(content.data.links['10'].hotelId, 'H1');

  r = await post('/admin/api/catalog/H2/confirm', {});
  assert.strictEqual(catalog.get('H2').links.IRELS.state, 'ok');
  j = await get('/admin/api/catalog/review');
  assert.deepStrictEqual(j.counts, { hotels: 0, links: 0 });
  j = await get('/admin/api/catalog/review?q=pegasos');
  assert.strictEqual(j.items.length, 2, 'търсене в целия каталог');
  assert.strictEqual((await post('/admin/api/catalog/H1/split', { ops: ['NOPE'] })).status, 400);
  assert.strictEqual((await fetch(base + '/admin/api/catalog/review')).status, 401);
});

test('преместване към друг хотел: ROYAL, вързан по грешка към WORLD -> към ROYAL; конфликт – грешка', () => {
  const dir = tmp();
  const f = path.join(dir, 'catalog.json');
  fs.writeFileSync(f, JSON.stringify({
    hotels: [
      { id: 'H1', name: 'AQI PEGASOS ROYAL', area: 'ALANYA', links: { SUMMER: { code: 'PR', name: 'AQI PEGASOS ROYAL', state: 'ok' } } },
      { id: 'H2', name: 'AQI PEGASOS WORLD', area: 'SIDE', links: {
        AKAY: { code: 'PW', name: 'AQI PEGASOS WORLD', state: 'ok' },
        IRELS: { code: 'IR', name: 'AQI PEGASOS ROYAL', state: 'check', score: 0.85 },
        ANEA: { code: 'AR', name: 'AQI PEGASOS ROYAL', state: 'check', why: 'chain:IRELS' },
        SONAR: { code: 'SO', name: 'AQI PEGASOS ROYAL', state: 'check', score: 0.85 }, // същото име – с групата
        SUMMER: { code: 'SR', name: 'AQI PEGASOS RESORT', state: 'check', score: 0.75 },
      } },
    ],
    blocked: [], nextId: 3,
  }));
  const c = new Catalog(f);
  const ops = c.withChain('H2', ['IRELS']);
  assert.deepStrictEqual(ops.sort(), ['ANEA', 'IRELS', 'SONAR']);
  c.move('H2', ops, 'H1');
  assert.deepStrictEqual(Object.keys(c.get('H1').links).sort(), ['ANEA', 'IRELS', 'SONAR', 'SUMMER']);
  assert.strictEqual(c.get('H1').links.ANEA.state, 'ok');
  assert.ok(!c.get('H1').links.ANEA.why);
  assert.strictEqual(c.byLink.get('IRELS:IR').id, 'H1');
  assert.throws(() => c.move('H2', ['SUMMER'], 'H1'), /вече има връзка към SUMMER/);
  assert.strictEqual(c.get('H2').links.SUMMER.state, 'check', 'при грешка нищо не се мести');
});

test('нощно обновяване: нов хотел се добавя, оператор с грешка или с много по-малко хотели се пропуска', async () => {
  const { refreshCatalog } = require('../src/catalog/refresh');
  const dir = tmp();
  const catalog = new Catalog(pegasos(dir));
  // CCC миналия път имаше 40 хотела, днес връща 3 – нещо не е наред при тях
  fs.writeFileSync(path.join(dir, 'hotels-CCC.json'), JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ code: `C${i}`, name: `HOTEL ${i}` }))));
  const suppliers = {
    SUMMER: { hotels: async () => [{ code: 'PEGROY', name: 'AQI PEGASOS ROYAL', area: 'ALANYA' }, { code: 'NEWH', name: 'BRAND NEW BEACH HOTEL', area: 'SIDE / KIZILOT', category: '5*', id: 77 }] },
    IRELS: { hotels: async () => { throw new Error('HTTP 500'); } },
    CCC: { hotels: async () => [{ code: 'C1', name: 'HOTEL 1' }, { code: 'C2', name: 'HOTEL 2' }, { code: 'C3', name: 'HOTEL 3' }] },
  };
  let matched = 0;
  const content = { match: () => ++matched };
  const quiet = { info() {}, warn() {}, error() {} };
  const r = await refreshCatalog({ catalog, suppliers, dataDir: dir, content, log: quiet });
  assert.strictEqual(r.ops.SUMMER.created, 1);
  assert.strictEqual(r.ops.SUMMER.already, 1);
  assert.match(r.ops.IRELS.error, /HTTP 500/);
  assert.match(r.ops.CCC.skipped, /3 хотела/);
  const h = catalog.byLink.get('SUMMER:NEWH');
  assert.deepStrictEqual([h.name, h.area, h.stars], ['BRAND NEW BEACH HOTEL', 'SIDE', 5]);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'hotels-SUMMER.json'), 'utf8'))[1].id, 77, 'списъкът за търсене по курорт (Sedna HotelId)');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'hotels-CCC.json'), 'utf8')).length, 40, 'пропуснатият не се презаписва');
  assert.strictEqual(matched, 1, 'снимките от сайта – наново');
  assert.ok(new Catalog(path.join(dir, 'catalog.json')).byLink.get('SUMMER:NEWH'), 'записано на диска');
  assert.strictEqual(catalog.get('H1').links.IRELS.state, 'check', 'решенията от каталога не се пипат');
});

test('админ: обновяване на каталога на ръка – пуска се веднъж, статусът се вижда', async (t) => {
  const dir = tmp();
  const catalog = new Catalog(pegasos(dir));
  let runs = 0;
  // обновяването свършва, когато тестът каже (finish), а не след N ms – иначе на бавна машина второто натискане идва след края му
  let finish;
  const done = new Promise((r) => (finish = r));
  const job = { running: false, last: null, async run() { runs++; this.running = true; await done; this.last = { at: 'x', ops: {} }; this.running = false; } };
  const users = new Users(path.join(dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const quiet = { info() {}, warn() {}, error() {} };
  const admin = createAdmin({ bookings: new BookingStore(path.join(dir, 'b.json')), users, catalog, catalogJob: job, log: quiet });
  const server = createServer({ engine: { activeOps: () => [] }, catalog, bookings: null, admin, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const post = async () => (await fetch(base + '/admin/api/catalog/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: '{}' })).json();
  assert.deepStrictEqual(await post(), { running: true, started: true });
  assert.deepStrictEqual(await post(), { running: true, started: false }, 'второ натискане докато върви – не');
  finish();
  await new Promise((r) => setImmediate(r));
  const st = await (await fetch(base + '/admin/api/catalog/refresh', { headers: { Cookie } })).json();
  assert.deepStrictEqual(st, { running: false, last: { at: 'x', ops: {} } });
  assert.strictEqual(runs, 1);
});

test('скрит курорт (Истанбул): не се показва, не се търси при операторите; от админа се пуска', async (t) => {
  const { Settings } = require('../src/settings');
  const { SearchEngine } = require('../src/engine/search');
  const dir = tmp();
  const f = path.join(dir, 'catalog.json');
  fs.writeFileSync(f, JSON.stringify({ hotels: [
    { id: 'H1', name: 'BOSPHORUS PALACE', area: 'ISTANBUL', links: { AAA: { code: 'BP', name: 'BOSPHORUS PALACE', state: 'ok' } } },
    { id: 'H2', name: 'SIDE BEACH', area: 'SIDE', links: { AAA: { code: 'SB', name: 'SIDE BEACH', state: 'ok' } } },
    { id: 'H3', name: 'SIDE PARK', area: 'SIDE', links: { AAA: { code: 'SP', name: 'SIDE PARK', state: 'ok' } } },
    { id: 'H4', name: 'SIDE SUN', area: 'SIDE', links: { AAA: { code: 'SS', name: 'SIDE SUN', state: 'ok' } } },
  ], blocked: [], nextId: 5 }));
  const catalog = new Catalog(f);
  let calls = 0;
  const offer = (code) => ({ hotelCode: code, room: 'STANDARD ROOM', roomCode: 'STD', board: 'AI', boardName: 'AI', total: 500, currency: 'EUR', status: 'OK' });
  const suppliers = { AAA: { type: 'sejour', search: async ({ hotel }) => (calls++, { offers: [offer(hotel)] }), regions: async () => [{ Code: 'IST', Name: 'ISTANBUL' }], searchRegion: async () => (calls++, [offer('BP')]), normalize: (o) => o } };
  const engine = new SearchEngine({ catalog, suppliers, dataDir: dir });
  const settings = new Settings(path.join(dir, 'settings.json')); // по подразбиране: Истанбул скрит
  const users = new Users(path.join(dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const quiet = { info() {}, warn() {}, error() {} };
  const admin = createAdmin({ bookings: new BookingStore(path.join(dir, 'b.json')), users, catalog, settings, log: quiet });
  const server = createServer({ engine, catalog, bookings: new BookingStore(path.join(dir, 'b2.json')), admin, settings, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const date = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const get = async (p, headers) => {
    const r = await fetch(base + p, { headers });
    return { status: r.status, j: await r.json().catch(() => null) };
  };

  assert.deepStrictEqual((await get('/api/areas')).j.areas.map((a) => a.area), ['SIDE']);
  assert.deepStrictEqual((await get('/api/hotels?q=bosphorus')).j.hotels, []);
  assert.strictEqual((await get(`/api/search?area=istanbul&date=${date}`)).status, 404);
  assert.strictEqual((await get(`/api/search?hotel=H1&date=${date}`)).status, 404);
  assert.strictEqual((await get('/api/hotel/H1')).status, 404);
  assert.strictEqual(calls, 0, 'никакви заявки към операторите за скрития курорт');

  // от админа – пускаме Истанбул
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const list = (await get('/admin/api/areas', { Cookie })).j.areas;
  assert.deepStrictEqual(list.find((a) => a.area === 'ISTANBUL'), { area: 'ISTANBUL', hotels: 1, hidden: true }, 'скритият се вижда в админа, макар и с 1 хотел');
  const r = await fetch(base + '/admin/api/areas/ISTANBUL', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify({ hidden: false }) });
  assert.deepStrictEqual(await r.json(), { area: 'ISTANBUL', hidden: false });
  assert.deepStrictEqual((await get('/api/areas')).j.areas.map((a) => a.area).sort(), ['ISTANBUL', 'SIDE']);
  assert.strictEqual((await get(`/api/search?hotel=H1&date=${date}`)).status, 200);
  assert.ok(calls > 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).hiddenAreas, [], 'записано');
});

test('надценка: по подразбиране 13 %; смяна от админа важи веднага; празно или извън 0–100 – грешка', async (t) => {
  const { Settings } = require('../src/settings');
  const { SearchEngine } = require('../src/engine/search');
  const dir = tmp();
  const f = path.join(dir, 'catalog.json');
  fs.writeFileSync(f, JSON.stringify({ hotels: [{ id: 'H1', name: 'SIDE BEACH', area: 'SIDE', links: { AAA: { code: 'SB', name: 'SIDE BEACH', state: 'ok' } } }], blocked: [], nextId: 2 }));
  const catalog = new Catalog(f);
  const suppliers = { AAA: { type: 'sejour', search: async () => ({ offers: [{ hotelCode: 'SB', room: 'STANDARD ROOM', roomCode: 'STD', board: 'AI', boardName: 'AI', total: 500, currency: 'EUR', status: 'OK' }] }) } };
  const settings = new Settings(path.join(dir, 'settings.json'));
  assert.strictEqual(settings.markupPct, 13);
  const engine = new SearchEngine({ catalog, suppliers, markupPct: settings.markupPct, dataDir: dir });
  settings.onChange = () => (engine.markupPct = settings.markupPct);
  const users = new Users(path.join(dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const quiet = { info() {}, warn() {}, error() {} };
  const admin = createAdmin({ bookings: new BookingStore(path.join(dir, 'b.json')), users, catalog, settings, log: quiet });
  const server = createServer({ engine, catalog, bookings: new BookingStore(path.join(dir, 'b2.json')), admin, settings, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const date = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const price = async () => (await (await fetch(`${base}/api/search?hotel=H1&date=${date}`)).json()).hotels[0].fromPrice;
  assert.strictEqual(await price(), 565, '500 + 13 %');

  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const set = (v) => fetch(base + '/admin/api/markup', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify({ markupPct: v }) });
  assert.strictEqual((await (await fetch(base + '/admin/api/areas', { headers: { Cookie } })).json()).markupPct, 13);
  assert.deepStrictEqual(await (await set('10')).json(), { markupPct: 10 });
  assert.strictEqual(await price(), 550, 'веднага, без рестарт (цените от кеша са нетни)');
  for (const bad of ['', null, '150', '-1', 'abc']) assert.strictEqual((await set(bad)).status, 400, `„${bad}“ не се приема`);
  assert.strictEqual(new Settings(path.join(dir, 'settings.json')).markupPct, 10, 'записано');
  assert.strictEqual((await set('12,5')).status, 200, 'и със запетая');
  assert.strictEqual(await price(), 563, '500 × 1.125 = 562.5 -> нагоре');
});

test('възможни дубликати: „VON RESORT“ = „VONRESORT“; сливане – връзки, снимки от сайта, популярни, промоции, горещи цени, стаи', async (t) => {
  const { Settings } = require('../src/settings');
  const { RoomStore } = require('../src/catalog/roomstore');
  const quiet = { info() {}, warn() {}, error() {} };
  const dir = tmp();
  const f = path.join(dir, 'catalog.json');
  fs.writeFileSync(f, JSON.stringify({ blocked: [], nextId: 10, hotels: [
    { id: 'H1', name: 'VONRESORT GOLDEN COAST HOTEL', area: 'SIDE', links: { AKAY: { code: 'VGC', name: 'VONRESORT GOLDEN COAST HOTEL', state: 'ok' }, SUMMER: { code: 'VRC', name: 'VONRESORT GOLDEN COAST', state: 'auto' } } },
    { id: 'H2', name: 'VON RESORT GOLDEN COAST HOTEL', area: 'SIDE', links: { SONAR: { code: 'VONGCO', name: 'VON RESORT GOLDEN COAST HOTEL', state: 'ok' } } },
    { id: 'H3', name: 'SUN STAR BEACH HOTEL', area: 'ALANYA', links: { AKAY: { code: 'SSB', name: 'SUN STAR BEACH HOTEL', state: 'ok' } } },
    { id: 'H4', name: 'SUNSTAR BEACH', area: 'ALANYA', links: { AKAY: { code: 'SSB2', name: 'SUNSTAR BEACH', state: 'ok' } } },
    { id: 'H5', name: 'GOLDEN COAST', area: 'KEMER', links: { AKAY: { code: 'GCK', name: 'GOLDEN COAST', state: 'ok' } } },
  ] }));
  const catalog = new Catalog(f);
  assert.deepStrictEqual(catalog.duplicates().map((g) => g.map((h) => h.id)), [['H1', 'H2'], ['H3', 'H4']], 'същият курорт, името без интервали и HOTEL; Кемер – друг');

  // снимките от сайта са вързани с H1
  const cf = path.join(dir, 'content.json');
  fs.writeFileSync(cf, JSON.stringify({ site: { 7: { siteId: '7', name: 'VONRESORT GOLDEN COAST', locality: 'Сиде', url: 'https://x/h/7', photos: [{ big: 'https://x/b.jpg', thumb: 'https://x/t.jpg' }], sections: [] } }, links: { 7: { hotelId: 'H1', state: 'auto', score: 1 } }, other: {}, blocked: [] }));
  const content = new ContentStore(cf, null);
  const settings = new Settings(path.join(dir, 'settings.json'));
  settings.addPopular('H2', 'ana');
  settings.addPopular('H1', 'ana');
  settings.addPromotion({ hotelId: 'H2', title: 'Дете безплатно' }, 'ana');
  const d = settings.addHotDate({ date: '2099-06-15' });
  settings.hotDateHotel(d.id, 'H2', 'add');
  const rooms = new RoomStore(path.join(dir, 'rooms.json'));
  rooms.observe('H2', { op: 'SONAR', room: 'STANDARD ROOM', roomType: 'STANDARD ROOM', roomCode: 'STD', roomTypeCode: 'STD' });

  const users = new Users(path.join(dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const admin = createAdmin({ bookings: new BookingStore(path.join(dir, 'b.json')), users, content, catalog, settings, rooms, opNames: { AKAY: 'Akay Tour', SONAR: 'Sonar Tour', SUMMER: 'Summer Tour' }, log: quiet });
  const engine = { activeOps: () => ['AKAY', 'SUMMER', 'SONAR'], trusted: (l) => Boolean(l) && l.state !== 'check', supplierHotels: () => [] };
  const server = createServer({ engine, catalog, bookings: null, admin, content, settings, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (p, body) => (await fetch(base + p, body === undefined ? { headers: { Cookie } } : { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify(body) })).json();

  let j = await call('/admin/api/catalog/duplicates');
  assert.strictEqual(j.total, 2);
  const g = j.items.find((x) => x.hotels.some((h) => h.id === 'H2'));
  assert.strictEqual(g.target, 'H1', 'основният – със снимките от сайта');
  assert.deepStrictEqual(g.hotels.map((h) => [h.id, h.content, h.ops.map((o) => o.opName)]), [['H1', true, ['Akay Tour', 'Summer Tour']], ['H2', false, ['Sonar Tour']]]);
  const sun = j.items.find((x) => x.hotels.some((h) => h.id === 'H3'));
  assert.deepStrictEqual(sun.shared, ['Akay Tour'], 'и двата при Akay – вероятно различни');

  j = await call('/admin/api/catalog/duplicates/merge', { from: 'H2', into: 'H1' });
  assert.strictEqual(j.total, 1);
  assert.deepStrictEqual(Object.keys(catalog.get('H1').links).sort(), ['AKAY', 'SONAR', 'SUMMER']);
  assert.ok(!catalog.get('H2'), 'дубликатът го няма');
  assert.strictEqual(content.card('H1').image, 'https://x/t.jpg', 'снимките остават');
  assert.deepStrictEqual(settings.popular().map((p) => p.hotelId), ['H1'], 'популярните – без повторение');
  assert.strictEqual(settings.promotions()[0].hotelId, 'H1');
  assert.deepStrictEqual(settings.hotDates[0].hotels, ['H1']);
  assert.ok(rooms.table('H1').rows.length, 'стаите на Sonar минават към H1');
  assert.strictEqual(rooms.table('H2'), null);

  // старият номер води към оставения хотел: страницата, ?hotel=, api/hotel
  assert.strictEqual(catalog.resolve('H2'), 'H1');
  let r = await fetch(base + '/hotel/von-resort-golden-coast-hotel-h2/', { redirect: 'manual' });
  assert.deepStrictEqual([r.status, r.headers.get('location')], [301, '../vonresort-golden-coast-hotel-h1/']);
  r = await fetch(base + '/?hotel=H2&date=2027-05-01', { redirect: 'manual' });
  assert.deepStrictEqual([r.status, r.headers.get('location')], [301, '?hotel=H1&date=2027-05-01']);
  assert.strictEqual((await (await fetch(base + '/api/hotel/H2')).json()).hotelId, 'H1');

  j = await call('/admin/api/catalog/duplicates/ignore', { a: 'H3', b: 'H4' });
  assert.strictEqual(j.total, 0, '„не са същите“ – не се показват повече');
  assert.deepStrictEqual(catalog.duplicates(), []);
  assert.match((await call('/admin/api/catalog/duplicates/merge', { from: 'H9', into: 'H1' })).error, /Няма такъв/);
});

test('звезди на ръка от админа: 1–5 или обратно автоматично; не се презаписват от категорията', async (t) => {
  const quiet = { info() {}, warn() {}, error() {} };
  const dir = tmp();
  const f = path.join(dir, 'catalog.json');
  fs.writeFileSync(f, JSON.stringify({ blocked: [], nextId: 3, hotels: [
    { id: 'H1', name: 'PARKIM AYAZ HOTEL', area: 'BODRUM', links: { AKAY: { code: 'PA', name: 'PARKIM AYAZ', state: 'ok', category: '' } } },
    { id: 'H2', name: 'SEA PALACE', area: 'SIDE', stars: 5, starsSrc: 'list', cat: '5*', links: { AKAY: { code: 'SP', name: 'SEA PALACE', state: 'ok', category: '5*' } } },
  ] }));
  const catalog = new Catalog(f);
  const users = new Users(path.join(dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const admin = createAdmin({ bookings: new BookingStore(path.join(dir, 'b.json')), users, catalog, log: quiet });
  const server = createServer({ engine: { activeOps: () => [] }, catalog, bookings: null, admin, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify(body) })).json();

  let j = await post('/admin/api/catalog/H1/stars', { stars: 4 });
  assert.deepStrictEqual([j.hotel.stars, j.hotel.starsManual], [4, true]);
  catalog.applyCategory(catalog.get('H1'), '3*');
  assert.strictEqual(catalog.get('H1').stars, 4, 'нощното обновяване не презаписва ръчните');
  assert.match((await post('/admin/api/catalog/H1/stars', { stars: 7 })).error, /от 1 до 5/);
  j = await post('/admin/api/catalog/H2/stars', { stars: 4 });
  assert.strictEqual(j.hotel.stars, 4);
  j = await post('/admin/api/catalog/H2/stars', { stars: '' });
  assert.deepStrictEqual([j.hotel.stars, j.hotel.starsManual], [5, false], 'обратно автоматично – от категорията при оператора');
  assert.ok(catalog.data.updatedAt, 'кешът на началната страница и страниците за Google се обновява');
});
