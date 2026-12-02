// Началната страница (api/home), промоциите и настройките им в админа – без мрежа
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Catalog = require('../src/catalog/catalog');
const { ContentStore } = require('../src/content/store');
const { SearchEngine } = require('../src/engine/search');
const { BookingStore } = require('../src/bookings/store');
const { Settings } = require('../src/settings');
const { Users } = require('../src/auth');
const { createAdmin } = require('../src/admin/routes');
const { createServer } = require('../src/api/app');
const { parsePromo } = require('../src/promo');

const SITE = 'https://www.example.com';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tcb-home-'));
const quiet = { info() {}, warn() {}, error() {} };

// 8 хотела в Сиде, 2 в Истанбул (скрит), 1 само за възрастни по име
function setup() {
  const dir = tmp();
  const hotels = [];
  const site = {};
  const links = {};
  const text = {
    1: 'Собствен пясъчен плаж на брега на морето. Аквапарк с водни пързалки. СПА център, хамам и закрит басейн.',
    2: 'Аквапарк с водни пързалки, детски клуб. Ultra All Inclusive.',
  };
  for (let i = 1; i <= 10; i++) {
    const area = i > 8 ? 'ISTANBUL' : 'SIDE';
    const name = i === 8 ? 'QUIET BAY ADULTS ONLY' : `HOTEL ${i}`;
    hotels.push({ id: `H${i}`, name, area, stars: i % 2 ? 5 : 4, links: { AAA: { code: `C${i}`, name, state: 'ok' } } });
    site[String(100 + i)] = {
      siteId: String(100 + i), name, stars: 5, locality: 'Сиде', url: `${SITE}/h/${i}`,
      photos: [{ big: `${SITE}/img/BIG_${i}.jpg`, thumb: `${SITE}/img/${i}.jpg` }],
      sections: [{ title: 'Разположение', text: text[i % 2 ? 1 : 2] }], rating: i === 3 ? 4.9 : null, reviews: i === 3 ? 12 : 0,
    };
    links[String(100 + i)] = { hotelId: `H${i}`, state: 'ok' };
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ hotels, blocked: [], nextId: 11 }));
  fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ site, links, other: {}, blocked: [] }));
  const catalog = new Catalog(path.join(dir, 'catalog.json'));
  const content = new ContentStore(path.join(dir, 'content.json'), null);
  const offer = (code) => ({ hotelCode: code, room: 'STANDARD ROOM', roomType: 'STANDARD ROOM', roomCode: 'STD', roomTypeCode: 'STD', board: 'AI', boardName: 'ALL INCLUSIVE', total: 1000, currency: 'EUR', status: 'OK' });
  const engine = new SearchEngine({ catalog, suppliers: { AAA: { type: 'sejour', search: async ({ hotel }) => ({ offers: [offer(hotel)] }) } }, dataDir: dir });
  const settings = new Settings(path.join(dir, 'settings.json'));
  settings.addPromo(parsePromo({ code: 'ЛЯТО10', type: 'pct', value: 10 }), 'ana');
  return { dir, catalog, content, engine, settings };
}

