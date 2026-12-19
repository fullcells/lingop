import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { WordChipsArrayView } from "./word-chips-array-view.js";
import { AnnotatedTextView } from "./annotated-text.js";

vi.mock("../../oat/react/index.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../oat/react/index.js")>(),
  useOAT: () => ({ OAT: (text: string) => text }),
}));
const ensure = vi.hoisted(() => vi.fn(async () => { throw new Error("Storage disabled"); }));
vi.mock("./user-word-streaks.js", () => ({
  // Each failed initialization publishes a new snapshot with the same missing language.
  useOptionalUserWordStreaksData: () => ({ userWordStreaks: {}, ensureUserWordStreaksForLang: ensure }),
}));
vi.mock("./lingop-client-data-provider.js", async importOriginal => ({
  ...await importOriginal<typeof import("./lingop-client-data-provider.js")>(),
  useLingopClientData: () => ({ lingopClient: {} }),
}));

it("does not retry missing streaks on error snapshots in the reader or vocabulary list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const log = console.error;
  const errors = vi.spyOn(console, "error").mockImplementation((...args) => {
    if (!String(args[0]).startsWith("react-test-renderer is deprecated")) log(...args);
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  let tree: ReactTestRenderer | undefined;
  function views(lang: string) {
    return <>
      <AnnotatedTextView annotatedText={{
        lang, lang_text: "雨", tokens: [{ text: "雨", isWord: 1 }],
        containsGloss: false, containsPhonetics: false, owner_id: null, ref: null,
      }} showSpelling="NEVER" showGlossText="NEVER" showGlossEmoji="NEVER" enableWordStreaks />
      <WordChipsArrayView lang={lang} guiLang="en" words={[]} showWordStreaks />
    </>;
  }
  try {
    await act(async () => { tree = create(views("ja")); });
    await act(async () => tree!.update(views("ja")));
    expect(ensure.mock.calls).toEqual([["ja"], ["ja"]]);
    await act(async () => tree!.update(views("yue")));
    await act(async () => tree!.update(views("yue")));
    expect(ensure.mock.calls).toEqual([["ja"], ["ja"], ["yue"], ["yue"]]);
  } finally {
    await act(async () => tree?.unmount());
    errors.mockRestore();
    warn.mockRestore();
    vi.unstubAllGlobals();
  }
});
