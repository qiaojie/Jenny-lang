# Stage 2 (`Jenny-Mem v0.3`) 开发与实证执行日志

> **日期**：2026-10-17
> **关联计划**：[`docs/plan/stage2_jenny_mem_plan.md`](../plan/archive/stage2_jenny_mem_plan.md)
> **关联验收报告**：[`docs/tests/archive/stage2_acceptance_criteria.md`](../tests/archive/stage2_acceptance_criteria.md)

---

## Step 1: 双轨内存 C11 运行时 (`jenny_rt.h`) 与静态借用检查器 (`jenny_flow.py`) 落地

1. **C11 双轨内存运行时扩展 ([`compiler/jenny-flow/jenny_rt.h`](../../compiler/archive/python/jenny-flow/jenny_rt.h))**：
   - **Track 1a (`*T` 独占堆盒)**：实现 `jn_box_alloc(size)` 与 `jn_box_free(ptr)`，维护全局活跃独占盒计数器 `_jn_active_native_boxes` 与累计分配计数器 `_jn_total_native_allocs`，并暴露契约内省原语 `active_native_boxes()` 与 `total_native_allocs()`，使 `.jni` 中的 `ensures active_native_boxes() == old(active_native_boxes())` 能够在契约沙箱中做 100% 确定性的零泄漏断言。
   - **Track 1b (`*in(arena) T` 区域池分配)**：实现 `JnArena`（`Arena.new(cap)`、`jn_arena_alloc`、`arena.alloc_count()`、`arena.used_bytes()`、`arena.reset()`、`arena.drop()`），提供 $O(1)$ 指针碰撞分配与批量一次性回收。
   - **Track 2 (`^T` 托管共享堆句柄)**：实现 `jn_gc_alloc(size)`、`active_gc_handles()` 与 `gc_collect_all()`，支持双向链表、图节点等环路互指结构。
