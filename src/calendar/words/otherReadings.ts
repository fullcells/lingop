import type { Fields, Readings } from "./index.js";
import { clock, dateWords, decimal, join, yearNumber } from "./numbers.js";

const uz = decimal(
  "nol bir ikki uch to‘rt besh olti yetti sakkiz to‘qqiz",
  "o‘n yigirma o‘ttiz qirq ellik oltmish yetmish sakson to‘qson",
);
const uzOrdinal = (text: string) => text + (/[ai]$/.test(text) ? "nchi" : "inchi");
const kk = decimal(
  "нөл бір екі үш төрт бес алты жеті сегіз тоғыз",
  "он жиырма отыз қырық елу алпыс жетпіс сексен тоқсан",
);
function kkOrdinal(number: string) {
  const last = number.split(" ").at(-1)!;
  const ending = /[әеіөү]у?$/.test(last)
    ? "нші"
    : /[аы]$/.test(last)
      ? "ншы"
      : /[әеіөү]/.test(last)
        ? "інші"
        : "ыншы";
  return number + ending;
}

const malay = "kosong satu dua tiga empat lima enam tujuh lapan sembilan sepuluh sebelas".split(" ");
function malayNumber(n: number, ms: boolean): string {
  if (n === 8 && !ms) return "delapan";
  if (n === 0 && !ms) return "nol";
  if (n < 12) return malay[n]!;
  if (n < 20) return malayNumber(n - 10, ms) + " belas";
  return join(malayNumber(Math.floor(n / 10), ms), "puluh", n % 10 && malayNumber(n % 10, ms));
}
function malayClock(f: Fields, ms: boolean) {
  const { year, day, monthName, hour, minute, twelve, localHour: h } = f;
  const number = (n: number) => malayNumber(n, ms);
  const period =
    h < 11 ? "pagi" : h < 15 ? (ms ? "tengah hari" : "siang") : h < 19 ? (ms ? "petang" : "sore") : "malam";
  return {
    ...dateWords({ day: number(day), month: monthName, year: year && yearNumber(year, number, "ribu", "ratus") }),
    ...clock({
      hour: join("pukul", number(hour)),
      minute: minute && join(ms ? "lebih" : "lewat", number(minute), ms ? "minit" : "menit"),
      dayPeriod: twelve && period,
    }),
  };
}

const ha = decimal(
  "sifili ɗaya biyu uku huɗu biyar shida bakwai takwas tara",
  "goma ashirin talatin arba’in hamsin sittin saba’in tamanin casa’in",
  (t, u) => t + " da " + u,
);
const tagalog =
  "sero isa dalawa tatlo apat lima anim pito walo siyam sampu labing-isa labindalawa labintatlo labing-apat labinlima labing-anim labimpito labingwalo labinsiyam".split(
    " ",
  );
const tagalogTens = "sampu dalawampu tatlumpu apatnapu limampu animnapu pitumpu walumpu siyamnapu".split(" ");
const linker = (text: string) => text + (/[aeiou]$/.test(text) ? "ng" : " na");
function fil(n: number) {
  if (n < 20) return tagalog[n]!;
  return tagalogTens[Math.floor(n / 10) - 1] + (n % 10 ? "’t " + tagalog[n % 10] : "");
}
const spanishHours =
  "alas-dose ala-una alas-dos alas-tres alas-kuwatro alas-singko alas-sais alas-siyete alas-otso alas-nuwebe alas-diyes alas-onse alas-dose".split(
    " ",
  );

const viDigits = "không một hai ba bốn năm sáu bảy tám chín".split(" ");
function viNumber(n: number): string {
  if (n < 10) return viDigits[n]!;
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  const last = unit === 5 ? "lăm" : unit === 1 && tens > 1 ? "mốt" : viDigits[unit]!;
  return join(tens === 1 ? "mười" : viDigits[tens] + " mươi", unit && last);
}

function viYear(year: number) {
  const thousands = Math.floor(year / 1000);
  const hundreds = Math.floor(year / 100) % 10;
  const rest = year % 100;
  // Keep the zero hundreds in years such as 2005 and 2026.
  return join(
    "năm",
    thousands && viNumber(thousands) + " nghìn",
    (hundreds || (thousands && rest)) && viNumber(hundreds) + " trăm",
    year >= 100 && rest > 0 && rest < 10 && "linh",
    rest && viNumber(rest),
  );
}

