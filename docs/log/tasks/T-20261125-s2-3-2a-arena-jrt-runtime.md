# T-20261125-s2-3-2a-arena-jrt-runtime：`S2.3-2` 第 1 单——Arena `jrt` 运行期语义

- **Agent：** `agy-code`
- **状态：** 🚧 进行中（第 0 步设计卡已完成，待独立核对）
- **来源：** [`docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md`](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)
- **分支和起点：** `orch/T-20261125-s2-3-2a-arena-jrt-runtime`，`10a4b610`（对照基准 `origin/develop`）
- **完整共用结构设计卡（覆盖 2a + 2b 两单）：** [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md)

---

## 第 0 步设计卡摘要

完整四项内容（基准与现状实测、消费方核对、触点清单、按 AST 消费点与运行期不变量清点的失败关闭防线清单、验收矩阵、26 条 `exec: skip` 与 P-35 用例去向、台账扫描、分批与 12 刀撤回变异、待裁定项 `A1`～`A6` 及第 2 单预留框架）均已落盘至 [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md)。此处摘录核心口径供快速审阅：

### 1. 改什么
- **中立层单一真值源下沉（防坑 2，零检查器结论漂移）**：新增 `compiler/src/core/safe_scope.ts` 与 `compiler/src/core/arena_access.ts`，把 `@safe` 作用域与理由提取、`get()?` 借用/复制位分类（Q12/Q14/E-m1）、6 类写入口与 4 类只读借用入口分类下沉到中立层 `core/`，由 `verify/safe_attr.ts`、`verify/arena/arena_typing.ts` 与 `backend/js/` 共用。
- **Arena 运行期本体（防坑 1，不往 4,884 行 `jrt.ts` 硬堆）**：新增 `compiler/runtime/arena_rt.ts`，实现全局分段 `ArenaTable`（LIFO 复用、`owner_domain` 校验、`gen == u32::MAX` 饱和退役、`BORROW_COUNT_OVERFLOW` 上限 `u32::MAX`）、首块头部侧表（`active_muts` / `active_reads` / `active_slice_reads` 区间求交）、可观测释放的 `ArenaChunk`（释放后置 `freed = true` + `cell.dead = true` 且零钩子不调 `dropValue`）、`BumpArena` 三步销毁与 `KR` 延迟释放、`ArenaGuardV`（作为 `GuardV` 第 3 通道挂接 `S2.2-3` §2.6 `dropValue` 单一出口释放）、`ARENA_STALE_ACCESS` 诊断事件（带逻辑点位、`(idx, gen)` 与 `@safe` 位置/理由）、默认轨/可选轨/直访轨完整冲突分流；`jrt.ts` 仅加薄胶水并从 `BUILTIN_ERRORS_ALL` 派生登记 `ArenaError`。
- **后端单一发射出口与驱动**：新增 `compiler/src/backend/js/arena_emit.ts`（`ArenaEmitter` + `ArenaElidePolicy`，本单挂 `NO_ELIDE_POLICY`，第 2 单零重构接入消除分析器）；`gen.ts` 接入 `BumpArena`、`new arena(a)`、6 写 / 4 读借 / 复制位 / 单字段读 / `for x in s` / 闭包 `mut` 捕获 / `PlaceCall` 与调用级借用即时释放；`run.ts` 扩展 `BumpArena` / `arena` 样本合成（含递归防环、`TypeAliasDecl` 与跨模块结构）。
- **语料与测试**：清零 26 条指向 `S2.3-2` 的 `exec: skip`（21 真跑 + 5 泛型辅助改标 `exec: driver`，其中 3 条非泛型入口真跑）；落地 `b01`～`b04`、P-35 P1～P11、N19、T1～T5、T12、T12b、反例运行级格 `ANV-1`～`ANV-8`、`ArenaError.error_code` 单测、独立性导入守卫与 12 刀撤回变异。

### 2. 不改什么
- 不实现 `next/04 §4.5` / `§9.2` 检查消除与开关差分（留第 2 单 `T-20261125-s2-3-2b-arena-elide-diff`）。
- 不改语言规范的语义规则；`runtime/03 §1` 是否同步按待裁定 **A1** 执行（建议不同步）。
- 不改检查器（`verify/`）的任何判定结论（仅做纯分类器向 `core/` 搬迁，锁 `impact_scan` 零差异）；`backend/js/` 与 `runtime/` 严禁新增任何 `verify/` 导入。
- 不实现跨线程移交（`P-21 丙`）、`gc` 运行时（`S2.4`，故 T6 保持 skip）、`@tls static`（故 T7 保持 skip）、`async`/`.await`（故跨 `.await` 语法格保持 skip）。
- 不做 `S2.3-3` 的矩阵扩格与 fuzz 算子；不修复台账中与本单根因独立的既有项（`D78`、`D79`、`D127`、`D138`、`D146`、`D147`、`D170`、`D215`、`D242`、`D245`、`D251`、`D252`、`D256`～`D258` 等）。
- 不改编排器与钩子脚本。

