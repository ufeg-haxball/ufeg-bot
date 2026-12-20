const defaultConfig = require("../../../config/rules/ball-curve.config").chargeBar;
const { writeVisualDisc } = require('./visual-disc-write');

// Cover the 240 ms extrapolation probe at 60 Hz. Bound relative drift as
// well as position: a stopped tip and a moving hub can separate on screen.
const horizon = 15;
const motionKeys = ['x', 'y', 'xspeed', 'yspeed', 'xgravity', 'ygravity', 'damping'];
function interpolate(from, to, ratio) {
  const point = {};
  for (const key of motionKeys) point[key] = from[key] + (to[key] - from[key]) * ratio;
  return point;
}

function readEndpoint(disc) {
  return { x: disc.pos.x, y: disc.pos.y, xspeed: disc.speed.x, yspeed: disc.speed.y,
    xgravity: disc.gravity.x, ygravity: disc.gravity.y, damping: disc.damping };
}

// During free motion the live values can already be exact. Re-sending them
// would merely round them to Float32. Skip only if the whole bar matches.
function alreadyTracking(discs, positions, y, motion) {
  const hub = discs[0];
  return discs.every((d, i) =>
    d.pos.x === positions[i] && d.pos.y === y &&
    d.speed.x === motion.xspeed && d.speed.y === motion.yspeed &&
    d.gravity.x === hub.gravity.x && d.gravity.y === hub.gravity.y && d.damping === hub.damping);
}

function driftBound(a, b) {
  const speed = Math.max(Math.hypot(a.xspeed, a.yspeed), Math.hypot(b.xspeed, b.yspeed));
  const gravity = Math.max(Math.hypot(a.xgravity, a.ygravity), Math.hypot(b.xgravity, b.ygravity));
  const acceleration = Math.hypot(a.xgravity - b.xgravity, a.ygravity - b.ygravity)
    + Math.abs(a.damping - b.damping) * (speed + horizon * gravity);
  return horizon * Math.hypot(a.xspeed - b.xspeed, a.yspeed - b.yspeed)
    + horizon * (horizon + 1) / 2 * acceleration;
}

function withinWidth(a, b, width) {
  let x = a.x - b.x, y = a.y - b.y;
  const limit = (width + 0.00005) ** 2;
  if (x * x + y * y > limit) return false;
  let vx = a.xspeed, vy = a.yspeed, wx = b.xspeed, wy = b.yspeed;
  // A client may project one fractional/long step without damping first.
  if ((x + horizon * (vx - wx)) ** 2 + (y + horizon * (vy - wy)) ** 2 > limit) return false;
  // With equal acceleration/damping the relative path stays on this line.
  if (a.damping === b.damping && a.damping >= 0 && a.damping <= 1 &&
      a.xgravity === b.xgravity && a.ygravity === b.ygravity) return true;
  for (let i = 0; i < horizon; i++) {
    x += vx - wx;
    y += vy - wy;
    if (x * x + y * y > limit) return false;
    vx = (vx + a.xgravity) * a.damping;
    vy = (vy + a.ygravity) * a.damping;
    wx = (wx + b.xgravity) * b.damping;
    wy = (wy + b.ygravity) * b.damping;
  }
  return true;
}

function getBarJoints(stadium, config, startDiscId = config.startDiscId) {
  const ids = [startDiscId, startDiscId + 1, startDiscId + 2];
  if (!ids.every((id) => {
    const disc = stadium?.discs?.[id];
    return disc?.radius === 0 && disc.invMass === 0 &&
      disc.cMask === 0 && disc.cGroup === 0;
  })) return null;
  const joints = ids.slice(1).map((id) => stadium.joints?.find((joint) =>
    joint.d0 === ids[0] && joint.d1 === id && joint.strength === 0));
  if (joints.some((joint) => !joint)) return null;
  // Eski siyah/beyaz barı veya yüklemede hazırlanmış kırmızı barı tanı.
  const palettes = [[0x000000, 0xffffff], [config.backgroundColor, config.fillColor]];
  return palettes.some((colors) => joints.every((joint, i) => joint.color === colors[i]))
    ? joints : null;
}

