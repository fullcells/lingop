import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { annotationManifestUrl, loadAnnotationAssets } from "./annotation-assets.js";

it("defaults to the public R2 manifest for each language", () => {
  for (const language of ["ja", "yue"] as const) {
    expect(annotationManifestUrl(language)).toBe(`https://assets.lingo.camp/${language}-snap-annotator/v1.json`);
  }
});

function fixture() {
  const files = new Map<string, Buffer>();
  function put(name: string, data: unknown) {
    const bytes = gzipSync(JSON.stringify(data));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const path = "assets/" + name + "-" + sha256 + (name === "notices" ? ".txt" : ".gz");
    files.set(path, bytes);
    return { path, sha256, bytes: bytes.length };
  }
  const snapshot = "a".repeat(64);
  const manifest = {
    schema: 1, language: "yue", version: "0.2.0", snapshot,
    assets: { trie: put("trie", { word: 1 }), words: put("words", { version: snapshot, schemaVersion: 1, rows: [] }) },
    notices: put("notices", "notice"),
  };
  const fetch = vi.fn(async (input: URL | string | Request) => {
    const url = String(input);
    if (url.endsWith("/v1.json")) return Response.json(manifest);
    const file = files.get(url.slice(url.indexOf("assets/")));
    return file ? new Response(new Uint8Array(file)) : new Response("", { status: 404 });
  });
  return { manifest, files, options: { language: "yue" as const, manifestUrl: "https://example.org/yue/v1.json", fetch } };
}

describe("annotation assets without browser storage", () => {
  it("checks digests, reports bytes and decodes JSON without a provider", async () => {
    const { options, manifest } = fixture();
    const progress = vi.fn();
    const assets = await loadAnnotationAssets({ ...options, onProgress: progress });
    expect(await assets.readJSON("trie")).toEqual({ word: 1 });
    expect(assets.noticesUrl).toBe("https://example.org/yue/" + manifest.notices.path);
    expect(options.fetch).toHaveBeenCalledTimes(3);
    const size = manifest.assets.trie.bytes + manifest.assets.words.bytes;
    expect(progress).toHaveBeenLastCalledWith({ phase: "ready", completedBytes: size, totalBytes: size });
  });
  it.each(["language", "schema", "path", "size"])("refuses incompatible %s before fetching any files", async key => {
    const { manifest, options } = fixture();
    if (key === "language") manifest.language = "ja";
    if (key === "schema") manifest.schema = 2;
    if (key === "path") manifest.assets.words.path = "https://untrusted.example/words";
    if (key === "size") manifest.assets.trie.bytes = 100_000_000;
    await expect(loadAnnotationAssets(options)).rejects.toThrow(/manifest|asset/);
    expect(options.fetch).toHaveBeenCalledTimes(1);
  });
  it.each([0, 1, -1])("rejects damaged downloads with length difference %i", async difference => {
    const { files, manifest, options } = fixture();
    files.set(manifest.assets.trie.path, Buffer.alloc(manifest.assets.trie.bytes + difference));
    await expect(loadAnnotationAssets(options)).rejects.toThrow(/integrity|size/);
  });
  it("aborts between assets", async () => {
    const { options } = fixture();
    const controller = new AbortController();
    await expect(loadAnnotationAssets({ ...options, signal: controller.signal, onProgress(event) {
      if (event.phase === "preparing") controller.abort();
    } })).rejects.toMatchObject({ name: "AbortError" });
    expect(options.fetch).toHaveBeenCalledTimes(2);
  });
});

function japanese() {
  const blobs = new Map<string, Uint8Array<ArrayBuffer>>();
  function put(role: string, data: unknown) {
    const suffix = role === "tokenizer" ? "dict" : role === "notices" ? "txt" : "gz";
    const bytes = new Uint8Array(gzipSync(JSON.stringify(data)));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const path = "assets/" + role + "-" + sha256 + "." + suffix;
    blobs.set(path, bytes);
    return { path, sha256, bytes: bytes.length };
  }
  const snapshot = "b".repeat(64);
  const manifest = {
    schema: 2, language: "ja", version: "0.4.1", snapshot,
    assets: {
      readings: put("readings", [[[["食", "た"], ["べる"]], "eat"], [[["猫", "ねこ"]]]]),
      tokenizer: put("tokenizer", "dictionary"), kana: put("kana", {}),
      words: put("words", { version: snapshot, schemaVersion: 1, rows: [] }),
    },
    notices: put("notices", "credits"),
  };
  const manifestUrl = "https://example.org/ja/v2.json";
  const serve = (target: URL | RequestInfo) => String(target) === manifestUrl
    ? Response.json(manifest)
    : new Response(blobs.get(String(target).split("/ja/")[1]!)!);
  return { options: { language: "ja" as const, manifestUrl }, manifest, serve };
}

describe("Japanese compact dictionaries", () => {
  it("overlaps exactly two transfers, restores spelling and reports monotonic combined bytes", async () => {
    const { options, manifest, serve } = japanese();
    const start: string[] = [];
    let active = 0, peak = 0;
    const progress: number[] = [];
    const pack = await loadAnnotationAssets({ ...options, onProgress(p) { progress.push(p.completedBytes); },
      async fetch(target) {
        if (String(target) === options.manifestUrl) return serve(target);
        start.push(String(target).split("/assets/")[1]!.split("-")[0]!);
        peak = Math.max(++active, peak);
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
        return serve(target);
      },
    });
    expect(peak).toBe(2);
    expect(start.slice(0, 2)).toEqual(["readings", "tokenizer"]);
    expect(start).toHaveLength(4);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(Object.values(manifest.assets).reduce((s, f) => s + f.bytes, 0));
    expect(pack.schema).toBe(1);
    expect(await pack.readJSON("readings")).toEqual([
      ["食べる", [["食", "た"], ["べる"]], "eat"], ["猫", [["猫", "ねこ"]]],
    ]);
  });
  it("rejects bad alternate paths before downloading and never interprets v2 as v1", async () => {
    const { options, manifest } = japanese();
    const fetch = vi.fn(async () => Response.json(manifest));
    await expect(loadAnnotationAssets({ language: "ja", fetch })).rejects.toThrow(/manifest/);
    Object.assign(manifest.assets.kana, { brotli: { ...manifest.assets.kana, path: "../untrusted.br" } });
    await expect(loadAnnotationAssets({ ...options, fetch })).rejects.toThrow(/Invalid annotation asset/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it.each(["abort", "integrity"])("stops the other transfer on %s and skips queued files", async reason => {
    const { options, serve } = japanese();
    const controller = new AbortController();
    const stopped = vi.fn();
    const fetch = vi.fn(async (target: URL | RequestInfo, init?: RequestInit) => {
      if (String(target) === options.manifestUrl) return serve(target);
      if (String(target).includes("readings-")) {
        if (reason === "abort") queueMicrotask(() => controller.abort());
        return new Response(new Uint8Array([0]));
      }
      return new Promise<Response>((_, reject) => {
        init!.signal!.addEventListener("abort", () => { stopped(); reject(init!.signal!.reason); });
      });
    });
    await expect(loadAnnotationAssets({ ...options, signal: controller.signal, fetch }))
      .rejects.toThrow(reason === "abort" ? /abort/i : /integrity/);
    expect(stopped).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
