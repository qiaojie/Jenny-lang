# M0 规范冻结 · 执行日志（2026-10-21）

> **计划**：[`docs/plan/archive/mvp_minimal_verifiable_plan.md`](../plan/archive/mvp_minimal_verifiable_plan.md)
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

**E0216 动机审计（同一轮对话）**：原动机（`^T` 句柄与堆指针擦除混淆 + GC 压缩搬迁悬垂）随 GC vNext（非移动、全裸指针）消亡；逐条审计后裁定**规则保留、论证重写**——新依据三条独立于 GC：(1) 指针与 pointee 是两个语义对象（身份/重指向/壳所有权事件），隐式脱壳在调用点不可见；(2) 边界规则防爆（开口即需逐位置定义，一条铁律封死全部位置 + 接收者唯一例外）；(3) `mut x: *T` 可重指向与 `mut x: T` 原地改的 API 区分会产生分派歧义。§2.5 例外条款的论证同步改写对齐。教训记录：动机已死的规则必须重新论证或删除，不许"惯性保留"（结论报告 R-E）。

## 6. 修订：标量裁剪与 `uncheck` 免检围栏（对话评审第二批，用户裁定）

1. **标量裁剪**：`i128`/`u128` 移出 MVP，`f16` deferred（core/01 §1 + 附录 A）；S1-PATCH-4 下标验证从 `i128` 数学整数改为 **`i64` 域**——区间代数遇可能溢出的中间运算按证明失败保守处理、回退运行期检查（core/01 §1、04 §5.3 同步）。
2. **`uncheck(seq1, ..., seqN)` 免检围栏**（用户提案，替代 `get_unchecked` 的裸用形态）：块级语句，显式列出免检序列集合；列出集合 = 证明义务全集，证明通过脱糖为免检原语且不引入 `Unsafe`（证明即消解），失败报 E0711 附反例且**不回退运行期检查**；围栏内列出序列结构冻结（E0202 围栏变体，`len` 不变式是证明前提）；未列出序列照常受检。`mask [Unsafe]` 保留给非边界类操作（裸 C 指针）。core/01 下标三级模型第三行与 04 §5.3/§6 语料同步改写。
3. **`sub_string` 退化拷贝的理由补全**（core/01 附录 A）：`0b11` 是第二轮推演 GAP 密度最高的特性（R2-PATCH-4/6/8 均由它牵引），语义与拷贝 100% 等价，零拷贝需求由 `str` 视图承载——砍第四态缩验证面而语义无损。

## 7. M0 中期复审与缺陷修复（同日第四批）

**复审**：产出 [`docs/design/mvp/tests/m0_midterm_review.md`](../design/specs/tests/archive/m0_midterm_review.md)——9 项跨卷核验通过（V1–V9，冻结咬合/下标二元结构/E0203 家族/SSO 冻结必要性/载荷析构同源/i64 域一致性/借用绑定溯源/E0202 变体族等），发现 9 项缺陷（3🟠 6🟡）。

**修复**（F1–F9 全落地）：

1. **F1（🟠）**：04 §2.3 载荷绑定"禁 own 又 own 转交"自相矛盾 → 引入 `own` 标记消费型模式绑定（`if err is E.Failed(own pkt)`），02 §4.6 产生点表补交叉条款；
2. **F2（🟠，方向经用户裁定修正）**：effect 推导结果的跨模块载体 = **编译产物元数据**（非 `.jni` 回写——`.jni` 保持纯创作平面）；模块发布时做安全性校验（推导集 vs grant 复核 + 产物与源码重推一致性）。原始建议（回写 `.jni`）被用户否定，裁定版更干净：创作平面与生成物平面彻底分离；
3. **F3（🟠）**：`uncheck` 围栏冻结扩展到列出项的 `Origin` 视图源；
4. **F4–F9（🟡）**：02 §3.1 补 FrozenByView 进出转移第 8 条（含多视图共源恢复）；04 §5.1 补推导最小不动点与单态化实例独立推导；03 §1.2 补 enum 载荷视图传染；03 §3.2 冻结论证改写（String = 不可变 + RC 保活 + SSO 地址敏感，规则不动）；04 §5.2 补未消解 `Unsafe` 与能力类同构走 E0204。

**结论**：core/ 四卷复审闭环，可进入 surface/ 层誊写。

## 8. surface/（L1）誊写与 M0 收口（同日第五批）

