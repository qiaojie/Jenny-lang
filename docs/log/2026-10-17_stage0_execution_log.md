# 开发日志：2026-10-17 Stage 0 (`Jenny-Nano v0.1`) 实施与实证验收记录

> **日期**：2026-10-17  
> **阶段**：Stage 0 (`Jenny-Nano v0.1`) — M1 ~ M4 执行与验收  
> **关联计划**：[`../plan/stage0_jenny_nano_plan.md`](../plan/stage0_jenny_nano_plan.md)  
> **关联测试**：[`../tests/stage0_acceptance_criteria.md`](../tests/stage0_acceptance_criteria.md)

---

## 1. 实施过程概览

按照 `PLAN-STAGE0-001` 计划，本日完成了 Stage 0 的全部四个里程碑（M1 ~ M4）：

1. **M1：构建首批 3 个 `Jenny-Seed-10` 黄金基准任务 (`benchmarks/seed_10/`)**
   - **`B01_ring_buffer`**（[`ring_buffer.jni`](../../benchmarks/seed_10/B01_ring_buffer/ring_buffer.jni) / [`ring_buffer.jn`](../../benchmarks/seed_10/B01_ring_buffer/ring_buffer.jn) / [`ring_buffer.rs`](../../benchmarks/seed_10/B01_ring_buffer/ring_buffer.rs)）：实现固定容量 `[8]i32` 环形缓冲区，覆盖 `struct invariant`、`mut self` 原地修改、`requires ... else RingError` 与 `ensures self.len == old(self.len) + 1`。
   - **`B02_http_parser`**（[`http_parser.jni`](../../benchmarks/seed_10/B02_http_parser/http_parser.jni) / [`http_parser.jn`](../../benchmarks/seed_10/B02_http_parser/http_parser.jn) / [`http_parser.rs`](../../benchmarks/seed_10/B02_http_parser/http_parser.rs)）：实现零拷贝 HTTP/1.1 请求元数据解析器，验证无需 `<'a>` 生命周期标注的栈绑定 `str` 视图与 `guard ... else { raise ... }` 提前返回。
   - **`B05_order_pipeline`**（[`order_pipeline.jni`](../../benchmarks/seed_10/B05_order_pipeline/order_pipeline.jni) / [`order_pipeline.jn`](../../benchmarks/seed_10/B05_order_pipeline/order_pipeline.jn) / [`order_pipeline.rs`](../../benchmarks/seed_10/B05_order_pipeline/order_pipeline.rs)）：实现电商订单结算流水线，验证三层错误截断（`i32 ! DbError` $\rightarrow$ `OrderReceipt ! (OrderBizError | AnyError)` $\rightarrow$ `i64!`）与 `is` 动态错误模式识别。

2. **M2：实现 Token 经济学与 v2.0 语法合规评测器 (`benchmarks/eval/measure_tokens.py`)**
   - 自动抽取 `.jni` 中的形式化代码块（含全量与不含 `@example` 的纯接口视图），对比 `.jn` 实现与等价 `.rs` 源码的 Token 消耗。
   - 内置 `SYN-01` ~ `SYN-05` 五项 v2.0 语法红线静态扫描（严禁 `&T`/`&mut self`、`<'a>`、`if let`、`///` 文档注释及漏写 `return`）。

3. **M3：实现 `jenny-nano` 原型编译器与 C99 契约织入器 (`compiler/jenny-nano/jenny_nano.py`)**
   - 解析 `.jni` 契约蓝图与 `.jn` 函数体并执行签名一致性校验。
   - 将 `struct invariant`、`requires ... else`、`old(expr)` 快照保存与 `ensures` 后置断言自动织入 C99 AST，输出白盒代码至 `.spun/c99_build/<module>.c`。
   - 调用本地 `C:\Tools\LLVM\bin\clang.exe -std=c99 -O1 -Wall` 编译为原生可执行文件并运行所有 `@example` 沙箱测试。

4. **M4：执行变异体 Bug 注入拦截实验 (`--mutate`)**
   - 构造 `MUT-B01-A`、`MUT-B01-B`、`MUT-B02-A`、`MUT-B05-A` 四个故意违背契约的伪造实现，验证织入的契约守卫能否 100% 拦截并输出结构化 JSON 诊断（`JENNY_CONTRACT_VIOLATION`）。

---

## 2. 开发过程中的摩擦点与修复记录 (Friction & Fixes)

### 2.1 C99 转译器递归翻译 `if ... else` 值表达式时的字符串字面量二次包装问题
- **现象**：在首次编译 `B02_http_parser` 时，`clang.exe` 报错：
  ```text
  error: passing 'jn_str' to parameter of incompatible type 'const char *'
  jn_str ver_str = ((version_minor == 1) ? (jn_mk_str(jn_mk_str("HTTP/1.1"))) : ...);
  ```
- **根因分析**：`translate_expr` 先对整行表达式执行了 `"..." -> jn_mk_str("...")` 正则替换，随后在匹配到 `if c { a } else { b }` 行内值表达式并递归调用 `translate_expr` 翻译分支 `a` 和 `b` 时，对已经变成 `jn_mk_str("HTTP/1.1")` 的字符串字面量又套了一层 `jn_mk_str(...)`。
- **修复方案**：在 [`compiler/jenny-nano/jenny_nano.py`](../../compiler/jenny-nano/jenny_nano.py) 的 `translate_expr` 中，将 `if c { a } else { b }` 的递归拆解移至字符串字面量替换之前，并在字符串替换正则中加入负向先行断言 `(?<!jn_mk_str\()"[^"]*"` 防止重复包装。修复后 `http_parser.c` 一次编译通过（耗时 `235.85 ms`）。

---

## 3. 核心实证发现 (Key Empirical Findings)

1. **三层错误截断在业务领域层带来近 50% 的 Token 节省**：
   - 在 `B01` 与 `B02` 中，Jenny 相比等价 Rust 分别节省了 **21.09%**（`TCR = 0.7891`）和 **23.27%**（`TCR = 0.7673`）的 Token，主要归功于消除 `&self`/`&mut self`、`<'a>` 生命周期标注以及将契约声明直接融合在函数签名上。
   - 在 `B05_order_pipeline` 中，Token 压缩比达到了惊人的 **`TCR = 0.5189`（节省 48.11% Token）**！原因是 Rust 为了实现“保留特定业务错误枚举 + 擦除底层基础设施错误”需要编写大量 `impl Display`、`impl Error`、`From<SubError>` 样板代码与 `Box<dyn Error>` 转换，而 Jenny v2.0 直接用 `OrderReceipt ! (OrderBizError | AnyError)` 和 `i64!` 一行搞定。
2. **`.jni` 蓝图防火墙可为下游调用方节省 65.01% 的上下文窗口**：
   - 下游模块或 AI Agent 调用模块接口时，只需加载 `.jni` 中的形式化接口与契约块（总计 `597` Tokens），无需加载 `.jn` 实现与测试细节（全量 `1706` Tokens），上下文开销降低 **65.01%**（相比加载等价 Rust 源码 `2506` Tokens 更是降低了 **76.18%**）。
3. **一等公民契约实现 100% 伪造实现拦截**：
   - 四个变异体（漏加 `self.len`、破坏容量不变量、返回空 `method` 切片、计算出负数结算金额）全部在 `@example` 沙箱执行阶段被织入的 `ensures` / `invariant` 守卫当场捕获（退出码 `42`），并输出精确到函数名与违背条件的 JSON 诊断。
