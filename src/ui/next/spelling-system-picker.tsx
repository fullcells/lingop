"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import {
  autoUpdate, flip, FloatingFocusManager, offset, shift, size, useClick, useDismiss,
  useFloating, useInteractions, useListNavigation, useRole, useTypeahead,
} from "@floating-ui/react";
import type { AnnotatedText } from "../../core/annotation/types.js";
import {
  englishAccents,
  type EnglishAccent,
  getLangName,
  SpellingSystem,
  SpellingSystemsByLang,
} from "../../core/language/index.js";
import { removeBracketedContent } from "../../core/misc.js";
import { useOAT } from "../../oat/react/index.js";
import { AnnotatedTextView } from "./annotated-text.js";
import { useUserLingoPrefsData } from "./user-lingo-prefs.js";

export type SpellingSystemPickerProps = {
  lang: string;
  /** The consumer's current GUI language, used for the language heading and preview gloss. */
  guiLang: string;
  onDone: () => void;
  slimUI?: boolean;
  showHeader?: boolean;
  limitToBeginnerOptions?: boolean;
  showPreviewAudio?: boolean;
};

export type SpellingSystemPickerAsSegmentProps = {
  lang: string;
};

/**
 * Current product policy for the full picker. Keeping this explicit makes the
 * temporary beginner lists easy to find when the policy is revisited.
 */
export function getSpellingSystemPickerOptions(
  lang: string,
  limitToBeginnerOptions = false,
): SpellingSystem[] {
  const allOptions = SpellingSystemsByLang[lang] ?? [];
  if (!limitToBeginnerOptions) return [...allOptions];

  if (lang === "ja") {
    return [SpellingSystem.JA_ROMAJI, SpellingSystem.JA_HIRAGANA];
  }
  if (lang === "yue") {
    return [SpellingSystem.YUE_YALE, SpellingSystem.YUE_JYUTPING];
  }
  if (lang === "en") {
    return [
      SpellingSystem.EN_CL_PHONEMES,
      SpellingSystem.EN_CL_DIACRITICS,
      SpellingSystem.EN_WIKI,
      SpellingSystem.EN_IPA,
    ];
  }
  return [...allOptions];
}

/** Current compact-picker policy: at most three representative options. */
export function getSpellingSystemSegmentOptions(
  lang: string,
): SpellingSystem[] {
  let options = SpellingSystemsByLang[lang] ?? [];
  if (lang === "yue") {
    options = [
      SpellingSystem.YUE_JYUTPING,
      SpellingSystem.YUE_YALE,
      SpellingSystem.YUE_IPA,
    ];
  }
  if (lang === "en") {
    options = [
      SpellingSystem.EN_CL_PHONEMES,
      SpellingSystem.EN_CL_DIACRITICS,
      SpellingSystem.EN_IPA,
    ];
  }
  // Do not inject a preferred system that falls outside this compact policy.
  // The old segmented control behaved more smoothly with a stable maximum of
  // three options; it simply has no active option in that uncommon case.
  return options.slice(0, 3);
}

// Tabler Icons: circle-check-filled SVG. Embedded from Tabler's MIT-licensed
// source so the picker does not force consumers to install an icon runtime for
// a single decorative glyph.
function SelectedIcon(): ReactNode {
  return (
    <svg
      className="spelling-system-picker-selected-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        d="M17 3.34a10 10 0 1 1-14.995 8.984L2 12l.005-.324A10 10 0 0 1 17 3.34Zm-1.293 5.953a1 1 0 0 0-1.32-.083l-.094.083L11 12.585l-1.293-1.292-.094-.083a1 1 0 0 0-1.403 1.403l.083.094 2 2 .094.083a1 1 0 0 0 1.226 0l.094-.083 4-4 .083-.094a1 1 0 0 0-.083-1.32Z"
      />
    </svg>
  );
}

