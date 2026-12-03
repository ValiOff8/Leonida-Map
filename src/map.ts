import { bounds, createBasemap } from './basemap.js';
import { detailShift, expandedPositions } from './cluster-layout.js';
import { MapLabels } from './labels.js';
import { resultText } from './result-text.js';
import { appearance, el, getElement, icon } from './ui.js';

import type { MapPoint, Footprint, MapStyle, Position, ScreenBox, Theme, View } from './types.js';

interface MapCallbacks {
  selected(point: MapPoint): void;
  viewChanged(): void;
  isPlacing(): boolean;
  clicked(position: Position): void;
  rightClicked(position: Position): void;
  clusterOpening(): void;
  clusterSelected(points: MapPoint[]): void;
}

interface MapPadding {
  paddingTopLeft: [number, number];
  paddingBottomRight: [number, number];
}

const landBounds: Leaflet.BoundsExpression = [[-780, 200], [-205, 615]];

/** Compare a result's marker identity and position across catalog or profile refreshes. */
function sameMarker(a: MapPoint, b: MapPoint) {
  return a.id === b.id && !!a.personal === !!b.personal && a.x === b.x && a.y === b.y;
}

/** Render the local map and group nearby locations within the current viewport. */
export class LeonidaMap {
  readonly leaflet: Leaflet.Map;
  points: MapPoint[] = [];
  searchKey = '';
  private searchFramed = false;
  private found = new Set<string>();
  private theme: Theme = 'night';
  private style: MapStyle = 'overview';
  private appearanceRequest = 0;
  private readonly areaRenderer: Leaflet.Layer;
  private areaFramed = false;
  private readonly labels: MapLabels;
  private readonly markers: Leaflet.LayerGroup;
  private readonly observer: ResizeObserver;
  private expanded: Map<MapPoint, Leaflet.LatLng | null> | null = null;
  private focusExpanded = false;
  private searchFitTimer?: number;
  private basemap?: Leaflet.GridLayer;
  private selection: Leaflet.Layer | null = null;
  private selectedArea: Leaflet.Polygon | null = null;
  private pending = 0;
  /** Attach navigation, selection and placement events to the Leaflet viewport. */
  constructor(private readonly callbacks: MapCallbacks) {
    this.leaflet = L.map('map', {
      crs: L.CRS.Simple, minZoom: -2, maxZoom: 7, zoomSnap: 0.25, zoomDelta: 1,
      zoomControl: false, attributionControl: false, preferCanvas: true, trackResize: false,
      maxBounds: bounds, maxBoundsViscosity: 0.9, keyboard: true
    });
    this.leaflet.createPane('area-selection');
    this.areaRenderer = L.svg({pane: 'area-selection'});
    this.labels = new MapLabels(this.leaflet);
    this.markers = L.layerGroup().addTo(this.leaflet);
    this.fit();
    this.leaflet.on('movestart', () => {
      this.areaFramed = false;
      this.expanded = null;
      this.stopSearchFit();
    });
    this.leaflet.on('moveend zoomend', () => {
      this.queueMarkers();
      callbacks.viewChanged();
    });
    this.leaflet.on('click', (event) => callbacks.clicked(this.position(event.latlng)));
    this.leaflet.on('contextmenu', (event) => callbacks.rightClicked(this.position(event.latlng)));
    this.observer = new ResizeObserver(() => {
      const followArea = this.areaFramed;
      const followSearch = this.searchFramed;
      const expanded = this.expanded;
      this.leaflet.invalidateSize({ pan: false });
      if (expanded) this.frameCluster([...expanded.keys()], false, false);
      else if (followArea) this.fitSelectedArea();
      else if (followSearch) this.fitSearchResults();
    });
    this.observer.observe(getElement('map'));
    this.observer.observe(getElement('sidebar'));
  }

