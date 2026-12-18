# 独立验收报告：`T-20261218-d516-trait-contract-const-shadow`（🔴 `D516`：双后端带 `declKey` 的 `IdentExpr` 优先按声明身份求值）

- **验收方**：`claude-acceptance`（2026-12-18，编排批次 `B-20261218-red-majors-d512-d516` 第 2 单）
- **验收对象**：`ba02235d`（相对 merge-base `0a3c4541`，改动 14 个文件；实现提交 `ff19c6f21`、`6f3a92083`）
- **基线对照副本**：`/tmp/jenny_orch_export_01IYs7`（merge-base，只读）
- **结论**：✅ **已验收**（修法性质：根本）
- **留出探针**：[`2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/`](./2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/)（`cases.jnp` 25 格 + `run_probes.mjs`，复用 D496 runner）

---

## 1. 主控实测事实（直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 通过 52/52（复用 PREFLIGHT `10ed2778`，其后只改回归不读的路径；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S=108 F=45 T=7 R=213（-1） W=173 K=39 G=13，零净增 |
| `impact_scan` | 可比文件 7357 个，预测外变化 0 处 |
| 新种子 fuzz | `387441005`：退出码 0，健全性缺陷 0/0，GC 审计 0，R5b 0 |
| 新种子 fuzz（`--gc-fault`） | `387441006`：退出码 0，健全性缺陷 0/0，GC 审计 0，R5b 0 |
| `formal_check` | 未触发（改动未触及 `formal/`） |

事实块无异常项、无硬红线。

## 2. 改动审阅

### 2.1 前提不变量核对（`IdentExpr.declKey` 何时存在）

`compiler/src/resolve/resolver.ts` 的 `stampIdent` 是 `IdentExpr` 身份键的唯一写入点：沿作用域栈找到**最内层**含该名的作用域，只有它恰是 `moduleScope` 时才写键。局部 `val`/`var`、函数/闭包形参、泛型常量形参、模式绑定（`match`/`if is`/`while is`/`guard is`/`for`/`catch`）、闭包捕获都登记在内层作用域，命中即不写键。另外 `bind` 对“局部值绑定与可见模块值声明同名”报 `E0316`（探针 `L01`/`L02` 实测），所以**同模块内**不会出现“局部名与带键模块名同名”的合法程序；带键标识符与局部同名只可能出现在契约跨模块织入（或跨模块常量函数求值）之后——这正是 D516 的场景。实施方日志 §2.1 的核查结论与代码一致。

### 2.2 逐处修法

| 位置 | 改动 | 判断 |
| :--- | :--- | :--- |
| `backend/js/gen.ts` `IdentExpr` 求值 | 带键时只按 `unameOfKey(declKey)` 查 `consts`/`fns`（含泛型函数作值前导），未命中抛 `Unsupported`；不带键才查局部 | 根本。未命中时的去向与基线同（基线也是落到同一个 `Unsupported`），只是不再先查局部 |
| `gen.ts` `call()` 裸名调用、`staticOwnerOf`、`staticField`/静态调用里的 `identOwner`、`exprScalar`/`exprConcreteType`/`exprTypeSetParam`/`resolveExprArenaTy`/`shellContainerWant`/`recvTpIdx`/`isSimplePlaceRoot`、`ValStmt`/`VarStmt` 类型形参传播 | 同一判据：带键不查局部 | 根本；同一不变量用在各辅助判别入口，没有按语法形状特判 |
| `backend/c99/emit_expr.ts#emitIdentExpr` | 带键时先按身份查 `constDecls`/`fns`，未命中 `UNRESOLVED_IDENT`；原第 2/3 步收为不带键兜底 | 根本，与 jrt 同口径 |
| `c99/emit_call.ts` | 带键的被调不查 `lookupLocal` | 根本 |
| `c99/emit_common.ts#tryExtractStaticTypeHead` | 带键时先按身份判常量/函数，跳过 `lookupLocal` 与 `typeEnv` | 根本 |
| `sema/const_eval.ts` | `evalConstIntExpr`、`evalExprRt`（局部 / 帧代换 / 活动常量形参 / 裸单元变体 / `targetIsLocal`）都只在不带键时走 | 根本；顺查到的同根问题，探针 `P03`/`P04` 证实基线确有此缺陷 |

