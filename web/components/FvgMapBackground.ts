import type { MapPoint } from '../../shared/addons';

// Contract: an optional, same-origin GeoJSON FeatureCollection. Positions are [lon, lat];
// each Feature has properties.kind (park, water, road) and a line or polygon geometry.
const kinds = ['park', 'water', 'road'] as const;
type Kind = (typeof kinds)[number];
type Position = [lon: number, lat: number];
type Shape = {
  kind: Kind;
  polygon: boolean;
  paths: Position[][];
  bounds: [west: number, south: number, east: number, north: number];
};
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_FEATURES = 6000;
const MAX_POSITIONS = 75000;
const object = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function parseBackground(value: unknown): Shape[] {
  const collection = object(value);
  if (
    collection?.type !== 'FeatureCollection' ||
    !Array.isArray(collection.features) ||
    collection.features.length > MAX_FEATURES
  ) {
    throw new Error('Invalid map background');
  }
  let positions = 0;
  const shapes: Shape[] = [];
  for (const raw of collection.features) {
    const feature = object(raw);
    const kind = object(feature?.properties)?.kind;
    if (feature?.type !== 'Feature' || (kind !== 'road' && kind !== 'water' && kind !== 'park')) {
      throw new Error('Invalid map feature');
    }
    const geometry = object(feature.geometry);
    const coordinates = geometry?.coordinates;
    const polygon = geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon';
    let parts: unknown[];
    switch (geometry?.type) {
      case 'LineString':
      case 'Polygon':
        parts = [coordinates];
        break;
      case 'MultiLineString':
      case 'MultiPolygon':
        if (!Array.isArray(coordinates)) throw new Error('Invalid map geometry');
        parts = coordinates;
        break;
      default:
        throw new Error('Invalid map geometry');
    }
    if (!parts.length) throw new Error('Empty map geometry');
    for (const part of parts) {
      const paths = polygon ? part : [part];
      if (!Array.isArray(paths) || !paths.length) throw new Error('Empty map shape');
      let west = Infinity;
      let south = Infinity;
      let east = -Infinity;
      let north = -Infinity;
      const lines = paths.map((path: unknown): Position[] => {
        if (!Array.isArray(path) || path.length < (polygon ? 4 : 2)) {
          throw new Error('Invalid map path');
        }
        positions += path.length;
        if (positions > MAX_POSITIONS) throw new Error('Map background has too many positions');
        const line = path.map((position: unknown): Position => {
          if (!Array.isArray(position) || position.length !== 2)
            throw new Error('Invalid position');
          const [lon, lat] = position;
          if (
            typeof lon !== 'number' ||
            !Number.isFinite(lon) ||
            Math.abs(lon) > 180 ||
            typeof lat !== 'number' ||
            !Number.isFinite(lat) ||
            Math.abs(lat) > 90
          ) {
            throw new Error('Invalid map position');
          }
          west = Math.min(west, lon);
          east = Math.max(east, lon);
          south = Math.min(south, lat);
          north = Math.max(north, lat);
          return [lon, lat];
        });
        if (polygon && (line[0]![0] !== line.at(-1)![0] || line[0]![1] !== line.at(-1)![1])) {
          throw new Error('Open polygon ring');
        }
        return line;
      });
      shapes.push({ kind, polygon, paths: lines, bounds: [west, south, east, north] });
    }
  }
  return shapes;
}

async function requestBackground() {
  const response = await fetch('/api/map-background/fvg', {
    mode: 'same-origin',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok || !response.body) return [];
  const reader = response.body.getReader();
  let size = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: string[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) return [];
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
  } finally {
    await reader.cancel();
  }
  return parseBackground(JSON.parse(chunks.join('')));
}

// Cache even absence/failure for the lifetime of the mirror page. Never send route data.
let cached: Promise<Shape[]> | undefined;
export function loadFvgMapBackground() {
  return (cached ??= requestBackground().catch(() => []));
}

export function projectBackground(
  shapes: Shape[],
  project: (point: MapPoint) => { x: number; y: number },
  width: number,
  height: number,
) {
  const lines: Record<Kind, string[]> = { park: [], water: [], road: [] };
  const areas: Record<Kind, string[]> = { park: [], water: [], road: [] };
  for (const {
    kind,
    paths,
    polygon,
    bounds: [west, south, east, north],
  } of shapes) {
    const nw = project({ lon: west, lat: north });
    const se = project({ lon: east, lat: south });
    // Cull before constructing SVG paths. The half-frame margin allows panning to either edge.
    if (
      Math.max(nw.x, se.x) < -width / 2 ||
      Math.min(nw.x, se.x) > width * 1.5 ||
      se.y < -height / 2 ||
      nw.y > height * 1.5
    )
      continue;
    const d = paths
      .map((path) => {
        const points = (polygon ? path.slice(0, -1) : path).map(([lon, lat]) => {
          const { x, y } = project({ lon, lat });
          return `${x.toFixed(2)},${y.toFixed(2)}`;
        });
        return `M${points.join(' ')}${polygon ? 'Z' : ''}`;
      })
      .join('');
    (polygon ? areas : lines)[kind].push(d);
  }
  return kinds.flatMap((kind) => [
    ...areas[kind].map((d) => ({ kind, d, polygon: true })),
    ...(lines[kind].length ? [{ kind, d: lines[kind].join(''), polygon: false }] : []),
  ]);
}
