# P-17 实施独立验收报告

> **日期**：2026-11-01
> **验收对象**：P-17 v9 实施（`da33873`、`c2fc6aa`、`8680298`，文档提交 `75ea42d`）
> **验收依据**：[`../design/specs/proposal/const_and_executable_builtin_jni_proposal.md`](../design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) v9 §6，以及四轮独立复审门槛
> **验收方式**：只读代码与规范核对、全量回归复跑、多种子差分模糊、独立 ABI 与语义探针
> **结论**：**不通过（FAIL）**。发现 **4 项 Blocker、1 项 Major、2 项 Minor**；P-17 不宜结项或作为阶段 2 的稳定底座。

---

## 1. 结论摘要

实施方的 26/26 全量回归可以复现，两个新种子的差分模糊也没有发现内存或类型健全性缺陷。但 P-17 专项探针证明：

1. `result(T, E)` 的布局公式与已拍板公式不一致，小载荷和大载荷都有错误；
2. `gc fn` 被错误地按 `heap fn` 的 3P 布局处理；
3. 普通无载荷枚举仍固定为 4B，未实现最小判别式；
4. `sizeof<T ! E>` 在解析层不可用，提案中的 Result 验收形态无法书写；
5. 规范要求的 `__ts_<Param>` 候选序号协议没有实现。

因此，现有验收报告的“全部门禁通过、准予结项”结论不能成立。

## 2. 独立复跑与通过项

### 2.1 全量回归与模糊

- `node compiler/tools/regress.ts`：**26 / 26 通过**；E16 为 310 条（`run` 239 / 239、`gap` 71、`known` 0），E23 / E24 健全性缺陷均为 0；
- `node tools/fuzz.ts --n 5000 --seed 20261101`：3543 个变异体，内存 / 类型健全性缺陷 **0 / 0**；
- `node tools/fuzz.ts --n 5000 --seed 47`：3507 个变异体，内存 / 类型健全性缺陷 **0 / 0**；
- `node compiler/src/jenny.ts check library/std/Tapestry.toml`：零诊断；
- `node compiler/src/jenny.ts run library/std/mem/mod.jni`：1 / 1 通过，0 违例 / 泄漏。

### 2.2 专项语义通过项

- 泛型类型别名 `type Box<T> = [1]T`：静态检查与 `jrt` 端到端运行通过；
- 类型集子集转发 `Small = Quiet | Noisy` → `Big = Quiet | Noisy | Other`：静态检查与运行通过，说明候选集包含关系检查可用；
- `ThreadLocal`、新诊断码、内建生成物与 `builtin-check` 均随全量回归通过；
- `EffectSummary.setCalls` 的现有直接实例化与效果摘要测试通过，但其覆盖范围不能替代本报告中的 ABI 与文法检查。

## 3. Blocker

### B1：`result(T, E)` 布局公式与 P-17 v9 不一致

P-17 v9 的公式以 8B 错误码开头，载荷区取 `max(sizeof(T), sizeof(E) - 8)`，再按双方最大对齐对齐。实现 `compiler/src/sema/type_id.ts:341–351` 却使用：

```text
maxPayload = max(sizeof(T), 2 * P)
size = alignUp(maxPayload + P, max(alignof(T), P)
```

这不是同一个布局。独立直测 `evalLayout`：

| 类型 | P-17 v9 期望 | 实测 |
| :--- | ---: | ---: |
| `i32 ! BoundsError` | **16** | **24** |
| `Vec<u8 ! MyErr` | **32** | **24** |
| `String ! StrError` | 24 | 24（该例恰好一致） |

这会同时破坏小结果类型的零膨胀目标和大结果类型的 ABI。现有 `tests/builtins/run_tests.ts` 只测了 `Vec<u8 ! MyErr` 并沿用旧的 24B 期望，未覆盖 `i32 ! E`，所以没有发现公式漂移。

**修复要求**：按 v9 公式统一实现与测试，至少覆盖 `void ! E`、小标量 `i32 ! E`、`String ! E`、大数组 / 容器 `Vec<u8> ! E`，并同步校验 32 位结果。

### B2：`gc fn` 被错误地按 3P 处理

`compiler/src/sema/type_id.ts:307–309` 对 `heap` 与 `gc` 的函数类型一律返回 `3 * P`。独立直测：

```text
sizeof<gc fn() -> void> = 24（64 位）
```

P-17 与 `next/00 §6` 规定：栈轨 `fn` / 托管轨 `gc fn` 为 **16B `{ env, call }`（2P）**，只有独占堆轨 `heap fn` 才是 **24B `{ env, call, drop_fn }`（3P）**。

**修复要求**：仅 `heap fn` 返回 3P，`gc fn` 返回 2P，并补三轨对照测试。

### B3：普通无载荷枚举仍固定为 4B，最小判别式未实现

独立构造两个无载荷变体的普通枚举 `Two { A, B }`，`evalLayout` 实测为：

```text
{ size: 4, align: 4 }
```

P-17 与 `core/01 §5` 要求按变体数选择最小 `u8` / `u16` / `u32`，该例应为 `{ size: 1, align: 1 }`。当前代码只对 `Ordering` 特判返回 1B，普通无载荷枚举在 `type_id.ts:473` 仍固定为 4B，带载荷枚举的对齐初值也固定为 4。

这同时说明“6 个通用布局算子”并未真正覆盖普通枚举。

**修复要求**：按变体数计算判别式与对齐，删除普通枚举固定 4B 的路径；覆盖 2、256、257、65536、65537 个变体的边界，以及带载荷枚举。

### B4：`sizeof<T ! E>` 无法通过解析器

独立源码：

```jenny
fn small() -> isize { return sizeof<i32 ! BoundsError>().as<isize>() }
fn string_result() -> isize { return sizeof<String ! StrError>().as<isize>() }
```

