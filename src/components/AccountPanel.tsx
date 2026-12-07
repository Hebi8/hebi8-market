"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/copy-text";
import type { BotSummary, ChannelSummary } from "@/lib/notify";
import { IconExternal } from "./chart-icons";
import { Drawer, Row, Section, errorText, request, useHelpInfo } from "./Drawer";
import { AccountBlock } from "./GitHubLogin";
import { PushSettings } from "./PushSettings";
import { useLocale, type ToastOptions } from "./UiProvider";

/**
 * 登录 and 通知设置 (design §2.5), the one place for both: the header's 登录 and the account
 * menu's 通知设置 and 在其他设备上登录 open it. Logged out it is the GitHub login (the device flow; an origin with the
 * web login goes straight to github.com instead of here); logged in it is this person's channels,
 * plus the instance's bot for an owner. Only a shared instance has logins.
 */
export function AccountPanel({
  autoLogin,
  autoDevice,
  onClose,
  toast,
}: {
  autoLogin: boolean;
  /** Opened by the menu's Sign in on another device: the link is made right away */
  autoDevice: boolean;
  onClose: () => void;
  toast: (message: string, opts?: ToastOptions) => void;
}) {
  const en = useLocale() === "en";
  const { info, error, reload } = useHelpInfo();
  // a new bot changes what the channel settings can offer, so they reload
  const [botVersion, setBotVersion] = useState(0);
  const user = info?.github.user ?? null;
  const title = user ? (en ? "Notifications" : "通知设置") : en ? "Sign in" : "登录";

  return (
    <Drawer label={title} header={<h2 className="text-sm font-medium">{title}</h2>} onClose={onClose}>
      {error && <p className="mb-3 text-down">{en ? `Failed to load: ${error}` : `读取失败：${error}`}</p>}
      {!info ? (
        <p className="text-muted">{en ? "Loading..." : "读取中…"}</p>
      ) : !info.github.enabled ? (
        <p className="leading-relaxed text-muted">{en ? "GitHub sign-in is not enabled on this hebi8/market instance." : "这台 hebi8/market 没有开启 GitHub 登录。"}</p>
      ) : (
        <>
          <AccountBlock
            info={info}
            autoLogin={autoLogin}
            reload={reload}
            toast={toast}
            intro={
              en
                ? "Sign in to use your own watchlist, notes, and weekly review, and configure your own alerts via Telegram, webhook, or web push."
                : "登录后用你自己的自选、笔记和复盘，并设置你自己的通知：你的警报触发时，推到你绑定的 Telegram、webhook 或开了推送的设备。"
            }
          />
          {user && info.shared && <OtherDevice autoStart={autoDevice} toast={toast} />}
          {user && <NotifySettings key={`${user.login}:${botVersion}`} toast={toast} />}
          {user && info.canSetBot && (
            <div className="mt-5">
              <InstanceBot toast={toast} onChange={() => setBotVersion((n) => n + 1)} />
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}

/**
 * Sign in on another device (§5.8): a one-time link, also as a QR code, that logs another device in as this
 * person once they confirm on it. Good for two minutes; the QR is drawn by this server.
 */
function OtherDevice({ autoStart, toast }: { autoStart: boolean; toast: (message: string, opts?: ToastOptions) => void }) {
  const en = useLocale() === "en";
  const [link, setLink] = useState<{ url: string; qr: string; expiresAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // bumped by every create and close: an answer that comes back to an older number is no longer wanted
  const run = useRef(0);

  useEffect(() => {
    if (!link) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [link]);

  const create = useCallback(async () => {
    const mine = ++run.current;
    setBusy(true);
    setError(null);
    try {
      const next = await request<{ url: string; qr: string; expires_in: number }>("/api/github/claim", "POST", {});
      // closed while this was on its way: the link must not come back
      if (mine !== run.current) return;
      setNow(Date.now());
      setLink({ url: next.url, qr: next.qr, expiresAt: Date.now() + next.expires_in * 1000 });
    } catch (err) {
      if (mine === run.current) setError(errorText(err));
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }, []);

  /** Close: the link must stop working too, not just disappear from here; nothing new is made until it has, or the late DELETE would take the new link with it. */
  const close = async () => {
    run.current++;
    setLink(null);
    setBusy(false);
    setError(null);
    setClosing(true);
    await request("/api/github/claim", "DELETE").catch(() => undefined);
    setClosing(false);
  };

  // Sign in on another device in the header's menu: show the code at once instead of another button to press
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void create();
  }, [autoStart, create]);

  if (!link) {
    return (
      <div className="mb-5">
        <button type="button" className="btn btn-secondary" disabled={busy || closing} onClick={() => void create()}>
          {en ? "Sign in on another device" : "在其他设备上登录"}
        </button>
        {error && <p className="mt-1 text-down">{error}</p>}
      </div>
    );
  }
  const left = Math.max(0, Math.round((link.expiresAt - now) / 1000));
  return (
    <div className="mb-5 flex flex-col gap-2 rounded border border-line px-3 py-2.5" aria-live="polite">
      <p className="leading-relaxed">
        {en
          ? "Scan this QR code or open the link on another device, then confirm on that page to sign in as you."
          : "用另一台设备扫这个二维码，或者在那台设备上打开下面的链接，在打开的页面上确认，它就以你的身份登录。"}
      </p>
      {left > 0 ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- an SVG the server just drew, inlined as a data URL */}
          <img src={`data:image/svg+xml,${encodeURIComponent(link.qr)}`} alt={en ? "QR code for sign-in link" : "登录链接的二维码"} width={176} height={176} className="rounded" />
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-fg/5 px-2 py-1 font-mono text-[11px] select-all" aria-label={en ? "Sign-in link" : "登录链接"}>
              {link.url}
            </code>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                toast(copyText(link.url) ? (en ? "Copied sign-in link" : "已复制登录链接") : en ? "Copy failed; select the link manually" : "复制失败，请手动选中链接", {
                  duration: 2500,
                })
              }
            >
              {en ? "Copy" : "复制"}
            </button>
          </div>
        </>
      ) : (
        <p className="text-down">{en ? "Link expired" : "链接已过期"}</p>
      )}
      {error && <p className="text-down">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void create()}>
          {en ? "Regenerate" : "重新生成"}
        </button>
        <button type="button" className="btn" onClick={() => void close()}>
          {en ? "Close" : "关闭"}
        </button>
      </div>
      <p className="text-[11px] text-muted">
        {en ? "Single-use" : "只能用一次"}
        {left > 0 && ` · ${en ? "Expires in" : "剩余"} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}
      </p>
    </div>
  );
}

/**
 * Instance Telegram bot (§2.5), owner only: paste the token; the server
 * checks it with getMe before writing notify.json and never shows it again, only the bot's name.
 */
function InstanceBot({ toast, onChange }: { toast: (message: string, opts?: ToastOptions) => void; onChange: () => void }) {
  const en = useLocale() === "en";
  const [bot, setBot] = useState<BotSummary | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let alive = true;
    request<BotSummary>("/api/notify/bot", "GET")
      .then((b) => alive && setBot(b))
      .catch((err) => alive && setError(errorText(err)));
    return () => {
      alive = false;
    };
  }, []);

  const change = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setError(null);
    try {
      const next = await request<BotSummary>("/api/notify/bot", method, method === "PUT" ? { token } : undefined);
      setBot(next);
      setToken("");
      setConfirming(false);
      toast(next.configured ? (en ? `Set bot @${next.username}` : `已设置 bot @${next.username}`) : en ? "Removed bot" : "已移除 bot");
      onChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={en ? "Instance Telegram Bot" : "实例的 Telegram bot"}>
      <Row label={en ? "Bot" : "bot"}>
        {!bot ? (
          <span className="text-muted">{en ? "Loading..." : "读取中…"}</span>
        ) : !bot.configured ? (
          <span className="text-muted">{en ? "Not configured" : "未配置"}</span>
        ) : bot.username ? (
          <span className="font-mono">@{bot.username}</span>
        ) : (
          <span className="text-down">{en ? `Configured, but getMe failed: ${bot.error}` : `已配置，但 getMe 失败：${bot.error}`}</span>
        )}
      </Row>
      <form
        className="mt-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void change("PUT");
        }}
      >
        <input
          type="password"
          autoComplete="off"
          className="input min-w-0 flex-1 font-mono"
          placeholder={bot?.configured ? (en ? "Paste new token to replace" : "粘贴新的 token 替换") : en ? "Paste token from @BotFather" : "粘贴 @BotFather 给的 token"}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          aria-label={en ? "Bot token" : "bot token"}
        />
        <button type="submit" className="btn btn-secondary" disabled={busy || !token.trim()}>
          {busy ? (en ? "Verifying..." : "校验中…") : en ? "Save" : "保存"}
        </button>
      </form>
      {bot?.configured &&
        (confirming ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-down">
              {en
                ? "Removing deletes the telegram section in notify.json (including the owner's chat) and stops Telegram alerts for everyone."
                : "移除会删掉 notify.json 的 telegram 段（含主人的 chat），大家的 Telegram 通知都会停。"}
            </span>
            <button type="button" className="btn btn-secondary text-down" disabled={busy} onClick={() => void change("DELETE")}>
              {en ? "Confirm remove" : "确认移除"}
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(false)}>
              {en ? "Cancel" : "取消"}
            </button>
          </div>
        ) : (
          <button type="button" className="btn mt-2" onClick={() => setConfirming(true)}>
            {en ? "Remove" : "移除"}
          </button>
        ))}
      {error && <p className="mt-1 text-down">{error}</p>}
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        {en
          ? "Verified with getMe before saving to notify.json on the server. Only the bot username is shown afterwards, never the token. Dedicate this bot to hebi8/market so other apps do not consume its updates during binding."
          : "保存前先用 getMe 校验，通过才写进服务器的 notify.json，之后只显示 bot 用户名，不再显示 token。这个 bot 要给 hebi8/market 专用：别的程序也读它的消息时，绑定会抢不到。"}
      </p>
    </Section>
  );
}

function NotifySettings({ toast }: { toast: (message: string, opts?: ToastOptions) => void }) {
  const en = useLocale() === "en";
  const [summary, setSummary] = useState<ChannelSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [binding, setBinding] = useState<{ url: string; expiresAt: number } | null>(null);
  const [bindStatus, setBindStatus] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [format, setFormat] = useState<"text" | "json">("text");

  const load = useCallback(async () => {
    try {
      setSummary(await request<ChannelSummary>("/api/notify", "GET"));
    } catch (err) {
      setError(errorText(err));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch resolves
    void load();
  }, [load]);

  /** Run one action; its result, when it is the new summary, replaces the old one. */
  const act = async <T,>(fn: () => Promise<T>, done?: (result: T) => void) => {
    setBusy(true);
    setError(null);
    try {
      const result = await fn();
      done?.(result);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // the server long-polls the bot; this only asks it whether the /start has arrived
  useEffect(() => {
    if (!binding) return;
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      let result: { status: string; error?: string };
      try {
        result = await request("/api/notify/telegram/poll", "POST", {});
      } catch (err) {
        result = { status: "pending", error: errorText(err) };
      }
      if (stopped) return;
      if (result.status === "bound") {
        setBinding(null);
        toast(en ? "Telegram linked" : "已绑定 Telegram");
        void load();
      } else if (result.status === "expired") {
        setBinding(null);
        setError(en ? 'Link code expired. Click "Link Telegram" again.' : "绑定码已过期，请重新点「绑定 Telegram」");
      } else {
        setBindStatus(result.error ? (en ? `Waiting · ${result.error}` : `等待中 · ${result.error}`) : null);
        timer = window.setTimeout(() => void poll(), 3000);
      }
    };
    timer = window.setTimeout(() => void poll(), 3000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [binding, load, toast, en]);

  if (!summary) return error ? <p className="text-down">{error}</p> : <p className="text-muted">{en ? "Loading..." : "读取中…"}</p>;
  const { telegram, webhook, push } = summary;
  const fromFile = <span className="text-muted">{en ? " (from notify.json; saving here overrides it)" : "（notify.json，在这里设置会替代它）"}</span>;

  return (
    <>
      <Section title={en ? "Channels" : "通道"}>
        <Row label="Telegram">
          {telegram ? (
            <>
              {en ? "Linked " : "已绑定 "}
              <span className="font-mono">{telegram.chat}</span>
              {telegram.fromFile && fromFile}
            </>
          ) : (
            <span className="text-muted">{en ? "Not linked" : "未绑定"}</span>
          )}
        </Row>
        <Row label={en ? "Webhook" : "webhook"}>
          {webhook ? (
            <>
              <span className="font-mono">{webhook.host}</span> · {webhook.format}
              {webhook.fromFile && fromFile}
            </>
          ) : (
            <span className="text-muted">{en ? "Not set" : "未设置"}</span>
          )}
        </Row>
        <Row label={en ? "Push" : "推送"}>
          {push.devices.length ? (
            en ? (
              `${push.devices.length} ${push.devices.length === 1 ? "device" : "devices"}`
            ) : (
              `${push.devices.length} 台设备`
            )
          ) : (
            <span className="text-muted">{en ? "Off" : "未开启"}</span>
          )}
        </Row>
        {error && <p className="mt-1 text-down">{error}</p>}
      </Section>

      <Section title="Telegram">
        {!summary.bot ? (
          <p className="leading-relaxed text-muted">
            {en ? "No Telegram bot is configured on this hebi8/market instance. Contact the instance owner." : "这台 hebi8/market 还没有设置 Telegram bot，请找部署的人。"}
          </p>
        ) : binding ? (
          <div className="flex flex-col gap-2" aria-live="polite">
            <p className="leading-relaxed">
              {en ? "Open the bot in Telegram and tap Start. Linking completes automatically (valid for 10 minutes)." : "在 Telegram 里打开 bot，点 Start，这里会自动完成绑定（10 分钟内有效）。"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a href={binding.url} target="_blank" rel="noreferrer" className="btn btn-primary inline-flex items-center gap-1">
                {en ? "Open Telegram & tap Start" : "打开 Telegram 点 Start"}
                <IconExternal size={12} />
              </a>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setBinding(null);
                  // the link must stop working too, not just the waiting here
                  void act(() => request("/api/notify/telegram/cancel", "POST", {}));
                }}
              >
                {en ? "Cancel" : "取消"}
              </button>
            </div>
            <p className="text-[11px] text-muted">{bindStatus ?? (en ? "Waiting..." : "等待中…")}</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`btn ${telegram && !telegram.fromFile ? "btn-secondary" : "btn-primary"}`}
              disabled={busy}
              onClick={() =>
                void act(
                  () => request<{ url: string; expiresAt: number }>("/api/notify/telegram", "POST", {}),
                  (b) => {
                    setBindStatus(null);
                    setBinding(b);
                  },
                )
              }
            >
              {telegram && !telegram.fromFile ? (en ? "Relink" : "重新绑定") : en ? "Link Telegram" : "绑定 Telegram"}
            </button>
            {telegram && !telegram.fromFile && (
              <button type="button" className="btn" disabled={busy} onClick={() => void act(() => request<ChannelSummary>("/api/notify/telegram", "DELETE"), setSummary)}>
                {en ? "Unlink" : "解除绑定"}
              </button>
            )}
          </div>
        )}
      </Section>

      <Section title={en ? "Webhook" : "webhook"}>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              () => request<ChannelSummary>("/api/notify/webhook", "PUT", { url, format }),
              (next) => {
                setSummary(next);
                setUrl("");
              },
            );
          }}
        >
          <input
            className="input w-full font-mono"
            placeholder={en ? "https://ntfy.sh/your-topic" : "https://ntfy.sh/你的主题"}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label={en ? "Webhook URL" : "webhook 地址"}
          />
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg" role="group" aria-label={en ? "Format" : "格式"}>
              {(["text", "json"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)}>
                  {f}
                </button>
              ))}
            </div>
            <button type="submit" className="btn btn-secondary" disabled={busy || !url.trim()}>
              {en ? "Save" : "保存"}
            </button>
            {webhook && !webhook.fromFile && (
              <button type="button" className="btn" disabled={busy} onClick={() => void act(() => request<ChannelSummary>("/api/notify/webhook", "DELETE"), setSummary)}>
                {en ? "Delete" : "删除"}
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted">
            {en
              ? "text: plain summary body (works directly with ntfy); json: { title, text, events }"
              : "text：摘要作为正文（ntfy 直接能用）；json：{ title, text, events }"}
          </p>
        </form>
      </Section>

      <PushSettings push={push} onSummary={setSummary} toast={toast} />

      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy || (!telegram && !webhook && !push.devices.length)}
        onClick={() =>
          void act(
            () => request<{ sent: string[]; failed: { channel: string; error: string }[] }>("/api/notify/test", "POST", {}),
            ({ sent, failed }) => {
              if (sent.length) toast(en ? `Sent to ${sent.join(", ")}` : `已发送到 ${sent.join("、")}`);
              if (failed.length) setError(failed.map((f) => (en ? `${f.channel}: ${f.error}` : `${f.channel}：${f.error}`)).join(en ? "; " : "；"));
            },
          )
        }
      >
        {en ? "Send test message" : "发测试消息"}
      </button>
    </>
  );
}