// Alt compact view for picking a spelling system: SpellingSystemSegment.
export function SpellingSystemPickerAsSegment({
  lang,
}: SpellingSystemPickerAsSegmentProps): ReactNode {
  const {
    userPreferredSpellingSystems,
    spellingSystemsInfo,
    setUserPreferredSpellingSystem,
  } = useUserLingoPrefsData();
  const options = getSpellingSystemSegmentOptions(lang);

  if (options.length === 0) return null;

  return (
    <div
      className="spelling-system-picker-segment"
      role="radiogroup"
      aria-label="Spelling system"
    >
      {options.map((spellingSystem) => {
        const info = spellingSystemsInfo[spellingSystem] ?? {
          label: spellingSystem,
        };
        const isSelected =
          (userPreferredSpellingSystems[lang] ?? SpellingSystemsByLang[lang]?.[0]) === spellingSystem;
        return (
          <button
            key={spellingSystem}
            type="button"
            className="spelling-system-picker-segment-option"
            role="radio"
            aria-checked={isSelected}
            data-selected={isSelected || undefined}
            onClick={() =>
              setUserPreferredSpellingSystem({ lang, spellingSystem })
            }
          >
            {info.shortLabel ?? removeBracketedContent(info.label)}
          </button>
        );
      })}
    </div>
  );
}

const accentIds = Object.keys(englishAccents) as EnglishAccent[];

function AccentField({ label, value, excluded, onChange }: {
  label: string; value: EnglishAccent; excluded?: EnglishAccent; onChange: (accent: EnglishAccent) => void;
}) {
  const id = useId();
  const { OAT } = useOAT();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const buttons = useRef<(HTMLElement | null)[]>([]);
  const names = useRef(accentIds.map(key => englishAccents[key].label as string));
  const { refs, context, floatingStyles } = useFloating({
    open, onOpenChange: setOpen, placement: "bottom-start", whileElementsMounted: autoUpdate,
    middleware: [offset(4), flip(), shift({ padding: 6 }), size({
      padding: 6,
      apply({ availableHeight, availableWidth, elements, rects }) {
        elements.floating.style.setProperty("--english-accent-trigger-width", rects.reference.width + "px");
        elements.floating.style.maxHeight = Math.max(0, availableHeight) + "px";
        elements.floating.style.maxWidth = Math.max(0, availableWidth) + "px";
      },
    })],
  });
  const click = useClick(context);
  // The surrounding settings dialog handles Escape in document capture. Close
  // just the active accent list before that outer handler receives the key.
  useEffect(() => {
    const trigger = refs.domReference.current;
    const view = trigger?.ownerDocument.defaultView;
    if (!open || !view || !trigger) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      if (trigger instanceof HTMLElement) trigger.focus();
    }
    view.addEventListener("keydown", closeOnEscape, true);
    return () => view.removeEventListener("keydown", closeOnEscape, true);
  }, [open, refs]);
  const dismiss = useDismiss(context, { escapeKey: false, outsidePressEvent: "pointerdown" });
  const role = useRole(context, { role: "listbox" });
  const navigate = useListNavigation(context, {
    listRef: buttons, activeIndex, onNavigate: setActiveIndex, selectedIndex: accentIds.indexOf(value),
    disabledIndices: excluded ? [accentIds.indexOf(excluded)] : [], loop: true,
  });
  const search = useTypeahead(context, {
    enabled: open, listRef: names, activeIndex, onMatch(index) {
      if (accentIds[index] !== excluded) setActiveIndex(index);
    },
  });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([click, dismiss, role, navigate, search]);
  const option = (key: EnglishAccent) => {
    const i = accentIds.indexOf(key);
    return <button key={key} type="button" role="option" aria-selected={key === value} disabled={key === excluded}
      tabIndex={i === activeIndex ? 0 : -1} ref={node => { buttons.current[i] = node; }}
      {...getItemProps({ onClick: () => { onChange(key); setOpen(false); } })}>
      <span className="english-accent-option-copy">
        <span>{englishAccents[key].label}</span>
        <small>{englishAccents[key].detail}</small>
      </span>
      {key === value && <SelectedIcon />}
    </button>;
  };
  return <div className="english-accent-field">
    <span className="english-accent-caption">
      <span id={id}>{label}</span>
      {value !== "us" && <small id={id + "-status"}>{OAT("Beta")}</small>}
    </span>
    <button type="button" className="english-accent-trigger" ref={refs.setReference}
      {...getReferenceProps({
        "aria-labelledby": id + " " + id + "-value",
        "aria-describedby": value !== "us" ? id + "-status" : undefined,
      })}>
      <span id={id + "-value"}>{englishAccents[value].label}</span><span className="english-accent-chevron" aria-hidden="true" />
    </button>
    {open && <FloatingFocusManager context={context} modal={false} initialFocus={-1}>
      <div className="english-accent-options" ref={refs.setFloating} style={floatingStyles}
        {...getFloatingProps({ "aria-labelledby": id })}>
        <div role="group" aria-labelledby={id + "-recommended"}>
          <strong id={id + "-recommended"}>{OAT("Recommended")}</strong>
          {option("us")}
        </div>
        <div role="group" aria-labelledby={id + "-beta"}>
          <strong id={id + "-beta"}>{OAT("Rules-based • Beta")}</strong>
          {accentIds.slice(1).map(option)}
        </div>
      </div>
    </FloatingFocusManager>}
  </div>;
}

