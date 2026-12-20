import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { publish } from './publish-annotation-assets.mjs';

const env = { AWS_ACCESS_KEY_ID: 'key', AWS_SECRET_ACCESS_KEY: 'secret', R2_ACCOUNT_ID: 'a'.repeat(32) };

test('require R2 credentials and an allowed language before accessing the bucket', () => {
  assert.throws(() => publish({ language: 'ja', env: {} }), /credentials/);
  assert.throws(() => publish({ language: '../other', env }), /language/);
});

for (const [language, compact] of [['ja', false], ['yue', false], ['ja', true]]) test(language + (compact ? ' v2' : ' v1') + ' publishes last with conditional writes and safe retries', t => {
  const label = compact ? 'v2' : 'v1';
  const target = label + '.json';
  const directory = mkdtempSync(join(tmpdir(), 'annotation-test-'));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  mkdirSync(join(directory, 'assets'));
  function file(role, text, suffix) {
    const sha256 = createHash('sha256').update(text).digest('hex');
    const path = 'assets/' + role + '-' + sha256 + (suffix ?? (role === 'notices' ? '.txt' : role === 'tokenizer' ? '.dict' : '.gz'));
    writeFileSync(join(directory, path), text);
    return { path, bytes: text.length, sha256 };
  }
  const roles = language === 'ja' ? ['readings', 'kana', 'words', 'tokenizer'] : ['trie', 'words'];
  const assets = Object.fromEntries(roles.map(role => [role, file(role, role)]));
  if (compact) {
    assets.readings = file('readings', gzipSync('data'));
    assets.readings.brotli = file('readings', brotliCompressSync('data'), '.br');
  }
  const notices = file('notices', 'c');
  const objects = new Map();
  const writes = [];
  const fail = code => ({ status: 254, stderr: 'An error occurred (' + code + ')' });
  let failure = 'denied';
  const run = (bin, args, options) => {
    assert.equal(bin, 'aws');
    assert.equal(args[0], 's3api');
    assert.equal(options.env.AWS_SECRET_ACCESS_KEY, env.AWS_SECRET_ACCESS_KEY);
    assert.ok(!args.includes(env.AWS_SECRET_ACCESS_KEY));
    const arg = flag => args[args.indexOf(flag) + 1];
    assert.equal(arg('--endpoint-url'), 'https://' + env.R2_ACCOUNT_ID + '.r2.cloudflarestorage.com');
    assert.equal(arg('--bucket'), 'camplingo-assets');
    const prefix = language + '-snap-annotator/';
    assert.ok(arg('--key').startsWith(prefix));
    const name = arg('--key').slice(prefix.length);
    const old = objects.get(name);
    if (args[1] === 'put-object') {
      if (name === notices.path && failure === 'upload') return fail('InternalError');
      assert.equal(arg(old ? '--if-match' : '--if-none-match'), old ? old.ETag : '*');
      assert.equal(args.includes(old ? '--if-none-match' : '--if-match'), false);
      assert.equal(arg('--cache-control'), name === target
        ? 'public, max-age=300, must-revalidate' : 'public, max-age=31536000, immutable');
      if (name === target && failure === 'race') return fail('PreconditionFailed');
      writes.push(name);
      objects.set(name, { body: readFileSync(arg('--body')), ETag: '"' + writes.length + '"' });
      return { status: 0, stdout: '{}' };
    }
    assert.equal(args[1], 'get-object');
    if (failure === 'denied') return fail('AccessDenied');
    if (!old) return fail('NoSuchKey');
    writeFileSync(args.at(-1), failure === 'corrupt' && name === notices.path ? 'damaged' : old.body);
    return { status: 0, stdout: JSON.stringify({ ETag: old.ETag }) };
  };
  function release(version) {
    writeFileSync(join(directory, target), JSON.stringify({
      schema: compact ? 2 : 1, language, version, snapshot: 'a'.repeat(64), assets, notices,
    }));
    publish({ directory, language, version, run, env, compact });
  }
  assert.throws(() => release('0.2.0'), /AccessDenied/);
  assert.equal(writes.length, 0);
  failure = 'upload';
  assert.throws(() => release('0.2.0'), /InternalError/);
  failure = 'corrupt';
  assert.throws(() => release('0.2.0'), /Read-back mismatch/);
  assert.equal(objects.has(target), false);
  failure = '';
  release('0.2.0');
  release('0.2.0');
  assert.deepEqual(writes, [...Object.values(assets).flatMap(a => a.brotli ? [a.brotli.path, a.path] : [a.path]), notices.path, label + '-0.2.0.json', target]);
  const count = writes.length;
  assets.words = file('words', 'changed');
  assert.throws(() => release('0.2.0'), /version bump/);
  failure = 'race';
  assert.throws(() => release('0.2.1'), /PreconditionFailed/);
  assert.equal(JSON.parse(objects.get(target).body).version, '0.2.0');
  failure = '';
  release('0.2.1');
  assert.deepEqual(writes.slice(count), [assets.words.path, label + '-0.2.1.json', target]);
  assert.throws(() => release('0.2.0'), /stale/);
  if (compact) {
    assert.equal(objects.has('v1.json'), false);
    assets.readings.brotli = file('readings', brotliCompressSync('wrong'), '.br');
    assert.throws(() => release('0.2.2'), /Brotli mismatch/);
    delete assets.readings.brotli;
  }
  assets.words.path = '../credentials';
  assert.throws(() => release('0.2.2'), /Unexpected path/);
});
