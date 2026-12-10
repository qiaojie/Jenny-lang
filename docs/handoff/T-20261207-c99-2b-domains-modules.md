# T-20261207-c99-2b-domains-modules：C99-2b 四类高级同步存储域、多模块 `.jni → .h` 防火墙与 `jrt` 结构体记录模式补齐（关闭 `D79` / `D138`）

- **来自 / 交给：** agy-code → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `develop`（`C99-1a`/`C99-1b`、`C99-0` 与 `C99-2a` 均已验收合入并推送，全仓开放 🔴 Major = **0**，基准提交见本单提交）
- **工作位置：** 编排器独立 worktree（`orch/T-20261207-c99-2b-domains-modules`）
- **必读：**
  - [`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §1、§3、§4.6（`C99-2b` 详细规格）、§5.1–§5.3（防坑清单、四层诊断与 32 位边界）
  - [`docs/tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md`](../tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md) §需留意事项（多模块解析边界与 `tryFindMonoMethod` 收紧建议）
  - 现行 `backend/c99/` 与 `backend/lower/` 真值代码：[`compiler/src/backend/c99/`](../../compiler/src/backend/c99/)（`context.ts` `:702-711` & `:774-779` `DOMAIN_DEFERRED_TO_C99_2B` 门控点、`emit_decl.ts`、`emit_expr.ts`、`emit_stmt.ts`、`emit_pat.ts`、`emit_builtin.ts`、`driver.ts`）、[`compiler/src/backend/lower/index.ts`](../../compiler/src/backend/lower/index.ts)（`lowerModuleGc()` 与 `gc_typeinfo`/`gc_roots`/`gc_guards`）
  - 已验收纯 C 运行时头文件：[`runtime/c99/rt_stack.h`](../../runtime/c99/rt_stack.h)、[`rt_arena.h`](../../runtime/c99/rt_arena.h)、[`rt_handle.h`](../../runtime/c99/rt_handle.h)、[`rt_gc.h`](../../runtime/c99/rt_gc.h)、[`rt_golden.h`](../../runtime/c99/rt_golden.h)、[`rt_config.h`](../../runtime/c99/rt_config.h)
  - 现行语言与运行期规范：[`R10` 栈上动态分配](../design/specs/reference/10_stack_dynamic_alloc.md)、[`R11` Arena](../design/specs/reference/11_arena_domain.md)、[`R12` 句柄与运行期借用](../design/specs/reference/12_handle_and_runtime_borrow.md)、[`R13` 单线程 GC](../design/specs/reference/13_gc_and_managed_heap.md)、[`RT-Vol.3`](../design/specs/runtime/03_arena_and_handle_rt.md)、[`RT-Vol.4`](../design/specs/runtime/04_gc_dual_mode_engine_rt.md)、[`P-12 v2.2`](../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md)
  - 顺带收口台账：[`docs/ledger/compiler.md#d79`](../ledger/compiler.md#d79)、[`docs/ledger/compiler.md#d138`](../ledger/compiler.md#d138)（精确落点 `compiler/src/backend/js/gen.ts:4154-4164`、`E0319-P4.jn`、`E0319-P7.jn`）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在任务日志 `docs/log/tasks/T-20261207-c99-2b-domains-modules.md` 写完整触点扫描与设计卡（逐项核对 `lowerModuleGc()` 到 C99 的映射：安全点死槽置 `NULL`、`__ret_slot` 保护、五类复合根 `jn_gc_comp_root_t` 链入/摘链、`KA`/`KB` 词法与异常清理配对、`new stack`/`Arena`/`Handle`/`rcheck` 异常清理帧接入、多模块 `.jni → .h` 防火墙分单元编译架构、`tryFindMonoMethod` 精确化方案、`D79`/`D138` 修法、失败关闭 FC 清单与 `impact-predict` 代码块），经 `claude-acceptance` 核对通过后再进入编码
- **落地的提案：** 无（严格消费已拍板现行规范与 `RT-Vol.1`～`04`，不改现行规范卷与四大真值源）

---

## 1. 背景与目标

`C99-2a` 已打通核心同步语言表面、32/64 位编译驱动、四层诊断 CLI 与静态库缓存，并彻底关闭最后一条开放 🔴 Major `D398`。

本单（**`C99-2b`**）补全 `v0.2` 同步语言在 C99 原生后端的最后两块拼图：
1. **四类高级同步存储域全链路代码生成**（解除 `context.ts:702-711` / `:774-779` 的 `DOMAIN_DEFERRED_TO_C99_2B` 门控，严格对接 `runtime/c99/` `RT-05`～`RT-08`、`rt_golden.h` 与共用降级层 `lowerModuleGc()`）；
2. **多模块 / 多包（`Tapestry.toml`）`.jni → .h` 增量头文件防火墙与分模块编译链接**（彻底解决跨模块限定调用 `dep.sum(...)` 与多模块同名私有函数隔离，原生跑通全部 `benchmarks/seed_10` `B01`～`B10` 与现有 `library/std` 纯安全模块）；
3. **顺带消除 `jrt` 侧已知差分盲区（关闭 [`D79`](../ledger/compiler.md#d79) + [`D138`](../ledger/compiler.md#d138)）**，为下一单 `C99-3`（`E50` 全量双后端黄金差分与 `v0.2` 准出）扫清障碍。

---

## 2. 硬性架构约束（用户已定，不得偏离）

1. **严守 `E43` R7 与 `E37`**：
   - `compiler/src/backend/c99/**` **零白名单禁止** import `src/verify/**`、`src/sema/check.ts`、`src/backend/js/**`、`runtime/**`；
   - GC 根/复合根/追踪描述符/隐式守卫点位**严禁在 `backend/c99/` 重写第二套分析**：必须直接消费 `compiler/src/backend/lower/index.ts` 的 `lowerModuleGc()` 产出（`typeTable`、`fnPlans`、`defaultMethodPlans`、`guardSites`、`handlePayloadTypeIdx`、`allocTypeIdx` 等）；
   - 严禁模块级可变状态（过 `E37`）。
2. **`rc_only` Release 与无 GC 物理裁剪不可退化**：
   - 当 `--gc-policy=forbid` 或构建图不含 `gc` 时：`JENNY_RT_GC_MODE = 0`（不生成任何 `g_jn_gc_type_table` / 影子帧 / 复合根调用，且目标文件无 `rt_gc` 符号引用）；
   - 当 `--gc-policy=rc_only` + `--release` 时：`JENNY_RT_GC_MODE = 1`（**物理不生成** `jn_gc_shadow_frame_t` / `__jn_gc_shadow_*` / `jn_gc_comp_root_t` / `__jn_gc_comp_*` / `__jn_gc_collect_cycles` 调用，仅保留 `rc` 引用计数与 `KA`/`KB` 守卫）；
   - 当 `--gc-policy=rc_only`（Debug）时：`JENNY_RT_GC_MODE = 2`（域退出跑 Tarjan SCC 检出残余强环发 `GC_CYCLE_LEAK_DETECTED`，支持 `--strict-gc-cycles` 判失败）；
   - 当 `--gc-policy=cyclic`（默认）时：`JENNY_RT_GC_MODE = 3`（完整影子栈、五类复合根、后备收集与 7 步三层续点域退出）。
3. **继续对 `v0.3`/`v0.4` 特性失败关闭**：
   - `raw` / `import c` / `@export_c` / `iter fn` / `delegate` / `async` / `shared` / `@tls static` 仍维持 `C99UnsupportedError` 失败关闭。
4. **C99/C11 零 UB + 故障拆栈全覆盖**：
   - 四类高级存储域的所有栈上守卫/帧/复合根/水位恢复均须同时挂接词法正常退出、早退（`return`/`break`/`continue`/`?`）**以及 `jn_cleanup_frame_t` 故障拆栈回调**，确保中途故障后零泄漏、零悬垂影子帧/复合根链节点、零残留 `KA`/`KB`/`Arena`/`Handle` 借用计数。

---

## 3. 核心交付与精确代码触点

### 3.1 四类高级同步存储域 C99 代码生成（严格对接 `runtime/c99/`）

解除 `compiler/src/backend/c99/context.ts` `:702-711` 与 `:774-779` 的 `DOMAIN_DEFERRED_TO_C99_2B` 门控，按模块清晰拆分代码生成（可在 `compiler/src/backend/c99/` 新增 `emit_domains.ts` / `emit_gc.ts` 等子模块，具体命名在第 0 步设计卡冻结）：

1. **`RT-05` `new stack [n]T { fill: v } -> mut []T`（对接 `runtime/c99/rt_stack.h`）**：
   - 含 `new stack` 的函数入口调用 `__jn_stack_save()` 保存水位，经词法清理与 `jn_cleanup_frame_t` 故障清理保证**一切正常/错误/故障退出路径**调用 `__jn_stack_restore(mark)`；
   - 分配调用 `__jn_stack_alloc(count, sizeof(T), alignof(T), site)`（处理零尺寸元素、负长度 `BAD_LENGTH`、溢出 `OUT_OF_MEMORY`），按 `fill` 表达式逐元素初始化（含非平凡元素析构与构造中途失败回滚）。
2. **`RT-06` `BumpArena` / `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`（对接 `runtime/c99/rt_arena.h`）**：
   - 构造与析构：`__jn_arena_new(cap, site)`、`__jn_arena_drop(&arena, site)`（含延迟释放 `pending = 1` 与域退出 `__jn_arena_domain_teardown(site)`）；
   - 分配：`__jn_arena_alloc_obj`、`__jn_arena_alloc_slice`、`__jn_arena_alloc_str`；判空 `== null` / `!= null` 与 C15 等值比较（`__jn_arena_ref_eq` / `__jn_arena_slice_eq`）；
   - 安全轨访问：`get()` / `get_mut()` / `get_opt()` / `set()` 经 `__jn_arena_enter_borrow` 返回 `jn_arena_guard_t`（错误码映射至 `ArenaError`），局部与临时链式守卫退出及故障拆栈调用 `__jn_arena_exit_borrow(&guard, site)`；
   - `@safe` 直访：在合法 `@safe` 块内对接 `__jn_arena_check_read_field` / `__jn_arena_check_read_copy` / `__jn_arena_check_write_single`（含 `for x in s` 登记 `KR` 读者守卫与参数直通返回接手）。
3. **`RT-07` `handle(own) T` / `handle T` / `borrow T` / `borrow(mut) T` / `rcheck`（对接 `runtime/c99/rt_handle.h`）**：
   - 主柄创建 `__jn_handle_new`（含精确 `drop_fn`、`__jn_handle_set_gc_info`、`__jn_handle_set_field_dropper`）、弱柄 `.weak()`（`__jn_handle_weak`）、`.is_borrowed()`、`__jn_handle_eq_weak`、主柄析构 `__jn_handle_drop_owner`（支持 `Deferred` 延迟析构与 `--strict-handles` 轻微级转可恢复级故障）；
   - `get()` / `get_mut()` 返回 `jn_borrow_guard_t`（`$2P$` 四标签守卫，错误码映射至 `HandleError`），离开作用域及故障拆栈按标签释放读/写锁（`__jn_handle_unlock_read` / `__jn_handle_unlock_write`）；
   - `rcheck(x) { ... }` 围栏：隐式字段/下标取读 guard 调用 `__jn_rcheck_acquire`，被护对象写/移动检查点调用 `__jn_rcheck_assert_unborrowed`，域退出衔接句柄表销毁流程（`__jn_handle_table_destroy` / `release_meta`）。
4. **`RT-08` 单线程双模式 `gc` + `rt_golden` 黄金事件流 + `JENNY_RT_AUDIT_GC`（对接 `runtime/c99/rt_gc.h`、`rt_golden.h` 与 `lowerModuleGc()`）**：
   - 消费 `lowerModuleGc()` 产出静态常量表 `g_jn_gc_type_table[]`（`jn_gc_type_desc_t`：精确的 `type_name`、`size`、`align`、`drop_fn`、`trace_fn`、`detach_fn`），程序/测试入口注册类型表；
   - `new gc T` / `gc? T` / `gc(weak) T`（`.downgrade()` / `.upgrade()` / C15 弱引用 `==`）/ `gc dyn Trait`（6 槽虚表 + `trace_fn`/`detach_fn`）/ `gc fn(...)`（装箱闭包环境进 GC 类型表）；
   - 在 `JENNY_RT_GC_MODE == 3`（`CYCLIC`）下按 `lowerModuleGc()` 的 `fnPlans` / `defaultMethodPlans` 织入 `jn_gc_shadow_frame_t`（`__jn_gc_shadow_push`/`set`/`pop`，安全点前死槽置 `NULL`、`__ret_slot` 保护）与五类复合根 `jn_gc_comp_root_t`（`__jn_gc_comp_link`/`unlink`）；
   - 按 `lowerModuleGc()` 的 `guardSites` 织入 `KA` 保活守卫与 `KB` 读/写检查点（写冲突报 `RUNTIME_BORROW_VIOLATION`），词法与故障拆栈配对退出；
   - `main` / `test` 域退出执行 `__jn_gc_domain_teardown(site, &report)`（7 步三层续点与 `handle`/`arena` 协同拆除）；
   - 完整接通 `--golden-events[=<path>]`（输出符合 `golden_stream.ts` `schema_version: 1` 的 13 类零裸地址 NDJSON 流，流头 `backend: "c99"`）、`--gc-audit=normal|stress`（`JENNY_RT_AUDIT_GC=1` 触发 `__jn_gc_safepoint_audit`）、`--gc-policy={cyclic,rc_only,forbid}` 与 `--strict-gc-cycles`。

### 3.2 多模块 / 多包（`Tapestry.toml`）`.jni → .h` 增量头文件防火墙与方法解析收紧

1. **多模块 `.jni → .h` 头文件防火墙与多 TU 增量编译链接**：
   - 改造 `compiler/src/backend/c99/index.ts` 与 `driver.ts`：按包图模块边界为每个模块生成独立头文件 `<mod>.h`（由 `.jni` 公开类型/函数/跨模块单态化声明驱动）与实现单元 `<mod>.c`（私有声明 `static` 隔离在各自 `.c` 内，解决 `C99-2a` 留下的两模块同名私有函数冲突）；
   - 打通跨模块限定调用（`dep.sum(...)`）、成员导入（`import dep.{foo as bar}`）、跨包 `struct`/`enum`/`trait`/`impl`/`const`/`error` 与 `Tapestry.toml` 依赖闭环；
   - 在 `driver.ts` 支持多 `.c` 并行/增量编译为独立 `.o` 后与缓存的 `libjenny_rt.a` 一次链接（且 `--emit-c=<dir>` 写出清晰的多文件 `.h`/`.c` 目录结构）；
   - **收紧 `tryFindMonoMethod`**（响应 `C99-2a` 复核报告 §需留意事项 #3）：取消找不到精确匹配时启发式回落 `cands[0]` 的做法，改为按 `declKey` + 单态化规范类型实参精确匹配，匹配失败一律失败关闭报错。
2. **原生编链运行全量 `benchmarks/seed_10` 与现有最小 `library/std`**：
   - 验证 [`benchmarks/seed_10/`](../../benchmarks/seed_10/) 全部 10 个基准单元（`B01_ring_buffer` ～ `B10_concurrent_aggregator`，经核实全部为纯同步单元）均可在 `jenny build` / `jenny test --backend=c99` 下零警告编链运行通过，且与 `jrt` 产出一致、`live_allocs == 0`；
   - 验证现有 `library/std/` 纯安全模块（如 `std.math` 等不涉 OS 外部桩的模块）可通过多模块 C99 链路编链测试。

### 3.3 消除 `jrt` 差分盲区：关闭 [`D79`](../ledger/compiler.md#d79) + [`D138`](../ledger/compiler.md#d138)

- 精确定位：`compiler/src/backend/js/gen.ts:4154-4164`（`pat()` 仅把记录模式当作枚举变体查找 `info?.record`，遇到结构体记录模式抛 `Unsupported("变体 R 没有字段 ...")`）；
- 在 `gen.ts` 与 `compiler/runtime/jrt.ts` 补齐结构体记录模式在 `match`（`D79`）与 `is`（`D138`）中的代码生成与匹配求值（支持字段子集、嵌套模式、只读/`mut`/`own` 绑定与同名异源跨模块结构体）；
- 移除 [`compiler/tests/spec_corpus/E0319/E0319-P4.jn`](../../compiler/tests/spec_corpus/E0319/E0319-P4.jn#L6) 与 [`E0319-P7.jn`](../../compiler/tests/spec_corpus/E0319/E0319-P7.jn#L6) 的 `// exec: skip` 标注，确保两条语料在 `jrt` 与 C99 均可执行且通过；
- 在 `docs/ledger/compiler.md` 为 `D79` 与 `D138` 追加状态轨迹 `→ **已修，待独立验收**`（不删改既有轨迹）。

### 3.4 端到端高级存储域与多模块验证套件 `compiler/tests/c99/domains_modules_tests.ts`

- 新增 `compiler/tests/c99/domains_modules_tests.ts` 并纳入 `E49` 常驻守卫（`E50` 继续保留给 `C99-3` `c99_diff.ts`）：
  - **四类存储域正反例 + 故障拆栈**：`new stack`（正常/早退/异常拆栈/负长 `BAD_LENGTH`）、`BumpArena`（分配/借用/`@safe` 直访/延迟释放 `pending = 1`/`ARENA_STALE_ACCESS`/`RUNTIME_BORROW_VIOLATION`）、`handle` + `rcheck`（`Deferred` 析构/`weak`/读与写冲突/`rcheck` 违例/`--strict-handles`）、双模式 `gc`（强环回收、`gc(weak)`、`gc dyn`、`gc fn`、`KA`/`KB` 冲突、`B3 K7` 域退出故障续做、`rc_only` Debug 检出 `GC_CYCLE_LEAK_DETECTED` 与 `--strict-gc-cycles`、`rc_only` Release 物理裁剪符号 0 残留、`forbid` 0 GC 符号）；
  - **黄金事件流交叉校验**：开启 `--golden-events` 运行代表性 GC/析构程序，将 C99 产出 NDJSON 送入 `compiler/runtime/golden_stream.ts` 严格解析校验并与 `jrt --golden-events` 对拍；
  - **多模块 / 多包与 `benchmarks/seed_10`**：跨包同名私有函数隔离、模块限定调用 `dep.sum(...)`、`Tapestry.toml` 多包依赖、`benchmarks/seed_10` 全部 `B01`～`B10` 64 位 + 真 32 位（`--target-bits=32`）与 Linux `--sanitize=address,undefined` 0 报错、`live_allocs == 0`；
  - **所有正例夹具内置 `jenny check` 零诊断前置校验**（验收 SOP §5 #5）。

---

## 4. 明确不做什么

- 不改现行语言规范卷（`R01`–`R17`）与四大真值源；
- 不写全量 `c99_diff.ts`（`E50`）与 L2 性能基准数据回填（留给下一单 `C99-3` 集中收官 `v0.2` 准出）；
- 不开放 `v0.3`/`v0.4` 特性（`raw`/`import c`/`async`/`shared`/`@tls` 等继续失败关闭）；
- 不修改 `runtime/c99/` 已验收纯 C 实现（若对接中发现真 bug 或缺失导出，须在日志明确说明根因并配 `E48` 回归锁，严禁无故改写运行期语义）。

---

## 5. 完成标准与验证要求

1. **第 0 步设计卡**：先在 `docs/log/tasks/T-20261207-c99-2b-domains-modules.md` 落盘完整设计卡（含 `## 待用户裁定项`、`## 请验收线确认项`、`lowerModuleGc()` 对接表、多模块 `.h`/`.c` 架构、FC 清单与 `impact-predict` 代码块，预期 `impact_scan` 0 变化），通过 `STEP0_REVIEW`。
2. **门禁与真实入口全绿**：
   - `npx --prefix compiler tsc -p compiler/tsconfig.json --noEmit`：0 错误；
   - `cd compiler && node tools/lower_import_guard.ts --self-test`：0 违规、自检全绿（`src/backend/c99/**` 全部严守 R7）；
   - `cd compiler && node tests/c99/core_tests.ts` 与 `node tests/c99/domains_modules_tests.ts`（覆盖 64 位、真 32 位 `--target-bits=32`、Linux `--sanitize=address,undefined`、符号表裁剪门禁与 `benchmarks/seed_10` 全部 `B01`～`B10`）：全绿、`live_allocs == 0`；
   - `E0319-P4` 与 `E0319-P7` 去掉 `exec: skip` 后 `jrt` 与 C99 双侧可执行通过；
   - 提交前运行 `node tools/orchestrator.ts verify`（全量 `E1`–`E49` + `preflight` + `--catalog` 全绿；`impact_scan` **仅预测外变化才停单**，预期 0 变化）。
3. **新种子差分模糊**：本单改动 `compiler/src/backend/js/gen.ts`（关 `D79`/`D138`），实施自检须从本批次 `docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/fuzz_seeds.json` 取 1 个未用种子（追加 `allocations` `phase: "IMPLEMENTING"`，**不改**全局 `docs/tests/fuzz_seeds.json`）实跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`，确认健全性缺陷 `0 / 0`。
4. **撤回变异自证（至少 4 刀，在 `/tmp` 副本上完成并清理，对应 `M0.2.3` 计划 §4.6）**：
   - M1：撤回 `KA` 守卫织入 → GC 守卫用例在 `domains_modules_tests.ts` 或 `ASan`/`--gc-audit=stress` 下变红；
   - M2：撤回 `KB` 写检查点 → 读借用期间写入冲突用例漏报 `RUNTIME_BORROW_VIOLATION` 变红；
   - M3：撤回 `JnGcShadowFrame` 推栈/安全点注册 → GC 强环/安全点审计用例变红；
   - M4：撤回 `new stack` 水位回拨 `__jn_stack_restore` → 栈水位泄漏/循环爆栈用例变红。
5. **文档闭环**：
   - `docs/ledger/compiler.md` 为 `D79` 与 `D138` 追加状态轨迹 `→ **已修，待独立验收**`；
   - 在 `docs/log/tasks/T-20261207-c99-2b-domains-modules.md` 如实记录提交态实测数字、修法性质与变异结果；
   - 本交接单末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-07）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【补充 1｜多模块调用只认前端身份键，不另建解析表】resolver 已经给 IdentExpr、FieldExpr 写好 declKey：本模块函数与成员导入见 resolver.ts:232/409，模块限定路径见 :570。所以设计卡 §2.3 第 1 条的 resolveFnCallDecl 只保留第 1 步“按 declKey 精确命中”。第 2～4 步按 ImportDecl 别名重新解析、以及新建 modImports 映射，都删掉：这等于在后端另建一套名字解析平行表。根因修法是删掉裸名回落：context.ts:512 与 mono.ts:334 不再用 `it.name` 写入裸名键；emit_expr.ts 约 :2197 的 `ctx.fns.get(name)` 与 mono.ts 约 :1090 的 `fnDecls.get(e.callee.name)` 都去掉回落。用户函数调用缺 declKey 时，一律抛 C99CodegenError / LowerUnsupportedError 失败关闭。MonoFnInst.modKey 可以保留，供 emit_modules 按模块分组，但只能取自现有 fnModKeys。
- 【补充 2｜new stack 回拨时机对齐 R10】按 R10 §3 第 3 条，帧级水位在函数入口保存，在全部退出边（return / ? / 分支汇合）和故障拆栈时回拨；按 R10 §4，循环体内的 new stack 在迭代入口保存 `__loop_mark`，在 continue / break / return / ? 出边回拨。设计卡 §2.2 A.1 写的“当前词法作用域（含内层块）”请收窄到这两级，不要给非循环的普通内层块另加回拨：规范没写这种时机，对同帧外层变量持有的视图还可能提前释放。撤回变异 M4 按这两级布点。
- 【确认项 #1 答复：认可，附约束】依据 R13 §510 第③点（每个 test 用例使用独立的 JnGcHeapDomain）和交接单 §4（允许补缺失导出）。约束：(a) reopen 只在域已 closed / 句柄表已 Drained 时可调，否则走 __jn_fault_fatal，失败关闭；(b) 复位要完整：GC 的 closed/sealed、计数与配额，句柄表恢复 OPEN 并清空 rcheck 侧表，当前域的 last_fault、in_teardown、cleanup_top，以及 strict_handles / strict_gc_cycles 按本用例重新设置；arena 表在 __jn_arena_domain_teardown 之后仍可用，不必新增重开；(c) 只由 tests / all_fns 入口在相邻用例之间调用，main 入口生成的代码里零引用；(d) 在 E48 补“拆除后重开、再分配、再拆除”的单测，并在日志写明根因：这是缺失导出，不改变单域语义。
- 【确认项 #2 答复：认可】采用 jenny_build_cfg.h + jn_common.{h,c} + 每模块 <mod_slug>.{h,c} + jn_entry.c 的布局。模块私有函数一律 static，且不出现在任何 .h 中。cSource 聚合字段保留，兼容既有单测。--emit-c 写出完整目录。请补一条测试：用 --emit-c 断言两模块同名私有函数的符号互不可见。
- 【确认项 #3 答复：认可】GC 类型表、根和守卫只消费 lowerModuleGc()；单态化后仍残留 type_param、或 lookupTypeIdx 查不到注册索引时，按 FC-12 失败关闭。另外已核实 rt_gc.h:68 中 trace_fn / detach_fn 只在 MODE>=2 时编译，与设计卡映射表 MODE=1 行“无 trace_fn/detach_fn 槽”一致；生成的类型表初始化器必须按同一个宏分支裁剪字段，否则 MODE=1 会编译失败。
- 【确认项 #4 答复：认可纳入连带修复】test 块内 `?` 的规范依据是 R05 §jenny_test 表格（约第 66 行）：块体按 `-> void!` 处理，`?` 传出的错误即该测试失败。C99 实现上，`?` 走错误出口时写 `*out_fail`，执行 emitScopeExitDrops 与清理帧弹栈后 return false。可空值的 `p?` 在测试块里已由前端报 E0345（R04 约第 225 行），后端不必支持。std.mem 三个原语按 library/std/mem/mod.jni 现有声明实现，并补 jrt 对拍用例。两项都在日志里标为“连带修复（根本解决）”。
- 【补充 3｜C99 模式匹配失败关闭】emit_pat.ts 约 :658（枚举变体记录载荷）和约 :689（结构体记录模式）遇到找不到的字段时 `continue` 静默跳过，请改为抛 C99CodegenError("PAT_FIELD_MISSING")，纳入 FC-10。jrt.ts 的 record 字段存在性断言（FC-11）一并锁一条测试。
- 【补充 4｜门禁挂载与文档触点】domains_modules_tests.ts 要在 tests/lower/c99_abi_lower_tests.ts 中导入调用，才会进入 E49：regress.ts:216 的 E49 只跑这一个文件，core_tests 也是这样挂上去的。同步更新 regression_catalog.md 的 E49 行；新增运行时 reopen 导出的话，再更新 E48 行。driver.ts 的 RT_HASH_FILES 要覆盖新增的 rt_stack、rt_arena、rt_handle、rt_gc 四组 .c/.h。
- 【补充 5｜探针与变异补充】D79/D138 的对抗用例除设计卡 §5.1 第 6 项列出的之外，再补一条：撤回 resolveStructRecordPatName 的结构体优先判定（恢复先查 ownerOfVariant）时，struct R 与 enum E { R {..} } 同名的用例必须变红，作为第 5 刀撤回变异记录。批次 fuzz_seeds.json 目前不存在，按设计卡 §2.6 新建并登记 seed 257757000（phase: IMPLEMENTING），不改全局 docs/tests/fuzz_seeds.json。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **验证基线提交**：`41bf339e`（任务日志见 [T-20261207-c99-2b-domains-modules.md](../log/tasks/T-20261207-c99-2b-domains-modules.md)）
- **已完成交付**：
  1. **四类高级同步存储域代码生成**（`emit_domains.ts`、`emit_gc.ts`、`context.ts`、`emit_decl.ts`、`emit_expr.ts`、`emit_stmt.ts`、`emit_pat.ts`）：完整接入 `RT-05` `new stack`（函数级 + 循环级两级水位回拨）、`RT-06` `BumpArena`/`arena`（唯一消费 `core/arena_access.ts` 与 `core/safe_scope.ts`，覆盖安全轨、`@safe` 直访、`pending=1`、`for` KR、`PlaceCall`、ZST 1B 步长）、`RT-07` `handle`/`borrow`/`Deferred`/`--strict-handles`/`rcheck`、`RT-08` 双模式 `gc`（唯一消费 `lowerModuleGc()`，`MODE=0/1/2/3` 物理裁剪、6 槽虚表 `trace_fn`/`detach_fn`、`gc dyn`/`gc fn`/`KA`/`KB`/5 类复合根/`--gc-audit=stress`/`--golden-events` NDJSON 契约校验）。
  2. **多模块 `.jni → .h` 增量头文件防火墙与分 TU 编链**（`emit_modules.ts`、`driver.ts`、`mono.ts`、`check_file.ts`、`jenny_cli.ts`）：生成 `jenny_build_cfg.h` + `jn_common.{h,c}` + 每模块 `<mod_slug>.{h,c}` + `jn_entry.c`（私有函数 `static` 隔离、不进 `.h`）；分 TU 编 `.o` + 按需裁剪 `libjenny_rt.a`；彻底删去跨模块裸名回退与 `list[0]`/`cands[0]` 启发兜底；补齐 `benchmarks/seed_10`（10/10 全绿）所需蓝图 `test` 块 `?` 传播与 `library/std/mem` 三原语；在 `runtime/c99/` 补齐多用例测试驱动专用 `reopen` 协议导出与 `rt_arena` 域末元数据归还（配 `E48` 16/16 回归锁，`main` 二进制 `nm` 零 reopen 符号引用）。
  3. **关闭 `D79` / `D138`**（`backend/js/gen.ts`、`runtime/jrt.ts`、`E0319-P4/P7`）：统一结构体记录模式优先判定与 `jrt` 缺字段 `TypeConfusion` 断言（FC-11）及 C99 `PAT_FIELD_MISSING`（FC-10），移除 `E0319-P4`/`P7` `exec: skip`，已更新 `docs/ledger/compiler.md` 为“已修，待独立验收”。
  4. **新增回归套件与编目**：新增 `compiler/tests/c99/domains_modules_tests.ts`（D01–D10）挂入 `E49` T10，同步更新 `docs/design/specs/tests/regression_catalog.md` `E48`/`E49` 行。
- **提交态实测摘要（`41bf339e`）**：
  - `node tools/orchestrator.ts verify`：**通过**（`regress` **49/49**、`--catalog` 一致、`impact_scan` **0** 预测外变化、`patch_census` `S=78 F=29 T=5 R=243 W=121 K=47 G=12`）；
  - `E48` **16/16**、`E49` **10/10**（含 T09 `core_tests` 13/13 + T10 `domains_modules_tests` 10/10）、`E43` `lower_import_guard` 43 文件 **0 违规**（自检 37/37）、`E19` `tsc` **0 错误**；
  - `E16x` `spec_corpus.ts --cross-check`（3193 条 × 5 遍 + CLI 16 条）：**差异 0**（77.1s）；
  - 新种子差分模糊 `fuzz.ts --n 3000 --seed 257757000 --show 0`（已登记于批次 `fuzz_seeds.json`）：健全性缺陷 **0 / 0**，审计缺陷 **0**；
  - 5 刀撤回变异（M1 `KA` / M2 `KB` / M3 影子帧 / M4 循环 `new stack` 回拨 / M5 结构体记录模式优先）在 `/tmp` 导出副本均精准变红且已清理。
- **未做 / 交接**：全量 `c99_diff.ts`（`E50`）与 L2 性能基准留给 `C99-3`；`v0.3`/`v0.4` 特性继续失败关闭。

---

## 验收结论

- **结论：** 退回返工
- **验收方 / 日期：** `claude-acceptance`，2026-12-07；验收对象 `d41441aa`（合并 `develop` `996afaff` 后）；报告 [`2026-12-07_c99_2b_domains_modules_acceptance.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance.md)
- **门禁：** regress 49/49、`--catalog` 一致、`impact_scan` 预测外变化 0、`patch_census` 增量 0、fuzz 种子 `257757001`/`257757002` 健全性缺陷 0/0；新套件 `domains_modules_tests` 10/10（验收线复跑）
- **已确认：** D79/D138 的结构体优先判定、FC-10/FC-11、四类存储域实际行为（留出探针 s1/g1/a2 与 jrt 对拍一致）、跨模块函数/struct/trait/const/error、`.jni` 配对与同名私有函数隔离
- **必改：**
  - R1：C99 跨模块 `enum` 编不过（`C_COMPILE_FAILED`，变体构造被标成入口模块的 `jn_en_8_main_E_*`），交接单 §3.2 第 1 条要求的交付未完成；按 `declKey` 类型身份修，补依赖模块 / 入口模块的记录、元组、单元变体构造与 `match` 回归（样例 `H04`、`H03`）
  - R2：函数级 `new stack` 水位回拨没有测试锁（撤回后新套件仍全绿），按 `H08/s1.jn` 补锁
  - R3：复合根在函数中途回收时的存活没有测试锁（撤回 `__jn_gc_comp_link` 后仍全绿），按 `H08/g1.jn` 补锁
  - R4：`D10` 撞名段补 `check` 零诊断前置校验
- **新登记台账：** `D399`（检查器记录模式头撞名时按变体解析，基线既有）、`D400`（C99 泛型自由函数收泛型结构体 `LAYOUT_UNRESOLVED`，基线既有）

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **返工验证基线提交**：`db6a4236`（完整记录见 [T-20261207-c99-2b-domains-modules.md](../log/tasks/T-20261207-c99-2b-domains-modules.md) §10）
- **返工必改项处理（全部为根本解决，0 项临时补丁）**：
  1. **R1（C99 跨模块 `enum`）**：在 `decl_check`（`decl_index.ts`/`synth.ts`/`check.ts`/`call_sig.ts`）为 `VariantInfo` 补齐 `ownerDeclKey` 与 `variantOwnerTypeName`，统一 unit/tuple/record 三类变体定型携带前端 `declKey`（与结构体构造同口径，不另建名字解析表）；同步在 `mono.ts`、`context.ts` 与 `emit_expr.ts` 保留 `declKey` 透传；在 `D07` 补齐跨模块 `m1`/`m2` 同名 `E`/`R` 三类变体双向构造与 `match` 的 C99/`jrt` 对拍回归。留出探针 `H04_xmod_enum_c99/` 与 `H03_xmod_record_pat/` 在 C99 与 `jrt` 双侧全部通过。
  2. **R2（函数级 `new stack` 水位回拨锁）**：在 `D01` 补齐 10 万次常规调用 + 2 万次早退 + 2 万次 `?` 传播（参照 `H08/s1.jn`）。`/tmp` 导出副本撤回函数入口 `fsm` 槽回拨（MA）后 `D01` 精准变红并报 `OUT_OF_MEMORY: frame stack capacity exceeded`。
  3. **R3（复合根中途回收存活锁 + 连带根治）**：在 `D04` 补齐栈局部结构体、只读/`own` 形参、跨实参临时值、栈闭包环境、`handle(own)` 与 `Vec<gc Node>` 全部 5 类复合根在 drop 直接引用并触发后备 GC 后的存活验证（参照 `H08/g1.jn`）。同步根治测试在 `--gc-audit=stress` 下暴露的 3 处真实 GC/所有权漏洞：`consumeValOwnership` 复合 `SharedCopy` 克隆增持、`ownTempVal` 接通 `JN_GC_HOST_STACK_TEMP`、`emit_gc.ts` 补齐 `gc_fn_env`/非结构体 `drop_fn`。`/tmp` 导出副本撤回 `__jn_gc_comp_link`（MD）后，`D04` 在 `--gc-audit=stress` 下报 `GC_AUDIT_MISSED_ROOT`、在普通 `cyclic` 下报 `gc UAF on DEAD object`。
  4. **R4（`D10` 撞名段前置校验）**：`D10` 的 `struct R` vs `enum E { R { tag: i64 }, S }` 撞名用例已补齐 `prepareCheckedCoreProgram` 零诊断前置校验（验收 SOP §5 #5）并在 `jrt` 与 C99 双侧实测通过；`/tmp` 撤回 M5 后 `D10` 精准变红（`jrt：match 无分支命中`）。
- **提交态实测摘要（`db6a4236`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 428.4s，已由主控入账）：`regress` **49/49**、`regress --catalog` 一致、`impact_scan` **0** 预测外变化、`patch_census` `S=78 F=29 T=5 R=243 W=121 K=47 G=12`（增量 **0**）；
  - `node compiler/tests/c99/domains_modules_tests.ts`：**10/10 通过**；`npx tsc --noEmit`：**0 错误**；
  - 留出探针 `H03`、`H04`（C99 + `jrt`）与 `H08/{s1,g1,a2}`（C99）：全部通过；
  - 撤回变异 MA / MD（stress + 非 stress）/ M5 在 `/tmp` 导出副本均精准变红并已清理。

---

## 复核结论

- **结论：** 退回返工
- **验收方 / 日期：** `claude-acceptance`，2026-12-07；验收对象 `a116d59c`（返工代码 `db6a4236`）；报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework.md)
- **门禁：** regress 49/49、`--catalog` 一致、`impact_scan` 预测外变化 0、`patch_census` 增量 0、fuzz 种子 `257757003`/`257757004` 健全性缺陷 0/0；新套件 10/10（验收线复跑）
- **首轮 R1～R4：** 都已落实并锁住（跨模块 `enum` 由编不过变为通过，同名异源枚举探针也通过；函数级 `new stack` 回拨与复合根的撤回变异都能变红）
- **必改：**
  - RR1：C99 没有消费 `FnShadowPlan.nullifyPoints`，词法作用域退出后也没有清理 `gc` 局部的影子槽。内层块结束、`own` 移交给被调后、循环体结束三种形态，在 `--gc-audit=stress` 下都报 `GC_AUDIT_DANGLING_ROOT`，jrt 同档位通过。违反 RT-Vol.4 §3.1 第 1 条与交接单 §3.1 第 4 条。按留出探针 `RW01_shadow_dead_slot/` 修复并纳入 `D04`
  - RR2：`emit_expr.ts` 三处变体结果类型的 `declKey` 后端兜底改为失败关闭断言，只保留检查器 `variantOwnerTypeName` 一个身份来源
- **新登记台账：** `D401`（C99 泛型枚举具体实例 `LAYOUT_UNRESOLVED`，基线既有）；`D399`、`D400` 仍开放

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **第 2 次返工验证基线提交**：`19e4405c`（完整记录见 [T-20261207-c99-2b-domains-modules.md](../log/tasks/T-20261207-c99-2b-domains-modules.md) §11）
- **返工必改项处理（全部为根本解决，0 项临时补丁）**：
  1. **RR1（消费 `FnShadowPlan.nullifyPoints` / `ownConsumedArgExprs` + 作用域退出先 drop 再摘除）**：在 `context.ts`、`emit_gc.ts`、`emit_stmt.ts`、`emit_expr.ts` 唯一消费 `lowerModuleGc()` 产出的 `FnShadowPlan.nullifyPoints`（`own_move` / `overwrite` / `explicit_drop`）与 `ownConsumedArgExprs`（不另做后端存活分析）；在词法作用域退出（内层块、每轮循环、含 `continue`/`break`）及 `DropStmt` 中按 RT-Vol.4 §5“先 drop 再摘除”清零 `gc` 局部影子槽；将 `RW01_shadow_dead_slot/` 的 `s_block`、`s_move`、`s_loop`（含 `continue`/`break`）、`r06`、`r07`、`s_drop`、`s_reassign` 纳入 `D04` 的 `--gc-audit=stress` 用例。
  2. **RR2（三处枚举变体 `declKey` 兜底改失败关闭断言）**：将 `emit_expr.ts` 无载荷/记录/元组三类枚举变体构造的 `declKey` 兜底替换为 `C99CodegenError("ENUM_MISSING_DECL_KEY")`，仅保留检查器 `variantOwnerTypeName` 单一真值源。
- **提交态实测摘要（`19e4405c`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 464.2s，已由主控入账）：`regress` **49/49**、`regress --catalog` 一致、`impact_scan` **0** 预测外变化、`patch_census` `S=78 F=29 T=5 R=243 W=121 K=47 G=12`（增量 **0**）；
  - `node compiler/tests/c99/domains_modules_tests.ts`：**10/10 通过**；`npx tsc --noEmit`：**0 错误**；
  - `RW01_shadow_dead_slot/` 全部 8 个留出探针（`--gc-audit=stress --rt-audit=alloc`）：**8/8 通过**，`live_allocs = 0`；
  - 撤回变异（`/tmp` 导出副本独立验证并清理）：RR1-M1（撤回作用域退出置 `NULL`）→ `D04` 报 `GC_AUDIT_DANGLING_ROOT` 变红；RR1-M2（撤回 `nullifyPoints` 消费）→ `D04` 报 `GC_AUDIT_DANGLING_ROOT` 变红；RR2-M3（仅撤回 `variantOwnerTypeName` 写 `declKey`）→ `D07`/`D10` 报 `ENUM_MISSING_DECL_KEY` 变红。

---

## 复核结论

- **结论：** 待用户裁定
- **验收方 / 日期：** `claude-acceptance`，2026-12-07；验收对象 `a2b19937`（返工代码 `19e4405c`）；报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework2.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework2.md)
- **门禁：** regress 49/49、`--catalog` 一致、`impact_scan` 预测外变化 0、`patch_census` 增量 0、fuzz 种子 `257757005`/`257757006` 健全性缺陷 0/0；本单套件 10/10（验收线复跑）
- **RR1 / RR2：** 都已落实。`RW01` 全部通过；撤回作用域退出置 `NULL` 后 `D04` 变红
- **硬熔断：** 复核轮仍有两项本单范围内的健全性缺陷，不能放行：
  - RR3：C99 没有消费 `FnShadowPlan.tempRootByExpr`，`gc` 右值临时值作实参时没有入根。默认档 `pair(mk(i), mk(1))` 报 `gc UAF on DEAD object`，压力档报 `GC_AUDIT_MISSED_ROOT`（`RW05`）
  - `D402`：可空模式 `own` 绑定转交后，源槽二次释放。`gc` 形态随本单出现；`String` 形态基线既有（`RW06`）
