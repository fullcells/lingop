const heavyBarbArrows = new Map([
  ["⬅️", "🡸"], ["⬆️", "🡹"], ["➡️", "🡺"], ["⬇️", "🡻"],
  ["↖️", "🡼"], ["↗️", "🡽"], ["↘️", "🡾"], ["↙️", "🡿"],
]);

/** Convert standalone emoji arrows before monochrome rendering removes selectors. */
export function replaceGlossEmojiArrows(emoji: string): string {
  // A joined arrow belongs to its containing emoji, such as 🚶‍➡️.
  return emoji.replace(
    /(\u200D)?([⬅⬆➡⬇↖↗↘↙]\uFE0F)(?![\u200D\p{Grapheme_Extend}])/gu,
    (match, joiner, arrow) => joiner ? match : heavyBarbArrows.get(arrow) ?? match,
  );
}

export function isHeavyBarbArrow(grapheme: string): boolean {
  return /^[🡸-🡿]$/u.test(grapheme);
}

/** Keep plain number runs together while preserving actual emoji graphemes. */
export function segmentGlossEmoji(emoji: string): string[] {
  const graphemes =
    typeof Intl.Segmenter === "function"
      ? Array.from(
          new Intl.Segmenter("en", { granularity: "grapheme" }).segment(emoji),
          ({ segment }) => segment,
        )
      : Array.from(emoji);

  const segments: string[] = [];
  for (const grapheme of graphemes) {
    const previousIndex = segments.length - 1;
    const previous = segments[previousIndex];
    if (
      /^[0-9]$/.test(grapheme) &&
      previous !== undefined &&
      /^[0-9]+$/.test(previous)
    ) {
      segments[previousIndex] = previous + grapheme;
    } else {
      segments.push(grapheme === " " ? "\u2002" : grapheme);
    }
  }
  return segments;
}
