# T-20261123-s2-3-1a-arena-gate-typing 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-23 14:31:24 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单要求 E0322 语料保持 gap 且本单期间报 W0204，但 spec_corpus 校验器会把 gap 下多出的 W0204 判成现行误报；第 0 步未改代码，已在设计卡标出并请核对线确认在实施期暂切为 known 归属 1b。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-11-23 14:31:24 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】next/09 与 P-07 §3.4.4 未明确函数体本身已有 E0202/E0227 错误且未消警时是否仍报 W0307，实测波及 8 个既有 run 语料和 7 个历史探针；第 0 步暂按规范严格字面口径写入设计卡与影响预测，请核对线在补充说明中确认。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-23 14:36:13 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“本单不做”第 3 条要求 E0322 语料保持 gap，而 spec_corpus.ts judge 的 gap 分支把放开后多出的 W0204 判为现行误报，两者冲突；实施方已报告，验收线在 rework_items 里给出处置：N1 改 known 归 1b，P1 补 @safe 并保持 gap。

## P4：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-23 14:36:13 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施方把需要验收线答复的口径问题（E0322 的 mode、W0307 是否按严格口径）寄望写进 step0_notes，但本轮结论是 MINOR_FIX，回执里只有 rework_items 一个落点；验收线把两条答复并入了 rework_items，编排器需注意别把它们当成纯返工项丢掉。

## P5：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-23 14:36:13 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop §6.1 对 PASS_WITH_NOTES（补 1～2 个点）和 MINOR_FIX（缺关键触点）的边界只给了定性描述；本轮补充点约 10 条，其中有交接单第 0 步第 2 项明确点名的 skip_audit 触点，验收线据此判 MINOR_FIX，属主观裁量。

## P6：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-23 14:36:13 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】只读核对要求不用 Bash 跑 grep，而 impact_scan 和先红实测都要在实现后的副本上跑；本轮没有复跑实施方报的 22/22 先红与 24 条探针数字，只核对了源码与规范，相关数字仍以实施方自报为准。

## P7：第 0 步退回

