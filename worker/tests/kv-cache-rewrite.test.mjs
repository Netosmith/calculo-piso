import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRewriteFreightCache } from '../src/controllers/portal-gateway.js';

const NOW = 1_800_000_000_000;
const data = [{ id: 1, status: 'LIBERADO' }];

test('regrava quando não há cache válido', () => {
  assert.equal(shouldRewriteFreightCache(null, data, NOW), true);
  assert.equal(shouldRewriteFreightCache({}, data, NOW), true);
  assert.equal(shouldRewriteFreightCache({ data }, data, NOW), true);
});

test('não regrava conteúdo igual dentro do intervalo mínimo', () => {
  const cached = { cachedAt: NOW - 60_000, data: [{ id: 1, status: 'LIBERADO' }] };
  assert.equal(shouldRewriteFreightCache(cached, data, NOW), false);
});

test('regrava quando o conteúdo mudou, mesmo dentro do intervalo', () => {
  const cached = { cachedAt: NOW - 60_000, data: [{ id: 1, status: 'BLOQUEADO' }] };
  assert.equal(shouldRewriteFreightCache(cached, data, NOW), true);
});

test('regrava após o intervalo mínimo, mesmo sem mudança', () => {
  const cached = { cachedAt: NOW - 5 * 60_000, data: [{ id: 1, status: 'LIBERADO' }] };
  assert.equal(shouldRewriteFreightCache(cached, data, NOW), true);
});
