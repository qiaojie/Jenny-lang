# 🗺️ Spinning Jenny (`Jenny`) 工程演进路线图 (Master Roadmap `v0.1 -> v1.0`)

> **文档定位**：本文件是 **Jenny 编程语言** 从最小契约原型（`Jenny-Nano v0.1`）迈向工业级 AI 原生系统语言（`Jenny v1.0`）的全局工程作战沙盘与里程碑追踪表。  
> **工程纪律**：每一个 Stage 与 Milestone 的推进，必须严格遵循 [`AGENTS.md`](./AGENTS.md) 规定的 **`plan` (`docs/plan/`) $\rightarrow$ `log` (`docs/log/`) $\rightarrow$ `tests` (`docs/tests/`)** 闭环研发铁律，未达标严禁跨阶段膨胀。

---

## 1. 全局五阶演进沙盘 (5-Stage Evolution Panorama)

```mermaid
flowchart LR
    S0["🟢 Stage 0 (v0.1): Jenny-Nano\n【文学化契约核 + C99 沙箱】\n✅ 已通关 (TCR=0.756, 11/11 拦截)"]
    S1["🎯 Stage 1 (v0.2): Jenny-Flow\n【三层错误截断 + 线性控制流】\n⏳ 下一阶段 (目标: 4层调用链 TCR≤0.55)"]
    S2["⚪ Stage 2 (v0.3): Jenny-Mem\n【双轨内存 *T/^T + 三态借用检查】\n待启动 (目标: 借用报错率降低 ≥85%)"]
    S3["⚪ Stage 3 (v0.4): Jenny-Spin\n【Trait/delegate + @spin 白盒元编程】\n待启动 (目标: 领域代码 10x~30x 压缩)"]
    S4["⚪ Stage 4 (v0.5~v1.0): Jenny-Native\n【Fiber 并发 + LLVM/WasmGC + RLVR】\n待启动 (目标: 自举与 7B 专属模型发布)"]

    S0 ==> S1 ==> S2 ==> S3 ==> S4
```

### 全局阶段进度总表

| 阶段与版本号 | 代号与核心主题 | 核心交付物 | 量化准出门禁 (Gate Criteria) | 当前状态 | 关联归档 (`plan` / `log` / `tests`) |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Stage 0 (`v0.1`)** | **`Jenny-Nano`**<br>文学化蓝图与一等公民契约核 | `compiler/jenny-nano`<br>`benchmarks/seed_10` (`B01`~`B10`)<br>`benchmarks/eval` | • `TCR <= 0.85` (实测 **`0.7564`**)<br>• `ECC >= 65%` (实测 **`72.41%`** vs Rust)<br>• `19/19 @example` & `11/11` 变异拦截 | 🟢 **已完成** | [Plan 1](./docs/plan/stage0_jenny_nano_plan.md) · [Plan 2](./docs/plan/stage0_seed10_expansion_plan.md)<br>[Log 1](./docs/log/2026-10-17_stage0_kickoff.md) · [Log 2](./docs/log/2026-10-17_stage0_execution_log.md)<br>[Tests](./docs/tests/stage0_acceptance_criteria.md) |
| **Stage 1 (`v0.2`)** | **`Jenny-Flow`**<br>三层错误截断与线性数据流 | `compiler/jenny-flow` (AST/类型检查)<br>16B `AnyError` + Error Trace RingBuffer<br>4 层调用链基准 (`B11_layered_gateway`) | • 4 层调用链 `TCR <= 0.55` (省 $\ge 45\%$)<br>• 底层新增错误上层签名修改率 `0%`<br>• `Pass@1 >= 88%`, `Heal@2 = 100%` | 🎯 **待启动** | *待建：`docs/plan/stage1_jenny_flow_plan.md`* |
| **Stage 2 (`v0.3`)** | **`Jenny-Mem`**<br>双轨内存 (`*T`/`^T`) 与三态借用 | `compiler/jenny-mir` (所有权/借用分析)<br>`*T` / `*in(arena)` / `^T` 运行时<br>5 道借用噩梦对比基准 (`Mem-Bench-5`) | • 内存安全静态拦截率 `100%`<br>• 相比 Rust 减少 $\ge 85\%$ 借用/生命周期报错<br>• `--ai-json` 自动修复补丁命中率 $\ge 95\%$ | ⚪ 规划中 | *待建：`docs/plan/stage2_jenny_mem_plan.md`* |
| **Stage 3 (`v0.4`)** | **`Jenny-Spin`**<br>零样板多态与 `@spin` 白盒纺纱 | `compiler/jenny-spin` (内置 Meta-VM)<br>`patterns/{fsm,codec,crud}`<br>`jenny distill` 反向提炼器 | • 领域业务代码压缩比 `TCR <= 0.10` (`10x+`)<br>• `.spun/` 白盒展开编译通过率 `100%`<br>• Meta-VM 沙箱 100% 确定性零宿主逃逸 | ⚪ 规划中 | *待建：`docs/plan/stage3_jenny_spin_plan.md`* |
| **Stage 4 (`v0.5~v1.0`)** | **`Jenny-Native`**<br>结构化并发、双后端与 RLVR 训练 | `std::fiber` 协程运行时<br>`libclang` C 互操作 + LLVM / WasmGC 后端<br>`spindle` 包管理器 + `Jenny-Coder-7B` | • Debug 增量重编 `< 0.2s`，缓存硬上限 `2GB`<br>• WasmGC 产物零运行时体积膨胀<br>• `Jenny-Coder-7B` 超越通用大模型零样本表现 | ⚪ 规划中 | *待建：`docs/plan/stage4_jenny_native_plan.md`* |

