# T-20261126-builtin-size-index-faults：内建尺寸 / 下标参数统一故障规则（G-37 + D278 + D279，退役 T14）

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261126-builtin-size-index-faults.md`](../../handoff/T-20261126-builtin-size-index-faults.md)（用户 2026-11-26 裁定 [`G-37`](../../ledger/spec_gap_ledger.md)；台账 [`D278`](../../ledger/compiler.md#d278)、[`D279`](../../ledger/compiler.md#d279)，退役临时措施 `T14`）
- **分支和起点：** `T-20261126-builtin-size-index-faults`，基线 `origin/develop` @ `59a0b130`（独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261126-builtin-size-index-faults`，主工作区零改动）
- **修法性质汇总：** 根本解决 4 项、临时补丁 0 项、新登记临时措施 0 项、已退役临时措施 1 项（`T14`）

## 第 0 步：全量清点、引用定位、单一入口设计与定码核查

### 0.1 内建与规范全部尺寸 / 下标参数清点表

逐一核查全部 7 份 `library/builtin/*.jni`、`library/std/*.jni` 及现行/候选规范卷（`core/00`、`core/01`、`core/04`、`surface/02`、`surface/03`、`next/02`、`next/04`、`next/07`、`next/08`、`next/10`）：

| # | 接口 | 参数 | 类别 | 规范现状 | 检查器现状 | `jrt` 现状（基线 `59a0b130`） | 落地后结论 |
| :-: | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | `Vec<T>.with_capacity(cap: isize)` | `cap` | 尺寸（分配容量） | `vec.jni` 有 `requires cap >= 0`；`surface/03 §2` 未定故障码 | 仅核 `isize` 类型 | `jrt.ts:3826` 忽略 `cap`，不检查也不记录容量 | 经单一入口校验 `0 <= cap <= BUILTIN_ALLOC_CAP`，否则报 `BAD_LENGTH`；记录初始容量；补正反例 |
| 2 | `Vec<T>.reserve(mut self, additional: isize)` | `additional` | 尺寸（分配增量） | `vec.jni` 有 `requires additional >= 0`；`surface/03 §2` 写“触发故障”未定码 | 仅核 `isize` 类型 | `jrt.ts:2277` 遇负数报 `INDEX_OUT_OF_BOUNDS`，未查上限/溢出 | 经单一入口校验 `additional >= 0 && self.len() + additional <= BUILTIN_ALLOC_CAP`，否则报 `BAD_LENGTH`；更新容量；补正反例 |
| 3 | `Vec<T>.truncate(mut self, len: isize)` | `len` | 尺寸（非分配截断） | `vec.jni` 有 `requires len >= 0`；`surface/03 §2` 误写 `INDEX_OUT_OF_BOUNDS`（矛盾） | 仅核 `isize` 类型 | `jrt.ts:2293` 遇负数静默 `return`；`len >= self.len()` 无操作 | 经单一入口校验 `len >= 0`，`len < 0` 报 `BAD_LENGTH`；`len >= self.len()` 仍是无操作；消解 `surface/03 §2` 矛盾；补正反例 |
| 4 | `Vec<T>.insert(mut self, index: isize, own item: T)` | `index` | 下标（插入位置） | `vec.jni` 有 `requires 0 <= index && index <= self.len()`；`surface/03 §2` 写 `INDEX_OUT_OF_BOUNDS` | 仅核 `isize` 类型 | `jrt.ts:2310` 手写校验报 `INDEX_OUT_OF_BOUNDS` | 收敛至单一入口 `0 <= index <= self.len()`，越界报 `INDEX_OUT_OF_BOUNDS`（失败前释放 `own item`）；补正反例 |
| 5 | `Vec<T>.remove(mut self, index: isize) -> T` | `index` | 下标（移除位置） | `vec.jni` 有 `requires 0 <= index && index < self.len()`；`surface/03 §2` 写 `INDEX_OUT_OF_BOUNDS` | 仅核 `isize` 类型 | `jrt.ts:2330` 手写校验报 `INDEX_OUT_OF_BOUNDS` | 收敛至单一入口 `0 <= index < self.len()`，越界报 `INDEX_OUT_OF_BOUNDS`；补正反例 |
| 6 | `[]T.slice(self, start: isize, len: isize) -> []T` | `start`、`len` | 下标 + 尺寸 | `scalars.jni` 签名 `-> []T`，`requires 0 <= start && 0 <= len && start + len <= self.len()` | 签名返回裸 `[]T` | `jrt.ts:4497` 越界返回 `err(BoundsError)`、正常返回 `ok([]T)`（`D279`） | 修 `D279`：经单一入口先检 `len >= 0`（否则 `BAD_LENGTH`），再检 `0 <= start <= self.len()` 与 `start + len <= self.len()`（否则 `INDEX_OUT_OF_BOUNDS`），正常直接返回裸 `[]T`；补正反例 |
| 7 | `SlotBuf<T>.new(cap: isize)` | `cap` | 尺寸（分配容量） | `slots.jni` 有 `requires cap >= 0`；`surface/03 §3` 未定故障码 | 仅核 `isize` 类型 | `jrt.ts:3833` 把负数当 `0`、无上限检查 | 经单一入口校验 `0 <= cap <= BUILTIN_ALLOC_CAP`，否则报 `BAD_LENGTH`；补正反例 |
| 8 | `BumpArena.new(cap: isize)` | `cap` | 尺寸（首块容量） | `arena.jni` 缺 `requires`；`next/04 §3.4` 未定负 `cap`（`G-37`） | 仅核 `isize` 类型 | `arena_rt.ts:324` 按 `// TEMP(T14)` 报 `OUT_OF_MEMORY`，超上限钳位 | `arena.jni` 补 `requires cap >= 0`，`next/04 §3.4` 补规则；经单一入口校验 `0 <= cap <= BUILTIN_ALLOC_CAP` 否则 `BAD_LENGTH`；删除 `// TEMP(T14)` 并退役 `T14`；补正反例 |
| 9 | `BumpArena.alloc_slice_fill<T>(self, n: isize, fill: T)` | `n` | 尺寸（分配长度） | `arena.jni` 缺 `requires`；`next/04 §6.6` 写 `ARENA_SLICE_BAD_LENGTH` | 仅核 `isize` 类型 | `arena_rt.ts:620` 报 `ARENA_SLICE_BAD_LENGTH` | `arena.jni` 补 `requires n >= 0`；`next/04 §6.6` 与单一入口改报 `BAD_LENGTH`（`ARENA_SLICE_BAD_LENGTH` 并入退役）；补正反例 |
| 10 | `arena []T.at(self, i: isize)` / `arena(mut) []T.at(self, i: isize)` | `i` | 下标 | `arena.jni` 文档写越界 `INDEX_OUT_OF_BOUNDS`，蓝图缺 `requires` | 仅核 `isize` 类型 | `arena_rt.ts:718,724` 手写校验报 `INDEX_OUT_OF_BOUNDS` | `arena.jni` 补 `requires 0 <= i && i < self.len()`；收敛至单一入口报 `INDEX_OUT_OF_BOUNDS`；补正反例 |
| 11 | `new stack [n]T { fill: v }` | `n` | 尺寸（栈动态长度） | `next/07 §2 第 4 条` 写 `STACK_ALLOC_BAD_LENGTH` | `isize` 类型校验（`E0345`） | `jrt.ts:1334` 报 `STACK_ALLOC_BAD_LENGTH` | `next/07 §2 第 4 条` 改报 `BAD_LENGTH`（`STACK_ALLOC_BAD_LENGTH` 并入退役）；`allocStack` 走同一 `checkBuiltinSize` 入口；补正反例 |
| 12 | `seq[i]` / `seq[i] = v` / `s[i..j]`（`Vec`/`[]T`/`[N]T`/`String`/`str`/`literal`/`arena []T`/`arena str`） | `i`、`i..j` | 下标 / 区间切片 | `core/01 §2`、`next/04 §6.5–§6.6`、`next/08` 已定 `INDEX_OUT_OF_BOUNDS` | `E0711` 仅管 `uncheck` 围栏 | `jrt.ts` / `arena_rt.ts` 均报 `INDEX_OUT_OF_BOUNDS` | 不变，已核对一致（补边界对照确认） |
| 13 | `Vec`/`[]T`/`[N]T` 的 `get(i) -> T ! BoundsError`、`get_opt(i) -> T?` | `i` | 带错误通道 / 可空 | 签名显式返回 `! BoundsError` / `T?` | 签名检查 | 返回 `err(BoundsError.OutOfBounds)` / `null` | 不在本规则内，保持不变 |
| 14 | `String.slice`、`String.sub_string`、`str.slice` | `start`、`len` | 带错误通道（`! StrError`） | `string.jni`、`surface/03 §4` 显式 `! StrError` | 签名检查 | `jrt.ts:4464` 越界返回 `err(StrError.OutOfBounds)` | 不在本规则内，保持不变 |
| 15 | `SlotBuf.take(idx) -> T?`、`SlotBuf.is_occupied(idx) -> bool` | `idx` | 可空 / 布尔查询 | `slots.jni`、`surface/03 §3` 明文越界返回 `null` / `false` | 签名检查 | `jrt.ts:4317` / `slotTake` 越界返回 `false` / `null` | 不在本规则内，保持不变 |
| 16 | `Range<T>` / `RangeInclusive<T>`（`is_empty` / `contains`） | — | 非分配/非越界 | 纯区间比较 | 签名检查 | 不故障 | 不涉及尺寸/下标故障，保持不变 |
| 17 | `std.mem`（`swap` / `replace` / `take`） | — | 无尺寸/下标参数 | `library/std/mem/mod.jni` 无尺寸/下标参数（裸内存原语延后阶段 4 FFI） | 借用检查 | 正常执行 | 不涉及 |
| 18 | `std.math.clamp_i64(x, lo, hi)`、`std.net.connect_timeout(addr, timeout_ms)` | `lo <= hi`、`timeout_ms >= 0` | 非尺寸/下标（普通库契约） | `library/std/` 显式 `requires` | 契约检查 | 用户/标准库契约走 `CONTRACT_VIOLATION` | 不在内建尺寸/下标范围，保持 `CONTRACT_VIOLATION` |
| 19 | `std.fiber.channel`：`channel<T>(cap)`、`local_channel<T>(cap)`（vNext 未实现） | `cap` | 尺寸（通道容量） | `next/02 §7.1`（候选卷，尚未实现、未进 `library/builtin/`） | 未实现 | 未实现 | 归为尺寸类，未来随并发切片落地时按 G-37 统一报 `BAD_LENGTH`（本单不动未实现并发卷） |

