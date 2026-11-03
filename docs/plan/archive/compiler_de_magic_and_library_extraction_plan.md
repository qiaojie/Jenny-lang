# 编译器“去黑魔法化”与模式库/标准库剥离计划 (`compiler_de_magic_and_library_extraction_plan.md`)

> **制定日期**：2026-10-18  
> **所属阶段**：Stage 4 (`Jenny-Native v1.0`) 编译器净室化重构  
> **关联规范**：[`../design/哲学与总纲.md`](../../design/哲学与总纲.md)、[`../design/specs/06_spin_metaprogramming.md`](../design/specs/06_spin_metaprogramming.md)、[`../../library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md)

---

## 1. 背景与审计发现

对 `compiler/jenny-flow/jenny_flow.py`（5,786 行）与 `compiler/jenny-flow/jenny_rt.h`（920 行）执行逐行审计后，识别出 **5 大类本属于 `library/patterns/` 或 `library/std/`、却硬编码在编译器内的“黑魔法”（共计约 720 行）**：

| 优先级 | 黑魔法类别 | 原位置 | 行数 | 目标归宿 |
| :---: | :--- | :--- | :---: | :--- |
| **P0** | `@spin fsm::state_machine`、`@apply(codec::binary)`、`@apply(crud::service)` 业务方法签名、契约与实现硬编码 | `jenny_flow.py` L854–995, L1148–1442 | ~290 行 | `library/patterns/{fsm,codec,crud}/*.jnp` |
| **P1** | 14 个 `if ast.name == "std_..."` 标准库容器专属状态机 Fuzz 脚本硬编码在 C99 后端 | `jenny_flow.py` L3773–4028 | ~255 行 | `library/std/fuzz_harnesses.json`（由编译器通用加载） |
| **P2** | C FFI 业务校验和函数 `jenny_c_crc32` 与 `jenny_c_memcmp_prefix` 残留在语言运行时头文件中 | `jenny_rt.h` L863–875 | ~25 行 | `library/std/ffi/c_frame_abi.h` |
| **P3** | `FmtSpec` 元组 `typedef` 与枚举元组字面量特判硬编码在编译器内 | `jenny_flow.py` L2480–2488, L2710–2713 | ~90 行 | 编译器改为通用 AST 元组扫描与枚举元组合成 |
| **P4** | 内置原语（`str`、`String`、`Arena`、内存/错误环自省函数）缺乏 `std::core` 白盒契约蓝图，散落于正则替换 | `jenny_flow.py` L2304–2313 | ~60 行 | 新增 `library/std/core/primitives.jni` + `.jn` 并表驱动映射 |

---

## 2. 分步实施方案

### 2.1 P0：将三大 `@spin` / `@apply` 领域模式剥离至 `library/patterns/`
1. 在 `library/patterns/` 下创建结构化模式包定义文件（`.jnp` JSON/Jenny 混合白盒模板）：
   * `library/patterns/fsm/state_machine.jnp`：声明 `fsm::state_machine` 的合成方法契约（`new`、`can_fire`、`step`、`is_terminal`）与状态转移表展开规则；
   * `library/patterns/codec/binary.jnp`：声明 `codec::binary` 的合成方法契约（`new`、`wire_size`、`compute_checksum`、`encode_digest`、`decode_header`）与Jenny 实现模板；
   * `library/patterns/crud/service.jnp`：声明 `crud::service` 的合成方法契约（`new`、`create_account`、`deposit`、`query_summary`、`delete_account`）与 Jenny 实现模板；
2. 在 `jenny_flow.py` 中实现通用模式加载器 `load_spindle_pattern(pattern_key)`，彻底删除 `parse_jni_blueprint` 与 `expand_stage3_spin_and_delegate` 中写死的 `43981`、`create_account`、`OrderMachine` 等业务代码。

### 2.2 P1：将 14 个标准库专属状态机 Fuzz 脚本移出编译器后端
1. 将 14 个标准库模块的有状态容器 Fuzz 循环提取至 `library/std/fuzz_harnesses.json`；
2. `transpile_module_to_c99` 仅通过通用接口查询是否存在外部容器 Fuzz 描述，彻底清空编译器内的 14 个 `elif ast.name == "std_..."` 分支。

### 2.3 P2：将 C FFI 辅助函数从 `jenny_rt.h` 迁入 `library/std/ffi/c_frame_abi.h`
1. 将 `jenny_c_crc32` 与 `jenny_c_memcmp_prefix` 迁入 `library/std/ffi/c_frame_abi.h`；
2. `jenny_rt.h` 第 6 节仅保留 `JN_RESTRICT`、`jn_raw_ptr` 类型定义与 `jn_str_as_raw_ptr` 零拷贝转换原语。

### 2.4 P3：通用化一等元组 C99 代码生成
1. 移除 `if "FmtSpec" in ast.enums:` 特判，改为扫描 `ast` 中所有参数与局部变量出现的 `(T1, T2, ...)` 元组类型，按需自动生成 `JnTuple_<T1>_<T2>...` C99 结构体定义；
2. 将 `(val, Enum.Variant[, param])` 字面量降级改为基于 `ast.enums` 的通用枚举元组识别。

### 2.5 P4：建立 `library/std/core/primitives.jni` 白盒内建原语契约与表驱动分发
1. 新增 `library/std/core/primitives.jni` 与 `library/std/core/primitives.jn`，为 `trace_depth`、`active_native_boxes`、`total_native_allocs`、`active_gc_handles`、`str` / `String` / `Arena` 核心原语提供 `@extern_c` 白盒霍尔契约与 `jenny_test` 验收测试；
2. 将 `jenny_flow.py` 中的内建函数替换收敛为与 `std::core::primitives` 对齐的表驱动映射。

---

## 3. 准出验收标准 (Gate Criteria)

1. `compiler/jenny-flow/jenny_flow.py` 行数净减 **450+ 行**，且不再包含任何 `43981`、`create_account`、`elif ast.name == "std_..."` 等库级硬编码；
2. `python compiler/jenny-flow/jenny_flow.py --mutate`：**25 个基准模块 + 16 个 `std` 模块（含新增 `std::core::primitives`）全部编译与 `@example` 测试 100% 通过**，Stage 1 ~ Stage 4 全套变异测试 **100% 拦截**；
3. `python compiler/spindle/spindle.py std-check` 与 `spindle mutate`：**100% 通过**。
