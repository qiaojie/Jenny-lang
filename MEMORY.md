# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-11-06
> **维护规则**：只记**当前有效**的结论、工作纪律与环境；完成的里程碑在 §6 压成一行（细节在 `docs/log/`）；被取代的裁定和过程记录移入 [`docs/memo/`](./docs/memo/)（2026-10-25 之前的完整原文见 [`docs/memo/memory_archive_2026-10-25.md`](./docs/memo/memory_archive_2026-10-25.md)）。语言规则以规范卷与提案“拍板结论”为准，本文件只做索引和提要，二者冲突时以规范为准并修正本文件。
> **体积上限和归档方法**：[`docs/rules/archive_sop.md`](./docs/rules/archive_sop.md)。

---

## 1. 当前状态

- **路线**：v2.0 规范经六步推演确认 100 项缺陷（🔴24 / 🟠46 / 🟡30）后整体归档冻结（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），转向 MVP 重写：规范按 L0 安全公理 / L1 语义表面 / L2 性能主张三层冻结，“编译期尽力证明 + 运行期检测 + 诊断修正”两阶段迭代（[`docs/plan/mvp_minimal_verifiable_plan.md`](./docs/plan/mvp_minimal_verifiable_plan.md)）。
- **规范**：单一入口 [`docs/design/specs/README.md`](./docs/design/specs/README.md)（2026-10-25 目录重组 V2：拆除 `mvp/` 目录，MVP 只保留为总索引中的“MVP 范围索引”与节级【MVP】标注）；卷组 `core/`（L0）、`surface/`（L1）、`next/`（扩展卷组），卷号沿用；**目录不代表成熟度**，以卷首“成熟度”行为准（现行 = 实现依据；候选 / 草案 = 评审对象）；推演报告与缺陷台账在 `docs/design/specs/tests/`。
- **编译器**（[`docs/plan/compiler_rearchitecture_plan.md`](./docs/plan/compiler_rearchitecture_plan.md)）：C1 前端、C2 语义底座（M1）已准出，C2.5 评审修复完成；**C3（M2）已准出（2026-10-28，含独立复验）**，后端拆为 C3b / M2b；C4、C5 未开工（挂账 M8/M9 配对键、泛型字段实参替换等）。
- **进行中：vNext 存储域成熟化**（[`docs/plan/vnext_domain_maturation_plan.md`](./docs/plan/vnext_domain_maturation_plan.md)，用户 2026-10-25 确认）：阶段 0 基本完成；阶段 1、2b、3 的裁定与文档主体已执行，但**独立验收未通过**；2a 的语义与首版路线已于 2026-10-26 裁定落地（见下条），实测与 D-b 原型待做。2026-10-25 [独立评审](./docs/tests/2026-10-25_vnext_maturation_stage_report.independent_review.md) 由[处置计划](./docs/plan/archive/stage_report_review_followup.md)承接（台账 §A.15–§A.16，日志 [`docs/log/2026-10-26_stage_review_followup.md`](./docs/log/2026-10-26_stage_review_followup.md)）：无需拍板项与 2026-10-26 拍板的裁定均已落地（`e8ce4da`，15 号推演 0 🔴）——`Fiber` 按闭包谓词两分（有借用实参不得进非结构化投递）、`async fn` 不得返回搬入帧形参的视图、句柄表销毁遇存活 guard 即 abort、arena 返回视图须映射到直接形参的域（`E0328`）、读者计数上限 abort、`type_id` 链接期唯一且阶段 4 前动态库不共享句柄表、sim 接纳点检查、ErrorTrace 按到达定义、`mut` 写回时序。**D-2（GC 终结期同轮白对象可见性）用户暂缓**，问题与候选 A / B 记在 next/03 附录 D；GC-R6 / IR-B2 待拍板。**下一步：next/02–05 全卷复审**；完成前 next/04、05、07 不升现行，不推进阶段 4/5。
- **进行中：阶段 2 · S2.1b 检查器默认拒绝**（[计划](./docs/plan/s2_1b_checker_fail_closed_plan.md)、[修复计划](./docs/plan/s2_1b_r6_fix_plan.md)、[验收报告](./docs/tests/2026-11-03_s2_1b_3_acceptance.md)）：b-0、b-1、b-2 已完成。**b-3 六次复验不通过（报告 §12）；R7-B1（`for` 循环体尾表达式）已修复并验收通过（§13）；R7-B2（字典传递）验收不通过（§15）；R8 返工验收不通过（§16：2 Blocker / 5 Major / 4 Minor，含 `DOUBLE_DROP` 回退）；R9、R10、R11、R12 返工验收不通过（§17～§20；R12：7 Blocker / 3 Major / 3 Minor，R1-D 的闭合规则只覆盖矩阵写法；用户已确认结构方案，R13 实施指令已写入交接）**。2026-11-05 用户已拍板 [R1～R10 裁定](./docs/tests/2026-11-04_s2_1b_3_rulings_needed.md)（R1 选 D 收窄 `E0226` 至定义处静态视图类型 + 封死同根跨字段自引用 + 带钩子的语句临时值算活跃借用，类 `FlowImpl` 派生约束摘要留作备选；R2/R4/R5/R8/R9/R10 选 A；R3 选 B 明确 `own` 为移交动词；R6/R7 随 R1-D 作废），实施指令已追加至 [`T-20261104-r8-dict-fix`](./docs/handoff/T-20261104-r8-dict-fix.md)。R12 的自检已被验收报告 §20 退回。R13（实现 `4fbc7b3`、`3998ace`）验收不通过（报告 §21：7 Blocker / 2 Major / 4 Minor，含 24 条探针回退）；用户已确认 §21.5 的 4 条。R14 实现 `1287f2b`、`64decfb`，自检待独立验收。§21 取代 R13 交接里的「待独立验收」。还差：`for own` 遍历字面量（R7-B3）、R7-M1～M3、R3-B 与 R5-A 的编译器判定（规范文字已标明编译器待实施）。[`P-24`](./docs/design/specs/proposal/impl_target_patterns_and_disjoint_specialization_proposal.md) 已独立评审并拍板（2026-11-04 `v1.2`，全部按建议采纳方案 D 不相交特化，随 `T-20261104-r8-dict-fix` 同批实施；固有方法和默认方法同名时固有方法优先；评审新增实测 `desugar.ts` 丢 `self` 实参与 `sigs`/`FlowImpl` 覆盖等 6 项 L0 违例一并修复）。b-3 通过前不开始 b-4。挂账：`E29` 的 b-4 项、`J3`、`m2`–`m4`。 **R14（实现 `1287f2b`、`64decfb`）验收不通过（报告 §22：8 Blocker / 3 Major / 3 Minor，含 22 条探针回退）；第七次退回；2026-11-06 用户对[不收敛报告](./docs/tests/2026-11-05_s2_1b_3_convergence_report.md) §9 拍板五项结构收口与语言规则简化裁定（拆出真 `Surface`/`Core` 两层并收编旧 `hir/core_ast.ts`、废除 `[N]T→[]T` / `Vec→[]T` / `String↔str` 隐式转换统一写 `.as_slice()` / `.as_str()`、栈 `dyn` 擦除来源统一为 `PlaceRoot(x) ∪ Origin(x)` 并删 `viewOnlyRecord` 与运行期复制、所有权 `Origin` 单一递归 + 块出口拦截局部令牌 + 同级字段只预约 `Origin` 根、`traitImplMatch` 补查约束 + 转换网格纳入回归门禁），R15 指令已写入交接；2026-11-06 改为[分段计划](./docs/plan/s2_1b_r15_structural_plan.md) S0～S6，逐段验收，计划 §3 的 Q1～Q6 用户已确认全部按建议（新 Core 节点带 `ty` 与 `coerce`、保留 `literal → String`、接收者不隐式降级、`E0207`/`E0202` 分界、接受视图源 `dyn` 收窄、按 S0～S6 顺序），实施分支 `S2.1b-r15`（`S2.1` 冻结），先做 S0；S1 提案 `P-25` 由 antigravity 写（[`T-20261106-p25-proposal`](./docs/handoff/T-20261106-p25-proposal.md)），claude-acceptance 评审：`v1` 不通过（Blocker 2 / Major 4 / Minor 5，[附录 A](./docs/design/specs/proposal/view_conversion_and_dyn_origin_proposal.md)），§7 影响数字已复现；临时值进栈 `dyn` 的收窄和字面量进 `dyn` 的去留待用户裁定，`v2.2` 已于 2026-11-06 拍板（R1/r1 由本线经用户授权直接修订，见附录 F），触点和准出抄入[计划 §9](./docs/plan/s2_1b_r15_structural_plan.md)，A1 回填审计已完成（[报告](./docs/tests/2026-11-06_r15_a1_spec_backfill_audit.md)：20 处，其中无裁定记录 2 处、残留矛盾 1 处，待用户裁定，结论并入计划 §9.4；三项 2026-11-06 用户按建议裁定）；**R15 实施线改为 `claude-code`**（用户 2026-11-06 指定），已派 [`T-20261106-r15-s0`](./docs/handoff/T-20261106-r15-s0.md)（立即开工）、[`-s2`](./docs/handoff/T-20261106-r15-s2.md)（`r15-s0-accepted` 之后）、[`-s3`](./docs/handoff/T-20261106-r15-s3.md)（`r15-s2-accepted` 之后）；Q7～Q10 用户已确认按推荐拍板；重构设计文档和检查清单下一步写。**
- **阶段 2 · S2.1 栈动态分配：首轮独立验收不通过（5 Blocker / 1 Major / 5 Minor），验收修复已提交、待复验（2026-11-02，分支 `S2.1`，实现 `c9303e6`）**（[计划](./docs/plan/s2_1_stack_dynamic_alloc_plan.md)、[日志](./docs/log/2026-11-02_s2_1_stack_dynamic_alloc.md)、[测试记录](./docs/tests/2026-11-02_s2_1_stack_dynamic_alloc_tests.md)、[验收报告](./docs/tests/2026-11-02_s2_1_acceptance.md)）：`new stack [n]T { fill: v }` 端到端——门禁放开 `stack` 头与 `new(...)` 选项；`E0308`（选项白名单仅 `shared` 收 `level`）/`E0309`/`E0310`/`W0303` 转现行；定型 `[]T`、Origin 记 `local:<stack>@水位`（帧 0 / 循环迭代 / 闭包岛，`E0207` 拦返回、`E0203` 拦低水位赋值）；Core 增 `stackalloc`；`jrt` 增 `stackbuf` 资源 + `stackMark`/`stackRestore`/`allocStack`（`n<0` 或超上限 → `STACK_ALLOC_BAD_LENGTH` 转现行）；`gen.ts` 帧/闭包/循环水位织入（return/raise/?/break/continue/迭代回边全出边恢复）。**验收修复**：`n` 类型按裁定改 `isize`（B1：非 `isize` → `E0345`、jrt 非整数 → `TypeConfusion`）；块形态 `if`/`match` 臂经 `armTailExpr` 恢复视图溯源（B2）；闭包体 `return` 经 `curRet` 恢复逃逸检查（B3）；数组 `fill` 补 `assertCompat` 类型检查（B4）；动态长度豁免收窄至 `new stack` 最外层操作数（B5）；出口统一先析构后 `stackRestore`；`W0303` 认 const 泛型定长。语料 +13（E0207-N15～N18、E0344-N2～N4、E0345-N7～N10/P6、W0303-N2），语料 364 条 run 302/302，jrt 35，regress 26/26。未做：async 交互（S3.1 消费 LocalFrame 令牌）、gc/shared/handle/arena 头、`level` 运行期消费。
- **next/ 全量实现整体规划已拍板（2026-10-29）**（[计划](./docs/plan/next_full_implementation_plan.md)）：阶段 0 M2b-1 独立复验 → 阶段 1 M3 + M4 + next/01（K-2 谓词表）→ 阶段 2 M5 同步存储域（next/07、05、04、03）→ 阶段 3 M6（next/02）→ 阶段 4 next/06 与 C99 后端。每片检查器与 `jrt` 同步推进、反例绕过检查器送入 `jrt` 做运行级验证；阶段末独立复验，**逐卷升格**现行；实现中发现的规范缺陷按计划 §5 登记待裁定，不在切片内自改。§7 全部采纳建议：F3/F4 修编译器、F7 根包在 `Tapestry.toml` 包表写 `allow_effects`、F8 补 `block_on` 签名、F9 退役 `E0706`、F10 示例块随升格拆分标注、R6-F1 补缺返回值规则与新码、**G1 阶段 2 抽出共用降级层的 GC 部分（根布局 + `trace_fn`/`detach_fn` 描述符），`jrt` 审计模式验证根枚举与描述符覆盖，作为 C99 运行时参考原型**、**G2 首版不做 GC 静态消除（E-2/E-3、成对计数省略）**。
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
- **Handle（next/05，2026-10-25 批量裁定，[裁定单](./docs/plan/archive/handle_batch_decisions.md)）**：8B `{idx: u32, gen: u32}`、`TrivialCopy`、`!Send`、内建 null（`idx = u32::MAX`，C15）；**每域一张统一句柄表**，表项 `{ptr, gen, type_id, borrow}`，对象单独分配、`invalidate` 即时回收、表项跨类型复用；`get` / `get_mut` / `invalidate` 先校验后改状态，失败返回 `HandleError`（`Invalid` / `Borrowed`）；`WorkStealing` 经 `AllocHandle` 拦截；`rcheck(x, ...) {}` 上下文关键字（只产生读借用，2026-10-25），guard 可经 return / 容器 / 闭包 / `.await` 逃逸（须 `@safe`），逃逸后根对象的析构 / 移交 / `mut` 改写运行期检查（`RUNTIME_BORROW_VIOLATION`）；堆对象侧载体 (a) 侧表 / (b) 头部计数字并列，不要求类型标记；guard 写权限候选 A。
- **GC（next/03）**：非移动 mark-sweep + 8B 裸指针 + 影子帧 / 复合根精确根枚举。**根枚举已补齐**（2026-10-25，06 号推演 R1–R7：安全点活跃集公理、六类复合根宿主、闭包环境与擦除类型追踪、逐变量先析构再摘根、两遍清扫、冷纤程创建即登记；`ThreadLocal` 禁含托管引用 `E0713`）。**回收策略未定**：§2.2 / §4 为路线 A 现行文本，候选 A 修补 / B 逃逸位 / C 纯追踪 / D 统一 RC（与 String 同机制）/ E 延迟 RC 并列于附录 C，待阶段 2 C99 原型多路线对照实测后裁定（用户 2026-10-25）。

