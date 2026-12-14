# 复核报告（返工第 2 轮）：T-20261202-slice-c-solver-design（切片 C 结构设计卡 v3）

- **验收方：** `claude-acceptance`（独立验收，返工复核）
- **复核对象：** `orch/T-20261202-slice-c-solver-design` @ `533b7e25`。相对上轮复核提交 `fe95f45c`，实质改动有三项：设计卡 v3（`9c78a3af`）、任务日志（`bb048bf8`）、用户决策 `Q2` 记录（`5c7927d9`）。编译器、语料、库、规范零改动。
- **前序报告：** [首轮](./2026-12-02_slice_c_solver_design_acceptance.md)、[第 1 轮复核](./2026-12-02_slice_c_solver_design_acceptance_rework.md)；用户决策 [`Q1`](../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md)、[`Q2`](../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md)
- **基线对照副本：** `/tmp/jenny_orch_export_ixSMsS`（merge-base，只读）
- **结论：** **待用户裁定**（`NEED_HUMAN`）。
  - `Q2` 要求的三项返工全部落实：`?null` 合流规则重写、14 个探针逐格手推（与 HEAD 全部一致）、删除 S-4。设计卡本身已可以收尾。
  - 对抗探针另外发现两件事，都需要用户定方向，不宜再自动返工：
    - 一个基线既有的健全性缺陷 **`D349`**：检查器放行、运行期 `illtyped`。按 v3 规则实现会自然修好它，但它不在用户批准的白名单里。
    - 一处 HEAD 级联条数，v3 规则推不准（`a3`）。这是同一块 `?null` 建模第三次出现边角偏差。按铁律 5，本线建议不再让设计卡逐条枚举 HEAD 的级联细节，改由实施单的 `solver_diff` 零差异门禁兜底。

---

## 1. 主控事实与本线补测

主控事实块复用前轮：`regress --catalog` 一致；全量 `regress`、`patch_census`、`impact_scan`、`fuzz`、`formal_check` 均因零源码改动未跑。本线没有重跑全量门禁，理由是编译器与前两轮相同。本线做了以下几项：

- 在 HEAD 与 merge-base 两侧重跑上轮的 `rework/r01～r10`：结果不变，与卡中表 2 一致。
- 新写 16 个对抗程序（`a1`～`a16`），另做 `D349` 变体 8 个，两侧对照。
- `cd compiler && node tools/docs_audit.ts`：失效链接 0 个（200 个文件）。

## 2. `Q2` 返工项核对

| 项 | v3 落实 | 判定 |
| :--- | :--- | :---: |
| 重写 `?null ⊔ ?int/?float` | 新增无自然型的 `?opt_int` / `?opt_float`，配合 `hasNaturalType` 整侧门控 Phase 2b，由外部约束三分（`T?` 接受 / 非可空报 E0345 / 无约束报 E0312），规则 N、规则 P | ✅ |
| 手推 `r01`～`r10`、`s01`～`s04` | §3.1.3 表 2 逐格写出推导。本线逐格复核：13 格与 HEAD 一致，`s03` 按 `Q1` 选 A 改报 E0313 | ✅ |
| 删 S-4，`s04` 保持 2 条 E0345 | 卷首铁律、规则 N.2（无外层 want 的 `if` 壳在壳 span 报第 1 条，`null` 叶子不置 `errored`）、§3.5、白名单均已改；`grep "2→1"` 无残留 | ✅ |
| `d348` 探针名、`D318` 描述 | 全卡 5 处统一为 `d348_shell_cast_recv.jn`；`D318` 改为“类型集形参上的用户 `impl` 关联函数 `T.mk(...)`” | ✅ |

## 3. 对抗探针（v3 规则 vs HEAD）

`a1`～`a16`：`fn f(c: bool, x: i64, o: i64?) -> i64 { … }` 的函数体，两侧结果相同：

| # | 程序 | HEAD | 按 v3 规则 | 一致 |
| :-: | :--- | :--- | :--- | :-: |
| a1 | `val a = if c { null } else { x }` | E0311 + E0312 + E0345（壳） | 壳 E0345 + `null` 叶子 E0312（E0311 在求解器外） | ✅ |
| a2 | `(if c { null } else { x }) == o` | E0345 ×1（壳） | 壳 1 条，可空对侧不追加 | ✅ |
| **a3** | `(if c { null } else { x }) == null` | **E0345 ×1**（壳），两个 `null` 都不再报 | 壳 E0345；臂内 `null` 叶子没有置 `errored`、也没有外部约束 → Phase 2c 报 E0312；对侧 `null` 叶子同样报 E0312 | ❌ 条数 |
| a4 | `(match …) == 1` | E0345 ×1（叶子） | `match` 不发壳级报错，叶子 1 条 | ✅ |
| a5 | `[null, x] == [1, 2]` | E0345 ×1 | 1 | ✅ |
| a6 | `((if c { null } else { 1 }) ?? 2) == 3` | 接受 | 接受（对侧兜底后下推） | ✅ |
| a7 | 语句位 `(if c { null } else { 1 }) ?? 2` | E0312 ×1 | E0312 ×1 | ✅ |
| **a8** | `return (if c { null } else { 1.5 }) ?? 2` | **零诊断**（`jrt` 走 `1.5` 分支 `illtyped`） | 规则 N.1：`?opt_float` 遇 `i64?`，浮点叶子报 **E0313** | ❌ 接受→拒绝（见 `D349`） |
| a9 | `null == null` | E0312 ×2 | E0312 ×2 | ✅ |
| a10 | `(null, 1) == (null, 2)` | E0312 ×2 | E0312 ×2 | ✅ |
| a11/a12 | `(o, 1) == (null, 2)` / `(1, null) == (2, o)` | 接受 | 接受 | ✅ |
| a13 | `[null] == [1]` | E0345 ×1 | 1 | ✅ |
| a14 | `g(if c { null } else { 1 })`（`g(v: i64?)`） | 接受 | 接受 | ✅ |
| a15 | `(if c { null } else { 1 }) == (if c { 2 } else { null })` | E0312 ×2 | E0312 ×2 | ✅ |
| a16 | `(if c { null } else { x }) == x` | E0345 ×2 | 2 | ✅ |

