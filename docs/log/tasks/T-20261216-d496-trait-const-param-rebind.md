# 任务日志：`T-20261216-d496-trait-const-param-rebind`

- **任务 ID**：`T-20261216-d496-trait-const-param-rebind`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（第 3 单）
- **交接单**：[`docs/handoff/T-20261216-d496-trait-const-param-rebind.md`](../../handoff/T-20261216-d496-trait-const-param-rebind.md)
- **对应台账**：[`D496`](../../ledger/compiler.md#d496)
- **执行角色**：`agy-code`（实施线）
- **基线分支 / 对照基准**：`develop`（`2c736dda0`）
- **工作分支**：`orch/T-20261216-d496-trait-const-param-rebind`
- **当前状态**：实施中（待补齐实测数据）

---

## 1. 计划与影响面（G1）

### 1.1 根因分析

在 `compiler/src/sema/type_subst.ts` 中：
1. `buildTraitContractRebindOptions` 仅把方法级 `const` 泛型形参放入 `typeParams`/`typeArgs`（仅影响 `subTy` 代换类型位置），未写入值表达式侧的 `paramRename`；
2. 同时，对于 Trait 级 `const` 泛型形参（`trait Tr<const N: isize>`）：
   - 当 `impl<const M: isize> Tr<M> for Box<M>` 绑定到改名的 `impl` 级常量形参时，未写入 `paramRename`；
   - 当 `impl Tr<5> for S`、`impl Tr<K> for S`、`impl<const M: isize> Tr<(M + 1)> for Box<M>` 绑定到具体常量字面量 / 模块常量 / 复合常量表达式时，值表达式侧无对应替换通道（`constExprSubst`）；
3. 导致继承的 `requires` / `else` / `ensures` 契约表达式以及 `decl_rules.ts` 的 `E0507`/`E0508` 蕴含校验中，值位置仍保留旧常量形参名：`check` 零诊断（或 `E0507` 误报 / `E0508` 漏报），`jrt` 报 `未定义的名字`，C99 报 `UNRESOLVED_IDENT`；互换名 `<const A, const B>` ↔ `<const B, const A>` 更会静默绑定反位并错误触发 `CONTRACT_VIOLATION`。

### 1.2 根本修法与影响面

- **修法性质**：**根本**（改在规则唯一定义处 `compiler/src/sema/type_subst.ts#buildTraitContractRebindOptions` 与 `rebindTraitContractExpr`，不新增按语法形状特判或侧信道表；下游 5 个消费方——`verify/decl_check/decl_rules.ts`、`backend/lower/mono.ts`、`backend/c99/emit_stmt.ts`、`backend/js/gen.ts`、`fv/call_graph.ts`——全部经由该单一入口获取重绑定结果，零平行实现）。
- **核心改动**：
  1. 将 `constArgToExpr` 从 `compiler/src/sema/type_id.ts` 迁入 `compiler/src/sema/type_subst.ts` 并由 `type_id.ts` 原样重导出（保持 DAG 无环且零重复实现）；
  2. `TraitContractRebindOptions` 扩展可选字段 `constExprSubst?: ReadonlyMap<string, Expr>`；
  3. `buildTraitContractRebindOptions` 按“Trait 级 `const` 形参 → 方法级 `const` 形参 → 方法值形参”外到内作用域序构建 `paramRename` 与 `constExprSubst`（内层同名形参遮蔽外层绑定，同时同步跳过被方法级同名遮蔽的 Trait 级 `typeParams`）；
  4. `rebindTraitContractExpr` 将 `paramRename` 与 `constExprSubst` 合并为单张词法映射 `active`，在全部 9 处作用域遮蔽点经统一 `subtractRename` 同步剥离局部阴影，并对 `IdentExpr` 执行并行单遍查表替换（互换名 `<const A, const B>` ↔ `<const B, const A>`、交叉互换 Trait/方法级常量形参、具体常量表达式替换均不二次递归、不覆盖字段名 `FieldExpr.name` / `FieldInit.name`、不改写带 `declKey` 的模块声明）。
- **严格不碰**：`docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`、`resolveEffectiveFnContracts` 的 `.jni`/`.jn` 双侧合取逻辑（`D493` 范围）。

### 1.3 验收矩阵规划（G2）

| 序号 | 载体 | 覆盖维度 |
| :--- | :--- | :--- |
| 1 | `compiler/tests/c99/d496_trait_const_param_rebind_tests.ts`（接入 E49 `T26`） | 单 `const` 改名（正例 + `CONTRACT_VIOLATION`）、双参互换名 `A`/`B` 与三参轮换 `A`/`B`/`C`（正例 + 违约）、`requires ... else` 错误载体含改名常量 + `ensures` 违约、Trait 级常量绑定（字面量 / 模块 `const` / 改名 `impl` 形参 / 复合表达式 `(M+1)` / Trait+方法交叉互换）、局部阴影与结构体字段 `self.A` 保护、泛型调用 + 配对 `.jni`/`.jn` + 64/32 位 C99 代码生成 + 直接单测 |
| 2 | `compiler/tools/c99_diff.ts`（E50 `G5:D496-trait-const-param-rebind`） | 双后端黄金差分覆盖方法级改名、互换、Trait 级常量绑定、`else` 错误、`ensures` 与结构体字段保护 |
| 3 | `compiler/tests/spec_corpus/E0507/` 与 `E0508/`（1 分支 1 文件） | `E0507-P9` / `E0507-N3`（方法级 `const` 改名弱化不误报 / 强化必报）、`E0507-P10` / `E0507-N4`（Trait 级常量字面量绑定弱化不误报 / 强化必报）、`E0508-N3` / `E0508-N4`（方法级改名与 Trait 级绑定 `ensures` 弱化必报） |

---

## 2. G2 先红实测

### 2.1 基线探针复现（修改前）

- 探针 `docs/tests/2026-12-16_baseline_d493_d497_probes/b04_trait_contract_const_rename/b04_trait_contract_const_rename.jn`：
  - 说明：该历史探针文件位于仓内 `Tapestry.toml` 包树下且写 `pub fn main()`，在 `R1.1`/`R1.2` 合入后触发 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`；改为入口 `fn main()` 在临时目录（同名 `b04_trait_contract_const_rename.jn`）执行实测：
    - `check`：零诊断通过；
    - `jrt`：`unrunnable  S.f：未定义的名字 A`；
    - `C99`：`[UNRESOLVED_IDENT] C99 代码生成内部失败关闭：未解析标识符 'A'`。
- 扩展探针（修改前）：
  - `impl Tr<5> for S` / `impl<const M: isize> Tr<M> for Box<M>` / `impl Tr<K> for S`：`check` 零诊断，`jrt` 均报 `未定义的名字 N`；
  - `<const A, const B>` ↔ `<const B, const A>` 互换名调用 `s.f<9, 3>()`：`check` 零诊断，`jrt` 静默反位触发 `CONTRACT_VIOLATION`；
  - 方法级 `const` 改名弱化 `requires B >= -5`（Trait `requires A >= 0`）：`check` 误报 `E0507_IMPL_PRECONDITION_STRENGTHENED`。

（待补新增测试套件与语料跑红记录。）

---

## 3. 做了什么与提交

（待实施与自检后回填。）

---

## 4. 提交态验证实测（G4）

（待 `verify` 与撤回变异、patch_census 完成后回填。）

---

## 5. 没做 / 交接

（待收尾回填。）

---

## 需留意事项（告知）

（待收尾回填。）

---

## 流程摩擦

（待收尾回填。）
