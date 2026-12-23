import Phaser from "phaser";
import { matchingSpelling } from "../../core/language/spelling-display.js";
import type { AnnotatedSpelling } from "../../core/language/annotation-spelling.js";

import { layoutAnnotatedTokensWithLineBreaks, readingPadding } from "../annotated-text-utils.js";
import { prepareDisplayText, staticDisplayParts } from "../annotated-text-model.js";
import type { AnnotatedText } from "../../core/annotation/types.js";

export type PhaserAnnotatedTextStyle = {
  mainFontSize: number;
  spellingFontSize: number;
  mainColor: string;
  spellingColor: string;
  fontFamily: string;
  fontStyle: string;
  /** Exact space between the parts of a word. By default readings keep at least 2px apart. */
  partGap?: number;
  tokenGap: number;
  rubyGap: number;
  maxWidth?: number;
  lineSpacing: number;
  resolution: number;
};

type RubyPart = {
  main: string;
  spelling: string | null;
  tokenEnd: boolean;
};

function defaultResolution(): number {
  const ratio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.max(2, Math.min(ratio, 2));
}

export function defaultPhaserAnnotatedTextStyle(): PhaserAnnotatedTextStyle {
  return {
    mainFontSize: 20,
    spellingFontSize: 11,
    mainColor: "#f3ead7",
    spellingColor: "#d4b86f",
    fontFamily: "sans-serif",
    fontStyle: "bold",
    tokenGap: 2,
    rubyGap: 5,
    lineSpacing: 5,
    resolution: defaultResolution(),
  };
}

/**
 * Renderer-native annotated text built from Phaser Text objects. It supports
 * furigana, Jyutping, token-aware wrapping, high-DPI text, and normal Phaser
 * container transforms without requiring a DOM overlay.
 */
export class PhaserAnnotatedText extends Phaser.GameObjects.Container {
  private annotatedText: AnnotatedText;
  private styleConfig: PhaserAnnotatedTextStyle;
  private mainLineCenterOffset = 0;
  private preparedSpelling: AnnotatedSpelling | undefined;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    annotatedText: AnnotatedText,
    style: Partial<PhaserAnnotatedTextStyle> = {},
    preparedSpelling?: AnnotatedSpelling,
  ) {
    super(scene, x, y);
    this.annotatedText = annotatedText;
    this.preparedSpelling = preparedSpelling;
    this.styleConfig = { ...defaultPhaserAnnotatedTextStyle(), ...style };
    scene.add.existing(this);
    this.rebuild();

    if (typeof document !== "undefined") {
      void document.fonts?.ready.then(() => {
        if (this.active) this.rebuild();
      });
    }
  }

  setAnnotatedText(annotatedText: AnnotatedText, preparedSpelling?: AnnotatedSpelling): this {
    this.annotatedText = annotatedText;
    this.preparedSpelling = preparedSpelling;
    this.rebuild();
    return this;
  }

  setTextStyle(style: Partial<PhaserAnnotatedTextStyle>): this {
    this.styleConfig = { ...this.styleConfig, ...style };
    this.rebuild();
    return this;
  }

  /** Offset from the container center to the first main-text line's center. */
  getMainLineCenterOffset(): number {
    return this.mainLineCenterOffset;
  }

  private rebuild(): void {
    this.removeAll(true);
    const style = this.styleConfig;
    const { linearizedAText } = prepareDisplayText(this.annotatedText);
    const spelling = matchingSpelling(linearizedAText, this.preparedSpelling, this.preparedSpelling?.spellingSystem ?? null);
    const padding = readingPadding(spelling?.spellingSystem, style.partGap);
    const columnFor = (part: RubyPart) => {
      // Phaser initialises the frame source when constructing Text. Changing
      // only its style resolution later can double the painted canvas bounds.
      const main = this.scene.add.text(0, 0, part.main, {
        resolution: style.resolution,
        fontFamily: style.fontFamily,
        fontSize: `${style.mainFontSize}px`,
        fontStyle: style.fontStyle,
        color: style.mainColor,
        padding: { x: 0, y: 0 },
      }).setOrigin(0.5);
      const spelling = part.spelling
        ? this.scene.add.text(0, 0, part.spelling, {
          resolution: style.resolution,
          fontFamily: style.fontFamily,
          fontSize: `${style.spellingFontSize}px`,
          fontStyle: style.fontStyle,
          color: style.spellingColor,
          padding: { x: 0, y: 0 },
        }).setOrigin(0.5)
        : null;
      return { ...part, main, spelling, width: Math.max(main.width, spelling ? spelling.width + 2 * padding : 0) };
    };
    type Column = ReturnType<typeof columnFor>;
    const columnGap = (column: Column): number => column.tokenEnd ? style.tokenGap : style.partGap ?? 0;
    const widthOf = (items: Column[]): number => items.reduce(
      (sum, column, index) => sum + column.width + (index === items.length - 1 ? 0 : columnGap(column)),
      0,
    );
    const lines: Array<Column[]> = [];
    let line: Column[] = [];
    let lineWidth = 0;
    for (const item of layoutAnnotatedTokensWithLineBreaks(linearizedAText.tokens)) {
      if (item.kind === "lineBreak") {
        lines.push(line);
        line = [];
        lineWidth = 0;
        continue;
      }
      const tokenGroup = item.tokens.flatMap(({ token, index }) => {
        const parts = token.isWord === 1
          ? staticDisplayParts(token, index, linearizedAText.lang, spelling, true) : [];
        if (!parts.length) return [columnFor({ main: token.text, spelling: null, tokenEnd: true })];
        return parts.map((part, i) => columnFor({
          main: part.chars.replaceAll("‿", ""),
          spelling: part.display.trim() || null,
          tokenEnd: i === parts.length - 1,
        }));
      });
      const width = widthOf(tokenGroup);
      const nextWidth = line.length ? lineWidth + style.tokenGap + width : width;
      if (line.length && style.maxWidth !== undefined && nextWidth > style.maxWidth) {
        lines.push(line);
        line = [];
        lineWidth = 0;
      }
      line.push(...tokenGroup);
      lineWidth = lineWidth ? lineWidth + style.tokenGap + width : width;
    }
    if (line.length) lines.push(line);

    const lineWidths = lines.map(widthOf);
    const lineHeight = style.mainFontSize + style.spellingFontSize + style.rubyGap;
    const totalHeight = lines.length * lineHeight + Math.max(0, lines.length - 1) * style.lineSpacing;
    const mainY = (style.spellingFontSize + style.rubyGap) / 2;
    const spellingY = -style.mainFontSize / 2;
    this.mainLineCenterOffset = -totalHeight / 2 + lineHeight / 2 + mainY;

    lines.forEach((items, lineIndex) => {
      const centerY = -totalHeight / 2 + lineHeight / 2 + lineIndex * (lineHeight + style.lineSpacing);
      let cursor = -(lineWidths[lineIndex] ?? 0) / 2;
      items.forEach((column, index) => {
        const x = cursor + column.width / 2;
        column.main.setPosition(x, centerY + mainY);
        this.add(column.main);
        if (column.spelling) {
          column.spelling.setPosition(x, centerY + spellingY);
          this.add(column.spelling);
        }
        cursor += column.width + (index === items.length - 1 ? 0 : columnGap(column));
      });
    });
    this.setSize(Math.max(...lineWidths, 0), totalHeight);
  }
}