`sema/type_subst.ts#rebindTraitContractExpr`、`fv/vir_lower.ts`、`backend/lower/mono.ts` 已按 `declKey === undefined` 分流，抽查属实，无需改动。

另外抽查了 `static` 声明：jrt/C99 的 `IdentExpr` 求值在基线和待验树里都不处理裸 `static` 值（走静态属主路径），行为没有变化。

## 3. 数字核对（实施方自报 → 验收实测）

| 自报 | 验收实测 |
| :--- | :--- |
| `d516_trait_contract_const_shadow_tests` 9/9 | 9/9（在 `/tmp` 副本上跑，未变异时） |
| `d496_trait_const_param_rebind_tests` 10/10 | 10/10 |
| D496 探针全套 129 格不符 0；`F01`/`F02`/`B01` 双端 ok、`F03` 双端 `CONTRACT_VIOLATION` | 129 格不符 0；`F03` verbose 确认 jrt `CONTRACT_VIOLATION: requires 不成立 @m.jni:5:46`、C99 `jenny_rt FAULT CONTRACT_VIOLATION` |
| E49 接入 T28 | `c99_abi_lower_tests.ts` 新增 T28 调 `runD516TraitContractConstShadowTests` 并断言全过，属实；E49 28/28 见事实块 |
| regress 52/52、catalog 一致、patch_census 零净增 | 与事实块一致 |
| fuzz `387441004` 0/0 | 未重跑；主控新种子 `387441005`/`387441006` 均 0 缺陷 |

验收后把 D496 探针里 `F01`、`F02`、`F03`、`B01` 的期望从 `known:` 转正（`ok`/`ok`/`fault`/`ok`），实测 5 格全部 PASS，以后能当常驻锁用。

## 4. 五维留出探针

`node docs/tests/2026-12-18_d516_trait_contract_const_shadow_acceptance_probes/run_probes.mjs <compiler 目录>`

| 维度 | 格 | 待验树 | merge-base 基线 |
| :--- | :--- | :--- | :--- |
| 本地 | `L01`（同模块 `impl<const LIM>` 报 `E0316`）、`L02`（函数体 `val X` 遮蔽模块常量报 `E0316`）、`L03`（闭包体读模块常量）、`L04`（同模块契约违约） | 4/4 | 4/4 |
| 成员导入 | `I01`（`import m.{Tr, LIM}`，`ensures result == a + LIM`）、`I02`（`ensures result <= LIM`，impl 值形参名 `LIM`=100 → 后置违约）、`I03`（同 I02 合法）、`I04`（impl 体块级 `val LIM` 不影响 `requires`） | 4/4 | `I02` 静默通过 |
| 模块限定 | `Q01`/`Q02`（契约写第三模块 `n.LIM`，方法级 `const LIM`）、`Q03`（`impl<const LIM> m.Tr for Bx<LIM>` 限定实现，违约） | 3/3 | `Q03` 静默通过 |
| 同名异源 | `S01`～`S03`（main 自有 `const LIM=500`，双向都不串）、`S04`（契约调 `m.lim()`，main 自有同名函数） | 4/4 | 4/4 |
| 配对 `.jni`/`.jn` | `P01`（对照）、`P02`（反向锁：impl 自带更弱 `requires a <= LIM`，此 `LIM` 是不带键的 impl 常量形参）、`P03`（`const { m.g() }`，`m.g` 体读 `m.K`，调用点常量形参名 `K`）、`P04`（数组长度 `[m.g()]isize`，在 `impl<const K>` 内）、`P05`/`P06`（契约 `lim()` 是 `.jn` 实现的模块函数，impl 函数值形参名 `lim`） | 6/6 | `P03` 双端不可执行、`P04` C99 编译失败、`P05` 静默通过 |
| **合计** | 25 格 | **25/25** | 不符 5（I02、Q03、P03、P04、P05） |