### 3.4 类型记号（命名统一 v2.1，已落地现行规范）

- 存储 / 引用构造器为**类型上下文关键字**：`heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared`（类型命名空间保留，值命名空间不保留）；`gc(weak) T`、`shared(mode[, weak]) T`、写 guard `borrow(mut) T`；`heap? T` = 可空指针，`heap T?` = 堆上装 Option（W0301）。
- 弱引用只经 `.weak()` 降级；`c` / `weak`、`some` / `ok` / `err`（2026-10-25）为上下文关键字（`rcheck` 2026-10-25 加入），保留字 49 个。
- 组合原则：文法允许递归组合，语义层阻止病态组合（具体矩阵见 3.6 new 提案 §5）。

### 3.5 并发（next/02）

- **并发（next/02，3B 2026-10-25，[裁定单](./docs/plan/archive/concurrency_batch_decisions.md)）**：effect 标签 `Sync` 更名 **`Lock`**（特征 `Sync` 不变），残留 `Lock` 为推导诊断事实；`AsyncMutex` 进生产等待图（节点：OS 线程 / 纤程，链形“纤程* 线程*”），经非锁等待的环归仿真层“全体阻塞即死锁”判据；~~`E0712`~~（2026-10-30 M-S1 退役，帧地址恒定）；~~`async fn` 的 `mut` 形参全出口写回~~（2026-10-28 M-H1-01 改为原地借用）；`Channel<T: Send>` 与域绑定的 `LocalChannel<T>`；`FiberScope.spawn_parallel` 收闭包字面量，`own` 捕获须 `Send`、只读借用须 `Sync`，禁 `mut` 捕获；`WorkStealing` 拦截 `AllocGC` / `AllocHandle` / `AccessDomainLocal`；取消检查为 `fiber.check_alive(...)`；**投递入口按类型分流**（3C）：`fiber.spawn_local`（当前上下文，无 `Send` 检查）、`SyncContext.spawn`（有堆域，帧须 `Send`）、`WorkPool.spawn_parallel`（帧 `Send` + 推导集限制）；结构化取消沿任务树隐式传播（不传令牌），非结构化任务用 `CompletionFuture.cancel()`。**子任务错误（3D）**：`fiber.scope` 的作用域体与子任务闭包为 `-> void ! AnyError`，首个错误胜出（取消其余、返回原错误），次生错误记诊断事件；`SyncContext.spawn_*` 返回 `CompletionFuture`，丢弃即分离，未观察错误默认写诊断事件并继续。**`ErrorTrace`**（core/04 §2.5）：执行上下文 K 层 × N 帧定长存储、不分配、不进错误值；`raise` 开始、`?` / `.await?` / 再抛 / 包装追加、`catch` 正常结束清空；嵌套 `catch` 分层；存储后再抛开始新轨迹；`format_with_trace` 只在 `catch` 块内有效。
- **`Send` / `Sync` 封闭判定**（next/02 §5.1，[提案](./docs/plan/archive/send_sync_completion_proposal.md)，2026-10-25）：每类类型构造点名规则；视图 / 域绑定（`gc` 族、`handle`、`borrow`、`arena`、`BumpArena`）/ `raw` 三个否定来源优先；`Sync` = 多线程同时只读；**`Send` 是许可，交出方式由 `own` 决定**（`UniqueMove` 移交、`TrivialCopy` 复制、`SharedValue` 零计数移动，无隐式深拷贝）；`ContainsManaged` 退役；视图与四特征正交（`[copy v]` 报 `E0225`）。
- `Send` / `Sync` 跨线程拦截保持 L0；`Sync` 三层诊断（编译期持锁分析 → `DeterministicSim` → 运行期等待图）；删 `Async` 标签，由函数种类承载。

