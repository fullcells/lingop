import type { Fields, Readings } from "./index.js";
import { clock, dateWords, decimal, join, yearNumber } from "./numbers.js";

const en = decimal(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen",
  "ten twenty thirty forty fifty sixty seventy eighty ninety",
  (t, u) => t + "-" + u,
);
function englishDay(day: number) {
  const irregular: Record<string, string> = {
    one: "first",
    two: "second",
    three: "third",
    five: "fifth",
    eight: "eighth",
    nine: "ninth",
    twelve: "twelfth",
  };
  return en(day).replace(/[a-z]+$/, (word) => irregular[word] ?? word.replace(/y$/, "ie") + "th");
}

const es = decimal(
  "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve",
  "diez veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa",
  (t, u) => t + " y " + u,
);
const gl = decimal(
  "cero un dous tres catro cinco seis sete oito nove dez once doce trece catorce quince dezaseis dezasete dezaoito dezanove",
  "dez vinte trinta corenta cincuenta sesenta setenta oitenta noventa",
  (t, u) => t + " e " + u,
);
function iberian(f: Fields, galician: boolean) {
  const { year, day, monthName, hour, minute, twelve, localHour } = f;
  const number = galician ? gl : es;
  const period: [string, string, string] = galician ? ["da mañá", "da tarde", "da noite"] : ["de la mañana", "de la tarde", "de la noche"];
  // "Las doce menos diez" is natural in words, but would put "doce" over
  // the printed 11 on a digital clock.
  const before = f.inWords && twelve && minute > 30;
  const spokenHour = before ? (hour % 12) + 1 : hour;
  const spokenMinute = before ? 60 - minute : minute;
  const one = spokenHour === 1;
  const article = galician ? (one ? "a" : "as") : one ? "la" : "las";
  const h = galician
    ? number(spokenHour).replace(/un$/, "unha").replace(/dous$/, "dúas")
    : number(spokenHour).replace(/uno$/, "una");
  const m = spokenMinute === 15 ? "cuarto" : minute === 30 ? "media" : number(spokenMinute);
  const connector = before ? "menos" : galician ? "e" : "y";
  const periodHour = (localHour + Number(before)) % 24;
  const marker =
    periodHour >= 20 || !periodHour
      ? period[2]
      : periodHour < 6
        ? galician
          ? "da madrugada"
          : "de la madrugada"
        : periodHour < 12
          ? period[0]
          : period[1];
  return {
    ...dateWords({
      day: number(day), month: monthName, year: year && yearNumber(year, number, "mil", galician ? "centos" : "cientos"),
    }, " de "),
    ...clock({
      hour: join(article, h), minute: minute && join(connector, m), dayPeriod: twelve && marker,
    }),
  };
}

const frenchBase = decimal(
  "zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit dix-neuf",
  "dix vingt trente quarante cinquante soixante",
  (t, u) => t + (u === "un" ? " et " : "-") + u,
);
function fr(n: number): string {
  if (n < 70) return frenchBase(n);
  if (n < 80) return n === 71 ? "soixante et onze" : "soixante-" + fr(n - 60);
  return n === 80 ? "quatre-vingts" : "quatre-vingt-" + fr(n - 80);
}

const de = decimal(
  "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn",
  "zehn zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig",
  (t, u) => (u === "eins" ? "ein" : u) + "und" + t,
);
const lb = decimal(
  "null eent zwee dräi véier fënnef sechs siwen aacht néng zéng eelef zwielef dräizéng véierzéng fofzéng siechzéng siwwenzéng uechtzéng nonzéng",
  "zéng zwanzeg drësseg véierzeg fofzeg siechzeg siwwenzeg achtzeg nonzeg",
  (t, u) => (u === "eent" ? "een" : u) + "an" + t,
);
function germanic(f: Fields, lux: boolean) {
  const { year, day, monthName, hour, minute, twelve, localHour } = f;
  const number = lux ? lb : de;
  const irregular: Record<number, string> = lux
    ? { 1: "éischten", 3: "drëtten", 7: "siwenten", 8: "aachten" }
    : { 1: "erste", 3: "dritte", 7: "siebte", 8: "achte" };
  const ordinal = irregular[day] ?? number(day) + (day < 20 ? "te" : "ste") + (lux ? "n" : "");
  const hours = hour === 1 ? (lux ? "eng" : "ein") : lux && hour === 2 ? "zwou" : number(hour);
  const periods: [string, string, string, string] = lux ? ["moies", "nomëttes", "owes", "nuets"] : ["morgens", "nachmittags", "abends", "nachts"];
  const period = periods[localHour < 5 || localHour >= 22 ? 3 : localHour < 12 ? 0 : localHour < 18 ? 1 : 2];
  return {
    ...dateWords({
      day: join(lux ? "den" : "der", ordinal), month: monthName,
      year: year && yearNumber(year, number, lux ? "dausend" : "tausend", lux ? "honnert" : "hundert", ""),
    }),
    ...clock({ hour: join(hours, lux ? "Auer" : "Uhr"), minute: minute && number(minute), dayPeriod: twelve && period }),
  };
}