function EnglishSpellingControls({ system }: { system: SpellingSystem }) {
  const { englishPreferences: prefs, updateEnglishPreferences: update } = useUserLingoPrefsData();
  const id = useId();
  const { OAT } = useOAT();
  if (system === SpellingSystem.EN_CL_DIACRITICS) return (
    <AccentField label={OAT("Accent")} value={prefs.diacritics} onChange={diacritics => update({ diacritics })} />
  );
  return <div className="english-spelling-controls">
    <fieldset className="english-spelling-mode">
      <legend>{OAT("Mode")}</legend>
      <label><input type="radio" name={id} checked={prefs.mode === "one"} onChange={() => update({ mode: "one" })} /> {OAT("One Accent")}</label>
      <label><input type="radio" name={id} checked={prefs.mode === "diff"} onChange={() => update({ mode: "diff" })} /> {OAT("Accent Diff")}</label>
    </fieldset>
    {prefs.mode === "one"
      ? <AccentField label={OAT("Accent")} value={prefs.accent} onChange={accent => update({ accent })} />
      : <>
        <AccentField
          label={OAT("Source accent")}
          value={prefs.source}
          onChange={source => update(source === prefs.target ? { source, target: prefs.source } : { source })}
        />
        <AccentField label={OAT("Target accent")} value={prefs.target} excluded={prefs.source} onChange={target => update({ target })} />
      </>}
  </div>;
}

/**
 * Shared spelling-system preference picker.
 *
 * Dialog ownership deliberately remains with the consumer. Render this inside
 * any sheet/dialog/page and use onDone to close that consumer-owned surface.
 * OATDataProvider supplies localized labels and the static preview annotation;
 * UserLingoPrefsDataProvider supplies and persists the selected preference.
 */
