type SpanWidths = { letters: number; hint: number; space?: boolean };

/** Space a centered hint can borrow on each side without touching its neighbors. */
export function getHintOverhangs(spans: readonly SpanWidths[], fontSize: number) {
  const clearance = fontSize / 16;
  const edge = 2 * clearance;
  // Split spare width equally. A space inside a multiword gloss is a word edge.
  const spare = spans.map(({ letters, hint, space }) =>
    space ? edge : (letters - hint) / 2 - (hint ? clearance : 0),
  );
  return spans.map(({ letters, hint }, index) => Math.max(0, Math.min(
    (hint - letters) / 2, spare[index - 1] ?? edge, spare[index + 1] ?? edge,
  )));
}

/** Observe intrinsic widths, never the flex items whose margins we adjust. */
export function observePhonemeGuides(view: HTMLElement, fontSize: number) {
  if (typeof ResizeObserver === "undefined") return;
  const widths = new WeakMap<Element, number>();
  const observer = new ResizeObserver(entries => {
    const words = new Set<Element>();
    for (const { target, contentRect } of entries) {
      widths.set(target, contentRect.width);
      const word = target.closest("[data-camp-phonemes]");
      if (word) words.add(word);
    }
    for (const word of words) {
      const spans = Array.from(word.querySelectorAll<HTMLElement>(".phonic"));
      const measurements = spans.map(span => {
        const letters = span.querySelector(".main-text")!;
        return {
          letters: widths.get(letters) ?? 0,
          hint: widths.get(span.querySelector(".phonic-spelling")!) ?? 0,
          space: !letters.textContent?.trim(),
        };
      });
      const overhangs = getHintOverhangs(measurements, fontSize);
      spans.forEach((span, i) => {
        if (overhangs[i]) span.style.setProperty("--phoneme-overhang", overhangs[i] + "px");
        else span.style.removeProperty("--phoneme-overhang");
      });
    }
  });
  const rows = view.querySelectorAll(".phonic > .main-text, .phonic > .phonic-spelling");
  rows.forEach(row => observer.observe(row));
  return () => observer.disconnect();
}