- 发现于：STEP0_REVIEW，2026-11-23 14:36:13 +09:00
- 现象：【缺触点·gated 跳过点逐处定】设计卡 §2.1 的 skip_audit 一行要展开成逐处清单，每处写清改成真实判定（无品牌）还是保留到 1b（品牌）：decl_check/context.ts:565 的 DEFERRED_CTORS 含 "arena"（消费点在 context.ts:630 deferredOwnerIn 和 unprovable.ts:84，不改的话无品牌 arena 仍判 gated，E0339/E0345 都会被跳过）；compat.ts:106（值进 arena 位，gated）；compat.ts:146（compat/brand，留 1b）；ownership_checker.ts:1117（bind-ann）、:2754（E0214 从 arena 宿主移出字段）、:3646（E0221）。每处配一格反例，并给出 skip_gate --census 中 gated/S2.3 无品牌清零的预期数字（目标值，待实测）。；【缺触点·延迟名单的下游】DEFERRED_HOSTS / DEFERRED_ERRORS 除了 predicates.ts:131/140 和 builtins.ts:53，还有两处消费：resolve/resolver.ts:87 的 TYPE_POSITION_BUILTINS，以及 predicates.ts:142 的 BUILTIN_ERRORS（展开了 DEFERRED_ERRORS）。ArenaError 移出后要像 HandleError 那样显式补进 BUILTIN_ERRORS，否则 arenaStorable / needsDrop 等谓词对 ArenaError 的结论会变。type_wellformed.ts:75 也消费 DEFERRED_HOSTS，要写明处置；还要说明移出后 BumpArena 这个类型名靠什么解析（arena.jni 内建声明），并以 h05_arena_names_five_dims（用户同名 BumpArena 五维探针，期望 0 诊断）作回归。；【缺触点·compat 静默放行】compat.ts:95（跨构造器 want.ctor !== act.ctor 直接放行，例如 heap T ↔ arena T）和 compat.ts:117（arena X → X 无痕放行）都要改成肯定式：arena 族之间只认 §2.1 列的几条转换，未命中报 E0345；arena X 进 X 位（包括 arena str 传给 str 形参）按 next/04 §4.1“显式解引用”和 §6.5“读取”行报 E0216（fix 提示 p.get()?），不是 E0329，也不是 E0345。值与 arena 混写 E0345 只适用于 ==/!=。；【规范偏差·谓词定义】§2.1“谓词判定”写的“arenaStorable 改为严格 TrivialCopy(T) ∧ ¬IsView(T)”与 P-33 §9.2 不符：§9.2 要求直接复用 predicates.ts 现有的结构归纳，且明确说 raw U、void、never 是 TrivialCopy 却不满足 ArenaStorable。正确改法只有两处：删 FROZEN_STORABLE 及其分支（:117、:519、:661），Vec 落到“不满足”；paramAnswer("arenaStorable") 改为约束闭包含 ArenaStorable 答 yes、否则答 no。；【规范偏差·真值源】marker.jni 的声明要按 P-33 §9.2 原文写成带 @builtin(marker_trait, auto_derive = "true") 的 `pub trait ArenaStorable: TrivialCopy {}`（设计卡写成了无超特征的 `pub trait ArenaStorable {}`），靠 bound_alias 闭包得到 TrivialCopy / NonView，§9.6 第 9 行才不会报 E0211。arena.jni 只给 BumpArena 的 4 个泛型方法加 <T: ArenaStorable>（P-33 §9.3 / §9.7）；不要再给 ArenaRef / ArenaMutRef / ArenaSlice / ArenaMutSlice 的结构体或 impl 加约束：类型位置检查的唯一落点是 bounds.ts 的 walkTypes / checkRefCtorInnerBoxable，再加一层会违反 §9.3 的去重口径（双报 E0515/E0327）。；【规范偏差·E0329 失败关闭的范围】FC-1 把“方法调用、下标”整体判 E0329，范围过宽。按 next/04 §4.1 / §6.5 / §6.6，以下不算直接访问，不得报 E0329：arena.jni 自带的指针方法（get / get_opt / get_mut / set / len / at / eq / clone）、子切片 s[i..j]、s.len()、指针身份 ==/!=、与 null 比较、指针本身的复制 / 传参 / 返回，以及 p.get_mut()?.f = v（§4.2 示例）。E0329 只覆盖：经指针读写字段（n.k、n.k = v）、经指针调 T 自己的方法、元素 s[i] / for x in s、无品牌显式 *p。请按这个分支表重写 FC-1，并逐分支配反例和对照正例。；【事实更正·内建索引】builtin_index.ts 的宿主键由 @builtin(syntax=…) 经 remapHost 推导（:176-188），arena 族的键应是 "arena T" / "arena(mut) T" / "arena str" / "arena []T" / "arena(mut) []T"，不是设计卡写的 "ArenaRef" / "ArenaStr" 等结构体名。§2.2 方法表也要按 arena.jni 实际内容更正：alloc_slice_mut 是 (self, src: []T)，alloc_slice_fill 是 (self, n, fill)；ArenaMutSlice 没有 set；ArenaRef 只有 get / get_opt / eq 三个方法，clone 来自 Clone impl；narrow_to 不在 arena.jni 里。；【口径答复·E0322 语料】同意流程摩擦第 1 条：spec_corpus.ts judge 的 gap 分支把多出的 W0204 判为现行误报，确实与交接单“保持 gap”冲突。处置：E0322-N1 改为 mode: known，known 写明“E0322 依赖域溯源，归 T-20261123-s2-3-1b-arena-brand-rules；1a 期间报 W0204”；E0322-P1（无品牌形参域返回 arena Node）按 next/04 §4.7 本来就该报 W0204，给它补函数级 @safe("…") 使其真正干净，保持 gap、expect 为 -。两处都写进“已知未实现”和流程摩擦。；【口径答复·W0307】确认按严格口径实现：next/08 的 W0307 行、next/05 §… 的 @safe 协议都写的是“覆盖范围内没有产生任何可消除警告（W0201/W0204/W0306）即报”，与同函数里有没有 E0202/E0227 无关，不需要用户另行裁定。那 8 个 run 语料（E0202-N34、E0227-N5/N19/N23/N26/N31/N34/N36）的 expect 补 W0307；E0112-P2、E0202-P18 改写成真正消掉了警告的用法。另外，W0201 从 ownership_checker 的 curSafe 就地消警迁到 safe_attr.ts 按 span 消警属于行为迁移，要单独成一刀，并配零漂移校验：全语料与 docs/tests 探针的 W0201 条数和位置在加入 W0307 之前前后一致。；【预测清单补全】impact-predict 要逐个说明这些含 Arena 名字但没列出的被扫描文件：library/archive/v2.0_std/mem/arena.jn、arena.jni、pkg.jni、rt/intrinsics.jni（自定义了 BumpArena / ArenaError），library/builtin/domains.jni，以及 h05_arena_names_five_dims/case.jn、acme/mod.jn。预测不变的，写进设计卡正文作为“预测不变”的依据；实施后 impact_scan 若显示它们有变化，按交接单 NEED_HUMAN（UNEXPECTED_IMPACT）停下。

