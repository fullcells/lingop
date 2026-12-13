import type { ComponentPropsWithoutRef } from "react";
import { prepareGlossEmoji, type GlossEmojiOptions } from "../gloss-emoji.js";

type GlyphProps = GlossEmojiOptions & { text: string };

export function GlossEmojiGlyphs({ text, ...options }: GlyphProps) {
  return prepareGlossEmoji(text, options).map((part, index) => {
    if (part.image) return (
      <img key={index} className="grapheme" src={part.image.src} alt={part.image.alt}
        loading="eager" style={{ width: "1em", height: "1em", verticalAlign: "-.12em" }} />
    );
    // Filtering the entire clue rasterizes ordinary monochrome glyphs in Chromium PDFs.
    return (
      <span key={index} className={part.className} data-flipped={part.flip || undefined}
        style={{ display: "inline-block", transform: part.transform, filter: part.grayscale ? "grayscale(1)" : undefined }}>
        {part.text}
      </span>
    );
  });
}

export type GlossEmojiProps = GlyphProps & ComponentPropsWithoutRef<"span">;

/** Display a supplied gloss without fetching a translation or rendering a word. */
export function GlossEmoji({
  text, monochrome = false, colorFont = "OTHER", resolveImage, className, children, ...props
}: GlossEmojiProps) {
  const font = monochrome ? "emoji-bw-font" : "emoji-color-font";
  return (
    <span {...props} dir="ltr" className={["gloss-emoji-glyphs", font, className].filter(Boolean).join(" ")}>
      <GlossEmojiGlyphs text={text} monochrome={monochrome} colorFont={colorFont} resolveImage={resolveImage} />
      {children}
    </span>
  );
}
