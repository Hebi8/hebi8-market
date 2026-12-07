"use client";

import { Fragment } from "react";
import { useRouter } from "next/navigation";
import { confirmAlert, deleteAlert, saveAlert, setAlertEnabled } from "@/app/actions";
import { currentFirst } from "@/lib/alert-conds";
import type { AlertView } from "@/lib/alert-view";
import { fmtAgo, fmtPrice } from "@/lib/format";
import { IconClose, IconPlus } from "./chart-icons";
import { LoginButton, chartHref, useUi } from "./UiProvider";

const STATUS_TEXT: Record<"zh" | "en", Record<AlertView["status"], string>> = {
  zh: { draft: "待确认", active: "活动", triggered: "已触发", stopped: "已停止" },
  en: { draft: "Pending", active: "Active", triggered: "Triggered", stopped: "Stopped" },
};

const STATUS_CLASS: Record<AlertView["status"], string> = {
  draft: "border-dashed border-accent/50 text-accent",
  active: "border-accent/50 text-accent",
  triggered: "border-line text-muted",
  stopped: "border-dashed border-line text-muted",
};

/**
 * Alerts panel: every alert of this vault, whatever the symbol, the open chart's first
 * and the rest under Other symbols, each in yaml order. A row opens its chart;
 * edit / pause·resume / delete sit on the row. Agent drafts show Confirm / Discard.
 */
