# M0 规范冻结 · 执行日志（2026-10-21）

> **计划**：[`docs/plan/mvp_minimal_verifiable_plan.md`](../plan/mvp_minimal_verifiable_plan.md)
> **本日志覆盖**：M0 开工首日 —— 裁定落盘 + L0 公理层四卷誊写（core/01–04）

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

## 4. 誊写 `core/04_errors_and_effects.md`（同日第三批，L0 公理层四卷齐）

**选材**：旧 05 卷 §2（三层截断）/§2.3（`pub error` + 64 位复合码）/§3.1（16B ABI）/§3.4（`is` 向下还原）/§5（raise/?/??/catch）誊写；§3.2（三阶 SPO）与 §6（effects 声明制）两处按裁定**整节重写**。

**关键实现决策**：

1. **Tier-1 only 切片**：三阶 SPO 只保留 Tier-1（≤8B 寄存器位域），>8B 载荷新增编译错误 `E0217_PAYLOAD_TIER_UNSUPPORTED`（含 fix_recipe），严禁静默降级——S2-GAP-2（暂存环覆写串台）以"不实现即无洞"方式合法规避，S2-PATCH-2 转为 Tier-2 回归前置约束写入附录 B。推论显式写明：`String`（16B）不能作错误载荷。
2. **Effect 新模型整节重写**：删除逐函数 `effects [...]` 声明制，改为全量推导 + 模块边界 `allow_effects` grant（越界报 E0204，合并旧 E0503；过度授予给审计警告）；标签集 11→6（`Net/FileSystem/Env/Process/IO` + 可消解 `Unsafe`），`Mutate`/`Async`/`Parallel` 删除，`AllocNative`/`AllocGC` 降级推导事实，`Sync` 随并发 deferred（附录 B 写入三层诊断架构衔接承诺）。
3. **朴素 BoundsProver 落地**：证明能力严格限定为 guard 路径公理 + 线性区间代数（不上 SMT）；`mask [Unsafe]` 内证明失败报 E0711 并输出具体越界反例；明确与两阶段迭代的衔接——默认下标永远走运行期检查，证明器只服务 `get_unchecked`，不存在"必须证明才能编译"的编码路径。
4. **示例重写**：旧 `handle_login_request` 示例含 `dyn`/`.await`/`effects [...]` 三处 deferred/废弃语法，改写为 `authenticate`/`login_handler` 纯同步版本；§5.3 新增 `mask [Unsafe]` + BoundsProver 正例。
5. **载荷安全铁律保留**：禁视图入载荷（E0203 错误变体）、own 移动装入、catch 后 `drop_payload_fn` 自动析构；解包 `*T` 载荷为借用绑定（显式衔接 core/02 §4.6 三禁忌）。

**摩擦点记录**：

- `E0217` 为新造诊断码（旧码表无"特性暂不支持"类），语义定位是"MVP 切片边界错误"而非永久语言规则，Tier-2 回归时该码应自然消亡——已写入附录 A 回撤条件；
- 旧 05 卷 §3.3 的 `--debug-info=none` 反逆向模式引用模块十，属工具链/L1 层内容，本卷未誊写，留 surface/ 层处理；
- `?` 对 `T?` 的传播（S2-PATCH-12 `T-OptPropagate`）已在 §4 表格一行内落地，未单列法则节——形式化推导规则整体留给编译器实现文档，L0 规范只承诺可观察语义。

## 5. 修订：方法接收者存储适配规则（对话评审发现的跨卷裂缝）

**发现过程**：逐条过 core/02 §2.3 时发现 `core/01_types.md` §4 接收者表已写"`*v` 均可直接 `v.method()`"（接收者自动脱壳），而 core/02 §2.3 的 `E0216` 写的是无例外铁律——跨卷矛盾，M0 复审必然撞车。

**裁定与落地**：

1. **接收者只标意图、不标存储域**：`self` / `mut self` / `own self` 类型恒为 `impl` 目标 `T`；禁止 `impl *T`（杜绝分派歧义）；旧卷 `own *self` / `own ^self` 语法废止。
2. **E0216 唯一例外显式化**（core/02 §2.3 补条款 + 新增 §2.5）：接收者自动脱壳一层，适配全部发生在调用点，被调方 codegen 与存储无关，故 `.jni` 防火墙不破；普通参数无任何例外。
3. **`own self` 作用于 `*T` = 消费式解壳**：pointee 按值移入 + 堆壳随即释放（`jn_free_box`）；唯一性论证——壳无其他所有者，语义被调用点存储唯一决定，存储标注零信息量。`p.drop()` 与 `*T` 作用域出口析构与此同源（顺带补上了"`*T` 出口析构 = 析构 pointee + 释放堆壳"这一此前未明文的点）。
4. **`mut self` 作用于 `*T` 壳不可重指向**（需重指向走 `mut x: *T` 自由函数）；冻结宿主（`FrozenByView`）仅可调 `self` 方法。
5. 正反例语料补反例 4（普通参数隐式脱壳）/反例 5（`impl *T`）；附录 A 增裁定行（回撤条件：pointee 大对象 move-out 拷贝成本实测超标时评估恢复 `own *self`）。
6. core/01 §4 接收者表格同步补注并指向 core/02 §2.5。

**遗留观察**（记入复审清单，未展开）：MVP 规范目前未写 `*T` 的创建 API（旧卷为 `val p = *Packet { ... }` 分配字面量 + `jn_alloc_box`）——surface/ 层誊写时需补。

## 6. 下一步

- **M0 中期复审**：压测 02/03 在 `FrozenByView` 边界的咬合、04 的推导/grant 闭环与 E0217 边界诊断，产出落 `docs/design/mvp/tests/`；
- 之后启动 `surface/`（L1 语义表面层）誊写，M0 准出后进入 M1（编译器切片）。
