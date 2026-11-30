// Страниците от футъра – на нашия сайт, не на tours-club.com:
//   /kontakti/          офисите, телефоните, фирмените данни и банковата сметка (админ → Начална страница)
//   /obshti-usloviya/   общите условия (src/site/legal/obshti-usloviya.html – от tours-club.com)
//   /poveritelnost/     политиката за поверителност (src/site/legal/poveritelnost.html – от tours-club.com)
//   /biskvitki/         какво записва този сайт в браузъра (смята се от настройките на сайта)
// Текстовете на условията и политиката се сменят в тези файлове; контактите – от админа.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'legal');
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
    const phones = (list) => String(list || '').split(',').map((x) => x.trim()).filter(Boolean).map((p) => `<a href="${telHref(p)}">${esc(p)}</a>`).join(', ');
    const map = (o) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.city && !o.address.includes(o.city) ? `${o.address}, ${o.city}` : o.address)}`;
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    const main = [
      row('Телефон', c.phone ? `<a href="${telHref(c.phone)}">${esc(c.phone)}</a>` : ''),
      row('Имейл', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''),
      row('Viber', esc(c.viber)),
      row('WhatsApp', esc(c.whatsapp)),
      row('Спешни случаи', c.emergency ? `<a href="${telHref(c.emergency)}">${esc(c.emergency)}</a>` : ''),
      row('Работно време', esc(c.hours)),
      !offices.length ? row('Адрес', esc(c.address)) : '',
    ].join('');
    const office = (o) => `<article class="office"><h3>${esc(o.name)}</h3><dl>${[
      row('Адрес', o.address ? `${esc(o.address)} · <a href="${esc(map(o))}" target="_blank" rel="noopener">карта</a>` : ''),
      row('Телефон', phones(o.phones)),
      row('Имейл', o.email ? `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : ''),
      row('Работно време', esc(o.hours)),
    ].join('')}</dl></article>`;
    const company = [row('Фирма', esc(c.company)), row('ЕИК', esc(c.eik)), row('Седалище', esc(c.seat)), row('Лиценз за туроператор', esc(c.license))].join('');
    return [
      main ? `<section><h2>За резервации и въпроси</h2><dl class="legal-dl">${main}</dl></section>` : '',
      offices.length ? `<section><h2>Офиси</h2><div class="offices">${offices.map(office).join('')}</div></section>` : '',
      company ? `<section><h2>Фирмени данни</h2><dl class="legal-dl">${company}</dl></section>` : '',
      c.bank ? `<section><h2>Банкова сметка</h2><p>${c.company ? `Получател: ${esc(c.company)}<br>` : ''}${esc(c.bank)}</p><p class="muted">При плащане по банков път посочете номера на договора в основанието за плащане.</p></section>` : '',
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
      '  <li>Връзките „карта“ в контактите отварят Google Maps в нов прозорец – там важат правилата на Google.</li>',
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
      return { ...LEGAL_PAGES[slug], html: render[slug]() };
    },
  };
}

module.exports = { createLegal, LEGAL_PAGES, telHref };
