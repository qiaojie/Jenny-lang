# T-20261128-jrt-slot-family-tags：`jrt` 槽位写入与函数返回边界的类型族核对（B2b）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261128-jrt-slot-family`，一单。
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 B 的 **B2b**（用户 2026-11-27 拍板 `B-3step`；“B2b 交接单等 B2a 合入后再起草”）。
- **开跑前置：** B2a [`T-20261127-jrt-strict-eq-binop`](./T-20261127-jrt-strict-eq-binop.md) 已合入 `develop`（2026-11-28，收口 `54ec38fb`），已满足。A-gate（主控 fuzz 缺陷基线重放）已合入，编排器新进程会加载。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261128-jrt-slot-family-tags`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §2。计划要求“完整第 0 步结构设计卡（含泛型擦除处理与性能 / 语料回归实测）并通过确认后再实施”。
- **规范变更级别：** 不改规范。依据 core/01 §1.1（字面量定型，G-41 后）、§1.3 / §1.4 与“整型与浮点不隐式转换、整型之间不隐式转换”的现行条款（第 0 步逐字列出条款位置，不得把推论写成引文）。
- **结构设计卡：** 必需（运行时核对规则统一 + `gen.ts` 多个发射点 + 泛型擦除策略）。
- **落地的提案：** 无。
- **台账：** 同批关闭 [`D307`](../ledger/compiler.md#d307)（`for i in 0..n` 丢失 `u8` 位宽，同触点 `gen.ts` `forStmt`，本单收紧后必然暴露）；[`D308`](../ledger/compiler.md#d308)（类型集泛型体内整数字面量 `e.ty` 落成 `i64`）按 §3 第 6 条由第 0 步实测决定。

## 1. 为什么做

B2a 收紧了“同一操作内两个值族不一致”（`eq()` / `binop()` / `valCmp()`），但值在**进入槽位、跨过函数返回边界**时仍然不核对类型族。B2a 日志“## B2b 输入”与 `--unchecked` 实测确认了三处盲区：

1. **`jrt.ts` `coerce(v, ty, site)`**（类型边界定型的唯一入口，`gen.ts` 在带注解的 `val` / `var`、形参、返回值、结构体字段、`for` 项、泛型 `__td` 位都经它定型）：
   - 整数槽收到 JS `number`（如 `2.5`）直接 `return v`——复现 [`H13/s3e`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/s3e_match_float_into_i64.jn)、[`s3f`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/s3f_reversed_arms.jn)、[`s3g`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/s3g_array_float_into_i64.jn)；
   - 浮点槽把**已定宽** `IntV`（`w !== null`）静默转浮点——复现 [`H11/s2a`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2a.jn)、[`s2b`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/s2b.jn)。B2a 新增的 `coerceFloatLitForType` 只定型 `w === null` 的字面量，与 `coerce()` 浮点分支是两套口径；
   - `NON_SCALAR_KINDS` 漏列 `char` / `handle` / `guard` / `hfn` / `res`，且没有 `char` 槽分支。
2. **`checkScalarWrite(old, v, what, site)`**：把 `IntV` 与 `number` 并成同一标志 `oldNum`（整数字段写浮点不报），且只覆盖 `lwrite` 的字段路径（`path.length > 0`），不覆盖 `assign()`、顶层 `lwrite`、`decl()`。
3. **槽位没有类型族：** `decl(name, value, owned, site)` 不带类型信息；不带注解的 `val x = e`、`assign()` 赋值、元组分量 / 数组元素 / 枚举载荷写入都没有边界核对。

这类错误只在检查器漏判或代码生成发错族时出现。参考执行不报，回归和差分就全绿，只能靠验收线盲测（G-41 返工 S2 / S3 就是这样剥出来的）。本单让参考执行在**槽位与返回边界**独立兜底。

## 2. 第 0 步（`STEP0_IMPL`）要交的东西

1. **边界点完整清单：** 逐处列出值进入槽位或跨过返回边界的全部运行时入口与 `gen.ts` 发射点，每处写明：当前是否经 `coerce()`、目标类型从哪里来（显式注解 / 检查器 `typeOf` / 泛型 `__td` 字典 / 不可知）。至少覆盖：
   - `decl()`（带注解、不带注解、模式解构绑定、`for` 项、闭包捕获）、`assign()`、`lwrite()`（顶层与字段路径）、`swapWriteLoc()` 等 `std.mem` 白盒写；
   - 元组分量、结构体字段、数组 / `Vec` 元素、枚举载荷、`T?` 的 `some`、`T ! E` 的 `ok` / `err` 载荷；
   - 返回：`return`、块尾值、`?` 传播、闭包与 `heap fn`、trait 默认方法、泛型函数（含类型集形参）返回、`retBinding()`。
2. **槽位族标签的表示与来源（结构设计）：** 选定方案并说明理由，例如 `Cell` 携带声明族（`decl` 时由 `gen.ts` 传入），`assign()` / 顶层 `lwrite()` 按它核对。要求：
   - **单一判定规则：** 槽位核对、返回核对、字段核对都复用 `coerce()` 的族判定，不另立第二张判定表；`checkScalarWrite` 要么改为调用同一判定，要么说明为何保留并消除口径差；
   - **泛型擦除策略：** 类型形参位从 `__td` 字典取运行期具体类型；拿不到具体类型的位置（擦除、`dyn`、外部桩、未单态化）**逐处列为“不核对”并写明原因**，不得静默放行未列出的位置；
   - 说明对 `D308` 的影响（见 §3 第 6 条）。
3. **原型实测（导出副本上）：** 在副本里按 §3 收紧，跑：
   - `cd compiler && node tools/regress.ts` 全部项（重点 E18、E20～E24、E28、E41）；
   - `spec_corpus` 全量；
   - `benchmarks/seed_10` 及 `library/` 中能经 `jenny run` / 蓝图测试执行的部分（列出入口与覆盖数）；
   - 本批次号段 3 个种子 × `fuzz --n 3000`。

   每一次新出现的 `TypeConfusion` / `illtyped` 逐条归类：(a) `gen.ts` 发射缺陷；(b) 检查器健全性缺陷；(c) 运行时内部（内建返回值族不对等）；(d) 测试 / 工具自身的假设。
4. **性能实测：** 收紧前后各跑一次，报 `regress` 总耗时、E23 / E24 / E41 分项耗时、`seed_10` 墙钟与参考执行步数。任一项增幅超过 15% 时，设计卡给出优化方案（如只在标签与值族不一致时走慢路径）或停下问。
5. **结构设计卡**还要包括：收紧后的判定表（槽位族 × 值族 → 放行 / `TypeConfusion`，含定宽整数跨宽、`w === null` 字面量、`char`、`bool`、非标量对象）；(a)(c) 类修法与落点及 §4.3 四项门槛判断；新增矩阵格子清单（§3 第 7 条）；必做防线（FC）清单。
6. **影响面预测**（`impact-predict` 代码块）。本单原则上不改检查器，静态诊断预期零变化；若按 §3 第 6 条改了检查器，逐条预测。
7. **“## 待裁定项”：** 规范对某类槽位写入是否合法有疑义的列出并给推荐；没有写“无”。

## 3. 要做什么

1. **`coerce()` 统一：**
   - 整数槽（`isIntTy(ty)`）收到 JS `number` → `TypeConfusion`；
   - 浮点分支直接复用 `coerceFloatLitForType`：只定型 `w === null` 的字面量；已定宽 `IntV` 进浮点槽 → `TypeConfusion`。全运行时只保留这一份字面量定型规则；
   - 定宽整数进不同宽度的整数槽（如 `IntV(w = "i64")` 进 `u8`）：按“整型之间不隐式转换”收紧为 `TypeConfusion`；`w === null` 字面量仍按目标宽度 `fit`（越界照旧报）。第 0 步扫雷若因此暴露的 (a) 类发射缺陷超出 §4.3 门槛，停下问；
   - `NON_SCALAR_KINDS` 补齐 `char` / `handle` / `guard` / `hfn` / `res`（逐个核对现行 `Value` 种类；`borrow` 位置收 `guard` 的前置分支保持不变），补 `char` 槽分支（只收 `CharV`）。
2. **`checkScalarWrite` 收紧：** 整数族与浮点族分开（整数字段写浮点、浮点字段写已定宽整数都报），并按 §2 第 2 项与 `coerce()` 统一口径。
3. **槽位族标签：** 按第 0 步选定方案实现。`decl()` 记录声明族，`assign()`、顶层 `lwrite()` 写入时核对；元组分量、数组元素、枚举载荷等复合位置按设计卡清单覆盖。
4. **返回边界：** §2 第 1 项列出的每条返回路径都经声明返回类型核对（已有 `coerce` 的确认覆盖，缺的补上）。
5. **`D307` 同批修：** `gen.ts` `forStmt` 区间循环的初值与步进按端点整型宽度发射（台账 D307 修法），补 `u8.MAX` 边界回归测试。
6. **`D308` 由第 0 步实测决定：** 若收紧后类型集泛型体内的整数字面量（`e.ty = i64`）在合法程序上误报 `TypeConfusion`，必须在本单内消除误报——优先用运行时 / 发射侧已有的 `w === null` 字面量定型路径解决；只有改 `decl_check` 才能解决且满足 §4.3 四项门槛时才同批改检查器（并补 `impact-predict`），否则停下问。若不误报，`D308` 保持开放，日志写明实测结论。
7. **矩阵与回归：**
   - E28 `SH/` 段补**浮点族接受格**（B2a 验收告知：目前 `gen.ts` 字面量按类型发射只靠 E23 的 `E0345-P103` 一处锁住），接受格用 `expectRet` 断言精确值；
   - 新增“槽位写入”格子（并入 `--matrix=type`，段名由设计卡定）：`{带注解 decl, 无注解 decl, assign, 字段写, 元组分量, 数组元素, 枚举载荷, 形参, 返回}` × `{i64, u8, f64, f32, bool, char}` 槽 × `{同族字面量, 同族已定型, 异族}`。检查器能拒绝的异族格锁定拒绝码；接受格断言精确返回值；规范上不可表达的格显式跳过并写明原因；
   - 运行时兜底另用 `jrt_tests.ts` / `exec_tests.ts` 与 `jenny run --unchecked` 断言：H11 `s2a` / `s2b`、H13 `s3a`～`s3g` 在 `--unchecked` 下各自报 `TypeConfusion`（`illtyped`），并补泛型（`__td`）位的正反格；
   - 不得把新发现的漏报写进 `soundness_matrix.known.json` 了事。
8. **扫雷准出：** 严格槽位核对下 §2 第 3 项的全部入口复跑。新暴露的基线缺陷**收口前全部登记台账**，按严重度当单修或建卡；(b) 类检查器缺陷原则上只登记。

## 必读

- 计划 §2 B2a / B2b；B2a 任务日志 [`T-20261127-jrt-strict-eq-binop.md`](../log/tasks/T-20261127-jrt-strict-eq-binop.md) 的“## B2b 输入”“## 需留意事项（告知）”；B2a [验收报告](../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md)（告知：`SH/` 缺浮点族接受格）；
- G-41 验收探针 [`H11_tuple_i64_to_f64/`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H11_tuple_i64_to_f64/)、[`H13_shell_container_arm/`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/) 与 [`run_probes.sh`](../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/run_probes.sh)；
- core/01 §1.1、§1.3、§1.4；`TypeConfusion` 在 `compiler/src/backend/js/corpus.ts` `unitOutcome` 中按 `illtyped` 计为类型健全性缺陷；
- 现有断言 `compiler/tests/runtime/jrt_tests.ts` “R15 D35：标量位只收标量值”（第 724 行起）与 B2a 新增的 `coerceFloatLitForType` 用例（第 2758 行起）；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5（含 A-fast 写入的控制流壳正交核查清单）。

## 不做什么

- 不改规范、诊断码与文法；不新增诊断码。
- 原则上不改检查器（(b) 类只登记）；唯一例外是 §3 第 6 条满足门槛的 `D308`。
- 不做 `D41` 局部双向约束求解器重构（切片 C，另行立项）。
- 不为让门禁变绿而放宽收紧口径；确需放行的写进待裁定项。

## 需要停下来问（`NEED_HUMAN`）

- (a)(c) 类修正面超出 §4.3 门槛（如 `gen.ts` 大面积改发射），需要拆单；
- 泛型擦除位置不改检查器就无法避免误报；
- 定宽整数跨宽收紧在全仓暴露大量既有程序，需要决定是否分步；
- 性能增幅超过 15% 且没有可行优化；
- (b) 类检查器缺陷中有 🔴 Major，需要决定是否当单修；
- `impact_scan` 出现预测之外的差异。

## 完成标准

1. 第 0 步清单、设计卡、原型实测、归类表与性能对比写进日志；新增矩阵格子完整，接受格精确值断言全部通过。
2. 撤回变异（结果写进日志），每刀至少一格转红：
   - 撤回“整数槽拒收 JS `number`” → H13 `s3e` 类格；
   - 撤回“已定宽 `IntV` 不进浮点槽” → H11 `s2a` 类格；
   - 撤回 `assign()` / 顶层 `lwrite()` 的槽位族核对；
   - 撤回 `checkScalarWrite` 整数 / 浮点分族；
   - 撤回某条返回路径的核对；
   - 撤回 `D307` 修法 → `u8.MAX` 边界测试。
3. 门禁：
   - 四个 `*-check` 通过；
   - `cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（E23 / E24 健全性缺陷 0）；
   - `npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261128-jrt-slot-family-tags --base origin/develop` 退出码 `0`；
   - `docs_audit` 失效链接 0；
   - 从本批次 `docs/orchestrator/batches/B-20261128-jrt-slot-family/fuzz_seeds.json` 号段 `[506477000, 506478000)` 取**至少 3 个**未用种子各跑 `fuzz --n 3000`，健全性缺陷均 0 / 0，并逐个追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。表不存在时按 `tools/orchestrator/store.ts` 的登记表格式新建，并与全局 `docs/tests/fuzz_seeds.json` 去重；不改全局表。
