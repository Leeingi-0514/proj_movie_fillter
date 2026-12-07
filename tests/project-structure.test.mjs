import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, readdir } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const local = value => value && !/^(?:[a-z]+:|#)/i.test(value);
async function exists(value, base) { await access(new URL(value.split(/[?#]/)[0], base)); }
test('all HTML entry points resolve their local styles, scripts and links after reorganization', async () => {
  for (const file of ['index.html','videos.html','player.html','review.html']) {
    const url = new URL(file, root), text = await readFile(url, 'utf8');
    for (const match of text.matchAll(/(?:src|href)="([^"]+)"/g)) if (local(match[1])) await exists(match[1], url);
  }
});
test('browser modules and stylesheet images resolve from their actual folders', async () => {
  for (const name of await readdir(new URL('src/js/', root))) {
    const url = new URL(`src/js/${name}`, root), text = await readFile(url, 'utf8');
    for (const match of text.matchAll(/import\s+(?:[^;]*?from\s+)?['"]([^'"]+)['"]/g)) if (local(match[1])) await exists(match[1], url);
  }
  for (const name of await readdir(new URL('src/css/', root))) {
    const url = new URL(`src/css/${name}`, root), text = await readFile(url, 'utf8');
    for (const match of text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) if (local(match[1])) await exists(match[1], url);
  }
});
test('web catalog references valid media, posters and its own segment files', async () => {
  const catalog = JSON.parse(await readFile(new URL('data/videos.json', root)));
  const segmentFiles = new Set();
  for (const video of catalog.videos) {
    assert.ok(!segmentFiles.has(video.segments)); segmentFiles.add(video.segments);
    const data = JSON.parse(await readFile(new URL(video.segments, root)));
    assert.ok(Array.isArray(data.segments));
    await exists(video.src, root); await exists(video.poster, root);
  }
});
