import { useId } from "react";
import { useI18n } from "../../i18n";

export type Sc2RankTier =
  | "Bronze"
  | "Silver"
  | "Gold"
  | "Platinum"
  | "Diamond"
  | "Master"
  | "Grandmaster";

export interface ParsedSc2League {
  tier: Sc2RankTier;
  division: 1 | 2 | 3 | null;
  displayLabel: string;
}

export interface RankVisualTheme {
  tier: Sc2RankTier;
  light: string;
  primary: string;
  dark: string;
  trim: string;
  trimHighlight: string;
  coreBg: string;
  glow: string;
  barGradient: string;
  cardBorder: string;
  cardBg: string;
  pillBg: string;
  textColor: string;
}

const RANK_THEMES: Record<Sc2RankTier, RankVisualTheme> = {
  Bronze: {
    tier: "Bronze",
    light: "#E3A36B",
    primary: "#B4692D",
    dark: "#6B3612",
    trim: "#CD7F32",
    trimHighlight: "#F5C69A",
    coreBg: "#231208",
    glow: "rgba(180, 105, 45, 0.42)",
    barGradient: "from-[#B4692D] to-[#E3A36B]",
    cardBorder: "border-orange-700/45",
    cardBg: "from-orange-950/35 via-[#121725] to-[#0b101d]",
    pillBg: "bg-orange-500/20 text-orange-200 ring-1 ring-orange-500/40",
    textColor: "text-orange-300",
  },
  Silver: {
    tier: "Silver",
    light: "#F8FAFC",
    primary: "#CBD5E1",
    dark: "#64748B",
    trim: "#E2E8F0",
    trimHighlight: "#FFFFFF",
    coreBg: "#111827",
    glow: "rgba(203, 213, 225, 0.38)",
    barGradient: "from-[#64748B] to-[#E2E8F0]",
    cardBorder: "border-slate-500/45",
    cardBg: "from-slate-800/45 via-[#121725] to-[#0b101d]",
    pillBg: "bg-slate-400/20 text-slate-100 ring-1 ring-slate-400/40",
    textColor: "text-slate-200",
  },
  Gold: {
    tier: "Gold",
    light: "#FEF08A",
    primary: "#FDE047",
    dark: "#B45309",
    trim: "#FACC15",
    trimHighlight: "#FEF9C3",
    coreBg: "#261604",
    glow: "rgba(250, 204, 21, 0.45)",
    barGradient: "from-[#B45309] via-[#FACC15] to-[#FEF08A]",
    cardBorder: "border-yellow-500/45",
    cardBg: "from-yellow-950/35 via-[#141724] to-[#0b101d]",
    pillBg: "bg-yellow-400/20 text-yellow-200 ring-1 ring-yellow-400/45",
    textColor: "text-yellow-300",
  },
  Platinum: {
    tier: "Platinum",
    light: "#CFFAFE",
    primary: "#67E8F9",
    dark: "#0E7490",
    trim: "#22D3EE",
    trimHighlight: "#ECFEFF",
    coreBg: "#062531",
    glow: "rgba(34, 211, 238, 0.45)",
    barGradient: "from-[#0E7490] via-[#22D3EE] to-[#A5F3FC]",
    cardBorder: "border-cyan-400/45",
    cardBg: "from-cyan-950/35 via-[#0f192b] to-[#0b101d]",
    pillBg: "bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400/45",
    textColor: "text-cyan-300",
  },
  Diamond: {
    tier: "Diamond",
    light: "#DBEAFE",
    primary: "#60A5FA",
    dark: "#1D4ED8",
    trim: "#93C5FD",
    trimHighlight: "#EFF6FF",
    coreBg: "#0B1942",
    glow: "rgba(59, 130, 246, 0.55)",
    barGradient: "from-[#1D4ED8] via-[#3B82F6] to-[#93C5FD]",
    cardBorder: "border-blue-500/50",
    cardBg: "from-blue-950/45 via-[#0f182e] to-[#0b101d]",
    pillBg: "bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/50",
    textColor: "text-blue-300",
  },
  Master: {
    tier: "Master",
    light: "#60A5FA",
    primary: "#3B82F6",
    dark: "#1E3A8A",
    trim: "#FBBF24",
    trimHighlight: "#FEF08A",
    coreBg: "#091538",
    glow: "rgba(59, 130, 246, 0.58)",
    barGradient: "from-[#2563EB] via-[#60A5FA] to-[#FBBF24]",
    cardBorder: "border-amber-400/55",
    cardBg: "from-blue-950/55 via-[#121936] to-[#1a1420]",
    pillBg: "bg-gradient-to-r from-blue-600/35 to-amber-500/25 text-amber-200 ring-1 ring-amber-400/55",
    textColor: "text-amber-300",
  },
  Grandmaster: {
    tier: "Grandmaster",
    light: "#FEF9C3",
    primary: "#F59E0B",
    dark: "#92400E",
    trim: "#FEF08A",
    trimHighlight: "#FFFFFF",
    coreBg: "#291202",
    glow: "rgba(245, 158, 11, 0.68)",
    barGradient: "from-[#D97706] via-[#F59E0B] to-[#FEF08A]",
    cardBorder: "border-amber-300/65",
    cardBg: "from-amber-900/45 via-[#1c160f] to-[#0e1220]",
    pillBg: "bg-amber-400/25 text-amber-100 ring-1 ring-amber-300/65",
    textColor: "text-amber-200",
  },
};

