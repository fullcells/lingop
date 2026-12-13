import {
  convertEmojiTextToBlackWhiteCompatibleEmojiText,
  shouldBlackWhiteEmojiUseColorEmojiFont,
  shouldFlipEmoji,
} from "../core/emoji-display.js";
import { isHeavyBarbArrow, replaceGlossEmojiArrows, segmentGlossEmoji } from "./next/gloss-emoji-graphemes.js";
import type { SystemColorEmojiFont } from "./next/emoji-platform.js";

export type GlossEmojiImage = { src: string; alt: string };
export type GlossEmojiOptions = {
  monochrome?: boolean;
  /** Actual colour face in use. Monochrome glyphs always use Noto. */
  colorFont?: SystemColorEmojiFont;
  /** Supply trusted artwork for individual glyphs, including those inside a compound. */
  resolveImage?: ((glyph: string) => GlossEmojiImage | undefined) | undefined;
};

export type GlossEmojiPart = {
  text: string;
  font: "mono" | "color" | "arrow" | "bracket" | "text" | "number";
  flip: boolean;
  degrees: number;
  grayscale: boolean;
  image: GlossEmojiImage | undefined;
  className: string;
  transform: string | undefined;
};

const flipClass = {
  YES: "to-flip", IF_NOTO: "to-flip-for-noto",
  IF_APPLE_OR_NOTO_COLOR: "to-flip-for-apple-or-noto-color", NO: "",
};

function fontFor(text: string, mono: boolean): GlossEmojiPart["font"] {
  if (isHeavyBarbArrow(text)) return "arrow";
  if (/^[【】⟦⟧]$/u.test(text)) return "bracket";
  if (/^[ỌȮ»≻]$/u.test(text)) return "text";
  if (/^[0-9]+$/.test(text)) return "number";
  return mono && !shouldBlackWhiteEmojiUseColorEmojiFont(text) ? "mono" : "color";
}

const fontClass = { mono: "", color: "", arrow: "heavy-barb-arrow", bracket: "text-bracket", text: "reset-font", number: "text-number" };

/** Prepare a saved or generated gloss without a DOM, provider, or catalogue lookup. */
export function prepareGlossEmoji(text: string, options: GlossEmojiOptions = {}): GlossEmojiPart[] {
  const { monochrome = false, colorFont = "OTHER", resolveImage } = options;
  // Emoji presentation distinguishes heavy barbs from text arrows. Convert before stripping selectors.
  const arrows = replaceGlossEmojiArrows(text);
  const shown = monochrome ? convertEmojiTextToBlackWhiteCompatibleEmojiText(arrows) : arrows;
  return segmentGlossEmoji(shown).map(glyph => {
    const image = resolveImage?.(glyph);
    const font = fontFor(glyph, monochrome);
    const rule = image ? "NO" : shouldFlipEmoji(glyph);
    const flip = rule === "YES" ||
      (rule === "IF_NOTO" && (font === "mono" || colorFont === "NOTO")) ||
      (rule === "IF_APPLE_OR_NOTO_COLOR" && font === "color" && (colorFont === "APPLE" || colorFont === "NOTO"));
    const degrees = !image && /^🧭[\uFE0E\uFE0F]?$/u.test(glyph) ? -45 : 0;
    const grayscale = monochrome && font === "color" && !image;
    const className = ["grapheme", fontClass[font], flipClass[rule], grayscale && "emoji-color-font"].filter(Boolean).join(" ");
    return {
      text: glyph, font, flip, degrees, grayscale, image, className,
      transform: degrees ? "rotate(" + degrees + "deg)" : flip ? "scaleX(-1)" : undefined,
    };
  });
}

function escapeHTML(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** HTML equivalent of GlossEmoji for standalone pages. All text and image attributes are escaped. */
export function renderGlossEmojiHTML(text: string, options: GlossEmojiOptions = {}): string {
  const parts = prepareGlossEmoji(text, options);
  const body = parts.map(({ image, className, transform, grayscale, text }) => {
    if (image) return '<img class="grapheme" src="' + escapeHTML(image.src) + '" alt="' + escapeHTML(image.alt) +
      '" style="width:1em;height:1em;vertical-align:-.12em">';
    const style = "display:inline-block" + (transform ? ";transform:" + transform : "") + (grayscale ? ";filter:grayscale(1)" : "");
    return '<span class="' + className + '" style="' + style + '">' + escapeHTML(text) + '</span>';
  }).join("");
  const font = options.monochrome ? "emoji-bw-font" : "emoji-color-font";
  return '<span dir="ltr" class="gloss-emoji-glyphs ' + font + '">' + body + '</span>';
}
