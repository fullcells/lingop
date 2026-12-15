// Shared by the processor's dictionary refresh and older slash-separated
// annotations. Only select supplied readings. A single reading is explicit.
// Evidence and exceptions are documented in docs/maintenance/us-pronunciations.md.
const defaults = new Map<string, string>([
  ["ANCIENT", "EY1 N SH AH0 N T"],
  ["ANCIENTS", "EY1 N SH AH0 N T S"],
  ["BECAUSE", "B IH0 K AH1 Z"],
  ["BROOCH", "B R OW1 CH"],
  ["CLOTHES", "K L OW1 Z"],
  ["DIFFERENCE", "D IH1 F R AH0 N S"],
  ["DIFFERENCES", "D IH1 F R AH0 N S AH0 Z"],
  ["DIFFERENT", "D IH1 F R AH0 N T"],
  ["EVERY", "EH1 V R IY0"],
  ["FAMILIES", "F AE1 M L IY0 Z"],
  ["FAMILY", "F AE1 M L IY0"],
  ["FAMILY'S", "F AE1 M L IY0 Z"],
  ["OFTEN", "AO1 F AH0 N"],
  ["OFTENER", "AO1 F AH0 N ER0"],
  ["OFTENTIMES", "AO1 F AH0 N T AY2 M Z"],
  ["PATHS", "P AE1 TH S"],
  ["SCHEDULE", "S K EH1 JH UW0 L"],
  ["SCHEDULED", "S K EH1 JH UW0 L D"],
  ["SCHEDULER", "S K EH1 JH UW0 L ER0"],
  ["SCHEDULERS", "S K EH1 JH UW0 L ER0 Z"],
  ["SCHEDULES", "S K EH1 JH UW0 L Z"],
  ["SCHEDULING", "S K EH1 JH UW0 L IH0 NG"],
  ["TISSUE", "T IH1 SH UW0"],
  ["TISSUES", "T IH1 SH UW0 Z"],
  ["TOWARD", "T AO1 R D"],
  ["TOWARDS", "T AO1 R D Z"],
  ["VEHICLE", "V IY1 IH0 K AH0 L"],
  ["VEHICLES", "V IY1 IH0 K AH0 L Z"],
  // The processor has historically defaulted to the noun.
  ["WIND", "W IH1 N D"],
]);

/** Pick one US learner reading without changing the source annotation. */
export function primaryUsReading(word: string, input: string): string {
  if (!input.includes("/")) return input;
  const choices = input.split("/").map(value => value.trim()).filter(Boolean);
  const first = choices[0] ?? "";
  const key = word.toUpperCase().replaceAll("’", "'");
  const preferred = defaults.get(key);
  if (preferred && choices.includes(preferred)) return preferred;

  // Keep the same stem, including Tuesday's /tu/ vs /tju/ distinction.
  // Saturday's two singular readings differ in the stem too.
  if (/^(MON|TUES|WEDNES|THURS|FRI|SATUR|SUN)DAY('S|S)?$/.test(key)) {
    for (const vowel of ["EY2", "EY0"]) {
      const candidate = first.replace(/ D IY[02](?= Z$|$)/, " D " + vowel);
      if (choices.includes(candidate)) return candidate;
    }
  }

  // Only change an unstressed vowel when the two options otherwise agree.
  if (choices.length === 2) {
    let candidate = first;
    if (/^(ACCEPT|ADMISSION|ADMITTING|ADVENTUR|ADVIC|ADVIS)/.test(key)) {
      candidate = first.replace(/^AE0 /, "AH0 ");
    } else if (key.endsWith("ED") && / (T|D) AH0 D$/.test(first)) {
      candidate = first.replace(/ AH0 D$/, " IH0 D");
    } else if (key.endsWith("ES") && / (S|Z|SH|ZH|CH|JH) AH0 Z$/.test(first)) {
      candidate = first.replace(/ AH0 Z$/, " IH0 Z");
    }
    if (candidate === choices[1]) return candidate;
  }
  return first;
}
