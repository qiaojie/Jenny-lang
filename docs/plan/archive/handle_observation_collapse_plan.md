# Handle 内建空值与观测规范化修订计划

> **日期**：2026-10-24
> **状态**：用户已拍板语义方向，执行规范修订
> **目标文本**：[`../design/next/specs/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`../design/mvp/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md)

## 1. 目标

将 `Handle<T>` 从“恒非空、陈旧态可持续存在”修订为“内建空值、失效与空值观测等价”，同时保留 8B、`TrivialCopy`、`val` 可绑定、`!Send` 与 gen 安全检测。

## 2. 已拍板规则

1. `Handle<T>` 内建 null，使用 `idx = -1` 空位；不再另设 `Handle<T>?` 作为句柄空值形式。
2. 空句柄或 gen 失配句柄的 `get()` / `get_mut()` 均返回 null。
3. 观测发现 gen 失配时，当前句柄规范化为 null；允许运行时对当前槽位执行内部写回。
4. 写回是 Handle 特有的内建内部可变性，不向用户暴露 `unsafe`，不要求 `get(mut self)`，不改变 `val` 的绑定语义。
5. 副本独立规范化，不承诺同步所有副本；所有副本的观测结果必须一致。
6. `release()` 对空句柄与 gen 失配句柄采用同一 panic 诊断，保留重复释放检测。
7. 空值初始化显式写 `= null`，不引入无初始化声明。

## 3. 实施范围

- next/05：C2/C5、§1 表示与空值、§2 release/get、观测操作清单、编译器/优化器义务、附录 A-6 解决登记；
- core/00：§3.2 表示矩阵、§6 动态借用定位、§8 空位表与非空铁律；
- 命名提案：删除 `handle? T` 映射，记录内建空值；
- 日志、MEMORY、规范一致性测试归档。

## 4. 明确不做

- 不改变 `TrivialCopy`、8B 布局、无 RC、`!Send`；
- 不为所有副本增加共享间接层；
- 不暴露用户级 `unsafe`，不推广为普通类型的内部可变性；
- 不重写既有 dry-run 历史报告；
- 不在本次裁定 Handle 作为哈希键的额外规则。

## 5. 验收

- 全库现行规范不再同时声称“Handle 恒非空”；
- 空值、失效值、各副本的观测语义一致；
- `release()` 空值与陈旧值诊断一致；
- 命名提案不再包含 `handle? T`；
- 相对链接、`git diff --check` 通过；
- 无编译器实现变更，不声称运行期实测已完成。
