# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-11-13
> **维护规则**：只记**当前有效**的结论、工作纪律与环境；完成的里程碑在 §6 压成一行（细节在 `docs/log/`）；被取代的裁定和过程记录移入 [`docs/memo/`](./docs/memo/)（各次归档登记在 [`docs/memo/README.md`](./docs/memo/README.md)）。语言规则以规范卷与提案“拍板结论”为准，本文件只做索引和提要，二者冲突时以规范为准并修正本文件。
> **体积上限和归档方法**：[`docs/rules/archive_sop.md`](./docs/rules/archive_sop.md)。

---

## 1. 当前状态

- **路线**：v2.0 规范经六步推演确认 100 项缺陷（🔴24 / 🟠46 / 🟡30）后整体归档冻结（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），转向 MVP 重写：规范按 L0 安全公理 / L1 语义表面 / L2 性能主张三层冻结，“编译期尽力证明 + 运行期检测 + 诊断修正”两阶段迭代（[`docs/plan/mvp_minimal_verifiable_plan.md`](./docs/plan/mvp_minimal_verifiable_plan.md)）。
- **规范**：单一入口 [`docs/design/specs/README.md`](./docs/design/specs/README.md)（2026-10-25 目录重组 V2：拆除 `mvp/` 目录，MVP 只保留为总索引中的“MVP 范围索引”与节级【MVP】标注）；卷组 `core/`（L0）、`surface/`（L1）、`next/`（扩展卷组），卷号沿用；**目录不代表成熟度**，以卷首“成熟度”行为准（现行 = 实现依据；候选 / 草案 = 评审对象）；推演报告与缺陷台账在 `docs/design/specs/tests/`。
- **编译器**（[`docs/plan/compiler_rearchitecture_plan.md`](./docs/plan/compiler_rearchitecture_plan.md)）：C1 前端、C2 语义底座（M1）已准出，C2.5 评审修复完成；**C3（M2）已准出（2026-10-28，含独立复验）**，后端拆为 C3b / M2b；C4、C5 未开工（挂账 M8/M9 配对键、泛型字段实参替换等）。
- **进行中：vNext 存储域成熟化**（[计划](./docs/plan/vnext_domain_maturation_plan.md)，用户 2026-10-25 确认）：阶段 0 基本完成；阶段 1、2b、3 主体已执行，**独立验收未通过**；2a 待实测与 D-b 原型。D-2（GC 终结期同轮白对象可见性）用户暂缓（next/03 附录 D），GC-R6 / IR-B2 待拍板。**下一步：next/02–05 全卷复审**；完成前 next/04、05、07 不升现行，不推进阶段 4/5。2026-10-26 处置细节见 [memo 归档](./docs/memo/memory_archive_2026-11-06.md)。
- **阶段 2 · S2.1 + S2.1b**：✅ **2026-11-10 完成**（[阶段复验](./docs/tests/2026-11-10_s2_1b_stage_recheck.md)；过程与复盘见 [S2.1b 计划](./docs/plan/archive/s2_1b_checker_fail_closed_plan.md) §8）。b-5 新门禁 E36 口径用户确认；台账遗留 D52～D54、D59～D71（[R15 台账](./docs/tests/2026-11-06_r15_deferred_issues.md)）。§1 原文归档到 [memo](./docs/memo/memory_archive_2026-11-10.md)。
- **阶段 2 · S2.2-0（P-20 落卷）**：2026-11-12 `claude-code` 在分支 `S2.2` 完成，✅ 2026-11-12 **已验收**（[验收报告](./docs/tests/2026-11-12_s2_2_0_acceptance.md)；[任务日志](./docs/log/tasks/T-20261111-s2-2-0-p20-spec-landing.md)）；`handle` / `borrow` 仍报 `E0109`（门禁随 `S2.2-1` 放开）。**未做（用户 2026-11-12 裁定拆出）**：core/04 §5.4 `DropEff` 在 `effect_inferencer.ts` 的计入（需逐出口边的 σ `Moved` 流分析），另开编译器任务；规范和 `next/10` 的 `drops(T)` 登记已落。落卷发现 9 项，验收线意见见验收报告 §4（第 1、2、9 项待用户拍板）。新登记台账 `D88`（`E0305` 实例化路径不全）、`D89`（句柄载荷是视图不报 `E0203`，`S2.2-1` 前置）。
- **S2.2-1（放开句柄与借用门禁）**：✅ 2026-11-12 第 2 轮验收通过（[报告](./docs/tests/2026-11-12_s2_2_1_acceptance.md) §6；`D88`、`D89` 关闭，句柄方法表由 `builtin-sync` 生成）。`D96`（`?.` 两义）用户裁定按左侧类型区分（`T ! E` 上为“传播后访问成员”，`T?` 上仍为可空链）；**`S2.2-2` 已派发**（`T-20261112-s2-2-2-checker-rules`，第 1 批先落 `D96`）。`formal` 线转来的 `D87` 并入 `D95`（`shared(atomic)` 载荷不限标量，潜伏）。 **`S2.2-2` 第 1 批（`D96`，`?.` 按左侧类型分派）**：2026-11-14 `claude-code` 在 `S2.2` 做完，自检通过，待独立验收（[任务日志](./docs/log/tasks/T-20261112-s2-2-2-checker-rules.md)）；第 1 轮验收未通过（3 项 Major 同根因），2026-11-14 返工 `T-20261114-s2-2-2-batch1-rework`（去糖收成按类型由内向外的单一入口；用户同日裁定 `T? ! E` 左侧先传播得到 `T?` 再接可空链）自检通过，待独立验收（[返工日志](./docs/log/tasks/T-20261114-s2-2-2-batch1-rework.md)）；**`D105`（闭包与块的绑定泄漏到外层 env）**：用户定先于第 2 批单独修，2026-11-14 `claude-code` 在 `S2.2` 做完，✅ 2026-11-14 **已验收**（[任务日志](./docs/log/tasks/T-20261114-d105-closure-binding-leak.md)）；**✅ 2026-11-14 第 2 轮验收通过**（[报告](./docs/tests/2026-11-14_s2_2_2_batch1_acceptance.md) §5，`D96` 关闭；新登记 `D105` 闭包绑定泄漏到外层作用域（类型健全性，`develop` 上已有）、`D106` 返回位泛型调用误拒、`D107` `?.` 入口去糖的检查耗时退化）；**用户 2026-11-14 定 `D105` 先单独修**（修复单 [`T-20261114-d105-closure-binding-leak`](./docs/handoff/T-20261114-d105-closure-binding-leak.md)，✅ 2026-11-14 **已验收**，[报告](./docs/tests/2026-11-14_d105_closure_binding_leak_acceptance.md)，`D105` 关闭；`D106`、`D107` 仍开放），第 2 批（`PlaceCall`、`rcheck`、`W0201`、`P20` 词法冲突等）现在可以开工。 **2026-11-14 第 2 批（第 0 步 `D107` + `PlaceCall`、`rcheck`、`W0201` / `@safe`、`P20` 词法冲突、`P20-R8`、`E0335` 宿主核对）`claude-code` 在 `S2.2` 做完，自检通过，待独立验收**；**2026-11-14 第 1 轮验收未通过**（[报告](./docs/tests/2026-11-14_s2_2_2_batch2_acceptance.md)）：围栏 guard 逃逸 `E0227` 三类写法漏判（`D108`，返工单 [`T-20261114-s2-2-2-batch2-rework`](./docs/handoff/T-20261114-s2-2-2-batch2-rework.md)），小项 `D109`；`D107` 关闭，其余各项通过；用户同日裁定 3 条并入返工（经 `own` 实参交出围栏 guard 报 `E0227`、围栏 guard 存活期内根对象冲突报 `E0202`、修法按来源判），其余 2 条保持现状；另有 [`T-20261114-impact-scan-tool`](./docs/handoff/T-20261114-impact-scan-tool.md)（影响面对比工具 `compiler/tools/impact_scan.ts`，✅ 2026-11-14 已验收，全量约 90 秒）（[任务日志](./docs/log/tasks/T-20261112-s2-2-2-checker-rules.md) §7 起；新增 E38 检查耗时守卫；`@safe` 转现行；4 项待用户裁定见日志 §12）。 **第 2 批第 1 轮验收未通过**（[报告](./docs/tests/2026-11-14_s2_2_2_batch2_acceptance.md)：`rcheck` 围栏 guard 逃逸 `E0227` 按名字判，三类写法漏判）；用户同日裁定并入返工：`own` 实参交出算带出、围栏 guard 存活期内根对象冲突静态 `E0202`；返工 [`T-20261114-s2-2-2-batch2-rework`](./docs/log/tasks/T-20261114-s2-2-2-batch2-rework.md) 2026-11-14 `claude-code` 做完（来源只在 `fenceSource` 一处定义），自检通过，待独立验收。 **2026-11-14 返工第 2 轮验收未通过，验收线叫停转结构方案**（[报告](./docs/tests/2026-11-14_s2_2_2_batch2_rework_acceptance.md)）：上一轮 M1 表与 m1～m5 已修，`D109` 关闭；但 `D108` 同根因复发（来源只在 `val 名字` 登记、交出点按 `CallExpr` 形状枚举、两检查器各一份来源定义：赋值 / 解构 / `match` / `is` / `for` 模式、管道、`own self` 漏 `E0227`，根对象锁 5 种写法漏锁）；新增 `D110`（围栏锁粒度与 `next/05` §6 条件 4 不一致）待裁定；补丁指标连续两轮净增。 **回归提速**：`regress --full` 的最大项是语料交叉校验的逐条起进程腿（串行约 180～260 秒），用户 2026-11-14 定先把它改成并发池（修复单 [`T-20261114-corpus-crosscheck-parallel`](./docs/handoff/T-20261114-corpus-crosscheck-parallel.md)，已起草待派发），各回归项并发以后再看。 **2026-11-14 第 1 批第 1 轮验收未通过**（[报告](./docs/tests/2026-11-14_s2_2_2_batch1_acceptance.md)）：3 项 Major 同一根因（去糖只挂 `synth` 入口且延迟生效：语句位置 `x?.f` 不查通道而运行 `illtyped`、`void` 系函数里 `x?.m();` 误报 `E0351`、链式 `?.` 误报 `E0348`），返工单 [`T-20261114-s2-2-2-batch1-rework`](./docs/handoff/T-20261114-s2-2-2-batch1-rework.md) 待实施；`D96` 开放。
- **`P-28`（显式解引用 `*expr`）与 `heap T` 三项缺陷**：`P-28 v2` 定点复核通过（[提案](./docs/design/specs/proposal/explicit_deref_place_proposal.md)附录 E），**2026-11-13 用户对 §10 `Q1`～`Q7` 及附录 E.3 `R1`～`R3` 共 10 项全部按推荐拍板（提案附录 C：`Q1`～`Q5` 取 `A`、`Q6`～`Q7` 取 `B`、`R1`～`R3` 取 `A`），待 `S2.2-2` 后开独立切片 `S2.2b` 落地**（丢弃型 `*e` 报 `W0305_UNUSED_VALUE` 且 `@safe` 不消警、模式匹配内层变体显式写 `*p`、非法目标复用 `E0345`）。评审复现缺陷已登记台账 `D97`（类型洞 `illtyped`）、`D98`（`[UAF]`）、`D99`（`Q2 = A` 已定：只读形参及局部 `val` 调 `mut self` 一律报 `E0106`），修复单 [`T-20261113-heap-box-soundness`](./docs/handoff/T-20261113-heap-box-soundness.md) 第 1、2 批 2026-11-13 `claude-code` 在分支 `D97` 做完，自检通过，待独立验收（[任务日志](./docs/log/tasks/T-20261113-heap-box-soundness.md)；`D97` / `D98` / `D99` 由验收线关闭；新登记临时措施 `T8`，随 `S2.2b` 退役）。 **2026-11-13 修复单验收通过**（[报告](./docs/tests/2026-11-13_heap_box_soundness_acceptance.md)）：`D97`～`D99` 关闭；盲测新增 `D101`（内建算符与下标放行 `heap` 操作数，`illtyped`）、`D102`（`x.m(x.eat())` 漏检，`[STALE_REF]`），均开放。 **2026-11-14 `D101`、`D102` 修复单 [`T-20261114-heap-operand-own-receiver`](./docs/handoff/T-20261114-heap-operand-own-receiver.md) 验收通过**（[报告](./docs/tests/2026-11-14_heap_operand_own_receiver_acceptance.md)）：两项关闭，`T8` 退役；新增 `D103`（`fuzz` 种子 `20261114` 一例内存差分，依赖外部桩）、`D104`（`return v[i]` 误报 `E0211`），均开放、未派单。
- **S2.1c 复盘结论落盘**：[复盘草案](./docs/plan/s2_1_retrospective_and_improvement_draft.md) 决策单 `R1a`～`R6` 用户 2026-11-11 全部采纳；[落盘计划](./docs/plan/s2_1c_retro_landing_plan.md) T1～T8 已派发（T3 设计交 `antigravity`，T3 实现和其余交 `claude-code`，交接文档见计划 §3.1）。**T1 流程文档**（`implementation_sop.md`、`agent_collaboration.md` 转现行，设计卡 / 两轮叫停 / G2·G4·G5 增量 / 重构台账轨等）✅ 2026-11-11 已验收（`develop` `d143122`，[验收报告](./docs/tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md) §1）；**T2 P0 修复**（`D59` `run` 先 `check`、非 pass 非零退出，`D68` 错误合成方法并入成员查找，两处静默早退改 `skip`，E34 扩到本地类型；依赖流摘要不计 skip 为用户 2026-11-11 裁定）✅ 2026-11-11 已验收（第 2 轮，`251494b`；台账 `D59`、`D68` 关闭，分支 `S2.1c`）；**T3a 设计卡**（[`D60` 包身份键](./docs/plan/s2_1c_t3_pkg_identity_design.md) v2.2）评审通过，`R1`～`R5` 用户已裁定（`R3` 取选项 B，`[workspace]` 方案写入 P-13 §5.1 待定），**T3b 包身份键**（台账 D60，`e45cf1f`）✅ 2026-11-12 第 2 轮验收通过（[报告](./docs/tests/2026-11-11_s2_1c_t3b_acceptance.md) §7；`D60`、`D84` 关闭）；**`D83`**（字面量进泛型形参位置，类型健全性）单开任务修复，✅ 2026-11-12 已验收，回归恢复 36 / 36；类型集约束形参上的字面量登记 `D86` 待用户裁定；**T7**（[`P-26` 结构体字段可见性提案](./docs/design/specs/proposal/struct_field_visibility_proposal.md)）与 **T8**（[P-20 拍板前终检](./docs/tests/2026-11-11_p20_precheck_report.md)）✅ 2026-11-11 已验收（[报告](./docs/tests/2026-11-11_s2_1c_t7_t8_acceptance.md)）：P-26 经 `claude-code` 修订到 `v2`（附录 D）、`antigravity` 2026-11-11 定点复核通过（提案附录 E：0 Blocker / 0 Major，附 3 条落地防坑备忘），**2026-11-12 用户对 §9 全部 12 项均按建议最终拍板（提案附录 C：方案 B 默认模块内私有、`E0519_FIELD_NOT_VISIBLE`、`FV-5(b)`、`11a`、`12a`，方法可见性拆 `D76` 另案），待 `S2.2` 之后独立切片落地**；**P-20 终检裁定 `P20-R1`～`R11` 用户已于 2026-11-11 拍板（终检报告 §7、P-20 附录 F），`P-20 v3.1` 整案拍板完成，`S2.2-0` 可按裁定落卷**。**T4 名字与类型检查**（`60dcd42`、`a6aba15`：D63、D64 ①、D67、D69、D52、D53、并入的 D74、D75 修，m2-b 补回归；`D71` 前提不成立未改，待用户裁定）与 **T5 定型覆盖与 run**（`b4df2f3`：D62、D65、D66 修；带一项临时措施 `D78` 待验收线登记）2026-11-11 第 1 轮验收（[报告](./docs/tests/2026-11-11_s2_1c_t4_t5_acceptance.md)）：**T5 ✅ 已验收**（`D62`、`D65`、`D66` 关闭，`D78` 已登记）；**T4 未通过**（4 Major：延迟域错误名在门禁内被接受，`D64` ①、`D74`、`D75` 各漏一条同类路径），返工 `T-20261111-s2-1c-t4-rework`（`c7d1764`）✅ 2026-11-11 第 2 轮验收通过（报告 §6；`D52`、`D53`、`D63`、`D64` ①、`D67`、`D69`、`D74`、`D75`、`m2-b` 关闭；结构体无载荷模式登记 `D82` 待用户裁定）；**T6** ✅ 2026-11-12 第 2 轮验收通过（[报告](./docs/tests/2026-11-12_s2_1c_t6_acceptance.md) §7；用户裁定 `D90`、`D91`、`D92` 均取验收线建议）。**S2.1c 的 T1～T8 全部验收完毕**，2026-11-12 已合回 `develop`（`e5bdd5d`），待归档；P-26、P-27 同日拍板。**下一批任务**见 [S2.2 计划](./docs/plan/s2_2_handle_runtime_borrow_plan.md) §7：先做 `S2.2` 与 `develop` 合流，并行做 `D93`；合流后 `S2.2-1`、P-27 落地、`DropEff` 推导器；`S2.2-1` 前置只差 `D89`。新增 `D93`（`heap dyn` 局部变量传给 `heap dyn` 形参误报 `E0203`，原有）；`S2.1c` 已于 2026-11-12 合入 `develop`（`818841d`），`S2.2-0` 可以开工。另有 **`formal` 验证线**（`formal` 分支，Lean 4 形式化 handle / borrow / arena / gc，计划与交接在 `formal/docs/`，用户 2026-11-12 定为单独的验证线，不是主线门禁）：其报出的主线问题由验收线核实后才登记台账（首批核实 `D87`）。台账新增 `D72`～`D94`（`D88`、`D89` 在 `S2.2` 分支）（[R15 台账](./docs/tests/2026-11-06_r15_deferred_issues.md)，其中 `D80` 为 P-26 `v2` 顺带发现的变体记录载荷省略默认字段 `gen` 未初始化 `READ_UNINIT`，已随 T6 关闭；`D94` 为 P-27 检出的 `implEntityKey`/`layoutInstKey` 后缀 `?` 碰撞）。**`D71` 转提案 P-27**（[可空切片写法 `[]? T`](./docs/design/specs/proposal/nullable_slice_syntax_proposal.md)，新增 `[]? T` / `[N]? T`、裸写 `[]T?` / `[N]T?` 报警告 `W0304` 且 `@safe` 不可消；`claude-code` 2026-11-11 初稿 → `antigravity` 评审附录 B → `claude-code` 修订 `v2` 附录 D；**2026-11-12 `antigravity` 定点复核通过见附录 E，同日用户对 §10 共 10 项最终拍板见附录 C (`0cc126aa`)：`#1`～`#9` 取 `A`、`#10` 取 `B`（`D94` 随同切片修），待 `S2.1c` 与 `S2.2-0` 合流后开独立小切片一次性落地**）。台账未关闭项另有 D41 余量（部分关闭，`callInst` / `ctorInst` / `assocAmbig` / `assocOverlap` 多趟求值归并记账待单趟推导重构承接，只登记 backlog）、D46（基准 `.jni` 围栏改 `jenny_decl` 待合规，用户裁定继续暂缓）。 **合流**：任务 `T-20261112-s2-2-merge-develop`（[日志](./docs/log/tasks/T-20261112-s2-2-merge-develop.md)）已在 `S2.2` 上合入 `develop`（7 个冲突文件：3 个生成物重跑 `grammar-sync`、`core/01` 与 R15 台账两边都留、回测清单与本节合成），合流态 `regress --full` 36 / 36、语料 829 条；自检通过，待独立验收；验收后由用户把 `S2.2` 合回 `develop`（快进）。 **S2.2-1（门禁与定型）**：2026-11-12 `claude-code` 在 `S2.2` 实施，自检通过，待独立验收（[任务日志](./docs/log/tasks/T-20261112-s2-2-1-gate-typing.md)）：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 类型头、`new handle`、`rcheck`、`PlaceCall` 放开 E0109 门禁（`rcheck` / `PlaceCall` 的检查规则归 `S2.2-2`，此前失败关闭 `E0348`）；句柄与 guard 有完整类型（主柄 / 弱柄 / 只读 / 写 guard 互不隐式转换，成员只有闭集内建方法），`P20-R14` 旁路清单与 `D88`、`D89` 先红后修；`regress --full` 36 / 36。
- **next/ 全量实现整体规划**（2026-10-29 拍板，[计划](./docs/plan/next_full_implementation_plan.md)）：阶段 0 M2b-1 → 阶段 1 M3 + M4 + next/01 → 阶段 2 M5 同步存储域 → 阶段 3 M6（next/02）→ 阶段 4 next/06 与 C99 后端；每片检查器与 `jrt` 同步推进，逐卷升格现行；§7 建议全部采纳（含 G1 共用降级层的 GC 部分、G2 首版不做 GC 静态消除）。
- **其他未决**：规范一致性审计第 2 批其余项与第 3–5 批（第 5 批 🟠-1 已随 S2 完成，[`docs/tests/2026-10-24_spec_consistency_audit.md`](./docs/tests/2026-10-24_spec_consistency_audit.md) §4.1）；next/04 🔬 17 条、next/05 附录 A、next/06 / next/07 待评审推演；GC vNext 三阶段验证未排期（[`docs/plan/backlog/gc_redesign_validation_plan.md`](./docs/plan/backlog/gc_redesign_validation_plan.md)）。
- **暂缓（用户裁定）**：`library/std/`（v0.2 原型语料）、`README.md`、`ROADMAP.md` 不迁移不修订，待规范大致稳定、纸面推演通过后再构建与同步，期间不要当作遗漏处理（`docs/rules/project_discipline.md` 第 2 条 Checklist 纪律暂不触发）；命名统一 N3 指标实测（TCR 等）暂缓；`public/` 不同步。

