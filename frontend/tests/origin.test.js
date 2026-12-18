import assert from 'node:assert/strict';
import test from 'node:test';
import { apiOrigin, receiptUrl } from '../src/api/origin.js';

test('web defaults to same-origin, Android requires an explicit remote HTTPS API', () => {
  assert.equal(apiOrigin(''), '');
  for (const origin of ['', 'http://test.example', 'https://localhost', 'https://user@test.example',
    'https://test.example/api', 'https://test.example/?x=1']) {
    assert.throws(() => apiOrigin(origin, true));
  }
  assert.equal(apiOrigin('https://test.example/', true), 'https://test.example');
});

test('signed receipts keep their query when shared from a separate frontend', () => {
  const path = '/api/files/4/pdf?expires=123&sig=456';
  assert.equal(receiptUrl('https://test.example', path), 'https://test.example' + path);
  assert.equal(receiptUrl('', ''), '');
  assert.throws(() => receiptUrl('', '//elsewhere.example'));
});
