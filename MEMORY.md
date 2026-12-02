# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-12-02
> **维护规则**：只记**当前有效**的结论、工作纪律与环境；完成的里程碑在 §6 压成一行（细节在 `docs/log/`）；被取代的裁定和过程记录移入 [`docs/memo/`](./docs/memo/)（各次归档登记在 [`docs/memo/README.md`](./docs/memo/README.md)）。语言规则以规范卷与提案“拍板结论”为准，本文件只做索引和提要，二者冲突时以规范为准并修正本文件。
> **体积上限和归档方法**：[`docs/rules/archive_sop.md`](./docs/rules/archive_sop.md)。

---

## 1. 当前状态

- **主线基线（`develop`）**：Wave 0（2026-11-22）、Wave 1（2026-11-28 出口，[核对报告](./docs/tests/2026-11-28_wave1_exit_check.md)）均已完成；Wave 2 已合入 `S2.4` 三单（`gc` 门禁与静态规则、`gc_policy`、`jrt` 托管堆，退役 `T15`）、`S2.5`（`KA` / `KB` 守卫，退役 `T16`）、`D298`、`D301`、`next00` 矩阵同步（`formal_lags` 清零），以及 Phase 1.0 `std` 清障两单（`D290` + `D320`、`D321`～`D323`，2026-11-29）、`D324`、形式化 `B2` 与 `S2.6` 结构设计卡（2026-11-30）。此前状态与过程原文见 [memo 归档](./docs/memo/memory_archive_2026-11-30.md)。
- **下一步主线**：按 [S2 收官计划](./docs/plan/s2_closure_execution_plan.md) 推进 Wave 2 余下两步。`S2.6` 共用降级层 `backend/lower/`：形式化 `B2` 与[结构设计卡 v3](./docs/plan/s2_6_lower_layer_design.md) 已于 2026-11-30 合入；用户同日确认四单拆分 `S2.6-1` → `S2.6-2a` ∥ `S2.6-2b` → `S2.6-3`；`S2.6-1`、`S2.7` 前置形式化 `B3`、`S2.6-2a`（`c3e9ae54`）、`S2.6-2b`（`0d23b7bf`，同单根治 `D329`）与收尾单 `S2.6-3`（`39ddb031`：`gen.ts` / `run.ts` 全量接入、退役 `T18`、根治 `D330`、`GC_AUDIT_*` 分类、审计默认翻转 `"normal"`）均已于 2026-12-01 验收合入本地 `develop`，**`S2.6` 完成**。`S2.7`（用户 2026-12-01 确认拆两单串行、均带第 0 步）：[`S2.7-1`](./docs/handoff/T-20261201-s2-7-1-fallback-trace.md) 后备追踪与两遍清扫（同批落地 `G-48`）已验收合入 `develop`（`97e1b321`）；[`S2.7-2`](./docs/handoff/T-20261201-s2-7-2-domain-end.md) 同步域结束第 2～7 步、`rc_only` 第 5 步查环、`K7` 16 向量全量回放、退役 `T17` 与关闭 `D333`（用户决策 `Q1` 选 A）已于 2026-12-02 验收合入 `develop`（`8c52f119`），**`S2.7` 完成，Wave 2 编码线收官**。下一步（2026-12-02 起草，待用户审阅附 1 后推送开跑）：① [`D332` 收口单](./docs/handoff/T-20261202-d332-release-abort.md)（用户同日裁定统一为“二次故障立即升格中止”）∥ [`S2.8-0` 盘点单](./docs/handoff/T-20261202-s2-8-0-inventory.md)（纯文档，五条硬判据逐卷盘点与拆单方案）；② `D332` 合入后由 `claude-acceptance` 做 [Wave 2 出口核对](./docs/handoff/T-20261202-wave2-exit-check.md)（门槛见收官计划 §5.1）；③ 用户确认 `S2.8` 拆单方案后起草各实施单（next/04、05、07 复审升格，解锁 C99 后端）；④ **推导引擎重构切片 C（`D41` 局部双向约束求解器，不改语义）** 2026-12-02 由 Wave 1 尾部转入主线，[结构设计卡单](./docs/handoff/T-20261202-slice-c-solver-design.md) 与 ①并行，实施须在 `C99-0` 开工前合入，窗口按 `S2.8-0` 盘点结果定。轨 B `A1` 改 `jrt.ts`，排在 `D332` 合入之后。
- **可并行与待定**：`G-46`、`G-47` 待用户裁定；[`T-20261112-dropeff-inference`](./docs/handoff/T-20261112-dropeff-inference.md)（`D133`）待指派，建议在 `std` 大量用 `drop` 前落地；next/03 §6.4 与 runtime/04 §3.2 的清扫措辞冲突已登记 `G-48`，用户 2026-12-01 选 A（以 next/03 为准：两遍清扫、按对象提交时置 `DEAD`），随 `S2.7-1` 改写 runtime/04。2026-11-30 编排器改进 9 单（回执防护、回归提速、预检前对齐、分步计时、E16x 编译缓存、`skip_regress`、返工沿用回归结果、`tickets` 解析、测试环境隔离）待 `claude-acceptance` 独立验收。
- **待办总表**：[`docs/plan/todo.md`](./docs/plan/todo.md)，待执行的计划都记在这里，完成一项勾选一项。
- **AI 编码、`std_factory` 与 `std` 第一阶段任务线（[`todo.md`](./docs/plan/todo.md) §4，独立并行线）**：[训练总计划](./docs/plan/2026-11-28_ai_model_training_master_plan.md)、[编排器 `std_factory` 扩展计划](./docs/plan/2026-11-28_orchestrator_std_extension_plan.md) 定稿 v3，[`std` 轻量测试与 `jrt` 分析器方案](./docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) 升级至定稿 `v3`（`9dd5e62f`，在 `c8325fe1` `v2` 基础上增补 `Q5` 空间效率与内存局部性二维评分，消解 `handle`/指针链式盲区）；[`std` 第一阶段计划](./docs/plan/2026-11-28_phase1_std_construction_plan.md) 升级至 `v4` 并配套 [`std` 模块拆分与全接口规划清单](./docs/plan/2026-12-01_std_modules_and_interfaces_plan.md)（`9dd5e62f`，冻结 16 模块、Wave 1A 25 个子文件单元的全线 `isize` 接口契约）；Phase 1.0 清障与 `D324`、轨 A `Orch-Std-1`～`3`（`0be74867`、`a1807237`、`7bab9a9b`、`8ab80bdd`）均已独立验收合入 `develop`，`std_factory` 生产线就绪；标准库四层架构提案 [`P-36`](./docs/design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md)（`411788d3`，联动 [`BG1`～`BG7`](./docs/ledger/builtin_gaps.md) / [`BI1`](./docs/ledger/builtin_inherent_impl.md)）与编译器内建查询/审计/增量缓存架构 [`compiler_query_and_audit_design.md`](./docs/design/tools/compiler_query_and_audit_design.md)（`5f5b832a`）待评审。**开工前按 `Phase 1.1` 先清障后量产**：① 评审拍板 `P-36`/`BI1` + 接口清单 + 内建补缺微提案 `P-37`（纯文档零冲突）；② 与主线 `S2.7` 错峰推进 `Std-Prep-DropEff`（`D133`）与 `Builtin-Prep-1/2/3`（`BG1`～`BG6` + `D170`）并同步刷新 `jenny-coding` Skill；③ 推进轨 B `A1`（[`B-20261201-jrt-profiler-a1`](./docs/orchestrator/batches/B-20261201-jrt-profiler-a1/plan.md)，已同步 `v3` 二维评分，与 `S2.7` 错峰改 `jrt.ts`）→ `A2` → `B`（`std_test.ts`）；④ 清障收口后跑 `Orch-Std-4` Pilot，再开 Wave 1A 六批次。
- **台账**：统一收口在 [`docs/ledger/`](./docs/ledger/README.md)（编译器现行 [`compiler.md`](./docs/ledger/compiler.md)，已关闭条目移到 [`compiler_archive.md`](./docs/ledger/compiler_archive.md)，AI 编码摩擦 [`ai_friction.md`](./docs/ledger/ai_friction.md)，内建底座缺口 [`builtin_gaps.md`](./docs/ledger/builtin_gaps.md)，内建外部固有 `impl` 评估 [`builtin_inherent_impl.md`](./docs/ledger/builtin_inherent_impl.md)）。在用临时措施已清零（`T17` 随 `S2.7-2`、`T18` 随 `S2.6-3` 退役，均已验收）；`D333` 已随 `S2.7-2` 根本修复并验收；`D332` 已裁定待修（收口单 `T-20261202-d332-release-abort`），`D334` 开放待排期。开放项排期以 todo §5 为准；todo 未列的：`D218`、`D223`、`D229`、`D230` 待排期，`D228` 待裁定，`D143` 排在 C99 后端开工前，`D76` 另案，`D46` 暂缓，`D41` 余量随切片 C（推导引擎重构，`C99-0` 前）根治。
- **多 Agent 编排工具链（顶层 `tools/`）**：[`preflight.ts`](./tools/preflight.ts)、[`tickets.ts`](./tools/tickets.ts)、[`orchestrator.ts`](./tools/orchestrator.ts)（V1.1.1，[设计](./docs/design/tools/agent_orchestrator_design.md)）已投入使用，支持默认后台运行、`watch` 看门狗、无参数 `status`（逐步骤进度）、合写模型/推理强度（如 `gemini-4-neon-high` / `opus-high`）、Native Token/费用去重、两段式人话 `plan.md` 与飞书精简通知。
- **vNext 存储域成熟化**（[计划](./docs/plan/vnext_domain_maturation_plan.md)）：阶段 1、2b、3 主体已执行，**独立验收未通过**；2a 待实测与 D-b 原型；D-2 暂缓（next/03 附录 D），GC-R6 / IR-B2 待拍板。下一步 next/02–05 全卷复审；完成前 next/04、05、07 不升现行，不推进阶段 4/5。
- **路线与总计划**：[`ROADMAP.md`](./ROADMAP.md)（`v0.2` 同步规范 + `S2` + 第一版 C99 后端与 `libjenny_rt v1` → `v0.3` 第一版 `std` → `v0.4` 多线程与异步 → `v1.0` 自举）；[全局实施计划](./docs/plan/next_full_implementation_plan.md)（已按新路线图重写，旧版与历史切片计划均已归档至 `docs/plan/archive/`）。暂缓：`README.md`、N3 实测、`public/`。
- **其他未决**：P-30 `v2`；规范一致性审计第 2 批其余项与第 3–5 批（[审计报告](./docs/tests/2026-10-24_spec_consistency_audit.md) §4.1）；next/04 🔬 17 条、next/05 附录 A、next/06 / next/07 待评审推演；GC vNext 三阶段验证未排期（[计划](./docs/plan/backlog/gc_redesign_validation_plan.md)）。
- **`formal` 验证线**：主线派生预言机与高风险协议前置验证线（`E42` + 按触点 `X1`–`X6`，[`tools/formal_check.ts`](./tools/formal_check.ts)，`preflight` 第 9 项）；2026-11-27 Q6 由原“独立验证线，非主线门禁”升格，权威设计见 [`formal_pipeline_integration_design.md`](./docs/design/tools/formal_pipeline_integration_design.md)。① `regress` 的 `E42` 常驻比对冻结向量 `formal/vectors/*.json` 与编译器，全环境纯 Node 运行；② 改 `formal/` 时 `preflight` 第 9 项按触点跑 `formal_check.ts`（Lean 轨 `X1`–`X5` 需 `lake`，TLA+ 轨 `X6` 需 TLC 原生或 JVM 后端，缺工具失败关闭），`pre-commit` 钩子只跑秒级 `--mode static` 并拒绝单独手改向量；③ 向量是派生预言机、不是真值源，`E42` 变红按设计 §3.3 三向分诊（编译器错 / `formal` 滞后 / 规范歧义请用户裁定）；`formal_lags` 登记在 [`docs/ledger/formal.md`](./docs/ledger/formal.md)（`FMxx`），波次出口须清零或逐条经用户批准延期（[`acceptance_sop.md`](./docs/rules/acceptance_sop.md) §7）。**新任务走顶层 `docs/handoff/`、`docs/log/tasks/`、`docs/tests/`、`docs/ledger/`；`formal/docs/` 只读存档**（旧 `F4`/`F5` 全栈 Lean 方案已停止）。

