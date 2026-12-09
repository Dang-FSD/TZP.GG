export function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export async function sha256File(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function raceBadgeClass(race: string): string {
  switch (race) {
    case "Terran":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    case "Zerg":
      return "bg-purple-500/15 text-purple-300 border-purple-500/30";
    case "Protoss":
      return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    default:
      return "bg-slate-500/15 text-slate-300 border-slate-500/30";
  }
}

export function gradeColorClass(grade: string | null | undefined): string {
  switch (grade) {
    case "S":
      return "from-amber-400 to-yellow-300 text-slate-950 shadow-amber-500/30";
    case "A":
      return "from-emerald-400 to-teal-300 text-slate-950 shadow-emerald-500/30";
    case "B":
      return "from-sky-400 to-cyan-300 text-slate-950 shadow-sky-500/30";
    case "C":
      return "from-indigo-400 to-violet-300 text-slate-950 shadow-indigo-500/30";
    default:
      return "from-rose-400 to-orange-300 text-slate-950 shadow-rose-500/30";
  }
}

const LOWER_IS_BETTER_DRILL_METRICS = new Set([
  "supply_block_before_6m_sec",
  "total_supply_block_sec",
  "avg_unspent_minerals_early",
]);

export function formatDrillMetricLabel(metricKey: string, locale: "vi" | "en"): string {
  const isVi = locale === "vi";
  switch (metricKey) {
    case "workers_at_5m":
      return isVi ? "Dân tại phút 05:00" : "Workers @ 05:00";
    case "workers_at_7m":
      return isVi ? "Dân tại phút 07:00" : "Workers @ 07:00";
    case "supply_block_before_6m_sec":
      return isVi ? "Kẹt Supply trước 06:00" : "Supply Block < 06:00";
    case "total_supply_block_sec":
      return isVi ? "Tổng thời gian kẹt Supply" : "Total Supply Block";
    case "spending_quotient":
      return isVi ? "Chỉ số tiêu tiền (SQ)" : "Spending Quotient (SQ)";
    case "avg_unspent_minerals_early":
      return isVi ? "Khoáng sản tồn đầu trận" : "Avg Early Unspent Minerals";
    case "macro_mechanic_efficiency_pct":
      return isVi ? "Hiệu suất kỹ năng Macro" : "Macro Mechanic Efficiency";
    default:
      return metricKey;
  }
}

export function formatDrillMetricTarget(
  metricKey: string,
  targetValue: number,
  locale: "vi" | "en",
): string {
  const label = formatDrillMetricLabel(metricKey, locale);
  const op = LOWER_IS_BETTER_DRILL_METRICS.has(metricKey) ? "<=" : ">=";
  const unit =
    metricKey === "supply_block_before_6m_sec" || metricKey === "total_supply_block_sec"
      ? "s"
      : metricKey === "macro_mechanic_efficiency_pct"
        ? "%"
        : "";
  return `${label} ${op} ${targetValue}${unit}`;
}
