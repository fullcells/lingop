import type { CalendarFormat } from "./format.js";

// Reduced ICU builds may omit the locale entirely or return placeholders like M09.
// These labels and patterns come from Node 22's full Intl.DateTimeFormat data.
// Calendar tests compare them against the native formatter for each option.
type LocaleData = {
  months: string[];
  shortMonths: string[];
  weekdays: string[];
  shortWeekdays: string[];
  periods: [string, string];
  short: string;
  date: string;
  withYear: string;
};

export const calendarFallbacks: Record<string, LocaleData> = {
  uz: {
    months: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
    shortMonths: ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"],
    weekdays: ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"],
    shortWeekdays: ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"],
    periods: ["TO", "TK"],
    short: "{day}-{month}",
    date: "{day}-{month}",
    withYear: "{day}-{month}, {year}",
  },
  kk: {
    months: ["қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан"],
    shortMonths: ["қаң.", "ақп.", "нау.", "сәу.", "мам.", "мау.", "шіл.", "там.", "қыр.", "қаз.", "қар.", "жел."],
    weekdays: ["жексенбі", "дүйсенбі", "сейсенбі", "сәрсенбі", "бейсенбі", "жұма", "сенбі"],
    shortWeekdays: ["жс", "дс", "сс", "ср", "бс", "жм", "сб"],
    periods: ["AM", "PM"],
    short: "{day} {month}",
    date: "{day} {month}",
    withYear: "{year} ж. {day} {month}",
  },
  eu: {
    months: ["urtarrila", "otsaila", "martxoa", "apirila", "maiatza", "ekaina", "uztaila", "abuztua", "iraila", "urria", "azaroa", "abendua"],
    shortMonths: ["urt.", "ots.", "mar.", "api.", "mai.", "eka.", "uzt.", "abu.", "ira.", "urr.", "aza.", "abe."],
    weekdays: ["igandea", "astelehena", "asteartea", "asteazkena", "osteguna", "ostirala", "larunbata"],
    shortWeekdays: ["ig.", "al.", "ar.", "az.", "og.", "or.", "lr."],
    periods: ["AM", "PM"],
    short: "{month} {day}(a)",
    date: "{month}ren {day}(a)",
    withYear: "{year}(e)ko {month}ren {day}(a)",
  },
  mt: {
    months: ["Jannar", "Frar", "Marzu", "April", "Mejju", "Ġunju", "Lulju", "Awwissu", "Settembru", "Ottubru", "Novembru", "Diċembru"],
    shortMonths: ["Jan", "Fra", "Mar", "Apr", "Mej", "Ġun", "Lul", "Aww", "Set", "Ott", "Nov", "Diċ"],
    weekdays: ["Il-Ħadd", "It-Tnejn", "It-Tlieta", "L-Erbgħa", "Il-Ħamis", "Il-Ġimgħa", "Is-Sibt"],
    shortWeekdays: ["Ħad", "Tne", "Tli", "Erb", "Ħam", "Ġim", "Sib"],
    periods: ["AM", "PM"],
    short: "{month} {day}",
    date: "{day} ta’ {month}",
    withYear: "{day} ta’ {month} {year}",
  },
  gl: {
    months: ["xaneiro", "febreiro", "marzo", "abril", "maio", "xuño", "xullo", "agosto", "setembro", "outubro", "novembro", "decembro"],
    shortMonths: ["xan.", "feb.", "mar.", "abr.", "maio", "xuño", "xul.", "ago.", "set.", "out.", "nov.", "dec."],
    weekdays: ["domingo", "luns", "martes", "mércores", "xoves", "venres", "sábado"],
    shortWeekdays: ["dom.", "luns", "mar.", "mér.", "xov.", "ven.", "sáb."],
    periods: ["a.m.", "p.m."],
    short: "{day} de {month}",
    date: "{day} de {month}",
    withYear: "{day} de {month} de {year}",
  },
  mk: {
    months: ["јануари", "февруари", "март", "април", "мај", "јуни", "јули", "август", "септември", "октомври", "ноември", "декември"],
    shortMonths: ["јан.", "фев.", "мар.", "апр.", "мај", "јун.", "јул.", "авг.", "сеп.", "окт.", "ное.", "дек."],
    weekdays: ["недела", "понеделник", "вторник", "среда", "четврток", "петок", "сабота"],
    shortWeekdays: ["нед.", "пон.", "вто.", "сре.", "чет.", "пет.", "саб."],
    periods: ["претпл.", "попл."],
    short: "{day} {month}",
    date: "{day} {month}",
    withYear: "{day} {month} {year} г.",
  },
  ha: {
    months: ["Janairu", "Faburairu", "Maris", "Afirilu", "Mayu", "Yuni", "Yuli", "Agusta", "Satumba", "Oktoba", "Nuwamba", "Disamba"],
    shortMonths: ["Jan", "Fab", "Mar", "Afi", "May", "Yun", "Yul", "Agu", "Sat", "Okt", "Nuw", "Dis"],
    weekdays: ["Lahadi", "Litinin", "Talata", "Laraba", "Alhamis", "Jummaʼa", "Asabar"],
    shortWeekdays: ["Lah", "Lit", "Tal", "Lar", "Alh", "Jum", "Asa"],
    periods: ["SF", "YM"],
    short: "{month} {day}",
    date: "{month} {day}",
    withYear: "{day} {month}, {year}",
  },
  lb: {
    months: ["Januar", "Februar", "Mäerz", "Abrëll", "Mee", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
    shortMonths: ["Jan.", "Feb.", "Mäe.", "Abr.", "Mee", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."],
    weekdays: ["Sonndeg", "Méindeg", "Dënschdeg", "Mëttwoch", "Donneschdeg", "Freideg", "Samschdeg"],
    shortWeekdays: ["Son", "Méi", "Dën", "Mët", "Don", "Fre", "Sam"],
    periods: ["moies", "nomëttes"],
    short: "{day}. {month}",
    date: "{day}. {month}",
    withYear: "{day}. {month} {year}",
  },
  si: {
    months: ["දුරුතු", "නවම්", "මැදින්", "බක්", "වෙසක්", "පොසොන්", "ඇසළ", "නිකිණි", "බිනර", "වප්", "ඉල්", "උඳුවප්"],
    shortMonths: ["දුරුතු", "නවම්", "මැදින්", "බක්", "වෙසක්", "පොසොන්", "ඇසළ", "නිකිණි", "බිනර", "වප්", "ඉල්", "උඳුවප්"],
    weekdays: ["ඉරිදා", "සඳුදා", "අඟහරුවාදා", "බදාදා", "බ්‍රහස්පතින්දා", "සිකුරාදා", "සෙනසුරාදා"],
    shortWeekdays: ["ඉරිදා", "සඳුදා", "අඟහ", "බදාදා", "බ්‍රහස්", "සිකු", "සෙන"],
    periods: ["පෙ.ව.", "ප.ව."],
    short: "{month} {day}",
    date: "{month} {day}",
    withYear: "{year} {month} {day}",
  },
};

export function createFallbackFormatter(lang: string, settings: CalendarFormat) {
  const data = calendarFallbacks[lang];
  if (!data) throw new RangeError("Missing calendar locale");
  const pattern = settings.year ? data.withYear : data.date;
  // All nine locales default to a 24-hour clock with Latin digits.
  const twelve = settings.hourCycle === "h12";
  const separator = lang === "si" ? "." : ":";
  const padded = (value: number) => String(value).padStart(2, "0");

  return (now: Date) => {
    const date = (template: string, months: string[]): Intl.DateTimeFormatPart[] =>
      template.split(/(\{(?:month|day|year)\})/).filter(Boolean).map(value => {
        if (value === "{month}") return { type: "month", value: months[now.getMonth()]! };
        if (value === "{day}") return { type: "day", value: String(now.getDate()) };
        if (value === "{year}") return { type: "year", value: String(now.getFullYear()) };
        return { type: "literal", value };
      });
    const dateParts = date(pattern, data.months);
    const hour = now.getHours();
    const timeParts: Intl.DateTimeFormatPart[] = [
      { type: "hour", value: String(twelve ? hour % 12 || 12 : hour) },
      { type: "literal", value: separator },
      { type: "minute", value: padded(now.getMinutes()) },
    ];
    if (twelve) {
      const period = { type: "dayPeriod", value: data.periods[hour < 12 ? 0 : 1] } as const;
      if (lang === "si") timeParts.unshift(period, { type: "literal", value: " " });
      else timeParts.push({ type: "literal", value: " " }, period);
    }
    const time = timeParts.map(p => p.value).join("");
    return {
      shortDate: date(data.short, data.shortMonths).map(p => p.value).join(""),
      date: dateParts.map(p => p.value).join(""),
      dateParts,
      time, timeParts, spokenTime: time,
      monthName: data.months[now.getMonth()]!,
      weekday: settings.weekday ? data.weekdays[now.getDay()]! : "",
      shortWeekday: settings.weekday ? data.shortWeekdays[now.getDay()]! : "",
    };
  };
}
