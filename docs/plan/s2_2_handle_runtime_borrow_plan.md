# 阶段 2 · `S2.2` Handle 统一句柄表与运行期借用计划

> **状态**：✅ **v2 已确认**（用户 2026-11-11）；`S2.2-0` 已派发给 `claude-code`（[交接文档](../handoff/T-20261111-s2-2-0-p20-spec-landing.md)）。2026-11-10 验收线起草，2026-11-11 按 P-20 整案拍板结论和 [S2.1c 落盘计划](./s2_1c_retro_landing_plan.md) 修订。
> **所属**：[总计划](./next_full_implementation_plan.md) §4 的 S2.2 行（组件 `K-4` 前半）。
> **前置**：S2.1 与 S2.1b 已于 2026-11-10 完成（[S2.1b 阶段复验](../tests/2026-11-10_s2_1b_stage_recheck.md)）。`S2.2-0` 只等本计划确认；`S2.2-1` 另等 S2.1c 的编译器任务验收（§3 的 `S2.2-1` 前置条件）。
> **规范**：[next/05](../design/specs/next/05_handle_and_runtime_borrow.md)（候选卷）；[P-20 v3.1 + 附录 F](../design/specs/proposal/handle_unique_ownership_and_weak_split_proposal.md)（**2026-11-11 已整案拍板**，待 `S2.2-0` 合入）；裁定全文见[拍板前终检报告](../tests/2026-11-11_p20_precheck_report.md) §7。
> **分支**：`S2.2`。v1 写的起点 `3343a82` 已过时：`S2.1c` 合回 `develop` 后，从 `develop` 重新拉 `S2.2`（旧 `S2.2` 分支上只有本计划 v1 一个提交，已被本文件取代）。
> **分工**：实施线实施，验收线验收（总计划 §3.4）；实施线默认 `claude-code`，用户可改。

---

## 1. 开工前要定的事

1. ✅ **P-20 v3.1 整案拍板**（用户 2026-11-11）。拍板前按复盘决策 `R6` 做了终检（S2.1c T8）：四张正交微矩阵查出 13 个空白点、3 处条文矛盾，合成 `P20-R1`～`R14`；用户裁定了 `R1`～`R11`，记录在终检报告 §7 和 P-20 附录 F。P-20 正文不回改，**`S2.2-0` 合入规范时以“正文 + 附录 F”为准，两者不一致处以附录 F 为准**。
2. ✅ **确认本计划**（用户 2026-11-11 确认 v2），包括 §3 的子切片划分和 §4 的准出。

## 2. 目标

把 `handle T` 一族从“门禁内”放开为可用，检查器与 `jrt` 同步落地，并且**沿用 S2.1b 的默认拒绝纪律**：

- 放开的每个构造都要有完整类型，检查器推不出就报 `E0348`，不能落到 `gated` 或 `capability` 里放行；
- 新增的视图来源、中转、去向、值形态都要进矩阵（总计划 §3.4 第 10 条）；
- `skip()` 四类计数不上升，归属 S2.2 的 `gated` 跳过清零（第 11 条）。

## 3. 子切片（按顺序，每片一次 `feat` + 一次 `docs`，逐片验收）

### S2.2-0：规范前置（批次 2B）

只改规范、生成物和语料，不放开门禁。

