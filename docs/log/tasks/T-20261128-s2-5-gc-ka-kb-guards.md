# T-20261128-s2-5-gc-ka-kb-guards 任务日志（S2.5 `gc` 隐式守卫 `KA` / `KB` 与 10 条守卫轨迹回放，退役 `T16`）

- **任务 ID：** `T-20261128-s2-5-gc-ka-kb-guards`（批次 `B-20261128-s2-5-gc-ka-kb-guards`）
- **交接单：** [`docs/handoff/T-20261128-s2-5-gc-ka-kb-guards.md`](../../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)
- **工作分支：** `orch/T-20261128-s2-5-gc-ka-kb-guards`
- **基准 `HEAD`：** `a75afd9d`（基于 `origin/develop`，含 `S2.4` 三单收口）
- **当前阶段：** 实施完成（`IMPLEMENTING` —— 🔎 自检通过，待独立验收）
- **实现提交：** `7be2dd26`（`[agy-code] feat(compiler): S2.5 gc 隐式守卫 KA / KB、全写路径检查点、§8.4 UniqueMove for 读登记与 20/20 轨迹回放（退役 T16）`）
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
   - 已有调用级临时守卫清理通道 `guardVars` + `wrapCallWithGuards`（`:4910-4926`，`try { ... } finally { rt.dropTempCells(...); }`）；现行 Arena 先例（`call` `:4374-4410` 与 `arg` `:4590-4644`）即在接收者/实参求值时立即获取守卫入 `guardVars`；
   - `forStmt`（`:2681-2684`）带 `// TEMP(T16)`，通过 `isGcPathExpr(it)`（`:4771-4782`）跳过 `J.iterView`，尚未为 `UniqueMove` 元素登记每轮 `KA + KB(Read)`；
   - `assign`（`:2456-2507`）对 `op === "="` 且非 `erased` 时对右值只调 `this.gp(value)`（未先物化 `rt.use`），若左值为 `gc` 路径须改为先 `gv`（触发右值 `retain`）并挂临时槽，再执行左值 `KB` 写检查点（对齐 `GC-D5` / `T07` / `T18`）；
   - `condP`（`:3007-3009`）的 `&&` 分支把 `els` 传进左侧 `then` 回调内部：当左侧产生窄化守卫或 `is` 借用守卫而右侧为假时，须先退出左侧守卫作用域再执行 `els()`；
   - `OptChainExpr`（`:3253-3259`）：在 `decl_check/synth.ts:146-176`（`settleOptChains`）已按左侧类型完成前置改写——左侧为 `T ! E` 时原地改写为 `FieldExpr(PropagateExpr(x), name)`，左侧为 `T? ! E` 时保持 `OptChainExpr(PropagateExpr(x), name)`，左侧为 `T?` 时保持 `OptChainExpr`（`R5c` 禁止 `?.` 接调用，报 `E0351`）；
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
- **既有含 `gc` 的 `-P` 规范语料检索**：
  - 目录：`compiler/tests/spec_corpus/`（递归全部 `.jn` 与 `.jni`，文件名匹配 `-P\d+`）
  - 正则：`\bgc\b`
  - 实测命中：**33 个 `.jn` 文件 + 2 个配对 `.jni` 文件 = 35 个文件**（逐条清单见 §7.2）。
- **`formal/vectors/gc_rc_guard_traces.json` 动作统计**：
  - 10 条 `S2.5` 轨迹（`T05`～`T07`、`T13`、`T14`、`T16`～`T20`），新增动作 5 种：`EnterGuardFromSlot`、`EnterGuardViaChild`、`ExitGuard`、`OverwriteChildNull`、`WriteThroughMutGuard`；共享动作含故障分支：`Retain`、`WeakUpgrade`、`OverwriteChild`、`WriteInPlace`。

### 2.2 按 `compiler_architecture_guide.md §1` 逐阶段消费方核对

| 流水线阶段 | 涉及模块 | 本单改动 | 平行状态表核查 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁 | `frontend/`、`syntax/` | **不改** | 无 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/` | **不改** | 无（`GroupExpr` 已由 `core/lower.ts` 剥除；`§8.4` 与守卫织入留在 `gen.ts`，因 `core/lower.ts` 在定型前运行拿不到 `TypeExpr`） |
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

/**
 * 守卫阶段（严格对齐 core/02 §2.1 第 2、3 条与 §4.7 借用区间表）：
 * - "Read"    ：只读借用（求值完成即 KA + KB(Read)）；
 * - "Reserve" ：mut 预订（位置形成即 KA + KB 按读登记，冲突规则同 Borrowed，允许后续实参只读访问、拒绝写/升级；
 *               调用入口经 gcUpgradeGuard 升级为独占 "Write"）；
 * - "Write"   ：独占写借用（可直接进入如闭包 mut 捕获，或由 "Reserve" 在调用入口升级）。
 */
export type GcGuardMode = "Read" | "Reserve" | "Write";

export interface GcAccessEntry {
  /** 当前活跃读借用与 mut 预订总数（0..kbReadMax）；与 write 互斥 */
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
  /** 当前阶段："Read" | "Reserve" | "Write"（仅 "Reserve" 可经 gcUpgradeGuard 原地升级为 "Write"） */
  mode: GcGuardMode;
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
3. `activeGuards` 中所有 `g` 满足 `!g.released && g.obj.domain === domain`，且按对象汇总的 `Read + Reserve` 数等于 `entry.reads`、`Write` 数等于 `entry.write ? 1 : 0`。

### 3.2 `gc_rt.ts` 原语清单与签名（及 `jrt.ts` 薄接线）

| 原语（`gc_rt.ts`） | 签名 | 行为与故障 / 回滚顺序 |
| :--- | :--- | :--- |
| **`gcEnterGuard`** | `(host: GcHost, ref: GcRefV, mode: GcGuardMode, site: string): GcGuardV` | ① `obj = gcCheckAlive(ref, site)`；② **先 `KA`**：调用 `gcRetain(ref, site)`（触达 `rcMax` 直接抛 `Fault("REFCOUNT_OVERFLOW")`，此时 `KB` 与 `activeGuards` 均未动）；③ **再 `KB`**：查 `accessTable.get(obj)`：<br>- `mode === "Read" \|\| mode === "Reserve"`（**只读借用与 `mut` 预订均按读登记，冲突规则同 `Borrowed`**）：若 `entry?.write` → **立即同步回滚 `KA`（`obj.rc -= 1`，此时必有 `rc >= 1` 不触发析构）** 并抛 `Fault("RUNTIME_BORROW_VIOLATION")`；若 `(entry?.reads ?? 0) >= domain.kbReadMax` → **同步回滚 `KA`** 并抛 `Fault("BORROW_COUNT_OVERFLOW")`；否则 `reads++`（新建条目时置 `JN_GC_FLAG_ACCESSED`）；<br>- `mode === "Write"`（直接写登记，如闭包 `mut` 捕获、`T?.take()`、轨迹 `EnterGuardFromSlot(Write)`）：若 `entry !== undefined`（已有读、预订或写）→ **同步回滚 `KA`** 并抛 `Fault("RUNTIME_BORROW_VIOLATION")`；否则写入 `{ reads: 0, write: true, lastSite: site }` 并置 `JN_GC_FLAG_ACCESSED`；<br>④ 构造 `GcGuardV { k: "gc_guard", id: domain.nextGuardId++, obj, mode, hasKa: true, site, released: false }`，压入 `domain.activeGuards` 返回。 |
| **`gcUpgradeGuard`** | `(host: GcHost, guard: GcGuardV, site: string): void` | **调用入口预订升级原语（`core/02 §2.1` 第 3 条、`§4.7`）**：<br>① 检 `!guard.released`（已释放 → `Violation("DOUBLE_DROP")`）、`!domain.closed`（已闭域 → `Violation("UAF")`）、`guard.mode === "Reserve"`（非预订态 → `host.assertion` 失败关闭）；<br>② 查 `entry = domain.accessTable.get(guard.obj)`（缺失或 `entry.reads <= 0` → `host.assertion`）；<br>③ **升级冲突判据**：若 `entry.write \|\| entry.reads !== 1`（说明除本预订外还存在别的读、预订或写登记），**不修改 `guard.mode`、`entry`、`obj.rc` 与 `activeGuards`**，直接抛 `Fault("RUNTIME_BORROW_VIOLATION")`（附 `entry.lastSite` 与 `site`）；此时预订守卫仍停留在调用方的 `guardVars` 中，由外层 `try/finally` 调 `rt.dropTempCells(guardVars, st)` 按 **LIFO** 正常释放（含该调用此前已升级或已获取的其余守卫），零残留、零幽灵计数；<br>④ 通过升级（`entry.reads === 1 && !entry.write`）：原子翻转 `entry.reads = 0; entry.write = true; entry.lastSite = site; guard.mode = "Write"`（`JN_GC_FLAG_ACCESSED` 维持置位、`obj.rc` 与 `activeGuards` 位置不变）。 |
| **`gcExitGuard`** | `(host: GcHost, guard: GcGuardV, site: string): void` | ① 检 `guard.released`（重复释放 → `Violation("DOUBLE_DROP")`）；② 检 `!domain.closed`（已闭域 → `Violation("UAF")`）；③ **LIFO 断言**：检 `activeGuards[activeGuards.length - 1] === guard`（非栈顶 → `host.assertion(...)` 失败关闭）；④ 弹出栈顶并置 `guard.released = true`；⑤ **先注销 `KB`**：从 `accessTable` 取条目（缺失或计数不符 → `host.assertion(...)`），`guard.mode === "Write"` 校验 `entry.write && entry.reads === 0` 并删除条目清位；`guard.mode === "Read" \|\| guard.mode === "Reserve"` 校验 `!entry.write && entry.reads > 0` 并 `reads--`，归零即删除条目清 `JN_GC_FLAG_ACCESSED`；⑥ **再释放 `KA`**：若 `guard.hasKa`，调 `gcRelease(host, { k: "gc", obj }, site)`（允许此处归零触发级联析构，此时 `KB` 与 `activeGuards` 已彻底干净）。 |
| **`gcWriteCheck`** | `(host: GcHost, ref: GcRefV, site: string): GcObj` | ① `obj = gcCheckAlive(ref, site)`；② **快路径**：`if ((obj.flags & JN_GC_FLAG_ACCESSED) === 0) return obj;`；③ 慢路径查 `accessTable.get(obj)`（缺失 → `host.assertion(...)`），抛 `Fault("RUNTIME_BORROW_VIOLATION", "... 同时报告 entry.lastSite 与 site ...")`（`E-1` 永不消除）。 |
| **`gcOverwriteInPlace`**（更新） | `(host: GcHost, ref: GcRefV, newVal: Value, site: string): void` | 在写入前调 `gcWriteCheck(host, ref, site)`；通过后保持 `obj` 身份/`rc`/弱表项不变，先写新值再 `dropValue` 旧值。 |
| **`gcPlaceLoc`**（退役 `T16`） | `(ref: GcRefV, site: string, hostRoot?: Cell \| null): Loc` | 删除 `// TEMP(T16)` 注释；作为由 `gen.ts` 锚定 `O` 后产出 `Loc(obj.cell, ...)` 的纯存活位置构造器。 |
| **`endGcDomain`** / **`closeGcDomain`**（更新） | 见 §3.1 | `endGcDomain` 先快照 `leakedGuards` 与 `residualAccessCount`，再排空 `pendingFree`、查 `residual`（`TEMP(T17)`）、调 `closeGcDomain`；`closeGcDomain` 清空 `activeGuards`、`accessTable` 并清除残留对象的 `JN_GC_FLAG_ACCESSED` 位。 |