---

## 2. 分阶段详细里程碑拆解 (Detailed Stage Breakdown)

### 🟢 Stage 0 (`v0.1`)：`Jenny-Nano` 最小可行契约核（已完成 ✅）

> **阶段定位**：利用本地 `Python 3.11 + LLVM clang.exe (C99)` 快速构建原型验证闭环，用真实数据验证 `.jni` 文学化蓝图、去 `&T` 参数模式与一等公民契约系统的有效性。  
> **参考规范**：[模块二](./docs/design/specs/02_types_and_adt.md)、[模块三](./docs/design/specs/03_syntax_and_control_flow.md)、[模块九](./docs/design/specs/09_literate_blueprint_and_contracts.md)

- [x] **M0.1：工程脚手架与研发宪章建立**
  - 初始化 Git 仓库，建立 [`AGENTS.md`](./AGENTS.md)、[`MEMORY.md`](./MEMORY.md)、[`README.md`](./README.md) 与 `docs/{design,plan,log,tests}` 闭环研发目录。
- [x] **M0.2：`Jenny-Seed-10` 全量 10 大黄金种子基准集落地 (`benchmarks/seed_10/`)**
  - 完成 `B01_ring_buffer`、`B02_http_parser`、`B03_expr_evaluator`、`B04_lru_ttl_cache`、`B05_order_pipeline`、`B06_log_aggregator`、`B07_audio_normalizer`、`B08_storage_decorator`、`B09_order_fsm`、`B10_concurrent_aggregator` 的 `.jni` + `.jn` + `.rs` 共 30 个源码文件。
- [x] **M0.3：Token 经济学与 v2.0 语法红线评测器 (`benchmarks/eval/measure_tokens.py`)**
  - 实测 10 题总体 **`TCR = 0.7564`**（平均节省 **24.36%** Token），`.jni` 蓝图上下文节省率 **`72.41%`**（vs Rust），`SYN-01` ~ `SYN-05` 语法违规数为 **0**。
- [x] **M0.4：`jenny-nano` 契约织入器、C99 转译器与变异测试 (`compiler/jenny-nano/jenny_nano.py`)**
  - 自动织入 `requires ... else`、`ensures`（含 `old(expr)` 快照）与 `struct invariant` 并生成 `.spun/c99_build/*.c`；
  - 经 `clang.exe -std=c99 -O1 -Wall` 编译运行 **19/19 (`100%`)** 个 `@example` 沙箱用例全部通过；
  - 注入 **11/11 (`100%`)** 个伪造实现变异体（`MUT-B01-A` ~ `MUT-B10-A`）全部被契约守卫拦截（退出码 `42`）并输出结构化 JSON 诊断。

---

### 🎯 Stage 1 (`v0.2`)：`Jenny-Flow` 三层错误截断与线性控制流（下一阶段 ⏳）

> **阶段定位**：将原型编译器从行级正则辅助解析升级为**完整的词法/递归下降 AST 前端与双向类型检查器**，完整落地三层错误截断运行时（16 字节寄存器内联 `AnyError` + 16 槽零成本 Error Trace RingBuffer）与线性数据流语法。  
> **参考规范**：[模块二](./docs/design/specs/02_types_and_adt.md)、[模块三](./docs/design/specs/03_syntax_and_control_flow.md)、[模块五](./docs/design/specs/05_errors_and_effects.md)

