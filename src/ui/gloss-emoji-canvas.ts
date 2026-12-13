import type { GlossEmojiPart } from "./gloss-emoji.js";

export const heavyBarbFont = "Lingop Heavy Barb Arrows";

type CanvasFonts = {
  /** CSS font stacks. Omit to keep the canvas font for ordinary glyphs. */
  monoFamily?: string;
  colorFamily?: string;
};

export type GlossEmojiCanvasOptions = CanvasFonts & {
  size: number;
  images?: ReadonlyMap<string, CanvasImageSource>;
};

function family(font: GlossEmojiPart["font"], options: CanvasFonts) {
  switch (font) {
    case "arrow": return '"' + heavyBarbFont + '", "Noto Sans Symbols 2", sans-serif';
    case "bracket": return '"Noto Sans JP", sans-serif';
    case "number": return "Arial, sans-serif";
    case "text": return '"Noto Sans", system-ui, serif';
    case "mono": return options.monoFamily;
    case "color": return options.colorFamily;
  }
}

/** Call once for all the clues on a canvas, before measuring or drawing them. */
export async function loadGlossEmojiAssets(parts: readonly GlossEmojiPart[], fonts: CanvasFonts = {}) {
  const images = new Map<string, HTMLImageElement>();
  const samples = new Map<string, Set<string>>();
  for (const part of parts) {
    if (part.image) {
      if (!images.has(part.image.src)) {
        const image = new Image();
        image.src = part.image.src;
        images.set(part.image.src, image);
      }
      continue;
    }
    const stack = family(part.font, fonts);
    if (stack) {
      const sample = samples.get(stack) ?? new Set<string>();
      sample.add(part.text);
      samples.set(stack, sample);
    }
  }
  await Promise.all([
    ...Array.from(images.values(), image => image.decode()),
    ...Array.from(samples, ([stack, sample]) => document.fonts.load("20px " + stack, [...sample].join(""))),
  ]);
  return images;
}

function layout(context: CanvasRenderingContext2D, parts: readonly GlossEmojiPart[], options: GlossEmojiCanvasOptions) {
  const initialFont = context.font;
  return parts.map(part => {
    const stack = family(part.font, options);
    const font = stack ? options.size + "px " + stack : initialFont;
    context.font = font;
    const width = part.image ? options.size : Math.max(part.font === "bracket" ? options.size : 0, context.measureText(part.text).width);
    return { part, font, width };
  });
}

export function measureGlossEmoji(context: CanvasRenderingContext2D, parts: readonly GlossEmojiPart[], options: GlossEmojiCanvasOptions) {
  context.save();
  try {
    return layout(context, parts, options).reduce((width, glyph) => width + glyph.width, 0);
  } finally {
    context.restore();
  }
}

/** Draw one line centred on x, using the caller's text baseline, colour and transforms. */
export function drawGlossEmoji(
  context: CanvasRenderingContext2D, parts: readonly GlossEmojiPart[],
  x: number, y: number, options: GlossEmojiCanvasOptions,
) {
  context.save();
  try {
    const line = layout(context, parts, options);
    let left = x - line.reduce((width, glyph) => width + glyph.width, 0) / 2;
    context.textAlign = "center";
    for (const { part, font, width } of line) {
      context.save();
      try {
        context.font = font;
        context.translate(left + width / 2, y);
        if (part.degrees) context.rotate(part.degrees * Math.PI / 180);
        if (part.flip) context.scale(-1, 1);
        if (part.grayscale) context.filter = "grayscale(1)";
        const image = part.image && options.images?.get(part.image.src);
        if (image) context.drawImage(image, -width / 2, -width / 2, width, width);
        else context.fillText(part.text, 0, 0);
      } finally {
        context.restore();
      }
      left += width;
    }
  } finally {
    context.restore();
  }
}
