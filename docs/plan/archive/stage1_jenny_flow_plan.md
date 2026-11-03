# Stage 1 实施计划：`Jenny-Flow (v0.2)` 三层错误截断、零成本轨迹环与线性数据流

> **计划编号**：`PLAN-STAGE1-001`  
> **所属阶段**：Stage 1 (`Jenny-Flow v0.2`)  
> **状态**：🟢 已完成 (Completed & Verified)  
> **前置阶段**：[`./stage0_jenny_nano_plan.md`](./stage0_jenny_nano_plan.md)（已完成 ✅）  
> **关联路线图**：[`../../ROADMAP.md`](../../../ROADMAP.md)  
> **关联规范**：[模块二](../design/specs/02_types_and_adt.md)、[模块三](../design/specs/03_syntax_and_control_flow.md)、[模块五](../design/specs/05_errors_and_effects.md)、[模块十一](../design/specs/11_llm_codesign_and_empirical_training.md)  
> **关联验收标准**：[`../tests/stage1_acceptance_criteria.md`](../../tests/archive/stage1_acceptance_criteria.md)

---

## 1. 阶段目标 (Objective)

在 Stage 0 跑通 `.jni`/`.jn` 文学化契约分离与 `Jenny-Seed-10` 基线验证的基础上，**Stage 1 (`Jenny-Flow v0.2`)** 聚焦解决大型软件工程与 AI 代码生成中的两大痛点：
1. **深层调用链错误类型雪球膨胀**：落地 **16 字节双寄存器内联 `AnyError`（`_Static_assert(sizeof(JnAnyError) == 16)`，小错误 100% 零堆分配）** 与 **线程局部 16 槽位零成本错误传播轨迹环（Error Trace RingBuffer）**，验证在 4 层调用链（`Storage -> Repo -> DomainService -> Controller`）中，相比 Rust 手写错误枚举包装节省 $\ge 45\%$ Token（`TCR <= 0.55`），且底层新增基础设施错误时上层签名实现 **0 修改**。
2. **嵌套金字塔与函数调用噪音**：引入 **管道操作符 `|>`**、**调用处具名参数 `key: val`**、**可空类型 `T?` 与空合并 `??`**、**`catch err { ... }` 就地恢复** 以及 **LLM 容错词法恢复（包容句尾可选分号 `;`）**。
3. **本地大模型评测管线就位 (`Phase 1` 准备)**：编写 **400-Token Jenny v2.0 语法速查卡**（`benchmarks/eval/jenny_syntax_card.md`）与自动化盲写/自愈评测框架（`benchmarks/eval/llm_eval_harness.py`，支持本地 Ollama / vLLM / OpenAI 兼容接口及离线模拟器验证）。

---

## 2. Stage 1 核心特性边界 (In-Scope Features)

| 模块 | 新增特性 | 物理实现与语义要求 |
| :--- | :--- | :--- |
| **三层错误运行时 (`jenny_rt.h`)** | • **16 字节内联 `JnAnyError`**<br>• **16 槽位线程局部 Error Trace RingBuffer**<br>• **`catch err { ... }`** 就地错误拦截恢复<br>• **`err is SpecificError`** 动态向下还原 | • 强制编译期断言 `sizeof(JnAnyError) == 16`<br>• 每次 `raise` 与 `?` 传播自动向 RingBuffer 写入 `(module, fn, line, err_tag)`，零堆分配 |
| **线性数据流与语法糖 (`jenny_flow.py`)** | • **管道操作符 `x \|> f(a, _)` / `x \|> f()`**<br>• **调用处具名参数 `f(name: val, ...)`**<br>• **可空类型 `T?` (`null` / `some`) 与 `??` 空合并**<br>• **内联转换辅助 `fn(x) => expr`**<br>• **LLM 容错词法**（兼容无害句尾 `;` 并统计频次） | • 具名参数根据 `.jni` 蓝图声明的形参名自动对齐并校验拼写<br>• 管道表达式自动展开为嵌套或临时变量调用，保持求值顺序确定性 |
| **多模块/多层基准实验 (`benchmarks/stage1_flow/`)** | • **`B11_layered_gateway`（四层微服务网关调用链）**<br>• **`B12_stream_pipeline`（可空配置合并与管道数据流）** | • 对比 Jenny `v0.2` 与等价 Rust 实现的 Token 压缩比（目标 `TCR <= 0.55`）与架构解耦度 |
| **LLM 评测管线 (`benchmarks/eval/`)** | • **`jenny_syntax_card.md`（$\le 400$ Tokens 语法速查卡）**<br>• **`llm_eval_harness.py`（`Pass@1` / `Heal@k` 评测器）** | • 支持 `--provider ollama/openai/mock`，自动驱动 `Prompt -> Generate .jn -> jenny-flow compile & test -> --ai-json self-heal` 循环 |

