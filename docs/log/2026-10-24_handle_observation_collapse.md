# 开发日志 2026-10-24：Handle 内建空值与观测规范化

> 计划：[`../plan/archive/handle_observation_collapse_plan.md`](../plan/archive/handle_observation_collapse_plan.md)
> 验收：[`../tests/2026-10-24_handle_observation_collapse_spec_check.md`](../tests/archive/2026-10-24_handle_observation_collapse_spec_check.md)

## 背景与拍板

用户确认：失效 `Handle<T>` 对外应与 null 等价，调用方不应区分“从未有值”和“gen 校验后发现失效”。为支持只读接收者上的规范化，运行时可在内建受控原语内部写回当前槽位，但不要求 `get(mut self)`，也不向用户暴露 `unsafe`。

本轮将结论固化为 next/05 C15：Handle 内建 null（`idx = -1`），失效值只是未规范化中间态；观测时发现 gen 失配即写回 null。普通副本独立规范化，不增加共享间接层，也不承诺同步所有副本。

## 实施记录

1. **next/05**：C2/C5 增加内建空值与内部可变性；§1 定义观测等价、逐槽位写回、临时槽位和优化器义务；§2 统一 null/失效的 get 与 release 行为；原 A-6 可空编码待拍板项转为已解决登记。
2. **core/00**：表示矩阵、动态借用轨道、空位表同步 C15；“不带 `?` 强制非空”增加 Handle 内建可空例外。
3. **命名提案**：`Handle<T>` 只映射为 `handle T`，删除 `handle? T = Option<handle T>`；`handle T?` 保留为 pointee 可空的正交含义。明确这些空值语义由 C15 独立拍板，不是命名提案引入。
4. **保持不变**：8B 布局、`TrivialCopy`、无 RC、`!Send`、显式 release、gen 检测与读写借用锁均不变；不重写历史 dry-run。

## 规范摩擦与处理

- `TrivialCopy` 容易被误读为“原始位模式永不可变”。现明确它只规定按位复制能力，Handle 是受控内部可变性特例；编译器不得将其位模式放入只读内存或常量折叠。
- 强制写回若推广到所有副本会要求额外共享状态和同步成本。现只写回当前观测槽位，以“所有副本观测结果一致”替代“所有副本位模式同步”。
- 若让 `release(null)` 静默成功，会吞掉重复释放诊断。现规定 null 与失效句柄 release 同 panic，与 get 的正常空结果分流。
- 附录原称“本卷不拍板任何一项”，与新增 C15 冲突；已改为表中条目保持待拍板，A-6 单独登记解决。

## 校验

`git diff --check` 通过；本轮四份文档 33 个相对链接全部存在；现行 MVP/next 规范无“Handle 恒非空”残留，命名提案无旧 `handle? T` Option 映射。

本轮没有编译器或运行时代码变更，未运行编译器测试；验收结论仅限规范一致性。后续实现须将 H-01～H-13 转为可执行正反例。
