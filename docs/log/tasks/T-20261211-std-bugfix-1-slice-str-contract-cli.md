# 任务日志：T-20261211-std-bugfix-1-slice-str-contract-cli

- **任务**：标准库清障包 1——根治 `D429`、`D351`、`D443`、`D446`、`D449`
- **交接单**：[`docs/handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md`](../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md)
- **工作分支**：`orch/T-20261211-std-bugfix-1-slice-str-contract-cli`（批次 `B-20261211-std-bugfix-1`）
- **对照基准 `HEAD`**：`6f2670e8c`（`develop`）
- **当前阶段**：第 0 步（结构设计卡与触点全扫）

---

## 第 0 步：结构设计卡

### 1. 基线复现实测（`HEAD = 6f2670e8c`）

全部 5 项缺陷与扩展触点均在基线 `6f2670e8c` 只读实测复现：

| 台账项 | 复现命令 | 实测结果（`6f2670e8c`） |
| :--- | :--- | :--- |
| **`D429`** | `node compiler/src/jenny.ts run docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/defect/d429_jrt_array_slice_trait_method.jn --all` | `arr_nowrite` / `ro_arr` 报 `illtyped  jrt：未定义的方法 view.total`；`vec_nowrite` 通过（1/3） |
| **`D429` 同源触点** | `node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-11_std_bugfix_1_step0/slice_sources.jn from_new_stack,from_as_bytes,from_arena_slice` | `from_new_stack` / `from_as_bytes` / `from_arena_slice` 三例均 `check=0`、C99 分别返回 `15`/`131`/`30`，`jrt` 全部报 `illtyped: 未定义的方法 view.*` |
| **`D351`** | `node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/h12.jn --fn good` | `good` 报 `illtyped  jrt：未定义的方法 str.loud`（0/1） |
| **`D351` 三态分派探针** | `node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-11_std_bugfix_1_step0/str_lit_dispatch.jn t_str,t_string_from_lit,t_string_from_str,t_lit_var,t_lit_direct` | C99：`t_str=10`、`t_string_from_lit=20`、`t_string_from_str=20`、`t_lit_var=30`、`t_lit_direct=30`；`jrt` 全五例错派至 `String` 返 `20`；另测仅 `impl Shout for str` 时 `"hello".loud()` 经 `jenny check` 报 `E0339`（`literal` 无方法 `loud`） |
| **`D443`** | `node docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/dual.ts compiler docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/x_d443_pkg_contract_bare_name/demo3.jn m3` | `check=0`、`jrt=pass:1007`、C99 抛 `[UNRESOLVED_IDENT] 未解析标识符 dest (library/std/mem/mod.jni:11:11)` |
| **`D446`** | `node compiler/src/jenny.ts run docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/x_d446_solo/orphan.jn --fn main_check` 与 `dual.ts ... orphan.jn main_check --no-c99` | 单文件 `jenny check` 零诊断，但经 `pkgAnchor`（`jenny run` / `prepareCheckedCoreProgram`）检查依赖 `std.mem` 时对 `orphan.jn:7` 误报 `E0513_ORPHAN_IMPL`“类型属包 std，不得在包 x_d446_solo 内编写固有 impl” |
| **`D449`** | `node compiler/src/jenny.ts run docs/tests/2026-12-10_std_found_5_skill_refresh_acceptance_probes/H03_member_import/h03.jn --all`（及 `--backend=c99 --all`） | `jrt` 枚举 24 项（含 `std.cmp/mod.jni:124` `must_not_call` 报 `fail` 与 12 项依赖泛型/不可构造 `unrunnable`）；C99 报 `[C_COMPILE_FAILED] call to undeclared function 'jn_fn_must_not_call_abe4484b8c2f7f95'` |

---

### 2. 精确根因与全链路触点核查（按 `compiler_architecture_guide.md §1` 流水线逐段核对）

确认本单**不新增任何平行状态表、不新增任何按裸名索引的第二张表、不新增 `TEMP` 临时补丁**。

#### 2.1 `D429`：`jrt` 切片视图元素字典缺失（含 `new stack` 与 `as_bytes()` 两处同触点连带修复）

