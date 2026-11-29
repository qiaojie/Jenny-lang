# BAML 编程语言（`BoundaryML/baml`）全景调研报告

> **调研日期**：2026-11-29
> **调研对象**：本地克隆仓库 `BoundaryML/baml`（`HEAD = dd7bc974ee`，2026-11-27）
> **关联深度报告**：[`baml_agent_toolchain_and_compiler_engineering.md`](./baml_agent_toolchain_and_compiler_engineering.md)（Agent 原生工具链、语言自省、AST 复杂度度量与编译器工程专项拆解）

---

## 1. 核心定性与项目演进脉络

**BAML**（*Basically A Made-up Language*，Apache-2.0 协议，由西雅图 Boundary 团队开发）早期以“面向 LLM 结构化输出的提示词与 Schema 工程 DSL”为人熟知。但对本地仓库源码的实测盘点表明：**BAML 已完成从“外部提示词 DSL（v0）”向“面向 AI Agent 的通用静态类型编程语言（`baml_language`）”的彻底代际跃迁**（`README.md`、`README.v0.md`、`CHANGELOG.md`）。

官方对其新一代形态的核心定位是：
> **“BAML is the programming language for agents. BAML looks like TypeScript, but every feature is built so agents make fewer mistakes.”**

这里的“面向 Agent”包含双重含义：
1. **面向编写代码的 Coding Agent**：语法、类型系统、目录命名空间与 CLI 工具链处处针对 LLM 编码的高频幻觉与易错点做减法和硬约束；
2. **面向运行态的 AI Agent 工作流**：将多模态提示词模板、多厂商客户端编排、容错结构化解析（SAP）、并发工具调用、全链路追踪录制内化为标准库与语言一等公民。

### 1.1 仓库双轨架构与代码规模实测

当前仓库内同时维护 Legacy `v0`（`0.226.x`，2026-07 PR `#4297` 正式归入 v0 维护线）与新一代 `baml_language`（`0.26.x`，主力演进线）两套独立 Rust 工作区：

| 区域 | 核心职责 | 文件数 | 实测代码行数 | 备注 |
| :--- | :--- | ---: | ---: | :--- |
| `baml_language/crates/` | **新一代编译器（`compiler2`）、`BEX` 虚拟机/GC、SAP、LSP、CLI 与本地遥测 SQL 引擎（75 个 Crate）** | 1,230 `.rs` | **706,446** | 当前主线核心，MSRV Rust `1.91.1`（Edition 2024） |
| `baml_builtins2/baml_std/` | **用 BAML 自举编写的标准库**（容器、网络、加密、反射、`ai` Agent 循环、各模型厂商客户端、测试与追踪） | 128 `.baml` | **39,362** | 编译期 `include_str!` 注入前端，`build.rs` 生成宿主绑定 |
| `baml_language/sdks/` + `sdk_tests/` | 多宿主语言 SDK 代码生成与 CFFI/Wasm 桥接测试（Python、TS、Go、Rust、Java、C#、C++、Swift、Ruby） | 218 `.rs` | **102,623** | 支持全量独立运行或单函数渐进嵌入宿主工程 |
| `engine/` | Legacy BAML v0 引擎（Jinja2 模板 `#"..."#` + 初代运行时与代码生成器，排除 `vendored/`） | 1,125 `.rs` | **274,030** | 维持既有 `0.226.x` 生产用户安全更新 |

其中 `baml_language/crates/` 内部规模最大的核心模块依次为：字节码虚拟机 `bex_vm`（78.7k 行）、双向类型与效应检查器 `baml_compiler2_hir_ty`（58.6k 行）、异步宿主引擎 `bex_engine`（48.0k 行）、编译器快照与规格测试集 `baml_tests`（47.7k 行）、Agent 原生命令行 `baml_cli`（40.7k 行）、IDE 语义服务 `baml_ide`（29.7k 行）、控制流中端 `baml_compiler2_mir`（26.7k 行）、容错解析器 `bex_sap`（23.0k 行）及遥测 SQL 查询引擎 `baml_query_btel`（20.2k 行）。

---

## 2. 语言设计体系：如何让 Coding Agent 少犯错？

