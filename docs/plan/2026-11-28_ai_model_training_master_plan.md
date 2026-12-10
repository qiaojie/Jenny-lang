# Jenny 语言 AI 模型分阶段训练与实战演进总计划

> **状态**：✅ 规划定稿 v3.1（2026-12-11 刷新：同步 `v0.2.0` 发布与 `Std-Found-1`～`5` 竣工进展，阶段 1A 对齐现行“人工交互共创冻结 `.jni` + `frozen_jni` 仅盲写 `.jn`”工作流与 `P-06 v2`）
> **起草 / 修订日期**：2026-11-28 起草；2026-11-29 定稿 `v3`；2026-12-11 同步修订 `v3.1`
> **任务单**：[`T-20261128-ai-std-orch-plans`](../handoff/T-20261128-ai-std-orch-plans.md)、[`T-20261129-orch-two-stage-plan-rev`](../handoff/T-20261129-orch-two-stage-plan-rev.md)、[`T-20261129-orch-std-plan-v3`](../handoff/T-20261129-orch-std-plan-v3.md)
> **配套子计划**：
> - 现行标准库正式版建设（接管原阶段一计划）：[`2026-12-08_std_foundation_remediation_plan.md`](./archive/2026-12-08_std_foundation_remediation_plan.md) · [`2026-12-01_std_modules_and_interfaces_plan.md`](./2026-12-01_std_modules_and_interfaces_plan.md)
> - 已归档一期历史子计划：[`2026-11-28_phase1_std_construction_plan.md`](./archive/2026-11-28_phase1_std_construction_plan.md)、[`2026-11-28_orchestrator_std_extension_plan.md`](./archive/2026-11-28_orchestrator_std_extension_plan.md)、[`2026-11-28_ai_coding_skill_and_trial_plan.md`](./archive/2026-11-28_ai_coding_skill_and_trial_plan.md)（[先导自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md)）
> **路线对齐**：[`ROADMAP.md`](../../ROADMAP.md)、[`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md)、[`roadmap_v1.0.md`](../roadmap/roadmap_v1.0.md)

---

## 1. 背景、战略判断与总体路线

Spinning Jenny（`Jenny`）从立项起即为**面向 AI 辅助编码与自动软件工程**而设计的系统编程语言：通过 `.jni` 蓝图契约与 `.jn` 纯实现物理分离、参数三态（默认只读 / `mut` / `own`）取代显式生命周期标注、多存储域显式意图承载、包清单 `allow_effects` 静态能力封顶，以及 `--ai-json` + `fixRecipe` 结构化修复处方，降低大模型在系统编程中的心智负担与验证成本。

### 1.1 为什么当前不急于引入模型权重微调？

截至 2026-12-11，`v0.2.0`（同步存储域 + 第一版 C99 原生后端）及 `v0.3` 前置排雷（`Ref-0`～`Ref-4b`、`Std-Found-1`～`5`）已全部收官，项目正全面推进 `v0.3`（`M0.3.1` `P-02`/`P-39`/`P-06 v2`/`P-18`/`P-23` 与第一版官方 `library/std` 正式建设，见 [`MEMORY.md`](../../MEMORY.md) §1 与 [`next_full_implementation_plan.md`](./next_full_implementation_plan.md)）。在此节点仍暂不急于启动模型权重微调，原因有三：

1. **表面与标准库尚未完全凝固**：`v0.3` 仍将合入 `iter fn`/`into_iterate` 迭代器、`P-06 v2`（$2\times 2$ 字符串插值 + `FmtWrite`/`Display`/`Debug`）、`P-02` C FFI 及 `library/std` 正式版 API，过早微调会把过渡期写法刻入模型权重，后续规范收口时产生高昂的“去遗忘（Unlearning）”成本；
2. **缺乏真实工程规模的黄金语料**：现有 `compiler/tests/spec_corpus/`（2,500+ 条）偏重单点语法/错误码探针，短小精悍但缺少几百行级真实模块设计与跨函数所有权协作样本；
3. **现成大模型配合精准 Skill 已具备高可用冷启动能力**：在先导实验 [`T-20261128-ai-coding-skill-v1`](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) 中，仅凭精炼的 [`jenny-coding` Skill](../../.agents/skills/jenny-coding/SKILL.md)（`v1.2`）与[现行语法卡](../../benchmarks/eval/jenny_syntax_card.md)，通用大模型在完全隔离的干净沙箱内：
   - 首轮 8 道题（`v1.0`）静态 `check` **实测 `Pass@1 = 6/8 (75.0%)`、`Heal@2 = 8/8 (100.0%)`**，历史废止语法幻觉 `0/8`；
   - 针对首轮暴露的摩擦点补强 Skill 至 `v1.1`/`v1.2` 后，次轮 4 道全新高难留出题（覆盖 `BumpArena`、`handle(own)`/`borrow`、显式 `*` 解引用、Tier-2 错误并集与恢复）静态 `check` + `jrt` 参考执行 **实测 `Pass@1 = 4/4 (100.0%)`（首稿 0 错误 0 警告）**；
   - 同时反向揪出了 4 项编译器/`jrt` 既有实现缺口（泛型零参关联函数、`arena str` 比较、`Vec<arena T>` 字典发射、错误并集单行测试断言），证明“先用现成大模型干真实活、以摩擦反哺语言和工具链”收益极高。

### 1.2 三阶段演进总路线（与语言里程碑严格咬合）

基于上述判断，确立**“先上下文与语料工厂，后蒸馏对齐，再编译器闭环强化学习”**的三阶段演进路线：

```mermaid
flowchart LR
    P1["阶段一（v0.2 尾声 ~ v0.3 M0.3.2）<br/>零权重训练：上下文/Skill 工程<br/>+ 三线编排打造 std 语料与摩擦工厂"] --> P2["阶段二（v0.3 M0.3.2 ~ M0.3.3）<br/>语法与 std v1 冻结后：<br/>开源代码底座 SFT 蒸馏 + 离线 DPO"]
    P2 --> P3["阶段三（v0.4 ~ v1.0）<br/>C99 快速后端 + 并发落成后：<br/>编译器闭环 RLVR / GRPO 与自举工厂"]
```

| 阶段 | 对齐里程碑 | 核心技术手段 | 模型策略 | 核心交付物 |
| :--- | :--- | :--- | :--- | :--- |
| **阶段一：上下文工程与 `std` 语料/摩擦工厂** | `v0.2` Wave 2/3 → `v0.3` `M0.3.2` | `jenny-coding` Skill + 语法卡 + 扩展版三角色编排器（盲盒测试隔离 + CLI 遥测） | **不改权重**；设计/验收用强推理模型，编码用廉价快速模型（+ 多模型横向探针） | ① 生产级 `library/std` 模块群；② 迭代成熟的 Skill 与 `fixRecipe`；③ `ai_friction.md` 台账；④ SFT / Self-Heal / DPO 三大黄金语料库 |
| **阶段二：冷启动蒸馏（SFT）与偏好对齐（DPO）** | `v0.3` `M0.3.2` 冻结 → `M0.3.3` PL-LLM 评测 | 指令微调（LoRA / 全参 SFT）+ 基于首稿报错/终稿通过天然配对的离线 DPO | 开源代码模型三档：`3B`（端侧快检）、`7B`–`14B`（主力底座）、`32B`（上限对照） | ① `Jenny-Coder-v0.3` 开源权重（LoRA/Merged）；② 五大指标（TCR/ECC/Pass@1/Heal@k/SHR）系统消融实验报告 |
| **阶段三：编译器闭环强化学习（RLVR）与软件工厂** | `v0.4` 并发落成 → `v1.0` 自举里程碑 | 基于可验证编译器/运行期/ASan 信号的在线 GRPO / RLVR + 课程学习 | 在阶段二底座上进行多轮 Tool-use RL（`write -> jenny check -> heal`） | ① 高直觉 `Jenny-Coder-v1.0` 专有模型；② 多角色自治流水线参建自举编译器 `jennyc` 组件 |

---

## 2. 五大核心评测指标体系（贯穿三阶段统一标尺）

遵循 [`project_discipline.md`](../rules/project_discipline.md) 第 1 条与 [`AGENTS.md`](../../AGENTS.md) 铁律 7（无实测数据一律标注“目标值（待实测）”），全周期统一采集以下五项硬指标：

| 指标缩写 | 指标名称 | 精确测量定义 | 当前实测基线（先导 12 题） | 阶段一末目标 | 阶段二末目标 | 阶段三末目标 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TCR** | Token 压缩比 | 同等语义任务下 Jenny `.jni + .jn` 相对 Rust / Go 实现的 Tokenizer 编码长度比值 | 待跨语言同题对标（待实测） | 建立 `std` 20+ 模块基准值（待实测） | 验证契约与实现分离下有效输出 Token 节省 ≥ 15%（目标值，待实测） | 在复杂异步/多域工程维持同等优势（目标值，待实测） |
| **ECC** | 有效上下文容量 | 单次上下文窗口可装入的外部依赖接口规模（仅注入依赖 `.jni` 摘要 vs 注入完整源码） | 待多模块包实测 | 单上下文装载 ≥ 30 个 `std` 子模块 `.jni` 零截断（目标值，待实测） | SFT 模型零样本跨 20+ 模块接口精确调用率 ≥ 90%（目标值，待实测） | 支撑 `jennyc` 子系统级跨包协同（目标值，待实测） |
| **Pass@1 / Heal@k** | 首稿通过率与 $k$ 轮自愈率 | 物理剥离 `jenny_test` 盲盒下，首稿及经 $k$ 轮 `--ai-json` 反馈后通过 `check` + 完整 `jenny_test` + 留出探针的比例 | 先导次轮 4 题强模型 `Pass@1 = 4/4 (100%)`；廉价快模型待实测 | 廉价快模型 + Skill：`Pass@1 ≥ 65%`、`Heal@3 ≥ 92%`（目标值，待实测） | `7B–14B` SFT+DPO（无长提示词）：`Pass@1 ≥ 80%`、`Heal@3 ≥ 95%`（目标值，待实测） | RLVR 模型：`Pass@1 ≥ 90%`、`Heal@2 ≥ 98%`（目标值，待实测） |
| **SHR** | 语法与规则幻觉率 | 首稿出现废止语法（如 `::`、`let`、`&mut`、品牌 `'a`、`match =>`）或未登记属性/内建的样本占比 | 先导 12 题实测废止语法幻觉 `0/12 (0.0%)` | 廉价快模型首稿 `SHR ≤ 5%`（目标值，待实测） | SFT+DPO 后首稿 `SHR ≤ 1%`（目标值，待实测） | 首稿 `SHR < 0.5%`（目标值，待实测） |
| **HCS** | 人类审阅清晰度与契约对齐度 | 验收线对 `.jni` 契约完整性、零冗余拷贝、无滥用 `@safe`/`@unsafe` 的结构化评分通过率 | 待规模化统计 | 合入 `std` 代码验收一次通过率 ≥ 85%（目标值，待实测） | 生成代码零未授权 `@unsafe`、零隐藏内存泄漏（目标值，待实测） | 生产级可维护性与确定性安全（目标值，待实测） |

---

## 3. 分阶段详细技术方案

### 3.1 阶段一：上下文工程、分步库生态实战与语料/摩擦工厂（当前 ～ `v0.3` 后半段）

> 执行细则详见现行计划 [`2026-12-08_std_foundation_remediation_plan.md`](./archive/2026-12-08_std_foundation_remediation_plan.md) 与设计真值 [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)（一期历史方案已归档至 [`2026-11-28_phase1_std_construction_plan.md`](./archive/2026-11-28_phase1_std_construction_plan.md) 与 [`2026-11-28_orchestrator_std_extension_plan.md`](./archive/2026-11-28_orchestrator_std_extension_plan.md)）。

阶段一在**不改动任何模型权重**的前提下，按角色开放程度进一步拆为前后衔接的两个子阶段，形成严密的控制变量实验与全链路语料采集：

1. **阶段 1A（`library/std` 核心打造期 —— 人工冻结 `.jni` + `frozen_jni` 一次性打包小模型盲写 `.jn` + 强验收）**：
   - **蓝图冻结（人工主导交互共创，2026-12-08 Pilot 复盘转向）**：标准库公共接口退离自动 `DESIGNING` 流水线，按 [`std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）与 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 在人工交互会话中整体精雕冻结全英文 `<mod>.jni`（`jenny_decl`、`requires`/`ensures`、`C5` 预算声明、高强度隐藏 `jenny_test`）并先行合入 `develop`；
   - **编码线（廉价快速小模型 / 多模型矩阵 · `frozen_jni` `packed_loop` 一次性打包投喂）**：由编排器主控校验 `.jni` 已冻结后，将 `[刷新后 jenny-coding 核心卡 + 按 import 提取的上游 .jni 声明段 + 连围栏置空剥离 jenny_test 的目标 .jni]`（预估约 `4k ~ 7k` Tokens，待实测）**一次性喂给小模型**；在提示词中明确禁止访问外部文件，若遇到上下文信息缺失或契约矛盾则允许直接输出 `report_issue` 问题清单而不强求完稿（严禁自动修改 `.jni`）；正常输出 `.jn` 时由主控在任务 Worktree 原位代跑 `jenny check --ai-json` 与隐藏测试黑盒摘要驱动多轮纯对话自愈；
   - **验收线（异构前沿旗舰大模型）**：还原原版 `jenny_test`，通过已升级的 `tools/std_test/`（`C1`～`C6` 含 C99 64/32 位 + ASan/UBSan + `C5` 零意外分配/复杂度硬预算 + `R-Std-7` 零 CJK 门禁）、随机状态序列差分测试与边界留出探针把关质量，并对小模型全量尝试记录 `attempts.jsonl` 做逐条五向摩擦归因。
2. **阶段 1B（`std` 初成后的其他库扩展期 —— 逐步下放：`小模型设计 .jni + 小模型实现 .jn + 强验收双向守门`）**：
   - 待 `library/std` 基本建立、Skill 与编译器 `fixRecipe` 经阶段 1A 打磨收敛后，转向建设外围库；
   - 利用 Jenny **ECC（有效上下文容量）** 优势，将已建成的 `std/*.jni` 公共签名索引与库需求规格书一次性注入上下文，**把模块拆分、`.jni` 蓝图设计与 `.jn` 代码实现逐步都开放给廉价小模型去处理**；
   - 前沿大模型退居最终验收守门员，执行**双向审查**（既用对抗探针验 `.jn` 实现，更严审小模型写的 `.jni` 契约是否偷懒漏写 `ensures` 或边界不清），从而进一步观测小模型用 Jenny 做架构与契约设计的能力，并额外收获宝贵的“需求规格 $\rightarrow$ `.jni` 契约设计（含弱契约修正 DPO）”训练语料。
3. **为什么坚持让廉价快速小模型承担主体实战？**
   - **经济性与缓存红利**：`packed_loop` 静态前缀同批恒定，可充分利用云端 Prompt Cache 与常驻本地模型的 KV Cache（实际缓存命中率与成本降幅为目标值，待实测统计）；
   - **高灵敏度摩擦探针**：旗舰大模型往往靠强推理硬绕过别扭语法或含糊报错，掩盖设计问题；廉价小模型则会忠实在每一处反直觉语法、歧义报错或文档盲区暴露摩擦，提供最真实的语言人机工程学改进信号与“报错 → 修复”自愈轨迹。
4. **五类自动化沉淀语料（阶段二直接燃料）**：
   - **流 A1（SFT 契约→实现流，阶段 1A+1B）**：`<最小契约提示 + 依赖 .jni 声明 + 脱敏目标 .jni>` $\rightarrow$ `<通过独立验收的 .jn 终稿>`；
   - **流 A2（SFT 需求→蓝图契约设计流，阶段 1B 新增）**：`<库需求规格 + std/*.jni 签名索引>` $\rightarrow$ `<通过双向验收的高契约密度 .jni>`；
   - **流 B（Multi-turn 编译器纯对话自愈轨迹流）**：`packed_loop` 产出的零工具废话对话链（`seq = 1` 首稿 $\rightarrow$ `--ai-json` 真实诊断与 `fixRecipe` $\rightarrow$ 修复终稿）；
   - **流 C（DPO 正负偏好对流）**：包含实现级偏好对（终稿 `.jn` vs 首稿报错/被隐藏测试击穿的 `.jn`）与阶段 1B 契约级偏好对（验收通过 `.jni` vs 小模型首稿弱契约 `.jni`）；
   - **流 D（规范公理与反例判别 QA 流）**：由 `compiler/tests/spec_corpus/` 2,500+ 条正反例与 `formal/vectors/*.json` 冻结派生向量转写的判别与修复推理问答。

---

### 3.2 阶段二：开源代码底座冷启动蒸馏（SFT）与离线偏好对齐（DPO）（`v0.3` `M0.3.2` ～ `M0.3.3`）

#### 3.2.1 准入前提（缺一不开训）
1. **语言表面稳定**：`v0.3` 的 `M0.3.1`（`iter fn`/`into_iterate`、`P-18`、`P-06 v2` 字符串插值与 `FmtWrite`/`Display`/`Debug`、`P-02 v3.2` C FFI、`P-39 v1.2` `InlineBuf`）全部合入并冻结，`grammar-check` / `diag-check` / `builtin-check` 连续稳定；
2. **语料规模达标**：阶段一累计沉淀不少于 **80～120 个高复杂度模块/任务单元**（含 `library/std` 全模块、算法扩展题集与多域实战案例）、不少于 **1,500 条真实/合成编译器自愈轨迹**与 **2,500+ 条规范正反例判别样本**（均为目标值，待实测统计）。

#### 3.2.2 数据增强与清洗管线（Synthetic Amplification & Compiler Sieve）
仅靠手写与 `std` 模块数量仍有限，阶段二启动前用自动化管线做 **10× 编译器筛洗扩增**（零人工脏数据）：
1. **蓝图演化合成（Blueprint Evol-Instruct）**：以 `std` 和 `benchmarks/` 真实 `.jni` 为种子，驱动强模型按五存储域（值域 / `heap` / `BumpArena` / `handle(own)` / `gc`）和错误层级（Tier-1 `T ! E` / Tier-2 并集 / Tier-3 `T!`）生成多样化业务子问题 `.jni`（如协议解析器、小型字节码虚拟机、图/树调度器、事务内存缓存），要求每个生成蓝图自带不少于 8 条边界 `jenny_test`；
2. **双盲采样 + 确定性筛子**：用多模型对合成 `.jni` 采样 $N=8$ 份 `.jn` 候选，**只有 100% 通过 `jenny check`（0 错误 0 警告）+ `jenny run --strict-handles` + C99 后端 `ASan/UBSan` 编译运行**的样本才准许进入 SFT 正样本池，未通过但最终自愈成功的轨迹进入流 B/C。

#### 3.2.3 三档模型梯队与训练配方
结合项目硬件环境（本机 RTX 3050 4GB 已备 Ollama 小模型验证环境 + 按需租用单机 A100/H100 云算力）：

| 档位 | 代表开源底座（开训时取最新同级 SOTA） | 训练方式 | 定位与部署场景 |
| :--- | :--- | :--- | :--- |
| **端侧快检档（`3B`）** | `Qwen2.5-Coder-3B` / 同级最新 `3B–4B` | QLoRA / 全参微调（单卡低成本） | 本机笔记本 Ollama 毫秒级离线补全、语法卡/数据集烟雾验证 |
| **主力工程档（`7B–14B`）** | `Qwen2.5-Coder-7B / 14B` 或 `DeepSeek-Coder` 同级 | Stage 2A 全参/高秩 LoRA SFT $\rightarrow$ Stage 2B 离线 DPO | 日常编码线主力 Worker、PL-LLM 论文核心消融实验对象 |
| **上限对照档（`32B`）** | `Qwen2.5-Coder-32B` | LoRA SFT + DPO | 复杂跨模块重构、冲击闭源旗舰模型 `Pass@1` 对标基线 |

- **Stage 2A（多任务混合 SFT）**：按 `50% 蓝图→实现 (流 A) + 25% 编译器多轮自愈 (流 B) + 15% 规范诊断推理 (流 D) + 10% 由 .jn 反向提炼高契约 .jni 蓝图` 混合训练。**关键设计**：训练时仅注入精简版版本锚定系统提示（`Jenny v0.3`），将 `jenny-coding` Skill 的冗长规则内化进模型权重，大幅释放推理上下文窗口；
- **Stage 2B（离线 DPO 消除跨语言负迁移）**：使用流 C 的 `(blueprint, chosen_jn, rejected_jn)` 偏好对进行 1～2 Epoch 低学习率 DPO，专门压制模型在高并发长上下文下退回 Rust `&mut`/`::`/`match =>` 或遗漏调用点 `own` 的顽固旧习惯。

#### 3.2.4 反事实对照实验设计（对齐 `M0.3.3` PL-LLM 评测）
在严格物理隔离的留出评测集（`benchmarks/seed_10/` 升级版 + 30 道全新跨内存域工程题，训练期零接触）上跑五组对照：
1. `Zero-Shot + 极简语法卡`（基线 0）；
2. `通用底座 + jenny-coding Skill v1.x`（阶段一成果基线）；
3. `SFT 单轮生成`（检验权重内化效果与提示词压缩率）；
4. `SFT+DPO + 编译器 --ai-json 3 轮闭环`（检验工具协同上限）；
5. `同底座模型在同题 Rust / Go 实现上的 Pass@1 & Heal@3 & TCR`（检验 Jenny 语言设计对大模型的原生友好度假说）。

---

### 3.3 阶段三：编译器闭环强化学习（RLVR / GRPO）与多角色软件工厂（`v0.4` ～ `v1.0`）

#### 3.3.1 为什么 Jenny 是天然理想的 RLVR（Reinforcement Learning with Verifiable Rewards）试验场？
传统语言（Python / C++ / TS）做代码 RL 最大的痛点是**奖励黑客（Reward Hacking）**：模型可以通过 `unsafe` 强转绕过检查、泄露内存换取测试通过、硬编码返回值、甚至读写宿主机文件作弊。Jenny 的四重语言级确定性门禁在架构上封死了作弊空间：

1. **物理双区隔离（`.jni` vs `.jn`）**：训练 Rollout 环境只挂载 `.jni` 的 `jenny_decl` 区，验收测试 `jenny_test` 与对抗探针在模型不可见的评测器进程内注入运行；
2. **包级静态效果封顶（`allow_effects`）**：纯算法/容器题的 `Tapestry.toml` 设 `allow_effects = []`，任何试图调用文件、网络、环境变量或未授权 `@unsafe` 的代码在静态检查期直接被 `E0204` 拦截判负，无需复杂容器沙箱即可静态防越权；
3. **契约与不变量内建（`ensures` / `invariant`）**：不仅测离散输入输出，还能在运行期校验结构不变量与后置条件；
4. **双轨零容忍内存预言机**：`jrt` 参考执行精确捕获悬垂句柄、轻微级存活 guard 冲突（`--strict-handles`）与未释放资源；C99 原生后端（`M0.2.3`）配合 `clang -fsanitize=address,undefined`（`v0.4` 起加 `thread`）以百毫秒级速度验证零内存越界与零数据竞争。

#### 3.3.2 分层可验证奖励函数（Hierarchical Verifiable Reward）
对每条模型采样生成的候选实现 $y$（单轮或最多 $K=3$ 轮编译器交互轨迹），定义无主观偏见的确定性奖励 $R(x, y) \in [-1.0, +1.0]$：

$$R(x, y) = R_{\text{gate}}(y) + R_{\text{test}}(y) + R_{\text{mem}}(y) + R_{\text{eff}}(y)$$

- **静态门禁阶梯 $R_{\text{gate}}$**：
  - 词法/语法解析失败（`E0105` 等）或修改了禁改文件：$-1.0$（立即终止）；
  - 语法解析通过但静态类型/所有权/效果检查失败：$-0.4 + 0.2 \times \max(0, 1 - \frac{N_{\text{err}}}{10})$（提供平滑梯度引导模型减少静态错误）；
  - 静态 `jenny check` 零错误通过（含配对一致性 `E0107`/`E0108`）：$+0.2$（若零警告 `W` 码额外 $+0.05$）。
- **盲测与留出探针通过率 $R_{\text{test}}$**（仅静态通过后激活）：
  - 基础蓝图 `jenny_test` 全部通过 $+0.3 \times \frac{N_{\text{pass}}}{N_{\text{total}}}$；
  - 留出对抗探针与随机状态序列测试全部通过额外 $+0.3$（任何一条 `violation` / `fault` / `fail` 则清零该项）。
- **内存洁净与契约守恒 $R_{\text{mem}}$**（仅测试全过激活）：
  - `--strict-handles` 零轻微级句柄事件、零泄漏、零未声明 `@safe` 越界、C99 `ASan/UBSan` 零报错：$+0.15$；否则 $-0.5$。
- **自愈轮次与简洁度奖励 $R_{\text{eff}}$**（仅上述全满激活）：
  - 首稿一次全过（`attempt = 1`）奖 $+0.05$；每多消耗一轮编译器反馈扣 $0.02$，激励模型将编译器的静态所有权心智模型直接内化到首稿推理（Chain-of-Thought）中。

#### 3.3.3 在线 GRPO 课程学习与 `v1.0` 自举实战
1. **Level 1（单模块纯同步多域强化）**：在值域、`heap`、`BumpArena`、`handle(own)`、`gc` 五域题目上做组相对策略优化（GRPO，$G=8$ 采样/题），消除残余所有权与借用重入错误；
2. **Level 2（跨模块包工程与迭代器/格式化协同）**：多文件包任务，训练模型阅读上游 `.jni` 契约并编写下游模块；
3. **Level 3（`v0.4` 结构化并发 `Fiber` / `Send` / `Sync` 与确定性仿真）**：引入 `DeterministicSim` 种子调度与 `TSan` 作为并发正确性预言机，训练模型写出零死锁、零数据竞争的异步纤程代码；
4. **终极实战检验（`v1.0` 自举编译器 `jennyc`）**：将训练成熟的 `Jenny-Coder` 接入三线编排器，实际承担 [`roadmap_v1.0.md`](../roadmap/roadmap_v1.0.md) 中用 Jenny 重写编译器词法、语法、诊断渲染与部分遍（Pass）的编码任务。

---

## 4. 统一语料资产 Schema 与防污染治理铁律

所有阶段由编排器采集与导出的语料统一采用 UTF-8 无 BOM JSONL 格式，Schema 版本化管理（存储在本地 `.orchestrator/corpus/`，经脱敏与去重后归档至独立数据集目录或专用数据分支）：

### 4.1 四张核心数据表结构

1. **`sft_blueprint_impl.jsonl`（蓝图→实现单轮监督数据）**
   ```json
   {
     "schema_version": 1,
     "sample_id": "std-slice-binary_search-a1b2c3d4",
     "spec_commit": "318dcbd3",
     "pkg_policy": { "gc_policy": "forbid", "allow_effects": [] },
     "dependency_blueprints": ["library/std/cmp.jni#decl"],
     "blueprint_decl_md": "<剥离 jenny_test 后的完整 .jni 文本>",
     "accepted_impl_jn": "<通过独立验收合入的 .jn 全文>",
     "verification": {
       "check_zero_diag": true,
       "strict_handles_pass": true,
       "blueprint_tests_passed": 12,
       "holdout_probes_passed": 18,
       "c99_asan_pass": null
     }
   }
   ```
2. **`traj_self_heal.jsonl`（编译器反馈多轮自愈轨迹）**
   ```json
   {
     "schema_version": 1,
     "trajectory_id": "traj-T-20261201-std-slice-01",
     "spec_commit": "318dcbd3",
     "coder_model": "claude-haiku-4-5-low",
     "blueprint_decl_md": "<剥离 jenny_test 后的 .jni>",
     "turns": [
       {
         "attempt": 1,
         "draft_jn": "<首稿 .jn>",
         "cmd": "jenny check slice.jn --ai-json",
         "exit_code": 1,
         "diagnostics": [{ "code": "E0201_MISSING_CALLSITE_OWN", "line": 42, "fixRecipe": "..." }]
       },
       {
         "attempt": 2,
         "draft_jn": "<修复后 .jn>",
         "cmd": "jenny check slice.jn --ai-json",
         "exit_code": 0,
         "diagnostics": []
       }
     ],
     "final_accepted": true,
     "heal_rounds": 1
   }
   ```
3. **`pref_dpo_pairs.jsonl`（离线偏好对齐数据）**
   - 字段：`{ schema_version, pair_id, spec_commit, prompt_blueprint, chosen_jn, rejected_jn, rejected_reason_codes: ["E0201", ...], failure_stage: "check" | "hidden_test" | "holdout_probe" }`。
4. **`friction_events.jsonl`（语言/工具链/模型摩擦事件流）**
   - 字段：`{ schema_version, event_id, batch_id, task_id, coder_model, attempt_seq, diag_codes, category: "SKILL_GAP" | "DIAG_RECIPE_WEAK" | "COMPILER_DEFECT" | "SPEC_ERGONOMICS" | "MODEL_FLOOR", root_cause, action_taken, ledger_id }`。

### 4.2 三条防污染与数据质量铁律

1. **留出评测集物理硬隔离**：`benchmarks/seed_10/`、先导实验留出题以及每波次专门划出的 `20%` 留出模块严禁进入任何 SFT / DPO / RL 训练集；导出脚本按文件路径与 AST 结构哈希双重去重拦截；
2. **规范演化可重放筛洗（Spec-Commit Pinning & Re-Sieve）**：每条样本强制记录 `spec_commit` 与隐藏验证测试包。一旦后续提案修改了任何语言规则，训练前跑一次全量 `reverify_corpus.ts`，凡在新版编译器下不再零诊断通过的历史样本自动剔除或迁移重验，确保模型权重 **100% 只学现行有效规范**；
3. **禁止将未过独立验收的代码入正样本库**：仅 `PREFLIGHT` 跑绿但被 `ACCEPTING` 对抗探针检出边界 bug 或契约违例的 `.jn`，只能作为 `pref_dpo_pairs.jsonl` 的 `rejected` 负样本，绝不混入 `chosen` 正样本。

---

## 5. 里程碑排期与阶段准出总表

| 阶段与子节点 | 启动前置条件 | 关键动作 | 准出门禁（全部实测核验） |
| :--- | :--- | :--- | :--- |
| **Phase 1.0：编排器一期基建与前置地基清障** | ✅ **已验收收官（2026-12-10）** | `Orch-Std-1`～`4`、`JrtProfiler` + `std_test` 与 `Std-Found-1`～`5`（含 `frozen_jni`、`C6`/`C5`/`R-Std-7` 硬门禁、`P-42`、Skill 刷新）全部合入 | 编排器与双后端门禁就绪，正式解锁首批正式版 `.jni` 人工共创冻结 |
| **Phase 1A：`std` 正式版打造（`v0.3`）** | `v0.3` 启动且 Phase 1.0 完成（当前就绪） | 人工交互共创冻结全英文 `.jni` + 廉价小模型 `frozen_jni` `packed_loop` 盲写 `.jn` + 异构前沿大模型与 `std_test` 双后端验收，分两批完成全部 `std` 正式版模块 | `M0.3.2` `library/std v1` 准出通过；Skill 与诊断迭代收敛；建立小模型静态与功能 `Pass@1` / `Heal@k` 实测基线 |
| **Phase 1B：其他库扩展与设计下放** | `library/std` 核心模块初步建立 | 开启编排器第二阶段（`pkg_factory`），逐步把外围库的 `.jni` 设计与 `.jn` 实现一并开放给小模型，强模型双向验收 | 验证 ECC 上下文容量假说；补齐“需求→`.jni` 设计”语料流；语料规模达阶段二开训门槛 |
| **Phase 2：开源模型 SFT + DPO 与消融评测** | `v0.3` 语法与 `std v1` 冻结 | 10× 蓝图演化合成与编译器筛洗；训练 `3B` / `7B–14B` / `32B` 模型；完成五组反事实消融实验 | 产出 `M0.3.3` PL-LLM 实证评测报告与开源微调权重 |
| **Phase 3：编译器闭环 RLVR 与自举协同** | `v0.4` 并发规范与原生后端成熟 | 搭建百毫秒级 C99+ASan/TSan RLVR 奖励环境；执行三级课程 GRPO；投入 `v1.0` `jennyc` 自举开发 | 支撑 `roadmap_v1.0.md` 自举编译器核心模块高一次通过率交付 |

---

## 6. 顶层决策记录（2026-11-29 用户确认，实测几轮后复评）

1. **阶段一编码线模型与缺口直报策略**：采用一次性上下文打包投喂（`packed_loop`，提示词禁止外部文件访问，不强求工具硬限制），本机 Ollama 小模型 + 授权云端快模型双轨观察；若打包上下文缺失或遇到流程摩擦，允许模型直接输出 `report_issue` 问题清单而不强求完稿。
2. **测试门禁与语料归档口径**：`std` 生产走专门针对性轻量级测试（具体测试方案另立独立文档设计，不捆绑耗时全量回归）；运行期原始快照留 `.orchestrator/`，脱敏精标金集（`< 20MB`）落 `benchmarks/corpus/`。
3. **阶段二底座方向**：待阶段一语料达标进入 `v0.3` 微调窗口时，优先围绕覆盖 `3B / 7B / 14B / 32B` 全尺寸梯度的开源代码模型家族（如 `Qwen-Coder` 同级最新底座）开展实验。
