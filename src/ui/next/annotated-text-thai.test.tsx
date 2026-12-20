import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { AnnotatedText } from "../../core/annotation/types.js";
import { getAnnotatedSpelling } from "../../core/language/annotation-spelling.js";
import { SpellingSystem } from "../../core/language/spelling-systems.js";
import { AnnotatedTextView } from "./annotated-text.js";

const annotation: AnnotatedText = {
  lang: "th", lang_text: "รองเท้า ชุดเดรส", containsPhonetics: true,
  containsGloss: false, ref: null, owner_id: null,
  tokens: [
    { text: "รองเท้า", isWord: 1, phoneticToken: [["รองเท้า", "rɔɔng-tháaw"]] },
    { text: " ", isWord: 0, phoneticToken: null },
    { text: "ชุดเดรส", isWord: 1, phoneticToken: null },
  ],
};

it.each([false, true])("requires opt-in for Thai readings (prepared = %s)", async prepared => {
  const spelling = prepared
    ? await getAnnotatedSpelling(annotation, SpellingSystem.TH_ROMANIZATION)
    : null;
  const render = (enabled: boolean | null) => renderToStaticMarkup(
    <AnnotatedTextView annotatedText={annotation}
      {...(spelling && { preparedSpelling: spelling })}
      showLocalMainTextReadingGuide={enabled}
      showSpelling="ALWAYS" showGlossEmoji="NEVER" showGlossText="NEVER"
      enableWordStreaks={false} />,
  );
  for (const enabled of [null, false]) {
    const html = render(enabled);
    expect(html).toContain("รองเท้า");
    expect(html).toContain("ชุดเดรส");
    expect(html).not.toContain("rɔɔng-tháaw");
  }
  const html = render(true);
  expect(html).toContain("ชุดเดรส");
  const rows = [...html.matchAll(/class="phonic-spelling"[^>]*>([^<]*)<\/span>/g)];
  expect(rows.map(match => match[1].trim()).filter(Boolean)).toEqual(["rɔɔng-tháaw"]);
});
