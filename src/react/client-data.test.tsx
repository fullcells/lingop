import { createElement, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  LingopClientDataProvider,
  useLingopClientData,
  useSupabaseSignedInStatus,
  type LingopClientDataContextType,
  type SupabaseSignedInStatusState,
} from "./index.js";
import {
  LingopClientDataProvider as LegacyProvider,
  useLingopClientData as useLegacyClient,
} from "../ui/next/lingop-client-data-provider.js";
import { useSupabaseSignedInStatus as useLegacyAuth } from "../ui/next/supabase-auth.js";
import { OATDataProvider } from "../oat/react/index.js";
import { CampLingoAuthForm, CampLingoAuthFormMode } from "../ui/next/camp-lingo-auth-form.js";
import { useLingopClientDataOrCreate } from "./lingop-client-data-provider.js";

type User = { id: string; email: string };
type AuthListener = (event: string, session: { user: User } | null) => void;
function makeSupabase(user: User | null = null) {
  const listeners = new Set<AuthListener>();
  let currentUser = user;
  let product: string | null = "pro";
  const client = {
    from: vi.fn(() => ({ select: () => ({ eq: async () => ({
      data: [{ enabled_sub_prod: product }], error: null,
    }) }) })),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: currentUser } })),
      onAuthStateChange: vi.fn((listener: AuthListener) => {
        listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      }),
    },
  };
  return {
    client, listeners,
    setProduct(value: string | null) { product = value; },
    emit(event: string, next: User | null) {
      currentUser = next;
      for (const listener of listeners) listener(event, next ? { user: next } : null);
    },
  };
}
let tree: ReactTestRenderer | undefined;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const error = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (!String(args[0]).startsWith("react-test-renderer is deprecated")) error(...args);
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = undefined;
  vi.restoreAllMocks();
  delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
});

it("shares the legacy context and preserves client caches when voice policy changes", async () => {
  expect(LegacyProvider).toBe(LingopClientDataProvider);
  expect(useLegacyAuth).toBe(useSupabaseSignedInStatus);
  let context!: LingopClientDataContextType;
  function Consumer() {
    context = useLingopClientData();
    expect(useLegacyClient()).toBe(context);
    return null;
  }
  const element = (profile: "NONE" | "ALL", staging = false) =>
    createElement(LingopClientDataProvider, {
      apiVoiceAccessProfile: profile,
      useStagingBackend: staging,
      children: createElement(Consumer),
    });
  await act(async () => { tree = create(element("NONE")); });
  const client = context.lingopClient;
  await act(async () => tree!.update(element("ALL")));
  expect(context.apiVoiceAccessProfile).toBe("ALL");
  expect(context.lingopClient).toBe(client);
  await act(async () => tree!.update(element("ALL", true)));
  expect(context.lingopClient).not.toBe(client);
});

it.each(["provider", "standalone", "override"])("submits the auth form with the %s client", async (mode) => {
  const makeAuth = () => ({
    signInWithPassword: vi.fn(async () => ({ data: { session: { access_token: 'test' } }, error: null })),
    signUp: vi.fn(async () => ({ error: null })),
    signInWithIdToken: vi.fn(async () => ({ error: null })),
  });
  const providerAuth = makeAuth();
  const providerClient = makeSupabase().client;
  Object.assign(providerClient.auth, providerAuth);
  const explicitAuth = makeAuth();
  const onSuccessfulAuth = vi.fn();
  const form = (
    <OATDataProvider
      initialOATranslationsByLang={null}
      guiLang="en"
      focusLang={null}
      loaders={{ loadTranslations: async () => ({}), loadStaticAnnotations: async () => ({}) }}
    >
      <CampLingoAuthForm
        guiLang="en"
        isGoogleAuthVisible={false}
        supabaseClient={mode === "provider" ? undefined : { auth: explicitAuth }}
        onSuccessfulAuth={onSuccessfulAuth}
      />
    </OATDataProvider>
  );

  await act(async () => {
    tree = create(mode === "standalone" ? form : (
      <LingopClientDataProvider supabaseClient={providerClient}>{form}</LingopClientDataProvider>
    ));
  });
  const credentials = { email: "learner@example.test", password: "example-password" };
  await act(async () => {
    for (const [name, value] of Object.entries(credentials)) {
      tree!.root.findByProps({ name }).props.onChange({ target: { value } });
    }
  });
  await act(async () => {
    await tree!.root.findByType("form").props.onSubmit({ preventDefault() {} });
  });
  const [selected, fallback] = mode === "provider"
    ? [providerAuth, explicitAuth]
    : [explicitAuth, providerAuth];
  expect(selected.signInWithPassword).toHaveBeenCalledExactlyOnceWith(credentials);
  expect(fallback.signInWithPassword).not.toHaveBeenCalled();
  expect(onSuccessfulAuth).toHaveBeenCalledExactlyOnceWith(CampLingoAuthFormMode.LOG_IN);
});

