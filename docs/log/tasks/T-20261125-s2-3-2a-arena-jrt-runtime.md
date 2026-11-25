# T-20261125-s2-3-2a-arena-jrt-runtime：`S2.3-2` 第 1 单——Arena `jrt` 运行期语义

- **Agent：** `agy-code`
- **状态：** 🚧 进行中（第 0 步设计卡 v2 已按 R1～R6 与决策 Q1 修订，待独立复核）
- **来源：** [`docs/handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md`](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)
- **分支和起点：** `orch/T-20261125-s2-3-2a-arena-jrt-runtime`，`10a4b610`（对照基准 `origin/develop`；本轮基于 Q1 拍板提交 `10b57061` 修订）
- **完整共用结构设计卡（覆盖 2a + 2b 两单）：** [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md)

---

## 第 0 步设计卡摘要（v2，已合入 R1～R6 与决策 Q1）

完整四项内容（基准与现状实测、消费方核对、触点清单、按 AST 消费点与运行期不变量清点的失败关闭防线清单、验收矩阵、26 条 `exec: skip` 与 P-35 用例去向、台账扫描、分批与 12 刀撤回变异、决策 Q1 拍板结论及第 2 单预留框架）均已落盘至 [`docs/plan/s2_3_2_arena_jrt_design.md`](../../plan/s2_3_2_arena_jrt_design.md)。此处摘录核心口径供快速审阅：

### 1. 改什么
- **中立层单一真值源下沉（防坑 2，R3 选方案 (a)，零检查器结论漂移）**：新增 `compiler/src/core/safe_scope.ts` 与 `compiler/src/core/arena_access.ts`（**均只 import `core/ast.ts` / `frontend/span.ts`，零 `verify/` 反向导入、零新增 `core/ → sema/` 依赖**；`lastArenaIndirectionInExpr` 等采用回调注入；Arena 闭集内建方法由 `verify/arena/arena_typing.ts` 与 `backend/js/arena_emit.ts` 直接消费 `sema/builtin_index.ts` 单一真值源）。`core/arena_access.ts` 提供按“父 Core 节点 + 子表达式”判定 `get()` 借用/复制角色的唯一函数 `classifyArenaGetRole`，`borrow_cfg/ir.ts` 为 `BcStmt("bind")` 补可选 `srcStmt`，`verify/ownership_checker.ts`（`:361`/`:1335`/`:2045–:2061`）经 `BcExpr.src`/`BcStmt.srcStmt` 强制改用该函数并与 `gen.ts` 共用（显式定性 `val r: T = p.get()?`、`var r = p.get()?`、`val r = own p.get()?`、带括号写法、`??` 右侧 5 类边界，并以 `impact_scan` 零漂移 + 全量语料一致性测试双锁）。
- **Arena 运行期本体（防坑 1，R1/R2 对齐规范）**：新增 `compiler/runtime/arena_rt.ts`，实现全局分段 `ArenaTable`（LIFO 复用、`owner_domain` 校验、**R1 销毁先 `entry.gen++` 再判 `entry.gen >= arenaGenCap` 饱和退役永不入栈**、**R2 校验谓词严格只用三条规范条件 `ptr !== null && entry.ownerDomain === currentDomain && entry.gen === ptr.gen`，`entry.state === "Live"` 仅作通过后的内部断言**、`BORROW_COUNT_OVERFLOW` 上限 `u32::MAX`、`cap < 0` 先按临时措施 [`T14`](../../ledger/compiler.md) 抛 `Fault("OUT_OF_MEMORY")` 并登记缺口 [`G-37`](../../ledger/spec_gap_ledger.md)）、首块头部侧表（`active_muts` / `active_reads` / `active_slice_reads` 区间求交）、可观测释放的 `ArenaChunk`（释放后置 `freed = true` + `cell.dead = true` 且零钩子不调 `dropValue`）、`BumpArena` 三步销毁与 `KR` 延迟释放、`ArenaGuardV`（作为 `GuardV` 第 3 通道挂接 `S2.2-3` §2.6 `dropValue` 单一出口释放）、`ARENA_STALE_ACCESS` 诊断事件（归 F 类故障，带逻辑点位、`(idx, gen)` 与 `@safe` 位置/理由）、默认轨/可选轨/直访轨完整冲突分流；`jrt.ts` 仅加薄胶水并从 `BUILTIN_ERRORS_ALL` 派生登记 `ArenaError`。
- **后端单一发射出口与显式声明的唯一例外（R4）**：新增 `compiler/src/backend/js/arena_emit.ts`（`ArenaEmitter` + `ArenaElidePolicy`，本单挂 `NO_ELIDE_POLICY`，不实现第 2 单开关）；所有静态类型为 `arena` 胖指针的访问全部经 `ArenaEmitter.emitAccess` 发出；**显式声明唯一封闭例外**：`val m: []T = s.get_mut()?` 派生的 `m[i]` 因静态类型擦除为普通 `[]T`，其单元素写检查点与单元素 `mut` 借用由 `jrt` 经 `Loc.arenaSliceElem` 动态触发，在第 2 单中明确声明为**不可消除**。`run.ts` 扩展 `BumpArena` / `arena` 样本合成（含递归防环、`TypeAliasDecl` 与跨模块结构）；**按 Q1 A5(i)-B 不改 `spec_corpus.ts`**。
- **语料与测试**：清零 26 条指向 `S2.3-2` 的 `exec: skip`（21 真跑 + 5 泛型辅助改标 `exec: driver`，其中 `W0307-P2.jn` 按 Q1 A5(i)-B 保留原 `test` 块并补等价自由函数真跑，同时在 `exec_tests.ts` 直接运行该 `test` 块）；落地 `b01`～`b04`、P-35 P1～P11、N19、T1～T5、T12、T12b、反例运行级格 `ANV-1`～`ANV-8`、`ArenaError.error_code` 单测、R3 一致性守卫、独立性导入守卫与 12 刀撤回变异（M1 用表项已复用格、M2 用 Live+gen 匹配异域注入格、M5 用调小 `arenaGenCap` 退役后新分配不得拿同 `idx` 格）。
- **规模与熔断**：Batch 1 若超过约 40 分钟立即停下经 `NEED_HUMAN` 报再拆方案，绝不自行缩小范围（铁律 8）。

