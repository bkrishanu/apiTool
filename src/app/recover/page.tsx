import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { authMode } from "@/lib/server/config";
import { AuthPlaceholder } from "../login/auth-placeholder";
import { RecoverForm } from "./recover-form";

export const metadata: Metadata = { title: "Reset password — Ferry" };

async function RecoverContent() {
  await connection();
  if (authMode() !== "accounts") redirect("/login");
  return <RecoverForm />;
}

export default function RecoverPage() {
  return (
    <Suspense fallback={<AuthPlaceholder />}>
      <RecoverContent />
    </Suspense>
  );
}
