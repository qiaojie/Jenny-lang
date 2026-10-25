# Jenny vNext 规范索引（deferred 特性回归目标文本）

> **计划**：[`docs/plan/vnext_specs_plan.md`](../../../plan/archive/vnext_specs_plan.md)
> **定位**：本目录是 **vNext 候选规范**——MVP deferred 特性（见 [MVP 计划 §3.2](../../../plan/mvp_minimal_verifiable_plan.md)）回归时的目标文本，是**评审与纸面推演对象，不是实现依据**。MVP 准出前编译器不实现本目录任何超出 [`../mvp/specs/`](../../mvp/specs/) 的特性。
> **方法论**：与 MVP 同誊写纪律——v2.0 归档卷（[`../archive/v2.0/`](../../archive/v2.0/)）为只读证据，GAP 清单内段落禁止原样搬运，改写处加脚注"原设计／改写理由"，L2 性能措辞一律"目标值（待实测）"。
> **推演产出**：落 [`../tests/`](../tests/)：00–03 卷推演 2026-10-22 完成，04 卷 Arena 品牌推演与 Handle / 运行期借用推演已完成；06 / 07 卷尚未推演。

## 卷目

| 卷 | 内容 | 关键裁定 |
| :--- | :--- | :--- |
| [00_syntax_and_control_flow.md](./00_syntax_and_control_flow.md) | 完整词法 / 52 关键字（另有上下文关键字）/ 14 级优先级 / 完整 EBNF / `iter fn` / 三轨闭包 | 关键字计数裁定（53→54，命名统一后 52）；S1-PATCH-5/7/10/11/14、S2-PATCH-7、S4-GAP-11 落地 |
| [01_traits_and_generics.md](./01_traits_and_generics.md) | trait 关联类型 / 里氏法则 / `dyn` 三态 / 三位一体泛型编译 / 容器适配 | 推导集子集律（删 `effects` 签名子句）；`gc T` 值只许擦除为 `gc dyn`；`JnTypeDict` 八元组；S2-PATCH-1/3/4/5/6/9 落地 |
| [02_concurrency_and_fiber.md](./02_concurrency_and_fiber.md) | Fiber / `async`/`.await` / 四种 `SyncContext` / 通道 / 防死锁 | 删 `Async` 标签；Sync 三层诊断架构（编译期持锁分析 → DeterministicSim → 运行期等待图）；`mask [Sync]`；E0704 跨域；`Send`/`Sync` 域边界保持 L0 |
| [03_gc_and_managed_heap.md](./03_gc_and_managed_heap.md) | Jenny-Immix vNext：非移动 mark-sweep + 全 8B 裸指针 + 影子帧根枚举 + 对象头 `root_rc` | 删句柄池/三档 ABI/转发指针；保留 `composite_roots`/`HEAP_STATE`/`weak` ABA；E0215 重写；全卷待 [GC 三阶段验证](../../../plan/backlog/gc_redesign_validation_plan.md) |
| [04_arena.md](./04_arena.md)（**草案**，品牌推演已完成） | 显式 Arena 专卷（2026-10-24 六轮收敛）：`arena T` = **16B 运行期校验胖指针** `{ctrl, obj}`（离开 `IsView` 家族、自引用结构零标注合法）；控制块堆置 + 存活标志 + 域级借用计数；物理回收延迟到域拆解；品牌字段 8B 瘦存储（第六轮） | 静态生命期立法全部废止/降级为检查消除优化；第四轮三级溯源标注体系（L0 局部推导 / L1 签名级 `from` / L2 字段级锚定，标注必校验、虚假标注 = 编译错误、回退为安全默认）；记号 `arena T`（命名提案局部先行 🔬）；第五轮第 18/19 条已拍板（reset 移除、非空拥有字段同寿）；**第六轮第 20–26 条已拍板**：品牌参数采纳 = token 式类型染色 `BumpArena<'a>`（候选 C，附录 D.10；`<'a>` 品牌染色位受控例外）；F-01 每求值新鲜铸造 / F-02 写一次三件套 / F-03 参数品牌声明 / F-04 kill 点实例化溯源 / F-05 禁止部分解构；D.9 瘦指针采纳（品牌字段 8B 存储、加载展宽、边界 ABI 恒 16B、瘦元素容器禁离宿主 + `to_fat()` 逃生舱）——dry-run [`04_arena_brand_dry_run.md`](../tests/04_arena_brand_dry_run.md)"补规则后可拍板"落地；🔬 17 条待拍板（core/00 附录 B 第 3 条）；计划 [`next_memory_model_volumes_plan.md`](../../../plan/archive/next_memory_model_volumes_plan.md) |
| [07_stack_dynamic_alloc.md](./07_stack_dynamic_alloc.md)（**草案**，待评审推演） | 栈动态分配（原 local arena 蒸发）：`new stack [n]T { fill: v }` → `[]T` 栈视图，**零新类型构造器**；逃逸安全由 core/03 既有公理全覆盖 | 帧级 save/restore 织入、循环折叠；🔬 帧预算 / NeedsDrop 逐元素析构 / 定名 |
| [05_handle_and_runtime_borrow.md](./05_handle_and_runtime_borrow.md)（**草案**，推演已完成） | `handle T` 共享句柄（8B `{idx,gen}` + 池侧表 + 读写借用锁）+ `borrow T` 运行期借用 fallback | 固化方案 §7/§8 共 C1–C15 共 15 条落锤裁定；🔬 14 条待拍板（04 推演建议 + core/00 附录 B 第 4/8 条） |
| [08_diagnostics_registry.md](./08_diagnostics_registry.md) | **诊断码注册表**（MVP 与 vNext 共用的单一真值源）：编译期码号 / 全名 / 状态 / 定义处、变体名与退役名、运行期 panic 名 | 审计 🟠-1 关闭；`diag-sync` 生成、`diag-check` 校验规范与编译器引用 |
| [06_domain_boundary.md](./06_domain_boundary.md)（**草案**，待评审推演） | Part A 跨域迁移通道（`heap T` ↔ `gc T` 显式搬迁 API，**全节候选提案**）；Part B 外来内存域 `raw T` 细则骨架 | Part A 无既有裁定全 🔬；Part B 固化 core/00 §4.1 铁律 4；🔬 12 条（core/00 附录 B 第 1/5 条） |
| [09_attributes_registry.md](./09_attributes_registry.md) | **属性登记表**（MVP 与 vNext 共用的单一真值源）：属性名 / 状态 / 附着位置 / 参数 / 定义处 | 2026-10-25 文法缺口提案 G4 新立；`attr-sync` / `attr-check` 校验 |

## 与 MVP 规范的关系

- 本目录各卷引用 MVP 公理层条文（[`../mvp/specs/core/`](../../mvp/specs/core/)）而不复制；
- 凡与 MVP 已裁定事项冲突的旧设计，以 MVP 裁定为准重写并加脚注；
- 卷间概念依赖：00（语法）为各卷载体；01（trait）是 02（`Send`/`SyncContext`）与 03（`GcTrace`/`root_rc` 特征约束）的概念上游；03（GC）的 dry-run 是 02 §1 帧根/取消语义的前置。
