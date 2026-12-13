/**
 * Deep Academy knowledge dictionary (VI) — lazy-loaded by `loadAcademyDictionary("vi")`.
 * Typed as `AcademyDictionary`, so a missing/extra key fails `tsc` immediately.
 */
import type { AcademyDictionary } from "./academy.en";

export const academyVi: AcademyDictionary = {
  // ── Arcade practice maps ────────────────────────────────────────────────
  "academy.arcade.unitTester.practice":
    "Cho Army A đấu Army B (kèm bậc nâng cấp), xem kết quả đổi quân rồi đổi lại nâng cấp. Tìm LOTV Unit Tester Online trong Custom - Arcade.",
  "academy.arcade.unitTester.purpose":
    "Thử ma trận khắc chế theo Armor Tag, breakpoint +1/+1 và concave vs tụm cục trong LOTV Unit Tester Online mà không áp lực ladder.",

  // ── Armor & attribute tags ──────────────────────────────────────────────
  "academy.armorTags.armored.label": "Giáp dày (Armored)",
  "academy.armorTags.armored.rule":
    "Đơn vị Armored ăn thêm sát thương từ Marauder, Immortal, Roach và Siege Tank.",
  "academy.armorTags.biological.label": "Sinh học (Biological)",
  "academy.armorTags.biological.rule":
    "Đơn vị Biological yếu trước Baneling, Ghost, High Templar và Widow Mine.",
  "academy.armorTags.cloaked.label": "Tàng hình / Chui đất",
  "academy.armorTags.cloaked.rule":
    "Đơn vị tàng hình hoặc chui đất chỉ bị đánh khi có Detector.",
  "academy.armorTags.detector.label": "Detector (phát hiện)",
  "academy.armorTags.detector.rule":
    "Detector lộ đơn vị tàng hình và chui đất; đừng ra quân mà thiếu nó.",
  "academy.armorTags.light.label": "Giáp nhẹ (Light)",
  "academy.armorTags.light.rule":
    "Đơn vị Light chết rất nhanh trước sát thương lan của Hellion, Baneling và Colossus.",
  "academy.armorTags.massive.label": "Khổng lồ (Massive)",
  "academy.armorTags.massive.rule":
    "Đơn vị Massive ăn đòn nặng từ Viking, Corruptor và Void Ray.",
  "academy.armorTags.mechanical.label": "Máy móc (Mechanical)",
  "academy.armorTags.mechanical.rule":
    "Đơn vị Mechanical được SCV sửa và ăn thêm sát thương từ vũ khí khắc chế.",
  "academy.armorTags.psionic.label": "Linh năng (Psionic)",
  "academy.armorTags.psionic.rule":
    "Đơn vị Psionic mong manh trước Ghost, Viper và Raven; hãy để quân chắn phía trước.",
  "academy.armorTags.splash.label": "Sát thương lan (AoE)",
  "academy.armorTags.splash.rule":
    "Sát thương lan thưởng cho việc tản quân và trừng phạt đội hình dồn cục.",

  // ── Core concepts ───────────────────────────────────────────────────────
  "academy.concepts.combat.mistake":
    "A-move cả cục quân qua choke lên dốc vào sát thương lan mà không có Detector - quân bốc hơi bất kể tay nhanh chậm.",
  "academy.concepts.combat.summary":
    "Thua sớm đa phần không phải thua APM. Đó là 4 lỗi lặp lại: spellcaster tự đi bộ lên tuyến đầu, đánh khi thua nâng cấp, lãng phí sát thương vì Overkill, và để quân trickle qua Rally Point xấu.",
  "academy.concepts.combat.takeaway":
    "Tách caster riêng, tôn trọng breakpoint +1/+1, để A-move tự dàn hỏa lực và rally về nơi an toàn - rồi mới dàn concave. Thứ tự quan trọng hơn tốc độ tay dưới Master.",
  "academy.concepts.combat.title": "Bốn quy luật giao tranh giữ bạn sống sót",
  "academy.concepts.day0.mistake":
    "Chơi 20 trận đầu với cài đặt mặc định và F2 - bạn sẽ bấm nhầm xuyên giao tranh mà không hiểu vì sao tường và scout cứ biến mất.",
  "academy.concepts.day0.summary":
    "6 cài đặt trong Options quyết định bạn có tập được A-move, đọc mốc nâng cấp hay wall dốc kín không. Sửa một lần trước trận ladder đầu tiên - rồi cai phản xạ F2 (Select All Army) kéo quân giữ cửa và detector về nhà.",
  "academy.concepts.day0.takeaway":
    "Tắt Simple Command Card đầu tiên. Không tắt nó, Attack-Move, Hold Position và Patrol bị ẩn hoàn toàn và không học được thao tác Ngày 1.",
  "academy.concepts.day0.title": "Cài đặt Ngày 0 & Bẫy F2",
  "academy.concepts.macroMechanics.mistake":
    "Bỏ inject hoặc chrono hai phút trong khi lo micro một đợt drop.",
  "academy.concepts.macroMechanics.summary":
    "Mỗi tộc có một kỹ năng kinh tế lặp lại; bỏ lỡ sẽ cộng dồn thành lợi thế dân vĩnh viễn cho đối thủ.",
  "academy.concepts.macroMechanics.takeaway":
    "Gắn kỹ năng vào chu kỳ: inject mỗi 29 giây, chrono mỗi khoảng 20 giây, thả MULE sau mỗi nhịp năng lượng.",
  "academy.concepts.macroMechanics.title": "Macro mechanic: MULE, Chrono, Inject",
  "academy.concepts.controls.mistake":
    "Chuột phải lao vào giao tranh, rê chuột mép màn hình giữa các mỏ, và bỏ dân đứng chơi sau mỗi công trình - 3 thói quen âm thầm thua cuộc đua kinh tế.",
  "academy.concepts.controls.summary":
    "Chuột phải xuống đất là Move Command: quân đi xuyên qua địch và chết không bắn trả. Khi giao tranh hãy dùng Attack-Move (A + chuột trái) 95% thời gian để quân tự bắn kẻ địch gần nhất. Gán nhà chính vào 4/5, nhà lính vào 3, quân chủ lực vào 1/2 (Ctrl gán, Shift thêm, Steal tách ra). Lưu camera mỏ vào Ctrl+F1-F4, bấm F1-F4 nhảy tức thì. Giữ Shift xếp lệnh: xây xong nhà, Shift+chuột phải vào khoáng để dân tự quay lại làm.",
  "academy.concepts.controls.takeaway":
    "Dùng bố cục tối giản ngay hôm nay: 4/5 nhà chính, 3 nhà lính, 1/2 quân, F1-F4 các mỏ. Bạn đẻ dân và inject không cần kéo màn hình về nhà.",
  "academy.concepts.controls.title":
    "4 thao tác Ngày 1: A-move, Control Groups, Camera Hotkeys, Shift-Queue",
  "academy.concepts.macroVsMicro.mistake":
    "Luyện stutter-step trong khi kẹt Supply với 26 dân - micro không cứu được nền kinh tế không ra nổi quân.",
  "academy.concepts.macroVsMicro.summary":
    "Macro là kinh tế và sản xuất: đẻ dân, xây Supply, mở mỏ, biến tiền tồn thành quân. Micro là điều khiển giao tranh: tản quân, kiting, tung kỹ năng, chọn vị trí. Dưới Diamond, người có cục quân to hơn thắng gần như mọi lần - 20 Marine chỉ A-move rồi thả tay luôn nghiền nát 8 Marine được micro ở 300 APM.",
  "academy.concepts.macroVsMicro.takeaway":
    "Từ Bronze đến Diamond, khoảng 80% chiến thắng đến từ Macro và 20% từ độ hoàn thiện giao tranh. Sửa vòng lặp dân/Supply/tiền trước khi luyện tản quân hoa mỹ.",
  "academy.concepts.macroVsMicro.title": "Macro vs Micro: 20 Marine thắng 8 Marine 300 APM",
  "academy.concepts.metrics.mistake":
    "Cố nâng Overall bằng cách micro một giao tranh trong khi mục tiêu Drill (dân, Supply, SQ) vẫn đỏ suốt 3 trận.",
  "academy.concepts.metrics.summary":
    "TZP.GG tách Macro Rank (kinh tế/sản xuất) khỏi Micro Rank (giao tranh); Overall = Avg(Macro, Micro). Năm chỉ số giải thích hầu hết báo cáo: Spending Quotient, giây kẹt Supply, khoáng tồn sớm, Trade Ratio ở các pha giao tranh lớn (E1/E2) và Active Drill 3 trận. Mỗi block 3 trận chỉ sửa 1 chỉ số.",
  "academy.concepts.metrics.takeaway":
    "Đi từ trên xuống: nếu Supply Block hay Unspent đỏ thì sửa Macro trước. Chỉ tinh chỉnh micro Trade Ratio khi sản xuất đã sạch.",
  "academy.concepts.metrics.title": "Đọc báo cáo TZP.GG: 5 con số quyết định",
  "academy.concepts.map.mistake":
    "A-move xuống dốc hẹp vào vòng cung (concave) trên đồi cao - cửa hẹp xóa sổ đạo quân tụm cục trước khi hỏa lực kịp lên tiếng.",
  "academy.concepts.map.summary":
    "Xuất phát ở Main trên đồi cao, xuống Ramp hẹp (nơi Terran/Protoss xây Wall-off chặn Zergling), lấy Natural mỏ 2 ngay chân dốc, rồi mở Third/mỏ 4 ra ngoài. Quân dưới vách không nhìn thấy và không bắn lên High Ground được nếu không có tầm nhìn từ đơn vị bay hoặc quân đứng trên dốc - độ cao là phòng thủ miễn phí.",
  "academy.concepts.map.takeaway":
    "Đọc mọi giao tranh bằng địa hình trước: giữ đồi cao và cửa hẹp (choke), bạn đổi quân lời ngay cả khi hai bên ngang quân.",
  "academy.concepts.map.title": "Giải phẫu bản đồ 1v1: Main, Ramp, Natural, Third, High Ground",
  "academy.concepts.saturation.mistake":
    "Ngồi 1-2 mỏ với 30+ dân chen chúc khoáng trong khi tiền tồn phình to - bạn ra ít quân hơn mức kinh tế cho phép.",
  "academy.concepts.saturation.summary":
    "Mỗi căn cứ chuẩn có 8 cụm khoáng và 2 mỏ Gas. Hiệu suất tối đa là 16 dân đào khoáng (2 dân/cục) + 3 dân mỗi mỏ Gas (tổng 6) = 22 dân/mỏ. Dân thứ 17-24 ở cụm khoáng khai thác kém hiệu quả; quá 24 dân sẽ đứng nhìn nhau (hiện đỏ 28/16) mà không thêm thu nhập.",
  "academy.concepts.saturation.takeaway":
    "Hãy mở mỏ mới và dùng Maynard (chuyển dân) đưa dân dư sang mỏ mới thay vì chất đống hàng đỏ. Trận Macro khỏe hướng tới 66-80 dân ở 3-4 mỏ bão hòa.",
  "academy.concepts.saturation.title": "Bão hòa mỏ: 16 khoáng + 6 gas = 22 dân/mỏ",
  "academy.concepts.sq.mistake":
    "Tăng thu nhập mà mặc kệ khoáng tồn lăn dài - tiền trong kho không bắn được, và trận thua khi kho còn 1.000+ khoáng.",
  "academy.concepts.sq.summary":
    "SQ đo tốc độ tiêu tiền có theo kịp thu nhập không. Thu nhập cao mà tiền tồn thấp thì SQ cao; kho tiền phình mà nhà lính rảnh thì SQ thấp. Nó trả lời: tại sao tôi ít quân hơn số khoáng đã đào?",
  "academy.concepts.sq.takeaway":
    "Thang tham chiếu: dưới 55 là floating nặng (thêm nhà lính trước); 60-74 chuẩn Gold/Platinum; 75-85 chuẩn Diamond/Master; 90+ là hiệu suất Grandmaster.",
  "academy.concepts.sq.title": "Spending Quotient (SQ)",
  "academy.concepts.supply.mistake":
    "Đợi báo đỏ 'Additional Supply Required' sẽ chắc chắn bị đứng sản xuất 18–21 giây.",
  "academy.concepts.supply.summary":
    "Khi Supply chạm trần, mọi nhà sản xuất đóng băng cho đến khi Depot, Overlord hoặc Pylon mới xong.",
  "academy.concepts.supply.takeaway":
    "Từ hai mỏ trở lên, hãy xây nhà Supply tiếp theo khi còn trống 6–8 Supply.",
  "academy.concepts.supply.title": "Xây Supply trước (Kỷ luật không nghẽn quân)",

  // ── Day-0 client settings ───────────────────────────────────────────────
  "academy.day0.buildGrid":
    "Bật lưới xây dựng để đặt nhà và chặn cửa chính xác từng ô.",
  "academy.day0.simpleCommandCard":
    "Tắt để mọi lệnh luôn hiện; bảng lệnh đơn giản giấu nửa số kỹ năng của lính.",

  // ── Glossary ────────────────────────────────────────────────────────────
  "academy.glossary.allIn.example": "Kéo toàn bộ SCV tấn công ở phút 4 là all-in.",
  "academy.glossary.allIn.short":
    "Đợt tấn công dồn hết, hy sinh kinh tế dài hạn để thắng sớm.",
  "academy.glossary.cheese.example": "Proxy Barracks ở mỏ tự nhiên đối thủ là cheese.",
  "academy.glossary.cheese.short":
    "Chiêu trò sớm rủi ro cao, thắng ngay nếu đối thủ không scout.",
  "academy.glossary.concave.example": "Marine dàn cung thắng Marine dồn cục cùng số lượng.",
  "academy.glossary.concave.short":
    "Dàn quân thành hình cung để mọi lính đều bắn được cùng lúc.",
  "academy.glossary.macro.example": "Đạt 60 dân và ba mỏ ở phút 8 là macro tốt.",
  "academy.glossary.macro.short":
    "Quản lý kinh tế, sản xuất và mở mỏ để sản xuất nhiều hơn đối thủ.",
  "academy.glossary.saturation.example":
    "16 dân khoáng và 6 dân khí là bão hòa hoàn toàn.",
  "academy.glossary.saturation.short": "Lấp đầy mỏ với số dân tối ưu.",
  "academy.glossary.spendingQuotient.example":
    "SQ gần 100 nghĩa là gần như không có tài nguyên tồn.",
  "academy.glossary.spendingQuotient.short":
    "Tỷ lệ thu nhập bạn thực sự tiêu thay vì để tồn.",
  "academy.glossary.supplyBlock.example":
    "Xếp hai Stalker ở 46/46 Supply làm mất 20 giây.",
  "academy.glossary.supplyBlock.short":
    "Không thể sản xuất vì đã chạm trần Supply.",
  "academy.glossary.timingAttack.example":
    "Đẩy Bio stim phút 5 trước khi có Colossus là timing attack.",
  "academy.glossary.timingAttack.short":
    "Đợt tấn công canh đúng lúc trước khi tech hoặc kinh tế đối thủ phát huy.",
  "academy.glossary.wallOff.example":
    "Supply Depot và Barracks chặn cửa bảo vệ mỏ tự nhiên của Terran.",
  "academy.glossary.wallOff.short": "Chặn dốc hoặc cửa hẹp bằng nhà và lính.",

  // ── Matchups ────────────────────────────────────────────────────────────
  "academy.matchups.pvp.planA":
    "Mở Stalker-Sentry với mỏ nhanh, giữ dốc bằng Force Field.",
  "academy.matchups.pvp.planB":
    "Nếu đối thủ lên Robo, thêm Immortal và dùng Stalker focus Colossus.",
  "academy.matchups.pvp.scout.0.observation":
    "Stargate sớm và Oracle ở đường khoáng.",
  "academy.matchups.pvp.scout.0.reaction":
    "Thêm Photon Cannon mỗi đường khoáng và giữ Stalker gần dân.",
  "academy.matchups.pvp.scout.1.observation":
    "Robo Bay và Colossus quanh phút 6.",
  "academy.matchups.pvp.scout.1.reaction":
    "Thêm Immortal và Stalker, focus Colossus trước.",
  "academy.matchups.pvp.tempo":
    "PvP quyết định bởi lựa chọn tech: Stalker-Sentry kiểm soát so với Robo hoặc Stargate nhanh.",
  "academy.matchups.pvz.planA":
    "Mở Gateway rồi mở mỏ, chuyển Immortal-Sentry và lên mỏ ba nhanh.",
  "academy.matchups.pvz.planB":
    "Nếu Zerg tràn Zergling, chặn bằng Force Field và thêm Colossus sau tường.",
  "academy.matchups.pvz.scout.0.observation":
    "Spawning Pool sớm và chưa có mỏ ba ở phút 4.",
  "academy.matchups.pvz.scout.0.reaction":
    "Giữ tường, để Zealot ở dốc và xếp Sentry sẵn Force Field.",
  "academy.matchups.pvz.scout.1.observation":
    "Hydralisk Den hoặc tech Lurker quanh phút 6.",
  "academy.matchups.pvz.scout.1.reaction":
    "Thêm Colossus và Observer, giữ quân ở vùng đất trống.",
  "academy.matchups.pvz.tempo":
    "Zerg muốn đẻ dân; Protoss muốn phá creep và ép đánh trước Hydra-Lurker.",
  "academy.matchups.tvp.planA":
    "Mở 1-1-1 và gây áp lực bằng Medivac trong khi mở mỏ phía sau.",
  "academy.matchups.tvp.planB":
    "Gặp đối thủ mở mỏ ba nhanh, hạ số Colossus bằng Viking và bắt Observer.",
  "academy.matchups.tvp.scout.0.observation":
    "Cybernetics Core mà chưa mở mỏ ở phút 3.",
  "academy.matchups.tvp.scout.0.reaction":
    "Chuẩn bị chống gateway pressure hoặc Oracle: thêm Bunker, Turret và giữ Marine ở main.",
  "academy.matchups.tvp.scout.1.observation":
    "Robotics Facility và tech Colossus quanh phút 6.",
  "academy.matchups.tvp.scout.1.reaction":
    "Bắt đầu Viking ngay và tản quân trước sát thương lan.",
  "academy.matchups.tvp.tempo":
    "Protoss mạnh dần theo tech và sát thương lan; Terran phải đánh trước khi Colossus và Storm đủ số.",
  "academy.matchups.tvt.planA":
    "Mở Reaper rồi chuyển Siege Tank-Viking với Turret ở mỏ tự nhiên.",
  "academy.matchups.tvt.planB":
    "Nếu đối thủ cố thủ, lên mỏ ba trước và phá mỏ ba của họ bằng drop.",
  "academy.matchups.tvt.scout.0.observation":
    "Factory sớm và chưa mở mỏ ở phút 4.",
  "academy.matchups.tvt.scout.0.reaction":
    "Dự đoán Hellion runby hoặc tank push: chặn dốc và thêm Missile Turret.",
  "academy.matchups.tvt.scout.1.observation":
    "Starport với Viking quanh phút 6.",
  "academy.matchups.tvt.scout.1.reaction":
    "Thêm Viking của bạn và giữ Tank sau tường.",
  "academy.matchups.tvt.tempo":
    "TvT là cuộc chiến công thành: tầm nhìn, vị trí Tank và kiểm soát trên không quyết định.",
  "academy.matchups.tvz.planA":
    "Mở mỏ nhanh rồi gây áp lực mỏ ba bằng Bio và Medivac.",
  "academy.matchups.tvz.planB":
    "Nếu Zerg dồn Baneling, thêm Siege Tank và tản Marine trước mọi trận.",
  "academy.matchups.tvz.scout.0.observation":
    "Không thấy mỏ tự nhiên ở phút 4.",
  "academy.matchups.tvz.scout.0.reaction":
    "Dự đoán pool sớm hoặc all-in: chặn mỏ tự nhiên, xây Bunker và giữ Marine ở nhà.",
  "academy.matchups.tvz.scout.1.observation":
    "Spire nhanh và Mutalisk quanh phút 6.",
  "academy.matchups.tvz.scout.1.reaction":
    "Thêm Turret mỗi mỏ và giữ một nhóm Thor hoặc Marine phòng thủ.",
  "academy.matchups.tvz.tempo":
    "Zerg muốn đẻ dân tự do và phản ứng; Terran muốn ép đổi quân trước khi creep và tech theo kịp.",
  "academy.matchups.zvz.planA":
    "Mở 13-12 Ling-Bane, chặn đợt đầu rồi lên mỏ ba nhanh khi an toàn.",
  "academy.matchups.zvz.planB":
    "Gặp Roach, thêm Roach-Ravager và chỉ đánh sau cửa hẹp hoặc khi bao vây được.",
  "academy.matchups.zvz.scout.0.observation":
    "Baneling Nest sớm và Zergling áp sát mỏ tự nhiên.",
  "academy.matchups.zvz.scout.0.reaction":
    "Xây Spine Crawler, tản Zergling và giữ Queen ở dốc.",
  "academy.matchups.zvz.scout.1.observation": "Mỏ ba nhanh trước phút 5.",
  "academy.matchups.zvz.scout.1.reaction":
    "Trừng phạt bằng Ling-Bane runby và phá mỏ ba bằng một nhóm Roach nhỏ.",
  "academy.matchups.zvz.tempo":
    "ZvZ là cận chiến: ai đẻ dân quá tay trước sẽ thường chết trước.",

  // ── Races ───────────────────────────────────────────────────────────────
  "academy.races.protoss.fit":
    "Bạn thích chọn tech chính xác, Force Field và đội hình late-game mạnh.",
  "academy.races.protoss.identity":
    "Protoss thắng bằng cách bảo vệ lính đắt tiền bằng khiên, vị trí và thời điểm tech.",
  "academy.races.protoss.macroLoop":
    "Chrono Nexus và tech, giữ Warp Gate quay vòng và dùng Sentry phòng thủ.",
  "academy.races.protoss.strengths":
    "Phòng thủ mạnh (Shield Battery, Force Field), warp-in tiếp viện và deathball late-game.",
  "academy.races.protoss.structures.cyberneticsCore":
    "Mở Adept, nghiên cứu Warp Gate và nâng cấp trên không.",
  "academy.races.protoss.structures.gateway":
    "Đẻ lính Gateway và biến thành Warp Gate.",
  "academy.races.protoss.structures.nexus":
    "Đẻ Probe và cho Chrono Boost; mỗi mỏ một Nexus.",
  "academy.races.protoss.tagline":
    "Phe cổ đại: lính đắt nhưng mạnh, sản xuất từ một cây tech tập trung.",
  "academy.races.protoss.watchOuts":
    "Mất lính đắt là thảm họa; phải scout để chọn đúng tech.",
  "academy.races.terran.fit":
    "Bạn thích chu kỳ sản xuất rõ ràng và kiểm soát bản đồ bằng Tank cùng drop.",
  "academy.races.terran.identity":
    "Terran đổi quân hiệu quả với Bio và thắng trận dài bằng Mech và Battlecruiser.",
  "academy.races.terran.macroLoop":
    "Giữ sản xuất trên add-on, thả MULE, đẻ SCV liên tục và dùng scan của Orbital Command.",
  "academy.races.terran.strengths":
    "Công cụ quấy rối tốt nhất (drop, Banshee, mine), phòng thủ tĩnh mạnh và sửa chữa.",
  "academy.races.terran.structures.barracks":
    "Đẻ lính Bio; add-on mở nâng cấp và thêm sản xuất.",
  "academy.races.terran.structures.commandCenter":
    "Đẻ SCV và nâng cấp thành Orbital Command hoặc Planetary Fortress.",
  "academy.races.terran.structures.factory":
    "Đẻ lính mech và mở Hellion, Tank, Widow Mine.",
  "academy.races.terran.tagline":
    "Phe người: nhà bay được, sản xuất bằng add-on và hàng Tank công thành mạnh nhất.",
  "academy.races.terran.watchOuts":
    "Kẹt Supply và mất Medivac thua ngay; Tank cần tầm nhìn và đội hình che chắn.",
  "academy.races.zerg.fit":
    "Bạn thích phản ứng, bao vây và biến kinh tế thành quân đột ngột.",
  "academy.races.zerg.identity":
    "Zerg đẻ dân tham lam, trải creep và biến Larva thành đội hình khắc chế hoàn hảo.",
  "academy.races.zerg.macroLoop":
    "Inject Larva mỗi chu kỳ, trải creep, xây Overlord trước khi kẹt Supply và thủ bằng Queen.",
  "academy.races.zerg.strengths":
    "Kinh tế tăng nhanh nhất, scout tốt và khả năng remax mạnh.",
  "academy.races.zerg.structures.hatchery":
    "Đẻ Larva và Queen; có thể nâng thành Lair hoặc Hive.",
  "academy.races.zerg.structures.lair":
    "Mở tech Lair gồm Hydralisk, Mutalisk và Overseer.",
  "academy.races.zerg.structures.spawningPool":
    "Mở Zergling và Queen, là nền tảng cho hầu hết tech.",
  "academy.races.zerg.tagline":
    "Phe bầy đàn: một Hatchery đẻ mọi lính bằng Larva và có thể tràn quân theo đợt.",
  "academy.races.zerg.watchOuts":
    "Đẻ dân quá tay sẽ chết trước áp lực; bỏ inject và kẹt Supply làm sụp cả bầy.",

  // ── Roadmap ─────────────────────────────────────────────────────────────
  "academy.roadmap.bronze_gold.focus.0":
    "Đẻ dân không ngắt quãng tới 66+ (16 khoáng + 6 gas mỗi mỏ).",
  "academy.roadmap.bronze_gold.focus.1":
    "Xây trước nhà Supply, giữ kẹt Supply dưới 25 giây trước 06:00.",
  "academy.roadmap.bronze_gold.focus.2": "Tiêu sạch tiền tồn bằng cách thêm nhà lính rồi A-move khi đông quân hơn.",
  "academy.roadmap.bronze_gold.ignore.0":
    "Bỏ qua drop đa hướng, pre-split phức tạp và spellcaster khó (Ghost, Viper, High Templar).",
  "academy.roadmap.bronze_gold.ignore.1":
    "Bỏ qua đọc scout hoàn hảo - ưu tiên vòng lặp dân/Supply/tiêu tiền.",
  "academy.roadmap.bronze_gold.title": "Bậc 1 - Bronze đến Gold (Macro Engine)",
  "academy.roadmap.bronze_gold.videoNote":
    "ViBElol giải thích lộ trình Bronze đến GM bằng quy tắc đơn giản, lặp lại được.",
  "academy.roadmap.day1.focus.0":
    "Hoàn tất checklist Ngày 0 (tắt Simple Command Card; bật Game Timer, Build Grid, Life Bars Always, Enemy Selection, Flyer Helper Always).",
  "academy.roadmap.day1.focus.1":
    "Gán nhà chính vào 4/5, nhà lính vào 3, quân vào 1/2; tập đẻ dân liên tục + xây Supply trước.",
  "academy.roadmap.day1.focus.2":
    "Đánh 2 trận vs A.I. chỉ dùng Attack-Move (A + click). Mở /demo hoặc upload 1 replay để xem biểu đồ dân & Supply.",
  "academy.roadmap.day1.ignore.0":
    "Bỏ qua build order chuẩn từng giây, đọc bài scout và điều khiển spellcaster.",
  "academy.roadmap.day1.ignore.1": "Bỏ qua chia nhiều đạo quân và drop đa hướng - một đạo quân, một nhiệm vụ.",
  "academy.roadmap.day1.title": "Bậc 0 - First Boot (Ngày 1)",
  "academy.roadmap.master_plus.focus.0":
    "Giữ hiệu suất cơ chế tộc (Inject / MULE / Chrono) trên 85% kể cả đang đánh nhau.",
  "academy.roadmap.master_plus.focus.1":
    "Tấn công/quấy rối đa hướng (multi-prong/runby) ép nhịp mà không trễ Macro ở nhà.",
  "academy.roadmap.master_plus.focus.2":
    "Bảo toàn đơn vị chủ lực/spellcaster và bọc sườn nhiều góc; hướng tới Trade Ratio 1.4x+.",
  "academy.roadmap.master_plus.ignore.0":
    "Không bỏ qua gì: ở Master+ mọi chi tiết nhỏ đều tranh chấp - tinh chỉnh theo từng kèo.",
  "academy.roadmap.master_plus.ignore.1":
    "Bỏ qua ức chế vì một trận cheese lẻ - sửa mẫu lỗi lặp lại, review theo block 10 trận.",
  "academy.roadmap.master_plus.title":
    "Bậc 3 - Master+ (Tempo, Cơ học & Đa nhiệm)",
  "academy.roadmap.plat_diamond.focus.0":
    "Cử dân/Overlord/Reaper kiểm tra Natural của địch lúc 02:00.",
  "academy.roadmap.plat_diamond.focus.1":
    "Chạy nâng cấp +1/+1 nối liền sang +2/+2 và mở mỏ 3 đúng nhịp.",
  "academy.roadmap.plat_diamond.focus.2":
    "Dàn rộng vòng cung (concave) trước giao tranh và mang Detector chống tàng hình.",
  "academy.roadmap.plat_diamond.ignore.0":
    "Bỏ qua micro 3 mặt trận cùng lúc - một giao tranh sạch cộng macro ở nhà là đủ.",
  "academy.roadmap.plat_diamond.ignore.1":
    "Bỏ qua tối ưu từng phần trăm năng lượng cuối trận.",
  "academy.roadmap.plat_diamond.title":
    "Bậc 2 - Platinum đến Diamond (Scout, Nâng cấp & Concave)",
  "academy.roadmap.plat_diamond.videoNote":
    "Các buổi coaching của PiG tập trung vào ra quyết định, scout và macro sạch.",

  // ── Simplified tech trees ───────────────────────────────────────────────
  "academy.tech.protoss.gateway": "Gateway: Gateway → Cybernetics Core",
  "academy.tech.protoss.gatewayNote":
    "Cybernetics Core mở nghiên cứu Warp Gate và Adept.",
  "academy.tech.protoss.robotics": "Robotics: Robo Facility → Robo Bay",
  "academy.tech.protoss.roboticsNote":
    "Robo Bay mở Colossus và Disruptor; Observer đến từ Facility.",
  "academy.tech.protoss.stargate": "Stargate: Stargate → Fleet Beacon",
  "academy.tech.protoss.stargateNote":
    "Fleet Beacon mở Carrier và Tempest; Phoenix kiểm soát không chiến sớm.",
  "academy.tech.terran.air": "Air: Starport → Fusion Core",
  "academy.tech.terran.airNote":
    "Fusion Core mở Battlecruiser; giữ Viking để có tầm nhìn.",
  "academy.tech.terran.bio": "Bio: Barracks → Factory → Starport",
  "academy.tech.terran.bioNote":
    "Mở Medivac và Viking trước khi theo đuổi Bio dài.",
  "academy.tech.terran.mech": "Mech: Factory → Armory",
  "academy.tech.terran.mechNote":
    "Armory mở nâng cấp và Thor; thêm Tank trước khi lên không.",
  "academy.tech.zerg.air": "Không chiến: Spire → Greater Spire",
  "academy.tech.zerg.airNote":
    "Greater Spire mở Brood Lord; Corruptor bảo vệ chúng.",
  "academy.tech.zerg.swarm": "Bầy: Pool → Roach Warren → Hydralisk Den",
  "academy.tech.zerg.swarmNote":
    "Lurker cần Hydralisk Den và Hive; thêm Overseer để có tầm nhìn.",
  "academy.tech.zerg.tech": "Tech: Evolution Chamber → Infestation Pit",
  "academy.tech.zerg.techNote":
    "Evolution Chamber vừa nâng cấp vừa phòng thủ; Infestation Pit mở Infestor.",

  // ── Unit roles ──────────────────────────────────────────────────────────
  "academy.units.protoss-colossus.positioning":
    "Đứng sau quân và focus đám đông; giữ phòng không bên cạnh.",
  "academy.units.protoss-colossus.role":
    "Lính sát thương lan tầm xa, thiêu rụi quân mặt đất Light.",
  "academy.units.protoss-immortal.positioning":
    "Focus lính Armored từ sau tuyến đầu; tránh đám lính Light.",
  "academy.units.protoss-immortal.role":
    "Chuyên gia mặt đất giáp dày, xé nát Tank và lính nặng.",
  "academy.units.protoss-observer.positioning":
    "Đặt Observer trên watch tower và đường quân, không đặt trên phòng không địch.",
  "academy.units.protoss-observer.role":
    "Detector tàng hình, mở tầm nhìn bản đồ và tech địch.",
  "academy.units.protoss-stalker.positioning":
    "Dùng Blink để poke rồi rút; đứng sau Zealot theo hình cung.",
  "academy.units.protoss-stalker.role":
    "Lính bắn xa cơ động với Blink để kiting và thoát thân.",
  "academy.units.protoss-zealot.positioning":
    "Charge trước nhưng đừng vào sát thương lan; giữ Zealot giữa địch và Stalker.",
  "academy.units.protoss-zealot.role":
    "Lính cận chiến bền bỉ làm tuyến đầu hứng đòn cho lính tầm xa.",
  "academy.units.terran-marine.positioning":
    "Tản Marine thành hình cung rộng sau Marauder; không dồn cục trước sát thương lan.",
  "academy.units.terran-marine.role":
    "Lính bắn xa giá rẻ, xương sống của Bio và là đáp án tốt nhất trước không quân.",
  "academy.units.terran-medivac.positioning":
    "Giữ Medivac sau quân và nhấc lính lên trước khi chết.",
  "academy.units.terran-medivac.role":
    "Hồi máu Bio và drop quân khắp bản đồ; cốt lõi độ cơ động của Terran.",
  "academy.units.terran-raven.positioning":
    "Giữ Raven sau quân và bật Detection trước khi đánh lính tàng hình.",
  "academy.units.terran-raven.role":
    "Detector và pháp sư với drone phòng thủ và interference matrix.",
  "academy.units.terran-siege-tank.positioning":
    "Siege sau tường hoặc trên cao có tầm nhìn; bỏ siege trước khi di chuyển.",
  "academy.units.terran-siege-tank.role":
    "Lính công thành tầm xa, kiểm soát cửa hẹp và xé nát quân mặt đất.",
  "academy.units.terran-viking.positioning":
    "Kiểm soát vùng trời trước trận và chỉ hạ cánh khi đã dọn phòng không.",
  "academy.units.terran-viking.role":
    "Chống không và hỗ trợ công thành tầm xa; hạ cánh để thêm sát thương mặt đất.",
  "academy.units.zerg-hydralisk.positioning":
    "Đứng sau Roach hoặc tường và tản ra trước sát thương lan.",
  "academy.units.zerg-hydralisk.role":
    "Lính bắn xa chống không chủ lực, mạnh dần theo nâng cấp và Lurker.",
  "academy.units.zerg-mutalisk.positioning":
    "Quấy đường khoáng từ hai hướng và gom quân trước khi phòng không tới.",
  "academy.units.zerg-mutalisk.role":
    "Lính bay quấy rối nhanh, đổi quân theo bầy và kiểm soát bản đồ.",
  "academy.units.zerg-overseer.positioning":
    "Giữ một Overseer theo mỗi nhóm quân và một con gần main.",
  "academy.units.zerg-overseer.role":
    "Detector bay kiêm scout, lộ lính tàng hình và rải creep.",
  "academy.units.zerg-roach.positioning":
    "Đánh sau cửa hẹp và burrow để hồi máu; tránh đất trống trước Immortal.",
  "academy.units.zerg-roach.role":
    "Lính bắn xa đầu trận bền bỉ, trụ cột quân mặt đất Zerg.",
  "academy.units.zerg-zergling.positioning":
    "Đánh từ hai hướng và bao vây; không ném Zergling lẻ vào tường.",
  "academy.units.zerg-zergling.role":
    "Lính cận chiến nhanh, rẻ để bao vây, runby và giữ hiện diện bản đồ.",
  "academy.bridge.defendHarassCta": "Học cách chống quấy rối →",
  "academy.bridge.defendHarassTip": "Đặt phòng thủ theo đồng hồ: battery, turret hoặc spine sẵn sàng trước khung 03:45-04:30.",
  "academy.bridge.earlyGasCta": "Sửa tồn gas sớm →",
  "academy.bridge.earlyGasTip": "Gas tồn trong khi khoáng nghẽn nghĩa là lấy geyser quá sớm - cắt dân gas và tiêu tiền.",
  "academy.bridge.f2RelianceCta": "Cai nút F2 →",
  "academy.bridge.f2RelianceTip": "Gán nhà chính vào 4/5 và quân vào 1/2; chỉ dùng Select All Army để vớt quân lạc.",
  "academy.bridge.fixLateExpansionCta": "Học nhịp mở mỏ →",
  "academy.bridge.fixLateExpansionTip": "Mở mỏ tiếp theo khi mỏ hiện tại bão hòa (16+6), không đợi tiền tồn nổ.",
  "academy.bridge.fixMacroMechanicCta": "Tự động hóa cơ chế tộc →",
  "academy.bridge.fixMacroMechanicTip": "Gán nhà chính vào một nhóm và chạy MULE, Inject hoặc Chrono theo nhịp đều.",
  "academy.bridge.fixResourceFloatCta": "Học cách xả tiền tồn →",
  "academy.bridge.fixResourceFloatTip": "Khoáng tồn lăn dài thì thêm nhà lính hoặc mở mỏ - tiền trong kho không bắn được.",
  "academy.bridge.fixSupplyBlockCta": "Học quy tắc 6-8 Supply →",
  "academy.bridge.fixSupplyBlockTip": "Liếc Supply góc phải trên ngay sau mỗi nhịp đẻ quân.",
  "academy.bridge.fixWorkerIdleCta": "Đừng để nhà chính nghỉ →",
  "academy.bridge.fixWorkerIdleTip": "Đẻ quân từ nhóm 4/5 mà không cần kéo camera về nhà.",
  "academy.bridge.matchupQuickTip": "Mở đúng thẻ kèo của trận này kèm các mốc scout.",
  "academy.bridge.upgradeContinuityCta": "Duy trì nâng cấp liền mạch →",
  "academy.bridge.upgradeContinuityTip": "Bấm bậc +1/+1 tiếp theo ngay khi bậc trước vừa xong.",
  "academy.bridge.viewGuideCta": "Mở bài học Academy →",
  "academy.bridge.viewGuideTip": "Đọc bài học rồi xem lại đúng pha đó trong replay.",
  "academy.bridge.viewMatchupCta": "Mở cẩm nang kèo đấu →",
  "academy.arcade.salt.purpose": "Map luyện build order (SALT / EMBOT): tập 5 phút đầu - đẻ dân, Supply, mở bài - với nút reset 1 giây.",
  "academy.arcade.salt.practice": "Chạy mở bài 10 lần trong SALT hoặc EMBOT đến khi dân và Supply không nghẽn. Tìm SALT trong Custom - Arcade.",
  "academy.arcade.starcraftMaster.purpose": "Starcraft Master chính chủ Blizzard: 30 màn giải đố micro ngắn luyện stutter-step, focus fire, high ground và pre-split không áp lực.",
  "academy.arcade.starcraftMaster.practice": "Vượt các màn theo thứ tự không áp lực ladder; chơi lại mỗi màn 3 lần liên tiếp trước khi qua màn mới.",
  "academy.arcade.darglein.purpose": "Darglein's Multitasking Trainer: đánh ở tiền tuyến mà không quên đẻ dân/inject ở nhà (kiểu Minute Micro).",
  "academy.arcade.darglein.practice": "Dành cho Platinum-Master: chơi một lượt, xem chỗ sản xuất nghẽn ở đâu rồi chơi lại ngay. Tìm đúng tên map trong Custom - Arcade.",
  "academy.concepts.combat.ruleWalkIn": "1) Bẫy Spellcaster Walk-in: High Templar, Viper, Infestor, Raven và Ghost tầm đánh ngắn hoặc không có đòn thường. Gom chung rồi A-move, chúng tự đi lên tuyến đầu chết trước. Gán caster vào nhóm 2 riêng hoặc cho Follow một đơn vị bắn xa đứng sau.",
  "academy.concepts.combat.ruleBreakpoints": "2) Bản chất nâng cấp +1/+1 (Breakpoints): +1 làm thay đổi số phát bắn/chém cần hạ địch ở lính bắn nhanh (Marine, Zergling, Zealot) và giảm trực tiếp sát thương mỗi viên đạn địch. Không lao vào giao tranh tổng khi thua từ 2 bậc nâng cấp; bấm bậc tiếp theo ngay khi bậc trước xong.",
  "academy.concepts.combat.ruleOverkill": "3) Lỗi Overkill và khi nào Focus Fire: Chuột phải dồn 20 Stalker hoặc 6 Siege Tank bắn một Zergling lãng phí 90% sát thương dư. Chỉ Focus Fire mục tiêu giá trị cao (Baneling, Medivac, Warp Prism, Colossus, Lurker, Siege Tank), còn lại để A-move tự dàn hỏa lực.",
  "academy.concepts.combat.ruleRally": "4) Rally Point và Defender Advantage: Quân phòng thủ xuất hiện ngay tại chiến trường nên tiếp viện nhanh hơn quân công. Tuyệt đối không đặt Rally Point thẳng vào nhà địch - quân mới trickle từng con đi hiến mạng. Gom quân ở điểm an toàn gần Natural rồi mới đi cả cụm.",
  "academy.day0.checklistTitle": "Checklist Ngày 0: 6 cài đặt trước trận đầu",
  "academy.day0.checklistIntro": "Mở Options ngay và áp dụng cả 6 mục. Hai phút ở đây ngăn 20 trận lệnh bị ẩn, tường mù và đồng hồ vô hình.",
  "academy.day0.gameTimer": "Hiện đồng hồ trận đấu góc trái trên để đối chiếu các mốc scout 02:00, mốc dân 05:00/07:00 và nhịp nâng cấp trên TZP.GG mà không đoán mò.",
  "academy.day0.lifeBars": "Đặt Always (Damaged là lựa chọn thứ hai) để thấy quân khỏe/yếu và năng lượng nhà chính thoáng qua (Orbital, hồi Inject của Queen, năng lượng Nexus).",
  "academy.day0.enemySelection": "Cho phép bấm vào quân và nhà địch để xem nâng cấp và tech - cách nhanh nhất xác nhận đã có +1/+1 chưa hay nhà tech bị giấu.",
  "academy.day0.flyerHelper": "Đặt Always: kẻ vạch thẳng đứng từ đơn vị bay xuống đất để drop, Warp-in và vị trí chống không trúng đúng ý đồ.",
  "academy.day0.gridTitle": "Bố cục phím tắt: Grid vs Standard (và Steal)",
  "academy.day0.gridBody": "Standard trải lệnh theo tộc. Grid gom 100% lệnh vào khối tay trái QWER / ASDF / ZXCV khớp ô trên màn hình - học một lần chơi cả 3 tộc. Người từ MOBA (LoL/Dota) thường hợp Grid nhất.",
  "academy.day0.gridMobaTip": "Mới chơi RTS? Layout nào cũng được miễn cam kết. Chọn Grid nếu bạn từ MOBA; chọn Standard nếu thích mặc định Blizzard. Đừng trộn layout giữa chừng.",
  "academy.day0.stealTitle": "Control Group Steal: tách quân không trùng lặp",
  "academy.day0.stealBody": "Gán Create Control Group and Take Away Units (Steal) để tách một đội (ví dụ đội chống drop) khỏi nhóm quân chính mà không để bóng ma ở cả hai nhóm. Dùng Steal để tách đội; Shift-add để bổ sung viện binh.",
  "academy.day0.f2Title": "Cai nút F2 (Select All Army): 3 tai họa, 3 bước cai",
  "academy.day0.f2Intro": "F2 tưởng an toàn nhưng âm thầm thua trận. Thay phản xạ đó bằng nhóm điều khiển đúng chuẩn.",
  "academy.day0.f2Disaster0": "Tai họa 1 - Sập cửa: F2 kéo Zealot/Adept đang giữ khe Wall-off ra ngoài. Zergling tràn vào xóa mỏ Natural.",
  "academy.day0.f2Disaster1": "Tai họa 2 - Mù bản đồ: F2 kéo Observer/Overseer đang soi nhà địch về nhà. Mất toàn bộ tầm nhìn đúng lúc cần nhất.",
  "academy.day0.f2Disaster2": "Tai họa 3 - Bỏ phòng thủ: F2 kéo đội canh drop ở mỏ 3 ra giữa bản đồ. Drop thả xuống không ai chống.",
  "academy.day0.f2Step0": "Bước 1 - Đổi nút Select All Army sang phím xa (ví dụ F9) hoặc bỏ gán trong 10 trận để F2 không còn là phản xạ một chạm.",
  "academy.day0.f2Step1": "Bước 2 - Tạo phản xạ Shift+1: ngay khoảnh khắc Warp-in xong hoặc quân ra Rally Point, kéo hộp và Shift+1 vào nhóm quân chính.",
  "academy.day0.f2Step2": "Bước 3 - Chỉ dùng nút gom quân trên UI cho đúng một việc: vớt một đơn vị lẻ kẹt ở góc bản đồ. Mọi di chuyển khác dùng control group.",
  "academy.day0.stateOff": "TẮT - bắt buộc",
  "academy.day0.stateOn": "BẬT - bắt buộc",
  "academy.day0.stateAlways": "ALWAYS - bắt buộc",
  "academy.glossary.proxy.short": "Nhà lính xây bên phần sân địch (Proxy Barracks/Gate) để đánh trước khi phòng thủ kịp dựng. Thuần cheese/all-in theo nhịp.",
  "academy.glossary.proxy.example": "Barracks giấu gần Natural nghĩa là Marine tới lúc 01:30 - scout vùng chết và kéo dân.",
  "academy.glossary.rush.short": "Ép nhịp sớm, dồn lực trước khi tech kinh tế kịp chạy. Thắng mở tham; thua khi bị scout và giữ được.",
  "academy.glossary.rush.example": "12-Pool speedling 01:45 là rush: wall, Queen và quân quan trọng hơn Drone đến khi giữ được.",
  "academy.glossary.techSwitch.short": "Bỏ một hướng tech để sang hướng khác (Bio sang Mech, Roach sang Lurker) nhằm đáp composition địch.",
  "academy.glossary.techSwitch.example": "Thấy Colossus mà toàn Marine thì Tech Switch sang Viking, không phải thêm Marine.",
  "academy.glossary.transition.short": "Chuyển từ quân đầu trận sang đội hình giữa/cuối mà không chết giữa đường (thủ sớm sang timing +1/+1).",
  "academy.glossary.transition.example": "Giữ được đợt đẩy đầu, Transition là bắt đầu +1/+1 và mỏ 3 trong cùng khung nhịp.",
  "academy.glossary.greed.short": "Mở mỏ/tech tham trước khi an toàn: kinh tế nhanh, phòng thủ mong manh. Bị timing và cheese trừng phạt.",
  "academy.glossary.greed.example": "Mỏ 3 trước speedling chống Protoss là tham - detector và Queen trước.",
  "academy.glossary.tempo.short": "Ai quyết định thời điểm giao tranh. Có tempo là ép địch phản ứng; mất tempo là đuổi theo.",
  "academy.glossary.tempo.example": "Drop mỗi phút đánh cắp tempo: bên thủ phải phản ứng trong khi bên công đặt đồng hồ.",
  "academy.glossary.amove.short": "Attack-Move (A + chuột trái): quân tiến lên và tự bắn kẻ địch gần nhất. Lệnh giao tranh mặc định.",
  "academy.glossary.amove.example": "A-move ra giữa bản đồ, đừng chuột phải: chuột phải đi xuyên qua địch và chết không bắn.",
  "academy.glossary.moveCommand.short": "Move Command (chuột phải xuống đất): chỉ di chuyển, không giao tranh. Bấm nhầm vào giao tranh là tử.",
  "academy.glossary.moveCommand.example": "Chuột phải qua Siege Tank là Move Command lỗi - quân đi vào và không nổ phát súng nào.",
  "academy.glossary.stutterStep.short": "Stutter-step / Kiting: chu kỳ di chuyển-bắn-di chuyển giữ khoảng cách tối đa (mạnh nhất vs cận chiến chậm).",
  "academy.glossary.stutterStep.example": "Marine stutter-step lùi bắn thắng đàn Zergling đuổi theo không chạm được.",
  "academy.glossary.preSplit.short": "Pre-split: tản quân thành vòng cung rộng trước khi chạm địch để splash và vây bắt đánh trúng ít quân nhất.",
  "academy.glossary.preSplit.example": "Tản Marine thành cung trước Baneling; Marine tụm cục chết chỉ vì 3 Baneling.",
  "academy.glossary.chokePoint.short": "Choke Point: địa hình hẹp (dốc, khe) nơi quân số không áp đảo cùng lúc - bên thủ đổi quân lời.",
  "academy.glossary.chokePoint.example": "Giữ choke dốc Natural bằng 3 lính chặn cửa thắng 10 lính đánh ngoài trống.",
  "academy.glossary.focusFire.short": "Focus Fire / Target Fire: chuột phải dồn tất cả vào một mục tiêu giá trị cao. Hiếm khi đúng với lính rẻ.",
  "academy.glossary.focusFire.example": "Focus Fire Warp Prism chứ không phải Zealot - giết Prism là cắt warp-in, Zealot chỉ tank.",
  "academy.glossary.flanking.short": "Flanking: đánh từ hai hướng để địch không dàn concave sạch cũng không rút gọn gàng.",
  "academy.glossary.flanking.example": "Ling trước sau kèm Roach ghim phía trước là flank - vây kín trở nên khả thi.",
  "academy.glossary.runby.short": "Runby: lách qua tuyến đầu thẳng vào dân/kinh tế thay vì đánh với quân địch.",
  "academy.glossary.runby.example": "6 Zergling runby vào khoáng ép kéo dân trong khi giao tranh chính diễn ra nơi khác.",
  "academy.glossary.drop.short": "Drop / Multi-prong: dùng Medivac, Warp Prism, Overlord chở quân đánh xa quân chính.",
  "academy.glossary.drop.example": "Drop Medivac ở Main và Third cùng lúc là multi-prong: một đạo quân không ở hai nơi.",
  "academy.glossary.baseTrade.short": "Base Trade: hai bên phá nhà đồng thời; kẻ thắng là người giữ quân/sản xuất sống.",
  "academy.glossary.baseTrade.example": "Base trade thì giết nhà sản xuất địch và giữ nhà mình bay được (lift CC) - chỉ nhìn giá trị quân sẽ thua.",
  "academy.glossary.zoneControl.short": "Zone Control / Siege: khóa địa hình bằng hỏa lực bền (Tank, Lurker, battery) địch không bước vào được.",
  "academy.glossary.zoneControl.example": "Tank cắm nòng trên choke đồi cao tạo zone control: bước vào là tan trong vòng cung.",
  "academy.glossary.mainNaturalThird.short": "Các mỏ theo thứ tự: Main (khởi đầu đồi cao), Natural (mỏ 2 chân dốc), Third (mỏ 3 ra ngoài). Gọi đúng tên để chỉ huy phòng thủ.",
  "academy.glossary.mainNaturalThird.example": "Câu lệnh luyện tập: thủ Natural, mở Third - ba từ mọi HLV đều dùng.",
  "academy.glossary.holdPosition.short": "Hold Position (H): lính đứng yên chặn/bắn mà không đuổi theo. Đơn vị giữ cửa bịt khe Wall-off.",
  "academy.glossary.holdPosition.example": "Một Zealot Hold Position bịt khe tường Natural; lấy nó đi (F2) là ling tràn vào.",
  "academy.glossary.simCity.short": "SimCity: xếp nhà sát nhau để khe hở tự bịt, sản xuất gom cụm, giảm thiểu splash bị ăn.",
  "academy.glossary.simCity.example": "SimCity sát dốc chỉ chừa một khe cho lính giữ cửa thay vì năm lỗ hổng.",
  "academy.glossary.maynard.short": "Maynard (Worker Transfer): chuyển dân dư từ mỏ bão hòa sang mỏ mới mà không để idle.",
  "academy.glossary.maynard.example": "Main bão hòa đỏ 28/16 - Maynard 6 dân sang Natural mới ngay khi nó hạ cánh.",
  "academy.glossary.floating.short": "Floating (Unspent): khoáng/gas nằm trong kho thay vì thành quân, mỏ hay nâng cấp.",
  "academy.glossary.floating.example": "Floating 1.200 khoáng ở phút 6 nghĩa là bạn bỏ qua sản xuất - tiền kho không bắn được.",
  "academy.glossary.highGround.short": "High Ground Advantage: quân trên đồi thấy/bắn xuống; quân dưới dốc không thấy/bắn lên nếu thiếu tầm nhìn.",
  "academy.glossary.highGround.example": "Stalker trên đồi cao bắn Marine dưới dốc miễn phí; Marine dưới dốc không trả được nếu không leo lên.",
  "academy.glossary.creep.short": "Creep: mạng nền đất của Zerg từ Hatchery/Tumor. Tăng tốc Zerg, hồi máu, mở hành lang tầm nhìn.",
  "academy.glossary.creep.example": "Creep vươn ra giữa bản đồ giúp Queen và ling chặn drop sớm - không creep là không cảnh báo.",
  "academy.glossary.detection.short": "Detection: lộ đơn vị Cloaked/Burrowed (Raven/Scan, Overseer/Spore, Observer/Cannon/Revelation).",
  "academy.glossary.detection.example": "Không detector chống Dark Templar là Probe chết miễn phí - luôn có Observer theo quân và ở mỗi mỏ.",
  "academy.glossary.raceMechanic.short": "Chu kỳ nhà chính theo tộc: Terran MULE/Scan, Zerg Larva Inject, Protoss Chrono Boost. Sản lượng miễn phí theo đồng hồ.",
  "academy.glossary.raceMechanic.example": "Thói quen Master: inject, MULE hoặc Chrono mỗi 25-30 giây kể cả đang đánh nhau - gán nhà chính vào 4/5.",
  "academy.glossary.instantRemax.short": "Instant Remax: điền gần max supply trong một đợt bùng nổ (sóng Larva của Zerg sau đổi quân).",
  "academy.glossary.instantRemax.example": "Sau giao tranh thắng, Instant Remax tiêu 12 Larva một lúc - đạo quân tiếp theo có trước khi địch hồi.",
  "academy.metrics.sq.label": "Spending Quotient (SQ)",
  "academy.metrics.sq.desc": "Hiệu suất tiêu tiền theo thu nhập: càng hấp thụ thu nhập bằng sản xuất thay vì tồn kho thì điểm càng cao.",
  "academy.metrics.sq.target": "Mục tiêu: 75-85 (Diamond/Master). Dưới 55: thêm nhà sản xuất trước khi tăng thu nhập.",
  "academy.metrics.supplyBlock.label": "Supply Block (giây & %)",
  "academy.metrics.supplyBlock.desc": "Số giây kim Supply chạm trần dưới 200/200, đóng băng toàn bộ sản xuất. TZP.GG tập trung kỷ luật đầu trận để không phạt oan quân max.",
  "academy.metrics.supplyBlock.target": "Mục tiêu: dưới 15 giây trước 06:00; 0 giây kẹt sớm đạt kỷ luật Clean Supply.",
  "academy.metrics.unspent.label": "Khoáng tồn sớm (Early Unspent)",
  "academy.metrics.unspent.desc": "Trung bình khoáng chưa tiêu trong 7 phút đầu. Cứ 400 khoáng nằm im là mất tương đương một căn cứ hoặc 8 Marine trên bản đồ.",
  "academy.metrics.unspent.target": "Mục tiêu: giữ trung bình sớm thấp và lăn đều; đỉnh vọt nghĩa là số nhà lính tụt sau số mỏ.",
  "academy.metrics.tradeRatio.label": "Trade Ratio ở E1/E2",
  "academy.metrics.tradeRatio.desc": "Giá trị quân địch bị diệt chia giá trị mình mất ở các pha giao tranh lớn trên đồ thị. Trên 1.2x là lời; dưới 0.8x là lỗ (lên dốc hẹp, splash, thiếu nâng cấp/Detector).",
  "academy.metrics.tradeRatio.target": "Mục tiêu: trên 1.2x ổn định; 1.5x+ đạt độ hoàn thiện Trade Master ở rank cao (xem 4 Quy luật giao tranh).",
  "academy.metrics.overall.label": "Overall = Avg(Macro, Micro) + Drill 3 trận",
  "academy.metrics.overall.desc": "Macro Rank và Micro Rank chấm độc lập; Overall lấy trung bình hai số. Active Drill khóa một chỉ số trong 3 trận liên tiếp để tiến bộ đo được.",
  "academy.metrics.overall.target": "Mục tiêu: qua drill khóa trong 3 trận rồi mới đổi. Điểm AI bị khóa trong ±5 so với Overall xác định theo thiết kế.",
  "academy.page.badge": "HỌC VIỆN NHẬP MÔN STARCRAFT II & THƯ VIỆN B2GM",
  "academy.page.title": "Nền tảng chuẩn chỉnh cho người mới & Lộ trình Bronze to GM",
  "academy.page.subtitle": "Làm chủ vòng lặp cốt lõi 1v1, cơ chế Macro của 3 tộc và đồng hồ Faster 22.4 loop/giây - kết hợp drill 3 trận của TZP.GG để mỗi báo cáo đều chỉ ra một lỗi sửa được.",
  "academy.page.demoCta": "Xem thử báo cáo trận mẫu",
  "academy.page.tabBasics": "1. Nền tảng cốt lõi & Thao tác Ngày 1",
  "academy.page.tabBasicsSub": "Cài đặt Ngày 0 · Macro vs Micro · Bão hòa 16+6",
  "academy.page.tabRaces": "2. Ba chủng tộc, Tag & Cây công nghệ",
  "academy.page.tabRacesSub": "Mô hình sản xuất Terran · Zerg · Protoss",
  "academy.page.tabMatchups": "3. Nguyên lý 6 kèo đấu",
  "academy.page.tabMatchupsSub": "Ai ép nhịp, ai mở mỏ, dấu hiệu scout",
  "academy.page.tabGlossary": "4. Từ điển thuật ngữ EN–VI",
  "academy.page.tabGlossarySub": "36 thuật ngữ cốt lõi · có tìm kiếm",
  "academy.page.tabRoadmap": "5. Lộ trình Zero-to-Hero & Arcade",
  "academy.page.tabRoadmapSub": "4 bậc · được phép bỏ qua · tâm lý ladder",
  "academy.page.loading": "Đang tải Học viện…",
  "academy.page.focusHint": "Bài học được highlight từ báo cáo trận của bạn.",
  "academy.glossaryUi.title": "Từ điển thuật ngữ song ngữ EN–VI có tìm kiếm",
  "academy.glossaryUi.subtitle": "36 thuật ngữ cốt lõi chia 3 nhóm. Tên tiếng Anh chuẩn giữ nguyên để khớp ngay với từ vựng AI Coach.",
  "academy.glossaryUi.searchPlaceholder": "Tìm Concave, kẹt supply, bão hòa…",
  "academy.glossaryUi.searchHint": "Tìm theo tên tiếng Anh, alias và nghĩa tiếng Việt. Thử: inject, wall, chuyển dân.",
  "academy.glossaryUi.filterAll": "Tất cả các nhóm",
  "academy.glossaryUi.filterStrategy": "Chiến thuật & Nhịp trận",
  "academy.glossaryUi.filterCombat": "Giao tranh & Micro",
  "academy.glossaryUi.filterEconomy": "Kinh tế, Bản đồ & Phòng thủ",
  "academy.glossaryUi.empty": "Không khớp thuật ngữ nào. Xóa tìm kiếm hoặc chọn nhóm khác.",
  "academy.glossaryUi.exampleLabel": "Ví dụ trong game:",
  "academy.roadmapUi.stagePickerTitle": "Bạn đang ở giai đoạn nào?",
  "academy.roadmapUi.stagePickerHint": "Chọn bậc của bạn. Mỗi bậc chỉ có đúng 3 nhiệm vụ - cộng hộp được phép bỏ qua mọi thứ còn lại.",
  "academy.roadmapUi.focusTitle": "3 nhiệm vụ duy nhất ở bậc này",
  "academy.roadmapUi.ignoreTitle": "Được phép BỎ QUA ở bậc này",
  "academy.roadmapUi.drillsTitle": "Bài tập TZP.GG cho bậc này",
  "academy.roadmapUi.anxietyTitle": "Vượt qua Ladder Anxiety",
  "academy.roadmapUi.anxietyBody": "Ghép trận MMR kéo mọi người (kể cả Grandmaster) về quanh mốc ~50% thắng. Thua trận không phải thất bại mà là một điểm dữ liệu chính xác để TZP.GG chỉ ra drill tiếp theo.",
  "academy.roadmapUi.anxietyUnranked": "Unranked + Drill Mindset: khi đang chạy Active Drill 3 trận, hãy xếp hàng Unranked (vẫn đúng trình độ thật nhưng không hiện MMR tăng/giảm) và tự thưởng mỗi khi đạt mục tiêu Drill kể cả trận đó thua.",
  "academy.roadmapUi.anxietyDrill": "Thắng drill, không cần thắng trận: đạt mục tiêu dân / Supply / SQ trong 3 trận rồi mới đổi. MMR sẽ theo macro sạch trong vài tuần.",
  "academy.roadmapUi.arcadeTitle": "4 map Arcade luyện tập miễn phí",
  "academy.roadmapUi.arcadeIntro": "Ngay trong client SC2: Custom → Arcade. Tìm đúng tên dưới đây - không cần tải thêm.",
  "academy.roadmapUi.arcadeHowToFind": "Cách tìm: menu chính → Custom → Arcade → tìm đúng tên map.",
  "academy.roadmapUi.b2gmTitle": "Triết lý B2GM (Bronze to Grandmaster) là gì?",
  "academy.roadmapUi.b2gmBody": "B2GM là phương pháp học StarCraft II hiệu quả nhất do các HLV Grandmaster khởi xướng: thay vì bắt chước micro 300 APM của Pro ngay ngày đầu, bạn xây kỷ luật Macro vững từng bậc rank trước khi mở dần micro phức tạp và đọc bài (scouting).",
  "academy.roadmapUi.b2gmRoutineTitle": "Quy trình luyện tập với TZP.GG",
  "academy.roadmapUi.b2gmRoutine0": "Xem 1 tập B2GM đúng bậc rank hiện tại (không nhảy cóc lên tập Master).",
  "academy.roadmapUi.b2gmRoutine1": "Đánh 3 trận Ladder để TZP.GG Desktop tự động tải replay lên.",
  "academy.roadmapUi.b2gmRoutine2": "Kiểm tra Active Drill & Macro Rank trên /profile - chỉ chuyển mục tiêu khi đã đạt ổn định!",
  "academy.roadmapUi.vibeTitle": "ViBE (ViBElol) — Series B2GM 2027",
  "academy.roadmapUi.vibeBody": "Series B2GM mới nhất đang cập nhật theo patch hiện tại. Nổi tiếng với kỷ luật Macro chuẩn mực, giải thích sâu tại sao kinh tế vững và nhịp sản xuất đều tay đưa bạn từ Bronze lên Diamond mà không cần APM cuồng loạn.",
  "academy.roadmapUi.vibeBestFor": "Phù hợp nhất cho: người mới muốn nền Macro chuẩn patch mới nhất, nâng SQ và giảm kẹt Supply.",
  "academy.roadmapUi.vibeCta": "Mở playlist ViBElol",
  "academy.roadmapUi.pigTitle": "PiG — Series B2GM 2023",
  "academy.roadmapUi.pigBody": "Series B2GM hoàn thiện trọn bộ 3 tộc với cách trình bày trực quan, dễ hiểu và thiên về đánh chủ động (timing attack sớm, kiểm soát nhịp rõ ràng). Hợp nếu bạn thích lối đánh sắc nét thay vì thủ kinh tế thuần.",
  "academy.roadmapUi.pigNote": "Lưu ý meta: một số build order và thông số cân bằng 2023 đã cũ so với patch hiện tại - nhưng tư duy timing, phím tắt và nguyên lý giao tranh vẫn cực kỳ giá trị.",
  "academy.roadmapUi.pigCta": "Mở playlist PiG Coaching",
};