**`jrt.ts` 薄接线清单**（不新增直接写存储语句，满足 `FC-16` `writeGate` 源码扫描）：
- `gcRefVal(v: Value, site: string): GcRefV`：解出 `GcRefV` 并 `gcCheckAlive`（非 `GcRefV` 抛 `TypeConfusion`）；
- `gcPlaceLoc(v: Value, site: string): Loc`：由已锚定 `GcRefV` 产出 `Loc(obj.cell, [])`；
- `gcEnterGuard(v: Value, mode: GcGuardMode, site: string): GcGuardV`；
- `gcUpgradeGuard(gLoc: Loc, site: string): void`：读出 `gLoc` 槽中的 `GcGuardV`（非 `gc_guard` 抛内部断言）并调 `gcUpgradeGuard(this.gcHost, g, site)`；
- `gcUpgradeGuards(gLocs: readonly Loc[], site: string): void`：按序升级调用入口的全部 `mut` 预订守卫；
- `gcExitGuard(g: GcGuardV, site: string): void`；
- `gcEnterMethodGuard(gcRef: Value, recv: Value, name: string, site: string): GcGuardV`（`--unchecked` 运行期兜底，与 `FC-7` 第 ⑤ 步一一对应）：按与 `Runtime.call` 相同的分派逻辑查 `recv` 上 `name` 对应的方法/内建签名——查出 `self === "mut"` 则按 `"Reserve"` 进入，查出只读 `self` 则按 `"Read"` 进入，**若找不到方法则立即在此处抛 `TypeConfusion` 失败关闭**（与 `Runtime.call` 未定义方法报 `TypeConfusion` 同口径，绝不静默跳过守卫）；
- `gcWriteCheck(v: Value, site: string): void`；
- `gcAssignWrite(gcRef: Value, loc: Loc, rhsTmp: Loc, erased: boolean, site: string): void`：先 `gcWriteCheck(gcRef, site)`（若抛 `Fault`，同步 `this.dropTempCell(rhsTmp, site)` 回滚第 ① 步临时 `retain`，零幽灵计数），再从 `rhsTmp` `take` 新值并调用 `erased ? lwrite : lwriteDyn`；
- `gcAssignInPlace(gcRef: Value, rhsTmp: Loc, site: string): void`：同上原子回滚，随后调用 `gcOverwriteInPlace`；
- `gcIndexSet(gcRef: Value, containerLoc: Loc, idx: Value, rhsTmp: Loc, unchk: boolean, site: string): void`：若目标命中自定义 `@operator("[]=")`，在 `gcEnterGuard(gcRef, "Write", site)` 保护下执行并 `try/finally` 释放；否则先 `gcWriteCheck(gcRef, site)`（失败回滚 `rhsTmp`）再 `indexSet`；
- `gcCompoundAssign(gcRef: Value, binOp: string, loc: Loc, rhs0: Value, site: string): void`：按 `core/02 §3.1 #7`——自定义 `@operator` 在 `gcEnterGuard(gcRef, "Read", site)` 保护下算 `__new` 并 `finally` 释放读守卫，随后 `gcWriteCheck(gcRef, site)`（失败同步 `dropValue(__new)`）再 `lwrite`；内建算符先算 `nextVal` 再 `gcWriteCheck(gcRef, site)` 再 `lwrite`；
- `isUniqueAt(place: Loc, site: string): boolean`：返回 `this.storage(this.lread(place, site)) === "unique"`（与 `bindPayload` 共用同一真值源）；
- `stackFn(fn: (...args: Value[]) => Value, env: Cell[]): HfnV`：仅当栈闭包有经 `gc` 路径的借用捕获守卫时包装为 `{ k: "hfn", fn, env }`；`copy` 对带 `gc_guard` 环境的 `hfn` 返回剥离环境后的纯函数 `v.fn`（仿 `D304`）；
- `dropValue` 增加 `case "gc_guard": gcExitGuard(this.gcHost, v, site); return;`；
- `storage` 增加 `case "gc_guard": return "unique";`；
- `copy` 增加 `case "gc_guard": this.assertion("隐式 gc 守卫不可复制")`。

### 3.3 守卫释放挂接方式与新时序下严格 LIFO 论证

本单**不另起第二套释放表**，全部守卫只走 `jrt` 既有 RAII `dropValue` 通道：

| 守卫归属 | 获取与升级时机 | 承载槽位 | 正常结束 | `return` / `raise` / `?` | `break` / `continue`（含标号） | 故障展开（`Fault`） |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **调用级守卫**（方法接收者、默认只读实参、`mut` 实参、直接作实参的临时闭包） | **求值即获取（`core/02 §2.1 #2`）**：只读接收者与默认只读实参在各自求值完成时立刻 `gcEnterGuard(..., "Read")`；`mut` 接收者与 `mut` 实参在位置形成时立刻 `gcEnterGuard(..., "Reserve")`（`KA` + 只读预订）；全部实参求值完毕后的**调用入口**（`try` 块首行）调 `rt.gcUpgradeGuards(reserveVars, st)` 升级为独占 `"Write"` | `rt.tmp(guard)` 登记进 `guardVars`（预订另记进 `reserveVars`） | `wrapCallWithGuards` `finally` 调用 `rt.dropTempCells(guardVars)`（逆序立即释放，早于外层赋值写检查点） | 若失败在实参求值期（`?`）：`rt.unwindTo(d0)` → `rt.exit` → `rt.tend` 逆序析构所有已获取的 `guardVars`（含未升级的 `Reserve`）；若升级失败抛 `Fault` 或被调方返回：走 `finally` 逆序释放 | 同左（若实参含发散 `?? break` 经 `rt.unwindTo(lp)` → `rt.tend` 逆序释放） | 升级失败或被调方抛 `Fault` 时，JS `finally` 逆序释放 `guardVars`；实参求值期抛 `Fault` 由外层 `runOneInner` `catch` 调 `rt.closeGcDomain()` 关闭域 |
| **作用域级守卫**（`match` / `if is` / `while is` 臂、`if` / `while` 可空窄化、`for` `UniqueMove` 单轮迭代） | 进入分支 / 臂守卫前 / 单轮迭代体前立刻 `gcEnterGuard(..., "Read")` | 分支 / 迭代作用域内 `rt.decl("<gc guard>", guard, true, st)` | 块 / 迭代末尾 `rt.exit(st)` 逆序析构 | `rt.unwindTo(d0)` 逐层 `rt.exit(st)` 逆序析构 | `rt.unwindTo(lp.outer / lp.inner)` 逐层 `rt.exit(st)` 逆序析构 | `runOneInner` `catch` 调 `rt.closeGcDomain()` 关闭域 |
| **`guard` 语句守卫**（`guard *g is ...`、`guard g.opt != null else`） | 条件通过后立即在当前作用域 `gcEnterGuard(..., "Read")` | 外围当前作用域 `rt.decl("<gc guard>", guard, true, st)` | 外围块末尾 `rt.exit(st)` 逆序析构 | `rt.unwindTo(d0)` 逆序析构 | `rt.unwindTo(lp.outer / lp.inner)` 逆序析构 | `runOneInner` `catch` 调 `rt.closeGcDomain()` 关闭域 |
| **栈闭包借用捕获守卫**（`fn[x = g.f]` / `fn[mut x = g.f]`） | 闭包构造各捕获求值完成时立即 `gcEnterGuard(..., "Read" \| "Write")` | `rt.stackFn(fjs, envCells)` 挂入 `HfnV.env`（构造中途先放 `rt.tmp` 防 `?` 泄漏，构造完 `take` 进 `envCell`） | 绑定于 `val cb` 时随 `cb` 所在作用域 `rt.exit` 逆序释放；直接作调用实参时并入 `guardVars` 在调用 `finally` 逆序释放；其他临时闭包随 `rt.tend` 释放 | `rt.unwindTo(d0)` 析构 `cb` 或语句临时 | `rt.unwindTo(lp)` 析构 `cb` 或语句临时 | 调用实参闭包走 `finally`，其余由 `closeGcDomain()` 关闭域 |

**新时序（求值即获取 + 入口升级）下的严格 LIFO 证明**：
1. **嵌套调用严格内嵌于外层实参求值期**（例：`g.items.push(g.items.len())`、`outer(*a, inner(*b))`）：
   - 外层接收者/实参 1 求值完成 → 压栈 `G_outer1`（`activeGuards = [..., G_outer1]`），登记入 `outerGuardVars`；
   - 外层实参 2 进入内层调用 `inner` → 压栈 `G_inner`（`activeGuards = [..., G_outer1, G_inner]`）→ 内层入口升级（如有）→ 执行 `inner` → 内层 `finally` 按逆序释放 `G_inner`（`activeGuards = [..., G_outer1]`），**内层守卫必在外层入口升级之前就已全部弹栈释放**；
   - 外层全部实参求值完毕 → 进入外层 `try { gcUpgradeGuards(outerReserveVars); call(); } finally { dropTempCells(outerGuardVars); }`；
   - `gcUpgradeGuard` 只原地改写已入栈预订守卫的 `mode`（不改变 `activeGuards` 栈序）；无论升级成功、升级报 `RUNTIME_BORROW_VIOLATION` 还是调用正常/异常结束，`finally` 严格按 `outerGuardVars` 逆序（即获取的逆序）弹栈释放 `G_outer1`！
2. **同调用多实参与临时闭包混合**（例：`f(mut *a, fn[c = b.x](...), *d)`）：
   - `guardVars` 严格按左到右获取顺序收集 `[t_a, t_hfn(G_b), t_d]`（`activeGuards = [G_a, G_b, G_d]`）；
   - `dropTempCells` 严格从 `length - 1` 递减到 `0` 释放：`G_d → G_b → G_a`；若在求值中途触发 `?`，`rt.unwindTo` 经 `rt.tend` 从 `rt.temps` 栈顶逆序释放同样是精确 LIFO。
3. **条件与模式分支退出保序**：`match` 臂守卫、`if is` 与 `&&` 链在右侧求值前压入守卫，假侧/下一臂执行前先 `rt.exit(st)` 弹出守卫，不出现交叉嵌套。
4. **运行期硬断言**：`gcExitGuard` 逐次断言 `activeGuards[activeGuards.length - 1] === guard`，任何违反 LIFO 的释放当场失败关闭。

### 3.4 必做防线清单（对照 `formal/tla/README.md` `GC-D5`～`GC-D10` + AST 消费点 Fail-Closed `FC-1`～`FC-13`）

#### A. 形式化必做防线（`GC-D5` 本单部分～`GC-D10`）

| 编号 | 必做防线要求 | 本单落地位置（规划） |
| :-: | :--- | :--- |
| **`GC-D5`**（本单部分） | 覆写强 `gc` 字段严格按“① `retain` 新值 → ①′ 左值宿主 `KB` 写检查点（失败则同步回滚第 ① 步临时 `retain`）→ ② 写入 → ③ `release` 旧值”；`*g = rhs` 先查 `KB` 再原位覆写保身份 | `gen.ts` `assign`（先 `gv` 进 `rt.tmp`）+ `jrt.ts` `gcAssignWrite` / `gcAssignInPlace`（失败 `dropTempCell` 回滚）+ `gc_rt.ts` `gcWriteCheck` / `gcOverwriteInPlace` |
| **`GC-D6`** | 引理 W 按类型统一推出末个 `gc` 对象 O（含 `OptChainExpr`），v0.2 一律执行 `KA` 保活（`W2-2`，不做 `E-2`/`E-3` 静态消除），求值完成即获 `KA`，借用位置直接锚定在 `O.cell` | `gen.ts` `peelLastGcEdge` / `emitGcPlaceAnchor`（复用 `verify/gc/gc_typing.ts` `isStrongGc` / `isGcWeak`）+ `gc_rt.ts` `gcEnterGuard`（`hasKa = true`） |
| **`GC-D7`** | `KA` 先于 `KB` 获取（`KA` 溢出报 `REFCOUNT_OVERFLOW` 且不动 `KB`）；`KB` 冲突或读满报 `RUNTIME_BORROW_VIOLATION` / `BORROW_COUNT_OVERFLOW` 并立即回滚 `KA`；`Reserve` 升级失败不动状态并按 LIFO 释放；全出口 LIFO 逆序释放（先注销 `KB`，再释放 `KA`） | `gc_rt.ts` `gcEnterGuard` / `gcUpgradeGuard` / `gcExitGuard` + `jrt.ts` `dropValue` / `dropTempCells` / `exit` / `unwindTo` |
| **`GC-D8`** | 全写路径 `KB` 写检查点封闭集（字段覆写、内联/数组/容器/独占 `heap` 子位置写、`*g = rhs`、`*g op= rhs`、`take()`、进入 `mut` 借用）在破坏前检查（`E-1` 永不消除）；持写守卫自身写入（`self.x = ...` / `mut` 形参写）不经 `gc` 路径不自冲突 | `gen.ts` `assign` / `call` / `arg` + `jrt.ts` `gcWriteCheck` / `gcAssignWrite` / `gcAssignInPlace` / `gcIndexSet` / `gcCompoundAssign` + `gc_rt.ts` `gcWriteCheck` / `gcOverwriteInPlace` |
| **`GC-D9`** | 经 `gc` 路径可空窄化（`if g.opt != null`、`if g.opt == null {} else {}`、`guard g.opt != null else`、`while g.opt != null`、含 `!` / `&&` / `p?.f`）在末个 `gc` 对象 O 上登记 `KA + KB(Read)`，阻断别名写空与上游断边销毁，退出按 LIFO 释放 | `gen.ts` `condP` / `guardStmt` / `whileStmt` / `seqCond` + `gc_rt.ts` `gcEnterGuard` / `gcExitGuard` |
| **`GC-D10`** | 20 条冻结轨迹全部回放（0 跳过）；实施自检做含 M1 撤回 `KA`、M2 撤回 `KB` 及 M8 撤回 `mut` 预订在内的 8 刀独立撤回变异 | `compiler/tests/runtime/jrt_tests.ts`（`E18`）+ `compiler/tests/runtime/exec_tests.ts`（`E20`） |

