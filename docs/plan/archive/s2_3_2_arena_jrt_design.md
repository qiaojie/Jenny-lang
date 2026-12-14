# `S2.3-2` 共用结构设计卡：Arena `jrt` 运行期语义与后端检查消除差分

> **状态：** v2（`agy-code`，2026-11-25，第 0 步返工修订：已按 R1～R6 与用户决策 Q1 拍板修订），**待独立复核**（`claude-acceptance`）。复核通过后开始编码。
> **覆盖范围：** 本卡同时覆盖批次 `B-20261125-s2-3-2-arena-jrt` 的两张串行单：
> - **第 1 单（本单）：** [`T-20261125-s2-3-2a-arena-jrt-runtime`](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)（Arena 全部运行期语义、全局表、侧表与冲突分流、`KR` 与延迟释放、单一发射出口）
> - **第 2 单：** [`T-20261125-s2-3-2b-arena-elide-diff`](../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)（`next/04 §4.5` / `§9.2` 两类检查消除开关与差分对抗测试；第 2 单第 0 步在本文 §11 复核增补，不另起新卡）
> **规范依据：** [`next/04`](../../design/specs/reference/11_arena_domain.md)（候选卷，含 `P-07 §3.3`、`P-21 乙`、`P-35`）、[`next/08`](../../design/specs/reference/15_diagnostics_registry.md) §2/§4、[`core/04`](../../design/specs/reference/04_errors_and_effects.md) §7、[`core/02`](../../design/specs/reference/08_ownership_and_borrowing.md) §2.3.1/§4.1/§4.7、[`library/builtin/arena.jni`](../../../library/builtin/arena.jni) / [`domains.jni`](../../../library/builtin/domains.jni) / [`marker.jni`](../../../library/builtin/marker.jni)、[P-35](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)（2026-11-24 全案拍板）。
> **先例：** [`S2.2-3` jrt 设计卡](./s2_2_3_jrt_handle_borrow_design.md)（出口解锁单一机制 §2.6、`gen`/`jrt` 分工 §2.9、失败关闭防线 §6、反例运行级验证 §7.4）。
> **基线探针：** [`docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/`](../../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/README.md)（`b01`～`b04`）；P-35 探针 [`docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/README.md)（含 `review/cx01`～`cx03`、`v05`、`v06`）。
> **决策 Q1（2026-11-25 拍板 A）：** §10 待裁定项 A1～A6 已全部由用户拍板定案，本卡 v2 已全部落入正文。

---

## 0. 一页结论

1. **运行期状态只在 `jrt`（`compiler/runtime/arena_rt.ts` + `Runtime` 实例）一处。** 全局分段 `ArenaTable`、首块头部 `ArenaHeader`（`active_muts` / `active_reads` / `active_slice_reads`）、底层块 `ArenaChunk` 与 `ARENA_STALE_ACCESS` 诊断事件均由 `Runtime` 实例持有；`gen.ts` 与 `arena_emit.ts` 不维护任何运行期表，也不 import `verify/` 的任何检查结论（§2.1、§3）。
2. **模块拆分不往巨文件硬堆（防坑 1）。** 新增四个边界清晰的小模块：① `compiler/src/core/safe_scope.ts`（中立层 `@safe` 作用域与理由提取）；② `compiler/src/core/arena_access.ts`（中立层纯 AST 分类器，采用回调注入，**只依赖 `core/ast.ts`，零 `verify/` 反向导入、零新增 `core/ → sema/` 依赖**）；③ `compiler/runtime/arena_rt.ts`（Arena 运行期数据结构与状态机本体）；④ `compiler/src/backend/js/arena_emit.ts`（后端唯一发射出口 `ArenaEmitter`，Arena 闭集内建方法直接消费 `sema/builtin_index.ts` 真值源）。`jrt.ts` 与 `gen.ts` 只加最小胶水（§2.1、§2.5、§2.9）。
3. **单一真值源零平行分类器（防坑 2，R3 选方案 (a)）。** `@safe` 覆盖边界、`get()?` 借用位/复制位角色分类（按“父 Core 节点 + 子表达式”由 `classifyArenaGetRole` 唯一判定，显式定性 `val r: T = p.get()?`、`var r = p.get()?`、`val r = own p.get()?`、带括号写法、`??` 右侧 5 类边界）与路径末级 Arena 间接查找全部下沉到 `core/`；`verify/safe_attr.ts`、`verify/arena/arena_typing.ts` 与 `verify/ownership_checker.ts`（经 `BcExpr.src` / `BcStmt.srcStmt`）强制改用同一中立函数，靠 `impact_scan` 零漂移与全量语料一致性测试双锁（§2.5）。
4. **出口释放严格沿用 `S2.2-3` §2.6 单一机制。** 新增 `ArenaGuardV` 作为 `GuardV` 第 3 通道（`chan: "arena"`），析构即解锁（先摘除侧表条目，再 `borrow--`，归零且 `pending` 时补做块释放）。所有词法/控制流出口汇入 `dropValue`；调用级只读/可写借用（`p.m()`、`foo(*p)`、`foo(p.get()?)`、`p.get()?.m()`、`f(mut *p)`）在调用返回后立即释放，避免同语句后续操作假冲突；`if is`/`match`/`guard is` 的切片/字符串临时守卫由 `bindPayload` 转移到绑定单元，避免 `rt.tend` 提前解锁（§2.6）。
5. **对象身份统一与块释放可观测。** Arena 对象/元素身份唯一定义为 `(chunkId, slot)`，`s[i]`、`s.at(i)`、`s[i..j][k]`、`m[i]` 全部落到同一 `(chunkId, slot)`；块释放时将全部 `chunk.freed = true`、所有单元置 `dead = true` 且**绝不调用 `dropValue` 或任何用户钩子**（零钩子解耦断言锁住）；绕过校验访问已释放块必抛 `Violation("UAF")`，为第 2 单差分测试提供尖牙（§2.2、§2.4）。
6. **两单衔接零重构与唯一显式例外（R4）。** 所有**静态类型为 `arena` 胖指针**的校验与侧表登记全部经 `ArenaEmitter.emitAccess(req)` 这一个出口发出（第 1 单挂 `NO_ELIDE_POLICY`，不实现第 2 单开关；第 2 单只需插拔 `ArenaElidePolicy`）；**唯一封闭例外**：`val m: []T = s.get_mut()?` 派生的 `m[i]` 因静态类型擦除为普通 `[]T`，生成器静态分不出其是否来自 arena，故其单元素写检查点与单元素 `mut` 借用由 `jrt` 经 `Loc.arenaSliceElem` 动态触发，并在第 2 单中显式声明为**不可消除**（§2.6、§2.9、§11）。
7. **规范出入与拍板全部闭环。** `runtime/03 §1` 落后于 `next/04`（登记 [`G-35`](../../ledger/spec_gap_ledger.md)，Q1 拍板 A1=A 本单不同步）；`next/04 §6.6` L568 确认为措辞残留（登记 [`G-36`](../../ledger/spec_gap_ledger.md)）；`BumpArena.new(cap: isize)` 负 `cap` 规范未定义（登记 [`G-37`](../../ledger/spec_gap_ledger.md) 与临时措施 [`T14`](../../ledger/compiler.md)，先按失败关闭抛 `OUT_OF_MEMORY` 且不写锁定语料）；`W0307-P2` 按 Q1 A5(i)=B 不改 `spec_corpus.ts`（§1.4、§7.1、§10）。

---

## 1. 基准与现状（SOP §4.2 第 1 项）

### 1.1 基准

- **基准 `HEAD`：** `10a4b610`（分支 `orch/T-20261125-s2-3-2a-arena-jrt-runtime`，起点含 `S2.3-1d` `5b5ad7b3` 与 `D247`/`D248` `e433041b`）。
- **核心文件基线行数（实测）：**
  - `compiler/runtime/jrt.ts`：4,884 行
  - `compiler/src/backend/js/gen.ts`：3,962 行
  - `compiler/src/backend/js/run.ts`：456 行
  - `compiler/src/backend/js/corpus.ts`：200 行
  - `compiler/src/verify/safe_attr.ts`：247 行
  - `compiler/src/verify/arena/arena_typing.ts`：666 行
  - `compiler/src/verify/arena/arena_ownership.ts`：163 行
  - `compiler/src/verify/arena/arena_provenance.ts`：330 行
- **路径简称：** `jrt.ts` = `compiler/runtime/jrt.ts`，`gen.ts` = `compiler/src/backend/js/gen.ts`，`run.ts` = `compiler/src/backend/js/run.ts`，`corpus.ts` = `compiler/src/backend/js/corpus.ts`。

### 1.2 规范逐字摘录

| 编号 | 出处 | 逐字摘录 |
| :- | :--- | :--- |
| **A-S1** | `next/04 §1.2` L173–184 | `JnArenaRef { idx: uint32_t, gen: uint32_t, obj: void* }`（16B）；`JnArenaSliceRef { idx: uint32_t, gen: uint32_t, ptr: void*, len: size_t }`（24B，空值 `idx = u32::MAX`）。 |
| **A-S2** | `next/04 §1.3` L206–207 | “`new arena(a) V`（`a: BumpArena`）一律产出 16B 胖指针 `arena(mut) V`（可隐式降级为 `arena V`）”；“求值次序：类型头参数 `a` 先于操作数，各求值一次”。 |
| **A-S3** | `next/04 §2` L221–223 | “1. **逻辑失效**：表项 `gen++`（1 条写指令，O(1)）；gen 到上限的表项标记退役（§3.2）；2. **读者计数为 0**：释放全部底层块（含首块，元数据随之消失）；表项未退役则进 freelist。O(块数)，无逐对象访问，不运行用户代码；3. **读者计数非 0**（派生借用仍存活）：表项记下首块位置并置‘待释放’，块暂不释放、表项暂不进 freelist；最后一个读者释放计数时（§4.2）见‘待释放’即执行第 2 步。” |
| **A-S4** | `next/04 §3.1` L247–257 | 首块头部 `JnArenaHeader` 维护 `mut_count` / `active_muts`（按条目值匹配删除的活跃 `mut` 根对象/单切片元素首地址小多重集）、`read_count` / `active_reads`（活跃只读借用侧表）、`slice_read_count` / `active_slice_reads`（活跃切片只读区间表 `(ptr, byte_len)`）。 |
| **A-S5** | `next/04 §3.2` L273–288 | 全局表项 `JnArenaEntry { owner_domain: u64, gen: u32, borrow: u32, pending: u32, prev_owned: u32, next_owned: u32, pending_head: void* }`；“每个执行载体维护本地确定性空闲 `idx` 栈（local LIFO freelist）与本载体活跃 Arena 双向链表头 `owned_arena_head: u32`”；“`gen == u32::MAX` 的表项永久退役（不归还 freelist），回绕不可能发生”；“第一次 `BumpArena.new` 时按需分配首页；不用 arena 的程序零成本。” |
| **A-S6** | `next/04 §3.4` L298–299 | “`BumpArena.new(cap)` 的 `cap` 是**首块容量**；用尽时追加块（可增长），已分配对象不移动；内存不足为致命级故障 `OUT_OF_MEMORY`”。 |
| **A-S7** | `next/04 §4.1` L319–329, L341 | `ArenaError { Invalid, Borrowed }`；“先判 `x.idx != u32::MAX`，再查全局表项 `entry.owner_domain == current_domain && entry.gen == x.gen`（S2 单线程下 `owner_domain == current_domain` 恒成立），失配返回 `ArenaError.Invalid`（`get_opt()` 返回 `null`）”。 |
| **A-S8** | `next/04 §4.1` L350 | “`@safe` 放行的每次直访均先校验 `x.idx != u32::MAX && entry.owner_domain == current_domain && entry.gen == x.gen`，失配触发可恢复级运行期故障 **`ARENA_STALE_ACCESS`**（纳入 `FaultCode.ArenaStaleAccess`，MVP 下按 `core/04 §7.4` 终止进程；诊断事件携带逻辑点位、`(idx, gen)` 与所处 `@safe` 申明位置/理由）。” |
| **A-S9** | `next/04 §4.2` L358–359 | “**四类只读借用入口**（登记 `active_reads` / `active_slice_reads` + `KR`，与活跃 `active_muts` 互斥；读-读不冲突）：① 只读 `self` 方法调用 `p.m(...)` / `(*p).m(...)`；② 只读实参 `foo(*p)` 与默认轨 `foo(p.get()?)`、`p.get()?.m(...)`（Q14）；③ 显式局部只读借用绑定 `val r = p.get()?`（Q12）；④ 视图借用 `*s` / `for x in s` / `s.get()?`。”<br>“**复制位置与冲突检查界线（附录 F E-m1）**：`return p.get()?`、`val v: T = *p`、`return *p`、`S { f: p.get()? }` 等不形成借用绑定的整值复制槽位，校验与查 `active_muts` 冲突后按位复制 `T` 并立即结束临时借用（不留存 `active_reads`）；`p.get_opt()` 遇失效或冲突统一返回 `null`（Q11）；**单字段读取 `p.f`** 不入 `active_reads`、不持 `KR`、不查 `active_muts`，校验 `(owner_domain, gen)` 后直接按偏移加载”。 |
| **A-S10** | `next/04 §4.2` L360–367 | **6 类封闭写入口**：1. 单对象/单元素 `mut self`；2. 单对象/单元素 `mut` 实参（含字段路径登记根首地址）；3. 单对象/单元素闭包 `mut` 捕获；4. 单对象局部 `val g = p.get_mut()?`；5. 整段切片局部 `val m = s.get_mut()?`（不入 `active_muts`，持 `KR`，单元素写与单元素 `mut` 借用按 `&m.ptr[i]` 走检查点或第 1～3 类）；6. 单次写入临时左值（`n.f = v`、`s[i].f = v`、`p.get_mut()?.x = v`、`*x = v`、`x.set(v)`，不入 `active_muts`，写入前过全侧表写检查点）。<br>**进入/退出保序**：“先校验 `owner_domain` 与 `gen`、检查 `borrow < u32::MAX`、再查侧表，未命中再 `borrow++` 并入集；退出严格逆序（先按值移出 `obj`，再 `borrow--`）。已跨入的 `self`/`param`/`g`/`r` 内部子操作走普通全所有权路径由 `A3` 把关，不重复入集。” |
| **A-S11** | `next/04 §4.2` L392 & `next/08 §4` L226 | “读者数可取到 `u32::MAX`；已为 `u32::MAX` 时再递增为可恢复级故障（`BORROW_COUNT_OVERFLOW`），不回绕”（注：Arena 上限为 `u32::MAX`，Handle / 普通对象通道为 `u32::MAX - 1`）。 |
| **A-S12** | `next/04 §6.5` L551–555 & `§6.6` L565–571 | `alloc_str` 空串不分配；`s[i..j]` 零拷贝只用 `len` 不查表项，越界 `INDEX_OUT_OF_BOUNDS`；`alloc_slice` / `empty_slice` 空切片不分配块内存但保留 `{ idx, gen }` 结果非空；`alloc_slice_fill(n, fill)` 在 `n < 0` 或溢出报可恢复级 `ARENA_SLICE_BAD_LENGTH`；`s.len()` 只读胖指针、空值得 `0`；`s.at(i)` 校验 `0 <= i < s.len()` 返回单对象胖指针；`==` 按 C15 规范化胖指针身份比较，不读块内存。 |
| **A-S13** | `next/04 §4.5` L421–425 & `§9.2` L672 | 两类后端检查消除前提（纯优化、语义零变化）：① 代际/空值校验消除须前导校验支配且区间内无 kill 点/未知调用/无 `.await`；② 借用侧表登记项消除须额外证明区间内无任何可能别名的写检查点（`cx03` 约束）。 |
| **A-S14** | `core/02 §2.3.1` 第 4 条 L120 & `§4.7` | 借用绑定受控入口含 `p.get()?`（直接局部绑定、只读实参、方法接收者）与 `val g = p.get_mut()?`；隐式守卫在每个运行析构的出口恰好释放一次。 |
| **A-S15** | `core/04 §7.4` L471 & `§7.5` L490 | “MVP：只有根域，没有隔离单元，可恢复故障一律按致命处置（终止进程）”；16 个非退役故障名与 `FaultCode` 1:1 对应（含 `ArenaStaleAccess`、`ArenaSliceBadLength`、`BorrowCountOverflow`、`RuntimeBorrowViolation`、`OutOfMemory`）。 |

### 1.3 现状实测（`HEAD` @ `10a4b610`，输出原样粘贴）

#### A. 代码现状断言（附 `文件:行号`）

- **`jrt.ts`（4,884 行）无 Arena 运行期结构**：
  - `ResKind`（`jrt.ts:78`）为 `"box" | "buf" | "strbuf" | "inst" | "node" | "stackbuf" | "guard" | "hobj"`，无 Arena 资源种类；
  - `Value`（`jrt.ts:301`～`:322`）无 `BumpArena` 与 `arena` 胖指针种类；`GuardV`（`jrt.ts:274`）只有 `HandleGuardV | FenceGuardV`；
  - `Runtime` 构造函数（`jrt.ts:569`～`:583`）只登记了 `HandleError`、`BoundsError`、`CastError`、`StrError`，**未登记 `ArenaError`**（故 `ArenaError.error_code()` / `message()` / `format()` 无法在 `jrt` 运行，`compiler/tests/builtins/run_tests.ts:1578` 明确注明属 `S2.3-2`）；
  - `callStatic`（`jrt.ts:3570`～`:3641`）无 `BumpArena` 分支；`builtin`（`jrt.ts:3918`～`:4470`）无 `arena` 分支。
- **`gen.ts`（3,962 行）对 Arena 失败关闭**：
  - `gen.ts:2950`：`if (e.head.ctor !== "heap" && e.head.ctor !== "handle") throw new Unsupported(\`new \${e.head.ctor}（vnext）\`, e.span);`；
  - `gen.ts:3705`～`:3715`：关联函数白名单含 `Vec` / `SlotBuf` / `String` / `str` / `literal`，不含 `BumpArena` → `BumpArena.new(...)` 走 `IdentExpr` 抛 `Unsupported("未定义的名字 BumpArena")`（`gen.ts:2712`）；
  - `gen.ts:2122`：`AnnotatedStmt` 目前直接穿透 `this.stmt(s.stmt)`，未提取语句级 `@safe` 位置与理由；
  - `gen.ts:538`～`:542` 已从 `BUILTIN_ERRORS_ALL` 动态装载 `ArenaError.Invalid` / `ArenaError.Borrowed` 变体（`S2.3-1d` 已根治）。
- **`run.ts`（456 行）自动驱动**：
  - `run.ts:353` 遇 `BumpArena` 或类型别名名抛 `NoDriver("未知类型 …")`；
  - `run.ts:361` 遇 `TypeRef` `ctor === "arena"` 抛 `NoDriver("arena 类型（vnext）")`。

#### B. 基线探针实测（`b01`～`b04`）

```text
--- docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b01_default_get.jn ---
[check]
段 docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b01_default_get.jn（lineOffset=1）：2 顶层声明，43 AST 节点，0 诊断
  声明：StructDecl Node; FnDecl main
check：零诊断通过。
[run]
◇ 不可执行：main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b01_default_get.jn:3）
✗ main：unrunnable  main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b01_default_get.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。

--- docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b02_safe_stale.jn ---
[check]
段 docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b02_safe_stale.jn（lineOffset=1）：3 顶层声明，49 AST 节点，0 诊断
  声明：StructDecl Node; FnDecl mk; FnDecl main
check：零诊断通过。
[run]
◇ 不可执行：mk：new arena（vnext）（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b02_safe_stale.jn:3）
◇ 不可执行：main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b02_safe_stale.jn:7）
✗ main：unrunnable  main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b02_safe_stale.jn:7）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 2 个。

--- docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b03_default_conflict.jn ---
[check]
段 docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b03_default_conflict.jn（lineOffset=1）：2 顶层声明，49 AST 节点，0 诊断
  声明：StructDecl Leaf; FnDecl main
check：零诊断通过。
[run]
◇ 不可执行：main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b03_default_conflict.jn:3）
✗ main：unrunnable  main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b03_default_conflict.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。

--- docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b04_slice_bad_len.jn ---
[check]
段 docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b04_slice_bad_len.jn（lineOffset=1）：1 顶层声明，34 AST 节点，0 诊断
  声明：FnDecl main
check：零诊断通过。
[run]
◇ 不可执行：main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b04_slice_bad_len.jn:2）
✗ main：unrunnable  main：未定义的名字 BumpArena（docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/b04_slice_bad_len.jn:2）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。
```

#### C. 26 条 `exec: skip`（指向 `S2.3-2`）在导出副本临时删 skip 后实测

检索命令：`grep -rn "exec: *skip" compiler/tests/spec_corpus | grep S2.3-2 | sort`（共 26 条）。在 `git archive HEAD` 导出副本删去这 26 行后运行 `node tools/spec_corpus.ts --verbose`：

```text
| E0322-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：未知类型 BumpArena）——扩驱动或标 // exec: driver |
| E0322-P2 | run | M5 | - | - | ❌ 接受但跑不通：pack_after_store:unrunnable pack_after_store：未定义的名字 BumpArena（/tmp/tmp.ZBF7QdGSbq/compiler/tests/spe |
| E0322-P3 | run | M5 | - | - | ❌ 接受但跑不通：build_doc:unrunnable build_doc：未定义的名字 BumpArena（/tmp/tmp.ZBF7QdGSbq/compiler/tests/spec_corpus/E0322 |
| E0322-P4 | run | M5 | - | - | ❌ 接受但跑不通：pack_val_unannotated:unrunnable pack_val_unannotated：未定义的名字 BumpArena（/tmp/tmp.ZBF7QdGSbq/compiler/t |
| E0322-P5 | run | M5 | - | - | ❌ 接受但跑不通：build_doc:unrunnable build_doc：未定义的名字 BumpArena（/tmp/tmp.ZBF7QdGSbq/compiler/tests/spec_corpus/E0322 |
| E0323-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0324-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0325-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0325-P2 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0327-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：未知类型 BumpArena）——扩驱动或标 // exec: driver |
| E0328-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0329-P2 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：未知类型 BumpArena）——扩驱动或标 // exec: driver |
| E0329-P3 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0329-P4 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0329-P5 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：未知类型 PaPtr）——扩驱动或标 // exec: driver |
| E0329-P6 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0331-P2 | run | M5 | - | - | ✅ 通过 |
| E0515-P32 | run | M5 | - | - | ❌ 驱动合成不出实参（泛型函数）——扩驱动或标 // exec: driver |
| E0515-P33 | run | M5 | - | - | ❌ 驱动合成不出实参（泛型函数）——扩驱动或标 // exec: driver |
| E0515-P34 | run | M5 | - | - | ❌ 驱动合成不出实参（泛型函数）——扩驱动或标 // exec: driver |
| E0515-P35 | run | M5 | - | - | ❌ 驱动合成不出实参（泛型函数）——扩驱动或标 // exec: driver |
| E0515-P36 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| E0515-P37 | run | M5 | - | - | ❌ 驱动合成不出实参（泛型函数）——扩驱动或标 // exec: driver |
| W0306-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| W0307-P1 | run | M5 | - | - | ❌ 驱动合成不出实参（构造不出实参：arena 类型（vnext））——扩驱动或标 // exec: driver |
| W0307-P2 | run | M5 | - | - | ❌ 无可执行入口——补入口函数或标 // exec: skip |
共 2042 条：run 1988/2013 通过；gap 25 条（待实现 25，已命中 0，误报 0）；known 4 条（未修 4，已修 0）。
```

（注：`E0331-P2` 起点已通过，仅涉 `null` 赋值与判等，其 `exec: skip` 为陈旧标注。）

### 1.4 已知规范出入核实（已登记 `docs/ledger/spec_gap_ledger.md`）

1. **`runtime/03 §1`（草案 v1，2026-10-30）落后于 `next/04` + `next/08` → 登记 `G-35`**：
   - 已核实 `runtime/03` L16–22 表项 `{gen, readers, head_chunk}` 与饱和水位 `0xFFFFFFFE` 落后于 `next/04 §3.2`（`{owner_domain, gen, borrow, pending, prev_owned, next_owned, pending_head}`、`gen == u32::MAX` 退役）；L39–40 销毁冲突报 `ARENA_BORROW_VIOLATION` 落后于 `next/04 §2` 延迟释放与 `next/08 §4` 退役表；L38 `REFCOUNT_OVERFLOW` 落后于 `BORROW_COUNT_OVERFLOW`。
   - **决策 Q1（2026-11-25 拍板 A1=A）：本单按 `next/04` + `next/08` 实现，不同步 `runtime/03 §1`。**
2. **`next/04 §6.6` L568 vs `next/04 §4.1` / `§4.2`（P-35 Q3 / Q8）→ 判定为措辞残留，登记 `G-36`**：
   - `next/04 §6.6` L568 原文：“`s[i]` / `for x in s` 按位复制（须满足 §4.1 免检条件，否则 `E0329`）”。该句落于 `S2.3-0`（2026-11-22，`P-07 §3.3.2`），早于 `P-35`（2026-11-24）。`S2.3-1d` 合入 P-35 时已修订 `§4.1`（L347 取消前端 L0 免检、6 类直访无 `@safe` 一律 `E0329`）与 `§4.2`（L358 第 ④ 类明确 `for x in s` 登记 `active_slice_reads` + `KR`），但漏改 `§6.6` L568 括号措辞。
   - 此外，P-35 矩阵 3（L352）原文同时确认：“在 `@safe` 下对 `arena []T` 执行 `for x in s` 持 `KR` 并按元素按位复制（`ArenaStorable ⟹ TrivialCopy`）”，即循环整体登记 `active_slice_reads` + `KR`，每趟绑定 `x: T` 按位复制，语义并无冲突。
   - **结论：属措辞残留，不触发 `NEED_HUMAN`；已登记 `G-36`，本单严格按 `next/04 §4.1` / `§4.2` 执行。**
3. **`BumpArena.new(cap: isize)` 负 `cap` 规范缺口 → 登记 `G-37` + 临时措施 `T14`**：
   - `library/builtin/arena.jni` 声明 `fn new(cap: isize) -> BumpArena`，`next/04 §3.4` 仅说明 `cap` 是首块容量、用尽追加块、内存不足报 `OUT_OF_MEMORY`，未规定 `cap < 0` 的处置。
   - **决策 Q1（2026-11-25 拍板 A5(ii)）：已登记 [`G-37`](../../ledger/spec_gap_ledger.md) 报用户待裁定；本单先按失败关闭临时措施 [`T14`](../../ledger/compiler.md) 实现（`cap < 0` 抛 `Fault("OUT_OF_MEMORY")`，代码标 `// TEMP(T14)`），不写任何把该行为锁死为规范的语料，待用户裁定后退役 `T14`。**

### 1.5 独立性护栏现状审计

`next_full_implementation_plan.md` 第 25 行要求 `backend/js/` 与 `runtime/jrt.ts` 不得 import `verify/` 的任何**结论**。实测现有 `import` 逐条审计：

| 位置 | 导入内容 | 性质判定 |
| :--- | :--- | :--- |
| `gen.ts:19`、`run.ts:30` | `verify/type_names.ts`（`declKeyOfDecl`、`unameOfKey`、`nomName` 等） | **纯名字/身份键工具**（不产生或消费任何检查结论） |
| `gen.ts:60` | `verify/decl_check.ts`（`checkDeclRules`、`typedCore`） | **仅用于就地触发定型注解**（`gen.ts:406–415`：`jenny run` 路径未跑检查器时调用 `checkDeclRules` 并忽略其诊断，仅取 AST 上写入的 `e.ty`/`e.coerce`/`e.inst`，不消费通过/拒绝结论） |
| `gen.ts:61` | `verify/decl_check/type_utils.ts`（`expandAliasWithMap`） | **纯类型别名展开工具** |
| `gen.ts:62` | `verify/decl_check/impl_pat.ts`（`patOfType`、`serPat`、`ImplPat`） | **纯 `impl` 目标模式序列化工具** |
| `jrt.ts:15` | `sema/builtins.gen.ts`（`FAULT_CODE_NAME_MAP`、`FAULT_CODE_VARIANTS`） | **内建真值源生成物**（非 `verify/`） |

**本单硬红线：** 本单新增与改动的 `backend/js/`、`runtime/` 代码**严禁** import `verify/safe_attr.ts`、`verify/arena/*`、`verify/ownership_checker.ts`、`verify/borrow_cfg/*` 或任何检查器结论；实施时在 `jrt_tests.ts` 补一条静态导入守卫测试锁死此边界。

---

## 2. 第 1 单设计：Arena `jrt` 运行期语义与后端发射

### 2.1 总原则与模块拆分（防坑 1）

沿用 `S2.2-3` 设计卡 §2.1 四原则（抽象机语义、不复判静态规则、单一真值源、未跑完不算干净），并按防坑指南坑 1 避免继续膨胀 4,884 行的 `jrt.ts` 与 3,962 行的 `gen.ts`：

| 新增/改动模块 | 归属层 | 职责 | 依赖方向 |
| :--- | :--- | :--- | :--- |
| **`compiler/src/core/safe_scope.ts`**（新增） | `core/` 中立层 | `@safe("...")` 作用域收集（函数级不入闭包体、语句级 6 类简单语句白名单、排除 `IfExpr`/`MatchExpr` 与闭包体）、最内层匹配与理由提取 | **只 import `core/ast.ts`、`frontend/span.ts`**（严格维持现有 `core/` 纯依赖边界） |
| **`compiler/src/core/arena_access.ts`**（新增） | `core/` 中立层 | Arena 胖指针类型谓词（`isArenaRef` / `isArenaMut` / `isArenaStr` / `isArenaSlice`）、`matchArenaBorrowCall`、`classifyArenaGetRole`（按“父 Core 节点 + 子表达式”判定 `get()` 借用/复制位）、6 写 / 4 读借用操作枚举 `ArenaOpKind` 及 `lastArenaIndirectionInExpr`（全部类型别名展开/类型查询采用回调注入） | **只 import `core/ast.ts`**（**严禁反向 import `verify/`，亦不新增 `core/ → sema/` 依赖**；Arena 闭集内建方法表直接由消费方查 `sema/builtin_index.ts`，不另建平行列表） |
| **`compiler/runtime/arena_rt.ts`**（新增） | `runtime/` | `GlobalArenaTable`、`ArenaEntry`、`ArenaHeader`、`ArenaChunk`、`BumpArenaV`、`ArenaPtrV`、`ArenaGuardV`、`ArenaStaleEvent` 与全部 Arena 运行期状态机操作 | 只 import `jrt.ts` 基础类型与错误类（零 `verify/` 依赖） |
| **`compiler/src/backend/js/arena_emit.ts`**（新增） | `backend/js/` | 唯一静态 `arena` 访问发射出口 `ArenaEmitter`（内含 `ArenaElidePolicy` 接口；第 1 单挂 `NO_ELIDE_POLICY`，第 2 单插拔消除分析器） | 只 import `core/ast.ts`、`core/safe_scope.ts`、`core/arena_access.ts`、`sema/builtin_index.ts`（`arena.jni` 单一真值源；零 `verify/` 依赖） |
| `compiler/runtime/jrt.ts`（薄胶水） | `runtime/` | `Value`/`GuardV`/`ResKind` 扩联合、`ArenaError` 从 `BUILTIN_ERRORS_ALL` 派生登记、把 `dropValue`/`storage`/`eq`/`place`/`retBinding`/`bindPayload`/`lwrite`/`call`/`callStatic`/`builtin` 分派到 `arena_rt.ts` | 零 `verify/` 依赖 |
| `compiler/src/backend/js/gen.ts`（薄胶水） | `backend/js/` | 实例化 `ArenaEmitter`，在 `NewExpr`/`CallExpr`/`FieldExpr`/`UnaryExpr`/`IndexExpr`/`AssignStmt`/`ValStmt`/`VarStmt`/`ForStmt`/`ClosureExpr` 统一经 `arenaEmit.emitAccess` 发出运行期调用 | 零新增 `verify/` 依赖 |

### 2.2 抽象机值表示、对象身份与可观测块释放

`jrt` 按抽象机语义判违例与故障，不依赖 16B / 24B 物理布局或 C ABI。

#### A. 核心数据结构（`compiler/runtime/arena_rt.ts`）

```ts
export interface ArenaObjId {
  readonly chunkId: number;   // ArenaChunk.id（单调唯一）
  readonly slot: number;      // 块内元素/对象槽位下标
}

export interface ArenaSliceInterval {
  readonly chunkId: number;   // chunk === null（空切片）时 chunkId = -1，不与任何槽位求交
  readonly lo: number;        // 含
  readonly hi: number;        // 不含（[lo, hi)）
}

export interface ArenaChunk {
  readonly id: number;
  readonly res: Res;          // ResKind 新增 "arena_chunk"（LEAK / DOUBLE_DROP 兜底）
  readonly cells: Cell[];     // 分配的对象与切片元素单元
  readonly strBufs: ArenaStrBuf[]; // 分配在块内的字符串缓冲
  freed: boolean;             // 块释放后置 true：任何绕过校验的读/写必抛 Violation("UAF")
}

export interface ArenaHeader {
  readonly idx: number;
  readonly gen: number;
  readonly chunks: ArenaChunk[];
  readonly activeMuts: ArenaObjId[];              // 按条目值匹配删除（小多重集，A-S4）
  readonly activeReads: ArenaObjId[];             // 按条目值匹配删除（LIFO 优先栈顶弹出）
  readonly activeSliceReads: ArenaSliceInterval[];// 活跃切片只读区间表
}

export interface ArenaEntry {
  ownerDomain: bigint;        // 当前属主并发域 ID（0n = JN_DOMAIN_UNBOUND，A-S5）
  gen: number;                // 代际号，0 起递增；达 genCap 永久退役（A-S5）
  borrow: number;             // 域级活跃借用计数 KR（读 + 写，上限 arenaBorrowCap 默认 0xFFFF_FFFF，A-S11）
  pending: boolean;           // 延迟释放标记（A-S3）
  prevOwned: number;          // 本域活跃 Arena 双向链表前驱 idx（-1 表示无）
  nextOwned: number;          // 本域活跃 Arena 双向链表后继 idx（-1 表示无）
  head: ArenaHeader | null;   // Live 时指向首块头部
  pendingHead: ArenaHeader | null; // Pending 时保留待释放首块头部
  state: "Free" | "Live" | "Pending" | "Retired";
}
```

#### B. `Value` 与 `GuardV` 扩展

| 值 | `jrt` 形态 | `storage()` | 说明 |
| :--- | :--- | :---: | :--- |
| `BumpArena` | `{ k: "arena", res: Res, idx: number, gen: number, head: ArenaHeader }` | `"unique"` | `ResKind` 新增 `"arena"`；析构走 §2.4 协议 |
| `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`（非空） | `{ k: "arena_ptr", mut: boolean, sub: "obj" \| "str" \| "slice", idx: number, gen: number, chunk: ArenaChunk \| null, strBuf: ArenaStrBuf \| null, base: number, len: number, elemType: string }` | `"trivial"` | `copy` 按位复制，`dropValue` 无动作；空切片/空串保留 `{ idx, gen }` 且 `chunk = null, len = 0`（非空值，A-S12） |
| 空 `arena` 胖指针 | JS `null` | `"trivial"` | 与 `HandleV` RF-2 同口径，复用 `T?` / `null` 既有逻辑（RF-2） |
| Arena 隐式借用守卫（`ArenaGuardV`） | `{ k: "guard", chan: "arena", mode: "read" \| "mut", arenaKind: "obj_read" \| "obj_mut" \| "slice_read" \| "slice_mut", res: Res, at: Loc, view: View \| null, idx: number, gen0: number, header: ArenaHeader, objId: ArenaObjId \| null, sliceSpan: ArenaSliceInterval \| null }` | `"unique"` | 作为 `GuardV` 第 3 通道；析构即先摘侧表、再 `KR--`、归零且 `pending` 补释放块（§2.6） |

#### C. 统一对象身份 `(chunkId, slot)` 与区间求交证明

- **单对象分配 `new arena(a) T { … }`** 在 `chunk` 尾部追加 1 个 `Cell`（`slot = chunk.cells.length`），产出 `ArenaPtrV { sub: "obj", chunk, base: slot, len: 1 }`，对象身份 = `(chunk.id, slot)`。
- **切片分配 `alloc_slice` / `alloc_slice_mut` / `alloc_slice_fill(n, fill)`** 在 `chunk` 尾部连续追加 `n` 个 `Cell`（起始槽 `base`），产出 `ArenaPtrV { sub: "slice", chunk, base, len: n }`（`n == 0` 时 `chunk = null, base = 0, len = 0`，保留 `{ idx, gen }`）。
- **四条路径落到同一身份**：
  1. `s[i]`：`chunkId = s.chunk.id, slot = s.base + i`；
  2. `s.at(i)`：返回 `{ sub: "obj", chunk: s.chunk, base: s.base + i, len: 1 }` → 身份 `(s.chunk.id, s.base + i)`；
  3. 子切片 `sub = s[i..j]`：返回 `{ sub: "slice", chunk: s.chunk, base: s.base + i, len: j - i }` → `sub[k]` 与 `sub.at(k)` 均为 `(s.chunk.id, s.base + i + k)`，与 `s[i + k]` / `s.at(i + k)` 完全一致；
  4. `val m = s.get_mut()?` 及其派生子切片 `m[i..j]`：底层 `View` 携带 `arenaSliceMut: { header, chunk, base }`，下标 `m[k]` 的 `Loc` 携带 `arenaSliceElem: { header, chunk, slot: base + k }`，与 `&s.ptr[k]` 同一身份！
- **区间求交公式**：
  - 单对象 `(c1, s1)` vs 切片区间 `(c2, lo, hi)`：`c1 === c2 && s1 >= lo && s1 < hi`；
  - 切片 `(c1, lo1, hi1)` vs 切片 `(c2, lo2, hi2)`：`c1 === c2 && lo1 < hi2 && lo2 < hi1`；
  - 字段路径（`p.f`、`p.a.b`、`s[i].f`）一律取根对象/根元素的 `Cell` 身份 `(chunkId, slot)`（A-S10）。

#### D. 块释放可观测性（第 2 单差分测试抓错误消除的基石）

- 释放块时（`freeArenaChunks(header, site)`）：遍历 `header.chunks` 的每个 `chunk`：
  1. 断言 `chunk.freed === false`（重复释放 → `Violation("DOUBLE_DROP")`）；
  2. 置 `chunk.freed = true`；
  3. 对 `chunk.cells` 中每个 `c`：置 `c.dead = true; c.state = "moved"; c.gen++`（**绝不调用 `dropValue(c.value)`**）；
  4. 对 `chunk.strBufs` 中每个 `sb`：置 `sb.freed = true`；
  5. `release(chunk.res, "arena_chunk", site)`。
- 任何访问（即使在第 2 单因错误消除而跳过 `ArenaTable` 代际校验！）在触达 `chunk.cells[slot]` 或 `chunk.strBufs` 时，先检 `chunk.freed` 与 `cell.dead` → 立即抛 **`Violation("UAF")`**，绝不可能读到旧值继续跑。

#### E. 表示事实清单（RF，规范未规定、`jrt` 显式选定）

| 编号 | 表示事实 | 规范口径 | 理由 |
| :- | :--- | :--- | :--- |
| **RF-1** | 抽象块按对象/元素槽位数组 `Cell[]` 组织，不模拟字节对齐与 16B/24B 指针布局 | `next/04 §1.2`（物理 ABI 属阶段 4 C99） | 抽象机只判语义违例与故障；`sizeof`/`alignof` 已由 `sema/type_id.ts` 独立计算 |
| **RF-2** | 空 `arena` 胖指针用 JS `null` 表示，不用 `idx = u32::MAX` 的对象 | `next/04 §4.1` C15：空与失效不可区分 | 与 `HandleV`（`S2.2-3` RF-2）一致，直接复用 `null` 判等与 `is null`；空非空切片（`empty_slice`）仍为 `ArenaPtrV`（`chunk = null, len = 0`）保留 `{ idx, gen }` |
| **RF-3** | 对象身份用 `(chunkId, slot)`，切片区间用半开槽位区间 `[lo, hi)` 而非 `(ptr, byte_len)` | `next/04 §3.1` 写 `(ptr, byte_len)` | 抽象机无物理地址，元素槽位区间与单元素槽位求交在语义上与字节区间完全等价且无地址依赖（满足 C9 禁裸地址） |
| **RF-4** | 一个 `Runtime` 实例持有一个单线程 `GlobalArenaTable` 与 `currentDomainId = 1n` | `next/04 §3.2` 进程级全局表，S2 单线程 `owner_domain == current_domain` 恒成立 | 与 `HandleTable`（`S2.2-3` RF-7）同口径；仍完整存储并校验 `ownerDomain`（单测可经钩子注入异域 `ownerDomain` 验证校验逻辑） |
| **RF-5** | `RuntimeOptions` 增测试专用 `arenaGenCap` / `arenaBorrowCap` / `arenaAllocCap` | `next/04 §3.2` / `§4.2`：`u32::MAX` | 与 `S2.2-3` J3 同理，使饱和退役、`BORROW_COUNT_OVERFLOW`、`OUT_OF_MEMORY` 在 `jrt_tests` 可达（Q1 已拍板 A2/A3=A） |
| **RF-6** | `ArenaGuardV` 放在单对象局部借用绑定槽（`val r = p.get()?` / `val g = p.get_mut()?`）内，`rt.place(c)` 穿透返回 `guard.at` | `next/04 §4.1` Q12：表面类型为 `T`，非 `borrow T` | 令 `g.f = v`、`f(mut g)` 中 `x = newVal` 原地写进块内且不冲掉绑定槽里的守卫；`retBinding(c)` 按值复制内层不移出守卫，守卫在作用域出口恰好解锁一次 |
| **RF-7** | 侧表小多重集在 `jrt` 中用有序数组实现（LIFO 优先从尾向头查找摘除），不模拟 4/16/32 槽阈值切哈希表 | `next/04 §3.1` 写头内联小栈/超阈值切哈希表 | 语义等价，抽象机下数组按值摘除完全确定且便于断言 |
| **RF-8** | `arena str` 按 JS UTF-16 长度与 `checkStrSliceBoundary`（与现有 `jrt.ts` `str` 一致） | `next/04 §6.5` 同 `str` | 与 `jrt.ts` 现有 `str` 行为一致（台账 `D170` 已挂账至 C99 前统一改 UTF-8 字节） |
| **RF-9** | `alloc_slice_fill(n, fill)` 安全上限参照 `new stack`（`ARENA_SLICE_CAP = 1 << 22` 或溢出 `Number.MAX_SAFE_INTEGER`） | `next/04 §6.6`：`n < 0` 或溢出报 `ARENA_SLICE_BAD_LENGTH` | 防止恶意超大 `n` 耗尽宿主机 JS 堆；`n < 0` 或超安全上限均报 `ARENA_SLICE_BAD_LENGTH` |
| **RF-10** | 全局 `ArenaTable` 首页按需懒分配，空闲槽按本地 **LIFO 栈**（`free.pop()`）确定性复用 | `next/04 §3.2` L285：“local LIFO freelist” | 与 `HandleTable` 的升序复用区分开，严格遵守 `next/04 §3.2` 规范原文 |

### 2.3 全局分段 `ArenaTable`、代际与内建错误

- **单例与无全民税**：`Runtime` 实例持有 `private readonly atab = new GlobalArenaTable(opts)`，初始 `entries = []`、`free = []`（LIFO 栈）、`ownedArenaHead = -1`、`currentDomainId = 1n`。未调用 `BumpArena.new` 的程序零表项分配。
- **`BumpArena.new(cap: isize)` 负 `cap` 临时措施（`G-37` / `T14`，Q1 拍板）**：`next/04 §3.4` 未定义 `cap < 0` 语义，已登记 [`G-37`](../../ledger/spec_gap_ledger.md) 报用户待裁定；本单在 `arenaNew` 中先按失败关闭临时措施处理（`if (cap < 0n) throw new Fault("OUT_OF_MEMORY", ...)`，代码标注 `// TEMP(T14)`，登记 [`compiler.md`](../../ledger/compiler.md) `T14`），**绝不写任何把负 `cap` 行为锁死为规范的语料**。
- **`owner_domain` 存储与校验**：每次 `BumpArena.new` 写入 `entry.ownerDomain = atab.currentDomainId`（同时内部断言 `entry.gen < arenaGenCap`）；每次访问均严格按规范三条条件校验 `ptr !== null && entry.ownerDomain === atab.currentDomainId && entry.gen === ptr.gen`（R2）。提供仅限 `jrt_tests` 使用的内部方法 `atab.setDomainForTest(id)` / `atab.setEntryOwnerForTest(idx, id)` 以测试异域失配（及撤回变异 M2）。
- **饱和退役（R1，与 `next/04 §3.2` 逐字对齐）**：每次域销毁**先执行 `entry.gen++`**；若递增后 **`entry.gen >= arenaGenCap`**（默认 `0xffff_ffff`，即 `u32::MAX`），立即置为饱和退役（`entry.state = "Retired"`，**绝不归还 `free` 栈、永不再分配**）。因此凡在役表项必满足 `entry.gen < arenaGenCap`（且发出的全部胖指针均满足 `ptr.gen < arenaGenCap`），退役表项 `entry.gen === arenaGenCap` 与一切历史胖指针自然失配，无需靠 `jrt` 独有的 `state` 字段兜底！
- **`BORROW_COUNT_OVERFLOW`**：每次进入读/写借用增加 `KR` 前，检查 `entry.borrow >= arenaBorrowCap`（默认 `0xffff_ffff`，严格按 `next/08 §4` L226 区分于 Handle 的 `u32::MAX - 1`），达上限抛 `Fault("BORROW_COUNT_OVERFLOW")`，不回绕、不修改侧表与计数。
- **`ArenaError` 单一真值源登记**：`Runtime` 构造函数中从 `BUILTIN_ERRORS_ALL`（导入自 `compiler/src/sema/builtins.gen.ts`）读取 `ArenaError` 变体清单（`Invalid`、`Borrowed`）并登记进 `this.errors`，不再手写变体名数组，使 `ArenaError.error_code()`、`variant_name()`、`message()`、`declared_message()`、`format()`、`to_any_error()` 全部开箱即用（同步关闭 `builtins/run_tests.ts:1578` 注释所留项）。

### 2.4 销毁序与零钩子解耦

- **`BumpArena` 析构唯一入口**：`dropValue` 新增 `case "arena": this.dropBumpArena(v, site); return;`。作用域出口（`exit`）、提前返回/传播/跳转（`unwindTo`）、显式 `drop a`（`dropCell`）、重绑定 `a = BumpArena.new(…)`（`assign`/`store`）、结构体字段覆写 `d.arena = …`（`lwrite`）、宿主结构体/枚举/容器析构（`dropValue` 递归）及 `own a` 移交终点，**全部经既有析构链汇入 `dropBumpArena`，零新增语法特判**。
- **三步协议（A-S3，含 R1 修正）**：
  1. 校验 `v.res.live`（重复析构 → `Violation("DOUBLE_DROP")`）并 `release(v.res, "arena", site)`；校验 `entry.state === "Live" && entry.gen === v.gen && entry.gen < arenaGenCap`（否则内部断言 FC-11）；从 `ownedArenaHead` 双向链表摘除 `v.idx`；
  2. **逻辑失效（先增后判饱和，R1）**：执行 **`entry.gen++`**；`const retired = entry.gen >= arenaGenCap`（递增后等于 `arenaGenCap` 即永久退役，不归还 `free` 栈）；
  3. **分流释放**：
     - `entry.borrow === 0`：立即 `freeArenaChunks(v.head, site)`，`entry.head = null`，`entry.ownerDomain = 0n`；若 `retired` 置 `state = "Retired"`（不入栈），否则置 `state = "Free"` 并 `free.push(v.idx)`（LIFO）；
     - `entry.borrow > 0`：置 `entry.pending = true`，`entry.pendingHead = v.head`，`entry.head = null`，`entry.state = "Pending"`（块暂不释放、表项暂不入 `free` 栈；此时 `entry.gen` 已在第 2 步递增，故新访问自然因 `entry.gen !== ptr.gen` 判失效）。待最后一个 `ArenaGuardV` 解锁使 `entry.borrow` 降为 `0` 时，执行 `freeArenaChunks(entry.pendingHead, site)`，清空 `pending`/`pendingHead`/`ownerDomain = 0n`，再按 `entry.gen >= arenaGenCap` 置 `"Retired"`（不入栈）或 `"Free"` + `free.push(idx)`。
- **零钩子解耦断言**：`Runtime` 维护只读单调计数器 `userDropHookCalls`（每次执行结构体/枚举用户 `drop` 钩子时递增）与 `dropValueCalls`（每次进入 `dropValue` 时递增）。`freeArenaChunks` 前后断言 `dropValueCalls === beforeDrop && userDropHookCalls === beforeHook`，从结构上与运行时双重锁死“域销毁不运行任何用户代码、不对 arena 对象调 `dropValue`”。

### 2.5 单一真值源下沉方案（防坑 2，R3 选方案 (a) + 依赖边界守卫）

三类分类器全部下沉至中立层 `compiler/src/core/`（与既有 `core/drop_hook.ts`、`core/operator_attr.ts` 同层），**严守现有 `core/*.ts` 纯依赖方向（只 import `frontend/` 与 `core/`，零 `verify/` 反向导入、零新增 `core/ → sema/` 依赖）**；Arena 闭集内建方法由 `verify/arena/arena_typing.ts` 与 `backend/js/arena_emit.ts` 直接查 `sema/builtin_index.ts`（`arena.jni` 唯一真值源）：

| 分类器 | 现行位置 | 下沉目标（中立层 `core/`） | `verify/` 强制接入（零结论漂移） | `backend/js/` 消费方式 |
| :--- | :--- | :--- | :--- | :--- |
| **1. `@safe` 覆盖范围与理由** | `verify/safe_attr.ts` (`isValidSafeAttr`, `STMT_SAFE_ALLOWED`, `collectClosureBodySpans`, `walkAstForStmtSafe`, `collectFnSafeScope`, `collectSafeScopes`, `coversDiag`) | **`core/safe_scope.ts`**：导出 `isValidSafeAttr`、`extractSafeReason`、`SafeScopeInfo`、`collectSafeScopes(core, enableStmt)`、`findInnermostSafeScope(scopes, span)` | `verify/safe_attr.ts` 改为直接调用 `collectSafeScopes` 与 `findInnermostSafeScope`（仅留 `SAFE_SUPPRESSIBLE` 与 `W0307` 逻辑） | `gen.ts` 装载每文件时调一次 `collectSafeScopes(inp.ast, true)`；`arenaEmit` 按 `expr.span` 调 `findInnermostSafeScope` 取 `{ safeSite, safeReason }` |
| **2. `get()?` 借用位 vs 复制位分类（R3 方案 (a)）** | `verify/ownership_checker.ts`（`:361` `arenaBorrowCall`、`:1335` 绑定域锁、`:2045–:2061` 实参/接收者） | **`core/arena_access.ts`**：导出 `matchArenaBorrowCall(e, resolveType)` 与 **`classifyArenaGetRole(parent, e, resolveType)`**（基于“父 Core 节点 `ArenaGetParent` + 子表达式 `Expr`”的唯一判定函数，见下表） | `borrow_cfg/ir.ts` 在 `BcStmt("bind")` 增可选 `readonly srcStmt?: ValStmt \| VarStmt`（`build.ts:869,893` 透传）；`ownership_checker.ts`（`:361`/`:1335`/`:2045–:2061`）**经 `BcExpr.src` / `BcStmt.srcStmt` 强制改用** `matchArenaBorrowCall` 与 `classifyArenaGetRole`，并用 `impact_scan` 锁零漂移 + 新增全量语料一致性测试 | `gen.ts` 在 `ValStmt` / `VarStmt` / `CallArg` / `MethodRecv` / 其余位置把父 Core 节点与子表达式直接交给同一个 `classifyArenaGetRole` |
| **3. 路径末级 Arena 间接与类型谓词** | `verify/arena/arena_typing.ts`（`:51–:72`、`:514–:541` `lastArenaIndirectionInExpr`） | **`core/arena_access.ts`**：导出 `ArenaRefType`、`isArenaRef`、`isArenaMut`、`isArenaStr(t, expandAlias)`、`isArenaSlice(t, expandAlias)`、`lastArenaIndirectionInExpr(e, resolveType)`、`ArenaOpKind`（**通过 `resolveType` / `expandAlias` 回调注入，不依赖 `DeclCheckCtx`，零 `verify/` 导入**） | `verify/arena/arena_typing.ts` 传入 `(x) => expandTypeAlias(dc, synthFn(x))` 复用 `core/arena_access.ts`；内建闭集方法继续直接查 `sema/builtin_index.ts` | `arena_emit.ts` 与 `gen.ts` 传入 `(x) => expandAliasWithMap(x.ty, aliasMap)` 复用 `core/arena_access.ts`；内建闭集方法同样直接查 `sema/builtin_index.ts` |

#### `classifyArenaGetRole(parent, e, resolveType)` 封闭规则与 R3 五种边界形态定性

`ArenaGetRole = "local_bind_read" | "local_bind_mut" | "ro_arg" | "method_recv" | "view_borrow" | "copy_slot"`。
`ArenaGetParent = { kind: "ValStmt", stmt: ValStmt } | { kind: "VarStmt", stmt: VarStmt } | { kind: "CallArg", mode: "mut" | "own" | null } | { kind: "MethodRecv" } | { kind: "Other" }`。

- 切片/字符串接收者（`arena str` / `arena []T` / `arena(mut) []T`）的 `get()` / `get_opt()` 无论父节点为何一律判 **`"view_borrow"`**（产出视图，登记 `active_slice_reads` + `KR`）；`get_mut()` 一律判 **`"local_bind_mut"`**（或 `PlaceCall` 临时可写守卫）。
- 单对象接收者（`arena T` / `arena(mut) T`）的 `get_mut()` 在 `ValStmt`/`VarStmt` 判 **`"local_bind_mut"`**，在 `MethodRecv` 判 **`"method_recv"`**，其余为单次写/临时可写借用；`get_opt()` 恒按可选复制位（查 `active_muts`，冲突/失效返 `null`）。
- **单对象 `p.get()?` 的五种关键边界形态（R3 逐条锁定，`ownership_checker.ts` 与 `gen.ts` 严格共用同一结果）**：

| 边界形态 | Core AST 父节点与子表达式 | `classifyArenaGetRole` 返回 | 语义与健全性依据 |
| :--- | :--- | :---: | :--- |
| **`val r: T = p.get()?`**（带显式类型标注的 `val`） | `ValStmt`（`pattern: PatternBinding`、`typeAnn: T`）+ `PropagateExpr(CallExpr(p.get))` | **`"local_bind_read"`（借用位）** | `next/04 §4.2` L358 明确写明 `val r = p.get()?`（`val r: T = p.get()?`，Q12）为局部只读借用绑定：登记 `active_reads` + `KR`，`ownership_checker` 挂同函数域锁 |
| **`var r = p.get()?`**（含 `var r: T = p.get()?`） | `VarStmt` + `PropagateExpr(CallExpr(p.get))` | **`"copy_slot"`（复制位）** | `var r` 为可变局部槽（静态类型 `T` 非 `borrow T`，`ownership_checker.ts:3322` 放行 `r.f = v` 与 `r = other`）；若存 `ArenaGuardV(obj_read)` 会写穿只读 `arena T` 破坏健全性！故单对象 `var r = p.get()?` 必须走复制位（查域与 `active_muts` 冲突后按位复制进局部可变槽并立即释放临时借用，不持 `active_reads`/`KR`；`ownership_checker` 同判不挂域锁，全仓 0 既有语料漂移）。注：`var g = p.get_mut()?` / `var m = s.get_mut()?` 仍为 `"local_bind_mut"`（兼容 `E0325-N2.jn:12`），`var v = s.get()?` 仍为 `"view_borrow"` |
| **`val r = own p.get()?`**（含 `val own r = p.get()?`） | `ValStmt` + `OwnExpr(PropagateExpr(CallExpr(p.get)))` | **`"local_bind_read"`（借用位）** | `core/02 §2.1`（台账 D114）：`p.get()?` 是平凡类型临时调用结果，多写的 `own` 是空操作（`W0203`）；`classifyArenaGetRole` 在 `ValStmt` 上剥除 `OwnExpr`（与 `ownership_checker.ts:1329,1335` 现行行为完全一致，0 漂移），按 `val r = p.get()?` 归局部只读借用绑定 |
| **带括号写法 `val r = (p.get()?)`、`foo((p.get()?))`、`(p.get()?).m()`、`return (p.get()?)`** | `core/lower.ts:36-37` 已剥除 `GroupExpr`，仅在节点留 `grouped?: true` 透明标记 | **与无括号完全相同**（依次为 `"local_bind_read"` / `"ro_arg"` / `"method_recv"` / `"copy_slot"`） | 对齐台账 D12 括号透明裁定（`core/ast.ts:91-95`）：`classifyArenaGetRole` 忽略 `grouped`，检查器与生成器天然一致 |
| **`??` 右侧 `opt ?? p.get()?` / `val r = opt ?? p.get()?` / `x ?? return p.get()?`** | 父节点为 `BinaryExpr("??")` 或 `DivergeExpr`（归 `{ kind: "Other" }`） | **`"copy_slot"`（复制位）** | `val r = opt ?? p.get()?` 的初始化式是合流表达式而非直接借用绑定，左臂产拥有值而右臂若产守卫会导致绑定析构态分裂；`ownership_checker.ts:437-478` 亦不挂域锁。故单对象一律走复制位（查域与 `active_muts` 后按位复制立即释放）。注：切片/串 `opt ?? s.get()?` 产出视图恒为 `"view_borrow"`，仅右臂求值时建守卫并在绑定/合流处移交 |

**双保险一致性守卫（Batch 1 落地）：** ① 迁移 `ownership_checker.ts` 后即跑 `impact_scan` 锁全仓 0 漂移；② 在 `compiler/tests/runtime/jrt_tests.ts` 增一条自动化一致性测试：对全部 Arena 语料分别收集 `ownership_checker.ts` 判定为借用位的 `get()` 源码 span 集合与 `gen.ts` / `ArenaEmitter` 判定为借用位的 `get()` span 集合，断言两集合**完全相等**。

### 2.6 出口释放单一机制（沿用 `S2.2-3` §2.6）

**核心机制：** `ArenaGuardV` 是 `GuardV` 的第 3 通道（`chan: "arena"`），自带 `Res("guard", ...)`，经 `dropValue → case "guard" → dropArenaGuard` 解锁：
1. `this.release(g.res, "guard", site)`（二次释放即 `DOUBLE_DROP`，漏释放即驱动结束 `LEAK`）；
2. **退出保序（A-S10）**：
   - 先按值从对应侧表摘除条目（`obj_read` → `header.activeReads`；`obj_mut` → `header.activeMuts`；`slice_read` → `header.activeSliceReads`；`slice_mut` 不在侧表）；若找不到对应条目 → **内部断言（FC-3）**；
   - 再查 `entry.borrow <= 0` → **内部断言（FC-2，`KR` 下溢）**；否则 `entry.borrow--`；
   - 若 `entry.borrow === 0 && entry.pending` → 补做延迟块释放 `freeArenaChunks(entry.pendingHead, site)` 并归还/退役表项。

**全部出口形态覆盖表：**

| 出口 / 持有形态 | 落点 | 释放时机与“恰好一次”保证 |
| :--- | :--- | :--- |
| 局部借用绑定 `val r = p.get()?`、`val g = p.get_mut()?`、`val m = s.get_mut()?`、`val v = s.get()?`、`val v = *s` | `rt.decl(name, guard, owned=true)` | 块尾（`exit`）、`return`/`?`/`raise`/`break`/`continue` 含标号（`unwindTo`）、`drop`（`dropCell`）、`var` 重绑（`assign`）全部走 `dropValue` |
| `if is` / `while is` / `match` / `guard is` 绑定（`if s.get_opt() is some(v)`、`match s.get() { ok(v) -> … }`、`guard s.get_opt() is some(v) else { return }`） | `bindPayload` 见 `stmtTemp` 槽内是 `ArenaGuardV` 时，将其**移交**进绑定单元（`owned: true`，源临时置 `moved`） | 绑定存活期精确等于所在块/臂/外围作用域，不被 `rt.tend` 提前解锁，也不泄漏 |
| 调用级借用：`p.m(...)`、`(*p).m(...)`、`p.get()?.m(...)`、`p.get_mut()?.m(...)`、`foo(*p)`、`foo(p.get()?)`、`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`f(mut m[i])` | 入 `rt.tmp(guard)` 登记到 `temps`（防后续实参 `?` 提前退出泄漏），**调用返回后立即 `rt.dropTempCell(gLoc, st)`**（LIFO 逆序） | 正常返回立刻释放（避免同语句 `p.score() + p.bump()` 假冲突）；中途 `?` 传播由 `unwindTo → tend` 兜底释放，绝不双解（`dropCell` 已置 `moved`） |
| 位置调用左值 `p.get_mut()?.x = v`、`s.get_mut()?[i] = v` | `lvalueSeg` 放入 `rt.tmp(guard)`，语句末 `rt.tend` 释放 | 与 `S2.2-3` `h.get_mut()?.v = 3` 同一去糖 |
| `for x in s`（`@safe` 迭代 `arena []T` / `arena(mut) []T`） | 循环外围 `rt.enter(); const $ag = rt.decl("<for arena>", guard, true); … rt.exit()` | 正常结束、`break`（含标号）、`return`、`?`、`raise` 经 `exit`/`unwindTo` 恰好释放一次 |
| 闭包 `mut` 捕获 `fn[mut x = p.f]` / `fn[mut x = s[i]]` | `ArenaGuardV` 存进闭包外围作用域的拥有槽（`rt.decl("<arena cap>", guard, true)`），闭包捕获 `guard.at` | 随外围作用域退出释放（闭包不能逃出该作用域，静态 `E0205`） |
| `catch` 处理体 / `??` 发散分支（`x ?? return 0`） | `catch` 失败时无 guard 产生；发散右侧经 `unwindTo` 退栈 | 自动覆盖 |
| `own` 易主（如 `val d = Document { arena: own a, root: r }`） | `move`/`take` 将旧槽置 `moved`、新槽 `owned=true` | `BumpArena` 只在新主终点析构一次 |
| **跨 `.await` 乱序摘除（`next/04 §4.2` / `§7`）** | **当前 `jrt` 不可达**（`gen.ts` 尚无 `AwaitExpr` / `async fn` 状态机，属 `v0.4`） | 侧表底层仍按**按值摘除**实现（天然支持乱序），`gen.ts` 遇 `AwaitExpr` 保持 `Unsupported`（FC-16） |

**已跨入的内部子路径不重复检查（A-S10 末句）与 `m[i]` 动态标记说明（R4）：**
- `ArenaGuardV(obj_read | obj_mut)` 的 `guard.at` 是**已授权位置**（不带 `arenaSliceElem` 标记）；通过 `r`/`g`/`self`/`param` 做的内部读/写/字段访问直接读写 `chunk.cells[slot]`（仍受 `chunk.freed` UAF 保护与 `rcheck` `writeGate` 保护），不重复入侧表、不误撞自身登记项。
- `ArenaGuardV(slice_mut)`（`val m = s.get_mut()?`）的 `View` 携带 `arenaSliceMut: { header, chunk, base }`，其元素 `m[i]`（及派生子切片 `m[a..b][k]`）产出携带 `arenaSliceElem: { header, chunk, slot }` 的 `Loc`：`lwrite`/`indexSet`/`compoundAssign` 见 `arenaSliceElem` 动态执行单元素写检查点（冲突报 `RUNTIME_BORROW_VIOLATION`），`mutPlace`/`call(mut self)`/`closure(mut)` 见 `arenaSliceElem` 动态入 `active_muts` + `KR`。**这是 `ArenaEmitter.emitAccess` 单一发射出口的唯一封闭例外**（理由与第 2 单处置见 §2.9 与 §11）。

### 2.7 活跃读写侧表、进入/退出保序与冲突分流总表

**进入保序（严格 4 步，A-S10，含 R2 修正）：**
1. **规范三条校验谓词（与 `next/04 §4.1` 逐字一致，不掺杂 `state`）**：校验非空（`ptr !== null`，对应 `x.idx != u32::MAX`）、`entry.ownerDomain === atab.currentDomainId`、`entry.gen === ptr.gen`（任一失配 → 直接返回失效结果，不查侧表、不改计数）。**三条通过后**，再做内部不变量断言 `if (entry.state !== "Live") throw new Error("jrt 内部断言：Arena 表项状态不变量破损")`（同 FC-11 口径；因 `Free`/`Pending`/`Retired`/`Reused` 全部已由 `gen++` 或 `ownerDomain = 0n` 拦截，绝不可能漏入非 `Live` 状态）；
2. 若需持 `KR`，校验 `entry.borrow < arenaBorrowCap`（达上限 → 抛 `Fault("BORROW_COUNT_OVERFLOW")`，不改侧表与计数）；
3. 查侧表冲突（写入口与写检查点查 `active_muts` + `active_reads` + `active_slice_reads`；只读借用与复制位仅查 `active_muts`；单字段读不查侧表；命中 → 冲突结果，不改侧表与计数）；
4. 若需持 `KR`：`entry.borrow++` 并压入对应侧表（`slice_mut` 只 `borrow++` 不入侧表）。

**冲突分流总表（每格标注 `next/04` 依据）：**

| 入口类别 | 典型写法 | 轨道 | 失效/空值结果 | 冲突判定（检查哪些表） | 冲突结果 | 成功动作（侧表与 `KR`） | 规范依据 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **写 1：`mut self`** | `p.mut_m()`、`(*p).mut_m()`、`s[i].mut_m()`、`m[i].mut_m()` | `@safe` 直访 / `m[i]` | `ARENA_STALE_ACCESS` | `active_muts ∪ active_reads ∪ active_slice_reads` | `RUNTIME_BORROW_VIOLATION` | 入 `active_muts` + `KR++`（调用结束释放） | §4.1 L350、§4.2 L361/367 |
| **写 2：`mut` 实参** | `f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`f(mut m[i])` | `@safe` 直访 / `m[i]` | `ARENA_STALE_ACCESS` | `active_muts ∪ active_reads ∪ active_slice_reads`（按根对象/根元素） | `RUNTIME_BORROW_VIOLATION` | 入 `active_muts` + `KR++`（调用结束释放） | §4.1 L350、§4.2 L362/367 |
| **写 3：闭包 `mut` 捕获** | `fn[mut x = p.f]`、`fn[mut x = s[i]]` | `@safe` 直访 / `m[i]` | `ARENA_STALE_ACCESS` | `active_muts ∪ active_reads ∪ active_slice_reads` | `RUNTIME_BORROW_VIOLATION` | 入 `active_muts` + `KR++`（外围作用域出口释放） | §4.1 L350、§4.2 L363/367 |
| **写 4：单对象 `get_mut()`** | `val g = p.get_mut()?`、`s.at(i).get_mut()?` | 默认轨 | `Err(ArenaError.Invalid)` | `active_muts ∪ active_reads ∪ active_slice_reads` | `Err(ArenaError.Borrowed)` | 入 `active_muts` + `KR++`（绑定出口释放） | §4.1 L329、§4.2 L364/367 |
| **写 5：整段切片 `get_mut()`** | `val m = s.get_mut()?` | 默认轨 | `Err(ArenaError.Invalid)` | 切片区间与 `active_muts ∪ active_reads ∪ active_slice_reads` 求交 | `Err(ArenaError.Borrowed)` | **不入 `active_muts`**，仅 `KR++`（绑定出口释放） | §4.1 L329、§4.2 L365、P-35 L183 |
| **写 6a：默认轨单次写** | `p.set(v)?`、`p.get_mut()?.x = v`、`s.get_mut()?[i] = v` | 默认轨 | `Err(ArenaError.Invalid)` | `active_muts ∪ active_reads ∪ active_slice_reads` | `Err(ArenaError.Borrowed)` | 不入集（`get_mut()?` 临时守卫语句末即释），先查后写 | §4.2 L366、P-35 D.5 |
| **写 6b：直访/切片单次写** | `p.f = v`、`*p = v`、`s[i] = v`、`s[i].f = v`、`m[i] = v`、`p.f += 1` | `@safe` 直访 / `m[i]` | `ARENA_STALE_ACCESS` | `active_muts ∪ active_reads ∪ active_slice_reads` | `RUNTIME_BORROW_VIOLATION` | 不入集，右值与下标求值后、写入前先查后写 | §4.1 L350、§4.2 L366 |
| **读借 1：`self` 方法** | `p.m()`、`(*p).m()`、`s[i].m()`（`@safe`）；`p.get()?.m()`（默认） | `@safe` / 默认 | `ARENA_STALE_ACCESS` / `Err(Invalid)` | 仅 `active_muts`（读-读不冲突） | `RUNTIME_BORROW_VIOLATION` / `Err(Borrowed)` | 入 `active_reads` + `KR++`（调用结束释放） | §4.2 L358/367、P-35 Q8/Q14 |
| **读借 2：只读实参** | `foo(*p)`、`foo(s[i])`（`@safe`）；`foo(p.get()?)`（默认） | `@safe` / 默认 | `ARENA_STALE_ACCESS` / `Err(Invalid)` | 仅 `active_muts` | `RUNTIME_BORROW_VIOLATION` / `Err(Borrowed)` | 入 `active_reads` + `KR++`（调用结束释放） | §4.2 L358/367、P-35 Q8/Q14 |
| **读借 3：局部 `get()` 绑定** | `val r = p.get()?` | 默认轨 | `Err(ArenaError.Invalid)` | 仅 `active_muts` | `Err(ArenaError.Borrowed)` | 入 `active_reads` + `KR++`（绑定出口释放） | §4.1 L327、§4.2 L358、Q12 |
| **读借 4：切片/串视图借用** | `s.get()?`（默认）；`s.get_opt()`（可选）；`*s` / `for x in s`（`@safe`） | 默认 / 可选 / `@safe` | `Err(Invalid)` / `null` / `ARENA_STALE_ACCESS` | 切片区间与 `active_muts` 求交 | `Err(Borrowed)` / `null` / `RUNTIME_BORROW_VIOLATION` | 入 `active_slice_reads` + `KR++`（绑定/循环出口释放） | §4.1 L327–328、§4.2 L358、Q11 |
| **整值复制位** | `return p.get()?`、`S { f: p.get()? }`（默认）；`p.get_opt()`（可选）；`val v = *p`、`val v = s[i]`（`@safe`） | 默认 / 可选 / `@safe` | `Err(Invalid)` / `null` / `ARENA_STALE_ACCESS` | 仅 `active_muts` | `Err(Borrowed)` / `null` / `RUNTIME_BORROW_VIOLATION` | 按位复制 `T` 并立即结束临时借用，**不入 `active_reads`、不留 `KR`** | §4.2 L359、P-35 Q11/E-m1 |
| **单字段读取** | `p.f`、`s[i].f` | `@safe` 直访 | `ARENA_STALE_ACCESS` | **不查任何侧表** | 无冲突 | **不入 `active_reads`、不持 `KR`**，直接读字段 | §4.2 L359、P-35 D-m2 |
| **元数据/指针操作** | `s.len()`、`s[i..j]`、`s.at(i)`、`p == q`、`p.clone()` | 通用（无须 `@safe`） | `len` 返 `0`；`at`/`[i..j]` 按 `len` 越界 `INDEX_OUT_OF_BOUNDS`；`eq` C15 规范化 | 不查侧表 | 无冲突 | 不入侧表、不持 `KR` | §4.1 L343、§6.5–6.6 |

### 2.8 `ARENA_STALE_ACCESS` 事件内容与 `@safe` 元数据链

- 事件结构（同时写入 `rt.arenaFaultEvents` 只读数组并格式化入 `Fault.message`）：
  ```ts
  export interface ArenaStaleEvent {
    readonly fault: "ARENA_STALE_ACCESS";
    readonly site: string;              // 逻辑点位 file:line:col（不用裸地址）
    readonly idx: number | "null";      // null 指针记 "null"，否则为表项序号
    readonly gen: number | null;        // 指针携带代际号（null 时为 null）
    readonly tableGen: number | null;   // 表项当前代际号（越界或 null 时为 null）
    readonly reason: "null" | "stale_gen" | "domain_mismatch" | "invalid_idx";
    readonly safeSite: string | null;   // 对应 @safe 申明所在 file:line:col（--unchecked 无 @safe 时为 null）
    readonly safeReason: string | null; // @safe("理由") 文本
  }
  ```
- **元数据传递链（与单一真值源一致）：** `gen.ts` 装载每份 `CoreModuleFile` 时调用 `core/safe_scope.ts` 的 `collectSafeScopes(file, true)`；当 `ArenaEmitter.emitAccess(req)` 生成任意 `@safe` 直访调用时，用 `findInnermostSafeScope(scopes, req.span)` 找到最内层合法 `@safe`，将其 `{ safeSite, safeReason }` 作为字面量实参传入 `rt.arenaAccess(...)`；无需运行时查 AST，也绝不 import `verify/safe_attr.ts`。

### 2.9 给第 2 单留的单一发射出口与 `gen` / `jrt` 分工

`compiler/src/backend/js/arena_emit.ts` 提供唯一出口 `ArenaEmitter`：

```ts
export interface ArenaAccessRequest {
  readonly op: ArenaOpKind;           // 7 类规范操作之一（定义在 core/arena_access.ts）
  readonly track: "default_err" | "default_opt" | "safe_direct";
  readonly ptrCode: string;           // 胖指针值/位置 JS 表达式
  readonly indexCode?: string;        // 切片单元素下标 JS 表达式（s[i] 系列）
  readonly fieldPath?: readonly string[]; // 单字段读/写路径
  readonly rhsCode?: string;          // write_single 写入值 JS 表达式（已先于左值求值）
  readonly compoundOp?: string;       // 复合赋值算符（如 "+"）
  readonly span: SourceSpan;          // 源码点位（查 @safe 元数据与生成 site）
  readonly astNode: Expr | Stmt;      // 供第 2 单 ArenaElidePolicy 做支配与别名写检查点分析
}

export interface ArenaElidePolicy {
  elideDomainCheck(req: ArenaAccessRequest): boolean;
  elideBorrowEntry(req: ArenaAccessRequest): boolean;
}
```

- **第 1 单：** `ArenaEmitter` 固定使用 `NO_ELIDE_POLICY`（均返回 `false`，不实现开关），输出 `rt.arenaAccess(op, track, ptr, opts, site)`（其中 `opts` 携带 `{ index, fieldPath, rhs, compoundOp, safeSite, safeReason, elideCheck: false, elideBorrow: false }`）。
- **第 2 单：** 仅需在 `generateJs` 选项里注入 `ArenaElideAnalyzer implements ArenaElidePolicy`；当 `elideDomainCheck(req)` 为真时 `opts.elideCheck = true`（`jrt` 跳过 `ArenaTable` 代际校验直达块槽位，块释放后仍由 `chunk.freed` 抓出 `UAF`）；当 `elideBorrowEntry(req)` 为真时 `opts.elideBorrow = true`（`jrt` 跳过侧表登记，遇别名写立即在差分中暴露不一致）。**第 1 单代码零重构。**
- **单一发射出口的唯一封闭例外（R4 显式声明）：**
  - 所有**静态类型为 `arena` 胖指针**的访问（6 写 / 4 读借 / 复制位 / 单字段读 / `set` / `get` / `get_opt` / `get_mut` / `for x in s`）全部经 `ArenaEmitter.emitAccess(req)` 发出；
  - **唯一例外**：`val m: []T = s.get_mut()?` 及其派生子切片 `m[a..b]` 的表面静态类型是普通切片视图 `[]T`（`next/04 §4.2` 第 5 条），可传入任意 `fn f(xs: []T)` 辅助函数或与 `new stack` / `Vec.as_slice()` 在分支合流，`gen.ts` 静态上无法区分一个 `[]T` 是否来自 arena。因此，`m[i]` 的单元素写检查点（`lwrite`/`indexSet`/`compoundAssign`）与单元素 `mut` 借用（`mutPlace`/`call(mut self)`/`closure(mut)`）由 `jrt` 经 `Loc.arenaSliceElem` 动态触发，**不经过 `ArenaEmitter.emitAccess`**；
  - **第 2 单处置契约**：`s.get_mut()?` 入口本身仍经 `ArenaEmitter.emitAccess` 发射并受 `ArenaElidePolicy` 控制；进入后 `m` 已持切片 `KR`，`m[i]` 本就不做域/代际校验；而 `Loc.arenaSliceElem` 触发的单元素写检查点与 `active_muts` 登记在第 2 单中**显式声明为不可消除**（开/关消除模式一律常开，杜绝跨 `[]T` 别名误消除）。

**`gen.ts` 与 `jrt.ts` / `arena_rt.ts` 分工总表：**

| `gen.ts` 发出（新增） | 对应 `jrt` / `arena_rt` 原语 |
| :--- | :--- |
| `BumpArena.new(cap)`（`call` 静态分发增 `BumpArena`） | `callStatic("BumpArena", "new", [cap])` → `arenaNew` |
| `new arena(a) T { … }`（`NewExpr` `ctor === "arena"`，先求 `a` 再求操作数） | `arenaAllocObj(aLoc, tn, val, site)` |
| `a.alloc_str` / `alloc_slice` / `alloc_slice_mut` / `alloc_slice_fill` / `empty_slice` | `builtin` 按 `base.k === "arena"` 分派到 `arena_rt.ts` |
| 胖指针元数据方法 `len` / `at` / `eq` / `clone` 与子切片 `s[i..j]` | `builtin` / `index` / `eq` / `valClone` 按 `base.k === "arena_ptr"` 分派 |
| 全部静态 `arena` 胖指针访问（6 写 / 4 读借 / 复制位 / 单字段读 / `set` / `get` / `get_opt` / `get_mut` / `for x in s`） | **全部经 `arenaEmit.emitAccess(req)` 单一出口** → `rt.arenaAccess(...)` |
| 唯一例外：`val m: []T = s.get_mut()?` 派生的 `m[i]` 单元素写与单元素 `mut` 借用（静态类型已擦除为 `[]T`） | 由 `jrt` `lwrite`/`indexSet`/`compoundAssign`/`mutPlace`/`call` 见 `Loc.arenaSliceElem` 动态触发（第 2 单明确不可消除） |
| 调用级借用释放 | `rt.dropTempCell(gLoc, site)`（调用返回立即释放；早退 `?` 由 `tend` 释放） |

### 2.10 `run.ts` 自动驱动扩展

1. **`collectDecls` 扩收集 `TypeAliasDecl` 与依赖模块声明**：新增 `aliases: Map<string, TypeExpr>`，同时收集 `[...asts, ...dep.extra]` 中的结构体/枚举/别名（但仍只把入口单元的自由函数加入待驱动 `fns` 列表），解决 `E0329-P3`（`type RN = arena Node`）与 `E0329-P5`（跨包 `type PaPtr = arena Node`、`pb.Node`）的驱动合成问题。
2. **`sampleValue` 新增 `BumpArena` 与 `TypeRef(ctor === "arena")`**：
   - `BumpArena`：调 `rt.arenaNew(rt.int(64n, "isize"), DS)`（`own` 形参直接交出，非 `own` 形参挂入驱动作用域持有并在出口销毁）；
   - `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`：
     - 组 1（`variant % VARIANTS === 1`）返回 `null`（覆盖空值路径）；
     - 其余组在驱动作用域新建一个 `BumpArena`（`rt.decl("<驱动 Arena>", a, true, DS)`，驱动退出自动销毁），按 `inner` 分配非空样本：
       - `str`：`alloc_str("abc")`；
       - `[]T`：`alloc_slice` / `alloc_slice_mut`（长度至少 1，防 `s[0]` / `s.at(0)` 越界）；
       - `T`：`arenaAllocObj`；
     - **防自引用无限递归**：记录已展开的名义结构体名栈 `visitingStructs` 或深度阈值（`depth >= 2` 且命中递归结构时，`arena T` 填 `null`、`arena []T` 填 `empty_slice()`），使 `Node { children: arena(mut) []Node }` 在第 1 层有 1 个子节点、第 2 层以 `empty_slice()` 封口，满足 `E0329-P3` `((p.children)[0]).inferred = 1` 且零无限递归。

---

## 3. 消费方核对（SOP §4.2 第 2 项）

按 `compiler_architecture_guide.md` §1 流水线逐阶段核对读写 Arena 状态的位置：

| 流水线阶段 | 读写内容 | 本单改动 | 平行状态表核查 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁（`lexer`/`rd_parser`/`feature_gate`/`syntax_checker`） | 解析 `new arena(a)`、`arena(mut)`、`AnnotatedStmt`；门禁 `E0109` 已放开 | 无 | 无 |
| 2. Core 去糖与名字解析（`core/lower`、`resolve/resolver`） | 无运行期状态；新增中立纯函数模块 `core/safe_scope.ts`、`core/arena_access.ts`（均只依赖 `frontend/` 与 `core/`，零新增向 `sema/` 或 `verify/` 的依赖方向） | 新增纯无状态分类器 | 零模块级可变状态（E37 清洁） |
| 3. 语义验证（`verify/decl_check`、`verify/arena/*`、`verify/safe_attr.ts`、`verify/ownership_checker.ts`、`verify/borrow_cfg/*`、`verify/effect_inferencer.ts`、`verify/bounds_prover.ts`） | 静态类型、借用、R4 溯源、`@safe` 放行；产出 Core 节点 `e.ty`/`e.coerce`/`e.inst` | `safe_attr.ts` / `arena_typing.ts` / `ownership_checker.ts`（经 `BcExpr.src` + `BcStmt.srcStmt`）强制复用 `core/safe_scope.ts` 与 `core/arena_access.ts`，不改既有诊断结论 | **彻底消除**平行分类风险（R3 方案 (a)）；零新增表 |
| 4. 参考后端生成（`backend/js/gen.ts`、`backend/js/arena_emit.ts`） | 只读 Core AST + `e.ty` + `core/safe_scope.ts` + `core/arena_access.ts` + `sema/builtin_index.ts`；静态 `arena` 访问全部经单一出口 `ArenaEmitter` 发射 | §2.9 | 无运行期表；`safeScopes` 仅在单次 `generate()` 内局部持有，不跨调用存活（E37 清洁） |
| 5. 审计运行时（`runtime/jrt.ts`、`runtime/arena_rt.ts`） | **唯一**持有全局 `ArenaTable`、首块头部侧表、块资源、`ARENA_STALE_ACCESS` 事件 | §2.2～§2.8 | **唯一真值运行期状态**，全部挂在 `Runtime` 实例上，无模块级全局单例 |
| 6. 装载、驱动与语料工具（`run.ts`、`corpus.ts`、`tools/spec_corpus.ts`） | 自动驱动、结果归类 | §2.10（按 Q1 A5(i)-B，**不改 `spec_corpus.ts` 的 `ld.tests` 行为**，仅同步 `collectDecls` 对 `dep.extra` 类型声明的收集） | 无运行期状态 |

**核对结论：** 全流水线不存在平行运行期状态表，不存在按裸名索引的第二张表，不新增任何模块级可变状态（E37 零新增）。

---

## 4. 触点清单（SOP §4.2 第 3 项）

**实际检索目录与正则（便于验收线同口径复核）：**
- `compiler/runtime/jrt.ts`：`grep -nE "^(export )?(type Value|type ResKind|interface Cell|interface Loc|class Runtime)|^\s+(private readonly |)(release|leaks|exit|unwindTo|tend|tmp|move|take|drainAt|use|dropCell|assign|store|lwrite|swapWriteLoc|indexSet|compoundAssign|loc|subLoc|index|elemLoc|boxLoc|place|deref|field|recOf|call|builtin|copy|storage|dropValue|eq|coerce|writeGate|newHandle|fenceEnter|fenceBorrow|mutPlace|normalizeWeakSlot|destroyHandleTable|describe|dictOf|retBinding|bindPayload|matchAt|valClone)\b" compiler/runtime/jrt.ts`
- `compiler/src/backend/js/gen.ts`：`grep -nE "ArenaError|FaultCode|new arena|RcheckStmt|RcheckGuard|NewExpr|FieldExpr|IndexExpr|UnaryExpr|ForStmt|AssignStmt|ClosureExpr|AnnotatedStmt|BUILTIN_ERRORS_ALL|STAGE2_HANDLE_METHODS" compiler/src/backend/js/gen.ts`
- `compiler/src/backend/js/run.ts` & `corpus.ts`：`grep -nE "NoDriver|TypeRef|Fault|Violation|Arena|BumpArena|unrunnable|minorEvents|unitOutcome|TypeAliasDecl" compiler/src/backend/js/run.ts compiler/src/backend/js/corpus.ts`
- `compiler/tests/`：`grep -rn "ArenaError\|writeGate\|FC-16" compiler/tests/`

### 4.1 `compiler/runtime/jrt.ts` 触点

| 触点 | 位置（`10a4b610`） | 保留 / 改动策略 |
| :--- | :--- | :--- |
| `ResKind` | `jrt.ts:78` | 增加 `"arena" \| "arena_chunk"` |
| `View` / `Loc` | `jrt.ts:198`、`:222` | `View` 增加可选 `arenaSliceMut`；`Loc` 增加可选 `arenaSliceElem`（用于 `m = s.get_mut()?` 派生切片单元素写检查点与单元素 `mut` 借用） |
| `GuardV` | `jrt.ts:255`～`:274` | 并入 `ArenaGuardV`（`chan: "arena"`） |
| `Value` | `jrt.ts:301`～`:322` | 并入 `BumpArenaV \| ArenaPtrV` |
| `RuntimeOptions` | `jrt.ts:486`～`:490` | 增可选 `arenaGenCap`、`arenaBorrowCap`、`arenaAllocCap`（测试专用，Q1 已拍板 A2/A3=A） |
| `Runtime` 构造函数 | `jrt.ts:564`～`:583` | 增 `private readonly atab = new GlobalArenaTable(opts)`、`readonly arenaFaultEvents: ArenaStaleEvent[] = []`；从 `BUILTIN_ERRORS_ALL` 派生登记 `ArenaError`（含 `Invalid` / `Borrowed`） |
| `release` / `leaks` | `jrt.ts:1062` / `:1069` | 不改；`arena`、`arena_chunk`、`guard` 的“恰好一次”与零泄漏靠它们兜底 |
| `exit` / `unwindTo` / `tend` | `jrt.ts:1096` / `:1119` / `:2339` | 不改控制流；自动析构拥有槽中的 `BumpArenaV` 与 `ArenaGuardV` |
| `writeGate` | `jrt.ts:869` | 不改语义；`arena_rt.ts` 的块释放与内部写操作不绕过 `writeGate`，`jrt_tests.ts` FC-16 源码扫描同步登记 |
| `lwrite` / `indexSet` / `compoundAssign` | `jrt.ts:1252` / `:3118` / `:3142` | R4 唯一封闭例外：若目标 `Loc` 带 `arenaSliceElem`（来自 `m = s.get_mut()?`），动态执行 Arena 单元素写检查点（冲突报 `RUNTIME_BORROW_VIOLATION`；第 2 单不可消除） |
| `mutPlace` | `jrt.ts:880` | R4 唯一封闭例外：若 `p` 带 `arenaSliceElem`，动态进入 `active_muts` + `KR` 并返回授权 `Loc` 与临时守卫（第 2 单不可消除） |
| `deref` | `jrt.ts:1414` | `case "guard"` 若 `chan === "arena"` 且为切片/串守卫则返回 `g.view`，否则返回 `lread(g.at)`（均校验 `chunk.freed`） |
| `place` | `jrt.ts:4501` | 若槽内为 `ArenaGuardV(obj_read \| obj_mut)` 直接返回 `g.at`（RF-6） |
| `retBinding` | `jrt.ts:2443` | 若槽内为 `ArenaGuardV`，返回 `copy(deref(v))`（绝不移出守卫，令其在出口释放） |
| `bindPayload` | `jrt.ts:4555` | 若 `place` 是 `stmtTemp` 且值为 `ArenaGuardV`，移交守卫进绑定拥有槽（`owned = true`） |
| `matchAt` | `jrt.ts:4572` | `case "null"` 识别已失效 `ArenaPtrV` 按 C15 匹配 `null`；`case "variant"` 不脱壳 `ArenaPtrV` |
| `copy` / `valClone` | `jrt.ts:1810` / `:3843` | `ArenaPtrV` 浅拷贝（`TrivialCopy`）；`BumpArenaV` 走 `default`（绕过 `E0211` 时由 `DOUBLE_DROP` 暴露）；`valClone` 支持 `arena_ptr` 克隆、拒 `arena` |
| `dropValue` | `jrt.ts:1829`～`:1940` | 增 `case "arena"` → `dropBumpArena`；`case "guard"` 分派 `chan === "arena"` → `dropArenaGuard`；`case "arena_ptr"` 归非拥有；保留 `default` 内部断言（FC-2） |
| `storage` | `jrt.ts:4514`～`:4549` | `case "arena"` → `"unique"`；`case "arena_ptr"` → `"trivial"`；保留 `default` 内部断言 |
| `eq` | `jrt.ts:2797` | 增 `isArenaPtr(a) || isArenaPtr(b)` → C15 规范化胖指针身份判等（不读块内存） |
| `index` / `subLoc` / `elemLoc` / `len` | `jrt.ts:3011` / `:1231` / `:2256` | `index` 增 `arena_ptr` 区间切片 `s[i..j]`（不查表项）与 `View.arenaSliceMut` 传播 `arenaSliceElem`；`subLoc` 透传 `arenaSliceElem` |
| `callStatic` / `call` / `builtin` | `jrt.ts:3570` / `:3648` / `:3918` | `callStatic` 增 `"BumpArena"`；`builtin` 增 `arena` 与 `arena_ptr` 闭集方法分派；`call` 遇 `arenaSliceElem` 且 `m.self === "mut"` 走单元素 `mut` 借用 |
| `describe` / `coerce` | `jrt.ts:2559` 等 | `describe` 补 `arena` / `arena_ptr` 人类可读名；`coerce` 遇 `arena` 边界核对值种类（FC-10） |

### 4.2 `compiler/src/backend/js/gen.ts` 触点

| 触点 | 位置（`10a4b610`） | 保留 / 改动策略 |
| :--- | :--- | :--- |
| `generate` | `gen.ts:386`～`:440` | 为每份 `inp.ast` 调 `collectSafeScopes(inp.ast, true)` 交给 `ArenaEmitter` |
| `ValStmt` / `VarStmt` | `gen.ts:1964`～`:2039` | 调用 `core/arena_access.ts` 的 `classifyArenaGetRole`（R3 方案 (a)，与 `ownership_checker.ts` 同一函数）分派 `local_bind_read` / `local_bind_mut` / `view_borrow` / `copy_slot` 经 `ArenaEmitter` 发射 |
| `AssignStmt` / `lvaluePath` / `lvalueSeg` | `gen.ts:2150`～`:2250` | `PlaceCall` 识别 `arena(mut)` 接收者经 `ArenaEmitter` 发 `get_mut()`；直接路径写（`p.f = v`、`*p = v`、`s[i] = v`、`s[i].f = v`、`p.children[i].parent = p`、`+=`）经 `ArenaEmitter` 发 `write_single` |
| `ForStmt` | `gen.ts:2314`～`:2392` | `s.iter` 为 `arena []T`/`arena(mut) []T`/`arena str` 时，经 `ArenaEmitter` 发 `borrow_read_slice` 并在外围作用域持有 `ArenaGuardV` |
| `ClosureExpr` | `gen.ts:1698`～`:1790` | `c.mode === "mut"` 且 `lastArenaIndirectionInExpr(c.init)` 命中时，经 `ArenaEmitter` 发 `borrow_mut_obj` 并在外围作用域持有 `ArenaGuardV` |
| `gpPlain`: `UnaryExpr("*")` / `FieldExpr` / `IndexExpr` / `NewExpr` | `gen.ts:2735` / `:2755` / `:2768` / `:2939` | `NewExpr(arena)` 调 `rt.arenaAllocObj`；`*p`/`*s`、`p.f`、`s[i]` 经 `ArenaEmitter` 统一发出（`s[i..j]` 走零拷贝子切片） |
| `call` / `arg` | `gen.ts:3643`～`:3861` | 静态拥有者加 `"BumpArena"`；`arena` 胖指针闭集内建方法 vs 目标 `T` 穿透方法查 `sema/builtin_index.ts` 单一真值源；`foo(*p)`、`foo(p.get()?)`、`p.get()?.m()`、`p.m()`、`(*p).m()`、`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])` 经 `classifyArenaGetRole` + `ArenaEmitter` 发调用级借用并在调用返回后立即 `dropTempCell` |
| `AnnotatedStmt` | `gen.ts:2122` | 保持穿透 `this.stmt(s.stmt)`（`@safe` 范围已由 `core/safe_scope.ts` 按 span 统一计算，不在 `gen.ts` 另建状态栈） |

### 4.3 `run.ts`、`spec_corpus.ts`、`verify/` 与测试触点

| 文件 | 位置 | 改动策略 |
| :--- | :--- | :--- |
| `compiler/src/backend/js/run.ts` | `:208`、`collectDecls`、`:309` `sampleValue` | 扩 `TypeAliasDecl` + 跨模块声明 + `BumpArena` / `arena` 样本合成（含防自引用死循环） |
| `compiler/tools/spec_corpus.ts` | `:332`～`:336` | 仅让 `collectDecls` 合并 `dep.extra` 类型声明（驱动入口仍只取 `asts`）；**按 Q1 A5(i)-B 不改 `ld.tests` 行为，不影响 `E0106-P8`～`P13`** |
| `compiler/src/verify/safe_attr.ts` | `:33`～`:187` | 改为调用 `core/safe_scope.ts`，零语义变化 |
| `compiler/src/verify/arena/arena_typing.ts` | `:51`～`:72`、`:514`～`:541` | 改为以回调注入复用 `core/arena_access.ts` 纯函数（零 `core/ → verify/` 反向导入），零语义变化 |
| `compiler/src/verify/borrow_cfg/ir.ts` & `build.ts` | `ir.ts:130`、`build.ts:869,893` | `BcStmt("bind")` 增可选 `readonly srcStmt?: ValStmt \| VarStmt`，供 `ownership_checker.ts` 接入 R3 方案 (a) |
| `compiler/src/verify/ownership_checker.ts` | `:361`、`:1335`、`:2045–:2061` | 强制改用 `core/arena_access.ts` 的 `matchArenaBorrowCall` 与 `classifyArenaGetRole`（经 `BcExpr.src`/`BcStmt.srcStmt`），`impact_scan` 锁 0 漂移 |
| `compiler/tests/runtime/jrt_tests.ts` | `:1118`（FC-16 源码扫描）与末尾 | 登记 `arena_rt` 写存储方法；新增 §6 全部单元与变异区分测试 + R3 借用位一致性守卫 + 独立性导入守卫 |
| `compiler/tests/builtins/run_tests.ts` | `:1578` | 补 `ArenaError.Invalid.error_code()` / `ArenaError.Borrowed.error_code()` / `message()` / `format()` 运行断言 |
| `compiler/tests/spec_corpus/` | 26 条 `exec: skip` + 新增语料 | 按 §7 清理 26 条 `skip`（含 `W0307-P2.jn` 保留原 `test` 块并补等价自由函数真跑），补 P-35 P1～P11、N19、T1～T5、T12、T12b 与 `b01`～`b04`（并在 `exec_tests.ts` 直接跑 `W0307-P2` 原 `test` 块） |

---

## 5. 失败关闭防线清单（SOP §4.2 第 4 项，按 AST 消费点与运行期不变量系统清点，零未决项）

G4 时逐号回填 `文件:行号`；任何一条不得静默放行。

### 5.1 运行期核心防线（`arena_rt.ts` / `jrt.ts`，已回填 G4 `文件:行号`）

| 编号 | 未识别 / 越界 / 违例情形 | 失败关闭动作 | 严禁 | 落点（`文件:行号`） |
| :- | :--- | :--- | :--- | :--- |
| **FC-1** | 认不出的 Arena 访问形态（未知 `ArenaOpKind`、未知 `ArenaTrack`、未知 `BumpArena`/`arena_ptr` 方法名） | `Unsupported`（编译期）或内部断言 `Error("jrt 内部断言：…")` / `TypeConfusion`（运行期） | 落进通用 `builtin` 兜底或静默跳过校验 | `arena_rt.ts:1197`、`jrt.ts:4165-4205`、`arena_emit.ts:95` |
| **FC-2** | `KR` 计数下溢（`dropArenaGuard` 解锁前 `entry.borrow <= 0`） | 抛内部断言 `Error("jrt 内部断言：Arena KR 下溢")` | 静默夹到 0 | `arena_rt.ts:1293-1296` |
| **FC-3** | 侧表摘除时找不到对应条目（`active_reads` / `active_muts` / `active_slice_reads` 缺失待摘项） | 抛内部断言 `Error("jrt 内部断言：Arena 侧表摘除未命中")` | 静默忽略 | `arena_rt.ts:1277-1291` |
| **FC-4** | 访问已释放块（绕过代际校验触达 `chunk.freed === true` 或 `cell.dead === true` 或 `strBuf.freed === true`） | 抛 `Violation("UAF")`（计入 `BAD`，第 2 单差分测试核心抓手） | 读到旧值继续执行 | `arena_rt.ts:841-846,879-890,949-951,974-976` |
| **FC-5** | 已销毁 / 待释放 / 复用 / 退役域的旧胖指针访问（R2 对齐规范） | 校验谓词严格只判规范三条（`ptr !== null && entry.ownerDomain === currentDomain && entry.gen === ptr.gen`），失配返回默认轨 `ArenaError.Invalid` / 可选轨 `null` / `@safe` 抛 `Fault("ARENA_STALE_ACCESS")`；**三条通过后**加内部不变量断言 `entry.state === "Live"`（同 FC-11，不将 `state` 掺入校验谓词）；若绕过校验触块则 FC-4 `Violation("UAF")` | 把 `entry.state === "Live"` 混进校验谓词掩盖 `gen`/`owner_domain` 缺陷，或因 `Pending` 块未释而放行新访问 | `arena_rt.ts:855-875` |
| **FC-6** | `owner_domain` 不匹配（`entry.ownerDomain !== atab.currentDomainId`） | 视为失效：默认轨 `ArenaError.Invalid`、`get_opt` 返 `null`、`@safe` 抛 `Fault("ARENA_STALE_ACCESS")`（事件 `reason: "domain_mismatch"`） | 跳过 `owner_domain` 校验 | `arena_rt.ts:866-868` |
| **FC-7** | 守卫出口未恰好释放一次（漏释或双释） | 双释 → `release(g.res)` 抛 `Violation("DOUBLE_DROP")`；漏释 → 驱动结束 `rt.leaks()` 抛 `Violation("LEAK")`（均计 `BAD`） | 吞掉重复解锁或跳过泄漏检查 | `arena_rt.ts:1268`、`jrt.ts:1254,1261` |
| **FC-8** | 块释放时触发用户代码或调用 `dropValue` | `freeArenaChunks` 前后断言 `dropValueCalls` 与 `userDropHookCalls` 增量均为 0，违者抛内部断言 | 对 Arena 内容递归调 `dropValue` | `arena_rt.ts:411-412,429-433`、`jrt.ts:622-623,2030,2043` |
| **FC-9** | `KR` 达上限（`arenaBorrowCap`，默认 `u32::MAX`）再借用；或销毁先 `gen++` 达上限（`arenaGenCap`，默认 `u32::MAX`）（R1） | `KR` 满 → 抛 `Fault("BORROW_COUNT_OVERFLOW")`，不改计数与侧表；销毁先 `entry.gen++`，等于 `arenaGenCap` 即置 `"Retired"` 永不入 `free` 栈（`arenaNew` 断言 `entry.gen < arenaGenCap`） | 回绕到 0，或将 `gen == arenaGenCap` 的表项推回 `free` 栈再复用一次 | `arena_rt.ts:346,453-464,894-896,1306-1312` |
| **FC-10** | `dropValue` / `storage` / `coerce` / `arenaNew` 遇到未知值种类或非 Arena 值传给 Arena 原语 | 未知种类抛内部断言；值种类不符抛 `TypeConfusion`（`illtyped`） | 默认按 `trivial` 或按 `null` 吞掉 | `arena_rt.ts:321,383,1004`、`jrt.ts:2132-2140,4876-4880,5171` |
| **FC-11** | `dropBumpArena` 时 `entry.gen !== v.gen` 或 `entry.state !== "Live"`，或重复析构同一 `BumpArena` | 重复析构 `v.res.live === false` → `Violation("DOUBLE_DROP")`；表项不变量破损 → 内部断言 | 静默跳过或二次推进 `gen` | `arena_rt.ts:438-449` |

### 5.2 按 AST 消费点系统清点的失败关闭清单（`gen.ts` / `arena_emit.ts` / `jrt.ts`，已回填 G4 `文件:行号`）

| 编号 | AST 消费点 | 异常 / 边界场景 | 失败关闭动作 | 落点（`文件:行号`） |
| :- | :--- | :--- | :--- | :--- |
| **FC-12** | `NewExpr(arena)` | `e.head.arena` 为 `null` 或不在当前作用域，或槽内不是 `BumpArenaV` | `gen` 抛 `Unsupported`；运行期非 `BumpArenaV` 抛 `TypeConfusion`；`a` 已 `Moved`/`Dropped` 抛 `READ_MOVED`/`UAF` | `gen.ts:3170-3194`、`arena_rt.ts:383,496-521` |
| **FC-13** | `CallExpr`（`BumpArena` 静态/实例、`arena` 内建、目标 `T` 穿透） | 未知 `BumpArena` 方法；`arena` 上非法方法；同名遮蔽走内建闭集不误穿透；`alloc_slice_fill` 负长或溢出；`BumpArena.new` 负 `cap` | 未知方法抛 `TypeConfusion`；`alloc_slice_fill` 的 `n < 0` 或溢出先于分配抛 `Fault("ARENA_SLICE_BAD_LENGTH")`；超 `arenaAllocCap` 抛 `Fault("OUT_OF_MEMORY")`；`BumpArena.new` 负 `cap` 暂按临时措施 `TEMP(T14)` 抛 `Fault("OUT_OF_MEMORY")`（对应缺口 `G-37`，不写锁定语料） | `gen.ts:3989-4060`、`arena_rt.ts:324,620`、`jrt.ts:4165-4205` |
| **FC-14** | `FieldExpr` / `UnaryExpr("*")` / `IndexExpr`（含 `s[i..j]` 与 `s[i]`） | 对 `arena str` 做单点下标 `s[i]`（绕过 `E0339`）；对 `arena T` 做下标；`s[i]` / `s.at(i)` / `s[i..j]` 越界 | 种类不符抛 `TypeConfusion`；越界先于访问抛 `Fault("INDEX_OUT_OF_BOUNDS")`；`s[i]` 失效先报 `ARENA_STALE_ACCESS` 再判越界（空指针 `len == 0` 直访亦先报 `ARENA_STALE_ACCESS`） | `gen.ts:2920-3030`、`arena_rt.ts:713-775,905-922,1010` |
| **FC-15** | `AssignStmt` / `LValue` / `PlaceCall` / 复合赋值 `op=`（R5 定锤，与 `ANV-4` 一致） | 绕过 `E0324` 经只读 `arena T` / `arena []T` 写入；绕过 `E0323` 写入 `arena str`；`PlaceCall` 出现非 `get_mut` 方法 | **定锤：`jrt` 不复判静态只读权限 `ptr.mut === true`**（按 R0 §0 第 1 条与 `ANV-4` 保持一致，`E0324` 登记为“仅靠静态拦截”）；但**强制失败关闭三件事**：① 对 `arena str`（`sub === "str"`）写入或 `get_mut` 必抛 `TypeConfusion`；② 非 `get_mut` 的 `arena` `PlaceCall` 在 `gen.ts` 必抛 `Unsupported`；③ 一切对 Arena 对象/元素的写入在改写存储前必过全侧表写检查点（`active_muts ∪ active_reads ∪ active_slice_reads`），冲突抛 `Fault("RUNTIME_BORROW_VIOLATION")` / 返 `Err(ArenaError.Borrowed)` | `gen.ts:2271-2295,4532-4620`、`arena_rt.ts:1100,1135,1165,1204` |
| **FC-16** | `ForStmt` / `ClosureExpr` / `AwaitExpr` | `for own x in own s`（绕过 `E0211` 对 `arena []T` 消费迭代）；闭包捕获未定义绑定；`AwaitExpr` 跨挂起乱序摘除 | `for own` 对 `arena_ptr` 抛 `TypeConfusion`；未定义捕获抛 `Unsupported`；`AwaitExpr` 维持 `Unsupported`（当前 `jrt` 不可达） | `gen.ts:1755-1820,2445-2565`、`jrt.ts:1540` |
| **FC-17** | `MatchExpr` / `IsTestExpr` / `GuardStmt` / `ValStmt` 解构 | 绕过 `E0216` 对 `arena Node` 直接模式匹配 `is Node { kind }`；`val` 非绑定解构模式 | `matchAt` 不对 `ArenaPtrV` 自动脱壳（`variant` 匹配失败或 `TypeConfusion`）；`ValStmt` 解构维持 `Unsupported`；`some(v)`/`ok(v)` 遇 `ArenaGuardV` 必移交所有权防提前释放 | `jrt.ts:4897-4965` |
| **FC-18** | `ReturnStmt` / `PropagateExpr` / `CatchExpr` / `DropStmt` / `TypeQueryExpr` | `return r`（`r` 槽内为 `ArenaGuardV`）；`drop p`（`p: arena T`）；`sizeof`/`typeid` | `retBinding` 绝不把 `ArenaGuardV` 移出函数（按值复制内层、守卫留槽在出口释放）；`drop p` 对 `TrivialCopy` 空操作、`drop a` 触发 `dropBumpArena`；`sizeof`/`typeid` 走既定布局/指纹真值源 | `jrt.ts:2132-2140,2685-2700` |

---

## 6. 验收矩阵与反例运行级验证格

记号：`✓` 正常且断言精确结果；`Inv` = `Err(ArenaError.Invalid)`；`Bor` = `Err(ArenaError.Borrowed)`；`SA` = `Fault("ARENA_STALE_ACCESS")`；`RBV` = `Fault("RUNTIME_BORROW_VIOLATION")`；`OOB` = `Fault("INDEX_OUT_OF_BOUNDS")`；`BADLEN` = `Fault("ARENA_SLICE_BAD_LENGTH")`；`BCO` = `Fault("BORROW_COUNT_OVERFLOW")`；`UAF` = `Violation("UAF")`。

### 6.1 胖指针形态 × 操作 × 域状态

| 形态 \ 域状态 | 存活（`Live`） | 已销毁（`Free`，`gen++`） | 销毁待释放（`Pending`，有旧读者） | 表项已复用（新域 `Live`，`gen` 不同） | 饱和退役（`Retired`） | 指针本身为 `null` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`arena T`** | `get()?` ✓ 借用；`get_opt()` ✓；`@safe p.f`/`*p`/`p.m()` ✓；`==` ✓；`clone` ✓ | `get()` `Inv`；`get_opt()` `null`；`@safe` `SA`；`== null` `true` | `get()` `Inv`；`get_opt()` `null`；`@safe` `SA`（旧读者照常读完好块）；`== null` `true` | `get()` `Inv`；`get_opt()` `null`；`@safe` `SA`；`== null` `true` | 同左，表项永不复用 | `get()` `Inv`；`get_opt()` `null`；`@safe` `SA(idx="null")`；`== null` `true` |
| **`arena(mut) T`** | 同上 + `get_mut()?` ✓；`set(v)?` ✓；`@safe p.f=v`/`*p=v`/`p.mut_m()`/`mut *p` ✓；降级 `arena T` ✓ | `get`/`get_mut`/`set` 均 `Inv`；`get_opt` `null`；`@safe` 读/写均 `SA` | 同左（旧读者完好，新访均失效） | 同左 | 同左 | 同左 |
| **`arena str`** | `get()?` ✓ 得 `str` + `KR`；`get_opt()` ✓；`@safe *s` ✓ + `KR`；`len()` ✓；`s[i..j]` ✓（越界 `OOB`）；`==` 身份判等 | `get()` `Inv`；`get_opt()` `null`；`@safe *s` `SA`；`len()` 仍读胖指针；`== null` `true` | 同左 | 同左 | 同左 | `get()` `Inv`；`get_opt()` `null`；`@safe *s` `SA`；`len()` 得 `0`；`[0..1]` `OOB` |
| **`arena []T`** | `get()?` ✓ 得 `[]T` + `KR`；`get_opt()` ✓；`@safe *s`/`for x in s`/`s[i]` ✓；`len()` ✓；`at(i)` ✓（越界 `OOB`）；`s[i..j]` ✓；空切片非空且 `len()==0` | `get()` `Inv`；`get_opt()` `null`；`@safe *s`/`for`/`s[i]` `SA`；`== null` `true` | 同左 | 同左 | 同左 | `len()==0`；`at(0)` `OOB`；`get()` `Inv`；`@safe s[0]` `SA` |
| **`arena(mut) []T`** | 同上 + `get_mut()?` ✓ 得 `m: []T` + `KR`（`m[i]=v`/`mut m[i]` 过检查点）；`@safe s[i]=v`/`s[i].f=v`/`mut s[i]` ✓；`at(i)` 返 `arena(mut) T`；`alloc_slice_fill(-1, 0)` `BADLEN` | `get`/`get_mut` `Inv`；`@safe` 读/写 `SA` | 同左 | 同左 | 同左 | 同左 |

### 6.2 入口 × 冲突状态

| 入口 \ 当前活跃状态 | 无活跃借用 | 同对象活跃读（`active_reads`） | 同对象活跃写（`active_muts`） | 同域**不同**对象活跃写 | 切片区间**相交**活跃读（`active_slice_reads`） | 切片区间**不相交**活跃读 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: |
| 默认轨 `p.get()?`（借用位 / 复制位） | ✓ | ✓（读-读不冲突） | `Bor` | ✓ | ✓ | ✓ |
| 可选轨 `p.get_opt()` / `s.get_opt()` | ✓ | ✓ | `null` | ✓ | ✓ | ✓ |
| 默认轨 `p.get_mut()?` / `s.get_mut()?` | ✓ | `Bor` | `Bor` | ✓ | `Bor` | ✓ |
| 默认轨 `p.set(v)?` / `p.get_mut()?.f = v` | ✓ | `Bor`（原值未改） | `Bor`（原值未改） | ✓ | `Bor`（原值未改） | ✓ |
| `@safe` 只读借用 `p.m()` / `foo(*p)` / `*s` / `for x in s` | ✓ | ✓ | `RBV` | ✓ | ✓ | ✓ |
| `@safe` 整值复制 `val v = *p` / `val v = s[i]` | ✓ | ✓ | `RBV` | ✓ | ✓ | ✓ |
| `@safe` 单字段读 `p.f` / `s[i].f` | ✓ | ✓ | **✓（不查侧表）** | ✓ | ✓ | ✓ |
| `@safe` 写入口 `p.f = v` / `*p = v` / `s[i] = v` / `p.mut_m()` / `f(mut *p)` / `fn[mut x = p.f]` | ✓ | `RBV`（先于写入） | `RBV`（先于写入） | ✓ | `RBV`（先于写入） | ✓ |
| `val m = s.get_mut()?` 后 `m[i] = v` / `f(mut m[i])` | ✓ | `RBV` | `RBV` | ✓ | `RBV` | ✓ |
| `s.at(i)` 写 vs `s[a..b]` 活跃切片读 | ✓ | — | — | ✓ | `i ∈ [a, b)` → `Bor` / `RBV` | `i ∉ [a, b)` → ✓ |

### 6.3 出口形态 × 持有形态（`KR` 与侧表恰好释放一次）

覆盖：`val r = p.get()?`、`val g = p.get_mut()?`、`val m = s.get_mut()?`、`val v = s.get()?`、`foo(p.get()?)`、`p.get()?.m()`、`p.m()`、`f(mut *p)`、`for x in s`、`if/guard s.get_opt() is some(v)`、`p.get_mut()?.x = v`、`fn[mut x = p.f]` × { 块尾、`return`、`?`、`raise`、`catch`、`?? return`、`break`/`continue`（含标号）、`drop`、覆写、`own a` 移交 }。每格在出口后断言：① 对同对象的 `p.set(v)?` 或 `p.get_mut()?` 成功（证明侧表已摘除）；② `drop a` 立即释放块而非 `Pending`（证明 `KR` 已归零）；③ `rt.leaks()` 为空。

### 6.4 反例运行级验证格（`--unchecked` 送入 `jrt`，总计划 §3.1 第 4 条）

| 格 | 静态码 | 写法要点 | 绕过检查器送进 `jrt` 的期望后果 | 依据 |
| :- | :- | :--- | :--- | :--- |
| **ANV-1** | `E0322` | 局部 `BumpArena` 未移出直接 `return new arena(a) Node { ... }`，调用方访问返回值 | 默认轨 `get()` 返回 `ArenaError.Invalid`；`@safe` 直访抛 `ARENA_STALE_ACCESS`（`a` 已在出口 `gen++` 释放块） | `next/04 §2` / `§4.1` |
| **ANV-2** | `E0328` | 函数内 `val sv: str = s.get()?; return sv`（视图逃出函数），随后销毁域并读 `sv` | 返回时 `retBinding` 复制 `View` 留下守卫在出口解锁 `KR` → 域销毁释放块 → 调用方读 `sv` 抛 **`Violation("UAF")`** | `next/04 §4.2`、§2.2 D |
| **ANV-3** | `E0345` 窄化禁令 | `@safe` 下 `if p.opt != null { alias_set_null(p); return p.opt }`（`p.opt` 实际未窄化，若强行当 `i64` 用） | `alias_set_null` 把 `p.opt` 写为 `null`，返回 `null` 进 `i64` 边界 `rt.coerce` 抛 **`TypeConfusion`**（`illtyped`）；对比已入集 `val g = p.get_mut()?` 则在 `alias_set_null` 处被侧表拦下报 `Bor`/`RBV` | `next/04 §4.2`、`P-35 T8` |
| **ANV-4** | `E0324` | `@safe` 下经只读 `arena Node` 写 `p.kind = 1` 或调 `p.set(v)` | **记为“仅靠静态拦截（无独立内存后果）”**（同 `S2.2-3` `NV-10b` 句柄只读 guard 写口径；注：写检查点仍生效，若同对象有活跃借用则报 `RBV`/`Bor`；单对象只读写入权限由类型静态承载，`jrt` 不复判 `E0324`） | R0 §0 第 1 条、`S2.2-3` §3.1 |
| **ANV-5** | `E0202` | 同函数 `val r = p.get()?` 存活时 `drop a`，再读 `r.kind` | `drop a` 见 `KR > 0` 进入 `Pending` 延迟释放 → `r.kind` 仍读到完好旧值，随后 `r` 出口释放 `KR` 补释块，无 UAF；但若期间再 `p.get()` 则得 `Invalid` | `next/04 §2` 第 3 步（第 45 条） |
| **ANV-6** | `E0211` | 复制 `BumpArena` 两次（两份拥有槽）后先后析构 | 第二次析构 `BumpArena` 触发 **`Violation("DOUBLE_DROP")`** | `jrt.ts` `Res` 协议 |
| **ANV-7** | `E0329` | 无 `@safe` 直接访问失效 `arena` 指针 | `gen.ts` 照常发射 `safe_direct` 校验（`safeSite: null`），运行期触发 `Fault("ARENA_STALE_ACCESS")`（不静默放行） | `next/04 §4.1`、FC-5 |
| **ANV-8** | `E0216` | 对 `arena Node` 直接 `if p is Node { kind: k }` | `matchAt` 不脱壳 `ArenaPtrV`，匹配失败不读块内存 | FC-17 |

---

## 7. 26 条 `exec: skip` 与 P-35 运行期用例去向

### 7.1 全部 26 条 `exec: skip`（`S2.3-2`）逐条去向

| 语料 | 起点实测（删 skip） | 本单去向 | 批次 / 说明 |
| :--- | :--- | :---: | :--- |
| `E0322/E0322-P1.jn` | `NoDriver: 未知类型 BumpArena` | **真跑** | B3（删 skip，`run.ts` 支持 `BumpArena`） |
| `E0322/E0322-P2.jn` | `unrunnable: 未定义的名字 BumpArena` | **真跑** | B3（删 skip） |
| `E0322/E0322-P3/case.jn` | `unrunnable: 未定义的名字 BumpArena` | **真跑** | B3（删 skip，跨包目录语料） |
| `E0322/E0322-P4.jn` | `unrunnable: 未定义的名字 BumpArena` | **真跑** | B3（删 skip） |
| `E0322/E0322-P5/case.jn` | `unrunnable: 未定义的名字 BumpArena` | **真跑** | B3（删 skip，跨包目录语料） |
| `E0323/E0323-P1.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `E0324/E0324-P1.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `E0325/E0325-P1.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `E0325/E0325-P2.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip，`m[0]=9` + `bump(mut m[0])`） |
| `E0327/E0327-P1.jn` | `NoDriver: 未知类型 BumpArena` | **真跑** | B3（删 skip） |
| `E0328/E0328-P1.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `E0329/E0329-P2.jn` | `NoDriver: 未知类型 BumpArena` | **真跑** | B3（删 skip，覆盖全部 8 类默认轨操作） |
| `E0329/E0329-P3.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip，`run.ts` 支持别名 + 递归深度封口，覆盖 6 类 `@safe` 直访） |
| `E0329/E0329-P4.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip，语句级 `@safe` + 闭包内 `@safe`） |
| `E0329/E0329-P5/case.jn` | `NoDriver: 未知类型 PaPtr` | **改标非 Arena `exec: skip`** | B3（实测其依赖 `pa/pkg.jni` 仅声明 `pub fn get(self, d: i64) -> i64` 无 `.jn` 实现体，按 `E0207-P24` 同口径标 `// exec: skip 纯 .jni 外部蓝图 pa.Node.get 无实现体`，`gen.ts` 补纯蓝图方法不可执行桩消去 `E23` 误报 `illtyped`） |
| `E0329/E0329-P6/case.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip，配对 `.jni`/`.jn`） |
| `E0331/E0331-P2.jn` | **起点已通过**（陈旧标注） | **删 skip 真跑** | B3（删除陈旧 `exec: skip`） |
| `E0515/E0515-P32.jn` | `NoDriver: 泛型函数`（`put<T>`） | **改标 `exec: driver`** | B3（`caller` 非泛型入口已真执行，同 `E0515-P20` 惯例） |
| `E0515/E0515-P33.jn` | `NoDriver: 泛型函数`（`make_handles<T>`） | **改标 `exec: driver`** | B3（`good` 非泛型入口已真执行） |
| `E0515/E0515-P34.jn` | `NoDriver: 泛型函数`（`put_int<T>`） | **改标 `exec: driver`** | B3（单泛型函数无非泛型入口；另在 `exec_tests.ts` 补调用实测） |
| `E0515/E0515-P35.jn` | `NoDriver: 泛型函数`（`copy_and_fill<T>`） | **改标 `exec: driver`** | B3（同上） |
| `E0515/E0515-P36.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `E0515/E0515-P37/case.jn` | `NoDriver: 泛型函数`（`via_*<T>`） | **改标 `exec: driver`** | B3（`good` 非泛型入口已真执行） |
| `W0306/W0306-P1.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `W0307/W0307-P1.jn` | `NoDriver: arena 类型（vnext）` | **真跑** | B3（删 skip） |
| `W0307/W0307-P2.jn` | `noentry: 无可执行入口`（仅含 `test` 块） | **真跑（按 Q1 A5(i)-B）** | B3（**不改 `spec_corpus.ts`**，避免波及 `E0106-P8`～`P13`；在 `W0307-P2.jn` 保留原 `test "used safe in test block"` 块不变的同时补一个等价自由函数 `fn check_safe_narrow_len() -> usize` 供 `spec_corpus` 删 skip 真跑，维持 `expect: -` 零诊断变化，并在 `exec_tests.ts` 直接运行该 `test` 块断言 `ro.len() == 4`） |

**汇总**：21 条真跑 + 5 条改标 `exec: driver`（其中 3 条的非泛型入口在 `spec_corpus` 与 `jenny run` 中真跑）= 26 条，**残留指向 `S2.3-2` 的 `exec: skip` 清零为 0**。

### 7.2 P-35 运行期用例与基线探针去向

| 用例 | 本单去向 | 断言要点 / 继续 skip 理由 |
| :--- | :---: | :--- |
| 基线探针 `b01`～`b04` | **转为语料 / `exec_tests` 真跑** | `b01` 返 `7`；`b02` 抛 `ARENA_STALE_ACCESS`（带 `(idx, gen)` 与 `@safe` 位置/理由）；`b03` 返 `Err(ArenaError.Borrowed)` 原值未改；`b04` 抛 `ARENA_SLICE_BAD_LENGTH` |
| P-35 §5 **P1～P11** | **全部落成真跑语料 / `exec_tests`** | 每条带精确返回值、故障码或 `Err(ArenaError.X)` 断言（含 `P6` `dyn`+闭包+`typeid` 销毁一域报 `ARENA_STALE_ACCESS`、`P9` `v05`/`v06`+`cx01`+`T12b`、`P10` `cx02` 三类默认轨冲突返 `Borrowed` 且原值未改、`P11` 同名 `p.eq(q) == false` vs `(*p).eq(*q) == true` & `(*p).get()`） |
| P-35 §5 **N19**（`cx03`） | **本单真跑（不消除模式）** | `p == q` 时 `q.set(z)?` 返回 `Err(ArenaError.Borrowed)`，`g.opt` 保持原值非 `null`；第 2 单再补开关消除差分 |
| P-35 §4.1 **T1～T5、T12、T12b** | **全部落成真跑用例** | `T1` 泛型 `replace` 重建宿主后 `get()` 得 `Invalid` / `@safe` 报 `ARENA_STALE_ACCESS`；`T2` `peek(mut self)` 重建宿主延迟释放后 `*self.text` 报 `SA`；`T3` `fn[mut a]` 闭包重绑报 `SA`；`T4` `copy` 捕获闭包 `drop a` 后报 `SA`；`T5` `dyn` 擦除 `drop a` 后报 `SA`；`T12` (`cx01`) 延迟释放无 UAF 后报 `SA`；`T12b` 回调写同对象 `@safe` 报 `RBV` / 默认轨返 `Borrowed`，写同域不同节点合法放行 |
| P-35 §4.1 **T6**（`gc` 内联 `Document`） | **继续 skip** | 理由：`gc` 运行时属 `S2.4`，当前 `jrt` 无 `gc` 堆域 |
| P-35 §4.1 **T7**（`@tls static` 域结束逆序析构） | **继续 skip** | 理由：`jrt` 不支持 `@tls static` 与域结束拆除（另见 `B-20261125-s2-wave1b` 第 3 单 `D245`） |
| 跨 `.await` 乱序摘除格 | **继续 skip（`jrt` 单测模拟乱序 API）** | 理由：语法层 `async`/`.await` 尚未进 `jrt`（`v0.4`）；底层侧表乱序摘除在 `jrt_tests.ts` 直接调运行时 API 锁定 |

---

## 8. 台账扫描（防坑 5）

**实际检索目录与正则：** `grep -rnE "Arena|BumpArena|ArenaError|ARENA_|active_reads|active_muts|\bKR\b|S2\.3-2|\bjrt\b|FaultCode|exec: skip" docs/ledger/`（当前 `compiler.md` 最大缺陷 `D258`、最大临时措施由 `T13` 增至 **`T14`**，`spec_gap_ledger.md` 由 `G-34` 增至 **`G-37`**）。

| 台账编号 | 摘要 | 归属判定 | 说明 |
| :--- | :--- | :---: | :--- |
| **`G-35`**（本步新增） | `runtime/03 §1` 草案 v1 落后于 `next/04` + `next/08` | **决策 Q1 A1=A：本单不同步文档，按 `next/04` 实现** | §1.4 第 1 条 |
| **`G-36`**（本步新增） | `next/04 §6.6` L568 措辞残留 | **本单按 `next/04 §4.2` 执行** | §1.4 第 2 条 |
| **`G-37` + `T14`**（返工新增） | `BumpArena.new(cap: isize)` 负 `cap` 规范缺口与失败关闭临时措施 | **决策 Q1 A5(ii)：暂按 `// TEMP(T14)` 抛 `OUT_OF_MEMORY`，不写锁定语料** | §1.4 第 3 条、§2.3 |
| `D243` / `D244` / `D246` / `T13` / `G-34` | `S2.3-1b` / `S2.3-1d` 已验收关闭或退役的 Arena 项 | **已关闭/退役，不重开** | `D244` 泛型 `replace` 运行期验证由本单 T1 覆盖、差分由第 2 单覆盖 |
| `D245` ②③ | `@tls static` / `shared(mutex)` 宿主路径 | **不相关（`wave1b` 第 3 单）** | `jrt` 暂不支持 `@tls static`，T7 标 skip |
| `D127` / `D242` / `D256` / `D257` / `D258` | 泛型体复查、模式类型头、关联类型投影 | **不相关（`wave1b` / 独立排期）** | 与 Arena `jrt` 根因独立 |
| `D78` / `D79` / `D138` / `D146` / `D147` / `D170` / `D215` / `D251` / `D252` | `jrt` 既有非 Arena 遗留项（外部桩、结构体模式、UTF-8 字节计数、`tsIndexOfName`、`\u{…}`、`typeid` 蓝图段） | **不相关（既有待排期）** | 不改、不扩大本单范围；`arena str` 暂沿用 `jrt` 现有串口径（RF-8） |
| `D165` / `D166` / `D167` / `D190` / `D223` / `D124` | `val` 解构、`@spin`、算符 `implId`、泛型 trait、fill 约束 | **不相关** | 不触及 |

---

## 9. 第 1 单分批、规模评估、撤回变异与门禁预期

### 9.1 规模评估与 40 分钟熔断门槛

本单同时涵盖 4 个新模块、`verify/` 三个文件（`safe_attr.ts`、`arena_typing.ts`、`ownership_checker.ts` + `borrow_cfg`）的下沉与接入、26 条语料清理、P1～P11 / N19 / T1～T5 / T12 / T12b 与三张运行期矩阵，初稿估计 60～90 分钟偏乐观，实操体量偏紧（预估新增/改动约 2,000～2,600 行，用时约 80～115 分钟）。

- **硬熔断红线：** **Batch 1 若超过约 40 分钟，立即停下经 `NEED_HUMAN` 报再拆方案**（如拆出独立文档/语料单或将 Batch 2/3 切为串行子单），**严禁自行缩小本单范围（铁律 8）**。

### 9.2 分批计划

每批严格遵守 `先红 → 实现 → 撤回变异 → 回测`：

- **Batch 1（40 分钟熔断检查点）：中立层下沉（含 R3 方案 (a)）+ `arena_rt.ts` 核心 + 默认轨与 `ArenaError`**
  - 落 `core/safe_scope.ts`、`core/arena_access.ts`（纯 `core/` 零 `verify/`/`sema/` 依赖，回调注入），迁移 `verify/safe_attr.ts`、`verify/arena/arena_typing.ts` 与 `verify/ownership_checker.ts`（`borrow_cfg` 透传 `srcStmt`，经 `BcExpr.src`/`BcStmt.srcStmt` 强制接入 `classifyArenaGetRole`），**先验 `impact_scan` 零差异**；
  - 落 `compiler/runtime/arena_rt.ts`：`GlobalArenaTable`、LIFO 复用、`owner_domain`、**R1 先 `gen++` 再判饱和退役**、**R2 规范三条校验谓词 + 通过后 `Live` 内部断言**、`BumpArena`（`new` 含 `// TEMP(T14)` 负 `cap` / `alloc_*` / `empty_slice` / `drop` / 延迟释放 / 零钩子释放）、`ArenaPtrV`、`ArenaGuardV`、`ArenaError` 从 `BUILTIN_ERRORS_ALL` 派生登记；
  - 接 `gen.ts` 的 `BumpArena.new`、`new arena(a)`、默认轨 `get` / `get_opt` / `get_mut` / `set`、`len` / `at` / `s[i..j]` / `eq` / `clone` 与 `PlaceCall`（`p.get_mut()?.f = v`）；
  - **先红格**：`b01`、`b03`、`b04`、`ArenaError.error_code` 单测、`jrt_tests` 默认轨/延迟释放/饱和退役/溢出/零钩子格（起点全部 `unrunnable` 或红）。
- **Batch 2：`arena_emit.ts` 单一出口 + `@safe` 审计直访 + 全量侧表与冲突分流**
  - 落 `compiler/src/backend/js/arena_emit.ts`（`NO_ELIDE_POLICY`，消费 `sema/builtin_index.ts` 真值源），将全部静态 `arena` 访问收口到 `ArenaEmitter.emitAccess`（并落实 R4 唯一封闭例外 `Loc.arenaSliceElem` 动态触发）；
  - 实现 6 类写入口（含 `mut self`、`mut` 实参、闭包 `mut` 捕获、单元素 `m[i]` 写与 `mut` 借用）、4 类只读借用入口（含 `p.m()`/`(*p).m()`/`foo(*p)`/`foo(p.get()?)`/`p.get()?.m()`/`for x in s`/`*s`）、整值复制位（含 R3 五种边界形态）与单字段读、`ARENA_STALE_ACCESS` 诊断事件（带 `(idx, gen)` 与 `@safe` 位置/理由）、调用级借用立即释放与 `bindPayload` 守卫移交；
  - **先红格**：`b02`、§6.1～§6.3 矩阵格、`cx01`/`cx02`/`cx03`/`v05`/`v06`/`T12b`、FC-1～FC-18、R3 全量语料一致性测试。
- **Batch 3：`run.ts` 自动驱动 + 26 条 `exec: skip` 清零 + P-35 语料与反例运行级验证 + G4 门禁**
  - 扩展 `run.ts` 驱动（`BumpArena`、`arena` 胖指针、递归防环、`TypeAliasDecl`、跨模块结构）；`spec_corpus.ts` 按 Q1 A5(i)-B 不改 `ld.tests`；
  - 清理 26 条 `exec: skip`（21 真跑含 `W0307-P2.jn` 补等价自由函数 + 5 改标 `exec: driver`，并在 `exec_tests.ts` 直接运行 `W0307-P2` 原 `test` 块），落 P1～P11、N19、T1～T5、T12、T12b、`b01`～`b04` 与反例运行级格 `ANV-1`～`ANV-8`、独立性导入守卫；
  - 导出副本全量 G4 验证、`fuzz --n 3000` 新种子、`patch_census`、`impact_scan`、全量 12 刀撤回变异、`regression_catalog.md` 同步与文档闭环。

### 9.3 撤回变异清单（12 刀，覆盖交接单全部 11 项 + 零钩子；已按 R1/R2 校准隔离格）

| 刀 | 撤回点 | 必变红的隔离区分格 |
| :- | :--- | :--- |
| **M1** | 代际校验（跳过 `entry.gen === ptr.gen`） | **表项已复用隔离格（R2）**：域 A 占 `idx=0, gen=0` 分配 `p` 后 `drop a`，域 B 经 LIFO 复用同一 `idx=0`（`state="Live"`、`ownerDomain === currentDomain` 完全相同，**仅 `gen=1 !== p.gen=0` 不同**）；访问 `p` 期望 `Err(ArenaError.Invalid)` / `Fault("ARENA_STALE_ACCESS")`，撤回 `gen` 校验后校验误放行并落入 `Violation("UAF")`（绝不依赖 `ownerDomain` 兜底） |
| **M2** | `owner_domain` 校验（跳过 `entry.ownerDomain === currentDomain`） | **Live + `gen` 匹配异域注入隔离格（R2）**：域 A 存活（`state="Live"`、`entry.gen === p.gen === 0` 完全相同），仅调 `atab.setEntryOwnerForTest(idx, 999n)` 注入异域；访问 `p` 期望 `Err(ArenaError.Invalid)` / `Fault("ARENA_STALE_ACCESS", reason: "domain_mismatch")`，撤回后因 `gen` 匹配且块存活直接静默返回旧值而变红 |
| **M3** | `KR` 出口释放（`dropArenaGuard` 不执行 `entry.borrow--`） | 出口释放矩阵格：`val r = p.get()?` 退出后 `drop a` 仍滞留 `Pending`、块未释放 → `LEAK` |
| **M4** | 延迟释放（`dropBumpArena` 不看 `entry.borrow`，直接 `freeArenaChunks`） | `cx01`（`T12`）与 `ANV-5`：旧读者在 `drop a` 后读取完好对象时误触发 `UAF` |
| **M5** | `gen` 饱和退役（`entry.gen >= arenaGenCap` 仍推回 `free` 栈复用） | **R1 饱和退役隔离格**：调小 `arenaGenCap = 2`，连续创建并销毁 `BumpArena` 直至表项 `idx=0` 的 `gen` 递增到 `arenaGenCap`（退役），再调一次 `BumpArena.new(64)` 断言新域**不得**拿到已退役的 `idx=0`（须分配新槽 `idx=1`）；撤回后 LIFO 栈弹出退役槽 `idx=0` 立即变红 |
| **M6** | `active_muts` 写检查点（写入口不查 `active_muts`） | `cx03`（`N19`）与 `P10` 双写格：`q.set(z)?` 不再返回 `ArenaError.Borrowed`，破坏 `g.opt` 窄化 |
| **M7** | `active_reads` 进入检查（写入口不查 `active_reads`） | `b03` / `P10`（`cx02`）与 `T12b`：`p.set(next)?` 不再返回 `ArenaError.Borrowed` / `@safe` 写不再报 `RBV` |
| **M8** | `active_slice_reads` 区间求交（单元素写不查 `active_slice_reads`） | 切片相交格：`val v = s[1..3].get()?` 存活时 `s.at(2).set(x)?` 不再返回 `ArenaError.Borrowed` |
| **M9** | 默认轨 / 直访分流（默认轨冲突改抛 `RBV` 或直访冲突改返 `Err`） | `b03`（期望 `Err(ArenaError.Borrowed)` 非故障）与 `T12b` `@safe` 格（期望 `Fault("RUNTIME_BORROW_VIOLATION")`） |
| **M10** | `get_opt()` 冲突返回 `null`（冲突时改抛 `RBV` 或返回旧值） | `P7` / 冲突 `get_opt` 格：期望返回 `null` 且无故障 |
| **M11** | 块释放后置 `chunk.freed = true` / `cell.dead = true` | `jrt_tests` 绕过校验读已释块格（第 2 单基石）：不再报 `Violation("UAF")` |
| **M12** | 零钩子解耦（`freeArenaChunks` 改为对单元调 `dropValue`） | 零钩子断言格：`dropValueCalls` 增量非 0 触发断言变红 |

### 9.4 `patch_census` 与 `impact_scan` 预期

- **`patch_census` 预期（对照 `docs/tests/patch_census.py` 正则）**：
  - `S`/`F`/`T`/`R`/`G`：预期全部 `+0`（不新增按控制流语法形状分派、不新增 AST 节点旁注表、不写轮次标记注释）；
  - `W`：`jrt.ts` / `gen.ts` 预期 `+0`（新逻辑集中在 `arena_rt.ts` 与 `arena_emit.ts`，不增加额外 `switch (x.kind)` 遍历入口）；
  - `K`：`Runtime` 新增成员 `atab`、`arenaFaultEvents` 均为 `private readonly` / `readonly`（按正则不计入 `K`，但此处如实说明：新增的运行期状态全挂在 `Runtime` 实例上，是规范定义的运行期模型本身，不是跨调用侧信道）；`gen.ts` 若新增 `private arenaEmit` 亦声明为 `private readonly` 且随单次 `generate()` 重建。
- **`impact_scan` 判据**：
  - 本单不修改任何静态检查规则；`core/safe_scope.ts` 与 `core/arena_access.ts` 仅为纯函数搬迁（含 `ownership_checker.ts` 接入 `classifyArenaGetRole`），**`impact_scan` 预期可比文件 0 新增拒绝、0 新增接受、0 其他诊断变化**。出现任何预期外诊断漂移立即停单（`NEED_HUMAN`）。

---

## 10. 决策 Q1 拍板结论（2026-11-25 用户选 A，全部定案）

| 编号 | 议题 | 已拍板结论（2026-11-25 Q1 选 A） | 落地约束 |
| :-: | :--- | :--- | :--- |
| **A1** | **`runtime/03 §1` 是否在本单同步到 `next/04`？** | **已拍板 A**：本单不同步 `runtime/03 §1`，已登记 [`G-35`](../../ledger/spec_gap_ledger.md)，留待阶段 4 C99 `M0.2.3` 或独立文档单更新 | 本单严格按 `next/04` + `next/08` 实现 |
| **A2** | **`gen == u32::MAX` 饱和退役与 `BORROW_COUNT_OVERFLOW`（`u32::MAX`）的测试触达方式** | **已拍板 A**：沿用 `S2.2-3` J3，在 `RuntimeOptions` 增测试专用 `arenaGenCap` / `arenaBorrowCap`（默认严格为 `0xffff_ffff`），仅 `jrt_tests` 使用 | 配合 R1 先增后判与 M5 隔离格 |
| **A3** | **`OUT_OF_MEMORY` 是否需要在 `jrt` 里可触发？** | **已拍板 A**：在 `RuntimeOptions` 增测试专用 `arenaAllocCap`（默认 `Infinity`），超限抛致命级 `Fault("OUT_OF_MEMORY")` | `jrt_tests` 覆盖，零常态开销 |
| **A4** | **`ARENA_STALE_ACCESS` 的 MVP 终止在 `jrt` 结果里的归类** | **已拍板 A**：归为故障 **F 类**（`TestOutcome.kind === "fault"`、`fault === "ARENA_STALE_ACCESS"`，事件细目入 `rt.arenaFaultEvents` 与 `detail`），不计入 `violation`（`BAD`） | 与 `next/08 §4`、`core/04 §7.5` 一致 |
| **A5** | **`W0307-P2.jn` 执行方式与 `BumpArena.new(cap)` 负 `cap` 处置** | **(i) 已拍板 B**：**不改 `spec_corpus.ts`**（不波及 `E0106-P8`～`P13`），在 `W0307-P2.jn` 保留原 `test` 块并补等价自由函数供真跑，同时在 `exec_tests.ts` 直接运行该 `test` 块；<br>**(ii) 已拍板登记缺口 + 临时措施**：已登记 [`G-37`](../../ledger/spec_gap_ledger.md) 与临时措施 [`T14`](../../ledger/compiler.md)（`cap < 0` 先按失败关闭抛 `OUT_OF_MEMORY`，标 `// TEMP(T14)`，不写任何锁定语料） | 待用户后续裁定 `G-37` 后退役 `T14` |
| **A6** | **（第 2 单专属）Arena 检查消除开关的默认状态** | **已预拍板 A（归第 2 单）**：`jrt` 默认关闭消除（`elideArenaChecks: false`），通过显式开关开启并做差分对抗测试 | **本单只预留 `ArenaElidePolicy` 接口，不实现开关** |

---

## 11. 第 2 单设计（`T-20261125-s2-3-2b-arena-elide-diff`：Arena 后端检查消除开关与差分对抗）

> **状态：** 🔎 自检通过，待独立验收（`agy-code`，2026-11-25；代码提交 `6aab889e`，已按决策单 `Q1` 选 A 及第 0 步补充 #1～#5 全部落地并回填 G4 `文件:行号`）。
> **交接单：** [`docs/handoff/T-20261125-s2-3-2b-arena-elide-diff.md`](../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)；**任务日志：** [`docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md`](../../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md)。
> **规范依据：** [`next/04`](../../design/specs/reference/11_arena_domain.md) §4.3、§4.5、§9.2；对照 [`next/03`](../../design/specs/reference/13_gc_and_managed_heap.md) §8.6 L583–584（`E-1`、`E-2`）；[P-35](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) R2、§4.1 T1/T3/T12/T12b、§5 N19、§7 第 2 步第 2 条、附录 A A-M3、附录 D D-M1、附录 B Q3；决策单 [`T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md`](../../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md)（A6）。

### 11.1 起点复核与实测基线（SOP §4.2 第 1 项）

#### A. 基准与文件行数（`HEAD` @ `77700254` 实测）

- `compiler/src/backend/js/arena_emit.ts`：148 行
- `compiler/src/backend/js/gen.ts`：4,669 行
- `compiler/src/backend/js/run.ts`：559 行
- `compiler/src/jenny.ts`：376 行
- `compiler/runtime/arena_rt.ts`：1,316 行
- `compiler/src/core/arena_access.ts`：230 行

#### B. 第 1 单 Arena 语料与测试基线复跑（实测全绿）

在 `77700254` 上实跑：
- `cd compiler && node tests/runtime/jrt_tests.ts`：**91 passed**（含 Arena §6.1/§6.2/R1/R2/M1–M12 隔离格、FC-1～FC-11、架构独立性导入守卫、R3 全量一致性守卫）
- `cd compiler && node tests/runtime/exec_tests.ts`：**90 passed**（含第 84～90 组全部 Arena 端到端测试与 V6/V7 补锁）
- `cd compiler && node tools/spec_corpus.ts --only=E0322,E0323,E0324,E0325,E0327,E0328,E0329,E0331,E0515,W0306,W0307`：**命中 166 / 2088 条；run 166/166 通过；gap 0；known 0**

#### C. 第 1 单单一出口复核与 3 处差距实测

逐项核对第 1 单落地代码（`arena_emit.ts`、`gen.ts`、`arena_rt.ts`、`run.ts`、`jenny.ts`）与设计卡 §2.9：

1. **已对齐部分**：
   - `gen.ts` 中全部 **20 处**静态 `arena` 胖指针访问发射点（`:2227/:2238/:2250/:2293`、`2497`、`2916/:2947/:2960/:2992`、`4020/:4052/:4066`、`4236/:4250/:4266`、`4441`、`4498`、`4592/:4635/:4647`）均统一经 `this.arenaEmit.emitAccess(req, st)` 发出；
   - `ArenaEmitter`（`arena_emit.ts:95–148`）已具备 `policy: ArenaElidePolicy`、`stats: ArenaEmitterStats`（`totalChecks`、`elidedDomainChecks`、`elidedBorrowEntries`），并在 `emitAccess` 中输出 `elideCheck: true` / `elideBorrow: true`；
   - `arena_rt.ts:836–853` 已实现 `opts.elideCheck === true` 跳过 `ArenaTable` 校验直达块槽位，块释放或空指针触达时由 FC-4 抛 `Violation("UAF")`（已由 `jrt_tests.ts:1790` 锁定）；
   - `gen.ts:94–96` 已预留 `GenOptions.arenaElidePolicy?: ArenaElidePolicy`，默认 `NO_ELIDE_POLICY`；`arena_emit.ts` 与 `arena_rt.ts` 零 `verify/` 导入。
2. **核查发现的 3 处接口/语义差距（逐条明示）**：
   - **差距 1（生命周期钩子与统计透传缺失，纯增量扩展、零重构）**：
     - `ArenaEmitter.registerFile(file, ast)`（`arena_emit.ts:108`）在 `gen.ts:445` 调用时位于 `checkDeclRules` 定型循环（`gen.ts:450–461`）**之前**，且未把已定型的 `CoreModuleFile[]` 交给 `policy`；
     - `GenResult`（`gen.ts:101–107`）尚未导出 `arenaStats: ArenaEmitterStats`；`run.ts` `load()`（`:124`）与 `Loaded`（`:114`）尚未透传 `GenOptions` 与 `arenaStats`；`jenny.ts` `cmdRun`（`:171`）尚未接受消除开关。
     - **处置**：在 `ArenaElidePolicy` 新增可选钩子 `prepare?(files: readonly CoreModuleFile[], expandAlias: (t: TypeExpr | null) => TypeExpr | null): void`，由 `gen.ts:461`（全部 `CoreModuleFile` 定型完毕后、发射函数前）经 `this.arenaEmit.preparePolicy(genFiles, this.expandAliasFn)` 调用；`GenResult`/`Loaded` 增只读 `arenaStats`；`run.ts` `load()` 增可选 `genOpts?: GenOptions`；均向后兼容，不改变默认路径。
   - **差距 2（`astNode` 身份碰撞：6 处 `emitAccess` 传入的 `astNode` 非唯一访问节点）**：
     - `gen.ts:4593`、`:4636`、`:4657`（`tryEmitArenaDirectAssign`）传入 `astNode: value`（赋值右值表达式）而 `span` 为 `AssignStmt.span`：当右值自身含 Arena 访问（如 `p.a = p.b`）时，`read_field`（`p.b`）与 `write_single`（`p.a = ...`）共用同一个 `value` 对象引用；
     - `gen.ts:2228`、`:2239`、`:2251`（`lvaluePath`）对多段前缀共用 `astNode: t as unknown as Stmt`（以 `span: seg.span` 区分），`:2294` 传入 `seg as unknown as Stmt`。
     - **处置**：`ArenaElideAnalyzer` **绝不**仅按 `req.astNode` 建表（同时避免新增 `patch_census` `T` 旁注表），而是统一按复合键 **`${spanKey(req.span)}#${req.op}`**（`spanKey = "${file}:${startLine}:${startCol}:${endLine}:${endCol}"`）精确索引 20 处发射点，查无记录一律失败关闭返回 `false`（FC2-1）。
   - **差距 3（核心待裁定 B1：`arena_rt.ts` 中尚未启用过的 `opts.elideBorrow === true` 分支一并跳过了入口冲突检查与写检查点）**：
     - `arena_rt.ts:1042`（`borrow_read_obj`）、`:1076`（`borrow_read_slice`）、`:1108`（`borrow_mut_obj`）、`:1142`（`borrow_mut_slice`）将 `if (has*Conflict*(...))` 与 `entry.borrow++ / active*.push` 一起包在 `if (!elideBorrow)` 内；`:1031`（`read_copy`）与 `:1173`（`write_single`）也写了 `if (!elideBorrow && has*Conflict*)`（全仓 grep 实测第 1 单 0 处单测启用过 `elideBorrow: true`）。
     - **反例**：`fn read_kind(p: arena Node) -> i64 ! ArenaError { val r = p.get()?; return r.kind }` 的借用区间内无调用、无 `.await`、无 kill 点、无任何写入，严格满足 `next/04 §4.5` 第 ② 类全部前提；但当调用方持有 `val g = p.get_mut()?` 调用 `read_kind(p)` 时，关消除返回 `Err(ArenaError.Borrowed)`，而若 `elideBorrow: true` 跳过入口 `hasReadConflictForObj` 则会误返回 `Ok(r.kind)`，破坏开/关差分等价！且 `next/03 §8.6 E-1` 明定“写检查点的检查永不消除”，`write_single` 不应跳过冲突检查。
     - **处置**：列入 **§11.9 待裁定项 B1**（推荐仅微调 `arena_rt.ts` 中 `elideBorrow: true` 分支：保留入口 `has*Conflict*`，仅跳过侧表登记与 `KR` 增减，对第 1 单默认 `elideBorrow: false` 语义零变化；备选完全不改 `arena_rt.ts`、将分析器进一步收紧到仅局部未逃逸新域）。

### 11.2 两类前提逐字摘录与判定器精确定义

#### A. 规范逐字摘录

| 来源 | 逐字摘录 |
| :--- | :--- |
| **`next/04 §4.3`** L403–404 | “1. **运行期校验是 L0 安全兜底，不可旁路**……2. **无前端 L0 静态免检（Q3）**：不提供绕过 `E0329` 的单函数自动免检；后端仅按 §9.2 两类前提在编译优化层消除冗余检查指令，表示、传参、签名语义零变化——**ABI 恒 16B**（`arena str` / `arena []T` 恒 24B，§6.5–§6.6）” |
| **`next/04 §4.5`** L423–424 | 表项代际号与空值校验：“证明同一区间内前导校验已支配当前访问且区间内无 `BumpArena` kill 点（重绑定/覆写/`drop`/`mut BumpArena` 传参/未知用户调用）”；<br>借用侧表登记项与 `KR`（`active_reads` / `active_muts`）：“除上述无 kill 点/无调用/无 `.await` 外，**必须额外证明区间内无任何可能别名的写检查点**（如 `q.set(z)?`、`q.f = v`，`cx03` 约束）” |
| **`next/04 §9.2`** L672 | “两类后端检查消除前提：**纯优化，正确性零承担**（前端已取消 L0 免检，Q3）：① 代际/空值校验消除须前导校验支配且区间内无 kill 点/调用；② 借用侧表登记项消除须额外证明区间内无任何可能别名写检查点（`cx03` 约束）；🔬 消除率待实测” |
| **`next/03 §8.6`** L583–584 | “**E-1** 写检查点的检查**永不消除**；**E-2** 借用可以不登记 KB，当且仅当其区间内不运行用户代码，且不含任何类型可能等于 O 的类型的 `gc` 对象上的写检查点” |
| **`P-35 R2`** L139–144 | 第一类三条：① 区间内没有任何用户调用（含函数、方法、闭包、`dyn`、析构钩子），只放行白名单中确定不可能销毁任何 `BumpArena` 的纯内建操作（算术、比较、`len`、切片索引/边界计算等）；② 区间内没有 `.await` 挂起点；③ 区间内对任何类型可能含 `BumpArena` 的位置（含未具化泛型形参、外部不透明类型或含它们的复合值），没有 `drop`、赋值/重绑定、`own` 移交或 `mut` 借出。<br>第二类第 ④ 条：区间内不含任何可能与该登记对象（或切片区间）别名的 arena 写检查点（包括 `set()`、`*x = v`、字段/下标单次写入临时左值及新的 `mut` 借用入口）。 |

#### B. 判定器输入、输出与作用范围（宁可少消除，绝不错消除）

- **输入**：`prepare(files: readonly CoreModuleFile[], expandAlias)`（已定型的 Core AST，节点带 `e.ty` / `e.inst`）+ 发射期 `req: ArenaAccessRequest`（`op`、`span`、`track`、`astNode`）。
- **输出**：对每个静态发射点返回一对布尔值 `{ elideDomainCheck: boolean, elideBorrowEntry: boolean }`（内部按 `${spanKey(req.span)}#${req.op}` 查表，默认 `false`）。
- **作用范围**：**函数/方法/测试块/闭包体各自独立的过程内基本块直线段分析**（不跨函数过程间分析，不跨循环回边，不跨分支汇合点，闭包体一律以空集合起算）。
- **核心辅助谓词 `mayContainBumpArena(ty)`（纯读 `files` 中 `StructDecl`/`EnumDecl`/`TypeAliasDecl`，零 `verify/` 导入，Fail-Closed 默认 `true`）**：
  - 确定 `false`：标量与内建非拥有类型（`i8`..`u64`/`isize`/`usize`/`f32`/`f64`/`bool`/`char`/`void`/`never`/`str`/`literal`/`String`/`ArenaError`/`HandleError`/`BoundsError`/`CastError`/`StrError`/`AnyError`/`FaultCode`）、`arena`/`arena(mut)` 胖指针、`handle`（非 `own`）/`borrow`/`raw`；
  - 确定 `true`：`BumpArena`；
  - 递归判定：`StructDecl` 全字段、`EnumDecl`/`ErrorDecl` 全变体载荷、`TypeTuple`/`TypeArray`/`TypeSlice`/`TypeNullable`/`TypeResult`、`heap`/`handle(own)`/`gc`/`shared` 内层、`Vec`/`SlotBuf`/`SlotPut`/`Range`/`RangeInclusive`/`HashMap` 类型实参（带环检测）；
  - **其余一律 `true`（Fail-Closed）**：`null` 类型、未解析或外部不透明类型、未具化泛型形参 `T`、`Self`、循环别名、`TypeDyn`、`TypeFn`、`TypeUnion` 及未知 `TypeExpr`。

#### C. 第 ① 类判定规则（`elideDomainCheck`：代际 / 归属域 / 空值校验）

状态：`provenValid: Set<BindingId>`（仅追踪**带词法作用域 ID 的裸局部/形参 `arena` 胖指针绑定** `scopeId:name`，不追踪结构体字段或数组元素路径，杜绝经字段覆写绕过）。

1. **证明生成（加入 `provenValid`）**——仅在失败必中止/退出的位置，且须在求值完子表达式之后：
   - 分配点：`val/var p = new arena(a) ...`、`a.alloc_str(...)`、`a.alloc_slice*`、`a.empty_slice()`；
   - 支配校验点：裸绑定 `x` 上的任意 `safe_direct` 访问（失败必抛 `ARENA_STALE_ACCESS`），或直接被 `?` 传播且不处于同表达式 `CatchExpr` 内的 `default_err` 访问（`x.get()?`/`x.get_mut()?`/`x.set(v)?`/`PlaceCall`，失败必早退返回 `Err(ArenaError.Invalid)`）；
   - 明确**不生成**证明：未带 `?` 的 `x.get()`/`x.get_mut()`/`x.set(v)`、`... catch e { ... }` 捕获体、以及 `x.get_opt()`；
   - 直接别名复制：`val/var q = p`（当 `p ∈ provenValid` 时 `q` 加入 `provenValid`）。
2. **消除判据**：访问裸绑定 `x` 且 `x ∈ provenValid` 时置 `elideDomainCheck = true`；否则 `false`。
3. **Kill 点（保守清空）**：
   - **纯内建白名单之外的一切调用**（含自由函数、泛型函数、用户方法、闭包/函数值、`dyn`、外部桩、容器可能析构元素的 `Vec.pop`/`clear`/`remove`/`set`、以及任何带用户 `@operator`（`e.inst?.call !== undefined`）的运算）→ **`provenValid.clear()`**；
     - 白名单封闭集合：`arena` 元数据（`len`/`at`/`eq`/`clone`）、`arena` 访问（`get`/`get_opt`/`get_mut`/`set`）、`BumpArena` 分配（`BumpArena.new`/`alloc_str`/`alloc_slice*`/`empty_slice`，`next/04 §4.2` L396 不销毁已有域）、只读纯观测（`str.len`/`[]T.len`/`[N]T.len`/`[N]T.as_slice`/`String.len`/`String.as_str`/`Vec.len`/`Vec.is_empty`/`assert`/标量 `.as`/`.try_as`）；
   - **`AwaitExpr`** → **`provenValid.clear()`**；
   - **`DropStmt(x)`**：删 `x`；若 `mayContainBumpArena(ty(x))` → **`provenValid.clear()`**；
   - **`AssignStmt(target op= value)`**：按 `core/02 §3.1` 第 7 条顺序（`=` 先 `value` 后 `target`；`op=` 先 `target` 后 `value`）：空路径重绑 `p = ...` 必删 `p`；若 `mayContainBumpArena(ty(target))` 或 `mayContainBumpArena(ty(base))` → **`provenValid.clear()`**；
   - **`OwnExpr(x)` / `CallArg(own)`**：若 `mayContainBumpArena(ty(x))` → **`provenValid.clear()`**；
   - **`CallArg(mut)` / `ClosureCapture(mut)`**：必删目标基变量；若 `mayContainBumpArena(ty(target))` → **`provenValid.clear()`**；
   - **控制流与块析构**：`IfExpr`/`MatchExpr`/`CatchExpr`/`&&`/`||`/`??` 汇合点清空 `provenValid`（各臂以分支前快照副本起步）；`WhileStmt`/`ForStmt` 循环头与出口清空 `provenValid`；内层块若声明了任意 `mayContainBumpArena` 变量则在块出口清空 `provenValid`；`ClosureExpr.body` 独立以 `∅` 起算；未知 AST 节点清空 `provenValid`。

#### D. 第 ② 类判定规则（`elideBorrowEntry`：侧表登记项与 `KR`）

1. **永不消除的操作**：
   - `read_field`（本无侧表/KR）、`write_single`（写检查点，按 `next/03 §8.6 E-1` 永不消除）、`read_copy`（不登记侧表/KR）→ `elideBorrowEntry` 恒 `false`；
   - 设计卡 R4 例外 `val m = s.get_mut()?` 派生的 `Loc.arenaSliceElem` 动态写检查点与单元素 `mut` 借用不经 `ArenaEmitter`，永不消除；
   - 所有调用级借用（`p.m(...)`、`foo(*p)`、`foo(p.get()?)`、`p.get()?.m()`、`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`）：其存活区间必然跨越未知用户调用（违背前提 ①），**恒返回 `false`**；
   - 闭包 `mut` 捕获（`fn[mut x = p.f]`）与模式解构绑定（`if s.get_opt() is some(v)` / `match` / `guard is`）：保守恒返回 `false`。
2. **允许消除的局部/循环借用及其精确存活区间扫描**：
   - 局部借用绑定 `val r = p.get()?`（`borrow_read_obj`）、`val/var g = p.get_mut()?`（`borrow_mut_obj`）、`val v = s.get()?` / `val v = *s`（`borrow_read_slice`）、`val/var m = s.get_mut()?`（`borrow_mut_slice`）：存活区间 = 同块内**后续全部语句 `stmts[i+1..]` 与 `block.tail`**（递归含全部子块/分支/循环）；
   - `for x in s`（`borrow_read_slice`）：存活区间 = 整个循环体 `s.body`；
   - `PlaceCall`（`p.get_mut()?.f = v`）：存活区间 = `PlaceCall` 之后的左值尾段（若为复合赋值 `op=` 还含右值 `value`）。
3. **四条合取前提（扫描上述整个存活区间，缺一即返回 `false`）**：
   - **前提 1**：无纯白名单外的用户调用（含闭包、`dyn`、用户 `@operator`）；
   - **前提 2**：无 `.await`；
   - **前提 3**：无任何 `mayContainBumpArena` 位置的 kill 点（含内层块声明的 `BumpArena` 出口析构）；
   - **前提 4（`cx03` / `next/03 E-2` 别名写检查点约束）**：
     - 对只读借用（`borrow_read_obj` / `borrow_read_slice`）：区间内不含任何 **Arena 写检查点或可写借用入口**（`set()`、`get_mut()`、`PlaceCall`、经 `arena` 间接的 `AssignStmt`、经 `[]T` 切片下标的 `AssignStmt`（防 R4 `m[i] = v` 别名！）、以及经 `arena` 或 `[]T` 的 `mut` 实参 / `mut` 捕获 / `mut self` 调用）；
     - 对可写借用（`borrow_mut_obj` / `borrow_mut_slice`）：除上述全部写检查点外，区间内还不得含任何经**其他 `arena` 胖指针**执行的冲突查询操作（`q.get()`、`q.get_opt()`、`*q`、`q[i]`、`for x in q`；仅 `q.f` 单字段读与经已授权绑定 `g` 自身的读写不查 `active_muts`）；
   - *(若待裁定项 B1 选 B 不改 `arena_rt.ts`，则再叠加前提 5：目标绑定须静态溯源至当前函数新建且未逃逸的局部 `BumpArena` 且当前无活跃冲突借用，或为已被同绑定活跃读借用支配的读借用。)*

### 11.3 模块放置、独立性护栏与向 `S2.6` `backend/lower/` 平移路径

- **新模块位置**：`compiler/src/backend/js/arena_elide.ts`（导出 `ArenaElideAnalyzer`、`ArenaElideMutantKind` 及 `createArenaElidePolicy(opts?)`）。
- **依赖红线**：**只 import `core/ast.ts`、`core/arena_access.ts`、`frontend/span.ts`、`backend/js/arena_emit.ts`**，**零 `verify/` 导入**，**零模块级可变状态**（所有白名单表声明为 `ReadonlySet`，分析状态全挂在每次 `generateJs` 新建的实例上，E37 清洁）；将 `src/backend/js/arena_elide.ts` 加入 `jrt_tests.ts:1889` 架构独立性导入守卫名单锁死。
- **向 `S2.6` `backend/lower/` 平移方案**：
  - `ArenaElideAnalyzer` 的输入完全是后端无关的 `CoreModuleFile[]` + `expandAlias` 回调 + `ArenaAccessRequest`（`op`/`span`/`astNode`），**零 JS 文本依赖**、**零 `JsGen` 内部状态依赖**；
  - 进入 `S2.6` 抽 `compiler/src/backend/lower/` 时，只需将 `ArenaElidePolicy`、`ArenaAccessRequest` 与 `ArenaElideAnalyzer` 整体平移至 `compiler/src/backend/lower/arena_elide.ts`，`backend/js/arena_emit.ts` 与阶段 4 C99 后端共同消费同一套 `(elideDomainCheck, elideBorrowEntry)` 布尔结论即可，零算法重写。

### 11.4 开关形态（对齐决策 Q1 A6）

按第 1 单决策单 [`T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md`](../../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md) 已拍板的 **A6 = A**（默认不消除），具体开关层级如下（并列入 §11.9 待裁定项 B2 供复核确认）：

| 层级 | 接口 | 默认值 | 说明 |
| :--- | :--- | :---: | :--- |
| 生成器 `gen.ts` | `GenOptions.elideArenaChecks?: boolean` 与既有 `arenaElidePolicy?: ArenaElidePolicy` | `false` / `NO_ELIDE_POLICY` | 若显式传 `arenaElidePolicy` 则优先使用（供变异测试注入）；否则 `elideArenaChecks === true` 时新建 `new ArenaElideAnalyzer()` |
| 装载器 `run.ts` | `load(inputs, budget?, pkg?, opts?, genOpts?)`；`Loaded.arenaStats: ArenaEmitterStats` | `{}`（不消除） | 保持现有 4 参调用 100% 兼容 |
| CLI `jenny.ts` | `jenny run <file> [--elide-arena-checks]`；环境变量 `JENNY_ELIDE_ARENA_CHECKS=1` | 关（`false`） | CLI 选项优先于环境变量；不改变 `jenny run` 默认行为 |

### 11.5 差分判据与消除率实测口径

现有 `run.ts` 的 `runOneInner`（`:154–156`）将全部 `Err(...)` 压成 `kind: "fail", detail: "? 传出错误值"`，且 `driveEx`（`:533–534`）不区分 `ArenaError.Invalid` 与 `ArenaError.Borrowed`、不结构化保存 `Violation.kind`。因此本单在独立差分工具 **`compiler/tools/arena_elide_diff.ts`**（进 `regress.ts` 作为 **`E41`**，同步登记 `regression_catalog.md` §1）中，对每个入口函数与 `test` 块分别在 `elideArenaChecks = false` 与 `elideArenaChecks = true` 下各跑一次，提取并逐字段全等比对无损可观测元组 **`DiffSnapshot`**：

```ts
export interface DiffSnapshot {
  readonly outcomeKind: TestOutcome["kind"]; // pass | fail | violation | leak | fault | unrunnable | timeout | illtyped
  readonly returnValue: string | null;       // 递归规范化值串（标量/结构体/枚举/数组/切片/null；仅归一随运行序变化的 arena gen/chunkId）
  readonly errorVariant: string | null;      // 返回 Err(E.V) 时提取 "E.V"（精确区分 ArenaError.Invalid vs ArenaError.Borrowed）
  readonly faultCode: string | null;         // Fault.fault（如 ARENA_STALE_ACCESS / RUNTIME_BORROW_VIOLATION / INDEX_OUT_OF_BOUNDS）
  readonly violationKind: string | null;     // Violation.kind（如 UAF / DOUBLE_DROP / LEAK / READ_MOVED）
  readonly minorCount: number;               // minorEvents 增量
}
```

- **差分通过判据**：对全部用例的每个函数入口、每个 `VARIANTS` 驱动组与每个 `test` 块，关消除与开消除两份 `DiffSnapshot` 必须 **100% 逐字段相等**，且关消除基线本身零 `violation` / `leak` / 意外 `illtyped`。
- **消除率报告口径**：从 `Loaded.arenaStats` 累加实测 `totalChecks`、`elidedDomainChecks`（占比 `elidedDomainChecks / totalChecks`）与 `elidedBorrowEntries`（占比 `elidedBorrowEntries / totalChecks`），按“对抗用例集”与“第 1 单 Arena 正例集”分栏打印实测数。**当前未实现，预期消除率均为“目标值（待实测）”**（铁律 7），不设硬门槛。

### 11.6 证明测试有牙：3 个故意写错的判定器变异 + 撤回变异

在 `arena_elide.ts` 提供仅供测试使用的故障注入选项（或 `arena_elide_diff.ts` 内的变异子类），并在 `E41` 套件里**每次回归都自动验证这 3 个变异各自必被差分抓到**（断言 `diffFound === true` 且命中具体目标用例与预期差异形态）：

| 编号 | 故意写错的判定器变异 | 预期被抓到的目标用例 | 关消除（真值） vs 开错误消除（变异）实测差异形态 |
| :-: | :--- | :--- | :--- |
| **E-M1** | 忽略第 ② 类的“可能别名写检查点”前提（保留无调用/无 `.await`/无 kill 点检查） | **`cx03`**（`review/cx03` 及其别名/括号/跨模块变体 + `n19_cx03`） | 关消除：`q.set(z)?` 返回 `Err(ArenaError.Borrowed)`（`n19_cx03` 返回 `142`）；开错误消除：`g` 漏登 `active_muts`，`q.set(z)?` 覆写 `opt = null`，`cx03` 报 `illtyped`（`TypeConfusion`）/ `n19_cx03` 返回 `-999` → **差分红** |
| **E-M2** | 忽略“未知用户调用”kill 点（不把未知函数/方法/闭包调用当作 kill 点与写阻断点） | **`cx01`** 与 **`T12b`**（及其同构变体） | `cx01` 关消除：`Fault("ARENA_STALE_ACCESS")`；开错误消除：`p.peek` 漏持 `KR` 或 `f()` 后 `*self.text` 漏校验，触发 **`Violation("UAF")`** → **差分红**；`T12b` 关消除：`Fault("RUNTIME_BORROW_VIOLATION")` / `Err(ArenaError.Borrowed)`；开错误消除：`check` 漏登 `active_reads`，回调改写 `opt = null` 致错值或 `illtyped` → **差分红** |
| **E-M3** | 忽略 `mut` 实参 / 闭包 `mut` 捕获 / 局部重绑与 `drop` kill 点（把泛型 `replace(mut d, ...)`、局部 `fn[mut a]` 闭包重绑、局部 `a = BumpArena.new(...)` / `drop a` 当作不销毁域） | **`T1`**（`D244` 泛型 `replace<T>`）与 **`T3`**（`fn[mut a]` 闭包重绑，及其同构变体 + 局部 `drop`/`rebind`） | 关消除：默认轨 `Err(ArenaError.Invalid)`、`@safe` 轨 `Fault("ARENA_STALE_ACCESS")`；开错误消除：后续访问误消代际校验触及已释放块触发 **`Violation("UAF")`** → **差分红** |

**G4 导出副本撤回变异（2 刀，对应交接单完成标准 #3）**：
- **R-M1**：在导出副本上撤回 `arena_elide.ts` 中第 ② 类前提 4（别名写检查点检测）→ `E41` 在 `cx03` 上差分立即转红；
- **R-M2**：在导出副本上撤回 `arena_elide.ts` 中的 kill 点判定（调用 + `mut`/重绑/`drop`）→ `E41` 在 `cx01`、`T1`、`T3` 上差分立即转红。

### 11.7 对抗用例集与同构变体矩阵

| 用例族 | 基础形态 | 同构变体 1：类型别名展开 | 同构变体 2：括号包裹 | 同构变体 3：跨模块（依赖包 `.jni`+`.jn`） |
| :--- | :--- | :--- | :--- | :--- |
| **1. `cx01`（P-35 T12）** | `Leaf.peek(self, f)` 调 `f()` 重建 `Doc` 后访问 `*self.text`（含前后双读变体覆盖类 ① + 类 ②） | `type LeafPtr = arena Leaf; type StrPtr = arena str; type DocAlias = Doc` | `((d.root)).peek(...)`、`(*((self).text)).len()` | `Leaf`/`Doc`/`make_doc`/`peek` 在依赖包 `pa`，入口模块回调重建 |
| **2. `cx03`（P-35 N19）** | 原文 `f(p, q)`（`p == q` 返 `Borrowed`、`p != q` 正例对照）+ `n19_cx03` + `@safe q.opt = null` + `val r = p.get()?; q.set(z)?` | `type MutLeaf = arena(mut) Leaf` | `val g = (p.get_mut()?); (q).set(z)?;` | `Leaf` 与 `type MutLeaf = arena(mut) Leaf` 在依赖包 `pa`，`f` 在入口模块 |
| **3. `T12b`（P-35 T12b）** | `Leaf.check(self, cb)` 窄化 `self.opt` 期间回调写同对象（`@safe` 报 `RBV`、默认轨返 `Borrowed`）+ 写同域不同节点正例 | `type RoLeaf = arena Leaf; type MutLeaf = arena(mut) Leaf` | `((ro)).check(...)`、`((p)).opt = null` | `Leaf` 与 `check` 在依赖包 `pa`，回调在入口模块 |
| **4. `T1`（`D244` 泛型 `replace<T>`）** | `old_p` 先读校验，经 `replace<Doc>(mut d, own new_doc)` 后再读（默认轨 `Invalid`、`@safe` `ARENA_STALE_ACCESS`） | `type DocAlias = Doc; type NodePtr = arena Node` | `(old_p).kind`、`(old_p.get()?)` | `replace<T>` 泛型函数在依赖包 `pa` 导出，`Doc` 与调用在入口模块 |
| **5. `T3`（`fn[mut a]` 闭包重绑）** | `val f = fn[mut a]() { a = BumpArena.new(64) }` 前后访问 `p`（默认轨 + `@safe`）+ 局部无闭包 `a = BumpArena.new(64)` / `drop a` | `type BA = BumpArena; type NP = arena Node` | `(f)(); return (p).kind` | `Node` 与别名在依赖包 `pa`，闭包重绑在入口模块 |
| **6. 直线段正例与调用方借用反例** | 连续直访 `p.kind + p.inferred + p.extra`、新建即读、纯 `val r = p.get()?`、`for x in s { sum += x.kind }`、`val g = p.get_mut()?; g.kind = 5`、以及 **调用方持 `get_mut()?` 调用直线 `read_kind(p)`**（验证 B1 边界） | 同组含别名与括号 | 同组含括号 | — |
| **7. 第 1 单全部 Arena 正例** | 动态扫描 `compiler/tests/spec_corpus/` 中全部可执行 Arena 正例（`E0322-P1..P5`、`E0323-P1`、`E0324-P1`、`E0325-P1..P2`、`E0327-P1`、`E0328-P1`、`E0329-P2..P4,P6`、`E0331-P2`、`E0340-P2..P4`、`E0515-P32..P33,P36..P37`、`W0306-P1`、`W0307-P1..P2`，排除纯 `.jni` `E0329-P5` 与单泛型无非泛型入口 `E0515-P34/P35`）+ `exec_tests.ts` 第 84～90 组全部 Arena 正例（`b01`–`b04`、`P1`–`P11`、`N19`、`T1`–`T5`、`T12`、`T12b`、出口矩阵、V6/V7） | — | — | 已含 `E0322-P3/P5`、`E0329-P6`、`E0515-P37` 等跨包语料 |

### 11.8 失败关闭防线清单（按 AST 消费点与运行期不变量系统清点，已按补充 #1～#4 增补并回填 G4 `文件:行号`）

| 编号 | 消费点 / 不变量 | 异常 / 边界情形 | 失败关闭动作 | 落点（G4 实测 `文件:行号`） |
| :- | :--- | :--- | :--- | :--- |
| **FC2-1** | `ArenaElidePolicy` 查表、未知 `ArenaOpKind` 与站点键碰撞（补充 #2） | `(spanKey, op)` 不在预计算表内、遇未知 `ArenaOpKind`，或在 `prepare` / `emitAccess` 中同一 `(spanKey, op)` 对应不同 AST 位置或不同结论 | `elideDomainCheck` / `elideBorrowEntry` 一律返回 `false`；碰撞时强制退回不消除并累加 `siteCollisions`（由 `jrt_tests.ts` 单测锁定） | `arena_elide.ts:267-309`、`arena_emit.ts:65-67,132-169`、`jrt_tests.ts:2218-2292` |
| **FC2-2** | 写检查点与非登记原语（`next/03 E-1`、Q1 B1-A、补充 #4） | `write_single`、`read_copy`、`read_field`，以及 `borrow_*` 入口冲突检查 | `elideBorrowEntry` 对非登记/写检查点恒返回 `false`；`arena_rt.ts` 在 `elideBorrow: true` 下对全部 6 种原语均保留入口冲突检查，仅跳过 `checkBorrowCap`/侧表登记/`KR`，`dropArenaGuard(elidedBorrow: true)` 不动侧表与 `KR`（6 原语全格由 `jrt_tests.ts` 锁定） | `arena_elide.ts:273-282`、`arena_rt.ts:1030-1199,1268-1315`、`jrt_tests.ts:2131-2216` |
| **FC2-3** | R4 动态例外 `m[i]`（`[]T` 写检查点） | 借用存活区间内存在任意 `[]T` 下标赋值、`mut` 实参、`mut self` 或 `mut` 捕获（及可写借用下对其他 `[]T` 下标读） | 一律视为可能别名写检查点阻断外围借用消除；`Loc.arenaSliceElem` 动态检查永不消除 | `arena_elide.ts:1914-1917,1993-2003,2079-2084` |
| **FC2-4** | `mayContainBumpArena(ty)` 与 `mayHaveUserDropHook(ty)` 类型判定（补充 #1） | `ty === null`、未解析/外部不透明类型、未具化泛型形参 `T`、`Self`、别名环、`TypeDyn`、`TypeFn`、`TypeUnion`、未知 `TypeExpr`，或可传递含用户 `fn drop` 钩子的类型 | 两个谓词均默认返回 `true`（Fail-Closed：保守视作可能销毁 `BumpArena` 或触发用户 `fn drop` 钩子） | `arena_elide.ts:393-542` |
| **FC2-5** | `CallExpr`、用户 `@operator` 与用户 `fn drop` 析构钩子（补充 #1） | 非封闭纯内建白名单的任意调用、带 `e.inst?.call` 的重载运算，以及触发 `mayHaveUserDropHook` 类型的任意析构点（`DropStmt`、覆写赋值旧值、内层块出口、同块 LIFO 后续声明、语句末临时值） | 清空 `provenValid` 且阻断覆盖该点的全部第 ② 类借用消除（由 `drop_hook_*` 6 条对抗用例与 `E-M2` 变异锁定） | `arena_elide.ts:654-662,737-738,767-768,803-804,1134-1135,1417-1441,1728-1748,1774-1821,1934-1936,2194-2221` |
| **FC2-6** | `AwaitExpr` | 任意 `.await` 表达式 | 清空 `provenValid` 且阻断第 ② 类消除 | `arena_elide.ts:1270-1275,2055-2057` |
| **FC2-7** | `DropStmt` / `AssignStmt` / `OwnExpr` / `CallArg(mut/own)` / `ClosureExpr(mut)`（含补充 #1 析构钩子） | 目标 `mayContainBumpArena` 或 `mayHaveUserDropHook`，或 `arena` 胖指针自身被重绑 / `mut` 借出 | 目标 `mayContainBumpArena` 或 `mayHaveUserDropHook` 时清空全局 `provenValid` 并阻断第 ② 类；胖指针自身重绑必从 `provenValid` 移除该绑定 | `arena_elide.ts:795-805,1127-1136,1171-1175,1346-1376,1644-1657,1814-1822,1930-1936,2046-2053,2076-2087` |
| **FC2-8** | 控制流汇合、循环、内层块、LIFO 声明、临时值与闭包体（含补充 #1） | 分支汇合、循环回边、内层块析构局部 `BumpArena` 或带用户 `fn drop` 钩子变量、同块后续 LIFO 声明、表达式临时值语句末析构、闭包延迟调用 | 汇合点与循环头/尾清空 `provenValid`；含 `mayContainBumpArena` 或 `mayHaveUserDropHook` 声明的块出口与临时值位置清空 `provenValid` 且阻断第 ② 类；闭包体以 `∅` 独立起算 | `arena_elide.ts:720-739,808-821,987-1000,1253-1258,1293-1441,1706-1750,1767-1800,2180-2225` |
| **FC2-9** | 支配证明生成点（`PropagateExpr` / `CatchExpr` / `get_opt`） | 未带 `?` 的 `get()`/`get_mut()`/`set()`、`catch` 捕获体、`get_opt()` | 严禁加入 `provenValid`（失败不中止，后续语句仍可达） | `arena_elide.ts:905-907,1265-1267,1293-1311,1493,1504-1506` |
| **FC2-10** | 模式解构与局部借用绑定逃逸白名单（补充 #3） | 非简单绑定或模式载荷移交的 `ArenaGuardV`，以及局部借用绑定（`r`/`g`/`v`/`m`）出现任何移动、赋值/复制、闭包捕获、传参、`return`、`drop`、子切片或穿透嵌套 `arena` 字段 | 仅放行借用绑定自身直接非 `arena` 字段/单点下标读写与 `.len()`；任何非白名单使用均保守 `elideBorrowEntry = false`（由 `jrt_tests.ts` 与 `E41` 逃逸对照锁定） | `arena_elide.ts:878-901,1814-1816,1868-1902,1957-2004,2159-2161,2231-2239`、`jrt_tests.ts:2294-2355` |
| **FC2-11** | `AssignStmt` 与 `PlaceCall` 求值序（`core/02 §3.1` 第 7 条） | `p.a = foo()`（先右后左）、`p.get_mut()?.x += q.set(z)?`（复合赋值先左后右） | 严格按实际求值序更新 `provenValid` 并扫描 `PlaceCall` 存活期子表达式，有冲突/调用即阻断消除 | `arena_elide.ts:1003-1137,1674-1680` |
| **FC2-12** | 未知 AST 节点、独立性导入与 E37 模块级状态 | 未枚举的 `Expr`/`Stmt` 种类；跨层导入；模块级可变容器 | 未知节点按保守 kill + 不可消除处理；`arena_elide.ts` 进 `jrt_tests.ts` 导入守卫（零 `verify/`、零 `sema/` 导入）；白名单用 `ReadonlySet`，E37 零新增 | `arena_elide.ts:80-118,842-846,1447-1450,2226-2229`、`jrt_tests.ts:1899-1922` |

### 11.9 触点清单、消费方核对、规模评估与待裁定项

#### A. 触点清单与检索命令（供验收线同口径复核）

检索命令：`grep -nE "ArenaElidePolicy|NO_ELIDE_POLICY|emitAccess|arenaEmit|elideCheck|elideBorrow|elidedBorrow|generateJs|load\(|cmdRun" compiler/src/backend/js/arena_emit.ts compiler/src/backend/js/gen.ts compiler/src/backend/js/run.ts compiler/src/jenny.ts compiler/runtime/arena_rt.ts`

| 文件 | 改动性质 | 改动内容 |
| :--- | :---: | :--- |
| `compiler/src/backend/js/arena_elide.ts`（新增） | **根本** | 两类前提判定器 `ArenaElideAnalyzer`（纯 Core AST，零 `verify/` 导入，零模块级可变状态，可平移至 `S2.6` `backend/lower/`）+ 3 个显式变异策略工厂 |
| `compiler/src/backend/js/arena_emit.ts` | **根本** | `ArenaElidePolicy` 增可选 `prepare?(files, expandAlias)` 钩子；`ArenaEmitter` 增 `preparePolicy(files, expandAlias)` |
| `compiler/src/backend/js/gen.ts` | **根本** | `GenOptions` 增 `elideArenaChecks?: boolean`（默认 `false`）；`GenResult` 增 `arenaStats: ArenaEmitterStats`；`:461` 定型循环后调 `this.arenaEmit.preparePolicy(genFiles, this.expandAliasFn)` |
| `compiler/src/backend/js/run.ts` | **根本** | `load()` 增可选第 5 参 `genOpts?: GenOptions`；`Loaded` 增 `arenaStats: ArenaEmitterStats` |
| `compiler/src/jenny.ts` | **根本** | `cmdRun` 增 `--elide-arena-checks` 选项与 `JENNY_ELIDE_ARENA_CHECKS=1` 环境变量（默认关），透传给 `load()` |
| `compiler/runtime/arena_rt.ts`（**待裁定 B1**） | **根本** | 若 B1 选 A（推荐）：仅调 `elideBorrow: true` 分支（`:1031`、`1042`、`1076`、`1108`、`1142`、`1173`），保留入口冲突检查与写检查点，仅跳过侧表登记与 `KR`（`elideBorrow: false` 零变化） |
| `compiler/tools/arena_elide_diff.ts`（新增） | **根本** | 无损 `DiffSnapshot` 差分测试器（5 组对抗 × 同构变体 + 直线段与调用方冲突正例 + 全量第 1 单 Arena 正例 + 3 个变异必红验证 + 实测消除率报告） |
| `compiler/tools/regress.ts` & `docs/design/specs/tests/regression_catalog.md` | **根本** | 登记 **`E41`**（`tools/arena_elide_diff.ts`）进全量回归门禁并同步回测清单 §1 |
| `compiler/tests/runtime/jrt_tests.ts` | **根本** | 将 `src/backend/js/arena_elide.ts` 加入独立性导入守卫名单；补 `ArenaElideAnalyzer` 与 `elideBorrow` 入口冲突保持单测 |

- **消费方核对（SOP §4.2 第 2 项）**：仅后端 `backend/js/` 消费 `ArenaElidePolicy`（无平行状态表，零 `verify/` 改动，零模块级可变状态，E37 清洁）。
- **台账核对**：当前 `docs/ledger/compiler.md` 最大号 `D262` / `T14`，`docs/ledger/spec_gap_ledger.md` 最大号 `G-37`。既有未决项 `D261`、`G-35`、`G-36`、`G-37`（`T14`）及两项检查器偏严观察（`p.get_mut()?.bump()` 报 `E0106`、`p is null` 报 `E0345`）均与本单根因独立，不在本单改动范围内。
- **规模评估**：新增/改动约 900～1,200 行（`arena_elide.ts` ~400 行、`arena_elide_diff.ts` ~500 行、胶水 ~60 行），远低于 90 分钟时限，**不需要再拆单**。分两小步实施：① 先落 `arena_elide_diff.ts` 差分框架与 3 个变异判定器跑红；② 再落 `arena_elide.ts`、开关透传、`E41` 接入、撤回变异与 G4 全量门禁。

#### B. 待裁定项（供第 0 步核对汇总拍板）

1. **B1（核心）：是否允许微调 `compiler/runtime/arena_rt.ts` 中尚未启用过的 `opts.elideBorrow === true` 分支，使第 ② 类消除仅跳过侧表登记与 `KR`、不跳过入口冲突检查与写检查点？**
   - **背景与实测证据**：见 §11.1 差距 3（`arena_rt.ts:1031,1042,1076,1108,1142,1173`）。当前 `if (!elideBorrow)` 同时包住了 `has*Conflict*` 与 `entry.borrow++ / active*.push`；第 1 单从未启用或单测 `elideBorrow: true`。按 `next/04 §4.5` L424、“借用侧表登记项与 `KR` 消除”与 `next/03 §8.6 E-1`（“写检查点的检查永不消除”），入口冲突检查不应随登记项一起跳过，否则任何形参函数 `fn read_kind(p: arena Node)` 在调用方持 `mut` 借用时都会产生开/关语义分叉。
   - **选项 A（推荐）**：微调 `arena_rt.ts` 上述 6 处仅针对 `elideBorrow === true` 的分支（约 12 行，对第 1 单默认 `elideBorrow === false` 运行期语义 **0 改动**），保留入口 `has*Conflict*` 与 `write_single` 写检查点，仅跳过 `checkBorrowCap` / `entry.borrow++` / `active*.push` 与 `dropArenaGuard` 摘表。优点：严格对齐 `next/04 §4.5` 与 `next/03 E-1/E-2`，形参函数获得真实第 ② 类消除率，`review/cx03` 原文 `f(p, q)` 直接抓出仅撤前提 4 的变异 `E-M1`。
   - **选项 B**：完全不改 `arena_rt.ts`（0 字节改动），将第 ② 类消除收紧为仅对本函数内新建且未逃逸的局部 `BumpArena`（或已被同绑定活跃读借用支配的读借用）放行。优点：零触碰 `arena_rt.ts`。缺点：形参函数第 ② 类消除率归 0，`cx03` 原文 `f(p, q)` 无法单独隔离前提 4。
2. **B2（确认沿用 Q1 A6 + 确认开关命名）**：
   - 交接单“要做什么 #4”要求将“默认关闭消除”列入待裁定；该项已于 2026-11-25 18:39:08 在第 1 单决策单 [`T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md`](../../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md) 中**拍板 A6 = A（默认关闭）**，仅尚未回填至第 2 单交接单。
   - **推荐（确认沿用 Q1 A6）**：`jrt` 默认关闭消除（`elideArenaChecks: false`）；通过 `GenOptions.elideArenaChecks`、`run.ts` `load(..., genOpts)`、`jenny run --elide-arena-checks` 与环境变量 `JENNY_ELIDE_ARENA_CHECKS=1` 显式开启。
