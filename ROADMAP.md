# 🗺️ Spinning Jenny (`Jenny`) 工程演进路线图 (Master Roadmap `v0.1 -> v1.0`)

> **文档定位**：本文件是 **Jenny 编程语言** 从最小契约原型（`Jenny-Nano v0.1`）迈向工业级 AI 原生系统语言（`Jenny v1.0`）的全局工程作战沙盘与里程碑追踪表。  
> **双轨协同原则**：Jenny 的演进由 **“编译器工具链轨（Compiler Track）”** 与 **“大模型验证及训练轨（PL-LLM Track）”** 双轨交织驱动。  
> **工程纪律**：每一个 Stage 与 Milestone 的推进，必须严格遵循 [`AGENTS.md`](./AGENTS.md) 规定的 **`plan` (`docs/plan/`) $\rightarrow$ `log` (`docs/log/`) $\rightarrow$ `tests` (`docs/tests/`)** 闭环研发铁律，未达标严禁跨阶段膨胀。

---

## 1. 全局五阶双轨演进沙盘 (5-Stage Dual-Track Panorama)

```mermaid
flowchart TB
    subgraph CompilerTrack["🛠️ 第一轨：编译器与语言特性演进轨 (Compiler & Runtime Track)"]
        direction LR
        S0["🟢 Stage 0 (v0.1): Jenny-Nano\n【文学化契约核 + C99 沙箱】\n✅ 已完成 (TCR=0.756, 11/11 拦截)"]
        S1["🟢 Stage 1 (v0.2): Jenny-Flow\n【三层错误截断 + 线性控制流】\n✅ 已完成 (4层调用链 TCR=0.529, 12/12 编译通过)"]
        S2["🟢 Stage 2 (v0.3): Jenny-Mem\n【双轨内存 *T/^T + 三态借用检查】\n✅ 已完成 (Mem-Bench-5 TCR=0.660, 5/5 变异拦截)"]
        S3["🟢 Stage 3 (v0.4): Jenny-Spin\n【Trait/delegate + @spin 白盒元编程】\n✅ 已完成 (DSL 实现层 11.37x 压缩, .spun/ 100% 落盘)"]
        S4["🟢 Stage 4 (v1.0): Jenny-Native\n【C99 原生后端 + .jni ABI 防火墙 + 零胶水 C FFI】\n✅ 已完成 (24/24 模块编译通过, 热缓存 0.0ms, 3.38MB)"]
        S0 ==> S1 ==> S2 ==> S3 ==> S4
    end

    subgraph ModelTrack["🧠 第二轨：大模型验证与训练演进轨 (PL-LLM Validation & Training Track)"]
        direction LR
        M0["🟢 Phase 0: 静态 Token 经济学\n【TCR / ECC 静态评测 + 变异拦截】\n✅ 已完成 (12题省 27.1% Token, 74.3% 上下文)"]
        M1["🟢 Phase 1: 本地模型部署与 In-Context 验证\n【Ollama qwen2.5-coder:3b 盲写与自愈实测】\n✅ 已完成 (Pass@1=66.7%, Heal@2=100%, &幻觉=0%)"]
        M2["🟢 Phase 2: 双轨内存实证对比与 SFT 语料基线\n【Mem-Bench-5 3B 实测 Heal@2=100% + B16 链表 Pass@1】\n✅ 已完成 (实现层省 74.5% Token)"]
        M3["🟢 Phase 3: @spin 白盒元编程与 3B 极限压缩实证\n【Spin-Bench-4 Pass@1=75%, Heal@2=100%】\n✅ 已完成 (DSL 实现层 TCR_impl=0.0879 / 11.37x)"]
        M4["🟢 Phase 4: 全栈 24 模块原生编译与 3B 自愈闭环\n【FullStack-App-3 Heal@2=100%, 24题全集 Heal@3=100%】\n✅ 已完成 (全局 TCR=0.6594, TCR_impl=0.2114)"]
        M0 ==> M1 ==> M2 ==> M3 ==> M4
    end

    S0 -.-> M0
    S1 -.-> M1
    S2 -.-> M2
    S3 -.-> M3
    S4 -.-> M4
```

### 全局阶段进度与双轨映射总表

