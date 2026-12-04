# S2.1c T3a 结构设计卡：跨包模块身份键（`D60`）

- **状态**：v2.2（v2 `f322d0fd` 已通过 [`claude-acceptance` 第 2 轮评审](../../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md)；**用户 2026-11-11 已裁定 `R1`～`R5`**，结果见 §9 开头的裁定表。`R3` 取选项 B；v2.1 增补的选项 C 移到 [P-13](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §5.1 作为待定增补，不在 `T3b` 范围）
- **任务 ID**：`T-20261111-s2-1c-t3a-pkg-identity-design`（设计，执行方：`antigravity`）→ 下游实现：`T-20261111-s2-1c-t3b-pkg-identity-impl`（执行方：`claude-code`）
- **来源**：[`s2_1c_retro_landing_plan.md`](./s2_1c_retro_landing_plan.md) §2.1 `T3a` / `T3b`；[`2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md) 台账 `D60` 行；流程依据 [`implementation_sop.md`](../../rules/implementation_sop.md) §4.2（源自 [`s2_1_retrospective_and_improvement_draft.md`](./s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 2 条）
- **基线提交**：`develop` @ `d1bc7799`（正文行号与实测探针均锚定此提交；**并行任务 `T2`、`T4`、`T5` 漂移与范围交集核对表见 §7**，`T3b` 开工时须按 §7 对照最新 `HEAD` 复核）
- **范围边界**：
  - **本设计解决**：(a) `PkgModKey` 与 `DeclKey` 纳入 `pkg_id`；(b) `import` 按调用方包各自的 `Tapestry.toml` `[dependencies]` 局部别名命名空间严格隔离解析；(c) 同包内重复 `module` 路径、依赖别名与本包模块名冲突、以及配对头不一致报错。
  - **明确不碰**：结构体字段默认可见性与跨模块构造/解构规则（`D61`，归 `T7`）；在 `§9` 待裁定项（`R1`～`R5`）拍板前不修改现行规范与生成物；禁止“先裸模块路径后重写”的过渡桥接或新增模块级全局可变侧信道。

---

## 1. 基线定位与可复现实验（`HEAD = d1bc7799`）

在 `d1bc7799` 上，`S2.1b-4`（[`s2_1b_4_d56_type_identity_design.md`](./s2_1b_4_d56_type_identity_design.md)）把名义身份从裸末段名收口到了 `<模块路径>:<声明名>`，但模块键本身仍丢掉了 `pkg_id`，且装载器与名字解析共用扁平全局 `byPath` 表，导致以下三类根因缺陷（均已在 `d1bc7799` 上用 `node compiler/src/jenny.ts` 实测复现）：

### 1.1 根因定位表（`d1bc7799` 精确行号）

| 子问题 | 代码位置（`d1bc7799`） | 现行实现 | 导致的故障 |
| :--- | :--- | :--- | :--- |
| **(a1) `Core` 模块键无 `pkg_id`** | [`compiler/src/core/ast.ts`](../../../compiler/src/core/ast.ts) L170–L177 | `moduleKeyOf(file)` 仅返回 `file.module.path.join(".")` 或 `"<main>"`；`declKeyOf(modKey, name)` 生成 `<mod_path>:<name>` | 两个不同包同写 `module json` 时，`DeclKey` 同为 `"json:Value"`，全管线类型表、函数表、方法表、孤儿规则全部碰撞 |
| **(a2) 装载器全局 `byPath` 首包覆盖** | [`compiler/src/module/package.ts`](../../../compiler/src/module/package.ts) L77、L589、L601–L612、L826 | `LoadedPackage.byPath: Map<string, LoadedModule>` 全局唯一且 `!byPath.has(m.module)` 先到先得 | 后装载包的同名模块在 `byPath` 中被静默丢弃；`declOwner`（L826）按裸 `mod` 反查 `pkg.byPath.get(mod)`，导致孤儿规则 `E0513` 被跨包同名模块欺骗绕过 |
| **(a3) `typeid<T>()` 硬编码 `<main>::`** | [`compiler/src/sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) L773–L779 | `canonicalTypeParts` 把非 `<main>` 的 `keyed.mod` 一律拼成 `<main>::${keyed.mod}` | 偏离 [`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2 的 `<pkg_id>::<mod_path>`；跨包同名模块同类型名产生相同 64 位 `typeid`（触发假 `E0341` 或运行期 `TypeConfusion` 漏检）；且 [`gen.ts`](../../../compiler/src/backend/js/gen.ts) L89–L90 `dictTmpl` 剥掉了 `TypeName.declKey` |
| **(a4) `jenny run` 丢弃包图身份** | [`compiler/src/jenny.ts`](../../../compiler/src/jenny.ts) L161–L174；[`stamp_package.ts`](../../../compiler/src/resolve/stamp_package.ts) L36–L46 | `cmdRun` 调 `loadPackage` 后只取文件路径重跑 `parseSource` → `stampInputs`，把所有文件塞进单一伪包 `current: "<gen>"` | 多包执行时既丢失每包 `pkg_id`，也丢失每包 `[dependencies]` 别名映射；同名模块结构体与函数在 `gen.ts` 互相覆盖（与 `T5` 之 `D66` 的职责边界见 §7 与 §9 `R5`） |
| **(b1) 依赖目录与模块表跨包泄漏** | [`compiler/src/module/package.ts`](../../../compiler/src/module/package.ts) L546、L659、L719–L731 | `depDirs: Map<string, string>` 在整棵装载闭包上全局共享，且 `!depDirs.has(e.name)` 只保留首个同名别名 | ① 传递依赖泄漏：`A -> B -> C` 中 `A` 未声明 `C` 却可直接 `import c`；② 菱形局部别名冲突：`B1` 的 `util -> ux` 覆盖 `B2` 的 `util -> uy`；③ 绕过局部别名：声明 `acme_json = { path = ... }` 却可直接 `import json` |
| **(b2) `[dependencies]` 局部别名与内部 `module` 头脱节** | [`compiler/src/resolve/module_paths.ts`](../../../compiler/src/resolve/module_paths.ts) L50–L62、L189–L225 | `ModulePaths.byPath` 只按被调文件自身的 `f.module.path.join(".")` 建扁平表，不知道调用方 `[dependencies]` 的 `<local_alias> -> targetPkg` 映射 | 调用方写 `acme_json = { path = "./deps/acme" }`（被调包内部 `module json`）并 `import acme_json` 时，`!this.byPath.has("acme_json")` 误判为**未装载外部模块（`unloaded`）**，对已装载本地路径包完全跳过签名/类型检查，`jenny run` 则报槽未初始化 |
| **(b3) 跨模块 `FlowImpl` 按裸名建表** | [`compiler/src/sema/check.ts`](../../../compiler/src/sema/check.ts) L60–L83；[`borrow_cfg/build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts) L1204–L1212 | `externalImpls` 按裸 `it.name`、`shortMod.name`、`dep.module.name` 登记；`depImpl` 用调用方而非 `dep` 自身的模块表打标 | 跨包同名模块同名函数时借用摘要互相覆盖；通过 `[dependencies]` 别名调用时命不中 `FlowImpl` |
| **(c1) 同包重复 `module` 与 `[modules]` 重复键静默吞掉** | [`compiler/src/module/package.ts`](../../../compiler/src/module/package.ts) L329–L365、L468–L512、L601；[`module_paths.ts`](../../../compiler/src/resolve/module_paths.ts) L61 | `parseTapestry` 对重复键直接 `Map.set` 覆盖；`parsePairedModule` 用 `.jn` 的 `ModuleDecl` 静默覆盖 `.jni` 的不一致 `ModuleDecl`；同包两个文件 stem 声明同一 `module` 路径时 `!byPath.has` 静默丢弃后者 | 同包模块重名、`[modules]` 重复键、配对 `.jni`/`.jn` 顶部 `module` 不一致均不报编译错误（或误报下游 `E0347`） |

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

严格对齐 [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.2–§4.3、[`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2.5 与 [`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2，全编译器只保留**唯一一套**身份编码：

1. **包实例标识 `PkgId`（`module/package.ts` 唯一铸造）**：
   - **无清单单文件模式**（未找到 `Tapestry.toml`，或单元测试直接调用 `checkModule(ast)`）：`pkgId = ""`（空串，表示无包容器）。
   - **本地路径包**（含根包与 `[dependencies]` 中的 `path` 依赖）：`pkgId = "path:" + normalizeSlashes(realpathSync.native(pkgDir))`（统一正斜杠 `/`；Windows 盘符统一小写如 `path:f:/projects/jenny/app`，消除大小写与反斜杠差异，同时保持 `T29` 同 `[package].name` 不同目录包的绝对隔离；`typeid<T>()` 散列输入的机器可移植性见 §9 `R3`）。
   - **标准库包**（`library/std/Tapestry.toml`）：`pkgId` 取固定保留标识 `"std"` 还是同普通本地路径包取 `path:<STD_DIR>`，以及调用方是否须在 `[dependencies]` 声明 `std`，**依 §9 `R4` 裁定执行**（两种取值下 `PkgId` 均全局唯一，不影响下述 `PkgModKey` / `DeclKey` 切分代数）。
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
     例如 `"path:f:/.../deps/acme::json:Value"`、`"<main>:Point"`。
     **代数切分不变量**：Jenny 标识符 `<declName>` 只含 `[A-Za-z0-9_]`，**绝不含 `:` 或 `.`**。因此任何已装载 `DeclKey` 用 **`lastIndexOf(":")`** 切分是严格双射：左侧恒为完整 `PkgModKey`（即使 `PkgId` 内含 `path:`、`f:`、`::`），右侧恒为 `<declName>`；再对 `PkgModKey` 用 `indexOf("::")` 即可无损拆出 `(pkgId, modPath)`。
   - 未装载外部模块引用（仅限无清单单文件模式的外部路径如 `import geo.shapes`，或 `Tapestry.toml` 中已声明但无本地 `path` 的注册中心/Git 依赖如 `ext = "1.0.0"`）：
     $$\text{UnloadedKey} = \text{`?\${scopeTag}\${canonicalImportMod}.\${declName}`}$$
     其中无清单模式下 `scopeTag = ""`（保持 `"?geo.shapes.Point"` 与现有 `E0345-P27`/`N75` 完全一致）；有包模式下 `scopeTag = "${callerPkgId}::"`（如 `"?path:.../app::ext.sub.Thing"`，使不同包各自声明的同名未装载依赖别名互不串台）。

### 2.2 `Core.ModuleFile` 原生携带模块身份，消除平行表

为避免在 7 个下游阶段各自传参拼装 `pkgId`：
- 在 [`compiler/src/core/ast.ts`](../../../compiler/src/core/ast.ts) 的 `ModuleFile` 上增加可选只读元数据字段 `readonly pkgModKey?: string` 与 `readonly pkgId?: string`，并将 `"pkgModKey"`、`"pkgId"` 加入 `NON_CHILD_KEYS`（不参与子表达式递归遍历与 `dictTmpl` AST 剥离）。
- 在 `loadPackage`（`module/package.ts`）装载出每个 `LoadedModule` 时，由唯一入口 `stampModuleIdentity(coreOf(m.file), m.pkgId, m.pkgModKey)` 直接写入 `Core.ModuleFile`：
  - **重复盖章幂等与防串味断言（`T3a-m4`）**：若同进程多单元工具复用缓存使 `file.pkgModKey` / `file.pkgId` 已有值，函数先校验 `file.pkgId === pkgId && file.pkgModKey === pkgModKey`——相等则幂等返回，**不等则立即抛内部错误断言**（列入 §5 `FC-5`），严防同一 `Surface.ModuleFile` 实例在不同包上下文间被静默覆写。
- `moduleKeyOf(file: ModuleFile)`（`core/ast.ts:175`）定义为：
  ```ts
  export function moduleKeyOf(file: ModuleFile): string {
    if (file.pkgModKey !== undefined) return file.pkgModKey;
    return file.module !== null ? file.module.path.join(".") : "<main>";
  }
  ```
- `modKeyIn(f: ModuleFile, headKey: string)`（`verify/type_names.ts:58`）定义为：若 `f.pkgModKey !== undefined` 直接返回 `f.pkgModKey`（因 `loadPackage` 中配对 `.jni` 已与宿主模块同享 `pkgModKey`）；仅在单文件未打标场景下对无 `module` 头配对段回退 `headKey`。
- **结构收益**：`resolver`、`type_names`、`decl_check.buildIndex`、`borrow_cfg/build`、`effect_inferencer`、`gen` 全部继续通过单一 `moduleKeyOf(file)` 获取模块键，零旁注表、零平行裸路径表。

### 2.3 每包独立的 `PackageCatalog` 与 `[dependencies]` 局部别名作用域（解决 `D60 (b)`）

彻底删除 `LoadedPackage.byPath: Map<string, LoadedModule>` 与 `loadPackage` 内的全局 `depDirs: Map<string, string>`，替换为按 `PkgId` 分桶的显式目录结构与 `moduleByKey: ReadonlyMap<PkgModKey, LoadedModule>`：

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
   - **根名无歧义排他约束（`T3a-m1`）**：构建单包 `PkgCatalog` 时强制校验命名空间互斥（不靠分支顺序静默遮蔽）：
     1) `[dependencies]` 中不得将非标准库目录绑定到保留名 `"std"`（即 `std = { path = "<非标准库路径>" }` 硬报 **`E0514_INVALID_PACKAGE_MANIFEST`**；标准库合法声明形式依 §9 `R4`）；
     2) 本包自有模块首段不得取 `"std"`（非标准库包内写 `module std` 或 `module std.*` 硬报 `E0514` / `E0501`）；
     3) 本包 `[dependencies]` 的任一局部别名 `<alias>` 若与本包 `shortName` 或 `ownByModPath` 任一自有模块路径的首段同名（例如包内已有 `module util` 或 `module util.sub`，同时 `[dependencies]` 又声明了 `util = ...`），硬报 **`E0514_INVALID_PACKAGE_MANIFEST`**（见 §5 `FC-4`）。
