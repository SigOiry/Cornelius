import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.js';

const data = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [13.76, 45.65],
          [13.77, 45.66],
        ],
      },
    },
  ],
};

test('le fond FVG est optionnel, local, borné et ne reçoit aucune coordonnée', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'cornelius-map-'));
  try {
    const path = join(tmp, 'fvg.geojson');
    const base = {
      databasePath: ':memory:',
      adminPassword: 'local-fixture-only',
      origins: [],
      secureCookies: false,
    };
    await writeFile(path, JSON.stringify(data));
    for (const [file, expected] of [
      [undefined, 404],
      [path, 200],
    ] as const) {
      const { app } = await createApp({ ...base, ...{ fvgMapFile: file } });
      try {
        const result = await app.inject('/api/map-background/fvg');
        assert.equal(result.statusCode, expected);
        if (expected === 200) {
          assert.match(result.headers['content-type'] ?? '', /geo\+json/);
          assert.deepEqual(result.json(), data);
          assert.equal((await app.inject('/api/map-background/fvg?lat=45&lon=13')).statusCode, 400);
        }
      } finally {
        await app.close();
      }
    }
    await writeFile(path, Buffer.alloc(2 * 1024 * 1024 + 1, 32));
    const { app } = await createApp({ ...base, ...{ fvgMapFile: path } });
    try {
      assert.equal((await app.inject('/api/map-background/fvg')).statusCode, 404);
    } finally {
      await app.close();
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
