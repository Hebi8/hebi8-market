import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import { DRAW_GROUPS, drawGroups, drawToolLabel, rangeLabel } from "@/components/chart-types";
import { fibPresetLabel } from "@/components/fib";
import { measureLines } from "@/components/measure";
import { INDICATORS, indicatorHint, indicatorLabel } from "@/indicators/catalog";
import { compile, functionHint, seriesVars } from "@/indicators/formula";
import { compileFormula, describeError, formulaExamples } from "@/indicators/formula-indicators";
import { alertCheckLabel, alertCondLabel, alertWatchlistLabel, describeCondition, parseCondition } from "@/lib/alert-conds";
import { alertScope } from "@/lib/alert-view";
import { loadChart, loadDaily } from "@/lib/bars";
import { BotApiError, callAt } from "@/lib/bot-api";
import { aliasOf, chartStyleLabel, checkNote, describeAlert, normalizeConfig, parseAlert, parseColumn, resolveKey, usageLimitLabel } from "@/lib/config";
import { feedbackTypeLabel, parseFeedbackInput } from "@/lib/feedback";
import { fmtAgo, sessionLabel } from "@/lib/format";
import { describeFailure } from "@/lib/github";
import { displayGroupName, groupChoiceLabel, parseLocale, resolveLocale } from "@/lib/i18n";
import { ASSETS, ISSUERS, profileLinks } from "@/lib/links";
import { benchLabel, nameOf } from "@/lib/names";
import { deliver } from "@/lib/notify";
import { addSymbol } from "@/lib/ops";
import { periodLabel } from "@/lib/periods";
import { fmtHours } from "@/lib/profile";
import { sendPush } from "@/lib/push";
import { analyzeExpression, isCJK, kindLabel, localSearch, rankExternal, typeLabel, type SearchContext } from "@/lib/search";
import { chartTitle, sourceLabel, tfLabel, tfName } from "@/lib/symbols";
import { parseSynth } from "@/lib/synth";
import { convertDrawing, parseTvSources } from "@/lib/tv-drawings";
import { exportTvList } from "@/lib/tv-import";
import { shouldSyncInitial, statusText } from "@/lib/use-autosave";
import { JOURNAL_TEMPLATE, journalTemplate, readConfig, readConfigSafe } from "@/lib/vault";
import { requireWriter, type Viewer } from "@/lib/viewer";
import { opError } from "@/lib/watchlist";
import { displayName, isWellKnownTerm, wellKnownName } from "@/lib/wellknown";

vi.mock("@/lib/sync", () => ({
  syncOne: vi.fn(async () => ({ ok: true })),
}));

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