| 内容 | 触点 |
| :-- | :-- |
| 主柄 / 弱柄语义、僵尸表项、域结束协议 | next/05、next/03 §12 |
| L0 改写与纸面推演 | core/00（A9、A10、A11、A15；§3.2 表示矩阵拆 `handle(own) T` / `handle T` 两行）、core/05 §8、core/02 §3.4 |
| 文法 `"handle" , [ "(" , "own" , ")" ]` | next/00、`grammar-sync` |
| 组合矩阵新增 `handle(own)` / `handle(own)?` 行；外层 `?` 只对 `heap`、`gc`、`arena('a)`、`handle(own)`、`raw` 合法；别名展开后同样查 `E0301`、`E0304`、`E0331`（`P20-R2`、`R6`、`R11`） | next/00 §1.7.1 |
| 谓词与域绑定（`P20-R7`：**不是** next/01 §4.3，那张表没有 `handle` 行） | next/01 §4.1（`!Send ∧ !Sync`）、next/02 §5.1（`handle(own) U` 入 `DomainBound`、`ThreadLocal` 的 `E0713`）、next/04 §6.2（`!ArenaStorable`）、next/05 §5.3（`handle(own) T` 非 `TreeOnly`）、`verify/predicates.ts` |
| 句柄不自动脱壳、guard 成员投射、`own self` 经 guard 报 `E0211`（`P20-R4`） | core/02 §2.5、next/05 §4.1 |
| 可空主柄 `handle(own)? T`：空值无动作、窄化锁、`.take()` 与消费解包三通道（`P20-R3`，与 `heap? T` 同构） | next/05、core/02 §4.3 引用 |
| 局部主柄的 guard 经块尾 / `return` 带出报 `E0202`（`P20-R5`） | next/05（P-20 §3.1 的静态拒绝面） |
| `mut g: borrow T` 报 `E0106`；引用构造器作 `impl` 目标报 `E0516`；弱柄判空不是窄化（`P20-R8`～`R10`） | next/05 §1.2、§4.1，next/01 |
| 内建与诊断（`P20-R1`：`handle T?`、`handle(own) T?` 报 `E0304` / `E0305`，**不再引用已退役的 `W0301`**；`handle? T` 报 `E0301`） | next/10、next/08（`E0202`、`E0221`、`E0301`、`E0304`、`E0339`、`E0516` 等的描述），`builtin-sync`、`diag-sync` |
| 析构钩子效果 `DropEff` | core/04 §5、`verify/effect_inferencer.ts`、next/10 `drops(T)` |
| 弱柄 `Eq`、主柄位置锁；`type_id` 的“同一实例”含 `pkg_id`（`P20-R13`） | next/01 §1.2、next/05 §2.1.1 |
| 语料迁移 | 35 号 A10-P1、A11-N2，规范语料中涉及 `handle` 的文件（`h.invalidate()` 随 P-20 删除，相关语料同批改） |

**按规范变更 SOP 走：** 这是 A 级变更的落卷，受影响的规范卷、生成物、语料同批切换，不留“部分卷新、部分卷旧”。任务日志里列一张“附录 F 第 1～9 条 → 落在哪卷哪节”的对照表，验收线按表核。

**与 S2.1c 的规范触点重叠：** T3b 要回填 `surface/02`、`next/01` §2.2、`next/08`、core/04 §1.1，T6 要改 core/04、`next/00` 等。`next/08`、`next/00`、`next/01` 三卷和它们的生成物会被多个任务改。约定：生成物冲突一律重新跑 `*-sync` 解决，不手工合并；`S2.2-0` 先于 T3b、T6 的规范回填合入最省事，排不开时后合入的一方负责重新同步。

**准出：** `grammar-check`、`diag-check`、`attr-check`、`builtin-check` 通过；`regress` 全绿；`zero_diff` 对起点只有逐条登记的语料差异；P-20 卷首改为“已合入”。

### S2.2-1：门禁与定型

> **状态（2026-11-12）**：`claude-code` 已在 `S2.2` 分支实施，自检通过，待独立验收（[任务日志](../log/tasks/T-20261112-s2-2-1-gate-typing.md)）。`rcheck` 与 `PlaceCall` 放开门禁后由检查器失败关闭（`E0348`），规则归 `S2.2-2`。

**前置条件（来自 [S2.1c 落盘计划](./s2_1c_retro_landing_plan.md) §8.3）：** T2～T5 与 T3b 已验收（T3b 改类型身份键，拖到本片之后会和句柄类型的定型冲突）；T6 至少 `R5a`、`R5d` 已落地；台账 `D75`（跨包类型别名绕过 `E0109` 门禁）已处理。**开工第一步：** 把终检报告 §4.2 的旁路放行清单（`P20-R14`：`h.nonexistent()`、`val g: i64 = h.get()`、`borrow T` 复制与二次移交、guard 持有者擦除、`impl Tr for handle S`、别名加 `?`、`borrow? T`）逐项做成失败关闭的反例语料并跑红，再放开门禁。

1. 放开 `handle T`、`handle(own) T`、`borrow T`、`borrow(mut) T`、`rcheck`、`PlaceCall`（`.get_mut()?`）门禁；
2. `typeOf` 覆盖这些构造的全部值形态；`compat` 写明句柄、借用与其他类型的放行规则（肯定式，未命中即 `E0345`）；
3. 归属 S2.2 的 `gated` 跳过点改成真实判定（今天 `skip_audit.ts` 的 `GATED_CTOR_OWNER` 里 `handle`、`borrow` 两项）。

