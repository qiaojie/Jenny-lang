# Stage 3 (`Jenny-Spin v0.4`) 实施计划：`Trait`/`delegate` 零样板多态、`@spin` 白盒元编程与 `Spin-Bench-4` 极限压缩实证

> **状态**：已完成 (`Completed / Gate Passed`)  
> **创建日期**：2026-10-17  
> **所属阶段**：Stage 3 (`Jenny-Spin v0.4`) & Phase 3 (`PL-LLM Track` 声明式元编程与 `10x+` Token 压缩实证)  
> **前置基线**：
> * [《Stage 2 准出验收报告》](../../tests/archive/stage2_acceptance_criteria.md)
> * [《对象生命期与内存管理：AI 跨语言开发痛点、实证研究与 Stage 2 对比基线》](../../design/对象生命期管理_AI跨语言痛点与实证基线.md)
> **参考规范**：
> * [《模块四：Trait 契约、泛型系统与容器适配》](../design/specs/04_traits_and_generics.md)
> * [《模块六：`@spin` 编译期白盒元编程》](../design/specs/06_spin_metaprogramming.md)

---

## 1. 阶段核心目标 (Stage 3 Objectives)

Stage 0 ~ Stage 2 已经验证了 Jenny 在基础语法、三层错误截断（`TCR = 0.5288`）和双轨内存生命期（`Mem-Bench-5 TCR = 0.6597`，`.jn` 实现层节省 `74.49%` Token）上的优势。
**Stage 3 (`Jenny-Spin v0.4`)** 的核心使命是攻克大模型在大型工程中的**“样板代码膨胀与黑盒宏幻觉”**痛点：
1. **零样板多态与组合委托 (`trait` + `delegate` + `dyn Trait`)**：用一行 `delegate Trait to self.field` 消灭装饰器/适配器模式中成百上千行的无脑转发方法；用 `dyn Trait` 16 字节栈借用胖指针实现零装箱动态多态；为纯数据 `struct` 自动合成结构化相等比较与哈希。
2. **`@spin` 编译期白盒纺纱机与 `.spun/` 落盘**：实现内置确定性编译期展开器（Meta-VM），支持声明式状态机 `@spin fsm::state_machine`、参数化 `@apply(codec::binary)`、`@apply(crud::service(...))` 与 `@spin if` 静态裁剪；所有生成代码 100% 格式化落盘至 `.spun/<module>.spun.jn`，彻底告别 Rust 过程宏/声明宏的“黑盒报错不可调试”顽疾。
3. **10x ~ 30x 极限 Token 压缩与 `jenny distill` 反向提炼**：在状态机、二进制协议编解码与 CRUD 服务任务上，实现 `.jn` 实现层相比手写 Rust **`10x ~ 25x` 的极限 Token 压缩（`TCR_impl <= 0.10`）**，并提供 `jenny --distill` 工具自动识别手写样板代码并提炼为 `@spin` / `delegate` 声明。

---

## 2. 模块与里程碑拆解 (Milestones & Deliverables)

### M3.1：零样板多态与组合委托引擎 (`trait` / `delegate` / `dyn Trait` / 自动合成 `==`)
* **文件**：[`compiler/jenny-flow/jenny_flow.py`](../../../compiler/archive/python/jenny-flow/jenny_flow.py)、[`compiler/jenny-flow/jenny_rt.h`](../../../compiler/archive/python/jenny-flow/jenny_rt.h)
* **特性清单**：
  1. 解析 `.jni` 中的 `pub trait <TraitName> { fn ... }` 接口契约与 `struct` 内部的 `delegate <TraitName> to self.<field>` 声明；
  2. 自动为外层结构体生成未显式覆写的 `Trait` 转发方法，并写入 `.spun/<module>.spun.jn`；
  3. 支持 `dyn <TraitName>` 16 字节栈借用胖指针（`{ void* data; const VTable* vtable; }`），支持把具体结构体零堆分配传入 `dyn Trait` 参数；
  4. 支持纯数据 `struct` 自动合成按字段 `==` / `!=` 与 `.hash()`，以及 `@operator("+")` / `@operator("*")` 运算符绑定。

