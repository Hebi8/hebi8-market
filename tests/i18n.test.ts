import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import { alertCheckLabel, alertCondLabel, alertWatchlistLabel, describeCondition } from "@/lib/alert-conds";
import { alertScope } from "@/lib/alert-view";
import { checkNote, describeAlert, normalizeConfig } from "@/lib/config";
import { fmtAgo, sessionLabel } from "@/lib/format";
import { displayGroupName, parseLocale, resolveLocale } from "@/lib/i18n";
import { ASSETS, ISSUERS, profileLinks } from "@/lib/links";
import { benchLabel, nameOf } from "@/lib/names";
import { periodLabel } from "@/lib/periods";
import { analyzeExpression, isCJK, kindLabel, localSearch, rankExternal, typeLabel, type SearchContext } from "@/lib/search";
import { sourceLabel, tfLabel, tfName } from "@/lib/symbols";
import { displayName, wellKnownName } from "@/lib/wellknown";

describe("locale resolution", () => {
  it("parses valid cookie values only", () => {
    expect(parseLocale("zh")).toBe("zh");
    expect(parseLocale("en")).toBe("en");
    expect(parseLocale("ja")).toBeNull();
    expect(parseLocale("EN")).toBeNull();
    expect(parseLocale("")).toBeNull();
    expect(parseLocale(undefined)).toBeNull();
  });

  it("prefers a valid cookie over Accept-Language", () => {
    expect(resolveLocale("en", "zh-CN,zh;q=0.9")).toBe("en");
    expect(resolveLocale("zh", "en-US,en;q=0.9")).toBe("zh");
  });

  it("falls back to Accept-Language when cookie is missing or invalid", () => {
    expect(resolveLocale(undefined, "en-US,en;q=0.9")).toBe("en");
    expect(resolveLocale("fr", "en-GB,en;q=0.9")).toBe("en");
    expect(resolveLocale("", "zh-CN,en;q=0.9")).toBe("zh");
  });

  it("defaults to zh when Accept-Language is missing, empty, wildcard, or all q=0", () => {
    expect(resolveLocale(undefined, undefined)).toBe("zh");
    expect(resolveLocale(undefined, "")).toBe("zh");
    expect(resolveLocale(undefined, "   ")).toBe("zh");
    expect(resolveLocale(undefined, "*")).toBe("zh");
    expect(resolveLocale(undefined, "zh;q=0, en;q=0")).toBe("zh");
  });

  it("ranks Accept-Language by q weight, preserves order on ties, and ignores q=0", () => {
    expect(resolveLocale(undefined, "zh-CN,zh;q=0.9,en;q=0.8")).toBe("zh");
    expect(resolveLocale(undefined, "en;q=0.8,zh-CN;q=0.9")).toBe("zh");
    expect(resolveLocale(undefined, "en-US,en;q=0.9,zh-CN;q=0.8")).toBe("en");
    expect(resolveLocale(undefined, "en-US,zh-CN")).toBe("en");
    expect(resolveLocale(undefined, "zh-TW,en-US")).toBe("zh");
    expect(resolveLocale(undefined, "zh-CN;q=0,en;q=0.5")).toBe("en");
    expect(resolveLocale(undefined, "en;q=0,zh-Hans;q=0.5")).toBe("zh");
    // non-Chinese international browsers resolve to English
    expect(resolveLocale(undefined, "fr-FR,fr;q=0.9,de;q=0.8")).toBe("en");
    expect(resolveLocale(undefined, "ja-JP,ja;q=0.9")).toBe("en");
    // non-Chinese primary with positive-weight zh and no higher en resolves to zh
    expect(resolveLocale(undefined, "ja-JP,ja;q=0.9,zh-CN;q=0.8")).toBe("zh");
    expect(resolveLocale(undefined, "ja-JP,ja;q=0.9,en;q=0.8,zh-CN;q=0.5")).toBe("en");
  });
});