**选材与切分**：旧 03 卷（语法/控制流/闭包）→ `surface/01`；旧 09 卷（蓝图双区/契约/盲测）+ 旧 12 卷 §1–§3/§6（包管理/能力沙箱）→ `surface/02`；`*T` 创建 API 缺口 + 旧 02 卷 API 表面 → `surface/03`。另建 `specs/README.md` 索引。

**关键实现决策**：

1. **新 effect 模型贯穿 surface/02**：旧 09/12 卷示例中的 `effects [...]` 签名子句全删；grant 只出现在 `Tapestry.toml`；E0503 并入 E0204；契约（requires/ensures/invariant）验证方式按 Q2 裁定写明为"Debug 运行期断言 + 诊断报告"两阶段迭代，Release 可关。
2. **闭包砍栈轨道以外**：`surface/01` 只留 `fn[...]` 三种捕获（`[v]`/`[mut v]`/`[copy k]`），`[own p]` 与 *fn/^fn 、旧公理三随堆闭包 deferred；EBNF 补全落地 S2-PATCH-7（MaskStmt/UncheckStmt/CatchExpr/??/ClosureLit/GuardStmt），`.await`/`try` 不预留。
3. **补齐 `*T` 创建 API**（## 5 遗留缺口）：分配字面量 `val p = *Packet { ... }`（`jn_alloc_box` + 字段初始化），与 core/02 §2.5 消费式解壳/出口析构闭环；OOM 错误化 deferred。
4. **RingBuffer 范例 MVP 化**：`usize` → `i64`（S1-PATCH-1）、去 `effects`、去 `c_raw` FFI 依赖。

**M0 准出自检**：core/ 四卷 + surface/ 三卷 + 索引齐备；中期复审 F1–F9 闭环；规范层交付物完整。剩余 M0 事项：无。

## 9. 下一步

- M1 编译器切片（类型 + 所有权，对应计划里程碑表）。

## 10. vNext 层规范四卷补全（同日第六批）

**起因**：用户要求继续补充规范四个领域——语法和控制流（完整版）、Traits/Generics & 容器适配、协程与线程模型、GC。按 MVP 计划 §2.1"MVP 外特性不进入 `mvp/specs/` 正文"的边界，立项 [`docs/plan/vnext_specs_plan.md`](../plan/archive/vnext_specs_plan.md)：四卷以 **vNext 候选规范**（deferred 特性回归目标文本）落盘 `docs/design/next/specs/`，是评审/推演对象而非实现依据。

**执行方式**：四卷并行起草（子代理分工），完成后主代理统一质检（链接有效性全量校验、残留语法扫描、裁定落地抽查）。

**各卷要点**：

1. **00 语法与控制流完整版**（593 行）：关键字计数裁定落地（旧卷 42/53 矛盾 → 统一 54，含裁定链脚注）；完整 EBNF 补全（表达式层级全链 + `mask`/`catch`/`.await`/`??`/`uncheck` 产生式，S1-PATCH-14 + S2-PATCH-7 完整版）；`iter fn`/`yield` 语义补全（S1-PATCH-10）；`^fn` 裸捕获记法裁定（S1-PATCH-5）；`try` 保留待用列入待裁定。
2. **01 Traits/Generics/容器适配**（344 行）：六个核心改写点全部落地——全卷删 `effects [...]` 签名子句、里氏法则一改写为**推导集子集律**（实现侧推导集 ⊆ trait 侧模块边界授予上限，跨模块载体=编译产物元数据）；`^v` 只许擦除为 `^dyn Trait`（论证从"GC 搬迁"更替为"多别名绕过冻结"）；`^dyn` 16B `{data_ptr, vtable}` 布局在全裸指针 ABI 下成立；向下转型绑定引用 MVP core/02 §4.6；`JnTypeDict` 八元组 + 双模式逐指令等价不变式；`Mutate` 删除、五特征表对齐 MVP、`usize`→`i64`、`#if`→`@spin if`。
3. **02 协程与线程模型**（490 行）：删 `Async` effect 标签（函数种类承载）；**Sync 三层诊断架构**落地（编译期持锁区间分析——E0705/E0706 静态可确定仍为错误、锁序倒置降级 W0708 结构化警告 → DeterministicSim 确定性调度枚举 → 运行期等待图兜底，全层 `--ai-json`）；`mask [Sync]` 诚实防火墙；E0704 static 线程分流；免 Pin 状态机降级 L2；`Send`/`Sync` 域边界保持 L0 静态硬保证。
4. **03 GC 与托管堆**（637 行）：按 `gc_redesign_validation_plan.md` 骨架展开——非移动 mark-sweep + 全 8B 裸指针 + 影子帧根枚举 + 对象头 `root_rc` + 按需侧表代际弱引用；保留 `composite_roots`/`HEAP_STATE` 单父树级联/`weak` ABA 三机制；删句柄池/三档 ABI/转发指针/帧根改嫁；**E0215 重写**（删移动条款、保留多别名绕过冻结条款并对接 MVP core/02 §4.4 冻结公理重新论证）；附录含与旧 Immix 设计差异逐项列表；骨架未覆盖细节一律标 `【待 dry-run 裁定】`。