2. **调用方包 `P` 内 `import <seg0>.<rest...>` 的唯一解析规则（`package.ts` 构边、`ModulePaths` 与 `skip_gate.ts` 共享同一纯函数 `resolveImportInPkg`）**：
   - 因上述排他约束已保证 `"std"`、`P.depAliases` 键集、`P.ownByModPath` 首段集两两互斥，以下三支互不重叠：
   - **分支 1（`seg0 === "std"`）**：按 §9 `R4` 裁定校验调用方 `P` 的 `std` 依赖资格后，目标包指向标准库 `PkgCatalog`，在其 `ownByModPath` 中查 `"std." + rest.join(".")`（1 段 `import std` 按既有规则报 `E0347`；磁盘上尚未落地的 vNext 标准库模块如 `std.fiber` 保持既有 `unloaded` 行为）。
   - **分支 2（`P.depAliases.has(seg0)`）**：命中 `P` 自身 `[dependencies]` 中的局部别名 `<alias> = seg0`：
     - 若 `target.kind === "unloaded"`：返回 `{ kind: "unloaded", unloadedPrefix: "?${P.pkgId}::${path.join(".")}" }`；
     - 若 `target.kind === "loaded"`，取出被调包目录 `D = catalogs.get(target.targetPkgId)!`：
       - `rest.length === 0`（`import <alias>` 或 `import <alias>.{...}`）：定位 `D.rootModule`（不存在根门面则报 `E0347`）；
       - `rest.length > 0`（`import <alias>.<subPath>`）：在 **`D.submodules` 内部**查 `subPath = rest.join(".")`：
         - 不存在 → 报 `E0347`（`包 \`${seg0}\` 里没有模块 \`${subPath}\``）；
         - 存在但 `vis !== "pub"` → 报 `E0504`（跨包导入未导出模块，对齐 `E0504-N1`、`T28`）；
         - 存在且 `vis === "pub"` → 命中 `D` 的该 `LoadedModule`！
     - **关键隔离性**：无论 `D` 内部 `module` 头写的是 `module json` 还是 `module foo`，调用方 `P` 只认自己的别名 `acme_json`；同时 `D` 自己的依赖绝不会出现在 `P.depAliases` 中！
   - **分支 3（其余 `seg0`）**：
     - 若当前处于**有清单包模式**（`P !== null`）：**只查 `P.ownByModPath.get(path.join("."))`**（同包模块互见，`pkg` 与 `pub` 均可见）：
       - 命中 → 返回同包模块；
       - 未命中 → **Fail-Closed 直接报 `E0347`**（见 §5 防线 `FC-1` 与 §9 `R2`）！绝不回退去查其他包的模块，也绝不把未在 `[dependencies]` 声明的名字当成 `unloaded` 放行（彻底封死探针 `P3a` 传递依赖越权与 `P3c` 绕过局部别名）。
     - 若当前处于**无清单单文件模式**（`P === null`）：1 段 `import x` 由 `checkModuleGraph` 报 `E0504`（保持 `T27`）；2 段及以上 `import geo.shapes` 返回 `kind: "unloaded"`（保持 `E0345-P27`/`N75`、`E0350-*` 单文件外部模块语料 100% 兼容）。

### 2.4 同包重复 `module` 路径、命名冲突与配对一致性校验（解决 `D60 (c)`）

在 `module/package.ts` 的两个精确入口做前置硬拦截，产出的诊断并入 `LoadedPackage.manifestDiags`（随 `checkFile` / `jenny check` 统一输出）：

