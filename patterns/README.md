# `Spindle Patterns` —— 官方 `@spin` 领域 DSL 模板库 (`patterns/`)

本目录存放用于实现 **10x ~ 50x 业务代码与 Token 压缩** 的官方 `@spin` 编译期代码生成模板库（参见 [模块六规范](file:///f:/projects/jenny/docs/design/specs/06_spin_metaprogramming.md)）：

* **`fsm/`**：`@spin fsm::state_machine` 声明式有限状态机生成模板
* **`codec/`**：`@apply(codec::binary)` 零拷贝二进制协议与序列化生成模板
* **`crud/`**：`@apply(crud::service)` 带缓存、指数退避重试与监控指标的数据访问层生成模板
