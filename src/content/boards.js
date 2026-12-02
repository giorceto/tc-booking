// Изхранванията на хотел без търсене – за филтъра на страницата на курорта (/kurort/…):
// от списъка хотели при оператора (само Summer Tour дава изхранванията) и от описанието (на сайта или нашето),
// ако в него изрично пише концепцията („Ultra All Inclusive“, „Полупансион“…).
const { boardGroup } = require('../catalog/normalize');

const ORDER = ['UAI', 'AI', 'FB', 'HB', 'BB', 'RO'];
const LABEL = { UAI: 'Ultra All Inclusive', AI: 'All Inclusive', FB: 'Full Board', HB: 'Half Board', BB: 'Закуска', RO: 'Само нощувка' };
const GROUP = { 'FB+': 'FB', 'HB+': 'HB' }; // за филтъра без „плюс“-ите
// без \b – в JavaScript то не работи с кирилица
const NOT_LETTER = '(?:^|[^A-Za-zА-Яа-я])';
const TEXT = [
  ['UAI', new RegExp(`${NOT_LETTER}(?:ULTRA|ULTIMATE|УЛТРА)\\s+(?:ALL|ВСИЧКО)`, 'i')],
  ['AI', new RegExp(`${NOT_LETTER}(?<!(?:ULTRA|ULTIMATE|УЛТРА|DELUXE|PREMIUM|EXCLUSIVE|HIGH CLASS)\\s+)(?:ALL\\s+INCLUSIVE|ВСИЧКО\\s+ВКЛЮЧЕНО)`, 'i')],
  ['FB', /FULL\s+BOARD|ПЪЛЕН\s+ПАНСИОН/i],
  ['HB', /HALF\s+BOARD|ПОЛУПАНСИОН/i],
  ['BB', /BED\s*(?:&|AND)\s*BREAKFAST|НОЩУВКА\s+(?:СЪС|С|И)\s+ЗАКУСКА/i],
  ['RO', /ROOM\s+ONLY|САМО\s+НОЩУВКА/i],
];

/**
 * @param hotelsOf (op) => списъкът хотели при оператора ({ code, boards: { код: име } })
 * @param trusted  (link) => проверена ли е връзката
 * @returns (hotel, text) => ['UAI', 'AI', …] по реда на ORDER
 */
function createBoards({ hotelsOf = () => [], trusted = () => true } = {}) {
  const lists = new Map(); // op -> Map(код -> [имена на изхранванията])
  let builtAt = 0;
  const boardsAt = (op, code) => {
    if (Date.now() - builtAt > 3600000) {
      lists.clear(); // списъците при операторите се обновяват – веднъж на час наново
      builtAt = Date.now();
    }
    if (!lists.has(op)) lists.set(op, new Map((hotelsOf(op) || []).map((x) => [String(x.code), Object.values(x.boards || {})])));
    return lists.get(op).get(String(code)) || [];
  };
  return (h, text = '') => {
    const out = new Set();
    for (const [op, l] of Object.entries((h && h.links) || {})) {
      if (!l || !trusted(l)) continue;
      for (const name of boardsAt(op, l.code)) {
        const g = boardGroup('', name);
        out.add(GROUP[g] || g);
      }
    }
    for (const [g, re] of TEXT) if (re.test(text || '')) out.add(g);
    return ORDER.filter((g) => out.has(g));
  };
}

module.exports = { createBoards, BOARDS_ORDER: ORDER, BOARDS_LABEL: LABEL };
