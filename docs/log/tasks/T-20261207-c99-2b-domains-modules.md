# T-20261207-c99-2b-domains-modules：C99-2b 四类高级同步存储域、多模块 `.jni → .h` 防火墙与 `jrt` 结构体记录模式补齐（关闭 `D79` / `D138`）

- **任务 ID**：`T-20261207-c99-2b-domains-modules`（编排批次 `B-20261207-c99-2b-domains-modules`）
- **阶段**：第 0 步结构设计卡（`STEP0_IMPL`，不写实现代码）
- **工作分支**：`orch/T-20261207-c99-2b-domains-modules`
- **基准 `HEAD`**：`8450589c`（对照 `develop`，工作区干净）
- **关联文档**：
  - 交接单：[`docs/handoff/T-20261207-c99-2b-domains-modules.md`](../../handoff/T-20261207-c99-2b-domains-modules.md)
  - 总体开发计划：[`docs/plan/2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/2026-12-07_m0_2_3_c99_backend_plan.md) §1、§3、§4.6、§5.1–§5.3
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
