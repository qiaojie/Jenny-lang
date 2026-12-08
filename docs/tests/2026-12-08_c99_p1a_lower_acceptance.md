# C99-P1a 中立层与 `lower` 单态化 / 布局闭环——独立验收报告

- **任务**：`T-20261208-c99-p1a-lower`（批次 `B-20261208-c99-p1a-lower`）
- **验收线**：`claude-acceptance`
- **验收对象**：`ab09fce1`（相对 merge-base `7c404899` 改动 22 个文件；实现提交 `2970eef9`，预检前合入基准 `b93309bb`）
- **基线副本**：`/tmp/jenny_orch_export_xaSLMa`（merge-base，只读）
- **留出探针**：[`2026-12-08_c99_p1a_lower_probes/`](./2026-12-08_c99_p1a_lower_probes/README.md)
- **结论**：**退回返工**（只缺一处测试锁：`mono.ts` 侧期望类型落定撤回后单测仍全绿；实现经核对正确，本单健全性缺陷 0）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 49 / 49 通过（复用 PREFLIGHT `b93309bb` 实测；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `79 / 29 / 5 / 243 / 122（-1）/ 47 / 12` |
| `impact_scan` | 可比文件 8756 个，预测外变化 0 |
| 新种子 fuzz | `506308001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `--gc-fault` | `506308002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` X1–X6 | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |
| 分项 | `E37` 16 项一致、`E40` 0 处绕过、`E43` 0 违规（37/37）、`E49` 12/12（含新挂 `p1a_lower_tests`） |

验收线自测：在 `/tmp` 副本上实跑 `node tests/c99/p1a_lower_tests.ts`，**58 / 58 通过**（45070 ms，`sanitize=true`），与实施方自报一致。

### 1.1 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :--- | :--- |
| `regress` 49/49、`--catalog` 一致、`patch_census` `W=122(-1)`、`impact_scan` 0 | 与主控事实块一致 |
| `p1a_lower_tests` 58/58 | 验收线复跑 58/58 |
| 实施期 fuzz 种子 `506308000` 0/0 | 已登记批次 `fuzz_seeds.json`；主控另用 `506308001` / `506308002` 实测 0/0 |
| 撤回变异 8 组全红 | 未逐刀重放；验收线另做 6 刀（§3），其中 5 刀与实施方结论一致，1 刀（V2）发现漏锁 |

文字小瑕疵：任务日志卷首写“7 刀撤回变异”，§11.3 实列 8 组（M2 拆 a/b），不影响结论。

---

## 2. 修法性质独立判定

| 交付项 | 改动位置 | 判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `P1-A` 多跳具体关联投影归约 | `sema/type_subst.ts`（`implTargetHeadKey` / `matchImplTargetPattern` / `pickMatchingImplDecl` / `buildAssocTypeIndex` / `reduceTypeWithAssoc`） | **根本** | 删掉 `c99/context.ts` 与 `lower/index.ts` 两份平行 `assocBindings`、`mono.ts` 本地 `unifyTypePattern` 与 `type_id.ts` 局部 `substTypeExpr`，全部收口到中立层唯一入口；`strict` 失败关闭抛 `ASSOC_PROJ_UNRESOLVED`，V1 撤去配对去重后 8 条语料报 `ASSOC_PROJ_UNRESOLVED` 而不是退化成宿主，失败关闭成立 |
| `P1-A` 嵌套泛型假环 | `sema/predicates.ts`（`predInstKey` + 深度 16） | **根本** | 防环键从裸名改成实例化键；verify 可见，但语料 0 命中（`impact_scan` 0）；H01 系探针实测耗时与基线一致，没有引入指数放大 |
| `P1-A` 聚合内栈 `dyn` 字段布局 | `type_id.ts` / `layout.ts` / `c99/context.ts`（`allowStackDynInAggregate`） | **临时措施 `T20`** | 已挂 `// TEMP(T20)` 并登记 `T20` + `D413`（待用户裁定）；V4 关闭开关后 `E0512-P2` / `W0203-P6` 与 T20 边界锁变红 |
| Q1 选项 A：`sizeof` / `alignof<具体投影>()` 失败关闭 | `type_id.ts#evalLayout` | **临时措施 `T21`** | 按用户拍板落地，挂 `// TEMP(T21)`，登记 `T21` + `D414`；V5 撤去守卫后 Q1-A 探针 1、2 变红 |
| `P1-B` 常量求值器 | `type_id.ts#buildConstIntIndex` / `makeEvalConstInt` | **根本（附结构债 `D412`）** | 后端常量实参按 `declKey` 求值，越界 / 除零 / 移位均失败关闭；因红线不许改 `verify/` 与 `backend/js/`，形成第三份平行求值器，已登记 `D412` 收敛计划，不是按语法形状特判 |
| `P1-B` `[N]T` 扩展 Trait | `mono.ts`（`implTargetHeadKey` 索引） | **根本** | 与切片虚表共用同一宿主头键 |
| `P1-C` 构造上下文推断 | `c99/emit_expr.ts` + `lower/mono.ts`（`refineExpectedNominal` / `peelExpectedForValue`） | **根本（`mono.ts` 侧缺测试锁）** | 两侧规则一致：同名义类型、实参齐全才按期望类型落定，否则保持原样；`emit_expr` 侧有 M3 锁，`mono.ts` 侧撤回后单测全绿（V2），留出探针 H09 证明这一侧确有作用 |
| 切片 / 数组虚表 | `mono.ts#recordVTable`、`emit_expr.ts#findVTable`、`type_id.ts#canonicalTypeParts` | **根本** | 统一宿主头键与 `${cKey}=>${traitKey}` 唯一键，删掉旧 `typeId` 模糊兜底 |
| `invariant` / 字段默认值入队 | `mono.ts`（`struct_aux` 工作项）+ `c99/context.ts#withSubstScope` | **根本** | BFS 工作项统一扫描，发射期 `try…finally` 还原；H07 `.jni` 配对与 H08 运行期违例均正确 |
| `DEFERRED_HOSTS` 按 `declKey` | `sema/predicates.ts#isBuiltinDeferredHost` | **根本** | 单一辅助判定替换两处裸名；V3（只撤 C99 侧）与 V6（撤辅助判定本体）都变红；verify 侧仍按裸名（实施方已告知，红线内不动） |