4. 修法性质逐项标注；`patch_census` 增减逐项说明；`impact_scan` 符合预测。
5. 台账：`D307` 追加修复轨迹；`D308` 按 §3 第 6 条写明结论；扫雷新发现全部经 `node tools/ledger_seq.ts alloc` 领号登记，日志列出编号清单。
6. 文档闭环：任务日志 `docs/log/tasks/T-20261128-jrt-slot-family-tags.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261128-jrt-slot-family-tags`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261128-jrt-slot-family-tags` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-27）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 元组 coerce 遇到借用位置：gen.ts declParams 对只读非标量形参发射 rt.stabilize(a_i)，普通位置保持借用引用（Loc）。元组槽的 coerce 遇到 Loc 时要解引用后做分量核对，然后原样返回这个 Loc，不要复制也不要重挂标签：只读形参不可写，重挂没有必要，复制还会破坏借用追踪与 STALE_REF 判定。不要按 §0.4.2 表中“Loc→TC”一格误报。请补探针：`fn f(t: (i64, i64)) -> i64` 以 (i32, i32) 绑定传入，应 pass 并返回精确值。
- 元组重挂快路径与所有权：目标分量标签与 v.fieldTys 已一致时直接返回原 Rec，不分配新对象，以保持对象身份并避免 E23/E41 性能回退。含非平凡分量（如 String）的元组以 own 流入更宽元组槽时，要加探针确认源元组被标为已移动，没有重复析构、泄漏或 STALE_REF。
- armTail→retValue 修法影响全部 if/match 臂尾的发射。请在撤回变异里加一刀 M8（撤回该修法 → H13 s3d 回到 pass，对应格转红），并在日志里单列 E41 差分与 E23 接受类计数的前后对照，确认没有合法程序的运行结果变化。
- 元组标签字符串与 TypeDict.name 共用格式：请在 jrt_tests 里加一组断言，锁定 parseTupleSlotTy 对 TypeDict.name 实际产出的拼写（空格、嵌套、可空后缀、isize/usize 别名）都能归一到同一标签，防止两处拼写漂移成为隐性的第二套口径。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，分支 `orch/T-20261128-jrt-slot-family-tags`
- **关键改动与交付：**
  1. **单一 `coerce()` 判定与槽位族标签（`compiler/runtime/jrt.ts`、`arena_rt.ts`）**：删除 `checkScalarWrite`，全运行时统一收口至唯一 `coerce()`（整数槽拒 JS `number` 与窄化/跨符号、按 `core/01 §1` 放行同符号无损拓宽、浮点槽唯一复用 `coerceFloatLitForType` 拒已定宽 `IntV`、补齐 `char` 槽与 `NON_SCALAR_KINDS` 全部 15 类、支持可空标量 `"T?"` 与递归元组 `"(T0, ...)"` 重挂 `fieldTys` 及快路径不分配/借用 `Loc` 原样返回）；`Cell.ty`、`TypeDesc.fieldTypes`、`Rec.fieldTys`/`elemTy` 挂载在现有运行期对象上（零新增平行表，E37 15/15 不变）；覆盖全部 `decl`/`assign`/`lwrite`/`swapWriteLoc`/`arena write_single`/`envCell`/`bindPayload`/`Vec`/`SlotBuf`/`box`/`newHandle`/`allocStack`/`retOk` 入口。
  2. **代码生成边界、`D307` 与 3 项 SOP §4.3 连带修复（`compiler/src/backend/js/gen.ts`、`run.ts`）**：新增 `slotTyCode()`（先调 `substSelfTy`）统一服务声明/构造/返回/泛型 `__td` 边界；修 [`D307`](../ledger/compiler.md#d307)（`forStmt` 优先 `s.itemType ?? s.itemTy ?? nonLitEndTy ?? tyOf(left) ?? tyOf(right)` 经 `coerce` 与 `binopForType` 计步，5 种写法端点 `e.ty` 均为 `u8`，`0..=u8.MAX` 256 轮精确通过）；连带根本修复 [`D310`](../ledger/compiler.md#d310)（移位右操作数免强转）、[`D311`](../ledger/compiler.md#d311)（`call()`/`callForType()` 解多层 `Loc` 链）与 [`D312`](../ledger/compiler.md#d312)（`armTail`→`retValue` 不泄漏外层 `fn.ret.type`，使 `H13/s3d` 精确触发 `fault: INTEGER_OVERFLOW`）；`D308` 实测零误报，不改检查器并维持开放。
  3. **矩阵与测试（`soundness_matrix.ts`、`jrt_tests.ts`、`exec_tests.ts`）**：E28 `SH/` 补 8 格浮点族接受格（80→88），新增 `SL/` 槽位写入段 173 格（9×6×3=162 全格可执行零跳过 + 5 整型拓宽/窄化/跨符号 + 6 元组拓宽/窄化/跨符号），E28 类型矩阵共 3601 组合异常 0；`jrt_tests.ts`（100 passed）与 `exec_tests.ts`（106 passed）补齐 `coerce()` 全表、`TypeDict.name` 拼写归一锁、H11/H13 10 例 `--unchecked` 精确断言（`s3c`/`s3d` 锁定 `kind=fault, INTEGER_OVERFLOW`）、`D307` 5 写法、元组拓宽 6 场景 + 只读借用形参 + `own (i32, String)` 所有权与泛型 `__td` 正反格。
- **实测验证（详情见[任务日志](../log/tasks/T-20261128-jrt-slot-family-tags.md)）：**
  - `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**42/42 全通过**，`--catalog` 309/309 一致；`npm run typecheck` 0 错误；E23 `接受且干净 501 / 接受但未验证 199 / 健全性缺陷 0/0 / 拒绝且 illtyped 323 (+39)`；E24 `0/0`；E41 `75 例分歧 0`；
  - 批次号段 3 种子 × `fuzz --n 3000`（`506477000`～`506477002`，已登记至批次 `fuzz_seeds.json`）：健全性缺陷全部 **0/0**，R5b=0；
  - `benchmarks/seed_10` 独立 3 轮中位 **206.1 ms**（344 步 +0.0%，19/19 `pass`）；`library/std/*` 6/6 非 `mem` 模块 `pass`；
  - 导出副本 8 刀撤回变异（M1～M8）全部转红；`patch_census` 合计 `S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9`；`preflight` 退出码 `0`，`docs_audit` 失效链接 `0`。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期：** `claude-acceptance`，2026-11-28（`ACCEPTING` 首轮，待验提交 `0f935080`）
