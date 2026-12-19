import { expect, it } from "vitest";
import { annotateOfflineLabel } from "./offline-readings.js";

it.each([
  ["cmn-hans", "塞尔维亚", "sài ěr wéi yà"],
  ["cmn-hans", "朝鲜", "cháo xiǎn"],
  ["cmn-hans", "蒙古", "měng gǔ"],
  ["cmn-hans", "突尼斯", "tū ní sī"],
  ["th", "ญี่ปุ่น", "yi-pun"],
  ["mt", "il-Ġappun", "ɪldʒapˈpuːn"],
  ["mt", "il-Korea ta’ Fuq", "ɪlkɔˈrɛːa taː fuːʔ"],
  ["de", "Deutschland", "ˈdɔʏ̯tʃlant"],
  ["el", "Ελλάδα", "eˈlaða"],
  ["fr", "Côte d’Ivoire", "kot di.vwaʁ"],
  ["cmn-hant", "亞洲", "yà zhōu"],
  ["cmn-hant", "塞爾維亞", "sè ěr wéi yà"],
  ["cmn-hant", "宏都拉斯", "hóng dū lā sī"],
  ["cmn-hant", "秘魯", "bì lǔ"],
  ["cmn-hant", "厄利垂亞", "è lì chuí yǎ"],
  ["cmn-hant", "沙烏地阿拉伯", "shā wū dì à lā bó"],
  ["cmn-hant", "還沒學會嗎？", "hái méi xué huì ma"],
  ["ko", "한국", "han guk"],
  ["ko", "독일", "do gil"],
  ["es", "Países Bajos", "Pa·í·ses Ba·jos"],
  ["es", "Guinea-Bisáu", "Gui·ne·a Bi·sáu"],
  ["es", "¡México!", "Mé·xi·co"],
  ["es", "Liechtenstein", "Liech·tens·tein"],
  ["es", "Islas Marshall", "Is·las Mar·shall"],
] as const)("keeps %s reading guides aligned for %s", async (lang, text, expected) => {
  const tokens = await annotateOfflineLabel(text, lang, { place: true });
  expect(tokens.map(t => t.text).join("")).toBe(text);
  expect(tokens.flatMap(t => t.phoneticToken ?? []).map(p => p[1]).join(" ")).toBe(expected);
});

it("keeps Maltese final apostrophes with the word and leaves unknown spellings unresolved", async () => {
  for (const form of ["ta’", "ta'"]) {
    const tokens = await annotateOfflineLabel(form, "mt");
    expect(tokens).toEqual([{ text: form, isWord: 1, phoneticToken: [[form, "taː"]] }]);
  }
  const [unknown] = await annotateOfflineLabel("xxyz", "mt");
  expect(unknown?.phoneticToken).toEqual([["xxyz"]]);
});