两份均在类型查询位置报 `E0105`（`空分组 () 不是表达式`），无法进入布局检查。根因是 `TypeQueryExpr` 的目标仍只接受 `TypeExpr`，而 `T ! E` 只在 `TypeArg` 中允许。

P-17 §6 明确要求 `sizeof<void ! BoundsError>()`、`sizeof<i64 ! BoundsError>()`、`sizeof<String ! StrError>()` 等验收形态，因此当前实现无法执行自己的准出用例。

**修复要求**：让类型查询目标复用支持错误联合的类型实经文法，或补充无歧义的 `T ! E` 目标产生式，并加入解析与运行双向测试。

## 4. Major：`__ts_<Param>` 候选序号协议未实现

对 `compiler/` 全仓检索 `__ts_` 没有任何实现命中。当前 `gen.ts` / `jrt.ts` 通过运行期值的具体类型与 `rt.callBound` 做动态方法分派，能够验证方法调用行为，但没有实现 v9 §2.4 要求的：

- 每个类型集形参的 `__ts_<Param>: u32` 候选序号；
- 被调函数按该序号的穷尽 `switch` 分派；
- 泛型子集到超集的静态序号映射 `__map[__ts_U]`。

因此，“行为可运行”不等于“候选序号 ABI 已落地”。现有测试也只覆盖动态调用和效果推导，没有验证序号、规范化排序、映射表或跨模块 ABI。

**修复要求**：实现该协议并增加直接序号、多个类型形参、子集转发、跨模块 `.jni` / `.jn` 分离编译测试；若改为其他分派协议，必须先重新提案裁定，不能在实施中静默替换。

## 5. Minor

1. 实施验收报告与部分测试期望值不准确：`tests/builtins/run_tests.ts` 将 `Vec<u8 ! MyErr` 的 24B 实现结果当成正确值，未按 v9 公式应为 32B 计算，导致布局漂移被测试固化。修复实现后必须同步修正该测试与实施验收报告。
2. `type_id.ts` 仍保留大量按名字和类型的硬编码分支，`Ordering` 与普通枚举使用不同标签规则，`gc fn` 也复用了错误分支。P-17 的“6 个精确完备正交算子”表述目前过强，应在修复后用普通类型而非仅内建类型验证算子覆盖性。

## 6. 复验条件

1. 修正 B1–B3 的布局实现，并将本报告全部期望纳入回归；
2. 打通 `sizeof<T ! E>` 的解析与运行，覆盖小 / 大结果类型；
3. 实现 `__ts_<Param>` 及子集映射协议，补跨模块分派验证；
4. 更新实施测试与验收报告，重跑 `regress.ts`、`spec_corpus --strict`、`ref_exec`、至少两个新种子 `fuzz` 及本报告全部探针；
5. 在上述事项完成前，不建议将 P-17 标记为“准予结项”。

---

## 7. 修复与复验闭环记录（子切片 `P17-4`，2026-11-01）

上述 **B1–B4、Major 1、Minor 1–2** 共 7 项问题已在子切片 `P17-4` 中全部根治并合入回归测试（详见 [`docs/log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md`](../log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md) §2.4 与 `compiler/tests/builtins/run_tests.ts` `T13`–`T15`）：

1. **B1 已修复**：`type_id.ts` 的 `evalResultLayout` 已严格按 `align = max(alignof(T), 8)` 与 `size = alignUp(alignUp(8, align) + max(sizeof(T), 8), align)` 实现；`void ! E`（`16B`）、`i32 ! E`（`16B`）、`i64 ! E`（`16B`）、`String ! E`（64 位 `24B` / 32 位 `16B`）、`Vec<u8> ! E`（64 位 `32B` / 32 位 `24B`）、`[3]i64 ! AnyError`（`32B`）全部在 `T13`/`T14` 断言通过；
2. **B2 已修复**：`type_id.ts` 仅对 `heap fn` 返回 `3 * P`（`24B`/`12B`），`fn` 与 `gc fn` 返回 `2 * P`（`16B`/`8B`），`T14` 已覆盖 64/32 位三轨闭包对照测试；
3. **B3 已修复**：`type_id.ts` 已删除普通枚举固定 `4B` 路径，统一由 `evalEnumLayout` 按变体数计算最小判别式（$\le 256 \to 1\text{B}$，$\le 65536 \to 2\text{B}$，$> 65536 \to 4\text{B}$），`T14` 已覆盖 `2`、`256`、`257`、`65536`、`65537` 变体边界与带载荷枚举；
4. **B4 已修复**：`next/00` `TypeQueryExpr` 已支持可选 `"!" , ErrorSpec`，`grammar-sync` / `grammar-check` 零漂移，`expr_core/index.ts` 已打通解析，`T14` 已覆盖源码级 `sizeof<T ! E>()` / `alignof<T ! E>()` / `typeid<T ! E>()` 语义检查与运行；
5. **Major 1 已修复**：`gen.ts` 与 `jrt.ts` 已实现每个类型集形参的 `__ts_<Param>` 见证序号、典范序去重排序、穷尽 `switch (__ts_<Param>)` 分派、泛型子集到超集的静态重映射表 `const __map_U_T = [...]; __map_U_T[__ts_U]` 以及 `.jni`/`.jn` 分离编译约束合并，`T15` 已覆盖全部 5 类场景；
6. **Minor 1–2 已修复**：`type_id.ts` 已收口为 6 个正交算子函数，`run_tests.ts` 期望值与实施验收报告已同步修正；`regress.ts` **26 / 26** 全绿，`--catalog` **309 / 309** 一致，`fuzz.ts` 种子 `20261101` 与 `47` 内存/类型健全性缺陷均为 **0 / 0**。
