# T-20261128-s2-5-gc-ka-kb-guards 任务日志（S2.5 `gc` 隐式守卫 `KA` / `KB` 与 10 条守卫轨迹回放，退役 `T16`）

- **任务 ID：** `T-20261128-s2-5-gc-ka-kb-guards`（批次 `B-20261128-s2-5-gc-ka-kb-guards`）
- **交接单：** [`docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md`](../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)
- **工作分支：** `orch/T-20261128-s2-5-gc-ka-kb-guards`
- **基准 `HEAD`：** `a75afd9d`（基于 `origin/develop`，含 `S2.4` 三单收口）
- **当前阶段：** 第 0 步（`STEP0_IMPL`）——结构设计卡与触点/影响面预测（未写实现代码）
- **执行方：** `agy-code`（2026-11-29）

---

## 1. 现状实测与基线数据（`HEAD = a75afd9d`）

### 1.1 代码现状断言（精确文件与行号）

1. **`compiler/runtime/gc_rt.ts`（520 行）**：
   - `JN_GC_FLAG_ACCESSED = 0x08`（`:32`）已预留，当前未被读写；
   - `GcDomainOptions`（`:52-55`）仅含 `gcRcMax`、`gcGenMax`，尚未含 `gcKbReadMax`；
   - `JnGcHeapDomain`（`:106-120`）尚无访问侧表（`accessTable`）与活跃守卫栈（`activeGuards`）；
   - `gcPlaceLoc`（`:372-378`）带 `// TEMP(T16)`，仅做 `gcCheckAlive` 兜底，不登记 `KA`/`KB`；
   - `gcOverwriteInPlace`（`:381-389`）未查 `KB` 写检查点；
   - `endGcDomain`（`:187-195`）仅排空 `pendingFree` 与检查 `residual`（`// TEMP(T17)`），尚未校验访问侧表与活跃守卫栈为空。
2. **`compiler/runtime/jrt.ts`（6,261 行）**：
   - `RuntimeOptions`（`:752-762`）已有 `gcRcMax`、`gcGenMax`；
   - `gc` 薄接线集中于 `:1299-1390`；
   - 已有统一 RAII 退出链路：`exit`（`:1633`）→ `tend(top.tmp0)` → 逆序 `dropValue(c.value)`；`unwindTo`（`:1656`）逐层调用 `exit`；`dropTempCells`（`:1397`）逆序释放调用级临时守卫；`dropValue`（`:2522-2671`）含 `case "gc"`、`case "hfn"`、`case "guard"` 与 `default` 失败关闭断言；
   - 现有 `FC-16` `writeGate` 源码扫描（`jrt_tests.ts:1142-1175`）扫描 `Runtime` 类体内直接写存储语句。
3. **`compiler/src/backend/js/gen.ts`（5,069 行）**：
   - 已导入 `isStrongGc`（`:66`，来自 `verify/gc/gc_typing.ts`）；
   - 已有调用级临时守卫清理通道 `guardVars` + `wrapCallWithGuards`（`:4910-4926`，`try { ... } finally { rt.dropTempCells(...); }`）；
   - `forStmt`（`:2681-2684`）带 `// TEMP(T16)`，通过 `isGcPathExpr(it)`（`:4771-4782`）跳过 `J.iterView`，尚未为 `UniqueMove` 元素登记每轮 `KA + KB(Read)`；
   - `assign`（`:2456-2507`）对 `op === "="` 且非 `erased` 时对右值只调 `this.gp(value)`（未先物化 `rt.use`），若左值为 `gc` 路径须改为先 `gv`（触发右值 `retain`）并挂临时槽，再执行左值 `KB` 写检查点（对齐 `GC-D5` / `T07` / `T18`）；
   - `condP`（`:3007-3009`）的 `&&` 分支把 `els` 传进左侧 `then` 回调内部：当左侧产生窄化守卫而右侧为假时，须先退出左侧守卫作用域再执行 `els()`；
   - `isTargetMethodMutSelf`（`:4875-4888`）仅查 `this.methods`（`TypeName`），未覆盖内建类型（`Vec`/`String`/`SlotBuf`/`T?`）、`gc dyn Trait` 与泛型形参约束；需统一经 `BASE_BUILTIN_INDEX`（`sema/builtin_index.ts`）+ `this.methods` + `TraitDecl` 判定。
4. **`compiler/src/backend/js/run.ts`（690 行）**：
   - `runOneInner`（`:158-208`）异常出口调 `rt.closeGcDomain()`（`:166,172`），正常出口调 `rt.endGcDomain()`（`:196`），当前只检查 `residual`。
5. **`compiler/tests/runtime/jrt_tests.ts` & `exec_tests.ts`**：
   - `jrt_tests.ts:2984-3189` 回放 `formal/vectors/gc_rc_guard_traces.json` 的 10 条 `S2.4` 轨迹，显式跳过 10 条 `S2.5` 轨迹；
   - `exec_tests.ts:5296-5357` 含 `T16` 两条锁定探针（`t16_window1a_alias_clear.jn` 与 `t16_window1b_for_unique_clear.jn`），当前断言 `violation(UAF|STALE_REF)`。
6. **`docs/design/specs/next/08_diagnostics_registry.md:233`**：
   - `BORROW_COUNT_OVERFLOW` 行当前只列了 `next/04 §4.2、next/05 §3.1` 与 `arena` / `handle` / 普通对象通道；经实查 `compiler/src/diagnostics/registry_sync.ts:38-44,63-80`，`diag-sync` 解析第 4 节故障表，故改该行后须同批跑 `diag-sync` 更新 `compiler/src/diagnostics/registry.gen.ts` 保持四个 `*-check` 零漂移。
7. **`patch_census` 基线实测**（`python3 docs/tests/patch_census.py compiler`）：
   - 合计：**`S=54 / F=22 / T=7 / R=282 / W=113 / K=39 / G=9`**（其中 `../runtime/jrt.ts` `R=65 W=1 K=7`，`backend/js/gen.ts` `S=9 F=4 R=52 W=14 K=10 G=1`）。

---

## 2. 触点清扫与逐阶段流水线核对

### 2.1 检索目录与关键词 / 正则（供验收线同口径复核）

- **`TEMP(T16)` 全仓清理检索**：
  - 目录：`compiler/`、`docs/ledger/`
  - 正则：`TEMP\(T16\)|t16_window1|T16`
  - 实测命中（代码 + 测试 + 台账）：
    1. `compiler/runtime/gc_rt.ts:373`（`gcPlaceLoc` 注释 `// TEMP(T16)`）
    2. `compiler/src/backend/js/gen.ts:2681`（`forStmt` §8.4 注释 `TEMP(T16)`）
    3. `compiler/tests/runtime/exec_tests.ts:5296-5341`（`t16_window1a_alias_clear.jn`、`t16_window1b_for_unique_clear.jn`）
    4. `docs/ledger/compiler.md:1593`（`T16` 台账行）
- **既有 `gc` 语料与测试检索**：
  - 目录：`compiler/tests/spec_corpus/`、`compiler/tests/runtime/exec_tests.ts`、`docs/design/specs/tests/35_k0_axiom_examples.md`
  - 正则：`new gc|: gc `
  - 实测命中：全部 25 个 `-P` 正例文件 + `exec_tests.ts` 全部 `S2.4-3` 组 + 35 号 `A16-P1` / `A16-N1`（逐条影响分析见 §7）。
- **`formal/vectors/gc_rc_guard_traces.json` 动作统计**：
  - 10 条 `S2.5` 轨迹（`T05`～`T07`、`T13`、`T14`、`T16`～`T20`），新增动作 5 种：`EnterGuardFromSlot`、`EnterGuardViaChild`、`ExitGuard`、`OverwriteChildNull`、`WriteThroughMutGuard`；共享动作含故障分支：`Retain`、`WeakUpgrade`、`OverwriteChild`、`WriteInPlace`。