## 2. 总体取舍与规范体系

- **A/B/C 三角**：保 A（编码心智负担低）与分层的 B（L0 静态硬保证），C（全路径零成本）降为实现期优化目标；新提案必须写明取舍（AGENTS.md §4 第 1 条）。
- **soundness 入 L0、completeness 入 L2**：危险代码 100% 拒绝；误拒率实测回填，编译器放宽须走规范追认。
- **L2 纪律**：无实测的数字一律“目标值（待实测）”。
- **单一真值源**：关键字 / 优先级 / EBNF 只在 next/00（`grammar-sync` / `grammar-check`）；诊断码只在 next/08（`diag-sync` / `diag-check`）。新诊断先在注册表登记（状态 `已分配`）再使用，码号取码族下一空号，退役号不复用。
- **冲突仲裁**：专卷 > 总纲卷；MVP 生效卷 > vNext 候选卷；规范之间矛盾登记后请用户裁定。

## 3. 现行语言裁定提要（按主题）

### 3.1 所有权、借用与视图（MVP core/02、core/03）

- 参数三态：默认只读借用 / `mut` / `own`；调用点 `own` 显式。调用点不另加标注（回撤条件：E0201 Heal@k 中位数 > 2）。
- σ 五态（Alive / Borrowed / MutBorrowed / FrozenByView / Moved）、φ-Join、覆写三步、LIFO 两阶段析构；E0214 位置级规则（结构性活位置禁单独 `own`，钩子内豁免）。
- 借用绑定演算（core/02 §4）：`match` / `if is` / `for` 产生借用绑定，`for` 期间容器结构冻结；`own` 标记的消费型模式绑定。
- 接收者只标意图不标存储，`own self` 作用于 `heap T` = 消费式解壳；E0216 唯一例外为接收者自动脱壳。
- 视图五条封锁公理与返回视图分层溯源（core/03）；闭包零隐式捕获（E0212）、栈闭包禁逃逸（E0205）、`fn` 形参只覆盖本次调用。
- F1–F9 修复与错误 parent 链已落地（[`docs/plan/archive/mvp_spec_remediation_plan.md`](./docs/plan/archive/mvp_spec_remediation_plan.md)）。

