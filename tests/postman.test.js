import { expect, test } from 'vitest';
import { readFile } from 'node:fs/promises';
import { createApp } from '../src/app.js';
import { seed } from '../scripts/seed.js';
import { startServer, assertInventoryConsistent } from './helpers.js';
import { runPostmanWalkthrough } from './postmanRunner.js';

test('exported Postman walkthrough chains real API responses and supports a fresh second run', async () => {
  const collection = JSON.parse(await readFile(new URL('../docs/postman/MGMI.postman_collection.json', import.meta.url)));
  const reference = await readFile(new URL('../docs/API.md', import.meta.url), 'utf8');
  const endpoints = [...reference.matchAll(/^\| `((?:GET|POST) \/[^`]+)`/gm)].map((match) => match[1])
    .filter((endpoint) => endpoint !== 'POST /serials/verify');
  const requests = collection.item.flatMap((folder) => folder.item.map((item) => item.request));
  expect(endpoints).toHaveLength(22);
  for (const endpoint of endpoints) {
    const [method, path] = endpoint.split(' ');
    const pattern = new RegExp(`^${path.replace(/:[A-Za-z]+/g, '[^/]+')}$`);
    expect(requests.some((request) => request.method === method
      && pattern.test(request.url.replace('{{baseUrl}}', '').split('?')[0])), endpoint).toBe(true);
  }
  await seed(() => {});
  const server = await startServer(createApp({ apiKey: 'postman-test-key' }));
  try {
    const first = await runPostmanWalkthrough(server.url, 'postman-test-key');
    await assertInventoryConsistent();
    const second = await runPostmanWalkthrough(server.url, 'postman-test-key');
    expect(first.requests).toBe(requests.length);
    expect(first.checks).toBeGreaterThan(first.requests);
    expect(second).toEqual(first);
    await assertInventoryConsistent();
  } finally {
    await server.close();
  }
});
