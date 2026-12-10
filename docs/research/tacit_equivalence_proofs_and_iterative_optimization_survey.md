# Tacit Research 内核校验等价证明与 Agent 多轮性能收敛方法论调研报告

> **调研日期**：2026-12-07
> **调研对象**：Tacit Research, *Optimizing beyond the compiler with kernel-checked equivalence proofs*（2026-12-04，`https://tacitresearch.com/blog/proved-faster-machine-code/`）及其底层形式化基座（Google DeepMind *Formal Verification of Signal* Lean 4 Arm64 语义模型）
> **关联内部基线**：[`MEMORY.md`](../../MEMORY.md) §2–§3、[`R04` `uncheck` 围栏与 `BoundsProver`](../design/specs/reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)、[`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)、[`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)、[`2026-12-07_m0_2_3_c99_backend_plan.md`](../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md)
> **前序姊妹报告**：[`static_dynamic_program_analysis_and_convergence_survey.md`](./static_dynamic_program_analysis_and_convergence_survey.md)、[`baml_agent_toolchain_and_compiler_engineering.md`](./baml_agent_toolchain_and_compiler_engineering.md)
> **口径说明**：本文第 1～4 节外部实验加速比数据均引自 Tacit Research 原文实测披露；第 5 节面向 Jenny 的多轮性能收敛设计仅作架构参考（凡未在提交态实测的内部性能目标统一标为“目标值（待实测）”），不直接改变现行语言规范。

---

## 1. 核心命题与团队背景：如何跨过 AI 性能优化的“信任鸿沟”？

### 1.1 机构与开源现状核查

**Tacit Research** 是 Y Combinator（YC F26）孵化的形式化验证与 AI 研究实验室（核心成员包括 Nathan Barry、Asher Feldman 等），主张利用大模型写证明的能力将原本昂贵罕见的形式化验证降为常规工程步骤。截至调研日（2026-12-07）：
- 团队已开源另一项工作——基于 Lean 4 的全栈验证 Web 框架 `tacitresearch/lanes`（Apache-2.0）；
- **本文所涉的二进制等价优化与 Lean Arm64 证明工具链暂未公开源码仓库**，其指令级形式化模型扩展自 Google DeepMind 近期验证 `libsignal`（Rust → AArch64 机器码）论文中的 Lean 4 Arm64 操作语义。

### 1.2 传统编译器上限 vs AI 特化改写的信任困境

1. **传统编译器的结构性保守**：
   无论是 GCC / LLVM 的 `-O3`、PGO（Profile-Guided Optimization）还是 `-mcpu` 微架构调优，每条编译器变换规则都是一种**通用启发式（General Heuristic）**——它必须对**任意合法输入程序**无条件保持语义不变。只要编译器无法在全宇宙输入下静态排除指针自覆盖、全局可写表被篡改或中间算术溢出，就只能放弃激进优化。
2. **纯 AI 改写的不可信困局**：
   近期工作（如 AlphaEvolve 改写编译器输出将 FlashAttention 提速 32%，SuperCoder 在汇编层较 `gcc -O3` 提速 1.46×）已表明，让 AI Agent 针对**单个热点函数 + 单款目标处理器**做“一案一议（one-off）”改写能显著超越编译器。但这类改写没有固定规则可审，每次重写都需人工逐行审查汇编，且依然无法 100% 确信未引入边界破坏或侧信道退化。
3. **Tacit 的破局公式（携带内核校验等价证明的二进制补丁）**：
   > *“Compiler optimizations need to be correct for every program; agents only need to be correct for yours.”*

   将“验证优化器对万物成立”降维为**“要求 Agent 为本次组装后的机器码字节附带一份由 Lean 4 内核从零校验的语义等价证明”**——既完全放开 Agent 的特化搜索空间，又把信任收敛到极小的形式化内核上。

---

## 2. 技术架构深度拆解：流水线、等价定理与双轨证明策略