1. **`parseTapestry` 与单包清单校验（`package.ts:329`）**：
   - 解析 `[modules]`、`[dependencies]`、`[ffi]` 表时检测表内重复键；`[modules]` 出现重复逻辑模块键、两个不同键指向同一物理文件对、或 `[dependencies]` 别名与本包模块命名空间/`"std"` 冲突（§2.3 排他约束）时，硬报 **`E0514_INVALID_PACKAGE_MANIFEST`**（依据 [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.2 L61）。
2. **`parsePairedModule` 与单包扫描登记（`package.ts:468–612`）**：
   - **配对头一致性**：同一文件对 `<stem>.jni` 与 `<stem>.jn` 双方均写了 `module` 声明但路径不一致时（探针 `P4c`），不再用 `.jn` 静默覆盖 `.jni`，直接记录诊断（建议码号 `E0501`，见 §9 `R1`）。
   - **`[modules]` 键与文件顶部 `module` 头一致性**：若文件由 `[modules]` 显式映射为逻辑模块 `<key>`，而文件顶部写了与之冲突的 `module` 路径（既不等于 `<shortName>.<key>` 也不等于相对 `<key>`），记录诊断（建议码号 `E0501`，见 §9 `R1`）。
     > *兼容注记*：既有单测 `T29`（`flow_summary_tests.ts:406-410`）在 `dep/Tapestry.toml` 写了 `[package] name = "spoof"`、`[modules] api = { path = "api.jn", vis = "pub" }`，而 `dep/api.jn` 写了 `module dep.api`。若 `R1` 拍板按 `P-13` §2.3 L82 严格校验，在 `T3b` 同步将 `T29` 夹具 `dep/api.jn` 第 1 行更正为 `module spoof.api`（不影响该用例对 `E0504` + `E0513` 的测试意图）。
   - **同包多文件 stem 重复 `module` 路径（探针 `P4a`）**：在构建单个包 `P` 的 `ownByModPath` 时，维护 `seenInPkg: Map<string, LoadedModule>`。若包 `P` 内两个不同物理文件对（`m1.stem !== m2.stem`）解析出相同的非空逻辑模块路径 `m.module`，在后出现的文件 `ModuleDecl.span` 上硬报重复模块错误（候选码号见 §9 `R1`），绝不静默丢弃。

### 2.5 `displayName` 同名模块诊断消歧（含 `?` 未装载键）与 `gen.ts` 标识符严格单射编码

1. **`verify/type_names.ts` 的 `displayName`（覆盖已装载键与 `?` 未装载键，`T3a-m3`）**：
   - `installNameTable(files, extraKeys, pkgLabels?)` 在建立 `activeNames` 时，统一处理两类键的包前缀剥离与冲突消歧：
     - **已装载键**（`Value~path:f:/.../acme::json`）：提取 `(pkgId, modPath, declName)`：
       - 当本次检查范围内同一 `(modPath, declName)` 仅对应唯一 `pkgId`（如标准库 `std.io.IoError` vs `<main>:IoError`，或同包 `app.a:Token` vs `app.b:Token`）时，剥去 `pkgId::` 显示为 `std.io.IoError`、`IoError（本模块）`、`app.a.Token`——**与现有 `D56` 全部诊断字面保持 100% 一致，绝不泄漏本机绝对路径 `path:f:/...`**；
       - 当两个不同 `pkgId` 具有**完全相同的 `(modPath, declName)`**（如 `@acme/json` 与 `@simd/json` 同写 `module json` 与 `struct Value`）时，`displayName` 冠上包可读标签 `<pkgLabel>`（优先取调用方包 `[dependencies]` 的局部别名如 `acme_json`，否则取被调包 `[package].name` 如 `@acme/json`，兜底取目录基名），渲染为 `acme_json::json.Value` vs `simd_json::json.Value`（或 `@acme/json::json.Value`），彻底杜绝 `需要 json.Value，实际是 json.Value`。
     - **`?` 未装载外部键**（有包模式下 `fullForm` 为 `Thing~?path:f:/.../app::ext·sub`，单文件模式下为 `Point~?geo·shapes`）：`displayName` 同样先剥去开头的 `?` 以及可选的 `<callerPkgId>::` 作用域前缀，将 `·` 还原为 `.`，默认显示为 `ext.sub.Thing` / `geo.shapes.Point`；仅当两个不同调用方包存在同名未装载外部路径 `(extModPath, declName)` 碰撞时，冠上 `<callerPkgLabel>::ext.sub.Thing`，**同样绝不将 `path:f:/...` 泄漏进任何诊断消息**。
2. **`backend/js/gen.ts` 的 `ident(name)` 逐字符可逆单射转义 + 发射重名断言（`T3a-M2`）**：
   - 现行 `ident`（`gen.ts:182`）做 `name.replace(/[^A-Za-z0-9_]/g, "_")`，`/a/b` 与 `/a_b` 会撞成同一 JS 标识符；而追加 32 位哈希后缀理论上仍有散列碰撞可能。
   - 改为**严格单射（逐字符可逆）转义函数 `ident(name)`**：
     - `[A-Za-z0-9]` 字符原样输出；
     - 下划线 `_` 转义为双下划线 `__`；
     - 其余任意 UTF-16 码元 `ch`（如 `~`、`:`、`/`、`·`、`.`、`-`）转义为 `_x${ch.charCodeAt(0).toString(16).padStart(4, "0")}_`。
     - **单射性证明**：在输出串中，`__`（第 2 个字符为 `_`）与 `_x<4hex>_`（第 2 个字符为 `'x' !== '_'`）前缀码严格互斥，从左到右可唯一无损解码回原始字符串 `name`，因此不同 `uname` 在数学上 **100% 不可能生成相同的 JS 标识符**。
   - 同时在 `gen.ts` 增加发射期冲突断言表 `emittedJsIdents: Map<string, string>`（列入 §5 防线 `FC-8`），双重兜底。

---

## 3. 全管线消费方逐段核查（Full Pipeline Consumer Audit）

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 全部管线阶段与周边工具逐一核查，确保无任何平行裸模块路径表残留：

| 管线阶段 / 文件 | `d1bc7799` 现状与行号 | 新设计下的生产 / 消费方式 | 是否残留裸模块表 |
| :--- | :--- | :--- | :--- |
| **前端词法 / 解析 / 门禁**<br>`frontend/*` | 不接触跨文件模块身份 | 不变 | 否 |
| **Surface → Core 降级**<br>[`core/lower.ts`](../../../compiler/src/core/lower.ts) L21–L30 | `coreOf(sfile)` WeakMap 1:1 缓存 `Core.ModuleFile` | `Core.ModuleFile` 新增可选 `pkgId` / `pkgModKey`（列入 `NON_CHILD_KEYS`）；`stampModuleIdentity` 对 `coreOf(m.file)` 原地盖章并做重复盖章同值断言（`FC-5`） | 否 |
| **Core 身份原语**<br>[`core/ast.ts`](../../../compiler/src/core/ast.ts) L170–L192 | `moduleKeyOf`（L175）只读 `file.module`；`declKeyOf`（L170）拼 `${modKey}:${name}` | `moduleKeyOf` 优先返回 `file.pkgModKey`；新增 `splitDeclKey(dk)` 统一用 `lastIndexOf(":")` 拆分 `(modKey, name)`，供全仓复用 | 否 |
| **包与模块装载器**<br>[`module/package.ts`](../../../compiler/src/module/package.ts) L69–L89、L533–L885 | 全局 `byPath`、全局 `depDirs`；`declOwner`（L822 已用 `lastIndexOf(":")`、L826 查 `pkg.byPath.get(mod)`） | 删除 `LoadedPackage.byPath` 与全局 `depDirs`；改为 `catalogs: ReadonlyMap<PkgId, PkgCatalog>` 与 `moduleByKey: ReadonlyMap<PkgModKey, LoadedModule>`（若 §9 `R3` 选 C，同步解析可选空表 `[workspace]` 并记录 `projectRoot`）；`scanEdges` 按所属包的 `PkgCatalog` 解析；`declOwner` L826 改为 `pkg.moduleByKey.get(mod) ?? null`，使 `checkOrphanImpls` 对全包图任意模块精确比较 `packageOf`（修复探针 `P5`） | **已根除** |
| **包级打标入口**<br>[`resolve/stamp_package.ts`](../../../compiler/src/resolve/stamp_package.ts) L21–L46 | `stampPackage` 传全局扁平 `loaded` 给 `ModulePaths`；`stampInputs` 传伪包 `<gen>` | `stampPackage(pkg)` 对每个模块 `m` 传入 `scopeForPkg(pkg, m.pkgId)` 构造每包隔离的 `ModulePaths`；`stampInputs` 接收可选 `LoadedPackage`（由 `jenny.ts` / `corpus.ts` 传入），多包执行时复用真实 `pkg` 作用域而非扁平 `<gen>` | **已根除** |
| **模块路径与可见性解析**<br>[`resolve/module_paths.ts`](../../../compiler/src/resolve/module_paths.ts) L20–L262 | `this.byPath` 扁平表；`ModuleMember` 仅存裸 `modPath`；`keyOfMember`（L239）调 `declKeyOf(m.modPath, m.name)` | 构造器改为接收调用方包的 `PackageScope`（`currentPkgId`、`catalogs`）；`ModuleMember` 新增 `readonly modKey: string`（即目标声明定义模块的 `PkgModKey`，穿透 `pub import` 后仍保留原定义模块的 `PkgModKey`）；`keyOfMember` 改为 `declKeyOf(m.modKey, m.name)` | **已根除** |
| **名字解析器**<br>[`resolve/resolver.ts`](../../../compiler/src/resolve/resolver.ts) L168–L250、L564–L765 | 本文件符号用 `moduleKeyOf(file)`；跨模块用 `paths.keyOfMember` / `moduleKeyOf(r.mod)` | 因 `moduleKeyOf(file)` 与 `ModuleMember.modKey` 均已升级为 `PkgModKey`，`TypeName.declKey`、`TypeName.declSegs`、`IdentExpr.declKey`、`FieldExpr.declKey` 自动写入 `<pkg_id>::<mod_path>:<name>`；导入别名绑定（`import acme_json`）将 `"acme_json"` 绑到目标 `LoadedModule` | 否 |
| **唯一名与诊断显示表**<br>[`verify/type_names.ts`](../../../compiler/src/verify/type_names.ts) L24–L107 | `fullForm` 已用 `lastIndexOf(":")`；`displayName` 直接拼 `mod.name` | `fullForm` 原生兼容 `<pkg_id>::<mod_path>:<name>`；`installNameTable` 与 `displayName` 增补跨包同 `modPath` 消歧及 `?` 未装载键 `<callerPkgId>::` 剥离（§2.5 第 1 条） | 否 |
| **声明与类型检查器**<br>[`verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts) L455–L830、L1506、L5958–L5965 | `buildIndex` 用 `modKeyIn` + `declKeyOfDecl`；L5962 `hostNameOf` 写了 `unameOfKey(declKeyOfDecl(r.member.modPath, r.member.name))` | **关键修复点**：L5962 `r.member.modPath` **改为 `r.member.modKey`**（即 `return unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name));`）！其余全部走 `nomName` / `identName` / `unameOfKey(e.declKey)`，自动继承包级唯一性 | **L5962 已定位清除** |
| **布局与 `typeid<T>()`**<br>[`sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) L546–L610、L773–L798 | L775 把所有非 `<main>` 拼成 `<main>::${keyed.mod}`；`splitDeclKey` 已用 `lastIndexOf(":")` | L775 改为 `keyed.mod === "<main>" \|\| keyed.mod.includes("::") ? keyed.mod : \`<main>::${keyed.mod}\``（若 §9 `R3` 已裁定选项 B：在此处将本地 `path:` 前缀规范为相对入口包根 `rootDir` 的正斜杠相对路径） | 否 |
| **借用 CFG 构建与所有权检查**<br>[`sema/check.ts`](../../../compiler/src/sema/check.ts) L60–L83；[`borrow_cfg/build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts) L220、L1109、L1204–L1212；[`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts) L1948–L1975 | ① `borrow_cfg/build.ts:220` `opaquePath` 用了 `declKeyOfDecl(r.member.modPath, r.member.name)`；② `externalImpls` 与 `tab.sigs` 用裸函数名 / `shortMod.fn` 建表，且 `depImpl` 未按 `dep` 自身包作用域打标 | ① `build.ts:220` 改为 `declKeyOfDecl(r.member.modKey, r.member.name)`；② `sema/check.ts`（保留 `T2` 的 `withSkipsMuted` 包裹）对每个 `dep` 用 `scopeForPkg(pkg, dep.pkgId)` 打标，并以 `declKeyOfDecl(dep.pkgModKey, it.name)` 为键登记 `externalImpls`；③ `build.ts` 与 `ownership_checker.ts` 对带 `declKey` 的跨模块调用（`IdentExpr.declKey` / `FieldExpr.declKey`）优先按 `unameOfKey(declKey)` 查 `tab.sigs` 与 `externalImpls` | **已根除** |
| **全包效果与能力推导**<br>[`verify/effect_inferencer.ts`](../../../compiler/src/verify/effect_inferencer.ts) L65–L89、L209–L387、L1324–L1338 | `aliasTable` 走 `pkg.edges`（直接持 `LoadedModule` 引用）；类型/Trait 表用 `declKeyOfDecl(moduleKeyOf(coreOf(m.file)), name)` | 因 `pkg.edges` 已按调用方包隔离构边、且 `moduleKeyOf(coreOf(m.file))` 返回 `PkgModKey`，`structFields`、`traitDecls`、`methodsByType`、`traitImplMethods` 及 `E0506` 的 `traitMod` 反查（L1324）自动跨包隔离；另将 L213 `tlsNames` 改为按模块局部或 `dk(it.name)` 记录以免跨包同名静态变量误染 `@tls` | 否 |
| **单文件/包检查编排与门禁自检**<br>[`check_file.ts`](../../../compiler/src/check_file.ts) L130–L215；[`verify/type_wellformed.ts`](../../../compiler/src/verify/type_wellformed.ts)；[`tools/skip_gate.ts`](../../../compiler/tools/skip_gate.ts) L50–L73（及 `T2` 新增 `unitHasUnloadedImport`） | `check_file.ts` 收集 `depAsts` 并传入 `pkgScope`；`skip_gate.ts` 的 `externalOnLoadedModule` 与 `T2` 新增的 `unitHasUnloadedImport` 按扁平裸模块名判断已装载/未装载 | `check_file.ts` 构造 `scopeForPkg(pkg, entryMod.pkgId)` 传入 `checkModuleReport`；`skip_gate.ts` 的 `externalOnLoadedModule` 与 **`unitHasUnloadedImport` 同步改为通过入口包的 `PackageScope` / `resolveImportInPkg` 判定**（保住 `E34` `R4b` 门禁精度，`FC-6`） | **已根除** |
| **JS 参考后端与 CLI 驱动**<br>[`backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) L84–L107、L182、L292–L351、L986–L990、L2388；[`backend/js/run.ts`](../../../compiler/src/backend/js/run.ts)；[`backend/js/corpus.ts`](../../../compiler/src/backend/js/corpus.ts)；[`jenny.ts`](../../../compiler/src/jenny.ts) L156–L178 | `jenny.ts` 丢弃 `LoadedPackage` 重解析（`T5` `D66` 先打通扁平装载）；`gen.ts:90` `dictTmpl` 丢弃 `r.declKey`；`gen.ts:182` `ident` 非单射；`gen.ts:348` `typeQuery` 受后续 `activeNames` 切换影响 | ① 在 `T5` `D66` 基础上把 `LoadedPackage` 传入 `load` → `generateJs` → `stampInputs(asts, pkg)`，保留每包 `pkgModKey` 与 `[dependencies]` 别名；② `dictTmpl` 保留 `TypeName.declKey`；③ `generateJs` 捕获本次 `genNameTable` 并在 `typeQuery.layout`/`typeId` 调用时绑定该表；④ `ident(name)` 改用逐字符单射转义 + `FC-8` 重名断言；`emitError`（L990）与 `dynCast`（L2388）天然消费唯一名 `un` 自动跨包隔离 | **已根除** |

---

## 4. 身份拷贝点全仓 Grep 清单（Exhaustive Copy-Site Inventory）

对 `compiler/src/` 全仓执行 AST 构造与浅拷贝 grep（检索 `kind:\s*"(TypeName|IdentExpr|FieldExpr)"`、`declKey`、`declSegs`、`keyOfMember`、`\.modPath`、`\.byPath`、`\{\s*\.\.\.`），逐一核定身份键保持策略：

### 4.1 必须修改的身份构造 / 消费点（共 6 处，引文均在 `d1bc7799` 上逐字核对）

| # | 文件与行号（`d1bc7799`） | `d1bc7799` 逐字现行写法 | 问题 | 修改方案 |
| :--- | :--- | :--- | :--- | :--- |
| **C1** | [`resolve/module_paths.ts`](../../../compiler/src/resolve/module_paths.ts) L22–L29、L239–L241 | `readonly modPath: string;`（`ModuleMember`）与 `keyOfMember(m: ModuleMember): string { return declKeyOf(m.modPath, m.name); }` | 丢失 `pkg_id`，且 `pub import` 重导出时需保留原定义模块的 `PkgModKey` | `ModuleMember` 增加 `readonly modKey: string`（取原定义模块的 `moduleKeyOf(defFile)`）；`keyOfMember` 改为 `return declKeyOf(m.modKey, m.name);` |
| **C2** | [`verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts) L5962（`hostNameOf`） | `if (r !== undefined && r.member.kind === "type" && r.rest.length === 0) return unameOfKey(declKeyOfDecl(r.member.modPath, r.member.name));` | 模块限定类型宿主（如 `io.IoError.BrokenPipe`、`mod.Box.make()`）用裸 `r.member.modPath` 拼键，与包级索引键失配 | 改为 `if (r !== undefined && r.member.kind === "type" && r.rest.length === 0) return unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name));` |
| **C3** | [`verify/borrow_cfg/build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts) L220（`opaquePath`） | `return [unameOfKey(declKeyOfDecl(r.member.modPath, r.member.name)), ...links.slice(i + 1).map((l) => l.name)];` | 借用 CFG 解析模块限定类型成员链时用裸 `r.member.modPath` 拼键，导致跨包类型唯一名与 `decl_check` / 签名表失配 | 改为 `return [unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name)), ...links.slice(i + 1).map((l) => l.name)];` |
| **C4** | [`backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) L89–L90（`dictTmpl`） | `case "TypeName": return JSON.stringify({ kind: "TypeName", path: [nm ?? nomName(r)], segArgs: [(r.segArgs[r.segArgs.length - 1] ?? []).map(() => h())] });` | 擦除 `r.declKey` 导致泛型字典运行期 `typeid<T>()` 落入 `<main>` 分支，与静态 `typeid<pkg.T>()` 不一致 | 在序列化对象中保留 `...(r.declKey !== undefined ? { declKey: r.declKey } : {})` |
| **C5** | [`sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) L775（`canonicalTypeParts`） | `const mod = keyed.mod === "<main>" ? "<main>" : \`<main>::${keyed.mod}\`;` | 把已含 `<pkg_id>::<mod_path>` 的 `keyed.mod` 二次冠上 `<main>::` | 改为 `const mod = keyed.mod === "<main>" \|\| keyed.mod.includes("::") ? normPkgModForTypeId(keyed.mod, ctx) : \`<main>::${keyed.mod}\`;`（按 §9 `R3` 裁定归一化） |
| **C6** | [`module/package.ts`](../../../compiler/src/module/package.ts) L822–L826（`declOwner`） | `const i = key.lastIndexOf(":"); if (i < 0) return null; const mod = key.slice(0, i); if (mod === "<main>") return pkg.entry; return pkg.byPath.get(mod) ?? null;` | L822 已是 `lastIndexOf(":")` 无需改；但 L826 查扁平 `pkg.byPath.get(mod)` 在跨包同名模块时归属包判错（探针 `P5`） | L822–L825 保持不变，仅将 L826 改为 `return pkg.moduleByKey.get(mod) ?? null;`（`mod` 即精确 `PkgModKey`） |

### 4.2 已验证保持 `declKey` / `declSegs`（或合成内建/占位无需改）的站点全集

以下全仓其余全部 `TypeName` / `IdentExpr` / `FieldExpr` 构造与 `{ ...t }` 拷贝点均已逐行核查确认无需额外补丁（格式改变后原样透传完整 `DeclKey` 字符串）：

1. **原样透传 `{ ...t, ... }` 或显式拷贝 `declKey` / `declSegs` 的站点（安全）**：
   - [`core/lower.ts`](../../../compiler/src/core/lower.ts) L39–L99（Surface→Core 初次构造，由下游 `resolver` 统一写入 `declKey`）。
   - [`verify/predicates.ts`](../../../compiler/src/verify/predicates.ts) L157（`substType`: `{ ...t, segArgs }` 保留 `t.declKey`、`t.declSegs`）。
   - [`sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) L119（`substTypeExpr`: `{ ...t, segArgs }` 保留 `t.declKey`、`t.declSegs`）。
   - [`verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts) L377（`expandAliasWithMap`: `{ ...body, segArgs }` 保留别名体 `declKey`）、L641 & L726（`ImplDecl` 合成 `ownerT` 显式拷贝 `declKey`、`declSegs`）、L878（trait 默认织入 `substSelf` 显式写入 `ownerT.declKey`）、L1498（`mkLocalTypeName` 用 `uOf(name)` 写入当前文件的包级 `DeclKey`）、L3048（`substType` `{ ...t, segArgs }`）、L4230 / L4249（枚举构造推断用 `idx.declKeys.get(ownerUn)` 写回包级 `DeclKey`）、L6365（关联常量投影保留 `declKey`）。
   - [`backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) L749 & L759（`resolveTypeFull`: `{ ...body }` / `{ ...t, segArgs }` 保留 `declKey`）。
2. **合法无 `declKey` 站点（内建标量、泛型形参占位、`Self`、`assertTypeKeys` 白名单内）**：
   - `decl_check.ts` L184–L192（内建 `ISIZE`/`BOOL`/`U8`/`VOID`/`STR`/`NEVER`/`ANY_ERROR`）、L579（内建 `SlotPut<T>` 形参 `"T"`）、L1120/L1170/L1228（模式生成用形参名）、L3114（未解槽占位形参名）、L5476–L5501（`normType` 仅在无 `declKey` 的内建/自指回退分支构造，有 `t.declKey` 时走 L5473 `{ ...t, segArgs }` 原样保留）、L8011（`checkMissingImpls` 错误提示对比用临时节点）。
   - `gen.ts` L363–L373（内建 `Range` / `BUILTIN_TYPE_SET_ALIASES` 标量名）、L2406（类型集分支候选标量名）。

---

## 5. Fail-Closed 防线逐条编号清单（Numbered Fail-Closed Checklist）

按 [`implementation_sop.md`](../../rules/implementation_sop.md) §4.2 第 4 条与 §5 `G4` 要求，确立以下 **8 条必做硬防线**（`T3b` 交付时须在任务日志中逐号回填落地的 `文件:行号`）：

- **`FC-1`（有清单包禁止未声明根段回退 `unloaded`）**：当调用方模块所属包存在 `Tapestry.toml`（`currentPkgId !== ""`）时，`import <seg0>...` 若既不满足 `std` 规则（§9 `R4`）、亦不在**调用方包自身** `[dependencies]` 键集合中、亦不在调用方包自身 `ownByModPath` 中，必须在 `checkModuleGraph` / `ModulePaths` 立即报 **`E0347_UNDECLARED_NAME`**（待 §9 `R2` 确认码号），**严禁**返回 `kind: "unloaded"`。
- **`FC-2`（已装载路径依赖禁止降级为 `unloaded`）**：凡 `Tapestry.toml` `[dependencies]` 中带 `path = "..."` 的条目，若路径不存在或缺少 `Tapestry.toml` / 入口模块，必须在装载/导入处报硬诊断（路径无效报 `E0514`，模块不存在报 `E0347`），**严禁**因 `ModulePaths` 查表失败而降级为 `unloaded`（封死探针 `P1a_bogus`）。
- **`FC-3`（跨包模块可见性先于成员查找拦截）**：命中依赖别名 `D` 后访问 `<alias>.<subPath>`，若 `D` 中存在该模块但 `vis !== "pub"`，固定报 **`E0504_UNEXPORTED_MODULE`**，且不继续产生级联 `E0347`（保持 `D57` / `E0504-N1..N3` 契约）。
- **`FC-4`（同包模块唯一性与依赖别名互斥硬门禁）**：同一 `PkgId` 内出现：① 重复 `[modules]` 键或指向同一物理模块对（`E0514`）；② `[dependencies]` 别名与本包 `shortName`、本包自有模块首段或保留名 `"std"` 冲突（`E0514`，`T3a-m1`）；③ 配对 `.jni`/`.jn` 顶部 `module` 路径不一致、文件顶部 `module` 头与 `[modules]` 显式键冲突、或两个不同文件 stem 声明同一非空 `module` 路径（`E0501` / §9 `R1`），均在 `LoadedPackage.manifestDiags` 硬报错，禁止静默覆盖或按分支先后遮蔽。
- **`FC-5`（`stampModuleIdentity` 幂等断言与 `assertTypeKeys` 格式断言）**：① `stampModuleIdentity` 若检测到 `Core.ModuleFile` 已有不同的 `(pkgId, pkgModKey)`，立即抛内部错误断言（`T3a-m4`）；② 强化 [`verify/type_wellformed.ts`](../../../compiler/src/verify/type_wellformed.ts) L109–L144 的 `assertTypeKeys`：检查前任何非内建、非泛型形参、非 `Self` 的 `TypeName` 必有 `declKey`，且有包模式下的已装载类型（非 `?` 开头）断言 `declKey` 必含 `"::"`（`<pkg_id>::<mod_path>:<name>`），防止任何路径漏回裸 `<mod_path>:<name>`。
- **`FC-6`（`skip_gate` `E34` 门禁全口径包作用域同步）**：[`tools/skip_gate.ts`](../../../compiler/tools/skip_gate.ts) 的 `externalOnLoadedModule` 与 `T2` 新增的 `unitHasUnloadedImport` 同步接入调用方包的 `PackageScope` / `resolveImportInPkg`：凡目标落在已装载包模块上的表达式出现 `ty.kind === "external"`，或单元不存在真实 `unloaded` 导入却产生 `external` 跳过，`E34` 门禁直接判红（`T3a-M4`）。
- **`FC-7`（孤儿规则 `E0513` 全包图精确 `PkgId` 判定）**：[`module/package.ts`](../../../compiler/src/module/package.ts) `checkOrphanImpls` 的 `declOwner`（L826）改为只查 `pkg.moduleByKey.get(mod)`（`mod` 为 `<pkg_id>::<mod_path>`），对 `pkg.modules` 中每个模块 `m` 精确核对 `packageOf(ownerMod) === packageOf(m)`；未命中或属其他 `PkgId` 一律判为外部声明（封死探针 `P5`）。
- **`FC-8`（JS 后端符号名发射单射重名断言）**：[`backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) 除采用逐字符可逆转义 `ident(name)` 外，在生成期维护 `emittedJsIdents: Map<string, string>`（`jsIdent -> sourceKey`）；一旦两个不同 `sourceKey` 映射到相同 `jsIdent`，立即抛内部错误阻断生成，杜绝静默合并（`T3a-M2`）。

---

## 6. 提交分批、先红后绿验证与配对同构探针设计

### 6.1 `T3b` 建议提交批次（遵循 `G2 先红 → G3 实现 → G4 导出副本自检 + 撤回变异`）

| 批次 | 内容与范围 | 先红用例（G2）与转绿目标（G3 / G4） |
| :--- | :--- | :--- |
| **Batch 1**：包目录隔离、局部别名解析与同包重名/别名冲突拦截（`package.ts`、`module_paths.ts`、`Core.ModuleFile` 盖章） | 建立 `PkgId`、`PkgModKey`、`PkgCatalog`、`moduleByKey`、每包 `depAliases`、`Core.ModuleFile.pkgModKey`，实现 `FC-1`～`FC-4`、`FC-5` 前半与 `FC-7`，删除 `LoadedPackage.byPath` 与全局 `depDirs` | 先落 `P3a`（传递依赖越权红）、`P3c`（绕过局部别名红）、`P4a/P4b/P4c`（同包重复 `module` / `[modules]` 重复键 / 配对头不一致红）、依赖别名撞本包模块名红、`P5`（同名模块绕过 `E0513` 红）→ 实现后全绿 |
| **Batch 2**：全管线消费者收口与执行链贯通（`decl_check.ts`、`type_names.ts`、`type_id.ts`、`sema/check.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`、`effect_inferencer.ts`、`gen.ts`、`jenny.ts`、`skip_gate.ts`） | 修复 §4.1 的 `C1`～`C6`、跨模块 `FlowImpl` 按 `DeclKey` 建表、`displayName` 消歧（含 `?` 键）、`gen.ts` 单射 `ident` + `FC-8` + `dictTmpl` 保 `declKey`、`jenny.ts`（在 `T5` `D66` 基础上）传 `LoadedPackage`、`skip_gate.ts` 同步 `FC-6`、开启 `FC-5` 后半 `"::"` 断言 | 先落 `P1a_bogus`、`P1b_typed`、`P1d` 与 **§6.2 全部 8 组配对同构探针**（红）→ 全线转绿；导出副本跑 `regress --full`、`--catalog`、新种子 `fuzz` 及 2～4 刀核心分支撤回变异（SOP §5 `G4`） |
| **Batch 3**：规范回填（按 §9 裁定同步更新规范与 `diagnostic_sync.ts`）与任务日志闭环 | 按 [`spec_change_sop.md`](../../rules/spec_change_sop.md) 同批回填 `R1`/`R3`/`R4` 涉及的规范条文并跑 `diagnostic_sync.ts`；提交 `docs(tasks)` 任务日志（含 `FC-1`～`FC-8` 行号对照表）与交接汇总 | `docs_links.ts` 不新增断链，`patch_census.py` 实测入账 |

### 6.2 配对同构探针设计（Paired Isomorphism Probes，共 8 组）

在 [`compiler/tests/sema/type_identity_tests.ts`](../../../compiler/tests/sema/type_identity_tests.ts)（及对应 `spec_corpus` 目录）构建**配对同构探针矩阵**：第 1～7 组均同时构造**控制组**（两依赖包内部 `module` 不同名：`module acme_j` vs `module simd_j`）与**碰撞实验组**（两依赖包内部 `module` 完全同名：`module json` vs `module json`，且结构体 `Value`、错误类型 `Err`、Trait `Codec`、自由函数 `parse`、借用摘要函数 `pick` 全部同名但定义/语义互异），断言两组在 `check` 与 `run` 上**结论与运行结果严格一致**：

1. **类型名义不等与诊断可读性（正/反成对）**：
   - 反例：把 `simd_json.parse()` 传给 `acme_json.consume(v: acme_json.Value)` → 必报 `E0345`，且错误消息含包区分前缀（非 `需要 json.Value，实际是 json.Value`，亦不含磁盘绝对路径；含 `?` 未装载外部类型碰撞消息同样不泄漏绝对路径，`T3a-m3`）。
   - 正例：同一函数内同时持有 `av: acme_json.Value`（`{ a: 42 }`）与 `sv: simd_json.Value`（`{ b: true }`），分别调用各自关联函数/方法与自由函数，`jenny check` 零诊断且 `jenny run` 返回精确计算值 `42`。
2. **`typeid<T>()` 静态求值与泛型字典动态求值一致性**：
   - 断言 `typeid<acme_json.Value>() != typeid<simd_json.Value>()`，且泛型函数 `fn dyn_id<T>() -> u64 { return typeid<T>() }` 下 `dyn_id<acme_json.Value>() == typeid<acme_json.Value>()`、`dyn_id<simd_json.Value>() == typeid<simd_json.Value>()`（覆盖 `C4` 与 `C5`）。
3. **Trait 实现、孤儿规则 `E0513` 与效果推导 `E0204`/`E0506`**：
   - 跨包同名 `module json` 下为对方 `pub trait Safe` 实现 `i64` → 必报 `E0513`（覆盖 `P5`）；
   - `acme_json` 的 `Codec` 方法纯计算、`simd_json` 的同名 `Codec` 方法触及 `Net`：调用前者不误报 `E0204`，未授权调用后者精确报 `E0204`。
4. **跨包同名模块同名函数的借用流摘要（`FlowImpl`）隔离**：
   - `acme_json.pick(x, y)` 返回 `x`（仅借第 1 参），`simd_json.pick(x, y)` 返回 `y`（仅借第 2 参）：第 2 参传入悬垂临时 `String.from_str("tmp").as_str()` 时，前者零诊断通过，后者精确报 `E0207_DANGLING_RETURN_VIEW`。
5. **同源菱形汇聚正例（`P1d` 的正例对照，防“修过头”误拒，`T3a-m2` ①）**：
   - `app` 依赖 `mida` 与 `midb`；`mida`（内部设局部别名 `j_left = { path = "../acme" }`）导出 `pub fn make() -> j_left.Value`，`midb`（内部设不同局部别名 `j_right = { path = "../acme" }`）导出 `pub fn take(v: j_right.Value) -> i64`，两者指向**同一个物理路径包** `deps/acme`（`module json`）。断言 `app` 调用 `midb.take(mida.make())` **`jenny check` 零诊断通过且 `jenny run` 返回精确字段值**。
6. **跨包同名模块同名 `error` 的运行期错误码与 `is` 匹配隔离（`T3a-m2` ②）**：
   - `acme_json` 与 `simd_json` 同为 `module json` 且各自定义 `pub error Err { Bad }`，分别经 `AnyError` 返回 `ea` 与 `es`：在 `jenny run` 中断言 `ea.error_code() != es.error_code()`，且 `ea is acme_json.Err` 为 `true`、`ea is simd_json.Err` 为 `false`（反之亦然，绝不串台）。
7. **跨包同名模块同名类型的 `dyn Trait` 擦除与 `.try_as<T>()` 动态向下转型隔离（`T3a-m2` ③）**：
   - 公共包 `api` 定义 `pub trait Item { fn score(self) -> i64 }`；`acme_json`（`module json`）与 `simd_json`（`module json`）各自的 `pub struct Value` 均实现 `api.Item`。将 `acme_json.Value { a: 77 }` 擦除为 `d: dyn api.Item` 后，在 `jenny run` 中断言 `d.dyn_type_id() == typeid<acme_json.Value>()`、`d.try_as<acme_json.Value>()` 非空且取出 `77`，而 **`d.try_as<simd_json.Value>()` 必为 `null`**。
8. **`[dependencies]` 命名空间隔离、别名冲突与同包重复模块全分支矩阵**：
   - 传递依赖越权 `import leaf`（`P3a`）→ `E0347`；绕过局部别名 `import json`（`P3c`）→ `E0347`；菱形异包同局部别名 `util` → `check` 零诊断且 `run` 精确区分；`[dependencies]` 别名与本包模块首段或 `"std"` 冲突 → `E0514`；同包双文件重复 `module`（`P4a`）、`[modules]` 重复键（`P4b`）、配对 `.jni`/`.jn` 头不一致（`P4c`）→ 各独立用例单分支命中对应诊断码（遵循 SOP §5 `G2` 单分支单格要求）。

---

## 7. 并行任务（`T2`、`T4`、`T5`）漂移与范围交集核对表（`T3a-M4`）

根据 [`s2_1c_retro_landing_plan.md`](./s2_1c_retro_landing_plan.md) §3 与[第 1 轮独立验收报告](../../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md)，`T2`、`T4`、`T5` 均先于或并行于 `T3b` 改动相关文件。`T3b` 开工（G0）时必须在合并后的最新 `HEAD` 上逐项复核下表：

| 并行任务 | 触及的交集文件 | 对方改动内容 | 本设计（`T3b`）衔接要求 |
| :--- | :--- | :--- | :--- |
| **`T2`**<br>[`T-20261111-s2-1c-t2-p0`](../../handoff/T-20261111-s2-1c-t2-p0.md)<br>（已在 `S2.1c` 分支落地，待第 2 轮复验合回） | 1. [`compiler/src/jenny.ts`](../../../compiler/src/jenny.ts)<br>2. [`compiler/src/sema/check.ts`](../../../compiler/src/sema/check.ts)<br>3. [`compiler/src/verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts)<br>4. [`compiler/tools/skip_gate.ts`](../../../compiler/tools/skip_gate.ts) | 1. `cmdRun` 增加 `check` 前置与失败退出码（原 `d1bc7799` L161–L174 已下移）；<br>2. 跨模块依赖流摘要推导包入 `withSkipsMuted`（台账 `D72`）；<br>3. 新增 `errorSynthMethod` 收口错误类型合成方法（`D68` 前半，`hostNameOf` 行号漂移）；<br>4. `R4b` 扩充 `E34` 时新增 **`unitHasUnloadedImport`**（按裸模块路径判断导入是否未装载） | 1. 用 `sym.ts cmdRun` / `hostNameOf` 重新取行号；<br>2. `sema/check.ts` 改每包 `PackageScope` 打标与 `DeclKey` 键时保留 `withSkipsMuted` 包裹；<br>3. **关键联动（`FC-6`）**：必须同步把 `skip_gate.ts` 的 `unitHasUnloadedImport` 与 `externalOnLoadedModule` 一并改为按调用方包 `PackageScope` 判定，否则 `E34` 门禁在局部别名包上会失真 |
| **`T4`**<br>[`T-20261111-s2-1c-t4-names-types`](../../handoff/T-20261111-s2-1c-t4-names-types.md) | 1. [`compiler/src/resolve/resolver.ts`](../../../compiler/src/resolve/resolver.ts)<br>2. [`compiler/src/verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts)<br>3. [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) | 1. `resolver.ts`：`D63`/`D64 ①`/`D71`（局部值遮蔽）；<br>2. `decl_check.ts`：`D69`、`D67`、`m2-b`；<br>3. `gen.ts`：`D52`（位取反掩码）、`D53`（删 `evalConstExpr` 旧表回退） | 语义正交无冲突；`decl_check.ts` 的 `C2` 用 `grep "r.member.modPath"` 精确定位 `hostNameOf` 内那 1 行即可 |
| **`T5`**<br>[`T-20261111-s2-1c-t5-ty-coverage-run`](../../handoff/T-20261111-s2-1c-t5-ty-coverage-run.md) | [`compiler/src/jenny.ts`](../../../compiler/src/jenny.ts)、[`compiler/src/backend/js/run.ts`](../../../compiler/src/backend/js/run.ts)、[`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) | **`D66`**：“`jenny run` 装载依赖包模块；模块限定的关联函数调用（`a.Box.make(3)`）可生成” | **直接范围重叠**（对应本卡 §1.1 `(a4)`）：职责切分见 §9 **`R5`**（推荐 `T3b` 在 `T5` 验收合入后开工，直接在 `T5` 已打通的多模块 `run` 通路上升级为每包 `PackageScope` + `PkgModKey`） |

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
| `G`（全局可变侧信道 `let`） | `9` | 目标值：`<= 9`（待实测，相对于 `T2` 合入后基线净增 `0`） | 本任务严禁新增模块级可变 `let` 状态（`displayName` 消歧信息合并进现有 `activeNames` 表结构内） |

---

## 9. 裁定项汇总（共 5 项，用户 2026-11-11 已全部裁定）

以下 **`R1`～`R5`** 涉及规范条文间的口径差异或跨任务切分，按 [`AGENTS.md`](../../../AGENTS.md) 铁律第 1、3 条一次列齐，待复评通过后请用户统一裁定（凡涉及现行规范文字修订的选项，`T3b` 均须按 [`spec_change_sop.md`](../../rules/spec_change_sop.md) 同批完成回填与同步）：

### 裁定结果（用户 2026-11-11；`claude-acceptance` 记录）

| 项 | 裁定 | `T3b` 要做的 |
| :-- | :-- | :-- |
| `R1` | **选项 A** | `[modules]` 重复键报 `E0514`；配对头不一致、`module` 头与 `[modules]` 不一致、同包重复 `module` 路径报 `E0501`；同批把 P-13 §2.3 条文回填 `surface/02` §7 与 `next/08`；`T29` 夹具按选项 A 更正 |
| `R2` | **选项 A** | 有清单的包里导入未声明的根名报 `E0347` |
| `R3` | **选项 B** | `typeid<T>()` 散列输入里的本地路径包标识，用相对本次构建入口包根的正斜杠路径（入口根包为 `path:.`）；编译器内部查表、`DeclKey`、`E0513` 仍用绝对路径的 `PkgId`。**范围补充（评审报告 §6.2 第 5 条）：** core/04 §1.1 错误码的散列串（`fnv1a32("pkg.mod.ErrorName")`）里凡用到包身份的部分，用同一个归一后的包标识，不把本机绝对路径放进散列；`T3b` 开工时先实测现行实现用的是什么串，写进任务日志。同批回填 `surface/02` §4.3、`next/01` §2.2、core/04 §1.1 的相应说明 |
| `R4` | **选项 A** | `std` 为工具链内置包，免在 `[dependencies]` 声明；`PkgId` 固定 `"std"`；同批回填 `surface/02` §4.3 / §4.5 |
| `R5` | **选项 A** | `D66` 归 `T5`；`T3b` 以“`T5` 已合入”为前置条件 |

下面各小节保留裁定前的选项说明，供查阅。

### R1：同包内重复 `module` 路径与配对头不一致的诊断码（对应子问题 `(c)`）

- **现状与条文证据**：
  1. `Tapestry.toml` `[modules]` 表出现重复键或重复映射：[`surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.2（L61）已明确规定报 **`E0514_INVALID_PACKAGE_MANIFEST`**（无争议）。
  2. 同一包内**两个不同源文件对声明相同的 `module` 路径**（探针 `P4a`），以及**配对 `.jni` 与 `.jn` 顶部 `module` 路径不一致**（探针 `P4c`）、**文件顶部 `module` 路径与 `[modules]` 逻辑名不一致**：
     - 已拍板提案 [`package_and_module_system_proposal.md`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)（`P-13` v1.3 §2.3，**L82**）明确规定：*“缺失配对的 `.jni` 或 `.jn` 文件、配对的 `.jni` 与 `.jn` 顶部 `module` 路径不一致、文件顶部 `module` 路径与 `Tapestry.toml` `[modules]` 逻辑全名不一致、或**同包内逻辑模块名重复**，编译期硬报 **`E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`**。”*
     - 但该句尚未回填进现行 [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §7 第 1 条与 [`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) **L126**（现行条文只写了通配符导入与缺失配对文件）；而任务单 §1(c) 也提到了 `E0317_DUPLICATE_NAME` / `E0514` 作为备选。
- **建议方案（推荐选项 A，第 1 轮评审同意）**：
  - **选项 A（推荐，对齐已拍板 `P-13` §2.3 L82）**：`[modules]` 清单表重复键及依赖别名与本包模块名冲突报 **`E0514`**；配对 `.jni`/`.jn` 顶部 `module` 不一致、文件 `module` 头与 `[modules]` 不一致、以及同包多文件声明同一 `module` 路径统一报 **`E0501`**，并在 `T3b` 按 `spec_change_sop.md` 同批把该触发条件回填进 `surface/02` §7 第 1 条与 `next/08` L126（跑 `diagnostic_sync.ts`；同时更正单测 `T29` 夹具 `dep/api.jn` 第 1 行为 `module spoof.api`）。
  - **选项 B**：`[modules]` 清单表重复键报 `E0514`；配对 `.jni`/`.jn` 头不一致报 `E0501`；同包两个源文件声明相同 `module` 路径改报 **`E0317_DUPLICATE_NAME`**（按 `spec_change_sop.md` 回填 `surface/02` §7 第 3 条与 `next/08`）。

### R2：有 `Tapestry.toml` 的包内 `import <未声明根名>` 的诊断码（对应子问题 `(b)` 与防线 `FC-1`）

- **背景**：无清单单文件模式（无 `Tapestry.toml`）下，多段 `import geo.shapes` 代表“蓝图不可用外部模块”（`surface/02` §7 第 7 条，语料 `E0345-P27`/`N75`、`E0350-*` 依赖此行为）。但在**有 `Tapestry.toml` 的包**中，若源码写了 `import leaf`（传递依赖，未在本包 `[dependencies]` 声明）或 `import json`（本包 `[dependencies]` 已将其起别名为 `acme_json`），按防线 `FC-1` 必须报错拒绝。
- **建议方案（推荐选项 A，第 1 轮评审同意）**：
  - **选项 A（推荐）**：统一报 **`E0347_UNDECLARED_NAME`**（符合 `surface/02` §7 第 7 条“导入路径指向不存在的模块”，且报错不随工作区内是否存在同名传递依赖包而改变，满足包封装性）；有清单模式下仅对本包 `[dependencies]` **已显式声明**但无本地 `path` 的外部依赖条目（如 `ext = "1.0.0"`）保留 `unloaded` 外部类型通道。
  - **选项 B**：报 **`E0504_UNEXPORTED_MODULE`**（将“未在 `[dependencies]` 声明跨包依赖”归入包边界可见性违例，需同步补写 `surface/02` / `next/08`）。

### R3：本地 `path` 包在 `typeid<T>()` 规范化散列串中的 `PkgId` 表示（对应子问题 `(a)`）

- **背景与规范张力**：[`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.3（L93）规定本地路径包的唯一标识为 `path:<规范化绝对路径>`；[`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2（L343）规定 `typeid<T>()` 对 `<pkg_id>::<mod_path>:<CanonicalKey>` 求 64 位 FNV-1a，同时要求跨构建确定一致。而现行 `surface/02` §4.1 仅定义了“包根（`root_pkg_dir`）”，尚未定义多包工程的“项目根 / 工作区根（`project_root`）”标记。无论选哪一项，均需在 `T3b` 按 `spec_change_sop.md` 同批回填规范说明：
- **选项（用户 2026-11-11 裁定：选项 B）**：
  - **选项 A（严格按 `surface/02` §4.3 绝对路径字面）**：编译器内部与 `typeid<T>()` 散列输入统一采用 `path:<正斜杠规范化绝对路径>`（单文件模式为 `"<main>"`）。
    - *利弊*：同一个本地包无论作为根包单独构建还是作为外层包的路径依赖构建，在本机内 `typeid<T>()` 恒定一致且零碰撞；但同一仓库在不同机器/检出目录（如 `/home/ci/proj` vs `f:/proj`）下本地路径包的 `typeid<T>()` 数值与 `E0341` 碰撞判定随磁盘路径变化（需在 `next/01` §2.2 注明本地 `path:` 依赖的 `typeid` 作用域限本机工作区路径，发布包用 `<name>@<version>` 跨机器恒定）。
  - **选项 B（按本次构建入口包根 `root_pkg_dir` 相对路径）**：编译器内部查表与 `E0513` 仍用 `path:<正斜杠规范化绝对路径>`；仅在计算 `typeid<T>()` 散列输入时规范化为相对于本次构建入口包 `rootDir` 的正斜杠相对路径 `path:<rel_from_root>`（入口根包自身为 `path:.`）。
    - *利弊*：零新清单语法，同一构建入口在不同机器/检出路径下 `typeid<T>()` 完全相同，且保留 `T29` 同 `[package].name` 不同目录包的互异性；**但同一个本地子库在“独立作为根包构建（`path:.`）”与“从上层应用依赖构建（`path:deps/acme`）”时得到的 `typeid<T>()` 不同**（需在 `surface/02` §4.3 / `next/01` §2.2 写明此相对入口包根语义）。
  - **选项 C（基于显式 `[workspace]` 项目根的相对路径）**：用户 2026-11-11 裁定本任务不采用。`[workspace]` 是新的清单语法，已写入 [P-13](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §5.1 作为待定增补，等后期再评审合入规范。选项 B 是它在没有 `[workspace]` 时的退化情形，以后加上不改变现有工程的散列值。

### R4（新增，`T3a-M3`）：标准库 `std` 是否必须在 `[dependencies]` 声明及其 `PkgId` 取值

- **现状与规范差异**：
  1. **现行规范**：[`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.3 示例（L85）将 `std` 写作普通路径依赖 `std = { path = "../std", allow_effects = ["IO"] }`，L93 的 `pkg_id` 规则仅列了 `path:<规范化绝对路径>` 与 `<name>@<version>` 两种（无 `"std"` 特例），L99 与 §4.5（L118）规定宿主能力子模块受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束；而提案 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2.5（L107）规定裸名 `std` 保留给官方标准库，§4 示例（L298）写为无路径的 `std = { allow_effects = ["Net"] }`。
  2. **现行编译器与语料实测**：`package.ts` L703–L712 对任何包的 `import std.X` 均免声明隐式挂载内置 `library/std`，`effect_inferencer.ts` L1280–L1282 仅在包显式写了 `[dependencies].std` 条目时才额外检查 Gate 1a（未写时只查 `[package] allow_effects` Gate 2）。全仓扫描 `compiler/tests/` 共有 **53 个含 `Tapestry.toml` 的 `spec_corpus` 夹具目录**（及 `flow_summary_tests.ts` 的 `T36` 等）在未写 `[dependencies].std` 的情况下直接使用了 `import std.*`。
- **建议方案（推荐选项 A）**：
  - **选项 A（推荐——延续工具链内置 `std` 免路径可导入，回填规范）**：
    1) `std` 为工具链内置保留包，任何包均可 `import std.<submod>` 而无需在 `[dependencies]` 填写本地 `path`；若 `[dependencies]` 显式写了 `std = { allow_effects = [...] }`（或测试覆盖路径），按双重门禁校验 Gate 1a + Gate 2；未写 `[dependencies].std` 时，纯计算模块（如 `std.str`）零配置可用，触及宿主能力的调用仍受 `[package] allow_effects`（Gate 2）硬约束（或规定未写 `std` 条目时宿主能力配额视同 `[package] allow_effects`）；
    2) 内置标准库的 `PkgId` 固定为保留标识 `"std"`（使 `std::std.io:IoError` 的 `typeid` 跨机器恒定，且不与任何用户 `path:` / `@scope/` 包碰撞）；
    3) 在 `T3b` 按 `spec_change_sop.md` 将上述内置 `std` 的 `pkg_id = "std"` 与免 `path` 规则回填至 `surface/02` §4.3 / §4.5（现有的 53 个语料夹具零改动保持全绿）。
  - **选项 B（严格要求 `[dependencies]` 显式声明 `std`）**：
    1) 有 `Tapestry.toml` 的包凡出现 `import std.*`，必须在 `[dependencies]` 中显式声明 `std = { allow_effects = [...] }`（工具链自动定位内置 `library/std`，无需手写 `path = "../std"`），未声明则同普通未声明包报 `E0347`；
    2) `std` 的 `PkgId` 取 `"std"`（或在 `surface/02` 严格不设特例时取 `path:<STD_DIR>`）；
    3) 选此项须在 `T3b` 同步为现有 **53 个 `spec_corpus` 夹具目录**及 `flow_summary_tests.ts` 相关用例补齐 `[dependencies] std = ...`。

