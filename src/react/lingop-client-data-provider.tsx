"use client";

import {
  useEffect,
  useMemo,
  type ReactNode,
} from "react";

import { asSupabaseRuntimeClient } from "../core/supabase.js";
import { requestCampLingoBilling } from "../core/camp-lingo-billing.js";
import {
  createManagedLingoDataClient,
  type CreateLingoDataClientOptions,
  type LingoDataClient,
} from "../core/lingo-data-client.js";
import type { APIVoiceAccessProfile, RecordedSpeechVoice } from "../speech/shared.js";
import {
  LingopClientDataContext,
  useOptionalLingopClientData,
  type LingopClientDataContextType,
} from "./lingop-client-data-context.js";

export {
  useOptionalLingopClientData,
  type LingopClientDataContextType,
} from "./lingop-client-data-context.js";

export type LingopClientDataProviderProps = CreateLingoDataClientOptions & {
  children: ReactNode;
  HancharGloss?: LingopClientDataContextType["HancharGloss"];
  /**
   * Consumers determine this from their own site/account policy. Lingop
   * defaults to device/browser-only speech and does not infer subscriptions or hosts.
   */
  apiVoiceAccessProfile?: APIVoiceAccessProfile;
  recordedVoices?: readonly RecordedSpeechVoice[] | undefined;
  /** Central billing service; override for sandbox/local testing. */
  billingApiBaseUrl?: string;
};

/**
 * Owns one long-lived LingoDataClient for a React subtree.
 *
 * Consumers configure their existing platform-configured Supabase client and backend
 * environment once. Lingop UI beneath this provider can then share the same
 * client, including its in-memory annotation and translation caches.
 */
export function LingopClientDataProvider({
  annotationReadFormat,
  HancharGloss,
  apiVoiceAccessProfile = "NONE",
  recordedVoices,
  billingApiBaseUrl = "https://camplingo.com",
  children,
  supabaseClient,
  backendTarget,
  useStagingBackend = false,
}: LingopClientDataProviderProps) {
  const lingopClient = useMemo(
    () => createManagedLingoDataClient({
      annotationReadFormat,
      ...(supabaseClient ? { supabaseClient } : {}),
      backendTarget,
      useStagingBackend,
    }),
    [supabaseClient, backendTarget, useStagingBackend, annotationReadFormat],
  );
  useEffect(() => lingopClient.startAuth(), [lingopClient]);
  useEffect(() => {
    if (typeof window === "undefined" || !window.location?.href || new URL(window.location.href).searchParams.get("billing") !== "return") return;
    let canceled = false;
    async function reconcileReturn() {
      if (canceled || new URL(window.location.href).searchParams.get("billing") !== "return") return;
      try {
        const session = await asSupabaseRuntimeClient(supabaseClient)?.auth?.getSession?.();
        if (!session?.data.session?.access_token || canceled) return;
        await requestCampLingoBilling("membership", { apiBaseUrl: billingApiBaseUrl, accessToken: session.data.session.access_token });
        if (canceled) return;
        await lingopClient.refreshEnabledSubProd();
        const url = new URL(window.location.href); url.searchParams.delete("billing");
        window.history.replaceState(window.history.state, "", url);
      } catch { /* Keep the marker: focus or the pricing screen can retry. */ }
    }
    void reconcileReturn();
    window.addEventListener("focus", reconcileReturn);
    return () => { canceled = true; window.removeEventListener("focus", reconcileReturn); };
  }, [billingApiBaseUrl, lingopClient, supabaseClient]);

  const value = useMemo<LingopClientDataContextType>(() => {
    return {
      HancharGloss,
      apiVoiceAccessProfile,
      recordedVoices,
      lingopClient,
      supabaseClient,
      backendTarget,
      useStagingBackend,
    };
  }, [HancharGloss, apiVoiceAccessProfile, recordedVoices, lingopClient, supabaseClient, backendTarget, useStagingBackend]);

  return (
    <LingopClientDataContext.Provider value={value}>
      {children}
    </LingopClientDataContext.Provider>
  );
}

export function useLingopClientData(): LingopClientDataContextType {
  const context = useOptionalLingopClientData();
  if (!context) {
    throw new Error(
      "useLingopClientData must be used within a LingopClientDataProvider",
    );
  }
  return context;
}

/** Internal bridge for UI props retained during provider migration. */
export function useLingopClientDataOrCreate({
  annotationReadFormat,
  supabaseClient,
  backendTarget,
  useStagingBackend,
}: CreateLingoDataClientOptions = {}): LingoDataClient {
  const providedClientData = useOptionalLingopClientData();
  const hasExplicitConfiguration =
    annotationReadFormat !== undefined || supabaseClient !== undefined || backendTarget !== undefined || useStagingBackend !== undefined;
  const standaloneClient = useMemo(
    () =>
      hasExplicitConfiguration || !providedClientData
        ? createManagedLingoDataClient({
            annotationReadFormat,
            ...(supabaseClient ? { supabaseClient } : {}),
            ...(backendTarget !== undefined ? { backendTarget } : {}),
            ...(useStagingBackend !== undefined ? { useStagingBackend } : {}),
          })
        : undefined,
    [
      hasExplicitConfiguration,
      annotationReadFormat,
      providedClientData,
      supabaseClient,
      backendTarget,
      useStagingBackend,
    ],
  );

  useEffect(() => standaloneClient?.startAuth(), [standaloneClient]);

  if (!hasExplicitConfiguration && providedClientData) {
    return providedClientData.lingopClient;
  }
  // A standalone client always exists when there is no usable provider value.
  return standaloneClient as LingoDataClient;
}
