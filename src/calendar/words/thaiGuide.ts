import type { PhoneticToken } from "../../core/annotation/types.js";

// Calendar-only syllables romanized with Lingoprocessor's thai-reading-guide.
// Newer Lingop releases expect supplied readings, including for Thai labels.
const readings: Record<string, string> = {
  "วันที่": "wan-thîi",
  "และ": "lɛ́",
  "เวลา": "wee-laa",
  "พุทธศักราช": "phút-thá-sàk-kà-ràat",
  "วันอาทิตย์": "wan-aa-thít",
  "วันจันทร์": "wan-jan",
  "วันอังคาร": "wan-ang-khaan",
  "วันพุธ": "wan-phút",
  "วันพฤหัสบดี": "wan-phá-rɯ́-hàt-sà-bɔɔ-dii",
  "วันศุกร์": "wan-sùk",
  "วันเสาร์": "wan-sǎo",
  "มกราคม": "má-kà-raa-khom",
  "กุมภาพันธ์": "kum-phaa-phan",
  "มีนาคม": "mii-naa-khom",
  "เมษายน": "mee-sǎa-yon",
  "พฤษภาคม": "phrɯ́t-sà-phaa-khom",
  "มิถุนายน": "mí-thù-naa-yon",
  "กรกฎาคม": "kà-rá-kà-daa-khom",
  "สิงหาคม": "sǐng-hǎa-khom",
  "กันยายน": "kan-yaa-yon",
  "ตุลาคม": "tù-laa-khom",
  "พฤศจิกายน": "phrɯ́t-sà-jì-kaa-yon",
  "ธันวาคม": "than-waa-khom",
  "ศูนย์": "sǔun",
  "หนึ่ง": "nɯ̀ng",
  "สอง": "sɔ̌ɔng",
  "สาม": "sǎam",
  "สี่": "sìi",
  "ห้า": "hâa",
  "หก": "hòk",
  "เจ็ด": "jèt",
  "แปด": "pɛ̀ɛt",
  "เก้า": "kâo",
  "ยี่": "yîi",
  "เอ็ด": "èt",
  "สิบ": "sìp",
  "ร้อย": "rɔ́ɔi",
  "พัน": "phan",
  "นาฬิกา": "naa-lí-kaa",
  "นาที": "naa-thii",
  "เที่ยงคืน": "thîiang-khɯɯn",
  "เที่ยง": "thîiang",
  "ตี": "tii",
  "โมง": "moong",
  "เช้า": "cháo",
  "บ่าย": "bàai",
  "เย็น": "yen",
  "ทุ่ม": "thûm"
};
const terms = Object.keys(readings).sort((a, b) => b.length - a.length);

export function thaiCalendarReading(text: string): PhoneticToken | null {
  const parts: PhoneticToken = [];
  for (let i = 0; i < text.length;) {
    const term = terms.find(key => text.startsWith(key, i));
    if (!term) return null;
    parts.push([term, readings[term]!]);
    i += term.length;
  }
  return parts;
}
