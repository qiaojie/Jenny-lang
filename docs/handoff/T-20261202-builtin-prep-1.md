# T-20261202-builtin-prep-1：`std` Phase 1.1 内建清障第 1 片（`Builtin-Prep-1`）—— 整数位指令与安全 `abs`、浮点 IEEE 754 数学内建、`Vec.extend_from_slice` 与内建泛型约束通用校验（`BG4` + `BG5` + `BG6`后半 + `D338`前半）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-builtin-prep`](../orchestrator/batches/B-20261202-builtin-prep/plan.md) 第 1 单（无批内前置），**带第 0 步（`step0_required: true`）**。
- **所属计划与提案：** [`2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3.2 门禁 G2 `Builtin-Prep-1`；落实已拍板提案 [`P-37 v2`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)（§3.4、§3.5、§3.6 后半、§6 第 1 片及附录 D：`P37-Q4`、`P37-Q5 = a`、`P37-Q6`、`P37-Q7 = A`、`P37-Q9`）。
- **防撞车调度：** 主线 `S2.7` 与 `D332` 已全部验收合入 `develop` ✅；本批次会修改 `compiler/runtime/jrt.ts` 与 `library/builtin/*.jni`，须与轨 B [`B-20261201-jrt-profiler-a1`](../orchestrator/batches/B-20261201-jrt-profiler-a1/plan.md) **按序错峰串行**（严禁同时跑两个改 `jrt.ts` 的批次），但可与纯前端的 [`B-20261202-std-prep-frontend`](../orchestrator/batches/B-20261202-std-prep-frontend/plan.md) 并行（若两者一前一后合入更省 `call_sig.ts` 邻近行合并）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261202-builtin-prep-1`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不单独交；由第 0 步在任务日志开头核对实时 `HEAD` 触点与影响面预测。
- **规范变更级别：** A 级已拍板提案分步落地（第 1/3 步：本单同批切换 `core/01 §1.3` 整数/浮点条文、`surface/03` `Vec.extend_from_slice`、`scalars.jni`/`vec.jni` 真值源、`builtin-sync` 生成物、编译器与语料；`P-37` 其余章节明确划归批内后续第 2、3 单）。
- **落地的提案：** [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 第 1 步（共 3 步；全案状态翻转留第 3 单 `T-20261202-builtin-prep-3`）。
- **台账：** 关闭 [`BG4`](../ledger/builtin_gaps.md#bg4)、[`BG5`](../ledger/builtin_gaps.md#bg5)，部分推进 [`BG6`](../ledger/builtin_gaps.md#bg6)（后半 `extend_from_slice`）与 [`D338`](../ledger/compiler.md#d338)（前半内建泛型约束通用检查；后半可变下标留第 3 单收尾关闭）。

## 用户已定（2026-12-02 `P-37` 附录 D 拍板结论）

1. **整数位操作与安全 `abs`（`P37-Q4`、`P37-Q7 = A`、`P37-Q9`）**：
   - 8 个定宽整数（`i8..i64`、`u8..u64`，经 `@builtin(target_alias)` 自动覆盖 `isize`/`usize`）统一新增：`count_ones(self) -> isize`、`count_zeros(self) -> isize`、`leading_zeros(self) -> isize`、`trailing_zeros(self) -> isize`、`leading_ones(self) -> isize`、`trailing_ones(self) -> isize`（统一返回 `isize`，`ensures 0 <= result`），以及无符号位移参数 **`rotate_left(self, n: u32) -> Self`**、**`rotate_right(self, n: u32) -> Self`**（对齐既有 `wrapping_shl(self, rhs: u32)`，全函数零负值故障）；
   - 有符号整数（`i8..i64`、`isize`）新增：`checked_abs(self) -> Self?`、`wrapping_abs(self) -> Self`、`saturating_abs(self) -> Self`、`unsigned_abs(self) -> UnsignedSelf`；其中 **`isize.unsigned_abs(self)` 返回类型须经 `builtin_sync.ts` / `builtin_index.ts` 的 `target_alias` 伴随映射展开为平台对称的 `usize`**（64 位对应 `u64`、32 位对应 `u32`，绝不可硬编码停留为 `u64`）。
2. **`f32` / `f64` 直接挂载 IEEE 754 数学原语并修正 `jrt` 预埋偏差（`P37-Q5 = a`、`P37-Q9`）**：
   - 在 `scalars.jni` `impl f32` / `impl f64` 补齐（共 29 个，按 Q1 选 A 对齐 `P-37 v2` §3.5，删去原笔误 `signum`）：`abs`、`floor`、`ceil`、`round`、`trunc`、`fract`、`copysign`、`min`、`max`、`clamp(self, min_val, max_val)`（`requires min_val <= max_val`）、`sqrt`、`cbrt`、`hypot`、`exp`、`exp2`、`ln`、`log2`、`log10`、`powf`、`powi(self, n: i32)`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`、`is_sign_positive`、`is_sign_negative`；
   - **严格锁定三项 IEEE 754 语义并修正 `jrt.ts` 既有偏差**：
     1. `round` 严格执行 **`roundTiesToAway`**（半值远离零：`(-2.5).round() == -3.0`、`(-0.2).round()` 保留 `-0.0` 符号位；严禁用 JS `Math.round(-2.5) === -2`）；
     2. `min` / `max` 严格执行 IEEE 754 **`minNum` / `maxNum`**（若一侧为 `NaN`，返回另一侧非 `NaN` 值；两侧均 `NaN` 返回 `NaN`；保留 `-0.0 < +0.0`）；
     3. `clamp` 当违反 `min_val <= max_val`（含 `min_val` 或 `max_val` 为 `NaN`，即 `!(min_val <= max_val)`）时，统一触发可恢复级故障 **`CONTRACT_VIOLATION`**（`f32` 所有运算结果须经 `Math.fround` 窄化到 IEEE 754 binary32）。
3. **`Vec<T: NonView + Clone>.extend_from_slice` 与 `D338` 前半（`P37-Q6`）**：
   - 在 `vec.jni` 新增条件块 `impl<T: NonView + Clone> Vec<T> { @builtin(method_meta, drops = "none") pub fn extend_from_slice(mut self, src: []T) ensures self.len() == old(self.len()) + src.len() }`；
   - **通用根治 `D338` 前半**：在 `decl_check` 内建实例方法与内建关联函数调用统一入口遍历 `BuiltinSig.typeParamBounds`，代入宿主类型实参与方法类型实参后调用 `satisfiesTrait` 校验，不满足一律报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（拦截 `Vec<heap i64>.extend_from_slice`，并核查是否可一并收敛 `ForStmt` 中对 `Range<T>.iterate` 的硬编码约束补丁）；
   - **克隆故障异常安全**：`gen.ts` / `jrt.ts` 实现 `extend_from_slice` 时对元素逐个执行完整 `valClone`（含用户泛型 `Clone.clone` 字典分派）；若第 $k$ 个元素的自定义 `clone` 抛出可恢复故障，必须先逆序析构本次已克隆的 $0..k-1$ 临时元素并保持原 `Vec` 长度与原元素完好无损，再传播故障。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **实时 `HEAD` 触点核对**：
   - 核对 `builtin_sync.ts` 与 `builtin_index.ts` 中 `isize`/`usize` `target_alias` 展开逻辑，给出让 `i64.unsigned_abs() -> u64` 在 `isize` 上精确映射为 `isize.unsigned_abs() -> usize`（32 位目标下来自 `i32 -> u32` 同样得 `usize`）的无特判实现；
   - 核对 `builtin_precond_hosts.ts`、`builtin_sync.ts`（`builtinPreconditionEntries`）与 `jrt.ts`（`builtinHostOf` / `checkBuiltinPreconditions`）：确认 `f32`/`f64` 的 `requires min_val <= max_val` 前置条件生成 `CONTRACT_VIOLATION` 的完整链路；
   - 核对 `decl_check`（`call_sig.ts` / `check.ts`）中 `BUILTIN_METHODS` 调用签名解析点，确认 `BuiltinSig.typeParamBounds` 挂载与代入检查的唯一入口；
   - 核对 `jrt.ts` 预埋的 `round`/`min`/`max`/`clamp` 等标量方法行号（起草时约 `:6595-6635`）及 `gen.ts` 发射 `extend_from_slice` 所需元素字典的传参形态；若 `compiler/runtime/gc_rt.ts` 仍残留已从前端移除的 `case "VecDeque": case "HashMap": case "LruCache":` 死分支，可在本单碰 `runtime/` 时顺手清理。
2. **影响面预测（`impact-predict`）**：确认全仓存量测试对新增 `BuiltinSig.typeParamBounds` 检查零误伤；`## 待用户裁定项` 若为空写“无”。

## 1. 必读

- 提案与台账：[`P-37 v2`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) §3.4、§3.5、§3.6、§5、§6、附录 A/C/D；[`builtin_gaps.md`](../ledger/builtin_gaps.md) `BG4`～`BG6`；[`compiler.md`](../ledger/compiler.md) `#d338`。
- 归档探针：[`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p37/`](../design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/README.md)（`r06_inherent_impl_bounds_hole.jn`、`r06b_pipe_range_char.jn`）。
- 规范与源码：[`core/01 §1.3`](../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`surface/03 §2`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)、[`library/builtin/vec.jni`](../../library/builtin/vec.jni)、[`builtin_precond_hosts.ts`](../../compiler/src/core/builtin_precond_hosts.ts)、[`builtin_sync.ts`](../../compiler/src/sema/builtin_sync.ts)、[`builtin_index.ts`](../../compiler/src/sema/builtin_index.ts)、[`call_sig.ts`](../../compiler/src/verify/decl_check/call_sig.ts)、[`gen.ts`](../../compiler/src/backend/js/gen.ts)、[`jrt.ts`](../../compiler/runtime/jrt.ts)。

## 2. 要做什么

1. **先改真值源并跑 `builtin-sync`**：
   - 更新 `library/builtin/scalars.jni`（文档表 + 声明蓝图：整数位操作、安全 `abs`、`f32`/`f64` 数学方法）与 `library/builtin/vec.jni`（文档表 + `impl<T: NonView + Clone> Vec<T>` 的 `extend_from_slice`）；
   - 更新 `builtin_precond_hosts.ts`、`builtin_sync.ts`、`builtin_index.ts`，运行 `cd compiler && node src/jenny.ts builtin-sync` 刷新 `builtins*.gen.ts` 与 `next/10_builtins_registry.md`；
   - 同批更新 `core/01_types.md` §1.3 与 `surface/03_stdlib_surface.md` 对应条文。
2. **静态检查与代码生成 / `jrt` 实现**：
   - 在 `decl_check` 通用落地 `BuiltinSig.typeParamBounds` 检查（报 `E0515`）；
   - 在 `gen.ts` 与 `jrt.ts` 完整实现全部新增整数/浮点方法（严格遵守有符号/无符号位宽掩码、`roundTiesToAway`、`minNum`/`maxNum`、`clamp` `CONTRACT_VIOLATION` 与 `f32` `Math.fround`）及带克隆异常逆序回滚的 `Vec.extend_from_slice`。
3. **语料与执行单测**：
   - 新增 `E0515` 正反例语料（`Vec<UniqueNoClone>.extend_from_slice` 报 `E0515`、`Range<NonOrd>.iterate()` 走统一内建约束报 `E0515`、`Vec<CloneStruct>.extend_from_slice` 正例运行通过）；
   - 在 `exec_tests.ts` / `jrt_tests.ts` 覆盖：① 8 种定宽整数 + `isize`/`usize` 的 `count_ones`/`leading_zeros`/`trailing_zeros`/`rotate_left`/`rotate_right` 极值（`0`、`-1`、`MIN`、`MAX`、位移超位宽取模）；② `MIN.checked_abs() == null`、`MIN.wrapping_abs() == MIN`、`MIN.saturating_abs() == MAX`、`isize.MIN.unsigned_abs()` 返回 `usize` 且等于 `isize.MAX.as<usize>() + 1`；③ `f32`/`f64` 的 `(-2.5).round() == -3.0`、`(-0.0).round()` 负零符号保留、`NaN.min(1.0) == 1.0`、`clamp` 传 `lo > hi` 或 `NaN` 抛 `CONTRACT_VIOLATION`；④ `Vec<WithCustomCloneAndDrop>.extend_from_slice` 在第 $k$ 个元素 `clone` 抛故障时 0 泄漏、原 `Vec` 长度与元素不变；同步更新 `regression_catalog.md`。
4. **台账同步**：在 `builtin_gaps.md` 将 `BG4`、`BG5` 更新为“已修，待验收线关闭”（`BG6` 轨迹追加后半已完成），在 `compiler.md` `D338` 状态轨迹追加前半已完成（保持状态为开放留第 3 单收口关闭）。

## 3. 不做什么

- 不触碰字符串 `as_bytes`/`D170`（归第 2 单 `Builtin-Prep-2`）；
- 不触碰 `swap`/`as_mut_slice`/`D335`/`D336`/`D337`/`SlotBuf`/`D341`（归第 3 单 `Builtin-Prep-3`）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步 `## 待用户裁定项` 非空，或存量测试因新增内建方法名产生非预期冲突。

## 5. 完成标准

1. `impact_scan` 0 预测外差异；`builtin-check` 及全部四个 `*-check` 零漂移；`E42`（`formal_diff.ts`）通过。
2. `cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致；`npx tsc -p .` 与 `npm --prefix tools run typecheck` 0 错误（不要求实施方跑 `--full --with-cli`）。
3. 从本批次 `docs/orchestrator/batches/B-20261202-builtin-prep/fuzz_seeds.json` 取未用种子登记并跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`，健全性缺陷 `0 / 0`。
4. **撤回变异（导出副本上做，每刀必红，记输出行）**：
   - **M1**：注释掉 `decl_check` 中 `BuiltinSig.typeParamBounds` 检查，确认 `Vec<UniqueNoClone>.extend_from_slice` 语料漏报 `E0515` 变红；
   - **M2**：将 `jrt.ts` `round` 退回 `Math.round(x)`，确认 `(-2.5).round() == -3.0` 单测变红；
   - **M3**：删去 `extend_from_slice` 克隆中途故障时的临时元素逆序析构或长度恢复，确认异常回滚/泄漏审计单测变红；
   - **M4**：撤回 `isize.unsigned_abs` 的 `usize` 目标别名返回映射，确认 `val u: usize = (-5isize).unsigned_abs()` 类型检查变红。
5. `node tools/preflight.ts --task T-20261202-builtin-prep-1 --base origin/develop` 退出码 `0`。
6. 补全任务日志并在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- 核对 `builtin-check` 零漂移、`isize.unsigned_abs` 在 32/64 位类型映射下均得 `usize`；
- 留出探针重点测：自定义泛型结构体上的 `Vec<S<heap i64>>.extend_from_slice`（`S<T>` 仅 `impl<T: Clone> Clone for S<T>`）静态拦截 `E0515`、`i8.MIN` 位计数掩码无符号位污染（`(-1i8).count_ones() == 8`、`(-1i8).leading_zeros() == 0`）、`f32`/`f64` `-0.0` 与 `NaN` 边界；
- 验收通过时将 `BG4`、`BG5` 总览状态改为“已验收”并追加轨迹。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261202-builtin-prep-1` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。

---

## 人工决策记录（Q1：完成 T-20261202-builtin-prep-1 第 0 步设计卡（4f4401b2），核清全部实时触点、FC-）

- **选择：** A（(推荐) 按已拍板提案 P-37 v2 §3.5 落 29 个浮点方法（不新增 signum），修正交接单笔误）；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-03 02:17:31 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-1_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行】验收线实测 `fn dup<T: Clone>(x: T) -> T` 传 `heap i64` 零诊断（scalars.jni:1079 的 `impl<T: Clone> Clone for HeapBox<T>` 加 :681 的 `impl Clone for i64`），所以 `Vec<heap i64>.extend_from_slice` 是合法正例。按铁律 1（真值源 / 现行规范优先于转述）裁断：交接单“验收线核查要点”里的留出探针 `Vec<S<heap i64>>` 改为 `Vec<S<UniqueNoClone>>`（仍用 `impl<T: Clone> Clone for S<T>`）；P-37 §3.6 里“拦截 Vec<heap i64>”的举例同样以真值源为准。E0515 反例（含 M1）用 UniqueNoClone、heap UniqueNoClone、S<UniqueNoClone>、handle(own) i64。
- 【确认项 2 答复：放行】验收线实测 64 位下 u64 值赋给 usize 绑定零诊断（compat.ts:33 的 normScalar），交接单 M4 的端到端写法改为 `val x: isize = -5; val u: usize = x.unsigned_abs()`，只作正例；M4 撤回变异改由单元测试捕获：断言 `BUILTIN_METHODS.get("isize.unsigned_abs")` 的 retOk 和 BASE_BUILTIN_INDEX.methods["isize"] 里 unsigned_abs 的 decl 返回类型逐字都是 `usize`，两处都要断言。
- 【确认项 3 答复：放行，并补去重口径】P-33 Q2-A 具体视图豁免照 bounds.ts:1284-1295 复用。另外：在合法代码里，宿主类型自带的约束（Vec/SlotBuf 的 NonView、Range/RangeInclusive 的 Ord）在类型形成处已经由 bounds.ts 全量检查过（impl 不继承结构体约束，已实测）。如果 checkBuiltinSigBounds 在每次调用时再查一遍，会在已经非法的语料里多报 E0515，位置在新行列：E0515-N38 的 `Vec.new()` / `SlotBuf.new(4)`（期望类型来自返回类型）、E0515-N47 的 `Vec.new()` / `v.push`、E0515-N57 的 `v.len()`。impact_scan 按“文件:行:列 码”多重集比对，会记为预测外的“其他诊断变化”。推荐做法：checkBuiltinSigBounds 只查方法层额外约束，也就是 typeParamBounds 减去宿主类型自身声明的约束（取 BASE_BUILTIN_INDEX.decls 中宿主泛型形参的 bounds），现阶段实际就是 Range*.iterate 的 Int 和 extend_from_slice 的 Clone，Q2-A 豁免也随之自然满足。如果坚持全量复查，就要在编码前把上述文件按实测补进 impact-predict 的 expected_other_change，不得事后补登。
- 【FC-4 报错位置】删除 check.ts 中 Range INT_SET 硬编码、改走 checkBuiltinSigBounds 时，E0515 报错 span 仍用 iter.span（显式 `.iterate()` 和隐式 `for x in r` 两条路径都一样），保证 E0515-N3 等存量语料行列零漂移；同时保证 `for` 头里的 `.iterate()` 只由 FC-4 报一次，不和 FC-1 实例方法入口叠报。
- 【FC-5 32 位 usize 参数锚定】设计卡写“形参位只替换主别名 targetW”，但 usize 在 32 位下主别名就是 u32，和移位/旋转参数类型 `u32` 同名：按字面规则，`usize.rotate_left/rotate_right/wrapping_shl/wrapping_shr/checked_shl/checked_shr` 的 `n/rhs: u32` 会被误换成 usize，违背 FC-5 自己的要求。替换位置要以 64 位源声明为锚（64 位源里类型等于 target64 / 伴随 target64 的位置才替换），32 位单元测试除 isize 外还要覆盖 usize，并断言这几个方法的移位参数保持 `u32`。现行编译器只展开 target_64，32 位路径只用于纯函数单元测试，不要引入真实的 32 位目标。
- 【FC-6 float_le 失败关闭】builtinPreconditionEntries 新增的 `ident <= ident` 形态只对 f32/f64 宿主识别为 float_le；其他宿主遇到同一形态仍走“未识别 requires 形态抛错”分支，以免将来整数方法的 `requires a <= b` 被误分类进 jrt 的 typeof number 校验，对 IntV 抛 TypeConfusion。
- 【探针补充（只验证，不新增语义）】Vec.extend_from_slice 补一条自别名探针 `v.extend_from_slice(v.as_slice())`：如实记录现行借用规则下的静态结论；如果放行，jrt 侧“先建新 buf 再原子切换”要保证结果正确、零泄漏。fuzz 号段已核实：batchSeedRange("B-20261202-builtin-prep") = [598707000, 598708000)，首个种子 598707000 可用。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施提交**：`1881bba2`（分支 `orch/T-20261202-builtin-prep-1`，完整记录见 [`docs/log/tasks/T-20261202-builtin-prep-1.md`](../log/tasks/T-20261202-builtin-prep-1.md)）
- **已完成交付（全部为根本修复，0 临时补丁）**：
  1. **整数位操作与安全 `abs`（`BG4` → 已修，待验收线关闭）**：`scalars.jni` 登记 8 定宽整数位计数（`isize`）/`u32` 旋转与 4 有符号定宽整数安全 `abs`；新增 `sema/builtin_target_alias.ts` 实现 64 位源锚定的 `target_alias` 伴随映射（`isize.unsigned_abs() -> usize` 且 32 位 `usize` 移位/旋转参数保持 `u32`）；`jrt.ts` 补齐实现。
  2. **浮点 IEEE 754 数学原语（`BG5` → 已修，待验收线关闭，Q1=A）**：`scalars.jni` 登记 `f32`/`f64` 29 个数学原语（不含 `signum`）；`builtin_precond_hosts.ts` + `builtin_sync.ts` 接入 `f32`/`f64` 专属 `float_le` 前置规则；`jrt.ts` 修正 `round`（`roundTiesToAway` + `-0.0`）、`min`/`max`（`minNum`/`maxNum`）、`clamp`（`!(lo <= hi)` 报 `CONTRACT_VIOLATION`）与 `f32` `Math.fround` 窄化；同源修复 `gen.ts:5520` 链式/字段/下标 `f32` `scalarHint` 透传。
  3. **`Vec.extend_from_slice` 与 `D338` 前半（`BG6`/`D338` 推进，保持开放待第 3 单收口）**：`vec.jni` 新增 `impl<T: NonView + Clone> Vec<T> { extend_from_slice }`；`decl_check/bounds.ts` 新增唯一入口 `checkBuiltinSigBounds`（经 `extractBounds` 走 `E40`、仅校验方法层额外约束并报 `E0515`），接入 `call_sig.ts` 全部 5 处内建调用出口并收口 `check.ts` `Range` `INT_SET` 硬编码；`jrt.ts` 实现异常安全 `extendVecFromSlice`（GC 暂态根 + 克隆故障逆序回滚 0 泄漏 + 自别名安全）与 `profiler.ts` `onVecExtend`。
  4. **授权清理与规范/生成物/台账同步**：清理 `gc_rt.ts` 4 处 `VecDeque`/`HashMap`/`LruCache` 死分支；同步 `core/01`、`surface/03`、`next/10`、`builtins*.gen.ts`、`regression_catalog.md`、`builtin_gaps.md`、`compiler.md` 与批次 `fuzz_seeds.json`。
- **提交态实测（`1881bba2` 导出副本）**：
  - `regress.ts` **45 / 45 通过**（含 `E1`/`E2`/`E3`/`E26` 四方零漂移、`E16` 2901 条 run 2879/2879、`E18` 138 passed、`E19` tsc 0、`E20` 160 passed、`E40` 63 文件 0 绕过、`E42` 120/120 & 198/198、`E43` 25 文件 0 违规）；`regress.ts --catalog` **309 / 309 一致**；`npm --prefix tools run typecheck` **0 错误**；
  - `impact_scan.ts`（`develop` vs `1881bba2`）：可比 7380 文件 **相同 7380 / 新增拒绝 0 / 新增接受 0 / 其他诊断变化 0**；
  - `patch_census.py` 差量全 0；4 刀撤回变异 `M1`～`M4` 全部命中变红；
  - 批次新种子 `598707000` × 3000 次：本单健全性缺陷 **0 / 0**、审计缺陷 0、R5b 0（另检出 1 例基线既有类型缺陷 `E0339-P54` `replace(mut a)`，已在 `develop` 导出副本 1:1 复现，详见任务日志 `## 需留意事项（告知）` 第 6 条）。

## 验收结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`，2026-12-03；报告 [`2026-12-02_builtin_prep_1_acceptance.md`](../tests/2026-12-02_builtin_prep_1_acceptance.md)；留出探针 [`2026-12-02_builtin_prep_1_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_builtin_prep_1_probes/README.md)
- **验收对象：** 合并提交 `86b9ba94`（已合入 `develop` `788c23af`，解冲突清单见报告 §7）
- **门禁（主控实测）：** `regress --full --with-cli` 45/45，`--catalog` 一致，`impact_scan` 预测外 0，`patch_census` 差量 0，新种子 `598707001` fuzz 健全性缺陷 0/0
- **对抗：** 验收线 5 刀撤回变异全部变红；37 个五维留出探针全部符合
- **修法性质：** 全部为根本修复，无 `TEMP(`
- **台账：** `BG4`、`BG5` → 已验收；`BG6` 后半、`D338` 前半记为已验收，两条仍开放，等 `Builtin-Prep-3` 收口；新登记 `D364`（fuzz 工具假阳性，基线既有，范围外）

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`，2026-12-03；报告 [`2026-12-02_builtin_prep_1_acceptance_rework.md`](../tests/2026-12-02_builtin_prep_1_acceptance_rework.md)
- **起因：** 上一轮验收后 `develop` 前进到 `e26c5ba5`，在合并提交 `34b5c68f` 上复核；本单编译器源码与 `library/` 相对上一轮零改动，无返工条目
- **门禁（主控实测）：** `regress --full --with-cli` 45/45，`--catalog` 一致，`impact_scan` 预测外 0，`patch_census` 差量 0，新种子 `598707002` fuzz 0/0
- **复核：** 37 个留出探针仍全部符合；撤回变异 V1、V3 复做均变红
- **台账：** `BG4`、`BG5`、`BG6`（后半）、`D338`（前半）追加复核记录；`D364` 仍开放