2. **三态参数、自动栈视图与 `effects [AllocGC]` 静态检查器 ([`compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py))**：
   - **`E0201_USE_AFTER_OWN`**：跟踪每个函数体内局部 `*T` 变量在传入 `own` 形参后的线性消费状态；若消费后再次读取、传参或返回，立即生成带精确行号与修复建议的结构化 JSON 诊断。
   - **`E0106_READONLY_PARAM_MUTATION`**：检查所有默认只读借用参数（`x: T`、`self`），拦截任何 `param.field = ...` 或复合赋值篡改。
   - **`E0202_CONFLICTING_MUT_BORROW`**：检查同一调用表达式中对同一变量重复传递 `mut x` 导致的可变别名混叠。
   - **`E0203_VIEW_STRUCT_ESCAPE`**：自动将包含 `str` 或 `[]T` 字段的 `struct` 识别为 `is_stack_view = True`，无需手写 `view struct` 或 `<'a>`；一旦发现 `*ViewStruct` 或 `^ViewStruct` 堆装箱逃逸，立即报 `E0203`。
   - **`E0204_UNDECLARED_EFFECT`**：若函数体内分配 `^T` 托管共享对象，但 `.jni` 蓝图未声明 `effects [AllocGC]`，立即报 `E0204` 并给出 `suggested_replacement: "effects [AllocGC]"`。

---

## Step 2: `Mem-Bench-5` (`B13` ~ `B17`) 基准套件构建与编译摩擦点修复

1. **构建 5 个 Stage 2 基准模块（15 个文件：`.jni` + `.jn` + `.rs`）**：
   - [`benchmarks/stage2_mem/B13_pcm_frame_pipeline/`](../../benchmarks/stage2_mem/B13_pcm_frame_pipeline)：考察 `*PcmFrame` 独占堆分配、只读 `self.peak_energy()`、可变 `mut self.apply_gain()`、`own frame` 消费归档，以及 `?` / `raise` 异常分支自动 RAII 零泄漏。
   - [`benchmarks/stage2_mem/B14_zero_copy_http_view/`](../../benchmarks/stage2_mem/B14_zero_copy_http_view)：考察含 3 个 `str` 切片的 `HttpRequestView` 零拷贝栈视图路由与免 `<'a>` 传递。
   - [`benchmarks/stage2_mem/B15_arena_ast_builder/`](../../benchmarks/stage2_mem/B15_arena_ast_builder)：考察 `Arena.new` 与 `*in(arena) AstNode` 批量构建算术 AST 树及 `arena.drop()` $O(1)$ 释放。
   - [`benchmarks/stage2_mem/B16_lru_doubly_linked/`](../../benchmarks/stage2_mem/B16_lru_doubly_linked)：考察 `^LruNode` 双向链表节点 `prev`/`next` 环路互指与 `effects [AllocGC]` 能力追踪，正面对比 Rust `Rc<RefCell<LruNode>>` + `Weak`。
   - [`benchmarks/stage2_mem/B17_struct_field_split_mut/`](../../benchmarks/stage2_mem/B17_struct_field_split_mut)：考察 `self.apply_step(self.effective_delta(scale))` 嵌套可变+只读方法调用，验证无 Rust `E0502` 借用死锁。
2. **修复过程摩擦点 #1（跨方法契约字段更新识别）**：
   - **现象**：`B17` 的 `MotionController.tick_with_scale` 声明了 `ensures self.ticks == old(self.ticks) + 1`，其函数体通过调用 `self.apply_step(...)` 间接完成了 `self.ticks += 1`，最初触发了单函数级 `E0108_MISSING_ENSURES_FIELD_MUTATION` 误报。
   - **修复**：在 `jenny_flow.py` 的 `E0108` 检查中加入同结构体 `self.<callee>(...)` 过程间委托写字段识别，消除误报。

---

## Step 3: 本地 Ollama (`qwen2.5-coder:3b`) 实机评测与编译器契约反向捉虫

在本地 `qwen2.5-coder:3b` 上对 `Mem-Bench-5` (`B13` ~ `B17`) 进行盲写与自愈评测时，发现了 3 个极具价值的 PL-LLM 协同演进问题并当场闭环修复：

1. **发现 #1：契约沙箱当场捕获编译器局部 `*T` 返回值 RAII 误释放 Bug (`B13`)**：
   - **现象**：3B 模型在实现 `alloc_frame` 时写出了先把堆对象赋给局部变量再返回的写法：`val frame = *PcmFrame { ... }; return frame;`。契约沙箱在运行时立即抛出 `JENNY_CONTRACT_VIOLATION: ensures active_native_boxes() == old(active_native_boxes()) + 1`（退出码 `42`）！
   - **根因定位**：编译器尾声 `emit_exit_checks("result")` 检查 `for lbox in local_owned_boxes: if lbox != result_var: jn_box_free(lbox)`，当代码先绑定 `val frame` 再 `return frame` 时，`lbox` 名为 `"frame"` 而返回槽名为 `"result"`，导致编译器在返回前把即将移交给调用方的 `frame` 误释放了！
   - **修复**：在 `return <ret_expr>` 分支中，若 `ret_expr in local_owned_boxes`，立即将其从 `local_owned_boxes` 移除（所有权随返回值移交调用方），完美通过契约沙箱验证。
2. **发现 #2：3B 模型的 Rust `return Err(...)` 惯性与 `match` 表达式偏好 (`B14`, `B15`)**：
   - **现象**：3B 模型在 `B14` 首轮写出 `return Err(HttpViewError.EmptyHost)`，在 `B15` 写出 `match node.op_code { 0 => ..., 1 => ..., 2 => ... }`。
   - **修复**：扩展 `E0107_FORBIDDEN_RUST_OPTION_RESULT` 覆盖 `return Err(...) -> raise ...` 并在 `llm_eval_harness.py` 中接入确定性替换；同时在 `jenny_flow.py` 中实装 `match expr { pat => val, ... }` 到 C11 三元表达式链的降级，以及结构体字段默认值与简写初始化支持。
3. **发现 #3：Ollama 默认 `num_ctx: 2048` 导致多轮自愈 Prompt 头部截断**：
   - **现象**：当 Round 2 自愈 Prompt 拼接了 `.jni` + 骨架 + 上一轮代码 + `--ai-json` 诊断后，总长度接近 `2,050` tokens，触碰 Ollama 默认 2048 窗口上限导致开头的错误诊断被静默截断。
   - **修复**：在 `llm_eval_harness.py` 的 `call_ollama` 中显式设置 `"num_ctx": 4096, "seed": 42`，并将 [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md) 压缩至 **389 tokens**（严格满足 $\le 400$ tokens 预算）。修复后 `Mem-Bench-5` 实现 **`Heal@2 = 100.0% (5/5)`**（其中 `B16` 双向链表首轮 `Pass@1` 直接通过）！
