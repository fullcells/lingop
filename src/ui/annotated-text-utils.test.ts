import { describe, expect, it } from "vitest";

import type { AnnotatedToken } from "../core/annotation/types.js";
import {
  groupAnnotatedTokensToPreventWidows,
  layoutAnnotatedTokensWithLineBreaks,
  splitAnnotatedTokensIntoLines,
} from "./annotated-text-utils.js";

const token = (text: string, isWord: number): AnnotatedToken => ({ text, isWord });

function describeLayout(tokens: AnnotatedToken[]) {
  return layoutAnnotatedTokensWithLineBreaks(tokens).map((item) =>
    item.kind === "lineBreak"
      ? (item.isBlankLine ? "<blank>" : "<br>")
      : item.tokens.map(({ token: t, index }) => `${t.text}@${index}`).join(""),
  );
}

describe("annotated token lines", () => {
  it("leaves single-line text grouped exactly as before", () => {
    const tokens = [token("Hi", 1), token(" ", 0), token("there", 1), token(".", 0)];
    expect(layoutAnnotatedTokensWithLineBreaks(tokens).map((item) =>
      item.kind === "group" ? item.tokens : item,
    )).toEqual(groupAnnotatedTokensToPreventWidows(tokens));
  });

  it("breaks lines at newline tokens instead of grouping them with punctuation", () => {
    expect(describeLayout([
      token("Hi", 1), token(".", 0), token("\n", 0),
      token("—", 0), token("Bye", 1), token("\n\n", 0),
      token("End", 1),
    ])).toEqual(["Hi@0.@1", "<br>", "—@3", "Bye@4", "<blank>", "<br>", "End@6"]);
  });

  it("drops leading and trailing line breaks", () => {
    expect(describeLayout([token("\n", 0), token("Hi", 1), token("\n\n", 0)]))
      .toEqual(["Hi@1"]);
    expect(describeLayout([token("\n", 0)])).toEqual([]);
  });

  it("splits tokens that contain a line break, keeping their source index", () => {
    const lines = splitAnnotatedTokensIntoLines([
      { text: "a\r\nb", isWord: 1, phoneticToken: [["a\r\nb", "x"]] },
    ]);
    expect(lines).toEqual([
      [{ index: 0, token: { text: "a", isWord: 1, phoneticToken: null } }],
      [{ index: 0, token: { text: "b", isWord: 1, phoneticToken: null } }],
    ]);
  });
});
