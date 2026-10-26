# Stage 4 (`Jenny-Native v1.0`) 研发计划：AST $\rightarrow$ C99 原生代码生成后端、`.jni` 增量编译防火墙与全栈收官验证

> **阶段代号**：Stage 4 (`Jenny-Native v0.5 ~ v1.0`)  
> **制定日期**：2026-10-17  
> **前置基线**：Stage 3 (`Jenny-Spin v0.4`) 已 100% 达成（`B01` ~ `B21` 共 21 个模块 41 项 `@example` 全部通过；`@spin` / `@apply` 实现层 Token 压缩达 **11.37x**；本地 `qwen2.5-coder:3b` 在 `Spin-Bench-4` 上取得 `Pass@1 = 75.0%`、`Heal@2 = 100.0%`）。  
> **关联规范**：
> - [《模块八：零胶水 C 互操作、WebAssembly 双后端与工程生态》](../design/specs/08_c_interop_wasm_and_ecosystem.md)
> - [《模块十：极速增量构建与零膨胀中间产物架构》](../design/specs/10_fast_compilation_and_anti_bloat.md)
> - [《模块十一：语言-模型联合演进与量化实证工程》](../design/specs/11_llm_codesign_and_empirical_training.md)

---

## 一、 Stage 4 核心目标与定位

在 Stage 0 ~ Stage 3 完成前端语法、契约系统、三态无 `&` 内存模型与 `@spin` 白盒元编程实证闭环的基础上，**Stage 4 (`Jenny-Native v1.0`)** 的核心任务是将经过前端契约与内存检查的 **Jenny AST 降级（Lowering）为标准 C99 原生代码**，并通过本机 `clang -O3` / `gcc -O3` 编译为零运行时开销的原生可执行二进制文件（Native Binary），同时落地 **`.jni` 蓝图增量编译防火墙（ABI Firewall）** 与 **零胶水 C FFI 互操作检查器**。

### 核心可交付成果（Deliverables）

1. **AST $\rightarrow$ C99 原生代码生成后端（`compiler/jenny-flow/jenny_c99_backend.py` & `jenny_flow.py --emit-c / --build-native`）**：
   - 将 `.jni`（前置 `requires`、后置 `ensures`、结构不变量 `invariant`、验收用例 `@example`）与 `.jn` / `.spun/*.spun.jn` 的 AST 转换为高可读、零开销的 **ISO C99 源码**（输出至 `.jenny-cache/c99/<module>.c`）。
   - **三态参数与内存布局的 C99 映射**：
     - `x: T`（默认只读借用）$\rightarrow$ 标量按值传递，结构体/切片按 `const T*` 传递；
     - `mut x: T`（排他可变借用）$\rightarrow$ 映射为带 C99 **`T* restrict`** 修饰符的指针，直接解锁 Clang/GCC 严格别名分析（Strict Aliasing）与自动 SIMD 向量化；
     - `own x: T`（所有权移交）$\rightarrow$ 移交底层资源并在作用域终点自动织入 `drop` / `jenny_arena_reset` 确定性释放代码；
     - `T ! E`（三层代数错误）$\rightarrow$ 映射为 16 字节对齐的寄存器友好型 Tagged Union 值结构 `JENNY_RESULT(T, E)`（零堆分配、零异常表开销）。
   - **原生二进制编译与执行闭环**：调用本机 `clang -O3 -std=c99`（或 `gcc -O3 -std=c99`）将全量基准套件编译为 `.jenny-cache/bin/<module>.exe`，直接运行原生机器码执行全部 `@example` 断言并测量微秒级执行耗时与二进制体积。

2. **`.jni` 蓝图编译防火墙与定额 CAS 构建缓存（`.jenny-cache/`）**：
   - 为每个模块分别计算 **`jni_abi_hash`**（仅对 `.jni` 中形式化 ```` ```jenny ```` 契约签名计算 SHA-256）与 **`jn_impl_hash`**（对 `.jn` 实现源码计算 SHA-256）。
   - 验证《模块十》核心定理：**当修改上游模块的 `.jn` 内部实现而未改动 `.jni` 蓝图时，下游依赖模块的接口类型检查 100% 跳过，未改动模块直接命中 `.jenny-cache/` 机器码缓存**。

3. **零胶水 C 互操作（`import c` & `.as_raw_ptr()`）与 FFI 安全护栏（`E0401` ~ `E0403`）**：
   - 支持 `import c "<header.h>" as <alias>` 与 `@repr(C)` 结构体映射，在 C99 后端直接发射原生 `#include` 与零胶水调用。
   - 新增 3 项 FFI 静态安全诊断错误码（携带 `--ai-json` 自动修复补丁）：
     - **`E0401_FFI_IMPLICIT_RAW_PTR`**：向 `import c` 外部函数传递 `[]T`、`str` 或 `*T` 时未显式调用 `.as_raw_ptr()` / `.as_mut_raw_ptr()` / `.as_c_str()`。
     - **`E0402_FFI_MISSING_UNSAFE_EFFECT`**：调用 `import c` 函数或裸指针操作的函数未在签名中声明 `effects [Unsafe]`（或 `effects [IO, Unsafe]`）。
     - **`E0403_FFI_GC_PTR_TO_C`**：企图将 `@gc` 托管堆句柄（`^T`）跨 FFI 边界直接暴露给 C 裸指针。

