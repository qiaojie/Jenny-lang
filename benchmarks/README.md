# `JennyBench` 量化实证评测实验室 (`benchmarks/`)

本目录用于执行 [《模块十一：PL-LLM 联合演进与量化实证工程》](file:///f:/projects/jenny/docs/design/specs/11_llm_codesign_and_empirical_training.md) 中定义的实证评测与 A/B 实验：

* **`seed_10/`**：首期 10 个黄金种子验证任务（`B01` ~ `B10`），包含每个任务的 `.jni` 文学化蓝图、`.jn` 实现代码以及等价的 Rust / TypeScript 基准对照实现。
* **`eval/`**：自动化量化指标测量工具（计算 **TCR** 任务 Token 压缩比、**ECC** 有效上下文架构容量、**$\text{Pass}@1 / \text{Heal}@k$** 首次编译通过率与自愈轮数、以及错误码热力图）。