| 阶段与版本号 | 代号与核心主题 | 编译器轨核心交付 (`compiler/` & `benchmarks/`) | 模型验证与训练轨定位 (`PL-LLM Track`) | 量化准出门禁 (Gate Criteria) | 当前状态 | 关联归档 (`plan` / `log` / `tests`) |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **Stage 0 (`v0.1`)** | **`Jenny-Nano`**<br>文学化蓝图与一等公民契约核 | • `compiler/jenny-nano`<br>• `benchmarks/seed_10` (`B01`~`B10`)<br>• `benchmarks/eval/measure_tokens.py` | **Phase 0：静态基线验证**<br>Tokenizer 压缩比、`.jni` 上下文节省率与契约防伪变异拦截 | • `TCR <= 0.85` (实测 **`0.7564`**)<br>• `ECC >= 65%` (实测 **`72.41%`** vs Rust)<br>• `19/19 @example` & `11/11` 变异拦截 | 🟢 **已完成** | [Plan 1](./docs/plan/stage0_jenny_nano_plan.md) · [Plan 2](./docs/plan/stage0_seed10_expansion_plan.md)<br>[Log 1](./docs/log/2026-10-17_stage0_kickoff.md) · [Log 2](./docs/log/2026-10-17_stage0_execution_log.md)<br>[Tests](./docs/tests/stage0_acceptance_criteria.md) |
| **Stage 1 (`v0.2`)** | **`Jenny-Flow`**<br>三层错误截断与线性数据流 | • `compiler/jenny-flow` (`jenny_rt.h` + `jenny_flow.py`)<br>• 16B `AnyError` + Error Trace RingBuffer<br>• `B11_layered_gateway` & `B12_stream_pipeline` | **Phase 1：本地模型部署与 In-Context 评测**<br>本机部署 Ollama `qwen2.5-coder:3b` (GPU 53.5 tok/s)，实测 6 题 **`Pass@1 = 66.67%`**、**`Heal@2 = 100.0%`**、`&` 幻觉率 **`0.0%`** | • 4 层调用链 `TCR <= 0.55` (实测 **`0.5288`**)<br>• 全集 12 题 `23/23 @example` & `13/13` 变异拦截<br>• 本地 LLM `Heal@2 = 100%` (`6/6`) | 🟢 **双轨全部完成** | [Stage 1 Plan](./docs/plan/stage1_jenny_flow_plan.md) · [Phase 1 Plan](./docs/plan/phase1_local_llm_eval_plan.md)<br>[Stage 1 Log](./docs/log/2026-10-17_stage1_execution_log.md) · [Phase 1 Log](./docs/log/2026-10-17_phase1_local_llm_eval_log.md)<br>[Stage 1 Tests](./docs/tests/stage1_acceptance_criteria.md) · [Phase 1 Tests](./docs/tests/phase1_local_llm_eval_report.md) |
| **Stage 2 (`v0.3`)** | **`Jenny-Mem`**<br>双轨内存 (`*T`/`^T`) 与三态借用 | • `jenny_rt.h` 双轨运行时 (`*T`, `*in(arena)`, `^T`)<br>• `jenny_flow.py` 静态借用/视图/能力检查 (`E0106`, `E0201`~`E0204`)<br>• 5 道借用噩梦基准 (`Mem-Bench-5`: `B13`~`B17`) | **Phase 2：跨语言生命期实证对比**<br>`Mem-Bench-5` 相比 Rust 总 **`TCR = 0.6597`**（实现层 **`TCR_impl = 0.2551`**），3B 模型实机 **`Heal@2 = 100% (5/5)`**，`B16` 双向链表首轮 `Pass@1` | • 内存安全静态拦截率 `100% (5/5)`<br>• `Mem-Bench-5` `TCR <= 0.72` (实测 **`0.6597`**)<br>• 全集 17 题 `33/33 @example` 全过 | 🟢 **已完成** | [Stage 2 Plan](./docs/plan/stage2_jenny_mem_plan.md) · [Cross-Lang Baseline](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md)<br>[Stage 2 Log](./docs/log/2026-10-17_stage2_execution_log.md)<br>[Stage 2 Tests](./docs/tests/stage2_acceptance_criteria.md) |
| **Stage 3 (`v0.4`)** | **`Jenny-Spin`**<br>零样板多态与 `@spin` 白盒纺纱 | • `jenny_flow.py` (`Jenny-Spin v0.4` 白盒展开器 + 16B `dyn Trait`)<br>• 3 大官方纱锭模板 (`fsm`, `codec`, `crud`) + `jenny --distill`<br>• `Spin-Bench-4` (`B18`~`B21`) + `.spun/*.spun.jn` | **Phase 3：声明式元编程 `11.37x` 压缩与 3B 自愈实测**<br>`Spin-Bench-4` 总 **`TCR = 0.4767`**，DSL 实现层 **`TCR_impl = 0.0879` (`11.37x`)**；本地 3B 模型实测 **`Pass@1 = 75% (3/4)`**、**`Heal@2 = 100% (4/4)`** | • 领域业务代码压缩比 `TCR_impl <= 0.10` (实测 **`0.0879` / `11.37x`**)<br>• `.spun/` 白盒展开与 `3/3` 变异拦截率 `100%`<br>• 全集 21 题 `41/41 @example` 全过 | 🟢 **已完成** | [Stage 3 Plan](./docs/plan/stage3_jenny_spin_plan.md)<br>[Stage 3 Log](./docs/log/2026-10-17_stage3_execution_log.md)<br>[Stage 3 Tests](./docs/tests/stage3_acceptance_criteria.md) |
| **Stage 4 (`v1.0`)** | **`Jenny-Native`**<br>C99 原生后端、ABI 防火墙与零胶水 FFI | • AST $\rightarrow$ C99 原生后端 (`JN_RESTRICT` + `clang -O3`)<br>• `.jni` ABI 防火墙与 `.jenny-cache/` CAS 缓存<br>• 零胶水 `import c` / `@repr(C)` / `.as_raw_ptr()` (`E0401`~`E0403`)<br>• `FullStack-App-3` (`B22`~`B24`) | **Phase 4：24 模块全栈实证与 3B 自愈收官**<br>全集 24 题总体 **`TCR = 0.6594`**、**`TCR_impl = 0.2114`**（省 **78.9%** 实现 Token）、**`ECC = 65.39%`**；3B 模型在 Stage 4 实现 **`Heal@2 = 100% (3/3)`**，零 FFI 裸指针幻觉 | • 增量热缓存命中率 `100%` (`0.0 ms`)，24 模块二进制共 `3.38 MB`<br>• 全集 24 题 `48/48 @example` & `13/13` 变异拦截 `100%`<br>• 本地 3B 模型 `Heal@2 = 100% (3/3)` | 🟢 **已完成** | [Stage 4 Plan](./docs/plan/stage4_jenny_native_plan.md)<br>[Stage 4 Log](./docs/log/2026-10-17_stage4_execution_log.md)<br>[Stage 4 Tests](./docs/tests/stage4_acceptance_criteria.md) |

