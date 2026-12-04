# Handle 内建空值与观测规范化 · 规范一致性验收（2026-10-24）

> **对象**：[`../design/next/specs/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`../design/mvp/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md)、[`../plan/naming_unification_proposal.md`](../../plan/backlog/naming_unification_proposal.md)
> **依据**：[`../plan/archive/handle_observation_collapse_plan.md`](../../plan/archive/handle_observation_collapse_plan.md)
> **方式**：规范条文核销、跨文档检索、相对链接检查、`git diff --check`
> **边界**：本轮仅修改规范与命名提案，**没有 Handle 运行期实现，也没有执行运行期实测或编译器测试**。下表“通过”均指规范定义与交叉引用一致，不表示实现已验证。

## 1. 语义用例核销

| # | 纸面用例 | 规范预期 | 结果与落点 |
| :- | :--- | :--- | :--- |
| H-01 | `var h: Handle<Session> = null` | `idx = -1`，8B，无需 `Handle<T>?` | 通过；next/05 §1.1、core/00 §8 |
| H-02 | 对 null 调用 `get()` / `get_mut()` | 返回空 guard，不 panic | 通过；next/05 §2.3 |
| H-03 | release 后观测 gen 失配句柄 | 当前槽位规范化为 null，再返回空 guard | 通过；next/05 §1.2、§2.4 |
| H-04 | 同一失效句柄存在多个副本 | 各副本独立规范化；所有副本观测均为 null，不要求全局同步写回 | 通过；next/05 §1.2 第 4 条 |
| H-05 | 通过 `val` 只读绑定观测失效句柄 | 内建内部写回合法，不要求 `mut self`，不改变 `val` 语义 | 通过；next/05 §1.2 第 5 条、§2.3 |
| H-06 | 观测字段或临时句柄 | 命名位置具有可写地址；临时值物化隐藏槽位；结果不依赖写回时机 | 通过；next/05 §1.2 第 6–7 条 |
| H-07 | 普通拷贝、赋值、传参、存储 | 只搬运值，不强制立即规范化；后续观测仍须校验 gen | 通过；next/05 §1.2 第 1–2 条 |
| H-08 | 空值比较、可空窄化、调试输出 | 不暴露 null 与失效中间态差异；先规范化再观测 | 通过；next/05 §1.2 第 2 条 |
| H-09 | null 或失效句柄调用 `release()` | 同一 `HANDLE_STALE_RELEASE` 方向诊断；不静默返回 | 通过；next/05 §2.2、C15 |
| H-10 | 陈旧句柄二次 release | 与 null release 同诊断，保留重复释放检测 | 通过；next/05 §2.2、附录 A-3 |
| H-11 | `Handle<T>?` / 提案 `handle? T` | 不再作为句柄空值形式；`handle T?` 仅表示 pointee 为 `Option<T>` | 通过；next/05 附录 A-6、命名提案 §3/§5.3 |
| H-12 | 编译器优化只读 Handle | 不得放入只读内存、常量折叠原始位模式或假定多次读取位不变 | 通过；next/05 §1.2 第 6 条 |
| H-13 | 原有所有权与线程性质 | 8B、`TrivialCopy`、无 RC、`!Send` 均保持 | 通过；next/05 C2/C11、core/00 §3.2/§7 |

## 2. 跨文档一致性

- next/05 原附录 A-6 已从待拍板表移除，并登记为 C15 已解决；A-3 仅保留校验次序与诊断定名等待拍板内容。
- core/00 §3.2、§6、§8 已统一为内建 null 与观测规范化；“不带 `?` 强制非空”明确 Handle 例外。
- 命名提案不再把 `handle? T` 映射为 `Option<handle T>`，并明确空值语义来自 next/05 C15，而非命名迁移新造。
- 未修改 `archive/`、既有 dry-run 或历史日志中的旧记号与旧结论。

## 3. 机械检查

| 检查 | 实测结果 |
| :--- | :--- |
| `git diff --check` | 通过，退出码 0 |
| 四份本轮文档相对链接检查 | **33 个本地链接全部存在**，无本机绝对链接 |
| MVP 规范检索“Handle 恒非空” | 0 处 |
| next 规范检索旧恒非空断言 / 待拍板 A-6 表行 | 0 处；仅页首保留“取代原恒非空”的历史说明 |
| 命名提案检索旧 `handle? T` Option 映射、恒非空与可空句柄空位 | 0 处 |

## 4. 验收结论

**规范一致性验收通过。** C15 已在专卷、内存模型总纲和命名提案之间闭合，没有遗留相互矛盾的现行条文。

本轮不构成运行期正确性证明。后续实现 Handle 时，仍须把 H-01～H-13 转为编译器与运行期正反例，尤其覆盖只读绑定、字段、临时值、多副本、优化构建和重复 release。