### 3.2 错误与 Effect（MVP core/04）

- 三层错误截断 `T ! E` / `T ! (E | AnyError)` / `T!`，16B 同构 ABI，MVP 仅 Tier-1（≤8B）。
- **错误载荷限定平凡值**（[提案](./docs/plan/archive/error_payload_plain_value_proposal.md)，用户 2026-10-25）：载荷须 `TrivialCopy ∧ Send`（`E0217_PAYLOAD_NOT_PLAIN`），`parent` 链是唯一例外；`heap T` 载荷、F4 清零、错误 `GcTrace` 均删除；`AnyError` 恒可发送。**错误类型补充**（[提案](./docs/plan/archive/error_type_refinements_proposal.md)，2026-10-25）：`String` / `literal` 字段进 `parent` 同款节点；变体文案 `Variant … = "…"`；合成 `message()`（本层，`impl` 覆写优先，`declared_message()` 沿用文案，兜底为类型限定变体名）与不可覆写的 `format()`（逐层 `message()` 以 `": "` 连接）；surface/03 补标量 `to_string()`。`ErrorTrace` 是内建、对用户不透明的运行期元数据，不进错误值，设计待定（台账 ET-1，阶段 3）。
- Effect **推导 + 模块边界授予**：签名无 `effects` 子句，越界报 E0204；标签 6 个（`Net` / `FileSystem` / `Env` / `Process` / `IO` + 可消解 `Unsafe`；`Sync` 随并发回归）；`AllocNative` / `AllocGC` 为推导诊断事实；跨模块载体 = 编译产物元数据，`.jni` 不回写。
- `uncheck(seq…) { }` 免检围栏，证明失败报 E0711 且不回退运行期检查；`i128` / `u128` / `f16` 不在 MVP。

