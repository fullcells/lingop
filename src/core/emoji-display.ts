// Keep display-only clients independent of the catalogue, network and English morphology.
/* 20250925: Color Emoji Replacements
	Replacing Emoji rather than Gloss - since Emojis can exist in other words:
	replacements:
		red - 🔴->[🎨🍓] - used by "Mars"=🪐🔴, "Red Light"=🔴🚦.
		yellow - 🟡->[🎨🧀] - used by "🟡$" (gold coins).
		green - 🟢->[🎨🌳] - used by "🟢🚦" (green light).
		blue - 🔵->[🎨🌊] - used by none. // 🫐 = alt
		black - ⚫️->[🎨♟] - used by none. // 🕶️ not found in bw-notoemoji // alts = 🐦‍⬛(black bird) 🐈‍⬛(black cat) ♟🐈‍⬛🦨🎬♣🏴
		white - ⚪️->[🎨🦷] - used by none.
		purple - 🟣->[🎨🍆] - used by none.
		brown - 🟤->[🎨🦌] - used by none. // in bw-notoemoji 🥔 isn't clear enough
		orange (color) 🟠->[🎨🥕] - used by "🪐🟠✨" (Venus). // in bw-notoemoji 🍊 isn't clear enough
		//orange 🍊
	pre-existing:
		⟦🎨⟧ color
		🎨💕 pink

		// 20251019 - note if replacing '🩸' with '🩸(🆎)' it needs to be a strict replacement, since '🩸' is used in many places.
*/
export function convertEmojiTextToBlackWhiteCompatibleEmojiText(
  emojiText: string,
): string {
  const replacements: { [original_emoji: string]: string } = {
    "🔴": "🎨🍓",
    "🟡": "🎨🧀",
    "🟢": "🎨🌲",
    "🔵": "🎨🌊",
    "⚫️": "🎨🐈‍⬛",
    "⚪️": "🎨🦷",
    "🟣": "🎨🍆",
    "🟤": "🎨🦌",
    "🟠": "🎨🥕",
    "☀️": "☀",
    "0️⃣": "⓪",
    "1️⃣": "①",
    "2️⃣": "②",
    "3️⃣": "③",
    "4️⃣": "④",
    "5️⃣": "⑤",
    "6️⃣": "⑥",
    "7️⃣": "⑦",
    "8️⃣": "⑧",
    "9️⃣": "⑨",
    "🔟": "⑩",
    "🍎": "🍏",
    "🎨🩵": "🎨🧊",
    "🔵▓": "🎨🌊",
    // --- Below Has been left as Color Emoji originals with `shouldBlackWhiteEmojiUseColorEmojiFont`
    // "👩‍🍼":"🧑‍🍼♀",
    // "👨‍🍼":"🧑‍🍼♂",
    // "👨‍🍼↰":"🧑‍🍼↰♂",
    // "👩‍🍼↰":"🧑‍🍼↰♀",
    // "👬":"🧑‍🤝‍🧑♂",
    // "👭":"🧑‍🤝‍🧑♀",
  };
  // Get all the emojis as a regex alternation
  const emojiKeys = Object.keys(replacements)
    .sort((a, b) => b.length - a.length) // sorted by longest key first
    .map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const regex = new RegExp(emojiKeys, "g");

  let output = emojiText.replace(regex, (match) => {
    // Surround Multi-Grapheme Replacements with [], if it isn't a direct replacement.
    let replacement = replacements[match] || match;
    // Check if the match isn't a direct match & replacement is >1 visual char
    // (Visual char: count code points, not just string length)
    // If replacement is not the same and has more than 1 code point
    if (match !== emojiText && numGraphemeClusters(replacement) > 1) {
      // if (!replacement.startsWith('[') && !replacement.endsWith(']')) { // // Only surround if not already surrounded by []
      replacement = `[${replacement}]`;
      // }
    }
    return replacement;
  });

  // Remove "U+FE0F (VARIATION SELECTOR-16) (base character)" (which can cause NotoMoji to not render the Emoji)
  output = cleanEmojiForNoto(output);

  // Replace " " (spaces) - since Noto Emoji (issue with BW-Font only, Color-Font is fine), makes the spaces ridiculously large
  output = output.replaceAll(" ", "\u2009");

  return output;
}

