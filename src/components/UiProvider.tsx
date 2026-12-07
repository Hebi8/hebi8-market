"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addSymbol, editWatchlist } from "@/app/actions";
import { LOCALE_COOKIE, displayGroupName, type Locale } from "@/lib/i18n";
import type { SearchContext } from "@/lib/search";
import { wellKnown } from "@/lib/wellknown";
import { IconHelp } from "./chart-icons";
import { AccountPanel } from "./AccountPanel";
import { startWebLogin } from "./GitHubLogin";
import { Guide } from "./Guide";
import { HelpPanel, type HelpTab } from "./HelpPanel";
import { SymbolSearch, type PickDetail } from "./SymbolSearch";
import { useScrollLock } from "./use-scroll-lock";

/** The global search either opens what is chosen, or (the watchlist's「+」) adds it. */
export type GlobalSearchMode = "navigate" | "add";

export interface ToastOptions {
  action?: { label: string; onClick: () => void };
  kind?: "info" | "error";
  /** ms; defaults to 6s, 8s with an action or link */
  duration?: number;
  /** The message is a link (opens in a new tab), e.g. to the issue just created */
  href?: string;
}

interface UiValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  searchCtx: SearchContext;
  openSearch: (query?: string, mode?: GlobalSearchMode) => void;
  toast: (message: string, opts?: ToastOptions) => void;
  /** Open the help drawer, on a given tab or the last one used */
  openHelp: (tab?: HelpTab) => void;
  /** Sign in: off to github.com where this origin has the web login, else the account drawer's device flow, started right away */
  login: () => void;
  /** Notifications: the account drawer (the only place channels are set) */
  openNotify: () => void;
  /** Sign in on another device: the account drawer, with the one-time link made right away */
  openDevice: () => void;
  /** The three-step how-to (opens by itself on the first visit to the overview) */
  openGuide: () => void;
}

const UiContext = createContext<UiValue | null>(null);

export function useUi(): UiValue {
  const value = useContext(UiContext);
  if (!value) throw new Error("useUi outside UiProvider");
  return value;
}

export function useLocale(): Locale {
  return useUi().locale;
}

const GUIDE_SEEN = "hebi8m:guide-seen";

/** How the web login ended (`?login=`, set by `/api/github/callback`). */
const LOGIN_NOTICES: Record<Locale, Record<string, { message: string; error?: boolean }>> = {
  zh: {
    ok: { message: "已登录" },
    denied: { message: "你在 GitHub 上取消了授权", error: true },
    state: { message: "登录没有完成：这次登录已过期，或不是从这个浏览器发起的，请再试一次", error: true },
    failed: { message: "登录失败：GitHub 没有给出登录凭据，请再试一次", error: true },
    unavailable: { message: "这个地址不能跳转到 GitHub 登录，请再点一次「登录」", error: true },
  },
  en: {
    ok: { message: "Signed in" },
    denied: { message: "GitHub authorization was canceled", error: true },
    state: { message: "Sign-in did not complete: the request expired or started in another browser. Please try again", error: true },
    failed: { message: "Sign-in failed: GitHub did not return credentials. Please try again", error: true },
    unavailable: { message: "Web sign-in is unavailable on this host. Click Sign in again to use device login", error: true },
  },
};

/** This browser has seen the how-to once (closed it, or logged in from it). */
export function guideSeen(): boolean {
  try {
    return window.localStorage.getItem(GUIDE_SEEN) !== null;
  } catch {
    return true;
  }
}

export const chartHref = (key: string) => `/chart/${encodeURIComponent(key)}`;

/** Focus is in something that takes typing, so global single-key shortcuts must stay quiet. */
export function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !("tagName" in el)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

interface Toast extends ToastOptions {
  id: number;
  message: string;
}