### 2.2 按 `compiler_architecture_guide.md §1` 逐阶段消费方核对

| 流水线阶段 | 涉及模块 | 本单改动 | 平行状态表核查 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁 | `frontend/`、`syntax/` | **不改** | 无 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/` | **不改** | 无（`§8.4` 与守卫织入留在 `gen.ts`，因 `core/lower.ts` 在定型前运行拿不到 `TypeExpr`） |
| 3. 语义类型与所有权验证 | `verify/`、`sema/` | **不改** | 只读复用 `verify/gc/gc_typing.ts` 的 `isStrongGc` / `isGcWeak` 与 `sema/builtin_index.ts` 的 `builtinHostKeyAndArgs` / `lookupBuiltinMethod`（单一真值源，零平行表） |
| 4. 参考后端代码生成 | `backend/js/gen.ts` | **改** | 不新增平行表与模块级可变状态；守卫点位统一经 `peelLastGcEdge` + `emitGcPlaceAnchor` + `resolveMethodSelfMode` 产出 |
| 5. 运行时与测试驱动 | `runtime/gc_rt.ts`、`runtime/jrt.ts`、`backend/js/run.ts` | **改** | 全部托管堆访问侧表与守卫栈收口在 `JnGcHeapDomain`（`gc_rt.ts`），零模块级可变状态（`E37` 安全），`gc_rt.ts` 仅导入 `./jrt.ts`（`E18` 导入守卫安全） |
| 6. 规范与生成物 | `docs/design/specs/next/08_diagnostics_registry.md`、`compiler/src/diagnostics/registry.gen.ts` | **改** | 按用户已定选 A 补一句 `BORROW_COUNT_OVERFLOW` 措辞，同批 `diag-sync` 生成 `registry.gen.ts` |
| 7. 测试、台账与清单 | `compiler/tests/runtime/{jrt_tests,exec_tests}.ts`、`docs/ledger/compiler.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/orchestrator/batches/B-20261128-s2-5-gc-ka-kb-guards/fuzz_seeds.json` | **改** | 20 条轨迹全回放、7 类借用与写检查点正反例、退役 `T16`、登记批次 fuzz 种子 `343377000` |
| 8. 静态库与基准 | `library/`、`benchmarks/` | **不改** | 零变动 |

---

## 3. 结构设计卡

### 3.1 `gc_rt.ts` 访问侧表与活跃守卫栈数据结构

在 `compiler/runtime/gc_rt.ts` 中扩展（零模块级可变状态，全部归属每 `test` 独立的 `JnGcHeapDomain`）：

```ts
/** 默认 KB 读计数上限（u32::MAX - 1，与 next/05 §7 普通对象通道同一载体；用户 2026-11-28 拍板选 A） */
export const JN_GC_KB_READ_DEFAULT_MAX = 0xffff_fffe;

export type GcGuardMode = "Read" | "Write";

export interface GcAccessEntry {
  /** 当前活跃读借用数（0..kbReadMax）；与 write 互斥 */
  reads: number;
  /** 当前是否持有独占写借用 */
  write: boolean;
  /** 最近一次活跃登记的源码位置（调试诊断同时报告冲突双方位置，next/03 §8.6 #2） */
  lastSite: string;
}

/** 托管堆隐式守卫值（永不暴露给用户源码，仅驻留编译器生成的隐藏槽或调用级临时槽） */
export interface GcGuardV {
  readonly k: "gc_guard";
  readonly id: number;
  readonly obj: GcObj;
  readonly mode: GcGuardMode;
  /** W2-2：v0.2 一律为 true（与 GcRcGuard.tla hasKa 单锚点同构，不做 E-2/E-3 静态消除） */
  readonly hasKa: boolean;
  readonly site: string;
  released: boolean;
}
```

扩展 `GcDomainOptions`、`JnGcHeapDomain`、`GcDomainSnapshot`、`endGcDomain` 返回值：

- `GcDomainOptions` 新增 `readonly gcKbReadMax?: number;`（`RuntimeOptions` 同名透传，默认 `JN_GC_KB_READ_DEFAULT_MAX`，语言层与 CLI 不可见，仅测试注入；轨迹回放注入 `smallWorld.kbReadMax = 2`）。
- `JnGcHeapDomain` 新增：
  - `readonly kbReadMax: number;`
  - `nextGuardId: number;`（初值 `1`）
  - `readonly accessTable: Map<GcObj, GcAccessEntry>;`（稀疏侧表：仅当前有访问登记的对象存在条目，计数回 0 即 `delete` 并清对象头 `JN_GC_FLAG_ACCESSED`）
  - `readonly activeGuards: GcGuardV[];`（本域活跃守卫 LIFO 栈，用于 LIFO 断言、轨迹回放观测 `activeGuardCount` 与域结束断言）
- `GcDomainSnapshot` 新增：`readonly activeGuardCount: number;`、`readonly accessTableSize: number;`。
- `GcDomainEndReport`：`{ readonly residual: readonly GcObj[]; readonly leakedGuards: readonly GcGuardV[]; readonly residualAccessCount: number; }`。

**对象头与侧表强不变式**：
1. `((obj.flags & JN_GC_FLAG_ACCESSED) !== 0) <==> domain.accessTable.has(obj)`；
2. 凡 `accessTable` 中条目必满足 `(reads > 0 && !write) || (reads === 0 && write)` 且 `0 <= reads <= domain.kbReadMax`；
3. `activeGuards` 中所有 `g` 满足 `!g.released && g.obj.domain === domain`，且按对象汇总的 `Read` / `Write` 计数与 `accessTable` 恒等。

### 3.2 `gc_rt.ts` 原语清单与签名（及 `jrt.ts` 薄接线）

| 原语（`gc_rt.ts`） | 签名 | 行为与故障 / 回滚顺序 |
| :--- | :--- | :--- |
| **`gcEnterGuard`** | `(host: GcHost, ref: GcRefV, mode: GcGuardMode, site: string): GcGuardV` | ① `obj = gcCheckAlive(ref, site)`；② **先 `KA`**：调用 `gcRetain(ref, site)`（触达 `rcMax` 直接抛 `Fault("REFCOUNT_OVERFLOW")`，此时 `KB` 与 `activeGuards` 均未动）；③ **再 `KB`**：查 `accessTable.get(obj)`：<br>- `mode === "Read"`：若 `entry?.write` → **立即同步回滚 `KA`（`obj.rc -= 1`，此时必有 `rc >= 1` 不触发析构）** 并抛 `Fault("RUNTIME_BORROW_VIOLATION")`；若 `(entry?.reads ?? 0) >= domain.kbReadMax` → **同步回滚 `KA`** 并抛 `Fault("BORROW_COUNT_OVERFLOW")`；否则 `reads++`（新建条目时置 `JN_GC_FLAG_ACCESSED`）；<br>- `mode === "Write"`：若 `entry !== undefined`（已有读或写）→ **同步回滚 `KA`** 并抛 `Fault("RUNTIME_BORROW_VIOLATION")`；否则写入 `{ reads: 0, write: true, lastSite: site }` 并置 `JN_GC_FLAG_ACCESSED`；<br>④ 构造 `GcGuardV { k: "gc_guard", id: domain.nextGuardId++, obj, mode, hasKa: true, site, released: false }`，压入 `domain.activeGuards` 返回。 |
| **`gcExitGuard`** | `(host: GcHost, guard: GcGuardV, site: string): void` | ① 检 `guard.released`（重复释放 → `Violation("DOUBLE_DROP")`）；② 检 `!domain.closed`（已闭域 → `Violation("UAF")`）；③ **LIFO 断言**：检 `activeGuards[activeGuards.length - 1] === guard`（非栈顶 → `host.assertion(...)` 失败关闭）；④ 弹出栈顶并置 `guard.released = true`；⑤ **先注销 `KB`**：从 `accessTable` 取条目（缺失或计数不符 → `host.assertion(...)`），`Read` 减 1 / `Write` 清位，归零即 `accessTable.delete(obj)` 且 `obj.flags &= ~JN_GC_FLAG_ACCESSED`；⑥ **再释放 `KA`**：若 `guard.hasKa`，调 `gcRelease(host, { k: "gc", obj }, site)`（允许此处归零触发级联析构，此时 `KB` 与 `activeGuards` 已彻底干净）。 |
| **`gcWriteCheck`** | `(host: GcHost, ref: GcRefV, site: string): GcObj` | ① `obj = gcCheckAlive(ref, site)`；② **快路径**：`if ((obj.flags & JN_GC_FLAG_ACCESSED) === 0) return obj;`；③ 慢路径查 `accessTable.get(obj)`（缺失 → `host.assertion(...)`），抛 `Fault("RUNTIME_BORROW_VIOLATION", "... 同时报告 entry.lastSite 与 site ...")`（`E-1` 永不消除）。 |
| **`gcOverwriteInPlace`**（更新） | `(host: GcHost, ref: GcRefV, newVal: Value, site: string): void` | 在写入前调 `gcWriteCheck(host, ref, site)`；**若 `gcWriteCheck` 失败抛出 `RUNTIME_BORROW_VIOLATION`，调用方须保证新值（如右值临时）已同步释放**，或经 `jrt.gcAssignWrite` 封装原子回滚；通过后保持 `obj` 身份/`rc`/弱表项不变，先写新值再 `dropValue` 旧值。 |
| **`gcPlaceLoc`**（退役 `T16`） | `(ref: GcRefV, site: string, hostRoot?: Cell \| null): Loc` | 删除 `// TEMP(T16)` 注释；作为由 `gen.ts` 在锚定 `O` 后产生 `Loc(obj.cell, ...)` 的纯存活位置构造器。 |
| **`endGcDomain`** / **`closeGcDomain`**（更新） | 见 §3.1 | `endGcDomain` 先快照 `leakedGuards` 与 `residualAccessCount`，再排空 `pendingFree`、查 `residual`（`TEMP(T17)`）、调 `closeGcDomain`；`closeGcDomain` 清空 `activeGuards`、`accessTable` 并清除残留对象的 `JN_GC_FLAG_ACCESSED` 位。 |

