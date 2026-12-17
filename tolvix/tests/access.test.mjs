import test from 'node:test';
import assert from 'node:assert/strict';
import { withOperatorAccess } from '../src/access.mjs';

const fixture = 'synthetic-only-operator-fixture'.repeat(2);
const request = (token, method = 'POST') => new Request('https://example.invalid/', {
  method, headers: token ? { Authorization: 'Bearer ' + token } : {},
});

test('unknown configuration or caller never invokes the handler', async () => {
  let calls = 0;
  const handle = () => { calls++; throw Error('unexpected'); };
  for (const [req, key, status] of [
    [request(fixture), undefined, 503],
    [request(fixture), 'short', 503],
    [request(), fixture, 401],
    [request('other'), fixture, 401],
    [request(fixture, 'GET'), fixture, 405],
  ]) {
    assert.equal((await withOperatorAccess(req, key, handle)).status, status);
  }
  assert.equal(calls, 0);
});

test('only the configured local fixture can reach the stub', async () => {
  const response = await withOperatorAccess(request(fixture), fixture, async () => new Response('fixture'));
  assert.equal(await response.text(), 'fixture');
});
