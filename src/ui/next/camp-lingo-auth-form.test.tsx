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
  vi.restoreAllMocks();
  delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
});

function makeAuth(result: { data?: { session: unknown } | null; error?: unknown } = { data: { session }, error: null }) {
  return {
    signInWithPassword: vi.fn(async () => result),
    signUp: vi.fn(async () => result),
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

it("releases the form for a sign-up still waiting on email confirmation", async () => {
  const onSuccessfulAuth = vi.fn();
  await submit(makeAuth({ data: { session: null }, error: null }), {
    initialMode: CampLingoAuthFormMode.SIGN_UP,
    onSuccessfulAuth,
  });
  expect(onSuccessfulAuth).toHaveBeenCalledExactlyOnceWith(CampLingoAuthFormMode.SIGN_UP);
  expect(busy()).toEqual({ disabled: false, spinner: false, ariaBusy: undefined });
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
