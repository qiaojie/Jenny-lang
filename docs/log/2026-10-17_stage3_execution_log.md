# Stage 3 (`Jenny-Spin v0.4`) 开发与实证执行日志

> **日期**：2026-10-17  
> **关联计划**：[`docs/plan/stage3_jenny_spin_plan.md`](../plan/archive/stage3_jenny_spin_plan.md)  
> **关联验收报告**：[`docs/tests/archive/stage3_acceptance_criteria.md`](../tests/archive/stage3_acceptance_criteria.md)

---

## Step 1: 启动 Stage 3 (`Jenny-Spin v0.4`) 规划与架构对齐
- 检视 [`docs/design/specs/04_traits_and_generics.md`](../design/specs/04_traits_and_generics.md) 与 [`docs/design/specs/06_spin_metaprogramming.md`](../design/specs/06_spin_metaprogramming.md)，锁定 Stage 3 四大核心交付模块：
  1. **零样板多态与组合委托 (`pub trait` / `delegate Trait to self.field` / `dyn Trait` 16 字节栈借用胖指针)**；
  2. **`@spin` 编译期白盒元编程与 `.spun/<module>.spun.jn` 落盘引擎**（支持 `@spin fsm::state_machine`、`@apply(codec::binary)`、`@apply(crud::service(...))` 与 `@spin if` 静态裁剪）；
  3. **`jenny --distill` 样板代码反向提炼器**；
  4. **`Spin-Bench-4`（`B18` ~ `B21`）基准套件与本地 Ollama (`qwen2.5-coder:3b`) 在线实测**。

---

## Step 2: 构建 `Spin-Bench-4`（`B18` ~ `B21`）三元组基准套件
- 在 [`benchmarks/stage3_spin/`](../../benchmarks/stage3_spin/) 下完成 4 组共 12 个对照文件（`.jni` 蓝图 + `.jn` 实现 + `.rs` Rust 基线）：
  1. **`B18_trait_delegate_decorator` (`trait_delegate`)**：定义 5 方法 `pub trait KvEngine`，`MemKvStore` 基础存储与 `AuditedKvDecorator` 审计装饰器（通过一行 `delegate KvEngine to self.inner` 自动转发 `capacity`、`checksum`、`reset_all`），并通过 `inspect_engine_digest(engine: dyn KvEngine)` 验证 16 字节零装箱动态多态分发。
  2. **`B19_spin_fsm_order` (`spin_fsm_order`)**：使用 `@spin fsm::state_machine(OrderMachine)` 6 行声明式状态转移表合成电商订单 6 状态 5 事件状态机。
  3. **`B20_spin_binary_codec` (`spin_binary_codec`)**：使用 `@apply(codec::binary)` 自动合成遥测报文头的构造、校验和计算、编解码与线长计算，并结合 `@spin if` 验证编译期条件分支裁剪。
  4. **`B21_spin_crud_service` (`spin_crud_service`)**：使用 `@apply(crud::service(table: "accounts", cache_ttl: 300, max_retries: 3))` 自动合成带配额校验、审计序号递增与缓存命中计数的账户 CRUD 服务层。

---

