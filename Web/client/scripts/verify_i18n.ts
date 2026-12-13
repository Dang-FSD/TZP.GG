import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { en } from "../src/i18n/en.js";
import { vi } from "../src/i18n/vi.js";
import { academyEn } from "../src/i18n/academy.en.js";
import { academyVi } from "../src/i18n/academy.vi.js";

const hasOwn = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
const placeholderRe = /\{[a-zA-Z0-9_]+\}/g;

type StringDictionary = Record<string, string>;

function assertDictionaryParity(
  label: string,
  left: StringDictionary,
  right: StringDictionary,
): number {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  assert.deepEqual(
    rightKeys,
    leftKeys,
    `${label} dictionaries must have identical key sets (missing/extra keys detected)`,
  );

  let checked = 0;
  for (const key of leftKeys) {
    const leftVal = left[key];
    const rightVal = right[key];
    assert.ok(typeof leftVal === "string" && leftVal.trim().length > 0, `Empty left value for ${label} key ${key}`);
    assert.ok(typeof rightVal === "string" && rightVal.trim().length > 0, `Empty right value for ${label} key ${key}`);

    const leftVars = (leftVal.match(placeholderRe) ?? []).sort();
    const rightVars = (rightVal.match(placeholderRe) ?? []).sort();
    assert.deepEqual(
      rightVars,
      leftVars,
      `Interpolation placeholders mismatch for ${label} key "${key}": left=${JSON.stringify(leftVars)} vs right=${JSON.stringify(rightVars)}`,
    );
    checked += 1;
  }
  return checked;
}

// (1) 100% key parity for BOTH tiers: core (en.ts <-> vi.ts) and
// deep Academy (academy.en.ts <-> academy.vi.ts).
const coreCheckedCount = assertDictionaryParity("core EN<->VI", en, vi as StringDictionary);
const academyCheckedCount = assertDictionaryParity(
  "academy EN<->VI",
  academyEn as StringDictionary,
  academyVi as StringDictionary,
);

// (2) Every `academy.*` key referenced by academyKnowledge.ts must resolve to a
// translation in BOTH locales, and every deep Academy key must be referenced
// (0 missing translations, 0 orphan keys).
const KNOWLEDGE_FILE = join(process.cwd(), "src", "data", "academyKnowledge.ts");
const knowledgeSource = readFileSync(KNOWLEDGE_FILE, "utf8");
const academyKeyRe = /["'`](academy\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)["'`]/g;
const referencedAcademyKeys = new Set<string>();
for (const match of knowledgeSource.matchAll(academyKeyRe)) {
  referencedAcademyKeys.add(match[1]);
}

const deepEn = academyEn as StringDictionary;
const deepVi = academyVi as StringDictionary;
const coreEn = en as StringDictionary;
const coreVi = vi as StringDictionary;

const missingTranslations: string[] = [];
for (const key of [...referencedAcademyKeys].sort()) {
  const deepPair = hasOwn(deepEn, key) && hasOwn(deepVi, key);
  const corePair = hasOwn(coreEn, key) && hasOwn(coreVi, key);
  if (!deepPair && !corePair) {
    const where =
      hasOwn(deepEn, key) || hasOwn(deepVi, key)
        ? "academy dictionary (EN/VI mismatch)"
        : hasOwn(coreEn, key) || hasOwn(coreVi, key)
          ? "core dictionary (EN/VI mismatch)"
          : "no dictionary";
    missingTranslations.push(`${key} -> ${where}`);
  }
}
assert.deepEqual(
  missingTranslations,
  [],
  `academyKnowledge.ts references keys without a complete EN+VI translation:\n${missingTranslations.join("\n")}`,
);

const orphanAcademyKeys = Object.keys(academyEn)
  .filter((key) => !referencedAcademyKeys.has(key))
  .sort();
assert.deepEqual(
  orphanAcademyKeys,
  [],
  `Deep Academy keys are not referenced by academyKnowledge.ts (orphans):\n${orphanAcademyKeys.join("\n")}`,
);

// (3) JSX scans: identical `isVi ? "X" : "X"` branches and banned hardcoded strings.
// Findings inside the P5-scoped component files are hard failures; findings in
// other pages are warnings only (tracked for later phases, outside P5 scope).
const SRC_DIR = join(process.cwd(), "src");
const SCOPED_FILES = new Set([
  "src/components/Navbar.tsx",
  "src/components/Footer.tsx",
  "src/components/rank/Sc2RankBadge.tsx",
  "src/App.tsx",
]);

const BANNED_STRINGS = [
  "SCORE",
  "Matchup & Map",
  "Matchup &amp; Map",
  "AI Grade",
  "LIVE PRE-GAME SCOUTING",
  "Quick Dev",
  "US Server",
  "TIMING ATTACK",
  "You Workers",
  "Opp APM",
  "Macro Score",
  "WIN/LOSS",
] as const;

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectTsxFiles(full));
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const identicalBranchRe =
  /!?\s*isVi\s*\?\s*(["'`])((?:(?!\1).)*)\1\s*:\s*(["'`])((?:(?!\3).)*)\3/g;

const warnings: string[] = [];
const scopedFailures: string[] = [];
let scannedFiles = 0;

for (const file of collectTsxFiles(SRC_DIR)) {
  scannedFiles += 1;
  const rel = relative(process.cwd(), file).split("\\").join("/");
  const scoped = SCOPED_FILES.has(rel);
  const lines = readFileSync(file, "utf8").split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    for (const m of line.matchAll(identicalBranchRe)) {
      if (m[2] === m[4]) {
        const msg = `${rel}:${lineNo} identical isVi branch "${m[2]}" (use t() key instead)`;
        (scoped ? scopedFailures : warnings).push(msg);
      }
    }
    for (const banned of BANNED_STRINGS) {
      if (line.includes(banned)) {
        const msg = `${rel}:${lineNo} banned hardcoded string "${banned}" in JSX`;
        (scoped ? scopedFailures : warnings).push(msg);
      }
    }
  });
}

if (warnings.length > 0) {
  console.warn(`[i18n-verify] WARNINGS (${warnings.length}):`);
  for (const w of warnings) console.warn(`  - ${w}`);
}

assert.deepEqual(
  scopedFailures,
  [],
  `P5-scoped files must not contain identical isVi branches or banned hardcoded strings:\n${scopedFailures.join("\n")}`,
);

console.log(
  `[i18n-verify] PASS: core ${coreCheckedCount}/${coreCheckedCount} keys matched EN<->VI; ` +
    `academy ${academyCheckedCount}/${academyCheckedCount} keys matched EN<->VI; ` +
    `${referencedAcademyKeys.size} academy.* references resolved with 0 missing translations and 0 orphan keys. ` +
    `Scanned ${scannedFiles} .tsx files: ${warnings.length} warning(s) outside P5 scope, 0 failures in scoped files.`,
);
