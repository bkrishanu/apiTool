import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { accountsConfigProblems, authMode, inviteCode } from "@/lib/server/config";
import { AuthPlaceholder } from "./auth-placeholder";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in — Ferry" };

/** The sign-in mode is read per request (environment), so it renders inside Suspense. */
async function LoginContent() {
  await connection();
  const mode = authMode();
  return <LoginForm mode={mode} signupEnabled={mode === "accounts" && !!inviteCode()} problems={accountsConfigProblems()} />;
}

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthPlaceholder />}>
      <LoginContent />
    </Suspense>
  );
}
