"use client";

import { createContext, useContext, type ComponentType } from "react";
import type { BackendTarget } from "../core/backend-api.js";
import type { LingoDataClient, SupabaseLingoDataClient } from "../core/lingo-data-client.js";
import type { APIVoiceAccessProfile, RecordedSpeechVoice } from "../speech/shared.js";

export type LingopClientDataContextType = {
  lingopClient: LingoDataClient;
  /** Optional localized meaning for a character component in Word help. */
  HancharGloss?: ComponentType<{ literal: string; enGloss: string }> | undefined;
  supabaseClient: SupabaseLingoDataClient | undefined;
  useStagingBackend: boolean;
  backendTarget?: BackendTarget | undefined;
  recordedVoices?: readonly RecordedSpeechVoice[] | undefined;
  /** Consumer-owned entitlement policy for cloud speech voices. */
  apiVoiceAccessProfile: APIVoiceAccessProfile;
};

// Auth-only components can read the shared context without importing the data client.
export const LingopClientDataContext = createContext<
  LingopClientDataContextType | undefined
>(undefined);

export function useOptionalLingopClientData(): LingopClientDataContextType | undefined {
  return useContext(LingopClientDataContext);
}
