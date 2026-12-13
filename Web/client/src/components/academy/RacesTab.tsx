import { Shield } from "lucide-react";
import {
  ACADEMY_ARMOR_TAGS,
  ACADEMY_RACE_GUIDES,
  type PlayableRace,
} from "../../data/academyKnowledge";
import { focusRingClass, type AcademyTranslator } from "./useAcademyDict";

interface RacesTabProps {
  t: AcademyTranslator;
  focusedId: string | null;
  selectedRace: PlayableRace;
  onSelectRace: (race: PlayableRace) => void;
}

const RACE_ACCENT: Record<PlayableRace, string> = {
  Terran: "border-sky-500/50 text-sky-300 bg-sky-500/10",
  Zerg: "border-purple-500/50 text-purple-300 bg-purple-500/10",
  Protoss: "border-amber-500/50 text-amber-300 bg-amber-500/10",
};

export function RacesTab({ t, focusedId, selectedRace, onSelectRace }: RacesTabProps) {
  const guide = ACADEMY_RACE_GUIDES.find((g) => g.id === selectedRace) ?? ACADEMY_RACE_GUIDES[0];
  const raceDomId = `race-${guide.id.toLowerCase()}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Race">
        {ACADEMY_RACE_GUIDES.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={g.id === selectedRace}
            onClick={() => onSelectRace(g.id)}
            className={`rounded-full px-4 py-2 text-sm font-extrabold ring-1 transition ${
              g.id === selectedRace
                ? RACE_ACCENT[g.id]
                : "border-slate-700 bg-[#0c1322] text-slate-300 ring-slate-700 hover:text-white"
            }`}
          >
            {g.id}
          </button>
        ))}
      </div>

      <section
        id={raceDomId}
        className={`rounded-2xl border border-slate-800 bg-[#111827] p-6${focusRingClass(focusedId, raceDomId)}`}
      >
        <h2 className="text-lg font-extrabold text-white">{guide.id}</h2>
        <p className="mt-1 text-sm font-semibold text-sky-300">{t(guide.taglineKey)}</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(guide.identityKey)}</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#0c1322] p-4">
            <h3 className="text-xs font-extrabold tracking-wide text-slate-400 uppercase">
              {t(guide.playstyleFitKey)}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">{t(guide.macroLoopKey)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0c1322] p-4">
            <h3 className="text-xs font-extrabold tracking-wide text-emerald-300 uppercase">
              {t(guide.strengthsKey)}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">{t(guide.watchOutsKey)}</p>
          </div>
        </div>

        <h3 className="mt-5 text-xs font-extrabold tracking-wide text-slate-400 uppercase">
          {guide.id} · Tech Tree
        </h3>
        <div className="mt-2 grid grid-cols-1 gap-3 lg:grid-cols-3">
          {guide.techTree.branches.map((branch) => (
            <div key={branch.branchId} className="rounded-xl border border-slate-800 bg-[#0c1322] p-4">
              <h4 className="text-sm font-extrabold text-white">{t(branch.labelKey)}</h4>
              <ul className="mt-2 space-y-2">
                {branch.steps.map((step) => (
                  <li key={step.structureEn} className="text-xs text-slate-300">
                    <span className="font-bold text-white">{step.structureEn}</span>
                    {step.unlocksUnitsEn.length > 0 ? (
                      <span className="text-slate-400"> → {step.unlocksUnitsEn.join(", ")}</span>
                    ) : null}
                    {step.unlocksKeyNoteKey ? (
                      <span className="block text-slate-500">{t(step.unlocksKeyNoteKey)}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-3 font-mono-tabular text-[11px] text-slate-500">
          {guide.techTree.upgradeHubEn} · {guide.techTree.detectorSourcesEn.join(" / ")}
        </p>

        <h3 className="mt-5 text-xs font-extrabold tracking-wide text-slate-400 uppercase">
          {guide.id} · Units
        </h3>
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
          {guide.coreUnits.map((u) => (
            <div key={u.id} className="rounded-xl border border-slate-800 bg-[#0c1322] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-white">{u.nameEn}</span>
                <span className="font-mono-tabular text-[10px] text-slate-500">
                  {u.tags.join(" · ")}
                  {u.targetsAir ? " · Air" : ""}
                  {u.targetsGround ? " · Ground" : ""}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-300">{t(u.roleKey)}</p>
              <p className="mt-1 text-[11px] text-slate-500">{t(u.positioningTipKey)}</p>
              {u.softCounteredBy.length > 0 ? (
                <p className="mt-1 text-[11px] text-amber-200/80">
                  ⚠ {u.softCounteredBy.join(", ")}
                </p>
              ) : null}
            </div>
          ))}
        </div>

        <div className="mt-4">
          <h4 className="text-xs font-bold text-slate-400">{guide.id} · Structures</h4>
          <div className="mt-2 flex flex-wrap gap-2">
            {guide.coreStructures.map((s) => (
              <span
                key={s.nameEn}
                className="rounded-lg border border-slate-800 bg-[#0c1322] px-2.5 py-1.5 text-[11px] text-slate-300"
                title={t(s.roleKey)}
              >
                <span className="font-bold text-white">{s.nameEn}</span> — {t(s.roleKey)}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <Shield className="h-5 w-5 text-sky-300" />
          Armor Tags
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {ACADEMY_ARMOR_TAGS.map((tag) => (
            <div key={tag.tag} className="rounded-xl border border-slate-800 bg-[#0c1322] p-3.5">
              <div className="text-xs font-extrabold text-white">{t(tag.labelKey)}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{t(tag.ruleOfThumbKey)}</p>
              {tag.strongCounterUnits.length > 0 ? (
                <p className="mt-1.5 font-mono-tabular text-[11px] text-sky-300">
                  {tag.strongCounterUnits.join(" · ")}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
