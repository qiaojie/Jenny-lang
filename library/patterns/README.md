# `Spindle Patterns` —— 官方 `@spin` 领域 DSL 模板库 (`library/patterns/`)

本目录存放用于实现 **10x ~ 50x 业务代码与 Token 压缩** 的官方 `@spin` 编译期代码生成模板库（参见 [模块六规范](../../docs/design/specs/06_spin_metaprogramming.md)）：

* **[`fsm/state_machine.jnp`](./fsm/state_machine.jnp)**：`@spin fsm::state_machine` 声明式有限状态机生成模板
* **[`codec/binary.jnp`](./codec/binary.jnp)**：`@apply(codec::binary)` 零拷贝二进制协议与序列化生成模板
* **[`crud/service.jnp`](./crud/service.jnp)**：`@apply(crud::service)` 带缓存、审计序列与配额守卫的数据访问层生成模板