function getChargeBarLayers(stadium, config = defaultConfig) {
  // Prefer the legacy ID, then recognize the same three-disc/two-joint bar
  // after a map compaction. Trail segments use separate pairs, not this hub.
  if (getBarJoints(stadium, config)) return [{ startDiscId: config.startDiscId, offsetY: 0 }];
  const candidates = new Set(stadium?.joints?.map(joint => joint.d0) ?? []);
  const matches = [...candidates].filter(id => {
    const joints = getBarJoints(stadium, config, id);
    // Other maps have their own countdown bars with the same colors/hub.
    // Only relocate a bar whose authored width matches this charge bar.
    return joints?.every(joint => joint.minLength === 0 && joint.maxLength === config.width);
  });
  return matches.length === 1 ? [{ startDiscId: matches[0], offsetY: 0 }] : [];
}

function configureChargeBarStadium(stadium, config = defaultConfig) {
  if (!config.enabled) return stadium;
  const startDiscId = getChargeBarLayers(stadium, config)[0]?.startDiscId;
  if (startDiscId == null) return stadium;
  const joints = getBarJoints(stadium, config, startDiscId);
  if (!joints) return stadium;
  if (config.preRoll?.enabled === true) {
    const { x, y } = config.preRoll.parkPosition ?? {};
    if (Number.isFinite(x) && Number.isFinite(y)) {
      for (let i = 0; i < 3; i++) {
        Object.assign(stadium.discs[startDiscId + i].pos, { x, y });
      }
    }
  }
  // Yalnız yükleme aşamasında: değişiklikler tüm istemcilere haritayla birlikte gider.
  // .hbs kaynakları ve top/oyuncu fiziği değişmez.
  const ownedJoints = new Set(joints);
  joints.forEach((joint, index) => {
    joint.color = index === 0 ? config.backgroundColor : config.fillColor;
    joint.maxLength = config.width;
  });
  // Siyah zemin önce, kırmızı dolgu sonra çizilir. Disc indeksleri değişmez.
  stadium.joints = [
    ...stadium.joints.filter((joint) => !ownedJoints.has(joint)),
    ...joints,
  ];
  return stadium;
}

