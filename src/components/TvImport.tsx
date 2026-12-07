"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { importTvDrawings, importTvList, listTvLayouts, previewTvDrawings, type DrawingsPreview, type DrawingsImported } from "@/app/tv-actions";
import { fmtAgo } from "@/lib/format";
import { displayGroupName, groupChoiceLabel, type Locale } from "@/lib/i18n";
import { parseTvSources } from "@/lib/tv-drawings";
import { parseTvList, planTvImport, type ExportResult, type ImportMode } from "@/lib/tv-import";
import type { TvLayout } from "@/lib/tv-layout";
import { LoginButton, chartHref, useLocale } from "./UiProvider";

const body = "flex flex-col gap-3 px-4 py-3 text-xs";
const th = "whitespace-nowrap px-2 py-1 text-left text-[11px] font-normal text-muted";
const td = "border-t border-line px-2 py-1";

const STATUS: Record<Locale, { new: string; exists: string; duplicate: string }> = {
  zh: { new: "新增", exists: "已在自选", duplicate: "重复，跳过" },
  en: { new: "New", exists: "In watchlist", duplicate: "Duplicate, skipped" },
};

const fileStem = (name: string) => name.replace(/\.[^.]*$/, "").trim();

function LoginHint() {
  const en = useLocale() === "en";
  return (
    <span className="flex items-center gap-2 text-muted">
      {en ? "Sign in to import" : "登录后才能导入"}
      <LoginButton />
    </span>
  );
}

// ---------------------------------------------------------------------------- watchlist in

