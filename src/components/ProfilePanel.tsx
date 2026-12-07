"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { translateProfile } from "@/app/actions";
import { fmtDate } from "@/lib/format";
import { linkHost } from "@/lib/links";
import { fmtAmount, fmtHours, valuation, type ProfileView, type ProfileWeight, type Translation } from "@/lib/profile";
import { kindLabel } from "@/lib/search";
import { IconClose } from "./chart-icons";
import { chartHref, useUi } from "./UiProvider";

const SOURCES = {
  zh: { yahoo: "Yahoo Finance", tv: "TradingView", binance: "Binance", data: "数据集" },
  en: { yahoo: "Yahoo Finance", tv: "TradingView", binance: "Binance", data: "Dataset" },
} as Record<"zh" | "en", Record<string, string>>;

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-3 py-2.5 last:border-b-0">
      <h3 className="mb-1.5 text-[11px] font-medium text-muted">{title}</h3>
      {children}
    </section>
  );
}

/** Label and value rows; a row without a value is not there at all. */
function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="truncate text-right tabular-nums" title={typeof value === "string" ? value : undefined}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A fund's holdings or sector split: name, a bar as wide as its share, the share. */
function Weights({ items, linked, openPrefix }: { items: ProfileWeight[]; linked: boolean; openPrefix: string }) {
  const max = Math.max(...items.map((i) => i.weight));
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={`${item.key ?? ""}${item.name}`} className="grid grid-cols-[minmax(0,1fr)_3rem_3.2rem] items-center gap-2">
          {linked && item.key ? (
            <Link href={chartHref(item.key)} className="truncate hover:text-accent" title={`${openPrefix}${item.name}`}>
              {item.name}
            </Link>
          ) : (
            <span className="truncate" title={item.name}>
              {item.name}
            </span>
          )}
          <span className="h-1 rounded-full bg-fg/10">
            <span className="block h-full rounded-full bg-accent/60" style={{ width: `${(item.weight / max) * 100}%` }} />
          </span>
          <span className="text-right text-muted tabular-nums">{pct(item.weight)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The description as the source wrote it, and in Simplified Chinese once someone asked for it
 * in Chinese UI. In English UI, the original description is shown directly and the Simplified
 * Chinese translation control is hidden.
 */
function Description({ symbolKey, view, canAsk }: { symbolKey: string; view: ProfileView; canAsk: boolean }) {
  const { locale, toast } = useUi();
  const en = locale === "en";
  const [made, setMade] = useState<Translation | null>(null);
  const [original, setOriginal] = useState(false);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const [pending, start] = useTransition();
  const description = view.profile!.description!;
  // English UI shows the original description directly and hides the zh-CN translation button/toggle
  const translation = en ? null : (view.translation ?? (made?.source === description ? made.text : null));
  const text = translation && !original ? translation : description;
  // Show more only when the six lines cut something off, at whatever width the panel has
  const measure = useCallback(
    (el: HTMLParagraphElement | null) => {
      if (!el || open) return;
      const observer = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
      observer.observe(el);
      return () => observer.disconnect();
    },
    // measured again when the other text is shown
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, text],
  );
  // another text is folded again, so that whether it needs Show more is measured anew
  const translate = () =>
    start(async () => {
      const result = await translateProfile(symbolKey);
      if (!result.ok) return toast(`翻译失败：${result.error}`, { kind: "error" });
      setMade({ source: result.source, text: result.text });
      setOpen(false);
    });
  const flip = () => {
    setOriginal(!original);
    setOpen(false);
  };
  return (
    <Section title={en ? "About" : "简介"}>
      <p ref={measure} className={`leading-5 whitespace-pre-line ${open ? "" : "line-clamp-6"}`}>
        {text}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1 empty:hidden">
        {(open || long) && (
          <button type="button" className="btn h-6 px-1.5" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? (en ? "Show less" : "收起") : en ? "Show more" : "显示更多"}
          </button>
        )}
        {!en &&
          (translation ? (
            <button type="button" className="btn h-6 px-1.5" onClick={flip}>
              {original ? "显示译文" : "显示原文"}
            </button>
          ) : (
            canAsk &&
            view.translatable && (
              <button type="button" className="btn btn-secondary h-6 px-1.5" onClick={translate} disabled={pending} title="由模型翻译成简体中文，译文会保存下来，所有人都看得到">
                {pending ? "翻译中…" : "翻译"}
              </button>
            )
          ))}
      </div>
    </Section>
  );
}

