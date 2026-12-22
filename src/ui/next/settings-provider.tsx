"use client";

import { createContext, useCallback, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import {
  SettingsVoicesNAnnotationsUI,
  type SettingsVoicesNAnnotationsUIProps,
} from "./settings-voices-n-annotations.js";

export type SettingsProviderProps = Omit<SettingsVoicesNAnnotationsUIProps, "initialPageId"> & {
  children: ReactNode;
  /** The app provides the accessible dialog or sheet, including its title and close control. */
  renderDialog: (props: {
    open: boolean;
    onOpenChange: Dispatch<SetStateAction<boolean>>;
    children: ReactNode;
  }) => ReactNode;
};

const OpenSettings = createContext<((pageId: string | null) => void) | null>(null);

const SettingsOpen = createContext(false);

/** Let a feature dialog yield focus and dismissal to the surrounding app settings. */
export function useOptionalSettingsDialog() {
  const open = useContext(SettingsOpen);
  const show = useContext(OpenSettings);
  return show ? { open, show } : null;
}

/** A stable event handler for the overview or a registered feature page. */
export function useOpenSettings(pageId: string | null = null): () => void {
  const open = useContext(OpenSettings);
  const show = useCallback(() => open?.(pageId), [open, pageId]);
  if (!open) throw new Error("useOpenSettings requires a SettingsProvider");
  return show;
}

/** Share one navigator and the surrounding app's existing Lingop preference providers. */
export function SettingsProvider({ children, renderDialog, ...settings }: SettingsProviderProps) {
  // undefined is closed, null opens the overview, a string opens a feature page.
  const [pageId, setPageId] = useState<string | null>();
  const onOpenChange = useCallback((next: SetStateAction<boolean>) => {
    setPageId(current => {
      const show = typeof next === "function" ? next(current !== undefined) : next;
      return show ? current ?? null : undefined;
    });
  }, []);
  const open = pageId !== undefined;
  return (
    <OpenSettings.Provider value={setPageId}>
      <SettingsOpen.Provider value={open}>{children}</SettingsOpen.Provider>
      {renderDialog({
        open,
        onOpenChange,
        children: open ? (
          <SettingsVoicesNAnnotationsUI key={pageId === null ? "overview" : "page-" + pageId} {...settings} initialPageId={pageId} />
        ) : null,
      })}
    </OpenSettings.Provider>
  );
}