**`jrt.ts` 薄接线清单**（不新增直接写存储语句，满足 `FC-16` `writeGate` 源码扫描）：
- `gcRefVal(v: Value, site: string): GcRefV`：解出 `GcRefV` 并 `gcCheckAlive`（非 `GcRefV` 抛 `TypeConfusion`）；
- `gcPlaceLoc(v: Value, site: string): Loc`：由已锚定 `GcRefV` 产出 `Loc(obj.cell, [])`；
- `gcEnterGuard(v: Value, mode: GcGuardMode, site: string): GcGuardV`；
- `gcExitGuard(g: GcGuardV, site: string): void`；
- `gcWriteCheck(v: Value, site: string): void`；
- `gcAssignWrite(gcRef: Value, loc: Loc, rhsTmp: Loc, erased: boolean, site: string): void`：先 `gcWriteCheck(gcRef, site)`（若抛 `Fault`，同步 `this.dropTempCell(rhsTmp, site)` 回滚第 ① 步临时 `retain`，零幽灵计数！），再从 `rhsTmp` `take` 新值并调用 `erased ? lwrite : lwriteDyn`；
- `gcAssignInPlace(gcRef: Value, rhsTmp: Loc, site: string): void`：同上原子回滚，随后调用 `gcOverwriteInPlace`；
- `gcIndexSet(gcRef: Value, containerLoc: Loc, idx: Value, rhsTmp: Loc, unchk: boolean, site: string): void`：若目标命中自定义 `@operator("[]=")`，在 `gcEnterGuard(gcRef, "Write", site)` 保护下执行并 `try/finally` 释放；否则先 `gcWriteCheck(gcRef, site)`（失败回滚 `rhsTmp`）再 `indexSet`；
- `gcCompoundAssign(gcRef: Value, binOp: string, loc: Loc, rhs0: Value, site: string): void`：按 `core/02 §3.1 #7`——自定义 `@operator` 在 `gcEnterGuard(gcRef, "Read", site)` 保护下算 `__new` 并 `finally` 释放读守卫，随后 `gcWriteCheck(gcRef, site)`（失败同步 `dropValue(__new)`）再 `lwrite`；内建算符先算 `nextVal` 再 `gcWriteCheck(gcRef, site)` 再 `lwrite`；
- `isUniqueAt(place: Loc, site: string): boolean`：返回 `this.storage(this.lread(place, site)) === "unique"`（供 `§8.4` `for` 脱糖与模式借用绑定共用单一真值源）；
- `stackFn(fn: (...args: Value[]) => Value, env: Cell[]): HfnV`：仅当栈闭包有经 `gc` 路径的借用捕获守卫时包装为 `{ k: "hfn", fn, env }`；`copy` 对带 `gc_guard` 环境的 `hfn` 返回剥离环境后的纯函数 `v.fn`（仿 `D304`，防浅拷导致内层提前释放外层守卫）；
- `dropValue` 增加 `case "gc_guard": gcExitGuard(this.gcHost, v, site); return;`；
- `storage` 增加 `case "gc_guard": return "unique";`；
- `copy` 增加 `case "gc_guard": this.assertion("隐式 gc 守卫不可复制")`。

### 3.3 守卫释放挂接方式（单一 RAII 机制，保证全出口恰好一次 + 严守 LIFO）

本单**不另起第二套释放表**，全部守卫只走 `jrt` 既有 RAII `dropValue` 通道：

| 守卫归属 | 承载槽位 | 正常结束 | `return` / `raise` / `?` | `break` / `continue`（含标号） | 故障展开（`Fault`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **调用级守卫**（方法接收者、只读实参、`mut` 实参、直接作实参的临时闭包） | `rt.tmp(guard)` 登记进 `guardVars` | `wrapCallWithGuards` `finally` 调用 `rt.dropTempCells(guardVars)`（逆序立即释放，早于外层赋值写检查点） | 若失败在实参求值期（`?`）：`rt.unwindTo(d0)` → `rt.exit` → `rt.tend` 逆序析构；若在被调方内正常/错误返回：被调方返回后走 `finally` 释放 | 同左（若实参含发散 `?? break` 经 `rt.unwindTo(lp)` → `rt.tend` 逆序释放） | 被调方内抛 `Fault` 时 JS `finally` 逆序释放；外层 `runOneInner` `catch` 调 `rt.closeGcDomain()` 关闭域 |
| **作用域级守卫**（`match` / `if is` / `while is` 臂、`if` / `while` 可空窄化、`for` `UniqueMove` 单轮迭代） | 分支 / 迭代作用域内 `rt.decl("<gc guard>", guard, true, st)` | 块 / 迭代末尾 `rt.exit(st)` 逆序析构 | `rt.unwindTo(d0)` 逐层 `rt.exit(st)` 逆序析构 | `rt.unwindTo(lp.outer / lp.inner)` 逐层 `rt.exit(st)` 逆序析构 | `runOneInner` `catch` 调 `rt.closeGcDomain()` 关闭域 |
| **`guard` 语句守卫**（`guard *g is ...`、`guard g.opt != null else`） | 外围当前作用域 `rt.decl("<gc guard>", guard, true, st)` | 外围块末尾 `rt.exit(st)` 逆序析构 | `rt.unwindTo(d0)` 逆序析构 | `rt.unwindTo(lp.outer / lp.inner)` 逆序析构 | `runOneInner` `catch` 调 `rt.closeGcDomain()` 关闭域 |
| **栈闭包借用捕获守卫**（`fn[x = g.f]` / `fn[mut x = g.f]`） | `rt.stackFn(fjs, envCells)` 挂入 `HfnV.env`（构造中途先放 `rt.tmp` 防 `?` 泄漏，构造完 `take` 进 `envCell`） | 绑定于 `val cb` 时随 `cb` 所在作用域 `rt.exit` 逆序释放；直接作调用实参时并入 `guardVars` 在调用 `finally` 逆序释放；其他临时闭包随 `rt.tend` 释放 | `rt.unwindTo(d0)` 析构 `cb` 或语句临时 | `rt.unwindTo(lp)` 析构 `cb` 或语句临时 | 调用实参闭包走 `finally`，其余由 `closeGcDomain()` 关闭域 |

