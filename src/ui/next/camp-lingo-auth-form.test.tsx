import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OATDataProvider } from "../../oat/react/index.js";
import {
  CampLingoAuthForm,
  CampLingoAuthFormMode,
  type CampLingoAuthFormProps,
} from "./camp-lingo-auth-form.js";

const loaders = { loadTranslations: async () => ({}), loadStaticAnnotations: async () => ({}) };
const session = { access_token: "test-token" };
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
});

function makeAuth(result: { data?: { session: unknown } | null; error?: unknown } = { data: { session }, error: null }) {
  return {
    signInWithPassword: vi.fn(async () => result),
    signUp: vi.fn(async () => result),
    verifyOtp: vi.fn(async () => ({ data: { session }, error: null })),
    resend: vi.fn(async () => ({ error: null })),
    signInWithIdToken: vi.fn(async () => result),
  };
}

async function submit(auth: ReturnType<typeof makeAuth>, props: Partial<CampLingoAuthFormProps> = {}) {
  await act(async () => {
    tree = create(
      <OATDataProvider initialOATranslationsByLang={null} guiLang="en" focusLang={null} loaders={loaders}>
        <CampLingoAuthForm guiLang="en" isGoogleAuthVisible={false} supabaseClient={{ auth } as any} {...props} />
      </OATDataProvider>,
    );
  });
  const values = { email: "learner@example.test", password: "example-password", confirmPassword: "example-password" };
  await act(async () => {
    for (const input of tree!.root.findAllByType("input")) {
      input.props.onChange({ target: { value: values[input.props.name as keyof typeof values] } });
    }
  });
  await act(async () => {
    await tree!.root.findByType("form").props.onSubmit({ preventDefault() {} });
  });
}

function busy() {
  const submitButton = tree!.root.findByProps({ type: "submit" });
  const spinner = submitButton.findAll((node) => node.props.className === "lingop-camp-lingo-auth-form__spinner");
  const section = tree!.root.findByType("section");
  return { disabled: submitButton.props.disabled, spinner: spinner.length > 0, ariaBusy: section.props["aria-busy"] };
}

it("stays busy after a successful log in while the consumer moves on", async () => {
  const onSuccessfulAuth = vi.fn();
  await submit(makeAuth(), { onSuccessfulAuth });
  expect(onSuccessfulAuth).toHaveBeenCalledExactlyOnceWith(CampLingoAuthFormMode.LOG_IN);
  expect(busy()).toEqual({ disabled: true, spinner: true, ariaBusy: true });
});

it("stays busy after a sign-up that opened a session", async () => {
  await submit(makeAuth(), { initialMode: CampLingoAuthFormMode.SIGN_UP, onSuccessfulAuth: vi.fn() });
  expect(busy()).toEqual({ disabled: true, spinner: true, ariaBusy: true });
});

it("keeps a pending sign-up inside the form until verification opens a session", async () => {
  const onSuccessfulAuth = vi.fn();
  const auth = makeAuth({ data: { session: null }, error: null });
  await submit(auth, {
    initialMode: CampLingoAuthFormMode.SIGN_UP,
    onSuccessfulAuth,
  });
  expect(onSuccessfulAuth).not.toHaveBeenCalled();
  expect(tree!.root.findByType("h1").children).toEqual(["Verify your email"]);
  expect(busy().disabled).toBe(true);
  await fillToken("001 234");
  await verify();
  expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ email: "learner@example.test", token: "001234", type: "email" });
  expect(onSuccessfulAuth).toHaveBeenCalledExactlyOnceWith(CampLingoAuthFormMode.SIGN_UP);
});

it("releases the form and shows the error when the success handler fails", async () => {
  await submit(makeAuth(), { onSuccessfulAuth: async () => { throw new Error("Could not open your account."); } });
  expect(busy()).toEqual({ disabled: false, spinner: false, ariaBusy: undefined });
  expect(tree!.root.findByProps({ role: "alert" }).children).toEqual(["Could not open your account."]);
});

it("releases the form when the credentials are rejected", async () => {
  const onSuccessfulAuth = vi.fn();
  await submit(makeAuth({ data: null, error: { message: "Invalid login credentials" } }), { onSuccessfulAuth });
  expect(onSuccessfulAuth).not.toHaveBeenCalled();
  expect(busy()).toEqual({ disabled: false, spinner: false, ariaBusy: undefined });
});

const signUp = { initialMode: CampLingoAuthFormMode.SIGN_UP };
const noSession = { data: { session: null }, error: null };

function button(label: string) {
  return tree!.root.findAllByType("button").find(el => el.children.includes(label))!;
}

async function fillToken(value: string) {
  await act(async () => tree!.root.findByProps({ name: "token" }).props.onChange({ target: { value } }));
}

async function verify() {
  await act(async () => {
    tree!.root.findByType("form").props.onSubmit({ preventDefault() {} });
  });
}

