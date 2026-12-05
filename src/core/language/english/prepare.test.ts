import { describe, it, expect } from "vitest";
import { getAnnotatedSpelling } from "../annotation-spelling.js";
import { SpellingSystem } from "../spelling-systems.js";
import type { AnnotatedToken } from "../../annotation/types.js";

const system = SpellingSystem.EN_CL_PHONEMES;
const word: AnnotatedToken = { text: "bear", isWord: 1, phoneticToken: [["bear", "B EH1 R"]] };
describe("English prepared spelling", () => {
  it("subdivides words inside a single gloss and retains the original text", async () => {
    const phrase: AnnotatedToken = { text: "bear bear", gloss: "one phrase", isWord: 1,
      phoneticToken: [["bear", "B EH1 R"], [" "], ["bear", "B EH1 R"]] };
    const result = await getAnnotatedSpelling({ lang: "en", tokens: [phrase] }, system);
    expect(result.text).toBe("bair bair");
    expect(result.tokens[0]?.map(p => [p.chars, p.dotAfter ?? false])).toEqual([
      ["b", true], ["ear", false], [" ", false], ["b", true], ["ear", false],
    ]);
    expect(result.tokens[0]?.map(p => p.sourcePartIndices)).toEqual([[0], [0], [1], [2], [2]]);
  });

  it("puts dots only beside the visible cue in Good Afternoon", async () => {
    const greeting: AnnotatedToken = { text: "Good Afternoon", isWord: 1,
      phoneticToken: [["Good", "G UH1 D"], [" "], ["Afternoon", "AE2 F T ER0 N UW1 N"]] };
    const result = await getAnnotatedSpelling({ lang: "en", tokens: [greeting] }, system);
    expect(result.tokens[0]?.map(part => part.chars + (part.dotAfter ? "·" : "")).join("")).toBe("G·oo·d Afternoon");
  });

  it("gives the full target reading for a diff with no visible changes", async () => {
    const result = await getAnnotatedSpelling({ lang: "en", tokens: [word] }, system,
      { mode: "diff", source: "us", target: "us" });
    expect(result.tokens[0]?.map(p => [p.chars, p.spelling])).toEqual([["bear", ""]]);
    expect(result.fullTokens?.[0]?.map(p => p.spelling)).toEqual(["b", "air"]);
    expect(result.text).toBe("bair");
  });

  it("uses US eSpeak for a missing or unusable dictionary reading in either mode", async () => {
    for (const token of [{ text: "bear", isWord: 1 }, { ...word, phoneticToken: [["bear", "?"]] } as AnnotatedToken]) {
      const annotation = { lang: "en", tokens: [token] };
      expect((await getAnnotatedSpelling(annotation, system)).text).toBe("bair");
      const diff = await getAnnotatedSpelling(annotation, system, { mode: "diff", source: "british", target: "us" });
      expect(diff.text).toBe("bair");
      expect(diff.tokens.flat().some(p => p.spelling === "air")).toBe(true);
      expect(diff.tokens.flat().some(p => p.dotAfter)).toBe(false);
    }
  });
});
