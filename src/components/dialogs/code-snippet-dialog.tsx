"use client";

import * as React from "react";
import { Check, Code2, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CodeEditor } from "@/components/common/code-editor";
import { prepareForDisplay } from "@/lib/execute";
import { generateSnippet, SNIPPET_LANGUAGES, type SnippetLanguage } from "@/lib/snippets";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

type Mode = "masked" | "resolved" | "placeholders";
const STORAGE_KEY = "ferry:snippet-language";

function initialLanguage(): SnippetLanguage {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && SNIPPET_LANGUAGES.some((l) => l.id === v)) return v as SnippetLanguage;
  } catch {
    /* storage unavailable */
  }
  return "fetch";
}

export function CodeSnippetDialog({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const tab = useWorkspace((s) => s.tabs.find((t) => t.id === tabId));
  const [lang, setLang] = React.useState<SnippetLanguage>(initialLanguage);
  const [mode, setMode] = React.useState<Mode>("masked");
  const [copied, setCopied] = React.useState(false);

  const code = React.useMemo(() => (tab ? generateSnippet(lang, prepareForDisplay(tab.draft, tab.origin, mode)) : ""), [tab, lang, mode]);
  if (!tab) return null;
  const editorLang = SNIPPET_LANGUAGES.find((l) => l.id === lang)?.editor === "javascript" ? "javascript" : "text";

  const choose = (l: SnippetLanguage) => {
    setLang(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[80vh] max-w-[calc(100%-2rem)] flex-col gap-3 sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Code2 className="size-4 text-primary" /> Code snippet · {tab.draft.name}
          </DialogTitle>
          <DialogDescription>Generated from the request as it would be sent, including inherited headers and auth.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3 md:grid-cols-[200px_minmax(0,1fr)] md:grid-rows-1">
          <nav className="flex items-start gap-1 overflow-x-auto md:flex-col md:items-stretch" aria-label="Language">
            {SNIPPET_LANGUAGES.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => choose(l.id)}
                className={cn(
                  "shrink-0 rounded-md px-2.5 py-1.5 text-left text-sm",
                  lang === l.id ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {l.label}
              </button>
            ))}
          </nav>
          <div className="flex min-h-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
                <SelectTrigger className="w-72" aria-label="Variables">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="masked">Resolve values, keep secrets as {"{{vars}}"}</SelectItem>
                  <SelectItem value="resolved">Resolve every value (includes secrets)</SelectItem>
                  <SelectItem value="placeholders">Keep all {"{{variables}}"}</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                className="ml-auto"
                onClick={async () => {
                  await navigator.clipboard.writeText(code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                }}
              >
                {copied ? <Check /> : <Copy />} Copy
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
              <CodeEditor key={`${lang}-${mode}`} value={code} readOnly language={editorLang} wrap={false} />
            </div>
            {mode !== "placeholders" && (
              <p className="text-[11px] text-muted-foreground">
                Access tokens fetched automatically appear as <code className="font-mono">{"{{ACCESS_TOKEN}}"}</code> or its current value, depending on the
                option above.
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