清点结论：无归类争议，规范中除已登记的 `surface/03 §2` 矛盾（本单消除）外无与 G-37 相反的条文。

### 0.2 `STACK_ALLOC_BAD_LENGTH` 与 `ARENA_SLICE_BAD_LENGTH` 全仓引用分组

按“现行规范 / 编译器与运行时 / 语料与测试 / 历史文档（不改）”四组归类：

1. **现行规范与真值源（改）**：
   - `docs/design/specs/next/08_diagnostics_registry.md`：L227（`STACK_ALLOC_FAILED` 说明）、L236（`STACK_ALLOC_BAD_LENGTH` → 标退役）、L237（`ARENA_SLICE_BAD_LENGTH` → 标退役），新增 `BAD_LENGTH`（可恢复，现行）
   - `docs/design/specs/core/00_memory_model.md`：L601（表行 `STACK_ALLOC_BAD_LENGTH` → `BAD_LENGTH`）
   - `docs/design/specs/core/04_errors_and_effects.md`：§7.5 故障表新增 `BAD_LENGTH`、L490 `FaultCode` 枚举说明由 16 项改 15 项（`StackAllocBadLength`/`ArenaSliceBadLength` 换为 `BadLength`）
   - `docs/design/specs/next/07_stack_dynamic_alloc.md`：L57（§2 第 4 条 `STACK_ALLOC_BAD_LENGTH` → `BAD_LENGTH`）
   - `docs/design/specs/next/04_arena.md`：L298（§3.4 补 `BumpArena.new(cap)` 负 `cap`/超上限报 `BAD_LENGTH`）、L566（§6.6 `ARENA_SLICE_BAD_LENGTH` → `BAD_LENGTH`）、L665（汇总表 `ARENA_SLICE_BAD_LENGTH` → `BAD_LENGTH`）
   - `library/builtin/arena.jni`：L22/L25（方法文档表）与 L63/L66/L135/L155（补 `requires`）
   - `library/builtin/marker.jni`：L20 与 L112–113（`FaultCode` 枚举 `StackAllocBadLength`/`ArenaSliceBadLength` → `BadLength`，与 `next/08 §4` 15 个非退役故障 1:1 对齐）
   - `docs/design/specs/next/10_builtins_registry.md`：由 `builtin-sync` 重新生成