## Step 3: 升级 `jenny_flow.py` 至 `Jenny-Spin v0.4` 编译器与白盒展开器
- 在 [`compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py) 中实现：
  1. **`expand_stage3_spin_and_delegate`**：在编译前将 `delegate` 转发方法、`@spin fsm::state_machine`、`@apply(codec::binary)`、`@apply(crud::service)` 与 `@spin if` 展开为 100% 标准 Jenny v2.0 源码，并格式化落盘至 `.spun/<module>.spun.jn`；
  2. **16 字节 `dyn Trait` C11 VTable 代码生成**：生成 `JnVTable_<Trait>` 与 `typedef struct { void* data; const JnVTable_<Trait>* vtable; } JnDyn_<Trait>;`，通过 `_Static_assert(sizeof(JnDyn_KvEngine) == 16)` 强制编译期校验；
  3. **多结构体同名 Trait 方法消歧 (`var_types`)**：在 C99 转译器中追踪局部变量与参数的具体结构体类型，确保同一模块内 `MemKvStore.write_slot` 与 `AuditedKvDecorator.write_slot` 以及自动装箱传入 `dyn KvEngine` 时精准绑定各自的函数与 VTable；
  4. **Stage 3 静态元编程与委托安全检查器 (`validate_stage3_spin_and_traits`)**：
     - `E0305_SPIN_GC_IN_BINARY_CODEC`：拦截在 `@apply(codec::binary)` 二进制结构体中混入 `^T` 托管 GC 句柄；
     - `E0306_SPIN_MUTATE_EXISTING_FIELD`：拦截 `@spin` 篡改或删除宿主结构体已有字段（强制 Additive-Only 纯增量法则）；
     - `E0307_INVALID_DELEGATE_TARGET`：拦截 `delegate Trait to self.<field>` 指向不存在的字段；
     - `E0308_UNKNOWN_STRUCT_FIELD`：拦截 `impl` 方法中访问当前结构体不存在的 `self.<field>`。
  5. **`jenny --distill` 反向提炼器 (`distill_benchmark_dir`)**：自动扫描手写方法转发与声明式模式，输出压缩率统计。

---

## Step 4: 本地 Ollama (`qwen2.5-coder:3b`) 在线生成与自愈调优
- **初次评测摩擦点定位**：
  1. 3B 模型在面对已由 `@apply` / `@spin` 自动合成的结构体（如 `OrderMachine`、`AccountService`）时，若 `.jni` 中同时写有冗余的无函数体 `impl` 签名块，或模型在生成顶部业务函数后习惯性继续手写 `pub fn AccountService.new()` / `pub fn OrderMachine::can_fire(&self)`，会引发重复/残缺方法解析报错；
  2. 在 `B19` 的 `run_order_lifecycle` 中，3B 模型习惯对非可败构造函数 `OrderMachine.new(amount_cents)?` 附加 `?`，并对中间步骤重复使用 `val final_st = m.step(0)?` 与 `val final_st = m.step(3)?`。
- **编译器协同演进修复（Co-Design Fixes）**：
  1. **蓝图零冗余化**：在 `parse_jni_blueprint` 中为 `@apply(codec::binary)`、`@apply(crud::service)` 与 `@spin fsm::state_machine` 自动注册合成方法契约签名，移除 `B19`~`B21` `.jni` 中冗余的无体 `impl` 块（同时使 `Spin-Bench-4` 总 Token 压缩比从 `0.5582` 进一步优化至 **`0.4767`**）；
  2. **`strip_synthesized_struct_reimpls`**：对已由 `@apply` / `@spin` 100% 合成的结构体，自动忽略 LLM 在 `.jn` 中画蛇添足手写的 `impl Struct` 或 `pub fn Struct::method` 块；
  3. **可败调用 `?` 容错与同名局部变量重绑定**：当 `?` 作用于无错误返回值的构造函数时自动降级为普通调用；同一函数内多次 `val final_st = ...` 自动复用已声明局部变量。
- **复测结果**：`qwen2.5-coder:3b` 在 `Spin-Bench-4`（`B18` ~ `B21`）上实现 **`Pass@1 = 75.0% (3/4)`**、**`Heal@2 = 100.0% (4/4)`**！

---

## Step 5: 全量 21 基准回归与准出归档
- 运行 `python compiler/jenny-flow/jenny_flow.py --mutate`：全量 `21/21` 模块（`41/41` `@example` 沙箱测试）100% 编译运行通过；Stage 1 (`2/2`)、Stage 2 (`5/5`)、Stage 3 (`3/3`) 共 `10/10` 变异测试 100% 拦截。
- 运行 `python benchmarks/eval/measure_tokens.py`：产出全量 21 模块与 Stage 3 分项 Token 经济学报告，归档至 [`docs/tests/archive/stage3_acceptance_criteria.md`](../tests/archive/stage3_acceptance_criteria.md)。