### 3.3 内存模型（core/00 总纲 + next/03–07）

- 五存储域 + 外来内存域；“能不能这么写”全静态，“对象还在不在”按需运行期（core/00 §2.3）。
- **多域是有意设计（用户 2026-10-25）**：语言覆盖从性能敏感到需求频繁变更的各类场景，丰富的域类型一为减少重复造轮子，二为让语言机制承载信息、做编译期类型检查而非把代价延迟到运行期；不以“机制重叠”为由砍域。gc 不是默认推荐：性能敏感项目可在项目规范里禁用 gc，需求多变的场景用 gc 换灵活、逻辑清晰后再迭代为最匹配的域。选域难题靠最佳实践指南解决；局部标注负担留待后续观察。**结构体存切片（含 `E0215` 重审）列入长期规划**：等现行规范设计稳定、next 里的各域都做到成熟后再开始（用户 2026-10-25）。
- 借用三轨：静态视图（零成本）/ `handle T`（细粒度个体失效，对象即时回收）/ `arena T`（粗粒度批量失效，只读为原则）；handle 通道失败返回 `HandleError`，普通对象通道（`rcheck`）的隐式冲突为 abort 级确定性 panic。
- **Arena（next/04，十轮已拍板，候选卷；第七–十轮 2026-10-25 [裁定单](./docs/plan/archive/arena_stack_batch_decisions.md)）**：`arena T` = 16B `{idx, gen, obj}` 运行期校验胖指针；**无单独控制块**——元数据在首块头部，域销毁后只留每执行载体 arena 表的 8B 表项 `{gen, 读者数}`，gen 饱和即退役；**对象不需要析构**（第九轮）：类型须 `ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace`（平凡值、源比域长寿的视图字段、元素满足约束的冻结 `Vec`；禁 `String` / `heap` / `borrow` / `shared` / 自定义 `drop` / `gc`，`E0327`），域销毁只“查读者计数 → `gen++` → 释放块”，不运行用户代码，arena 与 gc 完全解耦（不再是复合根宿主）；**文本用 `arena str`**（第十轮：24B `{idx, gen, ptr, len}`，创建时复制一次，`s[i..j]` 同域零拷贝子串，读取得 `str` 视图持读者计数；`String` `0b11` 不用于 arena）；**只读为原则**：非平凡对象（含品牌）创建后只读，“修改”= 新申请 + 改写 arena 外引用；**平凡对象**（`TrivialCopy ∧ ¬IsView`）经 `arena(mut) T` / `arena(mut, 'a) T` 可写、不可取视图（只读使用按值复制）、写入不查计数（`E0323`–`E0325`）；容器进入 arena 即冻结（元素搬进 arena 缓冲区），无扩容 / Spill；从非平凡对象派生的借用按**普通对象运行期借用特例（根对象 = 域）**持读者计数，销毁前检查（参数直通返回时被调方局部析构后释放、调用方对实参域接手）；**不带品牌的 `arena T` 逃逸须 `@safe`**，所有者必然先死报 `E0322`；失效与销毁冲突 abort（`ARENA_STALE_ACCESS` / `ARENA_BORROW_VIOLATION`）；`reset()` 移除；非空拥有字段同寿；品牌 = token 式类型染色 `BumpArena<'a>`（每求值新鲜铸造、写一次、参数品牌声明、kill 点溯源、禁部分解构），虚假品牌 `E0321`；品牌指针全语境统一 16B（2026-10-30 M-S2 废止字段 8B 瘦存储、`F-06` 与 `to_fat()`）。
- **`new stack`（next/07，候选卷）**：结果 `[]T` 定长不可扩容；帧栈 `local_arena` 可扩容（64 位大段虚拟保留按需提交，32 位按页追加）；内存耗尽或超单次上限 abort（`STACK_ALLOC_FAILED`）；视图不得跨 `.await`，`async fn` 在挂起点前回拨标记。
- **Handle（next/05，2026-10-25 批量裁定，[裁定单](./docs/plan/archive/handle_batch_decisions.md)；2026-11-12 `S2.2-0` 按 P-20 v3.1 + 附录 F 改写）**：**主柄 `handle(own) T`**（`UniqueMove ∧ NeedsDrop`，唯一所有者，析构 / `drop` / 覆写 / 容器移除即 `gen++` 并销毁对象，有存活 guard 时 `Deferred` 延迟到最后一个 guard 归还；`handle(own)? T` 可空，与 `heap? T` 同构；`¬ArenaStorable`、`¬TreeOnly`、`¬Send`）与**弱柄 `handle T`**（`TrivialCopy`，内建 null，经 `owner.weak()` 显式派生、无隐式退化，C15 规范化 `Eq`）分离，`h.invalidate()` 已删除；句柄不自动脱壳（`E0339`），guard 透明投射成员、`own self` 报 `E0211`；`handle T?` / `handle(own) T?` / `borrow? T` 报 `E0304`；均 8B `{idx: u32, gen: u32}`、`!Send`、内建 null（`idx = u32::MAX`，C15）；**每域一张统一句柄表**，表项 `{ptr, gen, type_id, borrow}`，对象单独分配、表项跨类型复用；`get` / `get_mut` 先校验后改状态，失败返回 `HandleError`（`Invalid` / `Borrowed`）；`WorkStealing` 经 `AllocHandle` 拦截；`rcheck(x, ...) {}` 上下文关键字（只产生读借用，2026-10-25），guard 可经 return / 容器 / 闭包 / `.await` 逃逸（须 `@safe`），逃逸后根对象的析构 / 移交 / `mut` 改写运行期检查（`RUNTIME_BORROW_VIOLATION`）；堆对象侧载体 (a) 侧表 / (b) 头部计数字并列，不要求类型标记；guard 写权限候选 A。
- **GC（next/03）**：非移动 mark-sweep + 8B 裸指针 + 影子帧 / 复合根精确根枚举。**根枚举已补齐**（2026-10-25，06 号推演 R1–R7：安全点活跃集公理、六类复合根宿主、闭包环境与擦除类型追踪、逐变量先析构再摘根、两遍清扫、冷纤程创建即登记；`ThreadLocal` 禁含托管引用 `E0713`）。**回收策略未定**：§2.2 / §4 为路线 A 现行文本，候选 A 修补 / B 逃逸位 / C 纯追踪 / D 统一 RC（与 String 同机制）/ E 延迟 RC 并列于附录 C，待阶段 2 C99 原型多路线对照实测后裁定（用户 2026-10-25）。