const thaiDigits = "ศูนย์ หนึ่ง สอง สาม สี่ ห้า หก เจ็ด แปด เก้า".split(" ");
function th(n: number) {
  if (n < 10) return thaiDigits[n]!;
  const tens = Math.floor(n / 10);
  const rest = n % 10;
  return (
    (tens === 1 ? "" : tens === 2 ? "ยี่" : thaiDigits[tens]) +
    "สิบ" +
    (rest === 1 ? "เอ็ด" : rest ? thaiDigits[rest] : "")
  );
}
function thaiHour(h: number) {
  if (!h) return "เที่ยงคืน";
  if (h < 6) return "ตี" + th(h);
  if (h < 12) return th(h) + "โมงเช้า";
  if (h === 12) return "เที่ยง";
  if (h === 13) return "บ่ายโมง";
  if (h < 16) return "บ่าย" + th(h - 12) + "โมง";
  if (h < 19) return th(h - 12) + "โมงเย็น";
  return th(h - 18) + "ทุ่ม";
}

export const otherReadings: Readings = {
  uz({ year, monthName, day, hour, localHour, minute, twelve }) {
    const period = localHour < 12 ? "ertalab" : localHour < 18 ? "kunduzi" : "kechqurun";
    return {
      ...dateWords({ year: year && uzOrdinal(yearNumber(year, uz, "ming", "yuz")) + " yil", day: uzOrdinal(uz(day)), month: monthName }),
      ...clock({
        dayPeriod: twelve && period,
        hour: join("soat", uz(hour) + (minute ? "dan" : "")),
        minute: minute && uz(minute) + " daqiqa o‘tdi",
      }),
    };
  },
  kk({ year, monthName, day, hour, localHour, minute, twelve }) {
    const period = localHour < 12 ? "таңғы" : localHour < 18 ? "күндізгі" : "кешкі";
    const from =
      hour === 10
        ? "нан"
        : hour === 20
          ? "дан"
          : ["ден", "ден", "ден", "тен", "тен", "тен", "дан", "ден", "ден", "дан"][hour % 10];
    return {
      ...dateWords({
        year: year && kkOrdinal(yearNumber(year, kk, "мың", "жүз")) + " жыл",
        day: kkOrdinal(kk(day)), month: monthName,
      }),
      ...clock({
        dayPeriod: twelve && period,
        hour: join("сағат", kk(hour) + (minute && minute !== 30 ? from : "")),
        minute: minute === 30 ? "жарым" : minute && join(kk(minute), "минут кетті"),
      }),
    };
  },
  id: (f) => malayClock(f, false),
  ms: (f) => malayClock(f, true),
  vi({ year, month, day, hour, localHour: h, minute, twelve }) {
    const period = h === 0 || h >= 22 ? "đêm" : h < 12 ? "sáng" : h === 12 ? "trưa" : h < 18 ? "chiều" : "tối";
    return {
      ...dateWords({ day: "ngày " + viNumber(day), month: "tháng " + viNumber(month), year: year && viYear(year) }),
      ...clock({
        hour: viNumber(hour) + " giờ",
        minute: minute && viNumber(minute) + " phút",
        dayPeriod: twelve && period,
      }),
    };
  },
  ha({ year, monthName, day, hour, minute, twelve, localHour: h }) {
    const period = h < 5 || h >= 20 ? "na dare" : h < 12 ? "na safe" : h < 16 ? "na rana" : "na yamma";
    const y = join(
      "dubu",
      ha(Math.floor(year / 1000)),
      Math.floor(year / 100) % 10 && "da ɗari " + ha(Math.floor(year / 100) % 10),
      year % 100 && "da " + ha(year % 100),
    );
    return {
      ...dateWords({ day: ha(day) + " ga", month: monthName, year: year && "shekara ta " + y }),
      ...clock({ hour: join("ƙarfe", ha(hour)), minute: minute && "da minti " + ha(minute), dayPeriod: twelve && period }),
    };
  },
  fil({ year, monthName, day, hour, minute, twelve, localHour: h }) {
    const period =
      h < 5 ? "ng madaling araw" : h < 12 ? "ng umaga" : h === 12 ? "ng tanghali" : h < 18 ? "ng hapon" : "ng gabi";
    const y = join(
      linker(fil(Math.floor(year / 1000))),
      "libo",
      Math.floor(year / 100) % 10 && linker(fil(Math.floor(year / 100) % 10)) + " daan",
      year % 100 && "at " + fil(year % 100),
    );
    return {
      ...dateWords({ day: "ika" + fil(day) + " ng", month: monthName, year: year && y }, " ", ", "),
      ...clock(twelve
        ? { minute: minute && linker(fil(minute)) + " minuto makalipas ang", hour: spanishHours[hour]!, dayPeriod: period }
        : { hour: join(linker(fil(hour)), "oras"), minute: minute && "at " + linker(fil(minute)) + " minuto" }),
    };
  },
  th({ year, monthName, day, localHour, minute, twelve }) {
    return {
      ...dateWords({
        day: "วันที่" + th(day), month: monthName,
        year: year && "พุทธศักราช" + yearNumber(year + 543, th, "พัน", "ร้อย", ""),
      }),
      ...clock({ hour: twelve ? thaiHour(localHour) : th(localHour) + "นาฬิกา", minute: minute && th(minute) + "นาที" }),
    };
  },
};
