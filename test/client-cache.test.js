import test from 'node:test';
import assert from 'node:assert/strict';

test('browser cache survives an upstream outage and a failed refresh never overwrites it', async t => {
  const day = '2026-01-01';
  let disk;
  const cache = { read: () => disk ?? null, write: text => { disk = text; } };
  globalThis.window = { currencyCalculatorCache: cache };
  t.after(() => { delete globalThis.window; });
  const api = t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (url.hostname.includes('ecb.')) throw new Error('offline');
    if (url.pathname.endsWith('/currencies')) {
      return Response.json([{iso_code:'USD', name:'US Dollar'}, {iso_code:'AAVE', name:'Aave'}]);
    }
    return Response.json([{base:'USD',quote:'AAVE',date:day,rate:0.01}]);
  });
  const { refreshData } = await import('../src/data.js?test-first');
  const data = await refreshData();
  assert.equal(data.degraded, true);
  assert.equal(data.catalog.length, 2);
  const before = disk;
  api.mock.mockImplementation(async () => { throw new Error('network down'); });
  // A new instance, as after closing and reopening the plugin.
  const reopened = await import('../src/data.js?test-offline');
  assert.deepEqual(reopened.readCache(), data);
  await assert.rejects(() => reopened.refreshData({force:true}));
  assert.equal(disk, before);
});