  /** Fit the mapped landmass without reserving space for the empty coordinate margins. */
  fit() {
    this.expanded = null;
    this.stopSearchFit();
    this.leaflet.fitBounds(landBounds, { padding: [22, 22], animate: false });
  }

  /** Restore an existing viewport from map-space coordinates. */
  restore(view: View | null) {
    this.expanded = null;
    this.stopSearchFit();
    if (view) this.leaflet.setView([-view.y, view.x], view.zoom, { animate: false });
    else this.fit();
  }

  /** Return the point in map coordinates, constrained to the source extent. */
  position(latlng = this.leaflet.getCenter()) {
    const clamp = (value: number) => Math.max(0, Math.min(1024, value));
    return { x: clamp(latlng.lng), y: clamp(-latlng.lat) };
  }

  /** Capture the current zoom and viewport for the browser profile. */
  view(): View {
    return { ...this.position(), zoom: this.leaflet.getZoom(), theme: this.theme, style: this.style };
  }

  /** Apply the latest map style and color scheme without moving the viewport or its overlays. */
  async setAppearance(theme: Theme, style: MapStyle) {
    if (theme === this.theme && style === this.style && this.basemap) return;
    const generation = ++this.appearanceRequest;
    this.theme = theme;
    this.style = style;
    const { layer, colors, labels } = await createBasemap(theme, style);
    if (generation !== this.appearanceRequest) return;
    if (this.basemap) this.leaflet.removeLayer(this.basemap);
    this.leaflet.getContainer().style.backgroundColor = colors.water;
    this.basemap = layer.addTo(this.leaflet);
    this.labels.setSource(labels, colors);
    this.queueMarkers();
  }

  /** Update the markers and frame changed search results after typing settles. */
  setPoints(points: MapPoint[], found: Set<string>, searchKey = '') {
    const changed = searchKey !== this.searchKey || (searchKey && (
      points.length !== this.points.length || points.some((p, i) => !sameMarker(p, this.points[i]))
    ));
    if (this.expanded && (changed || [...this.expanded.keys()].some(p => !points.includes(p)))) this.expanded = null;
    this.searchKey = searchKey;
    this.points = points;
    this.found = found;
    if (changed) {
      this.stopSearchFit();
      if (searchKey && points.length) this.searchFitTimer = window.setTimeout(() => this.fitSearchResults(), 160);
      else if (!searchKey) this.leaflet.setMaxBounds(bounds);
    }
    this.queueMarkers();
  }

  /** Leave the camera under manual control until a new result set is requested. */
  stopSearchFit() {
    clearTimeout(this.searchFitTimer);
    this.searchFramed = false;
  }

  /** Show all current matches together and keep that framing when the map is resized. */
  fitSearchResults() {
    this.stopSearchFit();
    this.expanded = null;
    if (!this.searchKey || !this.points.length) return;
    this.leaflet.invalidateSize({ pan: false });
    const extent = L.latLngBounds(this.points.map(p => [-p.y, p.x]));
    const maxZoom = extent.getNorthWest().equals(extent.getSouthEast()) ? 4 : this.leaflet.getMaxZoom();
    const padding = this.fitPadding(25);
    if (padding) {
      this.frameBounds(extent, padding, maxZoom);
    }
    this.searchFramed = true;
  }

  /** Allow space beyond the source image when framing markers along its edge. */
  frameBounds(extent: Leaflet.LatLngBounds, padding: MapPadding, maxZoom: number) {
    this.leaflet.setMaxBounds(null);
    this.leaflet.fitBounds(extent, { ...padding, maxZoom, animate: false });
    this.leaflet.setMaxBounds(L.latLngBounds(bounds).extend(this.leaflet.getBounds()));
  }

