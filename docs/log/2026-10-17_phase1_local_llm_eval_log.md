# 工程开发日志：Phase 1 本地 Ollama 部署与真实大模型盲写/自愈评测

* **日期**：2026-10-17
* **阶段**：Phase 1 (`PL-LLM Track` —— 对应 Stage 1 `Jenny-Flow v0.2`)
* **关联计划**：[`docs/plan/phase1_local_llm_eval_plan.md`](../plan/archive/phase1_local_llm_eval_plan.md)
* **关联验收报告**：[`docs/tests/archive/phase1_local_llm_eval_report.md`](../tests/archive/phase1_local_llm_eval_report.md)

---

## 1. 本机硬件探查与模型档位决策

* **硬件探查结果**：
  * **CPU**：13th Gen Intel(R) Core(TM) i7-13700H (14 Cores / 20 Logical Processors)
  * **RAM**：`31.7 GB` (~32 GB)
  * **GPU**：NVIDIA GeForce RTX 3050 4GB Laptop GPU (`4096 MiB` VRAM, Compute Capability 8.6)
* **选型决策**：
  * 针对 `4GB` 显存上限，优先选用 **`qwen2.5-coder:3b`**（`Q4_K_M` 约 `1.95 GiB`，`37/37` 层可 100% 卸载至 4GB 显存实现满速纯 GPU 推理，峰值 `53.5 tokens/s`）进行快速闭环验证与报错热力图采集。

---

## 2. 本机 Ollama 部署与 Clash TUN Fake-IP 排障记录

1. **安装与守护进程启动**：
   * 通过 `winget` 安装 `Ollama v0.40.5`（路径：`C:\Users\QiaoJie\AppData\Local\Programs\Ollama\ollama.exe`）；
   * 启动无界面后台服务 `ollama.exe serve` 监听 `http://127.0.0.1:11434`，成功识别 `CUDA0: NVIDIA GeForce RTX 3050 4GB Laptop GPU`。
2. **绕过本机 Clash TUN (`198.18.x.x`) 重定向阻断**：
   * **问题现象**：`ollama pull qwen2.5-coder:3b` 在拉取 Cloudflare R2 权重分片时，因本机 Clash TUN 虚拟网卡接管 DNS 返回 `198.18.0.x` Fake-IP，触发 Go HTTP 客户端重定向 EOF 断流；
   * **解决方案**：使用 `curl.exe -L` 直接从阿里云魔搭社区（ModelScope）高速直连拉取 `qwen2.5-coder-3b-instruct-q4_k_m.gguf`（`2.0 GB`），编写 `Modelfile` 并通过 `ollama create qwen2.5-coder:3b` 完成本地注册（`ID: b93def06ea1b`），导入后清理临时 `.gguf` 文件。
3. **绕过 Windows 注册表代理访问本地回环地址**：
   * 在 [`benchmarks/eval/llm_eval_harness.py`](../../benchmarks/eval/llm_eval_harness.py) 的 `call_ollama` 中使用 `urllib.request.ProxyHandler({})` 直连 `127.0.0.1:11434`，避免 Python `urllib` 将本地 Ollama 请求误转发至系统代理 `127.0.0.1:7890`。

---

## 3. PL-LLM 协同演进：真实模型摩擦点驱动的编译器与工具链升级

在对 `qwen2.5-coder:3b` 执行首轮盲写测试时，我们观察到了极具价值的 **真实大模型生成习性（LLM Generation Priors）**，并据此对 [`compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py) 与 [`benchmarks/eval/llm_eval_harness.py`](../../benchmarks/eval/llm_eval_harness.py) 进行了五项关键协同升级：

1. **新增 `jenny skeleton` 编译器骨架生成器 (`generate_jn_skeleton`)**：
   * **摩擦点**：仅提供 `.jni` 蓝图时，`3B` 小模型容易遗漏 `impl StructName { ... }` 块包裹或漏写 `Struct.new` 构造函数；
   * **演进方案**：在 `jenny_flow.py` 中新增 `generate_jn_skeleton(ast)`，从 `.jni` AST 自动生成带默认字段构造器 `new()` 与 `// TODO: implement` 占位体的 `.jn` 骨架，并在缺失函数体时抛出结构化诊断 `E0104_MISSING_FUNCTION_IMPLEMENTATION`。
2. **支持真实 LLM 高频自然语法糖（宽进严出前端归一化）**：
   * **同名字段初始化简写 (`Struct { a, b }`)**：模型在 `B05` 中自然写出 `OrderReceipt { order_id, gross_cents, discount_cents, final_cents }`，编译器前端自动展开为 `.field = field`；
   * **单行卫语句与简写 (`guard <cond> else { raise <Err> }` / `guard <cond> else <Err>`)**：模型在 `B11` 中受 `requires <cond> else <Err>` 启发，自然写出 `guard sku_id == 10 else RedisError.CacheMiss`，编译器前端统一归一化为错误抛出与 `RingBuffer` 栈追踪；
   * **多行 `catch` 块与多分支 `if / else if / else` 值表达式**：模型在 `B12` 中自然写出多行三分支 `val result = if raw_score < 0 { 0 } else if raw_score > 1000 { 1000 } else { raw_score }`，编译器前端自动展平并转译为嵌套三元表达式，同时消除了局部变量名为 `result` 时的 C99 重定义冲突。
3. **新增静态契约状态更新校验 (`E0108_MISSING_ENSURES_FIELD_MUTATION`)**：
   * **摩擦点**：在 `B07_audio_normalizer` 中，`normalize_sample` 具有无条件后置契约 `ensures self.processed_samples == old(self.processed_samples) + 1`，但 `3B` 模型仅在未削波的 `else` 分支写了 `self.processed_samples += 1`，导致提前返回的削波分支遗漏了计数器递增；
   * **演进方案**：在 `jenny_flow.py` 中新增静态契约-函数体一致性检查器 `E0108_MISSING_ENSURES_FIELD_MUTATION`——当函数声明了 `ensures self.field == old(self.field) ± delta` 且未在全部分支更新 `self.field` 时，编译器在编译期直接输出结构化诊断与修复建议 `Place self.processed_samples += 1 at the start of normalize_sample`，使 `qwen2.5-coder:3b` 在 Round 2 实现 100% 自动自愈。
4. **修复 `B06_log_aggregator` 蓝图契约完备性**：
   * **发现**：`B06` 的 `@example` 断言了 `assert(agg.total_latency_ms == 230)`，但原 `.jni` 的 `ingest` 方法 `ensures` 契约仅写了 `total_logs` 和 `max_latency_ms`，导致 `3B` 模型严格按 `ensures` 写代码时漏掉了 `self.total_latency_ms += latency_ms`；
   * **修复**：在 [`benchmarks/seed_10/B06_log_aggregator/log_aggregator.jni`](../../benchmarks/seed_10/B06_log_aggregator/log_aggregator.jni) 中补齐 `ensures self.total_latency_ms == old(self.total_latency_ms) + latency_ms` 后，`qwen2.5-coder:3b` 在 Round 1 直接一次性盲写通过（`Pass@1 = true`），有力证明了 **`.jni` 形式化契约对大模型代码生成的直接引导作用**。
