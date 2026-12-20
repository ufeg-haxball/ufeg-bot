const test = require('node:test');
const assert = require('node:assert/strict');
const API = require('node-haxball')();
const { catalog, createTeamColorCatalog, createTeamColorSystem } = require('../../src/room/players/team-colors.system');
const maps = require('../../src/room/maps/stadium-loader');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');
const { mirrorRoom } = require('../fixtures/mirror-room');

function nativeColors(room, teamId) {
  const color = room.state.teamColors[teamId];
  return { angle: color.angleDeg, textColor: color.text, colors: [...color.inner] };
}
function assertPreset(room, teamId, id) {
  const preset = catalog.find(id);
  assert.deepEqual(nativeColors(room, teamId), {
    angle: preset.angle, textColor: preset.textColor, colors: [...preset.colors],
  });
}

test('all presets including solid colours are valid native team colours on every stadium and survive stop/start and pause', t => {
  let colors;
  const sandbox = API.Room.sandbox({ onTeamColorsChange: (...args) => colors?.handleTeamColorsChange(...args) },
    { requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
  sandbox.setSimulationSpeed(0);
  // Keep the room adapter identity stable, as it is for the hosted API.
  const room = { setTeamColors: (team, angle, ...values) => sandbox.setTeamColors(team, angle, values, 0) };
  colors = createTeamColorSystem({ getRoom: () => room });
  t.after(() => { colors.finalize(); sandbox.destroy(); });
  colors.initialize();
  assertPreset(sandbox, 1, 'red-default'); assertPreset(sandbox, 2, 'blue-default');
  for (const [name, stadium] of [
    ['warmup', maps.loadWarmupStadium(API.Utils)], ['formation', maps.loadFormationStadium(API.Utils)],
    ['little_match', maps.loadLittleMatchStadium(API.Utils)], ['match', maps.loadMatchStadium(API.Utils)],
    ['penalty_red', maps.loadPenaltyStadium(API.Utils, 'red')], ['penalty_blue', maps.loadPenaltyStadium(API.Utils, 'blue')],
  ]) {
    sandbox.stopGame(0); sandbox.setCurrentStadium(stadium, 0); sandbox.startGame(0);
    for (const preset of catalog.presets) {
      colors.apply(1, preset); colors.apply(2, preset); sandbox.runSteps(1);
      assertPreset(sandbox, 1, preset.id); assertPreset(sandbox, 2, preset.id);
      assert.equal(colors.get(1).id, preset.id, name);
    }
    sandbox.setGamePaused(true, 0); sandbox.runSteps(3);
    colors.apply(1, catalog.find('gs')); colors.apply(2, catalog.find('fb'));
    sandbox.setGamePaused(false, 0);
    sandbox.stopGame(0); sandbox.startGame(0); sandbox.runSteps(3);
    assertPreset(sandbox, 1, 'gs'); assertPreset(sandbox, 2, 'fb');
    for (const disc of sandbox.gameState.physicsState.discs) {
      assert.ok(Number.isFinite(disc.pos.x) && Number.isFinite(disc.pos.y), name);
    }
  }
});

test('editable arbitrary stripe angles retain their preset after native angle quantization', t => {
  let colors, writes = 0;
  const sandbox = API.Room.sandbox({ onTeamColorsChange: (...args) => colors?.handleTeamColorsChange(...args) },
    { requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
  sandbox.setSimulationSpeed(0); t.after(() => sandbox.destroy());
  const room = { setTeamColors: (team, angle, ...values) => { writes++; sandbox.setTeamColors(team, angle, values, 0); } };
  for (const angle of [-180, -17, -1, 1, 10, 17, 179]) {
    const config = structuredClone(require('../../config/team-colors.json'));
    config.presets.find(preset => preset.id === 'rm').angle = angle;
    const presets = createTeamColorCatalog(config);
    colors = createTeamColorSystem({ getRoom: () => room, presets });
    const before = writes;
    colors.apply(1, presets.find('rm'));
    assert.equal(colors.get(1).id, 'rm', `angle ${angle}`);
    assert.equal(colors.apply(1, presets.find('rm')), false);
    assert.equal(writes, before + 1);
    colors.finalize();
  }
});

test('real admin chat changes native kit colours privately, preserves avatars and kickoff roles, and mirrors to a client', async t => {
  const f = createFullFlowRoom({ hostOperations: true }); t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff();
  f.room.setPlayerAdmin(1, true); f.config.playerSessions.get(1).language = 'en';
  const mirror = mirrorRoom(f, { frameOrdered: true }); t.after(() => mirror.close());
  const avatars = f.room.players.map(p => [p.id, p.avatar]);
  const assignments = structuredClone(f.flow.state.lineup.assignments);
  f.messages.length = 0;
  f.chat(1, '!kit red Boca Juniors'); f.chat(1, '!forma mavi fb');
  await f.steps(5); mirror.check();
  for (const native of [f.sandbox, mirror.native]) {
    assertPreset(native, 1, 'boca'); assertPreset(native, 2, 'fb');
  }
  assert.deepEqual(f.room.players.map(p => [p.id, p.avatar]), avatars);
  assert.deepEqual(f.flow.state.lineup.assignments, assignments);
  assert.ok(f.messages.filter(m => m.text.startsWith('👕')).every(m => m.id === 1));
  assert.ok(f.messages.some(m => m.text.includes("Red team's kit: Boca Juniors")));
  f.room.setGamePaused(true); f.chat(1, '!kit blue original');
  assertPreset(f.sandbox, 2, 'blue-default');
  f.chat(1, '!forma sifirla'); await f.steps(2); mirror.check();
  assertPreset(f.sandbox, 1, 'red-default');
  assert.deepEqual(f.errors, []);
});

test('room operations reject non-admin colour packets and native manual admin changes update kit status', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(2);
  assert.equal(f.config.onOperationReceived(API.OperationType.SetTeamColors, { byId: 2, teamId: 1 }), false);
  f.chat(2, '!forma kirmizi gs'); assertPreset(f.sandbox, 1, 'red-default');
  f.room.setPlayerAdmin(1, true);
  assert.notEqual(f.config.onOperationReceived(API.OperationType.SetTeamColors, { byId: 1, teamId: 1 }), false);
  f.sandbox.setTeamColors(1, 90, [0xffffff, 0x123456], 1);
  assert.equal(f.config.teamColorSystem.get(1).id, 'custom');
  f.chat(1, '!forma durum'); assert.ok(f.messages.at(-1).text.includes('Özel renkler'));
  f.chat(1, '!forma kirmizi gs'); assertPreset(f.sandbox, 1, 'gs');
  await f.config.restartRoom(); await f.settle();
  assertPreset(f.sandbox, 1, 'gs');
  assert.deepEqual(f.errors, []);
});

test('native avatar text follows bright/dark kit changes and replays identically on a client', async t => {
  const f = createFullFlowRoom({ hostOperations: true }); t.after(() => f.close());
  await f.boot(8); await f.kickOff();
  f.room.setPlayerAdmin(1, true);
  const peer = mirrorRoom(f, { frameOrdered: true }); t.after(() => peer.close());
  const avatars = f.room.players.map(player => [player.id, player.avatar]);
  let writes = 0;
  const write = f.room.setTeamColors;
  f.room.setTeamColors = (...args) => { writes++; return write(...args); };
  for (const [team, inner, text] of [[1, [0xffff00], 0], [2, [0x000080], 0xffffff],
    [1, [0xfdb912, 0xa90432], 0], [2, [0x123456, 0x0000ff], 0xffffff]]) {
    // Feed the opposite text colour to exercise an actual native correction.
    f.room.setTeamColors(team, 90, text === 0 ? 0xffffff : 0, ...inner);
    await f.settle(); await f.steps(1); peer.check();
    for (const native of [f.sandbox, peer.native])
      assert.deepEqual(nativeColors(native, team), { angle: 90, textColor: text, colors: inner });
  }
  assert.equal(writes, 8, 'one original event and one correction per colour change');
  await f.steps(120); peer.check();
  assert.equal(writes, 8, 'no repeated tick-based colour updates');
  assert.deepEqual(f.room.players.map(player => [player.id, player.avatar]), avatars);
  assert.deepEqual(f.errors, []);
});