  /** Zoom until group members separate, then spread any remaining collisions within the visible map. */
  frameCluster(points: MapPoint[], focusFirst = false, zoomIn = true, availablePadding: MapPadding | null = null) {
    this.stopSearchFit();
    const map = this.leaflet;
    map.invalidateSize({ pan: false });
    const padding = availablePadding ?? this.fitPadding(24);
    if (!padding) {
      this.expanded = null;
      this.callbacks.clusterSelected(points);
      return;
    }
    const coords = points.map((p): Leaflet.LatLngExpression => [-p.y, p.x]);
    const extent = L.latLngBounds(coords);
    const maximum = map.getMaxZoom();
    let zoom = Math.min(maximum, map.getZoom() + (zoomIn ? 1 : 0));
    while (zoom < maximum && this.searchMarkerGroups(points, zoom).length < points.length) {
      zoom = Math.min(maximum, zoom + 1);
    }
    this.frameBounds(extent, padding, zoom);
    const anchors = coords.map(coord => map.latLngToContainerPoint(coord));
    const size = map.getSize();
    const positions = expandedPositions(anchors, {
      left: padding.paddingTopLeft[0], top: padding.paddingTopLeft[1],
      right: size.x - padding.paddingBottomRight[0], bottom: size.y - padding.paddingBottomRight[1]
    });
    if (positions) {
      this.expanded = new Map(points.map((point, i) => {
        const position = positions[i];
        const offset = position !== anchors[i] ? map.containerPointToLatLng([position.x, position.y]) : null;
        return [point, offset];
      }));
      this.focusExpanded = focusFirst;
    } else {
      this.expanded = null;
      this.callbacks.clusterSelected(points);
    }
    this.queueMarkers();
  }

