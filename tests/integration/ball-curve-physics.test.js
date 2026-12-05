require("../fixtures/reference-physics");
const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const API = require("node-haxball")();
const curveConfig = require("../../config/rules/ball-curve.config");
const { getChargeBarLayers } = require("../../src/football/ball/charge-bar.system");
const minimumContactTicks = Math.round(curveConfig.contact.minSeconds * curveConfig.ticksPerSecond);
const maximumContactTicks = Math.round(curveConfig.contact.maxSeconds * curveConfig.ticksPerSecond);

function expectedChargeAt(ticks) {
  return Math.max(0, Math.min(1, (ticks - minimumContactTicks) / (maximumContactTicks - minimumContactTicks)));
}
const FootballRoomConfig = require("../../src/room/football-room.config");
const { loadStadiumFromFile } = require("../../src/room/maps/stadium-loader");

// Gerçek fizik ve üretimdeki callback/scheduler kullanılır. Oda internete açılmaz.
function createPhysicsFixture(mapType = "warmup", { scoreLimit } = {}) {
  const decisions = [];
  const updates = [];
  const collisions = [];
  const config = new FootballRoomConfig(API, {
    enablePlayerAccess: false,
    handlers: {
      playerBallKick(playerId) {
        decisions.push({
          playerId,
          spin: config.ballCurveSystem.getState().activeSpin,
          nativeVelocity: { ...config.room.getBall().speed },
        });
      },
      collisionDiscVsDisc(...args) { collisions.push(["disc", ...args]); },
      collisionDiscVsSegment(...args) { collisions.push(["segment", ...args]); },
      collisionDiscVsPlane(...args) { collisions.push(["plane", ...args]); },
    },
  });
  const callbacks = {};
  for (const name of [
    "GameTick", "PlayerBallKick", "GameStart", "GameStop", "TeamGoal",
    "PositionsReset", "StadiumChange", "PlayerLeave", "CollisionDiscVsDisc",
    "CollisionDiscVsSegment", "CollisionDiscVsPlane", "PlayerTeamChange",
    "GamePauseChange", "GameEnd",
  ]) callbacks[`on${name}`] = (...args) => config[`on${name}`](...args);

  const sandbox = API.Room.sandbox(callbacks, {
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
  });
  sandbox.setSimulationSpeed(0);
  const room = {
    getBall: () => sandbox.gameState?.physicsState.discs[0],
    getDisc: (id) => sandbox.gameState?.physicsState.discs[id],
    getPlayerDisc: (id) => sandbox.state.getPlayer(id)?.disc,
    getPlayer: (id) => sandbox.state.getPlayer(id),
    get stadium() { return sandbox.state.stadium; },
    get gameState() { return sandbox.gameState; },
    get players() { return sandbox.state.players; },
    sendAnnouncement() {},
    setDiscProperties(id, properties) {
      updates.push({ discId: id, ...properties });
      sandbox.setDiscProperties(id, 0, properties, 0);
    },
  };
  config.room = room;
  const stadium = loadStadiumFromFile(API.Utils, path.resolve(__dirname,
    `../fixtures/maps/${mapType}/ufeg-real-soccer${mapType === "warmup" ? "-warmup" : ""}.hbs`));
  sandbox.setCurrentStadium(stadium, 0);
  sandbox.playerJoin(7, "Curve test", "tr", null, "local", "test");
  sandbox.setPlayerTeam(7, 1, 0);
  if (scoreLimit !== undefined) sandbox.setScoreLimit(scoreLimit, 0);
  sandbox.startGame(0);

  async function step(count = 1) {
    for (let i = 0; i < count; i += 1) {
      sandbox.runSteps(1);
      // Utils.runAfterGameTick, node-haxball 2.3.1'de microtask kuyruğunu kullanır.
      await Promise.resolve();
      await Promise.resolve();
    }
  }

  async function shoot({
    angle = 0,
    turn = 70 * Math.PI / 180,
    contactTicks = 240,
    settleTicks = 0,
    directionalInput = 8,
  } = {}) {
    // Tam şarjlı dikey/çapraz atışlar da doğal damping ve
    // bütün eğri boyunca duvara çarpmadan ölçülebilsin. Gerçek harita değişmez.
    sandbox.setDiscProperties(0, 0, {
      x: -Math.cos(angle) * 650, y: -Math.sin(angle) * 650, xspeed: 0, yspeed: 0,
    }, 0);
    const initial = angle + Math.PI - turn;
    const setContact = (contactAngle) => {
      const ball = room.getBall();
      sandbox.setDiscProperties(7, 1, {
        x: ball.pos.x + Math.cos(contactAngle) * 25,
        y: ball.pos.y + Math.sin(contactAngle) * 25,
        xspeed: -Math.sin(contactAngle) * 0.5,
        yspeed: Math.cos(contactAngle) * 0.5,
      }, 0);
    };
    for (let tick = 0; tick < contactTicks; tick += 1) {
      const fraction = Math.max(0, (tick - (contactTicks - 10)) / 9);
      setContact(initial + turn * fraction);
      await step();
    }
    for (let tick = 0; tick < settleTicks; tick += 1) {
      setContact(angle + Math.PI);
      await step();
    }
    setContact(angle + Math.PI);
    sandbox.playerInput(16 | directionalInput, 7);
    await step();
    assert.equal(decisions.length, 1, "gerçek kick olayı tetiklenmeli");
    const velocity = { ...room.getBall().speed };
    sandbox.playerInput(0, 7);
    sandbox.setDiscProperties(7, 1, { x: -1300, y: -600, xspeed: 0, yspeed: 0 }, 0);
    return {
      spin: decisions[0].spin,
      nativeVelocity: decisions[0].nativeVelocity,
      velocity,
      origin: { ...room.getBall().pos },
    };
  }

  return { sandbox, room, config, updates, collisions, step, shoot,
    close() { config.finalize(); sandbox.destroy(); } };
}