- **同类复发：** RR1 与 RR3 都是 C99 对 `FnShadowPlan` 消费不完整，连续两轮复发。按铁律 5，先写结构方案，等用户确认
- **待选：** A 出结构方案后同批修 RR3 与 `D402`（推荐，`DESIGNING`）；B 直接第 3 次返工（`IMPLEMENTING`）；C 暂停（`HOLD`）
- **新登记台账：** `D402`；`D79`/`D138` 本轮不关闭；`D399`～`D401` 仍开放

---

## 人工决策记录（Q1：第 2 轮返工复核（a2b19937）结论：待用户裁定。

上一轮的两项返工 RR1 和 RR2 都已落实：
- RW0）

- **选择：** A（先出结构方案（逐字段消费 FnShadowPlan + 穷尽守卫 + 对拍矩阵），再同批修 RR3 与 D402 两种形态）；动作：resume（→ DESIGNING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-08 00:00:30 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-12-07）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 #1 答复：认可 D402 分两条路径修】依据：R08 §4.1 四分流表里 SharedValue 一行写的是“retain 出的独立值、宿主不锁”；R08 §4.2 末句写明 SharedValue 可自动 retain 为独立新值；R08 §3 第 4 条写明非拥有 SharedValue 进入消费位置时 retain 复制。所以 `some(x)` 作用于 String? / gc? 时，宿主 o 保持 Alive，x 是独立的拥有副本，可以 `own x` 移交。`some(own x)` 按 R08 §4.3 第 2 条整体置 Moved，未移出的 NeedsDrop 分量同步析构，与 jrt 的 consumeMatchHost（jrt.ts:10657）一致。heap? / handle(own)? 是可留空槽的特例，C99 与 jrt 一样标记失活即可，不要另设一套置 null 的语义分支。UniqueMove 载荷的非 own 绑定继续按借用绑定处理，不 retain。
- 【确认项 #2 答复：认可在 gc_roots.ts 补发 own_move，附约束】gc_roots 补发之后，FnShadowPlan.nullifyPoints 是 own 模式消费宿主的唯一真值源。设计卡 §12.5 B.2 第 2 条里的兜底——“若无 nullifyPoints 但 scrut 关联了局部槽/复合根则按精确槽位清零/摘链”——请删掉。改为：具名宿主有 GC 影子槽或复合根、被 own 模式消费、却查不到对应 own_move 点时，抛 C99CodegenError("GC_OWN_MOVE_NULLIFY_MISSING") 失败关闭。这与上一轮 RR2 去掉后端身份兜底是同一口径；否则撤回 gc_roots 的补发后，C99 会被兜底掩盖。另外请增加一刀撤回变异 M-D402d：撤回 gc_roots 新补的 own_move 生成，M-C（o3 / q1 / one_opt）必须变红，或编译期报 GC_OWN_MOVE_NULLIFY_MISSING。gc_lower_tests.ts 同步补上 match / if is / guard is / while is 四个入口的 own_move 计划锁。
- 【确认项 #3 答复：基本覆盖，补一处运行期记账闭环】§12.4 A.2 的 consumed* 记账集合目前只用于穷尽单测，请在 finalizeFunctionDef 也做闭环校验：记录本函数实际经过 emitExpr 的 Expr 集合，凡是 tempRootByExpr 的键、或 temp_* 类 directSlots 对应的表达式已被发射却没有锚定到影子槽或复合根的，抛 C99CodegenError("GC_SHADOW_PLAN_UNCONSUMED")。这样 RR1、RR3 这类漏消费在任意程序上都会当场失败关闭，不再只靠单测程序覆盖。对拍矩阵 M-A～M-D 认可。
- 【补充 1｜returnTransitRoot 与安全点补锁】M-B 里的 returnTransitRoot.kind === "composite"（返回含 gc 的结构体，出口有用户 drop 钩子）请配一刀撤回变异：撤回 `__ret_cr` 挂链后，压力档必须报 GC_AUDIT_MISSED_ROOT 或 UAF。safepoints 的 for_iter 与 user_drop_hook 两类，各至少有一条压力档用例在撤回对应审计插桩后变红。
- 【补充 2｜编译期守卫自证】在 /tmp 副本上做一次实验：从 FN_SHADOW_PLAN_CONSUMED_KEYS 删掉任意一个键，再给 NullifyReason 临时加一个枚举项，两种情况下 tsc --noEmit（E19）都必须报错。日志记录这一自证结果，证明 FC-13 确实生效。
- 【补充 3｜不得对 AST 做浅拷贝】§12.3 第 5 条的禁令列入实施后 grep 复核。新增的 emitCondIsChain、deferredOwnBinds、consumeMatchedScrutineeIfOwned 一律以原 AST 节点对象身份查 nullifyByNode / tempSlotByNode / localSlotByNode，不得构造替身节点。
- 【补充 4｜日志口径修正】§12.8 写“沿用 §8 既有 `<!-- impact-predict: {"added": [], ...} -->`”，与 §8 实际的 ```json impact-predict``` 代码块（expected_new_reject / expected_new_accept / expected_other_change 三个空数组）格式不一致。实施提交时请把这句改为引用 §8 的代码块原文，保持 impact_scan 预测 0 的口径不变。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **代码与单测提交**：`0af80d1b`（`[agy-code] fix(c99): exhaustive FnShadowPlan consumption, guards, temp roots, and D402 across all pattern shells`）
- **结构设计卡与第 0 步核对**：[`docs/log/tasks/T-20261207-c99-2b-domains-modules.md`](../log/tasks/T-20261207-c99-2b-domains-modules.md) §12–§13（设计卡 `8e46566b`，核对补充 `7475f2e8` 全数落实）
- **关键改动（全部为根本解决，0 临时补丁）**：
  1. **RR3 + `FnShadowPlan` 逐字段穷尽消费与双层守卫**：以单一 `C99ShadowPlanIndex` 取代旧 4 张并行表，编译期经 `FN_SHADOW_PLAN_CONSUMED_KEYS` + 5 组枚举 `assertNeverShadow` 锁死（`FC-13`），运行期经 `GC_SHADOW_PLAN_INVALID_REF`（`FC-14`）与 `finalizeFunctionDef` `verifyShadowPlanClosure`（`GC_SHADOW_PLAN_UNCONSUMED`）闭环校验；接通 `tempRootByExpr`、`returnTransitRoot`（`direct` + `composite` `__ret_slot`）、`temp_ka_guard`、`for_iter` / `user_drop_hook` 安全点审计，并同步补齐 `emitTempDropsSince` / `frameCleanupFnName` 及复合根两遍清退（RT-Vol.4 §5 先 drop 再摘除）与 `emitNewGcExpr` 构造事务顺序。
  2. **`D402` 全形态根治**：`gc_roots.ts` 为 `match`/`if is`/`guard is`/`while is`/`val` 消费型 `own` 模式补发 `nullifyPoints(own_move)`；`emit_pat.ts` 实现 `R08 §4.1` `SharedValue` 独立 retain + `FC-16` `if (matchVar)` 守卫包裹，并修复 `gc dyn`/`heap dyn` 向下转型绑定类型；四类控制流壳统一 `&&` 链窄化、守卫延迟 `own` 与 `consumeMatchedScrutineeIfOwned`（缺 `own_move` 点抛 `GC_OWN_MOVE_NULLIFY_MISSING` 失败关闭）。
  3. **新增永久门禁锁与对拍矩阵**：`gc_lower_tests.ts`（30/30）新增四入口 `own_move` 锁；`domains_modules_tests.ts`（13/13）新增 `D11`（穷尽消费 + `RW05` + `returnTransitRoot` + 安全点 28/28）、`D12`（`D402` 全形态 `jrt` + C99 stress + `ASan/UBSan`）、`D13`（`RW01` + `RW07` 对拍矩阵）。
