import { json } from "@codemirror/lang-json";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { analyzeBlueprintText, serializeBlueprint, type Blueprint, type TextProblem } from "@pilotstudio/blueprint";
import { basicSetup } from "codemirror";
import { useEffect, useMemo, useRef, useState } from "react";

const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--tok-key)" },
  { tag: tags.string, color: "var(--tok-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--tok-const)" },
  { tag: tags.punctuation, color: "var(--muted)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--panel)", color: "var(--ink)", fontSize: "13px" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.5" },
  ".cm-gutters": { backgroundColor: "var(--panel)", color: "var(--muted)", border: "none" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--accent) 8%, transparent)" },
  "&.cm-focused": { outline: "2px solid var(--accent)" },
  ".cm-cursor": { borderLeftColor: "var(--ink)" },
});

const DEBOUNCE_MS = 350;

interface Props {
  blueprint: Blueprint;
  /** Called with a structurally valid blueprint after the person pauses typing. */
  onApply(blueprint: Blueprint): void;
}

export function JsonEditor({ blueprint, onApply }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | undefined>(undefined);
  const analysisFor = useRef("");
  const [problems, setProblems] = useState<TextProblem[]>([]);
  const [applied, setApplied] = useState(true);

  // The text of the blueprint as last applied from or to this editor. Used to tell our own edits from outside ones.
  const lastSerialized = useRef(serializeBlueprint(blueprint));
  const onApplyRef = useRef(onApply);
  onApplyRef.current = onApply;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const analyze = (text: string, apply: boolean) => {
    analysisFor.current = text;
    const result = analyzeBlueprintText(text);
    setProblems(result.problems);
    paint(result.problems);
    if (result.blueprint) {
      const serialized = serializeBlueprint(result.blueprint);
      setApplied(true);
      if (apply && serialized !== lastSerialized.current) {
        lastSerialized.current = serialized;
        onApplyRef.current(result.blueprint);
      }
    } else {
      setApplied(false);
    }
  };

  const paint = (list: TextProblem[]) => {
    const v = view.current;
    if (!v) return;
    const length = v.state.doc.length;
    const diagnostics: Diagnostic[] = list
      .filter((p) => p.span)
      .map((p) => ({
        from: Math.min(p.span!.from, length),
        to: Math.min(Math.max(p.span!.to, p.span!.from + 1), length),
        severity: p.severity,
        message: p.message,
      }));
    v.dispatch(setDiagnostics(v.state, diagnostics));
  };

  // Create the editor once.
  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: lastSerialized.current,
        extensions: [
          basicSetup,
          json(),
          syntaxHighlighting(highlight),
          theme,
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            clearTimeout(timer.current);
            setApplied(false);
            timer.current = setTimeout(() => analyze(update.state.doc.toString(), true), DEBOUNCE_MS);
          }),
        ],
      }),
    });
    view.current = v;
    analyze(lastSerialized.current, false);
    return () => {
      clearTimeout(timer.current);
      v.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The blueprint changed somewhere else (canvas, chat, reset): show it, unless it is what we just applied.
  useEffect(() => {
    const incoming = serializeBlueprint(blueprint);
    if (incoming === lastSerialized.current) return;
    lastSerialized.current = incoming;
    const v = view.current;
    if (!v) return;
    clearTimeout(timer.current);
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: incoming } });
    analyze(incoming, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blueprint]);

  const jump = (p: TextProblem) => {
    const v = view.current;
    if (!v || !p.span) return;
    const at = Math.min(p.span.from, v.state.doc.length);
    v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
    v.focus();
  };

  const format = () => {
    const v = view.current;
    if (!v) return;
    const result = analyzeBlueprintText(v.state.doc.toString());
    if (!result.blueprint) return;
    const text = serializeBlueprint(result.blueprint);
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
  };

  const revert = () => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: lastSerialized.current } });
    analyze(lastSerialized.current, false);
  };

  const errors = useMemo(() => problems.filter((p) => p.severity === "error"), [problems]);
  const warnings = useMemo(() => problems.filter((p) => p.severity === "warning"), [problems]);
  const blocked = errors.some((p) => p.code === "SYNTAX" || p.code === "SCHEMA_INVALID" || p.code === "UNSUPPORTED_VERSION");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" role="status" aria-live="polite">
          {blocked ? (
            <span style={{ color: "var(--danger)" }}>Can't apply yet. The preview still shows the last valid version.</span>
          ) : applied ? (
            <span className="muted">Applied to the preview.</span>
          ) : (
            <span className="muted">Checking…</span>
          )}
        </p>
        <div className="flex gap-2">
          <button className="btn-quiet" onClick={format} disabled={blocked}>Format</button>
          <button className="btn-quiet" onClick={revert}>Revert</button>
        </div>
      </div>

      <div ref={host} className="card min-h-[18rem] flex-1 overflow-hidden !p-0" aria-label="Blueprint JSON" />

      <section aria-label="Problems" className="card max-h-56 overflow-y-auto text-sm">
        <h3 className="mb-1 font-semibold">
          Problems{" "}
          <span className="muted font-normal">
            {errors.length} error{errors.length === 1 ? "" : "s"}, {warnings.length} warning{warnings.length === 1 ? "" : "s"}
          </span>
        </h3>
        {problems.length === 0 ? (
          <p className="muted">No problems found.</p>
        ) : (
          <ul className="space-y-1">
            {problems.map((p, i) => (
              <li key={`${p.code}-${i}`}>
                <button className="w-full text-left" onClick={() => jump(p)} disabled={!p.span}>
                  <span style={{ color: p.severity === "error" ? "var(--danger)" : "var(--muted)" }}>{p.severity === "error" ? "Error" : "Warning"}</span>
                  {p.span ? <span className="muted"> · line {p.span.line}</span> : null}
                  {" — "}
                  {p.message}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
