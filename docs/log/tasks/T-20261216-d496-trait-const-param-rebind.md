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

## 需留意事项（告知）

- 顺手一并补齐了 Trait 级 `const` 泛型形参（`trait Tr<const N: isize>`）在 `impl Tr<5>` / `impl Tr<K>` / `impl<const M> Tr<M>` / `impl<const M> Tr<(M + 1)>` 及 Trait+方法交叉互换下的契约重绑定（交接单 §2 第 2 条明确要求核查），并连带消除了 `decl_rules.ts` 中 `E0507` 在常量形参改名弱化 `requires` 时的误报及 `E0507`/`E0508` 对 Trait 级常量绑定的漏报；
- 历史探针文件 `docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn` 在仓内 `Tapestry.toml` 包树下因写 `pub fn main()` 会先命中 `R1.1`/`R1.2` 引入的 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`（未改该历史探针文件，新常驻回归用例均按 SOP 放在 `compiler/tests/` 下）。

---

## 流程摩擦

无
