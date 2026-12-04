import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountsConfigProblems, authMode, inviteCode } from "@/lib/server/config";
import { USERNAME_RULE } from "@/lib/server/crypto";
import { AuthPlaceholder } from "../login/auth-placeholder";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create account — Ferry" };

async function SignupContent() {
  await connection();
  if (authMode() !== "accounts") redirect("/login");
  return <SignupForm enabled={!!inviteCode()} problems={accountsConfigProblems()} usernameRule={USERNAME_RULE} />;
}

export default function SignupPage() {
  return (
    <Suspense fallback={<AuthPlaceholder />}>
      <SignupContent />
    </Suspense>
  );
}