/** Global search overlay, help drawer, toasts and the keyboard shortcuts that open them. */
export function UiProvider({
  locale,
  ctx,
  readOnly,
  webLogin,
  children,
}: {
  locale: Locale;
  ctx: SearchContext;
  readOnly: boolean;
  /** This origin has the web login (worked out by the server from the request) */
  webLogin: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState<{ query: string; mode: GlobalSearchMode; seq: number } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState<{ tab: HelpTab | null; notice: string | null; seq: number } | null>(null);
  const [account, setAccount] = useState<{ start: "login" | "device" | null; seq: number } | null>(null);
  const [guide, setGuide] = useState(false);
  const seq = useRef(0);

  const setLocale = useCallback(
    (next: Locale) => {
      if (next === locale) return;
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = next === "en" ? "en" : "zh-CN";
      router.refresh();
    },
    [locale, router],
  );

  const toast = useCallback((message: string, opts: ToastOptions = {}) => {
    const id = ++seq.current;
    setToasts((list) => [...list.slice(-2), { id, message, ...opts }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), opts.duration ?? (opts.action || opts.href ? 8000 : 6000));
  }, []);

  const openSearch = useCallback((query = "", mode: GlobalSearchMode = "navigate") => {
    setError(null);
    setSearch({ query, mode, seq: ++seq.current });
  }, []);
  const closeSearch = useCallback(() => setSearch(null), []);
  useScrollLock(Boolean(search));

  const openHelp = useCallback((tab?: HelpTab, notice: string | null = null) => {
    setSearch(null);
    setAccount(null);
    setHelp({ tab: tab ?? null, notice, seq: ++seq.current });
  }, []);
  const closeHelp = useCallback(() => setHelp(null), []);
  const openAccount = useCallback((start: "login" | "device" | null) => {
    setSearch(null);
    setHelp(null);
    setAccount({ start, seq: ++seq.current });
  }, []);
  const login = useCallback(() => {
    if (webLogin) startWebLogin();
    else openAccount("login");
  }, [webLogin, openAccount]);
  const openNotify = useCallback(() => openAccount(null), [openAccount]);
  const openDevice = useCallback(() => openAccount("device"), [openAccount]);
  const closeAccount = useCallback(() => setAccount(null), []);
  const openGuide = useCallback(() => {
    setSearch(null);
    setHelp(null);
    setAccount(null);
    setGuide(true);
  }, []);
  const closeGuide = useCallback(() => {
    try {
      window.localStorage.setItem(GUIDE_SEEN, "1");
    } catch {
      // storage disabled: it opens again next time
    }
    setGuide(false);
  }, []);
  // leaving the page (a row behind the guide, search, back) dismisses the guide like closing it
  const guidePath = useRef(pathname);
  useEffect(() => {
    if (guidePath.current === pathname) return;
    guidePath.current = pathname;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the route, which lives outside React state
    if (guide) closeGuide();
  }, [pathname, guide, closeGuide]);

  // `?help=feedback|project` opens the drawer (a link to the feedback form) and `?login=` says how
  // the web login ended; both then leave the URL
  useEffect(() => {
    const url = new URL(window.location.href);
    const tab = url.searchParams.get("help");
    const notice = LOGIN_NOTICES[locale][url.searchParams.get("login") ?? ""];
    const help = tab === "feedback" || tab === "project";
    if (!help && !notice) return;
    if (help) url.searchParams.delete("help");
    if (notice) url.searchParams.delete("login");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the query only exists in the browser URL
    if (help) openHelp(tab);
    if (notice) toast(notice.message, notice.error ? { kind: "error" } : undefined);
  }, [pathname, locale, openHelp, toast]);

  // `/` or Ctrl/Cmd+K anywhere; on a chart, any letter or digit starts a search with it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditable(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "?" && !mod && !e.altKey) {
        e.preventDefault();
        setHelp((h) => (h ? null : { tab: null, notice: null, seq: ++seq.current }));
        return;
      }
      if ((e.key === "k" && mod) || (e.key === "/" && !mod && !e.altKey)) {
        e.preventDefault();
        openSearch();
        return;
      }
      if (pathname.startsWith("/chart/") && !mod && !e.altKey && /^[a-zA-Z0-9]$/.test(e.key)) {
        e.preventDefault();
        openSearch(e.key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, openSearch]);

  /** Opening never adds (TradingView): a symbol nobody has gets its bars fetched by the chart page. */
  const onPick = async (d: PickDetail) => {
    if (d.action !== "add") {
      closeSearch();
      router.push(chartHref(d.key));
      return;
    }
    // adding keeps the search open for the next one, like TradingView's add-symbol dialog
    setBusy(true);
    setError(null);
    // Built-in dictionary symbols keep their canonical yaml name via addSymbol's fallback rather than writing a localized UI name
    const saveName = wellKnown(d.key) ? undefined : d.name !== d.key ? d.name : undefined;
    const result = await addSymbol({ key: d.key, group: d.group, name: saveName, alias: d.query });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const groupShown = displayGroupName(d.group, locale);
    toast(locale === "en" ? `Added ${d.name} to "${groupShown}"` : `已把 ${d.name} 加入「${d.group}」`, {
      action: {
        label: locale === "en" ? "Undo" : "撤销",
        onClick: () => {
          void editWatchlist({ type: "removeSymbol", key: d.key }).then((r) => {
            if (r.ok) toast(locale === "en" ? `Removed ${d.name}` : `已移除 ${d.name}`);
            else toast(r.error, { kind: "error" });
          });
        },
      },
    });
  };

  const value = useMemo<UiValue>(
    () => ({ locale, setLocale, searchCtx: ctx, openSearch, toast, openHelp: (tab?: HelpTab) => openHelp(tab), login, openNotify, openDevice, openGuide }),
    [locale, setLocale, ctx, openSearch, toast, openHelp, login, openNotify, openDevice, openGuide],
  );

  return (
    <UiContext.Provider value={value}>
      {children}
      {search && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-3 pt-[12vh] [@media(max-height:500px)]:pt-2" onMouseDown={closeSearch}>
          <div
            className="w-full max-w-[600px] overflow-hidden rounded-lg border border-line bg-card shadow-xl"
            onMouseDown={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={locale === "en" ? "Search symbols" : "搜索标的"}
          >
            <SymbolSearch key={search.seq} mode={search.mode} ctx={ctx} readOnly={readOnly} initialQuery={search.query} busy={busy} error={error} onPick={(d) => void onPick(d)} onClose={closeSearch} />
          </div>
        </div>
      )}
      {guide && (
        <Guide
          visitor={readOnly}
          onClose={closeGuide}
          onLogin={() => {
            closeGuide();
            login();
          }}
        />
      )}
      {help && <HelpPanel key={help.seq} tab={help.tab} notice={help.notice} onClose={closeHelp} toast={toast} />}
      {account && <AccountPanel key={account.seq} autoLogin={account.start === "login"} autoDevice={account.start === "device"} onClose={closeAccount} toast={toast} />}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-3">
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex items-center gap-3 rounded-md px-3 py-2 text-xs shadow-lg ${t.kind === "error" ? "bg-down text-white" : "bg-fg text-bg"}`}
            >
              {t.href ? (
                <a href={t.href} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                  {t.message}
                </a>
              ) : (
                <span>{t.message}</span>
              )}
              {t.action && (
                <button
                  onClick={() => {
                    t.action?.onClick();
                    setToasts((list) => list.filter((x) => x.id !== t.id));
                  }}
                  className="rounded px-1.5 py-0.5 font-medium underline-offset-2 hover:underline"
                >
                  {t.action.label}
                </button>
              )}
              <button onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))} className="opacity-70 hover:opacity-100" aria-label={locale === "en" ? "Close" : "关闭"}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </UiContext.Provider>
  );
}

/** The header's search box: looks like an input on desktop, compact icon on narrow phones. */
export function SearchTrigger() {
  const { locale, openSearch } = useUi();
  return (
    <button
      type="button"
      onClick={() => openSearch()}
      className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded border border-line bg-bg text-xs text-muted hover:border-muted sm:w-full sm:max-w-[320px] sm:shrink sm:justify-start sm:gap-2 sm:px-2 sm:text-left"
      aria-label={locale === "en" ? "Search symbols (shortcut /)" : "搜索标的，快捷键 /"}
      title={locale === "en" ? "Search symbols · /" : "搜索标的 · /"}
    >
      <span aria-hidden>⌕</span>
      <span className="hidden flex-1 truncate sm:inline">{locale === "en" ? "Search · /" : "搜索标的 · 按 /"}</span>
    </button>
  );
}

/** Compact header toggle between Chinese and English UI. */
export function LocaleSwitcher() {
  const { locale, setLocale } = useUi();
  const next: Locale = locale === "zh" ? "en" : "zh";
  const label = locale === "zh" ? "Switch to English" : "切换到中文";
  return (
    <button
      type="button"
      onClick={() => setLocale(next)}
      className="flex h-[26px] shrink-0 items-center justify-center rounded px-1 font-mono text-[11px] text-muted hover:bg-fg/[0.07] hover:text-fg sm:px-1.5"
      aria-label={label}
      title={label}
    >
      {locale === "zh" ? (
        "EN"
      ) : (
        <>
          <span className="sm:hidden">中</span>
          <span className="hidden sm:inline">中文</span>
        </>
      )}
    </button>
  );
}

/** The header's round "?" button: help, shortcuts and feedback. */
export function HelpButton() {
  const { locale, openHelp } = useUi();
  return (
    <button
      type="button"
      onClick={() => openHelp()}
      className="flex h-[26px] w-[22px] shrink-0 items-center justify-center rounded-full text-muted hover:bg-fg/[0.07] hover:text-fg sm:w-[26px]"
      aria-label={locale === "en" ? "Help & feedback (shortcut ?)" : "帮助与反馈，快捷键 ?"}
      title={locale === "en" ? "Help & feedback · ?" : "帮助与反馈 · ?"}
    >
      <IconHelp size={18} />
    </button>
  );
}

/** Sign-in button anywhere (notes, review): the web login, or the account drawer's device flow. */
export function LoginButton() {
  const { locale, login } = useUi();
  return (
    <button type="button" onClick={login} className="btn btn-secondary">
      {locale === "en" ? "Sign in" : "登录"}
    </button>
  );
}

/** The header's identity on a shared instance: Sign in, or the avatar and login with a menu. */
export function Account({ user, enabled, owner = false }: { user: { login: string; avatarUrl: string } | null; enabled: boolean; owner?: boolean }) {
  const { locale, login, openNotify, openDevice } = useUi();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) {
    return enabled ? (
      <button type="button" onClick={login} className="btn max-sm:px-1.5 max-sm:text-[11px]">
        {locale === "en" ? "Sign in" : "登录"}
      </button>
    ) : null;
  }
  const logout = async () => {
    setOpen(false);
    await fetch("/api/github/logout", { method: "POST" }).catch(() => undefined);
    router.refresh();
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={user.login}
        className="btn gap-1.5"
        title={locale === "en" ? `Signed in as ${user.login}` : `已登录为 ${user.login}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, no optimisation wanted */}
        <img src={`${user.avatarUrl}${user.avatarUrl.includes("?") ? "&" : "?"}s=40`} alt="" width={18} height={18} className="rounded-full" />
        {/* narrow screens: the avatar alone, so the header never scrolls sideways */}
        <span className="hidden max-w-[10rem] truncate sm:inline">{user.login}</span>
      </button>
      {open && (
        <div role="menu" aria-label={locale === "en" ? "Account" : "账号"} className="menu mt-1">
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              openNotify();
            }}
            className="menu-item"
          >
            {locale === "en" ? "Notifications" : "通知设置"}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              openDevice();
            }}
            className="menu-item"
          >
            {locale === "en" ? "Sign in on another device" : "在其他设备上登录"}
          </button>
          {owner && (
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                router.push("/usage");
              }}
              className="menu-item"
            >
              {locale === "en" ? "Usage" : "使用情况"}
            </button>
          )}
          <button role="menuitem" onClick={() => void logout()} className="menu-item">
            {locale === "en" ? "Sign out" : "退出"}
          </button>
        </div>
      )}
    </div>
  );
}
