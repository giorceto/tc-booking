// Страниците от футъра – на нашия сайт, не на tours-club.com:
//   /kontakti/          офисите, телефоните, фирмените данни и банковата сметка (админ → Начална страница)
//   /obshti-usloviya/   общите условия (src/site/legal/obshti-usloviya.html – от tours-club.com)
//   /poveritelnost/     политиката за поверителност (src/site/legal/poveritelnost.html – от tours-club.com)
//   /biskvitki/         какво записва този сайт в браузъра (смята се от настройките на сайта)
// Текстовете на условията и политиката се сменят в тези файлове; контактите – от админа.
const fs = require('fs');
const path = require('path');

const { parseGeo } = require('../settings');

const DIR = path.join(__dirname, 'legal');
// иконките на „Контакти“ (24×24, цвят от текста)
const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  phone: svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>'),
  mail: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>'),
  chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5z"/>'),
  alert: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  pin: svg('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>'),
  clock: svg('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
};
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').replace(/^<!--[^]*?-->\n/, '');

// 02 931 30 72 -> tel:+35929313072 (същото като в site.js)
function telHref(x) {
  let n = String(x).replace(/[^\d+]/g, '');
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  else if (n.startsWith('0')) n = `+359${n.slice(1)}`;
  else if (!n.startsWith('+')) n = `+${n}`;
  return `tel:${n}`;
}
const hostOf = (u) => {
  try {
    return u ? new URL(u.replace(/\{[a-z]\}/g, 'a')).hostname : '';
  } catch {
    return '';
  }
};

const LEGAL_PAGES = {
  kontakti: { title: 'Контакти', description: 'Офиси на Турс Клуб Елада ООД в София, Пловдив, Варна, Враца и Бургас – адреси, телефони, имейли, работно време и банкова сметка.' },
  'obshti-usloviya': { title: 'Общи условия', description: 'Общи условия на Турс Клуб Елада ООД за туристически пакети.' },
  poveritelnost: { title: 'Политика за поверителност', description: 'Как Турс Клуб Елада ООД обработва и защитава личните данни на клиентите си.' },
  biskvitki: { title: 'Бисквитки', description: 'Какви бисквитки и данни в браузъра използва сайтът за хотели в Турция на Tours Club.' },
};

/**
 * @param settings  контакти и офиси (src/settings.js)
 * @param siteUrl   откъдето идват снимките (tours-club.com)
 * @param mapTiles  плочките на картата ('' – без карта)
 */
