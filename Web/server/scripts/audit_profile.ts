import "dotenv/config";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MatchModel } from "../src/models/Match.js";
import { ReplayAnalysisModel } from "../src/models/ReplayAnalysis.js";
import { UserModel } from "../src/models/User.js";
import { UserMatchModel } from "../src/models/UserMatch.js";

async function main() {
  await mongoose.connect(process.env.MONGODB_URI!);
  const uid = "6b19493b84fd8a839bc6703d";
  const u = await UserModel.findById(uid).lean();
  console.log("USER activeDrill:", JSON.stringify(u?.activeDrill ?? null));

  const ums = await UserMatchModel.find({ userId: uid }).sort({ createdAt: -1 }).lean();
  console.log("USER_MATCHES COUNT:", ums.length);

  const mids = ums.map((x) => x.matchId);
  const matches = await MatchModel.find({ _id: { $in: mids } }).lean();
  const analyses = await ReplayAnalysisModel.find({ matchId: { $in: mids } }).lean();
  const mMap = new Map(matches.map((m) => [String(m._id), m]));

  for (const um of ums) {
    const m = mMap.get(String(um.matchId));
    const as = analyses.filter((a) => String(a.matchId) === String(um.matchId));
    console.log(
      JSON.stringify({
        umId: String(um._id).slice(-6),
        source: um.source,
        map: m?.metadata?.mapName,
        region: m?.metadata?.region,
        parseStatus: m?.parseStatus,
        slot: um.perspectivePlayerSlot,
        p1: m?.players?.[0]
          ? `${m.players[0].name}(${m.players[0].race},SQ=${m.players[0].spendingQuotient},APM=${Math.round(m.players[0].apm)})`
          : null,
        p2: m?.players?.[1]
          ? `${m.players[1].name}(${m.players[1].race},SQ=${m.players[1].spendingQuotient},APM=${Math.round(m.players[1].apm)})`
          : null,
        analyses: as.map((a) => ({
          slot: a.perspectivePlayerSlot,
          loc: a.locale,
          status: a.status,
          ver: a.schemaVersion,
          err: a.errorMessage?.slice(0, 80),
          macro: a.deterministicSummary?.estimated_performance_rank?.macro_score,
          micro: a.deterministicSummary?.estimated_performance_rank?.micro_score,
          overall: a.deterministicSummary?.estimated_performance_rank?.overall_score,
          hasDrill: Boolean(a.aiReport?.primary_drill?.metric_key),
          minimapCount: a.minimapAssets?.length ?? 0,
        })),
      }),
    );
  }

  const tok = jwt.sign(
    { userId: uid, displayName: "TLOU#31986", sc2CharacterName: "TLOU", authProvider: "battlenet" },
    process.env.JWT_SECRET || "dev_tzp_gg_jwt_secret_change_me_in_prod_32chars",
    { expiresIn: "1h" },
  );
  const stats = await fetch(
    "http://localhost:4000/api/v1/profile/stats?range=20&race=ALL&region=ALL",
    { headers: { Authorization: "Bearer " + tok } },
  ).then((r) => r.json());

  console.log(
    "API /stats:",
    JSON.stringify(
      {
        totalMatches: stats.kpis?.totalMatches,
        coreMetrics: stats.kpis?.coreMetrics,
        avgRanks: stats.kpis?.avgRanks,
        activeDrill: stats.kpis?.activeDrill,
        trendLen: stats.trendSeries?.length,
        trendSample: stats.trendSeries?.slice(0, 5),
      },
      null,
      2,
    ),
  );

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