it("waits for an explicit resend and recovers an interrupted sign-up from login", async () => {
  const auth = makeAuth({ data: null, error: { code: "email_not_confirmed" } });
  const onSuccessfulAuth = vi.fn();
  await submit(auth, { onSuccessfulAuth });
  expect(auth.resend).not.toHaveBeenCalled();
  await act(async () => button("Send code").props.onClick());
  expect(auth.resend).toHaveBeenCalledExactlyOnceWith({ type: "signup", email: "learner@example.test" });
  expect(button("Resend code").props.disabled).toBe(true);
  expect(onSuccessfulAuth).not.toHaveBeenCalled();
  await fillToken("12345678");
  await verify();
  expect(onSuccessfulAuth).toHaveBeenCalledExactlyOnceWith(CampLingoAuthFormMode.LOG_IN);
});

it("waits a minute before resending and clears the stale code", async () => {
  vi.useFakeTimers();
  const auth = makeAuth(noSession);
  await submit(auth, signUp);
  await fillToken("123456");
  expect(button("Resend code").props.disabled).toBe(true);
  await act(async () => vi.advanceTimersByTime(60000));
  expect(button("Resend code").props.disabled).toBe(false);
  await act(async () => button("Resend code").props.onClick());
  expect(tree!.root.findByProps({ name: "token" }).props.value).toBe("");
  expect(button("Resend code").props.disabled).toBe(true);
  expect(auth.resend).toHaveBeenCalledTimes(1);
});

it.each([
  { code: "otp_expired", hint: "invalid or expired" },
  { code: "over_request_rate_limit", hint: "Too many requests" },
  { code: "unexpected_failure", hint: "try again" },
])("recovers from $code without a false completion", async ({code,hint}) => {
  const auth = makeAuth(noSession);
  auth.verifyOtp.mockRejectedValueOnce({ code });
  const onSuccessfulAuth = vi.fn();
  await submit(auth, {...signUp, onSuccessfulAuth});
  await fillToken("123456");
  await verify();
  expect(onSuccessfulAuth).not.toHaveBeenCalled();
  expect(tree!.root.findByProps({role:"alert"}).children.join("")).toContain(hint);
  await fillToken("098765");
  await verify();
  expect(onSuccessfulAuth).toHaveBeenCalledTimes(1);
});

it("does not accept verification or password login without a session", async () => {
  const auth = makeAuth(noSession);
  auth.verifyOtp.mockResolvedValueOnce(noSession as any);
  const onSuccessfulAuth = vi.fn();
  await submit(auth, { ...signUp, onSuccessfulAuth });
  await fillToken("123456");
  await verify();
  expect(onSuccessfulAuth).not.toHaveBeenCalled();
  expect(tree!.root.findByProps({role:"alert"})).toBeDefined();
  await act(async () => button("Log in").props.onClick());
  await verify();
  expect(auth.signInWithPassword).toHaveBeenCalledTimes(1);
  expect(onSuccessfulAuth).not.toHaveBeenCalled();
});

it("suppresses concurrent submissions even before React renders busy state", async () => {
  const auth = makeAuth(noSession);
  const onSuccessfulAuth = vi.fn();
  await submit(auth, { ...signUp, onSuccessfulAuth });
  await fillToken("123456");
  await act(async () => {
    const form = tree!.root.findByType("form");
    for (let n = 0; n < 2; n++) form.props.onSubmit({ preventDefault() {} });
  });
  expect(auth.verifyOtp).toHaveBeenCalledTimes(1);
  expect(onSuccessfulAuth).toHaveBeenCalledTimes(1);
});

it("lets users correct their email and discards passwords while waiting", async () => {
  await submit(makeAuth(noSession), signUp);
  await act(async () => button("Change email").props.onClick());
  expect(tree!.root.findByProps({name:"email"}).props.value).toBe("learner@example.test");
  expect(tree!.root.findByProps({name:"password"}).props.value).toBe("");
  expect(tree!.root.findByProps({name:"confirmPassword"}).props.value).toBe("");
});

it("keeps a routed consumer's login destination during confirmation", async () => {
  await submit(makeAuth(noSession), {...signUp, modeSwitchHref:"/login?next=checkout"});
  expect(tree!.root.findByType("a").props.href).toBe("/login?next=checkout");
});

it("retries a failed continuation without consuming the same code twice", async () => {
  const auth = makeAuth(noSession);
  const onSuccessfulAuth = vi.fn().mockRejectedValueOnce(new Error("Offline"));
  await submit(auth, { ...signUp, onSuccessfulAuth });
  await fillToken("012345");
  await verify();
  expect(tree!.root.findAllByProps({ name: "token" })).toHaveLength(0);
  expect(button("Continue").props.disabled).toBe(false);
  await act(async () => button("Continue").props.onClick());
  expect(onSuccessfulAuth).toHaveBeenCalledTimes(2);
  expect(auth.verifyOtp).toHaveBeenCalledTimes(1);
});