/** Upload or paste TradingView's exported list, check the plan, then write it. */
export function TvListImport({ watched, canWrite }: { watched: { name: string; keys: string[] }[]; canWrite: boolean }) {
  const locale = useLocale();
  const en = locale === "en";
  const [text, setText] = useState("");
  const [fallback, setFallback] = useState("TradingView");
  const [mode, setMode] = useState<ImportMode>("merge");
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const plan = useMemo(() => planTvImport(parseTvList(text, fallback.trim() || "TradingView"), watched, mode), [text, fallback, watched, mode]);
  const rows = plan.flatMap((g) => g.rows);
  const added = rows.filter((r) => r.status === "new").length;
  const kept = rows.filter((r) => r.status === "exists").length;

  const reset = () => {
    setConfirming(false);
    setStatus(null);
  };

  const submit = () => {
    if (mode === "replace" && !confirming) return setConfirming(true);
    startTransition(async () => {
      const result = await importTvList({ text, fallback, mode });
      setConfirming(false);
      if (!result.ok) return setStatus(`${en ? "Import failed: " : "导入失败："}${result.error}`);
      setStatus(
        en
          ? `Imported: added ${result.added} ${result.added === 1 ? "symbol" : "symbols"}. Daily bars are syncing in the background and will appear on the overview.`
          : `已导入：新增 ${result.added} 个标的。新标的正在后台拉取日线，总览上会陆续出现。`,
      );
      setText("");
    });
  };

  return (
    <div className={body}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="btn btn-secondary cursor-pointer">
          {en ? "Choose .txt file" : "选择 .txt 文件"}
          <input
            type="file"
            accept=".txt,text/plain"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setText(await file.text());
              setFallback(fileStem(file.name) || "TradingView");
              reset();
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-muted">{en ? "or paste contents below" : "或者把内容贴到下面"}</span>
      </div>
      <textarea
        className="input h-24 py-1.5 font-mono"
        placeholder={en ? "###US Stocks,NASDAQ:NVDA,AMEX:SPY,###Crypto,BINANCE:BTCUSDT" : "###美股,NASDAQ:NVDA,AMEX:SPY,###加密,BINANCE:BTCUSDT"}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          reset();
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="text-muted">{en ? "Group for symbols before first section" : "第一节之前的标的放进"}</span>
          <input className="input w-36" value={fallback} onChange={(e) => setFallback(e.target.value)} />
        </label>
        <div className="seg" role="group" aria-label={en ? "Import mode" : "导入方式"}>
          {(["merge", "replace"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                reset();
              }}
            >
              {m === "merge" ? (en ? "Merge" : "合并") : en ? "Replace" : "替换"}
            </button>
          ))}
        </div>
        <span className="text-muted">
          {mode === "merge"
            ? en
              ? "Add into matching groups or create new ones at the end; existing watched symbols stay untouched"
              : "加到同名分组，没有就在最后新建；已在自选的不动"
            : en
              ? "Replace the entire watchlist with the file; already-watched symbols keep their names and benchmarks"
              : "整个自选列表换成文件里的；已在自选的标的沿用原来的名字和基准"}
        </span>
      </div>

      {plan.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>{en ? "TradingView symbol" : "TradingView 代码"}</th>
                <th className={th}>{en ? "Key to write" : "写入的 key"}</th>
                <th className={th}>{en ? "Status" : "状态"}</th>
              </tr>
            </thead>
            {plan.map((g) => (
              <tbody key={g.name}>
                <tr>
                  <td colSpan={3} className={`${td} bg-bg font-medium`}>
                    {displayGroupName(g.name, locale)}
                    <span className="ml-2 font-normal text-muted">
                      {mode === "merge" ? (g.existing ? (en ? "Add to existing group" : "加到现有分组") : en ? "New group" : "新建分组") : ""}
                    </span>
                  </td>
                </tr>
                {g.rows.map((r, i) => (
                  <tr key={`${r.symbol}-${i}`} className={r.status === "new" ? "" : "text-muted"}>
                    <td className={`${td} font-mono`}>{r.symbol}</td>
                    <td className={`${td} font-mono`}>{r.status === "duplicate" ? "—" : r.key}</td>
                    <td className={td}>
                      {r.status === "exists"
                        ? mode === "merge"
                          ? en
                            ? `Already in "${displayGroupName(r.group ?? "", "en")}"`
                            : `已在「${r.group}」`
                          : en
                            ? `Kept (was in "${displayGroupName(r.group ?? "", "en")}")`
                            : `沿用（原在「${r.group}」）`
                        : r.status === "duplicate"
                          ? en
                            ? `Duplicate, already in "${displayGroupName(r.group ?? "", "en")}"`
                            : `重复，已在「${r.group}」节`
                          : STATUS[locale][r.status]}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" disabled={!canWrite || pending || !plan.length || (mode === "merge" && !added)} onClick={submit}>
          {confirming
            ? en
              ? "Confirm replacing entire watchlist"
              : "确认替换整个自选列表"
            : mode === "merge"
              ? en
                ? `Import ${added} new ${added === 1 ? "symbol" : "symbols"}`
                : `导入 ${added} 个新标的`
              : en
                ? `Replace with ${added + kept} ${added + kept === 1 ? "symbol" : "symbols"}`
                : `替换为 ${added + kept} 个标的`}
        </button>
        {confirming && (
          <button type="button" className="btn" onClick={() => setConfirming(false)}>
            {en ? "Cancel" : "取消"}
          </button>
        )}
        {canWrite ? (
          <span className="text-muted">
            {pending
              ? en
                ? "Importing…"
                : "导入中…"
              : confirming
                ? en
                  ? "Existing groups will be replaced and symbols not in the file will be removed."
                  : "现有分组会被整个换掉，文件里没有的标的会从自选里移除。"
                : status}
          </span>
        ) : (
          <LoginHint />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------- watchlist out

export function TvExport({ text, count, skipped }: Pick<ExportResult, "text" | "count" | "skipped">) {
  const locale = useLocale();
  const en = locale === "en";
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "hebi8-watchlist.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className={body}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-secondary" disabled={!count} onClick={download}>
          {en ? "Download .txt" : "下载 .txt"}
        </button>
        <span className="text-muted">
          {en
            ? `${count} ${count === 1 ? "symbol" : "symbols"}${skipped.length ? `, ${skipped.length} skipped` : ""}`
            : `${count} 个标的${skipped.length ? `，跳过 ${skipped.length} 个` : ""}`}
        </span>
      </div>
      {skipped.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[11px] text-muted">
          {skipped.map((s) => (
            <li key={s.key}>
              <span className="font-mono">{s.key}</span>
              {en ? ` (${displayGroupName(s.group, "en")}): ` : `（${s.group}）：`}
              {s.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------- drawings

type Source = "layout" | "json";
const SKIP = "";
const NEW_GROUP = "TradingView";
/** The layout picker's entry for a link or id typed by hand (someone else's shared layout) */
const MANUAL = "";

const layoutLabel = (l: TvLayout, locale: Locale) =>
  [l.name || l.id, l.symbol, l.interval, l.modified ? fmtAgo(l.modified * 1000, locale === "en" ? "Modified" : "修改", locale) : ""].filter(Boolean).join(" · ");

const reasons = (skipped: Record<string, number>, locale: Locale) =>
  Object.entries(skipped)
    .map(([reason, n]) => `${reason} ×${n}`)
    .join(locale === "en" ? "; " : "；");

/** List the account's layouts and fetch one's drawings (or read pasted JSON), show what goes where, then append them. */
export function TvDrawingsImport({ groups, canWrite }: { groups: string[]; canWrite: boolean }) {
  const locale = useLocale();
  const en = locale === "en";
  const [source, setSource] = useState<Source>("layout");
  const [layouts, setLayouts] = useState<TvLayout[] | null>(null);
  const [chosen, setChosen] = useState(MANUAL);
  const [layout, setLayout] = useState("");
  const [sessionid, setSessionid] = useState("");
  const [sign, setSign] = useState("");
  const [json, setJson] = useState("");
  const [preview, setPreview] = useState<DrawingsPreview | null>(null);
  const [add, setAdd] = useState<Record<string, string>>({});
  const [done, setDone] = useState<DrawingsImported | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  /** A rejected request (over the size limit, the server gone) never reaches the action; shown here, not thrown at React. */
  const failure = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  const list = () =>
    startTransition(async () => {
      setError(null);
      let result;
      try {
        result = await listTvLayouts({ sessionid, sign });
      } catch (err) {
        return failure(err);
      }
      if (!result.ok) return setError(result.error);
      setLayouts(result.layouts);
      setChosen(result.layouts[0]?.id ?? MANUAL);
    });

  const target = chosen === MANUAL ? layout : chosen;

  const load = () =>
    startTransition(async () => {
      setError(null);
      setDone(null);
      let result;
      try {
        if (source === "layout") {
          // the cookies are not kept any longer than the request for the drawings
          setSessionid("");
          setSign("");
          result = await previewTvDrawings({ layout: target, sessionid, sign });
        } else result = await previewTvDrawings({ drawings: parseTvSources(json, locale) });
      } catch (err) {
        return failure(err);
      }
      if (!result.ok) {
        setPreview(null);
        return setError(result.error);
      }
      setPreview(result);
      setAdd({});
    });

  const commit = () =>
    startTransition(async () => {
      if (!preview) return;
      setError(null);
      let result;
      try {
        result = await importTvDrawings({ drawings: preview.drawings, add: Object.fromEntries(Object.entries(add).filter(([, g]) => g !== SKIP)) });
      } catch (err) {
        return failure(err);
      }
      if (!result.ok) return setError(result.error);
      setDone(result);
      setPreview(null);
    });

  const count = preview?.symbols.reduce((n, s) => n + (s.key || (add[s.sameAs ?? s.symbol] ?? SKIP) !== SKIP ? s.ready : 0), 0) ?? 0;
  const allGroupOptions = [...groups, ...(groups.includes(NEW_GROUP) ? [] : [NEW_GROUP])];

  return (
    <div className={body}>
      <div className="seg self-start" role="group" aria-label={en ? "Drawing source" : "画线从哪来"}>
        <button type="button" aria-pressed={source === "layout"} onClick={() => setSource("layout")}>
          {en ? "From layout" : "从布局取"}
        </button>
        <button type="button" aria-pressed={source === "json"} onClick={() => setSource("json")}>
          {en ? "Paste JSON" : "粘贴 JSON"}
        </button>
      </div>

      {source === "layout" ? (
        <div className="flex flex-col gap-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-muted">sessionid</span>
              <input className="input font-mono" type="password" autoComplete="off" value={sessionid} onChange={(e) => setSessionid(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted">sessionid_sign</span>
              <input className="input font-mono" type="password" autoComplete="off" value={sign} onChange={(e) => setSign(e.target.value)} />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-secondary" disabled={!canWrite || pending || !sessionid.trim() || !sign.trim()} onClick={list}>
              {en ? "Fetch layouts" : "获取布局"}
            </button>
            {!canWrite && <LoginHint />}
            {layouts && !layouts.length && <span className="text-muted">{en ? "No layouts found on this account" : "这个账号下没有布局"}</span>}
          </div>
          {layouts && layouts.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="text-muted">{en ? "Layout" : "布局"}</span>
              <select className="input" value={chosen} onChange={(e) => setChosen(e.target.value)}>
                {layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {layoutLabel(l, locale)}
                  </option>
                ))}
                <option value={MANUAL}>{en ? "Enter link or ID manually…" : "手填链接或 ID…"}</option>
              </select>
            </label>
          )}
          {chosen === MANUAL && (
            <label className="flex flex-col gap-1">
              <span className="text-muted">{en ? "Layout URL or ID" : "布局链接或 ID"}</span>
              <input className="input" placeholder="https://www.tradingview.com/chart/AbCd1234/" value={layout} onChange={(e) => setLayout(e.target.value)} />
            </label>
          )}
          {en ? (
            <ol className="list-decimal space-y-0.5 pl-5 text-[11px] leading-relaxed text-muted">
              <li>In a browser signed into tradingview.com, open DevTools → Application → Cookies → https://www.tradingview.com.</li>
              <li>Paste the values of sessionid and sessionid_sign above.</li>
              <li>Click &quot;Fetch layouts&quot; to list your layouts (most recently modified first), or choose &quot;Enter link or ID manually&quot; for a shared layout.</li>
              <li>Click &quot;Fetch drawings &amp; preview&quot; to load drawings from every chart in the layout (including _shared synced drawings) plus globally synced user drawings.</li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-0.5 pl-5 text-[11px] leading-relaxed text-muted">
              <li>在已登录 tradingview.com 的浏览器里打开开发者工具 → Application（应用）→ Cookies → https://www.tradingview.com。</li>
              <li>把 sessionid 和 sessionid_sign 两个 cookie 的值填到上面。</li>
              <li>点「获取布局」，列出这个账号的所有布局，最近修改的在前；别人分享的布局选「手填链接或 ID」。</li>
              <li>点「取画线并预览」：取这个布局里所有图表的画线（含开了同步画线的 _shared），以及在所有布局间全局同步的画线。</li>
            </ol>
          )}
          <p className="text-[11px] leading-relaxed text-muted">
            {en
              ? "Cookies are sent only to this server and forwarded to tradingview.com. They are never saved or logged, and are cleared from the inputs as soon as drawings are fetched."
              : "cookie 只随请求发到本服务器，再由服务器发给 tradingview.com，不保存、不写日志，取画线时就从这里清掉。"}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <textarea className="input h-28 py-1.5 font-mono" placeholder='{"success":true,"payload":{"sources":{…}}}' value={json} onChange={(e) => setJson(e.target.value)} />
          <p className="text-[11px] leading-relaxed text-muted">
            {en ? (
              <>
                Open the layout on TradingView, search <code>sources</code> in the DevTools Network tab, and find requests to charts-storage.tradingview.com (one per symbol: get/layout/…/sources for layout drawings, get/user/sources for global sync). Paste the full Response body (or just the sources object / array of drawings). Import multiple symbols one by one; duplicates are skipped automatically.
              </>
            ) : (
              <>
                在 TradingView 打开那个布局，开发者工具的 Network（网络）面板里搜 <code>sources</code>，找到 charts-storage.tradingview.com 的请求（每个标的一个：布局里的是 get/layout/…/sources，全局同步的是 get/user/sources）。
                把 Response（响应）整段复制过来；只复制里面的 sources 对象或画线数组也行。多个标的就分几次导入，重复的不会多出来。
              </>
            )}
          </p>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="button" className="btn btn-secondary" disabled={!canWrite || pending || (source === "layout" ? !target.trim() || !sessionid.trim() || !sign.trim() : !json.trim())} onClick={load}>
          {source === "layout" ? (en ? "Fetch drawings & preview" : "取画线并预览") : en ? "Preview" : "预览"}
        </button>
        {!canWrite && source === "json" && <LoginHint />}
        <span className="text-muted">{pending ? (en ? "Working…" : "处理中…") : error && <span className="text-down">{error}</span>}</span>
      </div>

      {preview && (
        <>
          {preview.origins && (
            <p className="text-[11px] text-muted">
              {en ? "Fetched: " : "取到："}
              {preview.origins
                .map((o) =>
                  en
                    ? `${o.source === "user" ? "Global sync" : o.chartId === "_shared" ? "Layout (_shared)" : `Layout chart ${o.chartId}`}: ${o.count}${o.count === o.expected ? "" : ` (TradingView reported ${o.expected})`}`
                    : `${o.source === "user" ? "全局同步" : o.chartId === "_shared" ? "布局（同步画线 _shared）" : `布局图表 ${o.chartId}`} ${o.count} 条${o.count === o.expected ? "" : `（TradingView 记的是 ${o.expected} 条）`}`,
                )
                .join(en ? ", " : "，")}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>{en ? "TradingView symbol" : "TradingView 代码"}</th>
                  <th className={th}>{en ? "Watchlist match" : "自选里的标的"}</th>
                  <th className={`${th} text-right`}>{en ? "Ready" : "可导入"}</th>
                  <th className={`${th} text-right`}>{en ? "Already imported" : "已导入过"}</th>
                  <th className={th}>{en ? "Skipped" : "跳过"}</th>
                </tr>
              </thead>
              <tbody>
                {preview.symbols.map((s) => (
                  <tr key={s.symbol}>
                    <td className={`${td} font-mono`}>{s.symbol}</td>
                    <td className={td}>
                      {s.expression ? (
                        <span className="text-muted">{en ? "Expression, skipped" : "表达式，跳过"}</span>
                      ) : s.sameAs ? (
                        <span className="text-muted">{en ? `Same as ${s.sameAs}` : `同 ${s.sameAs}`}</span>
                      ) : s.key ? (
                        <Link href={chartHref(s.key)} className="font-mono hover:underline">
                          {s.key}
                        </Link>
                      ) : (
                        <label className="flex items-center gap-1.5">
                          <span className="whitespace-nowrap text-muted">{en ? "Not watched" : "不在自选"}</span>
                          <select className="input" value={add[s.symbol] ?? SKIP} onChange={(e) => setAdd((a) => ({ ...a, [s.symbol]: e.target.value }))}>
                            <option value={SKIP}>{en ? "Skip" : "跳过"}</option>
                            {allGroupOptions.map((g) => (
                              <option key={g} value={g}>
                                {en
                                  ? `Add to "${groupChoiceLabel(g, groups, "en")}"${groups.includes(g) ? "" : " (new group)"}`
                                  : `加入「${g}」${groups.includes(g) ? "" : "（新分组）"}`}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </td>
                    <td className={`${td} tabular text-right`}>{s.ready}</td>
                    <td className={`${td} tabular text-right text-muted`}>{s.already || ""}</td>
                    <td className={`${td} text-[11px] text-muted`}>{reasons(s.skipped, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-primary" disabled={!canWrite || pending || !count} onClick={commit}>
              {en ? `Import ${count} ${count === 1 ? "drawing" : "drawings"}` : `导入 ${count} 条画线`}
            </button>
            <span className="text-[11px] text-muted">
              {en ? "Newly added symbols fetch daily bars first so drawings snap cleanly to their bars." : "加入自选的标的先拉一次日线，再按它的 K 线对齐画线。"}
            </span>
          </div>
        </>
      )}

      {done && (
        <div className="flex flex-col gap-1">
          <p>
            {(() => {
              const total = done.symbols.reduce((n, s) => n + s.imported, 0);
              const prev = done.symbols.reduce((n, s) => n + s.already, 0);
              return en
                ? `Imported ${total} ${total === 1 ? "drawing" : "drawings"}${prev ? `, ${prev} already imported earlier` : ""}.`
                : `已导入 ${total} 条画线${prev ? `，${prev} 条以前导入过` : ""}。`;
            })()}
          </p>
          <ul className="flex flex-col gap-0.5 text-[11px] text-muted">
            {done.symbols.map((s) => (
              <li key={s.symbol}>
                <Link href={chartHref(s.key)} className="font-mono text-fg hover:underline">
                  {s.key}
                </Link>
                {en
                  ? `: ${s.imported}${s.already ? `, ${s.already} already imported` : ""}${Object.keys(s.skipped).length ? `; skipped ${reasons(s.skipped, "en")}` : ""}`
                  : `：${s.imported} 条${s.already ? `，以前导入过 ${s.already} 条` : ""}${Object.keys(s.skipped).length ? `；跳过 ${reasons(s.skipped, "zh")}` : ""}`}
              </li>
            ))}
            {done.failed.map((f) => (
              <li key={f.symbol} className="text-down">
                {en ? `Failed to add ${f.symbol} to watchlist: ${f.error}` : `${f.symbol} 没能加入自选：${f.error}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
