"use client";

import { hardNavigate } from "@/lib/navigate";
import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { AuthCard, ConfigProblems, Field, FormError, postJson, safeNext, SubmitButton } from "./auth-ui";

export function LoginForm({ mode, signupEnabled, problems }: { mode: "accounts" | "password" | "open"; signupEnabled: boolean; problems: string[] }) {
  const params = useSearchParams();
  const accounts = mode === "accounts";
  const [error, setError] = React.useState<string | null>(params.get("expired") ? "Your session ended. Please sign in again." : null);
  const [busy, setBusy] = React.useState(false);

  // Uncontrolled inputs: anything typed (or autofilled) before the page finishes loading is kept.
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const username = String(form.get("username") ?? "");
    const password = String(form.get("password") ?? "");
    setBusy(true);
    setError(null);
    const res = await postJson("/api/auth/login", accounts ? { username, password } : { password });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? "Sign-in failed.");
    hardNavigate(safeNext(params.get("next")));
  };

  return (
    <AuthCard
      title={
        <>
          <LockKeyhole className="size-4 text-primary" /> {accounts ? "Sign in to Ferry" : "This workspace is protected"}
        </>
      }
      subtitle={accounts ? "Your collections and environments follow you to any device you sign in on." : "Enter the access password to continue."}
    >
      <ConfigProblems problems={problems} />
      <form onSubmit={submit} className="flex flex-col gap-4">
        {accounts && (
          <Field id="username" label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus name="username" required />
        )}
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          autoFocus={!accounts}
          name="password"
          required
          aria-invalid={!!error}
        />
        <FormError error={error} />
        <SubmitButton busy={busy}>Sign in</SubmitButton>
      </form>
      {accounts && (
        <div className="mt-5 flex items-center justify-between text-xs">
          <Link href="/recover" className="text-muted-foreground hover:text-foreground hover:underline">
            Forgot password?
          </Link>
          {signupEnabled && (
            <Link href="/signup" className="font-medium text-primary hover:underline">
              Create an account
            </Link>
          )}
        </div>
      )}
    </AuthCard>
  );
}
