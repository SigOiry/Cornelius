import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { CardMap as MapData, MapPoint } from '../../shared/addons';
import { loadFvgMapBackground, projectBackground } from './FvgMapBackground';

const width = 360;
const height = 200;
const colors = ['#67dfff', '#ffb86b', '#a8e884', '#deafff', '#ff9fac', '#e9dc79'];
const dashes = [undefined, '10 5', '2 5', '12 5 2 5', '5 3 2 3', '4 6'];
const kinds = { origin: 'Départ', destination: 'Arrivée', stop: 'Arrêt', vehicle: 'Véhicule' };
const initialView = { x: width / 2, y: height / 2, zoom: 1 };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Palette, numéros et motifs communs à la carte, à sa légende et aux descriptions. */
export function mapRouteStyles(map: MapData, optionLabels?: readonly string[]) {
  const taken = new Set<string>();
  return map.routes.map((route, index) => {
    const color = [route.color, colors[index], ...colors].find(
      (candidate) => candidate !== undefined && !taken.has(candidate.toLowerCase()),
    )!;
    taken.add(color.toLowerCase());
    const optionIndex = optionLabels?.indexOf(route.label) ?? -1;
    return {
      label: route.label,
      number: (optionIndex < 0 ? index : optionIndex) + 1,
      color,
      dash: dashes[index],
    };
  });
}

/** Place la coupure dans le plus grand intervalle vide et déroule chaque tracé. */
function project(map: MapData) {
  const points = [...map.markers, ...map.routes.flatMap((route) => route.points)];
  const wrap = (lon: number) => ((lon % 360) + 360) % 360;
  const longitudes = points.map((point) => wrap(point.lon)).sort((a, b) => a - b);
  let cut = 0;
  let gap = -1;
  for (const [index, lon] of longitudes.entries()) {
    const next = longitudes[index + 1] ?? longitudes[0]! + 360;
    if (next - lon > gap) {
      cut = wrap(next);
      gap = next - lon;
    }
  }
  const referenceLat = points[0]?.lat ?? 0;
  const ratio = Math.max(0.01, Math.cos((referenceLat * Math.PI) / 180));
  const coordinates = ({ lat, lon }: MapPoint) => ({
    x: wrap(lon - cut) * ratio,
    y: referenceLat - lat,
  });
  const markers = map.markers.map(coordinates);
  const routes = map.routes.map((route) => {
    const result: { x: number; y: number }[] = [];
    for (const [index, point] of route.points.entries()) {
      const previous = route.points[index - 1];
      result.push(
        previous
          ? {
              x: result[index - 1]!.x + (wrap(point.lon - previous.lon + 180) - 180) * ratio,
              y: referenceLat - point.lat,
            }
          : coordinates(point),
      );
    }
    return result;
  });
  const raw = [...markers, ...routes.flat()];
  const bounds = raw.length ? raw : [{ x: 0, y: 0 }];
  const left = Math.min(...bounds.map((p) => p.x));
  const right = Math.max(...bounds.map((p) => p.x));
  const top = Math.min(...bounds.map((p) => p.y));
  const bottom = Math.max(...bounds.map((p) => p.y));
  const scale = Math.min(
    (width - 72) / Math.max(0.00005, right - left),
    (height - 72) / Math.max(0.00005, bottom - top),
  );
  const fit = ({ x, y }: { x: number; y: number }) => ({
    x: width / 2 + (x - (left + right) / 2) * scale,
    y: height / 2 + (y - (top + bottom) / 2) * scale,
  });
  const centerX = (left + right) / 2;
  const revolution = 360 * ratio;
  return {
    markers: markers.map(fit),
    routes: routes.map((route) => route.map(fit)),
    point: (point: MapPoint) => {
      const { x, y } = coordinates(point);
      // Le fond peut s'étendre de part et d'autre de la coupure du trajet.
      return fit({ x: x + Math.round((centerX - x) / revolution) * revolution, y });
    },
  };
}

