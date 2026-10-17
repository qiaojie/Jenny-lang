# Stage 0 测试与准出验收记录 (`Jenny-Nano v0.1`)

> **测试文档编号**：`TEST-STAGE0-001`  
> **关联计划**：[`docs/plan/stage0_jenny_nano_plan.md`](file:///f:/projects/jenny/docs/plan/stage0_jenny_nano_plan.md)  
> **当前状态**：🟡 基准待运行 (Pending Execution)

---

## 1. Stage 0 准出总门禁 (Gate Criteria Overview)

Stage 0 必须全部通过以下 4 项核心量化指标，方能宣告 `Jenny-Nano v0.1` 验收通过并进入 Stage 1：

| 门禁编号 | 评测维度 | 目标阈值 (Target Gate) | 当前实测值 | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| **G0-1** | **Token 压缩比 (TCR vs Rust)** | `TCR <= 0.85`（节省 $\ge 15\%$ Token） | *待测* | ⏳ Pending |
| **G0-2** | **`.jni` 蓝图上下文节省率 (ECC)** | 仅加载 `.jni` 相比 `.jni + .jn` 节省 $\ge 65\%$ 实现期 Token | *待测* | ⏳ Pending |
| **G0-3** | **`@example` 契约编译与沙箱执行** | 全部基准题 `.jni` 中的 `@example` 经 `clang` 编译并 $100\%$ 通过 | *待测* | ⏳ Pending |
| **G0-4** | **变异体 Bug 注入拦截率 (Mutation Kill Rate)** | 故意注入违反 `requires`/`ensures`/`invariant` 的实现 Bug，$100\%$ 被织入契约捕获 | *待测* | ⏳ Pending |

---

## 2. 评测一：Token 经济学与上下文容量对比 (`G0-1` & `G0-2`)

### 2.1 评测方法
运行 `python benchmarks/eval/measure_tokens.py`，对 `benchmarks/seed_10/` 下每个基准题统计：
- **Rust (`impl.rs`)**：包含完整类型定义、方法实现、错误处理与等价单元测试的 Token 数。
- **Jenny 蓝图 (`spec.jni` Code Blocks)**：`.jni` 中 ```` ```jenny ```` 围栏块内的形式化接口、类型与契约 Token 数（代表调用方 Agent 只需读取的上下文开销）。
- **Jenny 实现 (`impl.jn`)**：纯实现代码 Token 数。
- **Jenny 代码总计 (`spec.jni [code] + impl.jn`)**：与 Rust 等价实现直接对比的 Token 数。

### 2.2 实测数据记录表

| 基准题编号与名称 | Rust Tokens (`impl.rs`) | Jenny `.jni` 蓝图代码 Tokens | Jenny `.jn` 实现 Tokens | Jenny 总代码 Tokens | **TCR (`Jenny / Rust`)** | **`.jni` 上下文节省率 (`1 - .jni / Total`)** | 结果判定 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`B01_ring_buffer`** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | ⏳ |
| **`B02_http_parser`** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | ⏳ |
| **`B05_order_pipeline`** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | ⏳ |
| **Stage 0 平均 / 汇总** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | ⏳ |

---

## 3. 评测二：v2.0 语法合规性与静态红线检查

所有 `.jni` 与 `.jn` 源码必须通过 `jenny-nano check` 静态扫描，确保零退化语法：

| 检查项 ID | 规则描述 | 违禁模式 (Forbidden Patterns) | 期望检出数 | 实测检出数 | 状态 |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **SYN-01** | 严禁 Rust 式引用符号 | `&T`, `&mut T`, `&self`, `&mut self`, `&*T`, `&^T` | `0` | *TBD* | ⏳ |
| **SYN-02** | 严禁显式生命周期与旧视图关键字 | `<'a>`, `view struct` | `0` | *TBD* | ⏳ |
| **SYN-03** | 严禁旧版条件绑定与宏符号 | `if let`, `#if`, `@meta`, `? :` | `0` | `0` | ⏳ |
| **SYN-04** | `.jni` 顶层严禁文档注释符 | `///`, `//!` | `0` | *TBD* | ⏳ |
| **SYN-05** | 具名非 `void` 函数必须显式 `return` | 函数末尾隐式表达式返回 | `0` | *TBD* | ⏳ |

---

## 4. 评测三：`@example` 契约织入与 C99 沙箱执行 (`G0-3`)

验证 `jenny-nano test` 将 `.jni` 的 `requires` / `ensures`（含 `old(...)`） / `invariant` 织入 `.jn` 函数体后，转译为 C99 并经 `C:\Tools\LLVM\bin\clang.exe` 编译运行的结果：

| 测试用例 ID | 所属基准题 | 验证的契约特性 | C99 编译状态 | `@example` 运行结果 | 耗时 (ms) | 状态 |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| **EX-B01-01** | `B01_ring_buffer` | `invariant { self.len <= self.capacity }` + `push`/`pop` 正常路径与 `old(self.len)` 校验 | *TBD* | *TBD* | *TBD* | ⏳ |
| **EX-B01-02** | `B01_ring_buffer` | `requires self.len < self.capacity else RingError::Full` 边界触发 | *TBD* | *TBD* | *TBD* | ⏳ |
| **EX-B02-01** | `B02_http_parser` | 零拷贝 `str` 切片解析 HTTP/1.1 请求行与 Header 列表 + `ensures` 校验 | *TBD* | *TBD* | *TBD* | ⏳ |
| **EX-B02-02** | `B02_http_parser` | 非法 HTTP 请求触发 `ParseError` 错误传播 (`?`) | *TBD* | *TBD* | *TBD* | ⏳ |
| **EX-B05-01** | `B05_order_pipeline` | 三层错误截断 (`DbError -> OrderBizError | AnyError`) 与订单金额 `ensures` 校验 | *TBD* | *TBD* | *TBD* | ⏳ |

---

## 5. 评测四：变异测试 / 伪造实现 Bug 注入拦截测试 (`G0-4`)

为了验证 **“一等公民契约能否阻止 AI 通过硬编码或漏写逻辑骗过编译器”**，我们对每个基准题构造故意违反契约的变异实现（Mutants），验证编译器/运行时契约守卫能否 $100\%$ 拦截并输出结构化诊断：

| 变异体 ID | 靶向基准题 | 注入的伪造实现 / Bug 描述 | 预期触发的契约防线 | 实测拦截结果 | 结构化诊断输出校验 | 状态 |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: |
| **MUT-B01-A** | `B01_ring_buffer` | `push` 方法写入元素但故意不递增 `self.len`（企图伪造成功返回） | `ensures self.len == old(self.len) + 1` | *TBD* | *TBD* | ⏳ |
| **MUT-B01-B** | `B01_ring_buffer` | 内部状态破坏使 `self.len > self.capacity` | `struct RingBuffer` 的 `invariant` 守卫 | *TBD* | *TBD* | ⏳ |
| **MUT-B02-A** | `B02_http_parser` | `parse_request` 返回空的 `method` 切片但宣称解析成功 | `ensures result.method.len > 0` | *TBD* | *TBD* | ⏳ |
| **MUT-B05-A** | `B05_order_pipeline` | 折扣计算溢扣导致返回的 `final_cents < 0` | `ensures result.final_cents >= 0` | *TBD* | *TBD* | ⏳ |

---

## 6. 验收结论与签字 (Sign-off)

- **当前结论**：待执行 Milestone 1 ~ 4 后回填实测数据。