2. **编译器与运行时（改）**：
   - `compiler/src/diagnostics/registry.gen.ts`：由 `diag-sync` 重新生成
   - `compiler/src/sema/builtin_sync.ts`：L644–645（`FAULT_CODE_NAME_MAP` 同步 `BadLength: "BAD_LENGTH"`）+ 新增 `BUILTIN_PRECONDITIONS` 生成逻辑
   - `compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`：由 `builtin-sync` 重新生成
   - `compiler/runtime/jrt.ts`：L532/L1323/L1334（`new stack` 改用统一 `checkBuiltinSize` 报 `BAD_LENGTH`）+ 单一入口 `checkBuiltinPreconditions` + 修 `D278`/`D279`
   - `compiler/runtime/arena_rt.ts`：L324–326（删除 `// TEMP(T14)`，走 `checkBuiltinPreconditions`）、L606/L620（`alloc_slice_fill` 走 `checkBuiltinPreconditions` 报 `BAD_LENGTH`）、L713–725（`arenaPtrAt` 走 `checkBuiltinPreconditions`）
   - `compiler/tools/ref_exec.ts`：L68（`ARENA_CAPTURE_TAGS` 中 `ARENA_SLICE_BAD_LENGTH` → `BAD_LENGTH`）
3. **语料与测试（改）**：
   - `compiler/tests/builtins/run_tests.ts`：L770–817（`FaultCode` 15 变体断言与 `FaultCode.BadLength.name() == "BAD_LENGTH"`）
   - `compiler/tests/diagnostics/run_tests.ts`：L47–70（25 故障名统计，`PANIC_LEVELS.BAD_LENGTH === "可恢复"`，`STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH` 为 `undefined`）
   - `compiler/tests/runtime/exec_tests.ts`：L958–972（`new stack` → `BAD_LENGTH`）、L2668–2678（`b04` → `BAD_LENGTH`）
   - `compiler/tests/runtime/jrt_tests.ts`：L444–452（`new stack` → `BAD_LENGTH`）、L1843–1853（原 `T14` 负 `cap` 与 `alloc_slice_fill` → `BAD_LENGTH`）
   - `compiler/tools/arena_elide_diff.ts`：L1696（`e2e_b04_neg_len` → `BAD_LENGTH`）
4. **历史文档（只读不改）**：
   - `docs/design/specs/tests/`（推演报告）、`docs/design/memory/draft/`、`docs/log/`、`docs/tests/`、`docs/plan/`、`docs/memo/`、`docs/orchestrator/`、`library/archive/`。

### 0.3 `jrt` 单一入口设计（返工 R1 按实际代码行号对齐）

