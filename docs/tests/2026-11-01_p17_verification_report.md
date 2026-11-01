# `P-17 v9`（`const`、`type`、`isize`/`usize`、`<T, const N: isize>`、`<T: A | B>`、`ptr<T>` 与内建蓝图直通）量化验收报告

> **日期**：2026-11-01
> **关联计划**：[`docs/plan/p17_const_type_alias_and_builtin_jni_plan.md`](../plan/p17_const_type_alias_and_builtin_jni_plan.md)
> **关联提案**：[`docs/design/specs/proposal/const_and_executable_builtin_jni_proposal.md`](../design/specs/proposal/const_and_executable_builtin_jni_proposal.md)（`v9`，已拍板）
> **关联日志**：[`docs/log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md`](../log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md)

---

## 1. 验收总览（Gate 1 ～ Gate 5 逐项核对）

按照 [`P-17 v9` §6](../design/specs/proposal/const_and_executable_builtin_jni_proposal.md) 与实施计划规定的五大准出门禁，全部指标 100% 达标：

| 门禁编号 | 门禁名称 | 验收要求 | 实测结果 | 状态 |
| :--- | :--- | :--- | :--- | :---: |
| **Gate 1** | 四大真值源与双路等价门禁 | `grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全绿；`library/builtin/*.jni` 零 `static` 伪声明、零魔法注释，`.jni` AST $\leftrightarrow$ `builtins.gen.ts` 语义等价 | `E1` 142 产生式 / 50 关键字 / 14 优先级；`E2` 116 码 / 19 别名 / 23 故障；`E3` 11 属性；`E26` 27 类 / 3 错误 / 50 常量 / 340 方法，AST $\leftrightarrow$ `gen.ts` 语义等价通过 | ✅ |
| **Gate 2** | 预装载与 `@builtin` 隔离门禁 | 用户代码写 `@builtin` 报 `E0112`；与内建公开名重名报 `E0317`；直接用 `ptr<T>`/`Slice<T>` 或读 `._ptr`/`._len` 报未知类型/`E0339` | `tests/builtins/run_tests.ts` `T11` 全绿通过 | ✅ |
| **Gate 3** | `const`、`type`、`isize`/`usize`、`<const N>`、`<T: A\|B>` 与 `static` 门禁 | 环检测 `E0342`、类型集误作值类型 `E0343`、非常量/除零/溢出/负长 `E0344`、类型集实例化 `E0515` 与 `EffectSummary.setCalls` 跨模块 `E0204`、`isize`/`usize` 32/64 位透明展开、顶层 `static` `E0704`/`E0713` | `spec_corpus` `E0342`/`E0343`/`E0344`/`E0704`/`E0713` 全绿（`run` 模式）；`tests/builtins/run_tests.ts` `T12`–`T13` 全绿通过 | ✅ |
| **Gate 4** | 受控布局解释器 `evalLayout` 门禁 | 64 位与 32 位下 `sizeof`/`alignof` 精确符合 ABI（`Ordering` `1B`、`SlotPut<i64>` `16B`、`i32 ! BoundsError` `16B`、`[16]u8 ! BoundsError` `24B`、`heap fn` `24B`/`12B`、`isize`/`usize`/`String`/`Vec` 随 32/64 位切换） | `tests/builtins/run_tests.ts` `T12`（含 64-bit 与 32-bit 切换断言）全绿通过 | ✅ |
| **Gate 5** | 全量回归测试套件与回测清单 | `regress.ts` 26/26 全绿、`spec_corpus --strict` 0 失败、`ref_exec` 与 `fuzz` 健全性缺陷 `0 / 0`、`regress.ts --catalog` 100% 匹配 | `regress.ts` **26 / 26** 全绿；`--catalog` **309 / 309** 匹配 | ✅ |

---

## 2. 全量回归测试实测数据（`node compiler/tools/regress.ts`）

| 编号 | 套件 | 实测输出摘要 | 结果 |
| :--- | :--- | :--- | :---: |
| `E1` | `grammar-check` | `142 productions, 50 keywords, 14 precedence levels, 0 drift` | ✅ |
| `E2` | `diag-check` | `116 codes / 19 aliases / 23 panics, 0 drift` | ✅ |
| `E3` | `attr-check` | `11 attributes, 0 drift` | ✅ |
| `E4` | `c1_gate` | `20 passed, 0 failed` | ✅ |
| `E5` | `grammar` | `142 productions tested, 0 failed` | ✅ |
| `E6` | `lexer` | `35 passed, 0 failed` | ✅ |
| `E7` | `naming` | `17 passed, 0 failed` | ✅ |
| `E8` | `parser` | `46 passed, 0 failed` | ✅ |
| `E9` | `sema` | `187 passed`（含 `mem_and_traits` 9 + `tests/builtins/run_tests.ts` `T1`–`T16` 16/16） | ✅ |
| `E10` | `diagnostics` | `14 passed, 0 failed` | ✅ |
| `E11` | `surface` | `22 passed, 0 failed` | ✅ |
| `E12` | `seed_10` | `20 / 20 files clean` | ✅ |
| `E13` | `verify` | `84 passed, 0 failed` | ✅ |
| `E14` | `k0_axiom_examples` | `run 74 / 74 passed, gap 32` | ✅ |
| `E15` | `spec_audit` | `0 exit code (D1: 20, D2: 0, D3: 6, D3f: 26, D4: 68, D5: 76)` | ✅ |
| `E16` | `spec_corpus --strict` | `310 cases: run 239/239, gap 71 (0 false positives), known 0; coverage 109/109` | ✅ |
| `E17` | `view_borrow` | `48 passed, 0 failed` | ✅ |
| `E18` | `m2_corpus` | `42 passed, 0 failed` | ✅ |
| `E19` | `typecheck` | `tsc --noEmit: 0 errors` | ✅ |
| `E20` | `jrt` | `33 passed, 0 failed` | ✅ |
| `E21` | `driver` | `12 passed, 0 failed` | ✅ |
| `E22` | `jenny_run` | `8 passed, 0 failed` | ✅ |
| `E23` | `ref_exec` | `394 units (119 clean, 36 unverified), soundness defects: 0 memory / 0 type` | ✅ |
| `E24` | `fuzz` | `1000 variants seed 1 (260 accepted: 184 clean, 76 unverified; 446 rejected), soundness defects: 0 memory / 0 type` | ✅ |
| `E25` | `predicates` | `14 passed, 0 failed` | ✅ |
| `E26` | `builtin-check` | `27 classes / 3 errors / 50 consts / 340 methods, 0 drift, AST <-> gen.ts equivalence OK` | ✅ |

- **回测清单核对（`node compiler/tools/regress.ts --catalog`）**：`309 / 309 IDs matched`。

---

## 3. 新增规范语料（`spec_corpus`）与专项单元测试（`tests/builtins/run_tests.ts`）

### 3.1 `compiler/tests/spec_corpus/` 新增与升格用例（+6 新增 / +4 升格 `run`）

| 诊断码 | 用例文件 | 模式 | 验证点说明 | 结果 |
| :--- | :--- | :---: | :--- | :---: |
| `E0342` | `E0342-N1.jn` / `E0342-P1.jn` | `run` | `const A: i64 = B` 与 `const B: i64 = A` 循环依赖拦截 vs 单向拓扑依赖正例 | ✅ |
| `E0343` | `E0343-N1.jn` / `E0343-P1.jn` | `run` | 类型集别名 `Int` 误作函数值形参类型报 `E0343` vs `<T: Int>(x: T) -> T` 约束位正例 | ✅ |
| `E0344` | `E0344-N1.jn` / `E0344-P1.jn` | `run` | 运行期变量 `n` 作定长数组类型 `[n]u8` 长度报 `E0344` vs `[BUF_LEN]u8 { fill: 0 }` 编译期常量正例 | ✅ |
| `E0704` | `E0704-N1.jn` / `E0704-P1.jn` | `run`（由 `gap` 升格） | 不带 `@tls` 的顶层 `static` 非 `shared`/`FiberLocal`/`ThreadLocal` 报 `E0704` vs `shared(rwlock)` 正例 | ✅ |
| `E0713` | `E0713-N1.jn` / `E0713-P1.jn` | `run`（由 `gap` 升格） | `@tls static` 含域绑定类型 `gc Data` 报 `E0713` vs `@tls static counter: i64` 正例 | ✅ |

### 3.2 `compiler/tests/builtins/run_tests.ts` 新增专项测试（`T11` ～ `T16`，16/16 通过）

- **`T11`（Gate 2 & `const`/`type` 语义门禁）**：
  - 用户代码使用 `@builtin` 报 `E0112_UNKNOWN_ATTRIBUTE`；
  - 环状 `const` 与环状 `type` 别名报 `E0342_CYCLIC_TYPE_OR_CONST`；
  - 类型集别名 `SignedInt` 或传递含并集的别名用于值类型位置报 `E0343_TYPE_SET_IN_VALUE_POSITION`；
  - CTFE 整数除零、有符号 `i8` 溢出（`127 + 1`）、负数组长度 `[-1]i32` 均报 `E0344_NON_CONST_EXPR`；
  - 顶层 `static` 非法容器报 `E0704_CROSS_DOMAIN_SEND`，`ThreadLocal<gc Node>` 报 `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`。
- **`T12`（Gate 3：`type` 别名/类型集、`const N` 泛型与端到端运行）**：
  - `<T, const N: isize>` 与 `<T: Signed>` 正反例校验（`E0342` / `E0343` / `E0344` / `E0515` / `E0339`）及端到端运行。
- **`T13`（Gate 3 & Gate 4：`EffectSummary.setCalls` 候选集效果推导与 `evalLayout` 64/32 位复合布局）**：
  - `EffectSummary.setCalls` 记录泛型类型集方法调用 `(T, "run")`，实例化为带 `IO` 副作用的 `IoWorker` 时在无 `IO` 授权包中准确报 `E0204_EFFECT_GRANT_VIOLATION`，实例化为纯类型 `PureWorker` 时放行；
  - 64/32 位下 `usize`/`str`/`String`/`Pair`/`(u8, u32)`/`[4]u16`/`heap? u64`/`u64?`/`Choice`/`u8 ! MyErr`（`16B`）/`Vec<u8> ! MyErr`（64 位 `32B`、32 位 `24B`）精确对齐。
- **`T14`（独立验收 B1–B4 专项回归）**：
  - **B1**：`void ! BoundsError`（`16B`）、`i32 ! BoundsError`（`16B`）、`i64 ! BoundsError`（`16B`）、`String ! StrError`（64 位 `24B` / 32 位 `16B`）、`[3]i64 ! AnyError`（`32B`）；
  - **B2**：三轨闭包布局 `fn(i64) -> i64`（`16B`/`8B`）、`gc fn(i64) -> i64`（`16B`/`8B`）、`heap fn(i64) -> i64`（`24B`/`12B`）；
  - **B3**：普通无载荷枚举变体数边界 `2`（`1B`）、`256`（`1B`）、`257`（`2B`）、`65536`（`2B`）、`65537`（`4B`）及带载荷枚举 `SlotPut<i64>`（`16B`）；
  - **B4**：源码级 `sizeof<T ! E>()` / `alignof<T ! E>()` / `typeid<T ! E>()` 解析、语义检查（0 诊断）与 `jrt` 端到端运行。
- **`T15`（独立验收 Major 1 专项回归）**：
  - 生成 JS 含 `__ts_T` / `__ts_U` / `__ts_W` 见证形参与 `switch (__ts_...)` 穷尽分派；
  - `OrderA = i64 | i32` 与 `OrderB = i32 | i64` 按典范序归一化后序号完全一致（`0 -> i32, 1 -> i64`）；
  - `mid<U: Small>` $\to$ `leaf<T: Big>` 生成静态重映射表 `const __map_U_T = [1, 2];` 并传入 `__map_U_T[__ts_U]`；
  - `.jni` 蓝图带 `<T: Signed>` + `.jn` 实现省写约束的跨文件联合编译与端到端运行通过。
- **`T16`（`P17-5`：`FaultCode` 内建运行期故障码枚举专项回归）**：
  - `sizeof<FaultCode>() == 1`、`alignof<FaultCode>() == 1`、`sizeof<FaultCode?>() == 1`（空位优化）；
  - 14 个非退役运行期故障变体（`IntegerOverflow` ～ `GcHandleExhausted`）穷尽 `match` 静态检查通过、缺臂报 `E0337_NON_EXHAUSTIVE_MATCH`；
  - `FaultCode.name(self) -> str` 返回 `next/08 §4` 标准 `SCREAMING_SNAKE_CASE` 故障名，且 `builtin-check` 強制校核 `FAULT_CODE_NAME_MAP` 与 `PANIC_LEVELS` 1:1 相等。

---

## 4. 验收结论

`P-17 v9` 提案规定的全部语法、类型系统、CTFE、受控布局算子、参数化效果摘要、内建蓝图直通与 `jrt` 运行时支持已完整落地，26 项回归测试套件与 309 项回测清单 100% 通过，**准予结项**。