## 2. 总体取舍与规范体系

- **路线**：v2.0 规范经六步推演确认 100 项缺陷（🔴24 / 🟠46 / 🟡30）后整体归档冻结（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），转向 MVP 重写：规范按 L0 安全公理 / L1 语义表面 / L2 性能主张三层冻结，“编译期尽力证明 + 运行期检测 + 诊断修正”两阶段迭代（[`docs/plan/archive/mvp_minimal_verifiable_plan.md`](./docs/plan/archive/mvp_minimal_verifiable_plan.md)）。
- **规范**：单一入口 [`docs/design/specs/README.md`](./docs/design/specs/README.md)（2026-10-25 目录重组 V2：拆除 `mvp/` 目录，MVP 只保留为总索引中的“MVP 范围索引”与节级【MVP】标注）；卷组 `core/`（L0）、`surface/`（L1）、`next/`（扩展卷组），卷号沿用；**目录不代表成熟度**，以卷首“成熟度”行为准（现行 = 实现依据；候选 / 草案 = 评审对象）；推演报告与缺陷台账在 `docs/design/specs/tests/`。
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
- **P-35 废除 Arena 品牌系统（2026-11-24 拍板，Q1～Q14 全部按推荐，`S2.3` 已落地）**：上条中品牌（`BumpArena<'a>`、品牌参数、虚假品牌 `E0321` 等）相关表述已失效，以 [P-35](./docs/design/specs/proposal/brandless_arena_and_safe_direct_access_proposal.md) 与 next/04 现行文本为准；`@safe` 放行 `E0329` 改为运行期校验直访；只读借用登记 `active_reads` 并持 `KR`；默认轨借用冲突返回 `ArenaError.Borrowed`。P-34 撤回，`S2.3-1c` 取消。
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
- **声明处类型可见**：结果类型须在声明行可见（标注或名义构造，泛型须写全实参）；字面量按上下文约束定型，约束求解后仍无约束的数值字面量取自然型 `i64` / `f64`（`G-41`，用户 2026-11-26 裁定，core/01 §1.1）；`ConstructExpr` 合并构造文法，删 `[v; N]`。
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
- **内建蓝图真值源（P-31，2026-11-19 拍板并已落地）**：`library/builtin/*.jni` 为唯一手改源，经 `builtin-sync` / `builtin-check` 生成冻结 AST `builtins_ast.gen.ts` 与 `builtins.gen.ts`；用户代码不开放超 trait（仅内建 `Ord: Eq`），组合约束写 `+`；内建算符函数在 `.jni` 中省略函数名且不可按名调用。
- **Trait 约束别名（P-32，2026-11-19 拍板并已落地）**：支持 `type EH = Eq + Hash`、约束位与别名混写 `A | B + Tr` 及单成员别名；所有约束展开统一经单一入口 `sema/bound_alias.ts`（`E40` 守卫零未登记绕过）。

