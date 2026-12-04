# vNext 层规范四卷补全计划

> **状态**：v0.1（2026-10-21 创建）
> **输入依据**：
> - 用户裁定（2026-10-21 对话）："我想继续补充规范：语法和控制流，Traits, Generics & Container Adaptation, 协程和线程模型，gc"
> - [MVP 计划](./mvp_minimal_verifiable_plan.md) §2.1 誊写纪律、§3.2 deferred 清单
> - v2.0 归档规范与全部推演/评审报告（[`docs/design/archive/v2.0/`](../../design/archive/v2.0/)）
> - [GC 重设计三阶段验证计划](../backlog/gc_redesign_validation_plan.md)

---

## 1. 定位与边界

**MVP 边界不动**。MVP 计划 §2.1 明确规定"MVP 外特性不进入 `mvp/specs/` 正文，防范围蠕动"。本计划补全的四个领域全部属于 deferred 清单（`dyn Trait`/字典传递泛型/`async`/Fiber/GC 等）或超出 MVP 子集的完整语法，因此：

- 四卷以 **vNext 层规范**（deferred 特性回归时的目标文本）形式撰写，落盘于 **`docs/design/next/specs/`**，与 `mvp/specs/` 平级、互不污染；
- vNext 卷是**评审与纸面推演的对象**，不是实现依据——MVP 准出前编译器不实现其中任何特性；
- 每卷页首标注：层级（vNext 候选，内部仍按 L0/L1/L2 分节）、验证状态（誊写来源 / 已按哪些 PATCH 改写 / 待推演项）、旧卷出处映射、回归前置条件。

## 2. 誊写纪律（沿用 MVP §2.1，加严两条）

1. GAP 清单内段落**禁止原样搬运**，必须按对应 PATCH 修复后重写；L2 措辞（"100% / 零开销 / <1ms"）一律降级为"目标值（待实测）"；
2. 与 MVP 已裁定事项冲突的旧设计，**以 MVP 裁定为准重写**，并在改写处用脚注标明"原设计 / 改写理由"——禁止静默拼接两套语义；
3. 四卷引用 MVP 公理层时，直接相对链接到 `../../mvp/specs/core/`，不复制其条文；
4. 仓库内 `.md` 链接一律相对路径（AGENTS.md §4.4）。

## 3. 四卷范围与选材

| 卷 | 目标文件 | 主要选材 | 核心改写点 |
| :--- | :--- | :--- | :--- |
| **00 语法与控制流（完整版）** | `next/specs/00_syntax_and_control_flow.md` | 旧 03 卷 + [02_03 推演报告](../../design/archive/v2.0/tests/02_03_types_and_control_flow_dry_run.md) | MVP surface/01 只覆盖 MVP 子集；本卷补全完整 EBNF、运算符优先级全表、完整表达式体系；GAP 清单内段落按 PATCH 重写 |
| **01 Traits / Generics / 容器适配** | `next/specs/01_traits_and_generics.md` | 旧 04 卷 + [S2 推演报告](../../design/archive/v2.0/tests/04_05_traits_errors_effects_dry_run.md) | ① 全卷删 `effects [...]` 签名子句，里氏"副作用子集律"改写为**推导集子集律**（跨模块靠编译产物元数据，F2 裁定）；② S2-PATCH-1：`^v` 只许擦除为 `^dyn Trait`；③ S2-PATCH-3：`^dyn` 16B `{data_ptr, vtable}` 在全裸指针 ABI 下成立；④ S2-PATCH-4：向下转型绑定=借用绑定，引用 [MVP core/02 §4.6](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)；⑤ S2-PATCH-5/9：删 `Mutate`、五特征表对齐 MVP、`#if`→`@spin if`、`Array`→`Vec`、`usize`→`i64`；⑥ S2-PATCH-6：字典传递 `JnTypeDict` 八元组 + 双模式逐指令等价不变式 |
| **02 协程与线程模型** | `next/specs/02_concurrency_and_fiber.md` | 旧 07 卷 + [07 推演报告](../../design/archive/v2.0/tests/07_concurrency_and_fiber_dry_run.md) | ① 删 `Async` effect 标签，异步性由函数种类承载；② Sync 三层诊断架构：编译期持锁分析（诊断提示挂起点/死锁点）→ DeterministicSim → 运行期等待图；③ `mask [Sync]`；④ E0704 跨域错误条款；⑤ 免 Pin 状态机降级；⑥ `Send`/`Sync` 域边界保持静态硬保证（MVP Q2 裁定，不下沉） |
| **03 GC 与托管堆** | `next/specs/03_gc_and_managed_heap.md` | [GC 重设计验证计划](../backlog/gc_redesign_validation_plan.md) + 旧 16 卷 + 其两轮评审 | ① 按"非移动 mark-sweep + 全 8B 裸指针 + 影子帧根枚举 + 对象头 root_rc"语义骨架撰写；② 全卷标"待阶段 1 dry-run + 阶段 2 原型实测"，不阻塞 MVP；③ E0215 重写：删移动条款、保留多别名绕过冻结条款；④ 与 Immix 旧设计的差异逐项列表 |

## 4. 顺序与依赖

概念依赖：卷 01（trait 体系）是卷 02（`Send`/`SyncContext` 的 trait 化表述）与卷 03（`trace`/`root_rc` 的特征约束）的概念上游。执行上四卷并行起草、统一复审，交叉引用一律按目标路径书写。

## 5. 交付物与验收

1. `docs/design/next/specs/` 四卷 + `README.md` 索引（同 MVP 索引格式）；
2. 每卷完成后：开发日志新节（[`docs/log/2026-10-21_m0_spec_freeze_execution_log.md`](../../log/2026-10-21_m0_spec_freeze_execution_log.md)）、MEMORY.md 条目、单独 commit；
3. 验收口径：四卷内部无自相矛盾；与 MVP 裁定零冲突（逐条对照本计划 §3 改写点核验）；GAP 溯源可查证（每个改写处能指出对应 PATCH 编号）。

## 6. 显式不做

- 不改动 `mvp/specs/` 任何文件；不更新 MVP 计划 §3.2 deferred 清单；
- 不做四卷的纸面推演（推演是下一轮任务，产出落 `docs/design/next/tests/`）；
- 不启动 GC 阶段 1 dry-run（用户已明确"先不排"）。