- **提交态实测（`0af80d1b`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 370.8s，已由主控入账）：`regress` **49/49**，`regress --catalog` 一致，`preflight` 通过，`impact_scan` **0** 预测外变化，`patch_census` `S=78 F=29 T=5 R=244(+1) W=122(+1) K=47 G=12`。
  - `tsc --noEmit`：0 错误；`gc_lower_tests`：30/30；`core_tests`：13/13；`domains_modules_tests`：13/13。
  - `RW01`/`RW05`/`RW06`/`RW07` 全量留出探针（stress + `RW05/e3` 默认 `cyclic` + `RW06/{q1,q2,o1,o3}` ASan/UBSan）：**33/33 全部通过**。
  - 编译期守卫自证（`CT-1`/`CT-2`）+ 11 刀撤回变异（`M-RR3a`–`M-RR3d`、`M-D402a`–`M-D402d`）：**13/13 全部命中**（`/tmp` 副本独立执行并已清理）。
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d402) `D402` 已更新总览状态与轨迹至“🔎 自检通过，待独立验收”。

---

## 复核结论

- **结论：** 待用户裁定
- **验收方 / 日期：** `claude-acceptance`，2026-12-08；验收对象 `ec6cf34b`（返工代码 `0af80d1b`）；报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework3.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework3.md)
- **门禁：** regress 49/49、`--catalog` 一致、`impact_scan` 预测外变化 0、`patch_census` R+1/W+1（核实为规范卷号误计与模式穷尽 `switch`，非补丁）、fuzz 种子 `257757007`/`257757008` 健全性缺陷 0/0；本单套件 13/13、`gc_lower_tests` 30/30（验收线复跑）
- **Q1=A 落实：** RR3 与 `D402` 根治；`RW01`/`RW05`/`RW06`/`RW07` 与新增 `RW10` 矩阵（17 个）四档全过；撤回临时根锚定后 `D04`/`D11`/`D12`/`D13` 报 `GC_SHADOW_PLAN_UNCONSUMED` 变红
- **硬熔断：** RR4（本单范围）：`emit_expr.ts` 实参守卫（第 3543 行）与方法接收者守卫（第 3056 行）对 `peeled.gcExpr` 二次 `emitExpr`。`add2(mk(i).id, mk(4))` 中 `mk` 被调两次，第一次的结果未入根，C99 默认档报 `gc double release on DEAD object`，副作用计数断言失败；jrt 通过（`RW08`，首轮起即存在）
- **新登记台账：** `D403`（共用降级层对“只被取字段的 `gc` 右值临时值”漏发临时根。基线 jrt 报 `GC_AUDIT_MISSED_ROOT`，C99 上为二次释放；`RW09`）
- **待选：** A 同批修 RR4 与 `D403`（推荐，`IMPLEMENTING`）；B 只修 RR4（`IMPLEMENTING`）；C 暂停（`HOLD`）

