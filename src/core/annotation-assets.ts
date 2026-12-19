// Browser/worker-only subpath. Keep React, the engines and the dictionary data
// out of this module so apps can load just the selected language.
export type AnnotationLanguage = "ja" | "yue";
type FileInfo = { path: string; sha256: string; bytes: number };
type Manifest = {
  schema: 1;
  language: AnnotationLanguage;
  version: string;
  snapshot: string;
  notices: FileInfo;
  assets: Record<string, FileInfo>;
};
type Pack = { checked: number; manifest: Manifest; files: Record<string, Uint8Array<ArrayBuffer>> };

export interface AnnotationAssetProgress {
  phase: "checking" | "downloading" | "cached" | "preparing" | "ready";
  asset?: string;
  /** Includes bytes reused from storage. */
  completedBytes: number;
  totalBytes: number;
}

export interface AnnotationAssetOptions<L extends AnnotationLanguage> {
  language: L;
  /** Absolute manifest URL. Assets resolve beside it under assets/. */
  manifestUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: AnnotationAssetProgress) => void;
  /** Revalidate even if the cached manifest is less than a day old. */
  refresh?: boolean;
  /** Useful for testing or alternate transports. */
  fetch?: typeof fetch;
  /** Supply an equivalent SHA-256 implementation on non-secure local test origins. */
  sha256?: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
}

export interface AnnotationAssets<L extends AnnotationLanguage> {
  language: L;
  schema: 1;
  version: string;
  snapshot: string;
  noticesUrl: string;
  source: "network" | "cache" | "fallback";
  readJSON(name: string): Promise<unknown>;
  readBytes(name: string): Uint8Array<ArrayBuffer>;
}

const roles = { ja: ["readings", "kana", "words", "tokenizer"], yue: ["trie", "words"] };
const day = 86_400_000;
const hashPattern = /^[a-f0-9]{64}$/;

export function annotationManifestUrl(language: AnnotationLanguage): string {
  return "https://storage.googleapis.com/camplingo-language-assets/" + language + "-snap-annotator/v1.json";
}

function validateManifest(value: unknown, language: AnnotationLanguage): Manifest {
  const m = value as Manifest;
  if (m?.schema !== 1 || m.language !== language || !/^\d+\.\d+\.\d+$/.test(m.version) ||
      !hashPattern.test(m.snapshot) || !m.assets || Object.keys(m.assets).length !== roles[language].length) {
    throw new Error("Incompatible annotation manifest");
  }
  for (const role of [...roles[language], "notices"]) {
    const file = role === "notices" ? m.notices : m.assets[role];
    const suffix = role === "tokenizer" ? ".dict" : role === "notices" ? ".txt" : ".gz";
    if (!file || !hashPattern.test(file.sha256) ||
        file.path !== "assets/" + role + "-" + file.sha256 + suffix ||
        !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 32 * 1024 * 1024) {
      throw new Error("Invalid annotation asset: " + role);
    }
  }
  return m;
}

