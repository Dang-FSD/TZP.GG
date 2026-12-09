import { Router } from "express";
import {
  getSc2PulseCharacterReport,
  searchSc2PulseCharacters,
} from "./scoutingService.js";

export const scoutingRouter = Router();

scoutingRouter.get("/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const region = typeof req.query.region === "string" ? req.query.region : undefined;

  if (q.length < 2) {
    res.status(400).json({ error: "QUERY_TOO_SHORT", message: "Search query must be at least 2 characters." });
    return;
  }

  const result = await searchSc2PulseCharacters(q, region);
  res.json(result);
});

scoutingRouter.get("/character/:id/report", async (req, res) => {
  const charId = Number(req.params.id);
  if (!Number.isInteger(charId) || charId <= 0) {
    res.status(400).json({ error: "INVALID_CHARACTER_ID" });
    return;
  }
  const fallbackName = typeof req.query.name === "string" ? req.query.name : `Player #${charId}`;
  const report = await getSc2PulseCharacterReport(charId, fallbackName);
  res.json(report);
});
