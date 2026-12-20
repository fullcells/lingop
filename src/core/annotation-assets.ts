// Browser/worker-only subpath. Keep React, the engines and the dictionary data
// out of this module so apps can load just the selected language.
export type AnnotationLanguage = "ja" | "yue";
type FileInfo = { path: string; sha256: string; bytes: number };
type Manifest = {
  schema: 1 | 2;
  language: AnnotationLanguage;
  version: string;
  snapshot: string;
  notices: FileInfo;
  assets: Record<string, FileInfo & { brotli?: FileInfo }>;
};
type Pack = { brotli?: string[]; checked: number; manifest: Manifest; files: Record<string, Uint8Array<ArrayBuffer>> };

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
  /** Japanese only. Compact packs default to two bounded transfers. */
  concurrency?: 1 | 2;
  /** Opt into native Brotli with per-file gzip recovery for compact Japanese. */
  preferBrotli?: boolean;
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
  return "https://assets.lingo.camp/" + language + "-snap-annotator/v1.json";
}

function validateFile(file: FileInfo, role: string, suffix: string) {
  if (!file || !hashPattern.test(file.sha256) ||
      file.path !== "assets/" + role + "-" + file.sha256 + suffix ||
      !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 32 * 1024 * 1024) {
    throw new Error("Invalid annotation asset: " + role);
  }
}

