# `T-20261129-s2-6-lower-design` 验收报告（`S2.6` 结构设计卡评审）

- **验收方：** `claude-acceptance`（独立验收，2026-11-30）
- **验收对象：** `orch/T-20261129-s2-6-lower-design` @ `6301fe77`（merge-base `5ccdce49`，6 个文件，纯文档）；交付物 [`docs/plan/archive/s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md)（卡首基准 `HEAD = b00515e9`；`b00515e9..6301fe77` 之间 `compiler/`、`formal/` 零改动，故在验收 worktree 上直接核对行号等价于在 `b00515e9` 上核对）
- **交接单：** [`T-20261129-s2-6-lower-design.md`](../handoff/T-20261129-s2-6-lower-design.md)；**任务日志：** [`T-20261129-s2-6-lower-design.md`](../log/tasks/T-20261129-s2-6-lower-design.md)
- **结论：** **退回返工**（设计卡文字返工，`doc_fix`；无本单健全性缺陷，不改代码）

## 1. 主控实测事实（直接采用，未重跑）

`regress --full --with-cli` 42/42 通过（复用 PREFLIGHT 同树 `e3fa1995`，E16x 实跑 2795 条 × 6 遍差异 0）；`--catalog` 一致；`patch_census` / `impact_scan` / `fuzz` / `formal_check` 均因未触及对应目录未跑。纯文档单，与预期一致。

## 2. 前置核对

- **`B2` 前置（用户 2026-11-30 选 A）已满足**：`origin/develop` 含 `0c854b22`（`B2` 合入）与 `2dea3028`（收口）；`formal/JennyCore/GcCycleAudit.lean`（7,691 行）、`formal/vectors/gc_cycle_audit_cases.json`（893 行，`schemaVersion 1`、`caseCount 24`、`cases.length 24`）实测存在。
- **改动范围**：只有设计卡、任务日志、交接单汇总与编排器文件；未改规范、真值源、编译器、运行时、语料、`library/`、`benchmarks/`。

## 3. `文件:行号` 断言抽查（实测，约 60 处，A.1～A.3 全覆盖）

| 节 | 抽查点 | 结果 |
| :--- | :--- | :--- |
| §1.1 行数 | `gen.ts` 6,130、`run.ts` 700、`gc_rt.ts` 744、`jrt.ts` 6,551、`gc_typing.ts` 475、`core/ast.ts` 1,110、`GcCycleAudit.lean` 7,691、向量 893 | 全部一致 |
| A.1 `gen.ts` | `:1567` `emitFn`、`:1667` `declParams`、`:1972` `rt.stackFn`、`:2001` `emitReturn`、`:2008` `emitReturnCode`、`:2041` `emitTest`、`:2043` 合成 `FnDecl`、`:2064`/`:2066` `emitAssert` 空 `Block`、`:2159` `rt.tend`、`:2350` `rt.dropCell`、`:2770` `<gc for root>`、`:3778-3781` `gcFn`/`boxFn`、`:3791` `newHandle`、`:3793` `gcAlloc`、`:3794` `box`、`:3815` `held`、`:5218` `asStrongGcForProjection`、`:5440` `resolveMethodSelfMode`、`:5585` `advanceLValueTy`、`:5661`/`:5671`/`:5677`/`:5689` 四个写检查点、`:5694` `isNarrowPlacePath`、`:5763` `closureHasGcBorrowCaptures`、`:445` `generate`、`:472` `checkDeclRules`、`:1850` `closure` | 全部一致；`:5912-5987（wrapCallWithGuards）` 的区间起点实为 `guardListCode`（`:5912`），`wrapCallWithGuards` 定义在 `:5931`，落在区间内，不算错 |
| A.2 运行时 | `jrt.ts:129` `ViolationKind`、`:790` `HandleEntry`、`:848` `htab`、`:1358` `gcFn`、`:1885` `exit`、`:1908` `unwindTo`、`:2352` `boxFn`、`:2802` `dropValue`、`:2936`/`:2939` `gc`/`gc_guard` 分支；`gc_rt.ts:102`/`:104`/`:136`/`:143`/`:147`/`:150-153`/`:155-159`/`:247 TEMP(T17)`/`:435 gcRetain`；`run.ts:195` `TEMP(T17)` | 全部一致 |
| A.3 依赖 | `verify/type_names.ts` 只导 `core/ast.ts`、`sema/builtins.ts`；`bound_alias.ts` 只导 `core/ast`、`type_names`、`sema/builtins*`、`sema/builtin_index`、`frontend/ast_printer`；`predicates.ts` 只导 `core/ast`、`type_names`、`sema/builtins`、`bound_alias`；`sema/type_id.ts:6` 反向导入 `verify/type_names`；`gc_typing.ts:41-53` 四个纯谓词；`core/` 现无 `sema/verify/backend/runtime` 导入 | 一致 |
| A.3 引用点 | `type_names` 30 个文件、`predicates` 20 个、`bound_alias` 13 个 + `bound_entry_guard.ts` 路径字面量；`isStrongGc` 等其余 7 个 `verify/` 消费方经 `verify/gc/index.ts` 再导出，卡里只列 3 个文件正确 | 一致（另见 §5 R4 遗漏的 `type_utils` 依赖） |
| C.4 定理 | `GcCycleAudit.lean:5856/5863/5871/5879/5893/5923/5996/6606/6639/6687/6712/6865` 定理名逐一对应；向量 `auditorVariant` 取值集（`full`/`omit_shadow_root`/`omit_composite_root`/`omit_deferred_handles`/`omit_all_handles`/`omit_box_penetration`/`overmark`）、`exitOrder` 三值、`expected` 12 字段与卡 §4.4.B 一致 | 一致 |

## 4. 四项必备内容与交接单 A～F 覆盖

SOP §4.2 四项（基准 `HEAD` + `文件:行号` 现状断言；逐阶段消费方核对；AST 构造 / 浅拷贝触点清单；编号失败关闭清单 `FC-1`～`FC-16`）齐全；交接单 A.1～A.3、B.1～B.5、C.1～C.6、D、E.1～E.3、F 均有对应小节。`G1` 的结构性隔离（`gc_audit.ts` 只读 `jrt` 自身结构、`E43` 禁 `runtime/gc_*` 导入 `src/**`）方向正确；`S2.7` 共用 `gcMarkFromRoots` / `detachByDesc`、`T17` 不动的边界清楚；四单文件归属在依赖顺序下无冲突。

**但审计判据本身有两处会在规范规定的行为上误报的缺口（R1、R2），另有四处工程口径缺口（R3～R6），需在卡里修正后再交用户确认拆单。**

## 5. 发现（返工项）

### R1（重要）悬根判据 ② 用 `TrueDirectRoots` 判齐，过严，会把 `W2-4` 规定登记的借用形参误报成悬根

- 卡 §4.2.B 表“2. 悬根”条件 ② 写成 `!TrueDirectRoots.has(o)` 即报 `STALE_SLOT_NOT_NULLED`，§4.2 末尾注释与 FC-15 也写“`DescDirectRoots ⊆ TrueDirectRoots`”。
- 但 next/03 §3.1 第 5 条（`W2-4`）规定 v0.2 **所有借用形参一律登记进本帧影子槽**，其所指对象的安全性“由调用方的根覆盖”——所指对象**可达**，却不一定是**直接根**。例：`a: gc A`，`f(a.b)` 把 `gc T` 字段只读借给 `f(x: gc T)`。按 `gen.ts:1702` / `jrt.ts:3210`，形参槽里是指向 `a` 所指对象 cell 的 `Loc`，卡 §4.2.A 自己的抽取规则对 `loc` 产出 0 条强边；`TrueDirectRoots` 只含 `*a`（经 `a` 的 cell 与 S2.5 的 `KA` 守卫），不含 `a.b` 所指的 `t`。而 `x` 的影子槽装的是 `t` → 条件 ② 必报。经 `gc` 路径的借用模式绑定（`match g.opt { some(x) => … }`）同理。
- `B2` 定理 ②（`:5863`）与反例定理（`:6865`）要求的前提是 `M' ⊆ Reachable(s)`，卡注释也写“从根源上保证 `M' ⊆ TrueReachable`”——判据应对齐 `TrueReachable`，而不是 `TrueDirectRoots`。
- **要求**：条件 ② 改为“影子槽 / 复合根首层所指对象 ∉ `TrueReachable`”；若还要精确抓“死槽未清零但所指对象仍可达”，另给按槽绑定的 `jrt` 侧核对（槽所绑 `Cell` 已死 / 已移出 / 当前值不再指向该对象），并写清这条核对的真值来源仍在 `jrt` 一侧（不读 `lower/` 产物）。同步改 §4.2 注释、FC-8 / FC-15 与 `M3` 变异预期（`own x` 移交后目标仍可达时，旧槽残留要靠槽绑定核对抓，而不是靠 ⊆ 判据）。

### R2（重要）独立真值漏了“途中值”，压力模式下步进守恒前置校验会误断言

- 卡 §4.2.A 第 3 条把 `TrueDirectRootEdges` 限定为 ① `scopes` 拥有 cell、② `temps` 拥有 cell、③ 句柄表 `Live`/`Deferred` 项、④“正在返回的未落地值（由其拥有临时槽覆盖）”，再对每个活对象断言 `o.rc === TrueTotalInDeg(o)`（FC-14）。
- 但 §4.3 把压力模式审计点放在“每一次 `gcAlloc` 与 `gcFn` 分配前”。此刻载荷还在途：`gc_rt.ts:301-315` 的 `gcAlloc(host, domain, typeName, val, …)` 中 `val` 只是 JS 实参，`jrt.ts:1358` `gcFn` 的 `env: Cell[]` 也不在 `scopes` / `temps` 里；构造字段已从临时槽取走，载荷持有的 rc 份额在卡定义的真值里无处可数。只要 `new gc S { f: g }` 的 `g` 是共享 `gc` 引用，守恒校验就会失配、抛 `assertion`。`rt.box` / `rt.newHandle` 的载荷，以及 `own` 实参“取走后、被调方 `decl` 前”的窗口同理（是否跨安全点需逐一说明）。④ 只写“由其拥有临时槽覆盖”，没说明这个槽在 `jrt` 侧怎么来；如果靠 `lower/` 的 `__ret_slot`，就违反了 `G1`。
- **要求**：在 §4.2.A 列全 `jrt` 一侧所有可能跨审计点的途中持有者（分配载荷、`gcFn` 环境、`box` / `newHandle` 载荷、返回值、`own` 实参转交），逐类写明由 `jrt` 自己怎样纳入真值（例如审计入口显式接收运行时自己持有的 `pending` 值，或先停放进 `jrt` 拥有的临时 cell），并确认这些来源都不读 `lower/` 产物；同时把 §4.3 的审计点和这份清单对齐。

### R3 `E43` 规则矩阵与现状冲突：`runtime/arena_rt.ts` 已从 `src/` 导入类型

- 卡 §3.4 规则矩阵禁止 `runtime/{gc_rt,gc_audit,golden_stream,arena_rt}.ts` 导入 `src/**`（括注的“除纯类型”只修饰 `node:*`）。但现状 `runtime/arena_rt.ts:30` 有 `import type { ArenaOpKind } from "../src/core/arena_access.ts"`，`E43` 一上线就会变红。
- **要求**：要么把 `arena_rt.ts` 移出该行或登记豁免，要么明确允许 `import type` 导入 `src/core/**`，并在 FC-1 写清。

### R4 `sema/type_subst.ts` 抽取漏了依赖

- 卡 §1.4 说 `expandAliasWithMap` / `substTypeParamsStatic`（`type_utils.ts:86-144, 185-256`）只依赖 `core/ast.ts` 和 `type_names.ts`。实际上 `substTypeParamsStatic` 还调用同文件的 `replaceProjHead`（`type_utils.ts:166`）和 `intLitValue`（`type_utils.ts:447`，`decl_check/{check,bounds,patterns,ctfe,literals}.ts` 也在用）。照卡抽取，`sema/type_subst.ts` 会反向导入 `verify/`，触发 `E43`。
- **要求**：把 `replaceProjHead`、`intLitValue`（以及 `ProjTraitLookup`）列入搬迁清单和引用点表；`intLitValue` 搬走后 5 个 `decl_check` 消费方怎样改导入，要写进 `S2.6-1` 的文件归属。顺带注明 `tools/decl_split_manifest.ts:125-126, 150` 记录了这三个符号的历史归属（拆分 codemod 清单），要说明是否同步。

### R5 下游消费方遗漏：`tools/ref_exec.ts` 违例分类

- 卡新增 4 个 `ViolationKind`（`GC_AUDIT_*`），默认模式又是 `"normal"`（常开），所以 `E23` / `E24` / `fuzz` 差分的程序都会跑审计。差分按 `tools/ref_exec.ts:62` `CAPTURE_TAGS` 给 `jrt` 结论分类，卡 §2.1 第 8 阶段和四单归属都没有提到它。
- **要求**：写明 `GC_AUDIT_*` 在差分 / `fuzz` 里怎么归类。它表示降级实现有缺陷，不是检查器漏报，不能并进“jrt 独立捕获了后果”，否则会被当成合法拒绝而掩盖。同时把 `tools/ref_exec.ts` 归入某张实施单。

### R6 与 `B2` 的抽象映射没写明（借用槽在模型外）

- `GcCycleAudit.lean:338, 354` 中 `totalInDeg` 把 `shadowInDeg` 计入 rc，也就是说模型里每个影子槽都持有一份 rc。而 `W2-4` 的借用形参槽**不持 rc**（卡 §3.2.B.2“标记幂等性说明”）。卡 §4.4.A 第 1 行把定理 ① 直接对到 `jrt` 拥有 cell 的守恒，这个对应能成立，但前提是“`jrt` 拥有 cell ↔ 模型影子槽 / 栈复合；借用槽不在模型里，靠 `M' ⊆ Reachable` 保证不破坏定理 ②”，卡里没写出这层映射。
- `E18` 回放（§4.4.B 第 2 步）也需要相应规则：向量里的 `shadowRoots` 持有 rc，所以构图时要同时在 `jrt` 真值一侧建立对应的拥有 cell，否则步进守恒前置校验在回放时就会失配。
- **要求**：在 §4.4 补一段抽象映射说明，并在回放构图步骤里写明这一点。

## 6. 对“请验收线确认项”的答复

1. **下沉落点 `sema/`**：确认。前提是补上 R4 的依赖。
2. **`E43` 独立 `regress` 项**：确认。前提是先处理 R3 的现状冲突。
3. **默认 `gcAuditMode: "normal"`**：**暂不确认**。在 R1、R2 修正前，常开审计会让 `regress` / 差分在规范规定的写法上误报；返工后复核时再答复。另请写明 `jenny run` CLI 是否也默认 `"normal"`。
4. **`peelLastGcEdge` 等迁入 `lower/gc_guards.ts`、由它产出 §8.6 #10 报告**：确认。
5. **四单拆分**：结构确认（`S2.6-1` → `2a` ∥ `2b` → `3`，依赖有先后，文件归属无冲突）。请补上 R4（`decl_check` 消费方）与 R5（`ref_exec.ts`）的文件归属。

## 7. 修法性质判定

本单是纯设计文档，没有代码修复，`patch_census` 不适用（主控未跑，未触及 `compiler/`）。设计卡提出的中立层下沉属**根本解决**（消除 `sema/type_id.ts → verify/` 反向依赖，单一定义处，不留转发层）；`T17` 保持开放临时措施，由 `S2.7` 退役，本单不动，口径正确。

## 8. 台账与提案

交接单未点名台账条目和待落地提案；本轮结论为退回返工，不追加状态。验收中没有发现基线既有缺陷，不新增台账。

## 需留意事项（告知）

1. 实施方任务日志“需留意事项”第 1 条（next/03 §6.4 与 runtime/04 §3.2 置 `DEAD` 时机的措辞差异）属 `S2.7` 范围，本单不处理；建议 `S2.7` 设计卡开工前核对，必要时按铁律 1 登记、请用户裁定。

## 流程摩擦

1. 交接单“验收线评审要点”要求报告写到 `docs/tests/<日期>_s2_6_lower_design_review.md`，编排提示词指定 `docs/tests/2026-11-30_s2_6_lower_design_acceptance.md`，两者不一致；按编排提示词命名，任务日志里说的 `_review.md` 即指本文件。
