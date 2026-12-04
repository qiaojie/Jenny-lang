# Spinning Jenny `v1.0` 演进路线图 (`Jenny-1.0`：高阶扩展与工具链完备、语言/ABI 1.0 冻结、编译器自举与软件工厂)

> **版本代号**：`v1.0.0` (`Jenny-1.0`: High-Level Extensions, Language & ABI 1.0 Stability Freeze, Self-Hosting `jennyc` & AI-Native Software Factory)
> **版本状态**：**远期目标（前置条件：`v0.4` 多线程同步、结构化异步纤程与并发标准库全部独立复验准出）**
> **对齐宪章与提案**：承载 [`docs/design/哲学与总纲.md`](../design/哲学与总纲.md) 的终极愿景，并收口剩余高阶生产力提案（[`P-07`](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) `@spin` CTFE、[`P-11 层二`](../design/specs/proposal/portable_simd_support_proposal.md) `std.simd`、[`P-16`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) 编译期结构自省与 `@meta`、[`P-19`](../design/specs/proposal/odin_inspired_ergonomics_proposal.md) 数据导向增强）。
> **阶段纪律说明**：遵循 [`docs/rules/README.md`](../rules/README.md) §3“严禁跨阶段过度工程化”原则，本文仅定义 `v1.0` 的顶层里程碑边界与准出红线；具体实施切片将在 `v0.4` 收官后依据前序实证结论细化立项。
> **上级总索引**：[`ROADMAP.md`](../../ROADMAP.md) · **上一版本**：[`roadmap_v0.4.md`](./roadmap_v0.4.md)

---

## 1. `v1.0` 的三大历史使命

1. **高阶生产力拼图收口与语言 / ABI `1.0` 长期稳定承诺**：
   * 在 `v0.2`（同步核心与原生 v1）、`v0.3`（第一版标准库）与 `v0.4`（多线程与异步纤程）完成全部底层能力闭环后，补齐编译期元编程（`@spin` / 结构自省）、可移植 SIMD 与完整的 `spindle` / `jenny-lsp` 工程工具链；
   * 综合前两轮跨语言大模型实证暴露的报错热力图完成最后的人体工学精调，正式冻结《Spinning Jenny 1.0 语言规范》与二进制/蓝图稳定性承诺。
2. **编译器自举（`jennyc` Self-Hosting）——最严苛的全栈自证战役**：
   * 编译器自身天然横跨 `BumpArena<'a>` 语法树、零拷贝 `str` 视图、`handle`/`gc` 跨包符号与类型图、`WorkPool` 多核并行编译流水线以及严密的 `.jni` 契约不变量。
   * 用 Jenny 语言重写并自举 `jennyc`，是对整个语言设计、标准库完备度、编译吞吐与原生运行性能的终极自证。
3. **AI 原生软件工厂与 RLVR 自进化飞轮成型**：
   * 将自举后的高速原生编译器、盲测隔离器与结构化诊断封装为标准化的强化学习可验证奖励环境（Compiler-in-the-Loop RLVR）与多 Agent 协同研发管线，向全球开源社区发布完整的中英文工具链与旗舰实证成果。

---

## 2. `v1.0` 双轨演进全景图 (`M1.0.1` $\rightarrow$ `M1.0.3`)

```mermaid
flowchart TB
    subgraph Track1["第一轨：高阶扩展收口、1.0 规范冻结与 jennyc 自举发行轨"]
        direction LR
        R1["M1.0.1\n高阶扩展、工具链完备与 1.0 冻结\n【@spin CTFE / @meta 反射 / std.simd\nspindle & LSP 1.0 + 规范与 ABI 1.0 冻结】"]
        R2["M1.0.2\n编译器自举闭环 (jennyc in Jenny)\n【以 Jenny 重写前端/验证器/C99 后端\n达成 Stage1 == Stage2 不动点】"]
        R3["M1.0.3\n工业级跨平台发行与多后端接口\n【Linux / Windows / macOS 原生分发包\n+ 可选 LLVM/Wasm 后端扩展规范】"]
        R1 ==> R2 ==> R3
    end

    subgraph Track2["第二轨：自举等价验真、RLVR 强化学习飞轮与开源发布轨"]
        direction LR
        F1["V1.0.1\n自举编译器与引导编译器等价验真\n【全量语料/三维矩阵/差分模糊/消毒器\n双编译器逐项输出 100% 一致】"]
        F2["V1.0.2\nCompiler-in-the-Loop RLVR 飞轮\n【公理通过 + 盲测契约 + Token 效率\n驱动编码小模型专项微调实证】"]
        F3["V1.0.3\n多 Agent 软件工厂与全球开源发布\n【万行级真实系统端到端构建验收\n+ public/ 英文开源仓与 1.0 论文发布】"]
        F1 ==> F2 ==> F3
    end

    R1 -.-> F1
    R2 -.-> F1
    R2 -.-> F2
    R3 -.-> F3
```

