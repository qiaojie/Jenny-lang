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

## 3. 誊写 `core/01_types.md` 与 `core/03_views_and_origin.md`（同日第二批）

**`core/01_types.md`**（选材：旧 02 卷 + 形式化 §3/§8）：

1. **GAP 修复落地**：`len/cap: i64` 统一（S1-PATCH-1）；下标任意整型 + `i128` 注入 VC + 单条无符号比较覆盖负值（S1-PATCH-4）；`str` 位宽 `{ptr, len:62, tag:2=0b00}`（S1-PATCH-9）补齐 `String` 的 `==`/`hash` 求值序；enum ABI `{tag, payload union}` 判别式最小位宽 + `T?` 空位表（S1-PATCH-8，含 `String?` 宽带标签的裁定依据）。
2. **MVP 裁剪**：砍 `Array<T>`、`Any`、`0b11` 共享子串（`sub_string` 退化拷贝）、dylib 重定位、`@spin` 格式化体系（留 surface/）；字符串堆分配操作改注为"推导型实现事实"（effect 新模型下不进签名）。
3. **下标三级模型保留**（get/get? / 默认下标 / get_unchecked+mask），证明器细节指向 04 卷。

**`core/03_views_and_origin.md`**（选材：旧 01 卷 §4/§6.1/§6.2 + 形式化 §4.3）：

1. **返回 Origin 分层规则落地**（0 源禁止 / 1 源直通 / 多源联合），逃生舱 deferred 写入正文锚点；
2. **借用终点词法基线**写入 §3.2（Live 基线=词法作用域，放宽需追认）；
3. **新裁定：视图元素容器（`Vec<str>`）在 MVP 禁止**——旧 S1-PATCH-6 方案依赖 Arena 缓冲，Arena deferred 故整体推迟，`split` 类 API 暂返回 `Vec<String>`（已记入衔接承诺）；
4. **02/03 卷边界显式化**（§5）：`FrozenByView` 状态条目归 02（σ 定义域），Live 计算与冻结触发归 03，回应上一批日志的摩擦点。

**摩擦点**：S1-PATCH-6 与 MVP 边界冲突（视图容器需 Arena）——已按"GAP 修复方案依赖 deferred 特性时，该特性场景整体推迟"原则处理，此原则值得在后续誊写中复用。

## 4. 下一步

- 誊写 `core/04_errors_and_effects.md`（Tier-1 错误 + 推导式 effect + 朴素 BoundsProver + mask [Unsafe]），L0 公理层四卷即齐；
- 之后 M0 中期复审：重点压测 02/03 在 `FrozenByView` 边界的咬合、04 的 effect 推导与 grant 校验闭环。
