# 开发日志：2026-10-17 Stage 0 启动与 v2.0 架构基线锁定

> **日期**：2026-10-17  
> **阶段**：Stage 0 (`Jenny-Nano v0.1`) — 筹备与脚手架搭建  
> **关联计划**：[`docs/plan/stage0_jenny_nano_plan.md`](file:///f:/projects/jenny/docs/plan/stage0_jenny_nano_plan.md)  
> **关联测试**：[`docs/tests/stage0_acceptance_criteria.md`](file:///f:/projects/jenny/docs/tests/stage0_acceptance_criteria.md)

---

## 1. 背景与目标

在完成 **Spinning Jenny (`Jenny`)** 编程语言从“人类视角 v1.0”向“AI 原生视角 v2.0”的全面重构后，我们需要将理论设计转化为可量化、可验证的渐进式工程实践。本次工作完成了：
1. 语言设计总纲、11 卷分模块规范与 5 阶段演进路线图的落盘；
2. 仓库工程目录结构标准化（特别是 `docs/{design,plan,log,tests}` 研发闭环体系的建立）；
3. 本地编译与评测工具链摸底（确定 Stage 0 无需安装 Rust，直接采用 Python 3.11 + LLVM Clang C99 后端快速验证）；
4. Stage 0 实施计划与验收标准的制定。

---

## 2. 关键架构与工程决策记录

### 2.1 语言规范 v2.0 核心定型回顾
在写入 `docs/design/` 的系列规范中，我们正式锁定了以下不可退化的 v2.0 核心设计：
- **文学化蓝图（`.jni`）与实现（`.jn`）物理分离**：`.jni` 顶层直接采用原生 Markdown，签名与契约置于 ```` ```jenny ```` 围栏块中，既是 LLM 的高密度接口视图，也是增量编译防火墙。
- **彻底废除 `&T` 引用符号与生命周期标注 `<'a>`**：确立三态存储（`T` / `*T` / `^T`）与三态参数模式（`x: T` 默认只读借用、`mut x: T` 原地修改、`own x: T` 显式消耗），将指针策略与传参意图彻底正交解耦。
- **三层错误截断体系**：底层精确错误 `T ! E` $\rightarrow$ 领域/抽象接口层 `T ! (BizError | AnyError)` $\rightarrow$ 顶层简写 `T!`，配合 16 字节寄存器内联 `AnyError` 与线程局部 16 槽零成本错误追踪环（Error Trace RingBuffer）。
- **Token 经济学与防膨胀设计**：纯数据 `struct`/`enum` 自动合成 `==`/`!=`/`.hash()`/`.to_debug_str()`，同符号数值无损自动拓宽，支持命名参数、一等委托 `delegate`、区块化 `@spin dsl` 与 Debug 字典传递泛型。

### 2.2 工具链选型：Stage 0 暂不引入 Rust
- **环境探测结果**：
  - `Python 3.11.9` + `uv 0.10.9`：已就绪
  - `C:\Tools\LLVM\bin\clang.exe` (LLVM 20.1.7) & `C:\Tools\msys2\ucrt64\bin\gcc.exe`：已就绪
  - `Node.js v24.15.0` & `git 2.49.0.windows.1`：已就绪
  - `rustc` / `cargo`：未安装
- **决策**：Stage 0 的核心任务是快速迭代语法降噪实验与契约织入验证，Python 3.11 处理 `.jni`/`.jn` AST 转换并调用 `clang.exe` 编译 C99 代码的速度极快、修改成本最低。等到 Stage 1/2 语法彻底冻结并需要高性能增量守护进程时，再决定是否引入 Rust 或直接用 C++/Jenny 自举。

### 2.3 文档与研发流程目录重组 (`docs/{design,plan,log,tests}`)
根据工程规范化要求，项目文档统一收拢至 `docs/` 目录下，形成四大支柱：
- [`docs/design/`](file:///f:/projects/jenny/docs/design/)：存放语言哲学总纲、演进路线图与 `specs/00~11` 详细规范；
- [`docs/plan/`](file:///f:/projects/jenny/docs/plan/)：存放每个阶段/特性的前置开发计划（开工前必写）；
- [`docs/log/`](file:///f:/projects/jenny/docs/log/)：按日期与阶段记录开发过程、架构调整与踩坑复盘；
- [`docs/tests/`](file:///f:/projects/jenny/docs/tests/)：存放准出验收标准、基准测试实测报表（TCR / ECC / 契约拦截率 / Pass@1）。

---

## 3. 已完成事项清单

- [x] 初始化 Git 仓库并建立 `.gitignore`
- [x] 编写并更新 [`AGENTS.md`](file:///f:/projects/jenny/AGENTS.md)、[`MEMORY.md`](file:///f:/projects/jenny/MEMORY.md)、[`README.md`](file:///f:/projects/jenny/README.md)，植入 `plan -> log -> tests` 研发铁律
- [x] 建立 `compiler/`、`benchmarks/`、`patterns/`、`stdlib/` 脚手架目录说明
- [x] 编写 Stage 0 实施计划 [`docs/plan/stage0_jenny_nano_plan.md`](file:///f:/projects/jenny/docs/plan/stage0_jenny_nano_plan.md)
- [x] 编写 Stage 0 验收与测试矩阵 [`docs/tests/stage0_acceptance_criteria.md`](file:///f:/projects/jenny/docs/tests/stage0_acceptance_criteria.md)

---

## 4. 下一步行动 (Next Actions)

1. 执行 [`PLAN-STAGE0-001`](file:///f:/projects/jenny/docs/plan/stage0_jenny_nano_plan.md) 的 **Milestone 1**：在 `benchmarks/seed_10/` 下编写 `B01_ring_buffer`、`B02_http_parser`、`B05_order_pipeline` 的 Jenny (`.jni` + `.jn`) 与等价 Rust (`.rs`) 对照代码。
2. 执行 **Milestone 2**：编写 `benchmarks/eval/measure_tokens.py`，跑出首批 TCR 与 ECC 实测数据并填入 `docs/tests/stage0_acceptance_criteria.md`。
3. 执行 **Milestone 3 & 4**：实现 `compiler/jenny-nano` 原型转译器，调用 `clang.exe` 跑通 `@example` 沙箱测试与变异体 Bug 拦截测试。
