"use client";

import { Loader2, Send, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Kbd } from "@/components/ui/kbd";
import { VarInput } from "@/components/common/var-input";
import { methodColor } from "@/components/common/method-badge";
import { HTTP_METHODS, type HttpMethod } from "@/lib/types";
import type { VarMap } from "@/lib/variables";
import { cn } from "@/lib/utils";

export function UrlBar({
  method,
  url,
  vars,
  loading,
  onMethod,
  onUrl,
  onSend,
  onCancel,
}: {
  method: HttpMethod;
  url: string;
  vars: VarMap;
  loading: boolean;
  onMethod: (m: HttpMethod) => void;
  onUrl: (u: string) => void;
  onSend: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex items-stretch gap-2">
      <div className="flex min-w-0 flex-1 items-stretch rounded-lg border bg-background shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30 dark:bg-input/30">
        <Select value={method} onValueChange={(v) => onMethod(v as HttpMethod)}>
          <SelectTrigger
            aria-label="HTTP method"
            className={cn(
              "h-9! w-[108px] shrink-0 rounded-r-none border-0 border-r bg-transparent! font-mono text-[13px] font-semibold shadow-none focus-visible:ring-0",
              methodColor(method),
            )}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HTTP_METHODS.map((m) => (
              <SelectItem key={m} value={m} className={cn("font-mono text-[13px] font-semibold", methodColor(m))}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <VarInput
          bare
          size="lg"
          className="flex-1"
          vars={vars}
          value={url}
          onValueChange={onUrl}
          placeholder="Enter a URL, e.g. {{PLATFORM_GATEWAY}}/data/foundation/catalog/dataSets — or paste a cURL command"
          aria-label="Request URL"
          onKeyDown={(e) => {
            // Ctrl/⌘+Enter is the global send shortcut; handling it here too sent the request twice
            if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
        />
      </div>
      {loading ? (
        <Button size="lg" variant="outline" className="h-auto min-w-24" onClick={onCancel}>
          <Loader2 className="animate-spin" />
          <Square className="size-3 fill-current" />
          Cancel
        </Button>
      ) : (
        <Button size="lg" className="h-auto min-w-24 gap-2" onClick={onSend}>
          <Send />
          Send
          <Kbd className="hidden bg-primary-foreground/20 text-primary-foreground lg:inline-flex">⌃↵</Kbd>
        </Button>
      )}
    </div>
  );
}
