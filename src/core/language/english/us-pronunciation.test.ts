import type { AnnotatedToken } from "../../annotation/types.js";
import { describe, expect, it } from "vitest";
import { getAnnotatedSpelling } from "../annotation-spelling.js";
import { getSpellingContent } from "../spelling-content.js";
import { SpellingSystem as S } from "../spelling-systems.js";
import { primaryUsReading } from "./us-pronunciation.js";

const short = "K L OW1 Z";
const full = "K L OW1 DH Z";
const legacy = full + "/" + short;

describe("US learner defaults", () => {
  it("honours a single reading and handles either order of a dictionary pair", () => {
    expect(primaryUsReading("clothes", full)).toBe(full);
    expect(primaryUsReading("Clothes", legacy)).toBe(short);
    expect(primaryUsReading("CLOTHES", short + "/" + full)).toBe(short);
    expect(primaryUsReading("clothe", "K L OW1 DH")).toBe("K L OW1 DH");
    expect(primaryUsReading("bathes", "B EY1 DH Z")).toBe("B EY1 DH Z");
  });

  it("matches only attested options and keeps unreviewed or context-dependent readings in order", () => {
    expect(primaryUsReading("because", "B IH0 K AO1 Z/B IH0 K AA1 Z")).toBe("B IH0 K AO1 Z");
    expect(primaryUsReading("read", "R EH1 D/R IY1 D")).toBe("R EH1 D");
    expect(primaryUsReading("read", "R IY1 D/R EH1 D")).toBe("R IY1 D");
    expect(primaryUsReading("museum", "M Y UW0 Z IY1 AH0 M/M Y UW1 Z IY0 AH0 M")).toBe("M Y UW0 Z IY1 AH0 M");
    expect(primaryUsReading("wind", "W AY1 N D/W IH1 N D")).toBe("W IH1 N D");
    expect(primaryUsReading("wind", "W AY1 N D")).toBe("W AY1 N D");
  });

  it.each([
    ["Wednesday", "W EH1 N Z D IY0/W EH1 N Z D EY2", "W EH1 N Z D EY2"],
    ["Saturday", "S AE1 T ER0 D IY0/S AE1 T IH2 D EY2", "S AE1 T ER0 D IY0"],
    ["family’s", "F AE1 M AH0 L IY0 Z/F AE1 M L IY0 Z", "F AE1 M L IY0 Z"],
    ["advice", "AE0 D V AY1 S/AH0 D V AY1 S", "AH0 D V AY1 S"],
    ["needed", "N IY1 D AH0 D/N IY1 D IH0 D", "N IY1 D IH0 D"],
    ["boxes", "B AA1 K S AH0 Z/B AA1 K S IH0 Z", "B AA1 K S IH0 Z"],
    ["bases", "B EY1 S AH0 Z/B EY1 S IH0 Z/B EY1 S IY0 Z", "B EY1 S AH0 Z"],
  ])("selects a compatible pronunciation for %s", (word, options, expected) => {
    expect(primaryUsReading(word, options)).toBe(expected);
  });

  it("uses the same choice in all US formats, without modifying legacy annotations", async () => {
    for (const system of [S.EN_ARPABET_CMU, S.EN_IPA, S.EN_WIKI, S.EN_CL_DIACRITICS, S.EN_CL_PHONEMES]) {
      const display = (value: string) => getSpellingContent("en", ["clothes", value], system, false);
      expect(await display(legacy)).toBe(await display(short));
      expect(await display(full)).not.toBe(await display(short));
    }
    const token: AnnotatedToken = { text: "clothes", isWord: 1, phoneticToken: [["clothes", legacy]] };
    const annotation = { lang: "en", tokens: [token] };
    expect((await getAnnotatedSpelling(annotation, S.EN_CL_PHONEMES)).text).toBe("clohz");
    expect(annotation.tokens[0]?.phoneticToken).toEqual([["clothes", legacy]]);
  });
});
