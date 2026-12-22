import type { Readings } from "./index.js";
import { clock, dateWords, join, yearNumber } from "./numbers.js";

// Gujarati and Marathi have distinct number names throughout the first hundred.
const gujarati = [
  "શૂન્ય એક બે ત્રણ ચાર પાંચ છ સાત આઠ નવ",
  "દસ અગિયાર બાર તેર ચૌદ પંદર સોળ સત્તર અઢાર ઓગણીસ",
  "વીસ એકવીસ બાવીસ તેવીસ ચોવીસ પચ્ચીસ છવ્વીસ સત્તાવીસ અઠ્ઠાવીસ ઓગણત્રીસ",
  "ત્રીસ એકત્રીસ બત્રીસ તેત્રીસ ચોત્રીસ પાંત્રીસ છત્રીસ સાડત્રીસ અડત્રીસ ઓગણચાલીસ",
  "ચાલીસ એકતાલીસ બેતાલીસ ત્રેતાલીસ ચુમ્માલીસ પિસ્તાલીસ છેતાલીસ સુડતાલીસ અડતાલીસ ઓગણપચાસ",
  "પચાસ એકાવન બાવન ત્રેપન ચોપન પંચાવન છપ્પન સત્તાવન અઠ્ઠાવન ઓગણસાઠ",
  "સાઠ એકસઠ બાસઠ ત્રેસઠ ચોસઠ પાંસઠ છાસઠ સડસઠ અડસઠ ઓગણસિત્તેર",
  "સિત્તેર એકોતેર બોતેર તોતેર ચુમોતેર પંચોતેર છોતેર સિત્યોતેર ઇઠ્યોતેર ઓગણાએંસી",
  "એંસી એક્યાસી બ્યાસી ત્યાસી ચોર્યાસી પંચાસી છ્યાસી સિત્યાસી ઇઠ્યાસી નેવ્યાસી",
  "નેવું એકાણું બાણું ત્રાણું ચોરાણું પંચાણું છન્નું સત્તાણું અઠ્ઠાણું નવ્વાણું",
]
  .join(" ")
  .split(" ");
const marathi = [
  "शून्य एक दोन तीन चार पाच सहा सात आठ नऊ",
  "दहा अकरा बारा तेरा चौदा पंधरा सोळा सतरा अठरा एकोणीस",
  "वीस एकवीस बावीस तेवीस चोवीस पंचवीस सव्वीस सत्तावीस अठ्ठावीस एकोणतीस",
  "तीस एकतीस बत्तीस तेहतीस चौतीस पस्तीस छत्तीस सदतीस अडतीस एकोणचाळीस",
  "चाळीस एकेचाळीस बेचाळीस त्रेचाळीस चव्वेचाळीस पंचेचाळीस सेहेचाळीस सत्तेचाळीस अठ्ठेचाळीस एकोणपन्नास",
  "पन्नास एकावन्न बावन्न त्रेपन्न चौपन्न पंचावन्न छप्पन्न सत्तावन्न अठ्ठावन्न एकोणसाठ",
  "साठ एकसष्ट बासष्ट त्रेसष्ट चौसष्ट पासष्ट सहासष्ट सदुसष्ट अडुसष्ट एकोणसत्तर",
  "सत्तर एकाहत्तर बहात्तर त्र्याहत्तर चौऱ्याहत्तर पंचाहत्तर शहात्तर सत्याहत्तर अठ्ठ्याहत्तर एकोणऐंशी",
  "ऐंशी एक्याऐंशी ब्याऐंशी त्र्याऐंशी चौऱ्याऐंशी पंच्याऐंशी शहाऐंशी सत्त्याऐंशी अठ्ठ्याऐंशी एकोणनव्वद",
  "नव्वद एक्याण्णव ब्याण्णव त्र्याण्णव चौऱ्याण्णव पंच्याण्णव शहाण्णव सत्त्याण्णव अठ्ठ्याण्णव नव्याण्णव",
]
  .join(" ")
  .split(" ");

const tamil =
  "பூஜ்ஜியம் ஒன்று இரண்டு மூன்று நான்கு ஐந்து ஆறு ஏழு எட்டு ஒன்பது பத்து பதினொன்று பன்னிரண்டு பதின்மூன்று பதினான்கு பதினைந்து பதினாறு பதினேழு பதினெட்டு பத்தொன்பது".split(
    " ",
  );