### 3.4 类型记号（命名统一 v2.1，已落地现行规范）

- 存储 / 引用构造器为**类型上下文关键字**：`heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared`（类型命名空间保留，值命名空间不保留）；`gc(weak) T`、`shared(mode[, weak]) T`、写 guard `borrow(mut) T`；`heap? T` = 可空指针；引用构造器的直接内层不得为 `T?`（含分组 `(T?)`，用户 2026-11-09 裁定 R15 D25）：源码写出报 E0304、泛型代入出现报 E0305，`W0301` 退役。
- 弱引用只经 `.weak()` 降级；`c` / `weak`、`some` / `ok` / `err`（2026-10-25）为上下文关键字（`rcheck` 2026-10-25 加入），保留字 49 个。
- 组合原则：文法允许递归组合，语义层阻止病态组合（具体矩阵见 3.6 new 提案 §5）。

### 3.5 并发（next/02）

- **并发（next/02，3B 2026-10-25，[裁定单](./docs/plan/archive/concurrency_batch_decisions.md)）**：effect 标签 `Sync` 更名 **`Lock`**（特征 `Sync` 不变），残留 `Lock` 为推导诊断事实；`AsyncMutex` 进生产等待图（节点：OS 线程 / 纤程，链形“纤程* 线程*”），经非锁等待的环归仿真层“全体阻塞即死锁”判据；~~`E0712`~~（2026-10-30 M-S1 退役，帧地址恒定）；~~`async fn` 的 `mut` 形参全出口写回~~（2026-10-28 M-H1-01 改为原地借用）；`Channel<T: Send>` 与域绑定的 `LocalChannel<T>`；`FiberScope.spawn_parallel` 收闭包字面量，`own` 捕获须 `Send`、只读借用须 `Sync`，禁 `mut` 捕获；`WorkStealing` 拦截 `AllocGC` / `AllocHandle` / `AccessDomainLocal`；取消检查为 `fiber.check_alive(...)`；**投递入口按类型分流**（3C）：`fiber.spawn_local`（当前上下文，无 `Send` 检查）、`SyncContext.spawn`（有堆域，帧须 `Send`）、`WorkPool.spawn_parallel`（帧 `Send` + 推导集限制）；结构化取消沿任务树隐式传播（不传令牌），非结构化任务用 `CompletionFuture.cancel()`。**子任务错误（3D）**：`fiber.scope` 的作用域体与子任务闭包为 `-> void ! AnyError`，首个错误胜出（取消其余、返回原错误），次生错误记诊断事件；`SyncContext.spawn_*` 返回 `CompletionFuture`，丢弃即分离，未观察错误默认写诊断事件并继续。**`ErrorTrace`**（core/04 §2.5）：执行上下文 K 层 × N 帧定长存储、不分配、不进错误值；`raise` 开始、`?` / `.await?` / 再抛 / 包装追加、`catch` 正常结束清空；嵌套 `catch` 分层；存储后再抛开始新轨迹；`format_with_trace` 只在 `catch` 块内有效。
- **`Send` / `Sync` 封闭判定**（next/02 §5.1，[提案](./docs/plan/archive/send_sync_completion_proposal.md)，2026-10-25）：每类类型构造点名规则；视图 / 域绑定（`gc` 族、`handle`、`borrow`、`arena`、`BumpArena`）/ `raw` 三个否定来源优先；`Sync` = 多线程同时只读；**`Send` 是许可，交出方式由 `own` 决定**（`UniqueMove` 移交、`TrivialCopy` 复制、`SharedValue` 零计数移动，无隐式深拷贝）；`ContainsManaged` 退役；视图与四特征正交（`[copy v]` 报 `E0225`）。
- `Send` / `Sync` 跨线程拦截保持 L0；`Sync` 三层诊断（编译期持锁分析 → `DeterministicSim` → 运行期等待图）；删 `Async` 标签，由函数种类承载。