function createChargeBarSystem({
  getRoom,
  config = defaultConfig,
  runAfterGameTick = (callback) => callback(),
  debug = null,
} = {}) {
  if (typeof getRoom !== "function") throw new TypeError("getRoom gereklidir.");

  let generation = 0;
  let visible = false;
  let owner = null;
  let renderedContext = null;
  let layout = null;
  let prepareRevision = 0;
  let preparedGame = null;
  let preparedFrame = null;

  function getContext() {
    const room = getRoom();
    const stadium = room?.stadium;
    if (!config.enabled || !stadium || typeof room.getDisc !== "function" ||
      typeof room.setDiscProperties !== "function") return null;

    // Aynı indeksin başka haritada bir oyuncuya veya direğe ait olması yeterli
    // değildir. Yalnız barın kendi disc/joint yapısını taşıyan haritada çiz.
    if (!layout || layout.room !== room || layout.stadium !== stadium
      || layout.discCount !== stadium.discs?.length) {
      const layers = getChargeBarLayers(stadium, config);
      layout = {room, stadium, discCount: stadium.discs?.length, layers,
        discIds: layers.flatMap(({ startDiscId }) => [startDiscId, startDiscId + 1, startDiscId + 2])};
    }
    const { layers, discIds } = layout;
    if (layers.length === 0) return null;

    const ball = room.getBall?.();
    const discs = discIds.map((id) => room.getDisc(id));
    if (!ball || discs.some((disc) => !disc)) return null;
    return { room, stadium, game: room.gameState, ball, discs, discIds };
  }

  function isCurrent(context, expectedGeneration) {
    if (generation !== expectedGeneration) return false;
    const current = getContext();
    return current && current.room === context.room &&
      current.stadium === context.stadium && current.game === context.game && current.ball === context.ball &&
      current.discs.length === context.discs.length &&
      current.discs.every((disc, index) => disc === context.discs[index]);
  }

  function write(context, index, properties) {
    const id = context.discIds[index];
    const before = debug?.beforeWrite(context.room, id, properties);
    const sent = writeVisualDisc(context.room, id, properties, { exact: true });
    debug?.afterWrite(context.room, before, sent);
  }

  function move(context, target, track = 0, fill = 0) {
    const [start, right, tip] = context.discs.map(readEndpoint);
    const end = { ...start, ...target };
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const width = config.width;
    // Each intermediate tip must fit BOTH the old and the new hub. Split
    // long jumps into overlapping circles, with room for Float32 rounding.
    const steps = Math.max(1, Math.ceil((distance + driftBound(start, end)) / (2 * width - 0.001)));
    // More than twice the largest map diagonal would indicate corrupt input.
    if (!Number.isFinite(steps) || steps > 128) return;
    let hub = start;
    const tips = [null, right, tip];
    const offsets = [0, track, fill];
    for (let step = 1; step <= steps; step++) {
      const next = step === steps ? end : interpolate(start, end, step / steps);
      let bridge;
      for (let i = 1; i <= 2; i++) {
        if (withinWidth(tips[i], next, width)) continue;
        const final = { ...end, x: end.x + offsets[i] };
        // Leave the track tip last when travelling right. A client drawing
        // one frame early then sees a shorter track instead of an overhang.
        if (step === steps && withinWidth(hub, final, width) &&
            !(i === 1 && track && end.xspeed > 0 && !withinWidth(tips[2], next, width))) {
          write(context, i, { ...target, x: final.x });
          tips[i] = null;
        } else {
          bridge ??= interpolate(hub, next, 0.5);
          write(context, i, bridge);
          tips[i] = bridge;
        }
      }
      write(context, 0, step === steps ? target : next);
      hub = next;
    }
    for (let i = 2; i >= 1; i--) {
      if (tips[i]) write(context, i, { ...target, x: end.x + offsets[i] });
    }
  }

  function hide({ immediate = false } = {}) {
    // Both lifecycle and ordinary hides collapse immediately at the live hub.
    // The argument remains supported for existing callers; no animation runs.
    const expectedGeneration = ++generation;
    debug?.request({kind:'hide',generation:expectedGeneration,owner,visible});
    if (!visible) return;
    const context = getContext();
    if (!context) {
      visible = false;
      owner = null;
      renderedContext = null;
      return;
    }
    runAfterGameTick(() => {
      if (!isCurrent(context, expectedGeneration)) {
        debug?.cancel({kind:'hide',generation:expectedGeneration,reason:'generation_or_context_changed'});
        return;
      }
      debug?.begin(context,{kind:'hide',generation:expectedGeneration,owner,visible});
      const anchor = context.discs[0].pos;
      const properties = { x: anchor.x, y: anchor.y, xspeed: 0, yspeed: 0,
        xgravity: 0, ygravity: 0, damping: 1 };
      // Collapse at the live hub. Never draw a joint to off-field parking.
      if (config.preRoll?.enabled) move(context, properties);
      else for (const endpoint of [1, 2, 0]) write(context, endpoint, properties);
      debug?.end(context.room);
      visible = false;
      owner = null;
      renderedContext = null;
    });
  }

  function update(playerId, progress) {
    const context = getContext();
    if (!context) {
      hide();
      return;
    }
    const expectedGeneration = ++generation;
    debug?.request({kind:'update',generation:expectedGeneration,owner,playerId,visible});
    runAfterGameTick(() => {
      if (!isCurrent(context, expectedGeneration)) {
        debug?.cancel({kind:'update',generation:expectedGeneration,reason:'generation_or_context_changed'});
        return;
      }
      const player = context.room.getPlayer?.(playerId);
      const teamId = typeof player?.team === "object" ? player.team?.id : player?.team;
      const disc = player?.disc ?? context.room.getPlayerDisc?.(playerId);
      if ((teamId !== 1 && teamId !== 2) ||
        !Number.isFinite(disc?.pos?.x) || !Number.isFinite(disc?.pos?.y)) {
        hide();
        return;
      }

      const ratio = Math.min(1, Math.max(0, Number(progress) || 0));
      const sameOwner = visible && owner === playerId && renderedContext?.game === context.game
        && renderedContext?.stadium === context.stadium
        && renderedContext.discs.every((item, index) => item === context.discs[index]);
      const width = config.width;
      const left = disc.pos.x - width / 2;
      const y = disc.pos.y - config.offsetY;
      const positions = [left, left + width, left + Math.round(width * ratio * 2) / 2];
      const motion = {
        xspeed: Number(disc.speed?.x) || 0,
        yspeed: Number(disc.speed?.y) || 0,
      };
      const persistentMotion = {
        xgravity: Number(disc.gravity?.x) || 0,
        ygravity: Number(disc.gravity?.y) || 0,
        damping: Number.isFinite(disc.damping) ? disc.damping : 1,
      };
      // A player can enter/leave a braking or acceleration state while holding
      // the ball. Reinitialize only when the LIVE ghosts need it, not each tick.
      if (!sameOwner || context.discs.some(endpoint =>
        Math.fround(endpoint.gravity.x) !== Math.fround(persistentMotion.xgravity) ||
        Math.fround(endpoint.gravity.y) !== Math.fround(persistentMotion.ygravity) ||
        Math.fround(endpoint.damping) !== Math.fround(persistentMotion.damping))) {
        Object.assign(motion, persistentMotion);
      } else if (config.preRoll?.enabled && alreadyTracking(context.discs, positions, y, motion)) {
        return;
      }
      const order = config.preRoll?.enabled ? null :
        (left < context.discs[0].pos.x ? [1, 2, 0] : [0, 1, 2]);
      debug?.begin(context,{kind:'update',generation:expectedGeneration,owner,playerId,visible,order});
      if (config.preRoll?.enabled) {
        move(context, { x: left, y, ...motion }, width, positions[2] - left);
      } else {
        for (const endpoint of order) write(context, endpoint, { x: positions[endpoint], y, ...motion });
      }
      debug?.end(context.room);
      visible = true;
      owner = playerId;
      renderedContext = context;
    });
  }

  function prepare(playerId, remainingTicks, frameToken) {
    if (config.preRoll?.enabled !== true || visible) return;
    const context = getContext();
    if (!context) return;
    // Never advance generation here: a queued hide/update must keep priority.
    const expectedGeneration = generation;
    const revision = ++prepareRevision;
    const frame = frameToken ?? context.room.currentFrameNo;
    debug?.request({kind:'prepare',generation:expectedGeneration,playerId,owner,visible});
    runAfterGameTick(() => {
      if (visible || revision !== prepareRevision || !isCurrent(context, expectedGeneration)) {
        debug?.cancel({kind:'prepare',generation:expectedGeneration,reason:'generation_or_context_changed'});
        return;
      }
      const game = context.room.gameState;
      if (game?.pauseGameTickCounter > 0 || game?.state === 2 || game?.state === 3) return;
      if (Number.isInteger(frame) && preparedGame === game && preparedFrame === frame) return;
      const player = context.room.getPlayer?.(playerId);
      const teamId = typeof player?.team === 'object' ? player.team?.id : player?.team;
      const disc = player?.disc ?? context.room.getPlayerDisc?.(playerId);
      if ((teamId !== 1 && teamId !== 2) ||
        !Number.isFinite(disc?.pos?.x) || !Number.isFinite(disc?.pos?.y)) return;
      const anchor = context.discs[0].pos;
      const dx = disc.pos.x - config.width / 2 - anchor.x;
      const dy = disc.pos.y - config.offsetY - anchor.y;
      const distance = Math.hypot(dx, dy);
      const hop = config.preRoll.maxHop;
      if (!Number.isFinite(distance) || !Number.isFinite(hop) || hop <= 0 || distance <= hop) return;
      // Recompute from the live anchor, including after a missed step or
      // owner change. The final opening keeps its original contact deadline.
      const budget = Math.max(1, remainingTicks ?? Infinity);
      // A single width needs three writes. When that cannot reach the
      // deadline, use full double-width bridges instead of a tiny extra
      // bridge every frame. Re-evaluate the cheaper path on the next tick.
      const stride = Math.min(config.width - 0.001, hop);
      const needed = distance / budget;
      const advance = Math.min(distance, needed <= stride ? stride
        : 2 * stride * Math.ceil(needed / (2 * stride)));
      const properties = { x: anchor.x + dx / distance * advance, y: anchor.y + dy / distance * advance,
        xspeed: 0, yspeed: 0, xgravity: 0, ygravity: 0, damping: 1 };
      debug?.begin(context,{kind:'prepare',generation:expectedGeneration,playerId,owner,visible});
      move(context, properties);
      debug?.end(context.room);
      preparedGame = game;
      preparedFrame = frame;
    });
  }

  return { update, hide, ...(config.preRoll?.enabled === true ? { prepare } : {}) };
}

module.exports = { createChargeBarSystem, configureChargeBarStadium, getChargeBarLayers };
