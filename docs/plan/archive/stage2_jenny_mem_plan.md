# Stage 2 (`Jenny-Mem v0.3`) 实施计划：双轨堆内存、三态所有权检查器与 `Mem-Bench-5` 实证对比

> **状态**：已完成 (`Completed ✅`)  
> **创建日期**：2026-10-17  
> **所属阶段**：Stage 2 (`Jenny-Mem v0.3`) & Phase 2 (`PL-LLM Track` 内存模型实证)  
> **前置基线**：
> * [《Stage 1 准出验收报告》](../../tests/archive/stage1_acceptance_criteria.md)
> * [《Phase 1 本地大模型评测报告》](../../tests/archive/phase1_local_llm_eval_report.md)
> * [《对象生命期与内存管理：AI 跨语言开发痛点、实证研究与 Stage 2 对比基线》](../../design/对象生命期管理_AI跨语言痛点与实证基线.md)
> **参考规范**：
> * [《模块一：AI 原生双轨内存与参数意图模型 (v2.0)》](../design/specs/01_memory_and_ownership.md)
> * [《模块五：三层渐进式错误截断与静态副作用契约系统》](../design/specs/05_errors_and_effects.md)

---

## 1. Stage 2 核心目标 (Objectives)

Stage 2 (`Jenny-Mem v0.3`) 的核心使命是在不引入任何 `&T` / `&mut T` 引用符号与 `<'a>` 生命周期标注的前提下，实现 **“C/Rust 级确定性零泄漏内存控制 + Go 级复杂图结构丝滑生成”** 的双轨内存模型，并在 5 道经典的“借用检查器噩梦”基准题（`Mem-Bench-5`：`B13` ~ `B17`）上完成与 Safe Rust、C/C++、Go 的全方位量化实证对比。

```mermaid
flowchart TB
    subgraph Compiler["compiler/jenny-flow (升级至 v0.3 Jenny-Mem)"]
        C1["M2.1 三态所有权与混叠检查器<br/>• E0201_USE_AFTER_OWN<br/>• E0202_CONFLICTING_MUT_BORROW<br/>• drop(own self) 自动织入"]
        C2["M2.2 双轨堆运行时与视图防逃逸<br/>• *T 独占堆 + 零泄漏计数器<br/>• *in(arena) O(1) 区域池<br/>• ^T 托管共享句柄 (双向链表/图)<br/>• E0203_VIEW_STRUCT_ESCAPE"]
        C3["M2.3 静态副作用能力契约<br/>• effects [AllocGC, IO, Unsafe]<br/>• E0204_UNDECLARED_EFFECT"]
    end

    subgraph Benchmarks["benchmarks/stage2_mem (Mem-Bench-5: B13 ~ B17)"]
        B13["B13_pcm_frame_pipeline<br/>(*T 独占堆 + own 转移 + 异常路径零泄漏)"]
        B14["B14_zero_copy_http_view<br/>(免 'a 自动栈绑定切片视图 + 防逃逸)"]
        B15["B15_arena_ast_builder<br/>(*in(arena) 语法树区域池 O(1) 释放)"]
        B16["B16_lru_doubly_linked<br/>(^T 双向链表 LRU 节点 vs Rust Rc<RefCell>)"]
        B17["B17_struct_field_split_mut<br/>(读写组合调用免 E0502 借用死锁)"]
    end

    subgraph Eval["多维实证与本地模型盲测"]
        E1["Token 经济学对比 (TCR / ECC vs Idiomatic Safe Rust)"]
        E2["内存安全静态拦截率 (E0201 ~ E0204 100% 拦截)"]
        E3["本地 Ollama qwen2.5-coder:3b 盲写生成与 --ai-json 自愈"]
    end

    Compiler --> Benchmarks --> Eval
```

---

## 2. 特性范围与模块拆分 (In-Scope Milestones)

### M2.1：三态参数与移动语义静态检查器 (`x: T` / `mut x: T` / `own x: T`)
1. **默认只读借用（`x: T`, `self`）**：
   * 传参不转移所有权，调用后实参在调用方作用域内 100% 保持有效（彻底消灭 Rust `E0382` 隐式 Move 报错）；
   * 函数体内严禁修改只读参数字段（由 `E0106_READONLY_PARAM_MUTATION` 拦截）。
2. **显式所有权移交与消耗追踪（`own x: T`, `own self`）**：
   * 当变量通过 `own` 实参（如 `consume_frame(own frame)`）或调用 `own self` 方法被移交后，编译器将其标记为 `moved_vars`；
   * 若后续语句再次读取或使用已移交的变量，立即抛出结构化诊断 **`E0201_USE_AFTER_OWN`**，并在 `suggested_replacement` 中提示移除后续访问或改为只读借用。
3. **同表达式可变借用混叠拦截（`mut x: T`）**：
   * 若同一函数调用中将同一变量既作为 `mut` 参数又作为另一参数传入（如 `merge_into(mut buf, buf)`），抛出 **`E0202_CONFLICTING_MUT_BORROW`**；
   * 支持 `obj.mutate(obj.readonly_query())` 的两阶段求值展开（先求值只读内层调用，再执行外层 `mut self` 修改），彻底消除 Rust `vec.push(vec.len())` 式的 `E0502` 假阳性借用死锁。
4. **作用域末与提前返回自动 RAII 析构（`drop` Weaving）**：
   * 对本作用域内分配且未被 `own` 移交或返回的 `*T` 独占堆对象，在函数正常 `return` 及所有 `?` / `raise` 错误提前退出路径上自动织入释放调用，保证 **100% 零内存泄漏**。

