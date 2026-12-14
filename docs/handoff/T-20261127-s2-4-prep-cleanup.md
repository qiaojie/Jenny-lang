# T-20261127-s2-4-prep-cleanup：S2.4 前编译器清障——`D127` + `D232` 泛型实例化后复查（含函数体），`D289` + `D291` `jrt` 闭包调用代码生成

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261127-s2-4-prep-cleanup`，一单。**等 `P-29`（`T-20261126-p29-tuple-step1`）合入 `develop` 后再运行本批**：两单都改 `decl_check` 的泛型 / 元组定型与 `gen.ts`，P-29 还引入内建参数包 `Tuple<...T>`。可与 `G-41`（字面量定型）、`S2.4-0`（纯文档）并行。
- **所属波次：** Wave 2 开工前置（[排雷文档](../plan/archive/2026-11-26_wave2_gc_readiness.md) §9.2 Q8，用户 2026-11-27 拍板 A：S2.4 前单立一张轻量清障单，与 S2.4 主逻辑解耦）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261127-s2-4-prep-cleanup`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **规范变更级别：** 不改规范。按现行 next/01 §3.1 第 4 条、§4.1 第 4 条，next/00 §1.7.1，P-33 拍板（Q4 取 A1：实例化后才出现的组合违例统一报 `E0305`）修编译器；`D289` / `D291` 是参考执行缺陷。
- **结构设计卡：** 必需（实例化后复查要收成一个入口，S2.4 会往里加 `gc` 谓词；见 §4 第 1 项）。
- **落地的提案：** 无。
- **两组根因无关**：`D127` + `D232` 是检查器的实例化后复查，`D289` + `D291` 是 `jrt` 调用代码生成。放一单是因为都要在 S2.4 前清掉（排雷文档 W2-16），每组各自一次 `fix` 提交。

## 1. 为什么要在 S2.4 前做

- **`D127` / `D232`：** [防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md) 第 6 行定为“必须在 `S2.3 Arena` 与 `S2.4 GC` 放开前关闭”，S2.3 已放开而未关。S2.4 的 next/03 §11 第 3 条（定义了 `drop` 钩子的泛型类型实例化后含 `gc` 报 `E0213`）、`E0335`（`TreeOnly` 进 `gc` 对象）、`E0305`（泛型嵌套引用构造器）在函数体局部类型上的拦截，都依赖“实例化后复查函数体内类型”这一机制。
- **`D289` / `D291`：** P-04 头号示例 `Controller { pub on_event: gc? fn() -> void }` 调用字段闭包会直接撞上 `D289`；S2.4 要支持 `gc fn`，调用代码生成必须先正确。

## 2. 第一组：泛型实例化后复查（`D127` + `D232`）