权威规范见 `baml_language/TYPE_SYSTEM.md` 与随工具链分发的 `skills/baml-core/SKILL.md`。BAML 的整体设计策略可概括为：**保留 TypeScript 的低陌生感表层语法，换装 Rust 级别的健全静态语义与穷尽检查，辅以 Go 风格的扁平目录包管理与无色并发**。

### 2.1 集合论 + 名义混合类型系统（Set-Theoretic & Nominal Types）

1. **三条底层铁律（`TYPE_SYSTEM.md` §Implementation & Design Guidelines）**：
   - **黄金法则**：运行期值绝不违反编译期类型契约；彻底移除 `any` 与不安全类型强转。
   - **运行期类型驻留（Type Persistence）**：类型不擦除，每个运行期值都携带唯一具体类型（容器亦持有元素类型元数据），`v is T`、`match` 类型分支与 `reflect` 反射包均为一等公民。
   - **编译报错优于隐式擦除或猜测**：具体类型之间不存在任何隐式子类型转换（例如 `int` 与 `float` 内存表示不同且转换有损，严禁静态互转）。
2. **类型分类学**：
   - **具体类型（Concrete）**：`int`（64 位有符号）、`float`、`bigint`、`bool`、`string`、`Uint8Array`、单元类型 `null`（`void` 为 `null` 的同义别名）、`class`（引用语义、字段默认可变）、`enum`（纯标签枚举，不含载荷与方法；带载荷的代数数据类型统一用多个 `class` 的并集 `Queued | Retrying | Done` 表达）、函数类型、`baml.future.Future<V, E>` 与元类型 `reflect.Type`。
   - **抽象类型（Abstract）**：集合并集 `A | B`（可空类型 `T?` 定义为 `T | null`）、接口存在类型（直接书写接口名 `Animal`，省略 `dyn` 关键字）、顶类型 `unknown`；底类型为 `never`（空集，`T | never == T`）。
   - **字面量类型（Literal）**：`"draft" | "final"`、`1`、`true`、`MyEnum.Variant` 作为对应具体类型的单元素子集；配合双向定型中的 Freshness / Widening 机制（`let x = 42` 自动拓宽为 `int`，显式标注 `let x: 42 = 42` 则保留字面量类型）。
3. **泛型严格不变（Invariance）——修补 TypeScript 最大健全性漏洞**：
   - `T[]`、`map<K, V>` 与泛型 `Class<T>` 的类型参数**一律不变**，编译期直接拒绝将 `int[]` 赋给 `(int | string)[]` 后写入 `"hello"` 污染原数组的经典 TS 漏洞。
   - 若需构造元素超类型的容器，必须使用列表/映射字面量展开语法 `let animals: Animal[] = [...dogs];` 显式创建浅拷贝新容器。
4. **等递归（Equirecursive）类型别名与可构造性守卫**：
   - 递归类型别名（如 `type JSON = string | int | bool | null | JSON[] | map<string, JSON>`）按正则树上的 $\mu$ 类型做余归纳（Coinductive）等价与子类型判定（`type A = int | A[]` 与 `type B = int | B[]` 完全等价）。
   - 编译器对类型依赖图的每个强连通分量（SCC）强制要求**至少穿过一条 `List` 或 `Map` 结构边**，拒绝 `type A = A`、`type A = A?` 等无构造基底的循环（`E0068`）。
5. **并发安全的流敏感窄化（Flow Narrowing）**：
   - 支持 `x is Pattern`、`x != null`、真值条件、短路逻辑 `&&` / `||` 以及早退守卫（`if (x == null) { return; }`）的流敏感类型窄化，并在 `match` 兜底臂自动做集合差集缩窄（如 `A | B | null` 匹配掉 `null` 与 `A` 后，`let rest` 精确缩窄为 `B`）。
   - **关键防并发踩坑规则**：**只允许窄化“未被任何闭包或 `spawn` 捕获的局部变量”**；字段路径（`h.v is A`）与下标路径（`xs[0] is A`）**一律禁止窄化**（报 `E0007`）。原因在于绿色线程可在语句间并发交错改写堆对象字段，二次求值无法保证仍是原值；读取字段窄化必须用单次求值的 `if let v: A = h.v { ... }` 或 `match (h.v)`。
