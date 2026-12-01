// Публична папка в Google Drive („всеки с връзката“): списък на папките и файловете и теглене на снимки.
// Без ключ и без библиотеки: списъкът е от embeddedfolderview (обикновен HTML), снимките – от thumbnail
// (Google ги смалява до исканата ширина) или целият файл от drive.usercontent.google.com.
// Адресите на папките са само в .env (PHOTOS_DRIVE_ROOTS) – не се пазят в git и не излизат на сайта.

const UA = 'tc-booking-photos/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const unescape = (s) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

// HTML на embeddedfolderview -> [{ id, kind: 'folder'|'file', name }]
function parseFolder(html) {
  const out = [];
  const re = /<div class="flip-entry" id="entry-([^"]+)"[\s\S]*?<a href="([^"]+)"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/g;
  for (let m; (m = re.exec(html)); ) out.push({ id: m[1], kind: m[2].includes('/folders/') ? 'folder' : 'file', name: unescape(m[3]).trim() });
  return out;
}

// [ALAQUA]AQUA PLAZA HOTEL -> AQUA PLAZA HOTEL (кодът в скобите е на туроператора – не го пазим)
const folderName = (name) => String(name).replace(/^\s*\[[^\]]*\]\s*/, '').trim();

class Drive {
  /** @param fetchImpl  за тестовете; по подразбиране глобалният fetch */
  constructor({ fetchImpl = (...a) => fetch(...a), delayMs = 150, tries = 3 } = {}) {
    this.fetch = fetchImpl;
    this.delayMs = delayMs;
    this.tries = tries;
  }

  async get(url, as = 'text') {
    for (let i = 1; ; i++) {
      try {
        const r = await this.fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = as === 'text' ? await r.text() : Buffer.from(await r.arrayBuffer());
        if (this.delayMs) await sleep(this.delayMs);
        return { body, type: r.headers.get('content-type') || '' };
      } catch (e) {
        if (i >= this.tries) throw e;
        await sleep(1500 * i);
      }
    }
  }

  async list(id) {
    const r = await this.get(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`);
    return r ? parseFolder(r.body) : [];
  }

  // Снимката, смалена от Google до width px (по-малките се връщат такива, каквито са); null – ако не е снимка
  async image(id, width) {
    const r = await this.get(`https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`, 'buffer');
    if (r && /^image\//.test(r.type) && r.body.length > 200) return r.body;
    // за някои файлове няма смалена версия – целият файл (до 30 MB)
    const f = await this.get(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`, 'buffer');
    return f && /^image\//.test(f.type) && f.body.length <= 30 * 1024 * 1024 ? f.body : null;
  }
}

module.exports = { Drive, parseFolder, folderName };
