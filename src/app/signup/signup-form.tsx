"use client";

import { hardNavigate } from "@/lib/navigate";
import * as React from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { AuthCard, ConfigProblems, Field, FormError, postJson, RecoveryCodeScreen, SubmitButton } from "../login/auth-ui";

export function SignupForm({ enabled, problems, usernameRule }: { enabled: boolean; problems: string[]; usernameRule: string }) {
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<{ username: string; code: string } | null>(null);

  if (done) return <RecoveryCodeScreen username={done.username} code={done.code} onContinue={() => hardNavigate("/")} />;

  // Uncontrolled inputs: anything typed (or autofilled) before the page finishes loading is kept.
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const [username, password, confirm, invite] = ["username", "password", "confirm", "invite"].map((k) => String(form.get(k) ?? ""));
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    setError(null);
    const res = await postJson<{ recoveryCode?: string; user?: { username: string } }>("/api/auth/signup", { username, password, inviteCode: invite });
    setBusy(false);
    if (!res.ok || !res.recoveryCode) return setError(res.error ?? "Sign-up failed.");
    setDone({ username: res.user?.username ?? username, code: res.recoveryCode });
  };

  return (
    <AuthCard
      title={
        <>
          <UserPlus className="size-4 text-primary" /> Create your account
        </>
      }
      subtitle="Choose a username and password. Your collections, environments and history will be saved to your account."
    >
      <ConfigProblems problems={problems} />
      {!enabled ? (
        <p className="text-sm text-muted-foreground">Sign-up is turned off on this deployment. Ask its owner for an account.</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field
            id="username"
            label="Username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            hint={usernameRule}
            name="username"
            required
          />
          <Field
            id="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters"
            name="password"
            required
            minLength={8}
          />
          <Field id="confirm" label="Confirm password" type="password" autoComplete="new-password" name="confirm" required />
          <Field id="invite" label="Invite code" autoComplete="off" spellCheck={false} hint="Ask the owner of this Ferry deployment" name="invite" required />
          <FormError error={error} />
          <SubmitButton busy={busy}>Create account</SubmitButton>
        </form>
      )}
      <p className="mt-5 text-center text-xs text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