`patch_census` 的 `W` 列 −1，补丁总量没有增加；新增 `// TEMP` 两处（T20、T21）均已登记退役条件和锁死用例。

---

## 3. 撤回变异（验收线独立 6 刀，`/tmp/acc_p1a_mut` 副本，测完已删）

| 刀 | 撤回内容 | `p1a_lower_tests` 结果 | 判定 |
| :--- | :--- | :--- | :--- |
| V1 | `buildAssocTypeIndex` 关掉 `.jni` / `.jn` 配对去重 | 50 / 58：`E0114-P11/12/16/17/18/19/20/23` 均报 `ASSOC_PROJ_UNRESOLVED` | 锁住，且失败关闭（不退化宿主） |
| **V2** | `mono.ts#refineExpectedNominal` 末尾 `return exp` → `return cur`（只撤 mono 侧，`emit_expr` 侧保留） | **58 / 58 全绿** | **漏测**：H09 在该变异下 C99 报 `MISSING_EXPR_TYPE`，待验树正常（返回 0） |
| V3 | `c99/context.ts#checkTypeSupported` 调用 `isBuiltinDeferredHost` 时抹掉 `declKey` | 56 / 58：`E0713-P3` 与 DEFERRED_HOSTS 单测报 `DOMAIN_DEFERRED_TO_V0_4` | 锁住 |
| V4 | `allowStackDynInAggregate: true` → `false` | 55 / 58：T20 边界锁、`E0512-P2`、`W0203-P6` | 锁住 |
| V5 | 去掉 `evalLayout` 的 `T21` 投影守卫 | 56 / 58：Q1-A 探针 1、2（verify 应报 `E0340`） | 锁住 |
| V6 | 去掉 `isBuiltinDeferredHost` 的 `declKey` 放行分支 | 56 / 58：`E0713-P3` 与 DEFERRED_HOSTS 单测 | 锁住 |

