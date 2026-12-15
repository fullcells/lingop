import { expect, it, vi } from "vitest";
import { getSpeechFileURL } from "./shared.js";
import { BE_API_PRODUCTION_URL } from "../core/backend-api.js";

const voice = { service: "MICROSOFT", voice_id: "test", voice_lang: "en-US" } as const;
const ref = { file: "lingodex" } as const;
const row = {
  id: 1, lang: "en", text: "One ___", filename: "one.mp3", owner_id: "test",
  character_label: null, service: voice.service, voice_id: voice.voice_id, ref,
  created_at: "2026-01-01T00:00:00Z",
};

it.each([
  ["PUBLIC_CONTENT", "speech-get-public"],
  ["MEMBER_CONTENT", "create-speech"],
  ["LIMITED_TEMP_ANON", "speech-create-limited-anon"],
] as const)("keeps the request body and authorization specific to %s", async (contentContext, endpoint) => {
  const query = {
    eq: () => query,
    ilike: () => ({ data: [], error: null }),
  };
  const supabaseClient = {
    auth: {
      getUser: async () => ({ data: { user: { id: "test" } } }),
      getSession: async () => ({ data: { session: { access_token: "test-token" } } }),
    },
    from: () => ({ select: () => query }),
  };
  const fetchImpl = vi.fn(async () => Response.json(row));
  const url = await getSpeechFileURL({
    text: row.text, lang: "en", ref, voice, contentContext, supabaseClient, fetchImpl,
  });
  expect(url).toMatch(/\/one\.mp3$/);
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(`${BE_API_PRODUCTION_URL}/api/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(contentContext === "MEMBER_CONTENT" ? { Authorization: "Bearer test-token" } : {}),
    },
    body: JSON.stringify(contentContext === "PUBLIC_CONTENT"
      ? { ref, lang: "en", synth_voice: voice, file_text: row.text }
      : {
          lang: "en", text_for_db: row.text, text_for_tts: "One hmm", ref,
          synth_voice: voice, character_label: null, voice_prompt: null,
        }),
  });
});