### 3.6 语言表面统一四提案（v3.1；语法 S4、语义规则 S5 均已写入规范，编译器语义检查待补）

各提案 §“拍板结论”与修订记录为准：[路径](./docs/plan/archive/dot_path_unification_proposal.md)、[new](./docs/plan/archive/new_expression_proposal.md)、[声明类型可见](./docs/plan/archive/declared_type_visibility_proposal.md)、[drop](./docs/plan/archive/drop_statement_proposal.md)；处置过程见 [`docs/plan/archive/surface_proposals_revision_plan.md`](./docs/plan/archive/surface_proposals_revision_plan.md)。

- **路径**（S4 已落地，规则见 surface/02 §7）：`.` 是唯一分隔符，`::` 删除（门禁 E0110）；名字四类（值绑定 / 值声明 / 类型 / 模块），跨层唯一性（E0316 / E0317），resolver 先于 desugar；`TypePath` 每段可带泛型、首段可为 `Self`（E0318）；错误码哈希串改 `"pkg.mod.E"`；`lock_pair` / `lock_all` 迁 `std.sync`。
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
- **R14 与 R15 结构收口裁定**（2026-11-05 R14 验收不通过，见报告 §22；2026-11-06 用户对[不收敛报告 §9](./docs/tests/2026-11-05_s2_1b_3_convergence_report.md) 拍板）：① 结构、元组、数组字面量和枚举载荷的同级字段只预约其视图 `Origin` 的根（标量等非视图字段不预约宿主位置，后面的 `own` 报 `E0201`、`mut` 报 `E0106`）；② 废除 `[N]T → []T`、`Vec<T> → []T`、`String ↔ str` 的隐式转换（仅保留 `literal → str`），为 `[N]T` 登记内建 `.as_slice(self) -> []T`，统一显式写 `.as_slice()` / `.as_str()` / `String.from_str()`；③ 废除 `viewOnlyRecord` 特例与运行期偷偷 `copy`，栈 `dyn Trait` 擦除来源统一为 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（一律借宿主位置并继承视图 `Origin`），转换经唯一窄腰 `checkExprWithWant` 下推至分支叶子；④ `fn` 接口类型的元数、形参类型、模式、返回类型、错误规格必须一致，嵌套同样适用（P-22 §4 第 12 项作废）；`[N]T` 不隐式降级去匹配 `impl for []T`（`E0512`）；⑤ 编译器架构拆出真 `Surface AST`（含 `GroupExpr`/`PipeExpr` 等糖，仅解析与打印）与无损去糖的真 `Core AST`（中后端唯一主干），旧 `hir/core_ast.ts` 收编为 `ownership_checker` 内部 `borrow_cfg` 并淘汰独立 `sema/types.ts`；`Origin` 收口为单一递归函数并在词法块出口拦截块内局部绑定令牌；`traitImplMatch` 补查 `impl` 泛型约束。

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

