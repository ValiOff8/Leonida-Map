export interface Position {
  x: number;
  y: number;
}

export type Theme = 'day' | 'night';
export type MapStyle = 'overview' | 'detail';

export interface View extends Position {
  zoom: number;
  theme: Theme;
  style: MapStyle;
}

export interface Pin extends Position {
  id: string;
  title: string;
  note: string;
}

export interface Profile {
  foundIds: string[];
  pins: Pin[];
  view: View | null;
}

export interface Category {
  id: string;
  label: string;
  group: string;
  trackable: boolean;
}

export interface Location extends Position {
  id: string;
  title: string;
  category: string;
  area?: string;
  description?: string;
}

export interface Attribution {
  name: string;
  author: string;
  date: string;
  revision: string;
  url: string;
  license: string;
  licenseUrl: string;
  changes: string;
}

export interface Catalog {
  source: Attribution;
  categories: Category[];
  locations: Location[];
}

export type Coordinate = [x: number, y: number];
export type Polygon = Coordinate[][];

export interface Boundary {
  polygons: Polygon[];
  approximate: boolean;
}

export type LabelKind = 'city' | 'region' | 'local' | 'route';

export interface MapLabel extends Position {
  name: string;
  kind: LabelKind;
}

export interface NamedPlace extends MapLabel {
  boundary: Boundary;
}

export interface MapPoint extends Position {
  id: string;
  title: string;
  group: string;
  label: string;
  searchTitle: string;
  searchWords: string;
  area?: string;
  description?: string;
  note?: string;
  category?: string;
  trackable?: boolean;
  personal?: boolean;
  boundary?: Boundary;
}

export interface ScreenBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Footprint extends Position {
  w: number;
  h: number;
}

export interface MapColors {
  water: string;
  coast: string;
  label: string;
  halo: string;
  secondary: string;
  routeFill: string;
  routeBorder: string;
  [key: string]: string;
}