async function serve(t, s) {
  const users = new Users(path.join(s.dir, 'u.json'));
  users.add('ana', 'много-тайна-парола');
  const { MediaStore } = require('../src/media');
  const media = new MediaStore(path.join(s.dir, 'media'));
  const admin = createAdmin({ bookings: new BookingStore(path.join(s.dir, 'b.json')), users, catalog: s.catalog, content: s.content, settings: s.settings, media, siteUrl: SITE, log: quiet });
  const server = createServer({ engine: s.engine, catalog: s.catalog, bookings: null, admin, content: s.content, settings: s.settings, media, siteUrl: SITE, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'ana', password: 'много-тайна-парола' }) });
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  const admin_ = async (p, body) => {
    const r = await fetch(base + p, body === undefined ? { headers: { Cookie } } : { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  const get = async (p) => (await fetch(base + p)).json();
  const upload = async (buf, type = 'image/jpeg') => {
    const r = await fetch(`${base}/admin/api/media`, { method: 'POST', headers: { 'Content-Type': type, Cookie }, body: buf });
    return { status: r.status, json: await r.json() };
  };
  const uploadVideo = async (buf, type = 'video/mp4') => {
    const r = await fetch(`${base}/admin/api/media-video`, { method: 'POST', headers: { 'Content-Type': type, Cookie }, body: buf });
    return { status: r.status, json: await r.json() };
  };
  return { base, admin: admin_, get, upload, uploadVideo };
}

test('api/home: снимки, курорти, колекции; скритите курорти ги няма; нищо от доставчиците', async (t) => {
  const s = setup();
  const { get } = await serve(t, s);
  const j = await get('/api/home');
  assert.strictEqual(j.hero[0].image, `${SITE}/img/SNIMKI/home_header_171255752436.jpg`, 'първата е снимката от началото на сайта');
  assert.ok(j.hero.slice(1).every((x) => x.hotelId && x.image.startsWith(SITE)));
  assert.deepStrictEqual(j.areas.map((a) => [a.area, a.hotels]), [['SIDE', 8]], 'Истанбул е скрит');
  assert.ok(j.areas[0].image.startsWith(`${SITE}/img/BIG_`));
  const col = Object.fromEntries(j.collections.map((c) => [c.key, c.hotels.map((x) => x.hotelId)]));
  assert.ok(col.slides && col.slides.length >= 4, 'аквапарк');
  assert.ok(!('adults' in col), 'само 1 хотел за възрастни – колекцията не се показва (трябват поне 4)');
  assert.ok(Object.values(col).flat().every((id) => !['H9', 'H10'].includes(id)), 'без хотели от скрит курорт');
  assert.deepStrictEqual(j.promos, []);
  assert.strictEqual(j.banner, null);
  // без запис от админа – фирмените данни и офисите от tours-club.com
  const { LEGAL_DEFAULTS, OFFICE_DEFAULTS } = require('../src/settings');
  assert.deepStrictEqual(j.contacts, LEGAL_DEFAULTS);
  assert.deepStrictEqual(j.offices, OFFICE_DEFAULTS);
  assert.ok(/^\d{9}$/.test(j.contacts.eik) && j.contacts.bank.includes('IBAN'));
  const raw = JSON.stringify(j);
  assert.ok(!/AAA|"C\d"/.test(raw), 'няма оператор и код при него');
});

test('промоции: от админа до началната страница, етикет в резултатите и на страницата на хотела', async (t) => {
  const s = setup();
  const { admin, get, base } = await serve(t, s);
  // проверки
  let r = await admin('/admin/api/promotions', { hotelId: 'H99', title: 'Нещо' });
  assert.match(r.json.error, /Изберете хотел/);
  r = await admin('/admin/api/promotions', { hotelId: 'H1', title: 'Да' });
  assert.match(r.json.error, /поне 3/);
  r = await admin('/admin/api/promotions', { hotelId: 'H1', title: 'Дете безплатно', code: 'НЯМА' });
  assert.match(r.json.error, /не важи/);
  r = await admin('/admin/api/promotions', { hotelId: 'H1', title: 'Дете безплатно', image: 'https://evil.example.org/x.jpg' });
  assert.match(r.json.error, /от https:\/\/www\.example\.com/);
  r = await admin('/admin/api/promotions', { hotelId: 'H1', title: 'Дете безплатно', until: '01.01.2020' });
  assert.match(r.json.error, /минал/);
  // добавяне
  r = await admin('/admin/api/promotions', { hotelId: 'h1', title: 'Дете до 12 г. безплатно', badge: 'Дете безплатно', text: 'Две деца безплатно.', code: 'лято10', until: '31.12.2099' });
  assert.strictEqual(r.status, 200);
  const p1 = r.json.promotions[0];
  assert.deepStrictEqual([p1.hotelId, p1.code, p1.until, p1.live, p1.name, p1.by], ['H1', 'ЛЯТО10', '2099-12-31', true, 'HOTEL 1', 'ana']);
  r = await admin('/admin/api/promotions', { hotelId: 'H9', title: 'В Истанбул' }); // скрит курорт – не излиза на сайта
  r = await admin('/admin/api/promotions', { hotelId: 'H2', title: 'Ранно записване', badge: '−20%' });
  const [pH2, pH9] = r.json.promotions;
  assert.deepStrictEqual(r.json.promotions.map((p) => p.hotelId), ['H2', 'H9', 'H1'], 'новите са най-отгоре');

  let j = await get('/api/home');
  assert.deepStrictEqual(j.promos.map((p) => [p.hotelId, p.title]), [['H2', 'Ранно записване'], ['H1', 'Дете до 12 г. безплатно']], 'скритият курорт го няма; веднага след промяната');
  assert.deepStrictEqual([j.promos[1].code, j.promos[1].label, j.promos[1].image], ['ЛЯТО10', '−10%', `${SITE}/img/BIG_1.jpg`]);
  // ред, спиране, изтриване
  await admin(`/admin/api/promotions/${pH9.id}/delete`, {});
  await admin(`/admin/api/promotions/${pH2.id}/down`, {});
  await admin(`/admin/api/promotions/${pH2.id}/off`, {});
  r = await admin('/admin/api/home');
  assert.deepStrictEqual(r.json.promotions.map((p) => [p.hotelId, p.live]), [['H1', true], ['H2', false]]);
  j = await get('/api/home');
  assert.deepStrictEqual(j.promos.map((p) => p.hotelId), ['H1']);
  // кодът спира -> промоцията с него също
  s.settings.updatePromo('ЛЯТО10', { active: false });
  assert.deepStrictEqual((await get('/api/home')).promos, []);
  s.settings.updatePromo('ЛЯТО10', { active: true });

  // етикетът в резултатите и на страницата на хотела
  const res = await (await fetch(`${base}/api/search?hotel=H1&date=2027-06-15&nights=7&adults=2`)).json();
  assert.deepStrictEqual(res.hotels[0].promotion, { title: 'Дете до 12 г. безплатно', badge: 'Дете безплатно', code: 'ЛЯТО10', until: '2099-12-31' });
  assert.strictEqual((await get('/api/hotel/H1')).promotion.title, 'Дете до 12 г. безплатно');
  assert.strictEqual((await get('/api/hotel/H2')).promotion, null, 'спряната не се показва');
});

test('лента, контакти, снимка на курорт; „само за възрастни“ и по името', async (t) => {
  const s = setup();
  const { admin, get, base } = await serve(t, s);
  let r = await admin('/admin/api/banner', { text: 'Ранни записвания', code: 'НЯМА', active: true });
  assert.match(r.json.error, /не важи/);
  r = await admin('/admin/api/banner', { text: '', active: true });
  assert.match(r.json.error, /текст/);
  await admin('/admin/api/banner', { text: 'Ранни записвания  Лято 2027', code: 'лято10', active: true });
  r = await admin('/admin/api/contacts', { phone: 'обадете се', email: 'x@y.bg' });
  assert.match(r.json.error, /Телефонът/);
  r = await admin('/admin/api/contacts', { phone: '+359 2 123 4567', email: 'не е имейл' });
  assert.match(r.json.error, /имейл/);
  // фирмени данни: ЕИК 9/13 цифри, документите – само https://
  r = await admin('/admin/api/contacts', { phone: '+359 2 123 4567', eik: 'BG123456789' });
  assert.match(r.json.error, /ЕИК/);
  await admin('/admin/api/contacts', { phone: '+359 2 123 4567', company: 'Тест Травел ООД', eik: '123 456 789', license: 'РК-01-0000', bank: 'Банка ДСК · IBAN BG00TEST0000', privacyUrl: 'https://evil.example.org/' });
  let legal = (await get('/api/home')).contacts;
  assert.deepStrictEqual([legal.company, legal.eik, legal.license, legal.bank], ['Тест Травел ООД', '123456789', 'РК-01-0000', 'Банка ДСК · IBAN BG00TEST0000']);
  assert.ok(!('privacyUrl' in legal), 'няма вече адреси на документи – страниците са на сайта');

  // офиси: име задължително, телефони със запетая, имейл; празен ред се пропуска; записани – вместо тези по подразбиране
  r = await admin('/admin/api/offices', { offices: [{ city: 'Русе' }] });
  assert.match(r.json.error, /име/);
  r = await admin('/admin/api/offices', { offices: [{ name: 'Офис Русе', phones: '082 123 456, звънни' }] });
  assert.match(r.json.error, /телефоните/);
  r = await admin('/admin/api/offices', { offices: [{ name: 'Офис Русе', email: 'не' }] });
  assert.match(r.json.error, /имейл/);
  r = await admin('/admin/api/offices', { offices: [{ name: 'Офис Русе', geo: '43.85, 225.97' }] });
  assert.match(r.json.error, /координатите/);
  r = await admin('/admin/api/offices', { offices: [{ name: 'Офис Русе', city: 'Русе', address: 'ул.  „Тест“ 1', phones: '082 123 456, 0888 000 000', email: 'ruse@example.com' }, { name: '', city: '' }] });
  assert.deepStrictEqual(r.json.offices, [{ name: 'Офис Русе', city: 'Русе', address: 'ул. „Тест“ 1', phones: '082 123 456, 0888 000 000', email: 'ruse@example.com', hours: '', geo: '' }]);
  assert.deepStrictEqual((await get('/api/home')).offices.map((o) => o.name), ['Офис Русе']);
  await admin('/admin/api/offices', { offices: [] });
  assert.deepStrictEqual((await get('/api/home')).offices, [], 'всички махнати – няма офиси (не се връщат тези по подразбиране)');

  await admin('/admin/api/contacts', { phone: '+359 2 123 4567', email: 'office@example.com', hours: 'Пн–Пт 9–18' });
  r = await admin('/admin/api/area-image', { area: 'SIDE', url: 'https://evil.example.org/side.jpg' });
  assert.match(r.json.error, /от https:\/\/www\.example\.com/);
  await admin('/admin/api/area-image', { area: 'side', url: `${SITE}/img/side.jpg` });

  const j = await get('/api/home');
  assert.deepStrictEqual(j.banner, { text: 'Ранни записвания Лято 2027', code: 'ЛЯТО10' });
  assert.deepStrictEqual(j.contacts, { phone: '+359 2 123 4567', email: 'office@example.com', hours: 'Пн–Пт 9–18' }, 'записани от админа – само попълнените, без тези по подразбиране');
  assert.strictEqual(j.areas[0].image, `${SITE}/img/side.jpg`);
  await admin('/admin/api/area-image', { area: 'SIDE', url: '' });
  assert.ok((await get('/api/home')).areas[0].image.includes('/img/BIG_'), 'празно – по подразбиране');

  // „ADULTS ONLY“ в името – удобството „само за възрастни“ във филтъра на резултатите
  const res = await (await fetch(`${base}/api/search?hotel=H8&date=2027-06-15&nights=7&adults=2`)).json();
  assert.ok(res.hotels[0].amenityKeys.includes('adults'));
  // без вход – нищо
  assert.strictEqual((await fetch(base + '/admin/api/home')).status, 401);
});

test('популярни хотели от админа: в api/home в неговия ред, без скрит курорт, не се повтарят в колекциите', async (t) => {
  const s = setup();
  for (const id of ['H3', 'H9', 'H1']) s.settings.addPopular(id, 'ana');
  const { get } = await serve(t, s);
  const j = await get('/api/home');
  assert.deepStrictEqual(j.popular.map((x) => x.hotelId), ['H3', 'H1'], 'H9 е в скрития Истанбул');
  assert.strictEqual(j.popular[0].rating, 4.9);
  assert.ok(j.popular[0].image.startsWith(`${SITE}/img/BIG_`));
  const inCollections = j.collections.flatMap((c) => c.hotels.map((x) => x.hotelId));
  assert.ok(!inCollections.includes('H3') || inCollections.length >= 8, 'популярните отиват най-отзад в колекциите');
});

// JPEG с даден размер (само заглавката – достатъчна за проверката на размера)
const jpeg = (w, h, pad = 0) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14), Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03]), Buffer.alloc(9 + pad)]);