describe("symbol and group display names", () => {
  it("resolves wellKnownName and displayName across zh and en", () => {
    expect(wellKnownName("yahoo:NVDA")).toBe("英伟达");
    expect(wellKnownName("yahoo:NVDA", "en")).toBe("NVIDIA");
    expect(wellKnownName("yahoo:UNKNOWN", "en")).toBeNull();

    // unset yamlName falls back to localized dictionary, then sourceName, then ticker
    expect(displayName("yahoo:NVDA", null, "NVIDIA Corp.", "en")).toBe("NVIDIA");
    expect(displayName("yahoo:ZZZ", null, "Zed Corp", "en")).toBe("Zed Corp");
    expect(displayName("yahoo:ZZZ", null, null, "en")).toBe("ZZZ");

    // yamlName matching built-in Chinese defaults falls back to English in en mode
    expect(displayName("yahoo:NVDA", "英伟达", "NVIDIA Corp.", "en")).toBe("NVIDIA");
    expect(displayName("yahoo:SPY", "标普 500", "SPDR S&P 500", "en")).toBe("SPDR S&P 500 ETF");
    expect(displayName("yahoo:QQQ", "纳指 100", "Invesco QQQ Trust", "en")).toBe("Invesco QQQ");
    expect(displayName("yahoo:0700.HK", "腾讯控股", "Tencent Holdings", "en")).toBe("Tencent");

    // custom user aliases are preserved in both locales
    expect(displayName("yahoo:NVDA", "老黄家", "NVIDIA Corp.", "en")).toBe("老黄家");
    expect(displayName("yahoo:NVDA", "AI Leader", "NVIDIA Corp.", "zh")).toBe("AI Leader");
  });

  it("falls back default Chinese synthetic spread names to English while preserving custom aliases", () => {
    const aliases = { BTC: "binance:BTCUSDT", GOLD: "tv:TVC:GOLD" };
    expect(displayName("=BTC/GOLD", "比特币/黄金", null, "zh", aliases)).toBe("比特币/黄金");
    expect(displayName("=BTC/GOLD", "比特币/黄金", null, "en", aliases)).toBe("BTC/GOLD");
    // works even without passing aliases explicitly
    expect(displayName("=BTC/GOLD", "比特币/黄金", null, "en")).toBe("BTC/GOLD");
    expect(displayName("=binance:BTCUSDT/tv:TVC:GOLD", "比特币/黄金", null, "en")).toBe("BTCUSDT/GOLD");
    // custom spread name stays intact
    expect(displayName("=BTC/GOLD", "币金比", null, "en", aliases)).toBe("币金比");
  });

  it("renders all 11 symbols and all groups in vault.example cleanly in English", () => {
    const raw = parseYaml(fs.readFileSync(path.join(process.cwd(), "vault.example/hebi8.yaml"), "utf8"));
    const cfg = normalizeConfig(raw);
    const items = cfg.groups.flatMap((g) => g.symbols);
    expect(items).toHaveLength(11);
    for (const g of cfg.groups) {
      const enGroup = displayGroupName(g.name, "en");
      expect(isCJK(enGroup), `group ${g.name} -> ${enGroup}`).toBe(false);
    }
    for (const item of items) {
      const enName = nameOf(cfg, item.key, null, "en");
      expect(isCJK(enName), `symbol ${item.key} -> ${enName}`).toBe(false);
      // default zh stays unchanged
      expect(nameOf(cfg, item.key, null)).toBe(item.name);
    }
    expect(nameOf(cfg, "=BTC/GOLD", null, "en")).toBe("BTC/GOLD");
    expect(benchLabel(cfg, "yahoo:QQQ", null, "en")).toBe("QQQ");
  });

  it("maps the 6 built-in default group names in English and leaves custom names untouched", () => {
    expect(displayGroupName("美股", "en")).toBe("US Stocks");
    expect(displayGroupName("宏观", "en")).toBe("Macro");
    expect(displayGroupName("加密", "en")).toBe("Crypto");
    expect(displayGroupName("港 A", "en")).toBe("HK & CN");
    expect(displayGroupName("比价", "en")).toBe("Spreads");
    expect(displayGroupName("数据", "en")).toBe("Datasets");
    expect(displayGroupName("观察清单", "en")).toBe("观察清单");
    expect(displayGroupName("美股", "zh")).toBe("美股");
  });
});