async function holdBall(fixture, ticks, { x = -500, y = -250 } = {}) {
  for (let tick = 0; tick < ticks; tick += 1) {
    fixture.sandbox.setDiscProperties(0, 0, { x, y, xspeed: 0, yspeed: 0 }, 0);
    fixture.sandbox.setDiscProperties(7, 1, {
      x: x + 25, y, xspeed: 0, yspeed: 0,
    }, 0);
    await fixture.step();
  }
}

function barDiscIds(fixture) {
  return getChargeBarLayers(fixture.room.stadium).flatMap(({ startDiscId }) =>
    [startDiscId, startDiscId + 1, startDiscId + 2]);
}

function assertBarProgress(fixture, progress, playerId = 7) {
  const player = fixture.room.getPlayerDisc(playerId);
  const { width, offsetY } = curveConfig.chargeBar;
  const left = player.pos.x - width / 2;
  const expectedX = [left, left + width, left + Math.round(width * progress * 2) / 2];
  for (const layer of getChargeBarLayers(fixture.room.stadium)) {
    for (let index = 0; index < 3; index += 1) {
      const disc = fixture.room.getDisc(layer.startDiscId + index);
      assert.ok(Math.abs(disc.pos.x - expectedX[index]) < 0.051,
        `bar endpoint ${index} x=${disc.pos.x}, expected=${expectedX[index]}`);
      assert.ok(Math.abs(disc.pos.y - (player.pos.y - offsetY + layer.offsetY)) < 0.051);
      assert.ok(Math.abs(disc.speed.x - player.speed.x) < 0.0051);
      assert.ok(Math.abs(disc.speed.y - player.speed.y) < 0.0051);
      assert.ok(Math.abs(disc.gravity.x - player.gravity.x) < 0.0001);
      assert.ok(Math.abs(disc.gravity.y - player.gravity.y) < 0.0001);
    }
  }
}

function assertBarHidden(fixture) {
  const hub = { ...fixture.room.getDisc(curveConfig.chargeBar.startDiscId).pos };
  for (const id of barDiscIds(fixture)) {
    const disc = fixture.room.getDisc(id);
    assert.deepEqual({ ...disc.pos }, hub);
    assert.deepEqual({ ...disc.speed }, { x: 0, y: 0 });
  }
}

