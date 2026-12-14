# T-20261127-wave1-tail-mines：Wave 1 尾部基线地雷清障——`D304` Arena 守卫复制、`D305` + `D299` 函数值调用检查、`D306` 丢弃位误拒

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261127-wave1-tail-mines`，一单。
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 B 的 **B1**（用户 2026-11-27 拍板 `B-3step` + `顺序 1`）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261127-wave1-tail-mines`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §5。
- **规范变更级别：** 不改规范。`D304` 按 next/04 §4.1 / §4.2 与 P-35；`D305` 按 core/01 §1.4（`E0346`）；`D306` 按 next/00 §3.2（块尾值只在值位置有意义）；`D299` 的规范依据须在第 0 步逐字核对（见 §3）。
- **结构设计卡：** 必需。`D304` 有修法选型，`D306` 要把“值被丢弃”做成结构性标志，`D299` + `D305` 要收成一个函数值调用检查入口。
- **落地的提案：** 无。
- **四组根因：** `D304` 在参考执行运行时；`D305` + `D299` 同在检查器的函数值调用检查（`call_sig.ts`），合为一组；`D306` 在检查器的控制流壳检查。三组各自一次 `fix` 提交。

## 用户已定（2026-11-27）

- 加固方案拍板 `A-split` + `B-3step` + `顺序 1`：本单是 B1，与 A-gate（编排器单，`tools/orchestrator/`）零文件重叠，可并行。
- **`D299` 并入本单**：与 `D305` 同文件、同入口，一起收口函数值调用检查。
- `D300`（元组分量闭包调用 `t.p0()` 误报 `E0339`）**不并入**，扫描命中时记为既有问题。
- `D304` 必须带轻量设计卡，先定修法再编码（计划附录 A.3.4）。
- `D306` 不按“1 行修复”做：`develop @ f787f818` 已实测，嵌套丢弃位 `if c { if d { fi() } else { fb() } } else {}` 的内层 `if` 同样误报 `E0345`（计划 §1.2 第 3 条、附录 B）。

## 1. 为什么现在做

- `D304`、`D305`、`D299` 都是 🔴 Major 基线健全性缺陷。前两条已经在 G-41 的主控 fuzz 里炸过一次（种子 `311762008`），在修掉之前，Wave 2 任何一单的随机 fuzz 都可能再撞上。
- `D306` 是 G-41 返工引入的保守误拒；它暴露的“值被丢弃只认顶层表达式语句”问题，B2a 的 E28 `SH/` 矩阵（丢弃位两列）要以本单修好为前提。

## 2. 第一组：`D304`——Arena 守卫值复制后二次析构

