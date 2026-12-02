// Страници за Google: адреси, заглавия, canonical, schema.org, sitemap.xml, robots.txt, noindex – без мрежа
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Catalog = require('../src/catalog/catalog');
const { ContentStore } = require('../src/content/store');
const { SearchEngine } = require('../src/engine/search');
const { Settings } = require('../src/settings');
const { createServer } = require('../src/api/app');
const { hotelSlug, slugify, titleCase } = require('../src/site/seo');

const SITE = 'https://www.example.com';
const quiet = { info() {}, warn() {}, error() {} };

test('адреси: латиница, турските букви, & -> and, H-номерът накрая', () => {
  assert.strictEqual(hotelSlug({ id: 'H874', name: 'SIDE CROWN PALACE' }), 'side-crown-palace-h874');
  assert.strictEqual(slugify('ÇAĞ ŞİRİN Öztürk'), 'cag-sirin-ozturk');
  assert.strictEqual(slugify('ADALYA RESORT & SPA (EX.ADALYA)'), 'adalya-resort-and-spa-ex-adalya');
  assert.strictEqual(titleCase('SIDE CROWN PALACE & SPA'), 'Side Crown Palace & Spa');
});

// H1, H2 в Сиде със снимки и описание; H3 в Сиде без нищо от сайта; H9 в Истанбул (скрит)
function setup({ publicUrl = '', seoIndex = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcb-seo-'));
  const hotels = [
    { id: 'H1', name: 'SEA PALACE <b>', area: 'SIDE', stars: 5, links: { AAA: { code: 'SP1', name: 'SEA PALACE', state: 'ok' } } },
    { id: 'H2', name: 'GARDEN HOTEL', area: 'SIDE', stars: 4, links: { AAA: { code: 'GH2', name: 'GARDEN HOTEL', state: 'ok' } } },
    { id: 'H3', name: 'EMPTY HOTEL', area: 'SIDE', stars: 3, links: { AAA: { code: 'EH3', name: 'EMPTY HOTEL', state: 'ok' } } },
    { id: 'H9', name: 'BOSPHORUS', area: 'ISTANBUL', stars: 5, links: { AAA: { code: 'BO9', name: 'BOSPHORUS', state: 'ok' } } },
  ];
  const site = {};
  const links = {};
  for (const [i, h] of hotels.entries()) {
    if (h.id === 'H3') continue;
    site[String(i)] = { siteId: String(i), name: h.name, stars: h.stars, locality: 'Сиде', url: `${SITE}/h/${i}`, fetchedAt: '2026-11-20T10:00:00Z',
      photos: [{ big: `${SITE}/img/BIG_${h.id}.jpg`, thumb: `${SITE}/img/${h.id}.jpg` }],
      sections: [{ title: 'Разположение', text: `Хотелът е на брега на морето в ${h.id === 'H9' ? 'Истанбул' : 'Сиде'}. Собствен пясъчен плаж, аквапарк с водни пързалки.` }], rating: 4.7, reviews: 8 };
    links[String(i)] = { hotelId: h.id, state: 'ok' };
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ hotels, blocked: [], nextId: 10 }));
  fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({ site, links, other: {}, blocked: [] }));
  const catalog = new Catalog(path.join(dir, 'catalog.json'));
  const content = new ContentStore(path.join(dir, 'content.json'), null);
  const offer = (code) => ({ hotelCode: code, room: 'STANDARD ROOM', roomType: 'STANDARD ROOM', roomCode: 'STD', roomTypeCode: 'STD', board: 'AI', boardName: 'ALL INCLUSIVE', total: 1000, currency: 'EUR', status: 'OK' });
  const engine = new SearchEngine({ catalog, suppliers: { AAA: { type: 'sejour', search: async ({ hotel }) => ({ offers: [offer(hotel)] }) } }, dataDir: dir });
  const settings = new Settings(path.join(dir, 'settings.json'));
  return createServer({ engine, catalog, bookings: null, content, settings, siteUrl: SITE, publicUrl, seoIndex, log: quiet });
}