**为什么严格 LIFO 恒成立**：
1. 嵌套作用域/块按 `scopes` 栈后进先出；
2. 同一调用中 `guardVars` 按左到右收集（含直接传入的临时 `ClosureExpr`），`dropTempCells` 严格按 `i = length - 1 .. 0` 逆序释放；
3. `if a.opt != null && b { then } else { els }` 中采用 `let $hit = false;` 退出左侧守卫作用域后再进入 `if (!$hit) { els }`，避免 `els` 在左侧守卫未退时运行；
4. `gcExitGuard` 强断言 `activeGuards[activeGuards.length - 1] === guard`，任何乱序释放立即失败关闭。

### 3.4 必做防线清单（对照 `formal/tla/README.md` `GC-D5`～`GC-D10` + AST 消费点 Fail-Closed `FC-1`～`FC-12`）

#### A. 形式化必做防线（`GC-D5` 本单部分～`GC-D10`）

| 编号 | 必做防线要求 | 本单落地位置（规划） |
| :-: | :--- | :--- |
| **`GC-D5`**（本单部分） | 覆写强 `gc` 字段严格按“① `retain` 新值 → ①′ 左值宿主 `KB` 写检查点（失败则同步回滚第 ① 步临时 `retain`）→ ② 写入 → ③ `release` 旧值”；`*g = rhs` 先查 `KB` 再原位覆写保身份 | `gen.ts` `assign`（先 `gv` 进 `rt.tmp`）+ `jrt.ts` `gcAssignWrite` / `gcAssignInPlace`（失败 `dropTempCell` 回滚）+ `gc_rt.ts` `gcWriteCheck` / `gcOverwriteInPlace` |
| **`GC-D6`** | 引理 W 按类型统一推出末个 `gc` 对象 O，v0.2 一律执行 `KA` 保活（`W2-2`，不做 `E-2`/`E-3` 静态消除），借用位置直接锚定在 `O.cell` | `gen.ts` `peelLastGcEdge` / `emitGcPlaceAnchor`（复用 `verify/gc/gc_typing.ts` `isStrongGc` / `isGcWeak`）+ `gc_rt.ts` `gcEnterGuard`（`hasKa = true`） |
| **`GC-D7`** | `KA` 先于 `KB` 获取（`KA` 溢出报 `REFCOUNT_OVERFLOW` 且不动 `KB`）；`KB` 冲突或读满报 `RUNTIME_BORROW_VIOLATION` / `BORROW_COUNT_OVERFLOW` 并立即回滚 `KA`；全出口 LIFO 逆序释放（先注销 `KB`，再释放 `KA`） | `gc_rt.ts` `gcEnterGuard` / `gcExitGuard` + `jrt.ts` `dropValue` / `dropTempCells` / `exit` / `unwindTo` |
| **`GC-D8`** | 全写路径 `KB` 写检查点封闭集（字段覆写、内联/数组/容器/独占 `heap` 子位置写、`*g = rhs`、`*g op= rhs`、`take()`、进入 `mut` 借用）在破坏前检查（`E-1` 永不消除）；持写守卫自身写入（`self.x = ...` / `mut` 形参写）不经 `gc` 路径不自冲突 | `gen.ts` `assign` / `call` / `arg` + `jrt.ts` `gcWriteCheck` / `gcAssignWrite` / `gcAssignInPlace` / `gcIndexSet` / `gcCompoundAssign` + `gc_rt.ts` `gcWriteCheck` / `gcOverwriteInPlace` |
| **`GC-D9`** | 经 `gc` 路径可空窄化（`if g.opt != null`、`if g.opt == null {} else {}`、`guard g.opt != null else`、`while g.opt != null`、含 `!` / `&&`）在末个 `gc` 对象 O 上登记 `KA + KB(Read)`，阻断别名写空与上游断边销毁，退出按 LIFO 释放 | `gen.ts` `condP` / `guardStmt` / `whileStmt` / `seqCond` + `gc_rt.ts` `gcEnterGuard` / `gcExitGuard` |
| **`GC-D10`** | 20 条冻结轨迹全部回放（0 跳过）；实施自检做含 M1 撤回 `KA`、M2 撤回 `KB` 在内的 7 刀独立撤回变异 | `compiler/tests/runtime/jrt_tests.ts`（`E18`）+ `compiler/tests/runtime/exec_tests.ts`（`E20`） |

#### B. 按 AST 消费点系统清点的 Fail-Closed 防线清单（`FC-1`～`FC-12`）

- **FC-1（`gc_rt.ts` 标志位与侧表一致性）**：`gcWriteCheck` 看到 `JN_GC_FLAG_ACCESSED` 置位但 `accessTable.get(obj)` 缺失时，抛 `host.assertion`（禁止静默放行）；`gcExitGuard` 看到侧表条目缺失或 `Read` 计数 `<= 0` 或 `Write` 标志未置位时，抛 `host.assertion`。
- **FC-2（LIFO 与防双重释放）**：`gcExitGuard` 遇到 `guard.released === true` 抛 `Violation("DOUBLE_DROP")`；遇到 `guard !== activeGuards[activeGuards.length - 1]` 抛 `host.assertion`；遇到已关闭域抛 `Violation("UAF")`。
- **FC-3（`gc_guard` 不可复制/不可泄漏至用户值）**：`jrt.copy` 遇 `gc_guard` 抛 `assertion`；`jrt.storage` 归 `"unique"`；`jrt.deref` / `jrt.val` 绝不把 `gc_guard` 当用户 `GuardV` 解包。
- **FC-4（`KA` 溢出与 `KB` 失败原子回滚）**：`gcEnterGuard` 先 `gcRetain` 后 `KB`；`KB` 遇读写冲突报 `Fault("RUNTIME_BORROW_VIOLATION")`、遇 `reads >= kbReadMax` 报 `Fault("BORROW_COUNT_OVERFLOW")`，两者均同步回滚 `obj.rc -= 1` 且不压入 `activeGuards`、不改 `accessTable`。
- **FC-5（`AssignStmt` 含 `=` / `op=` / 下标写 / `*g = rhs`）**：所有 `LValue` 均经统一 `peelLastGcEdgeInLValue` 检测；`=` 路径一律先 `gv(rhs)` 存临时槽（触发右值 `retain`），`KB` 检查失败时同步 `dropTempCell` 回滚；禁止漏掉 `*g = rhs`、`*g op= rhs`、`g.f.x = v`、`g[i] = v`、`g.items[i] = v`、`g.opt.x = v`（窄化后）。
- **FC-6（`CallExpr` 全部 6 条调用路径）**：自由函数（`emitGenericFnCall`）、实例方法（具体 / `gc dyn` / 泛型 `emitGenericMethodCall` / `callBound` / `callForType` / `callHandle`）、关联函数（`callStatic` / `callBoundStatic` / `tsStaticCands`）、函数值/闭包（`callFn`）、`std.mem.{swap,replace,take}`、管道（已去糖至 `CallExpr`），全部接入 `guardVars` + `try/finally` 释放；实参全部求值完成后在调用入口统一获取该调用的接收者与实参守卫，杜绝 `g.items.push(g.items.len())` 误冲突，同时准确拦截 `g1.items.extend_from(g2.items)` 与 `f(mut *g1, *g2)`。
- **FC-7（方法 `self` 模态单一真值源）**：`resolveMethodSelfMode` 按顺序查：① `TypeNullable` 的 `.take()` → `"Write"`；② `BASE_BUILTIN_INDEX`（`builtinHostKeyAndArgs` + `lookupBuiltinMethod`）；③ `this.methods`（按 `implId` 或唯一候选）；④ `TraitDecl`（服务 `gc dyn Trait` 与泛型形参约束）；⑤ 若在 `--unchecked` 下仍推不出，交由 `jrt.gcEnterMethodGuard` 按运行期 `MethodDef.self` 判定，找不到方法按既有 `TypeConfusion` 失败关闭，绝不静默降级为不挂守卫。
- **FC-8（`MatchExpr` / `IsTestExpr` / `GuardStmt` / `WhileStmt(is)` / `ValStmt` 解构）**：全部模式入口统一调用 `emitGcPatGuardIfBorrowed`，当目标经 `gc` 路径且至少有一个非 `own` 绑定满足 `rt.isUniqueAt(place)` 时登记 `KA + KB(Read)`；复制绑定（`TrivialCopy`/`SharedValue`/`gc dyn` 向下转型 `b`）与消费绑定不登记。
- **FC-9（可空窄化全控制流形态）**：`if`、`guard`、`while` 中的 `p != null`、`null != p`、`p == null`、`null == p`、`!c`、`&&` 链，当 `p` 的静态类型为 `TypeNullable`（排除 `gc(weak) T`）且 `peelLastGcEdge(p) !== null` 时，在非空侧分支作用域入口登记 `KA + KB(Read)`；`&&` 链假侧在左侧守卫退出后执行 `els`。
- **FC-10（栈闭包借用捕获）**：`fn[x = g.f]`（`Read`）与 `fn[mut x = g.f]`（`Write`）在捕获求值时锚定 `O` 并把守卫包装进 `HfnV.env`（构造中途先挂 `rt.tmp` 防中途 `?` 泄漏）；作为直接调用实参时并入 `guardVars` 保严格 LIFO；`copy` 复制 `HfnV` 剥离 `env` 防重复或提前释放。
- **FC-11（`ForStmt` §8.4 `UniqueMove` 读登记）**：经 `gc` 路径的线性容器遍历（含 `.iterate()` / `.enumerate()` 与元组模式），每轮迭代内以 `rt.isUniqueAt(elemPlace)` 判定，为真则在当轮 `rt.enter()` 作用域内登记 `KA + KB(Read)`，轮末/`continue`/`break`/`return`/`?` 自动释放；复制型元素（`i64`、`String`、`gc U`、`char`）不登记。
- **FC-12（域结束强制断言与架构导入守卫）**：`runOneInner` 正常出口若 `leakedGuards.length > 0 || residualAccessCount > 0` 一律判 `TestOutcome.kind = "fail"` 并打印残留守卫详情；`jrt_tests.ts` 导入守卫维持 `gc_rt.ts` 零 `verify/`/`sema/`/`backend/` 依赖与零模块级可变状态（`E37`）。