test('оригинал от хотела: качване (вид, размер), /media/, снимката на първия екран и на курорт', async (t) => {
  const s = setup();
  const { base, admin, get, upload } = await serve(t, s);
  const small = await upload(jpeg(1000, 666));
  assert.strictEqual(small.status, 400);
  assert.match(small.json.error, /1000 px/, 'като снимките от сайта – не');
  assert.strictEqual((await upload(Buffer.from('<svg/>'), 'image/svg+xml')).status, 400, 'само JPEG/PNG/WebP');
  assert.strictEqual((await fetch(`${base}/admin/api/media`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg(2400, 1600) })).status, 401, 'само с вход');
  const ok = await upload(jpeg(2400, 1600));
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual([ok.json.width, ok.json.height], [2400, 1600]);
  assert.match(ok.json.url, /^media\/[0-9a-f]{20}\.jpg$/);
  const f = await fetch(`${base}/${ok.json.url}`);
  assert.strictEqual(f.status, 200);
  assert.strictEqual(f.headers.get('content-type'), 'image/jpeg');
  assert.match(f.headers.get('cache-control'), /immutable/);
  assert.strictEqual((await fetch(`${base}/media/../settings.json`)).status, 404);

  // първият екран: хотелът + качения оригинал
  const withPhoto = s.catalog.data.hotels.find((h) => s.content.summary(h.id) && s.content.summary(h.id).big);
  await admin('/admin/api/cover', { hotelId: withPhoto.id });
  const cover = (await get('/api/home')).cover;
  assert.ok(cover && cover.hotelId === withPhoto.id && cover.image.startsWith(SITE), 'без качена – снимката от сайта');
  let r = await admin('/admin/api/cover', { hotelId: cover.hotelId, image: 'media/0000000000000000aaaa.jpg' });
  assert.strictEqual(r.status, 400, 'само качен файл');
  r = await admin('/admin/api/cover', { hotelId: cover.hotelId, image: ok.json.url });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await get('/api/home')).cover.image, ok.json.url);
  // курорт – качен оригинал
  r = await admin('/admin/api/area-image', { area: 'SIDE', url: ok.json.url });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await get('/api/home')).areas[0].image, ok.json.url);
  // друг хотел – оригиналът не остава под чуждо име
  const other = s.catalog.data.hotels.find((h) => h.id !== cover.hotelId);
  await admin('/admin/api/cover', { hotelId: other.id, image: '' });
  assert.notStrictEqual((await get('/api/home')).cover.image, ok.json.url);
});

