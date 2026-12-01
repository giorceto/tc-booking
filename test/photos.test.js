// Снимки на хотелите от папките в Google Drive (src/content/drive.js, src/content/hotelphotos.js) – без мрежа и без ImageMagick
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseFolder, folderName } = require('../src/content/drive');
const { importHotel, resolveFolders, candidates, choose, measure, category, HotelPhotos } = require('../src/content/hotelphotos');
const { MediaStore } = require('../src/media');
const { ContentStore } = require('../src/content/store');

const entry = (id, name, folder) => `<div class="flip-entry" id="entry-${id}" tabindex="0"><div class="flip-entry-info"><a href="https://drive.google.com/${folder ? `drive/folders/${id}` : `file/d/${id}/view`}" target="_blank"><div class="flip-entry-title">${name}</div></a></div></div>`;

test('Drive: списъкът на папката от embeddedfolderview; кодът на туроператора се маха от името', () => {
  const html = `<html><body>${entry('F1', 'PICTURES', true)}${entry('X2', 'Havuz &amp; Plaj.jpg', false)}</body></html>`;
  assert.deepStrictEqual(parseFolder(html), [{ id: 'F1', kind: 'folder', name: 'PICTURES' }, { id: 'X2', kind: 'file', name: 'Havuz & Plaj.jpg' }]);
  assert.strictEqual(folderName('[ALAQUA]AQUA PLAZA HOTEL'), 'AQUA PLAZA HOTEL');
  assert.strictEqual(folderName('SL LA PERLA PHOTOS - 1'), 'SL LA PERLA PHOTOS - 1');
});

test('категории по папката: басейн, плаж, стаи; турските букви', () => {
  assert.strictEqual(category('PICTURES/Havuz/IMG_1.jpg'), 'pool');
  assert.strictEqual(category('PICTURES/Dış Resimler/a.jpg'), 'outside');
  assert.strictEqual(category('GALERI/DELUXE ROOM/2.jpg'), 'room');
  assert.strictEqual(category('Photos/sahil 3.jpg'), 'beach');
  assert.strictEqual(category('Photos/DSC_0001.jpg'), 'other');
});

// 16×16 RGB от един цвят (с малко „шум“ по номер, за различни отпечатъци)
const flat = (r, g, b, seed = 0) => {
  const buf = Buffer.alloc(768);
  for (let i = 0; i < 256; i++) {
    const k = ((i * 7 + seed * 13) % 11) * 6;
    buf[i * 3] = Math.min(255, r + (seed ? k : 0));
    buf[i * 3 + 1] = Math.min(255, g + (seed && i % 2 ? k : 0));
    buf[i * 3 + 2] = b;
  }
  return buf;
};

test('избор: първата снимка е басейн/море с много синьо; почти еднаквите кадри отпадат; до 16', () => {
  const pool = measure(flat(40, 150, 210, 1), 1600, 1000);
  const red = measure(flat(200, 60, 40, 2), 1600, 1000);
  assert.ok(pool.blue > 0.8 && red.blue === 0, 'синьото в кадъра');
  assert.strictEqual(measure(flat(40, 150, 210), 800, 1200).landscape, false);
  const list = [
    { id: 'room1', cat: 'room', ...red },
    { id: 'room1copy', cat: 'room', ...red }, // същият кадър
    { id: 'pool', cat: 'pool', ...pool },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, cat: 'other', ...measure(flat((i * 37) % 255, (i * 91) % 255, (i * 53) % 255, i + 3), 1600, 1000) })),
  ];
  const picked = choose(list, 16);
  assert.strictEqual(picked[0].id, 'pool');
  assert.ok(!(picked.some((x) => x.id === 'room1') && picked.some((x) => x.id === 'room1copy')), 'не и двете копия');
  assert.ok(picked.length <= 16);
  // кандидатите – от всяка категория, не само първите 48
  const all = [...Array.from({ length: 100 }, (_, i) => ({ id: `o${i}`, cat: 'other' })), { id: 'p', cat: 'pool' }, { id: 'b', cat: 'beach' }];
  const c = candidates(all, 20);
  assert.ok(c.length <= 20 && c.some((x) => x.id === 'p') && c.some((x) => x.id === 'b'));
  assert.ok(c.some((x) => x.id === 'o99' || Number(x.id.slice(1)) > 50), 'и от края на списъка');
});

