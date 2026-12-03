// The bundled Leaflet exposes this subset of its browser API as a global.
declare namespace Leaflet {
  type LatLngExpression = LatLng | [number, number];
  type PointExpression = Point | [number, number];
  type BoundsExpression = LatLngBounds | LatLngExpression[];

  interface Point {
    x: number;
    y: number;
    subtract(point: PointExpression): Point;
    distanceTo(point: PointExpression): number;
  }

  interface LatLng {
    lat: number;
    lng: number;
    equals(other: LatLngExpression): boolean;
  }

  interface LatLngBounds {
    contains(point: LatLngExpression): boolean;
    extend(bounds: BoundsExpression): LatLngBounds;
    getNorthWest(): LatLng;
    getSouthEast(): LatLng;
    pad(ratio: number): LatLngBounds;
  }

  interface LeafletPointerEvent {
    latlng: LatLng;
    originalEvent: MouseEvent;
  }

  interface Layer {
    addTo(target: Map | LayerGroup): this;
    remove(): this;
  }

  interface LayerGroup extends Layer {
    clearLayers(): this;
  }

  interface GridLayer extends Layer {
    createTile(coords: Point & { z: number }): HTMLElement;
  }

  interface Marker extends Layer {
    getElement(): HTMLElement | undefined;
    getLatLng(): LatLng;
    on(events: string, handler: (event: LeafletPointerEvent) => void): this;
  }

  interface Polygon extends Layer {
    getBounds(): LatLngBounds;
  }

  interface FitOptions {
    padding?: PointExpression;
    paddingTopLeft?: PointExpression;
    paddingBottomRight?: PointExpression;
    maxZoom?: number;
    animate?: boolean;
  }

  interface Map {
    createPane(name: string): HTMLElement;
    getBounds(): LatLngBounds;
    getBoundsZoom(bounds: BoundsExpression, inside: boolean, padding: PointExpression): number;
    getCenter(): LatLng;
    getContainer(): HTMLElement;
    getMaxZoom(): number;
    getSize(): Point;
    getZoom(): number;
    fitBounds(bounds: BoundsExpression, options?: FitOptions): this;
    invalidateSize(options: { pan: boolean }): this;
    project(point: LatLngExpression, zoom?: number): Point;
    unproject(point: PointExpression, zoom?: number): LatLng;
    latLngToContainerPoint(point: LatLngExpression): Point;
    containerPointToLatLng(point: PointExpression): LatLng;
    on(events: string, handler: (event: LeafletPointerEvent) => void): this;
    panBy(point: PointExpression, options?: { animate: boolean }): this;
    removeLayer(layer: Layer): this;
    setMaxBounds(bounds: BoundsExpression | null): this;
    setView(point: LatLngExpression, zoom: number, options?: { animate: boolean }): this;
    zoomIn(): this;
    zoomOut(): this;
  }
}

declare const L: {
  CRS: { Simple: object };
  DomEvent: { stopPropagation(event: Event): void };
  map(element: string, options: object): Leaflet.Map;
  point(x: number, y: number): Leaflet.Point;
  latLng(lat: number, lng: number): Leaflet.LatLng;
  latLngBounds(bounds: Leaflet.BoundsExpression): Leaflet.LatLngBounds;
  svg(options: object): Leaflet.Layer;
  layerGroup(): Leaflet.LayerGroup;
  gridLayer(options: object): Leaflet.GridLayer;
  divIcon(options: object): object;
  marker(center: Leaflet.LatLngExpression, options: object): Leaflet.Marker;
  polyline(points: Leaflet.LatLngExpression[], options: object): Leaflet.Layer;
  polygon(rings: Leaflet.LatLngExpression[][][], options: object): Leaflet.Polygon;
  circleMarker(center: Leaflet.LatLngExpression, options: object): Leaflet.Layer;
};
