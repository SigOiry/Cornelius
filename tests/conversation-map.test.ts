import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConversationMap, mapRouteStyles } from '../web/components/ConversationMap.js';
import { Card } from '../web/components/Mirror.js';
import type { DisplayCard } from '../shared/types.js';
import { illustrationPrompt } from '../server/image-illustration.js';

const fixture: DisplayCard = {
  id: 'fixture',
  interactionId: 'fixture',
  profileId: null,
  profileEpoch: 0,
  contextVersion: 0,
  createdAt: 0,
  expiresAt: 1,
  sources: [],
  content: {
    cardType: 'module',
    schemaVersion: 1,
    addonId: 'fixture',
    instanceRef: null,
    title: 'Itinéraires fictifs',
    subtitle: null,
    description: null,
    primaryValue: null,
    items: [
      { label: 'Bus B', value: '14 min · 1 changement' },
      { label: 'Bus A', value: '10 min · direct' },
    ],
    sources: [],
    snapshotId: 'synthetic',
    stale: false,
    map: {
      label: 'Trajets de démonstration',
      routes: [
        {
          label: 'Bus A',
          points: [
            { lat: 0.1, lon: 0.2 },
            { lat: 0.2, lon: 0.3 },
          ],
        },
        {
          label: 'Bus B',
          color: '#67DFFF',
          points: [
            { lat: 0.1, lon: 0.2 },
            { lat: 0.3, lon: 0.2 },
          ],
        },
      ],
      markers: [
        { label: 'Domicile', kind: 'origin', lat: 0.1, lon: 0.2 },
        { label: 'Destination', kind: 'destination', lat: 0.2, lon: 0.3 },
      ],
    },
  },
};

test('les tuiles d’itinéraires fictifs lient les descriptions aux tracés par leur libellé et non leur position', () => {
  for (const secondary of [false, true]) {
    const markup = renderToStaticMarkup(createElement(Card, { card: fixture, secondary }));
    assert.match(
      markup,
      /<section[^>]*aria-label="Itinéraires fictifs".*<\/section><figure[^>]*aria-label="Trajets de démonstration"/u,
    );
    const lines = [
      ...markup.matchAll(/<polyline[^>]*stroke="(#[\da-f]+)"[^>]*><title>(Bus [AB])<\/title>/giu),
    ];
    assert.equal(lines.length, 2);
    assert.notEqual(lines[0]![1]?.toLowerCase(), lines[1]![1]?.toLowerCase());
    for (const [index, [, color, label]] of lines.entries()) {
      assert.match(
        markup,
        new RegExp(
          `<dt style="color:${color}"><span class="card-route-number"[^>]*${color}[^>]*>${index + 1}</span>\\s*${label}`,
          'u',
        ),
      );
    }
    assert.match(markup, /aria-label="Domicile".*aria-label="Destination"/u);
    assert.match(markup, /14 min · 1 changement.*10 min · direct/u);
    assert.doesNotMatch(markup, /https?:|<image\b|\b(?:src|href)=/iu);
  }
});

test('la carte d’itinéraires ne déclenche pas d’illustration générée', () => {
  assert.equal(illustrationPrompt(fixture), null);
});

test('un trajet partiel garde le numéro de l’option écrite', () => {
  if (fixture.content.cardType !== 'module' || !fixture.content.map) assert.fail();
  const { map } = fixture.content;
  const [route] = mapRouteStyles({ ...map, routes: [map.routes[0]!] }, ['Bus B', 'Bus A']);
  assert.equal(route?.number, 2);
});

test('un tracé franchit l’antiméridien par le chemin court même avec un repère à Greenwich', () => {
  const markup = renderToStaticMarkup(
    createElement(ConversationMap, {
      map: {
        label: 'Trajet',
        routes: [
          {
            label: 'Ligne',
            points: [
              { lat: 0, lon: 179.9 },
              { lat: 0, lon: -179.9 },
            ],
          },
        ],
        markers: [{ label: 'Greenwich', lat: 0, lon: 0, kind: 'stop' }],
      },
    }),
  );
  const points = /<polyline points="([^"]+)"/u.exec(markup)?.[1];
  assert.ok(points);
  const [first, second] = points.split(' ').map((point) => Number(point.split(',')[0]));
  assert.ok(Math.abs(first! - second!) < 1, points);
});