export function AlertsPanel({
  alerts,
  current,
  readOnly,
  onCreate,
  onEdit,
  onClose,
  className = "",
}: {
  alerts: AlertView[];
  current: string;
  readOnly: boolean;
  onCreate: () => void;
  onEdit: (alert: AlertView) => void;
  onClose: () => void;
  className?: string;
}) {
  const router = useRouter();
  const { locale, toast } = useUi();
  const en = locale === "en";
  const report = (result: { ok: boolean; error?: string }) => {
    if (!result.ok) toast(result.error ?? (en ? "Action failed" : "操作失败"), { kind: "error" });
  };

  const own = alerts.filter((a) => a.key === current).length;

  const remove = async (a: AlertView) => {
    const result = await deleteAlert(a.id);
    if (!result.ok) return report(result);
    toast(
      en
        ? `${a.draft ? "Discarded pending alert" : "Deleted alert"} "${a.label}"`
        : `${a.draft ? "已丢弃待确认的警报" : "已删除警报"}「${a.label}」`,
      {
        action: {
          label: en ? "Undo" : "撤销",
          onClick: () =>
            void saveAlert({
              key: a.key,
              cond: a.cond ?? "formula",
              ...(a.cond ? { value: a.value! } : { when: a.when!, tf: a.tf }),
              trigger: a.trigger,
              check: a.check,
              label: a.ownLabel ?? "",
              enabled: a.enabled,
              notify: a.notify,
              draft: a.draft,
              by: a.by,
            }).then(report),
        },
      },
    );
  };

  return (
    <aside className={`flex flex-col bg-card text-xs ${className}`} aria-label={en ? "Alerts" : "警报"}>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line pr-1 pl-3">
        <span className="flex-1 font-medium">{en ? "Alerts" : "警报"}</span>
        {!readOnly && (
          <button type="button" onClick={onCreate} className="tb-btn h-7 min-w-7" title={en ? "New alert · Alt+A" : "新建警报 · Alt+A"} aria-label={en ? "New alert" : "新建警报"}>
            <IconPlus size={16} />
          </button>
        )}
        <button type="button" onClick={onClose} className="tb-btn h-7 min-w-7" title={en ? "Close" : "收起"} aria-label={en ? "Close alerts" : "收起警报"}>
          <IconClose size={16} />
        </button>
      </div>
      {readOnly ? (
        <div className="flex flex-col items-start gap-2 p-3 text-muted">
          <p>{en ? "Sign in to manage your own alerts" : "登录后设置自己的警报"}</p>
          <LoginButton />
        </div>
      ) : alerts.length === 0 ? (
        <div className="flex flex-col items-start gap-2 p-3 text-muted">
          <p>{en ? 'No alerts yet. Click "Alert" in the toolbar, press Alt+A, or right-click a price on the chart.' : "还没有警报。点顶栏的「警报」或按 Alt+A，在图上右键也能在那个价位添加。"}</p>
          <button type="button" className="btn btn-secondary" onClick={onCreate}>
            {en ? "New alert" : "新建警报"}
          </button>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
          {currentFirst(alerts, current).map((a, i) => {
            const statusText = STATUS_TEXT[locale][a.status];
            const statusClass = STATUS_CLASS[a.status];
            // an alert on the whole watchlist has no chart of its own
            const opens = a.key !== null && a.key !== current ? a.key : null;
            return (
              <Fragment key={a.id}>
                {i === own && own > 0 && <li className="px-3 pt-2 pb-1 text-[11px] text-muted">{en ? "Other symbols" : "其他商品"}</li>}
                <li className={`group px-3 py-2 ${a.key === current ? "bg-fg/5" : ""}`}>
                  <button type="button" className="block w-full text-left" onClick={() => opens && router.push(chartHref(opens))} title={opens ? (en ? `Open ${a.name}` : `打开 ${a.name}`) : undefined}>
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={a.name}>
                        {a.name}
                      </span>
                      {a.by === "agent" && (
                        <span className="shrink-0 rounded border border-line px-1 text-[11px] text-muted" title={en ? "Created or edited by an agent via MCP" : "由 agent 经 MCP 建立或修改"}>
                          Agent
                        </span>
                      )}
                      <span className={`shrink-0 rounded border px-1 text-[11px] ${statusClass}`}>{statusText}</span>
                    </span>
                    <span className="mt-0.5 block truncate" title={a.label}>
                      {a.label}
                    </span>
                    {/* TradingView: the condition stays visible under any name */}
                    <span className="mt-0.5 block truncate text-[11px] text-muted" title={a.summary}>
                      {a.summary} · {a.key === null ? (en ? "Once per bar per symbol" : "每个标的每根 K 线最多一次") : a.trigger === "once" ? (en ? "Once" : "仅一次") : en ? "Once per bar" : "每根 K 线一次"}
                      {!a.notify && (en ? " · No push" : " · 不推送")}
                    </span>
                    {a.draft && (
                      <span className="mt-0.5 block text-[11px] text-muted">
                        {en
                          ? `Starts checking once confirmed${a.key === null ? " (evaluates all watched symbols immediately)" : ""}`
                          : `确认后才开始判断${a.key === null ? "，会立刻对全部自选判断一次" : ""}`}
                      </span>
                    )}
                    {a.key !== null && (
                      <span className="mt-0.5 block text-[11px] text-muted">
                        {en ? "Last " : "当前 "}
                        {a.price != null ? `${fmtPrice(a.price)}${a.priceAt ? ` · ${fmtAgo(a.priceAt, "", locale)}` : ""}` : en ? "No price" : "暂无价格"}
                      </span>
                    )}
                  </button>
                  <span className="mt-1 flex gap-1">
                    <button type="button" className="btn h-6 px-1.5" onClick={() => onEdit(a)}>
                      {en ? "Edit" : "编辑"}
                    </button>
                    {a.draft ? (
                      <button type="button" className="btn btn-secondary h-6 px-1.5" onClick={() => void confirmAlert(a.id).then(report)}>
                        {en ? "Confirm" : "确认"}
                      </button>
                    ) : (
                      <button type="button" className="btn h-6 px-1.5" onClick={() => void setAlertEnabled(a.id, !a.enabled).then(report)}>
                        {a.enabled ? (en ? "Pause" : "暂停") : en ? "Resume" : "恢复"}
                      </button>
                    )}
                    <button type="button" className="btn h-6 px-1.5 text-down" onClick={() => void remove(a)}>
                      {a.draft ? (en ? "Discard" : "丢弃") : en ? "Delete" : "删除"}
                    </button>
                  </span>
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
