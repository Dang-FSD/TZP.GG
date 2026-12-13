import { Brain, CheckCircle2, ExternalLink, Gamepad2, PlayCircle, ShieldOff, Target } from "lucide-react";
import {
  ACADEMY_ARCADE_MAPS,
  ACADEMY_LEARNING_STAGES,
  ACADEMY_ROADMAP_UI_KEYS,
  type LearningStageId,
} from "../../data/academyKnowledge";
import { focusRingClass, type AcademyTranslator } from "./useAcademyDict";

interface RoadmapTabProps {
  t: AcademyTranslator;
  focusedId: string | null;
  selectedStage: LearningStageId;
  onSelectStage: (stage: LearningStageId) => void;
}

export function RoadmapTab({ t, focusedId, selectedStage, onSelectStage }: RoadmapTabProps) {
  const ui = ACADEMY_ROADMAP_UI_KEYS;

  const pickStage = (stage: LearningStageId) => {
    onSelectStage(stage);
    requestAnimationFrame(() => {
      document
        .getElementById(`stage-${stage}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="text-lg font-extrabold text-white">{t(ui.stagePickerTitle)}</h2>
        <p className="mt-1 text-xs text-slate-400">{t(ui.stagePickerHint)}</p>
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {ACADEMY_LEARNING_STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              onClick={() => pickStage(stage.id)}
              className={`rounded-xl border px-3.5 py-3 text-left transition ${
                stage.id === selectedStage
                  ? "border-sky-400/60 bg-sky-950/30 text-white"
                  : "border-slate-800 bg-[#0c1322] text-slate-300 hover:border-slate-600"
              }`}
            >
              <span className="block text-xs font-extrabold">{t(stage.titleKey)}</span>
              <span className="mt-1 block font-mono-tabular text-[10px] text-slate-500">
                {stage.targetLeagues.join(" · ")}
              </span>
            </button>
          ))}
        </div>
      </section>

      {ACADEMY_LEARNING_STAGES.map((stage) => {
        const domId = `stage-${stage.id}`;
        return (
          <section
            key={stage.id}
            id={domId}
            className={`rounded-2xl border bg-[#111827] p-6 ${
              stage.id === selectedStage ? "border-sky-500/40" : "border-slate-800"
            }${focusRingClass(focusedId, domId)}`}
          >
            <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
              <Target className="h-5 w-5 text-sky-300" />
              {t(stage.titleKey)}
            </h3>
            <p className="mt-1 font-mono-tabular text-[11px] text-slate-500">
              {stage.targetLeagues.join(" · ")}
            </p>

            <h4 className="mt-4 text-xs font-extrabold tracking-wide text-emerald-300 uppercase">
              {t(ui.focusTitle)}
            </h4>
            <ul className="mt-2 space-y-1.5">
              {stage.focusChecklistKeys.map((k) => (
                <li key={k} className="flex gap-2 text-sm text-slate-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  {t(k)}
                </li>
              ))}
            </ul>

            <div className="mt-4 rounded-xl border border-dashed border-amber-500/40 bg-amber-950/15 px-4 py-3.5">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-amber-300 uppercase">
                <ShieldOff className="h-4 w-4" />
                {t(ui.ignoreTitle)}
              </h4>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-100/90">
                {stage.permissionToIgnoreKeys.map((k) => (
                  <li key={k}>{t(k)}</li>
                ))}
              </ul>
            </div>

            <h4 className="mt-4 text-xs font-extrabold tracking-wide text-slate-400 uppercase">
              {t(ui.drillsTitle)}
            </h4>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {stage.recommendedDrills.map((d) => (
                <span
                  key={d}
                  className="rounded-md bg-sky-500/10 px-2 py-1 font-mono-tabular text-[11px] text-sky-200 ring-1 ring-sky-500/25"
                >
                  {d}
                </span>
              ))}
            </div>

            {stage.curatedVideoAnchor ? (
              <a
                href={stage.curatedVideoAnchor.url}
                target="_blank"
                rel="noreferrer"
                className="mt-4 flex items-center gap-2 text-xs font-bold text-sky-300 hover:text-sky-200"
              >
                <PlayCircle className="h-4 w-4" />
                {stage.curatedVideoAnchor.creator}
                <ExternalLink className="h-3 w-3" />
                <span className="font-normal text-slate-400">{t(stage.curatedVideoAnchor.noteKey)}</span>
              </a>
            ) : null}
          </section>
        );
      })}

      <section className="rounded-2xl border border-indigo-500/30 bg-[#111827] p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <Brain className="h-5 w-5 text-indigo-300" />
          {t(ui.anxietyTitle)}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(ui.anxietyBody)}</p>
        <p className="mt-2 rounded-xl bg-[#0c1322] px-3.5 py-2.5 text-xs leading-relaxed text-indigo-100">
          {t(ui.anxietyUnranked)}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">{t(ui.anxietyDrill)}</p>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <Gamepad2 className="h-5 w-5 text-emerald-300" />
          {t(ui.arcadeTitle)}
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          {t(ui.arcadeIntro)} {t(ui.arcadeHowToFind)}
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {ACADEMY_ARCADE_MAPS.map((map) => (
            <div key={map.id} className="rounded-xl border border-slate-800 bg-[#0c1322] p-4">
              <div className="text-sm font-extrabold text-white">{map.exactArcadeNameEn}</div>
              <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                {map.targetStages.join(" · ")}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{t(map.purposeKey)}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-emerald-200/90">
                {t(map.howToPracticeKey)}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="text-lg font-extrabold text-white">{t(ui.b2gmTitle)}</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(ui.b2gmBody)}</p>
        <h3 className="mt-4 text-xs font-extrabold tracking-wide text-slate-400 uppercase">
          {t(ui.b2gmRoutineTitle)}
        </h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-200">
          <li>{t(ui.b2gmRoutine0)}</li>
          <li>{t(ui.b2gmRoutine1)}</li>
          <li>{t(ui.b2gmRoutine2)}</li>
        </ol>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-sky-500/25 bg-[#0c1322] p-4">
            <h4 className="text-sm font-extrabold text-white">{t(ui.vibeTitle)}</h4>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{t(ui.vibeBody)}</p>
            <p className="mt-1.5 text-xs text-sky-200">{t(ui.vibeBestFor)}</p>
            <a
              href="https://www.youtube.com/@ViBElol"
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:text-sky-200"
            >
              {t(ui.vibeCta)} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0c1322] p-4">
            <h4 className="text-sm font-extrabold text-white">{t(ui.pigTitle)}</h4>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{t(ui.pigBody)}</p>
            <p className="mt-1.5 text-xs text-amber-200/90">{t(ui.pigNote)}</p>
            <a
              href="https://www.youtube.com/@PiGStySun"
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:text-sky-200"
            >
              {t(ui.pigCta)} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
