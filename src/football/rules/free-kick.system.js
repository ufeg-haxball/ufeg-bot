const calc = require('./referee-calculations');
const { sendThemed, teamKey: themeTeam } = require('../../i18n/message-theme');
const defaultConfig = require("../../../config/rules/free-kick.config");
const { rebindPlayerMap, replaceSetValue, replacePlayerReferences } = require('../../room/players/player-transfer');
const { normalizeLanguage, t } = require("../../i18n");
const { getPlayerDisplayName } = require('../../room/players/player-display-name');

const TEAM = Object.freeze({ SPECTATORS: 0, RED: 1, BLUE: 2 });
const MAX_NATIVE_DISCS = 255;

function clone(value) {
  if (value == null || typeof value !== "object") return {};
  return Object.assign(Object.create(Object.getPrototypeOf(value)), value);
}

function getPlayers(room) {
  if (Array.isArray(room?.players)) return room.players;
  return room?.getPlayerList?.() ?? [];
}

function getTeamId(player) {
  return typeof player?.team === "object" ? player.team?.id : player?.team;
}

function copyPosition(value) {
  return Number.isFinite(value?.x) && Number.isFinite(value?.y)
    ? { x: value.x, y: value.y }
    : null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function oppositeTeam(teamId) {
  if (teamId === TEAM.RED) return TEAM.BLUE;
  if (teamId === TEAM.BLUE) return TEAM.RED;
  return null;
}

function distanceToRectangle(position, area) {
  if (!position || !area) return Infinity;
  const dx = Math.max(area.minX - position.x, 0, position.x - area.maxX);
  const dy = Math.max(area.minY - position.y, 0, position.y - area.maxY);
  return Math.hypot(dx, dy);
}

function isFreeKickMarker(disc, config = defaultConfig) {
  const area = { ...defaultConfig.exclusionArea, ...config.exclusionArea };
  return Number(disc?.radius) === 0
    && Number(disc?.invMass) === 0
    && Number(disc?.cMask) === area.blockedFlag
    && Number(disc?.cGroup) === (area.redFlag | area.blueFlag)
    && Number(disc?.color) === area.markerColor;
}

function getFreeKickDiscId(stadium, config = defaultConfig) {
  if (!Array.isArray(stadium?.discs)) return null;
  const id = stadium.discs.findIndex((disc) => isFreeKickMarker(disc, config));
  return id < 0 ? null : id;
}

function configureFreeKickStadium(stadium, config = defaultConfig) {
  const settings = { ...defaultConfig, ...config };
  const area = { ...defaultConfig.exclusionArea, ...config.exclusionArea };
  if (!settings.enabled || !Array.isArray(stadium?.discs)) return stadium;
  if (getFreeKickDiscId(stadium, settings) != null) return stadium;
  const reservedPlayers = 21;
  if (stadium.discs.length + 1 + reservedPlayers > MAX_NATIVE_DISCS) return stadium;

  const template = stadium.discs.find((disc) => (
    Number(disc?.radius) === 0 && Number(disc?.invMass) === 0
  )) ?? stadium.discs[0];
  if (!template) return stadium;

  const disc = clone(template);
  disc.pos = Object.assign(clone(template.pos), area.hiddenPosition);
  disc.speed = Object.assign(clone(template.speed), { x: 0, y: 0 });
  disc.gravity = Object.assign(clone(template.gravity), { x: 0, y: 0 });
  Object.assign(disc, {
    radius: 0,
    invMass: 0,
    bCoef: 0,
    cMask: area.blockedFlag,
    cGroup: area.redFlag | area.blueFlag,
    color: area.markerColor,
    damping: 1,
  });
  stadium.discs.push(disc);
  return stadium;
}

function createFreeKickSystem({
  getRoom,
  getCurrentMapType,
  getSession = () => null,
  getPlayerRole = () => null,
  isPlayerBlocked = () => false,
  isPlayerSliding = () => false,
  isPlayerStumbling = () => false,
  onPrepareDefendingPlayer = () => {},
  OperationType = {},
  config = {},
  restartPlayerInvMass,
  runAfterGameTick = callback => callback(),
  onFreeKickAwarded,
  onFreeKickTaken,
  onFreeKickExpired,
  onPenaltyCandidate,
} = {}) {
  if (typeof getRoom !== "function" || typeof getCurrentMapType !== "function") {
    throw new TypeError("getRoom ve getCurrentMapType gereklidir.");
  }

  const settings = {
    ...defaultConfig,
    ...config,
    penaltyAreas: {
      left: { ...defaultConfig.penaltyAreas.left, ...config.penaltyAreas?.left },
      right: { ...defaultConfig.penaltyAreas.right, ...config.penaltyAreas?.right },
    },
    goalLines: {
      left: { ...defaultConfig.goalLines.left, ...config.goalLines?.left },
      right: { ...defaultConfig.goalLines.right, ...config.goalLines?.right },
    },
    exclusionArea: {
      ...defaultConfig.exclusionArea,
      ...config.exclusionArea,
    },
    wall: { ...defaultConfig.wall, ...config.wall },
    defensiveReset: { ...defaultConfig.defensiveReset, ...config.defensiveReset },
  };
  const state = {
    paused: false,
    tick: 0,
    restart: null,
    lastEvent: null,
    history: [],
  };
  const blockedPlayers = new Map();
  const wallPlayers = new Map();
  const repositioning = new Map();
  let pendingBallRestore = null;
  let sequence = 0;

  function enabled() {
    return settings.enabled && settings.trackedPhases.includes(getCurrentMapType());
  }

  function getPlayer(playerId) {
    return getRoom()?.getPlayer?.(playerId)
      ?? getPlayers(getRoom()).find((player) => player.id === playerId)
      ?? null;
  }

  function getPlayerDisc(playerOrId) {
    const player = typeof playerOrId === "object" ? playerOrId : getPlayer(playerOrId);
    return player?.disc ?? getRoom()?.getPlayerDisc?.(player?.id) ?? null;
  }

  function getBall() {
    return getRoom()?.getBall?.() ?? getRoom()?.getDisc?.(settings.ballDiscId) ?? null;
  }

  function setBall(properties) {
    getRoom()?.setDiscProperties?.(settings.ballDiscId, properties);
  }

  function getAreaDiscId() {
    return getFreeKickDiscId(getRoom()?.stadium, settings);
  }

  function setAreaDisc(properties) {
    const restart = state.restart;
    if (restart?.stadium && restart.stadium !== getRoom()?.stadium) return false;
    const discId = restart?.areaDiscId ?? getAreaDiscId();
    if (discId == null) return false;
    getRoom()?.setDiscProperties?.(discId, properties);
    return true;
  }

  function rememberEvent(event) {
    state.lastEvent = event;
    state.history.push(event);
    if (state.history.length > settings.historyLimit) {
      state.history.splice(0, state.history.length - settings.historyLimit);
    }
  }

  function targetSide(teamId) {
    return teamId === TEAM.RED ? "right" : teamId === TEAM.BLUE ? "left" : null;
  }

  function wallCount(distance) {
    if (distance > 0 && distance <= settings.wall.firstBand) {
      return settings.wall.firstCount;
    }
    if (distance <= settings.wall.secondBand) return settings.wall.secondCount;
    if (distance <= settings.wall.thirdBand) return settings.wall.thirdCount;
    return 0;
  }

  function getWallCenter(spot, side) {
    const goal = settings.goalLines[side];
    const target = { x: goal.x, y: 0 };
    let dx = target.x - spot.x;
    let dy = target.y - spot.y;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;
    const distance = settings.exclusionArea.radius + settings.exclusionArea.wallGap;
    return {
      x: spot.x + dx * distance,
      y: spot.y + dy * distance,
      target,
    };
  }

  function shouldBlock(player, restart) {
    const teamId = getTeamId(player);
    if (![TEAM.RED, TEAM.BLUE].includes(teamId)) return false;
    if (restart.exclusiveToVictim) return player.id !== restart.victimId;
    return teamId !== restart.teamId;
  }

  function barriers() {
    const result = [];
    const stadium = getRoom()?.stadium;
    for (const d of stadium?.discs ?? []) {
      if (d.pos && d.radius > 0 && d.radius < 10 && Math.abs(d.pos.x) >= settings.goalLines.right.x - 10)
        result.push({ ...d.pos, r: d.radius });
    }
    for (const edge of stadium?.segments ?? []) {
      if (!(edge.cMask & 6) || !(edge.cGroup & 32) || !edge.v0?.pos || !edge.v1?.pos) continue;
      result.push({ a: edge.v0.pos, b: edge.v1.pos, r: 0 });
    }
    return result;
  }

  function projectOutsideArea(player, restart, reserved) {
    const disc = getPlayerDisc(player);
    if (!disc?.pos) return;
    const minimum = settings.exclusionArea.radius
      + Math.max(0, Number(disc.radius) || 0) + 0.5;
    let dx = disc.pos.x - restart.spot.x;
    let dy = disc.pos.y - restart.spot.y;
    let distance = Math.hypot(dx, dy);
    const radius = disc.radius || 15;
    const occupied = [...wallPlayers.values()].some(w =>
      Math.hypot(disc.pos.x-w.position.x, disc.pos.y-w.position.y) < radius+w.radius+.5);
    if (distance >= minimum && !occupied) return;
    if (distance <= 0.000001) {
      dx = restart.side === "left" ? 1 : -1;
      dy = 0;
      distance = 1;
    }
    const obstacles = barriers();
    for (const other of getPlayers(getRoom())) {
      if (other.id === player.id) continue;
      const d = getPlayerDisc(other);
      const position = wallPlayers.get(other.id)?.position ?? reserved.get(other.id) ?? d?.pos;
      if (position) obstacles.push({ ...position, r: d?.radius || 15 });
    }
    const angle = Math.atan2(dy, dx);
    const width = settings.goalLines.right.x;
    const height = calc.profile(getCurrentMapType() === 'little_match').W;
    for (let ring = 0; ring < 4; ring++) {
      const length = Math.max(minimum, distance) + ring * (2 * radius + 1);
      for (let i = 0; i < 72; i++) {
        const a = angle + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 36;
        const point = { x: restart.spot.x + Math.cos(a)*length, y: restart.spot.y + Math.sin(a)*length };
        if (Math.abs(point.x)+radius > width || Math.abs(point.y)+radius > height) continue;
        if (obstacles.some(o => (o.a ? calc.segment(point,o.a,o.b) : Math.hypot(o.x-point.x,o.y-point.y))
          < radius+o.r+.5)) continue;
        reserved.set(player.id, point);
        getRoom()?.setPlayerDiscProperties?.(player.id, { ...point, xspeed: 0, yspeed: 0 });
        return;
      }
    }
    if (!restart.retriedLayout) restart.rebuildWall = true;
  }

  function syncBlockedPlayers(restart, rebuild = false) {
    let reserved;
    const present = new Set();
    for (const player of getPlayers(getRoom())) {
      if (!shouldBlock(player, restart)) continue;
      const disc = getPlayerDisc(player);
      if (!disc) continue;
      present.add(player.id);
      const newlyTracked = !blockedPlayers.has(player.id);
      if (newlyTracked) {
        blockedPlayers.set(player.id, { cGroup: Number(disc.cGroup) || 0 });
      }
      const nextGroup = (Number(disc.cGroup) || 0) | settings.exclusionArea.blockedFlag;
      if (Number(disc.cGroup) !== nextGroup) {
        getRoom()?.setPlayerDiscProperties?.(player.id, { cGroup: nextGroup });
      }
      if ((newlyTracked || rebuild) && !wallPlayers.has(player.id) && !repositioning.has(player.id))
        projectOutsideArea(player, restart, reserved ??= new Map());
    }
    for (const [playerId, original] of blockedPlayers) {
      if (present.has(playerId)) continue;
      const disc = getPlayerDisc(playerId);
      if (disc) {
        getRoom()?.setPlayerDiscProperties?.(playerId, { cGroup: original.cGroup });
      }
      blockedPlayers.delete(playerId);
    }
  }

  function clearBlockedPlayers() {
    for (const [playerId, original] of blockedPlayers) {
      const disc = getPlayerDisc(playerId);
      if (disc) getRoom()?.setPlayerDiscProperties?.(playerId, { cGroup: original.cGroup });
    }
    blockedPlayers.clear();
  }

  function activateArea(restart) {
    setAreaDisc({
      x: restart.spot.x,
      y: restart.spot.y,
      xspeed: 0,
      yspeed: 0,
      xgravity: 0,
      ygravity: 0,
      radius: settings.exclusionArea.radius,
      invMass: 0,
      cMask: settings.exclusionArea.blockedFlag,
      cGroup: settings.exclusionArea.redFlag | settings.exclusionArea.blueFlag,
      color: -1,
      damping: 1,
    });
  }

  function hideArea() {
    const room = getRoom();
    const id = state.restart?.areaDiscId ?? getAreaDiscId();
    const disc = id == null ? null : room?.getDisc?.(id);
    const area = settings.exclusionArea;
    // Cleanup can be requested by several restart/goal handlers. Suppress
    // only a complete, exact no-op against the CURRENT native disc. A moved
    // or reset disc must still be restored through a synchronized event.
    if (disc && Object.is(disc.pos?.x, Math.fround(area.hiddenPosition.x))
      && Object.is(disc.pos?.y, Math.fround(area.hiddenPosition.y))
      && ['speed', 'gravity'].every(key => Object.is(disc[key]?.x, 0) && Object.is(disc[key]?.y, 0))
      && disc.radius === 0 && disc.invMass === 0 && disc.damping === 1
      && disc.cMask === area.blockedFlag && disc.cGroup === (area.redFlag | area.blueFlag)
      && disc.color === area.markerColor) return;
    setAreaDisc({
      ...settings.exclusionArea.hiddenPosition,
      xspeed: 0,
      yspeed: 0,
      xgravity: 0,
      ygravity: 0,
      radius: 0,
      invMass: 0,
      cMask: settings.exclusionArea.blockedFlag,
      cGroup: settings.exclusionArea.redFlag | settings.exclusionArea.blueFlag,
      color: settings.exclusionArea.markerColor,
      damping: 1,
    });
  }

  function clearWall() {
    for (const [playerId, original] of wallPlayers) {
      const disc = getPlayerDisc(playerId);
      if (disc) {
        getRoom()?.setPlayerDiscProperties?.(playerId, { invMass: original.invMass, damping: original.damping });
      }
    }
    wallPlayers.clear();
  }

  function arrangeWall(restart) {
    const count = restart.wallCount;
    if (!count) return [];
    const c = calc.profile(getCurrentMapType()==='little_match');
    const area = settings.penaltyAreas.right;
    const w = settings.wall;
    Object.assign(c,{L:settings.goalLines.right.x,H:settings.goalLines.right.maxY,
      R:settings.exclusionArea.radius,gap:settings.exclusionArea.wallGap,
      box:[area.minX,area.maxX,area.maxY],bands:[w.firstBand,w.secondBand,w.thirdBand],
      count:[w.firstCount,w.secondCount,w.thirdCount]});
    const pool=[], obstacles=barriers();
    for(const player of getPlayers(getRoom())){
      const disc=getPlayerDisc(player);
      if(!disc?.pos || ![1,2].includes(getTeamId(player))) continue;
      const role=getPlayerRole(player.id);
      const entry={id:player.id,team:getTeamId(player),...disc.pos,r:disc.radius||15,
        priority:['forward','striker','midfielder'].includes(role)?0:role==='defender'?1:2};
      if(isPlayerBlocked(player.id) || isPlayerSliding(player.id) || role==='goalkeeper' || isPlayerStumbling(player.id))
        obstacles.push(entry);
      else pool.push(entry);
    }
    const opponents=calc.wall(c,restart.spot,restart.teamId,pool,obstacles);
    if(!opponents.length) return [];
    restart.wallCenter.x=opponents.reduce((n,p)=>n+p.x,0)/opponents.length;
    restart.wallCenter.y=opponents.reduce((n,p)=>n+p.y,0)/opponents.length;
    restart.keeperTarget=(id,r)=>calc.keeper(c,restart.spot,restart.teamId,opponents,r,
      settings.defensiveReset.keeperInset,obstacles.filter(p=>p.id!==id));
    opponents.forEach(({id,x,y})=>{
      const player=getPlayer(id),disc=getPlayerDisc(id);
      wallPlayers.set(player.id, {
        radius: disc.radius || 15,
        invMass: Number.isFinite(Number(disc.invMass)) ? Number(disc.invMass) : 0.5,
        damping: Number.isFinite(Number(disc.damping)) ? Number(disc.damping) : 0.96,
        position: { x, y },
      });
      getRoom()?.setPlayerDiscProperties?.(player.id, {
        x, y,
        invMass: settings.lockedInvMass,
        damping: 0,
        xspeed: 0, yspeed: 0,
      });
      const wallRoom = getRoom(), record = wallPlayers.get(player.id);
      runAfterGameTick(() => {
        if (getRoom() === wallRoom && state.restart === restart
          && wallPlayers.get(player.id) === record) {
          wallRoom?.fakeSendPlayerInput?.(Number(player.input) & settings.kickMask, player.id);
        }
      });
    });
    return opponents.map(p => p.id);
  }

  function stopReposition(id) {
    const record = repositioning.get(id);
    if (!record) return;
    repositioning.delete(id);
    if (record.room !== getRoom() || record.stadium !== getRoom()?.stadium || record.disc !== getPlayerDisc(id)) return;
    getRoom()?.setPlayerDiscProperties?.(id, {
      cMask: record.cMask, damping: record.damping, xspeed: 0, yspeed: 0,
    });
  }
  function clearRepositioning() { for (const id of [...repositioning.keys()]) stopReposition(id); }

  function arrangeGoalkeeper(restart) {
    if (!settings.defensiveReset.enabled || !restart.wallPlayerIds.length) { delete restart.keeperTarget; return; }
    const candidates = getPlayers(getRoom()).filter(p => getTeamId(p) === oppositeTeam(restart.teamId)
      && getPlayerRole(p.id) === 'goalkeeper'
      && p.id !== restart.victimId && !isPlayerBlocked(p.id) && !isPlayerSliding(p.id)
      && !wallPlayers.has(p.id) && getPlayerDisc(p)?.pos);
    const targetFor=restart.keeperTarget;
    delete restart.keeperTarget;
    for(const p of candidates){
      const disc=getPlayerDisc(p);
      const target=targetFor?.(p.id,disc.radius||15);
      if(!target) continue;
      onPrepareDefendingPlayer(p.id);
      repositioning.set(p.id, { room: getRoom(), stadium: getRoom()?.stadium, disc,
        teamId: getTeamId(p), origin: { ...disc.pos }, target, elapsed: 0,
        cMask: Number(disc.cMask) || 0, damping: Number.isFinite(disc.damping) ? disc.damping : 0.96,
      });
      // The short flight cannot knock the ball or another player out of place.
      getRoom()?.fakeSendPlayerInput?.(0, p.id);
      getRoom()?.setPlayerDiscProperties?.(p.id, { cMask: 0, damping: 1 });
    }
    syncRepositioning();
  }

  function syncRepositioning() {
    const ticks = Math.max(1, Math.round(settings.defensiveReset.seconds * settings.defensiveReset.ticksPerSecond));
    for (const [id, record] of repositioning) {
      if (getPlayerDisc(id) !== record.disc || getRoom()?.stadium !== record.stadium
        || getTeamId(getPlayer(id)) !== record.teamId || isPlayerBlocked(id)) { stopReposition(id); continue; }
      if (record.elapsed >= ticks) { stopReposition(id); continue; }
      const progress = 1 - (1 - ++record.elapsed / ticks) ** 3;
      const next = { x: record.origin.x + (record.target.x - record.origin.x) * progress,
        y: record.origin.y + (record.target.y - record.origin.y) * progress };
      getRoom()?.setPlayerDiscProperties?.(id, {
        xspeed: next.x - record.disc.pos.x, yspeed: next.y - record.disc.pos.y,
      });
    }
  }

  function syncWall() {
    for (const [playerId, original] of wallPlayers) {
      const disc = getPlayerDisc(playerId);
      if (!disc?.pos) {
        wallPlayers.delete(playerId);
        continue;
      }
      // Directions are filtered on input; the initial placement clears motion.
      // Do not broadcast identical physics every frame. Tiny collision drift
      // from the near-zero inverse mass is harmless; correct only real drift
      // or a mass changed by another system. Native values are float32.
      const dx = disc.pos.x - original.position.x, dy = disc.pos.y - original.position.y;
      const moved = dx * dx + dy * dy > 0.25;
      const massChanged = Math.fround(disc.invMass) !== Math.fround(settings.lockedInvMass);
      // The engine reapplies stadium player damping each physics step.
      // Set damping once at placement; do not chase that native update.
      if (!moved && !massChanged) continue;
      const properties = moved ? { ...original.position, xspeed: 0, yspeed: 0 } : {};
      if (massChanged) properties.invMass = settings.lockedInvMass;
      getRoom()?.setPlayerDiscProperties?.(playerId, properties);
    }
  }

  function announce(event) {
    const room = getRoom();
    const goal = settings.goalLines[event.side];
    const pitchUnits = Math.abs(settings.goalLines.right.x - settings.goalLines.left.x);
    // Use the opposing goal's centre, not penalty-area or nearest-post distance.
    // Apply the same 105/2800 scale to both axes, including diagonal free kicks.
    const distance = event.exclusiveToVictim && pitchUnits > 0
      ? Math.round(Math.hypot(goal.x - event.spot.x,
          (goal.minY + goal.maxY) / 2 - event.spot.y) * settings.pitchLengthMetres / pitchUnits)
      : null;
    for (const recipient of getPlayers(room)) {
      const language = normalizeLanguage(getSession(recipient.id)?.language);
      if (!sendThemed(room, recipient.id, language, 'freeKick', { team: themeTeam(event.teamId) },
        t(language, "freeKick.awarded", { avatar: event.teamId === 1 ? '🔴' : '🔵', team: t(language, event.teamId === 1 ? 'flow.team.red' : 'flow.team.blue') }))) room?.sendAnnouncement?.(
        t(language, "freeKick.awarded", {
          avatar: event.teamId === TEAM.RED ? '🔴' : '🔵',
          team: t(language, event.teamId === TEAM.RED ? 'flow.team.red' : 'flow.team.blue'),
        }),
        recipient.id,
        settings.announcementColor,
        "normal",
        2,
      );
      if (distance != null && Number.isFinite(distance)) room?.sendAnnouncement?.(
        t(language, 'freeKick.goalDistance', { distance }), recipient.id,
        settings.announcementColor, 'normal', 0);
    }
  }

  function announceTimeWarning(restart) {
    const room = getRoom();
    for (const recipient of getPlayers(room)) {
      if (getTeamId(recipient) !== restart.teamId) continue;
      const language = normalizeLanguage(getSession(recipient.id)?.language);
      room?.sendAnnouncement?.(
        t(language, 'freeKick.timeWarning', {
          team: t(language, restart.teamId === TEAM.RED ? 'flow.team.red' : 'flow.team.blue'),
          seconds: settings.takeWarningSeconds,
        }), recipient.id, settings.announcementColor, 'normal', 2,
      );
    }
  }

  function handleFoul(foul = {}) {
    if (!enabled() || state.paused || state.restart) return null;
    const teamId = Number(foul.victimTeamId);
    const originalVictim = getPlayer(foul.victimId);
    const victim = getTeamId(originalVictim) === teamId ? originalVictim : null;
    const spot = copyPosition(foul.position) ?? copyPosition(getPlayerDisc(victim)?.pos);
    const side = targetSide(teamId);
    if (!spot || !side) return null;
    const taker = victim ?? replacementTaker(teamId, spot);
    const areaDistance = distanceToRectangle(spot, settings.penaltyAreas[side]);
    // An exclusive restart cannot be transferred to another player when its
    // victim has already left (for example before an advantage is recalled).
    if (!victim && areaDistance > 0 && areaDistance <= settings.exclusionArea.exclusiveDistance) return null;
    if (areaDistance <= Number.EPSILON) {
      const event = {
        type: "penalty_candidate",
        tick: state.tick,
        foulId: foul.id ?? null, recalled: Boolean(foul.recalled),
        teamId,
        victimId: taker?.id ?? null,
        victimName: getPlayerDisplayName(taker ?? { id: foul.victimId, name: foul.victimName },
          getSession(taker?.id ?? foul.victimId)),
        offenderId: foul.offenderId ?? null,
        side,
        spot,
        areaDistance: 0,
      };
      rememberEvent(event);
      // Until a penalty handler explicitly accepts the event, play restarts
      // as a normal free kick at the foul spot.
      if (onPenaltyCandidate?.(event) === true) return event;
    }

    clearBlockedPlayers();
    clearWall();
    clearRepositioning();
    const count = areaDistance <= Number.EPSILON ? 0 : wallCount(areaDistance);
    const restart = {
      id: ++sequence,
      foulId: foul.id ?? null, recalled: Boolean(foul.recalled),
      fouledPlayerId: foul.victimId ?? null,
      teamId,
      victimId: taker?.id ?? null,
      victimName: getPlayerDisplayName(taker ?? { id: foul.victimId, name: foul.victimName },
        getSession(taker?.id ?? foul.victimId)),
      offenderId: foul.offenderId ?? null,
      side,
      spot,
      areaDistance,
      exclusiveToVictim: areaDistance <= settings.exclusionArea.exclusiveDistance,
      wallCount: count,
      wallCenter: getWallCenter(spot, side),
      wallPlayerIds: [],
      stadium: getRoom()?.stadium ?? null,
      areaDiscId: getAreaDiscId(),
      kickArmedAtTick: null,
      takerId: null,
      awardedAtTick: state.tick,
      elapsedTicks: 0,
      warningSent: false,
    };
    state.restart = restart;
    // A kick already held when the foul was awarded must not release the
    // restart on the next physics frame while its victim is still stumbling.
    const restartRoom = getRoom();
    runAfterGameTick(() => {
      if (getRoom() !== restartRoom || state.restart !== restart) return;
      const player = getPlayer(restart.fouledPlayerId);
      if (player && isPlayerStumbling(player.id) && (Number(player.input) & settings.kickMask)) {
        restartRoom.fakeSendPlayerInput?.(Number(player.input) & ~settings.kickMask, player.id);
      }
    });
    for (const p of getPlayers(getRoom())) {
      if (getTeamId(p) === oppositeTeam(teamId) && !isPlayerBlocked(p.id)) onPrepareDefendingPlayer(p.id);
    }
    restartPlayerInvMass?.begin("freeKick", getPlayers(getRoom())
      .filter((player) => [TEAM.RED, TEAM.BLUE].includes(getTeamId(player)))
      .map((player) => player.id));
    setBall({
      x: spot.x,
      y: spot.y,
      xspeed: 0,
      yspeed: 0,
      xgravity: 0,
      ygravity: 0,
    });
    activateArea(restart);
    restart.wallPlayerIds = arrangeWall(restart);
    arrangeGoalkeeper(restart);
    syncBlockedPlayers(restart);
    const event = {
      type: "free_kick_awarded",
      tick: state.tick,
      restartId: restart.id,
      foulId: restart.foulId,
      teamId,
      victimId: restart.victimId,
      victimName: restart.victimName,
      offenderId: restart.offenderId,
      side,
      spot: { ...spot },
      areaDistance,
      exclusiveToVictim: restart.exclusiveToVictim,
      wallCount: restart.wallPlayerIds.length,
      wallPlayerIds: [...restart.wallPlayerIds],
      wallCenter: { x: restart.wallCenter.x, y: restart.wallCenter.y },
    };
    rememberEvent(event);
    onFreeKickAwarded?.(event);
    announce(event);
    return event;
  }

  function playerInKickRange(player) {
    const disc = getPlayerDisc(player);
    const ball = getBall();
    if (!disc?.pos || !ball?.pos) return false;
    const range = (Number(disc.radius) || 0) + (Number(ball.radius) || 0)
      + settings.kickDistance;
    return Math.hypot(disc.pos.x - ball.pos.x, disc.pos.y - ball.pos.y) <= range;
  }

  function replacementTaker(teamId, spot, excludedId = null) {
    return getPlayers(getRoom()).filter(player => player.id !== excludedId
      && getTeamId(player) === teamId && getPlayerDisc(player)?.pos)
      .sort((a, b) => Math.hypot(getPlayerDisc(a).pos.x - spot.x, getPlayerDisc(a).pos.y - spot.y)
        - Math.hypot(getPlayerDisc(b).pos.x - spot.x, getPlayerDisc(b).pos.y - spot.y)
        || a.id - b.id)[0] ?? null;
  }

  function reassignTaker(excludedId = null) {
    const restart = state.restart;
    if (!restart) return;
    const current = getPlayer(restart.victimId);
    if (current?.id !== excludedId && getTeamId(current) === restart.teamId) return;
    if (restart.exclusiveToVictim) {
      resetAll({ returnBallToField: true });
      return;
    }
    const next = replacementTaker(restart.teamId, restart.spot, excludedId);
    restart.victimId = next?.id ?? null;
    restart.victimName = getPlayerDisplayName(next ?? { id: restart.victimId, name: restart.victimName },
      getSession(next?.id ?? restart.victimId));
    restart.takerId = null;
    restart.kickArmedAtTick = null;
    // Preserve the awarded restart, spot, wall and mass lock. A replacement
    // can approach without teleporting/restarting play or losing the foul.
    syncBlockedPlayers(restart);
  }

  function canTake(player, restart) {
    if (!player || getTeamId(player) !== restart.teamId) return false;
    if (player.id === restart.fouledPlayerId && isPlayerStumbling(player.id)) return false;
    return !restart.exclusiveToVictim || player.id === restart.victimId;
  }

  function keepBallAtSpot(restart) {
    const room = getRoom(), game = room?.gameState, stadium = room?.stadium, ball = getBall();
    if (!ball?.pos || pendingBallRestore === restart) return;
    // Disc operations serialize coordinates as float32. A stationary ball at
    // that transmitted spot must not be teleported back every game tick.
    if (Math.fround(ball.pos.x) === Math.fround(restart.spot.x)
      && Math.fround(ball.pos.y) === Math.fround(restart.spot.y)
      && !ball.speed?.x && !ball.speed?.y && !ball.gravity?.x && !ball.gravity?.y) return;
    pendingBallRestore = restart;
    // A native kick already held before the whistle can run before our queued
    // input clear. Revert its impulse only while this exact restart still owns
    // this ball. A legitimate kick or a new map/restart cancels the restore.
    runAfterGameTick(() => {
      if (pendingBallRestore === restart) pendingBallRestore = null;
      if (getRoom() !== room || room?.gameState !== game || room?.stadium !== stadium
        || state.restart !== restart || getBall() !== ball) return;
      setBall({ x: restart.spot.x, y: restart.spot.y,
        xspeed: 0, yspeed: 0, xgravity: 0, ygravity: 0 });
    });
  }

  function handleKickAttempt(playerId) {
    const restart = state.restart, player = getPlayer(playerId);
    if (!restart || !playerInKickRange(player) || canTake(player, restart)) return true;
    keepBallAtSpot(restart);
    return false;
  }

  function armKick(playerId) {
    const restart = state.restart;
    const player = getPlayer(playerId);
    if (!restart || !canTake(player, restart) || !playerInKickRange(player)) return false;
    restart.kickArmedAtTick ??= state.tick;
    restart.takerId = player.id;
    return true;
  }

  function finishKick(player) {
    const restart = state.restart;
    if (!handleKickAttempt(player?.id)) return null;
    if (!restart || !canTake(player, restart) || !playerInKickRange(player)) {
      return null;
    }
    const room = getRoom(), stadium = room?.stadium;
    runAfterGameTick(() => {
      if (getRoom() !== room || room?.stadium !== stadium
        || (state.restart && state.restart !== restart)) return;
      clearRepositioning();
      clearWall();
      clearBlockedPlayers();
      hideArea();
      restartPlayerInvMass?.end("freeKick");
    });
    const event = {
      type: "free_kick_taken",
      tick: state.tick,
      restartId: restart.id,
      foulId: restart.foulId,
      teamId: restart.teamId,
      victimId: restart.victimId,
      side: restart.side,
      spot: { ...restart.spot },
      takerId: player.id,
      takerName: getPlayerDisplayName(player, getSession(player.id)),
    };
    state.restart = null;
    rememberEvent(event);
    onFreeKickTaken?.(event);
    return event;
  }

  function handleOperationReceived(type, operation) {
    if (!state.restart || OperationType.SendInput === undefined
      || type !== OperationType.SendInput) return true;
    const playerId = operation?.byId;
    const input = Number(operation?.input) || 0;
    if (playerId === state.restart.fouledPlayerId && isPlayerStumbling(playerId)) {
      operation.input = input & ~settings.kickMask;
      return true;
    }
    if (wallPlayers.has(playerId)) { operation.input = input & settings.kickMask; return true; }
    if (repositioning.has(playerId)) { operation.input = 0; return true; }
    if (input & settings.kickMask) armKick(playerId);
    return true;
  }

  function handleGameTick() {
    state.tick += 1;
    if (!enabled() || state.paused || getRoom()?.gameState?.pauseGameTickCounter > 0 || !state.restart) return null;
    syncRepositioning();
    reassignTaker();
    if (!state.restart) return null;
    const restart = state.restart;
    restart.elapsedTicks += 1;
    if (restart.elapsedTicks >= Math.round(settings.takeTimeoutSeconds * settings.ticksPerSecond)) {
      const event = {
        type: 'free_kick_expired', tick: state.tick, restartId: restart.id,
        foulId: restart.foulId, teamId: restart.teamId, victimId: restart.victimId,
        spot: { ...restart.spot },
      };
      // Release only restart restrictions. Do not move or stop the live ball,
      // and do not record a free-kick attempt when nobody actually kicked.
      resetAll();
      rememberEvent(event);
      onFreeKickExpired?.(event);
      return null;
    }
    if (!restart.warningSent && restart.elapsedTicks >= Math.round(
      (settings.takeTimeoutSeconds - settings.takeWarningSeconds) * settings.ticksPerSecond,
    )) {
      restart.warningSent = true;
      announceTimeWarning(restart);
    }
    syncBlockedPlayers(state.restart);
    if(restart.rebuildWall){
      restart.rebuildWall=false;
      restart.retriedLayout=true;
      clearWall();
      clearRepositioning();
      restart.wallPlayerIds=arrangeWall(restart);
      arrangeGoalkeeper(restart);
      syncBlockedPlayers(restart, true);
    }
    syncWall();
    // Body contact is not a taken free kick and must not carry the still-active
    // exclusion circle, wall and mass lock along with a moving ball.
    keepBallAtSpot(restart);
    return state.restart;
  }

  function resetAll({ returnBallToField = false } = {}) {
    clearRepositioning();
    const restart = state.restart;
    if (restart && restart.stadium === getRoom()?.stadium) {
      if (returnBallToField) {
        setBall({
          x: restart.spot.x,
          y: restart.spot.y,
          xspeed: 0,
          yspeed: 0,
          xgravity: 0,
          ygravity: 0,
        });
      }
    }
    clearWall();
    clearBlockedPlayers();
    hideArea();
    state.restart = null;
    pendingBallRestore = null;
    restartPlayerInvMass?.end("freeKick");
  }

  function releasePlayer(playerId) {
    stopReposition(playerId);
    const wall = wallPlayers.get(playerId);
    wallPlayers.delete(playerId);
    if (wall && state.restart) state.restart.rebuildWall=true;
    if (wall) {
      const disc = getPlayerDisc(playerId);
      if (disc) getRoom()?.setPlayerDiscProperties?.(playerId, { invMass: wall.invMass, damping: wall.damping });
    }
    blockedPlayers.delete(playerId);
    if (state.restart?.takerId === playerId) {
      state.restart.takerId = null;
      state.restart.kickArmedAtTick = null;
    }
    if (state.restart?.victimId === playerId) reassignTaker(playerId);
  }

  function handlePlayerTeamChange(playerId) {
    stopReposition(playerId);
    const disc = getPlayerDisc(playerId);
    const wall = wallPlayers.get(playerId);
    wallPlayers.delete(playerId);
    if (wall && state.restart) state.restart.rebuildWall=true;
    if (disc && wall) {
      getRoom()?.setPlayerDiscProperties?.(playerId, { invMass: wall.invMass, damping: wall.damping });
    }
    blockedPlayers.delete(playerId);
    if (disc) {
      const current = Number(disc.cGroup) || 0;
      const next = current & ~settings.exclusionArea.blockedFlag;
      if (next !== current) getRoom()?.setPlayerDiscProperties?.(playerId, { cGroup: next });
    }
    if (state.restart?.takerId === playerId) {
      state.restart.takerId = null;
      state.restart.kickArmedAtTick = null;
    }
    if (state.restart?.victimId === playerId) reassignTaker(playerId);
  }

  return {
    TEAM,
    settings,
    state,
    handleFoul,
    replacePlayer(oldId, newId) {
      const player = getRoom()?.getPlayer?.(newId);
      const disc = player?.disc ?? getRoom()?.getPlayerDisc?.(newId);
      rebindPlayerMap(blockedPlayers, oldId, newId, player, disc);
      rebindPlayerMap(wallPlayers, oldId, newId, player, disc);
      rebindPlayerMap(repositioning, oldId, newId, player, disc);
      replacePlayerReferences(state.restart, oldId, newId);
    },
    handleGamePauseChange: (value) => { state.paused = Boolean(value); },
    handleGameTick,
    handleOperationReceived,
    handleKickAttempt,
    handlePlayerBallKick: (playerId) => finishKick(getPlayer(playerId)),
    handlePlayerLeave: (playerOrId) => releasePlayer(
      typeof playerOrId === "object" ? playerOrId?.id : playerOrId,
    ),
    handlePlayerTeamChange,
    isRestartActive: () => Boolean(state.restart),
    isRepositioning: id => repositioning.has(id),
    resetAll,
  };
}

module.exports = {
  TEAM,
  configureFreeKickStadium,
  createFreeKickSystem,
  distanceToRectangle,
  getFreeKickDiscId,
};
