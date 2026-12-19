# 任务交接单：`T-20261219-front-r2a-post-provider-debt-design`（手动单：`R2a` 收口后、启动 `R2b` 前理清提供者解析结构性债务）

- **任务 ID**：`T-20261219-front-r2a-post-provider-debt-design`
- **类型**：手动架构梳理与规则收口单（插在 `R2a` 合入后、`R2b` 开跑前；已通过 [`T-20261218-front-r2b-phase3-derived-tables.md`](./T-20261218-front-r2b-phase3-derived-tables.md) 的 `## 开跑前待用户确认` 门禁锁住 `R2b` 自动续跑）
- **来自 / 交给**：用户指示 → `agy-design`（与用户协同梳理、必要时请 `claude-acceptance` 只读评审）
- **启动前提**：`T-20261218-front-r2a-canonical-module-q5-q8` 经 Q5=A 收口、独立验收通过并合入本地 `develop`

---

## 1. 背景

`R2a` 历经 4 轮返工（`G1 → H1 → H2 → H3/H4`），均暴露出同一底层结构性债务：
- **`verify/decl_check`、`backend/js/gen.ts` 与 `backend/lower/mono.ts`（C99）三端各自从原始 AST 重算方法/算符/派生特征的提供者**，未形成“检查器按模块结算一次、双后端与 `fv/` 只读消费”的单一真值表；
- 每当可见性或 `.jni` 对外视图收紧，三端就极易在跨包、泛型或外层结构体组合下重新裂出分叉。

为避免在 `R2a` 无限加码，先由 `R2a` 按 Q5=A 做减法收口（`@operator("==")` 与 `impl Eq` 同等纳入 Q8 `E0115`，删除后端按调用方包过滤 `==`），随后在本手动单中基于 `R2a` 合入后的最新代码，把结构性债务一次性理清并写入 `R2b`/`R2c` 交接单，再放行 `R2b`。

---

## 2. 本单要完成的工作

1. **三端提供者重算触点盘点**：
   - 基于 `R2a` 合入后的 `develop`，逐文件清点 `decl_check`、`backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/` 与 `fv/` 中所有重复计算“trait 方法提供者 / 固有盖章 / `@operator` / 派生 `Eq`·`Hash`·`Ord`·`Clone`”的代码位置（含 `samePkgInherentFilesFor` 与后端桥接逻辑）；
   - 同时清点以下同样在各自推算提供者的位置，不得只盘点上面几处：`compiler/runtime/jrt.ts`（运行期选择实现）、`compiler/src/verify/effect_inferencer.ts`（效果推导）、`compiler/src/verify/borrow_cfg/build.ts` 与 `compiler/src/verify/ownership/origin.ts`（借用分析）、`compiler/src/backend/lower/gc_guards.ts`。`H2` 就出在借用与效果这一侧。
2. **设计统一只读 `ImplProviderTable`**：
   - 明确数据结构、稳定键（与 `.jnsum` v3 对齐）、生成时机（单次结算）与消费切换清单（`jrt`/`C99`/`fv` 及第 1 项列出的检查侧位置仅读表不重算、删除 `samePkgInherentFilesFor` 透传与后端重复推导）；
   - **表中必须包含下游看不见的 `impl`**：写在 `.jn`、因含私有类型而豁免 Q8 的 `impl` 不进对外视图，但它存在这一事实仍影响下游判定。例：依赖包有 `pub struct W<T>`，`.jn` 写 `impl Eq for W<K>`（`K` 私有）；按 `R03 §1.5 IT-8`，`W` 的全部实例不再自动合成 `Eq`，下游比较 `W<i64>` 须报 `E0339`。表只记录存在性与提供者身份，不向下游暴露私有名字；
   - **待定项（本单拍板）：由谁实施**。方案一：`R2b` 生产、`R2c` 消费；方案二：在 `R2b` 之前单独立一个实施单，生产与消费同批切换。权衡：`R2b` 已含五步顺序、毒化模块、`TestUnit`、`.jnsum` v3 与 `D500`，再加本项跨度偏大；方案一在两单之间还会出现“表已建好、后端仍自行推算”的阶段。`R2b` 交接单门禁文字中的“`R2b` 产出、`R2c` 消费”以本项定案为准。
3. **一次性拉齐剩余关联规则与台账分流**：
   - 拍板规范缺口 **[`G-66`](../ledger/spec_gap_ledger.md)**（跨包 `pkg` 固有方法是否充当另一包 `trait impl` 的提供者）；
   - 核清 `Hash`/`Ord`/`Clone` 与其余 13 个 `@operator` 的可见性与蓝图边界，确保与 `@operator("==")` / `impl Eq` 无暗角；
   - 盘点 `R2a` 期间新登台账 `D521`–`D527` 的根因与归属（哪些随 `R2b`/`R2c` 自然消解，哪些单列排期）。