function validateManifest(value: unknown, language: AnnotationLanguage, schema: 1 | 2): Manifest {
  const m = value as Manifest;
  if (m?.schema !== schema || m.language !== language || !/^\d+\.\d+\.\d+$/.test(m.version) ||
      !hashPattern.test(m.snapshot) || !m.assets || Object.keys(m.assets).length !== roles[language].length) {
    throw new Error("Incompatible annotation manifest");
  }
  for (const role of [...roles[language], "notices"]) {
    const file = role === "notices" ? m.notices : m.assets[role];
    const suffix = role === "tokenizer" ? ".dict" : role === "notices" ? ".txt" : ".gz";
    validateFile(file!, role, suffix);
    const alternate = m.assets[role]?.brotli;
    if (alternate !== undefined) {
      if (schema !== 2 || suffix !== ".gz") throw new Error("Unexpected Brotli variant");
      validateFile(alternate, role, ".br");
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

function supportsBrotli() {
  try { new DecompressionStream("brotli" as CompressionFormat); return true; }
  catch { return false; }
}

async function decodeJSON(bytes: Uint8Array<ArrayBuffer>, brotli: boolean, compact: boolean) {
  const codec = brotli ? "brotli" as CompressionFormat : "gzip";
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(codec));
  const data = await new Response(stream).json();
  // The public engine interface always receives the original v1 row shape.
  if (compact) {
    if (!Array.isArray(data) || !data.length) throw new Error("Empty compact readings");
    for (const row of data) {
      if (!Array.isArray(row) || !Array.isArray(row[0]) || !row[0].length) throw new Error("Bad reading");
      const surface = row[0].map((part: unknown) => {
        if (!Array.isArray(part) || typeof part[0] !== "string") throw new Error("Bad reading segment");
        return part[0];
      }).join("");
      row.unshift(surface);
    }
  }
  return data;
}

export async function loadAnnotationAssets<L extends AnnotationLanguage>(
  options: AnnotationAssetOptions<L>,
): Promise<AnnotationAssets<L>> {
  const { language, signal, onProgress, sha256 = digest } = options;
  const url = new URL(options.manifestUrl ?? annotationManifestUrl(language));
  const schema = language === "ja" && /\/v2(?:-\d+\.\d+\.\d+)?\.json$/.test(url.pathname) ? 2 : 1;
  const nativeBrotli = schema === 2 && supportsBrotli();
  const request = options.fetch ?? fetch;
  const download = (target: URL, cache: RequestCache, scope = signal) => {
    const timeout = AbortSignal.timeout(30_000);
    return request(target, { cache, credentials: "omit", redirect: "error",
      signal: scope ? AbortSignal.any([scope, timeout]) : timeout });
  };
  signal?.throwIfAborted();
  onProgress?.({ phase: "checking", completedBytes: 0, totalBytes: 0 });
  const previous = await storage(url.href).catch(() => undefined);
  let cached: Manifest | undefined;
  if (previous) {
    try { cached = validateManifest(previous.manifest, language, schema); }
    catch { /* Treat malformed storage as a miss. */ }
  }

  async function prepare(manifest: Manifest, source: AnnotationAssets<L>["source"]): Promise<AnnotationAssets<L>> {
    const files: Pack["files"] = {};
    const decoded = new Map<string, unknown>();
    const parallel = language === "ja" && (options.concurrency ?? (schema === 2 ? 2 : 1)) === 2;
    const queue = parallel ? ["readings", "tokenizer", "kana", "words"] : roles[language];
    const controller = new AbortController();
    const scope = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const brotli: string[] = [];
    const plans = queue.map(name => {
      const gzip = manifest.assets[name]!;
      const oldEntry = cached?.assets[name];
      const wasBr = Array.isArray(previous?.brotli) && previous.brotli.includes(name);
      const oldFile = wasBr ? oldEntry?.brotli : oldEntry;
      const reusable = oldFile && previous?.files?.[name] && oldFile.sha256 === (wasBr ? gzip.brotli : gzip)?.sha256;
      // Keep the codec of a valid saved file, even if a preference changed.
      const br = nativeBrotli && (reusable ? wasBr : options.preferBrotli) ? gzip.brotli : undefined;
      return { name, gzip, br, old: reusable && wasBr === !!br ? previous?.files?.[name] : undefined };
    });
    let totalBytes = plans.reduce((sum, p) => sum + (p.br ?? p.gzip).bytes, 0);
    let completedBytes = 0;
    let changed = source === "network";
    async function next() {
      while (plans.length) {
        scope.throwIfAborted();
        const { name, gzip, br, old } = plans.shift()!;
        let received = 0;
        const report = (phase: AnnotationAssetProgress["phase"], n = received) => {
          scope.throwIfAborted();
          completedBytes += n - received;
          received = n;
          onProgress?.({ phase, asset: name, completedBytes, totalBytes });
        };
        async function load(file: FileInfo, saved?: Uint8Array<ArrayBuffer>) {
          const valid = async (b: Uint8Array<ArrayBuffer>) =>
            b instanceof Uint8Array && b.byteLength === file.bytes && await sha256(b) === file.sha256;
          let bytes: Uint8Array<ArrayBuffer>;
          if (saved && await valid(saved)) {
            bytes = saved;
            report("cached", file.bytes);
          } else {
            scope.throwIfAborted();
            if (source === "fallback") throw new Error("Incomplete offline annotation cache");
            changed = true;
            const response = await download(new URL(file.path, url), saved ? "reload" : "default", scope);
            bytes = await readBounded(response, file.bytes, n => report("downloading", n));
            if (!await valid(bytes)) throw new Error("Annotation integrity check failed: " + name);
          }
          report("preparing");
          scope.throwIfAborted();
          if (name !== "tokenizer") {
            decoded.set(name, await decodeJSON(bytes, file === br, schema === 2 && name === "readings"));
          }
          files[name] = bytes;
        }
        if (!br) await load(gzip, old);
        else {
          try {
            await load(br, old);
            brotli.push(name);
          } catch (error) {
            scope.throwIfAborted();
            if (source === "fallback") throw error;
            // Account for the bytes already transferred. Retry this file only.
            totalBytes += received + gzip.bytes - br.bytes;
            received = 0;
            await load(gzip);
          }
        }
      }
    }
    try {
      await Promise.all(parallel ? [next(), next()] : [next()]);
    } catch (error) {
      controller.abort();
      throw error;
    }
    const words = decoded.get("words") as { version?: string; rows?: unknown[]; schemaVersion?: number };
    if (words?.version !== manifest.snapshot || words.schemaVersion !== 1 || !Array.isArray(words.rows)) {
      throw new Error("Incompatible words2 snapshot");
    }
    signal?.throwIfAborted();
    if (changed) {
      await storage(url.href, { manifest, files, brotli, checked: Date.now() }).catch(() => undefined);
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
    const manifest = validateManifest(JSON.parse(new TextDecoder().decode(bytes)), language, schema);
    return await prepare(manifest, "network");
  } catch (error) {
    signal?.throwIfAborted();
    if (!cached) throw error;
    return prepare(cached, "fallback");
  }
}