### M3.2：`@spin` 编译期白盒元编程与首批 3 大官方纱锭模板 (`Spindle Patterns`)
* **文件**：[`compiler/jenny-flow/jenny_flow.py`](../../../compiler/archive/python/jenny-flow/jenny_flow.py)
* **三大官方标准模板 (`patterns::{fsm, codec, crud}`)**：
  1. **`@spin fsm::state_machine(<StructName>) { ... }`**：解析 `FromState --[Event]---> ToState guard (cond)` 声明式转移表，自动生成状态转移执行器、合法性检查与转移计数方法，白盒落盘至 `.spun/<module>.spun.jn`；
  2. **`@apply(codec::binary)`**：反射目标 `struct` 的全部字段，自动生成零拷贝字节流编码、解码、线长计算与校验和摘要方法；同时执行编译期架构审计（**`E0305_SPIN_GC_IN_BINARY_CODEC`**：严禁在二进制协议结构体中包含 `^T` 托管句柄）；
  3. **`@apply(crud::service(table: "...", cache_ttl: ..., max_retries: ...))`**：为领域模型自动生成带本地缓存命中、指数退避重试与审计计数的服务层方法；
  4. **`@spin if <cond> { ... }` & 纯增量追加检查（`E0306_SPIN_MUTATE_EXISTING_FIELD`）**：支持编译期静态分支裁剪，并强制校验 `@spin` 绝不篡改或删除原结构体已声明字段。

### M3.3：`jenny --distill` 样板代码反向提炼器
* **功能**：扫描手写 `.jn` 文件中的重复转发方法、手写状态机 `match/if` 分支或手写字段级编解码代码，自动输出对应的 `delegate` 或 `@spin` 提炼建议及 Token 压缩率报告。

### M3.4：`Spin-Bench-4` (`B18` ~ `B21`) 基准套件与本地 Ollama (`qwen2.5-coder:3b`) 实测
* **目录**：`benchmarks/stage3_spin/`
  * **`B18_trait_delegate_decorator`**：6 方法 `KvEngine` Trait + `delegate KvEngine to self.inner` 缓存/计量装饰器 + `dyn KvEngine` 多态调用；
  * **`B19_spin_fsm_order`**：`@spin fsm::state_machine(OrderMachine)` 电商订单 6 状态 6 事件声明式状态机；
  * **`B20_spin_binary_codec`**：`@apply(codec::binary)` 遥测报文编解码与校验 + `@spin if` 平台裁剪；
  * **`B21_spin_crud_service`**：`@apply(crud::service(...))` 账户数据访问服务（含缓存命中、重试与契约校验）。

---

## 3. Stage 3 量化准出门禁 (Gate Criteria)

| 编号 | 准出指标 | 目标阈值 | 验证方式 |
| :--- | :--- | :--- | :--- |
| **G3-1** | 全量 21 个基准模块（`B01` ~ `B21`）编译与 `@example` 沙箱测试通过率 | `100%` | `python compiler/jenny-flow/jenny_flow.py --mutate` |
| **G3-2** | `.spun/<module>.spun.jn` 白盒落盘生成率与可读编译通过率 | `100% (4/4 模块)` | 检查 `.spun/*.spun.jn` 产物与 C11 编译结果 |
| **G3-3** | `@spin` 声明式模块（`B19`~`B21`）`.jn` 实现层相比手写 Rust 的 Token 压缩比 | $\text{TCR}_{\text{impl}} \le 0.10$ (`>= 10.0x` 压缩) | `python benchmarks/eval/measure_tokens.py` |
| **G3-4** | Stage 3 静态元编程与委托变异拦截率（`E0305`, `E0306`, `E0307`） | `100% (3/3)` | `python compiler/jenny-flow/jenny_flow.py --mutate` |
| **G3-5** | 本地 Ollama (`qwen2.5-coder:3b`) 在 `Spin-Bench-4` (`B18`~`B21`) 上的 $\text{Heal}@2$ 通过率 | $\text{Heal}@2 \ge 80\%$ (目标 `100%`) | `llm_eval_harness.py --provider ollama` |