基线上不符的 5 格都是本单要修的同一缺陷（模块常量 / 模块函数 / 常量求值被同名形参劫持），待验树全部转正；基线上本来通过的 20 格在待验树零退步。

## 5. 撤回变异（`/tmp/d516mut` 副本，逐刀恢复“先查局部”顺序）

判据：`d516_trait_contract_const_shadow_tests` 或本报告留出探针有任一失败即击杀。

| 刀 | 撤回点 | 结果 | 击杀依据 |
| :--- | :--- | :--- | :--- |
| A1 | `gen.ts` `IdentExpr` 带键先查局部 | KILLED | 单测 01–05、07；探针 I02、Q03 |
| A2 | `gen.ts` `call()` 裸名调用 | KILLED | 单测 06 |
| A3 | `gen.ts#staticOwnerOf` | KILLED | 单测 06 |
| A4 | `gen.ts#exprScalar` 带键分支 | **存活** | 见下 |
| B1 | `emit_expr.ts#emitIdentExpr`（局部与常量形参先查） | KILLED | 单测 01–05、07；探针 I02、Q03 |
| B2 | `emit_call.ts` 被调查局部 | KILLED | 单测 06 |
| B3 | `emit_common.ts#tryExtractStaticTypeHead` | KILLED | 单测 06 |
| C1 | `const_eval.ts#evalConstIntExpr` | KILLED | 单测 07 |
| C2 | `const_eval.ts#evalExprRt` | KILLED | 单测 07；探针 P03、P04 |

8/9 击杀；核心求值入口（A1、B1、C2）和实施方列出的 7 刀全部击杀。`A4` 存活：`exprScalar` 只在 `tyOf(...)` 拿不到类型时兜底取标量种类，契约里的模块常量都已带类型，这一刀走不到，存活不说明缺陷。`gen.ts` 里另外几处辅助判别守卫（`resolveExprArenaTy`、`exprConcreteType`、`exprTypeSetParam`、`recvTpIdx`、`isSimplePlaceRoot`、`ValStmt` 类型形参传播）也没有单独的变异锁，性质相同——见“需留意事项”。

## 6. 台账与收尾

- `D516`：交接单写明由本单关闭 → 状态轨迹追加“已验收（根本）”，总览表状态改为“已验收”；
- `docs/plan/todo.md` 第 29 行批次待办 `B-20261218-red-majors-d512-d516`：两单（`D512` 已验收、本单 `D516`）均已验收，勾选并追加结论；
- 本单未发现基线既有、与本单根因独立的新缺陷，未新登记台账。

## 需留意事项（告知）

- 覆盖面提醒：`gen.ts` 里 `exprScalar` 带键分支（撤回变异 A4 存活）以及 `resolveExprArenaTy`、`exprConcreteType`、`exprTypeSetParam`、`recvTpIdx`、`isSimplePlaceRoot`、`ValStmt`/`VarStmt` 类型形参传播几处守卫，只是与主入口同口径的辅助判别，目前没有单独击杀它们的用例；它们只在类型信息缺失时兜底，暂无已知可达的错误程序，不阻塞。
- 验收时把 D496 探针 `F01`～`F03`、`B01` 的期望从 `known:` 转正（`ok`/`ok`/`fault`/`ok`），实测全部 PASS。
- 实施方顺带修好的同根问题已由留出探针在基线上证实：跨模块常量函数体读本模块常量（`P03`/`P04`，基线双端不可执行或 C99 编译失败），以及契约里调用模块函数被同名函数值形参劫持（`P05`，基线静默通过）。
- R03 前置逆变的运行期口径（`P02` 实测、基线一致）：impl 自带更弱的 `requires` 时，运行期按 impl 的 `requires` 检查，不再检查 Trait 的 `requires`。这不是本单引入，只为说明 `P02` 期望为 `ok` 的依据。

## 流程摩擦

无