#### B. 按 AST 消费点系统清点的 Fail-Closed 防线清单（`FC-1`～`FC-13`）

- **FC-1（`gc_rt.ts` 标志位与侧表一致性）**：`gcWriteCheck` 看到 `JN_GC_FLAG_ACCESSED` 置位但 `accessTable.get(obj)` 缺失时，抛 `host.assertion`（禁止静默放行）；`gcExitGuard` / `gcUpgradeGuard` 看到侧表条目缺失或计数与模式不符时，抛 `host.assertion`。
- **FC-2（LIFO 与防双重释放）**：`gcExitGuard` 遇到 `guard.released === true` 抛 `Violation("DOUBLE_DROP")`；遇到 `guard !== activeGuards[activeGuards.length - 1]` 抛 `host.assertion`；遇到已关闭域抛 `Violation("UAF")`。
- **FC-3（`gc_guard` 不可复制/不可泄漏至用户值）**：`jrt.copy` 遇 `gc_guard` 抛 `assertion`；`jrt.storage` 归 `"unique"`；`jrt.deref` / `jrt.val` 绝不把 `gc_guard` 当用户 `GuardV` 解包。
- **FC-4（`KA` 溢出、`KB` 失败回滚与 `Reserve` 升级失败无残留）**：`gcEnterGuard` 先 `gcRetain` 后 `KB`；`KB` 遇读写冲突报 `Fault("RUNTIME_BORROW_VIOLATION")`、遇 `reads >= kbReadMax` 报 `Fault("BORROW_COUNT_OVERFLOW")`，两者均同步回滚 `obj.rc -= 1` 且不压入 `activeGuards`、不改 `accessTable`；`gcUpgradeGuard` 遇 `entry.write || entry.reads !== 1` 不改写状态并抛 `Fault("RUNTIME_BORROW_VIOLATION")`，随后由外层 `finally` `dropTempCells` 按 LIFO 完整释放。
- **FC-5（`AssignStmt` 含 `=` / `op=` / 下标写 / `*g = rhs`）**：所有 `LValue` 均经统一 `peelLastGcEdgeInLValue` 检测；`=` 路径一律先 `gv(rhs)` 存临时槽（触发右值 `retain`），`KB` 检查失败时同步 `dropTempCell` 回滚；禁止漏掉 `*g = rhs`、`*g op= rhs`、`g.f.x = v`、`g[i] = v`、`g.items[i] = v`、`g.opt.x = v`（窄化后）。
- **FC-6（`CallExpr` 全部 6 条调用路径与“求值即进入 + 入口升级”时序）**：自由函数（`emitGenericFnCall`）、实例方法（具体 / `gc dyn` / 泛型 `emitGenericMethodCall` / `callBound` / `callForType` / `callHandle`）、关联函数（`callStatic` / `callBoundStatic` / `tsStaticCands`）、函数值/闭包（`callFn`）、`std.mem.{swap,replace,take}`、管道（已去糖至 `CallExpr`），全部接入 `guardVars` + `reserveVars` + `wrapCallWithGuards`（`try { rt.gcUpgradeGuards(reserveVars, st); ... } finally { rt.dropTempCells(guardVars, st); }`）：
  - ① 只读接收者与默认只读实参在各自求值完成时**立刻** `rt.gcEnterGuard($go, "Read", st)` 并压入 `guardVars`；
  - ② `mut` 接收者与 `mut` 实参在位置形成时**立刻** `rt.gcEnterGuard($go, "Reserve", st)` 并同时压入 `guardVars` 与 `reserveVars`；
  - ③ 全部实参求值完成后，在调用入口（`try` 块首行）由 `rt.gcUpgradeGuards(reserveVars, st)` 将全部预订原子升级为独占 `"Write"`；
  - 由此同时满足：`g.items.push(g.items.len())` 通过、`owner.child.items.push(kill(mut *owner))` 凭求值期 `KA` 保活不报 UAF、`f(*g1, bar(mut *g2))` / `g1.items.push(clear(mut *g2))` / `g1.items.extend_from(g2.items)` / `f(mut *g1, *g2)` 均在破坏前报 `RUNTIME_BORROW_VIOLATION`。
- **FC-7（方法 `self` 模态单一真值源）**：`resolveMethodSelfMode` 按顺序查：① `TypeNullable` 的 `.take()` → `"Write"`；② `BASE_BUILTIN_INDEX`（`builtinHostKeyAndArgs` + `lookupBuiltinMethod`）；③ `this.methods`（按 `implId` 或唯一候选）；④ `TraitDecl`（服务 `gc dyn Trait` 与泛型形参约束）；⑤ 若在 `--unchecked` 下仍推不出，交由 `jrt.gcEnterMethodGuard`（已列入 §3.2 薄接线清单）按运行期 `MethodDef.self` 判定并登记 `"Read"` / `"Reserve"`，找不到方法时在 `gcEnterMethodGuard` 内直接抛 `TypeConfusion` 失败关闭，绝不静默降级为不挂守卫。
- **FC-8（`MatchExpr` / `IsTestExpr` / `GuardStmt` / `WhileStmt(is)` / `ValStmt` 解构——含臂守卫与 `&&` 链右侧）**：全部模式入口统一调用 `emitGcPatGuardIfBorrowed`，当目标经 `gc` 路径且至少有一个非 `own` 绑定满足 `rt.isUniqueAt(place)` 时登记 `KA + KB(Read)`；复制绑定（`TrivialCopy`/`SharedValue`/`gc dyn` 向下转型 `b`）与消费绑定不登记。**关键时序覆盖**：
  - `match` 臂守卫（`P(v) if cond(v) -> ...`）：`v` 在 `cond(v)` 求值时已可见并会运行用户代码，守卫**必须在 `cond(v)` 求值之前**在当前臂的 `rt.enter()` 作用域内获取；若 `cond(v)` 为假，当前臂 `rt.exit(st)` **立即按 LIFO 释放守卫**，随后再尝试下一臂；
  - `&&` 链（`x is P(v) && 右侧`）：守卫**必须在右侧表达式求值之前**获取；若右侧为假，先退出该 `is` 作用域按 LIFO 释放守卫，再走 `else` 分支或退出循环。
- **FC-9（可空窄化全控制流形态）**：`if`、`guard`、`while` 中的 `p != null`、`null != p`、`p == null`、`null == p`、`!c`、`&&` 链（含 `OptChainExpr` 如 `p?.f != null`、`g.opt?.f != null`），当 `p` 的静态类型为 `TypeNullable`（排除 `gc(weak) T`）且 `peelLastGcEdge(p) !== null` 时，在非空侧分支作用域入口登记 `KA + KB(Read)`；`&&` 链假侧先退出左侧守卫再执行 `els`。
- **FC-10（栈闭包借用捕获）**：`fn[x = g.f]`（`Read`）与 `fn[mut x = g.f]`（`Write`）在捕获求值时锚定 `O` 并把守卫包装进 `HfnV.env`（构造中途先挂 `rt.tmp` 防中途 `?` 泄漏）；作为直接调用实参时并入 `guardVars` 保严格 LIFO；`copy` 复制 `HfnV` 剥离 `env` 防重复或提前释放。
- **FC-11（`ForStmt` §8.4 `UniqueMove` 读登记）**：经 `gc` 路径的线性容器遍历（含 `.iterate()` / `.enumerate()` 与元组模式），每轮迭代内以 `rt.isUniqueAt(elemPlace)` 判定，为真则在当轮 `rt.enter()` 作用域内登记 `KA + KB(Read)`，轮末/`continue`/`break`/`return`/`?` 自动释放；复制型元素（`i64`、`String`、`gc U`、`char`）不登记。
- **FC-12（域结束强制断言与架构导入守卫）**：`runOneInner` 正常出口若 `leakedGuards.length > 0 || residualAccessCount > 0` 一律判 `TestOutcome.kind = "fail"` 并打印残留守卫详情；`jrt_tests.ts` 导入守卫维持 `gc_rt.ts` 零 `verify/`/`sema/`/`backend/` 依赖与零模块级可变状态（`E37`）。
- **FC-13（O 定位失败关闭与 `OptChainExpr` 完备性）**：`peelLastGcEdge` 与 `peelLastGcEdgeInLValue` 显式穷尽全部投影表达式（`FieldExpr`、`IndexExpr`、`UnaryExpr("*")`、`OptChainExpr`；`GroupExpr` 已由 `core/lower.ts` 剥除）。凡位于 `gc` 路径上却无法推出 `O` 的形态——包括：① 投影链中出现未识别的包装/投影节点且其内层含强 `gc` 边；② 经检查器定型模式下投影基部 `resolveExprType` 返回 `null`；③ `CallExpr` 的 `callee` 为未改写的 `OptChainExpr`（如 `--unchecked` 绕过 `E0351`）且无法按 `O` 护航——一律按失败关闭抛 `Unsupported` 或内部断言，**严禁静默返回 `null` 不挂守卫**。

---

## 4. O 定位算法（引理 W）与路径样例

### 4.1 统一类型驱动算法（单一真值源，覆盖 `OptChainExpr` 与失败关闭）

核心谓词复用 `verify/gc/gc_typing.ts` 导出的 **`isStrongGc`** / **`isGcWeak`**，绝不按语法形状手写判断。定义辅助：

- `asStrongGcForProjection(ty: TypeExpr | null): GcRefType | null`：先 `r = this.resolveType(ty)`；若 `isStrongGc(r)` 返回 `r`；若 `r.kind === "TypeNullable"` 且 `isStrongGc(this.resolveType(r.inner))`（对应窄化后的 `gc? T`、`LValue`、`OptChainExpr` 左侧 `gc? T` 或 `--unchecked` 下走投影），返回内层强 `gc` 类型；其余（含 `isGcWeak`）返回 `null`。
- 说明：`GroupExpr` 已在 `core/lower.ts` 统一剥除，算法中无需另做去括号特判。

**算法 1：`peelLastGcEdge(e: Expr)`（一般借用位置与窄化目标表达式）**
从叶向根沿投影链回溯，收集后缀 `suffix`（段种类：`field` / `optField` / `index` / `deref`）：
1. **`FieldExpr(target, name)`**（且 `this.staticPath(e) === null`）：
   - 查 `asStrongGcForProjection(this.resolveExprType(target))`；
   - **命中** → 立即返回 `{ gcExpr: target, gcTy, nullable: false, suffix: [field(name), ...suffix] }`；
   - 未命中 → `field(name)` 压到后缀前端，`e = target` 继续。