### S2.2-2：检查器规则

1. `new handle T { ... }` 产生 `AllocHandle` 推导事实；`h.get()`、`h.get_mut()`、`.weak()`、`.is_borrowed()` 方法签名（`h.invalidate()` 已被 P-20 删除，销毁只经主柄析构或 `drop`）与左值 `PlaceCall` 白名单；
2. `rcheck(x, ...) {}` 围栏：只读 `borrow T`，写成 `borrow(mut) T` 报 `E0326`，出围栏逃逸报 `E0227`（`@safe` 不豁免）；
3. guard 逃逸告警 `W0201` 与 `@safe("...")` 消解；
4. P-20 的词法可判冲突（主柄移交、`drop` 撞 guard 等），含 `P20-R5` 的块尾 / `return` 带出；
   - 句柄上直接访问成员报 `E0339`，guard 透明投射，`own self` 经 guard 报 `E0211`（`P20-R4`）；`handle(own)? T` 的窄化锁与取出（`P20-R3`）；`E0106`、`E0516` 两条（`P20-R8`、`R9`）。每条按实施 SOP §5 G2 至少一格反例，撤回变红；
5. `E0335` 中 next/05 涉及的宿主行。

### S2.2-3：`jrt`

1. 每域统一 `HandleTable`：表项 `{cell, gen, type_id, borrow_rc, state}`，`gen` 饱和即永久退役；
2. C15 空值与观测规范化：失效句柄观测时槽位规范化为 `null` 并返回 `HandleError.Invalid`，读写冲突返回 `HandleError.Borrowed`；
3. guard 作为 `Res` 挂在 σ 槽上，各出口恰好解锁一次；
4. `rcheck` 读计数，冲突抛 `RUNTIME_BORROW_VIOLATION`，溢出抛 `BORROW_COUNT_OVERFLOW`；
5. P-20：主柄析构撞存活 guard 时延迟析构（`Deferred`）并记轻微级事件，另有严格模式。

### S2.2-4：矩阵、模糊测试与语料

1. 视图逃逸、类型、规则三个矩阵加句柄与借用形态（来源、中转、去向）；
2. `fuzz.ts` 加句柄操作算子（取 guard、`drop` 主柄、移交主柄、`.weak()`、可空主柄 `.take()`），新放开的语法同批纳入算子（总计划 §3.1 第 2 条）；
3. 语料：`E0227`、`E0326`、`W0201` 正反例；35 号 `A9-P1`、`A10-P1`（三出口计数归零断言）、`A10-N2`、`A11-N2`（`HandleError.Invalid`）、`A15-P1`；
4. 反例运行级验证：每个翻转为 `run` 的反例绕过检查器送进 `jrt`，记录后果（总计划 §3.1 第 4 条）。

## 4. 准出（S2.2 整体）

1. 总计划 §3.1 五条、§3.4 每片验收清单 11 条；
2. `regress --full`、`--catalog` 全过；E34 被接受单元里 `capability` 0；E36 写入冲突 0；
3. `skip_gate --census` 与 [S2.1b 阶段复验 §1.1 的基线](../tests/2026-11-10_s2_1b_stage_recheck.md)对照：`capability` 0，`gated` 减少（归属 S2.2 的清零），其余不上升；
4. 三个矩阵漏报、误报 0，新增形态格逐类列出；
5. 两个未用过的种子各 5000 次，健全性缺陷 0；
6. 补丁指标对起点不增加，增加的逐项写理由。

## 5. 从 S2.1b 带过来的做法

见 [S2.1b 计划](./archive/s2_1b_checker_fail_closed_plan.md) §8.4。落到本段：

- **先结构后补丁：** 同一类问题第二次出现就停下来写结构方案（AGENTS 铁律 5）；
- **设计逐条列触点：** S2.2-1、S2.2-2 开工前，实施方用 `grep` 列出句柄相关的全部触点（类型复制、`compat`、`typeOf`、`gen`、`jrt`），写进任务日志，验收线按清单核；
- **失败关闭兜底，并有用例守着：** 每条新规则至少一条反例语料和一组矩阵格，撤回即变红（S2.1b 阶段复验 §3.2 的教训）；
- **验收线的留出探针与成对探针：** 验收时另写实施方看不到的探针，并对“同名 / 改名”“标注 / 不标注”这类等价写法做成对比较。

