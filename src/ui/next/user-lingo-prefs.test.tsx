import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { UserLingoPrefsDataProvider, useUserLingoPrefsData } from "./user-lingo-prefs.js";

vi.mock("../../oat/react/index.js", () => ({ useOAT: () => ({ OAT: (s: string) => s }) }));

it("keeps Thai and Greek opt-ins independent of each other and the legacy script preference", async () => {
  const store = new Map([["UI_PREF_SHOW_MAIN_TEXT_READING_GUIDE", "true"]]);
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  } });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let pref: ReturnType<typeof useUserLingoPrefsData>;
  function Probe() {
    pref = useUserLingoPrefsData();
    return null;
  }
  const view = (lang: string) =>
    <UserLingoPrefsDataProvider focusLang={lang}><Probe /></UserLingoPrefsDataProvider>;
  let tree: ReactTestRenderer;
  try {
    await act(async () => { tree = create(view("el")); });
    expect(pref!.showMainTextReadingGuide).toBe(false);
    await act(async () => pref.setShowMainTextReadingGuide(true));
    await act(async () => tree.update(view("th")));
    expect(pref!.showMainTextReadingGuide).toBe(false);
    await act(async () => pref.setShowMainTextReadingGuide(true));
    expect(store.get("UI_PREF_SHOW_MAIN_TEXT_READING_GUIDE.th")).toBe("true");
    await act(async () => tree.update(view("el")));
    expect(pref!.showMainTextReadingGuide).toBe(true);
    await act(async () => pref.setShowMainTextReadingGuide(false));
    await act(async () => tree.update(view("th")));
    expect(pref!.showMainTextReadingGuide).toBe(true);
    await act(async () => pref.setShowMainTextReadingGuide(false));
    await act(async () => tree.update(view("ko")));
    expect(pref!.showMainTextReadingGuide).toBe(true);
    await act(async () => tree.update(view("th")));
    expect(pref!.showMainTextReadingGuide).toBe(false);
  } finally {
    await act(async () => tree?.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps preferences usable when even accessing localStorage throws", async () => {
  vi.stubGlobal("window", { get localStorage() { throw new DOMException("Disabled", "SecurityError"); } });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let pref: ReturnType<typeof useUserLingoPrefsData>;
  function Probe() {
    pref = useUserLingoPrefsData();
    return null;
  }
  let tree: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(<UserLingoPrefsDataProvider focusLang="th"><Probe /></UserLingoPrefsDataProvider>);
    });
    expect(pref!.showMainTextReadingGuide).toBe(false);
    await act(async () => pref.setShowMainTextReadingGuide(true));
    expect(pref!.showMainTextReadingGuide).toBe(true);
  } finally {
    await act(async () => tree?.unmount());
    vi.unstubAllGlobals();
  }
});
