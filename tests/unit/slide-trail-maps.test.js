require("../fixtures/reference-physics");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const API = require("node-haxball")();
const trailConfig = require("../../config/rules/slide.config").trail;
const barConfig = require("../../config/rules/ball-curve.config").chargeBar;
const { normalizeStadiumText } = require("../../src/room/maps/stadium-loader");
const {
  configureChargeBarStadium,
  getChargeBarLayers,
} = require("../../src/football/ball/charge-bar.system");
const {
  configureSlideTrailStadium,
  getSlideTrailSlots,
} = require("../../src/football/players/slide-trail.system");

function originalStadium(mapType = "warmup") {
  const filename = path.resolve(__dirname,
    `../fixtures/maps/${mapType}/ufeg-real-soccer${mapType === "warmup" ? "-warmup" : ""}.hbs`);
  return API.Utils.parseStadium(normalizeStadiumText(fs.readFileSync(filename, "utf8")));
}

function properties(value) {
  return JSON.parse(JSON.stringify(value));
}

function binaryRoundTripWithFullRoom(stadium) {
  const sandbox = API.Room.sandbox({}, {
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  });
  sandbox.setSimulationSpeed(0);
  try {
    sandbox.setCurrentStadium(stadium, 0);
    for (let id = 1; id <= 21; id += 1) {
      sandbox.playerJoin(id, `Trail protocol ${id}`, "tr", null, "local", "test");
      sandbox.setPlayerTeam(id, id % 2 + 1, 0);
    }
    sandbox.startGame(0);
    const slots = getSlideTrailSlots(stadium);
    for (const [index, id] of slots[0].discIds.entries()) {
      sandbox.setDiscProperties(id, 0, {
        x: 100 + index * 30, y: 50 + index * 10, xspeed: 0, yspeed: 0,
      }, 0);
    }

    // Object snapshots alone bypass the native 8-bit physics-disc count.
    // Exercise the actual binary codec used by ordinary HaxBall clients.
    const replay = new API.Replay.ReplayData();
    Object.assign(replay, {
      roomData: sandbox.takeSnapshot(), events: [], goalMarkers: [],
      totalFrames: 1, version: 3,
    });
    const decoded = API.Replay.readAll(API.Replay.writeAll(replay)).roomData;
    assert.equal(decoded.players.length, 21);
    assert.equal(decoded.stadium.discs.length, stadium.discs.length);
    assert.equal(decoded.stadium.joints.length, stadium.joints.length);
    assert.equal(decoded.gameState.physicsState.discs.length, stadium.discs.length + 21);
    assert.equal(getSlideTrailSlots(decoded.stadium).length, slots.length);
    for (const id of slots.flatMap((slot) => slot.discIds)) {
      assert.deepEqual(
        { ...decoded.gameState.physicsState.discs[id].pos },
        { ...sandbox.gameState.physicsState.discs[id].pos },
      );
    }
    for (let id = 1; id <= 21; id += 1) {
      assert.deepEqual(
        { ...decoded.getPlayer(id).disc.pos },
        { ...sandbox.state.getPlayer(id).disc.pos },
      );
    }
  } finally {
    sandbox.destroy();
  }
}