2. **`OptChainExpr(target, name)`**（对应 `p?.f`、`g.opt?.f` 等可空链，`core/02 §4.3`）：
   - 注：左侧为 `T ! E` 的 `x?.f` / `x?.m()` 已在 `decl_check/synth.ts:settleOptChains` 原地改写为 `FieldExpr(PropagateExpr(x), name)`，直接走第 1 步。
   - 对剩余 `T?` 左侧的 `OptChainExpr(target, name)`：查 `asStrongGcForProjection(this.resolveExprType(target))`：
     - **命中**（`target` 为 `gc? T`，如栈局部 `p?.f` 或 `g.opt?.f` 中 `opt: gc? U`）→ 返回 `{ gcExpr: target, gcTy, nullable: true, suffix: [optField(name), ...suffix] }`（运行期先求值 `target` 一次：若为 `null` 则短路返回 `null` 不登记守卫；非空则锚定该 `GcRefV` 为 `O` 并按需登记 `KA + KB`）；
     - **未命中**（`target` 为非 `gc` 可空，如 `g.opt?.f` 中 `g: gc T`、`opt: heap? U` 或 `U?`）→ 把 `optField(name)` 压到后缀前端，`e = target` 继续向内回溯，外层 `g.opt` 在第 1 步命中 `g`（推出 **`O = g`**！）。
3. **`IndexExpr(target, index)`**（且 `!this.isRangeExpr(index)`）：
   - 查 `asStrongGcForProjection(this.resolveExprType(target))`；
   - **命中** → 返回 `{ gcExpr: target, gcTy, nullable: false, suffix: [index(index), ...suffix] }`；
   - 未命中 → `index(index)` 压到后缀前端，`e = target` 继续。
4. **`UnaryExpr("*", operand)`**：
   - 查 `asStrongGcForProjection(this.resolveExprType(operand))`；
   - **命中** → 返回 `{ gcExpr: operand, gcTy, nullable: false, suffix: [...suffix] }`；
   - 未命中 → `deref` 压到后缀前端，`e = operand` 继续。
5. **终止与失败关闭（`FC-13`）**：
   - 若 `e` 为已知的基部或值产出表达式（`IdentExpr`、`SelfExpr`、`ResultExpr`、`OldExpr`、`CallExpr`、`ConstructExpr`、`NewExpr`、`LiteralExpr`、`NullExpr`、`ArrayLitExpr`、`TupleExpr`、`ClosureExpr`、`IfExpr`、`MatchExpr`、`CatchExpr`、`CastExpr`、`BinaryExpr`、`PropagateExpr`、`UnaryExpr` 非 `*`、`IsTestExpr`、`TypeQueryExpr` 等）：路径未穿过强 `gc` 边，返回 `null`；
   - 若在循环中遇到投影节点的 `resolveExprType(target) === null` 且该节点在已检查树上、或内层递归探测到强 `gc` 边却未能锚定，或遇到未登记的新表达式种类：立即按 `FC-13` 抛 `Unsupported` / 内部断言失败关闭，绝不静默返回 `null`。

**算法 2：方法接收者 `c.target.name(...)` / `c.target?.name(...)` 的 O 定位**
1. **`c.kind === "FieldExpr"`**（包含经 `settleOptChains` 改写自 `T ! E` 的 `FieldExpr(PropagateExpr(x), name)`）：
   - 若 `c.name === "take"` 且 `this.resolveType(this.resolveExprType(c.target))?.kind === "TypeNullable"`：`T?.take()` 改写可空槽本身，不脱壳 `c.target` → 调 `peelLastGcEdge(c.target)`，模式固定 `"Write"`；
   - 否则，设 `rt = this.resolveType(this.resolveExprType(c.target))`；若 `isStrongGc(rt)`（或窄化后 `rt.kind === "TypeNullable" && isStrongGc(inner)`）：
     - 若 `isGcRefBuiltinMethod(c.name)`（`weak` / `clone` / `eq` / `hash`）：不脱壳对象 → 调 `peelLastGcEdge(c.target)`；
     - 否则（含 `gc T` 用户/内建方法与 `gc dyn Trait` 虚方法）：发生自动脱壳进入 pointee → **`O = c.target`**，`suffix = []`；
   - 否则（`c.target` 非强 `gc`，如 `g.f.m()`、`(*g).m()`、`g.items.push(...)`）：调 `peelLastGcEdge(c.target)`。
2. **`c.kind === "OptChainExpr"`**（对应 `g.opt?.m()`、`p?.m()`；注：在 `T?` 上 `E0351` 静态拒绝，若通过 `--unchecked` 或未来放宽到达此处）：
   - 设 `rt = this.resolveType(this.resolveExprType(c.target))`；
   - 若 `rt` 为 `TypeNullable(inner)` 且 `isStrongGc(resolveType(inner))`（如栈局部 `p?.m()` 其中 `p: gc? T`，或 `g.opt?.m()` 其中 `opt: gc? U`）：**`O = c.target` 指向的对象**（`nullable: true`，运行期为 `null` 时短路不调用不挂守卫；非空时对 `O` 挂守卫再调用）；
   - 若 `rt` 为 `TypeNullable(inner)` 且非 `gc`（如 `g.opt?.m()` 其中 `g: gc T`、`opt: heap? U` 或 `U?`）：调 `peelLastGcEdge(c.target)` 推出 **`O = g`**（非空时对 `g` 挂守卫再调用）；
   - 推不出则按 `FC-13` 抛 `Unsupported` 失败关闭，绝不静默跳过守卫。

**算法 3：`LValue` 写路径的 O 定位（`peelLastGcEdgeInLValue(t: LValue)`）**
从 `t.base` 出发按索引 `i = 0 .. t.path.length - 1` 正向跟踪 `ty`（与 `lvaluePath` 同步下钻），每步若 `seg.kind !== "PlaceCall"` 且 `asStrongGcForProjection(ty) !== null`，更新 `lastGcIdx = i`；遍历结束若 `lastGcIdx < 0`（且路径上无丢失类型的未知段，否则按 `FC-13` 失败关闭）返回 `null`，否则 `prefix = t.path.slice(0, lastGcIdx)` 求值出 `O`（`gcRefVal`），`suffix` 为 `t.path.slice(lastGcIdx)`（若 `t.path[lastGcIdx].kind === "deref"` 则从 `lastGcIdx + 1` 起锚定于 `O.cell`）。

**零重复求值与锚定 `O.cell`**：
命中 `{ gcExpr, suffix }` 后，**只求值 `gcExpr` 一次**得 `const $go = rt.gcRefVal(gplace(gcExpr), st)`（`nullable: true` 时先判非空），随后以 `rt.gcPlaceLoc($go, st)` 为基址沿 `suffix` 构造 `Loc`——既避免副作用子表达式（如 `mk_gc().f.m()`、`arr[idx()].b.c`）重复求值，又确保两跳路径（如 `owner.child.inner.m()`、`owner.child.items.push(kill(mut *owner))`）在 `owner.child = null` 断边后仍直接通过 `child.cell` 访问而不悬垂。

### 4.2 路径样例对照表（14 例，含 `OptChainExpr`）

| # | 源码路径与类型声明 | 场景 | 推出的 O（末个 `gc` 对象） | 锚定位置 / 守卫模式 | 依据 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `g.m()`（`g: gc Node`，`Node.m(self)`） | 单跳只读方法 | `g`（`Node`） | `Node.cell[]` / `Read`（求值即获取） | 自动脱壳 `g` 进入 `Node` |
| 2 | `g.mut_m()`（`g: gc Node`，`Node.mut_m(mut self)`） | 单跳可变方法 | `g`（`Node`） | `Node.cell[]` / `Reserve → Write` | 求值期 `KA + Reserve`，入口升级 `Write` |
| 3 | `a.b.c.m()`（`a: gc A`，`A.b: gc B`，`B.c: C` 内联） | 多跳共享 + 内联所有权边 | **`a.b`（`B`）** | `B.cell["c"]` / `Read`（或 `Reserve → Write`） | 引理 W：最后一条共享边是 `a.b`，`.c` 为所有权边 |
| 4 | `owner.child.m()`（`owner: gc Owner`，`Owner.child: gc Child`） | 两跳 `KA` 保活（`T13` 源码版） | **`owner.child`（`Child`）** | `Child.cell[]` / `Read` | 写 `owner.child = null` 查 `Owner`，与 `Child` 上守卫不冲突 |
| 5 | `h.bx.items[i].touch()`（`h: gc H`，`H.bx: heap Box`，`Box.items: Vec<Item>`） | 跨 `gc` + `heap` + `Vec` 所有权边 | **`h`（`H`）** | `H.cell -> box -> items[i]` / `Read` | `heap` 与 `Vec` 均为所有权边，最后共享边是 `h` |
| 6 | `d.show()`（`d: gc dyn Show`） | `gc dyn` 虚调用 | **`d`（底层具体托管对象）** | `d.obj.cell[]` / `Read`（`mut self` 为 `Reserve → Write`） | `isStrongGc(gc dyn Show)` 为真，非 `GcRef` 内建闭集 |
| 7 | `if opt != null { opt.x = 1 }`（栈局部 `opt: gc? Node`） | 窄化栈局部 + 内部字段写 | 窄化本身 **`null`**；`opt.x = 1` 为 **`opt`（`Node`）** | 窄化无守卫；写入过 `Node` 写检查点 | 窄化栈局部不跨 `gc` 边；分支内 `.x` 跨窄化后的 `gc Node` 边 |
| 8 | `if owner.child.opt != null { ... }`（`owner: gc Owner`，`Owner.child: gc Child`，`Child.opt: i64?`） | 两跳经 `gc` 路径可空窄化（`T20`） | **`owner.child`（`Child`）** | `Read` 守卫在 `Child` 上 | `.opt` 归 `Child`，写 `owner.child = null` 放行、写 `child2.opt = null` 报 `RUNTIME_BORROW_VIOLATION` |
| 9 | `g.slot.take()`（`g: gc Holder`，`Holder.slot: heap? Child` 或 `gc? Child`） | `T?.take()` 写检查点 | **`g`（`Holder`）** | `Holder.cell["slot"]` / `Reserve → Write` | `take()` 改写 `Holder.slot` 槽本身，不脱壳 `slot` |
| 10 | `foo(g)` / `g.weak()`（栈局部 `g: gc Node`，`fn foo(x: gc Node)`） | 传 `gc` 引用本身 / `GcRef` 内建闭集 | **`null`**（无守卫） | 无 | 借用的是栈槽 `g`，未进入托管对象内部 |
| 11 | `g.opt?.f` 作借用实参或 `if g.opt?.f != null`（`g: gc T`，`T.opt: heap? U` 或 `U?`） | `OptChainExpr` 穿透非 `gc` 可空字段 | **`g`（`T`）** | `T.cell["opt"]?.["f"]` / `Read` | `opt` 非 `gc` 边，向内回溯命中最后共享边 `g` |
| 12 | `g.opt?.m()`（`g: gc T`，`T.opt: heap? U` 或 `U?`；含 `T ! E` 改写态） | `OptChainExpr` 接收者（非 `gc` 可空字段） | **`g`（`T`）** | `Read`（或 `Reserve → Write`）于 `T` | 接收者沿 `g -> opt` 仅跨 `g` 一条 `gc` 边 |
| 13 | `p?.f` / `if p?.f != null`（栈局部 `p: gc? T`） | `OptChainExpr` 穿透栈局部 `gc? T` | **`p` 指向的对象 `T`**（`p != null` 时） | `T.cell["f"]` / `Read`（`p == null` 短路无守卫） | `p?.` 跨越可空 `gc` 共享边进入 `T` |
| 14 | `p?.m()` / `g.opt?.m()`（`p: gc? T` 或 `T.opt: gc? U`；含 `gc T ! E` 改写态） | `OptChainExpr` 接收者（`gc?` 共享边） | **`p` / `g.opt` 指向的对象**（非空时） | `Read`（或 `Reserve → Write`）于目标 `gc` 对象 | `p?.` / `g.opt?.` 是路径上最后一条共享边 |

---

## 5. 织入点对照表与 §3 末段边界核对

### 5.1 七类借用（交接单 §3）→ `gen.ts` 织入点