## 6. 不在本段

- 台账遗留项不随本段修：编译器部分由 [S2.1c 落盘计划](./s2_1c_retro_landing_plan.md) 的 T3b～T6 处理，其余归属见该计划 §8.4；与句柄直接相关的只有 `D75`（本段 `S2.2-1` 的前置）。
- 字段可见性（P-26，待 v2 拍板）不在本段；`pub o: handle(own) T` 是否等于开放销毁权（`P20-R12`）随 P-26 定。
- P-07 §3.3 `arena []T`（批次 2B′）归 S2.3 之前；P-04（批次 2C）归 S2.4。
- next/05 升格为现行在阶段 2 末（S2.8），不在本段。

## 7. 派发（2026-11-12）

S2.1c 已于 2026-11-12 全部验收、合回 `develop`（`e5bdd5d`）；P-26、P-27 同日拍板。`S2.2-0` 已验收（在 `S2.2` 分支）。下一批任务都交 `claude-code`，对接手的 Agent 说“执行 `<任务 ID>`”即可：

| 顺序 | 任务 | 任务 ID | 分支 | 何时可以开工 |
| :-: | :-- | :-- | :-- | :-- |
| 1 | `S2.2` 与 `develop` 合流（试合并有 7 个文件冲突） | [`T-20261112-s2-2-merge-develop`](../handoff/T-20261112-s2-2-merge-develop.md) | `S2.2` | 现在 |
| 1′ | `D93`（`heap dyn` 作形参误报 `E0203`）与 `D92` 保留项 | [`T-20261112-d93-heap-dyn-param`](../handoff/T-20261112-d93-heap-dyn-param.md) | 新分支 `D93` | 现在（与 1 并行） |
| 2 | `S2.2-1` 放开门禁与定型（第 0 步先做 `P20-R14` 反例、`D89`、`D88`） | [`T-20261112-s2-2-1-gate-typing`](../handoff/T-20261112-s2-2-1-gate-typing.md) | `S2.2` | 合流验收后 |
| 2′ | P-27 可空切片 / 数组写法落地 | [`T-20261112-p27-nullable-slice-impl`](../handoff/T-20261112-p27-nullable-slice-impl.md) | 新分支 `P27` | 合流验收、用户把 `S2.2` 合回 `develop` 之后 |
| 2″ | `DropEff` 计入效果推导（先交结构设计卡） | [`T-20261112-dropeff-inference`](../handoff/T-20261112-dropeff-inference.md) | 新分支 `DropEff` | 同 2′ |

- **为什么先合流：** `S2.2-0` 与 T6 都改了规范和生成物；`S2.2-1`、P-27、`DropEff` 都需要在两边都有的基线上开工（P-27 附录 C 第 7 项也这样要求）。
- **并行时的规则：** 2、2′、2″ 会改到同几卷规范（`next/00`、`next/08`、`core/01`、`core/04`）和 `decl_check.ts`。生成物冲突一律重跑 `*-sync`，不手工合并；后合入的一方负责重新同步与回归。验收按到达顺序串行。
- **不在这一批：** P-26 字段可见性按拍板（附录 C 第 9 项）排在 `S2.2` 之后；`D76`（方法可见性）另案。
- **还在等用户裁定的：** `S2.2-0` 留下的三项（`E0711` 改 `E0327`、`P20-R9` 的范围、`E0109-N4` / `N15` 的期望码，见 `S2.2-0` 验收报告 §4）；`D73`、`D82`、`D86`。

### 7.1 更新（2026-11-12）

- 合流、`D93`、`S2.2-1` 已验收（`S2.2` 分支）。
- **`S2.2-2` 已派发**：[`T-20261112-s2-2-2-checker-rules`](../handoff/T-20261112-s2-2-2-checker-rules.md)，分两批：第 1 批落地 `D96`（`?.` 两义，用户裁定按左侧类型区分），第 2 批是计划 §3 的 `S2.2-2` 规则（`PlaceCall` 依赖第 1 批）。
- P-27 与 `DropEff` 仍等用户把 `S2.2` 合回 `develop` 后开工。

### 7.2 更新（2026-11-14）：回归提速

