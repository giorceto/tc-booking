// Страници за Google: готово съдържание от сървъра, за да се виждат хотелите и курортите и без JavaScript.
//   /                              началната страница (заглавие, описание, връзки към курортите)
//   /kurort/side/                  „Хотели в Сиде“: текст и всички хотели в курорта като връзки
//   /hotel/side-crown-palace-h874/ хотелът: снимки, описание, удобства, schema.org Hotel
//   /kontakti/, /obshti-usloviya/, /poveritelnost/, /biskvitki/ – страниците от футъра (src/site/legal.js)
//   /sitemap.xml, /robots.txt
// Сайтът (site.js) после поема страницата както обикновено. Всички адреси са относителни спрямо <base>,
// за да работи и зад Caddy с префикс (busrent.eu/book/), и на собствен домейн.
// Индексиране – само с SEO_INDEX=1 (иначе noindex навсякъде) и PUBLIC_URL за пълните адреси (canonical, sitemap).
const { translit, parseStars } = require('../catalog/normalize');
const fs = require('fs');
const path = require('path');

// логото на източника на видеото вместо текста „Видео: …“ (бяло, вградено в страницата – CSP не пуска чужди картинки)
// goturkiye.svg – логото „Türkiye“ от goturkiye.com (без лентата „Sustainable“), както е в края на видеата им
const CREDIT_LOGOS = [[/go\s*t[uü]rkiye/i, fs.readFileSync(path.join(__dirname, 'logos', 'goturkiye.svg'), 'utf8').replace('<svg ', '<svg aria-hidden="true" focusable="false" ')]];
const creditHtml = (credit, esc) => {
  const logo = (CREDIT_LOGOS.find(([re]) => re.test(credit)) || [])[1];
  return logo
    ? `<small class="ah-credit ah-credit-logo"><span class="vh">Видео: ${esc(credit)}</span>${logo}</small>`
    : `<small class="ah-credit">Видео: ${esc(credit)}</small>`;
};