---

## 3. 里程碑拆解 (Milestones)

```mermaid
flowchart LR
    M1_1["M1.1: 16B AnyError 与\n16槽 RingBuffer 运行时\n(compiler/jenny-flow/jenny_rt.h)"] --> M1_2["M1.2: jenny-flow 编译器\n(|>, 具名参数, T?/??, catch, 容错词法)"]
    M1_2 --> M1_3["M1.3: 四层调用链与管道基准\n(B11_layered_gateway & B12_stream_pipeline)"]
    M1_3 --> M1_4["M1.4: 400-Token 语法卡与\nLLM 自愈评测框架 (llm_eval_harness.py)"]
```

1. **M1.1：构建 `compiler/jenny-flow/jenny_rt.h` C99 核心运行时库**
   - 严格定义 16 字节 `JnAnyError` 结构体并添加 `_Static_assert(sizeof(JnAnyError) == 16, ...)`；
   - 实现 16 槽位环形错误轨迹栈 `jn_trace_push(mod, fn, line, tag)` 与 `jn_trace_dump_json()`；
   - 提供泛型安全的可空包装宏与字符串/切片基础原语。
2. **M1.2：构建 `compiler/jenny-flow/jenny_flow.py` 编译器（向后兼容全部 `B01`~`B10`）**
   - 支持管道 `x |> f(a, _)` 语法糖展开；
   - 支持调用处具名参数 `f(k1: v1, k2: v2)` 与位置参数自动映射；
   - 支持 `T?`、`null`、`x ?? default_val` 空合并表达式；
   - 支持 `catch` 错误恢复与 Error Trace 深度检验；
   - 保证 `benchmarks/seed_10` (`B01`~`B10`) 与新增的 `benchmarks/stage1_flow` (`B11`, `B12`) 100% 编译通过。
3. **M1.3：构建 Stage 1 对照基准题 (`B11_layered_gateway` & `B12_stream_pipeline`)**
   - **`B11_layered_gateway`**：模拟 `Storage (DbError) -> Cache (RedisError) -> Repo (AnyError) -> OrderService (OrderBizError | AnyError) -> GatewayController (i64!)` 的四层真实调用链，包含错误轨迹环深度校验、`catch` 降级恢复与变异拦截测试。
   - **`B12_stream_pipeline`**：演示可空配置 `i64?` + `??` 默认回退 + `|>` 多级数据清洗管道 + 具名参数调用，对比 Rust 嵌套调用与 `Option::unwrap_or` 链。
4. **M1.4：构建 400-Token 语法速查卡与 `llm_eval_harness.py` 评测器**
   - 编写高信息密度的 `benchmarks/eval/jenny_syntax_card.md`（控制在 400 Tokens 以内）；
   - 实现 `benchmarks/eval/llm_eval_harness.py`，内置模拟器自检模式（验证“首次犯错写出 `&self` 或漏写 `return` $\rightarrow$ 捕获 `--ai-json` 诊断 $\rightarrow$ 第 2 轮自愈通过”的全链路闭环），并预留 `--provider ollama --model qwen2.5-coder:7b` 一键实测接口。
