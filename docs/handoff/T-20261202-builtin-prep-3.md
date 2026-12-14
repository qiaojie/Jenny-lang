# T-20261202-builtin-prep-3：`std` Phase 1.1 内建清障第 3 片收官（`Builtin-Prep-3`）—— 序列 `swap`/`as_mut_slice`、切片元素级冻结 `elemFrozen` 根治 `D335`/`D337`、`[N]T` 回写 `D336`、`SlotBuf` 读写下标、`arena.jni` 子切片与 `D341` 扩展 Trait 分派

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-builtin-prep`](../orchestrator/batches/B-20261202-builtin-prep/plan.md) 第 3 单（收官单），**依赖 `T-20261202-builtin-prep-2` 合入**，**带第 0 步（`step0_required: true`）**。
- **所属计划与提案：** [`2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3.2 门禁 G2 `Builtin-Prep-3`；收官已拍板提案 [`P-37 v2`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)（§3.1、§3.3、§3.6 前半、§6 第 3 片、附录 C.2 #1 及附录 D：`P37-Q1 = 1A`、`P37-Q3`、`P37-Q6`、`P37-Q8 = A`）与 [`P-36 v2`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)（`P36-Q3 = C` 第二层 `D341` 分派）。
- **分支和起点：** 编排器在 `T-20261202-builtin-prep-2` 合入 `develop` 后从最新基准创建 `orch/T-20261202-builtin-prep-3`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不单独交；由第 0 步在任务日志开头完成 `ownership_checker.ts` `elemFrozen` 全路径形式化落点核对与影响面预测。
- **规范变更级别：** A 级已拍板提案收尾落地（第 3/3 步：同批更新 `core/01 §2`、`core/02 §3.5/§4.3`、`core/03 §3.2/§3.3`、`surface/03 §2–§3`、`next/09`、`vec.jni`/`scalars.jni`/`slots.jni`/`arena.jni`、`builtin-sync` 生成物、编译器与语料）。
- **落地的提案：** [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)（全案 3 步收官：实施方须把 `P-37` 卷首状态与 [`proposal/README.md`](../design/specs/proposal/README.md) 改为“实施完成，待独立验收”，验收线判“已验收”时在这两处追加“已验收”）。
- **台账：** 关闭 [`BG1`](../ledger/builtin_gaps.md#bg1)、[`BG3`](../ledger/builtin_gaps.md#bg3)、[`BG6`](../ledger/builtin_gaps.md#bg6)、[`D335`](../ledger/compiler.md#d335)、[`D336`](../ledger/compiler.md#d336)、[`D337`](../ledger/compiler.md#d337)、[`D338`](../ledger/compiler.md#d338)、[`D341`](../ledger/compiler.md#d341)；为观察项 [`AF1`](../ledger/ai_friction.md#af1) 挂载 `E0106` 精确 `fixRecipe`（`AF1` 本身维持“观察中”供 `Orch-Std-4`/`Wave 1A` 统计）。

## 用户已定（2026-12-02 `P-37` & `P-36` 附录 D 拍板结论）

1. **序列 `swap`、`as_mut_slice` 与 `as_slice` 宿主可变权限跟随（`P37-Q1 = 1A` + `AF1`）**：
   - `vec.jni`（`Vec<T>`）与 `scalars.jni`（`Slice<T>`、`Array<T, N>`）补齐 `@builtin(method_meta, drops = "none") pub fn swap(mut self, i: isize, j: isize)`（越界抛 `INDEX_OUT_OF_BOUNDS`；`jrt` 必须交换既有 `Cell.value` 并递增两端 `Cell.gen++`，严禁替换 `Vec.cells` 中的 `Cell` 对象引用；`ArenaMutSlice` 上调用 `arenaSliceElemWriteCheck`）；
   - `Vec<T>` 与 `Array<T, N>` 新增 `@builtin(builtin_fn, ret_view = "selfPlace", drops = "none") pub fn as_mut_slice(mut self) -> []T`，并在 `ownership_checker.ts` 统一路径入口 **`rootPath(e)`** 将 `recv.as_mut_slice()` 穿透为 `{ ...rootPath(recv), indexed: true }`（锁死同调用双可变别名 `two_mut(mut v.as_mut_slice(), mut v.as_mut_slice())`）；局部绑定 `var s = v.as_mut_slice()` 求值后宿主进入标准 `FrozenByView(s)`；
   - **`Vec`/`[N]T.as_slice(self)` 维持 `D233 Q1=A` 跟随宿主可变权限，不打 `!ro`**（100% 保活 `E0106-P3/P8/P9/P10/P12/P13`）；当用户内联误写 `f(mut v.as_slice())` 触发 `E0106` 时，输出定向 `fixRecipe` 提示改写 `f(mut v.as_mut_slice())`（落实 `AF1`）；
   - **修复 `D336`**：`jrt.ts` 中定长数组 `[N]T` 的 `.as_slice()`、`.as_mut_slice()` 与 `a[i..j]` 与原数组元素槽建立双向共享 `Cell` 代理，使可变切片写入与 `swap` 准确回写原数组 `a`。
2. **单点切片下标 `Origin` 穿透与可传递 `elemFrozen` 双向冻结法则（根治 `D335` + `D337`）**：
   - 凡穿过任意切片表达式单点下标 **`sliceExpr[idx]`**（含标识符 `r`、字段/元组 `h.s` / `t.p0`、内联临时 `outer.as_slice()`、守卫投影 `g.v.as_slice()`；不含区间子切片 `sliceExpr[a..b]`）派生的四类载体——① `originOf` 子视图与闭包捕获初值、② `hostLockTokens` 位置/模式借用与可空窄化锁（**严禁在内联临时 `outer.as_slice()[0]` 上因过滤 `"temp"` 退化为空集 `{}`！**）、③ `erasedOrigin` 栈 `dyn`/`mut dyn` 擦除、④ `for` 元素遍历——统一并入 `Origin(sliceExpr)` 全部源根令牌并打上可传递 **`elemFrozen`** 标记（未过单点下标的顶层切片转手 `val r2 = r` / `r[a..b]` 不打 `elemFrozen`，保活 `D233 H03`）；
   - **双向拦截（挂接在统一 `placeWriteError` / `checkReceiver(..., "mut")` 与宿主修改/销毁关口，见 `P-37` 附录 C.2 #1）**：源根存在活跃 `elemFrozen` 期间，对同源任何切片执行 `s[i] = rhs`、`s[i] += rhs`、`s[i].field = rhs`、`s[i].mut_method()`、`s.swap(...)`、`f(mut s)`、`f(mut s[i])`、`mut dyn` 擦除，以及对源宿主绑定自身执行元素覆写/`clear`/`push`/`mut` 出借/`own`/`drop`，一律静态报 **`E0202_VIEW_INVALIDATION`**。
3. **`SlotBuf<T>` 原语与已占用槽读写下标 + `D338` 后半 + `arena.jni` 子切片（`P37-Q3`、`P37-Q6`、`P37-Q8 = A`）**：
   - `slots.jni` 补齐 `set(mut self, idx: isize, own item: T) -> T?`（含 `gc` 载荷时 `jrt` 经 `withTransientCompositeRoot` 保活防漏根）、`swap_slots`、`clear`（`drops = "T"`）以及**仅限已占用槽位**的 `index_place` 与 `index_mut_place`（`0 <= i < cap && is_occupied(i)`，越界或空槽均抛 `INDEX_OUT_OF_BOUNDS`，原位覆写/借用保持 `len` 与占用位图恒定）；接通 `SlotBuf` 在 `builtin_precond_hosts.ts`（`self.cap()` 前置查询）、`call_sig.ts`（`lvalueType`/`elemOf`）、`gen.ts`（`lvaluePath`）与 `jrt.ts`（`elemLoc`/`uindexAt`）全链路；
   - **根治 `D338` 后半**：在 `decl_check` 中对仅实现只读下标（无 `index_mut_place` / `@operator("[]=")`）的类型静态拒绝 `f(mut x[i])`、`x[i].mut_method()` 与 `x[i].field = v`（报 `E0339` / `E0106`）；
   - `rd_parser.ts` / `builtin_sync.ts` 为 `@builtin(builtin_op, op = "slice_range")` 开放 `ret_view = "none"`，在 `arena.jni` 忠实登记 `ArenaStr`、`ArenaSlice<T>`、`ArenaMutSlice<T>` 的区间子切片。
4. **打通 `D341`（`[]T` / `[N]T` 扩展 Trait 分派、`BUILTIN_HOSTS` 默认方法查找与 `mod.fn` 函数值发射）**：
   - 在 `decl_index.ts`、`member_access.ts`、`call_sig.ts`、`gen.ts` 与 `jrt.ts` 全链路打通本包公开扩展 Trait 对 `TypeSlice`（`[]T`）与 `TypeArray`（`[N]T`）的实现与跨模块点调用（`r03`/`r04`），并补齐 `member_access.ts` 对 `BUILTIN_HOSTS` 查找未覆写 Trait 默认方法（`P4b`）；
   - 在 `gen.ts` 补齐模块限定函数值实参 `mod.fn`（如 `apply(s, str.trim)`）的 JS 闭包发射（`r08b`；前端效果记录已随 `D133` 就位）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **`elemFrozen` 与 `D233` 兼容推演表**：对照实时 `ownership_checker.ts` 逐一列出 `originOf`、`hostLockTokens`、`erasedOrigin`、`ForStmt`、`placeWriteError`、`checkReceiver`、`checkFrozen` 的精确行号与改动点，在纸面上逐格核验归档基线探针 `p1a`～`p1k`、红队探针 `r01a`～`r05`、以及既有 `D233` 语料 `E0106-P3/P8/P9/P10/P12/P13` 与 `H01`～`H21` 的预期结果（存量 `D233` 正例必须 100% 保持 0 诊断！）。
2. **`SlotBuf`、`D338` 后半与 `D341` 触点核对**：核对 `decl_index.ts` / `member_access.ts` / `gen.ts` / `jrt.ts` 中 `TypeSlice` / `TypeArray` 的类型键表示（如 `Slice` / `Array` 或结构模式匹配）与 `mod.fn` 值发射点，确保零双套分派。
3. **影响面预测（`impact-predict`）**：预扫确认存量语料 0 预测外拒绝/接受；`## 待用户裁定项` 若为空写“无”。

## 1. 必读

- 提案与台账：[`P-37 v2`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) §3.1、§3.3、§3.6、§5、§6、附录 A/C/D；[`builtin_inherent_impl.md`](../ledger/builtin_inherent_impl.md)（`BI1`）；[`ai_friction.md`](../ledger/ai_friction.md)（`AF1`）；[`compiler.md`](../ledger/compiler.md) `#d335`～`#d338`、`#d341`。
- 归档探针：[`2026-12-02_p37_builtin_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/README.md)（`p1a`～`p1k`, `p2`, `p4`）与 [`2026-12-02_p36_p37_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/README.md)（`p37/r01a`～`r05`, `r07`；`p36/r03`, `r04`, `r10`）。
- 规范与源码：[`core/01 §2`](../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`core/02 §3.5 & §4.3`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/03 §3.2 & §3.3`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`surface/03 §2–§3`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)、[`next/09`](../design/archive/v0.2-working-specs/specs/next/09_attributes_registry.md)、`library/builtin/{vec, scalars, slots, arena}.jni`、`ownership_checker.ts`、`decl_check/{call_sig, check, decl_index, member_access}.ts`、`gen.ts`、`jrt.ts`。

## 2. 要做什么

1. **真值源与规范同批更新**：
   - 放开 `slice_range` `ret_view = "none"`，更新 `vec.jni`、`scalars.jni`、`slots.jni`、`arena.jni` 与 `builtin_precond_hosts.ts`（`SlotBuf` 容量前置条件），跑 `cd compiler && node src/jenny.ts builtin-sync`；
   - 同批更新 `core/01 §2`、`core/02 §3.5/§4.3`、`core/03 §3.2/§3.3`、`surface/03 §2–§3`、`next/09`。
2. **所有权检查器、类型检查器、代码生成与 `jrt` 实现**：
   - `ownership_checker.ts`：落地 `elemFrozen` 四载体穿透与双向拦截（`D335`/`D337`）、`rootPath` 穿透 `as_mut_slice`、`mut v.as_slice()` 的 `AF1` `fixRecipe`；
   - `decl_check`：落地只读下标 `mut` 借用拦截（`D338` 后半）、`SlotBuf` 左值位置链路，以及 `[]T`/`[N]T` 扩展 Trait 分派与 `BUILTIN_HOSTS` 默认方法查找（`D341`）；
   - `gen.ts` & `jrt.ts`：实现 `[N]T` 共享 `Cell` 回写（`D336`）、`swap`（保 `Cell` 身份 + `gen++`）、`SlotBuf` 新方法与已占用槽读写下标（含 `gc` 载荷 `withTransientCompositeRoot`）、`[]T`/`[N]T` 扩展分派与 `mod.fn` 值发射。
3. **语料与单测全量固化**：
   - 将基线探针 `p1a`/`p1d`/`p1e`/`p1g`/`p1h`/`p1i`/`p1k`/`p2`/`p4` 与红队探针 `r01a`/`r01b`/`r01c`/`r02`/`r03_closure`/`r04_handle`/`r05`/`r07`、`p36/r03`/`r04`/`r10` 及 `mod.fn` 值传递全部固化为常驻语料或执行单测（含 `s[i] += rhs` / `s[i].field = rhs` / `s[i].mut_method()` 复合写拦截、`SlotBuf<gc Node>.set` 在 `--gc-audit=stress` 下零漏根、以及 `HashMap.modify` 原型在闭包抛故障时桶与 `len` 100% 完好），同步更新 `regression_catalog.md`。
4. **提案与台账收口**：
   - 将 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 卷首状态与 [`proposal/README.md`](../design/specs/proposal/README.md) 改为“实施完成，待独立验收”；
   - 将 `BG1`、`BG3`、`BG6`、`D335`、`D336`、`D337`、`D338`、`D341` 更新为“已修，待验收线关闭”并追加轨迹（`BI1` 轨迹追加 `D341` 已打通）。

## 3. 不做什么

- 不给 `Vec`/`[N]T.as_slice(self)` 加 `!ro`（严守用户 `P37-Q1 = 1A` 裁定，不得破坏 `E0106-P3/P8/P9/P10/P12/P13`）；
- 不编写 `library/std/` 业务模块实现（留后续 `std_factory` 批次）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步发现 `elemFrozen` 与任何既有已验收 `D233` 正例冲突；
- 存量 `spec_corpus` 出现预测外变化。

## 5. 完成标准

1. `impact_scan` 0 预测外差异；`builtin-check` 与全部四个 `*-check` 零漂移；`E42` 通过。
2. `cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致；`npx tsc -p .` 与 `npm --prefix tools run typecheck` 0 错误。
3. 从本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 取未用种子登记，跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`（默认档与 `--gc-audit=stress` 各一次），健全性缺陷 `0 / 0`、审计缺陷无新增。
4. **撤回变异（导出副本上做，每刀必红，记输出行）**：
   - **M1**：撤回 `hostLockTokens` 对内联临时切片 `outer.as_slice()[0]` 的 `Origin` 并入，确认 `r01b`/`r01c` 漏报 `E0202` 变红；
   - **M2**：撤回 `rootPath` 对 `recv.as_mut_slice()` 的穿透，确认 `two_mut(mut v.as_mut_slice(), mut v.as_mut_slice())` 漏报 `E0106` 变红；
   - **M3**：让 `jrt` `Vec.swap` 交换 `Cell` 对象引用而非交换 `Cell.value`，确认“持有外层切片 `val s = v.as_slice()` 观察不到或错乱 / `D336` 回写”单测变红；
   - **M4**：允许 `SlotBuf` `index_mut_place` 写入未占用空槽，确认空槽写抛 `INDEX_OUT_OF_BOUNDS` 单测变红；
   - **M5**：撤回 `D338` 后半只读 `@operator("[]")` 的 `mut` 借用检查，确认 `r07` 漏报变红。
5. `node tools/preflight.ts --task T-20261202-builtin-prep-3 --base origin/develop` 退出码 `0`。
6. 补全任务日志并在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **L0 健全性深挖（重点！）**：独立构造多跳切片视图 + 结构体/元组/闭包捕获 + 复合赋值 `s[0].x += 1` + `ArenaMutSlice` / `borrow(mut)` 守卫组合探针，验证 `D335`/`D337` 无漏网之鱼，同时核验 `D233 H03` 与 `E0106-P8/P9` 零误拒；
- **`SlotBuf` 故障安全与 GC 根审计**：验证 `SlotBuf<Entry<i64, gc Node>>` 在 `set` 替换旧满槽、`index_mut_place` 闭包中途抛可恢复故障时的 `stress` 档 GC 守恒与 `len`/占用位图不变性；
- **全案收尾**：验收通过时将 `P-37` 卷首与 `proposal/README.md` 追加“已验收”，并将 `BG1`、`BG3`、`BG6`、`D335`～`D338`、`D341` 总览状态全部改为“已验收”。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261202-builtin-prep-3` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。

## 第 0 步核对补充（claude-acceptance，2026-12-03）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 确认项 #1 放行：已在基线实测，`val a: Vec<i64> = r[0]` 和 `val b: Vec<i64> = outer[0]` 都报 E0211，只有 `outer.as_slice()[0]` 零诊断漏过；FC-6 对齐到同一口径（core/02 §4.1），按根本解决记录。
- 确认项 #2 放行，但须同批落实三件事：① core/03 §3.2 / core/02 §4.3 写入的规则须明写覆盖 Vec/[N]T/SlotBuf 单点下标和 for 元素借用，并注明依据（core/02 §4.4 for 冻结公理、core/03 §3.2 路径级冻结扩展、D335 关闭条件），不能只抄 P-37 里“切片表达式”的字面；② 核对线在基线实测到的 `val ev = outer[0].as_slice(); var s = outer.as_slice(); replace_elem(mut s)`（check 零诊断，run 报 [STALE_REF]）须固化为 E0202 反例和执行回归；③ `var s = v.as_slice(); for x in v { s[0] = x }`（i64 元素，基线 check 与 run 都通过）会新增 E0202，须固化为显式反例并写进任务日志的“需留意事项（告知）”。若 impact_scan 显示这次扩展让 library/、benchmarks/ 或存量 spec_corpus 出现新增拒绝，按交接单 §4 停单走 NEED_HUMAN。
- 确认项 #3 放行：保留原用例 ID 和文件位置，把头注释的 spec 依据改为 P-31 #19 + P-37 Q8=A。N164（读）请改用走通用路径的宿主，例如 `val r: Range<i64> = 0..4; val x: i64 = r[0]`，基线实测报 E0339“类型 `Range` 未实现下标读取运算符 @operator("[]")”；不要用 String——String 单点下标走的是 P-31 #5A 专用文案，测不到“未声明 index_place”这条通用路径。N165 用 `Range<i64>` 写下标，基线实测报 E0339。同步更新 builtins/run_tests.ts:1017 的断言。
- 确认项 #4 放行：两项都满足 SOP §4.3 的 4 项门槛；mut 捕获补 checkFrozen 的依据是 core/02 §4.6“fn[mut w] 要求 σ(w)==Alive”。两项都单列为连带修复，标注根本解决。
- FC-9 防误杀：scalars.jni:1361 的 Slice<T> 只声明了 index_place，没有 index_mut_place，因此 checkWritableIndexChain 必须明确排除 TypeSlice / Slice 宿主、[N]T、Vec，以及经 get_mut 得到的 arena 切片。请补正例语料：在 `[]T`、`[N]T`、`Vec<T>` 和已占用的 SlotBuf 上写 `f(mut s[i])`、`s[i].f = v`、`s[i] += 1`、`s[i].mut_m()`，全部不得报 E0339。另把 FC-9 里的笔误“静默外拒绝”改成“拒绝”。
- impact-predict 补核：p36/r03_slice_ext_slice/ext.jn 和 ext.jni 在基线已报 E0211（ext.jn:17:35）；borrow_cfg/build.ts 的 typeNameOf 补上 "[]T" 后，ext 侧诊断可能变化。r04_slice_ext_array 的 ext.jn/.jni 同理。原型阶段请重跑 impact_scan，有变化就补进 expected_other_change。
- 撤回变异 M1：设计卡已把内联临时切片的 Origin 穿透收拢到 placeRoots 一处，M1 的刀口应落在 placeRoots 的单点切片下标分支，并同时确认 r01b 和 r01c（some(p) 窄化锁）两条固化用例都变红。
- FlowImpl 新增的 retEf/destsEf 与 retRo/destsRo 同构，可以接受；请在任务日志的告知节注明 .jnsum（flow_summary.ts）目前不序列化 ro/ef 标记，且现在没有消费方。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施提交：** `063d740e`（代码/规范/真值生成物/语料/单测/提案状态/台账/批次 fuzz 种子）及后续收尾文档提交
- **任务日志：** [`docs/log/tasks/T-20261202-builtin-prep-3.md`](../log/tasks/T-20261202-builtin-prep-3.md)
- **核心落地（全部为根本解决，零临时补丁、零平行侧表）：**
  1. **序列 `swap` / `as_mut_slice`、`AF1` 诊断处方与 `D336` `[N]T` 双向回写（`BG1`、`D336`）**：`vec.jni`/`scalars.jni` 登记并经 `builtin-sync` 同步，`ownership_checker` 穿透 `as_mut_slice` 并为 `mut v.as_slice()` 发出 `AF1` 专属 `E0106` `fixRecipe`，`jrt.ts` 实现 `swapVec`（交换 `Cell.value` + `gen++` 保持外切片同步）/`swapSlice`/`swapArray` 与 `Rec.elemCells` 双向代理写回；
  2. **`elemFrozen`（`!ef`）根治 `D335`/`D337`**：零平行侧表扩展令牌后缀 `[!ro][!ef]` 与 `FlowImpl.retEf`/`destsEf`，覆盖切片/容器单点下标、`for` 元素借用、`dyn` 擦除、复合包裹、闭包与 `ArenaMutSlice`，补 FC-6 `copyTempSliceIndex`（`E0211`）与连带修复 `fn[mut]` `checkFrozen`，100% 保活 `D233` 正例；
  3. **`SlotBuf` 已占用槽读写下标（`BG3`）、`D338` 后半与 `arena` `slice_range`（`BG6`）**：`slots.jni` 登记 `set`/`swap_slots`/`clear` 与 `index_place`/`index_mut_place`，`decl_check` 补 `indexElemOf` 与 `checkWritableIndexChain`（FC-9 防误杀），`arena.jni` 开放 `ref_ctor` 专属 `ret_view = "none"` 并登记三类 `slice_range`；
  4. **`D341` 扩展 Trait 分派与模块函数值**：打通 `[]T`/`[N]T`（含 `const N`）扩展 Trait 全链路、`BUILTIN_HOSTS` 未覆写默认方法（`P4b`）及非泛型/泛型 `mod.fn` 函数值发射；
  5. **规范、提案与台账同步**：更新 `core/01`、`core/02`、`core/03`、`surface/03`、`next/09`、`next/10`、`P-37` + `proposal/README.md` 与 `BG1`/`BG3`/`BG6`/`D335`～`D338`/`D341`/`BI1`/`AF1` 台账。
- **关键实测结果（提交态 `063d740e` 导出副本）：**
  - `regress.ts`：**45 / 45 通过**（`E16` `2974/2974`，`E18` `140 passed`，`E19` `tsc 0 错误`，`E20` `180 passed`，`E26` `56 类 / 3 错误 / 50 常量 / 553 方法`，`E42` `120/120 & 198/198`）；`--catalog`：**310 / 310 一致**；`tools typecheck`：**0 错误**；
  - `impact_scan`（vs `develop`）：`expected_new_reject` 9/9、`expected_new_accept` 5/5、`expected_other_change` 7/7（含实施期补列 4 份历史只读探针/v2.0 归档），`library/builtin`、`library/std`、`benchmarks/` 与存量 `spec_corpus` **0 预测外变化**；
  - 双档 `fuzz`（批次种子 `598707005`，`--n 3000`）：默认档与 `--gc-audit=stress` 档均 `2056` 变异体、`341375` 步、健全性缺陷 `0 / 0`、审计缺陷 `0`、R5b `0`；
  - 导出副本 5 组撤回变异（M1～M5）：**5 / 5 全部精准变红**（M1 使 `E0202-N115`/`N116` 双红）。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-03；验收对象 `ddecaa36`；报告 [`2026-12-03_builtin_prep_3_acceptance.md`](../tests/2026-12-03_builtin_prep_3_acceptance.md)，留出探针 [`2026-12-03_builtin_prep_3_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/)（71 格全部符合）。
- **门禁（主控实测）：** `regress --full --with-cli` 45/45、`--catalog` 一致、`impact_scan` 0 预测外、新种子 `598707006` fuzz 健全性 0/0、审计 0。
- **判定依据：** 9 项修复实现正确、均为根本解决；但 `core/03 §3.3` 新增“`elemFrozen` 跨调用传播”（`FlowImpl.retEf` / `destsEf`）撤回后全仓门禁仍绿（验收线变异 V2 / V2b），属漏测（SOP §4 第 3 条）。
- **返工清单：**
  1. `spec_corpus/E0202/` 补反例锁 `retEf`（单模块包装返回 `return r[0].as_slice()` + 调用方别名切片写；跨模块限定或成员导入包装各一条）与 `destsEf`（`put(r, mut h)` 内 `h.e = r[0].as_slice()` 后别名切片写）；
  2. 补正例锁“从只读切片形参返回元素视图”合法（基线误报 `E0207`）并实跑断言；
  3. 导出副本重做撤回 `retEf`、撤回 `destsEf` 两刀变异，各自让新增用例变红，输出行记入任务日志；
  4. 任务日志 FC-4 回填与 `D335` 状态轨迹“跨函数”覆盖说法按实补正（台账只追加更正子项），同步 `regression_catalog.md`。
- **新登记台账（基线既有，不计本单）：** `D367`（🔴 同源读 / `mut` 切片双形参别名致 `[STALE_REF]`，需用户裁定调用点规则）、`D368`（🟡 用户下标算符复合赋值不回写）。
- **台账 / 提案收尾：** 本轮退回，未追加“已验收”。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **返工提交：** `69c7b989`（4 组新语料 + `D335` 台账追加更正子项）及后续返工收尾文档提交（编译器实现代码零改动）
- **返工清单逐项闭环：**
  1. **`retEf` / `destsEf` 跨调用反例锁定**：新增 [`E0202-N132.jn`](../../compiler/tests/spec_corpus/E0202/E0202-N132.jn)（单模块包装返回 `retEf`）、[`E0202-N133/`](../../compiler/tests/spec_corpus/E0202/E0202-N133/case.jn)（跨模块限定 `a.first_view(r)` `retEf` 多文件包语料）与 [`E0202-N134.jn`](../../compiler/tests/spec_corpus/E0202/E0202-N134.jn)（`put(r, mut h)` 去向边 `destsEf`）；
  2. **合法返回正例锁定**：新增 [`E0207-P37.jn`](../../compiler/tests/spec_corpus/E0207/E0207-P37.jn)（从只读切片形参合法返回 `r[0].as_slice()` 并由 `good()` 实跑断言 `ev.len() == 2 && ev[0] == 42 && ev[1] == 99`，在 `develop` 基线导出副本上实测误报 `E0207`）；
  3. **导出副本两刀撤回变异全红**：撤回 `ownership_checker.ts:2568` `recordFlowImplEdge` 写 `retEf` 使 `E0202-N132` 与 `E0202-N133` 双双报“缺 `E0202`”（`run 2/4`）；撤回 `:2584` 写 `destsEf` 使 `E0202-N134` 报“缺 `E0202`”（`run 3/4`），精确输出行已写入任务日志；
  4. **文档与台账按实补正**：更新任务日志 FC-4 回填并追加返工实测记录，在 `docs/ledger/compiler.md` `D335` 轨迹末尾只追加更正子项，并同步 `regression_catalog.md`。
- **返工实测（提交 `69c7b989` 独立导出副本）：** `regress.ts` **45 / 45 通过**（`E16` 共 3000 条、`run 2978/2978` 通过，`E23` 接受且干净 629 / 拒绝且违例 312 / 健全性缺陷 0/0，`E34` 3085 单元 / 接受 874 / capability 0），`--catalog` **310 / 310 一致**。

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-12-03；验收对象 `8fe712f3`；报告 [`2026-12-03_builtin_prep_3_acceptance_rework.md`](../tests/2026-12-03_builtin_prep_3_acceptance_rework.md)。
- **复核要点：** 返工补入 `E0202-N132`/`N133`/`N134` 与 `E0207-P37`，验收线独立复做撤回 `retEf`、撤回 `destsEf`、撤回切片下标取 `Origin` 三刀均变红；首轮 71 格留出探针复跑全部符合；主控 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0。
- **收尾：** `BG1`/`BG3`/`BG6`/`D335`～`D338`/`D341` 追加“已验收（根本）”；`P-37` 卷首与提案总表追加“已验收”；`AF1` 观察中、`BI1` 开放不变；`D367`、`D368`（基线既有）仍开放待排期。