4. **修订交接单并解锁 `R2b`**：
   - 将已确认方案回写至 [`T-20261218-front-r2b-phase3-derived-tables.md`](./T-20261218-front-r2b-phase3-derived-tables.md) 与 [`T-20261218-front-r2c-backend-fv-cleanup.md`](./T-20261218-front-r2c-backend-fv-cleanup.md)；
   - 经用户确认后，勾选/移除 `R2b` 交接单中的 `## 开跑前待用户确认` 门禁标记并提交到 `develop`，随后通过 `node tools/orchestrator.ts decide T-20261218-front-r2b-phase3-derived-tables --choice A` 放行 `R2b`。

---

## 交接单勘误（2026-12-19，`claude-code`）

1. §2 第 3 项的台账范围由 `D521`～`D527` 扩为 `D521`～`D531`。`D528`～`D531` 按用户决策 Q6=B 交本单。
2. 同类的 `D477`、`D478`、`D190`、`D76` 一并给出归属：`D477` 不裁定，表里就得不出唯一提供者。
3. `D522` 的现状已变：C99 已通过，只剩 `jrt` 失败。
4. §2 第 1 项的盘点另外查到 `verify/gc/gc_cycle_graph.ts`、`sema/const_eval.ts`、`frontend/blueprint_signature.ts`、`backend/lower/index.ts` 也在自行推算；`verify/ownership/origin.ts` 只消费结果，不推算。
5. 若 P5 选 A，§2 第 4 项“确认后即放行 `R2b`”不适用：`R2b` 的门禁须保持到实施单验收合入。

## 完成情况汇总

- **状态：** ✅ 已完成（设计已核验、P1–P5 已拍板、实施单与修订交接单已起草就绪）
- **Agent 和时间：** `claude-code`（设计、盘点、49 格探针与 `fv_h2` 实测，`68844ef10`）+ `agy-design`（独立核验、P1–P5 拍板落盘、起草 `R2p` 批次并修订 `R2b`/`R2c`），2026-12-19
- **结果：**
  1. 盘点、表设计、规则口径与台账归属已落盘[`2026-12-19_impl_provider_table_design.md`](../plan/2026-12-19_impl_provider_table_design.md)；`V15` 已进常驻回归（`canonical_module_tests` 34/34）；49 格探针（不符 0）与 `fv_h2` 复现包独立复跑一致；
  2. 2026-12-19 用户完成 **P1–P5 全选 A** 拍板，已回写设计文档、[`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md)（`G-66`）与[`compiler.md`](../ledger/compiler.md)（`D477`/`D528`/`D531` 已拍板，`D190`/`D478`/`D521`/`D522`/`D526`/`D529`/`D530` 排入 `R2p`，`D525` 排入 `R2c`）；
  3. 已起草前置实施单 [`T-20261219-front-r2p-impl-provider-table`](./T-20261219-front-r2p-impl-provider-table.md) 及独立批次 [`B-20261219-front-r2p-impl-provider-table`](../orchestrator/batches/B-20261219-front-r2p-impl-provider-table/plan.md)（融入 `impl_pat.ts` 下沉 `E43` 合规、覆盖判定定义迁出 `core/ast.ts`、`assoc` 泛型代换与 `D521`/`D526` 控瘦 4 条核验约束）；
  4. 已修订 [`R2b`](./T-20261218-front-r2b-phase3-derived-tables.md)（更新开跑前门禁为等 `R2p` 验收合入，补充 `ImplProviderTable` 第 ③ 步刷新与 `.jnsum` v3 模块切片）与 [`R2c`](./T-20261218-front-r2c-backend-fv-cleanup.md)（纳入 `D525`）。
- **验证：** 见[任务日志](../log/tasks/T-20261219-front-r2a-post-provider-debt-design.md)；独立复核 `docs_audit.ts` 0 失效链接、`canonical_module_tests` 34/34、49 格探针 0 不符、`fv_h2` 复现 `verified` 后运行期 `CONTRACT_VIOLATION`、`orchestrator.ts validate B-20261219-front-r2p-impl-provider-table` 通过。
- **下一步：** 用户推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261219-front-r2p-impl-provider-table`；`R2p` 合入后再勾选 `R2b` 门禁放行 `R2b → R2c`。
- **任务日志：** [`T-20261219-front-r2a-post-provider-debt-design`](../log/tasks/T-20261219-front-r2a-post-provider-debt-design.md)