---

## 2. 为什么模型验证与训练按此节奏介入？（核心工程逻辑）

1. **为什么在 Stage 1 完成后立即部署本地大模型做 In-Context 验证（不改权重）？**
   * 当 Stage 1 完成后，Jenny 的日常业务与系统表达力（`.jni`/`.jn` 契约、三态参数语法、三层错误截断 `T!`、`is`/`guard` 线性流、管道 `|>`）已趋于完整。
   * 此时在本地部署开源代码大模型（如通过 Ollama 部署 `qwen2.5-coder:3b`），仅提供一份 **389 Token 的 Jenny 语法速查卡（System Prompt）** 与 `jenny skeleton` 骨架，让模型盲写 `B01` ~ `B17` 的 `.jn` 实现。
   * **核心收益（已通过实证验证）**：无需消耗训练算力，即可测出原生态基座模型的真实 **报错热力图（Error Heatmap）**——我们在 `qwen2.5-coder:3b` 上实测发现 `&` 引用幻觉率为 **`0.0%`**，最高频习惯是写 `let` 与分号 `;`，并据此新增了 `jenny skeleton`、同名字段初始化简写、`guard cond else Err` 简写与 `E0108_MISSING_ENSURES_FIELD_MUTATION` 静态契约路径检查，直接达成 **`Pass@1 = 66.67%`、`Heal@2 = 100.0%`**！
