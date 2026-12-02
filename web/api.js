export async function request(path, { body, apiKey = '' } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (apiKey) headers['x-api-key'] = apiKey;
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST', headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  return { status: response.status, ok: response.ok, data };
}

export function requireSuccess(response) {
  if (!response.ok) {
    const error = response.data.error;
    throw new Error(`${response.status} ${error?.code ?? 'REQUEST_FAILED'}: ${error?.message ?? 'Request failed.'}${response.status === 401 ? ' Enter a valid x-api-key and retry.' : ''}`);
  }
  return response.data;
}