// фалшив JPEG: само маркерът с размера (probe в src/media.js), уникален по id
const jpeg = (w, h, id) => {
  const b = Buffer.alloc(40);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]);
  b.writeUInt16BE(h, 7);
  b.writeUInt16BE(w, 9);
  return Buffer.concat([b, Buffer.from(String(id))]);
};

function fakeDrive() {
  const tree = {
    ROOT: [{ id: 'R1', kind: 'folder', name: 'ALANYA' }],
    R1: [{ id: 'H1', kind: 'folder', name: '[ALAQUA]AQUA PLAZA HOTEL' }, { id: 'H2', kind: 'folder', name: '[ALAOTH]OTHER HOTEL' }],
    H1: [{ id: 'D1', kind: 'folder', name: 'DOCUMENTS' }, { id: 'P1', kind: 'folder', name: 'PICTURES' }],
    D1: [{ id: 'doc', kind: 'file', name: 'FACT SHEET 2026.jpg' }], // в DOCUMENTS не се гледа
    P1: [{ id: 'HV', kind: 'folder', name: 'Havuz' }, { id: 'logo', kind: 'file', name: 'logo.png' }, ...Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, kind: 'file', name: `oda ${i}.jpg` })), { id: 'small', kind: 'file', name: 'small.jpg' }],
    HV: [{ id: 'pool', kind: 'file', name: 'havuz.jpg' }],
  };
  const seen = [];
  return {
    seen,
    list: async (id) => (seen.push(`list ${id}`), tree[id] || []),
    image: async (id, w) => (seen.push(`img ${id} ${w}`), id === 'small' ? jpeg(Math.min(w, 600), 400, id) : jpeg(Math.min(w, 1600), 1066, id)),
  };
}
// вместо ImageMagick: басейнът е син, стаите – различни; jpeg() връща същия файл с новата ширина
const tools = {
  analyze: (bufs) => bufs.map((b) => {
    const id = b.slice(40).toString();
    return { w: 64, h: 43, rgb: id === 'pool' ? flat(40, 150, 210, 1) : flat(180, 70 + Number(id.slice(1) || 0) * 30, 50, Number(id.slice(1) || 0) + 2) };
  }),
  jpeg: (buf, max) => jpeg(Math.min(max, buf.readUInt16BE(9)), 400, `${buf.slice(40)}-${max}`),
};

test('внос на снимките на хотел: папката по курорт и име, без DOCUMENTS и лога, първа – басейнът, малките отпадат', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
  const media = new MediaStore(path.join(dir, 'media'));
  const drive = fakeDrive();
  const f = await resolveFolders(drive, ['ROOT'], 'alanya/aqua plaza hotel');
  assert.deepStrictEqual(f.map((x) => x.id), ['H1']);
  const rec = await importHotel({ drive, roots: ['ROOT'], wanted: 'ALANYA/AQUA PLAZA HOTEL', media, tools });
  assert.strictEqual(rec.total, 8, 'басейн + 6 стаи + малката (без лого и DOCUMENTS)');
  assert.ok(!drive.seen.includes('list D1'), 'DOCUMENTS не се отваря');
  assert.strictEqual(rec.photos.length, 7, 'малката (600 px) отпада');
  assert.ok(/^media\/[0-9a-f]{20}\.jpg$/.test(rec.photos[0].big) && /^media\/[0-9a-f]{20}\.jpg$/.test(rec.photos[0].thumb));
  assert.ok(drive.seen.indexOf('img pool 1600') < drive.seen.indexOf('img r0 1600') || !drive.seen.includes('img r0 1600'), 'басейнът е пръв');
  assert.strictEqual(rec.photos[0].w, 1600);
  assert.deepStrictEqual(rec.folders, ['ALANYA/AQUA PLAZA HOTEL']);
  // файловете са на диска и се дават от /media/
  assert.ok(media.get(rec.photos[0].big.slice(6)));
  // няма такава папка – празно, без грешка
  const none = await importHotel({ drive, roots: ['ROOT'], wanted: 'KEMER/NOPE', media, tools });
  assert.deepStrictEqual(none.photos, []);
});

