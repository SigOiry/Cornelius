import { test, expect } from '@playwright/test';
import { withModuleTokens } from './module-tokens';
import { login, origin } from './env';

test('Tester sur le miroir affiche le trajet dans un miroir déjà ouvert', async ({
  page,
  context,
}) => {
  await login(page, '/admin');
  await expect(page.getByRole('button', { name: 'Modules', exact: true })).toBeVisible();
  const instance = await page.request.post('/api/admin/addons/instances', {
    headers: { origin },
    data: {
      addonId: 'transports_fvg',
      profileId: null,
      ref: 'bus-e2e',
      label: 'Bus miroir',
      config: {},
    },
  });
  expect(instance.status(), await instance.text()).toBe(201);
  const { id } = await instance.json();
  const mirror = await context.newPage();
  try {
    const socketPromise = mirror.waitForEvent('websocket', (socket) =>
      socket.url().endsWith('/events?role=kiosk'),
    );
    await mirror.goto('/');
    const socket = await socketPromise;
    await expect(mirror.getByText('En veille.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Modules', exact: true }).click();
    await page.locator('#module-transports_fvg > summary').click();
    const sent = page.waitForRequest((request) =>
      request.url().endsWith(`/instances/${id}/mirror-test`),
    );
    const cardEvent = socket.waitForEvent('framereceived', ({ payload }) =>
      String(payload).includes('Trajet vers Travail'),
    );
    await page.getByRole('button', { name: 'Tester sur le miroir', exact: true }).click();
    expect((await sent).postDataJSON()).toEqual({
      command: 'Quand est le prochain bus vers le travail',
    });
    await expect(page.getByText('Carte envoyée au miroir.')).toBeVisible();
    await cardEvent;
    await mirror.bringToFront();
    await expect(mirror.getByRole('heading', { name: 'Trajet vers Travail' })).toBeVisible();
    await expect(mirror.getByText('Bus 51', { exact: true })).toBeVisible();
  } finally {
    await mirror.close();
    await page.request.delete(`/api/admin/addons/instances/${id}`, { headers: { origin } });
  }
});

test('l’écran Modules propose la recherche d’arrêt et de direction sans soumettre le formulaire', async ({
  page,
}) => {
  await withModuleTokens(page);
  await login(page, '/admin');
  await page.getByRole('button', { name: 'Modules', exact: true }).click();
  await page.locator('#module-transit > summary').click();
  await expect(page.getByText('Météo Concept', { exact: true })).toBeVisible();
  await expect(page.getByText('Île-de-France Mobilités')).toBeVisible();

  await page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText('Île-de-France Mobilités', { exact: true }) })
    .getByRole('button', { name: 'Ajouter une source' })
    .click();
  const stop = page.getByLabel('Arrêt');
  const direction = page.getByLabel('Direction');
  await expect(stop).toBeVisible();
  await expect(direction).toBeDisabled();
  await page.getByLabel('Nom affiché').fill('Bus test');

  const url = page.url();
  await stop.fill('Hôtel de Ville');
  await page.getByRole('button', { name: 'Chercher' }).first().click();
  // La recherche ne doit jamais soumettre le formulaire parent ni naviguer.
  await expect(page).toHaveURL(url);
  await expect(stop).toHaveValue('Hôtel de Ville');
  await expect(direction).toBeDisabled();
  // L'arrêt est obligatoire : impossible d'enregistrer sans sélection.
  await expect(page.getByRole('button', { name: 'Ajouter', exact: true })).toBeDisabled();
});
