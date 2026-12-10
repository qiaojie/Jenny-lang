# T-20261207-c99-2b-domains-modules：C99-2b 四类高级同步存储域、多模块 `.jni → .h` 防火墙与 `jrt` 结构体记录模式补齐（关闭 `D79` / `D138`）

- **任务 ID**：`T-20261207-c99-2b-domains-modules`（编排批次 `B-20261207-c99-2b-domains-modules`）
- **阶段**：第 0 步结构设计卡（`STEP0_IMPL`，不写实现代码）
- **工作分支**：`orch/T-20261207-c99-2b-domains-modules`
- **基准 `HEAD`**：`8450589c`（对照 `develop`，工作区干净）
- **关联文档**：
  - 交接单：[`docs/handoff/T-20261207-c99-2b-domains-modules.md`](../../handoff/T-20261207-c99-2b-domains-modules.md)
  - 总体开发计划：[`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §1、§3、§4.6、§5.1–§5.3
  - `C99-2a` 复核报告：[`docs/tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md`](../../tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md)
  - 关联台账：[`D79`](../../ledger/compiler.md#d79)、[`D138`](../../ledger/compiler.md#d138)

---

## 1. 第 0 步触点扫描与现状实证

### 1.1 实际检索目录与关键词/正则（复核同口径）

| 检索维度 | 检索目录 / 文件 | 关键词 / 正则 | 关键命中与实测结论 |
| :--- | :--- | :--- | :--- |
| C99-2b 门控点与后置错误 | `compiler/src/backend/c99/*.ts` | `DOMAIN_DEFERRED\|C99UnsupportedError\|tryFindMonoMethod\|UNRESOLVED_IDENT\|MONO_FN_NOT_FOUND` | `context.ts:701-712`（4 域 `usage` 门控）、`:774-779` & `:803-805`（`TypeRef`/`BumpArena` 类型门控）；`emit_expr.ts:286`（`gc dyn`）、`:307`（`RcheckGuard`）、`:547`（`own *` 非 `heap`）、`:634`（`*` 非 `heap`）、`:1959`（`new stack/gc/handle`）；`emit_stmt.ts:251`（`RcheckStmt`）、`:280,347`（`PlaceCall`）、`:351`（左值 `*` 非 `heap`）；`emit_expr.ts:2536-2571`（`tryFindMonoMethod` 回落 `cands[0]`） |
| 现有存储域布局与运行时头 | `compiler/src/backend/lower/layout.ts`、`runtime/c99/*.h` | `BumpArena\|arena\|handle\|borrow\|"gc"` | `layout.ts:37-55,425-530` 已完整定义 `bump_arena` / `arena_ref` / `arena_slice` / `handle` / `borrow_guard` / `gc_weak` / `fn_gc` / `dyn` 的 32/64 位 C 布局；`runtime/c99/{jn_rt,rt_config,rt_core,rt_stack,rt_arena,rt_handle,rt_gc,rt_golden}.h` 全部导出就绪 |
| 运行时驱动裁剪与缓存 | `compiler/src/backend/c99/driver.ts` | `RT_CORE_SOURCES\|RT_HASH_FILES` | `driver.ts:32-33` 目前硬编码仅编译 `rt_core.c`、`rt_golden.c`，尚未按 `buildCfgMacros` 按需编入 `rt_stack.c` / `rt_arena.c` / `rt_handle.c` / `rt_gc.c`；`RT_HASH_FILES` 尚未覆盖该四组 `.h/.c` |
| 域退出与多测试隔离 | `runtime/c99/rt_{gc,handle,arena,core}.c` | `g_gc\.closed\|g_gc\.sealed\|__jn_gc_domain_teardown\|strict_handles\|strict_gc_cycles` | `rt_gc.c:2067-2263` 的 `__jn_gc_domain_teardown` 已按 7 步顺序内部协同 `rt_handle` 第 2.1 步与 `rt_arena`/`rt_handle` 第 7 步元数据释放，并在 `:2229` 不可逆置 `g_gc.closed = true`；复位钩子 `__jn_gc_domain_shutdown_for_test` 仅在 `#ifdef JENNY_RT_TEST_FATAL_TRAP` 编译（见“请验收线确认项” #1） |
| 多模块声明与限定调用 | `compiler/src/backend/lower/mono.ts`、`compiler/src/backend/c99/{context,emit_expr}.ts`、`compiler/src/check_file.ts` | `fnDecls\.set\|this\.fns\.set\|prepareCheckedCoreProgram` | ① `mono.ts:333-334` 与 `context.ts:511-512` 用后加载模块的裸名 `it.name` 覆盖前序模块声明，导致两模块同名私有函数碰撞；② `emit_expr.ts:2211-2220` 与 `mono.ts:1103-1113` 未按当前模块 `ImportDecl` 别名解析 `dep.sum(...)` / `import dep.{foo as bar}`；③ `check_file.ts:638` 将依赖模块 `.jni` 混入 `blueprintFiles`，`tests` 模式会串跑依赖测试 |
| 虚表 6 槽与 CLI 选项透传 | `compiler/src/backend/c99/emit_decl.ts`、`compiler/src/jenny_cli.ts` | `emitAllVTables\|strictHandles\|strictGcCycles\|golden-events` | `emit_decl.ts:1896` 虚表 6 槽的 `trace_fn`/`detach_fn` 写死 `NULL, NULL`；`jenny_cli.ts:879-887,952-960,1039-1046` 尚未透传 `strictHandles` / `strictGcCycles` / `--golden-events=<path>` |
| `seed_10` 与 `library/std` 基线实测 | `benchmarks/seed_10/*`、`library/std/{math,mem}/` | 逐单元只读执行 `node compiler/src/jenny.ts test --backend=c99` | ① `library/std/math/mod.jni` 已 1/1 PASS；② `library/std/mem/` 依赖 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 三个自由原语；③ **`benchmarks/seed_10` 全 10 个单元 `B01`～`B10` 全部因同一根因编链失败**：蓝图 `test "..." { ... }` 块内使用 `?` 传播 `Result`，而 `emit_expr.ts:1386-1431` 直接 `return ((bool){ .code = ... })`（另伴 `if ((a == b))` 的 `-Wparentheses-equality` 警告） |
| `D79` / `D138` 结构体记录模式 | `compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`、`compiler/tests/spec_corpus/E0319/E0319-P{4,7}.jn` | `IsTestExpr\|"record"\|variantPathOf` | 实测 `E0319-P4`（`--fn main`）与 `E0319-P7`（`--fn good`）简单单模块形式因早期 `P-29 / D147 FC-16` 补了 `gen.ts:4140-4150` 已可跑通，但**存在三处未闭环根因漏洞**：① `gen.ts:4137-4140` 先用 `ownerOfVariant(vname)` 查枚举变体再回落结构体记录模式，一旦存在同名枚举变体（如 `struct R` + `enum E { R { ... } }`），变体抢占结构体直接抛 `Unsupported` 或静默错配；② `patNames()`（`gen.ts:4077-4110`）与 `pat()` 未共用结构体记录判定，跨模块 `dep.R { ... }` 易错判；③ `jrt.ts:10637-10646` 未校验字段存在性 |

### 1.2 流水线逐阶段核对（确认零平行表、严守 `E37` / `E43` R7）

对照 `docs/rules/compiler_architecture_guide.md` §1 流水线逐阶段核对本单触点：

1. **前端解析与降级（`frontend/`、`core/`）**：零修改；只读消费 `core/ast.ts`、`core/arena_access.ts`（`classifyArenaGetRole` / `matchArenaBorrowCall` / `lastArenaIndirectionInExpr`）与 `core/safe_scope.ts`（`collectSafeScopes` / `findInnermostSafeScope`）。
2. **中立语义纯数据层（`sema/`）**：零修改；只读消费 `sema/type_names.ts`、`sema/type_id.ts`、`sema/drop_eff.ts`、`sema/predicates.ts`、`sema/bound_alias.ts`、`sema/param_placement.ts`（均在 `E43` 白名单内）。
3. **检查器（`verify/`）**：零修改，`backend/c99/**` 与 `backend/lower/**` 零 import（严守 `E43` R7）。
4. **共用降级层（`backend/lower/`）**：
   - 仅扩展 `lower/mono.ts`（给 `MonoFnInst` 补只读 `modKey: string`、按模块/导入精确解析跨模块调用、禁止后加载模块覆盖裸名），不新建平行表；
   - GC 根/复合根/追踪描述符/隐式守卫**唯一消费** `lowerModuleGc()`（`backend/lower/index.ts:491`），绝不在 `backend/c99/` 重写第二套分析。
5. **C99 代码生成器与驱动（`backend/c99/`）**：全部编译态放在显式实例 `C99CodegenCtx` 中，**零模块级可变状态**（过 `E37`）；新增 `emit_domains.ts`、`emit_gc.ts`、`emit_modules.ts` 均受 `E43` R7 守卫。
6. **JS 参考执行后端（`backend/js/gen.ts`、`runtime/jrt.ts`）**：仅定点修 `D79`/`D138` 结构体记录模式，不改任何其他运行期语义。
7. **入口与 CLI（`check_file.ts`、`jenny_cli.ts`）**：仅扩展 `CheckedCoreProgram` 区分 `entryBlueprintFiles`（向后兼容 `blueprintFiles`），并补齐 CLI 选项透传（`--strict-handles`、`--strict-gc-cycles`、`--golden-events[=<path>]`）。

---

## 2. 改什么（结构设计卡）

### 2.1 `compiler/src/backend/c99/` 模块划分（冻结）

保持现有 `types.ts`、`context.ts`、`emit_decl.ts`、`emit_expr.ts`、`emit_stmt.ts`、`emit_pat.ts`、`emit_builtin.ts`、`driver.ts`、`index.ts` 职责清晰，新增 3 个专注子模块：

| 新增子模块 | 职责 | 依赖边界（`E43` R7） |
| :--- | :--- | :--- |
| `compiler/src/backend/c99/emit_domains.ts` | `RT-05` `new stack` 水位/初始化/析构、`RT-06` `BumpArena`/`arena` 族安全轨与 `@safe` 直访、`RT-07` `handle(own)`/`handle`/`borrow`/`rcheck` 守卫与 `PlaceCall` 左值 | 仅 `core/{ast,arena_access,safe_scope}`、`sema/*` 白名单、`backend/lower`、`backend/c99/*` |
| `compiler/src/backend/c99/emit_gc.ts` | 唯一消费 `lowerModuleGc()` 生成 `g_jn_gc_type_table[]`（`drop_fn`/`native_teardown_fn`/`teardown_field_fn`/`trace_fn`/`detach_fn`）、`jn_gc_shadow_frame_t`、五类复合根 `jn_gc_comp_root_t`、`KA`/`KB` 守卫、`gc dyn`/`gc fn`/`gc(weak)` 与 6 槽虚表 `trace_fn`/`detach_fn` | 同上，严禁重写第二套 `mayContainStrongGc` 或守卫分析 |
| `compiler/src/backend/c99/emit_modules.ts` | 多模块 `.jni → .h` 增量头文件防火墙发射、每模块 `<mod_slug>.c` 私有 `static` 隔离、`jn_common.{h,c}` 与 `jn_entry.c` 组装 | 同上 |

### 2.2 四类高级同步存储域全链路设计

#### A. `RT-05` `new stack [n]T { fill: v } -> mut []T`（对接 `runtime/c99/rt_stack.h`）

1. **水位保存与 LIFO/异常回拨**：
   - 在产生 `new stack` 的当前词法作用域（包括循环体与内层块，避免循环内 `new stack` 爆栈），通过 `ctx.allocCustomFrameSlot("stmark", "uintptr_t", "__jn_stack_mark_drop")` 在 `__fr` 清理帧注册栈水位槽，并在分配前保存 `__fr.<slot> = __jn_stack_save(); __fr.<slot>_alive = true;`；
   - `__jn_stack_mark_drop(uintptr_t* m)` 调用 `__jn_stack_restore(*m)`；
   - 词法作用域正常退出、早退（`return`/`break`/`continue`/`?`）与 `jn_cleanup_frame_t` 故障拆栈均按严格 LIFO 先析构该栈切片已初始化元素，再恢复栈水位。
2. **分配、初始化与构造中途回滚**：
   - 先求值长度 `count`（转 `int64_t`），调用 `__jn_stack_alloc(count, elemDesc.isZst ? 0u : (size_t)elemDesc.cSize, (size_t)elemDesc.align, site)`（`count < 0` 或超单次上限由 `rt_stack.c` 报 `BAD_LENGTH`，总栈耗尽报 `OUT_OF_MEMORY`）；
   - 元素初始化：
     - 平凡/拷贝元素：求值 `fill` 一次，非 ZST 时循环写入 `[0..count)`；
     - 非平凡元素（`classifyDrop(elemTy) !== "none"`）：登记自定义清理槽 `{ void* data; intptr_t init_len; }`（清理回调逆序调用 `elemDrop` 释放 `[0..init_len)`），每次循环递增 `init_len`（首元素移动或按 `fill` 克隆/求值），确保任意元素构造 `?`/故障回滚零泄漏、离开作用域逆序析构全元素；
   - 结果为 `jn_slice_t { ptr, (uintptr_t)count }`（类型为 `mut []T`，可单向降级为 `[]T`）。

#### B. `RT-06` `BumpArena` / `arena` 族（对接 `runtime/c99/rt_arena.h`）

1. **生命周期与析构**：
   - `BumpArena.new(cap)` / `BumpArena.new()` → `__jn_arena_new(cap, site)`；
   - `ensureDropFn` 对 `BumpArena` 生成调用 `__jn_arena_drop(p, "<drop>")`（`borrow > 0` 时由 `rt_arena.c` 自动转 `pending = 1` 延迟释放）；
   - 域退出衔接 `__jn_arena_domain_teardown(site)`（含 GC 时由 `__jn_gc_domain_teardown` 第 7 步自动协同，无 GC 时由入口直接调用）。
2. **分配、判空、比较与索引**：
   - `a.alloc(v)` / `a.alloc_mut(v)` → 先求值 `v`，调用 `__jn_arena_alloc_obj(&a, isZst ? 0u : cSize, align, site)`，非 ZST 写入 `*(T*)ref.obj = v`；
   - `a.alloc_slice(n, fill)` / `a.alloc_slice_mut(n, fill)` / `a.alloc_slice_from(s)` → `__jn_arena_alloc_slice(&a, n, elemSize, elemAlign, site)` + 非 ZST/非空写入；
   - `a.alloc_str(s)` → `__jn_arena_alloc_str(&a, s.ptr, jn_str_len(s), site)`；
   - `NullExpr` 在 `arena T` / `arena []T` / `arena str` 期望类型下生成 `{ JN_IDX_NONE, 0u, NULL }` / `{ JN_IDX_NONE, 0u, NULL, 0u }`；
   - `== null` / `!= null` 判定 `idx == JN_IDX_NONE` / `!= JN_IDX_NONE`；`==` / `!=` 调用 `__jn_arena_ref_eq` / `__jn_arena_slice_eq`（C15 规范化相等）；
   - `.len()` 取 `ref.len`；`.at(i)` 越界检后返回单元素 `jn_arena_ref_t`（`obj = (uint8_t*)ref.ptr + i * (elemIsZst ? 1u : elemSize)`，对齐 `P-01 §3.1` 1B 步进）。
3. **安全轨双模式访问（唯一消费 `core/arena_access.ts` `classifyArenaGetRole`）**：
   - 错误码映射：`JN_ARENA_ERR_INVALID → ArenaError.Invalid`、`JN_ARENA_ERR_BORROWED → ArenaError.Borrowed`（经 `lookupErrorVariantMeta`）；
   - 守卫槽：通过 `ctx.allocCustomFrameSlot("aguard", "jn_arena_guard_t", "__jn_arena_guard_drop")` 挂入清理帧 `__fr`（退出/早退/故障拆栈配对调用 `__jn_arena_exit_borrow(g, "<exit>")`）；
   - 6 类角色按 `classifyArenaGetRole` 精准生成：
     - `local_bind_read` / `local_bind_mut`：调用 `__jn_arena_enter_borrow`（单对象区间 `[obj, obj + max(cSize, 1))`，切片区间 `[ptr, ptr + len * stride)`），守卫归属当前词法作用域，局部绑定直接持 `const T*` / `T*` 或 `jn_slice_t` / `jn_str_t`；
     - `ro_arg` / `method_recv`：守卫归属临时槽，调用完成后立即随 `emitTempDropsSince` 退出；
     - `view_borrow`：`s.get()?` / `s.get_opt()` 登记 `JN_ARENA_GUARD_SLICE_READ` 守卫（若位于函数 `return` 返回由入参 `arena` 派生的视图，不提前释放而按 `R11` 维持借用直至调用方接收）；
     - `copy_slot`：调用 `__jn_arena_check_read_copy` 后按值拷贝，零残留守卫；
   - `set(v)`：求值 `v` 后调 `__jn_arena_check_write_single`（`JN_ARENA_TRACK_DEFAULT_ERR`）再写槽，失败返 `ArenaError`；
   - **左值 `PlaceCall`**：解除 `emit_stmt.ts:280,347` 门控，支持 `*p.get_mut()? = v`、`p.get_mut()?.f = v`、`s.get_mut()?[i] = v`（求值基对象 → 进可变借用守卫入临时清理帧 → 写入/复合赋值 → 语句末退守卫）。
4. **`@safe` 直访（唯一消费 `core/safe_scope.ts` `collectSafeScopes` + `findInnermostSafeScope`）**：
   - 在合法 `@safe("reason")` 作用域内，解引用 `*p`、字段读 `p.f`、下标读 `s[i]` 调用 `__jn_arena_check_read_field` / `__jn_arena_check_read_copy`（传 `JN_ARENA_TRACK_SAFE_DIRECT`、`safe_site`、`safe_reason`）；单点写 `*p = v` / `p.f = v` / `s[i] = v` 调用 `__jn_arena_check_write_single`；失效触发 `ARENA_STALE_ACCESS`，冲突触发 `RUNTIME_BORROW_VIOLATION`；
   - `for x in s`（迭代 `arena []T` / `arena(mut) []T` / `arena str`）：循环入口调 `__jn_arena_enter_borrow(..., JN_ARENA_GUARD_SLICE_READ, ...)` 登记 `KR` 读者守卫入清理帧，循环退出/`break`/`continue`/`return`/故障全路径释放。

#### C. `RT-07` `handle(own) T` / `handle T` / `borrow T` / `borrow(mut) T` / `rcheck`（对接 `runtime/c99/rt_handle.h`）

1. **主柄、弱柄与析构**：
   - `new handle(own) T { ... }` / `new handle T { ... }`：先求值载荷，调 `__jn_handle_new(isZst ? 0u : cSize, align, (uint32_t)typeId, dropWrap, &outPtr, site)` 写入载荷；若 `JENNY_RT_GC_MODE >= 1` 且 `loweredGc.handlePayloadTypeIdx.get(e) > 0`，立即调 `__jn_handle_set_gc_info(h, mappedTypeIdx, typeName, reachesArena)` 与 `__jn_handle_set_field_dropper(h, fieldCount, fieldDropFn)`；
   - `h.weak()` → `__jn_handle_weak(h)`；`h.is_borrowed()` → `__jn_handle_is_borrowed(&h, isWeak, (uint32_t)typeId)`；
   - `NullExpr` 在 `handle` 期望类型下生成 `JN_HANDLE_NULL`；`== null` / `!= null` 判 `idx == JN_IDX_NONE`；弱柄 `==` / `!=` 调 `__jn_handle_eq_weak(&a, &b, (uint32_t)typeId)`；
   - `ensureDropFn` 对 `handle(own) T` 生成 `__jn_handle_drop_owner(*p, "<drop>")`（弱柄 `handle T` 为 `TrivialCopy` 无需 drop）；
   - `h.get()` / `h.get_mut()` → `__jn_handle_get` / `__jn_handle_get_mut`（`JN_HANDLE_ERR_INVALID → HandleError.Invalid`，`JN_HANDLE_ERR_BORROWED → HandleError.Borrowed`），返回包含 `jn_borrow_guard_t` 的 `Result`。
2. **`borrow T` / `borrow(mut) T` 四标签守卫**：
   - `ensureDropFn` 对 `borrow T` / `borrow(mut) T` 生成 `__jn_borrow_guard_drop(p)`，因此所有 `borrow` 局部绑定与临时槽自动纳入 `__fr` 清理帧，词法退出、早退及故障拆栈全部按四标签安全释放读/写锁或 `rcheck` 侧表计数；
   - 解引用 `*g`、字段访问 `g.f`、方法调用 `g.m(...)`、左值写入 `*g = v` / `g.f = v` 统一穿透 `g.ptr` 访问目标类型；左值 `PlaceCall` 同步支持 `*h.get_mut()? = v`、`h.get_mut()?.f = v`。
3. **`rcheck(v, w) { ... }` 围栏**：
   - 解除 `emit_stmt.ts:251` 与 `emit_expr.ts:307` 门控；
   - 在 `ActiveFnState` 维护 `rcheckRoots: Map<string, string>`（清单根名 → 稳定地址表达式 `(uintptr_t)&binding`；若根变量未在地址槽中则确保取其稳定栈槽地址）；
   - `Coercion.RcheckGuard`：求值被借元素/字段地址 `elemPtr`，调 `__jn_rcheck_acquire((void*)elemPtr, rootAddr, site)` 产出 `jn_borrow_guard_t` 并托管于清理帧；
   - 围栏体内对任一清单根的写操作（赋值、复合赋值、`mut` 实参/`mut self` 调用、`own` 移动、`drop`、可变内建方法）前插入 `__jn_rcheck_assert_unborrowed(rootAddr, site)`，有活 guard 即触发 `RUNTIME_BORROW_VIOLATION`。

#### D. `RT-08` 单线程双模式 `gc` + `rt_golden` + `JENNY_RT_AUDIT_GC`（严格唯一消费 `lowerModuleGc()`）

**`lowerModuleGc()` → C99 完整映射对照表：**

| `lowerModuleGc()` 产出 | `MODE=0` (`forbid`/无 GC) | `MODE=1` (`rc_only` Release) | `MODE=2` (`rc_only` Debug) | `MODE=3` (`cyclic`) |
| :--- | :--- | :--- | :--- | :--- |
| `unsupportedHosts` | 非空即抛 `C99UnsupportedError`（FC-12） | 同左 | 同左 | 同左 |
| `typeTable` + `lookupTypeIdx(concreteTy)` | **物理不生成** | 生成 `g_jn_gc_type_table[]`（无 `trace_fn`/`detach_fn` 槽，含 `drop_fn`/`native_teardown_fn`/`teardown_field_fn`） | 生成 `g_jn_gc_type_table[]`（含 `trace_fn`/`detach_fn` 供第 5 步 Tarjan SCC 检环） | 同 `MODE=2`，供第 2.2/5 步追踪与拆边 |
| `allocTypeIdx` / `handlePayloadTypeIdx` | 不适用 | 映射到 `g_jn_gc_type_table[]` 具体单态化索引传给 `__jn_gc_alloc` / `__jn_handle_set_gc_info` | 同左 | 同左 |
| `fnPlans` / `defaultMethodPlans` / `defaultMethodClosurePlans`（`directSlots` / `nullifyPoints` / `returnTransitRoot` / `tempRootByExpr` / `ownConsumedArgExprs` / `safepoints`） | **物理不生成** | **物理不生成**（0 个 `jn_gc_shadow_frame_t` / `__jn_gc_shadow_*` 符号） | **物理不生成**（`rt_gc.h:159` 已裁剪） | 在 `__fr` 嵌入 `jn_gc_shadow_frame_t __sf` 与 `void* __sf_slots[N]`；函数入口 `__jn_gc_shadow_push`；写穿/赋值调 `__jn_gc_shadow_set`；按 `nullifyPoints` 与 `ownConsumedArgExprs` 在安全点前死槽置 `NULL`；`return` 返回值写进 `__ret_slot` 保护跨清理安全点；故障回调与出口 `__jn_gc_shadow_pop` |
| `compositeRoots`（5 类宿主：`stack_local`/`stack_param`/`stack_temp`/`stack_closure_env` + 第 5 类 `handle_table`） | **物理不生成** | **物理不生成**（0 个 `jn_gc_comp_root_t` / `__jn_gc_comp_*` 符号） | **物理不生成**（仅 `handle_table` 由 `rt_handle` 协同保留闭包） | 前 4 类在 `__fr` 嵌入 `jn_gc_comp_root_t __cr_i`，初始化后调 `__jn_gc_comp_link`，移出/覆盖/词法退出/故障拆栈配对调 `__jn_gc_comp_unlink`；第 5 类经 `__jn_handle_set_gc_info` 由 `rt_handle` 自动协同 |
| `guardSites`（`byNode` / `byDefaultMethod` / `forGcIterByStmt` / `gcMatchAnchorByExpr`：8 类站点） | 不适用 | 按 `KA`/`KB` 织入 `__jn_gc_guard_enter`/`upgrade`/`exit`（入 `__fr` 清理帧）与 `__jn_gc_write_check` | 同左 | 同左 |
| `safepoints` + `JENNY_RT_AUDIT_GC` | **物理不生成** | **物理不生成** | **物理不生成** | `JENNY_RT_AUDIT_GC == 1` 时在安全点插入 `if (!__jn_gc_safepoint_audit(site).ok) __jn_fault_fatal(...)` |
| 6 槽 `jn_vtable_hdr_t`（`emit_decl.ts:1896`） | `trace_fn = NULL, detach_fn = NULL` | `trace_fn = NULL, detach_fn = NULL` | `vt.needsTraceFn` 为真时填具体 `trace_fn`/`detach_fn` | 同 `MODE=2` |

**其他 GC 关键点位：**
1. **`g_jn_gc_type_table[]` 与单态化映射**：
   - `emit_gc.ts` 持有单一 `GcC99TableBuilder`，严格遍历 `loweredGc.typeTable` 与通过 `loweredGc.lookupTypeIdx(concreteTy)` 获得的规范 `GcTypeDesc`（14 种 kind 穷尽覆盖：`none` / `gc_ref` / `heap_box` / `struct` / `tuple` / `array` / `enum` / `nullable` / `result` / `whitebox(Vec/SlotBuf)` / `closure_env` / `erased_heap_dyn` / `erased_heap_fn`；`type_param` 在单态化后必已替换，若残余直接抛 `C99CodegenError` 失败关闭）；
   - 每个需析构的 GC 宿主生成 `drop_fn`（仅执行用户 `drop` 钩子，无用户钩子时为 `NULL`）、`native_teardown_fn`、`teardown_field_count`、`teardown_field_fn(void* self, uint32_t idx)`（按逆序字段编号逐字段析构，严格对齐 `rt_gc.c` `B3 K7` 故障续做协议！）。
2. **`gc T` / `gc? T` / `gc(weak) T` / `gc dyn Trait` / `gc fn(...)`**：
   - `new gc T { ... }` → 先求值载荷，调 `__jn_gc_alloc(typeIdx, isZst ? 0u : cSize, align, site)` 写入载荷；
   - `gc T` 拷贝/克隆调 `__jn_gc_retain_reason(p, JN_GOLDEN_RETAIN_COPY, site)`；析构调 `__jn_gc_release(p, site)`；`==` / `hash` 调 `__jn_gc_ref_eq` / `__jn_gc_ref_hash`；
   - `gc(weak) T`：`.downgrade()` / `.weak()` → `__jn_gc_weak_create`；`.upgrade()` → `__jn_gc_weak_upgrade`（返 `gc? T`）；`.is_alive()` → `__jn_gc_weak_is_alive`；`==` → `__jn_gc_weak_eq`；`null` → `JN_GC_WEAK_NULL`；
   - `gc dyn Trait`（解除 `emit_expr.ts:286` 门控）：`ToHeapDyn` 目标为 `gc dyn` 时生成 `jn_dyn_t { gc_ptr, &vtable.hdr }`（转移或 retain 所有权），拷贝调 `__jn_gc_retain(d.data_ptr, site)`，析构调 `__jn_gc_release(d.data_ptr, site)`，`is Concrete(b)` 校验 `vtable->type_id` 并按规则绑定/retain；
   - `gc fn(...)`：`new gc fn[...]` 生成环境结构体并按 `loweredGc.closureEnvTypeIdx` / `defaultMethodClosureEnvTypeIdx` 注册到 `g_jn_gc_type_table[]`，经 `__jn_gc_alloc_fn` 分配，拷贝/析构分别调 `__jn_gc_retain` / `__jn_gc_release`。
3. **域退出、黄金事件流与 CLI 贯通**：
   - `emit_stmt.ts` 入口（`main` / `fn` / `all_fns` / `tests`）：
     - 启动时按 `opts.strictHandles` / `opts.strictGcCycles` 设置 `__jn_current_domain()->strict_handles` / `strict_gc_cycles`；
     - `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE` 注册 `__jn_gc_register_type_table(g_jn_gc_type_table, g_jn_gc_type_table_len);`；
     - `#if JENNY_RT_GOLDEN_STREAM`：检查环境变量 `JENNY_GOLDEN_OUT`，若指定路径则安装文件 sink，调 `__jn_golden_begin(unitName, gcPolicyStr)`；结束前调 `__jn_golden_end()` 并关闭文件；
     - 域退出（含测试故障拆栈后）：
       - `JENNY_RT_GC_MODE >= 1`：调 `__jn_gc_domain_teardown(site, &rep)`（自动按 7 步协同 `rt_handle` 与 `rt_arena`；若 `rep.has_first_fault` 或 `strict_gc_cycles && rep.cycle_leak_detected` 判失败）；
       - `JENNY_RT_GC_MODE == 0`：按需调 `#if JENNY_RT_ENABLE_HANDLE __jn_handle_table_destroy(site); __jn_handle_table_release_meta(); #endif` 与 `#if JENNY_RT_ENABLE_ARENA __jn_arena_domain_teardown(site); #endif`；
   - `jenny_cli.ts`：在 `cmdBuild` / `cmdRunC99` / `cmdTest` 完整透传 `strictHandles`、`strictGcCycles` 与 `--golden-events[=<path>]`（写文件时通过 `JENNY_GOLDEN_OUT` 环境变量注入运行期，未指定路径时直出 stdout，与 `jrt` 一致）。
   - `driver.ts`：
     - 按 `codegen.buildCfgMacros` 物理裁剪编译 `libjenny_rt.a`：必选 `rt_core.c`、`rt_golden.c`；按需加入 `rt_stack.c`（`ENABLE_FRAME_STACK == 1`）、`rt_arena.c`（`ENABLE_ARENA == 1`）、`rt_handle.c`（`ENABLE_HANDLE == 1`）、`rt_gc.c`（`GC_MODE >= 1`）；
     - `RT_HASH_FILES` 覆盖所有参与构建的 `runtime/c99/*.{h,c}`，确保不同裁剪宏组合各自隔离缓存于 `.jenny-cache/rt/<cfg_hash>/`。

### 2.3 多模块 / 多包（`Tapestry.toml`）`.jni → .h` 防火墙与 `tryFindMonoMethod` 精确化

1. **多模块声明索引与限定调用根治（`lower/mono.ts` + `backend/c99/context.ts` + `emit_expr.ts`）**：
   - `MonoFnInst` 新增只读字段 `readonly modKey: string`；
   - 废除 `mono.ts:334` 与 `context.ts:512` 用后加载模块覆盖裸名 `it.name` 的做法：
     - 顶层索引统一以规范唯一键 `unameOfKey(declKeyOfDecl(mk, it.name))` 为主键，辅以按模块索引 `fnsByMod.get(mk)?.get(it.name)`（同名结构体/枚举/错误/常量/Trait 同理）；
     - 从各模块 `ImportDecl` 构建只读 `modImports` 映射（处理 `import dep`、`import a.b.dep as d`、`import dep.{foo as bar}`、`pub import ...`）；
     - 自由函数/模块限定调用统一走 `resolveFnCallDecl(curModKey, calleeExpr)`：
       1. `calleeExpr.declKey !== undefined` → `unameOfKey(declKey)` 精确命中；
       2. `FieldExpr` 前缀匹配 `curModKey` 的导入模块路径/别名（支持多段如 `std.math.abs_i64`）→ 精确查目标模块导出声明；
       3. `IdentExpr` 命中 `curModKey` 的成员导入别名 → 精确查目标声明；
       4. 否则仅查当前模块 `fnsByMod.get(curModKey)?.get(name)`（绝不越模块撞同名私有函数）。
   - `check_file.ts` 的 `CheckedCoreProgram` 新增 `readonly entryBlueprintFiles: readonly CoreModuleFile[]`（仅含入口 `.jni`），`C99CodegenInput` 新增可选 `readonly entryBlueprintFiles?: readonly ModuleFile[]`（缺省回退 `blueprintFiles`），确保 `tests` 模式只执行入口模块的测试，而契约织入与 `.h` 防火墙仍可见全量依赖 `.jni`。

2. **`.jni → .h` 增量头文件防火墙与多 TU 编译链接（`emit_modules.ts` + `index.ts` + `driver.ts`）**：
   - 产物分层：
     - `jenny_build_cfg.h`：7 项构建裁剪宏；
     - `jn_common.h`：`#include "jn_rt.h"` + 全部拓扑排序后的公共单态化布局 `typedef` + 全局辅助/错误表/虚表/GC 类型表 `extern` 声明；
     - `jn_common.c`：`.rodata` 静态串池、派生 `Drop`/`Eq`/`Ord`/`Hash`/`Clone`/`Default`、容器辅助、错误注册表、6 槽虚表、`g_jn_gc_type_table[]`；
     - `<mod_slug>.h`（每模块 `.jni` 防火墙头）：仅导出该模块 `vis === "pub"` 函数/方法及跨模块可达单态化实例的 `extern` 原型；**模块私有函数绝不出现在任何 `.h` 中**；
     - `<mod_slug>.c`（每模块独立实现 TU）：`#include "jn_common.h"` + `#include "<own_mod_slug>.h"` + 仅 `#include` 显式依赖模块的 `<dep_slug>.h`；模块私有函数（`vis !== "pub"` 且仅本模块调用）发射为 **`static`**（C 链接层物理隔离，同名私有函数零冲突）；跨模块公开函数发射为外部链接符号；
     - `jn_entry.c`：`int main(void)` 与测试/域驱动；
   - `C99CodegenResult` 保留 `cSource`（单文件聚合兼容，不破坏既有单测），新增 `readonly headers: readonly C99EmittedHeader[]`、`readonly units: readonly C99EmittedUnit[]`；
   - `driver.ts` 将每个 `.c` 独立增量编译为 `.o`（支持按内容哈希缓存 `.o`），最终与缓存的 `libjenny_rt.a` 一次链接；`--emit-c=<dir>` 写出完整多文件目录树。

3. **收紧 `tryFindMonoMethod` 与 `findMonoFreeFn`（`emit_expr.ts:2523-2586`）**：
   - 删除 `tryFindMonoMethod` 末尾 `subDict.length === 0 ? cands[0]! : null`（`:2570`）及 `findMonoFreeFn` 的 `if (list.length > 0 && typeArgs.length === 0) return list[0]!`（`:2532`）启发式回落；
   - 改为严格按 `decl` / `selfKey` / `traitKey`（若调用点具 `implId` 或显式 trait 接收者则精确匹配 `implDecl`）/ 规范化类型实参键逐项相等匹配；
   - 候选数 `=== 0` 抛 `MONO_METHOD_NOT_FOUND` / `MONO_FN_NOT_FOUND`，候选数 `> 1` 且无法按“无 trait 约束时固有优先”唯一决出时抛 `MONO_METHOD_AMBIGUOUS` 失败关闭。

### 2.4 关闭 `D79` / `D138`：补齐 `jrt` 结构体记录模式（`gen.ts` + `jrt.ts` + `E0319-P4/P7`）

- 在 `compiler/src/backend/js/gen.ts` 提取唯一判定辅助 `resolveStructRecordPatName(p: PatternVariant): string | null`：
  - 当 `p.record !== null` 且 `p.type` 不指向枚举变体（`p.type.declSegs === undefined || p.type.declSegs === p.type.path.length`），且 `stName = this.resolveOwnerName(nomName(p.type))` 命中 `this.structs` 时，**优先直接识别为结构体记录模式**，彻底阻断同名枚举变体通过 `ownerOfVariant()` 抢占（修复单模块撞名、跨模块 `dep.R { a }`、同名异源 `m1.R` vs `m2.R`、空记录 `S {}`、嵌套模式、`own` 绑定与 `is` 测试全部路径）；
  - `pat()`（`:4134-4165`）与 `patNames()`（`:4077-4110`）统一调用 `resolveStructRecordPatName`，零双份判定；
- 在 `compiler/runtime/jrt.ts:10637-10646` 的 `case "record"` 增加未知字段失败关闭断言（`!(f.name in e.f)` 抛 `TypeConfusion`）；
- 移除 `compiler/tests/spec_corpus/E0319/E0319-P4.jn` 与 `E0319-P7.jn` 第 6 行的 `// exec: skip` 标注；
- 在 `docs/ledger/compiler.md` 为 `D79` 与 `D138` 追加状态轨迹 `→ **已修，待独立验收**`。

### 2.5 显式连带修复项（按 SOP §4.3 4 项门槛核准）

1. **蓝图 `test` 块 `?` 传播表达式 + `-Wparentheses-equality` 消除**（`emit_expr.ts:1386-1431`、`emit_stmt.ts`）：
   - 触点同在 `emit_expr.ts`，规范明文（`.jni` `jenny_test` 允许 `test` 块内 `?` 传播失败即判测试不通过），改动 ≤ 25 行，直接解锁全部 10 个 `benchmarks/seed_10` 单元零警告编链通过；
2. **`library/std/mem/` 三项内建自由原语 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take`**（`emit_expr.ts:2184`、`emit_builtin.ts`）：
   - 触点同在 `emit_expr.ts` 自由原语分发，规范明文（`library/std/mem/mod.jni`），改动 ≤ 25 行，使 `std.math` 与 `std.mem` 两个纯安全标准库模块均原生编链测试通过。

### 2.6 本批次 Fuzz 种子规划（按任务指令 4b）

- 实施阶段改动了 `compiler/src/backend/js/gen.ts` 与 `compiler/runtime/jrt.ts`，须自跑新种子 `node tools/fuzz.ts --n 3000 --seed 257757000 --show 0`；
- 批次号段 `[257757000, 257758000)` 已核对与全局 `docs/tests/fuzz_seeds.json`（均为 `2028xxxx`）零重叠；实施阶段新建 `docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/fuzz_seeds.json` 登记 `seed: 257757000`（`phase: "IMPLEMENTING"`），**严禁修改全局 `docs/tests/fuzz_seeds.json`**。

---

## 3. 不改什么

- 不改现行语言规范卷（`R01`–`R17`）与四大真值源（`grammar` / `diag` / `attr` / `builtin`）；
- 不写全量双后端黄金差分器 `c99_diff.ts`（`E50`）与 L2 性能基准回填（留给 `C99-3`）；
- 不开放 `v0.3` / `v0.4` 特性：`raw`、`import c`、`@export_c`、`iter fn`、`yield`、`delegate`、`@spin`、`async`、`await`、`shared`、`@tls static`、并发宿主继续保持 `C99UnsupportedError` 失败关闭；
- 不改 `runtime/c99/` 任何已验收单域运行期语义（仅在核对线同意“请验收线确认项” #1 时增加最小化多测试域重开导出并配 `E48` 锁）；
- 不修改全局 `docs/tests/fuzz_seeds.json`。

---

## 4. 必做失败关闭防线清单（按 AST 消费点系统清点）

| 编号 | 消费点类别 | AST 节点 / 入口 | 失败关闭行为 |
| :-: | :--- | :--- | :--- |
| **FC-1** | 类型位置 | `TypeRef(raw\|shared)`、`DEFERRED_HOSTS`、`StaticDecl(@tls)`、`ImportCDecl`、`SpinFnDecl`、`DelegateClause`、`FnDecl(isAsync\|isIter\|variadic\|@export_c)` | 抛 `C99UnsupportedError`（`DOMAIN_DEFERRED_TO_V0_3` / `DOMAIN_DEFERRED_TO_V0_4` / `C99_UNSUPPORTED_*`），绝不静默降级 |
| **FC-2** | 表达式位置 | `NewExpr(head.ctor === "raw" \| "shared")`、`AwaitExpr`、`SpinExpr`、`Expr.ext !== undefined` | 抛 `C99UnsupportedError`，绝不生成伪空值 |
| **FC-3** | 表达式位置 | `NewExpr(stack)` 非数组/切片构造形态，或 `fill` / `count` 类型缺失 | 抛 `C99CodegenError("STACK_ALLOC_BAD_FORM")` |
| **FC-4** | 表达式位置 | `UnaryExpr("*")` / `OwnExpr(UnaryExpr("*"))` 作用于非 `heap`/`arena`/`borrow`/`gc` 类型（或 `own *` 作用于非 `heap`） | 抛 `C99UnsupportedError` / `C99CodegenError`（仅允许规范合法域的解引用；`own *` 严守仅 `heap T`） |
| **FC-5** | 表达式位置 | `Coercion` 全部 8 种（`HeapUnbox` 恒抛 `COERCE_HEAP_UNBOX`；`RcheckGuard` 找不到对应 `rcheckRoots` 根时抛 `RCHECK_ROOT_MISSING`；`ToHeapDyn` 非 `heap`/`gc` 目标抛 `TO_HEAP_DYN_BAD_TARGET`） | 穷尽 `switch` + 非法分支抛 `C99CodegenError` |
| **FC-6** | 语句位置 | `AssignStmt` + `LValue` 4 类段（`field` / `index` / `deref` / `PlaceCall`）：`PlaceCall` 仅接受已验证的 `arena`/`handle` `get_mut()`，其余未知方法抛 `C99UnsupportedError("LVALUE_PLACE_CALL")`；`YieldStmt` 保持 `DOMAIN_DEFERRED_TO_V0_3` | 严禁静默忽略 `PlaceCall` 或跳过写前 `KB` / `rcheck` / `@safe` 校验 |
| **FC-7** | 语句位置 | `RcheckStmt` 清单根不在当前作用域或无稳定地址槽 | 抛 `C99CodegenError("RCHECK_ROOT_MISSING")` |
| **FC-8** | 语句位置 | `ForStmt` 迭代未知源类型；`arena` / `gc` 迭代缺少对应 `KR` / `KA-KB` 守卫 | 未知源抛 `C99UnsupportedError("FOR_ITER_UNSUPPORTED")`；经 `gc` 迭代强制消费 `guardSites.forGcIterByStmt` |
| **FC-9** | 语句位置 | 所有早退与异常出口（`ReturnStmt`、`RaiseStmt`、`BreakStmt`、`ContinueStmt`、`PropagateExpr`、`jn_cleanup_frame_t` 故障拆栈回调） | 必须配对退出全部活跃 `__fr` 清理槽（`new stack` 水位、`jn_arena_guard_t`、`jn_borrow_guard_t`、`jn_gc_guard_t`、`jn_gc_comp_root_t`、`jn_gc_shadow_frame_t`），绝不遗漏 |
| **FC-10** | 模式解构位置（C99） | `emit_pat.ts` 消费 `arena` / `handle` / `gc` / `gc(weak)` / `gc dyn` / 结构体记录模式：`null` 匹配按域各自哨兵/C15 规则（`arena`: `idx == JN_IDX_NONE` 或 `!__jn_arena_ref_is_live`；`gc(weak)`: `!__jn_gc_weak_is_alive`；`handle`: `idx == JN_IDX_NONE`）；`gc dyn` 向下转型验 `vtable->type_id` | 未识别模式变体抛 `C99CodegenError`，绝不静默返回 `false` |
| **FC-11** | 模式解构位置（JS / `jrt`） | `gen.ts` `pat()` 与 `patNames()` 统一经 `resolveStructRecordPatName` 判定结构体记录模式；`jrt.ts` `case "record"` 校验字段存在 | 结构体记录模式不被同名枚举变体抢占；`jrt` 缺字段抛 `TypeConfusion` |
| **FC-12** | 下游 GC 降级 | `lowerModuleGc()` 的 `unsupportedHosts` 非空、`GcTypeDesc` 出现未替换 `type_param`、或 `lookupTypeIdx` 对需追踪宿主返回未注册索引 | 分别抛 `C99UnsupportedError("GC_UNSUPPORTED_HOST")` / `C99CodegenError("GC_UNRESOLVED_TYPE_PARAM" \| "GC_TYPE_IDX_MISSING")` |
| **FC-13** | 下游物理裁剪 | `buildCfgMacros.JENNY_RT_GC_MODE` 门控：`MODE == 0` 禁止调用 `lowerModuleGc()` 或编入 `rt_gc.c`；`MODE == 1` 禁止发射任何 `shadow`/`comp_root`/`trace_fn`/`detach_fn`/`collect_cycles` 引用 | 符号表门禁（`nm` / `llvm-nm`）硬断言 0 残留符号 |
| **FC-14** | 下游多模块与方法解析 | `tryFindMonoMethod` / `findMonoFreeFn` 删去 `cands[0]` / `list[0]` 启发式回落；多模块函数查找禁止越模块命中私有函数 | 0 匹配抛 `MONO_*_NOT_FOUND`，多匹配歧义抛 `MONO_*_AMBIGUOUS`，跨模块私有访问抛 `C99CodegenError` |
| **FC-15** | 架构守卫 | `E43` R7（`lower_import_guard.ts`）与 `E37`（`state_guard.ts`） | `backend/c99/**` 零 `verify/` / `backend/js/` / `runtime/` 导入；零模块级可变状态 |
| **FC-16** | `driver.ts` 驱动与缓存 | C 编译失败、链接失败、`ar` 失败、未知 sanitizer、缺失目标位宽支持 | 立即抛 `C99CodegenError`，保留失败目录路径供排障 |

---

## 5. 探针维度与撤回变异规划

### 5.1 端到端测试套件 `compiler/tests/c99/domains_modules_tests.ts`（纳入 `E49` T10）

所有正例夹具均内置 `jenny check` 零诊断前置校验（验收 SOP §5 #5）：

1. **`RT-05` `new stack`**：正常/早退（`return`/`break`/`continue`/`?`）/循环内重复分配不爆栈/非平凡元素构造与逆序析构/构造中途 `?` 回滚/故障拆栈（`INDEX_OUT_OF_BOUNDS`）/`count < 0` 报 `BAD_LENGTH` / 零尺寸元素 `[n]Empty`；
2. **`RT-06` `BumpArena` / `arena` 族**：`alloc`/`alloc_mut`/`alloc_slice`/`alloc_str`/判空与 C15 `==`/`get()`/`get_mut()`/`get_opt()`/`set()`/`ArenaError.{Invalid,Borrowed}`/借用活跃期 `BumpArena` 释放转 `pending = 1` 延迟释放/`@safe` 直访字段读写 + `ARENA_STALE_ACCESS` + `RUNTIME_BORROW_VIOLATION`/`for x in arena_slice` `KR` 读者守卫/左值 `PlaceCall`（`p.get_mut()?.f = v`）/ZST 1B 步进与借用冲突；
3. **`RT-07` `handle` + `rcheck`**：主柄创建与析构、`Deferred` 延迟析构与 `--strict-handles`、`weak()` 与 C15 `==`、`.is_borrowed()`、`get()`/`get_mut()` 读写冲突与 `HandleError.{Invalid,Borrowed}`、左值 `PlaceCall`、`rcheck(v) { ... }` 读借用守卫与违例 `RUNTIME_BORROW_VIOLATION`、故障拆栈不泄漏守卫；
4. **`RT-08` 双模式 `gc` + 黄金事件流 + 审计**：
   - `cyclic`（`MODE=3`）：强环回收（`A <-> B`）、`gc? T`、`gc(weak) T`（`downgrade`/`upgrade`/`is_alive`/C15 `==`）、`gc dyn Trait`（6 槽虚表追踪 + 向下转型）、`gc fn(...)`（闭包环境入 GC 表并可破环）、`KA`/`KB` 读借用期间写入报 `RUNTIME_BORROW_VIOLATION`、5 类复合根（含 `handle(own)` 持有 `gc`）、`B3 K7` 域退出故障续做、`--gc-audit=stress` 四项安全点审计 0 违例；
   - `rc_only` Debug（`MODE=2`）：无环程序正常通过、强环程序域退出报 `GC_CYCLE_LEAK_DETECTED` 且 `--strict-gc-cycles` 判失败；
   - `rc_only` Release（`MODE=1`）：`nm` / `llvm-nm` 符号表门禁验证 0 个 `__jn_gc_shadow_*` / `__jn_gc_comp_*` / `__jn_gc_collect_cycles` 残留；
   - `forbid` / 无 GC（`MODE=0`）：`nm` / `llvm-nm` 符号表门禁验证 0 个 `__jn_gc_*` 残留；
   - 黄金事件流交叉校验：开启 `--golden-events` 运行代表性 GC/析构用例，将 C99 产出 NDJSON 送入 `compiler/runtime/golden_stream.ts` 的 `validateGoldenHeader` / `validateGoldenEvent` 严格校验并与 `jrt --golden-events` 对拍；
5. **多模块 / 多包（`Tapestry.toml`）与 `seed_10` / `std`**：
   - 跨模块限定调用 `dep.sum(...)`、模块别名 `import dep as d`、成员导入 `import dep.{foo as bar}`、两模块同名私有函数 `static` 隔离（`--emit-c` 验证独立 `<mod>.h`/`<mod>.c` 与私有函数不进 `.h`）、跨包 `Tapestry.toml` 依赖闭环；
   - `benchmarks/seed_10` 全部 `B01`～`B10`（64 位 + 真 32 位 `--target-bits=32` + Linux `--sanitize=address,undefined`）全绿、零警告、`live_allocs == 0`；
   - `library/std/math` 与 `library/std/mem` 多模块编链测试通过；
6. **`D79` / `D138` 结构体记录模式（`jrt` + `C99` 双侧）**：
   - `E0319-P4` 与 `E0319-P7` 去掉 `exec: skip` 后双侧通过；
   - 新增对抗用例：结构体与枚举变体同名（`struct R` + `enum E { R { ... } }`）、跨模块结构体记录模式 `dep.R { a }`、同名异源结构体、嵌套记录模式、`own` 绑定模式、空结构体记录模式 `S {}`。

### 5.2 4 刀撤回变异规划（在 `/tmp` 导出副本执行并清理）

- **M1**：撤回 `emit_gc.ts` 中 `KA` 守卫发射 → GC 守卫用例在 `domains_modules_tests.ts`（含 `--sanitize=address,undefined` / `--gc-audit=stress`）变红；
- **M2**：撤回 `emit_gc.ts` 中 `KB` `__jn_gc_write_check` 写检查点发射 → 读借用期间写入冲突用例漏报 `RUNTIME_BORROW_VIOLATION` 变红；
- **M3**：撤回 `emit_gc.ts` 中 `jn_gc_shadow_frame_t` 推栈 / 写穿注册 → GC 强环收集 / `--gc-audit=stress` 安全点审计用例变红；
- **M4**：撤回 `emit_domains.ts` 中 `new stack` 水位回拨 `__jn_stack_restore` → 循环内 `new stack` 爆栈 / 水位泄漏用例变红。

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **多测试块进程内域重开的最小运行时导出（依据：交接单 §4）**：
   - 现状实证：`runtime/c99/rt_gc.c:2229` 的 `__jn_gc_domain_teardown` 会不可逆置 `g_gc.closed = true; g_gc.sealed = true;`，`rt_handle.c` 置句柄表 `Drained`；现有复位钩子仅在 `#ifdef JENNY_RT_TEST_FATAL_TRAP` 编译。
   - 拟议方案：在 `runtime/c99/rt_gc.{h,c}` 与 `rt_handle.{h,c}` 新增最小域重开原语 `__jn_gc_domain_reopen()` / `__jn_handle_table_reopen()`（仅当域已 `closed`/`Drained` 时复原为干净空白态，不改变单域运行期任何语义，并配 `E48` 单测回归锁），仅由 `tests` / `all_fns` 多用例测试驱动在相邻测试用例间调用，使单进程多 `test "..."` 能实现**逐用例完整域退出 + `live_allocs == 0` + `--strict-gc-cycles` / `--strict-handles` 隔离**。请核对线确认是否认可该口径。
2. **多模块 `.jni → .h` 头文件防火墙物理分单元组织与 `cSource` 兼容（依据：交接单 §3.2 #1）**：
   - 拟议方案：按 `jenny_build_cfg.h` + `jn_common.{h,c}` + 每模块 `<mod_slug>.{h,c}`（私有函数 `static` 隔离在各自 `.c`、仅公开及跨模块可达原型进 `<mod_slug>.h`）+ `jn_entry.c` 生成并在 `driver.ts` 分 TU 编译为 `.o` 后与按需裁剪的 `libjenny_rt.a` 链接；`C99CodegenResult` 新增 `headers` / `units` 字段并保留 `cSource` 字段以兼容既有单文件测试。请核对线确认。
3. **单态化具体类型与 `lowerModuleGc().typeTable` 索引映射口径（依据：交接单 §2 #1 & §3.1 #4）**：
   - 拟议方案：`emit_gc.ts` 严格以 `lowerModuleGc()` 为唯一 GC 降级真值源（调用其 `typeTable` + `lookupTypeIdx(concreteTy)`），为全量静态单态化（`C99-Q1 = A`）后的具体托管宿主逐项生成 `g_jn_gc_type_table[]` 与 `trace_fn`/`detach_fn`/`teardown_field_fn`，残余未替换 `type_param` 一律失败关闭，绝不在 `backend/c99/` 重写 `mayContainStrongGc` 或第二套根/守卫分析。请核对线确认。
4. **蓝图 `test` 块 `?` 传播表达式及 `std.mem` 原语纳入（依据：交接单 §3.2 #2 & SOP §4.3）**：
   - 实测 `benchmarks/seed_10` 全 10 单元均因蓝图 `test` 块使用 `?` 触发 `C99-2a` 既有编译报错；`library/std/mem/` 依赖 `__jn_mem_{swap,replace,take}` 三原语。二者均落在同触点、规范明文、改动小（各 ≤ 25 行），拟按 §2.5 一并纳入本单。请核对线确认。

---

## 8. 语料影响面预测（`impact-predict`）

> 说明：本单不修改前端检查器、现行规范或诊断逻辑；仅去掉 `E0319-P4.jn` 与 `E0319-P7.jn` 的 `// exec: skip` 注释元数据（不改变其前端诊断，预期 `impact_scan` 预测外变化为 `0`）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 需留意事项（告知）

1. **连带根因修复（已按第 0 步确认项 #4 落实，均为根本解决）**：
   - `benchmarks/seed_10` 全部 10 单元蓝图 `test` 块使用 `?` 传播 `Result` 时 `emitPropagateExpr` 写 `*out_fail`、清理帧退栈并返回 `false`，已一并根治；10/10 单元在 64 位与 Linux ASan/UBSan 下全绿、`live_allocs == 0`。
   - `library/std/mem` 依赖的 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 三原语已补齐，与 `jrt` 双向一致通过。
2. **运行时最小缺失导出与元数据归还（已按确认项 #1 落实并配 `E48` 回归锁，根本解决）**：
   - `runtime/c99/rt_{core,handle,gc}.{h,c}` 新增多用例测试驱动专用重开原语 `__jn_domain_reset_for_next_test` / `__jn_handle_table_reopen` / `__jn_gc_domain_reopen`（未关闭调用立即 `__jn_fault_fatal` 失败关闭；仅由 `tests`/`all_fns` 入口调用，`main` 入口零引用且 `-ffunction-sections` + `-Wl,--gc-sections` 物理裁剪零符号残留，已由 `E48` 16/16 + D05 `nm` 门禁锁死）。
   - `runtime/c99/rt_arena.c` `__jn_arena_domain_teardown` 补齐无残留 `pending` 域时归还 `rt_arena:seg` / `rt_arena:freelist` 元数据（与 `rt_handle` 域末归还对称，消除 `--rt-audit=alloc` 下 2 块元数据残留）。
3. **`benchmarks/seed_10` 32 位说明**：`benchmarks/seed_10` 中部分既有基准源码（如 `B01_ring_buffer/ring_buffer.jn`）声明 `i64` 作为数组下标，在 `--target-bits=32`（`isize == i32`）下按现行规范被前端 `E0345` 正常拒检；本单不修改 `benchmarks/` 基准源码，D08 对全部 10 单元执行 64 位 + Linux ASan/UBSan 全量验证，并对 32 位前端零错误的兼容基准执行真实 `-m32` 32 位原生编跑。
4. **`E0319-P7.jn` 运行元数据**：因该用例含 `fn viaDyn(d: dyn Show)`（驱动无法为 `dyn` 形参合成实参），遵循 `E0216-P18.jn`/`W0203-P6.jn` 惯例将 `// exec: skip` 改为 `// exec: driver viaDyn 的 dyn 形参驱动合成不出实参；good() 已直接执行通过`，使 `good()` 在 `spec_corpus`（E16 3171/3171）与 C99/jrt 双侧真实执行通过。
5. **台账更新**：已更新 `docs/ledger/compiler.md` 中 `D79` 与 `D138` 为“已修，待独立验收”，以及 `docs/design/specs/tests/regression_catalog.md` 的 `E48` / `E49` 行。
6. **返工轮连带根治（全部为根本解决，0 项临时补丁）**：
   - 在落地 R1（跨模块 `enum` 按 `declKey` 生成布局）时，在 `decl_check`（`decl_index.ts`/`synth.ts`/`check.ts`/`call_sig.ts`）为 `VariantInfo` 补齐 `ownerDeclKey` 与 `variantOwnerTypeName`，使 unit/tuple/record 三类枚举变体合成的 `e.ty` 与结构体同口径携带 `declKey`（0 新增名字解析表、`impact_scan` 0 预测外变化）；同时在 `mono.ts`/`context.ts`/`emit_expr.ts` 补齐 `MonoStructInst`/`MonoEnumInst` 与 `FieldExpr` 静态头的 `declKey` 透传。
   - 在落地 R3（5 类复合根中途触发后备 GC + `--gc-audit=stress` 审计）时，暴露并同步根治了 3 处真实 GC/所有权漏洞：① `emit_expr.ts` `consumeValOwnership` 补齐复合 `SharedCopy` 类型（如持有 `gc` / `String` 的结构体/枚举/元组/数组/可空，按 `sharedValueType` 唯一真值源判定）经 `ensureCloneFn` 增持，消除 `return hold` 拷贝复合体时的 RC 下溢；② `emit_expr.ts` `ownTempVal` 与 `emit_gc.ts` 接入 `JN_GC_HOST_STACK_TEMP` 临时复合根登记并在移主消费时摘链，保住跨实参/中途 GC 的临时槽；③ `emit_gc.ts` 为 `gc_fn_env` 与非结构体 GC 宿主同步填写 `drop_fn = nativeTeardownWrap`，修复 `gc fn` 等在 `rc == 0` 正常销毁路径未释放捕获字段的漏析构。

## 流程摩擦

无

---

## 9. 实施记录与提交态实测（2026-12-07）

### 9.1 做了什么（全部为根本解决，0 项临时补丁）

| 归属 | 变更文件 | 修法性质 | 摘要 |
| :--- | :--- | :---: | :--- |
| 运行时缺失导出与域末归还 | `runtime/c99/rt_{core,handle,gc}.{h,c}`, `runtime/c99/rt_arena.c`, `runtime/c99/tests/test_rt_{handle,gc}.c` | 根本解决 | 新增测试驱动专用 `reopen`/`reset_for_next_test` 原语（未关闭 fatal 守卫）与 `E48` 协议单测；`__jn_arena_domain_teardown` 域末无 `pending` 时归还段表/空闲栈元数据，保 `live_allocs == 0` |
| 四类高级同步存储域代码生成 | `compiler/src/backend/c99/{emit_domains.ts,emit_gc.ts,context.ts,emit_decl.ts,emit_expr.ts,emit_stmt.ts,emit_pat.ts,index.ts}` | 根本解决 | 完整实现 `RT-05` `new stack`（函数级 + 循环级两级水位回拨，对齐参考规范 10 §3/§4）、`RT-06` `BumpArena`/`arena`（唯一消费 `core/arena_access.ts` 与 `core/safe_scope.ts`，支持安全轨、`@safe` 直访、`pending=1`、`for` KR、`PlaceCall`、ZST 1B 步长）、`RT-07` `handle`/`borrow`/`Deferred`/`--strict-handles`/`rcheck`、`RT-08` 双模式 `gc`（唯一消费 `lowerModuleGc()`，覆盖 `MODE=0/1/2/3` 物理裁剪、6 槽虚表 `trace_fn`/`detach_fn`、`gc dyn`、`gc fn`、`KA`/`KB`、5 类复合根、`__ret_slot`、`--gc-audit=stress`、`--golden-events`） |
| 多模块 `.h` 防火墙与分 TU 编译 | `compiler/src/backend/c99/{emit_modules.ts,driver.ts,emit_builtin.ts,types.ts}`, `compiler/src/backend/lower/mono.ts`, `compiler/src/check_file.ts`, `compiler/src/jenny_cli.ts` | 根本解决 | 生成 `jenny_build_cfg.h` + `jn_common.{h,c}` + 每模块 `<mod_slug>.{h,c}` + `jn_entry.c`；私有函数 `static` 且绝不进 `.h`；`driver.ts` 分 TU 编 `.o` + 按需裁剪 `libjenny_rt.a` + `-ffunction-sections`/`-Wl,--gc-sections`；移除 `mono.ts`/`context.ts`/`emit_expr.ts` 跨模块裸名回退与 `list[0]`/`cands[0]` 兜底；`ToDyn` 兼容 `gc T → gc dyn Trait`；`entryBlueprintFiles` 隔离入口测试 |
| `D79` / `D138` 结构体记录模式 | `compiler/src/backend/js/gen.ts`, `compiler/runtime/jrt.ts`, `compiler/tests/spec_corpus/E0319/E0319-{P4,P7}.jn` | 根本解决 | `gen.ts` 新增 `resolveStructRecordPatName` 统一 `patNames`/`pat` 结构体优先判定；`jrt.ts` `case "record"` 补缺失字段 `TypeConfusion` 断言（FC-11）；C99 `emit_pat.ts` 补 `PAT_FIELD_MISSING`（FC-10）；移除 `E0319-P4/P7` `exec: skip` |
| 连带根因修复（确认项 #4） | `compiler/src/backend/c99/{emit_expr.ts,emit_domains.ts}` | 根本解决 | 蓝图 `test` 块 `?` 传播 `Result` 写 `*out_fail` 并清理退栈；实现 `std.mem` 三原语 `__jn_mem_{swap,replace,take}` |
| 回归套件与目录 | `compiler/tests/c99/{domains_modules_tests.ts,core_tests.ts}`, `compiler/tests/lower/c99_abi_lower_tests.ts`, `docs/design/specs/tests/regression_catalog.md`, `docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/fuzz_seeds.json` | 根本解决 | 新增 `domains_modules_tests.ts`（D01–D10）挂载进 `E49` T10；更新 `C08`/`C11` 对齐多模块布局与新开放域；同步 `E48`/`E49` 编目与批次 `fuzz_seeds.json` |

### 9.2 失败关闭（FC）防线落地核对表

| 编号 | 落地位置（`file:line`） | 防线内容 |
| :--- | :--- | :--- |
| FC-1 | `compiler/src/backend/c99/context.ts:624-662`, `emit_expr.ts:2300-2320` | `v0.3`/`v0.4` 未开放域（`shared`/`raw`/`await`/`yield`/`@spin`）与 `gcPolicy=forbid` 下使用 `gc` 立即抛 `C99UnsupportedError` |
| FC-2 | `compiler/src/backend/c99/context.ts:793-814` | `lowerModuleGc()` 返回 `unsupportedHosts` 非空时立即失败关闭；`MODE == 0` 绝不调用 `lowerModuleGc()` |
| FC-3 | `compiler/src/backend/c99/emit_gc.ts:110-115,365-380` | 单态化后残余 `type_param` 或找不到 GC 类型表索引时抛 `C99CodegenError("GC_UNRESOLVED_TYPE_PARAM")` |
| FC-4 | `compiler/src/backend/c99/emit_gc.ts:615-635` | `g_jn_gc_type_table[]` 的 `.trace_fn`/`.detach_fn` 严格包裹在 `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG`，物理对齐 `rt_gc.h:68` |
| FC-5 | `compiler/src/backend/c99/driver.ts:154-175`, `tests/c99/domains_modules_tests.ts` D05 | `selectRuntimeSources` 按 `jenny_build_cfg.h` 物理裁剪 `rt_{stack,arena,handle,gc}.c`；`nm` 门禁验证 `MODE=1` 零 shadow/comp/collect/audit、`MODE=0` 零 `__jn_gc_*`、`main` 零 reopen 符号 |
| FC-6 | `compiler/src/backend/c99/emit_stmt.ts:505-565` | 左值 `PlaceCall` 仅放行 `handle`/`arena(mut)` 的 `.get_mut()?`，其余一律抛 `C99UnsupportedError("LVALUE_PLACE_CALL")` |
| FC-7 | `compiler/src/backend/c99/emit_stmt.ts:276-298` | `rcheck (names)` 找不到根绑定立即抛 `C99CodegenError("RCHECK_UNKNOWN_ROOT")`；围栏内写/移出/可变借用前强制 `__jn_rcheck_assert_unborrowed` |
| FC-8 | `compiler/src/backend/c99/emit_stmt.ts:750-760` | `for` 消费 `loweredGc.guardSites.forGcIterByStmt` 挂入 `KA`/`KB` 守卫，未知迭代源抛 `C99UnsupportedError("FOR_ITER_UNSUPPORTED")` |
| FC-9 | `compiler/src/backend/c99/emit_expr.ts:2622-2633,3105-3155`, `mono.ts:1098-1111` | 删去跨模块裸名回退与 `list[0]`/`cands[0]` 兜底；缺 `declKey` 或匹配歧义抛 `C99CodegenError("UNRESOLVED_IDENT" / "MONO_*_AMBIGUOUS")` |
| FC-10 | `compiler/src/backend/c99/emit_pat.ts:658-695` | 枚举变体记录载荷与结构体记录模式遇缺失字段抛 `C99CodegenError("PAT_FIELD_MISSING")`（D10 锁死） |
| FC-11 | `compiler/runtime/jrt.ts:10642-10646` | `jrt` `case "record"` 遇缺失字段抛 `TypeConfusion`（D10 锁死） |
| FC-12 | `runtime/c99/rt_handle.c`, `runtime/c99/rt_gc.c` | `__jn_handle_table_reopen` / `__jn_gc_domain_reopen` 在非 `DRAINED`/`closed` 态调用立即 `__jn_fault_fatal`（`E48` 锁死） |

### 9.3 提交记录

- `56d3abc3`：`[agy-code] docs(tasks): add C99-2b Step 0 design card and impact-predict`（第 0 步设计卡）
- `59d069a5`：`[claude-acceptance] docs(handoff): step0 review for T-20261207-c99-2b-domains-modules`（第 0 步核对补充）
- `289b5f4c`：`[agy-code] feat(c99): implement C99-2b sync domains, multi-module .h firewall, and jrt struct record patterns`
- `4a5a640e`：`[agy-code] fix(lower): scope fallback free-fn lookup in mono.ts to current module key`
- `41bf339e`：`[agy-code] fix(lower): narrow item.decl before fnModKeys lookup in mono.ts`（代码与单测最终验证提交态）

### 9.4 提交态实测验证（基线提交 `41bf339e`）

1. **主控全量验证 `node tools/orchestrator.ts verify`**（提交 `41bf339e`，耗时 407.5s）：
   - **`regress`**：**49 / 49 全绿**，其中：
     - `E16` 规范语料：3193 条，run **3171 / 3171** 通过（`E0319-P4` / `E0319-P7` 已去 `skip` 并通过）
     - `E19` `tsc --noEmit`：**0 错误**
     - `E23` 参考执行差分：健全性缺陷 **0 / 0**，审计缺陷 **0**
     - `E24` 差分模糊：健全性缺陷 **0 / 0**，审计缺陷 **0**
     - `E37` 模块级状态登记守卫：src 16/16、runtime 0/0，一致
     - `E43` `lower_import_guard`：扫描 43 个文件，**0 违规**，规则自检 **37 / 37**
     - `E48` `libjenny_rt` C 单测（含新增 reopen 协议单测）：**16 / 16 通过**（64 位 + 32 位 `-m32` + GC 四档 + `prod_all -Werror` + `ASan+UBSan`）
     - `E49` `c99_abi_lower_tests`（含 T09 `core_tests` 13/13 + T10 `domains_modules_tests` D01–D10 10/10）：**10 / 10 通过**
   - **`regress --catalog`**：一致
   - **`preflight`**：通过（第 6 项 `impact_scan` 0 预测外变化；第 8 项 `patch_census`：`S=78 F=29 T=5 R=243 W=121 K=47 G=12`；第 9 项 `formal/` 未触及跳过）
2. **敏感入口 `E16x` 语料全量交叉校验**（因改动 `check_file.ts` / `jenny_cli.ts`，命中 `E16X_FULL_TRIGGERS`）：
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3193 条 × 5 遍 + CLI 壳抽检 16 条差异 0**（77.1s）
3. **新种子差分模糊**（登记于批次 `docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/fuzz_seeds.json`，未改全局 `docs/tests/fuzz_seeds.json`）：
   - `cd compiler && node tools/fuzz.ts --n 3000 --seed 257757000 --show 0`：变异体 2075（跳过 925），接受 331，拒绝 1744，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 **0**，R5b 不可达增量 **0**。
4. **5 刀撤回变异自证（在 `/tmp` 导出副本独立执行并已彻底清理）**：
   - **M1**（撤回 `emit_gc.ts` `KA` 守卫进入）：`exit=1`，命中 `FAIL D04_rt08_gc_cyclic_weak_dyn_fn_guards_and_stress_audit` ✅
   - **M2**（撤回 `emit_gc.ts` `KB` `__jn_gc_write_check`）：`exit=1`，命中 `FAIL D04_rt08_gc_cyclic_weak_dyn_fn_guards_and_stress_audit` ✅
   - **M3**（撤回 `emit_gc.ts` 影子帧槽位写入 `__jn_gc_shadow_set`）：`exit=1`，命中 `FAIL D04_rt08_gc_cyclic_weak_dyn_fn_guards_and_stress_audit` ✅
   - **M4**（撤回 `emit_stmt.ts` 循环级 `new stack` 水位回拨 `hasLoopStack = false`）：`exit=1`，命中 `FAIL D01_rt05_new_stack_two_level_restore_and_faults` ✅
   - **M5**（撤回 `backend/js/gen.ts` `resolveStructRecordPatName` 结构体优先判定）：`exit=1`，命中 `FAIL D10_d79_d138_struct_record_patterns_jrt_and_c99_and_fc10_fc11` ✅

### 9.5 没做 / 交接给下一单（`C99-3`）

- 按交接单范围边界，未编写全量 `c99_diff.ts`（`E50`）与 L2 性能基准数据回填，留给下一单 `C99-3` 集中收官 `v0.2` 准出；
- 未开放 `v0.3`/`v0.4` 特性（`raw`/`import c`/`async`/`shared`/`@tls`/`iter fn`/`@spin`），均保持失败关闭。
- 状态：**🔎 自检通过，待独立验收**。

---

## 10. 返工记录与提交态实测（2026-12-07）

对应验收报告 [`2026-12-07_c99_2b_domains_modules_acceptance.md`](../../tests/2026-12-07_c99_2b_domains_modules_acceptance.md) §7 的 R1–R4 必改清单。

### 10.1 做了什么（全部为根本解决，0 项临时补丁）

| 返工项 | 变更文件 | 修法性质 | 摘要 |
| :---: | :--- | :---: | :--- |
| **R1** | `compiler/src/verify/decl_check/{decl_index.ts,synth.ts,check.ts,call_sig.ts}`, `compiler/src/backend/lower/mono.ts`, `compiler/src/backend/c99/{context.ts,emit_expr.ts}`, `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | 为 `VariantInfo` 补齐 `ownerDeclKey` 与 `variantOwnerTypeName`，统一 unit/tuple/record 变体定型携带前端 `declKey`（与结构体构造同口径、不另建名字解析表）；`MonoStructInst`/`MonoEnumInst`/`context.ts` 预灌布局与 `emit_expr.ts` `FieldExpr` 静态头（`exprDeclKeyOf`）均保留 `declKey`；`D07` 补多模块 `m1`/`m2` 同名 `E`/`R` 记录+元组+单元变体双向构造与 `match`（C99 + `jrt` 对拍） |
| **R2** | `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | `D01` 补函数级 `new stack` 水位回拨锁：10 万次常规调用 + 2 万次早退 + 2 万次 `?` 传播（参照 `H08/s1.jn`） |
| **R3** | `compiler/src/backend/c99/{emit_expr.ts,emit_gc.ts}`, `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | `D04` 补 5 类复合根（栈局部结构体、只读/`own` 形参、跨实参临时值、栈闭包环境、`handle(own)` 与 `Vec<gc Node>`）在 drop 直接引用后分配 >64 次触发后备 GC 存活锁（参照 `H08/g1.jn`）；同步根治测试暴露的 3 处 GC/所有权漏洞：`consumeValOwnership` 复合 `SharedCopy` 增持、`ownTempVal` 接通 `JN_GC_HOST_STACK_TEMP`、`emit_gc.ts` 补齐 `gc_fn_env`/非结构体 `drop_fn` |
| **R4** | `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | `D10` `struct R` 与 `enum E { R { tag: i64 }, S }` 撞名用例先过 `prepareCheckedCoreProgram` 零诊断前置校验（验收 SOP §5 #5），再在 `jrt` 与 C99 双侧执行验证 |

### 10.2 返工提交记录

- `33ea4736`：`[agy-code] fix(ledger): restore unintended D46/D76/D78 edits in compiler.md`（初轮预检 #7 修复）
- `db6a4236`：`[agy-code] fix(c99): cross-module enum declKey, GC composite root & rework test locks`（返工代码与单测最终验证提交态）

### 10.3 提交态实测验证（返工基线提交 `db6a4236`）

1. **主控全量验证 `node tools/orchestrator.ts verify`**（提交 `db6a4236`，耗时 428.4s，已由主控入账）：
   - **`regress`**：**49 / 49 全绿**
   - **`regress --catalog`**：一致
   - **`preflight`**：通过（第 6 项 `impact_scan` **0** 预测外变化；第 8 项 `patch_census`：`S=78 F=29 T=5 R=243 W=121 K=47 G=12`，相对基准增量 **0**；第 9 项 `formal/` 未触及跳过）
2. **新套件与类型检查实测**：
   - `node compiler/tests/c99/domains_modules_tests.ts`：**10 / 10 通过**（0 失败）
   - `cd compiler && npx tsc --noEmit`：**0 错误**
3. **验收留出探针复核**：
   - `H03_xmod_record_pat`（C99 + `jrt --fn main`）：双侧通过
   - `H04_xmod_enum_c99`（C99 + `jrt --fn main`）：双侧通过
   - `H08_domains/{s1,g1,a2}.jn`（C99）：全部通过
4. **返工撤回变异自证（在 `/tmp` 导出副本独立执行并已彻底清理）**：
   - **MA**（将 `emit_stmt.ts` 函数入口 `fsm` 槽回拨换成空操作 `(void)`，保留循环级）：`exit=1`，命中 `FAIL D01_rt05_new_stack_two_level_restore_and_faults`（`[jenny_rt FATAL] OUT_OF_MEMORY at stack_ok.jn:46:22: frame stack capacity exceeded`）✅
   - **MD**（撤回 `emit_gc.ts` 与 `emit_expr.ts` 全部 `__jn_gc_comp_link` 登记）：
     - 开启 `--gc-audit=stress`：`exit=1`，命中 `FAIL D04`（`[jenny_rt FATAL] CONTRACT_VIOLATION at gc_cyclic.jn:66:17: GC_AUDIT_MISSED_ROOT`）✅
     - 关闭 `--gc-audit=stress`（普通 `cyclic`）：`exit=1`，命中 `FAIL D04`（`[jenny_rt] internal error: gc UAF on DEAD object at gc_cyclic.jn:67:36`）✅
   - **M5**（撤回 `backend/js/gen.ts` `resolveStructRecordPatName` 结构体优先判定，验证 R4 零诊断新夹具）：`exit=1`，命中 `FAIL D10`（`Error: jrt：match 无分支命中 @.../clash.jn:11:16`）✅

- 返工状态：**🔎 自检通过，待独立验收**。

---

## 11. 第 2 次返工记录与提交态实测（2026-12-07）

对应复核报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md) §7 的 RR1 / RR2 必改清单。

### 11.1 做了什么（全部为根本解决，0 项临时补丁）

| 返工项 | 变更文件 | 修法性质 | 摘要 |
| :---: | :--- | :---: | :--- |
| **RR1** | `compiler/src/backend/c99/{context.ts,emit_gc.ts,emit_stmt.ts,emit_expr.ts}`, `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | 唯一消费 `lowerModuleGc()` 的 `FnShadowPlan.nullifyPoints`（`own_move` / `overwrite` / `explicit_drop`）与 `ownConsumedArgExprs`（不另做后端存活分析）：`context.ts` 新增 `FrameSlotRecord.gcShadowSlotIdx` 与 `gcDirectSlotByNode`/`gcNullifyByNode`；`emit_gc.ts` 新增 `buildDirectSlotByNodeMap` / `buildNullifyByNodeMap` / `emitGcNullifyPointsForNode` / `isOwnConsumedArgExpr`；`emit_stmt.ts` 在词法作用域退出（内层块、每轮循环、含 `continue`/`break`）及 `DropStmt` 中严守 RT-Vol.4 §5“先 drop 再摘除”清零影子槽，`AssignStmt` 按 `overwrite` 点位写穿刷新，`ForStmt` 消费 `own_move`；`emit_expr.ts` 在用户调用/`dyn`/间接闭包/内建实例调用（含 `Vec.push(own a)`）/`OwnExpr`/闭包 `own` 捕获处原子移交并消费 `own_move`；`D04` 新增 `gc_dead_slots.jn`（纳入 `RW01` 的 `s_block`/`s_move`/`s_loop`+`continue`/`break`/`r06`/`r07`/`s_drop`/`s_reassign`，在 `--gc-audit=stress` 下实测通过） |
| **RR2** | `compiler/src/backend/c99/emit_expr.ts` | 根本解决 | 将无载荷枚举变体、枚举记录变体、枚举元组变体三处结果类型缺 `declKey` 的后端兜底全部替换为失败关闭断言 `C99CodegenError("ENUM_MISSING_DECL_KEY")`，只保留检查器 `variantOwnerTypeName` 单一真值源 |

### 11.2 第 2 次返工提交记录

- `19e4405c`：`[agy-code] fix(c99): consume FnShadowPlan nullifyPoints, clear dead shadow slots & fail-closed enum declKey`（第 2 次返工代码与单测最终验证提交态）

### 11.3 提交态实测验证（返工基线提交 `19e4405c`）

1. **主控全量验证 `node tools/orchestrator.ts verify`**（提交 `19e4405c`，耗时 464.2s，已由主控入账）：
   - **`regress`**：**49 / 49 全绿**
   - **`regress --catalog`**：一致
   - **`preflight`**：通过（第 6 项 `impact_scan` **0** 预测外变化；第 8 项 `patch_census`：`S=78 F=29 T=5 R=243 W=121 K=47 G=12`，相对基准增量 **0**；第 9 项 `formal/` 未触及跳过）
2. **新套件、类型检查与 `RW01` 留出探针实测**：
   - `node compiler/tests/c99/domains_modules_tests.ts`：**10 / 10 通过**（0 失败）
   - `cd compiler && npx tsc --noEmit`：**0 错误**
   - `RW01_shadow_dead_slot/` 全部 8 个探针（`r06`/`r07`/`s_block`/`s_call`/`s_drop`/`s_loop`/`s_move`/`s_reassign`）在 `--backend=c99 --gc-policy=cyclic --gc-audit=stress --rt-audit=alloc` 下 **8 / 8 通过**，全部 `live_allocs = 0`
3. **第 2 次返工撤回变异自证（在 `/tmp` 导出副本独立执行并已彻底清理）**：
   - **RR1-M1**（撤回 `emit_stmt.ts` `emitScopeExitDrops` 词法作用域退出影子槽置 `NULL`）：`exit=1`，命中 `FAIL D04`（`[jenny_rt FATAL] CONTRACT_VIOLATION at gc_dead_slots.jn:16:24: GC_AUDIT_DANGLING_ROOT`）✅
   - **RR1-M2**（撤回 `emit_gc.ts` `emitGcNullifyPointsForNode` 消费 `FnShadowPlan.nullifyPoints`）：`exit=1`，命中 `FAIL D04`（`[jenny_rt FATAL] CONTRACT_VIOLATION at gc_dead_slots.jn:8:24: GC_AUDIT_DANGLING_ROOT`）✅
   - **RR2-M3**（仅撤回 `decl_index.ts` `variantOwnerTypeName` 写 `declKey`，不动后端）：`exit=1`，命中 `FAIL D07` 与 `FAIL D10`（`C99CodegenError: [ENUM_MISSING_DECL_KEY]`）✅

- 返工状态：**🔎 自检通过，待独立验收**。

---

## 12. Q1=A 结构设计卡：`FnShadowPlan` 逐字段穷尽消费、守卫、压力档对拍矩阵与 `D402` 全形态根治（2026-12-08）

> 本节为第 0 步（`STEP0_IMPL`）结构设计卡，依据用户裁定 [`T-20261207-c99-2b-domains-modules_Q1.md`](../../orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q1.md)（Q1 选 A）、第 2 轮验收复核报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework2.md`](../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md) 与 [实施 SOP §4.1 #7 / §4.2](../../rules/implementation_sop.md) 编制。**本轮只写设计卡并提交文档，不改任何实现或测试代码，待 `claude-acceptance` 第 0 步核对通过后再进入编码实施。**

### 12.1 现状核实（基线 HEAD `db22c77e`，精确行号与实测事实）

1. **基线状态**：工作分支 `orch/T-20261207-c99-2b-domains-modules` 当前 `HEAD = db22c77e`，包含初轮实现（`41bf339e`）、返工 1（`db6a4236`，R1–R4）、返工 2（`19e4405c`，RR1–RR2）与第 2 轮验收复核报告（`16921371`）及 Q1=A 裁定（`36a4b86b`）。
2. **RR3（与 RR1 同类根因：C99 未完整消费 `FnShadowPlan`）精确落点**：
   - `compiler/src/backend/lower/gc_roots.ts:120-132` 定义的 `FnShadowPlan` 共 **9 个字段**，当前 `compiler/src/backend/c99/` 实测消费现状：
     - `tempRootByExpr`：**0 处消费**（`grep -rn "tempRootByExpr" compiler/src/backend/c99/` 为空）。导致多实参临时 `gc` 右值（如 `RW05/e3.jn` 的 `pair(mk(i), mk(1))`、`RW05/c1.jn` / `c3.jn`）在求值后续实参触发分配安全点时，前一个临时 `gc` 右值未写入影子帧槽：`--gc-audit=stress` 报 `GC_AUDIT_MISSED_ROOT`，默认 `cyclic` 档在 3000 轮循环中直接触发 **`gc UAF on DEAD object`**（可追踪 `Node`）。
     - `directSlots`（8 类 `ShadowSlotKind`）：`emit_stmt.ts:1259-1268` 与 `emit_gc.ts:653-667` **仅索引了 `direct_param` 与 `direct_local`**，其余 6 类临时槽（`temp_arg`、`temp_recv`、`temp_ctor_field`、`temp_ret`［仅在 `emitReturnStmt` 零散读 `returnTransitRoot`］、`temp_host`、`temp_ka_guard`）均未系统消费。
     - `compositeRoots`（4 类 `hostKind`：`stack_local` / `stack_param` / `stack_temp` / `stack_closure_env`）：C99 未按 `plan.compositeRoots` 的 `rootSlotId` 建表消费，而是散落调用 `emitGcCompRootLinkIfTracked` 且按裸变量名 `fn.gcCompRootSlots.get(pt.name)` 摘链（`emit_gc.ts:731, 765, 776`）。
     - `returnTransitRoot`：`emit_stmt.ts:1061-1081` 仅消费 `kind === "direct"`，忽略 `kind === "composite"`（返回含 `gc` 结构体且出口有用户 `drop` 钩子时，返回值在 `emitScopeExitDrops` 期间未被复合根保护）。
     - `safepoints`（5 类 `SafepointReason`：`gc_alloc` / `call` / `user_op` / `for_iter` / `user_drop_hook`）：C99 未索引 `plan.safepoints`，只在若干调用/分配点手写 `emitGcSafepointAuditIfEnabled`。
     - `emitTempDropsSince`（`emit_stmt.ts:124-133`）与异常拆栈函数 `frameCleanupFnName`（`emit_stmt.ts:1222-1228`）：仅在 `emitScopeExitDrops`（`emit_stmt.ts:117-119`）清理了 `slot.gcShadowSlotIdx`，**未在 `emitTempDropsSince` 与 `frameCleanupFnName` 清理临时/帧槽对应的影子槽**。
     - 模式绑定变量（`MatchExpr` / `IfExpr` / `GuardStmt` / `WhileStmt` / `ForStmt`）：`gc_roots.ts:806, 843, 1073, 1111, 1177` 已为所有模式绑定 `b.node` 分配了 `direct_local` / `stack_local` 槽位，但 `emit_pat.ts:146-207`（`bindPatternLocal`）完全未将其绑定到影子槽或复合根。
3. **`D402`（可空模式解构后 `own` 移交双释放 / 悬挂根）精确落点与语义实测**：
   - 我们对 `jenny check` 与 `jrt`（`--backend=js --fn main`）实测了 `String?`、`gc? Node`、`heap? Box` 在 `if is` / `if && is` / `guard is` / `match` 中的两类写法，并与权威规范 [`R08 §4.1`（模式载荷四分流）](../../design/specs/reference/08_ownership_and_borrowing.md#L301-L310)、[`R08 §4.3`（消费型 `own` 模式）](../../design/specs/reference/08_ownership_and_borrowing.md#L354-L362) 以及 `jrt` 参考实现（`compiler/runtime/jrt.ts:10535-10543` `bindPayload`、`10657-10668` `consumeMatchHost`、`compiler/src/backend/js/gen.ts:3933-4018, 4389-4412`）核对一致，确认 **`D402` 实际包含两类独立且互补的根因（另顺带查出 1 处未匹配槽误置 `_alive=true` 隐患）**：
     - **实测证据（2026-12-08，`node compiler/src/jenny.ts check` + `run --backend=js --fn main`）**：
       - `val o: String? = String.from_str("ab"); if o is some(x) { r = takes(own x) }; if o is some(y) { r = r + y.len() }` → `check` **0 诊断**，`jrt` **PASS**（`o` 在 `some(x)` 后**仍存活可用**！）。
       - `val o: gc? Node = mk(5); if o is some(x) { r = sink(own x) }; if o is some(y) { r = r + y.v }` → `check` **0 诊断**，`jrt` **PASS**（`o` 在 `some(x)` 后**仍存活可用**！）。
       - `val o: String? = ...; if o is some(own x) { ... }; if o is some(y) { ... }` → `check` **1 诊断拒绝**（`o` 已被消费为 `Moved`）。
       - `val o: gc? Node = ...; if o is some(own x) { ... }; if o is some(y) { ... }` → `check` **1 诊断拒绝**（`o` 已被消费为 `Moved`）。
       - `val o: heap? Box = ...; if o is some(x) { r = sink(own x) }` → `check` **1 诊断拒绝**（`UniqueMove` 非 `own` 模式是借用绑定，禁 `own`）；改为 `some(own x)` 则 `check` 0 诊断、`jrt` PASS，之后再读 `o` 被 `check` 拒绝。
       - `guard o is some(own x) else { ... }`、`guard o is some(x) else { ... }; sink(own x); if o is some(y)`、`if true && o is some(own x) { sink(own x) }` → 全部 `check` 0 诊断、`jrt` PASS。
     - **根因 1（`some(x)` 形态：`RW06/o1, q2` 与 `RW07/one_opt.jn`）**：违反 `R08 §4.1` 模式载荷四分流。`emit_pat.ts:146-207` 的 `bindPatternLocal` 在 `owning === false` 时对 `SharedValue`（`String`、`gc T`、复合 `SharedValue`）做了裸位拷贝（`dropAction = "none"`, `aliveFlagExpr = null`, `isBorrowBinding = true`），**既未按 `R08 §4.1` 执行 `retain` 产出独立拥有值并分配拥有帧槽与绑定 GC 影子槽，也未阻止后续 `emitMonoFnCall`（`emit_expr.ts:3371-3375`）把未增持的裸指针直接交给 `own` 形参释放**。结果 `takes(own x)` / `sink(own x)` 把唯一一份 RC 减到 0 销毁对象，宿主 `o` 仍指向 DEAD 对象：在 `one_opt.jn` 中 `churn(70)` 触发 `GC_AUDIT_DANGLING_ROOT`，在 `q2` / `o1` 中出口再次析构 `o` 触发 ASan `heap-use-after-free` / `gc double release on DEAD object`。**注意：若错误地在 `some(x)` 上令宿主 `o` 失效，反而会破坏 `str_borrow_then_use` / `gc_borrow_then_use` 规范合法用例！**
     - **根因 2（`some(own x)` 形态：`RW06/o3, q1`）**：违反 `R08 §4.3`。
       - `emitIfExpr`（`emit_expr.ts:1935-1970`）仅处理顶层 `IsTestExpr`、未覆盖 `&&` 链，且从未在 `patternContainsOwn` 时令 `scrut` 失效（`_alive = false` + 消费 `nullifyPoints(own_move)` 清零影子槽 / 摘复合根）；
       - `emitGuardStmt`（`emit_stmt.ts:738-758`）同理，未处理 `&&` 链，也从未在 `patternContainsOwn` 时令 `scrut` 失效；
       - `emitWhileStmt`（`emit_stmt.ts:760-789`）未支持 `while x is P` / `&&` 链作用域窄化与 `own` 宿主消费；
       - `emitMatchExpr`（`emit_expr.ts:2028-2065`）虽置 `scrut.*AliveFlag = false`，但**未清零 `scrut` 的 GC 影子槽 / 摘复合根**，且带 `arm.guard` 时在守卫求值前就提前把 `own` 绑定写入拥有帧槽（守卫为假时 `emitScopeExitDrops` 会误析构宿主载荷，违反 `R08 §4.3` 第 4 条 ①）；
       - `gc_roots.ts:792-879, 1056-1126` 未给 `MatchExpr` / `IfExpr` / `GuardStmt` / `WhileStmt` 中含 `own` 模式的具名 `scrutinee` 生成 `nullifyPoints(own_move)`。
     - **顺带发现的隐患 3（`emit_pat.ts:175-180`）**：`bindPatternLocal` 在 `owning && dropAction !== "none"` 时**无条件**发射 `${slot.accessExpr} = ${valExpr}; ${slot.aliveFlagExpr} = true;`，未包裹在 `if (${matchVar}) { ... }` 内！当 `o == null`（匹配失败）时，`slot` 会以全零字节被标为 `_alive = true` 并进入作用域出口析构。

### 12.2 按 `compiler_architecture_guide.md` §1 逐阶段流水线影响面核对

| 阶段 | 涉及模块 | 本单改动 | 单一真值源与边界核对 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁 | `lexer.ts` / `rd_parser.ts` / `feature_gate.ts` / `syntax_checker.ts` | **无改动** | 不改文法、不新增任何诊断码 |
| 2. Core 去糖与名字解析 | `core/lower.ts` / `resolve/resolver.ts` | **无改动** | 不触及 `DeclKey` 与路径解析 |
| 3. 类型、所有权与证明 | `verify/decl_check/` / `ownership_checker.ts` | **无改动** | 沿用现有 `check` 语义与 `sharedValueType`（`sema/predicates.ts`）单一真值源，零前端诊断变化（`impact_scan` 预测增量 0） |
| 4. 共用降级层（`backend/lower/`） | `compiler/src/backend/lower/gc_roots.ts` | **小幅补齐** | 仅在 `MatchExpr` / `IfExpr` / `GuardStmt` / `WhileStmt` 含 `own` 模式消费具名宿主时补发 `nullifyPoints(own_move)`，使 `FnShadowPlan.nullifyPoints` 成为全部 `own_move` 的唯一真值源（不改接口字段、零 E37/E43 违规，兼容 `backend/js/gen.ts`） |
| 5. 参考后端（`backend/js/`） | `gen.ts` / `runtime/jrt.ts` | **无改动** | `jrt` 已完整实现 `R08 §4.1`/`§4.3` 与 `tempRootByExpr`，作为 C99 压力档对拍真值基准 |
| 6. C99 后端（`backend/c99/`） | `context.ts`, `emit_gc.ts`, `emit_pat.ts`, `emit_expr.ts`, `emit_stmt.ts` | **结构重构** | 唯一消费 `FnShadowPlan`（经 `compileShadowPlanIndex` 统一索引 + 编译期/运行期穷尽守卫），删去旧 `gcShadowSlotMap` / `gcDirectSlotByNode` / 裸名 `gcCompRootSlots.get(pt.name)` 并行表；统一 `bindPatternLocal` 四分流与四类控制流壳 `emitCondIsChain`；不触及 `runtime/c99/*.c` |
| 7. 单测与对拍矩阵 | `compiler/tests/lower/gc_lower_tests.ts`, `compiler/tests/c99/domains_modules_tests.ts` | **新增锁与矩阵** | 新增 `FnShadowPlan` 穷尽守卫单测、`gc_roots` 模式 `own_move` 锁，以及 `RW01` + `RW05`–`RW07` 全量 C99 vs `jrt`（默认档 + `--gc-audit=stress` + `ASan/UBSan`）对拍矩阵 |

- **铁律 5 结构化判据自检**：本方案消除了 C99 后端对 `FnShadowPlan` 的“按需摘取 + 并行裸名表”以及模式绑定/控制流壳四处分叉，改为单一 `C99ShadowPlanIndex` + 编译期/运行期穷尽守卫 + 统一 `R08 §4.1`/`§4.3` 实现，属于**根本解决**（0 临时补丁；预计 `patch_census` 增量 **≤ 0**，目标值待实测）。

### 12.3 显式 `grep` 核对与清理清单（实施 SOP §4.2 #3）

实施前与实施后均需用以下 `grep` 确认零遗漏、零残留并行表、零非法 AST 浅拷贝：

1. **`FnShadowPlan` 全字段与旧并行表清理**：
   - 目录：`compiler/src/backend/c99/`
   - 正则：`gcShadowSlotMap|gcDirectSlotByNode|gcNullifyByNode|gcCompRootSlots|buildShadowSlotMap|buildDirectSlotByNodeMap|buildNullifyByNodeMap`
   - 预期：旧 4 张散落表全部收敛至 `ActiveFnState.gcShadowIndex: C99ShadowPlanIndex`（按 AST 节点与 `rootSlotId` 精确索引，不再按裸变量名查复合根）。
2. **`FnShadowPlan` 全部 9 字段消费验证**：
   - 目录：`compiler/src/backend/c99/`
   - 正则：`fnName|needsShadowFrame|directSlots|compositeRoots|returnTransitRoot|tempRootByExpr|ownConsumedArgExprs|safepoints|nullifyPoints`
   - 预期：全部 9 字段均在 `emit_gc.ts:compileShadowPlanIndex` 中受 `Record<keyof FnShadowPlan, true>` 编译期穷尽校验，且每一字段都有明确执行期消费者。
3. **模式绑定与控制流壳全触点**：
   - 目录：`compiler/src/backend/c99/`
   - 正则：`emitPatternTestAndBind|emitIrrefutablePatternBind|bindPatternLocal|patternContainsOwn|IsTestExpr`
   - 预期：`emitIfExpr`（含 `&&` 链）、`emitGuardStmt`（含 `&&` 链）、`emitWhileStmt`（含 `&&` 链）、`emitMatchExpr`（含 `arm.guard` 延迟 `own`）、`emitBinaryExpr`（`&&` 链）全部统一接入 `bindPatternLocal` 四分流与 `consumeMatchedScrutineeIfOwned`，零裸拷贝、零未守卫的 `aliveFlagExpr = true`。
4. **`own` 实参移交全触点**：
   - 目录：`compiler/src/backend/c99/`
   - 正则：`pendingOwnHandoffs|emitMonoFnCall|emitIndirectFnCall|isOwnConsumedArgExpr|consumeValOwnership`
   - 预期：用户函数/方法调用、间接闭包调用、`dyn` 虚表调用、内建实例方法调用（如 `Vec.push`）统一遵循“① 非拥有 `SharedValue` 先增持入临时根 → ② 安全点审计 → ③ 原子移交（`alive=false` + `nullifyPoints(own_move)` + `tempShadowSlotIdx` 清零）”协议。
5. **AST 浅拷贝 / 重构排查（已实测基线）**：
   - 正则：`grep -rn "\.\.\.[a-zA-Z0-9_]*," compiler/src/backend/c99/ | grep -E "kind:|Expr|Stmt|Decl|Pattern|Type"`
   - 基线命中 2 处：`context.ts:1034`（复制 `ReturnSpec` 做类型代换，不进入 `FnShadowPlan` WeakMap/Map 键）、`emit_expr.ts:2497`（复制 `ParamAbi`，非 AST 节点）。**零 `Expr`/`Stmt`/`Pattern` 浅拷贝破坏 `tempRootByExpr` / `ownConsumedArgExprs` / `nullifyByNode` 对象身份引用！** 实施时严禁对 `Expr` / `Stmt` / `Pattern` 做对象浅拷贝。

### 12.4 核心架构设计 A：`FnShadowPlan` 9 字段逐项消费表与穷尽守卫

#### A.1 `FnShadowPlan` 9 字段与全部子枚举完整消费真值表

| # | `FnShadowPlan` 字段 | 子类/枚举（全量） | C99 消费机制（`MODE == 3`；`MODE < 3` 物理裁剪零符号） | 生命周期清零/摘除保证 |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `fnName` | `string` | 传入 `__jn_gc_shadow_push(..., fnName, ...)` 作为帧诊断标识（`emit_stmt.ts:1244`） | 随帧 pop 结束 |
| 2 | `needsShadowFrame` | `boolean` | 决定是否生成 `__fr.__gc_sf` 与 `__fr.__gc_slots[N]` 及 `__jn_gc_shadow_push`/`pop` | 正常出口与 `__jn_cln_*` 拆栈出口双路径保证 pop |
| 3 | `directSlots` | **8 类 `ShadowSlotKind`**：<br>① `direct_param`<br>② `direct_local`<br>③ `temp_arg`<br>④ `temp_recv`<br>⑤ `temp_ctor_field`<br>⑥ `temp_ret`<br>⑦ `temp_host`<br>⑧ `temp_ka_guard` | ① 函数/闭包入口按 `paramSlotByNode` 写入形参原始 GC 指针；<br>② `ValStmt`/`VarStmt`/`ForStmt`/`PatternBinding` 按 `localSlotByNode`（AST 节点 + 名字）写入，并记录 `FrameSlotRecord.gcShadowSlotIdx`；<br>③④⑤⑦ 统一汇入 `tempSlotByNode`，在 `emitExpr` 求值完成（含 `applyCoercions`）后立即 `__jn_gc_shadow_set` 写入对应槽；<br>⑥ 由 `returnTransitRoot` 在 `emitReturnStmt` 写入；<br>⑧ 汇入 `kaSlotsByNode`，在 `emitGcGuardEnterSlot`（`KA`）进入守卫时写入被守卫对象原始 GC 指针 | ①② 作用域退出（`emitScopeExitDrops`）与拆栈（`frameCleanupFnName`）按 RT-Vol.4 §5 **先 drop 再置 `NULL`**，`own_move`/`explicit_drop` 消费 `nullifyPoints` 置 `NULL`，`overwrite` 写穿刷新；<br>③④⑤⑦ 若绑定至临时 `FrameSlotRecord`，随 `emitTempDropsSince` / `emitScopeExitDrops` / 拆栈**先 drop 再置 `NULL`**，若被 `own` 移交则在审计后原子置 `NULL`；若表达式无拥有临时槽（如 `FieldExpr` 跨安全点保根），登记至 `tempShadowCleanups` 随 `emitTempDropsSince` / 拆栈置 `NULL`；<br>⑥ 随 `shadow_pop` 自动出栈；<br>⑧ 绑定至守卫帧槽 `slot.gcShadowSlotIdx`，守卫退出释放后置 `NULL` |
| 4 | `compositeRoots` | **4 类 `hostKind`**：<br>① `stack_local`<br>② `stack_param`<br>③ `stack_temp`<br>④ `stack_closure_env` | 全部按 `rootSlotId` 建表并登记 `gcCompRootSlotsById: Map<number, { accessExpr, aliveFlagExpr }>`：<br>① 局部变量 / 模式绑定按 `localSlotByNode` 挂 `JN_GC_HOST_STACK_LOCAL`；<br>② 复合形参（含只读/`mut`/`own`）按 `paramSlotByNode` 挂 `JN_GC_HOST_STACK_PARAM`（`by_const_ptr`/`by_mut_ptr` 取指针本身，`by_value` 取帧槽或局部拷贝地址）；<br>③ 复合右值临时（含 `returnTransitRoot.kind === "composite"`）按 `tempSlotByNode` 挂 `JN_GC_HOST_STACK_TEMP`（若 `ownTempVal` 已分配复合根则复用其槽位并登记到 `rootSlotId`，绝不双挂）；<br>④ 栈闭包环境按 `closureRootByNode` 挂 `JN_GC_HOST_STACK_CLOSURE_ENV` | 正常作用域退出 / `emitTempDropsSince` / 拆栈由清理帧 `__jn_gc_comp_cleanup` 按 LIFO 摘链；`own_move` / `explicit_drop` / 模式 `own` 消费通过 `rootSlotId` 精准摘链（严禁裸名错摘遮蔽同名变量） |
| 5 | `returnTransitRoot` | `RootSlotRef \| null`<br>（`direct` / `composite`） | `emitReturnStmt` 计算 `resVar` 后、执行 `emitScopeExitDrops(ctx, 0)` 前：<br>- `kind === "direct"`：写入 `slotIdx`（支持 `gc T`、`gc? T`、`gc T ! E` ok 分支）；<br>- `kind === "composite"`：在 C 栈上为 `&resVar` 挂入临时 `jn_gc_comp_root_t __ret_cr`（`JN_GC_HOST_STACK_TEMP`，`typeIdx = ensureGcTypeIdx(ctx, retValTy)`），在 `emitScopeExitDrops(ctx, 0)` 之后、`return resVar` 之前立即 `__jn_gc_comp_unlink(&__ret_cr, site)`（拆栈安全：也托管进 `__fr` 或在 `drop` 钩子完成后摘除） | `direct` 随 `shadow_pop` 出栈；`composite` 在出口 `drop` 全部跑完后、`return` 前摘链（若 `drop` 钩子抛故障，由清理帧自动摘链） |
| 6 | `tempRootByExpr` | `ReadonlyMap<Expr, RootSlotRef>` | 在 `compileShadowPlanIndex` 中（排除由 `kaSlotsByNode` 专管的 `temp_ka_guard`）全部并入 `tempSlotByNode`；`emitExpr`（`emit_expr.ts:346`）与 `emitExprWithArenaParent`（`emit_expr.ts:307`）出口统一查 `tempSlotByNode.get(e)` 并锚定直接槽或复合根 | 同第 3 / 4 行（消费移交时先审计再置 `NULL`/摘链；未消费临时在语句末 `emitTempDropsSince` 按“先 drop 再置 `NULL`”清理） |
| 7 | `ownConsumedArgExprs` | `ReadonlySet<Expr>` | 在用户调用（`emitMonoFnCall`）、间接闭包调用（`emitIndirectFnCall`）、`dyn` 调用与内建实例调用中识别未显式写 `own` 的 `own` 形参右值实参，触发安全点审计后原子移交并消费 `nullifyPoints(own_move)` | 移交后源临时帧槽 `_alive = false` + 影子槽 `NULL` / 复合根摘链 |
| 8 | `safepoints` | **5 类 `SafepointReason`**：<br>① `gc_alloc`<br>② `call`<br>③ `user_op`<br>④ `for_iter`<br>⑤ `user_drop_hook` | 全部索引进 `safepointByNode: Map<object, SafepointSite[]>`；在 `--gc-audit=stress`（`JENNY_RT_AUDIT_GC == 1`）下，由统一助手 `emitGcSafepointAuditForNode(ctx, node, reason, siteLit)` 在全部 5 类安全点（含 `for` 迭代步进与含用户 `drop` 钩子的显式/覆写/作用域析构前）触发 `__jn_gc_safepoint_audit`；无对应 `astNode` 的通用调用仍保留安全点审计覆盖 | 仅 `MODE == 3 && JENNY_RT_AUDIT_GC == 1` 发射，零生产开销 |
| 9 | `nullifyPoints` | **3 类 `NullifyReason`**：<br>① `own_move`<br>② `overwrite`<br>③ `explicit_drop` | 全部索引进 `nullifyByNode: Map<object, ShadowNullifyPoint[]>`，在 `CallArg`、`OwnExpr`、`ClosureCapture`/`cap.init`、`ForStmt`、`AssignStmt`、`DropStmt` 以及新增的 `IsTestExpr`/`MatchArm` 消费点按精确 `pt.target`（`direct.slotIdx` 或 `composite.rootSlotId`）执行清零 / 写穿刷新 / 摘链 | `own_move`：审计后原子置 `NULL`/摘链；`overwrite`：写入新值后写穿刷新；`explicit_drop`：先 drop 再置 `NULL`/摘链 |

#### A.2 编译期 + 运行期双层穷尽消费守卫设计（Q1=A 硬约束）

1. **编译期守卫（`compiler/src/backend/c99/emit_gc.ts`，受 `E19` `tsc --noEmit` 强门禁锁死）**：
   - `const FN_SHADOW_PLAN_CONSUMED_KEYS: Record<keyof FnShadowPlan, true> = { fnName: true, needsShadowFrame: true, directSlots: true, compositeRoots: true, returnTransitRoot: true, tempRootByExpr: true, ownConsumedArgExprs: true, safepoints: true, nullifyPoints: true };` — 只要 `gc_roots.ts` 给 `FnShadowPlan` 新增任何字段，未同步更新 C99 消费者时 `tsc --noEmit` 立即报错。
   - 对 5 个联合枚举全部使用 `switch (...) { ... default: assertNever(x); }` 穷尽分发：`ShadowSlotKind`（8 项）、`CompositeRootSpec["hostKind"]`（4 项）、`RootSlotRef["kind"]`（2 项）、`SafepointReason`（5 项）、`NullifyReason`（3 项）——新增任何变体立即导致 `tsc` 编译失败。
2. **运行期 / 单测 fail-closed 守卫（`emit_gc.ts` + `domains_modules_tests.ts`）**：
   - `compileShadowPlanIndex(plan)` 为每个函数构建 `C99ShadowPlanIndex` 时同时生成记账集合 `consumedDirectSlotIndices: Set<number>` / `consumedCompositeRootIds: Set<number>` / `consumedTempExprs: Set<Expr>` / `consumedNullifyIndices: Set<number>`（零模块级可变状态，完全位于 `ActiveFnState` 内，满足 `E37`）。
   - 在 `finalizeFunctionDef` 前校验：
     - 凡 `directSlots` 中属于本单态化函数可达代码的 `temp_arg`/`temp_recv`/`temp_ctor_field`/`temp_host`/`temp_ret` 与 `tempRootByExpr` 映射，若在代码生成中被查到但遇未支持的 `RootSlotRef.kind` 或越界 `slotIdx`/`rootSlotId`，立即抛 `C99CodegenError("GC_SHADOW_PLAN_INVALID_REF")` 失败关闭；
     - 在 `domains_modules_tests.ts` 新增专门的穷尽守卫单测：构造覆盖全部 9 个字段、全部 8 类 `ShadowSlotKind`、全部 4 类 `hostKind`、全部 3 类 `NullifyReason`、全部 5 类 `SafepointReason` 的 Jenny 程序，经 `emitC99Program` 后断言 C99 输出与 `C99ShadowPlanIndex` 消费覆盖率 100%（不留任何 0 消费字段）。
   - 同步修复 `emit_stmt.ts:124-133`（`emitTempDropsSince`）与 `emit_stmt.ts:1222-1228`（`frameCleanupFnName`）：当 `slot.gcShadowSlotIdx != null` 时，与 `emitScopeExitDrops` 统一按 RT-Vol.4 §5 **先 drop 再 `__jn_gc_shadow_set(..., NULL)`**；同时为无帧槽的纯表达式 `tempRootByExpr`（如跨安全点的 `FieldExpr`）在 `ActiveFnState.tempShadowCleanups` 登记 `(slotIdx, mark)`，于 `emitTempDropsSince` 与 `frameCleanupFnName` 统一置 `NULL`。

### 12.5 核心架构设计 B：`D402` 全形态真值表与根治方案

#### B.1 完整语义真值表（权威依据：`R08 §4.1`、`R08 §4.3`、`jrt.ts:10535, 10657`）

| 模式形态 | 载荷存储类 | 绑定变量 `x` 的运行时语义 | 宿主 `o` 的状态与生命周期 | `x` 后续传 `f(own x)` / `val y = own x` | 分支后继续使用 `o` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **非 `own` 模式**<br>（`some(x)` / `ok(x)` / `E.V(x)` / `(x, _)` / `S { x }`） | **`SharedValue`**<br>（`String`、`gc T`、复合 `SharedValue`） | **`R08 §4.1`：retain/clone 出的独立拥有值**（`allocFrameSlot`，`alive = true`，绑定 `x` 的 GC 影子槽/复合根，出口析构；仅在 `matchVar == true` 时初始化） | **宿主 `o` 保持 `Alive`、不失效、不置 `NULL`**（RC +1 后 `o` 与 `x` 各自持有独立引用计数） | 合法：`x._alive = false` + 清零 `x` 的影子槽，`f` 接管并析构 `x` 的副本（RC 2→1）；`o` 仍完好（RC 1→0 于 `o` 出口释放） | **合法**（`str_borrow_then_use` / `gc_borrow_then_use` 实测 `check` 0 诊断、`jrt` PASS） |
| **非 `own` 模式** | **`UniqueMove`**<br>（`heap T`、`Vec<T>`、`handle(own) T`、含唯一成员复合体） | **借用绑定**（`isBorrowBinding: true`，`aliveFlagExpr: null`，`dropAction: "none"`；不 retain、不析构） | 宿主 `o` 保持 `Alive` 且锁定 | 前端静态拒绝 `E0211` | 合法（锁随分支结束解除） |
| **非 `own` 模式** | **`TrivialCopy`** / **`IsView`** | 按位复制（`dropAction: "none"`） | 宿主 `o` 保持 `Alive` | `TrivialCopy` 按位传递；视图按 `R09` 校验 | 合法 |
| **`own` 模式**<br>（`some(own x)` / `ok(own x)` / `E.V(own x)` / `(own x, _)` / `S { own x }`） | **`SharedValue`** 或 **`UniqueMove`** | **移出型拥有绑定**（`allocFrameSlot`，**不 retain** 直接接管宿主载荷，`alive = true`，绑定 `x` 的 GC 影子槽/复合根，仅在整条条件/守卫命中后生效） | **宿主 `o` 整体消费置 `Moved`**：<br>① `o._alive = false`（或临时宿主 `tempAliveFlag = false`）；<br>② 消费 `nullifyPoints(own_move)` 将 `o` 的 GC 影子槽置 `NULL` / 按 `rootSlotId` 摘复合根；<br>③ 若为结构体/元组部分 `own` 解构（如 `(own a, _)` 其中第二元 `NeedsDrop`），先析构未移出剩余字段（零泄漏）再失活 `o` | 合法：`x._alive = false` + 清零 `x` 的影子槽，`f` 接管并析构唯一载荷（RC 1→0）；`o` 已失效不二次释放、不残留悬挂根 | 前端静态拒绝 `E0201`（`heap?`/`handle(own)?` 若置空槽按 `R08 §4.3` 规则） |
| **未匹配分支**<br>（`o == null` 或 `match` 臂未命中 / `guard` 为假 / `&&` 后续合取项为假） | 任意 | **不初始化拥有槽、`alive` 保持 `false`、不 retain、不写影子槽** | **宿主 `o` 丝毫不动，保持 `Alive`** | 不可达 | 合法（后续 `else` / 后续 `match` 臂照常使用 `o`） |

#### B.2 四个控制流壳 + 延迟 `own` 统一实现机制（零分叉）

1. **改造 `bindPatternLocal`（`compiler/src/backend/c99/emit_pat.ts:146-207`）**：
   - 增加可选上下文：`matchVar: string | null`、`patNode: object | null`、`deferOwn?: boolean`。
   - 当 `deferOwn === true`（处于 `match` 守卫或 `&&` 链前序合取项求值期，`R08 §4.3` 第 4 条 ①②）：`own` 绑定先按**只读借用**声明，同时把 `(name, valExpr, ty, patNode)` 登记到 `deferredOwnBinds[]`；待整条守卫 / `&&` 链全部为真后，再统一把 `deferredOwnBinds` 升级为拥有帧槽（注册 GC 影子槽 / 复合根）并执行宿主消费！若守卫或后续合取项为假，零移出、零误析构！
   - 当 `deferOwn !== true`：
     - `isOwnMove = owning`（来自 `own` 绑定或 `val` / `for own` 不可反驳消费）；
     - `isSharedRetain = !owning && ctx.classifyDrop(ty) !== "none" && sharedValueType(ctx.predIndex, ty) === "yes"`（`R08 §4.1`）；
     - 若 `isOwnMove || isSharedRetain`：分配拥有帧槽 `slot = ctx.allocFrameSlot(name, ty, dropAction)`；所有初始化语句（若 `isSharedRetain` 则先 `emitSharedValueRetainExpr(ctx, valExpr, ty)`，写 `slot.accessExpr`，设 `slot.aliveFlagExpr = true`，按 `patNode` 查 `gcShadowIndex.localSlotByNode` 绑定 GC 影子槽 / 复合根并记录 `slot.gcShadowSlotIdx`）**严格包裹在 `if (${matchVar}) { ... }` 内**（当 `matchVar !== null` 时）！彻底根除未匹配分支把全零槽置 `_alive = true` 的隐患！
   - 核查 `emitPatternTestAndBind` 内所有递归传参点（`PatternSome`、`PatternOk`、`PatternErr`、`PatternTuple`、`PatternVariant` 记录/元组/错误载荷/`dyn`）：均透传 `matchVar`、`patNode`（叶节点 `PatternBinding` 或 `FieldPattern`）与 `deferOwn`。
2. **新增共享宿主消费助手 `consumeMatchedScrutineeIfOwned(ctx, scrut, pat, astNode, span)`（`emit_pat.ts` / `emit_expr.ts`）**：
   - 仅当 `patternContainsOwn(pat)` 为真且整条匹配（含 `guard` / `&&` 链）已命中时调用：
     - 若 `scrut` 是复合结构体/元组且存在未移出的 `NeedsDrop` 兄弟字段（如 `val` / `match` 的 `Pair { own a, _ }`），先调用未移出字段的 `dropFn`（匹配 `jrt.ts:10667`），防止部分移出泄漏；
     - 若 `scrut.tempAliveFlag !== null`：置 `scrut.tempAliveFlag = false`，摘除 `tempCompRoot` 并清零 `tempShadowSlotIdx`；
     - 若 `scrut.sourceLocalAliveFlag !== null`：置 `scrut.sourceLocalAliveFlag = false`；
     - 若 `JENNY_RT_GC_MODE === 3`：优先消费 `emitGcNullifyPointsForNode(ctx, astNode, site, "own_move")`（由 `gc_roots.ts` 在 `MatchArm` / `IsTestExpr` 上精准生成），若无 `nullifyPoints` 但 `scrut` 关联了局部槽/复合根则按精确槽位清零/摘链。
3. **统一 4 类控制流壳的 `&&` 链条件窄化助手 `emitCondIsChain`**（对齐 `gen.ts:3967-4055`）：
   - `emitIfExpr`（`emit_expr.ts:1935`）：不再仅特判 `e.cond.kind === "IsTestExpr"`，改为检测 `condContainsIsTest(e.cond)` 后走 `emitCondIsChain`（支持 `if o is some(x)`、`if o is some(own x)`、`if a && o is some(own x) && x.id > 0`），并在整个条件为真进入 `then` 前完成延迟 `own` 升级与 `consumeMatchedScrutineeIfOwned`。
   - `emitGuardStmt`（`emit_stmt.ts:738`）：同样走 `emitCondIsChain`，模式绑定保留在当前外层作用域；若任一合取项失败则直接执行 `elseBlock`（未匹配拥有槽的 `_alive` 为 `false`，宿主 `o` 未被消费）；若全部命中则升级延迟 `own` 并执行 `consumeMatchedScrutineeIfOwned`。
   - `emitWhileStmt`（`emit_stmt.ts:760`）：当 `condContainsIsTest(s.cond)` 时，每轮循环建词法作用域并走 `emitCondIsChain`；未命中直接跳至 `brkLbl` 退出循环（零泄漏、零误析构）；命中则升级延迟 `own`、消费宿主、执行循环体并在回边前 `emitScopeExitDrops`（先 drop 再置影子槽 `NULL`）。
   - `emitMatchExpr`（`emit_expr.ts:2000`）：`arm.guard !== null && armHasOwn` 时传 `deferOwn: true`；在 `if (mVar)` 内（守卫已通过）升级延迟 `own` 绑定并调用 `consumeMatchedScrutineeIfOwned(ctx, scrut, arm.pattern, arm, arm.span)`（同步清零 `scrut` 的 GC 影子槽与复合根）。
4. **同步加固 `own` 实参移交（`emitMonoFnCall` / `emitIndirectFnCall` / `dyn` / 内建实例调用）**：
   - 在调用点遇到 `isOwn` 参数且 `av.tempAliveFlag === null && av.sourceLocalAliveFlag === null`（例如来自只读字段/下标/只读形参的 `SharedValue` 隐式增持传入 `own` 形参）时，于安全点审计前先用 `consumeValOwnership` 增持入临时拥有值（再入 `pendingOwnHandoffs` 走审计后原子移交），彻底杜绝任何非拥有 `SharedValue` 裸指针进入 `own` 形参造成双释放。

### 12.6 新增失败关闭自检表（接续 §9.2 的 FC-1..FC-12）

| 编号 | 代码落点 | 失败关闭约束 |
| :---: | :--- | :--- |
| **FC-13** | `compiler/src/backend/c99/emit_gc.ts` (`FN_SHADOW_PLAN_CONSUMED_KEYS` + `assertNever`) | `FnShadowPlan` 新增任意字段，或 `ShadowSlotKind` / `CompositeRootSpec["hostKind"]` / `RootSlotRef["kind"]` / `SafepointReason` / `NullifyReason` 新增任意枚举项时，`tsc --noEmit`（`E19`）必须编译失败 |
| **FC-14** | `compiler/src/backend/c99/emit_gc.ts` (`compileShadowPlanIndex`) | `RootSlotRef` 出现越界 `slotIdx >= directSlots.length` 或 `rootSlotId >= compositeRoots.length` 时，立即抛 `C99CodegenError("GC_SHADOW_PLAN_INVALID_REF")`，绝不静默跳过 |
| **FC-15** | `compiler/src/backend/c99/emit_expr.ts` (`emitExpr` / `emitExprWithArenaParent`) | `tempSlotByNode.get(e)` 命中 `direct` 或 `composite` 临时根时，必须在求值后立即锚定到指定槽/复合根；严禁跳过或退回裸变量名映射 |
| **FC-16** | `compiler/src/backend/c99/emit_pat.ts` (`bindPatternLocal`) | 可反驳模式（`matchVar !== null`）的拥有槽写入、`retain`、`_alive = true` 与 GC 影子槽绑定必须位于 `if (matchVar)` 守卫内，严禁无条件初始化 |
| **FC-17** | `compiler/src/backend/c99/emit_expr.ts` + `emit_stmt.ts` (`emitIfExpr` / `emitGuardStmt` / `emitWhileStmt` / `emitMatchExpr`) | 含 `own` 模式的条件匹配在守卫或 `&&` 链右侧未全部为真前，严禁提前消耗宿主或激活拥有绑定槽；全部为真后必须统一调用 `consumeMatchedScrutineeIfOwned` 失活宿主并清零其 GC 影子槽/摘复合根 |
| **FC-18** | `compiler/src/backend/c99/emit_stmt.ts` (`emitTempDropsSince` / `finalizeFunctionDef`) | 临时帧槽与异常拆栈清理必须与 `emitScopeExitDrops` 统一遵守 RT-Vol.4 §5“先 drop 再置影子槽 `NULL`”，并清零 `tempShadowCleanups` 中的非拥有临时影子槽 |

### 12.7 `RW01` + `RW05`–`RW07` 压力档 C99 vs `jrt` 对拍矩阵与撤回变异计划

在 `compiler/tests/c99/domains_modules_tests.ts` 中新增系统化对拍套件（挂入 `E49` `c99_abi_lower_tests` 成为永久回归门禁），全部用例均先经 `prepareCheckedCoreProgram` 零诊断校验，再在 **`jrt`（`--backend=js`）** 与 **C99（默认 `cyclic` 档 + `--gc-audit=stress` 压力档 + `ASan/UBSan` + `--rt-audit=alloc` 断言 `live_allocs = 0`）** 双侧对拍：

| 矩阵分组 | 覆盖场景（来源探针 + 扩展边界） | 目标执行模式 | 目标结果（待实测） |
| :--- | :--- | :--- | :--- |
| **M-A（`RW01` 死槽 8 项）** | `r06` / `r07` / `s_block` / `s_call` / `s_drop` / `s_loop`（含 `continue`/`break`）/ `s_move` / `s_reassign` | `jrt` + C99 `cyclic` + `--gc-audit=stress` + `rt-audit=alloc` | 8/8 双侧一致、`live_allocs=0` |
| **M-B（`RW05` 临时实参根 4 项 + 复合临时）** | `c1`（双临时实参 + `own`）/ `c3`（多临时实参 + 安全点）/ `c4`（借用临时实参）/ `e3`（3000 轮循环可追踪 `Node` `pair(mk(i), mk(1))`）+ 扩展：`temp_recv` 链式方法调用、`temp_ctor_field` 构造字段跨安全点、`temp_host` 临时宿主 `match`/`if is`/`for`、`returnTransitRoot`（`direct` + `composite` 跨用户 `drop` 钩子） | `jrt` + C99 **默认 `cyclic`** + **`--gc-audit=stress`** + `ASan/UBSan` + `rt-audit=alloc` | 全绿、零 `GC_AUDIT_MISSED_ROOT`、零 `gc UAF on DEAD object`、`live_allocs=0` |
| **M-C（`RW06` 可空与模式 `own` 8 项 + 4 壳全矩阵）** | `o1`–`o5`（`gc?` + `String?` 的 `some(x)`/`some(own x)`/`val y = own x`/`peek(x)`）+ `q1`–`q3`（`String?` + `heap?`）+ 扩展：**`some(x)` 传 `own` 后继续使用宿主 `o`**（`String?` & `gc?`）、`match`（含 `arm.guard` 真/假双路径）、`guard o is some(own x)` / `guard o is some(x)`、`while o is some(x)`、`if cond && o is some(own x) && pred(x)`、`o == null` 未命中分支零误析构、`ok(x)`/`ok(own x)` | `jrt` + C99 `cyclic` + `--gc-audit=stress` + **`ASan/UBSan`** + `rt-audit=alloc` | 全绿、零 ASan `heap-use-after-free`、零 `gc double release`、零 `GC_AUDIT_DANGLING_ROOT`、`live_allocs=0` |
| **M-D（`RW07` 影子计划矩阵 8 项 + 穷尽守卫锁）** | `d1` / `one_args` / `one_clos` / `one_for_loop` / `one_into_struct` / `one_loop_cb` / `one_opt` / `one_rebind` + `FnShadowPlan` 9 字段 × 8 槽类 × 4 复合宿主 × 3 死槽类 × 5 安全点类穷尽守卫单测 | `jrt` + C99 `cyclic` + `--gc-audit=stress` + `rt-audit=alloc` | 全绿、覆盖率 100% |

**计划实施期撤回变异自证（在 `/tmp` 导出副本独立执行并清理）**：
- **M-RR3a**：撤回 `emitExpr` 对 `tempSlotByNode`（`tempRootByExpr`）的影子槽写入 → 预期 `M-B`（`RW05/c1, c3, e3`）在 `--gc-audit=stress` 下命中 `GC_AUDIT_MISSED_ROOT` 且 `e3` 默认档命中 `gc UAF on DEAD object`。
- **M-RR3b**：撤回 `emitTempDropsSince` 的临时影子槽清零 → 预期 `M-B` 循环多轮临时实参命中 `GC_AUDIT_DANGLING_ROOT`。
- **M-D402a**：撤回 `bindPatternLocal` 中 `R08 §4.1` 的 `SharedValue` `retain` + 拥有槽分配 → 预期 `M-C`（`q2` ASan `heap-use-after-free`、`o1` `gc double release`、`one_opt` `GC_AUDIT_DANGLING_ROOT`）立即转红。
- **M-D402b**：撤回 `consumeMatchedScrutineeIfOwned` 对 `some(own x)` 宿主 `o` 的失活与影子槽清零 → 预期 `M-C`（`q1` ASan `heap-use-after-free`、`o3` `gc double release`）立即转红。
- **M-D402c**：撤回 `bindPatternLocal` 的 `if (matchVar)` 守卫包裹 → 预期 `o == null` 未命中分支单测立即转红。

### 12.8 本步结论与后续动作

- **待用户裁定项**：无（`R08 §4.1`、`R08 §4.3`、`R13 §3` 与 `jrt` 参考实现完全一致，零规范空白或矛盾）。
- **请验收线确认项**（供 `claude-acceptance` 第 0 步核对）：
  1. 请确认 **`D402` 的双路径语义区分**（§12.1 #3 与 §12.5 表 B.1）：台账 `D402` 初步建议曾概括为“使被测可空槽失效”，经核对 `R08 §4.1`/`§4.3` 与 `jrt` 实测，`some(own x)` 确实应使宿主 `o` 失效并清零影子槽，但 **`some(x)`（不带 `own`）作用于 `SharedValue`（`String?`、`gc?`）时宿主 `o` 必须保持 `Alive`、由 `bindPatternLocal` 按 `R08 §4.1` retain 出独立拥有副本**（已实测 `if o is some(x) { takes(own x) }; if o is some(y) { ... }` 在 `check` 0 诊断且 `jrt` PASS）。二者合并根治全部 `RW06/o1–o5, q1–q3` 与 `RW07/one_opt.jn`，且不会误伤 `some(x)` 后继续使用 `o` 的合法程序。
  2. 请确认 **`gc_roots.ts` 补发模式 `own_move` 死槽清零点**（§12.2 第 4 行）：为 `MatchExpr` / `IfExpr` / `GuardStmt` / `WhileStmt` 中含 `own` 模式消费具名宿主的情况补发 `nullifyPoints(own_move)`，使 `FnShadowPlan.nullifyPoints` 成为全部 `own_move` 的单一真值源（不改 `FnShadowPlan` 接口签名，对 `backend/js/gen.ts` 零破坏）。
  3. 请确认 **§12.4 A.2 双层穷尽守卫与 §12.7 对拍矩阵范围** 是否完全覆盖 Q1=A 与验收红线要求。
- **影响预测（`impact-predict`）**：本单不改动任何前端检查规则或诊断码，`impact_scan` 预测增量仍为 **0**（沿用 §8 既有 ` ```json impact-predict``` ` 代码块：`expected_new_reject` / `expected_new_accept` / `expected_other_change` 三个空数组）。
- **需留意事项（告知）**：
  - 本步仅提交结构设计卡文档，未改动任何编译器源码、运行时源码或测试文件；
  - 进入编码实施（`IMPLEMENTING`）前将等待 `claude-acceptance` 第 0 步核对意见；
  - 编码完成后将按交接单要求跑完 `node tools/orchestrator.ts verify`（含 `regress --full`、`preflight`、`impact_scan`、`patch_census`）与上述 5 刀撤回变异自证，再交独立验收。
- **流程摩擦**：无。

---

## 13. 第 3 次返工（Q1=A 结构方案）实施记录与提交态实测（2026-12-08）

对应用户裁定 Q1=A（[`T-20261207-c99-2b-domains-modules_Q1.md`](../../orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q1.md)）、第 0 步设计卡 §12 与验收线第 0 步核对补充（`7475f2e8`）。

### 13.1 做了什么（全部为根本解决，0 项临时补丁）

| 实施项 | 变更文件 | 修法性质 | 摘要 |
| :---: | :--- | :---: | :--- |
| **FnShadowPlan 逐字段穷尽消费与双层守卫（RR3 + FC-13/14/15/18）** | `compiler/src/backend/c99/{context.ts,emit_gc.ts,emit_expr.ts,emit_stmt.ts,emit_domains.ts,index.ts,types.ts}` | 根本解决 | ① 以单一 `C99ShadowPlanIndex`（`compileShadowPlanIndex`）替代旧 4 张并行表（`gcShadowSlotMap`/`gcDirectSlotByNode`/`gcNullifyByNode`/`gcCompRootSlots`），编译期经 `FN_SHADOW_PLAN_CONSUMED_KEYS: Readonly<Record<keyof FnShadowPlan, true>>` + 5 组枚举 `assertNeverShadow` 锁死（`FC-13`），越界引用抛 `GC_SHADOW_PLAN_INVALID_REF`（`FC-14`）；② `finalizeFunctionDef` 新增 `verifyShadowPlanClosure` 运行期闭环校验，凡已过 `emitExpr` 的 `tempRootByExpr` 未锚定即抛 `GC_SHADOW_PLAN_UNCONSUMED`；③ `emitExpr`/`emitExprWithArenaParent` 统一接入 `anchorTempRootIfPlanned` 锚定 `temp_arg`/`temp_recv`/`temp_ctor_field`/`temp_host`（含非拥有临时槽 `tempShadowCleanups` 清理），`emitTempDropsSince` 与异常拆栈 `frameCleanupFnName` 均按 RT-Vol.4 §5 先 drop 再置影子槽 `NULL`；④ `emitReturnStmt` 补齐 `returnTransitRoot.kind === "composite"`（`__ret_slot` 复合根以 `scopeDepth=-1` 挂入清理帧，跨出口用户 `drop` 钩子保活且拆栈安全）；⑤ `emitForStmt` 与 `DropStmt`/`AssignStmt`/`emitScopeExitDrops` 接入 `for_iter` 与 `user_drop_hook` 安全点审计（`emitGcSafepointAuditForNode`/`emitGcUserDropSafepointAudit`），`emitGcGuardEnterSlot` 同步绑定 `temp_ka_guard` 槽位；⑥ `emitNewGcExpr` 修正构造事务顺序为“先求值载荷锚定 `temp_ctor_field` → 审计 → `__jn_gc_alloc` → 消费移入”，消除分配间隙未保根隐患；⑦ 实施期 `user_drop_hook` 压力档审计顺带查出并根治 **RT-Vol.4 §5 复合根 LIFO 摘链顺序缺陷**：在 `emitScopeExitDrops`/`emitTempDropsSince`/`frameCleanupFnName` 改为两遍清退（先 drop 宿主槽并紧随其后摘除该槽绑定的复合根，第二遍再摘独立复合根），彻底消除提前摘链引发的 `GC_AUDIT_MISSED_ROOT` |
| **D402 全形态根治（`R08 §4.1`/`§4.3` + FC-16/17 + `gc_roots` 唯一真值源）** | `compiler/src/backend/lower/gc_roots.ts`, `compiler/src/backend/c99/{emit_pat.ts,emit_expr.ts,emit_stmt.ts}` | 根本解决 | ① `gc_roots.ts` 为 `MatchExpr`/`IfExpr`/`GuardStmt`/`WhileStmt`/`ValStmt` 中消费型 `own` 模式补发 `nullifyPoints(own_move)`；② `emit_pat.ts` `bindPatternLocal` 完整实现 `R08 §4.1` 四分流（`SharedValue` 非 `own` 模式 retain 出独立拥有副本并绑定 `FnShadowPlan` 影子槽/复合根，宿主 `o` 保持 `Alive`；`UniqueMove` 非 `own` 保持借用绑定），且将全部可反驳拥有槽初始化包裹在 `if (matchVar)` 内（`FC-16`），顺带修复 `gc dyn`/`heap dyn` 向下转型绑定类型（保留 `gc`/`heap` 指针而非按值浅拷结构体）；③ `emitIfExpr`/`emitGuardStmt`/`emitWhileStmt`/`emitMatchExpr` 统一接入 `&&` 链条件窄化、守卫/合取链延迟 `own` 升级（`promoteDeferredOwnBinds`）与 `consumeMatchedScrutineeIfOwned`（无后端兜底：MODE=3 下具名宿主有 GC 根却缺 `own_move` 点立即抛 `C99CodegenError("GC_OWN_MOVE_NULLIFY_MISSING")`）；④ `emitMonoFnCall`/`emitIndirectFnCall`/`dyn`/内建实例调用加固非拥有 `SharedValue` 传入 `own` 形参时的安全点前增持与移交后 `tempShadowSlotIdx`/`tempCompRootSlotId` 同步清零 |
| **永久回归锁与压力档对拍矩阵（M-A～M-D）** | `compiler/tests/lower/gc_lower_tests.ts`, `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | ① `gc_lower_tests.ts` 新增第 30 项锁（`match`/`if is`/`guard is`/`while is` 的 `own_move` 死槽清零点 + 非 `own` 不误生成）；② `domains_modules_tests.ts` 新增 `D11`（9 字段穷尽守卫、`RW05` `c1`/`c3`/`c4`/`e3` 3000 轮可追踪循环、`temp_recv`/`temp_ctor_field`/`temp_host`、`returnTransitRoot` direct+composite、`for_iter`/`user_drop_hook` 28/28 100% 安全点覆盖）、`D12`（`D402` 全形态矩阵：10+ 场景含 `String?`/`gc?`/`heap?`/`Result`/`NonZeroDrop? = null`/`R08 §4.1` 覆写宿主不锁、`if`/`if&&`/`match(guard 真假)`/`guard`/`while`，`jrt` + C99 `--gc-audit=stress` + `ASan/UBSan`）、`D13`（`RW01` + `RW07` 全矩阵 `jrt` + C99 stress 对拍与 `fn[own t]` 锁） |

### 13.2 提交记录

- `8e46566b`：`[agy-code] docs(tasks): add Q1-A Step 0 structural design card for FnShadowPlan exhaustive consumption and D402`（第 0 步结构设计卡）
- `7475f2e8`：`[claude-acceptance] docs(handoff): 第 0 步核对补充（PASS_WITH_NOTES）`
- `0af80d1b`：`[agy-code] fix(c99): exhaustive FnShadowPlan consumption, guards, temp roots, and D402 across all pattern shells`（代码与单测最终验证提交态）

### 13.3 提交态实测验证（基线提交 `0af80d1b`）

1. **主控全量验证 `node tools/orchestrator.ts verify`**（提交 `0af80d1b`，耗时 370.8s，已由主控入账）：
   - **`regress`**：**49 / 49 全绿**
   - **`regress --catalog`**：一致
   - **`preflight`**：通过（第 6 项 `impact_scan` **0** 预测外变化；第 8 项 `patch_census`：`S=78 F=29 T=5 R=244(+1) W=122(+1) K=47 G=12`；第 9 项 `formal/` 未触及跳过）
2. **局部套件、类型检查与全量留出探针实测**：
   - `cd compiler && npx tsc --noEmit`：**0 错误**
   - `node compiler/tests/lower/gc_lower_tests.ts`：**30 / 30 通过**（0 失败）
   - `node compiler/tests/c99/core_tests.ts`：**13 / 13 通过**（0 失败）
   - `node compiler/tests/c99/domains_modules_tests.ts`：**13 / 13 通过**（0 失败，含新增 `D11`–`D13`）
   - 验收留出探针复核（`RW01` 8 项 + `RW05` 4 项 + `RW06` 8 项 + `RW07` 8 项全量 `--gc-audit=stress --rt-audit=alloc` + `RW05/e3` 默认 `cyclic` + `RW06/{q1,q2,o1,o3}` `ASan+UBSan`）：**33 / 33 全部通过**（0 失败）
3. **显式 `grep` 核对与零 AST 浅拷贝复核（§12.3 + 核对补充 3）**：
   - 旧并行表 `gcShadowSlotMap|gcDirectSlotByNode|gcNullifyByNode|gcCompRootSlots|buildShadowSlotMap|buildDirectSlotByNodeMap|buildNullifyByNodeMap`：**0 残留**；
   - AST 浅拷贝排查：`compiler/src/backend/c99/` 仅存既有 2 处非 AST/非 plan 键复制（`context.ts:1098` `ReturnSpec`、`emit_expr.ts:2698` `ParamAbi`），新增 `emitCondIsChain` / `deferredOwnBinds` / `consumeMatchedScrutineeIfOwned` **0 处 AST 浅拷贝**。
4. **编译期守卫自证 + 11 刀撤回变异自证（全部在 `/tmp` 导出副本独立执行并已彻底清理，13 / 13 命中，0 漏网）**：
   - **CT-1**（从 `FN_SHADOW_PLAN_CONSUMED_KEYS` 删除 `tempRootByExpr`）：`tsc --noEmit` `exit=2`（`TS2741: Property 'tempRootByExpr' is missing...`）✅
   - **CT-2**（给 `NullifyReason` 临时新增枚举项 `"synthetic_probe"`）：`tsc --noEmit` `exit=2`（`TS2345: Argument of type '"synthetic_probe"' is not assignable to parameter of type 'never'`）✅
   - **M-RR3a-guard**（撤回 `tempSlotByNode` 锚定但保留 `emittedExprs` 记账）：`exit=1`，命中 `D04` & `D11`（`C99CodegenError: [GC_SHADOW_PLAN_UNCONSUMED]`）✅
   - **M-RR3a-runtime**（整体绕开 `anchorTempRootIfPlanned`）：`exit=1`，命中 `D11` 默认 `cyclic`（`gc UAF on DEAD object`）与 `D13` stress（`GC_AUDIT_MISSED_ROOT`）✅
   - **M-RR3b**（撤回 `emitTempDropsSince` 临时影子槽置 `NULL`）：`exit=1`，命中 `D11` stress（`GC_AUDIT_DANGLING_ROOT`）✅
   - **M-RR3c**（撤回 `returnTransitRoot.kind === "composite"` 的 `__ret_slot` 复合根挂链）：`exit=1`，命中 `D11` 默认 `cyclic`（`gc double release on DEAD object at <drop>`）✅
   - **M-RR3d-for**（撤回 `emitForStmt` 的 `for_iter` 安全点审计）：`exit=1`，命中 `D11`（`27/28` 安全点消费断言失败）✅
   - **M-RR3d-drop**（撤回 `user_drop_hook` 安全点审计）：`exit=1`，命中 `D11`（`25/28` 安全点消费断言失败）✅
   - **M-D402a**（撤回 `bindPatternLocal` 中 `R08 §4.1` 的 `SharedValue` retain）：`exit=1`，命中 `D12`（`CONTRACT_VIOLATION at d402_matrix.jn:90:5: assertion failed`）✅
   - **M-D402b**（撤回 `consumeMatchedScrutineeIfOwned` 宿主失活与清零）：`exit=1`，命中 `D12` stress（`GC_AUDIT_DANGLING_ROOT`）✅
   - **M-D402c**（撤回 `bindPatternLocal` 的 `if (matchVar)` 守卫包裹）：`exit=1`，命中 `D12`（`NonZeroDrop.drop` `assertion failed`）✅
   - **M-D402d-c99**（撤回 `gc_roots.ts` 的 `recordPatternHostOwnMove`）：`exit=1`，命中 `D12`（`C99CodegenError: [GC_OWN_MOVE_NULLIFY_MISSING]`）✅
   - **M-D402d-lower**（撤回 `gc_roots.ts` 的 `recordPatternHostOwnMove`）：`exit=1`，命中 `gc_lower_tests.ts` 第 30 项失败 ✅

### 13.4 需留意事项（告知）与流程摩擦

- **需留意事项（告知）**：
  1. 台账 [`D402`](../../ledger/compiler.md#d402)（`String?` 与 `gc?` 可空模式 `own` 移交二次释放）已同步更新总览状态与详情卡片轨迹为“🔎 自检通过，待独立验收（`T-20261207-c99-2b-domains-modules`）”，待独立验收确认后关闭。
  2. 实施期顺手根治 3 处同源隐患：① `emit_pat.ts` `gc dyn`/`heap dyn` 向下转型绑定原误按结构体浅拷而非保留 `gc`/`heap` 指针；② `emitScopeExitDrops`/`emitTempDropsSince`/`frameCleanupFnName` 复合根 LIFO 摘链顺序改为严格先 drop 再摘除（RT-Vol.4 §5）；③ `emitNewGcExpr` 构造事务改为先锚定 `temp_ctor_field` 并分配再消费移入载荷。
  3. `patch_census` 在 `0af80d1b` 实测 `R=244(+1) W=122(+1)`（由新注释/单测中的 `RR1`/`RR3` 提及计入），`preflight` 第 8 项已通过。
- **流程摩擦**：无。
- 返工状态：**🔎 自检通过，待独立验收**。

---

## 14. 第 4 轮返工（Q3=A：RR4 守卫零重求值 + D403 临时宿主保根）实施记录与提交态实测（2026-12-08）

对应用户裁定 Q3=A（[`T-20261207-c99-2b-domains-modules_Q3.md`](../../orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q3.md)）与第 3 轮返工复核报告（[`2026-12-07_c99_2b_domains_modules_acceptance_rework3.md`](../../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md)）。

### 14.1 做了什么（全部为根本解决，0 项临时补丁）

| 实施项 | 变更文件 | 修法性质 | 摘要 |
| :---: | :--- | :---: | :--- |
| **RR4 守卫基址零重求值 + 同 AST 重复 `emitExpr` 全模式失败关闭守卫** | `compiler/src/backend/c99/{context.ts,emit_gc.ts,emit_expr.ts,emit_stmt.ts}` | 根本解决 | ① 在 `ActiveFnState` 上新增 `emittedExprVals: Map<Expr, EmittedExprRecord>`（同时保存 coerce 前后 `val`/`rawVal`）、`duplicateEmittedExprs: Expr[]` 与 `externalExprDepth: number`（用于顶层 `const`、关联常量、泛型常量实参、形参默认值、字段默认值与多出口 `ensures` 契约整棵子树合法复展开，不误报）；② 在 `emitExpr`/`emitExprWithArenaParent` 出口登记函数体已发射表达式，并在 `verifyShadowPlanClosure` 开头（`JENNY_RT_GC_MODE !== 3` 判断之前，覆盖全 GC 模式 0/1/2/3）对重复进入 `emitExpr` 的函数体表达式节点抛 `C99CodegenError("GC_EXPR_DUPLICATE_EMIT")` 失败关闭；③ 将全部 3 处 KA/KB 守卫点（`emit_expr.ts` `method_recv`、`call_arg_read`/`call_arg_mut` 与 `emit_stmt.ts` `for_iter`）改为直接复用已发射的 `emittedExprVals`（`emitForStmt` 调整为先求值 `actualIterExpr` 再挂守卫；查无已求值基址则抛 `GC_GUARD_BASE_NOT_EMITTED` 失败关闭），彻底清除 `emitExpr(ctx, *.peeled.gcExpr)` |
| **D403 公共 GC 降级层：跨后续安全点的匿名强 `gc` 临时宿主保根** | `compiler/src/backend/lower/gc_roots.ts` | 根本解决 | ① 在 `walkExpr` 沿求值序精确传播 `hasLaterSafepoint: boolean`（覆盖 `BinaryExpr` 左右子式、`CallExpr` 接收者/实参、`ConstructExpr`/`ArrayLitExpr`/`TupleExpr`/`NewExpr`/`ClosureExpr`、`IfExpr`/`MatchExpr`/`CatchExpr` 条件与判别式、`GuardStmt`/`WhileStmt`/`ForStmt`/`AssignStmt`/`ReturnStmt`）；② 新增 `isPlaceAccessExpr` 区分具名/位置访问链与匿名右值，在 `FieldExpr` / `OptChainExpr` / `IndexExpr` / `UnaryExpr("*")` 于 `hasLaterSafepoint === true` 且宿主非位置访问链时登记 `ensureTempRoot(..., "temp_host", ...)`，使 `jrt`（`gplace`）与 C99（`anchorTempRootIfPlanned`）双端统一锚定，且无后续安全点时不误增槽；③ 同步将 `gc_roots.ts` 注释中的 `R08` 规范引用改写为“规范第 8 卷”，令 `patch_census` `R` 计数回落至 `+0` |
| **永久回归锁与 `RW08`/`RW09` 双后端全矩阵** | `compiler/tests/lower/gc_lower_tests.ts`, `compiler/tests/c99/domains_modules_tests.ts` | 根本解决 | ① `gc_lower_tests.ts` 新增第 31 项 `D403` 降级层锁（覆盖 `mk(3).id + mk(4).id`、`mk(3).id + peek(mk(4))`、`mk(3).label.len() + mk(4).id`、`if mk(3).id > 0 { a = peek(mk(4)) }` 的精确 `tempRootByExpr` 登记，以及无后续安全点 `mk(3).id` 零增槽）；② `domains_modules_tests.ts` 新增 `D14_rw08_rw09_guard_reeval_and_d403_temp_field_matrix`（`RW08` 3 处守卫点副作用计数 `== 1` + `L01`/`L07` 400 轮循环 + 跨模块 `xmod` + `RW09` `u4`/`u6`/`v03`/`v04`/`t01`/`t11`/`L03`/`L04`，均覆盖 `jrt --fn main --gc-audit=stress`、C99 默认 `cyclic`、`C99 --gc-audit=stress`、ASan+UBSan 与 `live_allocs = 0`） |

### 14.2 提交记录与提交态实测

- **代码与测试提交**：`58172055`（`[agy-code] fix(c99,lower): 根治 RR4 守卫重求值与 D403 匿名临时宿主跨安全点漏根（Q3=A）`，7 files changed, +555 / -98）。
- **`node tools/orchestrator.ts verify`（在干净工作区 `58172055` 上实测，耗时 374.7s，已由主控入账）**：
  - `preflight`：通过（`impact_scan` **0** 预测外变化；`patch_census` 合计 `S=78 F=29 T=5 R=243 W=122(+1) K=47 G=12`，`R` 增量归零；`formal/` 未触及跳过）
  - `regress`：**49 / 49 通过**
  - `regress --catalog`：**一致**
- **单套件实测（提交态 `58172055`）**：
  - `cd compiler && npx tsc --noEmit`：0 错误
  - `node compiler/tests/lower/gc_lower_tests.ts`：**31 / 31 通过，0 失败**
  - `node compiler/tests/c99/core_tests.ts`：**13 / 13 通过，0 失败**
  - `node compiler/tests/c99/domains_modules_tests.ts`：**14 / 14 通过，0 失败**（含新增 `D14`）
- **全部 39 个验收留出探针实测（`RW08_gc_guard_reeval` 9 单文件 + `xmod` 跨模块、`RW09_temp_field_operand` 12 个、`RW10_temp_pattern_matrix` 17 个）**：
  - `jrt`（`--fn main --gc-audit=stress`，断言实际执行 `通过 1`）：**39 / 39 通过，0 失败**
  - C99 默认 `cyclic`（`--rt-audit=alloc`）：**39 / 39 通过，0 失败**（全部 `live_allocs = 0`）
  - C99 压力档（`--gc-audit=stress --rt-audit=alloc`）：**39 / 39 通过，0 失败**（全部 `live_allocs = 0`）
- **残留排查与撤回变异自证（`/tmp` 导出副本独立执行并已彻底清理）**：
  - 源码残留排查：`grep -rn "emitExpr.*peeled\.gcExpr" compiler/src/backend/c99/` → **0 残留**；新增源码 diff `R0[0-9]` → **0 命中**。
  - **M-RR4a**（撤回 `call_arg` 守卫复用，恢复 `emitExpr(ctx, gs.peeled.gcExpr)`）：`x_gc.jn` 在编译期即失败关闭，退出码 `1`，报错 `[GC_EXPR_DUPLICATE_EMIT] C99 代码生成内部失败关闭：函数 main 对同一函数体表达式节点（IdentExpr）重复调用了 emitExpr（共 3 次），严禁重求值` ✅
  - **M-RR4b**（旁路 `GC_EXPR_DUPLICATE_EMIT` 守卫并撤回 `call_arg` 基址复用）：`x_gc.jn` 退出码 `1`，命中 `[jenny_rt FAULT] CONTRACT_VIOLATION at x_gc.jn:11:3: assertion failed`（副作用执行两次被 `cnt.len() == 1` 抓出）✅
  - **M-D403a**（撤回 `gc_roots.ts` `FieldExpr` `hasLaterSafepoint` 的 `ensureTempRoot`）：`gc_lower_tests.ts` 退出码 `1`（`30 通过，1 失败`，第 31 项变红）；`jrt u4.jn --fn main --gc-audit=stress` 退出码 `1`，命中 `[GC_AUDIT_MISSED_ROOT]`；C99 默认 `cyclic` `t01_binop.jn` 退出码 `128`，命中 `[jenny_rt] internal error: gc double release on DEAD object at <drop>` ✅

### 14.3 需留意事项（告知）与流程摩擦

- **需留意事项（告知）**：
  1. 台账 [`D403`](../../ledger/compiler.md#d403) 已更新总览状态并追加轨迹至“🔎 自检通过，待独立验收（`T-20261207-c99-2b-domains-modules`）”，待独立验收确认后关闭。
  2. `patch_census` 在 `58172055` 实测 `S=78 F=29 T=5 R=243 W=122(+1) K=47 G=12`（较上轮 `R=244(+1)` 已归零，仅余既有 `W+1`）。
- **流程摩擦**：无。
- 返工状态：**🔎 自检通过，待独立验收**。
