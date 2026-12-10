# T-20261129-std-prep-jrt-fixes：`jrt` / 代码生成三处缺口——`arena str` 读出值判等（`D321`）、`arena` 族泛型实参字典（`D322`）、蓝图测试 `=> err(E.Variant)`（`D323`）

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-medium`）
- **执行模式：** 自动编排，批次 `B-20261129-std-prep-jrt-fixes`，一单。属 Phase 1.0 `std` 前置清障（[`std` 第一阶段计划](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3 B-2～B-4）。可与 `T-20261129-std-prep-assoc-fn`（批次 `B-20261129-std-prep-assoc-fn`）、`T-20261129-s2-6-lower-design` 并行：本单主要改 `compiler/runtime/jrt.ts`（判等 / 比较入口）与 `backend/js/gen.ts` 的 `dictCode` / `ctorDicts` / `emitAssert` 段；关联函数单改 `verify/decl_check` 与 `gen.ts` 关联函数调用发射段。两单都可能动 `gen.ts`、回测清单与台账，后合入的一方解冲突。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261129-std-prep-jrt-fixes`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 不适用（三处都是既有入口上的缺口，不新增模块）。
- **规范变更级别：** 无（不改规范；三处都是参考执行与规范不一致）。
- **落地的提案：** 无。

## 背景

AI 编码先导盲测里，三种合法写法都能过 `check`，但参考执行（`jrt`）给出错误结果，模型会把它当成自己写错、反复改：

1. 从 `arena str` 读出的 `str` 跟字符串字面量比较，`jrt` 报“跨族比较”（B2a / B2b 收紧跨族比较之后，读守卫包着的 `str` 没被当成 `str`）；
2. `Vec<arena Node>` 调 `Vec.new()`，`jrt` 发不出 `arena` 族类型实参的字典；
3. 蓝图测试单行断言写 `=> err(ArenaError.Invalid)`，`jrt` 判失败。

## 起草实测（`develop` @ `9aed548e`）

| 台账 | 写法 | 现在 |
| :-- | :-- | :-- |
| `D321` | `val a: BumpArena = BumpArena.new(256); val s: arena str = a.alloc_str("item"); val g: str = s.get()?; return g == "item"` | `check` 零诊断；`run` 报 `illtyped: jrt：跨族比较 guard == str`（`jrt.ts:3953`～`4029` 一组判等入口） |
| `D322` | `var v: Vec<arena Node> = Vec.new()`（`Node` 满足 `Boxable + ArenaStorable`） | `check` 零诊断；`run` 报 `unrunnable: 泛型构造注解实参无法发射字典`（`gen.ts:4488` `ctorDicts`，`dictCode` 对 `arena` 族返回 `null`） |
| `D323` | 配对 `.jni` `jenny_test`：`fail_arena() => err(ArenaError.Invalid)`，函数 `raise ArenaError.Invalid` | **单错误类型 `i64 ! ArenaError` 与并集 `i64 ! (MyErr \| ArenaError)` 都报 `fail: 蓝图断言不成立`** |
| `D323` 对照 | 同上，断言写 `=> err(ArenaError)`（只写类型） | 单错误类型与并集**都 pass** |
| `D323` 旁证 | `=> err(ArenaError.Nope)`（不存在的变体）、`=> err(MyErr)` / `=> err(MyErr.Bad)`（函数不会抛的类型） | `check` 都零诊断；`run` 都 `fail` |

**`D323` 根因更正**：台账原文写“作用于 Tier-2 错误并集时误判，单错误类型下通过”。起草复测结论相反：与是否并集无关，而是 `gen.ts` `emitAssert`（`gen.ts:2088`～`2091`）只比错误值的**类型名**（`J.errType(...) === nomName(a.errorType)`），`err(E.Variant)` 拿 `"E.Variant"` 去比类型名，任何时候都不成立。台账已按本次复测追加更正轨迹。

## 要做什么

### 1. `D321`：`arena` 读守卫包着的视图在判等 / 比较入口按被包的值处理

