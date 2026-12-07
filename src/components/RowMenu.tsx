"use client";

import { useRef, useState } from "react";
import { groupChoiceLabel } from "@/lib/i18n";
import { useLocale } from "./UiProvider";
import { useMenu, type MenuAnchor } from "./use-menu";

export interface RowMenuProps {
  at: MenuAnchor;
  /** A visitor: only Open, plus a way to log in and keep a list of their own */
  readOnly: boolean;
  onLogin: () => void;
  name: string;
  /** Raw name in hebi8.yaml (null when absent); edited directly so English fallbacks never overwrite yaml. */
  yamlName: string | null;
  group: string;
  groups: string[];
  /** Raw benchmark reference (alias or full key); edited directly so localized display names are never submitted. */
  benchRef: string | null;
  benchLabel: string | null;
  onOpen: () => void;
  onMove: (group: string) => void;
  onRename: (name: string) => void;
  onBench: (bench: string | null) => void;
  onRemove: () => void;
  /** Opens the alert dialog on this symbol */
  onAddAlert: () => void;
  onClose: () => void;
}

type View = "root" | "move" | "rename" | "bench" | "newGroup";

/** The「⋯」menu of an overview row; also opened by right-clicking the row, at the pointer. */
export function RowMenu({ at, readOnly, onLogin, name, yamlName, group, groups, benchRef, benchLabel, onOpen, onMove, onRename, onBench, onRemove, onAddAlert, onClose }: RowMenuProps) {
  const locale = useLocale();
  const en = locale === "en";
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("root");
  const [text, setText] = useState("");

  useMenu(ref, at, view, onClose);

  const item = (label: string, onClick: () => void, extra = "") => (
    <button role="menuitem" onClick={onClick} className={`menu-item ${extra}`}>
      {label}
    </button>
  );

  const form = (label: string, placeholder: string, submit: (value: string) => void, hint?: string) => (
    <form
      className="flex flex-col gap-1.5 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit(text.trim());
      }}
    >
      <span className="text-[11px] text-muted">{label}</span>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="input w-full font-mono" autoFocus />
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setView("root")} className="btn">
          {en ? "Back" : "返回"}
        </button>
        <button type="submit" className="btn btn-primary">
          {en ? "Save" : "确定"}
        </button>
      </div>
    </form>
  );

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={en ? `Actions for ${name}` : `${name} 的操作`}
      className="menu fixed"
      style={{ right: "auto" }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {view === "root" && readOnly && (
        <>
          {item(en ? "Open" : "打开", onOpen)}
          {item(en ? "Sign in to manage your own list" : "登录后整理自己的列表", onLogin, "text-muted")}
        </>
      )}
      {view === "root" && !readOnly && (
        <>
          {item(en ? "Open" : "打开", onOpen)}
          {item(en ? "Move to group ▸" : "移到分组 ▸", () => setView("move"))}
          {item(en ? "Rename…" : "改名…", () => {
            setText(yamlName ?? "");
            setView("rename");
          })}
          {item(
            benchLabel ? (en ? `Set benchmark (${benchLabel})…` : `设基准（${benchLabel}）…`) : en ? "Set benchmark…" : "设基准…",
            () => {
              setText(benchRef ?? "");
              setView("bench");
            },
          )}
          {item(en ? "Add alert…" : "添加警报…", onAddAlert)}
          {item(en ? "Remove" : "移除", onRemove, "text-down")}
        </>
      )}
      {view === "move" && (
        <>
          <div className="px-2 pt-1.5 pb-1 text-[11px] text-muted">{en ? "Move to group" : "移到分组"}</div>
          {groups
            .filter((g) => g !== group)
            .map((g) => (
              <button key={g} role="menuitem" onClick={() => onMove(g)} className="menu-item">
                {groupChoiceLabel(g, groups, locale)}
              </button>
            ))}
          {item(en ? "New group…" : "新建分组…", () => {
            setText("");
            setView("newGroup");
          })}
          {item(en ? "Back" : "返回", () => setView("root"), "text-muted")}
        </>
      )}
      {view === "newGroup" && form(en ? "New group name" : "新分组名", en ? "e.g. Watch" : "例如 观察", (v) => v && onMove(v))}
      {view === "rename" &&
        form(en ? "Display name" : "显示名称", en ? "Leave blank for default" : "留空用数据源名称", (v) => {
          if (v === (yamlName ?? "").trim()) onClose();
          else onRename(v);
        })}
      {view === "bench" &&
        form(
          en ? "Benchmark: alias or key" : "基准：别名或 key",
          "SPY / yahoo:^HSI",
          (v) => {
            if (v === (benchRef ?? "").trim()) onClose();
            else onBench(v || null);
          },
          en ? "Leave blank to clear" : "留空则清除基准",
        )}
    </div>
  );
}