2. **为什么首次修改权重的微调（QLoRA SFT）定在 Stage 2？**
   * Stage 2 引入了双轨内存（`*T` vs `^T`）与三态参数静态检查器（`x: T` / `mut` / `own`），至此 Jenny 的核心语法已 **90% 冻结**，不会再发生破坏性语法变动。
   * 同时，开源基座模型受海量 Rust 预训练语料影响，面对系统级任务时极易产生“肌肉记忆幻觉”（偷写 `&mut self` 或 `<'a>`）。此时用编译器自动过滤生成的 2,000 ~ 5,000 条黄金 `(.jni, .jn)` 样本跑一次轻量级 **QLoRA SFT**，只需几小时即可彻底洗掉 Rust 引用符号负迁移。
3. **为什么 DPO 与全量 RLVR (GRPO) 分别放在 Stage 3 和 Stage 4？**
   * **Stage 3 (DPO)**：有了 Stage 1~2 积累的大量“模型首次编译失败 $\rightarrow$ 经 `--ai-json` 修复成功”的真实结对轨迹，天然构成高质量的 `(Prompt, Rejected, Accepted)` 偏好数据集，用 DPO 能让模型学会“一次写对契约”并主动使用 `@spin dsl` 实现 10 倍代码压缩。
   * **Stage 4 (RLVR / GRPO)**：当编译器具备毫秒级增量构建能力且语法 100% 冻结后，将 `jennyc` 作为强化学习的实时沙箱环境，按 **编译通过 + `@example` 全过 + 契约覆盖 + Token 最短** 四维奖励信号进行 GRPO 强化学习，锻造出终极的 `Jenny-Coder` 专属模型。

---

## 3. 分阶段详细里程碑拆解 (Detailed Stage Checklists)

### 🟢 Stage 0 (`v0.1`)：`Jenny-Nano` 最小可行契约核（已完成 ✅）

> **参考规范**：[模块二](./docs/design/specs/02_types_and_adt.md)、[模块三](./docs/design/specs/03_syntax_and_control_flow.md)、[模块九](./docs/design/specs/09_literate_blueprint_and_contracts.md)

- [x] **M0.1：工程脚手架与研发宪章建立**
  - 初始化 Git 仓库，建立 [`AGENTS.md`](./AGENTS.md)、[`MEMORY.md`](./MEMORY.md)、[`README.md`](./README.md) 与 `docs/{design,plan,log,tests}` 闭环研发目录。
- [x] **M0.2：`Jenny-Seed-10` 全量 10 大黄金种子基准集落地 (`benchmarks/seed_10/`)**
  - 完成 `B01_ring_buffer` ~ `B10_concurrent_aggregator` 的 `.jni` + `.jn` + `.rs` 共 30 个源码文件。
- [x] **M0.3：Token 经济学与 v2.0 语法红线评测器 (`benchmarks/eval/measure_tokens.py`)**
  - 实测 10 题总体 **`TCR = 0.7564`**（平均节省 **24.36%** Token），`.jni` 蓝图上下文节省率 **`72.41%`**（vs Rust），`SYN-01` ~ `SYN-05` 语法违规数为 **0**。
- [x] **M0.4：`jenny-nano` 契约织入器、C99 转译器与变异测试 (`compiler/jenny-nano/jenny_nano.py`)**
  - 自动织入 `requires ... else`、`ensures`（含 `old(expr)` 快照）与 `struct invariant` 并生成 `.spun/c99_build/*.c`；
  - 经 `clang.exe -std=c99 -O1 -Wall` 编译运行 **19/19 (`100%`)** 个 `@example` 沙箱用例全部通过；
  - 注入 **11/11 (`100%`)** 个伪造实现变异体（`MUT-B01-A` ~ `MUT-B10-A`）全部被契约守卫拦截（退出码 `42`）并输出结构化 JSON 诊断。

---

### 🟢 Stage 1 (`v0.2`) & Phase 1 (`PL-LLM Track`)：`Jenny-Flow` 三层错误截断、线性控制流与本地 Ollama 实测（已完成 ✅）

> **参考规范**：[模块二](./docs/design/specs/02_types_and_adt.md)、[模块三](./docs/design/specs/03_syntax_and_control_flow.md)、[模块五](./docs/design/specs/05_errors_and_effects.md)、[模块十一](./docs/design/specs/11_llm_codesign_and_empirical_training.md)