---

## 4. O 定位算法（引理 W）与路径样例

### 4.1 统一类型驱动算法（单一真值源）

核心谓词复用 `verify/gc/gc_typing.ts` 导出的 **`isStrongGc`** / **`isGcWeak`**，绝不按语法形状手写判断。定义辅助：

- `asStrongGcForProjection(ty: TypeExpr | null): GcRefType | null`：先 `r = this.resolveType(ty)`；若 `isStrongGc(r)` 返回 `r`；若 `r.kind === "TypeNullable"` 且 `isStrongGc(this.resolveType(r.inner))`（对应窄化后的 `gc? T` 在 `LValue` 或 `--unchecked` 下走 `.field` / `[i]` / `*` 投影），返回内层强 `gc` 类型；其余（含 `isGcWeak`）返回 `null`。

**算法 1：`peelLastGcEdge(e: Expr)`（用于一般借用位置表达式）**
从叶向根沿投影链回溯，收集所有权后缀 `suffix`：
1. 若 `e` 是 `FieldExpr(target, name)` 且 `this.staticPath(e) === null`：
   - 查 `asStrongGcForProjection(this.resolveExprType(target))`；
   - **命中** → 立即返回 `{ gcExpr: target, gcTy, suffix: [field(name), ...suffix] }`（即最后一条共享边！）；
   - 未命中 → 把 `field(name)` 压到后缀前端，令 `e = target` 继续。
2. 若 `e` 是 `IndexExpr(target, index)` 且 `!this.isRangeExpr(index)`：
   - 查 `asStrongGcForProjection(this.resolveExprType(target))`；
   - **命中** → 返回 `{ gcExpr: target, gcTy, suffix: [index(index), ...suffix] }`；
   - 未命中 → 把 `index(index)` 压到后缀前端，令 `e = target` 继续。
3. 若 `e` 是 `UnaryExpr("*", operand)`：
   - 查 `asStrongGcForProjection(this.resolveExprType(operand))`；
   - **命中** → 返回 `{ gcExpr: operand, gcTy, suffix: [...suffix] }`（`*` 即解引该 `gc` 边本身，无多余后缀）；
   - 未命中 → 把 `deref` 压到后缀前端，令 `e = operand` 继续。
4. 其余表达式（`IdentExpr`、`SelfExpr`、`CallExpr`、`ConstructExpr` 等）：停止，返回 `null`（路径未穿过任何强 `gc` 共享边）。

**算法 2：方法接收者 `c.target.name(...)` 的 O 定位**
1. 若 `c.name === "take"` 且 `this.resolveType(this.resolveExprType(c.target))?.kind === "TypeNullable"`：
   - `T?.take()` 改写可空槽本身，不脱壳 `c.target` → 直接调 `peelLastGcEdge(c.target)`，模式固定 `"Write"`。
2. 否则，设 `rt = this.resolveType(this.resolveExprType(c.target))`；若 `isStrongGc(rt)`（或窄化后 `rt.kind === "TypeNullable" && isStrongGc(inner)`）：
   - 若 `isGcRefBuiltinMethod(c.name)`（`weak` / `clone` / `eq` / `hash`）：不脱壳对象，接收者是引用槽本身 → 调 `peelLastGcEdge(c.target)`（栈局部 `g.weak()` 得 `null`；`owner.child.weak()` 得 `O = owner`、`Read`）。
   - 否则（含 `gc T` 用户/内建方法与 `gc dyn Trait` 虚方法）：发生自动脱壳进入 pointee → **`O = c.target`**，`suffix = []`！
3. 否则（`c.target` 非强 `gc`，如 `g.f.m()`、`(*g).m()`、`g.items.push(...)`）：调 `peelLastGcEdge(c.target)`。

**算法 3：`LValue` 写路径的 O 定位（`peelLastGcEdgeInLValue(t: LValue)`）**
从 `t.base` 出发按索引 `i = 0 .. t.path.length - 1` 正向跟踪 `ty`（与 `lvaluePath` 同步下钻），每步若 `seg.kind !== "PlaceCall"` 且 `asStrongGcForProjection(ty) !== null`，更新 `lastGcIdx = i`；遍历结束若 `lastGcIdx < 0` 返回 `null`，否则 `prefix = t.path.slice(0, lastGcIdx)` 求值出 `O`（`gcRefVal`），`suffix` 为 `t.path.slice(lastGcIdx)`（若 `t.path[lastGcIdx].kind === "deref"` 则从 `lastGcIdx + 1` 起锚定于 `O.cell`）。

**零重复求值与锚定 `O.cell`**：
命中 `{ gcExpr, suffix }` 后，**只求值 `gcExpr` 一次**得 `const $go = rt.gcRefVal(gplace(gcExpr), st)`，随后以 `rt.gcPlaceLoc($go, st)` 为基址沿 `suffix` 构造 `Loc`——既避免副作用子表达式（如 `mk_gc().f.m()`、`arr[idx()].b.c`）重复求值，又确保两跳路径（如 `owner.child.inner.m()`）在 `owner.child = null` 断边后仍直接通过 `child.cell` 访问而不悬垂。

