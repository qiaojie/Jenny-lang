# Stage 4 (`Jenny-Native v1.0`) 执行与实证演进日志

**日期**：2026-10-17  
**状态**：✅ 已完成（24/24 基准模块 C99 原生编译全通过 + `.jni` ABI 防火墙与 CAS 缓存 100% 命中 + 13/13 变异拦截 + Ollama 3B 100% Heal@2）  
**对应计划**：[`../plan/stage4_jenny_native_plan.md`](../plan/archive/stage4_jenny_native_plan.md)  
**对应测试报告**：[`../tests/stage4_acceptance_criteria.md`](../tests/archive/stage4_acceptance_criteria.md)

---

## 1. 全栈基准集 `FullStack-App-3` (`B22` ~ `B24`) 构建

在 `benchmarks/stage4_native/` 下完成了 3 个收官模块（共 9 个文件：`.jni` 文学化契约蓝图、`.jn` 纯净实现、`.rs` 等价 Safe Rust 对照基准）：

1. **`B22_c_ffi_crc32_hasher` (`c_ffi_crc32`)**：
   - 验证 `import c "jenny_crc32.h" as c_crc` 零胶水 C 头文件导入、`@repr(C) pub struct CrcPacket` C ABI 布局对齐、以及跨越 FFI 边界强制显式调用的 `.as_raw_ptr()` 与 `effects [Unsafe]` 静态能力契约。
2. **`B23_arena_json_tokenizer` (`arena_json_tokenizer`)**：
   - 验证零拷贝 `str` 16 字节胖指针词法扫描与 `*in(arena) JsonStats` 区域线性内存池 O(1) 分配及 `arena.drop()` 批量释放。
3. **`B24_kv_storage_engine` (`kv_storage_engine`)**：
   - 作为综合收官微内核，融合 `@apply(codec::binary)` 白盒二进制编解码器合成（落盘 `.spun/kv_storage_engine.spun.jn`）、`pub trait KvBackend` 与 `delegate KvBackend to self.inner` 零样板委托转发、一等公民前置/后置契约与不变式、以及 C99 原生编译执行。

---

## 2. `Jenny-Native v1.0` C99 原生代码生成后端与 `.jenny-cache/` 防火墙实现