## 4. 工作纪律与经验（项目特有，补充 AGENTS.md）

- **改语言**：提案 → 用户拍板 → 同批落地；拍板前不改现行规范，评审意见按“直接修订 / 待裁定”分开呈报。
- **大迁移**：先建拼写无关基线（`type_terms` / `surface_terms` 导出 + tag；规范正文行内代码不进结构差分，另做围栏外计数盘点对账），旧解析器定位一次性改写，切换后结构差分；`accepted_diffs.json` 条目顺序须与实际差分输出一致，逐条写理由；迁移提交不增删代码块。
- **推演**：L0 改动必须纸面推演；发现缺陷修订后只复推受影响项；结论分“成立 / 需补规则 / 不成立”，不成立即停。
- **总纲与汇总类文字**：每条断言可溯源，“已落锤 / 建议 / 待拍板”口吻须与来源一致。
- **检查器首跑全绿**：先用反例确认它确实在检查，再信任正例结果。
- **类型检查**（2026-10-28 起）：`compiler/` 开发依赖 `typescript` 5.9.2、`@types/node` 24.19.2（`package-lock.json` 锁定，`node_modules/` 不入库）；`tsconfig.json` 开 `strict`、`erasableSyntaxOnly`（保证 Node 可直接剥类型运行），排除两个已归档迁移脚本；回测 E19 要求 0 错误。新增 `.ts` 代码须过类型检查。
- **删除或替换机制前先清点它承担的全部职责**（2026-10-25 gc 根枚举推演教训）：v2.0 “零裸指针驻留铁律”同时承担防搬迁与保可达，重写时只按“地址恒定”论证可删，保可达职责随之丢失（GC-R1 🔴）。每项职责都要在新设计中找到承接，或明确放弃。
- **新关键字**优先做成上下文关键字，避免误伤值命名空间。
- **工具细节**：Write / Edit 前必须先用 Read 读过该文件（Bash `cat` 不算）；仓库内 Markdown 一律相对链接。
- **提交**：按 [`docs/rules/git_commit.md`](./docs/rules/git_commit.md)；feat 之后单独 `docs:` 落地日志；`docs(compiler)` / `docs(agents)` 单独提交。

