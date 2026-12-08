import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AnnotatedTextView } from "./annotated-text.js";
import type { AnnotatedText } from "../../core/annotation/types.js";

const annotation: AnnotatedText = {
  lang: "en", lang_text: "red umbrella", containsPhonetics: false, containsGloss: true,
  ref: null, owner_id: null, tokens: [
    { text: "red", isWord: 1, gloss: "red" },
    { text: " ", isWord: 0 },
    { text: "umbrella", isWord: 1, gloss: "umbrella" },
  ],
};

it("renders prepared tip-language glosses immediately, leaving only missing entries pending", () => {
  const render = (preparedTipLangGlosses: Record<string, string | null>) => renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation} glossTextTipLang="ja" showGlossEmoji="NEVER"
      showGlossText="ALWAYS" enableWordStreaks={false} preparedTipLangGlosses={preparedTipLangGlosses} />,
  );
  const complete = render({ red: "赤", umbrella: null });
  expect(complete).toContain('<span class="gloss-text">赤</span>');
  expect(complete).toContain('<span class="gloss-text">umbrella</span>');
  expect(complete).not.toContain('aria-label="Loading gloss"');
  expect(render({ red: "赤" }).match(/aria-label="Loading gloss"/g)).toHaveLength(1);
});
