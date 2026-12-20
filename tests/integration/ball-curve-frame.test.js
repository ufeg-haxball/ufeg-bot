const test = require('node:test');
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');
const { mirrorRoom } = require('../fixtures/mirror-room');
const { createFixture } = require('../fixtures/charge-bar-preroll');
const { getChargeBarLayers } = require('../../src/football/ball/charge-bar.system');

const stopped = { xspeed: 0, yspeed: 0 };
const stillBall = { ...stopped, xgravity: 0, ygravity: 0 };

async function match(t, count) {
  const f = createFullFlowRoom({ hostOperations: true, refereeConfig: { positions: { enabled: false } } });
  t.after(() => f.close());
  await f.boot(count);
  if (count === 14) await f.draft();
  await f.kickOff();
  const r = f.room;
  for (const [i, p] of r.players.entries()) {
    f.input(p.id, 0);
    r.setPlayerDiscProperties(p.id, { x: -600 + i * 80, y: 350, ...stopped });
  }
  const peer = mirrorRoom(f, { frameOrdered: true });
  t.after(() => peer.close());
  const id = r.players.find(p => p.team.id === 1).id;
  const other = r.players.find(p => p.team.id === 2).id;
  const first = getChargeBarLayers(r.stadium)[0].startDiscId;
  const bar = () => {
    const { x, y } = r.getDisc(first).pos;
    return [first + 1, first + 2].map(i => {
      const pos = r.getDisc(i).pos;
      return Math.hypot(pos.x - x, pos.y - y);
    });
  };
  const events = [], ballWrites = [];
  const set = r.setDiscProperties;
  r.setDiscProperties = (index, properties) => {
    set(index, properties);
    if (index === 0) ballWrites.push(properties);
    if (index >= first && index <= first + 2) {
      const lengths = bar();
      assert.ok(lengths.every(length => length <= 30.0002), JSON.stringify({ index, lengths }));
      events.push([index, ...lengths]);
    }
  };
  async function charge(turn) {
    f.config.ballCurveSystem.resetAll();
    await f.settle();
    f.input(id, 8);
    for (let tick = 0; tick < 65; tick++) {
      const angle = turn ? tick * 0.008 : 0;
      set(0, { x: 0, y: 0, ...stillBall });
      r.setPlayerDiscProperties(id, {
        x: -24.8 * Math.cos(angle), y: -24.8 * Math.sin(angle),
        xspeed: turn ? Math.sin(angle) : 0.6, yspeed: turn ? -Math.cos(angle) : 0,
      });
      await f.steps(1);
    }
    assert.ok(Math.abs(bar()[0] - 30) < 0.0002);
    ballWrites.length = 0;
  }
  return { f, r, peer, id, other, first, bar, events, ballWrites, set, charge };
}