describe("formatting and label helpers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats fmtAgo with proper word order in zh and en", () => {
    vi.useFakeTimers();
    const now = Date.UTC(2026, 11, 7, 12, 0, 0);
    vi.setSystemTime(now);

    expect(fmtAgo(null)).toBe("从未同步");
    expect(fmtAgo(now - 3 * 60_000)).toBe("3 分钟前同步");

    expect(fmtAgo(null, "synced", "en")).toBe("never synced");
    expect(fmtAgo(null, undefined, "en")).toBe("never synced");
    expect(fmtAgo(now - 10_000, "synced", "en")).toBe("synced just now");
    expect(fmtAgo(now - 3 * 60_000, "synced", "en")).toBe("synced 3m ago");
    expect(fmtAgo(now - 2 * 3600_000, "synced", "en")).toBe("synced 2h ago");
    expect(fmtAgo(now - 5 * 86400_000, "synced", "en")).toBe("synced 5d ago");

    expect(fmtAgo(now - 3 * 60_000, "quote", "en")).toBe("quote 3m ago");
    expect(fmtAgo(null, "", "en")).toBe("never");
    expect(fmtAgo(now - 10_000, "", "en")).toBe("just now");
    expect(fmtAgo(now - 3 * 60_000, "", "en")).toBe("3m ago");
    expect(fmtAgo(now - 2 * 3600_000, "", "en")).toBe("2h ago");
    expect(fmtAgo(now - 5 * 86400_000, "", "en")).toBe("5d ago");
  });

  it("localizes sessions, periods, sources, and timeframes", () => {
    expect(sessionLabel("open", "en")).toBe("Open");
    expect(sessionLabel("pre", "en")).toBe("Pre");
    expect(sessionLabel("post", "en")).toBe("Post");
    expect(sessionLabel("closed", "en")).toBe("Closed");
    expect(sessionLabel("always", "en")).toBe("24h");
    expect(sessionLabel("open", "zh")).toBe("盘中");

    expect(periodLabel("1W", "en")).toBe("1W");
    expect(periodLabel("YTD", "en")).toBe("YTD");
    expect(periodLabel("1W", "zh")).toBe("1周");

    expect(sourceLabel("data", "en")).toBe("Dataset");
    expect(sourceLabel("data", "zh")).toBe("数据集");
    expect(tfLabel("W", "en")).toBe("W");
    expect(tfName("W", "en")).toBe("Weekly");
    expect(tfName("W", "zh")).toBe("周线");
  });
});

