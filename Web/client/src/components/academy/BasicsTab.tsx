import { AlertTriangle, Settings2, Swords } from "lucide-react";
import {
  ACADEMY_CLIENT_SETTINGS,
  ACADEMY_COMBAT_RULE_KEYS,
  ACADEMY_CONCEPTS,
  ACADEMY_DAY0_GUIDE_KEYS,
  ACADEMY_TZP_METRIC_ROWS,
  type ClientSettingSpec,
} from "../../data/academyKnowledge";
import { focusRingClass, type AcademyTranslator } from "./useAcademyDict";

interface BasicsTabProps {
  t: AcademyTranslator;
  focusedId: string | null;
}

function stateBadgeKey(setting: ClientSettingSpec): string {
  if (setting.recommendedState === "OFF") return ACADEMY_DAY0_GUIDE_KEYS.stateOff;
  if (setting.recommendedState === "ALWAYS") return ACADEMY_DAY0_GUIDE_KEYS.stateAlways;
  return ACADEMY_DAY0_GUIDE_KEYS.stateOn;
}

export function BasicsTab({ t, focusedId }: BasicsTabProps) {
  const day0 = ACADEMY_CONCEPTS.find((c) => c.id === "concept-day0-setup-and-f2");
  const rest = ACADEMY_CONCEPTS.filter((c) => c.id !== "concept-day0-setup-and-f2");
  const guide = ACADEMY_DAY0_GUIDE_KEYS;

  return (
    <div className="space-y-6">
      {day0 ? (
        <section
          id={day0.id}
          className={`rounded-2xl border border-amber-500/40 bg-[#111827] p-6${focusRingClass(focusedId, day0.id)}`}
        >
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
            <Settings2 className="h-5 w-5 text-amber-300" />
            {t(day0.titleKey)}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(day0.summaryKey)}</p>
          <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-100">
            {t(day0.keyTakeawayKey)}
          </p>

          <h3 className="mt-5 text-sm font-extrabold text-white">{t(guide.checklistTitle)}</h3>
          <p className="mt-1 text-xs text-slate-400">{t(guide.checklistIntro)}</p>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {ACADEMY_CLIENT_SETTINGS.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-800 bg-[#0c1322] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-white">{s.settingNameEn}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                      s.recommendedState === "OFF"
                        ? "bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40"
                        : "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40"
                    }`}
                  >
                    {t(stateBadgeKey(s))}
                  </span>
                </div>
                <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                  {s.menuPathEn}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {t(s.whyItMattersKey)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#0c1322] p-4">
              <h4 className="text-xs font-extrabold tracking-wide text-sky-300 uppercase">
                {t(guide.gridTitle)}
              </h4>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{t(guide.gridBody)}</p>
              <p className="mt-2 text-xs text-slate-400">{t(guide.gridMobaTip)}</p>
              <h5 className="mt-3 text-xs font-bold text-white">{t(guide.stealTitle)}</h5>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{t(guide.stealBody)}</p>
            </div>
            <div className="rounded-xl border border-rose-500/25 bg-[#0c1322] p-4">
              <h4 className="text-xs font-extrabold tracking-wide text-rose-300 uppercase">
                {t(guide.f2Title)}
              </h4>
              <p className="mt-2 text-xs text-slate-300">{t(guide.f2Intro)}</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-rose-200/90">
                <li>{t(guide.f2Disaster0)}</li>
                <li>{t(guide.f2Disaster1)}</li>
                <li>{t(guide.f2Disaster2)}</li>
              </ul>
              <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-emerald-200/90">
                <li>{t(guide.f2Step0)}</li>
                <li>{t(guide.f2Step1)}</li>
                <li>{t(guide.f2Step2)}</li>
              </ul>
            </div>
          </div>

          {day0.commonMistakeKey ? (
            <p className="mt-4 flex gap-2 text-xs text-slate-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              {t(day0.commonMistakeKey)}
            </p>
          ) : null}
        </section>
      ) : null}

      {rest.map((c) => (
        <section
          key={c.id}
          id={c.id}
          className={`rounded-2xl border border-slate-800 bg-[#111827] p-6${focusRingClass(focusedId, c.id)}`}
        >
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
            <Swords className="h-5 w-5 text-sky-300" />
            {t(c.titleKey)}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(c.summaryKey)}</p>
          <p className="mt-2 rounded-xl border border-sky-500/25 bg-sky-950/20 px-3.5 py-2.5 text-xs text-sky-100">
            {t(c.keyTakeawayKey)}
          </p>

          {c.id === "concept-combat-essentials" ? (
            <ul className="mt-4 space-y-2">
              {ACADEMY_COMBAT_RULE_KEYS.map((k) => (
                <li
                  key={k}
                  className="rounded-lg border border-slate-800 bg-[#0c1322] px-3.5 py-2.5 text-xs leading-relaxed text-slate-300"
                >
                  {t(k)}
                </li>
              ))}
            </ul>
          ) : null}

          {c.id === "concept-tzp-metrics" ? (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full min-w-[640px] text-left text-xs">
                <tbody>
                  {ACADEMY_TZP_METRIC_ROWS.map((row) => (
                    <tr key={row.id} className="border-b border-slate-800 last:border-0">
                      <td className="w-44 px-3.5 py-2.5 font-extrabold text-white align-top">
                        {t(row.labelKey)}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-300 align-top">{t(row.descKey)}</td>
                      <td className="w-64 px-3.5 py-2.5 text-emerald-200 align-top">
                        {t(row.targetKey)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {c.commonMistakeKey ? (
            <p className="mt-3 flex gap-2 text-xs text-slate-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              {t(c.commonMistakeKey)}
            </p>
          ) : null}
        </section>
      ))}
    </div>
  );
}
