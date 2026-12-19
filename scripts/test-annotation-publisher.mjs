import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { publish } from './publish-annotation-assets.mjs';

test('publish last, retry interrupted uploads, reuse unchanged assets and reject rollback', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'annotation-test-'));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  mkdirSync(join(directory, 'assets'));
  function file(role, text) {
    const sha256 = createHash('sha256').update(text).digest('hex');
    const path = 'assets/' + role + '-' + sha256 + (role === 'notices' ? '.txt' : '.gz');
    writeFileSync(join(directory, path), text);
    return { path, bytes: text.length, sha256 };
  }
  const assets = { trie: file('trie', 'a'), words: file('words', 'b') };
  const notices = file('notices', 'c');
  const objects = new Map();
  const writes = [];
  let failure = notices.path;
  const request = async (url, { method, headers, body }) => {
    const name = url.split('/yue-snap-annotator/')[1];
    const old = objects.get(name);
    if (method === 'PUT') {
      if (name === failure) return new Response('', { status: 500 });
      assert.equal(headers['x-goog-if-generation-match'], old ? old.id : '0');
      assert.equal(headers['Cache-Control'].includes('immutable'), name !== 'v1.json');
      writes.push(name);
      objects.set(name, { body, id: String(writes.length) });
      return new Response('');
    }
    return old ? new Response(old.body, { headers: { 'x-goog-generation': old.id } }) : new Response('', { status: 404 });
  };
  function run(version) {
    writeFileSync(join(directory, 'v1.json'), JSON.stringify({
      schema: 1, language: 'yue', version, snapshot: 'a'.repeat(64), assets, notices,
    }));
    return publish({ directory, language: 'yue', version, request, token: 'test' });
  }
  await assert.rejects(run('0.2.0'), /500/);
  assert.equal(objects.has('v1.json'), false);
  failure = '';
  await run('0.2.0');
  await run('0.2.0');
  assert.deepEqual(writes, [assets.trie.path, assets.words.path, notices.path, 'v1-0.2.0.json', 'v1.json']);
  assets.words = file('words', 'changed');
  await assert.rejects(run('0.2.0'), /version bump/);
  await run('0.2.1');
  assert.deepEqual(writes.slice(5), [assets.words.path, 'v1-0.2.1.json', 'v1.json']);
  await assert.rejects(run('0.2.0'), /stale/);
});
