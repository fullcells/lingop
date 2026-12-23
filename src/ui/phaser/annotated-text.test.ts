import { describe, expect, it, vi } from "vitest";
import type { AnnotatedText } from "../../core/annotation/types.js";
import { getJapaneseAnnotatedSpelling } from "../../core/language/japanese-spelling.js";
import { SpellingSystem } from "../../core/language/spelling-systems.js";
import { PhaserAnnotatedText } from "./annotated-text.js";

// Simulate Phaser's text metrics without requiring canvas or a game loop.
vi.mock("phaser", () => ({
  default: { GameObjects: { Container: class {
    constructor(readonly scene: unknown) {}
    removeAll() {}
    add() {}
    setSize() {}
  } } },
}));

describe("Phaser annotated text", () => {
  it("shares kana readings and keeps punctuation with its word across hard and soft breaks", () => {
    const labels: { text: string; y: number }[] = [];
    const scene = { add: {
      existing() {},
      text(_x: number, _y: number, text: string, config: { resolution: number }) {
        expect(config.resolution).toBe(2);
        return {
          width: 10,
          setOrigin() { return this; },
          setPosition(_x: number, y: number) { labels.push({ text, y }); },
        };
      },
    } };
    const annotatedText: AnnotatedText = {
      lang: "ja", lang_text: "スーパー\nパン屋。", containsGloss: false, containsPhonetics: true, ref: null, owner_id: null,
      tokens: [{ text: "スーパー", isWord: 1 }, { text: "\n", isWord: 0 },
        { text: "パン屋", isWord: 1, phoneticToken: [["パン"], ["屋", "や"]] }, { text: "。", isWord: 0 }],
    };
    const prepared = getJapaneseAnnotatedSpelling(annotatedText.tokens, SpellingSystem.JA_ROMAJI);
    new PhaserAnnotatedText(scene as never, 0, 0, annotatedText, { maxWidth: 22, resolution: 2 }, prepared);
    expect(labels.map(l => l.text)).toEqual(["スーパー", "suupaa", "パン", "pan'", "屋", "ya", "。"]);
    expect(labels[0]!.y).toBeLessThan(labels[2]!.y);
    expect(labels[2]!.y).toBe(labels[6]!.y);
  });

  it("spreads characters only for readings wider than they are", () => {
    const annotatedText: AnnotatedText = {
      lang: "yue", lang_text: "目錄", containsGloss: false, containsPhonetics: true, ref: null, owner_id: null,
      tokens: [{ text: "目錄", isWord: 1, phoneticToken: [["目", "muk6"], ["錄", "luk6"]] }],
    };
    const distance = (reading: number, style = {}) => {
      const x: Record<string, number> = {};
      const scene = { add: {
        existing() {},
        text(_x: number, _y: number, text: string) {
          return { width: text.length > 1 ? reading : 20, setOrigin() { return this; }, setPosition(at: number) { x[text] = at; } };
        },
      } };
      new PhaserAnnotatedText(scene as never, 0, 0, annotatedText, style);
      return x["luk6"]! - x["muk6"]!;
    };
    expect(distance(30)).toBe(32);
    expect(distance(10)).toBe(20);
    expect(distance(30, { partGap: 5 })).toBe(35);
  });
});