1. 在 `jrt` 的判等与比较入口统一解包 `arena str` 读出的守卫值（及第 0 步实测同机制受影响的 `arena []T` 只读切片守卫），解包只取值，**守卫的存活校验照常生效、作用域退出照常释放 `KR`**；解包放在唯一入口（如 `rt.val` 一类的取值函数或判等前的统一规范化），不在每个比较分支各写一份。
2. 覆盖：`==`、`!=`、`<` 等比较；`@safe` 下 `*s == "item"`；把读出的 `str` 当实参传给 `fn f(x: str)` 后在被调方比较；`match` 字符串字面量模式（若现行规范允许）；`arena []T` 读出切片同组写法（第 0 步定是否受影响）。

### 2. `D322`：`arena` 族作为泛型类型实参时发射字典

1. 补齐 `gen.ts` `dictCode` 对 `arena T`、`arena(mut) T`、`arena str`、`arena []T` 的字典描述；字典内容与 `jrt` 消费方（复制、析构、判等等按类型分派的地方）对齐，`arena` 引用复制不得误当成拥有者复制。
2. 覆盖：`Vec<arena T>` 的 `new` / `push` / 读取 / 遍历；`SlotBuf<arena T>`；用户泛型 `struct W<T> { v: T }` 配 `W<arena Node>`；泛型函数 `f<T: NonView>(x: T)` 以 `arena Node` 实例化。第 0 步先实测这几处现在哪些报 `unrunnable`，并顺带列出 `handle` / `gc` 族同样位置的现状作对照（不在本单修，只记录）。

### 3. `D323`：`=> err(E.Variant)` 按变体判定

1. 判定口径：`<expr> => err(E.Variant)` 与 `assert(<expr> is err(E.Variant))` 同一结果（surface/02 §2 双区表 `jenny_test` 行写明 `=> err(E.Variant)`；§5 完整范例第 206、212 行把 `=> err(RingError.InvalidCapacity)` 与 `is err(RingError.BufferFull)` 并列使用）：结果是错误、最外层错误值类型为 `E`、变体为 `Variant` 时成立，载荷不参与比较；`<expr> => err(E)`（只写类型，next/00 附录 A `BlueprintTest`、§844）维持现行：最外层类型为 `E` 即成立。
2. 实现走同一个判定函数（复用 `is err(...)` 模式匹配已有的变体判定），不在 `emitAssert` 另写一份。
3. 覆盖：单错误类型、并集 `T ! (E1 | E2)`、`T ! (E | AnyError)`（若现行可写）三种签名 × `err(E)` / `err(E.Variant)` 命中 / `err(E.Other)` 不命中 / 返回 `ok` 时不命中；带载荷变体一条。
4. **不做静态校验**：`err(...)` 里写不存在的变体、函数不会抛的类型，现在 `check` 零诊断，规范没定诊断码——本单不加诊断，在任务日志“需留意事项”记一笔，并按 `ledger_seq.ts alloc` 另登一条规范缺口（`G` 项）。

### 4. 修法性质

