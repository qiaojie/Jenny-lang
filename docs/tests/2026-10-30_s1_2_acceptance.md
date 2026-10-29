# S1.2 验收（2026-10-30）

依据：整体规划 §3.4 每片验收清单、§4.2 S1.2；实施日志 [`2026-10-30_s1_2_predicate_closure_table.md`](../log/2026-10-30_s1_2_predicate_closure_table.md)。范围：`db4c7e5`、`8758b7a`（含 S1.1 第四轮遗留 m-4-1 ～ m-4-3）。只读验收。

**结论：有条件通过。** 1 项 Major（`NeedsDrop(gc(weak) T)` 与规范不符），须在 S1.3 开工前修复——S1.3 的泛型实例化字典将首次消费 `NeedsDrop`。另有 1 项 Minor。

## 1. 复跑

| 项 | 结果 |
| :--- | :--- |
| `regress.ts` | 25 / 25（新增 E25 谓词封闭表 14 组）；E2、E15、E16、E23、E24 与回测清单一致；`--catalog` 309 / 309 一致 |
| `fuzz.ts --n 5000`，种子 17 / 20261103 | 健全性缺陷 内存 0 / 0、类型 0 / 0；接受中未验证 35.1% / 31.9% |
| 独立性 | `verify/predicates.ts` 只依赖前端 AST 类型，不引用 `verify/` 其他结论；`runtime/`、`backend/js/` 未改 |

## 2. 谓词表独立对照

验收线按规范原文（next/01 §4.3 封闭表、next/02 §5.1 判定表、next/04 §6.2、core/00 §3.2 表示矩阵、core/02 §1、core/03）独立写出 109 例期望值，不复用实施方测试的期望，直接调用 `predicate()` 比对：

- next/01 §4.3：五载体 × 八谓词 40 格，全部一致（R / D / P / V / F 各策略的类型层答案正确）；
- next/02 §5.1：第 1–3、5–8、11 行正反例全部一致（视图、域绑定否定，`heap U` 透传，聚合合取，`shared` 三种模态，容器按实参）；
- IsView、TreeOnly、DomainBound、MayContainStrongGc、ArenaStorable 基例与归纳一致（含 `Vec<str>` 传染为视图、`arena str` 非视图、`gc(weak)` 不持强边、ArenaStorable 基例含 `gc(weak)` 与 `handle`、冻结 `Vec<U>` 按元素）；
- 泛型形参（K1）：裸形参、`TrivialCopy`、`SharedValue`、`Send`、`Send + Sync` 共 11 例一致。

**不一致 1 例**，见 M1。

## 3. 发现

### M1（Major）：`NeedsDrop(gc(weak) T)` 判为真，规范为假

- 规范：core/00 §3.2 表示矩阵中 `gc(weak) T` 为 8B `{entry_idx, gen}`、**`TrivialCopy`**；next/03 §5.1 “`gc(weak) T`：8B 纯值……满足 `TrivialCopy`（拷贝 / 销毁 0 指令、0 RC 开销）”。core/02 §1 定义 `NeedsDrop = UniqueMove ∨ SharedValue ∨ 自定义 drop`，`TrivialCopy` 不在其中。
- 实现：`needsDrop(gc(weak) P2)` = `yes`；`tests/predicates/run_tests.ts` 第 265 行把 `gc(weak) Vec3` 列在 `needsDrop` 期望为 `yes` 的组里，把错误答案固化成了测试。
- 影响：目前没有检查消费 `NeedsDrop`（本片不翻转诊断码），尚无行为后果。S1.3 起，泛型实例化字典的 `drop_fn`、`E0221`（对 `TrivialCopy` 的 `drop`）、析构插入都会用到它；含 `gc(weak)` 字段的类型会被误判为需要析构，导致误拒或多余的析构。
- 修复要求：`gc(weak) U`（含可空）与 `handle U`、`arena U` 同列为 `NeedsDrop` 假；改正测试期望，并补一组“含 `gc(weak)` 字段的 struct `NeedsDrop` 为假”的归纳用例。

### m1（Minor）：S1.1 遗留 m-4-1 只修了一半

- `ref_exec.ts` 与 `fuzz.ts` 已把“拒绝 ∧ illtyped”单列，不再计入“拒绝且违例”，正确；
- 但 `fuzz.ts` 的疑似误拒率分母仍是“内存规则拒绝 − 未验证”，其中包含被单列的 illtyped 单元（E24：分子由 192 降为 188，分母仍为 285）。第四轮验收要求这类单元不进误拒率分母。修复：分母减去内存规则拒绝中的 illtyped 数，按码统计同样处理，更新 E24 基线。

## 4. S1.1 遗留核对

| # | 结论 |
| :-: | :--- |
| m-4-1 | 部分，见 m1 |
| m-4-2 | 通过：core/04 §2.3 的 S1-7 日期已改为 2026-10-29 |
| m-4-3 | 通过：next/08 `E0338` 定义处改为 next/00 §4.2，§4.2 正文注明 `E0338` |

## 5. 条件

M1 在 S1.3 开工前修复，并补齐测试；m1 可随 S1.3 一并处理。验收线随 S1.3 验收核对。