## 5. 环境与常用命令

- **语言与工具链命名**：Spinning Jenny / Jenny；`.jni` 文学化蓝图（Markdown + `jenny_decl` / `jenny_test` 围栏），`.jn` 实现；包管理 `spindle`（`Tapestry.toml` / `Tapestry.lock`）；编译期元编程 `@spin`；协程 `Fiber`。
- **主机**：Windows，仓库 `f:\projects\jenny`（分支 `develop`），i7-13700H / 32GB / RTX 3050 4GB；工具 `C:\Tools\LLVM\bin\clang.exe`、MSYS2 gcc、Python 3.11 + uv、Ollama（`qwen2.5-coder:3b`）、Node v24。
- **远程会话机**：Linux，仓库 `/home/ubuntu/workspace/jenny`。Node 由 nvm 管理（2026-10-28）：默认 v26.12.1（自带 npm 11.20.0；v24.22.1 LTS 亦已装，可 `nvm use 24.22.1` 对照）；`~/.bashrc` 已把 nvm 加载移到“非交互即 return”保护之前（2026-10-28），新会话的命令直接拿到 v26.12.1；若 `node --version` 仍为系统 v18（会话启动早于该修改，Claude Code 只在会话启动时快照 shell 环境），命令前加 `source ~/.nvm/nvm.sh`。在 `compiler/` 下：装依赖 `npm ci`，类型检查 `npm run typecheck`，回测 `node tools/regress.ts`。v26.13.0 的官方 `SHASUMS256.txt` 返回 404，nvm 校验失败未装，待官方补齐后再升级。
- **验证命令**（`cd compiler`）：
  - 四大真值源：`node src/jenny.ts {grammar,diag,attr,builtin}-{sync,check}`；
  - 回归门禁：`node tools/regress.ts`（44 项，含 E37 状态守卫、E40 约束展开入口守卫、E42 `formal` 预言机、E43 降级层与运行时导入方向守卫、E44 共用降级层单测；`--catalog` 校验[回测清单](./docs/design/specs/tests/regression_catalog.md)覆盖；验收用 `--full`，合入前用 `--full --with-cli`）；
  - 影响面与模糊测试：`node tools/impact_scan.ts <基准树> <当前树>`、`node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`（种子登记见 `docs/tests/fuzz_seeds.json`）。
