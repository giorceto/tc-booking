// Зарежда .env и описва доставчиците (турските incoming оператори).
// Всеки оператор е група ключове с общ префикс, напр. ANEA_TYPE, ANEA_URL, ANEA_USER...
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const env = loadEnv(path.join(ROOT, '.env'));

function operators() {
  const ops = [];
  for (const key of Object.keys(env)) {
    const m = key.match(/^([A-Z0-9]+)_TYPE$/);
    if (!m) continue;
    const id = m[1];
    const g = (k, d = '') => env[`${id}_${k}`] ?? d;
    const op = {
      id,
      name: g('NAME', id),
      type: g('TYPE').toLowerCase(),
      url: g('URL').replace(/\/+$/, ''),
      db: g('DB'),
      user: g('USER'),
      pass: g('PASS'),
      ratePerMin: Number(g('RATE_PER_MIN', '0')) || 0,
      timeoutMs: Number(g('TIMEOUT_MS', '20000')) || 20000,
      remote: g('REMOTE', id.slice(0, 3)), // код на оператора в XML експорта (Remote="...")
    };
    op.missing = ['url', 'user', 'pass'].filter((k) => !op[k]);
    if (op.type === 'sejour' && !op.db) op.missing.push('db');
    op.enabled = op.missing.length === 0;
    ops.push(op);
  }
  return ops;
}

module.exports = {
  ROOT,
  PORT: Number(env.PORT || 3100), // 3000 е на TC Prices
  // На сървъра приложението е зад Caddy, затова слуша само локално
  HOST: env.HOST || '127.0.0.1',
  // От кой адрес (сайта) може да се вика API-то от браузъра, напр. https://www.example.com; празно = само от същия адрес
  CORS_ORIGIN: env.CORS_ORIGIN || '',
  // Нашият сайт – оттам са снимките и описанията (scripts/import-site.js) и само от него страницата зарежда снимки
  SITE_URL: (env.SITE_URL || 'https://www.tours-club.com').replace(/\/+$/, ''),
  // Къде води логото на търсачката (празно – началото на търсачката, напр. busrent.eu/book/)
  LOGO_URL: env.LOGO_URL || '',
  // Картата на хотелите: адрес на плочките ({z}/{x}/{y}) и надпис за авторските права; MAP_TILES=off – без карта
  MAP_TILES: env.MAP_TILES === 'off' ? '' : env.MAP_TILES || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  MAP_ATTRIBUTION: env.MAP_ATTRIBUTION || '© OpenStreetMap',
  // Пълният адрес на сайта (за Google: canonical, sitemap.xml), напр. https://hoteli-turcia.com; празно – без тях
  PUBLIC_URL: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
  // 1 – Google може да индексира сайта (само на окончателния домейн!); иначе noindex навсякъде
  SEO_INDEX: env.SEO_INDEX === '1',
  // Голямата снимка най-горе на страницата за търсене (празно – снимката от началото на сайта)
  HERO_IMAGE: env.HERO_IMAGE || undefined,
  // папките в Google Drive със снимки на хотелите (npm run import-photos) – id или целият адрес …/folders/<id>, със запетаи
  PHOTOS_DRIVE_ROOTS: String(env.PHOTOS_DRIVE_ROOTS || '').split(',').map((x) => (x.match(/folders\/([\w-]+)/) || [null, x.trim()])[1]).filter(Boolean),
  // Кога всяка нощ се обновява каталогът от операторите (местно време, hh:mm)
  CATALOG_TIME: env.CATALOG_TIME || '03:40',
  // Кога всяка нощ се търсят „Горещите цени“ за началната страница (след каталога)
  HOT_TIME: env.HOT_TIME || '05:10',
  // Колко минути пазим резултат от търсене при доставчик
  CACHE_MIN: Number(env.CACHE_MIN || 15),
  operators: operators(),
};