- 用户 2026-11-14 定：`D107` 并入 `S2.2-2` 第 2 批第 0 步。
- 回归提速两张工具单（都在 `S2.2`，与主线不冲突）：[`T-20261114-corpus-crosscheck-parallel`](../handoff/T-20261114-corpus-crosscheck-parallel.md)（逐条起进程改并发，进行中）→ [`T-20261114-compiler-state-reset`](../handoff/T-20261114-compiler-state-reset.md)（编译器模块级状态统一复位加登记守卫；之后平常验收的交叉校验不再逐条起进程，只在合入 `develop` 前与里程碑复验时跑）。验收线实测 `regress --full` 143 秒，交叉校验占 72 秒，本机 2 核限制并发收益。

### 7.3 更新（2026-11-15）：`S2.2-2` 完成，`S2.2` 合回 `develop`，`S2.2-3` 先交设计卡

- **`S2.2-2` 全部验收完成：**
  - 第 1 批（`D96`）已验收；
  - 第 2 批除 `D108` 外，第 1 轮即已通过；`D109` 在返工第 2 轮关闭；
  - `D108` 第 2 轮叫停，转为[结构设计卡](./s2_2_2_fence_provenance_design.md)，分三批落地：Batch 1（[报告](../tests/2026-11-15_s2_2_2_fence_batch1_acceptance.md)，`D111`），Batch 2 + 3（[报告](../tests/2026-11-15_s2_2_2_fence_batch2_3_acceptance.md)，`D108`、`D110`、`D112`）。
- **合回 `develop`：** 用户 2026-11-15 把 `S2.2` 合回 `develop`。§7 表里的 2′（P-27 落地）、2″（`DropEff`，先交设计卡）可以开工。
- **`S2.2-3`：** 先交结构设计卡，用户指定 `claude-code` 写：[`T-20261115-s2-2-3-jrt-design`](../handoff/T-20261115-s2-2-3-jrt-design.md)。评审归 `claude-acceptance`，用户确认后再派实现。
  - 设计卡 [v2](./s2_2_3_jrt_handle_borrow_design.md) 第 2 轮评审通过；用户 2026-11-15 裁定 `J1`～`J8` 全部按建议（J6 取 B）。Batch 1（句柄通道，[`T-20261115-s2-2-3-batch1`](../handoff/T-20261115-s2-2-3-batch1.md)）✅ 2026-11-16 已验收，带已知项 `D119`、`D120`（[报告](../tests/2026-11-16_s2_2_3_batch1_acceptance.md)，挂到 Batch 2 修）；Batch 2（`rcheck` 通道）、Batch 3（销毁期协议）依次派。
- **小单已派（2026-11-15）：** [`T-20261115-small-fixes-d103-d104-d106-d113`](../handoff/T-20261115-small-fixes-d103-d104-d106-d113.md)，修 `D104`、`D106`、`D113`，查明 `D103`；最好在 `S2.2-3` 派实现之前做完。
- **仍待用户裁定：** `S2.2-0` 验收报告 §4 第 1、2、9 项；`D73`、`D82`、`D86`。不挡 `S2.2-3`，但应在 `S2.2` 准出前清掉。
- **2026-11-15 插入的两张单：** [`T-20261115-own-callsite-d114-d115`](../handoff/T-20261115-own-callsite-d114-d115.md)（`D114` 已验收）排在 Batch 1 之前；[`T-20261115-rulings-d115-d116-d117-d118`](../handoff/T-20261115-rulings-d115-d116-d117-d118.md) 排在 Batch 1 之后、Batch 2 之前，✅ 2026-11-16 已验收，带已知项（[报告](../tests/2026-11-16_rulings_d115_d118_acceptance.md)；`D115`～`D118` 关闭，新登记 `D121`、`D122`，`D120` 补 ③；`D120`、`D121`、`D122` 随 Batch 2 修；`D122` 用户同日裁定 `null` 推不出类型实参、须显式写，只改诊断与补语料）。
- **2026-11-16 [决策单](./census_rulings_decision_sheet.md)全部拍板后的排期：** [`T-20261116-d124-fill-trivial-copy`](../handoff/T-20261116-d124-fill-trivial-copy.md)（`D124` 新码 + `D135` 语料）排在 Batch 1 之后、**Batch 2 之前**；[`P-29`](../handoff/T-20261116-p29-variadic-type-params-proposal.md) 提案起草可以穿插，`D134` 随 `P-29` 第一步落地；`D125`、`D127`、`D128` 合成“泛型实例化检查”切片，`D123` 随构造 / 字面量小单，两者待排期。