async function serve(t, opts) {
  const server = setup(opts);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (p) => {
    const r = await fetch(base + p, { redirect: 'manual' });
    return { status: r.status, headers: r.headers, text: await r.text() };
  };
}
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('без SEO_INDEX: всичко е noindex, robots.txt забранява, sitemap без PUBLIC_URL – 404', async (t) => {
  const get = await serve(t);
  const home = await get('/');
  assert.strictEqual(home.status, 200);
  assert.match(home.text, /<title>Хотели в Турция – цени в реално време \| Tours Club<\/title>/);
  assert.match(home.text, /<meta name="robots" content="noindex">/);
  assert.strictEqual(home.headers.get('x-robots-tag'), 'noindex');
  assert.match(home.text, /<base href="\.\/">/);
  assert.ok(!/<!--(BASE|HEAD|SEO|NAV)-->/.test(home.text), 'всички места са попълнени');
  assert.ok(home.text.includes('<a href="kurort/side/">Хотели в Сиде</a>'), 'връзки към курортите в долната част');
  assert.ok(!home.text.includes('kurort/istanbul/'), 'скрит курорт – не');
  assert.strictEqual((await get('/robots.txt')).text, 'User-agent: *\nDisallow: /\n');
  assert.strictEqual((await get('/sitemap.xml')).status, 404);
});

test('страница на курорт: заглавие, текст, всички хотели като връзки; скрит курорт – 404', async (t) => {
  const get = await serve(t);
  const r = await get('/kurort/side/');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /<title>Хотели в Сиде, Турция – цени в реално време \| Tours Club<\/title>/);
  assert.match(r.text, /<base href="\.\.\/\.\.\/">/);
  assert.match(r.text, /<body data-page="area" data-area="SIDE" data-name="Сиде">/);
  assert.match(r.headers.get('content-security-policy'), /base-uri 'self'/, 'иначе браузърът не приема <base> и site.js не се зарежда');
  assert.match(r.text, /<h1>Хотели в Сиде<\/h1>/);
  assert.match(r.text, /3 хотела в Сиде, от тях 1 петзвезден\. 2 хотела с аквапарк/);
  const hrefs = [...r.text.matchAll(/class="seo-hotel" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(hrefs, ['hotel/sea-palace-b-h1/', 'hotel/garden-hotel-h2/', 'hotel/empty-hotel-h3/'], 'със снимки първо, после по звезди');
  assert.ok(r.text.includes('SEA PALACE &lt;b&gt;'), 'името е екранирано');
  // данните за филтрите вляво (site.js → initAreaFilters)
  const li = [...r.text.matchAll(/<li([^>]*)><a class="seo-hotel"/g)].map((m) => m[1]);
  assert.match(li[0], /data-stars="5"/);
  assert.match(li[0], / data-am="[^"]*\bslides\b[^"]*"/);
  assert.match(li[0], /data-rating="4\.7"/);
  assert.match(li[0], /data-boards=""/, 'изхранването не е известно (няма Summer Tour, няма в описанието)');
  assert.ok(!/data-am|data-rating/.test(li[2]), 'празният хотел – само звездите');
  assert.ok(r.text.includes('<aside id="area-filters" class="side" aria-label="Филтри"></aside>') && r.text.includes('id="area-bar"'));
  const list = ld(r.text).find((x) => x['@type'] === 'ItemList');
  assert.strictEqual(list.itemListElement.length, 3);
  assert.strictEqual((await get('/kurort/side')).headers.get('location'), 'side/', 'без / накрая – пренасочване');
  assert.strictEqual((await get('/kurort/istanbul/')).status, 404);
  assert.strictEqual((await get('/kurort/nowhere/')).status, 404);
});

test('страница на хотел: съдържание от сървъра, schema.org Hotel, грешно име в адреса -> 301', async (t) => {
  const get = await serve(t, { publicUrl: 'https://hoteli-turcia.com/', seoIndex: true });
  const r = await get('/hotel/sea-palace-b-h1/');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /<title>Sea Palace &lt;b&gt; 5\* – Сиде, Турция \| Tours Club<\/title>/);
  assert.match(r.text, /<meta name="robots" content="index, follow">/);
  assert.strictEqual(r.headers.get('x-robots-tag'), null);
  assert.match(r.text, /<link rel="canonical" href="https:\/\/hoteli-turcia\.com\/hotel\/sea-palace-b-h1\/">/);
  assert.match(r.text, /<meta property="og:image" content="https:\/\/www\.example\.com\/img\/BIG_H1\.jpg">/);
  assert.match(r.text, /<body data-page="hotel" data-hotel="H1" data-name="SEA PALACE &lt;b&gt;" class="view-hotel">/);
  assert.match(r.text, /<section id="hotel" class="hotel-page"><nav class="crumbs"><a class="link back" href="kurort\/side\/">/, 'съдържанието е в страницата');
  assert.match(r.text, /<dt>Разположение<\/dt><dd>Хотелът е на брега на морето/);
  const hotel = ld(r.text).find((x) => x['@type'] === 'Hotel');
  assert.deepStrictEqual([hotel.name, hotel.starRating.ratingValue, hotel.address.addressLocality, hotel.url], ['SEA PALACE <b>', 5, 'Сиде', 'https://hoteli-turcia.com/hotel/sea-palace-b-h1/']);
  assert.ok(!r.text.includes('</b>'), 'JSON-LD не може да затвори script');
  assert.ok(!/SP1|AAA/.test(r.text), 'нищо от доставчика');
  // грешно име / без / накрая – към правилния адрес, със запазени дати
  let x = await get('/hotel/old-name-h1/?date=2027-06-15');
  assert.deepStrictEqual([x.status, x.headers.get('location')], [301, '../sea-palace-b-h1/?date=2027-06-15']);
  x = await get('/hotel/sea-palace-b-h1');
  assert.deepStrictEqual([x.status, x.headers.get('location')], [301, 'sea-palace-b-h1/']);
  assert.strictEqual((await get('/hotel/bosphorus-h9/')).status, 404, 'скрит курорт');
  assert.strictEqual((await get('/hotel/nothing-h99/')).status, 404);
  // без описание и снимки – noindex
  assert.match((await get('/hotel/empty-hotel-h3/')).text, /<meta name="robots" content="noindex">/);
  // ?hotel=H1 от сайта – същото съдържание, canonical към хубавия адрес
  x = await get('/?hotel=H1&date=2027-06-15');
  assert.match(x.text, /<base href="\.\/">/);
  assert.match(x.text, /<link rel="canonical" href="https:\/\/hoteli-turcia\.com\/hotel\/sea-palace-b-h1\/">/);
});