export function parseSc2League(league: string): ParsedSc2League {
  const cleaned = (league || "Bronze 3").trim();
  const lower = cleaned.toLowerCase();

  let tier: Sc2RankTier = "Bronze";
  if (lower.includes("grandmaster") || lower === "gm") tier = "Grandmaster";
  else if (lower.includes("master")) tier = "Master";
  else if (lower.includes("diamond")) tier = "Diamond";
  else if (lower.includes("platinum") || lower.includes("plat")) tier = "Platinum";
  else if (lower.includes("gold")) tier = "Gold";
  else if (lower.includes("silver")) tier = "Silver";
  else tier = "Bronze";

  if (tier === "Grandmaster") {
    return { tier, division: null, displayLabel: "Grandmaster" };
  }

  const numMatch = cleaned.match(/\b([123])\b/);
  const divNum = numMatch ? (Number(numMatch[1]) as 1 | 2 | 3) : null;
  return {
    tier,
    division: divNum,
    displayLabel: divNum ? `${tier} ${divNum}` : tier,
  };
}

export function getRankTheme(league: string): RankVisualTheme {
  const { tier } = parseSc2League(league);
  return RANK_THEMES[tier];
}

export interface Sc2RankBadgeProps {
  league: string;
  label?: string;
  score?: number;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  sm: { width: 52, height: 56, text: "text-[11px]", sub: "text-[10px]", barW: "w-20" },
  md: { width: 68, height: 74, text: "text-xs", sub: "text-[11px]", barW: "w-28" },
  lg: { width: 84, height: 92, text: "text-sm", sub: "text-xs", barW: "w-36" },
};

function divisionToRoman(div: 1 | 2 | 3 | null, isGM: boolean): string {
  if (isGM) return "GM";
  if (div === 1) return "I";
  if (div === 2) return "II";
  if (div === 3) return "III";
  return "";
}

