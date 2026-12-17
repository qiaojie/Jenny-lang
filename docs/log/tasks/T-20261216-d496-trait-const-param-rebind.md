# 任务日志：`T-20261216-d496-trait-const-param-rebind`

- **任务 ID**：`T-20261216-d496-trait-const-param-rebind`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（第 3 单）
- **交接单**：[`docs/handoff/T-20261216-d496-trait-const-param-rebind.md`](../../handoff/T-20261216-d496-trait-const-param-rebind.md)
- **对应台账**：[`D496`](../../ledger/compiler.md#d496)
- **执行角色**：`agy-code`（实施线）
- **基线分支 / 对照基准**：`develop`（`2c736dda0`）
- **工作分支**：`orch/T-20261216-d496-trait-const-param-rebind`
- **当前状态**：🔎 自检通过，待独立验收

---

## 1. 计划与影响面（G1）

### 1.1 根因分析

在 `compiler/src/sema/type_subst.ts` 中：
1. `buildTraitContractRebindOptions` 仅把方法级 `const` 泛型形参放入 `typeParams`/`typeArgs`（仅影响 `subTy` 代换类型位置），未写入值表达式侧的 `paramRename`；
2. 同时，对于 Trait 级 `const` 泛型形参（`trait Tr<const N: isize>`）：
   - 当 `impl<const M: isize> Tr<M> for Box<M>` 绑定到改名的 `impl` 级常量形参时，未写入 `paramRename`；
   - 当 `impl Tr<5> for S`、`impl Tr<K> for S`、`impl<const M: isize> Tr<(M + 1)> for Box<M>` 绑定到具体常量字面量 / 模块常量 / 复合常量表达式时，值表达式侧缺少对应表达式替换通道（`constExprSubst`）；
3. 导致继承的 `requires` / `else` / `ensures` 契约表达式以及 `decl_rules.ts` 的 `E0507`/`E0508` 蕴含校验中，值位置仍保留旧常量形参名：`check` 零诊断（或 `E0507` 误报 / `E0508` 漏报），`jrt` 报 `未定义的名字`，C99 报 `UNRESOLVED_IDENT`；互换名 `<const A, const B>` ↔ `<const B, const A>` 更会静默绑定反位并错误触发 `CONTRACT_VIOLATION`。

### 1.2 修复表与修法性质

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `D496`（方法级与 Trait 级常量泛型形参在继承契约中未按位置重绑定） | `sema/type_subst.ts` 契约重绑定缺常量形参值侧映射 | 全部 5 个下游消费方均走 `buildTraitContractRebindOptions` + `rebindTraitContractExpr`：`verify/decl_check/decl_rules.ts`（`E0507`/`E0508`）、`backend/lower/mono.ts`、`backend/c99/emit_stmt.ts`、`backend/js/gen.ts`、`fv/call_graph.ts` | 将 `constArgToExpr` 迁入 `type_subst.ts`（`type_id.ts` 原样重导出）；`buildTraitContractRebindOptions` 按外到内作用域序（Trait 级 `const` → 方法级 `const` → 方法值形参）构建 `paramRename` + `constExprSubst` 并处理内层同名遮蔽；`rebindTraitContractExpr` 合并为单张词法映射做并行单遍查表替换（尊重全部 9 处局部阴影、不改写 `FieldExpr.name` / `FieldInit.name` 与带 `declKey` 的模块声明） | **根本**（改在规则唯一定义处，零按语法形状特判、零侧信道表，`patch_census` 6 项指标净增全为 0） | E49 `T26` `d496_trait_const_param_rebind_tests.ts`（7 项）、E50 `G5:D496-trait-const-param-rebind`、`E0507-P9..P10`、`E0507-N3..N4`、`E0508-N3..N4`（6 条语料，1 分支 1 文件） | 已自检关闭，待独立验收 |

- **严格不碰**：`docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`、`resolveEffectiveFnContracts` 的 `.jni`/`.jn` 双侧合取逻辑（`D493` 范围）。

---

## 2. G2 先红实测

### 2.1 基线探针复现（修改前）

- 探针 `docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn`：
  - 说明：该历史探针文件位于仓内 `Tapestry.toml` 包树下且写 `pub fn main()`，在 `R1.1`/`R1.2` 合入后触发 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`；改为入口 `fn main()` 在临时目录（同名 `b04_trait_contract_const_rename.jn`）执行实测：
    - `check`：零诊断通过；
    - `jrt`：`unrunnable  S.f：未定义的名字 A`；
    - `C99`：`[UNRESOLVED_IDENT] C99 代码生成内部失败关闭：未解析标识符 'A'`。
- 新增测试套件与语料修改前跑红实测：
  - `compiler/tests/c99/d496_trait_const_param_rebind_tests.ts`：**0 / 6 通过**（全部通过 `check` 零诊断，分别在 `C99` `UNRESOLVED_IDENT` `A`/`N` 或 `jrt` 反位 `CONTRACT_VIOLATION` / `else` 误返 `-1` 失败）；
  - `E50` `G5:D496-trait-const-param-rebind`：**0 / 1 通过**（`[UNRESOLVED_IDENT] 未解析标识符 'A'`）；
  - `spec_corpus --only E0507`：**12 / 14 通过**（`E0507-P9` 误报 `E0507`、`E0507-N4` 漏报 `E0507`）；
  - `spec_corpus --only E0508`：**5 / 7 通过**（`E0508-N3`、`E0508-N4` 漏报 `E0508`）。

---

## 3. 做了什么与提交

### 3.1 代码与测试改动

1. **`compiler/src/sema/type_subst.ts` & `compiler/src/sema/type_id.ts`**：
   - 将 `constArgToExpr` 迁入 `type_subst.ts` 并由 `type_id.ts` 原样重导出，消除循环依赖且保持单一实现；
   - `TraitContractRebindOptions` 增加可选字段 `constExprSubst?: ReadonlyMap<string, Expr>`；
   - `buildTraitContractRebindOptions` 按“Trait 级 `const` 形参 → 方法级 `const` 形参 → 方法值形参”外到内作用域序同步写入 `paramRename`（方法级 `const` 形参改名/互换、Trait 级 `const` 形参映射到裸 `impl` 级 `const` 形参）与 `constExprSubst`（Trait 级 `const` 形参绑定具体字面量、模块常量、关联常量或复合常量表达式），并按词法遮蔽跳过被方法级同名遮蔽的 Trait 级形参、对被方法值形参同名遮蔽的外层绑定执行 `delete`；
   - `rebindTraitContractExpr` 将 `paramRename` 与 `constExprSubst` 合并为单张 `active: Map<string, RebindValueTarget>`，全部 9 处局部阴影点共用泛型 `subtractRename<T>` 同步剥离；`IdentExpr` 执行并行单遍查表替换（不二次递归，整数字面量替身优先保留原 `const` 形参类型与 `coerce`，绝不改写带 `declKey` 的模块声明或 `FieldExpr.name`/`FieldInit.name`）。
2. **双后端与语料回归测试**：
   - 新增 `compiler/tests/c99/d496_trait_const_param_rebind_tests.ts`（7 项全绿：单 `const` 改名、双参互换与三参轮换、`requires ... else` + `ensures` + `old(...)`、Trait 级常量绑定 5 形态全矩阵、局部阴影/字段名/类型位常量保护、泛型调用与配对 `.jni`/`.jn` 蓝图、AST 级不变量单测；含 64 位双端执行 + 32 位 C99 代码生成），接入 E49 `compiler/tests/lower/c99_abi_lower_tests.ts` `T26`；
   - 新增 E50 `compiler/tools/c99_diff.ts` `G5:D496-trait-const-param-rebind` 双后端黄金差分用例；
   - 新增 6 条 `spec_corpus` 语料（1 分支 1 文件）：`E0507-P9.jn`、`E0507-N3.jn`、`E0507-P10.jn`、`E0507-N4.jn`、`E0508-N3.jn`、`E0508-N4.jn`。
3. **台账与 Fuzz 种子登记**：
   - 更新 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d496) 中 `D496` 状态为 `待验收` 并追加状态轨迹；
   - 在本批次 [`docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/fuzz_seeds.json`](../../orchestrator/batches/B-20261216-baseline-d494-d495-d496/fuzz_seeds.json) 追加登记新种子 `862887018`（`phase: "IMPLEMENTING"`）。

### 3.2 提交记录

- `8b4083f4c`：`[agy-code] feat(compiler): D496 Trait 继承契约补齐方法级与 Trait 级常量泛型形参按位置重绑定——7/7 双端单测、E50 差分与 E0507/E0508 6 语料全绿`
- `82a741354`：`[agy-code] docs(tasks): T-20261216-d496-trait-const-param-rebind 任务日志初稿（G1 计划与 G2 先红）`
- 收尾文档提交：本日志定稿 + 交接单末尾 `## 完成情况汇总`（紧随其后）。

---

## 4. 提交态验证实测（G4）

### 4.1 主控自检门禁（`node tools/orchestrator.ts verify` @ `82a741354`）

- **状态**：✅ 通过（耗时 1379.0s，已由主控入账）
- **`preflight`**：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）
- **`impact_scan`（第 6 项）**：`[PASS]`，按全空预测清单比对，**0 条预测外影响**
- **`patch_census`（第 8 项）**：`[PASS]`，当前树 vs 基准树（`develop`）合计：`S=108 F=45 T=7 R=214 W=173 K=39 G=13`（6 项指标增减全为 **0**，无异常净增）
- **`formal_check`（第 9 项）**：`[SKIP]`，未触及 `formal/` 路径
- **`regress`**：**52 / 52 全绿**（含 E19 `typecheck` 0 错误、E37 状态守卫、E43 导入方向守卫、E49 `T26` 7/7、E50 含 `G5:D496-trait-const-param-rebind`）
- **`regress --catalog`**：**一致**

### 4.2 专项与定向验证实测

- `b04_trait_contract_const_rename`（临时目录 `fn main()` 对照）：`check` 零诊断，`jrt` `✓ main: pass`，`C99` 退出码 `0`；
- `cd compiler && node tests/c99/d496_trait_const_param_rebind_tests.ts`：**7 / 7 通过**（1304ms）；
- `cd compiler && node tools/c99_diff.ts --filter G5:D496`：**runtimeDiffPassed=1, failed=0**（1.74s）；
- `cd compiler && node tools/spec_corpus.ts --only E0507`：**14 / 14 通过**；`--only E0508`：**7 / 7 通过**；
- `node compiler/tools/docs_audit.ts`：退出码 `0`，312 个文件失效链接 `0`；
- **新种子 Fuzz**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 862887018 --show 0`——语料种子 3166，变异体 2006，参考执行 291569 步，接受 295 / 拒绝 1711，**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0、不可达变异体 0**。

### 4.3 导出副本 5 刀撤回变异自证（100% 击杀）

在 `git archive HEAD`（`82a741354`）独立导出副本上对本轮核心分支逐一撤回：

| 变异 | 撤回内容 | 门禁结果 |
| :--- | :--- | :--- |
| M1 | 撤回方法级 `if (ttp.isConst) { paramRename.set(...) }` | **KILLED**：`D496_01` C99 `UNRESOLVED_IDENT A`、`D496_02` jrt `CONTRACT_VIOLATION` 等失败 |
| M2 | 撤回 Trait 级 `if (trTp.isConst) { ... }` 分支 | **KILLED**：`D496_04` C99 `UNRESOLVED_IDENT N` 失败 |
| M3 | 将 `IdentExpr` 重命名改为两步串行查找破坏并行互换 | **KILLED**：`D496_02`、`D496_03`、`D496_04` 失败 |
| M4 | 撤回外层同名遮蔽守卫（`methodTpNames` 与值形参 `delete`） | **KILLED**：`D496_07` AST 不变量单测失败 |
| M5 | 撤回常量形参重绑定对 `E0507`/`E0508` 的支持 | **KILLED**：`spec_corpus` `E0507-N4` 缺报、`E0507-P9` 误报 |

---

## 5. 没做 / 交接

- **实现提交**：`8b4083f4c`（`verify` 入账提交 `82a741354`，随后仅追加本中性文档提交）；
- **声称关闭**：台账 `D496`（已推进至 `待验收`，待独立验收关闭）；
- **G2 / G4 汇总**：G2 先红全数命中（双端套件 0/6、E50 0/1、`E0507` 12/14、`E0508` 5/7）；G4 `verify` `regress 52/52`、`--catalog` 一致、`impact_scan` 0 预测外、`patch_census` 6 项全 +0、`fuzz` 种子 `862887018` 0 缺陷、撤回变异 5/5 击杀；
- **修法性质汇总**：根本 1 项 / 补丁 0 项 / 临时措施 0 项（无新增或退役临时措施）；
- **已知未做（范围外）**：
  - 未触及 `.jni`/`.jn` 双侧合取逻辑（留待 `R2c` 清理 `D493`）；
  - 未触及非 `isize` 常量泛型在 `jrt` `dictCode` 固定按 `isize` 发码的既有基线限制（与 `D496` 改名重绑定根因独立）。

---

## 6. 返工轮（2026-12-18：根治验收 R1 / R2 与补锁 M3 / M7 / M8 撤回变异）

依据独立验收报告 [`2026-12-17_d496_trait_const_param_rebind_acceptance.md`](../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md)，本轮仅修复验收必改项，不触及基线既有 `D516`～`D519`。

### 6.1 返工修复表与修法性质

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `R1`（Trait 级常量绑定到模块常量/关联常量/复合表达式，在单条契约内引用 2+ 次时 C99 报 `GC_EXPR_DUPLICATE_EMIT`） | `sema/type_subst.ts#rebindTraitContractExpr` 的 `IdentExpr` 分支复用同一替身 `Expr` 对象引用 | 全部 `constExprSubst` 替换点（模块常量、关联常量、字面量、复合表达式，涵盖 `requires`/`else`/`ensures` 全部子句） | 新增纯函数 `cloneAstTree<T>`，在 `IdentExpr` 每次命中 `constExprSubst` 时深拷贝整棵 AST 子树，确保每个替换点拥有独立节点身份；不放宽 C99 重复求值守卫 | **根本**（唯一替换入口深拷贝，零特判、零侧信道表，`patch_census` 增减全 0） | `D496_08`（字面量/模块常量/关联常量/复合表达式单条契约各引 3 次 + 优先级 `N * 2 - N`，双端放行与违约对照）；E50 `G5:D496` 扩充 `N` 三次引用 | 已自检关闭，待独立验收 |
| `R2`（改名后的新名字或复合替身引用的 `impl` 形参与契约局部绑定同名时被捕获，导致合法被拦或违约静默放行；值形参 `D05` 同根） | `sema/type_subst.ts#rebindTraitContractExpr` 进入局部绑定时只剥离遮蔽键，未对与剩余替换目标冲突的局部绑定做捕获规避（α-重命名） | 全部 10 类局部绑定入口：`val`、`var`（含 `AssignStmt` 基部）、`match`（含记录模式简写 `{ B }` 保留字段名展开为 `{ B: rb_B_1 }`）、`if is` / `&&` 左部、`guard is`、`while is`、`for`（`item`/`second`/`itemPattern`）、`catch`、闭包形参/变参/显式初值捕获项、`AnnotatedStmt` | 新增 `collectAstIdentNames` + `enterBinders` + `rwCondWithIsBinds` + `rwStmtInBlock`：先收集全树及替换表全部名字防撞名，进入任意局部绑定时对落入剩余替换目标（含改名目标与复合替身引用的全部标识符）的局部名分配 `rb_<name>_<seq>` 并更新 `nextActive`；常量形参与值形参共用同一入口，同步清理已废弃的 `collectCondIsBindNames` | **根本**（单一词法绑定入口全覆盖 10 类绑定形态，常量与值形参统一，零特判、`patch_census` 增减全 0） | `D496_09`（`val`/`var`+赋值/`match`/`if is`/`guard is`/`for`/`catch`/闭包形参与显式捕获项/值形参/复合实参，放行 + 7 项违约双端对照）；`D496_07(e)` 记录模式简写展开单测；E50 `G5:D496` 扩充 `val`+`match` 捕获规避 | 已自检关闭，待独立验收 |
| `M3` / `M7` / `M8` 撤回变异未锁 | `M3` 为不可达死分支；`M7`/`M8` 缺定向运行期锁 | `buildTraitContractRebindOptions` 与 `rebindTraitContractExpr` `IdentExpr` 替身定型/转换链继承 | ① **删除 `M3` 不可达分支**：经核查 `rd_parser.ts:937`（`looksLikeTupleTypeArg` 对单标识符 `(M)` 返回 `true`，解析为 `TypeName("M")` 而非 `TypeConstArg`）与 `resolver.ts:381`（`resolveTypeArgAsConstExpr` 仅转换带 `declKey` 的模块常量），`trArg.kind === "TypeConstArg" && trArg.expr.kind === "IdentExpr" && declKey === undefined` 从源码解析路径永不可达（若人工构造则由 `constArgToExpr` 经 `constExprSubst` 深拷贝 + 捕获规避同样正确处理），直接删除消除死分支；② **`M7` 补锁**：`D496_10` 增补 `const N: u8` + `impl U8Bits<5>` 下 `N.leading_zeros() == 5`（C99 实测 8 位得 `5`，撤回 `M7` 后按 `isize` 得 `61` 触发 `CONTRACT_VIOLATION`）；③ **`M8` 补锁**：`D496_10` 增补 `const N: i32` + `impl CoerceConst<K32>` 下 `use_dyn(N) == 5`（`ToDyn` 隐式转换链，双端通过，撤回 `M8` 后 C99 报 `MISSING_TODYN_COERCION`），并支持 `cloned.coerce` 与 `origCoerce` 叠加保留 | **根本**（删死分支 + 补齐高区分度运行期锁，9/9 撤回变异全击杀） | `D496_07(d)` + `D496_10`（`u8_lz` 与 `ToDyn`/`IntWiden`/`WrapNullable` 双端校验） | 已自检关闭，待独立验收 |

### 6.2 返工提交记录

- `858baafd8`：`[agy-code] feat(compiler): D496 返工根治 R1/R2——契约替身深拷贝与全绑定捕获规避 α-重命名，10/10 双端单测与 81 格验收探针 0 不符`
- `0773a5abb`：`[agy-code] feat(compiler): D496 返工删不可达 TypeConstArg 裸名分支并补齐 u8 字面量保型与 ToDyn 隐式转换链双端锁`
- 返工收尾文档提交：本日志定稿 + 交接单末尾 `## 完成情况汇总（返工）`（紧随其后，仅改中性文档）。

### 6.3 返工提交态验证实测（@ `0773a5abb`）

- **主控自检门禁（`node tools/orchestrator.ts verify` @ `0773a5abb`）**：
  - **状态**：✅ 通过（耗时 1022.0s，已由主控入账）
  - **`preflight`**：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）
  - **`impact_scan`（第 6 项）**：`[PASS]`，按全空预测清单比对，**0 条预测外影响**
  - **`patch_census`（第 8 项）**：`[PASS]`，当前树 vs 基准树（`develop`）合计：`S=108 F=45 T=7 R=214 W=173 K=39 G=13`（6 项指标增减全为 **0**）
  - **`formal_check`（第 9 项）**：`[SKIP]`，未触及 `formal/`
  - **`regress`**：**52 / 52 全绿**（含 E19 `typecheck` 0 错误、E37 状态守卫 27/27、E49 `T26` 10/10、E50 `G5:D496-trait-const-param-rebind`）
  - **`regress --catalog`**：**一致**
- **独立验收探针全量实测**：`node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler` → **`合计 81 格，不符 0`**（计分 69/69 全部符合，含 `A25`/`A29`–`A32` 与 `D01`/`D03`/`D05`/`D07`/`D09` 全转 `PASS`，`D13` 闭包捕获 C99 转 `ok`，12 格 `KNOWN` 基线既有不变）；
- **常驻专项验证**：`d496_trait_const_param_rebind_tests.ts` **10 / 10 通过**（2715ms）；`c99_diff.ts --filter G5:D496` **runtimeDiffPassed=1, failed=0**（0.71s）；`docs_audit.ts` 退出码 `0`（0 失效链接）；
- **返工新种子 Fuzz**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 862887020 --show 0`（已登记到本批次 `fuzz_seeds.json`）——语料种子 3166，变异体 2027，参考执行 427113 步，接受 300 / 拒绝 1727，**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0、不可达变异体 0**；
- **导出副本 9 刀撤回变异自证（@ `0773a5abb`，9 / 9 = 100% 击杀）**：

| 变异 | 撤回内容 | 门禁结果（`d496_trait_const_param_rebind_tests.ts`） |
| :--- | :--- | :--- |
| M1 | 撤回方法级 `const` 形参写入 `paramRename` | **KILLED**：`D496_01` C99 `UNRESOLVED_IDENT A`、`D496_02` jrt `CONTRACT_VIOLATION` 等失败 |
| M2 | 撤回 `constExprSubst.set` | **KILLED**：`D496_04` C99 `UNRESOLVED_IDENT N`、`D496_08` 失败 |
| M4 | 撤回 Trait 级裸 `TypeName` 改名分支 | **KILLED**：`D496_07` 失败 |
| M5 | 撤回方法级遮蔽 Trait 级守卫 `methodTpNames.has` | **KILLED**：`D496_07` 失败 |
| M6 | 撤回值形参遮蔽外层常量 `delete` | **KILLED**：`D496_07` 失败 |
| M7 | 撤回整数字面量替身保留原 `const` 形参类型 | **KILLED**：`D496_10` C99 `u8_lz` 报 `CONTRACT_VIOLATION` |
| M8 | 撤回替身继承原 `IdentExpr.coerce` 转换链 | **KILLED**：`D496_10` C99 报 `MISSING_TODYN_COERCION` |
| M9 | 将深拷贝 `cloneAstTree` 退化为浅拷贝 `{ ...hit.expr }` | **KILLED**：`D496_08` C99 报 `GC_EXPR_DUPLICATE_EMIT` |
| M10 | 关闭局部绑定捕获规避 α-重命名 | **KILLED**：`D496_07` 与 `D496_09` jrt `CONTRACT_VIOLATION` 失败 |

（注：原验收报告表中的 `M3` 已证实从源码解析不可达并已删除，无残留死分支。）

### 6.4 返工交接

- **实现提交**：`858baafd8` + `0773a5abb`（`verify` 入账提交 `0773a5abb`，随后仅追加中性文档提交）；
- **修法性质汇总（含返工累计）**：根本 4 项 / 补丁 0 项 / 临时措施 0 项；
- **台账更新**：[`docs/ledger/compiler.md`](../../ledger/compiler.md#d496) `D496` 状态保持 `待验收` 并在轨迹末尾追加返工已修记录；`D516`～`D519` 按验收指令不在本单范围，未动。

---

## 需留意事项（告知）

- 首轮顺手补齐了 Trait 级 `const` 泛型形参（字面量/模块常量/改名 `impl` 形参/复合表达式及交叉互换）的契约重绑定并消除 `E0507`/`E0508` 常量相关误报/漏报；返工轮捕获规避修复在单一入口同步改正了值形参改名的基线既有捕获缺陷（验收探针 `D05`）；
- 原 `M3`（`TypeConstArg` 裸 `IdentExpr` 且无 `declKey`）经查 `rd_parser.ts:937` 与 `resolver.ts:381` 在源码解析路径不可达，已直接删除消除死分支（`Tr<(M)>` 实由 `TypeName` 裸名分支归入 `paramRename` 并由 `D496_07(d)` + `M4` 锁住）；
- `E50` `G5:D496-trait-const-param-rebind` 因新增 `o: isize?` 捕获用例在 32 位 `jrt` 下会撞上基线既有 `D488`（`jrt` 未按 32 位建模 `isize`），故与 `G5:D487`/`G5:D491` 同口径设 `alsoBits32Native: false`，32 位前端+C99 代码生成由 E49 `T26` 全部 10 项覆盖；
- 历史探针文件 `docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn` 在仓内 `Tapestry.toml` 包树下因写 `pub fn main()` 会先命中 `R1.1`/`R1.2` 引入的 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`（未改该历史探针文件，新常驻回归用例均按 SOP 放在 `compiler/tests/` 下）。

---

## 流程摩擦

无