/**
 * Symbol details panel: cached weekly profile, live-computed market cap / P/E / dividend yield,
 * links, and trading info. Synthetic symbols list their operand legs.
 */
export function ProfilePanel({
  symbolKey,
  name,
  ticker,
  view,
  price,
  readOnly,
  onClose,
  className = "",
}: {
  symbolKey: string;
  name: string;
  ticker: string;
  view: ProfileView;
  /** The latest price as traded (no dividend adjustment), the one market cap, P/E and yield are computed with */
  price: number | null;
  readOnly: boolean;
  onClose: () => void;
  className?: string;
}) {
  const { locale } = useUi();
  const en = locale === "en";
  // a symbol just added or opened gets its profile a moment after its bars (sync.ts): look again
  // twice, soon and once the slowest source has timed out, then leave it to the next visit
  const router = useRouter();
  useEffect(() => {
    if (!view.pending) return;
    const timers = [3_000, 25_000].map((ms) => setTimeout(() => router.refresh(), ms));
    return () => timers.forEach(clearTimeout);
  }, [view.pending, router]);

  const p = view.profile;
  const currency = view.currency ? ` ${view.currency}` : "";
  const { marketCap, pe, dividendYield } = valuation(p, price);
  const present = (rows: [string, ReactNode | null | undefined | false][]) => rows.filter((row): row is [string, ReactNode] => row[1] != null && row[1] !== false && row[1] !== "");

  const figures = present([
    [en ? "Market cap" : "市值", marketCap != null && `${fmtAmount(marketCap)}${currency}`],
    [en ? "P/E (TTM)" : "市盈率 (TTM)", pe != null && pe.toFixed(2)],
    [en ? "EPS (TTM)" : "每股收益 (TTM)", p?.eps != null && `${p.eps.toFixed(2)}${currency}`],
    [en ? "Dividend yield" : "股息收益率", dividendYield != null && pct(dividendYield)],
    [en ? "Next earnings" : "下一次财报", view.earningsDay != null && fmtDate(view.earningsDay)],
  ]);
  const company = present([
    [en ? "Sector" : "板块", p?.sector],
    [en ? "Industry" : "行业", p?.industry],
    [en ? "Country" : "国家/地区", p?.country],
    [en ? "Employees" : "员工", p?.employees?.toLocaleString("en-US")],
  ]);
  const fund = present([
    [en ? "Issuer" : "发行商", p?.issuer],
    [en ? "Category" : "类别", p?.category],
    [en ? "Expense ratio" : "费率", p?.expenseRatio != null && pct(p.expenseRatio)],
    [en ? "Net assets" : "资产管理规模", p?.netAssets != null && `${fmtAmount(p.netAssets)}${currency}`],
  ]);
  const trading = present([
    [en ? "Type" : "类型", view.kind && kindLabel(view.kind, locale)],
    [en ? "Exchange" : "交易所", view.exchange],
    [en ? "Currency" : "币种", view.currency],
    [en ? "Timezone" : "时区", view.timezone],
    [en ? "Trading hours" : "交易时段", view.hours && fmtHours(view.hours, locale)],
    [en ? "Source" : "数据源", SOURCES[locale][view.source]],
  ]);
  const openPrefix = en ? "Open " : "打开 ";

  return (
    <aside className={`flex flex-col bg-card text-xs ${className}`} aria-label={en ? "Symbol details" : "商品详情"}>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line pr-1 pl-3">
        <span className="flex-1 font-medium">{en ? "Symbol details" : "商品详情"}</span>
        <button type="button" onClick={onClose} className="tb-btn h-7 min-w-7" title={en ? "Close" : "收起"} aria-label={en ? "Close symbol details" : "收起商品详情"}>
          <IconClose size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-line px-3 py-2.5">
          <div className="text-[13px] leading-5 font-medium">{name}</div>
          <div className="truncate text-[11px] text-muted">{[ticker, view.exchange, view.currency].filter(Boolean).join(" · ")}</div>
        </div>
        {view.legs && (
          <Section title={en ? "Synthetic symbol" : "合成标的"}>
            <p className="mb-1.5 leading-5 text-muted">
              {en ? "Computed on demand from the symbols below; no separate profile." : "由下面的标的按需计算，没有自己的资料。"}
            </p>
            <ul className="space-y-1">
              {view.legs.map((leg) => (
                <li key={leg.key} className="flex items-baseline gap-2">
                  <Link href={chartHref(leg.key)} className="min-w-0 flex-1 truncate hover:text-accent" title={`${openPrefix}${leg.name}`}>
                    {leg.name}
                  </Link>
                  <span className="shrink-0 font-mono text-[11px] text-muted">{leg.key}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {p?.description && <Description key={symbolKey} symbolKey={symbolKey} view={view} canAsk={!readOnly} />}
        {figures.length > 0 && (
          <Section title={en ? "Key stats" : "关键数据"}>
            <Rows rows={figures} />
          </Section>
        )}
        {company.length > 0 && (
          <Section title={en ? "Company" : "公司"}>
            <Rows rows={company} />
          </Section>
        )}
        {fund.length > 0 && (
          <Section title={en ? "Fund" : "基金"}>
            <Rows rows={fund} />
          </Section>
        )}
        {p?.holdings && (
          <Section title={en ? "Top 10 holdings" : "前十大持仓"}>
            <Weights items={p.holdings} linked openPrefix={openPrefix} />
          </Section>
        )}
        {p?.sectors && (
          <Section title={en ? "Sector breakdown" : "行业分布"}>
            <Weights items={p.sectors} linked={false} openPrefix={openPrefix} />
          </Section>
        )}
        {view.links.length > 0 && (
          <Section title={en ? "Links" : "相关链接"}>
            <ul className="space-y-1">
              {view.links.map((link) => (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noopener noreferrer" className="group flex items-baseline gap-3" title={link.url}>
                    <span className="min-w-0 flex-1 truncate group-hover:text-accent">{link.label}</span>
                    <span className="max-w-[45%] shrink-0 truncate text-[11px] text-muted">{linkHost(link.url)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {trading.length > 0 && (
          <Section title={en ? "Trading info" : "交易信息"}>
            <Rows rows={trading} />
          </Section>
        )}
        {/* a symbol whose source has nothing to say about it (an index, a commodity) has no facts to date */}
        {view.fetchedAt != null && p && Object.keys(p).length > 0 ? (
          <p className="px-3 py-2.5 text-[11px] leading-4 text-muted">
            {/* a dataset's profile is its manifest, read with every sync */}
            {en ? (
              <>
                Updated {fmtDate(view.fetchedAt / 1000)}, {view.source === "data" ? "synced with dataset" : "refreshed weekly"}
                {(marketCap ?? pe ?? dividendYield) != null && "; market cap, P/E, and yield use the latest price"}.
              </>
            ) : (
              <>
                资料更新于 {fmtDate(view.fetchedAt / 1000)}，{view.source === "data" ? "随数据集每次同步更新" : "每周刷新"}
                {(marketCap ?? pe ?? dividendYield) != null && "；市值、市盈率和股息收益率按最新价计算"}。
              </>
            )}
          </p>
        ) : (
          view.pending && (
            <p className="px-3 py-2.5 text-[11px] text-muted">
              {en ? "Profile not fetched yet; will populate after the next sync." : "资料还没有取到，下次同步后补上。"}
            </p>
          )
        )}
      </div>
    </aside>
  );
}