### 2. 不改什么
- 不实现 `next/04 §4.5` / `§9.2` 检查消除与开关差分（A6 属第 2 单，本单只预留 `ArenaElidePolicy` 接口，留第 2 单 `T-20261125-s2-3-2b-arena-elide-diff`）。
- 不改语言规范的语义规则；按决策 Q1 A1-A，本单不同步 `runtime/03 §1`（已登记 `G-35`）；按 Q1 A5(ii)，不写任何把 `BumpArena.new` 负 `cap` 行为锁死为规范的语料（已登记 `G-37` 与 `T14`）。
- 按决策 Q1 A5(i)-B，不改 `compiler/tools/spec_corpus.ts` 的 `ld.tests` 行为，不影响 `E0106-P8`～`P13` 等非 Arena 含 `test` 块语料。
- 不改检查器（`verify/`）对既有语料的任何判定结论（仅做纯分类器向 `core/` 搬迁与 `ownership_checker.ts` 接入，锁 `impact_scan` 零差异）；`backend/js/`、`runtime/` 与 `core/` 严禁新增任何 `verify/` 导入。
- 不实现跨线程移交（`P-21 丙`）、`gc` 运行时（`S2.4`，故 T6 保持 skip）、`@tls static`（故 T7 保持 skip）、`async`/`.await`（故跨 `.await` 语法格保持 skip）。
- 不做 `S2.3-3` 的矩阵扩格与 fuzz 算子；不修复台账中与本单根因独立的既有项（`D78`、`D79`、`D127`、`D138`、`D146`、`D147`、`D170`、`D215`、`D242`、`D245`、`D251`、`D252`、`D256`～`D258` 等）。
- 不改编排器与钩子脚本。

