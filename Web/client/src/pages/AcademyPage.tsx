import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, Compass, Crosshair, PlayCircle, Sparkles, Swords, Target } from "lucide-react";
import { useAuth } from "../app/AuthContext";
import {
  ACADEMY_PAGE_KEYS,
  type AcademyTabId,
  type LearningStageId,
  type PlayableRace,
} from "../data/academyKnowledge";
import { useAcademyDict } from "../components/academy/useAcademyDict";
import { BasicsTab } from "../components/academy/BasicsTab";
import { RacesTab } from "../components/academy/RacesTab";
import { MatchupsTab } from "../components/academy/MatchupsTab";
import { GlossaryTab } from "../components/academy/GlossaryTab";
import { RoadmapTab } from "../components/academy/RoadmapTab";

const VALID_TABS: readonly AcademyTabId[] = ["basics", "races", "matchups", "glossary", "roadmap"];
const VALID_STAGES: readonly LearningStageId[] = ["day1", "bronze_gold", "plat_diamond", "master_plus"];
const VALID_RACES: readonly PlayableRace[] = ["Terran", "Zerg", "Protoss"];

function normalizeTab(raw: string | null): AcademyTabId | null {
  if (!raw) return null;
  const value = raw.toLowerCase();
  if (value === "b2gm") return "roadmap";
  return (VALID_TABS as readonly string[]).includes(value) ? (value as AcademyTabId) : null;
}

function inferTabFromFocus(focus: string | null): AcademyTabId | null {
  if (!focus) return null;
  if (focus.startsWith("concept-")) return "basics";
  if (focus.startsWith("matchup-")) return "matchups";
  if (focus.startsWith("stage-")) return "roadmap";
  if (focus.startsWith("term-")) return "glossary";
  if (focus.startsWith("race-")) return "races";
  return null;
}

function normalizeRace(raw: string | null): PlayableRace | null {
  if (!raw) return null;
  const hit = VALID_RACES.find((r) => r.toLowerCase() === raw.toLowerCase());
  return hit ?? null;
}

function stageFromFocus(focus: string | null): LearningStageId | null {
  if (!focus?.startsWith("stage-")) return null;
  const id = focus.slice("stage-".length);
  return (VALID_STAGES as readonly string[]).includes(id) ? (id as LearningStageId) : null;
}