test("moving charge bar stays anchored in the real renderer's intermediate frames", async () => {
  const fixture = createPhysicsFixture();
  try {
    await holdBall(fixture, 150);
    fixture.sandbox.setDiscProperties(0, 0, { x: -1000, y: -600 }, 0);
    fixture.sandbox.setDiscProperties(7, 1, { xspeed: 2, yspeed: -1 }, 0);
    await fixture.step();
    assertBarProgress(fixture, expectedChargeAt(150));
    const { width, offsetY } = curveConfig.chargeBar;
    for (const milliseconds of [4, 8, 12, 16, 24, 32]) {
      const rendered = fixture.sandbox.extrapolate(milliseconds);
      const player = rendered.getPlayer(7).disc;
      for (const layer of getChargeBarLayers(fixture.room.stadium)) {
        for (const [index, xOffset] of [
          -width / 2, width / 2, Math.round(width * expectedChargeAt(150) * 2) / 2 - width / 2,
        ].entries()) {
          const bar = rendered.gameState.physicsState.discs[layer.startDiscId + index];
          assert.ok(Math.abs(bar.pos.x - player.pos.x - xOffset) < 0.001,
            `bar must keep horizontal offset at ${milliseconds}ms`);
          assert.ok(Math.abs(bar.pos.y - player.pos.y + offsetY - layer.offsetY) < 0.001,
            `bar must keep vertical offset at ${milliseconds}ms`);
        }
      }
    }
  } finally { fixture.close(); }
});

