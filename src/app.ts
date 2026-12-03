import { loadNamedPlaces } from './basemap.js';
import { resultText as text } from './result-text.js';
import { LeonidaMap } from './map.js';
import { Explorer } from './explorer.js';
import { createBackup, loadProfile, parseBackup, saveProfile, updateProfile } from './profile.js';
import { appearance, button, el, getElement as $, icon } from './ui.js';
import type { MapPoint, Attribution, Catalog, MapStyle, Pin, Position, Profile, Theme } from './types.js';

let map: LeonidaMap;
let explorer: Explorer;
let selected: MapPoint | null = null;
let draft: Pick<Pin, 'id' | 'x' | 'y'> | null = null;
let placement: { point: MapPoint | null } | null = null;
let restoring = false;
let ready = false;
let toastTimer: number | undefined;
let lastView = '';
let pendingBackup: Profile | null = null;

function notice(message: string) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('notice').hidden = true; }, 4500);
}

function sidebar(show: boolean) {
  $('sidebar').hidden = !show;
  $('expand').hidden = show;
}

function closeDetails() {
  selected = null;
  map?.select(null);
  $('detail').hidden = true;
}

function cancelPlacement() {
  placement = null;
  $('placement').hidden = true;
  $('map').classList.remove('placing');
}

function startPlacement(point: MapPoint | null = null) {
  closeDetails();
  map.stopSearchFit();
  placement = { point };
  $('placement-label').textContent = point ? 'Choose a new position' : 'Choose a pin location';
  $('placement').hidden = false;
  $('map').classList.add('placing');
  if (matchMedia('(max-width: 590px)').matches) sidebar(false);
  $('place-center').focus();
}

function openPin(point: Position & Partial<Pin>, isExisting = false) {
  cancelPlacement();
  const id = point.id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  draft = { id, x: point.x, y: point.y };
  const form = $<HTMLFormElement>('pin-form');
  form.reset();
  $('pin-error').hidden = true;
  $('pin-heading').textContent = isExisting ? 'Edit pin' : 'Add pin';
  $<HTMLInputElement>('pin-title').value = point.title || '';
  $<HTMLInputElement>('pin-title').setCustomValidity('');
  $<HTMLTextAreaElement>('pin-note').value = point.note || '';
  $<HTMLDialogElement>('pin-dialog').showModal();
  $<HTMLInputElement>('pin-title').focus();
}

function savePin(stored: Pin) {
  if (!changeProfile(state => {
    state.pins = state.pins.filter(pin => pin.id !== stored.id);
    state.pins.push(stored);
  })) return false;
  const decorated = explorer.asPoint(stored);
  explorer.pins.set(stored.id, decorated);
  explorer.refresh();
  if (!map.points.includes(decorated)) {
    explorer.pinsOnly = true;
    explorer.clearSearch();
    explorer.refresh();
  }
  showDetails(decorated);
  return true;
}

function place(position: Position) {
  const moving = placement?.point;
  cancelPlacement();
  if (moving) {
    if (savePin({ id: moving.id, title: moving.title, note: moving.note ?? '', ...position })) {
      notice('Pin moved.');
    }
  } else {
    openPin(position);
  }
}

function showDetails(point: MapPoint, focus = false) {
  cancelPlacement();
  selected = point;
  const card = $('detail');
  card.ariaLabel = text.details;
  card.replaceChildren();
  const style = appearance(point.group);
  const top = el('div', 'detail-top');
  const badge = el('span', 'detail-icon');
  badge.style.setProperty('--group-color', style.color);
  badge.append(icon(style.glyph));
  const label = point.label + (point.boundary?.approximate ? ' · ' + text.estimated : '');
  top.append(badge, el('span', '', label), button(text.close, 'icon-button', closeDetails, 'close'));
  card.append(top, el('h2', '', point.title));
  if (point.area) card.append(el('p', 'detail-area', point.area));
  if (point.description) card.append(el('p', '', point.description));
  if (point.personal && point.note) card.append(el('p', '', point.note));
  const actions = el('div', 'detail-actions');
  if (point.personal) {
    actions.append(button(text.edit, 'action', () => openPin(point, true), 'edit'));
    actions.append(button(text.move, 'action', () => startPlacement(point), 'move'));
    actions.append(button(text.remove, 'action danger', () => confirmDelete(point, actions), 'trash'));
  } else if (point.trackable) {
    const found = explorer.found.has(point.id);
    const toggle = button(found ? text.found : text.markFound, found ? 'action' : 'action primary', () => {
      if (!changeProfile(state => {
        const ids = new Set(state.foundIds);
        if (found) ids.delete(point.id);
        else ids.add(point.id);
        state.foundIds = [...ids];
      })) return;
      if (found) explorer.found.delete(point.id);
      else explorer.found.add(point.id);
      explorer.refresh();
      if (selected) {
        showDetails(point);
        $('detail').querySelector<HTMLButtonElement>('.detail-actions button')?.focus({ preventScroll: true });
      }
    }, 'check');
    toggle.setAttribute('aria-pressed', String(found));
    actions.append(toggle);
  }
  if (actions.childElementCount) card.append(actions);
  card.hidden = false;
  map.select(point, focus);
}

