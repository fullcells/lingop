import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LingopClientDataProvider } from "./lingop-client-data-provider.js";
import { SettingsProvider, useOpenSettings } from "./settings-provider.js";
import { SettingsNavigationRow, type SettingsPage } from "./settings-voices-n-annotations.js";
import * as speech from "./speech-synth-tts.js";
import { UserLingoPrefsDataProvider } from "./user-lingo-prefs.js";

vi.mock("../../oat/react/index.js", () => ({
  useOAT: () => ({
    OAT: (label: string) => label, OAT2: (label: string) => label,
    getStaticFocusLangAText: () => null,
  }),
}));
vi.mock("./l10n-word-detail-popover.js", () => ({
  useL10nWordDetailPopover: () => ({ closeL10nWordDetail: () => {}, PopoverComponent: null }),
}));

function Launchers() {
  const open = useOpenSettings();
  const openFeature = useOpenSettings("feature");
  return <>
    <button id="general" onClick={open} />
    <button id="direct" onClick={openFeature} />
  </>;
}

const feature: SettingsPage = {
  title: "Practice", section: "Exercises", overview: <span id="summary" />,
  render: back => <button id="done" onClick={back} />,
};
const legacy: SettingsPage = { title: "Other", render: () => <span id="other" /> };
function App({ enabled = true }) {
  return (
    <LingopClientDataProvider>
      <UserLingoPrefsDataProvider focusLang="ja">
        <SettingsProvider guiLang="en" focusLang="ja"
          customPages={enabled ? { feature, legacy } : { legacy }}
          overviewContent={link => <button {...link("legacy")} data-legacy />}
          renderDialog={({ open, onOpenChange, children }) => (
            <div role="dialog" hidden={!open}>
              <button id="close" onClick={() => onOpenChange(false)} />
              {children}
            </div>
          )}>
          <Launchers />
        </SettingsProvider>
      </UserLingoPrefsDataProvider>
    </LingopClientDataProvider>
  );
}

let tree: ReactTestRenderer;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("document", { scrollingElement: null });
  vi.spyOn(speech, "getActiveVoiceForLang").mockResolvedValue(null);
  await act(async () => { tree = create(<App />); });
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const click = async (id: string) => act(async () => tree.root.findByProps({ id }).props.onClick());
const screen = () => tree.root.findByProps({ className: "lingop-settings-page" }).props["data-screen"];

it("mounts one navigator on demand and supports both generated and manual overview links", async () => {
  expect(speech.getActiveVoiceForLang).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ className: "lingop-settings-page" })).toHaveLength(0);
  await click("general");
  expect(screen()).toBe("MAIN");
  expect(tree.root.findAllByProps({ id: "summary" })).toHaveLength(1);
  const rows = tree.root.findAllByType(SettingsNavigationRow);
  expect(rows.filter(row => row.props.label === "Other")).toHaveLength(0);
  const practice = rows.filter(row => row.props.label === "Practice");
  expect(practice).toHaveLength(1);
  await act(async () => practice[0].props.onClick());
  expect(screen()).toBe("CUSTOM");
  await click("done");
  expect(screen()).toBe("MAIN");
  await act(async () => tree.root.findByProps({ "data-legacy": true }).props.onClick());
  expect(tree.root.findAllByProps({ id: "other" })).toHaveLength(1);
  await click("close");
  await click("general");
  expect(screen()).toBe("MAIN");
});

it("opens a feature directly, handles removal and falls back safely for an unknown page", async () => {
  await click("direct");
  expect(screen()).toBe("CUSTOM");
  await click("done");
  expect(screen()).toBe("MAIN");
  await click("close");
  await click("direct");
  await act(async () => tree.update(<App enabled={false} />));
  expect(screen()).toBe("MAIN");
  await click("close");
  await click("direct");
  expect(screen()).toBe("MAIN");
});
