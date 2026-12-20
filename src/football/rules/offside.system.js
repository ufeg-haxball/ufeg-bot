const { sendThemed, teamKey: themeTeam } = require('../../i18n/message-theme');
const defaultConfig = require("../../../config/rules/offside.config");
const { normalizeLanguage, t } = require("../../i18n");
const { getPlayerDisplayName } = require('../../room/players/player-display-name');
const { createOffsideLineSystem } = require("./offside-line.system");
const { getFreeKickDiscId } = require("./free-kick.system");
const penaltyConfig = require("../../../config/rules/penalty.config");
const littleMatchConfig = require("../../../config/rules/little-match.config");

const TEAM = Object.freeze({ SPECTATORS: 0, RED: 1, BLUE: 2 });

function getPlayers(room) {
  if (Array.isArray(room?.players)) return room.players;
  return room?.getPlayerList?.() ?? [];
}

function getTeamId(player) {
  return typeof player?.team === "object" ? player.team?.id : player?.team;
}

function copyVector(vector) {
  return Number.isFinite(vector?.x) && Number.isFinite(vector?.y)
    ? { x: vector.x, y: vector.y }
    : null;
}

function oppositeTeam(teamId) {
  if (teamId === TEAM.RED) return TEAM.BLUE;
  if (teamId === TEAM.BLUE) return TEAM.RED;
  return null;
}

