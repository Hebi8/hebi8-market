/*
 * hebi8/market's service worker (design §2.7). It caches nothing: pages are rendered on every
 * request and a cached one would show old prices. It shows pushed alerts, opens the chart a
 * notification links to, and answers a page load that cannot reach the server with a short page.
 */

const LANG_TAG = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/;

function localeFromLanguages(list) {
  let sawValid = false;
  for (const raw of list || []) {
    const tag = String(raw || "").trim().toLowerCase().replace(/_/g, "-");
    if (!tag || tag === "*" || !LANG_TAG.test(tag)) continue;
    sawValid = true;
    if (tag === "zh" || tag.startsWith("zh-")) return "zh";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return sawValid ? "en" : "zh";
}

async function offlineLocale() {
  try {
    if (self.cookieStore && typeof self.cookieStore.get === "function") {
      const c = await self.cookieStore.get("hebi8m_locale");
      if (c && (c.value === "zh" || c.value === "en")) return c.value;
    }
  } catch {}
  const nav = self.navigator;
  if (!nav) return "zh";
  return localeFromLanguages(Array.isArray(nav.languages) && nav.languages.length ? nav.languages : [nav.language]);
}

function offlineHtml(locale) {
  const en = locale === "en";
  const lang = en ? "en" : "zh-CN";
  const title = en ? "Cannot reach server" : "连不上服务器";
  const desc = en ? "You appear to be offline, or hebi8/market is not responding." : "网络断了，或者 hebi8/market 暂时没有响应。";
  const retry = en ? "Retry" : "重试";
  return `<!doctype html>
<html lang="${lang}" data-l="${en ? "en" : "zh"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#151517">
<title>${title} · hebi8/market</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0d0d0e; color: #e8e6e1; font: 14px/1.6 system-ui, sans-serif; }
  main { padding: 24px; text-align: center; }
  h1 { margin: 0 0 8px; font-size: 16px; font-weight: 500; }
  p { margin: 0 0 16px; color: #8b877f; }
  button { padding: 6px 16px; border: 1px solid #26262a; border-radius: 6px; background: #151517; color: inherit; font: inherit; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <p>${desc}</p>
  <button type="button" onclick="location.reload()">${retry}</button>
</main>
<script>(function(){var m=/(?:^|;\\s*)hebi8m_locale=(zh|en)(?:;|$)/.exec(document.cookie);var l=m?m[1]:null;if(!l){var a=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language],ok=false;for(var i=0;i<a.length;i++){var t=String(a[i]||"").trim().toLowerCase().replace(/_/g,"-");if(!t||t==="*"||!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(t))continue;ok=true;if(t==="zh"||t.indexOf("zh-")===0){l="zh";break;}if(t==="en"||t.indexOf("en-")===0){l="en";break;}}if(!l)l=ok?"en":"zh";}if(l&&l!==document.documentElement.dataset.l){var en=l==="en";document.documentElement.lang=en?"en":"zh-CN";document.documentElement.dataset.l=l;document.title=(en?"Cannot reach server":"连不上服务器")+" · hebi8/market";document.querySelector("h1").textContent=en?"Cannot reach server":"连不上服务器";document.querySelector("p").textContent=en?"You appear to be offline, or hebi8/market is not responding.":"网络断了，或者 hebi8/market 暂时没有响应。";document.querySelector("button").textContent=en?"Retry":"重试";}})();</script>
</body>
</html>`;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(async () => new Response(offlineHtml(await offlineLocale()), { status: 503, headers: { "content-type": "text/html; charset=utf-8" } })),
  );
});

// `{ title, body, url }` from src/lib/push.ts
self.addEventListener("push", (event) => {
  const { title, body, url } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, icon: "/pwa-icon/192.png", data: { url } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.url, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      const same = windows.find((w) => w.url === url);
      if (same) return same.focus();
      if (windows[0]) return (await windows[0].focus()).navigate(url);
      return self.clients.openWindow(url);
    })(),
  );
});
