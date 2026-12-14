# T-20261207-c99-2a-codegen-core：C99-2a 核心同步代码生成器、原生编译驱动与 CLI 贯通（顺带锁死关闭 🔴 `D398`）

- **任务单**：[`docs/handoff/T-20261207-c99-2a-codegen-core.md`](../../handoff/T-20261207-c99-2a-codegen-core.md)
- **上位计划**：[`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §1、§3（`C99-Q1`～`Q4`）、§4.5、§5.1–§5.3
- **工作分支**：`orch/T-20261207-c99-2a-codegen-core`
- **对照基准**：`develop`（基准 `HEAD`：`8504d8e7`，工作区干净；实测 Linux 编排机工具链就绪：`/usr/bin/clang` `Ubuntu clang version 18.1.3`、`/usr/bin/gcc` `gcc 13.3.0`、`/usr/bin/ar`）
- **当前阶段**：📐 第 0 步结构设计卡完成，待 `claude-acceptance` 核对通过后进入编码

---

## 1. 全触点扫描与流水线逐阶段核对

### 1.1 规范条款与已验收运行期 / 降级层真值触点

| 依据文档 / 模块 | 实测核对位置与核心约束 |
| :--- | :--- |
| [`R02`](../../design/specs/reference/02_type_system.md) §1、§3–§7 | `isize`/`usize` 为平台条件透明别名（64 位 `i64`/`u64`，32 位 `i32`/`u32`，L15/L26/L102/L138）；重排结构体、ZST、空位优化与带外可空、`[]T`/`mut []T`（2P）、`Vec<T>`/`SlotBuf<T>`（3P）；`String`/`str`/`literal` 全套同步方法与 `char` UTF-8 编解码（注意 `char.is_ascii_whitespace` 不含 `0x0B`，`str.trim` 剥离 `0x09..=0x0D \| 0x20` 含 `0x0B`） |
| [`R03`](../../design/specs/reference/03_traits_and_generics.md) §1–§3 | 6 槽 `jn_vtable_hdr_t`（`type_id`/`drop_fn`/`size`/`align`/`trace_fn`/`detach_fn`）；泛型单态化 + 不相交特化 + 常量泛型 + 类型集约束；自动合成 `Eq`/`Ord`/`Hash`（`P-40` `u32` 全雪崩）/`Default`/`Clone`；`dyn`/`mut dyn`/`heap dyn` 虚调用、`own self` 消费 thunk 与 `is Concrete(b)` 向下转型 |
| [`R04`](../../design/specs/reference/04_errors_and_effects.md) §1–§6 | 16B 同构错误 `jn_error_t { code: u64, payload: i64 }`；Tier-1 `<= 8B` 寄存器载荷零分配；含 `String`/`literal`/`parent` 变体走 `heap ErrorNode`；自动合成 `error_code`/`variant_name`/`message`/`declared_message`/`format`/`to_any_error`/`into_parent`；`__jn_err_drop` 迭代沿 `parent` 链释放（`drop_payload_fn` 不递归释放 `parent`）；契约 `requires`/`ensures`（含 `old(...)`）/`invariant` 违例走 `__jn_contract_fail`（`RT-12a` JSON） |
| [`R05`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) §2.1 | `.jni` `jenny_test` 含 `<expr> => <expected>`、`<expr> => err(E[.V])`、`test "<desc>" { ... }`（按 `-> void!` 执行）与 `assert(c)`（不改文法、不新增 `=> fault(...)` 产生式） |
| [`R08`](../../design/specs/reference/08_ownership_and_borrowing.md) §2.6、§3.1–§3.4 | 形参三态落点表；词法 LIFO 两阶段析构、`drop x`/`own` 失活、φ-Join 补析构、覆写三步协议（普通 `=` 先右值后左值，复合 `op=` 先定位左值一次再求右值）、构造事务中途失败逆序回滚 |
| [`P-01 v2.2`](../../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) §2–§4 | $P \in \{4, 8\}$ 参数化；32 位下 `align >= 8` 字段发 `_Alignas(align)`；形参落点转 C99 传值 / `const T*` / `T*`（右值传 `const T*` 须先具象化到具名临时槽再取 `&__tmp`） |
| [`P-12 v2.2`](../../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md) §3–§4 | 7 项裁剪宏与 `jenny_build_cfg.h` 内容哈希缓存 `.jenny-cache/rt/<cfg_hash>/libjenny_rt.a`；单层 `__jn_test_trap_begin` + `setjmp` 仅限测试驱动外层壳 |
| [`P-40 v1.1`](../../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md) §3 | `Hash.hash(self) -> u32` 全类型逐位对齐 `compiler/runtime/jrt.ts:8073-8138, 11013-11030`：字符串三态共用缓存前 `fmix32` 非零（`0 -> 1u`）；`null -> 0xFFFFFFFFu`；整数低/高 32 位 `fmix32` 混入 `0x9e3779b9u`；`bool`/`char` 经 `fmix32(v ^ 0x811c9dc5u)`；数组/切片/元组以 `mixHash32(BASIS, len)` 逐元素折叠；`struct` 按声明字段序；`enum` 以 `mixHash32(BASIS, tag)` 逐载荷折叠 |
| [`compiler/src/backend/lower/`](../../../compiler/src/backend/lower/index.ts) | 消费单一真值源：`layout.ts`（`LayoutRegistry`/`lowerTypeLayout`）、`abi.ts`（`lowerParamAbi`/`lowerReturnAbi`/`createMangleTable`/`mangleSymbol`）、`cleanup.ts`（`lowerModuleCleanup`）、`mono.ts`（`collectMonoProgram`/`buildErrorRegistry`/`analyzeBuildCfg`/`renderBuildCfgHeader`） |
| [`runtime/c99/`](../../../runtime/c99/jn_rt.h) | 实测公共头文件 `jn_rt.h`、`rt_config.h`、`rt_core.h`、`rt_golden.h`；`C99-2a` 仅编译链接 `rt_core.c` + `rt_golden.c`（不修改 `runtime/c99/` 已验收代码） |

### 1.2 编译器流水线逐阶段核对（对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1）

| 流水线阶段 | 涉及模块 | 本单触点与平行表 / 裸名表核查结论 |
| :--- | :--- | :--- |
| **1. 前端解析与门禁** | `frontend/*`, `verify/syntax_checker.ts` | **不改动**。不新增关键字、产生式、诊断码或属性（四大真值源零变动） |
| **2. Core 去糖与名字解析** | `core/*`, `resolve/*` | **不改动**。不新增 AST 节点语义字段（`NON_CHILD_KEYS` 零变动）；`backend/c99/` 全程消费既有 `declKey`/`declSegs`/`ty`/`coerce`/`inst`/`itemTy`/`secondTy`/`binderTy`，**零按裸名索引的第二张表** |
| **3. 语义入口与定型（32 位贯通）** | `src/check_file.ts`、`src/sema/check.ts`、`src/verify/decl_check.ts`、`src/verify/decl_check/{decl_index,context,ctfe,compat,impl_pat,type_utils,literals,check,bounds,solver}.ts` | 仅做 **`targetPtrBytes: 4 \| 8 = 8` 贯通**（存放在既有 `dc.in.idx.typeQueryContext.targetPtrBytes`，不新增 `DeclCheckInputs` 叶字段，维持 28 ≤ 32；不新增模块级可变状态，过 `E37`）；新增只读辅助 `prepareCheckedCoreProgram` 于 `check_file.ts` 供 `jenny_cli.ts` 取得已解析/已定型的 `CoreModuleFile[]` 传入 `backend/c99/`。默认 `targetPtrBytes = 8` 时 64 位语义逐比特不变（`impact_scan` 0 变化） |
| **4. 共用降级层（`src/backend/lower/`）** | `lower/mono.ts`（最小向后兼容扩展） | 严守 `E43` R1 与 `E37`；仅补齐 `C99-2a` 所需的 5 处向后兼容元数据（见 §2.2），**零平行布局/ABI/清理/单态化算法** |
| **5. C99 核心后端（`src/backend/c99/`）** | 新增 9 模块（见 §2.3） | **严守 `E43` R7（零白名单）**：仅导入 `node:*`、`src/core/**`、`src/backend/lower/**`、`src/backend/c99/**`、`LOWER_ALLOWED_SEMA_FILES`、`src/frontend/{span,ast_printer}.ts`；**零 `verify/`、零 `backend/js/`、零 `sema/check.ts`、零 `runtime/`**；**严守 `E37`**：零模块级可变状态，全部编译状态封装在 `C99CodegenCtx` 实例内 |
| **6. CLI 与门禁测试** | `src/jenny_cli.ts`、`tests/lower/c99_abi_lower_tests.ts`（`E49` 增 `T08` `D398` 回归锁与 `T09` 串行驱动 `core_tests.ts`）、新增 `tests/c99/core_tests.ts`、`docs/ledger/compiler.md`（`D398` 状态轨迹） | 保留 `jenny run` 默认 `--backend=js` 100% 不变；新增 `jenny build`、`jenny run --backend=c99`、`jenny test`（支持 `--backend=c99\|js`）；保留 `E50` 编号给 `C99-3` `c99_diff.ts`。注意：`jenny_cli.ts` 与 `check_file.ts` 命中 `E16X_FULL_TRIGGERS`，交付前须跑全量 `regress --full` 与新种子 `fuzz` |

### 1.3 检索记录（`targetPtrBytes` / `isize` 硬编码清点 & `D398` 触点）

- **检索目录与命令**：
  1. `grep -rn "targetPtrBytes" compiler/src/` → 仅 `sema/type_id.ts:79,625,634,898` 与 `backend/lower/layout.ts:309`（前端尚未透传）；
  2. `grep -rn "normScalar\|normHead\|INT_BYTES\|INT_RANGES\|expandTargetAlias" compiler/src/verify/decl_check/` → 共定位 6 处 64 位硬编码点：
     - `decl_check/decl_index.ts:135`（`buildIndex` 构造 `typeQueryContext` 未设 `targetPtrBytes`）；
     - `decl_check/ctfe.ts:620-628`（`expandTargetAlias` 硬编码 `isize→i64`/`usize→u64`）；
     - `decl_check/compat.ts:33`（`normScalar` 硬编码 `isize→i64`/`usize→u64`）；
     - `decl_check/impl_pat.ts:66`（`normHead` 硬编码 `isize→i64`/`usize→u64`）；
     - `decl_check/type_utils.ts:30-41`（`INT_BYTES`/`INT_RANGES` 硬编码 `isize`/`usize` 为 8 字节与 64 位上下界）；
     - `decl_check/ctfe.ts:28-59`（`wrapConstInt`/`fitConstInt`/`evalBuiltinConst` 读取 `INT_BYTES`/`INT_RANGES` 计算 `isize.BITS`/`MIN`/`MAX`）；
  3. `grep -n "D398" docs/ledger/compiler.md` → 总览 L98、卡片 L1200；参考探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/samename_sizeof/`（`Tapestry.toml` + `case.jn` + `pb/pkg.jni`）；
  4. `compiler/src/sema/builtins.gen.ts` 全量内建方法统计：通过 Node 脚本枚举全部 28 宿主共 564 条 `BUILTIN_METHODS_RAW` 与标量 `BUILTIN_CONSTS`，供 §2.3 `emit_builtin.ts` 逐宿主覆盖；
  5. **AST 浅拷贝点核查（SOP §4.2 第 3 条）**：本单不新增任何 AST 节点语义字段，不修改 `compiler/src/core/ast.ts`。

---

## 2. 改什么、模块接口契约与代码生成模板

### 2.1 `D398` 回归锁（关闭全仓最后一条开放 🔴 Major）

- 在 `compiler/tests/lower/c99_abi_lower_tests.ts`（`E49`）新增 **`T08 D398 回归锁：跨包同名异源结构体与枚举布局正例`**（不依赖移动或删改既有留出探针目录，在临时目录构造独立双包夹具并内置 `jenny check` 零诊断前置校验）：
  1. **结构体跨包同名异源用例**：主包 `struct Node { inner: pb.Wrap, k: u8 }`，依赖包 `pb` `pub struct Node { pub v: i64, pub w: i64 }` + `pub struct Wrap { pub n: Node }` → 断言 `evalLayout(Node) == { size: 24, align: 8 }`（而非基线错误 `16`）、`evalLayout(pb.Wrap) == { size: 16, align: 8 }`，并生成 C11 `_Static_assert` 经真 Clang/GCC 编译校验（64 位与 32 位）；
  2. **枚举跨包同名异源用例**：主包 `enum Msg { Wrapped(pb.Holder), Empty }`，依赖包 `pb` `pub enum Msg { Pair(i64, i64), Tag }` + `pub struct Holder { pub m: Msg }` → 断言 `evalLayout(pb.Msg) == { size: 24, align: 8 }`、`evalLayout(pb.Holder) == { size: 24, align: 8 }`、`evalLayout(Msg) == { size: 32, align: 8 }`（而非误判递归按指针 `8B` 缩成 `16B`），并经真 C11 `_Static_assert` 校验；
  3. 同步在 `docs/ledger/compiler.md` 为 `D398` 总览状态改写为 `已修，待独立验收`，并在 `### D398` 卡片末尾**仅追加**状态轨迹 `→ **已修，待独立验收**`（严禁改写既有行或波及其他卡片）。

### 2.2 前端 32 位贯通与 `lower/mono.ts` 最小向后兼容扩展

1. **前端 `targetPtrBytes: 4 | 8 = 8` 贯通**（所有现有 64 位调用方缺省 `8`，零破坏）：
   - `check_file.ts`：`FrontendOptions` / `runFrontendCore` / `frontendRun` / `frontendRunAll` 增加可选 `targetPtrBytes?: 4 | 8`；新增导出 `prepareCheckedCoreProgram(entryFile, files, opts)` 返回 `{ frontend, pkg, cores, entryFiles, errors }`（由 `jenny_cli.ts` 统一执行前端解析/包加载/检查并 `installNameTable(cores)`，再将纯 `CoreModuleFile[]` 传入 `backend/c99/`）；
   - `sema/check.ts`：`checkModule` / `checkModuleReport` 增加可选末参 `targetPtrBytes: 4 | 8 = 8`，透传至 `checkDeclRulesWithIndex`；
   - `verify/decl_check.ts` & `decl_check/context.ts` & `decl_check/decl_index.ts`：透传 `targetPtrBytes` 至 `buildIndex(..., targetPtrBytes)` 写入 `typeQueryContext.targetPtrBytes`；
   - `decl_check/type_utils.ts`：提供无状态纯函数 `intBytesOf(ty, ptrBytes)`、`intRangesOf(ty, ptrBytes)`、`targetAliasOf(name, ptrBytes)`（`ptrBytes === 4` 时 `isize→i32`/`usize→u32`，`INT_BYTES`/`INT_RANGES` 常量本身保持 64 位不动，调用方按 `dc.in.idx.typeQueryContext.targetPtrBytes ?? 8` 查询）；
   - `decl_check/{ctfe,compat,impl_pat,literals,check,bounds,solver}.ts`：将 6 处 `isize`/`usize` 硬编码改为调用上述纯函数（64 位默认下等价于原表达式）。
2. **`compiler/src/backend/lower/mono.ts` 向后兼容扩展**（不改现有返回字段含义，不破坏 `E44`/`E49`）：
   - `MonoFnInst` 追加可选字段 `readonly implDecl?: ImplDecl`、`readonly typeEnv?: ReadonlyMap<string, TypeExpr>`；
   - `MonoVTableInst` 追加可选字段 `readonly concreteType?: TypeExpr`、`readonly implDecl?: ImplDecl | null`；
   - `recordTypeInstance` 对可达 `StructDecl` / `EnumDecl` 若存在用户 `drop(mut self)` 钩子则自动入队单态化（确保 `emit_decl.ts` 产出对应析构函数）；
   - `scanExpr` / `scanStmt` 补全：① 通过 `declKey` 解析跨模块同名函数调用；② 一等函数值引用（`IdentExpr` 指向自由函数）；③ 用户 `@operator` 实例化（`e.inst?.opCall` / `AssignStmt.inst?.opCall`）；④ 多 `impl` 特化按 `e.inst?.call?.implId` 精确选取 `ImplDecl`（不再只取 `[0]`）；⑤ 扫描函数契约（`requires`/`ensures`）、结构体 `invariant`、`FieldDecl.default` 与全局/成员 `ConstDecl.value`；⑥ `recordVTable` 递归纳入 supertraits 方法槽（保持声明序）。

### 2.3 `compiler/src/backend/c99/` 模块划分（共 9 模块，严守 `E43` R7 与 `E37`）

| 模块 | 职责与核心导出 |
| :--- | :--- |
| **`types.ts`** | 公共配置与错误类型：`C99CodegenOptions`、`C99CompileOptions`、`C99BuildResult`、`C99RunResult`、`C99TestOutcome`、`C99UnsupportedError`（携带 `feature`、`phase: "C99-2b" \| "v0.3" \| "v0.4"`、`span`）、`C99CodegenError`（内部失败关闭断言）；严守零模块级可变状态 |
| **`context.ts`** | `C99CodegenCtx` 显式上下文实例：封装 `MonoProgram`、`LayoutRegistry`、`MangleTable`、`LoweredCleanupProgram`、`TypeQueryContext`、`PredIndex`、字符串常量池（`.rodata` 去重表，编译期计算 `P-40` `h32` 非零与 `is_ascii`）、C 代码分层缓冲（`headers` / `typedefs` / `rodata` / `fwdDecls` / `vtables` / `helpers` / `defs` / `entry`）、`#line` 发射器（`emitLineDirective(span)`，仅 Debug 且未关 `--no-line-directives` 时输出）、词法作用域栈（变量 C 名、类型、drop flag 槽、清理帧槽注册）、临时槽计数器与标签生成器 |
| **`emit_decl.ts`** | 顶层与类型定义发射：① 拓扑排序 C `typedef`（重排 `struct`、ZST、`enum` 判别式 + 变体结构 + 联合体、空位优化与带外 `T?`、`T ! E`、`[N]T`、元组、`jn_slice_t`、`jn_vec_t`、`jn_slotbuf_t`、闭包环境结构体）；② `.rodata` 静态字面量池（按 8B 对齐前导 `jn_str_hdr_t { .rc = JN_STR_RC_IMMORTAL, .hash_cache = <P-40 非零 h32> }` + UTF-8 字节串 + `\0`）；③ 递归自动析构函数 `__jn_drop_<type>(T* p)`（严格两阶段：先用户 `drop` 钩子再成员逆序释放；`Vec`/`SlotBuf`/`heap T`/`String`/`AnyError`/含节点 `error`/`heap dyn`/`heap fn` 各自精确释放）；④ 全局/成员 `const`、全部单态化函数/方法/默认方法前向声明与定义；⑤ 6 槽 `jn_vtable_hdr_t` 常量虚表（`type_id`/`drop_fn`/`size`/`align`/`trace_fn=NULL`/`detach_fn=NULL` + 方法槽指针）与 `own self` 消费 thunk（栈上搬出具体值、先释放 `heap` 壳、再调原 `own self` 方法）；⑥ 升序 `static const jn_error_variant_desc_t __jn_error_registry[]` 与节点错误 `drop_payload_fn` / `extract_parent_fn` / `custom_message_fn`；⑦ 自动合成 `Eq` / `Ord` / `Hash`（`P-40` `u32` 全雪崩） / `Default` / `Clone` 实现函数 |
| **`emit_pat.ts`** | 全套 8 类 `Pattern` 匹配与解构引擎（供 `match`、`is`、`val` 解构、`for` 元组解构、`guard is` 共用）：字面量、通配、绑定（只读 / `val` / `own`；借用绑定零拷贝取址或标量副本；`String` 载荷按 `SharedValue` `retain`）、元组、枚举（单元/元组/记录变体，检查 `tag` 与 `u.<var>`）、错误变体（按 64 位 `code` 匹配，`ErrorNode` 解包标量/字符串/`parent`）、可空（按 `CLayoutDesc.niche` 精确判定空位哨兵或 `has_val`）、错误通道 `ok(...)`/`err(...)`（判 `code == 0`）、**结构体记录模式**（支持字段子模式与简写）、`dyn` 向下转型（`d.vtable->type_id == <concrete_type_id>`）与 `match` 守卫 `if` |
| **`emit_expr.ts`** | 全部 29 类 `Expr` 求值引擎（核心模板见 §2.4）：标量算术（有符号/无符号溢出检查、`INT_MIN / -1` 与除零检查、移位位宽检查、`uncheck` 围栏内按规省略算术/越界检查）、比较与短路 `&&`/`||`、`??`、显式转换 `as`/`try_as`、类型查询 `sizeof`/`alignof`/`typeid`、`*p` 与 `own *p` 拆盒、`new heap`、聚合构造（按 `ConstructTxnPlan` 拍平为顺序临时槽 + 64 位多字活跃位掩码 + 中途失败逆序回滚）、`?` 传播与 `catch`、`if`/`match` 带值控制流、`|>`（Core 已降为 `CallExpr`）、6 条调用路径（自由函数/实例方法/关联函数/变体构造/`@operator`/闭包调用与 `dyn` 虚调用）、全部隐式 `Coercion` 链执行（`NumWiden`/`LitWiden`/`NullLift`/`ResultLift`/`ToDyn`/`ToHeapDyn`）、栈闭包与 `heap fn` 装箱闭包生成 |
| **`emit_stmt.ts`** | 全部 17 类 `Stmt`、函数体、契约与清理帧发射：① 函数入口登记 `jn_cleanup_frame_t`（`__jn_cleanup_push` / `__jn_cleanup_pop`）与具名帧结构体 `struct __jn_frame_<fn>`（存放所有需析构局部槽、drop flag 位与活跃掩码），确保可恢复故障拆栈时 `cleanup_fn` 严格按词法 LIFO 释放全部活局部且零泄漏；② `requires`（含 `else` 表达式转错误或违例走 `__jn_contract_fail`）、`old(...)` 入口快照、`ensures`（在任意 `return` 前对 `result` 求值检验）、结构体构造与 `mut` 方法出口 `invariant` 检验；③ 消费 `FnCleanupPlan`：词法 LIFO 析构、跨层 `return`/`break`/`continue`/`raise`/`?` 清理、`drop x` 提前析构与失活位、φ-Join 补析构、三步覆写协议（含 `=` 与 `op=` 分流）；④ `while` / `for`（区间、数组、切片、`mut []T`、`Vec`、`String`/`str`/`literal` UTF-8 码点解码、`.enumerate()`、元组解构、`own` 消费迭代，支持带标签 `:outer`） |
| **`emit_builtin.ts`** | 全部同步内建类型/方法/自由函数 C99 发射（对照 `builtins.gen.ts` 全表）：① 整数 `wrapping_*`/`saturating_*`/`checked_*`/位计数/循环移位/`abs`/`to_*_bytes`/`from_*_bytes`/`swap_bytes`/`to_string`；② 浮点 `is_nan`/`is_infinite`/`is_finite`/`total_cmp`/`to_bits`/`from_bits`/字节序/全部数学函数（对接 `<math.h>` `-lm`）/`to_string`；③ `char` `from_u32`/`len_utf8`/`encode_utf8`/`is_ascii*`/`to_string`；④ `String`/`str`/`literal` 全部 24/18/14 方法（直连 `rt_core.h` `__jn_str_*`/`__jn_lit_*`/`__jn_utf8_*`）；⑤ `[]T`/`mut []T`/`[N]T` 构造/切片/越界检/`swap`/`split_at_mut`/`get`/`get_opt`；⑥ `Vec<T>` 全部 21 方法与 `SlotBuf<T>` 全部 9 方法（3P 单块堆布局 `[items, occupied]`）+ `SlotPut<T>`；⑦ `Range`/`RangeInclusive`、`T?.take()`、`ErrorValue`/`AnyError` 合成方法、`FaultCode.name()`、`dyn_type_id(d)`、`assert`/`print`/`println` |
| **`driver.ts`** | 原生编译驱动、静态库缓存与四层诊断支撑：① 自动探测 `clang`/`gcc`（支持 `--cc`/`JENNY_CC`），校验默认 `-std=c11 -Wall -Wextra -Werror=implicit-function-declaration`（`--release` 加 `-O2`，Linux 链接 `-lm`）；② 32/64 位切换：`--target-bits=32` 在 Linux 注入 `-m32`、Windows Clang 注入 `--target=i686-pc-windows-msvc`，透传 `--target=<triple>`；③ `.jenny-cache/rt/<cfg_hash>/libjenny_rt.a` 缓存（哈希涵盖 `jenny_build_cfg.h`、targetBits/triple、release/debug、sanitize、编译器版本字符串与 `runtime/c99/*.{h,c}` 内容；支持 `llvm-ar`/`ar` 归档与原子写）；④ 透传 `--dump-lower`、`--emit-c[=<dir>]`、`--no-line-directives`、`--rt-audit=alloc`、`--gc-audit=stress`、`--golden-events`、`--sanitize=asan,ubsan[,lsan]`（自动映射 `asan→address`、`ubsan→undefined`、`lsan→leak` 并加 `-fno-omit-frame-pointer -g`） |
| **`index.ts`** | `C99-2a` 唯一对外门面：`generateC99Program(input, opts)`、`dumpLowerSummary(input, opts)`、`buildC99Binary(input, opts)`、`runC99Binary(input, opts)`、`testC99Program(input, opts)` |

### 2.4 核心 C99 代码生成模板（防 UB 与防泄漏硬约束）

1. **表达式临时槽与求值序模板**：
   - 每个带副作用、可能失败（`?`/故障）或需析构的子表达式，先按从左到右求值序落入具名临时变量 `T __tN = ...;`（语句块级声明），绝不把两项副作用塞进同一 C 表达式参数列表（规避 C99 未指定实参求值序）；
   - 右值传给 `const T*`（`by_const_ptr`）形参时，统一先落具名临时槽 `T __arg_tmpN = <expr>;` 再传 `&__arg_tmpN`，调用结束后立即按该临时槽的 `DropActionKind` 释放（`M0.2.3` 计划 §5.1 #4）。
2. **控制流值通道模板（`if` / `match` / `catch` / `??` / 带值块）**：
   - 为非 `void`、非 `never` 控制流表达式预声明结果槽 `T __cfN;`（配标志 `bool __cfN_init = false;` 若需清理）；各分支尾表达式求值写入 `__cfN = <val>;`（若是局部绑定移出，先将源绑定 drop flag 置 `0` 再赋值），再执行本分支词法作用域 LIFO 析构；
   - 仅 `void` / `never` 分支不写结果槽。
3. **安全算术与移位模板（零 C99 有符号溢出 / 移位 UB）**：
   - 全部整数算术以静态内联辅助函数封装（按位宽 `i8/i16/i32/i64/u8/u16/u32/u64` 生成）：
     - 有符号加/减/乘：先转对应无符号宽度运算或用显式上下界判定（32/64 位通用，不依赖平台扩展），溢出即调 `__jn_panic_arith(JN_FAULT_INTEGER_OVERFLOW, "...", site)`；
     - 除/取余：先检 `b == 0` 报 `JN_FAULT_DIVIDE_BY_ZERO`，有符号再检 `a == MIN && b == -1` 报 `JN_FAULT_INTEGER_OVERFLOW`；
     - 一元取负：有符号先检 `a == MIN` 报 `JN_FAULT_INTEGER_OVERFLOW`；
     - 移位：先检 `rhs < 0 || rhs >= BIT_WIDTH` 报 `JN_FAULT_INTEGER_OVERFLOW`；有符号左移在无符号域按位左移后转回（杜绝 C99 有符号左移负数/溢位 UB）；
     - `uncheck(...)` 围栏内按规范语义走无溢检路径（仍用无符号域截断杜绝 C99 UB！）；
     - 浮点转整型 `as` / `try_as`：先检 `isnan`/`isinf` 与目标整型范围（规避 C99 浮点转整型越界 UB）。
4. **函数清理帧 `jn_cleanup_frame_t` 模板**：
   - 对含任何 `dropAction !== "none"` 局部或拥有形参的函数，生成帧结构 `typedef struct { T1 b1; uint8_t b1_alive; ... } __jn_fr_<fn>;` 与静态回调 `static void __jn_fr_<fn>_cleanup(void* raw)`（按作用域深到浅、声明逆序检查 `*_alive` 并调对应 `__jn_drop_*`，同时清 `*_alive = 0` 防重复释放）；
   - 函数入口初始化 `fr = {0}` + `jn_cleanup_frame_t __jn_cf = { NULL, __jn_fr_<fn>_cleanup, &fr }; __jn_cleanup_push(&__jn_cf);`；
   - 正常出口 / `return` / `?` / `raise` 在跨层清理并准备好返回值（`return x` 先搬出并置 `x_alive = 0`）后调用 `__jn_cleanup_pop(&__jn_cf);` 再 `return __ret;`；
   - 故障（`__jn_fault_recoverable`）触发时，`rt_core.c` 自动沿 `cleanup_top` 逆序调用各帧 `cleanup_fn` 回收全部活资源，**用户函数体零 `setjmp`**。
5. **聚合构造事务回滚模板（`ConstructTxnPlan`）**：
   - 当 `ConstructTxnPlan` 非空时，将各字段/位置初始化项按 `slots` 顺序（书写序先求值、省略默认按声明序）写入具名临时槽（存入函数清理帧或局部事务结构，受 `uint64_t __txn_mask[maskWords]` 保护，第 `i` 项成功后置位 `1ULL << (i % 64)`）；
   - 若第 `j` 步遇 `?` / `raise` 退出，按 `rollbackOnStepFail[j]` 逆序析构 `0..j-1` 已初始化槽并清掩码；若第 `j` 步遇故障，清理帧回调检查 `__txn_mask` 自动逆序释放；全部槽成功后将值组装进目标结构体并清零 `__txn_mask`（所有权转移完成）。
6. **`dyn` 6 槽虚表与 `own self` 消费 thunk 模板**：
   - 每个 `MonoVTableInst` 生成派生虚表结构 `typedef struct { jn_vtable_hdr_t hdr; <method fn ptrs...> } __jn_vt_<Trait>_t;` 与 `static const __jn_vt_<Trait>_t <mangledName> = { .hdr = { type_id, drop_fn, size, align, NULL, NULL }, .m0 = <thunk_or_fn>, ... };`；
   - `self` / `mut self` 虚方法统一接收 `void* __self_raw`（由包装 thunk 转回 `const Concrete*` 或 `Concrete*` 或按 `CParamAbi` 传值转发）；
   - `own self` 消费 thunk（`heap dyn`）：接收 `void* __heap_ptr`，先按值读出 `Concrete __val = *(Concrete*)__heap_ptr;`（ZST 跳过读），立即 `__jn_free(__heap_ptr, cSize, align)` 释放堆壳，再按值传入原 `own self` 方法（若方法内发故障或正常返回，原堆壳不泄漏、不二次释放）。
7. **闭包环境模板（栈闭包 `jn_fn_stack_t` 与装箱闭包 `jn_fn_heap_t`）**：
   - 为每个 `ClosureExpr` 生成独立环境结构体 `typedef struct { ... } __jn_env_<id>;`（按捕获列表：`mut` 捕获存 `T*`，只读借用捕获存 `const T*` 或 `by_value`，`own`/`copy` 捕获按值存 `T`）和顶层 C 静态函数 `static <Ret> __jn_clo_<id>(void* __raw_env, <params...>)`；
   - 栈闭包直接构造局部 `__jn_env_<id>` 并打包 `(jn_fn_stack_t){ &__env, (void*)__jn_clo_<id> }`；
   - `new heap fn[...]` 分配 `__jn_alloc(sizeof(__jn_env_<id>), _Alignof(__jn_env_<id>))` 拷贝环境并生成 `__jn_env_<id>_drop(void* p)`（逆序析构全部 `own` 捕获字段后 `__jn_free`），打包 `(jn_fn_heap_t){ __env_ptr, (void*)__jn_clo_<id>, __jn_env_<id>_drop }`；无捕获函数名作值时 `env = NULL`、`drop_fn = NULL`。
8. **CLI 参数解析与入口驱动模板（`jenny_cli.ts`）**：
   - `jenny build <file> [-o <out>] [--cc <path>] [--target-bits=32|64] [--target=<triple>] [--release] [--gc-policy=<...>] [--dump-lower] [--emit-c[=<dir>]] [--no-line-directives] [--rt-audit=alloc] [--gc-audit=stress] [--golden-events] [--sanitize=<list>]`；
   - `jenny run <file>` 保留默认 `--backend=js` 行为 100% 不变；当传 `--backend=c99` 时走 C99 编译驱动，支持 `--fn <name>`、`--all`、默认运行 `main()`（若无 `main()` 则运行测试块）、透传上述全部 C99 选项与 `--json`；
   - `jenny test <file>` 新增子命令，默认 `--backend=js`（复用现有蓝图测试执行），`--backend=c99` 走 C99 原生测试驱动：生成单一外层测试主函数，逐条以 `__jn_test_trap_begin(&env)` + `setjmp(env)` 包裹每个 `BlueprintTestBlock` 与 `BlueprintAssert`，支持 `=> <expected>`、`=> err(E[.V])`、可恢复故障隔离报告与 `JENNY_RT_AUDIT_ALLOC=1` 零泄漏硬断言（任一用例失败/故障/泄漏即非零退出）。

---

## 3. 明确不做什么

- 不改现行语言规范卷（`R01`–`R17`）与四大真值源（不运行或改动 `grammar`/`diag`/`attr`/`builtin` 真值源）；
- 不实现四类高级存储域代码生成（`new stack`、`BumpArena`/`arena`、`handle(own)`/`handle`/`borrow`/`rcheck`、`gc` 族）与多模块 `.jni → .h` 增量防火墙（全部留待 `C99-2b`，本单遇之显式 `C99UnsupportedError` 失败关闭）；
- 不修改 `compiler/src/backend/js/gen.ts`（不顺修 `D79`/`D138`，留待 `C99-2b`）；
- 不新增 `E50` `c99_diff.ts` 全量黄金差分工具与 L2 基准回填（留待 `C99-3`）；
- 不修改 `runtime/c99/` 已验收纯 C 运行时源码；
- 不修改全局 `docs/tests/fuzz_seeds.json`（编排期新 fuzz 种子登记到本批次专属 `docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/fuzz_seeds.json`）。

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 边界类别 | 触发条件 | 失败关闭动作（严禁静默滑过） |
| :-: | :--- | :--- | :--- |
| **FC-1** | `TypeExpr`（10 类全覆盖）— 高级存储域与延迟类型 | `TypeRef.ctor ∈ {"stack","arena","handle","borrow","gc","shared","raw"}` 或 `TypeName` 为 `BumpArena` / 延迟宿主（`Fiber`/`Channel`/`LocalChannel`） | 抛出 `C99UnsupportedError("DOMAIN_DEFERRED_TO_C99_2B", ...)`，CLI 返回退出码 1 |
| **FC-2** | `TypeExpr` — 未单态化泛型/未解析类型 | `TypeName` 命中未绑定泛型形参、`TypeConstArg` 无法求值或裸 `TypeDyn` 落入独立值布局位 | 委托 `lower/layout.ts` / `lower/mono.ts` 抛出 `LowerUnsupportedError` → 包装为结构化错误非零退出 |
| **FC-3** | `Coercion`（8 类全覆盖） | ① `ToHeapDyn` 内层为 `gc`；② `RcheckGuard`；③ `HeapUnbox`（非法漏检）；④ 未知 `Coercion.kind` | ①② 抛 `C99UnsupportedError`（`C99-2b`）；③④ 抛 `C99CodegenError`（TS 穷尽 `never` 检查） |
| **FC-4** | `Expr`（29 类全覆盖）— 延迟与高级域表达式 | ① `NewExpr.head.ctor !== "heap"`（含 `stack`/`arena`/`handle`/`gc`/`shared`/`borrow`/`raw`）；② `AwaitExpr`；③ `SpinExpr`；④ `ErrorExpr`；⑤ `e.ext !== undefined`（未装载外部/`import c`） | ①②③⑤ 抛 `C99UnsupportedError`；④ 抛 `C99CodegenError`；`switch (e.kind)` 末端 `const _ex: never = e` 静态穷尽 |
| **FC-5** | `Stmt`（17 类全覆盖）与 `LValueSeg`（4 类全覆盖） | ① `RcheckStmt`；② `YieldStmt`；③ `AssignStmt` 含 `PlaceCall`（`get_mut()?` 属 Arena/Handle）；④ 未知 `Stmt.kind` 或 `LValueSeg.kind` | ①③ 抛 `C99UnsupportedError`（`C99-2b`）；② 抛 `C99UnsupportedError`（`v0.3`）；④ TS `never` 静态穷尽 |
| **FC-6** | `Pattern`（8 类全覆盖） | `PatternVariant` 找不到宿主结构/枚举/错误声明、或 `dyn` 向下转型目标无对应 `MonoVTableInst`、或未知 `Pattern.kind` | 抛 `C99CodegenError`（绝不生成恒 `true`/恒 `false` 占位）；`switch (p.kind)` 静态穷尽 |
| **FC-7** | `TopDecl`（15 类全覆盖）与函数修饰 | ① `ImportCDecl`；② `SpinFnDecl`；③ `FnDecl` 带 `isAsync`/`isIter`/`variadic !== null`/`@export_c`；④ `StaticDecl` 带 `@tls` 或含非常量/高级域初值；⑤ `DelegateClause` | 一律抛 `C99UnsupportedError`（明确标明阶段），绝不静默忽略声明 |
| **FC-8** | 内建方法与自由函数分派（`emit_builtin.ts`） | 未在 `emit_builtin.ts` 登记的宿主/方法名、或 `Arena`/`Handle`/`GC` 专属内建方法 | 抛 `C99UnsupportedError`（明确列出 `host.method`），绝不发射未定义 C 符号 |
| **FC-9** | 算术与移位 UB 防线（计划 §5.1 #3） | 有符号 `+`/`-`/`*`/`/`/`%`/一元 `-` 溢出、`INT_MIN / -1`、除零、移位 `rhs < 0 \|\| rhs >= width`、浮点转整型 `NaN`/越界 | 全部先检再算，违例走 `__jn_panic_arith`（`INTEGER_OVERFLOW`/`DIVIDE_BY_ZERO`）；`uncheck` 内仍用无符号运算杜绝 C99 UB |
| **FC-10** | ZST 与零长度拷贝防线（计划 §5.1 #2） | 独立 ZST、零长数组/切片拷贝、`Vec`/`SlotBuf` 零元素搬移 | 独立 ZST 统一 `uint8_t _zst`；动态拷贝全走 `JN_SAFE_MEMCPY`/`JN_SAFE_MEMMOVE`；`size == 0` 跳过拷贝并由 `__jn_alloc(0, align)` 返回非空对齐哨兵 |
| **FC-11** | 右值传 `const T*` 与部分构造回滚防线（计划 §5.1 #4/#5） | 右值实参落入 `by_const_ptr`；聚合构造中途子项含 `?`/故障 | 强制具象化具名临时槽再取 `&__tmp`；构造事务落位掩码 + 清理帧回调，中途失败按 `rollbackOnStepFail` 逆序清理 |
| **FC-12** | `setjmp` 隔离与 `JENNY_RT_AUDIT_ALLOC` 防线（计划 §5.1 #6） | 用户函数体代码生成；测试驱动与 `--rt-audit=alloc` 退出点 | 用户 Jenny 函数体 0 处 `setjmp`（仅测试外层壳单层调用 `__jn_test_trap_begin` + `setjmp`）；`JENNY_RT_AUDIT_ALLOC=1` 域退出若 `__jn_audit_live_allocs() > 0` 必须打印 `__jn_audit_dump_leaks()` 并返回非零退出码 |
| **FC-13** | 架构守卫与 CLI 参数防线 | ① `backend/c99/**` 导入方向与模块级可变状态；② 非法 `--backend`/`--target-bits`/`--sanitize`/`--cc` 或未知 `--*` 选项；③ 未找到 C 编译器或 `ar`/`llvm-ar` | ① 由 `E43` R7 与 `E37` 机械拦截；② CLI 立即报错返回退出码 1（不静默回退）；③ `driver.ts` 抛出明确工具链缺失错误返回退出码 1 |
| **FC-14** | `D398` 跨包同名异源布局防回归锁 | 撤回 `sema/type_id.ts` `layoutInstKey` 的 `namedInstKey` 修复（退回 `t.path.join(".")`） | `E49` `T08`（结构体与枚举双用例 + 真 C `_Static_assert`）必变红 |

---

## 5. 探针维度与验证规划

### 5.1 `compiler/tests/c99/core_tests.ts` 验证矩阵（独立可跑 + 纳入 `E49` `T09`）

1. **前置零诊断硬规**：全部正例夹具在送入 C99 生成前内置 `checkFile` / `frontendRunAll` 零诊断前置断言（验收 SOP §5 #5）；所有原生运行均开启 `JENNY_RT_AUDIT_ALLOC=1` 硬断言 `live_allocs == 0`，并与 `jrt` 运行结果 / 故障名 100% 对拍一致。
2. **核心同步语言特性覆盖维度**：
   - 标量算术（有符号/无符号溢出、`INT_MIN / -1`、除零、移位越界故障；`wrapping_*`/`saturating_*`/`checked_*`、`uncheck` 围栏、位计数/字节序、浮点 `total_cmp`/`to_bits`/数学方法、`char` UTF-8 编解码与 `is_ascii_whitespace` vs `str.trim` `0x0B` 差异）；
   - `String` / `str` / `literal` 全套同步方法 + `P-40` `u32` 哈希（含 `"a"`/`"q"` 低 4 位雪崩、空串非零、整数/结构体/枚举/可空/元组/切片逐位与 `jrt` 对拍一致）；
   - `[]T` / `mut []T` / `[N]T` 切片、子切片、`swap`/`split_at_mut`、越界故障；`Vec<T>` 全套方法与扩容/缩容/析构；`SlotBuf<T>` + `SlotPut<T>`（`new`/`put`/`take`/`set`/`swap_slots`/`clear`/`is_occupied`/下标与越界）；
   - `heap T`（`new heap`、`*p`、`own *p` 拆盒、多层嵌套与析构零泄漏）；
   - `struct`（重排、ZST、默认值）、`enum`（单元/元组/记录变体）、`T?`（空位优化 `heap?`/`String?`/`bool?`/`char?`/`enum?` 与带外标签 `i64?`/`Zst?`）；
   - 全 8 类模式匹配（含**结构体记录模式**、`match` 守卫、`is`、`val` 解构、嵌套元组/枚举/可空/错误）；
   - 控制流（`if`/`else` 带值、`while`、`for` 区间/数组/切片/`Vec`/`String` 码点/`.enumerate()`/元组/`own`、带标签 `break`/`continue`、`|>` 管道、`??`）；
   - 三层错误通道（`T ! E`、`T ! (E1 | E2)`、`T!`、`ok`/`err`/`?`/`catch`/`raise`、`ErrorNode` `String` + `parent` 链迭代析构与 `.format()`/`.message()`、`AnyError` 向上转型与匹配）；
   - 契约（`requires`/`ensures`/`old(...)`/`invariant` 通过与违例 `CONTRACT_VIOLATION` + `RT-12a` JSON）；
   - 清理事务（LIFO 析构顺序、`drop x`/`own` 失活、φ-Join 补析构、三步覆写、构造中途 `?` 与故障按位掩码逆序清理已初始化成员且 `live_allocs == 0`）；
   - 泛型单态化 + 受控常量泛型 `<T, const N>` + 类型集 `<T: i32 | i64>` + 不相交特化 + 关联类型/关联常量 + Trait 默认方法 + 自动合成 `Eq`/`Ord`/`Hash`/`Default`/`Clone` + `sizeof`/`alignof`/`typeid`；
   - `dyn` / `mut dyn` / `heap dyn` 6 槽虚表、`own self` 消费 thunk、`is Concrete(b)` 向下转型与 `dyn_type_id`；栈闭包（借用/`mut`/`own` 捕获）与 `heap fn` 装箱闭包（含逃逸返回与析构释放）。
3. **真实 CLI、32/64 位、消毒器、缓存与失败关闭实测**：
   - `node src/jenny.ts build`、`run --backend=c99`（含 `--fn` / `--all`）、`test --backend=c99`（含 `=>` / `=> err(...)` / `test "..."` / 故障隔离）、`test --backend=js`、`run` 默认 `--backend=js` 不变；
   - 四层诊断：`--dump-lower`、`--emit-c=<dir>`（校验 `#line` 回指 `.jn` 行号）、`--no-line-directives`（0 条 `#line`）、`--rt-audit=alloc`、`--sanitize=address,undefined`（Linux 0 报错）；
   - 真 32 位：`--target-bits=32` 原生编链运行，断言 `sizeof<isize>() == 4`、`sizeof<String>() == 8`、`sizeof<Vec<i64>>() == 12`、`isize.BITS == 32` 且 `val x: isize = some_i64` 在 32 位检查报 `E0345`；
   - 静态库缓存：连续二次编译同一配置断言 `.jenny-cache/rt/<cfg_hash>/libjenny_rt.a` 缓存命中（mtime 不变，未重复调 `cc` 编译运行时）；
   - 失败关闭反例：`new stack`、`BumpArena`/`arena`、`handle(own)`/`rcheck`、`gc`、`import c` 均经 CLI 返回非零退出码并输出清晰的 `C99UnsupportedError` 诊断。

### 5.2 撤回变异自证计划（编码期在 `/tmp` 副本执行，至少 4 刀）

- **M1**：撤回有符号算术溢出检查（改裸 C `+`）→ `core_tests.ts` 溢出故障或 UBSan 变红；
- **M2**：撤回构造中途 `?` 失败时的部分已初始化逆序清理 → `core_tests.ts` `live_allocs == 0` 或析构顺序断言变红；
- **M3**：撤回 `P-40` 字符串/合成 `Hash` 终混（或 `dyn` 向下转型 `type_id` 校验）→ `core_tests.ts` 与 `jrt` 对拍断言变红；
- **M4**：撤回 `sema/type_id.ts` `layoutInstKey` 的 `D398` 唯一名修复（改回 `t.path.join(".")`）→ `E49` `T08` 回归锁变红。

### 5.3 新种子 Fuzz 规划（Prompt §4b & 交接单 §5 #3）

- 因 `--target-bits=32|64` 贯通触及 `compiler/src/sema/check.ts` 与 `compiler/src/verify/decl_check/`，编码期将新建本批次专属登记表 `docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/fuzz_seeds.json`（号段 `[423328000, 423329000)`，已与全局 `docs/tests/fuzz_seeds.json` 去重确认未用），顺序分配 **`423328000`**（`phase: "IMPLEMENTING"`），实跑 `cd compiler && node tools/fuzz.ts --n 3000 --seed 423328000 --show 0`（严禁改动全局 `docs/tests/fuzz_seeds.json`）。

---

## 6. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

> 说明：64 位默认下 `targetPtrBytes` 仍为 `8`，`decl_check` 对全仓语料行为逐比特等价；`D398` 修复已在基线 `develop`（`b22ab8e5`），本单仅补回归锁；`src/backend/c99/**` 不参与 `jenny check`。因此 `impact_scan` 预期变化为 `0`。

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **`jenny test` 断言形态与故障隔离口径**：依据现行规范 [`R05 §2.1`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) 与 [`R14`](../../design/specs/reference/14_grammar_reference.md)（`rd_parser.ts:362`），蓝图测试文法仅含 `<expr> => <expected>`、`<expr> => err(E[.V])` 与 `test "<desc>" { ... }`，不含 `=> fault(...)` 产生式，且本单交接单 §4 明确不改规范与四大真值源。因此 `jenny test --backend=c99` 原生支持上述三种现行文法，并对测试运行期触发的可恢复故障经外层单层 `__jn_test_trap_begin` + `setjmp` 隔离捕获并结构化报告 `fault(<FaultCode>)`（非零退出、与 `jrt` `TestOutcome.kind === "fault"` 同口径，供 `core_tests.ts` 精确断言故障名），不擅自扩充文法。请核对线确认此工程口径。
2. **`--target-bits=32|64` 前端全链路贯通策略**：依据 `R02 §1`、`P-01 v2.2 §2`、`M0.2.3` 计划 §5.3 与交接单 §3.3，将 `targetPtrBytes: 4 | 8 = 8` 存入既有 `dc.in.idx.typeQueryContext.targetPtrBytes`（不新增 `DeclCheckInputs` 叶字段，保持 28 ≤ 32）并驱动 `decl_check` 6 处 `isize`/`usize` 目标别名与字宽常量查询；默认 64 位逐比特等价（`impact_scan` 0 变化），编码期按交接单 §5 #3 在批次 `fuzz_seeds.json` 分配种子 `423328000` 跑 3000 样本验证。请核对线确认。
3. **`lower/mono.ts` 向后兼容最小扩展**：依据交接单 §2 #2（允许在 `lower/*.ts` 做保持向后兼容的最小扩展而不建平行算法），在 `lower/mono.ts` 补齐 §2.2 所列 5 处元数据（`MonoFnInst.{implDecl,typeEnv}`、`MonoVTableInst.{concreteType,implDecl}`、`drop` 钩子自动入队、跨模块 `declKey`/函数值/`@operator`/`implId`/契约/默认值/常量扫描、supertraits 方法槽），严守 `E43`/`E44`/`E49` 既有契约。请核对线确认。
4. **`SlotBuf<T>` 3P 单块堆布局与 `E49` 串行接入**：① `SlotBuf<T>` 沿用 `lower/layout.ts` 已冻结的 3P `jn_slotbuf_t`，堆上单次分配连续 `[T items[cap], uint8_t occupied[cap]]`（零额外堆块与未初始化读）；② `D398` 回归锁作为 `T08`、`core_tests.ts` 作为 `T09` 串行纳入 `E49`（`core_tests.ts` 同时支持独立执行），保留 `E50` 给 `C99-3` `c99_diff.ts`。请核对线确认。
5. **`libjenny_rt.a` 缓存策略与 `C99-2a` 运行时裁剪范围**：按交接单 §3.3 与 `P12-Q3` 在 `.jenny-cache/rt/<cfg_hash>/` 缓存 `jenny_build_cfg.h` 与 `libjenny_rt.a`（`llvm-ar`/`ar` 归档，哈希涵盖配置头、目标字长/triple、优化/消毒器档位、编译器版本与 `runtime/c99/*.{h,c}` 内容）；`C99-2a` 仅编译链接 `rt_core.c` + `rt_golden.c`（四类高级域已在 `C99-2a` 失败关闭，对应裁剪宏为 `0`）。请核对线确认。

---

## 需留意事项（告知）

1. 交接单 §3.3 提及“`jenny test` 支持 `=> err(...)` / `=> fault(...)` 断言”，经第 0 步核对（确认项 1）与现行文法 `R14` / `rd_parser.ts:362` 核实，现行文法仅支持 `<expr> => <expected>`、`<expr> => err(E[.V])` 与 `test "<desc>" { ... }`，不含 `=> fault(...)` 产生式。本单严守铁律 1 不臆造新语法，测试运行期可恢复故障统一通过单层 `__jn_test_trap_begin` + `setjmp` 捕获并结构化报告 `fault(<FaultCode>)`（与 `jrt` `TestOutcome.kind === "fault"` 同口径）。
2. `compiler/src/verify/decl_check/operators.ts` 虽导入了 `INT_RANGES` 但全文件实际未使用（0 处引用），已核实 32 位下无影响；其余 32 位触点（含核对补充点名的 `synth.ts:755`、`core/types.ts:83`、`verify/borrow_cfg/types.ts:1408`、`ctfe.ts` `wrapConstInt`/`evalBuiltinConst` 等）已全部贯通 `targetPtrBytes: 4 | 8 = 8`，无任何模块级可变状态，且 64 位默认行为逐比特不变（`impact_scan` 0 变化）。
3. 本单改动了 `check_file.ts` 与 `jenny_cli.ts`（属 `E16X_FULL_TRIGGERS`），已额外实跑 `spec_corpus.ts --cross-check`（3193 条 × 5 遍 + CLI 16 条，0 差异）与本批次新种子 `423328000` 差分模糊（3000 样本，健全性缺陷 `0 / 0`）。
4. `patch_census` 显示 `R=243(+1)`（来自 `compiler/src/verify/decl_check/type_utils.ts` 注释行引用规范条款号），非轮次补丁标记；本单全部改动均为根本解决，无新增临时措施（`T*`）。

---

## 实施记录（2026-12-07 `agy-code`，🔎 自检通过，待独立验收）

### 1. 做了什么（全部为根本解决，零临时措施）

1. **核心同步 C99 代码生成器（`compiler/src/backend/c99/`，9 模块）**：
   - `types.ts`：结构化错误 `C99UnsupportedError` / `C99CodegenError` 与构建/运行/测试契约类型；
   - `context.ts`：`C99CodegenCtx`（零模块级可变状态）、`P-40` 编译期 UTF-8 串哈希、`checkTypeSupported` 失败关闭、错误变体元数据表、帧槽分配器、`--dump-lower` 渲染；
   - `emit_decl.ts`：零 UB C11 标量/算术/移位/UTF-8 运行期内联原语、拓扑排序 typedef 发射、`.rodata` 静态串池、递归两阶段 `ensureDropFn`（含 `drop(own self)` 钩子与 `Vec`/`SlotBuf`/`SlotPut`/`heap`/`heap dyn`/`heap fn`）、逐位对齐 `jrt` 的 `P-40` `ensureHashFn` 与 `Eq`/`Ord`/`Clone`/`Default` 合成、16B 错误节点/回调与升序 `__jn_error_registry`、6 槽 `jn_vtable_hdr_t` 与 `own self` 消费 thunk；
   - `emit_pat.ts`：全部 8 类 `Pattern` 匹配、错误载荷解包、结构体记录解构与 `dyn` 向下转型（`is Concrete(v)`）；
   - `emit_builtin.ts`：全部同步内建自由函数/静态方法/实例方法（整数/浮点/`bool`/`char`/`String`/`str`/`literal`/`[]T`/`mut []T`/`[N]T`/`Vec<T>`/`SlotBuf<T>` 单块 `[items, occupied]`/`Range`/`RangeInclusive`/`T?`/`ErrorValue`/`ChainedError`/`FaultCode`），严格对齐 `library/builtin/*.jni` 真值源（`StrError`、`CastError`、`BoundsError`、`(start, len)` 切片协议、`isize` 位计数返回）；
   - `emit_expr.ts`：全部 29 类 `Expr`、8 类 `Coercion`（`HeapUnbox`/`RcheckGuard`/`gc ToHeapDyn` 失败关闭）、6 类调用路径、恒开零 UB 整数溢出/除零检查、`&&` 左侧 `IsTestExpr` 作用域延续、临时帧槽零泄漏托管、`ConstructTxnPlan` 部分构造 `?` 回滚、栈/堆闭包与 `new heap` / `*p` / `own *p`；
   - `emit_stmt.ts`：全部 17 类 `Stmt`、`jn_cleanup_frame_t` 同步清理帧与统一占位符 `/*__JN_CLEANUP_POP__*/`（确保早退路径绝不漏 pop）、3 步覆盖赋值、`uncheck(seq)` 围栏免检下标（严格依 `R04 §5.3` 不豁免整数溢出）、`requires`/`requires ... else`/`ensures`/`old(...)`/结构体 `invariant` 契约、`main`/`fn`/`all_fns`/`.jni jenny_test` 入口生成；
   - `driver.ts` / `index.ts`：`clang`/`gcc` 与 `llvm-ar`/`ar` 探测、`-std=c11 -Wall -Wextra -Werror=implicit-function-declaration`、`-m32`/`--target`、`--sanitize=address,undefined[,leak]`、`.jenny-cache/rt/<cfg_hash>/libjenny_rt.a` 原子缓存（仅编 `rt_core.c` + `rt_golden.c`，哈希涵盖 `jenny_build_cfg.h`、位宽/triple、release、sanitize、cc 版本与全部 `runtime/c99` 源码）、4 层诊断与 `runC99BlueprintTests`。
2. **`--target-bits=32|64` 全管线贯通**（对应核对补充确认项 2）：
   - `core/types.ts`（`coreNameEq`/`coreTypeEq`/`matchCorePattern`）；
   - `verify/decl_check/{type_utils,impl_pat,decl_index,context,compat,ctfe,literals,bounds,synth,check,solver,post_inst,call_sig}.ts` 与 `verify/decl_check.ts`；
   - `verify/borrow_cfg/{ir,types,build}.ts`（含 `normScalarName`）；
   - `sema/check.ts`、`check_file.ts`（新增 `prepareCheckedCoreProgram`）、`jenny_cli.ts`。
3. **`lower/mono.ts` 向后兼容最小扩展**（确认项 3）：
   - 新增可选元数据 `MonoFnInst.{implDecl,typeEnv}`、`MonoVTableInst.{concreteType,implDecl}`、`drop` 钩子入队、经 `sema/bound_alias.ts:collectUserTraitSupertraits` 展开超 trait 方法槽（过 `E40`）、避免 `.jni` 无体桩覆盖 `.jn` 实现；`E49` `T01–T07` 断言 0 修改。
4. **CLI 贯通（`compiler/src/jenny_cli.ts`）**：
   - 新增 `jenny build`、`jenny run --backend=c99`、`jenny test`（默认 `--backend=c99`，支持 `--backend=js`）、`--target-bits=32|64`（含 `jenny check`）、4 层诊断选项与未知选项失败关闭；默认 `jenny run`（`--backend=js`）100% 保持原样。
5. **`D398` 回归锁与端到端回归套件**：
   - `compiler/tests/lower/c99_abi_lower_tests.ts`：新增 `T08`（跨包同名异源 `struct`/`enum` 布局 + 64/32 位真 C11 `_Static_assert` + 32 位前端正反例）与 `T09`（串行接入 `core_tests.ts`，留空 `E50`）；
   - `compiler/tests/c99/core_tests.ts`（独立可运行）：11 大项 `C01–C11`，全部正例前置 `jenny check` 0 错，覆盖 `jrt` 差分、`P-40` 哈希逐位对拍、`JENNY_RT_AUDIT_ALLOC=1` `live_allocs == 0`、真实 CLI、真 32 位 `-m32`、Linux `--sanitize=address,undefined`、缓存二次命中 mtime 不变及四类高级域失败关闭。

### 2. 提交清单（工作分支 `orch/T-20261207-c99-2a-codegen-core`）

- `10cab17f`：第 0 步设计卡
- `94a92e66`：C99-2a 核心同步代码生成器、32 位全管线贯通、CLI 贯通、`D398` 回归锁（`T08`）、`core_tests.ts`（`T09`）与批次 `fuzz_seeds.json`（种子 `423328000`）
- `b4bf8461`：经 `sema/bound_alias.ts` 唯一入口读取 trait supertraits（过 `E40` 常驻守卫）

### 3. 提交态实测结果（全部为 `b4bf8461` 实测数字）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 主控自检门禁 | `node tools/orchestrator.ts verify` | **✅ 通过（453.3s）**：`preflight` 通过、`regress` **49 / 49**、`regress --catalog` 一致、`impact_scan` **0 预测外变化**、`patch_census` `S=78 F=29 T=5 R=243(+1) W=121 K=47 G=12` |
| TypeScript 类型检查 | `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit` | **0 错误**（E19） |
| E40 约束展开守卫 | `cd compiler && node tools/bound_entry_guard.ts` | 扫描 79 文件，**0 处未登记绕过** |
| E43 导入方向守卫 | `cd compiler && node tools/lower_import_guard.ts --self-test` | 扫描 40 文件，**0 违规**；自检 **37/37** + self-test **27/27** |
| E37 全局状态守卫 | `cd compiler && node tools/state_guard.ts` | `src` 16/16 一致、`runtime` 0/0，**0 违规** |
| E49 耗时对比 | `cd compiler && time node tests/lower/c99_abi_lower_tests.ts` | 接入前（7/7）：**3.943s**；加 T08（8/8）：**1.721s**；接入 T09（9/9）：**8.246s**（含真 64/32 位 Clang + ASan/UBSan + CLI + jrt 对拍） |
| C99-2a 端到端套件 | `cd compiler && node tests/c99/core_tests.ts` | **11 / 11 通过（0 失败，5.937s）**，全部 `live_allocs == 0`，真 32 位 `-m32` PASS，Linux ASan+UBSan 零告警 |
| 敏感入口交叉核验 | `cd compiler && node tools/spec_corpus.ts --cross-check` | **3193 条 × 5 遍 + CLI 16 条，差异 0**（87.9s） |
| 批次新种子差分模糊 | `cd compiler && node tools/fuzz.ts --n 3000 --seed 423328000 --show 0` | 变异体 2027（跳过 973）、236798 步；接受 290（干净 217、未验证 73），**健全性缺陷 `0（内存）/ 0（类型）`**，审计缺陷 **0**，不可达变多 **0** |

### 4. 撤回变异自证（均在 `/tmp` 隔离导出副本运行并已清理）

- **M1**（撤回 64 位有符号 `+` 溢出检查）：`core_tests.ts` 翻红 → `FAIL C01_scalars_arith_overflow_float_char_cast`（10/11）。
- **M2**（撤回 `emitPropagateExpr` 中 `?` 失败时的 `emitScopeExitDrops` 回滚）：`core_tests.ts` 翻红 → `FAIL C04_vec_slotbuf_heap_drop_and_construct_rollback`（10/11）。
- **M3**（撤回 `ensureHashFn` 结构体派生 `P-40` `__jn_hash_mix32` 混洗，改裸异或）：`core_tests.ts` 翻红 → `FAIL C02_strings_utf8_and_p40_hash_jrt_parity`（`hash_struct` `C99=1740664755 vs jrt=1548833812`，10/11）。
- **M4**（撤回 `type_id.ts:namedInstKey` 的 `D398` 跨包唯一名修复，截断 `~` 后缀还原短名）：`E49` 翻红 → `FAIL T08 D398 回归锁`（`D398 结构体：主包 Node 必须为 24B/a8，绝非误判递归得 16B`）。

### 5. 没做 / 交接给后续任务

- 四类高级存储域代码生成（`new stack`、`BumpArena`/`arena`、`handle`/`rcheck`、双模式 `gc`）与多模块 `.jni → .h` 增量防火墙留给 `C99-2b`（本单全部失败关闭）；
- `E50` 全量 `c99_diff.ts` 与 L2 原生性能基准留给 `C99-3`；
- `docs/ledger/compiler.md` 中 `D398` 已更新为 `已修，待独立验收`，待独立验收通过后正式关闭。

---

## 返工 1 记录（2026-12-07 `agy-code`，🔎 自检通过，待独立验收）

针对独立验收报告 `docs/tests/2026-12-07_c99_2a_codegen_core_acceptance.md` 全部 12 项问题（F1–F12）与第 13 项探针回归整合，逐项完成根因定位与根本修复（零临时补丁、零复发、零修一破一）：

### 1. F1–F12 根因与根本修复清单（全部为根本解决）

| 编号 | 根因 | 根本修复（涉及文件） |
| :--- | :--- | :--- |
| **F1** | `emitUnaryExpr` 对 `-128`/`-32768`/`-2147483648`/`-9223372036854775808` 先发射正字面量截断再运行有符号取负溢检；同时 `emitIrrefutablePatternBind` 的 `PatternWildcard` 直接 `return` 丢弃了纯表达式（如 `val _ = -a`）的求值副作用 | `emit_expr.ts` 对非括号包裹的负整数/负浮点字面量直接常量折叠并经 `emit_pat.ts:formatCIntConst` 输出 `INT8_MIN`/`INT16_MIN`/`INT32_MIN`/`INT64_MIN`；`emit_pat.ts` `PatternWildcard` 对非 void 发射 `(void)(valExpr);` |
| **F2（🔴 健全性）** | 栈闭包 `fn[own x]`（及可析构 `copy` 捕获）的环境结构体声明在普通 C 栈局部，未挂入 `jn_cleanup_frame_t`，导致作用域退出/未使用/早退/故障拆栈时 `own` 捕获泄漏 | `context.ts` 扩展 `FrameSlotRecord.customDropFn` 与 `allocCustomFrameSlot`；`emit_expr.ts` 为含需析构捕获的栈闭包生成 `__jn_sclenv_drop_<id>` 并以 `isTemp=false` 托管进当前词法作用域清理帧；`emit_stmt.ts` 4 处清理出口统一支持 `customDropFn`（正常调用/未使用/早退/故障拆栈均 `live_allocs == 0`） |
| **F3** | `mono.ts` 对静态关联函数调用（`Cnt.new()`、`W.make(42)`）因 `recvTy == null` 把 `selfType` 设为 `null`，导致 `emit_expr.ts:tryFindMonoMethod` 过滤 `f.selfType !== null` 匹配失败并回落至实例路径把类型名当值求值 | `mono.ts` 按 `ownerKey + subImplArgs` 为静态关联函数构造具体 `effectiveSelfTy`；`emit_expr.ts` 路径 2b 对 `implArgs` 做 `substType` 后按具体 `hostTy` 精确查表，同时 `tryFindMonoMethod` 兼容 `ownerTypeKey` 并收紧 `dictArgs` 比较；统一改用 `unameOfKey` 查 `declKey` |
| **F4** | `mono.ts` 用 `e.inst?.call?.implArgs ?? fallback`，在 JS 中空数组 `[] ?? fallback` 求值为 `[]`，导致 `impl<T> W<T>` / `impl<T> Trait for W<T>` 的 `implEnv` 恒为空；`emitIdentExpr` 未从 `activeFn.typeEnv` 求值 `TypeConstArg`（`const N`）；`emitBinaryExpr` 未代换类型集泛型 `e.inst.binop`（`"T"`） | `mono.ts` 新增 `unifyTypePattern` / `bindImplTypeParams` / `pickMatchingImpl`，在固有方法、trait impl、不相交特化、虚表方法槽与 `drop` 钩子 5 处统一结构合一绑定 impl 泛型/常量形参；`emit_expr.ts` 支持 `const N` 求值与类型集 `binop` 代换 |
| **F5** | `emit_pat.ts:emitPatternTestAndBind` 未处理内建无载荷枚举 `Ordering` 与 `FaultCode` | `context.ts` 共享导出 `FAULT_CODE_MAP`；`emit_pat.ts` 补齐 `Ordering`（`0/1/2`）与 `FaultCode`（`JN_FAULT_*`）模式匹配 |
| **F6** | `emit_expr.ts:emitIndexExpr` 字符串范围切片在函数体作用域内声明了固定名 `__slen`/`__sasc`/`__k`，同函数二次切片触发 C 变量重定义 | 改为 `ctx.nextTmp("__slen_" / "__sasc_" / "__sk_")` 并审计全后端其余 `ctx.emitLine` 确认无其他同级裸变量重名 |
| **F7** | `NullExpr` 已在 `emitExprRaw` 按 `exprFinalTypeOf` 生成目标 `T?` 的 null 值，随后 `applyCoercions` 的 `NullLift` 对其二次装箱，导致 `nullable_tagged`（如 `i64?`）生成非法嵌套结构体 | `emit_expr.ts` 在 `NullLift` 中当 `cur.ty.kind === "TypeNullable"` 时直接跳过，补 `NullExpr` 对 `expectedTy` 的兜底与 `emitTupleExpr`/`emitArrayLitExpr` 的 `coerceValIfNullableExpected` 保护 |
| **F8** | `emit_builtin.ts:ensureVecHelperPrefix` 无条件调用 `ensureCloneFn(elemTy)` 发射 `_extend_slice`，导致 `Vec<heap fn>` / `Vec<heap dyn>` 触发非 Clone 元素的非法指针解引用代码生成 | `emit_builtin.ts` 将 `_extend_slice` 拆为惰性 `ensureVecExtendSliceFn`（仅调用 `extend_from_slice` 时按需发射）；`emit_decl.ts:ensureCloneFn` 对 `heap fn` / `heap dyn` 显式抛 `C99CodegenError("CLONE_NON_CLONE_TYPE")` 失败关闭 |
| **F9** | `jenny_cli.ts` 仅捕获 `C99UnsupportedError`/`C99CodegenError`，漏捕 `LowerUnsupportedError` 导致打印原始 Node 栈；裸 `TypeDyn` 局部绑定调用 `lowerLayout(TypeDyn)` 抛错 | `jenny_cli.ts` 在 `cmdBuild`/`cmdRunC99`/`cmdTest` 全部捕获 `LowerUnsupportedError` 输出结构化错误并返回退出码 1；`emit_pat.ts:bindPatternLocal` 对裸 `TypeDyn` 直接走 `jn_dyn_t` 绑定；结合 F8 同步修复 `for d in Vec<heap dyn Shape>` |
| **F10** | `emit_decl.ts:__jn_str_to_string_f64` 原用 `snprintf("%.15g")`，在 `0.1+0.2`、`1.0e21`、`1.1f32`、`0.000001`、`NaN`/`Infinity`/`-0.0` 上与 `jrt`（ECMAScript `Number::toString` 最短往返）不一致 | `emit_decl.ts` 用纯便携 ISO C11 实现精确 ECMAScript `Number::toString` 最短往返格式化（`NaN`/`Infinity`/`-Infinity`/`-0.0 -> "0"`、`[1e-6, 1e21)` 定点与科学记数阈值、`f32` 按 `(double)` 扩展对齐 `jrt`）；`emit_stmt.ts:emitPrintValueLines` 同步改调该函数 |
| **F11** | `emit_stmt.ts:emitAllFnsEntry` 未给 `--backend=c99 --all` 逐函数套 `__jn_test_trap_begin` + `setjmp`，首个故障直接中止进程 | 为 `emitAllFnsEntry` 逐函数包裹 `__jn_test_trap_begin` + `setjmp`，故障打印 `fault(<CODE>)` 后继续执行剩余函数，末尾输出 `SUMMARY pass=N fail=M total=K` 与活块审计，任一故障返回退出码 1；同步补记 `jenny_cli.ts` `USAGE` 说明 |
| **F12** | `emit_expr.ts:emitCheckedBinaryOp` 内联重复实现了算术检查，而 `emit_decl.ts` 的 `__jn_div_*`/`__jn_rem_*` 成为未调用死代码，且 `core_tests.ts` 缺少 `MIN / -1` 与 `MIN % -1` 断言 | 将 `emit_expr.ts` 全部有符号/无符号 `+ - * / % << >>` 与一元 `-` 统一收口委派至 `emit_decl.ts` 预置内联原语（单一真值源，同时用零 UB 掩码化简 `__jn_shr_*`）；在 `core_tests.ts` `C01` 补齐 `i32`/`i64` `MIN / -1`、`MIN % -1` 与 `i8` `MIN` 一元 `-a` 故障断言并增补 `C12` 全返工套件 |

### 2. 返工提交清单

- `041c5a6c`：`[agy-code] fix(c99): 修复 C99-2a 独立验收全部 F1-F12 项并补齐回归锁`（10 文件，仅触及 `backend/c99/`、`backend/lower/mono.ts`、`jenny_cli.ts`、`tests/c99/`、`tests/lower/`，未触及 `sema/`、`verify/`、`runtime/c99/` 或任何规范真值源）

### 3. 提交态实测结果（全部为 `041c5a6c` 实测数字）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 主控自检门禁 | `node tools/orchestrator.ts verify` | **✅ 通过（455.2s，已由主控入账）**：`preflight` 通过、`regress` **49 / 49**、`regress --catalog` 一致、`impact_scan` **0 预测外变化**、`patch_census` `S=78 F=29 T=5 R=243(+1) W=121 K=47 G=12` |
| 敏感入口交叉核验 | `cd compiler && node tools/spec_corpus.ts --cross-check` | **3193 条 × 5 遍 + CLI 壳抽检 16 条，差异 0**（93.5s） |
| TypeScript + 三守卫 | `tsc --noEmit` + `E40` + `E43 --self-test` + `E37` | **0 错误 / 0 违规**（`E40` 79 文件 0 绕过、`E43` 37/37 + 27/27、`E37` 16/16 + 0/0） |
| C99-2a 端到端套件 | `cd compiler && node tests/c99/core_tests.ts` | **12 / 12 通过（0 失败，7.057s）**，全部 `live_allocs == 0` |
| E49 ABI 降级全套件 | `cd compiler && node tests/lower/c99_abi_lower_tests.ts` | **9 / 9 通过（0 失败，T09=12 项全绿）** |
| 独立验收留出探针全量对拍 | `harness/diff.sh` 逐文件复跑 `local/h01..h12`（含 32 位与 ASan/UBSan） | `h01`(23 fns)、`h02`(26 fns)、`h05`(5 fns)、`h06`(6 fns)、`h09`(13 fns)、`h11`(4 fns, 64 位与 32 位双档)、`h12`(5 fns) 均 **100% IDENTICAL + `live_allocs=0`**；`h03` 除 jrt 不支持的 `p_closure_own`（C99 跑出 `40` 且 `live_allocs=0`）外 14/14 IDENTICAL；`h04` 除 jrt 不支持的 `p_closure_own_plain`/`p_closure_own_unused`（C99 跑出 `8`/`3` 且 `live_allocs=0`）外 3/3 IDENTICAL；`h08` 32 位 6/6 通过；`--all` 跑 `h01` 逐函数隔离 23 项（`pass=13 fail=10 total=23`，`live_allocs=0`，`exit=1`）；ASan+UBSan 跑 `p_closure_own_plain`/`p_closure_own_unused`/`p_dyn_vec`/`p_heap_fn_vec` 全零告警 |
| 撤回变异 **MB**（`/tmp` 隔离副本） | 撤回 `emit_decl.ts` 有符号 `div`/`rem` 的 `a == MIN && b == -1` 检查 | **`core_tests.ts` 精准翻红**（`FAIL C01_scalars_arith_overflow_float_char_cast`，`MB_MUTATION_EXIT=1`） |

---

## 返工 2 记录（2026-12-07 `agy-code`，用户决策 Q1 = A，🔎 自检通过，待独立验收）

按用户决策单 `docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/decisions/T-20261207-c99-2a-codegen-core_Q1.md`（选 A）根本修复健全性缺陷 **R1**（`bool?` 空值哨兵 2 写入 C11 `_Bool` 导致 clang `-O2` 静默算错与 UBSan 报错），并补齐 `--release` 与 UBSan 回归锁：

### 1. 做了什么（根本解决，零临时补丁）

1. **`compiler/src/backend/lower/layout.ts`**：对 `TypeNullable` 且 `niche === "bool_2"`（1 字节 / 对齐 1 / 空位哨兵 `2`），将 C 承载类型 `cTypeName` 改为 `uint8_t`（合法值 `0=false`、`1=true`、`2=null`），保持 `nullableInnerCType = "bool"` 与 1B/a1 物理布局不变，从类型层面根除 C11 `_Bool` 写入/读取 `2` 的 UB。
2. **`compiler/src/backend/c99/emit_decl.ts`**：
   - 删除 UB 辅助函数 `__jn_bool_null`；
   - `emitNullableIsSomeExpr` / `emitNullableNullExpr` / `emitNullableUnwrapExpr` / `emitNullableWrapExpr` 对 `bool_2` 全部改为无指针强转的 `uint8_t` ↔ `bool` 显式转换（`((uint8_t)v) != 2u`、`((uint8_t)2u)`、`((uint8_t)v) != 0u`、`((uint8_t)(b ? 1u : 0u))`）；
   - `ensureHashFn` / `ensureEqFn` / `ensureCloneFn` 对 `TypeNullable` + `bool_2` 显式经局部 `bool` 转换后再调用内层 `bool` 辅助（避免 `const uint8_t*` 传给 `const bool*` 指针类型不兼容）。
3. **`compiler/tests/c99/core_tests.ts` 与 `compiler/tests/lower/c99_abi_lower_tests.ts`**：
   - 新增 **`C13_bool_nullable_niche_release_and_ubsan_clean`**，覆盖 `bool?` 局部、元组 `(i64, bool?)`、`Vec<bool?>`、`bool?.hash()`、结构体多空位字段、`bool?.take()`、`??` 空合并与 `==`/`!=` 比较，并在同一用例内执行 **jrt 7/7 对拍 + `--release`（clang `-O2`）运行 + Linux `--sanitize=address,undefined`（ASan+UBSan）零告警校验 + `live_allocs == 0`**，同时断言 C 源码不再包含 `__jn_bool_null`；
   - `T09` 标签同步更新为 `13 项全绿`。

### 2. 提交清单

- `9c5921c1`：`[agy-code] fix(c99): 修复 bool? 空位 C 承载类型 UB（R1）并补齐 --release 与 UBSan 回归锁`（4 文件：`lower/layout.ts`、`c99/emit_decl.ts`、`tests/c99/core_tests.ts`、`tests/lower/c99_abi_lower_tests.ts`，未触及 `sema/`、`verify/`、`jenny_cli.ts`、`runtime/c99/` 或任何规范真值源）

### 3. 提交态实测结果（全部为 `9c5921c1` 实测数字）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 主控自检门禁 | `node tools/orchestrator.ts verify` | **✅ 通过（458.9s，已由主控入账）**：`preflight` 通过、`regress` **49 / 49**、`regress --catalog` 一致、`impact_scan` **0 预测外变化**、`patch_census` `S=78 F=29 T=5 R=243(+1) W=121 K=47 G=12` |
| TypeScript + 三守卫 | `tsc --noEmit` + `E40` + `E43 --self-test` + `E37` | **0 错误 / 0 违规**（`E40` 79 文件 0 绕过、`E43` 37/37 + 27/27、`E37` 16/16 + 0/0） |
| C99-2a 端到端套件 | `cd compiler && node tests/c99/core_tests.ts` | **13 / 13 通过（0 失败，9.111s）**，含 `C13` `--release` 与 ASan+UBSan 全绿且 `live_allocs == 0` |
| E49 ABI 降级全套件 | `cd compiler && node tests/lower/c99_abi_lower_tests.ts` | **9 / 9 通过（0 失败，T09=13 项全绿）** |
| 复核留出探针双档复跑 | `h15_boolopt`、`h17_niche`、`h18_gm`、`h13_rework`、`h16_bomain` 在 `--release`（clang `-O2`）与 `--sanitize=undefined` 下分别运行 | 全部 30 个函数在 `--release` 与 `--sanitize=undefined` 下输出完全一致且零 Sanitizer 告警、`live_allocs == 0`（`p_boolopt_local=10`、`p_boolopt_tuple=7`、`p_boolopt_vec=12`、`p_boolopt_hash=4294967295`、`p_struct_niche_fields=111`、`p_boolopt_take=11`、`p_nullable_mix=614`、`h16_bomain exit=0`） |

---

## 流程摩擦

无
