# 任务日志：T-20261126-s2-3-3-arena-closeout

- **Agent**：`agy-code`（实施线）
- **状态**：🔎 自检通过，待独立验收
- **来源**：交接单 [`T-20261126-s2-3-3-arena-closeout.md`](../../handoff/T-20261126-s2-3-3-arena-closeout.md)；批次计划 [`B-20261126-s2-3-3-arena-closeout/plan.md`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md)；总计划 [`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md) §4（`S2.3-3`）
- **分支与起点**：`orch/T-20261126-s2-3-3-arena-closeout` @ `032d744e`（对照基准 `origin/develop` @ `ad81ed1e`）
- **阶段**：编码完成并自检通过，待独立验收
- **用户决策记录（2026-11-26 Q1 选 B）**：
  1. **Q1（`G-39`）**：允许临时链式 `p.get_mut()?.m(...)`（`arena(mut) T`）与 `h.get_mut()?.m(...)`（`handle T`）作调用作用域可写 `mut self` 接收者，**直接并入本单修复**（含规范回填 + 检查器 + `jrt` 核验 + `arena`/`handle` 双侧语料）；
  2. **Q2（`G-40`）**：维持 `is null` / `match null` 仅限 `T?`（`arena`/`handle` 报 `E0345` 并统一用 `== null` / `!= null` 判空），本单回填规范并补双侧反例语料；
  3. **Q3（35 号 `A11-P1`）**：迁移 `A11-P1` 补 `: Node` 与 `rt=A11-P1` 运行入口，与 `A11-N1`/`A12-N1`/`A15-N1` 一同翻为 `mode=run`。

---

## 第 0 步设计卡

### 0.1 起点复测对照（vs 交接单 `3ae67217`）

全部数字均为 `HEAD`（`032d744e`）实测结果：

| 指标 | 交接单记录（`3ae67217`） | 本轮起点实测（`032d744e`） | 差异与说明 |
| :--- | :--- | :--- | :--- |
| `E0322`–`E0329` 语料总数 | 60（全 `mode: run`） | **60**（全 `mode: run`；含 54 条 Arena + 6 条 `E0326` rcheck） | 一致；分布：`E0322` 11(5P/6N)、`E0323` 2(1P/1N)、`E0324` 14(1P/13N)、`E0325` 5(2P/3N)、`E0326` 6(2P/4N)、`E0327` 4(1P/3N)、`E0328` 4(1P/3N)、`E0329` 14(5P/9N)。关联码：`E0331` 3(1P/2N)、`W0306` 5(1P/4N)、`W0307` 5(2P/3N) |
| `E0322`–`E0329` 中 `exec: skip` | 仅 `E0329-P5`（1 条） | **1 条**（`E0329/E0329-P5/case.jn:6`，纯 `.jni` 外部蓝图无实现体） | 一致 |
| 35 号公理示例（`k0_axiom_examples.ts`） | 共 74，`run 37/37`、`gap 3`、`parse 34` | **共 74：`run 37/37` pass、`gap 3`、`parse 34`**（34 条全过 parse） | 一致。实测 4 条 Arena `parse` 条目：`A11-N1` 实得 `E0322`（预期 `E0322`）、`A12-N1` 实得 `E0327`（预期 `E0327`）、`A15-N1` 实得 `E0322`（预期 `E0322`）、**`A11-P1` 实得 `E0311`**（预期 `-`，原因：L831 写 `val n = node.get()?` 未写 `: Node` 声明类型注解，列入 `## 待裁定项` Q3） |
| `skip_gate --census` 汇总 | `gated 40 / 1`，`S2.3–S4.1: 4`、`S3.4: 36` | 全仓 2279 单元 / 641 接受：`reported 107 / 2`、**`gated 35 / 1`**、`external 130 / 79`、`capability 99 / 0`；`gatedByOwner`：**`S2.3–S4.1: 4`**、**`S3.4: 31`**、无归属 0 | **差异**：`S3.4` 由 36 降为 31（前序批次 `D245` / `@tls static` 落地消去 5 条），`gated` 总数由 40 降为 35；接受单元唯一 `gated` 仍为 `gated/E0221 1`（`E0517-P2`），`S2.3–S4.1` 仍为 4 条 |
| 三张健全性矩阵（`soundness_matrix.ts`） | 未列起点格数 | `E27` **1169**（接受 376，mismatch 0，skip 0）；`E28` **3229**（接受 1449，mismatch 0，skip 1 `r14/Z7 parse`）；`E29` **849**（接受 310，mismatch 0，skip 0）；Arena 格 **0** | 已补齐起点精确格数 |
| `fuzz.ts` 算子 | 0 个 Arena 算子 | 总计 **30** 个算子（`LEGACY_OPS` 16 + `S2.1b-5` 结构 4 + `S2.2-4` handle/rcheck/placeCall/borrow 10），Arena 算子 **0** | 批次种子池 [`B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json) 为 `[775151000, 775152000]`，Task 1 已用 `775151000`–`775151002`，本单从 `775151003` 起用 |

---

### 0.2 `gated` 逐点清点与清理方案

**检索口径**（供验收线同口径复核）：
- 检索目录：`compiler/src/`
- 检索命令：`grep -rn '"gated"\|GATED_CTOR_OWNER\|gatedOwnerOfHost\|lastGated' compiler/src/`

全仓共 **2 张归属映射表 + 6 处 `skip(..., "gated", ...)` 调用点**（另有 `S3.4` 并发/线程局部类跳过点不在 `S2.3` 范围，维持不变）：

| # | 文件与行号 | 规则 / 符号 | 现状与实测触发情况 | 清理方案（根治，非转移标签） | 规范依据 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | [`skip_audit.ts`](../../../compiler/src/verify/skip_audit.ts#L43-L50) | `GATED_CTOR_OWNER` / `gatedOwnerOfHost` | `GATED_CTOR_OWNER` 残留 `arena: "S2.3"`；`gatedOwnerOfHost` 残留 `if (name === "BumpArena") return "S2.3"`（`DEFERRED_CTORS`/`DEFERRED_HOSTS` 已在 `S2.3-1a/1b` 移除 Arena） | 删除 `arena: "S2.3"` 与 `BumpArena` 分支；`S2.3` 从 `gated` 归属表彻底清零 | `next/04` 已全量实施 |
| 2 | [`decl_check/context.ts`](../../../compiler/src/verify/decl_check/context.ts#L218) / [L721](../../../compiler/src/verify/decl_check/context.ts#L721) | `lastGatedOwner` | 默认兜底串写 `"S2.3–S4.1"`；`t.ctor === "arena"` 已递归进入 `t.inner` 不走 `gated` | 兜底串更新为 `"S2.4–S4.1"`（仅剩 `gc` / `shared` / `raw`） | `next/04`、`core/01` |
| 3 | [`decl_check/unprovable.ts`](../../../compiler/src/verify/decl_check/unprovable.ts#L53) / [L77, L86, L112, L174](../../../compiler/src/verify/decl_check/unprovable.ts#L77-L174) | `probeRef` / `unprovable` | 实际仅匹配 `DEFERRED_CTORS`（`gc`/`raw`/`shared`）与 `DEFERRED_HOSTS`（无 `BumpArena`），但兜底归属串残留 `"S2.3–S4.1"` | 兜底串更新为 `"S2.4–S4.1"` | `next/04` |
| 4 | [`decl_check/compat.ts`](../../../compiler/src/verify/decl_check/compat.ts#L117) | `compat/ref` | `isArenaRef(want)` 已在 `:100` 与 `:113` 完成 `E0345`/`E0324`/`W0306`/`E0216` 精确判定；`:117` 只剩 `gc`/`shared`/`raw`，兜底串写 `"S2.3–S4.1"`，且 `:136` 残留过期注释“带品牌 `arena('a)`” | 兜底串更新为 `"S2.4–S4.1"`，清理 `:136` 过期品牌注释 | `next/04 §4.1`、`P-35` |
| 5 | [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L1418) | `bind-ann` | 触发条件为 `ty.kind === "unknown"`；`borrow_cfg/build.ts:179-188` 已把 5 种 Arena 形态全映射为 `ARENA_*` 哨兵、`BumpArena` 映射为 `name("BumpArena")`，Arena 均不落入此处 | 仅修正说明串 `[S2.3–S4.1：...]` → `[S2.4–S4.1：gc / shared / raw ...]` | `next/04 §4.1` |
| 6 | [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L3188-L3191) | `E0214` | 触发条件为 `deferredIn(b.ty)`；实测探针确认 `own d.a`（`BumpArena` 字段）已报 `E0214`、`own p.kind` 已报 `W0203`，Arena 无 `unknown` | 仅修正说明串 `[S2.3–S4.1：...]` → `[S2.4–S4.1：gc / shared / raw ...]` | `core/02 §2.1`、`next/04 §4.1` |
| 7 | [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L4140-L4156) | **`E0221`（全部 4 条 `[S2.3–S4.1]` 实测命中点）** | **关键发现**：`skip_gate --census` 中全部 4 条 `[S2.3–S4.1]` 均来自此行：<br>• `[REJ] E0202-N78.jn:12`、`E0202-N82.jn:18`、`E0202-N89.jn:18`（`drop h`，`h: heap dyn Tr`）<br>• `[ACC] E0517-P2.jn:9`（`drop self.a`，`self.a: Y` 泛型形参）<br>**根因**：`E0221` 在 `hasUnknown(this.model, t, this.curTypeParams)` 为真时一律记 `gated`，把三类语义混为一谈：① 真正延期类型 `deferredIn(t)`（`gc`/`shared`/`raw`）；② `heap dyn Tr`（`t.kind === "star"` 内含 `dyn`，规范 `core/02 §3.4` 明文属 `UniqueMove ∧ NeedsDrop`、合法可 `drop`，`hasUnknown` 未把 `star(name("dyn"))` 视为已知）；③ 泛型形参 `Y`（`core/02 §3.4` 第 6 条明文规定泛型形参 `drop x` 经 `drop_fn` 合法，不是延期跳过）。同时，5 种 Arena 胖指针均已 `hasUnknown === false` 且 `classify === "trivial"`，实测探针 5 种全部精确报 `E0221`，`drop a`/`drop d` 0 诊断通过 | 仅当 `deferredIn(t)` 为真时记 `skip("E0221", "gated", "[S2.4–S4.1：含 gc / shared / raw 的类型，随各域放开补类型]")`；`star(dyn)` 识别为已知 `UniqueMove`（合法可 `drop`），泛型形参按 `core/02 §3.4` 第 6 条视为合法泛型 `drop`（不记 `gated`）。**实测效果**：接受单元 `gated` `1 → 0`，`S2.3` 归属 `4 → 0`，总 `gated` `35 → 31`（全归 `S3.4`），**0 条语料诊断变化** | `core/02 §3.4`、`next/04 §4.1` |

---

### 0.3 改什么 / 不改什么 / 平行状态表核查

#### 改什么
1. **`gated` 清零**：修改上表 7 处（`skip_audit.ts`、`decl_check/{context,unprovable,compat}.ts`、`ownership_checker.ts`），移除 `S2.3` 归属、根治 `E0221` 误标 `heap dyn` / 泛型形参为 `gated`。
2. **`D261` 修复与语料补齐**：
   - [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L1395-L1400)：删去 `(st.srcStmt.kind === "VarStmt" && cls.call.method === "get")` 例外分支，与 `core/arena_access.ts` `classifyArenaGetRole` 100% 归一；
   - [`jrt_tests.ts`](../../../compiler/tests/runtime/jrt_tests.ts#L1926) / [L1983-L2007](../../../compiler/tests/runtime/jrt_tests.ts#L1983-L2007)：更新 R3 一致性守卫标题与断言（`!dLines.includes(7)`，实现 0 非对称）；
   - 新增正例语料 `compiler/tests/spec_corpus/E0202/E0202-P*.jn`（覆盖 `var r: Node = p.get()?; drop a; return r.kind` 及 `jrt` 精确返回值断言）。
3. **三张健全性矩阵扩格（[`soundness_matrix.ts`](../../../compiler/tools/soundness_matrix.ts)）**：新增 `E27` `AV/`（约 24 格）、`E28` `AT/`（约 48 格）、`E29` `AR/`+`AL/`（约 64 格），总计约 **136 格**，接受格全部进 `jrt` 做精确返回值 / 故障码断言。
4. **`fuzz.ts` 扩充 Arena 算子（[`fuzz.ts`](../../../compiler/tools/fuzz.ts)）**：新增 9 个 Arena 算子、按作用域类型挑选目标、R5b 终止语句守卫、`ARENA_RULE_CODES` 逐算子命中统计；使用本批次新种子（`>= 775151003`）跑 `N=300` × 3 + 1 种子 `N=500` 并登记至 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json)。
5. **35 号公理示例翻转（[`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md) + [`k0_axiom_examples.ts`](../../../compiler/tools/k0_axiom_examples.ts)）**：`A11-N1`、`A12-N1`、`A15-N1` 直接由 `mode=parse` 翻为 `mode=run`；按 Q3 裁定将 `A11-P1` 迁为 `val n: Node = node.get()?` 并补充 `rt=A11-P1` 运行入口（覆盖正常读取与 `drop a` 后返回 `ArenaError.Invalid`）翻为 `mode=run`；同步 §5/§6 汇总表（`run` 37 → 41、`parse` 34 → 30）。
6. **反例运行级验证工具扩展与全量逐条验证（[`ref_exec.ts`](../../../compiler/tools/ref_exec.ts) + [`exec_tests.ts`](../../../compiler/tests/runtime/exec_tests.ts)）**：补齐 Arena 捕获标签与全量 101 条 Arena 反例逐条归类表，补足 `E0323`/`E0325`/`E0327` 及跨包 `@safe` 可执行验证缺口。
7. **`G-39` 落地（按用户 Q1 裁定 B 并入本单）**：允许临时链式 `p.get_mut()?.m(...)`（`arena(mut) T`）、`p.get_mut()?.f.m(...)`、`s.get_mut()?[i].m(...)` 与 `h.get_mut()?.m(...)`（`handle T` / `handle(own) T`）、`h.get_mut()?.f.m(...)` 作调用作用域可写 `mut self` 接收者：
   - 规范回填：[`next/04 §4.2`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md#L361)（写入入口 #1 补列默认轨 `p.get_mut()?.m(...)` / `s.get_mut()?[i].m(...)`）、[`next/05 §4.1`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md#L347)（补列临时链式 `h.get_mut()?.m(...)` 作用域与析构解锁）、[`core/02 §3.5`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md#L283-L287)（内建位置调用白名单同步覆盖 `arena(mut) T` / `arena(mut) []T` 单元素及 `mut self` 接收者）；
   - 编译器与 `jrt`：[`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L3383) `placeWriteError` 在 `target.kind === "mut_use" && target.mutSelfRecv === true` 时识别 `cur.kind === "call"` 的 `get_mut()` 接收者并复跑后置 `steps` 视图/只读 guard 扫描；复核 [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L536) `isWholeArenaMutSlice`（保障 `s.get_mut()?.push(...)` 仍报 `E0325`）与 [`L3885`](../../../compiler/src/verify/ownership_checker.ts#L3885) `guardAccess`（保障 `h.get_mut()?.consume_own()` 仍报 `E0211`）；复核 [`gen.ts`](../../../compiler/src/backend/js/gen.ts#L4048-L4090) 对 `p.get_mut()?.m()`、`p.get_mut()?.f.m()`、`s.get_mut()?[i].m()`、`h.get_mut()?.m()`、`h.get_mut()?.f.m()` 的 `jrt` 临时 guard 持锁与退出释放；
   - 双侧正反例语料：新增 `arena`/`handle` 双侧可运行正例（含并发借用冲突返回 `ArenaError.Borrowed`/`HandleError.Borrowed`）与反例（`p.get()?.bump()` / `h.get()?.bump()` 报 `E0106`、`ro.get_mut()?.bump()` 报 `E0322`、`s.get_mut()?.mut_slice()` 报 `E0325`、`h.get_mut()?.consume_own()` 报 `E0211`、`take_mut(mut p.get_mut()?)` 报 `E0106`）。
8. **`G-40` 落地（按用户 Q2 裁定 B 并入本单）**：维持 `null` / `some(...)` 模式仅限 `T?`（`arena`/`handle` 报 `E0345_TYPE_MISMATCH` 并统一以 `== null`/`!= null` 判空）：
   - 规范回填：[`core/01 §6` 3a](../../design/archive/v0.2-working-specs/specs/core/01_types.md#L259)、[`next/00 §5.1`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L366)、[`next/04 §4.1`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md#L312)、[`next/05 §1.1–§1.2`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md#L75-L97) 明确内建可空胖指针不适用 `is null` / `match null`（仅适用 C15 `== null`/`!= null`）；
   - 诊断提示与语料：[`decl_check/patterns.ts`](../../../compiler/src/verify/decl_check/patterns.ts#L149) 维持 `E0345_TYPE_MISMATCH`（对内建可空指针补充“请改用 `== null` / `!= null`”提示），新增 `arena` 与 `handle` 双侧 `E0345` 反例语料。
9. **台账与自检汇总**：更新 [`compiler.md`](../../ledger/compiler.md)（`D261` 标“🔎 自检通过，待独立验收”）、[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)（`G-39`/`G-40` 实施完成后标“已回填，待独立验收”）、在任务日志写入 `S2.3` 整体准出自检表，完成后于交接单末尾补“完成情况汇总”。

#### 不改什么
- **不动 `D278` / `D279` / `T14` / `G-37`**（已单列给 `T-20261126-builtin-size-index-faults`）；
- **不动 `G-35`（`runtime/03 §1`）与 `G-36`（`next/04 §6.6` L568 措辞）**（已拍板延后，不扩大本单范围）；
- **不动 `S2.4`（GC：`A9-N1`/`A10-N1`/`A16-P1`/`A16-N1`）与 `S3.x`（并发：`A14-N3`/`A14-N4`、`S3.4` 31 条 `gated`）**；
- **`G-39` 严守 `mut self` 接收者边界**：不放开 `mut` 实参位置写临时 `f(mut p.get_mut()?)` / `f(mut h.get_mut()?)`（保持 `E0106`），不放开 `get()` 只读接收者调 `mut self`（保持 `E0106`），不放开整段可写切片 `s.get_mut()?` 调 `mut self`（保持 `E0325`）。

#### 平行状态表核查
- **结论：0 张新增平行状态表。**
  - `gated` 清理是**删表项**（从 `GATED_CTOR_OWNER` 与 `gatedOwnerOfHost` 移除 `arena`/`BumpArena`）；
  - `D261` 是**删特判**（移除 `ownership_checker.ts:1399` 独有例外，彻底收敛到单一真值源 `core/arena_access.ts` `classifyArenaGetRole`）；
  - `E0221` 修正直接复用现行 `deferredIn` 与 `CoreType` 判定，不新增侧表；
  - `soundness_matrix.ts`、`fuzz.ts`、`ref_exec.ts` 为测试与验证工具，不改变编译器内部状态表。

---

### 0.4 三张健全性矩阵扩格方案

| 矩阵 | 命名段 | 规划格数 | 维度设计（源 × 中转/语境 × 消费/kill 点） | 覆盖规范条款与诊断码 | 接受格 `jrt` 验证方式 |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **`E27`（视图流）** | `AV/` | ~24 | **源**：`arena str`、`arena []Node`、`arena(mut) []Node`、`p.get()?` 含视图字段、`val m = s.get_mut()?`、`@safe` 直访 `p.name`/`s[0..2]`<br>**中转**：直用、`val`/`var` 绑定、结构体包裹、函数参数传递<br>**去向/kill**：函数 `return`（逃逸 `E0328`）、写入外层槽（`E0328`/`E0202`）、作用域内 `drop a`（`E0202`）、重绑 `a`（`E0202`）、调用消费后 `drop a`（合法接受） | `next/04 §4.1–§4.2`、`core/02 §2.3.1`、`E0328`、`E0202` | 每条接受格在 `jrt` 中断言返回值精确等于预期 `i64`/`bool`（含 `str.len`、切片元素求和） |
| **`E28`（类型 / 静态规则）** | `AT/` | ~48 | **类型**：`arena Node`、`arena(mut) Node`、`arena str`、`arena []Node`、`arena(mut) []Node`、`BumpArena`<br>**静态语境**：只读 `arena T` 调 `get_mut()`/`set()`/`@safe` 写字段（`E0322`）、非 `ArenaStorable` 类型含 `String`/`heap`/`BumpArena` 作 `arena T` 或 `new arena(a)`（`E0323`/`E0327`）、`arena(mut)` ↔ `arena` 双向转换与只读窄化（`E0324` / `W0306` / 合法）、`arena(mut) str`（`E0325`）、无 `@safe` 直访字段/下标（`E0329`）、对非 Arena 写 `@safe`（`E0331`）、`own` 移出域字段（`E0214`）、`drop` 胖指针（`E0221`）、`drop` 宿主 `BumpArena`（合法）、`W0307` 无效/多余写法 | `next/04 §4.1–§4.5`、`E0322`–`E0329`、`E0331`、`W0306`、`W0307`、`E0214`、`E0221` | 每条接受格执行 `jrt` 并核对精确返回值，防止“编译放行但 `jrt` 崩/算错” |
| **`E29`（规则 / 生命周期与运行期借用交互）** | `AR/`、`AL/` | ~64 | **轨道**：默认轨（`get()?` / `get_mut()?` / `set()` / `s.get(i)?` / `s.get_mut()?` / `for x in s`）× `@safe` 块级/语句级直访<br>**交互**：`val g = p.get_mut()?`（借用位）vs `var r = p.get()?`（`D261` 复制位）vs `val r = opt ?? p.get()?`（复制位）；kill 点 `drop a` / 重绑 `a` / `mut a` 传参 / 提前结束作用域；**运行期陷阱格**：`drop a` 后默认轨 `get()?` 返回 `ArenaError.Invalid`、`@safe` 直访触发 `ARENA_STALE_ACCESS`；同对象双 `get_mut()?` 返回 `ArenaError.Borrowed`、`@safe` 写撞活跃 `get_mut` 或 `for x in s` 触发 `RUNTIME_BORROW_VIOLATION`；合法写回后二次读核对值更新 | `next/04 §2, §3.2, §4.1–§4.2`、`core/02 §2.3.1`、`37 号` R12、`39 号`、`E0202`、`E0322`、`E0329`、`E0106` | 接受格全量 `jrt` 执行，分别断言：① 正常返回值精确相等；② `ArenaError.Invalid`/`Borrowed` 被 `catch` 捕获并返回约定哨兵码；③ `ARENA_STALE_ACCESS`/`RUNTIME_BORROW_VIOLATION` 精确命中对应故障码 |

---

### 0.5 `fuzz.ts` Arena 算子扩充方案

1. **新增 9 个 Arena 算子**（追加在现行 30 个算子之后，总计 39 个，不影响 `LEGACY_OPS = 16`）：
   - `arena-new`：声明 `var a: BumpArena = BumpArena.new(4096)` 并记录到作用域 Arena 池；
   - `arena-alloc-obj`：从可见 `BumpArena` 分配 `val p: arena(mut) ANode = new arena(a) ANode { v: k, tag: t }`（随机选 `arena` 或 `arena(mut)` 注解，构造 `E0324`/`W0306` 边界）；
   - `arena-alloc-slice`：生成 `val s: arena(mut) []ANode = a.alloc_slice_fill(n, ANode { v: k, tag: t })`（含 `n=0`、正常正整数，偶发只读 `arena []ANode`）；
   - `arena-alloc-str`：生成 `val ts: arena str = a.alloc_str("abc")`（偶发尝试 `arena(mut) str` 触发 `E0325`）；
   - `arena-get-read`：对可见 `arena ANode`/`arena(mut) ANode` 生成 `val r: ANode = p.get()?`、`var c: ANode = p.get()?`（覆盖 `D261`）或 `p.get()?.v`；
   - `arena-get-mut-write`：对可见 `arena(mut) ANode` / `arena(mut) []ANode` 生成 `val g: ANode = p.get_mut()?; g.v = ...`、`p.get_mut()?.v = ...`、`val m: []ANode = s.get_mut()?; m[0].v = ...`（偶发对只读 `arena` 触发 `E0322`，或嵌套双 `get_mut()` 测 `ArenaError.Borrowed`）；
   - `arena-set`：生成 `p.set(ANode { v: k, tag: t })?`（偶发与活跃 `g` 并发测运行期冲突）；
   - `arena-safe-direct`：生成 `@safe(a) { val x: i64 = p.v; p.v = x + 1 }`、`@safe(a) s[0].v = k` 或故意漏 `@safe` 直接 `p.v`（触发 `E0329`）、在 `for x in s` 内写 `s[0].v`（触发 `RUNTIME_BORROW_VIOLATION`）、对非 Arena 写 `@safe`（触发 `E0331`）；
   - `arena-drop-or-rebind`：生成 `drop a`、`a = BumpArena.new(2048)`、`drop p`（触发 `E0221`）、或将 `mut a` 传入辅助函数（测借用/悬垂 `E0202` 与 `ARENA_STALE_ACCESS` / `ArenaError.Invalid`）。
2. **避免 `D154` 式低效命中**：生成器显式维护当前函数作用域内各类型变量池（`arenas`、`arenaObjs`、`arenaMutObjs`、`arenaSlices`、`arenaMutSlices`、`arenaStrs`、`arenaMutGuards`），按目标类型加权选择操作对象，而非随机拼接无类型标识符；默认确保生成程序约 30%～50% 可通过类型检查进入 `jrt` 执行，使运行期路径得到充分压力测试。
3. **R5b 终止语句守卫**：插桩点避开 `return`/`break`/`continue`/`throw` 之后，避免制造无意义的不可达噪声。
4. **逐算子统计与健全性判据**：
   - 新增 `ARENA_RULE_CODES` 集合（`E0322`–`E0329`、`E0331`、`W0306`、`W0307`、`E0202`、`E0214`、`E0221`），按算子输出触发次数、通过检查进 `jrt` 次数、正常结束 / 预期 `ArenaError` / 预期可恢复故障（`ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`、`OUT_OF_MEMORY`）计数。
   - **健全性红线**（沿用现行 `fuzz.ts` `isBad` / `illtyped` 口径）：任何通过前端检查的随机程序在 `jrt` 执行时出现未声明内存/类型违例（`UAF`、`DOUBLE_DROP`、`READ_MOVED`、`LEAK`、`illtyped`）即判为健全性缺陷（目标值：`0`）。
5. **种子池**：使用 [`B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json) 中未使用的种子 `775151003`、`775151004`、`775151005`（各 `N=300`）与 `775151006`（`N=500`），实测后追加登记到 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json)。

---

### 0.6 35 号公理示例翻转方案

对 [`docs/design/specs/tests/35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md) 中全部 `M5` 阶段 `mode=parse` 条目逐条核查：

| 条目 | 现行状态 | 起点实测（`032d744e`） | 本单处置 | 理由 |
| :--- | :--- | :--- | :--- | :--- |
| **`A11-N1`** | `mode=parse`, `expect=E0322` | 实得 `E0322` | **翻为 `mode=run`** | 精确命中 `E0322`（只读 `arena` 禁写） |
| **`A12-N1`** | `mode=parse`, `expect=E0327` | 实得 `E0327` | **翻为 `mode=run`** | 精确命中 `E0327`（非 `ArenaStorable` 禁入域） |
| **`A15-N1`** | `mode=parse`, `expect=E0322` | 实得 `E0322` | **翻为 `mode=run`** | 精确命中 `E0322`（只读 `arena` 调 `get_mut()`） |
| **`A11-P1`** | `mode=parse`, `expect=-` | 实得 **`E0311`**（L831 `val n = node.get()?` 缺 `: Node`） | **已裁定（Q3）：迁 `: Node` + 补 `rt=A11-P1` 并翻 `mode=run`** | 与 `A4-P1`/`A11-N2` 历史迁移同型；`rt=A11-P1` 覆盖有效节点读取与 `drop a` 后 `ArenaError.Invalid` |
| `A9-N1`、`A10-N1`、`A16-P1`、`A16-N1` | `mode=parse`（GC `gc T`） | 涉及 `gc` / `E0109` | **保持 `parse`** | 属 `S2.4`（GC）范围 |
| `A14-N3`、`A14-N4` | `mode=parse`（`FiberLocal<arena Node>`、`WorkPool`、`async`） | 涉及并发语法 | **保持 `parse`** | 属 `S3.x`（并发）范围 |

同步刷新 35 号文末 §5 / §6 统计表，并用 `node compiler/tools/k0_axiom_examples.ts` 验证 `run` 全绿。

---

### 0.7 反例运行级验证全量方案

1. **检索与筛选口径**（供验收线同口径复核）：
   - 语料源：`specCorpus()`（`compiler/tests/spec_corpus/`）+ `corpus35()`（`35_k0_axiom_examples.md`）；
   - 过滤条件：单元 ID 匹配 `/-N\d+/`，且源码匹配正则 `/\barena\b|\bBumpArena\b|\bArenaError\b/`；
   - 起点共检出 **101 条** Arena 相关反例（覆盖 `E0322`–`E0329`、`E0201`、`E0202`、`E0214`、`E0216`、`E0221`、`E0305`、`E0331`、`E0339`、`E0340`、`E0345`、`E0346`、`E0515`、`E0105`、`E0109`、`E0112`、`E0704`、`E0713`、`W0306`、`W0307` 与 35 号）。
2. **起点干跑分布实测（`032d744e`）**：
   - `captured`：**30**（触发 `ARENA_STALE_ACCESS`、`UAF`、`READ_MOVED`、`illtyped`）
   - `otherViolation`：**5**（`E0327-N1/N2/N3`、`E0515-N50`、`A12-N1`——全为 **`LEAK`**！因 Arena 块按设计不调析构钩子，跳过静态 `E0327`/`E0515` 后往域内写入含 `String`/`heap` 字段的对象会在 `drop a` 时真实泄漏，这正是 `E0327`/`E0323` 的运行期后果证据）
   - `otherFault`：**1**（`E0325-N2` 触发 `INDEX_OUT_OF_BOUNDS`）
   - `minorOnly`：**0**
   - `gated`：**9**（`E0704` 并发 / `A14-N3/N4` 等非 `S2.3` 延期项）
   - `parse`：**5**（`E0105` / `E0112` 语法阶段即阻断，无法进 `jrt`）
   - `noConsequence`：**35**（主要是静态策略/提示/不可变约束/无调用入口的反例，如 `W0306`/`W0307`、单函数 `E0322`/`E0324`/`E0329` 绕过静态检查后单次读写未必自相冲突）
   - `unrunnable`：**16**（缺 `main`/入口、多文件纯 `.jni` 桩、仅类型声明的反例）
3. **实施计划**：
   - 在 [`ref_exec.ts`](../../../compiler/tools/ref_exec.ts) 增加 Arena 反例验证入口（或扩展 `--neg` 过滤器与标签分类），将 `ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`、`ArenaError.Invalid`、`ArenaError.Borrowed`、`LEAK`（针对 `E0323`/`E0327`/`E0515` 非 `ArenaStorable` 泄漏后果）纳入结构化分类输出，且**对任何未分类违例失败关闭报错，不静默归入无后果**；
   - 对 101 条反例产出逐条归类摘要，结合现行 [`exec_tests.ts`](../../../compiler/tests/runtime/exec_tests.ts#L3148) 的 `ANV-1`～`ANV-8`（已覆盖 `E0322`/`E0328`/`E0345`/`E0324`/`E0202`/`E0211`/`E0329`/`E0216`），在 `exec_tests.ts` 补齐尚缺端到端后果见证的规则（`E0323`/`E0327` `LEAK` 见证、`E0325` 不可变 `arena str` 见证、以及 `E0329-P5` 跨包+别名+`@safe` 的可执行正例对照——回应 `S2.3-2a` 验收告知 #4）。

---

### 0.8 `D261` 修复方案

- **根因**：[`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L1395-L1400) 在 `S2.3-2a` 为保守维持零漂移而多保留了一条 `(st.srcStmt.kind === "VarStmt" && cls.call.method === "get")` 特判，导致 `var r: Node = p.get()?` 被当作域借用位而阻止后续 `drop a`（报 `E0202`）。
- **规范依据**：[`core/02 §2.3.1`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 第 4 条与 [`37 号`](../../design/specs/tests/37_p20_v3_arena_slice_delta_dry_run.md#L51) R12 明确规定 `var c = x.get()?` 按位复制产出普通局部变量 `c`，不持有域读锁，`drop a` 合法；[`core/arena_access.ts`](../../../compiler/src/core/arena_access.ts) `classifyArenaGetRole` 亦已将其判为 `"copy_slot"`。
- **改动**：
  1. 删除 [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L1399-L1400) 的 `(st.srcStmt.kind === "VarStmt" && cls.call.method === "get")` 分支；
  2. 更新 [`jrt_tests.ts`](../../../compiler/tests/runtime/jrt_tests.ts#L1926) 与 [L1983-L2007](../../../compiler/tests/runtime/jrt_tests.ts#L1983-L2007)，断言 `var r = p.get()?; drop a` 不再报 `E0202`（`!dLines.includes(7)`），彻底消除检查器与 `jrt` 的最后 1 处非对称；
  3. 在 `compiler/tests/spec_corpus/E0202/` 新增正例语料（`var r: Node = p.get()?; drop a; return r.kind`），`jrt` 验证返回精确值。
- **影响面实测**：全仓检索 `grep -rn 'var [^;]*\.get()' compiler/tests/ library/ benchmarks/`，现存语料仅命中 5 条 `handle` 借用用例（`E0202-N33`、`E0339-N161`、`E0106-N7/N22/N44`，均为 `handle`，非 `arena`），**0 条既有语料会因此改变判定**。

---

### 0.9 两项偏严观察逐字核对与定性（新登记 `G-39` / `G-40`）

#### 观察 1：`p.get_mut()?.bump()`（`p: arena(mut) Node`）及对称的 `h.get_mut()?.bump()`（`h: handle Node`）
- **基线 `032d744e` 实测**：
  - `p.get_mut()?.bump()` → **`E0106_READONLY_PARAM_MUTATION`**（`mut self 方法需要 var 或 mut 绑定`）；
  - `h.get_mut()?.bump()`（`h: handle Node`）→ 同样 **`E0106_READONLY_PARAM_MUTATION`**；
  - 根因在 [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L3911) → `placeWriteError`（[L3383](../../../compiler/src/verify/ownership_checker.ts#L3383)），仅接受 `ident`/`self` 根绑定，遇到 `call` 表达式（`p.get_mut()?`）直接按只读接收者拒绝；
  - 对照：`val g: Node = p.get_mut()?; g.bump()`、`p.get_mut()?.kind = 2`、`p.get()?.score()`、`p.get_mut()?.score()` 均 0 诊断通过；且 `jrt` 生成器 [`gen.ts`](../../../compiler/src/backend/js/gen.ts#L4048) 与 [`core/arena_access.ts`](../../../compiler/src/core/arena_access.ts#L172) 已将 `p.get_mut()?.m()` 识别为 `method_recv` 并写好运行期代码。
- **规范逐字摘录**：
  - [`next/04 §4.2`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md#L358-L366)：L358 明文列出只读链式 `p.get()?.m(...)`（Q14）；L360–L366 列出 6 条写入口（`mut self` 方法、`mut` 实参、`mut` 捕获、`val g = p.get_mut()?` 局部可写绑定、`val m = s.get_mut()?` 局部可写切片绑定、单次字段写 `p.get_mut()?.x = v`）——**未明文写不经局部绑定的临时链式 `p.get_mut()?.m(...)` 是合法还是报 `E0106`**；
  - [`core/02 §3.5`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md#L283-L287) 与 [`next/05 §4.1`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md#L347)：PlaceCall 规则明确覆盖左值赋值 `p.get_mut()?.x = v`，同样未明文界定临时 `p.get_mut()?.m(...)` / `h.get_mut()?.m(...)` 的 `mut self` 接收者地位。
- **定性与裁定**：**规范未写明（规则缺口）**，已领号登记为 **[`G-39`](../../ledger/spec_gap_ledger.md)**。2026-11-26 用户决策 Q1 选 B 拍板：**允许临时链式 `p.get_mut()?.m(...)` / `h.get_mut()?.m(...)`（含后置字段与切片单元素下标）作调用作用域可写 `mut self` 接收者，直接并入本单回填规范与修复双侧实现**。
  - **影响面实测**：全仓检索 `grep -rn 'get_mut()?\.[^ =]*(' compiler/tests/` 仅命中 `E0325-N1.jn:10`（内联数组 `as_slice()`，仍报 `E0325`），**0 条既有语料会翻转判定**。

#### 观察 2：`p is null` / `match p { null -> ... }`（`p: arena T`）及对称的 `h is null`（`h: handle T`）
- **基线 `032d744e` 实测**：
  - `p is null`（`p: arena Node`）与 `h is null`（`h: handle Node`）均报 **`E0345_TYPE_MISMATCH`**（`模式 null 要求可空类型 T?，实得 arena Node / handle Node`），位置在 [`decl_check/patterns.ts`](../../../compiler/src/verify/decl_check/patterns.ts#L149)（`provableWrong("nullable")` 仅检查 `ty.kind === "TypeNullable"`）；
  - 对照：`p == null`、`p != null`、`h == null`、`h != null` 均 0 诊断通过。
- **规范逐字摘录**：
  - [`core/01 §6` 3a](../../design/archive/v0.2-working-specs/specs/core/01_types.md#L259) 与 [`next/00 §5.1`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L366)（`R5d`）：把 `null` 模式、`some(...)` 模式与 `== null` / `!= null` 归于“静态类型是可空类型（`U?`，或可空引用 `heap? U` 等）”；
  - [`next/04 §4.1`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md#L312)、[`next/05 §1.1–§1.2`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md#L75-L97) 与 [`P-35`](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md#L355)：将 `arena` 胖指针与 `handle T` 定义为“内建可空”（禁止再套 `?`），并显式允许 `== null` / `!= null`（C15 布尔判等、不做类型窄化），**但未说明 `is null` 与 `match` 的 `null` 臂是否同样按 C15 放行，还是仅限 `T?` 而对 `arena`/`handle` 报 `E0345`**。
- **定性与裁定**：**规范未写明（规则缺口）**，已领号登记为 **[`G-40`](../../ledger/spec_gap_ledger.md)**。2026-11-26 用户决策 Q1 选 B 拍板：**维持 `null` / `some(...)` 模式仅限 `T?`（`arena`/`handle` 报 `E0345_TYPE_MISMATCH`，统一以 `== null`/`!= null` 判空），本单回填规范并补双侧反例语料**。

---

### 0.10 台账扫描（坑 5）

**检索口径**：`docs/ledger/compiler.md`、`docs/ledger/compiler_archive.md`、`docs/ledger/spec_gap_ledger.md`，正则 `/Arena|BumpArena|ArenaError|ARENA_|arena|S2\.3|gated|fuzz/`。

| 台账文件 | 编号 | 状态与本单处置 |
| :--- | :--- | :--- |
| `compiler.md`（现行） | **`D261`** | **本单直接解决**：删 `ownership_checker.ts:1399` 特判 + 更新 `jrt_tests.ts` + 补 `E0202` 正例 |
| `compiler.md`（现行） | `D278`、`D279`、`T14` | **明确不在本单范围**：已排入 `T-20261126-builtin-size-index-faults`（交接单明文排除） |
| `compiler.md`（现行） | `D126` | Arena 行已合入收口；剩余 `gc`/`shared`/`raw` 属 `S2.4+`（本单同步把归属兜底串由 `S2.3–S4.1` 改为 `S2.4–S4.1`） |
| `compiler.md`（现行） | `D127` | `ArenaStorable` 已迁出；剩余“二层函数体重检”属后续泛型单，不在本单 |
| `compiler.md`（现行） | `D154` | 既有 handle `fuzz` 命中率记录——本单设计 Arena `fuzz` 算子时主动吸收教训，采用按作用域类型池选取目标 |
| `compiler.md`（现行） | `D78`/`D146`/`D147`/`D232`/`D241`/`D252`/`D269` | 与 Arena 收口无关，不碰 |
| `compiler.md`（现行） | `D242`/`D245`/`D267`/`D268`/`D270` | 均已验收，不碰 |
| `spec_gap_ledger.md` | **`G-39`、`G-40`** | **本步新登记并已由用户 Q1 选 B 拍板，并入本单回填规范与落地** |
| `spec_gap_ledger.md` | `G-35`、`G-36`、`G-37` | `G-35` 延至 C99，`G-36` 延至下次规范文字同步，`G-37` 已排入 `T-20261126-builtin-size-index-faults`；本单均不动 |
| `spec_gap_ledger.md` | `G-13`、`G-19`、`G-34` | 已回填 / 已验收 |
| `compiler_archive.md` | 24 条已关闭 `D` + 退役 `T13` | 全部已关闭/退役，复核无复发 |

---

### 0.11 规模与工时评估

| 子项 | 预估工时 | 说明 |
| :--- | :-: | :--- |
| 1. `gated` 清理 + `D261` + `G-39`（`ownership_checker`/`gen.ts` 双侧与规范回填）+ `G-40`（规范回填与双侧 `E0345` 反例） | 30 分钟 | 触点已全部精确定位，`placeWriteError` 复用 `placeCall` 逻辑 |
| 2. 35 号翻转（`A11-N1`/`A12-N1`/`A15-N1` + 迁移 `A11-P1` 与 `rt=A11-P1`）与表同步 | 10 分钟 | 已有实测基线 |
| 3. 三张矩阵扩格（`E27` 24 + `E28` 48 + `E29` 64 ≈ 136 格，含 `jrt` 精确断言） | 30 分钟 | 参照既有 `H27`/`H28`/`H29` 结构复用框架 |
| 4. `fuzz.ts` 9 个 Arena 算子 + 4 组种子实跑（3×300 + 1×500） | 20 分钟 | 类型池生成器 + `ARENA_RULE_CODES` 统计 |
| 5. 反例运行级验证扩展（`ref_exec.ts`）+ 101 条归类 + `exec_tests.ts` 补见证 | 15 分钟 | 已有干跑数据与 `ANV-1`～`ANV-8` 模板 |
| 6. 全量 `regress --full`、`skip_gate --census`、`S2.3` 准出自检表与日志提交 | 15 分钟 | 一次性串联验证 |
| **合计** | **约 120 分钟** | 按用户 Q1 选 B 在本单内紧凑推进；高优先级核心代码与测试先行、串联跑测控时 |

---

### 0.12 失败关闭（FC）清单（按 AST 消费点系统清点）

| 编号 | AST 消费点 / 入口 | 必须守住的失败关闭条件 | 验证方式 |
| :-: | :--- | :--- | :--- |
| `FC-1` | `DropStmt` → `ownership_checker.ts` `E0221` | ① 5 种 Arena 胖指针（`arena T`/`arena(mut) T`/`arena str`/`arena []T`/`arena(mut) []T`）必报 `E0221`；② `deferredIn(t)`（`gc`/`shared`/`raw`）继续记 `gated` `[S2.4–S4.1]` 不静默放行；③ `heap dyn Tr` 与泛型形参 `T` 按 `core/02 §3.4` 合法不记 `gated`，但不得弱化具体 `TrivialCopy` 类型的 `E0221` | `skip_gate --census` + `E0221` 全语料 + `E28` `AT/` `drop` 格 |
| `FC-2` | `OwnExpr` → `ownership_checker.ts` `E0214` | 含 `deferredIn(b.ty)` 仍记 `gated` `[S2.4–S4.1]`；`own d.a`（`BumpArena` 字段）继续报 `E0214`；`own p.field` 不得漏检 | `E0214` 全语料 + `E28` `AT/` |
| `FC-3` | `ValStmt` / `VarStmt` → `ownership_checker.ts:1388-1425` 与 `core/arena_access.ts` `classifyArenaGetRole` | ① `var r = p.get()?` 改为复制位后，**不得**影响 `val g = p.get_mut()?`（必须继续持域借用位，后续 `drop a` 必报 `E0202`）、`val m = s.get_mut()?`（持借用位）、`var g: borrow T = h.get()?`（handle 借用位）；② `val r = p.get()?` 若字段含视图仍须遵守 `E0328`/`E0202` | `jrt_tests.ts` R3 守卫 + `E0202` 全语料 + `E27`/`E29` |
| `FC-4` | 引用类型兼容 `decl_check/compat.ts:95-120` | `arena(mut)` → `arena` 窄化仍报 `W0306`；`arena` → `arena(mut)` 仍报 `E0324`；跨构造器（`arena` ↔ `handle`/`heap`）仍报 `E0345`/`E0216`；剩余 `gc`/`shared`/`raw` 仍走 `gated` `[S2.4–S4.1]` | `E0324`/`W0306` 全语料 + `E28` `AT/` |
| `FC-5` | 可证性探针 `decl_check/unprovable.ts` 与 `decl_check/context.ts` | `DEFERRED_CTORS`（`gc`/`raw`/`shared`）与 `DEFERRED_HOSTS` 继续走 `gated` `[S2.4–S4.1]`；`arena` 递归进 `t.inner` 不得提前短路跳过内部延期类型（如 `arena (gc T)` 虽已被 `E0323` 拒绝，不得静默跳过） | `skip_gate --census` + `E0323` 全语料 |
| `FC-6` | 矩阵执行器 `soundness_matrix.ts` | 任何 Arena 接受格必须满足 `checkDiagnostics.length === 0` 且 `jrt` 精确匹配预期返回值/故障码；不得将 `E0322`–`E0329` 漏报或 `jrt` 异常静默记为 skip | `node compiler/tools/soundness_matrix.ts` 0 mismatch / 0 anomalies |
| `FC-7` | 模糊测试 `fuzz.ts` | Arena 算子仅在非终止语句位插入；`jrt` 若触发 `UAF`/`DOUBLE_DROP`/`READ_MOVED`/`LEAK`/`illtyped` 立即判为 `soundness_defects > 0` 并阻断；未登记的未知 `Fault` 名不归入“预期 Arena 故障” | 4 组新种子实跑（3×300 + 1×500），0 健全性缺陷 |
| `FC-8` | 反例运行级验证 `ref_exec.ts` | 任何绕过静态检查后在 `jrt` 抛出的未预期异常或未知故障码必须显式报出，不得静默折叠到 `noConsequence`；`LEAK` 须明示为资源泄漏违例并与 `ARENA_STALE_ACCESS`/`UAF` 分项列账 | 全量 101 条 Arena 反例逐条报告复核 |
| `FC-9` | `CallExpr` `mut self` / `own self` / `mut` 实参 → `ownership_checker.ts:3383, 3885, 3905` 与 `gen.ts:4048-4090`（`G-39`） | ① 仅在 `target.mutSelfRecv === true` 且 `cur` 为无参 `.get_mut()` 调用、接收者为 `HANDLE_OWN`/`HANDLE_WEAK`/`ARENA_MUT` 或带首段 `index` 的 `ARENA_MUT_SLICE` 时放行；② `p.get()?.bump()`、`h.get()?.bump()`、其他任意调用、以及 `mut` 实参 `f(mut p.get_mut()?)` 均失败关闭报 `E0106`；③ `ro.get_mut()?.bump()` 由 `decl_check` 唯一报 `E0322` 不叠报 `E0106`；④ `s.get_mut()?.mut_slice()`（无单元素下标）必报 `E0325`；⑤ `h.get_mut()?.consume_own()`（`own self`）必报 `E0211`；⑥ 后置路径穿过 `pureViewTy` 或 `isReadGuardTy` 或中间类型缺失（`ty === null && steps.length > 0`）必报 `E0106`；⑦ `jrt` 侧对 `p.get_mut()?.m()`、`p.get_mut()?.f.m()`、`s.get_mut()?[i].m()`、`h.get_mut()?.m()`、`h.get_mut()?.f.m()` 均在调用期持锁并在出口析构解锁 | 新增 `arena`/`handle` 双侧正反例语料 + `jrt` 并发借用冲突断言（`ArenaError.Borrowed`/`HandleError.Borrowed`） |
| `FC-10` | `IsExpr` / `MatchArm` `null` 模式 → `decl_check/patterns.ts:149`（`G-40`） | `null` 模式与 `some(...)` 模式严格限定 `TypeNullable`；`arena` 5 种形态与 `handle T` 写 `is null` 或 `match ... { null -> ... }` 均报 `E0345_TYPE_MISMATCH`（不影响 `== null`/`!= null` 与 `T?` 合法判空） | 新增 `arena`/`handle` 双侧 `E0345` 反例语料 + 既有 `E0345` 全语料 |

---

### 0.13 影响预测（`impact-predict`）

> 说明：`D261` 修复、`G-40` 维持 `E0345` 及 `gated` 清零均不改变任何既有 `.jn`/`.jni` 文件的接受/拒绝判定；`G-39`（用户决策 Q1 选 B 放行临时链式 `get_mut()?.m(...)`）在 `compiler/tests/` 中不改变任何既有语料，但在全仓 `docs/tests/` 历史验收探针中命中 2 条专门测试临时链式 `get_mut()?.m()` 的探针（handle 侧 `pc_stmt_method.jn`：`h.get_mut()?.i.bump()`；arena 侧 `h10_same_stmt.jn`：`p.get()?.score() + p.get_mut()?.bump()`），由 `E0106` 转为合法接受——按第 0 步核对补充 #6(c) 补入 `expected_new_accept`；35 号 `A11-N1`/`A12-N1`/`A15-N1`/`A11-P1` 为 `mode=parse` → `mode=run` 升格；新增的 `D261`/`G-39`/`G-40` 正反例为新文件，不属于既有语料翻转。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-14_s2_2_2_batch2_probes/pc_stmt_method.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/adv2/h10_same_stmt.jn"
  ],
  "expected_other_change": []
}
```

---

## 实施记录（2026-11-26）

### 1. 做了什么与修法性质逐项标注

| # | 改动项 | 涉及文件 | 修法性质 | 说明 |
| :-: | :--- | :--- | :---: | :--- |
| 1 | `gated` 清零与精确归属 | [`skip_audit.ts`](../../../compiler/src/verify/skip_audit.ts)、[`decl_check/context.ts`](../../../compiler/src/verify/decl_check/context.ts)、[`decl_check/unprovable.ts`](../../../compiler/src/verify/decl_check/unprovable.ts)、[`decl_check/compat.ts`](../../../compiler/src/verify/decl_check/compat.ts)、[`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts) | **根本解决** | 从 `GATED_CTOR_OWNER` / `gatedOwnerOfHost` 移除 `arena` / `BumpArena`；新增 `exactGatedOwnerOfTypeExpr` 尽可能给 `bind-ann`/`E0214`/`E0221` 标精确切片（`S2.4`/`S3.3`/`S3.4`/`S4.1`，`S2.4–S4.1` 仅作不可达兜底）；`E0221` 仅在 `deferredIn(t)` 时记 `gated`，现场局部识别 `heap dyn` 与含类型形参的非具体类型（不改动共享 `hasUnknown`），残余未知片段记 `capability`；接受单元 `gated` `1→0`、`capability` `0`、`S2.3` 归属 `0` |
| 2 | 修复 `D261`（`var r = p.get()?` 偏严域锁） | [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts)、[`jrt_tests.ts`](../../../compiler/tests/runtime/jrt_tests.ts)、[`E0202-P26.jn`](../../../compiler/tests/spec_corpus/E0202/E0202-P26.jn)、[`compiler.md`](../../ledger/compiler.md) | **根本解决** | 移除 `checkBind` 中 `(st.srcStmt.kind === "VarStmt" && cls.call.method === "get")` 例外分支，彻底收敛到单一真值源 `core/arena_access.ts` `classifyArenaGetRole`（`copy_slot`），更新 `jrt_tests.ts` 零非对称守卫 |
| 3 | 落地 `G-39`（临时链式 `get_mut()?.m()` 与调用期域锁/主柄锁） | [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts)、[`decl_check/call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts)、[`next/04_arena.md`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)、[`next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、13 条新增语料 | **根本解决** | `placeWriteError` 仅在 `target.mutSelfRecv === true` 放行无参 `get_mut()` 临时接收者（`arena(mut)`、`arena(mut) []T` 首段下标、`handle`/`handle(own)`）并复跑后置只读 guard / 复合视图扫描；`checkCallModes` 为临时接收者推入调用作用域 `<temp_recv>` 域锁 / 主柄锁（`E0202`）并在 `checkArg` `mut` 分支补 `arenaDomainLockHit`；`guardAccess` 补非根路径遍历；`call_sig.ts` 合成只读 `arena` 调 `get_mut`/`set` 的返回签名消除 `E0348` 级联 |
| 4 | 落地 `G-40`（`null` 模式限 `T?` 规范回填与提示） | [`decl_check/patterns.ts`](../../../compiler/src/verify/decl_check/patterns.ts)、[`core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)、`grammar-sync` 生成物、[`next/04_arena.md`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)、[`next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、`E0345-N346..N349` | **根本解决** | 明确 `null`/`some(...)` 模式仅限 `T?`，内建可空 `arena`/`handle` 报 `E0345` 并提示改用 `== null`/`!= null`，已跑 `grammar-sync` 同步 `next/00` 真值源生成物 |
| 5 | 三张健全性矩阵扩格（+180 格） | [`soundness_matrix.ts`](../../../compiler/tools/soundness_matrix.ts) | **根本解决** | 新增 `E27` `AV/`（+37，含实参三态、元组、定长数组、闭包捕获与 `drop`/`rebind`/`own`/`mut BumpArena` kill 点）、`E28` `AT/`（+72，含 6×6 转换与全部 Arena 静态规则及 `G-40`）、`E29` `AL/`+`AR/`（+71，含域锁、`D261`、默认轨错误面、`G-39` 含调用期域锁/主柄锁、`E0203`、`@safe` 直访与告警/故障断言）；抽离集中期望推导函数 `deriveArenaViewExpect`/`deriveArenaStaticRuleCode`/`deriveArenaRuleCode` |
| 6 | `fuzz.ts` 10 个 Arena 算子与两颗 `N=5000` 新种子 | [`fuzz.ts`](../../../compiler/tools/fuzz.ts)、[`B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json) | **根本解决** | 追加 10 个作用域类型感知 Arena 算子（总计 40 个，不改 `LEGACY_OPS = 16`），逐算子统计 `ARENA_RULE_CODES`，遵守 R5b；两颗 `N=5000` 新种子 `775151007`/`775151008` 0 缺陷，种子仅追加至批次 `fuzz_seeds.json`（不改全局表） |
| 7 | 35 号公理示例全部 4 条 Arena 翻 `run` | [`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md)、[`k0_axiom_examples.ts`](../../../compiler/tools/k0_axiom_examples.ts) | **根本解决** | `A11-N1`/`A12-N1`/`A15-N1` 翻 `run`；按 Q3 迁 `A11-P1` 补 `: Node` 并新增 `rt=A11-P1` 运行级驱动（有效节点链返 `427`、`drop a` 后得 `ArenaError.Invalid`），刷新 §5/§6 汇总 |
| 8 | 反例运行级验证全量与补见证 | [`ref_exec.ts`](../../../compiler/tools/ref_exec.ts)、[`exec_tests.ts`](../../../compiler/tests/runtime/exec_tests.ts) | **根本解决** | 新增 `--neg-arena` 覆盖全量 110 条 Arena 反例，补 `ANV-9`（`E0327` `LEAK`）、`ANV-10`（`for x in s` 切片冲突 `RUNTIME_BORROW_VIOLATION`）与别名+`@safe` 可执行正例 |
| 9 | 提案、台账与回测清单收尾 | [`brandless_arena_and_safe_direct_access_proposal.md`](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)、[`proposal/README.md`](../../design/specs/proposal/README.md)、[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)、[`compiler.md`](../../ledger/compiler.md)、[`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) | **文档同步** | 按交接单要求追加 P-35、2B′ 对账表 `P-07 §3.3`/`§3.4`/`P-21 乙` 状态，更新 `D261`/`G-39`/`G-40` 与回测清单 |

### 2. B 级规范回填触点清单（`G-39` / `G-40`，按 `spec_change_sop.md` 核对）

- [x] `docs/design/specs/next/04_arena.md`（§4.1 L312 补 `G-40`；§4.2 L361 补 `G-39` 默认轨链式 `get_mut()?.m(...)`）
- [x] `docs/design/specs/next/05_handle_and_runtime_borrow.md`（§1.1 L86 补 `G-40`；§4.1 L347 补 `G-39` 临时链式 `h.get_mut()?.m(...)`）
- [x] `docs/design/specs/core/02_ownership_and_borrowing.md`（§3.5 L283–L287 补 `G-39` 内建位置调用白名单与 `mut self` 接收者边界）
- [x] `docs/design/specs/core/01_types.md`（§6 3a L259 补 `G-40` 内建可空指针与 `null` 模式界线）
- [x] `docs/design/specs/next/00_syntax_and_control_flow.md`（§5.1 L366 补 `G-40`，并已运行 `node src/jenny.ts grammar-sync` 同步 `jenny_grammar.spec.ts`、`index.gen.ts`、`GRAMMAR_CHECKLIST.md`）
- [x] `docs/design/specs/tests/regression_catalog.md`（同步 `E14`/`E16`/`E20`/`E23`/`E24`/`E27`/`E28`/`E29`/`E34`，`regress.ts --catalog` 309/309 一致）

### 3. 全量 110 条 Arena 反例运行级验证归因（`ref_exec.ts --neg-arena`，按总计划 §5 逐类归因）

- **口径说明**：在交接单给定捕获标签基础上新增 **`LEAK`** 单独列账（绕过静态 `E0327`/`E0515` 向 `BumpArena` 写入含 `String`/`heap` 字段的对象时，因 Arena 块按设计不调析构钩子而在 `drop a` 时必然发生真实内存泄漏，是 `ArenaStorable` 约束的直接运行期后果）。
- **总计 110 条**（实跑 96、门禁拦下 9、解析阶段拒绝 5；检查器拒绝 94、接受 2 [`W0306-N1/N2` 告警反例]）：
  1. **jrt 独立捕获后果（35 条）**：`ARENA_STALE_ACCESS` 29（`E0324-N5..N13`、`E0328-N3`、`E0329-N1..N9`、`E0339-N170/N171/N173`、`E0345-N315..N317`、`E0346-N13`、`W0306-N3/N4`、`W0307-N2`）、**`LEAK` 5（新增捕获口径单列：`E0327-N1..N3`、`E0515-N50`、`A12-N1`）**、`illtyped` 4（`E0339-N170/N171/N173`、`E0345-N317`）、`READ_MOVED` 1（`E0201-N52`）、`UAF` 1（`E0329-N9`）。
  2. **其他违例（0 条）** / **仅轻微事件（0 条）**。
  3. **别的故障（1 条）**：`E0325-N2.jn` 报 `INDEX_OUT_OF_BOUNDS`——**判定：反例写法使然**（绕过静态 `E0325` 整段切片传参后，驱动给自动生成的切片传入越界下标先于借用冲突触发边界故障；同规则借用冲突后果已由 `exec_tests.ts` `ANV-10` 独立见证）。
  4. **无后果（44 条）——逐类按总计划 §5 定性，无 `jrt` 缺口、无须新登记台账**：
     - **静态告警/策略规则（不产生运行期违例，11 条）**：`W0306-N1/N2`（窄化告警）、`E0323-N1`（`arena(mut) str` 静态禁写声明）、`E0331-N1`（冗余 `arena?` 语法）、`E0305-N16`（泛型构造器嵌套规则）、`E0345-N314`/`N346`/`N347`（类型/模式静态规则）、`E0109-N13`/`N14`（门禁特性错误名）、`E0515-N52`（静态约束标注）。
     - **静态权限/所有权规则、绕过后在单函数无别名冲突路径下正常跑完（15 条）**：`E0106-N60`/`N62`、`E0214-N7`、`E0216-N40`、`E0221-N3`、`E0324-N1..N4`/`N14`、`E0325-N1`/`N3`/`N4`——静态权限/不可变/显式脱壳约束无别名并发写时单次执行天然无内存违例；存在别名冲突的运行期后果已由 `exec_tests.ts` `ANV-4`/`ANV-7`/`ANV-8`/`ANV-10` 见证。
     - **单函数返回失效指针或逃逸视图但未在调用方解引用（10 条）**：`E0322-N1..N6`、`A11-N1`、`A15-N1`、`E0328-N1`/`N2`——**反例写法使然**（函数只返回局部域指针/视图而无调用方在域销毁后二次读取）；补调用方二次读取后的 `ARENA_STALE_ACCESS`/`UAF` 后果已由 `exec_tests.ts` `ANV-1`/`ANV-2` 见证。
     - **域借用存活期间销毁域（`E0202-N72..N77`/`N92`/`N100..N102`，10 条）**：`next/04 §2` 明确规定活跃借用持 `KR` 时销毁域走延迟释放（Pending → 借用退出才释放块），因此 `jrt` 忠实延迟释放不会 UAF，这正是 `E0202` 静态拦下“意外延长块寿命/早释放语义违背”的设计使然（`ANV-5` 已直接断言 `Pending` 状态）。
  5. **不可执行（16 条）——均为驱动/类型不可实例化或未开放特性，无 `jrt` 缺口**：
     - 泛型自由函数驱动无法合成类型实参（5 条）：`E0340-N2`、`E0515-N48/N49/N51/N53`；
     - 依赖未放开并发/其他特性声明（5 条）：`E0109-N7/N8/N12`、`E0713-N2/N3`；
     - 故意引用未声明类型或故意隐式脱壳导致缺字段/无定义名（6 条）：`E0216-N41..N44`、`E0331-N2`、`E0339-N172`。
  6. **门禁拦下（9 条）与解析阶段拒绝（5 条）**：均为并发 `FiberLocal`/`WorkPool`（`S3.x`）与语法期即拒绝（`E0105`/`E0112`），不进入 `jrt`。

### 4. 撤回变异自检（全部在 `/tmp/` 导出副本上执行，工作区零污染）

| 编号 | 撤回点 | 实测转红结果 |
| :-: | :--- | :--- |
| `MUT-1` | `ownership_checker.ts` `E0221` 恢复 `hasUnknown` 记 `gated` | `skip_gate --census` 接受单元 `gated` 由 `0` 升为 `1`（`gated/E0221 1`，总 `gated` `31→35`） |
| `MUT-2` | `ownership_checker.ts` `checkBind` 恢复 `D261` `VarStmt` 特判 | `E0202-P26.jn` 由 `accepted` 翻红为 `rejected E0202_VIEW_INVALIDATION` |
| `MUT-3` | `soundness_matrix.ts` `deriveArenaStaticRuleCode("unproven_direct")` 改为 `"E0322"` | `E28` `AT/e0329/*` 7 格全部报 `拒绝但码不符 7` |
| `MUT-4` | `ref_exec.ts` `ARENA_CAPTURE_TAGS` 移除 `"ARENA_STALE_ACCESS"` | `ref_exec --neg-arena` `captured` 由 `35` 降至 `11`、`otherViolation` 由 `0` 升至 `24`、退出码 `1` |
| `MUT-5` | `ownership_checker.ts` `checkCallModes` 禁用 `<temp_recv>` 调用期域锁/主柄锁 | `E0202-N100..N103` 4 条反例全部由 `rejected E0202` 翻红为 `accepted (none)` |

### 5. `S2.3` 整体准出自检表（对照交接单 5 项准出指标 + 全部门禁）

| 指标 | 要求 | 提交态实测结果 | 结论 |
| :--- | :--- | :--- | :---: |
| 1. 三张矩阵扩格 | `E27`/`E28`/`E29` 补齐 Arena 格，0 mismatch / 0 anomalies | `E27` **1206**（+37 `AV/`）、`E28` **3301**（+72 `AT/`）、`E29` **920**（+71 `AL/`+`AR/`），共 **+180 格**，拒绝但码不符 **0**、新发现 **0** | ✅ |
| 2. 35 号公理示例 | Arena 4 条全翻 `run` 并实跑通过 | `k0_axiom_examples.ts`：**`run 41/41`**（`A11-N1`/`A11-P1` 含 `rt=A11-P1`/`A12-N1`/`A15-N1` 全绿）、`gap 3`、`parse 30/30` | ✅ |
| 3. `gated` 清零 | `S2.3` 归属清零、接受单元 `gated = 0`、`capability = 0` | `skip_gate --census`（2297 单元 / 645 接受）：`gated` **31 / 0**（全归 `S3.4`，`S2.3` **0**）、`capability` **99 / 0** | ✅ |
| 4. `fuzz` 10 个 Arena 算子 | 两颗未用新种子各跑 `N=5000`，健全性缺陷 0、R5b 0 | 种子 `775151007`（3689 变异体，531,085 步，接受 621，缺陷 **0/0**，R5b **0**）与 `775151008`（3689 变异体，596,730 步，接受 616，缺陷 **0/0**，R5b **0**），全 10 个 Arena 算子均触发；已登记至批次 `fuzz_seeds.json` | ✅ |
| 5. 反例运行级验证 | Arena 全量反例逐格有结论、0 未分类违例 | `ref_exec --neg-arena` 110 条（实跑 96，门禁 9，解析 5）：捕获 **35**（含 `LEAK` 5）、其他违例 **0**、仅轻微事件 **0**、别的故障 **1**、无后果 **44**、不可执行 **16**；`exec_tests.ts` 95/95 含 `ANV-1`～`ANV-10` | ✅ |
| 6. `regress.ts` + `--catalog` + `preflight` + `docs_audit` | 全绿、0 失效链接、`preflight` 退出码 0 | `regress.ts` **41/41**（154.4s，`E16` 2213/2184、`E18` 94、`E19` tsc 0 错、`E20` 95、`E23` 接受干净 455 缺陷 0/0、`E24` 缺陷 0/0、`E34` `S3.4: 31` 缺归属 0、`E41` 74 例 0 分歧）；`regress.ts --catalog` **309/309** 一致；`docs_audit.ts` **0 失效链接**（150 文件）；`patch_census.py` 仅 `ownership_checker.ts` `W` `+1`（其余 `+0`）；提交后执行 `preflight.ts` 核验退出码 `0` | ✅ |

### 6. `patch_census` 对照与没做 / 交接

- **`patch_census.py`（对照 `origin/develop`）**：除 `ownership_checker.ts` `W` 列 `+1`（`E0221` 新增 1 处 `skip("E0221", "capability", ...)` 显式留痕，防残余未知静默放行，属必要失败关闭而非补丁）外，其余全部指标（`S`/`F`/`T`/`R`/`K`/`G`）**+0**（零新增轮次补丁标记）。
- **没做 / 交接**：
  - `D278`/`D279`/`T14`/`G-37`（内建尺寸与下标故障统一）留给 `T-20261126-builtin-size-index-faults`；
  - `G-35`（`runtime/03 §1`）与 `G-36`（`next/04 §6.6` L568 旧措辞）留待后续切片；
  - `S2.4`（GC：`A9-N1`/`A10-N1`/`A16-P1`/`A16-N1`）与 `S3.x`（并发：`S3.4` 31 条 `gated`）留待对应切片；
  - 全部改动状态均仅写到“🔎 自检通过，待独立验收”，待独立验收线核验并合入后更新“已验收”。

---

## 返工记录（2026-11-26，用户决策 Q2 选 A：对齐现行规范）

- **依据**：决策单 [`T-20261126-s2-3-3-arena-closeout_Q2.md`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q2.md)（用户拍板选 A）与独立验收报告 [`2026-11-26_s2_3_3_arena_closeout_acceptance.md`](../../tests/2026-11-26_s2_3_3_arena_closeout_acceptance.md) §5。
- **改动清单（全部为根本解决 / 规范措辞对齐）**：
  1. **撤掉 `mut` 实参的 Arena 域锁检查（根本解决）**：删除 [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts) `checkArg` `mut` 分支中的 `arenaDomainLockHit` 拦截，使 `p.get_mut()?.eat_mut(mut a)`、绑定形态 `val g = p.get_mut()?` 与视图 `val xs = s.get()?` 存活期间 `f(mut a)` 恢复与基线及 `next/04 §4.2`、`next/05 §3.5` 第 6 条一致（冲突由运行期延迟释放兜底）。
  2. **撤掉句柄临时 guard 的静态主柄位置锁（根本解决）**：删除 [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts) `checkCallModes` 中 `<temp_recv>` 的 `tempGuardSrcs` / `guardSrc`，仅保留 Arena 临时接收者的 `arenaDomainLock`（`p.get_mut()?.eat(own a)`、`s.get_mut()?[0].eat(own a)`、`p.get()?.reat(own a)` 仍报 `E0202`；句柄 `o.get_mut()?.eat(own o)`、`o.get()?.reat(own o)` 对齐 `next/05 §3.5` 第 6 条与 `core/02 §4.3` 第 1 条不加静态锁、走运行期 `Deferred`）。
  3. **规范措辞对齐**：更新 [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md#L287) §3.5（“调用期持运行期借用锁并在出口释放”，明文对齐 `next/04 §4.2`、`next/05 §3.5` 第 6 条与 `core/02 §4.3` 第 1 条的静态锁定边界）及 [`next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md#L347) §4.1。
  4. **语料、矩阵与台账同步**：
     - 删 `E0202-N102.jn`/`E0202-N103.jn`，迁为可运行正例 [`E0202-P27.jn`](../../../compiler/tests/spec_corpus/E0202/E0202-P27.jn)（覆盖临时/绑定/视图三种 Arena 派生借用存活期间 `mut a` 传参，`jrt` 断言 `1123`）与 [`E0202-P28.jn`](../../../compiler/tests/spec_corpus/E0202/E0202-P28.jn)（覆盖句柄临时 `get_mut()`/`get()` + `own o`，`jrt` 断言 `65`）；保留 `E0202-N100.jn`/`E0202-N101.jn`；
     - 更新 [`soundness_matrix.ts`](../../../compiler/tools/soundness_matrix.ts)：`deriveArenaViewExpect` 中 `kill_mut_arg` 改 `accept`，`AV/kill/str_get/mut_arena`、`AV/kill/slice_get/mut_arena` 与 `AR/g39/arena_temp_lock_mut_a`、`AR/g39/handle_temp_lock_own_o` 改为接受并做 `jrt` 精确返回值断言；
     - [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-39` 状态列只追加 Q2 返工记录；更新 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md)。
- **返工实测结果（提交态复验）**：
  - 验收探针定点复核：`h06b.jn` 0 诊断、`h06_handle.jn` 0 诊断、`h13_mutarg.jn` 0 诊断、`h14_view_mutarg.jn` 0 个 `E0202`（仅预期 `W0306` 与 `*t` 的 `E0329`）；
  - 撤回变异 `MUT-R1`（在 `/tmp` 副本禁用 `<temp_recv>` 的 `tempArenaLock`）：`E0202-N100`/`E0202-N101` 精确翻红（缺 `E0202`）；
  - `regress.ts`：**41/41 通过**（117.1s；`E16` 2213/2184，`E23` 接受干净 457 / 健全性缺陷 0/0 / 疑似误拒 156，`E24` 缺陷 0/0，`E27` 1206 组合 接受 386 异常 0，`E29` 920 组合 接受 359 异常 0，`E34` 2297 单元 接受 647 `S3.4: 31` `capability: 0`）；
  - `ref_exec.ts --neg-arena`：109 条 Arena 反例（实跑 95、门禁 9、解析 5；捕获 35、其他违例 0、仅轻微事件 0、别的故障 1、无后果 43、不可执行 16）；
  - `regress.ts --catalog`：**309/309 一致**；`docs_audit.ts`：**0 失效链接**（150 文件）；`preflight.ts`：提交后复验通过（退出码 0）。

---

## 待裁定项

无（原 Q1 `G-39`/`G-40`/`35 号 A11-P1` 已由用户 Q1 选 B 拍板，验收发现的句柄临时 guard 静态锁与 `mut` 实参 Arena 域锁口径已由用户 Q2 选 A 拍板并完成本轮返工对齐）。

---

## 需留意事项（告知）

1. **起点 `gated` 实测较交接单有更新**：基线 `032d744e` 下 `skip_gate --census` 为 `gated 35 / 1`（`S3.4: 31`、`S2.3–S4.1: 4`），较交接单 `3ae67217` 的 `40 / 1`（`S3.4: 36`）少 5 条；本单收口后为 `gated 31 / 0`（全归 `S3.4`，`S2.3` 与接受单元 `gated` 均清零）。
2. **`G-39` 与 `G-40` 已按用户决策 Q1 选 B 同步回填规范并落地实现**：经 `tools/ledger_seq.ts` 领号登记于 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)，并按第 0 步核对补充 #1 补齐临时链式 `get_mut()?.m(...)` 的调用期域锁/主柄锁（`E0202`），`mut` 实参同步接入 `arenaDomainLockHit`；回填 `next/00 §5.1` 后已运行 `grammar-sync` 同步三份文法生成物。
3. **`E0221` 误标 `gated` 同触点根治**：原 4 条 `[S2.3–S4.1]` 均来自 `ownership_checker.ts` `E0221` 把 `heap dyn Tr` 与泛型形参误记为 `gated`；修正为仅 `deferredIn(t)` 记 `gated`、现场局部识别 `heap dyn` 与含类型形参的非具体类型、其余未知片段记 `capability` 后，接受单元 `gated` 与 `capability` 均为 `0`，零诊断漂移。
4. **反例运行级验证扩展 `LEAK` 捕获口径**：110 条 Arena 反例中 `E0327-N1..N3`、`E0515-N50`、`A12-N1` 共 5 条绕过静态检查后在 `jrt` 稳定触发 `LEAK`（印证 Arena 块不调析构钩子、禁止非 `ArenaStorable` 入域的运行期后果），`ref_exec --neg-arena` 将 `LEAK` 作为明确捕获类别单独列账，并由 `exec_tests.ts` `ANV-9` 独立锁死。
5. **实施期 `fuzz` 新种子仅登记于批次文件**：按第 0 步核对补充 #2，实施期使用的 6 颗种子（试跑 `775151003`～`775151006` 与正式 `N=5000` 两颗 `775151007`/`775151008`）全部以 `phase: "IMPLEMENTING"` 登记在 [`docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/fuzz_seeds.json)，未改动全局 `docs/tests/fuzz_seeds.json`。
6. **全仓 `impact_scan` 2 条 `docs/tests/` 历史探针按 `G-39` 转为接受**：`docs/tests/2026-11-14_s2_2_2_batch2_probes/pc_stmt_method.jn`（`h.get_mut()?.i.bump()`）与 `docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/adv2/h10_same_stmt.jn`（`p.get()?.score() + p.get_mut()?.bump()`）均为专门测试临时链式 `get_mut()?.m()` 的历史验收探针，随用户决策 Q1 选 B 放开 `G-39` 由 `E0106` 转为合法接受（第 0 步检索仅覆盖 `compiler/tests/`，现按第 0 步核对补充 #6(c) 补入 `impact-predict` `expected_new_accept`）；`compiler/tests/` 全量既有语料 0 变化。
7. **返工轮按用户决策 Q2 选 A 对齐现行规范**：撤掉句柄临时 guard 的静态主柄位置锁与 `mut` 实参的 Arena 域锁检查（保留 Arena 临时接收者 + `own a`/`drop` 的 `E0202`），将 `E0202-N102`/`N103` 迁为可运行正例 `E0202-P27`/`P28`，同步调整 `E27`/`E29` 对应矩阵格与 `core/02 §3.5`、`next/05 §4.1` 措辞（明示调用期为运行期借用锁）。

---

## 流程摩擦

无