| # | 借用类别 | `gen.ts` 织入位置 | 守卫获取时机、模式与作用域 |
| :-: | :--- | :--- | :--- |
| 1 | 方法接收者（`g.m()`、`g.mut_m()`、`g.f.m()`、`gc dyn` 虚调用、`p?.m()`/`g.opt?.m()`、自定义 `@operator`） | `call`（`:4368-4480`，含 `emitGenericMethodCall`、`callBound`、`callForType`、`callHandle`、`call`）；二元/一元自定义算符 `binary` / `gpPlain(UnaryExpr)` | `resolveMethodSelfMode` → 只读 `self` 在**接收者求值完成时立刻** `gcEnterGuard(O, "Read")`；`mut self` 在**接收者位置形成时立刻** `gcEnterGuard(O, "Reserve")`、全部实参求值完毕后在**调用入口** `gcUpgradeGuard` 升级为 `"Write"`；`wrapCallWithGuards` `finally` 逆序释放 |
| 2 | 默认只读传参（`foo(*g)`、`foo(g.f)`、`foo(g.opt?.f)`） | `arg`（`:4578-4657`，`a.mode === null`），由全部 6 条调用路径统一进入（含 `emitGenericFnCall`、`callStatic`、`callBoundStatic`、`tsStaticCands`、`callFn`、`mem.*`） | `peelLastGcEdge(a.value)` 命中 → **该实参求值完成时立刻** `gcEnterGuard(O, "Read")` 并登记进 `guardVars`；`finally` 逆序释放（不对 `TrivialCopy` 开例外） |
| 3 | `mut` 传参（`bar(mut *g)`、`bar(mut g.f)`、`mem.swap(mut g.a, ...)`） | `arg`（`:4629-4656`，`a.mode === "mut"`）及 `call` 的 `mem.swap`/`replace`/`take` 分支（`:4228-4250`） | `peelLastGcEdge(a.value)` 命中 → **该实参位置形成时立刻** `gcEnterGuard(O, "Reserve")`（入 `guardVars` 与 `reserveVars`），全部实参求值完毕后在**调用入口** `gcUpgradeGuard` 升级为 `"Write"`；`finally` 逆序释放 |
| 4 | 模式借用绑定（`match *g`、`if *g is`、`guard *g is`、`while *g is`、`val P = *g`） | `matchExpr`（`:3070`）、`condP`（`:3013`）、`guardStmt`（`:2778`）、`whileStmt`（`:2518`）、`seqCond`（`:2844`）、`ValStmt` 解构（`:2135`） | `peelLastGcEdge(target)` 命中且至少一个非 `own` 绑定 `rt.isUniqueAt` 为真 → 在绑定所在作用域 `rt.decl` 登记 `Read`；**`match` 臂守卫（`P(v) if cond(v)`）与 `&&` 链右侧（`x is P(v) && rhs`）均在求值前获取、为假时立即按 LIFO 退出释放**（复制绑定、消费绑定与 `gc dyn` 下转型不登记） |
| 5 | 经 `gc` 路径的可空窄化（`if g.opt != null`、`if g.opt == null {} else {}`、`guard g.opt != null else`、`while g.opt != null`、含 `!`/`&&`/`p?.f`） | `condP`（`:2999-3044`）、`guardStmt`（`:2775-2796`）、`whileStmt`（`:2509-2560`）、`seqCond`（`:2840-2866`） | 目标类型为 `TypeNullable`（排除 `gc(weak)`）且 `peelLastGcEdge(p)` 命中 → 在非空侧分支/外围作用域 `rt.decl` 登记 `Read`；`&&` 链先退出左侧守卫再走 `else` |
| 6 | 栈闭包借用捕获（`fn[x = g.f]`、`fn[mut x = g.f]`） | `closure`（`:1877-1903`，`!boxed` 且 `c.init !== null` 且 `c.mode !== "copy"`） | `peelLastGcEdge(c.init)` 命中 → `c.mode === "mut" ? "Write" : "Read"`；挂入 `rt.stackFn(fjs, envCells)`，直接作实参时并入 `guardVars` |
| 7 | `for` 借用遍历（§8.4 `UniqueMove` 元素） | `forStmt`（`:2683-2721`，替换 `isGcPathExpr` 与删除 `// TEMP(T16)`） | `peelLastGcEdge`（含顶层 `isStrongGc`）命中且当轮 `rt.isUniqueAt(elemPlace)` 为真 → 在当轮 `rt.enter()` 作用域 `rt.decl` 登记 `Read`；复制型元素（`i64`/`String`/`gc U`/`char`）不登记 |

### 5.2 五类写检查点（交接单 §4）→ `gen.ts` / `jrt.ts` 织入点

| # | 写检查点类别 | 织入位置 | 协议细节 |
| :-: | :--- | :--- | :--- |
| 1 | 覆写 O 的字段（含强 `gc` 字段、写 `null`） | `gen.ts` `assign`（`op === "="`）→ `jrt.gcAssignWrite` | 先 `gv(rhs)` 存临时槽（触发右值 `retain`）→ `gcWriteCheck(O)`（失败同步回滚临时槽）→ 写入 → 释放旧值（`GC-D5`） |
| 2 | 经 O 写入内联字段、定长数组、容器元素、独占 `heap` 子位置（`g[i] = v`、`g.f.x = v`、`g.items[i] = v`、`g.f op= v`） | `gen.ts` `assign`（`index` → `jrt.gcIndexSet`；字段 → `jrt.gcAssignWrite`；`op=` → `jrt.gcCompoundAssign`） | 沿 `LValue` 找 `lastGcIdx` 得 O；`op=` 遵循 `core/02 §3.1 #7` 先读守卫算新值（自定义算符）→ 释读守卫 → 写检查点 → 写 |
| 3 | `*g = rhs` / `*g op= rhs` 原位整值覆写 | `gen.ts` `assign`（`lastGcIdx` 为 `deref` 且末尾）→ `jrt.gcAssignInPlace` / `jrt.gcCompoundAssign` | `gcOverwriteInPlace` 内置 `gcWriteCheck(O)`，失败回滚右值临时，成功保身份/`rc`/弱项 |
| 4 | `take()`（`g.slot.take()`、`mem.take(mut g.slot)`） | 方法形式走 `call`（`T?.take()` → `Reserve → Write` 守卫于 O）；`mem.take` 走 `arg(mut)`（`Reserve → Write` 守卫于 O） | 在置空并返回旧值前查 `KB` 独占 |
| 5 | 进入 `mut` 借用（`mut self` 方法、`mut` 传参、`fn[mut x = g.f]`） | 同 §5.1 第 1、3、6 类 | `gcEnterGuard(O, "Reserve")` + `gcUpgradeGuard`（或闭包直进 `"Write"`）本身即独占检查 + 登记 |

- **持写守卫自身写入不冲突**：`mut self` 方法内 `self.x = ...` 与 `mut` 形参 `n.x = ...` 的静态类型均非 `gc`，`peelLastGcEdgeInLValue` 返回 `null`，不发 `gcWriteCheck`；只有经 `gc` 引用（别名、闭包捕获的 `gc` 引用）的写入才过检查点。
- **普通读出不加检查**：`val x = g.n`、`val s = g.title`、`val a = *g`、`g.x + 1` 仅按值读取，不进入 §5.1 / §5.2。

### 5.3 交接单 §3 末段边界读法核对结论（已获验收线确认）

- **结论：传栈局部 `foo(g)`（`g: gc T`）与窄化栈局部 `if p != null`（`p: gc? T`）均不织守卫，分支内穿透写 `p.x = 1` 照常过写检查点。**
- **规范与代码依据**：`next/03 §8.6` 第 1 条引理 W（O 是路径上最后一条共享边进入的对象；栈局部不跨 `gc` 边），以及现行正例 `compiler/tests/spec_corpus/E0106/E0106-P19.jn:24-26`（`if opt != null { opt.x = 4 }`）。

---

## 6. 轨迹回放设计（20 / 20 全执行，0 跳过）

1. **`smallWorld` 配置读取**：直接从 `formal/vectors/gc_rc_guard_traces.json` 读出 `rcMax`（4）、`genMax`（2）、`kbReadMax`（2），传给 `new Runtime(100_000, { gcRcMax, gcGenMax, gcKbReadMax })`。
2. **`maxGuards` 处理**（已获验收线确认）：`smallWorld.maxGuards`（2）是 TLA+ 有限状态模型边界参数，**不是运行期上限**，`gc_rt.ts` / `RuntimeOptions` 不设守卫深度上限；回放每步断言 `snap.activeGuardCount === st.expectObserve.activeGuardCount`（且验证其 `<= vec.smallWorld.maxGuards`）。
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

### 7.2 全量含 `gc` 的 `-P` 规范语料逐条核对（实测 33 个 `.jn` + 2 个配对 `.jni` = 35 个文件）

全仓检索 `compiler/tests/spec_corpus/**/*-P*.{jn,jni}` 匹配 `\bgc\b` 的全部 35 个文件逐条核对如下：

