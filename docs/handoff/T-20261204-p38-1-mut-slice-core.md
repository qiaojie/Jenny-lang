# T-20261204-p38-1-mut-slice-core：`P-38` 第 1 步（`P38-1`）—— 显式 `[]T` / `mut []T` 语法与类型、双轨 `Origin`+`Loan` 检查器、同批修 `mut dyn`、`arena` `active_slice_muts` 与全仓迁移

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261204-p38-mut-slice`](../orchestrator/batches/B-20261204-p38-mut-slice/plan.md) 第 1 单，**带第 0 步（`step0_required: true`）**。
- **排期与防撞车边界：** 须等并行批次 `B-20261203-wave3-red-major-cleanup` 第 2 单（`T-20261203-controlflow-consume-fixes`）合入 `develop` 且推送后再启动本批次，避免与 `ownership_checker.ts` / `borrow_cfg/` / `gen.ts` / `compiler.md` 大面积冲突。
- **分支和起点：** 编排器从最新 `origin/develop`（含 `P-38 v2.2` 附录 F 拍板与附录 G 签发，以及 `T-20261203-controlflow-consume-fixes` 合入提交）自动创建 `orch/T-20261204-p38-1-mut-slice-core`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** **A 级已拍板提案（第 1/2 步主切换）**——同批更新规范卷（`next/00`、`core/01`、`core/02`、`core/03`、`next/01`、`next/04`、`next/07`、`surface/03`、`next/08`、`next/09`）、内建真值源（`library/builtin/{scalars,vec,arena}.jni`）、全部四个 `*-sync` 生成物、编译器、全仓语料/代码与 `std` 接口清单 `v3`（零中间撕裂态）。
- **落地的提案：** [`P-38 v2.2`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)（2026-12-04 附录 F 已整案拍板 `P38-Q1`～`Q16` 16/16 全选 `A`，附录 G 已签发开工许可；本单落地核心主切换，完成后将提案卷首与 [`proposal/README.md`](../design/specs/proposal/README.md) 更新为“第 1 步（`P38-1`）实施完成，待独立验收”）。
- **台账：** 关闭 [`D367`](../ledger/compiler.md#d367)（同源多切片 `g(r, mut s)`）、[`D369`](../ledger/compiler.md#d369)（`mut dyn` 借链拍平与按值转发 6 处通道）、[`D370`](../ledger/compiler.md#d370)（`mut dyn` 泛型实参复制）、[`D371`](../ledger/compiler.md#d371)（视图/arena 守卫绑定施加 `own` 时 `gen.ts` 错发 `rt.take` 与 `D114`/`P38-Q15` `W0203` 空操作不一致致 `[READ_MOVED]`）共 **4 条 🔴 Major**，以及观察项 [`AF1`](../ledger/ai_friction.md#af1)（`as_slice` 认知割裂彻底消亡）。

## 用户已定（2026-12-04 `P-38 v2.2` 附录 F 整案拍板，16/16 全选 A）

以下 16 项均已拍板定案，实施时严格照单落盘、不得缩小或变通：
1. **`Q1=A` 语法与键位**：`mut []T` / `mut []? T`（`mut []T?` 报 `W0304`）；`FnTypeParam`（`rd_parser.ts:877`）用 **LL(3)** 区分 `mut []`（类型 `mut []T`）vs `mut [N]`（`ParamMode mut` + 定长数组）vs `mut dyn`；拒绝 `new mut []T ...`（`E0105`）；`showType`/`typeKey`/`implEntityKey`/`layoutInstKey` 必须带 `mutable` 位防与 `[]T` 撞键。
2. **`Q2=A` 只读 `[]T` 恒只读**：彻底废除 `[]T` 权限跟随与 `!ro`，零过渡期，任何 `[]T` 写元素在类型层直报 `E0106`。
3. **`Q3=A` 全语言统一调用点 `mut` 原则**：调用点写 `mut` ⇔ 形参声明 `ParamMode mut` 或从非独占位置隐式擦除至 `mut dyn`；已有独占视图值（`mut []T` 及同批拉齐的已擦除 `mut dyn` 值）直接传给同类形参**不写 `mut`**；调用点独占预约由 `ParamMode == "mut" || IsExclusiveView(paramTy)` 共同触发。
4. **`Q4=A` 复合类型传染与字段限制**：`IsExclusiveView` 对元组/可空/结果结构传染，复制含独占视图的复合值 = 独占重借；首版仅允许元组（支撑 `split_at_mut`），禁止 `IsExclusiveView` 入 `struct`/`enum`/`[N]T` 字段（`E0203`）。
5. **`Q5=A` 区间下标与子切片**：全部区间下标 `m[i..j]` 一律只读返回 `[]T`；首版仅提供显式 `m.slice_mut(start, len) -> mut []T`（不设 `slice_range_mut`）。
6. **`Q6=A` 扩展 Trait 回退**：`impl Ext for []T` **仅限只读 `self` 方法**回退到 `mut []T`（`mut []T` 专属 `impl` 优先；**`mut self` 重绑头方法绝不回退**）。
7. **`Q7=A` 可空单向降级**：允许 `mut []? T ⪯ []? T`。
8. **`Q9=A` 双轨令牌模型 + 同批修 `mut dyn`**：确立存储 `Origin`（含独立 `arena_local:m@seq`）+ 借链令牌 `Loan`（`loan:x@seq`）双轨模型、规则 0 统一祖先冲突原则、规则 3 全 16 条流向表、`FlowImpl`/`FlowContract` `reborrowParams`（`ret: Set<形参>`、`dests: Map<出参, Set<形参>>` + 无 `FlowImpl` 被调保守重借全部视图形参）；同批修订 `core/03 §3.1` 第 2 条将 `mut dyn` 转发改为独占重借（关 `D369`）。
9. **`Q10=A` 泛型实参禁令**：隐式约束 `¬IsExclusiveView`，禁止 `mut []T` 与 `mut dyn`（及含其复合类型）作任何泛型类型实参（含隐式推断与显式尖括号，一律报 `E0515`，关 `D370`）；`fn(mut []T)` 函数类型形参不受限；`mut []T` 不声明泛型 `Eq`/`Ord`/`Hash`（直比经 `mut []T ⪯ []T` 降级）。
10. **`Q11=A` 借链后代回写转移**：默认独占重借 + 规则 3 #5 后代回写 `cur = t` 按转移处理（**`t` 须 `Alive`** 并置 `Moved`，明文豁免 `x` 因同次拆分兄弟持 `loan:x@old` 的 `MutBorrowed`；常规重赋 #4 三态均放行并 `seq++`）。
11. **`Q12=A` 撤销独占 S4a**：对含 `IsExclusiveView` 的元组解构（`val (l, r) = m.split_at_mut(k)`）撤销 S4a 只读化，写元素随类型，重绑头才需 `var`；以 `I-Disjoint` 支撑 `split_at_mut` 与纯库包装函数，不设 `splitGroup`，直传 `g(t.p0, t.p1)` 须先解构；`next/09` 登记 `@builtin(..., disjoint_pair = "true")`。
12. **`Q13=A` `arena(mut) []T.get_mut()` 一等化**：`JnArenaHeader` 对称增补 `slice_mut_count` + `active_slice_muts: (ptr, byte_len)`，`get_mut()?` 正向检查四表无重叠并整段登记，**`next/04 §4.2` 全部既有读写入口与 `@safe` 直访均按字节区间反向求交 `active_slice_muts`**（默认轨返 `ArenaError.Borrowed`、`@safe` 报 `RUNTIME_BORROW_VIOLATION`），返回一等 `mut []T`（`Origin = {arena_local:m@seq}`，仅排除在绑定锁判定外、照常参与 `E0203`/`E0207` 块寿命与 `E0328` 逃逸判定），此路径退役 `E0325`，一等 `mut []T` 自身写免逐元素检查点。
13. **`Q14=A` 词法锁与实测留痕**：首版维持词法块级锁（`core/02` 附录 A），改进 `E0106`/`E0202` 文案区分只读写与独占借用期只读访问并提示内层块；**强制统计全仓迁移中被词法锁迫使新增内层块的精确处数写入任务日志**。
14. **`Q15=A` `own` 作用于视图（联动关 `D371`）**：沿用 `D114`，`own` 作用于 `mut []T`（及所有视图/arena 守卫视图）报 `W0203` 空操作，语义为调用期/绑定重借，**且 `gen.ts` 对视图类型上的 `OwnExpr` 不得发 `rt.take` 置 `moved`，统一发 `rt.use` 与检查器 1:1 对齐**（直接根治基线 🔴 Major `D371`！）。
15. **`Q8=A` / `Q16=A` 分片边界**：`jrt` 独占标签栈与 `EXCLUSIVE_VIOLATION`（`Q16`）、四张微矩阵留出全锁、`formal/` Lean 证明同步与 Skill 刷新留给紧随其后的 `P38-2`。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **双轨令牌与 16 类流向精确落点设计**：对照实时 `ownership_checker.ts`、`borrow_cfg/` 与 `flow_summary.ts`，逐行给出 `Origin`（含 `arena_local:m@seq` 按种类判 `E0328`、按绑定块判 `E0207`/`E0203`、不看 `seq`——附录 E.3 #1）、`Loan`（`loan:x@seq`）、规则 0 统一祖先冲突原则、`reborrowParams`（`ret`/`dests` + 无 `FlowImpl` 保守重借）与 `D371` `gen.ts` `OwnExpr` 视图分支的精确修改点；对照 `docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/` 16 个探针与 `D367`/`D371` 探针做纸面推演。
2. **`next/04 §4.2` 全入口反向求交逐项清单（强制落实附录 E.3 #2）**：对照现行 `next/04 §4.2` 与 `arena_rt.ts` / `gen.ts`，**逐项列出全部读写与 `@safe` 入口**（包含但不限于 `get`、`get_opt`、`get_mut`、`set`、`for x in s`、`*p`、`*s`、`p.f`、`p.f = v`、`(*p).m(...)`、`s[i]`、`s[i] = v`、`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`fn[mut p.f]`、`fn[mut s[i]]`），明确每项的字节区间计算、反向求交落点、冲突分流（`ArenaError.Borrowed` vs `RUNTIME_BORROW_VIOLATION`）及对应 `E46` 运行期反例。
3. **`!ro` / `!ef` 完整清理与 4 项非切片职责迁移核对**：逐项核对提案 §3.3 规则 5 的 7 行表（`checkOriginWritable` 4 项非切片职责迁出、`isMutableViewTy` 收窄仅认 `IsExclusiveView`、撤销独占视图 S4a），确认无其他依赖 `!ro`/`!ef` 的遗漏路径。
4. **全仓影响面扫描与回归锚点核对（`impact-predict`）**：
   - 核实 `spec_corpus/`（约 42 处 / 34 文件 `mut <id>: []`、43 处 `new stack`、45 处 `arena(mut) []`、15 处 `impl ... for []T` 逐条归类重绑头 vs 写元素）、语料外 89 处（16 个代码/测试/基准文件 + 规范卷）及 `std` 接口清单 18 签名迁移清单；
   - **回归锚点（落实附录 E.3 #3 与附录 G 更正）**：确认 `E0203-N47` / `N48`（`get_mut()?` 改为 `val m: mut []i64`）与 `E0203-N49`（只读 `arena []i64` `get_opt()` **保持原样不动**！）全部继续报 `E0203`；明确 `E0325-P3` 按 `Q13=A` 的迁移方式；
   - 核对 `E42`（`formal_check.ts`）：确认 `P38-1` 改动 `sema/predicates.ts` 后 `E42` 是否需要暂登 `formal_lags` `FMxx`（由 `P38-2` 同步 Lean 证明清零），按 [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) 明确处置。