6. **块级刚性运行期类型绑定（Scoped Runtime Type Bindings）**：
   - 2026-09 起彻底废除旧版运行期类型槽与延迟检查门禁（`CONTRACTS.md` BEP-066），改为语句级刚性类型参数绑定：
     ```baml
     let type T extends MyInterface = runtime_type_expr else { return fallback };
     ```
   - 语句执行时动态校验一次 `runtime_type_expr` 是否为满足接口约束的具体类型，随后将 `T` 作为当前栈帧的刚性类型参数注入词法块：块内 `Wrapper<T>`、`f<T>(x)` 全走静态类型检查；**任何提及 `T` 的值或未决推导变量严禁逃逸出该词法块**（`E0172`，抛出类型则按变型规则计算不含 `T` 的最近超类型松弛）。

### 2.2 扁平接口与 ACI 合一一致性（Interfaces & Coherence）

- **组合与 `requires` 取代类继承**：BAML 无类继承；接口通过 `interface Pet requires Animal, Named` 声明超接口前提，支持默认方法与关联类型（`type Item`），运算符与插值全部映射到标准库接口（`baml.ops.Add`、`Compare`、`Equals`、`baml.ToString`、`ToJson` / `FromJson`）。同名接口方法冲突时报错 `E0121`，须显式写 `obj.upcast<I>().m()` 消歧（近期刚由 `.as<T>` 更名为 `.upcast<T>()`）。
- **孤儿规则与并集一致性（Coherence）失败关闭**：每个具体类型对同一接口最多有一个实现。由于 BAML 允许在泛型位置出现满足结合律、交换律、幂等性（ACI）的并集类型，`implement` 块重叠判定在一般情形下等价于 **NP-hard 的 ACI 合一问题**（`TYPE_SYSTEM.md` 末尾专门给出了 3-SAT 归约构造）。编译器对常见名义不交情形做快速判定，对复杂组合设置搜索预算上限，超时无法证伪重叠时**保守拒绝（Fail-Closed）**。

### 2.3 静态受检错误与效应推导（Typed `throws`）

- **错误即带字段的普通 `class`**：无特殊异常继承树，`throw UserNotFound { id: id }` 直接抛出类实例。
- **签名契约 + 局部推导 + 部分通配 `_`**：
  - 接口方法与原生绑定函数必须显式声明 `throws`（不抛错写 `throws never`）；
  - 普通函数与闭包可显式声明（编译器静态核查不越界），也可省略交由编译器从函数体精确推导；
  - 支持**部分开放子句 `throws DomainError | _`**，既将核心业务错误固定在公开契约中，又把底层基础设施错误（如 JSON/IO 细碎错误）留给编译器推导并入，避免退化为抹平一切的 `throws unknown`；
  - 高阶函数接收回调形参 `arg: () -> void` 省略 `throws` 时，编译器自动为其脱糖注入隐式效应泛型参数，按调用点精确透传闭包的错误集合。
- **部分拦截 `catch` vs 穷尽兜底 `catch_all` + 错误因果链**：
  - `expr catch (e, ctx) { NotFound => null }` 只消费列出的错误类型，其余错误自动继续外抛；处理块内若抛出新错误，自动挂接至 `baml.errors.Context` 链，可通过 `ctx.root_cause()` 追溯源头失败；
  - `expr catch_all (e) { ... }` 要求穷尽处理全部可能错误，用于工作流顶层收口。

### 2.4 无色并发、资源生命周期与防 AI 幻觉语法约束