const tamilTens = "பத்து இருபது முப்பது நாற்பது ஐம்பது அறுபது எழுபது எண்பது தொண்ணூறு".split(" ");
const tamilEndings = [
  "து",
  "த்தொன்று",
  "த்திரண்டு",
  "த்து மூன்று",
  "த்து நான்கு",
  "த்தைந்து",
  "த்தாறு",
  "த்தேழு",
  "த்தெட்டு",
  "த்தொன்பது",
];
function ta(n: number) {
  if (n < 20) return tamil[n]!;
  const base = tamilTens[Math.floor(n / 10) - 1]!;
  if (n >= 90) return n === 90 ? base : "தொண்ணூற்று " + tamil[n % 10];
  return base.slice(0, -2) + tamilEndings[n % 10];
}

const sinhalaMonths =
  "ජනවාරි පෙබරවාරි මාර්තු අප්‍රේල් මැයි ජූනි ජූලි අගෝස්තු සැප්තැම්බර් ඔක්තෝබර් නොවැම්බර් දෙසැම්බර්".split(" ");
const sinhala = "බිංදුව එක දෙක තුන හතර පහ හය හත අට නවය දහය එකොළහ දොළහ දහතුන දහහතර පහළොව දහසය දාහත දහඅට දහනවය".split(
  " ",
);
const siTens = "දහය විස්ස තිහ හතළිහ පනහ හැට හැත්තෑව අසූව අනූව".split(" ");
const siPrefixes = "දහ විසි තිස් හතළිස් පනස් හැට හැත්තෑ අසූ අනූ".split(" ");
function si(n: number) {
  if (n < 20) return sinhala[n]!;
  const index = Math.floor(n / 10) - 1;
  return n % 10 ? join(siPrefixes[index]!, sinhala[n % 10]!) : siTens[index]!;
}

export const southAsian: Readings = {
  gu({ year, day, monthName, hour, minute, twelve, localHour: h }) {
    const period = h < 5 || h >= 20 ? "રાત્રે" : h < 12 ? "સવારે" : h < 16 ? "બપોરે" : "સાંજે";
    return {
      ...dateWords({ day: gujarati[day]!, month: monthName, year: year && yearNumber(year, (n) => gujarati[n]!, "હજાર", "સો") }),
      ...clock({
        dayPeriod: twelve && period,
        hour: join(gujarati[hour]!, minute ? "વાગીને" : hour === 1 ? "વાગ્યો" : "વાગ્યા"),
        minute: minute && gujarati[minute]! + " મિનિટ",
      }),
    };
  },
  mr({ year, day, monthName, hour, minute, twelve, localHour: h }) {
    const period = h < 5 || h >= 20 ? "रात्रीचे" : h < 12 ? "सकाळचे" : h < 16 ? "दुपारचे" : "संध्याकाळचे";
    return {
      ...dateWords({ day: marathi[day]!, month: monthName, year: year && yearNumber(year, (n) => marathi[n]!, "हजार", "शे") }),
      ...clock({
        dayPeriod: twelve && period,
        hour: join(marathi[hour]!, minute ? "वाजून" : hour === 1 ? "वाजला" : "वाजले"),
        minute: minute && join(marathi[minute]!, minute === 1 ? "मिनिट" : "मिनिटे"),
      }),
    };
  },
  ta({ year, day, monthName, hour, minute, twelve, localHour: h }) {
    const period = h < 5 || h >= 19 ? "இரவு" : h < 12 ? "காலை" : h < 16 ? "மதியம்" : "மாலை";
    const y =
      year >= 2000 && year < 2100
        ? year === 2000
          ? "இரண்டாயிரம்"
          : "இரண்டாயிரத்து " + ta(year % 100)
        : yearNumber(year, ta, "ஆயிரம்", "நூறு");
    return {
      ...dateWords({ month: monthName, day: ta(day), year: year && y }),
      ...clock({
        dayPeriod: twelve && period,
        hour: join(hour === 1 ? "ஒரு" : ta(hour), "மணி"),
        minute: minute && (minute === 1 ? "ஒரு" : ta(minute)) + " நிமிடம்",
      }),
    };
  },
  si({ year, month, day, hour, minute, twelve, localHour: h }) {
    const period = h < 5 || h >= 19 ? "රෑ" : h < 12 ? "උදේ" : h < 16 ? "දවල්" : "හවස";
    const y =
      year >= 2000 && year < 2100
        ? join("දෙදහස්", year % 100 && si(year % 100))
        : yearNumber(year, si, "දහස්", "සිය");
    const dayText = ["", "පළමුවැනිදා", "දෙවැනිදා", "තුන්වැනිදා"][day] || si(day) + " වැනිදා";
    return {
      ...dateWords({ year: year && y + " වසරේ", month: sinhalaMonths[month - 1]!, day: dayText }),
      ...clock({ dayPeriod: twelve && period, hour: si(hour) + "යි", minute: minute && si(minute) + "යි" }),
    };
  },
};
