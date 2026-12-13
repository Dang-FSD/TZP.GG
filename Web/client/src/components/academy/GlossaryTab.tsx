import { useEffect, useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import {
  ACADEMY_GLOSSARY,
  ACADEMY_GLOSSARY_UI_KEYS,
  type GlossaryCategory,
} from "../../data/academyKnowledge";
import { focusRingClass, normalizeSearch, type AcademyTranslator } from "./useAcademyDict";

interface GlossaryTabProps {
  t: AcademyTranslator;
  focusedId: string | null;
}

type GlossaryFilter = GlossaryCategory | "all";

const FILTERS: Array<{ id: GlossaryFilter; labelKey: string }> = [
  { id: "all", labelKey: ACADEMY_GLOSSARY_UI_KEYS.filterAll },
  { id: "strategy_tempo", labelKey: ACADEMY_GLOSSARY_UI_KEYS.filterStrategy },
  { id: "combat_micro", labelKey: ACADEMY_GLOSSARY_UI_KEYS.filterCombat },
  { id: "economy_map_defense", labelKey: ACADEMY_GLOSSARY_UI_KEYS.filterEconomy },
];

export function GlossaryTab({ t, focusedId }: GlossaryTabProps) {
  const ui = ACADEMY_GLOSSARY_UI_KEYS;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GlossaryFilter>("all");

  useEffect(() => {
    if (!focusedId) return;
    const term = ACADEMY_GLOSSARY.find((g) => g.id === focusedId);
    if (term) {
      setFilter(term.category);
      setQuery("");
    }
  }, [focusedId]);

  const results = useMemo(() => {
    const q = normalizeSearch(query.trim());
    return ACADEMY_GLOSSARY.filter((term) => {
      if (filter !== "all" && term.category !== filter) return false;
      if (!q) return true;
      const haystack = normalizeSearch(
        [
          term.canonicalEn,
          ...term.aliases,
          t(term.shortDefKey),
          t(term.inGameExampleKey),
        ].join(" "),
      );
      return q.split(/\s+/).every((part) => haystack.includes(part));
    });
  }, [query, filter, t]);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <BookOpen className="h-5 w-5 text-sky-300" />
          {t(ui.title)}
        </h2>
        <p className="mt-1 text-xs text-slate-400">{t(ui.subtitle)}</p>

        <label className="relative mt-4 block">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(ui.searchPlaceholder)}
            className="w-full rounded-xl border border-slate-700 bg-[#0c1322] py-2.5 pr-3 pl-9 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </label>
        <p className="mt-1.5 text-[11px] text-slate-500">{t(ui.searchHint)}</p>

        <div className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition ${
                filter === f.id
                  ? "bg-sky-500/20 text-sky-200 ring-sky-400/50"
                  : "bg-[#0c1322] text-slate-300 ring-slate-700 hover:text-white"
              }`}
            >
              {t(f.labelKey)}
            </button>
          ))}
        </div>
      </section>

      {results.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-700 bg-[#111827] p-6 text-center text-sm text-slate-400">
          {t(ui.empty)}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {results.map((term) => (
            <article
              key={term.id}
              id={term.id}
              className={`rounded-xl border border-slate-800 bg-[#111827] p-4${focusRingClass(focusedId, term.id)}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-extrabold text-white">{term.canonicalEn}</h3>
                <span className="font-mono-tabular text-[10px] tracking-wide text-slate-500 uppercase">
                  {term.category}
                </span>
              </div>
              {term.aliases.length > 0 ? (
                <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                  {term.aliases.join(" · ")}
                </p>
              ) : null}
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{t(term.shortDefKey)}</p>
              <p className="mt-2 rounded-lg bg-[#0c1322] px-3 py-2 text-[11px] leading-relaxed text-slate-400">
                <span className="font-bold text-sky-300">{t(ui.exampleLabel)}</span>{" "}
                {t(term.inGameExampleKey)}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