- **原型期**：v0.1 Jenny-Proto Stage 0–4；v0.2-alpha1/alpha2（Jenny-Std + Spindle）；v1.0 标准库 21 子域 / 64 模块 / 1176 API（原型语料，现暂缓）。
- **v2.0 归档**（`13b48d2` / `a336146`，2026-10-21）：100 项缺陷结论报告 [`v2.0_spec_dry_run_conclusion_report.md`](./docs/design/archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md)。
- **M0 规范冻结**（2026-10-21）：core/ 四卷 + surface/ 三卷；中期复审 [`m0_midterm_review.md`](./docs/design/specs/tests/archive/m0_midterm_review.md)。
- **vNext 四卷 + 推演**（2026-10-21 / 22，`60ce353`）：[`docs/log/2026-10-22_next_dry_run.md`](./docs/log/2026-10-22_next_dry_run.md)。
- **编译器 C1**（`53abf06`，2026-10-21）/ **C2 M1 准出**（`d805c60`，2026-10-22，[`验收`](./docs/tests/2026-10-22_c2_m1_acceptance.md)）/ **C2.5 评审修复**（[`日志`](./docs/log/2026-10-22_c2_5_review_fixes.md)）。
- **F 批次规范修订**（`0ee0b93` / `566a1ab`，2026-10-22）：[`日志`](./docs/log/2026-10-22_f_batch_spec_revision.md)。
- **core/00 内存模型总纲**（`adf7ae4` / `5700628`，2026-10-23）：[`日志`](./docs/log/2026-10-23_memory_model_volume.md)。
- **Arena 六轮 + 品牌 dry-run**（2026-10-23 / 24）：[`日志`](./docs/log/2026-10-23_next_memory_volumes_draft.md)、[`品牌推演`](./docs/design/specs/tests/04_arena_brand_dry_run.md)。
- **命名统一** N0（`d638bfe` / `361310e`）→ N1（`2ac4f10`，tag `pre-naming-unification`）→ N2（`9869102`）→ N2.5（`bb5f231`），2026-10-24：[`日志`](./docs/log/2026-10-24_naming_n25.md)。
- **规范一致性审计**（2026-10-24）与第 1 批机械修复（`a600955`）：[`报告`](./docs/tests/2026-10-24_spec_consistency_audit.md)。
- **语言表面四提案**：拍板（2026-10-24）→ 两轮评审 v2 → 复审 v3 → S1 推演 v3.1（`3e65ad6`，2026-10-25）：[`日志`](./docs/log/2026-10-25_surface_proposals_revision.md)。
- **表面统一 S1 L0 推演**（`b83f2df` / `8383013`）、**S2 诊断码注册表**（`ecda8b4`）、**S3 基线**（`c47d570`，tag `pre-surface-unification`）、**S4 语法切换**（`d893bae`，124 产生式），2026-10-25：[`S1 日志`](./docs/log/2026-10-25_surface_unification_s1.md)、[`S2 日志`](./docs/log/2026-10-25_surface_unification_s2.md)、[`S3 日志`](./docs/log/2026-10-25_surface_unification_s3.md)、[`S4 日志`](./docs/log/2026-10-25_surface_unification_s4.md)。
- **特性提案与运行期库架构专卷落地**（`bc126c0`，2026-10-30）：起草完成 12 份特性提案（P-01～P-12，`docs/design/specs/proposal/`）与 7 份运行期模块设计专卷（`docs/design/specs/runtime/`），总索引见 [`proposal/README.md`](./docs/design/specs/proposal/README.md) 与 [`runtime/README.md`](./docs/design/specs/runtime/README.md)。
- **`P-17 v9`（`const`、`type`、`isize`/`usize`、`<T, const N: isize>`、`<T: A | B>`、`ptr<T>` 与内建蓝图直通）落地与复验修复**（`da33873` / `c2fc6aa` / `8680298` / `9377920`，2026-11-01）：[`日志`](./docs/log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md)、[`验收报告`](./docs/tests/2026-11-01_p17_verification_report.md)、[`独立验收`](./docs/tests/2026-11-01_p17_independent_acceptance.md)。
- **阶段 2 · S2.0 规范前置**（2026-11-02）：[`日志`](./docs/log/2026-11-02_s2_0_spec_prelude.md)、[`验收报告`](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)。
- **阶段 2 · S2.1 栈动态分配**（2026-11-02，首轮验收不通过，验收修复已提交待复验）：[`计划`](./docs/plan/s2_1_stack_dynamic_alloc_plan.md)、[`日志`](./docs/log/2026-11-02_s2_1_stack_dynamic_alloc.md)、[`测试记录`](./docs/tests/2026-11-02_s2_1_stack_dynamic_alloc_tests.md)、[`验收报告`](./docs/tests/2026-11-02_s2_1_acceptance.md)。
- **已完成：语言表面统一合并迁移**：[`docs/plan/archive/surface_unification_migration_plan.md`](./docs/plan/archive/surface_unification_migration_plan.md)
- **故障分级**
- **gc 路线已定**：[批量裁定单](./docs/plan/archive/gc_batch_decisions.md)、[`docs/log/2026-10-26_gc_batch_decisions.md`](./docs/log/2026-10-26_gc_batch_decisions.md)
- **内存对象模型收口**：[裁定单](./docs/plan/archive/memory_closure_decisions.md)、[计划](./docs/plan/archive/full_dry_run_plan.md)
- **进行中：复验后结构修复**：[31 号](./docs/design/specs/tests/31_reverify_consolidation.md)、[问题拆解](./docs/plan/archive/reverify_problem_breakdown.md)
- **规范语料补齐（2026-10-28，M2 前置）**：[计划](./docs/plan/archive/spec_corpus_plan.md)
- **M2 已准出（2026-10-28）**：[计划](./docs/plan/archive/m2_view_borrow_plan.md)、[准出报告](./docs/tests/2026-10-28_m2_exit_report.md)
- **M2b-1 已准出（2026-10-29 第二次独立复验通过；首次复验查出 B1/M1，R8 修复）**：[计划](./docs/plan/archive/m2b_reference_execution_plan.md)、[准出报告](./docs/tests/2026-10-28_m2b1_exit_report.md)
- **阶段 1 · S1.1 有条件通过（2026-10-30 第四轮验收）**：[日志](./docs/log/2026-10-30_s1_1_decl_checks.md)、[验收报告](./docs/tests/2026-10-30_s1_1_acceptance.md)
- **阶段 1 · S1.2 谓词封闭表（K-2）实施完成（2026-10-30，待验收）**：[日志](./docs/log/2026-10-30_s1_2_predicate_closure_table.md)
- **阶段 1 · S1.4 实施完成 + 两轮验收修复已提交（2026-10-30，待复验）**：[日志](./docs/log/2026-10-30_s1_4_effects_bounds_module_graph.md)
- **阶段 1 · S1.4b 规范缺口集中论证与规范/编译器同批落地已完成（2026-10-31，阶段 1 暂行项 100% 清零，解锁 `S1.5`）**：[论证计划](./docs/plan/archive/s1_spec_gaps_argumentation_plan.md)、[缺口台账](./docs/plan/spec_gap_ledger.md)
- **阶段 1 · S1.4c 第一批提案（`P-14 v5` / `P-15 v3` / `P-03 v3` Part A）同批落地已完成（2026-10-31，分支 `S1.4c`，正式解锁 `S1.5`）**：[实施计划](./docs/plan/archive/s1_4c_batch1_implementation_plan.md)、[实施日志](./docs/log/2026-10-31_s1_4c_batch1_implementation.md)
- **阶段 2 · S2.0 批次 2A 独立验收通过（2026-11-02，[验收报告](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)）**：[验收报告](./docs/tests/2026-11-02_s2_0_independent_acceptance.md)、[补充评审裁定](./docs/tests/2026-11-02_stage2_proposals_review.md)
- **回归门禁提速已验收（2026-11-03，工具切片，不改语言规则）**：[计划](./docs/plan/archive/regress_perf_plan.md)、[日志](./docs/log/2026-11-03_regress_perf.md)
- **阶段 1 · S1.6 收尾修复（2026-11-02，独立复验通过，[验收报告](./docs/tests/2026-11-02_s1_6_independent_acceptance.md)，Stage 1 准出，解除 S2.1 阻塞）**：[验收报告](./docs/tests/2026-11-02_s1_6_independent_acceptance.md)、[计划](./docs/plan/archive/s1_6_stage1_closure_plan.md)
- **阶段 1 · S1.5 独立复验修复（2026-11-01；其“Stage 1 正式准出”结论已被 2026-11-02 整体验收否定，见上条）**：[修复计划](./docs/plan/archive/s1_5_review_fixes_and_promotion_plan.md)、[修复日志](./docs/log/2026-11-01_s1_5_review_fixes_and_promotion.md)
- **阶段 1 · S1.3 实施完成、第五轮（jrt 侧第二轮）验收修复已提交（2026-10-30，待复验）**：[日志](./docs/log/2026-10-30_s1_3_trait_dyn_erasure_static.md)
- **内存简化 M-S1 & M-S2 已落地（2026-10-30，规范切片，待验收线独立验收）**：[M-S1 合并提案](./docs/plan/archive/string_two_state_simplification_proposal.md)、[M-S2 统一布局提案](./docs/plan/archive/arena_branded_pointer_uniform_layout_proposal.md)
- **RISK-1 已关闭**
- **特性提案与运行期库架构专卷落地（2026-10-30）**：[`docs/design/specs/proposal/`](./docs/design/specs/proposal/README.md)、[`docs/design/specs/runtime/`](./docs/design/specs/runtime/README.md)
- **更早的 §1 原文**（2026-11-03 归档）：[`memory_archive_2026-11-03.md`](./docs/memo/memory_archive_2026-11-03.md)