test('instant bar endpoints remain synchronized through opening and local collapse', async () => {
  const { createChargeBarSystem } = require('../../src/football/ball/charge-bar.system');
  const fixture = createPhysicsFixture();
  const mirror = API.Room.sandbox({}, { requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
  mirror.setSimulationSpeed(0);
  try {
    fixture.sandbox.setDiscProperties(7, 1, { xspeed: 2, yspeed: -1 }, 0);
    mirror.useSnapshot(fixture.sandbox.takeSnapshot());
    const originalSet = fixture.room.setDiscProperties;
    fixture.room.setDiscProperties = (id, properties) => {
      originalSet(id, properties);
      mirror.setDiscProperties(id, 0, properties, 0);
    };
    const bar = createChargeBarSystem({ getRoom: () => fixture.room,
      config: { ...curveConfig.chargeBar, transitionTicks: 6 } });
    const ballBefore = structuredClone(fixture.room.getBall().pos);
    for (let frame = 0; frame < 15; frame++) {
      if (frame <= 6) bar.update(7, 0.75);
      else bar.hide();
      fixture.sandbox.runSteps(1); mirror.runSteps(1);
      await Promise.resolve(); await Promise.resolve();
      for (const id of barDiscIds(fixture)) {
        assert.deepEqual({ ...fixture.room.getDisc(id).pos },
          { ...mirror.gameState.physicsState.discs[id].pos });
      }
      for (const ms of [4, 8, 12]) {
        const rendered = fixture.sandbox.extrapolate(ms);
        const [left, right, fill] = [34, 35, 36].map(id => rendered.gameState.physicsState.discs[id]);
        assert.ok(right.pos.x - left.pos.x >= -0.001);
        assert.ok(right.pos.x - left.pos.x <= curveConfig.chargeBar.width + 0.001);
        assert.ok(Math.abs(left.pos.y - right.pos.y) < 0.001);
        assert.ok(Math.abs(left.pos.y - fill.pos.y) < 0.001);
      }
    }
    assert.deepEqual({ ...fixture.room.getBall().pos }, ballBefore);
    assertBarHidden(fixture);
  } finally { fixture.close(); mirror.destroy(); }
});

test("thin bar stays synchronized in a second physics engine during motion and hide", async () => {
  const fixture = createPhysicsFixture();
  const mirror = API.Room.sandbox({}, {
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  });
  mirror.setSimulationSpeed(0);
  try {
    await holdBall(fixture, 150);
    fixture.sandbox.setDiscProperties(0, 0, { x: -1000, y: -600 }, 0);
    fixture.sandbox.setDiscProperties(7, 1, { xspeed: 2, yspeed: -1 }, 0);
    await fixture.step();
    mirror.useSnapshot(fixture.sandbox.takeSnapshot());
    const originalSet = fixture.room.setDiscProperties;
    fixture.room.setDiscProperties = (id, properties) => {
      originalSet(id, properties);
      mirror.setDiscProperties(id, 0, properties, 0);
    };
    const ids = barDiscIds(fixture);
    assert.equal(ids.length, 3);
    for (let tick = 0; tick < 20; tick += 1) {
      fixture.sandbox.runSteps(1);
      mirror.runSteps(1);
      await Promise.resolve();
      await Promise.resolve();
      for (const id of ids) {
        const host = fixture.room.getDisc(id);
        const client = mirror.gameState.physicsState.discs[id];
        for (const field of ["pos", "speed", "gravity"]) {
          assert.deepEqual({ ...host[field] }, { ...client[field] }, `tick=${tick}, disc=${id}, ${field}`);
        }
      }
    }
    assertBarHidden(fixture);
  } finally { fixture.close(); mirror.destroy(); }
});

test("before the bar opens, real kicks retain native speed and cannot spin in any direction", async () => {
  for (const contactTicks of [20, minimumContactTicks - 2]) {
    for (const angle of [0, Math.PI / 4, Math.PI / 2]) {
      const fixture = createPhysicsFixture();
      try {
        const shot = await fixture.shoot({ angle, contactTicks });
        assert.equal(shot.spin, null);
        const damping = fixture.room.getBall().damping;
        assert.ok(Math.abs(shot.velocity.x - shot.nativeVelocity.x * damping) < 1e-6);
        assert.ok(Math.abs(shot.velocity.y - shot.nativeVelocity.y * damping) < 1e-6);
        assert.equal(fixture.updates.filter((update) => update.discId === 0).length, 0,
          "normal kick must not get script acceleration or gravity");
        assertBarHidden(fixture);
      } finally { fixture.close(); }
    }
  }
});

test("bar açık olsa da yön tuşları bırakılarak yapılan gerçek vuruş doğal kalır", async () => {
  const fixture = createPhysicsFixture();
  try {
    const shot = await fixture.shoot({ directionalInput: 0 });
    assert.equal(shot.spin, null);
    assert.ok(Math.abs(shot.velocity.x - shot.nativeVelocity.x * fixture.room.getBall().damping) < 1e-6);
    assert.ok(Math.abs(shot.velocity.y - shot.nativeVelocity.y * fixture.room.getBall().damping) < 1e-6);
    assert.equal(fixture.updates.filter((update) =>
      update.discId === 0 && update.xspeed !== undefined).length, 0);
    assertBarHidden(fixture);
  } finally { fixture.close(); }
});

for (const mapType of ["warmup", "match"]) {
  test(`${mapType} charge bar opens at 0.75 seconds (tick 45) and fills at four seconds`, async () => {
    const fixture = createPhysicsFixture(mapType);
    try {
      assert.equal(minimumContactTicks, 45);
      await holdBall(fixture, minimumContactTicks - 1);
      assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, 44);
      assertBarHidden(fixture);
      await holdBall(fixture, 1);
      assertBarProgress(fixture, 0);
      const half = Math.floor((maximumContactTicks - minimumContactTicks) / 2);
      await holdBall(fixture, half);
      assertBarProgress(fixture, expectedChargeAt(minimumContactTicks + half));
      await holdBall(fixture, maximumContactTicks - minimumContactTicks - half);
      assertBarProgress(fixture, 1);
      await holdBall(fixture, 20, { x: -400, y: -200 });
      assertBarProgress(fixture, 1);
      assert.deepEqual({ ...fixture.room.getBall().speed }, { x: 0, y: 0 });
      const ids = barDiscIds(fixture);
      assert.ok(fixture.updates.every(({ discId }) => ids.includes(discId)),
        "holding charge may only update the bar, not player or ball physics");
    } finally { fixture.close(); }
  });

  test(`${mapType} bar stays visible during short gaps and hides after contact grace`, async () => {
    const fixture = createPhysicsFixture(mapType);
    try {
      await holdBall(fixture, 150);
      assertBarProgress(fixture, expectedChargeAt(150));
      fixture.sandbox.setDiscProperties(7, 1, {
        x: -800, y: -500, xspeed: 0, yspeed: 0,
      }, 0);
      await fixture.step();
      assertBarProgress(fixture, expectedChargeAt(150));
      assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, 150);
      await holdBall(fixture, 1);
      assertBarProgress(fixture, expectedChargeAt(151));
      fixture.sandbox.setDiscProperties(7, 1, {
        x: -800, y: -500, xspeed: 0, yspeed: 0,
      }, 0);
      await fixture.step(curveConfig.contact.graceTicks + 1);
      assertBarHidden(fixture);
      assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, 0);
      await holdBall(fixture, minimumContactTicks - 1);
      assertBarHidden(fixture);
      await holdBall(fixture, 1);
      assertBarProgress(fixture, 0);
    } finally { fixture.close(); }
  });

  test(`${mapType} real kick hides the bar without changing charged shot behavior`, async () => {
    const fixture = createPhysicsFixture(mapType);
    try {
      const shot = await fixture.shoot({ turn: 0 });
      assert.equal(shot.spin, null);
      assertBarHidden(fixture);
      assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, 0);
      const nativeSpeed = Math.hypot(shot.nativeVelocity.x, shot.nativeVelocity.y);
      assert.ok(Math.abs(Math.hypot(shot.velocity.x, shot.velocity.y) -
        Math.min(curveConfig.chargedKick.maxBallSpeed,
          nativeSpeed * curveConfig.chargedKick.maxSpeedMultiplier)) < 0.000001);
    } finally { fixture.close(); }
  });
}