- **无色绿色线程**：无 `async fn` 染色；并发通过 `spawn with sem, cancel_token { ... }` 启动绿色线程返回 `Future<V, E>`，配合 `await` 与 `baml.future.all` / `all_settled` / `race` / `any` 编排；共享对象状态用基于对象键的可重入块 `baml.sync.atomic(self, () -> { ... })` 保护。
- **`defer` + 幂等终结器 `cleanup`**：`defer { ... }` 在作用域任意出口（正常结束、`return`、`throw`）按 LIFO 执行；类若定义 `function cleanup(self) -> void`，无论是手动调用、`defer` 调用还是最终被 GC 回收，运行时保证每实例**至多执行一次**。
- **零 `import` 的目录命名空间**：`baml_src/` 下以 `ns_<name>/` 命名的子目录自动构成命名空间 `<name>`（普通目录仅作物理分组不建命名空间）；同命名空间跨文件直接可见，跨命名空间一律写 `root.<ns>.<item>`，彻底根除 AI 编写相对路径导入与重导出时的幻觉。
- **针对高频编码错误的硬裁剪**：
  - `+` 仅限数值运算（`"count=" + 5` 编译拒绝，强制用反引号插值 `` `count=${5}` ``）；`int / int` 固定截断整除，混合 `float` 才升为浮点除；
  - 废除三元运算符 `?:`（`if (c) { a } else { b }` 本身即表达式）；
  - **带默认值的参数强制具名传参**：声明 `function f(a: int, b: int = 10)` 后，写 `f(1, 2)` 直接报错，必须写 `f(1, b = 2)`，防止多可选参数错位；
  - 顶层只允许不可重绑定的 `const NAME = ...`（在包 `$init` 阶段按 Go 规则做跨函数传递依赖分析与拓扑排序初始化，循环依赖报 `E0181`，编译期看不穿的虚调用读取未初始化全局则由 VM `pending_globals` 运行期拦截）。

---

## 3. 编译器、运行时与 AI 原生基础设施

### 3.1 `compiler2`：基于 Salsa 的增量查询流水线

`baml_language/ARCHITECTURE.md` 确立了两条核心架构纪律：
1. **“AST 之前做结构降级，AST 之后只做增量查询”**：
   - `baml_syntax` + `baml_parser`：Logos 词法 + 手写容错递归下降解析器，生成保留完整 Token 与注释位置信息的无损强类型语法树 `FileTree`（供 `baml_fmt` 直接打印格式化）。
   - `baml_compiler2_ast`（纯函数结构脱糖，无 Salsa 依赖）：在此完成绝大多数特性归一化——**LLM 函数在此直接展开为原函数 + `@spec` / `@render_prompt` / `@build_request` / `@parse` / `@stream` 五个普通伴生函数**，下游类型检查、MIR 与字节码层完全感知不到“LLM 函数”的特殊存在。
   - `baml_compiler2_hir`：构建词法作用域树、闭包捕获集合与包符号表；通过**剥离源码位置的防火墙查询（`*_data`）+ 平行 `*_source_map`** 实现 Salsa Early Cutoff，确保修改注释或空白不会击穿跨项缓存。
   - `baml_compiler2_hir_ty`：借鉴 `rust-analyzer` 的 `hir-ty`，基于 `ena` 并查集（支持快照与回滚）执行双向类型推导、模式穷尽性/不可达分支判定、接口一致性求解与 `throws` 效应推导。
   - `baml_compiler2_mir` → `baml_compiler2_emit`：降级为基本块 CFG（在此统一 `for` / `while` 三种循环，并将闭包捕获的可变局部变量包装为间接引用 `Cell`），最后经栈化（Stackification）生成 `BexVm` 字节码。
2. **标准库双通道单一真值源（`baml_builtins2`）**：
   - 3.9 万行 `.baml` 标准库源码在编译器侧直接作为预置包参与完整类型检查；在宿主构建侧由 `baml_builtins2_codegen` 解析 `$rust_function` / `$rust_io_function` 桩代码，自动生成 Rust Trait 层级与静态分发的 `SysOp` 枚举。

### 3.2 `BEX` 统一堆、并发 TLAB 与安全点复制压缩 GC

- **Deno/V8 式异步驱动（`bex_engine` + `bex_vm`）**：每个任务运行在轻量栈式虚拟机 `BexVm` 中，纯计算同步高速跑字节码，遇到网络/文件等 `SysOp` 时挂起让出给 Tokio 异步调度器。
- **无锁 TLAB + 单趟 Cheney 复制压缩 GC（`bex_heap`）**：
  - 堆内存低地址段为**编译期永久对象区**（密封时断言绝不持有运行期指针，GC 零扫描开销），高地址段为运行期区；
  - 每个并发 `BexVm` 独占一块线程局部分配缓冲区（`Tlab`），日常分配与字段写完全无锁；
  - 回收通过 `HeapPermitManager` 信号量在异步挂起安全点统一泊车所有活跃 VM，将 Gen0（TLAB 苗圃）与 Gen2 中的存活对象单趟紧凑复制到目标半区（旧单元头部直接覆写 `FORWARDED` 新地址，零外部转发表），修复栈根与 `sharded_slab` FFI 句柄表后恢复执行。