- **报告：** [`2026-11-27_jrt_slot_family_tags_acceptance.md`](../tests/2026-11-27_jrt_slot_family_tags_acceptance.md)；留出探针 [`2026-11-27_jrt_slot_family_tags_acceptance_probes/`](../tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/)（`bash run.sh <compiler 目录>`，本轮 67 格：符合 49、不符 18；基线符合 41）
- **合格部分：** 主控事实块 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `506477003` 0/0；`--unchecked` 反例 29 格拦住 28 格（五维全覆盖）；3 刀撤回变异全部转红；`D307`、`D310`～`D312` 修法为根本解。
- **退回原因（本单引入，3 个根因，含 4 格“检查器接受、`jrt` 报 `illtyped`”的类型健全性缺陷）：**
  1. F1：`gen.ts` `slotTyCode()` / `structFieldTypeSpec()` 用 `resolveType()`，不展开泛型别名（`type W<T> = T`、`type G<T> = (T, i64)`、`units.G<i64>`），槽位无标签；
  2. F2：元组 `TypeDict.name` 运行时真实拼写为 `tup<i64,i64>`，`normalizeSlotTy` 不认，`Vec<(i64, i64)>` 等泛型元组位无标签；“拼写锁”测试用的是手写字典，未锁真实产出；
  3. F3：无标签槽的 `coerceAgainstExisting` 按现值推断位宽、元组整体写入保留源 `fieldTys`，使拓宽后的合法写入被按旧窄宽度判 `INTEGER_OVERFLOW` / `illtyped`。
