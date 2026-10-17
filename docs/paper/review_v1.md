# 论文评审报告：Spinning Jenny (v1.0)

> **评审对象**：[`spinning_jenny_paper_zh.md`](./spinning_jenny_paper_zh.md)（中文完整版）、[`spinning_jenny_paper_en.md`](./spinning_jenny_paper_en.md)（英文浓缩版）
> **评审日期**：2026-10-17
> **评审方式**：全文通读 + 仓库实证核验（复跑 [`benchmarks/eval/measure_tokens.py`](../../benchmarks/eval/measure_tokens.py)、对照 [`docs/tests/`](../../docs/tests/) 归档验收记录、确认 [`compiler/jenny-flow/jenny_flow.py`](../../compiler/jenny-flow/jenny_flow.py) 的 `--mutate` 入口）

---

## 总体评价

**选题与叙事：强。实验严谨性与可复现性：目前不达标。**

论文的问题定义（人机双向盲区、意图漂移）清晰且有说服力，五大量化指标（TCR / ECC / SHR / Pass@1→Heal@k / MIR）的设计是少见的、值得肯定的科学态度；26 个对抗变异测试和"先写 plan / log / tests"的实证闭环在开源语言项目里非常难得。但**论文头条数字与仓库当前状态之间存在多处硬性矛盾**，其中几处属于"审稿人跑一次脚本就会被拒稿"级别的缺陷，必须在投稿前修复。

## 主要优点

1. **动机与定位清晰**：§1–2 的"生产力悖论—双向盲区—意图编程闭环"论证链完整，§3.4 的自顶向下/自底向上 mermaid 图是很好的叙事载体。
2. **指标先行**：§2.2 先定义度量再谈设计的做法符合实证 PL 研究规范。
3. **对抗性变异测试（§7.3）**：26 个负向变异体 + `--mutate` 一键复现（已确认 `jenny_flow.py` 中该入口存在），是本文最有说服力的证据。
4. **诚实报告 `Pass@1 = 62.5%`** 而非只报 `Heal@3 = 100%`，增强了可信度。
5. **工件完整**：基准、测量脚本、编译器、原始 eval JSON（`.jenny-cache/phase1_ollama_qwen3b_eval.json`）均在仓库中可追溯。

## 严重问题（Major，投稿前必须修复）

### M1. 头条 Token 数据无法由仓库自带脚本复现

复跑论文引用的 `benchmarks/eval/measure_tokens.py`，当前输出与论文 §7.1 表格**不一致**：

| 指标 | 论文值 | 脚本实测值 |
|---|---|---|
| Rust 总 Token | 7,540 | **19,339** |
| Jenny 总 Token | 4,972 | **13,215** |
| 总体 TCR | 0.6594 | **0.6833** |
| Stage 4 TCR | 0.6090 | **0.9173** |
| ECC | +65.43% | 65.31%（且定义不同，见 M2） |

Stage 2/3 的 TCR 比值恰好吻合（0.6597 / 0.4767）而 Stage 4 不吻合，说明**基准源码在论文数字冻结后发生过内容漂移**，且脚本未锁定计量口径。更严重的是：脚本实测显示 **B25 单题 `tcr = 1.7595`——Jenny 在该题上比 Rust 多耗 76% Token**，这一负面结果被按阶段聚合的表格完全掩盖了。审稿人复现时会发现：(a) 数字对不上；(b) 聚合表格隐藏了单题反转。

**建议**：在 `measure_tokens.py` 中固定 tokenizer 与计量口径并将预期输出快照入库；论文表格附 per-module 明细（至少放附录）；对 B25 的反转给出解释（闭包环境结构体的声明开销）而不是隐藏。

### M2. ECC 的定义、公式与数值三方互相矛盾

- §2.2 公式：`ECC = 1 - Tokens(.jni) / Tokens(.rs)`；
- `measure_tokens.py:170` 实现的是 `1 - jni_iface / jenny_total`（分母是 Jenny 自己的总量）；
- §7.1 正文称 ".jni 蓝图共 2,606 Tokens"，反推论文实际用的是 `1 - 2606/7540 = 65.4%`（即 iface-only / Rust）——但若用论文自己的总表数字按 §2.2 公式计算（`.jni` 全量 = 4972−1599 = 3373），结果是 **55.3%**，不是 65.43%。

同一个核心指标有三种口径、三个数值。需统一为一个定义，在公式、脚本、表格三处对齐，并明确 `.jni` 计数是否包含 Markdown 散文与 `@example` 块。

### M3. RQ4 表格与仓库归档的验收记录直接冲突

- 论文 §7.4 称 Phase 4（B22~B24）`Pass@1 = 66.7% (2/3)`，典型摩擦为 "`E0401` 引导补齐 `.as_raw_ptr()`"；
- 但 [`docs/tests/stage4_acceptance_criteria.md`](../tests/stage4_acceptance_criteria.md) 记录的是 **`Pass@1 = 33.3% (1/3)`**，且首轮失败标签是"仅 `let` 习惯迁移（`E0102`）"。

两者必有一个是错的。若验收文档为准，则全集 `Pass@1` 应为 14/24 = 58.3% 而非 62.5%。此外：

| 数据点 | 论文值 | 归档记录值 |
|---|---|---|
| 语法速查卡 Token 数 | 389 | 391（[`phase1_local_llm_eval_report.md`](../tests/phase1_local_llm_eval_report.md)） |
| `@example` 通过数 | 51/51 | 48/48（stage4 验收文档） |
| RQ5 `jni_abi_hash` | `2954fb0939cd044d` | `1d45502ef219c1f2` |