### 2.1 端到端闭环工作流与四道准入门禁

```mermaid
flowchart LR
    Bin["已编译目标程序"] --> Prof["Profiling 定位\n少数高占比热点函数"]
    Prof --> Agent["优化与证明 Agent\n输入：原机器码 + 源码 + Arm64 Lean 引理库\n输出：改写机器码 R + Lean 等价证明"]
    Agent --> Gate1["① Lean Kernel 校验\n精确字节填入预先固定的等价命题"]
    Gate1 --> Gate2["② 补丁字节一致性校验\n确认只写入被证字节"]
    Gate2 --> Gate3["③ 二进制安全加固扫描\nPAC 返回地址签名 / BTI / 栈溢出保护"]
    Gate3 --> Gate4["④ 常数时间检查器 (密钥代码)\n自身经 Lean 证明正确，禁秘密分支/寻址/慢指令"]
    Gate4 --> Patch["启动期极小 Loader\n核对精确 Build 指纹后热打补丁\n(原源码零改动)"]
```

- **黑盒外部调用契约**：原函数对其他函数的调用一律视为遵循 ABI 调用约定的黑盒。改写版必须以**完全相同的顺序和完全相同的参数**发起相同的外部调用与系统调用。
- **固定命题防篡改**：待证定理模板在 Agent 启动前固定，Agent 只能提供新机器码字节与证明项，无权弱化定理结论。

### 2.2 核心数学命题：为什么“证明等价性”能彻底省去人工写规约？

设原函数机器码为 $O$，改写后机器码为 $R$，$s \Downarrow_O t$ 表示“从机器状态 $s$ 出发运行 $O$，正常返回时处于状态 $t$”。Agent 必须证明：

$$\forall s.\;\; s \Downarrow_O t_1 \;\Longrightarrow\; \exists t_2.\;\; s \Downarrow_R t_2 \;\wedge\; t_1 \approx t_2$$

1. **全环境量化（$\forall s$）**：$s$ 遍历全量机器状态，涵盖该函数可能所处的任何宿主上下文以及被调外部黑盒的一切合规返回行为。
2. **调用者可见状态等价（$t_1 \approx t_2$）**：严格比对返回值寄存器、callee-saved 寄存器、栈指针 `sp`、函数自有栈临时区以外的全部内存以及系统调用记录；仅允许草稿寄存器（scratch registers）与函数私有栈临时槽存在差异。
3. **免规约（Spec-Free）的工程关键**：
   传统形式化验证最难落地的环节是由专家手写并审查数万行功能规约（Functional Specification），一旦规约漏写就会产生假阳性安全感。而上述命题**完全不声称函数业务上应该算什么，只断言 $R$ 在所有使 $O$ 返回的调用上都与 $O$ 产生相同可见结果**——彻底消除了人工编写与核对业务规约的成本（相应地，若原代码本身带有特定语义怪癖或既有逻辑缺陷，改写版也会忠实保留）。
4. **多函数可组合性定理（Compositionality）**：团队在 Lean 中一次性证明了该等价关系的组合封闭性——只要程序其余部分遵守调用约定，同时替换多个已证等价的热点函数，整程序行为依然与原程序严格等价。

### 2.3 两套互补证明策略：步进模拟 vs 中间规约跳板

直接对全量输入与循环展开一次性证明上述全称命题不可行，Tacit 针对两类函数形态设计了不同的归约桥：