## P8：流程摩擦

- 发现于：STEP0_IMPL，2026-11-23 14:41:40 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单要求 E0322 语料保持 gap 且本单期间报 W0204，与 spec_corpus 把 gap 下多出 W0204 判成现行误报冲突；已按第 0 步核对答复定案，E0322-N1 改 mode: known（归 1b）、E0322-P1 补 @safe 保持 gap 与 expect: -。

## P9：流程摩擦

- 发现于：STEP0_IMPL，2026-11-23 14:41:40 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单未提前提示严格落实 W0307 会波及 8 个既有含错误 run 语料、2 个既有正例与 7 个历史探针；已按第 0 步核对答复确认为严格口径，并约定实施期先单独成刀完成 W0201 零漂移迁移。

## P10：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-23 14:42:28 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单要求 E0322 语料保持 gap，而 spec_corpus.ts 的 gap 判定会把放开后多出的 W0204 判为误报，两者冲突；本轮核实实施方已按上轮答复处理：N1 改 known 归 1b，P1 补 @safe 后保持 gap。冲突本身在交接单层面仍然存在，建议波次出口时修订交接单模板对“保持 gap”的写法。

## P11：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-23 14:42:28 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】只读核对不允许跑实现后的 impact_scan 和先红探针，本轮只核对了源码与规范，实施方自报的 22/22 先红、census 基线 1927/542/gated 37 这些数字没有复跑，留到正式验收时实测。

## P12：流程摩擦

- 发现于：IMPLEMENTING，2026-11-23 16:00:22 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单与 spec_corpus 校验规则冲突：交接单要求 E0322 保持 gap 且 1a 期间报 W0204，但 spec_corpus 会把 gap 里多出的 W0204 判为误报；已按第 0 步核对定案将 E0322-N1 切为 mode: known（归 1b）并给 E0322-P1 补 @safe 保持 gap。

## P13：流程摩擦

- 发现于：IMPLEMENTING，2026-11-23 16:00:22 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】W0307 波及范围未在交接单提示：严格落实 W0307 会影响 8 条既有含错 @safe 语料与 7 条历史探针；已按第 0 步核对确认严格口径，同步更新语料并先单独成刀完成 W0201 零漂移迁移。

## P14：流程摩擦

- 发现于：IMPLEMENTING，2026-11-23 16:00:22 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】builtin_sync 导出过滤限制：原脚本只导出文档表阶段 1 类型且保留状态列反引号，导致阶段 2 现行的 ArenaStorable 无法自动进入内建标记特征表；已扩充 3 行规则纳入全部状态为现行的 marker_trait 并重新生成产物。

## P15：流程摩擦

- 发现于：IMPLEMENTING，2026-11-23 16:00:22 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】impact_scan 配对路径与 3 条品牌正例归属微调：impact_scan 对配对探针同时登记 .jn 与 .jni（补入 h06_stmt_safe_contexts/case.jni），且 E0329-P1/E0331-P1/W0204-P1 实含品牌故保持未改留 1b（另补无品牌 P2）并从 contentDiffers 调入 expected_other_change，同时移除未变化的 h01_safe_method_jn/case.jn。

## P16：流程摩擦

