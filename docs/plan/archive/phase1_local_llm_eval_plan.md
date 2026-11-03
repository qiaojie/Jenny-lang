# Phase 1 (`PL-LLM Track`) 计划文档：本地 Ollama 大模型部署与 In-Context 盲写及自愈评测

* **创建日期**：2026-10-17
* **所属演进阶段**：**Phase 1 (`PL-LLM Track`) —— 对应 Stage 1 (`Jenny-Flow v0.2`) 完成后首次真实大模型实证验证**
* **参考规范**：
  * [全局工程演进路线图 (`ROADMAP.md`)](../../../ROADMAP.md)
  * [模块十一：PL-LLM 联合演进与实证训练规范 (`11_llm_codesign_and_empirical_training.md`)](../design/specs/11_llm_codesign_and_empirical_training.md)
* **状态**：✅ 已完成 (Completed)

---

## 1. 阶段目标与硬件适配方案 (Objectives & Hardware Fit)

根据本机硬件探查结果（**Intel Core i7-13700H 14C/20T + 32 GB RAM + NVIDIA RTX 3050 4GB Laptop GPU**），在不修改模型权重的前提下（纯 In-Context Few-Shot 学习），完成以下闭环实验：

1. **本机 Ollama 环境部署与模型拉取**：
   * 在 Windows 本机安装并启动 **Ollama** 推理服务（`http://127.0.0.1:11434`）；
   * 拉取适合 4GB 显存全量驻留的甜点代码模型 **`qwen2.5-coder:3b`**（约 1.9 GB，纯 GPU 高速推理）及可选对比模型，验证本地推理吞吐。
2. **评测台 (`llm_eval_harness.py`) 真实盲写生成闭环升级**：
   * 升级 [`benchmarks/eval/llm_eval_harness.py`](../../../benchmarks/eval/llm_eval_harness.py)，支持 **`--mode live-generate`** 模式：
     * **Round 1（盲写生成 `Pass@1`）**：仅向本地大模型输入 [`jenny_syntax_card.md`](../../../benchmarks/eval/jenny_syntax_card.md)（391 Tokens）+ 目标基准题的 `.jni` 文学化契约蓝图，要求模型直接生成 `.jn` 实现代码；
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
| **`GP1-3`** | **报错热力图 (Error Heatmap) 归档** | 完整记录真实模型在 Round 1 出现的语法/契约摩擦点及其被 `--ai-json` 治愈的轨迹，归档至 [`docs/tests/archive/phase1_local_llm_eval_report.md`](../../tests/archive/phase1_local_llm_eval_report.md) |
| **`GP1-4`** | **零信任盲测隔离、防硬编码审计 (`E0905`) 与架构模型根因审计兜底** | 默认向 Code Agent 物理剥离 `jenny_test`、支持 `E0905_TEST_LITERAL_OVERFITTING` 反作弊拦截，并在 `Heal@3` 仍失败时自动触发 **架构设计模型根因审计 (`Architect Root-Cause Audit`)** |

---

## 3. Phase 1.1 升级计划：零信任盲测隔离、防走捷径与架构模型根因审计兜底 (Blind-Test & Architect Audit Protocol)

针对 Code Agent 看到测试用例后容易发生 **Reward Hacking（面向测试用例硬编码走捷径）** 以及多轮修复失败后的根因定责问题，制定四阶协同协议：

1. **第一阶（`Pass@1` 物理剥离 `jenny_test` 盲生模式）**：
   * 在向 Code Agent 组装生成 Prompt 时，调用 `strip_jenny_test_for_agent(jni_text)` 100% 物理剥离 ```` ```jenny_test ```` 章节（及旧版 `@example` 块），仅保留顶层 Markdown 架构说明与 ```` ```jenny_decl ```` 声明契约区。
2. **第二阶（`Heal@2 ~ Heal@3` 契约优先与测试脱敏反馈）**：
   * 若沙箱测试失败，优先反馈触发违例的 `requires` / `ensures` / `invariant` 数学契约公式；
   * 若为 `jenny_test` 断言失败，默认执行 `desensitize_failed_examples()` 脱敏处理（仅暴露测试块名称与断言失败分类，隐去测试专用的魔法字面量输入/输出）。
3. **第三阶（编译器 AST 反硬编码静态审计 `E0905_TEST_LITERAL_OVERFITTING`）**：
   * 编译器自动比对 `jenny_test` 中的非平凡字面量集合 $L_{\text{test}}$ 与 `jenny_decl`/Markdown 中的合法业务常量集合 $L_{\text{decl}}$；若 `.jn` 实现中针对 $c \in (L_{\text{test}} \setminus L_{\text{decl}})$ 编写了条件分支或硬编码返回，立即抛出 `E0905_TEST_LITERAL_OVERFITTING`。
4. **第四阶（`Heal@3` 耗尽后的兜底策略：设计/架构模型全视角根因审计 `Architect Root-Cause Audit`）**：
   * 当 Code Agent 连续 3 轮（`Pass@1` + 2 轮 `Heal`）仍未通过编译或盲测时，立即熔断盲修循环，唤醒拥有全量视角（可见 `jenny_decl` + `jenny_test` + 3 轮失败 `.jn` 轨迹 + 沙箱报错栈）的 **负责设计的架构模型（Architect Agent）** 执行根因审计，将失败精确归因并输出结构化修复方案：
     * **`RC1_BLUEPRINT_UNDERSPECIFIED`（蓝图契约缺失或文档歧义）**：`jenny_test` 考察了未在 `jenny_decl` 或 Markdown 中声明的隐式规则，由架构模型修补 `.jni` 契约；
     * **`RC2_TEST_CASE_DEFECT`（测试用例自身缺陷）**：`.jn` 实现符合契约，但 `jenny_test` 断言写错，由架构模型修正 `jenny_test`；
     * **`RC3_ALGORITHMIC_BOTTLENECK`（编码模型算法推导死胡同）**：蓝图与测试均完备无误，但编码模型在特定状态更新、指针偏移或不变式维护上陷入局部死循环，由架构模型出具**不泄露测试字面量的算法级根因修正指南（Algorithmic Root-Cause Prescription）**。