## 1. 必读

- 提案与全部附录：[`docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)（正文 §1–§8 + 附录 A～G，尤其注意附录 E.3 与附录 G 末尾对 `N47`/`N48`/`N49` 的精确说明）
- 基线探针与缺陷台账：[`docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/)、[`docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn`](../design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn)、[`compiler.md`](../ledger/compiler.md#d367)（`D367`、`D369`、`D370`、`D371`）、[`ai_friction.md`](../ledger/ai_friction.md#af1)（`AF1`）
- 规范卷与 `std` 清单：[`next/00`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)、[`core/01`](../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`core/02`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/03`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)、[`next/04`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)、[`next/07`](../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md)、[`surface/03`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)、[`next/08`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)、[`next/09`](../design/archive/v0.2-working-specs/specs/next/09_attributes_registry.md)、[`2026-12-01_std_modules_and_interfaces_plan.md`](../plan/2026-12-01_std_modules_and_interfaces_plan.md)

## 2. 要做什么

1. **规范卷与真值源同批切换**：
   - 更新全部 10 卷受影响规范（含 `next/04 §3.1/§4.1/§4.2/§6.6` 全入口反向查 `active_slice_muts` 与 `E0325` 退役、`core/03 §3.1` L123 `mut dyn` 改独占重借、`next/08` `E0106` 文案区分、`next/09` 登记 `disjoint_pair`）；
   - 更新 `library/builtin/{scalars,vec,arena}.jni`（`Slice<T>` 去 `swap`，新增 `MutSlice<T>` 含 `swap`/`slice_mut`/`split_at_mut(disjoint_pair="true")`/`as_slice`/`index_place`/`index_mut_place`，`[N]T`/`Vec.as_mut_slice -> mut []T`，`char.encode_utf8(self, dst: mut []u8)`，`arena(mut) []T.get_mut -> mut []T ! ArenaError`）；
   - 运行全部四个 `*-sync`（`grammar-sync`、`builtin-sync`、`diag-sync`、`attr-sync`）。
2. **前端与类型系统落地**：
   - `core/ast.ts`、`rd_parser.ts`（LL(3) `FnTypeParam`、拒 `new mut []T`、`mut []T?` `W0304`）、`sema/types.ts`（`mutable` 键位）、`sema/predicates.ts`（`IsExclusiveView` 及复合传染）、`sema/builtin_sync.ts`、`blueprint_signature.ts`、`verify/decl_check/*`（`mut []T ⪯ []T`、`mut []? T ⪯ []? T`、泛型实参 `¬IsExclusiveView` → `E0515`、`impl Ext for []T` 仅限只读 `self` 回退、`new stack` 产出 `mut []T`、禁 `IsExclusiveView` 进 `struct`/`enum`/`[N]T` 字段报 `E0203`）。
3. **所有权检查器双轨引擎重构与 `!ro`/`!ef` 整块清理**：
   - 在 `ownership_checker.ts` 与 `borrow_cfg/`（及 `flow_summary.ts`）落地存储 `Origin`（含 `arena_local:m@seq`）+ 借链 `Loan`（`loan:x@seq`）、规则 0 统一祖先冲突原则、规则 3 全 16 条流向表、`reborrowParams`（含无 `FlowImpl` 保守重借）、后代回写转移（`t` `Alive` 前提 + 兄弟豁免）、统一调用点原则 `Q3=3A`（含 `mut dyn` 传已擦除值不写 `mut`）及同批 `mut dyn` 转发修复；
   - 按第 0 步核准表迁出 `checkOriginWritable` 4 项非切片职责、收窄 `isMutableViewTy`、撤销独占视图 S4a，随后**整块删除 `!ro`、`!ef`、`retRo`/`destsRo`/`retEf`/`destsEf` 与 `as_mut_slice` `rootPath` 特判**。
4. **后端 `gen.ts`、`arena_rt.ts`、`jrt.ts` 基础原语与 `D371` 根治**：
   - `jrt.ts` 新增 `split_at_mut`、`slice_mut` 与带 `mutable` 位的 `recvNode` 扩展 Trait 分派；
   - `arena_rt.ts` + `gen.ts` 落地 `slice_mut_count` + `active_slice_muts`、全部 `next/04 §4.2` 读写与 `@safe` 入口反向字节区间求交、`m[i]` 免逐元素检查点；在 `E46` 补齐每个入口的运行期反例（含 `m` + `s.get()?` / `s.get_opt()` / `for x in s` / `s.at(0).set(5)?` / `@safe s[0] = 1` / `@safe *s`）；
   - `gen.ts` 修复视图绑定 `OwnExpr`（非 `UniqueMove` / `IsView` 走 `rt.use` 不发 `rt.take`），对齐 `D114`/`P38-Q15` `W0203` 空操作，关闭 `D371`。
5. **全仓语料/代码迁移、`std` 接口清单升版与 `Q14` 留痕**：
   - 完成 `spec_corpus/`（含 `E0203-N47`/`N48` 改 `mut []i64`、`E0203-N49` 保持原样、`E0325-P3` 迁移、15 处 `impl ... for []T` 区分重绑头与写元素）、`library/`、`compiler/tests/runtime/`、`benchmarks/`、`35_k0_axiom_examples.md`、`regression_catalog.md` 全量迁移；
   - 将 `D367`、`D369`（`Q01`/`Q01c`/`Q01d`/`Q04`/`Q05`）、`D370`（`Q02`/`Q08`/`Q11`）、`D371`、`C-B1`、`C-M1`、`C-M2`、`E-M1`、游标 `while` 推进、`split_at_mut` 解构写与库包装函数固化为核心回归用例；
   - 将 [`2026-12-01_std_modules_and_interfaces_plan.md`](../plan/2026-12-01_std_modules_and_interfaces_plan.md) 升版至 `v3`（同步 18 个签名至 `mut []T`，明确 `split_at_mut` 归内建、`split_first_mut`/`chunks_mut` 归 `std.slice`）；
   - **在任务日志中明确记录 `Q14` 实测数据**：本次全仓迁移中被词法锁迫使新增内层块的精确文件数与处数。
6. **提案与台账更新**：
   - 更新 `P-38` 卷首状态与 `proposal/README.md` 为“第 1 步（`P38-1`）实施完成，待独立验收”；
   - 在 `docs/ledger/compiler.md` 将 `D367`、`D369`、`D370`、`D371`、在 `docs/ledger/ai_friction.md` 将 `AF1` 推进为“已修，待验收线关闭”（只追加轨迹）。

## 3. 不做什么

- 不实现 `jrt` 独占借用标签栈与 `EXCLUSIVE_VIOLATION` 故障码（归 `P38-2`）；
- 不修改 `formal/` Lean 证明文件（若 `E42` 需要先登 `FMxx` 滞后项，按形式化 SOP 登记，由 `P38-2` 同步清零）；
- 不更新 `.agents/skills/jenny-coding/SKILL.md` 与 `benchmarks/eval/jenny_syntax_card.md`（归 `P38-2`）；
- 不碰 `D372`（`gc? T` `.take()` 非 `gc` 宿主降级，另单处理）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步发现 `next/04 §4.2` 某入口与 `active_slice_muts` 存在规范未决冲突；
- 全仓迁移中出现无法按 `P38-Q1`～`Q15` 拍板规则机械归类的语料或规范矛盾。

## 5. 完成标准

1. `impact_scan` 除第 0 步预测的切片迁移项外 **0 预测外差异**；全部四个 `*-check` 零漂移；`npm run typecheck`、`npx tsc -p .`、`npm --prefix tools run typecheck` 均 0 错误。
2. 干净导出副本上 `cd compiler && node tools/regress.ts` **全项通过**，`--catalog` 一致；`E34` `capability` 0 新增；`docs_audit.ts` 退出码 `0`。
3. `D367`、`D369`（`Q01`/`Q01c`/`Q01d`/`Q04`/`Q05`）、`D370`（`Q02`/`Q08`/`Q11`）、`D371` 全部不再“过检后运行违例”；`E0203-N47`～`N49` 全部继续报 `E0203`。
4. 从批次 `fuzz_seeds.json` 取新种子，跑 `fuzz.ts --n 3000` 常规档、`--gc-audit=stress` 档与 `--gc-fault` 档（三档全跑），均 **0 健全性缺陷、0 审计缺陷、0 R5b**。
5. **撤回变异（导出副本上做，每刀必红，任务日志逐刀记输出行）**：
   - **M1（B1 / `D369`）**：撤回 `Loan` 令牌在 `exclusiveHit`/`FrozenByView` 中的匹配，确认 `Q01c`/`Q01`/`Q04`/`Q05` 与 `mut []T` 等价反例漏报变红；
   - **M2（B2 / `D370`）**：撤回泛型实参 `¬IsExclusiveView` 检查，确认 `Q02`/`Q08`/`Q11` 与 `id(m)` 漏报 `E0515` 变红；
   - **M3（C-B1）**：撤回规则 3 #5 后代转移中“被转移绑定 `t` 须 `Alive`”检查，确认 `val tv: []T = t; cur = t; cur[0] = own e` 漏报 `E0202` 变红；
   - **M4（C-M2）**：撤回 `arena_rt.ts` 中 `get()` / `set()` / `@safe` 之一对 `active_slice_muts` 的反向求交，确认对应 `E46` 反例变红；
   - **M5（E-M1）**：将 `arena_local:m@seq` 移出 `E0203` 块寿命检查，确认 `E0203-N47`/`N48` 与内层 `out = m` 漏报变红；
   - **M6（`D371`）**：将 `gen.ts` 视图 `OwnExpr` 改回发射 `rt.take`，确认 `D371` 回归用例触发 `[READ_MOVED]` 变红。
6. `node tools/preflight.ts --task T-20261204-p38-1-mut-slice-core --base origin/develop` 退出码 `0`；补齐任务日志（含 `Q14` 内层块实测计数）与本单末尾 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **重点攻防双轨令牌与新机制**：独立编写留出探针攻击 `C-B1`（`t` 被多跳借用后再 `cur = t`）、`C-M1`（`merge(l, r)`/`g(rl, r)`/`g(h, cur)`/`return (h, t)` 正例与 `g(v.as_mut_slice(), v.as_slice())`/`g(m, m)` 反例）、`C-M2`（逐项抽查 `next/04 §4.2` `for`/`get_opt`/`at().set`/`@safe *s` 与 `active_slice_muts` 交互）、`E-M1`（内层 `get_mut()?` 逃出块 + `N47`/`N48`/`N49`）、跨模块 `FlowContract` `reborrowParams` 及函数值/抽象 trait 无 `FlowImpl` 保守重借；
- **核实 `!ro`/`!ef` 拆除干净度**：`git grep` 确认 `!ro`/`!ef`/`retRo`/`destsRo`/`retEf`/`destsEf` 残余清零，且 `checkOriginWritable` 4 项非切片职责（尤其只读 `borrow T` guard 经投影调 `as_mut_slice` 报 `E0106`）均有正反例护航；
- **核实 `Q14` 统计与 `std` 清单 `v3`**：检查任务日志已如实报告内层块处数，`2026-12-01_std_modules_and_interfaces_plan.md` 18 签名同步准确；
- **验收收尾**：通过时在 `compiler.md` 将 `D367`、`D369`、`D370`、`D371`、在 `ai_friction.md` 将 `AF1` 标记为“已验收”，并在 `P-38` 与 `proposal/README.md` 记第 1 步“已验收”。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261204-p38-1-mut-slice-core` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。

## 第 0 步核对补充（claude-acceptance，2026-12-04）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【必改·令牌身份】Loan 令牌与 ReserveEntry.loanSelf 不能只用 loan:<name>@<loanGen>：loanGen 每个绑定都从 0 起，内外层同名遮蔽时会撞成同一个令牌。轻则误报，例如外层 val r: []i64 = m 存活时，内层块重新声明 val m: mut []i64 后写 m[0] 会误报 E0202；重则规则 3 #5 把“剥除 loan:x@old”错算到外层同名绑定上，剥掉真实的锁。现有 Origin 令牌都用全局唯一的 Binding.seq（ownership_checker.ts 中 seqCounter++）标识绑定，Loan 令牌须同样带上，如 loan:<name>@<seq>#<loanGen>。补一对同构探针：遮蔽版与改名版结论须一致。
- 【必改·无 FlowImpl 保守重借】§0.2 第 2 条第 67 行只让 IsExclusiveView 实参往结果里注入借链，与提案规则 3 #12 写的“返回值保守视作所有视图形参的重借”不一致。须改为：凡视图类型实参（含 []T / str / dyn）一律把 Loan(arg) 并入结果与 mut 出参；IsExclusiveView 实参另加 loan:arg 自身。有 FlowImpl 时，reborrowRet / reborrowDests 也须记录所有视图形参的借链流向。反例探针：val r: []i64 = m; val k = fv(r)（fv 为函数值或 dyn 方法，返回视图）; r 死后 m[0] = own e 须报 E0202。
- 【必改·跨模块摘要】flow_summary.ts 的 FlowImplData 新增 reborrowRet / reborrowDests 后，FlowSummaryFile.version 须从 1 升为 2；读到 v1 或缺这两个字段的摘要时须失败关闭（拒绝后重建，或按全部视图形参保守重借），不能把缺失当作“没有借链边”。缓存键里的签名文本须区分 mut [] 与 []。同步更新 compiler/tests/sema/flow_summary_tests.ts。
- 【必改·arena mut []T】core/arena_access.ts:90（isArenaSliceType 只判 TypeSlice）与 verify/decl_check/post_inst.ts:264（arena + TypeSlice 特判放行）须加 !mutable 条件，让 arena mut []T / arena(mut) mut []T 落入 IsView 组合矩阵按提案 §3.2 第 1 条拒绝。补探针：heap / gc / handle / borrow / arena 后接 mut []i64、Vec<mut []i64>、typeid<mut []i64>()（E0340）、sizeof<mut []i64>()（提案 §3.2 第 5 条）。
- 【必改·arena_elide 联动】一等 mut []T 写元素已不再是写检查点，所以 arena_elide.ts 判断其他借用能否消除登记（canElideBorrowOverInterval 及 stmt/exprSafeForBorrowInterval）时，必须把 borrow_mut_slice 的创建点及 slice_mut 绑定的整个存活区间算作冲突；FC-19 要扩成：slice_mut 存活区间内只要有任一 arena 读或写入口，或者有调用，就不得消除。补消除差分探针：同一块上 val r = s.get()? 后接 val m = s.get_mut()?，以及反过来的顺序，两种都须返回 ArenaError.Borrowed；再补一刀撤回变异：去掉该冲突判定后差分测试须变红。
- 【规范同批】next/08 的 E0325 行须删去“整段可写切片 mut 交出”这一半，只保留平凡对象内联数组取视图，然后跑 diag-sync；next/04 的 §4.1 get_mut 行、§4.2 第 5 类（含 S4a 与多 arena 合流写检查）、§6.6 L594 整段 mut 禁令行要同批改写。§0.3 #11 中“单字段读 p.f 查 active_slice_muts、但不查 active_muts”的不对称须在 next/04 §4.2 写明，依据为 Q13=A 的“全部入口”。
- 【D371 触点补全】gen.ts 中经 OwnExpr 包装的 own 形参实参（:5808）和 for own（:3541）都走同一个分支，修正对它们同样生效，须用回归锁住。另须逐项核对 gc_roots.ts:701（own_move 置空根）、gc_guards.ts:473/1390、arena_elide.ts:1209/2088 对视图类型 OwnExpr 的处理与 W0203 空操作一一对应，不对应就同批修正，对应就在日志记下证据。gen 判定视图须用与检查器同一个 IsView 谓词。D371 回归除 arena 守卫外，还要覆盖 v.as_mut_slice()、[]T、str 视图，以及 own 形参传参路径。
- 【触点清单补全】TypeSlice 消费点漏列：verify/gc/gc_cycle_graph.ts、backend/lower/gc_typeinfo.ts（canonicalGcTypeKey 输出 slice(...) 不带 mutable；两者布局相同，可以共用键，但须在日志写明这一决定）、verify/type_wellformed.ts、verify/decl_check/post_inst.ts:533、resolve/resolver.ts:481，须并入 FC-3 核对。测试夹具迁移范围还漏了 tests/sema/{flow_summary,pkg_identity,syntax}_tests.ts、tests/runtime/{profiler,s2_8_bypass}_tests.ts、tests/{parser,c1_gate,mem_and_traits}/run_tests.ts、tests/surface/spec_audit_tests.ts。
- 【确认项答复】① E42：同意不改 formal/、不加 formal_diff.gaps.json 条目（棘轮规则下，没有实际差异的豁免会把 E42 判红）。但按提案 §7.1 与形式化设计 §3.3 第 2 行，须用 ledger_seq 领号在 docs/ledger/formal.md 登记一条 FMxx（Lean 模型缺 mut []T / IsExclusiveView，归 P38-2 清零），不配 gaps 条目。② E0325-N2 / N4：同意把用例体换成仍然有效的平凡对象内联数组 E0325 负例，新增 P4 / P5 锁住一等 mut []T 传参合法；要求每个文件只覆盖一个判定分支，不与 N1 / N3 重复，头部 spec 行改写为新条文，旧 N2 里 sub = m[0..1] 与 fn[mut m] 的语义改由 E0106 / E0345 语料承接。③ E0325-P3：同意把 bump(mut m[0]) 调到 v_later = m 之前；这是 Q13 加流向 #2 的机械迁移，保持 D304 的测试目标。④ 同意 View 只保留 arenaBase?: number 供 JrtProfiler 统计用，不得参与任何借用或写检查；profiler_tests.ts 的 arena 槽位统计须保持不退化。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（分支 `orch/T-20261204-p38-1-mut-slice-core`）
- **主要交付**：
  1. **规范与真值源（12 卷 + 生成物）**：同步 `core/00..03`、`surface/03`、`next/00,01,04,07,08,09,10` 与 `library/builtin/{scalars,vec,arena,string}.jni`，重生成文法/诊断/属性/内建表（E1/E2/E3/E26 零漂移）；更新 `docs/plan/2026-12-01_std_modules_and_interfaces_plan.md` 至 `v3`；提案卷首与总表同步至 `第 1 步（P38-1）实施完成，待独立验收`。
  2. **前端与 `decl_check`**：支持 `mut []T` / `mut []? T`、`isExclusiveViewType`、`mut []T ⪯ []T` 只读降级、`¬IsExclusiveView` 泛型隐式约束（`E0515`，关 `D370`）、结构/枚举/数组与 `gc`/`heap` 容器禁放（`E0203`）、`arena mut []T` 禁令（`E0327`）、`typeid<mut []T>()`（`E0340`）、`sizeof<mut []T>() == 16`、`impl Ext for []T` 只读回退。
  3. **双轨 `Origin + Loan` 检查器与 `!ro`/`!ef` 清除**：彻底拆除 `!ro`/`!ef`（`compiler/src/` 与 `compiler/runtime/` 零代码残留）；落地 `Origin + Loan` 双轨、`Binding.seq` + `loanGen`/`activeGens`、规则 0 唯一冻结/排他入口、16 条流向表、`cur = t` 后代回写转移（含 `C-B1`）、控制流壳 `expectedTy` 贯穿，同批关闭 `D367`、`D369`、`AF1`。
  4. **运行时、后端与 `D371` 全入口根治**：`arena_rt.ts` 落地 `activeSliceMuts` 整段反向求交（保持 `@safe p.x` 单字段读非对称）并拆除逐元素写检查点；`jrt.ts` 落地 `MutSlice` 内建方法与 `RPat` `m?:true`；`gen.ts` 与 `gc_roots.ts` 对齐 `isViewType && !needsDropType` 根治 `D371`；`arena_elide.ts` 将 `borrow_mut_slice` 纳入 `isMut` 写冲突防线（M4b）。
  5. **全仓语料与测试迁移 + 42 份新增语料**：迁移全部受影响既有语料（`Q14` 词法锁新增内层块实测 **9 个文件 / 12 处**）并新增 42 份单分支规范语料、E18/E20/E41/E46 专项回归。
  6. **台账更新**：`compiler.md` 中 `D367`/`D369`/`D370`/`D371` 与 `ai_friction.md` 中 `AF1` 置为 `已修，待验收线关闭`；`formal.md` 新登记 `FM2`（归 `P38-2`）；`compiler.md` 新登记两项 `origin/develop` 基线既有缺陷 `D376`、`D377`。
- **提交态实测**：
  - `node tools/regress.ts`：**46 / 46 项通过**（E16 `3049/3049`、E18 `141`、E20 `185`、E27 `1206` 0 异常、E29 `960` 0 异常、E41 `79` 例 0 分歧、E42 `120/120` & `198/198`、E45 `14/14`、E46 `20/20`）；`--catalog` **310 / 310**；`typecheck` 0 错误；`docs_audit` 0 断链。
  - `impact_scan`（对照 `origin/develop`）：预测外新增拒绝 **0**、新增接受 **0**。
  - 三档 `fuzz --n 3000`（批次种子 `180747000` / `180747004` / `180747002`）：健全性缺陷 **0**、审计缺陷 **0**、R5b **0**。
  - 全部 **7 项撤回变异**（M1、M2、M3、M4、M4b、M5、M6）均在导出副本上精确翻红。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261204-p38-1-mut-slice-core.md`](../log/tasks/T-20261204-p38-1-mut-slice-core.md)。

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-04（`ACCEPTING` 首轮，验收对象 `e7eae5f1`）
- **报告：** [`2026-12-04_p38_1_mut_slice_core_acceptance.md`](../tests/2026-12-04_p38_1_mut_slice_core_acceptance.md)；留出探针 [`2026-12-04_p38_1_mut_slice_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/)
- **退回原因（本单健全性缺陷 1 个）：** `gen.ts` `isViewExprType` 只在程序含 `gc` 语法时才用共享谓词 `isViewType ∧ ¬needsDrop`，非 gc 程序走手写回退判定（元组任一分量是视图即算纯视图）；于是 `(Vec<i64>, []i64)` 及其可空形态上的 `own` 不移交，检查器接受、运行期 `DOUBLE_DROP`（探针 `H61`/`H63`/`H65`；基线同程序通过；含 gc 的对照 `H66` 正确）。
- **必改清单：**
  1. 删去 `isViewExprType` 的手写回退分支，非 gc 程序同样只用检查器同一谓词（不论是否含 `gc` 都取得 `PredIndex`，或改读检查器写在 Core 节点上的结果），不得按语法形状特判。
  2. 把 `H61`/`H63`/`H65` 固化为非 gc 程序的运行期回归（断言 0 违例与计算值），并补非 gc 纯视图结构体 `own` 正例（参照 `H60`/`H62`）。
  3. 任务日志补一刀撤回变异：回退第 1 条后第 2 条回归须报 `DOUBLE_DROP` 变红。
  4. 复核 `for own` 与 `own` 形参实参路径同样只经该谓词，在日志记下证据。
- **其余核对通过：** 双轨 `Origin`+`Loan`（遮蔽令牌身份、无 `FlowImpl` 保守重借、摘要 v2 失败关闭，验收线撤回变异 MA/MB/MC 均精准变红）、`arena` `active_slice_muts` 补充入口（H50/H51，ME 变红）、`!ro`/`!ef` 拆除干净、`Q14` 计数 9 文件 / 12 处复核一致、台账只追加。台账与提案状态本轮不追加“已验收”。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（分支 `orch/T-20261204-p38-1-mut-slice-core`）
- **返工修复内容（全部根本解决，无临时补丁）**：
  1. 在 `compiler/src/backend/lower/gc_typeinfo.ts` 提取并经 `lower/index.ts` 导出 `createPredIndex`，在 `compiler/src/backend/js/gen.ts` 对**所有程序（含非 `gc` 程序）**统一构造 `PredIndex`；彻底删除 `gen.ts#isViewExprType` 中按语法形状手写的回退判定（`TypeSlice`/`TypeDyn`/`TypeFn`/`str`/`TypeNullable`/`TypeTuple.some`），统一仅走检查器同一谓词 `isViewType(ix, resolved) === "yes" && needsDropType(ix, resolved) === "no"`（含 `substSelfType` 与 `withTypeParams`）。
  2. 在 `compiler/tests/runtime/exec_tests.ts` 新增严格无 `gc` 语法的运行期回归 #186（断言 `ld.gcLower === undefined`），固化 `H61`（`(Vec<i64>, []i64)` 经 `own` 形参）、`H63`（本地元组 `val t2 = own t`）、`H65`（可空元组 `(Vec<i64>, []i64)?` 经 `own` 形参）、`H60`/`H62`（非 `gc` 纯视图结构体 `PureView` `own`）与 `for own`（`[2](Vec<i64>, []i64)` 与 `[2]PureView`），全部断言 0 违例、精确值与 0 泄漏。
  3. 导出副本执行撤回变异 **M6b**（恢复无 `gc` 形状回退），`exec_tests.ts` #186 在 `check_h61_tuple_own_param` 精确触发 `[DOUBLE_DROP]` 翻红。
  4. 复核 `for own`（`gen.ts:3560`）与全部 `own` 实参/形参路径（`gen.ts:5833/5791/5950/1121/2123`）均唯一收敛至 `OwnExpr` → `isViewExprType` 谓词，证据已写入任务日志。
- **返工提交态实测**：`regress.ts` **46 / 46**（E20 `186 passed`、E37/E43/E44 全绿）、`--catalog` **310 / 310**、`typecheck` 0 错误、`preflight.ts` 全部通过（exit 0）。

## 复核结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-12-04（返工复核第 1 轮，验收对象 `c30dcfcd`）
- **报告：** [`2026-12-04_p38_1_mut_slice_core_acceptance_rework.md`](../tests/2026-12-04_p38_1_mut_slice_core_acceptance_rework.md)；本轮新增留出探针 [`rework/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/rework/)
- **上一轮问题：** 已根本修复。`gen.ts` `isViewExprType` 对 gc 与非 gc 程序统一走检查器同一谓词（`createPredIndex`），`H61`/`H63`/`H65` 不再 `DOUBLE_DROP`，回归 #186 + 撤回变异 M6b 锁住；本单健全性缺陷清零，上一轮 74 项留出探针全部符合。
- **退回原因（只缺回归锁，不改实现）：** 验收线撤回变异 MR2 删去“非 gc 程序也构建 `PredIndex`”那一行后，E20 与语料全绿，只有留出探针 `H70`（D371 台账原始形态：非 gc 程序里 arena 守卫 `mut []T` 内层 `own m` 后外层再写读 `m`）报 `READ_MOVED`。E20 唯一含 arena 守卫 `own` 的 #185 带 `gc` 语法，碰不到非 gc 路径。
- **必改清单：**
  1. 在 `exec_tests.ts` #186（不含 `gc` 的 `d371_non_gc.jn` 程序）补 D371 原始形态：`get_mut()?` 守卫 `m`，内层块 `val k = own m` 写 `k`，块后外层写读 `m`，断言 0 违例与精确返回值（可照搬探针 `rework/H70_d371_arena_nongc.jn`）。
  2. 任务日志补一刀撤回变异：删去 `gen.ts` 的 `this.predIndex = createPredIndex(lowerInput)` 后，第 1 条断言须报 `READ_MOVED` 变红，逐字记输出行。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（分支 `orch/T-20261204-p38-1-mut-slice-core`）
- **返工第 2 轮完成内容（只补回归锁与变异证据，不改实现代码）**：
  1. 在 `compiler/tests/runtime/exec_tests.ts` #186（无 `gc` 语法且断言 `ld.gcLower === undefined` 的 `d371_non_gc.jn`）补齐 `check_h70_d371_arena_nongc`（对照探针 `rework/H70_d371_arena_nongc.jn`：`arena(mut) []i64.get_mut()?` 守卫 `m` 经内层 `val k = own m` 写入后外层继续写读 `m`，断言 0 违例、返回值 `253n`、0 泄漏）。
  2. 导出副本执行撤回变异 **M6c**（删除 `gen.ts` 中 `this.predIndex = createPredIndex(lowerInput);`），`exec_tests.ts` #186 精确翻红：`AssertionError [ERR_ASSERTION]: check_h70_d371_arena_nongc 应 0 违例通过，实际：violation [READ_MOVED] 槽 m 已移交 @d371_non_gc.jn:85:5`，已逐字写入任务日志。
- **提交态实测**：`regress.ts` **46 / 46**（E20 `186 passed`）、`--catalog` **310 / 310**、`typecheck` 0 错误、`preflight.ts` 全部通过（exit 0）。

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-12-04（返工复核第 2 轮，验收对象 `e020e49a`）
- **报告：** [`2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md`](../tests/2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md)
- **核对要点：** 本轮只补测试、编译器源码零改动；#186 新增非 gc D371 原始形态 `check_h70_d371_arena_nongc`，验收线撤回变异 MR2（删去非 gc 程序构建 `PredIndex` 的一行）由上一轮的“仍全绿”转为精准报 `READ_MOVED`，与实施方 M6c 逐字一致；85 项留出探针全部符合；本单健全性缺陷 0。修法性质：根本。
- **收尾：** `D367`、`D369`、`D370`、`D371`（`compiler.md`）与 `AF1`（`ai_friction.md`）已追加“已验收（根本）”；`P-38` 卷首状态行与 `proposal/README.md` 该行已追加第 1 步“已验收”。`P38-2`（`jrt` 独占标签栈、`formal/` 同步与 `FM2` 清零、Skill / 语法卡刷新）另单承接。