function createLegal({ settings, siteUrl = '', mapTiles = '' }) {
  const files = { 'obshti-usloviya': read('obshti-usloviya.html'), poveritelnost: read('poveritelnost.html') };

  function contacts() {
    const c = settings ? settings.contacts : {};
    const offices = settings ? settings.offices : [];
    const phones = (list) => String(list || '').split(',').map((x) => x.trim()).filter(Boolean).map((p) => `<a href="${telHref(p)}">${esc(p)}</a>`).join('<br>');
    const where = (o) => (o.city && !o.address.includes(o.city) ? `${o.address}, ${o.city}` : o.address);
    // маршрут в Google Maps: по координатите, ако ги има (адресите с „ъгъла с…“ Google не винаги ги намира), иначе по адреса
    const route = (o, g) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(g ? `${g.lat},${g.lon}` : where(o))}`;
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    const line = (icon, label, v) => (v ? `<li><span class="ct-ic" aria-hidden="true">${ICONS[icon]}</span><span><span class="ct-lbl">${label}</span>${v}</span></li>` : '');

    // бързите връзки най-горе: обаждане, имейл, Viber, спешни случаи
    const viberNo = String(c.viber || '').replace(/[^\d+]/g, '');
    const quick = [
      c.phone ? `<a class="ct-quick" href="${telHref(c.phone)}"><span class="ct-ic" aria-hidden="true">${ICONS.phone}</span><span><small>Обадете се</small><strong>${esc(c.phone)}</strong></span></a>` : '',
      c.email ? `<a class="ct-quick" href="mailto:${esc(c.email)}"><span class="ct-ic" aria-hidden="true">${ICONS.mail}</span><span><small>Пишете ни</small><strong>${esc(c.email)}</strong></span></a>` : '',
      viberNo ? `<a class="ct-quick" href="viber://chat?number=${encodeURIComponent(viberNo.startsWith('+') ? viberNo : telHref(viberNo).slice(4))}"><span class="ct-ic" aria-hidden="true">${ICONS.chat}</span><span><small>Viber</small><strong>${esc(c.viber)}</strong></span></a>` : '',
      c.whatsapp ? `<a class="ct-quick" href="https://wa.me/${esc(telHref(c.whatsapp).slice(5))}" target="_blank" rel="noopener"><span class="ct-ic" aria-hidden="true">${ICONS.chat}</span><span><small>WhatsApp</small><strong>${esc(c.whatsapp)}</strong></span></a>` : '',
      c.emergency ? `<a class="ct-quick ct-sos" href="${telHref(c.emergency)}"><span class="ct-ic" aria-hidden="true">${ICONS.alert}</span><span><small>Спешни случаи</small><strong>${esc(c.emergency)}</strong></span></a>` : '',
    ].filter(Boolean);
    const extra = [c.hours ? `Работно време: ${esc(c.hours)}` : '', !offices.length && c.address ? `Адрес: ${esc(c.address)}` : ''].filter(Boolean);

    const office = (o, i) => {
      const g = parseGeo(o.geo);
      const id = `of${i + 1}`;
      return `<article class="office" id="${id}"${g ? ` data-lat="${g.lat}" data-lon="${g.lon}"` : ''} data-city="${esc(o.city || o.name)}">
<header><span class="ct-city">${esc(o.city || '')}</span><h3>${esc(o.name)}</h3></header>
<ul class="ct-lines">${[
        line('pin', 'Адрес', o.address ? esc(o.address) : ''),
        line('phone', 'Телефон', phones(o.phones)),
        line('mail', 'Имейл', o.email ? `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : ''),
        line('clock', 'Работно време', esc(o.hours)),
      ].join('')}</ul>
${o.address || g ? `<footer>${g ? `<button type="button" class="ct-btn ct-show" data-office="${id}" hidden>На картата</button>` : ''}<a class="ct-btn" href="${esc(route(o, g))}" target="_blank" rel="noopener" aria-label="Маршрут до ${esc(o.name)} в Google Maps">Маршрут ↗</a></footer>` : ''}
</article>`;
    };
    const withGeo = offices.some((o) => parseGeo(o.geo));
    const company = [row('Фирма', esc(c.company)), row('ЕИК', esc(c.eik)), row('Седалище', esc(c.seat)), row('Лиценз за туроператор', esc(c.license))].join('');
    const bank = c.bank ? `<div class="ct-card"><h2>Банкова сметка</h2><p>${c.company ? `Получател: ${esc(c.company)}<br>` : ''}${esc(c.bank)}</p><p class="muted">При плащане по банков път посочете номера на договора в основанието за плащане.</p></div>` : '';
    return [
      `<header class="ct-hero"><p class="ct-eyebrow">Tours Club</p><h1>Контакти</h1><p class="ct-sub">За резервации и въпроси – обадете се, пишете ни или заповядайте в някой от офисите ни.</p>${quick.length ? `<div class="ct-quicks">${quick.join('')}</div>` : ''}${extra.length ? `<p class="ct-extra">${extra.join(' · ')}</p>` : ''}</header>`,
      offices.length ? `<section class="ct-offices"><h2>Офиси</h2><p class="muted">Заповядайте в най-близкия офис или се обадете предварително.</p>${withGeo ? '<div class="ct-map" id="office-map" aria-label="Карта на офисите" hidden></div>' : ''}<div class="offices">${offices.map(office).join('')}</div></section>` : '',
      company || bank ? `<section class="ct-pair">${company ? `<div class="ct-card"><h2>Фирмени данни</h2><dl class="legal-dl">${company}</dl></div>` : ''}${bank}</section>` : '',
    ].join('\n');
  }

  // Само това, което сайтът наистина прави (виж site.js, src/admin/routes.js): без бисквитки и без запис в браузъра на посетителя
  function cookies() {
    const img = hostOf(siteUrl);
    const tiles = hostOf(mapTiles);
    return [
      '<p class="legal-meta">Последна промяна: 30.11.2026</p>',
      '<h3>Бисквитки на този сайт</h3>',
      '<p>Сайтът за хотели в Турция на Турс Клуб Елада ООД <strong>не записва бисквитки</strong> в браузъра на посетителите и не използва localStorage или подобни хранилища. Няма рекламни, аналитични и проследяващи инструменти (Google Analytics, Facebook Pixel и др.). Затова не ви молим за съгласие.</p>',
      '<p>Изборът ви – курорт, дати, гости, промо код – се пази само в адреса на страницата, за да може да я споделите или отворите отново.</p>',
      '<h3>Съдържание от други сайтове</h3>',
      '<ul>',
      img ? `  <li>Снимките на хотелите се зареждат от <strong>${esc(img)}</strong> – нашия основен сайт.</li>` : '',
      tiles ? `  <li>Картата на хотелите се зарежда от <strong>${esc(tiles)}</strong> (OpenStreetMap).</li>` : '',
      '  <li>Картата на офисите в „Контакти“ също е от OpenStreetMap. Връзките „Маршрут“ отварят Google Maps в нов прозорец – там важат правилата на Google.</li>',
      '</ul>',
      '<p>При зареждане на снимка или карта браузърът ви изпраща на съответния сървър обичайните технически данни (IP адрес, вид на браузъра), както при всеки сайт.</p>',
      '<h3>Бисквитка за служители</h3>',
      '<p>Само при вход в служебната част на сайта (за служители на Турс Клуб) се записва бисквитка за сесията, за да останат влезли до 7 дни. Посетителите не я получават.</p>',
      '<h3>Промени</h3>',
      '<p>Ако добавим бисквитки (например за статистика), ще ги опишем тук и ще поискаме съгласието ви, преди да ги запишем. Въпроси: вижте <a href="poveritelnost/">Политика за поверителност</a> и <a href="kontakti/">Контакти</a>.</p>',
    ].filter(Boolean).join('\n');
  }

  const render = { kontakti: contacts, biskvitki: cookies, 'obshti-usloviya': () => files['obshti-usloviya'], poveritelnost: () => files.poveritelnost };
  return {
    slugs: Object.keys(LEGAL_PAGES),
    // { title, description, html } или null
    page(slug) {
      if (!LEGAL_PAGES[slug]) return null;
      return { ...LEGAL_PAGES[slug], html: render[slug](), hero: slug === 'kontakti' };
    },
  };
}

module.exports = { createLegal, LEGAL_PAGES, telHref };
