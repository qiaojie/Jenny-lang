# T-20261207-c99-2a-codegen-core：C99-2a 核心同步代码生成器、原生编译驱动与 CLI 贯通（顺带锁死关闭 🔴 `D398`）

- **来自 / 交给：** agy-code → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `develop`（`C99-1a`/`C99-1b` 纯 C 运行时、`C99-0` ABI/布局/清理/单态化底座与 `G-38`/`G-47`/`G-53`/`G-54` 均已验收合入并推送，基准提交见本单提交）
- **工作位置：** 编排器独立 worktree（`orch/T-20261207-c99-2a-codegen-core`）
- **必读：**
  - [`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §1、§3（`C99-Q1`～`Q4` 已拍板）、§4.5（`C99-2a` 详细规格）、§5.1–§5.3（防坑清单、四层诊断与 32 位边界）
  - [`docs/tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md`](../tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md) §3.1（`D398` 回归锁待办与 `C99-0` 成果口径）
  - `C99-0` 现行真值接口：[`compiler/src/backend/lower/`](../../compiler/src/backend/lower/)（`layout.ts`、`abi.ts`、`cleanup.ts`、`mono.ts`、`index.ts`）与 [`compiler/tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts) 规则 R7（`src/backend/c99/**` 零白名单导入约束）
  - `C99-1` 已验收纯 C 头文件：[`runtime/c99/jn_rt.h`](../../runtime/c99/jn_rt.h)、[`rt_config.h`](../../runtime/c99/rt_config.h)、[`rt_core.h`](../../runtime/c99/rt_core.h)
  - 现行规范：[`R02` §4](../design/specs/reference/02_type_system.md)、[`R03` §1–§3](../design/specs/reference/03_traits_and_generics.md)、[`R04` §1–§6](../design/specs/reference/04_errors_and_effects.md)、[`R05` §2](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R08` §2.6](../design/specs/reference/08_ownership_and_borrowing.md)、[`P-01 v2.2` §4](../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)、[`P-12 v2.2`](../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md)、[`P-40 v1.1`](../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md)
  - [`docs/ledger/compiler.md#d398`](../ledger/compiler.md#d398)（本单补回归锁验收关闭最后一条开放 🔴 Major）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在任务日志 `docs/log/tasks/T-20261207-c99-2a-codegen-core.md` 写完整模块划分、代码生成模板（表达式临时槽、控制流值通道、清理帧 `jn_cleanup_frame_t`、构造事务回滚、`dyn` 6 槽虚表与 thunk、闭包环境、CLI 参数解析与静态库缓存策略）、失败关闭防线（FC 清单）与 `impact-predict` 代码块，经 `claude-acceptance` 核对通过后再进入编码
- **落地的提案：** 无（严格消费已拍板现行规范与 `P-01 v2.2`/`P-12 v2.2`/`P-40 v1.1`，不改现行规范卷与四大真值源）

---

## 1. 背景与目标

`C99-0`（`B-20261207-c99-0-abi-lower`）与 `C99-1`（`B-20261207-c99-1-runtime`）已全部验收合入，物理布局、ABI 落点/符号编码、清理事务计划、单态化收集器以及纯 C 运行时底座 `runtime/c99/` 均已就绪。

本单（**`C99-2a`**）实现 **`compiler/src/backend/c99/` 核心同步代码生成器与原生编译驱动**，接入 `jenny build` / `jenny run --backend=c99` / `jenny test --backend=c99` CLI（含 32/64 位切换、四层诊断选项与 `.jenny-cache/rt/` 静态库缓存），打通除四类高级存储域和多模块 `.h` 防火墙（归 `C99-2b`）外的全部同步语言特性原生编译与运行，并顺带为 [`D398`](../ledger/compiler.md#d398) 补齐回归锁以关闭全仓最后一条开放 🔴 Major。

---

## 2. 硬性架构约束（用户已定，不得偏离）

1. **严守 `E43` R7 与 `E37`**：
   - `compiler/src/backend/c99/**` **零白名单禁止** import `src/verify/**`、`src/sema/check.ts`、`src/backend/js/**`、`runtime/**` 及未白名单的 `src/frontend/**`/`src/resolve/**`；仅允许 `node:*`、`src/core/**`、`src/backend/lower/**`、`src/backend/c99/**`、`LOWER_ALLOWED_SEMA_FILES` 及 `src/frontend/{span,ast_printer}.ts`（由 `E43` 机械守卫）；
   - 前端解析、包加载与静态检查统一留在 `src/jenny_cli.ts` 入口完成，再将纯 `Core` AST 与包结构传入 `src/backend/c99/`；
   - 严禁模块级可变状态（过 `E37`），所有代码生成与编译状态封装在显式上下文实例中传递。
2. **单一真值源消费 `C99-0` 导出**：
   - 布局统一调用 `LayoutRegistry` / `lowerTypeLayout`（`lower/layout.ts`）；
   - 形参/返回 ABI 与符号名统一调用 `lowerParamAbi` / `lowerReturnAbi` / `createMangleTable` / `mangleSymbol`（`lower/abi.ts`）；
   - 词法析构、提前 `drop`/`own` 失活、三步覆写与构造事务统一消费 `lowerModuleCleanup`（`lower/cleanup.ts`）；
   - 泛型单态化、虚表集合、错误注册表与 `jenny_build_cfg.h` 统一消费 `collectMonoProgram` / `buildErrorRegistry` / `analyzeBuildCfg` / `renderBuildCfgHeader`（`lower/mono.ts`）；
   - 若在接入过程中发现 `C99-0` 导出结构体缺少少量辅助元数据，允许在 `lower/*.ts` 做保持向后兼容的最小扩展（严禁破坏 `E44`/`E49` 既有契约，且严禁在 `c99/` 内另写第二套平行算法）。
3. **对 `C99-2b` 范围特性一律失败关闭**：
   - 遇到四类高级存储域（`new stack`、`BumpArena`/`arena`、`handle(own)`/`handle`/`borrow`/`rcheck`、`gc` 族）时，抛出显式结构化 `C99UnsupportedError`（清楚标明特性与“留待 `C99-2b`”），CLI 返回非零退出码，绝不静默生成残缺 C 代码。
4. **C99/C11 零 UB 硬规（`M0.2.3` 计划 §5.1）**：
   - 空结构体/ZST 统一 `uint8_t _zst`，动态拷贝统一用 `JN_SAFE_MEMCPY`/`JN_SAFE_MEMMOVE` 规避 `memcpy(dst, NULL, 0)` UB；
   - 有符号加减乘除/取负/移位一律先校验再运算（杜绝 C99 有符号溢出与越界移位 UB），违例走 `__jn_panic_arith`；
   - `setjmp` 仅限测试驱动最外层壳调用（配合 `__jn_test_trap_begin`/`end`），**用户 Jenny 函数体内绝不调用 `setjmp`**。

---

## 3. 核心交付与精确代码触点

### 3.1 顺带补齐 🔴 `D398` 回归锁（关清全仓最后一条开放 Major）

- 根因（`compiler/src/sema/type_id.ts` `layoutInstKey` 改用唯一名）已在 `C99-0` 返工修复，但尚缺回归锁（见 [`todo.md`](../plan/todo.md#L18) 与 [`C99-0` 复核报告 §3.1](../tests/2026-12-07_c99_0_abi_lower_acceptance_rework.md#L48-L59)）；
- 在 `compiler/tests/lower/c99_abi_lower_tests.ts`（`E49`）补齐跨包同名异源类型布局正例回归锁（**结构体与枚举各一**，参照 `docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/samename_sizeof/`），同时校验 `evalLayout` 尺寸/偏移与真 C `_Static_assert`（验证 `24` 而非错误 `16`）；
- 在 `docs/ledger/compiler.md` 为 `D398` 追加状态轨迹 `→ **已修，待独立验收**`（不改动既有行）。

### 3.2 `compiler/src/backend/c99/` 核心代码生成器

建议按职责拆分为清晰模块（具体文件名在第 0 步设计卡冻结）：
- **`context.ts` / `types.ts`**：`C99CodegenCtx`、C 源码行缓冲与 `#line` 发射器、类型声明拓扑排序与前置声明生成、`C99UnsupportedError` 定义。
- **`emit_decl.ts`**：
  - 生成完整 C 类型定义（重排 `struct`、ZST、`enum` 判别式 + `union`、空位优化与带外标签 `T?`、`T ! E` 同构值结构体、数组/元组包装结构体、切片 `{ ptr, len }`、`Vec`/`SlotBuf`/`SlotPut`、闭包环境结构体）；
  - `.rodata` 静态字符串字面量池（编译期按 `P-40 v1.1` 方案 `1a` 预计算非零 `h32` 与 `is_ascii` 标志位，零运行期哈希初始化开销）；
  - 全局 `const`、单态化函数/方法/默认方法前向声明与定义、6 槽 `jn_vtable_hdr_t` 常量虚表与 `own self` 消费 thunk、升序 `__jn_error_registry[]` 静态表与入口注册调用 `__jn_error_registry_set(...)`。
- **`emit_expr.ts` / `emit_stmt.ts`**：
  - 全部标量算术（有符号/无符号溢出检、`INT_MIN / -1` 与除零检、移位位宽检、`.wrapping_*`/`.saturating_*`/`.checked_*` 与 `uncheck` 围栏）、逻辑短路、比较、类型转换 `as`/`try_as`；
  - 全部控制流：`if` / `else`、`while`、`for`（区间与切片/`Vec`/数组借用或消费遍历）、`loop`、`break`、`continue`、带值代码块、`|>` 管道；
  - 完整三层错误通道：`T ! E`、`ok(...)` / `err(...)`、`?` 传播、`catch`、`raise`、`AnyError` 向上转型与 `.format()` / `.message()`（对接 `rt_core.h` `__jn_err_*`）；
  - 契约与遥测：`requires` / `ensures`（含 `old(...)` 入口快照） / `invariant`（违例走 `__jn_contract_fail` 输出 `RT-12a` JSON）；
  - 清理帧与事务：消费 `cleanup.ts` 为函数体生成词法 LIFO 析构、跨层 `return`/`break`/`continue`/`?` 清理、`drop x`/`own` 失活位、三步覆写协议、聚合构造中途失败活跃位掩码逆序清理，并将需要故障拆栈的活跃局部登记到 `jn_cleanup_frame_t`（`__jn_cleanup_push` / `__jn_cleanup_pop`）；
  - 右值传 `const T*` 参数时自动具象化到具名临时槽再取 `&__tmp`（`M0.2.3` 计划 §5.1 #4）。
- **`emit_pat.ts`**：全套 `match` 与 `is` 模式匹配代码生成——字面量、通配、绑定（只读/`mut`/`own`）、元组、数组/切片、枚举（单元/元组/记录变体）、可空（`null`/`some(...)`）、错误通道（`ok(...)`/`err(...)`）、**结构体记录模式**与守卫条件 `if`。
- **`emit_builtin.ts`**：
  - `String` / `str` / `literal` 全套同步内建方法（对接 `rt_core.h` `__jn_str_*` / `__jn_lit_*` / UTF-8 边界校验）；
  - `[]T` / `mut []T` / `[N]T` 切片构造、索引与子切片越界检（`__jn_panic_oob`）；
  - `Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` 全部常用同步方法（动态扩容对接 `__jn_alloc`/`__jn_realloc`/`__jn_free`，越界/负长走 `__jn_panic_oob`/`__jn_panic_bad_length`）；
  - `heap T`（`new heap`、`*p` 解引用、`own *p` 拆盒、析构释放）；
  - 自动合成 `Eq` / `Ord` / `Hash`（按 `P-40 v1.1` 对齐 `jrt` 32 位全雪崩逐位一致：`__jn_fmix32` / `__jn_hash_mix32` / `__jn_str_hash32_nonzero`）/ `Default` / `Clone`；
  - 编译期类型查询 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` / `dyn_type_id(d)`；
  - `dyn` / `mut dyn` / `heap dyn` 虚表构造、虚调用与 `is Concrete(b)` 向下转型；栈闭包与 `heap fn` 装箱闭包；`assert` / `println` / `print` 等基础内建。

### 3.3 原生编译驱动、静态库缓存与 CLI 接入

- **`compiler/src/backend/c99/driver.ts` + `index.ts`**：
  - 自动探测宿主 `clang` / `gcc`（支持 `--cc` / `JENNY_CC` 覆写），默认编译参数 `-std=c11 -Wall -Wextra -Werror=implicit-function-declaration`（`--release` 开启 `-O2`）；
  - **32/64 位目标切换**：支持 `--target-bits=32|64`（默认 `64`）与 `--target=<triple>`；Linux 32 位传 `-m32`、Windows Clang 32 位传 `--target=i686-pc-windows-msvc`；
  - **`libjenny_rt.a` 静态库缓存（`P12-Q3`）**：按 `(jenny_build_cfg.h 内容, targetBits/triple, release/debug, sanitize, compiler version, runtime/c99/*.{h,c} 内容)` 计算内容哈希，在 `.jenny-cache/rt/<cfg_hash>/` 缓存已编译 `libjenny_rt.a`（以及 `jenny_build_cfg.h`），二次编译直接复用 `.a`；
  - **四层诊断选项透传**：
    - `--dump-lower`：输出布局表、单态化实例表、形参落点表与清理计划摘要；
    - `--emit-c[=<dir>]`：落盘/保留生成的 `.c` 与 `jenny_build_cfg.h`（默认 Debug 开启 `#line` 回指 `.jn` 源码行号，`--no-line-directives` 关闭）；
    - `--rt-audit=alloc`（置 `JENNY_RT_AUDIT_ALLOC=1`，域退出若 `live_allocs > 0` 调 `__jn_audit_dump_leaks()` 并判失败）、`--gc-audit=stress`、`--golden-events`、`--sanitize=asan,ubsan[,lsan]`（注入 `-fsanitize=... -fno-omit-frame-pointer -g`）。
- **`compiler/src/jenny_cli.ts`**：
  - 保留 `jenny run` 默认 `--backend=js` 行为 100% 不变；
  - 新增 `jenny build <file> [-o <out>]`；
  - 为 `jenny run` 接入 `--backend=c99`（支持 `--fn <name>`、`--all`、默认运行 `main` 或测试块）并新增 `jenny test`（支持 `--backend=c99` 与 `--backend=js`，运行 `.jni` `jenny_test` / `.jn` `test` 块，C99 侧以单层 `__jn_test_trap_begin` + `setjmp` 隔离单条测试故障，支持 `=> err(...)` / `=> fault(...)` 断言）；
  - 贯通 `--target-bits=32|64` 到前端检查与 `evalLayout` 的 `targetPtrBytes`（确保 32 位下 `sizeof<isize>() == 4`、`sizeof<String>() == 8` 等全链路一致）；同步更新 `USAGE` 帮助文本。

### 3.4 核心同步端到端原生验证套件 `compiler/tests/c99/core_tests.ts`

- 新增 `compiler/tests/c99/core_tests.ts`，并将它纳入 `E49`（或由 `c99_abi_lower_tests.ts` 串行驱动，使全仓 `regress.ts` 常驻护住 `C99-2a`；**保留 `E50` 编号给 `C99-3` `c99_diff.ts`**）：
  - 覆盖 §3.2 全部核心同步特性（值/溢出/`uncheck`/字符串与 `P-40` `u32` 哈希/切片/`Vec`/`SlotBuf`/`SlotPut`/`heap` 与 `own *p`/`struct` 重排/`enum`/`T?` 空位优化/全模式匹配含结构体记录模式/`T ! E`+`?`+`catch`+`AnyError`/契约 `requires`+`ensures`+`old(...)`/构造中途 `?` 逆序清理/泛型单态化+常量泛型+类型集+自动合成特征/`dyn`+`mut dyn`+`heap dyn`+向下转型/栈闭包+`heap fn`）；
  - **所有正例夹具必须内置 `jenny check` 零诊断前置校验**（验收 SOP §5 #5），与 `jrt` 运行结果/故障名 100% 对拍一致，且全程开启 `JENNY_RT_AUDIT_ALLOC=1` 断言 **`live_allocs == 0`**；
  - **真实 CLI 入口实测**：经 `node src/jenny.ts build`、`run --backend=c99`、`test --backend=c99`、`--emit-c`、`--dump-lower`、`--no-line-directives`、`--target-bits=32`（真 32 位原生编链运行）、Linux `--sanitize=address,undefined`（0 报错）、`.jenny-cache/rt/` 二次命中缓存复用，以及对 `new stack`/`BumpArena`/`handle`/`gc` 失败关闭报错实测。

---

## 4. 明确不做什么

- 不改现行语言规范卷（`R01`–`R17`）与四大真值源；
- 不实现四类高级存储域代码生成（`new stack`、`BumpArena`/`arena`、`handle`/`rcheck`、双模式 `gc`）与多模块 `.jni → .h` 增量防火墙（均留给 `C99-2b`，本单遇之失败关闭）；
- 不修 `jrt` 侧 `D79`/`D138`（归 `C99-2b`）；
- 不做全量 `c99_diff.ts`（`E50`）与 L2 性能基准回填（归 `C99-3`）；
- 不改 `runtime/c99/` 已验收纯 C 代码（除非遇到真 ABI 缺陷，按铁律先核证并在日志/决策单说明）。

---

## 5. 完成标准与验证要求

1. **第 0 步设计卡**：先在 `docs/log/tasks/T-20261207-c99-2a-codegen-core.md` 落盘完整设计卡（含 `## 待用户裁定项`、`## 请验收线确认项`、模块契约、FC 清单与 `impact-predict` 代码块，预期 `impact_scan` 0 变化），通过 `STEP0_REVIEW`。
2. **门禁与真实入口全绿**：
   - `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit`：0 错误；
   - `cd compiler && node tools/lower_import_guard.ts --self-test`：0 违规、自检全绿（`src/backend/c99/**` 全部通过 R7）；
   - `cd compiler && node tests/c99/core_tests.ts`（覆盖 64 位、真 32 位 `--target-bits=32`、Linux `--sanitize=address,undefined` 与真实 CLI 入口）：全绿、`live_allocs == 0`；
   - 提交前运行 `node tools/orchestrator.ts verify`（全量 `E1`–`E49` + `preflight` + `--catalog` 全绿；`impact_scan` **仅预测外变化才停单**，预期 0 变化）。
3. **新种子差分模糊**：若本单触及 `compiler/src/sema/` 或 `compiler/src/verify/`，从本批次 `docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/fuzz_seeds.json` 取 1 个未用种子（追加 `allocations` `phase: "IMPLEMENTING"`，**不改**全局 `docs/tests/fuzz_seeds.json`）实跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`，确认健全性缺陷 `0 / 0`。
4. **撤回变异自证（至少 4 刀，在 `/tmp` 副本上完成并清理）**：
   - M1：撤回有符号算术溢出检查（改为裸 C `+`）→ `core_tests.ts` 溢出故障用例或 UBSan 变红；
   - M2：撤回构造中途 `?` 失败时的部分已初始化逆序清理 → `core_tests.ts` `live_allocs == 0` 或析构顺序断言变红；
   - M3：撤回 `P-40` 字符串/合成 `Hash` 终混（或 `dyn` 向下转型 `type_id` 校验）→ `core_tests.ts` 与 `jrt` 对拍断言变红；
   - M4：撤回 `type_id.ts` `layoutInstKey` 的 `D398` 唯一名修复（改回 `t.path.join(".")`）→ `E49` 新增 `D398` 回归锁变红。
5. **文档闭环**：
   - `docs/ledger/compiler.md` 为 `D398` 追加状态轨迹 `→ **已修，待独立验收**`；
   - `docs/log/tasks/T-20261207-c99-2a-codegen-core.md` 如实记录提交态实测数字、修法性质与变异结果；
   - 本交接单末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-07）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 确认项 1（jenny test 断言形态）：放行。依据铁律 1 与 R05 §2.1，交接单 §3.3 里的 `=> fault(...)` 和“`.jn` `test` 块”不算数，只支持 `.jni` `jenny_test` 的 `<expr> => <expected>`、`<expr> => err(E[.V])`、`test "..." { }` 三种形态。测试运行时出现可恢复故障，判该用例失败并结构化报告 `fault(<FaultCode>)`，口径与 jrt `TestOutcome.kind === "fault"` 一致；不能把故障当作“预期通过”，不新增文法、诊断码或断言语义。
- 确认项 2（--target-bits 贯通）：放行，但触点清单要补全。除设计卡 §1.3 列的 6 处外，还要处理：① `verify/decl_check/synth.ts:755` 的 `normHead`；② `verify/decl_check/operators.ts` 对 `INT_RANGES` 的引用；③ `core/types.ts:83` 的 `coreNameEq`；④ `verify/borrow_cfg/types.ts:1408` 的 `normScalarName`。另外 `ctfe.ts` 的 `wrapConstInt`/`evalBuiltinConst` 现在没有 dc 参数，要改签名把 ptrBytes 传进去。每一处要么改成按 ptrBytes 查询，要么在任务日志里写明“32 位下无影响”的理由并配探针，不能留未说明的 64 位硬编码，也不能引入模块级可变状态（E37）。32 位探针至少要有：`isize.BITS == 32`、`isize.MAX` 常量求值、32 位下 `val x: i32 = some_isize` 能通过（R02 §1.4 第 2 条透明别名）、`val x: isize = some_i64` 报 E0345（R02 L138）；同时证明 64 位默认路径逐比特不变。
- 确认项 3（lower/mono.ts 最小扩展）：放行。新字段一律可选；E49 现有断言（实例数、vtable 槽序、mangledName 等）一条都不改。如果 drop 钩子自动入队或按 implId 精确选取导致既有期望值变化，要停下来在日志里说明原因，不能直接改旧断言了事。supertraits 方法槽按声明序递归纳入时，要和 jrt/R03 的虚表槽序保持一致。
- 确认项 4（SlotBuf 布局与 E49 接入）：放行。`jn_slotbuf_t` 沿用 C99-0 冻结的 3P 布局，堆上单块 `[items, occupied]` 时要保证 occupied 区起点满足对齐、容量计算防溢出。core_tests 作为 E49 T09 串行接入，并保持可独立运行；E50 编号留空。宿主不支持 -m32 时，E49 可以沿用现有的提示后跳过，但本单交付前必须在支持 -m32 的 Linux 上单独跑 core_tests，真正完成 32 位编译、链接和运行，并在日志里记录 E49 接入前后的实测耗时。
- 确认项 5（libjenny_rt.a 缓存）：放行。`--rt-audit=alloc`、`--gc-audit=stress`、`--golden-events` 统一经 `analyzeBuildCfg` 写进 `jenny_build_cfg.h`（`JENNY_RT_AUDIT_ALLOC`/`JENNY_RT_AUDIT_GC`/`JENNY_RT_GOLDEN_STREAM`，见 mono.ts:190-192 与 rt_config.h:55-65），不要用临时 -D 绕过配置头，保证缓存哈希能覆盖。sanitize 档位和 `-m32`/triple 必须进哈希。缓存写入要原子（先写临时文件再 rename），并实测二次命中。
- 台账：D398 总览行的短状态可以直接刷新（ledger README §1 允许）；`### D398` 卡片的状态轨迹只能在末尾追加 `→ **已修，待独立验收**`，不改任何既有行。
- 撤回变异 M3 优先做“撤回字符串/合成 Hash 终混”这一刀；如果改做 dyn 向下转型 type_id 校验，要另外说明为什么这刀同样能证明 P-40 对拍断言有效。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（工作分支 `orch/T-20261207-c99-2a-codegen-core`）
- **关键提交**：`10cab17f`（第 0 步设计卡）、`94a92e66`（C99-2a 9 模块代码生成器、32 位全管线、CLI 贯通、D398 `T08` 回归锁、`core_tests.ts` `T09` 与批次 fuzz 种子 `423328000`）、`b4bf8461`（`sema/bound_alias.ts` 唯一入口过 `E40`）
- **已落盘与实测**：
  - `node tools/orchestrator.ts verify`（提交 `b4bf8461`）：**✅ 通过**（`regress` **49 / 49**、`regress --catalog` 一致、`impact_scan` **0 预测外变化**、`patch_census` `S=78 F=29 T=5 R=243(+1) W=121 K=47 G=12`）；
  - `tsc --noEmit`：**0 错误**；`E40`：**0 违规**；`E43`：**0 违规（37/37 + 27/27）**；`E37`：**0 违规**；
  - `compiler/tests/c99/core_tests.ts`（并接入 `E49` `T09`）：**11 / 11 通过**（`E49` 9/9，8.246s；覆盖 `jrt` 对拍、`P-40` 哈希逐位一致、`JENNY_RT_AUDIT_ALLOC=1` `live_allocs == 0`、真实 CLI、真 32 位 `-m32`、Linux ASan+UBSan 零告警、`.jenny-cache/rt/` 二次命中 mtime 不变与四类高级域失败关闭）；
  - `spec_corpus.ts --cross-check`：**3193 条 × 5 遍 + CLI 16 条，差异 0**（87.9s）；
  - 批次新种子 `423328000` `fuzz --n 3000`：**健全性缺陷 `0 / 0`**、审计缺陷 **0**；
  - 撤回变异自证 **M1–M4**（`/tmp` 隔离副本）4/4 全部精准翻红检出；
  - 台账 `docs/ledger/compiler.md`：`D398` 已更新总览短状态并在详情卡片末尾追加 `→ **已修，待独立验收**`；
  - 详见任务日志 [`docs/log/tasks/T-20261207-c99-2a-codegen-core.md`](../log/tasks/T-20261207-c99-2a-codegen-core.md)。


## 验收结论

- **结论：** 退回返工
- **验收线**：`claude-acceptance`，2026-12-07；验收对象 `92b7df22`；报告 [`2026-12-07_c99_2a_codegen_core_acceptance.md`](../tests/2026-12-07_c99_2a_codegen_core_acceptance.md)，留出探针 [`2026-12-07_c99_2a_codegen_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md)
- **门禁**：主控事实块全绿（regress 49/49、impact_scan 0 预测外、fuzz `423328001`/`423328002` 0/0）；core_tests 复跑 11/11
- **退回原因**：留出探针逐函数与 jrt 对拍发现 12 处缺陷，全部是本单新增 C99 代码引入。主要有：整数最小值字面量运行期误报 `INTEGER_OVERFLOW`（F1）；栈闭包 `own` 捕获泄漏（F2，计 1 个内存健全性缺陷）；用户类型关联函数 `T.f()` 调用（F3）、泛型 impl 方法与常量泛型取值（F4）整体不可用；`Ordering` 模式、字符串区间下标重名、`i64?` 包装、`Vec<heap fn>` Clone 等 C 编译失败（F5–F8）；`LowerUnsupportedError` 未被 CLI 捕获，直接打印原始堆栈（F9）；浮点 `to_string` 与 jrt 不一致（F10）；`--all` 遇首个故障即中止（F11）；撤回 `MIN/-1` 检查后 core_tests 仍全绿（F12）。返工清单见报告 §7
- **D398**：回归锁经撤回变异确认有效（T08 精准变红），因本单整体退回，台账本轮不追加“已验收”

---

## 完成情况汇总（返工 1，2026-12-07 `agy-code`）

- **当前状态**：🔎 自检通过，待独立验收
- **返工代码提交**：`041c5a6c`（分支 `orch/T-20261207-c99-2a-codegen-core`，未推送）
- **返工清单闭环（F1–F12 + #13，全部根本解决、零临时补丁）**：
  - **F1**：负整数字面量常量折叠直出 `INT8/16/32/64_MIN`，并修正 `PatternWildcard` 丢弃求值副作用。
  - **F2（内存健全性）**：栈闭包 `own`/`copy` 需析构捕获经 `allocCustomFrameSlot` 托管进 `jn_cleanup_frame_t`，正常调用 / 未使用 / 早退 / 故障拆栈全路径 `live_allocs == 0` 且 ASan/UBSan 零告警。
  - **F3 / F4**：`mono.ts` 结构合一绑定 impl 泛型/常量参数、为静态关联函数（含泛型 `W.make(...)`）构造具体 `selfType` 并支持不相交特化；`emit_expr.ts` 补 `const N` 标识符求值、类型集泛型 `binop` 代换并统一使用 `unameOfKey` 查 `declKey`。
  - **F5 / F6 / F7**：补 `Ordering`/`FaultCode` 枚举模式匹配；字符串范围切片 C 局部改 `ctx.nextTmp`；`NullLift` 跳过已装箱的 `NullExpr` 并补元组/数组可空元素下推。
  - **F8 / F9**：`Vec.extend_from_slice` 改为按需惰性发射、`ensureCloneFn` 对 `heap fn`/`heap dyn` 显式失败关闭；`jenny_cli.ts` 全入口捕获 `LowerUnsupportedError` 输出结构化错误退出码 1；裸 `TypeDyn` 局部直接绑定 `jn_dyn_t`，`Vec<heap fn>` 与 `for d in Vec<heap dyn>` 全绿零泄漏。
  - **F10**：`__jn_str_to_string_f64` 实现纯 C11 ECMAScript 最短往返格式化，与 `jrt` 逐字符一致（`h09`/`h12` 全部 IDENTICAL）。
  - **F11 / F12**：`--backend=c99 --all` 逐函数 `__jn_test_trap_begin` + `setjmp` 隔离故障并打印 `SUMMARY`（任一故障退出码 1）；有符号算术统一收口至 `emit_decl.ts` 单一真值源，`core_tests.ts` 扩充至 `C01–C12`（12/12）并验证撤回变异 **MB** 精准翻红。
- **提交态实测（`041c5a6c`）**：
  - `node tools/orchestrator.ts verify`：**通过（455.2s）**，`regress` **49/49**，`regress --catalog` 一致，`impact_scan` **0 预测外变化**，`patch_census` `S=78 F=29 T=5 R=243(+1) W=121 K=47 G=12`；
  - `spec_corpus --cross-check`：**3193 条 × 5 遍 + CLI 16 条，0 差异**（93.5s）；
  - `core_tests.ts` **12/12（7.057s）**、`E49` **9/9**、全部 `local/h01..h12` 留出探针 64/32 位与 `jrt` 逐函数对拍全清零且 `live_allocs == 0`；撤回变异 **MB** 精准翻红（`MB_MUTATION_EXIT=1`）。
- **需留意事项 / 流程摩擦**：无新增（前序轮次已记录的告知项与说明见任务日志）。

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线**：`claude-acceptance`，2026-12-07；复核对象 `92d2c3f5`（返工提交 `041c5a6c`）；报告 [`2026-12-07_c99_2a_codegen_core_acceptance_rework.md`](../tests/2026-12-07_c99_2a_codegen_core_acceptance_rework.md)
- **首轮 F1–F12**：全部修复，原探针逐函数与 jrt 对拍一致，4 刀撤回变异（含首轮漏锁的 MB）均精准变红，修法都属根本解决
- **新发现 R1（🔴 本单健全性缺陷）**：`bool?` 的空值哨兵 2 被写进 C 的 `bool` 对象（`emit_decl.ts` `__jn_bool_null`），这是 C11 未定义行为。UBSan 必报；clang `--release`（-O2）下，`null` 会被当成 `some(true)`，`is some` / `== null` / 哈希 / `take()` 结果全部算错（`h15`、`h17`）。首轮代码就已存在，首轮探针漏测。复核轮仍有本单健全性缺陷，交用户裁定是否再返工一轮
- **D398**：回归锁仍有效；本单未通过，台账不追加“已验收”

---

## 人工决策记录（Q1：C99-2a 返工复核：首轮 F1–F12 全部修复并经 4 刀撤回变异确认，但新发现本单引入的 `bool?` 空值未）

- **选择：** A（再返工一轮：修 R1（bool? 的 C 承载类型改为 uint8_t，取值 0/1/2，读写时与 bool 互转），补 core_tests 在 --release 与 UBSan 下的 bool? 回归锁）；动作：resume（→ IMPLEMENTING）
- **说明：** 再修一轮
- **拍板人与时间：** human，2026-12-07 17:15:33 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/decisions/T-20261207-c99-2a-codegen-core_Q1.md`

---

## 完成情况汇总（返工 2，2026-12-07 `agy-code`）

- **当前状态**：🔎 自检通过，待独立验收
- **返工代码提交**：`9c5921c1`（分支 `orch/T-20261207-c99-2a-codegen-core`，未推送）
- **Q1 决策项 R1 闭环（根本解决，零临时补丁）**：
  - `compiler/src/backend/lower/layout.ts`：`bool?`（`niche === "bool_2"`，1B/a1）C 承载类型改为 `uint8_t`（合法值 `0/1/2`），彻底消除向 C11 `_Bool` 写/读 `2` 的未定义行为；
  - `compiler/src/backend/c99/emit_decl.ts`：删除 `__jn_bool_null` UB 辅助，统一经 `uint8_t` ↔ `bool` 显式互转实现 `is_some`/`null`/`unwrap`/`wrap` 及 `Hash`/`Eq`/`Clone` 合成；
  - `compiler/tests/c99/core_tests.ts`：新增 `C13_bool_nullable_niche_release_and_ubsan_clean`（jrt 7/7 对拍 + `--release` `-O2` + Linux ASan/UBSan 零告警 + `live_allocs == 0`），`E49` `T09` 扩至 13 项全绿。
- **提交态实测（`9c5921c1`）**：
  - `node tools/orchestrator.ts verify`：**通过（458.9s，已由主控入账）**，`regress` **49/49**，`regress --catalog` 一致，`impact_scan` **0 预测外变化**，`patch_census` `S=78 F=29 T=5 R=243(+1) W=121 K=47 G=12`；
  - `tsc --noEmit` + `E40`/`E43`/`E37`：**0 错误 / 0 违规**；`core_tests.ts` **13/13（9.111s）**、`E49` **9/9**；
  - 复核留出探针 `h15_boolopt`、`h17_niche`、`h18_gm`、`h13_rework`、`h16_bomain`（共 30 函数）在 `--release`（clang `-O2`）与 `--sanitize=undefined` 双档全部通过、与 jrt 逐项一致、零 UBSan 告警且 `live_allocs == 0`。
- **需留意事项 / 流程摩擦**：无新增。

## 复核结论

- **结论：** 已验收
- **验收线**：`claude-acceptance`，2026-12-07；第 2 轮复核对象 `12e05dcc`（返工提交 `9c5921c1`，按用户决策 Q1 = A 修 R1）；报告 [`2026-12-07_c99_2a_codegen_core_acceptance_rework2.md`](../tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md)
- **R1**：`bool?` 的 C 承载类型改为 `uint8_t`，属根本修复。原探针与新增 8 个邻近位置探针在默认档、clang `-O2`、gcc `-O2`、ASan+UBSan、32 位下全部与 jrt 一致；撤回变异 MR4 / MR5 均使新锁 C13 精准变红
- **门禁**：regress 49/49、impact_scan 0 预测外、fuzz `423328005`/`423328006` 0/0、core_tests 13/13
- **收尾**：D398 台账追加“已验收（根本）”，总览改为已验收；`todo.md` 勾选 D398 回归锁与 C99-2a 两条待办