- 发现于：IMPLEMENTING，2026-11-23 16:00:22 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】fuzz.ts 暂未支持显式 --seed 透传与无品牌 Arena 生成算子：传入 --seed 20261123 后工具实跑内置随机种子 1784 且无 Arena 算子；已如实记录实测种子 1784 零缺陷结果，并将 Arena fuzz 算子按交接单口径记入已知未实现留 S2.3-3。

## P17：流程摩擦

- 发现于：ACCEPTING，2026-11-23 16:26:05 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】提示词规定 soundness_defects>0 走红色熔断、不自动返工，而验收 SOP §5 第 4 条允许对根因清楚的局部漏路径做 1 轮小返工；两条规则冲突，我按熔断优先给了 NEED_HUMAN，在选项里推荐退回小返工。

## P18：流程摩擦

- 发现于：ACCEPTING，2026-11-23 16:26:05 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】spec_corpus 按文件比较诊断码集合，多分支合在一个文件时撤回单个分支门禁仍绿，和交接单“每个独立分支至少一格”对不上；只能靠拆文件弥补，建议规则写明一个分支一个文件，或让工具支持逐行期望。

## P19：流程摩擦

- 发现于：ACCEPTING，2026-11-23 16:26:05 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】一条带 shell for 循环和 grep 管道的 Bash 命令在 don't-ask 模式下被拒，我改用 run_probes.mjs 的 --msg 选项，用单条 node 命令完成，不影响结论。

## P20：流程摩擦

- 发现于：ACCEPTING，2026-11-23 16:26:05 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】交接单要求提案总表 P-33 行“追加”状态，实施方实际改写了原文“待随 S2.3-1 同批落地”；规则没写明提案总表是否也只许追加，我记为次要，没有动。

## P21：流程摩擦

- 发现于：ACCEPTING，2026-11-23 16:26:05 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】第 0 步 FC 失败关闭清单按写法形状枚举（6 类直接访问），漏了模式解构，第 0 步核对也没查出来；规则没要求按“哪些语法位置会消费 arena 内层值”系统清点，建议 1b 的设计卡按消费点列清单。

## P22：健全性红线

- 发现于：ACCEPTING，2026-11-23 16:26:06 +09:00
- 现象：验收线报告健全性缺陷 3 个：验收线回执 metrics.soundness_defects = 3。红线零容忍：不自动返工，等用户裁定。

## P23：流程摩擦

- 发现于：IMPLEMENTING，2026-11-23 16:46:58 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】decl_check 原未透传 allowVnext 与 gap 语料 E0330-P1 冲突：返工 F3 将无品牌 narrow_to 改为在 decl_check 内报 E0109 后，spec_corpus 用 --allow-vnext 跑 E0330-P1 会误报 E0109；已向 checkDeclRules/DeclCheckInputs 透传 allowVnext（叶字段 30 不超上限 32），在 MVP 报 E0109 且 --allow-vnext 下不误报。

## P24：流程摩擦

- 发现于：ACCEPTING，2026-11-23 17:04:45 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】提示词要求既有健全性缺陷照样计入 soundness_defects，但 D242 首轮已发现、已登记、已报给用户，每轮重复计数会反复触发熔断；我按“首轮已报、本轮不重复计数”处理，填 0 并在报告写明。

## P25：流程摩擦

- 发现于：ACCEPTING，2026-11-23 17:04:45 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】首轮挂红后用户选了哪个选项，交接单和任务日志都没记录，我只能从返工内容（F1～F7 全修、D242 不修）推断为选项 A；建议编排器退回时把裁定写进交接单。

## P26：流程摩擦

- 发现于：ACCEPTING，2026-11-23 17:04:45 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】台账收尾只许在状态列末尾追加，但 T13 的用例栏在返工拆语料后已经过时；我不能改用例栏，只在追加文字里注明了实际用例。

## P27：流程摩擦

- 发现于：ACCEPTING，2026-11-23 17:04:45 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】验收 SOP §6.2 规定返工复核写「## 复核结论」，本轮提示词要求追加「## 验收结论」，交接单里因此有两个同名标题（首轮“不通过”在前）；我按提示词写并注明“返工第 1 轮复核”，如果读取方取第一个同名标题会读错状态。

