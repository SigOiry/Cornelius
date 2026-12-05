import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddonDefinition } from '../shared/addons.js';
import { createTestModule } from '../server/addons/testing.js';
import demoAddon from './helpers/demo-addon/index.js';

const demo = demoAddon as unknown as AddonDefinition;
const map = {
  label: 'Trajet de démonstration',
  routes: [
    {
      label: 'Bus 10',
      color: '#67DFFF',
      points: [
        { lat: 45.95, lon: 13.47 },
        { lat: 45.97, lon: 13.5 },
      ],
    },
  ],
  markers: [
    {
      label: 'Bus 10',
      kind: 'vehicle' as const,
      lat: 45.96,
      lon: 13.49,
      observedAt: '2026-12-04T07:00:00Z',
    },
  ],
};

function setup(t: Parameters<typeof createTestModule>[0], sample: typeof map) {
  return createTestModule(
    t,
    {
      ...demo,
      present(snapshot, context) {
        return { ...demo.present(snapshot, context), ...(context.cardMaps ? { map: sample } : {}) };
      },
    },
    { routes: { '/parkings/': { name: 'Gare', available: 4 } } },
  );
}

test('la carte du miroir reçoit la carte géographique mais pas le résultat vocal', async (t) => {
  const f = setup(t, map);
  const { outcome, tool } = await f.invoke();
  assert.deepEqual(f.contract(outcome), []);
  assert.ok(outcome.ok);
  assert.deepEqual(outcome.card.map, map);
  assert.doesNotMatch(JSON.stringify(tool), /Trajet de démonstration|13\.49/u);
});

test('les coordonnées du relevé d’une carte ne partent pas vers le modèle', async (t) => {
  const f = createTestModule(
    t,
    {
      ...demo,
      dataSchema: {
        ...demo.dataSchema,
        properties: { ...(demo.dataSchema.properties as object), geometry: { type: 'object' } },
      },
      async collect(context) {
        const sample = await demo.collect(context);
        return { ...sample, data: { ...sample.data, geometry: map } };
      },
      present(snapshot, context) {
        assert.equal(context.cardMaps, true);
        return { ...demo.present(snapshot, context), map: snapshot.data!.geometry as typeof map };
      },
    },
    { routes: { '/parkings/': { name: 'Gare', available: 4 } } },
  );
  const { outcome, tool } = await f.invoke();
  assert.ok(outcome.ok);
  assert.equal(outcome.card.snapshotId, outcome.snapshot.snapshotId);
  assert.deepEqual(outcome.card.map, map);
  assert.equal(tool.result?.data, null);
  assert.equal(tool.summary, outcome.presentation.summary);
});

test('une carte géographique hors contrat est refusée', async (t) => {
  const f = setup(t, { ...map, markers: [{ ...map.markers[0]!, lat: 95 }] });
  const outcome = await f.read();
  assert.ok(!outcome.ok);
  assert.equal(outcome.error.code, 'malformed');
});

test('une route ne peut pas faire charger une image ou un style externe', async (t) => {
  const f = setup(t, {
    ...map,
    routes: [{ ...map.routes[0]!, color: 'url(https://example.org/map)' }],
  });
  const outcome = await f.read();
  assert.ok(!outcome.ok);
  assert.equal(outcome.error.code, 'malformed');
});