### 3. 失败关闭（FC）防线摘要（详表见设计卡 §5，零未决项）
- **运行期不变量（FC-1～FC-11）**：认不出的 Arena 操作/方法拒收；`KR` 下溢内部断言；侧表摘除未命中内部断言；访问已释放块 `Violation("UAF")`；校验严格用规范三条谓词且通过后断言 `entry.state === "Live"`（R2）；`owner_domain` 失配判失效；守卫双释 `DOUBLE_DROP` / 漏释 `LEAK`；块释放零钩子不调 `dropValue` 断言；`KR` 满报 `BORROW_COUNT_OVERFLOW`、销毁先 `gen++` 达 `arenaGenCap` 永久退役（R1）；未知/不符值种类断言或 `TypeConfusion`；`BumpArena` 重复析构 `DOUBLE_DROP`。
- **AST 消费点系统清点（FC-12～FC-18）**：覆盖 `NewExpr(arena)`、`CallExpr`（静态/内建/穿透/`alloc_slice_fill` 负长溢出报 `ARENA_SLICE_BAD_LENGTH`、`BumpArena.new` 负 `cap` 暂按 `TEMP(T14)` 报 `OUT_OF_MEMORY`）、`FieldExpr`/`UnaryExpr(*)`/`IndexExpr`（越界 `INDEX_OUT_OF_BOUNDS`）、`AssignStmt`/`LValue`/`PlaceCall`/`op=`（R5 定锤：`jrt` 不复判 `ptr.mut === true`，与 `ANV-4` 一致；`arena str` 写报 `TypeConfusion`、非 `get_mut` `PlaceCall` 报 `Unsupported`、所有 Arena 写必过全侧表写检查点）、`ForStmt`/`ClosureExpr`/`AwaitExpr`（`AwaitExpr` 维持 `Unsupported`）、`MatchExpr`/`IsTestExpr`/`GuardStmt`/`ValStmt`（`is null` C15、`variant` 不脱壳、`bindPayload` 移交 `ArenaGuardV`）、`ReturnStmt`/`PropagateExpr`/`CatchExpr`/`DropStmt`/`TypeQueryExpr`（`retBinding` 不移出 `ArenaGuardV`）。

### 4. 探针维度
1. **胖指针 5 形态（`arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`，含 `null` 与空非空切片）× 操作 × 域 5 态（Live / Free / Pending / Reused / Retired）**；
2. **全部入口（6 写 + 4 读借 + 复制位 + 单字段读 + `get_opt`，含 R3 五种 `get()?` 边界形态）× 6 种冲突状态（无 / 同对象读 / 同对象写 / 同域不同对象 / 切片区间相交 / 切片区间不相交）**；
3. **10 类出口形态 × 12 类持有形态的 `KR` 与侧表恰好释放一次**；
4. **反例运行级验证（`ANV-1`～`ANV-8`：`E0322`、`E0328`、`E0345` 窄化禁令、`E0324` 静态拦截、`E0202`、`E0211`、`E0329`、`E0216` 经 `--unchecked` 送入 `jrt`）**；
5. **12 刀撤回变异（含 R1 M5 / R2 M1、M2 隔离格）、R3 借用位一致性测试与独立性导入守卫**。

### 5. 第 0 步核实、台账登记与决策 Q1
- 复跑基线探针 `b01`～`b04`：`check --allow-vnext` 全部零诊断，`run --fn main --allow-vnext` 全部 `unrunnable`（失败关闭成立）。
- 导出副本删去 26 条指向 `S2.3-2` 的 `exec: skip` 实跑 `spec_corpus --verbose`：`E0331-P2` 已通过（陈旧 skip），其余 25 条中 4 条 `unrunnable`、20 条 `driver`（含 5 条泛型函数）、1 条 `noentry`（`W0307-P2` 仅含 `test` 块）。
- 规范缺口与临时措施已登记台账：
  - **`G-35`**（[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）：`runtime/03 §1` 落后于 `next/04` + `next/08`，决策 Q1 A1-A 本单不同步；
  - **`G-36`**（[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）：`next/04 §6.6` L568 措辞残留，按 `next/04 §4.1` / `§4.2` 执行；
  - **`G-37`**（[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)）+ **`T14`**（[`compiler.md`](../../ledger/compiler.md)）：`BumpArena.new(cap: isize)` 负 `cap` 规范未定义，本单暂按 `// TEMP(T14)` 抛 `OUT_OF_MEMORY` 失败关闭且不写锁定语料，待用户裁定后退役。
- 决策 Q1（2026-11-25 拍板 A）：A1=A、A2=A、A3=A、A4=A、A5(i)=B、A5(ii)=`G-37`+`T14`、A6=A（留第 2 单）。

---

## `impact-predict`

本单只实现 `jrt` 运行期与 `backend/js/` 代码生成，将 `@safe` 与 Arena 纯分类器无行为漂移地搬迁至中立层 `core/`（`ownership_checker.ts` 经 `BcExpr.src` 改用同一分类器），不改 `spec_corpus.ts`（不影响 `E0106-P8`～`P13`），`W0307-P2.jn` 维持 `expect: -` 零诊断，不改变检查器对任何既有语料的诊断结论：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 流程摩擦

- **第 0 步首轮（已报）**：
  1. 提示词与交接单对设计卡落盘路径描述不一致（已双向兼顾）；
  2. `spec_gap_ledger.md` §4 既有统计滞后 1 条（已校准）。
- **第 0 步返工轮（本轮新增）**：无。