function createOffsideSystem({
  getRoom,
  getCurrentMapType,
  getPenaltySides,
  getSession = () => null,
  isWaiting = () => false,
  config = {},
  runAfterGameTick = (callback) => callback(),
  lineSystem,
  OperationType = {},
  restartPlayerInvMass,
  onOffside,
  onRestartReady = () => {},
  onRestartTaken = () => {},
  scheduleTimeout = setTimeout,
  cancelTimeout = clearTimeout,
} = {}) {
  if (typeof getRoom !== "function" || typeof getCurrentMapType !== "function") {
    throw new TypeError("getRoom ve getCurrentMapType gereklidir.");
  }

  const settings = {
    ...defaultConfig,
    ...config,
    line: { ...defaultConfig.line, ...config.line },
    restartArea: {
      ...defaultConfig.restartArea,
      ...config.restartArea,
    },
  };
  const lines = lineSystem ?? createOffsideLineSystem({
    getRoom,
    config: settings.line,
    runAfterGameTick,
  });
  const state = {
    active: false,
    reviewing: false,
    tick: 0,
    lastTouch: null,
    pendingPass: null,
    event: null,
  };
  const contactPlayers = new Set();
  const blockedPlayers = new Map();
  let generation = 0;
  let armedRestartPlayerId = null;
  let goalKickTakerId = null;
  let penaltyTakerId = null;
  let review = null;

  function isGamePaused(room) {
    return typeof room?.isGamePaused === 'function'
      ? room.isGamePaused() : room?.gameState?.pauseGameTickCounter === 120;
  }

  function setGamePaused(room, paused) {
    if (typeof room?.setGamePaused === 'function') room.setGamePaused(paused);
    // Hosted node-haxball rooms expose a toggle, not the sandbox's setter.
    // Never toggle an already matching state (or resume an admin's pause).
    else if (typeof room?.pauseGame === 'function' && isGamePaused(room) !== paused) room.pauseGame();
  }

  function releaseReviewPause(record) {
    if (record?.pausedByUs && getRoom() === record.room &&
      record.room?.stadium === record.stadium && record.room?.gameState === record.gameState) {
      record.pausedByUs = false;
      setGamePaused(record.room, false);
    }
  }

  function cancelReview() {
    const previous = review;
    review = null;
    state.reviewing = false;
    if (previous?.timer != null) cancelTimeout(previous.timer);
    releaseReviewPause(previous);
  }

  function enabled() {
    return settings.enabled
      && settings.trackedPhases.includes(getCurrentMapType());
  }

  function getPlayer(playerId) {
    return getRoom()?.getPlayer?.(playerId)
      ?? getPlayers(getRoom()).find((player) => player.id === playerId)
      ?? null;
  }

  function getPlayerDisc(player) {
    return player?.disc ?? getRoom()?.getPlayerDisc?.(player?.id) ?? null;
  }

  function getAreaDiscId() {
    return getFreeKickDiscId(getRoom()?.stadium, {
      exclusionArea: settings.restartArea,
    });
  }

  function setAreaDisc(properties) {
    if (!settings.restartArea.enabled) return false;
    if (state.event?.stadium && state.event.stadium !== getRoom()?.stadium) return false;
    const discId = state.event?.areaDiscId ?? getAreaDiscId();
    if (discId == null) return false;
    getRoom()?.setDiscProperties?.(discId, properties);
    return true;
  }

  function projectOutsideArea(player, event) {
    const disc = getPlayerDisc(player);
    if (!disc?.pos) return;
    const minimum = settings.restartArea.radius
      + Math.max(0, Number(disc.radius) || 0) + 0.5;
    let dx = disc.pos.x - event.restartPosition.x;
    let dy = disc.pos.y - event.restartPosition.y;
    let distance = Math.hypot(dx, dy);
    if (distance >= minimum) return;
    if (distance <= 0.000001) {
      dx = event.teamId === TEAM.RED ? -1 : 1;
      dy = 0;
      distance = 1;
    }
    getRoom()?.setPlayerDiscProperties?.(player.id, {
      x: event.restartPosition.x + (dx / distance) * minimum,
      y: event.restartPosition.y + (dy / distance) * minimum,
      xspeed: 0,
      yspeed: 0,
    });
  }

  function syncBlockedPlayers(event, projectExisting = false) {
    if (!settings.restartArea.enabled || !event) return;
    const present = new Set();
    for (const player of getPlayers(getRoom())) {
      if (getTeamId(player) !== event.teamId) continue;
      const disc = getPlayerDisc(player);
      if (!disc) continue;
      present.add(player.id);
      const newlyTracked = !blockedPlayers.has(player.id);
      if (newlyTracked) {
        blockedPlayers.set(player.id, { cGroup: Number(disc.cGroup) || 0 });
      }
      const nextGroup = (Number(disc.cGroup) || 0) | settings.restartArea.blockedFlag;
      if (Number(disc.cGroup) !== nextGroup) {
        getRoom()?.setPlayerDiscProperties?.(player.id, { cGroup: nextGroup });
      }
      if (newlyTracked || projectExisting) projectOutsideArea(player, event);
    }
    for (const [playerId, original] of blockedPlayers) {
      if (present.has(playerId)) continue;
      const disc = getPlayerDisc(getPlayer(playerId));
      if (disc) getRoom()?.setPlayerDiscProperties?.(playerId, { cGroup: original.cGroup });
      blockedPlayers.delete(playerId);
    }
  }

  function clearBlockedPlayers() {
    for (const [playerId, original] of blockedPlayers) {
      const disc = getPlayerDisc(getPlayer(playerId));
      if (disc) getRoom()?.setPlayerDiscProperties?.(playerId, { cGroup: original.cGroup });
    }
    blockedPlayers.clear();
  }

  function activateArea(event) {
    if (!settings.restartArea.enabled || event.areaDiscId == null) return false;
    setAreaDisc({
      x: event.restartPosition.x,
      y: event.restartPosition.y,
      xspeed: 0,
      yspeed: 0,
      xgravity: 0,
      ygravity: 0,
      radius: settings.restartArea.radius,
      invMass: 0,
      cMask: settings.restartArea.blockedFlag,
      cGroup: settings.restartArea.redFlag | settings.restartArea.blueFlag,
      color: -1,
      damping: 1,
    });
    // Pas fotografi geri yuklendikten sonra daha once katmana alinmis oyuncular
    // yeniden dairenin icinde kalabilir; aktivasyonda hepsini tekrar disari al.
    syncBlockedPlayers(event, true);
    return true;
  }

  function hideArea() {
    setAreaDisc({
      ...settings.restartArea.hiddenPosition,
      xspeed: 0,
      yspeed: 0,
      xgravity: 0,
      ygravity: 0,
      radius: 0,
      invMass: 0,
      cMask: settings.restartArea.blockedFlag,
      cGroup: settings.restartArea.redFlag | settings.restartArea.blueFlag,
      color: settings.restartArea.markerColor,
      damping: 1,
    });
  }

  function inBallRange(player) {
    const disc = getPlayerDisc(player);
    const ball = getRoom()?.getBall?.();
    if (!disc?.pos || !ball?.pos) return false;
    const range = (Number(disc.radius) || 0) + (Number(ball.radius) || 0)
      + settings.kickDistance;
    return Math.hypot(disc.pos.x - ball.pos.x, disc.pos.y - ball.pos.y) <= range;
  }

  const departed = new WeakSet();
  function captureSnapshot() {
    const room = getRoom();
    const players = new Map();
    for (const player of getPlayers(room)) {
      // Bench substitutes and players awaiting send-off removal are not
      // on-field defenders or receivers. Freeze this eligibility with the
      // pass, just like the players' positions.
      if (isWaiting(player.id)) continue;
      const disc = getPlayerDisc(player);
      const position = copyVector(disc?.pos);
      if (!position) continue;
      players.set(player.id, {
        id: player.id,
        teamId: getTeamId(player),
        position,
        velocity: copyVector(disc?.speed) ?? { x: 0, y: 0 },
      });
    }
    const ball = room?.getBall?.();
    return {
      tick: state.tick,
      players,
      ball: {
        position: copyVector(ball?.pos),
        velocity: copyVector(ball?.speed) ?? { x: 0, y: 0 },
      },
    };
  }

  function findLastDefender(snapshot, attackingTeamId) {
    const defendingTeamId = attackingTeamId === TEAM.RED ? TEAM.BLUE : TEAM.RED;
    const defenders = [...snapshot.players.values()].filter(
      (sample) => sample.teamId === defendingTeamId,
    );
    if (defenders.length === 0) return null;
    return defenders.reduce((extreme, sample) => {
      if (!extreme) return sample;
      if (attackingTeamId === TEAM.BLUE) {
        return sample.position.x < extreme.position.x ? sample : extreme;
      }
      return sample.position.x > extreme.position.x ? sample : extreme;
    }, null);
  }

  function isOffside(receiver, defender, attackingTeamId, ballPosition) {
    const direction = attackingTeamId === TEAM.RED ? 1 : -1;
    const tolerance=settings.positionTolerance+1e-9;
    if (receiver.position.x * direction <= 0) return false;
    if (ballPosition && (receiver.position.x - ballPosition.x) * direction <= tolerance) return false;
    const difference = receiver.position.x - defender.position.x;
    return attackingTeamId === TEAM.BLUE
      ? difference < -tolerance
      : difference > tolerance;
  }

  function announceOffside(event) {
    const room = getRoom();
    for (const recipient of getPlayers(room)) {
      const language = normalizeLanguage(getSession(recipient.id)?.language);
      const eventType = 'offside';
      if (eventType && sendThemed(room, recipient.id, language, eventType, { team: themeTeam(event.teamId) },
        t(language, "offside.called", { avatar: event.teamId === 1 ? '🔴' : '🔵', team: t(language, event.teamId === 1 ? 'flow.team.red' : 'flow.team.blue') }))) continue;
      room?.sendAnnouncement?.(
        t(language, "offside.called"),
        recipient.id,
        event.teamId === TEAM.RED ? 0xe74c3c : 0x3498db,
        "normal",
        2,
      );
    }
  }

  function restoreSnapshot(event) {
    const room = getRoom();
    const expectedGeneration = generation;
    const stadium = room?.stadium;
    runAfterGameTick(() => {
      if (generation !== expectedGeneration || getRoom() !== room
        || room?.stadium !== stadium || !state.active || state.event !== event) return;
      const delay = Math.max(0, Number(settings.reviewPauseMs) || 0);
      const record = {
        event, room, stadium, gameState: room?.gameState, timer: null,
        pausedByUs: delay > 0 && (typeof room.setGamePaused === 'function'
          || typeof room.pauseGame === 'function') && !isGamePaused(room),
      };
      review = record;
      if (record.pausedByUs) setGamePaused(room, true);
      for (const sample of event.snapshot.players.values()) {
        const player = getPlayer(sample.id);
        if (departed.has(sample) || !player || getTeamId(player) !== sample.teamId || isWaiting(sample.id)) continue;
        room.setPlayerDiscProperties?.(sample.id, {
          x: sample.position.x,
          y: sample.position.y,
          xspeed: 0,
          yspeed: 0,
        });
      }
      room.setDiscProperties?.(settings.ballDiscId, {
        x: (delay > 0 ? event.snapshot.ball.position : null)?.x ?? event.restartPosition.x,
        y: (delay > 0 ? event.snapshot.ball.position : null)?.y ?? event.restartPosition.y,
        xspeed: 0,
        yspeed: 0,
        xgravity: 0,
        ygravity: 0,
      });
      const redX = event.teamId === TEAM.RED
        ? event.receiverPositionAtPass.x : event.defenderPosition.x;
      const blueX = event.teamId === TEAM.BLUE
        ? event.receiverPositionAtPass.x : event.defenderPosition.x;
      lines.show({ redX, blueX });
      function ready() {
        if (review !== record || generation !== expectedGeneration || !state.active ||
          state.event !== event || getRoom() !== room || room.stadium !== stadium ||
          room.gameState !== record.gameState) return;
        record.timer = null;
        state.reviewing = false;
        room.setDiscProperties?.(settings.ballDiscId, {
          x: event.restartPosition.x, y: event.restartPosition.y,
          xspeed: 0, yspeed: 0, xgravity: 0, ygravity: 0,
        });
        restartPlayerInvMass?.begin("offside", getPlayers(room)
          .filter(player => [TEAM.RED, TEAM.BLUE].includes(getTeamId(player)))
          .map(player => player.id));
        activateArea(event);
        if (delay > 0) lines.hide();
        review = null;
        releaseReviewPause(record);
        onRestartReady(event);
      }
      if (delay > 0) {
        record.timer = scheduleTimeout(ready, delay);
        record.timer?.unref?.();
      } else ready();
    });
  }

  function callOffside(
    pass,
    receiverPlayer,
    receiverSample,
    defender,
    touchPosition,
  ) {
    // Keep the evidence at the pass-time location. Only the restart is moved
    // forward to the penalty-spot line when the offence is closer to a goal.
    const sides = getPenaltySides?.() ?? (getCurrentMapType() === "little_match"
      ? littleMatchConfig.penalty.sides : penaltyConfig.sides);
    const restartPosition = {
      x: Math.max(sides.left.ball.x, Math.min(sides.right.ball.x, receiverSample.position.x)),
      y: receiverSample.position.y,
    };
    const event = {
      teamId: pass.teamId,
      passerId: pass.passerId,
      receiverId: receiverPlayer.id,
      receiverName: getPlayerDisplayName(receiverPlayer, getSession(receiverPlayer.id)),
      defenderId: defender.id,
      snapshot: pass.snapshot,
      receiverPositionAtPass: { ...receiverSample.position },
      offsidePosition: { ...receiverSample.position },
      restartPosition,
      touchPosition: { ...touchPosition },
      defenderPosition: { ...defender.position },
      calledAtTick: state.tick,
      restartTeamId: oppositeTeam(pass.teamId),
      stadium: getRoom()?.stadium ?? null,
      areaDiscId: getAreaDiscId(),
    };
    state.active = true;
    state.reviewing = Number(settings.reviewPauseMs) > 0;
    state.pendingPass = null;
    state.event = event;
    // A pending advantage can replace this offside with the earlier foul.
    if (onOffside?.(event) === false) {
      if (state.event === event) clearActive();
      return null;
    }
    restoreSnapshot(event);

    announceOffside(event);
    return event;
  }

  function recordTouch(player, kind, opensPass) {
    if (!enabled() || state.active || isWaiting(player.id)) return null;
    const teamId = getTeamId(player);
    if (teamId !== TEAM.RED && teamId !== TEAM.BLUE) return null;
    const snapshot = captureSnapshot();
    state.lastTouch = {
      playerId: player.id,
      teamId,
      kind,
      snapshot,
    };

    const pass = state.pendingPass;
    if (pass && player.id !== pass.passerId) {
      state.pendingPass = null;
      if (pass.teamId === teamId) {
        const receiverSample = pass.snapshot.players.get(player.id);
        const receiverAtTouch = snapshot.players.get(player.id);
        const defender = findLastDefender(pass.snapshot, teamId);
        if (!pass.goalKickExempt && !pass.penaltyExempt && !departed.has(receiverSample) && receiverSample?.teamId === teamId && receiverAtTouch && defender
          && isOffside(receiverSample, defender, teamId, pass.snapshot.ball.position)) {
          return callOffside(
            pass,
            player,
            receiverSample,
            defender,
            receiverAtTouch.position,
          );
        }
      }
    }

    if (opensPass) {
      state.pendingPass = {
        passerId: player.id,
        teamId,
        snapshot,
        tick: state.tick,
        goalKickExempt: player.id === goalKickTakerId,
        penaltyExempt: player.id === penaltyTakerId,
      };
      if (kind === 'kick' || player.id !== goalKickTakerId) goalKickTakerId = null;
      if (kind === 'kick' || player.id !== penaltyTakerId) penaltyTakerId = null;
    }
    return null;
  }

  function clearActive() {
    armedRestartPlayerId = null;
    generation += 1;
    clearBlockedPlayers();
    hideArea();
    state.active = false;
    state.event = null;
    state.pendingPass = null;
    contactPlayers.clear();
    lines.hide();
    restartPlayerInvMass?.end("offside");
    cancelReview();
  }

  function handlePlayerBallKick(playerId) {
    if (!enabled() || isWaiting(playerId)) return null;
    const player = getPlayer(playerId);
    if (!player) return null;
    if (state.active) {
      if (state.reviewing) return state.event;
      if (state.event?.receiverId === playerId
        && state.event.calledAtTick === state.tick) return state.event;
      if (getTeamId(player) !== state.event?.restartTeamId) return state.event;
      if (!inBallRange(player)) return state.event;
      onRestartTaken({ takerId: playerId });
      clearActive();
      // The restart kick is a new ordinary pass; freeze its positions below.
    }
    if (!inBallRange(player)) return null;
    contactPlayers.add(playerId);
    return recordTouch(player, "kick", true);
  }

  function handleCollisionDiscVsDisc(discId1, playerId1, discId2, playerId2) {
    if (!enabled() || state.active) return null;
    const playerId = discId1 === settings.ballDiscId && playerId1 == null
      ? playerId2
      : discId2 === settings.ballDiscId && playerId2 == null ? playerId1 : null;
    if (playerId == null || contactPlayers.has(playerId)) return null;
    const player = getPlayer(playerId);
    if (!player) return null;
    contactPlayers.add(playerId);
    return recordTouch(player, "contact", true);
  }

  function handleGameTick() {
    state.tick += 1;
    if (!enabled()) return;
    if (state.active) {
      if (!state.reviewing) syncBlockedPlayers(state.event);
      return;
    }
    const room = getRoom();
    const ball = room?.getBall?.();
    const contactsNow = new Set();
    if (ball?.pos) {
      for (const player of getPlayers(room)) {
        if (isWaiting(player.id)) continue;
        const teamId = getTeamId(player);
        if (teamId !== TEAM.RED && teamId !== TEAM.BLUE) continue;
        const disc = getPlayerDisc(player);
        if (!disc?.pos) continue;
        const range = (Number(disc.radius) || 0) + (Number(ball.radius) || 0)
          + settings.touchTolerance;
        if (Math.hypot(disc.pos.x - ball.pos.x, disc.pos.y - ball.pos.y) > range) continue;
        contactsNow.add(player.id);
        if (!contactPlayers.has(player.id)) recordTouch(player, "contact", true);
      }
    }
    contactPlayers.clear();
    for (const playerId of contactsNow) contactPlayers.add(playerId);
  }

  function resetAll() {
    goalKickTakerId = null;
    penaltyTakerId = null;
    armedRestartPlayerId = null;
    generation += 1;
    clearBlockedPlayers();
    hideArea();
    state.active = false;
    state.lastTouch = null;
    state.pendingPass = null;
    state.event = null;
    contactPlayers.clear();
    lines.hide();
    restartPlayerInvMass?.end("offside");
    cancelReview();
  }

  function handlePlayerLeave(playerOrId) {
    const playerId = typeof playerOrId === "object" ? playerOrId?.id : playerOrId;
    for (const ref of [state.pendingPass,state.event]) {
      const sample=ref?.snapshot.players.get(playerId);
      if(sample) departed.add(sample);
    }
    contactPlayers.delete(playerId);
    blockedPlayers.delete(playerId);
    // Offside is judged from the pass-time snapshot, even if its passer leaves.
  }

  function handlePlayerTeamChange(playerId) {
    handlePlayerLeave(playerId);
    const disc = getPlayerDisc(getPlayer(playerId));
    if (disc) {
      const currentGroup = Number(disc.cGroup) || 0;
      const nextGroup = currentGroup & ~settings.restartArea.blockedFlag;
      if (nextGroup !== currentGroup) {
        getRoom()?.setPlayerDiscProperties?.(playerId, { cGroup: nextGroup });
      }
    }
    contactPlayers.delete(playerId);
    // A replacement was absent from the pass snapshot and is therefore
    // exempt for that pass. Do not discard everyone else's offside evidence.
  }

  return {
    TEAM,
    lines,
    settings,
    state,
    captureSnapshot,
    isCandidate(id) {
      const pass=state.pendingPass;
      if(!pass || pass.passerId===id || pass.goalKickExempt || pass.penaltyExempt) return false;
      const p=pass.snapshot.players.get(id), d=findLastDefender(pass.snapshot,pass.teamId);
      return Boolean(d && p?.teamId===pass.teamId && !departed.has(p) && isOffside(p,d,pass.teamId,pass.snapshot.ball.position));
    },
    replacePlayer(oldId, newId) {
      const { rebindPlayerMap, replaceSetValue, replacePlayerReferences } = require('../../room/players/player-transfer');
      const player = getPlayer(newId);
      rebindPlayerMap(blockedPlayers, oldId, newId, player, getPlayerDisc(player));
      replaceSetValue(contactPlayers, oldId, newId);
      for (const value of [state.lastTouch, state.pendingPass, state.event]) replacePlayerReferences(value, oldId, newId);
      if (armedRestartPlayerId === oldId) armedRestartPlayerId = newId;
      if (goalKickTakerId === oldId) goalKickTakerId = newId;
      if (penaltyTakerId === oldId) penaltyTakerId = newId;
    },
    clearActive,
    handleCollisionDiscVsDisc,
    handleGameTick,
    handlePlayerBallKick,
    handleOperationReceived: (type, message) => {
      if (state.reviewing) {
        if (OperationType.PauseResumeGame !== undefined && type === OperationType.PauseResumeGame
          && message?.paused === false) return false;
        if (OperationType.SendInput !== undefined && type === OperationType.SendInput) {
          message.input = Number(message.input) & ~16;
        }
        return true;
      }
      if (OperationType.SendInput !== undefined && type === OperationType.SendInput
        && state.active && (Number(message?.input) & 16)) {
        const player = getPlayer(message?.byId);
        if (getTeamId(player) === state.event?.restartTeamId && inBallRange(player)) {
          armedRestartPlayerId = player.id;
        }
      }
      return true;
    },
    handlePlayerLeave,
    handlePlayerTeamChange,
    handleGamePauseChange: (paused, byId) => {
      // A later explicit admin pause is not ours to release automatically.
      if (review && paused && Number(byId) > 0) review.pausedByUs = false;
    },
    handleGoalKickTaken: playerId => { goalKickTakerId = playerId; },
    handlePenaltyTaken: playerId => {
      clearActive();
      goalKickTakerId = null;
      penaltyTakerId = playerId;
    },
    handlePenaltyShotReleased: event => {
      // An automatic release has no native kick callback to consume the
      // exemption. Keep the already launched pass exempt, not future touches.
      if (event?.automatic && penaltyTakerId === event.playerId) penaltyTakerId = null;
    },
    resetAll,
  };
}

module.exports = {
  TEAM,
  createOffsideSystem,
};
