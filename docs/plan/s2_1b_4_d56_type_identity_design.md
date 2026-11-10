# S2.1b-4 D56 结构设计：类型身份按声明，不按末段字面名字

> **状态**：待评审（2026-11-10）
> **作者**：antigravity（任务 [`T-20261110-s2-1b-4-d56-design`](../handoff/T-20261110-s2-1b-4-d56-design.md)）
> **实施承接**：[`T-20261110-s2-1b-4-d56`](../handoff/T-20261110-s2-1b-4-d56.md)（待本设计评审通过后实施）
> **关联台账**：[`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)（D48、D56、D57、D58）
> **关联验收报告**：[`docs/tests/2026-11-10_s2_1b_4_acceptance.md`](../tests/2026-11-10_s2_1b_4_acceptance.md) §11
> **规范依据**：[`surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §4–§7 及附录 A、[`core/01_types_and_storage.md`](../design/specs/core/01_types_and_storage.md) §1.2–§1.4、[`next/01_traits_and_generics.md`](../design/specs/next/01_traits_and_generics.md) §2.2、[`next/10_builtin_blueprints.md`](../design/specs/next/10_builtin_blueprints.md)

---

## 1. 目标与不做

### 1.1 目标

解决 S2.1b-4 首轮与第二轮独立验收暴露的 4 项阻断/结构问题，彻底消除“按路径末段裸名 `lastSeg` 充当名义类型身份”以及“类型位置与值位置分走两套解析路径”的结构性分裂：

1. **D56（类型身份按声明，不按末段字面名字）**：
   - 名义类型（`struct` / `enum` / `error` / `trait`）的身份由其**所解析到的声明**唯一决定（即声明所在的规范模块路径 + 声明名，如 `std.io::IoError`、`<local>::IoError`、`<builtin>::Vec`），不取决于引用点怎么写（本地裸名 `X`、成员导入 `X`、单段限定 `io.X`、多段限定 `std.io.X`、门面限定 `import std` + `std.io.X`、透明别名 `type A = io.X`）。
   - 指向**同一声明**的任意引用写法在全部 7 类使用位置（`val`/`var` 类型标注、参数与返回类型、`! Error` 错误规格、结构体构造头 `T { ... }`、枚举变体构造与关联函数调用 `T.V(...)` / `T.f(...)`、`match` / `is` 模式头 `T.V(...)` / `T { ... }`、泛型类型实参 `Vec<T>` 与 `type` 别名展开后）拥有**完全相同的类型身份**。
   - 指向**不同声明**的同名类型（本地 `error IoError` vs `std.io.IoError`，或 `a.Msg` vs `b.Msg`）拥有**不同的类型身份**，互相赋初值、传参、返回、错误传播时按不相容报 `E0345`，绝不静默混同。
   - 删除 [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) 中的临时补丁 `canonChain`（第 3699–3705 行）与 [`compiler/src/resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) 中的 `hostRewrites`（第 87–88、111、311、670 行），不再把值位置的 `io.IoError.BrokenPipe` 折叠回裸名去迎合按裸名建表的 `DeclIndex`。
2. **D48 余项（成员导入子模块进 `ModulePaths` 别名表）**：
   - `import std.{io}`（`d.names !== null`）在 `std/mod.jni` 经 `pub import std.io` 重导出子模块时，`io` 与 `import std.io` 一样进入 `ModulePaths.aliases`，使 `io.IoError`、`io.println`、`io.nope` 在类型位置、值位置与 `E34`（[`compiler/tools/skip_gate.ts`](../../compiler/tools/skip_gate.ts)）中走同一套已装载模块判定。
3. **D57（可见性在 `ModulePaths.members` 区分同包与跨包）**：
   - `ModulePaths.members` 根据模块所属包（`pkgDir`）区分同包模块与跨包模块：`pkg` 声明仅在**同包**内可见，跨包引用（如 `import std.io` 访问 `std` 内的 `pkg` 项，或跨包 `import other_pkg` 访问 `pkg` 项）不可见；无修饰符（模块私有）声明在模块外一律不可见。
4. **D58（类型名当值用报 `E0347`、成员导入函数取成员报 `E0339`）**：
   - 值位置直接把类型名当值用（`val x: i64 = io.IoError`、`val x = io.IoError`、成员导入 `import std.io.{IoError}` 后 `val e = IoError`）统一报 `E0347`，不被 `E0311` 或 `E0348` 抢报或覆盖。
   - 成员导入函数上做字段访问或方法调用（`import std.io.{println}` 后 `println.x("a")` 或 `println.x`）与限定写法 `std.io.println.x("a")` 一致报 `E0339`，不报 `E0348`。

### 1.2 不做

- 不修改现行语言规范卷（`docs/design/specs/core/`、`surface/`、`next/`）；涉及规范诊断码边界的事项列入 §10 待用户裁定。
- 不做跨模块方法分派与多文件联合代码生成（S2.2 `M4` 范围）：本片在单模块编译与已装载蓝图声明索引范围内建立基于声明身份的完整闭环。
- 不手改任何 `*-sync` 生成物。

---

## 2. 现状与根因核实

基于 `S2.1b-4` 分支提交 `b94271c2` 的代码核实，当前问题的根因如下：

### 2.1 类型位置与值位置分走两套路径（D56、变异 N6/N10 根因）

1. **值位置**：[`compiler/src/resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) 在 `classify`（第 264–335 行）中调用 `paths.resolve(segs)`，将模块限定表达式记入 `modRefs: ReadonlyMap<Expr, ResolvedModRef>`，同时把 `io.IoError.BrokenPipe` 的内层 `io.IoError` 塞进 `hostRewrites: Map<Expr, string>`（第 311 行：`hostRewrites.set(hostNode, r.member.name)`），再由 [`decl_check.ts`](../../compiler/src/verify/decl_check.ts) 的 `canonChain`（第 3699–3705 行）把 `io.IoError` 折叠成伪造的裸名 `{ kind: "IdentExpr", name: "IoError" }`。
2. **类型位置**：[`resolver.ts`](../../compiler/src/resolve/resolver.ts) 的 `walkType`（第 177–256 行）对 `t.path.length > 1` 的限定类型名：
   - 第 198–202 行：对 `t.path.length > 2`（如 `std.io.IoError`）直接跳过（`// 三段及以上路径暂按导入根放行`），甚至不调用 `paths.resolve(t.path)`！因此 `std.io.NoSuchType` 漏报 `E0347`（round2 探针 `09_std_io_missing_type_annot`），而改变 `paths.resolve` 多段分支的变异 **N6** 在类型位置完全无感知。
   - 第 203–221 行：对两段路径 `a.B`（如 `io.IoError`），仅做存在性校验，**不向 `TypeName` 节点写入任何解析后的声明身份**。
3. **检查器索引与相等判定**：[`decl_check.ts`](../../compiler/src/verify/decl_check.ts) 的 `buildIndex`（第 621–866 行）将本地声明与 `allExternalDecls`（第 632–640 行）混入同一套按裸名 `d.name` 建键的 `Map<string, ...>`（且本地优先：`if (!structs.has(d.name)) structs.set(d.name, d)`，第 643–650 行）；`typeSame`（第 5567–5574 行）直接用 `lastSeg(want) === lastSeg(act)` 判等：
   ```ts
   case "TypeName": {
     if (act.kind !== "TypeName") return false;
     const w = lastSeg(want);
     const a = lastSeg(act);
     if (w !== a) return false;
   ```
   这导致：
   - **同名异源混同**（round1 探针 `17_shadow_local_vs_mod_type`、round2 探针 `02`、`22`）：本地声明 `error IoError { Mine }` 后，`io.IoError` 的 `lastSeg` 也是 `"IoError"`，`typeSame` 判定本地 `IoError` 与 `io.IoError` 相等，`idx.enums.get("IoError")` 拿到本地声明，故 `val e: io.IoError = io.IoError.BrokenPipe` 反而在本地声明上找 `BrokenPipe` 误报 `E0339`，而把本地 `IoError.Mine` 赋给 `val e: io.IoError` 却静默放行！
   - **多段路径在模式/构造/变体查找中失效**（round1 探针 `16`、round2 探针 `01`、`06`、`07`、`08`）：`variantOf`（[`decl_check.ts:2769-2772`](../../compiler/src/verify/decl_check.ts#L2769-L2772)）用 `tn.path.length >= 2 ? "${tn.path[tn.path.length - 2]}.${lastSeg(tn)}" : lastSeg(tn)` 查 `idx.variants`，而 `idx.variants` 登记的键是 `"IoError.BrokenPipe"`（声明名 + 变体名）。当写 `io.IoError.BrokenPipe`（`path = ["io", "IoError", "BrokenPipe"]`）时刚好倒数第二段是 `"IoError"`，但写 `PatternVariant` 如 `match e { io.IoError.BrokenPipe => ... }` 或结构体构造 `std.io.IoError` 或别名 `type E = io.IoError` 后写 `E.BrokenPipe` 时，路径段与裸声明名脱节。

### 2.2 成员导入子模块未入 `ModulePaths.aliases`（D48 余项根因）

在 [`compiler/src/resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) 第 55–61 行：
```ts
for (const d of this.imports) {
  if (d.names === null) {
    const alias = d.alias ?? d.path[d.path.length - 1]!;
    addAlias(alias, d.path.join("."));
  }
}
```
当用户写 `import std.{io}` 时，`d.names` 为 `["io"]`，`this.aliases` 不记录 `"io"`。虽然 `checkImport`（[`resolver.ts:138-159`](../../compiler/src/resolve/resolver.ts#L138-L159)）通过 `paths.members("std").get("io")` 拿到 `{ name: "io", kind: "module", modPath: "std.io", decl: null }` 并在 `moduleScope` 中将 `"io"` 记为 `"module"`，但后续调用 `paths.resolve(["io", "IoError"])` 时：
- `this.aliases.get("io")` 为 `undefined`；
- `this.imports.some((d) => d.alias === null && d.path[0] === "io")` 为 `false`；
- `this.packageLoaded("io")` 在 `byPath`（只有 `"std"`、`"std.io"` 等）中查 `"io"` 为 `false`，直接返回 `{ kind: "unloaded" }`（[`module_paths.ts:151-155`](../../compiler/src/resolve/module_paths.ts#L151-L155)）！
导致 `import std.{io}` 后一切 `io.xxx` 被当成未装载外部模块放行（round1 探针 `02_member_import_submod_missing`、round2 探针 `03`、`04`、`05`）。

### 2.3 `ModulePaths.members` 未区分同包与跨包（D57 根因）

在 [`compiler/src/resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) 第 107 行：
```ts
for (const f of files) {
  for (const d of f.items) {
    if ("vis" in d && "name" in d && typeof d.name === "string") {
      if ((d.vis === "pub" || d.vis === "pkg") && !out.has(d.name)) {
        out.set(d.name, { name: d.name, kind: memberKind(d), modPath, decl: d });
      }
    }
```
`ModulePaths` 把所有已装载模块（含跨包依赖 `lib`、`std`）上的 `d.vis === "pkg"` 一律当成可见成员返回；且在 [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts) 第 85–90 行，傳给 `resolveModule` 的只是 `CoreModuleFile[]`，丢掉了 `LoadedModule.pkgDir`。

### 2.4 值位置类型名与函数成员访问的诊断路由（D58 根因）

1. **类型名当值用**（round1 探针 `12`、round2 探针 `14`、`15`、`16`）：
   - 对限定类型名 `io.IoError`：[`resolver.ts`](../../compiler/src/resolve/resolver.ts) 的 `classify`（第 315–322 行）在 `r.kind === "member"` 时只处理了 `r.member.kind === "fn" && r.rest.length > 0`（报 `E0339`），对 `r.member.kind === "type" && r.rest.length === 0`（即整个链停在类型名上，后面没有 `.Variant` 或 `.assocFn()`）**没有报错**！结果落入 `decl_check.ts`：无类型标注 `val x = io.IoError` 先撞上第 7660 行 `!isNominal(s.value)` 报 `E0311`；有类型标注 `val x: i64 = io.IoError` 因 `synth` 返 `null` 报 `E0348`。
   - 对裸类型名（如 `import std.io.{IoError}` 后 `val e = IoError`）：[`resolver.ts`](../../compiler/src/resolve/resolver.ts) 第 344–351 行在 `IdentExpr` 分支只拦了 `lookup(stack, e.name) === "module"`，未拦 `lookup(stack, e.name) === "type"`（非函数调用被调位），同样落入 `decl_check` 报 `E0311` / `E0348`。
2. **成员导入函数取成员**（round2 探针 `17_member_import_fn_field_call`）：
   - `import std.io.{println}` 后调 `println.x("a")`：`"println"` 在 `moduleScope` 中是 `"value-decl"`，不走 `classify` 的模块路径分支；到了 [`decl_check.ts`](../../compiler/src/verify/decl_check.ts)，`synth(c.target, env)` 查 `idx.fns.get("println")` 得到 `TypeFn`，但 `checkMethodOrAssocCall`（第 3789–3880 行）和 `checkFieldAccess`（第 3905–3960 行）均无 `bt.kind === "TypeFn"` 分支，不报 `E0339`，最终由 `check` 挂起结算报出 `E0348`。

---

## 3. 类型身份的表示（回答设计问题 1）

### 3.1 核心原则與键格式（`TypeDeclKey`）

每个名义类型或类型別名声明在编译期内拥有唯一的**声明身份键（`TypeDeclKey`，字符串）**。规范格式定义如下：

| 类别 | `TypeDeclKey` 格式 | 示例 | 产生规则 |
| :--- | :--- | :--- | :--- |
| **外部/具名模块声明**（含 `std.*`、多模块包内声明） | `<modPath>::<DeclName>` | `"std.io::IoError"`、`"a::Msg"`、`"pkg.sub::Item"` | 声明所在模块的规范模块路径 `modPath`（由 [`module_paths.ts:modulePathOf`](../../compiler/src/resolve/module_paths.ts#L196-L209) 算得，如 `"std.io"`）+ `"::"` + 声明标识符 `d.name` |
| **当前匿名/单文件模块本地声明** | `<local>::<DeclName>`（若当前模块有 `module M` 头则为 `<modPath>::<DeclName>`） | `"<local>::IoError"`、`"main::MyStruct"` | 当前被检单元自身顶层声明（当 `modulePathOf(file)` 为 `null` 时前缀取 `"<local>"`，有模块路径时取该模块路径） |
| **语言内建名义与标量类型**（[`next/10`](../design/specs/next/10_builtin_blueprints.md)） | `<DeclName>`（无 `::` 前缀的规范内建名） | `"i64"`、`"Vec"`、`"String"`、`"Ordering"`、`"FaultCode"`、`"AnyError"`、`"BoundsError"` | 标量、`str`、`literal`、`void`、`never` 及 `next/10` 登记的全部内建名义类型/内建错误类型/内建 trait（`Eq`、`Ord`、`Hash`、`Send`、`Sync`、`TrivialCopy`、`SharedValue`）。内建名全局唯一且不可被模块限定，直接以裸名作规范键，与既有 `SCALARS.has(k)`、`k === "Vec"` 等内建判断无缝兼容 |
| **泛型类型形参 / 常量形参** | `<tpName>`（作用域内形参名，且 `TypeName.resolvedDecl` 为 `undefined`） | `"T"`、`"N"` | 函数、`struct`、`enum`、`trait`、`impl`、`type` 声明绑定的局部类型/常量形参，由词法作用域 `ctx.typeParams` / `ctx.constParams` 遮蔽识别 |
| **`Self` 伪类型** | `"Self"` | `"Self"` | `trait` / `impl` / `struct invariant` 内部展开前的 `Self`，进入方法/字段比较时由 `substSelf` 替换为携带完整身份的具体宿主 `TypeExpr` |
| **内部占位哨兵** | `"<opaque>"`、`"<ext_opaque>"` | `"<opaque>"` | 检查器内部未决/外部不透明哨兵 |

> **关键设计性质**：
> 1. **内建类型与局部形参的键不含 `"::"`**，而**用户/标准库模块中的具名声明键必含 `"::"`**（`"<local>::X"` 或 `"std.io::IoError"`）——或者更进一步，为保持单文件模式下现有诊断文本与单文件查表最小改动：**当前模块本地声明**的 `declKey` 统一带模块身份 `"<local>::IoError"`（或通过辅助函数 `typeKey(t: TypeName): string` 返回 `t.resolvedKey ?? lastSeg(t)`）。
> 2. 让我们精确比较两种键约定对现有代码的影响：
>    - **约定 A（推荐，`resolvedKey` 精确区分归属）**：
>      - 内建类型（`i64`、`Vec`、`String`、`AnyError`、`Eq` 等）：`resolvedKey = "Vec"`（等于内建名）。
>      - 当前模块本地声明 `struct S` / `error IoError`：当无外部同名冲突与有外部同名冲突时都具有确定的声明归属：`resolvedKey = "${localModPrefix}::${d.name}"`（单文件 `localModPrefix = "<local>"`，具名模块为 `modPath`）；**或者**：`DeclIndex` 的主表以 `DeclKey` 为键，同时提供一个辅助函数 `declKeyOf(t: TypeName): string`：
>        ```ts
>        export function declKeyOf(t: TypeName): string {
>          return t.declKey ?? t.path[t.path.length - 1] ?? "";
>        }
>        ```
>        若本地声明的 `DeclKey` 定为 `"<local>::IoError"`（或具名模块 `"app::IoError"`），外部模块 `"std.io"` 的声明 `DeclKey` 定为 `"std.io::IoError"`，内建类型的 `DeclKey` 定为 `"Vec"`（无前缀）：
>        - 本地 `IoError` 的 `declKeyOf(t)` 是 `"<local>::IoError"`；
>        - `std.io.IoError`（无论写 `IoError`、`io.IoError`、`std.io.IoError`）的 `declKeyOf(t)` 都是 `"std.io::IoError"`；
>        - 内建 `Vec<T>` 的 `declKeyOf(t)` 是 `"Vec"`；
>        - 泛型形参 `T` 不挂 `declKey`（`t.declKey === undefined`），`declKeyOf(t)` 是 `"T"`（且不会与 `"<local>::T"` 碰撞！顺手连“泛型形参 `T` 与外部模块类型 `T` 同名”的潜在冲突都彻底消除了！）。

### 3.2 AST 节点上的挂载方式

在 [`compiler/src/core/ast.ts`](../../compiler/src/core/ast.ts) 中：
1. `NON_CHILD_KEYS`（第 34 行）增加 `"declKey"`（使其在 AST 递归遍历、`core/lower.ts` 拷贝、`keyOf` 序列化中作为元数据保留，不被当成 AST 子节点遍历）：
   ```ts
   export const NON_CHILD_KEYS: ReadonlySet<string> = new Set([
     "span", "ty", "coerce", "ext", "grouped", "pipe", "iterFn", "itemTy", "secondTy", "binderTy",
     "declKey",
   ]);
   ```
2. `TypeName` 接口（[`compiler/src/core/ast.ts`](../../compiler/src/core/ast.ts) 及 [`compiler/src/frontend/surface_ast.ts`](../../compiler/src/frontend/surface_ast.ts)）增加可选只读元数据字段：
   ```ts
   export interface TypeName {
     readonly kind: "TypeName";
     readonly path: readonly string[];
     readonly segArgs: readonly (readonly TypeExpr[])[];
     readonly span: SourceSpan;
     /** resolver 解析出的唯一声明身份键（如 "std.io::IoError"、"<local>::S"、"Vec"）；泛型形参/未解析名为 undefined */
     readonly declKey?: string;
   }
   ```
3. 显示与诊断隔离：
   - **身份比较与索引查表**：一律使用 `declKeyOf(t: TypeName): string`（返回 `t.declKey ?? lastSeg(t)`）。
   - **诊断报文格式化（`showType` / `typeHeadName`）**：继续使用 `lastSeg(t)`（或必要时在同名冲突诊断中展示限定名），保证现有全量规范语料、35 号测试集、seed_10 的诊断报文文本**零回归**！

### 3.3 同一个声明的 5 种引用写法如何得到完全相同的 `declKey`

以 `library/std/io.jni` 中声明的 `pub error IoError { BrokenPipe, ... }` 为例，其在 `std.io` 模块中的声明键恒为 `"std.io::IoError"`：

| 序号 | 引用写法 | 源码示例 | `resolver` 解析过程 | 产出的 `TypeName.declKey` |
| :---: | :--- | :--- | :--- | :--- |
| 1 | **本地声明** | 当前模块声明 `error X { A }`，写 `X` | `resolver` 顶层收集将 `X` 登记入当前模块类型表 `localTypes.set("X", "<local>::X")`；`walkType` 查到 `"X"` → 赋 `declKey` | `"<local>::X"` |
| 2 | **成员导入** | `import std.io.{IoError}`，写 `IoError` | `checkImport` 调 `paths.members("std.io").get("IoError")`，拿到 `{ kind: "type", modPath: "std.io", decl }`，登记 `typeScope.set("IoError", "std.io::IoError")`；`walkType` 查裸名 `"IoError"` 命中 `typeScope` | `"std.io::IoError"` |
| 3 | **单段模块限定** | `import std.io`（或 `import std.{io}`），写 `io.IoError` | `walkType` 对 `path = ["io", "IoError"]` 调 `paths.resolve(["io", "IoError"])`，命中 `{ kind: "member", member: { kind: "type", modPath: "std.io", name: "IoError" }, rest: [] }` | `"std.io::IoError"` |
| 4 | **多段模块限定** | `import std.io`，写 `std.io.IoError` | `walkType` 对 `path = ["std", "io", "IoError"]` 调 `paths.resolve(["std", "io", "IoError"])`，命中同一 `ModuleMember`（`modPath: "std.io"`） | `"std.io::IoError"` |
| 5 | **门面模块限定** | `import std`，写 `std.io.IoError` | `std/mod.jni` 含 `pub import std.io`；`paths.resolve(["std", "io", "IoError"])` 沿 `members("std")` 找到子模块 `"io"`（`modPath: "std.io"`），再进 `members("std.io")` 找到 `"IoError"`（`modPath: "std.io"`） | `"std.io::IoError"` |

五种写法（后 4 种针对跨模块同一声明，第 1 种针对本模块声明）在 `resolver` 结束时，其 `TypeName.declKey` 均为唯一的 `<modPath>::<DeclName>`！

---

## 4. 身份的产生与传递（回答设计问题 2）

### 4.1 产生点：`ModulePaths` 与 `resolver` 统一解析类型位置与值位置

#### 4.1.1 D48 余项：`import std.{io}` 成员导入子模块进入 `ModulePaths.aliases`

在 [`compiler/src/resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) 构造函数（第 55–61 行）中，除了处理 `d.names === null` 的整模块导入外，对 `d.names !== null` 的成员导入，在索引完 `byPath` 后补充一步：
```ts
for (const d of this.imports) {
  if (d.names !== null) {
    const modPath = d.path.join(".");
    const mems = this.members(modPath);
    if (mems !== null) {
      for (const n of d.names) {
        const m = mems.get(n);
        if (m?.kind === "module" && m.modPath !== undefined) {
          addAlias(n, m.modPath);
        }
      }
    }
  }
}
```
- **效果**：当写 `import std.{io}` 时，`members("std").get("io")` 是 `{ name: "io", kind: "module", modPath: "std.io", decl: null }`，因此 `"io" -> Set(["std.io"])` 被加入 `this.aliases`！
- 之后无论是 `resolver` 中的 `paths.resolve(["io", "IoError"])`、`paths.resolve(["io", "println"])`、`paths.resolve(["io", "nope"])`，还是 `E34`（[`compiler/tools/skip_gate.ts:64-66`](../../compiler/tools/skip_gate.ts#L64-L66)）中的 `paths.interpretations("io")` 与 `paths.resolve(segs)`，都与 `import std.io` 走**完全相同的代码路径**！
- **变异 N10 防护**：在 `checkImport`（[`resolver.ts:154-156`](../../compiler/src/resolve/resolver.ts#L154-L156)）中，即便有人将 `m.kind === "module"` 变异为 `"value-decl"`，只要 `ModulePaths` 构造时将子模块成员注册进 `aliases`（或在 `classify` / `walkType` 中统一走 `paths.resolve`），还需在 `resolver.ts` 中对裸用子模块名 `val x = io` 报 `E0347`（这由 `m.kind === "module"` 守住，见 §7.4 N10 专属必红用例）。

#### 4.1.2 `resolver` 中作用域携带 `declKey` 并为所有 `TypeName` 打标

在 [`compiler/src/resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) 中：
1. 新增模块级映射 `typeDeclKeys = new Map<string, string>()`，记录当前模块顶层可见的裸类型名 → `declKey`：
   - **内建类型与内建 trait**：初始化时对 `BUILTIN_TYPE_NAMES`、`BUILTIN_TRAIT_NAMES`（`Eq`、`Ord`、`Hash`、`Send`、`Sync`、`TrivialCopy`、`SharedValue`）登记 `name -> name`（或由 `builtinDeclKey(name)` 返回 `name`）。
   - **当前模块本地类型声明**（`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`）：在顶层收集（第 99–118 行，先扫 `blueprints` 再扫 `file`）时登记 `typeDeclKeys.set(d.name, `${localModKey}::${d.name}`)`，其中 `localModKey = modulePathOf(file) ?? modulePathOf(blueprints[0]) ?? "<local>"`。
   - **成员导入的类型声明**（`import M.{T}`）：在 `checkImport`（第 155 行 `m.kind === "type"`）时，拿到 `m.modPath`（注意：若 `M` 是门面重导出 `pub import sub.{T}`，`members` 中記錄的 `m.modPath` 应为声明真正归属的源模块 `sub`！见下条），若本地未声明同名类型（或报重名后），登记 `typeDeclKeys.set(n, `${m.modPath}::${m.name}`)`。
2. **门面重导出（`pub import sub.{T}`）的源模块追踪**：
   - 在 [`module_paths.ts:110-128`](../../compiler/src/resolve/module_paths.ts#L110-L128) 中，当模块 `M` 通过 `pub import sub.{T}` 重导出成员 `T` 时，`subMems.get(n)` 已经带有源模块的 `modPath`（即 `"sub"`）。当前第 123 行直接 `out.set(n, m)`，保留了 `m.modPath = "sub"`！
   - 因此无论是 `import facade.{T}`、`facade.T` 还是 `import sub.{T}`、`sub.T`，`m.modPath` 全都是定义 `T` 的源模块路径 `"sub"`，产出的 `declKey` 全都是 `"sub::T"`！
3. **`walkType` 统一处理单段与多段 `TypeName`**（[`resolver.ts:177-222`](../../compiler/src/resolve/resolver.ts#L177-L222)）：
   - **单段 `t.path.length === 1`**：
     - 查词法栈 `lookup(stack, name)`：
       - 若栈内局部层（非 `moduleScope` 顶层，即 `stack.length > 1` 的泛型形参层）命中 `"type"`（泛型类型形参 `T`）或 `"value-local"`（常量泛型形参 `N`），且不是 `"Self"`：它是泛型形参，`t.declKey` 保持 `undefined`。
       - 若 `name === "Self"`：`t.declKey = "Self"`。
       - 若命中顶层 `typeDeclKeys.get(name)`：写入 `(t as { declKey?: string }).declKey = typeDeclKeys.get(name)!`。
       - 若命中内建类型名（`BUILTIN_TYPES.has(name)`）：写入 `(t as { declKey?: string }).declKey = name`。
       - 否则按既有逻辑报 `E0347`。
   - **多段 `t.path.length >= 2`**（不再区分 `length === 2` 和 `length > 2`，彻底删除第 198–202 行的 `t.path.length > 2` 放行短路！）：
     - 第一步：若首段 `t.path[0]` 是当前作用域的泛型形参或 `"Self"`（如关联类型投影 `T.Item`、`Self.Item`）或当前模块/已导入的类型名加关联类型/变体名（如 `PatternVariant` / `RecordHead` 中的 `IoError.BrokenPipe` 或 `MyTrait.Assoc`）：
       - 先检查 `paths.interpretations(t.path[0]).size > 0` 或 `lookup(stack, t.path[0]) === "module"`：
       - **当首段是模块路径根**（`lookup(stack, first) === "module"` 或 `paths.interpretations(first).size > 0` 且未被局部类型遮蔽）：
         统一调用 `const r = paths.resolve(t.path)`（与值位置 `classify` 完全同一个函数！）：
         - `r.kind === "ambiguous"` → 报 `E0502`；
         - `r.kind === "missing-module"` → 报 `E0501`；
         - `r.kind === "missing-member"` → 报 `E0347`（如 `std.io.NoSuchType`、`io.Nope`）；
         - `r.kind === "module"` → 报 `E0347`（模块名不能作类型名）；
         - `r.kind === "unloaded"` → 未装载外部包类型，标记 `(t as { declKey?: string }).declKey = "<unloaded>::" + t.path.join(".")`；
         - `r.kind === "member"`：
           - 若 `r.member.kind !== "type"` → 报 `E0347`（`\`${t.path.join(".")}\` 不是类型`）；
           - 若 `r.rest.length === 0`（如 `io.IoError`、`std.io.IoError`）：写入 `(t as { declKey?: string }).declKey = "${r.member.modPath}::${r.member.name}"`！
           - 若 `r.rest.length === 1`（如构造头或模式头中的枚举变体 `io.IoError.BrokenPipe`、`std.io.IoError.BrokenPipe`）：宿主声明键是 `"${r.member.modPath}::${r.member.name}"`，变体名是 `r.rest[0]`，写入 `(t as { declKey?: string }).declKey = "${r.member.modPath}::${r.member.name}.${r.rest[0]}"`（或同时记录宿主键，供 `variantOf` 直接按声明键查变体！）。
           - 若 `r.rest.length > 1` → 报 `E0347`。
       - **当首段是类型名**（如 `IoError.BrokenPipe` 作为 `ConstructExpr` 的 `RecordHead` 或 `PatternVariant` 的 `p.type`，此时 `t.path.length === 2`）：
         - 首段 `first = t.path[0]` 通过 `typeDeclKeys.get(first)` 解析到宿主声明键 `hostKey`（如 `"<local>::IoError"` 或 `"std.io::IoError"`），写入 `t.declKey = "${hostKey}.${t.path[1]}"`。

#### 4.1.3 值位置限定引用（`modRefs`）与类型位置完全同源

在值位置（`FieldExpr` 链，如 `io.IoError.BrokenPipe`、`std.io.IoError.new()`、`io.println("hi")`）：
- [`resolver.ts`](../../compiler/src/resolve/resolver.ts) 的 `classify`（第 264–335 行）调用同一个 `paths.resolve(segs)`，将结果存入 `modRefs: ReadonlyMap<Expr, ResolvedModRef>`。
- **扩展 `ResolvedModRef`**（[`resolver.ts:43-50`](../../compiler/src/resolve/resolver.ts#L43-L50)）：
  ```ts
  export interface ResolvedModRef {
    readonly modPath: string;
    readonly member: ModuleMember;
    readonly rest: readonly string[];
    /** 当 member.kind === "type" 时，其唯一类型声明身份键 `${member.modPath}::${member.name}` */
    readonly declKey?: string;
  }
  ```
- **彻底删除 `hostRewrites` 与 `canonChain`**：
  - `resolver.ts` 不再维护 `hostRewrites`，不再把 `io.IoError.BrokenPipe` 里的 `io.IoError` 改写成裸 `"IoError"`。
  - `decl_check.ts` 删除 `canonChain`。当 `decl_check.ts` 遇到 `FieldExpr`（如 `io.IoError.BrokenPipe`、`std.io.IoError.new()`、`io.println()`）时，直接查 `resolved?.modRefs.get(e)`：
    - 若 `mr.member.kind === "fn" && mr.rest.length === 0`：自由函数引用 `mr.member.decl`（即现有 `modFnOf`）；
    - 若 `mr.member.kind === "type" && mr.rest.length === 1`：名义类型宿主上的变体或关联成员访问！宿主身份直接取 `mr.declKey`（即 `"std.io::IoError"`），成员名取 `mr.rest[0]`（即 `"BrokenPipe"` 或 `"new"`）！
    - 这使得 `io.IoError.BrokenPipe`、`std.io.IoError.BrokenPipe`、门面 `std.io.IoError.BrokenPipe` 与成员导入后的 `IoError.BrokenPipe` 在值位置上全都指向同一个宿主声明键 `"std.io::IoError"` 与变体键 `"std.io::IoError.BrokenPipe"`，而若本地另有 `error IoError { Mine }`，本地 `IoError.Mine` 指向 `"<local>::IoError.Mine"`，两者在值位置和类型位置都绝不混淆！

### 4.2 传递链：`core/lower.ts`、节点 `ty` 与 `type` 别名展开

1. **`core/lower.ts` 保持身份**：
   - [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts) 第 85–90 行先将 `ModuleFile` 经 `coreOf` 降为 `CoreModuleFile`，再传给 `resolveModule(core, coreBps, ...)` 和 `checkDecl(core, ...)`。因此 `resolver` 直接在 Core AST 的 `TypeName` 节点上写入 `declKey`。
   - 即便某处复制 `TypeName` 节点（如 `substTypeParamsStatic`、`substSelf`、`expandAliasWithMap`），由于使用对象展开 `{ ...t, segArgs: ... }` 且 `declKey` 在 `NON_CHILD_KEYS` 中，`declKey` 自动随浅拷贝保留！
   - 对于检查器内部合成的名义 `TypeName`（例如枚举变体构造合成返回类型 `{ kind: "TypeName", path: [v.owner.name], declKey: v.ownerKey, ... }`、结构体构造合成 `{ kind: "TypeName", path: [st.name], declKey: stKey, ... }`），统一从声明索引项携带的 `ownerKey` / `declKey` 填入 `declKey`。
2. **`type` 别名展开保持身份**：
   - 当声明 `type E = io.IoError` 时，`resolver` 的 `walkType` 已经遍历了 `TypeAliasDecl.targets[0]`（即 `io.IoError`），并在该 `TypeName` 节点上写入了 `declKey: "std.io::IoError"`。
   - 当 `expandTypeAlias`（[`decl_check.ts:520-558`](../../compiler/src/verify/decl_check.ts#L520-L558) `expandAliasWithMap`）把 `E` 展开为其右端目标 `target` 时，返回的 `TypeName` 节点天然携带着 `declKey: "std.io::IoError"`！
   - 当在值位置写 `E.BrokenPipe` 或 `E.new()` 时，`resolveNominalHost("E")`（[`decl_check.ts:2877-2884`](../../compiler/src/verify/decl_check.ts#L2877-L2884)）展开别名 `E` 得到 `resolved`（`TypeName`），直接返回 `declKeyOf(resolved)`（即 `"std.io::IoError"`），从而让 `E.BrokenPipe` 查到 `"std.io::IoError.BrokenPipe"`！

---

## 5. 消费方改造与 `lastSeg` 全量分类审计（回答设计问题 3）

### 5.1 核心消费方如何改用声明身份

1. **`DeclIndex`（[`decl_check.ts:563-866`](../../compiler/src/verify/decl_check.ts#L563-L866)）**：
   - 为每个被索引的声明计算其唯一声明身份键 `dKey`：
     - 当前模块（`file` 与其配对 `blueprints`）的声明：`dKey = "${localModKey}::${d.name}"`；
     - 已装载外部模块（`loadedModules`）的声明：`dKey = "${modPath}::${d.name}"`；
   - `idx.structs`、`idx.enums`、`idx.onlyEnums`、`idx.errors`、`idx.traits`、`idx.typeAliases`、`idx.rawTypeAliases`、`idx.typeSets`、`idx.explicitEq`：
     - **主键**全部改为 `dKey`（即 `<modPath>::<Name>` 或 `<local>::<Name>`）！
     - 同时，在当前模块作用域内，通过 `localTypeKey(bareName: string): string`（查 `resolver` 产出的当前模块可见类型名映射 `typeDeclKeys`：本地声明优先，其次是 `import M.{T}` 成员导入的声明，再次是内建类型名）将裸名映射为 `dKey`。
   - `idx.variants`：键改为 `${ownerDeclKey}.${v.name}`（例如 `"std.io::IoError.BrokenPipe"`、`"<local>::IoError.Mine"`）。无歧义裸变体名（供单段变体查找兜底）仅限当前模块可见枚举。
   - `idx.methods`、`idx.methodImpls`、`idx.memberCands`、`idx.operators`、`idx.constDecls`：宿主前缀从裸名 `owner` 改为宿主声明键 `ownerDeclKey`（例如 `"<local>::S.foo"`、`"std.io::IoError.new"`；内建与切片等维持 `"Vec.len"`、`"[]T.len"`）。
2. **`typeSame` 与 `compatCo`（[`decl_check.ts:5567-5685`](../../compiler/src/verify/decl_check.ts#L5567-L5685)）**：
   - `typeSame` 的 `case "TypeName"` 改为比较 `declKeyOf(want) === declKeyOf(act)`：
     ```ts
     case "TypeName": {
       if (act.kind !== "TypeName") return false;
       const w = declKeyOf(want);
       const a = declKeyOf(act);
       if (w !== a) return false;
       // 后续 segArgs 逐位递归保持不变
     ```
   - `compatCo` 中的错误类型提升与名义类型匹配（第 5669–5680 行、第 5738–5739 行 `errorSet`）同样改用 `declKeyOf(t)`。
   - `fillOpaque`（第 4296 行）、`leafCompat` 中的泛型枚举/构造头实参补齐（第 6300–6312 行）、`ConstructExpr` 期望实参提取（第 7071 行）全部改用 `declKeyOf`。
3. **变体、关联函数、方法与 `impl` 查找**：
   - `variantOf(tn: TypeName)`（[`decl_check.ts:2769-2772`](../../compiler/src/verify/decl_check.ts#L2769-L2772)）：
     - 若 `tn.declKey` 已含 `.`（如 `"std.io::IoError.BrokenPipe"`），直接 `idx.variants.get(tn.declKey)`；
     - 否则解析宿主声明键 `hostKey` + `.${lastSeg(tn)}` 查 `idx.variants.get("${hostKey}.${lastSeg(tn)}")`。
   - 值位置关联访问（`io.IoError.BrokenPipe`、`io.IoError.new()`、`IoError.BrokenPipe`、`E.BrokenPipe`）：
     - 提取统一辅助函数 `resolveAssocTarget(c: Extract<Expr, { kind: "FieldExpr" }>, env)`：
       - 若 `resolved?.modRefs.get(c)` 是 `member.kind === "type"` 且 `rest.length === 1`：返回 `{ hostKey: mr.declKey!, memberName: mr.rest[0]!, hostSpan: c.target.span }`；
       - 若 `c.target.kind === "IdentExpr"` 且 `!env.has(c.target.name)`：通过 `resolveNominalHostKey(c.target.name)`（先查 `typeAliases` 展开后的 `declKeyOf`，再查当前模块 `typeDeclKeys.get(c.target.name)`）得到 `hostKey`，返回 `{ hostKey, memberName: c.name, hostSpan: c.target.span }`。
     - `synth`（第 4070–4100 行）、`sigOf`（第 3385–3616 行）、`checkMethodOrAssocCall`（第 3845–3895 行）、`checkFieldAccess`（第 3925–3960 行）、`leafCompat` 单元变体实例化（第 6237–6249 行）、`checkRules` 单元变体（第 7350–7365 行）统一调用 `resolveAssocTarget(c, env)`！

### 5.2 四处文件 `lastSeg` 全量分类审计

使用脚本对 [`decl_check.ts`](../../compiler/src/verify/decl_check.ts)（155 行 / 189 次命中）、[`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)（31 行 / 32 次命中）、[`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)（20 行 / 21 次命中）、[`verify/predicates.ts`](../../compiler/src/verify/predicates.ts)（12 行 / 12 次命中）进行逐行分类审计如下：

#### 5.2.1 `compiler/src/verify/decl_check.ts`（共 155 行含 `lastSeg`）

| 分类 | 行号清单 | 现有用途说明 | 改造方案（改用身份键 / 保留裸名及原因） |
| :--- | :--- | :--- | :--- |
| **A. 类型判等与模式匹配（12 行）** | `919`, `1010`, `1122`, `3604`, `4296`, `4664`, `5098`, `5237`, `5568`, `5569`, `5669`, `5670`, `5738`, `5739`, `6300`, `6310`, `6312`, `6801`, `7071`, `7756`, `8058` | `patOfType`、`matchPat`、`recvBucketOf`、`fillOpaque`、`typeSame`、`compatCo`、`errorSet`、`leafCompat` 构造头与枚举头比对、算符返回类型与右值类型比对、`==` 右形参同型校验 | **全部改用 `declKeyOf(t)`**。`normHead` 在 `declKey` 上展开无参类型别名后返回目标的 `declKeyOf`，确保 `impl` 模式匹配、类型相等、错误集合包含按声明身份判定 |
| **B. 声明索引构建与查表（56 行）** | `673`, `745`, `1615`, `1812`, `2156`, `2199`, `2390`, `2484`, `2485`, `2486`, `2666`, `2770`, `2771`, `2881`, `3054`, `3055`, `3178`, `3190`, `3650`, `3790`, `3801`, `3907`, `3965`, `3970`, `4038`, `4203`, `4543`, `4561`, `4592`, `4719`, `4769`, `4797`, `4915`, `4929`, `4943`, `4973`, `5021`, `5087`, `5166`, `5229`, `5236`, `5806`, `5819`, `5826`, `5977`, `6301`, `6311`, `6475`, `6476`, `6692`, `6783`, `6961`, `6962`, `7058`, `7062`, `7063`, `7196`, `7312`, `7705`, `7743`, `8198`, `8221`, `8226`, `8305`, `8699`, `8700`, `8764`, `8774`, `8812` | 查 `idx.structs`、`idx.enums`、`idx.traits`、`idx.variants`、`idx.typeAliases`、`idx.typeSets`、`idx.operators`、`idx.methods`、`idx.memberCands` | **全部改用 `declKeyOf(t)`**（对于 `Trait` / `TypeSet` bound 同样通过 `declKeyOf(b)` 查表；内建 `Trait` 与内建 `TypeSet` 的 `declKeyOf` 即其自身名字，用户 `Trait` / `TypeSet` 为 `<mod>::<Name>`） |
| **C. 已知性/泛型形参/内建类型名判定（58 行）** | `2108`, `2109`, `2998`, `3062`, `3649`, `3996`, `4015`, `4018`, `4256`, `4276`, `4293`, `4326`, `4734`, `4736`, `4984`, `5415`, `5417`, `5423`, `5468`, `5744`, `5936`, `6154`, `6197`, `6282`, `6359`, `6434`, `6451`, `6477`, `6534`, `6543`, `6744`, `6800`, `6950`, `7015`, `7458`, `7599`, `7688`, `7703`, `7790`, `7925`, `7945`, `7951`, `8137`, `8193`, `8208`, `8209`, `8210`, `8211`, `8355`, `8356`, `8766`, `8768` | 判 `"<opaque>"`、`"Self"`、`"void"`、`"never"`、内建类型（`"Vec"`、`"Range"`、`"String"`、`"str"`、`"literal"`、`"FiberLocal"`、`"ThreadLocal"`、`SCALARS`、`NUMERIC_WANTS`、`DEFERRED_HOSTS`）、泛型形参 `ctx.typeParams.has(...)`、以及 `knownName(...)` | **改用 `declKeyOf(t)`**。因为内建类型、标量、`"Self"`、`"<opaque>"` 的 `declKeyOf(t)` 就是该内建名，而泛型形参的 `t.declKey` 为 `undefined`（`declKeyOf(t)` 为形参名 `"T"`），外部或本地同名类型 `struct Vec` / `struct T` 的 `declKeyOf(t)` 带 `<mod>::` 前缀，**改用 `declKeyOf(t)` 后还能防止用户自定义类型与内建名/泛型形参碰撞**；`knownName` 也改为按 `declKey` 查 `idx` |
| **D. 仅用于诊断报文展示或与类型身份无关（14 行）** | `1291`（`lastSeg` 定义）、`1307`（`typeHeadName`）、`2999`（`E0347` 报文）、`4985`（`E0345` 报文）、`5009`（`E0339` 报文）、`5089`、`5171`（`E0319` 穷尽性报文）、`5752`、`5761`（`showType`）、`6803`（`E0339` 报文）、`7689`（`E0339` 报文）、`8140`（`E0345` 报文）、`8833`（`E0218` 报文） | 拼装诊断消息文本或 `showType` 展示字符串 | **保留 `lastSeg`**。仅影响人类可读的报错文本，不参与任何类型相等、兼容、成员查找或控制流分支判定，不会把同名异源类型当同一类型放行 |

#### 5.2.2 `compiler/src/verify/predicates.ts`（共 12 行含 `lastSeg`）

| 行号清单 | 现有用途说明 | 改造方案 |
| :--- | :--- | :--- |
| `142`（定义）、`219`, `254`（`namedParts` / `foldNamed` 查 `ix.struct` / `ix.enum` / `ix.typeAlias` 及递归环 `seen`）、`306`（`isView`）、`340`（`treeOnly`）、`373`（`domainBound`）、`407`（`mayContainStrongGc`）、`439`（`needsDrop`）、`472`（`arenaStorable`）、`508`（`send`）、`549`（`sync`）、`600`（`classifyStorage`） | 查内建类型集合（`SCALARS`、`WHITE_BOX` 等）与查 `ix.struct(n)` / `ix.enum(n)` / `ix.hasUserDrop(n)` | 将 `predicates.ts` 中的 `lastSeg(t)` 升级为 `declKeyOf(t)`（即 `t.declKey ?? t.path[t.path.length - 1]`），同时 `decl_check.ts` 构造 `predIx`（第 1495–1502 行）时用 `idx.structs.get(k)` / `idx.enums.get(k)` 按 `declKey` 查询。内建类型的 `declKeyOf(t)` 仍为 `"str"` / `"Vec"` 等，具名类型的 `declKeyOf(t)` 为 `<mod>::<Name>`，這樣当本地 `struct IoError` 与 `std.io.IoError` 同名时，布局与存储分类谓词也按各自的声明准确求值！ |

#### 5.2.3 `compiler/src/backend/js/gen.ts`（共 31 行 / 32 次含 `lastSeg`）

| 分类 | 行号清单 | 现有用途说明 | 改造方案與不混淆证明 |
| :--- | :--- | :--- | :--- |
| **局部变量非函数调用（3 次）** | `1797`, `1798`, `1807` | `const lastSeg = t.path[t.path.length - 1]`（左值赋值目标路径末段 ` seg.kind === "index"`） | **与名义类型无关**（处理 `AssignStmt` 的下标段），原样保留 |
| **导入别名收集（1 次）** | `399` | `this.importAliases.add(lastSeg(it.path))` | 补充处理 `it.names !== null` 时通过模块重导出导入的子模块名，其余保留 |
| **当前单模块代码生成查表（28 次）** | `88`, `184`, `191`, `194`, `558`, `566`, `577`, `594`, `643`, `1098`, `1241`, `1297`, `1319`, `1339`, `1572`, `1660`, `1693`, `2074`, `2337`, `2437`, `2783`, `2864`, `2904`, `3007`, `3251`, `3326`, `3338` | `JsGen` 将已通过检查器验证的模块编译为 JS | **安全保留（或随 `resolveOwnerName` 读取 `declKey` 尾部）**。原因：1) 所有类型不匹配、跨模块同名混同、未声明变体已在前半程 `resolver` + `decl_check` 被拒绝（编译失败不进 `JsGen`）；2) 对于合法通过检查器的跨模块枚举构造（如 `io.IoError.BrokenPipe`）或错误捕获（`catch (e: io.IoError)`），`JsGen` 运行期对象标签（`$tag: "BrokenPipe"`、`errorType: "IoError"`）按声明短名发射即可正常工作 |

#### 5.2.4 `compiler/src/verify/effect_inferencer.ts`（共 20 行 / 21 次含 `lastSeg`）

| 行号清单 | 现有用途说明 | 改造方案与不混淆证明 |
| :--- | :--- | :--- |
| `137`, `141`, `143`, `144`, `224`, `232`, `306`, `307`, `416`, `419`, `431`, `482`, `503`, `560`, `641`, `778`, `787`, `1047`, `1175`, `1205` | 在全包函数调用图上推导效果标签（`io`、`net`、`fs` 等），将方法调用连接至候选 `impl` 节点 | **安全保留**。原因：1) `effect_inferencer.ts` 只做效果与能力的保守数据流图可达性（第 363–368 行在静态类型不可解或同名时本来就是取全装载闭包同名候选并集“宁多勿缺”）；2) 它完全不参与类型相等、类型兼容或成员存在性判定，保留 `lastSeg` 不会把不同名义类型当成同一类型放行。 |

---

## 6. 可见性（D57）与诊断码（D58）收口设计（回答设计问题 4、5）

### 6.1 可见性（D57）：`ModulePaths` 区分当前模块、同包模块与跨包模块

1. **依据**：[`surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §4–§7：
   - 无可见性修饰符（`d.vis === null`）：仅在当前模块内可见（模块私有）；
   - `pkg`（`d.vis === "pkg"`）：仅在**同一个包（同一 `pkgDir`）**的模块间可见，跨包不可见；
   - `pub`（`d.vis === "pub"`）：跨包公开可见。
2. **传递包归属信息**：
   - 在 [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts) 中，`LoadedModule` 已持有 `pkgDir: string`（包根目录绝对路径，例如应用包为 `/path/to/app`，标准库为 `/path/to/library/std`，第三方包为 `/path/to/deps/lib`），而 `LoadedPackage.entry.pkgDir` 就是当前被编译包的 `pkgDir`！
   - 在 [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts) 第 85–95 行：计算同包模块文件集合 `samePkgFiles: ReadonlySet<CoreModuleFile>`：
     ```ts
     const entryPkgDir = pkg?.entry.pkgDir ?? null;
     const samePkgFiles = new Set<CoreModuleFile>([
       core,
       ...coreBps,
       ...(pkg?.modules.filter((m) => entryPkgDir !== null && m.pkgDir === entryPkgDir).map((m) => coreOf(m.file)) ?? []),
     ]);
     ```
   - 将 `samePkgFiles` 传给 `resolveModule(core, coreBps, loadedModules, samePkgFiles)` 再传入 `new ModulePaths(file, blueprints, loaded, samePkgFiles)`（在 [`compiler/tools/skip_gate.ts`](../../compiler/tools/skip_gate.ts) 中同样从 `loadPackage(entry)` 构造 `samePkgFiles`）。
3. **`ModulePaths.members(modPath)` 过滤规则改造**（[`compiler/src/resolve/module_paths.ts:100-130`](../../compiler/src/resolve/module_paths.ts#L100-L130)）：
   - 对 `files` 中的每个模块文件 `f`：
     - `const isSelfMod = f === this.file || this.blueprints.includes(f);`
     - `const isSamePkg = isSelfMod || (this.samePkgFiles?.has(f) ?? false);`
     - 顶层声明可见条件：
       ```ts
       const visible =
         d.vis === "pub" ||
         (d.vis === "pkg" && isSamePkg) ||
         (d.vis === null && isSelfMod);
       ```
     - 重导出（`import`）可见条件：只有 `d.isPub`（或同包内的重导出）且被重导出的目标成员本身对当前包满足可见性时才暴露。
4. **方法与字段可见性（`x.secret()`）及诊断码**：
   - **模块限定访问与成员导入**（`import lib.{secret}`、`lib.secret()`、`std.io.pkgHelper()`）：经 `ModulePaths.members` 过滤后，跨包的 `pkg` 声明与模块外私有声明不在 `members(modPath)` 返回表内，`resolver` 统一报 **`E0347`**（完全符合现行 [`surface/02 §7`](../design/specs/surface/02_modules_and_blueprint.md) 第 7 条“未导出按不存在报 `E0347`”）。
   - **实例方法与字段访问**（如跨包拿到公开类型 `val x: lib.PubStruct` 后调私有/跨包 `pkg` 方法 `x.secret()` 或读私有字段 `x.priv_field`）：
     - 在 `decl_check.ts` 的 `DeclIndex` 中，为每个外部 `ImplDecl` 的方法与 `StructDecl` 的字段记录其 `samePkg: boolean`（是否来自 `samePkgFiles`）与 `selfMod: boolean`（是否来自当前模块 `file` / `blueprints`）。
     - 当方法或字段因可见性（`vis === null && !selfMod` 或 `vis === "pkg" && !samePkg`）不可访问时，在 `checkMethodOrAssocCall` / `checkFieldAccess` 中报 **`E0504_VISIBILITY_VIOLATION`**（对应 [`surface/02` 附录 A](../design/specs/surface/02_modules_and_blueprint.md) 中已登记的 `E0504`）或按用户裁定与 `E0347` 统一（见 §10 待用户裁定项 1）。

### 6.2 诊断码（D58）：类型名作值报 `E0347`、函数值取成员报 `E0339`

1. **类型名直接作值使用 → `E0347`**（消除 `E0311` / `E0348` 抢报）：
   - **场景 A（模块限定类型名作值：`val x: i64 = io.IoError`、`val x = io.IoError`、`f(std.io.IoError)`）**：
     - 在 [`compiler/src/resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) 的 `classify(outer, stack)`（第 315–323 行）中，当 `r.kind === "member"` 时：
       ```ts
       if (r.member.kind === "type" && r.rest.length === 0) {
         diag(E0347, `\`${segs.join(".")}\` 是类型名，不能直接作值使用`, outer.span);
       }
       ```
       注意：这里 `outer` 是最外层 `FieldExpr`（因为内层 `FieldExpr` 已加入 `handled`，不会单独进 `classify`）。若写的是 `io.IoError.BrokenPipe` 或 `io.IoError.new()`，最外层 `FieldExpr` 的 `r.rest` 是 `["BrokenPipe"]` 或 `["new"]`（`r.rest.length === 1`），不会触发此报错；只有把 `io.IoError` 整体当值用时 `r.rest.length === 0`，精准报出 `E0347`！
   - **场景 B（本地或成员导入的裸类型名作值：`import std.io.{IoError}` 后 `val e = IoError`、`val x: i64 = IoError`）**：
     - 在 [`compiler/src/resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) 的 `walkExpr`（第 343–362 行）中：
       - 对于 `CallExpr` 的直接被调 `e.callee.kind === "IdentExpr"`（如 `u64(x)`、`Vec(x)`），维持现有逻辑（在 `decl_check.ts` 报 `E0345`“是类型名不是函数”），可将 `e.callee` 加入 `calleeIdents: WeakSet<Expr>`。
       - 对于其余未被外层 `FieldExpr` 消费的独立 `IdentExpr`（`!handled.has(e) && !calleeIdents.has(e)`）：
         ```ts
         const k = lookup(stack, e.name);
         if (k === "module") {
           diag(E0347, `模块名 \`${e.name}\` 不能直接作值使用`, e.span);
         } else if (k === "type") {
           diag(E0347, `类型名 \`${e.name}\` 不能直接作值使用`, e.span);
         } else {
           checkValueName(e.name, e.span, stack);
         }
         ```
   - **抑制 `E0311` 级联**：
     - 在 [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) 第 7660 行（`ValStmt` / `VarStmt` 的 `E0311` 检查）：
       ```ts
       if (simpleBind && s.typeAnn === null && !isNominal(s.value) && !iterInit && !errReportedAt(s.value.span)) {
         diag(E0311, `绑定的结果类型在本行不可见`, s.span);
       }
       ```
       当右值 `s.value` 已经由 `resolver` 报出 `E0347`（如 `val x = io.IoError`、`val e = IoError`、`val x = nope`）时，`errReportedAt(s.value.span)` 为 `true`，不再叠报或抢报 `E0311`；同时 `reportUnprovable`（第 6148 行）检测到 `errReportedAt(e.span)` 自动归入 `reported`，不再报 `E0348`！
2. **函数上做成员访问或方法调用 → `E0339`**（消除 `E0348`）：
   - 在 [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) 中：
     - `checkMethodOrAssocCall`（第 3789 行，在 `if (bt === null || bt === undefined)` 之后）新增 `TypeFn` 分支：
       ```ts
       if (bt.kind === "TypeFn") {
         diag(E0339, `函数类型 \`${showType(bt)}\` 没有方法 \`${c.name}\``, c.span);
         return;
       }
       ```
     - `checkFieldAccess`（第 3905 行，在 `if (bt !== null && bt !== undefined)` 块内）新增 `TypeFn` 分支：
       ```ts
       if (bt.kind === "TypeFn") {
         diag(E0339, `函数类型 \`${showType(bt)}\` 没有成员 \`${e.name}\``, e.span);
         return;
       }
       ```
   - **覆盖范围**：无论是成员导入的函数 `import std.io.{println}; println.x("a")`、本地定义的函数 `fn f() {}; f.x()`、还是函数类型局部变量 `val g: fn() -> void = ...; g.x()`，`synth(target, env)` 均返回 `TypeFn`，统一在 `checkMethodOrAssocCall` / `checkFieldAccess` 中报出 `E0339`，并在 `check` 结算时因 `errReportedAt(p.span)` 抑制 `E0348`！

---

## 7. 验收矩阵与变异必红用例设计（回答设计问题 6）

### 7.1 5 种引用写法 × 7 类使用位置正例矩阵（35 个正例组合）

针对同一声明（以 `std.io.IoError` 及多模块包中的 `pkg_a.Item` / `pkg_a.Err` 为被测声明），覆盖以下 **5 种引用写法 × 7 类使用位置**，验证每一种写法及其两两混用均合法通过（0 错误）：

- **5 种引用写法**：
  - `W1`：本地声明 `X`
  - `W2`：成员导入 `import std.io.{IoError}` 后写 `IoError`
  - `W3`：单段模块限定 `import std.io`（及 `import std.{io}`）后写 `io.IoError`
  - `W4`：多段模块限定 `import std.io` 后写 `std.io.IoError`
  - `W5`：门面模块限定 `import std` 后写 `std.io.IoError`
- **7 类使用位置**：
  - `P1`：`val` / `var` 类型标注（如 `val e: <W_i> = <W_j>.BrokenPipe`）
  - `P2`：函数参数与返回类型（如 `fn id(x: <W_i>) -> <W_j> => x`）
  - `P3`：`! Error` 错误规格与 `raise` / `catch`（如 `fn fail() -> i64 ! <W_i> { raise <W_j>.BrokenPipe }`）
  - `P4`：结构体构造头 `T { ... }` 与字段访问（使用 `std` 或包内导出结构体 `m.Box { v: 1 }` 赋给 `Box` / `pkg.m.Box`）
  - `P5`：枚举/错误变体构造与关联函数调用（`<W_i>.BrokenPipe`、`<W_i>.new(...)`）
  - `P6`：`match` / `is` 模式头（`match e { <W_i>.BrokenPipe => 1, _ => 0 }`、`if e is <W_i>.BrokenPipe { ... }`）
  - `P7`：泛型类型实参 `Vec<<W_i>>` 与 `type A = <W_i>` 别名展开后与 `<W_j>` 互传

### 7.2 同名异源类型反例矩阵（必报 `E0345` / `E0339`）

| 编号 | 场景 | 代码结构 | 期望诊断 |
| :---: | :--- | :--- | :--- |
| `NEG-1` | 本地同名 `error IoError` vs `io.IoError` 赋值 | `import std.io; error IoError { Mine }; val e: io.IoError = IoError.Mine` | `E0345`（`<local>::IoError` 不能进入 `std.io::IoError`） |
| `NEG-2` | 本地同名 `error IoError` 下用 `io.IoError.BrokenPipe` 赋给本地 `IoError` | `import std.io; error IoError { Mine }; val e: IoError = io.IoError.BrokenPipe` | `E0345`（`std.io::IoError` 不能进入 `<local>::IoError`） |
| `NEG-3` | 本地同名 `error IoError` 下 `io.IoError.BrokenPipe` 赋给 `io.IoError`（正例对照） | `import std.io; error IoError { Mine }; val e: io.IoError = io.IoError.BrokenPipe` | **通过（0 错误）**（修复前误报 `E0339`） |
| `NEG-4` | 两个模块 `a.Msg` 与 `b.Msg` 同名结构体互传 | `import a; import b; fn f(x: a.Msg) -> b.Msg => x` | `E0345`（`a::Msg` 与 `b::Msg` 不相容） |
| `NEG-5` | 两个模块 `a.Msg` 与 `b.Msg` 在泛型实参中互传 | `val v: Vec<a.Msg> = Vec.new<b.Msg>()` | `E0345` |
| `NEG-6` | 别名 `type AM = a.Msg` 与 `b.Msg` 互传 | `type AM = a.Msg; val x: b.Msg = AM { id: 1 }` | `E0345` |

### 7.3 两轮 47 个探针期望结果对照

- **首轮 20 个探针**（[`docs/tests/2026-11-10_s2_1b_4_d48_probes/`](../tests/2026-11-10_s2_1b_4_d48_probes/README.md)）：
  - `01`～`15`、`18`～`20`：维持首轮通过；
  - `16_multimodule_type_qualified`（`std.io.IoError` 多段类型标注与变体）：**由 FAIL(`E0345`) 转为 PASS（0 错误）**；
  - `17_shadow_local_vs_mod_type`（本地同名 `error IoError` 下 `val e: io.IoError = io.IoError.BrokenPipe`）：**由 FAIL(`E0339`) 转为 PASS（0 错误）**。
- **第二轮 27 个探针**（[`docs/tests/2026-11-10_s2_1b_4_d48_round2_probes/`](../tests/2026-11-10_s2_1b_4_d48_round2_probes/README.md)）：
  - D56 组（`01`、`02`、`06`、`07`、`08`、`22`）：全部转为期望结果（`01`、`06`、`07`、`08` 通过；`02`、`22` 报 `E0345`）；
  - D48 余项组（`03`、`04`、`05`）：`03` 报 `E0347`、`04` 报 `E0346`、`05` 通过；
  - D56/类型解析组（`09`、`10`、`11`）：`09`（`std.io.NoSuchType`）报 `E0347`，`10`、`11` 维持通过；
  - D57 可见性组（`12`、`13`、`21`）：`12`、`13` 维持报 `E0347`；`21`（跨包 `pkg` 不可见）报 `E0347` / `E0504`；
  - D58 诊断码组（`14`、`15`、`16`、`17`）：`14`、`15`、`16` 报 `E0347`；`17`（`println.x("a")`）报 `E0339`；
  - 其余已通过探针（`18`、`19`、`20`、`23`～`27`）：维持通过。

### 7.4 独立杀死变异 N6 与 N10 的必红回归用例设计

在 [`compiler/tests/`](../../compiler/tests/)（以及 `docs/design/specs/tests/surface/02_modules_and_blueprint.cases`）中新增专属必红用例，确保单独做 N6 或 N10 变异时回归立即变红：

1. **杀死变异 N6（将 `module_paths.ts` 多段路径解析分支 `segs.length >= 2` 改坏）**：
   - **正例必红**：`import std.io` 后 `val e: std.io.IoError = std.io.IoError.BrokenPipe`（期望通过；若 N6 把多段解析改坏，则 `std.io.IoError` 解析失败变红）。
   - **反例必红 1（类型位置）**：`import std.io` 后 `fn main() { val x: std.io.NoSuchType = 1 }`（期望 `E0347`；若 N6 把多段解析改成 `unloaded`，则漏报 `E0347` 变红）。
   - **反例必红 2（值位置 + E34 门禁）**：`import std` 后 `fn main() { std.io.no_such_fn() }`（期望 `E0347`；若 N6 改坏多段解析则变红）。
2. **杀死变异 N10（将 `resolver.ts` 中 `checkImport` 的 `m.kind === "module"` 改成 `"value-decl"`）**：
   - **反例必红（直接把成员导入的子模块名当值用）**：
     ```jenny
     import std.{io}
     fn main() {
       val x = io
     }
     ```
     - 正常行为：`checkImport` 将 `io` 在 `moduleScope` 中记为 `"module"`，第 347 行 `lookup(stack, "io") === "module"` 命中，精准报 **`E0347`**（`模块名 \`io\` 不能直接作值使用`）。
     - 若施加变异 **N10**（把 `m.kind === "module"` 改成 `"value-decl"`）：`"io"` 在 `moduleScope` 中变成 `"value-decl"`，`resolver` 不报 `E0347`，落入 `decl_check` 报 `E0311`！测试用例断言诊断码为 `E0347`（且不含 `E0311`），变异 N10 立即变红被杀！

---

## 8. 影响面、零差异预期与补丁指标预期（回答设计问题 7、8）

### 8.1 影响面与零差异预期

1. **规范语料（`specCorpus`）、35 号测试集（`corpus35`）、10 号种子集（`seed10`）**：
   - 现有通过的单元中，所有类型引用均指向合法声明；改造后 `showType` 仍输出短类型名（`lastSeg`），因此既有合法单元与既有诊断单元预期**零回归**。
   - 若有个别既有测试在跨包场景下误用了 `pkg` 声明，或把裸类型名当值用而原本断言了 `E0311` / `E0348`，在实施阶段逐一核查并在任务日志中列出明细（先查清是否命中，不盲目改测试）。
2. **标准库（`library/`）与基准（`benchmarks/`）**：
   - `library/std/` 内部各子模块同属 `std` 包（同一 `pkgDir`），其内部 `pkg` 声明对同包模块依然可见，预期**零差异**。

### 8.2 补丁普查指标（`patch_census.py`）实测基线与预期变化

在当前 `S2.1b-4` 基线提交 `b94271c2` 上运行 `python docs/tests/patch_census.py compiler` 的实测结果：

| 文件 | S | F | T | R | W | K | G |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| `../runtime/jrt.ts` | 0 | 0 | 0 | 58 | 0 | 4 | 0 |
| `backend/js/gen.ts` | 9 | 4 | 0 | 55 | 12 | 10 | 1 |
| `core/lower.ts` | 2 | 1 | 0 | 0 | 1 | 0 | 1 |
| `resolve/resolver.ts` | 3 | 2 | 0 | 0 | 7 | 0 | 0 |
| `sema/type_id.ts` | 0 | 0 | 0 | 0 | 5 | 0 | 0 |
| `verify/borrow_cfg/build.ts` | 12 | 2 | 1 | 2 | 14 | 0 | 1 |
| `verify/borrow_cfg/types.ts` | 2 | 1 | 0 | 1 | 8 | 0 | 0 |
| `verify/bounds_prover.ts` | 3 | 2 | 0 | 0 | 6 | 0 | 0 |
| `verify/decl_check.ts` | 5 | 3 | 4 | 135 | 32 | 0 | 6 |
| `verify/effect_inferencer.ts` | 1 | 1 | 0 | 1 | 4 | 0 | 0 |
| `verify/ownership_checker.ts` | 10 | 5 | 1 | 11 | 10 | 20 | 0 |
| **合计（`b94271c2` 实测）** | **47** | **21** | **6** | **263** | **99** | **34** | **9** |

**实施完成后的预期变化（目标值，待实施后实测）**：
- `S`（静默吞错 ≤ 47）、`F`（文本启发式 ≤ 21）、`T`（散落类型判等 ≤ 6）、`K`（跳过记账 ≤ 34）、`W`（白名单 ≤ 99）：**全部不增加**；
- 删除 `resolver.ts` 中的 `hostRewrites: Map<Expr, string>` 与 `decl_check.ts` 中的 `canonChain`，消除跨阶段重写补丁。

---

## 9. 分步实施与提交批次（回答设计问题 9）

供 `T-20261110-s2-1b-4-d56` 实施阶段按以下 4 个独立可验证、可回退的批次推进（每批遵循 `先写必红用例 → 实现 → 回归全绿 → 独立提交`）：

### 批次 1：D48 余项 + D57 可见性 + D58 诊断码收口（`module_paths.ts` + `resolver.ts` + `decl_check.ts` 局部）
1. **必红用例**：先写入涵盖 `import std.{io}`（探针 `03`、`04`、`05` + N10 杀手用例 `val x = io`）、跨包 `pkg` 不可见（探针 `21`）、类型名作值报 `E0347`（探针 `14`、`15`、`16`）与函数值取成员报 `E0339`（探针 `17`）的回归用例，确认全红。
2. **实现**：
   - `module_paths.ts`：成员导入子模块注册入 `this.aliases`；`members(modPath)` 按 `samePkgFiles` 区分同包 `pkg` 与跨包 `pub`。
   - `sema/check.ts` 与 `tools/skip_gate.ts`：向 `resolveModule` / `ModulePaths` 传递 `samePkgFiles`。
   - `resolver.ts`：`classify` 中 `r.member.kind === "type" && r.rest.length === 0` 报 `E0347`；`walkExpr` 中非被调位的裸类型名（`lookup(stack, e.name) === "type"`）报 `E0347`。
   - `decl_check.ts`：`ValStmt`/`VarStmt` 的 `E0311` 加 `!errReportedAt(s.value.span)` 守卫；`checkMethodOrAssocCall` 与 `checkFieldAccess` 增加 `bt.kind === "TypeFn"` 分支报 `E0339`。
3. **验证与回退点**：跑 `regress.ts` + `skip_gate.ts`，本批用例转绿且既有 34 项回归全绿后提交 Commit 1。

### 批次 2：类型位置统一解析与 `TypeName.declKey` 挂载（`core/ast.ts` + `resolver.ts`）
1. **必红用例**：写入 `std.io.NoSuchType`（探针 `09`，杀死变异 N6）及多段类型路径解析用例，确认跑红。
2. **实现**：
   - `core/ast.ts` 与 `surface_ast.ts`：`TypeName` 增加 `readonly declKey?: string`，`NON_CHILD_KEYS` 加入 `"declKey"`，导出 `declKeyOf(t: TypeName): string`。
   - `resolver.ts`：建立 `typeDeclKeys` 表（本地声明、成员导入声明、内建类型）；`walkType` 对所有多段路径统一调 `paths.resolve(t.path)`（删除 `t.path.length > 2` 放行短路），并为单段与多段 `TypeName` 写入 `declKey`；`ResolvedModRef` 记录 `declKey`。
3. **验证与回退点**：跑 `regress.ts` 全绿后提交 Commit 2。

### 批次 3：`DeclIndex`、`typeSame`、变体/关联访问切换为 `declKey`，删除 `canonChain` 与 `hostRewrites`（`decl_check.ts` + `predicates.ts` + `resolver.ts`）
1. **必红用例**：写入 5 种写法 × 7 类位置正例矩阵、本地 `error IoError` vs `std.io.IoError` 同名正反例（探针 `01`、`02`、`06`、`07`、`08`、`22` 及首轮探针 `16`、`17`）、跨模块 `a.Msg` vs `b.Msg` 同名反例，确认跑红。
2. **实现**：
   - `decl_check.ts`：`buildIndex` 按 `declKey` 建表；`typeSame`、`compatCo`、`variantOf`、`resolveNominalHost`、`resolveAssocTarget`、`patOfType`、`matchPat` 及 §5.2.1 所列 A/B/C 类 `lastSeg` 切换为 `declKeyOf(t)`；删除 `canonChain`。
   - `predicates.ts`：`lastSeg` 升级为 `declKeyOf(t)`。
   - `resolver.ts`：删除 `hostRewrites`。
3. **验证与回退点**：47 个探针（首轮 20 + 二轮 27）全绿、`regress.ts` 34/34 全绿、`patch_census.py` 指标不退化后提交 Commit 3。

### 批次 4：变异实验（N1～N10）复核、文档与交接闭环
1. 在导出副本上逐一执行 N1～N10（特别是 N6、N10）变异实验，记录杀灭结果。
2. 更新任务日志与交接汇总，提交 Commit 4。

---

## 10. 待用户裁定项（回答设计问题 10）

### 裁定项 1（D57 跨包访问 `pkg` 成员的诊断码边界）

- **背景**：
  - [`surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §7 第 7 条规定：通过模块路径引用时，“不可见的成员按不存在处理，报 `E0347`”；
  - 同卷附录 A 登记了专属诊断码 `E0504_VISIBILITY_VIOLATION`（跨模块访问未 `pub` 导出的私有声明，或跨包访问 `pkg` 可见性声明）。
- **选项**：
  - **选项 A（推荐，完全对齐现行正文并保持零规范改动）**：
    - 模块限定路径引用与 `import` 成员导入（如 `import other_pkg.{pkg_fn}`、`other_pkg.pkg_fn()`、`std.io.pkg_item`）因在 `ModulePaths.members` 阶段过滤，按 `surface/02 §7` 第 7 条报 **`E0347`**；
    - 已知具体类型实例上的不可见字段/方法访问（如 `x.priv_field`、`x.pkg_method()`）报 **`E0504`**（或 `E0339` / `E0504`）。
  - **选项 B**：在 `ModulePaths.members` 中保留不可见成员并标记 `visBlocked: true`，使模块限定引用与 `import` 成员导入跨包访问 `pkg` / 私有成员时也统一报 **`E0504`**（需同步走提案微调 `surface/02 §7` 第 7 条条文）。
- **建议**：本片实施默认采用**选项 A**（不改现行规范条文，且与第二轮探针 `12`、`13`、`21` 的期望诊断完全一致）。

---

## 附录 R：验收线评审（2026-11-10，`claude-acceptance`）

> **对象：** `9bb79a8`（本设计 v1）。
> **方式：** 对照代码逐条核对引用；按交接要求的 10 项逐项判；用 `af95c9e` 的编译器（与本设计基线的编译器相同）实测涉及行为的断言。
> **结论：不通过，修订到 v2 后复审。** 主方向成立，可以保留：
> - 在 `TypeName` 上挂 `declKey`，经 `NON_CHILD_KEYS` 随拷贝保留；
> - 索引、`typeSame`、变体与关联查找按身份；
> - 别名展开天然带身份；
> - D57 用 `pkgDir` 区分同包；
> - D58 的两处判定位置；
> - 4 个批次的拆法。
>
> `lastSeg` 行号清单本线抽查 18 处，全部属实。下面 5 项 Major 不修，实施会照着错的事实和错的码去做。

### R.1 Major

**R-M1 现状核实有多处与代码不符**（交接要求“关于代码现状的断言写出处，能实测的要实测”）：

| 位置 | 设计写的 | 实际 |
| :-- | :-- | :-- |
| §1.1 第 1 条、§4.1.3、§9 批次 3 | `hostRewrites` 在 `resolver.ts`（第 87–88、111、311、670 行）；`canonChain` 在 `decl_check.ts` 第 3699–3705 行 | `hostRewrites` 只在 `decl_check.ts`（3 处），`resolver.ts` 里 0 处；`canonChain` 在 `decl_check.ts` 第 5909 行 |
| §2.1 第 2 条、§9 批次 2 | `walkType` 第 198–202 行对三段及以上路径“暂按导入根放行”，`std.io.NoSuchType` 漏报 `E0347`；批次 2 要“删除这个短路” | 没有这段代码。`checkTypeName` 对任何多段路径都调 `paths.resolve`。实测 `fn f(e: std.io.NoSuchType)` 报 `E0347`（模块 `std.io` 没有可见成员 `NoSuchType`） |
| §2.1 第 3 条 | 引用的 `typeSame` 代码是 `lastSeg(want) === lastSeg(act)`，位于第 5567–5574 行；本地同名时 `val e: io.IoError = io.IoError.BrokenPipe` 报 `E0339` | 第 5568 行是 `compat`，不是 `typeSame`；`typeSame` 在第 5645 行，比末段名后再比逐段泛型实参段数。实测这一句报 `E0345`（“`IoError` 不能进入 `IoError`”） |
| §2.2、§4.1.1 | `module_paths.ts` 第 55–61 行引用的代码有 `d.alias`、`addAlias`，第 151–155 行有 `d.alias === null` | 这些都不存在。Jenny 没有导入别名（交接写明不做）。实际是构造函数里 `d.names !== null` 时 `continue` |
| §2.3 | `members` 的代码 `for (const f of files) … memberKind(d)` | 实际是单个文件、`declKind(it)`，另有 `pub import` 重导出分支 |
| §3.2 第 1 条 | `NON_CHILD_KEYS` 在第 34 行，含 `grouped`、`pipe` | 在第 78 行，内容是 `span`、`ty`、`coerce`、`inst`、`iterFn`、`itemTy`、`secondTy`、`binderTy`、`ext` |
| §4.1.3 | `ResolvedModRef` | 实际类型名是 `ModuleRef` |
| 卷首依据、§1、§6 | `core/01_types_and_storage.md`、`next/10_builtin_blueprints.md` | 实际是 `core/01_types.md`、`next/10_builtins_registry.md` |

**R-M2 `walkType` 的路由用错了码，`PathResult` 的种类也是编的。**
- §4.1.2 写 `r.kind === "ambiguous"` 报 `E0502`、`"missing-module"` 报 `E0501`、`"missing-member"` 报 `E0347`。
- `PathResult` 只有 `unloaded` / `module` / `member` / `missing` 四种。
- `E0502` 是模块依赖环，`E0501` 是通配符导入。
- 歧义现行报 `E0350`（`ModulePaths.ambiguous`，D43 / D51），查不到报 `E0347`。
- 照 v1 实施会把现有正确的诊断改错。

**R-M3 未装载模块的键按写法拼，会造成新的误拒。**
- §4.1.2 规定 `unloaded` 时 `declKey = "<unloaded>::" + t.path.join(".")`。
- 同一个未装载类型的两种合法写法（`import geo.shapes` 后的 `shapes.Point` 与 `geo.shapes.Point`）会得到两个不同的键，互相赋值报 `E0345`。现在这类程序是接受的。
- 修法：未装载的键也按导入路径规范化（末段别名展开为完整导入路径，再接成员名）。
- 设计要给出规范化规则和对应正例。

**R-M4 N6、N10 被重新定义，没有回答第 6 项。** 验收报告 §11.2 的定义是：
- **N6：** 去掉 `decl_check` 里“已装载模块上不许外部放行”的守卫，两处 `pr0 === "external" && onResolvedModule(…) ? null : pr0`；
- **N10：** `ModulePaths.members` 的可见性过滤失效，私有成员也算可见。

§7.4 把 N6 改成“多段路径解析改坏”，把 N10 改成“`checkImport` 的种类改成 `value-decl`”，给出的用例杀不掉真正的 N6、N10。v2 须按原定义回答：
- **N6：** D56 之后还有没有被接受的程序能走到这个守卫？
  - 有，就给出语料；
  - 没有，就论证它在结构上不可达，并建议删除守卫或改为断言（不可达时触发内部错误），由验收线判。
- **N10：** 需要一个带私有成员的依赖包夹具（`std` 里没有私有项），用例是限定引用私有成员报 `E0347`。

**R-M5 运行期身份没有分析，§5.2.3“安全保留”的论证不成立。**
- 运行期的枚举 / 错误值只带裸名：`run.ts` 的 `J.errType` 返回 `v.t`，构造时发射的是短名。
- 蓝图断言 `=> err(X)` 在 `gen.ts` 第 1572–1573 行按 `lastSeg(a.errorType.path)` 比较。
- `jrt` 的类型健全性判定（`TypeConfusion`、fuzz 的“健全性缺陷（类型）”）同样只看裸名，所以 fuzz 抓不到 `f1` 这类同名混淆。

“检查器已拒绝错型程序”只保证静态类型不混，不保证运行期按名字区分的地方不混：
- 同一程序里合法地同时用本地 `IoError` 和 `io.IoError`，再经 `AnyError` 擦除后按类型判别；
- 或者蓝图断言 `err(IoError)`。

v2 须二选一：
1. 运行期类型名改用身份键（发射 `t` 时用 `declKey`）；
2. 逐一列出运行期按类型名区分的位置，证明每处都不会混。

并说明 `jrt` 的类型健全性判定在 D56 之后能否识别同名异源。

### R.2 Minor

- **R-m1：** §7.3 的探针编号（`16_multimodule_type_qualified`、`17_shadow_local_vs_mod_type`、第二轮 `01`～`27`）都不存在。实际是第一批 `e1`～`e18`（含 `e16b`、`e16c`），第二批 `f*`、`g*`、`h*`。期望也不是从 README 来的（如“`04` 报 `E0346`”）。v2 要按真实 ID 和 README 的期望列逐条对照。
- **R-m2：** 裁定项 1 的背景引错了条文。
  - surface/02 §7 第 7 条没有“不可见的成员按不存在处理，报 `E0347`”这句；
  - 不存在 `E0504_VISIBILITY_VIOLATION`，现行全名是 `E0504_UNEXPORTED_MODULE`，判定文字是“导入未导出的内部模块”，附录 A 写“导入未导出的内部模块或私有 / `pkg` 成员”。
  - 选项 A 的依据要按真实条文重写：限定引用处“找不到可见成员”按 §7 第 7 条值 / 类型位置的名字找不到报 `E0347`。
- **R-m3：** §8.2 指标含义写错。实际含义见实施 SOP §4.1 第 4 条：
  - S：按语法形状分派的行；
  - F：分派散落的函数数；
  - T：旁注表；
  - R：轮次标记注释；
  - W：遍历入口；
  - K：侧信道成员字段。

  v2 要说明新增的 `TypeName.declKey`、resolver 的 `typeDeclKeys`、`samePkgFiles` 各算不算 T 或 K，以及预计增减和理由。
- **R-m4：** 示例写法不是 Jenny：
  - `fn id(x: W) -> W => x`；
  - `match e { X.BrokenPipe => 1, _ => 0 }`：`match` 臂用 `->`，`=>` 只用于蓝图断言；
  - NEG-4 的 `fn f(x: a.Msg) -> b.Msg => x`；
  - `Vec.new<b.Msg>()` 的写法也要核对。

  按 next/00 改正，能解析的用 `jenny.ts parse` 实测。
- **R-m5：** §5.2.1 的分类表头行数与清单不符，如 A 类写“12 行”，实际列了 21 个行号。另有繁体字混入（與、傳、別、這樣）。
- **R-m6：** §5.1 让 `decl_check` 通过 `localTypeKey(bareName)` 再按裸名查 resolver 的 `typeDeclKeys`。这等于在检查器里保留了一条按裸名解析的路。v2 要说明哪些地方必须这样查，例如检查器内部合成的 `TypeName`；能从节点 `declKey` 直接拿的，不要再按裸名查。

### R.3 复审时看什么

1. R-M1～R-M5 逐条在新增的附录 A.v2 修订回应里有对应。
2. 对代码的断言都带文件、行号或函数名，涉及行为的附实测命令与结果。
3. §7 的矩阵和探针对照用真实 ID，期望与两份 README 一致。