### 3.6 语言表面统一四提案（v3.1；语法 S4、语义规则 S5 均已写入规范，编译器语义检查待补）

各提案 §“拍板结论”与修订记录为准：[路径](./docs/plan/archive/dot_path_unification_proposal.md)、[new](./docs/plan/archive/new_expression_proposal.md)、[声明类型可见](./docs/plan/archive/declared_type_visibility_proposal.md)、[drop](./docs/plan/archive/drop_statement_proposal.md)；处置过程见 [`docs/plan/archive/surface_proposals_revision_plan.md`](./docs/plan/archive/surface_proposals_revision_plan.md)。

- **路径**（S4 已落地，规则见 surface/02 §7）：`.` 是唯一分隔符，`::` 删除（门禁 E0110）；名字四类（值绑定 / 值声明 / 类型 / 模块），跨层唯一性（E0316 / E0317；同一 `struct` 的字段名与方法名共享成员命名空间，重名 E0317，R15 D28），resolver 先于 desugar；类型 / 构造位置的未声明裸名同样 E0347，外部类型须成员导入或经已导入模块限定（R15 D29）；`TypePath` 每段可带泛型、首段可为 `Self`（E0318）；错误码哈希串改 `"pkg.mod.E"`；`lock_pair` / `lock_all` 迁 `std.sync`。
- **new**：`new [(选项)] <类型头> <值>`，类型头与类型标注同形，`level` 放选项括号；消费式解壳（`new shared own raw`）；`new` 接管操作数、不隐式 retain；arena 结果类型由 `a` 的类型决定，品牌化结果须标注；`new stack [n]T { fill: v }` 只做运行期长度栈数组；**引用构造器不得直接嵌套**（E0304），**泛型实例化后再检查**（E0305，报在实例化点），派生约束进蓝图摘要与 `--ai-json`。
- **声明处类型可见**：结果类型须在声明行可见（标注或名义构造，泛型须写全实参）；字面量按上下文约束定型，**不设默认类型**；`ConstructExpr` 合并构造文法，删 `[v; N]`。
- **drop**：`drop x` = 提前执行作用域出口动作；钩子不可直接调用；钩子体不得整体消费 / 覆写 `self`，移出字段后不得整体使用 `self`；对无可释放内容的值报错；`h.release()` → `h.invalidate()`；池 `invalidate` 与 `Destroying` 协议（恰好析构一次或确定性报告泄漏）。
- **同步析构公理**：语言中不存在异步析构；`FiberScope` 改为作用域函数 `fiber.scope(fn(mut s) {…}).await?`；`spawn_local` 受控例外（实参限闭包字面量、环境移入子任务帧、捕获 Origin 须在作用域外）；~~持有活跃 `fiber.scope` 调用的帧在调用期间不被运行时搬移~~（2026-10-30 M-S1 所有帧地址恒定，无单独固定特例）；取消时等被 `.await` 的子帧终止后才析构局部。