- **台账：** [`D127`](../ledger/compiler.md#d127)（🔴 Major，部分关闭）、[`D232`](../ledger/compiler.md#d232)（🔴 Major，开放）。
- **`D127` 剩余范围**（2026-11-22 P-33 拍板收窄、2026-11-23 `ArenaStorable` 移出后）：next/01 §4.1 第 4 条其余两阶段良构谓词与外层 `T?` 的实例化后复查，**含函数体**（`new` 结果类型、局部绑定类型）。复现：
  - [`a8_body_only.jn`](../design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_only.jn)、[`a8_body_opt.jn`](../design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_opt.jn)（函数体内 `heap T` 以 `heap U` 实例化零诊断，应报 `E0305`；对照 `a8_field_inst.jn`、`a8_boxed_ret.jn` 已报）；
  - [`r06_body_opt_borrow.jn`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r06_body_opt_borrow.jn)（体内 `val y: T? = null` 代入 `borrow S`）、[`r12_struct_guard_handle.jn`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r12_struct_guard_handle.jn)（`H<G>` 的 `TreeOnly`）。
- **`D232`：** `struct N<T> { x: T? }` 以 `N<handle S>`（代入后 `handle? S`）与 `N<dyn Sh>`（代入后 `dyn Sh?`）实例化零诊断。复现 [`v01_opt_handle.jn`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/v01_opt_handle.jn)、[`v02_opt_dyn.jn`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/v02_opt_dyn.jn)。按 P-33 Q4-A1 报 `E0305`。
- **要做：**
  1. **根因定位**：实例化点现在只复查签名、字段与类型实参位，函数体内类型在哪一步没有代入后重查；写进日志，附文件与函数名。
  2. **唯一入口**：实例化后复查只有一个入口，对签名、字段、类型实参位、函数体内类型（`new` 结果、局部绑定、`as` 目标等，第 0 步列全）统一代入后过一遍 next/00 §1.7.1 组合矩阵与 next/01 §4.1 第 4 条两阶段谓词。谓词按表登记，S2.4 只需往表里加 `gc` 相关行（`MayContainStrongGc` 的 `E0213`、`E0335`），不再改入口。
  3. **正交扫描（实施 SOP §5 G2，一格一个文件）**：违例种类（外层 `T?` 代入 `borrow` / `borrow(mut)` / `handle` / `handle(own)` / `dyn` / `heap dyn`；嵌套引用构造器 `heap heap`；`TreeOnly` 进字段；两阶段谓词其余各条）× 出现位置（字段、签名、函数体局部绑定、`new` 结果、闭包体、`impl` 方法体）× 实例化方式（显式类型实参、推断、经泛型类型别名、经另一泛型函数转手）。逐格记“起点漏报 / 正确报错 / 误报”。
  4. **语料**：`a8_*`、`r06`、`r12`、`v01`、`v02` 同构反例各一条（`E0305` 或按谓词原码），扫描中起点漏报的格各一条；合法实例化的正例（`N<i64>`、`N<String>` 等）确认不误报。
  5. **与 P-29 的交叉**：内建 `Tuple<...T>` 是 `@builtin` 参数包，确认实例化后复查对它不误报、也不因参数包崩溃。
- **撤回变异**：撤回函数体复查，`a8_body_*`、`r06` 同构反例转红；撤回外层 `T?` 代入检查，`v01` / `v02` 同构反例转红。

## 3. 第二组：`jrt` 闭包调用代码生成（`D289` + `D291`）

- **台账：** [`D289`](../ledger/compiler.md#d289)、[`D291`](../ledger/compiler.md#d291)（均 Minor）。
- **`D289` 现象**：`struct Holder { f: heap fn(i64) -> i64 }`，`h.f(4)` 检查器零诊断，`jenny run` 报 `illtyped jrt：未定义的方法 rec.f`。`gen.ts` 对 `FieldExpr` 被调者没有区分方法调用与函数类型字段调用。
- **`D291` 现象**：`fn mk(k: i64) -> heap fn() -> i64`，`return mk(k)()` 零诊断但 `jrt` 报 `[LEAK]`；先绑定再调用正常；`a.mk(k)()` 同样泄漏。复现 [`d291_callee_temp_heap_fn_leak.jn`](../design/archive/v0.2-acceptance-probes/2026-11-26_d287_d164_call_moved_tuple_cmp_probes/d291_callee_temp_heap_fn_leak.jn)。
- **要做：**
  1. 根因定位写进日志（`D291` 台账只做了初判：被调表达式为右值时没有像右值接收者 / 操作数那样进语句级临时槽，core/03 §3.4）。
  2. **`D289`**：被调者是函数类型字段时按 `callee.ty` 识别，生成“取字段后调用”；判断只在一处，方法调用路径不受影响。
  3. **`D291`**：被调表达式为右值时按语句级临时处理，调用结束后在语句出口析构，与右值接收者 / 操作数共用同一条临时槽路径。
  4. **正交扫描**：被调形态（结构体字段 `heap fn` / 栈 `fn` 字段（若规范允许）/ 可空字段窄化后 / 嵌套字段 `a.b.f()`、函数返回的 `heap fn`、模块限定 `a.mk(k)()`、方法返回的闭包 `h.get_f()()`）× 调用形态（`f()`、`f()?`、作实参、链式）。逐格记 `run` 结果。
  5. **语料**：每格 `jrt` 真跑的正例，断言返回值、无泄漏、无重复析构。
- **撤回变异**：撤回 `D289` 修复，字段闭包调用正例回到 `未定义的方法`；撤回 `D291` 修复，`mk(k)()` 正例回到 `[LEAK]`。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

1. **结构设计卡**：实例化后复查唯一入口的位置与谓词登记表形态（S2.4 加 `gc` 行时不改入口）；函数体内要复查的类型出现位置清单；`D289` 字段函数调用判断与 `D291` 被调右值临时槽的落点；必做防线清单。
2. **正交扫描设计**（§2 第 3 项、§3 第 4 项两张矩阵）与起点实测。
3. **影响面预测**：`impact_scan` 门禁与 `--allow-vnext` 各一遍的预测（`impact-predict` 代码块）。新增拒绝只该来自 `D127` / `D232` 的漏报收口；`library/`、`benchmarks/` 若有新增拒绝，逐条说明是否真违例。

## 必读

- 台账卡片 `D127`、`D232`、`D289`、`D291`；[P-33](../design/archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md) 层 2 说明与 Q4；
- next/01 §3.1 第 4 条、§4.1 第 4 条；next/00 §1.7.1；core/03 §3.4（语句级临时）；
- [排雷文档](../plan/archive/2026-11-26_wave2_gc_readiness.md) W2-16、§9.2 Q8；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5。

## 不做什么

- 不放开 `gc` 门禁，不加 `gc` 相关谓词行（S2.4 做）；不碰 `D292` / `D294`（模块限定常量，留在 Minor 清理批）。
- 不改规范、诊断码与文法。
- 扫描里根因不同的问题登记台账，不顺手修。

## 需要停下来问（`NEED_HUMAN`）

- 实例化后复查唯一入口需要重构泛型实例化主流程（不只是补函数体这一路）；
- 某类实例化后违例的报码规范没写（P-33 Q4-A1 之外）；
- `impact_scan` 出现预测之外的差异，或 `library/` / `benchmarks/` 出现新增拒绝；
- `D291` 的修法需要改语句级临时的整体模型。

## 完成标准

1. §2、§3 的复现件与扫描各格按结论成立，写进日志；两张扫描矩阵完整。
2. 撤回变异（第一组 2 刀、第二组 2 刀）各自转红，结果写进日志。
3. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（E23 / E24 健全性缺陷 0）；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261127-s2-4-prep-cleanup --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json` 号段取一个未用种子跑 `fuzz --n 3000`，健全性缺陷 0 / 0，并追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。
4. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明；`impact_scan` 符合 §4 第 3 项预测，逐条说明。
5. 台账：`D127`、`D232`、`D289`、`D291` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行改“待验收”；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
6. 文档闭环：任务日志 `docs/log/tasks/T-20261127-s2-4-prep-cleanup.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261127-s2-4-prep-cleanup`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261127-s2-4-prep-cleanup` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-27）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【登记口径不一致】用 node tools/ledger_seq.ts alloc 领号登记一条“规范与编译器 / 语料口径不一致”。内容：next/05 §5.3 非树宿主里的“句柄载荷（new handle T 的 T）”，现行编译器只拦构造点；具体类型位置 handle / handle(own) 装 TreeOnly（如 struct H2 { h: handle(own) G }、fn f(x: handle G)）零诊断，语料 E0106-N63、E0227-N35～N37 依赖这一点；本单按 P-33 与交接单对实例化后的 H<G>（r12）报 E0335，两边不一致。vNext 下具体结构体字段 ThreadLocal<handle S> 零诊断、本单实例化后报 E0713，同样不一致，一并写进这条。写明待用户裁定“类型位置还是只管构造点”；本单不改具体类型行为，写进“需留意事项（告知）”。
- 【sizeof / alignof 判据收窄】POST_INST_EXPR_RULES 的 row_type_query 里，sizeof / alignof 分支的判据须逐字对齐 next/01 §2.2 第 1 条与 next/08 E0340 的封闭列表（void / never / 裸 dyn Trait / mut dyn Trait），不得用“evalLayout === null”作判据，以免扩大报错范围。另外，next/01 §4.1 第 4 条的两阶段名单只点名了 typeid；如果认为 sizeof / alignof 实例化后需要更宽的拦截，停下发 NEED_HUMAN。两类各补一个正例与一个反例探针。
- 【深度上限要失败关闭】PostInstState 深度上限 16 与 visited 判重触顶时，不得静默当作通过；在设计卡写明触顶行为。补多态递归探针（如 fn f<T>(own x: T) 体内调 f<W<T>>）与自引用泛型结构体探针（struct List<T> { next: heap? List<T> }），实测不崩溃、不死循环。若确实会触顶，记进日志并登记台账作为已知漏报；不得自造新诊断码。
- 【补跨模块格】FC-2 声称按 DeclKey 跨模块 / 配对 .jni 查表，但矩阵 A 没有对应格。补这几格：泛型结构体 / 泛型函数定义在另一模块（包目录），以及配对 .jni 声明，在导入模块里实例化，覆盖 T? ← handle S 与函数体局部绑定。并写明被调泛型函数只有 .jni、没有实现体时，函数体复查怎么处理：按已知缺口登记，不得默认宣称已覆盖。
- 【补齐正交矩阵】按交接单 §2 第 3 项一格一个文件补齐：嵌套引用构造器 heap heap 这一行 × 函数体局部绑定 / new 结果 / 闭包体 / impl 方法体 / 泛型别名 / 经另一泛型函数转手；TreeOnly 进 handle × 闭包体 / impl 方法体 / 别名；arena 族与 gc(weak) 外层 ? × 函数体与别名；设计卡遍历清单列了但矩阵没有格的位置（CastExpr 的 as 目标、PatternVariant 类型路径、typeid 在闭包体内）。每格记“起点漏报 / 正确报错 / 误报”。
- 【工具残留与守卫】compiler/tools/decl_split_manifest.ts（第 148、466 行）与 compiler/tools/decl_split.ts（第 425 行）还引用要删除的 nestedRefAfterSubst / fnTypeidParams，要纳入触点表并作统一处理（同步删除，或明确标注为历史 codemod 清单），保证 npm run typecheck 通过。新建的 post_inst.ts 读取类型形参约束必须经 expandTypeParamConstraints（E40 bound_entry_guard），不得有模块级可变状态（E37）。同步更新 context.ts 文件头的叶字段计数注释。
- 【影响面口径】E0305 / E0340 的检查从 operators.ts instantiateSig、check.ts 移到结算阶段的唯一入口后，现有 E0305-N*、E0340-N* 语料的报错位置或顺序可能变化。要确认 regress --catalog 一致，impact_scan 出现位置变化的逐条说明。顺手修正设计卡两处笔误：“3 件 a8_body_*”实为 a8_body_only / a8_body_opt / a8_boxed；FC-9 写的 isFnFieldCallee 与 §0.3 写的 fnCalleeType 名字不一致。
- 【D289 落点】fnCalleeType 分流必须放在 FieldExpr 分支里所有方法分派之前，包括 Arena 内建方法分派与 HANDLE_OBSERVERS 分支；否则要说明为什么不会撞上。补一个探针：结构体的 fn 类型字段与内建方法同名（如字段名 len / get），确认走字段闭包调用而不是方法分派。
- 【fuzz 种子登记】手工新建本批次 docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json 时按 tools/orchestrator/store.ts 的登记表 schema 写，并对全局 docs/tests/fuzz_seeds.json 的 historical_used_seeds 与 allocations 去重。核对时 228163000 未被占用，可以使用。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行者 / 日期：** `agy-code`，2026-11-27
- **实施提交：**
  - 第一组（`D127` + `D232`）：`cb917c15`（`[agy-code] fix(compiler): D127 + D232 泛型实例化后复查收口为唯一入口（含函数体与外层 T?）`）
  - 第二组（`D289` + `D291`）：`409e64c9`（`[agy-code] fix(compiler): D289 + D291 jrt 闭包字段调用分派与右值被调临时槽`）
  - 文档 / 台账 / 批次种子与 Q1 选 A 清单更新：`13c9ee84` 及本分支最新提交
- **主要产出与第 0 步核对补充落实：**
  1. 新建唯一入口 `compiler/src/verify/decl_check/post_inst.ts`（三张只读规则表 `POST_INST_TYPE_RULES` / `POST_INST_EXPR_RULES` / `POST_INST_DECL_RULES`，S2.4 只需增行不改入口；零模块级状态过 E37；约束展开走 `expandTypeParamConstraints` 过 E40；`sizeof`/`alignof` 判据收窄至 `void`/`never`/裸 `dyn` 闭集；`POST_INST_MAX_DEPTH = 16` 失败关闭）；删除 `bounds.ts` 局部 `generics`、`operators.ts` / `type_utils.ts` `nestedRefAfterSubst`、`context.ts` / `check.ts` `fnTypeidParams` 与 `decl_split*` 残留；修复 `decl_index.ts` 配对 `.jni` 覆盖 `.jn` 函数体的问题；新增 39 条 `E0305`/`E0335`/`E0340`/`E0713` 语料（含配对 `.jni` 与跨模块包）。
  2. `compiler/src/backend/js/gen.ts` 新增单一入口 `fnCalleeType` 置于 `FieldExpr` 方法分派最前方（Arena 内建与 `HANDLE_OBSERVERS` 之前），保护 `handle`/`gc(weak)` 与 `arena` 内建方法，删除旧 4248–4253 行分支并消除右值接收者双求值；函数值调用改用 `this.gplace(c)` + `argByParam` 接入语句级临时槽；`exec_tests.ts` 新增正交矩阵与多模块 `a.mk(k)()` 运行级回归（100/100 通过）。
  3. 台账更新：`D127`/`D232`/`D289`/`D291` 总览改 `待验收` 并只追加状态轨迹；按第 0 步核对补充 #1/#3/#4 经 `ledger_seq.ts alloc` 领号登记 `D301`（规范与语料口径不一致）、`D302`（多态递归深度 16 已知漏报）、`D303`（仅 `.jni` 跨模块泛型函数体已知缺口）；新建本批次 `docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json` 登记首号 `228163000`（未改全局 `docs/tests/fuzz_seeds.json`）。
- **验证实测：**
  - `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**41 / 41 全部通过**（E16 `2436/2436`、E19 `tsc 0 错误`、E20 `100 passed`、E23/E24 健全性缺陷 `0 / 0`、E26 四大真值源一致、E36 冲突 `0`、E37 `15/15`、E40 `0` 绕过；`--catalog` `309/309` 一致）；
  - `fuzz --n 3000 --seed 228163000 --show 0`：变异体 `2052`，执行 `181832` 步，不可达变多 `0`，健全性缺陷 **`0（内存）/ 0（类型）`**；
  - 撤回变异 4 刀（导出副本）：4/4 全部转红；
  - `patch_census.py`：`R: 297 (-1)`、`W: 111 (+1/-1 = 0)`，其余指标全 0 变化；
  - `impact_scan`（默认与 `--allow-vnext` 一致）：可比 `5732` 个，新增拒绝 `4`、新增接受 `0`、其他变化 `10`（`library/`、`benchmarks/`、`spec_corpus/` 均为 `0` 变化）；其中 5 个 `docs/tests/` 历史反例探针已按用户决策 Q1 选 A 补入 `impact-predict`，`node tools/preflight.ts --task T-20261127-s2-4-prep-cleanup --base origin/develop` 全部 8 项通过（退出码 `0`），详见[任务日志](../log/tasks/T-20261127-s2-4-prep-cleanup.md)。

---

## 人工决策记录（Q1：完成 D127+D232 与 D289+D291 两组根本修复、39 条规范语料、运行级回归、台账 D301-D303 ）

- **选择：** A（A（推荐）：接受这 5 处 docs/tests/ 历史反例探针变化，授权更新 impact-predict 清单后重跑 preflight 进入独立验收）；动作：resume（→ IMPLEMENTING）
- **拍板人与时间：** human，2026-11-27 12:16:35 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/decisions/T-20261127-s2-4-prep-cleanup_Q1.md`

## 验收结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-11-27；验收对象 `4306b5eb`，基线 merge-base `ec2eff7e`
- **报告：** [`2026-11-27_s2_4_prep_cleanup_acceptance.md`](../tests/2026-11-27_s2_4_prep_cleanup_acceptance.md)；留出探针 [`2026-11-27_s2_4_prep_cleanup_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/)
- **要点：**
  1. 门禁按主控实测：regress 41/41、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `228163001` 健全性缺陷 0/0；`patch_census` `R -1`、`W` 净 0。
  2. 修法性质：`D127` + `D232`、`D289`、`D291` 三项都判为**根本**。
  3. 留出探针：第一组 22 条（本地 / 成员导入 / 模块限定 / 同名异源 / 配对 `.jni`+`.jn`）、第二组运行级 9 条，结果全部符合期望；撤回变异 6 刀（实施方 4 刀加验收线 2 刀）都转红。
  4. 台账：`D127` / `D232` / `D289` / `D291` 追加“已验收（根本）”，总览状态改为“已验收”；本轮没有新登台账。
- **告知：** `D299`（🔴 基线既有，可空函数值没判空就调用）建议高优排单；`decl_index` 方法表守卫目前没有语料锁住，原因是锁它的探针 P3 被既有缺陷 `D290` 崩溃挡住，`D290` 关闭时请把 P3 转成语料；H12 这类情形同一违例会报两条 `E0305`（小毛病）。
