import type { Boundary, Coordinate, MapColors, MapLabel, MapStyle, NamedPlace, Polygon, Position, Theme } from './types.js';

interface Feature {
    path: Path2D;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

interface Batch {
    features: Feature[];
    cells: Map<number, number[]>;
}

interface Geography {
    land: Polygon[];
    surface: Record<string, Polygon[]>;
    roads: Record<string, Coordinate[][]>;
    rails: Coordinate[][];
    labels: (Position & { name: string })[];
    localities: (Position & { name: string; regional?: boolean })[];
    routes: (Position & { ref: string })[];
    areas: Record<string, Boundary | undefined>;
}

interface MapSource {
    batches: Record<string, Batch>;
    labels: MapLabel[];
    areas: Geography['areas'];
}

type DrawFeatures = (kind: string, filled: boolean, width?: number) => void;

export const bounds: Leaflet.BoundsExpression = [[-1024, 0], [0, 1024]];

const palettes = {
    night: {
        water: '#0d222c', shallow: '#14343e', land: '#293b3e', coast: '#4c6566',
        park: '#29453d', urban: '#39464a', sand: '#58605a', paved: '#626e70',
        building: '#465356', minor: '#51615e', street: '#637574', main: '#99a8a2',
        highway: '#c5b995', rail: '#82918c', label: '#e3e7da', halo: '#24363b',
        secondary: '#ced4c6', routeFill: '#34464b', routeBorder: '#a1a891'
    },
    day: {
        water: '#88c5cf', shallow: '#a5d8d8', land: '#e1dfcf', coast: '#8eaeaa',
        park: '#b6ceb6', urban: '#d4d6cd', sand: '#eaebcf', paved: '#adb6b2',
        building: '#b5bdb7', minor: '#a4aaa0', street: '#f9f8eb', main: '#fff7d7',
        highway: '#e5ad71', rail: '#738581', label: '#2b4240', halo: '#f0eee0',
        secondary: '#465c51', routeFill: '#f4f0d9', routeBorder: '#8d9c86'
    }
};

const overviewPalettes = {
    night: {
        water: '#406478', land: '#718389', coast: '#99afb3', urban: '#82908e',
        minor: '#a0b2b5', street: '#bdcbcd', main: '#e0ebe9', highway: '#fff8e4',
        label: '#ffffff', halo: '#30444c', secondary: '#f0f5ef',
        routeFill: '#415b65', routeBorder: '#b9cdcc'
    },
    day: {
        water: '#bce4f1', land: '#fff2bc', coast: '#78a2ad', urban: '#ebe1b5',
        minor: '#a2b3b3', street: '#859b9e', main: '#5e787e', highway: '#36515b',
        label: '#243d45', halo: '#fffef8', secondary: '#3d5459',
        routeFill: '#fffef8', routeBorder: '#8ca5aa'
    }
};

const cellsPerSide = 32;
const cellSize = 1024 / cellsPerSide;
const tileSize = 256;
let sourcePromise: Promise<MapSource> | undefined;

/** Compiles each feature once and indexes the resulting paths by their map extent. */
function prepareBatch(geometries: Polygon[], filled: true): Batch;
function prepareBatch(geometries: Coordinate[][], filled: false): Batch;
function prepareBatch(geometries: Polygon[] | Coordinate[][], filled: boolean): Batch {
    const features = [];
    const cells = new Map<number, number[]>();
    for (const geometry of geometries) {
        const path = new Path2D();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const points of filled ? geometry as Polygon : [geometry as Coordinate[]]) {
            if (!points.length) continue;
            path.moveTo(points[0][0], points[0][1]);
            for (const [x, y] of points) {
                path.lineTo(x, y);
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
            if (filled) path.closePath();
        }
        const index = features.length;
        features.push({path, minX, minY, maxX, maxY});
        for (let row = Math.floor(minY / cellSize); row <= Math.floor(maxY / cellSize); row++) {
            for (let col = Math.floor(minX / cellSize); col <= Math.floor(maxX / cellSize); col++) {
                const key = row * cellsPerSide + col;
                const entries = cells.get(key) ?? [];
                entries.push(index);
                cells.set(key, entries);
            }
        }
    }
    return {features, cells};
}

/** Returns paths that intersect the current tile, including a small stroke margin. */
function visiblePaths(batch: Batch, x: number, y: number, span: number, margin: number) {
    const left = x - margin, top = y - margin, right = x + span + margin, bottom = y + span + margin;
    const hits = new Set<number>();
    for (let row = Math.max(0, Math.floor(top / cellSize)); row <= Math.min(cellsPerSide - 1, Math.floor(bottom / cellSize)); row++) {
        for (let col = Math.max(0, Math.floor(left / cellSize)); col <= Math.min(cellsPerSide - 1, Math.floor(right / cellSize)); col++) {
            for (const id of batch.cells.get(row * cellsPerSide + col) ?? []) hits.add(id);
        }
    }
    const paths = [];
    for (const id of hits) {
        const item = batch.features[id];
        if (item.minX <= right && item.maxX >= left && item.minY <= bottom && item.maxY >= top) paths.push(item.path);
    }
    return paths;
}

/** Loads and compiles the shared offline geometry for every map style. */
async function loadSource(): Promise<MapSource> {
    const response = await fetch(new URL('./assets/geography.json', import.meta.url));
    if (!response.ok) throw new Error('The bundled map data could not be loaded.');
    const data: Geography = await response.json();
    const batches: Record<string, Batch> = {land: prepareBatch(data.land, true), rail: prepareBatch(data.rails, false)};
    for (const [kind, polygons] of Object.entries(data.surface)) batches[kind] = prepareBatch(polygons, true);
    for (const [kind, lines] of Object.entries(data.roads)) batches[kind] = prepareBatch(lines, false);
    const labels = [
        ...data.labels.map(row => ({...row, kind: 'city' as const})),
        ...data.localities.filter(row => row.regional).map(row => ({...row, kind: 'region' as const})),
        ...data.localities.filter(row => !row.regional).map(row => ({...row, kind: 'local' as const})),
        ...data.routes.map(row => ({...row, name: row.ref, kind: 'route' as const}))
    ];
    return {batches, labels, areas: data.areas};
}

/** Paints a device-resolution tile using map units for geometry and pixels for line widths. */
function createTile(source: MapSource, colors: MapColors, coords: Leaflet.Point & { z: number }, overview: boolean) {
    const canvas = document.createElement('canvas');
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = Math.round(tileSize * ratio);
    const ctx = canvas.getContext('2d', {alpha: false});
    if (!ctx) throw new Error('Canvas rendering is unavailable.');
    ctx.fillStyle = colors.water;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = 2 ** coords.z;
    const span = tileSize / scale;
    const x = coords.x * span, y = coords.y * span;
    const margin = 4 / scale;
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, -x * scale * ratio, -y * scale * ratio);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const draw: DrawFeatures = (kind, filled, width = 0) => {
        const paths = visiblePaths(source.batches[kind], x, y, span, margin);
        if (filled) {
            ctx.fillStyle = colors[kind];
            for (const path of paths) ctx.fill(path, 'evenodd');
        }
        if (width > 0) {
            ctx.strokeStyle = kind === 'land' ? colors.coast : colors[kind];
            ctx.lineWidth = width / scale;
            for (const path of paths) ctx.stroke(path);
        }
    };
    if (overview) {
        drawOverview(draw, coords.z);
    } else {
        drawDetail(draw, coords.z, ctx, scale);
    }
    return canvas;
}