| 函数类别 | 代表对象 | 证明策略 | 防伪证与降复杂度核心机制 |
| :--- | :--- | :--- | :--- |
| **含外部调用的复合函数** | `ICU` 编码器、`unzip` 校验主循环 | **步进模拟（Step-by-step Simulation）** | 团队预先在 Lean 中证毕“步进模拟 $\implies$ 顶层等价”。Agent 在 $O$ 与 $R$ 中选取**入口、每次外部调用点、返回点、每个循环头**作为匹配点（循环头关系即循环不变量）。未改动指令段由引理库自动推导出状态恒等；Agent 只需对改动的循环体每次推进数条指令，证明快路径与 `fallback` 汇合点均保持模拟关系。 |
| **无外部调用的纯计算叶函数** | `libsignal`、`s2n-bignum` 域算术汇编 | **前后置条件跳板（Pre/Post-condition Bridge）** | Agent 自行拟定一份“该函数计算什么”的前置/后置条件描述，分别证明 $O$ 与 $R$ 均满足该描述从而导出 $t_1 \approx t_2$。**防伪证关键**：该描述只是证明内部的**中间引理跳板**，绝不进入顶层待证 Statement——若 Agent 写错或写弱了描述，绝不会骗过 Lean 内核，只会让证明自身无法闭合。 |

---

## 3. 四大典型改写案例与 AWS Graviton4 实测拆解

### 3.1 评测基准与防过拟合纪律

- **硬件与隔离输入**：统一在 **AWS Graviton4（Arm64 Linux）** 上评测；计时数据集与 Agent 优化阶段见过的剖析输入严格物理隔离（Held-out inputs）。
- **最强编译器对照基线**：C / C++ / Rust 项目均先用多种编译器与编译标志组合构建多个版本，取其中**最快的一个**作为原版基线。
- **统计显著性硬门槛**：每个改写版与“原版自对比对照组”交替运行 11 次；**只有当实测收益超过对照组运行间波动幅度（run-to-run spread）的 2 倍以上时，才承认为有效加速**。

### 3.2 实测结果总表与微架构手法剖析

| 目标项目 | 计时范围 | 替换函数数 | 实测加速比 | 编译器为何做不到 vs Agent 如何破局 |
| :--- | :--- | :---: | :---: | :--- |
| **`unzip`** (C) | 解压完整归档（整程序） | 1 | **1.61×**<br>*(单循环约 20×)* | **可写内存常量表惰性验证 + 硬件指令替换**：原代码逐字节查 256 项 CRC 表（每 8 字节耗 **43 条指令**）。Arm64 虽有单条 `crc32x` 指令一次算 8 字节，但因该表位于**可写内存**中，C 编译器不能静态假设表项未被运行时篡改。Agent 在首次访问表项时惰性校验其是否等于标准多项式值，一旦 256 项全部确认即切入 `crc32x` 快路径（每 8 字节仅 **5 条指令**，64 KB 调用含检查开销同时间吞吐从 8B 升至 160B）。 |
| **`ICU`** (C++) | UTF-8 → UTF-16 转换（整流程） | 1 | **1.28×** | **投机寄存器常驻 + 旁路别名校验 + 原地回退**：热点 `_UTF16LEFromUnicodeWithOffsets` 占总耗时约 2/3，输出指针存于栈槽 `[sp, #8]`。编译器因无法静态排除单字节写 `strb w10, [x8]` 别名覆盖栈上指针自身，每写完字符首字节都强制 `ldr x10, [sp, #8]` 重载后再写次字节，构成跨字符串行访存链。Agent 将指针常驻 `x8` 连续写，把 `ldr x10, [sp, #8]; cmp x10, x8; b.ne fallback` 移到**非关键依赖链旁路并行执行**；一旦被篡改（实际永不发生）即跳回原函数 reload 点无缝接管。 |
| **`libsignal`** (Rust) | 会话建立与消息收发（整流程） | 2 | **1.13×** | **全寄存器驻留 + 值域上界证明省乘法**：有限域乘法将全部 limb 留驻寄存器，以移位与加法计算 19 的倍数；连续平方直接在翻倍操作数上运算以减少乘法次数——依靠 Lean 证明精确界定每次平方输出上界，严格排除溢出可能。 |
| **`s2n-bignum`** (ASM) | AWS 10 个手写汇编有限域算子（单算子） | 10 | **1.04× ～ 1.34×**<br>*(相对 reference)* | **面向目标微架构的算法反向选择与调度**：在 Graviton4 上，Karatsuba 乘法省下的乘法抵不过额外加减与符号修正开销，Agent 将多处改回**朴素竖式乘法（Schoolbook）**反而更快，并配合约减重构与硬件指令序搜索。 |