| # | 文件路径（相对于 `compiler/tests/spec_corpus/`） | 当前 `exec` 状态 | 织入 `KA/KB` 后预计影响与依据 |
| :-: | :--- | :--- | :--- |
| 1 | `E0106/E0106-P19.jn` | 真执行 | **不受影响（保持通过）**：字段/下标/`mut self`/`mut *g`/`*g = rhs`/`*num += 1` 均无并发别名冲突；`if opt != null { opt.x = 4 }` 栈局部窄化不织守卫 |
| 2 | `E0106/E0106-P20.jn` | `// exec: skip jrt 未实现 StaticDecl 代码生成（台账 D274）` | **不受影响（维持 skip，归 D274）** |
| 3 | `E0106/E0106-P21.jn` | 真执行 | **不受影响（保持通过）**：别名 `type G = gc Node` 顺序写字段，无并发借用冲突 |
| 4 | `E0106/E0106-P22/case.jn` | 真执行 | **不受影响（保持通过）**：跨模块 `gc a.S` 顺序写字段，无并发借用冲突 |
| 5 | `E0106/E0106-P23/case.jn` | `// exec: driver 含泛型辅助函数 set_box（set_x / use_all 已真执行）` | **不受影响（保持通过）**：`set_x` / `use_all` 顺序写字段，无并发借用冲突 |
| 6 | `E0106/E0106-P23/case.jni` | 配对蓝图声明文件（无独立 `exec`） | **不受影响（仅声明，不改静态规则）** |
| 7 | `E0205/E0205-P4.jn` | 真执行 | **不受影响（保持通过）**：`new gc fn[copy g]` 为复制捕获不挂守卫，`cb1()` 内 `g.count += 1` 无活跃读/写守卫 |
| 8 | `E0208/E0208-P2.jn` | 真执行 | **不受影响（保持通过）**：`*g` 按值读出 `i64`，普通读出不挂守卫 |
| 9 | `E0208/E0208-P3.jn` | 真执行 | **不受影响（保持通过）**：`*g` 按值 retain 读出 `String`，不挂守卫 |
| 10 | `E0208/E0208-P4.jn` | 真执行 | **不受影响（保持通过）**：`g.n` 按值读出 `i64`，不挂守卫 |
| 11 | `E0213/E0213-P2.jn` | 真执行 | **不受影响（保持通过）**：仅含 `gc(weak)` 与空 `drop` 钩子，无 `gc` 借用冲突 |
| 12 | `E0215/E0215-P1.jn` | 真执行 | **不受影响（保持通过）**：`val t = d.title` 普通读出，不挂守卫 |
| 13 | `E0215/E0215-P2.jn` | 真执行 | **不受影响（保持通过）**：`count(d.items)` 调用完即释 `Read` 守卫；随后 `for x in d.items` 为 `i64` 复制型元素不挂守卫 |
| 14 | `E0215/E0215-P3.jn` | `// exec: skip async 执行归 M6` | **不受影响（维持 skip，归 M6）** |
| 15 | `E0215/E0215-P4.jn` | 真执行 | **不受影响（保持通过）**：`d is Btn(b)` 下转型为 retain 复制绑定不挂守卫，`d.show()` 无别名写冲突 |
| 16 | `E0307/E0307-P1.jn` | 真执行 | **不受影响（保持通过）**：栈局部 `g.weak()` 走 `GcRef` 内建闭集，不挂守卫 |
| 17 | `E0335/E0335-P2.jn` | 真执行 | **不受影响（保持通过）**：`d.show()` 单次虚调用无别名写冲突 |
| 18 | `E0335/E0335-P3.jn` | 真执行 | **不受影响（保持通过）**：仅声明 `OkHost` 与局部变量 `null`，无 `gc` 冲突 |
| 19 | `E0339/E0339-P50.jn` | 真执行 | **不受影响（保持通过）**：`xs.len()` 退出后才 `xs[0] = 7`；`up` 为栈局部窄化不挂守卫；`c.read()` 与 `(*g).weak(1)` 顺序执行无冲突 |
| 20 | `E0345/E0345-P105.jn` | 真执行 | **不受影响（保持通过）**：只做 `null` 分支、`g.weak()`、`drop local` 与 `??` |
| 21 | `E0353/E0353-P1.jn` | 真执行 | **不受影响（保持通过）**：仅构造空 `gc(weak) Node` 并与 `null` 判等 |
| 22 | `E0515/E0515-P42.jn` | `// exec: driver 含泛型辅助函数（good 已真执行）` | **不受影响（保持通过）**：传栈局部 `a`/`b`/`d`/`cb`（`gc` 引用本身），不挂守卫 |
| 23 | `E0515/E0515-P43.jn` | `// exec: driver 含泛型辅助函数（good 已真执行）` | **不受影响（保持通过）**：传栈局部 `g: G` / `w: W`，不挂守卫 |
| 24 | `E0515/E0515-P44/case.jn` | 真执行 | **不受影响（保持通过）**：传栈局部 `local_g` / `pkg_g`，不挂守卫 |
| 25 | `E0515/E0515-P45/case.jn` | `// exec: driver 含泛型辅助函数 mk（run_mk 已真执行）` | **不受影响（保持通过）**：`mk<Node>(n)` 内调栈形参 `g.weak()`，不挂守卫 |
| 26 | `E0515/E0515-P45/case.jni` | 配对蓝图声明文件（无独立 `exec`） | **不受影响（仅声明，不改静态规则）** |
| 27 | `E0515/E0515-P46.jn` | 真执行 | **不受影响（保持通过）**：`g.s.len()` 单次只读方法调用无别名写冲突 |
| 28 | `E0520/E0520-P2/case.jn` | 真执行 | **不受影响（保持通过）**：`b.v.x` 普通字段读出，不挂守卫 |
| 29 | `E0520/E0520-P3/case.jn` | 真执行 | **不受影响（保持通过）**：仅调用 `pure_add(2, 3)`，未触及 `gc` |
| 30 | `E0520/E0520-P3/lib/unused_gc.jn` | 辅助依赖模块（未被 `case.jn` 导入，无独立 `exec`） | **不受影响（不被执行）** |
| 31 | `E0713/E0713-P2.jn` | `// exec: skip jrt 未实现 StaticDecl 代码生成（台账 D274）` | **不受影响（维持 skip，归 D274）** |
| 32 | `W0308/W0308-P2/case.jn` | 真执行 | **不受影响（保持通过）**：`ok()` 返回常量 `1` |
| 33 | `W0308/W0308-P3/case.jn` | `// exec: skip 正例构造闭包捕获强环，窗口 2 域结束按残余 gc 对象判 fail（台账 T17，随 S2.7 落地后备追踪后转真跑）` | **不受影响（维持 skip，归 T17 / S2.7）** |
| 34 | `W0308/W0308-P4/case.jn` | 真执行 | **不受影响（保持通过）**：`bind_weak` 写 `c.on_event` 时无活跃借用守卫 |
| 35 | `W0308/W0308-P5/case.jn` | 真执行 | **不受影响（保持通过）**：仅判空栈结构体字段 `n.a == null && n.b == null` |

汇总（35 个文件 = 33 `.jn` + 2 `.jni`）：
- 真执行（含 `exec: driver` 入口真执行）：**28 个 `.jn`** → 全部保持通过（**0 条转故障**）；
- 维持既有 `exec: skip`：**4 个 `.jn`**（`E0106-P20`、`E0215-P3`、`E0713-P2`、`W0308-P3`）；
- 无独立执行的辅助/蓝图文件：**3 个**（`E0106-P23/case.jni`、`E0515-P45/case.jni`、`E0520-P3/lib/unused_gc.jn`）。

### 7.3 `exec_tests.ts` 与 35 号 `A16` 核对

1. **`exec_tests.ts` 既有 `S2.4-3` 用例**：
   - `gc_overwrite_weak_c15.jn`、`gc_fn_and_dyn.jn`、`gc_for_desugar.jn`（均为复制型 `for` 元素：`i64`、`gc Node`、`char`，不挂 `KB`）→ **全部保持通过**；
   - `t16_window1a_alias_clear.jn` 与 `t16_window1b_for_unique_clear.jn`（`T16` 锁定探针）→ 按交接单 §8 改为断言 `kind === "fault"` 且 `fault === "RUNTIME_BORROW_VIOLATION"`。
2. **35 号 `A16-P1` / `A16-N1`**：
   - `A16-P1`：`root.children.push(own child)`（`Reserve → Write` 调用后即释）与 `root.children.len()`（`Read` 调用后即释）无别名冲突，出口两对象仍各析构 1 次 → **保持通过**；
   - `A16-N1`：`keep.push(n.clone())` 无 `gc` 守卫 → **保持通过**（`REFCOUNT_OVERFLOW` 且 `rc === 8`）。

---

## 8. 实施分批、新增用例矩阵、8 刀撤回变异与批次 Fuzz 规划

1. **实施批次**：
   - **批 1（先红）**：先落地 20 条轨迹回放（跑红 `S2.5` 10 条）、`T16` 两条探针切 `RUNTIME_BORROW_VIOLATION` 跑红、以及下方全部源码正反例，记录先红数字；
   - **批 2（运行时本体与接线）**：实现 `gc_rt.ts` 侧表/守卫栈/原语（含 `gcUpgradeGuard`）、`jrt.ts` 薄接线（含 `gcEnterMethodGuard`）、`run.ts` 域结束断言、删除 `gc_rt.ts` `// TEMP(T16)`，验证 `jrt_tests` 20 条轨迹全绿；
   - **批 3（生成器织入与退役 `T16`）**：实现 `gen.ts` `peelLastGcEdge`（含 `OptChainExpr` 与 `FC-13`）/ `emitGcPlaceAnchor` / `resolveMethodSelfMode` 与 7 类借用 + 5 类写检查点织入（求值即获取 + `mut` 预订 + 入口升级），删除 `gen.ts` `// TEMP(T16)`；改 `next/08` line 233 并跑 `diag-sync`；更新台账 `T16` 退役与 `regression_catalog.md`；
   - **批 4（G4 提交态自检与 8 刀撤回变异）**：在 `/tmp` 导出副本逐刀执行 8 刀独立撤回变异，确认全数变红后跑全量门禁与批次 fuzz。
2. **新增源码层正反例矩阵（全部正例内置 `jenny check` 零诊断前置校验）**：
   - 7 类借用与 5 类写检查点：每类至少 1 正例（无冲突、守卫释放后 `rc` 回落）+ 1 反例（别名写入或冲突登记报 `RUNTIME_BORROW_VIOLATION`）；
   - **求值时序与 `mut` 预订专项**：
     - 正例：`g.items.push(g.items.len())`（外层 `Reserve` 放行内层只读 `len()`，退出后升级 `Write` 成功）；
     - 正例（**后面实参断开上游边保活**）：`owner.child.m(kill_child_via_alias())` 与 `owner.child.items.push(kill(mut *owner))`（后者 `kill` 把 `owner.child` 置 `null`，断言不报 UAF、写入读出正确且 `child` 恰好析构一次）；
     - 反例：`f(*g1, bar(mut *g2))`、`g1.items.push(clear(mut *g2))`、`g1.items.extend_from(g2.items)`、`f(mut *g1, *g2)`（均断言 `RUNTIME_BORROW_VIOLATION`）；
   - **两跳 `KA` 保活正例（`T13` 源码版）**：`owner.child.m()` 方法体内经别名把 `owner.child = null`，断言不报故障、读值正确、退出后 `child` 精确析构 1 次；
   - **窄化后写同对象其他字段反例**：`if g.opt != null { g.n = 1 }` 断言 `RUNTIME_BORROW_VIOLATION`；
   - **`match` 臂守卫与 `&&` 链模式借用专项**（各 1 正例 + 1 反例）：
     - `match *g { Arm(v) if check_ok(v) -> ... }`（正例：臂守卫为假释放守卫后下一臂或后续写 `g` 通过；反例：臂守卫内经别名写 `g` 报 `RUNTIME_BORROW_VIOLATION`）；
     - `if g.child is some(c) && check_ok(c) { ... } else { g.child = null }`（正例：右侧为假退出守卫后 `else` 写 `g.child = null` 通过；反例：右侧内经别名写 `g.child = null` 报 `RUNTIME_BORROW_VIOLATION`）；
   - **`OptChainExpr` 专项**：`if g.opt?.f != null` 与 `if p?.f != null` 正反例；
   - **读计数溢出反例**：测试注入 `gcKbReadMax = 2` 断言 `BORROW_COUNT_OVERFLOW`；
   - **域结束残留守卫断言**：单测人为制造未释守卫，确认 `runOneInner` / `endGcDomain` 判 `fail` 并报告残留守卫。
3. **8 刀独立撤回变异清单（`/tmp` 导出副本逐刀验证变红）**：
   - **M1 撤回 `KA`**（保留 `KB`）：`T13` 回放与两跳保活正例报 UAF；
   - **M2 撤回 `KB`**（保留 `KA`）：`T18` / `T20` 回放与 `T16` 两条探针漏报 `RUNTIME_BORROW_VIOLATION`；
   - **M3 撤回 `KB` 失败回滚 `KA`**：`T16` / `T17` 回放计数不符 / 收尾残余对象；
   - **M4 撤回 `*g = rhs` 写检查点**：对应反例漏报；
   - **M5 撤回可空窄化守卫**：`T20` 回放与 `T16` 窗口 1a 探针漏报；
   - **M6 撤回 `UniqueMove` 元素 `for` 读登记**：`T16` 窗口 1b 探针漏报；
   - **M7 撤回非正常出口（`break` 或 `?`）守卫释放**：§6 域结束断言判 `fail`；
   - **M8 撤回 `mut` 接收者/实参的只读预订（只在调用入口登记写）**：`g1.items.push(clear(mut *g2))` 反例漏报（且 `owner.child.items.push(kill(mut *owner))` 报 UAF）。
4. **批次 Fuzz 种子规划**：
   - 经检 `docs/tests/fuzz_seeds.json` 不含 `343377000`，且批次表 `docs/orchestrator/batches/B-20261128-s2-5-gc-ka-kb-guards/fuzz_seeds.json` 尚未建立；
   - 实施阶段拟取本批次号段 `[343377000, 343378000)` 首号 **`343377000`** 跑 `node tools/fuzz.ts --n 3000 --seed 343377000 --show 0`，并新建批次 `fuzz_seeds.json` 登记（`phase: "IMPLEMENTING"`），绝不修改全局 `docs/tests/fuzz_seeds.json`。
5. **规模评估**：预计净增核心代码 ~460 行 + 测试 ~460 行，边界清晰、模块解耦，单轮实施可完整收敛，**无需拆单**。

---

## 待用户裁定项

无。

---

## 请验收线确认项（已按首轮核对意见收口）