for (const action of ["leave", "spectator", "positions-reset", "goal"]) {
  test(`charge bar hides and clears ownership after ${action}`, async () => {
    const fixture = createPhysicsFixture();
    try {
      await holdBall(fixture, 150);
      assertBarProgress(fixture, expectedChargeAt(150));
      if (action === "leave") fixture.sandbox.kickPlayer(7, "test", false, 0);
      else if (action === "spectator") fixture.sandbox.setPlayerTeam(7, 0, 0);
      else if (action === "positions-reset") fixture.config.onPositionsReset();
      else fixture.config.onTeamGoal(1);
      await Promise.resolve();
      await Promise.resolve();
      assertBarHidden(fixture);
      assert.equal(fixture.config.ballCurveSystem.getState().players.has(7), false);
    } finally { fixture.close(); }
  });
}

for (const phase of ["goal celebration", "match ending"]) {
  test(`real ${phase} does not rebuild charge or show the bar`, async () => {
    const fixture = createPhysicsFixture("warmup", {
      scoreLimit: phase === "match ending" ? 1 : 0,
    });
    try {
      await holdBall(fixture, 150);
      assertBarProgress(fixture, expectedChargeAt(150));
      fixture.sandbox.setDiscProperties(7, 1, {
        x: -1300, y: -600, xspeed: 0, yspeed: 0,
      }, 0);
      fixture.sandbox.setDiscProperties(0, 0, {
        x: 1395, y: 0, xspeed: 12, yspeed: 0,
      }, 0);
      await fixture.step(3);
      assert.equal(fixture.room.gameState.state, API.GamePlayState.AfterGoal,
        "the real ball crossing the goal line must trigger the goal phase");
      if (phase === "match ending") {
        await fixture.step(fixture.room.gameState.goalTickCounter);
        assert.equal(fixture.room.gameState.state, API.GamePlayState.Ending);
      }
      const expectedState = phase === "match ending"
        ? API.GamePlayState.Ending : API.GamePlayState.AfterGoal;
      for (let tick = 0; tick < 90; tick += 1) {
        await holdBall(fixture, 1);
        assert.equal(fixture.room.gameState.state, expectedState);
        assert.equal(fixture.config.ballCurveSystem.getState().players.get(7)?.contactTicks || 0, 0,
          `dead-ball tick ${tick} must not rebuild contact charge`);
        assertBarHidden(fixture);
      }
    } finally { fixture.close(); }
  });
}