### M2.2：双轨堆内存原语 (`*T` / `*in(arena)` / `^T`) 与自动视图防逃逸
1. **原生独占堆 `*T` (`jenny_rt.h`)**：
   * 支持 `*StructName { ... }` 独占堆分配与字段解引用访问；
   * 在 C11 运行时中内置活跃块计数器 `jn_native_active_count()`，供 `@example` 沙箱测试断言任何正常/异常路径结束后活跃堆块数严格归零（零泄漏铁证）。
2. **区域线性内存池 `*in(arena) T` (`Arena`)**：
   * 内置 `Arena` 类型（`Arena.new(capacity)`、`arena.used_bytes()`、`arena.reset()`）与 `*in(arena) StructName { ... }` 语法，在 64KB 连续栈/堆块上实现 O(1) 指针碰撞分配，作用域结束自动整体回收。
3. **托管共享句柄 `^T`（支持双向链表与有环图）**：
   * 支持 `^StructName { ... }` 托管堆分配与可空句柄 `^StructName?`，无需 `Rc<RefCell<T>>` 或 `Weak<T>` 即可直接读写 `node.prev` / `node.next`；
   * 运行时通过托管句柄池（Managed Region Pool）统一追踪并在调查周期回收。
4. **隐式栈绑定视图自动防逃逸检查（`E0203_VIEW_STRUCT_ESCAPE`）**：
   * 编译器自动扫描所有包含 `str` 或 `[]T` 字段的 `struct`，将其标记为 `is_stack_view = True`（无需程序员手写 `view struct` 或 `<'a>`）；
   * 静态拦截任何将栈视图结构体装箱至堆（`*ViewStruct` 或 `^ViewStruct`）或从函数返回指向局部栈数组的切片视图的行为，抛出 **`E0203_VIEW_STRUCT_ESCAPE`**。

### M2.3：静态副作用能力契约 (`effects [AllocGC, IO, Unsafe]`)
1. 支持在函数签名后声明 `effects [AllocGC]`（或组合多个副作用）；
2. 若未声明 `effects [AllocGC]` 的函数直接分配 `^T` 托管对象，或调用了带有 `effects [AllocGC]` 的下游函数，编译器静态抛出 **`E0204_UNDECLARED_EFFECT`**，确保纯函数与实时系统路径 100% 免受 GC 干扰。

### M2.4：`Mem-Bench-5` (`B13` ~ `B17`) 基准建设与多维实证
在 `benchmarks/stage2_mem/` 下创建 5 个完整模块（每个模块含 `.jni` 蓝图、`.jn` 实现、以及等价的 Safe Idiomatic Rust `.rs` 对照实现）：
1. **`B13_pcm_frame_pipeline`**：`*PcmFrame` 独占堆分配、只读峰值计算 (`self`)、原地增益放大 (`mut self`)、`own` 消费归档，以及 `?` 异常提前返回路径的自动 RAII 零泄漏验证。
2. **`B14_zero_copy_http_view`**：零拷贝 HTTP 报文头与请求行切片视图（含多个 `str` 字段），跨多层纯函数解析检验，验证零 `<'a>` 生命周期传染与 `E0203` 视图防逃逸。
3. **`B15_arena_ast_builder`**：基于 `*in(arena) AstNode` 的算术表达式树高速构建与递归求值，验证 O(1) 区域批量内存管理。
4. **`B16_lru_doubly_linked`**：基于 `^LruNode` 双向指针与 `effects [AllocGC]` 的 LRU 缓存节点操作（头部插入、节点摘除、容量不变量），正面对比 Rust `Rc<RefCell<Node>>` 的 Token 膨胀。
5. **`B17_struct_field_split_mut`**：状态机控制器在同语句中组合调用只读步长查询与 `mut self` 状态推进（`ctrl.apply_delta(ctrl.compute_dynamic_step())`），对比 Rust `E0502` 借用冲突。

---

## 3. 准出验收标准 (Gate Criteria)

| 指标维度 | 准出红线 (Gate Criteria) | 验证方式 |
| :--- | :--- | :--- |
| **1. `Mem-Bench-5` 编译与契约测试** | `B13` ~ `B17` 全部 `@example` 100% 编译通过且运行零泄漏（连同 `B01`~`B12` 全集 **17 个模块** 100% 通过） | `compiler/jenny-flow/jenny_flow.py` |
| **2. 内存与副作用静态拦截率** | `E0201` (Use-After-Own)、`E0202` (可变混叠)、`E0203` (视图逃逸)、`E0204` (未声明 `AllocGC` 副作用) 静态拦截率 **`100%` (`4/4`)** | 静态负向测试集 (`--mutate`) |
| **3. Token 压缩比 (`TCR`) vs Safe Rust** | `Mem-Bench-5` 总体 `TCR <= 0.70`（其中双向链表 `B16` 相比 Safe Rust `Rc<RefCell>` 达到 **`TCR <= 0.50`**，节省 50%+ Token） | `benchmarks/eval/measure_tokens.py` |
| **4. 本地 Ollama `qwen2.5-coder:3b` 盲测** | 在 `Mem-Bench-5` 上执行真实盲写生成与 `--ai-json` 自愈，`Heal@2 >= 80%`，且零 `<'a>` / `Rc<RefCell>` 幻觉 | `benchmarks/eval/llm_eval_harness.py` |
| **5. 跨语言对比基线回填** | 将 `Mem-Bench-5` 实测数据完整回填至 [`docs/design/对象生命期管理_AI跨语言痛点与实证基线.md`](../../design/对象生命期管理_AI跨语言痛点与实证基线.md) 第 6 节 | 文档闭环检查 |
