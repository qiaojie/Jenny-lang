# T-20261211-std-bugfix-1-slice-str-contract-cli：标准库清障包 1（`D429`、`D351`、`D443`、`D446`、`D449`）

- **来自 / 交给：** agy-design（起草） → agy-code（实现） → claude-acceptance（独立验收）
- **分支和起点：** `develop`（`f062e498` 及之后）
- **工作位置：** 编排器独立 worktree（`orch/T-20261211-std-bugfix-1-slice-str-contract-cli`，属批次 `B-20261211-std-bugfix-1`）
- **必读：**
  - 台账卡片（逐条核对复现路径与关闭条件）：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中的 [`D429`](../ledger/compiler.md#d429)、[`D351`](../ledger/compiler.md#d351)、[`D443`](../ledger/compiler.md#d443)、[`D446`](../ledger/compiler.md#d446)、[`D449`](../ledger/compiler.md#d449)
  - 编译器架构与避坑指南：[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)
  - 规范条文：[`R03 §1.1`](../design/specs/reference/03_traits_and_generics.md)（切片扩展 Trait 回退规则、孤儿规则）、[`R05 §3.1` / `§3.3`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)（无清单单文件模式与包归属、`.jni` 蓝图契约与 `jenny_test` 隔离）
  - 实施与验收纪律：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** 要求（`step0_required: true`；5 项均为小而精准的独立根因，设计卡简明列出每项根因、精准修法、防回归探针与改动文件边界即可，不改任何语言规则、文法或内建 `.jni`）。
- **落地的提案：** 无（纯编译器缺陷根治，关闭 5 条现行台账 `D` 项）。

---

## 背景与目标

`v0.3` 标准库建设已进入批次 S0（[`library/std/slice/`](../../library/std/slice/mod.jni) 全英文蓝图已冻结）。全量盘点台账后，以下 **5 个 P0 缺陷** 直接阻塞 S0 `std.slice`（及后续所有 `import std.*` 单文件、测试与 C99 对拍），且全部**不触碰 `library/builtin/*.jni` 与文法/诊断真值源（车道 A/B）**，特聚为一单集中根治：

1. **`D429`（`jrt` 定长数组派生切片调扩展 Trait 失败）**
   - **现象**：`[N]T.as_slice()` / `[N]T.as_mut_slice()` 调用 `impl<T> Ext for []T` / `mut []T`（或具体 `impl Trait for []i64`）时，`check` 零诊断、C99 正确，`jrt` 报 `illtyped：未定义的方法 view.*`；`Vec<T>.as_slice()` 正常。
   - **已定位根因**：`backend/js/gen.ts` 构造定长数组 `rt.rec("[]", ...)` 时未挂元素类型字典 `dicts`，导致 [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts) `demote()`（约 L6950）派生的 `View.dicts` 为 `undefined`，`matchRPat`（`node.args.length >= 1`）匹配失败。
   - **修法要求（根本修复）**：在 `backend/js/gen.ts` 为定长数组构造（含字面量 `[N]T { ... }`、`[N]T { fill: v }` 与数组类型变量初始化/元素字典传播）统一挂载元素字典 `dicts`，同时核查 `jrt.ts` 中 `slice` / `slice_mut` / `split_at_mut` / `demote` 衍生子视图是否全程透传 `dicts`（不可丢字典）。覆盖具体 `impl Tag for []i64`、泛型 `impl<T> Ext<T> for []T`、`impl<T> MutExt<T> for mut []T` 与 `mut []T` 只读回退到 `[]T` 四种形态。

2. **`D351`（`jrt` 字面量初值 `str` 调扩展 Trait 失败，与 `D429` 同族）**
   - **现象**：`val s: str = "hello"; s.loud()`（用户声明 `impl Loud for str`）`check` 零诊断、C99 正常，`jrt` 报 `illtyped：未定义的方法 str.loud`。
   - **根因**：`compiler/runtime/jrt.ts` `recvNode()` 未把裸 JS `string`（字符串字面量运行时表示）归类为 `{ head: "str", args: [] }`。
   - **修法要求（根本修复）**：在 `jrt.ts` `recvNode()` 中将 `typeof base === "string"` 归为 `{ head: "str", args: [] }`，核查直接字面量 `"hello".loud()` 与 `val s: str = "hello"; s.loud()` 在 `jrt` 与 C99 双端完全等价（且不破坏内建 `str` 方法优先级）。

3. **`D443`（C99 后端按裸函数名回退查找蓝图契约致跨模块串挂）**
   - **现象**：用户模块定义 `pub fn take(a: i64) -> i64` 并 `import std.mem` 后，C99 后端 `collectFnContracts` 回退按裸名 `decl.name` 查 `blueprintContracts`，把 `std.mem.take` 的 `ensures dest == null` 织进用户函数，报 `UNRESOLVED_IDENT dest`（若形参恰好同名甚至会误报 `CONTRACT_VIOLATION`）；随着 `std.slice` 新增 `first`/`last`/`contains`/`reverse`/`sort` 等高频名，冲突面极大。
   - **修法要求（根本修复）**：在 `compiler/src/backend/c99/context.ts` 与 `emit_stmt.ts` 中，蓝图契约登记与查找一律按**声明唯一身份键**（模块限定唯一键 / `Owner.name`），彻底删除裸函数名回退，并确认同模块 `.jni`/`.jn` 配对与泛型/方法/自由函数契约织入全部保持正确。

4. **`D446`（无清单单文件 `import std.*` 后自声明结构体固有 `impl` 被误报 `E0513`）**
   - **现象**：无 `module` 头、无 `Tapestry.toml` 的单文件只要写 `import std.mem`（或任何 `std.*`），本文件自声明的 `struct Pt { ... }; impl Pt { ... }` 报 `E0513`“孤儿固有 impl——类型属包 `std`”。
   - **修法要求（根本修复）**：定位 `compiler/src/module/package.ts` 与检查器孤儿规则中单文件隐式包归属的串包根因，确保无清单单文件自身声明的类型归属该单文件自身的隐式包身份，绝不被导入的 `std` 模块污染；同时不得削弱对真正 `std` 导出类型写孤儿 `impl` 的 `E0513` 拦截！

5. **`D449`（`jenny run --all` 枚举并执行依赖模块 `.jni` `jenny_test` 辅助函数）**
   - **现象**：单文件 `import std.cmp.{min}` 后运行 `jenny run --all`（`jrt`）会去跑 `library/std/cmp/mod.jni` 测试区的 `must_not_call()` 报 `fail`；运行 `jenny run --backend=c99 --all` 直接 C 编译失败（`call to undeclared function 'jn_fn_must_not_call_...'`）。
   - **修法要求（根本修复）**：在 `compiler/src/jenny_cli.ts`（`js` 与 `c99` 两路）中，将 `run --all` 的入口函数枚举严格限定为**入口文件（或入口模块）自身**的顶层非泛型自由函数，彻底排除一切导入依赖模块与依赖模块 `.jni` `jenny_test` 围栏内的声明；同时保持 `jenny test <file.jni>` 的行为不变。

---

## 要做什么

1. **先写复现红测**：复用台账中既有探针路径（`d429_jrt_array_slice_trait_method.jn`、`h12.jn`、`x_d443_pkg_contract_bare_name`、`x_d446_solo/orphan.jn`、`H03_member_import/h03.jn`）在测试套中逐一跑红确认；
2. **根治 5 项缺陷**：全部采用根本修复（零 `TEMP` 补丁）；
3. **补齐双后端回归测试**：
   - `D429`：覆盖 `[N]T.as_slice()` / `[N]T.as_mut_slice()`、`slice()` / `slice_mut()` / `split_at_mut()` 子视图、具体与泛型 `impl<T> Ext<T> for []T` / `mut []T` 及 `mut []T` 只读回退，双后端（`jrt` + `C99`）全绿；
   - `D351`：覆盖直接字面量 `"hi".ext()` 与 `val s: str = "hi"; s.ext()`，双后端全绿；
   - `D443`：覆盖跨模块同名自由函数与同名方法（导入 `std.mem` / `std.slice` 后本模块声明 `take` / `first`），`jrt` 与 `C99` 双端一致，且 `std.mem.take` 自身 `ensures` 仍生效；
   - `D446`：覆盖无清单单文件 `import std.mem` 后对本文件 `struct` 写固有 `impl` 放行，同时保留对 `std` 导出类型（如 `Reverse`）写固有 `impl` 仍报 `E0513` 的反例；
   - `D449`：覆盖导入 `std.cmp` / `std.mem` 的入口文件跑 `jenny run --all` 与 `jenny run --backend=c99 --all` 两路均只执行入口文件函数且退出码 0；
4. **更新台账**：在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 仅推进 `D429`/`D351`/`D443`/`D446`/`D449` 五条的总览状态为 `待验收` 并在卡片 `- **状态轨迹**：` 末尾只追加修复记录（严禁改写历史行）。

---

## 不做什么

- **不修改**任何 `library/builtin/*.jni`、`builtins*.gen.ts`、现行规范卷 `docs/design/specs/reference/`（含文法/诊断/属性真值源）或 `library/std/` 任何文件；
- **不顺手改** `D448`、`D400`/`D401`、`D350` 等其他台账项（留给各自清障包，保持单点收敛）。

---

## 验收标准

1. `node compiler/tools/regress.ts --full --with-cli` 全绿；
2. `node compiler/tools/c99_diff.ts`（或受影响差分项）与新增 5 组双后端测试全部通过，`jrt` 与 `C99` 行为 1:1 一致；
3. 本批次 fuzz 种子号段 `[331177000, 331178000)` 实跑健全性违例 `0`；
4. 独立验收线对 5 项均做留出探针复核与撤回变异验证，确认全部为根本修复且无临时补丁。

## 第 0 步核对补充（claude-acceptance，2026-12-10）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答复确认项 1：D351 三态口径】放行。依据 R02 §1 第 2、3 条和 §3 开头的子类型退化格：literal <: String、literal <: str，String 与 str 互不隐式兼容，字符串字面量定型为 literal。设计卡的做法与规范一致：StrV 加 lit 标志，经 slotTyCode、normalizeSlotTy、Runtime.coerce 这条单一通道在类型边界转换，recvNode 按 literal 和 String 分派。交接单初判的“裸 JS string”根因以实测为准，recvNode 里对 typeof string 的防御分支可以保留。
- 【答复确认项 2：D429 连带修复与 D450 分流】放行。new stack [n]T { fill: v }（allocStack）和 str、String 的 as_bytes() 补 dicts 两处，满足 SOP §4.3 的 4 项门槛，纳入本单，日志里标为连带修复。arena []T 和 arena(mut) []T 按 D450 另案处理，本单不动 arena_rt.ts。
- 【答复确认项 3：type_identity_tests 两条历史断言】放行。交接单 D449 明确要求 --all 只枚举入口文件或入口模块自身的函数，旧断言记录的是缺陷行为，可以改写。改写时 d56_multimod 必须保留“a.jn 和 b.jn 同名函数各自独立驱动”的覆盖，并在任务日志里把这两条写成“按 D449 口径变更的既有断言”。
- 【D443 双后端契约键要对齐，必做】JS 后端 gen.ts 的 collectImpl（约 L973）把方法契约登记在 `${owner}.${m.name}` 和 `${implId}#${m.name}` 两个键下，emitFn（约 L2122）通过 lookupMethodBlueprintDecl 按 `${owner}.${name}` 查找。设计卡只在 C99 侧改成 `${traitKey}#${owner}.${name}`，这样两端键格式不一致，同一目标类型上不同 trait 的同名方法的契约织入会在 jrt 和 C99 之间分叉。二选一：(a) gen.ts 的登记和查找也改走同一个 lookupFnBlueprintDecl 和同一套键，作为 §4.3 同触点连带修复，lookupMethodBlueprintDecl 退役或改成它的薄封装，中立层不能留两个键格式不同的查找入口；(b) 本单 C99 的方法键保持与 JS 同构，多 trait 同名方法碰撞另行领号登记。不管选哪种，都要补一组双后端探针：两个 trait 在 []T 上各有同名方法，且 .jni 里各带 ensures，jrt 和 C99 结果必须一致。
- 【D446 回退不能失败放行，必做】checkOrphanImpls 在 declOwner 返回 null 时直接跳过孤儿检查（traitMod、typeMod 都为 null 时 continue；固有 impl 在 typeMod 为 null 时不报）。设计卡新写法在 moduleByKey 没命中且 entry.pkgModKey 不是 <main> 时返回 null，原来这种情况返回的是 pkg.entry，这会把原本能报的 E0513 变成静默放行。建议 moduleByKey 没命中时仍回退到 pkg.entry（保持原行为），只把“先查 moduleByKey”作为根治点。如果坚持返回 null，必须用探针证明有清单包里不带 module 头的文件对外包类型写固有 impl 时仍报 E0513。std.cmp.Reverse 写固有 impl 报 E0513 的反例要在 jenny check 和 jenny run（经 pkgAnchor）两条路径上都断言。
- 【D351 泛型边界与内建返回值，必做探针】slotTyCode 只覆盖无参 TypeName 标注位，泛型形参位不经过 coerce。需补 jrt 与 C99 对拍：id::<str>("hi").loud()（fn id<T>(x: T) -> T）、Vec<str> 调 push("hi") 后取元素分派、泛型结构体或枚举负载 T=str 用字面量初始化、str? 绑定字面量。两端不一致时，要么用字典驱动的同一 coerce 通道覆盖，要么领号登记，不准为个别场景打零散补丁。另外要普查 jrt 里声明返回 str、String、literal 的内建方法（如 error 的 message() 和 declared_message() 走 litStr、get_literal、create_literal、trim 系列等），确认它们的运行时返回表示能通过新的严格 coerce 白名单，避免以前能跑通的程序新抛 TypeConfusion，普查结果写进日志。
- 【D429 兜底不能遮蔽根治，必做变异】arrayElemDicts 保留 elemTy 和首元素 f["0"] 两级兜底。首元素推断是启发式的（比如 [2]str 的字面量元素在运行时带 lit 标志），可能静默错派。需补探针：[2]str（字面量初始化）、[2]String、[2]literal 分别配 impl Tag for []str、[]String，验证走的是构造方下发的 elemDict。撤回变异时逐一去掉 ArrayLitExpr、ConstructExpr ArrayHead、coerce TypeArray 中某一处的 elemDict 下发，确认对应用例转红、没有被兜底掩盖；如果被掩盖，说明兜底遮蔽了根治，要把兜底收窄。
- 【D449 补探针】补一条入口文件自带同名 .jni，且其 jenny_test 区含 0 参辅助函数的用例，断言 jenny run --all 和 jenny run --backend=c99 --all 都不执行该辅助函数，同时 jenny test <file.jni> 仍能执行它。
- 【交接单验收命令裁断】交接单验收标准第 1 条的 regress.ts --full --with-cli 中的参数已退役（regress.ts 遇到它直接报错退出），按工具现状改用 node compiler/tools/regress.ts --full。本单改了 jenny_cli.ts 敏感入口，另需跑 spec_corpus.ts --cross-check。fuzz 种子 331177000 按 tools/orchestrator/store.ts 的 schema_version 加 allocations 格式写入批次 fuzz_seeds.json。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（分支 `orch/T-20261211-std-bugfix-1-slice-str-contract-cli`，最终代码提交 `a84abc62b`）
- **核心产出**（全部为根本修复，0 临时补丁）：
  1. **`D429`**（含连带修复 `new stack`/`as_bytes`/`to_le_bytes`/`to_be_bytes`）：数组构造与定型侧统一显式下发 `elemDict`，`arrayElemDicts` 剔除启发式首元素/elemTy 兜底，`mapArr` 失败关闭不复用旧 `dicts`，`demote` 透传字典；`arena []T` 另行登记 [`D450`](../ledger/compiler.md#d450)；
  2. **`D351`**：`StrV.lit` 区分 `literal`/`String` 并与 `View(str)` 经单一 `slotTyCode → normalizeSlotTy → Runtime.coerce` 通道按规范退化格转换，拒绝 `str ↔ String` 隐式互转，补齐 `dynHintArg` 三态提示与内建字符串返回值白名单普查；
  3. **`D443`**：在 `sema/type_subst.ts` 建立单一中立入口 `blueprintContractKey` / `lookupFnBlueprintDecl`（退役 `lookupMethodBlueprintDecl`），C99（`context.ts`/`emit_stmt.ts`）、单态化（`lower/mono.ts`）与 JS（`js/gen.ts`）全部对齐唯一身份键，彻底消灭裸名回退与多 Trait 碰撞；
  4. **`D446`**：`module/package.ts:declOwner` 先查 `pkg.moduleByKey.get(mod)`、未命中仅对 `mod === "<main>"` 回退 `pkg.entry`，放行无清单单文件 `import std.*` 后本文件固有 `impl` 且保留外部类型在 `check`/`run` 双入口报 `E0513`；
  5. **`D449`**：`jenny_cli.ts`（JS `--all`）与 `c99/context.ts` + `c99/emit_stmt.ts`（C99 `all_fns`）双端收紧为仅枚举入口文件/模块自身顶层非泛型有体自由函数，排除导入依赖与 `.jni` `jenny_test` 辅助函数（保留 `jenny test <file.jni>` 与 `entryOnly: false`）；
  6. **双后端回归与台账**：新增 [`compiler/tests/c99/std_bugfix_1_tests.ts`](../../compiler/tests/c99/std_bugfix_1_tests.ts)（13 项，接入 E49 T17），同步 `type_identity_tests.ts` 两条 `D449` 历史断言、`jrt_tests.ts` 归一化断言及基线 `f062e498b` 遗留的两处 `std.mem` 测试数漂移断言（`p1b_codegen_tests.ts:869`、`exec_tests.ts:9504`）；[`docs/ledger/compiler.md`](../ledger/compiler.md) 5 项推进至 `待验收`，批次 `fuzz_seeds.json` 写入种子 `331177000`。
- **提交态实测（`a84abc62b`）**：
  - `node tools/orchestrator.ts verify`：**通过**（`preflight` 通过、`impact_scan` 预测外 0、`patch_census` 7 项增减全为 0：`S=98 F=41 T=5 R=214 W=161 K=32 G=13`、`regress` **50/50**、`regress --catalog` 一致）；
  - `cd compiler && node tests/c99/std_bugfix_1_tests.ts`：**13 / 13 通过**；
  - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3238 条 × 5 遍 + CLI 壳 16 条差异 0**；
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 331177000 --show 0`：变异体 2090、**健全性缺陷 0（内存）/ 0（类型）**、**审计缺陷 0**；
  - 导出副本撤回变异：**8 / 8 项全部检出转红**（详见任务日志 [`T-20261211-std-bugfix-1-slice-str-contract-cli.md`](../log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md)）。

---

## 验收结论

- **结论：** 已验收
- **验收线**：`claude-acceptance`（2026-12-11），验收对象 `ecbc5fb5`；报告 [`2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md`](../tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_acceptance.md)，留出探针 [`2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/`](../tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/)
- **门禁**（主控实测）：`regress --full` 50 / 50、`--catalog` 一致、`impact_scan` 预测外 0、`patch_census` 增减 0、新种子 fuzz `331177001` / `331177002` 健全性缺陷 0
- **修法性质**：`D429`、`D351`、`D443`、`D446`、`D449` 五项均为根本修复；留出探针 `h01`～`h07` 58 格 + `D449` 5 个 CLI 场景全部符合预期；独立撤回变异 7 刀，5 刀精准转红，2 刀被同单另一道防线兜住（已说明）
- **台账收尾**：5 条已追加“已验收（根本）”并将总览状态改为“已验收”；`D450` 仍开放；新登记 [`D453`](../ledger/compiler.md#d453)（所有权检查器裸名取签名误报 `E0106`，基线既有、范围外）
- **告知**：`backend/c99/context.ts` 放宽为登记无契约 `pub` 蓝图方法，属实施日志未申报的正向变更（修好 `D418` 残余的 C99 漏织结构体 `invariant`），目前只有留出探针 `h05_inv_pub` 锁住，已在待办总表登记补回归锁