**成功率与极限对标**：
1. 在 `unzip`、`ICU`、`libsignal` 三个项目中各取耗时前 2 的热点函数（共 6 个），Agent **6/6 全部产出通过内核验收的等价补丁**，其中 4 个带来显著整程序提速（三项目整程序平均 **1.33×**）。
2. AWS 官方另提供人工深度调优的 `_alt` 手写版本：直接让 Agent **以手写 `_alt` 为起点继续优化**，仍将 10 个中的 **5 个进一步提速 1.05× ～ 1.06×**（4 个处于噪声区间内，1 个未能完成等价证明），且全部通过常数时间形式化检查。

---

## 4. 可信计算基（TCB）与六项硬局限客观评估

1. **显式 TCB 边界**：系统信任 Lean 4 内核、扩展版 Arm64 指令语义模型、预先固定的顶层等价命题模板、针对补丁字节的静态安全检查器、启动期 Loader 以及物理处理器硬件。
2. **当前六大局限**：
   - **单函数黑盒粒度（头号瓶颈）**：无法跨函数内联（Inline）、合并或消除外部调用；
   - **内存触碰集合严禁越界（卡住常规 SIMD 向量化）**：改写版**只能读取原代码实际触碰过的字节**。将 8 次单字节读合并为 1 次 8 字节宽读（如 CRC-32）可证，但向量化循环常见的**缓冲区尾部超前对齐预读（read-ahead）**目前无法通过等价证明；
   - **控制流与异常限制**：不支持间接跳转表（Jump Tables）、函数体内直接 `svc` 系统调用（经 libc 包装函数调用不受限）、非尾递归以及有异常栈回溯（Exception Unwinding）穿过的函数；
   - **单线程与异步信号假设**：模型仅覆盖用户态单线程；Linux 信号处理器借用用户栈可能覆盖 `sp` 下方红区，目前仅靠字节扫描检查改写版不在 `sp` 下方存放数据（其充分性靠工程论证而非形式化证明）；
   - **常数时间覆盖边界**：仅支持无调用叶函数，且检查器尚不支持向量指令（因此筛掉了一个更快的改写候选）；不含 CPU 投机执行微架构侧信道；
   - **平台单一**：当前仅支持 Arm64 Linux（Graviton4），跨函数热路径联合证明、超前预读许可与 x86 移植尚在规划中。

---

## 5. 对 Jenny 语言与 Agent 多轮性能收敛体系的深层启发

### 5.1 横向生态位对照：为什么 Jenny 比 C/C++ 二进制层更适合落地多轮等价收敛？

回看 Tacit 获益最大的两个案例（`ICU` 栈指针重载、`unzip` 可写表校验），其根源都是 **C/C++ 在机器码层丢失了“不别名”与“只读冻结”静态语义**；而 Tacit 自身最大的痛点又是**没有模块级契约隔离，只能单函数黑盒打补丁**。将这套思想上移到 Jenny 的源码与编译工具链层，天然具备三大降维优势：