### 3. 失败关闭（FC）防线摘要（详表见设计卡 §5）
- **运行期不变量（FC-1～FC-11）**：认不出的 Arena 操作/方法拒收；`KR` 下溢内部断言；侧表摘除未命中内部断言；访问已释放块 `Violation("UAF")`；销毁态/`Pending` 访问判失效；`owner_domain` 失配判失效；守卫双释 `DOUBLE_DROP` / 漏释 `LEAK`；块释放零钩子不调 `dropValue` 断言；`KR` 满报 `BORROW_COUNT_OVERFLOW`、`gen` 满永久退役；未知/不符值种类断言或 `TypeConfusion`；`BumpArena` 重复析构 `DOUBLE_DROP`。
- **AST 消费点系统清点（FC-12～FC-18）**：覆盖 `NewExpr(arena)`、`CallExpr`（静态/内建/穿透/`alloc_slice_fill` 负长溢出报 `ARENA_SLICE_BAD_LENGTH`）、`FieldExpr`/`UnaryExpr(*)`/`IndexExpr`（越界 `INDEX_OUT_OF_BOUNDS`）、`AssignStmt`/`LValue`/`PlaceCall`/`op=`、`ForStmt`/`ClosureExpr`/`AwaitExpr`（`AwaitExpr` 维持 `Unsupported`）、`MatchExpr`/`IsTestExpr`/`GuardStmt`/`ValStmt`（`is null` C15、`variant` 不脱壳、`bindPayload` 移交 `ArenaGuardV`）、`ReturnStmt`/`PropagateExpr`/`CatchExpr`/`DropStmt`/`TypeQueryExpr`（`retBinding` 不移出 `ArenaGuardV`）。

### 4. 探针维度
1. **胖指针 5 形态（`arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`，含 `null` 与空非空切片）× 操作 × 域 5 态（Live / Free / Pending / Reused / Retired）**；
2. **全部入口（6 写 + 4 读借 + 复制位 + 单字段读 + `get_opt`）× 6 种冲突状态（无 / 同对象读 / 同对象写 / 同域不同对象 / 切片区间相交 / 切片区间不相交）**；
3. **10 类出口形态 × 12 类持有形态的 `KR` 与侧表恰好释放一次**；
4. **反例运行级验证（`ANV-1`～`ANV-8`：`E0322`、`E0328`、`E0345` 窄化禁令、`E0324`、`E0202`、`E0211`、`E0329`、`E0216` 经 `--unchecked` 送入 `jrt`）**；
5. **12 刀撤回变异（覆盖交接单全部 11 项 + 零钩子解耦）与独立性导入守卫**。

### 5. 第 0 步核实与台账登记
- 复跑基线探针 `b01`～`b04`：`check --allow-vnext` 全部零诊断，`run --fn main --allow-vnext` 全部 `unrunnable`（失败关闭成立）。
- 导出副本删去 26 条指向 `S2.3-2` 的 `exec: skip` 实跑 `spec_corpus --verbose`：`E0331-P2` 已通过（陈旧 skip），其余 25 条中 4 条 `unrunnable`、20 条 `driver`（含 5 条泛型函数）、1 条 `noentry`（`W0307-P2` 仅含 `test` 块）。
- 已知规范出入已核实并登记 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)：
  - **`G-35`**：`runtime/03 §1`（草案 v1）落后于 `next/04` + `next/08`，本单按 `next/04` + `next/08` 实现（是否顺带同步列待裁定 **A1**）；
  - **`G-36`**：`next/04 §6.6` L568 确认为 `S2.3-1d` 措辞残留而非语义冲突，按 `next/04 §4.1` / `§4.2` 执行。

---

## `impact-predict`

本单只实现 `jrt` 运行期与 `backend/js/` 代码生成，并仅将 `@safe` 与 Arena 纯语法/定型分类器无行为漂移地搬迁至中立层 `core/`，不改变检查器对任何既有语料的诊断结论：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 流程摩擦

1. **提示词与交接单对设计卡落盘路径的描述不一致**：编排第 0 步通用提示词要求“在任务日志 `docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md` 里写设计卡”，而本单交接单明确规定“设计卡写 `docs/plan/s2_3_2_arena_jrt_design.md`，覆盖 `S2.3-2` 两单”；处理方式为将完整两单共用设计卡写入 `docs/plan/s2_3_2_arena_jrt_design.md`，同时在任务日志中保留设计卡核心摘要（改什么、不改什么、FC 清单、探针维度）与 `impact-predict` 块并建立双向链接，兼顾两边要求。
2. **`spec_gap_ledger.md` §4 既有统计计数已滞后 1 条**：核对 `docs/ledger/spec_gap_ledger.md` 时发现正文表格已有 `G-01`～`G-34` 共 34 条（`G-34` 已验收关闭但 §4 仍停留在 2026-11-23 `G-33` 后的“合计 33”）；本步新增 `G-35`、`G-36` 时一并将 §4 统计按表格实际行数修正为 36 条（并在统计标题注明校准）。