- [x] **M1.1：容错归一化与 AST 语法展开器 (`compiler/jenny-flow/jenny_flow.py`)**
  - 支持完整表达式优先级、块级作用域、带负载和类型 `enum`（Tagged Union）、可空类型 `T?` 与 `??` 空合并运算符，以及 `.jn` 私有辅助函数（`fn`）；
  - 支持容错词法恢复（自动剥离并统计 LLM 偶发尾部分号 `;`）、`jenny skeleton` 骨架生成，以及带精确行列号及修复建议的 `--ai-json` 诊断输出（`E0101` ~ `E0108`，含静态契约路径检查 `E0108_MISSING_ENSURES_FIELD_MUTATION`）。
- [x] **M1.2：三层错误截断体系与零成本轨迹环 (16-Byte `AnyError` & RingBuffer)**
  - 在 C99 运行时头文件（`compiler/jenny-flow/jenny_rt.h`）中正式实现 **16 字节双寄存器内联 `JnAnyError` (`_Static_assert(sizeof(JnAnyError) == 16)`)**，保证 $\le 8$ 字节小错误 100% 零堆分配；
  - 实现线程局部 16 槽位 **Error Trace RingBuffer**，在 `?` 传播与 `raise` 时记录文件名、行号与函数名，并提供 `trace_depth()` 查询原语；
  - 支持 `catch err { ... }` 就地错误恢复与 `if err is SpecificError` 动态向下类型还原。
- [x] **M1.3：线性控制流与函数式管道 (`|>`、可空合并与具名参数)**
  - 支持 `if x is Pattern && cond` 与 `guard x is Pattern else { ... }`（含 `guard cond else Err` 简写）解构绑定；
  - 支持管道操作符 `x |> f(a, _)`、可空合并 `opt ?? default`、多分支 `if / else if / else` 值表达式与调用处具名参数 `key: val` 按签名自动重排。
- [x] **M1.4：四层调用链基准 (`B11`)、流式管道基准 (`B12`) 与本地 Ollama `qwen2.5-coder:3b` 盲写/自愈实测 (`Phase 1`)**
  - 完成 `B11_layered_gateway`（4 层调用链实测 **`TCR = 0.5288`**，底层新增错误上层签名 0 修改）与 `B12_stream_pipeline`（`TCR = 0.8281`，`.jni` 上下文节省率 `83.33%`），全集 12 题总体 **`TCR = 0.7286`**、**`ECC = 74.30%`**；
  - 在本机 RTX 3050 4GB Laptop GPU 上部署 Ollama `v0.40.5` 与 **`qwen2.5-coder:3b`**（100% GPU 驻留，峰值 `53.5 tokens/s`），对 6 个代表性基准（`B01`, `B05`, `B06`, `B07`, `B11`, `B12`）执行真实盲写生成与 `--ai-json` 自愈验证，实测 **`Pass@1 = 66.67%` (`4/6`)**、**`Heal@2 = 100.0%` (`6/6`)**、`&` 引用符号幻觉率 **`0.0%`**（详见 [`docs/tests/phase1_local_llm_eval_report.md`](./docs/tests/phase1_local_llm_eval_report.md)）。

---

### 🟢 Stage 2 (`v0.3`)：`Jenny-Mem` 双轨内存、三态参数检查器与 `Mem-Bench-5` 实证（已完成 ✅）

> **参考规范**：[模块一](./docs/design/specs/01_memory_and_ownership.md)、[模块五 (`effects`)](./docs/design/specs/05_errors_and_effects.md)、[模块十一](./docs/design/specs/11_llm_codesign_and_empirical_training.md)

- [x] **M2.1：三态参数模式静态检查器 (`x: T` / `mut x: T` / `own x: T`)**
  - 静态强制默认参数 `x: T` 与 `self` 在函数体内 100% 不可变（`E0106_READONLY_PARAM_MUTATION`），且调用后实参在调用方作用域内永远保持有效（彻底消除意外 Move）；
  - 静态检查 `mut x: T` 的局部排他可变借用（`E0202_CONFLICTING_MUT_BORROW`），静态追踪 `own x: T` / `own self` 的所有权消耗并拦截 Use-After-Own（`E0201_USE_AFTER_OWN`）。