for (const mapType of ["warmup", "match"]) {
  test(`${mapType} slide trails append decorative slots without changing any original physics`, () => {
    const stadium = originalStadium(mapType);
    const originalDiscs = stadium.discs.slice();
    const originalJoints = stadium.joints.slice();
    const originalDiscData = properties(stadium.discs);
    const originalJointData = properties(stadium.joints);
    const otherFields = Object.entries(stadium).filter(([, value]) =>
      value !== stadium.discs && value !== stadium.joints)
      .map(([key, value]) => [key, properties(value)]);

    assert.equal(configureSlideTrailStadium(stadium), stadium);

    assert.equal(stadium.discs.length, originalDiscs.length + trailConfig.slotCount * 4);
    assert.equal(stadium.joints.length, originalJoints.length + trailConfig.slotCount * 2);
    assert.deepEqual(properties(stadium.discs.slice(0, originalDiscs.length)), originalDiscData);
    assert.deepEqual(properties(stadium.joints.slice(0, originalJoints.length)), originalJointData);
    originalDiscs.forEach((disc, index) => assert.equal(stadium.discs[index], disc));
    originalJoints.forEach((joint, index) => assert.equal(stadium.joints[index], joint));
    for (const [key, value] of otherFields) {
      assert.deepEqual(properties(stadium[key]), value, `unchanged stadium ${key}`);
    }

    const slots = getSlideTrailSlots(stadium);
    assert.equal(slots.length, trailConfig.slotCount);
    const ids = slots.flatMap((slot) => slot.discIds);
    assert.equal(new Set(ids).size, trailConfig.slotCount * 4);
    assert.deepEqual(ids, Array.from({ length: trailConfig.slotCount * 4 },
      (_, index) => originalDiscs.length + index));
    for (const [index, slot] of slots.entries()) {
      const start = originalDiscs.length + index * 4;
      assert.deepEqual(slot.discIds, [start, start + 1, start + 2, start + 3]);
      const joints = stadium.joints.filter((joint) => slot.discIds.includes(joint.d0));
      assert.equal(joints.length, 2);
      assert.deepEqual(joints.map(({ d0, d1 }) => [d0, d1]),
        [[start, start + 1], [start + 2, start + 3]]);
      joints.forEach((joint) => {
        assert.equal(joint.strength, 0);
        assert.equal(joint.color, trailConfig.color);
      });
    }
    for (const id of ids) {
      const disc = stadium.discs[id];
      assert.deepEqual({ ...disc.pos }, trailConfig.hiddenPosition);
      assert.deepEqual({ ...disc.speed }, { x: 0, y: 0 });
      assert.deepEqual({ ...disc.gravity }, { x: 0, y: 0 });
      assert.equal(disc.radius, 0);
      assert.equal(disc.invMass, 0);
      assert.equal(disc.cMask, 0);
      assert.equal(disc.cGroup, 0);
      assert.equal(disc.bCoef, 0);
      assert.equal(disc.color, -1);
      assert.equal(disc.damping, 1);
      assert.equal(Object.getPrototypeOf(disc), Object.getPrototypeOf(originalDiscs[34]));
      assert.equal(Object.getPrototypeOf(disc.pos), Object.getPrototypeOf(originalDiscs[34].pos));
      assert.notEqual(disc.pos, originalDiscs[34].pos);
      assert.notEqual(disc.speed, originalDiscs[34].speed);
      assert.notEqual(disc.gravity, originalDiscs[34].gravity);
    }
    assert.equal(new Set(ids.map((id) => stadium.discs[id].pos)).size, ids.length);
  });

  test(`${mapType} trail preparation is idempotent and survives thick-bar preparation`, () => {
    const stadium = originalStadium(mapType);
    configureSlideTrailStadium(stadium);
    const originalSlots = getSlideTrailSlots(stadium);
    const prepared = properties(stadium);
    configureSlideTrailStadium(stadium);
    assert.deepEqual(properties(stadium), prepared);

    const thickBar = { ...barConfig, layerCount: 3 };
    configureChargeBarStadium(stadium, thickBar);
    assert.equal(getChargeBarLayers(stadium, thickBar).length, 1);
    assert.deepEqual(getSlideTrailSlots(stadium), originalSlots);
    const afterBar = properties(stadium);
    configureSlideTrailStadium(stadium);
    assert.deepEqual(properties(stadium), afterBar);
    assert.deepEqual(getSlideTrailSlots(stadium), originalSlots);
    assert.equal(getChargeBarLayers(stadium, thickBar).length, 1);
  });

  test(`${mapType} decorative trail clones retain native snapshot and HBS serialization`, () => {
    const stadium = originalStadium(mapType);
    configureSlideTrailStadium(stadium);
    configureChargeBarStadium(stadium);
    const exported = API.Utils.exportStadium(stadium);
    const reparsed = API.Utils.parseStadium(exported);
    assert.ok(reparsed);
    assert.equal(reparsed.discs.length, stadium.discs.length);
    assert.equal(reparsed.joints.length, stadium.joints.length);
    assert.equal(getSlideTrailSlots(reparsed).length, trailConfig.slotCount);

    const options = { requestAnimationFrame: () => 0, cancelAnimationFrame() {} };
    const sandbox = API.Room.sandbox({}, options);
    const mirror = API.Room.sandbox({}, options);
    sandbox.setSimulationSpeed(0);
    mirror.setSimulationSpeed(0);
    try {
      sandbox.setCurrentStadium(stadium, 0);
      sandbox.startGame(0);
      mirror.useSnapshot(sandbox.takeSnapshot());
      sandbox.runSteps(5);
      mirror.runSteps(5);
      assert.equal(sandbox.gameState.physicsState.discs.length, stadium.discs.length);
      assert.equal(mirror.gameState.physicsState.discs.length, stadium.discs.length);
      for (const slot of getSlideTrailSlots(stadium)) {
        for (const id of slot.discIds) {
          const actual = sandbox.gameState.physicsState.discs[id];
          const mirrored = mirror.gameState.physicsState.discs[id];
          assert.deepEqual({ ...actual.pos }, { ...mirrored.pos });
          assert.deepEqual({ ...actual.pos }, trailConfig.hiddenPosition);
          assert.equal(Object.getPrototypeOf(actual), Object.getPrototypeOf(mirrored));
        }
      }
    } finally {
      sandbox.destroy();
      mirror.destroy();
    }
  });

  test(`${mapType} full trail pool survives native binary serialization with 21 active players`, () => {
    const stadium = originalStadium(mapType);
    configureSlideTrailStadium(stadium);
    configureChargeBarStadium(stadium);
    assert.equal(getSlideTrailSlots(stadium).length, trailConfig.slotCount);
    assert.ok(stadium.discs.length + 21 <= 255);
    binaryRoundTripWithFullRoom(stadium);
  });

  test(`${mapType} oversized trail pools reserve native disc capacity for a full room`, () => {
    const stadium = originalStadium(mapType);
    const originalDiscs = properties(stadium.discs);
    const originalJoints = properties(stadium.joints);
    const originalPlayerPhysics = properties(stadium.playerPhysics);
    const config = { ...trailConfig, slotCount: 1000, reservedPlayerCount: 21 };
    configureSlideTrailStadium(stadium, config);

    const slots = getSlideTrailSlots(stadium, config);
    assert.ok(slots.length > 0 && slots.length < config.slotCount);
    assert.ok(stadium.discs.length + 21 <= 255, "21 active player discs must fit the native codec");
    assert.ok(stadium.discs.length + 21 + 4 > 255, "allocation should use the available whole slots");
    assert.deepEqual(properties(stadium.discs.slice(0, originalDiscs.length)), originalDiscs);
    assert.deepEqual(properties(stadium.joints.slice(0, originalJoints.length)), originalJoints);
    assert.deepEqual(properties(stadium.playerPhysics), originalPlayerPhysics);
    binaryRoundTripWithFullRoom(stadium);
  });
}

