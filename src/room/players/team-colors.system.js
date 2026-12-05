const settings = require('../../../config/team-colors.json');

function avatarTextColor(colors, preferred = 0xffffff) {
  // Native clients expose one text colour for the whole kit. Maximize the
  // weakest contrast across its stripes, using linear-light sRGB luminance.
  const luminances = colors.filter(value => Number.isInteger(value) && value >= 0 && value <= 0xffffff)
    .map(value => {
      const channels = [16, 8, 0].map(shift => {
        const channel = ((value >>> shift) & 255) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    });
  if (!luminances.length) return preferred;
  const black = Math.min(...luminances.map(value => (value + 0.05) / 0.05));
  const white = Math.min(...luminances.map(value => 1.05 / (value + 0.05)));
  if (Math.abs(black - white) < 1e-9) return preferred === 0 ? 0 : 0xffffff;
  return black > white ? 0 : 0xffffff;
}

function normalizeKitName(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/ı/gu, 'i').replace(/[^a-z0-9]/gu, '');
}

function createTeamColorCatalog(config = settings) {
  const aliases = new Map();
  const groups = new Set(['original', 'solid', 'clubs', 'countries', 'superlig']);
  const invalid = id => { throw new Error(`invalid_team_colors_configuration: ${id}`); };
  const color = (value, id) => {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/iu.test(value)) invalid(id);
    return parseInt(value.slice(1), 16);
  };
  if (!Array.isArray(config?.presets)) invalid('presets');
  const presets = config.presets.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z0-9-]+$/u.test(entry.id) || !groups.has(entry.group)
      || !['tr', 'en'].every(language => typeof entry.name?.[language] === 'string' && entry.name[language].trim())
      || !Array.isArray(entry.aliases) || !entry.aliases.every(alias => typeof alias === 'string' && normalizeKitName(alias))
      || !Number.isInteger(entry.angle) || entry.angle < -180 || entry.angle > 180
      || !Array.isArray(entry.colors) || entry.colors.length < 1 || entry.colors.length > 3) invalid(entry?.id ?? 'preset');
    const colors = Object.freeze(entry.colors.map(value => color(value, entry.id)));
    const preset = Object.freeze({ id: entry.id, group: entry.group,
      name: Object.freeze({ ...entry.name }), angle: entry.angle,
      textColor: avatarTextColor(colors, color(entry.textColor, entry.id)), colors });
    for (const alias of new Set([entry.id, entry.name.tr, entry.name.en, ...entry.aliases].map(normalizeKitName))) {
      if (!alias || aliases.has(alias)) invalid(entry.id);
      aliases.set(alias, preset);
    }
    return preset;
  });
  if (!['red-default', 'blue-default'].every(id => presets.some(preset => preset.id === id && preset.group === 'original'))) invalid('original');
  return Object.freeze({ presets: Object.freeze(presets),
    find: value => aliases.get(normalizeKitName(value)) ?? null });
}

const catalog = createTeamColorCatalog();
// The native API stores 256 rotation steps; angleDeg rounds that value up.
// Compare the rendered angle, including negative/quantized custom angles.
const renderedAngle = preset => preset.nativeAngle ?? Math.ceil(Math.trunc(preset.angle * 256 / 360) * 360 / 256);
const sameColors = (first, second) => first && second && renderedAngle(first) === renderedAngle(second)
  && first.textColor === second.textColor && first.colors.length === second.colors.length
  && first.colors.every((color, index) => color === second.colors[index]);

function createTeamColorSystem({ getRoom, presets = catalog } = {}) {
  const selected = new Map();
  let currentRoom = null;
  function bindRoom() {
    const room = getRoom();
    if (room !== currentRoom) { currentRoom = room; selected.clear(); }
    return room;
  }
  function original(teamId) { return presets.find(teamId === 1 ? 'red-default' : 'blue-default'); }
  function get(teamId) { bindRoom(); return selected.get(teamId) ?? original(teamId); }
  function apply(teamId, preset) {
    if (![1, 2].includes(teamId) || !presets.presets.includes(preset)) throw new Error('invalid_team_colors_selection');
    const room = bindRoom();
    if (typeof room?.setTeamColors !== 'function') throw new Error('team_colors_unavailable');
    const previous = selected.get(teamId);
    if (sameColors(previous, preset)) { selected.set(teamId, preset); return false; }
    selected.set(teamId, preset);
    try { room.setTeamColors(teamId, preset.angle, preset.textColor, ...preset.colors); }
    catch (error) {
      if (previous) selected.set(teamId, previous); else selected.delete(teamId);
      throw error;
    }
    return true;
  }
  function handleTeamColorsChange(teamId, value) {
    if (![1, 2].includes(teamId) || !value || !Array.isArray(value.inner)
      || !Number.isFinite(value.angleDeg)) return;
    const room = bindRoom();
    const colors = { angle: value.angleDeg, nativeAngle: value.angleDeg,
      textColor: value.text, colors: Object.freeze([...value.inner]) };
    if (sameColors(selected.get(teamId), colors)) return;
    const selection = presets.presets.find(preset => sameColors(preset, colors))
      ?? Object.freeze({ ...colors, id: 'custom', name: null });
    selected.set(teamId, selection);
    const textColor = avatarTextColor(colors.colors, colors.textColor);
    if (textColor === colors.textColor || typeof room?.setTeamColors !== 'function') return;
    // Finish the incoming native operation before submitting its correction.
    // A newer kit, room replacement or finalization invalidates this callback.
    queueMicrotask(() => {
      if (getRoom() !== room || currentRoom !== room || selected.get(teamId) !== selection) return;
      const corrected = { ...colors, textColor };
      const next = presets.presets.find(preset => sameColors(preset, corrected))
        ?? Object.freeze({ ...corrected, id: 'custom', name: null });
      selected.set(teamId, next);
      try { room.setTeamColors(teamId, colors.angle, textColor, ...colors.colors); }
      catch { if (selected.get(teamId) === next) selected.set(teamId, selection); }
    });
  }
  return { catalog: presets, get, apply, original, handleTeamColorsChange,
    initialize() {
      if (typeof getRoom()?.setTeamColors !== 'function') return;
      selected.clear();
      apply(1, original(1)); apply(2, original(2));
    },
    reset() { const red = apply(1, original(1)), blue = apply(2, original(2)); return red || blue; },
    finalize() { selected.clear(); currentRoom = null; },
  };
}

module.exports = { normalizeKitName, createTeamColorCatalog, createTeamColorSystem, catalog, avatarTextColor };
