# T-20261204-p38-1-mut-slice-core：`P-38` 第 1 步（`P38-1`）—— 显式 `[]T` / `mut []T` 语法与类型、双轨 `Origin`+`Loan` 检查器、同批修 `mut dyn`、`arena` `active_slice_muts` 与全仓迁移

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261204-p38-mut-slice`](../orchestrator/batches/B-20261204-p38-mut-slice/plan.md) 第 1 单，**带第 0 步（`step0_required: true`）**。
- **排期与防撞车边界：** 须等并行批次 `B-20261203-wave3-red-major-cleanup` 第 2 单（`T-20261203-controlflow-consume-fixes`）合入 `develop` 且推送后再启动本批次，避免与 `ownership_checker.ts` / `borrow_cfg/` / `gen.ts` / `compiler.md` 大面积冲突。
- **分支和起点：** 编排器从最新 `origin/develop`（含 `P-38 v2.2` 附录 F 拍板与附录 G 签发，以及 `T-20261203-controlflow-consume-fixes` 合入提交）自动创建 `orch/T-20261204-p38-1-mut-slice-core`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** **A 级已拍板提案（第 1/2 步主切换）**——同批更新规范卷（`next/00`、`core/01`、`core/02`、`core/03`、`next/01`、`next/04`、`next/07`、`surface/03`、`next/08`、`next/09`）、内建真值源（`library/builtin/{scalars,vec,arena}.jni`）、全部四个 `*-sync` 生成物、编译器、全仓语料/代码与 `std` 接口清单 `v3`（零中间撕裂态）。
- **落地的提案：** [`P-38 v2.2`](../design/specs/proposal/explicit_mut_slice_proposal.md)（2026-12-04 附录 F 已整案拍板 `P38-Q1`～`Q16` 16/16 全选 `A`，附录 G 已签发开工许可；本单落地核心主切换，完成后将提案卷首与 [`proposal/README.md`](../design/specs/proposal/README.md) 更新为“第 1 步（`P38-1`）实施完成，待独立验收”）。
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

1. **双轨令牌与 16 类流向精确落点设计**：对照实时 `ownership_checker.ts`、`borrow_cfg/` 与 `flow_summary.ts`，逐行给出 `Origin`（含 `arena_local:m@seq` 按种类判 `E0328`、按绑定块判 `E0207`/`E0203`、不看 `seq`——附录 E.3 #1）、`Loan`（`loan:x@seq`）、规则 0 统一祖先冲突原则、`reborrowParams`（`ret`/`dests` + 无 `FlowImpl` 保守重借）与 `D371` `gen.ts` `OwnExpr` 视图分支的精确修改点；对照 `docs/tests/2026-12-03_p38_review_probes/` 16 个探针与 `D367`/`D371` 探针做纸面推演。
2. **`next/04 §4.2` 全入口反向求交逐项清单（强制落实附录 E.3 #2）**：对照现行 `next/04 §4.2` 与 `arena_rt.ts` / `gen.ts`，**逐项列出全部读写与 `@safe` 入口**（包含但不限于 `get`、`get_opt`、`get_mut`、`set`、`for x in s`、`*p`、`*s`、`p.f`、`p.f = v`、`(*p).m(...)`、`s[i]`、`s[i] = v`、`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`fn[mut p.f]`、`fn[mut s[i]]`），明确每项的字节区间计算、反向求交落点、冲突分流（`ArenaError.Borrowed` vs `RUNTIME_BORROW_VIOLATION`）及对应 `E46` 运行期反例。
3. **`!ro` / `!ef` 完整清理与 4 项非切片职责迁移核对**：逐项核对提案 §3.3 规则 5 的 7 行表（`checkOriginWritable` 4 项非切片职责迁出、`isMutableViewTy` 收窄仅认 `IsExclusiveView`、撤销独占视图 S4a），确认无其他依赖 `!ro`/`!ef` 的遗漏路径。
4. **全仓影响面扫描与回归锚点核对（`impact-predict`）**：
   - 核实 `spec_corpus/`（约 42 处 / 34 文件 `mut <id>: []`、43 处 `new stack`、45 处 `arena(mut) []`、15 处 `impl ... for []T` 逐条归类重绑头 vs 写元素）、语料外 89 处（16 个代码/测试/基准文件 + 规范卷）及 `std` 接口清单 18 签名迁移清单；
   - **回归锚点（落实附录 E.3 #3 与附录 G 更正）**：确认 `E0203-N47` / `N48`（`get_mut()?` 改为 `val m: mut []i64`）与 `E0203-N49`（只读 `arena []i64` `get_opt()` **保持原样不动**！）全部继续报 `E0203`；明确 `E0325-P3` 按 `Q13=A` 的迁移方式；
   - 核对 `E42`（`formal_check.ts`）：确认 `P38-1` 改动 `sema/predicates.ts` 后 `E42` 是否需要暂登 `formal_lags` `FMxx`（由 `P38-2` 同步 Lean 证明清零），按 [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) 明确处置。

## 1. 必读

- 提案与全部附录：[`docs/design/specs/proposal/explicit_mut_slice_proposal.md`](../design/specs/proposal/explicit_mut_slice_proposal.md)（正文 §1–§8 + 附录 A～G，尤其注意附录 E.3 与附录 G 末尾对 `N47`/`N48`/`N49` 的精确说明）
- 基线探针与缺陷台账：[`docs/tests/2026-12-03_p38_review_probes/`](../tests/2026-12-03_p38_review_probes/)、[`docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn`](../tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn)、[`compiler.md`](../ledger/compiler.md#d367)（`D367`、`D369`、`D370`、`D371`）、[`ai_friction.md`](../ledger/ai_friction.md#af1)（`AF1`）
- 规范卷与 `std` 清单：[`next/00`](../design/specs/next/00_syntax_and_control_flow.md)、[`core/01`](../design/specs/core/01_types.md)、[`core/02`](../design/specs/core/02_ownership_and_borrowing.md)、[`core/03`](../design/specs/core/03_views_and_origin.md)、[`next/01`](../design/specs/next/01_traits_and_generics.md)、[`next/04`](../design/specs/next/04_arena.md)、[`next/07`](../design/specs/next/07_stack_dynamic_alloc.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`next/08`](../design/specs/next/08_diagnostics_registry.md)、[`next/09`](../design/specs/next/09_attributes_registry.md)、[`2026-12-01_std_modules_and_interfaces_plan.md`](../plan/2026-12-01_std_modules_and_interfaces_plan.md)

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
