import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ streaks: {} as Record<string, number> }));
vi.mock("./user-word-streaks.js", () => ({
  useOptionalUserWordStreaksData: () => ({ userWordStreaks: { de: state.streaks, el: state.streaks, es: state.streaks, en: state.streaks } }),
}));
import { AnnotatedTextView } from "./annotated-text.js";

function render(lang: string, text: string, streaks: Record<string, number>, mode: "form" | "comprehension" = "comprehension") {
  state.streaks = streaks;
  return renderToStaticMarkup(<AnnotatedTextView annotatedText={{
    lang, lang_text: text, tokens: [{ text, isWord: 1, gloss: "test-translation" }],
    containsGloss: true, containsPhonetics: false, ref: null, owner_id: null,
  }} showGlossText="ON_HINT" showGlossEmoji="NEVER" showSpelling="NEVER"
    enableWordStreaks wordFormHintMode={mode} l10nWordDetailHandler={() => {}} />);
}

it("shows the gloss after a form penalty despite a strong related spelling", () => {
  expect(render("es", "rojas", { ROJO: 10, ROJAS: 2 })).not.toContain("test-translation");
  expect(render("es", "rojas", { ROJO: 10, ROJAS: 1 })).toContain("test-translation");
  expect(render("es", "rojas", { ROJO: 10 })).toContain("test-translation");
});

it("allows plural transfer without hiding an irregular form", () => {
  expect(render("en", "cats", { CAT: 1, CATS: 2 })).not.toContain("test-translation");
  expect(render("en", "went", { GO: 10, WENT: 2 })).toContain("test-translation");
});

it("keeps a hint for watches until that spelling reaches three on its own", () => {
  expect(render("en", "watches", { WATCH: 1, WATCHES: 2 })).toContain("test-translation");
  expect(render("en", "watches", { WATCH: 1, WATCHES: 3 })).not.toContain("test-translation");
});

it("keeps exact-form hints visible for spelling and agreement", () => {
  expect(render("es", "rojas", { ROJO: 90, ROJAS: 2 }, "form")).toContain("test-translation");
  expect(render("en", "cats", { CAT: 90, CATS: 2 }, "form")).toContain("test-translation");
  expect(render("en", "cats", { CAT: 90, CATS: 3 }, "form")).not.toContain("test-translation");
});

it("borrows a single point for Greek comprehension but keeps recall and verbs independent", () => {
  const scores = { ΓΆΤΑ: 10, ΓΆΤΕΣ: 2, ΤΡΏΩ: 99, ΈΦΑΓΕ: 2 };
  expect(render("el", "γάτες", scores)).not.toContain("test-translation");
  expect(render("el", "γάτες", scores, "form")).toContain("test-translation");
  expect(render("el", "έφαγε", scores)).toContain("test-translation");
});

it("uses German agreement for comprehension and keeps changed stems and exact recall independent", () => {
  const scores = { ROT: 10, ROTE: 2, HAUS: 10, HÄUSER: 2, GEHEN: 100, GING: 2 };
  expect(render("de", "rote", scores)).not.toContain("test-translation");
  expect(render("de", "rote", scores, "form")).toContain("test-translation");
  expect(render("de", "Häuser", scores)).toContain("test-translation");
  expect(render("de", "ging", scores)).toContain("test-translation");
});