- [x] **M2.2：双轨堆内存原语 (`*T` 原生独占堆 vs `^T` 托管共享句柄) 与自动视图逃逸检查**
  - 实现 `*T` 唯一所有权堆分配、作用域末及异常分支自动 RAII `jn_box_free` 与 `*in(arena)` $O(1)$ 区域批量分配；
  - 实现 `^T` 托管共享句柄运行时（支持双向链表与 DAG 图零生命周期标注自由互指）；
  - 静态识别含 `str` 或 `[]T` 的栈绑定视图 `struct` 并禁止其装箱逃逸（`E0203_VIEW_STRUCT_ESCAPE`）。
- [x] **M2.3：静态副作用契约检查 (`effects [AllocGC]`)**
  - 验证无 `effects [AllocGC]` 标注的函数 100% 不得分配 `^T` 托管共享对象（`E0204_UNDECLARED_EFFECT`）。
- [x] **M2.4：`Mem-Bench-5` (`B13` ~ `B17`) 对照实验与本地 Ollama (`qwen2.5-coder:3b`) 实机验证**
  - 在 5 道“借用检查器噩梦题”（`B13` ~ `B17`）上对比 Jenny v0.3 与 Safe Idiomatic Rust，实测总体 **`TCR = 0.6597`**（实现层 **`TCR_impl = 0.2551`**，节省 **74.49%** Token），本地 3B 模型实测 **`Heal@2 = 100.0% (5/5)`**（`B16` 双向链表首轮 `Pass@1` 直接通过，详见 [`docs/tests/stage2_acceptance_criteria.md`](./docs/tests/stage2_acceptance_criteria.md)）。
  - 通过编译器自动验真合成 2,000 ~ 5,000 条黄金 `(.jni, .jn)` 训练对，在本地/云端对 7B 开源基座模型执行首次 **QLoRA SFT 微调**，验证微调前后的 `Pass@1` 跃升幅度。

---

### 🟢 Stage 3 (`v0.4`)：`Jenny-Spin` 多态委托、`@spin` 白盒纺纱与 `Spin-Bench-4` 极限压缩实证（已完成 ✅）

> **参考规范**：[模块四](./docs/design/specs/04_traits_and_generics.md)、[模块六](./docs/design/specs/06_spin_metaprogramming.md)、[模块十一](./docs/design/specs/11_llm_codesign_and_empirical_training.md)

- [x] **M3.1：`trait` 契约、16 字节 `dyn Trait` 栈借用胖指针与 `delegate` 一等委托**
  - 实现 `pub trait` 接口契约与 `delegate Trait to self.field` 未覆写方法自动转发（`E0307_INVALID_DELEGATE_TARGET` 静态校验）；
  - 实现 16 字节零装箱 `dyn Trait` 胖指针与编译期静态 VTable 生成（`_Static_assert(sizeof(JnDyn_KvEngine) == 16)`）。
- [x] **M3.2：内置 Meta-VM 沙箱与 `@spin` 白盒代码生成 (`.spun/`)**
  - 实现 `@spin fsm::state_machine`、参数化 `@apply(codec::binary)`、`@apply(crud::service(...))` 与 `@spin if` 静态裁剪；
  - 100% 格式化生成可读白盒源码落盘至 `.spun/<module>.spun.jn`，并实施 `E0305_SPIN_GC_IN_BINARY_CODEC`（禁止二进制协议混入 `^T`）与 `E0306_SPIN_MUTATE_EXISTING_FIELD`（Additive-Only 纯增量法则）静态审计。
- [x] **M3.3：三大官方纱锭模板库 (`patterns/{fsm,codec,crud}`) 与 `jenny --distill`**
  - 落地有限状态机（`B19`）、二进制协议（`B20`）、CRUD 服务（`B21`）三大标准模板及 `jenny --distill` 样板代码反向提炼器，在 `@spin`/`@apply` 基准上实现 **`.jn` 实现层 `TCR_impl = 0.0879` (`11.37x` Token 压缩)**。
- [x] **M3.4：`Spin-Bench-4` 本地 Ollama (`qwen2.5-coder:3b`) 盲写与自愈评测**
  - 本地 3B 模型在 `Spin-Bench-4`（`B18`~`B21`）上达成 **`Pass@1 = 75.0% (3/4)`**、**`Heal@2 = 100.0% (4/4)`**（详见 [`docs/tests/stage3_acceptance_criteria.md`](./docs/tests/stage3_acceptance_criteria.md)）。

