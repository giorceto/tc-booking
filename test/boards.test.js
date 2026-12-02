// Изхранванията на хотел без търсене – за филтъра на страницата на курорта (src/content/boards.js)
const test = require('node:test');
const assert = require('node:assert');
const { createBoards } = require('../src/content/boards');

test('изхранване: от списъка на Summer Tour (само проверени връзки) и от описанието', () => {
  const lists = { SUMMER: [{ code: 'X1', boards: { 1: 'ULTIMATE ALL INCLUSIVE', 2: 'HALF BOARD PLUS', 3: 'BED AND BREAKFAST' } }] };
  const of = createBoards({ hotelsOf: (op) => lists[op] || [], trusted: (l) => l.state !== 'check' });
  assert.deepStrictEqual(of({ links: { SUMMER: { code: 'X1', state: 'ok' } } }), ['UAI', 'HB', 'BB'], 'HB+ -> HB, по реда');
  assert.deepStrictEqual(of({ links: { SUMMER: { code: 'X1', state: 'check' } } }), [], 'непроверена връзка не се брои');
  assert.deepStrictEqual(of({ links: {} }, 'Изхранване\nUltra All Inclusive: закуска 07:00–10:00'), ['UAI'], '„All Inclusive“ в „Ultra All Inclusive“ не е отделно AI');
  assert.deepStrictEqual(of({ links: {} }, 'All Inclusive или нощувка със закуска.'), ['AI', 'BB']);
  assert.deepStrictEqual(of({ links: {} }, 'Полупансион; ВСИЧКО ВКЛЮЧЕНО'), ['AI', 'HB'], 'на кирилица (без \\b)');
  assert.deepStrictEqual(of({ links: {} }, 'Закуска, обяд и вечеря на открит бюфет.'), [], 'само думата „закуска“ не е концепция');
  assert.deepStrictEqual(of(null, ''), []);
});