export function Sc2RankBadge({
  league,
  label,
  score,
  size = "md",
  className = "",
}: Sc2RankBadgeProps) {
  const { t } = useI18n();
  const uid = useId().replace(/:/g, "");
  const parsed = parseSc2League(league);
  const theme = RANK_THEMES[parsed.tier];
  const dims = SIZE_MAP[size];

  // SC2 Tier hierarchy: Div 1 = 3 glowing stars, Div 2 = 2 stars, Div 3 = 1 star
  const litStars =
    parsed.tier === "Grandmaster"
      ? 3
      : parsed.division === 1
        ? 3
        : parsed.division === 2
          ? 2
          : parsed.division === 3
            ? 1
            : 0;

  const roman = divisionToRoman(parsed.division, parsed.tier === "Grandmaster");
  const clampedScore = typeof score === "number" ? Math.max(0, Math.min(100, Math.round(score))) : null;

  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <svg
        width={dims.width}
        height={dims.height}
        viewBox="0 0 96 104"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={label ? `${label}: ${parsed.displayLabel}` : parsed.displayLabel}
        style={{ filter: `drop-shadow(0 0 11px ${theme.glow})` }}
        className="shrink-0 select-none"
      >
        <defs>
          <linearGradient id={`metal-${uid}`} x1="16" y1="8" x2="80" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={theme.light} />
            <stop offset="48%" stopColor={theme.primary} />
            <stop offset="100%" stopColor={theme.dark} />
          </linearGradient>
          <linearGradient id={`trim-${uid}`} x1="48" y1="4" x2="48" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={theme.trimHighlight} />
            <stop offset="50%" stopColor={theme.trim} />
            <stop offset="100%" stopColor={theme.dark} />
          </linearGradient>
          <linearGradient id={`core-${uid}`} x1="48" y1="18" x2="48" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={theme.coreBg} />
            <stop offset="100%" stopColor="#050811" />
          </linearGradient>
          <linearGradient id={`facet-${uid}`} x1="28" y1="22" x2="68" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="35%" stopColor={theme.light} />
            <stop offset="100%" stopColor={theme.primary} />
          </linearGradient>
        </defs>

        {/* === 1. BRONZE: Rugged Chamfered Hexagon + Matte Steel Stripes === */}
        {parsed.tier === "Bronze" && (
          <g>
            {/* Outer chamfered hexagon frame */}
            <polygon
              points="48,10 80,26 80,62 48,80 16,62 16,26"
              fill={`url(#metal-${uid})`}
              stroke={`url(#trim-${uid})`}
              strokeWidth="2.4"
              strokeLinejoin="miter"
            />
            {/* Inner dark recessed bevel */}
            <polygon
              points="48,18 72,30 72,58 48,72 24,58 24,30"
              fill={`url(#core-${uid})`}
              stroke={theme.light}
              strokeOpacity="0.45"
              strokeWidth="1.2"
            />
            {/* Corner rivet notches */}
            <path d="M16 32L24 36M80 32L72 36M16 56L24 52M80 56L72 52" stroke={theme.dark} strokeWidth="1.6" />
            {/* Brushed matte steel triple-bar core */}
            <polygon points="32,35 48,29 64,35 64,40 48,34 32,40" fill="#94A3B8" opacity="0.88" />
            <polygon points="30,44 48,38 66,44 66,49 48,43 30,49" fill={`url(#facet-${uid})`} />
            <polygon points="35,53 48,48 61,53 61,57 48,52 35,57" fill="#64748B" opacity="0.9" />
          </g>
        )}

        {/* === 2. SILVER: Chamfered Steel Kite Shield + Sharp Double-V Chevrons === */}
        {parsed.tier === "Silver" && (
          <g>
            <polygon
              points="48,8 80,20 75,58 48,82 21,58 16,20"
              fill={`url(#metal-${uid})`}
              stroke={`url(#trim-${uid})`}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <polygon
              points="48,16 72,25 68,54 48,73 28,54 24,25"
              fill={`url(#core-${uid})`}
              stroke={theme.light}
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            {/* Top specular steel ridge */}
            <polyline points="25,26 48,17 71,26" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="1.5" fill="none" />
            {/* Razor-sharp double-V chevron core */}
            <polygon points="31,32 48,46 65,32 65,39 48,53 31,39" fill={`url(#facet-${uid})`} />
            <polygon points="35,46 48,57 61,46 61,52 48,63 35,52" fill={theme.primary} stroke="#F8FAFC" strokeWidth="0.7" />
          </g>
        )}

        {/* === 3. GOLD: Angular Eagle-Wing Crest + 4-Point Radiant Star === */}
        {parsed.tier === "Gold" && (
          <g>
            {/* Swept angular golden wings */}
            <polygon points="22,25 4,17 10,33 5,41 18,47 14,55 26,56" fill={`url(#metal-${uid})`} stroke={theme.light} strokeWidth="1.1" />
            <polygon points="74,25 92,17 86,33 91,41 78,47 82,55 70,56" fill={`url(#metal-${uid})`} stroke={theme.light} strokeWidth="1.1" />
            {/* Main angular crest frame */}
            <polygon
              points="48,10 74,22 72,56 48,80 24,56 22,22"
              fill={`url(#metal-${uid})`}
              stroke={`url(#trim-${uid})`}
              strokeWidth="2.4"
            />
            <polygon
              points="48,17 67,27 65,53 48,71 31,53 29,27"
              fill={`url(#core-${uid})`}
              stroke={theme.light}
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            {/* 4-point solar star */}
            <polygon
              points="48,23 53,39 67,44 53,49 48,65 43,49 29,44 43,39"
              fill={`url(#facet-${uid})`}
              stroke="#FEF9C3"
              strokeWidth="1"
            />
            <polygon points="48,34 51,44 48,54 45,44" fill="#FFFFFF" opacity="0.85" />
          </g>
        )}

        {/* === 4. PLATINUM: Expanded Crystal Hexagon + Multi-Faceted Prism Core === */}
        {parsed.tier === "Platinum" && (
          <g>
            {/* Sci-fi side stabilizers */}
            <polygon points="18,30 6,38 11,55 21,54" fill={`url(#trim-${uid})`} opacity="0.9" />
            <polygon points="78,30 90,38 85,55 75,54" fill={`url(#trim-${uid})`} opacity="0.9" />
            {/* Expanded faceted octagon-hex crystal frame */}
            <polygon
              points="48,8 78,24 82,52 66,72 48,82 30,72 14,52 18,24"
              fill={`url(#metal-${uid})`}
              stroke={`url(#trim-${uid})`}
              strokeWidth="2.3"
            />
            <polygon
              points="48,16 71,28 74,50 61,66 48,74 35,66 22,50 25,28"
              fill={`url(#core-${uid})`}
              stroke={theme.light}
              strokeOpacity="0.6"
              strokeWidth="1.2"
            />
            {/* Faceted platinum crystal core */}
            <polygon points="48,24 63,34 63,52 48,63 33,52 33,34" fill={`url(#facet-${uid})`} stroke="#ECFEFF" strokeWidth="1.2" />
            <polygon points="48,24 63,34 48,44 33,34" fill="#FFFFFF" opacity="0.4" />
            <polygon points="48,44 63,52 48,63 33,52" fill="#0E7490" opacity="0.45" />
            <polygon points="48,33 55,43 48,53 41,43" fill="#ECFEFF" opacity="0.9" />
          </g>
        )}

        {/* === 5. DIAMOND: Glowing Polygonal Diamond Silhouette + Reflective Crystal Layers === */}
        {parsed.tier === "Diamond" && (
          <g>
            {/* Outer floating energy shards */}
            <polygon points="16,44 6,44 13,34" fill={theme.trim} opacity="0.85" />
            <polygon points="80,44 90,44 83,34" fill={theme.trim} opacity="0.85" />
            {/* True polygonal diamond outer silhouette */}
            <polygon
              points="48,6 84,38 72,62 48,84 24,62 12,38"
              fill={`url(#metal-${uid})`}
              stroke={`url(#trim-${uid})`}
              strokeWidth="2.5"
              strokeLinejoin="miter"
            />
            {/* Inner recessed diamond bevel */}
            <polygon
              points="48,15 74,39 65,58 48,74 31,58 22,39"
              fill={`url(#core-${uid})`}
              stroke="#BFDBFE"
              strokeOpacity="0.7"
              strokeWidth="1.3"
            />
            {/* Layered reflective crystal diamond core */}
            <polygon points="48,21 66,42 48,66 30,42" fill={`url(#facet-${uid})`} stroke="#EFF6FF" strokeWidth="1.4" />
            <polygon points="48,21 66,42 48,42" fill="#FFFFFF" opacity="0.45" />
            <polygon points="48,21 30,42 48,42" fill="#93C5FD" opacity="0.35" />
            <polygon points="48,42 66,42 48,66" fill="#1D4ED8" opacity="0.45" />
            <polygon points="48,30 56,42 48,55 40,42" fill="#FFFFFF" opacity="0.8" />
          </g>
        )}

        {/* === 6. MASTER: 5-Point Star Emblem + Steel Side Wings (Cobalt Blue + Gold Trim) === */}
        {parsed.tier === "Master" && (
          <g>
            {/* Metallic steel-and-gold side wings */}
            <polygon points="24,29 5,19 12,36 4,44 19,50 14,59 29,59" fill={`url(#trim-${uid})`} stroke="#FEF08A" strokeWidth="1" />
            <polygon points="72,29 91,19 84,36 92,44 77,50 82,59 67,59" fill={`url(#trim-${uid})`} stroke="#FEF08A" strokeWidth="1" />
            {/* Imperial octagonal cobalt frame with thick gold bevel */}
            <polygon
              points="48,8 74,22 76,56 48,82 20,56 22,22"
              fill={`url(#metal-${uid})`}
              stroke={`url(#trim-${uid})`}
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
            <polygon
              points="48,16 67,27 68,53 48,73 28,53 29,27"
              fill={`url(#core-${uid})`}
              stroke="#60A5FA"
              strokeOpacity="0.65"
              strokeWidth="1.3"
            />
            {/* Glowing 5-point Master Star */}
            <polygon
              points="48,21 54,36 70,37 57,47 61,62 48,53 35,62 39,47 26,37 42,36"
              fill={`url(#trim-${uid})`}
              stroke="#FEF08A"
              strokeWidth="1.2"
            />
            <polygon
              points="48,29 51,38 60,39 53,45 55,54 48,49 41,54 43,45 36,39 45,38"
              fill="#3B82F6"
              opacity="0.9"
            />
            <circle cx="48" cy="43" r="3.5" fill="#FEF9C3" />
          </g>
        )}

        {/* === 7. GRANDMASTER: Sovereign Crown + Twin Swept Imperial Golden Wings === */}
        {parsed.tier === "Grandmaster" && (
          <g>
            {/* Twin radiant golden wings */}
            <polygon points="22,26 2,14 9,31 2,40 16,47 10,58 27,60" fill={`url(#metal-${uid})`} stroke="#FEF08A" strokeWidth="1.2" />
            <polygon points="74,26 94,14 87,31 94,40 80,47 86,58 69,60" fill={`url(#metal-${uid})`} stroke="#FEF08A" strokeWidth="1.2" />
            {/* Imperial 5-peak Golden Crown */}
            <polygon
              points="28,20 32,7 41,15 48,3 55,15 64,7 68,20"
              fill={`url(#trim-${uid})`}
              stroke="#FFFFFF"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Radiant golden core shield */}
            <polygon
              points="48,16 74,26 72,58 48,82 24,58 22,26"
              fill={`url(#metal-${uid})`}
              stroke="#FEF08A"
              strokeWidth="2.8"
            />
            <polygon
              points="48,23 66,31 65,54 48,73 31,54 30,31"
              fill={`url(#core-${uid})`}
              stroke="#FDE047"
              strokeOpacity="0.8"
              strokeWidth="1.3"
            />
            {/* Radiant Sovereign Starburst */}
            <polygon
              points="48,27 53,40 66,42 56,50 59,63 48,55 37,63 40,50 30,42 43,40"
              fill={`url(#facet-${uid})`}
              stroke="#FFFFFF"
              strokeWidth="1"
            />
            <polygon points="48,35 51.5,45 48,53 44.5,45" fill="#FFFFFF" />
          </g>
        )}

        {/* === Bottom Rim Tier Stars (1..3 Glowing Stars) === */}
        {litStars > 0 && (
          <g>
            {[0, 1, 2].map((idx) => {
              const cx = 36 + idx * 12;
              const cy = idx === 1 ? 82 : 79.5;
              const active = idx < litStars;
              return (
                <polygon
                  key={idx}
                  points={`${cx},${cy - 4.2} ${cx + 1.4},${cy - 1.3} ${cx + 4.4},${cy - 0.9} ${cx + 2.2},${cy + 1.2} ${cx + 2.8},${cy + 4.2} ${cx},${cy + 2.6} ${cx - 2.8},${cy + 4.2} ${cx - 2.2},${cy + 1.2} ${cx - 4.4},${cy - 0.9} ${cx - 1.4},${cy - 1.3}`}
                  fill={active ? theme.trimHighlight : "#1E293B"}
                  stroke={active ? theme.trim : "#475569"}
                  strokeWidth="0.7"
                />
              );
            })}
          </g>
        )}

        {/* === Roman Numeral Tier Plate (I / II / III / GM) === */}
        {roman && (
          <g>
            <rect
              x="34"
              y="88"
              width="28"
              height="14"
              rx="4"
              fill="#070B14"
              stroke={theme.trim}
              strokeWidth="1.5"
            />
            <text
              x="48"
              y="98.2"
              textAnchor="middle"
              fill={theme.trimHighlight}
              fontSize="9.5"
              fontWeight="900"
              letterSpacing="0.6"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
            >
              {roman}
            </text>
          </g>
        )}
      </svg>

      {label && (
        <div className="mt-1.5 text-center leading-tight">
          <div className={`${dims.sub} font-bold tracking-wider text-slate-400 uppercase`}>
            {label}
          </div>
          <div className={`${dims.text} font-extrabold ${theme.textColor}`}>
            {parsed.displayLabel}
          </div>
        </div>
      )}

      {clampedScore !== null && (
        <div className={`mt-2 ${dims.barW}`}>
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold">
            <span className="text-slate-400">{t("common.score").toUpperCase()}</span>
            <span className={`font-mono-tabular ${theme.textColor}`}>{clampedScore}/100</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-white/5">
            <div
              className={`h-full rounded-full bg-gradient-to-r ${theme.barGradient} transition-all duration-500`}
              style={{ width: `${clampedScore}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
