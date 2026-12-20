import { describe, expect, it } from "vitest";

import {
  getMainScriptReadingGuidePart,
  getMainScriptReadingGuideToken,
} from "./main-script-reading-guide.js";

describe("getMainScriptReadingGuidePart", () => {
  it("ports local main-script conversions from OmniAccess", async () => {
    await expect(getMainScriptReadingGuidePart("el", "γεια")).resolves.toEqual([
      "γεια",
      "gia",
    ]);
    await expect(getMainScriptReadingGuidePart("ko", "한국")).resolves.toEqual([
      "한국",
      "hanguk",
    ]);
    await expect(getMainScriptReadingGuidePart("tok", "pona")).resolves.toEqual([
      "pona",
      "pona",
    ]);
    await expect(
      getMainScriptReadingGuidePart("arz", "مرحبا"),
    ).resolves.toEqual(["مرحبا", "abḥrm"]);

    const sinhalaGuide = await getMainScriptReadingGuidePart("si", "සිංහල");
    expect(sinhalaGuide?.[0]).toBe("සිංහල");
    expect(sinhalaGuide?.[1]).toBeTruthy();
  });

  it("returns null for languages without a local reading guide", async () => {
    await expect(getMainScriptReadingGuidePart("en", "hello")).resolves.toBeNull();
    await expect(getMainScriptReadingGuidePart("th", "ไทย")).resolves.toBeNull();
    await expect(getMainScriptReadingGuideToken("th", "ชุดเดรส")).resolves.toBeNull();
  });

  it("aligns Korean spelling to NFC graphemes", async () => {
    await expect(
      getMainScriptReadingGuideToken("ko", "선생님".normalize("NFD")),
    ).resolves.toEqual([
      ["선", "seon"],
      ["생", "saeng"],
      ["님", "nim"],
    ]);
  });

  it("keeps Korean affix markers attached to the edge graphemes", async () => {
    await expect(
      getMainScriptReadingGuideToken("ko", "‿어요‿"),
    ).resolves.toEqual([
      ["‿어", "‿eo"],
      ["요‿", "yo‿"],
    ]);
  });

  it("wraps established whole-token guides in a phonetic token", async () => {
    await expect(
      getMainScriptReadingGuideToken("el", "γεια"),
    ).resolves.toEqual([["γεια", "gia"]]);
    await expect(
      getMainScriptReadingGuideToken("en", "hello"),
    ).resolves.toBeNull();
  });
});


