# T-20261126-builtin-size-index-faults：内建尺寸 / 下标参数统一故障规则（G-37 + D278 + D279，退役 T14）

- **来自 / 交给：** claude-code（起草，用户 2026-11-26 裁定 G-37）→ 实施方待用户指派（建议 `agy-code`）→ `claude-acceptance`（独立验收）
- **执行模式：** 手动单，也可以放进单任务批次走编排。走编排的话，另建 `batch.json` 和 `plan.md`，并跑 `orchestrator.ts validate`。
- **分支和起点：** 从最新 `origin/develop` 建 `T-20261126-builtin-size-index-faults`。
- **工作位置：** 与 `S2.3-3` 并行的小单，在新建 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261126-builtin-size-index-faults` 上做，不碰主工作区。
- **排期：** 可以和 `S2.3-3`（批次 `B-20261126-s2-3-3-arena-closeout`）并行。本单改 `arena_rt.ts` 和 Arena 语料里的故障名，合并时可能要手工解冲突，所以谁后合入谁负责解。与 `P-26`、规范回填小单 `T-20261126-pattern-head-spec-backfill` 都改 next/08，**三单串行合入**，顺序按开工先后。
- **规范变更级别：** B 级（规则漏写 + 卷间矛盾），用户 2026-11-26 已裁定，按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步同批落地：规范、真值源、生成物、编译器、`jrt`、语料一起切换。
- **台账：** [`G-37`](../ledger/spec_gap_ledger.md)（裁定原文）、[`D278`](../ledger/compiler.md#d278)、[`D279`](../ledger/compiler.md#d279)、临时措施 [`T14`](../ledger/compiler.md)（本单退役）。

## 用户裁定（2026-11-26，G-37）

1. **签名类型不变。** 尺寸和下标参数一律 `isize`（P-17 / core/01 §2 的统一口径），不改 `usize`。
2. **尺寸类参数**（容量、长度、增量）为负，或超过单次分配上限（含 `n * sizeof(T)` 溢出），报**统一的可恢复级故障 `BAD_LENGTH`**。
   - 始终检查，Release 构建不关；静态能证明在合法范围内时可以省去检查。
   - `STACK_ALLOC_BAD_LENGTH`、`ARENA_SLICE_BAD_LENGTH` 并入 `BAD_LENGTH` 后退役（next/08 退役名不复用）。
3. **下标类参数**越界报 `INDEX_OUT_OF_BOUNDS`，同样始终检查。
4. **内建 `.jni` 上的 `requires` 保留**，用来写清前置条件、辅助静态证明。但内建的尺寸 / 下标前置条件违例按第 2、3 条报，**不报 `CONTRACT_VIOLATION`**。`CONTRACT_VIOLATION` 只留给用户自己写的契约。
5. **`jrt` 经单一入口执行**内建尺寸 / 下标前置条件，不在各方法里各写一份。

## 已知受影响的接口（第 0 步要核实、补全）

| 接口 | 参数 | 类别 | 现状（规范 / `jrt`） | 落地后 |
| :-- | :-- | :-- | :-- | :-- |
| `Vec.with_capacity(cap)` | `cap` | 尺寸 | `requires` / 不检查 | `BAD_LENGTH` |
| `Vec.reserve(additional)` | `additional` | 尺寸 | `requires` + surface/03“触发故障”未定码 / 报 `INDEX_OUT_OF_BOUNDS` | `BAD_LENGTH` |
| `Vec.truncate(len)` | `len` | 尺寸 | `requires` 与 surface/03 `INDEX_OUT_OF_BOUNDS` 矛盾 / 负数静默无操作 | `len < 0` 报 `BAD_LENGTH`；`len >= self.len()` 仍是无操作 |
| `Vec.insert(index, …)` | `index` | 下标 | `requires` 与 surface/03 矛盾 / `INDEX_OUT_OF_BOUNDS` | `INDEX_OUT_OF_BOUNDS` |
| `Vec.remove(index)` | `index` | 下标 | 同上 | `INDEX_OUT_OF_BOUNDS` |
| `[]T.slice(start, len)` | `start`、`len` | 下标 + 尺寸 | 签名 `-> []T` / `jrt` 返回 `err(BoundsError)`（`D279`） | `len < 0` 报 `BAD_LENGTH`；`start` 或 `start + len` 越界报 `INDEX_OUT_OF_BOUNDS` |
| `SlotBuf.new(cap)` | `cap` | 尺寸 | `requires` / 负数当 0 | `BAD_LENGTH` |
| `BumpArena.new(cap)` | `cap` | 尺寸 | 规范未定 / `T14` 报 `OUT_OF_MEMORY` | `BAD_LENGTH`，退役 `T14` |
| `a.alloc_slice_fill(n, …)` | `n` | 尺寸 | `ARENA_SLICE_BAD_LENGTH` | `BAD_LENGTH` |
| `new stack [n]T { fill: v }` | `n` | 尺寸 | `STACK_ALLOC_BAD_LENGTH` | `BAD_LENGTH` |

`seq[i]` 下标与 `s[i..j]` 切片已经报 `INDEX_OUT_OF_BOUNDS`（next/08），不变，只核对。`get(i) -> T ! BoundsError` 这类**签名里带错误通道**的接口按签名返回错误，不在本规则内。

## 第 0 步（写进任务日志，写完再动手）

1. **清点：** 列出 `library/builtin/*.jni` 和规范里全部尺寸 / 下标参数，包括上表之外的，例如 `String` 系列、`Range`、`std.mem` 原语、`fiber` 通道容量等（vNext 和未实现的也列）。逐项写：类别、规范现状、检查器现状、`jrt` 现状、落地后结论。
   - 某项归不进“尺寸”或“下标”，或者归类有争议（例如 `truncate(len)` 超过当前长度是否算错），停下来问。
2. **找引用：** 用 `rg` 列出 `STACK_ALLOC_BAD_LENGTH` 和 `ARENA_SLICE_BAD_LENGTH` 的全部引用，按“现行规范 / 编译器与运行时 / 语料与测试 / 历史文档”分组。只改前三组；`docs/design/specs/tests/` 下的推演报告、`docs/log/`、`docs/plan/archive/`、`docs/memo/` 是历史证据，不改。
3. **单一入口设计：** 说明 `jrt` 怎样从一处执行内建尺寸 / 下标前置条件。例如按 `builtins_ast.gen.ts` 的 `requires` 生成分类表，或在内建分派入口统一调用 `checkSize` / `checkIndex`。原则：新增内建接口时不需要再手写检查；`arena_rt.ts` 走同一入口。写明后端不得 import `verify/`。
4. **定码：** 确认 `BAD_LENGTH` 在 next/08 运行期故障表里没被占用；被占用就停下来问，不自行改名。

## 要做

1. **规范：**
   - next/08 运行期故障表：登记 `BAD_LENGTH`（可恢复，现行）；`STACK_ALLOC_BAD_LENGTH`、`ARENA_SLICE_BAD_LENGTH` 标退役，写明并入 `BAD_LENGTH`；改完跑 `diag-sync`；
   - core/04 §7 故障分级表、core/00 引用这两个名字的表行同步；
   - next/07 §2 第 4 条、next/04 §3.4（补负 `cap` 规则）与 §6.6 改用 `BAD_LENGTH`；
   - surface/03 §2 改成按裁定第 2、3 条写，消除与 `.jni` 的矛盾；
   - surface/02 §2 契约条款补一句：内建尺寸 / 下标前置条件按 core/04 §7 报专用故障，不报 `CONTRACT_VIOLATION`；
   - next/10 表 4 由 `builtin-sync` 重新生成。
2. **真值源：** `library/builtin/arena.jni` 的 `BumpArena.new` 补 `requires cap >= 0`；其余 `.jni` 的 `requires` 按清点结果补齐；跑 `builtin-sync`。
3. **`jrt`：** 按第 0 步第 3 项的单一入口实现；删除 `arena_rt.ts` 的 `// TEMP(T14)` 分支；`slice` 越界改为报故障，与签名一致（`D279`）。
4. **语料与测试：**
   - 清点表每一行至少一条运行级反例（报 `BAD_LENGTH` 或 `INDEX_OUT_OF_BOUNDS`）和一条边界正例（`0`、`len` 等）；
   - 现有断言 `STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH` 的语料与测试（`jrt_tests.ts`、`exec_tests.ts`、`builtins/run_tests.ts`、`diagnostics/run_tests.ts`、`arena_elide_diff.ts` 等）改为 `BAD_LENGTH`，逐条在日志列出。
5. **台账：**
   - `D278`、`D279` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览改“待验收”；
   - `T14` 状态末尾追加“已退役（本单）”；
   - `G-37` 状态末尾追加“已落地，待独立验收”。

## 不做什么

- 不改静态检查：编译期不新增拒绝，只是“静态能证明时可以省去运行期检查”的许可，本单不实现省检查。
- 不改带错误通道的接口（如 `get(i) -> T ! BoundsError`），不改 `OUT_OF_MEMORY` 的语义（真正的内存耗尽仍报它）。
- 不改用户契约的 `CONTRACT_VIOLATION` 行为。
- 不碰 `S2.3-3` 的矩阵、fuzz 算子和 `gated` 清零。

## 需要停下来问

- 第 0 步清点时，某接口归类有争议，或者规范别处有与裁定相反的写法。
- `BAD_LENGTH` 已被占用。
- 单一入口要改内建分派的主流程结构（不只是加一个检查调用）。

## 完成标准

1. 清点表每一行都有落地后结论，并有对应语料；`jrt` 每个接口的反例报对故障。
2. 撤回变异：
   - ① 撤掉单一入口里的尺寸检查：`Vec.with_capacity`、`SlotBuf.new`、`BumpArena.new` 等反例转红；
   - ② 撤掉下标检查：`insert` / `remove` / `slice` 反例转红；
   - ③ `slice` 退回返回 `err`：`D279` 反例转红。
3. `rg 'TEMP\(T14\)'` 零命中；`STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH` 在现行规范、编译器、运行时、语料中只剩 next/08 的退役行。
4. 门禁：
   - 四个 `*-check` 通过；
   - `cd compiler && node tools/regress.ts` 全部通过，`--catalog` 一致；
   - `npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261126-builtin-size-index-faults --base origin/develop` 退出码 0；
   - `docs_audit` 失效链接 0。
5. 修法性质逐项标注；`impact_scan` 新增拒绝 0（本单不改静态检查），预测外变化逐条说明。
6. 文档闭环：任务日志 `docs/log/tasks/T-20261126-builtin-size-index-faults.md` 含清点表、单一入口设计、“## 需留意事项（告知）”和“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`，状态只写到“🔎 自检通过，待独立验收”。

## 完成后

1. 提交到本单分支：主题带实施方标识前缀，结尾带 `Agent:`、`Task: T-20261126-builtin-size-index-faults` 和 `Co-Authored-By`，规范与实现同批用 `feat(spec+compiler)`。**不推送。**
2. 交 `claude-acceptance` 独立验收。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** `agy-code`，2026-11-26
- **结果：** 按 `G-37` 裁定同批完成规范 7 卷（`next/08`、`core/00`、`core/04`、`core/05`、`surface/02`、`surface/03`、`next/04`、`next/07`）与真值源（`arena.jni`、`marker.jni` `FaultCode` 15 变体）切换及 `diag-sync` / `builtin-sync` 生成；在 `builtin_sync.ts` 从 `.jni` `requires` 生成 `BUILTIN_PRECONDITIONS`，在 `jrt.ts` 落地单一入口 `checkBuiltinPreconditions` / `checkBuiltinSize` / `checkBuiltinIndex` 供 `jrt` 与 `arena_rt.ts` 共用（零 `verify/` 依赖），关闭 `D278`、`D279`，删除 `// TEMP(T14)` 并退役 `T14`，同触点对齐 `SlotBuf.take` 越界返回 `null`。性质：4 项均为根本解决，无临时补丁。
- **提交：** `a033bd53`（`feat(spec+compiler)`，规范 + 真值源 + 生成物 + `jrt`/`arena_rt` + 测试 + 台账）及本汇总紧邻提交（分支 `T-20261126-builtin-size-index-faults`，基线 `origin/develop` @ `59a0b130`，未推送）。
- **验证：** 导出副本 `git archive a033bd53` 实测：四大 `*-check` 全部通过（`diag-check` 137 码 / 28 别名 / 25 panic 名；`builtin-check` 56 类 / 3 错误 / 50 常量 / 352 方法）、`npm run typecheck` 0 错误、`regress.ts` **41 / 41 通过**（117.3s，E16 2213 条 run 2184/2184 通过，E18 94 passed，E20 96 passed，E41 74 例分歧 0）、`regress.ts --catalog` **309 / 309 一致**；新种子 `fuzz.ts --n 3000 --seed 2026112601 --show 0` 健全性缺陷 0/0、R5b 0；导出副本 3 刀撤回变异（① 撤 `checkBuiltinSize`、② 撤 `checkBuiltinIndex`、③ 退回 `Slice.slice` 返回 `err`）全部变红；`git grep 'TEMP(T14)' compiler/` 0 命中，`STACK_ALLOC_BAD_LENGTH` / `ARENA_SLICE_BAD_LENGTH` 在现行规范与代码/语料中仅剩 `next/08` 退役行及 `registry.gen.ts` `PANIC_NAMES` 全表。最终 HEAD 跑 `preflight.ts --task T-20261126-builtin-size-index-faults --base origin/develop` **8 / 8 全部通过（退出码 0）**（`impact_scan` 对 `compiler/`、`library/` 与 `spec_corpus/` 新增拒绝 0，仅 1 处预期内只读历史探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h08_faultcode_and_spin.jn` 因 `FaultCode.ArenaSliceBadLength` 退役报 `E0339`；`patch_census` `S=51 F=21 T=6 R=300(-1) W=108(+1) K=38 G=9`；`docs_audit` 失效链接 0）。
- **没做 / 遗留：** 按范围未改静态检查（不新增编译期拒绝、不实现静态省检查）、未改带错误通道接口与 `OUT_OF_MEMORY` / 用户契约 `CONTRACT_VIOLATION` 行为、未改未实现的 `next/02` 并发通道。
- **下一步：** 交给 `claude-acceptance` 做独立验收。
- **任务日志：** [`docs/log/tasks/T-20261126-builtin-size-index-faults.md`](../log/tasks/T-20261126-builtin-size-index-faults.md)

## 验收结论

- **结论：** 退回返工
- **验收方和时间：** `claude-acceptance`，2026-11-26；验收对象 `d6808c9b`
- **报告：** [`2026-11-26_builtin_size_index_faults_acceptance.md`](../tests/2026-11-26_builtin_size_index_faults_acceptance.md)（留出探针在 [`2026-11-26_builtin_size_index_faults_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/README.md)）
- **门禁实测：** `regress --full` 41/41，E16x 差异 0；`--catalog` 309/309；`preflight` 通过；`impact_scan` 新增拒绝只有预测内的 1 个历史探针；fuzz 种子 `20280027` 健全性缺陷 0/0。
- **行为：** 留出探针 H01～H06 全部符合 `G-37` 裁定，无健全性缺陷。
- **退回项：**
  1. **R1：** 实例方法的前置条件要在 `Runtime.builtin()` 分派入口统一执行。现在是 7 处按方法手写硬编码键，与任务日志 0.3 节的设计不符；给实例方法加 `requires` 后运行期不检查（变异 M7 实测）。同时补一个守卫测试，保证每个 `BUILTIN_PRECONDITIONS` 键都有违例样本。
  2. **R2：** 补 `reserve` 按 `len + additional` 累计上限的正反例（变异 M2 存活）。
  3. **R3：** 改写任务日志 0.3 节与“做了什么”第 2 项；登记 fuzz 种子 `2026112601`；修正 `new stack` 故障文案里重复的“长度”。
- **范围外新登记：** `D282`（`new heap Vec.new()` 让检查器崩溃，基线既有）。

## 完成情况汇总（返工 1）

- **状态：** 🔎 自检通过，待独立验收（复核）
- **Agent 和时间：** `agy-code`，2026-11-26
- **结果：** 逐项关闭验收报告全部 3 项退回项（R1–R3）并采纳 `reserve` 去方法名特判建议：
  - **R1**：在 `Runtime.builtin`（`compiler/runtime/jrt.ts:4371`）入口经 `builtinHostOf` / `builtinLenForPrecond` / `checkInstanceBuiltinPrecond`（`jrt.ts:4311-4367`）唯一一次执行实例方法 `BUILTIN_PRECONDITIONS` 校验；`Runtime.arenaAt`（`jrt.ts:1143-1150`）复用同一入口、`Runtime.arenaNew`（`jrt.ts:1119-1121`）转发 `callStatic`（`jrt.ts:3928`）；撤除 7 处手写调用与 `arenaNew` 重复调用；`builtin_sync.ts:680-788` 由 `.jni` 形参模态自动生成 `ownArgs` 供入口故障前统一释放 `own` 实参；`jrt_tests.ts:2367-2473` 补全键守卫测试。
  - **R2**：`exec_tests.ts:3661-3686, 3850-3853` 补 `pos_vec_reserve_exact`（`len=2` 时 `reserve(4194302)` 合法）与 `neg_vec_reserve_over_cum`（`reserve(4194303)` 报 `BAD_LENGTH`）。
  - **R3**：按实际代码行号改写任务日志 0.3 节与“做了什么”第 2 项；修正 `new stack` 文案重复“长度”（`jrt.ts:1444`）；`docs/tests/fuzz_seeds.json` 补登 `2026112601` 并从 `next_seed` 分配登记 `20280028`。
- **提交：** `53b6c2f6`（返工 R1–R3 代码与种子登记）及本汇总紧邻提交（分支 `T-20261126-builtin-size-index-faults`，未推送）。
- **验证：** 导出副本 `git archive 53b6c2f6` 实测：`regress.ts` **41 / 41 通过**（118.0s；E18 `jrt_tests` 95 passed、E19 `tsc` 0 错误、E20 `exec_tests` 96 passed、E23/E24 健全性缺陷 0/0、E41 分歧 0）；`regress.ts --catalog` **309 / 309 一致**；新种子 `fuzz.ts --n 3000 --seed 20280028 --show 0` 变异体 2197、204937 步、健全性缺陷 0/0、R5b 0；导出副本变异自验 **M2 变红**（`neg_vec_reserve_over_cum` 失败）、**M7 实测通过**（给 `vec.jni` `Vec.get_opt` 加 `requires` 跑 `builtin-sync` 后零改 `jrt.ts`：`v.get_opt(5)` 自动报 `INDEX_OUT_OF_BOUNDS` 且 `jrt_tests.ts` R1 守卫变红）。最终 HEAD 跑 `preflight.ts --task T-20261126-builtin-size-index-faults --base origin/develop` 全项通过。
- **下一步：** 交 `claude-acceptance` 做返工复核验收。
- **任务日志：** [`docs/log/tasks/T-20261126-builtin-size-index-faults.md`](../log/tasks/T-20261126-builtin-size-index-faults.md)

## 复核结论

- **结论：** 已验收
- **验收方和时间：** `claude-acceptance`，2026-11-26；验收对象 `4a6014fb`
- **报告：** [`2026-11-26_builtin_size_index_faults_acceptance_rework.md`](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework.md)
- **门禁实测：** `regress --full` 41/41，E16x 差异 0；`--catalog` 309/309；`preflight` 全部通过；`impact_scan` 只有预测内 1 条；fuzz 种子 `20280029` 健全性缺陷 0/0。
- **退回项：** R1～R3 全部关闭。M2 已变红；M7 改为自动生效，守卫测试也会变红。修法性质 4 项均为根本解决。
- **台账：** `D278`、`D279` 已验收；`T14` 已验收退役；`G-37` 已验收。新登记 `D283`（宿主名 5 类与运行期对不上，加 `requires` 不会自动生效；当前无行为影响，守卫测试可拦）；`D282` 仍开放。

## 追加：合入前修复 `D283`（用户 2026-11-26 定）

- **执行方：** `agy-code`；同一分支、同一 worktree 继续做，**不推送**。完成后交 `claude-acceptance` 定点复核。
- **问题（台账 [`D283`](../ledger/compiler.md#d283)）：** 前置条件表 `BUILTIN_PRECONDITIONS` 的键用的宿主名，取自 next/10 表 4 宿主列，经 `builtin_sync.ts` `normalizePrecondHost` 转换；运行期按 `jrt.ts` `builtinHostOf` 求宿主名。两边是两套写法，只有 `[]T` 和两种 arena 切片对上了。`[N]T` / `Array`、`arena T` / `ArenaRef`、`arena(mut) T` / `ArenaMutRef`、`arena str` / `ArenaStr`、`literal` 对不上。给这 5 类方法加 `requires`，运行期不会自动执行（复核报告 M8：`[N]T.get_opt` 加 `requires` 后静默返回 `null`）。

### 要做

1. **宿主名只定义一处。**
   - 在后端和检查器都能导入的叶子位置（不得让 `runtime/` 导入 `verify/`），定义一张“next/10 宿主列写法 → 规范宿主名”的映射和规范宿主名集合。
   - `builtin_sync.ts` 生成表键时用它，`jrt.ts` `builtinHostOf` 返回的名字也取自同一组常量。
   - 也可以由 `builtin-sync` 生成映射供 `jrt` 读。哪种都行，在任务日志写明选了哪种和理由。
   - 删掉 `normalizePrecondHost` 里按字符串逐个特判的写法。
2. **失败关闭。**
   - `builtin-sync / builtin-check` 遇到带 `requires` 的方法、而它的宿主列写法不在映射里时直接报错，与现有“未识别 `requires` 形态”同一口径。
   - 运行期对规范宿主名求不出 `selfLen` 的情形（如 `String / str / literal` 的长度口径还没按字节对齐，见 `D170`），如果该宿主出现了前置条件键，就报内部错误，不按码点长度静默检查。在日志里写明这一处的处理。
3. **测试。**
   - 单测逐个核对 5 类（加上已有的 `[]T`、`Vec`、`SlotBuf`、`BumpArena` 与两种 arena 切片），确认 next/10 写法 → 规范名，与对应运行期样例值经 `builtinHostOf` 得到的名字一致。
   - 导出副本自验 M8：分别给 `[N]T.get_opt` 和一个 `arena T` / `arena str` 方法临时加 `requires`，跑 `builtin-sync` 后零改 `jrt.ts`，运行期要自动报故障。结果写进日志，不提交这些临时改动。
4. **台账：** `D283` 卡片轨迹追加“→ **已修，待独立验收**”，总览改“待验收”。

### 不做什么

- 不改规范、不改 `.jni` 的 `requires`、不给这 5 类新增前置条件。
- 不修 `D170`（字节长度）和 `D282`。

### 完成标准

- `builtin-check` 等四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全绿，`--catalog` 一致；`npm run typecheck` 0 错；`node tools/preflight.ts --task T-20261126-builtin-size-index-faults --base develop` 退出码 0；`docs_audit` 失效链接 0。
- 本交接单文末追加 `## 完成情况汇总（返工 2：D283）`，状态只写到“🔎 自检通过，待独立验收”；任务日志补一节 `D283`。
- 提交主题带 `[agy-code]`，尾标 `Agent:` / `Task: T-20261126-builtin-size-index-faults`。

## 完成情况汇总（返工 2：D283）

- **状态：** 🔎 自检通过，待独立验收
- **执行方与时间：** `agy-code`，2026-11-26
- **提交：** `67621d2e`（`D283` 宿主名单一定义、失败关闭、守卫与台账更新）+ 紧邻日志与本交接汇总提交；同一 worktree / 分支 `T-20261126-builtin-size-index-faults`，**未推送**
- **任务日志：** [`docs/log/tasks/T-20261126-builtin-size-index-faults.md`](../log/tasks/T-20261126-builtin-size-index-faults.md)（已补 `D283` 方案选型、失败关闭处置与实测记录）
- **改动要点（修法性质：根本）：**
  1. **单一宿主名定义**：新建零依赖叶子 [`compiler/src/core/builtin_precond_hosts.ts`](../../compiler/src/core/builtin_precond_hosts.ts)（`BUILTIN_PRECOND_HOST`、`BuiltinPrecondHost`、`BUILTIN_PRECOND_HOSTS`、`NEXT10_HOST_TO_PRECOND_HOST`、`lookupBuiltinPrecondHost`）；删除 [`compiler/src/sema/builtin_sync.ts`](../../compiler/src/sema/builtin_sync.ts) 中 `normalizePrecondHost` 的字符串特判；[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts) 导出 `builtinHostOf` 共用同一常量（对齐 `[N]T`/`Array`、`arena T`/`ArenaRef`、`arena(mut) T`/`ArenaMutRef`、`arena str`/`ArenaStr`、`literal` 等全部 13 类宿主），保持 `runtime/` 零 `verify/` 依赖。
  2. **双向失败关闭**：`builtin-sync` / `builtin-check` 遇带 `requires` 但宿主不在 `NEXT10_HOST_TO_PRECOND_HOST` 时直接报错；`jrt.ts` `builtinLenForPrecond` 改为穷举分发并移除 `String`/`str` 码点计长（对 `String`/`str`/`literal` 及无长度宿主统一返回 `null`），`checkBuiltinPreconditions` 通过 `requireSelfLen()` 在 `self.len()` 相关规则缺 `selfLen` 时抛内部错误失败关闭（抛错前仍释放 `ownArgs`）。
  3. **守卫与 M8 自验**：[`compiler/tests/runtime/jrt_tests.ts`](../../compiler/tests/runtime/jrt_tests.ts) 新增第 96 项 D283 守卫（核对全部 13 类宿主 1:1 对齐、`BUILTIN_PRECONDITIONS` 宿主键闭集、生成器与运行期双向失败关闭）；导出副本 `git archive 67621d2e` 实测 M8-1（`[N]T.get_opt` 跑 `r02_array_get_opt_requires.jn` 报 `INDEX_OUT_OF_BOUNDS`）、M8-2（`arena T` / `arena(mut) T` / `arena str` 零改 `jrt.ts` 自动报 `BAD_LENGTH` / `INDEX_OUT_OF_BOUNDS`）、M8-3（`String.slice` 报内部错误不按码点静默检查）、M8-4（未登记宿主 `i64` 在 `builtin-sync` / `builtin-check` 均直接报错）。
  4. **台账**：[`docs/ledger/compiler.md`](../ledger/compiler.md#d283) `D283` 总览改为 `待验收`，轨迹追加 `→ 已修，待独立验收`。未改规范、未改 `.jni`、未动 `D170`/`D282`。
- **提交态自检实测（导出副本 `git archive 67621d2e`）：**
  - 四大真值源（`grammar-check` / `diag-check` / `attr-check` / `builtin-check`）全部零漂移；`npm run typecheck` `tsc 0 错误`；
  - `node tools/regress.ts`：**41 / 41 通过**（123.2s；E18 `jrt_tests` **96 passed**，含第 90 项架构守卫与第 96 项 D283 守卫；E20 `exec_tests` 96 passed；E23/E24 健全性缺陷 0/0；E41 74 例分歧 0）；
  - `node tools/regress.ts --catalog`：**309 / 309 一致**；`node tools/docs_audit.ts`：**失效链接 0 个**；
  - `node tools/preflight.ts --task T-20261126-builtin-size-index-faults --base develop`：将在紧邻文档提交后于最终 HEAD 复测并保证退出码 0。
- **下一步：** 交 `claude-acceptance` 做 `D283` 定点复核。

## 复核结论（返工 2：D283）

- **结论：** 已验收
- **验收方和时间：** `claude-acceptance`，2026-11-26；验收对象 `667d3643`
- **报告：** [`2026-11-26_builtin_size_index_faults_acceptance_rework2.md`](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework2.md)
- **门禁实测：** `regress --full` 41/41，E16x 差异 0；`--catalog` 309/309；`preflight` 通过；`impact_scan` 只有预测内 1 条。
- **`D283`：** 宿主名只在一处定义、生成侧与运行期侧都失败关闭，属根本解决。M8 复做后自动生效；篡改映射、`literal` 误判两刀变异都让守卫变红。台账 `D283` 已验收。
- **范围外新登记：** fuzz 种子 `20280030` 撞出 1 例基线既有内存健全性缺陷，登记 `D287`（🔴 Major）：`drop` 掉 `heap fn` 闭包后再调用，检查器漏报。与本单根因无关，不阻塞合入。
