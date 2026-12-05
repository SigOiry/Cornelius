#!/usr/bin/env python3
"""Build a lightweight FVG GeoJSON basemap from a local OSM PBF (pip install osmium)."""
import argparse
from collections import defaultdict
import json
from math import hypot
from pathlib import Path

import osmium

ROADS = ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential')
PARKS = {'forest', 'recreation_ground', 'village_green', 'grass'}
MAX_FEATURES = 6000
MAX_POINTS = 74000
MAX_BYTES = 2 * 1024 * 1024


def simplify(points, tolerance):
    if len(points) < 3:
        return points
    kept = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        left, right = stack.pop()
        x, y = points[left]
        dx, dy = points[right][0] - x, points[right][1] - y
        norm = dx * dx + dy * dy
        dist, index = tolerance * tolerance, None
        for i in range(left + 1, right):
            ox, oy = points[i][0] - x, points[i][1] - y
            t = min(1, max(0, (ox * dx + oy * dy) / norm)) if norm else 0
            d = (ox - t * dx) ** 2 + (oy - t * dy) ** 2
            if d > dist:
                dist, index = d, i
        if index is not None:
            kept.add(index)
            stack.extend(((left, index), (index, right)))
    return [points[i] for i in sorted(kept)]


def classify(tags, closed):
    if tags.get('natural') == 'coastline' or tags.get('waterway') in {'river', 'canal'}:
        return 'water', 'LineString', 0
    if closed and (tags.get('natural') == 'water' or tags.get('landuse') in {'reservoir', 'basin'}):
        return 'water', 'Polygon', 0
    if closed and (tags.get('landuse') in PARKS or tags.get('leisure') in {'park', 'nature_reserve'}):
        return 'park', 'Polygon', 2
    road = tags.get('highway', '').removesuffix('_link')
    if road in ROADS:
        return 'road', 'LineString', ROADS.index(road) + 1
    return None


def build(source):
    cells = defaultdict(list)
    for item in osmium.FileProcessor(str(source)).with_locations('sparse_mem_array').with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        chosen = classify(item.tags, item.is_closed())
        if not chosen or len(item.nodes) < 2 or not all(n.location.valid() for n in item.nodes):
            continue
        kind, form, rank = chosen
        points = list(dict.fromkeys((round(n.lon, 5), round(n.lat, 5)) for n in item.nodes))
        if len(points) < (3 if form == 'Polygon' else 2):
            continue
        start = points[0]
        distance = sum(hypot(a[0]-b[0], a[1]-b[1]) for a, b in zip(points, points[1:]))
        if distance < (0.008 if rank >= 6 else 0.0015):
            continue
        if form == 'Polygon':
            points.append(start)
        points = simplify(points, 0.00023 if rank < 6 else 0.00035)
        if len(points) < (4 if form == 'Polygon' else 2):
            continue
        cells[(kind, int(start[0]*12), int(start[1]*12))].append((rank, -distance, item.id, kind, form, points))
    # Keep detail distributed over the region instead of choosing only the longest urban ways.
    candidates = []
    for (kind, _, _), cell in cells.items():
        limit = {'road': 48, 'water': 7, 'park': 5}[kind]
        for index, value in enumerate(sorted(cell)[:limit]):
            rank, length, ident, kind, form, points = value
            candidates.append((index // 25, rank, length, ident, kind, form, points))
    output = []
    used = 0
    for _, _, _, _, kind, form, points in sorted(candidates):
        if len(output) >= MAX_FEATURES or len(points) + used > MAX_POINTS:
            break
        used += len(points)
        output.append({'type':'Feature', 'properties':{'kind':kind}, 'geometry':{
            'type':form, 'coordinates':[points] if form == 'Polygon' else points}})
    if not output:
        raise ValueError('No geographic features found')
    while output:
        payload = json.dumps({'type':'FeatureCollection', 'features':output}, separators=(',', ':')).encode()
        if len(payload) <= MAX_BYTES:
            return payload, len(output)
        del output[-max(1, len(output)//20):]
    raise ValueError('Basemap exceeds its size budget')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    payload, count = build(args.source)
    with args.output.open('xb') as out:
        out.write(payload)
    print(f'{count} OpenStreetMap features; {len(payload)} bytes')


if __name__ == '__main__':
    main()
