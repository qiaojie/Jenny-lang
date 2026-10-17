# Phase 1 (`PL-LLM Track`) 计划文档：本地 Ollama 大模型部署与 In-Context 盲写及自愈评测

* **创建日期**：2026-10-17
* **所属演进阶段**：**Phase 1 (`PL-LLM Track`) —— 对应 Stage 1 (`Jenny-Flow v0.2`) 完成后首次真实大模型实证验证**
* **参考规范**：
  * [全局工程演进路线图 (`ROADMAP.md`)](../../ROADMAP.md)
  * [模块十一：PL-LLM 联合演进与实证训练规范 (`11_llm_codesign_and_empirical_training.md`)](../design/specs/11_llm_codesign_and_empirical_training.md)
* **状态**：✅ 已完成 (Completed)

---

## 1. 阶段目标与硬件适配方案 (Objectives & Hardware Fit)

根据本机硬件探查结果（**Intel Core i7-13700H 14C/20T + 32 GB RAM + NVIDIA RTX 3050 4GB Laptop GPU**），在不修改模型权重的前提下（纯 In-Context Few-Shot 学习），完成以下闭环实验：

1. **本机 Ollama 环境部署与模型拉取**：
   * 在 Windows 本机安装并启动 **Ollama** 推理服务（`http://127.0.0.1:11434`）；
   * 拉取适合 4GB 显存全量驻留的甜点代码模型 **`qwen2.5-coder:3b`**（约 1.9 GB，纯 GPU 高速推理）及可选对比模型，验证本地推理吞吐。
2. **评测台 (`llm_eval_harness.py`) 真实盲写生成闭环升级**：
   * 升级 [`benchmarks/eval/llm_eval_harness.py`](../../benchmarks/eval/llm_eval_harness.py)，支持 **`--mode live-generate`** 模式：
     * **Round 1（盲写生成 `Pass@1`）**：仅向本地大模型输入 [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)（391 Tokens）+ 目标基准题的 `.jni` 文学化契约蓝图，要求模型直接生成 `.jn` 实现代码；
     * **编译器与契约沙箱裁决**：调用 `jenny_flow.py --ai-json` 与 `clang.exe` 执行语法红线检查、契约织入编译及 `@example` 沙箱测试；
     * **Round 2 ~ Round 3（`--ai-json` 诊断自愈 `Heal@2` / `Heal@3`）**：若首次编译或 `@example` 失败，自动将结构化诊断 JSON（或 C 编译器报错与契约违规栈）回喂给大模型执行多轮自愈修复。
3. **产出首份真实 LLM 报错热力图与量化验收报告**：
   * 统计真实开源代码模型在 `Jenny` v2.0 语法上的首次通过率（`Pass@1`）、自愈通过率（`Heal@2` / `Heal@3`）、平均生成耗时以及最常触发的负迁移错误分布（Error Heatmap）。

---

## 2. 准出验收门禁 (Gate Criteria for Phase 1)

| 门禁编号 | 验收维度 | 验收标准 |
| :--- | :--- | :--- |
| **`GP1-1`** | **Ollama 服务与本地 GPU 推理就绪** | `ollama list` 正常返回已拉取的代码模型，`http://127.0.0.1:11434/api/generate` 响应正常 |
| **`GP1-2`** | **真实模型 `.jni -> .jn` 盲写生成与自愈闭环** | 对代表性基准题集执行真实 LLM 盲写生成 + `--ai-json` 多轮自愈，完成端到端 `clang.exe` 编译与 `@example` 验真 |
| **`GP1-3`** | **报错热力图 (Error Heatmap) 归档** | 完整记录真实模型在 Round 1 出现的语法/契约摩擦点及其被 `--ai-json` 治愈的轨迹，归档至 [`docs/tests/phase1_local_llm_eval_report.md`](../tests/phase1_local_llm_eval_report.md) |
