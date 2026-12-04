"use client";

import * as React from "react";
import CodeMirror, { EditorView, type Extension } from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { html } from "@codemirror/lang-html";
import { PostgreSQL, sql } from "@codemirror/lang-sql";
import { Decoration, MatchDecorator, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { githubDark, githubLight } from "@uiw/codemirror-theme-github";
import { useTheme } from "next-themes";
import { varState, type VarMap } from "@/lib/variables";
import { cn } from "@/lib/utils";

export type EditorLanguage = "json" | "xml" | "html" | "text" | "javascript" | "sql";

function languageExtension(lang: EditorLanguage): Extension[] {
  switch (lang) {
    case "json":
      return [json()];
    case "xml":
      return [xml()];
    case "html":
      return [html()];
    case "sql":
      return [sql({ dialect: PostgreSQL })];
    default:
      return [];
  }
}

function variableHighlighter(vars: VarMap | undefined): Extension {
  const decorator = new MatchDecorator({
    regexp: /\{\{\s*([^{}\s]+?)\s*\}\}/g,
    decoration: (m) =>
      Decoration.mark({
        class: "var-token",
        attributes: { "data-state": varState(m[1], vars) },
      }),
  });
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorator.createDeco(view);
      }
      update(u: ViewUpdate) {
        this.decorations = decorator.updateDeco(u, this.decorations);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

const baseTheme = EditorView.theme({
  "&": { backgroundColor: "transparent !important" },
  ".cm-gutters": { backgroundColor: "transparent !important", borderRight: "none" },
});

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: EditorLanguage;
  readOnly?: boolean;
  vars?: VarMap;
  className?: string;
  placeholder?: string;
  wrap?: boolean;
  lineNumbers?: boolean;
  /** Caret position (offset in `value`) whenever the selection moves. */
  onCursor?: (offset: number) => void;
}

export function CodeEditor({
  value,
  onChange,
  language = "text",
  readOnly,
  vars,
  className,
  placeholder,
  wrap = true,
  lineNumbers = true,
  onCursor,
}: CodeEditorProps) {
  const { resolvedTheme } = useTheme();
  const extensions = React.useMemo(() => {
    const ext: Extension[] = [...languageExtension(language), baseTheme];
    if (wrap) ext.push(EditorView.lineWrapping);
    if (!readOnly) ext.push(variableHighlighter(vars));
    return ext;
  }, [language, wrap, readOnly, vars]);

  return (
    <div className={cn("relative h-full min-h-0 overflow-hidden", className)}>
      <CodeMirror
        value={value}
        onChange={onChange}
        onUpdate={onCursor ? (u) => (u.selectionSet || u.docChanged) && onCursor(u.state.selection.main.head) : undefined}
        readOnly={readOnly}
        editable={!readOnly}
        height="100%"
        style={{ height: "100%" }}
        theme={resolvedTheme === "dark" ? githubDark : githubLight}
        extensions={extensions}
        placeholder={placeholder}
        basicSetup={{
          lineNumbers,
          foldGutter: true,
          highlightActiveLine: !readOnly,
          highlightActiveLineGutter: !readOnly,
          autocompletion: false,
          bracketMatching: true,
          closeBrackets: !readOnly,
          searchKeymap: true,
          tabSize: 2,
        }}
      />
    </div>
  );
}