export function SpellingSystemPicker({
  lang,
  guiLang,
  onDone,
  slimUI = false,
  showHeader = true,
  limitToBeginnerOptions = false,
  showPreviewAudio = true,
}: SpellingSystemPickerProps): ReactNode {
  const { OAT, getStaticFocusLangAText } = useOAT();
  const {
    userPreferredSpellingSystems,
    spellingSystemsInfo,
    setUserPreferredSpellingSystem,
    prefShowSpelling,
    englishPreferences,
    setPrefShowSpelling,
  } = useUserLingoPrefsData();
  const spellingSystems = useMemo(
    () => getSpellingSystemPickerOptions(lang, limitToBeginnerOptions),
    [lang, limitToBeginnerOptions],
  );
  const exampleAText: AnnotatedText | null = useMemo(
    () => getStaticFocusLangAText("Where is the toilet?"),
    [getStaticFocusLangAText],
  ); // "There is a small cat at my door. It wants to drink some water."
  const currentSpellingSystem =
    userPreferredSpellingSystems[lang] ?? SpellingSystemsByLang[lang]?.[0];
  const enabledVisibility = (system: SpellingSystem | undefined) =>
    system === SpellingSystem.EN_CL_PHONEMES && englishPreferences.mode === "one" ? "ON_HINT" : "ALWAYS";
  const languageName = getLangName(lang, guiLang) ?? lang.toUpperCase();

  return (
    <div className="spelling-system-picker">
      <div className="spelling-system-picker-content">
        {!slimUI && showHeader && (
          <header className="spelling-system-picker-header">
            <h1>{OAT("Spelling")}</h1>
            <h2>{languageName}</h2>
          </header>
        )}

        <div className="spelling-system-picker-body">
          <div
            className="spelling-system-picker-options"
            role="radiogroup"
            aria-label={OAT("Spelling")}
          >
            <button
              type="button"
              className="spelling-system-picker-option"
              role="radio"
              aria-checked={prefShowSpelling === "NEVER"}
              data-selected={
                prefShowSpelling === "NEVER" ? true : undefined
              }
              onClick={() =>
                setPrefShowSpelling(
                  prefShowSpelling === "NEVER" ? enabledVisibility(currentSpellingSystem) : "NEVER",
                )
              }
            >
              <span className="spelling-system-picker-option-copy">
                <span>{OAT("None")}</span>
              </span>
              <span className="spelling-system-picker-option-status">
                <SelectedIcon />
              </span>
            </button>

            {spellingSystems.map((spellingSystem) => {
              const info = spellingSystemsInfo[spellingSystem] ?? {
                label: spellingSystem,
              };
              const isSelected =
                currentSpellingSystem === spellingSystem &&
                prefShowSpelling !== "NEVER";
              return (
                <button
                  key={spellingSystem}
                  type="button"
                  className="spelling-system-picker-option"
                  role="radio"
                  aria-checked={isSelected}
                  data-selected={isSelected || undefined}
                  onClick={() => {
                    setUserPreferredSpellingSystem({ lang, spellingSystem });
                    if (prefShowSpelling === "NEVER") {
                      setPrefShowSpelling(enabledVisibility(spellingSystem));
                    }
                  }}
                >
                  <span className="spelling-system-picker-option-copy">
                    <span className="spelling-system-picker-option-label">
                      {info.label.split("\n").map((line, index) => (
                        <span key={index}>{line.trim()}</span>
                      ))}
                    </span>
                    {info.tagline && (
                      <span className="spelling-system-picker-option-tagline">
                        {info.tagline}
                      </span>
                    )}
                  </span>
                  <span className="spelling-system-picker-option-status">
                    <SelectedIcon />
                  </span>
                </button>
              );
            })}
          </div>

          {lang === "en" && prefShowSpelling !== "NEVER" &&
            (currentSpellingSystem === SpellingSystem.EN_CL_PHONEMES || currentSpellingSystem === SpellingSystem.EN_CL_DIACRITICS) &&
            <EnglishSpellingControls system={currentSpellingSystem} />}
          <section className="spelling-system-picker-preview">
            <div className="spelling-system-picker-preview-label">{OAT("Preview")}</div>
            <div className="spelling-system-picker-preview-content">
              {exampleAText && (
                <AnnotatedTextView
                  annotatedText={exampleAText}
                  showActionPlayAudio={showPreviewAudio}
                  showSpelling={prefShowSpelling === "NEVER" ? "NEVER" : "ALWAYS"}
                  glossTextTipLang={guiLang}
                />
              )}
            </div>
          </section>
        </div>
      </div>

      {!slimUI && (
        <footer className="spelling-system-picker-footer">
          <button
            type="button"
            className="spelling-system-picker-done"
            onClick={onDone}
          >
            {OAT("Done")}
          </button>
        </footer>
      )}
    </div>
  );
}

export default SpellingSystemPicker;
