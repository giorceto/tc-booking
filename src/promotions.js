// Промоции на началната страница (Админ → Настройки → Промоции): хотел + заглавие + етикет,
// по желание промо код и краен срок. Не сменят цената сами – отстъпката е в промо кода или в цената на оператора.
const { normCode } = require('./promo');

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' });
const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

// дд.мм.гггг или ГГГГ-ММ-ДД -> ГГГГ-ММ-ДД; празно -> null
function parseDate(v) {
  const u = String(v || '').trim();
  if (!u) return null;
  const m = u.match(/^(\d{2})\.(\d{2})\.(\d{4})$/) || u.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('Валидна до: дд.мм.гггг');
  const iso = m[0].includes('.') ? `${m[3]}-${m[2]}-${m[1]}` : m[0];
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) throw new Error('Невалидна дата');
  return iso;
}

/**
 * Проверка на промоция от админа.
 * @param body { hotelId, title, badge, text, code, until, image }
 * @param ctx  { catalog, settings, siteUrl }
 */
function parsePromotion(body, { catalog, settings, siteUrl = '' }) {
  const b = body || {};
  const hotelId = String(b.hotelId || '').trim().toUpperCase();
  if (!catalog.get(hotelId)) throw new Error('Изберете хотел от каталога');
  const title = clean(b.title, 80);
  if (title.length < 3) throw new Error('Заглавие: поне 3 знака');
  const badge = clean(b.badge, 30);
  const text = clean(b.text, 300);
  const code = normCode(b.code);
  if (code && !settings.findPromo(code)) throw new Error(`Промо код ${code} не важи – добавете го първо в „Промо кодове“`);
  const until = parseDate(b.until);
  if (until && until < today()) throw new Error('Крайният срок е минал');
  const image = String(b.image || '').trim();
  if (image && !(siteUrl && image.startsWith(`${siteUrl}/`))) throw new Error(`Снимката трябва да е от ${siteUrl || 'нашия сайт'}`);
  return { hotelId, title, badge, text, code, until, image };
}

// Показва ли се днес: пусната, със срок, който не е минал, и с промо код, който (ако има) още важи
const promotionLive = (p, settings) => Boolean(p) && p.active !== false && (!p.until || p.until >= today()) && (!p.code || Boolean(settings.findPromo(p.code)));

module.exports = { parsePromotion, promotionLive, parseDate };