describe("group name safety, disambiguation, and yaml protection", () => {
  it("handles Object.prototype keys safely in displayGroupName and localSearch", () => {
    expect(displayGroupName("constructor", "en")).toBe("constructor");
    expect(displayGroupName("toString", "en")).toBe("toString");
    expect(displayGroupName("__proto__", "en")).toBe("__proto__");
    const ctx: SearchContext = {
      watchlist: [{ key: "yahoo:AAPL", name: "Apple", ticker: "AAPL", group: "constructor" }],
      aliases: {},
      groups: ["constructor"],
    };
    expect(() => localSearch("constructor", ctx, "en")).not.toThrow();
    expect(localSearch("constructor", ctx, "en").map((r) => r.key)).toContain("yahoo:AAPL");
  });

  it("disambiguates colliding built-in and custom group names in groupChoiceLabel", () => {
    expect(groupChoiceLabel("宏观", ["宏观", "Macro"], "en")).toBe("Macro (宏观)");
    expect(groupChoiceLabel("Macro", ["宏观", "Macro"], "en")).toBe("Macro");
    expect(groupChoiceLabel("宏观", ["宏观", "美股"], "en")).toBe("Macro");
    expect(groupChoiceLabel("宏观", ["宏观", "Macro"], "zh")).toBe("宏观");
  });

  it("recognizes built-in dictionary terms without suppressing custom short aliases", () => {
    expect(isWellKnownTerm("yahoo:9988.HK", "阿里巴巴")).toBe(true);
    expect(isWellKnownTerm("yahoo:SPY", "标普 500")).toBe(true);
    expect(isWellKnownTerm("yahoo:0700.HK", "腾讯控股")).toBe(true);
    expect(isWellKnownTerm("yahoo:0700.HK", "腾讯")).toBe(false);
    expect(isWellKnownTerm("yahoo:AAPL", "Apple")).toBe(true);
  });

  it("does not write English display names or redundant built-in aliases into hebi8.yaml on addSymbol", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hebi8-i18n-ops-"));
    const prevVault = process.env.HEBI8_VAULT;
    process.env.HEBI8_VAULT = dir;
    try {
      fs.writeFileSync(path.join(dir, "hebi8.yaml"), "groups:\n  - name: 美股\n    symbols: [yahoo:SPY]\n");
      const viewer: Viewer = { vault: "", dir, login: null, avatarUrl: null, canWrite: true, isOwner: false, shared: false, owner: null };
      await addSymbol(viewer, { key: "yahoo:9988.HK", group: "美股", alias: "阿里巴巴" }, "en");
      const cfg = readConfig(dir);
      expect(cfg.groups[0].symbols.find((s) => s.key === "yahoo:9988.HK")?.name).toBe("阿里巴巴");
      expect(cfg.aliases["阿里巴巴"]).toBeUndefined();
      await expect(addSymbol(viewer, { key: "yahoo:9988.HK", group: "美股" }, "en")).rejects.toThrow('yahoo:9988.HK is already in "US Stocks"');
      await expect(addSymbol(viewer, { key: "yahoo:9988.HK", group: "美股" })).rejects.toThrow("yahoo:9988.HK 已经在「美股」组里");
    } finally {
      if (prevVault === undefined) delete process.env.HEBI8_VAULT;
      else process.env.HEBI8_VAULT = prevVault;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("chart, indicator, formula, and page helper localization", () => {
  it("translates every drawing group, section, tool label, and range label into English", () => {
    const groups = drawGroups("en");
    expect(groups).toHaveLength(DRAW_GROUPS.length);
    for (const g of groups) {
      expect(isCJK(g.label), `group ${g.label}`).toBe(false);
      for (const s of g.sections) {
        expect(isCJK(s.label), `section ${s.label}`).toBe(false);
        for (const t of s.tools) {
          expect(isCJK(t.label), `tool ${t.name}: ${t.label}`).toBe(false);
          expect(drawToolLabel(t.name, "en")).toBe(t.label);
        }
      }
    }
    expect(rangeLabel(null, "en")).toBe("All");
    expect(rangeLabel(1, "zh")).toBe("1年");
    expect(fibPresetLabel("默认", "en")).toBe("Default");
    expect(fibPresetLabel("精简回撤", "en")).toBe("Compact Retracement");
    expect(fibPresetLabel("Rule of 7", "en")).toBe("Rule of 7");
    expect(fibPresetLabel("My Custom", "en")).toBe("My Custom");
  });

  it("localizes measurement lines, indicators, formulas, and UI helpers", () => {
    const enMeasure = measureLines({ from: 100, to: 110, bars: 5, days: 7, volume: 1200 }, 2, "en");
    expect(enMeasure[1]).toBe("5 bars, 7d");
    expect(enMeasure[2]).toMatch(/^Vol /);
    expect(measureLines({ from: 100, to: 110, bars: 1, days: 1, volume: null }, 2, "en")[1]).toBe("1 bar, 1d");
    expect(measureLines({ from: 100, to: 110, bars: 5, days: 7, volume: 1200 }, 2, "zh")[1]).toBe("5 根K线，7d");

    for (const spec of INDICATORS) {
      expect(isCJK(indicatorLabel(spec.name, "en")), `indicator ${spec.name}`).toBe(false);
      const hint = indicatorHint(spec.name, "en");
      if (hint) expect(isCJK(hint), `indicator hint ${spec.name}`).toBe(false);
    }

    for (const desc of Object.values(seriesVars("en"))) expect(isCJK(desc)).toBe(false);
    expect(isCJK(functionHint("sma", "en"))).toBe(false);
    for (const ex of formulaExamples("en")) expect(isCJK(ex.label)).toBe(false);

    expect(() => compile("close >", { locale: "en" })).toThrow();
    try {
      compile("close >", { locale: "en" });
    } catch (err) {
      expect(isCJK(describeError(err, "en"))).toBe(false);
    }

    expect(chartStyleLabel("candle_solid", "en")).toBe("Candles");
    expect(usageLimitLabel("visitors", "en")).toBe("Daily public unique visitors");
    expect(feedbackTypeLabel("idea", "en")).toBe("Idea");
    expect(fmtHours("24x7", "en")).toBe("24/7");
    expect(fmtHours("24x7", "zh")).toBe("全天");
    expect(statusText({ state: "saved", at: null }, "en")).toBe("Saved");
    expect(journalTemplate("zh")).toBe(JOURNAL_TEMPLATE);
    expect(journalTemplate("en")).toContain("## Market");
  });

  it("returns localized validation and API errors in en while keeping zh defaults", () => {
    const readOnly: Viewer = { vault: "", dir: "", login: null, avatarUrl: null, canWrite: false, isOwner: false, shared: true, owner: "alice" };
    expect(() => requireWriter(readOnly)).toThrow("请先登录");
    expect(() => requireWriter(readOnly, "en")).toThrow("Please sign in first");

    expect(opError([], { type: "addGroup", name: "" })).toBe("分组名不能为空");
    expect(opError([], { type: "addGroup", name: "" }, "en")).toBe("Group name cannot be empty");

    expect(() => parseCondition("nope", 1)).toThrow("未知的条件");
    expect(() => parseCondition("nope", 1, "en")).toThrow('Unknown condition "nope"');

    expect(() => parseAlert({ key: null, cond: "greater", value: 1 }, 0, {}, "alerts", "en")).toThrow("price and channel conditions require a key");
    expect(() => parseColumn({ label: "", formula: "close" }, 0, "en")).toThrow("label is required");
    expect(() => parseSynth("UNKNOWN/2", {}, "en")).toThrow('Unknown alias "UNKNOWN"');
    expect(() => parseFeedbackInput({ type: "bug", title: "" }, "en")).toThrow("Title is required");
    expect(() => parseTvSources("not json", "en")).toThrow("Not valid JSON");

    const exported = exportTvList([{ name: "数据", items: [{ key: "data:gpu/4090" }] }], "en");
    expect(exported.skipped[0]?.reason).toBe("Dataset symbol");

    const conv = convertDrawing({ id: "1", symbol: "NASDAQ:NVDA", type: "LineToolUnknown", points: [], state: {} }, { days: [], timeZone: "UTC", sessionMinutes: 390, tick: 0.01 }, "en");
    expect(conv).toEqual({ ok: false, reason: "Unsupported tool: LineToolUnknown" });

    expect(describeFailure(401, { locale: "en" })).toContain("session expired");
    expect(describeFailure(401)).toContain("登录已过期");
  });
});

describe("review regression coverage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("keeps raw benchmark reference distinct from localized benchLabel even with colliding alias", () => {
    const cfg = normalizeConfig({
      aliases: { Apple: "yahoo:MSFT", SPY: "yahoo:SPY" },
      groups: [{ name: "美股", symbols: [{ key: "yahoo:NVDA", bench: "yahoo:AAPL" }, { key: "yahoo:META", bench: "SPY" }] }],
    });
    const nvda = cfg.groups[0].symbols[0];
    const meta = cfg.groups[0].symbols[1];
    expect(benchLabel(cfg, nvda.bench!, null, "en")).toBe("Apple");
    const nvdaBenchRef = aliasOf(cfg.aliases, nvda.bench!) ?? nvda.bench!;
    expect(nvdaBenchRef).toBe("yahoo:AAPL");
    expect(resolveKey(nvdaBenchRef, cfg.aliases)).toBe("yahoo:AAPL");
    const metaBenchRef = aliasOf(cfg.aliases, meta.bench!) ?? meta.bench!;
    expect(metaBenchRef).toBe("SPY");
    expect(resolveKey(metaBenchRef, cfg.aliases)).toBe("yahoo:SPY");
  });

  it("localizes compileFormula diagnostics and multi-line default output names", () => {
    const badEn = compileFormula("sma(close, 0)", { aliases: {} }, "en");
    expect(badEn.error).toContain("n must be a positive integer (char 1)");
    expect(isCJK(badEn.error!)).toBe(false);
    const badZh = compileFormula("sma(close, 0)", { aliases: {} });
    expect(badZh.error).toContain("n 必须是正整数（第 1 个字符）");

    const singleEn = compileFormula("sma(close, 10)", { aliases: {} }, "en");
    expect(singleEn.error).toBeNull();
    expect(singleEn.program?.outputs).toEqual(["Value"]);
    const singleZh = compileFormula("sma(close, 10)", { aliases: {} });
    expect(singleZh.program?.outputs).toEqual(["值"]);

    const multiEn = compileFormula("sma(close, 10)\nsma(close, 20)", { aliases: {} }, "en");
    expect(multiEn.error).toBeNull();
    expect(multiEn.program?.outputs).toEqual(["L1", "L2"]);
  });

  it("only syncs an updated autosave starter template when file is unsaved, untouched, and draft-free", () => {
    const clean = { savedAt: null, persisted: false, status: { state: "saved" as const, at: null }, text: "tpl", saved: "tpl", hasDraft: false };
    expect(shouldSyncInitial(clean)).toBe(true);
    expect(shouldSyncInitial({ ...clean, savedAt: 1700000000000 })).toBe(false);
    expect(shouldSyncInitial({ ...clean, persisted: true })).toBe(false);
    expect(shouldSyncInitial({ ...clean, status: { state: "dirty" } })).toBe(false);
    expect(shouldSyncInitial({ ...clean, status: { state: "saving" } })).toBe(false);
    expect(shouldSyncInitial({ ...clean, status: { state: "error", message: "boom" } })).toBe(false);
    expect(shouldSyncInitial({ ...clean, text: "tpl edited" })).toBe(false);
    expect(shouldSyncInitial({ ...clean, hasDraft: true })).toBe(false);
  });

  it("localizes synthetic parse errors in loadDaily and loadChart and chartTitle", () => {
    const cfg = normalizeConfig({ aliases: { SPY: "yahoo:SPY" }, groups: [] });
    expect(() => loadDaily("=UNKNOWN/2", "split", cfg, () => [], "en")).toThrow('Unknown alias "UNKNOWN"');
    expect(() => loadDaily("=UNKNOWN/2", "split", cfg, () => [])).toThrow("未知别名「UNKNOWN」");
    expect(() => loadChart("=SPY/", "W", "split", [], cfg, () => [], "en")).toThrow("Incomplete expression");
    expect(chartTitle("NVIDIA", "NVDA", "W", "en")).toBe("NVIDIA NVDA · Weekly");
    expect(chartTitle("英伟达", "NVDA", "W", "zh")).toBe("英伟达 NVDA · 周线");
  });

  it("localizes config validation errors in readConfigSafe without caching errors or polluting config cache", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hebi8-i18n-cfg-"));
    const prevVault = process.env.HEBI8_VAULT;
    process.env.HEBI8_VAULT = dir;
    try {
      fs.writeFileSync(path.join(dir, "hebi8.yaml"), "columns:\n  - { label: Test, formula: close, tf: X }\n");
      const zhRes = readConfigSafe(dir, "zh");
      const enRes = readConfigSafe(dir, "en");
      expect(zhRes.config).toBeNull();
      expect(zhRes.error).toContain("无效的周期");
      expect(enRes.config).toBeNull();
      expect(enRes.error).toContain('invalid timeframe "X"');

      fs.writeFileSync(path.join(dir, "hebi8.yaml"), "groups:\n  - { name: 美股, symbols: [yahoo:NVDA] }\n");
      const okZh = readConfigSafe(dir, "zh");
      const okEn = readConfigSafe(dir, "en");
      expect(okZh.config).not.toBeNull();
      expect(okEn.config).toBe(okZh.config);
    } finally {
      if (prevVault === undefined) delete process.env.HEBI8_VAULT;
      else process.env.HEBI8_VAULT = prevVault;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("localizes interactive bot-api, webhook, and push errors in en while keeping zh defaults", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, description: "Unauthorized" }), { status: 401 })));
    await expect(callAt("https://api.telegram.org", "123:abc", "getMe", {}, 5000, undefined, "en")).rejects.toThrow("Telegram getMe 401: Unauthorized");
    try {
      await callAt("https://api.telegram.org", "123:abc", "getMe", {}, 5000);
    } catch (err) {
      expect(err).toBeInstanceOf(BotApiError);
      expect((err as BotApiError).message).toBe("Telegram getMe 401：Unauthorized");
      expect((err as BotApiError).format("en")).toBe("Telegram getMe 401: Unauthorized");
    }

    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down"); }));
    const resEn = await deliver({ webhook: { url: "https://example.test/hook", format: "text" }, publicOnly: false }, "t", "body", [], "en");
    expect(resEn.failed[0]?.error).toBe("webhook request failed (TypeError)");
    const resZh = await deliver({ webhook: { url: "https://example.test/hook", format: "text" }, publicOnly: false }, "t", "body");
    expect(resZh.failed[0]?.error).toBe("webhook 请求失败（TypeError）");

    const device = { endpoint: "http://example.test/push", keys: { p256dh: "a", auth: "b" }, label: "x", added: 1 };
    await expect(sendPush(device, { title: "t", body: "b", url: "/" }, true, "en")).rejects.toThrow("Push endpoint must use https");
    await expect(sendPush(device, { title: "t", body: "b", url: "/" }, true)).rejects.toThrow("推送地址只支持 https");
  });

  it("serves localized offline fallback page from public/sw.js based on cookie or navigator.languages", async () => {
    const swCode = fs.readFileSync(path.resolve("public/sw.js"), "utf8");
    const runOffline = async (opts: { cookie?: string; languages?: string[] }) => {
      const listeners = new Map<string, (e: unknown) => void>();
      const fakeSelf = {
        addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
        skipWaiting: () => undefined,
        clients: { claim: () => undefined },
        cookieStore: opts.cookie ? { get: async (name: string) => (name === "hebi8m_locale" ? { value: opts.cookie } : null) } : undefined,
        navigator: { languages: opts.languages ?? [] },
      };
      const fakeFetch = () => Promise.reject(new Error("offline"));
      new Function("self", "fetch", "Response", swCode)(fakeSelf, fakeFetch, Response);
      let pending: Promise<Response> | null = null;
      listeners.get("fetch")!({
        request: { mode: "navigate" },
        respondWith: (p: Promise<Response>) => {
          pending = p;
        },
      });
      const res = await pending!;
      return { status: res.status, html: await res.text() };
    };

    const enByCookie = await runOffline({ cookie: "en", languages: ["zh-CN"] });
    expect(enByCookie.status).toBe(503);
    expect(enByCookie.html).toContain('<html lang="en"');
    expect(enByCookie.html).toContain("Cannot reach server");
    expect(enByCookie.html).toContain(">Retry</button>");

    const zhByCookie = await runOffline({ cookie: "zh", languages: ["en-US"] });
    expect(zhByCookie.html).toContain('<html lang="zh-CN"');
    expect(zhByCookie.html).toContain("连不上服务器");

    const enByNav = await runOffline({ languages: ["en-US", "zh-CN"] });
    expect(enByNav.html).toContain("Cannot reach server");

    const zhOverFr = await runOffline({ languages: ["fr-FR", "zh-CN"] });
    expect(zhOverFr.html).toContain("连不上服务器");

    const enFallback = await runOffline({ languages: ["fr-FR", "ja-JP"] });
    expect(enFallback.html).toContain("Cannot reach server");

    const zhDefault = await runOffline({ languages: [] });
    expect(zhDefault.html).toContain("连不上服务器");

    // Execute the generated inline script against a lightweight mock DOM to verify cookie regex escaping & language parity.
    const execInlineScript = (html: string, cookie: string, languages: string[]) => {
      const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
      const initL = /data-l="(zh|en)"/.exec(html)![1];
      const initLang = /<html lang="([^"]+)"/.exec(html)![1];
      const h1 = { textContent: /<h1>([^<]+)<\/h1>/.exec(html)![1] };
      const p = { textContent: /<p>([^<]+)<\/p>/.exec(html)![1] };
      const button = { textContent: /<button[^>]*>([^<]+)<\/button>/.exec(html)![1] };
      const fakeDoc = {
        cookie,
        title: /<title>([^<]+)<\/title>/.exec(html)![1],
        documentElement: { lang: initLang, dataset: { l: initL } },
        querySelector: (sel: string) => ({ h1, p, button }[sel] ?? null),
      };
      new Function("document", "navigator", script)(fakeDoc, { languages, language: languages[0] ?? "" });
      return { lang: fakeDoc.documentElement.lang, l: fakeDoc.documentElement.dataset.l, title: fakeDoc.title, h1: h1.textContent, button: button.textContent };
    };

    // Cookie after another cookie ("other=1; hebi8m_locale=en") must keep English even when browser prefers zh-CN
    const keptEn = execInlineScript(enByCookie.html, "other=1; hebi8m_locale=en", ["zh-CN"]);
    expect(keptEn).toMatchObject({ lang: "en", l: "en", button: "Retry" });

    // Older browser without cookieStore: zh HTML flips to English when cookie has a preceding entry
    const flippedToEn = execInlineScript(zhDefault.html, "theme=dark; hebi8m_locale=en", ["zh-CN"]);
    expect(flippedToEn).toMatchObject({ lang: "en", l: "en", button: "Retry" });

    // Inline script matches resolveLocale for ["fr-FR", "zh-CN"] -> zh and ["fr-FR", "ja-JP"] -> en
    const frZhInline = execInlineScript(enByCookie.html, "", ["fr-FR", "zh-CN"]);
    expect(frZhInline).toMatchObject({ lang: "zh-CN", l: "zh", button: "重试" });
    const frJaInline = execInlineScript(zhDefault.html, "", ["fr-FR", "ja-JP"]);
    expect(frJaInline).toMatchObject({ lang: "en", l: "en", button: "Retry" });
  });
});