论文数字必须能逐一回溯到归档记录。

### M4. RQ4 缺少关键反事实对照组

"3B 模型 `Heal@3 = 100%`"是本文最核心的卖点，但**没有让同一个 `qwen2.5-coder:3b` 在同等条件下写 Rust/Go 的对照实验**。没有对照组，就无法把 100% 收敛归因于语言设计（也可能是 `@example` 测试太弱、或任务本身简单——25 题总规模仅数千 Token，属于小型练习级任务）。至少需要一组"3B 盲写等价 Rust + rustc 反馈自愈"的对照，哪怕只覆盖 B13 / B16 / B17 三道"借用噩梦"题，说服力会提升一个量级。

### M5. 相关工作严重单薄，遗漏最直接的先例

- `.jni`/`.jn` 分离的本质是**接口/实现物理分离 + 文学化编程**，但全文没有引用 **Knuth 的 Literate Programming (1984)**——这是 `.jni` 的直系祖先；同样应讨论 C 头文件、Ada spec/body、Modula-2 等接口分离先例。
- "LLM + 编译器反馈自愈"已有一支文献（self-repair / compiler-feedback loops），目前只引了 Deligiannis et al. 一篇。
- 全文仅 7 条参考文献；§2.1 的"C/C++ 52% CWE 缺陷"、"Rust 61% 编译错误集中所有权"等关键量化论据**引的是内部文档**而非已发表研究（52% 与 Pearce et al. 的实验设定也不完全对应，摘要里"C/C++ 超过 50% 静默内存漏洞"属于过度泛化）。
- "第一门 AI 原生系统编程语言"（摘要、§10）这类 first-ever 断言在文献调研不足的情况下风险很高，建议弱化为 "to our knowledge, the first ..."。

### M6. 缺失 Threats to Validity / Limitations 章节

至少必须讨论：

1. 单一基线语言（TCR 只对 Rust）；
2. 词法 token 计数器而非真实模型 tokenizer（cl100k 与 qwen 的 BPE 不一致，"API 费用降为 1/5"的推论存疑）；
3. 25 题均为小型单文件模块，外部效度有限；
4. 变异体是自设计的 26 例，"100% 拦截"不能外推为"安全"；
5. RQ4 单一模型、单一硬件、单次运行，无采样设置与方差报告（归档文档记录了 `temperature = 0.0`，论文应写明）；
6. Rust 基线的"等价性"由谁、如何验证。

## 次要问题（Minor）

1. **性能断言无证据**：§10 声称 "C/Rust-class native performance"，但 §7 完全没有运行时性能基准（吞吐/延迟/内存峰值 vs Rust）。要么补数据，要么删断言。RQ2 的"零泄漏"证据也只是 `@example` 里的运行时计数器。
2. **版本号混乱**：论文自称 v1.0，但 §7.4 用 "Jenny v2.0 语法速查卡"，`AGENTS.md` / specs 也称语言规范为 v2.0，§9.4 roadmap 又写 "v1.x -> v2.0"。语言版本与论文版本需分离并交代清楚。
3. **中英文版定位不一致**：中文版标注 "arXiv / Open-Source Flagship Technical Report"，英文版标注 "arXiv / OOPSLA / PLDI Technical Report Preprint"。英文版仅 204 行、相关工作只有一段，远达不到 PLDI/OOPSLA 投稿体量——建议英文版明确标注为 "Extended Abstract / Short Paper"，或扩充至与中文版同构。
4. **RQ4 题目数口径**：基准 25 题但 RQ4 只评 24 题，B25 为何缺席需一句话说明。
5. **笔误**：§7.2 表内 "`B14_ exclusivos_inplace_buf`"（多了空格，且 "exclusivos" 是西班牙语，疑为 `exclusive`）。
6. **错误码漂移**：归档报告中的 `E0101_FORBIDDEN_REF_SYNTAX` 在论文中变成了 `E0105_BANNED_RUST_REF_SYNTAX`，需统一并注明版本沿革。
7. **RQ5 对比口径**：用 Jenny 每模块一个 145KB exe 的总和对比 Rust `target/debug`（含全部依赖与调试符号）不公平，应对标 `cargo build --release` + strip 后的体积，或明确说明对比的是"工程目录膨胀"而非二进制体积。
8. "0.0 ms" 建议改为 "<1 ms（计时精度下限）"之类更严谨的表述。

## 具体行动建议（按优先级）

1. **冻结并重跑数据管线**：锁定 `measure_tokens.py` 口径 → 重跑 → 更新论文所有表格 → 将原始输出 JSON 与论文表格建立可回溯的对应关系（M1/M2/M3 一次解决）。
2. 补 RQ4 的 Rust 对照组实验（哪怕 3 道题）（M4）。
3. 补 Related Work：Knuth 文学化编程、接口/实现分离谱系、LLM self-repair 文献；把 §2.1 的内部文档引用替换或补充为已发表文献（M5）。
4. 新增 §7.6 Threats to Validity 与 Limitations（M6）。
5. 处理次要问题清单，统一中英文版定位与版本号。

## 评审结论

按当前状态，若投 PLDI/OOPSLA 会因可复现性（M1–M3）和缺失对照组（M4）被拒；作为 arXiv 技术报告 + 开源旗舰文档，修复 M1–M3 的数字一致性后即可成立，M4–M6 决定它能否从"项目白皮书"升级为"可信的实证研究"。论文的骨架和实证意识是好的，问题集中在"数字与仓库状态的最后一公里对齐"上——这恰好是项目自身 plan→log→tests 纪律最容易补齐的一环。
