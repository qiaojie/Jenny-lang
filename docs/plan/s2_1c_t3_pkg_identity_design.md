# S2.1c T3a 结构设计卡：跨包模块身份键（`D60`）

- **状态**：草案（自检通过，待 `claude-acceptance` 独立评审）
- **任务 ID**：`T-20261111-s2-1c-t3a-pkg-identity-design`（设计，执行方：`antigravity`）→ 下游实现：`T-20261111-s2-1c-t3b-pkg-identity-impl`（执行方：`claude-code`）
- **来源**：[`s2_1c_retro_landing_plan.md`](./s2_1c_retro_landing_plan.md) §2.1 `T3a` / `T3b`；[`2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md) 台账 `D60` 行；流程依据 [`s2_1_retrospective_and_improvement_draft.md`](./s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 2 条（结构设计卡四要素）
- **基线提交**：`develop` @ `d1bc7799`（行号与实测探针均锚定此提交；**`T4` 漂移提示见 §7**：`T4` 将先于 `T3b` 修改 `resolver.ts`、`decl_check.ts`、`gen.ts`，`T3b` 实施前须按 §7 对照最新 `HEAD` 复核行号）
- **范围边界**：
  - **本设计解决**：(a) `PkgModKey` 与 `DeclKey` 纳入 `pkg_id`；(b) `import` 按调用方包各自的 `Tapestry.toml` `[dependencies]` 局部别名命名空间严格隔离解析；(c) 同包内重复 `module` 路径与配对头不一致报错。
  - **明确不碰**：结构体字段默认可见性与跨模块构造/解构规则（`D61`，归 `T7`）；在 `§9` 待裁定项拍板前不修改现行规范与生成物；禁止“先裸模块路径后重写”的过渡桥接或新增模块级全局可变侧信道。

---

## 1. 基线定位与可复现实验（`HEAD = d1bc7799`）

在 `d1bc7799` 上，`S2.1b-4`（[`s2_1b_4_d56_type_identity_design.md`](./archive/s2_1b_4_d56_type_identity_design.md)）把名义身份从裸末段名收口到了 `<模块路径>:<声明名>`，但模块键本身仍丢掉了 `pkg_id`，且装载器与名字解析共用扁平全局 `byPath` 表，导致以下三类根因缺陷（均已在 `d1bc7799` 上用 `node compiler/src/jenny.ts` 实测复现）：

### 1.1 根因定位表（`d1bc7799` 精确行号）

| 子问题 | 代码位置（`d1bc7799`） | 现行实现 | 导致的故障 |
| :--- | :--- | :--- | :--- |
| **(a1) `Core` 模块键无 `pkg_id`** | [`compiler/src/core/ast.ts`](../../compiler/src/core/ast.ts) L170–L177 | `moduleKeyOf(file)` 仅返回 `file.module.path.join(".")` 或 `"<main>"`；`declKeyOf(modKey, name)` 生成 `<mod_path>:<name>` | 两个不同包同写 `module json` 时，`DeclKey` 同为 `"json:Value"`，全管线类型表、函数表、方法表、孤儿规则全部碰撞 |
| **(a2) 装载器全局 `byPath` 首包覆盖** | [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts) L77、L589、L601–L612 | `LoadedPackage.byPath: Map<string, LoadedModule>` 全局唯一且 `!byPath.has(m.module)` 先到先得 | 后装载包的同名模块在 `byPath` 中被静默丢弃；`declOwner`（L818–L827）按裸 `mod` 反查 `pkg.byPath`，导致孤儿规则 `E0513` 被跨包同名模块欺骗绕过 |
| **(a3) `typeid<T>()` 硬编码 `<main>::`** | [`compiler/src/sema/type_id.ts`](../../compiler/src/sema/type_id.ts) L773–L779 | `canonicalTypeParts` 把非 `<main>` 的 `keyed.mod` 一律拼成 `<main>::${keyed.mod}` | 偏离 [`next/01`](../design/specs/next/01_traits_and_generics.md) §2.2 的 `<pkg_id>::<mod_path>`；跨包同名模块同类型名产生相同 64 位 `typeid`（触发假 `E0341` 或运行期 `TypeConfusion` 漏检）；且 [`gen.ts`](../../compiler/src/backend/js/gen.ts) L89–L90 `dictTmpl` 剥掉了 `TypeName.declKey` |
| **(a4) `jenny run` 丢弃包图身份** | [`compiler/src/jenny.ts`](../../compiler/src/jenny.ts) L161–L174；[`stamp_package.ts`](../../compiler/src/resolve/stamp_package.ts) L36–L46 | `cmdRun` 调 `loadPackage` 后只取文件路径重跑 `parseSource` → `stampInputs`，把所有文件塞进单一伪包 `current: "<gen>"` | 多包执行时既丢失每包 `pkg_id`，也丢失每包 `[dependencies]` 别名映射；同名模块结构体与函数在 `gen.ts` 互相覆盖 |
| **(b1) 依赖目录与模块表跨包泄漏** | [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts) L546、L659、L719–L731 | `depDirs: Map<string, string>` 在整棵装载闭包上全局共享，且 `!depDirs.has(e.name)` 只保留首个同名别名 | ① 传递依赖泄漏：`A -> B -> C` 中 `A` 未声明 `C` 却可直接 `import c`；② 菱形局部别名冲突：`B1` 的 `util -> ux` 覆盖 `B2` 的 `util -> uy`；③ 绕过局部别名：声明 `acme_json = { path = ... }` 却可直接 `import json` |
| **(b2) `[dependencies]` 局部别名与内部 `module` 头脱节** | [`compiler/src/resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) L50–L62、L189–L225 | `ModulePaths.byPath` 只按被调文件自身的 `f.module.path.join(".")` 建扁平表，不知道调用方 `[dependencies]` 的 `<local_alias> -> targetPkg` 映射 | 调用方写 `acme_json = { path = "./deps/acme" }`（被调包内部 `module json`）并 `import acme_json` 时，`!this.byPath.has("acme_json")` 误判为**未装载外部模块（`unloaded`）**，对已装载本地路径包完全跳过签名/类型检查，`jenny run` 则报槽未初始化 |
| **(b3) 跨模块 `FlowImpl` 按裸名建表** | [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts) L60–L83；[`borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts) L1204–L1212 | `externalImpls` 按裸 `it.name`、`shortMod.name`、`dep.module.name` 登记；`depImpl` 用调用方而非 `dep` 自身的模块表打标 | 跨包同名模块同名函数时借用摘要互相覆盖；通过 `[dependencies]` 别名调用时命不中 `FlowImpl` |
| **(c1) 同包重复 `module` 与 `[modules]` 重复键静默吞掉** | [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts) L329–L365、L468–L512、L601；[`module_paths.ts`](../../compiler/src/resolve/module_paths.ts) L61 | `parseTapestry` 对重复键直接 `Map.set` 覆盖；`parsePairedModule` 用 `.jn` 的 `ModuleDecl` 静默覆盖 `.jni` 的不一致 `ModuleDecl`；同包两个文件 stem 声明同一 `module` 路径时 `!byPath.has` 静默丢弃后者 | 同包模块重名、`[modules]` 重复键、配对 `.jni`/`.jn` 顶部 `module` 不一致均不报编译错误（或误报下游 `E0347`） |

### 1.2 实测复现探针与输出摘要（`d1bc7799`）

在临时目录 `$D` 构造对应包结构后，于仓库根目录执行 `node compiler/src/jenny.ts check <入口>` 与 `node compiler/src/jenny.ts run <入口> --fn main` 的实测命令与逐字输出如下：

1. **探针 `P1a_bogus`（已装载依赖设局部别名却被当成未装载外部包放行）**：
   - 结构：`$D/Tapestry.toml` 声明 `[package] name = "@test/app"` 与 `[dependencies] acme_json = { path = "./deps/acme" }`；`$D/deps/acme`（`[package] name = "@acme/json"`）含配对 `mod.jni` + `mod.jn`（`module json`，仅声明 `pub struct Value { pub a: i64 }` 与 `pub fn consume(v: Value) -> i64`）；`$D/mod.jni` + `$D/mod.jn`（`module app`）写 `import acme_json` 并调不存在的 `val x: i64 = acme_json.nonexistent_fn(123, true)`。
   - 命令与 `d1bc7799` 实测输出：
     - `node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`（因 `ModulePaths.byPath` 只登记了 `"json"`，查不到 `"acme_json"`，静默降级为 `unloaded` 外部调用全盘放行）。
2. **探针 `P1b_typed` & `P1c`（两依赖包同为 `module json` 时运行期崩溃 / 字段串台）**：
   - 结构：`@test/app` 同时声明 `acme_json = { path = "./deps/acme" }`（`module json`，`pub struct Value { pub a: i64 }`，`pub fn parse() -> Value`）与 `simd_json = { path = "./deps/simd" }`（`module json`，`pub struct Value { pub b: bool }`，`pub fn parse() -> Value`）。
   - 命令与 `d1bc7799` 实测输出：
     - `P1b_typed`（`mod.jn` 写 `val av: acme_json.Value = acme_json.parse()` 与 `val sv: simd_json.Value = simd_json.parse()`）：`node compiler/src/jenny.ts run "$D/mod.jn" --fn main` → **`exit 1`**，stdout：`✗ main：violation  [READ_UNINIT] 槽 sv 未初始化 @.../mod.jn:8:19`；
     - `P1c`（入口经 `loadPackage` 装载两包 `deps/acme/mod.jn` 与 `deps/simd/mod.jn` 进入 `gen.ts`）：`node compiler/src/jenny.ts run "$D/good.jn" --fn main` → **`exit 1`**，stdout：`◇ 不可执行：parse：构造不完整：缺字段 b（.../deps/acme/mod.jn:3）`（`simd` 的 `json:Value` 覆盖了 `acme` 的 `json:Value`）。
3. **探针 `P1d`（菱形依赖同模块名导致跨包类型混淆零诊断放行）**：
   - 结构：`app` 依赖 `mida` 与 `midb`；`mida` 依赖 `json = { path = "../acme" }` 并导出 `pub fn make_a() -> json.Value`；`midb` 依赖 `json = { path = "../simd" }` 并导出 `pub fn take_b(v: json.Value) -> i64`；`app/mod.jn` 调用 `return midb.take_b(mida.make_a())`。
   - 命令与 `d1bc7799` 实测输出：
     - `node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`（`@acme/json` 的 `Value { a: i64 }` 传入期望 `@simd/json` 之 `Value { b: bool }` 的形参，因两者 `DeclKey` 同为 `"json:Value"` 被判同型）。
4. **探针 `P3a` & `P3c`（传递依赖越权导入与局部别名绕过均零诊断放行）**：
   - `P3a`（`app -> mid -> leaf`，`app/Tapestry.toml` 未声明 `leaf`，`app/mod.jn` 直接 `import leaf` 并构造 `leaf.Secret`、调 `leaf.secret()`）：`node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`
   - `P3c`（`app/Tapestry.toml` 仅声明 `acme_json = { path = "./deps/acme" }`，`app/mod.jn` 绕过别名写 `import json` 与 `val v: json.Value = json.parse()`）：`node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`
5. **探针 `P4a` / `P4b` / `P4c`（同包重复模块与配对头不一致）**：
   - `P4a`（同包下 `a1.jni`+`a1.jn` 与 `a2.jni`+`a2.jn` 均声明 `module app.dup`）：`node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`（`a2` 被 `!byPath.has` 静默丢弃）。
   - `P4b`（`Tapestry.toml` `[modules]` 重复写 `"dup" = "src_a"` 与 `"dup" = "src_b"`）：`node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`
   - `P4c`（`sub.jni` 写 `module app.sub` 而 `sub.jn` 写 `module app.other`）：`node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 1`**，stderr：`[E0347_UNDECLARED_NAME] 包 \`app\` 里没有模块 \`sub\``（`.jn` 静默覆盖 `.jni` 的 `ModuleDecl`，未报配对不一致）。
6. **探针 `P5`（跨包同名 `module json` 绕过孤儿规则 `E0513`）**：
   - 结构：根包 `@evil/json`（`mod.jni`+`mod.jn` 为 `module json`）依赖 `victim_json = { path = "./deps/victim" }`（`@victim/json`，`mod.jni`+`mod.jn` 为 `module json`，定义 `pub trait Safe`）。根包 `mod.jn` 写 `import victim_json.{Safe}` 与 `impl Safe for i64`。
   - 命令与 `d1bc7799` 实测输出：
     - `node compiler/src/jenny.ts check "$D/mod.jn"` → **`exit 0`**，stdout：`check：零诊断通过。`（`declOwner("json:Safe", pkg)` 在 `pkg.byPath` 中命中根包自身的 `module json`，误判 `Safe` 为本地 Trait，`E0513` 漏报）。

---

## 2. 统一结构设计

### 2.1 三层身份模型：`PkgId`、`PkgModKey`、`DeclKey`

严格对齐 [`surface/02`](../design/specs/surface/02_modules_and_blueprint.md) §4.2–§4.3、[`P-13`](../design/specs/proposal/package_and_module_system_proposal.md) §2.5 与 [`next/01`](../design/specs/next/01_traits_and_generics.md) §2.2，全编译器只保留**唯一一套**身份编码：

1. **包实例标识 `PkgId`（`module/package.ts` 唯一铸造）**：
   - **无清单单文件模式**（未找到 `Tapestry.toml`，或单元测试直接调用 `checkModule(ast)`）：`pkgId = ""`（空串，表示无包容器）。
   - **标准库包**（`library/std/Tapestry.toml`）：`pkgId = "std"`（标准库是保留包名，固定为 `"std"` 使 `std` 类型身份跨机器恒定）。
   - **本地路径包**（含根包与 `[dependencies]` 中的 `path` 依赖）：`pkgId = "path:" + normalizeSlashes(realpathSync.native(pkgDir))`（统一正斜杠 `/`；Windows 盘符统一小写如 `path:f:/projects/jenny/app`，消除大小写与反斜杠差异，同时保持 `T29` 同 `[package].name` 不同目录包的绝对隔离；关于 `typeid<T>()` 散列输入的机器可移植性见 §9 `R3`）。
2. **包级模块键 `PkgModKey`（对齐 `next/01` §2.2 `<pkg_id>::<mod_path>`）**：
   - 有包模式（`pkgId !== ""`）：
     $$\text{PkgModKey} = \text{pkgId} + \text{"::"} + \text{modPath}$$
     其中 `modPath` 为文件顶部 `module` 路径（点分，如 `json`、`json.parser`）；若包内入口/测试文件省略了 `module` 声明（如语料 `E0317-N6/case.jn`），`modPath` 取 `"<main>"`，即 `<pkgId>::<main>`，绝不与另一包的无头入口碰撞。
   - 无清单单文件模式（`pkgId === ""`）：
     - 无 `module` 头：`"<main>"`（保持 `E0341-N1.jn` 的 64 位 FNV-1a 碰撞基线不变）；
     - 有 `module m.n` 头：`"m.n"`（在 `type_id.ts` 中无 `"::"` 时按既有规则补 `"<main>::m.n"`）。
3. **声明身份键 `DeclKey`（`core/ast.ts` 唯一构造函数 `declKeyOf`）**：
   - 预导入内建名（`PRELUDE_BUILTIN_NAMES` / 标量）：裸名（如 `"Vec"`、`"i64"`，节点 `declKey === undefined`）。
   - 已装载模块声明：
     $$\text{DeclKey} = \text{declKeyOf}(\text{pkgModKey},\ \text{declName}) = \text{`\${pkgModKey}:\${declName}`}$$
     例如 `"path:f:/.../deps/acme::json:Value"`、`"std::std.io:IoError"`、`"<main>:Point"`。
     **代数切分不变量**：Jenny 标识符 `<declName>` 只含 `[A-Za-z0-9_]`，**绝不含 `:` 或 `.`**。因此任何已装载 `DeclKey` 用 **`lastIndexOf(":")`** 切分是严格双射：左侧恒为完整 `PkgModKey`（即使 `PkgId` 内含 `path:`、`f:`、`::`），右侧恒为 `<declName>`；再对 `PkgModKey` 用 `indexOf("::")` 即可无损拆出 `(pkgId, modPath)`。
   - 未装载外部模块引用（仅限无清单单文件模式的外部路径如 `import geo.shapes`，或 `Tapestry.toml` 中已声明但无本地 `path` 的注册中心/Git 依赖如 `ext = "1.0.0"`）：
     $$\text{UnloadedKey} = \text{`?\${scopeTag}\${canonicalImportMod}.\${declName}`}$$
     其中无清单模式下 `scopeTag = ""`（保持 `"?geo.shapes.Point"` 与现有 `E0345-P27`/`N75` 完全一致）；有包模式下 `scopeTag = "${callerPkgId}::"`（如 `"?path:.../app::ext.sub.Thing"`，使不同包各自声明的同名未装载依赖别名互不串台）。

### 2.2 `Core.ModuleFile` 原生携带模块身份，消除平行表

为避免在 7 个下游阶段各自传参拼装 `pkgId`：
- 在 [`compiler/src/core/ast.ts`](../../compiler/src/core/ast.ts) 的 `ModuleFile` 上增加可选只读元数据字段 `readonly pkgModKey?: string` 与 `readonly pkgId?: string`，并将 `"pkgModKey"`、`"pkgId"` 加入 `NON_CHILD_KEYS`（不参与子表达式递归遍历与 `dictTmpl` AST 剥离）。
- 在 `loadPackage`（`module/package.ts`）装载出每个 `LoadedModule` 时，由唯一入口 `stampModuleIdentity(coreOf(m.file), m.pkgId, m.pkgModKey)` 直接写入 `Core.ModuleFile`。
- `moduleKeyOf(file: ModuleFile)`（`core/ast.ts:170`）定义为：
  ```ts
  export function moduleKeyOf(file: ModuleFile): string {
    if (file.pkgModKey !== undefined) return file.pkgModKey;
    return file.module !== null ? file.module.path.join(".") : "<main>";
  }
  ```
- `modKeyIn(f: ModuleFile, headKey: string)`（`verify/type_names.ts:58`）定义为：若 `f.pkgModKey !== undefined` 直接返回 `f.pkgModKey`（因 `loadPackage` 中配对 `.jni` 已与宿主模块同享 `pkgModKey`）；仅在单文件未打标场景下对无 `module` 头配对段回退 `headKey`。
- **结构收益**：`resolver`、`type_names`、`decl_check.buildIndex`、`borrow_cfg/build`、`effect_inferencer`、`gen` 全部继续通过单一 `moduleKeyOf(file)` 获取模块键，零旁注表、零平行裸路径表。

### 2.3 每包独立的 `PackageCatalog` 与 `[dependencies]` 局部别名作用域（解决 `D60 (b)`）

彻底删除 `LoadedPackage.byPath: Map<string, LoadedModule>` 与 `loadPackage` 内的全局 `depDirs: Map<string, string>`，替换为按 `PkgId` 分桶的显式目录结构：

1. **单包目录 `PkgCatalog`（每个 `PkgId` 一份）**：
   - `pkgId: string`、`pkgDir: string`、`rawPkgName: string | null`（如 `"@acme/json"`）、`shortName: string`（取 `rawPkgName` 中 `/` 后的末段 `"json"`；清单省略 `[package].name` 时取目录基名，兼容 `E0513-N1` 等既有夹具）。
   - `rootModule: LoadedModule | null`：包根目录下的门面根模块（`mod.jni`/`mod.jn` 或 `pkg.jni`/`pkg.jn`，或 `modulePath === shortName` 的根模块）。
   - `ownByModPath: ReadonlyMap<string, LoadedModule>`：本包自有模块按其文件顶部 `m.module` 的映射（供同包内部导入，含 `module <short>.<sub>` 及 `surface/02` §4.2 允许的包内相对子路径 `module <sub>`，兼容 `E0504-P2`、`T26`）。
   - `submodules: ReadonlyMap<string, { readonly mod: LoadedModule; readonly vis: "pub" | "pkg" }>`：本包供外部按 `<alias>.<subPath>` 访问的逻辑子模块表。键 `subPath` 为剥去本包前缀 `<shortName>.` 后的相对逻辑路径（若 `[modules]` 显式声明了键 `k`，同时登记剥去前缀后的相对键；兼容 `T29` 中 `[package] name = "spoof"` + `[modules] api = ...` 的写法）。可见性遵循 `surface/02` §4.2：显式 `[modules]` 取其 `vis`，根模块门面为 `"pub"`，其余子模块由根门面 `pub mod` / `pub import` 决定是否对外 `"pub"`。
   - `depAliases: ReadonlyMap<string, DepTarget>`：**仅含本包自身 `Tapestry.toml` `[dependencies]` 声明的键**！其中：
     ```ts
     type DepTarget =
       | { readonly kind: "loaded"; readonly targetPkgId: string }
       | { readonly kind: "unloaded"; readonly rawSpec: string }; // 仅声明了 version/git 等无本地 path 的外部依赖
     ```
2. **调用方包 `P` 内 `import <seg0>.<rest...>` 的唯一解析规则（`package.ts` 构边与 `ModulePaths` 共享同一纯函数 `resolveImportInPkg`）**：
   - **分支 1（`seg0 === "std"`）**：目标包固定为 `std` 目录（`pkgId = "std"`），在 `std` 的 `ownByModPath` 中查 `"std." + rest.join(".")`（1 段 `import std` 按既有规则报不存在模块 `E0347`）。
   - **分支 2（`P.depAliases.has(seg0)`）**：命中 `P` 自身 `[dependencies]` 中的局部别名 `<alias> = seg0`：
     - 若 `target.kind === "unloaded"`：返回 `{ kind: "unloaded", unloadedPrefix: "?${P.pkgId}::${path.join(".")}" }`；
     - 若 `target.kind === "loaded"`，取出被调包目录 `D = catalogs.get(target.targetPkgId)!`：
       - `rest.length === 0`（`import <alias>` 或 `import <alias>.{...}`）：定位 `D.rootModule`（不存在根门面则报 `E0347`）；
       - `rest.length > 0`（`import <alias>.<subPath>`）：在 **`D.submodules` 内部**查 `subPath = rest.join(".")`：
         - 不存在 → 报 `E0347`（`包 \`${seg0}\` 里没有模块 \`${subPath}\``）；
         - 存在但 `vis !== "pub"` → 报 `E0504`（跨包导入未导出模块，对齐 `E0504-N1`、`T28`）；
         - 存在且 `vis === "pub"` → 命中 `D` 的该 `LoadedModule`！
     - **关键隔离性**：无论 `D` 内部 `module` 头写的是 `module json` 还是 `module foo`，调用方 `P` 只认自己的别名 `acme_json`；同时 `D` 自己的依赖绝不会出现在 `P.depAliases` 中！
   - **分支 3（`seg0 !== "std"` 且 `!P.depAliases.has(seg0)`）**：
     - 若当前处于**有清单包模式**（`P !== null`）：**只查 `P.ownByModPath.get(path.join("."))`**（同包模块互见，`pkg` 与 `pub` 均可见）：
       - 命中 → 返回同包模块；
       - 未命中 → **Fail-Closed 直接报 `E0347`**（见 §5 防线 `FC-1` 与 §9 `R2`）！绝不回退去查其他包的模块，也绝不把未在 `[dependencies]` 声明的名字当成 `unloaded` 放行（彻底封死探针 `P3a` 传递依赖越权与 `P3c` 绕过局部别名）。
     - 若当前处于**无清单单文件模式**（`P === null`）：1 段 `import x` 由 `checkModuleGraph` 报 `E0504`（保持 `T27`）；2 段及以上 `import geo.shapes` 返回 `kind: "unloaded"`（保持 `E0345-P27`/`N75`、`E0350-*` 单文件外部模块语料 100% 兼容）。

### 2.4 同包重复 `module` 路径与配对一致性校验（解决 `D60 (c)`）

在 `module/package.ts` 的两个精确入口做前置硬拦截，产出的诊断并入 `LoadedPackage.manifestDiags`（随 `checkFile` / `jenny check` 统一输出）：

1. **`parseTapestry`（`package.ts:329`）**：
   - 解析 `[modules]` 与 `[dependencies]`、`[ffi]` 表时检测重复键；`[modules]` 出现重复逻辑模块键，或两个不同键指向同一物理文件对时，硬报 **`E0514_INVALID_PACKAGE_MANIFEST`**（依据 [`surface/02`](../design/specs/surface/02_modules_and_blueprint.md) §4.2 L61）。
2. **`parsePairedModule` 与单包扫描登记（`package.ts:468–612`）**：
   - **配对头一致性**：同一文件对 `<stem>.jni` 与 `<stem>.jn` 双方均写了 `module` 声明但路径不一致时（探针 `P4c`），不再用 `.jn` 静默覆盖 `.jni`，直接记录诊断（建议码号 `E0501`，见 §9 `R1`）。
   - **`[modules]` 键与文件顶部 `module` 头一致性**：若文件由 `[modules]` 显式映射为逻辑模块 `<key>`，而文件顶部写了与之冲突的 `module` 路径（既不等于 `<shortName>.<key>` 也不等于相对 `<key>`，且非 `T29` 式后缀匹配 `<any>.<key>`——见下注），记录诊断（建议码号 `E0501`，见 §9 `R1`）。
     > *兼容注记*：既有单测 `T29`（`flow_summary_tests.ts:406-410`）在 `dep/Tapestry.toml` 写了 `[package] name = "spoof"`、`[modules] api = { path = "api.jn", vis = "pub" }`，而 `dep/api.jn` 写了 `module dep.api`。校验逻辑需明确：若 `R1` 拍板严格按 `P-13` §2.3 要求顶部 `module` 只能是 `spoof.api` 或相对 `api`，则在 `T3b` 同步把 `T29` 夹具的 `dep/api.jn` 第 1 行更正为 `module spoof.api`（该单测测的是 `E0504` + `E0513`，修夹具头不影响其测试意图）。
   - **同包多文件 stem 重复 `module` 路径（探针 `P4a`）**：在构建单个包 `P` 的 `ownByModPath` 时，维护 `seenInPkg: Map<string, LoadedModule>`。若包 `P` 内两个不同物理文件对（`m1.stem !== m2.stem`）解析出相同的非空逻辑模块路径 `m.module`，在后出现的文件 `ModuleDecl.span` 上硬报重复模块错误（候选码号见 §9 `R1`），绝不静默丢弃。

### 2.5 `displayName` 同名模块诊断消歧与 `gen.ts` 标识符双射

1. **`verify/type_names.ts` 的 `displayName`**：
   - `installNameTable(files, extraKeys, pkgLabels?)` 在建立 `activeNames` 时，同时统计同一 `(modPath, declName)` 是否出现在多个不同 `pkgId` 中：
     - **不同 `modPath`**（如 `std::std.io:IoError` vs `<main>:IoError`，或同包 `app.a:Token` vs `app.b:Token`）：显示格式仍为 `std.io.IoError`、`IoError（本模块）`、`app.a.Token`——**与现有 `D56` 全部诊断字面保持 100% 一致，且绝不把本机绝对路径 `path:f:/...` 泄漏进用户错误消息**；
     - **跨包同 `modPath` 且同 `declName`**（如 `@acme/json` 与 `@simd/json` 均为 `module json` 且各有 `struct Value`）：`displayName` 自动附加包可读标签（优先取调用方包 `[dependencies]` 中的局部别名如 `acme_json`，否则取被调包 `[package].name` 如 `@acme/json`，兜底取目录基名），渲染为 `@acme/json::json.Value` vs `@simd/json::json.Value`（或 `acme_json.Value` vs `simd_json.Value`），彻底杜绝 `需要 json.Value，实际是 json.Value` 的不可读诊断。
2. **`backend/js/gen.ts` 的 `ident(name)` 双射化**：
   - 现行 `ident`（`gen.ts:182`）仅做 `name.replace(/[^A-Za-z0-9_]/g, "_")`，当 `uname` 含 `~`、`path:`、`/`、`-` 时，`/a/b` 与 `/a_b` 会撞成同一 JS 标识符。
   - 改为：若 `name` 全为 `[A-Za-z0-9_]` 原样返回；一旦含非标识符字符（如 `Value~path:...`），返回 `${sanitized}_${fnv1a32Hex(name)}`（追加 8 位确定性十六进制摘要），从代数上保证不同 `uname` 生成的 JS 函数/方法符号名 100% 不碰撞。

---

## 3. 全管线消费方逐段核查（Full Pipeline Consumer Audit）

对照 [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1 全部管线阶段与周边工具逐一核查，确保无任何平行裸模块路径表残留：

| 管线阶段 / 文件 | `d1bc7799` 现状与行号 | 新设计下的生产 / 消费方式 | 是否残留裸模块表 |
| :--- | :--- | :--- | :--- |
| **前端词法 / 解析 / 门禁**<br>`frontend/*` | 不接触跨文件模块身份 | 不变 | 否 |
| **Surface → Core 降级**<br>[`core/lower.ts`](../../compiler/src/core/lower.ts) L21–L30 | `coreOf(sfile)` WeakMap 1:1 缓存 `Core.ModuleFile` | `Core.ModuleFile` 新增可选 `pkgId` / `pkgModKey`（列入 `NON_CHILD_KEYS`）；`loadPackage` 对 `coreOf(m.file)` 原地盖章，后续所有 `coreOf(m.file)` 读者拿到同一带身份实例 | 否 |
| **Core 身份原语**<br>[`core/ast.ts`](../../compiler/src/core/ast.ts) L170–L192 | `moduleKeyOf` 只读 `file.module`；`declKeyOf` 拼 `${modKey}:${name}` | `moduleKeyOf` 优先返回 `file.pkgModKey`；新增 `splitDeclKey(dk)` 统一用 `lastIndexOf(":")` 拆分 `(modKey, name)`，供全仓复用 | 否 |
| **包与模块装载器**<br>[`module/package.ts`](../../compiler/src/module/package.ts) L69–L89、L533–L841 | 全局 `byPath`、全局 `depDirs`；`declOwner`（L822）用 `indexOf(":")` + `pkg.byPath.get(mod)` | 删除 `LoadedPackage.byPath` 与全局 `depDirs`；改为 `catalogs: ReadonlyMap<PkgId, PkgCatalog>` 与 `moduleByKey: ReadonlyMap<PkgModKey, LoadedModule>`；`scanEdges` 按所属包的 `PkgCatalog` 解析；`checkOrphanImpls` 的 `declOwner` 从 `DeclKey` 直接提取 `pkgId` 比较 `pkg.rootPkgId`（修复探针 `P5`） | **已根除** |
| **包级打标入口**<br>[`resolve/stamp_package.ts`](../../compiler/src/resolve/stamp_package.ts) L21–L46 | `stampPackage` 传全局扁平 `loaded` 给 `ModulePaths`；`stampInputs` 传伪包 `<gen>` | `stampPackage(pkg)` 对每个模块 `m` 传入 `scopeForPkg(pkg, m.pkgId)` 构造每包隔离的 `ModulePaths`；`stampInputs` 接收可选 `LoadedPackage`（由 `jenny.ts` / `corpus.ts` 传入），多包执行时复用真实 `pkg` 作用域而非扁平 `<gen>` | **已根除** |
| **模块路径与可见性解析**<br>[`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) L20–L262 | `this.byPath` 扁平表；`ModuleMember` 仅存裸 `modPath`；`keyOfMember` 用 `modPath` 拼 `DeclKey` | 构造器改为接收调用方包的 `PackageScope`（`currentPkgId`、`catalogs`）；`ModuleMember` 新增 `readonly modKey: string`（即目标声明所在模块的 `PkgModKey`，穿透 `pub import` 后仍保留真实定义模块的 `PkgModKey`！）；`keyOfMember` 用 `declKeyOf(m.modKey, m.name)` | **已根除** |
| **名字解析器**<br>[`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) L168–L250、L564–L765 | 本文件符号用 `moduleKeyOf(file)`；跨模块用 `paths.keyOfMember` / `moduleKeyOf(r.mod)` | 因 `moduleKeyOf(file)` 与 `ModuleMember.modKey` 均已升级为 `PkgModKey`，`TypeName.declKey`、`TypeName.declSegs`、`IdentExpr.declKey`、`FieldExpr.declKey` 自动写入 `<pkg_id>::<mod_path>:<name>`；导入别名绑定（`import acme_json`）将 `"acme_json"` 绑到目标 `LoadedModule` | 否 |
| **唯一名与诊断显示表**<br>[`verify/type_names.ts`](../../compiler/src/verify/type_names.ts) L24–L107 | `fullForm` 已用 `lastIndexOf(":")`；`displayName` 直接拼 `mod.name` | `fullForm` 原生兼容 `<pkg_id>::<mod_path>:<name>`；`installNameTable` 增补跨包同 `modPath` 冲突检测，使 `displayName` 既不泄漏磁盘路径又能区分 `@acme/json` 与 `@simd/json` | 否 |
| **声明与类型检查器**<br>[`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) L455–L830、L1506、L5962 | `buildIndex` 用 `modKeyIn` + `declKeyOfDecl`；L5962 关联调用合成 `TypeName` 用了 `r.member.modPath` | **关键修复点**：L5962 `declKeyOf(r.member.modPath, r.member.name)` **必须改为 `paths.keyOfMember(r.member)`（即 `r.member.modKey`）**！其余全部走 `nomName` / `identName` / `unameOfKey(e.declKey)`，自动继承包级唯一性 | **L5962 已定位清除** |
| **布局与 `typeid<T>()`**<br>[`sema/type_id.ts`](../../compiler/src/sema/type_id.ts) L546–L610、L773–L798 | L775 把所有非 `<main>` 拼成 `<main>::${keyed.mod}`；`splitDeclKey` 已用 `lastIndexOf(":")` | L775 改为 `keyed.mod === "<main>" \|\| keyed.mod.includes("::") ? keyed.mod : \`<main>::${keyed.mod}\``，包模式下直接产出规范要求的 `<pkg_id>::<mod_path>` | 否 |
| **借用 CFG 构建与所有权检查**<br>[`sema/check.ts`](../../compiler/src/sema/check.ts) L60–L83；[`borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts) L220、L1109、L1204–L1212；[`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) L1948–L1975 | ① `borrow_cfg/build.ts:220` 用了 `r.member.modPath`；② `externalImpls` 与 `tab.sigs` 用裸函数名 / `shortMod.fn` 建表，且 `depImpl` 未按 `dep` 自身包作用域打标 | ① `build.ts:220` 改为 `paths.keyOfMember(r.member)`；② `sema/check.ts` 对每个 `dep` 用 `scopeForPkg(pkg, dep.pkgId)` 打标，并以 `declKeyOfDecl(dep.pkgModKey, it.name)` 为键登记 `externalImpls`；③ `build.ts` 与 `ownership_checker.ts` 对带 `declKey` 的跨模块调用（`IdentExpr.declKey` / `FieldExpr.declKey`）优先按 `unameOfKey(declKey)` 查 `tab.sigs` 与 `externalImpls`，彻底消除跨包同名函数借用摘要串台与别名漏查 | **已根除** |
| **全包效果与能力推导**<br>[`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts) L65–L89、L209–L387、L1324–L1338 | `aliasTable` 走 `pkg.edges`（直接持 `LoadedModule` 引用）；类型/Trait 表用 `declKeyOfDecl(moduleKeyOf(coreOf(m.file)), name)` | 因 `pkg.edges` 已按调用方包隔离构边、且 `moduleKeyOf(coreOf(m.file))` 返回 `PkgModKey`，`structFields`、`traitDecls`、`methodsByType`、`traitImplMethods` 及 `E0506` 的 `traitMod` 反查（L1324）自动跨包隔离；另核查 L213 `tlsNames` 改为按 `dk(it.name)` 或模块局部查找以免跨包同名静态变量误染 `@tls` | 否 |
| **单文件/包检查编排与门禁自检**<br>[`check_file.ts`](../../compiler/src/check_file.ts) L130–L215；[`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts)；[`tools/skip_gate.ts`](../../compiler/tools/skip_gate.ts) L50–L73 | `check_file.ts` 收集 `depAsts` 并传入 `pkgScope`；`skip_gate.ts:68` 独立 `new ModulePaths(...)` | `check_file.ts` 构造 `scopeForPkg(pkg, entryMod.pkgId)` 传入 `checkModuleReport`；`assertTypeKeys` 不变（仍校验非内建非形参节点必有 `declKey`）；`skip_gate.ts:68` 同步改为传入入口包的 `PackageScope` | 否 |
| **JS 参考后端与 CLI 驱动**<br>[`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) L84–L107、L182、L292–L351；[`backend/js/run.ts`](../../compiler/src/backend/js/run.ts)；[`backend/js/corpus.ts`](../../compiler/src/backend/js/corpus.ts)；[`jenny.ts`](../../compiler/src/jenny.ts) L156–L178 | `jenny.ts` 丢弃 `LoadedPackage` 重解析；`gen.ts:90` `dictTmpl` 丢弃 `r.declKey`；`gen.ts:348` `typeQuery` 受后续 `activeNames` 切换影响 | ① `jenny.ts` `cmdRun`（及多包 `load`）把 `LoadedPackage` 传给 `load(inputs, { pkg })` → `generateJs` → `stampInputs(asts, pkg)`，保留每包 `pkgModKey` 与 `[dependencies]` 别名；② `dictTmpl` 保留 `TypeName.declKey`；③ `generateJs` 捕获本次 `genNameTable` 并在 `typeQuery.layout`/`typeId` 调用时绑定该表；④ `ident(name)` 对含特殊字符的 `uname` 追加 8 位哈希后缀 | **已根除** |

---

## 4. 身份拷贝点全仓 Grep 清单（Exhaustive Copy-Site Inventory）

对 `compiler/src/` 全仓执行 AST 构造与浅拷贝 grep（检索 `kind:\s*"(TypeName|IdentExpr|FieldExpr)"`、`declKey`、`declSegs`、`keyOfMember`、`\.modPath`、`\{\s*\.\.\.`），逐一核定身份键保持策略：

### 4.1 必须修改的身份构造 / 消费点（共 6 处）

| # | 文件与行号（`d1bc7799`） | 现行写法 | 问题 | 修改方案 |
| :--- | :--- | :--- | :--- | :--- |
| **C1** | [`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) L20–L25、L90–L124、L256–L258 | `ModuleMember` 仅含 `modPath: string`；`keyOfMember` 调 `declKeyOf(m.modPath, m.name)` | 丢失 `pkg_id`，且 `pub import` 重导出时需保留原定义模块的 `PkgModKey` | `ModuleMember` 增加 `readonly modKey: string`（取 `moduleKeyOf(defFile)`）；`keyOfMember` 改为 `declKeyOf(m.modKey, m.name)` |
| **C2** | [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) L5960–L5965 | `val targetType: TypeName = { kind: "TypeName", path: [r.member.name], segArgs: [tArgs], declKey: declKeyOf(r.member.modPath, r.member.name), span: ... }` | 模块限定关联调用 `mod.Type.assoc()` 用裸 `modPath` 拼 `declKey`，与包级索引键失配 | 改为 `declKey: paths.keyOfMember(r.member)`（即 `declKeyOf(r.member.modKey, r.member.name)`） |
| **C3** | [`verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts) L219–L221 | `return { kind: "Named", name: unameOfKey(declKeyOf(r.member.modPath, r.member.name)), args: [] }` | 借用 CFG 解析限定类型名时用了裸 `modPath`，导致跨包类型谓词回退为 `Unknown` / 误判 Copy 或 Move | 改为 `unameOfKey(paths.keyOfMember(r.member))` |
| **C4** | [`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) L89–L90 | `dictTmpl`: `JSON.stringify({ kind: "TypeName", path: [nm ?? nomName(r)], segArgs: [...] })` | 擦除 `r.declKey` 导致泛型字典运行期 `typeid<T>()` 落入 `<main>` 分支，与静态 `typeid<pkg.T>()` 不一致 | 保留 `...(r.declKey !== undefined ? { declKey: r.declKey } : {})` |
| **C5** | [`sema/type_id.ts`](../../compiler/src/sema/type_id.ts) L773–L779 | `const mod = keyed.mod === "<main>" ? "<main>" : \`<main>::${keyed.mod}\`` | 把已含 `<pkg_id>::<mod_path>` 的 `keyed.mod` 二次冠上 `<main>::` | 改为 `const mod = keyed.mod === "<main>" \|\| keyed.mod.includes("::") ? keyed.mod : \`<main>::${keyed.mod}\`` |
| **C6** | [`module/package.ts`](../../compiler/src/module/package.ts) L818–L827 | `declOwner`: `declKey.slice(0, colon)` 后查 `pkg.byPath.get(mod)` | 跨包同名模块时归属包判错（探针 `P5`） | 用 `splitDeclKey(declKey)` 取 `modKey`，按 `"::"` 提取 `pkgId` 直接与 `pkg.rootPkgId` 比对 |

### 4.2 已验证保持 `declKey` / `declSegs`（或合成内建/占位无需改）的站点全集

以下全仓其余全部 `TypeName` / `IdentExpr` / `FieldExpr` 构造与 `{ ...t }` 拷贝点均已逐行核查确认无需额外补丁（格式改变后原样透传完整 `DeclKey` 字符串）：

1. **原样透传 `{ ...t, ... }` 或显式拷贝 `declKey` / `declSegs` 的站点（安全）**：
   - [`core/lower.ts`](../../compiler/src/core/lower.ts) L39–L99（Surface→Core 初次构造，由下游 `resolver` 统一写入 `declKey`）。
   - [`verify/predicates.ts`](../../compiler/src/verify/predicates.ts) L157（`substType`: `{ ...t, segArgs }` 保留 `t.declKey`、`t.declSegs`）。
   - [`sema/type_id.ts`](../../compiler/src/sema/type_id.ts) L119（`substTypeExpr`: `{ ...t, segArgs }` 保留 `t.declKey`、`t.declSegs`）。
   - [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) L377（`expandAliasWithMap`: `{ ...body, segArgs }` 保留别名体 `declKey`）、L641 & L726（`ImplDecl` 合成 `ownerT` 显式拷贝 `declKey`、`declSegs`）、L878（trait 默认织入 `substSelf` 显式写入 `ownerT.declKey`）、L1498（`mkLocalTypeName` 用 `uOf(name)` 写入当前文件的包级 `DeclKey`）、L3048（`substType` `{ ...t, segArgs }`）、L4230 / L4249（枚举构造推断用 `idx.declKeys.get(ownerUn)` 写回包级 `DeclKey`）、L6365（关联常量投影保留 `declKey`）。
   - [`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) L749 & L759（`resolveTypeFull`: `{ ...body }` / `{ ...t, segArgs }` 保留 `declKey`）。
2. **合法无 `declKey` 站点（内建标量、泛型形参占位、`Self`、`assertTypeKeys` 白名单内）**：
   - `decl_check.ts` L184–L192（内建 `ISIZE`/`BOOL`/`U8`/`VOID`/`STR`/`NEVER`/`ANY_ERROR`）、L579（内建 `SlotPut<T>` 形参 `"T"`）、L1120/L1170/L1228（模式生成用形参名）、L3114（未解槽占位形参名）、L5476–L5501（`normType` 仅在无 `declKey` 的内建/自指回退分支构造，有 `t.declKey` 时走 L5473 `{ ...t, segArgs }` 原样保留）、L8011（`checkMissingImpls` 错误提示对比用临时节点）。
   - `gen.ts` L363–L373（内建 `Range` / `BUILTIN_TYPE_SET_ALIASES` 标量名）。

---

## 5. Fail-Closed 防线逐条编号清单（Numbered Fail-Closed Checklist）

为杜绝任何无法识别或越权的跨包引用静默滑入 `external`（`"?..."`）通配放行通道，确立以下 **7 条硬防线**：

- **`FC-1`（有清单包禁止未声明根段回退 `unloaded`）**：当调用方模块所属包存在 `Tapestry.toml`（`currentPkgId !== ""`）时，`import <seg0>...` 若既非 `"std"`、亦不在**调用方包自身** `[dependencies]` 键集合中、亦不在调用方包自身 `ownByModPath` 中，必须在 `checkModuleGraph` / `ModulePaths` 立即报 **`E0347_UNDECLARED_NAME`**（待 §9 `R2` 确认码号），**严禁**返回 `kind: "unloaded"`。
- **`FC-2`（已装载路径依赖禁止降级为 `unloaded`）**：凡 `Tapestry.toml` `[dependencies]` 中带 `path = "..."` 的条目，若路径不存在或缺少 `Tapestry.toml` / 入口模块，必须在装载/导入处报硬诊断（路径无效报 `E0514`，模块不存在报 `E0347`），**严禁**因 `ModulePaths` 查表失败而降级为 `unloaded`（封死探针 `P1a_bogus`）。
- **`FC-3`（跨包模块可见性先于成员查找拦截）**：命中依赖别名 `D` 后访问 `<alias>.<subPath>`，若 `D` 中存在该模块但 `vis !== "pub"`，固定报 **`E0504_UNEXPORTED_MODULE`**，且不继续产生级联 `E0347`（保持 `D57` / `E0504-N1..N3` 契约）。
- **`FC-4`（同包模块身份唯一性硬门禁）**：同一 `PkgId` 内出现重复 `[modules]` 键（`E0514`）、配对 `.jni`/`.jn` 顶部 `module` 路径不一致、或两个不同文件 stem 声明同一非空 `module` 路径（`E0501` / §9 `R1`），均在 `LoadedPackage.manifestDiags` 硬报错，禁止静默先到先得。
- **`FC-5`（`assertTypeKeys` 编译期类型键完备断言）**：保持并强化 [`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts) L109–L144 的 `assertTypeKeys`：检查前任何非内建、非当前作用域泛型形参、非 `Self` 的 `TypeName` 若 `declKey === undefined`，直接抛内部错误阻断编译；且对有包模式下的已装载类型断言 `declKey` 必含 `"::"`（`<pkg_id>::<mod_path>:<name>`），防止任何新路径漏回旧格式 `<mod_path>:<name>`！
- **`FC-6`（`ty_coverage` 与 `skip_gate` 零外部伪装门禁）**：[`tools/skip_gate.ts`](../../compiler/tools/skip_gate.ts) L50–L73 `externalOnLoadedModule` 升级为按 `PackageScope` 校验——凡目标落在已装载包模块上的表达式，绝不允许出现 `ty.kind === "external"`，否则 `regress` 门禁直接判红。
- **`FC-7`（孤儿规则 `E0513` 严格基于 `PkgId` 判定）**：[`module/package.ts`](../../compiler/src/module/package.ts) `checkOrphanImpls` 的 `declOwner` 只认 `DeclKey` 提取出的精确 `PkgId === pkg.rootPkgId`；缺少 `"::"`（非 `<main>` 单文件）或归属其他 `PkgId` 一律判为外部声明，彻底封死同名 `module` 欺骗（探针 `P5`）。

---

## 6. 提交分批、先红后绿验证与配对同构探针设计

### 6.1 `T3b` 建议提交批次（遵循 `G2 先红 → G3 实现 → G4 导出副本自检`）

| 批次 | 内容与范围 | 先红用例（G2）与转绿目标（G3） |
| :--- | :--- | :--- |
| **Batch 1**：包目录隔离、局部别名解析与同包重名拦截（`package.ts`、`module_paths.ts`、`Core.ModuleFile` 盖章） | 建立 `PkgId`、`PkgModKey`、`PkgCatalog`、每包 `depAliases`、`Core.ModuleFile.pkgModKey`，实现 `FC-1`～`FC-4` 与 `FC-7`（`checkOrphanImpls`），删除 `LoadedPackage.byPath` 与全局 `depDirs` | 先落 `P3a`（传递依赖越权红）、`P3c`（绕过局部别名红）、`P4a/P4b/P4c`（同包重复 `module` / `[modules]` 重复键 / 配对头不一致红）、`P5`（同名模块绕过 `E0513` 红）→ 实现后全绿 |
| **Batch 2**：全管线消费者收口与执行链贯通（`decl_check.ts`、`type_names.ts`、`type_id.ts`、`sema/check.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`effect_inferencer.ts`、`gen.ts`、`jenny.ts`、`skip_gate.ts`） | 修复 §4.1 的 `C1`～`C6`、跨模块 `FlowImpl` 按 `DeclKey` 建表、`displayName` 跨包同名模块消歧、`gen.ts` `ident` 哈希后缀 + `dictTmpl` 保 `declKey` + `jenny.ts` 传递 `LoadedPackage`，开启 `FC-5` `"::"` 格式断言 | 先落 `P1a_bogus`、`P1b_typed`、`P1d` 与 **§6.2 配对同构探针组**（红）→ 全线转绿，`regress --full` + `regress --catalog` + 新种子 `fuzz` 导出副本全绿 |
| **Batch 3**：规范微回填（若 §9 `R1` 拍板同步回填 `surface/02` / `next/08`）与任务日志闭环 | 若 `R1` 要求同步更新 `surface/02` §7 / `next/08` 触发条件，同批运行 `diagnostic_sync.ts`；最后提交 `docs:` 任务日志与交接汇总 | `docs_links.ts` 不新增断链，`patch_census.py` 实测入账 |

### 6.2 配对同构探针设计（Paired Isomorphism Probes）

吸取 `S2.1` 复盘 §2.2 / §4.2.1 教训，在 [`compiler/tests/sema/type_identity_tests.ts`](../../compiler/tests/sema/type_identity_tests.ts)（及对应 `spec_corpus` 目录）新增**配对同构探针矩阵**：每一组均构造**控制组**（两依赖包内部 `module` 不同名：`module acme_j` vs `module simd_j`）与**碰撞实验组**（两依赖包内部 `module` 完全同名：`module json` vs `module json`，且结构体 `Value`、枚举 `Err`、Trait `Codec`、自由函数 `parse`、借用摘要函数 `pick(a: str, b: str) -> str` 全部同名但定义/语义互异），断言两组在 `check` 与 `run` 上**行为严格同构**：

1. **类型名义不等与诊断可读性（正/反成对）**：
   - 反例：把 `simd_json.parse()`（`simd::json:Value`）传给 `acme_json.consume(v: acme_json.Value)` → 必报 `E0345`，且错误消息包含区分两侧包身份的前缀（非 `需要 json.Value，实际是 json.Value`，亦不含磁盘绝对路径）。
   - 正例：同一函数内同时持有 `av: acme_json.Value`（`{ a: 42 }`）与 `sv: simd_json.Value`（`{ b: true }`），分别调用各自关联函数/方法与自由函数，`jenny check` 零诊断且 `jenny run` 返回精确计算值 `42`（证明未退化为空跑，亦无字段串台）。
2. **`typeid<T>()` 静态求值与泛型字典动态求值一致性**：
   - 在同一构建图中断言：`typeid<acme_json.Value>() != typeid<simd_json.Value>()`，且泛型函数 `fn dyn_id<T>() -> u64 { return typeid<T>() }` 下 `dyn_id<acme_json.Value>() == typeid<acme_json.Value>()`、`dyn_id<simd_json.Value>() == typeid<simd_json.Value>()`（覆盖 `C4` `dictTmpl` 与 `C5` `type_id.ts`）。
3. **Trait 实现、孤儿规则 `E0513` 与效果推导 `E0204`/`E0506`**：
   - 跨包同名 `module json` 下为对方 `pub trait Safe` 实现 `i64` → 必报 `E0513`（覆盖 `P5`）；
   - `acme_json` 的 `Codec` 方法无副作用、`simd_json` 的同名 `Codec` 方法含 `std.net`（`Net` 效果）：调用 `acme_json` 时不误报 `Net` 的 `E0204`，调用 `simd_json` 且未授予 `Net` 时精确报 `E0204`。
4. **跨包同名模块同名函数的借用流摘要（`FlowImpl`）隔离**：
   - `acme_json` 的 `pub fn pick(x: str, y: str) -> str { return x }`（仅借第 1 参）与 `simd_json` 的 `pub fn pick(x: str, y: str) -> str { return y }`（仅借第 2 参）：传悬垂临时 `String.from_str("tmp").as_str()` 给第 2 参时，`acme_json.pick` 零诊断通过而 `simd_json.pick` 精确报 `E0207_DANGLING_RETURN_VIEW`。
5. **`[dependencies]` 命名空间隔离与同包重复模块拦截**：
   - 传递依赖越权 `import leaf`（`P3a`）→ 报 `E0347`；
   - 菱形局部别名冲突（`mida` 的 `util -> ux`，`midb` 的 `util -> uy`，`app` 同时调两者）→ `check` 零诊断且 `run` 返回两包各自精确结果；
   - 绕过局部别名 `import json`（`P3c`）→ 报 `E0347`；
   - 同包双文件声明 `module app.dup`（`P4a`）、`[modules]` 重复键（`P4b`）、配对 `.jni`/`.jn` 头不一致（`P4c`）→ 全部精确报对应诊断码。

---

## 7. `T4` 并行改动漂移提示表（供 `T3b` 开工前核对）

根据 [`s2_1c_retro_landing_plan.md`](./s2_1c_retro_landing_plan.md) §3，`T4`（[`T-20261111-s2-1c-t4-names-types.md`](../handoff/T-20261111-s2-1c-t4-names-types.md)）将在 `T3b` 之前修改以下 3 个与本设计有文件交集的模块。`T3b` 开工（G0）时须用 `node compiler/tools/sym.ts` 重新定位最新行号，两者语义无冲突：

| 重叠文件 | `T4` 修改内容（摘自 `T4` 交接单） | 本设计（`T3b`）修改位置（锚定 `d1bc7799`） | 交互评估 |
| :--- | :--- | :--- | :--- |
| [`compiler/src/resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) | `D63`（同作用域同名 `fn` 遮蔽）、`D64 ①`（闭包参数遮蔽外层局部）、`D71`（`for` 循环变量遮蔽外层局部）——均在局部值作用域栈层 | `resolver.ts` 无需改控制流，仅消费 `ModulePaths`（`keyOfMember`）与 `moduleKeyOf(file)` 产出的新 `DeclKey` | **零逻辑冲突**（行号可能上下浮动数十行） |
| [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) | `D69`（删除冗余二次遍历）、`D67`（补 `TypeTuple`/`TypeFn`/`TypeSlice`/`TypeArray` 的 `checkWellFormedType`）、`m2-b`（泛型函数裸名作值报 `E0306`） | 仅改 **1 行**：L5962 `declKeyOf(r.member.modPath, r.member.name)` → `paths.keyOfMember(r.member)`（位于模块限定关联调用分支） | **零逻辑冲突**（用 `grep "r.member.modPath"` 即可精确定位） |
| [`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) | `D52`（位取反 `~` 按静态整数位宽掩码）、`D53`（删除 `evalConstExpr` 旧表回退） | L89–L90 `dictTmpl` 保留 `declKey`；L182 `ident(name)` 加哈希后缀；L292–L350 接收可选 `LoadedPackage` 并固定 `typeQuery` 名字表 | **零逻辑冲突**（改动处于完全不重叠的顶层辅助函数与入口编排处） |

---

## 8. 补丁普查基线与目标（Patch Census）

在基线 `d1bc7799` 上实测 `python docs/tests/patch_census.py compiler`：

| 指标 | `d1bc7799` 实测基线 | `T3b` 目标值（待实测） | 结构说明 |
| :--- | :---: | :---: | :--- |
| `S`（按语法形状分派的行） | `47` | 目标值：`<= 47`（待实测） | 身份编码在 `core/ast.ts` 与 `package.ts` 唯一入口完成，不新增按 AST 形状的特判分支 |
| `F`（分派散落的函数数） | `21` | 目标值：`<= 21`（待实测） | 不增加形状分派函数 |
| `T`（旁注表 `WeakMap<AST, ...>`） | `6` | 目标值：`<= 6`（待实测） | `pkgModKey` / `pkgId` 直接作为 `Core.ModuleFile` 只读属性盖章，不引入新 `WeakMap` 旁注表 |
| `R`（轮次标记注释） | `263` | 目标值：`<= 263`（待实测） | 禁止写轮次标记注释，写自足的规则注释 |
| `W`（遍历入口） | `99` | 目标值：`<= 99`（待实测） | 复用既有 `stampPackage` / `buildIndex` 遍历，不加新 AST 遍历趟 |
| `K`（侧信道成员字段） | `34` | 目标值：`<= 36`（待实测） | `Core.ModuleFile` 新增 `pkgModKey?`（及可选 `pkgId?`）与 `ModuleMember.modKey` 属于核心身份真值字段；若计入 `K`，净增不超过 2 且须在 `T3b` 修复表中按“根本解决（替换全局 `byPath` 侧信道）”说明 |
| `G`（全局可变侧信道 `let`） | `9` | 目标值：`<= 9`（待实测） | 严禁新增模块级可变 `let` 状态（`displayName` 消歧信息合并进现有 `activeNames` 表结构内） |

---

## 9. 待裁定项汇总（Pending Rulings）

以下 3 项涉及规范条文间的口径差异或开放取舍，按 [`AGENTS.md`](../../AGENTS.md) 铁律第 1、3 条集中列出，请用户或独立评审拍板后再进入 `T3b` 编码：

### R1：同包内重复 `module` 路径与配对头不一致的诊断码（对应子问题 `(c)`）

- **现状与条文证据**：
  1. `Tapestry.toml` `[modules]` 表出现重复键或重复映射：[`surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §4.2（L61）已明确规定报 **`E0514_INVALID_PACKAGE_MANIFEST`**（无争议）。
  2. 同一包内**两个不同源文件对声明相同的 `module` 路径**（探针 `P4a`），以及**配对 `.jni` 与 `.jn` 顶部 `module` 路径不一致**（探针 `P4c`）、**文件顶部 `module` 路径与 `[modules]` 逻辑名不一致**：
     - 已拍板提案 [`package_and_module_system_proposal.md`](../design/specs/proposal/package_and_module_system_proposal.md)（`P-13` v1.3 §2.3，L81）明确写道：*“缺失配对的 `.jni` 或 `.jn` 文件、配对的 `.jni` 与 `.jn` 顶部 `module` 路径不一致、文件顶部 `module` 路径与 `Tapestry.toml` `[modules]` 逻辑全名不一致、或**同包内逻辑模块名重复**，编译期硬报 **`E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`**。”*
     - 但该句尚未回填进现行 [`surface/02`](../design/specs/surface/02_modules_and_blueprint.md) §7 第 1 条与 [`next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md) L112（现行条文只写了通配符导入与缺失配对文件）；而任务单 §1(c) 也提到了 `E0317_DUPLICATE_NAME` / `E0514` 作为备选。
- **建议方案（推荐选项 A）**：
  - **选项 A（推荐，严格对齐已拍板 `P-13` §2.3）**：`[modules]` 清单表重复键报 **`E0514`**；配对 `.jni`/`.jn` 顶部 `module` 不一致、文件 `module` 头与 `[modules]` 不一致、以及同包多文件声明同一 `module` 路径统一报 **`E0501`**，并在 `T3b` 同批把 `P-13` §2.3 这半句触发条件回填进 `surface/02` §7 第 1 条与 `next/08`（跑 `diagnostic_sync.ts`）。（同时将单测 `T29` 夹具中 `dep/api.jn` 的 `module dep.api` 对齐其清单 `[package] name = "spoof"` 改为 `module spoof.api`。）
  - **选项 B**：`[modules]` 清单表重复键报 `E0514`；配对 `.jni`/`.jn` 头不一致报 `E0501`；同包两个源文件声明相同 `module` 路径改报 **`E0317_DUPLICATE_NAME`**（亦需在 `surface/02` §7 第 3 条补一句“或同包内重复声明同一逻辑模块”）。

### R2：有 `Tapestry.toml` 的包内 `import <未声明根名>` 的诊断码（对应子问题 `(b)` 与防线 `FC-1`）

- **背景**：无清单单文件模式（无 `Tapestry.toml`）下，多段 `import geo.shapes` 代表“蓝图不可用外部模块”（`surface/02` §7 第 7 条，语料 `E0345-P27`/`N75`、`E0350-*` 依赖此行为）。但在**有 `Tapestry.toml` 的包**中，若源码写了 `import leaf`（传递依赖，未在本包 `[dependencies]` 声明）或 `import json`（本包 `[dependencies]` 已将其起别名为 `acme_json`），按防线 `FC-1` 必须报错拒绝。
- **建议方案（推荐选项 A）**：
  - **选项 A（推荐）**：统一报 **`E0347_UNDECLARED_NAME`**（符合 `surface/02` §7 第 7 条“导入路径指向不存在的模块”，且报错不随工作区内是否存在同名传递依赖包而改变，满足包封装性）；有清单模式下仅对本包 `[dependencies]` **已显式声明**但无本地 `path` 的外部依赖条目（如 `ext = "1.0.0"`）保留 `unloaded` 外部类型通道。
  - **选项 B**：报 **`E0504_UNEXPORTED_MODULE`**（将“未在 `[dependencies]` 声明跨包依赖”归入包边界可见性违例）。

### R3：本地 `path` 包在 `typeid<T>()` 规范化散列串中的 `PkgId` 表示（对应子问题 `(a)`）

- **背景**：[`surface/02`](../design/specs/surface/02_modules_and_blueprint.md) §4.3 规定本地路径包的唯一标识为 `path:<规范化绝对路径>`；[`next/01`](../design/specs/next/01_traits_and_generics.md) §2.2 规定 `typeid<T>()` 对 `<pkg_id>::<mod_path>:<CanonicalKey>` 求 64 位 FNV-1a，同时要求跨构建确定性。
- **建议方案（推荐选项 B）**：
  - **选项 A（条文字面绝对路径）**：编译器内部与 `typeid<T>()` 统一使用 `2.1` 定义的 `PkgId`（无清单单文件为 `"<main>"`，标准库固定为 `"std"`，本地路径包为 `path:<正斜杠规范化绝对路径>`）。保证同机零碰撞，但同一仓库在不同检出路径下本地包的 `typeid<T>()` 数值不同。
  - **选项 B（推荐——跨机器确定且零碰撞）**：编译器内部 `PkgId` 仍用 `path:<正斜杠规范化绝对路径>`（确保任何入口下全局唯一）；仅在计算 `typeid<T>()` 散列输入（或带根包构建上下文的 `PkgModKey`）时，将本地路径规范化为相对于构建根包 `rootDir` 的正斜杠相对路径 `path:<rel_from_root>`（根包自身为 `path:.`，标准库为 `"std"`，单文件为 `"<main>"`）。这样既保留 `T29` 同 `[package].name` 不同目录包的绝对互异性，又严格满足 `next/01` §2.2“跨编译单元与跨机器构建确定一致”的要求。