// One atomic record per manifest URL. A quota failure or interrupted upgrade
// leaves the previously verified generation intact.
async function storage(key: string, pack?: Pack): Promise<Pack | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("lingop-annotation-assets", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("packs");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onblocked = () => {
      req.onsuccess = () => req.result.close();
      reject(new Error("Annotation storage blocked"));
    };
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("packs", pack ? "readwrite" : "readonly");
      const table = tx.objectStore("packs");
      const request = pack ? table.put(pack, key) : table.get(key);
      tx.oncomplete = () => resolve(pack ? undefined : request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

async function readBounded(response: Response, limit: number, progress?: (n: number) => void) {
  if (!response.ok || !response.body) throw new Error("Annotation download failed: " + response.status);
  const reader = response.body.getReader();
  const bytes = new Uint8Array(limit);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > limit) throw new Error("Annotation asset exceeds declared size");
      bytes.set(value, offset);
      offset += value.byteLength;
      progress?.(offset);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return bytes.subarray(0, offset);
}

async function decodeJSON(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

export async function loadAnnotationAssets<L extends AnnotationLanguage>(
  options: AnnotationAssetOptions<L>,
): Promise<AnnotationAssets<L>> {
  const { language, signal, onProgress, sha256 = digest } = options;
  const url = new URL(options.manifestUrl ?? annotationManifestUrl(language));
  const request = options.fetch ?? fetch;
  const download = (target: URL, cache: RequestCache) => {
    const timeout = AbortSignal.timeout(30_000);
    return request(target, { cache, credentials: "omit", redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  };
  signal?.throwIfAborted();
  onProgress?.({ phase: "checking", completedBytes: 0, totalBytes: 0 });
  const previous = await storage(url.href).catch(() => undefined);
  let cached: Manifest | undefined;
  if (previous) {
    try { cached = validateManifest(previous.manifest, language); }
    catch { /* Treat malformed storage as a miss. */ }
  }

  async function prepare(manifest: Manifest, source: AnnotationAssets<L>["source"]): Promise<AnnotationAssets<L>> {
    const files: Pack["files"] = {};
    const decoded = new Map<string, unknown>();
    const totalBytes = Object.values(manifest.assets).reduce((sum, f) => sum + f.bytes, 0);
    let completedBytes = 0;
    let changed = source === "network";
    for (const name of roles[language]) {
      signal?.throwIfAborted();
      const file = manifest.assets[name]!;
      const old = cached?.assets[name]?.sha256 === file.sha256 ? previous?.files?.[name] : undefined;
      const valid = async (b: Uint8Array<ArrayBuffer>) =>
        b instanceof Uint8Array && b.byteLength === file.bytes && await sha256(b) === file.sha256;
      let bytes: Uint8Array<ArrayBuffer>;
      if (old && await valid(old)) {
        bytes = old;
        onProgress?.({ phase: "cached", asset: name, completedBytes: completedBytes + file.bytes, totalBytes });
      } else {
        if (source === "fallback") throw new Error("Incomplete offline annotation cache");
        changed = true;
        const response = await download(new URL(file.path, url), old ? "reload" : "default");
        bytes = await readBounded(response, file.bytes, n =>
          onProgress?.({ phase: "downloading", asset: name, completedBytes: completedBytes + n, totalBytes }));
        if (!await valid(bytes)) throw new Error("Annotation integrity check failed: " + name);
      }
      files[name] = bytes;
      completedBytes += file.bytes;
      onProgress?.({ phase: "preparing", asset: name, completedBytes, totalBytes });
      if (name !== "tokenizer") decoded.set(name, await decodeJSON(bytes));
    }
    const words = decoded.get("words") as { version?: string; rows?: unknown[]; schemaVersion?: number };
    if (words?.version !== manifest.snapshot || words.schemaVersion !== 1 || !Array.isArray(words.rows)) {
      throw new Error("Incompatible words2 snapshot");
    }
    signal?.throwIfAborted();
    if (changed) {
      await storage(url.href, { manifest, files, checked: Date.now() }).catch(() => undefined);
    }
    signal?.throwIfAborted();
    onProgress?.({ phase: "ready", completedBytes, totalBytes });
    return {
      language, schema: 1, version: manifest.version, snapshot: manifest.snapshot, source,
      noticesUrl: new URL(manifest.notices.path, url).href,
      async readJSON(name) {
        if (!decoded.has(name)) throw new Error("Missing JSON asset: " + name);
        return decoded.get(name);
      },
      readBytes(name) {
        if (!Object.hasOwn(files, name)) throw new Error("Missing binary asset: " + name);
        return files[name]!;
      },
    };
  }

  const age = Date.now() - (previous?.checked ?? 0);
  signal?.throwIfAborted();
  if (cached && !options.refresh && age >= 0 && age < day) return prepare(cached, "cache");
  try {
    const bytes = await readBounded(await download(url, "no-cache"), 64 * 1024);
    const manifest = validateManifest(JSON.parse(new TextDecoder().decode(bytes)), language);
    return await prepare(manifest, "network");
  } catch (error) {
    signal?.throwIfAborted();
    if (!cached) throw error;
    return prepare(cached, "fallback");
  }
}
