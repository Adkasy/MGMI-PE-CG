import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { runInNewContext } from 'node:vm';

// Executes only the small Postman script API used by our exported walkthrough.
// This is a contract check of the committed requests, not a general Postman runtime.
export async function runPostmanWalkthrough(baseUrl, apiKey = '') {
  const collection = JSON.parse(await readFile(new URL('../docs/postman/MGMI.postman_collection.json', import.meta.url)));
  const environment = JSON.parse(await readFile(new URL('../docs/postman/Local.postman_environment.json', import.meta.url)));
  if (!collection.info.schema.endsWith('/v2.1.0/collection.json')) throw new Error('Expected collection v2.1.');
  const values = new Map((collection.variable ?? []).map(({ key, value }) => [key, value]));
  for (const { key, value } of environment.values) values.set(key, value);
  values.set('baseUrl', baseUrl);
  values.set('apiKey', apiKey);
  const replaceIn = (text) => text.replace(/\{\{([^}]+)\}\}/g, (_, key) => {
    if (key === '$guid') return randomUUID();
    if (!values.has(key)) throw new Error(`Missing Postman variable: ${key}`);
    return String(values.get(key));
  });
  let checks = 0;
  let requests = 0;
  for (const folder of collection.item) {
    for (const item of folder.item) {
      const pm = {
        collectionVariables: { get: (key) => values.get(key), set: (key, value) => values.set(key, value) },
        variables: { replaceIn },
        test(name, fn) {
          try { fn(); checks++; }
          catch (error) { throw new Error(`${item.name}: ${name}: ${error.message}`, { cause: error }); }
        },
        expect(actual) {
          return { to: { eql(expected) {
            // JSON values cross VM realms; normalize their prototypes before comparison.
            if (!isDeepStrictEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)))) {
              throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
            }
          } } };
        },
      };
      const scripts = (phase) => {
        for (const event of item.event ?? []) {
          if (event.listen === phase) runInNewContext(event.script.exec.join('\n'), { pm }, { timeout: 1000 });
        }
      };
      scripts('prerequest');
      const headers = Object.fromEntries(item.request.header.map(({ key, value }) => [key, replaceIn(value)]));
      if (item.request.auth?.type !== 'noauth' && apiKey) headers['x-api-key'] = apiKey;
      const response = await fetch(replaceIn(item.request.url), {
        method: item.request.method, headers,
        ...(item.request.body ? { body: replaceIn(item.request.body.raw) } : {}),
      });
      const data = await response.json();
      pm.response = { code: response.status, json: () => data };
      scripts('test');
      requests++;
    }
  }
  return { requests, checks };
}
