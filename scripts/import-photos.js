// Снимки на хотелите от папките им в Google Drive:  npm run import-photos
//   --only H12,H34   само тези хотели
//   --limit N        само първите N хотела (за проба)
//   --force          наново и за хотели, които вече имат снимки (и ако на сайта има 3+)
// Папките-корени са в .env: PHOTOS_DRIVE_ROOTS=<id>,<id> (част от адреса drive.google.com/drive/folders/<id>).
// Кой хотел в коя папка е – data/seed/photo-folders.json. Нужен е ImageMagick: apt-get install -y imagemagick.
// Пуска се всяка нощ от tc-booking-photos.timer (deploy/install.sh) – тегли само хотелите, които още нямат снимки.
const fs = require('fs');
const path = require('path');
const { ContentStore } = require('../src/content/store');
const { HotelPhotos, importHotel, magick } = require('../src/content/hotelphotos');
const { Drive } = require('../src/content/drive');
const { MediaStore } = require('../src/media');
const { ROOT, PHOTOS_DRIVE_ROOTS } = require('../src/config');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const ONLY = new Set(String(opt('--only', '')).split(',').map((x) => x.trim()).filter(Boolean));
const LIMIT = Number(opt('--limit', 0)) || 0;
const FORCE = args.includes('--force');
const SITE_ENOUGH = 3; // при толкова снимки на сайта не теглим
const AGAIN_OK_DAYS = 180; // успешните – наново след половин година (нови снимки в папката)
const AGAIN_EMPTY_DAYS = 7; // празна папка или грешка – пак след седмица

(async () => {
  const t0 = Date.now();
  if (!PHOTOS_DRIVE_ROOTS.length) {
    console.log('PHOTOS_DRIVE_ROOTS не е зададено в .env – няма откъде да се теглят снимки.');
    return;
  }
  if (!magick.ok()) throw new Error('няма ImageMagick (convert) – apt-get install -y imagemagick');
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'seed', 'photo-folders.json'), 'utf8'));
  const content = new ContentStore(path.join(ROOT, 'data', 'content.json'), null, null);
  const store = new HotelPhotos(path.join(ROOT, 'data', 'hotel-photos.json'));
  const media = new MediaStore(path.join(ROOT, 'data', 'media'));
  const drive = new Drive();
  const now = Date.now();
  let todo = Object.keys(map).filter((id) => {
    if (ONLY.size) return ONLY.has(id);
    if (FORCE) return true;
    const s = content.byHotel.get(id);
    if (s && s.photos.length >= SITE_ENOUGH) return false;
    const r = store.get(id);
    if (!r) return true;
    const days = (now - Date.parse(r.at)) / 86400000;
    return r.photos.length ? days > AGAIN_OK_DAYS : days > AGAIN_EMPTY_DAYS;
  });
  if (LIMIT) todo = todo.slice(0, LIMIT);
  console.log(`Хотели в списъка: ${Object.keys(map).length}, за теглене: ${todo.length}`);
  const cache = new Map(); // списъците на корените и курортите – веднъж
  let done = 0;
  let photos = 0;
  let failed = 0;
  for (const id of todo) {
    try {
      const rec = await importHotel({ drive, roots: PHOTOS_DRIVE_ROOTS, wanted: map[id], media, cache, log: (m) => console.log(`${id}${m}`) });
      store.set(id, rec);
      store.save(); // след всеки хотел – сървърът вижда новите снимки до минута
      done++;
      photos += rec.photos.length;
    } catch (e) {
      failed++;
      console.log(`${id}: грешка – ${e.message}`);
      store.set(id, { folders: [].concat(map[id]), at: new Date().toISOString(), total: 0, photos: [], error: e.message });
      store.save();
    }
  }
  console.log(`Готово за ${Math.round((Date.now() - t0) / 1000)} s: ${done} хотела, ${photos} снимки, ${failed} грешки.`);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
