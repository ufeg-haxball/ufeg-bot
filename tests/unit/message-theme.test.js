const test = require('node:test');
const assert = require('node:assert/strict');
const { format, theme, sendThemed } = require('../../src/i18n/message-theme');

test('theme retains exact chat spacing, Unicode and silent rank styling', () => {
  assert.equal(theme.highestRank, 'Ulaşılamaz');
  assert.deepEqual(format('chat', { level: 46, label: theme.highestRank, name: 'Ada ★', message: 'pas ⚽' }), {
    text: '[SV. 46] Ulaşılamaz ▪ Ada ★: pas ⚽', color: 0x87e6ac, style: 'normal', sound: 0,
  });
  assert.equal(format('chat', { level: 35, label: 'Seçkin', name: 'Ada', message: 'pas' }).text,
    '[SV. 35] Seçkin ▪ Ada: pas');
  assert.equal(format('chat', { level: 1, label: 'Altyapı', name: 'Ada', message: 'pas' }), null);
  assert.equal(format('chat', { level: 1, label: 'Bronz', name: '', message: 'pas' }), null);
});

test('theme sends one targeted announcement with the correct team icon and sound', () => {
  const calls = [];
  const room = { sendAnnouncement: (...args) => calls.push(args) };
  assert.equal(sendThemed(room, 7, 'tr', 'throwIn', { team: 'red' }), true);
  assert.equal(sendThemed(room, 8, 'en', 'throwIn', { team: 'blue' }, '🔵 THROW-IN'), true);
  assert.equal(sendThemed(room, 7, 'tr', 'leadEnd', { team: 'red', lead: 2 }), false);
  assert.deepEqual(calls, [
    ['🔴 Taç atışı.', 7, 0xfefefe, 'normal', 1],
    ['🔵 THROW-IN', 8, 0xfefefe, 'normal', 1],
  ]);
});