describe("Korean contextual spelling guides", () => {
  it.each([
    ["학교", ["hak", "gyo"]],
    ["북한", ["buk", "han"]],
    ["북한산", ["buk", "han", "san"]],
    ["북한에", ["buk", "ha", "ne"]],
    ["수북한", ["su", "bu", "kan"]],
    ["북마케도니아", ["bung", "ma", "ke", "do", "ni", "a"]],
    ["국물", ["gung", "mul"]],
    ["같이", ["ga", "chi"]],
    ["먹어요", ["meo", "geo", "yo"]],
    ["신라", ["sil", "la"]],
    ["깨끗하다", ["kkae", "kkeu", "ta", "da"]],
    ["깨끗한", ["kkae", "kkeu", "tan"]],
    ["깨끗해", ["kkae", "kkeu", "tae"]],
    ["깨끗합니다", ["kkae", "kkeu", "tam", "ni", "da"]],
    ["비슷하다", ["bi", "seu", "ta", "da"]],
    ["못하다", ["mo", "ta", "da"]],
    ["깨끗이", ["kkae", "kkeu", "si"]],
    ["동영상", ["dong", "nyeong", "sang"]],
    ["필요하다", ["pi", "ryo", "ha", "da"]],
    ["검은색", ["geo", "meun", "saek"]],
    ["앞에", ["a", "pe"]],
    ["안에", ["a", "ne"]],
    ["앞으로", ["a", "peu", "ro"]],
    ["파인애플", ["pa", "i", "nae", "peul"]],
    ["문어", ["mu", "neo"]],
    ["음악가", ["eu", "mak", "ga"]],
    ["음악", ["eu", "mak"]],
    ["밑에", ["mi", "te"]],
    ["편의점", ["pyeo", "nui", "jeom"]],
    ["손에는", ["so", "ne", "neun"]],
    ["마음에", ["ma", "eu", "me"]],
    ["옆으로", ["yeo", "peu", "ro"]],
    ["밭에서", ["ba", "te", "seo"]],
    ["문이", ["mu", "ni"]],
    ["검은빛", ["geo", "meun", "bit"]],
    ["농익은", ["nong", "ni", "geun"]],
    ["불필요해", ["bul", "pi", "ryo", "hae"]],
    ["월요일", ["wo", "ryo", "il"]],
    ["동영상으로", ["dong", "nyeong", "sang", "eu", "ro"]],
    ["완행열차", ["wan", "haeng", "nyeol", "cha"]],
    ["경영상", ["gyeong", "yeong", "sang"]],
    ["알약", ["al", "lyak"]],
    ["담요", ["dam", "nyo"]],
    ["솜이불", ["som", "ni", "bul"]],
    ["밭이", ["ba", "chi"]],
    ["열여섯", ["yeol", "lyeo", "seot"]],
    ["밤잎", ["bam", "nip"]],
    ["은행잎", ["eun", "haeng", "nip"]],
    ["흰색", ["huin", "saek"]],
    ["좋다", ["jo", "ta"]],
    ["좋아", ["jo", "a"]],
    ["닭이", ["dal", "gi"]],
    ["꽃잎", ["kkon", "nip"]],
    ["나뭇잎", ["na", "mun", "nip"]],
    ["잎", ["ip"]],
    ["깻잎", ["kkaen", "nip"]],
    ["감사합니다", ["gam", "sa", "ham", "ni", "da"]],
    ["와왜외워웨위의", ["wa", "wae", "oe", "wo", "we", "wi", "ui"]],
  ])("aligns %s after whole-sequence conversion", async (text, spellings) => {
    const token = await getMainScriptReadingGuideToken("ko", text);
    expect(token).toEqual([...text].map((char, i) => [char, spellings[i]]));
    expect(token?.map((part) => part[1]).join("")).toBe(
      (await getMainScriptReadingGuidePart("ko", text))?.[1],
    );
  });

  it("normalizes decomposed Hangul before applying contextual rules", async () => {
    await expect(getMainScriptReadingGuideToken("ko", "같이".normalize("NFD")))
      .resolves.toEqual([["같", "ga"], ["이", "chi"]]);
    await expect(getMainScriptReadingGuidePart("ko", "같이".normalize("NFD")))
      .resolves.toEqual(["같이".normalize("NFD"), "gachi"]);
  });

  it("keeps aspiration inside a word in whole-token fallbacks", async () => {
    const phrase = "깨끗한 옷 한 벌";
    const expected = [phrase, "kkaekkeutan ot han beol"];
    await expect(getMainScriptReadingGuidePart("ko", phrase.normalize("NFD"))).resolves.toEqual([
      phrase.normalize("NFD"), expected[1],
    ]);
    await expect(getMainScriptReadingGuideToken("ko", phrase)).resolves.toEqual([expected]);
  });

  it("uses the same boundaries in mixed text and keeps separate words separate", async () => {
    const text = "동영상 2개, 필요해! 손 안에";
    const expected = [text, "dongnyeongsang 2gae, piryohae! son ane"];
    await expect(getMainScriptReadingGuidePart("ko", text.normalize("NFD")))
      .resolves.toEqual([text.normalize("NFD"), expected[1]]);
    await expect(getMainScriptReadingGuideToken("ko", text)).resolves.toEqual([expected]);
  });

  it("keeps noun boundaries in a mixed Korean phrase", async () => {
    const text = "한국, 북한, 독일";
    await expect(getMainScriptReadingGuideToken("ko", text))
      .resolves.toEqual([[text, "hanguk, bukhan, dogil"]]);
  });

  it("preserves affix markers around contextual guides", async () => {
    await expect(getMainScriptReadingGuideToken("ko", "‿같이‿"))
      .resolves.toEqual([["‿같", "‿ga"], ["이‿", "chi‿"]]);
  });

  it.each(["", "‿", "ㄱ", "학교 😊", "한국ABC", "3개", "같이 가요"])(
    "uses a whole-token fallback for %s", async (text) => {
      const part = await getMainScriptReadingGuidePart("ko", text);
      expect(await getMainScriptReadingGuideToken("ko", text)).toEqual([part]);
    },
  );

  it("does not inherit mutable Koroman dictionaries from other consumers", async () => {
    const { setCustomDictionary, clearCustomDictionary } = await import("koroman");
    try {
      setCustomDictionary({ 한국: "unexpected" });
      await expect(getMainScriptReadingGuideToken("ko", "한국"))
        .resolves.toEqual([["한", "han"], ["국", "guk"]]);
    } finally {
      clearCustomDictionary();
    }
  });
});

describe("Modern Greek local reading guides", () => {
  it.each([
    ["Ευρώπη", "Evrópi"],
    ["Γουινέα", "Gouinéa"],
    ["Γουιάνα", "Gouiána"],
    ["υιός", "iós"],
    ["γεύμα", "yévma"],
    ["Εύβοια", "Évia"],
    ["Μαυροβούνιο", "Mavrovoúnio"],
    ["αύριο", "ávrio"],
    ["κατεύθυνση", "katéfthinsi"],
    ["Αυστραλία", "Afstralía"],
    ["Εύκολο", "Éfkolo"],
    ["ευχαριστώ", "efkharistó"],
    ["ευαίσθητη", "evésthiti"],
    ["ΕΥΡΩΠΗ", "EVROPI"],
    ["ΕΥΧΑΡΙΣΤΩ", "EFKHARISTO"],
    ["Ελλάδα", "Elláda"],
    ["Γερμανία", "Yermanía"],
    ["άυλος", "áilos"],
    ["αϋπνία", "aïpnía"],
    ["Μάιος", "Máios"],
    ["μαΐου", "maï\u0301ou"],
    ["άγγελος", "ángelos"],
    ["English 42 – Αθήνα, Ευρώπη!", "English 42 – Athína, Evrópi!"],
  ])("converts %s without a word list", async (text, expected) => {
    for (const form of [text, text.normalize("NFD")]) {
      expect(await getMainScriptReadingGuideToken("el", form)).toEqual([[form, expected]]);
    }
  });
});