1. **交接单 §3 末段边界读法** → **已确认同意**：传 `gc` 引用本身 `foo(g)` 与窄化栈局部 `if p != null` 均不织守卫，分支内 `p.x = 1` 照常过写检查点（`next/03 §8.6` 引理 W、`E0106-P19`）。
2. **默认只读实参与调用级守卫获取时机** → **已按核对意见修订**：① 默认只读实参不对 `TrivialCopy` 开例外（已确认同意）；② 改为“求值即获取（只读直进 `Read`、`mut` 先进 `Reserve`）、调用入口经 `gcUpgradeGuard` 升级为独占 `Write`”（见 §3.1～§3.3、`FC-6`、§5.1、§8 M8）。
3. **守卫载体与新时序严格 LIFO** → **已确认并重写 LIFO 论证**：`GcGuardV` 独立值种类复用既有 RAII 通道、栈闭包挂 `HfnV.env`（复制剥离）；新时序下内层调用守卫在外层入口升级前即释放，`guardVars` 按获取序收集、逆序释放（见 §3.3）。
4. **`for` §8.4 `UniqueMove` 与模式借用判定** → **已确认同意**：复用 `rt.isUniqueAt` / `rt.storage`，与 `bindPayload` 保持单一真值源。
5. **`next/08` 措辞补齐与 `diag-sync`** → **已确认同意**：按用户拍板选 A 仅补“`gc` 访问侧表同普通对象通道”，同批跑 `diag-sync` 刷新 `registry.gen.ts`，保证四个 `*-check` 零漂移。
6. **`smallWorld.maxGuards` 处理** → **已确认同意**：仅作模型边界参数，不设运行期上限，回放逐拍断言 `activeGuardCount`。

---

## 9. 实施落地记录、核对补充落实与全量实测（提交 `7be2dd26`）

### 9.1 第 0 步核对补充逐条落实

1. **窄化守卫范围对齐 `decl_check` `placeKey`**：`gen.ts` `isNarrowPlacePath` 仅接受 `IdentExpr` / `SelfExpr` / `FieldExpr` 链，排除 `OptChainExpr`；`if g.opt?.f != null { g.n = 2 }` 实测为普通判空读取不挂窄化守卫、写入 `g.n = 2` 通过；`foo(g.opt?.f)` 与 `foo(p?.f)` 作为借用实参正反例各 2 条均通过。
2. **`T?.take()` 统一走 `Reserve → Write`**：`resolveMethodSelfMode` 对 `TypeNullable` 的 `.take()` 返回 `"Reserve"`，经 `gcUpgradeGuards` 在调用入口升级为 `"Write"`；直接写登记只用于栈闭包 `fn[mut x = g.f]` 与轨迹 `EnterGuardFromSlot(Write)`。
3. **用户可见整对象粒度与只读标量实参反例补锁**：`exec_tests.ts` #114 已锁定 `mem.swap(mut g1.a, mut g2.b)`、`take_mut_and_ro(mut g1.a, g2.b)` 与 `g1.set_val(g2.x)` 三条零诊断反例均报 `RUNTIME_BORROW_VIOLATION`（静态检查器对同绑定名 `g` 的前两例已直接报 `E0106`，经别名 `g1`/`g2` 过检后由运行期 `KB` 兜底拦截），并写入下方 `## 需留意事项（告知）`。

### 9.2 实施改动与修法性质清单

| 模块 / 文件 | 改动摘要 | 对应防线 / 行号 | 修法性质 |
| :--- | :--- | :--- | :--- |
| `compiler/runtime/gc_rt.ts` | 新增 `JN_GC_KB_READ_DEFAULT_MAX`（`0xffff_fffe`）、`GcGuardMode`、`GcAccessEntry`、`GcGuardV`、`JnGcHeapDomain.{kbReadMax,accessTable,activeGuards}`、`GcDomainEndReport`；实现 `gcEnterGuard`（`:431`）、`gcUpgradeGuard`（`:494`）、`gcExitGuard`（`:526`）、`gcWriteCheck`（`:573`）；`gcOverwriteInPlace`（`:605`）接入 `gcWriteCheck`；`endGcDomain`（`:242`）快照 `leakedGuards` 与 `residualAccessCount`；删除 `gcPlaceLoc` 的 `// TEMP(T16)` | `GC-D5`～`GC-D9`、`FC-1`、`FC-2`、`FC-4`、`FC-12` | **根本解决**（退役 `T16`；零 `verify/`/`sema/`/`backend/` 依赖、零模块级可变状态） |
| `compiler/runtime/jrt.ts` | 新增 `gcKbReadMax` 透传、`gcRefVal` / `gcPlaceLoc` / `gcEnterGuard` / `gcUpgradeGuard` / `gcUpgradeGuards` / `gcExitGuard` / `gcEnterMethodGuard` / `gcWriteCheck` / `gcAssignWrite` / `gcAssignInPlace` / `gcIndexSet` / `gcCompoundAssign` / `isUniqueAt` / `stackFn` 薄接线；`gc_guard` 接入 `dropValue` / `storage` / `copy`；`HfnV(stackGuard)` 在 `copy` / `retBinding` 剥离 `env` | `FC-3`、`FC-5`、`FC-7`、`FC-10`、`FC-16`（零新增直接写存储） | **根本解决**（单一 RAII 通道，零平行释放表） |
| `compiler/src/backend/js/gen.ts` | 统一引理 W O 定位 `peelLastGcEdge`（`:5128`）、`peelGcForIter`、`peelLastGcEdgeInLValue`、`emitGcSuffixFromObj`、`resolveMethodSelfMode`（`:5294`）、`tryEmitGcDirectAssign`（`:5502`）、`extractGcNarrowTarget`（`:5566`）、`emitGcPatGuardIfBorrowed`（`:5597`）；接入全 6 条调用路径 + `Reserve → Write` 升级 + 模式臂守卫/`&&` 先退守卫再走 `else` + 栈闭包借用捕获 + `forStmt` §8.4 `UniqueMove` 每轮读登记；删除 `isGcPathExpr` 与 `// TEMP(T16)`；**顺手同源修复**：`forStmt` `continue` 内层深度 `lp.outer + 1 → lp.outer` 使 `continue` 正确退出每轮 `rt.enter()` 作用域 | `GC-D5`～`GC-D9`、`FC-5`～`FC-11`、`FC-13` | **根本解决**（退役 `T16`；`forStmt` `continue` 深度为同源根本修复） |
| `compiler/src/backend/js/run.ts` | `runOneInner` 正常出口断言 `leakedGuards.length === 0 && residualAccessCount === 0`，否则判 `fail` 并报告残留守卫明细 | `FC-12` | **根本解决**（`T17` 保留不动） |
| `docs/design/specs/next/08_diagnostics_registry.md` | 按用户选 A 在 `BORROW_COUNT_OVERFLOW` 行（`:233`）补 `next/03 §8.6` 与「`gc` 访问侧表同普通对象通道」措辞；`diag-sync` 幂等，四 `*-check` 零漂移 | 用户裁定选 A | **根本解决** |
| `compiler/tests/runtime/{jrt_tests,exec_tests}.ts` | `jrt_tests.ts` 放开 20/20 轨迹全回放（0 跳过）+ 新增 #107 守卫原语单测；`exec_tests.ts` #112 切换 `T16` 双探针为 `RUNTIME_BORROW_VIOLATION` + 新增 #114～#121 共 8 组零诊断端到端矩阵 | `GC-D10` | **测试补齐** |
| `docs/ledger/compiler.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/orchestrator/batches/B-20261128-s2-5-gc-ka-kb-guards/fuzz_seeds.json` | 退役 `T16`（不动 `T17`）；更新 `E2`/`E18`/`E20`/`E23`/`E24` 实测基线；登记批次 fuzz 种子 `343377000` | 收口纪律 | **台账与清单同步** |

### 9.3 先红验证（G2）与全量提交态验证（G4）

- **批 1 先红（实现前）**：
  - `jrt_tests.ts`：红于 `T01#1 activeGuardCount`（`undefined !== 0`）及缺失守卫原语；
  - `exec_tests.ts`：红于 `probe_t16_alias_clear`（实得 `violation(UAF)` 而非 `fault(RUNTIME_BORROW_VIOLATION)`）。
- **提交态全量实测（`HEAD = 7be2dd26`）**：
  - `npm run typecheck`：**0 错误**；
  - 四个 `*-check`（`grammar-check` / `diag-check` / `attr-check` / `builtin-check`）：**全部通过，零漂移**（`diag-sync` 幂等）；
  - `cd compiler && node tools/regress.ts`：**42 / 42 项全部通过**（总耗时 207.5s）：
    - `E14`（35 号）：74 条，run `45/45`（含 `A16-P1` / `A16-N1`）；
    - `E16`（规范语料）：2780 条，run `2758/2758`（28 条含 `gc` 真执行正例全绿）；
    - `E18`（`jrt_tests.ts`）：**107 passed**（20/20 形式化轨迹全回放 0 跳过、`FC-16` 源码扫描通过、架构导入守卫通过）；
    - `E20`（`exec_tests.ts`）：**121 passed**（`T16` 双探针转 `RUNTIME_BORROW_VIOLATION` + 8 组 S2.5 端到端矩阵）；
    - `E23`（差分）：接受且干净 533 / 接受但未验证 225 / 健全性缺陷 **0（内存）/ 0（类型）** / 已知缺口 0；
    - `E24`（默认 fuzz `seed=1, n=1000`）：接受 106 / 健全性缺陷 **0 / 0**；
    - `E37`（模块级状态守卫）：15/15 一致（零新增模块级可变状态）；
    - `E42`（形式化预言机差分）：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
  - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**；
  - **批次独立 Fuzz**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 343377000 --show 0` → 2044 变异体、188,405 步、接受 322（干净 224 / 未验证 98）、拒绝 1722、R5b 0、健全性缺陷 **0（内存）/ 0（类型）**；
  - **影响面扫描（`impact_scan.ts`）**：`origin/develop` 对 `7be2dd26` → **可比 6606 / 6606 相同，新增拒绝 0，新增接受 0，其他变化 0**（完全命中第 0 步 `impact-predict`，`library/` 与 `benchmarks/` 零改动）；
  - **`docs_audit.ts`**：**失效链接 0 个（173 个文件）**（注：退出码 1 仅因基线既有 `MEMORY.md §1` 为 8.2 KB > 8.0 KB，本单未改 `MEMORY.md`）；
  - **G4 导出副本验证**：`git archive HEAD` 导出至 `/tmp` 独立目录跑 `jrt_tests.ts`（107 passed）与 `exec_tests.ts`（121 passed）全通过。

### 9.4 8 刀独立撤回变异实测（全在 `/tmp` `git archive HEAD` 导出副本执行）

| 变异 | 撤回内容（每刀只动一处） | 实测结果（必须变红） |
| :-: | :--- | :--- |
| **M1** | 撤回 `gcEnterGuard` 内 `KA`（跳过 `gcRetain` 与 `hasKa=false`，保留 `KB`） | **变红**：`jrt_tests.ts` `T05#5 (Retain) 故障名不符`；`exec_tests.ts` `pos_two_hop_ka_t13` 报 `violation: [UAF] 位置 gc Child#1 的存储已释放 @s25_timing_and_two_hop.jn:9:12` |
| **M2** | 撤回 `gc_rt.ts` `KB` 检查（`gcWriteCheck` / `gcEnterGuard` / `gcUpgradeGuard` 冲突短路，保留 `KA`） | **变红**：`jrt_tests.ts` `T17#3 (EnterGuardFromSlot) 故障名不符`；`exec_tests.ts` `probe_t16_alias_clear` 期望 `fault(RUNTIME_BORROW_VIOLATION)` 实得 `violation(UAF)` |
| **M3** | 撤回 `gcEnterGuard` 内 `KB` 失败时的 `KA` 回滚（移除 `obj.rc -= 1`） | **变红**：`jrt_tests.ts` `T16 清理后不得有残余对象` |
| **M4** | 撤回 `*g = rhs` 的写检查点（`gcOverwriteInPlace` 退回 `gcCheckAlive`、`gcAssignInPlace` 跳过 `gcWriteCheck`） | **变红**：`jrt_tests.ts` `T20#5 (WriteInPlace) 故障名不符`；`exec_tests.ts` `neg_deref_overwrite` 期望 `fault(RUNTIME_BORROW_VIOLATION)` 实得 `pass` |
| **M5** | 撤回可空窄化守卫（`gen.ts` `extractGcNarrowTarget` 恒返回 `null`） | **变红**：`exec_tests.ts` `neg_narrow_alias_null` 期望 `fault(RUNTIME_BORROW_VIOLATION)` 实得 `illtyped: null 不能定型为 i64` |
| **M6** | 撤回 `forStmt` §8.4 `UniqueMove` 读登记（注释 `<gc for guard>` 声明） | **变红**：`exec_tests.ts` `probe_t16_for_unique_clear` 期望 `fault(RUNTIME_BORROW_VIOLATION)` 实得 `violation(UAF)` |
| **M7** | 撤回非正常出口 `break` 的作用域展开（`BreakStmt` 跳过 `rt.unwindTo`） | **变红**：`exec_tests.ts` `test_all_non_normal_exits` 报 `fault: RUNTIME_BORROW_VIOLATION`（残留读守卫阻断后续 `h.opt = null`；另 #121 单独验证域结束残留守卫判 `fail`） |
| **M8** | 撤回 `mut` 接收者/实参的求值期 `Reserve`（跳过预订期 `KA`/`KB`，拖到 `gcUpgradeGuard` 调用入口才登记 `Write`） | **变红**：`exec_tests.ts` `pos_later_arg_severs_upstream` 报 `violation: [UAF] 位置 gc Child#4 的存储已释放 @s25_timing_and_two_hop.jn:98:3` |