对 [`../../compiler/jenny-flow/jenny_rt.h`](../../compiler/archive/python/jenny-flow/jenny_rt.h) 与 [`../../compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py) 进行了 `v1.0` 升级：

1. **AST $\rightarrow$ C99 原生代码生成与 `JN_RESTRICT` 别名消除优化**：
   - 算术受检内联函数（`jn_add_i64` / `jn_sub_i64` / `jn_mul_i64`）、16 字节零堆分配错误值信道 `JnAnyError`、三态参数降级（只读借用、`mut` 独占指针附加 `JN_RESTRICT` / `__restrict`、`own` 消费释放）以及双轨内存原语（`*T`、`*in(arena) T`、`^T`）统一降级至 `.jenny-cache/c99/<module>.c`，并由 `clang -std=c11 -O3` 编译为 `.jenny-cache/bin/<module>.exe`。
2. **`.jni` ABI 编译防火墙与有界 CAS 构建缓存 (`.jenny-cache/`)**：
   - 实现了 `compute_jni_abi_hash(jni_text)`（仅提取 `.jni` 中的公开类型、Trait、函数签名与契约计算 SHA-256 指纹）与 `jn_impl_hash`。
   - 实现了 `test_abi_compilation_firewall(benchmarks)`：在全量 24 个模块冷启动构建后，执行二次增量热构建（验证 24/24 模块 100% 命中 `.jenny-cache/cas_manifest.json`，耗时 `0.0 ms`），并模拟修改 `kv_storage_engine.jn` 内部实现而不触碰 `.jni`，实测 `jni_abi_hash` 保持 `1d45502ef219c1f2` 恒定不变，下游模块重检数为 `0`。
3. **Stage 4 零胶水 C FFI 静态安全检查器 (`E0401` ~ `E0403`)**：
   - `E0401_FFI_IMPLICIT_RAW_PTR`：拦截未调用 `.as_raw_ptr()` 直接将 `str` / `[]T` 传入 `import c` 外部函数的行为，并给出确定性替换建议 `<arg>.as_raw_ptr()`。
   - `E0402_FFI_MISSING_UNSAFE_EFFECT`：拦截未在 `.jni` 蓝图声明 `effects [Unsafe]` 而调用 `import c` 函数的行为。
   - `E0403_FFI_GC_PTR_TO_C`：拦截在 `@repr(C)` 结构体中内嵌托管指针 `^T` 或将 `^T` 暴露给 C FFI 的行为。

---

## 3. 开发与评测过程中的关键修复记录 (PL-LLM Co-Design Insights)

1. **`m_try` 对 `*in(arena) T` 返回指针的生命周期识别修复**：
   - **问题**：在 `B23_arena_json_tokenizer` 中，`val stats = scan_json_object(payload, mut arena)?` 返回由 `arena` 分配的 `*JsonStats`，最初 `m_try` 分支未检查被调函数是否包含 `Arena` 参数，将其误加入 `local_owned_boxes` 并在作用域退出时调用了 `jn_box_free(stats)`。
   - **修复**：在 `m_try` 中对齐 `m_decl` 的判定条件 `and not any(p.ty == "Arena" for p in called_spec.params)`，消除对区域内存池指针的重复释放。
2. **从 `Ollama (qwen2.5-coder:3b)` 实测反馈中捕获并泛化的 4 项编译器/诊断改进**：
   - **嵌套结构体字段方法调用 `<var>.<field>.<method>(...)`**：3B 模型在 `B24` 中倾向于显式书写 `engine.inner.write_wal(...)`，我们将 `translate_expr` 的字段方法降级从仅支持 `self.<field>.<method>` 泛化至任意结构体变量 `<var>.<field>.<method>`。
   - **区间循环 `for i in start..end { ... }` 与 `return raise` 容错降级**：3B 模型在 `B23` 扫描字符串字节时自然写出 `for i in 1..n - 1 { ... }`，在 C99 后端中原生增加了 `for (int64_t i = start; i < end; i++)` 降级支持。
   - **指针返回值 `result` 的 `ensures` 契约解引用修复**：当函数返回 `*T` 且通过 `return stats` 变量返回时，自动将 `"result"` 注册至 `ptr_vars`，使后置契约 `result.byte_len` 正确生成 `result->byte_len`。
   - **`E0104_MISSING_FUNCTION_IMPLEMENTATION` 诊断提示消歧**：此前当模块仅有顶层函数（无 `impl` 块）缺失函数体时，`E0104` 固定提示 `"Make sure methods on a struct are placed inside impl StructName { ... }"`，误导 3B 模型将顶层函数包裹进虚构的 `impl` 块中。按 `any("." in mf for mf in missing_fns)` 动态区分提示后，3B 模型在 `B22` ~ `B24` 上实现了 **100% `Heal@2` / `Heal@3`**。

---

## 4. 三轨闭包生命期管理 (`B25_closure_lifetimes`) 与 C99 Lambda Lifting 落地

根据 [`../plan/stage4_closure_lifetimes_plan.md`](../plan/archive/stage4_closure_lifetimes_plan.md)，在 [`../../compiler/jenny-flow/jenny_rt.h`](../../compiler/archive/python/jenny-flow/jenny_rt.h) 与 [`../../compiler/jenny-flow/jenny_flow.py`](../../compiler/archive/python/jenny-flow/jenny_flow.py) 中完成了三轨闭包的 C99 原生降级与静态生命期检查器：

1. **三轨闭包运行时布局 (`jenny_rt.h`)**：
   - `JnFn_i64_to_i64`（16B 栈借用胖指针，`_Static_assert(sizeof(JnFn_i64_to_i64) == 16)`）：零堆分配、零 GC 开销；
   - `JnBoxFn_i64_to_i64`（24B 原生独占堆闭包，附带 `void (*drop_env)(void* env)` 级联析构函数指针）与 `jn_box_fn_drop(&amp)`；
   - `JnGcFn_i64_to_i64`（16B 托管共享堆闭包，`_Static_assert(sizeof(JnGcFn_i64_to_i64) == 16)`）。
2. **C99 Lambda Lifting 闭包环境自动提炼 (`jenny_flow.py`)**：
   - 自动扫描闭包体捕获的外层词法变量，合成 `_JnClosureEnv_<id>` 结构体与 `_jn_closure_call_<id>` 静态函数；
   - 对 `*fn[own sig](v) => ...` 自动生成 `_jn_closure_drop_<id>`，在 `own` 消费退出时先调用 `jn_box_free(_env->sig)` 再调用 `jn_box_free(_env)`，实现 100% 确定性级联释放。
3. **闭包生命期静态检查器 (`E0205` & `E0206`)**：
   - `E0205_STACK_CLOSURE_ESCAPE`：静态拦截将栈借用闭包 `fn(...)` 作为函数返回值逃逸出当前栈帧（`MUT-S4-E0205`）；
   - `E0206_CLOSURE_MISSING_OWN_CAPTURE`：静态拦截在逃逸闭包中捕获独占指针 `*T` 却未显式书写 `[own ptr]` 的隐式移动行为（`MUT-S4-E0206`）。

