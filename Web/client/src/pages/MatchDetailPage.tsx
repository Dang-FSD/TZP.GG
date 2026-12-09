import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import type { Locale, MatchDetailResponseDTO } from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { MatchDetailView } from "../components/coach/MatchDetailView";
import { api } from "../lib/api";

interface MatchDetailPageProps {
  mode: "demo" | "owned" | "shared";
}

export function MatchDetailPage({ mode }: MatchDetailPageProps) {
  const { userMatchId, shareId } = useParams();
  const { locale } = useAuth();
  const isVi = locale === "vi";

  const [detail, setDetail] = useState<MatchDetailResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (overrideLocale?: Locale) => {
      const activeLoc = overrideLocale ?? locale;
      setLoading(true);
      setError(null);
      try {
        if (mode === "demo") {
          setDetail(await api.getDemoMatch(activeLoc));
        } else if (mode === "shared" && shareId) {
          setDetail(await api.getSharedMatch(shareId, activeLoc));
        } else if (mode === "owned" && userMatchId) {
          setDetail(await api.getMatchDetail(userMatchId, activeLoc));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load match report");
      } finally {
        setLoading(false);
      }
    },
    [mode, shareId, userMatchId, locale],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Dynamic OpenGraph & Document Title metadata for shared & owned match reports
  useEffect(() => {
    if (!detail) return;
    const est = detail.analysis?.deterministicSummary?.estimated_performance_rank;
    const overallLbl = est?.overall_rank?.display_label ?? est?.display_label ?? "";
    const macroLbl = est?.macro_rank?.display_label ?? "";
    const microLbl = est?.micro_rank?.display_label ?? "";
    const verdict = detail.analysis?.aiReport?.headline_verdict ?? "";

    const title = `TZP.GG · ${detail.match.metadata.matchup} · ${detail.match.metadata.mapName}${
      overallLbl ? ` (${overallLbl})` : ""
    }`;
    const desc = [
      overallLbl ? `Overall ${overallLbl}` : null,
      macroLbl ? `Macro ${macroLbl}` : null,
      microLbl ? `Micro ${microLbl}` : null,
      verdict,
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 240);

    document.title = title;
    const setMeta = (attr: "property" | "name", key: string, content: string) => {
      if (!content) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    };
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", desc);
    setMeta("name", "description", desc);
    return () => {
      document.title = "TZP.GG — StarCraft II AI Coach & Replay Analytics";
    };
  }, [detail]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
        <span className="text-sm">{isVi ? "Đang tải dữ liệu mổ băng..." : "Loading replay report..."}</span>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-950/20 p-8 text-center">
        <p className="text-sm font-semibold text-rose-300">{error || "Report not found."}</p>
        <Link
          to="/upload"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isVi ? "Về trang Upload" : "Back to Upload"}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Link
        to="/upload"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-sky-300"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {isVi ? "Quay lại Upload & Lịch sử" : "Back to Upload & History"}
      </Link>

      <MatchDetailView
        detail={detail}
        onRefresh={load}
        readOnlyShare={mode === "shared"}
      />
    </div>
  );
}