三处预期都是根本解决，不留临时措施；如确需临时措施，按[实施 SOP](../rules/implementation_sop.md) §4.1 登记并停下问。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261129-std-prep-jrt-fixes.md` 交：

1. **三处的触点清单**：`D321` 解包放在哪个入口（文件、函数、行号），列出 `jrt` 里所有会收到守卫值的判等 / 比较 / 取值消费点；`D322` `dictCode` 的 `arena` 族分支与 `jrt` 字典消费点；`D323` 复用的变体判定函数。
2. **现状矩阵实测**：§1～§3 各自的覆盖写法逐格列出现状与预期（含 `arena []T`、`handle` / `gc` 对照格）。
3. **`impact-predict`**：预期只有 `jrt` 结果变化（`illtyped` / `unrunnable` / `fail` 变 `pass`），静态诊断零变化；列出受影响的现有语料与回测项。`library/`、`benchmarks/` 是否受影响。
4. **确认项分两节写**：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选；§3 第 1 条的口径若有疑问放这里，写明依据）。

## 必读

- 台账 [`D321`](../ledger/compiler.md#d321)、[`D322`](../ledger/compiler.md#d322)、[`D323`](../ledger/compiler.md#d323)（含本次追加的更正轨迹）；先导盲测[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) §6；
- next/04（`arena str`、读守卫与 `KR`、`@safe` 直访）；core/01 比较与判等；surface/02 §2（蓝图测试）、§5 完整范例；next/00 附录 A `BlueprintTest`；
- B2a / B2b 的跨族收紧（[`T-20261127-jrt-strict-eq-binop`](./T-20261127-jrt-strict-eq-binop.md)、[`T-20261128-jrt-slot-family-tags`](./T-20261128-jrt-slot-family-tags.md)）——解包不得放松跨族检查；
- [编译器架构指南](../rules/compiler_architecture_guide.md) §5；[实施 SOP](../rules/implementation_sop.md) §4.1、§4.3、§5。

## 不做什么

- 不放松 B2a / B2b 的跨族比较检查：真正跨族的比较（如 `str == i64`）仍报 `illtyped`；
- 不加 `err(...)` 操作数的静态诊断（§3 第 4 条）；
- 不修 `handle` / `gc` 族的字典问题（如有，只记录、另登）；
- 不碰关联函数单的范围（`D290`、`D320`、`D318`）。

## 需要停下来问（`NEED_HUMAN`）

- 解包会让某条现行 `illtyped` / 跨族门禁语料变绿（等于放松了 B2a / B2b）；
- `=> err(E.Variant)` 的判定在某种签名下读不出唯一口径（例如 `AnyError` 包装层、`parent` 链）；
- `impact_scan` 出现静态诊断变化，或 `library/`、`benchmarks/` 有变化。

## 完成标准

1. `npm run typecheck` 0 错误。
2. 起草实测表前三行全部变为 `pass`，`D323` 对照行维持 `pass`，旁证行维持 `fail`；§1～§3 覆盖写法全部达成；新增 `jrt` 正例夹具都带 `jenny check` 零诊断前置校验（[实施 SOP](../rules/implementation_sop.md) §5 G2 第 ③ 条）。
3. 撤回变异（每刀只动一处，必须变红）：撤回 `D321` 解包（判等正例变回 `illtyped`）；撤回 `D321` 解包后的守卫释放（`KR` 泄漏或域销毁报 `ARENA_BORROW_VIOLATION` 的用例变红——第 0 步设计对应用例）；撤回 `D322` `arena` 族字典分支；把 `D323` 改回只比类型名。
4. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E23` / `E24` 健全性缺陷 0、`E28` `SH/` 矩阵全绿）；`node tools/preflight.ts --task T-20261129-std-prep-jrt-fixes --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。
5. `impact_scan` 静态诊断零变化（或符合第 0 步预测，逐条说明）；`patch_census` 增减逐项说明；修法性质逐项标注。
6. 台账：`D321`、`D322`、`D323` 按格式标“已修复，待独立验收”；`err(...)` 操作数静态校验缺口另登 `G` 项；其他新发现另登。回测清单相关行按提交态实测更新；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261129-std-prep-jrt-fixes`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261129-std-prep-jrt-fixes` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复确认项 1（同意）：D321 解包统一收口到 Runtime.unwrapArenaGuard，不改 val()。要求：deref 原有的内联 arena 视图分支（jrt.ts:2299–2307）必须整段换成调用这个方法，不得留两份判定；新加的 !v.res.live → UAF 是新增失败关闭路径，全量回测里若有既有用例因此变红，按交接单停单条件处理，不得放宽这道校验。
- 答复确认项 2（同意）：valueStorage 补 isArenaPtr → trivial，nameStorage 显式列 arena 族，属与 jrt 字典消费方对齐，在交接单 §2 范围内。要求：layoutOfName / typeId 的 arena 兜底只在没有 typeQuery 时生效，数值必须与 sema/type_id.ts evalLayout（16B / 24B、对齐 8）一致；在任务日志写明这是兜底分支、以 type_id.ts 为唯一真值，sizeof<arena 5 形态> 的用例要能锁住兜底与真值不分叉。
- 答复确认项 3（同意，按 SOP §4.3 连带修复放行）：emitAssert 的 gp→gplace 与 FC-8 多余路径段失败关闭。要求：① 因 => <expected> 分支也改成 gplace，补一条带拥有值的 => <expected> 正例并确认零 LEAK，同时确认既有 BlueprintTest 回测（parser coverage_table、sample.jni 等）不变；② FC-8 只在运行期判 fail，不加任何静态诊断（属 G-47 范围）。
- D323 的 err(E)（只写类型）分支从 nomName 改成 resolveOwnerName(nomName(...))，必须保住 D56 既有用例全绿：tests/sema/type_identity_tests.ts:125 及 tests/sema/fixtures/d56_err_label、spec_corpus/E0348/E0348-P3（都是 => err(Msg)）；另补一条跨模块 => err(mod.E.Variant) 命中 / 不命中探针，验证 variantPathOf 带 declSegs 的路径。
- D323 带载荷变体（元组 MyErr.Code(99)、记录 MyErr.Msg{text}）用空子模式（ps: []）匹配时，要在用例里明确断言载荷不参与比较、匹配不移走错误值（之后 rt.unwindTo 照常析构、零 LEAK），并与同写法的 assert(expr is err(E.Variant)) 并排对照，结果必须一致。
- 撤回变异 M2 的落点要写死成一处（推荐：在 unwrapArenaGuard 里提前调 dropGuard / 释放 KR），对应用例同时断言判等后 get_mut() 返回 ArenaError.Borrowed，以及退出作用域后 KR=0、leaks()=[]；M1～M5 每刀只动一处，变红输出照实记录。
- 批次 fuzz：批次目录 docs/orchestrator/batches/B-20261129-std-prep-jrt-fixes/ 现在还没有 fuzz_seeds.json，按设计卡新建，取 1018516000，只写批次表，不碰全局 docs/tests/fuzz_seeds.json。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方：** `agy-code`（2026-11-29）
- **代码提交：** `6132f759`（分支 `orch/T-20261129-std-prep-jrt-fixes`，基准 `origin/develop` `395aa38a`）；第 0 步设计卡与 `G-47` 提交 `d52a1dd0`。
- **修复内容（全部为根本修法，零 `TEMP`，`patch_census` 7 项净增减均为 `0`）：**
  1. **`D321`（`compiler/runtime/jrt.ts`）**：新增唯一私有解包入口 `unwrapArenaGuard(v, site)`，统一替换 `deref` 原内联 arena 分支并收口 `eq`、`ltVal`、`truth`、`cast`、`valClone`、`binopForType`、`unopForType`、`builtin(isArenaPtr.eq)`；校验 `!v.res.live` 与 `v.view.arenaChunk?.freed` 抛 `Violation("UAF")`，不修改槽位、不提前释放 `KR` / 侧表，不解包 `HandleGuardV`/`FenceGuardV`/`ArenaPtrV`/`Box`/`GcRefV`/`GcWeakV`（B2a/B2b 跨族检查未放松）。新增 `jrt_tests.ts` #108 与 `exec_tests.ts` #124。
  2. **`D322`（`compiler/src/backend/js/gen.ts` + `compiler/runtime/jrt.ts`）**：`dictCode` `TypeRef` 分支放行 `r.ctor === "arena"`，对齐 `jrt.ts` `valueStorage`（`isArenaPtr -> "trivial"`）、`nameStorage` 与无 `typeQuery` 时的 `layoutOfName` / `typeId` 兜底（以 `sema/type_id.ts` `evalLayout` 16B/24B 对齐 8 为唯一真值）。新增 `jrt_tests.ts` #109、`exec_tests.ts` `tsDictKeyOf` 5 形态同构断言与 #125。
  3. **`D323`（`compiler/src/backend/js/gen.ts` `emitAssert`）**：多余路径段运行期失败关闭（FC-8，`const $ok = false;`）；经 `variantPathOf` 对 `=> err(E.Variant)` 构造 `PatternErr(PatternVariant)` 直接复用 `pat()` + `rt.match()`（与 `is err(E.Variant)` 同源，根治用户错误假阳性与内建错误假阴性），对 `=> err(E)` 经 `resolveOwnerName(nomName(...))` 保持最外层类型判定；连带将 `gp` 改 `gplace` 并将 `unwindTo`/`stackRestore` 移至 `TestFail` 之前消除拥有错误载荷与拥有期望值在通过/失败双路径的 `LEAK`。新增 `exec_tests.ts` #126（含单模块 35 条与跨模块 `Tapestry.toml` 包 `=> err(sub.SubErr.Oops)`）。
- **提交态验证实测（`git archive 6132f759` 导出副本）：**
  - `npm run typecheck`：`tsc 0 错误`；
  - `cd compiler && node tools/regress.ts`：**42 / 42 通过**（`E18` 109 passed、`E19` tsc 0、`E20` 126 passed、`E23` 健全性缺陷 0/0、`E24` 健全性缺陷 0/0、`E28` 通过、`E37` 15/15、`E41` 75 例 0 分歧、`E42` predicate 120/120 matrix 198/198 formal_lags=0）；
  - `cd compiler && node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `tests/sema/type_identity_tests.ts`：全部通过（保住 `D56` `=> err(Msg)`）；
  - 批次 fuzz：`node tools/fuzz.ts --n 3000 --seed 1018516000 --show 0`——变异体 2027、接受 304（干净 215 / 未验证 89）、**健全性缺陷 0（内存）/ 0（类型）**、`R5b 0`，已登记至 [`docs/orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json`](../orchestrator/batches/B-20261129-std-prep-jrt-fixes/fuzz_seeds.json)（`phase: "IMPLEMENTING"`）；
  - `impact_scan`（对照 `origin/develop`）：`6617 / 6617` 可比文件完全一致，新增拒绝 0、新增接受 0、其他诊断变化 0；
  - 撤回变异 M1～M5（独立导出副本，每刀一处）：全部变红（详见任务日志 §3）；
  - 台账与文档：`D321` / `D322` / `D323` 已在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 标为“已修复，待独立验收”；`err(...)` 操作数静态校验缺口已登记 [`G-47`](../ledger/spec_gap_ledger.md)；[`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md) 已同步 `E18` / `E20`；详细记录见任务日志 [`docs/log/tasks/T-20261129-std-prep-jrt-fixes.md`](../log/tasks/T-20261129-std-prep-jrt-fixes.md)。

## 验收结论

- **结论：** 退回返工
- **验收线：** `claude-acceptance`（2026-11-29），对象 `3b80b5bd`，报告 [`2026-11-28_std_prep_jrt_fixes_acceptance.md`](../tests/2026-11-28_std_prep_jrt_fixes_acceptance.md)
- **门禁（主控实测）：** `regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、`patch_census` 7 项净 0、新种子 `1018516001` 健全性缺陷 0/0
- **已核实：** 三处修法均为根本；撤回变异 MA（`eq` 解包）、MC（`arena` 字典）、MD（变体判定）、ME（`valueStorage`）、MF（FC-8）均精准变红；五维留出探针 H01～H03 全部符合预期（基线均错）
- **退回原因：** MB——撤回 `unwrapArenaGuard` 中 `!v.res.live → UAF` 后 `jrt_tests` / `exec_tests` 全绿；#108 的 UAF 断言实际由“底层块已释放”校验触发，这道新防线未被锁住（留出探针 H06：撤回后对已释放守卫判等静默返回 `true`）
- **返工清单：**
  1. `jrt_tests.ts` 补“arena 存活、只释放守卫”场景，断言 `rt.eq(<已释放守卫>, …)` 抛 `Violation("UAF")`（视图守卫与单对象守卫各一条），实测撤回 `!v.res.live` 分支后变红并记入任务日志撤回变异表；
  2. `exec_tests.ts` `D323` 跨模块段补 `checkFile(mainJn)` 前置校验；
  3. 任务日志更正 FC-2 覆盖描述，按提交态实测重报 `E18` / `E20`。
- **范围外新登：** [`D324`](../ledger/compiler.md#d324)（`.jni` 入口不检查配对 `.jn` 函数体，基线既有，不计本单）

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方：** `agy-code`（2026-11-29）
- **返工提交：** `44d9f4b6`（测试补锁；未修改编译器实现代码 `6132f759`）
- **返工清单逐项落实：**
  1. **补锁 FC-2（`jrt_tests.ts` #109）**：构造 arena 与底层块均保持存活、仅让守卫退出作用域的场景，覆盖视图守卫（`arena str`，`view !== null`）与单对象守卫（`arena Node`，`view === null`）各一条，断言释放后 `rt.eq` 抛 `Violation("UAF")` 且消息含“读/写守卫”；在独立导出副本上实测撤回 `unwrapArenaGuard` 中 `!v.res.live` 分支（**M6**）两路均精准变红，已记入任务日志撤回变异表。
  2. **跨模块夹具前置校验补齐（`exec_tests.ts` #126）**：在 `checkFile(mainJni, false)` 之外补齐 `checkFile(mainJn, false)` 与 `checkFile(subJn, false)` 零诊断前置校验，确保 `.jn` 实现体纳入静态前置检查。
  3. **任务日志与清单更新**：更正任务日志 FC-2 行覆盖描述（区分 #108 底层块已释放路径与 #109 `!v.res.live` 路径），同步更新 [`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md) 与 [`docs/ledger/compiler.md`](../ledger/compiler.md)（只追加轨迹）。
- **返工提交态验证实测（`git archive 44d9f4b6` 导出副本）：**
  - `npm run typecheck`：`tsc 0 错误`；
  - `cd compiler && node tools/regress.ts`：**42 / 42 通过**（`E18` **110 passed**、`E20` **126 passed**、`E23` 健全性缺陷 0/0、`E24` 健全性缺陷 0/0、`E28` 通过、`E37` 15/15、`E41` 75 例 0 分歧、`E42` predicate 120/120 matrix 198/198 formal_lags=0）；
  - `cd compiler && node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `docs_audit` 失效链接 0，`preflight` 全部通过（见任务日志 [`docs/log/tasks/T-20261129-std-prep-jrt-fixes.md`](../log/tasks/T-20261129-std-prep-jrt-fixes.md)）。

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-11-29），对象 `74c1f149`，报告 [`2026-11-28_std_prep_jrt_fixes_acceptance_rework.md`](../tests/2026-11-28_std_prep_jrt_fixes_acceptance_rework.md)
- **门禁（主控实测）：** `regress --full --with-cli` 42/42（`E18` 110、`E20` 126）、`--catalog` 一致、`impact_scan` 预测外 0、`patch_census` 净 0、新种子 `1018516002` 健全性缺陷 0/0
- **返工核实：** 编译器源码零改动；新增 `jrt_tests` #109 在 arena 存活、仅释放守卫的场景下锁住 `!v.res.live → UAF`（视图 / 单对象各一条），撤回该防线后精准变红；`D323` 跨模块夹具补齐 `.jn` 前置校验；首轮留出探针 H01～H06 复跑全部符合预期
- **修法性质：** `D321`、`D322`、`D323` 均为根本；台账已追加“已验收”
- **仍开放（范围外）：** [`D324`](../ledger/compiler.md#d324)（`.jni` 入口不检查配对 `.jn` 函数体，基线既有）、[`G-47`](../ledger/spec_gap_ledger.md)
