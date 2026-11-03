# 开发日志：2026-10-17 Stage 1 (`Jenny-Flow v0.2`) 三层错误运行时、线性数据流与自愈评测框架实施记录

> **日期**：2026-10-17  
> **阶段**：Stage 1 (`Jenny-Flow v0.2`) — M1.1 ~ M1.4 实施与准出验收  
> **关联计划**：[`../plan/stage1_jenny_flow_plan.md`](../plan/archive/stage1_jenny_flow_plan.md)  
> **关联测试**：[`../tests/stage1_acceptance_criteria.md`](../tests/archive/stage1_acceptance_criteria.md)  
> **关联路线图**：[`../../ROADMAP.md`](../../ROADMAP.md)

---

## 1. 实施过程概览

按照 `PLAN-STAGE1-001` 计划，本日完成了 **Stage 1 (`Jenny-Flow v0.2`)** 的全部四个核心里程碑（M1.1 ~ M1.4）：

1. **M1.1：落地 16 字节 `JnAnyError` 与 16 槽零成本 Error Trace RingBuffer ([`compiler/jenny-flow/jenny_rt.h`](../../compiler/archive/python/jenny-flow/jenny_rt.h))**
   - 定义双 64 位寄存器内联结构体 `JnAnyError`（`uint32_t err_tag`, `uint16_t flags`, `uint16_t trace_depth`, `union { int64_t inline_i64; void* heap_ptr; } payload`），并通过 C11 `_Static_assert(sizeof(JnAnyError) == 16, ...)` 强制编译期物理布局断言。
   - 实现 16 槽环形错误轨迹栈 `JnErrorTraceRing`，在 `jn_err_raise` 时自动清零并写入首帧，在每次 `?` 传播调用 `jn_err_propagate` 时自动追加 `(module_name, fn_name, line, err_tag)` 帧，全程 0 堆内存分配。

2. **M1.2：实现 `jenny-flow (v0.2)` 编译器 ([`compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py))**
   - **管道操作符 `|>`**：支持左结合多级流式管道 `x |> f(a) |> g(b, c)` 及占位符 `_` 展开。
   - **调用处具名参数 (`key: val`)**：在编译期对照 `.jni` 蓝图的形参列表自动完成具名参数排序与缺失检查。
   - **可空类型 `T?` 与 `??` 空合并**：支持 `i64?`、`null`、`some(v)` 与 `opt_val ?? default_val` 零分支噪音转换。
   - **`catch` 就地恢复**：支持 `val v = primary(x) catch err { fallback(x)? }`，直接消除多层 `match Result` 缩进。
   - **`.jn` 私有辅助函数与容错词法恢复**：允许 `.jn` 定义不暴露于 `.jni` 的模块内部私有函数 `fn helper(...)`；自动剥离并统计大模型偶发写出的无害句尾分号 `;`（`tolerant_semicolons`）；对 `&self` / `let` 等违禁语法输出带行列号与确定性替换建议的 `--ai-json` 诊断。

3. **M1.3：构建 Stage 1 四层调用链与流式管道基准 (`benchmarks/stage1_flow/`)**
   - **`B11_layered_gateway`**（[`layered_gateway.jni`](../../benchmarks/stage1_flow/B11_layered_gateway/layered_gateway.jni) / [`.jn`](../../benchmarks/stage1_flow/B11_layered_gateway/layered_gateway.jn) / [`.rs`](../../benchmarks/stage1_flow/B11_layered_gateway/layered_gateway.rs)）：完整模拟 `Cache/DB -> Repo -> Service -> Controller` 四层调用链，实测 **`TCR = 0.5288`（相比等价 Rust 节省 47.12% Token）**，并通过 `assert(trace_depth() == 4)` 验证跨层零成本错误轨迹栈。
   - **`B12_stream_pipeline`**（[`stream_pipeline.jni`](../../benchmarks/stage1_flow/B12_stream_pipeline/stream_pipeline.jni) / [`.jn`](../../benchmarks/stage1_flow/B12_stream_pipeline/stream_pipeline.jn) / [`.rs`](../../benchmarks/stage1_flow/B12_stream_pipeline/stream_pipeline.rs)）：验证 `i64?`、`??`、`|>` 三级管道与具名参数，实测 **`TCR = 0.8281`**，`.jni` 蓝图接口上下文节省率高达 **`83.33%`**。

4. **M1.4：构建 391-Token 语法速查卡与 LLM 自愈评测管线 (`benchmarks/eval/`)**
   - 编写 [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)（实测 `391` Tokens，严格控制在 $\le 400$ Tokens 预算内）。
   - 编写 [`llm_eval_harness.py`](../../benchmarks/eval/llm_eval_harness.py)，验证了 `HEAL-01` ~ `HEAL-03` 三个模拟大模型先验错误（误写 `&mut self`/`&self`、误写 `let`、句尾带 `;`）经 `--ai-json` 诊断反馈后在 Round 2 实现 **100% 自动修复并通过 C99 沙箱执行**，同时预留了 `--provider ollama --model qwen2.5-coder:7b` 本地模型评测接口。

---

## 2. 开发过程中的摩擦点与修复记录 (Friction & Fixes)

### 2.1 具名参数中包含嵌套括号表达式（如 `custom_bias: some(120)`）时的正则截断问题
- **现象**：首次编译 `B12_stream_pipeline` 时，`execute_pipeline(raw_val: 40, scale_factor: 10, custom_bias: null)` 在先执行 `null -> jn_null_i64()` 替换后，外层具名参数正则 `r"\b([A-Za-z_][A-Za-z0-9_]*)\(([^()]*)\)"` 因遇到内部 `()` 而停止匹配，导致 `raw_val:` 被原样输出到 C99 代码中报错。
- **修复方案**：在 [`jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py) 的 `translate_expr` 中，将 `normalize_named_args_in_call` 调整至 `some(v)` / `null` 宏展开之前执行，并将参数匹配正则升级为支持嵌套括号的 `r"\b([A-Za-z_][A-Za-z0-9_]*)\(((?:[^()]|\([^()]*\))*)\)"`，彻底解决嵌套调用下的具名参数解析。

### 2.2 `.jni` 蓝图防火墙与 `.jn` 内部私有算子的职责边界确立
- **洞察**：在最初编写 `B12_stream_pipeline` 时，将内部管道辅助算子（`scale_raw`、`apply_bias`、`clamp_score`）也声明在了 `.jni` 蓝图中，导致签名重复使得短模块 Token 偏高。
- **优化**：升级 `jenny_flow.py` 支持在 `.jn` 中直接编写不带 `pub` 的模块私有函数 `fn scale_raw(...)`，仅强制 `pub fn` 必须在 `.jni` 蓝图中声明。这样既严守了公开 API 的契约防线，又允许 AI 在 `.jn` 内部自由拆解私有管道辅助函数，使 `B12` 的 `.jni` 接口上下文开销直降 **83.33%**。