describe("profileLinks localization", () => {
  it("translates built-in labels in English and preserves custom dataset links", () => {
    const nvda = profileLinks({ key: "yahoo:NVDA", kind: "equity", exchange: "NasdaqGS", profile: { website: "https://www.nvidia.com" } }, "en");
    expect(nvda.map((l) => l.label)).toEqual(["Website", "SEC EDGAR Filings", "Yahoo Finance"]);

    const hkEtf = profileLinks(
      { key: "yahoo:2800.HK", kind: "etf", exchange: "HKSE", profile: { issuer: "Hang Seng Investment Management Ltd" } },
      "en",
    );
    expect(hkEtf.map((l) => l.label)).toEqual(["Hang Seng Investment", "HKEX · ETF Profile", "Yahoo Finance"]);

    const us10y = profileLinks({ key: "tv:TVC:US10Y", kind: "bond", exchange: "TVC", profile: null }, "en");
    expect(us10y.map((l) => l.label)).toEqual(["US Treasury · Daily Yield Curve", "FRED · 10Y Treasury Yield", "TradingView"]);

    const dataset = profileLinks(
      { key: "data:gpu/4090-xianyu", kind: "dataset", exchange: "显卡", profile: { links: [{ name: "闲鱼搜索页", url: "https://www.goofish.com/search?q=4090" }] } },
      "en",
    );
    expect(dataset).toEqual([{ label: "闲鱼搜索页", url: "https://www.goofish.com/search?q=4090" }]);
  });

  it("has English translations for every built-in asset and fund issuer label", () => {
    for (const asset of ASSETS) {
      const sampleKey = asset.keys[0].replace(/\*/g, "10");
      for (const link of profileLinks({ key: sampleKey, kind: null, exchange: null, profile: null }, "en")) {
        expect(isCJK(link.label), `untranslated asset link label: ${link.label}`).toBe(false);
      }
    }
    const marketKey: Record<"us" | "hk" | "cn" | "jp", { key: string; exchange: string }> = {
      us: { key: "yahoo:VOO", exchange: "NYSEArca" },
      hk: { key: "yahoo:2800.HK", exchange: "HKSE" },
      cn: { key: "tv:SSE:510050", exchange: "SSE" },
      jp: { key: "yahoo:1306.T", exchange: "Tokyo" },
    };
    const issuerSamples: Record<string, string> = {
      "Vanguard 产品页": "Vanguard",
      "Invesco 产品页": "Invesco",
      "Schwab 产品页": "Schwab",
      "ARK 产品页": "ARK",
      "Global X 产品页": "Global X",
      "道富 SPDR": "SPDR",
      "iShares 安硕": "iShares",
      ProShares: "ProShares",
      VanEck: "VanEck",
      Direxion: "Direxion",
      恒生投资管理: "Hang Seng",
      南方东英: "CSOP",
      "华夏基金（香港）": "ChinaAMC",
      "iShares 安硕（香港）": "iShares",
      华夏基金: "ChinaAMC",
      南方基金: "China Southern",
      易方达基金: "E Fund",
      嘉实基金: "Harvest",
      华安基金: "HuaAn",
      华泰柏瑞基金: "Huatai",
      "野村 NEXT FUNDS": "Nomura",
    };
    for (const issuer of ISSUERS) {
      const target = marketKey[issuer.market];
      const links = profileLinks({ key: target.key, kind: "etf", exchange: target.exchange, profile: { issuer: issuerSamples[issuer.label] } }, "en");
      expect(links.length).toBeGreaterThanOrEqual(2);
      for (const l of links) expect(isCJK(l.label), `untranslated issuer link label: ${l.label}`).toBe(false);
    }
  });
});

