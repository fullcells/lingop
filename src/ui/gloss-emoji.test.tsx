import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { drawGlossEmoji, measureGlossEmoji, prepareGlossEmoji, renderGlossEmojiHTML } from "./index.js";
import { GlossEmoji } from "./next/gloss-emoji.js";
import { AnnotatedTextView } from "./next/annotated-text.js";
import { renderAnnotatedTextHTMLSync } from "./html/index.js";

const resolveImage = (glyph: string) => glyph === "✥" ? { src: '/a"b.png', alt: "Left & right" } : undefined;
const annotatedText = {
  lang: "en", lang_text: "north", ref: null, owner_id: null, containsGloss: true, containsPhonetics: false,
  tokens: [{ isWord: 1 as const, text: "north", gloss: "north" }],
};

describe("shared emoji glosses", () => {
  it.each([true, false])("keeps annotated and standalone markup aligned (mono %s)", monochrome => {
    const text = "✥🧭⬆️→🚶‍➡️";
    const options = { monochrome, resolveImage };
    const views = [
      renderToStaticMarkup(<GlossEmoji text={text} {...options} />),
      renderToStaticMarkup(<AnnotatedTextView annotatedText={annotatedText} showGlossEmoji="ALWAYS"
        isEmojiBlackWhite={monochrome} resolveGlossEmojiImage={resolveImage} preparedGlossEmojis={{ north: text }} />),
      renderGlossEmojiHTML(text, options),
      renderAnnotatedTextHTMLSync({ annotatedText, showGlossEmoji: "ALWAYS", getTokenEmoji: () => text, glossEmojiOptions: options }),
    ];
    for (const html of views) {
      expect(html).toContain('src="/a&quot;b.png"');
      expect(html).toContain('alt="Left &amp; right"');
      expect(html).not.toContain("✥");
      expect(html.match(/rotate\(-45deg\)/g)).toHaveLength(1);
      expect(html.match(/heavy-barb-arrow/g)).toHaveLength(1);
      expect(html).toContain("🡹");
      expect(html).toContain("→");
      expect(html).toContain("🚶‍➡");
    }
  });

  it("selects flips for the actual colour font and isolates grayscale fallback", () => {
    const flags = (monochrome: boolean, colorFont: "APPLE" | "NOTO" | "OTHER") =>
      prepareGlossEmoji("📢🦋🏍️🚶‍➡️", { monochrome, colorFont }).map(g => g.flip);
    expect(flags(false, "APPLE")).toEqual([true, false, true, false]);
    expect(flags(false, "NOTO")).toEqual([true, true, true, false]);
    expect(flags(false, "OTHER")).toEqual([false, false, true, false]);
    expect(flags(true, "NOTO")).toEqual([false, true, true, false]);
    const parts = prepareGlossEmoji("🍏👬⟦100⟧»", { monochrome: true });
    expect(parts.map(g => g.font)).toEqual(["mono", "color", "bracket", "number", "bracket", "text"]);
    expect(parts.filter(g => g.grayscale).map(g => g.text)).toEqual(["👬"]);
    const html = renderToStaticMarkup(<GlossEmoji text="🍏👬" monochrome />);
    expect(html.match(/grayscale\(1\)/g)).toHaveLength(1);
    expect(html).toMatch(/grayscale\(1\)[^>]*>👬/u);
  });

  it("measures and draws centred glyphs with the same fonts, widths and transformations", () => {
    const calls: unknown[] = [];
    const ctx = {
      save() {}, restore() {}, measureText: () => ({ width: 10 }),
      translate: (x: number, y: number) => calls.push([x, y]),
      rotate: (angle: number) => calls.push(angle),
      scale: (x: number, y: number) => calls.push(["flip", x, y]),
      fillText: (glyph: string) => calls.push(glyph),
      drawImage: () => calls.push("art"),
    } as unknown as CanvasRenderingContext2D;
    const parts = prepareGlossEmoji("🧭⬆️✥🚙", { resolveImage });
    const settings = { size: 20, images: new Map([['/a"b.png', {} as CanvasImageSource]]) };
    expect(measureGlossEmoji(ctx, parts, settings)).toBe(50);
    drawGlossEmoji(ctx, parts, 25, 2, settings);
    expect(calls).toEqual([[5,2], -Math.PI / 4, "🧭", [15,2], "🡹", [30,2], "art", [45,2], ["flip",-1,1], "🚙"]);
  });
});
