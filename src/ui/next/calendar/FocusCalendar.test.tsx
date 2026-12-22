import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { OATDataProvider } from "../../../oat/react/index.js";
import { calendarDefaults } from "../../../calendar/format.js";
import { UserLingoPrefsDataProvider } from "../user-lingo-prefs.js";
import { FocusCalendar, useFocusCalendar } from "./index.js";
import { useCalendar } from "./useCalendar.js";

function CalendarWithPage() {
  const { calendar, settingsPage } = useFocusCalendar({ guiLang: "yue" });
  return <>{calendar}<h2>{settingsPage.title}</h2>{settingsPage.render(() => {})}</>;
}

it("provides a hydration-safe clock and a localizable page without requiring a settings dialog", () => {
  const html = renderToStaticMarkup(
    <OATDataProvider guiLang="yue" focusLang={null} initialOATranslationsByLang={null}
      loaders={{ loadStaticAnnotations: async () => null, loadTranslations: async () => null }}>
      <UserLingoPrefsDataProvider focusLang="yue">
        <FocusCalendar guiLang="yue" focusLang="ja" />
        <CalendarWithPage />
      </UserLingoPrefsDataProvider>
    </OATDataProvider>,
  );
  expect(html.match(/class="lingop-calendar-nav" aria-hidden="true"/g)).toHaveLength(2);
  expect(html).toContain("時鐘設定");
  expect(html).toContain("照讀法寫出日期同時間");
  expect(html).not.toContain('role="dialog"');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("updates at the minute boundary, pauses while hidden and resumes without duplicate timers", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 500));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const events = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", events);
  function Clock() {
    const clock = useCalendar("ja", calendarDefaults);
    return clock?.display.shortTime ?? null;
  }
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Clock />); });
  try {
    expect(view.toJSON()).toBe("23:59");
    await act(async () => vi.advanceTimersByTime(500));
    expect(view.toJSON()).toBe("0:00");
    events.hidden = true;
    events.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120000);
    events.hidden = false;
    await act(async () => {
      events.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(view.toJSON()).toBe("0:02");
    expect(vi.getTimerCount()).toBe(1);
  } finally {
    await act(async () => view.unmount());
  }
  expect(vi.getTimerCount()).toBe(0);
});
