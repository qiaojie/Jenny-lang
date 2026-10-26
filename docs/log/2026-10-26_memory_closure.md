# 开发日志：内存对象模型收口（2026-10-26）

> 检查报告：[决策闭环检查](../tests/2026-10-26_memory_model_closure_check.md)（`c11827d`）；裁定单：[收口裁定单](../plan/archive/memory_closure_decisions.md)（用户“K1–K4 按建议落地”）；落地提交 `412ebda`；推演 [19 号](../design/specs/tests/19_memory_closure_dry_run.md)。

## 1. 交付

| 项 | 落点 |
| :--- | :--- |
| K1 泛型形参 | next/01 §1 增内建标记约束 `TrivialCopy` / `SharedValue`；§4.1 新增“抽象形参判定层级”四条；core/02 §1 指针 |
| K2 `dyn` | next/00 §1.7.1 矩阵 `gc(weak)` / `arena` / `shared` / `shared(weak)` 的 `dyn` 列落为 `E0304`；next/01 §2.1 三种 `dyn` 特征归类表 |
| K3 多品牌 | next/04 第十二轮第 48 条：struct 限单品牌字段（新码 `E0332_MULTIPLE_BRAND_FIELDS`），函数形参可多品牌；附录 D.7 两处 🔬 关闭 |
| K4 `E0215` | next/03 §8.5 改为首版不放宽 |
| S1–S6 | core/00 持有矩阵、next/05 §2.2、next/03 附录 B 状态说明、next/04 附录 D.7、next/04 / 05 / 07 页首 |
| 台账 | 关闭 01/🟠-4、SI-14、01/🟡-3；新增 §A.20 |

## 2. 摩擦点

- **19/D-1 🟠**：K1 初稿把 `MayContainStrongGc` 放进定义处保守假设，并写“实例化处不新增诊断”，与已落地的 `ArenaStorable`、组合矩阵、`E0213` 的“实例化后检查”冲突。修订为两类判定分开：所有权操作定义处保守；类型良构谓词推迟到实例化后。裁定单写的是我起草的版本，这次在落地时修正，并在裁定单状态行注明。

## 3. 验收实测

8 套件全过；`grammar-check` / `diag-check`（94 码 / 10 别名 / 20 故障名）/ `attr-check` 通过；seed_10 20/20；`spec_audit` D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 92。

## 4. 下一步

全量纸面推演（含 next/02–05 全卷复审与 RISK-1）；阶段 4（跨域迁移 / FFI）以边界假设出现。