- **混合 MIR→Rust AOT 后端（`baml_compiler2_rust`）与单文件打包（`baml pack`）**：
  - 支持将可静态下降的 MIR 函数直接编译为原生 Rust 函数（`CompiledBodyTable`）替代字节码执行，并内置**全程序不动点逃逸分析（`stack.rs`）**，将不逃逸、无终结器的标量字段类实例直接提升为栈上原生 Rust `struct`；
  - `baml pack` 利用 `libsui` 将 Borsh 序列化的程序包与遥测配置嵌入宿主二进制，且可根据入口函数的 BAML 参数类型自动派生命令行参数解析器。

### 3.3 自举 Agent 运行器、SAP 容错解析与 Agent 原生 CLI

1. **一等公民 `FunctionSpec` 与标准库 `ai.Agent`**：
   - 调用 LLM 函数 `Extract(raw)` 本质是运行 `ai.Agent.new(...).run(Extract@spec(raw)).value`。`ai.Agent` 完全由 BAML 标准库编写（`baml_std/ai/runner.baml`），内置多工具并发调用、结构化 `Journal` 事件回调以及可配置的 Schema 纠错重问；`${cache()}` 插值可自动适配 OpenAI、Anthropic 与 Bedrock 各自的 Prompt Caching 线协议。
2. **SAP（Schema-Aligned Parsing，`bex_sap`）**：
   - 摆脱对模型原生 Tool Calling / Structured Outputs API 的绑定，先经 `jsonish` 容错解析器提取 Markdown 代码块、多 JSON 片段、修补未闭合字符串/括号并追踪流式 `CompletionState`，再经**带惩罚分数的类型强制转换器（`deserializer/score.rs`）**从候选树中选出失真最小的目标类型实例。
3. **专为 Coding Agent 打造的工具链闭环**（详见伴生深度报告 [`baml_agent_toolchain_and_compiler_engineering.md`](./baml_agent_toolchain_and_compiler_engineering.md)）：
   - **版本锁定的内嵌 Skill 门禁**：`baml agent install` 导出与当前编译器版本绑定的 `SKILL.md`，CLI 运行时自动拦截过期或缺失的 Agent Skill；
   - **语言自省 `baml describe`**：支持查项目符号、内建标准库完整实现源码、语言关键字、外语习惯词映射（TS Crosswalk）与 `--search` 语义检索；
   - **AST 级代码质量度量 `baml codequality`**：在脱糖前统计认知复杂度、圈复杂度、嵌套深度、NPath 与扇入扇出，辅助 Agent 即时重构；
   - **本地全量录制与 SQL 反编译回放**：`baml local recordings query` 支持在 SQLite 索引上跑 SQL，并用 `baml_code()` 函数将运行期值与动态反射类型直接反编译为字面量 BAML 测试代码。

### 3.4 真实落地水位核查

对照设计文档与源码测试，当前 `baml_language` 的真实工程水位如下：
- **已完成度极高的部分**：`hir_ty` 新一代类型与效应推导器已完成 BEP-066 切流；自举标准库（覆盖主流云与模型协议、HTTP/WS、加解密、文件系统、正则、反射）、`BexVm` + 复制式 GC、`bex_sap`、`baml_cli` 全套子命令与 9 语言 SDK 桥接框架均已跑通集成测试。
- **仍在收口演进的边界**：
  - `ARCHITECTURE.md` 坦诚记录了 Salsa Early Cutoff 的最后一处缺口：声明层（`item_data`）已完成无 Span 防火墙隔离，但作用域树查询 `infer_scope_types` 仍直接读取粗粒度 `no_eq` 的 `file_semantic_index`，因此单文件内改注释暂仍触发该文件体推导重跑（对应增量测试显式标 `#[ignore]` 留桩）；
  - `TYPE_SYSTEM.md` 标注为规范性（prescriptive）目标文档，个别边缘子句与用户自定义多包外部依赖清单（当前用户包固定依赖标准库 Prelude）仍在迭代中；
  - `baml_compiler2_rust` 原生 AOT 栈分配 v1 目前仅覆盖非泛型、纯标量/不可变字段、不跨挂起被调方的类实例，其余函数与对象自动留在字节码/GC 堆执行。