test('видео на курорт: качване (MP4), /media/ на части (Range), горе на страницата на курорта', async (t) => {
  const s = setup();
  const { base, admin, uploadVideo } = await serve(t, s);
  // най-малкото „MP4“: кутия ftyp + малко данни
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(12), Buffer.alloc(1000, 7)]);
  assert.strictEqual((await uploadVideo(Buffer.from('не е видео'))).status, 400, 'само MP4 (по байтовете)');
  assert.strictEqual((await uploadVideo(mp4, 'image/jpeg')).status, 415);
  assert.strictEqual((await fetch(`${base}/admin/api/media-video`, { method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: mp4 })).status, 401, 'само с вход');
  const ok = await uploadVideo(mp4);
  assert.strictEqual(ok.status, 200);
  assert.match(ok.json.url, /^media\/[0-9a-f]{20}\.mp4$/);

  const whole = await fetch(`${base}/${ok.json.url}`);
  assert.strictEqual(whole.status, 200);
  assert.strictEqual(whole.headers.get('content-type'), 'video/mp4');
  assert.strictEqual(whole.headers.get('accept-ranges'), 'bytes');
  assert.strictEqual((await whole.arrayBuffer()).byteLength, mp4.length);
  const part = await fetch(`${base}/${ok.json.url}`, { headers: { Range: 'bytes=4-11' } });
  assert.strictEqual(part.status, 206);
  assert.strictEqual(part.headers.get('content-range'), `bytes 4-11/${mp4.length}`);
  assert.strictEqual(Buffer.from(await part.arrayBuffer()).toString(), 'ftypisom');
  assert.strictEqual((await fetch(`${base}/${ok.json.url}`, { headers: { Range: `bytes=${mp4.length + 5}-` } })).status, 416);

  assert.strictEqual((await admin('/admin/api/area-video', { area: 'SIDE', url: 'media/0000000000000000aaaa.mp4' })).status, 400, 'само качено видео');
  assert.strictEqual((await admin('/admin/api/area-video', { area: 'SIDE', url: ok.json.url, credit: 'Видео: GoTürkiye <b>' })).status, 200);
  assert.strictEqual((await admin('/admin/api/area-video', { area: 'SIDE', url: ok.json.url, credit: 'x'.repeat(61) })).status, 400, 'източникът е до 60 знака');
  const slug = s.catalog.data.hotels.find((h) => h.area === 'SIDE') ? 'side' : null;
  assert.ok(slug);
  const page = await fetch(`${base}/kurort/side/`);
  const html = await page.text();
  assert.ok(html.includes(`data-src="${ok.json.url}"`) && html.includes('class="sec-head area-hero"'), 'видеото е горе на страницата');
  assert.ok(!/<video[^>]*\ssrc=/.test(html), 'без src – тегли се само на компютър (site.js)');
  assert.match(page.headers.get('content-security-policy'), /media-src 'self'/);
  assert.ok(html.includes('<small class="ah-credit ah-credit-logo"><span class="vh">Видео: GoTürkiye &lt;b&gt;</span><svg aria-hidden="true"'), 'GoTürkiye – с логото им, текстът за екранните четци е екраниран и без двойно „Видео:“');
  assert.strictEqual((await admin('/admin/api/area-video', { area: 'SIDE', url: '' })).status, 200);
});
