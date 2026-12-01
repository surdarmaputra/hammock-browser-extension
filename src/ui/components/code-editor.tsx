import { html } from "@codemirror/lang-html";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import CodeMirror, { EditorView, type Extension } from "@uiw/react-codemirror";

import { cn } from "./cn";

export type CodeEditorLanguage = "json" | "text" | "html" | "xml";

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: CodeEditorLanguage;
  /** Single-line error under the editor, in danger. */
  error?: string;
  minHeight?: string;
  className?: string;
  "aria-label"?: string;
}

const editorTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--surface)",
    color: "var(--foreground)",
    fontSize: "12px",
    lineHeight: "16px",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
  },
  ".cm-content": {
    minHeight: "120px",
    padding: "6px 0",
    caretColor: "var(--accent)",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--subtle-foreground)",
    border: "none",
    paddingLeft: "4px",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 8px 0 4px",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--surface-hover)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--muted-foreground)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--accent)",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "var(--surface-selected)",
  },
  "&.cm-focused .cm-selectionBackground": {
    backgroundColor: "var(--surface-selected)",
  },
});

const highlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, class: "cm-hm-property" },
  { tag: tags.attributeName, class: "cm-hm-attribute" },
  { tag: [tags.string, tags.attributeValue], class: "cm-hm-string" },
  { tag: [tags.number, tags.bool, tags.null], class: "cm-hm-literal" },
  { tag: [tags.tagName, tags.typeName], class: "cm-hm-tag" },
  { tag: tags.comment, class: "cm-hm-comment" },
  {
    tag: [tags.punctuation, tags.bracket, tags.angleBracket],
    class: "cm-hm-punctuation",
  },
  { tag: tags.invalid, class: "cm-hm-invalid" },
]);

const sharedExtensions: Extension[] = [
  syntaxHighlighting(highlightStyle),
  editorTheme,
];

const languageExtensions: Record<CodeEditorLanguage, Extension[]> = {
  json: [json(), ...sharedExtensions],
  html: [html(), ...sharedExtensions],
  xml: [xml(), ...sharedExtensions],
  text: sharedExtensions,
};

export function CodeEditor({
  value,
  onChange,
  language,
  error,
  minHeight = "120px",
  className,
  "aria-label": ariaLabel,
}: CodeEditorProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="overflow-hidden rounded-[4px] border border-border-strong bg-surface focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-accent">
        <CodeMirror
          value={value}
          onChange={onChange}
          extensions={languageExtensions[language]}
          theme="none"
          minHeight={minHeight}
          basicSetup={{ foldGutter: false }}
          aria-label={ariaLabel}
        />
      </div>
      {error ? (
        <p className="mt-1 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
