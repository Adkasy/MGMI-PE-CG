import { expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { seed } from '../scripts/seed.js';
import { startServer, assertInventoryConsistent } from './helpers.js';
import { runPostmanWalkthrough } from './postmanRunner.js';

test('exported Postman walkthrough chains real API responses and supports a fresh second run', async () => {
  await seed(() => {});
  const server = await startServer(createApp({ apiKey: 'postman-test-key' }));
  try {
    const first = await runPostmanWalkthrough(server.url, 'postman-test-key');
    const second = await runPostmanWalkthrough(server.url, 'postman-test-key');
    expect(first.requests).toBeGreaterThan(20);
    expect(first.checks).toBeGreaterThan(first.requests);
    expect(second).toEqual(first);
    await assertInventoryConsistent();
  } finally {
    await server.close();
  }
});
