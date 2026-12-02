// Снимки в оригинално качество (от хотелите), качени от админа: data/media/<sha1>.<jpg|png|webp>.
// Сайтът ги дава на /media/<файл> (от нашия сървър – CSP img-src 'self'). Снимките на tours-club.com са до 1000 px
// и на широкия първи екран изглеждат размазани – оттук идва снимката на първия екран и на курортите.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 6 * 1024 * 1024; // 6 MB – оригинал 2400–3000 px в JPEG е 0,5–2 MB
const MIN_WIDTH = 1600; // по-малко – не си струва (на tours-club.com вече има 1000 px)
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4' };
const NAME_RE = /^[0-9a-f]{20}\.(jpg|png|webp|mp4)$/;
// видеата на курортите (фонът горе на /kurort/…, само на компютър): MP4, до 40 MB
const VIDEO_MAX = 40 * 1024 * 1024;
const isVideoMp4 = (b) => b.length > 12 && b.toString('ascii', 4, 8) === 'ftyp';

// Видът и размерът – от самите байтове (не от името на файла)
function probe(b) {
  if (b.length > 24 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { ext: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { ext: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { ext: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return { ext: 'webp', width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) };
    }
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    // JPEG: размерът е в първия SOF маркер
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: 'jpg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}

class MediaStore {
  constructor(dir) {
    this.dir = dir;
  }

  /** @returns {{ url, file, width, height, bytes }} */
  // minWidth – за снимките на хотелите от Drive (scripts/import-photos.js) е по-малко: те са за галерията, не за първия екран
  save(buf, { minWidth = MIN_WIDTH } = {}) {
    if (!buf || !buf.length) throw new Error('Няма файл');
    if (buf.length > MAX_BYTES) throw new Error(`Файлът е над ${MAX_BYTES / 1024 / 1024} MB – намалете го до 2400–3000 px широчина`);
    const info = probe(buf);
    if (!info) throw new Error('Само JPEG, PNG или WebP');
    if (info.width < minWidth) throw new Error(`Снимката е ${info.width} px широка – трябва поне ${minWidth} px (иначе е като сегашните от сайта)`);
    const file = `${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20)}.${info.ext}`;
    fs.mkdirSync(this.dir, { recursive: true });
    const f = path.join(this.dir, file);
    if (!fs.existsSync(f)) {
      fs.writeFileSync(`${f}.tmp`, buf);
      fs.renameSync(`${f}.tmp`, f);
    }
    return { url: `media/${file}`, file, width: info.width, height: info.height, bytes: buf.length };
  }

  /** видео MP4 (вида – от байтовете: „ftyp“) @returns {{ url, file, bytes }} */
  saveVideo(buf) {
    if (!buf || !buf.length) throw new Error('Няма файл');
    if (buf.length > VIDEO_MAX) throw new Error(`Видеото е над ${VIDEO_MAX / 1024 / 1024} MB – съкратете го или го намалете (1920 px, 15–30 секунди)`);
    if (!isVideoMp4(buf)) throw new Error('Само видео MP4');
    const file = `${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20)}.mp4`;
    fs.mkdirSync(this.dir, { recursive: true });
    const f = path.join(this.dir, file);
    if (!fs.existsSync(f)) {
      fs.writeFileSync(`${f}.tmp`, buf);
      fs.renameSync(`${f}.tmp`, f);
    }
    return { url: `media/${file}`, file, bytes: buf.length };
  }

  // { path, size, type } – за подаване на части (видеото се пуска с Range)
  stat(file) {
    if (!NAME_RE.test(file)) return null;
    const f = path.join(this.dir, file);
    if (!fs.existsSync(f)) return null;
    return { path: f, size: fs.statSync(f).size, type: TYPES[file.split('.').pop()] };
  }

  // { body, type } за /media/<файл> или null
  get(file) {
    if (!NAME_RE.test(file)) return null;
    const f = path.join(this.dir, file);
    if (!fs.existsSync(f)) return null;
    return { body: fs.readFileSync(f), type: TYPES[file.split('.').pop()] };
  }

  has(url) {
    const m = String(url || '').match(/^media\/([^/]+)$/);
    return Boolean(m && this.stat(m[1]));
  }
}

module.exports = { MediaStore, probe, MAX_BYTES, MIN_WIDTH, VIDEO_MAX, isMediaUrl: (u) => /^media\/[0-9a-f]{20}\.(jpg|png|webp)$/.test(String(u || '')), isVideoUrl: (u) => /^media\/[0-9a-f]{20}\.mp4$/.test(String(u || '')) };
