const test = require('node:test');
const assert = require('node:assert/strict');
const commands = require('../../src/commands/handlers/career.commands');
const { createCareerRepository } = require('../../src/services/career/repository');
const { emptyCareer } = require('../../src/football/match/player-career');
const { createDefaultCommandRegistry } = require('../../src/commands/registry');
const { notifyCareerChange, chatMarket } = require('../../src/services/career/presentation');
const c = () => emptyCareer();
test('all career aliases integrate with the existing command registry', () => {
  const registry = createDefaultCommandRegistry();
  for (const name of ['bonservis', 'value', 'market', 'topbonservis', 'yükselenler', 'rising', 'düşenler',
    'falling', 'rekor', 'record', 'karsilastir', 'compare', 'form', 'kart', 'card', 'kariyer', 'career']) assert.ok(registry.find(name), name);
});
for (const language of ['tr', 'en']) test(`${language}: private outputs, exact-name priority and ambiguous-name rejection`, async () => {
  const rows = { u1: { displayName: 'Deniz', career: c() }, u2: { displayName: 'Deniz Yılmaz', career: c() },
    u3: { displayName: 'Deniz Kaya', career: c() }, u4: { displayName: 'Efe Kaya', career: c() } };
  const repository = createCareerRepository({ read: async path => path === 'accountIndex' ? rows : path.startsWith('users/') ? rows.u1 : {} });
  assert.equal((await repository.findCareerPlayer('Deniz', 'u1')).player.uid, 'u1');
  assert.equal((await repository.findCareerPlayer('Deni', 'u1')).error, 'ambiguous');
  const calls = [], player = { id: 7 }, session = { uid: 'u1', login: true, language };
  const context = { room: { sendAnnouncement: (...args) => calls.push(args), getPlayer: () => player }, player,
    session, sessions: { get: () => session }, args: [], accountRepository: repository };
  for (const command of commands().filter(cmd => cmd.name !== 'karsilastir')) await command.execute(context);
  await commands().find(cmd => cmd.name === 'karsilastir').execute({ ...context, args: ['Deniz', 'Yılmaz', '|', 'Efe', 'Kaya'] });
  assert.ok(calls.length > 10); assert.ok(calls.every(call => call[1] === 7));
  assert.ok(calls.every(call => !/\{\w+\}/u.test(call[0])));
  assert.ok(calls.some(call => call[0].includes('€100K')));
  assert.ok(calls.every(call => !call[0].includes('u1')));
});
test('an asynchronous career response cannot reach a replacement login', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const session = { uid: 'old', login: true, language: 'tr' }, player = { id: 1 }, calls = [];
  let current = session;
  const promise = commands()[0].execute({ player, session, args: [], sessions: { get: () => current },
    room: { sendAnnouncement: (...a) => calls.push(a) }, accountRepository: {
      findCareerPlayer: () => pending, getCareerMarket: async () => ({ self: null }),
    } });
  current = { uid: 'replacement', login: true };
  finish({ player: { displayName: 'Synthetic', career: c() } }); await promise;
  assert.deepEqual(calls, []);
});
test('weekly movers use all receipts, minimum count, correct sign and a bounded cache', async () => {
  let now = 1700000000000, reads = 0;
  const data = { accountIndex: { u1: { displayName: 'Synthetic A', career: c() }, u2: { displayName: 'Synthetic B', career: c() } },
    careerResults: Object.fromEntries(Array.from({ length: 26 }, (_, i) => [i, { uid: 'u1', performance: { endedAt: now - i * 1000, change: 100 } }])) };
  data.careerResults.old = { uid: 'u1', performance: { endedAt: now - 8 * 86400000, change: 99999 } };
  data.careerResults.single = { uid: 'u2', performance: { endedAt: now, change: 99999 } };
  const r = createCareerRepository({ now: () => now, read: async path => { reads++; return data[path]; } });
  const first = await r.getCareerMarket('rising', 'u1');
  assert.equal(first.entries.length, 1); assert.equal(first.entries[0].value, 2600);
  await r.getCareerMarket('falling', 'u1'); assert.equal(reads, 2);
  now += 10001; await r.getCareerMarket('rising', 'u1'); assert.equal(reads, 4);
});
test('chat is session-only, missing form has no arrow and record notices are private', () => {
  assert.equal(chatMarket(null), '€100K');
  const calls = [];
  notifyCareerChange({ sendAnnouncement: (...a) => calls.push(a) }, { id: 9, language: 'en' },
    { before: 100000, after: 101000, change: 1000, rate: .01, newPeak: true });
  assert.equal(calls.length, 2); assert.ok(calls.every(call => call[1] === 9));
});
