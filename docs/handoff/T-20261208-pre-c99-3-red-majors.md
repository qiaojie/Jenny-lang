# T-20261208-pre-c99-3-red-majors：C99-3 前红牌清零与用户算符闭环单（关闭 🔴 `D404` / 🔴 `D406` / ⚪ `D405` / 🔴 `D396`）

- **来自 / 交给：** agy-code → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `develop`（`C99-2b` 已验收合入并推送 `a7509a50`，基准提交见本单提交）
- **工作位置：** 编排器独立 worktree（`orch/T-20261208-pre-c99-3-red-majors`）
- **必读：**
  - [`docs/ledger/compiler.md`](../ledger/compiler.md) 条目 [`D404`](../ledger/compiler.md#d404)、[`D405`](../ledger/compiler.md#d405)、[`D406`](../ledger/compiler.md#d406)、[`D396`](../ledger/compiler.md#d396)
  - [`docs/tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md) §3（`D404`/`D405`/`D406` 实测复现与关联风险）
  - [`docs/tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md) 与探针 [`run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs)（`D04`–`D13`）
  - 现行规范：[`R03` §1.1 / §1.2 / §1.5 `IT-1`](../design/specs/reference/03_traits_and_generics.md)、[`R15` `E0513`/`E0516`](../design/specs/reference/15_diagnostics_registry.md)、[`R13`](../design/specs/reference/13_gc_and_managed_heap.md)
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在任务日志 `docs/log/tasks/T-20261208-pre-c99-3-red-majors.md` 写完整 4 项触点扫描、单一真值源改法、失败关闭防线（FC 清单）与 `impact-predict` 代码块，经 `claude-acceptance` 核对通过后再进入编码
- **落地的提案：** 无（仅按用户 2026-12-08 对 `D396` 拍板的 **方案 A1**，在 `R03 §1.1` 第 2 条与 `R15` `E0513` 补写半句类型别名展开口径并跑 `diag-sync`）

---

## 1. 背景与目标

`C99-2b` 已合入，`M0.2.3` 距离最终收官切片 `C99-3`（`E50` 全量 `jrt ↔ C99` 黄金差分 + `v0.2` 正式准出）仅一步之遥。但在启动 `C99-3` 前，台账新登记了 **3 条开放 🔴 Major + 1 条紧密配对能力缺口**（均属基线既有）：
- `D404`（C99 `return` 局部 `var Vec` 触发 ASan `double-free`）与 `D405` + `D406`（C99 缺用户 `@operator` 方法单态化 + `gc_roots.ts` 安全点漏判用户 `==`/`!=`/`[]` 算符）会直接撞穿 `C99-3` 的 `E50` 全量差分与 ASan 门禁；
- `D396`（经类型别名写固有 `impl` 绕过孤儿/原语规则并在 `jrt` 报 `illtyped`）须在 `v0.2` 准出前清零。

本单一次性以**根本解决**方式关闭上述 4 条台账，使全仓开放 🔴 Major 重新归 **0**，为 `C99-3` 扫清全部已知障碍。

---

## 2. 用户已定口径（2026-12-08 拍板，不得改写或缩小）

- **`D396` 拍板选方案 A1（统一展开类型别名后按真实目标类型判）**：
  1. 遵循 [`R03 §1.5 IT-1 (f)`](../design/specs/reference/03_traits_and_generics.md#L228)“类型别名先展开”，对固有 `impl Alias { ... }` 与 `impl<...> Alias<...> { ... }` 统一先展开类型别名（含多级别名与带参泛型别名，防环）；
  2. **展开为本包用户 `struct` / `enum`**：**合法放行**——检查器、`borrow_cfg`、`backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/` 全链路统一按展开后的真实名义类型登记与分派方法（`type A = S; impl A { fn n(self) -> i64 { ... } }` 后调用 `s.n()` 在 `jrt` 与 C99 均正常运行）；
  3. **展开为引用构造器**（`heap`/`gc`/`gc(weak)`/`arena`/`handle`/`handle(own)`/`borrow`/`borrow(mut)`/`shared`/`raw`）：维持 [`R03 §1.5 IT-1 (h)`](../design/specs/reference/03_traits_and_generics.md#L230) 报 **`E0516_IMPL_TARGET_MALFORMED`**；
  4. **展开为非本包名义类型**（外包名义类型、内建名义类型 `Vec`/`String`/`SlotBuf`/`BumpArena` 等）**或原语 / 切片 / 非名义类型**（`i64`/`bool`/`str`/`literal`/`[]T`/`mut []T`/元组/数组/可空/结果/函数/`dyn`）：在语义层统一报 **`E0513_ORPHAN_IMPL`**（不复用解析期码 `E0105`；直接写 `impl i64 {}` / `impl mut []T {}` 维持解析期 `E0105` 不变）；
  5. 同步在 [`R03 §1.1` 第 2 条](../design/specs/reference/03_traits_and_generics.md#L24) 与 [`R15` `E0513`](../design/specs/reference/15_diagnostics_registry.md#L145) 补明该展开口径，运行 `cd compiler && node src/jenny.ts diag-sync` 与 `diag-check` 保持零漂移。

---

## 3. 四项修复规格与精确代码触点

### 3.1 🔴 [`D404`](../ledger/compiler.md#d404)：C99 `return` 局部可变容器二次释放（`attempting double-free`）

- **已核触点**：`compiler/src/backend/c99/emit_stmt.ts:1196–1240`（`emitReturnStmt` 与 `consumeValOwnership`）；同步普查 `emit_expr.ts` / `emit_stmt.ts` 中所有隐式移出路径（如块尾表达式返回值、`if`/`match` 分支返回局部、`var` 局部 `Vec`/`String`/`heap`/含堆成员结构体/`Vec<gc T>`）。
- **复现探针**：`docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW11_temp_field_matrix2/{m3.jn,k2.jn,k4.jn}`。
- **根本修法**：统一令 `return local`（含 `var` 与 `val`、写过的 `Vec<T>`/`SlotBuf<T>`/`String`/`heap`/自定义聚合体）与 `return own local` 走同一所有权移出失活路径，返回拷贝完成后立刻将源局部 `_alive` 置 `false`（并按需清零 GC 影子槽），彻底杜绝 `emitScopeExitDrops` 对已返出局部二次析构。
- **回归锁**：在 `compiler/tests/c99/core_tests.ts`（或 `domains_modules_tests.ts`，均由 `E49` 驱动）新增回归矩阵，覆盖 `var`/`val` × `Vec<i64>` / `Vec<gc T>` / `String` / 含 `Vec` 结构体 × 直接 `return v` 与条件分支 `return v`，在 Linux `--sanitize=address,undefined` 与 `JENNY_RT_AUDIT_ALLOC=1` 下 `live_allocs == 0`、0 报错。

### 3.2 🔴 [`D406`](../ledger/compiler.md#d406)：共用 GC 降级层 `mayHitSafepoint` 补齐用户 `@operator` 安全点判定

- **已核触点**：`compiler/src/backend/lower/gc_roots.ts:450–495`（`mayHitSafepoint`），特别是：
  - `:468–474` `BinaryExpr`：去掉 `e.op !== "==" && e.op !== "!="` 的错误排除（只要左操作数为用户名义类型或泛型形参且可能解析到用户 `@operator` / `impl Eq` / `impl Ord` 方法，即按保守口径判为可能命中安全点）；
  - `IndexExpr`（及 `IndexAssign`）：不再只递归子表达式，对目标为用户名义类型且可能带 `@operator("[]")` / `@operator("[]=")` 的表达式判为安全点；
  - 同步普查 `UnaryExpr`（含用户 `@operator`）、`ForStmt` 及复合赋值等算符点位，确保 14 个白名单用户算符全覆盖。
- **复现探针**：`docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2b_domains_modules_acceptance_probes/RW12_user_op_safepoint/{q1_user_index.jn,q2_user_eq.jn}`。
- **回归锁**：在 `compiler/tests/lower/gc_lower_tests.ts`（`E44`）补齐 `q1`/`q2` 同构计划层锁（断言匿名临时宿主写入 `tempRootByExpr`），并确认 `q1`/`q2` 在 `jrt` 默认档与 `--gc-audit=stress` 档均 0 漏根。

### 3.3 ⚪ [`D405`](../ledger/compiler.md#d405)：C99 后端补齐 14 个白名单用户 `@operator` 方法单态化与调用生成

- **前置依赖**：必须与 §3.2 `D406` 同批修复并先确保安全点覆盖，防止引入 C99 真实 UAF。
- **已核触点**：
  - `compiler/src/backend/lower/mono.ts:1038–1091`（`scanExpr` 的 `UnaryExpr`、`BinaryExpr`、`IndexExpr` 及赋值下标点位）：除自动派生 `Eq`/`Ord` 外，统一按算符名查找并登记命中的用户 `@operator(...)` `impl` 方法（含泛型结构体 `impl<T> ...` 与跨模块导入类型）进入单态化工作表；
  - `compiler/src/backend/c99/emit_expr.ts` / `emit_stmt.ts`（及 `emit_decl.ts`）：在二元、一元、下标读/写算符代码生成处按统一入口分派到对应单态化用户 `@operator` 方法（覆盖全部 14 个白名单算符：`+` `-` `*` `/` `%` `==` `!=` `<` `<=` `>` `>=` `unary -` `[]` `[]=`，正确处理 `self` / `mut self` / `own self` 与 `KA`/`KB` GC 守卫及安全点临时根）。
- **复现探针**：`RW12_user_op_safepoint/{u_eq.jn,q1_user_index.jn,q2_user_eq.jn}`。
- **回归锁**：在 `compiler/tests/c99/domains_modules_tests.ts`（`E49`）补齐 14 个白名单用户 `@operator` 端到端测试 + `q1`/`q2` 在 C99 默认档、`--gc-audit=stress` 与 `--sanitize=address,undefined` 下的 `jrt ↔ C99` 双侧对拍与 `live_allocs == 0`。

### 3.4 🔴 [`D396`](../ledger/compiler.md#d396)：固有 `impl` 目标按方案 A1 展开类型别名全链路收敛

- **已核触点**：
  - **检查器**：`compiler/src/verify/decl_check/decl_rules.ts:544–568`（固有 `impl` 孤儿检查）、`decl_index.ts`、`impl_pat.ts`、以及 `compiler/src/verify/borrow_cfg/`（确认 `impl Alias` 展开后方法借用签名与 `impl S` 走同一目标键，且 `impl A` 与 `impl S` 同名方法正确触发 `E0317` 重叠冲突！）；
  - **后端**：`compiler/src/backend/js/gen.ts:868–894`（`collectImpl` 的 `implOwner(it)` 展开类型别名到真实名义类型键）、`compiler/src/backend/lower/mono.ts` & `gc_guards.ts` & `gc_roots.ts` & `compiler/src/backend/c99/`（确保 `type A = S; impl A { ... }` 在 `jrt` 与 C99 均正常分派）；
  - **规范与真值源**：同步 [`R03 §1.1` 第 2 条](../design/specs/reference/03_traits_and_generics.md#L24) 与 [`R15` `E0513`](../design/specs/reference/15_diagnostics_registry.md#L145)（仅补写方案 A1 口径），跑 `diag-sync` + `diag-check` + `spec_audit`。
- **复现探针**：`docs/design/archive/v0.2-acceptance-probes/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs` 的 `D04`–`D13`。
- **回归锁**：在 `compiler/tests/spec_corpus/E0513/` 补充正反例语料（覆盖：`type V = Vec<i64>; impl V` 报 `E0513`、`type I = i64; impl I` 报 `E0513`、`type MS = mut []i64; impl MS` 报 `E0513`、`type T = (i64, i64); impl T` 报 `E0513`、`type H = heap S; impl H` 报 `E0516`、`type A = S; impl A` 合法且 `jrt` + C99 均可调用 `s.n()`、以及多级别名与 `impl A`+`impl S` 同名方法冲突报 `E0317`）。

---

## 4. 明确不做什么

- 不新建 `c99_diff.ts`（`E50`）也不回填 L2 基准数据（留给紧随其后的收官单 `C99-3`）；
- 不处理范围外其他开放 Minor / 结构债（如 `D394`/`D395`/`D399`/`D400`/`D401`）；
- 不改 `runtime/c99/` 纯 C 源码（四项均在编译器 TS 侧与规范说明内闭合）。

---

## 5. 完成标准与验证要求

1. **第 0 步设计卡**：先在 `docs/log/tasks/T-20261208-pre-c99-3-red-majors.md` 落盘完整设计卡（含 `## 待用户裁定项`、`## 请验收线确认项`、4 项统一入口与 FC 清单、`impact-predict` 代码块——若 `D396` 导致既有历史探针 `D04`～`D13` 等新增 `E0513` 拒绝，须提前逐条写入 `impact-predict`），通过 `STEP0_REVIEW`。
2. **门禁与真实入口全绿**：
   - 四大真值源一致：`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全 0 漂移；
   - `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit`：0 错误；
   - `cd compiler && node tools/lower_import_guard.ts --self-test`：0 违规；
   - `cd compiler && node tools/regress.ts --only E16,E43,E44,E48,E49` 与 `node tools/regress.ts --catalog` 全绿；
   - `RW11_temp_field_matrix2/{m3,k2,k4}`、`RW12_user_op_safepoint/{u_eq,q1_user_index,q2_user_eq}` 与 `D04`～`D13` 全部按预期通过（C99 含 Linux `--sanitize=address,undefined` 与 `--gc-audit=stress` 0 报错、`live_allocs == 0`）；
   - 提交前运行 `node tools/orchestrator.ts verify`（全量 `E1`–`E49` + `preflight` 全绿；`impact_scan` **仅预测外变化才停单**）。
3. **新种子差分模糊**：从本批次 `docs/orchestrator/batches/B-20261208-pre-c99-3-red-majors/fuzz_seeds.json` 取 1 个未用种子（追加 `allocations` `phase: "IMPLEMENTING"`，**不改**全局 `docs/tests/fuzz_seeds.json`）实跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`，确认健全性缺陷 `0 / 0`。
4. **撤回变异自证（至少 4 刀，在 `/tmp` 副本上完成并清理）**：
   - M1：撤回 `D404` `return var v` 的 `_alive` 失活标记 → `E49` 新增 `var Vec` 回归在 ASan 下变红；
   - M2：撤回 `D406` `mayHitSafepoint` 对 `==`/`!=` 或 `IndexExpr` 的修复 → `E44` 新增计划锁或 `jrt` 漏根测试变红；
   - M3：撤回 `D405` `mono.ts` 用户 `@operator` 收集 → `E49` 用户算符 C99 回归变红；
   - M4：撤回 `D396` 固有 `impl` 别名展开（检查器或 `gen.ts` 任一处）→ `E16` `E0513` 新增语料变红。
5. **文档与台账闭环**：
   - `docs/ledger/compiler.md` 为 `D404`、`D405`、`D406`、`D396` 分别追加状态轨迹 `→ **已修，待独立验收**`（严禁改写既有轨迹或误追加到相邻卡片）；
   - 在 `docs/log/tasks/T-20261208-pre-c99-3-red-majors.md` 如实记录提交态实测数字、修法性质与变异结果；
   - 本交接单末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-07）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- D406 收窄判定的失败关闭补充：typeMayHaveUserEqOrOrd 从保守口径收窄为精确口径后，信息不全时必须返回 true，不得返回 false。①userEqTypes 的统计范围要包括经 operatorOf(fn, traitMember) 取得的 trait 默认方法织入的 @operator("==")，以及空块盖章继承的默认 @operator（R03 §1.2 第 2 条“经 trait 默认体织入的 @operator("==") 同样等价”），泛型 impl（impl<T> Eq for W<T>）按类型头记入；②遇到无法识别的类型节点（TypeDyn、未在 structs/enums 中解析到的 TypeName、递归防环提前命中）一律返回 true；③这个集合必须以闭世界全部 genFiles 为输入，与 buildLowerGcInput 口径一致，不能只看当前模块；④建议从 mono 和 C99 已有的“手写 Eq/Ord”判定入口（traitImpls 与 findManualTraitMethod 同源的那一处）推导，或把这个判定抽成 lower 层的共用函数，避免第三份“谁有手写 Eq”的判定表；⑤E44 补一条跨模块用例作为计划锁：另一模块里带 @operator("==") 的 Key，作为字段嵌在本模块的 Outer 中，对 Outer == Outer 断言会登记安全点；再补一条撤回变异：把 userEqTypes 改成只统计当前模块，这条锁必须变红。
- FC-14 措辞对齐：§2.3 写明，arena_elide 收到恒等回调时会回落到既有的 aliasesByKey / aliasesByBare，而 FC-14 写的是“无裸名回退表”，两处表述冲突。请改成“生产路径只经注入的 expandAliasFn；单测恒等回调时复用文件内既有别名表，且仍受 FC-19 失败关闭兜底”，以免验收时误判。
- resolver.ts 的关联常量收敛不得另写第二套展开逻辑：如果 resolver 侧别名以 declKey 为键，与 resolveImplTargetType 期望的映射键形式不一致，应在调用点构造适配的 TypeAliasDecl 映射后调用同一入口，不得在 resolver 内手写别名链展开；跨模块别名（type A = m.S; impl A { const K }，以 m.S.K 或 S.K 访问）要列入 R3 的端到端用例。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收（`agy-code`，2026-12-08）
- **代码提交**：`70fdcc55`、`c19bf114`、`033ccf36`（外加三件套文档收口提交）
- **四项修复与性质（4×根本解决，0 临时措施）**：
  1. `D404`（根本）：`emit_expr.ts` `consumeValOwnership` 单一入口对非 `SharedValue` 活局部隐式移出失活 `sourceLocalAliveFlag` 并清零 `sourceLocalGcRootRef`，同源收口 `??`/`?`/`catch` 解包、`ToHeapDyn` 清根、`emitBlock` `outerSlot` 复合根与 `never` 尾返。
  2. `D406`（根本）：`backend/lower/gc_guards.ts` 单源闭世界 `collectManualEqOrdTypes` + 失败关闭 `typeMayHaveUserEqOrOrd` + `hasUserBinaryOperatorInCtx`/`hasUserIndexTargetInCtx`/`hasUserAssignOpInCtx` 供 `gc_guards` 与 `gc_roots` 共用，覆盖 `==`/`!=`/`[]`/`[]=`/`op=` 安全点与 `IndexExpr` `call_arg_read` 守卫（JS/C99 双侧消费）。
  3. `D405`（根本）：`mono.ts` 新增 `MonoProgram.operatorFns` 经 `core/operator_attr.ts` 单源收集全 14 串 / 15 形态与 `impl Eq`/`Ord`（含复合子字段递归），C99 删 `binaryOpMethodName` 改经 `tryFindMonoOperator`/`findMonoOperator` 失败关闭分派并补全 `!=` 取反、`[]=`、只读 `self` `op=`、自动脱壳与 `KA`/`KB` 守卫。
  4. `D396`（根本，用户方案 A1）：`sema/type_subst.ts` `resolveImplTargetType` 唯一入口覆盖全流水线 16 处 + `arena_elide.ts` 复用注入回调及 FC-19 失败关闭（零 `verify/`/`sema/` 导入），并同步 `R03 §1.1` 与 `R15` `E0513`/`E0516`。
- **提交态实测（`033ccf36`）**：
  - `node tools/orchestrator.ts verify`：**通过**（`preflight` 全绿、`impact_scan` 0 预测外变化、`patch_census` `S=79(+1) F=29 T=5 R=243 W=123(+1) K=47 G=12`、`regress` **49/49**、`regress --catalog` 一致）；
  - `tsc --noEmit` 0 错误、`lower_import_guard --self-test` 37/37、四大真值源 0 漂移；
  - `spec_corpus --cross-check`（3211 条 × 5 遍 + CLI 16 条）：差异 `0`；
  - `gc_lower_tests` 32/32、`jrt_tests` 146/146、`domains_modules_tests` 17/17、`RW11/{m3,k2,k4}` 3/3 C99 ASan `live_allocs=0`、`RW12/{u_eq,q1,q2,q3,q4}` 5/5 五档全通、`run_probes.mjs --only=D` 全符合；
  - 新种子模糊（批次 `fuzz_seeds.json` `seed=503446000`，`--n 3000`）：健全性缺陷 **`0 / 0`**、审计缺陷 **`0`**；
  - 撤回变异（`/tmp` 导出副本执行并已清理）：**M1 / M2a / M2b / M3 / M4 / M5 全部 6/6 杀伤**。
- **台账与文档**：已为 `docs/ledger/compiler.md` 中 `D396`/`D404`/`D405`/`D406` 追加 `→ **已修，待独立验收**`；详见任务日志 [`docs/log/tasks/T-20261208-pre-c99-3-red-majors.md`](../log/tasks/T-20261208-pre-c99-3-red-majors.md)。

## 验收结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-12-08），对象 `e46f59e5`（代码 `70fdcc55` / `c19bf114` / `033ccf36`），报告 [`2026-12-07_pre_c99_3_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md)
- **修法性质：** `D404` / `D405` / `D406` / `D396` 均判为根本解决，临时措施 0
- **门禁（主控实测）：** `regress --full` 49/49、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `503446001` / `503446002`（`--gc-fault`）健全性缺陷 0 / 0
- **撤回变异：** 5/5 变红（M1 `D15`、M2 `gc_lower_tests` 31/32、M3 `D16` `MONO_OPERATOR_NOT_FOUND`、M4 `E0513`/`E0516`/`E0317` 语料 57/70、M5 `jrt_tests` `alias_mut_self_ok`）
- **留出探针：** 18 组（D404 五种移出形态、D405 trait 默认织入 / 泛型多实例 / `own` + `op=` + `[]=` / 同名异源 + `.jni` 配对、D406 别名 impl / Ord / 可空 / 枚举 / 泛型 / `[]=` / `+=` / 跨模块、D396 反例与正例五维），待验全部符合预期；基线上 D404 五个探针报 ASan、D406 探针有 7 + 4 处漏根
- **新登记（基线既有、根因独立、不阻塞本单）：** [`D407`](../ledger/compiler.md#d407)（C99 经别名名访问关联函数 / 常量失败关闭）、[`D408`](../ledger/compiler.md#d408)（`impl Trait for 别名` 签名写展开类型误报 `E0511`）
