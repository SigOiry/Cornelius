import type { AddonDefinition } from '#cornelius/addons';

const addon: AddonDefinition<Record<string, never>, { query: string }> = {
  id: 'transports_fvg',
  apiVersion: 1,
  version: '2.0.0',
  sourceLabel: 'Bus test',
  configVersion: 1,
  configSchema: { type: 'object', additionalProperties: false },
  configDefaults: {},
  dataVersion: 1,
  dataSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  freshMs: 30_000,
  tools: [
    {
      name: 'trip',
      description: 'Trouver un trajet',
      query: { maxLength: 100 },
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['instanceRef', 'query'],
        properties: { instanceRef: { type: ['string', 'null'] }, query: { type: 'string' } },
      },
    },
  ],
  async collect({ query }) {
    return { data: { query: query ?? 'inconnue' }, source: { provider: 'test', sourceId: 'trip' } };
  },
  present({ data }) {
    return {
      title: 'Trajet vers ' + data?.query,
      primaryValue: 'Bus 51',
      subtitle: null,
      description: 'Trajet du module de test.',
      items: [],
      summary: 'Bus 51',
      sources: ['test'],
    };
  },
};

export default addon;
