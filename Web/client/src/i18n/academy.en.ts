/**
 * Deep Academy knowledge dictionary (EN) — lazy-loaded by `loadAcademyDictionary("en")`.
 * Keep this file free of imports/side effects so Vite can split it away from the
 * main `en.ts` bundle. `academy.bridge.*` CTA strings intentionally live in the
 * core `en.ts` so Match Detail / Profile chips render without any async load.
 */
export const academyEn = {
  // ── Arcade practice maps ────────────────────────────────────────────────
  "academy.arcade.unitTester.practice":
    "Set Army A vs Army B (including upgrade tiers), watch the trade, then mirror it with swapped upgrades. Search LOTV Unit Tester Online in Custom - Arcade.",
  "academy.arcade.unitTester.purpose":
    "Test armor-tag counters, +1/+1 breakpoints, and concave vs clump in LOTV Unit Tester Online with zero ladder pressure.",

  // ── Armor & attribute tags ──────────────────────────────────────────────
  "academy.armorTags.armored.label": "Armored",
  "academy.armorTags.armored.rule":
    "Armored units take bonus damage from Marauders, Immortals, Roaches and Siege Tanks.",
  "academy.armorTags.biological.label": "Biological",
  "academy.armorTags.biological.rule":
    "Biological units are vulnerable to Banelings, Ghosts, High Templar and Widow Mines.",
  "academy.armorTags.cloaked.label": "Cloaked or Burrowed",
  "academy.armorTags.cloaked.rule":
    "Cloaked or burrowed units can only be attacked once a Detector reveals them.",
  "academy.armorTags.detector.label": "Detector",
  "academy.armorTags.detector.rule":
    "Detectors reveal cloaked and burrowed units; never move out without one.",
  "academy.armorTags.light.label": "Light",
  "academy.armorTags.light.rule":
    "Light units melt to splash damage from Hellions, Banelings and Colossus.",
  "academy.armorTags.massive.label": "Massive",
  "academy.armorTags.massive.rule":
    "Massive units are hit hard by Vikings, Corruptors and Void Rays.",
  "academy.armorTags.mechanical.label": "Mechanical",
  "academy.armorTags.mechanical.rule":
    "Mechanical units are repaired by SCVs and take bonus damage from anti-mech tools.",
  "academy.armorTags.psionic.label": "Psionic",
  "academy.armorTags.psionic.rule":
    "Psionic units are fragile to Ghosts, Vipers and Ravens; screen them with your army.",
  "academy.armorTags.splash.label": "Splash / AoE",
  "academy.armorTags.splash.rule":
    "Splash damage rewards spreading your army and punishes clumping into a ball.",

  // ── Core concepts ───────────────────────────────────────────────────────
  "academy.concepts.combat.mistake":
    "A-moving a mixed blob through a choke uphill into splash with no Detection - numbers evaporate regardless of click speed.",
  "academy.concepts.combat.summary":
    "Most early losses are not APM gaps. They are four repeatable mistakes: spellcasters walking into the front line, fighting without upgrade breakpoints, wasting damage on Overkill, and trickling reinforcements through a bad Rally Point.",
  "academy.concepts.combat.takeaway":
    "Separate casters, respect +1/+1 breakpoints, let Attack-Move spread fire, and rally to safety - then concave. Order outranks speed below Master.",
  "academy.concepts.combat.title": "Four Combat Rules That Keep You Alive",
  "academy.concepts.day0.mistake":
    "Playing your first 20 games on default settings and F2 - you will misclick through fights and never notice why walls and scouts keep disappearing.",
  "academy.concepts.day0.summary":
    "Six menu settings in Options decide whether you can even practice Attack-Move, read upgrade timings, or wall a ramp cleanly. Fix them once before your first ladder game - then break the Select All Army (F2) reflex that drags defenders off doors and detectors home.",
  "academy.concepts.day0.takeaway":
    "Turn Simple Command Card OFF first. Without it, Attack-Move, Hold Position, and Patrol are hidden and Day-1 controls cannot be learned.",
  "academy.concepts.day0.title": "Day-0 Setup & the F2 Trap",
  "academy.concepts.macroMechanics.mistake":
    "Skipping injects or chrono for two minutes while microing a drop.",
  "academy.concepts.macroMechanics.summary":
    "Each race has a repeatable economy ability; missing it compounds into a permanent worker lead for the opponent.",
  "academy.concepts.macroMechanics.takeaway":
    "Attach the mechanic to a cycle: inject every 29 seconds, chrono every 20-ish, drop MULEs after each Orbital Command energy tick.",
  "academy.concepts.macroMechanics.title": "Macro Mechanics: MULE, Chrono, Inject",
  "academy.concepts.controls.mistake":
    "Right-clicking into a fight, edge-scrolling between bases, and leaving idle workers after every structure - three habits that silently lose the economy race.",
  "academy.concepts.controls.summary":
    "Right-click on ground is a Move Command: units walk through enemies and die without firing. In fights use Attack-Move (A + left-click) 95% of the time so units engage the nearest enemy. Bind town halls to 4/5, production to 3, and army to 1/2 (Ctrl to assign, Shift to add, Steal to take away). Save base cameras to Ctrl+F1-F4 and recall with F1-F4. Hold Shift to queue: after building, Shift-right-click minerals so the worker resumes mining.",
  "academy.concepts.controls.takeaway":
    "Adopt the minimal layout today: 4/5 town hall, 3 production, 1/2 army, F1-F4 bases. You can produce and inject without dragging the screen home.",
  "academy.concepts.controls.title": "Four Day-1 Controls: A-move, Control Groups, Camera Hotkeys, Shift-Queue",
  "academy.concepts.macroVsMicro.mistake":
    "Practicing stutter-step drills while supply-blocked on 26 workers - micro cannot rescue an economy that never fielded the army.",
  "academy.concepts.macroVsMicro.summary":
    "Macro is economy and production: workers, supply, expansions, and turning banked resources into units. Micro is fight control: splitting, kiting, spell timing, and positioning. Below Diamond, the player with the bigger army wins almost every time - 20 Marines on a plain Attack-Move crush 8 Marines microed at 300 APM.",
  "academy.concepts.macroVsMicro.takeaway":
    "From Bronze to Diamond, roughly 80% of wins come from macro and 20% from fight polish. Fix worker, supply, and spending loops before chasing fancy splits.",
  "academy.concepts.macroVsMicro.title":
    "Macro vs Micro: 20 Marines Beat 8 Marines at 300 APM",
  "academy.concepts.metrics.mistake":
    "Chasing a higher Overall by microing one fight while the drill target (workers, supply, SQ) stays red across three games.",
  "academy.concepts.metrics.summary":
    "TZP.GG separates Macro Rank (economy/production) from Micro Rank (fight control); Overall = Avg(Macro, Micro). Five gauges explain almost every report: Spending Quotient, Supply Block seconds, Early Unspent minerals, Trade Ratio at major fights (E1/E2), and the 3-game Active Drill. Fix one gauge per 3-game block.",
  "academy.concepts.metrics.takeaway":
    "Start top-down: if Supply Block or Unspent is red, fix macro first. Only tune Trade Ratio micro once production is clean.",
  "academy.concepts.metrics.title":
    "Reading Your TZP.GG Report: Five Numbers That Matter",
  "academy.concepts.map.mistake":
    "Attack-moving down a narrow ramp into a concave on high ground - chokepoints delete clumped armies before their firepower matters.",
  "academy.concepts.map.summary":
    "Start on the Main high ground, descend the narrow Ramp (where Terran and Protoss Wall off Zerglings), secure the Natural second base at the ramp foot, then open Third and Fourth bases outward. Units below a cliff cannot see or shoot up onto High Ground without vision from air or a unit on the ramp - height is free defense.",
  "academy.concepts.map.takeaway":
    "Read every fight by terrain first: hold the high ground and choke, and you trade up even with equal armies.",
  "academy.concepts.map.title": "1v1 Map Anatomy: Main, Ramp, Natural, Third, High Ground",
  "academy.concepts.saturation.mistake":
    "Sitting on one or two bases with 30+ workers crowding minerals while banked minerals grow - you field fewer army units than the economy allows.",
  "academy.concepts.saturation.summary":
    "A standard base has 8 mineral fields and 2 gas geysers. Peak output is 16 workers on minerals (2 per field) plus 3 per geyser (6 total) = 22 workers per base. Workers 17-24 on minerals mine inefficiently; beyond 24 they stand idle in red (28/16) and add nothing.",
  "academy.concepts.saturation.takeaway":
    "Expand and Maynard (transfer) surplus workers to the new base instead of stacking red mineral lines. A healthy macro game targets 66-80 workers across 3-4 saturated bases.",
  "academy.concepts.saturation.title": "Worker Saturation: 16 Minerals + 6 Gas = 22 per Base",
  "academy.concepts.sq.mistake":
    "Expanding income while ignoring rolling unspent minerals - banked minerals do not shoot, and matches are lost with 1,000+ minerals in the bank.",
  "academy.concepts.sq.summary":
    "SQ measures whether spending keeps pace with income. High income with a low bank scores high; a fat bank with idle production scores low. It answers one question: why do I have less army than the minerals I mined?",
  "academy.concepts.sq.takeaway":
    "Reference scale: below 55 means severe floating (add production first); 60-74 is Gold/Platinum standard; 75-85 is Diamond/Master standard; 90+ is Grandmaster efficiency.",
  "academy.concepts.sq.title": "Spending Quotient (SQ)",
  "academy.concepts.supply.mistake":
    "Waiting for the red 'Additional Supply Required' alert guarantees an 18–21 second production freeze.",
  "academy.concepts.supply.summary":
    "When supply hits the cap, every production building freezes until a new Depot, Overlord or Pylon finishes.",
  "academy.concepts.supply.takeaway":
    "On two or more bases, start the next supply structure with 6–8 supply of headroom left.",
  "academy.concepts.supply.title": "Pre-Building Supply (Zero-Stall Discipline)",

  // ── Day-0 client settings ───────────────────────────────────────────────
  "academy.day0.buildGrid":
    "Turn the build grid ON to place structures and wall-offs with pixel precision.",
  "academy.day0.simpleCommandCard":
    "Turn it OFF so every command is always visible; the simple card hides half your unit abilities.",

  // ── Glossary ────────────────────────────────────────────────────────────
  "academy.glossary.allIn.example": "Pulling every SCV to attack at 4 minutes is an all-in.",
  "academy.glossary.allIn.short":
    "A committed attack that sacrifices long-term economy for an early win.",
  "academy.glossary.cheese.example": "A proxy Barracks in your opponent's natural is cheese.",
  "academy.glossary.cheese.short":
    "A high-risk early trick that wins immediately if unscouted.",
  "academy.glossary.concave.example": "A Marine concave beats a Marine ball of the same size.",
  "academy.glossary.concave.short":
    "Spreading your army in an arc so every unit can fire at once.",
  "academy.glossary.macro.example": "Hitting 60 workers and three bases by 8 minutes is good macro.",
  "academy.glossary.macro.short":
    "Managing economy, production and expansions to out-produce the opponent.",
  "academy.glossary.saturation.example": "16 workers on minerals and 6 on gas is full saturation.",
  "academy.glossary.saturation.short":
    "Filling a base with the optimal number of workers.",
  "academy.glossary.spendingQuotient.example":
    "An SQ near 100 means almost no resources are floating.",
  "academy.glossary.spendingQuotient.short":
    "The share of income you actually spend instead of banking.",
  "academy.glossary.supplyBlock.example":
    "Queueing two Stalkers at 46/46 supply wastes 20 seconds.",
  "academy.glossary.supplyBlock.short":
    "Being unable to produce because you hit the supply cap.",
  "academy.glossary.timingAttack.example":
    "A 5-minute Bio stim push before Colossus is a timing attack.",
  "academy.glossary.timingAttack.short":
    "An attack timed to hit before the opponent's tech or economy pays off.",
  "academy.glossary.wallOff.example":
    "A Supply Depot and Barracks wall protects a Terran natural.",
  "academy.glossary.wallOff.short": "Blocking a ramp or choke with buildings and units.",

  // ── Matchups ────────────────────────────────────────────────────────────
  "academy.matchups.pvp.planA":
    "Open Stalker-Sentry with a fast expansion, holding the ramp with Force Fields.",
  "academy.matchups.pvp.planB":
    "If the opponent goes Robo, add Immortals and focus the Colossus with Stalkers.",
  "academy.matchups.pvp.scout.0.observation":
    "Early Stargate and Oracle at your mineral line.",
  "academy.matchups.pvp.scout.0.reaction":
    "Add a Photon Cannon in each mineral line and keep Stalkers near workers.",
  "academy.matchups.pvp.scout.1.observation":
    "Robo Bay and Colossus around 6 minutes.",
  "academy.matchups.pvp.scout.1.reaction":
    "Add Immortals and Stalkers, and focus-fire the Colossus first.",
  "academy.matchups.pvp.tempo":
    "PvP is decided by tech choices: Stalker-Sentry control vs fast Robo or Stargate.",
  "academy.matchups.pvz.planA":
    "Open Gateway expand into Immortal-Sentry, then take a fast third.",
  "academy.matchups.pvz.planB":
    "If Zerg floods Zerglings, wall with Force Fields and add Colossus behind the wall.",
  "academy.matchups.pvz.scout.0.observation":
    "Early Spawning Pool and no third base by 4 minutes.",
  "academy.matchups.pvz.scout.0.reaction":
    "Hold the wall, keep a Zealot on the ramp and queue a Sentry for Force Fields.",
  "academy.matchups.pvz.scout.1.observation":
    "Hydralisk Den or Lurker tech around 6 minutes.",
  "academy.matchups.pvz.scout.1.reaction":
    "Add Colossus and Observers, and keep your army on open ground.",
  "academy.matchups.pvz.tempo":
    "Zerg wants to drone; Protoss wants to deny creep and force fights before Hydra-Lurker.",
  "academy.matchups.tvp.planA":
    "Open 1-1-1 and pressure with Medivacs while expanding behind it.",
  "academy.matchups.tvp.planB":
    "Against a fast third, deny Colossus count with Vikings and pick off Observers.",
  "academy.matchups.tvp.scout.0.observation":
    "Cybernetics Core with no expansion by 3 minutes.",
  "academy.matchups.tvp.scout.0.reaction":
    "Prepare for gateway pressure or an Oracle: add a Bunker and Turret, keep Marines in the main.",
  "academy.matchups.tvp.scout.1.observation":
    "Robotics Facility and Colossus tech around 6 minutes.",
  "academy.matchups.tvp.scout.1.reaction":
    "Start Vikings immediately and keep your army spread against splash.",
  "academy.matchups.tvp.tempo":
    "Protoss scales with tech and splash; Terran must hit before Colossus and Storm reach critical mass.",
  "academy.matchups.tvt.planA":
    "Open Reaper expand, then transition into Siege Tank-Viking with Turrets at the natural.",
  "academy.matchups.tvt.planB":
    "If the opponent turtles, take the third base first and deny theirs with drops.",
  "academy.matchups.tvt.scout.0.observation":
    "Early Factory and no expansion by 4 minutes.",
  "academy.matchups.tvt.scout.0.reaction":
    "Expect Hellion runbys or a tank push: wall the ramp and add a Missile Turret.",
  "academy.matchups.tvt.scout.1.observation":
    "Starport with Vikings around 6 minutes.",
  "academy.matchups.tvt.scout.1.reaction":
    "Add Vikings of your own and keep your Tanks behind a wall.",
  "academy.matchups.tvt.tempo":
    "TvT is a siege duel: vision, tank positioning and air control decide the fight.",
  "academy.matchups.tvz.planA":
    "Open with a fast expansion, then pressure the third base with Bio and Medivacs.",
  "academy.matchups.tvz.planB":
    "If the Zerg masses Banelings, add Siege Tanks and spread your Marines before every fight.",
  "academy.matchups.tvz.scout.0.observation":
    "No natural expansion by 4 minutes.",
  "academy.matchups.tvz.scout.0.reaction":
    "Expect an early pool or all-in: wall your natural, build a Bunker and keep Marines at home.",
  "academy.matchups.tvz.scout.1.observation":
    "Fast Spire and Mutalisks around 6 minutes.",
  "academy.matchups.tvz.scout.1.reaction":
    "Add Turrets at each base and keep a Thor or Marine squad on defense.",
  "academy.matchups.tvz.tempo":
    "Zerg wants to drone freely and react; Terran wants to force trades before creep and tech catch up.",
  "academy.matchups.zvz.planA":
    "Open 13-12 Ling-Bane, defend the first wave, then take a fast third when safe.",
  "academy.matchups.zvz.planB":
    "Against Roach play, add Roach-Ravager and fight only behind a choke or with a surround.",
  "academy.matchups.zvz.scout.0.observation":
    "Early Baneling Nest and Zerglings at your natural.",
  "academy.matchups.zvz.scout.0.reaction":
    "Build a Spine Crawler, split your Lings and keep a Queen on the ramp.",
  "academy.matchups.zvz.scout.1.observation":
    "Fast third base before 5 minutes.",
  "academy.matchups.zvz.scout.1.reaction":
    "Punish with a Ling-Bane runby and deny the third with a small Roach force.",
  "academy.matchups.zvz.tempo":
    "ZvZ is a knife fight: the player who over-drones first usually dies.",

  // ── Races ───────────────────────────────────────────────────────────────
  "academy.races.protoss.fit":
    "You prefer precise tech choices, force fields and powerful late-game armies.",
  "academy.races.protoss.identity":
    "Protoss wins by protecting expensive units with shields, positioning and tech timing.",
  "academy.races.protoss.macroLoop":
    "Chrono Boost Nexuses and tech, keep Warp Gates cycling and use Sentries for defense.",
  "academy.races.protoss.strengths":
    "Strong defensive tools (Shield Battery, Force Field), warp-in reinforcement and late-game deathballs.",
  "academy.races.protoss.structures.cyberneticsCore":
    "Unlocks Adepts, Warp Gate research and air upgrades.",
  "academy.races.protoss.structures.gateway":
    "Trains Gateway units and transforms into Warp Gates.",
  "academy.races.protoss.structures.nexus":
    "Trains Probes and provides Chrono Boost; one per base.",
  "academy.races.protoss.tagline":
    "Ancient faction: expensive, powerful units produced from a single warp-in tech tree.",
  "academy.races.protoss.watchOuts":
    "Losing expensive units is devastating; scouting is required to pick the right tech.",
  "academy.races.terran.fit":
    "You like a clear production cycle and controlling the map with Tanks and drops.",
  "academy.races.terran.identity":
    "Terran trades efficiently with Bio and wins long games with Mech and Battlecruisers.",
  "academy.races.terran.macroLoop":
    "Keep production on add-ons, drop MULEs, build SCVs continuously and use the Orbital Command scan.",
  "academy.races.terran.strengths":
    "Best harassment tools (drops, Banshees, mines), strong static defense and repair.",
  "academy.races.terran.structures.barracks":
    "Trains Bio; add-ons unlock upgrades and more production.",
  "academy.races.terran.structures.commandCenter":
    "Trains SCVs and upgrades into Orbital Command or Planetary Fortress.",
  "academy.races.terran.structures.factory":
    "Trains mech units and unlocks Hellions, Tanks and Widow Mines.",
  "academy.races.terran.tagline":
    "Human faction: liftable buildings, add-on production and the strongest siege line.",
  "academy.races.terran.watchOuts":
    "Supply blocks and losing Medivacs end games instantly; Tanks need vision and coverage.",
  "academy.races.zerg.fit":
    "You like reacting, surrounding and converting economy into a sudden army.",
  "academy.races.zerg.identity":
    "Zerg drones greedily, spreads creep and converts Larva into the perfect counter army.",
  "academy.races.zerg.macroLoop":
    "Inject Larva every cycle, spread creep, build Overlords ahead of supply and defend with Queens.",
  "academy.races.zerg.strengths":
    "Fastest economy growth, excellent scouting and remax potential.",
  "academy.races.zerg.structures.hatchery":
    "Produces Larva and trains Queens; can become a Lair or Hive.",
  "academy.races.zerg.structures.lair":
    "Unlocks Lair tech including Hydralisks, Mutalisks and Overseers.",
  "academy.races.zerg.structures.spawningPool":
    "Unlocks Zerglings and Queens, and is required for most tech.",
  "academy.races.zerg.tagline":
    "Swarm faction: one Hatchery produces all units through Larva and can flood in waves.",
  "academy.races.zerg.watchOuts":
    "Over-droning loses to pressure; missing injects and supply blocks collapse the swarm.",

  // ── Roadmap ─────────────────────────────────────────────────────────────
  "academy.roadmap.bronze_gold.focus.0":
    "Produce workers without stalling to 66+ (16 minerals + 6 gas per base).",
  "academy.roadmap.bronze_gold.focus.1":
    "Pre-build supply; keep supply block under 25s before 06:00.",
  "academy.roadmap.bronze_gold.focus.2": "Spend the bank: add production buildings, then A-move with the bigger army.",
  "academy.roadmap.bronze_gold.ignore.0":
    "Ignore multi-prong drops, complex pre-splits, and hard spellcasters (Ghost, Viper, High Templar).",
  "academy.roadmap.bronze_gold.ignore.1":
    "Ignore perfect scouting reads - worker/supply/spending loops first.",
  "academy.roadmap.bronze_gold.title": "Stage 1 - Bronze to Gold (Macro Engine)",
  "academy.roadmap.bronze_gold.videoNote":
    "ViBElol explains the Bronze-to-GM ladder path with simple, repeatable rules.",
  "academy.roadmap.day1.focus.0":
    "Finish the Day-0 checklist (Simple Command Card OFF; Game Timer, Build Grid, Life Bars Always, Enemy Selection, Flyer Helper Always).",
  "academy.roadmap.day1.focus.1":
    "Bind town halls to 4/5, production to 3, army to 1/2; drill constant workers + pre-building supply.",
  "academy.roadmap.day1.focus.2":
    "Play 2 games vs A.I. with Attack-Move only (A + click). Open /demo or upload one replay to see worker/supply charts.",
  "academy.roadmap.day1.ignore.0":
    "Ignore second-by-second build orders, scouting reads, and spellcaster control.",
  "academy.roadmap.day1.ignore.1":
    "Ignore multi-army splits and multi-prong drops - one army, one job.",
  "academy.roadmap.day1.title": "Stage 0 - First Boot (Day 1)",
  "academy.roadmap.master_plus.focus.0":
    "Hold race mechanic efficiency above 85% even mid-fight (Inject / MULE / Chrono).",
  "academy.roadmap.master_plus.focus.1":
    "Attack/harass on multiple fronts (multi-prong/runby) without macro slipping at home.",
  "academy.roadmap.master_plus.focus.2":
    "Preserve key units/spellcasters and flank from multiple angles; chase Trade Ratio 1.4x+.",
  "academy.roadmap.master_plus.ignore.0":
    "Ignore nothing: at Master+ every small detail is contested - polish per matchup.",
  "academy.roadmap.master_plus.ignore.1":
    "Ignore one-off cheese rage - fix the repeatable pattern, review in 10-game blocks.",
  "academy.roadmap.master_plus.title":
    "Stage 3 - Master+ (Tempo, Mechanics & Multitasking)",
  "academy.roadmap.plat_diamond.focus.0":
    "Scout the enemy Natural around 02:00 (worker, Overlord, or Reaper).",
  "academy.roadmap.plat_diamond.focus.1":
    "Run +1/+1 into +2/+2 continuously and take the Third on time.",
  "academy.roadmap.plat_diamond.focus.2":
    "Form a wide concave before fighting and bring Detection vs hidden threats.",
  "academy.roadmap.plat_diamond.ignore.0":
    "Ignore simultaneous 3-front micro - one fight plus clean macro at home is enough.",
  "academy.roadmap.plat_diamond.ignore.1":
    "Ignore last-percent energy optimization in late game.",
  "academy.roadmap.plat_diamond.title":
    "Stage 2 - Platinum to Diamond (Scout, Upgrades & Concave)",
  "academy.roadmap.plat_diamond.videoNote":
    "PiG's coaching sessions focus on decision-making, scouting and clean macro.",

  // ── Simplified tech trees ───────────────────────────────────────────────
  "academy.tech.protoss.gateway": "Gateway: Gateway → Cybernetics Core",
  "academy.tech.protoss.gatewayNote":
    "Cybernetics Core unlocks Warp Gate research and Adepts.",
  "academy.tech.protoss.robotics": "Robotics: Robo Facility → Robo Bay",
  "academy.tech.protoss.roboticsNote":
    "Robo Bay unlocks Colossus and Disruptor; Observers come from the Facility.",
  "academy.tech.protoss.stargate": "Stargate: Stargate → Fleet Beacon",
  "academy.tech.protoss.stargateNote":
    "Fleet Beacon unlocks Carriers and Tempests; Phoenixes control the air early.",
  "academy.tech.terran.air": "Air: Starport → Fusion Core",
  "academy.tech.terran.airNote":
    "Fusion Core unlocks Battlecruisers; keep Vikings for vision.",
  "academy.tech.terran.bio": "Bio: Barracks → Factory → Starport",
  "academy.tech.terran.bioNote":
    "Unlock Medivacs and Vikings before committing to a long Bio game.",
  "academy.tech.terran.mech": "Mech: Factory → Armory",
  "academy.tech.terran.mechNote":
    "Armory unlocks upgrades and Thors; add Tanks before air.",
  "academy.tech.zerg.air": "Air: Spire → Greater Spire",
  "academy.tech.zerg.airNote":
    "Greater Spire unlocks Brood Lords; Corruptors protect them.",
  "academy.tech.zerg.swarm": "Swarm: Pool → Roach Warren → Hydralisk Den",
  "academy.tech.zerg.swarmNote":
    "Lurkers require a Hydralisk Den and Hive; add Overseers for vision.",
  "academy.tech.zerg.tech": "Tech: Evolution Chamber → Infestation Pit",
  "academy.tech.zerg.techNote":
    "Evolution Chambers double as upgrades and defense; Infestation Pit unlocks Infestors.",

  // ── Unit roles ──────────────────────────────────────────────────────────
  "academy.units.protoss-colossus.positioning":
    "Stand behind the army and focus clumps; keep anti-air nearby.",
  "academy.units.protoss-colossus.role":
    "Long-range splash unit that melts light ground armies.",
  "academy.units.protoss-immortal.positioning":
    "Target armored units from behind the frontline; avoid mass light units.",
  "academy.units.protoss-immortal.role":
    "Armored ground specialist that shreds tanks and heavy units.",
  "academy.units.protoss-observer.positioning":
    "Park Observers over watch towers and army paths, never over enemy anti-air.",
  "academy.units.protoss-observer.role":
    "Cloaked detector that reveals the map and enemy tech.",
  "academy.units.protoss-stalker.positioning":
    "Use Blink to poke and retreat; stay behind Zealots in a concave.",
  "academy.units.protoss-stalker.role":
    "Mobile ranged unit with Blink for kiting and escaping.",
  "academy.units.protoss-zealot.positioning":
    "Charge first, but never into splash; keep Zealots between the enemy and your Stalkers.",
  "academy.units.protoss-zealot.role":
    "Durable melee frontline that absorbs damage for ranged units.",
  "academy.units.terran-marine.positioning":
    "Spread Marines in a wide concave behind Marauders; never clump against splash.",
  "academy.units.terran-marine.role":
    "Cheap ranged core unit; the backbone of Bio play and the best answer to air.",
  "academy.units.terran-medivac.positioning":
    "Keep Medivacs behind the army and pick up units before they die.",
  "academy.units.terran-medivac.role":
    "Heals Bio and drops armies across the map; the core of Terran mobility.",
  "academy.units.terran-raven.positioning":
    "Keep the Raven behind your army and use Detection before engaging cloaked units.",
  "academy.units.terran-raven.role":
    "Detector and spellcaster with defensive drones and interference matrix.",
  "academy.units.terran-siege-tank.positioning":
    "Siege behind a wall or on high ground with vision; unsiege before moving.",
  "academy.units.terran-siege-tank.role":
    "Long-range siege unit that controls chokes and shreds ground armies.",
  "academy.units.terran-viking.positioning":
    "Control air space before the fight and land only when anti-air is cleared.",
  "academy.units.terran-viking.role":
    "Anti-air and long-range siege support; lands to add ground damage.",
  "academy.units.zerg-hydralisk.positioning":
    "Stay behind Roaches or walls and spread against splash.",
  "academy.units.zerg-hydralisk.role":
    "Ranged anti-air core that scales with upgrades and Lurker support.",
  "academy.units.zerg-mutalisk.positioning":
    "Harass mineral lines from two angles and regroup before anti-air arrives.",
  "academy.units.zerg-mutalisk.role":
    "Fast harassment flyer that trades in packs and controls the map.",
  "academy.units.zerg-overseer.positioning":
    "Keep one Overseer with each army group and one near your main.",
  "academy.units.zerg-overseer.role":
    "Flying detector and scout that reveals cloaked units and drops creep.",
  "academy.units.zerg-roach.positioning":
    "Fight behind a choke and burrow to heal; avoid open ground against Immortals.",
  "academy.units.zerg-roach.role":
    "Durable early ranged unit that anchors Zerg ground armies.",
  "academy.units.zerg-zergling.positioning":
    "Flank from two directions and surround; never trickle Lings into a wall.",
  "academy.units.zerg-zergling.role":
    "Fast, cheap melee unit for surrounds, runbys and map presence.",
  "academy.bridge.defendHarassCta": "Learn to defend harassment →",
  "academy.bridge.defendHarassTip": "Place defense by clock time: batteries, turrets, or spines ready before the 03:45-04:30 window.",
  "academy.bridge.earlyGasCta": "Fix early gas float →",
  "academy.bridge.earlyGasTip": "If gas banks while minerals stall, you took geysers too early - cut gas workers and spend.",
  "academy.bridge.f2RelianceCta": "Quit the F2 habit →",
  "academy.bridge.f2RelianceTip": "Bind town halls to 4/5 and army to 1/2; reserve Select All Army for stragglers only.",
  "academy.bridge.fixLateExpansionCta": "Learn expansion timing →",
  "academy.bridge.fixLateExpansionTip": "Open the next base when the current one saturates (16+6), not after the bank explodes.",
  "academy.bridge.fixMacroMechanicCta": "Automate your race mechanic →",
  "academy.bridge.fixMacroMechanicTip": "Put town halls on one group and run MULE, Inject, or Chrono on a steady clock.",
  "academy.bridge.fixResourceFloatCta": "Learn to spend the bank →",
  "academy.bridge.fixResourceFloatTip": "When minerals roll, add production or expand - banked minerals do not shoot.",
  "academy.bridge.fixSupplyBlockCta": "Learn the 6-8 supply rule →",
  "academy.bridge.fixSupplyBlockTip": "Glance at top-right supply right after every production round.",
  "academy.bridge.fixWorkerIdleCta": "Never idle the town hall →",
  "academy.bridge.fixWorkerIdleTip": "Produce from group 4/5 without moving the camera home.",
  "academy.bridge.matchupQuickTip": "Open the exact matchup brief for this game and its scout windows.",
  "academy.bridge.upgradeContinuityCta": "Keep upgrades continuous →",
  "academy.bridge.upgradeContinuityTip": "Queue the next +1/+1 tier the moment the previous tier finishes.",
  "academy.bridge.viewGuideCta": "Open Academy lesson →",
  "academy.bridge.viewGuideTip": "Read the lesson, then replay the moment it describes.",
  "academy.bridge.viewMatchupCta": "Open matchup brief →",
  "academy.arcade.salt.purpose": "Build-order practice mod (SALT / EMBOT): rehearse the first 5 minutes - workers, supply, opening - with a 1-second reset.",
  "academy.arcade.salt.practice": "Run the opening 10 times in SALT or EMBOT until workers and supply never stall. Search SALT in Custom - Arcade.",
  "academy.arcade.starcraftMaster.purpose": "Blizzard's own Starcraft Master: 30 short micro puzzles for stutter-step, focus fire, high ground, and pre-splitting.",
  "academy.arcade.starcraftMaster.practice": "Clear puzzles in order without ladder pressure; replay any puzzle three times in a row before moving on.",
  "academy.arcade.darglein.purpose": "Darglein's Multitasking Trainer: fight at the front while never forgetting to produce and inject at home (Minute Micro style).",
  "academy.arcade.darglein.practice": "For Platinum-Master: play one round, check where production stalled, then immediately replay. Search the exact name in Custom - Arcade.",
  "academy.concepts.combat.ruleWalkIn": "1) Spellcaster Walk-in: High Templar, Viper, Infestor, Raven, and Ghost have short range or no auto-attack. In a general Attack-Move they march to the front and die first. Put casters on control group 2 or Follow a ranged unit behind the line.",
  "academy.concepts.combat.ruleBreakpoints": "2) Upgrade Breakpoints: +1/+1 changes shots-to-kill for fast attackers (Marine, Zergling, Zealot) and flat-reduces incoming shots. Do not take a straight fight two upgrade tiers down; queue the next tier the moment the previous one finishes.",
  "academy.concepts.combat.ruleOverkill": "3) Overkill vs Focus Fire: Right-clicking 20 Stalkers or 6 Siege Tanks onto one Zergling wastes most damage and blocks the rest. Focus Fire only high-value threats (Baneling, Medivac, Warp Prism, Colossus, Lurker, Siege Tank); otherwise Attack-Move and let fire distribute.",
  "academy.concepts.combat.ruleRally": "4) Rally Point & Defender Advantage: Defenders spawn at the fight and reinforce instantly. Never rally production straight into enemy units - troops trickle in and die one by one. Rally to a safe staging point by your Natural, then move as a group.",
  "academy.day0.checklistTitle": "Day-0 Checklist: Six Settings Before Game One",
  "academy.day0.checklistIntro": "Open Options now and apply all six. Two minutes here prevents twenty games of hidden commands, blind walls, and invisible timers.",
  "academy.day0.gameTimer": "Shows the match clock top-left so you can check 02:00 scouts, 05:00/07:00 worker benchmarks, and upgrade timings against TZP.GG without guessing.",
  "academy.day0.lifeBars": "Set to Always (Damaged is second-best) so you see healthy vs hurt units and town-hall energy at a glance (Orbital, Queen inject cooldowns, Nexus energy).",
  "academy.day0.enemySelection": "Lets you click enemy units and structures to inspect upgrades and tech - the fastest way to confirm +1/+1 status or a hidden tech building.",
  "academy.day0.flyerHelper": "Set to Always: draws a vertical guide from flyers to the ground so drops, Warp-ins, and anti-air positioning land where you intend.",
  "academy.day0.gridTitle": "Hotkey Layout: Grid vs Standard (and Steal)",
  "academy.day0.gridBody": "Standard spreads commands by race. Grid gathers every command into the left-hand QWER / ASDF / ZXCV block matching the on-screen buttons - learn once, play all three races. Players from MOBA (LoL/Dota) usually adapt to Grid fastest.",
  "academy.day0.gridMobaTip": "New to RTS? Either layout works if you commit. Pick Grid if you came from MOBA; pick Standard if you prefer Blizzard defaults. Never mix layouts mid-learning.",
  "academy.day0.stealTitle": "Control Group Steal: Take Away Without Duplicating",
  "academy.day0.stealBody": "Assign Create Control Group and Take Away Units (Steal) to peel a squad (for example a drop defense team) out of your main army group without leaving ghosts in both groups. Steal for splits; plain Shift-add for reinforcements.",
  "academy.day0.f2Title": "Quit F2 (Select All Army): Three Disasters, Three Steps",
  "academy.day0.f2Intro": "F2 feels safe and quietly loses games. Replace the reflex with proper groups.",
  "academy.day0.f2Disaster0": "Disaster 1 - Door collapse: F2 drags the Zealot/Adept holding your Wall-off door. Zerglings pour in and erase the Natural.",
  "academy.day0.f2Disaster1": "Disaster 2 - Blind map: F2 recalls Observers and Overseers scouting the enemy base. You lose all vision at the exact moment you need it.",
  "academy.day0.f2Disaster2": "Disaster 3 - Abandoned defense: F2 pulls the squad guarding a Third-base drop to mid-map. The drop lands unopposed.",
  "academy.day0.f2Step0": "Step 1 - Move or unbind Select All Army (for example to F9, or unbound for 10 games) so F2 stops being one reflex away.",
  "academy.day0.f2Step1": "Step 2 - Build the Shift+1 reflex: the instant units warp in or exit a Rally Point, box them and Shift+1 into your army group.",
  "academy.day0.f2Step2": "Step 3 - Reserve Select All Army (UI button) for one job only: recovering a single straggler stuck in a corner. Everything else moves by groups.",
  "academy.day0.stateOff": "OFF - required",
  "academy.day0.stateOn": "ON - required",
  "academy.day0.stateAlways": "ALWAYS - required",
  "academy.glossary.proxy.short": "Production built in the enemy half (Proxy Barracks/Gate) to hit before defenses exist. Pure cheese/all-in timing.",
  "academy.glossary.proxy.example": "A hidden Proxy Barracks near your Natural means Marines arrive at 01:30 - scout the dead space and pull workers.",
  "academy.glossary.rush.short": "Fast, committed early pressure before economy tech kicks in. Beats greedy openings; loses if scouted and held.",
  "academy.glossary.rush.example": "12-Pool speedlings at 01:45 are a rush: wall, Queens, and army outrank Drones until it is held.",
  "academy.glossary.techSwitch.short": "Abandoning one tech path for another (Bio to Mech, Roach to Lurker) to answer the enemy composition.",
  "academy.glossary.techSwitch.example": "Seeing Colossus against pure Marine means Tech Switch to Vikings, not more Marines.",
  "academy.glossary.transition.short": "Moving from early units to mid/late composition without dying in between (early defense to +1/+1 timing).",
  "academy.glossary.transition.example": "After holding the first push, Transition means starting +1/+1 and the third base in the same window.",
  "academy.glossary.greed.short": "Greedy expansion/tech before safety: faster economy, fragile defense. Punished by timings and cheese.",
  "academy.glossary.greed.example": "Third Hatchery before speed against Protoss timings is greed - detection and Queens first.",
  "academy.glossary.tempo.short": "Who dictates when fights happen. Having tempo means forcing reactions; losing it means playing catch-up.",
  "academy.glossary.tempo.example": "Drops every minute steal tempo: the defender reacts while the attacker sets the clock.",
  "academy.glossary.amove.short": "Attack-Move (A + left-click): units advance and auto-engage the nearest enemy. The default fight command.",
  "academy.glossary.amove.example": "A-move into mid-map, do not right-click: right-click walks through the enemy and dies without shooting.",
  "academy.glossary.moveCommand.short": "Move Command (right-click on ground): pure movement, no engagement. Misclicking it into a fight is fatal.",
  "academy.glossary.moveCommand.example": "Right-clicking past Siege Tanks is a Move Command misclick - your army walks in and never fires.",
  "academy.glossary.stutterStep.short": "Stutter-step / Kiting: move-fire-move cycles that keep range while dealing damage (best vs slower melee).",
  "academy.glossary.stutterStep.example": "Marines stutter-stepping backward out-damage chasing Zerglings who never connect.",
  "academy.glossary.preSplit.short": "Pre-splitting: spreading units into a wide concave before contact so splash and surrounds hit fewer units.",
  "academy.glossary.preSplit.example": "Pre-split Marines in an arc before Banelings arrive; clumped Marines all die to three Banelings.",
  "academy.glossary.chokePoint.short": "Choke Point: narrow terrain (ramp, gap) where numbers cannot apply at once - defender trades up.",
  "academy.glossary.chokePoint.example": "Holding the Natural ramp choke with three units body-blocking beats ten units in the open.",
  "academy.glossary.focusFire.short": "Focus Fire / Target Fire: right-click one high-value target with everything. Rarely correct vs cheap units.",
  "academy.glossary.focusFire.example": "Focus Fire the Warp Prism, not the Zealots - killing the Prism stops the warp-in, zealots just tank.",
  "academy.glossary.flanking.short": "Flanking: attacking from two angles so the enemy cannot concave or retreat cleanly.",
  "academy.glossary.flanking.example": "Lings from the front and back while Roaches pin the front is a flank - surrounds become possible.",
  "academy.glossary.runby.short": "Runby: slipping units past the front line directly into workers/economy instead of fighting the army.",
  "academy.glossary.runby.example": "Six Zerglings running by the door into minerals force a worker pull while the main fight happens elsewhere.",
  "academy.glossary.drop.short": "Drop / Multi-prong: transporting units (Medivac, Warp Prism, Overlord) to attack away from the main army.",
  "academy.glossary.drop.example": "Medivac drops at Main and Third at once are multi-prong: one army cannot be in both places.",
  "academy.glossary.baseTrade.short": "Base Trade: both sides destroy bases simultaneously; winner is whoever keeps army/production alive.",
  "academy.glossary.baseTrade.example": "In a base trade, kill their production and keep yours flying (lift CCs) - army value alone loses.",
  "academy.glossary.zoneControl.short": "Zone Control / Siege: locking terrain with durable fire (Tanks, Lurkers, batteries) the enemy cannot enter.",
  "academy.glossary.zoneControl.example": "Sieged Tanks on the high-ground choke create zone control: walk in and the arc melts you.",
  "academy.glossary.mainNaturalThird.short": "Your bases in order: Main (high-ground start), Natural (second, at ramp), Third (third outward). Say the names to communicate defense.",
  "academy.glossary.mainNaturalThird.example": "Practice call: defend Natural, expand Third - three words every coach uses.",
  "academy.glossary.holdPosition.short": "Hold Position (H): unit stands and blocks/attacks without chasing. The door unit sealing a Wall-off gap.",
  "academy.glossary.holdPosition.example": "One Zealot on Hold Position seals the Natural wall gap; remove it (F2) and lings flood in.",
  "academy.glossary.simCity.short": "SimCity: arranging buildings tightly so gaps seal, production clusters, and splash is minimized.",
  "academy.glossary.simCity.example": "Tight SimCity around the ramp leaves one choke gap for your door unit instead of five holes.",
  "academy.glossary.maynard.short": "Maynard (Worker Transfer): moving surplus workers from a saturated base to a new one without idling.",
  "academy.glossary.maynard.example": "Saturated Main (16/16 red) - Maynard 6 workers to the new Natural the second it lands.",
  "academy.glossary.floating.short": "Floating (Unspent): minerals/gas sitting in the bank instead of becoming units, bases, or upgrades.",
  "academy.glossary.floating.example": "Floating 1,200 minerals at 6 minutes means you skipped production - banked minerals do not shoot.",
  "academy.glossary.highGround.short": "High Ground Advantage: units uphill see/shoot down; units downhill cannot see/shoot up without vision.",
  "academy.glossary.highGround.example": "Stalkers on high ground shoot Marines below for free; Marines below cannot return fire without climbing.",
  "academy.glossary.creep.short": "Creep: Zerg ground network from Hatchery/Tumors. Speeds Zerg, restores health, grants vision corridors.",
  "academy.glossary.creep.example": "Extended creep to mid-map lets Queens and lings intercept drops early - no creep, no warning.",
  "academy.glossary.detection.short": "Detection: revealing Cloaked/Burrowed units (Raven/Scan, Overseer/Spore, Observer/Cannon/Revelation).",
  "academy.glossary.detection.example": "No detection vs Dark Templar equals free Probe kills - keep an Observer with the army and at each base.",
  "academy.glossary.raceMechanic.short": "Race town-hall cycle: Terran MULE/Scan, Zerg Larva Inject, Protoss Chrono Boost. Free throughput on a clock.",
  "academy.glossary.raceMechanic.example": "Master habit: inject, MULE, or Chrono on a 25-30s rhythm even mid-fight - set town halls to group 4/5.",
  "academy.glossary.instantRemax.short": "Instant Remax: refilling to near-max supply in one burst (Zerg Larva waves after a trade).",
  "academy.glossary.instantRemax.example": "After a winning trade, Instant Remax spends 12 Larva at once - the next army exists before the opponent recovers.",
  "academy.metrics.sq.label": "Spending Quotient (SQ)",
  "academy.metrics.sq.desc": "Income-matched spending efficiency: higher when income is absorbed by production instead of banked.",
  "academy.metrics.sq.target": "Target: 75-85 (Diamond/Master). Below 55: add production before expanding income.",
  "academy.metrics.supplyBlock.label": "Supply Block (seconds & %)",
  "academy.metrics.supplyBlock.desc": "Seconds pinned at your supply cap below 200/200, freezing all production. Denominator errors punish maxed armies - TZP.GG targets early discipline.",
  "academy.metrics.supplyBlock.target": "Target: under 15s before 06:00; 0s early block earns Clean Supply discipline.",
  "academy.metrics.unspent.label": "Early Unspent Minerals",
  "academy.metrics.unspent.desc": "Average banked minerals in the first 7 minutes. Every 400 idle minerals is roughly one base or eight Marines missing from the field.",
  "academy.metrics.unspent.target": "Target: keep early average low and rolling; spikes mean production count lags base count.",
  "academy.metrics.tradeRatio.label": "Trade Ratio at E1/E2",
  "academy.metrics.tradeRatio.desc": "Value destroyed divided by value lost in the graphed major fights. Above 1.2x you profit; below 0.8x you bleed (uphill chokes, splash, missing upgrades or Detection).",
  "academy.metrics.tradeRatio.target": "Target: above 1.2x consistently; 1.5x+ earns Trade Master polish at higher leagues (see Combat Rules).",
  "academy.metrics.overall.label": "Overall = Avg(Macro, Micro) + 3-Game Drill",
  "academy.metrics.overall.desc": "Macro Rank and Micro Rank are scored independently; Overall averages them. The Active Drill locks one metric for three straight games so change is measurable.",
  "academy.metrics.overall.target": "Target: pass the locked drill for 3 games before rotating. AI scores stay within ±5 of deterministic Overall by design.",
  "academy.page.badge": "STARCRAFT II ACADEMY & B2GM LIBRARY",
  "academy.page.title": "Solid Fundamentals for Newcomers & Bronze-to-GM Roadmap",
  "academy.page.subtitle": "Master the 1v1 core loop, three-race macro mechanics, and the 22.4 loops/sec Faster clock - paired with TZP.GG 3-game drills so every report points to one fixable lesson.",
  "academy.page.demoCta": "Try Live Demo Report",
  "academy.page.tabBasics": "1. Core Fundamentals & Day-1 Controls",
  "academy.page.tabBasicsSub": "Day-0 setup · Macro vs Micro · 16+6 saturation",
  "academy.page.tabRaces": "2. Three Races, Tags & Tech Trees",
  "academy.page.tabRacesSub": "Terran · Zerg · Protoss production models",
  "academy.page.tabMatchups": "3. Six Matchup Principles",
  "academy.page.tabMatchupsSub": "Who pressures, who expands, scout red flags",
  "academy.page.tabGlossary": "4. Bilingual Glossary EN–VI",
  "academy.page.tabGlossarySub": "36 core terms · searchable",
  "academy.page.tabRoadmap": "5. Zero-to-Hero Roadmap & Arcade",
  "academy.page.tabRoadmapSub": "4 stages · permission to ignore · ladder mindset",
  "academy.page.loading": "Loading Academy…",
  "academy.page.focusHint": "Lesson highlighted from your match report.",
  "academy.glossaryUi.title": "Searchable Bilingual Glossary EN–VI",
  "academy.glossaryUi.subtitle": "36 core terms in three groups. Canonical English stays untouched so AI Coach wording matches instantly.",
  "academy.glossaryUi.searchPlaceholder": "Search Concave, kẹt supply, bão hòa…",
  "academy.glossaryUi.searchHint": "Searches English names, aliases, and Vietnamese meanings. Try: inject, wall, chuyển dân.",
  "academy.glossaryUi.filterAll": "All groups",
  "academy.glossaryUi.filterStrategy": "Strategy & Tempo",
  "academy.glossaryUi.filterCombat": "Combat & Micro",
  "academy.glossaryUi.filterEconomy": "Economy, Map & Defense",
  "academy.glossaryUi.empty": "No term matches. Clear the search or pick another group.",
  "academy.glossaryUi.exampleLabel": "In-game example:",
  "academy.roadmapUi.stagePickerTitle": "Where are you right now?",
  "academy.roadmapUi.stagePickerHint": "Pick your stage. Each stage has exactly 3 jobs - plus explicit permission to ignore everything else.",
  "academy.roadmapUi.focusTitle": "Your 3 jobs at this stage",
  "academy.roadmapUi.ignoreTitle": "You MAY ignore at this stage",
  "academy.roadmapUi.drillsTitle": "TZP.GG drills for this stage",
  "academy.roadmapUi.anxietyTitle": "Beating Ladder Anxiety",
  "academy.roadmapUi.anxietyBody": "Matchmaking pulls everyone toward ~50% wins - even Grandmasters. A loss is not failure; it is one precise dataset point TZP.GG turns into your next drill.",
  "academy.roadmapUi.anxietyUnranked": "Unranked + Drill Mindset: while your 3-game Active Drill is running, queue Unranked (same skill bracket, no MMR swing shown) and reward yourself for hitting the drill goal even in a loss.",
  "academy.roadmapUi.anxietyDrill": "Win the drill, not the game: pass workers / supply / SQ targets for 3 games, then rotate. MMR follows clean macro within weeks.",
  "academy.roadmapUi.arcadeTitle": "4 Free Arcade Practice Maps",
  "academy.roadmapUi.arcadeIntro": "Already inside your SC2 client: Custom → Arcade. Search the exact names below - no downloads.",
  "academy.roadmapUi.arcadeHowToFind": "How to find: main menu → Custom → Arcade → search the exact name.",
  "academy.roadmapUi.b2gmTitle": "What is the B2GM (Bronze to GM) philosophy?",
  "academy.roadmapUi.b2gmBody": "B2GM is the most proven StarCraft II learning framework from Grandmaster coaches: instead of imitating 300-APM pro micro on day one, build rock-solid Macro discipline tier by tier before layering complex micro and scouting.",
  "academy.roadmapUi.b2gmRoutineTitle": "Recommended TZP.GG routine",
  "academy.roadmapUi.b2gmRoutine0": "Watch 1 B2GM episode matching your current league (do not jump straight to Master).",
  "academy.roadmapUi.b2gmRoutine1": "Play 3 ladder matches while TZP.GG Desktop auto-uploads your replays.",
  "academy.roadmapUi.b2gmRoutine2": "Check Active Drill & Macro Rank on /profile - move up only once you pass consistently!",
  "academy.roadmapUi.vibeTitle": "ViBE (ViBElol) — B2GM 2027 Series",
  "academy.roadmapUi.vibeBody": "ViBElol's newest ongoing B2GM series built for the current patch. Renowned for deep macro discipline, showing step-by-step why rock-solid economy and clean production cycles carry you from Bronze through Diamond without frantic APM.",
  "academy.roadmapUi.vibeBestFor": "Best for: players wanting up-to-date patch macro foundations, higher Spending Quotient, and fewer supply blocks.",
  "academy.roadmapUi.vibeCta": "Open ViBElol playlists",
  "academy.roadmapUi.pigTitle": "PiG — B2GM 2023 Series",
  "academy.roadmapUi.pigBody": "Complete 3-race B2GM series with crystal-clear explanations and proactive timing-attack playstyles. Ideal if you prefer sharp, aggressive gameplans alongside strong macro habits.",
  "academy.roadmapUi.pigNote": "Meta note: some 2023 build orders and balance values are outdated on the current patch - however, timing concepts, hotkey ergonomics, and engagement principles remain timeless.",
  "academy.roadmapUi.pigCta": "Open PiG Coaching playlists",
} as const;

/** Every key the deep Academy dictionary must provide (also enforced in VI). */
export type AcademyDictionaryKey = keyof typeof academyEn;
export type AcademyDictionary = Record<AcademyDictionaryKey, string>;