test("pause freezes charge and bar; play resumes from the same progress", async () => {
  const fixture = createPhysicsFixture();
  try {
    await holdBall(fixture, 150);
    assertBarProgress(fixture, expectedChargeAt(150));
    fixture.config.onGamePauseChange(true, 0);
    const before = barDiscIds(fixture).map((id) => ({ ...fixture.room.getDisc(id).pos }));
    const updateCount = fixture.updates.length;
    // Some hosts still dispatch ticks while paused. Neither charge nor bar advances.
    await holdBall(fixture, 30);
    assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, 150);
    assert.equal(fixture.updates.length, updateCount);
    assert.deepEqual(barDiscIds(fixture).map((id) => ({ ...fixture.room.getDisc(id).pos })), before);
    fixture.config.onGamePauseChange(false, 0);
    await holdBall(fixture, 1);
    assertBarProgress(fixture, expectedChargeAt(151));
  } finally { fixture.close(); }
});

test("contested contact keeps the bar owner until that player's contact ends", async () => {
  const fixture = createPhysicsFixture();
  try {
    await holdBall(fixture, 150);
    fixture.sandbox.playerJoin(8, "Other player", "tr", null, "local", "other");
    fixture.sandbox.setPlayerTeam(8, 2, 0);
    for (let tick = 0; tick < 60; tick += 1) {
      fixture.sandbox.setDiscProperties(0, 0, {
        x: -500, y: -250, xspeed: 0, yspeed: 0,
      }, 0);
      // Player 8 is nearer, but player 7 still has valid contact and ownership.
      fixture.sandbox.setDiscProperties(7, 1, {
        x: -473, y: -250, xspeed: 0, yspeed: 0,
      }, 0);
      fixture.sandbox.setDiscProperties(8, 1, {
        x: -525, y: -250, xspeed: 0, yspeed: 0,
      }, 0);
      await fixture.step();
    }
    assertBarProgress(fixture, expectedChargeAt(210), 7);
    fixture.sandbox.setDiscProperties(7, 1, {
      x: -800, y: -500, xspeed: 0, yspeed: 0,
    }, 0);
    await fixture.step();
    assertBarProgress(fixture, expectedChargeAt(210), 7);
    assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, Math.min(210, maximumContactTicks),
      "short contact gaps freeze charge and keep the existing owner");
    await fixture.step(curveConfig.contact.graceTicks);
    assertBarProgress(fixture, expectedChargeAt(60 + 1 + curveConfig.contact.graceTicks), 8);
    assert.equal(fixture.config.ballCurveSystem.getState().players.get(7).contactTicks, 0);
  } finally { fixture.close(); }
});

test("gerçek fizikte dönüşten sonra düz beklemek eski falsoyu temizler", async () => {
  const fixture = createPhysicsFixture();
  try {
    const shot = await fixture.shoot({ settleTicks: 30 });
    assert.equal(shot.spin, null);
    const initial = { ...fixture.room.getBall().speed };
    await fixture.step(40);
    const final = fixture.room.getBall().speed;
    assert.ok(Math.abs(initial.x * final.y - initial.y * final.x) < 1e-6);
    assert.deepEqual({ ...fixture.room.getBall().gravity }, { x: 0, y: 0 });
  } finally { fixture.close(); }
});

test("falsoyu hesaplamayan ikinci fizik motoru aynı yayınlanan olaylarla senkron kalır", async () => {
  const fixture = createPhysicsFixture();
  const mirror = API.Room.sandbox({}, {
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
  });
  mirror.setSimulationSpeed(0);
  try {
    const shot = await fixture.shoot({ angle: Math.PI / 4 });
    mirror.useSnapshot(fixture.sandbox.takeSnapshot());
    const originalSetDiscProperties = fixture.room.setDiscProperties;
    fixture.room.setDiscProperties = (id, properties) => {
      originalSetDiscProperties(id, properties);
      mirror.setDiscProperties(id, 0, properties, 0);
    };
    for (let tick = 0; tick < shot.spin.totalTicks + 10; tick += 1) {
      fixture.sandbox.runSteps(1);
      mirror.runSteps(1);
      await Promise.resolve();
      await Promise.resolve();
      const hostBall = fixture.room.getBall();
      const mirrorBall = mirror.gameState.physicsState.discs[0];
      for (const field of ["pos", "speed", "gravity"]) {
        assert.deepEqual({ ...hostBall[field] }, { ...mirrorBall[field] },
          `tick=${tick}, ${field}: yerel fizik mutasyonu olmamalı`);
      }
    }
  } finally { fixture.close(); mirror.destroy(); }
});
