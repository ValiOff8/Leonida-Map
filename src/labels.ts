import type { Footprint, LabelKind, MapColors, MapLabel } from './types.js';

interface MeasuredLabel extends MapLabel {
  w: number;
  landmark: boolean;
}

const typography = {
  city: '700 15px "Segoe UI", sans-serif',
  region: '650 14px "Segoe UI", sans-serif',
  local: '600 13px "Segoe UI", sans-serif',
  route: '700 10px "Segoe UI", sans-serif'
};

const overviewLandmarks = new Set(['Vice City', 'Port Gellhorn', 'Maroon Key', 'Abismo Key']);

/** Fits a label beside its anchor, allowing short callouts for landmarks on crowded islands. */
function placeLabel(anchor: Leaflet.Point, w: number, h: number, occupied: Footprint[], kind: LabelKind, landmark: boolean) {
  const sides = kind === 'route' ? [0] : [0, -1, 1];
  const offsetsY = kind === 'route' ? [0] : [0, -h - 2, h + 2, -h - 19, h + 19];
  if (landmark) offsetsY.push(-h - 32, h + 32);
  for (const dy of offsetsY) {
    for (const dx of sides) {
      const x = anchor.x + dx * (w + 2);
      const y = anchor.y + dy;
      if (occupied.every(box => Math.abs(box.x - x) >= box.w + w || Math.abs(box.y - y) >= box.h + h))
        return {x, y, w, h, callout: Math.abs(dy) > h + 2};
    }
  }
}

/** Places offline map labels in screen pixels and shares their footprints with the marker layout. */
export class MapLabels {
  private readonly layer: Leaflet.LayerGroup;
  private readonly measure: CanvasRenderingContext2D;
  private labels: MeasuredLabel[] = [];
  private lineColor = '';
  /** Attaches a non-interactive label layer below the clickable map markers. */
  constructor(private readonly map: Leaflet.Map) {
    this.layer = L.layerGroup().addTo(map);
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) throw new Error('Canvas rendering is unavailable.');
    this.measure = measure;
  }

  /** Applies the selected palette and measures each name using its displayed font. */
  setSource(labels: MapLabel[], colors: MapColors) {
    const style = this.map.getContainer().style;
    this.lineColor = colors.label;
    for (const key of ['label', 'halo', 'secondary', 'routeFill', 'routeBorder'])
      style.setProperty('--map-' + key, colors[key]);
    this.labels = labels.map(label => {
      const name = label.kind === 'city' ? label.name.toUpperCase() : label.name;
      this.measure.font = typography[label.kind];
      const w = Math.ceil(this.measure.measureText(name).width / 2) + 4;
      return {...label, name, w, landmark: overviewLandmarks.has(label.name)};
    }).sort((a, b) => Number(b.landmark) - Number(a.landmark));
  }

  /** Places visible names beside fixed pins and reserves their rectangles for clustering. */
  draw(zoom: number, viewport: Leaflet.LatLngBounds, occupied: Footprint[]) {
    this.layer.clearLayers();
    for (const {x, y, w, name, kind, landmark} of this.labels) {
      const anchor: Leaflet.LatLngExpression = [-y, x];
      if (!viewport.contains(anchor) || (kind === 'local' && zoom < 1.5) || (kind === 'route' && zoom < 3)) continue;
      const h = kind === 'route' ? 9 : 11;
      const pixel = this.map.project(anchor, zoom);
      const box = placeLabel(pixel, w, h, occupied, kind, landmark);
      if (!box) continue;
      occupied.push(box);
      if (box.callout) {
        const endX = Math.max(box.x - w + 4, Math.min(pixel.x, box.x + w - 4));
        const endY = box.y + Math.sign(pixel.y - box.y) * (h - 3);
        const end = this.map.unproject([endX, endY], zoom);
        L.polyline([anchor, end], {interactive: false, weight: 1.5, color: this.lineColor}).addTo(this.layer);
      }
      const text = document.createElement('span');
      text.textContent = name;
      text.style.font = typography[kind];
      const labelIcon = L.divIcon({className: 'map-label label-' + kind, html: text, iconSize: [w * 2, h * 2]});
      const center = this.map.unproject([box.x, box.y], zoom);
      L.marker(center, {icon: labelIcon, pane: 'overlayPane', interactive: false, keyboard: false}).addTo(this.layer);
    }
  }
}