4. **`FullStack-App-3` (`B22` ~ `B24`) 终极收官基准套件（`benchmarks/stage4_native/`）**：
   - **`B22_c_ffi_crc32_hasher`**：零胶水 `import c` 外部哈希/内存校验与 `.as_raw_ptr()` 显式边界保护（对比 Rust `extern "C"` + `unsafe` 转换样板）。
   - **`B23_arena_json_tokenizer`**：基于 `*in(arena)` 区域内存与栈绑定视图 `str` 的零拷贝 JSON 词法扫描器（验证 C99 后端原生吞吐量）。
   - **`B24_kv_storage_engine`**：全特性综合微内核（融合 Stage 0 契约、Stage 1 三层错误与管道、Stage 2 三态参数、Stage 3 `delegate` 与 `@apply(codec::binary)`、Stage 4 C99 原生执行）。

---

## 二、 架构设计与模块拆分

```mermaid
flowchart LR
    JNI[".jni 文学化蓝图\n(ABI Hash)"] --> Parser["Jenny-Flow 前端\n契约与三态内存检查"]
    JN[".jn 源码实现\n(Impl Hash)"] --> Spin["@spin 白盒展开\n(.spun/*.spun.jn)"]
    Spin --> Parser
    Parser --> CAS{".jenny-cache/\nCAS 增量防火墙"}
    CAS -- "未命中 / 变更" --> C99Gen["AST -> C99 Lowering\n(.jenny-cache/c99/*.c)"]
    C99Gen --> Clang["Clang 18 / GCC 13 (-O3)\n(.jenny-cache/bin/*.exe)"]
    CAS -- "命中 ABI & Impl" --> Clang
    Clang --> NativeRun["原生机器码执行\n(@example 微秒级验收)"]
```

---

## 三、 Stage 4 准出红线指标 (Gate Criteria)

| 指标维度 | 准出红线 (Gate Criteria) | 验证方法 |
| :--- | :--- | :--- |
| **全量基准契约与原生编译通过率 (`B01`~`B24`)** | **`24/24` (100%)** 模块通过 AST 检查且生成合法 C99 编译为原生 `.exe` 100% 跑通 | `python compiler/jenny-flow/jenny_flow.py --build-native` |
| **C99 原生执行加速比 (vs Meta-VM 解释执行)** | 原生二进制执行耗时相比 Python Meta-VM 沙箱提速 **$\ge 10\text{x}$**，单二进制体积 **$\le 150\text{ KB}$** | 统计 `.jenny-cache/bin/*.exe` 体积与运行延迟 |
| **`.jni` 编译防火墙增量命中率** | 二次增量构建缓存命中率 **`100%`**；仅修改 `.jn` 注释/内部实现时 `.jni` ABI Hash 保持 **`100%` 稳定** | `--build-native` 首次冷构建 vs 二次热构建耗时对比 |
| **FFI 变异故障注入拦截率 (`E0401`~`E0403`)** | **`100%`** 拦截隐式裸指针跨越、漏标 `Unsafe` 副作用与 `^T` 托管指针泄漏至 C（全量 `13/13` 变异全拦截） | `python compiler/jenny-flow/jenny_flow.py --mutate` |
| **`FullStack-App-3` (`B22`~`B24`) Token 压缩比 (`TCR`)** | 总体 $\text{TCR} \le 0.65$，纯实现 $\text{TCR}_{\text{impl}} \le 0.35$ | `python benchmarks/eval/measure_tokens.py` |
| **本地 Ollama (`qwen2.5-coder:3b`) 端到端评测** | 在 `B22`~`B24` 上 $\text{Heal}@3 \ge 75\%$ | `python benchmarks/eval/llm_eval_harness.py --stage 4` |

---

## 四、 实施步骤 (Step-by-Step Execution)

1. **Step 1**：创建实时执行日志 `docs/log/2026-10-17_stage4_execution_log.md`。
2. **Step 2**：编写 `benchmarks/stage4_native/` 下的 **`B22` ~ `B24`** 三组对照基准（`.jni` + `.jn` + `.rs`，共 9 个文件）。
3. **Step 3**：实现 `compiler/jenny-flow/jenny_c99_backend.py`（C99 运行时头文件生成 + AST $\rightarrow$ C99 转换器 + `.jenny-cache/` CAS 增量构建缓存 + `clang`/`gcc` 原生驱动），并集成至 `compiler/jenny-flow/jenny_flow.py`（升级至 `Jenny-Native v1.0`，新增 `E0401` ~ `E0403` 检查与变异测试）。
4. **Step 4**：运行全量 24 个模块（`B01` ~ `B24`）的 C99 原生编译、原生机器码执行、增量缓存测试、13 项全阶段故障注入测试与 Token 经济学评测。
5. **Step 5**：在本地 Ollama `qwen2.5-coder:3b` 上运行 Stage 4 (`B22` ~ `B24`) 实证评测，归档 `docs/tests/archive/stage4_acceptance_criteria.md`，并更新 `ROADMAP.md` 与 `MEMORY.md`。