### 3.7 编译器架构与文法裁定

- 真值源反转：next/00 附录 A EBNF → `ebnf_sync.ts` 生成语法表 / 清单 / 注册表；产生式级 `tier: mvp | vnext`，vnext 构造报 E0109；`syntax/` 可插拔特性模块，特性间禁止互相 import。
- 优先级 14 级（`&&` > `||` > `??` > `|>`）；`match` 臂分隔符 `->`；`W` 码不计退出码。
- **1C 文法（2026-10-25）**：`async` / `static` 为上下文关键字；函数接口类型参数写模式不写名字 `fn(mut T)`；类型实参可写 `T ! E`，类型形参写 `<T, E: Error>`；**表达式位置不写类型实参**（`val v: Vec<i64> = Vec.new()`）；闭包参数仅在直接作实参且形参为已知函数类型时可省类型；不提供后缀 `!`；成员逗号或换行分隔、允许尾逗号；属性名单以 next/09 为单一真值源（`attr-sync` / `attr-check`，未登记 `E0112`）；规范代码块用 ```` ```jenny fragment ```` 标记不可独立解析的片段（审计 D3f 单列）。

### 3.8 Trait、泛型与 `impl` 目标（next/01）

- **不相交特化**（[P-24](./docs/design/specs/proposal/impl_target_patterns_and_disjoint_specialization_proposal.md) 方案 D，2026-11-04）：`impl` 目标是模式，同名成员的目标不得可合一（`E0317`，判定范围是包）；固有方法与 trait 默认方法同名且 `impl` 无方法体时固有方法优先（§10 第 8 项）。
- **关联路径不写类型实参**（§10 第 9 项，2026-11-04）：`W<u8>.mk()`、`W<i32>.K` 不是现行文法（`E0105`）；`W.mk()` 唯一候选按期望类型绑定，多候选按期望类型与返回类型筛选，不唯一报 `E0518`；`W.K` 多候选即 `E0518`。
- **trait `impl` 关联函数走静态路径**（§10 第 11 项，2026-11-04）：`P.mk()`/`W.mk()` 候选含固有与 trait `impl` 提供者（viaDefault 默认体除外，仍 `E0348`）；固有 + trait 同名函数体按 IT-4(d) `E0317`；`impl<T>` trait `impl` 经期望/实参绑定，绑不出 `E0345`。
- **drop 钩子位置**（§10 第 10 项，2026-11-04）：非泛型目标，或目标的每个实参都是互不相同的 `impl` 形参（不要求顺序，`impl<X, Y> Pr<Y, X>` 合法）；否则 `E0517`。
- **钩子与析构序**（2026-11-05 R1-D，R13 落地，验收不通过）：`E0226` 只禁止定义处静态为 `IsView` 的类型写 `drop`。带用户 `drop` 且 `Origin` 非空的临时值在表达式求值出口登记；同一调用内按 §2 第 2 条报 `E0201` / `E0106`，跨调用才报 `E0202`。`while` 条件里的临时值每轮条件后析构。同根写入默认拒绝，经视图字段转手不算命中根。可能含视图的实参，其 `Origin` 的根进入 `Borrowed`。`fn` 接口类型的模式必须完全一致。R3-B、R5-A 的编译器判定另开切片，规范文字已标明待实施。
- **泛型函数名作值**（next/01 §3.4，用户 2026-11-04）：按期望 `fn` 类型绑定类型实参，绑不出或不符报 `E0345`；作值点补齐字典前导。
- **R13 补充裁定与 R15 结构收口**（2026-11-05、2026-11-06）：① 字面量同级字段与枚举载荷按 core/02 §2 第 2 条预约，只收视图 `Origin` 的根；② `fn` 接口类型完全一致（元数、形参类型、模式、返回类型、错误规格，嵌套同样适用；P-22 §4 第 12 项作废）；③ **[`P-25`](./docs/design/specs/proposal/view_conversion_and_dyn_origin_proposal.md) 已拍板（`v2.2`）**：废除 `[N]T → []T`、`Vec<T> → []T`、`String ↔ str` 隐式转换（保留 `literal → str` / `String`），新增 `[N]T.as_slice()`；栈 `dyn` 来源统一为 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$（字面量取 `Static`，其他临时值取 `Temp_stmt`，须先绑定），取代 R13 补充裁定第 2 条的 `viewOnlyRecord` 口径；块出口拦截局部令牌（返回报 `E0207`，其余报 `E0202`）。现行规范在 S2、S3、S5 同批切换；④ 编译器架构：真 Surface / Core 两层，新 Core 节点带 `ty` 与 `coerce`，`Origin` 单一递归，`traitImplMatch` 补查约束（计划 S0、S4、S5）。

## 4. 工作纪律与经验（项目特有，补充 AGENTS.md）

- **编译器的定位（用户 2026-10-25）**：规范稳定前，编译器主要用来检验规范是否存在缺口；新语义规则的编译器检查推迟到规范稳定后另立切片补（表面统一 S5 起执行）。语法切换类改动仍需编译器同步，否则规范示例无法解析。
- **改语言**：提案 → 用户拍板 → 同批落地；拍板前不改现行规范，评审意见按“直接修订 / 待裁定”分开呈报。
- **大迁移**：先建拼写无关基线（`type_terms` / `surface_terms` 导出 + tag；规范正文行内代码不进结构差分，另做围栏外计数盘点对账），旧解析器定位一次性改写，切换后结构差分；`accepted_diffs.json` 条目顺序须与实际差分输出一致，逐条写理由；迁移提交不增删代码块。
- **推演**：L0 改动必须纸面推演；发现缺陷修订后只复推受影响项；结论分“成立 / 需补规则 / 不成立”，不成立即停。
- **总纲与汇总类文字**：每条断言可溯源，“已落锤 / 建议 / 待拍板”口吻须与来源一致。
- **检查器首跑全绿**：先用反例确认它确实在检查，再信任正例结果。
- **类型检查**（2026-10-28 起）：`compiler/` 开发依赖 `typescript` 5.9.2、`@types/node` 24.19.2（`package-lock.json` 锁定，`node_modules/` 不入库）；`tsconfig.json` 开 `strict`、`erasableSyntaxOnly`（保证 Node 可直接剥类型运行），排除两个已归档迁移脚本；回测 E19 要求 0 错误。新增 `.ts` 代码须过类型检查。
- **删除或替换机制前先清点它承担的全部职责**（2026-10-25 gc 根枚举推演教训）：v2.0 “零裸指针驻留铁律”同时承担防搬迁与保可达，重写时只按“地址恒定”论证可删，保可达职责随之丢失（GC-R1 🔴）。每项职责都要在新设计中找到承接，或明确放弃。
- **反向确认时不要用 `git checkout <文件>` 还原临时篡改**：会把未提交的新改动一起冲掉；先备份再改、用备份恢复。
- **新关键字**优先做成上下文关键字，避免误伤值命名空间。
- **工具细节**：Write / Edit 前必须先用 Read 读过该文件（Bash `cat` 不算）；仓库内 Markdown 一律相对链接。
- **提交**：按 [`docs/rules/git_commit.md`](./docs/rules/git_commit.md)；feat 之后单独 `docs:` 落地日志；`docs(compiler)` / `docs(agents)` 单独提交。

## 5. 环境与常用命令

- **语言与工具链命名**：Spinning Jenny / Jenny；`.jni` 文学化蓝图（Markdown + `jenny_decl` / `jenny_test` 围栏），`.jn` 实现；包管理 `spindle`（`Tapestry.toml` / `Tapestry.lock`）；编译期元编程 `@spin`；协程 `Fiber`。
- **主机**：Windows，仓库 `f:\projects\jenny`（分支 `develop`），i7-13700H / 32GB / RTX 3050 4GB；工具 `C:\Tools\LLVM\bin\clang.exe`、MSYS2 gcc、Python 3.11 + uv、Ollama（`qwen2.5-coder:3b`）、Node v24。
- **远程会话机**：Linux，仓库 `/home/ubuntu/workspace/jenny`。Node 由 nvm 管理（2026-10-28）：默认 v26.12.1（自带 npm 11.20.0；v24.22.1 LTS 亦已装，可 `nvm use 24.22.1` 对照）；`~/.bashrc` 已把 nvm 加载移到“非交互即 return”保护之前（2026-10-28），新会话的命令直接拿到 v26.12.1；若 `node --version` 仍为系统 v18（会话启动早于该修改，Claude Code 只在会话启动时快照 shell 环境），命令前加 `source ~/.nvm/nvm.sh`。在 `compiler/` 下：装依赖 `npm ci`，类型检查 `npm run typecheck`，回测 `node tools/regress.ts`。v26.13.0 的官方 `SHASUMS256.txt` 返回 404，nvm 校验失败未装，待官方补齐后再升级。
- **验证命令**（`cd compiler`）：
  - `$N src/jenny.ts grammar-sync` / `grammar-check`；`$N src/jenny.ts diag-sync` / `diag-check`；
  - 测试套件：`$N tests/{c1_gate,grammar,lexer,naming,parser,sema,diagnostics,surface}/run_tests.ts`；
  - seed_10：对 `benchmarks/seed_10/` 下每个 `.jn` / `.jni` 跑 `$N src/jenny.ts check <file>`（20/20）；
  - 规范审计：`$N tools/spec_audit.ts`（D1–D5）；
  - K0 公理语料：`$N tools/k0_axiom_examples.ts`（35 号，run 模式须全过）；
  - **回测**：`$N tools/regress.ts` 一条命令跑以上全部（E1–E15），`--catalog` 校验[回测清单](./docs/design/specs/tests/regression_catalog.md)覆盖；改规范按清单 §2 反查回测（AGENTS.md §3.3 第 4、5 条）。

## 6. 里程碑索引（一行一条；细节见所链日志）

- **阶段 2 · S2.1 + S2.1b 检查器默认拒绝**（2026-11-10 完成，S2.1 与 S2.1b 一起验收）：[S2.1b 计划](./docs/plan/archive/s2_1b_checker_fail_closed_plan.md)（§8 过程记录）、[阶段复验](./docs/tests/2026-11-10_s2_1b_stage_recheck.md)、[§1 原文](./docs/memo/memory_archive_2026-11-10.md)。
- **阶段 2 · S2.0 规范前置**（2026-11-02）：[`日志`](./docs/log/2026-11-02_s2_0_spec_prelude.md)、[`验收报告`](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)。
- **阶段 2 · S2.1 栈动态分配**（2026-11-02，首轮验收不通过，修复后复验仍不通过，检查器问题并入 P-22 / S2.1b）：[`计划`](./docs/plan/archive/s2_1_stack_dynamic_alloc_plan.md)、[`日志`](./docs/log/2026-11-02_s2_1_stack_dynamic_alloc.md)、[`测试记录`](./docs/tests/2026-11-02_s2_1_stack_dynamic_alloc_tests.md)、[`验收报告`](./docs/tests/2026-11-02_s2_1_acceptance.md)。
- **阶段 2 · S2.0 批次 2A 独立验收通过（2026-11-02，[验收报告](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)）**：[验收报告](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)、[补充评审裁定](./docs/tests/2026-11-02_stage2_proposals_review.md)
- **回归门禁提速已验收（2026-11-03，工具切片，不改语言规则）**：[计划](./docs/plan/archive/regress_perf_plan.md)、[日志](./docs/log/2026-11-03_regress_perf.md)
- **阶段 1 · S1.6 收尾修复（2026-11-02，独立复验通过，[验收报告](./docs/tests/2026-11-02_s1_6_independent_acceptance.md)，Stage 1 准出，解除 S2.1 阻塞）**：[验收报告](./docs/tests/2026-11-02_s1_6_independent_acceptance.md)、[计划](./docs/plan/archive/s1_6_stage1_closure_plan.md)
- **更早的 §1 原文**（2026-11-03 归档）：[`memory_archive_2026-11-03.md`](./docs/memo/memory_archive_2026-11-03.md)
- **2026-11-06 归档**（§1 的 vNext、S2.1b、S2.1、next/ 规划原文；§3 R14/R15 原文；§6 阶段 2 之前的里程碑）：[`memory_archive_2026-11-06.md`](./docs/memo/memory_archive_2026-11-06.md)
- **2026-11-09 归档**（§1 的 R15 S0～S5 逐段交接与验收过程原文）：[`memory_archive_2026-11-09.md`](./docs/memo/memory_archive_2026-11-09.md)
