import type { PhoneticToken } from "../../annotation/types.js";

// Hints, familiar spellings that can stay as written, and other possible
// spellings. These are sound-to-letter patterns shared across words.
const phones = {
  AA: ["ah", "ah", "a o au"],
  AE: ["a", "a", "ai er"],
  AH: ["uh", "uh", "a e i o u y ai ea io ou oo oe"],
  AO: ["aw", "aw", "a al au o oa ou ough"],
  AW: ["ow", "ow", "ou ough au"],
  AY: ["eye", "igh", "i y ie uy ye ai ei eigh is eye"],
  EH: ["e", "e", "ea ai a u i ie eo ei y"],
  ER: ["ur", "er ur", "ar arr ear ir or our re r ure yr"],
  EY: ["ay", "ay ai", "a ea ei eigh ey au et ee eo i ie"],
  IH: ["ih", "i", "y u e o ui ei ie a"],
  IY: ["ee", "ee", "ea e ie ei ey y i eo oe ae ay"],
  OW: ["oh", "oa oh", "o ow oe ough ew eau"],
  OY: ["oy", "oy oi", "i y ie igh"],
  UH: ["uu", "", "oo u o ou oul"],
  UW: ["oo", "", "oo u ue ew eu oe o ui ou ough wo"],
  LOT: ["o", "", "o a au ow ou"],
  NURSE: ["uhh", "", "er ir ur ear or ure re r eir air"],
  SQUARE: ["eh-uh", "", "ear air are eir ere er a ai"],
  NEAR: ["ee-uh", "", "ear eer ere ier ea"],
  FORCE: ["oh-uh", "", "oor ore or our oar"],
  CURE: ["oo-uh", "", "ure oor our"],
  SCHWA_I: ["uh-ih", "", "ir er ur ear or"],
  SCHWA_U: ["uh-oo", "", "oo u ue ew eu oe o ui ou ough wo"],
  PALM_GLIDE: ["ah-uh", "", "ar ear are"],
  FLAP: ["d", "", "t tt d dd"],
  WH: ["hw", "", "wh"],
  B: ["b", "b bb", ""],
  CH: ["ch", "ch tch", "t tu ti c"],
  D: ["d", "d dd", "ed"],
  DH: ["dh", "", "th the"],
  F: ["f", "f ff", "ph gh lf"],
  G: ["g", "g gg", "gh gu"],
  HH: ["h", "h", "wh"],
  JH: ["j", "j", "g ge dg dge di"],
  K: ["k", "k c ck", "ch q que lk"],
  L: ["l", "l ll", ""],
  M: ["m", "m mm", "mb mn"],
  N: ["n", "n nn", "kn gn pn"],
  NG: ["ng", "ng", "n"],
  P: ["p", "p pp", ""],
  R: ["r", "r rr", "wr rh"],
  S: ["s", "s ss", "c ce sc ps sw st"],
  SH: ["sh", "sh", "ch s c t ti ci si"],
  T: ["t", "t tt", "bt ed"],
  TH: ["th", "", "th"],
  V: ["v", "v", "f ve"],
  W: ["w", "w", "wh u o"],
  Y: ["y", "y", "i j"],
  Z: ["z", "z zz", "s se x"],
  ZH: ["zh", "", "s si z"],
} satisfies Record<string, readonly [hint: string, familiar: string, other: string]>;

export type SlimPhone = keyof typeof phones;
type Rule = {
  grapheme: string;
  sounds: readonly SlimPhone[];
  hint?: string | undefined;
  cost: number;
};

const groupedRules: readonly [sounds: SlimPhone[], graphemes: string, hint: string][] = [
  [["AW", "T"], "oubt", "out"],
  [["AW", "ER"], "our", "ow-er"],
  [["AW", "AH"], "our", "ow-uh"],
  [["AW", "AE"], "our", "ow-a"],
  [["EH", "R"], "ear air eir are er", "air"],
  [["IY", "R"], "ear eer ere ier", "eer"],
  [["IH", "R"], "ear eer ere ier", "eer"],
  [["AA", "R"], "ar ear", "ar"],
  [["AO", "R"], "or oor ore oar our", "or"],
  [["Y", "UW"], "u ue eu ew eau ieu", "yoo"],
  [["Y", "UH"], "u ue eu ew", "yuu"],
  [["Y", "SCHWA_U"], "u ue eu ew eau ieu", "yuh-oo"],
  [["W", "AH"], "o", "wuh"],
  [["K", "S"], "x", "ks"],
  [["G", "Z"], "x", "gz"],
  [["S", "K"], "sch", "sk"],
  [["K", "W"], "qu", "kw"],
  [["G", "W"], "gu", "gw"],
  [["AH", "L"], "le", "uhl"],
  [["EH", "L"], "le", "el"],
  [["F", "AH", "L"], "ful", "fuhl"],
  [["M", "AH", "N"], "man men mon", "muhn"],
  [["CH", "ER"], "ture", "cher"],
  [["CH", "AE"], "ture", "cha"],
  [["SH", "AH", "S"], "cious tious", "shuhs"],
  [["T"], "th", "t"],
  [["D"], "th the", "d"],
];

const rulesByPhone = new Map<SlimPhone, Rule[]>();

function addRules(sounds: readonly SlimPhone[], graphemes: string, cost: number, hint?: string) {
  const first = sounds[0];
  if (!first) return;
  const rules = rulesByPhone.get(first) ?? [];
  for (const grapheme of graphemes.split(" ").filter(Boolean)) {
    rules.push({ grapheme, sounds, hint, cost });
  }
  rulesByPhone.set(first, rules);
}

for (const [sounds, graphemes, hint] of groupedRules) {
  addRules(sounds, graphemes, 1, hint);
}

