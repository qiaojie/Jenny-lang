# 开发日志：2026-10-17 Stage 0 (`Jenny-Nano v0.1`) 全量 `Jenny-Seed-10` 实施与实证验收记录

> **日期**：2026-10-17  
> **阶段**：Stage 0 (`Jenny-Nano v0.1`) — 全量 10 大种子基准集（`B01` ~ `B10`）构建与验证  
> **关联计划**：[`../plan/stage0_jenny_nano_plan.md`](../plan/archive/stage0_jenny_nano_plan.md)、[`../plan/stage0_seed10_expansion_plan.md`](../plan/archive/stage0_seed10_expansion_plan.md)  
> **关联测试**：[`../tests/stage0_acceptance_criteria.md`](../tests/archive/stage0_acceptance_criteria.md)

---

## 1. 实施过程概览

按照 `PLAN-STAGE0-001` 与 `PLAN-STAGE0-002` 计划，本日完成了 Stage 0 的全部开发与 **10 道黄金种子基准题（`Jenny-Seed-10`：`B01` ~ `B10`）** 的全闭环验证：

1. **构建完整的 `Jenny-Seed-10` 黄金基准库 (`benchmarks/seed_10/B01 ~ B10`)**
   - **`B01_ring_buffer`**：固定容量 `[8]i32` 环形缓冲区，覆盖 `struct invariant`、`mut self`、`requires ... else RingError` 与 `old(self.len)`。
   - **`B02_http_parser`**：零拷贝 HTTP/1.1 请求解析器，验证免 `<'a>` 生命周期标注的栈绑定 `str` 视图与 `guard ... else` 提前返回。
   - **`B03_expr_evaluator`**：算术表达式节点求值与限幅器，验证除零前置拦截与 `[min_bound, max_bound]` 闭区间不变量。
   - **`B04_lru_ttl_cache`**：带 TTL 过期判定与 LRU 访问时间戳推进的缓存槽，验证单调递增命中计数契约。
   - **`B05_order_pipeline`**：电商订单结算流水线，验证三层错误截断（`i32 ! DbError` $\rightarrow$ `OrderReceipt ! (OrderBizError | AnyError)` $\rightarrow$ `i64!`）。
   - **`B06_log_aggregator`**：流式日志聚合与峰值延迟水位统计器，验证级别过滤与峰值单调性契约。
   - **`B07_audio_normalizer`**：16-bit PCM 音频采样增益放大与防削波硬限幅器，验证 `[-32768, 32767]` 幅度契约与削波计数。
   - **`B08_storage_decorator`**：带容量配额守卫与读写埋点计数的存储装饰器，验证配额溢出拦截与容量守恒契约。
   - **`B09_order_fsm`**：电商订单全生命周期有限状态机，验证合法状态跃迁、终态不可逆与版本号单调递增契约。
   - **`B10_concurrent_aggregator`**：多数据源并发竞速（`race`）与全量超时熔断聚合（`all`）判定器，验证 SLA 超时熔断契约。

2. **实现 Token 经济学与 v2.0 语法合规评测器 ([`benchmarks/eval/measure_tokens.py`](../../benchmarks/eval/measure_tokens.py))**
   - 自动抽取 10 个 `.jni` 中的形式化代码块（含全量与不含 `@example` 的纯接口视图），对比 `.jn` 实现与等价 `.rs` 源码的 Token 消耗。
   - 对全部 10 个模块执行 `SYN-01` ~ `SYN-05` 五项 v2.0 语法红线静态扫描（0 违例）。

3. **实现 `jenny-nano` 原型编译器与 C99 契约织入器 ([`compiler/jenny-nano/jenny_nano.py`](../../compiler/archive/python/jenny-nano/jenny_nano.py))**
   - 将 10 个模块的 `struct invariant`、`requires ... else`、`old(expr)` 快照与 `ensures` 自动织入 C99 AST，输出白盒代码至 `.spun/c99_build/<module>.c`。
   - 调用本地 `C:\Tools\LLVM\bin\clang.exe -std=c99 -O1 -Wall` 编译并跑通全部 **19 个 `@example` 沙箱测试**与 **11 个变异体 Bug 注入拦截测试**。