const AREA_BG = {
  ANTALYA: 'Анталия', BELEK: 'Белек', SIDE: 'Сиде', ALANYA: 'Алания', KEMER: 'Кемер', BODRUM: 'Бодрум', MARMARIS: 'Мармарис',
  FETHIYE: 'Фетие', DALAMAN: 'Даламан', KUSADASI: 'Кушадасъ', DIDIM: 'Дидим', CESME: 'Чешме', IZMIR: 'Измир', AYVALIK: 'Айвалък',
  ISTANBUL: 'Истанбул', KAPADOKYA: 'Кападокия', CANAKKALE: 'Чанаккале', EDREMIT: 'Едремит', SEFERIHISAR: 'Сеферихисар', TEKIRDAG: 'Текирдаг', CORLU: 'Чорлу', AYDIN: 'Айдън', BALIKESIR: 'Балъкесир',
};
const areaName = (a) => AREA_BG[a] || (a ? a.charAt(0) + a.slice(1).toLowerCase() : '');
// Горната лента: първо тези (ако се показват), после останалите по брой хотели; TOP_SHOWN се виждат, другите – в „Още“
const TOP = ['ANTALYA', 'BELEK', 'SIDE', 'ALANYA', 'KEMER', 'BODRUM', 'MARMARIS', 'KUSADASI', 'FETHIYE', 'DIDIM', 'DALAMAN', 'CESME', 'IZMIR'];
const TOP_SHOWN = 7;
const AMEN = { slides: 'с аквапарк', beach: 'със собствен плаж', sea: 'на първа линия', adults: 'само за възрастни', spa: 'със СПА център', kids: 'с детски клуб' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const starsOf = (h) => h.stars || parseStars(h.cat).stars || null;
// „SIDE CROWN PALACE“ -> „Side Crown Palace“ (за заглавието в Google)
const titleCase = (s) => String(s).toLowerCase().replace(/(^|[\s(/&.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

const slugify = (s) => translit(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
const hotelSlug = (h) => `${slugify(h.name) || 'hotel'}-${h.id.toLowerCase()}`;
const hotelPath = (h) => `hotel/${hotelSlug(h)}/`;
const areaSlug = (area) => String(area).toLowerCase().replace(/[^a-z0-9]+/g, '-');
const areaPath = (area) => `kurort/${areaSlug(area)}/`;

// Първите ~155 знака на текста, до цяла дума
function snippet(text, max = 155) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

/**
 * @param template    index.html с логото, голямата снимка и картата (sitePages)
 * @param searchable  (h) => може ли хотелът да се търси (курортът не е скрит, има активен оператор)
 */
// boardsOf(h, текст на описанието) -> ['UAI', 'AI', …] – изхранванията за филтъра на курорта (src/content/boards.js)
// areaVideo(area) – видеото горе на страницата на курорта (админ → Снимки на курортите), areaVideoCredit(area) – източникът му, areaImage(area) – снимката му
function createSeo({ catalog, content = null, geo = null, legal = null, searchable, template, publicUrl = '', index = false, heroImage = '', boardsOf = () => [], areaVideo = () => '', areaVideoCredit = () => '', areaImage = () => '', cacheMs = 10 * 60000 }) {
  const base = publicUrl.replace(/\/+$/, '');
  const abs = (p) => (base ? `${base}/${p}` : '');
  // снимките от нашия сървър (media/…) са с относителен адрес – за Google и социалните мрежи трябва пълен
  const absImg = (u) => (!u ? '' : /^https?:\/\//.test(u) ? u : abs(u));
  const cache = new Map(); // ключ -> { at, page }
  const resolve = (id) => (catalog.resolve ? catalog.resolve(id) : id);

  // Курортите, които се показват: [{ area, hotels: [h…] }] по броя хотели
  function areaList() {
    const by = new Map();
    for (const h of catalog.data.hotels) if (h.area && searchable(h)) (by.get(h.area) || by.set(h.area, []).get(h.area)).push(h);
    return [...by].map(([area, hotels]) => ({ area, hotels })).sort((a, b) => b.hotels.length - a.hotels.length);
  }
  const areaBySlug = (slug) => areaList().find((a) => areaSlug(a.area) === slug) || null;

  // Връзките към курортите в горната лента. current – курортът на страницата (на страницата на курорта – aria-current).
  // На телефона – само менюто „Курорти“ с всички (класът topnav-all).
  function topNav(current = '', isPage = false) {
    const list = areaList().filter((a) => a.hotels.length >= 3 || a.area === current).map((a) => a.area); // курорт с 1-2 хотела – само долу
    const order = [...TOP.filter((a) => list.includes(a)), ...list.filter((a) => !TOP.includes(a))];
    const link = (a) => `<a href="${areaPath(a)}"${a === current ? (isPage ? ' aria-current="page"' : ' data-cur=""') : ''}>${esc(areaName(a))}</a>`;
    const main = order.slice(0, TOP_SHOWN);
    const more = order.slice(TOP_SHOWN);
    // на телефона: само „Курорти“ – меню с всички (иначе редът с курортите бута търсачката надолу)
    return `<nav class="topnav" aria-label="Курорти">${main.map((a) => link(a)).join('')}${more.length
      ? `<details class="topnav-more"><summary${more.includes(current) ? ' data-cur=""' : ''}>Още курорти</summary><div class="topnav-menu">${more.map((a) => link(a)).join('')}</div></details>` : ''}`
      + `<details class="topnav-more topnav-all"><summary${current ? ' data-cur=""' : ''}>Курорти</summary><div class="topnav-menu">${order.map((a) => link(a)).join('')}</div></details></nav>`;
  }

  // Обща част: <head>, <base>, атрибутите на <body>, съдържанието
  function page({ depth = 0, title, description, canonical = '', image = '', robots = index ? 'index, follow' : 'noindex', ld = [], body = {}, seo = '', hotel = '', status = 200, area: cur = '', areaPage = false }) {
    const head = [
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(description)}">`,
      `<meta name="robots" content="${robots}">`,
      canonical ? `<link rel="canonical" href="${esc(canonical)}">` : '',
      `<meta property="og:type" content="website">`,
      `<meta property="og:site_name" content="Tours Club">`,
      `<meta property="og:locale" content="bg_BG">`,
      `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(description)}">`,
      canonical ? `<meta property="og:url" content="${esc(canonical)}">` : '',
      absImg(image) ? `<meta property="og:image" content="${esc(absImg(image))}">` : '',
      `<meta name="twitter:card" content="summary_large_image">`,
      ...ld.map(jsonLd),
    ].filter(Boolean).join('\n');
    const attrs = Object.entries(body).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    const nav = `<nav class="wrap foot-areas" aria-label="Курорти">${areaList().map((a) => `<a href="${areaPath(a.area)}">Хотели в ${esc(areaName(a.area))}</a>`).join('')}</nav>`;
    let html = template
      .replace('<!--BASE-->', `<base href="${depth ? '../'.repeat(depth) : './'}">`)
      .replace('<!--HEAD-->', head)
      .replace('<body data-page="">', `<body data-page="${esc(body['data-page'] || 'home')}"${attrs.replace(/ data-page="[^"]*"/, '')}>`)
      .replace('<!--SEO-->', seo)
      .replace('<!--NAV-->', nav)
      .replace('<!--TOPNAV-->', topNav(cur, areaPage));
    if (hotel) html = html.replace('<section id="hotel" class="hotel-page" hidden></section>', `<section id="hotel" class="hotel-page">${hotel}</section>`);
    return { status, html, robots };
  }

  // ---------- началната страница ----------
  function home() {
    const areas = areaList().slice(0, 8).map((a) => areaName(a.area));
    return page({
      title: 'Хотели в Турция – цени в реално време | Tours Club',
      description: `Хотели в ${areas.slice(0, 6).join(', ')} и др. Търсим едновременно при туроператорите в Турция и показваме най-добрата цена. Ранното записване е включено, плащане след потвърждение.`,
      canonical: abs(''),
      image: heroImage,
      ld: [{ '@context': 'https://schema.org', '@type': 'TravelAgency', name: 'Tours Club', url: abs('') || undefined, areaServed: 'Турция' }],
    });
  }

  // ---------- курорт ----------
  function area(slug) {
    const a = areaBySlug(slug);
    if (!a) return notFound(2, 'Няма такъв курорт');
    const name = areaName(a.area);
    const rows = a.hotels.map((h) => ({ h, s: content ? content.summary(h.id) : null }));
    rows.sort((x, y) => Boolean(y.s && y.s.big) - Boolean(x.s && x.s.big) || (starsOf(y.h) || 0) - (starsOf(x.h) || 0) || ((y.s && y.s.rating) || 0) - ((x.s && x.s.rating) || 0) || x.h.name.localeCompare(y.h.name));
    const count = (k) => rows.filter((r) => r.s && r.s.amenityKeys.includes(k)).length;
    const facts = Object.entries(AMEN).map(([k, l]) => [count(k), l]).filter(([n]) => n > 0).slice(0, 4).map(([n, l]) => `${plural(n, 'хотел', 'хотела')} ${l}`);
    const five = rows.filter((r) => starsOf(r.h) === 5).length;
    const intro = `${plural(a.hotels.length, 'хотел', 'хотела')} в ${name}${five ? `, от тях ${five === 1 ? '1 петзвезден' : `${five} петзвездни`}` : ''}. ${facts.length ? `${facts.join(', ')}. ` : ''}Изберете дати, за да видите свободните стаи и най-добрите цени при туроператорите в реално време. Ранното записване е включено в цената, а плащането е след потвърждение.`;
    // данните за филтрите вляво (site.js → initAreaFilters): звезди, изхранване, удобства, оценка, име
    const items = rows.map((r) => {
      const st = starsOf(r.h);
      const data = [
        st ? ` data-stars="${st}"` : '',
        ` data-boards="${esc(boardsOf(r.h, r.s ? r.s.text : '').join(' '))}"`,
        r.s && r.s.amenityKeys.length ? ` data-am="${esc(r.s.amenityKeys.join(' '))}"` : '',
        r.s && r.s.rating ? ` data-rating="${r.s.rating}"` : '',
      ].join('');
      return `<li${data}><a class="seo-hotel" href="${hotelPath(r.h)}">${r.s && r.s.thumb ? `<img src="${esc(r.s.thumb)}" alt="" loading="lazy" decoding="async">` : '<span class="seo-noimg"></span>'}<span><strong>${esc(r.h.name)}</strong>${st ? ` <span class="stars" aria-label="${st} звезди">${'★'.repeat(st)}</span>` : ''}${r.s && r.s.rating ? `<small> · ★ ${r.s.rating.toFixed(1)}</small>` : ''}</span></a></li>`;
    });
    // без JavaScript – само списъкът; с него – филтри вляво и подредба (колоната се появява, когато са готови)
    const firstImg = rows.find((r) => r.s && r.s.big);
    // с видео: заглавието е върху него – видеото тръгва само на компютър (site.js → initAreaVideo), иначе остава снимката
    const video = areaVideo(a.area);
    const poster = areaImage(a.area) || (firstImg ? firstImg.s.big : '');
    const credit = video ? areaVideoCredit(a.area) : '';
    const head = video
      ? `<div class="sec-head area-hero">${poster ? `<img class="ah-poster" src="${esc(poster)}" alt="" decoding="async">` : ''}<video class="ah-video" data-src="${esc(video)}" muted loop playsinline preload="none" aria-hidden="true"${poster ? ` poster="${esc(poster)}"` : ''}></video><div class="ah-txt"><h1>Хотели в ${esc(name)}</h1><p>${esc(intro)}</p></div>${credit ? creditHtml(credit, esc) : ''}</div>`
      : `<div class="sec-head"><h1>Хотели в ${esc(name)}</h1><p>${esc(intro)}</p></div>`;
    const seo = `<section id="seo" class="seo-area">${head}`
      + `<div class="area-layout"><aside id="area-filters" class="side" aria-label="Филтри"></aside><div class="list-main"><div id="area-bar" class="sortbar"></div>`
      + `<ul class="seo-list">${items.join('')}</ul><p id="area-empty" class="note" hidden>Няма хотели по тези филтри.</p></div></div></section>`;
    return page({
      depth: 2,
      title: `Хотели в ${name}, Турция – цени в реално време | Tours Club`,
      description: snippet(intro),
      canonical: abs(areaPath(a.area)),
      image: firstImg ? firstImg.s.big : heroImage,
      body: { 'data-page': 'area', 'data-area': a.area, 'data-name': name },
      area: a.area,
      areaPage: true,
      seo,
      ld: [
        { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Хотели в Турция', item: abs('') || undefined },
          { '@type': 'ListItem', position: 2, name: `Хотели в ${name}`, item: abs(areaPath(a.area)) || undefined },
        ] },
        { '@context': 'https://schema.org', '@type': 'ItemList', name: `Хотели в ${name}`, itemListElement: rows.slice(0, 100).map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: r.h.name, url: abs(hotelPath(r.h)) || undefined })) },
      ],
    });
  }

  // ---------- хотел ----------
  function hotel(h, depth) {
    const c = content ? content.full(h.id) : null;
    const g = geo ? geo.get(h.id) : null;
    const st = starsOf(h);
    const name = areaName(h.area);
    const sections = (c && c.sections) || [];
    const photos = (c && c.photos) || [];
    const loc = sections.find((s) => /Разположение/i.test(s.title)) || sections[0];
    const pretty = titleCase(h.name);
    const description = loc ? snippet(loc.text) : `${pretty}${st ? ` ${st}*` : ''} в ${name}, Турция: снимки, описание и цени в реално време при туроператорите. Ранното записване е включено в цената.`;
    const amen = (c && c.amenities) || [];
    // съдържанието, докато site.js зареди страницата (и за Google): същото като на страницата на хотела
    const snap = [
      `<nav class="crumbs"><a class="link back" href="${areaPath(h.area)}">← Всички хотели в ${esc(name)}</a></nav>`,
      photos.length ? `<div class="mosaic n${Math.min(photos.length, 5)}">${photos.slice(0, 5).map((p, i) => `<span class="m${i}"><img src="${esc(i ? p.thumb : p.big)}" alt="${i ? '' : esc(h.name)}"${i ? ' loading="lazy"' : ''}></span>`).join('')}</div>` : '',
      `<section class="h-overview"><div><h1>${esc(h.name)}${st ? ` <span class="stars" aria-label="${st} звезди">${'★'.repeat(st)}</span>` : ''}</h1><div class="area">${esc(name)}, Турция</div>`,
      amen.length ? `<div class="amenities"><h2>Удобства</h2><ul class="amen-grid">${amen.map((a) => `<li>${esc(a.label)}</li>`).join('')}</ul></div>` : '',
      `</div></section>`,
      `<section class="h-section"><h2>За хотела</h2>${sections.length ? `<dl class="about">${sections.map((s) => `<dt>${esc(s.title)}</dt><dd>${esc(s.text)}</dd>`).join('')}</dl>` : '<p class="muted">Още няма описание.</p>'}</section>`,
      `<section class="h-section"><h2>Цени и свободни стаи</h2><p>Изберете дати и гости, за да видим свободните стаи и най-добрите цени при туроператорите в реално време.</p></section>`,
    ].join('');
    return page({
      depth,
      title: `${pretty}${st ? ` ${st}*` : ''} – ${name}, Турция | Tours Club`,
      description,
      canonical: abs(hotelPath(h)),
      image: photos[0] ? photos[0].big : '',
      // без описание и снимки страницата е празна – не за Google
      robots: index && (sections.length || photos.length) ? 'index, follow' : 'noindex',
      body: { 'data-page': 'hotel', 'data-hotel': h.id, 'data-name': h.name, class: 'view-hotel' },
      area: h.area,
      hotel: snap,
      ld: [
        {
          '@context': 'https://schema.org', '@type': 'Hotel', name: h.name, url: abs(hotelPath(h)) || undefined, description,
          image: photos.slice(0, 6).map((p) => absImg(p.big)).filter(Boolean),
          address: { '@type': 'PostalAddress', addressLocality: name, addressCountry: 'TR' },
          ...(st ? { starRating: { '@type': 'Rating', ratingValue: st } } : {}),
          ...(g ? { geo: { '@type': 'GeoCoordinates', latitude: g.lat, longitude: g.lon } } : {}),
          ...(amen.length ? { amenityFeature: amen.map((a) => ({ '@type': 'LocationFeatureSpecification', name: a.label, value: true })) } : {}),
        },
        { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Хотели в Турция', item: abs('') || undefined },
          { '@type': 'ListItem', position: 2, name: `Хотели в ${name}`, item: abs(areaPath(h.area)) || undefined },
          { '@type': 'ListItem', position: 3, name: h.name, item: abs(hotelPath(h)) || undefined },
        ] },
      ],
    });
  }

  // ---------- контакти, общи условия, поверителност, бисквитки ----------
  function legalPage(slug) {
    const x = legal.page(slug);
    return page({
      depth: 1,
      title: `${x.title} | Tours Club`,
      description: x.description,
      canonical: abs(`${slug}/`),
      // „Контакти“ има собствено тъмно начало със заглавието (src/site/legal.js) – като първия екран на началната страница
      seo: `<section id="seo" class="seo-area legal-page">${x.hero ? '' : `<div class="sec-head"><h1>${esc(x.title)}</h1></div>`}<div class="legal legal-${slug}">${x.html}</div></section>`,
      body: { 'data-page': 'info' },
    });
  }

  function notFound(depth, msg) {
    const p = page({ depth, title: `${msg} | Tours Club`, description: msg, robots: 'noindex', status: 404,
      seo: `<section id="seo" class="seo-area"><div class="sec-head"><h1>${esc(msg)}</h1><p><a href="./">Към началната страница</a></p></div></section>`,
      body: { 'data-page': 'notfound' } });
    return p;
  }

  // ---------- sitemap.xml, robots.txt ----------
  function sitemap() {
    if (!base) return { status: 404, type: 'text/plain; charset=utf-8', body: 'Няма PUBLIC_URL' };
    const urls = [`<url><loc>${esc(abs(''))}</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`];
    if (legal) for (const slug of legal.slugs) urls.push(`<url><loc>${esc(abs(`${slug}/`))}</loc><changefreq>monthly</changefreq><priority>0.3</priority></url>`);
    for (const a of areaList()) {
      urls.push(`<url><loc>${esc(abs(areaPath(a.area)))}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`);
      for (const h of a.hotels) {
        const s = content ? content.summary(h.id) : null;
        if (!s || !(s.big || s.text)) continue; // празните страници не са за Google
        urls.push(`<url><loc>${esc(abs(hotelPath(h)))}</loc>${s.fetchedAt ? `<lastmod>${s.fetchedAt.slice(0, 10)}</lastmod>` : ''}<changefreq>weekly</changefreq><priority>0.6</priority></url>`);
      }
    }
    return { status: 200, type: 'application/xml; charset=utf-8', body: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n` };
  }

  function robots() {
    const body = index
      ? `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n${base ? `Sitemap: ${abs('sitemap.xml')}\n` : ''}`
      : 'User-agent: *\nDisallow: /\n';
    return { status: 200, type: 'text/plain; charset=utf-8', body };
  }

  /**
   * Страница за този адрес или null (тогава не е наша).
   * @returns {{ status, html?, body?, type?, location?, robots? }}
   */
  function handle(url) {
    const p = url.pathname;
    if (p === '/sitemap.xml') return sitemap();
    if (p === '/robots.txt') return robots();
    if (p === '/') {
      // ?hotel=H… – същото като страницата на хотела (споделени адреси от сайта)
      const q = url.searchParams.get('hotel');
      // слят дубликат – адресът с новия номер (site.js чете номера от адреса)
      if (q && /^H\d+$/.test(q) && resolve(q) !== q) {
        const qs = new URLSearchParams(url.search);
        qs.set('hotel', resolve(q));
        return { status: 301, location: `?${qs}` };
      }
      const h = q && /^H\d+$/.test(q) ? catalog.get(q) : null;
      if (h && searchable(h)) return cached(`/?hotel=${h.id}`, () => hotel(h, 0));
      return cached('/', home);
    }
    const lp = legal && p.match(/^\/([a-z-]{4,20})\/?$/);
    if (lp && legal.slugs.includes(lp[1])) {
      if (!p.endsWith('/')) return { status: 301, location: `${lp[1]}/${url.search}` };
      return cached(p, () => legalPage(lp[1]));
    }
    let m = p.match(/^\/kurort\/([a-z0-9-]{2,40})\/?$/);
    if (m) {
      if (!p.endsWith('/')) return { status: 301, location: `${m[1]}/${url.search}` };
      return cached(p, () => area(m[1]));
    }
    m = p.match(/^\/hotel\/([a-z0-9-]{0,90}?)-?(h\d+)\/?$/);
    if (m) {
      const h = catalog.get(resolve(m[2].toUpperCase())); // слят дубликат – към оставения хотел (301 по-долу)
      if (!h || !searchable(h)) return notFound(2, 'Няма такъв хотел');
      const slug = hotelSlug(h);
      // старо или сгрешено име в адреса – към правилния (името на хотела може да се смени)
      if (`${m[1]}-${m[2]}` !== slug || !p.endsWith('/')) return { status: 301, location: `${p.endsWith('/') ? '../' : ''}${slug}/${url.search}` };
      return cached(p, () => hotel(h, 2));
    }
    return null;
  }

  function cached(key, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < cacheMs) return hit.page;
    const pg = fn();
    if (cache.size > 2000) cache.clear();
    cache.set(key, { at: Date.now(), page: pg });
    return pg;
  }

  return { handle, clear: () => cache.clear(), hotelPath, areaPath };
}

module.exports = { createSeo, hotelSlug, hotelPath, areaPath, areaSlug, slugify, titleCase };