const el = decimal(
  "μηδέν ένα δύο τρία τέσσερα πέντε έξι επτά οκτώ εννέα δέκα έντεκα δώδεκα δεκατρία δεκατέσσερα δεκαπέντε δεκαέξι δεκαεπτά δεκαοκτώ δεκαεννέα",
  "δέκα είκοσι τριάντα σαράντα πενήντα εξήντα εβδομήντα ογδόντα ενενήντα",
);
const mk = decimal(
  "нула еден два три четири пет шест седум осум девет десет единаесет дванаесет тринаесет четиринаесет петнаесет шеснаесет седумнаесет осумнаесет деветнаесет",
  "десет дваесет триесет четириесет педесет шеесет седумдесет осумдесет деведесет",
  (t, u) => t + " и " + u,
);
function mkOrdinal(n: number) {
  const ordinal = "нулти први втори трети четврти петти шести седми осми деветти".split(" ");
  return n < 10 ? ordinal[n]! : n < 20 || n % 10 === 0 ? mk(n) + "ти" : mk(n - (n % 10)) + " и " + ordinal[n % 10];
}

const mt = decimal(
  "żero wieħed tnejn tlieta erbgħa ħamsa sitta sebgħa tmienja disgħa għaxra ħdax tnax tlettax erbatax ħmistax sittax sbatax tmintax dsatax",
  "għaxra għoxrin tletin erbgħin ħamsin sittin sebgħin tmenin disgħin",
  (t, u) => u + " u " + t,
);
function malteseHour(h: number) {
  return (
    [
      "nofsillejl",
      "is-siegħa",
      "is-sagħtejn",
      "it-tlieta",
      "l-erbgħa",
      "il-ħamsa",
      "is-sitta",
      "is-sebgħa",
      "it-tmienja",
      "id-disgħa",
      "l-għaxra",
      "il-ħdax",
      "it-tnax",
    ][h] ?? mt(h)
  );
}

function eu(n: number): string {
  const small =
    "zero bat bi hiru lau bost sei zazpi zortzi bederatzi hamar hamaika hamabi hamahiru hamalau hamabost hamasei hamazazpi hemezortzi hemeretzi".split(
      " ",
    );
  if (n < 20) return small[n]!;
  const base = ["", "hogei", "berrogei", "hirurogei", "laurogei"][Math.floor(n / 20)]!;
  return n % 20 ? base + "ta " + small[n % 20] : base;
}