describe("search localization", () => {
  const enCtx: SearchContext = {
    watchlist: [
      { key: "yahoo:NVDA", name: "NVIDIA", ticker: "NVDA", group: "美股" },
      { key: "yahoo:0700.HK", name: "Tencent", ticker: "0700.HK", group: "港 A" },
      { key: "tv:TVC:GOLD", name: "Gold", ticker: "TVC:GOLD", group: "宏观" },
    ],
    aliases: { SPY: "yahoo:SPY", BTC: "binance:BTCUSDT", GOLD: "tv:TVC:GOLD" },
    groups: ["美股", "宏观", "港 A"],
  };

  it("translates kindLabel and typeLabel in English", () => {
    expect(kindLabel("equity", "en")).toBe("Stock");
    expect(kindLabel("dataset", "en")).toBe("Data");
    expect(typeLabel({ key: "tv:TVC:SPX", kind: "index", typespecs: ["cfd"] }, "en")).toBe("Index CFD");
    expect(typeLabel({ key: "tv:TVC:GOLD", kind: "commodity", typespecs: ["cfd"] }, "en")).toBe("CFD");
    expect(typeLabel({ key: "=BTC/GOLD" }, "en")).toBe("Spread");
    expect(typeLabel({ key: "data:gpu/4090" }, "en")).toBe("Data");
    expect(typeLabel({ key: "binance:BTCUSDT" }, "en")).toBe("Crypto");
    expect(typeLabel({ key: "yahoo:^GSPC" }, "en")).toBe("Index");
    expect(typeLabel({ key: "yahoo:GC=F" }, "en")).toBe("Futures");
    expect(typeLabel({ key: "yahoo:CNY=X" }, "en")).toBe("Forex");
  });

  it("returns English names in localSearch and rankExternal while preserving Chinese and pinyin matching", () => {
    expect(localSearch("腾讯", enCtx, "en")[0]).toMatchObject({ key: "yahoo:0700.HK", name: "Tencent" });
    expect(localSearch("tx", enCtx, "en")[0]).toMatchObject({ key: "yahoo:0700.HK", name: "Tencent" });
    expect(localSearch("pingguo", enCtx, "en")[0]).toMatchObject({ key: "yahoo:AAPL", name: "Apple" });
    expect(localSearch("spy", enCtx, "en")[0]).toMatchObject({ key: "yahoo:SPY", name: "SPDR S&P 500 ETF" });
    expect(localSearch("macro", enCtx, "en").map((r) => r.key)).toContain("tv:TVC:GOLD");

    const ext = rankExternal("apple", { binance: [], tv: [], yahoo: [{ key: "yahoo:AAPL", name: "Apple Inc.", kind: "equity" }] }, enCtx, "en");
    expect(ext[0]).toMatchObject({ key: "yahoo:AAPL", name: "Apple" });
  });

  it("returns English expression diagnostics in analyzeExpression", () => {
    expect(analyzeExpression("AAPL/", 5, {}, undefined, "en").error).toBe("Incomplete expression");
    expect(analyzeExpression("(AAPL/MSFT", 0, {}, undefined, "en").error).toBe('Missing ")"');
    expect(analyzeExpression("BTC/PLTR", 8, {}, undefined, "en").error).toBe('Searching "PLTR"...');
    expect(analyzeExpression("BTC/XYZNOTEXIST", 15, {}, () => [], "en").error).toContain("Pick a symbol");
  });
});

describe("alert text localization", () => {
  it("formats alert conditions, descriptions, and scopes in English while keeping zh defaults", () => {
    expect(alertCondLabel("crossing_up", "en")).toBe("crossing up");
    expect(alertWatchlistLabel("en")).toBe("All watchlist");
    expect(alertCheckLabel("close", "en")).toBe("Bar close");

    expect(describeCondition({ cond: "crossing_up", value: 130000 }, "en")).toBe("crossing up 130,000");
    expect(describeCondition({ cond: "entering", value: [500, 520] }, "en")).toBe("entering channel 500–520");
    expect(describeCondition({ cond: "moving_up_pct", value: { pct: 5, bars: 1 } }, "en")).toBe("Up 5% in 1 bar");
    expect(describeCondition({ cond: "moving_down_pct", value: { pct: 3, bars: 5 } }, "en")).toBe("Down 3% in 5 bars");

    expect(describeAlert({ condition: { cond: "crossing_up", value: 130000 }, when: null, tf: "D" }, "en")).toBe("Close crossing up 130,000");
    expect(describeAlert({ condition: null, when: "close > sma(close, 200)", tf: "W" }, "en")).toBe("Weekly formula: close > sma(close, 200)");
    expect(checkNote({ key: "yahoo:SPY", check: "close" }, "en")).toBe("Bar close");
    expect(checkNote({ key: "yahoo:SPY", check: "price" }, "en")).toBeNull();
    expect(alertScope({ key: null, trigger: "bar", notify: false, check: "close" }, "en")).toBe("All watchlist · Bar close · Once per bar · Overview only");
  });
});
