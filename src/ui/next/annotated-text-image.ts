export type AnnotatedTextImageData = {
  dataUrl: string;
  width: number;
  height: number;
};

const horizontalPadding = 12;
const topPadding = 8;
const bottomPadding = 24;

// The export lives under body, outside scoped theme classes and CSS variables.
// Resolve foregrounds against the live tree before detaching them from that theme.
function copyTheme(element: HTMLElement, clone: HTMLElement) {
  const view = element.ownerDocument?.defaultView;
  if (!view) return;
  const selectors = ".main-text, .phonic-spelling, .gloss-text, .gloss-emoji";
  const copies = clone.querySelectorAll<HTMLElement>(selectors);
  element.querySelectorAll(selectors).forEach((node, i) => {
    const resolved = view.getComputedStyle(node);
    for (const property of ["color", "font-family", "font-size", "font-style", "font-weight", "letter-spacing"]) {
      copies[i]?.style.setProperty(property, resolved.getPropertyValue(property), "important");
    }
  });
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const background = view.getComputedStyle(node).backgroundColor;
    if (background !== "transparent" && background !== "rgba(0, 0, 0, 0)") {
      clone.style.background = background;
      break;
    }
  }
}

// html2canvas measures a different baseline under some app CSS resets and
// ignores the variable font's width axis. Paint the English rows at their
// measured widths, letting the browser place each canvas on the text baseline.
function preparePhonemeRows(clone: HTMLElement, scale: number) {
  if (!clone.dataset?.phonemeGuides) return;
  const rows = clone.querySelectorAll<HTMLElement>(".phonic-spelling:not([data-empty]), .main-text");
  const replacements = [];
  for (const row of rows) {
    const text = row.innerText;
    if (!text.trim()) continue;
    const width = row.getBoundingClientRect().width;
    if (!width) continue;
    const style = getComputedStyle(row);
    const size = parseFloat(style.fontSize);
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(2 * size * scale);
    const context = canvas.getContext("2d");
    if (!context) continue;
    context.scale(canvas.width / width, canvas.height / (2 * size));
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    context.fillStyle = style.color;
    context.textAlign = "center";
    context.fillText(text, width / 2, 1.5 * size, width);

    // The empty inline box sits exactly on the enclosing text baseline.
    // Keep the curve on its original parent so its width follows the letters.
    const anchor = document.createElement("span");
    anchor.style.cssText = `position:relative;display:inline-block;width:${width}px;height:0;vertical-align:baseline`;
    canvas.style.cssText = "position:absolute;left:0;top:-1.5em;width:100%;height:2em";
    anchor.appendChild(canvas);
    replacements.push({ row, anchor });
  }
  for (const { row, anchor } of replacements) row.replaceChildren(anchor);
}

export async function captureAnnotatedTextImage(
  element: HTMLElement,
  scale = 1,
): Promise<AnnotatedTextImageData> {
  const originalRect = element.getBoundingClientRect();
  const clone = element.cloneNode(true) as HTMLElement;

  // 20260822, updated 20260908: Retained from OmniAccess as an html2canvas crop
  // workaround, not as intended presentation spacing. The original 12px
  // horizontal/20px bottom safety margin was reduced during the port, after
  // which real exports showed clipped glosses and punctuation. Use a slightly
  // larger block margin because html2canvas's text bounds are less reliable
  // than the browser's painted bounds for several scripts and emoji fonts.
  clone.style.boxSizing = "content-box";
  clone.style.width = `${originalRect.width}px`;
  clone.style.maxWidth = "none";
  clone.style.padding = `${topPadding}px ${horizontalPadding}px ${bottomPadding}px`;
  clone.style.background = "white";
  copyTheme(element, clone);
  clone.style.position = "fixed";
  clone.style.top = "-10000px";
  clone.style.left = "-10000px";
  clone.style.zIndex = "-9999";
  clone.scrollTop = 0;
  clone.scrollLeft = 0;
  document.body.appendChild(clone);

  try {
    preparePhonemeRows(clone, scale);
    // html2canvas can paint a line-height:1 gloss below the line box used for
    // flex wrapping. Give only the cloned export a safer line box so glosses do
    // not overlap the following row; the live browser layout remains unchanged.
    const html2canvas = (await import("html2canvas")).default as unknown as (
      element: HTMLElement,
      options: { scale: number; onclone: (clonedDocument: Document) => void },
    ) => Promise<HTMLCanvasElement>;
    const canvas = await html2canvas(clone, {
      scale,
      onclone(clonedDocument) {
        const style = clonedDocument.createElement("style");
        style.textContent = `
          .annotated-text-view .gloss-text-wrapper {
            line-height: 1.25 !important;
          }
        `;
        clonedDocument.head.appendChild(style);
      },
    });

    return {
      dataUrl: canvas.toDataURL("image/png"),
      width: canvas.width / scale,
      height: canvas.height / scale,
    };
  } finally {
    clone.remove();
  }
}

export function downloadAnnotatedTextImage(
  dataUrl: string,
  index: number,
  scale: number,
): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `annotated-${index + 1}@${scale}x.png`;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