V2 的机理：上下文整数字面量 `W { v: 1 }` 在 `val a: W<i32>` 下，检查器写的 `e.ty` 是自然型 `W<i64>`。mono 侧不落定时会登记一个多余的 `W<i64>` 实例，`struct_aux` 再按 `T = i64` 扫 `invariant need(self.v)`，而 `W<T: i32 | u8>` 的类型集里没有 `i64`，于是 C99 发射失败。现有 58 项里，凡是走到这条路径的用例都恰好另有注解位登记了正确实例，所以不依赖 mono 侧落定。

---

## 4. 五维留出探针

| 编号 | 维度 | 构造 | 待验树 | 基线 C99 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H02 | 同名异源 + 别名 + 模块限定 | 两模块同名 `trait Tr` / `struct Holder`，`Item` 为 `u8` / `i64`；`type AH = a.Holder`、`b.Holder.Item`、`T: b.Tr` | `jrt` pass，C99 返回 0 | `ABI_UNRESOLVED_TYPE` | 通过 |
| H03 | 本地 + 别名 | `W { v: n }` 出现在方法实参、赋值、结构体字段、别名注解、函数实参、`match` 臂 | `jrt` pass，C99 返回 0 | `C_COMPILE_FAILED` | 通过 |
| H04 | 成员导入 + 模块限定 | 跨模块 `[]i64` / `mut []i64` / `[3]i64` 三个 impl 并存，`dyn Hd` 与 `dyn t.Hd`，泛型 `[N]` | `jrt` pass，C99 返回 0 | `MISSING_EXPR_TYPE` | 通过 |
| H05 | 同名异源 + 模块限定 + 别名 | 本模块 `KK` 与依赖模块 `a.K`，`Lim.A` / `a.Lim.A` / `AL.A`，`const M` 转发，`Gn<(KK - 1)>` | `jrt` pass，C99 返回 0 | `MONO_UNRESOLVED_CONST_ARG` | 通过 |
| H05e | 同名异源 | 两模块同名 `const K`，两侧 `impl` 关联常量都引用它 | verify 误报 `E0344` | 同 | 基线既有 → `D419` |
| H06 | 成员导入 + 模块限定 + 别名 | 用户同名 `ThreadLocal<T>` / `Atomic` | `jrt` pass，C99 返回 0 | `DOMAIN_DEFERRED_TO_V0_4` | 通过；真内建 `ThreadLocal<i64>` 仍被 verify `E0109` 拦截 |
| H07 | `.jni` / `.jn` 配对 | `.jni` 声明 `struct W<T: A \| B>`，带 `invariant` 与字段默认值 | `jrt` pass，C99 返回 0 | `MONO_FN_NOT_FOUND` | 通过 |
| H08 / H08b | 运行期契约 | 构造违反 `invariant` 的值（泛型 / 非泛型） | C99 `CONTRACT_VIOLATION`，`jrt` pass | `MONO_FN_NOT_FOUND` | C99 符合 `R05 §2.2`；`jrt` 不织入 `invariant` 是基线既有 → `D418` |
| H09 | 类型集 + `invariant` + 上下文字面量 | `W<T: i32 \| u8>`，在 `W<i32>` / `W<u8>` 注解下构造 | `jrt` pass，C99 返回 0 | — | 通过；用作 V2 的杀伤探针 |
| H01 / b / c | 多态递归（`perf_probes/`） | `struct P<T> { a: heap? P<(T, T)>, … }` | check 15～18 秒或超 120 秒；C99 超 120 秒 | 同 | 基线既有 → `D420`；本单谓词改动未放大耗时 |