- **数据来源（零 `verify/` 依赖）**：`compiler/src/sema/builtin_sync.ts:680-788` 在 `builtin-sync` 时直接从 `library/builtin/*.jni` 各方法的 `requires` 契约生成结构化表 `BUILTIN_PRECONDITIONS`（`{ rules, ownArgs }`）到 `compiler/src/sema/builtins.gen.ts`；未识别的 `requires` 形态直接抛错（失败关闭，M6 实测），`ownArgs` 由形参模态自动派生供故障前统一释放 `own` 实参（不按方法名特判），`size_add_cap` 仅按 `ensures self.len() + ...` 识别（不按 `reserve` 方法名特判）。
- **规则分类（5 种确定性形态）**：
  1. `size_alloc`（`Vec.with_capacity`、`SlotBuf.new`、`BumpArena.new`、`BumpArena.alloc_slice_fill` 等）：经 `checkBuiltinSize` 校验 `0 <= v <= BUILTIN_ALLOC_CAP`，否则 `Fault("BAD_LENGTH")`；
  2. `size_add_cap`（`Vec.reserve`，由 `ensures self.cap() >= self.len() + additional` 识别）：经 `checkBuiltinSize` 校验 `0 <= v` 且 `selfLen + v <= BUILTIN_ALLOC_CAP`，否则 `Fault("BAD_LENGTH")`；
  3. `size_nonneg_unbounded`（`Vec.truncate`）：经 `checkBuiltinSize` 校验 `v >= 0`，否则 `Fault("BAD_LENGTH")`（`len >= self.len()` 合法无操作）；
  4. `index_lt_len` / `index_le_len`（`Vec.remove`、`arena []T.at`、`arena(mut) []T.at`、`Vec.insert`）：经 `checkBuiltinIndex` 校验 `0 <= i < selfLen` 或 `0 <= i <= selfLen`，否则 `Fault("INDEX_OUT_OF_BOUNDS")`；
  5. `slice_start_len`（`[]T.slice(start, len)`）：先经 `checkBuiltinSize` 校验 `len >= 0`（否则 `Fault("BAD_LENGTH")`），再经 `checkBuiltinIndex` 校验 `0 <= start <= selfLen` 与 `start + len <= selfLen`（否则 `Fault("INDEX_OUT_OF_BOUNDS")`）。
- **单一执行入口与全部调用点**：
  - `compiler/runtime/jrt.ts:532-645` 定义并导出 `BUILTIN_ALLOC_CAP = 1 << 22`、`checkBuiltinSize`、`checkBuiltinIndex` 与 `checkBuiltinPreconditions`（含按 `entry.ownArgs` 故障前统一释放 `own` 实参）；
  - **静态方法分派入口**：`Runtime.callStatic`（`jrt.ts:3928`）在静态内建分派前唯一一次调用 `checkBuiltinPreconditions(t, name, args, null, ...)`；公开包装 `Runtime.arenaNew`（`jrt.ts:1119-1121`）直接转发 `this.callStatic("BumpArena", "new", [cap], site)`，消除 `arena_rt.ts` 重复调用；
  - **实例方法分派入口**：`Runtime.builtin`（`jrt.ts:4371`）在全部分派之前唯一一次调用 `this.checkInstanceBuiltinPrecond(undefined, base, name, args, site)`（`jrt.ts:4355-4367`），经 `builtinHostOf`（`jrt.ts:4311-4325`）与 `builtinLenForPrecond`（`jrt.ts:4327-4353`）按接收者形态统一求宿主键与 `selfLen`（仅命中 `BUILTIN_PRECONDITIONS` 时才读长度）；`reserveVec`、`truncateVec`、`insertVec`、`removeVec`、`Slice.slice`、`arenaAllocSliceFill`、`arenaPtrAt` 内手写调用已全部删除；
  - **保留的一处直调路径说明**：`Runtime.arenaAt`（`jrt.ts:1143-1150`）因 `gen.ts:4020` 对可能为 `null` 的 `arena []T` / `arena(mut) []T` 胖指针直调 `rt.arenaAt`（`null` 无运行期宿主标签无法经通用 `rt.call` 识别为 `ArenaSlice`），保留为薄封装并在调用 `arenaPtrAt` 前复用同一个 `this.checkInstanceBuiltinPrecond(base === null ? "ArenaSlice" : undefined, base, "at", [i], site)`；
  - **语法构造入口**：`Runtime.allocStack`（`jrt.ts:1444`，`new stack [n]T { fill: v }`）直接调用同一 `checkBuiltinSize` 原语；
  - 新增内建接口在 `library/builtin/*.jni` 写出 `requires` 并跑 `builtin-sync` 后，`Runtime.callStatic` / `Runtime.builtin` 自动生效，无需在 `jrt` / `arena_rt` 手写任何检查（已用 M7 实测验证）。

### 0.4 定码核查

全仓 `git grep -nE '\bBAD_LENGTH\b'` 命中 **0** 处，`BAD_LENGTH` 在 `next/08 §4` 运行期故障表中未被占用，可以直接登记（可恢复，现行），并同步 `marker.jni` `FaultCode.BadLength`。

---

## 做了什么（含修法性质逐项标注）