for (const n of [8, 14]) {
  test(n + ' players: straight penalty releases once after a dribble', async t => {
    const { f, r, id, peer, ballWrites } = await match(t, n);
    const rule = f.config.penaltySystem;
    rule.awardPenalty({ teamId: 1, victimId: id });
    await f.steps(301);
    const { layout, takerId } = rule.state.restart;
    r.setPlayerDiscProperties(takerId, { x: layout.ball.x - 22, y: layout.ball.y, xspeed: 0.2, yspeed: 0 });
    await f.steps(1);
    ballWrites.length = 0;
    f.input(takerId, 16);
    await f.steps(1);
    await f.settle();
    assert.equal(ballWrites.filter(p => p.xspeed !== undefined).length, 1);
    assert.ok(r.getBall().speed.x > 0);
    peer.check();
    assert.deepEqual(f.errors, []);
  });

  test(n + ' players: a same-frame block retains the native rebound', async t => {
    const { f, r, id, other, charge, peer, ballWrites } = await match(t, n);
    await charge(false);
    r.setPlayerDiscProperties(other, { x: 27, y: 0, ...stopped });
    f.input(id, 24);
    f.sandbox.runSteps(1);
    const rebound = { ...r.getBall().speed };
    assert.ok(rebound.x > 0 && rebound.x < 2 && r.getPlayerDisc(other).speed.x > 0);
    await f.settle();
    assert.deepEqual({ ...r.getBall().speed }, rebound);
    assert.deepEqual(ballWrites, []);
    await f.steps(9);
    peer.check();
    assert.deepEqual(f.errors, []);
  });

  test(n + ' players: charge preparation is independent of native tick grouping', async t => {
    const { f, r, id, first, set, events, bar, peer } = await match(t, n);
    let reference;
    for (const batch of [1, 2, 5, 10, 30]) {
      f.config.ballCurveSystem.resetAll();
      await f.settle();
      // Reset the fixture outside the measured launch (same initial conditions).
      for (let i = first; i < first + 3; i++) set(i, { x: 0, y: 0, ...stillBall, damping: 1 });
      r.setPlayerDiscProperties(id, { x: 900, y: 400, ...stopped });
      set(0, { x: 924, y: 400, ...stillBall });
      events.length = 0;
      for (let tick = 0; tick < 30; tick += batch) {
        f.sandbox.runSteps(batch);
        await f.settle();
        peer.check();
        assert.deepEqual(bar(), [tick + batch === 30 ? 30 : 0, 0]);
      }
      assert.ok(events.length > 3 && events.length <= 100);
      reference ??= events.slice();
      assert.deepEqual(events, reference);
    }
    assert.deepEqual(f.errors, []);
  });

  test(n + ' players: same shot trajectory with 1/2/5/10 ticks per batch', async t => {
    const { f, r, id, charge, peer, ballWrites } = await match(t, n);
    for (const turn of [false, true]) {
      let reference;
      for (const batch of [1, 2, 5, 10]) {
        await charge(turn);
        f.input(id, 24);
        for (let tick = 0; tick < 10; tick += batch) {
          f.sandbox.runSteps(batch);
          await f.settle();
          peer.check();
        }
        f.input(id, 0);
        const b = r.getBall();
        assert.equal(ballWrites.length, 1);
        assert.ok(ballWrites[0].xspeed > 0);
        assert.equal(Boolean(b.gravity.y), turn);
        const path = [{ ...b.pos }, { ...b.speed }, { ...b.gravity }];
        reference ??= path;
        assert.deepEqual(path, reference);
      }
    }
    assert.deepEqual(f.errors, []);
  });
}

for (const [map, x, y] of [['main', 1300, 700], ['little', 990, 500]]) {
  test(map + ': opposite corners and moving hides stay bounded after every write', async t => {
    const f = createFixture(map, { enabled: true });
    t.after(() => f.close());
    for (const sign of [1, -1]) {
      for (let tick = 1; tick <= 30; tick++) {
        await f.step();
        f.player(7, { x: sign * x, y: sign * y, ...stopped });
        f.ball({ x: sign * x - 24, y: sign * y, ...stillBall });
        await f.operation('contact', () => f.curve.handleGameTick());
        const sample = f.sample(f.host);
        assert.equal(sample.hidden, tick < 30);
        assert.ok(sample.valid);
        if (tick === 29) assert.ok(Math.hypot(sample.discs[0].x - sign * x + 15,
          sample.discs[0].y - sign * y + 26) <= 40.0002);
      }
      f.player(7, { xspeed: sign * 2.5 });
      f.curve.handleGameTick();
      await f.settle();
      await f.step();
      await f.operation('hide', () => f.curve.resetAll());
      assert.ok(f.sample(f.host).hidden);
    }
    for (const event of f.writes) for (const sample of event.samples) {
      assert.ok(sample.finite && Math.max(sample.track, sample.fill) <= 30.0002,
        JSON.stringify({ id: event.id, frame: event.frame, ms: sample.ms }));
    }
  });
}
