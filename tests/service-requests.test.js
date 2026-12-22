import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { installServiceRequests } from '../lib/service-requests.js';

function setup() {
  const routes = new Map();
  const app = Object.fromEntries(['get', 'post', 'patch'].map(method => [method, (path, ...handlers) => routes.set(method + path, handlers.at(-1))]));
  installServiceRequests(app, { requireAuth() {}, requireSupabase() { throw Object.assign(new Error('DB unavailable'), { status: 503 }); } });
  return routes;
}
function response() {
  return { statusCode: 200, status(n) { this.statusCode = n; return this; }, json(data) { this.data = data; return this; } };
}
test('catalog reports unavailable database', async () => {
  const res = response();
  await setup().get('get/api/service-catalog')({}, res);
  assert.equal(res.statusCode, 503);
});
test('invalid close ID is rejected', async () => {
  const res = response();
  await setup().get('patch/api/service-requests/:id/close')({ params: { id: '-1' } }, res);
  assert.equal(res.statusCode, 400);
});
test('all request endpoints are registered', () => {
  const routes = setup();
  for (const path of ['post/api/service-requests', 'get/api/service-requests/mine', 'get/api/service-requests/inbox']) assert.ok(routes.has(path));
});

test('service routes are installed after session middleware', async () => {
  const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  const authMiddleware = server.indexOf('return attachAuth(req, res, next);');
  const routes = server.indexOf('installServiceRequests(app, { requireAuth, requireSupabase });');
  assert.ok(authMiddleware >= 0 && routes > authMiddleware);
});