function confirmDelete(point: MapPoint, actions: HTMLElement) {
  actions.replaceChildren();
  actions.append(button(text.cancel, 'action', () => showDetails(point)));
  const remove = button(text.deletePin, 'action danger', () => {
    if (!changeProfile(state => { state.pins = state.pins.filter(pin => pin.id !== point.id); })) return;
    explorer.pins.delete(point.id);
    closeDetails();
    explorer.refresh();
    notice('Pin deleted.');
  }, 'trash');
  actions.append(remove);
  actions.querySelector('button')?.focus();
}

function selectResult(point: MapPoint) {
  if (point.boundary) {
    explorer.clearSearch();
    explorer.refresh();
  }
  if (matchMedia('(max-width: 590px)').matches) sidebar(false);
  showDetails(point, true);
  $('detail').querySelector<HTMLButtonElement>('.detail-actions button, .detail-top button')?.focus({ preventScroll: true });
}

function frameResults() {
  closeDetails();
  if (matchMedia('(max-width: 590px)').matches) {
    sidebar(false);
    $('expand').focus({ preventScroll: true });
  }
  map.fitSearchResults();
}

function showSource(source: Attribution) {
  const link = (label: string, url: string) => {
    const a = el('a', '', label);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  };
  const byline = el('p');
  byline.append(link(source.name, source.url), document.createTextNode(' · ' + source.author));
  const terms = el('p');
  const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(source.date + 'T12:00:00Z'));
  terms.append(link(source.license, source.licenseUrl), document.createTextNode(' · Snapshot ' + date));
  terms.title = 'Source revision ' + source.revision;
  const engine = el('p');
  engine.append(link('Leaflet', 'https://leafletjs.com/'), ' · BSD 2-Clause');
  const license = el('p');
  license.append(link('Bundled map license', './assets/Open-GTA-6-Map-LICENSE.txt'));
  $('source').replaceChildren(byline, terms, el('p', '', source.changes), engine, license);
  $('credits').textContent = source.name + ' · ' + source.license;
}

async function setAppearance(theme: Theme | undefined, style: MapStyle | undefined, persist: boolean) {
  const currentTheme = theme === 'day' ? 'day' : 'night';
  const currentStyle = style === 'detail' ? 'detail' : 'overview';
  document.body.dataset.theme = currentTheme;
  $<HTMLInputElement>('night-mode').checked = currentTheme === 'night';
  $<HTMLInputElement>('map-style').checked = currentStyle === 'detail';
  const switching = map.setAppearance(currentTheme, currentStyle);
  if (persist) saveView();
  await switching;
}

function saveView() {
  if (!ready || restoring) return;
  const view = map.view();
  const signature = JSON.stringify(view);
  if (signature === lastView) return;
  if (changeProfile(state => { state.view = view; })) lastView = signature;
}

async function applyState(state: Profile) {
  restoring = true;
  try {
    cancelPlacement();
    closeDetails();
    explorer.setState(state.foundIds, state.pins);
    map.restore(state.view);
    await setAppearance(state.view?.theme, state.view?.style, false);
    lastView = JSON.stringify(map.view());
  } finally {
    restoring = false;
  }
}

function showError(error: unknown) {
  console.error(error);
  $('map-status').textContent = 'The map could not be loaded. Reload the page to try again.';
  $('map-status').hidden = false;
}

function reportStorageError(error: unknown) {
  console.error(error);
  const message = 'Personal data could not be saved or loaded. Check browser storage or restore a backup.';
  $('profile-status').textContent = 'Personal storage is currently unavailable.';
  $('profile-status').hidden = false;
  const inlineError = document.querySelector<HTMLElement>('dialog[open] .form-error');
  if (inlineError) {
    inlineError.textContent = message;
    inlineError.hidden = false;
  } else {
    notice(message);
  }
}

function changeProfile(update: (state: Profile) => void) {
  try {
    updateProfile(update);
    $('profile-status').hidden = true;
    return true;
  } catch (error) {
    reportStorageError(error);
    return false;
  }
}

function exportBackup() {
  try {
    const profile = loadProfile();
    profile.view = map.view();
    const url = URL.createObjectURL(new Blob([createBackup(profile)], { type: 'application/json' }));
    const anchor = el('a');
    anchor.href = url;
    anchor.download = 'leonida-map-' + new Date().toISOString().slice(0, 10) + '.json';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    reportStorageError(error);
  }
}

function restoreBackup() {
  if (!pendingBackup) return;
  const state = pendingBackup;
  try {
    saveProfile(state);
  } catch (error) {
    reportStorageError(error);
    return;
  }
  $('profile-status').hidden = true;
  $<HTMLDialogElement>('restore-dialog').close();
  applyState(state).then(() => notice('Backup restored.')).catch(showError);
}

