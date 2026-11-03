# Stage 4 扩展计划：三轨闭包（Three-Track Closures）C99 Lambda Lifting 与生命期管理实证 (`B25`)

**日期**：2026-10-17  
**阶段**：Stage 4 (`Jenny-Native v1.0` 闭包生命期扩展)  
**关联规范**：[`../design/specs/01_memory_and_ownership.md`](../design/specs/01_memory_and_ownership.md)、[`../design/specs/03_syntax_and_control_flow.md`](../design/specs/03_syntax_and_control_flow.md)

---

## 1. 目标与背景

在完成 Stage 0 ~ Stage 4（`B01` ~ `B24`）的基础上，将 Jenny v2.0 规范中定义的**三轨闭包生命期模型（Three-Track Closure Lifetimes）**完整落地至 C99 原生代码生成后端（[`../../compiler/jenny-flow/jenny_flow.py`](../../../compiler/archive/python/jenny-flow/jenny_flow.py) 与 [`../../compiler/jenny-flow/jenny_rt.h`](../../../compiler/archive/python/jenny-flow/jenny_rt.h)），并新增第 25 个基准测试模块 `B25_closure_lifetimes` 进行端到端原生编译与变异拦截验证。

---

## 2. 核心特性范围 (In-Scope Features)

1. **轨道一：非逃逸栈借用闭包 (`fn(i64) -> i64`) —— 零堆分配 16 字节胖指针**：
   - 语法：`fn(x) => <expr>`，默认按只读借用捕获外部词法作用域变量。
   - C99 降级：通过 Lambda Lifting 自动提取捕获环境结构体 `_JnClosureEnv_<id>`（直接在当前函数栈帧分配）与静态函数 `_jn_closure_fn_<id>`，打包为 16 字节栈胖指针 `JnFn_i64_to_i64 { const void* env; int64_t (*call)(const void* env, int64_t); }`（`_Static_assert(sizeof(JnFn_i64_to_i64) == 16)`）。
   - 静态逃逸保护（`E0205_STACK_CLOSURE_ESCAPE`）：栈借用闭包属于隐式栈绑定视图（Stack-Bound View），静态禁止作为函数返回值逃逸出当前栈帧。
2. **轨道二：原生独占堆逃逸闭包 (`*fn(i64) -> i64` 与 `*fn[own ptr](x) => <expr>`) —— 确定性级联 RAII 销毁**：
   - 语法：当逃逸闭包需要捕获独占原生堆指针 `*T` 时，强制要求显式书写移动捕获列表 `*fn[own ptr](x) => <expr>`。
   - C99 降级：调用 `jn_box_alloc(sizeof(_JnClosureEnv_<id>))` 在 Native 堆分配闭包环境，并自动生成专属析构函数 `_jn_closure_drop_<id>(void* env)`，在闭包被 `own` 消费或离开作用域时**自动级联调用 `jn_box_free(env->ptr)` 与 `jn_box_free(env)`**，确保 `active_native_boxes() == 0` 零泄漏。
   - 静态捕获检查（`E0206_CLOSURE_MISSING_OWN_CAPTURE` & `E0201_USE_AFTER_OWN`）：若逃逸闭包捕获 `*T` 却未写 `[own ptr]`，触发 `E0206`；若写完 `[own ptr]` 后在外部继续访问 `ptr`，触发 `E0201`。
3. **轨道三：托管共享堆逃逸闭包 (`^fn(i64) -> i64` 与 `^fn(x) => <expr>`) —— GC 托管池管理**：
   - 语法：`^fn(x) => <expr>`，捕获标量或 `^T` 托管句柄，可自由跨函数返回与共享别名。
   - C99 降级：调用 `jn_gc_alloc(sizeof(_JnClosureEnv_<id>))` 在托管池分配环境，并由 `E0204_UNDECLARED_EFFECT` 强制校验外层函数声明 `effects [AllocGC]`。

---

## 3. 交付物与验收标准 (Deliverables & Gate Criteria)

1. **运行时与编译器升级**：
   - 在 [`../../compiler/jenny-flow/jenny_rt.h`](../../../compiler/archive/python/jenny-flow/jenny_rt.h) 中新增 `JnFn_i64_to_i64`（16B 栈闭包）、`JnBoxFn_i64_to_i64`（24B 含级联析构函数指针的独占堆闭包）与 `JnGcFn_i64_to_i64`（16B 托管堆闭包）定义及调用辅助宏。
   - 在 [`../../compiler/jenny-flow/jenny_flow.py`](../../../compiler/archive/python/jenny-flow/jenny_flow.py) 中实现 Lambda Lifting 闭包环境合成、调用点降级及 `E0205` / `E0206` 静态检查器。
2. **新增基准模块 `B25_closure_lifetimes`**：
   - 创建 `benchmarks/stage4_native/B25_closure_lifetimes/closure_lifetimes.{jni,jn,rs}`，验证三轨闭包在 `clang -std=c11 -O3` 下 100% 编译通过且 `@example` 断言（零堆分配栈闭包、`*fn[own box]` 级联释放、`^fn` 托管回收）全部通过。
3. **变异测试 100% 拦截**：
   - 新增 `MUT-S4-E0205`（栈借用闭包非法逃逸返回）与 `MUT-S4-E0206`（逃逸闭包隐式捕获 `*T` 未写 `[own ...]`），实现全集 **15/15 (100%)** 变异拦截。