export function ConversationMap({
  map,
  routes = mapRouteStyles(map),
  useFvgBackground = false,
}: {
  map: MapData;
  routes?: ReturnType<typeof mapRouteStyles>;
  useFvgBackground?: boolean;
}) {
  const projected = useMemo(() => project(map), [map]);
  const [background, setBackground] = useState<Awaited<ReturnType<typeof loadFvgMapBackground>>>(
    [],
  );
  useEffect(() => {
    if (!useFvgBackground || (!map.routes.length && !map.markers.length)) return;
    let active = true;
    void loadFvgMapBackground().then((result) => {
      if (active) setBackground(result);
    });
    return () => {
      active = false;
    };
  }, [useFvgBackground, map.routes.length, map.markers.length]);
  const backgroundPaths = useMemo(
    () =>
      useFvgBackground && (map.routes.length > 0 || map.markers.length > 0)
        ? projectBackground(background, projected.point, width, height)
        : [],
    [background, projected, useFvgBackground, map.routes.length, map.markers.length],
  );
  const geographic = backgroundPaths.length > 0;
  const [view, setView] = useState(initialView);
  const [selected, setSelected] = useState<number | null>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const marker = selected === null ? undefined : map.markers[selected];
  const observedAt = marker?.observedAt;
  const observedTime = observedAt ? Date.parse(observedAt) : NaN;
  const zoom = (factor: number) =>
    setView((old) => ({ ...old, zoom: clamp(old.zoom * factor, 1, 8) }));
  const pan = (dx: number, dy: number) =>
    setView((old) => ({
      ...old,
      x: clamp(old.x + dx / old.zoom, 0, width),
      y: clamp(old.y + dy / old.zoom, 0, height),
    }));
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start || event.pointerId !== start.id) return;
    const box = event.currentTarget.getBoundingClientRect();
    const pixels = Math.min(box.width / width, box.height / height);
    if (pixels > 0) pan((start.x - event.clientX) / pixels, (start.y - event.clientY) / pixels);
    drag.current = { id: start.id, x: event.clientX, y: event.clientY };
  };

  return (
    <figure
      className="conversation-map"
      aria-label={map.label}
      data-geographic={geographic || undefined}
    >
      <div className="conversation-map-toolbar">
        <span>{geographic ? 'Carte des itinéraires' : 'Carte schématique'}</span>
        <div>
          <button
            type="button"
            aria-label="Zoom arrière"
            onClick={() => zoom(1 / 1.5)}
            disabled={view.zoom <= 1}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Zoom avant"
            onClick={() => zoom(1.5)}
            disabled={view.zoom >= 8}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Recentrer la carte"
            onClick={() => setView(initialView)}
          >
            ⌖
          </button>
        </div>
      </div>
      <svg
        aria-label="Vue du trajet. Flèches pour déplacer la carte."
        tabIndex={0}
        viewBox={`${view.x - width / (2 * view.zoom)} ${view.y - height / (2 * view.zoom)} ${width / view.zoom} ${height / view.zoom}`}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const directions = {
            ArrowLeft: [-30, 0],
            ArrowRight: [30, 0],
            ArrowUp: [0, -30],
            ArrowDown: [0, 30],
          };
          const delta = directions[event.key as keyof typeof directions];
          if (!delta) return;
          event.preventDefault();
          pan(delta[0]!, delta[1]!);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        {geographic && (
          <g className="conversation-map-background" aria-hidden="true">
            {backgroundPaths.map(({ kind, d, polygon }, index) => (
              <path
                key={index}
                d={d}
                data-kind={kind}
                data-area={polygon || undefined}
                fillRule="evenodd"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        )}
        {routes.map((route, index) => (
          <polyline
            key={index}
            points={projected.routes[index]!.map(({ x, y }) => `${x},${y}`).join(' ')}
            fill="none"
            stroke={route.color}
            strokeWidth={Math.max(2.5, 5 - index * 0.5)}
            strokeDasharray={route.dash}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          >
            <title>{route.label}</title>
          </polyline>
        ))}
        {map.markers.map((pin, index) => {
          const { x, y } = projected.markers[index]!;
          const symbol = { origin: 'D', destination: 'A', stop: '•', vehicle: 'V' }[pin.kind];
          return (
            <g
              key={index}
              className="conversation-map-marker"
              role="button"
              tabIndex={0}
              aria-label={pin.label}
              aria-pressed={selected === index}
              transform={`translate(${x} ${y}) scale(${1 / view.zoom})`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setSelected(index)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                setSelected(index);
              }}
            >
              <title>{pin.label}</title>
              <circle r={15} fill="transparent" />
              <circle r={9} className="conversation-map-dot" data-kind={pin.kind} />
              <text dy="0.36em" textAnchor="middle" aria-hidden="true">
                {symbol}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        <div className="conversation-map-legend" aria-live="polite">
          {marker ? (
            <span>
              {kinds[marker.kind]} : {marker.label}
              {Number.isFinite(observedTime) && (
                <>
                  {' '}
                  · relevé{' '}
                  <time dateTime={observedAt}>
                    {new Date(observedTime).toLocaleString('fr-FR', {
                      timeZone: 'UTC',
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}{' '}
                    UTC
                  </time>
                </>
              )}
            </span>
          ) : routes.length ? (
            routes.map((route) => (
              <span key={route.number} className="conversation-map-leg">
                <span className="card-route-number" style={{ borderColor: route.color }}>
                  {route.number}
                </span>
                <svg className="conversation-map-swatch" viewBox="0 0 32 8" aria-hidden="true">
                  <path
                    d="M1 4h30"
                    stroke={route.color}
                    strokeWidth="2"
                    strokeDasharray={route.dash}
                  />
                </svg>
                {route.label}
              </span>
            ))
          ) : (
            'Sélectionnez un repère.'
          )}
        </div>
        {geographic && (
          <a
            className="conversation-map-attribution"
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
          >
            © OpenStreetMap contributors
          </a>
        )}
      </figcaption>
    </figure>
  );
}