export function AcademyPage() {
  const { locale } = useAuth();
  const { t, ready } = useAcademyDict(locale);
  const [searchParams, setSearchParams] = useSearchParams();
  const keys = ACADEMY_PAGE_KEYS;

  const tabParam = normalizeTab(searchParams.get("tab"));
  const focusParam = searchParams.get("focus");
  const raceParam = normalizeRace(searchParams.get("race"));

  const [activeTab, setActiveTab] = useState<AcademyTabId>(
    () => tabParam ?? inferTabFromFocus(focusParam) ?? "basics",
  );
  const [focusedId, setFocusedId] = useState<string | null>(focusParam);
  const [selectedRace, setSelectedRace] = useState<PlayableRace>(() => raceParam ?? "Terran");
  const [selectedStage, setSelectedStage] = useState<LearningStageId>(
    () => stageFromFocus(focusParam) ?? "day1",
  );
  const scrolledForRef = useRef<string | null>(null);

  // Keep state in sync when an external / shared deep-link changes the URL.
  useEffect(() => {
    const nextTab = tabParam ?? inferTabFromFocus(focusParam);
    if (nextTab) setActiveTab(nextTab);
    setFocusedId(focusParam);
    if (raceParam) setSelectedRace(raceParam);
    const stage = stageFromFocus(focusParam);
    if (stage) setSelectedStage(stage);
    scrolledForRef.current = null;
  }, [searchParams]);

  // Smooth-scroll to the deep-linked element once the lazy dict is ready.
  useEffect(() => {
    if (!ready || !focusParam) return;
    if (scrolledForRef.current === focusParam) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(focusParam);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        scrolledForRef.current = focusParam;
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [ready, focusParam, activeTab]);

  // Fade the highlight ring after a few seconds (scroll position stays).
  useEffect(() => {
    if (!focusedId) return;
    const timer = window.setTimeout(() => setFocusedId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [focusedId]);

  const goTab = (tab: AcademyTabId) => {
    setActiveTab(tab);
    setFocusedId(null);
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    if (tab !== "races") next.delete("race");
    setSearchParams(next, { replace: true });
  };

  const goRace = (race: PlayableRace) => {
    setSelectedRace(race);
    const next = new URLSearchParams(searchParams);
    next.set("tab", "races");
    next.set("race", race);
    setSearchParams(next, { replace: true });
  };

  const tabs: Array<{ id: AcademyTabId; labelKey: string; subKey: string; icon: typeof BookOpen }> = [
    { id: "basics", labelKey: keys.tabBasics, subKey: keys.tabBasicsSub, icon: BookOpen },
    { id: "races", labelKey: keys.tabRaces, subKey: keys.tabRacesSub, icon: Crosshair },
    { id: "matchups", labelKey: keys.tabMatchups, subKey: keys.tabMatchupsSub, icon: Swords },
    { id: "glossary", labelKey: keys.tabGlossary, subKey: keys.tabGlossarySub, icon: Compass },
    { id: "roadmap", labelKey: keys.tabRoadmap, subKey: keys.tabRoadmapSub, icon: Target },
  ];

  if (!ready) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <p className="animate-pulse text-sm text-slate-400">
          {locale === "vi" ? "Đang tải Học viện…" : "Loading Academy…"}
        </p>
        <div className="mt-4 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-800/50" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-3 py-1 text-[11px] font-black tracking-widest text-sky-300 ring-1 ring-sky-500/30">
            <Sparkles className="h-3 w-3" />
            {t(keys.badge)}
          </div>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white">{t(keys.title)}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{t(keys.subtitle)}</p>
        </div>
        <Link
          to="/demo"
          className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-sky-400"
        >
          <PlayCircle className="h-4 w-4" />
          {t(keys.demoCta)}
        </Link>
      </div>

      {focusedId ? (
        <p className="mt-4 rounded-xl border border-sky-500/30 bg-sky-950/30 px-3.5 py-2 text-xs text-sky-200">
          {t(keys.focusHint)} <span className="font-mono-tabular text-sky-300">#{focusedId}</span>
        </p>
      ) : null}

      <div className="mt-6 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Academy">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => goTab(tab.id)}
              className={`min-w-44 shrink-0 rounded-xl border px-3.5 py-3 text-left transition ${
                active
                  ? "border-sky-400/60 bg-sky-950/40 text-white"
                  : "border-slate-800 bg-[#0c1322] text-slate-300 hover:border-slate-600"
              }`}
            >
              <span className="flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap">
                <Icon className="h-4 w-4 shrink-0" />
                {t(tab.labelKey)}
              </span>
              <span className="mt-1 block text-[10px] whitespace-nowrap text-slate-500">
                {t(tab.subKey)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {activeTab === "basics" ? <BasicsTab t={t} focusedId={focusedId} /> : null}
        {activeTab === "races" ? (
          <RacesTab
            t={t}
            focusedId={focusedId}
            selectedRace={selectedRace}
            onSelectRace={goRace}
          />
        ) : null}
        {activeTab === "matchups" ? <MatchupsTab t={t} focusedId={focusedId} /> : null}
        {activeTab === "glossary" ? <GlossaryTab t={t} focusedId={focusedId} /> : null}
        {activeTab === "roadmap" ? (
          <RoadmapTab
            t={t}
            focusedId={focusedId}
            selectedStage={selectedStage}
            onSelectStage={setSelectedStage}
          />
        ) : null}
      </div>
    </div>
  );
}

export default AcademyPage;