| 项 | 改动内容与位置 | 修法性质 | 依据与说明 |
| :-- | :-- | :-: | :-- |
| 1. 规范与真值源同批切换（`G-37`） | `next/08 §4` 登记可恢复级 `BAD_LENGTH` 并退役 `STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH`；同步 `core/00` L601、`core/04 §7.5`、`core/05` L53/L103/L151、`surface/02 §3`、`surface/03 §2–§3`、`next/04 §3.4/§6.6`、`next/07 §2 第 4 条`；`library/builtin/arena.jni` 补 `BumpArena.new` / `alloc_slice_fill` / `ArenaSlice.at` / `ArenaMutSlice.at` 的 `requires`；`library/builtin/marker.jni` `FaultCode` 同步为 15 变体（`BadLength`）；运行 `diag-sync` 与 `builtin-sync` 刷新 `registry.gen.ts`、`builtins.gen.ts`、`builtins_ast.gen.ts` 与 `next/10` | **根本** | 规则统一落回真值源（`next/08`、`library/builtin/*.jni`）与生成物，消除 `surface/03 §2` 与 `.jni` 矛盾 |
| 2. `jrt` / `arena_rt` 单一前置条件入口（`D278`，退役 `T14`；含返工 R1–R3） | `compiler/src/sema/builtin_sync.ts:680-788` 从 `.jni` `requires` 自动生成 `BUILTIN_PRECONDITIONS`（含形参 `ownArgs`，去 `reserve` 方法名特判，未识别形态失败关闭）；`compiler/runtime/jrt.ts:532-645` 导出 `BUILTIN_ALLOC_CAP`、`checkBuiltinSize`、`checkBuiltinIndex`、`checkBuiltinPreconditions`；静态方法在 `Runtime.callStatic`（`jrt.ts:3928`，`Runtime.arenaNew` 转发）唯一调用，实例方法在 `Runtime.builtin`（`jrt.ts:4371`）经 `builtinHostOf` / `builtinLenForPrecond` / `checkInstanceBuiltinPrecond`（`jrt.ts:4311-4367`）唯一调用（`Runtime.arenaAt` `jrt.ts:1143-1150` 复用同一入口）；撤除 7 处按方法手写调用与 `arenaNew` 重复调用，删除 `arena_rt.ts` `// TEMP(T14)`；`allocStack`（`jrt.ts:1444`）调用 `checkBuiltinSize` 并修正文案重复“长度”；补 `VecV.cap` 追踪与 `BUILTIN_PRECONDITIONS` 全键守卫（`jrt_tests.ts:2367-2473`） | **根本** | 规则定义处（`BUILTIN_PRECONDITIONS`）与执行分派处（`Runtime.callStatic` + `Runtime.builtin` / `checkInstanceBuiltinPrecond`）双唯一，新增 `.jni` `requires` 自动生效（M7 实测通过），零 `verify/` 依赖 |
| 3. `[]T.slice(start, len)` 返回与故障对齐签名（`D279`） | `compiler/runtime/jrt.ts` `Slice.slice` 改为经 `checkBuiltinPreconditions` 校验（`len < 0` 报 `BAD_LENGTH`，`start` / `start + len` 越界报 `INDEX_OUT_OF_BOUNDS`），正常直接返回裸 `[]T`，不再包 `ok(...)` / `err(BoundsError)` | **根本** | 走同一单一入口，与 `scalars.jni` 签名 `-> []T` 一致 |
| 4. 第 0 步同触点连带修复：`SlotBuf.take` 越界返回 `null` | `compiler/runtime/jrt.ts` `slotTake`（原 L4169 越界抛 `INDEX_OUT_OF_BOUNDS`）改为按 `surface/03 §3` L64 明文（“空槽或越界返回 `null`”）与 `slots.jni`（无 `requires`，返回 `T?`）返回 `null`（非整数仍报 `TypeConfusion`） | **根本** | 满足实施 SOP §4.3 全部 4 项门槛（同触点、规范明文、1 行改动、已入正例断言） |
| 5. 合入前追加修复 `D283`（宿主名单一定义与失败关闭） | 新增零依赖叶子 `compiler/src/core/builtin_precond_hosts.ts`（`BUILTIN_PRECOND_HOST` / `BUILTIN_PRECOND_HOSTS` / `NEXT10_HOST_TO_PRECOND_HOST` / `lookupBuiltinPrecondHost`）；`compiler/src/sema/builtin_sync.ts:736-747` 删除 `normalizePrecondHost` 字符串特判、改查映射并对未登记宿主直接报错；`compiler/runtime/jrt.ts:586-672,1183,4345-4402` 导出 `builtinHostOf` 共用同一常量（补齐 `[N]T`/`Array`、`arena T`/`ArenaRef`、`arena(mut) T`/`ArenaMutRef`、`arena str`/`ArenaStr`、`literal`），`builtinLenForPrecond` 改为穷举分发并对 `String`/`str`/`literal` 返回 `null`，`checkBuiltinPreconditions` 通过 `requireSelfLen()` 对缺失 `selfLen` 的 `self.len()` 规则抛内部错误失败关闭；`compiler/tests/runtime/jrt_tests.ts:2491-2620` 新增 D283 守卫覆盖全部 13 类宿主 1:1 对齐与双向失败关闭；`docs/ledger/compiler.md` 更新 `D283` 总览为 `待验收` 并追加轨迹 | **根本** | 宿主名映射只定义于叶子模块一处，TypeScript 静态穷举约束生成器与运行期共用同一闭集，杜绝两套写法漂移（M8 彻底消除） |

### 返工 2（合入前追加 `D283`）方案选型与关键处置

- **单一定义位置选择与理由**：选择新建**零依赖叶子模块** `compiler/src/core/builtin_precond_hosts.ts`（而非由 `builtin-sync` 生成映射进 `builtins.gen.ts`）。理由有三：① `compiler/src/core/` 已经是 `sema/` 与 `runtime/` 共享的纯叶子层（已有 `core/arena_access.ts` 先例，`jrt_tests.ts` 第 90 项架构守卫验证 `core/` 零 `sema/verify` 依赖、`runtime/` 零 `verify/` 依赖）；② `jrt.ts` 直接导入 `BUILTIN_PRECOND_HOST` 与联合类型 `BuiltinPrecondHost` 后，TypeScript 编译器可在 `builtinHostOf` 返回值、`arenaAt` 的 `hostOverride` 与 `builtinLenForPrecond` 穷举 `switch` 上做静态编译期约束；③ 静态宿主名对照表本身不由 `.jni` 派生，放在叶子源文件即可做到全仓唯一定义、无生成冗余。
- **求不出 `selfLen` 的失败关闭处置（回应 `D283` 另记与 `D170`）**：
  - `compiler/runtime/jrt.ts:4345-4384` `builtinLenForPrecond` 删去原先对 `String` / `str` 按 Unicode 码点计长的代码（`[...this.text(...)].length`），对 `String`、`str`、`literal`（长度口径尚未按 `D170` 对齐 UTF-8 字节）以及本身无 `len()` 的 `BumpArena`、`ArenaRef`、`ArenaMutRef` 统一返回 `null`；
  - `compiler/runtime/jrt.ts:624-669` `checkBuiltinPreconditions` 将全部 4 处依赖 `self.len()` 的分支（`size_add_cap`、`index_lt_len`、`index_le_len`、`slice_start_len`）原先的 `selfLen ?? 0n` 替换为 `requireSelfLen()`：一旦运行期遇到 `selfLen === null`，立即抛出内部 `Error`（`jrt 内部错误：内建前置条件 ${key} 需要 self.len()，但宿主 ${host} 尚未提供对齐的运行期长度…`）失败关闭，绝不按码点或 0 静默检查；抛错前仍走统一 `catch` 释放 `entry.ownArgs`，无资源泄漏。不依赖 `self.len()` 的规则（如 `BumpArena.new`、`BumpArena.alloc_slice_fill`、`ArenaRef`/`ArenaMutRef` 上按实参判非负的 `size_alloc`）不受影响，仍正常执行。