### 4.2 路径样例对照表（10 例）

| # | 源码路径与类型声明 | 场景 | 推出的 O（末个 `gc` 对象） | 锚定位置 / 守卫模式 | 依据 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `g.m()`（`g: gc Node`，`Node.m(self)`） | 单跳只读方法 | `g`（`Node`） | `Node.cell[]` / `Read` | 自动脱壳 `g` 进入 `Node` |
| 2 | `g.mut_m()`（`g: gc Node`，`Node.mut_m(mut self)`） | 单跳可变方法 | `g`（`Node`） | `Node.cell[]` / `Write` | 同上，`mut self` 写登记 |
| 3 | `a.b.c.m()`（`a: gc A`，`A.b: gc B`，`B.c: C` 内联） | 多跳共享 + 内联所有权边 | **`a.b`（`B`）** | `B.cell["c"]` / `Read`（或 `Write`） | 引理 W：最后一条共享边是 `a.b`，`.c` 为所有权边 |
| 4 | `owner.child.m()`（`owner: gc Owner`，`Owner.child: gc Child`） | 两跳 `KA` 保活（`T13` 源码版） | **`owner.child`（`Child`）** | `Child.cell[]` / `Read` | 写 `owner.child = null` 查的是 `Owner`，与 `Child` 上守卫不冲突 |
| 5 | `h.bx.items[i].touch()`（`h: gc H`，`H.bx: heap Box`，`Box.items: Vec<Item>`） | 跨 `gc` + `heap` + `Vec` 所有权边 | **`h`（`H`）** | `H.cell -> box -> items[i]` / `Read` | `heap` 与 `Vec` 均为所有权边，最后共享边是 `h` |
| 6 | `d.show()`（`d: gc dyn Show`） | `gc dyn` 虚调用 | **`d`（底层具体托管对象）** | `d.obj.cell[]` / `Read`（`mut self` 为 `Write`） | `isStrongGc(gc dyn Show)` 为真，非 `GcRef` 内建闭集 |
| 7 | `if opt != null { opt.x = 1 }`（栈局部 `opt: gc? Node`） | 窄化栈局部 + 内部字段写 | 窄化本身 **`null`**；`opt.x = 1` 为 **`opt`（`Node`）** | 窄化无守卫；写入过 `Node` 写检查点 | 窄化栈局部不跨 `gc` 边；分支内 `.x` 跨窄化后的 `gc Node` 边 |
| 8 | `if owner.child.opt != null { ... }`（`owner: gc Owner`，`Owner.child: gc Child`，`Child.opt: i64?`） | 两跳经 `gc` 路径可空窄化（`T20`） | **`owner.child`（`Child`）** | `Read` 守卫在 `Child` 上 | `.opt` 归 `Child`，写 `owner.child = null` 放行、写 `child2.opt = null` 报 `RUNTIME_BORROW_VIOLATION` |
| 9 | `g.slot.take()`（`g: gc Holder`，`Holder.slot: heap? Child` 或 `gc? Child`） | `T?.take()` 写检查点 | **`g`（`Holder`）** | `Holder.cell["slot"]` / `Write` | `take()` 改写 `Holder.slot` 槽本身，不脱壳 `slot` |
| 10 | `foo(g)` / `g.weak()`（栈局部 `g: gc Node`，`fn foo(x: gc Node)`） | 传 `gc` 引用本身 / `GcRef` 内建闭集 | **`null`**（无守卫） | 无 | 借用的是栈槽 `g`，未进入托管对象内部 |

---

## 5. 织入点对照表与 §3 末段边界核对

### 5.1 七类借用（交接单 §3）→ `gen.ts` 织入点

| # | 借用类别 | `gen.ts` 织入位置 | 守卫模式与作用域 |
| :-: | :--- | :--- | :--- |
| 1 | 方法接收者（`g.m()`、`g.mut_m()`、`g.f.m()`、`gc dyn` 虚调用、自定义 `@operator`） | `call`（`:4368-4480`，含 `emitGenericMethodCall`、`callBound`、`callForType`、`callHandle`、`call`）；二元/一元自定义算符 `binary` / `gpPlain(UnaryExpr)` | `resolveMethodSelfMode` → `Read`/`Write`；在所有实参求值完毕后的**调用入口**获取，`wrapCallWithGuards` `finally` 逆序释放 |
| 2 | 默认只读传参（`foo(*g)`、`foo(g.f)`） | `arg`（`:4578-4657`，`a.mode === null`），由全部 6 条调用路径统一进入（含 `emitGenericFnCall`、`callStatic`、`callBoundStatic`、`tsStaticCands`、`callFn`、`mem.*`） | `peelLastGcEdge(a.value)` 命中 → `Read`；在调用入口获取，`finally` 逆序释放 |
| 3 | `mut` 传参（`bar(mut *g)`、`bar(mut g.f)`、`mem.swap(mut g.a, ...)`） | `arg`（`:4629-4656`，`a.mode === "mut"`）及 `call` 的 `mem.swap`/`replace`/`take` 分支（`:4228-4250`） | `peelLastGcEdge(a.value)` 命中 → `Write`；在调用入口获取，`finally` 逆序释放 |
| 4 | 模式借用绑定（`match *g`、`if *g is`、`guard *g is`、`while *g is`、`val P = *g`） | `matchExpr`（`:3070`）、`condP`（`:3013`）、`guardStmt`（`:2778`）、`whileStmt`（`:2518`）、`seqCond`（`:2844`）、`ValStmt` 解构（`:2135`） | `peelLastGcEdge(target)` 命中且至少一个非 `own` 绑定 `rt.isUniqueAt` 为真 → 在绑定所在作用域 `rt.decl` 登记 `Read`（复制绑定、消费绑定与 `gc dyn` 下转型不登记） |
| 5 | 经 `gc` 路径的可空窄化（`if g.opt != null`、`if g.opt == null {} else {}`、`guard g.opt != null else`、`while g.opt != null`、含 `!`/`&&`） | `condP`（`:2999-3044`）、`guardStmt`（`:2775-2796`）、`whileStmt`（`:2509-2560`）、`seqCond`（`:2840-2866`） | 目标类型为 `TypeNullable`（排除 `gc(weak)`）且 `peelLastGcEdge(p)` 命中 → 在非空侧分支/外围作用域 `rt.decl` 登记 `Read`；`&&` 链先退出左侧守卫再走 `else` |
| 6 | 栈闭包借用捕获（`fn[x = g.f]`、`fn[mut x = g.f]`） | `closure`（`:1877-1903`，`!boxed` 且 `c.init !== null` 且 `c.mode !== "copy"`） | `peelLastGcEdge(c.init)` 命中 → `c.mode === "mut" ? "Write" : "Read"`；挂入 `rt.stackFn(fjs, envCells)`，直接作实参时并入 `guardVars` |
| 7 | `for` 借用遍历（§8.4 `UniqueMove` 元素） | `forStmt`（`:2683-2721`，替换 `isGcPathExpr` 与删除 `// TEMP(T16)`） | `peelLastGcEdge`（含顶层 `isStrongGc`）命中且当轮 `rt.isUniqueAt(elemPlace)` 为真 → 在当轮 `rt.enter()` 作用域 `rt.decl` 登记 `Read`；复制型元素（`i64`/`String`/`gc U`/`char`）不登记 |

### 5.2 五类写检查点（交接单 §4）→ `gen.ts` / `jrt.ts` 织入点

