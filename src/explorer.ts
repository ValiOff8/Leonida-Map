import { appearance, button, el, getElement as byId, icon } from './ui.js';
import { resultText } from './result-text.js';
import { matchesSearch, normalize, searchFields } from './search.js';
import type { MapPoint, Catalog, Category, NamedPlace, Pin } from './types.js';

interface FilterCategory extends Category {
  total: number;
}

const count = (number: number) => number.toLocaleString('en');

/** Coordinate category filters, full-text search, nearby results and personal progress. */
export class Explorer {
  readonly places = new Map<string, MapPoint>();
  found = new Set<string>();
  pins = new Map<string, MapPoint>();
  pinsOnly = false;
  cluster: MapPoint[] | null = null;
  private readonly namedPlaces: MapPoint[];
  private readonly categories: Map<string, FilterCategory>;
  private readonly groups = new Map<string, FilterCategory[]>();
  private enabled: Set<string>;
  private readonly expanded = new Set<string>();
  private limit = 50;
  private frameOnEnter = false;
  private enterResult: MapPoint | null = null;

  /** Index map names and catalog entries, then connect sidebar controls to the map. */
  constructor(
    catalog: Catalog,
    namedPlaces: NamedPlace[],
    private readonly onPoints: (points: MapPoint[], found: Set<string>, searchKey: string) => void,
    private readonly onSelect: (point: MapPoint) => void,
    private readonly onFrameResults: () => void
  ) {
    const labels = { city: 'City', region: 'Region', local: 'District', route: 'Route' };
    this.namedPlaces = namedPlaces.map(place => ({
      ...place, id: place.name, title: place.name, group: 'Map areas', label: labels[place.kind],
      ...searchFields(place.name, labels[place.kind])
    }));
    this.categories = new Map(catalog.categories.map(category => [category.id, { ...category, total: 0 }]));
    for (const item of catalog.locations) {
      const category = this.categories.get(item.category);
      if (!category) continue;
      const point = {
        ...item, group: category.group, label: category.label, trackable: category.trackable,
        ...searchFields(item.title, item.area, category.label, category.group, item.category, item.description)
      };
      this.places.set(point.id, point);
      category.total++;
    }
    for (const category of this.categories.values()) {
      if (!category.total) continue;
      const categories = this.groups.get(category.group) ?? [];
      categories.push(category);
      this.groups.set(category.group, categories);
    }
    this.enabled = new Set([...this.categories.values()].filter(category => category.total).map(category => category.id));
    byId<HTMLInputElement>('open-only').addEventListener('change', () => this.refresh());
    byId('show-pins').addEventListener('click', () => {
      this.pinsOnly = !this.pinsOnly;
      this.clearSearch();
      this.refresh();
    });
    const search = byId<HTMLInputElement>('search');
    search.addEventListener('input', () => {
      this.limit = 50;
      this.cluster = null;
      byId('side-content').scrollTop = 0;
      this.refresh();
    });
    search.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || !search.value.trim()) return;
      if (this.frameOnEnter) {
        event.preventDefault();
        this.showSearchOverview();
      } else if (this.enterResult) {
        event.preventDefault();
        this.onSelect(this.enterResult);
      }
    });
  }

  /** Replace personal records after a load or restore. */
  setState(foundIds: string[], pins: Pin[]) {
    this.found = new Set(foundIds);
    this.pins = new Map(pins.map((pin) => [pin.id, this.asPoint(pin)]));
    this.refresh();
  }

  /** Decorate a persisted pin with the fields shared by catalog search results. */
  asPoint(pin: Pin): MapPoint {
    return { ...pin, personal: true, group: 'Personal pins', label: 'Personal pin',
      ...searchFields(pin.title, pin.note) };
  }

  /** Remove the temporary search and cluster selection. */
  clearSearch() {
    byId<HTMLInputElement>('search').value = '';
    this.cluster = null;
    this.limit = 50;
  }

  /** List overlapping markers that cannot be separated by zooming in further. */
  showCluster(points: MapPoint[]) {
    this.limit = 50;
    this.cluster = points;
    this.refresh();
  }

  /** Return from a cluster or a manually moved view to the full set of search matches. */
  showSearchOverview() {
    if (this.cluster) {
      this.cluster = null;
      this.refresh();
    }
    this.onFrameResults();
  }

  /** Rebuild the sidebar and the filtered point set while retaining keyboard focus. */
  refresh() {
    const input = byId<HTMLInputElement>('search');
    const phrase = normalize(input.value);
    const searching = Boolean(phrase);
    byId<HTMLInputElement>('open-only').disabled = this.pinsOnly;
    const onlyOpen = byId<HTMLInputElement>('open-only').checked;
    const active = document.activeElement;
    const region = byId('side-content');
    const focusId = active && region.contains(active) ? active.id : '';
    const scroll = region.scrollTop;
    const progress = new Map<string, number>();
    let totalFound = 0;
    for (const id of this.found) {
      const item = this.places.get(id);
      if (!item?.trackable || !item.category) continue;
      progress.set(item.category, (progress.get(item.category) || 0) + 1);
      totalFound++;
    }
    const total = [...this.categories.values()].reduce((sum, c) => sum + (c.trackable ? c.total : 0), 0);
    byId('progress-count').textContent = count(totalFound) + ' / ' + count(total);
    byId<HTMLProgressElement>('progress').max = total || 1;
    byId<HTMLProgressElement>('progress').value = totalFound;
    byId('pin-count').textContent = count(this.pins.size);
    byId('show-pins').setAttribute('aria-pressed', String(this.pinsOnly));
    byId('shortcut').hidden = !!input.value;

    let available: MapPoint[] = [];
    if (!this.pinsOnly) {
      for (const point of this.places.values()) {
        if (onlyOpen && (!point.trackable || this.found.has(point.id))) continue;
        if (!point.category || !this.enabled.has(point.category)) continue;
        available.push(point);
      }
    }
    if (this.pinsOnly || !onlyOpen) available.push(...this.pins.values());
    let result = available;
    if (searching) {
      const candidates = this.pinsOnly ? available : [...available, ...this.namedPlaces];
      const rank = (p: MapPoint) => {
        if (p.searchTitle === phrase) return 0;
        return p.searchTitle.startsWith(phrase) ? 1 : 2;
      };
      const terms = phrase.split(' ');
      result = candidates.filter(p => matchesSearch(p, terms));
      result.sort((a, b) => rank(a) - rank(b) || Number(!!b.boundary) - Number(!!a.boundary)
        || a.title.localeCompare(b.title, 'en'));
      available = result.filter((p) => !p.boundary);
    }
    this.enterResult = searching ? result[0] ?? null : null;
    const exactArea = this.enterResult?.boundary && this.enterResult.searchTitle === phrase;
    this.frameOnEnter = searching && result.length > 1 && available.length > 0 && !exactArea;
    if (this.cluster) {
      const visible = new Set(result);
      result = this.cluster.filter((p) => visible.has(p));
    }
    this.onPoints(available, this.found, phrase);
    region.replaceChildren();
    if (searching || this.pinsOnly || this.cluster) {
      this.renderList(region, result, searching);
    } else {
      this.renderCategories(region, progress);
    }
    region.scrollTop = scroll;
    if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  }

  /** Draw a collapsible category index and shortcuts to frequently used areas. */
  renderCategories(region: HTMLElement, progress: Map<string, number>) {
    const heading = el('div', 'list-heading');
    heading.append(el('h3', '', 'Map layers'));
    const all = [...this.categories.values()].filter((c) => c.total > 0);
    const allEnabled = this.enabled.size === all.length;
    heading.append(button(allEnabled ? 'Hide all' : 'Show all', 'text-button', () => {
      this.enabled = allEnabled ? new Set() : new Set(all.map((c) => c.id));
      this.refresh();
    }));
    region.append(heading);
    for (const [group, categories] of this.groups) {
      const style = appearance(group);
      const box = el('section', 'group');
      box.style.setProperty('--group-color', style.color);
      const row = el('div', 'group-row');
      const trigger = el('button', 'group-head');
      trigger.id = 'group-' + group;
      trigger.type = 'button';
      const expanded = this.expanded.has(group);
      trigger.setAttribute('aria-expanded', String(expanded));
      const badge = el('span', 'group-icon');
      badge.append(icon(style.glyph));
      const arrow = el('span', 'chevron');
      arrow.append(icon('chevron'));
      trigger.append(badge, el('span', '', group), arrow);
      trigger.addEventListener('click', () => {
        if (expanded) this.expanded.delete(group);
        else this.expanded.add(group);
        this.refresh();
      });
      const toggle = el('input', 'group-toggle');
      toggle.id = 'toggle-' + group;
      toggle.type = 'checkbox';
      toggle.ariaLabel = 'Show ' + group + ' on the map';
      toggle.title = toggle.ariaLabel;
      toggle.checked = categories.every((c) => this.enabled.has(c.id));
      toggle.indeterminate = !toggle.checked && categories.some((c) => this.enabled.has(c.id));
      toggle.addEventListener('change', () => {
        for (const c of categories) {
          if (toggle.checked) this.enabled.add(c.id);
          else this.enabled.delete(c.id);
        }
        this.refresh();
      });
      row.append(trigger, toggle);
      box.append(row);
      if (expanded) {
        for (const c of categories) box.append(this.categoryRow(c, progress.get(c.id) || 0));
      }
      region.append(box);
    }
    const places = ['Vice City', 'Port Gellhorn', 'Maroon Key', 'Abismo Key'];
    const shortcuts = places.filter((name) => this.placesByArea(name));
    if (!shortcuts.length) return;
    const section = el('div', 'area-shortcuts');
    section.append(el('h3', '', 'Explore areas'));
    const links = el('div', 'area-buttons');
    for (const name of shortcuts) {
      links.append(button(name, 'area-button', () => {
        const search = byId<HTMLInputElement>('search');
        search.value = name;
        search.dispatchEvent(new Event('input'));
        search.focus();
      }));
    }
    section.append(links);
    region.append(section);
  }

  /** Determine whether the source contains any place in a named area. */
  placesByArea(name: string) {
    for (const place of this.places.values()) if (place.area?.includes(name)) return true;
    return false;
  }

  /** Build a filter with the number of available or completed locations. */
  categoryRow(category: FilterCategory, found: number) {
    const label = el('label', 'category-check');
    const check = el('input');
    check.id = 'cat-' + category.id;
    check.type = 'checkbox';
    check.checked = this.enabled.has(category.id);
    check.addEventListener('change', () => {
      if (check.checked) this.enabled.add(category.id);
      else this.enabled.delete(category.id);
      this.refresh();
    });
    const amount = (category.trackable ? count(found) + ' / ' : '') + count(category.total);
    label.append(check, el('span', 'check-shape'), el('span', '', category.label), el('span', 'category-count', amount));
    return label;
  }

  /** Show matching places in bounded batches with selectable map details. */
  renderList(region: HTMLElement, result: MapPoint[], searching: boolean) {
    const text = resultText;
    const title = this.cluster ? text.nearby : searching ? text.results : text.pins;
    const heading = el('div', 'list-heading');
    heading.append(el('h3', '', title), el('span', 'result-count', count(result.length)));
    region.append(heading);
    if (this.cluster) {
      const back = searching ? text.allResults : text.back;
      region.append(button(back, 'text-button back', () => {
        if (searching) this.showSearchOverview();
        else {
          this.cluster = null;
          this.refresh();
        }
      }));
    }
    if (!result.length) {
      const message = this.pinsOnly && !searching ? text.noPins : text.noResults;
      region.append(el('p', 'empty', message));
    }
    for (const point of result.slice(0, this.limit)) {
      const row = el('button', 'result-row');
      row.type = 'button';
      const style = appearance(point.group);
      const badge = el('span', 'group-icon');
      badge.style.setProperty('--group-color', style.color);
      badge.append(icon(style.glyph));
      const info = el('span');
      info.append(el('strong', '', point.title),
        el('small', '', [point.label, point.area].filter(Boolean).join(' · ')));
      row.append(badge, info);
      if (!point.personal && this.found.has(point.id)) row.append(el('span', 'found-mark', '✓'));
      row.addEventListener('click', () => this.onSelect(point));
      region.append(row);
    }
    if (result.length > this.limit) region.append(button(text.more, 'action more', () => {
      const firstNew = this.limit;
      this.limit += 50;
      this.refresh();
      region.querySelectorAll<HTMLButtonElement>('.result-row')[firstNew]?.focus();
    }));
  }
}