### 既有测试与工具断言更新清单

- `compiler/tests/builtins/run_tests.ts`：`T16`（15 变体 + `FaultCode.BadLength.name() == "BAD_LENGTH"`）与 `T30`（`FAULT_CODE_VARIANTS.length === 15` + `includes("BadLength")`）
- `compiler/tests/diagnostics/run_tests.ts`：25 故障名计数，`PANIC_LEVELS.BAD_LENGTH === "可恢复"`
- `compiler/tests/runtime/jrt_tests.ts`：L444–452（`new stack` → `BAD_LENGTH`）、L1843–1853（原 `T14` 负 `cap` 与 `alloc_slice_fill` → `BAD_LENGTH`）
- `compiler/tests/runtime/exec_tests.ts`：L958–972（`new stack` → `BAD_LENGTH`）、L2668–2678（`b04` → `BAD_LENGTH`），并新增 `ok 96` 覆盖清点表全部接口的运行级正反例（`g37_mvp.jn` 与 `g37_arena.jn` 均内置 `checkFile` 零诊断前置校验）
- `compiler/tools/arena_elide_diff.ts`：L1696（`e2e_b04_neg_len` → `BAD_LENGTH`）
- `compiler/tools/ref_exec.ts`：L68（`ARENA_CAPTURE_TAGS` 中 `ARENA_SLICE_BAD_LENGTH` → `BAD_LENGTH`）

## 影响预测

