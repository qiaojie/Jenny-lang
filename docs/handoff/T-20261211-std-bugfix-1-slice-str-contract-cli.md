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
