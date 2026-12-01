import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  LanguagePicker_GuiAndFocus,
  type LanguagePickerGuiAndFocusProps,
} from "./language-picker-gui-and-focus.js";

vi.mock("../../oat/react/index.js", () => ({
  useOAT: () => ({ OAT: (text: string) => text }),
}));

let view: ReactTestRenderer | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
});

async function mountPicker(overrides: Partial<LanguagePickerGuiAndFocusProps>) {
  const onFocusLangChange = vi.fn();
  await act(async () => {
    view = create(
      <LanguagePicker_GuiAndFocus
        guiLang="en"
        focusLang={null}
        guiLangOptions={["en"]}
        focusLangOptions={["ja"]}
        onGuiLangChange={vi.fn()}
        onFocusLangChange={onFocusLangChange}
        shouldHaveConfirmationStep={false}
        {...overrides}
      />,
    );
  });
  const option = view!.root.findByProps({ className: "lingop-language-picker__option" });
  return { option, onFocusLangChange };
}

it("lets a focus-language link navigate without a selection callback", async () => {
  const { option } = await mountPicker({
    renderAsLinks: true,
    getFocusLangHref: ({ guiLang, focusLang }) => `/${guiLang}/${focusLang}/lists`,
  });

  expect(option.type).toBe("a");
  expect(option.props.href).toBe("/en/ja/lists");
  expect(option.props.onClick).toBeUndefined();
});

it.each([false, true])("calls the selection callback for a button (renderAsLinks: %s)", async renderAsLinks => {
  const { option, onFocusLangChange } = await mountPicker({ renderAsLinks });

  expect(option.type).toBe("button");
  await act(async () => option.props.onClick());
  expect(onFocusLangChange).toHaveBeenCalledExactlyOnceWith("ja");
});

it("uses the selected-language action when the current language bypasses its link", async () => {
  const onSameFocusLangLinkTap = vi.fn();
  const { option, onFocusLangChange } = await mountPicker({
    focusLang: "ja",
    renderAsLinks: true,
    getFocusLangHref: () => "/en/ja",
    onSameFocusLangLinkTap,
  });

  expect(option.type).toBe("button");
  await act(async () => option.props.onClick());
  expect(onSameFocusLangLinkTap).toHaveBeenCalledOnce();
  expect(onFocusLangChange).toHaveBeenCalledExactlyOnceWith("ja");
});