---

## 3. `v1.0` 核心里程碑纲要

### 3.1 `M1.0.1`：高阶生产力扩展、工程工具链 `1.0` 与规范/ABI 冻结

* **编译期元编程与高性能向量化收口**（均走提案评审拍板同批落地流程）：
  * 落地 `@spin if` 平台条件编译与 `@spin fn` / `@spin expr` 纯函数确定性步数上限 CTFE 沙箱（`P-07`）；
  * 复审修订并落地受控编译期结构自省 `typeinfo<T>()`、`@spin for` 字段静态展开与 `@meta` 属性驱动白盒代码生成（`P-16`）；
  * 落地 `std.simd` 定宽向量值类型（`Simd2<T>..Simd64<T>`，`P-11 层二`）及按需拆分的零开销数据导向增强（`P-19`）。
* **工程工具链完备化**：
  * 交付完备的 `spindle 1.0`（`[workspace]` 多包工作区、`Tapestry.lock` 锁定、基于 `.jni`/`.jnsum` 的契约与流摘要 SemVer 兼容性审计、`spindle context` 上下文裁剪）与 `jenny-lsp 1.0` / VS Code 插件。
* **语言规范与 ABI `1.0` 正式冻结**：
  * 完成全部规范卷、四大单一真值源与 `libjenny_rt` 的 1.0 安全与一致性终审，清理历史兼容别名，确立 `.jni` 蓝图、`.jnsum` 摘要与 C ABI 的跨版本向后兼容承诺。

### 3.2 `M1.0.2`：编译器自举（`jennyc` Self-Hosting）

* **以 `.jni` / `.jn` 三平面架构重写编译器全管线**：
  * 复用单一真值源代码生成器直接产出 Jenny 版语法表、诊断表、属性表与内建表；
  * 用 Jenny 实现词法/表驱动解析、带类型 Core IR、默认拒绝检查器（名字、类型、$\sigma$ 所有权、`Origin` 视图、Effect 与 `BoundsProver`）、共用降级层及 C99 原生后端。
* **三阶段自举不动点（Bootstrap Fixed-Point）验证**：
  * 由 TypeScript 引导编译器（Stage 0）编译产出 `jennyc-stage1`，再由 `jennyc-stage1` 自编译产出 `jennyc-stage2`；验证 `stage1` 与 `stage2` 产物确定性一致，且在全套回归门禁、健全性矩阵与模糊测试上与引导编译器 100% 等价。

### 3.3 `M1.0.3`：RLVR 训练飞轮、多 Agent 软件工厂与 `1.0` 开源发布

* **Compiler-in-the-Loop RLVR 可验证奖励训练环境**：
  * 利用原生自举 `jennyc` 的亚秒级静态检查、盲测隔离 `jenny_test` 沙箱与执行反馈构建标准化 RLVR 训练接口，实测编码小模型微调前后的 Pass@1、Heal@k 与 Token 精简度增益（目标值：待实测）。
* **多 Agent 协同软件工厂端到端实证**：
  * 在万行级真实多包系统工程（含自举编译器子系统自身）上，验证“人类与架构模型执掌 `.jni` 蓝图 $\times$ 多编码 Agent 并行盲测合成 `.jn` $\times$ `spindle` 增量防火墙与契约零信任合入”的完整工业流水线。
* **`public/` 双语开源同步与学术成果发布**：
  * 按 [`project_discipline.md`](../rules/project_discipline.md) 第 6 条纪律完成对外英文开源仓 `public/` 同步与 `public/docs/zh/` 中文双语归档，正式发布 Spinning Jenny `v1.0.0` 跨平台工具链与旗舰实证论文。

---

## 4. `v1.0` 准出红线

1. **规范与真值源零未决**：1.0 正式版规范冻结，全量诊断码、公理语料、健全性矩阵与 ASan/UBSan/TSan 门禁 100% 通过。
2. **自举不动点达成**：`jennyc` 完成三阶段自举并通过独立验收线复验，编译吞吐与内存占用实测记录完备。
3. **开源与生态就绪**：`library/std`、`spindle`、`jenny-lsp`、跨平台发行包、`public/` 开源仓库与 1.0 全栈实证报告全部交付。
