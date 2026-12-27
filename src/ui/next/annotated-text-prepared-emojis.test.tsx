import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { LingopClientDataContext } from "../../react/lingop-client-data-context.js";
import { createLingoDataClient } from "../../core/lingo-data-client.js";
import { AnnotatedTextView } from "./annotated-text.js";
import type { AnnotatedText } from "../../core/annotation/types.js";

const annotation: AnnotatedText = {
  lang: "es", lang_text: "paraguas rojo", containsPhonetics: false, containsGloss: true,
  ref: null, owner_id: null, tokens: [
    { text: "paraguas", isWord: 1, gloss: "umbrella" },
    { text: " ", isWord: 0 },
    { text: "rojo", isWord: 1, gloss: "red" },
  ],
};

it("renders prepared emoji and known misses immediately, leaving only missing entries pending", () => {
  const render = (preparedGlossEmojis: Record<string, string | null>) => renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation} showGlossEmoji="ALWAYS" showGlossText="ALWAYS"
      enableWordStreaks={false} preparedGlossEmojis={preparedGlossEmojis} />,
  );
  const complete = render({ umbrella: "🌂", red: null });
  expect(complete).toContain("🌂");
  expect(complete).not.toContain('aria-label="Loading emoji"');
  expect(render({ umbrella: "🌂" }).match(/aria-label="Loading emoji"/g)).toHaveLength(1);
});

it.each([false, true])("renders heavy-barb emoji arrows in the gloss (monochrome: %s)", (monochrome) => {
  const markup = renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation} showGlossEmoji="ALWAYS" isEmojiBlackWhite={monochrome}
      enableWordStreaks={false} preparedGlossEmojis={{ umbrella: "→⬆️↗️", red: "🚶‍➡️" }} />,
  );
  expect(markup).toMatch(/class="grapheme"[^>]*>→<\/span>/u);
  expect(markup).toMatch(/class="grapheme heavy-barb-arrow"[^>]*>🡹<\/span>/u);
  expect(markup).toMatch(/class="grapheme heavy-barb-arrow"[^>]*>🡽<\/span>/u);
  expect(markup).toMatch(/🚶‍➡\uFE0F?/u);
  expect(markup.match(/heavy-barb-arrow/g)).toHaveLength(2);
});

it.each([false, true])("renders the grammar marks in a text font (monochrome: %s)", (monochrome) => {
  const markup = renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation} showGlossEmoji="ALWAYS" isEmojiBlackWhite={monochrome}
      enableWordStreaks={false} preparedGlossEmojis={{ umbrella: "»💬→≻", red: "≻" }} />,
  );
  expect(markup).toMatch(/class="grapheme reset-font"[^>]*>»<\/span>/u);
  expect(markup.match(/class="grapheme reset-font"[^>]*>≻<\/span>/gu)).toHaveLength(2);
  expect(markup).toMatch(/class="grapheme"[^>]*>→<\/span>/u);
});

it.each([false, true])("keeps flip classes after grapheme and font selection (monochrome: %s)", (monochrome) => {
  const markup = renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation} showGlossEmoji="ALWAYS" isEmojiBlackWhite={monochrome}
      enableWordStreaks={false} preparedGlossEmojis={{ umbrella: "🏍️⛹️‍♂️️🤾🏽‍♀️", red: "📣📢✍️🚶‍➡️" }} />,
  );
  expect(markup).toContain(monochrome ? "gloss-emoji emoji-bw-font" : "gloss-emoji emoji-color-font");
  expect(markup).toMatch(/class="grapheme to-flip"[^>]*>🏍\uFE0F?<\/span>/u);
  expect(markup).toMatch(/class="grapheme to-flip"[^>]*>⛹\uFE0F?‍♂\uFE0F*<\/span>/u);
  expect(markup).toMatch(/class="grapheme to-flip-for-noto"[^>]*>🤾🏽‍♀\uFE0F?<\/span>/u);
  expect(markup.match(/class="grapheme to-flip-for-apple-or-noto-color"[^>]*>[📣📢]<\/span>/gu)).toHaveLength(2);
  expect(markup).toMatch(/class="grapheme"[^>]*>✍\uFE0F?<\/span>/u);
  expect(markup).toMatch(/class="grapheme"[^>]*>🚶‍➡\uFE0F?<\/span>/u);
});

it.each([false, true])("rotates only the compass in a prepared gloss (monochrome: %s)", (monochrome) => {
  const markup = renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation} showGlossEmoji="ALWAYS" isEmojiBlackWhite={monochrome}
      enableWordStreaks={false} preparedGlossEmojis={{ umbrella: "📍🧭\uFE0F⬆️", red: null }} />,
  );
  expect(markup).toMatch(/transform:rotate\(-45deg\)">🧭\uFE0F?<\/span>/u);
  expect(markup.match(/rotate\(-45deg\)/g)).toHaveLength(1);
});

it("skips emoji lookups with Word help enabled until hints are allowed", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = createLingoDataClient();
  const generate = vi.spyOn(client, "generateEmojis").mockResolvedValue({ umbrella: "🌂", red: null });
  const wordHelp = vi.fn();
  const view = (emoji: "ON_HINT" | "NEVER") => (
    <LingopClientDataContext.Provider value={{
      lingopClient: client, supabaseClient: undefined, useStagingBackend: false, apiVoiceAccessProfile: "NONE",
    }}>
      <AnnotatedTextView annotatedText={annotation} showGlossEmoji={emoji} showGlossText="NEVER"
        enableWordStreaks={false} l10nWordDetailHandler={wordHelp} />
    </LingopClientDataContext.Provider>
  );
  let tree: ReactTestRenderer;
  try {
    await act(async () => { tree = create(view("NEVER")); });
    expect(generate).not.toHaveBeenCalled();
    await act(async () => tree.update(view("ON_HINT")));
    expect(generate).toHaveBeenCalledExactlyOnceWith(["umbrella", "red"]);
  } finally {
    await act(async () => tree?.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
