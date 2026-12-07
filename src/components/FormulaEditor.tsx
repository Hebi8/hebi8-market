"use client";

import { useMemo, useState } from "react";
import { compile, FUNCTIONS, functionHint, seriesVars } from "@/indicators/formula";
import { describeError, formulaExamples, newFormulaId } from "@/indicators/formula-indicators";
import type { FormulaDef } from "@/lib/config";
import type { Locale } from "@/lib/i18n";
import { useLocale } from "./UiProvider";

/** What the formula may reference on this chart: aliases, and the benchmark if the symbol has one. */
export interface FormulaScope {
  aliases: Record<string, string>;
  bench: string | null;
}

interface FormulaEditorProps {
  /** null creates a new formula */
  initial: FormulaDef | null;
  scope: FormulaScope;
  onSave: (def: FormulaDef) => Promise<string | null>;
  onDelete?: () => Promise<string | null>;
  onClose: () => void;
}

function validate(source: string, scope: FormulaScope, locale: Locale): { lines: string[] } | { error: string } {
  try {
    return { lines: compile(source, { ...scope, locale }).outputs };
  } catch (err) {
    return { error: describeError(err, locale) };
  }
}

export function FormulaEditor({ initial, scope, onSave, onDelete, onClose }: FormulaEditorProps) {
  const locale = useLocale();
  const en = locale === "en";
  const [label, setLabel] = useState(initial?.label ?? "");
  const [source, setSource] = useState(initial?.formula ?? "");
  const [pane, setPane] = useState<FormulaDef["pane"]>(initial?.pane ?? "sub");
  const [showHelp, setShowHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const result = useMemo(() => (source.trim() ? validate(source, scope, locale) : null), [source, scope, locale]);
  const valid = result !== null && "lines" in result && label.trim() !== "";
  const examples = useMemo(() => formulaExamples(locale), [locale]);
  const vars = useMemo(() => seriesVars(locale), [locale]);

  const submit = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setServerError(await fn());
    setBusy(false);
  };

  const input = "rounded border border-line bg-bg px-2 text-xs outline-none focus:border-accent";
  return (
    <form
      className="rounded-lg border border-line bg-card p-3 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void submit(() => onSave({ id: initial?.id ?? newFormulaId(), label: label.trim(), formula: source, pane }));
      }}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-muted">
            {en ? "Name" : "名称"}
            <input value={label} onChange={(e) => setLabel(e.target.value)} className="input w-36" autoFocus />
          </label>
          <div className="flex gap-3 text-muted">
            {(["main", "sub"] as const).map((p) => (
              <label key={p} className="flex cursor-pointer items-center gap-1">
                <input type="radio" checked={pane === p} onChange={() => setPane(p)} className="accent-current" />
                {p === "main" ? (en ? "Main pane" : "叠加在主图") : en ? "Sub pane" : "单独副图"}
              </label>
            ))}
          </div>
          {initial && <span className="font-mono text-[11px] text-muted">id: {initial.id}</span>}
        </div>
        <label className="flex min-w-[280px] flex-1 flex-col gap-1 text-muted">
          {en
            ? "Formula (one line per statement or `;`, `name = expr` names and reuses a line, `#` starts a comment)"
            : "公式（每行或分号一条线，name = 表达式 可命名并被后面引用，# 开头是注释）"}
          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            rows={3}
            spellCheck={false}
            placeholder="(close / sma(close, 40) - 1) * 100"
            className={`${input} py-1.5 font-mono leading-5`}
          />
        </label>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {result === null ? (
          <span className="text-muted">{en ? "Examples:" : "示例："}</span>
        ) : "error" in result ? (
          <span className="text-down">{result.error}</span>
        ) : (
          <span className="text-up">
            {en
              ? `✓ ${result.lines.length} ${result.lines.length === 1 ? "line" : "lines"}: ${result.lines.join(", ")}`
              : `✓ ${result.lines.length} 条线：${result.lines.join("、")}`}
          </span>
        )}
        {result === null &&
          examples.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => {
                setLabel(ex.label);
                setSource(ex.formula);
                setPane(ex.pane);
              }}
              className="text-accent hover:underline"
            >
              {ex.label}
            </button>
          ))}
        {serverError && <span className="text-down">{serverError}</span>}
        <span className="flex-1" />
        <button type="button" onClick={() => setShowHelp((v) => !v)} aria-pressed={showHelp} className="btn">
          {showHelp ? (en ? "Hide syntax" : "收起语法") : en ? "Syntax" : "语法"}
        </button>
        {onDelete && (
          <button type="button" onClick={() => void submit(onDelete)} disabled={busy} className="btn text-down">
            {en ? "Delete" : "删除"}
          </button>
        )}
        <button type="button" onClick={onClose} className="btn">
          {en ? "Cancel" : "取消"}
        </button>
        <button type="submit" disabled={!valid || busy} className="btn btn-primary">
          {busy ? (en ? "Saving…" : "保存中…") : en ? "Save" : "保存"}
        </button>
      </div>

      {showHelp && (
        <div className="mt-3 grid gap-2 border-t border-line pt-3 text-muted md:grid-cols-2">
          <div>
            <div className="mb-1 text-fg">{en ? "Variables" : "变量"}</div>
            {Object.entries(vars).map(([name, desc]) => (
              <div key={name}>
                <code className="text-fg">{name}</code> {desc}
              </div>
            ))}
            <div className="mt-2">
              {en ? (
                <>
                  Other symbols: <code className="text-fg">close(QQQ)</code> (alias), <code className="text-fg">close(&quot;yahoo:QQQ&quot;)</code>,{" "}
                  <code className="text-fg">close(bench)</code>; same for open / high / low / volume, aligned to this symbol&apos;s trading days
                </>
              ) : (
                <>
                  别的标的：<code className="text-fg">close(QQQ)</code>（别名）、<code className="text-fg">close(&quot;yahoo:QQQ&quot;)</code>、
                  <code className="text-fg">close(bench)</code>；open / high / low / volume 同理，按本标的交易日对齐
                </>
              )}
            </div>
            <div className="mt-2">
              {en
                ? "Operators: + - * / ^ and (); comparisons > < >= <= == !=; logic: and or not (evaluates to 0/1)"
                : "运算：+ - * / ^ 和括号；比较 > < >= <= == !=；逻辑 and or not（结果为 0/1）"}
            </div>
          </div>
          <div>
            <div className="mb-1 text-fg">{en ? "Functions" : "函数"}</div>
            {Object.keys(FUNCTIONS).map((name) => {
              const hint = functionHint(name, locale);
              const signatureEnd = hint.indexOf(")") + 1;
              return (
                <div key={name}>
                  <code className="text-fg">{hint.slice(0, signatureEnd)}</code>
                  {hint.slice(signatureEnd)}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </form>
  );
}
