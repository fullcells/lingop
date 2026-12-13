import { afterEach, describe, expect, it, vi } from "vitest";
import { createViewReadiness } from "./annotated-text-ready.js";

function fixture() {
  vi.useFakeTimers();
  let notify = () => {};
  const disconnect = vi.fn();
  const measure = vi.fn();
  const load = vi.fn(async () => []);
  const decode = vi.fn(async () => {});
  let pending = true;
  const view = {
    MutationObserver: class {
      constructor(callback: () => void) { notify = callback; }
      observe() {}
      disconnect = disconnect;
    },
    setTimeout, clearTimeout, cancelAnimationFrame: clearTimeout,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
    getComputedStyle: () => ({ fontStyle: "normal", fontWeight: "400", fontSize: "16px", fontFamily: "Test" }),
  };
  const element = {
    ownerDocument: { defaultView: view, fonts: { load } },
    hasAttribute: () => pending,
    querySelector: () => null,
    querySelectorAll: (selector: string) => selector === "img" ? [{ decode }] : [{ textContent: "向かい" }],
    getBoundingClientRect: measure,
  } as unknown as HTMLElement;
  const revision = createViewReadiness();
  const cleanup = revision.mount();
  return { measure, disconnect, load, decode, cleanup, revision,
    wait: () => revision.wait(element), commit: () => { pending = false; notify(); } };
}

afterEach(() => vi.useRealTimers());

describe("annotation readiness", () => {
  it("shares the pending operation and waits for committed rows, fonts and decoded images", async () => {
    const f = fixture();
    const promise = f.wait();
    expect(f.wait()).toBe(promise);
    await vi.advanceTimersByTimeAsync(50);
    expect(f.measure).not.toHaveBeenCalled();
    let release!: () => void;
    f.decode.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    f.commit();
    await vi.advanceTimersByTimeAsync(50);
    expect(f.measure).not.toHaveBeenCalled();
    release();
    await vi.advanceTimersByTimeAsync(16);
    await promise;
    expect(f.load).toHaveBeenCalledWith("normal 400 16px Test", "向かい");
    expect(f.measure).toHaveBeenCalledOnce();
    expect(f.disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    f.cleanup();
  });

  it("aborts superseded work and tolerates Strict Mode mount replay", async () => {
    const f = fixture();
    const first = f.wait();
    f.cleanup();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    await expect(f.wait()).rejects.toMatchObject({ name: "AbortError" });
    const cleanup = f.revision.mount();
    const next = f.wait();
    f.commit();
    await vi.advanceTimersByTimeAsync(16);
    await next;
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports a failed image, allows a retry and settles to fallback fonts", async () => {
    const f = fixture();
    f.decode.mockRejectedValueOnce(new Error("image failed"));
    const first = f.wait();
    f.commit();
    await expect(first).rejects.toThrow("image failed");
    f.load.mockRejectedValueOnce(new Error("font failed"));
    const retry = f.wait();
    await vi.advanceTimersByTimeAsync(16);
    await retry;
    f.cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cleans up an unresolved wait after the deadline", async () => {
    const f = fixture();
    const timedOut = expect(f.wait()).rejects.toThrow("Timed out waiting for annotation layout");
    await vi.advanceTimersByTimeAsync(15000);
    await timedOut;
    expect(f.disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    f.cleanup();
  });
});
