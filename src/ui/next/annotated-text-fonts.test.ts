import { access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const uiDirectory = fileURLToPath(new URL(".", import.meta.url));

describe("AnnotatedTextView fonts", () => {
  it("ships every font referenced by the exported ATV stylesheet", async () => {
    const annotated = await readFile(
      `${uiDirectory}/annotated-text.css`,
      "utf8",
    );
    expect(annotated).toContain('./gloss-emoji.css');
    const stylesheet = annotated + await readFile(`${uiDirectory}/gloss-emoji.css`, "utf8");
    const fontFiles = [
      "LS_Jyutping.ttf",
      "NotoEmoji-Regular.ttf",
      "NotoSansSymbols2-HeavyBarb.ttf",
      "NotoSans-Latin-Variable.woff2",
      "linja_laso_regular.otf",
    ];

    for (const fontFile of fontFiles) {
      expect(stylesheet).toContain(`./fonts/${fontFile}`);
      await expect(access(`${uiDirectory}/fonts/${fontFile}`)).resolves.toBeUndefined();
    }
  });

  it("leaves Noto Sans JP to Google Fonts, with the bundled TTF as an opt-in stylesheet", async () => {
    const annotated = await readFile(`${uiDirectory}/annotated-text.css`, "utf8");
    expect(annotated).not.toContain("NotoSansJP-VariableFont_wght.ttf");

    const local = await readFile(`${uiDirectory}/noto-sans-jp-local.css`, "utf8");
    expect(local).toContain('font-family: "Noto Sans JP"');
    expect(local).toContain("./fonts/NotoSansJP-VariableFont_wght.ttf");
    await expect(access(`${uiDirectory}/fonts/NotoSansJP-VariableFont_wght.ttf`)).resolves.toBeUndefined();
  });
});
