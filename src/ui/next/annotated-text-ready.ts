/** A revision owns its waiters. React can discard a render without mounting it. */
export function createViewReadiness() {
  let active: AbortController | undefined;
  let pending: Promise<void> | undefined;

  function assertCurrent() {
    if (!active) throw new DOMException("Annotation changed or unmounted", "AbortError");
  }

  return {
    mount() {
      const controller = new AbortController();
      active = controller;
      return () => {
        active = undefined;
        pending = undefined;
        controller.abort();
      };
    },
    assertCurrent,
    wait(element: HTMLElement | null): Promise<void> {
      if (!active || !element) return Promise.reject(new DOMException("Annotation is not mounted", "AbortError"));
      if (!pending) {
        const task = waitForLayout(element, active.signal).finally(() => {
          if (pending === task) pending = undefined;
        });
        pending = task;
      }
      return pending;
    },
  };
}

// The pending flags belong to the actual rendered rows. Background work for
// hidden hints, speech and siblings on the same page never blocks a capture.
function waitForLayout(element: HTMLElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const view = element.ownerDocument.defaultView!;
    let frame = 0;
    let settled = false;
    let generation = 0;
    const observer = new view.MutationObserver(check);
    const timeout = view.setTimeout(() => finish(new Error("Timed out waiting for annotation layout")), 15000);

    function finish(error?: unknown) {
      if (settled) return;
      settled = true;
      observer.disconnect();
      view.cancelAnimationFrame(frame);
      view.clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    }
    function abort() {
      finish(new DOMException("Annotation changed or unmounted", "AbortError"));
    }
    function check() {
      const id = ++generation;
      view.cancelAnimationFrame(frame);
      if (element.hasAttribute("data-annotation-pending") ||
          element.querySelector("[data-annotation-pending]")) return;
      void waitForAssets(element, view).then(() => {
        if (settled || id !== generation) return;
        frame = view.requestAnimationFrame(() => {
          element.getBoundingClientRect();
          finish();
        });
      }, error => {
        if (id === generation) finish(error);
      });
    }
    signal.addEventListener("abort", abort, { once: true });
    observer.observe(element, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["data-annotation-pending", "src"],
    });
    check();
  });
}

async function waitForAssets(element: HTMLElement, view: Window) {
  const images = Array.from(element.querySelectorAll("img"), image => image.decode());
  const fonts = element.ownerDocument.fonts;
  const samples = new Map<string, string>();
  if (fonts) {
    for (const node of element.querySelectorAll(".main-text, .phonic-spelling, .gloss-text, .gloss-emoji")) {
      const style = view.getComputedStyle(node);
      const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      samples.set(font, (samples.get(font) ?? "") + node.textContent);
    }
  }
  // Failed web fonts settle to the browser fallback. A failed image must be
  // reported to the caller instead of delivering a silently incomplete PNG.
  await Promise.all([
    ...images,
    ...Array.from(samples, ([font, text]) => fonts.load(font, text).catch(() => undefined)),
  ]);
}