### 9.5 `patch_census` 增减逐项说明

- 基线（`a75afd9d`）：`S=54 / F=22 / T=7 / R=282 / W=113 / K=39 / G=9`
- 本单（`7be2dd26`）：`S=57 / F=23 / T=7 / R=282 / W=114 / K=39 / G=9`
- 变化逐项说明：
  - **`T +0`、`R +0`、`K +0`、`G +0`**：零新增 AST 旁注表、零验收轮次补丁标记、零类级可变状态字段、零语法糖标记读取；代码内 `// TEMP(T16)` 已清零退役（`T17` 留待 `S2.7`）。
  - **`gen.ts` `W +1`（14→15）、`S +3`（9→12）、`F +1`（4→5）**：全部来自 `peelLastGcEdge` 内按 `FC-13` 失败关闭要求写的单处穷尽 `switch (cur.kind)`（其中显式列出 `case "IfExpr": case "MatchExpr": case "CatchExpr":` 返回 `null`、`default` 抛 `Unsupported`），并非按语法形状打散的补丁分派。

### 9.6 没做 / 交接

- 按交接单“不做什么”：`E-2`/`E-3` 静态消除与零计数借用优化（v0.3）、影子帧根布局 / `trace_fn` / `detach_fn` / 守卫点位调试审计报告（`S2.6`）、后备追踪 / 同步域结束第 2～7 步 / 退役 `T17`（`S2.7`）、`fuzz.ts` `gc` 算子均留待对应切片，本单未做。

---

## 10. 返工轮 1 修复与全量实测（提交 `b558eed9` / `6785c753` / `a94dd809`）

对照验收报告 [`2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md`](../../tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md) §5 返工清单，逐项关闭 `D-1`、`D-2`、`T-1`：

### 10.1 返工改动与修法性质

| 清单项 | 文件与改动摘要 | 修法性质 |
| :-: | :--- | :--- |
| **D-1**（健全性） | `compiler/src/backend/js/gen.ts` 新增 `peelGcForPrefix`，改写 `forStmt` 的 `gc` 借用遍历分支（`:2733-2828`）并给 `emitGcSuffixFromObj` 补可选预求值下标参数：外围仅求值一次稳定根（非位置根放进 `<gc for root>` 拥有槽持有至循环结束；简单局部/`self` 根免外围空作用域直接复用 `lp`）与路径中的静态下标表达式；每轮迭代在当轮 `rt.enter()` 内从稳定根重走 `gc` 边路径重新锚定当轮 `O`（`gcForObj`）与容器位置 `view`，再取 `len` 与第 `i` 槽，`UniqueMove` 元素读守卫挂在当轮 `O` 上 | **根本解决**（与 `next/03 §8.4` 脱糖严格对齐，彻底关闭两跳 `T16` 窗口 1b 同类悬垂） |
| **D-2**（出口释放） | `compiler/src/backend/js/gen.ts` 将 `forStmt` 区间 `for i in a..b`/`a..=b`（保留 `cont: step`）、`@safe` arena 切片 `for` 与 `forOwn` 的 `continue` 目标深度统一由 `${lp.outer} + 1` 改为 `lp.outer`（全文件清零 `${lp.outer} + 1`，与 `whileStmt` 和 `gc` 借用 `for` 一致） | **根本解决**（消除全部 `for` 形态 `continue` 漏退本轮作用域与漏释守卫） |
| **T-1**（锁测） | `compiler/tests/runtime/exec_tests.ts` 新增零诊断（`compileChecked`）用例 #122（H15 `p_two_hop_for_copy` 断言 `221n`、H14 `p_two_hop_for_unique` 断言 `221n` 与旧 `child` 弱引用失效、非位置根单次求值 `p_rvalue_root_eval_once`、当轮 `O` 读锁反例 `neg_two_hop_same_child_write`）与 #123（H01 `p_range_continue_guard`、闭区间 `p_range_incl_continue_guard`、H06 `p_gcfor_continue`、`p_forown_continue_guard`、`p_arena_for_continue_guard` 含循环后 `sl[0].kind = 9` 写检查） | **测试补齐**（锁住 M-D1 / M-D2 / 验收变异 A-4） |
| 文档与种子 | 同步 `docs/design/specs/tests/regression_catalog.md`（`E20` 123、`E24` 新种子）与批次 `fuzz_seeds.json`（登记 `343377002`，`phase: "IMPLEMENTING"`） | **清单同步** |

### 10.2 先红验证与提交态实测

- **返工先红（实现前跑 #122 / #123）**：`exec_tests.ts` 红于 `p_two_hop_for_copy`（实得 `violation: [UAF] 位置 gc NBag#1 的存储已释放`）。
- **提交态全量实测（`HEAD = a94dd809` / 代码态 `6785c753`）**：
  - `npm run typecheck`：**0 错误**；
  - `cd compiler && node tools/regress.ts`：**42 / 42 项全部通过**（`E18` 107 passed、`E20` **123 passed**、`E23` 接受且干净 533 / 未验证 225 / 健全性缺陷 **0 / 0**、`E24` 默认 0 / 0、`E37` 15/15、`E42` 120/120 & 198/198）；
  - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**；
  - **验收留出探针复跑**：`docs/tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/` 全部 18 组探针符合期望——其中原失败项 `h01.jn` `range_continue_guard`（H01）、`h03.jn` `p_gcfor_continue`（H06）与 `p_two_hop_for`（H14）、`h04.jn` `p_two_hop_for` / `p_two_hop_for_copy`（H14 / H15）、`h05.jn` `p_two_hop_for_copy`（H15 `assert(s == 221)`）**全部 pass**；
  - **批次新种子 Fuzz**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 343377002 --show 0` → 2051 变异体、356,044 步、接受 345（干净 247 / 未验证 98）、拒绝 1706、R5b 0、健全性缺陷 **0（内存）/ 0（类型）**；
  - **`patch_census.py compiler`**：`S=57 / F=23 / T=7 / R=281（较首轮 -1）/ W=114 / K=39 / G=9`，无任何新增噪声。

### 10.3 返工 G4 与 4 刀独立撤回变异实测（`/tmp` `git archive a94dd809` 导出副本）

| 变异 | 撤回内容（每刀只动一处） | 实测结果（必须变红） |
| :-: | :--- | :--- |
| **G4 干净导出** | 无改动 | `jrt_tests.ts` **107 passed**，`exec_tests.ts` **123 passed** |
| **M-D1** | `gen.ts` `forStmt` gc 分支将 `O`（`gcForObj`）与 `view` 锚定改回循环外一次 | **变红**：`exec_tests.ts` `p_two_hop_for_copy` 实得 `violation: [UAF] 位置 gc NBag#1 的存储已释放` |
| **M-D2-range** | `gen.ts` 区间 `for` `inner: lp.outer` 改回 `${lp.outer} + 1` | **变红**：`exec_tests.ts` `p_range_continue_guard` 实得 `fault: RUNTIME_BORROW_VIOLATION`（写入 `Holder#2` 与残留窄化守卫冲突） |
| **M-D2-arena** | `gen.ts` `@safe` arena 切片 `for` `inner: lp2.outer` 改回 `${lp2.outer} + 1` | **变红**：`exec_tests.ts` `p_arena_for_continue_guard` 实得 `fault: RUNTIME_BORROW_VIOLATION: Arena 对象 #1[0] 存在冲突的活跃读/写借用，写入被拒` |
| **M-T1（A-4）** | `gen.ts` gc 借用 `for` `inner: lpGc.outer` 改回 `${lpGc.outer} + 1` | **变红**：`exec_tests.ts` `p_gcfor_continue` 实得 `fault: RUNTIME_BORROW_VIOLATION`（写入 `Bag#1` 与残留读守卫冲突） |

---

## 需留意事项（告知）

- **D-1 行为口径（经 `gc` 路径的 `for` 每轮按路径重读）**：按 `next/03 §8.4` 脱糖语义，经 `gc` 路径的 `for` 遍历仅在循环外求值一次稳定根（非位置根放进拥有槽持有至循环结束）与路径中的静态下标，**每轮迭代从稳定根重新走过 `gc` 边路径并重新锚定当轮 `O` 与容器位置**；循环体替换上游 `gc` 边（如 `o2.child = mk_bag(...)`）后，当轮 `UniqueMove` 元素的旧宿主凭当轮 `KA` 保活至本轮结束析构，后续各轮遍历新容器（复制型元素如 H15 `s == 221` 与基线一致）。
- **用户可见整对象粒度冲突行为（已配反例锁死）**：
  1. 经 `gc` 路径可空窄化后写同一对象的其他字段（`if g.opt != null { g.n = 1 }`）按 `core/05 §7` 第 7 行整对象粒度报 `RUNTIME_BORROW_VIOLATION`（`exec_tests.ts` #116 `neg_narrow_same_obj_other_field`）；
  2. 访问登记按整个托管对象计，同一 `gc` 对象在一次调用里借两个不同字段（同绑定名 `mem.swap(mut g.a, mut g.b)` / `f(mut g.a, g.b)` 由静态 `E0106` 直接拦截，经别名 `mem.swap(mut g1.a, mut g2.b)` / `take_mut_and_ro(mut g1.a, g2.b)` 由运行期报 `RUNTIME_BORROW_VIOLATION`，`exec_tests.ts` #114）；
  3. 默认只读标量实参同样登记读守卫（不做 `TrivialCopy` 例外），别名写法 `g1.set_val(g2.x)` 在调用入口升级 `mut self` 预订时报 `RUNTIME_BORROW_VIOLATION`（`exec_tests.ts` #114 `neg_ro_scalar_arg_conflict`）。
- **全 `for` 分支 `continue` 深度统一修复（D-2 & T-1）**：`gen.ts` 区间 `for`（`..`/`..=`）、`@safe` arena 切片 `for`、`for own` 与 `gc` 借用 `for` 四处 `continue` 内层深度已全部统一为 `lp.outer`，并由 `exec_tests.ts` #123 与 `/tmp` 撤回变异 M-D2-range / M-D2-arena / M-T1（A-4）锁死。
- **`S2.4-1` 任务日志 §4.2 笔误厘清**：`S2.4-1` 任务日志 §4.2 第 5 类曾把栈局部 `if p != null { p.x = 1 }` 列为窄化守卫写法，已按 `next/03 §8.6` 引理 W 与现行正例 `E0106-P19.jn` 厘清栈局部窄化不织守卫，只对分支内 `p.x = 1` 走写检查点。
- **`next/08` 措辞同步说明**：按用户拍板选 A 在 `docs/design/specs/next/08_diagnostics_registry.md:233` `BORROW_COUNT_OVERFLOW` 行补 `next/03 §8.6` 与「`gc` 访问侧表同普通对象通道」；经实跑 `diag-sync` 输出幂等（`registry.gen.ts` 无需改动，四个 `*-check` 全部零漂移）。
- **范围边界**：`fuzz.ts` 生成器暂未加 `gc` 算子（后续排期）；`T17` 过渡窗口留待 `S2.7` 退役，本单未动；`MEMORY.md §1` 体积 8.2 KB 为基线既有状态，本单未触碰 `MEMORY.md`。

---

## 流程摩擦

无。