- **精确根因**：
  1. `compiler/src/backend/js/gen.ts` 构造定长数组 `[N]T` 的三处入口（`ArrayLitExpr` `:4987–4991`、`ConstructExpr ArrayHead FillInit` `:6762–6766`、`ConstructExpr ArrayHead PosInits` `:6768–6769`）与数组边界定型（`coerce` `:1571–1576` 调 `J.mapArr`）均只传标量族 `elemTy`，未下发元素 `TypeDict`；`compiler/runtime/jrt.ts` `arr()` (`:8172–8190`) 与 `defaultOfType("arr")` (`:9403–9409`) 亦未挂载数组字典，`run.ts` `mapArr`/`fillArr` (`:60–81`) 未透传字典。
  2. `jrt.ts:6940–6952` `demote()` 将 `[N]T` 转为 `[]T`/`mut []T` `View` 时仅读取 `base.dicts`，在 `base.dicts === undefined` 时产出无 `dicts` 的 `View`，导致 `recvNode` (`:8555–8560`) 返回 `{ head: "[]"|"mut []", args: [] }`，`matchRPat` `case "s"` (`:8646–8649`) 因 `node.args.length < 1` 失配。
  3. **关键设计约束（防止破坏 `D341` `[N]T` 扩展 Trait 与嵌套数组 `[2][3]i64`）**：`jrt.ts:8520–8527` `recvNode` 对 `Rec(t === "[]")` 已有约定——若 `dicts` 为单元素 `TypeDict`（`d0.k === "tdict"`），直接走 `this.dictNode(d0)`。若把 `[elemDict]` 直接塞进 `[N]T` 的 `Rec.dicts`，`[3]i64` 会被误判为 `head: "i64"`，且 `[2][3]i64` 会与整数组字典产生歧义。因此采用**单一无歧义表示**：
     - 定长数组 `Rec` 的 `dicts` 统一存整数组字典 `[rt.dictOfArr(len, elemDict)]`（`head === "arr"`, `arrLen === len`, `instanceDicts === [elemDict]`），与 `jrt.ts:8525` 与 `dictCode(TypeArray)` (`gen.ts:5879–5886`) 100% 同构；
     - `jrt.ts` 新增唯一辅助 `arrayElemDicts(base: Rec, site: string)`：优先解包 `base.dicts[0].head === "arr"` 取其 `instanceDicts`（即 `[elemDict]`），次选已有 `base.dicts`、再次回退 `base.elemTy` 与首元素 `base.f["0"]`；`demote()` (`:6950`) 与 `recvNode()` (`:8528–8544`) 共用该单一真值口径；
     - 核查子视图透传：`subSlice` (`jrt.ts:7104`)、`splitAtMut` (`jrt.ts:2372, 2386`)、`as_slice` (`jrt.ts:10044, 10046`)、`demote` 降级 (`jrt.ts:6963, 6977, 6979, 6988, 6990, 7001, 7003`)、`copy` (`jrt.ts:5970`)、`valClone` (`jrt.ts:9494`) 均已透传 `dicts`（实测核对无遗漏）。
  4. **连带修复项（满足 SOP §4.3 全部 4 项门槛）**：
     - 全仓 `k: "view"` 扫描发现 `new stack [n]T { fill: v }`（`gen.ts:4995–5004` → `jrt.ts:4932–4950` `allocStack`）与 `str`/`String.as_bytes()`（`jrt.ts:9874, 9880`）同样创建 `sb: null` 的切片 `View` 但未挂 `dicts`（基线实测均 `illtyped`）；两处均落同文件（`gen.ts` + `jrt.ts`）、规范明文（`R10`、`R05 §7.3`、`R03 §1.1`）、改动合计约 8 行，一并纳入连带修复。
     - `arena []T` / `arena(mut) []T`（`compiler/runtime/arena_rt.ts` `ArenaPtrV` + `makeSliceView`）跨独立模块与数据结构，超出 §4.3 门槛，已领号登记为 [`D450`](../../ledger/compiler.md#d450) 另案排期，本单不动。

#### 2.2 `D351`：`jrt` 未区分 `str` / `String` / `literal` 三态运行时身份

- **精确根因（较交接单假设更深一层，已用基线探针实证）**：
  1. 在 `jrt` 中，字符串字面量并非裸 JS `string`——`gen.ts:5360` 发射 `rt.literal("...")`，返回 `StrV = { k: "str", sb: { res: null, text, bytes } }`（`jrt.ts:6459–6461`）。
  2. `R02 §3`、`R03 §1.1`、`R05 §7.3` 及检查器/C99 后端将 **`str`、`String`、`literal` 视为三种独立静态类型**（`"hello"` 自身是 `literal`，在期望 `str` 或 `String` 的类型边界隐式转换；仅写 `impl Shout for str` 时 `"hello".loud()` 被检查器以 `E0339` 拒绝；写 `impl Shout for literal` 时 `"hello".loud()` 与 `val l: literal = "hello"; l.loud()` 均合法并分派至 `literal`）。
  3. 基线 `jrt` 存在两处结构缺陷：① `StrV` 未区分 `literal` 与 `String`（两者均 `k: "str"`，`recvNode` `:8552` 一律返回 `{ head: "String", args: [] }`）；② `gen.ts:slotTyCode` (`:1487–1514`) 与 `jrt.ts:normalizeSlotTy` (`:11086–11105`) / `Runtime.coerce` (`:7588–7638`) 未覆盖 `str` / `String` / `literal` 及其可空态，导致 `val s: str = "hello"`、`fn f(s: str)` 传 `"hello"`、`return "hello"` 等所有 `literal → str` / `literal → String` 边界均保留原始 `StrV`，最终把 `str` / `literal` 全部错派至 `String`（无 `impl for String` 时报 `illtyped：未定义的方法 str.loud`，同时存在 `impl for String` 时甚至静默调用错实现！）。
- **根本修法（单一边界定型入口）**：
  1. `jrt.ts` `StrV` 增加只读标志 `readonly lit?: true`：`rt.literal` (`:6459`) 与 `litStr` (`:10581`) 标 `lit: true`，`rt.string` (`:6463`) 不标；`copy` (`:6006`) 与 `valClone` (`:9432`) 透传 `lit`。
  2. `jrt.ts` `recvNode` (`:8552, :8567`)：`base.k === "str"` 返回 `{ head: base.lit === true ? "literal" : "String", args: [] }`；同时对 `typeof base === "string"` 防御性归为 `{ head: "str", args: [] }`；`valueTypeName` (`:5881`) 同步返回 `d.lit === true ? "literal" : "String"`。
  3. 复用既有单一边界通道 `gen.ts:slotTyCode` + `jrt.ts:normalizeSlotTy` + `Runtime.coerce` + `Runtime.decl` (`:4677–4687`)：
     - `slotTyCode` 对无参 `TypeName` `"str" | "String" | "literal"` 返回对应槽标签（保持 `scalarOf` 不变，绝不把 `String`/`str` 当标量按值复制）；
     - `normalizeSlotTy` 放行 `str` / `String` / `literal`（含可空 `str?` / `String?` / `literal?` 及元组分量）；
     - `Runtime.coerce` 按类型严格分流：① `base === "str"`：接受 `View(sb !== null)`、`ArenaGuardV(view.sb !== null)`（保留守卫外壳），将 `StrV(lit === true)` 转为 `staticStrView`（`View`），拒绝 `String`（`StrV(lit !== true)`）抛 `TypeConfusion`；② `base === "String"`：接受 `StrV(lit !== true)`，将 `StrV(lit === true)` 剥 `lit` 转为零分配静态 `String` `{ k: "str", sb }`，拒绝 `str` `View` 抛 `TypeConfusion`；③ `base === "literal"`：仅接受 `StrV(lit === true)`；④ `isLoc(v)` 借用形参若所指已是目标态则原样返 `Loc` 保持借用追踪，仅对 `literal → str/String` 隐式转换产出非借用静态值；
     - `Runtime.decl` (`:4679`) 将 `str` / `String` / `literal` 纳入 `v = this.coerce(v, norm, site)`，确保借用形参位收到 `val l: literal = "hi"; f(l)` 时正确转换；
     - `dynOf` (`jrt.ts:7444, 7481–7487`) 仅对 `inner.lit === true` 且未指定非 `str` `hint` 时规范化为 `staticStrView`，防止 `val s: String = "abc"; val d: dyn Shout = s` 被误转成 `str` 视图（同时完整保留 `jrt_tests.ts:679` `P25-G2-N9` 行为）。

#### 2.3 `D443`：C99 后端与 `mono.ts` 按裸名登记/回退查找蓝图契约

- **精确根因（全仓 grep 揪出交接单之外的第 3 处同源点 `backend/lower/mono.ts:2209–2218`）**：
  1. `compiler/src/backend/c99/context.ts:698` 在登记自由函数蓝图契约时，除 `this.blueprintContracts.set(un, it)` 外多写了一行 `this.blueprintContracts.set(it.name, it)`（裸名覆盖/串挂）；同时 `ImplDecl` 成员（`:700–707`）未按 `traitKey` 区分不同 trait 在同一目标类型（如 `[]T`）上的同名方法。
  2. `compiler/src/backend/c99/emit_stmt.ts:1578–1586` `collectFnContracts` 与 `compiler/src/backend/lower/mono.ts:2209–2219` 均未按 `unameOfKey(declKeyOfDecl(modKey, decl.name))` 查找自由函数蓝图契约，且在方法查不到时错误回退 `blueprintContracts.get(decl.name)`（导致跨模块同名自由函数与同名方法均串挂 `std.mem.take` 的契约），并且两处只对 `selfType.kind === "TypeName"` 计算 `ownerKey`，漏掉 `TypeSlice`（`[]T` / `mut []T`）与 `TypeArray`（`[N]T`）。
- **根本修法**：
  1. 在中立层 `compiler/src/sema/type_subst.ts`（紧邻 `lookupMethodBlueprintDecl` `:1198`）新增唯一公共查找入口 `lookupFnBlueprintDecl`（零 `verify/` 依赖，守 `E43`），按 `(modKey, selfType, traitKey, fnName)` 严格分流：
     - 方法（`selfType !== null`）：由统一 `blueprintOwnerKeyOf(selfType)` 求宿主键（`TypeName → nomName`、`TypeSlice → mutable ? "mut []T" : "[]T"`、`TypeArray → "[N]T"`）；trait 方法查 `${traitKey}#${owner}.${fnName}`，固有方法查 `${owner}.${fnName}`；**绝不回退裸名 `fnName` 或自由函数键**；
     - 自由函数（`selfType === null`）：仅查 `unameOfKey(declKeyOfDecl(modKey, fnName))`；**绝不回退裸名 `fnName`**。
  2. `c99/context.ts:691–709` 删除裸名登记 `:698`；`ImplDecl` 成员按 `traitKey !== null ? "${traitKey}#${owner}.${m.name}" : "${owner}.${m.name}"` 登记（同步补充 `implOwnerOf` 对 `TypeArray → "[N]T"` 的处理）。
  3. `c99/emit_stmt.ts`（`:1578, :1610, :1765, :1871–1872`）与 `backend/lower/mono.ts`（`:2209–2218`）全部改调 `lookupFnBlueprintDecl`，彻底消灭平行查找与裸名回退。

#### 2.4 `D446`：无清单单文件 `import std.*` 后自声明 `struct` 固有 `impl` 误报 `E0513`

- **精确根因**：
  1. 无清单单文件 `orphan.jn`（无 `Tapestry.toml`、无 `module` 头）在 `loadPackage`（`compiler/src/module/package.ts:840, 1238`）中已正确获得 `pkgId = ""`、`pkgModKey = "<main>"`，并已登记进 `pkg.moduleByKey.set("<main>", orphanMod)`。
  2. 当 `jenny run`（`frontendRunAll(..., pkgAnchor = file)`）或 `prepareCheckedCoreProgram`（`check_file.ts:640`）锚定入口文件并检查可达依赖 `std.mem` 时，`check_file.ts:242–251` 构造 `{ ...anchored, entry: matched }` 将 `pkg.entry` 切换为 `std.mem`（`pkgId = "std"`），但 `anchored.moduleByKey.get("<main>")` 依然指向真正的 `orphan.jn`。
  3. `compiler/src/module/package.ts:1314–1323` `declOwner` 却硬编码了先判 `if (mod === "<main>") return pkg.entry;`，绕过了 `pkg.moduleByKey`，导致 `Pt2`（`declKey = "<main>:Pt2"`）被错判为属于 `std.mem`（`pkgId = "std"`），进而对 `orphan.jn` 自己的 `impl Pt2` 误报 `E0513`。
- **根本修法**：
  - 修改 `compiler/src/module/package.ts:1321–1322` `declOwner`：先查 `pkg.moduleByKey.get(mod)`；仅当未命中且 `mod === "<main>" && pkg.entry !== null && pkg.entry.pkgModKey === "<main>"` 时回退 `pkg.entry`，其余一律返回 `null`。全仓 `grep -rn '"<main>"' compiler/src/` 核实无第二处同模式绕过。

#### 2.5 `D449`：`jenny run --all` 枚举依赖模块与 `.jni` `jenny_test` 辅助函数

- **精确根因**：
  1. **`--backend=js`（`compiler/src/jenny_cli.ts:761, 770–771`）**：`decls = collectDecls(inputs.map((i) => i.ast))` 收集了入口 + 全部依赖模块 + 全部 `.jni` `jenny_test` 围栏内的自由函数，`--all` 直接遍历 `decls.fns.values()`，既跑了依赖模块 `std.cmp/mod.jni` 的 `jenny_test` 辅助 `must_not_call()`（触发 `fail`），又把依赖泛型函数列为 `unrunnable`。
  2. **`--backend=c99`（`compiler/src/backend/c99/context.ts:933–940` + `compiler/src/backend/c99/emit_stmt.ts:2612–2614`）**：`context.ts:934` 在 `all_fns` 模式下遍历全部 `allFiles`（含依赖模块与依赖 `.jni` `jenny_test`）把 `must_not_call` 种入 `explicitSeeds`；`isExternalFn`（`:1140`）只导出 `inst.modKey === this.headKey`，使 `must_not_call` 以 `static` 留在 `std.cmp` TU 内；但 `emitAllFnsEntry`（`emit_stmt.ts:2613`）未按 `f.modKey === ctx.headKey` 与非蓝图声明过滤，生成 `jn_entry.c` 直接调用未声明符号 `jn_fn_must_not_call_*` 致 C 编译失败。
  3. **保留既有 `entryOnly: false` 测试能力**：`std_found_2a_tests.ts:477` 与 `p1b_codegen_tests.ts:866, 914` 显式依赖 `prepared.blueprintFiles` 保留依赖 `.jni` 测试段以支持 `tests` 模式 `entryOnly: false`，因此不破坏 `check_file.ts:644` 的 `blueprintFiles` 结构，而是在 `all_fns` 枚举入口与 `jenny_cli.ts` `--all` 枚举入口精确限定。
- **根本修法**：
  1. `compiler/src/jenny_cli.ts:770–771`（`--backend=js` `--all`）：基于既有 `entryFiles = entryFilePathsOf(file, pkg)`，仅从 `inputs` 中 `entryFiles.has(resolve(inp.file))` 且 `inp.fenceKind !== "jenny_test"` 的 AST 段枚举 `it.kind === "FnDecl" && it.body !== null && it.typeParams.length === 0` 的顶层非泛型自由函数，驱动时仍传入完整 `decls` 供参数合成；不改变 `jenny test <file.jni>` 与无 `--all`/`--fn` 的默认蓝图测试行为。
  2. `compiler/src/backend/c99/context.ts:933–940`（`all_fns` 种子）与 `compiler/src/backend/c99/emit_stmt.ts:2612–2614`（`emitAllFnsEntry`）：两者统一以 `!bpSet.has(f) && modKeyIn(f, headKey) === headKey` 过滤入口模块非 `.jni` 源文件中的顶层非泛型带体自由函数（`emitAllFnsEntry` 按 `f.modKey === ctx.headKey && entryFnDecls.has(f.decl)` 精准过滤 `ctx.mono.fns`，即使依赖 0 参辅助被传递单态化也绝不枚举执行）。
  3. 同步更新 `compiler/tests/sema/type_identity_tests.ts` 中 2 条记录旧 `--all` 驱动依赖行为的既有断言（`L118` `d56_multimod` 与 `L151` `d66_dep_assoc`），改为断言 `--all` 仅驱动入口模块函数，并在 `L118` 保留对 `a.jn`/`b.jn` 同名函数独立驱动的覆盖，不降覆盖率。

---

### 3. 全仓检索命令与触点矩阵（供验收线同口径复核）

#### 检索 1：JS 后端与 `jrt` 全部数组构造、切片 `View` 构造与字典读取触点（`D429` + `D351`）
- **检索命令**：
  - `grep -nE 'rt\.(arr|rec|newStack|vecOf|demote)\(|ArrayLit|ArrayFill|TypeArray|NewStack|fillArr' compiler/src/backend/js/gen.ts compiler/src/backend/js/run.ts`
  - `grep -n 'k: "view"' compiler/runtime/jrt.ts compiler/runtime/arena_rt.ts`
  - `grep -n 'staticStrView\|"String"\|"str"\|"literal"' compiler/src/backend/js/gen.ts compiler/runtime/jrt.ts`

| 命中文件与位置 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/backend/js/gen.ts:1487–1514` (`slotTyCode`) | **改** | 增加 `str` / `String` / `literal` 槽标签编码（供 `D351` 统一边界转换） |
| `compiler/src/backend/js/gen.ts:1566–1584` (`coerce`) | **改** | `TypeArray` 经 `J.mapArr` 时下发/保留元素 `TypeDict`（`D429`） |
| `compiler/src/backend/js/gen.ts:4968–5004` (`ArrayLitExpr`, `NewExpr stack`) | **改** | 数组字面量与 `new stack [n]T { fill: v }` 传入元素 `TypeDict`（`D429` + 连带修复） |
| `compiler/src/backend/js/gen.ts:6758–6770` (`ConstructExpr ArrayHead`) | **改** | `[N]T { fill: v }` 与 `[N]T { ... }` 传入元素 `TypeDict`（`D429`） |
| `compiler/src/backend/js/run.ts:60–81` (`mapArr`, `fillArr`) | **改** | 透传 `elemDict` / 保留原数组 `v.dicts`（`D429`） |
| `compiler/runtime/jrt.ts:465–468, 5881, 6004–6007, 6459–6461, 8552–8568, 9429–9433, 10581` (`StrV`, `literal`, `litStr`, `recvNode`, `valueTypeName`, `copy`, `valClone`) | **改** | 区分 `literal`（`lit: true`）与 `String`，`recvNode` 精确分派 `str`/`String`/`literal` 并防御性归类裸 JS `string`（`D351`） |
| `compiler/runtime/jrt.ts:4673–4689, 7443–7490, 7588–7638, 11086–11105` (`decl`, `dynOf`, `coerce`, `normalizeSlotTy`) | **改** | 统一 `literal → str` / `literal → String` 边界转换与 fail-closed 拦截 `String ↔ str` 混用；`dynOf` 仅对 `lit === true` 按 `hint` 转 `staticStrView`（`D351`） |
| `compiler/runtime/jrt.ts:4932–4950, 6926–6953, 8172–8190, 8517–8547, 9403–9409, 9866–9881` (`allocStack`, `demote`, `arr`, `recvNode`, `defaultOfType`, `as_bytes`) | **改** | 定长数组整数组字典挂载与 `arrayElemDicts` 唯一解包；`allocStack` 与 `as_bytes()` 切片挂元素字典（`D429` + 连带修复） |
| `compiler/runtime/jrt.ts:2361–2389, 6894–6903, 7093–7106, 10040–10047` (`splitAtMut`, `asSlice`, `subSlice`, `as_slice`) | **不改** | 已完整透传 `dicts`（经逐行核对） |
| `compiler/runtime/jrt.ts:6505, 7074, 7423, 9938–10016, 10507, 10544` (`str` 视图构造) | **不改** | `sb !== null`，`recvNode` 恒返回 `{ head: "str", args: [] }`，不依赖 `dicts` |
| `compiler/runtime/arena_rt.ts:92–103, 604–716, 981–1038` (`ArenaPtrV`, `makeSliceView`) | **不改** | 跨 `arena_rt.ts` 与 `ArenaPtrV` 结构，超 SOP §4.3 门槛，已另案登记 [`D450`](../../ledger/compiler.md#d450) |

#### 检索 2：蓝图契约登记与查找全仓触点（`D443`）
- **检索命令**：`grep -rn 'blueprintContracts\|collectFnContracts\|lookupMethodBlueprintDecl' compiler/src/`

| 命中文件与位置 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/sema/type_subst.ts:1198–1204` | **改** | 新增中立层单一入口 `lookupFnBlueprintDecl` 与 `blueprintOwnerKeyOf`（与 `lookupMethodBlueprintDecl` 并列） |
| `compiler/src/backend/c99/context.ts:561, 685–709, 1001` | **改** | 删除裸名登记 `:698`；`implOwnerOf` 补 `TypeArray`；trait 方法按 `${traitKey}#${owner}.${m.name}` 登记 |
| `compiler/src/backend/c99/emit_stmt.ts:1578–1586, 1610, 1765, 1871–1872` | **改** | 全部改调 `lookupFnBlueprintDecl`，消除裸名回退并覆盖 `[]T`/`mut []T`/`[N]T` 方法契约 |
| `compiler/src/backend/lower/mono.ts:92, 2209–2219` | **改** | 同步改调 `lookupFnBlueprintDecl`，消除单态化扫描阶段的跨模块裸名契约串挂 |
| `compiler/src/backend/js/gen.ts:939, 2122` | **不改** | 自由函数已仅按 `un` 登记（`:939`），方法已走 `lookupMethodBlueprintDecl`（`:2122`），无裸名回退缺陷 |

#### 检索 3：`"<main>"` 与孤儿规则 `E0513` 全仓触点（`D446`）
- **检索命令**：`grep -rn '"<main>"\|checkOrphanImpls\|E0513' compiler/src/`

| 命中文件与位置 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/module/package.ts:1314–1323` (`declOwner`) | **改** | 先查 `pkg.moduleByKey.get(mod)`，仅当未命中且 `pkg.entry.pkgModKey === "<main>"` 时回退 `pkg.entry` |
| `compiler/src/module/package.ts:1353–1404` (`checkOrphanImpls`) | **不改** | 依赖 `declOwner` 给出真实属主模块，本身比对 `typeMod.pkgId !== m.pkgId` 逻辑正确 |
| `compiler/src/verify/decl_check/decl_rules.ts:565–598` | **不改** | 仅判内建/原语/非名义/自动标记 trait 的 `E0513`，不涉及单文件与 `std` 包属主 |
| `compiler/src/check_file.ts:241–252` | **不改** | 切换 `{ ...anchored, entry: matched }` 供依赖模块检查视图，保持 `anchored.moduleByKey` 不变即可 |
| 其余 18 处 `"<main>"` 命中（`core/ast.ts`、`decl_index.ts`、`effect_inferencer.ts`、`type_names.ts`、`type_id.ts`、`const_eval.ts`、`emit_modules.ts`、`c99/context.ts`、`run.ts`、`arena_elide.ts`、`gen.ts`、`mono.ts`、`lower/index.ts`） | **不改** | 均为模块键缺省值、散列/显示归一或 `headKey` 默认值，未将 `"<main>"` 映射至可变 `pkg.entry` |

#### 检索 4：`run --all` / `all_fns` 全仓触点（`D449`）
- **检索命令**：`grep -rn 'all_fns\|"--all"\|--all\b' compiler/src/ compiler/tests/ compiler/tools/`

| 命中文件与位置 | 改 / 不改 | 理由 |
| :--- | :---: | :--- |
| `compiler/src/jenny_cli.ts:761–775` (`cmdRun` js `--all`) | **改** | 仅从 `entryFiles` 且 `fenceKind !== "jenny_test"` 的 AST 枚举顶层非泛型带体自由函数 |
| `compiler/src/backend/c99/context.ts:933–940` (`all_fns` 种子) | **改** | 仅从 `!bpSet.has(f) && modKeyIn(f, this.headKey) === this.headKey` 枚举顶层非泛型带体自由函数 |
| `compiler/src/backend/c99/emit_stmt.ts:2612–2614` (`emitAllFnsEntry`) | **改** | 按 `f.modKey === ctx.headKey && entryFnDecls.has(f.decl)` 过滤 `ctx.mono.fns` |
| `compiler/src/check_file.ts:625–648` (`prepareCheckedCoreProgram`) | **不改** | 保留 `blueprintFiles` 以兼容 `tests` 模式的 `entryOnly: false`（`std_found_2a_tests.ts:477`、`p1b_codegen_tests.ts:866, 914`） |
| `compiler/src/jenny_cli.ts:947–954` (`cmdRunC99`) | **不改** | 已按 `--all` 传 `entryMode: { kind: "all_fns" }` 并传入 `entryFile` / `blueprintFiles` |
| `compiler/tools/c99_diff.ts:1986–2006` | **不改** | 已只枚举 `prep.coreFiles[0]`（入口文件）的 0 参非泛型自由函数，与新口径天然一致 |
| `compiler/tests/sema/type_identity_tests.ts:118–124, 151–158` | **改** | 更新 2 条旧断言（旧行为断言 `--all` 驱动依赖模块函数），并保留 D56 双模块同名函数驱动覆盖 |

---

### 4. 改什么 / 不改什么

#### 改什么（全部为**根本修复**，零 `TEMP` 补丁）
1. **`D429`（含 `new stack` 与 `as_bytes()` 连带修复）**：`compiler/src/backend/js/gen.ts`、`compiler/src/backend/js/run.ts`、`compiler/runtime/jrt.ts`；
2. **`D351`**：`compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`；
3. **`D443`**：`compiler/src/sema/type_subst.ts`、`compiler/src/backend/lower/mono.ts`、`compiler/src/backend/c99/context.ts`、`compiler/src/backend/c99/emit_stmt.ts`；
4. **`D446`**：`compiler/src/module/package.ts`；
5. **`D449`**：`compiler/src/jenny_cli.ts`、`compiler/src/backend/c99/context.ts`、`compiler/src/backend/c99/emit_stmt.ts`、`compiler/tests/sema/type_identity_tests.ts`；
6. **回归测试与台账**：在 `compiler/tests/` 新增 5 组双后端回归用例，并在实现阶段将 `docs/ledger/compiler.md` 中 `D429`/`D351`/`D443`/`D446`/`D449` 推进至 `待验收`（只追加状态轨迹）。

#### 不改什么
- **不修改**任何 `library/builtin/*.jni`、`*.gen.ts` 生成物、现行规范卷 `docs/design/specs/reference/` 或 `library/std/` 任何文件；
- **不顺手改** `D448`、`D400`/`D401`、`D350` 等其他台账项；
- **不扩单修改** `compiler/runtime/arena_rt.ts`（`arena []T` 扩展 Trait 缺 `dicts` 已登记为 [`D450`](../../ledger/compiler.md#d450) 另案处理）；
- **不改写**全局 `docs/tests/fuzz_seeds.json`（编排期 fuzz 种子仅记入本批次 `docs/orchestrator/batches/B-20261211-std-bugfix-1/fuzz_seeds.json`）。

---

### 5. 必做失败关闭防线清单（Fail-Closed Checklist）

按 AST 消费点、运行期分派点与入口枚举点系统清点，每条明确未识别分支的失败关闭行为：

| 编号 | 对应项 | 防线位置与覆盖消费点 | 失败关闭行为（禁止静默滑入 `external` 或错派） |
| :--- | :--- | :--- | :--- |
| **FC-1** | `D429` | `[N]T` 全部构造消费点（`ArrayLitExpr`、`ConstructExpr ArrayHead FillInit/PosInits`、`coerce TypeArray`、`defaultOfType("arr")`）与 `demote` / `recvNode` | 数组构造无 `elemDict` 时经 `arrayElemDicts` 按 `elemTy` / 首元素兜底，仍无法识别时 `View.dicts` 保持空且 `matchRPat` 返回 `false` → `jrt` 抛 `TypeConfusion`（`未定义的方法`），绝不静默误派到其他类型 `impl`；嵌套数组 `[2][3]i64` 用 `dictOfArr` 整数组字典消歧，绝不与元素字典混用 |
| **FC-2** | `D429` | 切片衍生子视图全链路（`as_slice` / `as_mut_slice` / `slice` / `slice_mut` / `split_at_mut` / `demote` / `new stack` `allocStack` / `as_bytes()`） | 所有派生 `View` 全程透传 `dicts`；`mut []T` 调用 `impl Ext for []T` 的 `mut self` 方法仍被 `selectMethodForNode` (`ro.m.self !== "mut"`) 拒绝并抛 `TypeConfusion`，绝不破坏 `R03 §1.1` 只读回退限制 |
| **FC-3** | `D351` | 字符串三态消费边界全集（`val`/`var` 绑定、`AssignStmt` 覆写与字段/数组写入、`FnDecl` 形参入槽、`return` 含可失败 `retOk`、`Struct`/`Enum`/元组/数组构造、`Vec<String>.push`、`dynOf` 擦除） | `Runtime.coerce` 严格白名单：`String → str` 与 `str → String` 隐式转换一律抛 `TypeConfusion`；`literal`（`lit: true`）进入 `str` 必转 `staticStrView`（`head = "str"`）、进入 `String` 必剥 `lit`（`head = "String"`）、留在 `literal` 保持 `lit: true`（`head = "literal"`）；未识别值类型一律抛 `TypeConfusion` |
| **FC-4** | `D351` | `jrt.ts` `recvNode` 与 `dynOf` 对静态串的规范化 | `StrV` 按 `lit === true` 区分 `"literal"` 与 `"String"`；`dynOf` 仅在 `inner.lit === true` 且未指定非 `str` `hint` 时规范化为 `staticStrView`，绝不把 `String`（即使 `sb.res === null`）误改成 `str` 视图 |
| **FC-5** | `D443` | 蓝图契约登记（`c99/context.ts`）与全部消费点（`mono.ts:expandWorklist`、`c99/emit_stmt.ts:collectFnContracts` / `emitEnsuresChecks` / `emitAllMonoFnDefs`） | 彻底移除自由函数裸名键登记与裸名回退查找；`lookupFnBlueprintDecl` 对未命中或无法识别 `selfType` 的方法一律返回 `undefined`（零串挂），且 trait 方法键含 `traitKey#`、绝不与固有方法或自由函数交叉碰撞 |
| **FC-6** | `D446` | `module/package.ts:declOwner` 消费 `TypeName.declKey`（含类型别名展开、引用构造器剥壳、跨包与无清单单文件、`pkgAnchor` 切换 `pkg.entry` 场景） | 先查 `pkg.moduleByKey.get(mod)`；仅当 `mod === "<main>"` 且 `pkg.entry?.pkgModKey === "<main>"` 时回退 `pkg.entry`，否则返回 `null`；绝不将 `"<main>"` 错归给 `pkgModKey !== "<main>"` 的外部/标准库模块，同时对真正属于 `std`（`mod = "std::std.*"`）的类型继续严格报 `E0513` |
| **FC-7** | `D449` | CLI `run --all`（`jenny_cli.ts` `--backend=js`）与 C99 `all_fns`（`c99/context.ts` 种子 + `c99/emit_stmt.ts:emitAllFnsEntry`） | 严格限定入口文件/入口模块自身非 `jenny_test` 围栏内的顶层非泛型带体自由函数；一切依赖模块函数与任何 `.jni` `jenny_test` 辅助函数绝不入 `--all` 枚举集，即使依赖 0 参函数被传递单态化也不得由 `emitAllFnsEntry` 调用 |

---

### 6. 探针维度、验收计划与敏感入口规划

1. **红测先行（G2）**：先在测试套中复用 5 项既有探针路径及 2 份 step0 基线探针（[`docs/tests/2026-12-11_std_bugfix_1_step0/str_lit_dispatch.jn`](../../tests/2026-12-11_std_bugfix_1_step0/str_lit_dispatch.jn)、[`slice_sources.jn`](../../tests/2026-12-11_std_bugfix_1_step0/slice_sources.jn)）跑红确认。
2. **双后端回归矩阵（G3，全部夹具置于 `compiler/tests/**` 并内置 `jenny check` 零诊断前置校验）**：
   - **`D429`**：定长数组字面量 `[1, 2, 3]`、`[3]i64 { fill: 5 }`、`[3]i64 { 1, 2, 3 }`、`[0]Pt` 空数组（结构体元素）、嵌套数组 `[2][2]i64`、泛型函数内 `[2]T`、`new stack [3]i64 { fill: 5 }`、`"AB".as_bytes()`；覆写 `as_slice()`、`as_mut_slice()`、`slice()`、`slice_mut()`、`split_at_mut()` 子视图；覆盖具体 `impl Tag for []i64`、泛型 `impl<T> Ext<T> for []T`、`impl<T> MutExt<T> for mut []T`、`mut []T` 只读回退到 `[]T`（及 `mut self` 禁回退反例），`jrt` ↔ C99 双端 1:1 一致；
   - **`D351`**：`str` / `String` / `literal` 三态成对同构探针（同时声明三者各自 `impl Shout` 返回 `10`/`20`/`30`），覆盖 `val`/`var` 绑定、覆写赋值、函数形参（含 `val l: literal = "hi"; f(l)`）、返回值（含可失败 `-> str ! E`）、控制流壳 `if`/`match`、元组 `(str, String)`、数组 `[2]str`、`dyn Shout` 擦除与直接 `"hello".loud()`（`impl for literal` 正例 + 仅 `impl for str` 时 `E0339` 反例），且验证内建 `str.len()`/`is_empty()`/`as_bytes()` 不受破坏，双后端 1:1 一致；
   - **`D443`**：成对同构探针——导入 `std.mem` 与 `std.slice` 后，用户模块与单文件分别声明同名自由函数 `take`/`first`（含形参同名 `dest` 场景防静默 `CONTRACT_VIOLATION`）、同名固有方法 `Box.take`、不同 trait 在 `[]T` 上的同名方法；验证用户函数不串挂契约且 `std.mem.take` 自身 `ensures dest == null` 在 C99/jrt 仍生效；
   - **`D446`**：无清单单文件 `import std.mem` / `import std.cmp` 后对本文件 `struct` 写固有 `impl` 经 `jenny check`、`jenny run`、`jenny run --backend=c99` 全部放行，同时保留对 `std.cmp.Reverse` 写固有 `impl` 仍报 `E0513` 的反例与对 `Reverse` 实现本文件自定义 `trait` 放行的正例；
   - **`D449`**：导入 `std.cmp.{min}` / `std.mem` / 本地多模块的入口文件（含带 0 参辅助函数的依赖模块与含 `jenny_test` 辅助函数的 `.jni`）运行 `jenny run --all` 与 `jenny run --backend=c99 --all`，断言仅枚举并执行入口模块自身顶层非泛型自由函数、退出码 0；同时验证 `jenny test <file.jni>` 与 `entryOnly: false` 行为不变。
3. **敏感入口与门禁规划（G4）**：
   - 因本单修改 `compiler/src/jenny_cli.ts`（属于 `gates.ts` `E16X_FULL_TRIGGERS` 敏感入口），实施期 G4 除 `node tools/orchestrator.ts verify`（含 `preflight` + `regress` + `--catalog`）外，另跑 `cd compiler && node tools/spec_corpus.ts --cross-check`（及 `regress --full`，不带已退役的 `--with-cli`）；
   - 本单改动 `compiler/src/` 与 `compiler/runtime/jrt.ts`，实施期 G4 跑 `python3 docs/tests/patch_census.py`、在导出副本做 2～4 刀撤回变异验证、并从本批次号段 `[331177000, 331178000)` 取首号 **`331177000`**（已核对全局 `docs/tests/fuzz_seeds.json` 与本批次表均未使用）跑 `node compiler/tools/fuzz.ts --n 3000 --seed 331177000 --show 0` 并登记进 `docs/orchestrator/batches/B-20261211-std-bugfix-1/fuzz_seeds.json`（`phase: "IMPLEMENTING"`）。

---

### 7. 预期影响面（`impact-predict`）

本单 5 项修复中 `D429`、`D351`、`D443`、`D449` 均不改动前端检查器；`D446` 仅修正 `pkgAnchor` 切换 `pkg.entry` 时对无清单单文件 `<main>` 的误判 `E0513`，经查 `compiler/tests/spec_corpus/E0513/` 零用例导入 `std.*`。因此预期 `impact_scan` 四类差异全为 0：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

### 8. 待用户裁定项

无

---

### 9. 请验收线确认项

1. **`D351` 中 `str` / `String` / `literal` 三态边界口径**（依据：`R02 §3`、`R03 §1.1`、`R05 §7.3` 及基线检查器 / C99 实测）：
   - 交接单将 `D351` 归因初判为“裸 JS `string` 未归为 `str`”，并提到核查 `"hello".loud()` 与 `val s: str = "hello"; s.loud()`；实测表明 `jrt` 字符串字面量是 `StrV`（`{ k: "str", sb: { res: null } }`）而非裸 JS `string`，且检查器与 C99 对 `str` / `String` / `literal` 严格按三类静态类型分派（仅写 `impl Shout for str` 时 `"hello".loud()` 被检查器以 `E0339` 拒绝；写 `impl Shout for literal` 时 `"hello".loud()` 合法并派往 `literal`）。
   - 拟按设计卡 §2.2 根治：`StrV` 区分 `lit: true`（`literal`）与 `String`，通过既有单一通道 `slotTyCode` + `normalizeSlotTy` + `Runtime.coerce` 在类型边界将 `literal → str` 转为 `View`、`literal → String` 剥 `lit`，同时在 `recvNode` 保留 `typeof base === "string"` 防御性归为 `str`，使 `jrt` 与 C99 在三态及双后端对拍上 100% 等价。请核对线确认该工程口径。
2. **`D429` 切片视图触点分流**（依据：SOP §4.3）：
   - 同文件极小改动（`new stack [n]T { fill: v }` `allocStack` 与 `str`/`String.as_bytes()`，共约 8 行）满足 SOP §4.3 全部 4 项门槛，拟作为连带修复项一并纳入本单；
   - `arena []T` / `arena(mut) []T` 跨 `compiler/runtime/arena_rt.ts` 与 `ArenaPtrV` 结构，已领号登记 [`D450`](../../ledger/compiler.md#d450) 留作另案，不扩本单范围。请核对线确认。
3. **`D449` 对 `compiler/tests/sema/type_identity_tests.ts` 两条历史断言的同步更新**（依据：交接单 `D449` 修法要求）：
   - `type_identity_tests.ts:118`（`d56_multimod`）与 `L151`（`d66_dep_assoc`）曾断言旧行为“对 `case.jn` 跑 `jenny run --all` 会把导入模块/依赖包的 `mk`/`get`/`twice` 一并驱动”。按 `D449` 交接要求收紧 `--all` 仅枚举入口模块自身自由函数后，拟同步更新这两条断言，并在 `L118` 保留直接按模块驱动 `a.jn`/`b.jn` 同名函数的校验以维持 D56 覆盖。请核对线确认。

---

## 需留意事项（告知）

1. **新登记台账 [`D450`](../../ledger/compiler.md#d450)**：第 0 步全扫 `jrt` 所有切片 `View` 构造点时发现，`arena []T` / `arena(mut) []T` 经 `.get()?`/`.get_mut()?` 派生的视图同样缺失元素 `dicts`（调用 `impl Trait for []T` 在 C99 返回 `30`、`jrt` 报 `illtyped：未定义的方法 view.total`），因涉及 `compiler/runtime/arena_rt.ts` 与 `ArenaPtrV` 结构变动，按 SOP §4.3 领号登记 `D450` 另案处理，不在本单扩单。
2. **`D429` 连带修复三处同源文件极小触点**：`new stack [n]T { fill: v }`（`gen.ts:5041–5048` + `jrt.ts:4936–4954`）、`str`/`String.as_bytes()`（`jrt.ts:9969–9977`）以及标量 `to_le_bytes`/`to_be_bytes`（`jrt.ts:10274, 10556, 10565`）在基线均未向产出切片/定长数组透传元素字典，满足 SOP §4.3 四项门槛，一并纳入本单根治。
3. **`D443` 统一中立层单源契约键（含 JS 后端与 `mono.ts` 对齐）**：按第 0 步核对补充采用方案 (a)，将 `backend/c99/context.ts`、`backend/c99/emit_stmt.ts`、`backend/lower/mono.ts` 与 `backend/js/gen.ts` 全部收敛至 `sema/type_subst.ts:blueprintContractKey` + `lookupFnBlueprintDecl`（退役 `lookupMethodBlueprintDecl`），彻底消灭裸名回退与双端键分叉。
4. **基线 `f062e498b` 引入的两处既有测试数硬编码漂移已顺手同步**：基准提交 `f062e498b` 将 `library/std/mem/mod.jni` 从 1 项蓝图测试扩充为 3 项，致使基线 `compiler/tests/c99/p1b_codegen_tests.ts:869`（硬编码 `2`）与 `compiler/tests/runtime/exec_tests.ts:9504`（硬编码 `通过 1，未通过 0`）在回归门禁中失败；本单分别改为动态按 `prep.blueprintFiles` 统计测试数与正则匹配 `run：N 项，通过 N，未通过 0`（`N >= 1`），顺手恢复 E20 与 E49 全绿。
5. **敏感入口 `jenny_cli.ts` 已补跑 `spec_corpus.ts --cross-check`**：本单改动 `compiler/src/jenny_cli.ts`（`E16X_FULL_TRIGGERS`），实施期已完成 `node tools/orchestrator.ts verify`（`regress 50/50`、`regress --catalog` 一致、`impact_scan` 0 预测外、`patch_census` 零新增）与 `spec_corpus.ts --cross-check`（3238 条 × 5 遍 + CLI 16 条差异 0），建议独立验收线同步核验 `regress --full`。

---

## 流程摩擦

- **第 0 步（已在上轮回执上报，本轮实施不重复上报）**：
  1. 交接单验收标准第 1 条引用已退役参数 `--with-cli`（已由核对线裁断改用 `regress.ts --full` + `spec_corpus.ts --cross-check`）；
  2. 批次 `fuzz_seeds.json` 初始为 `entries` 键缺 `schema_version`（本轮已按 `store.ts` 规范格式落盘 `schema_version: 1` + `allocations` 并写入种子 `331177000`）。
- **实施阶段（IMPLEMENTING）**：无新增流程摩擦。

---

## 实施记录（2026-12-11，agy-code）

### 1. 做了什么与修法性质

全部 5 项缺陷及第 0 步核对补充均按根本原因修复，**零临时补丁（0 `TEMP`）**，不修改任何 `library/builtin/*.jni`、`*.gen.ts`、`docs/design/specs/reference/`、`library/std/` 或 `arena_rt.ts`：

| 台账 / 补充项 | 修法性质 | 核心改动（文件与符号） |
| :--- | :--- | :--- |
| **D429**（含连带修复 `allocStack`/`as_bytes`/`to_*_bytes`） | 根本解决 | `backend/js/gen.ts`（`ArrayLitExpr:5024–5028`、`ConstructExpr ArrayHead:6811–6828`、`coerce TypeArray:1588–1594`、`NewExpr stack:5041–5048`）统一在构造/定型侧下发 `elemDict`；`backend/js/run.ts`（`mapArr:60–70` 失败关闭不继承旧数组陈旧 `dicts`、`fillArr:73–89`、`sampleValue`）；`runtime/jrt.ts`（`arr:8255–8275`、`arrayElemDicts:8284–8288` 仅信任构造方 `dicts` 剔除启发式首元素/elemTy 兜底、`demote:6952`、`allocStack:4936–4954`、`as_bytes:9969–9977`、`to_le_bytes`/`to_be_bytes:10274,10556,10565`、`defaultOfType("arr"):9507–9516`） |
| **D351**（含泛型边界与内建返回普查） | 根本解决 | `runtime/jrt.ts`：`StrV` 增加 `lit?: true`（`literal:6472`、`copy:6018`、`defaultOfType("literal"):9535`、`valClone`），`valueTypeName`/`recvNode` 精确分派 `literal`/`String`/`str` 并保留 `typeof base === "string"` 防御分支，`normalizeSlotTy:11190` 纳入 `"str"|"String"|"literal"`，`Runtime.coerce` 仅放行 `literal → str`（转 `View`）与 `literal → String`（剥 `lit`）、拒绝 `str ↔ String`；`backend/js/gen.ts`：`slotTyCode:1501` 纳入三态、`dynHintArg:5280` 补充三态提示避免 `dyn` 擦除误转 `literal` |
| **D443**（含双后端对齐与 `mono.ts` 根治） | 根本解决 | `sema/type_subst.ts:1264–1294` 新增唯一中立入口 `blueprintImplTargetKey` / `blueprintContractKey` / `lookupFnBlueprintDecl`（退役 `lookupMethodBlueprintDecl`），自由函数仅用 `unameOfKey(declKeyOfDecl(modKey, fnName))`，方法用 `${traitKey}#${targetKey}.${fnName}` 或 `${targetKey}.${fnName}`，彻底禁止裸名写入与回退；`backend/c99/context.ts`、`backend/c99/emit_stmt.ts:1590,1786`、`backend/lower/mono.ts:2213`、`backend/js/gen.ts:2010,2150` 全部改走该单一入口 |
| **D446**（含不失败放行与双入口校验） | 根本解决 | `module/package.ts:1320–1325`：`declOwner` 先查 `pkg.moduleByKey.get(mod)`，未命中时仅对 `mod === "<main>"` 回退 `pkg.entry`，既放行无清单单文件 `import std.*` 后本文件类型的固有 `impl`，又保留对外部导出类型（如 `std.cmp.Reverse`）在 `jenny check` 与 `jenny run`（`pkgAnchor`）双入口均报 `E0513` |
| **D449**（含 `.jni` `jenny_test` 排除与历史断言同步） | 根本解决 | `jenny_cli.ts:729–780`（`--backend=js --all`）：仅枚举 `entryFiles.has(resolve(inp.file)) && inp.fenceKind !== "jenny_test"` 的顶层非泛型有体自由函数；`backend/c99/context.ts` + `backend/c99/emit_stmt.ts:2644`（`all_fns`）：单态化入口与发射侧双防线仅枚举 `modKey === headKey` 且属于入口 `.jn` 的顶层非泛型自由函数，排除所有导入模块与 `.jni` `jenny_test` 辅助函数（`jenny test <file.jni>` 与 `entryOnly: false` 不受影响） |

### 2. 失败关闭（FC-1..FC-7）落点核对表

| 编号 | 防线要求 | 实际代码落点 | 对应测试 / 变异靶标 |
| :--- | :--- | :--- | :--- |
| FC-1 | 数组切片仅信构造方下发 `elemDict`，禁止首元素/elemTy 启发式兜底 | `jrt.ts:8284–8288`（`arrayElemDicts`）、`run.ts:67`（`mapArr` 不复用旧 `dicts`） | `D429_1`、`D429_2` + 撤回变异 M1/M2/M3/M4 |
| FC-2 | 切片所有子视图与 `mut → ro` 降级透传 `dicts` 且维持 `mut` 不可误派 | `jrt.ts:6952`（`demote`）、`jrt.ts:4936`（`allocStack`）、`jrt.ts:9976`（`as_bytes`） | `D429_1`、`D429_3` |
| FC-3 | `str` / `String` / `literal` 走唯一边界通道，`str ↔ String` 拒绝并抛 `TypeConfusion` | `gen.ts:1501,5280`、`jrt.ts:6018,6472,9535,11190` | `D351_1`、`D351_2`、`D351_3` + 撤回变异 M5 |
| FC-4 | `recvNode` 保留 `typeof base === "string"` 防御兜底，内建返回表示满足白名单 | `jrt.ts`（`recvNode` + 下节内建普查表） | `D351_2`、`jrt_tests.ts` |
| FC-5 | 双后端与单态化层共用唯一 `blueprintContractKey` / `lookupFnBlueprintDecl`，严禁裸名注册/回退 | `sema/type_subst.ts:1264–1294`、`c99/context.ts`、`c99/emit_stmt.ts:1590,1786`、`lower/mono.ts:2213`、`js/gen.ts:2010,2150` | `D443_1`、`D443_2` + 撤回变异 M6b |
| FC-6 | `declOwner` 先查 `moduleByKey`，未命中不失败放行，真实孤儿在 check/run 双入口均报 `E0513` | `module/package.ts:1320–1325` | `D446_1`、`D446_2` + 撤回变异 M7 |
| FC-7 | `--all` 双后端仅枚举入口非泛型有体自由函数，排除依赖模块与 `.jni` `jenny_test` 辅助函数 | `jenny_cli.ts:729–780`、`c99/context.ts`、`c99/emit_stmt.ts:2644` | `D449_1`、`D449_2`、`D449_3` + 撤回变异 M8 |

### 3. `D351` 内建字符串返回表示普查表（第 0 步核对补充）

已逐一核查 `compiler/runtime/jrt.ts` 中所有声明返回 `str` / `String` / `literal` 的内建方法，均可通过新的严格 `coerce` 白名单，零 `TypeConfusion` 误抛：

| 声明返回类型 | 内建方法与 `jrt.ts` 位置 | 运行时返回表示 | 是否通过严格白名单 |
| :--- | :--- | :--- | :--- |
| `str` | `as_str()`（`:6505`）、`trim`/`trim_start`/`trim_end`/`slice`（`:9938–10016`）、`str.default()`（`:9392`）、`FaultCode.name()`（`:10507`）、`variant_name()`（`:10544`） | `View(sb !== null)` | 是（`str` 精确匹配） |
| `String` | `String.new`/`with_capacity`/`from_str`/`from_utf8`/`from_utf8_lossy`（`:8883–8894`）、`String.default()`（`:9391`）、`clearStr`（`:6573`）、`to_string`/`to_uppercase`/`to_lowercase`/`repeat`/`replace`/`sub_string`/`+`、`message()`/`declared_message()`（`:10514`，经 `litStr` 不带 `lit`）、`format()`（`:10523`） | `StrV`（无 `lit`） | 是（`String` 精确匹配） |
| `literal` | `get_literal()`/`create_literal()`（`:9898, 9903`）、`literal.default()`（已由 `litStr("")` 修正为 `literal("")`，`:9535`） | `StrV`（`lit: true`） | 是（`literal` 精确匹配且可退化至 `str`/`String`） |

### 4. 按口径变更的既有断言

1. **按 `D449` 口径变更的既有断言（第 0 步核对确认项 3）**：
   - `compiler/tests/sema/type_identity_tests.ts:118`（`d56_multimod`）：改为断言对 `case.jn` 跑 `--all` 仅执行 `case.jn` 入口函数（`1 项`），同时保留对 `a.jn` 与 `b.jn` 各自独立 `--all` 驱动同名函数 `mk`/`get` 的断言；
   - `compiler/tests/sema/type_identity_tests.ts:151`（`d66_dep_assoc`）：改为断言对 `case.jn` 跑 `--all` 仅执行入口函数（`1 项`），不再期待驱动依赖包辅助函数。
2. **按 `D351` 归一化口径调整的单元测试**：
   - `compiler/tests/runtime/jrt_tests.ts:3073–3091`：原用例拿 `String` 当未归一化不透明类型验证 `(i64, _)`，纳入 `String` 后改用 `MyOpaqueStruct` 测不透明元组，并新增断言 `normalizeSlotTy("tup<i64,String>") === "(i64, String)"`。
3. **顺手同步基线 `f062e498b` 引入的两处既有测试数硬编码漂移**：
   - `compiler/tests/c99/p1b_codegen_tests.ts:863–875`：从硬编码 `2` 改为按 `prep.blueprintFiles` 动态统计 `BlueprintTestBlock`/`BlueprintAssert`（基线 `f062e498b` 将 `library/std/mem/mod.jni` 从 1 项扩至 3 项，合计 4 项）；
   - `compiler/tests/runtime/exec_tests.ts:9502–9505`：从硬编码 `通过 1，未通过 0` 改为正则匹配 `run：N 项，通过 N，未通过 0` 且 `N >= 1`。

### 5. 提交记录

- `e63cc8d5b`：第 0 步设计卡、基线探针（`docs/tests/2026-12-11_std_bugfix_1_step0/`）与新台账 `D450` 登记；
- `2e5634c3d`：5 项主修复实现、`compiler/tests/c99/std_bugfix_1_tests.ts`（13 项，接入 E49 T17）、`type_identity_tests.ts`/`jrt_tests.ts`/`p1b_codegen_tests.ts` 同步、`docs/ledger/compiler.md` 5 项状态推进至 `待验收`、批次 `fuzz_seeds.json` 写入种子 `331177000`；
- `77d1aa791`：同步 `exec_tests.ts:9504` 对 `std.mem` 冻结蓝图测试数的断言；
- `fb8270812`：收紧 `mapArr` 失败关闭、补齐 `to_le_bytes`/`to_be_bytes` 的 `u8` 字典并加强 `D429_1` 撤回靶标；
- `a84abc62b`：`D429_1` 改用右值 `ConstructExpr` 切片直调锁定 M2 撤回靶标（最终代码态）；
- 本文档收口提交（仅改任务日志与交接单完成情况汇总）。

### 6. 验证与实测数字（全部基于最终代码提交 `a84abc62b`）

1. **G2 红测基线（实施前）**：
   - `compiler/tests/c99/std_bugfix_1_tests.ts` 13 项用例在修改编译器前运行：**12 / 13 真实转红**（仅基线既有反例 `D446_2` 通过）。
2. **新增双后端套件与 5 项原始探针**：
   - `cd compiler && node tests/c99/std_bugfix_1_tests.ts`：**13 / 13 通过**（`D429_1..3`、`D351_1..3`、`D443_1..2`、`D446_1..2`、`D449_1..3`，均含 `jenny check` 0 诊断前置与 `jrt` ↔ `C99` 1:1 对拍及 0 活块泄漏）；
   - 5 项原始台账探针 + 2 份 Step 0 探针（`str_lit_dispatch.jn` 5/5 1:1、`slice_sources.jn` 2/2 1:1）全部通过。
3. **主控提交态门禁（`node tools/orchestrator.ts verify` on `a84abc62b`）**：
   - **通过（耗时 671.8s，已由主控入账）**；
   - `preflight`：通过；`impact_scan`：预测外差异 **0**；
   - `regress`：**50 / 50 通过**（含 E16 规范语料、E20 `exec_tests` 201/201、E23/E24 健全性缺陷 0/0、E37 模块态清洁、E48 18/18、E49 17/17 含 T17、E50 76/76 + GCC）；
   - `regress --catalog`：**一致**。
4. **敏感入口交叉校验（`cd compiler && node tools/spec_corpus.ts --cross-check` on `a84abc62b`）**：
   - `3238 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条差异 0`，耗时 121.4 秒。
5. **新种子 Fuzz 差分（批次号段首号 `331177000`，已登记至 `docs/orchestrator/batches/B-20261211-std-bugfix-1/fuzz_seeds.json`）**：
   - `cd compiler && node tools/fuzz.ts --n 3000 --seed 331177000 --show 0`：语料种子 2824、变异体 2090（跳过 910）、参考执行累计 443010 步、变异后不可达语句变多 0、接受 317（干净 228，未验证 89，**健全性缺陷 0（内存）/ 0（类型）**）、拒绝 1773、**审计缺陷 0**。
6. **补丁指标普查（`python3 docs/tests/patch_census.py`，导出 `a84abc62b` vs `develop`）**：
   - `develop` 基准：`S=98 F=41 T=5 R=214 W=161 K=32 G=13`；
   - `a84abc62b` 当前：`S=98 F=41 T=5 R=214 W=161 K=32 G=13`；
   - **7 项增减全为 0（`ΔS=0, ΔF=0, ΔT=0, ΔR=0, ΔW=0, ΔK=0, ΔG=0`）**。
7. **撤回变异实测（在 `git archive a84abc62b` 导出副本上逐项执行，8 / 8 检出转红）**：
   - `M1`（撤回 `gen.ts` `ArrayLitExpr` `elemDict`）：转红（`FAIL D429_1`）；
   - `M2`（撤回 `gen.ts` `ConstructExpr(ArrayHead)` `elemDict`）：转红（`FAIL D429_1`）；
   - `M3`（撤回 `gen.ts` `coerce(TypeArray)` `elemDict`）：转红（`FAIL D429_1` / `D429_2` / `D443_2`）；
   - `M4`（撤回 `gen.ts` `NewExpr(stack)` `elemDict`）：转红（`FAIL D429_3`）；
   - `M5`（撤回 `jrt.ts` `literal()` `lit: true`）：转红（`FAIL D429_2` / `D429_3` / `D351_1`）；
   - `M6b`（撤回 `sema/type_subst.ts` 自由函数键改回裸名）：转红（`FAIL D443_1`）；
   - `M7`（撤回 `module/package.ts` `declOwner` 先查 `moduleByKey`）：转红（`FAIL D446_1` / `D446_2`）；
   - `M8`（撤回 `jenny_cli.ts` `--all` `entryFiles` 过滤）：转红（`FAIL D449_1` / `D449_3`）。

### 7. 没做 / 交接

- `arena []T` / `arena(mut) []T` 视图缺失元素字典已登记 [`D450`](../../ledger/compiler.md#d450)，不在本单范围，留作后续专项处理；
- `D448`、`D400`/`D401`、`D350` 均按交接单“不做什么”原样未动；
- 5 项台账（`D351`、`D429`、`D443`、`D446`、`D449`）状态已推进至 `待验收`，请独立验收线对 5 项复核留出探针、撤回变异与 `regress --full` 并最终收口台账状态。