---

### 🟢 Stage 4 (`v1.0`)：`Jenny-Native` C99 原生后端、`.jni` ABI 防火墙、零胶水 C FFI、三轨闭包与 25 模块全栈收官（已完成 ✅）

> **参考规范**：[模块一](./docs/design/specs/01_memory_and_ownership.md)、[模块七](./docs/design/specs/07_concurrency_and_fiber.md)、[模块八](./docs/design/specs/08_c_interop_wasm_and_ecosystem.md)、[模块十](./docs/design/specs/10_fast_compilation_and_anti_bloat.md)、[模块十一](./docs/design/specs/11_llm_codesign_and_empirical_training.md)

- [x] **M4.1：工业级 AST $\rightarrow$ C99 原生代码生成后端 (`compiler/jenny-flow/jenny_flow.py` & `jenny_rt.h`)**
  - 全量 25 个基准模块（`B01`~`B25`）100% 降级为标准 C99/C11 源码并落盘 `.jenny-cache/c99/<module>.c`，由 `clang -std=c11 -O3` 编译为原生机器码 `.jenny-cache/bin/<module>.exe`，`51/51 @example` 100% 通过；支持 `JN_RESTRICT` 排他可变借用别名优化。
- [x] **M4.2：零胶水 C FFI 互操作 (`import c`、`@repr(C)`、`.as_raw_ptr()`) 与边界静态检查 (`E0401`~`E0403`)**
  - 实现 `import c "header.h" as alias`、`@repr(C)` 布局对齐及显式 `.as_raw_ptr()` 跨语言裸指针转换，静态拦截 `E0401_FFI_IMPLICIT_RAW_PTR`、`E0402_FFI_MISSING_UNSAFE_EFFECT` 与 `E0403_FFI_GC_PTR_TO_C`（`3/3` 变异 100% 拦截）。
- [x] **M4.3：`.jni` ABI 编译防火墙与防膨胀 CAS 增量构建系统 (`.jenny-cache/`)**
  - 实现 `jni_abi_hash` 与 `jn_impl_hash` 双指纹隔离，验证修改 `.jn` 实现且 `.jni` 不变时下游模块重检数为 `0`；热缓存命中率 **`25/25 (100%)`**（增量构建耗时 **`0.0 ms`**），25 个模块全部原生二进制总计仅 **`3.52 MB`**。
- [x] **M4.4：`FullStack-App-3` (`B22`~`B24`) 全栈实证与本地 `Ollama (qwen2.5-coder:3b)` 收官验证**
  - 完成 `B22_c_ffi_crc32_hasher`、`B23_arena_json_tokenizer` 与 `B24_kv_storage_engine`；本地 3B 模型在 Stage 4 实现 **`Heal@2 = 100.0% (3/3)`**，全集 24 个 LLM 评测模块累计 **`Heal@3 = 24/24 (100.0%)`**（详见 [`docs/tests/stage4_acceptance_criteria.md`](./docs/tests/stage4_acceptance_criteria.md)）。
- [x] **M4.5：三轨闭包生命期（`fn` / `*fn[own ...]` / `^fn`）C99 Lambda Lifting 与级联析构 (`B25_closure_lifetimes`)**
  - 完成三轨闭包环境合成（栈帧分配 `_JnClosureEnv`、独占原生堆 `jn_box_alloc` + `_jn_closure_drop` 级联释放、Immix GC `jn_gc_alloc`）与静态逃逸/捕获检查（`E0205_STACK_CLOSURE_ESCAPE`、`E0206_CLOSURE_MISSING_OWN_CAPTURE`），全阶段累计 **`15/15 (100%)`** 变异全部静态拦截；全局 25 模块 **`TCR = 0.6594`**、实现层 **`TCR_impl = 0.2121`**、上下文节省 **`ECC = +65.43%`**。

---

## 4. 路线图维护准则

1. 每当开启一个新的 Stage，必须先在 `docs/plan/` 下创建对应的 `stageN_<name>_plan.md`，并在本文件的总表中挂载相对路径链接。
2. 每当完成一个 Milestone 或准出测试，必须同步勾选本文件中的 `- [x]` 复选框，并更新 [`MEMORY.md`](./MEMORY.md)。