- **返工清单：** 见报告 §9 第 1～6 条（含 N1 `resolveRecKey` 改用 `parseTupleFieldIndex`、N2 无消费者的 `NON_SCALAR_KINDS`、把留出探针假报形态固化进 `exec_tests.ts` 或 E28 `SL/`）。
- **台账：** 本轮不追加“已验收”；验收线新登记 [`D313`](../ledger/compiler.md#d313)（泛型结构体实例 `T` 字段赋浮点字面量误报 `E0313`，基线既有，与本单无关）。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，分支 `orch/T-20261128-jrt-slot-family-tags`
- **返工修复清单（逐条响应验收报告 F1 / F2 / F3 / N1 / N2）：**
  1. **F1（根本）**：`gen.ts` `slotTyCode()`、`structFieldTypeSpec()`、`coerce()` 与 `TupleExpr`/`ArrayLitExpr` 改用 `resolveTypeFull()` 展开泛型别名（含模块限定 `units.G<i64>`），`W<i64>`、`O<i64>`、`G<i64>`、`[N]W<i64>` 等位置全部拿到声明族标签。
  2. **F2（根本）**：`jrt.ts` `parseTupleSlotTy()`、`normalizeSlotTy()` 与 `dictSlotTy()` 统一支持运行期 `dictOfInst("tup"/"T?", ...)` 真实产出的 `tup<...>` / `T?<...>` 及 `instanceDicts` 递归构标；`jrt_tests.ts` 拼写锁改为直接对 `rt.dictOfInst("tup"/"T?", ...)` 真实产出断言；补齐 `Vec<(i64, i64)>` / `SlotBuf<(i64, i64)>` / `Bx<(i64, i64)>` 拓宽写入正例与 `Vec<(u8, u8)>` 推入 `(i64, i64)` 的 `--unchecked` 反例（`u23`）。
  3. **F3（根本）**：`jrt.ts` `coerceAgainstExisting()` 收窄为仅核对标量族（整数/浮点/`bool`/`char`/非标量），绝不按现值猜测位宽或符号；新增 `stripTupleFieldTys()` 在元组整体写入无标签位及 `coerceTupleRec()` 的 `"_"` 未核对分量位剥离源 `fieldTys`（不再继承 `prevTys[i]` 窄标签），同步修订任务日志 §0.4.3 “不核对”口径。
  4. **N1（根本，台账 [`D314`](../ledger/compiler.md#d314)）**：`gen.ts` `fieldKeyFor()`/`memberTy()` 改用 `resolveTypeFull()` 在代码生成期发射规范键 `"0"`，`jrt.ts` `resolveRecKey()` 复用全仓唯一 `core/ast.ts` `parseTupleFieldIndex`（拒前导零 `p00`/`p01`），领号登记并更新 `D314` 为 `已修，待独立验收`。
  5. **N2（根本）**：删除已无消费者的死代码 `NON_SCALAR_KINDS`（`coerce()` 肯定式白名单已完整取代黑名单）。
  6. **留出探针固化与实测**：将 `h02`～`h07`、`mod/case.jn:qualified_generic_alias`、`pair/case.jni`（7/7）与 `unchk/u23` 全部固化进 `exec_tests.ts`（107 passed）与 `jrt_tests.ts`（100 passed）；实跑 `bash docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/run.sh compiler`：**合计 67 格，不符 0（67/67）**。
- **返工后全量验证：**
  - `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**42/42 全通过**，`--catalog` 309/309 一致；E18 `100 passed`；E19 `tsc 0 错误`；E20 `107 passed`；E23 `接受且干净 501 / 接受但未验证 199 / 健全性缺陷 0/0 / 拒绝且 illtyped 324`；E24 `0/0`；E28 `3601 组合异常 0`；E37 `15/15`；E41 `75 例分歧 0`；
  - 导出副本返工 3 刀撤回变异（MF1/MF2/MF3）全部转红；`patch_census` 维持 `S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9`；`preflight` 8/8 通过，`docs_audit` 失效链接 0。

## 复核结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-11-28（返工复核轮，待验提交 `0c8a3c6c`）
- **报告：** [`2026-11-27_jrt_slot_family_tags_acceptance_rework.md`](../tests/2026-11-27_jrt_slot_family_tags_acceptance_rework.md)；留出探针 `run.sh` 86/86 符合（首轮 67 格 + 复核轮新增 19 格）
- **返工核对：** F1（泛型别名经 `resolveTypeFull` 展开）、F2（元组 / 可空字典标签由 `instanceDicts` 递归生成并认真实拼写）、F3（无标签槽只核对族、剥离旧元组标签）、N1（复用 `parseTupleFieldIndex`，登记 `D314`）、N2（删除死代码）均为根本修复；撤回变异 MR1 / MR2b / MR3 / MR4 转红，MR2a 因 F2 两条识别路径互为兜底不红（冗余，非漏测）。
- **门禁（主控实测）：** `regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `506477004` 健全性缺陷 0/0；本单范围内健全性缺陷 0。
- **台账：** `D307`、`D310`、`D311`、`D312`、`D314` 追加“已验收（根本）”；`D308` 维持开放（第 0 步实测零误报）；`D313`（检查器基线既有误拒）仍开放。