// A vowel and a consonant followed by silent e often form one familiar
// spelling, as in i-fe or o-ne.
const splitVowels: readonly [SlimPhone, string][] = [
  ["EY", "a"], ["IY", "e"], ["AY", "i"], ["OW", "o"], ["UW", "u"],
];
const splitConsonants: readonly [SlimPhone, string][] = [
  ["B", "b"], ["D", "d"], ["F", "f"], ["JH", "g"], ["K", "k"],
  ["L", "l"], ["M", "m"], ["N", "n"], ["P", "p"], ["S", "c"],
  ["T", "t"], ["V", "v"], ["Z", "z"],
];
for (const [vowel, first] of splitVowels) {
  for (const [consonant, middle] of splitConsonants) {
    addRules([vowel, consonant], first + middle + "e", 1);
  }
}

for (const phone of Object.keys(phones) as SlimPhone[]) {
  const [hint, familiar, other] = phones[phone];
  addRules([phone], familiar, 0);
  addRules([phone], other, 2, hint);
}
for (const rules of rulesByPhone.values()) {
  // Try longer spellings first when two complete alignments have equal cost.
  rules.sort((a, b) => b.grapheme.length - a.grapheme.length || b.sounds.length - a.sounds.length);
}

type Span = { chars: string; hint?: string | undefined; stressed?: boolean | undefined };
type Alignment = { cost: number; span?: Span; next?: Alignment };
export type SlimPronunciation = {
  parts: PhoneticToken;
  stressedParts: number[];
};

function align(word: string, sounds: readonly SlimPhone[], stress: readonly boolean[]): Alignment | undefined {
  const lowercase = word.toLowerCase();
  const paths: (Alignment | undefined)[][] = Array.from(
    { length: word.length + 1 },
    () => [],
  );
  paths[word.length]![sounds.length] = { cost: 0 };

  // A path must consume the entire spelling and every sound. Unmatched
  // letters can be silent, at a higher cost than a regular correspondence.
  for (let letter = word.length - 1; letter >= 0; letter--) {
    for (let sound = sounds.length; sound >= 0; sound--) {
      let best: Alignment | undefined;
      for (const rule of sounds[sound] ? rulesByPhone.get(sounds[sound]!) ?? [] : []) {
        if (!lowercase.startsWith(rule.grapheme, letter) ||
            !rule.sounds.every((phone, offset) => sounds[sound + offset] === phone)) continue;

        const end = letter + rule.grapheme.length;
        const next = paths[end]![sound + rule.sounds.length];
        if (!next) continue;
        const cost = rule.cost + next.cost;
        if (!best || cost < best.cost) {
          best = {
            cost,
            span: {
              chars: word.slice(letter, end),
              hint: rule.hint,
              stressed: rule.sounds.some((_, offset) => stress[sound + offset]),
            },
            next,
          };
        }
      }

      const next = paths[letter + 1]![sound];
      const silentCost = lowercase[letter] === "e" && letter === word.length - 1 ? 3 : 7;
      if (next && (!best || silentCost + next.cost < best.cost)) {
        best = { cost: silentCost + next.cost, span: { chars: word.charAt(letter), hint: "" }, next };
      }
      paths[letter]![sound] = best;
    }
  }

  return paths[0]![0];
}

function toPronunciation(path: Alignment): SlimPronunciation {
  const spans: Span[] = [];
  let leadingSilent = "";

  for (let step: Alignment | undefined = path; step?.span; step = step.next) {
    const { chars, hint, stressed } = step.span;
    const previous = spans.at(-1);
    if (hint === "") {
      if (previous) {
        previous.hint ??= previous.chars.toLowerCase();
        previous.chars += chars;
      } else {
        leadingSilent += chars;
      }
    } else {
      spans.push({
        chars: leadingSilent + chars,
        hint: hint ?? (leadingSilent ? chars.toLowerCase() : undefined),
        stressed,
      });
      leadingSilent = "";
    }
  }

  const parts: PhoneticToken = [];
  const stressedParts = new Set<number>();
  for (const { chars, hint, stressed } of spans) {
    if (hint) {
      // Keep an explicit sound hint as its own span even when it repeats the letters.
      parts.push([chars, hint === chars.toLowerCase() ? chars : hint]);
    } else {
      const previous = parts.at(-1);
      if (previous?.length === 1) previous[0] += chars;
      else parts.push([chars]);
    }
    if (stressed) stressedParts.add(parts.length - 1);
  }
  return { parts, stressedParts: [...stressedParts] };
}

/** Aligns an already parsed reading and retains zero-based stress span indices. */
export function alignSlimPronunciation(word: string, sounds: readonly SlimPhone[], stress: readonly boolean[]): SlimPronunciation {
  if (!word) return { parts: [], stressedParts: [] };
  const path = /^[a-z]+$/i.test(word) ? align(word, sounds, stress) : undefined;
  if (path) return toPronunciation(path);

  // An irregular spelling can still use the supplied reading as a whole-word cue.
  const hint = sounds.map((phone) => phones[phone][0]).join("");
  return { parts: [[word, hint]], stressedParts: stress.some(Boolean) ? [0] : [] };
}

/** Converts one spelling and its CMUdict ARPAbet reading. */
export function parseDictionaryReading(reading: string) {
  const tokens = (reading.split("/", 1)[0] ?? "").trim().toUpperCase().split(/\s+/);
  const sounds = tokens.map((phone) => phone.replace(/[012]$/, ""));
  if (!sounds.every((phone): phone is SlimPhone => Object.hasOwn(phones, phone))) {
    return undefined;
  }
  return { sounds, stress: tokens.map((phone) => /[12]$/.test(phone)) };
}
