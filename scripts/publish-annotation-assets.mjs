// Run from a tested snap release checkout. No Cloud SDK or package installs
// are needed in the authenticated step. The workflow pins this script by SHA.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'https://storage.googleapis.com/camplingo-language-assets/';
const immutable = 'public, max-age=31536000, immutable';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const versionNumber = value => {
  if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('Invalid release version');
  return value.split('.').map(Number);
};

export async function publish({ directory, language, version, token, request = fetch }) {
  if (!token || !['ja', 'yue'].includes(language)) throw new Error('Missing publisher credentials or language');
  const prefix = base + language + '-snap-annotator/';
  const raw = readFileSync(join(directory, 'v1.json'));
  const manifest = JSON.parse(raw);
  const roles = language === 'ja' ? ['readings', 'kana', 'words', 'tokenizer'] : ['trie', 'words'];
  if (manifest.language !== language || manifest.schema !== 1 || manifest.version !== version ||
      Object.keys(manifest.assets).length !== roles.length || !/^[a-f0-9]{64}$/.test(manifest.snapshot)) {
    throw new Error('Unexpected release manifest');
  }
  const next = versionNumber(version);
  const auth = { Authorization: 'Bearer ' + token };
  async function read(name) {
    const response = await request(prefix + name, {
      headers: { ...auth, 'Cache-Control': 'no-cache' }, redirect: 'error', signal: AbortSignal.timeout(60000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('GET ' + name + ' failed: ' + response.status);
    return { bytes: Buffer.from(await response.arrayBuffer()), generation: response.headers.get('x-goog-generation') };
  }
  async function put(name, bytes, type, generation = '0', cache = immutable) {
    if (!generation) throw new Error('Missing object generation');
    const response = await request(prefix + name, {
      method: 'PUT', body: bytes, redirect: 'error', signal: AbortSignal.timeout(60000),
      headers: { ...auth, 'Content-Type': type, 'Cache-Control': cache, 'x-goog-if-generation-match': generation },
    });
    if (!response.ok) throw new Error('PUT ' + name + ' failed: ' + response.status);
    if (!(await read(name))?.bytes.equals(bytes)) throw new Error('Read-back mismatch for ' + name);
    console.log('Verified', name, bytes.length);
  }
  async function ensure(name, bytes, type) {
    const current = await read(name);
    if (!current) await put(name, bytes, type);
    else if (!current.bytes.equals(bytes)) throw new Error('Immutable object conflict: ' + name);
  }

  const current = await read('v1.json');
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
    await ensure(item.path, bytes, role === 'notices' ? 'text/plain; charset=utf-8' : 'application/octet-stream');
  }
  await ensure('v1-' + version + '.json', raw, 'application/json');
  if (!current?.bytes.equals(raw)) {
    await put('v1.json', raw, 'application/json', current ? current.generation : '0', 'public, max-age=300, must-revalidate');
  }
  console.log('Ready', prefix + 'v1.json');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { name, version } = JSON.parse(readFileSync('package.json'));
  const language = name.split('-')[0];
  if (process.env.GITHUB_REPOSITORY !== 'fullcells/' + language + '-snap-annotator') {
    throw new Error('Unexpected publisher repository');
  }
  await publish({ directory: 'releases/browser', language, version, token: process.env.GCS_ACCESS_TOKEN });
}