test('с SEO_INDEX и PUBLIC_URL: sitemap.xml и robots.txt; url в API-то', async (t) => {
  const get = await serve(t, { publicUrl: 'https://hoteli-turcia.com', seoIndex: true });
  const sm = await get('/sitemap.xml');
  assert.match(sm.headers.get('content-type'), /application\/xml/);
  const locs = [...sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepStrictEqual(locs, ['https://hoteli-turcia.com/', ...['kontakti', 'obshti-usloviya', 'poveritelnost', 'biskvitki'].map((x) => `https://hoteli-turcia.com/${x}/`), 'https://hoteli-turcia.com/kurort/side/', 'https://hoteli-turcia.com/hotel/sea-palace-b-h1/', 'https://hoteli-turcia.com/hotel/garden-hotel-h2/'], 'без празния хотел и без скрития курорт');
  assert.ok(sm.text.includes('<lastmod>2026-11-20</lastmod>'));
  assert.strictEqual((await get('/robots.txt')).text, 'User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\nSitemap: https://hoteli-turcia.com/sitemap.xml\n');
  const s = JSON.parse((await get('/api/search?hotel=H1&date=2027-06-15&nights=7&adults=2')).text);
  assert.strictEqual(s.hotels[0].url, 'hotel/sea-palace-b-h1/');
  assert.strictEqual(JSON.parse((await get('/api/hotel/H1')).text).url, 'hotel/sea-palace-b-h1/');
});

test('горната лента: курортите като връзки, отбелязан текущият, скритите ги няма, „Още“ след седмия', async (t) => {
  const get = await serve(t);
  const home = (await get('/')).text;
  assert.ok(home.includes('<nav class="topnav" aria-label="Курорти"><a href="kurort/side/">Сиде</a><details class="topnav-more topnav-all"><summary>Курорти</summary><div class="topnav-menu"><a href="kurort/side/">Сиде</a></div></details></nav>'), 'само показваните курорти, без Истанбул; на телефона – меню „Курорти“');
  assert.ok((await get('/kurort/side/')).text.includes('<a href="kurort/side/" aria-current="page">Сиде</a>'));
  assert.ok((await get('/hotel/sea-palace-b-h1/')).text.includes('<a href="kurort/side/" data-cur="">Сиде</a>'), 'на хотела – курортът му е отбелязан');

  // много курорти: първо Анталия, Белек, Сиде…, после по брой хотели; след седмия – „Още курорти“
  const { createSeo } = require('../src/site/seo');
  const areas = ['ALANYA', 'SIDE', 'KEMER', 'BODRUM', 'BELEK', 'MARMARIS', 'KUSADASI', 'ANTALYA', 'FETHIYE', 'AYVALIK'];
  const hotels = areas.flatMap((a, i) => Array.from({ length: 20 - i }, (_, j) => ({ id: `H${i * 100 + j}`, name: `${a} ${j}`, area: a, links: {} })));
  const seo = createSeo({ catalog: { data: { hotels }, get: () => null }, searchable: () => true, template: '<body data-page=""><!--TOPNAV--><!--BASE--><!--HEAD--><!--SEO--><!--NAV-->' });
  const html = seo.handle(new URL('http://x/kurort/fethiye/')).html;
  const nav = html.slice(html.indexOf('<nav class="topnav"'), html.indexOf('</nav>') + 6);
  const shown = [...nav.replace(/<details.*<\/details>/, '').matchAll(/<a href="kurort\/([a-z-]+)\/"(?! class="m")[^>]*>/g)].map((m) => m[1]);
  assert.deepStrictEqual(shown, ['antalya', 'belek', 'side', 'alanya', 'kemer', 'bodrum', 'marmaris']);
  const moreHtml = nav.slice(nav.indexOf('<details'), nav.indexOf('</details>'));
  const more = [...moreHtml.matchAll(/kurort\/([a-z-]+)\//g)].map((m) => m[1]);
  assert.deepStrictEqual(more, ['kusadasi', 'fethiye', 'ayvalik']);
  assert.ok(nav.includes('<summary data-cur="">Още курорти</summary>'), 'текущият е в „Още“ – отбелязано');
  // на телефона – менюто „Курорти“ с всички, текущият отбелязан
  const all = nav.slice(nav.indexOf('topnav-all'));
  assert.deepStrictEqual([...all.matchAll(/kurort\/([a-z-]+)\//g)].map((m) => m[1]), [...shown, 'kusadasi', 'fethiye', 'ayvalik']);
  assert.ok(all.includes('<summary data-cur="">Курорти</summary>') && all.includes('<a href="kurort/fethiye/" aria-current="page">Фетие</a>'));
});

test('контакти, общи условия, поверителност, бисквитки – страници на сайта, без връзки към tours-club.com', async (t) => {
  const get = await serve(t, { publicUrl: 'https://hoteli-turcia.com', seoIndex: true });
  const r = await get('/kontakti');
  assert.strictEqual(r.status, 301, 'без / накрая – пренасочване');
  const k = await get('/kontakti/');
  assert.strictEqual(k.status, 200);
  assert.ok(k.text.includes('<body data-page="info"'));
  assert.ok(k.text.includes('<base href="../">'));
  assert.ok(k.text.includes('<link rel="canonical" href="https://hoteli-turcia.com/kontakti/">'));
  for (const x of ['Офис Пловдив', 'href="tel:+359888353055"', 'mailto:varna@tours-club.com', 'ЕИК', '130866294', 'IBAN BG16FINV91501004042182', 'google.com/maps/dir/?api=1&amp;destination=42.70603%2C23.31408', 'id="office-map"', 'data-lat="43.20441"', 'Конт Андрованти']) assert.ok(k.text.includes(x), x);

  const u = (await get('/obshti-usloviya/')).text;
  assert.ok(u.includes('<h1>Общи условия</h1>') && u.includes('<h3>1. Записване</h3>'));
  assert.ok(!u.includes('<!-- От https://www.tours-club.com'), 'бележката за източника не излиза на страницата');
  const p = (await get('/poveritelnost/')).text;
  assert.ok(p.includes('Регламент (ЕС) 2016/679') && p.includes('mailto:office@tours-club.com') && !p.includes('email protected'));
  const c = (await get('/biskvitki/')).text;
  assert.ok(c.includes('не записва бисквитки') && c.includes('www.example.com'), 'хостът на снимките – от SITE_URL');

  // сайтът не записва нищо в браузъра – иначе страницата „Бисквитки“ лъже
  const js = (await get('/site.js')).text;
  assert.ok(!/localStorage|sessionStorage|document\.cookie|indexedDB/.test(js), 'site.js пише в браузъра – обновете src/site/legal.js');
  // футърът води към нашите страници, не към tours-club.com
  assert.ok(js.includes("['kontakti/', 'Контакти']") && !/tours-club\.com\/(общи|полит|контакт)/.test(js));
  assert.strictEqual((await get('/nqma-takava/')).status, 404);
});
