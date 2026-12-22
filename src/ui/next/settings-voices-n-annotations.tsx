"use client";

import React, {
  startTransition,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from "react";

import {
  doesLangMainScriptHaveReadingGuide,
  getLang,
  getLangName,
  SpellingSystemsByLang,
} from "../../core/language/index.js";
import { removeBracketedContent, replaceCurliesWithPrettyLang } from "../../core/misc.js";
import { useOAT } from "../../oat/react/index.js";
import { ilike } from "../../utils/string.js";
import type { TripleDisplayState } from "../types.js";
import { AnnotatedTextView } from "./annotated-text.js";
import { useL10nWordDetailPopover } from "./l10n-word-detail-popover.js";
import { useLingopClientData } from "./lingop-client-data-provider.js";
import {
  getSettingsVoiceLangs,
  resolvePreferredSpellingSystem,
} from "./settings-voices-n-annotations-utils.js";
import { SpeechSynthLangVoicePicker } from "./speech-synth-lang-voice-picker.js";
import * as speechSynthTTS from "./speech-synth-tts.js";
import type { SpeechSynthTTSVoice } from "./speech-synth-tts.js";
import { SpellingSystemPicker } from "./spelling-system-picker.js";
import { useUserLingoPrefsData } from "./user-lingo-prefs.js";

type SettingsScreen =
  | { type: "MAIN" }
  | { type: "VOICE"; lang: string }
  | { type: "SPELLING" }
  | { type: "CUSTOM"; id: string }
  | { type: "BACKGROUND_WORDS" };

type NavigationDirection = "FORWARD" | "BACK";

function screenKey(screen: SettingsScreen) {
  if (screen.type === "VOICE") return `VOICE-${screen.lang}`;
  if (screen.type === "CUSTOM") return `CUSTOM-${screen.id}`;
  return screen.type;
}

type PageLinkProps = { id: string; onClick: () => void };

export type SettingsPage = {
  title: string;
  render: (goBack: () => void) => React.ReactNode;
  /** Opt into a built-in overview section with a navigation row. */
  section?: string;
  icon?: string;
  /** Additional controls below the generated link. */
  overview?: React.ReactNode;
};

export type SettingsVoicesNAnnotationsUIProps = {
  guiLang: string;
  focusLang?: string | null;
  showGuiLangVoiceSetting?: boolean;
  showNonCoreWordOptions?: boolean;
  /** Appears before Audio on the overview. Spread pageLink(id) onto a custom page's trigger. */
  overviewContent?: React.ReactNode | ((pageLink: (id: string) => PageLinkProps) => React.ReactNode);
  customPages?: Record<string, SettingsPage>;
  /** Open a registered custom page on mount. Back always leads to the overview. */
  initialPageId?: string | null;
  /** CSS color used by switches, segmented controls, and nested pickers. */
  accentColor?: string;
  className?: string;
};

type ActiveVoiceState = {
  voice: SpeechSynthTTSVoice | null;
  setVoice: Dispatch<SetStateAction<SpeechSynthTTSVoice | null>>;
  isLoading: boolean;
};

function useActiveVoiceForLang(lang: string | null): ActiveVoiceState {
  const { apiVoiceAccessProfile, supabaseClient, backendTarget, useStagingBackend, recordedVoices } =
    useLingopClientData();
  const [voice, setVoice] = useState<SpeechSynthTTSVoice | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const speechOptions = useMemo(
    () => ({
      ...(supabaseClient ? { supabaseClient } : {}),
      backendTarget,
      useStagingBackend,
      recordedVoices,
    }),
    [supabaseClient, backendTarget, useStagingBackend, recordedVoices],
  );

  useEffect(() => {
    let cancelled = false;
    setVoice(null);
    if (!lang) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    void speechSynthTTS
      .getActiveVoiceForLang(lang, apiVoiceAccessProfile, speechOptions)
      .then((activeVoice) => {
        if (!cancelled) setVoice(activeVoice);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`Could not load the active voice for ${lang}: ${message}`);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiVoiceAccessProfile, lang, speechOptions]);

  return { voice, setVoice, isLoading };
}

/**
 * Shared voice and annotation settings content.
 *
 * Consumers own the outer dialog/sheet/page and supply their narrow language
 * inputs. Nested choices use animated page-like navigation rather than opening
 * additional root dialogs.
 */
export function SettingsVoicesNAnnotationsUI({
  guiLang,
  focusLang = null,
  showGuiLangVoiceSetting = false,
  showNonCoreWordOptions = true,
  overviewContent,
  customPages,
  initialPageId,
  accentColor = "#2563eb",
  className,
}: SettingsVoicesNAnnotationsUIProps) {
  const { OAT, OAT2, getStaticFocusLangAText } = useOAT();
  const {
    showMainTextReadingGuide,
    setShowMainTextReadingGuide,
    prefShowSpelling,
    setPrefShowSpelling,
    prefShowMainText,
    setPrefShowMainText,
    fadeNonCoreWords,
    setFadeNonCoreWords,
    showNonCoreSpelling,
    setShowNonCoreSpelling,
    showNonCoreGlossEmoji,
    setShowNonCoreGlossEmoji,
    showNonCoreGlossText,
    setShowNonCoreGlossText,
    prefShowGlossText,
    setPrefShowGlossText,
    prefShowGlossEmoji,
    setPrefShowGlossEmoji,
    userPreferredSpellingSystems,
    spellingSystemsInfo,
  } = useUserLingoPrefsData();
  const [screen, setScreen] = useState<SettingsScreen>(() =>
    initialPageId && customPages && Object.hasOwn(customPages, initialPageId)
      ? { type: "CUSTOM", id: initialPageId } : { type: "MAIN" },
  );
  const instanceId = useId();
  const pageRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<{ triggerId: string; scroller: Element; scrollTop: number } | null>(null);
  const [navigationDirection, setNavigationDirection] =
    useState<NavigationDirection>("FORWARD");
  const wordDetailPopover = useL10nWordDetailPopover({
    guiLang,
    ...(focusLang ? { focusLang } : {}),
  });

  const voiceLangs = getSettingsVoiceLangs({
    guiLang,
    focusLang,
    showGuiLangVoiceSetting,
  });
  // Avoid loading the same language twice when GUI and focus languages match.
  const guiVoice = useActiveVoiceForLang(
    showGuiLangVoiceSetting || focusLang === guiLang ? guiLang : null,
  );
  const focusVoice = useActiveVoiceForLang(
    focusLang && focusLang !== guiLang ? focusLang : null,
  );
  const getVoiceState = (lang: string): ActiveVoiceState =>
    lang === guiLang ? guiVoice : focusVoice;

  const focusSpellingSystems = focusLang
    ? (SpellingSystemsByLang[focusLang] ?? [])
    : [];
  const currentSpellingSystem = resolvePreferredSpellingSystem({
    availableSystems: focusSpellingSystems,
    ...(focusLang && userPreferredSpellingSystems[focusLang]
      ? { preferredSystem: userPreferredSpellingSystems[focusLang] }
      : {}),
  });
  const currentSpellingSystemInfo = currentSpellingSystem
    ? spellingSystemsInfo[currentSpellingSystem]
    : undefined;
  const hasReadingGuide = focusLang
    ? doesLangMainScriptHaveReadingGuide(focusLang)
    : false;
  const exampleAText = useMemo(
    () =>
      getStaticFocusLangAText(
        "There is a small cat at my door. It wants to drink some water.",
      ),
    [getStaticFocusLangAText],
  );

  const navigateForward = useCallback(
    (nextScreen: SettingsScreen) => {
      const triggerId = `${instanceId}-${screenKey(nextScreen)}`;
      let scroller = pageRef.current?.parentElement;
      while (scroller && !/^(auto|scroll)$/.test(getComputedStyle(scroller).overflowY)) {
        scroller = scroller.parentElement;
      }
      const scrollElement = scroller ?? document.scrollingElement;
      if (scrollElement) returnTo.current = { triggerId, scroller: scrollElement, scrollTop: scrollElement.scrollTop };
      wordDetailPopover.closeL10nWordDetail();
      setNavigationDirection("FORWARD");
      setScreen(nextScreen);
    },
    [instanceId, wordDetailPopover.closeL10nWordDetail],
  );
  const navigateBack = useCallback(() => {
    wordDetailPopover.closeL10nWordDetail();
    setNavigationDirection("BACK");
    setScreen({ type: "MAIN" });
  }, [wordDetailPopover.closeL10nWordDetail]);

  const customPage = screen.type === "CUSTOM" && customPages && Object.hasOwn(customPages, screen.id)
    ? customPages[screen.id] : undefined;
  useEffect(() => {
    const screenIsUnavailable =
      (screen.type === "CUSTOM" && !customPage) ||
      (screen.type === "SPELLING" && !focusLang) ||
      (screen.type === "BACKGROUND_WORDS" && !showNonCoreWordOptions) ||
      (screen.type === "VOICE" && !voiceLangs.includes(screen.lang));
    if (screenIsUnavailable) navigateBack();
  }, [customPage, focusLang, navigateBack, screen, showNonCoreWordOptions, voiceLangs]);

  useLayoutEffect(() => {
    const origin = returnTo.current;
    if (!origin) return;
    if (screen.type === "MAIN") {
      origin.scroller.scrollTop = origin.scrollTop;
      const trigger = document.getElementById(origin.triggerId) ?? pageRef.current;
      trigger?.focus({ preventScroll: true });
      returnTo.current = null;
    } else {
      const back = pageRef.current?.querySelector<HTMLButtonElement>(".lingop-settings-back-button");
      back?.focus({ preventScroll: true });
      back?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [screen]);

  function pageLink(target: SettingsScreen): PageLinkProps {
    return { id: `${instanceId}-${screenKey(target)}`, onClick: () => navigateForward(target) };
  }

  function pickerTitle(section: string, lang: string) {
    const name = getLangName(lang, guiLang) ?? lang.toUpperCase();
    return `${section} · ${removeBracketedContent(name)}`;
  }
  const rootStyle = {
    "--lingop-settings-accent": accentColor,
  } as CSSProperties;

  let page: React.ReactNode;
  if (customPage) {
    page = (
      <SettingsSubpage title={customPage.title} onBack={navigateBack}>
        {customPage.render(navigateBack)}
      </SettingsSubpage>
    );
  } else if (screen.type === "VOICE") {
    const voiceState = getVoiceState(screen.lang);
    page = (
      <SettingsSubpage
        title={pickerTitle(OAT("Audio"), screen.lang)}
        onBack={navigateBack}
      >
        <SpeechSynthLangVoicePicker
          showHeader={false}
          lang={screen.lang}
          guiLang={guiLang}
          {...(screen.lang === focusLang
            ? {
                previewText: OAT2(
                  "There is a small cat at my door. It wants to drink some water.",
                ),
              }
            : screen.lang === guiLang
              ? {
                  previewText: OAT(
                    "There is a small cat at my door. It wants to drink some water.",
                  ),
                }
              : {})}
          previewContentContext="PUBLIC_CONTENT"
          previewContentRef={{ file: "OAT" }}
          onVoiceChange={voiceState.setVoice}
          onDone={navigateBack}
        />
      </SettingsSubpage>
    );
  } else if (screen.type === "SPELLING" && focusLang) {
    page = (
      <SettingsSubpage title={pickerTitle(OAT("Spelling"), focusLang)} onBack={navigateBack}>
        <SpellingSystemPicker
          showHeader={false}
          lang={focusLang}
          guiLang={guiLang}
          onDone={navigateBack}
        />
      </SettingsSubpage>
    );
  } else if (screen.type === "BACKGROUND_WORDS") {
    page = (
      <SettingsSubpage title={OAT("Background Words")} onBack={navigateBack}>
        <div className="lingop-settings-card">
          <SwitchRow
            label={OAT("Fade Background Words")}
            checked={fadeNonCoreWords}
            onChange={setFadeNonCoreWords}
          />
          {fadeNonCoreWords && (
            <>
              <TripleVisibilityToggleRow
                label={OAT("Spelling")}
                value={showNonCoreSpelling}
                onChange={setShowNonCoreSpelling}
                guiLang={guiLang}
                focusLang={focusLang}
              />
              <TripleVisibilityToggleRow
                label={OAT("Emojis")}
                value={showNonCoreGlossEmoji}
                onChange={setShowNonCoreGlossEmoji}
                guiLang={guiLang}
                focusLang={focusLang}
              />
              <TripleVisibilityToggleRow
                label={OAT("Word Translations")}
                value={showNonCoreGlossText}
                onChange={setShowNonCoreGlossText}
                guiLang={guiLang}
                focusLang={focusLang}
              />
            </>
          )}
        </div>
      </SettingsSubpage>
    );
  } else {
    page = (
      <div className="lingop-settings-main">
        {typeof overviewContent === "function"
          ? overviewContent((id) => pageLink({ type: "CUSTOM", id }))
          : overviewContent}
        {Object.entries(customPages ?? {}).map(([id, page]) => page.section && (
          <SettingsSection key={id} icon={page.icon ?? ""} title={page.section}>
            <SettingsNavigationRow {...pageLink({ type: "CUSTOM", id })} label={page.title} />
            {page.overview}
          </SettingsSection>
        ))}
        {/* AUDIO VOICE */}
        <SettingsSection icon="🔊" title={OAT("Audio")}>
          {voiceLangs.map((lang) => {
            const voiceState = getVoiceState(lang);
            return (
              <SettingsNavigationRow
                key={lang}
                label={getLang(lang)?.name_natural ?? lang.toUpperCase()}
                value={
                  voiceState.isLoading ? (
                    <LoadingSpinner />
                  ) : (
                    voiceState.voice ? speechSynthTTS.speechVoiceDisplayName(voiceState.voice) : ""
                  )
                }
                {...pageLink({ type: "VOICE", lang })}
              />
            );
          })}
          <SpeechSpeedControlUI focusLang={focusLang} />
        </SettingsSection>

        {/* SPELLING */}
        {(focusSpellingSystems.length > 0 || hasReadingGuide) && (
          <SettingsSection icon="🗣" title={OAT("Spelling")}>
            {focusSpellingSystems.length > 0 && (
              <>
                <TripleVisibilityToggleRow
                  label={OAT("Show Spelling")}
                  value={prefShowSpelling}
                  onChange={setPrefShowSpelling}
                  guiLang={guiLang}
                  focusLang={focusLang}
                />
                {prefShowSpelling !== "NEVER" && (
                  <SettingsNavigationRow
                    label={OAT("Spelling")}
                    value={
                      currentSpellingSystemInfo?.shortLabel ??
                      currentSpellingSystemInfo?.label ??
                      ""
                    }
                    {...pageLink({ type: "SPELLING" })}
                  />
                )}
              </>
            )}
            {hasReadingGuide && (
              <SwitchRow
                label={OAT("Reading Guide")}
                checked={showMainTextReadingGuide}
                onChange={setShowMainTextReadingGuide}
              />
            )}
          </SettingsSection>
        )}

        {/* MAIN-TEXT */}
        <SettingsSection icon="📜" title={OAT("Original Text")}>
          <SwitchRow
            label={OAT("Show Original Text")}
            // "Show Original Text" historically translated more reliably than
            // sentence-case variants and remains consistent with Show Spelling.
            checked={prefShowMainText}
            onChange={setPrefShowMainText}
          />
          {prefShowMainText && showNonCoreWordOptions && (
            <SettingsNavigationRow
              label={OAT("Background Words")}
              value={fadeNonCoreWords ? OAT("Faded") : OAT("Not Faded")}
              valueFaded={fadeNonCoreWords}
              {...pageLink({ type: "BACKGROUND_WORDS" })}
            />
          )}
        </SettingsSection>

        {/* GLOSS */}
        <SettingsSection
          icon="文"
          title={OAT("Word Translations")}
          isEmojiIcon={false}
        >
          <TripleVisibilityToggleRow
            label={OAT("Emoji")}
            value={prefShowGlossEmoji}
            onChange={setPrefShowGlossEmoji}
            guiLang={guiLang}
            focusLang={focusLang}
          />
          <TripleVisibilityToggleRow
            label={getLang(guiLang)?.name_natural ?? guiLang}
            value={prefShowGlossText}
            onChange={setPrefShowGlossText}
            guiLang={guiLang}
            focusLang={focusLang}
            footnote={replaceCurliesWithPrettyLang(
              OAT(
                "You can also tap on a word at any time to view its {LANGUAGE} translation.",
              ),
              guiLang,
              guiLang,
            )}
          />
        </SettingsSection>

        {/* A8N PREVIEW */}
        {focusLang && (
          <SettingsSection icon="👓" title={OAT("Preview")} isPreview>
            <AnnotatedTextView
              annotatedText={exampleAText}
              showGlossEmoji={prefShowGlossEmoji}
              showGlossText={prefShowGlossText}
              glossTextTipLang={guiLang}
              l10nWordDetailHandler={wordDetailPopover.l10nWordDetailHandler}
            />
          </SettingsSection>
        )}
      </div>
    );
  }

  return (
    <div
      className={[
        "lingop-settings-voices-annotations",
        className,
      ].filter(Boolean).join(" ")}
      style={rootStyle}
    >
      <div
        key={screenKey(screen)}
        ref={pageRef}
        tabIndex={-1}
        className="lingop-settings-page"
        data-direction={navigationDirection}
        data-screen={screen.type}
      >
        {page}
      </div>
      {wordDetailPopover.PopoverComponent}
    </div>
  );
}

export type TripleVisibilityToggleRowProps = {
  label: string;
  value: TripleDisplayState;
  onChange: (value: TripleDisplayState) => void;
  guiLang: string;
  focusLang?: string | null;
  footnote?: string;
  className?: string;
};

/**
 * Keep the control itself responsive while a shared preference change updates
 * every visible annotated-text consumer. The parent value remains the source
 * of truth and resynchronizes the immediate value after external changes.
 */
function useImmediateSetting<T>(
  value: T,
  onChange: (value: T) => void,
): [T, (value: T) => void] {
  const [immediateValue, setImmediateValue] = useState(value);

  useEffect(() => {
    setImmediateValue(value);
  }, [value]);

  const updateValue = useCallback(
    (nextValue: T) => {
      setImmediateValue(nextValue);
      startTransition(() => onChange(nextValue));
    },
    [onChange],
  );

  return [immediateValue, updateValue];
}

/** Shared three-state preference row used by main and non-core settings. */
export function TripleVisibilityToggleRow({
  label,
  value,
  onChange,
  guiLang,
  focusLang,
  footnote,
  className,
}: TripleVisibilityToggleRowProps) {
  const { OAT } = useOAT();
  const [immediateValue, updateValue] = useImmediateSetting(value, onChange);
  const labels: Record<TripleDisplayState, string> = {
    NEVER: OAT("Hidden"),
    ON_HINT: OAT("On Hint"),
    ALWAYS: OAT("Visible"),
  };
  const isJapanese = ilike(guiLang, "ja") || ilike(focusLang ?? "", "ja");

  return (
    <div
      className={[
        "lingop-settings-row",
        "lingop-settings-triple-row",
        className,
      ].filter(Boolean).join(" ")}
    >
      <div className="lingop-settings-row__main">
        <span className="lingop-settings-row__label">{label}</span>
        <span className="lingop-settings-row__state">{labels[immediateValue]}</span>
        <div
          className="lingop-settings-segment"
          role="radiogroup"
          aria-label={label}
          data-value={immediateValue}
        >
          {(["NEVER", "ON_HINT", "ALWAYS"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={immediateValue === option}
              aria-label={labels[option]}
              data-selected={immediateValue === option || undefined}
              onClick={() => updateValue(option)}
            >
              {option === "NEVER" ? (
                <XIcon />
              ) : option === "ON_HINT" ? (
                <LightbulbIcon filled={immediateValue === option} />
              ) : isJapanese ? (
                <CircleIcon />
              ) : (
                <CheckIcon />
              )}
            </button>
          ))}
        </div>
      </div>
      {footnote && <p className="lingop-settings-row__footnote">{footnote}</p>}
    </div>
  );
}

function SpeechSpeedControlUI({ focusLang }: { focusLang: string | null }) {
  const { OAT, OAT2 } = useOAT();
  const { apiVoiceAccessProfile, supabaseClient, backendTarget, useStagingBackend, recordedVoices } =
    useLingopClientData();
  const [isPreviewingSpeech, setIsPreviewingSpeech] = useState(false);
  const [sliderValue, setSliderValue] = useState(
    speechSynthTTS.DEFAULT_USER_PREFERRED_VOICE_SPEED,
  );

  useEffect(() => {
    setSliderValue(speechSynthTTS.getUserPreferredVoiceSpeed());
  }, []);

  const persistSliderValue = () => {
    setSliderValue(speechSynthTTS.setUserPreferredVoiceSpeed(sliderValue));
  };

  const previewSpeech = async () => {
    if (!focusLang) return;
    setIsPreviewingSpeech(true);
    try {
      await speechSynthTTS.speak({
        text: OAT2(
          "There is a small cat at my door. It wants to drink some water.",
        ),
        lang: focusLang,
        apiVoiceAccessProfile,
        contentContext: "PUBLIC_CONTENT",
        ref: { file: "OAT" },
        ...(supabaseClient ? { supabaseClient } : {}),
        backendTarget,
        useStagingBackend,
        recordedVoices,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`Could not preview speech speed: ${message}`);
    } finally {
      setIsPreviewingSpeech(false);
    }
  };

  return (
    <div className="lingop-settings-row lingop-settings-speed-row">
      <span className="lingop-settings-row__label">{OAT("Speed")}</span>
      <div className="lingop-settings-speed">
        {/* OmniAccess carried a deferred note about not recommending slower
            speeds for cloud voices. Keep that product-copy decision deferred;
            the shared control intentionally exposes the existing full range. */}
        <input
          type="range"
          aria-label={OAT("Speed")}
          min={speechSynthTTS.MIN_USER_PREFERRED_VOICE_SPEED}
          max={speechSynthTTS.MAX_USER_PREFERRED_VOICE_SPEED}
          step={0.1}
          value={sliderValue}
          onChange={(event) => setSliderValue(Number(event.currentTarget.value))}
          onPointerUp={persistSliderValue}
          onKeyUp={persistSliderValue}
          onBlur={persistSliderValue}
        />
        <div className="lingop-settings-speed__marks" aria-hidden="true">
          <span className="lingop-settings-emoji-bw">🐢</span>
          <span className="lingop-settings-emoji-bw">⚖</span>
          <span className="lingop-settings-emoji-bw">🐇</span>
        </div>
      </div>
      <button
        type="button"
        className="lingop-settings-icon-button"
        aria-label={OAT("Preview")}
        disabled={!focusLang || isPreviewingSpeech}
        onClick={() => void previewSpeech()}
      >
        {isPreviewingSpeech ? <LoadingSpinner /> : <PlayIcon />}
      </button>
    </div>
  );
}

export function SettingsSection({
  icon,
  title,
  children,
  isPreview = false,
  isEmojiIcon = true,
}: {
  icon: string;
  title: string;
  children: React.ReactNode;
  isPreview?: boolean;
  isEmojiIcon?: boolean;
}) {
  return (
    <section className="lingop-settings-section">
      <h2>
        {icon && (
          <span
            aria-hidden="true"
            className={isEmojiIcon ? "lingop-settings-emoji-bw" : undefined}
          >
            {icon}
          </span>
        )}
        <span>{title}</span>
      </h2>
      <div
        className="lingop-settings-card"
        data-preview={isPreview || undefined}
      >
        {children}
      </div>
    </section>
  );
}

function SettingsSubpage({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const { OAT } = useOAT();
  return (
    <div className="lingop-settings-subpage">
      <header>
        <button
          type="button"
          className="lingop-settings-back-button"
          aria-label={OAT("Back")}
          onClick={onBack}
        >
          <BackIcon />
        </button>
        <h2>{title}</h2>
      </header>
      {children}
    </div>
  );
}

export function SettingsNavigationRow({
  id,
  label,
  value,
  valueFaded = false,
  onClick,
}: {
  id: string;
  label: string;
  value?: React.ReactNode;
  valueFaded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      id={id}
      type="button"
      className="lingop-settings-row lingop-settings-navigation-row"
      onClick={onClick}
    >
      <span className="lingop-settings-row__label">{label}</span>
      {value !== undefined && (
        <span
          className="lingop-settings-row__value"
          data-faded={valueFaded || undefined}
        >
          {value}
        </span>
      )}
      <ChevronRightIcon />
    </button>
  );
}

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const [immediateChecked, updateChecked] = useImmediateSetting(
    checked,
    onChange,
  );

  return (
    <div className="lingop-settings-row">
      <span className="lingop-settings-row__label">{label}</span>
      <button
        type="button"
        className="lingop-settings-switch"
        role="switch"
        aria-checked={immediateChecked}
        aria-label={label}
        onClick={() => updateChecked(!immediateChecked)}
      >
        <span />
      </button>
    </div>
  );
}

function LoadingSpinner() {
  return <span className="lingop-settings-spinner" aria-hidden="true" />;
}

function ChevronRightIcon() {
  return <svg className="lingop-settings-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>;
}

function BackIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>;
}

function PlayIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4V8Z" /></svg>;
}

function XIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;
}

function CheckIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>;
}

function CircleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /></svg>;
}

function LightbulbIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" data-filled={filled || undefined}>
      <path d="M9 18h6M10 22h4M8.5 14.5A6 6 0 1 1 15.5 14.5c-.9.7-1.5 1.5-1.5 2.5h-4c0-1-.6-1.8-1.5-2.5Z" />
    </svg>
  );
}

export default SettingsVoicesNAnnotationsUI;
