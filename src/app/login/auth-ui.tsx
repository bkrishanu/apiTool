"use client";

import * as React from "react";
import { Check, Copy, Download, KeyRound, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FerryLogo } from "@/components/common/ferry-logo";

export function AuthCard({ title, subtitle, children }: { title: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-6 shadow-sm">
        <FerryLogo className="text-lg" />
        <h1 className="mt-5 flex items-center gap-2 text-base font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({ id, label, hint, ...input }: { id: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  // Next.js keeps recently visited pages mounted (hidden), so ids must be unique per instance:
  // otherwise this label could point at the hidden sign-in page's field with the same id.
  const uid = React.useId();
  const fieldId = `${uid}${id}`;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fieldId}>{label}</Label>
      <Input id={fieldId} {...input} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function SubmitButton({ busy, children, disabled }: { busy: boolean; children: React.ReactNode; disabled?: boolean }) {
  return (
    <Button type="submit" className="mt-1 w-full" disabled={busy || disabled}>
      {busy && <Loader2 className="animate-spin" />} {children}
    </Button>
  );
}

export function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
      <ShieldAlert className="mt-px size-3.5 shrink-0" /> {error}
    </p>
  );
}

export function ConfigProblems({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return (
    <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs">
      <p className="font-medium text-destructive">This deployment isn&apos;t fully set up:</p>
      <ul className="mt-1 list-disc pl-4 text-foreground/80">
        {problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}

export async function postJson<T = Record<string, unknown>>(url: string, body: unknown): Promise<T & { ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as T & { ok: boolean; error?: string };
  } catch {
    return { ok: false, error: "Could not reach the server." } as T & { ok: boolean; error?: string };
  }
}

export function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/** Shown once after sign-up or recovery: the user must save the code to continue. */
export function RecoveryCodeScreen({ username, code, onContinue }: { username: string; code: string; onContinue: () => void }) {
  const [copied, setCopied] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const download = () => {
    const text = `Ferry recovery code\n\nUsername: ${username}\nRecovery code: ${code}\nSite: ${location.origin}\n\nUse it on the "Forgot password" page to set a new password. It can be used once; a new code is issued afterwards.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ferry-recovery-${username}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <AuthCard
      title={
        <>
          <KeyRound className="size-4 text-primary" /> Save your recovery code
        </>
      }
      subtitle="If you forget your password, this code is the only way to get back into your account. It is shown only once."
    >
      <div className="rounded-lg border bg-muted/40 px-3 py-3 text-center font-mono text-lg font-semibold tracking-wider" aria-label="Recovery code">
        {code}
      </div>
      <div className="mt-3 flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
        <Button type="button" variant="outline" className="flex-1" onClick={download}>
          <Download /> Download
        </Button>
      </div>
      <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm">
        <Checkbox checked={saved} onCheckedChange={(v) => setSaved(!!v)} className="mt-0.5" />
        I&apos;ve saved my recovery code somewhere safe
      </label>
      <Button className="mt-4 w-full" disabled={!saved} onClick={onContinue}>
        Continue to Ferry
      </Button>
    </AuthCard>
  );
}