16 格里 14 格一致，规则 N、规则 P 的主体模型站得住。不一致的两格如下。

- **a3（条数）：** HEAD 在壳报出 E0345 之后，对同一比较里其余的 `null` 一律不再级联报错。v3 只把这种“已报实体错误不级联”写在 E0347 上（沿用 `D34`），没有推广到壳级 E0345。按卡实现会多报 1～2 条 E0312。这是 HEAD 的级联抑制细节，可以在 v3 的 `errored` 机制上补一条“壳级已报则同组 `null` 不级联”来对齐。属于局部补充，不改模型。
- **a8（`D349`）：** 见 §4。

探针：[`rework2/`](../design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/)（`a3_null_shell_cmp_null.jn`、`a8_coal_ctx_variants.jn`、`d349_null_float_into_nullable_int.jn`、`run.sh`）。

## 4. 新登记台账：`D349`（基线既有，范围外，不计入本单 `soundness_defects`）

**现象：** 以下写法 `jenny check` 零诊断，`jrt` 运行到 `1.5` 分支时报 `illtyped：number 不能定型为 i64`：

- `val r: i64? = if c { null } else { 1.5 }`
- `return (if c { null } else { 1.5 }) ?? 2`（函数返回 `i64`）
- `match` 臂同形；臂顺序互换也一样漏报

这违反 core/01 §1.1 第 4 条“浮点字面量出现在整数上下文报 E0313”。对照组：`val r: i64 = if c { 1 } else { 1.5 }`、`o ?? 1.5` 都正确报 E0313。merge-base 副本同样零诊断。

**与本单的关系：**
- v3 规则 N.1（`?opt_float` 遇 `U?`、`U ∈ Int`，对浮点叶子报 E0313）在实现时会自然修好它。
- 但卡里的“预期差异封闭清单”写明“清单外差异必须为 0”，`D349` 不在清单里。实施单照卡实现，`solver_diff` 会把它当作预测外差异拦下。
- 它和 `D347` 性质相同（HEAD 误收、规范明确要求拒绝）。`D347` 当时是经用户 `Q1` 批准后才进白名单的，所以 `D349` 也需要用户点头。

编号经 `node tools/ledger_seq.ts alloc D 1 --task T-20261202-slice-c-solver-design` 领取（`D349`），`compiler.md` 总览行与详情卡片已补（只追加）。

## 5. 处置建议（铁律 5）

`?null` 与数值字面量合流这一块，已经连续三轮出现边角偏差：v1 写错码，v2 规则过宽，v3 漏了级联条数。偏差根源在 HEAD 本身：它的诊断条数来自多趟求值互相抑制，本来就没有统一规则。设计卡用规则去逐条复现它，必然越补越细。

本线建议本单就此收尾，剩余工作交给实施阶段：
1. 设计卡已给出的主体模型（`?opt_*`、`hasNaturalType` 门控、三分外部约束）作为 `C-1` / `C-2` 的依据；
2. HEAD 的级联条数细节（含 `a3`）不再要求设计卡枚举，由 `C-2` 的 `solver_diff` 零差异门禁兜底，实施中逐条对齐 HEAD；
3. `D349` 作为第 3 项按规范改正，列入 `C-2` 白名单，随 `C-2` 关闭。

以上三条写进交接单的补充要求（step0_notes），起草 `C-1` / `C-2` 实施单时据此更新设计卡。

## 需留意事项（告知）

1. 新登记 `D349`（基线既有健全性缺陷：`null` 与浮点字面量同壳合流后进入 `i64?` 或经 `??` 产 `i64` 时，检查器漏报 E0313，`jrt` 运行期 `illtyped`），待用户裁定是否随切片 C `C-2` 关闭。
2. 设计卡 v3 在 `a3`（`(if c { null } else { x }) == null`）上会比 HEAD 多报 E0312：HEAD 在壳级报出 E0345 后，同组 `null` 不再级联报错。需在实施单补“壳级已报则不级联”的规则，或交 `solver_diff` 兜底。
3. `D347`、`D348` 仍开放，已按 `Q1` 排入切片 C，本轮不重复计入。

## 流程摩擦

无。