---

## 2. 开发过程中的摩擦点与修复记录 (Friction & Fixes)

### 2.1 C99 转译器递归翻译 `if ... else` 值表达式时的字符串字面量二次包装问题
- **现象**：在首次编译 `B02_http_parser` 时，`clang.exe` 报错 `passing 'jn_str' to parameter of incompatible type 'const char *'`，生成的 C 代码出现了 `jn_mk_str(jn_mk_str("HTTP/1.1"))`。
- **根因与修复**：`translate_expr` 先对整行执行了字符串字面量包装，随后递归翻译 `if c { a } else { b }` 的分支时二次包装了字符串。通过将 `if ... else` 拆解前置并添加负向先行断言 `(?<!jn_mk_str\()"[^"]*"` 彻底解决。

### 2.2 `if ... else` 值表达式局部变量类型推导误判为 `bool`
- **现象**：在横向扩展至 `B03_expr_evaluator` 时，`EX-B03-01` 运行触发了 `assert(sum == 42)` 契约失败（实际计算出 `sum == 1`）。
- **根因分析**：查看白盒生成的 `.spun/c99_build/expr_evaluator.c` 发现：
  ```c
  bool res1 = ((op_code == 1) ? (lhs + rhs) : (lhs - rhs));
  ```
  原因是 `jenny_nano.py` 在推导未标注类型的 `val res1 = if op_code == 1 { lhs + rhs } else { lhs - rhs }` 时，简单检查了 `"==" in rhs`，误把条件部分 `op_code == 1` 的比较符号当作整条表达式返回 `bool`，导致 C99 将 `42` 截断成了 `bool` 类型的 `1`！
- **修复方案**：在 [`compiler/jenny-nano/jenny_nano.py`](../../compiler/archive/python/jenny-nano/jenny_nano.py) 的局部变量类型推导中，排除以 `if ` 开头的值表达式被比较运算符误判为 `bool` 的情况。修复后 `B03` ~ `B10` 全部一次通过（充分体现了 `.spun/` 白盒落盘对排查编译器自身 Bug 的极高价值）。

---

## 3. 核心实证发现 (Key Empirical Findings)

1. **全量 10 大基准题平均节省 24.36% Token（`TCR = 0.7564`），且 10 题全部突破 `<= 0.85` 门禁**：
   - 在全部 10 道覆盖数据结构、协议解析、AST 求值、LRU 缓存、订单网关、日志流、音频处理、存储装饰器、状态机与并发聚合的基准题中，Jenny 总代码量（`5,244` Tokens）相比等价 Rust（`6,933` Tokens）压缩了 **24.36%**。
   - 若仅对比 `.jn` 纯实现代码（`1,459` Tokens），其体积仅相当于等价 Rust 文件的 **21.04%**（因为类型定义、前置校验、不变量断言与单元测试已全部收敛声明于 `.jni` 蓝图中并由编译器自动织入）。
2. **`.jni` 蓝图防火墙为下游调用方节省 72.41%（对比 Rust）至 63.52%（对比 Jenny 全量）的上下文开销**：
   - 全部 10 个模块的 `.jni` 形式化接口与契约总计仅 **`1,913` Tokens**，让大模型在跨模块调用时拥有超过 **3.6 倍** 的有效上下文架构容量（ECC）。
3. **19 个 `@example` 100% 通过 + 11 个变异体 Bug 100% 拦截**：
   - 覆盖全部 10 个模块的 11 个伪造实现变异体（`MUT-B01-A` ~ `MUT-B10-A`）无一漏网，全部在编译期沙箱执行阶段以退出码 `42` 被捕获并生成精确的 `JENNY_CONTRACT_VIOLATION` JSON 诊断。