- [ ] **M1.1：手写容错递归下降 Parser 与 AST 类型检查器 (`compiler/jenny-flow/`)**
  - 支持完整表达式优先级、块级作用域、带负载和类型 `enum`（Tagged Union）、可空类型 `T?` 与 `??` 空合并运算符；
  - 支持容错词法恢复（如包容 LLM 偶发尾部分号 `;`）与带行列号的 `--ai-json` 诊断输出。
- [ ] **M1.2：三层错误截断体系与零成本轨迹环 (16-Byte `AnyError` & RingBuffer)**
  - 在 C99 运行时头文件（`jenny_rt.h`）中正式实现 **16 字节双寄存器内联 `AnyError` (`{ u64 type_id_and_meta, u64 inline_payload_or_ptr }`)**，保证 $\le 8$ 字节小错误 100% 零堆分配；
  - 实现线程局部 16 槽位 **Error Trace RingBuffer**，在 `?` 传播与 `raise` 时以单条指令记录文件名、行号与函数名；
  - 支持 `catch err { ... }` 就地错误恢复与 `if err is SpecificError` 动态向下类型还原。
- [ ] **M1.3：线性控制流与函数式管道 (`|>`、闭包与具名参数)**
  - 支持 `if x is Pattern && cond` 与 `guard x is Pattern else { ... }` 解构绑定；
  - 支持管道操作符 `x |> f(a, _)`、轻量级内联闭包 `fn(x) => expr`、调用处具名参数 `key: val` 以及同符号数值无损自动拓宽（`u8 -> u32 -> i64`）。
- [ ] **M1.4：四层调用链 A/B 对照基准实验 (`B11_layered_gateway`)**
  - 构建 `Storage -> Repository -> DomainService -> HttpController` 四层真实调用链基准，验证相比 Rust 每层手写 `From` 错误枚举包装节省 $\ge 45\%$ Token，且底层新增基础设施错误时上层签名实现 **0 修改**。

---

### ⚪ Stage 2 (`v0.3`)：`Jenny-Mem` 双轨内存与三态参数模式静态检查器

> **阶段定位**：攻克系统级编程语言的核心壁垒——实现中端控制流图（MIR Lite）与三态参数所有权/借用静态分析器，用实证数据证明“废除 `&T`，解耦存储拓扑（`T`/`*T`/`^T`）与参数意图（默认只读借用/`mut`/`own`）”可消除大模型 85% 以上的借用检查报错。  
> **参考规范**：[模块一](./docs/design/specs/01_memory_and_ownership.md)、[模块五 (`effects`)](./docs/design/specs/05_errors_and_effects.md)

- [ ] **M2.1：三态参数模式静态检查器 (`x: T` / `mut x: T` / `own x: T`)**
  - 静态强制默认参数 `x: T` 与 `self` 在函数体内 100% 不可变，且调用后实参在调用方作用域内永远保持有效（彻底消除意外 Move）；
  - 静态检查 `mut x: T` 的局部排他可变借用（禁止同一语句内对同一变量传递多个重叠可变借用）；
  - 静态追踪 `own x: T` 与 `own self`（如 `fn drop(own self)`）的所有权消耗，拦截 Use-After-Own 悬垂访问并生成一键修复补丁建议。
- [ ] **M2.2：双轨堆内存原语 (`*T` 原生独占堆 vs `^T` 托管共享句柄)**
  - 实现 `*T` 唯一所有权堆分配、确定性作用域末自动 `drop` 与 `*in(arena)` 区域批量分配；
  - 实现 `^T` 托管共享句柄（Stage 2 先接入轻量级非原子/原子引用计数 RC 或 Boehm/Immix 原型运行时），支持双向链表与 DAG 图结构零生命周期标注自由互指；
  - 实现自动栈绑定视图逃逸分析：自动识别含 `str` 或 `[]T` 切片的 `struct`，静态禁止将其装箱进 `*T`/`^T` 或作为非借用返回值逃逸出宿主栈帧。
- [ ] **M2.3：静态副作用契约检查 (`effects [IO, AllocGC, Unsafe]`)**
  - 验证无 `effects` 标注的函数 100% 纯净（禁止调用含 `IO` 或 `AllocGC` 的下层函数）。
- [ ] **M2.4：“借用检查器噩梦” 5 题生死对照实验 (`Mem-Bench-5`)**
  - 在双向链表、LRU 哈希链表、零拷贝报文切片树、图节点遍历更新等 5 道经典题上对比 Jenny v0.3 与 Rust 的首次编译通过率（目标：Memory `Pass@1 >= 90%`）。

---

### ⚪ Stage 3 (`v0.4`)：`Jenny-Spin` 多态委托与 `@spin` 编译期白盒纺纱