**质检结论**：四卷页首标注块齐备（层级/验证状态/出处映射/回归前置条件）；全量相对链接校验通过（卷 00 的 22 处 `../mvp|archive` 少一级路径已修复为 `../../`）；`effects [`、`usize`、`JnGcHandlePool` 等旧语法残留仅存在于脚注/差异附录的"原设计"语境，正文零残留。

**遗留**：四卷纸面推演（产出落 `docs/design/next/tests/`）为下一轮任务；各卷附录 B 的 `【待裁定】` 清单随推演裁定。GC 阶段 1 dry-run 按用户指示暂不排期。

## 11. 下一步（更新）

- vNext 四卷纸面推演（复用六步方法论，重点：卷 01 里氏推导集子集律跨模块场景、卷 02 §1.4 两阶段取消、卷 03 五场景 dry-run 骨架）；
- M1 编译器切片（类型 + 所有权，对应 MVP 计划里程碑表）——vNext 卷不阻塞。

## 12. 编译器重构立项（同日第七批）

**起因**：用户裁定——先用完整 EBNF 解析（deferred 特性先不实现）；按旧 14 卷的表驱动架构迭代编译器；归档原型不复活，按新架构全新实现。

**评估结论**（详见 [`docs/plan/archive/compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md) §1）：14 卷四法则全部成立，需三处按 MVP 裁定改写——① 真值源方向反转：vNext 00 附录 A EBNF 为唯一真值源，`ebnf_sync.ts` 机械解析 EBNF 生成/校验语法表（收口 Q9）；② effect 校验器改推导器（推导制 + 产物元数据 + 6 标签）；③ 准出基线从已归档的 89 模块改为 seed_10 + 规范正反例语料。

**核心机制**：产生式级特性门禁（Feature Gate）——语法表每条产生式带 `tier: "mvp" | "vnext"`，Parser 全量解析，独立 `feature_gate.ts` Pass 对 vnext 节点报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`（码号提议待落锤）；特性毕业 = 翻 tier + `assertNever` 穷尽锁标出待补分支。

**随立项落锤的两项语法裁定**（回填 [`next/specs/00`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)）：优先级层级矛盾按 EBNF 分层（§1.5 表修订为 14 级：`&&`(10) > `||`(11) > `??`(12) > `|>`(13)）；`match` 臂分隔符 = `->`。附录 A EBNF 层级核验一致（`LogicOrExpr = LogicAndExpr { "||" ... }`、`PipeExpr = NullCoalesceExpr { "|>" ... }`）。

**里程碑**：C1 前端（四切片：语法表+ebnf_sync → lexer+fence → rd_parser+surface_ast → printer+feature_gate）→ C2 语义底座（M1）→ C3 视图与后端（M2）→ C4 错误与副作用（M3）→ C5 门禁基准（M4）。技术栈 TypeScript on Node v24.15.0 原生 TS、零外部依赖；新代码落 `compiler/src/`。

## 13. 编译器计划增补：语法清单生成 + 可插拔特性架构（同日第八批）

**用户裁定两条**：

1. **语法清单生成**：语法表附带生成 `compiler/GRAMMAR_CHECKLIST.md`（每特性一行：EBNF 对齐状态 / tier 门禁 / Lexer…Codegen 逐列实现状态 / 正反例语料），配 `grammar-check` 命令校验漂移，与 `library/std/CHECKLIST.md` 纪律同构；清单为生成物禁止手改。
2. **可插拔语法特性**：新增特性不改骨架、只插 TS 文件。设计权衡——运行时动态 `import()` 插件会击穿法则四 `assertNever` 穷尽锁，故采用**生成式注册表**：`syntax/<feature>/index.ts` 导出统一 `SyntaxFeature` 接口（tokens/prattHooks/declParser/stmtParser/desugar/typecheck/ownership/codegen/corpusDir），`ebnf_sync` 扫描生成 `syntax/index.gen.ts` 静态注册表；骨架纯查表分发、零特性硬编码；文件级动态 + 类型级静态。明确非目标：不做运行时热插拔；特性模块间禁止互相 import。接口自身也数据驱动演进——C1 只实现前四个钩子，其余随 C2/C3 按需加入。

已更新 [`compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md) §3.1/§3.2/§5/§7。

## 14. C1.1 语法真值源闭环落地（同日第九批）

**交付**：`compiler/src/grammar/ebnf_sync.ts`（839 行：EBNF/Markdown 机械解析 + 四方一致性校验 + 生成物序列化 + LCS diff）、`jenny.ts` CLI（`grammar-sync`/`grammar-check`）、生成物三件（`jenny_grammar.spec.ts` 1249 行 = 54 关键字 + 14 级算符 + 104 产生式 + tier 表；`GRAMMAR_CHECKLIST.md` 167 行八列状态全 ⬜；`syntax/index.gen.ts` 空注册表骨架）+ `syntax/feature.ts` 接口 + `tests/grammar/` 11 个正反例。

**验收实测**：sync→check exit 0；二次 sync 幂等零 diff；篡改语法表/规范 §1.2/§1.5/EBNF deferred 注释四类反例全部检出并点名；11/11 自检通过。

**两阶段迭代首次闭环**（实现摩擦 → 规范回填）：`ebnf_sync` 检出 7 项规范文本问题，其中 3 项机械性缺口已当场回填 vNext 00（DelegateClause 补 deferred 行内注释、§1.5 第 2 级 `^` 的 deferred 标注移入算符列、ScalarType 尾注措辞统一为 deferred），回填后白名单同步销项（B3_DEFERRED_UNANNOTATED 与 OPERATOR_DEFERRED_SUPPLEMENT 清空——绊线机制验证有效）；2 项设计性问题登记为卷 00 附录 B.2 待裁定 2/3（`Self` 关键字引用点缺失、上下文关键字设计意图确认与登记小节）；其余为解析器兼容性留白。

**C1.1 准出**：✅。下一步 C1.2（lexer + fence_extractor）。

## 15. C1.2 词法器 + 围栏提取器落地（同日第十批）

**交付**：`frontend/span.ts`（SourceSpan + 凶案现场渲染）、`fence_extractor.ts`（`.jni` 三态围栏提取 + 物理行号映射 + CRLF/嵌套反引号/未闭合防御）、`lexer.ts`（430 行表驱动词法器 + 独立 ASI pass）+ `tests/lexer/` 26 个正反例。

**验收实测**：26/26 通过；MVP 样例模块零诊断 token 流 + span 抽样人工核对；grammar-check 与 11 项语法表自检零回归。

**ASI 实现要点**：两阶段（Scanner 产原始流记 `newlineBefore` → `applyAsi` pass 按 next/00 §1.4 三条否定规则注入虚拟 semi）；续行算符集合数据源自语法表非手写。发现规范字面行为：`{` 不在规则③集合，契约行尾换行会注入冗余 semi——C1.3 parser 需跳过（测试已固化）。

**两阶段迭代第二次闭环**：7 项词法缺口检出——4 项回填规范为 §1.6 注释与字面量细则（块注释不嵌套 / 七种转义全集并补 `EscapeSeq` 产生式（产生式总数 104→105）/ `_` 分隔两侧必为数字 / 进制前缀仅小写 / 字符串禁裸换行）；2 项设计问题登记附录 B.2 待裁定 4/5（ASI 规则② `<...>` 与小于号不可区分——C1.3 前需落锤；多行字符串语法）；`literal` 定性为内建类型名非字面量类别。

**C1.2 准出**：✅。下一步 C1.3（rd_parser + surface_ast + 首批 syntax/ 特性模块）。

## 16. C1.3 全量解析器落地（同日第十一批，中途 429 中断一次后后台续跑完成）

**交付**：`surface_ast.ts`（671 行全构造判别联合 + 通用 walker）、`rd_parser.ts`（901 行骨架：注册表构建/Pratt 查表/mark-reset 回溯/synchronize 多诊断恢复）、**12 个 syntax/ 特性模块**（共 1107 行：core_decl/fn_contract/types/core_stmt/control_flow/patterns/closures/expr_core/pipeline/errors_propagation/async_syntax/spin_meta，covers 合计 99 + A.8 词法 6 = 105 ✓）、`feature.ts` 钩子签名收紧、`ebnf_sync` 增注册表交叉校验（covers 未知/重复→problem）、CLI `parse <file> [--ai-json]`（fence 分段 + lineOffset 映射）。

**验收实测（主线独立复验）**：parser 14/14（105 产生式覆盖登记、99 正例片段、deferred 构造全可解析、反例 5 条、CLI 冒烟 3 条）；lexer 26/26、grammar 11/11 零回归；`grammar-check` exit 0（含注册表交叉校验）；sync 幂等。

**调试期三个真实 bug**：`@spin` nud 未消费触发 token；契约子句表达式把函数体 `{` 吞作 StructInit（`parseCondExpr` 抑制）；`synchronize()` 零进展死循环（强制前进）。

**两阶段迭代第三次闭环**：7 项解析器侧规范缺口——登记 B.2 待裁定 6（EBNF 产生式缺口族：AttributeList/DslRule/TypeArgs/PathExpr/`f<T>(x)` 归属）与 7（消歧规则追认：some/ok/err 上下文关键字化、条件位置 StructInit 抑制、裸 Ident 绑定消歧、块尾值×ASI 解读）。注意：seed_10 之外发现的 `Vec<i64>` 裸泛型表达式位置问题与 B.2-6 同源。

**C1.3 准出**：✅。下一步 C1.4（ast_printer + feature_gate + seed_10 迁移 + C1 准出），前置待裁定：invariant 块形式语法糖（计划 §5 预判，10/20 文件实扫支持增补）。

## 17. C1.4 收官与 C1 整体验收（同日第十二批）

**交付**：`ast_printer.ts`（605 行，优先级全部查生成表零手写副本；附 `astEquivalent` 结构等价比较器）、`feature_gate.ts`（103 行，**文件内零节点名/零特性名**——规则全部来自特性模块 `gate` 数组，通用 walker 命中报 E0109 + fix_recipe；新增 deferred 特性 0 行门禁代码改动）、`tests/c1_gate/` 准出脚本 6 用例、InvariantBlock 解析支持、GRAMMAR_CHECKLIST 状态列回填（Lexer 全 ✅ / Parser 按 covers∧语料正例驱动 ✅/⬜）。

**C1 准出验收（主线独立复验全过）**：① seed_10 **20/20 文件解析零诊断、门禁零 E0109**（证明 seed_10 无 vnext 构造）；② **往返恒等 24/24 段**（corpus 4 + seed_10 20，`parse(print(ast)) ≡ ast`）；③ 门禁 10 条 deferred 反例各报 E0109 + fix_recipe，MVP 近邻零误报；④ grammar-check exit 0；既有套件 lexer 26 / grammar 11 / parser 17 全绿；sync 幂等。

**seed_10 迁移**（20 文件，语义保持最小改动）：`usize→i64`、`pub enum XxxError→pub error`、`XxxError.Variant` 点路径→`::`、`@example(...)→test "..."`、文法外后缀 `!` 剥除、结构体字段尾逗号清理；`.rs` 参照零改动；`invariant {}` 块形式未动（语法糖已落锤）。

**两阶段迭代第四、五次闭环**：C1.4 检出并回填——`LValue` 补 `self` 基部（seed_10 实扫 25+ 处）；`PostfixOp` 补 `.as<T>()`/`.try_as<T>()`（MVP core/01 §2 强制的显式转换，含 `try_as < n` 回溯消歧）。新登记 B.2 待裁定 8/9（测试区解包惯用法载体、变体载荷尾逗号宽容度）。

**C1 准出**：✅ 全四项红线达成。下一步 C2（core_ast/desugar/sema/所有权检查，M1 主体）。

## 18. seed_10 .jni 双区化（同日第十三批，用户评审检出）

**起因**：用户发现 C1.4 迁移改了围栏内语法但未拆分 `jenny_decl`/`jenny_test` 双区（AGENTS.md §3.3 宪章）。根因：C1.4 任务书未列入此项，且 fence_extractor 向后兼容单块 ` ```jenny `，无任何机制强制拆分——教训：兼容路径会使宪章性约束静默失效，后续考虑在 verify 层加"单块 jenny 围栏 → W 级提示拆双区" lint。

**执行**：10 个 `.jni` 逐一拆分（decl 区：module/pub error/struct+invariant/fn 签名+契约；test 区：全部 `test "..."` 块），代码零改动纯搬家；拆分前后逐文件 AST 节点统计快照对比，唯一差异为 ModuleFile 段数 1→2；往返恒等 24→**34/34 段**全过。c1_gate 6/6、parser 17/17、grammar 11/11、check exit 0。

**附带发现**：`benchmarks/eval/llm_eval_harness.py` 本就按双区编写（盲测剥离 jenny_test），本次拆分补齐了它的数据前提。