  /** Schedule one marker update per animation frame after map or filter changes. */
  queueMarkers() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = 0;
      this.drawMarkers();
    });
  }

  /** Measure a clear map rectangle between any open panels and permanent controls. */
  fitPadding(gap: number, includeDetail = true): MapPadding | null {
    const map = this.leaflet.getContainer().getBoundingClientRect();
    const toolbar = getElement('map-tools').getBoundingClientRect();
    const sidebar = getElement('sidebar').getBoundingClientRect();
    const detail = getElement('detail').getBoundingClientRect();
    const controls = getElement('map-navigation').getBoundingClientRect();
    const credits = getElement('credits').getBoundingClientRect();
    const placement = getElement('placement').getBoundingClientRect();
    const left = Math.max(0, sidebar.right - map.left) + gap;
    const top = Math.max(toolbar.bottom, placement.bottom) - map.top + gap;
    const bottom = map.bottom - Math.min(credits.top, includeDetail && detail.height ? detail.top : map.bottom) + gap;
    const right = map.right - controls.left + gap;
    if (map.height <= top + bottom || map.width <= left + right) return null;
    return { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom] };
  }

  /** Keep expanded icons and their anchors visible when a selected member opens its detail card. */
  revealClusterSelection(selected: MapPoint) {
    const map = this.leaflet;
    const expanded = this.expanded;
    if (!expanded) return;
    const gap = 24;
    const padding = this.fitPadding(gap, false);
    const detail = getElement('detail').getBoundingClientRect();
    if (!padding || !detail.height) return;
    const origin = map.getContainer().getBoundingClientRect();
    const size = map.getSize();
    const view = {left: padding.paddingTopLeft[0], top: padding.paddingTopLeft[1],
      right: size.x - padding.paddingBottomRight[0], bottom: size.y - padding.paddingBottomRight[1]};
    const card = {left: detail.left - origin.left - gap, top: detail.top - origin.top - gap,
      right: detail.right - origin.left + gap, bottom: detail.bottom - origin.top + gap};
    const pixels = (point: MapPoint) => {
      const anchor = map.latLngToContainerPoint([-point.y, point.x]);
      const offset = expanded.get(point);
      return offset ? [anchor, map.latLngToContainerPoint(offset)] : [anchor];
    };
    const members = [...expanded.keys()];
    let shift = detailShift(members.flatMap(pixels), view, card);
    if (!shift) {
      // A widely spread group may need a smaller scale above or beside the card.
      const regions = [{...view, bottom: Math.min(view.bottom, card.top)},
        {...view, left: Math.max(view.left, card.right)}];
      const capacity = (r: ScreenBox) => Math.max(0, Math.floor((r.right - r.left) / 32) + 1) *
        Math.max(0, Math.floor((r.bottom - r.top) / 32) + 1);
      const best = regions.sort((a, b) => capacity(b) - capacity(a))[0];
      if (capacity(best) >= members.length) {
        this.frameCluster(members, false, false, {paddingTopLeft: [best.left, best.top],
          paddingBottomRight: [size.x - best.right, size.y - best.bottom]});
        return;
      }
      shift = detailShift(pixels(selected), view, card);
    }
    if (shift && (shift.x || shift.y)) {
      map.setMaxBounds(null);
      map.panBy([-shift.x, -shift.y], {animate: false});
      map.setMaxBounds(L.latLngBounds(bounds).extend(map.getBounds()));
      this.expanded = expanded;
      this.queueMarkers();
    }
  }

  /** Fit the selected boundary inside the space between the toolbar, details and zoom controls. */
  fitSelectedArea() {
    const padding = this.fitPadding(16);
    if (padding && this.selectedArea) this.leaflet.fitBounds(this.selectedArea.getBounds(), { ...padding, animate: false });
    this.areaFramed = true;
  }

  /** Frame a named area, or highlight an individual point and optionally center it. */
  select(point: MapPoint | null, focus = false) {
    if (this.selection) this.selection.remove();
    this.selection = null;
    this.selectedArea = null;
    this.areaFramed = false;
    this.leaflet.getContainer().classList.toggle('area-selected', !!point?.boundary);
    if (!point) return;
    this.stopSearchFit();
    if (point.boundary) {
      const rings = point.boundary.polygons.map(polygon =>
        polygon.map(ring => ring.map(([x, y]): Leaflet.LatLngExpression => [-y, x])));
      this.selection = this.selectedArea = L.polygon(rings, {
        pane: 'area-selection', renderer: this.areaRenderer, className: 'selected-area',
        interactive: false, fillRule: 'evenodd'
      }).addTo(this.leaflet);
      this.fitSelectedArea();
      return;
    }
    this.selection = L.circleMarker([-point.y, point.x], {
      radius: 20, color: '#effdeb', weight: 2.5, dashArray: '4 4',
      fillColor: '#263a32', fillOpacity: 0.33, interactive: false
    }).addTo(this.leaflet);
    if (focus) this.leaflet.setView([-point.y, point.x], Math.max(4, this.leaflet.getZoom()), {animate: false});
    else if (this.expanded?.has(point)) this.revealClusterSelection(point);
  }

  /** Render visible places and group nearby search matches at their real positions. */
  drawMarkers() {
    const map = this.leaflet;
    const zoom = map.getZoom();
    const viewport = map.getBounds().pad(0.09);
    const extent = L.latLngBounds(landBounds);
    const shape = map.project(extent.getSouthEast(), zoom).subtract(map.project(extent.getNorthWest(), zoom));
    const overview = map.getBoundsZoom(extent, false, L.point(44, 44));
    const overviewCell = Math.sqrt(shape.x * shape.y / 16);
    const zoomFromOverview = Math.max(0, zoom - overview);
    const detailCell = zoom >= 5 ? 28 : zoom >= 3 ? 42 : 57;
    const cellSize = zoom >= 4 ? detailCell :
      Math.max(detailCell, overviewCell / 2 ** (2.15 * zoomFromOverview));
    const visible = this.points.filter(point => !this.expanded?.has(point) && viewport.contains([-point.y, point.x]));
    const groups = this.searchKey ? this.searchMarkerGroups(visible, zoom) : this.gridMarkerGroups(visible, zoom, cellSize);
    const moveClusters = !this.searchKey && (zoom < 3 || (zoomFromOverview <= 1 && zoom < 4));
    const occupied: Footprint[] = [];
    for (const points of groups) {
      if (points.length === 1) {
        const pixel = map.project([-points[0].y, points[0].x], zoom);
        const radius = this.searchKey ? 16 : 13;
        occupied.push({x: pixel.x, y: this.searchKey ? pixel.y : pixel.y - 11, w: radius, h: radius});
      } else if (!moveClusters) {
        const pixel = map.project(this.clusterCenter(points), zoom);
        const radius = this.clusterSize(points, false) / 2 + 2;
        occupied.push({x: pixel.x, y: pixel.y, w: radius, h: radius});
      }
    }
    if (this.expanded) {
      for (const [point, offset] of this.expanded) {
        const pixel = map.project(offset || [-point.y, point.x], zoom);
        occupied.push({x: pixel.x, y: pixel.y, w: 16, h: 16});
      }
    }
    this.labels.draw(zoom, viewport, occupied);
    this.markers.clearLayers();
    for (const points of groups) this.addMarker(points, moveClusters ? occupied : null);
    if (this.expanded) {
      for (const [point, offset] of this.expanded) {
        if (offset) {
          L.polyline([[-point.y, point.x], offset], {
            interactive: false, weight: 2, color: this.theme === 'day' ? '#17573e' : '#cdf9e1'
          }).addTo(this.markers);
        }
        this.addMarker([point], null, offset);
      }
      if (this.focusExpanded) this.leaflet.getContainer().querySelector<HTMLElement>('.expanded-marker')?.focus({preventScroll: true});
    }
    this.focusExpanded = false;
  }

  /** Group ordinary map markers by grid cell while keeping personal pins independent. */
  gridMarkerGroups(visible: MapPoint[], zoom: number, cellSize: number) {
    const cells = new Map<string, MapPoint[]>();
    for (const point of visible) {
      const pixel = this.leaflet.project([-point.y, point.x], zoom);
      const key = point.personal ? 'pin-' + point.id :
        Math.floor(pixel.x / cellSize) + '/' + Math.floor(pixel.y / cellSize);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)?.push(point);
    }
    return [...cells.values()];
  }

  /** Combine hits too close for separate icons, including hits on opposite sides of a grid line. */
  searchMarkerGroups(visible: MapPoint[], zoom: number) {
    const spacing = this.points.length > 99 ? 40 : 32;
    const cells = new Map<string, {pixel: Leaflet.Point; points: MapPoint[]}[]>();
    const groups: MapPoint[][] = [];
    for (const point of visible) {
      const pixel = this.leaflet.project([-point.y, point.x], zoom);
      const column = Math.floor(pixel.x / spacing);
      const row = Math.floor(pixel.y / spacing);
      let closest;
      let distance = spacing;
      for (let x = column - 1; x <= column + 1; x++) {
        for (let y = row - 1; y <= row + 1; y++) {
          for (const group of cells.get(x + '/' + y) ?? []) {
            const gap = pixel.distanceTo(group.pixel);
            if (gap < distance) {
              distance = gap;
              closest = group;
            }
          }
        }
      }
      if (closest) {
        closest.points.push(point);
      } else {
        const key = column + '/' + row;
        const group = {pixel, points: [point]};
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key)?.push(group);
        groups.push(group.points);
      }
    }
    return groups;
  }

  /** Anchor a search count to its first hit and ordinary counts to the group's geographic center. */
  clusterCenter(points: MapPoint[]): Leaflet.LatLngExpression {
    if (this.searchKey) return [-points[0].y, points[0].x];
    return [
      -points.reduce((sum, point) => sum + point.y, 0) / points.length,
      points.reduce((sum, point) => sum + point.x, 0) / points.length
    ];
  }

  /** Return the displayed cluster diameter for the active map scale. */
  clusterSize(points: MapPoint[], overview: boolean) {
    if (overview) return 29;
    return points.length > 99 ? 36 : 30;
  }

  /** Move an overview count just far enough to clear labels and other counts. */
  clusterPosition(center: Leaflet.LatLngExpression, size: number, occupied: Footprint[]) {
    const origin = this.leaflet.project(center);
    const radius = size / 2 + 2;
    const directions = [[0, -1], [0, 1], [-1, 0], [1, 0],
      [-0.71, -0.71], [0.71, -0.71], [-0.71, 0.71], [0.71, 0.71]];
    let best = origin;
    let minimum = Infinity;
    for (const distance of [0, 20, 30, 42, 55, 70, 86]) {
      for (const [dx, dy] of distance ? directions : [[0, 0]]) {
        const candidate = L.point(origin.x + dx * distance, origin.y + dy * distance);
        let overlap = 0;
        for (const box of occupied) {
          const w = Math.max(0, radius + box.w - Math.abs(box.x - candidate.x));
          const h = Math.max(0, radius + box.h - Math.abs(box.y - candidate.y));
          overlap += w * h;
        }
        if (overlap < minimum) {
          best = candidate;
          minimum = overlap;
        }
        if (!overlap) break;
      }
      if (!minimum) break;
    }
    occupied.push({ x: best.x, y: best.y, w: radius, h: radius });
    return this.leaflet.unproject(best);
  }

  /** Draw a location or a cluster that can be expanded with the keyboard or pointer. */
  addMarker(points: MapPoint[], occupied: Footprint[] | null, offset?: Leaflet.LatLng | null) {
    const point = points[0];
    const cluster = points.length > 1;
    const size = cluster ? this.clusterSize(points, !!occupied) : 22;
    const symbol = el('span', cluster ? 'map-cluster' : 'map-dot');
    if (occupied && cluster) symbol.classList.add('overview-cluster');
    const text = resultText;
    const title = cluster ? points.length.toLocaleString('en') + ' ' + (this.searchKey ? text.matches : text.places)
      : point.title;
    let center: Leaflet.LatLngExpression = [-point.y, point.x];
    if (cluster) {
      symbol.textContent = points.length.toLocaleString('en');
      center = this.clusterCenter(points);
      if (occupied) center = this.clusterPosition(center, size, occupied);
    } else {
      const style = appearance(point.group);
      symbol.style.setProperty('--marker-color', style.color);
      const done = !point.personal && this.found.has(point.id);
      symbol.classList.toggle('found', done);
      symbol.append(icon(done ? 'check' : style.glyph));
    }
    const expanded = this.expanded?.has(point);
    const classes = ['map-marker', this.searchKey && 'search-marker', expanded && 'expanded-marker'];
    const marker = L.marker(offset || center, {
      icon: L.divIcon({ className: classes.filter(Boolean).join(' '), html: symbol, iconSize: [size, size],
        iconAnchor: [size / 2, cluster || this.searchKey || expanded ? size / 2 : size] }),
      title, alt: title, keyboard: true, zIndexOffset: expanded ? 3000 : point.personal ? 500 : 0
    }).addTo(this.markers);
    marker.getElement()?.setAttribute('aria-label', title);
    marker.on('click', (event) => {
      if (this.callbacks.isPlacing()) {
        this.callbacks.clicked(this.position(offset ? L.latLng(-point.y, point.x) : marker.getLatLng()));
        return;
      }
      if (!cluster) {
        this.callbacks.selected(point);
        return;
      }
      this.callbacks.clusterOpening();
      this.frameCluster(points, event.originalEvent?.type === 'keypress' || event.originalEvent?.detail === 0);
    });
    marker.on('contextmenu', (event) => {
      L.DomEvent.stopPropagation(event.originalEvent);
      this.callbacks.rightClicked(this.position(offset ? L.latLng(-point.y, point.x) : marker.getLatLng()));
    });
  }
}