---

## 5. 健全性与范围

- 本单引入的健全性缺陷：**0**（fuzz 两个种子 0 / 0，`E23` / `E24` / `E27`～`E29` 全绿，留出探针未发现内存或类型健全性问题）。
- 架构红线：`compiler/src/verify/**`、`backend/lower/abi.ts`、`backend/js/**`、`runtime/**`、规范卷零改动（`git diff --stat` 核对）；`E37` / `E40` / `E43` 全绿。
- verify / jrt 可见的行为变化有三处：`predicates.ts` 防环键、`T21` 守卫、`canonicalTypeParts` 区分 `mut []T`。三处在设计卡 R1② / R1④ / R1⑤ 均已声明，`impact_scan` 实测 0 变化。
- `E0106-P3` / `E0106-P29` 直接跑通，没有触发 R5 停单条件，没有吸收 `C99-P1b` 范围。

---

## 6. 结论与返工清单

**退回返工**（`REWORK`，`kind = test_gap`）。

必改：

1. 在 `compiler/tests/c99/p1a_lower_tests.ts` 增加一条常驻用例，锁住 `lower/mono.ts#refineExpectedNominal`（mono 侧期望类型落定）：形如留出探针 `H09`——类型集约束泛型结构体 `W<T: i32 | u8>` 带 `invariant need(self.v)`，在 `val a: W<i32> = W { v: 1 }` / `val b: W<u8> = W { v: 2 }` 下构造，`jrt ↔ C99` 对拍。
2. 在 `/tmp` 副本把 `mono.ts#refineExpectedNominal` 末尾 `return exp` 改成 `return cur`（`emit_expr.ts` 侧保持不动），确认新用例变红后删掉副本；把这一刀作为 M3b 记进任务日志 §11.3，并更新交接单完成情况汇总里的单测数与变异数。

不要求改实现。

---

## 需留意事项（告知）

1. **新登记台账 3 条（均为基线既有、非本单引入，不计入本单 `soundness_defects`）**：
   - [`D418`](../ledger/compiler.md#d418)（🟡 Minor）：`jrt` 不织入结构体 `invariant` 运行期断言，违例时 `jrt` 判 pass、C99 报 `CONTRACT_VIOLATION`。本单修通 C99 的 `invariant` 入队后这处分叉才暴露出来，C99-3 全量差分前需要先定处置。
   - [`D419`](../ledger/compiler.md#d419)（🟡 Minor）：两模块同名顶层 `const K` 都被 `impl` 关联常量引用时，verify 误报 `E0344`。
   - [`D420`](../ledger/compiler.md#d420)（🟡 Minor）：多态递归泛型结构体检查 15 秒以上甚至不终止，C99 单态化不终止。
2. 检查器给上下文定型的泛型结构体字面量写的 `e.ty` 仍是自然型（如 `W<i64>`），后端在 `emit_expr` 与 `mono` 两处按期望类型补落定；`jrt` 靠动态类型不受影响。日后若由检查器直接写出精确 `e.ty`，可以删掉后端的这两处落定。
3. 本单新增的 `T20`、`T21` 两项临时措施均在用，挂 `D413`（待用户裁定）与 `D414`；`D412` 结构债（三份常量求值器并存）待后续收敛。
4. verify 侧 `DEFERRED_HOSTS` 仍按裸名判定（`verify/decl_check/context.ts`、`unprovable.ts`），本单红线内不动。实测用户同名 `ThreadLocal` 在 verify 侧不受影响（H06 零诊断）。
5. 决策单 Q1 要求把 `sizeof` / `alignof<具体投影>()` 新报 `E0340` “写进 impact-predict”。由于语料 0 命中，实施方把它写在 `impact-predict` 代码块下方的说明里（代码块三类均为空），`impact_scan` 实测 0 变化，口径一致。

## 流程摩擦

无。