| 维度 | Tacit Research（C/C++/Rust 编译后二进制层） | Jenny（`.jni`/`.jn` 双平面 + 五存储域 + 双后端体系） |
| :--- | :--- | :--- |
| **优化与重构作用域** | 受限于单函数 ABI 黑盒，**无法跨函数内联或重构私有辅助函数** | **模块级白盒作用域**：只要锁死 `.jni` 公开蓝图与跨模块 `.jnsum`（`FlowImpl` 不扩大、`EffectSummary` 不新增），Agent 可在 `.jn` 内自由内联、拆合私有函数与调整内部数据布局 |
| **别名与内存足迹推理** | 裸地址空间，单次 `strb` 必须保守假设可能覆盖栈上任意局部变量或全局表 | 参数三态（只读 / `mut` / `own`）、独占可变切片 `mut []T`（[`R02 §2`](../design/specs/reference/02_type_system.md#2-序列类型三级nt--t--mut-t--vect)）与五条视图封锁公理（[`R09`](../design/specs/reference/09_views_and_origin.md)）**在编译期静态隔离可写位置**，无需在汇编层猜测任意指针自覆盖 |
| **源码可维护性 vs 性能** | 不改源码，靠二进制 Loader 打补丁，但维护与调试脱离源码树 | 依托五存储域谱系（`gc` → `arena` / `handle` → `heap` → `new stack`）与受编译器证明器守护的 `uncheck`，**前两轮收敛不仅更快，而且产出依然是地道可读的 Jenny 源码** |
| **性能反馈信号** | 依赖真机硬件计时（易受环境噪声干扰，需 11 轮交替采样） | 同时具备**机器无关确定性画像 `JrtProfiler`（`E45`）**、规划中的编译器 `perf` 消检白盒 `SiteReport` 与 **`M0.2.3` C99 原生后端硬件实测**双重信号 |

### 5.2 面向 Jenny 编码与 `std_factory` 的三大核心方法论迁移

#### 迁移一：将首版直白实现 $P_0$ 固化为“免手写规约的可执行真值锚点”

完美契合 Jenny“两阶段迭代（不要求第一次编写就满足全部零成本约束）”的设计原则（[`design_principles.md`](../rules/design_principles.md)）：
1. **Round 0（求对不求快，锚定 $P_0$）**：Agent 先用最低心智负担写法产出简洁直白的初版实现 $P_0$（例如优先使用安全直观的 `Vec<T>` / `String` / `gc T`、常规受检下标 `s[i]` 与平铺清晰的控制流）。此时代码极短、认知复杂度极低，人类工程师或独立验收线极易确认业务逻辑正确；跑通 `.jni` `jenny_test` 后，**将 $P_0$ 快照冻结为本模块的可执行语义参考预言机（Reference Oracle）**。
2. **Round $1 \dots K$（锁死 $P_0$，分层等价门禁护航下的棘轮迭代）**：
   后续每轮改写候选 $P_k$ 无需人工补写庞大的形式化业务 Spec，只需通过**“相对 $P_0$ 的分层观察等价校验”**：
   - **L-Eq1（立即可用，全模块标配）：`$P_0 \leftrightarrow P_k` 差分对拍与边界模糊（Differential Testing & Fuzzing）**——基于同一 `.jni` 公开签名生成大批量结构化随机与边界输入，在确定性 `jrt` 与 C99 原生后端上双跑 $P_0$ 与 $P_k$，强制断言返回值、`mut` 入参终态、错误通道值及零泄漏计数（`live_allocs == 0` / `--strict-handles`）100% 恒等；
   - **L-Eq2（编译器内核硬校验，热循环消检标配）：`BoundsProver` 与 L0 类型/借用检查器**——当 Agent 试图在热循环中引入 `uncheck(seq...)` 消除边界检查时，Jenny 编译器自身的证明器（[`bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)，证明失败直接报 `E0711` 绝不回退，见 [`R04 §5.3`](../design/specs/reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)）直接充当领域专用 **Kernel Checker**，逼迫 Agent 写出正确的支配 `guard` 与单调步进循环界；
   - **L-Eq3（远期高保障层，面向 `std` 核心底座算子）：基于 `Typed Core AST` / C99 降级层的 Lean 4 模拟或跳板等价证明**——复用 [`formal/`](../../formal/README.md) 基础设施，对哈希、UTF-8 编解码、排序核等极热纯算子采用 Tacit 的“固定顶层等价命题 + Agent 构造中间前后置跳板 + Lean 内核校验”范式（跳板不入顶层命题，彻底杜绝 Agent 伪造弱规约）。

#### 迁移二：“热路径特化 + 旁路轻量守卫 + 回退 $P_0$（Fast-Path with Fallback to $P_0$）”编码模式

Tacit 在 `ICU` 与 `unzip` 中揭示了一条极高性价比的优化定律：**不要试图在单一路径里硬证所有罕见畸形输入都满足快路径前提，而是用一条廉价的 `guard` 切出 99% 热分布走零开销快路径，其余 1% 边界情况直接回退调用已验真的 $P_0$**。

以完全符合现行 Jenny 规范（`R01`、`R02`、`R04 §5.3`）的字节切片批量变换为例：

```jenny
// 已在 Round 0 验真的通用慢路径锚点（处理任意长度对齐、转义或复杂边界）
fn transform_general_p0(src: []u8, dst: mut []u8) -> isize {
    var n: isize = src.len()
    if dst.len() < n {
        n = dst.len()
    }
    var i: isize = 0
    while i < n {
        val b = src[i]
        // 含完整多分支边界与转义处理的通用逻辑……
        dst[i] = b
        i = i + 1
    }
    return n
}

// Round k 收敛结果：支配 guard 注入边界公理 + uncheck 免检快路径 + 不满足时无缝回退 P0
pub fn transform_converged(src: []u8, dst: mut []u8, limit: isize) -> isize {
    // 旁路轻量守卫：不满足热路径前缀条件（或遇特殊标记）时直接回退 P0，100% 继承 P0 语义
    guard limit >= 0 && limit <= src.len() && limit <= dst.len() else {
        return transform_general_p0(src, dst)
    }
    uncheck(src, dst) {
        var i: isize = 0
        while i < limit {
            val b = src[i]
            if b >= 0x80u8 {
                // 途中遭遇非 ASCII 慢事件：从当前偏移无缝交接给通用慢路径 P0
                return i + transform_general_p0(src[i..limit], dst.slice_mut(i, limit - i))
            }
            dst[i] = b
            i = i + 1
        }
    }
    return limit
}
```

在这套结构下：
- 热路径内的 `src[i]` / `dst[i]` 由支配 `guard` 与单调递增引理经 `BoundsProver` 静态证毕消去边界分支，且不引入 `Unsafe` 效果；
- 任何越界组合或中途慢事件均由已验真的 `transform_general_p0` 接管，既吃满了热分布特化吞吐，又让 `$P_0 \leftrightarrow P_k$` 的等价性极易验证。

#### 迁移三：棘轮式单调验收与三道防劣化护栏

将多轮迭代接入工具链（如 `std_factory` 或未来的 `jenny query --lens perf` 收敛闭环）时，必须同步植入 Tacit 验证有效的三道纪律：
1. **单调棘轮回滚（Monotonic Ratchet）**：每轮改写 $P_{k-1} \to P_k$ 必须同时满足 **“等价校验全绿 + 性能指标超越显著性阈值”**；若在 `JrtProfiler` 上无净收益或在 C99 原生评测中未超过对照组运行波动的 $2\times$，立即丢弃 $P_k$ 回退至 $P_{k-1}$，防止无效代码膨胀。
2. **剖析集与验收集物理隔离（Held-out Benchmark Split）**：提供给 Agent 用于生成 `perf` 热点报告的 Profiling 负载，必须与最终判定本轮是否准入的 Held-out 基准集分离，杜绝 Agent 针对已知测试常量硬编码特判。
3. **认知复杂度与 TCB 担保预算双封顶**：常规轮次（算法降阶、预分配、存储域降级与参数三态收紧）要求 `structure` 认知复杂度不劣化且**零新增 TCB 担保点**；仅对占全流程耗时主导地位的极少数核心热点（如 Top 5% 热点函数，目标阈值待实测），才允许动用快慢双轨拆分支或显式登记 `@safe("...")` / `uncheck(...)` 并纳入 `safety` 担保账本审计。