/** Emphasizes the coastline, built-up areas and road hierarchy at each map scale. */
function drawOverview(draw: DrawFeatures, zoom: number) {
    draw('land', true, zoom >= 2 ? 0.65 : 0.5);
    draw('urban', true);
    if (zoom >= 5) draw('minor', false, 0.8 + (zoom - 5) * 0.25);
    if (zoom >= 2) draw('street', false, 0.9 + (zoom - 2) * 0.22);
    draw('main', false, 1 + Math.max(0, zoom) * 0.28);
    draw('highway', false, 1.35 + Math.max(0, zoom) * 0.41);
}

/** Draws the terrain, buildings and transport network of the detailed basemap. */
function drawDetail(draw: DrawFeatures, zoom: number, ctx: CanvasRenderingContext2D, scale: number) {
    draw('shallow', true);
    draw('land', true, 0.75);
    draw('park', true);
    draw('urban', true);
    draw('sand', true);
    draw('paved', true);
    if (zoom >= 3) {
        draw('building', true);
        draw('minor', false, Math.min(2.1, 0.55 + (zoom - 3) * 0.28));
    }
    if (zoom >= 1) draw('street', false, Math.min(3.2, 0.54 + zoom * 0.28));
    draw('main', false, 0.8 + Math.max(0, zoom) * 0.36);
    if (zoom >= 3) {
        ctx.setLineDash([2.5 / scale, 2.5 / scale]);
        draw('rail', false, 1);
        ctx.setLineDash([]);
    }
    draw('highway', false, 0.85 + Math.max(0, zoom) * 0.34);
}

/** Shares one offline geometry load between rendering and geographic search. */
function getSource() {
    sourcePromise ??= loadSource().catch(error => {
        sourcePromise = undefined;
        throw error;
    });
    return sourcePromise;
}

/** Returns searchable map names with their offline area boundaries. */
export async function loadNamedPlaces() {
    const source = await getSource();
    return source.labels.flatMap((label): NamedPlace[] => {
        const boundary = source.areas[label.name];
        return label.kind !== 'route' && boundary ? [{ ...label, boundary }] : [];
    });
}

/** Prepares a local tile layer and its matching backdrop and label positions. */
export async function createBasemap(theme: Theme, style: MapStyle) {
    const source = await getSource();
    const overview = style === 'overview';
    const palette = overview ? overviewPalettes : palettes;
    const colors = palette[theme] ?? palette.night;
    const layer = L.gridLayer({
        bounds, noWrap: true, tileSize, minZoom: -2, maxZoom: 7,
        keepBuffer: 2, updateWhenIdle: true, pane: 'tilePane'
    });
    layer.createTile = coords => createTile(source, colors, coords, overview);
    return {layer, colors, labels: source.labels};
}