---

## 4. 与 Spinning Jenny（`Jenny`）的生态位及设计取舍对比

BAML 与 Jenny 共同验证了一个核心判断：**AI 编码时代需要一门“静态契约极严、表层心智负担极低、工具链原生服务 Agent”的新语言**。但两者的目标层与底层取舍高度互补而非同质：

| 维度 | BAML（`baml_language`） | Spinning Jenny（`Jenny`） |
| :--- | :--- | :--- |
| **核心生态位** | **AI Agent 编排与 I/O 密集型业务应用语言**（可独立运行或作为强类型 AI 层嵌入 Python/TS/Go） | **全谱系通用与系统级 AI 原生编程语言**（覆盖高性能底层组件到复杂业务工程） |
| **执行与内存模型** | 栈式字节码 `BexVm` + 统一并发 TLAB 复制式 GC（类对象一律堆引用语义、可变共享） | `.jni` 蓝图与 `.jn` 实现分离 → C99 原生后端；参数三态（只读 / `mut` / `own`）+ 五存储域（`stack` / `heap` / `arena` / `handle` / `gc`）分层管控 |
| **别名与并发安全** | 允许跨任务共享可变对象，靠程序员手动包裹 `baml.sync.atomic`；代价是编译期无法防数据竞争，且被迫**全面禁止字段与下标的流敏感窄化** | L0 静态硬保证：借用状态机静态拦截非法可变别名与悬垂视图，`Send` / `Sync` 封闭判定拦截跨线程越界，辅以编译期持锁分析与确定性仿真 |
| **多态与数据结构** | 集合论任意并集 `A \| B` + 纯标签 `enum` + 无 `dyn` 接口存在类型；一致性遇到 ACI 并集退化为 NP-hard 搜索预算截断 | 名义 `struct` / 带载荷 `enum` 代数数据类型 + 显式存储构造器 + P-24 模式目标不相交特化（可判定静态合一检查 `E0317`） |
| **错误与副作用契约** | 引用语义异常类 `throws E`（支持局部推导与 `throws E \| _` 部分开放）；无 I/O Effect 隔离（仅限制顶层 `$init` 禁 I/O） | 16B 零分配同构返回 `T ! E`（平凡值载荷 + `parent` 链 + 定长 `ErrorTrace`）；6 类系统 Effect 局部推导 + 模块边界显式授予 |
| **模块与契约视图** | 无 `import`，靠 `ns_*` 目录命名空间共享，Agent 依赖 `baml describe` 查询外部符号契约 | `.jni` 蓝图文件天然作为高信噪比契约摘要与测试载体，物理隔离接口规格与 `.jn` 实现细节 |

### 小结

- **Jenny 不宜照搬的部分**：BAML 的“万物皆可变 GC 引用 + 无 `import` 目录隐式可见 + 任意集合论并集”非常适合中小规模 Agent 编排脚本，但在大规模系统工程与 C99 零成本目标下会带来内存布局不定、别名不可控与跨模块依赖隐式耦合（这正是 Jenny 用五存储域、参数三态与 `.jni` 蓝图解决的核心问题）。
- **Jenny 极值得吸收的部分**：BAML 在**“如何用编译器和 CLI 工程手段把 Coding Agent 的准确率推到极致”**上做出了业界标杆级的探索——尤其是**内嵌语言自省（`describe` + 外来词拦截）、脱糖前 AST 认知复杂度体检（`codequality`）、工具链版本锁定的 Skill 自动门禁、零噪音 Agent 输出协议、增量缓存差分预言机，以及运行期值反编译转离线单测（`baml_code`）**。对这些机制的源码级拆解与 Jenny 落地建议，请参见伴生报告 [`baml_agent_toolchain_and_compiler_engineering.md`](./baml_agent_toolchain_and_compiler_engineering.md)。
