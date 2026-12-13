import { Eye, Swords } from "lucide-react";
import { ACADEMY_MATCHUP_BRIEFS } from "../../data/academyKnowledge";
import { focusRingClass, type AcademyTranslator } from "./useAcademyDict";

interface MatchupsTabProps {
  t: AcademyTranslator;
  focusedId: string | null;
}

export function MatchupsTab({ t, focusedId }: MatchupsTabProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {ACADEMY_MATCHUP_BRIEFS.map((m) => {
        const domId = `matchup-${m.id.toLowerCase()}`;
        const sideA = m.id.charAt(0);
        const sideB = m.id.charAt(2);
        return (
          <section
            key={m.id}
            id={domId}
            className={`rounded-2xl border border-slate-800 bg-[#111827] p-6${focusRingClass(focusedId, domId)}`}
          >
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
              <Swords className="h-5 w-5 text-sky-300" />
              {m.id}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(m.tempoDynamicKey)}</p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-sky-500/25 bg-[#0c1322] p-3.5">
                <div className="text-[11px] font-black tracking-wide text-sky-300">{sideA} PLAN</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  {t(m.beginnerPlanSideAKey)}
                </p>
              </div>
              <div className="rounded-xl border border-purple-500/25 bg-[#0c1322] p-3.5">
                <div className="text-[11px] font-black tracking-wide text-purple-300">
                  {sideB} PLAN
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  {t(m.beginnerPlanSideBKey)}
                </p>
              </div>
            </div>

            <h3 className="mt-4 flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-amber-300 uppercase">
              <Eye className="h-4 w-4" /> Scout
            </h3>
            <ul className="mt-2 space-y-2">
              {m.scoutingRedFlags.map((flag, i) => (
                <li
                  key={`${m.id}-${i}`}
                  className="rounded-lg border border-slate-800 bg-[#0c1322] px-3.5 py-2.5 text-xs"
                >
                  <span className="font-mono-tabular font-bold text-amber-200">{flag.checkWindow}</span>
                  <span className="mt-1 block text-slate-300">{t(flag.observationKey)}</span>
                  <span className="mt-0.5 block text-emerald-200/90">{t(flag.immediateReactionKey)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
