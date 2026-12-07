/**
 * UI locale foundation (zh / en): cookie name, Accept-Language resolution, and display mappings
 * for built-in default group names. Pure and browser-safe; server request reading lives in
 * `src/lib/i18n-server.ts`.
 */

export type Locale = "zh" | "en";

export const DEFAULT_LOCALE: Locale = "zh";
export const LOCALE_COOKIE = "hebi8m_locale";

/** Valid cookie value, else null. */
export function parseLocale(value: string | null | undefined): Locale | null {
  if (value === "zh" || value === "en") return value;
  return null;
}

const LANG_TAG = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/;
const Q_VALUE = /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/;

interface LangEntry {
  tag: string;
  q: number;
  order: number;
}

function parseAcceptLanguage(header: string): LangEntry[] {
  const entries: LangEntry[] = [];
  const parts = header.split(",");
  for (let order = 0; order < parts.length; order++) {
    const segments = parts[order].split(";").map((s) => s.trim());
    const rawTag = segments[0]?.toLowerCase().replace(/_/g, "-") ?? "";
    if (!rawTag || rawTag === "*" || !LANG_TAG.test(rawTag)) continue;
    let q = 1;
    let valid = true;
    for (let i = 1; i < segments.length; i++) {
      const param = segments[i];
      if (!param) continue;
      const eq = param.indexOf("=");
      if (eq < 0) continue;
      if (param.slice(0, eq).trim().toLowerCase() !== "q") continue;
      const rawQ = param.slice(eq + 1).trim();
      if (!Q_VALUE.test(rawQ)) {
        valid = false;
        break;
      }
      q = Number(rawQ);
      break;
    }
    if (!valid || q <= 0) continue;
    entries.push({ tag: rawTag, q, order });
  }
  entries.sort((a, b) => b.q - a.q || a.order - b.order);
  return entries;
}

/**
 * Pick the UI locale from the preference cookie first, then Accept-Language by descending quality
 * weight (preserving order on ties, ignoring q=0). Missing or empty headers default to Chinese;
 * any valid non-Chinese language header without a higher-priority zh* entry resolves to English.
 */
export function resolveLocale(cookieValue: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  const fromCookie = parseLocale(cookieValue);
  if (fromCookie) return fromCookie;
  if (!acceptLanguage || !acceptLanguage.trim()) return DEFAULT_LOCALE;
  const entries = parseAcceptLanguage(acceptLanguage);
  if (entries.length === 0) return DEFAULT_LOCALE;
  for (const { tag } of entries) {
    if (tag === "zh" || tag.startsWith("zh-")) return "zh";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return "en";
}

/** Resolve locale from a NextRequest-like object (cookie first, then Accept-Language). */
export function localeFromRequest(req: {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
}): Locale {
  return resolveLocale(req.cookies.get(LOCALE_COOKIE)?.value, req.headers.get("accept-language"));
}

/** Built-in default group names as displayed in English; raw yaml group names are never mutated. */
const DEFAULT_GROUP_NAMES_EN: Record<string, string> = {
  美股: "US Stocks",
  宏观: "Macro",
  加密: "Crypto",
  "港 A": "HK & CN",
  比价: "Spreads",
  数据: "Datasets",
};

/** Display name of a watchlist group for UI rendering; custom group names stay untouched. */
export function displayGroupName(name: string, locale: Locale = DEFAULT_LOCALE): string {
  return locale === "en" && Object.hasOwn(DEFAULT_GROUP_NAMES_EN, name) ? DEFAULT_GROUP_NAMES_EN[name] : name;
}

/**
 * Label a group inside a chooser (move menu, search group chips): when two groups in the same
 * watchlist render to the same English display name (e.g. built-in `宏观` and custom `Macro`),
 * append the raw yaml name on the translated entry so both remain distinguishable.
 */
export function groupChoiceLabel(name: string, allGroups: readonly string[], locale: Locale = DEFAULT_LOCALE): string {
  const shown = displayGroupName(name, locale);
  if (locale !== "en") return shown;
  const dup = allGroups.filter((g) => displayGroupName(g, "en") === shown).length > 1;
  if (!dup) return shown;
  return shown === name ? shown : `${shown} (${name})`;
}
