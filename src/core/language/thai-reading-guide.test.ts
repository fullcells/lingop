import { expect, it } from "vitest";
import { romanizeThaiReading } from "./thai-reading-guide.js";

it.each([
  ["กา-ก่า-ก้า-ก๊า-ก๋า", "kaa-kàa-kâa-káa-kǎa"],
  ["มา-ม่า-ม้า-หฺมา", "maa-mâa-máa-mǎa"],
  ["ปัด-ปาด-พัก-พาก", "pàt-pàat-phák-phâak"],
  ["ขา-ขาด-คิด-คีบ", "khǎa-khàat-khít-khîip"],
  ["ปู-ปุ-ผึ้ง-ถือ", "puu-pù-phɯ̂ng-thɯ̌ɯ"],
  ["เสียง-เลือก-ทวน", "sǐiang-lɯ̂ɯak-thuuan"],
  ["ไท-ไต้-ต้าย", "thai-tâi-tâai"],
  ["เอา-อำ-เจอ-เจ็บ", "ao-am-jɤɤ-jèp"],
  ["หฺน้า-หฺลัก", "nâa-làk"],
  ["กฺลาง-สู้-สะ-ถาน", "klaang-sûu-sà-thǎan"],
  ["ไอ๊ส-แลน", "áis-lɛɛn"],
])("renders phonetic Thai syllables %s", (input, expected) => {
  expect(romanizeThaiReading(input)).toBe(expected.normalize("NFC"));
});

it.each(["", "กา-", "ก", "ABC", "ไทย", "ญี่ปุ่น", "ก่้า", "กฺกา", "กฺ", "หมู"])(
  "rejects unsupported or unsyllabified input %s", input => {
    expect(() => romanizeThaiReading(input)).toThrow("Unsupported Thai");
  },
);
