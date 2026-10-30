# C3.1 类型底座测试报告（2026-10-28）

依据：[M2 计划](../plan/archive/m2_view_borrow_plan.md) C3.1 切片；日志：[2026-10-28_m2_view_borrow](../log/2026-10-28_m2_view_borrow.md)。

## 范围

表达式类型推导、`IsView` / `storageClass` / `needsDrop` 谓词、内建签名表（surface/03）、Core AST 扩展（闭包类型与捕获表、`str` / `[]T` 定形、`index` / `unwrap` / `optional` 字段、opaque 路径保留）、借用绑定产生点标记（`match` / `if is` / `guard is` / `for` / `val` 解构）。无新诊断；未知类型跳过并计数（M2 §7 Q4）。

## 交付物

| 文件 | 内容 |
| :--- | :--- |
| `compiler/src/sema/types.ts` | `inferType` / `isView` / `storageClass` / `needsDrop` / `elemType` / `fieldType`（泛型代换）/ `selType` / `placeCanEscape` / `fnInferEnv` |
| `compiler/src/sema/builtins.ts` | `BUILTIN_METHODS` / `BUILTIN_FUNCS`：模态参数 + 返回类型 + `retView`（`selfIn` / `selfPlace`）+ 规范出处 |
| `compiler/src/hir/core_ast.ts` | `closure` 类型；`index` / `unwrap` / `closure` / `field.optional` / `opaque.path` / `literal.lit`；`bind.borrow` + `host` + `sel`；`loop.iter`；`typeParams`；`EnumInfo` 变体表 |
| `compiler/src/hir/desugar.ts` | 两遍收集；借用绑定脱糖；`own` 模式 / `for own` → consume 绑定 + 宿主 Moved |
| `compiler/src/verify/ownership_checker.ts` | 迁往 `types.ts` 唯一实现；内建方法模态检查；`unknownSites` 计数；`placeMutable` 沿 index 下钻；`own` 形参 / consume 绑定判可变 |
| `compiler/src/sema/check.ts` | `checkModuleReport`（`diagnostics` + `unknownSites`） |
| `compiler/tests/sema/type_tests.ts` | 20 条自检（T1–T20），经 `run_tests.ts` 末尾 import 并入 E9 |

## 测试结果

| 项 | 结果 |
| :--- | :--- |
| `tests/sema/type_tests.ts` | 20 / 20 通过 |
| `tests/sema/run_tests.ts`（E9） | 50 + 20 通过 |
| `tests/sema/m1_gate.ts`（E10） | 6 通过 |
| `tools/k0_axiom_examples.ts`（E14） | run 11/11；gap 24（零误报零命中）；parse 36/36 |
| `tools/regress.ts` | 16 / 16 |

## 摩擦点与修复

1. `Vec.push` 的 `mut self` 随内建表接入后生效，`own` 形参 `v.push(own e)` 误报 E0106（A5-N1 / A5-N2）：`own` 形参与 consume 绑定改判 `mutable`。
2. `v[i].add(...)` 经 `Item.add` 用户签名误报 E0106（A3-P2）：`placeMutable` 沿 `field` / `index` / `unwrap` 下钻到绑定根。

## 遗留（后续切片）

- 视图冻结 / 三禁忌 / E02xx 诊断：C3.2、C3.3；
- `FlowImpl` / `FlowContract` 摘要：C3.4；
- `Vec.enumerate` 迭代器类型、`dyn` 降型：deferred（`enumerate` 返回 unknown，双绑定下钻不受影响）；
- `unknownSites` 已在 `checkModuleReport` 可观测，M2 准出报告统一汇总。