| # | 写检查点类别 | 织入位置 | 协议细节 |
| :-: | :--- | :--- | :--- |
| 1 | 覆写 O 的字段（含强 `gc` 字段、写 `null`） | `gen.ts` `assign`（`op === "="`）→ `jrt.gcAssignWrite` | 先 `gv(rhs)` 存临时槽（触发右值 `retain`）→ `gcWriteCheck(O)`（失败同步回滚临时槽）→ 写入 → 释放旧值（`GC-D5`） |
| 2 | 经 O 写入内联字段、定长数组、容器元素、独占 `heap` 子位置（`g[i] = v`、`g.f.x = v`、`g.items[i] = v`、`g.f op= v`） | `gen.ts` `assign`（`index` → `jrt.gcIndexSet`；字段 → `jrt.gcAssignWrite`；`op=` → `jrt.gcCompoundAssign`） | 沿 `LValue` 找 `lastGcIdx` 得 O；`op=` 遵循 `core/02 §3.1 #7` 先读守卫算新值（自定义算符）→ 释读守卫 → 写检查点 → 写 |
| 3 | `*g = rhs` / `*g op= rhs` 原位整值覆写 | `gen.ts` `assign`（`lastGcIdx` 为 `deref` 且末尾）→ `jrt.gcAssignInPlace` / `jrt.gcCompoundAssign` | `gcOverwriteInPlace` 内置 `gcWriteCheck(O)`，失败回滚右值临时，成功保身份/`rc`/弱项 |
| 4 | `take()`（`g.slot.take()`、`mem.take(mut g.slot)`） | 方法形式走 `call`（`T?.take()` → `Write` 守卫于 O）；`mem.take` 走 `arg(mut)`（`Write` 守卫于 O） | 在置空并返回旧值前查 `KB` 独占 |
| 5 | 进入 `mut` 借用（`mut self` 方法、`mut` 传参、`fn[mut x = g.f]`） | 同 §5.1 第 1、3、6 类 | `gcEnterGuard(O, "Write")` 本身即独占检查 + 登记 |

- **持写守卫自身写入不冲突**：`mut self` 方法内 `self.x = ...` 与 `mut` 形参 `n.x = ...` 的静态类型均非 `gc`，`peelLastGcEdgeInLValue` 返回 `null`，不发 `gcWriteCheck`；只有经 `gc` 引用（别名、闭包捕获的 `gc` 引用）的写入才过检查点。
- **普通读出不加检查**：`val x = g.n`、`val s = g.title`、`val a = *g`、`g.x + 1` 仅按值读取，不进入 §5.1 / §5.2。

### 5.3 交接单 §3 末段边界读法核对结论

- **结论：完全认同起草方的边界读法，规范存在唯一明确答案，无须触发 `NEED_HUMAN`。**
- **规范与代码实证**：
  1. `next/03 §8.6` 第 1 条明文：“O 是借用路径上**最后一条共享边**进入的对象，即直接包含被借位置的那个 `gc` 对象”。
  2. 传栈局部 `foo(g)`（`g: gc T`、`foo(x: gc T)`）与窄化栈局部 `if p != null { ... }`（`p: gc? T`）的被借位置均是栈帧局部槽本身，路径上**未穿过任何 `gc` 共享边**（由静态借用检查器冻结该栈局部防重绑/置空）。
  3. 现行语料正例 `compiler/tests/spec_corpus/E0106/E0106-P19.jn:24-26` 明文包含 `if opt != null { opt.x = 4 }`：若在栈局部 `opt: gc? Node` 窄化时对 pointee `Node` 挂 `KB(Read)`，则分支内合法穿透写 `opt.x = 4` 将立即触发 `RUNTIME_BORROW_VIOLATION` 自冲突，直接推翻现行正例。
  4. `S2.4-1` 任务日志 §4.2 第 5 类顺手把 `if p != null { p.x = 1 }` 列为窄化守卫写法，系该日志起草时的表述疏漏；已列入“请验收线确认项”与“需留意事项（告知）”。

---

## 6. 轨迹回放设计（20 / 20 全执行，0 跳过）

1. **`smallWorld` 配置读取**：直接从 `formal/vectors/gc_rc_guard_traces.json` 读出 `rcMax`（4）、`genMax`（2）、`kbReadMax`（2），传给 `new Runtime(100_000, { gcRcMax, gcGenMax, gcKbReadMax })`。
2. **`maxGuards` 处理**：`smallWorld.maxGuards`（2）是 TLA+ 有限状态模型边界参数，**不是运行期上限**，`gc_rt.ts` / `RuntimeOptions` 不设守卫深度上限；回放每步断言 `snap.activeGuardCount === st.expectObserve.activeGuardCount`（且验证其 `<= vec.smallWorld.maxGuards`）。
3. **动作到原语映射**：
   - `EnterGuardFromSlot(slot, mode)` → `rt.gcEnterGuard(strongSlots.get(slot)!, mode === "Write" ? "Write" : "Read", site)`，成功压入 `guardStack` 返回 `{ guardDepth: guardStack.length }`；
   - `EnterGuardViaChild(ownerSlot, mode)` → 取 `owner.obj.cell.value.f.child` 调 `rt.gcEnterGuard(child, mode === "Write" ? "Write" : "Read", site)`（`mode === "Narrow"` 映射为 `"Read"`），成功压入 `guardStack` 返回 `{ guardDepth }`；
   - `ExitGuard()` → `guardStack.pop()!` 调 `rt.gcExitGuard(g, site)`，返回 `{ guardDepth: guardStack.length }`；
   - `OverwriteChild(ownerSlot, srcSlot)` → 按 `GC-D5`：① `dup = rt.gcRetain(src, site)` → ①′ `try { rt.gcWriteCheck(owner, site); } catch (e) { rt.gcRelease(dup, site); throw e; }` → ②③ 写入 `rec.f.child = dup` 并 `dropValue(oldChild)`；
   - `OverwriteChildNull(ownerSlot)` → `rt.gcWriteCheck(owner, site)` 后置 `rec.f.child = null` 并 `dropValue(oldChild)`；
   - `WriteInPlace(ownerSlot, newVal)` → 调 `rt.gcOverwriteInPlace(owner, nextRec, site)`（内含 `gcWriteCheck`）；
   - `WriteThroughMutGuard(guardIdx, newVal)` → 取 `g = guardStack[guardIdx - 1]!`（断言 `g.mode === "Write" && !g.released`），直接改写 `g.obj.cell.value`（不经过 `gcWriteCheck`），返回 `{ newVal }`；
   - 故障步统一 `try/catch`：当 `st.expectOutcome !== "OK"` 时断言捕获 `Fault` 且 `err.fault === st.expectOutcome`，随后继续比对 `expectReturn` 与全部 `expectObserve` 字段（含 `activeGuardCount`）。
4. **每条轨迹收尾**：LIFO 弹出并释放残余 `guardStack` → 拆掉存活槽中可能残留的自环 `child`（`T05`/`T06`/`T07`/`T14`）→ 释放全部强槽 → `rt.endGcDomain()` 断言 `leakedGuards.length === 0 && residualAccessCount === 0 && residual.length === 0` 且 `rt.leaks()` 为空，反向验证故障回滚零幽灵计数。

---

## 7. 影响面预测（`impact-predict`）

### 7.1 静态诊断影响预测

本单不修改 `verify/`、`frontend/`、`resolve/`、`sema/` 任何静态规则，且 `next/08` 仅按用户已定补一句运行期故障表措辞（同步 `diag-sync` 生成 `registry.gen.ts`），因此全仓静态 `jenny check` 诊断零变化，`library/` 与 `benchmarks/` 零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

### 7.2 既有 `gc` 正例运行期逐项核对

