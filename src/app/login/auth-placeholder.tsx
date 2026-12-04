import { FerryLogo } from "@/components/common/ferry-logo";

/** Static placeholder shown while the sign-in pages read the server's configuration. */
export function AuthPlaceholder() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-6 shadow-sm">
        <FerryLogo className="text-lg" />
        <div className="mt-5 h-5 w-40 animate-pulse rounded bg-muted" />
        <div className="mt-6 h-9 animate-pulse rounded bg-muted" />
        <div className="mt-4 h-9 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}
