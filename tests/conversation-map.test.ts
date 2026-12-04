import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConversationMap } from '../web/components/ConversationMap.js';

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
