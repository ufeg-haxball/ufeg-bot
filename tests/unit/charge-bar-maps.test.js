require("../fixtures/reference-physics");
const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const API = require("node-haxball")();
const barConfig = require("../../config/rules/ball-curve.config").chargeBar;
const trailConfig = require("../../config/rules/slide.config").trail;
const { loadStadiumFromFile } = require("../../src/room/maps/stadium-loader");

// Existing disc indices are shared with the map's ball, goals and rule systems.
const originalPositions = [
  [0, 0], [-2555, 0],
  [-4000, -830], [-4000, 830], [-3990, 830], [-3990, -830],
  [4000, -830], [4000, 830], [3990, 830], [3990, -830],
  ...Array.from({ length: 11 }, () => [2555, 0]),
  ...Array.from({ length: 4 }, () => [0, 0]),
  [-1400, -130], [-1400, 130], [1400, 130], [1400, -130],
  [-1503, 160], [1503, 160], [-1503, -160], [1503, -160],
  [-2555, 0],
];

for (const mapType of ["match", "warmup"]) {
  const mapPath = path.resolve(__dirname,
    `../fixtures/maps/${mapType}/ufeg-real-soccer${mapType === "warmup" ? "-warmup" : ""}.hbs`);

  test(`${mapType} map appends the charging bar without shifting existing discs`, () => {
    const stadium = loadStadiumFromFile(API.Utils, mapPath);

    const trailSlots = trailConfig.enabled ? trailConfig.slotCount : 0;
    assert.equal(stadium.discs.length, 37 + trailSlots * 4);
    assert.equal(stadium.joints.length, 2 + trailSlots * 2);
    assert.deepEqual(stadium.discs.slice(0, 34).map((disc) => [disc.pos.x, disc.pos.y]),
      originalPositions);
    assert.equal(stadium.discs[0].radius, 7.8);
    assert.ok(stadium.discs[0].cGroup & API.CollisionFlags.ball);
    for (const discId of [25, 26, 27, 28]) {
      assert.equal(stadium.discs[discId].radius, 4.5);
      assert.equal(stadium.discs[discId].invMass, 0);
    }
    for (const discId of [29, 30, 31, 32]) {
      assert.equal(stadium.discs[discId].radius, 2.5);
      assert.equal(stadium.discs[discId].invMass, 0);
    }

    assert.deepEqual(stadium.joints.filter((joint) => joint.d0 === 34).map((joint) => ({
      d0: joint.d0,
      d1: joint.d1,
      minLength: joint.minLength,
      maxLength: joint.maxLength,
      strength: joint.strength,
      color: joint.color,
    })), [
      { d0: 34, d1: 35, minLength: 0, maxLength: barConfig.width, strength: 0, color: barConfig.backgroundColor },
      { d0: 34, d1: 36, minLength: 0, maxLength: barConfig.width, strength: 0, color: barConfig.fillColor },
    ]);
  });

  test(`${mapType} charging-bar discs start hidden and cannot affect gameplay physics`, () => {
    const stadium = loadStadiumFromFile(API.Utils, mapPath);

    for (const discId of [34, 35, 36]) {
      const disc = stadium.discs[discId];
      assert.deepEqual([disc.pos.x, disc.pos.y], [0, -2000]);
      assert.deepEqual([disc.speed.x, disc.speed.y], [0, 0]);
      assert.deepEqual([disc.gravity.x, disc.gravity.y], [0, 0]);
      assert.equal(disc.radius, 0);
      assert.equal(disc.invMass, 0);
      assert.equal(disc.bCoef, 0);
      assert.equal(disc.damping, 1);
      assert.equal(disc.color, -1);
      assert.equal(disc.cMask, 0);
      assert.equal(disc.cGroup, 0);
    }
  });
}
