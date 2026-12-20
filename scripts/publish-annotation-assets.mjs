// Run only from a tested snap release. Use the GitHub runner's AWS CLI v2
// for S3 signing, with credentials supplied only to the pinned publish step.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const bucket = 'camplingo-assets';
const immutable = 'public, max-age=31536000, immutable';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const versionNumber = value => {
  if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('Invalid release version');
  return value.split('.').map(Number);
};

export function publish({ directory, language, version, compact = false, env = process.env, run = spawnSync }) {
  if ((compact && language !== 'ja') || !['ja', 'yue'].includes(language) || !/^[a-f0-9]{32}$/.test(env.R2_ACCOUNT_ID) ||
      !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
    throw new Error('Missing R2 credentials or invalid language');
  }
  const scratch = mkdtempSync(join(tmpdir(), 'snap-publish-'));
  const path = join(scratch, 'object');
  const prefix = language + '-snap-annotator/';
  function object(operation, name, args) {
    const result = run('aws', [
      's3api', operation, '--region', 'auto', '--output', 'json', '--no-cli-pager',
      '--endpoint-url', 'https://' + env.R2_ACCOUNT_ID + '.r2.cloudflarestorage.com',
      '--bucket', bucket, '--key', prefix + name, ...args,
    ], {
      encoding: 'utf8', timeout: 90000, env: {
        PATH: env.PATH, HOME: env.HOME,
        AWS_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY,
        AWS_EC2_METADATA_DISABLED: 'true', AWS_REQUEST_CHECKSUM_CALCULATION: 'when_required',
        AWS_RESPONSE_CHECKSUM_VALIDATION: 'when_required',
      },
    });
    if (result.status === 0) return JSON.parse(result.stdout);
    // Treat only an explicit missing key as absent. Never log signed requests.
    const code = result.stderr?.match(/An error occurred \(([A-Za-z0-9]+)\)/)?.[1];
    if (operation === 'get-object' && code === 'NoSuchKey') return null;
    throw new Error(operation + ' ' + name + ' failed: ' + (code || 'check AWS CLI v2 and R2 connectivity'));
  }
  function read(name) {
    rmSync(path, { force: true });
    const result = object('get-object', name, [path]);
    if (!result) return null;
    if (!result.ETag) throw new Error('Missing object ETag');
    return { bytes: readFileSync(path), etag: result.ETag };
  }
  function put(name, bytes, type, etag, cache = immutable) {
    writeFileSync(path, bytes);
    object('put-object', name, [
      '--body', path, '--content-type', type, '--cache-control', cache,
      ...(etag ? ['--if-match', etag] : ['--if-none-match', '*']),
    ]);
    if (!read(name)?.bytes.equals(bytes)) throw new Error('Read-back mismatch for ' + name);
    console.log('Verified', name, bytes.length);
  }
  try {
    publishPack({ directory, language, version, compact, read, put });
    console.log('Ready', 'https://assets.lingo.camp/' + prefix + (compact ? 'v2.json' : 'v1.json'));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function publishPack({ directory, language, version, compact, read, put }) {
  const label = compact ? 'v2' : 'v1';
  const target = label + '.json';
  const raw = readFileSync(join(directory, target));
  const manifest = JSON.parse(raw);
  const roles = language === 'ja' ? ['readings', 'kana', 'words', 'tokenizer'] : ['trie', 'words'];
  if (manifest.language !== language || manifest.schema !== (compact ? 2 : 1) || manifest.version !== version ||
      Object.keys(manifest.assets).length !== roles.length || !/^[a-f0-9]{64}$/.test(manifest.snapshot)) {
    throw new Error('Unexpected release manifest');
  }
  const next = versionNumber(version);
  function ensure(name, bytes, type) {
    const current = read(name);
    if (!current) put(name, bytes, type);
    else if (!current.bytes.equals(bytes)) throw new Error('Immutable object conflict: ' + name);
  }

  const current = read(target);
  if (current) {
    const old = versionNumber(JSON.parse(current.bytes).version);
    const difference = next.map((n, i) => n - old[i]).find(n => n !== 0);
    if (difference < 0) throw new Error('Refusing a stale release');
    if (!difference && !current.bytes.equals(raw)) throw new Error('Release changed without a version bump');
  }
  // Explicit allowlist. Never synchronize a workspace, directory, JS or credentials.
  for (const role of [...roles, 'notices']) {
    const item = role === 'notices' ? manifest.notices : manifest.assets[role];
    const extension = role === 'tokenizer' ? 'dict' : role === 'notices' ? 'txt' : 'gz';
    if (!/^[a-f0-9]{64}$/.test(item.sha256) || item.path !== 'assets/' + role + '-' + item.sha256 + '.' + extension) {
      throw new Error('Unexpected path for ' + role);
    }
    const bytes = readFileSync(join(directory, item.path));
    if (bytes.length !== item.bytes || hash(bytes) !== item.sha256) throw new Error('Corrupt ' + role);
    if (item.brotli !== undefined) {
      const br = item.brotli;
      if (!compact || extension !== 'gz' || !/^[a-f0-9]{64}$/.test(br.sha256) ||
          br.path !== 'assets/' + role + '-' + br.sha256 + '.br') throw new Error('Unexpected Brotli path');
      const compressed = readFileSync(join(directory, br.path));
      const limit = { maxOutputLength: 64 * 1024 * 1024 };
      if (compressed.length !== br.bytes || hash(compressed) !== br.sha256 ||
          !brotliDecompressSync(compressed, limit).equals(gunzipSync(bytes, limit))) {
        throw new Error('Brotli mismatch for ' + role);
      }
      ensure(br.path, compressed, 'application/octet-stream');
    }
    ensure(item.path, bytes, role === 'notices' ? 'text/plain; charset=utf-8' : 'application/octet-stream');
  }
  ensure(label + '-' + version + '.json', raw, 'application/json');
  if (!current?.bytes.equals(raw)) {
    put(target, raw, 'application/json', current?.etag, 'public, max-age=300, must-revalidate');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { name, version } = JSON.parse(readFileSync('package.json'));
  const language = name.split('-')[0];
  if (name !== language + '-snap-annotator' || process.env.GITHUB_REPOSITORY !== 'fullcells/' + name) {
    throw new Error('Unexpected publisher repository');
  }
  publish({ directory: 'releases/browser', language, version, compact: process.argv.includes('--compact') });
}