export const european: Readings = {
  en({ year, day, monthName, hour, minute, twelve, localHour }) {
    const y =
      year % 100 >= 10
        ? join(en(Math.floor(year / 100)), en(year % 100))
        : yearNumber(year, en, "thousand", "hundred");
    const period =
      localHour < 12
        ? "in the morning"
        : localHour < 18
          ? "in the afternoon"
          : localHour < 21
            ? "in the evening"
            : "at night";
    const special = twelve && !minute && localHour % 12 === 0;
    const time = special ? clock({ hour: localHour ? "noon" : "midnight" }) : clock({
      hour: join(!twelve && hour < 10 && "zero", en(hour)),
      minute: minute ? join(minute < 10 && "oh", en(minute)) : twelve ? "o’clock" : "hundred hours",
      dayPeriod: twelve && period,
    });
    return {
      ...dateWords({ month: monthName, day: englishDay(day), year: year && y }, " ", ", "),
      ...time,
    };
  },
  es: (f) => iberian(f, false),
  gl: (f) => iberian(f, true),
  de: (f) => germanic(f, false),
  lb: (f) => germanic(f, true),
  fr({ year, day, monthName, hour, minute, twelve, localHour }) {
    const special = localHour === 0 || localHour === 12;
    const h = special ? (localHour ? "midi" : "minuit") : hour === 1 ? "une heure" : fr(hour) + " heures";
    const period = localHour < 12 ? "du matin" : localHour < 18 ? "de l’après-midi" : "du soir";
    return {
      ...dateWords({ day: day === 1 ? "premier" : fr(day), month: monthName, year: year && yearNumber(year, fr, "mille", "cent") }),
      ...clock({
        hour: h,
        minute: minute === 30 && twelve ? (special ? "et demi" : "et demie") : minute && fr(minute),
        dayPeriod: twelve && !special && period,
      }),
    };
  },
  el({ year, day, monthName, hour, minute, twelve, localHour }) {
    const hours =
      hour === 13
        ? "δεκατρείς"
        : el(hour)
            .replace(/ένα$/, "μία")
            .replace(/τρία$/, "τρεις")
            .replace(/τέσσερα$/, "τέσσερις");
    const period =
      localHour < 5
        ? "τα ξημερώματα"
        : localHour < 12
          ? "το πρωί"
          : localHour < 15
            ? "το μεσημέρι"
            : localHour < 19
              ? "το απόγευμα"
              : "το βράδυ";
    return {
      ...dateWords({ day: day === 1 ? "πρώτη" : el(day), month: monthName, year: year && yearNumber(year, el, "χιλιάδες", "εκατόν") }),
      ...clock({
        hour: hours,
        minute: minute && "και " + (minute === 30 ? "μισή" : minute === 15 ? "τέταρτο" : el(minute)),
        dayPeriod: twelve && period,
      }),
    };
  },
  mk({ year, day, monthName, hour, minute, twelve, localHour }) {
    const y =
      year &&
      join(
        yearNumber(year - (year % 100), mk, "илјади", "стотини").replace(/^два /, "две "),
        year % 100 && mkOrdinal(year % 100).replace(/и$/, "а"),
        "година",
      );
    return {
      ...dateWords({ day: mkOrdinal(day), month: monthName, year: y }),
      ...clock({
        hour: mk(hour), minute: minute ? "и " + mk(minute) : "часот",
        dayPeriod: twelve && (localHour < 12 ? "претпладне" : "попладне"),
      }),
    };
  },
  mt({ year, day, monthName, hour, minute, twelve, localHour }) {
    const y =
      year &&
      (year >= 2000 && year < 2100
        ? "elfejn" + (year % 100 ? " u " + mt(year % 100) : "")
        : yearNumber(year, mt, "elef", "mija"));
    const period = localHour < 12 ? "ta’ filgħodu" : localHour < 18 ? "ta’ wara nofsinhar" : "ta’ filgħaxija";
    return {
      ...dateWords({ day: mt(day), month: monthName, year: y }, " ta’ ", " "),
      ...clock({
        hour: malteseHour(hour), minute: minute && "u " + (minute === 30 ? "nofs" : mt(minute)), dayPeriod: twelve && period,
      }),
    };
  },
  eu({ year, day, monthName, hour, minute, twelve, localHour }) {
    const y = yearNumber(year, eu, "mila", "ehun").replace("mila ", "mila eta ");
    const h = ["zeroak", "ordu bata", "ordu biak", "hirurak", "laurak"][hour] ?? eu(hour).replace(/a$/, "") + "ak";
    const period = localHour < 12 ? "goizeko" : localHour < 18 ? "arratsaldeko" : "gaueko";
    return {
      ...dateWords({
        year: year && y + (/[aeiou]$/.test(y) ? "ko" : "eko"),
        month: monthName + "ren", day: eu(day).replace(/a$/, "") + "a",
      }),
      ...clock({ dayPeriod: twelve && period, hour: h, minute: minute && "eta " + eu(minute) + " minutu" }),
    };
  },
};
