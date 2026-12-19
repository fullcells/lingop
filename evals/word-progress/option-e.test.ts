import { describe, expect, it } from "vitest";
import { candidate, compileRules, type Approval } from "./option-e.js";

function approved(form: string, head: string, features: string): Approval {
  return [form, head, [{ head, features }]];
}

describe("offline proposals", () => {
  it.each([
    ["es", "rojo", "rojas", "ADJ;FEM;PL", true],
    ["es", "rojo", "rojos", "ADJ;MASC;PL", true],
    ["es", "rojo", "roja", "ADJ;FEM;SG", true],
    ["es", "libro", "libros", "N;MASC;PL", true],
    ["es", "papel", "papeles", "N;MASC;PL", true],
    ["en", "cat", "cats", "N;PL", true],
    ["en", "go", "went", "V;PST", false],
    ["en", "walk", "walked", "V;PST", false],
    ["en", "swim", "swum", "V;PTCP", false],
    ["es", "hablar", "habló", "V;PST", false],
    ["es", "niño", "niña", "N;FEM;SG", false],
    ["es", "pantalón", "pantalones", "N;MASC;PL", false],
  ] as const)("%s %s → %s uses features and spelling", (lang, head, form, features, share) => {
    expect(candidate(lang, form, [{ head, features }])).toEqual({ head: head.toUpperCase(), share });
  });

  it("does not infer from a suffix, gloss, or competing analyses", () => {
    expect(candidate("es", "casas", [])).toBeUndefined();
    expect(candidate("es", "cara", [
      { head: "caro", features: "ADJ;FEM;SG" }, { head: "cara", features: "N;SG" },
    ])).toBeUndefined();
    const analyses = [{ head: "rojo", features: "ADJ;FEM;PL" }, { head: "roja", features: "N;PL" }];
    expect(candidate("es", "rojas", analyses)).toBeUndefined();
    expect(candidate("es", "rojas", analyses, "rosa")).toBeUndefined();
    expect(candidate("es", "rojas", analyses, "rojo")).toEqual({ head: "ROJO", share: true });
    expect(candidate("es", "rojas", analyses.reverse(), "rojo")).toEqual({ head: "ROJO", share: true });
  });

  it("rejects duplicate keys, chains, and cycles", () => {
    const a = approved("c", "a", "V");
    const b = approved("a", "b", "V");
    expect(() => compileRules("es", [a, approved("C", "b", "V")])).toThrow();
    expect(() => compileRules("es", [a, b])).toThrow();
    expect(() => compileRules("es", [b, approved("b", "a", "V")])).toThrow();
    expect(() => compileRules("es", [["fui", "ir", []]])).toThrow();
    expect(() => compileRules("es", [approved("n", "n", "N")])).toThrow();
  });
});