### R5（新增，`T3a-M4`）：`D66`（`jenny run` 装载依赖包模块）在 `T5` 与 `T3b` 之间的职责切分

- **背景**：[`T-20261111-s2-1c-t5-ty-coverage-run`](../../handoff/T-20261111-s2-1c-t5-ty-coverage-run.md) 的第 3 项 **`D66`**（“`jenny run` 装载依赖包模块；模块限定的关联函数调用 `a.Box.make(3)` 可生成”）与本设计 §1.1 `(a4)` / §3 `jenny.ts`（`cmdRun` 将 `LoadedPackage` 传入 `load` / `generateJs`）修改同一条 CLI → 后端装载链路。
- **建议方案（推荐选项 A，采纳第 1 轮评审建议）**：
  - **选项 A（推荐——串行演进，零重复返工）**：`T5` 先在现行扁平模块模型上完成 `D66`（打通 `jenny run` 装载依赖模块与模块限定关联函数调用生成，落地 `D66` 验收探针）；**将“`T5` 已合入”列为 `T3b` Batch 2 的前置条件**，`T3b` 在 `T5` 已打通的 `run` 通路上直接把扁平模块表替换为每包 `PackageScope` + `PkgModKey`，沿用 `T5` 的 `D66` 探针并叠加 §6.2 跨包同名模块 `run` 探针。
  - **选项 B（`D66` 整体划归 `T3b`）**：从 `T5` 中移出 `D66`（`T5` 仅做 `D62` + `D65`），由 `T3b` 一次性完成多包 `run` 装载与包级身份隔离。

