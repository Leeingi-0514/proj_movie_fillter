import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../src/js/catalog.js';
const entry = { id:'test', theme:'horror', title:'테스트 영상', src:'assets/videos/horror/test.mp4', segments:'data/segments/test.json' };
test('catalog URL is anchored to the module so page location cannot request the removed asset path', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, new URL('../data/videos.json',import.meta.url).href);
    assert.equal(options.cache,'no-store');
    return {ok:true,json:async()=>({videos:[entry]})};
  });
  assert.deepEqual(await loadCatalog(),[entry]);
});
test('failed catalog HTTP responses produce a useful application error', async t => {
  t.mock.method(globalThis,'fetch',async()=>({ok:false}));
  await assert.rejects(loadCatalog(),/영상 목록/);
});
test('null, missing and malformed catalog arrays are rejected instead of leaving a broken list', async t => {
  for (const data of [null,{},[],{videos:null},{videos:[entry,entry]}]) {
    t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>data}));
    await assert.rejects(loadCatalog(),/영상 목록/);t.mock.restoreAll();
  }
});
