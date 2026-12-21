"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useOAT } from "../../oat/react/index.js";
import type { CampLingoAuthSupabaseClient } from "./camp-lingo-auth-form.js";

type Props = {
  auth: CampLingoAuthSupabaseClient["auth"];
  email: string;
  sentOnSignup: boolean;
  onVerified: () => void | Promise<void>;
  onEdit: () => void;
  onLogin: () => void;
  loginHref: string | undefined;
};

// Supabase enforces its own rate limits. The timer only prevents wasted requests.
const resendDelay = 60_000;

export function ConfirmSignup({
  auth,
  email,
  sentOnSignup,
  onVerified,
  onEdit,
  onLogin,
  loginHref,
}: Props) {
  const { OAT } = useOAT();
  const [token, setToken] = useState("");
  const [sent, setSent] = useState(sentOnSignup);
  const [resent, setResent] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"verify" | "resend" | null>(null);
  const [deadline, setDeadline] = useState(() =>
    sentOnSignup ? Date.now() + resendDelay : 0,
  );
  const [now, setNow] = useState(Date.now);
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));

  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= deadline) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  function startCooldown() {
    const time = Date.now();
    setNow(time);
    setDeadline(time + resendDelay);
  }

  async function request(action: "resend" | "verify") {
    if (inFlight.current || (action === "resend" && seconds > 0)) return;
    inFlight.current = true;
    setBusy(action);
    setError("");
    setResent(false);
    let complete = false;
    try {
      if (action === "resend") {
        const result = await auth.resend({ email, type: "signup" });
        if (result.error) throw result.error;
        setToken("");
        setSent(true);
        setResent(true);
        startCooldown();
        input.current?.focus();
        return;
      }
      if (!verified) {
        const result = await auth.verifyOtp({ email, token, type: "email" });
        if (result.error) throw result.error;
        if (!result.data?.session) {
          setError(OAT("Sign-in failed. Please try again."));
          return;
        }
        setToken("");
        setVerified(true);
      }
      await onVerified();
      complete = true;
    } catch (failure) {
      const code = (failure as { code?: string } | null)?.code;
      if (
        code === "over_email_send_rate_limit" ||
        code === "over_request_rate_limit"
      ) {
        startCooldown();
        setError(OAT("Too many requests. Please wait a minute and try again."));
      } else if (
        code === "otp_expired" ||
        code === "otp_disabled" ||
        code === "validation_failed"
      ) {
        setError(
          OAT(
            "That code is invalid or expired. Try again or request a new code.",
          ),
        );
        input.current?.select();
      } else {
        setError(OAT("Something went wrong. Please try again."));
      }
    } finally {
      if (!complete) {
        setBusy(null);
        inFlight.current = false;
      }
    }
  }

  // A rejected consumer callback must not make the user reuse a spent code.
  if (verified) {
    return (
      <div className="lingop-camp-lingo-auth-form__confirmation" aria-busy={!!busy}>
        <h1>{OAT("Email verified")}</h1>
        {error && <p className="lingop-camp-lingo-auth-form__error" role="alert">{error}</p>}
        <button
          type="button"
          className="lingop-camp-lingo-auth-form__submit"
          disabled={!!busy}
          onClick={() => void request("verify")}
        >
          {busy && <span className="lingop-camp-lingo-auth-form__spinner" />}
          {OAT("Continue")}
        </button>
      </div>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (token.length >= 6 && token.length <= 10) void request("verify");
  }

  return (
    <div className="lingop-camp-lingo-auth-form__confirmation">
      <h1>{OAT("Verify your email")}</h1>
      <p className="lingop-camp-lingo-auth-form__destination">
        {sent
          ? OAT("Enter the code sent to")
          : OAT("Enter a code or request a new one for")}
        <bdi dir="ltr">{email}</bdi>
      </p>
      <form onSubmit={submit} aria-busy={!!busy}>
        <label className="lingop-camp-lingo-auth-form__field">
          <span className="lingop-camp-lingo-auth-form__visually-hidden">
            {OAT("Verification code")}
          </span>
          <input
            ref={input}
            name="token"
            type="text"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            autoFocus
            readOnly={!!busy}
            placeholder="000 000"
            value={token}
            onChange={(event) =>
              setToken(event.target.value.replace(/\D/g, "").slice(0, 10))
            }
          />
        </label>
        {error && (
          <p className="lingop-camp-lingo-auth-form__error" role="alert">
            {error}
          </p>
        )}
        {resent && (
          <p role="status">{OAT("Check your inbox for a new code.")}</p>
        )}
        <button
          className="lingop-camp-lingo-auth-form__submit"
          type="submit"
          disabled={!!busy || token.length < 6}
        >
          {busy === "verify" && (
            <span className="lingop-camp-lingo-auth-form__spinner" />
          )}
          {OAT("Verify email")}
        </button>
        <button
          className="lingop-camp-lingo-auth-form__resend"
          type="button"
          onClick={() => void request("resend")}
          disabled={!!busy || seconds > 0}
        >
          {sent ? OAT("Resend code") : OAT("Send code")}
          {seconds > 0 && (
            <span dir="ltr">
              ({Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")})
            </span>
          )}
        </button>
      </form>
      <div className="lingop-camp-lingo-auth-form__options">
        <button type="button" disabled={!!busy} onClick={onEdit}>
          {OAT("Change email")}
        </button>
        {sentOnSignup &&
          (loginHref && !busy ? (
            <a href={loginHref}>{OAT("Log in")}</a>
          ) : (
            <button type="button" disabled={!!busy} onClick={onLogin}>
              {OAT("Log in")}
            </button>
          ))}
      </div>
    </div>
  );
}