- **流程与编排工具**（仓库根）：`npm --prefix tools run typecheck`、`node tools/preflight.ts --task <ID> --base origin/develop`、`node tools/tickets.ts status --active-only`、`node tools/orchestrator.ts {status,validate,run,decide,retry,abort,watch}`。

## 6. 里程碑索引（一行一条；细节见所链日志）

- **阶段 2 · Wave 1 出口**（2026-11-22～2026-11-28：`S2.3` Arena 与 P-35 落地、wave1b 健全性清障、`P-26`、`P-29`、`G-41`、配对比较收口、尾部加固，在用 `Txx` 清零）：[核对报告](./docs/tests/2026-11-28_wave1_exit_check.md)、[S2 收官计划](./docs/plan/s2_closure_execution_plan.md)、[§1 原文](./docs/memo/memory_archive_2026-11-30.md)。
- **阶段 2 · Wave 0**（2026-11-22：`D72` + `D226`、P-33 与 `D231`、`D233`、P-07 §3.3 修订）：[S2 收官计划](./docs/plan/s2_closure_execution_plan.md) §3.3。
- **工具链 · 异构编排器 V1→V1.1.1、台账独立目录与 `D209` 收口**（2026-11-21～2026-11-22，全部合入 `develop`）：顶层 `tools/` 流程与编排器落地（[设计](./docs/design/tools/agent_orchestrator_design.md)、[V1.1 复核](./docs/tests/2026-11-22_orchestrator_v1_1_acceptance_rework.md)）、台账迁入 [`docs/ledger/`](./docs/ledger/README.md)、`D209` + `fuzz.ts` R5b 守卫经 V1.1 端到端验收合入（`56b562e4`，[验收](./docs/tests/2026-11-22_d209_v11_acceptance_rework.md)）。
- **阶段 2 · `D222` + `D224` 与 `P32-1` Trait 约束别名**（2026-11-20，均已验收合入 `develop`）：[`D222/D224` 验收](./docs/tests/2026-11-20_d222_d224_acceptance.md)、[`P32-1` 验收](./docs/tests/2026-11-20_p32_1_acceptance.md)、[§1 原文](./docs/memo/memory_archive_2026-11-22.md)。
- **阶段 2 · P-31 内建底座 `P31-1` / `P31-2`**（2026-11-19～2026-11-20，均已验收合入 `develop`，退役 `T11`）：[`P31-1` 验收](./docs/tests/2026-11-19_p31_1_acceptance.md)、[`P31-2` 验收](./docs/tests/2026-11-19_p31_2_acceptance.md)、[§1 原文](./docs/memo/memory_archive_2026-11-22.md)。
- **阶段 2 · `fix-1118` 检查器与配对一致性收口**（2026-11-18～2026-11-19，两次合回 `develop` `bb0553e6`；含 `decl_check` 18 模块拆分、U1、`D193`、`D207`、`D208`/`D210`/`D212`、`D214`、`D217` 等）：[`D217` 验收](./docs/tests/2026-11-19_d217_acceptance.md)、[§1 原文](./docs/memo/memory_archive_2026-11-22.md)。
- **阶段 2 · S2.2 句柄与运行期借用**（2026-11-17 带已知项准出，快进合入 `develop` `0c919c58`；S2.2-0～S2.2-4 与两张准出修复单）：[S2.2 计划](./docs/plan/archive/s2_2_handle_runtime_borrow_plan.md)、[S2.2-4 验收](./docs/tests/2026-11-17_s2_2_4_acceptance.md)、[准出修复 2 验收](./docs/tests/2026-11-17_s2_2_exit_fixes_2_acceptance.md)、[§1 原文](./docs/memo/memory_archive_2026-11-19.md)。
- **阶段 2 · S2.1c 复盘落盘 T1～T8**（2026-11-12 全部验收，合回 `develop` `e5bdd5d`）：[落盘计划](./docs/plan/archive/s2_1c_retro_landing_plan.md)、[§1 原文](./docs/memo/memory_archive_2026-11-19.md)。
- **阶段 2 · S2.1 + S2.1b 检查器默认拒绝**（2026-11-10 完成，S2.1 与 S2.1b 一起验收）：[S2.1b 计划](./docs/plan/archive/s2_1b_checker_fail_closed_plan.md)（§8 过程记录）、[阶段复验](./docs/tests/2026-11-10_s2_1b_stage_recheck.md)、[§1 原文](./docs/memo/memory_archive_2026-11-10.md)。
- **阶段 2 · S2.0 规范前置**（2026-11-02）：[`日志`](./docs/log/2026-11-02_s2_0_spec_prelude.md)、[`验收报告`](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)。
- **阶段 2 · S2.1 栈动态分配**（2026-11-02，首轮验收不通过，修复后复验仍不通过，检查器问题并入 P-22 / S2.1b）：[`计划`](./docs/plan/archive/s2_1_stack_dynamic_alloc_plan.md)、[`日志`](./docs/log/2026-11-02_s2_1_stack_dynamic_alloc.md)、[`测试记录`](./docs/tests/2026-11-02_s2_1_stack_dynamic_alloc_tests.md)、[`验收报告`](./docs/tests/2026-11-02_s2_1_acceptance.md)。
- **阶段 2 · S2.0 批次 2A 独立验收通过（2026-11-02，[验收报告](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)）**：[验收报告](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)、[补充评审裁定](./docs/tests/2026-11-02_stage2_proposals_review.md)
- **回归门禁提速已验收（2026-11-03，工具切片，不改语言规则）**：[计划](./docs/plan/archive/regress_perf_plan.md)、[日志](./docs/log/2026-11-03_regress_perf.md)
- **阶段 1 · S1.6 收尾修复（2026-11-02，独立复验通过，[验收报告](./docs/tests/2026-11-02_s1_6_independent_acceptance.md)，Stage 1 准出，解除 S2.1 阻塞）**：[验收报告](./docs/tests/2026-11-02_s1_6_independent_acceptance.md)、[计划](./docs/plan/archive/s1_6_stage1_closure_plan.md)
- **更早的 §1 原文**（2026-11-03 归档）：[`memory_archive_2026-11-03.md`](./docs/memo/memory_archive_2026-11-03.md)
- **2026-11-06 归档**（§1 的 vNext、S2.1b、S2.1、next/ 规划原文；§3 R14/R15 原文；§6 阶段 2 之前的里程碑）：[`memory_archive_2026-11-06.md`](./docs/memo/memory_archive_2026-11-06.md)
- **2026-11-09 归档**（§1 的 R15 S0～S5 逐段交接与验收过程原文）：[`memory_archive_2026-11-09.md`](./docs/memo/memory_archive_2026-11-09.md)
- **2026-11-19 归档**（§1 全文：S2.1c、S2.2、P-28 / `heap T` 缺陷、分支 `fix-1118` 截至检查器小项合单的过程原文）：[`memory_archive_2026-11-19.md`](./docs/memo/memory_archive_2026-11-19.md)
- **2026-11-22 归档**（§1 已完成过程原文：`fix-1118` 二次合入、P-31 `P31-1`/`P31-2`、`D222`+`D224`、`P32-1` 与 P-31/P-32 拍板过程）：[`memory_archive_2026-11-22.md`](./docs/memo/memory_archive_2026-11-22.md)
- **2026-11-30 归档**（§1 全文：Wave 0 / Wave 1 收官、Wave 2 `S2.4`～`S2.5`、`std` 清障两单截至 2026-11-29 的状态与开工顺序原文）：[`memory_archive_2026-11-30.md`](./docs/memo/memory_archive_2026-11-30.md)
