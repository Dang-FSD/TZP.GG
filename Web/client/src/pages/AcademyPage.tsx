import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Compass,
  ExternalLink,
  Flame,
  Gem,
  Layers,
  PlayCircle,
  Shield,
  Sparkles,
  Swords,
  Target,
  Zap,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";

type AcademyTab = "basics" | "races" | "b2gm";

interface RaceGuide {
  id: "Terran" | "Zerg" | "Protoss";
  taglineVi: string;
  taglineEn: string;
  borderCls: string;
  bgCls: string;
  badgeCls: string;
  accentText: string;
  identityVi: string;
  identityEn: string;
  strengthsVi: string;
  strengthsEn: string;
  weaknessesVi: string;
  weaknessesEn: string;
  macroMechanicVi: string;
  macroMechanicEn: string;
  tzpMetricVi: string;
  tzpMetricEn: string;
  buildings: Array<{ name: string; roleVi: string; roleEn: string }>;
  units: Array<{ name: string; roleVi: string; roleEn: string; counterVi: string; counterEn: string }>;
}

const RACES: RaceGuide[] = [
  {
    id: "Terran",
    taglineVi: "Linh hoạt · Phòng thủ thép · Hỏa lực tầm xa",
    taglineEn: "Versatile · Defensive Power · Long-Range Firepower",
    borderCls: "border-sky-500/40",
    bgCls: "from-sky-950/35 via-[#111827] to-[#0b1120]",
    badgeCls: "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30",
    accentText: "text-sky-300",
    identityVi:
      "Chủng tộc con người sở hữu khả năng cơ động cao nhờ nhà bay, tường Supply Depot nâng/hạ và hai nhánh lối đánh đặc trưng: Bio (Marine/Marauder/Medivac tốc độ) và Mech (Siege Tank/Hellbat/Thor hỏa lực nặng).",
    identityEn:
      "Adaptable human faction featuring liftable production buildings, raisable Supply Depot walls, and two iconic styles: fast Bio drops or heavy Mech siege lines.",
    strengthsVi: "Ép timing mạnh, drop đa hướng, phòng thủ vị trí cực khó xuyên phá nhờ Siege Tank & Planetary Fortress.",
    strengthsEn: "Sharp timing attacks, multi-prong Medivac drops, and formidable positional defense with Siege Tanks.",
    weaknessesVi: "Đòi hỏi nhịp sản xuất đều tay liên tục; nếu kẹt Supply hoặc quên gọi MULE sẽ tụt quân nhanh ở giữa trận.",
    weaknessesEn: "Requires steady production cycles; supply blocks or missed MULEs quickly stall mid-game army growth.",
    macroMechanicVi: "Supply Depot · Orbital Command (MULE & Scan) · Add-on Tech Lab / Reactor.",
    macroMechanicEn: "Supply Depots · Orbital Command (MULE & Scanner Sweep) · Tech Lab / Reactor Add-ons.",
    tzpMetricVi: "TZP.GG theo dõi: Nhịp SCV @ 05:00/07:00, Spending Quotient (MULE), % Kẹt Supply Depot.",
    tzpMetricEn: "Tracked on TZP.GG: SCV @ 05:00/07:00, Spending Quotient (MULE pace), Depot Supply Block %.",
    buildings: [
      { name: "Command Center / Orbital", roleVi: "Đẻ SCV, thả MULE tăng khoáng, Scan soi tàng hình", roleEn: "Trains SCVs, drops MULEs, Scanner Sweep" },
      { name: "Supply Depot", roleVi: "Tăng +8 Supply, nâng/hạ làm tường chặn cửa mỏ chính", roleEn: "+8 Supply, lowers/raises for main ramp wall" },
      { name: "Barracks / Factory / Starport", roleVi: "3 trục sản xuất bộ binh (Bio), cơ giới (Mech) và không quân", roleEn: "Core infantry, mechanical, and air production" },
      { name: "Engineering Bay / Armory", roleVi: "Nâng cấp công/thủ (+1/+1) quyết định sức mạnh giao tranh", roleEn: "Weapon & armor upgrades (+1/+1) for army scaling" },
    ],
    units: [
      { name: "Marine", roleVi: "Hỏa lực chủ lực giá rẻ, bắn cả đất lẫn trời", roleEn: "Core DPS vs ground & air", counterVi: "Yếu trước sát thương lan (Baneling, Storm, Colossus)", counterEn: "Weak to splash (Banelings, Storm, Colossus)" },
      { name: "Marauder", roleVi: "Chống quân giáp nặng (Roach, Stalker), có đạn làm chậm", roleEn: "Anti-armored frontline with Concussive Shells", counterVi: "Không bắn được không quân, ngại quân số đông nhỏ", counterEn: "Cannot hit air; weak vs mass light units" },
      { name: "Siege Tank", roleVi: "Pháo tầm xa chống toàn bộ đội hình mặt đất tụm cụm", roleEn: "Long-range splash artillery", counterVi: "Yếu khi bị áp sát chưa cắm nòng hoặc bị không quân đánh", counterEn: "Vulnerable unsieged or to air units" },
      { name: "Medivac", roleVi: "Hồi máu cho Bio và chở quân drop quấy rối mỏ địch", roleEn: "Heals Bio & enables multi-prong drops", counterVi: "Ngại Viking, Corruptor, Blink Stalker", counterEn: "Weak vs Vikings, Corruptors, Blink Stalkers" },
    ],
  },
  {
    id: "Zerg",
    taglineVi: "Áp đảo quân số · Mở mỏ nhanh · Kiểm soát bản đồ",
    taglineEn: "Swarm Economy · Rapid Expansion · Map Control",
    borderCls: "border-purple-500/40",
    bgCls: "from-purple-950/35 via-[#111827] to-[#0b1120]",
    badgeCls: "bg-purple-500/15 text-purple-300 ring-1 ring-purple-500/30",
    accentText: "text-purple-300",
    identityVi:
      "Chủng tộc sinh học sản xuất mọi đơn vị từ Larva tại Hatchery. Zerg luôn hướng tới việc dẫn trước đối thủ 1 mỏ tài nguyên, trải Creep phủ kín bản đồ để tăng tốc độ chạy và tầm nhìn, rồi bùng nổ quân số áp đảo.",
    identityEn:
      "Biological swarm producing every unit from Hatchery Larva. Zerg thrives on staying one base ahead, spreading Creep for speed & vision, and remaxing armies instantaneously.",
    strengthsVi: "Tốc độ tăng trưởng Drone nhanh nhất game, đổi bài linh hoạt, khả năng vây bắt (surround) mạnh trên nền Creep.",
    strengthsEn: "Fastest worker scaling, explosive tech switches, and lethal surrounds on Creep.",
    weaknessesVi: "Luôn phải cân bằng lựa chọn: đẻ Drone hay đẻ quân? Thiếu soi bài (Overlord scout) rất dễ bị đối thủ đánh Timing bất ngờ.",
    weaknessesEn: "Constant Drone vs Army dilemma — missing an Overlord scout leaves you exposed to sharp timings.",
    macroMechanicVi: "Larva Management · Queen Inject Larva · Creep Tumor Spread · Overlord Supply.",
    macroMechanicEn: "Larva Management · Queen Injects · Creep Spread · Overlord Supply.",
    tzpMetricVi: "TZP.GG theo dõi: Tốc độ Drone @ 05:00/07:00, % Kẹt Overlord Supply, hiệu suất tiêu khoáng (SQ).",
    tzpMetricEn: "Tracked on TZP.GG: Drone count @ 05:00/07:00, Overlord Supply Block %, Spending Quotient.",
    buildings: [
      { name: "Hatchery / Lair / Hive", roleVi: "Nhà chính đẻ Larva và mở khóa các bậc công nghệ Tier 1–3", roleEn: "Generates Larva & unlocks Tier 1–3 tech" },
      { name: "Spawning Pool", roleVi: "Mở khóa Zergling và Queen — công trình phòng thủ thiết yếu đầu trận", roleEn: "Unlocks Zerglings & Queens for early defense" },
      { name: "Roach Warren / Baneling Nest", roleVi: "Xương sống đội hình giữa trận (Roach/Ravager hoặc Ling/Bane)", roleEn: "Mid-game core tech (Roach/Ravager or Ling/Bane)" },
      { name: "Evolution Chamber", roleVi: "Nâng cấp công/giáp cho quân cận chiến, tầm xa và giáp chung", roleEn: "Melee, missile & carapace combat upgrades" },
    ],
    units: [
      { name: "Queen", roleVi: "Inject đẻ Larva, trải Creep, phòng thủ không quân/quấy rối sớm", roleEn: "Injects Larva, spreads Creep, early anti-air", counterVi: "Di chuyển chậm ngoài nền Creep", counterEn: "Very slow off Creep" },
      { name: "Zergling / Baneling", roleVi: "Cơ động bao vây cực nhanh, Baneling quét sạch bộ binh nhẹ (Marine)", roleEn: "Fast surround & anti-light splash", counterVi: "Ngại tường kín, Hellbat, Archon, Siege Tank", counterEn: "Weak vs tight walls, Hellbats, Archons, Tanks" },
      { name: "Roach / Hydra", roleVi: "Bộ đôi dễ đánh nhất cho B2GM: trâu máu, bắn xa, xử lý tốt cả đất lẫn trời", roleEn: "Most reliable B2GM core: tanky + anti-air DPS", counterVi: "Yếu trước Siege Tank, Disruptor, Storm", counterEn: "Weak vs Siege Tanks, Disruptors, Psionic Storm" },
      { name: "Lurker / Corruptor", roleVi: "Kiểm soát khu vực hạng nặng & săn quân bay khổng lồ (Carrier/BC)", roleEn: "Heavy zone control & anti-capital air", counterVi: "Cần Detector soi Lurker; Corruptor ngại Marine/Void Ray", counterEn: "Lurkers need detection; Corruptors weak vs Marines" },
    ],
  },
  {
    id: "Protoss",
    taglineVi: "Công nghệ tối tân · Quân tinh nhuệ · Dịch chuyển Warp-in",
    taglineEn: "High-Tech · Elite Units · Instant Warp-In",
    borderCls: "border-amber-500/40",
    bgCls: "from-amber-950/35 via-[#111827] to-[#0b1120]",
    badgeCls: "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30",
    accentText: "text-amber-300",
    identityVi:
      "Nền văn minh công nghệ cao sở hữu khiên năng lượng (Plasma Shield) tự hồi phục, khả năng triệu hồi quân tức thì bất cứ đâu có Pylon/Warp Prism và những đơn vị gây sát thương diện rộng hủy diệt.",
    identityEn:
      "Advanced faction featuring regenerating Plasma Shields, instant Warp-in reinforcements anywhere with a Pylon/Warp Prism, and devastating AoE powerhouses.",
    strengthsVi: "Chất lượng từng đơn vị quân rất cao, mạnh về giữa–cuối trận với Colossus, High Templar (Storm), Immortal và Skytoss.",
    strengthsEn: "High-value elite units dominating mid/late game via Colossus, Psionic Storm, Immortals, and Skytoss.",
    weaknessesVi: "Quân đắt tiền nên mỗi pha mất quân vô ích đều rất đau; cửa mỏ phụ phải che chắn (wall-off) cẩn thận trước Zergling.",
    weaknessesEn: "Expensive units punish sloppy trades; requires crisp natural wall-offs against Zergling run-bys.",
    macroMechanicVi: "Pylon Power Grid · Warp Gate Reinforcements · Nexus Chrono Boost.",
    macroMechanicEn: "Pylon Power Grid · Warp Gate Cycles · Nexus Chrono Boost.",
    tzpMetricVi: "TZP.GG theo dõi: Nhịp Probe @ 05:00/07:00 (Chrono), % Kẹt Pylon Supply, Spending Quotient.",
    tzpMetricEn: "Tracked on TZP.GG: Probe @ 05:00/07:00 (Chrono), Pylon Supply Block %, Spending Quotient.",
    buildings: [
      { name: "Nexus", roleVi: "Đẻ Probe và kích hoạt Chrono Boost tăng tốc 50% sản xuất/nâng cấp", roleEn: "Trains Probes & casts Chrono Boost (+50% speed)" },
      { name: "Pylon", roleVi: "Cấp +8 Supply và phát trường năng lượng cho công trình & Warp-in", roleEn: "+8 Supply & power field for structures/Warp-ins" },
      { name: "Gateway / Robotics / Stargate", roleVi: "Triệu hồi bộ binh tức thì (Warp Gate), cơ khí (Immortal/Colossus) & không quân", roleEn: "Warp-in infantry, Robotics heavy tech & Air fleet" },
      { name: "Forge / Twilight Council", roleVi: "Nâng cấp công/giáp/khiên và mở khóa Blink, Charge", roleEn: "Upgrades plus key mobility techs (Blink, Charge)" },
    ],
    units: [
      { name: "Stalker", roleVi: "Đơn vị đa dụng đầu–giữa trận, cơ động cao với kỹ năng Blink", roleEn: "Mobile early/mid-game core with Blink", counterVi: "Ngại Marauder, Immortal, Zergling số đông", counterEn: "Weak vs Marauders, Immortals, mass Zerglings" },
      { name: "Zealot (Charge)", roleVi: "Tiền tuyến chịu đòn rẻ khoáng, tiêu tiền dư cực hiệu quả", roleEn: "Mineral-dump frontline tank with Charge", counterVi: "Ngại Widow Mine, Hellbat, Baneling", counterEn: "Weak vs Widow Mines, Hellbats, Banelings" },
      { name: "Immortal / Colossus", roleVi: "Immortal phá giáp nặng (Tank/Roach); Colossus quét sạch bộ binh nhẹ", roleEn: "Immortal melts armored; Colossus melts light bio", counterVi: "Colossus ngại Viking/Corruptor; Immortal ngại Zergling/Marine", counterEn: "Colossus weak vs Vikings/Corruptors; Immortal vs light swarm" },
      { name: "High Templar / Carrier", roleVi: "Psionic Storm xoay chuyển giao tranh; Carrier thống trị late-game", roleEn: "Psionic Storm AoE & late-game air dominance", counterVi: "High Templar ngại Ghost EMP; Carrier ngại Corruptor/Marine 3-3", counterEn: "HT weak vs Ghost EMP; Carrier vs Corruptors/3-3 Marines" },
    ],
  },
];