> **阶段定位**：启动编译期确定性字节码虚拟机（Meta-VM），落地 `trait`、`delegate` 与 `@spin` 领域 DSL 标准模板库（`Spindle Patterns`），实现业务代码 10x ~ 30x 的极限 Token 压缩。  
> **参考规范**：[模块四](./docs/design/specs/04_traits_and_generics.md)、[模块六](./docs/design/specs/06_spin_metaprogramming.md)

- [ ] **M3.1：`trait` 契约、自动合成与 `delegate` 一等委托**
  - 实现纯数据 `struct`/`enum` 自动合成 `==`, `!=`, `.hash()`, `.to_debug_str()`；
  - 实现 `trait`（含 `T.Item` 关联类型点号投影）、`dyn Trait` / `*dyn Trait` / `^dyn Trait` 动态分发胖指针；
  - 实现 `delegate Trait to self.field` 一行式零样板组合转发。
- [ ] **M3.2：内置 Meta-VM 沙箱与 `@spin` 白盒代码生成**
  - 实现 `@spin fn`、参数化 `@apply(pattern(...))`、块级声明式 `@spin dsl { ... }` 与 `@spin if` 条件编译；
  - 强制执行**纯增量追加原则**（禁止篡改原结构体已声明字段），所有生成代码自动格式化落盘至 `.spun/<module>.spun.jn`。
- [ ] **M3.3：三大官方纱锭模板库 (`patterns/{fsm,codec,crud}`) 与 `jenny distill`**
  - 落地 `fsm::state_machine`、`codec::binary`、`crud::service` 三大标准模板；
  - 实现 `jenny distill` 重复代码 AST 结构比对与 `@spin` 模板反向提炼工具。

---

### ⚪ Stage 4 (`v0.5 ~ v1.0`)：`Jenny-Native` 结构化并发、工业级双后端与 RLVR 模型协同训练

> **阶段定位**：在语言特性经过前四阶段实证冻结后，全面切换为工业级高性能原生/Wasm 双后端，完成零膨胀极速构建系统与专属 `Jenny-Coder` 模型训练。  
> **参考规范**：[模块七](./docs/design/specs/07_concurrency_and_fiber.md)、[模块八](./docs/design/specs/08_c_interop_wasm_and_ecosystem.md)、[模块十](./docs/design/specs/10_fast_compilation_and_anti_bloat.md)、[模块十一](./docs/design/specs/11_llm_codesign_and_empirical_training.md)

- [ ] **M4.1：`Fiber` 结构化并发与跨线程无数据竞争检查 (`std::fiber`)**
  - 实现 `effects [Async, Parallel]`、`fiber::all(t1, t2).await?`、`fiber::race(t1, t2).await?` 与 `fiber::scope` 级联取消；
  - 静态检查跨线程传递规则：`own *T` 零拷贝移交、不可变 `^T` 共享、可变 `^T` 跨线程静态拦截。
- [ ] **M4.2：内置 `libclang` 零胶水 C 互操作与 LLVM / WasmGC 双后端**
  - 实现 `import c "header.h"` 直接解析 C 头文件与 `.as_raw_ptr()` 显式 FFI 边界跨越；
  - 实现 LLVM 原生后端与 WebAssembly 双轨映射（`*T` $\rightarrow$ Linear Memory，`^T` $\rightarrow$ WasmGC `structref` + `table<anyref>` 跨堆桥接 + `@export(wasm)` 自动生成 WIT/`.d.ts`）。
- [ ] **M4.3：防膨胀极速增量构建系统 (`spindle` & `.jenny-cache/`)**
  - 实现 `.jni` 蓝图 ABI 防火墙（修改 `.jn` 下游零重编）、Debug 默认字典传递多态 vs Release 单态化、以及默认硬上限 **2GB** 的 LRU 内容寻址缓存池（`.jenny-cache/`）。
- [ ] **M4.4：Compiler-in-the-Loop RLVR 强化学习与 IDE 插件生态**
  - 基于 `jennyc` 四维可验证奖励函数（编译通过 + `@example` 沙箱 + 契约覆盖 + Token 紧凑度），在开源 7B/14B 代码模型上运行 SFT + GRPO 强化学习，发布 `Jenny-Coder` 权重与 `.jni` 蓝图折叠 IDE 插件。

---

## 3. 路线图维护准则

1. 每当开启一个新的 Stage，必须先在 `docs/plan/` 下创建对应的 `stageN_<name>_plan.md`，并在本文件的总表中挂载相对路径链接。
2. 每当完成一个 Milestone 或准出测试，必须同步勾选本文件中的 `- [x]` 复选框，并更新 [`MEMORY.md`](./MEMORY.md)。
