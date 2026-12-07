import type { Metadata } from "next";
import type { OverviewColumn } from "@/components/ColumnsDialog";
import { ConfigErrorView } from "@/components/ConfigErrorView";
import { Overview, type OverviewData, type OverviewRow } from "@/components/Overview";
import { compileFormula } from "@/indicators/formula-indicators";
import { alertBadges, alertViews } from "@/lib/alert-view";
import { aliasOf } from "@/lib/config";
import { getLocale } from "@/lib/i18n-server";
import { benchLabel, nameOf } from "@/lib/names";
import { overviewStats } from "@/lib/quotes";
import { hasBars, listSymbols, maxSyncedAt } from "@/lib/store";
import { isSynthetic, parseKey, tickerOf } from "@/lib/symbols";
import { syncAll } from "@/lib/sync";
import { listJournals, readConfigSafe } from "@/lib/vault";
import { getViewer } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { alternates: { canonical: "/" } };

const daysAgo = (ms: number) => Math.floor((Date.now() - ms) / 86400000);

export default async function Home() {
  const [viewer, locale] = await Promise.all([getViewer(), getLocale()]);
  const { config, error } = readConfigSafe(viewer.dir, locale);
  if (!config) return <ConfigErrorView error={error} vaultPath={viewer.dir} locale={locale} />;

  const symbols = listSymbols();
  // rows whose price comes from a quote show it, with their changes on today's live bar
  const stats = overviewStats(viewer.vault, config, symbols);
  const firstRun = !hasBars();
  if (firstRun) void syncAll().catch(() => undefined);
  // alerts are personal like notes: a visitor sees none
  const badges = viewer.canWrite ? alertBadges(viewer.vault, config, new Date(), locale) : {};
  const columns: OverviewColumn[] = config.columns.map((c) => ({
    ...c,
    error: compileFormula(c.formula, { aliases: config.aliases }, locale).error,
  }));

  const groups = config.groups.map((g) => ({
    name: g.name,
    items: g.symbols.map((item): OverviewRow => {
      const row = symbols[item.key];
      const itemStats = stats[item.key]?.stats ?? null;
      return {
        key: item.key,
        name: nameOf(config, item.key, row?.name, locale),
        yamlName: item.name,
        ticker: tickerOf(item.key),
        source: isSynthetic(item.key) ? "expr" : parseKey(item.key).source,
        currency: row?.currency ?? null,
        bench: item.bench,
        benchRef: item.bench ? (aliasOf(config.aliases, item.bench) ?? item.bench) : null,
        benchLabel: item.bench ? benchLabel(config, item.bench, symbols[item.bench]?.name, locale) : null,
        stats: itemStats,
        columns: Object.fromEntries(
          config.columns.map((c) => {
            const raw = itemStats?.columns && Object.hasOwn(itemStats.columns, c.id) ? itemStats.columns[c.id] : null;
            return [c.id, typeof raw === "number" && Number.isFinite(raw) ? raw : null];
          }),
        ),
        quote: stats[item.key]?.status ?? null,
        syncError: row?.syncError ?? null,
        badges: badges[item.key] ?? [],
      };
    }),
  }));

  const journal = viewer.shared && !viewer.login ? undefined : listJournals(viewer.dir)[0];
  const notices = config.ignored.length
    ? [
        locale === "en"
          ? `Instance settings (${config.ignored.join(", ")}) in hebi8.yaml only apply in ${viewer.owner}'s vault and are ignored here.`
          : `hebi8.yaml 里的 ${config.ignored.join("、")} 是实例设置，只有 ${viewer.owner} 的 vault 里写的生效，这里忽略`,
      ]
    : [];
  const data: OverviewData = {
    groups,
    periods: config.periods,
    columns,
    updown: config.updown,
    alerts: viewer.canWrite ? alertViews(viewer.vault, config, symbols, locale) : [],
    aliases: config.aliases,
    lastReviewDays: journal ? daysAgo(journal.mtimeMs) : null,
    lastSync: maxSyncedAt(),
    firstRun,
    notices,
    readOnly: !viewer.canWrite,
  };
  return <Overview key={`${viewer.vault}:${viewer.canWrite ? "w" : "r"}`} data={data} />;
}