- **台账：** [`D304`](../ledger/compiler.md#d304)（🔴 Major，开放）。复现 [`H08_d304_arena_guard_rebind.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H08_d304_arena_guard_rebind.jn)（`node compiler/src/jenny.ts run <探针> --fn good` 报 `DOUBLE_DROP`）。
- **现象与初判：** `val m: []i64 = s.get_mut()?` 得到 [`compiler/runtime/arena_rt.ts`](../../compiler/runtime/arena_rt.ts) 构造的 `ArenaGuardV`；在内层块 `val v: []i64 = m` 重绑定时，[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts) `Runtime.copy` 对守卫值落入默认分支，返回同一对象；内层块退出经 `dropValue` → `dropGuard` 提前释放资源与写借用登记，函数退出析构 `m` 时再释放一次。
- **要做：**
  1. **第 0 步定修法**（设计卡写清选型理由），候选：
     - (a) 派生视图不拥有守卫：复制出的视图只借用，析构时不释放资源与借用登记；
     - (b) 引用计数：守卫按持有者计数，最后一个持有者析构时释放。
     
     必须对照 P-35 的 `active_reads` / `active_muts` / `KR` 登记，说清读 / 写借用登记在什么时刻释放；并确认检查器（`ownership_checker` 的 Origin 追踪）已保证派生视图不会比原守卫活得久。如果保证不了，(a) 会留下悬垂访问，停下报 `NEED_HUMAN`。
  2. 修法覆盖 `arena_slice_mut` / `arena_slice_read` / `arena_str` / `arena_obj` 全族守卫，在一处实现，不按守卫种类各写特判。
  3. **正交扫描（一格一个文件，`jrt` 真跑）：** 守卫种类（上述 4 种）× 复制途径（`val` 重绑定 / 作只读实参 / 存入局部结构体或元组 / 块尾值 / `match` 或 `if is` 绑定）× 作用域关系（内层块 / 同层 / 循环体内）。逐格记“起点违例 / 修后无违例”；规范或检查器本就拒绝的格，记码并跳过。
- **撤回变异：** 撤回 `Runtime.copy` 的守卫处理，`H08` 同构正例回到 `DOUBLE_DROP`。

## 3. 第二组：`D305` + `D299`——函数值调用的静态检查收成一个入口

- **台账：**
  - [`D305`](../ledger/compiler.md#d305)（🔴 Major）：被调为下标、调用结果、括号等非标识符非字段表达式（`a[0]()`、`mk()()`）时，[`compiler/src/verify/decl_check/call_sig.ts`](../../compiler/src/verify/decl_check/call_sig.ts) `userCallee()` 返回 false，`check.ts` 的 `E0346` 实参校验整个跳过，少传实参零诊断，`jrt` 报 `READ_UNINIT`。复现 [`H09_d305_fnvalue_call_arity.jn`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H09_d305_fnvalue_call_arity.jn)；
  - [`D299`](../ledger/compiler.md#d299)（🔴 Major）：`fnTypeOfBinding()` 无条件剥掉外层 `TypeNullable`，未窄化的可空函数值（`f: heap? fn(i64) -> i64` 的 `f(4)`、结构体字段 `h.f(4)`）可直接调用，`check` 零诊断，传 `null` 时 `jrt` 报 `illtyped`。
- **要做：**
  1. **根因定位**写进日志：两条都是“被调表达式的静态类型怎么取、取到后查什么”分散在多处。列出现在所有取被调函数类型的路径（`userCallee`、`fnTypeOfBinding`、`sigOf` 等），附文件与函数名。
  2. **唯一入口：** 被调表达式先按静态类型定型。可空 `fn` 类型未窄化时报码，窄化后的绑定、字段路径在 `env` 里已是非空类型，正常放行；非空 `TypeFn` 不论被调表达式的语法形状，一律走 `E0346` 个数与实参类型校验。不按 `IndexExpr` / `CallExpr` / `GroupExpr` 等形状逐个补分支。
  3. **`D299` 规范依据（第 0 步核对）：** 逐字找到“可空值须先窄化才能使用 / 调用”的现行条款与对应码。台账卡片写的是 `E0345`，以规范为准。规范没有明写调用位置的，写进设计卡“## 待裁定项”，不得自定新码。
  4. **正交扫描：** 直接扩展 `T-20261127-s2-4-prep-cleanup` 已合入的被调形态矩阵（[`compiler/tests/runtime/exec_tests.ts`](../../compiler/tests/runtime/exec_tests.ts) “D289 + D291 闭包调用代码生成”一组），加静态诊断列：
     - 被调形态：局部绑定 / 形参 / 结构体字段 `h.f` / 嵌套字段 `a.b.f` / 下标 `a[0]` / 调用结果 `mk()()` / 模块限定 `a.mk(k)()` / 括号 `(f)()` / 方法返回闭包 `h.get_f()()`；
     - 检查维度：少传 / 多传 / 实参类型不符 / 可空未窄化 / 窄化后正例。
     
     每格记“起点漏报 / 正确报错 / 误报”。元组分量 `t.p0()` 那一行若命中 `D300`，记“既有，`D300`”，不修。
  5. **语料：** `a[0]()`、`mk()()` 少传 / 多传各一条反例（`E0346`）；`D299` 局部与字段两类未窄化反例、窄化后正例；扫描中起点漏报的格各一条。
- **撤回变异：** 撤回“任意 `TypeFn` 被调都校验”，`H09` 同构反例转回零诊断；撤回可空检查，`D299` 反例转回零诊断。

## 4. 第三组：`D306`——“值被丢弃”做成向下传递的标志

- **台账：** [`D306`](../ledger/compiler.md#d306)（🟡 Minor）。复现 [`H14_stmt_shell_discard/`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/) `stmt_1..3`。
- **现象与根因：** [`compiler/src/verify/decl_check/check.ts`](../../compiler/src/verify/decl_check/check.ts) `checkShellRules()` 的无期望位 `if` / `match` 合流失败关闭（G-41 Q3 引入）没有排除丢弃位；同函数 `catch` 一支用 `where !== "表达式语句"` 区分。但 `"表达式语句"` 只在表达式语句入口传给顶层表达式，壳的各臂经别的入口进入时不带 `where`，所以嵌套丢弃位也会误报。
- **要做：**
  1. 把“值被丢弃”做成**显式标志**：从表达式语句入口开始，沿壳的各臂、块尾向下传递。块尾所在块被丢弃，块尾也被丢弃；块尾被用作值，块尾就是值位。`if` / `match` / `catch` / `??` 四壳统一读这个标志，替换现有对 `where` 字符串的比较（包括 `catch` 一支）。与 `commitDiscardedTy` 的丢弃位定型同一口径。
  2. 丢弃位上，跳过“各臂合流失败即报 `E0345`”和“按合流类型下推各臂”；值位行为不变，S1 / S2 / S3 的修复必须保持。
  3. **正交扫描（一格一个文件）：** 四壳 × 位置（顶层语句丢弃 / 嵌套丢弃（外壳臂尾）/ 块中间语句 / 无期望值位 / 有期望值位）× 各臂类型（同型 / `i64` 与 `bool` / `i64` 与 `String` / 一臂发散 `never`）。逐格记“起点误报 / 正确报错 / 正确放行”。
  4. **语料：** `H14` 三个写法转正例；嵌套丢弃位正例；同一写法放在值位置仍报 `E0345` 的对照反例。
  5. **回归保护：** G-41 验收留出探针 `H10_shell_arm_family`、`H13_shell_container_arm` 及 G-41 新增 S1 / S2 / S3 语料结论不变。
- **撤回变异：** 撤回标志传递（退回只认顶层 `where`），嵌套丢弃位正例转红；撤回值位合流失败关闭，S1 同构反例转为零诊断。

## 5. 第 0 步（`STEP0_IMPL`）要交的东西

1. **结构设计卡：**
   - `D304` 修法选型、借用登记释放时机、全族守卫一处实现的落点；
   - `D305` + `D299` 唯一入口的位置与现有取类型路径的收拢方案；
   - `D306` 丢弃标志的承载方式（参数还是上下文字段）与传递路径。不得新增与现有 `where` 并行的平行状态；
   - 必做防线（FC）清单。
2. **三张扫描矩阵**的设计与起点实测（§2 第 3 项、§3 第 4 项、§4 第 3 项）。
3. **影响面预测**（`impact-predict` 代码块）：
   - 新增拒绝只该来自 `D305` / `D299` 的漏报收口；
   - 新增接受只该来自 `D306` 的误拒收口；
   - `library/`、`benchmarks/` 若有变化逐条说明。
4. **“## 待裁定项”**：至少写明 `D299` 的规范依据核对结果；没有就写“无”。

## 必读

- 台账卡片 `D299`、`D304`、`D305`、`D306`（及只读参考 `D300`）；G-41 [决策单 Q2](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md)、[Q5](../orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q5.md)；
- next/04 §4.1、§4.2；P-35（`active_reads` / `KR`）；core/01 §1.4；next/00 §3.2；
- [`T-20261127-s2-4-prep-cleanup`](./T-20261127-s2-4-prep-cleanup.md) §3 与其验收结论（被调形态矩阵、`fnCalleeType`）；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5；若 A-fast 已合入，按其写入的“控制流壳正交核查清单”核对 §4。

## 不做什么

- 不碰 `D300`、`D298`；不改 `jrt` 的 `eq()` / `binop()`（B2a 的范围）。
- 不改规范、诊断码与文法。
- 扫描里根因不同的问题登记台账，不顺手修（实施 SOP §4.3 四项门槛内的连带修复除外）。

## 需要停下来问（`NEED_HUMAN`）

- `D304` 两种修法都需要改 P-35 借用登记模型，或检查器保证不了派生视图不比守卫长寿；
- `D299` 的规范依据不明，或调用位置的报码规范没写；
- `D306` 的丢弃标志要改 `check` 主入口的签名，波及面超出 `checkShellRules` 及其直接调用方；
- `impact_scan` 出现预测之外的差异，或 `library/` / `benchmarks/` 出现新增拒绝。

## 完成标准

1. 三组的复现件与扫描各格按结论成立，写进日志；三张扫描矩阵完整。
2. 撤回变异（每组至少 1 刀，第二、三组各 2 刀）各自转红，结果写进日志。
3. 门禁：
   - 四个 `*-check` 通过；
   - `cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（E23 / E24 健全性缺陷 0）；
   - `npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261127-wave1-tail-mines --base origin/develop` 退出码 `0`；
   - `docs_audit` 失效链接 0；
   - 从本批次 `docs/orchestrator/batches/B-20261127-wave1-tail-mines/fuzz_seeds.json` 号段 `[719674000, 719675000)` 取一个未用种子跑 `fuzz --n 3000`，健全性缺陷 0 / 0，并追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。表不存在时按 `tools/orchestrator/store.ts` 的登记表格式新建，并与全局 `docs/tests/fuzz_seeds.json` 去重；不改全局表。
4. 修法性质逐项标注（实施 SOP §4.1）；`patch_census` 对起点的增减逐项说明；`impact_scan` 符合 §5 第 3 项预测，逐条说明。
5. 台账：`D299`、`D304`、`D305`、`D306` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行改“待验收”；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
6. 文档闭环：任务日志 `docs/log/tasks/T-20261127-wave1-tail-mines.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261127-wave1-tail-mines`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261127-wave1-tail-mines` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：完成第 0 步结构设计卡、三张基线扫描矩阵（75+50+80 格）与 impact-predict（提交 d639605）

- **选择：** A（（推荐）扩单同修 ownership_checker Arena 局部守卫来源根 + jrt 候选 (a)，并确认 D299 统一报 E0345（不改规范））；动作：resume（→ STEP0_IMPL）
- **说明：** 好的
- **拍板人与时间：** human，2026-11-27 20:58:39 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261127-wave1-tail-mines/decisions/T-20261127-wave1-tail-mines_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-27）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【D304 所有权部分·语料与变异】Q1 扩单改了 ownership_checker，要补 spec_corpus 正反例：p1 `out = m`（E0203）、p2 块尾流出 m（E0202）、p3 `out = m[0..2]`（E0203）、`if s.get_opt() is some(m) { out = m }`（E0203）、整变量覆写 `m = m[0..1]`（E0202），以及同层先声明 m 再 `v = m` 的正例；另补 1 刀撤回变异：撤回 checkBind / checkAssign 的 bind: 盖戳，p1 / p2 / p3 应回到零诊断。
- 【D304 矩阵 1 补维度】复制途径加一列：新铸守卫不经中间绑定，直接进构造式或元组，如 `val w: W = W { f: s.get()? }`、`(s.get()?, 1)`；每格都要测“随后 drop a”。验收线已在基线实测：`W { f: s.get()? }` 之后 drop a 再读 `w.f[0]`，检查零诊断、run 通过，与 FC-3“同函数 drop a 仍报 E0202”不符（next/04 §4.2 明文要求派生借用存活期间禁 drop）。如果补洞落点就在 arenaDomainLockOfExpr，且满足 SOP §4.3 四项门槛，可以顺带补上并写进 impact-predict；否则用 ledger_seq 领号登记台账，写进“不改什么”，不得默认略过。同时确认 jrt 走右值路径时守卫是移入而非复制，修法 (a) 不会让 KR 或侧表提前释放。
- 【D299 入口分类口径】resolveCalleeFnValue 的 nullable_fn 必须明确覆盖 `TypeNullable(TypeRef(heap/gc/…, TypeFn))`，即 `heap? fn` 的实际 AST 形状，不只是 `TypeNullable(TypeFn)`。callable 一类的 TypeRef 构造子集合不得窄于现行 fnTypeOfBinding（现行剥掉任意 TypeRef）：设计卡写的 {heap, gc, borrow} 以外的构造子（如 shared 等）包着 fn 时，要么保持 callable，要么归入 other，不得归入 not_callable 而新增 E0345；否则就是扩大报错范围，须另行请用户拍板。
- 【D299/D305 语料与预测】p4 两种写法（语句位调非函数字段 `h.x(4)`、调非函数下标 `a[0](4)`）各补一条 E0345 反例；impact-predict 说明里补一句：not_callable 新增的 E0345 只来自基线崩溃格或值位已报 E0345 的格；PREFLIGHT 时若 impact_scan 出现别的新增 E0345，按预测外影响停单。
- 【D306】FC-8 的复位边界要落成矩阵 3 的格子：至少补“丢弃位 if 的条件内含异型 if 值位”和“丢弃位 match 的守卫或被测值内含异型壳”两种嵌套值位反例，应仍报 E0345，以证明 discarded 进入值位子表达式时确实复位为 false。

---

## 完成情况汇总

- **完成状态：** 🔎 自检通过，待独立验收
- **实施与验证提交：**
  - `98d24041`（第一组 `D304`）：`jrt.ts` `Runtime.copy` 候选 (a) 非拥有派生视图复制 + `arena_ownership.ts` / `ownership_checker.ts` 局部守卫来源根 `fresh:` → `bind:<name>@<seq>|<tag>` 盖戳与直入构造式/元组 `arenaDomainLocksOfExpr` 域锁传播；新增语料 `E0202-N102`～`N104`、`E0203-N47`～`N49`、`E0325-P3` 及 `exec_tests.ts` 回归。
  - `2d399b61` + `aea075bf`（第二组 `D305` + `D299`）：`call_sig.ts` 唯一入口 `resolveCalleeFnValue`（覆盖 `TypeNullable(TypeRef(..., TypeFn))` 与 `TypeNullable(TypeFn)`，字段路径先查 `env.get(placeKey(c))` 窄化，不收窄 `TypeRef` 构造子集合），`userCallee` / `sigOf` / `genericArityOf` / `checkRulesAt` 全面收口（仅 `sig === null` 时判非函数/可空调用，避免误伤 `@builtin` 同名字段与方法），连带修复语句位非函数调用崩溃 `p4`；新增语料 `E0346-N14`～`N19`、`E0346-P3`、`E0345-N384`～`N391`、`E0345-P100` 及 `exec_tests.ts` 8 形态 × 5 维静态诊断矩阵与跨模块 `a.mk(1)()` 校验。
  - `ec93e580`（第三组 `D306`）：保持导出 `check` 5 参数签名不变，引入显式布尔参数 `discarded` 从 `ExprStmt` 与 `blockLits` 沿 `if` / `match` / `catch` / `??` 四壳向下传递，彻底删除 `where !== "表达式语句"` 字符串比对，值位子表达式强制复位 `discarded = false`；新增语料 `E0345-P101`～`P102`、`E0345-N392`～`N396` 及 `exec_tests.ts` 32 格 SOP §5 G2 ④ 核查清单 + FC-8 复位边界测试。
- **第 0 步核对补充 5 条落地：** 全部 5 条均已落实到代码、语料、矩阵与变异自验（详见任务日志）。
- **门禁实测（基于导出副本 `aea075bf`）：**
  - `regress.ts`：**41 / 41** 通过（E1/E2/E3/E26 四个 `*-check` 通过；E16 规范语料 `2540` 条 `run 2511/2511`；E19 `tsc 0` 错误；E20 参考执行 `104 passed`；E23 / E24 健全性缺陷 `0 / 0`；E36/E37/E38/E39/E40/E41 全绿）；`--catalog` **309 / 309** 一致；
  - `fuzz.ts --n 3000 --seed 719674000`（已按 `store.ts` schema 建本批次 `docs/orchestrator/batches/B-20261127-wave1-tail-mines/fuzz_seeds.json` 登记，未改全局表）：变异体 `2070`（跳过 `930`），`191008` 步，不可达变多 `0`，健全性缺陷 **`0（内存）/ 0（类型）`**；
  - `impact_scan.ts`（默认与 `--allow-vnext` 两遍，对照 `merge-base = cafdf7d6`，可比 `5915` 个文件）：均仅新增拒绝 `1`（`H09`）、新增接受 `3`（`H14/stmt_1..3`）、其他变化 `0`、预测外变化 **`0`**（`library/`、`benchmarks/` 0 变化）；
  - `patch_census.py`：`S: 54 (+2)`（`ownership_checker.ts` 局部守卫与直入构造式域锁）、`R: 285 (-2)`（`call_sig.ts -1`、`check.ts -1`），其余 `F/T/W/K/G` 均 `0` 增减；
  - 撤回变异：**6 / 6 全部转红**（`M1a` `DOUBLE_DROP`、`M1b` 归零、`M2a` 归零、`M2b` 归零、`M3a` 正例误报 `E0345`、`M3b` 归零）；
  - 台账 `docs/ledger/compiler.md`：`D299`、`D304`、`D305`、`D306` 总览表更新为“待验收”，卡片状态轨迹末尾追加 `→ **已修，待独立验收**`。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261127-wave1-tail-mines.md`](../log/tasks/T-20261127-wave1-tail-mines.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** claude-acceptance，2026-11-27；验收对象 `c3989f57`；报告 [`2026-11-27_wave1_tail_mines_acceptance.md`](../tests/2026-11-27_wave1_tail_mines_acceptance.md)，留出探针 [`2026-11-27_wave1_tail_mines_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/)。
- **门禁（主控实测）：** `regress --full --with-cli` 41 / 41，`--catalog` 一致，`patch_census` `S +2` / `R -2`，`impact_scan` 预测外 0，fuzz 种子 `719674001` 健全性缺陷 0 / 0。
- **合格：** `D305` + `D299`（唯一入口 `resolveCalleeFnValue`）、`D306`（`discarded` 标志下传）五维探针与撤回变异全部符合，修法为根本解决；`D304` 运行期 `Runtime.copy` 候选 (a) 消除全族 `DOUBLE_DROP`。
- **退回原因（本单引入的健全性缺陷 1 个）：** `ownership_checker` 在守卫宿主 `var` 重赋值时清掉域锁，而覆写守卫根时又不检查派生绑定是否存活；经函数调用派生的副本（`val v = id(out)`）存活时 `out = …; drop a` 被放行，`jrt` 报 `[UAF]`（探针 `b09`、`b11`；基线报 `E0202`）。同根还导致 `b01` / `b05` 覆写守卫根后 KR 与读侧表提前注销。另：声称补齐的 `branch` / `coalesce` 域锁传播实测未生效（`a08`、`a12`）。
- **必改：** 见报告 §6（接上 `bind:` 令牌的根覆写冻结报 `E0202`，不得只靠“重赋值不清锁”收口；补 `b09` / `b05` 反例、`a06` 正例与撤回变异；处理 `a08` / `a12`）。

---

## 完成情况汇总（返工）

- **完成状态：** 🔎 自检通过，待独立验收
- **返工提交：**
  - `b0810ede`：在 `ownership_checker.ts` `frozenHit`/`frozenPlace` 接入 `parseArenaGuardBind(t)`（对局部 arena 守卫宿主 `var` 的非下标槽覆写、整变量 `mut` 出借与 `own`/`drop` 报 `E0202`，排除单元素下标 `m[0]` 与宿主自身），封闭 `b01`/`b05`/`b09`/`b11` 并保持 `a06`/`a10`/`E0325-P3` 放行；同步修正 `arenaDomainLocksOfExpr` 的 `branch`（改用 `armTailExpr` + `fallthrough`）与 `seq`（放开 `op === "??"`）两处递归；新增语料 `E0202-N105`（`b09` 形态）、`E0202-N106`（`b05` 形态）、`E0202-N107`（`a08` 形态）、`E0202-N108`（`a12` 形态）、`E0202-P29`（`a06` 正例，`mode: run`）。
  - `279d3547`：`arenaDomainLocksOfExpr` 的 `coalesce`/`seq`/`branch` 嵌套递归统一传 `allowSingleObjGet = false`，保持 `next/04 §4.2`（附录 F E-m1）单对象复制位（如 `opt ?? p.get()?`）不误挂域锁，E18（`jrt_tests`）与 E29（`AL/copy/coalesce_get_drop`）全绿。
- **返工复测（导出副本 `279d3547`）：**
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/run_probes.sh`：**25 / 25 全部符合预期**（`a06`/`a10` 放行且 `run pass`，`a08`/`a12`/`b01`/`b05`/`b09`/`b11` 全部报 `E0202`）；
  - `regress.ts`：**41 / 41 通过**（E16 2545 条 `run 2516/2516`，E18 `97 passed`，E19 `tsc 0`，E20 `104 passed`，E23/E24 健全性缺陷 `0 / 0`，E29 960 格 0 异常，E41 75 例分歧 0），`--catalog` **309 / 309 一致**；
  - 新种子 `fuzz --n 3000 --seed 719674002`（已追加登记至本批次 `fuzz_seeds.json`，未改全局表）：`2074` 变异体、`485553` 步、不可达变多 `0`、健全性缺陷 **`0（内存）/ 0（类型）`**；
  - `impact_scan.ts`（默认与 `--allow-vnext`，可比 `5915` 个文件）：预测外变化 **`0`**；`patch_census.py`：`S=54(+2)`、`R=285(-2)`，相对首轮零净增；
  - 撤回变异：返工新增 `M1c`（撤回 `frozenHit` `bind:` 分支，`E0202-N105`/`N106` 归零且 `N105` 跑出 `[UAF]`）与 `M1d`（撤回 `branch`/`??` 域锁，`E0202-N107`/`N108` 归零）均转红；
  - 台账 `docs/ledger/compiler.md` `D304` 状态轨迹末尾已追加返工修复记录。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261127-wave1-tail-mines.md`](../log/tasks/T-20261127-wave1-tail-mines.md)。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** claude-acceptance，2026-11-27；验收对象 `866f96fc`（返工实现 `b0810ede`、`279d3547`）；报告 [`2026-11-27_wave1_tail_mines_acceptance_rework.md`](../tests/2026-11-27_wave1_tail_mines_acceptance_rework.md)。
- **门禁（主控实测）：** `regress --full --with-cli` 41 / 41，`--catalog` 一致，`patch_census` `S +2` / `R -2`，`impact_scan` 预测外 0，fuzz 种子 `719674003` 健全性缺陷 0 / 0。
- **首轮缺陷闭环：** `bind:` 守卫宿主令牌已接入唯一冻结入口 `frozenHit`，派生副本存活时覆写守卫宿主一律 `E0202`；`b09` / `b11` 的 UAF 与 `b01` / `b05` 的 KR 提前释放全部封住；`branch` / `??` 域锁传播生效（`a08`、`a12`）。本轮另补 9 个探针（字段与整结构体宿主覆写、循环携带、下标写不误伤等），4 刀撤回变异全部按预期转红。
- **修法性质：** `D299`、`D304`、`D305`、`D306` 均为根本解决；台账四条已追加“已验收（根本）”。
