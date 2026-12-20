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
