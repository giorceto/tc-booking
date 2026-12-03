// Проверки на кода на страниците (без браузър)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { RULES } = require('../src/content/amenities');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('replaceChildren само през fill() – иначе null става текст „null“ в страницата', () => {
  for (const f of ['site/static/site.js', 'admin/static/app.js']) {
    const lines = read(f).split('\n').filter((l) => l.includes('replaceChildren(') && !l.includes('const fill =') && !l.trim().startsWith('//'));
    assert.deepStrictEqual(lines, [], f);
  }
});

test('имената на удобствата във филтъра са като на сървъра', () => {
  const js = read('site/static/site.js');
  const block = js.slice(js.indexOf('const AMEN_LABEL = {'), js.indexOf('};', js.indexOf('const AMEN_LABEL = {')));
  const fromSite = Object.fromEntries([...block.matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
  assert.deepStrictEqual(fromSite, Object.fromEntries(RULES.map((r) => [r.key, r.label])));
});

test('картата: без innerHTML и без външни библиотеки', () => {
  const js = read('site/static/map.js');
  assert.ok(!/innerHTML/.test(js));
  assert.ok(!/import\s|require\(/.test(js));
  const html = read('site/static/index.html');
  assert.ok(html.indexOf('map.js') < html.indexOf('site.js'), 'map.js се зарежда преди site.js');
  assert.ok(html.includes('<!--MAP-->'));
});

test('„Сподели офертата“: линкът пише същите параметри, които страницата чете', () => {
  const js = read('site/static/site.js');
  const fn = (name) => js.slice(js.indexOf(`function ${name}(`), js.indexOf('\n}\n', js.indexOf(`function ${name}(`)));
  const written = [...fn('shareUrl').matchAll(/qs\.set\('(\w+)'/g)].map((m) => m[1]);
  const read_ = new Set([...fn('loadUrl').matchAll(/q\.get\('(\w+)'\)/g)].map((m) => m[1]));
  assert.deepStrictEqual(written.filter((k) => !read_.has(k)), []);
  for (const k of ['room', 'board', 'price']) assert.ok(written.includes(k), k);
  // докато е същият престой, адресът пази споделената оферта (иначе презареждане я губи)
  assert.match(fn('saveUrl'), /qs\.set\('room'/);
});