test("disabled and unrelated stadiums receive no decorative trail allocation", () => {
  const disabled = originalStadium();
  const beforeDisabled = properties(disabled);
  configureSlideTrailStadium(disabled, { ...trailConfig, enabled: false });
  assert.deepEqual(properties(disabled), beforeDisabled);
  assert.deepEqual(getSlideTrailSlots(disabled, { ...trailConfig, enabled: false }), []);

  for (const stadium of [{ discs: [], joints: [] }, originalStadium()]) {
    if (stadium.discs[34]) stadium.discs[34].cMask = 1;
    const before = properties(stadium);
    configureSlideTrailStadium(stadium);
    assert.deepEqual(properties(stadium), before);
    assert.deepEqual(getSlideTrailSlots(stadium), []);
  }
});

test("stadiums at the 256 vertex or segment limit receive no slide-trail allocation", () => {
  for (const field of ["vertices", "vertexes", "segments"]) {
    const stadium = originalStadium();
    const source = stadium[field]?.[0] ?? {};
    stadium[field] = Array.from({ length: 256 }, () => source);
    const discCount = stadium.discs.length;
    const jointCount = stadium.joints.length;
    configureSlideTrailStadium(stadium);
    assert.equal(stadium.discs.length, discCount, `${field}: discs must not be allocated`);
    assert.equal(stadium.joints.length, jointCount, `${field}: joints must not be allocated`);
    assert.deepEqual(getSlideTrailSlots(stadium), []);
  }
});