function wireControls() {
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((node) => node.replaceWith(icon(node.dataset.icon)));
  $('collapse').onclick = () => { sidebar(false); $('expand').focus(); };
  $('expand').onclick = () => { sidebar(true); $<HTMLInputElement>('search').focus(); };
  $('zoom-in').onclick = () => map.leaflet.zoomIn();
  $('zoom-out').onclick = () => map.leaflet.zoomOut();
  $('fit').onclick = () => { closeDetails(); map.fit(); };
  const styleSwitch = $<HTMLInputElement>('map-style');
  const nightSwitch = $<HTMLInputElement>('night-mode');
  styleSwitch.onchange = nightSwitch.onchange = () => {
    const theme = nightSwitch.checked ? 'night' : 'day';
    const style = styleSwitch.checked ? 'detail' : 'overview';
    setAppearance(theme, style, true).catch(showError);
  };
  $('quick-add').onclick = () => startPlacement();
  $('cancel-place').onclick = cancelPlacement;
  $('place-center').onclick = () => place(map.position());
  $('open-tools').onclick = $('credits').onclick = () => {
    $<HTMLDialogElement>('tools-dialog').showModal();
  };
  document.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', () => node.closest('dialog')?.close()));
  $('export').onclick = () => {
    $<HTMLDialogElement>('tools-dialog').close();
    exportBackup();
  };
  const fileInput = $<HTMLInputElement>('backup-file');
  $('import').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('The backup is larger than 16 MB.');
      pendingBackup = parseBackup(await file.text());
      $<HTMLDialogElement>('tools-dialog').close();
      $('restore-error').hidden = true;
      $<HTMLDialogElement>('restore-dialog').showModal();
    } catch (error) {
      $('profile-status').hidden = false;
      $('profile-status').textContent = error instanceof SyntaxError ? 'The file does not contain valid JSON.'
        : error instanceof Error ? error.message : 'The backup could not be read.';
    }
  };
  $('confirm-restore').onclick = restoreBackup;
  $<HTMLDialogElement>('restore-dialog').onclose = () => { pendingBackup = null; };
  $<HTMLInputElement>('pin-title').oninput = () => $<HTMLInputElement>('pin-title').setCustomValidity('');
  $<HTMLFormElement>('pin-form').onsubmit = (event) => {
    event.preventDefault();
    const title = $<HTMLInputElement>('pin-title').value.trim();
    if (!title) {
      $<HTMLInputElement>('pin-title').setCustomValidity('Enter a title.');
      $<HTMLInputElement>('pin-title').reportValidity();
      return;
    }
    const note = $<HTMLTextAreaElement>('pin-note').value.trim();
    if (draft && savePin({ ...draft, title, note })) $<HTMLDialogElement>('pin-dialog').close();
  };
  document.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      sidebar(true);
      $<HTMLInputElement>('search').focus();
      $<HTMLInputElement>('search').select();
    }
    if (event.key === 'Escape') {
      if (placement) cancelPlacement();
      else if (selected) closeDetails();
      else if ($<HTMLInputElement>('search').value || explorer?.cluster) {
        explorer.clearSearch();
        explorer.refresh();
      }
    }
  });
}

async function loadCatalog(): Promise<Catalog> {
  const response = await fetch(new URL('./assets/catalog.json', import.meta.url));
  if (!response.ok) throw new Error('Catalog HTTP ' + response.status);
  return response.json();
}

/** Start the map and restore personal progress from the browser. */
async function start() {
  if (matchMedia('(max-width: 590px)').matches) sidebar(false);
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $('shortcut').textContent = '⌘ F';
  map = new LeonidaMap({
    selected: (point) => {
      if (matchMedia('(max-width: 590px)').matches) sidebar(false);
      showDetails(point);
    },
    viewChanged: saveView,
    isPlacing: () => !!placement,
    clicked: (position) => { if (placement) place(position); else closeDetails(); },
    rightClicked: (position) => {
      if (!ready) return;
      if (placement) place(position);
      else openPin(position);
    },
    clusterOpening: () => {
      closeDetails();
      if (matchMedia('(max-width: 590px)').matches) sidebar(false);
    },
    clusterSelected: (points) => { sidebar(true); closeDetails(); explorer.showCluster(points); }
  });
  const [catalog, namedPlaces] = await Promise.all([
    loadCatalog(), loadNamedPlaces(), setAppearance('night', 'overview', false)
  ]);
  showSource(catalog.source);
  explorer = new Explorer(catalog, namedPlaces, (points, found, searchKey) => {
    const current = selected;
    if (current && !current.boundary && ((searchKey && searchKey !== map.searchKey) ||
      !points.some(point => point.id === current.id && !!point.personal === !!current.personal))) {
      closeDetails();
    } else if (current?.boundary && searchKey) {
      closeDetails();
    }
    map.setPoints(points, found, searchKey);
  }, selectResult, frameResults);
  wireControls();
  try {
    await applyState(loadProfile());
  } catch (error) {
    explorer.refresh();
    reportStorageError(error);
  }
  ready = true;
  $('map-status').hidden = true;
}

start().then(() => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline caching is unavailable.', error));
  }
}).catch(showError);
