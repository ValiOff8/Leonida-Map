export function getElement<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing interface element: ' + id);
  return node as T;
}

const paths = {
  compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M15.5 8.5l-2 5-5 2 2-5z',
  search: 'M20 20l-5-5 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0',
  panel: 'M3 5h18v14H3z M9 5v14',
  moon: 'M20.7 14.2A8.8 8.8 0 0 1 9.8 3.3a8.8 8.8 0 1 0 10.9 10.9z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  settings: 'M3 7h8m4 0h6M3 17h3m4 0h11M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M10 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14.3 10a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0',
  plus: 'M5 12h14m-7-7v14', minus: 'M5 12h14', close: 'M6 6l12 12M18 6L6 18',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  chevron: 'M9 5l7 7-7 7', check: 'M4 12l5 5L20 6',
  download: 'M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5',
  upload: 'M12 15V4m-4 4 4-4 4 4M4 15v5h16v-5',
  diamond: 'M12 3l9 9-9 9-9-9z M12 8l4 4-4 4-4-4z',
  shop: 'M3 10l2-6h14l2 6 M3 10c0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 M5 13v7h14v-7',
  flag: 'M5 21V4m0 1c6-5 8 4 14-1v9c-6 5-8-4-14 1',
  landmark: 'M3 10l9-6 9 6H3z M5 20h14M7 12v5m5-5v5m5-5v5',
  edit: 'M4 20l1-5L16 4l4 4L9 19z', move: 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3',
  trash: 'M4 6h16M9 6V3h6v3M6 7l1 14h10l1-14M10 10v7m4-7v7',
  route: 'M5 6h10a4 4 0 1 1 0 8H9a3 3 0 1 0 0 6h10 M5 4v4m14 10v4'
};

/** Create a monochrome interface icon that inherits its surrounding color. */
export function icon(name = 'pin') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', Object.hasOwn(paths, name) ? paths[name as keyof typeof paths] : paths.pin);
  svg.append(path);
  return svg;
}

/** Create a text-only DOM element for trusted layout and untrusted catalog text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Create a button with an optional decorative icon. */
export function button(label: string, className: string, action: () => void, glyph?: string) {
  const control = el('button', className);
  control.type = 'button';
  control.ariaLabel = label;
  if (glyph) control.append(icon(glyph));
  if (className === 'icon-button') control.title = label;
  else control.append(document.createTextNode(label));
  control.addEventListener('click', action);
  return control;
}

/** Map related categories to consistent colors and distinct cartographic symbols. */
export function appearance(group: string) {
  const key = group.toLowerCase();
  if (key === 'map areas') return { color: 'var(--accent)', glyph: 'fit' };
  if (key === 'personal pins') return { color: '#f1bd7f', glyph: 'pin' };
  if (key === 'collectibles') return { color: '#d8b8ee', glyph: 'diamond' };
  if (key === 'crime') return { color: '#e6a597', glyph: 'fit' };
  if (key === 'other discoveries') return { color: '#bad4a6', glyph: 'pin' };
  if (key === 'activities') return { color: '#f4bb83', glyph: 'flag' };
  if (key === 'places') return { color: '#9bd8c8', glyph: 'shop' };
  return { color: '#92bddb', glyph: 'landmark' };
}