export function AcademyPage() {
  const { locale } = useAuth();
  const isVi = locale === "vi";
  const [tab, setTab] = useState<AcademyTab>("basics");
  const [selectedRace, setSelectedRace] = useState<"Terran" | "Zerg" | "Protoss">("Terran");

  const activeRace = RACES.find((r) => r.id === selectedRace) ?? RACES[0];

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-[#121a30] via-[#0e1526] to-[#0a0f1c] p-6 sm:p-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 right-0 h-64 w-64 rounded-full bg-indigo-500/15 blur-3xl"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/15 px-3 py-1 text-xs font-bold text-indigo-200">
              <BookOpen className="h-3.5 w-3.5" />
              {isVi ? "HỌC VIỆN NHẬP MÔN STARCRAFT II & THƯ VIỆN B2GM" : "STARCRAFT II ACADEMY & B2GM LIBRARY"}
            </div>
            <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
              {isVi
                ? "Nền tảng chuẩn chỉnh cho người mới & Lộ trình Bronze to GM"
                : "Solid Fundamentals for Newcomers & Bronze-to-GM Roadmap"}
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              {isVi
                ? "Hiểu rõ luật chơi RTS 1v1, làm chủ cơ chế Macro của 3 chủng tộc Terran / Zerg / Protoss và kết hợp những series B2GM chất lượng nhất cùng bài tập thực chiến trên TZP.GG."
                : "Master 1v1 RTS core loops, learn Terran / Zerg / Protoss macro mechanics, and pair the best Bronze-to-GM series with TZP.GG's 3-game drills."}
            </p>
          </div>

          <Link
            to="/demo"
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 transition hover:bg-sky-500/25"
          >
            <Sparkles className="h-4 w-4" />
            {isVi ? "Xem thử báo cáo trận mẫu" : "Try Live Demo Report"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* 3 Main Academy Tabs */}
        <div className="relative mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {(
            [
              {
                key: "basics" as const,
                icon: <Compass className="h-4 w-4" />,
                title: isVi ? "1. StarCraft II là gì & Cách chơi cốt lõi" : "1. What is SC2 & Core Gameplay Loop",
                sub: isVi ? "Luật 1v1 · 3 tài nguyên · Vòng lặp Macro" : "1v1 Rules · 3 Resources · Macro Loop",
              },
              {
                key: "races" as const,
                icon: <Swords className="h-4 w-4" />,
                title: isVi ? "2. 3 Chủng tộc, Công trình & Quân" : "2. 3 Races, Buildings & Units",
                sub: isVi ? "Terran · Zerg · Protoss & cơ chế đặc trưng" : "Terran · Zerg · Protoss & mechanics",
              },
              {
                key: "b2gm" as const,
                icon: <Flame className="h-4 w-4" />,
                title: isVi ? "3. B2GM là gì & Thư viện Series" : "3. What is B2GM & Curated Series",
                sub: isVi ? "ViBE B2GM 2027 · PiG B2GM 2023" : "ViBE B2GM 2027 · PiG B2GM 2023",
              },
            ] as const
          ).map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-sky-400/70 bg-sky-500/15 text-white ring-1 ring-sky-400/30"
                    : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-white"
                }`}
              >
                <span className={`mt-0.5 ${active ? "text-sky-300" : "text-slate-400"}`}>{t.icon}</span>
                <div>
                  <div className="text-xs font-extrabold">{t.title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{t.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =================================================================== */}
      {/* TAB 1: STARCRAFT II BASICS & CORE GAMEPLAY LOOP                     */}
      {/* =================================================================== */}
      {tab === "basics" && (
        <div className="space-y-6">
          {/* What is SC2 1v1 */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-7">
              <h2 className="text-lg font-extrabold text-white">
                {isVi ? "StarCraft II 1v1 là gì?" : "What is StarCraft II 1v1?"}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {isVi
                  ? "StarCraft II là tượng đài game chiến thuật thời gian thực (RTS) của Blizzard. Trong chế độ 1v1 Ladder (tốc độ chuẩn Faster = 22.4 khung hình logic/giây), hai người chơi bắt đầu từ 1 căn cứ chính và 12 công nhân — không có yếu tố may rủi, mọi chiến thắng đến từ tốc độ xây dựng kinh tế (Macro), khả năng điều khiển quân đội (Micro) và đọc tình huống (Scouting)."
                  : "StarCraft II is Blizzard's flagship competitive Real-Time Strategy (RTS) game. In 1v1 Ladder (Faster speed = 22.4 game loops/sec), both players start from 1 base and 12 workers — zero RNG, pure skill across Economy (Macro), Army Control (Micro), and Scouting."}
              </p>
              <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-4 text-xs text-emerald-200">
                <strong className="text-emerald-300">
                  {isVi ? "Điều kiện thắng: " : "Win Condition: "}
                </strong>
                {isVi
                  ? "Phá hủy toàn bộ công trình của đối thủ — hoặc ép đối thủ mất kinh tế / quân chủ lực đến mức phải gõ \"GG\" đầu hàng sớm."
                  : "Destroy all enemy structures — or cripple their economy and army so decisively that they type 'GG' and concede."}
              </div>
            </div>

            {/* 3 Core Resources */}
            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-5">
              <h2 className="mb-3 text-lg font-extrabold text-white">
                {isVi ? "3 Tài nguyên Cốt lõi" : "The 3 Core Resources"}
              </h2>
              <div className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl border border-sky-500/25 bg-[#0c1322] p-3">
                  <Gem className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
                  <div>
                    <div className="text-xs font-extrabold text-sky-300">Minerals (Khoáng sản)</div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {isVi
                        ? "Tài nguyên cơ bản nhất để đẻ dân, xây nhà và huấn luyện mọi loại quân."
                        : "Primary currency for workers, structures, and all baseline units."}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-[#0c1322] p-3">
                  <Zap className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                  <div>
                    <div className="text-xs font-extrabold text-emerald-300">Vespene Gas (Khí Gas)</div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {isVi
                        ? "Dùng cho công nghệ cao, nâng cấp vũ khí/giáp và quân hạng nặng (Tank, Lurker, Colossus)."
                        : "Fuels advanced tech, upgrades, and high-tier units (Tanks, Lurkers, Colossus)."}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-[#0c1322] p-3">
                  <Shield className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  <div>
                    <div className="text-xs font-extrabold text-amber-300">Supply (Giới hạn dân số · Max 200)</div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {isVi
                        ? "Nếu bị Kẹt Supply (Supply Block), toàn bộ nhà lính bị đóng băng — đây là lỗi Macro tốn kém nhất!"
                        : "Getting Supply Blocked freezes all production — the single costliest early-game habit."}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* The 4-Step Core Macro Loop */}
          <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
            <h2 className="mb-1 text-lg font-extrabold text-white">
              {isVi ? "Vòng lặp Vận hành Chuẩn (Core Macro Cycle)" : "The Standard Core Macro Loop"}
            </h2>
            <p className="mb-5 text-xs text-slate-400">
              {isVi
                ? "Mọi cao thủ Grandmaster đều lặp lại đúng 4 bước này mỗi 25–30 giây xuyên suốt trận đấu:"
                : "Every Grandmaster cycles through these exact 4 steps every 25–30 seconds:"}
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              {[
                {
                  num: "1",
                  title: isVi ? "Đẻ Công nhân liên tục" : "Constant Workers",
                  desc: isVi
                    ? "Không để nhà chính nghỉ cho tới khi đủ 66–80 dân (3–4 mỏ hoạt động tối đa)."
                    : "Keep Command Center / Hatchery / Nexus producing until 66–80 workers (3–4 saturated bases).",
                  color: "text-sky-300 border-sky-500/30",
                },
                {
                  num: "2",
                  title: isVi ? "Xây nhà Supply trước khi đầy" : "Pre-Build Supply",
                  desc: isVi
                    ? "Đặt sẵn Depot / Overlord / Pylon khi còn trống 6–8 Supply để không bao giờ bị nghẽn."
                    : "Queue Depots / Overlords / Pylons with 6–8 headroom so production never stalls.",
                  color: "text-amber-300 border-amber-500/30",
                },
                {
                  num: "3",
                  title: isVi ? "Mở mỏ & Tiêu sạch tiền" : "Expand & Spend Money",
                  desc: isVi
                    ? "Tiền tồn không bắn được địch! Giữ Spending Quotient (SQ) cao bằng cách thêm nhà lính & mở mỏ."
                    : "Unspent minerals don't shoot! Keep Spending Quotient high by adding production and expanding.",
                  color: "text-emerald-300 border-emerald-500/30",
                },
                {
                  num: "4",
                  title: isVi ? "Giao tranh & Kiểm soát bản đồ" : "Fight & Control Map",
                  desc: isVi
                    ? "Dàn quân vòng cung (concave), soi bài đối thủ và đổi quân có lợi (Trade Ratio > 1.2x)."
                    : "Pre-spread into a clean concave, scout tech switches, and take favorable trades (> 1.2x).",
                  color: "text-purple-300 border-purple-500/30",
                },
              ].map((s) => (
                <div key={s.num} className={`rounded-xl border bg-[#0c1322] p-4 ${s.color}`}>
                  <div className="font-mono-tabular text-xs font-black uppercase">
                    {isVi ? `BƯỚC 0${s.num}` : `STEP 0${s.num}`}
                  </div>
                  <div className="mt-1.5 text-sm font-extrabold text-white">{s.title}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{s.desc}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: 3 RACES, BUILDINGS & KEY UNITS                               */}
      {/* =================================================================== */}
      {tab === "races" && (
        <div className="space-y-6">
          {/* Race Selector Pills */}
          <div className="grid grid-cols-3 gap-3">
            {RACES.map((r) => {
              const active = selectedRace === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRace(r.id)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    active
                      ? `${r.borderCls} bg-gradient-to-br ${r.bgCls} shadow-lg`
                      : "border-slate-800 bg-[#111827] hover:border-slate-700"
                  }`}
                >
                  <div className={`text-base font-black ${active ? r.accentText : "text-white"}`}>
                    {r.id}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {isVi ? r.taglineVi : r.taglineEn}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Race Deep Dive */}
          <section
            className={`rounded-2xl border bg-gradient-to-br p-6 ${activeRace.borderCls} ${activeRace.bgCls}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className={`text-2xl font-black ${activeRace.accentText}`}>{activeRace.id}</h2>
                <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-200">
                  {isVi ? activeRace.identityVi : activeRace.identityEn}
                </p>
              </div>
              <span className={`rounded-lg px-3 py-1.5 text-xs font-bold ${activeRace.badgeCls}`}>
                {isVi ? activeRace.macroMechanicVi : activeRace.macroMechanicEn}
              </span>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-emerald-500/25 bg-[#0b1220]/90 p-4 text-xs">
                <div className="font-bold text-emerald-300 uppercase">
                  {isVi ? "Điểm mạnh" : "Strengths"}
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-300">
                  {isVi ? activeRace.strengthsVi : activeRace.strengthsEn}
                </p>
              </div>
              <div className="rounded-xl border border-rose-500/25 bg-[#0b1220]/90 p-4 text-xs">
                <div className="font-bold text-rose-300 uppercase">
                  {isVi ? "Điểm cần lưu ý" : "Watch-Outs"}
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-300">
                  {isVi ? activeRace.weaknessesVi : activeRace.weaknessesEn}
                </p>
              </div>
              <div className="rounded-xl border border-sky-500/25 bg-[#0b1220]/90 p-4 text-xs">
                <div className="font-bold text-sky-300 uppercase">
                  {isVi ? "Gắn kết chỉ số TZP.GG" : "TZP.GG Metric Link"}
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-300">
                  {isVi ? activeRace.tzpMetricVi : activeRace.tzpMetricEn}
                </p>
              </div>
            </div>

            {/* Core Buildings & Units Reference */}
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 lg:col-span-5">
                <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold tracking-wider text-slate-200 uppercase">
                  <Layers className="h-4 w-4 text-sky-400" />
                  {isVi ? "Công trình cốt lõi" : "Core Structures"}
                </h3>
                <div className="space-y-2.5">
                  {activeRace.buildings.map((b) => (
                    <div
                      key={b.name}
                      className="rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2 text-xs"
                    >
                      <div className={`font-bold ${activeRace.accentText}`}>{b.name}</div>
                      <div className="mt-0.5 text-slate-400">{isVi ? b.roleVi : b.roleEn}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 lg:col-span-7">
                <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold tracking-wider text-slate-200 uppercase">
                  <Swords className="h-4 w-4 text-amber-400" />
                  {isVi ? "Đơn vị quân tiêu biểu & Khắc chế cơ bản" : "Iconic Units & Basic Counters"}
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {activeRace.units.map((u) => (
                    <div
                      key={u.name}
                      className="rounded-lg border border-slate-800/80 bg-slate-950/70 p-3 text-xs"
                    >
                      <div className="font-extrabold text-white">{u.name}</div>
                      <div className="mt-1 text-slate-300">{isVi ? u.roleVi : u.roleEn}</div>
                      <div className="mt-1.5 border-t border-slate-800/80 pt-1.5 text-[11px] text-rose-300/90">
                        {isVi ? `Khắc chế: ${u.counterVi}` : `Counter: ${u.counterEn}`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: WHAT IS B2GM & CURATED VIDEO SERIES LIBRARY                  */}
      {/* =================================================================== */}
      {tab === "b2gm" && (
        <div className="space-y-6">
          {/* B2GM Philosophy + TZP.GG Training Routine */}
          <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <h2 className="text-lg font-extrabold text-white">
                  {isVi ? "Triết lý B2GM (Bronze to Grandmaster) là gì?" : "What is the B2GM (Bronze to GM) Philosophy?"}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  {isVi
                    ? "B2GM là phương pháp học StarCraft II hiệu quả nhất thế giới do các huấn luyện viên Grandmaster khởi xướng: thay vì cố bắt chước những pha điều quân 300 APM như tuyển thủ Pro ngay từ đầu, bạn tập trung xây dựng kỷ luật Macro cực vững ở từng bậc rank (Bronze → Silver → Gold → Platinum → Diamond) trước khi mở dần độ phức tạp về Micro và đọc bài."
                    : "B2GM is the most proven StarCraft II learning framework created by Grandmaster coaches: instead of imitating 300-APM pro micro on day one, you build rock-solid Macro discipline tier by tier before layering on complex micro and scouting."}
                </p>
              </div>
              <div className="rounded-xl border border-sky-500/30 bg-sky-950/25 p-4 lg:col-span-5">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-sky-300 uppercase">
                  <Target className="h-4 w-4" />
                  {isVi ? "Quy trình luyện tập kết hợp TZP.GG" : "Recommended TZP.GG Routine"}
                </div>
                <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-xs text-slate-200">
                  <li>
                    {isVi
                      ? "Xem 1 tập B2GM đúng bậc rank hiện tại của bạn (không nhảy cóc lên tập Master)."
                      : "Watch 1 B2GM episode matching your current league (skip jumping straight to Master)."}
                  </li>
                  <li>
                    {isVi
                      ? "Vào đánh 3 trận Ladder để TZP.GG Desktop tự động tải replay lên."
                      : "Play 3 ladder matches while TZP.GG Desktop auto-uploads your replays."}
                  </li>
                  <li>
                    {isVi
                      ? "Kiểm tra thẻ Active Drill & Macro Rank trên trang /profile — chỉ chuyển mục tiêu mới khi đã đạt chuẩn!"
                      : "Check Active Drill & Macro Rank on /profile — move up only once you pass consistently!"}
                  </li>
                </ol>
              </div>
            </div>
          </section>

          {/* Curated B2GM Series Library */}
          <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Series 1: ViBE B2GM 2027 */}
            <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/40 bg-gradient-to-b from-emerald-950/30 via-[#111827] to-[#0b1120] p-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-black text-emerald-300 ring-1 ring-emerald-500/40">
                    <Sparkles className="h-3.5 w-3.5" />
                    {isVi ? "Đang cập nhật • Chuẩn Meta mới" : "Ongoing • Current Meta"}
                  </span>
                  <span className="font-mono-tabular text-xs font-bold text-slate-400">
                    Terran · Zerg · Protoss
                  </span>
                </div>

                <h3 className="mt-4 text-xl font-black text-white">
                  ViBE (ViBElol) — Series B2GM 2027
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  {isVi
                    ? "Series B2GM mới nhất đang được chủ kênh ViBElol tiếp tục cập nhật theo từng bậc rank trên patch hiện tại. Nổi tiếng với tư duy kỷ luật Macro chuẩn mực, giải thích cực sâu tại sao kinh tế vững và giữ nhịp sản xuất đều tay là chìa khóa leo từ Bronze lên Diamond mà không cần APM quá cao."
                    : "ViBElol's newest ongoing B2GM series built for the current patch. Renowned for deep macro discipline, showing step-by-step why rock-solid economy and clean production cycles carry you cleanly from Bronze through Diamond without frantic APM."}
                </p>

                <div className="mt-4 rounded-xl border border-emerald-500/20 bg-slate-950/60 p-3 text-xs text-emerald-200/90">
                  <strong>{isVi ? "Phù hợp nhất cho:" : "Best for:"}</strong>{" "}
                  {isVi
                    ? "Người mới muốn xây nền Macro chuẩn patch mới nhất, cải thiện Spending Quotient (SQ) và giảm Supply Block."
                    : "Players wanting up-to-date patch macro foundations, higher Spending Quotient, and fewer supply blocks."}
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                <a
                  href="https://www.youtube.com/@ViBElol/playlists"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-300"
                >
                  <PlayCircle className="h-4 w-4" />
                  {isVi ? "Mở kênh & Playlist ViBElol" : "Open ViBElol Playlists"}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href="https://www.youtube.com/results?search_query=ViBE+B2GM+StarCraft+2"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 hover:border-emerald-500/50 hover:text-white"
                >
                  {isVi ? "Tìm nhanh tập theo tộc" : "Search by Race"}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {/* Series 2: PiG B2GM 2023 */}
            <div className="flex flex-col justify-between rounded-2xl border border-amber-500/40 bg-gradient-to-b from-amber-950/25 via-[#111827] to-[#0b1120] p-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-black text-amber-300 ring-1 ring-amber-500/40">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {isVi ? "Đã hoàn thiện • Lưu ý Out Meta" : "Completed • Note: Older Meta"}
                  </span>
                  <span className="font-mono-tabular text-xs font-bold text-slate-400">
                    Terran · Zerg · Protoss
                  </span>
                </div>

                <h3 className="mt-4 text-xl font-black text-white">
                  PiG — Series B2GM 2023
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  {isVi
                    ? "Series B2GM đã hoàn thiện trọn bộ cho cả 3 chủng tộc với cách trình bày trực quan, dễ hiểu và thiên về lối đánh chủ động (timing attack sớm, kiểm soát nhịp trận rõ ràng). Rất phù hợp nếu bạn thích lối đánh tấn công sắc nét thay vì chỉ thủ kinh tế thuần."
                    : "Complete 3-race B2GM series featuring crystal-clear explanations and proactive timing-attack playstyles. Ideal if you prefer sharp, aggressive gameplans alongside strong macro habits."}
                </p>

                <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-950/25 p-3 text-xs text-amber-100/90">
                  <strong>{isVi ? "Lưu ý minh bạch:" : "Meta Note:"}</strong>{" "}
                  {isVi
                    ? "Một số build order, giá đơn vị quân và thông số cân bằng từ năm 2023 đã cũ so với patch hiện tại — tuy nhiên tư duy timing, cách xếp phím tắt và nguyên tắc giao tranh vẫn cực kỳ giá trị."
                    : "Some 2023 build orders and balance values are outdated on the current patch — however, its timing concepts, hotkey ergonomics, and engagement principles remain timeless."}
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                <a
                  href="https://www.youtube.com/@PiGCoaching/playlists"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-amber-300"
                >
                  <PlayCircle className="h-4 w-4" />
                  {isVi ? "Mở Playlist PiG Coaching" : "Open PiG Coaching Playlists"}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href="https://www.youtube.com/results?search_query=PiG+B2GM+2023+StarCraft+2"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 hover:border-amber-500/50 hover:text-white"
                >
                  {isVi ? "Tìm nhanh tập 2023" : "Search 2023 Series"}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
