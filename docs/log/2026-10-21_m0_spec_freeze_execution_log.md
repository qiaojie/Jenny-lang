# M0 规范冻结 · 执行日志（2026-10-21）

> **计划**：[`docs/plan/mvp_minimal_verifiable_plan.md`](../plan/mvp_minimal_verifiable_plan.md)
> **本日志覆盖**：M0 开工首日 —— 裁定落盘 + `core/02_ownership_and_borrowing.md` 誊写

## 1. 裁定落盘

- 全部 9 项裁决点（借用四裁定、调用点同形、soundness/completeness 分立、effect 推导+边界授予、双通道、11→6 标签矩阵）+ Sync 三层诊断架构，统一写入 `MEMORY.md` 新条目；
- MVP 计划 E 组从"瘦版 effects 声明检查"改写为"推导 + 边界授予"模型；§2 L0 行移除 E0215（GC 特判，随旧卷归档）；L0 验证方式补入诊断三要素验收。

## 2. 誊写 `core/02_ownership_and_borrowing.md`

**选材**：旧 01 卷 §2/§3/§6.3 + 形式化 §4.1/§4.2/§4.5，逐段核对 S1/S2 GAP 清单后誊写。

**关键实现决策**：

1. **三处致命 GAP 由新 §4.6 统一收口**（未搬运旧文，整节重写）：借用绑定 = 类型不变 + 状态 `Borrowed(host)` + 三禁忌（禁 own/mut/逃逸）；四个产生点统一（match/is/guard/for，dyn 窄化随回归直接适用）。
2. **MVP 边界裁剪**：全文删除 `^T`/Arena/`Shared`/`*fn`/`^fn`/`dyn` 相关内容（含旧三级传参 ABI、E0208/E0213/E0215、复合根等），只在附录 B 留回归衔接承诺。裁剪后正文从旧 01 卷 379 行 + 形式化 §4 约 90 行收敛到约 130 行。
3. **for 冻结公理取代旧 E0215 特判脱糖**：旧设计对 GcTrace 容器搞槽位索引脱糖特判，新规范统一为"迭代期容器结构只读"一条公理，诊断 fix_recipe 引导三种合法改写范式。
4. **String 归类修正（S1-PATCH-12）**：`String ∈ SharedValue` 写入特征表；MVP 中 `SharedValue = {String}`。
5. **正反例语料进规范正文**（§5）：落实"soundness 入 L0、正反例钉死"裁定，作为 M1 门禁的验收基准。

**摩擦点记录**：

- 旧形式化 §4.2 状态机中 `FrozenByView` 与视图规则强耦合，本卷只引用冻结状态、规则主体留 03 卷——两卷的边界（冻结谓词在哪定义）誊写 03 卷时需留意一致性；
- 旧 01 卷 §6.3 的 GC 相关内容与所有权规则交织较深，剥离后 `覆写三步协议` 中"复合根全程驻留"子句失去承载对象，已按 GC vNext 计划改写为"死槽置 NULL 时机"版本（附录 B 注明衔接）。

## 3. 下一步

- 誊写 `core/01_types.md`（类型底座：标量/struct/enum/元组/T?/序列/字符串三态）；
- 然后 `core/03_views_and_origin.md`（IsView 谓词 + Origin 演算 + E0202/03/07 + 返回 Origin 分层规则落地）。