// shouldBlackWhiteEmojiUseColorEmojiFont was introduced because some NotoEmoji(BW) renders/replacements are just better off as a grayscaled NotoColorEmoji.
export function shouldBlackWhiteEmojiUseColorEmojiFont(emojiText: string): boolean {
  const emojiList = ["👩‍🍼", "👨‍🍼", "👬", "👭", "👯"];
  return emojiList.some((emoji) => (emojiText ?? "").includes(emoji));
}

export function cleanEmojiForNoto(emojiString: string): string {
  if (["ȯ", "Ȯ"].includes(emojiString)) return emojiString;
  // NOTE: This should not be used if the intent is to display Apple Emojis as it can remove certain renderings like the KeyCap Emojis 5️⃣,➡️.
  // Remove "U+FE0F (VARIATION SELECTOR-16) (base character)" (which can cause "Noto EMoji" and "Noto Color Emoji" to not render the Emoji)
  return emojiString.replace(/\uFE0F/g, "");
}

function numGraphemeClusters(str: string): number { // i.e. visual length with emojis // :|| from "crossword.tsx"
  // If Intl.Segmenter is available
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
    const segments = Array.from(segmenter.segment(str));
    return segments.length;
  } else {
    // Fallback: counts code points, not graphemes (not perfect for emojis!). It's better than length but still sometimes wrong
    return Array.from(str).length;
  }
}

const TO_FLIP_NOTO_EMOJIS = new Set(["🤰", "🫄", "🫃", "🤾", "🦋", "🦎", "🐌", "🪱", "🪲"]);
const TO_FLIP_APPLE_OR_NOTO_COLOR_EMOJIS = new Set(["📣", "📢"]);
const TO_FLIP_GENERAL_EMOJIS = new Set([
  "🚗",
  "🚙",
  "🚕",
  "🚓",
  "🚑",
  "🚒",
  "🚌",
  "🚐",
  "🚚",
  "🚛",
  "🛻",
  "🚜",
  "🏍",
  "🏎",
  "🛵",
  "🛴",
  "🚲",
  "🛺",
  "🚤",
  "🚢",
  "🚂",
  "🚅",
  "🚁",
  "🚣",
  "🏇",
  "🐎",
  "🐢",
  "🐇",
  "🕊",
  "🦅",
  "🦆",
  "🦜",
  "🪿",
  "🐛",
  "🐝",
  "🐜",
  "🐳",
  "🐋",
  "🦈",
  "🦐",
  "⛹",
  "🦗",
  "🐟",
  "🐬",
  "🐠",
  "🐡",
  "🦄",
  "🐴",
  "🐕",
  "🐩",
  "🦮",
  "🐕‍🦺",
  "🐈",
  "🐈‍⬛",
  "🐖",
  "🐄",
  "🐑",
  "🐓",
  "🪽",
  "🐦‍🔥",
  "🐉",
  "🦖",
  "🦕",
  "🐘",
  "🚴",
  "🚶",
  "🏃",
  "🏊",
  "🚵",
  "🧎",
  "🧗",
  "⛷",
  "🤺",
  "🐦",
  "🐦‍⬛",
  "🐤",
  "🐔",
  "🦃",
  "🦢",
  "🦩",
  "🦤",
  "🐧",
  "🐂",
  "🐃",
  "🦬",
  "🐏",
  "🐐",
  "🐪",
  "🐫",
  "🦙",
  "🫏",
  "🦌",
  "🦒",
  "🦓",
  "🦏",
  "🦛",
  "🦣",
  "🐅",
  "🐆",
  "🐗",
  "🦍",
  "🐒",
  "🦘",
  "🦡",
  "🦨",
  "🦫",
  "🦦",
  "🦭",
  "🐿",
  "🦔",
  "🐁",
  "🐀",
  "🐊",
  "🐍",
  "🦟",
  "🤔",
  "🧐",
  "👀",
]);

export function shouldFlipEmoji(grapheme: string): "IF_NOTO" | "IF_APPLE_OR_NOTO_COLOR" | "YES" | "NO" {
  // Match the bare form without changing the rendered grapheme. Other ZWJ suffixes,
  // including explicit facing directions, keep their own identities.
  const base = grapheme.replace(/[\uFE0F\p{Emoji_Modifier}]/gu, "").replace(/\u200D[♀♂]$/u, "");
  if (TO_FLIP_GENERAL_EMOJIS.has(base)) return "YES";
  if (TO_FLIP_NOTO_EMOJIS.has(base)) return "IF_NOTO";
  if (TO_FLIP_APPLE_OR_NOTO_COLOR_EMOJIS.has(base)) return "IF_APPLE_OR_NOTO_COLOR";
  return "NO";
}