test('сайтът: снимките от папките – само ако на сайта има под 3; хотел без страница на сайта също има карта и снимки', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-c-'));
  const p = (n) => ({ big: `https://site/${n}.jpg`, thumb: `https://site/${n}-t.jpg` });
  fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify({
    site: { 1: { siteId: '1', name: 'A', photos: [p(1), p(2), p(3), p(4)], sections: [{ title: 'Плаж', text: 'пясъчен плаж' }] }, 2: { siteId: '2', name: 'B', photos: [p(5)], sections: [] } },
    links: { 1: { hotelId: 'H1', state: 'ok' }, 2: { hotelId: 'H2', state: 'auto' } },
  }));
  const ours = (n) => ({ photos: Array.from({ length: n }, (_, i) => ({ big: `media/${'a'.repeat(19)}${i}.jpg`, thumb: `media/${'b'.repeat(19)}${i}.jpg`, w: 1600, h: 1066 })) });
  const store = new HotelPhotos(path.join(dir, 'hotel-photos.json'));
  store.set('H1', ours(5));
  store.set('H2', ours(2));
  store.set('H3', ours(3));
  store.save();
  const own = path.join(dir, 'descriptions.json');
  fs.writeFileSync(own, JSON.stringify({ H3: { basis: 'concept', year: 2026, sections: [{ title: 'Басейни', text: 'Открит басейн с водни пързалки.' }] } }));
  const c = new ContentStore(path.join(dir, 'content.json'), own);
  assert.strictEqual(c.full('H1').photos[0].big, 'https://site/1.jpg', '4 на сайта – нашите не трябват');
  assert.strictEqual(c.full('H2').photos.length, 3, 'нашите 2 + 1 от сайта');
  assert.ok(c.full('H2').photos[0].big.startsWith('media/'));
  // H3 – няма страница на сайта: карта, кратко и пълно
  assert.strictEqual(c.card('H3').image, `media/${'b'.repeat(19)}0.jpg`);
  assert.strictEqual(c.card('H3').photos, 3);
  assert.ok(c.card('H3').amenityKeys.includes('slides'), 'удобствата – от нашето описание');
  assert.strictEqual(c.summary('H3').big, `media/${'a'.repeat(19)}0.jpg`);
  assert.ok(c.summary('H3').text.includes('пързалки'));
  assert.strictEqual(c.full('H3').basis, 'concept');
  assert.ok(c.hotelIds().includes('H3'));
  assert.strictEqual(c.card('H9'), null);
  // само снимки от папката – без страница на сайта и без наше описание (тук гърмеше началната страница)
  store.set('H4', ours(2));
  store.save();
  const c4 = new ContentStore(path.join(dir, 'content.json'), own);
  assert.strictEqual(c4.summary('H4').big, `media/${'a'.repeat(19)}0.jpg`);
  assert.deepStrictEqual(c4.summary('H4').amenityKeys, []);
  assert.strictEqual(c4.summary('H4').text, '');
  assert.strictEqual(c4.card('H4').photos, 2);
  assert.strictEqual(c4.full('H4').photos.length, 2);
  for (const id of c4.hotelIds()) assert.ok(c4.summary(id), `summary(${id})`);
  // без файла със снимки – както досега
  const plain = new ContentStore(path.join(dir, 'content.json'), null, null);
  assert.strictEqual(plain.card('H3'), null);
  assert.strictEqual(plain.full('H2').photos.length, 1);
});
