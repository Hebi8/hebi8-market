import type { ColumnFormat } from "./columns";
import type { Locale } from "./i18n";
import type { QuoteSession } from "./sources/types";
import { pricePrecision } from "./stats";

export function fmtPrice(value: number, precision = pricePrecision(value)): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: precision, maximumFractionDigits: precision });
}

export function fmtPct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const pct = value * 100;
  return `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct).toFixed(digits)}%`;
}

const ZERO_FMT = /^0(?:\.0+)?$/;
const COMPACT_AT = 1e9;

/**
 * Format a custom overview formula column's latest value (`pct` expects percentage points, e.g. `roc()`).
 * Formats `Math.abs(value)` before adding the sign so positive/negative half-steps stay symmetric
 * and huge finite values stay compact.
 */
export function fmtColumnValue(value: number | null | undefined, format: ColumnFormat): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (format === "pct") {
    const body = abs >= COMPACT_AT ? abs.toExponential(2) : abs.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const sign = ZERO_FMT.test(body) ? "" : value > 0 ? "+" : "−";
    return `${sign}${body}%`;
  }
  if (format === "ratio") {
    const digits = abs >= 100 ? 1 : 2;
    const body = abs >= COMPACT_AT ? abs.toExponential(2) : abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const sign = ZERO_FMT.test(body) || value >= 0 ? "" : "−";
    return `${sign}${body}x`;
  }
  const digits = abs >= 10000 ? 0 : abs >= 1000 ? 1 : abs === 0 || abs >= 0.01 ? 2 : 4;
  const body = abs >= COMPACT_AT ? abs.toExponential(2) : abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const sign = ZERO_FMT.test(body) || value >= 0 ? "" : "−";
  return `${sign}${body}`;
}

/** Text color for a formatted overview column value: signed up/down for non-zero pct, neutral otherwise. */
export function columnColor(value: number | null | undefined, format: ColumnFormat): string {
  if (value == null || !Number.isFinite(value)) return "text-muted";
  if (format !== "pct") return "text-fg";
  if (fmtColumnValue(value, "pct") === "0.0%") return "text-muted";
  return changeColor(value);
}

export function fmtDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

/** Relative timestamp with an optional action label (empty for just "3m ago" / "3 分钟前"). */
export function fmtAgo(ms: number | null, what?: string, locale: Locale = "zh"): string {
  const action = what ?? (locale === "en" ? "synced" : "同步");
  if (locale === "en") {
    if (!ms) return action ? `never ${action}` : "never";
    const minutes = Math.round((Date.now() - ms) / 60000);
    const hours = Math.round(minutes / 60);
    const rel = minutes < 1 ? "just now" : minutes < 60 ? `${minutes}m ago` : hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
    return action ? `${action} ${rel}` : rel;
  }
  if (!ms) return `从未${action}`;
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 1) return `刚刚${action}`;
  if (minutes < 60) return `${minutes} 分钟前${action}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} 小时前${action}`;
  return `${Math.round(hours / 24)} 天前${action}`;
}

/** A quote's session, in the chart's status strip and next to the overview's price */
export const SESSION_LABELS: Record<QuoteSession, string> = { open: "盘中", pre: "盘前", post: "盘后", closed: "休市", always: "24h" };

const SESSION_LABELS_EN: Record<QuoteSession, string> = { open: "Open", pre: "Pre", post: "Post", closed: "Closed", always: "24h" };

export function sessionLabel(session: QuoteSession, locale: Locale = "zh"): string {
  return locale === "en" ? SESSION_LABELS_EN[session] : SESSION_LABELS[session];
}

/** Tailwind text color for a signed change. */
export function changeColor(value: number | null | undefined): string {
  if (value == null || value === 0) return "text-muted";
  return value > 0 ? "text-up" : "text-down";
}
