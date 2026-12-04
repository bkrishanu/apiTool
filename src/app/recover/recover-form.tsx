"use client";

import { hardNavigate } from "@/lib/navigate";
import * as React from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { AuthCard, Field, FormError, postJson, RecoveryCodeScreen, SubmitButton } from "../login/auth-ui";

export function RecoverForm() {
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<{ username: string; code: string } | null>(null);

  if (done) return <RecoveryCodeScreen username={done.username} code={done.code} onContinue={() => hardNavigate("/")} />;

  // Uncontrolled inputs: anything typed (or autofilled) before the page finishes loading is kept.
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const [username, code, password, confirm] = ["username", "code", "password", "confirm"].map((k) => String(form.get(k) ?? ""));
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    setError(null);
    const res = await postJson<{ recoveryCode?: string; user?: { username: string } }>("/api/auth/recover", {
      username,
      recoveryCode: code,
      newPassword: password,
    });
    setBusy(false);
    if (!res.ok || !res.recoveryCode) return setError(res.error ?? "Reset failed.");
    setDone({ username: res.user?.username ?? username, code: res.recoveryCode });
  };

  return (
    <AuthCard
      title={
        <>
          <KeyRound className="size-4 text-primary" /> Reset your password
        </>
      }
      subtitle="Use the recovery code you saved when you created your account. You'll get a new code afterwards, and other devices are signed out."
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field id="username" label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus name="username" required />
        <Field id="code" label="Recovery code" autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" name="code" required />
        <Field
          id="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters"
          name="password"
          required
          minLength={8}
        />
        <Field id="confirm" label="Confirm new password" type="password" autoComplete="new-password" name="confirm" required />
        <FormError error={error} />
        <SubmitButton busy={busy}>Set new password</SubmitButton>
      </form>
      <p className="mt-5 text-center text-xs">
        <Link href="/login" className="text-muted-foreground hover:text-foreground hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