本单不改静态检查逻辑，全仓 `compiler/`、`library/` 与 `spec_corpus/` 新增静态拒绝为 **0**；唯一受影响的是 1 个只读历史验收探针 [`docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h08_faultcode_and_spin.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h08_faultcode_and_spin.jn)，该历史探针直接引用已按 `G-37` 退役并从 `marker.jni` `FaultCode` 移除的 `FaultCode.ArenaSliceBadLength`（历史探针不改，预期报 `E0339`）：

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h08_faultcode_and_spin.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

## 提交

- `a033bd53` `[agy-code] feat(spec+compiler): 内建尺寸与下标参数统一故障规则（G-37 / D278 / D279，退役 T14）`（首轮实现，25 文件）
- `d6808c9b` `[agy-code] docs(log): 补充 T-20261126-builtin-size-index-faults 任务日志与交接汇总`
- `76e7ee56` `[claude-acceptance] docs(tests): T-20261126-builtin-size-index-faults 独立验收——退回返工`（验收报告与五维留出探针）
- `53b6c2f6` `[agy-code] fix(runtime): 返工 R1–R3——Runtime.builtin 统一前置条件分派、reserve 累计上限锁定与文案/种子收口`（7 文件，+395/-153）
- `4a6014fb` `[agy-code] docs(log): 补充 T-20261126-builtin-size-index-faults 返工日志与交接汇总`
- `f2c9e845` `[claude-acceptance] docs(tests): T-20261126-builtin-size-index-faults 返工复核——已验收（新登记 D283）`
- `3d2a86cb` `[claude-code] docs(handoff): T-20261126-builtin-size-index-faults 合入前追加修复 D283`
- `67621d2e` `[agy-code] fix(runtime): 修复 D283——内建前置条件表与 jrt 宿主名单一定义及失败关闭`（5 文件，+299/-62）
- 后续紧邻提交：本任务日志返工 2（`D283`）实测同步与 [`docs/handoff/T-20261126-builtin-size-index-faults.md`](../../handoff/T-20261126-builtin-size-index-faults.md) 返工 2 汇总

（查询：`git log --grep='^Task: T-20261126-builtin-size-index-faults'`）

## 验证

### G2 先红（基线 `59a0b130`）
- 在基线工作树加入 `exec_tests.ts` 的 `G-37 / D278 / D279` 用例后，`g37_mvp.jn` 经 `checkFile` 0 静态诊断通过，运行首项即在 `pos_vec_with_cap` 变红（`Vec.with_capacity(4)` 忽略容量返回 `-2n !== 4n`）；`neg_vec_*`、`neg_slice_*`、`neg_slotbuf_*`、`neg_arena_new_*` 等均在基线红灯。

### G4 提交态自检（导出副本 `git archive a033bd53` 实测）
1. **四大真值源**：
   - `grammar-check`：四方一致，零漂移；
   - `diag-check`：注册表 137 码 / 28 别名 / 25 panic 名，一致；
   - `attr-check`：登记表 11 个属性，一致；
   - `builtin-check`：真值蓝图 56 类 / 3 错误 / 50 常量 / 352 方法，一致。
2. **全量回归与目录对账**（导出副本）：
   - `node tools/regress.ts`：**41 / 41 项通过**（总耗时 117.3s；E15 规范审计 220 条 `D2 0`；E16 规范语料 2213 条 run 2184/2184 通过；E18 `jrt_tests` 94 passed；E19 `tsc` 0 错误；E20 `exec_tests` 96 passed；E23/E24 健全性缺陷 0/0；E41 `arena_elide_diff` 74 例分歧 0）；
   - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
3. **新种子差分模糊**：
   - `node tools/fuzz.ts --n 3000 --seed 2026112601 --show 0`：语料种子 2006、变异体 2172、参考执行累计 186928 步、R5b 不可达增量 **0**、健全性缺陷 **0（内存）/ 0（类型）**。
4. **3 刀撤回变异（全部在导出副本上执行）**：
   - ① 撤掉 `checkBuiltinSize` 尺寸校验 → `exec_tests.ts` 变红（`/BAD_LENGTH/` 断言失败）；
   - ② 撤掉 `checkBuiltinIndex` 下标校验 → `exec_tests.ts` 变红（`INDEX_OUT_OF_BOUNDS` 断言失败）；
   - ③ `Slice.slice` 退回返回 `err(BoundsError)` / `ok(...)` → `exec_tests.ts` 变红（`pos_slice_method` / `D279` 失败）。
5. **Grep 门禁**：
   - `git grep 'TEMP(T14)' compiler/`：**0 命中**；
   - `git grep -E 'STACK_ALLOC_BAD_LENGTH|ARENA_SLICE_BAD_LENGTH' -- compiler/ library/builtin/ docs/design/specs/{core,surface,next}/`：仅剩 `next/08` 两条退役行及 `diag-sync` 生成的 `registry.gen.ts` `PANIC_NAMES` 全表（`PANIC_LEVELS` 与 `FaultCode` 均已清除）。
6. **提交前全项门禁与补丁指标（首轮 `d6808c9b`）**：`preflight.ts` 8 / 8 通过；`patch_census` `S=51 F=21 T=6 R=300(-1) W=108(+1) K=38 G=9`；`docs_audit` 失效链接 0。

### 返工 1 提交态自检（导出副本 `git archive 53b6c2f6` 实测，回应验收报告 R1–R3）
1. **全量回归与目录对账**（导出副本）：
   - `node tools/regress.ts`：**41 / 41 项通过**（总耗时 118.0s；E1–E3/E26 四大真值源零漂移；E16 规范语料 2213 条 run 2184/2184 通过；E18 `jrt_tests` **95 passed** 含 R1 全键守卫；E19 `tsc` 0 错误；E20 `exec_tests` 96 passed 含 R2 `reserve` 累计上限正反例；E23/E24 健全性缺陷 0/0；E41 74 例分歧 0）；
   - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
2. **新种子差分模糊（从 `next_seed` 分配并已登记 `docs/tests/fuzz_seeds.json`，同时补登首轮 `2026112601`）**：
   - `node tools/fuzz.ts --n 3000 --seed 20280028 --show 0`：语料种子 2006、变异体 2197、参考执行累计 204937 步、R5b **0**、健全性缺陷 **0（内存）/ 0（类型）**。
3. **验收退回变异专项复测（导出副本）**：
   - **M2（删 `checkBuiltinSize` 中 `baseLen + n > opts.maxCap`）**：`exec_tests.ts` 立即变红（`neg_vec_reserve_over_cum` 期望 `BAD_LENGTH` 得到 `undefined`）；
   - **M7（给 `vec.jni` `Vec.get_opt` 加 `requires 0 <= i && i < self.len()` 后跑 `builtin-sync`，零改动 `jrt.ts`）**：① 运行 `v.get_opt(5)` 自动经 `Runtime.builtin` 入口抛出 `Fault("INDEX_OUT_OF_BOUNDS"): Vec.get_opt(i) 下标 5 不在 [0, 0)`；② `jrt_tests.ts` R1 守卫测试变红报 `BUILTIN_PRECONDITIONS` 新增未登记键 `Vec.get_opt`。
4. **最终 HEAD 门禁**：`node tools/preflight.ts --task T-20261126-builtin-size-index-faults --base origin/develop` 全项通过（见交接单返工汇总）。

### 返工 2 提交态自检（`D283`，导出副本 `git archive 67621d2e` 实测）
1. **四大真值源与类型检查**：
   - `grammar-check`：四方一致，零漂移；
   - `diag-check`：注册表 137 码 / 28 别名 / 25 panic 名，一致；
   - `attr-check`：登记表 11 个属性，一致；
   - `builtin-check`：真值蓝图 56 类 / 3 错误 / 50 常量 / 352 方法，一致；
   - `npm run typecheck`：`tsc 0 错误`。
2. **全量回归、目录对账与文档审计**（导出副本 `git archive 67621d2e`）：
   - `node tools/regress.ts`：**41 / 41 项通过**（总耗时 123.2s；E1–E3/E26 四大真值源零漂移；E16 规范语料 2213 条 run 2184/2184 通过；E18 `jrt_tests` **96 passed**，新增第 96 项 D283 13 类宿主对齐与双向失败关闭守卫，第 90 项架构独立性守卫继续通过；E19 `tsc` 0 错误；E20 `exec_tests` 96 passed；E23/E24 健全性缺陷 0/0；E41 74 例分歧 0）；
   - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**；
   - `node tools/docs_audit.ts`：**失效链接 0 个（150 个文件）**。
3. **导出副本 M8 与失败关闭专项自验**（零改 `jrt.ts`，临时改动未提交）：
   - **M8-1（`[N]T.get_opt`）**：在导出副本 `library/builtin/scalars.jni` 给 `[N]T.get_opt` 临时加 `requires 0 <= i && i < self.len()` → `builtin-sync` 生成键 `Array.get_opt` → 零改 `jrt.ts` 跑验收探针 `r02_array_get_opt_requires.jn`（`node src/jenny.ts run --all`）→ 自动报 `✗ n_arr_get_opt：fault  INDEX_OUT_OF_BOUNDS: Array.get_opt(i) 下标 5 不在 [0, 2)`，且 `jrt_tests.ts` R1 守卫对未登记键 `Array.get_opt` 变红；
   - **M8-2（`arena T` / `arena(mut) T` / `arena str`）**：在导出副本 `library/builtin/arena.jni` 分别给 `ArenaRef.probe_n`（`requires n >= 0`）、`ArenaMutRef.set`（`requires value >= 0`）、`ArenaStr.probe_at`（`requires 0 <= i && i < self.len()`）临时加 `requires` → `builtin-sync` → 零改 `jrt.ts` 运行期分别自动抛出 `Fault(BAD_LENGTH): ArenaRef.probe_n(n) 收到负值 -1`、`Fault(BAD_LENGTH): ArenaMutRef.set(value) 收到负值 -1`、`Fault(INDEX_OUT_OF_BOUNDS): ArenaStr.probe_at(i) 下标 5 不在 [0, 3)`；
   - **M8-3（`String.slice` `selfLen === null` 失败关闭）**：在导出副本 `library/builtin/string.jni` 给 `String.slice` 临时加 `requires 0 <= start && 0 <= len && start + len <= self.len()` → `builtin-sync` → 零改 `jrt.ts` 调用 `s.slice(0, 1)` 自动抛出内部 `Error`（`jrt 内部错误：内建前置条件 String.slice 需要 self.len()，但宿主 String 尚未提供对齐的运行期长度…`），未按码点静默检查；
   - **M8-4（未登记宿主失败关闭）**：在导出副本 `library/builtin/scalars.jni` 给 `i64.wrapping_shl` 临时加 `requires rhs >= 0` → `builtin-sync` 与 `builtin-check` 均直接报错退出（`宿主 \`i64\`（方法 wrapping_shl）含 requires 但不在 NEXT10_HOST_TO_PRECOND_HOST 映射中`）。
4. **最终 HEAD 门禁**：`node tools/preflight.ts --task T-20261126-builtin-size-index-faults --base develop` 全项通过（见交接单返工 2 汇总）。

## 没做 / 交接

- **提交号**：首轮 `a033bd53` + `d6808c9b`，返工 1 `53b6c2f6` + `4a6014fb`（已验收），返工 2（`D283`）`67621d2e` + 本日志与交接汇总紧邻提交。
- **声称关闭 / 推进**：`G-37` / `D278` / `D279` / `T14`（已验收）；合入前追加 `D283`（**已修，待独立验收**）。
- **修法性质汇总**：根本 5 项（含 `D283`）/ 补丁 0 项 / 新临时措施 0 项 / 退役临时措施 1 项（`T14`）。
- **明确未做（按交接单范围）**：
  - 未修改规范、未修改 `.jni` 的 `requires`、未给 5 类宿主新增前置条件；
  - 未修 `D170`（字符串字节长度）和 `D282`（`new heap Vec.new()`）；
  - 未修改静态检查规则（不新增编译期拒绝，未实现静态省检查优化）；
  - 未改动带错误通道接口（`get`、`String.slice`/`sub_string`、`str.slice`）与 `OUT_OF_MEMORY` 真正内存耗尽语义；
  - 未改动用户契约 `CONTRACT_VIOLATION` 行为；
  - 未改动未实现的 vNext 并发卷 `next/02`（`std.fiber.channel` 留待并发切片按本规则落地）。
- **下一步**：交给 `claude-acceptance` 对分支 `T-20261126-builtin-size-index-faults` 做 `D283` 定点复核；本单未推送。

## 需留意事项（告知）

- `next/08 §4` 退役 `STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH` 并登记 `BAD_LENGTH` 后，非退役运行期故障总数由 16 变为 **15**，`marker.jni` 的 `FaultCode` 枚举同步改为 15 个变体（`BadLength` 替代原两变体），`builtin-check` 的 1:1 对账已通过。
- `surface/02` 的契约条款实际位于 **§3**（交接单行文写作 `surface/02 §2`），已在 `surface/02 §3` L54 准确落点并同步更新 `next/08` / `core/04 §7.5` 中的章节引用。
- `SlotBuf.take` 越界在基线 `jrt.ts:4169` 曾抛 `INDEX_OUT_OF_BOUNDS`，与 `surface/03 §3` L64 明文（“空槽或越界返回 `null`”）及 `slots.jni` 签名冲突，已按实施 SOP §4.3 同触点连带修齐并补正例断言。

## 流程摩擦

- `exec_tests.ts` 编写 `match s.slice(...) { err(e) -> ... }` 对照用例时触发了既有 `D240` 类 `TyCoverageError`（`match` 的 `err(e)` 绑定），改用 `catch e { ... }` 规避，无新缺陷。
- 交接单提示了 `core/00` 与 `core/04`，但未列出 `core/05_storage_classes.md` L53/L151 中对 `STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH` 的引用；靠第 0 步与完成标准 #3 的全仓 `git grep` 门禁及时兜底扫出并同批更新。
