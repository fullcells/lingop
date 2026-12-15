import { afterEach, describe, expect, it, vi } from "vitest";

import {
  captureAnnotatedTextImage,
  downloadAnnotatedTextImage,
} from "./annotated-text-image.js";

const { html2canvas } = vi.hoisted(() => ({
  html2canvas: vi.fn(),
}));

vi.mock("html2canvas", () => ({ default: html2canvas }));

afterEach(() => {
  html2canvas.mockReset();
  vi.unstubAllGlobals();
});

describe("annotated text image export", () => {
  it("captures a padded clone and always removes it", async () => {
    const clone = {
      style: {},
      scrollLeft: 4,
      scrollTop: 5,
      remove: vi.fn(),
    } as unknown as HTMLElement;
    const element = {
      cloneNode: vi.fn(() => clone),
      getBoundingClientRect: vi.fn(() => ({ width: 100, height: 40 })),
    } as unknown as HTMLElement;
    const appendChild = vi.fn();
    vi.stubGlobal("document", { body: { appendChild } });
    html2canvas.mockResolvedValue({
      width: 248,
      height: 144,
      toDataURL: vi.fn(() => "data:image/png;base64,test"),
    });

    await expect(captureAnnotatedTextImage(element, 2)).resolves.toMatchObject({
      dataUrl: "data:image/png;base64,test",
      width: 124,
      height: 72,
    });
    expect(appendChild).toHaveBeenCalledWith(clone);
    expect(clone.style).toMatchObject({
      background: "white",
      width: "100px",
      padding: "8px 12px 24px",
    });
    expect(html2canvas).toHaveBeenCalledWith(
      clone,
      expect.objectContaining({ scale: 2, onclone: expect.any(Function) }),
    );
    const onclone = html2canvas.mock.calls[0]?.[1]?.onclone as
      | ((clonedDocument: Document) => void)
      | undefined;
    const style = { textContent: "" };
    const appendStyle = vi.fn();
    onclone?.({
      createElement: vi.fn(() => style),
      head: { appendChild: appendStyle },
    } as unknown as Document);
    expect(style.textContent).toContain("line-height: 1.25");
    expect(appendStyle).toHaveBeenCalledWith(style);
    expect(clone.remove).toHaveBeenCalledOnce();
  });

  it("keeps compact hints on the text baseline at the requested PNG scale", async () => {
    const context = { scale: vi.fn(), fillText: vi.fn() };
    const canvas = { style: { cssText: "" }, getContext: () => context };
    const anchor = { style: { cssText: "" }, appendChild: vi.fn() };
    const hint = {
      innerText: "eye", getBoundingClientRect: () => ({ width: 15.5 }), replaceChildren: vi.fn(),
    };
    const clone = {
      dataset: { phonemeGuides: "above" }, style: {}, remove: vi.fn(),
      querySelectorAll: () => [hint, { innerText: " " }],
    };
    const element = {
      cloneNode: () => clone, getBoundingClientRect: () => ({ width: 80 }),
    } as unknown as HTMLElement;
    vi.stubGlobal("document", {
      body: { appendChild: vi.fn() },
      createElement: (tag: string) => tag === "canvas" ? canvas : anchor,
    });
    vi.stubGlobal("getComputedStyle", () => ({
      fontStyle: "normal", fontWeight: "400", fontSize: "12px", fontFamily: "Noto Sans", color: "blue",
    }));
    html2canvas.mockResolvedValue({ width: 416, height: 240, toDataURL: () => "data:" });
    await captureAnnotatedTextImage(element, 4);
    expect(canvas).toMatchObject({ width: 62, height: 96 });
    expect(context.fillText).toHaveBeenCalledWith("eye", 7.75, 18, 15.5);
    expect(anchor.style.cssText).toContain("vertical-align:baseline");
    expect(canvas.style.cssText).toContain("top:-1.5em");
    expect(anchor.appendChild).toHaveBeenCalledWith(canvas);
    expect(hint.replaceChildren).toHaveBeenCalledWith(anchor);
  });

  it("keeps scoped pronunciation colours against the original surface", async () => {
    const foreground = { style: { setProperty: vi.fn() } };
    const clone = { style: {}, remove: vi.fn(), querySelectorAll: () => [foreground] };
    const style = {
      color: "rgb(235, 240, 255)", backgroundColor: "rgb(20, 24, 40)",
      getPropertyValue: (name: string) => name === "color" ? "rgb(235, 240, 255)" : "system-ui",
    };
    const element = {
      ownerDocument: { defaultView: { getComputedStyle: () => style } },
      querySelectorAll: () => [foreground], cloneNode: () => clone,
      getBoundingClientRect: () => ({ width: 140 }),
    } as unknown as HTMLElement;
    vi.stubGlobal("document", { body: { appendChild: vi.fn() } });
    html2canvas.mockResolvedValue({ width: 164, height: 72, toDataURL: () => "data:" });
    await captureAnnotatedTextImage(element);
    expect(foreground.style.setProperty).toHaveBeenCalledWith("color", style.color, "important");
    expect(foreground.style.setProperty).toHaveBeenCalledWith("font-family", "system-ui", "important");
    expect(clone.style).toMatchObject({ background: style.backgroundColor });
  });

  it("downloads using OmniAccess's one-based filename", () => {
    const link = { click: vi.fn(), remove: vi.fn() };
    const appendChild = vi.fn();
    vi.stubGlobal("document", {
      body: { appendChild },
      createElement: vi.fn(() => link),
    });

    downloadAnnotatedTextImage("data:image/png;base64,test", 1, 4);

    expect(link).toMatchObject({
      href: "data:image/png;base64,test",
      download: "annotated-2@4x.png",
    });
    expect(appendChild).toHaveBeenCalledWith(link);
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
  });
});