it("replaces provider caches when the backend changes and honors a target-only override", async () => {
  let context!: LingopClientDataContextType;
  let explicitClient: unknown;
  function Consumer() {
    context = useLingopClientData();
    explicitClient = useLingopClientDataOrCreate({ backendTarget: "gcloud-run" });
    return null;
  }
  const element = (backendTarget?: "production" | "gcloud-run") =>
    createElement(LingopClientDataProvider, { backendTarget, children: createElement(Consumer) });
  await act(async () => { tree = create(element()); });
  const oldClient = context.lingopClient;
  expect(explicitClient).not.toBe(oldClient);
  await act(async () => { tree!.update(element("gcloud-run")); });
  expect(context.backendTarget).toBe("gcloud-run");
  expect(context.lingopClient).not.toBe(oldClient);
  const cloudClient = context.lingopClient;
  await act(async () => { tree!.update(element("gcloud-run")); });
  expect(context.lingopClient).toBe(cloudClient);
  await act(async () => { tree!.update(element("production")); });
  expect(context.lingopClient).not.toBe(cloudClient);
});

it("observes provider account and entitlement changes without browser globals", async () => {
  expect(typeof window).toBe("undefined");
  expect(typeof document).toBe("undefined");
  const sb = makeSupabase({ id: "user-1", email: "learner@example.test" });
  let state!: SupabaseSignedInStatusState;
  function Consumer() { state = useSupabaseSignedInStatus(); return null; }
  await act(async () => { tree = create(createElement(LingopClientDataProvider, {
    supabaseClient: sb.client, children: createElement(Consumer),
  })); });
  expect(state).toMatchObject({ signedInStatus: true, supabaseUserID: "user-1", enabledSubProd: "pro" });
  sb.setProduct("family");
  await act(async () => { expect(await state.refreshEnabledSubProd()).toBe("family"); });
  expect(state.enabledSubProd).toBe("family");
  await act(async () => sb.emit("SIGNED_OUT", null));
  expect(state).toMatchObject({ signedInStatus: false, supabaseUserID: null, userEmail: null, enabledSubProd: null });
});

it("supports standalone auth, client replacement, explicit null, and subscription cleanup", async () => {
  const first = makeSupabase();
  const second = makeSupabase({ id: "user-2", email: "second@example.test" });
  let state!: SupabaseSignedInStatusState;
  function Consumer({ client }: { client: unknown }) { state = useSupabaseSignedInStatus(client); return null; }
  await act(async () => { tree = create(createElement(Consumer, { client: first.client })); });
  expect(first.listeners.size).toBe(1);
  await act(async () => first.emit("SIGNED_IN", { id: "user-1", email: "first@example.test" }));
  expect(state).toMatchObject({ signedInStatus: true, supabaseUserID: "user-1", authChangeCount: 1 });
  expect(state.enabledSubProd).toBeUndefined();
  await act(async () => tree!.update(createElement(Consumer, { client: second.client })));
  expect(first.listeners.size).toBe(0);
  expect(state.supabaseUserID).toBe("user-2");
  await act(async () => tree!.update(createElement(Consumer, { client: null })));
  expect(second.listeners.size).toBe(0);
  expect(state.signedInStatus).toBe(false);
  await act(async () => tree!.update(createElement(Consumer, { client: first.client })));
  await act(async () => tree!.unmount());
  tree = undefined;
  expect(first.listeners.size).toBe(0);
});

it("ignores a late initial auth lookup after a newer sign-in event", async () => {
  const sb = makeSupabase();
  let resolve!: (value: { data: { user: null } }) => void;
  sb.client.auth.getUser.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  let state!: SupabaseSignedInStatusState;
  function Consumer() { state = useSupabaseSignedInStatus(sb.client); return null; }
  await act(async () => { tree = create(createElement(Consumer)); });
  await act(async () => sb.emit("SIGNED_IN", { id: "current", email: "current@example.test" }));
  await act(async () => resolve({ data: { user: null } }));
  expect(state.supabaseUserID).toBe("current");
  expect(state.signedInStatus).toBe(true);
});

it("mounts on React Native where window exists without a browser location", async () => {
  vi.stubGlobal("window", globalThis);
  try {
    await act(async () => {
      tree = create(createElement(LingopClientDataProvider, {
        children: createElement("native-consumer"),
      }));
    });
    expect(tree!.toJSON()).toMatchObject({ type: "native-consumer" });
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(["provider", "standalone"])("owns one live auth subscription across Strict Mode replay (%s)", async mode => {
  const sb = makeSupabase();
  function Standalone() {
    useLingopClientDataOrCreate({ supabaseClient: sb.client });
    return null;
  }
  const child = mode === "provider"
    ? createElement(LingopClientDataProvider, { supabaseClient: sb.client, children: null })
    : createElement(Standalone);
  await act(async () => { tree = create(createElement(StrictMode, null, child)); });
  expect(sb.client.auth.getUser).toHaveBeenCalledTimes(1);
  expect(sb.listeners.size).toBe(1);
  await act(async () => tree!.unmount());
  tree = undefined;
  expect(sb.listeners.size).toBe(0);
});

it("renders the provider and explicit-client fallback on the server without starting auth", () => {
  const sb = makeSupabase();
  function Consumer() {
    useLingopClientDataOrCreate({ supabaseClient: sb.client });
    return null;
  }
  renderToString(createElement(LingopClientDataProvider, {
    supabaseClient: sb.client, children: createElement(Consumer),
  }));
  expect(sb.client.auth.getUser).toHaveBeenCalledTimes(0);
  expect(sb.client.auth.onAuthStateChange).toHaveBeenCalledTimes(0);
});
