import type { Pin, Profile, View } from './types.js';

const key = 'leonida-map.profile';
const previousKey = 'leonida-atlas.profile';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPin(value: unknown): value is Pin {
  return isRecord(value) && isId(value.id) && typeof value.title === 'string' &&
    value.title.trim().length > 0 && value.title.length <= 200 &&
    typeof value.note === 'string' && value.note.length <= 4096 &&
    finite(value.x) && finite(value.y);
}

function parseView(value: unknown): View | null {
  if (value == null) return null;
  if (!isRecord(value) || !finite(value.x) || !finite(value.y) || !finite(value.zoom) ||
      (value.theme !== 'day' && value.theme !== 'night')) {
    throw new Error('The saved map view is invalid.');
  }
  const style = value.style ?? 'detail';
  if (style !== 'overview' && style !== 'detail') throw new Error('The saved map style is invalid.');
  return { x: value.x, y: value.y, zoom: value.zoom, theme: value.theme, style };
}

/** Validate a complete desktop or browser backup before replacing any personal data. */
export function parseBackup(text: string): Profile {
  const backup: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!isRecord(backup) || backup.version !== 1 || !isRecord(backup.state)) {
    throw new Error('Choose a version 1 Leonida-Map backup.');
  }
  const { foundIds, pins, view } = backup.state;
  if (!Array.isArray(foundIds) || !foundIds.every(isId) || new Set(foundIds).size !== foundIds.length ||
      !Array.isArray(pins) || !pins.every(isPin) || new Set(pins.map(pin => pin.id)).size !== pins.length) {
    throw new Error('The backup contains invalid or duplicate records.');
  }
  return {
    foundIds,
    pins: pins.map(({ id, title, note, x, y }) => ({ id, title, note, x, y })),
    view: parseView(view)
  };
}

/** Serialize the versioned format shared with the Windows desktop app. */
export function createBackup(state: Profile) {
  return JSON.stringify({ version: 1, state }, null, 2);
}

/** Read the profile for the current browser and origin. */
export function loadProfile(): Profile {
  const stored = localStorage.getItem(key) ?? localStorage.getItem(previousKey);
  return stored === null ? { foundIds: [], pins: [], view: null } : parseBackup(stored);
}

/** Write the entire profile with a single storage operation. */
export function saveProfile(state: Profile) {
  localStorage.setItem(key, createBackup(state));
  localStorage.removeItem(previousKey);
}

/** Read the current profile before applying a change. */
export function updateProfile(update: (state: Profile) => void) {
  const state = loadProfile();
  update(state);
  saveProfile(state);
}
