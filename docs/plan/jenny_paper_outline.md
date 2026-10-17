# 论文大纲：Spinning Jenny (`Jenny`) —— 基于文学化契约分离、双轨内存模型与编译器辅助自愈的 AI 原生系统编程语言设计

> **文档状态**：论文大纲 v1.1（已根据两份独立同行评审 [`review_v1.md`](../paper/review_v1.md) 与 [`spinning_jenny_paper_review.md`](../paper/spinning_jenny_paper_review.md) 完成全量实证对齐修订）  
> **目标发表渠道**：arXiv 系统预印本 / Onward! / PLATEAU / HATRA 技术报告  
> **核心可复现支撑**：25 个基准模块 (`B01`~`B25`，75 个对照源码文件)、49 个内嵌 `@example` 编译期沙箱测试、26 项手写故障回归套件 (`--mutate`)、`1,500 + 980 = 2,480` 次契约模糊调用与重放 (`--fuzz`)、18 题本地 `3B` 代码大模型 (`qwen2.5-coder:3b`) 骨架补全与 `--ai-json` 辅助自愈实测。

---

## 正文结构大纲 (Detailed Section Outline — v1.1)

* **摘要 (Abstract)**：提出人机双向盲区与工程落地悖论；概述 `.jni`/`.jn` 物理分离、三态参数与双轨内存/三轨闭包、三层错误截断与 `@spin` 白盒展开；报告 100% 对齐 `measure_tokens.py` 与归档 JSON 的核心实证数据（25 题总 $\text{TCR} = 0.6833$，对生产代码 $\text{TCR}_{\text{vs\_prod}} = 0.8819$；前 24 题 $\text{TCR} = 0.6594$，`B25` 反转为 $1.7595$；`.jn` 实现比值 $\text{TCR}_{\text{impl}} = 0.2197$ / $\text{TCR}_{\text{impl/prod}} = 0.2835$，`B19`~`B21` 手写比值 $0.0879$；18 题 `qwen2.5-coder:3b` 从 $\text{Pass}@1 = 50.0\%$ 收敛至 $\text{Heal}@2 = 100.0\%$）。
* **Section 1: 引言 (Introduction)**
  * 1.1 Vibe Coding 的人机双向盲区与意图漂移风险
  * 1.2 核心设计假设：以文学化契约连接自然语言意图与形式化实现
  * 1.3 本文贡献与可核验边界（严格限定于已实现且可复现的四大贡献）
* **Section 2: 研究背景与三组独立定量指标 (Background & Orthogonal Metrics)**
  * 2.1 现有系统语言在 LLM 生成中的摩擦来源（引用 Pearce et al. 2022, Deligiannis et al. 2023, Liu et al. 2024）
  * 2.2 三组正交指标定义：模型实现书写量（$\text{TCR}_{\text{impl}}$ vs 全量/生产代码 + `.spun/` 展开）、总代码与含散文体积（$\text{TCR}$ / $\text{TCR}_{\text{vs\_prod}}$ / $\text{TCR}_{\text{doc\_all}}$）、跨模块接口节省率（$\text{ECC}_{\text{self}}$ / $\text{ECC}_{\text{vs\_rs\_prod}}$）
* **Section 3: 文学化契约蓝图、一等公民防伪与自动化测试原型**
  * 3.1 `.jni` 与 `.jn` 物理分离架构
  * 3.2 四维一等公民契约（`requires`、`ensures(old)`、`invariant`、49 个 `@example`）
  * 3.3 静态契约赋值存在性检查（`E0108`）的作用与非 SMT 边界说明
  * 3.4 自顶向下拆解与自底向上核验工作流
  * 3.5 基于契约的三层已实现自动化测试原型（49 个 `@example`、`--fuzz` 15 个标量自由函数 `1,500` 次调用 + `980` 次重放、`--mutate` 26 项手写故障回归）与第四层未来差分架构
* **Section 4: 零符号噪音的双轨内存、三态参数与三轨闭包模型**
  * 4.1 三态参数传递模式（对比 Hylo 可变值语义 `let`/`inout`/`sink` 与 Rust）
  * 4.2 双轨三态存储模型与当前 `jenny_rt.h` 原型实现（明确说明 `^T` 当前为 1024 槽位 `calloc` 池表与 `jn_gc_collect_all` 全量释放）
  * 4.3 三轨闭包生命期与 C99 Lambda Lifting（`B25`）
* **Section 5: Token 经济学机制：错误截断、委托与 `@spin` 白盒元编程**
* **Section 6: 编译器管线、零胶水 C FFI 与增量 CAS 缓存**
* **Section 7: 实验评估 (`Jenny-Bench-25`)**
  * 7.1 RQ1：表 7.1 全集 Token 实测（分开报告 `B01`~`B24` 小计、`B25` 负面反转结果 `1.7595` 与 `B01`~`B25` 总计）
  * 7.2 RQ2：表 7.2 `Mem-Bench-5` (`B13`~`B17`) 与 `B25` 真实目录名与逐题实测
  * 7.3 RQ3：26 项手写故障回归套件（`--mutate`）与 `--fuzz` 实测
  * 7.4 RQ4：表 7.4 本地 `qwen2.5-coder:3b` 18 题归档评测（`Pass@1 = 50.0% (9/18)` $\rightarrow$ `Heal@2 = 100.0% (18/18)`，拆解 9 例首轮失败原因）
  * 7.5 RQ5：冷/热编译耗时（`< 1 ms` 热命中）、`jni_abi_hash = 1d45502ef219c1f2` 与 25 个 `.exe` 体积（`3.46 MB`）
  * 7.6 **有效性威胁与局限性讨论 (Threats to Validity & Limitations)**
* **Section 8: 相关工作 (Related Work)**：涵盖 Knuth (1984)、Modula-2、Ada/SPARK、Frama-C、Dafny、Verus、Hylo、Vale、Zig、Koka、MoonBit、Austral、Self-Debug、SWE-bench 等 17 篇文献。
* **Section 9: 架构展望与未来工作 (Architectural Vision & Future Work)**：将大小模型多 Agent 实验、同模型 Rust 对照组、64KB 块式 Immix 回收器、`--diff` 差分测试与 SFT/RLVR 数据飞轮明确归入未来工作。
* **Section 10: 结论 (Conclusion)**
* **附录 A (全集 25 模块逐题明细表)** & **附录 B (一键复现命令与工件清单)**