---

## 人工决策记录（Q3：第 3 轮返工复核（ec6cf34b）结论：待用户裁定，已触发硬熔断。

Q1=A 要求的两项都已根治：
- RR3：逐）

- **选择：** A（退回实施，同批修 RR4（三处守卫复用已求值结果，重复发射时失败关闭）与 D403（降级层补临时根），并把 RW08、RW09 纳入对拍矩阵）；动作：resume（→ IMPLEMENTING）
- **说明：** 继续修复
- **拍板人与时间：** human，2026-12-08 01:39:33 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261207-c99-2b-domains-modules/decisions/T-20261207-c99-2b-domains-modules_Q3.md`

---

## 完成情况汇总（第 4 轮返工，Q3=A：RR4 + D403）

- **状态**：🔎 自检通过，待独立验收（`agy-code`，2026-12-08）
- **本轮代码与测试提交**：`58172055`（`[agy-code] fix(c99,lower): 根治 RR4 守卫重求值与 D403 匿名临时宿主跨安全点漏根（Q3=A）`）
- **关键改动（全部为根本解决，0 临时补丁）**：
  1. **RR4 根治 + 全模式重复发射失败关闭守卫**：在 `ActiveFnState` 引入 `emittedExprVals`/`duplicateEmittedExprs`/`externalExprDepth`；`call_arg`、`method_recv`、`for_iter` 全部 3 处 KA/KB 守卫改为复用已发射基址（缺失抛 `GC_GUARD_BASE_NOT_EMITTED`），彻底清除 `emitExpr(ctx, *.peeled.gcExpr)`（`grep` 0 残留）；`verifyShadowPlanClosure` 对全 GC 模式（0/1/2/3）启用同函数体 AST 节点重复 `emitExpr` 失败关闭拦截（`GC_EXPR_DUPLICATE_EMIT`）。
  2. **`D403` 根治（共用降级层 `gc_roots.ts`）**：沿 `walkExpr` 求值序精确传播 `hasLaterSafepoint`（覆盖二元操作数、调用实参/接收者、构造/字面量、条件/判别式与各类语句），对跨后续安全点的匿名强 `gc` 临时宿主（`FieldExpr`/`OptChainExpr`/`IndexExpr`/`UnaryExpr(*)` 等）登记 `tempRootByExpr`，使 `jrt`（`gplace`）与 C99（`anchorTempRootIfPlanned`）双端统一保根，且无后续安全点不增槽。
  3. **永久回归锁与 `RW08`/`RW09` 全矩阵**：`gc_lower_tests.ts`（31/31）新增第 31 项 `D403` 计划锁；`domains_modules_tests.ts`（14/14）新增 `D14_rw08_rw09_guard_reeval_and_d403_temp_field_matrix`（`RW08` 单/跨模块副作用计数 `== 1` + 400 轮循环 + `RW09` 全部模式，`jrt --fn main --gc-audit=stress` + C99 默认 `cyclic` + C99 `--gc-audit=stress` + ASan/UBSan + `live_allocs = 0`）。
- **提交态实测（`58172055`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 374.7s，已由主控入账）：`regress` **49/49**，`regress --catalog` 一致，`preflight` 通过，`impact_scan` **0** 预测外变化，`patch_census` `S=78 F=29 T=5 R=243 W=122(+1) K=47 G=12`。
  - `tsc --noEmit`：0 错误；`gc_lower_tests`：31/31；`core_tests`：13/13；`domains_modules_tests`：14/14。
  - `RW08`（含 `xmod`）/`RW09`/`RW10` 全部 39 个探针 × 3 档（`jrt --fn main --gc-audit=stress`、C99 默认 `cyclic`、C99 `--gc-audit=stress`）：**117 / 117 全部通过**（C99 全部 `live_allocs = 0`）。
  - 3 组撤回变异自证（`M-RR4a` 命中 `GC_EXPR_DUPLICATE_EMIT`、`M-RR4b` 命中 `x_gc` `CONTRACT_VIOLATION`、`M-D403a` 命中 `gc_lower_tests` #31 + `jrt` `GC_AUDIT_MISSED_ROOT` + C99 `gc double release on DEAD object`）：**3/3 命中**（`/tmp` 副本独立执行并已清理）。
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d403) `D403` 已更新总览状态并追加轨迹至“🔎 自检通过，待独立验收”。
- **详细记录**：[`docs/log/tasks/T-20261207-c99-2b-domains-modules.md`](../log/tasks/T-20261207-c99-2b-domains-modules.md) §14。

---

## 复核结论

- **结论：** 已验收
- **验收方 / 日期：** `claude-acceptance`，2026-12-08；验收对象 `be90cf99`（返工代码 `58172055`）；报告 [`2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`](../tests/2026-12-07_c99_2b_domains_modules_acceptance_rework4.md)（`PASS_WITH_NOTES`）
- **门禁：** regress 49/49、`--catalog` 一致、`impact_scan` 预测外变化 0、`patch_census` 仅 W+1（模式穷尽 `switch`，非补丁）、fuzz 种子 `257757009`/`257757010` 健全性缺陷 0/0；本单套件 14/14、`gc_lower_tests` 31/31（验收线复跑）
- **Q3=A 落实：**
  - RR4 根治：三处守卫复用已求值的基址，重复发射时报 `GC_EXPR_DUPLICATE_EMIT`，失败关闭。
  - `D403` 根治：降级层沿求值顺序为后续还有安全点的匿名临时宿主登记临时根。
  - 留出探针 `RW01`～`RW14` 全部回放或新跑，四档通过（例外项都已归入下面新登记的台账）。
  - 两刀撤回变异均变红。
- **台账收尾：** `D79`、`D138`、`D402`、`D403` 已验收（根本）
- **新登记（基线既有，与本单根因独立，不计入本单缺陷）：**
  - `D404`：C99 上 `return` 写入过的局部 `var Vec` 会二次释放。
  - `D405`：C99 对用户 `@operator` 方法失败关闭。
  - `D406`：降级层安全点判定漏掉用户 `==`/`!=`/`[]` 算符，jrt 报漏根；**须在 `D405` 落地前修**。
- **仍开放：** `D399`～`D401`
