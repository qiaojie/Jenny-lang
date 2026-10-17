# Stage 0 实施计划：Jenny-Nano (v0.1) 核心子集与实证验证闭环

> **计划编号**：`PLAN-STAGE0-001`  
> **所属阶段**：Stage 0 (`Jenny-Nano v0.1`)  
> **状态**：待执行 (Ready for Execution)  
> **关联规范**：[`docs/design/演进路线与最小验证集.md`](file:///f:/projects/jenny/docs/design/%E6%BC%94%E8%BF%9B%E8%B7%AF%E7%BA%BF%E4%B8%8E%E6%9C%80%E5%B0%8F%E9%AA%8C%E8%AF%81%E9%9B%86.md)  
> **关联验收标准**：[`docs/tests/stage0_acceptance_criteria.md`](file:///f:/projects/jenny/docs/tests/stage0_acceptance_criteria.md)

---

## 1. 阶段目标 (Objective)

在不引入完整编译器后端、复杂并发（`Fiber`）、元编程（`@spin`）或垃圾回收器的前提下，以最小工程代价构建 **Jenny-Nano (v0.1)** 原型工具链（基于 Python 3.11 + 本地 LLVM `clang.exe` C99 转译后端），跑通 **“文学化蓝图 `.jni` + 实现 `.jn` $\rightarrow$ 契约自动织入 $\rightarrow$ C99 转译与 `@example` 沙箱执行 $\rightarrow$ LLM Few-Shot 实证评测”** 的完整闭环。

通过 Stage 0，我们将用真实数据验证 Jenny 的三大基石假设：
1. **Token 经济学假设**：三态参数模式（`x: T` / `mut x: T` / `own x: T`，彻底消除 `&T` 与生命周期标注）与纯数据结构体自动合成，能否比等价 Rust 节省 $\ge 15\%$ 的 Token？
2. **上下文防火墙假设**：仅向 LLM 喂入 `.jni` 蓝图（隐藏 `.jn` 实现体），上下文 Token 消耗能否降低 $\ge 70\%$ 且不损失接口调用准确性？
3. **契约防伪假设**：将 `requires` / `ensures` / `invariant` 与 `@example` 织入编译期自动测试，能否实现 $100\%$ 的测试覆盖度与故意注入 Bug 拦截率？

---

## 2. In-Scope 特性边界与 Out-of-Scope 裁剪

### 2.1 Stage 0 严格包含的特性 (In-Scope)
1. **文件模型**：
   - `.jni`（原生 Markdown 顶层 + ```` ```jenny ```` 围栏代码块签名与契约）
   - `.jn`（具体函数体与私有辅助函数实现）
2. **基础类型与纯数据复合类型**：
   - 标量：`i32`, `i64`, `u8`, `u32`, `u64`, `usize`, `f64`, `bool`, `str`（胖指针视图 `{ ptr, len }`）, `[]T`（切片视图）
   - 复合类型：`struct`（含 `invariant` 块）、`enum`（代数数据类型 / 错误枚举）、固定容量数组
   - 自动合成：纯数据 `struct`/`enum` 默认支持 `==`, `!=`
   - 数值拓宽：同符号无损拓宽（如 `u8 -> u64`, `u32 -> usize`）自动隐式完成；窄化显式调用 `.as<T>()`
3. **三态参数模式（零 `&` 语法）**：
   - `x: T` / `self`：默认只读借用（C99 转译时对标量/小视图传值，对结构体传 `const T*`）
   - `mut x: T` / `mut self`：原地可变借用（C99 转译为 `T*`）
   - `own x: T` / `own self`：显式所有权转移/消耗
4. **控制流与错误处理**：
   - `fn` 具名函数必须显式 `return expr`
   - `if c { a } else { b }` 值表达式、`match`、`while`、`for x in a..b`、`defer`
   - `if x is Pattern` 与 `guard x is Pattern else { return ... }`
   - 错误联合：`T ! E`、`T ! (BizError | AnyError)`、`T!`，配合 `?` 自动传播与 `catch err { ... }`
5. **一等公民契约系统**：
   - `requires <cond> [else <ErrorExpr>]`：自动织入函数入口
   - `ensures <cond>`（支持 `result` 与 `old(expr)` 快照）：自动织入所有成功返回路径
   - `invariant <cond>`：自动织入 `struct` 构造出口与 `mut self` 方法入口/出口
   - `@example("name") { ... }`：自动生成独立 C99 `main` 测试驱动并调用 `clang.exe` 编译执行

### 2.2 Stage 0 明确不做的特性 (Out-of-Scope)
- 暂不实现 `*T` / `^T` 复杂跨线程别名分析、Immix GC 回收器与 WasmGC 后端（推迟至 Stage 1）
- 暂不实现 `@spin fn` / `@spin dsl` / `delegate` / `@apply` 元编程（推迟至 Stage 2）
- 暂不实现 `Fiber` 协程调度器与异步 I/O（推迟至 Stage 3）

---

## 3. 工作分解与里程碑 (Milestones & Work Breakdown)

```mermaid
flowchart LR
    M1["M1: 种子基准库构建\n(B01 / B02 / B05 + Rust/TS/Go 对照)"] --> M2["M2: Token 经济学评测器\n(TCR & ECC 自动化脚本)"]
    M2 --> M3["M3: Jenny-Nano 原型编译器\n(.jni/.jn 解析 + 契约织入 + C99 转译)"]
    M3 --> M4["M4: 契约防伪与沙箱验收\n(@example 执行 + 变异 Bug 注入拦截)"]
    M1 & M3 --> M5["M5: Stage 0 准出报告与 Git 归档"]
```

### Milestone 1：首批 `Jenny-Seed-10` 核心基准题构建 (`benchmarks/seed_10/`)
优先落地代表三大典型领域的 3 道核心基准题，每道题包含 **Jenny (`.jni` + `.jn`)** 与 **Rust (`.rs`)** 等价实现：
1. **`B01_ring_buffer`（系统与内存操控）**：固定容量环形缓冲区 `RingBuffer<T>`
   - 核心考察：`struct` 的 `invariant`（`len <= capacity`、`head < capacity`）、`mut self` 方法、`requires`/`ensures`（含 `old(self.len)`）、`FullError` / `EmptyError` 精确错误返回。
2. **`B02_http_parser`（零拷贝切片视图解析）**：零拷贝 HTTP/1.1 请求头解析器
   - 核心考察：栈绑定切片视图 `str` / `[]Header`（无需 `<'a>` 生命周期标注）、`guard ... is ... else` 提前返回、精确解析错误 `ParseError`。
3. **`B05_order_pipeline`（三层错误截断与领域网关）**：电商订单校验、库存扣减与支付网关流水线
   - 核心考察：底层 `T ! DbError` $\rightarrow$ 领域层 `OrderReceipt ! (OrderBizError | AnyError)` $\rightarrow$ 顶层 `T!` 三层错误截断、自动无损数值拓宽与业务契约保证。

### Milestone 2：Token 经济学与上下文容量评测器 (`benchmarks/eval/`)
编写 Python 评测脚本 [`benchmarks/eval/measure_tokens.py`](file:///f:/projects/jenny/benchmarks/eval/measure_tokens.py)：
- 使用标准 BPE Tokenizer（`cl100k_base` / `o200k_base` 或启发式词法 Token 计数器作为无网回退）统计：
  1. **TCR (Token Compression Ratio)**：对比 Jenny (`.jn` 实现 / `.jni + .jn` 全量) 与等价 Rust 实现的 Token 数量与语法噪音占比（`&`, `'a`, `pub`, `unwrap` 等）。
  2. **ECC (Effective Context Capacity)**：对比仅加载 `.jni` 蓝图 vs 加载完整源码时的 Token 节省比例。
- 自动输出 Markdown 报表并写入 `docs/tests/`。

### Milestone 3：`jenny-nano` 原型转译器与契约织入器 (`compiler/jenny-nano/`)
使用 Python 3.11 构建轻量级 CLI 工具 `jenny-nano`：
1. **`front_end.py`（`.jni` & `.jn` 联合解析器）**：
   - 提取 `.jni` 中 ```` ```jenny ```` 围栏块内的 `struct`、`enum`、`fn` 签名、`requires`、`ensures`、`invariant` 与 `@example` 块。
   - 解析对应 `.jn` 中的函数体，校验签名一致性（未在 `.jni` 声明的公开函数报错，缺失 `return` 报错，出现违禁语法 `&T` / `if let` 立即报错并给出 AI 自愈 JSON 诊断）。
2. **`contract_weaver.py`（契约与 `old()` 快照织入器）**：
   - 在函数入口注入 `requires` 检查（若带 `else Err`，失败时直接构造错误返回；否则触发契约断言失败并输出结构化 JSON）。
   - 自动扫描 `ensures` 中的 `old(expr)`，在函数入口处生成深拷贝/值快照局部变量 `_old_0`。
   - 在所有 `return` 出口前注入 `invariant` 与 `ensures` 校验。
3. **`c99_codegen.py`（C99 转译与 Clang 沙箱执行器）**：
   - 将织入契约后的 AST 转译为标准 C99 代码（生成在 `.spun/c99_build/` 下）。
   - 调用本地 `C:\Tools\LLVM\bin\clang.exe -std=c99 -O1 -Wall` 编译并直接运行所有 `@example` 测试块，捕获返回码与结构化诊断输出。

### Milestone 4：变异测试（Bug 注入拦截）与验收记录
- 为 `B01`、`B02`、`B05` 构造对应的 **“契约违背变异体 (Mutants)”**（例如：`RingBuffer::push` 忘记更新 `len`、`HttpParser` 越界切片、`OrderPipeline` 返回负数实付金额）。
- 运行 `jenny-nano test` 验证编译器能否在 `@example` 阶段 $100\%$ 拦截所有伪造实现，并将实测结果填入 [`docs/tests/stage0_acceptance_criteria.md`](file:///f:/projects/jenny/docs/tests/stage0_acceptance_criteria.md)。

---

## 4. 工具链与环境依赖确认

| 组件 | 本地路径 / 版本 | 用途 |
| :--- | :--- | :--- |
| **Python** | `Python 3.11.9` (`uv 0.10.9`) | 运行 `jenny-nano` 原型编译器与 `benchmarks/eval/` 评测脚本 |
| **C99 后端编译器** | `C:\Tools\LLVM\bin\clang.exe` (LLVM 20.1.7) | 将 `jenny-nano` 生成的 C99 代码编译为原生可执行程序以运行 `@example` |
| **版本控制** | `git 2.49.0.windows.1` | 追踪每个 Milestone 的代码、日志与测试报告 |

---

## 5. 风险控制与纪律约束

1. **严禁跨阶段膨胀**：Stage 0 的 C99 转译器仅服务于 `Jenny-Nano` 语法子集与契约验证，不追求实现完整的泛型单态化引擎（对 `RingBuffer` 可采用单态化实例或宏展开支撑基准测试）。
2. **严格遵守 v2.0 语法红线**：所有基准代码必须通过零 `&T`、零 `'a`、零 `if let` 的静态扫描检查。
3. **全程留痕**：每完成一个 Milestone，同步在 `docs/log/` 追加开发过程记录，并在 `docs/tests/` 更新实测数据表。