---

## 附录 R：第 1 轮独立评审意见处置对照表（v1 `217540e5` → v2）

评审报告见 [`2026-11-11_s2_1c_t1_t2_t3a_acceptance.md`](../../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md) §3（4 Major / 4 Minor）：

| 编号 | 评审发现摘要 | v2 修订位置与处置内容 |
| :--- | :--- | :--- |
| **`T3a-M1`** | `C2`（`decl_check.ts:5962`）、`C3`（`build.ts:220`）、`C6`（`package.ts:822-826`）三处“现行写法”引文非逐字复制，导致修改方案对不上 | **已逐字核对修正**（§3 对应行、§4.1 `C2`/`C3`/`C6`）：`C2` 更正为 `hostNameOf` 内的 `return unameOfKey(declKeyOfDecl(r.member.modPath, r.member.name));` → 改 `modPath` 为 `modKey`；`C3` 更正为 `opaquePath` 内的数组返回式 → 改 `modPath` 为 `modKey`；`C6` 写明 `:822` 已是 `lastIndexOf(":")` 无需改，仅改 `:826` 的 `pkg.byPath.get(mod)` 为 `pkg.moduleByKey.get(mod)` |
| **`T3a-M2`** | `gen.ts` `ident` 追加 32 位 FNV-1a 哈希并非真正单射，散列相撞会静默合并符号且未入防线清单 | **已改为逐字符可逆单射转义 + 生成期断言**（§2.5 第 2 条、§3 `gen.ts` 行、§5 新增 **`FC-8`**）：`_` → `__`，非字母数字字符 → `_x<4hex>_`（前缀码无歧义可逆，数学上零碰撞），并在 `gen.ts` 维护 `emittedJsIdents` 重名断言 |
| **`T3a-M3`** | `std` 固定 `pkgId = "std"` 且免 `[dependencies]` 声明与 `surface/02` §4.3 字面不一致，未列为待裁定 | **已补待裁定项 `R4`**（§2.1、§2.3 分支 1、§9 **`R4`**）：完整列出 `surface/02` §4.3/§4.5、`P-13` §2.5/§4 与现行编译器 `package.ts:703–712` 的差异，并给出全仓 **53 个**未写 `[dependencies].std` 的语料夹具实测计数与 A/B 两套方案 |
| **`T3a-M4`** | §7 漂移表漏了已落地的 `T2`（含 `skip_gate.ts` 的 `unitHasUnloadedImport`）和范围重叠的 `T5`（`D66`） | **已扩充 §7 为 `T2`/`T4`/`T5` 全表并补 `R5` 与 `FC-6`**（§3 `skip_gate.ts` 行、§5 `FC-6`、§7、§9 **`R5`**）：明确 `unitHasUnloadedImport` 必须同步接入每包 `PackageScope`；将 `D66` 在 `T5` 与 `T3b` 间的切分列为 `R5` |
| **`T3a-m1`** | 依赖别名与本包模块首段、与 `"std"` 同名时按分支顺序静默遮蔽 | **已改为显式排他校验报错**（§2.3 排他约束、§2.4 第 1 条、§5 `FC-4` ②）：冲突在 `loadPackage` 清单/目录阶段硬报 `E0514`，三支解析条件两两互斥 |
| **`T3a-m2`** | §6.2 成对探针缺同源菱形正例、同名 `error` 运行期隔离、`dyn`/`try_as` 标签隔离三格 | **已在 §6.2 补齐第 5、6、7 组探针**：同物理包菱形汇聚判同正例、同名 `error` 的 `error_code()` 与 `is` 隔离、`dyn` 擦除后 `dyn_type_id()` 与 `try_as<T>()` 隔离 |
| **`T3a-m3`** | 有包模式下 `?` 未装载键含调用方绝对路径，`displayName` 未说明如何避免泄漏路径 | **已在 §2.5 第 1 条补明 `?` 键显示规则**：剥去 `?` 与 `<callerPkgId>::` 前缀再渲染，仅在跨包同名未装载路径碰撞时冠可读 `<callerPkgLabel>::`，绝不泄漏磁盘绝对路径 |
| **`T3a-m4`** | `stampModuleIdentity` 原地写缓存缺重复盖章同值断言；`P-13` 与 `next/08` 行号各差一处 | **已全部修正**：§2.2 与 §5 `FC-5` ① 补重复盖章同值幂等、异值抛内部断言；§9 `R1` 更正 `P-13` 为 **L82**、`next/08` 为 **L126**；§9 `R3` 补明选项 B 在单包根构建与依赖构建下 `typeid` 不同的取舍 |