1. **`S2.4-1` / `S2.4-3` 规范语料全部 `gc` 正例**（`E0106-P19/P21/P22/P23`、`E0205-P4`、`E0208-P2/P3/P4`、`E0215-P1/P2/P4`、`E0307-P1`、`E0335-P2/P3`、`E0339-P50`、`E0345-P105`、`E0515-P42/P44/P45/P46`、`E0520-P2`、`W0308-P4`）：逐条代码审查确认无任何借用期间别名写入冲突；`E0106-P19.jn:24` `if opt != null { opt.x = 4 }` 因 `opt` 是栈局部不织窄化守卫，继续通过。**预期 0 条既有正例转故障**。
2. **`exec_tests.ts` 既有 `S2.4-3` 用例**：
   - `gc_overwrite_weak_c15.jn`、`gc_fn_and_dyn.jn`、`gc_for_desugar.jn`（均为复制型 `for` 元素：`i64`、`gc Node`、`char`，不挂 `KB`）→ **全部保持通过**；
   - `t16_window1a_alias_clear.jn` 与 `t16_window1b_for_unique_clear.jn`（`T16` 锁定探针）→ 按交接单 §8 改为断言 `kind === "fault"` 且 `fault === "RUNTIME_BORROW_VIOLATION"`。
3. **35 号 `A16-P1` / `A16-N1`**：
   - `A16-P1`：`root.children.push(own child)`（`KB(Write)` 调用后即释）与 `root.children.len()`（`KB(Read)` 调用后即释）无别名冲突，出口两对象仍各析构 1 次 → **保持通过**；
   - `A16-N1`：`keep.push(n.clone())` 无 `gc` 守卫 → **保持通过**（`REFCOUNT_OVERFLOW` 且 `rc === 8`）。

---

## 8. 实施分批、用例矩阵、撤回变异与批次 Fuzz 规划

1. **实施批次**：
   - **批 1（先红）**：先落地 20 条轨迹回放（跑红 `S2.5` 10 条）、`T16` 两条探针切 `RUNTIME_BORROW_VIOLATION` 跑红、7 类借用 + 5 类写检查点 + 两跳 `KA` 保活 + 窄化后写同对象其他字段 + `BORROW_COUNT_OVERFLOW`（注入 `gcKbReadMax`）+ 域结束残留守卫断言，记录先红数字；
   - **批 2（运行时本体与接线）**：实现 `gc_rt.ts` 侧表/守卫栈/原语、`jrt.ts` 薄接线、`run.ts` 域结束断言、删除 `gc_rt.ts` `// TEMP(T16)`，验证 `jrt_tests` 20 条轨迹全绿；
   - **批 3（生成器织入与退役 `T16`）**：实现 `gen.ts` `peelLastGcEdge` / `emitGcPlaceAnchor` / `resolveMethodSelfMode` 与 7 类借用 + 5 类写检查点织入，删除 `gen.ts` `// TEMP(T16)`；改 `next/08` line 233 并跑 `diag-sync`；更新台账 `T16` 退役与 `regression_catalog.md`；
   - **批 4（G4 提交态自检与 7 刀撤回变异）**：在 `/tmp` 导出副本逐刀执行交接单完成标准 §3 全部 **7 刀独立撤回变异**（M1 撤回 `KA`、M2 撤回 `KB`、M3 撤回 `KB` 失败回滚 `KA`、M4 撤回 `*g = rhs` 写检查点、M5 撤回可空窄化守卫、M6 撤回 `UniqueMove` `for` 读登记、M7 撤回 `break`/`?` 非正常出口守卫释放），全数变红后跑全量门禁与批次 fuzz。
2. **批次 Fuzz 种子规划**：
   - 经检 `docs/tests/fuzz_seeds.json` 不含 `343377000`，且批次表 `docs/orchestrator/batches/B-20261128-s2-5-gc-ka-kb-guards/fuzz_seeds.json` 尚未建立；
   - 实施阶段拟取本批次号段 `[343377000, 343378000)` 首号 **`343377000`** 跑 `node tools/fuzz.ts --n 3000 --seed 343377000 --show 0`，并新建批次 `fuzz_seeds.json` 登记（`phase: "IMPLEMENTING"`），绝不修改全局 `docs/tests/fuzz_seeds.json`。
3. **规模评估**：预计净增核心代码 ~430 行 + 测试 ~400 行，边界清晰、模块解耦，单轮实施可完整收敛，**无需拆单**。

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **交接单 §3 末段边界读法**：按 `next/03 §8.6` 第 1 条引理 W 与现行正例 `E0106-P19.jn:24`（`if opt != null { opt.x = 4 }`），传栈局部 `foo(g)`（`g: gc T`）与窄化栈局部 `if p != null`（`p: gc? T`）均不织守卫，分支内穿透写 `p.x = 1` 照常过写检查点。请核对确认。
2. **默认只读传参 `foo(g.x)` 与调用级守卫激活时机**：经实测 `ownership_checker` 对 `g.set_val(g.x)` 报 `E0106`、对 `g.items.push(g.items.len())` 报 0 诊断（与 `core/02 §2.1` 及 `§4.7` 一致）。本单据此：① 对全部跨 `gc` 路径的默认只读实参统一登记 `KA + KB(Read)`（不做 `TrivialCopy` 标量例外）；② 同一调用的接收者与全部借用实参守卫在全部实参求值完毕后的调用入口统一激活、`finally` 逆序释放，使 `g.items.push(g.items.len())` 通过、同时 `g1.items.extend_from(g2.items)` 与 `f(mut *g1, *g2)` 命中 `RUNTIME_BORROW_VIOLATION`。请核对确认。
3. **守卫载体与严格 LIFO**：`GcGuardV` 采用独立值种类 `{ k: "gc_guard" }`（不混入用户可见的 `GuardV`），复用 `jrt` 既有 `dropValue` / `exit` / `unwindTo` / `tend` / `wrapCallWithGuards`；栈闭包跨 `gc` 借用捕获复用 `HfnV.env`（仅在存在此类捕获时包装，复制时剥离 `env` 仿 `D304`），作为直接调用实参时并入 `guardVars` 确保 `f(*g1, fn[c = g2.x](...))` 等情形亦严守 LIFO。请核对确认。
4. **`for` §8.4 `UniqueMove` 与模式借用绑定判定**：复用 `rt.isUniqueAt(place)`（即 `rt.storage(val) === "unique"`，与 `bindPayload` 同一单一真值源），同时覆盖具体类型、元组解构与泛型函数体内的 `for` / `match` / `is`。请核对确认。
5. **`next/08` 措辞补齐与 `diag-sync`**：按用户 2026-11-28 确认选 A 修改 `next/08:233` 后，因 `registry_sync.ts` 解析第 4 节运行期故障表，同批运行 `diag-sync` 更新 `compiler/src/diagnostics/registry.gen.ts` 以保证四个 `*-check` 零漂移。请核对确认。
6. **`smallWorld.maxGuards` 处理**：仅作轨迹模型边界参数，不在 `gc_rt.ts` 设运行期守卫栈深度上限；回放逐拍断言 `snap.activeGuardCount === st.expectObserve.activeGuardCount`。请核对确认。

---

## 需留意事项（告知）

- **整对象粒度窄化冲突行为**：`if g.opt != null { g.n = 1 }` 按 `core/05 §7` 第 7 行整对象粒度，窄化分支在 `g` 上持 `KB(Read)`，写同一对象其他字段 `g.n = 1` 将触发 `RUNTIME_BORROW_VIOLATION`；实施阶段将补一条反例锁住这一用户可见行为。
- **`S2.4-1` 任务日志 §4.2 笔误厘清**：`S2.4-1` 任务日志 §4.2 第 5 类曾把栈局部 `if p != null { p.x = 1 }` 列为窄化守卫写法，按 `next/03 §8.6` 引理 W 与现行正例 `E0106-P19.jn` 已厘清栈局部窄化不织守卫，只对分支内 `p.x = 1` 走写检查点。
- **`next/08` 改写触发 `registry.gen.ts` 同步**：`registry_sync.ts` 解析 §4 故障表文本，按用户拍板选 A 在 `next/08` 补一句措辞时须同批执行 `diag-sync` 刷新 `compiler/src/diagnostics/registry.gen.ts`。
- **范围边界**：`fuzz.ts` 生成器暂不加 `gc` 算子（交接单“不做什么”）；`T17` 过渡窗口留待 `S2.7` 退役，本单不动。

---

## 流程摩擦

无。
