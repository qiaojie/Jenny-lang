# S2.1b-4 D56 结构设计：类型身份按声明，不按末段字面名字

> **归档（2026-11-10，验收线）**：✅ 已验收。按本设计实施的 `T-20261110-s2-1b-4-d56` 经一次定点返工后通过（[b-4 验收报告](../../tests/2026-11-10_s2_1b_4_acceptance.md) §12、§13），D48、D56～D58 关闭。
> **状态**：v3，**已通过**（2026-11-10：验收线定点复核通过，见附录 R3；用户确认设计，并按验收线建议裁定 §10 的 5 项）。v1（`9bb79a8`）评审见附录 R，回应见附录 A.v2；v2（`73b8e22`）复审见附录 R2，回应见附录 A.v3。
> **作者**：v1 antigravity；v2、v3 由 claude-code 代为修订（用户 2026-11-10 指定）。任务 [`T-20261110-s2-1b-4-d56-design`](../../handoff/T-20261110-s2-1b-4-d56-design.md)
> **实施承接**：[`T-20261110-s2-1b-4-d56`](../../handoff/T-20261110-s2-1b-4-d56.md)（本设计复审通过、用户确认后开工）
> **关联台账**：[`docs/tests/2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md)（D48、D56、D57、D58）
> **关联验收报告**：[`docs/tests/2026-11-10_s2_1b_4_acceptance.md`](../../tests/2026-11-10_s2_1b_4_acceptance.md) §11
> **规范依据**：[`surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §1、§4.2、§4.3、§7 及附录 A；[`core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.4；[`core/04_errors_and_effects.md`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §2.1；[`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2；[`next/10_builtins_registry.md`](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)
> **代码基线**：`b41d9e1`。编译器、运行时、库自 `36099d0` 起没有改动（`git diff --stat 36099d0 HEAD -- compiler/src compiler/runtime library` 为空）。文中行号都是这个提交上的。
> **实测约定**：文中“实测”都是在 `compiler/` 下用 `node src/jenny.ts check <单元>/case.jn --ai-json` 跑出来的，命令与逐条结果见[任务日志](../../log/tasks/T-20261110-s2-1b-4-d56-design.md) §5。没有实测的断言标“按代码阅读”。

---

## 1. 目标与不做

### 1.1 目标

1. **D56 类型身份按声明。** 名义类型（`struct`、`enum`、`error`、`trait`、`type` 别名）的身份是“声明所在模块 + 声明名”，与引用处怎么写无关。
   - 指向同一个声明的写法（本地裸名、成员导入、`io.X`、`std.io.X`、`import std` 后的 `std.io.X`、别名展开）在所有使用位置是同一个类型。
   - 指向不同声明的同名类型是不同类型，互相赋值、传参、返回、错误传播报 `E0345`。
   - 删除 `canonChain` 与 `hostRewrites`。
2. **D48 余项。** 成员导入的子模块（`import std.{io}`）进 `ModulePaths` 的别名表，之后与 `import std.io` 走同一条路。
3. **D57 可见性。** `ModulePaths` 区分包：`pkg` 成员只在本包可见。
4. **D58 码。** 类型当值报 `E0347`，函数再取成员报 `E0339`。
5. **变异 N6、N10**（验收报告 §11.2 的原定义）各有语料能单独杀掉。

### 1.2 不做

- 不改现行规范卷。规范没写或有两种读法的地方列在 §10，等用户裁定。
- 不改 `jrt.ts`（D52），不做导入别名、C99 后端，不处理 D53、D54。
- 不手改任何 `*-sync` 生成物。
- 不改验收线的文件（探针目录、台账、验收报告）。

---

## 2. 现状（逐条有出处）

### 2.1 解析入口：`ModulePaths`

[`compiler/src/resolve/module_paths.ts`](../../../compiler/src/resolve/module_paths.ts)：

| 事实 | 出处 |
| :-- | :-- |
| 解析结果 `PathResult` 只有四种：`unloaded`、`module`、`member`、`missing` | 第 28–32 行 |
| 交给 `decl_check` 的结果类型叫 `ModuleRef`（`member` + `rest`） | 第 35–38 行 |
| 别名表 `aliases` 只收整模块导入：构造函数里 `if (d.names !== null) continue` | 第 55–61 行 |
| Jenny 没有导入别名，别名表的键是导入路径的末段 | 第 57 行 |
| `members(modPath)` 读一个模块文件，收 `vis` 为 `pub` 或 `pkg` 的声明，不分包；私有声明（无修饰符）不收 | 第 96–124 行，过滤在第 107 行 |
| `pub import` 重导出的成员直接沿用源模块的 `ModuleMember` 对象，所以 `member.modPath` 始终是声明所在的模块 | 第 114–117 行 |
| 歧义由 `ambiguous(segs)` 判，调用方报 `E0350` | 第 81–83 行 |
| `ModulePaths` 只拿到 `ModuleFile`，拿不到包信息 | 构造函数第 47 行；[`sema/check.ts`](../../../compiler/src/sema/check.ts) 第 90–91 行传的是 `coreOf(m.file)` |

### 2.2 resolver

[`compiler/src/resolve/resolver.ts`](../../../compiler/src/resolve/resolver.ts)：

- **类型位置已经走 `ModulePaths`，但结果没有传下去。** `checkTypeName`（第 202–221 行）对首段是模块的多段路径调 `paths.ambiguous` 和 `paths.resolve`，只用来报错：歧义 `E0350`，`missing` 报 `E0347`，整条是模块报 `E0347`，成员不是类型报 `E0347`。没有按路径段数放行的分支。
  - 实测：`fn f(e: std.io.NoSuchType)` 报 `E0347`（v1 说漏报，不属实）。
- **值位置：** `classify`（第 276–334 行）对首段是模块的链调同一个 `paths.resolve`，把结果记进 `modRefs`（第 320–324 行）。首段是类型的链（`IoError.BrokenPipe`，本地或成员导入）只分类成 `variant` / `assoc`（第 296–299 行），不记宿主是哪个声明。
- **只遍历当前文件。** 第 629 行 `for (const d of file.items) walkTop(top, d)`。配对的 `.jni` 蓝图、外部模块的声明都不遍历。
- **成员导入的种类**来自 `paths.checkImport`（第 151–152、157–160 行）；`import std.{io}` 的 `io` 登记成模块（`collectTop` 第 661 行）。

### 2.3 检查器索引与判等

[`compiler/src/verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts)：

- **索引按裸名，本地与外部混在一张表里。**
  - `checkDeclRules` 第 1481 行 `buildIndex([file, ...blueprints])`；`blueprints` 是 [`check.ts`](../../../compiler/src/sema/check.ts) 第 87 行的 `[...coreBps, ...externalDecls]`。
  - `buildIndex`（第 447 行起）的登记循环（第 594 行起）用 `idx.structs.set(d.name, d)`、`idx.enums.set(d.name, d)`、`idx.fns.set(d.name, d)`，后登记的覆盖先登记的。
  - 变体另有裸名兜底：`if (!idx.variants.has(v.name)) idx.variants.set(v.name, …)`（第 607 行）。
  - 方法、运算符、`impl` 关系的键是 `${owner}.${name}`，`owner` 取 `forType` 或 `target` 的末段（第 621–622 行；`forType` 为空时用 `target` 的路径现拼一个 `TypeName`）。
- **`typeSame`（第 5645 行）** 对两个 `TypeName` 比 `lastSeg`（第 5669–5670 行），相同后再比 `segArgs.length`，也就是路径段数（第 5680 行），再逐段比泛型实参。第 5568 行附近的 `lastSeg(want)` / `lastSeg(act)` 属于 `compat`，它另用 `resolveTypeName` 按裸名把名字分成 `declared` / `external`。
- **`variantOf`（第 2769–2772 行）** 取路径倒数第二段加末段去查 `idx.variants`，查不到再用裸变体名。
- **`resolveNominalHost`（第 2877–2884 行）** 展开别名后返回 `lastSeg`。
- **`canonChain`（第 5909–5920 行）与 `hostRewrites`（第 5908 行）都在 `decl_check.ts`**，`resolver.ts` 里没有。调用点 5 处：第 3093、3852、4649、6935、7350 行。它把 `io.IoError.X` 合成为裸名 `IoError.X`。
- **外部放行的判定按裸名。** `probeRef`（第 5948 行）用 `importedNames` / `importPathSegs`（第 5854、5878 行）判断“根是导入的名字就是 `external`”。两处守卫 `pr0 === "external" && onResolvedModule(…) ? null : pr0`（第 3947、6131 行）再把已装载模块上的 `external` 改回去。这两处守卫就是变异 N6 去掉的东西。
- **检查器自己合成 `TypeName`** 共 90 处（`grep -c 'kind: "TypeName", path: \['`）：44 处是字面的内建名（`"bool"`、`"u64"` 等），46 处用变量。后者里有一批是用户类型的裸名，如 `path: [v.owner.name]`（第 3437、3443、3457、4695、4790、6242 行等）、`path: [host]`（第 3388、3520、3593、3732 行等）。

### 2.4 实测到的四类现象

用依赖包夹具 `lib`（两个模块 `lib.a`、`lib.b` 各声明 `pub error Msg { X }`）和 `std` 实测：

| 现象 | 例子 | 实得 | 应得 |
| :-- | :-- | :-- | :-- |
| 本地与外部同名混淆 | 探针 `f1` | 接受 | `E0345` |
| 两个外部模块同名混淆 | `fn f(x: a.Msg) -> b.Msg { return x }` | 接受 | `E0345` |
| 同上，经函数签名 | `b.take(a.mk())`、`b.take(a.Msg.X)` | 接受 | `E0345` |
| 同上，经错误通道 | `g` 返回 `! a.Msg`，`fn f() -> i64 ! b.Msg { return g()? }` | 接受 | `E0345` |
| 同一声明不同写法误拒 | 探针 `f3`、`f7`、`h1`、`h6`、`f1c` | `E0345` | 接受 |
| 同上，一侧来自外部签名 | `fn f() -> a.Msg { return a.mk() }`（`mk` 在 `lib.a` 里写的是 `-> Msg`） | `E0345`（“`Msg` 不能进入 `Msg`”） | 接受 |

最后一行说明：**外部模块自己的签名、字段、`impl` 目标里的裸类型名也要有身份**，而 resolver 今天不遍历它们（§2.2）。v1 没有覆盖这一点。

另有两条同根因、但不在交接范围里的现象，列入 §10 待裁定：

- **函数也按裸名混表。** 本地 `fn open() -> str` 加 `import lib.a`（`lib.a` 有 `pub fn open() -> i64`，没有成员导入），本地调用 `open()` 被当成 `lib.a` 的，报 “`i64` 不能进入 `str`”。
- **孤儿规则按裸名找属主。** 本地 `struct TcpStream` 加 `import std.net`，`std.net` 蓝图里的 `impl TcpStream` 被报 `E0513`（“类型属包 b2，不得在包 std 内编写固有 impl”）。出处 [`module/package.ts`](../../../compiler/src/module/package.ts) 第 838–839 行 `declOwner(pkg, "type", targetName)`。

### 2.5 运行期

- **装载范围分两种。**
  - 工具（`spec_corpus.ts` 第 248–250 行、`zero_diff.ts` 第 62 行）只把本单元的文件交给 `generateJs`（[`backend/js/run.ts`](../../../compiler/src/backend/js/run.ts) 第 104 行）。外部模块的函数走 `rt.extern`（[`gen.ts`](../../../compiler/src/backend/js/gen.ts) 第 3168–3174 行）。
  - 命令行 `jenny run`（[`jenny.ts`](../../../compiler/src/jenny.ts) 第 159–166 行）把 `reachableModules` 找到的同包和依赖 `.jn` 一起交给 `generateJs`，多个模块在同一个 VM 里。验收线实测：同包两个模块各有一个 `Msg`，运行期今天就混（附录 R2 的 R2-M1）。
  - `jenny run` 不做语义检查（台账 D59），所以生成之前不一定跑过 resolver。
- 运行期的枚举、记录值只带裸类型名 `t`。`jrt` 用它做这些事：
  - 变体模式匹配比较 `e.t !== pat.t`（[`runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) 第 3761 行）；
  - 相等比较 `a.t !== b.t`（第 2169 行）；
  - 方法、运算符、字段顺序、变体表按 `v.t` 查（第 1265、1970、2189、2313 行等）；
  - `dynCast` 比较 `e.t === name`（第 1228 行）。
- 蓝图断言 `=> err(X)` 发射成 `J.errType(…) === lastSeg(a.errorType.path)`（`gen.ts` 第 1572–1573 行）。
- `gen.ts` 自己的表（`this.structs`、`this.variants`、`this.traits`、`this.typeAliases`、`this.fns`）收一次 `generateJs` 的全部输入里的声明，按裸名建、按裸名查；多模块时同名的后者覆盖前者。
- `jrt` 的 `TypeConfusion` 只在标量边界独立定型（`coerce`，第 1915–1929 行），对名义类型没有边界判定。

### 2.6 包与可见性

- `LoadedModule.pkgDir` 是包的唯一标识（[`package.ts`](../../../compiler/src/module/package.ts) 第 56 行，`packageOf` 第 92 行）。
- 导入处的 `E0504` 在 `checkModuleGraph` 里按 `packageOf` 判同包（第 1085–1135 行）。
- `LoadedPackage.byPath` 以模块路径为键（第 77 行），`ModulePaths.byPath` 同样（`module_paths.ts` 第 50 行）。两处都是先登记的生效，**没有找到拒绝重名的地方**；`package.ts` 第 601–611、673 行还按包名、文件名、依赖别名登记多个键。两个依赖包用了相同的模块头时，后一个在解析里不可达。
- 实测（夹具 `lib.a` 有私有 `fn hidden`、`pkg fn inner`、`pub fn open`）：

| 写法 | 实得 |
| :-- | :-- |
| `import lib.a` 后 `a.hidden()` | `E0347`（模块 `lib.a` 没有可见成员 `hidden`） |
| `import lib.a` 后 `a.inner()` | 接受（D57，同探针 `g2`） |
| `import lib.a.{hidden}` | `E0347` 加 `E0504` 两条 |
| `import lib.x.{secret}`（`pkg`，探针 `g1`） | 只有 `E0504` |

---

## 3. 身份的表示（设计问题 1）

### 3.1 键

身份是二元组（模块键，声明名），写成字符串 `declKey = "<模块键>:<声明名>"`。

| 类别 | 键 | 例 |
| :-- | :-- | :-- |
| 有 `module` 头的模块里的声明（本单元或外部） | `<模块路径>:<声明名>` | `std.io:IoError`、`lib.a:Msg`、`case:Point` |
| 没有 `module` 头的单元里的声明 | `<main>:<声明名>` | `<main>:IoError` |
| 内建类型、内建 trait、内建错误类型（[next/10](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)） | 裸名，不含 `:` | `i64`、`Vec`、`String`、`Ordering`、`FaultCode`、`AnyError`、`BoundsError`、`Eq` |
| 泛型形参、常量形参、`Self` | 没有键 | 仍按词法作用域里的名字比较（`ctx.typeParams`） |
| 未装载模块上的类型（外部成员） | `?<完整导入路径>.<其余段>` | `?geo.shapes.Point`，规则见 §3.4 |

说明：

1. **本地声明与外部声明用同一种键。** 键只取决于声明所在的模块，不取决于从哪个单元看它。同一个模块作为被检单元时和作为依赖时，键相同。v1 的 `<local>` 前缀做不到这一点，改掉。
2. **`<main>`** 取自 [next/01 §2.2](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)“单文件模式取 `<main>`”。没有模块头的文件进不了 `ModulePaths.byPath`（`module_paths.ts` 第 49–50 行），不会被别的模块引用，所以 `<main>` 只出现在被检单元自己身上。
3. **内建名不会与用户声明撞。** 顶层声明与内建名重名在声明处报 `E0317`（`resolver.ts` 第 116–124 行）。实测 `struct Vec`、`struct String`、`struct Range` 都报 `E0317`。用户声明的键必含 `:`，内建键必不含。
4. **键里没有 `pkg_id`。** next/01 §2.2 的 `PkgModKey` 是 `<pkg_id>::<mod_path>`。本设计的键只用模块路径，前提是一次构建里模块路径不重复。这个前提今天没有被强制（§2.6）：两个依赖包用了相同的模块头时，解析只看得到先登记的那个，另一个包自己内部的声明会与它得到相同的键。列为已知限制（§11）。键只由一个函数 `declKeyOf(modKey, name)` 拼出，将来加 `pkg_id` 改一处。
5. **与 `typeid` 的关系。** [`sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) 第 772–774 行算 `PkgModKey` 时，多段路径取“写法里的前缀”（`<main>::${t.path.slice(0, -1).join(".")}`）。按代码阅读，同一个类型写成 `io.IoError` 和 `std.io.IoError` 会得到不同的 `typeid`。`TypeQueryContext.ownerPkgMod`（第 76 行）是为“按声明归属”留的口，但它的签名只收裸名（`(declName: string) => string | null`），照原样用就是按裸名回查。本设计把它改为收节点：`ownerPkgMod?: (t: TypeName) => string | null`，实现是从 `keyOf(t)` 取模块键，调用点（第 773 行）传 `t`。`<pkg_id>` 部分维持 `type_id.ts` 现有的 `<main>` 占位。`typeid` 的值经 `generateJs` 的 `typeQuery` 进运行期（`run.ts` 第 104 行），影响面见 §8.1。第 4 批给一条先红用例：`typeid<io.IoError>()` 与 `typeid<std.io.IoError>()` 相等。

### 3.2 挂在哪里

- `TypeName`（[`core/ast.ts`](../../../compiler/src/core/ast.ts) 第 152–156 行）加两个可选只读字段：
  - `declKey?: string`：路径指到的类型声明的键。路径在类型之后还有成员段时（模式和构造头里的 `io.IoError.BrokenPipe`），是宿主类型的键。
  - `declSegs?: number`：路径里“模块前缀 + 类型名”占的段数。之后的段是类型成员（变体、关联类型）。
- `NON_CHILD_KEYS`（`core/ast.ts` 第 78 行，现有 `span`、`ty`、`coerce`、`inst`、`iterFn`、`itemTy`、`secondTy`、`binderTy`、`ext`）加 `declKey`、`declSegs`。反射遍历、序列化、结构比较跳过它们，与 `ty` 同等对待。
- resolver 在 Core 节点上写。`check.ts` 第 85–91 行先 `coreOf` 再 `resolveModule`，`coreOf` 按节点记忆（[`core/lower.ts`](../../../compiler/src/core/lower.ts) 第 21–54 行），`gen` 取到的是同一批节点。Surface 的 `TypeName`（`frontend/surface_ast.ts` 第 38–42 行）不加字段。
- **取键只有一个入口** `keyOf(t: TypeName): string`，返回 `t.declKey ?? lastSeg(t)`。没有键的 `TypeName` 只能是内建名、泛型形参、`Self`、检查器哨兵（`<opaque>`、`<ext_opaque>`），它们的末段名本身就是键或作用域名，不会与任何用户声明的键相等（用户键必含 `:`）。这一条靠 §4.4 的覆盖断言守住。

### 3.3 五种写法得到同一个键

以 `library/std/io/mod.jni` 的 `pub error IoError` 为例，键是 `std.io:IoError`：

| 写法 | 怎么得到 |
| :-- | :-- |
| 本地（在 `std.io` 模块自己里面写 `IoError`） | 模块类型作用域：本模块声明 `IoError` → `std.io:IoError` |
| 成员导入 `import std.io.{IoError}` 后写 `IoError` | `paths.members("std.io").get("IoError")` 的 `modPath` + `name` |
| 末段限定 `import std.io` 后写 `io.IoError` | `paths.resolve(["io","IoError"])` 得 `member`，取 `member.modPath` + `member.name` |
| 完整路径 `std.io.IoError` | `paths.resolve(["std","io","IoError"])`，同一个 `ModuleMember` |
| 门面路径 `import std` 后 `std.io.IoError` | `resolve` 经 `std` 的 `pub import std.io` 下钻（`descend`，第 127–137 行），同一个 `ModuleMember` |

`import std.{io}` 后的 `io.IoError` 在 §4.1 补上别名之后与第三行相同。经门面重导出成员（`pub import sub.{T}`）得到的也是源模块的 `ModuleMember`（§2.1），键是 `sub:T`。

### 3.4 未装载模块上的类型

蓝图不可用时拿不到声明，只能按路径给键。

- **规范化：** 首段若是某个整模块导入的末段，先换成那个导入的完整路径，再接上其余各段；成员导入的外部成员用“导入路径 + 成员名”。例：`import geo.shapes` 之后，`shapes.Point` 与 `geo.shapes.Point` 都是 `?geo.shapes.Point`；`import geo.shapes.{Point}` 之后的 `Point` 也是 `?geo.shapes.Point`。
- **判等：** 两侧键相同，是同一个类型，不记 `skip`。任一侧是 `?` 键且两侧键不同，证明不了相同还是不同（外部包的门面可能把同一个声明从两条路径导出），按今天的做法记 `skip("external")` 放行。
- **今天的行为（实测，夹具只 `import geo.shapes`，包未装载）：**

| 写法 | 实得 |
| :-- | :-- |
| `fn f(p: shapes.Point) -> geo.shapes.Point { return p }` | 接受 |
| `shapes.Point` → 成员导入的 `Point` | 接受 |
| `shapes.Point` → `shapes.Circle` | 接受 |
| `shapes.Point` → `i64`、→ 本地 `struct Q` | 接受 |
| `shapes.Point` → 本地同名 `struct Point` | `E0345` |

  按上面的规则，前四行不变。最后一行今天拒绝，是 `typeSame` 末段相同、段数不同造成的，和“本地 `Q`”那行接受不一致。怎么统一见 §10 裁定项 3。

---

## 4. 身份的产生与传递（设计问题 2）

### 4.1 `ModulePaths`

1. **D48 余项。** 构造函数里，成员导入的名字解析出来是模块时也进别名表：

   ```ts
   // addAlias 是新增的小辅助函数：把现有第 57–60 行“取出或新建集合、加入路径、写回 aliases”那三行提出来
   const addAlias = (name: string, modPath: string): void => { … };
   for (const d of imps) {
     if (d.names === null) { addAlias(d.path[d.path.length - 1]!, d.path.join(".")); continue; }
     const r = this.checkImport(d);            // 已有：解析导入路径、给出每个名字的种类
     for (const n of d.names) {
       const m = r.kinds.get(n) === "module" ? this.members(r.modPath!).get(n) : undefined;
       if (m !== undefined) addAlias(n, m.modPath);
     }
   }
   ```

   `checkImport` 要多返回它解析到的 `modPath`（今天是函数内的局部量，第 183–188 行）。别名表的值是路径集合，`import std.{io}` 与 `import std.io` 同时出现时集合里只有一个 `std.io`，不产生歧义。
   - 之后 `paths.resolve(["io", …])`、`paths.ambiguous`、`paths.interpretations` 对两种导入写法没有区别。E34 的独立判定（[`tools/skip_gate.ts`](../../../compiler/tools/skip_gate.ts) 第 64 行）用的是同一个类，随之覆盖。
2. **D57 包信息。** 见 §6.1。
3. **类型键。** 加 `keyOfMember(m: ModuleMember): string`，返回 `declKeyOf(m.modPath, m.name)`。类型位置、值位置、成员导入都从它取键。

### 4.2 resolver：类型位置

`checkTypeName`（第 202–221 行）在现有的报错逻辑之外写键。报错逻辑一条不改（歧义 `E0350`，`missing`、整条是模块、成员不是类型都是 `E0347`）。

模块类型作用域 `typeKeys: Map<string, string>`，在收集顶层声明时建：

| 名字来源 | 键 |
| :-- | :-- |
| 本模块（当前文件与配对蓝图）的 `struct` / `enum` / `error` / `trait` / `type` 声明 | `declKeyOf(本模块键, 名字)` |
| 成员导入，种类是类型（`importKinds`） | `paths.keyOfMember(成员)` |
| 成员导入，蓝图不可用（种类 `external`） | `?<导入路径>.<名字>` |

写键规则（`head` 是首段，按现有的 `lookup(stack, head)` 分）：

| 情形 | `declKey` | `declSegs` |
| :-- | :-- | :-- |
| `head` 是泛型形参（内层作用域登记的 `type`）或 `Self` | 不写 | 不写 |
| `head` 是内建名（`PRELUDE_TYPES`、`TYPE_POSITION_BUILTINS`） | 不写（`keyOf` 取末段，即内建名） | 不写 |
| `head` 在 `typeKeys` 里 | `typeKeys.get(head)` | 1 |
| `head` 是模块，`resolve` 得 `member` 且种类是类型 | `paths.keyOfMember(r.member)` | `path.length - r.rest.length` |
| `head` 是模块，`resolve` 得 `unloaded` | §3.4 的 `?` 键 | `path.length`（外部成员不知道哪一段是类型，整条当类型名） |
| 已经报错的（未声明、`missing`、不是类型、歧义） | 不写 | 不写 |

`declSegs < path.length` 的路径只合法地出现在模式（`PatternVariant.type`）、构造头（`RecordHead.type`）和关联类型投影里。这些位置今天已经由 `variantOf` 等消费，§5.1 改成读 `declKey`。

### 4.3 resolver：值位置

- **模块限定的链**已经有 `modRefs`。`ModuleRef` 不加字段：键由 `paths.keyOfMember(ref.member)` 算，`decl_check` 用同一个函数。
- **首段是类型的链**（`IoError.BrokenPipe`、`Box.new()`；类型可以是本地声明或成员导入）也登记进 `modRefs`：成员是那个类型（`kind: "type"`、`modPath`、`name`、`decl`），`rest` 是之后的段。本地声明的 `modPath` 是本模块键。
- 这样值位置“宿主是哪个类型声明”只有一个来源 `modRefs`，与类型位置的 `declKey` 出自同一个 `ModuleMember`，`decl_check` 不再拿首段裸名去查索引。
- `modRefs` 的名字不再准确（它也收本地类型的链）。实施时改名为 `declRefs`，类型名 `ModuleRef` 改为 `DeclRef`，纯改名，单独一个提交。

### 4.4 所有进索引的模块都要写键

`decl_check` 的索引里有三类来源的声明：当前文件、配对蓝图、外部模块（`check.ts` 第 87 行）。它们的签名、字段类型、`impl` 目标、别名右端里的 `TypeName` 都要有键，而且要按**声明所在模块自己的作用域**解析（§2.4 的 `a.mk()` 一例）。

- **做法：** 把 resolver 里“建模块类型作用域 + 遍历类型位置写键”这一段抽成 `stampTypes(file, blueprints, loaded)`，不报诊断。
  - 当前单元：`resolveModule` 内部调用，遍历范围从 `file.items` 扩到 `[...blueprints, file]` 的类型位置。
  - 其余模块：`check.ts` 在 `checkDeclRules` 之前对 `pkg.modules` 里的每个模块调一次，`loaded` 是包里其余模块。范围取全部已装载模块，不只是入口的导入闭包：效果推导（`inferEffects(pkg)`，`check.ts` 第 112 行）遍历的是 `pkg.modules`（§5.2）。
  - `jenny run`：它不做语义检查（D59），在 `generateJs` 之前对要装进 VM 的每个模块同样调一次（`loadPackage` 它已经做了，`jenny.ts` 第 161 行）。工具那条路在生成前本来就跑过检查。
- **幂等：** 键只取决于声明所在模块（§3.1 第 1 条），同一个 Core 节点被不同单元的检查重复写，写的是同一个值。不需要记“写过没有”的表。
- **覆盖断言：** 写键之后，索引范围内每个 `TypeName` 要么有 `declKey`，要么首段是内建名、泛型形参、`Self`，要么该位置已有 resolver 诊断。不满足时抛内部错误，做法与 `assertTyCoverage`（`check.ts` 第 105 行）相同。它保证 `keyOf` 的回退分支（§3.2）不会落到用户类型上。
- **检查器合成的节点：** §2.3 列的 46 处变量合成里，凡是用户类型的，一律经一个构造函数 `nominalTy(key, name, args, span)` 生成，键从索引项上取（`VariantInfo` 加 `ownerKey`；`host` 改为传键）。内建名的 44 处字面合成不动。
- **改写路径的拷贝：** `{ ...t, path: […] }` 在 `decl_check.ts` 里有 3 处（第 5427、7692、7697 行）。后两处是赋值目标，不是类型。第 5427 行换了路径，要同时换键或清掉键，实施时处理并写进日志。

### 4.5 降级、`ty` 与别名

- **Core 降级：** 键写在 Core 节点上（§3.2），不经过降级。
- **`ty`：** 表达式的 `ty` 是 `TypeExpr`，里面的 `TypeName` 要么来自源码节点（已有键），要么经 `nominalTy` 合成（有键）。替换泛型形参时整节点替换，带着实参自己的键。
- **别名：** `type E = io.IoError` 的右端是源码节点，写键时得到 `std.io:IoError`。别名自己的键是 `<本模块>:E`。`expandAliasWithMap`（第 330 行）与 `expandTypeAlias`（第 1606 行）按键查别名表，返回右端节点，键随节点带出。带形参的别名替换实参时用 `{ ...t, segArgs }` 拷贝，路径不变，键保留。

---

## 5. 消费方（设计问题 3）

### 5.1 检查器

1. **索引改用键。** `buildIndex` 的入参从文件列表改为（文件，模块键）列表，模块键取文件的 `module` 头，没有头取 `<main>`。
   - `structs`、`enums`、`onlyEnums`、`errors`、`traits`、`rawTypeAliases`、`typeAliases`、`typeSets`、`explicitEq`、`customDrops`：键是 `declKey`。内建项（第 504–593 行登记的 `Range`、`Ordering`、`FaultCode`、`SlotPut`、内建错误、内建 trait）键是裸名，不变。
   - `variants`：键是 `<宿主键>.<变体名>`。裸变体名兜底（第 607 行）只收本模块类型作用域里可见的类型（本地声明、成员导入）的变体，不再收所有外部模块的。
   - `methods`、`methodImpls`、`operators`、`impls`、`memberCands`、`opCands`、`constDecls` 的宿主部分：键是宿主的 `declKey`，从 `impl` 的 `forType` / `target` 节点上读（它们在声明模块的作用域里写过键，§4.4）。第 621、706、2711 行现拼的 `TypeName` 要带上 `target` 的键。
   - `fns`、顶层 `constDecls`、`statics` 是值声明，是否同批改键见 §10 裁定项 2。
2. **判等。** `typeSame`（第 5668–5687 行）把 `lastSeg(w) !== lastSeg(a)` 换成 `keyOf(w) !== keyOf(a)`，并去掉“路径段数不等就不同”（第 5680 行 `w.segArgs.length !== a.segArgs.length`），改为只比 `lastTypeArgs`：写法的段数不是类型的一部分。未装载键按 §3.4。`compat`（第 5568 行起）里的 `resolveTypeName` 改为看键的类别（有 `:` 是已声明，`?` 开头是外部）。
3. **变体、关联函数、方法查找。**
   - `variantOf(tn)`：`declSegs < path.length` 时查 `idx.variants.get(tn.declKey + "." + lastSeg(tn))`；单段裸变体名查裸名表。
   - 值位置的 `T.V`、`T.f()`、`m.T.V`：从 `declRefs.get(e)` 取宿主键和成员名（§4.3）。`canonChain` 的 5 个调用点（§2.3）改为直接读它。
   - `resolveNominalHost` 改为返回键：别名展开后取 `keyOf`。
4. **`canonChain`、`hostRewrites` 删除。** 完成后 `grep -c "canonChain\|hostRewrites" compiler/src -r` 为 0。
5. **外部放行的判定改读解析结果。** `probeRef` 里“根是导入的名字就是 `external`”（第 5963、5970、6005 行）与 `unresolvedHost` 第 3952 行的 `importPathSegs.has(root.name)`，是按裸名再判一遍“是不是外部”。D56 之后 resolver 对每条模块限定路径都给出了结论（`unloaded` 或解析到声明），这几处改为：链上有 `declRefs` 记录的不是外部；键是 `?` 的才是外部。两处守卫（第 3947、6131 行）保留，N6 的可达性见 §7.4。
6. **诊断文案。** `showType`（第 5746 行）照旧打印末段名。`E0345` 两侧打印出来相同而键不同时，两侧都改打完整路径（`std.io.IoError` 与 `IoError（本模块）`），不再出现“`IoError` 不能进入 `IoError`”。这只影响今天文案自相矛盾的那些诊断。
7. **`decl_check` 里不再按裸名查类型作用域。** v1 的 `localTypeKey(bareName)` 不要。类型位置读节点的 `declKey`，值位置读 `declRefs`，合成节点经 `nominalTy`。检查器手里只有裸名而没有节点的地方只剩内建名。

### 5.2 `lastSeg` 审计

`decl_check.ts` 共 155 行含 `lastSeg`，v1 的分类清单经脚本核对：四类行号互不重复，合计正好 155 行，全部是含 `lastSeg` 的行。v1 表头的行数写错，这里更正。验收线抽查 18 处属实；逐行的归类在实施时再核一遍，结果写任务日志。

| 类 | 行数 | 行号 | 改法 |
| :-- | --: | :-- | :-- |
| A 判类型相等、模式匹配 | 21 | `919`、`1010`、`1122`、`3604`、`4296`、`4664`、`5098`、`5237`、`5568`、`5569`、`5669`、`5670`、`5738`、`5739`、`6300`、`6310`、`6312`、`6801`、`7071`、`7756`、`8058` | 改 `keyOf` |
| B 建索引、查索引 | 69 | `673`、`745`、`1615`、`1812`、`2156`、`2199`、`2390`、`2484`、`2485`、`2486`、`2666`、`2770`、`2771`、`2881`、`3054`、`3055`、`3178`、`3190`、`3650`、`3790`、`3801`、`3907`、`3965`、`3970`、`4038`、`4203`、`4543`、`4561`、`4592`、`4719`、`4769`、`4797`、`4915`、`4929`、`4943`、`4973`、`5021`、`5087`、`5166`、`5229`、`5236`、`5806`、`5819`、`5826`、`5977`、`6301`、`6311`、`6475`、`6476`、`6692`、`6783`、`6961`、`6962`、`7058`、`7062`、`7063`、`7196`、`7312`、`7705`、`7743`、`8198`、`8221`、`8226`、`8305`、`8699`、`8700`、`8764`、`8774`、`8812` | 改 `keyOf`；变体查找按 §5.1 第 3 条 |
| C 判内建名、泛型形参、哨兵 | 52 | `2108`、`2109`、`2998`、`3062`、`3649`、`3996`、`4015`、`4018`、`4256`、`4276`、`4293`、`4326`、`4734`、`4736`、`4984`、`5415`、`5417`、`5423`、`5468`、`5744`、`5936`、`6154`、`6197`、`6282`、`6359`、`6434`、`6451`、`6477`、`6534`、`6543`、`6744`、`6800`、`6950`、`7015`、`7458`、`7599`、`7688`、`7703`、`7790`、`7925`、`7945`、`7951`、`8137`、`8193`、`8208`、`8209`、`8210`、`8211`、`8355`、`8356`、`8766`、`8768` | 改 `keyOf`。内建名、形参名的键就是名字本身，判断结果不变；用户类型的键含 `:`，不会被误当成内建或形参 |
| D 只用于诊断文案，或 `lastSeg` 自身 | 13 | `1291`（定义）、`1307`、`2999`、`4985`、`5009`、`5089`、`5171`、`5752`、`5761`、`6803`、`7689`、`8140`、`8833` | 保留。不参与任何判定 |

其余三个文件：

| 文件 | 行数 | 分组与改法 |
| :-- | --: | :-- |
| [`verify/predicates.ts`](../../../compiler/src/verify/predicates.ts) | 12 | 第 142 行是定义。其余 11 行（`219`、`254`、`306`、`340`、`373`、`407`、`439`、`472`、`508`、`549`、`600`）用名字查 `ix.struct` / `ix.enum` / `ix.typeAlias` 或比内建集合。改 `keyOf`，`decl_check` 构造谓词索引（`baseIndex(idx)`，第 1482 行）时按键提供。内建集合的比较结果不变 |
| [`verify/effect_inferencer.ts`](../../../compiler/src/verify/effect_inferencer.ts) | 20 | **全部改按键**，见表后说明 |
| [`backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) | 31 | 见 §5.3 |

**`effect_inferencer.ts` 的说明**（v2 写“保留裸名，只会多算”，不成立，改掉）：

- 它遍历 `pkg.modules` 的全部声明，建了两类表：
  - `methodsByType`、`traitImplMethods` 用 `pushMap` 收同名的全部候选（第 318–323 行），是并集；
  - `traitDecls`（第 198、344 行）、`structFields`（第 199、209–214 行）、`structTypeParams`（第 200、209 行）、`typeAliases`（第 203 行）按裸名 `set`，同名的后者覆盖前者（`structFields` 是把两个结构体的字段并进一张表，同名字段被覆盖）。
- 后一类表取错声明时，接收者类型推错，候选 `impl` 会漏，效果少算，`E0204` 漏报。这是健全性方向的问题。
- **改法：** 这四张表与两张并集表的类型部分都改为 `declKey`；20 处 `lastSeg` 改 `keyOf`（第 1175 行按约束名取 trait 默认方法同改）。并集表改键后，同名异源的方法不再互相并入，顺带去掉多报。键来自 §4.4 的写键（范围已扩到 `pkg.modules`）。
- **先红：** 第 4 批构造一个包：两个模块各有同名 `struct`，同名字段类型不同，一个字段类型的方法带 `IO` 效果、另一个没有，调用方经该字段调方法；期望报 `E0204`。今天是否漏报没有实测；构造不出漏报就把试过的单元写进日志，由验收线判。

### 5.3 生成与运行期（评审 R-M5）

选评审给的第 1 条路：**运行期类型名带身份**，不走“逐处证明不会混”。理由：core/04 §2.1 规定 `AnyError` 上按类型判别（`if e is IoError`），合法程序里可以同时有本地 `IoError` 和 `io.IoError`，擦除后只能靠运行期的类型名区分；`jrt` 第 3761 行比的正是这个名字。

1. **运行期标签只由键决定。** 一次 `generateJs` 开始时先收集“这次生成里出现的全部用户类型键”：全部输入里声明的类型，加上输入里任何 `TypeName` 与 `declRefs` 引用到的键（含不在输入里的外部类型、`?` 键）。然后：
   - 一个声明名在这个集合里只对应一个键，且不是内建名：标签取声明名；
   - 否则：标签取完整的键（`case.a:Msg`、`std.io:IoError`）。
   - 标签是键的函数，不看“哪个是本单元”。同一次生成里，同一个声明不管从哪个模块引用，标签相同；不同声明的标签不同（声明名相同的都落到完整键，完整键互不相同；内建名不能被重声明，§3.1 第 3 条）。
   - 只有一个模块、类型名不重复的程序（现有语料的情形），标签与今天逐字相同。外部类型不与别的类型同名时（探针 `f4b` 的 `IoError`）也与今天相同，比 v2 的规则差异更小。
2. **`gen.ts` 的改法**（31 行分三组）：
   - **与类型无关，不动（4 行）：** `184`（定义）、`1797`、`1798`、`1807`（赋值目标的下标段，局部变量恰好叫 `lastSeg`）。
   - **导入名（1 行）：** `399`，收集 `importAliases`。补上成员导入的子模块名（D48 余项），其余不变。
   - **查表或发射类型名（26 行）：** `88`、`191`、`194`、`558`、`566`、`577`、`594`、`643`、`1098`、`1241`、`1297`、`1319`、`1339`、`1572`、`1660`、`1693`、`2074`、`2337`、`2437`、`2783`、`2864`、`2904`、`3007`、`3251`、`3326`、`3338`。规则两条：
     - `this.structs`、`this.variants`、`this.traits`、`this.typeAliases` 以及方法、运算符的宿主部分**按键建表、按 `keyOf(节点)` 查**。每个输入的模块键取它的 `module` 头（无头取 `<main>`）。不在输入里的类型查不到，走今天“表里没有”的分支。
     - 发射进运行期的类型名（`rt.enumv` 的宿主、`rt.rec` 的名字、模式的 `t`、`err(X)` 断言的期望名、`rt.dynCast` 的目标、`dictOfType` 的 `dyn` 名，以及向 `jrt` 登记类型、方法、变体表时用的名字）一律用上面的标签。
   - **生成依赖写键。** 输入必须是写过键的 Core（§4.4 末条保证 `jenny run` 与工具两条路都写过）。生成时遇到没有键的用户类型名，按现有的 `Unsupported` 处理（单元记为不可执行），不退回按裸名猜。
   - **函数。** `this.fns` 也是按裸名、多模块时后者覆盖前者（R2-M1 的 `mk`、`get`）。它与检查器里函数混表是同一件事：裁定项 2 并入时，`this.fns` 同批改为按“模块键 + 函数名”，调用点从 `declRefs` 取；不并入时登记台账，本任务不动。
3. **`jrt.ts` 不改。** 它把 `t` 当不透明字符串用；对内建类型的字面比较（`"Ordering"`、`"Range"`、`"[]"`）不受影响。只有同名异源的类型在违例文案里会显示成完整键。
4. **`jrt` 的类型健全性判定能不能识别同名异源：不能，D56 之后也不能。** `TypeConfusion` 只在标量边界定型（§2.5），没有名义类型的边界检查；加这个检查要改 `jrt.ts`，属 D52。所以 fuzz 的“健全性缺陷（类型）”仍然抓不到 `f1` 这一类，同名异源只能靠 §7.2 的反例语料守。这一点请验收线登记为已知限制。
5. **带 `std` 依赖的语料单元不执行**（如 `E0347-N11` 的 `// exec: skip 带 std 依赖的包单元，驱动不装载`）。因此 §7 里涉及 `std` 的格只有静态期望。运行期由 §7.5 的三个可执行单元覆盖，其中多模块的一个要经 `jenny run` 那条装载路径执行。

### 5.4 四个文件之外

按末段取类型名的文件不止交接列的四个。`grep -c 'path\[[^]]*length - 1\]\|lastSeg('` 的结果：

| 文件 | 次数 | 处理 |
| :-- | --: | :-- |
| `module/package.ts` | 3 | 孤儿规则按裸名找属主，已实测误报（§2.4）。见 §10 裁定项 2 |
| `sema/type_id.ts` | 4 | `typeid` 的模块键随写法变（§3.1 第 5 条）。本任务把 `ownerPkgMod` 改为收节点后修 |
| `verify/borrow_cfg/build.ts` | 8 | 实施时逐处审计，分类写日志；与类型身份有关的改 `keyOf` |
| `verify/borrow_cfg/types.ts` | 4 | 同上 |
| `verify/ownership_checker.ts` | 4 | 同上 |
| `verify/type_wellformed.ts` | 2 | 同上 |
| `verify/ty_coverage.ts`、`verify/syntax_checker.ts`、`backend/js/run.ts` | 各 1 | 同上 |

另外 `check.ts` 第 99–105 行给 `assertTyCoverage` 的 `typeNames` 是裸名集合，只用于覆盖断言的豁免判断，保留。

---

## 6. 可见性（D57）与码（D58）（设计问题 4、5）

### 6.1 D57

依据：surface/02 §1（无修饰符是模块内私有，`pkg` 是包内跨模块，`pub` 公开）、§4.3（同包判定比较 `pkg_id`）。

1. **`ModulePaths` 拿到包信息。** 构造函数的 `loaded` 从 `ModuleFile[]` 改为 `{ file, pkg }[]`，另加当前单元的 `pkg`。`pkg` 取 `LoadedModule.pkgDir`（`packageOf`）。调用方两处：`check.ts` 第 90–91 行、`skip_gate.ts` 第 61–64 行，都已经有 `LoadedPackage`。没有包（单文件）时 `pkg` 为空，所有模块算不同包。
2. **`members` 的过滤。** 第 107 行的条件 `vis === "pub" || vis === "pkg"` 改为：`pub` 可见；`pkg` 仅当该模块的 `pkg` 与当前单元相同；无修饰符不可见。`pub import` 重导出的成员沿用源模块成员的可见性判定。
3. **限定引用处的码。** `a.inner()`（跨包 `pkg`）经 `descend` 得 `missing`，报 `E0347`，文案是现有的“模块 `lib.a` 没有可见成员 `inner`”。依据是 §7 第 7 条第 2 款“引用处与成员导入名走同一个解析”，查不到报 `E0347`；附录 A 的 `E0504` 写的是“导入未导出的内部模块或私有 / `pkg` 成员”，说的是导入。是否改成 `E0504` 见 §10 裁定项 1。
4. **导入处不能多报。** 今天 `import lib.x.{secret}`（跨包 `pkg`）只报 `E0504`（探针 `g1`）。`members` 收紧后，`checkImport`（第 193–197 行）会再报一条 `E0347`。做法：`checkImport` 查成员时区分“不存在”与“存在但不可见”，后者不由它报，仍由 `checkModuleGraph` 报 `E0504`。为此 `ModulePaths` 内部保留一份不过滤可见性的成员表，只给 `checkImport` 用。
   - 私有成员的成员导入今天报两条（`E0347` 加 `E0504`，§2.6）。本任务不动它，是否统一成一条见 §10 裁定项 4。
5. **字段与方法的可见性不在本任务里。** 实测跨包读私有字段（`s.fd`，`std.net.TcpStream` 的 `fd` 没有修饰符）和跨包构造（`net.TcpStream { fd: 1 }`）今天都接受。交接的 D57 只管 `ModulePaths.members`。v1 提出的“字段 / 方法报 `E0504`”没有条文依据，删去；现象列入 §10 裁定项 5。

### 6.2 D58

依据：surface/02 §7 第 7 条第 2 款（“函数当类型用、类型当值用都报 `E0347`”；“函数没有成员”报 `E0339`）。

| 写法 | 探针 | 今天 | 判定位置 |
| :-- | :-- | :-- | :-- |
| 模块限定的类型当值：`val x: i64 = io.IoError` | `h5` | `E0348` | `resolver.ts` 的 `classify`，`r.kind === "member"` 分支（第 315–325 行）：成员是类型且 `rest` 为空时报 `E0347`（“`io.IoError` 是类型，不是值”） |
| 同上，无标注：`val x = io.IoError` | `f2` | `E0311` | 同上；另见下面的 `E0311` 抑制 |
| 裸类型名当值：成员导入后 `val e = IoError` | `f6` | `E0311` | `resolver.ts` 的 `walkExpr` `IdentExpr` 分支（第 342–349 行）：名字的种类是类型时报 `E0347`。现有的“模块名不是值”在同一处 |
| 函数再取成员：成员导入后 `println.x("a")` | `f5` | `E0348` | `decl_check.ts` 的 `checkMethodOrAssocCall`（第 3698 行）与 `checkFieldAccess`（第 3850 行）：接收者类型是 `TypeFn` 时报 `E0339`。模块限定的写法（`std.io.println.nope`）已在 `classify` 第 317 行报 `E0339` |

- **`E0311` 抑制：** `decl_check.ts` 第 7660 行的条件加 `!errReportedAt(s.value.span)`（`errReportedAt` 在第 6107 行）。初值已经报了名字错误时不再报“结果类型不可见”。
- **裸类型名当值的合法位置要先查清。** 值位置上合法的裸类型名都不是独立的 `IdentExpr`：`T.V`、`T.f()` 是 `FieldExpr` 的首段（`handled`），构造 `T { … }` 是 `ConstructExpr`，`typeid<T>()` 是 `TypeQueryExpr`。实施第 1 步先红时用 `zero_diff` 看新增的 `E0347`，出现库、基准、seed_10 里的合法程序被拒就停下（交接停止条件 3）。
- `h5` 今天走到的是 N6 的守卫（去掉守卫后 `h5` 变成接受，§7.4）。D58 之后它在 resolver 就报了。

---

## 7. 验收矩阵（设计问题 6）

**落点：** 全部进规范语料 `compiler/tests/spec_corpus/<码>/<ID>/`。语料单元是目录，可以带 `Tapestry.toml` 和依赖包子目录（现有先例：`E0504/E0504-N1/lib`、`E0347/E0347-N11`）。由 `regress` 的语料项执行，不另建工具。下面的 ID 是建议，实施时按语料现有编号接续。

**夹具包 `lib`**（依赖包，矩阵共用）：

```jenny
// lib/mod.jni（实际文件是 Markdown，下面几行放在 jenny_decl 围栏里）
module lib

pub import lib.a
pub import lib.b
```

```jenny
// lib/a.jn
module lib.a

pub error Msg { X, Y }
pub struct Box { pub v: i64 }
impl Box {
  pub fn make(v: i64) -> Box { return Box { v: v } }
}
fn hidden() -> i64 { return 1 }
pkg fn inner() -> i64 { return 2 }
pub fn open() -> i64 { return 3 }
pub fn mk() -> Msg { return Msg.X }
```

```jenny
// lib/b.jn
module lib.b

pub error Msg { X, Y }
pub fn take(m: Msg) -> i64 { return 1 }
```

`lib/Tapestry.toml` 的 `[modules]` 把 `a`、`b` 标 `vis = "pub"`。`a.jn`、`b.jn` 的内容已实测能通过检查（§2.4、§2.6 用的就是它们，当时没有 `mod.jni`、`Box.make` 和 `Y`，实施时补上后先单独跑一遍）。

### 7.1 正例：5 种写法 × 7 种位置，35 格

被引用的声明是 `lib.a` 的 `Msg`（构造头一列用 `Box`）。五种写法：

| 代号 | 导入 | 写法 |
| :-- | :-- | :-- |
| W1 本地 | 无（单元自己声明 `error Msg { X, Y }`、`struct Box`） | `Msg` |
| W2 成员导入 | `import lib.a.{Msg, Box}` | `Msg` |
| W3 末段限定 | `import lib.a` | `a.Msg` |
| W4 完整路径 | `import lib.a` | `lib.a.Msg` |
| W5 门面路径 | `import lib` | `lib.a.Msg` |

七种位置，每格是一个语料单元，期望都是接受（零诊断）。W2～W5 的格里，值的来源固定用另一种写法或外部签名，这样每格都在检验“两种写法是同一个类型”；W1 的格两侧都是本地声明，作对照。

| 位置 | 单元的样子（`T` 换成该列的写法） | 值的来源 |
| :-- | :-- | :-- |
| P1 标注 | `fn f() -> i64 { val x: T = S.X; return 1 }` | `S` 是另一种写法的变体 |
| P2 形参与返回 | `fn id(x: T) -> T { return x }`，再 `fn g() -> T { return id(a.mk()) }` | 外部签名 `mk() -> Msg` |
| P3 值位置的变体 | `fn f() -> S { return T.X }` | 返回类型用另一种写法 |
| P4 模式里的变体 | `match e { T.X -> 1 … }`（`e: S`，臂分行写，带 `_ -> 0`），另一份用 `if e is T.X { … }` | 被匹配值的类型用另一种写法 |
| P5 关联函数调用 | `fn f() -> SBox { return TBox.make(1) }` | 返回类型用另一种写法 |
| P6 构造头 | `fn f() -> SBox { return TBox { v: 1 } }` | 同上 |
| P7 泛型实参与可空 | `fn f(own v: Vec<T>) -> Vec<S> { return v }`、`fn g(e: T?) -> S? { return e }` | 两侧写法不同 |

- “另一种写法”的取法固定：W2 配 W3，W3 配 W4，W4 配 W3，W5 配 W5 加外部签名（`import lib` 之后只有门面路径可用）。W3、W4 两列因此互为对方的来源。
- 另加 2 格别名：`type E = a.Msg` 之后 `fn f(x: E) -> lib.a.Msg { return x }`，以及 `E.X` 进 `a.Msg` 位置。
- 另加 2 格 `std`：探针 `f3`、`f7` 的写法原样进语料（`std.io.IoError`，覆盖真实标准库的门面）。
- 依据：surface/02 §7 第 4 条（逐段解析，模块 → 模块成员，类型 → 类型成员）、第 7 条第 2 款（引用处与成员导入名走同一个解析）；core/01 §1.4（值的类型与位置兼容）。
- **W1 一列的单元不带 `lib` 依赖。** 实测：带着 `lib` 依赖时，本地 `impl Box` 会被孤儿规则按裸名误报 `E0513`（§2.4、§10 裁定项 2）；不带依赖时 7 个位置写在一个单元里全部接受。
- 正例合计 35 + 4 = 39 格。今天的红绿抽测了 13 格（单元写法见任务日志 §5）：

  | 格 | 今天 |
  | :-- | :-- |
  | W1 × P1～P7（一个单元） | 接受 |
  | W2 × P1（`val x: Msg = a.Msg.X`） | 接受 |
  | W3 × P1（`val x: a.Msg = lib.a.Msg.X`） | `E0345` |
  | W3 × P3 | `E0345` |
  | W3 × P4（`match`） | 接受 |
  | W3 × P5、W3 × P6 | `E0345`（“`Box` 不能进入 `Box`”） |
  | W3 × P7（`Vec<…>` 与 `…?` 两个函数） | 各一条 `E0345` |
  | W5 × P2 | `E0345` |
  | W5 × P6 | 接受 |
  | 别名 2 格 | 各一条 `E0345` |
  | `f3`、`f7` | `E0345` |

  其余各格在实施第 1 步跑出来记进日志。

### 7.2 反例：不同声明的同名类型，10 格

期望都是 `E0345`（core/01 §1.4）。

| ID | 单元 | 今天 |
| :-- | :-- | :-- |
| X1 | 探针 `f1`：本地 `error IoError { BrokenPipe }`，`fn f() -> IoError { return io.IoError.BrokenPipe }` | 接受（实测） |
| X2 | 探针 `f1b`：反方向 | `E0345`（实测） |
| X3 | `import lib.a`、`import lib.b`，`fn f(x: a.Msg) -> b.Msg { return x }` | 接受（实测） |
| X4 | 同上，`fn f() -> i64 { return b.take(a.mk()) }` | 接受（实测） |
| X5 | 同上，`fn f() -> i64 { return b.take(a.Msg.X) }` | 接受（实测） |
| X6 | 错误通道：`fn g() -> i64 ! a.Msg { raise a.Msg.X }`，`fn f() -> i64 ! b.Msg { return g()? }` | 接受（实测） |
| X7 | 泛型实参：`fn f(own v: Vec<a.Msg>) -> Vec<b.Msg> { return v }` | 接受（实测） |
| X8 | 别名：`type AM = a.Msg`，`fn f(x: AM) -> b.Msg { return x }` | 接受（实测） |
| X9 | 模式：`fn f(e: a.Msg) -> i64 { return match e { b.Msg.X -> 1 … } }`（臂分行写） | 接受（实测） |
| X10 | 本地 `struct TcpStream { fd: i64 }` 加 `import std.net`，`fn f(s: net.TcpStream) -> TcpStream { return s }` | `E0345`，文案“`TcpStream` 不能进入 `TcpStream`”，另有一条误报的 `E0513`（实测） |

- X9 的码：模式的类型与被匹配值的类型不同。期望拒绝；具体是 `E0345` 还是模式专用的码，实施时按现有“模式与被匹配类型不符”的判定给出并写日志，没有现成判定就停下问。
- X10 的 `E0513` 是否消失取决于 §10 裁定项 2；`E0345` 的文案按 §5.1 第 6 条应带完整路径。
- X1 的对照正例（本地同名存在时，`io.IoError.BrokenPipe` 进 `io.IoError` 位置，探针 `f1c`）算在 §7.3。

### 7.3 两批探针对照

期望列逐字取自两份 README，“今天”列是本次在 `b41d9e1` 上重跑的结果（与 README 的 `af95c9e` 列一致）。

**第二批（27 个）：**

| ID | README 期望 | 今天 | 靠哪一节转绿 |
| :-- | :-- | :-- | :-- |
| `f3` | 接受 | `E0345` | §5.1 判等 |
| `f7` | 接受 | `E0345` | §5.1 |
| `h1` | 接受 | `E0345` | §5.1 |
| `h6` | 接受 | `E0311` + `E0345` | §5.1；`val x = io.IoError.BrokenPipe` 按名义初值不报 `E0311`（`isNominal`，第 5308 行，改读 `declRefs`） |
| `f1c` | 接受 | `E0345` | §5.1 |
| `f1` | 拒绝 | 接受 | §5.1 |
| `f1b` | 拒绝 | `E0345` | 已符合 |
| `h2` | 接受 | 接受 | 已符合 |
| `h3` | `E0339` | `E0339` | 已符合 |
| `f4` / `f4b` / `h4` | `E0339` / 接受 / 接受 | 同期望 | 已符合 |
| `f11` | 接受，且没有 `external` 放行 | 接受（`external` 记录见 README，本次没有重测 `skip`） | §4.1 |
| `f11b` | `E0347` | 接受 | §4.1 |
| `h8` | `E0347` | 接受 | §4.1 |
| `f16` | `E0347` | `E0347` | 已符合 |
| `h5` | `E0347` | `E0348` | §6.2 |
| `f2`、`f6` | `E0347` | `E0311` | §6.2 |
| `f5` | `E0339` | `E0348` | §6.2 |
| `g1` | `E0504` | `E0504` | 已符合；§6.1 第 4 条保证不多报 |
| `g2` | 拒绝 | 接受 | §6.1，码 `E0347` |
| `g3` | 接受 | 接受 | 已符合 |
| `f15` | `E0347` | `E0347` | 已符合 |
| `f17`、`f18`、`h7` | 接受 | 接受 | 已符合 |

**第一批（20 个，`e1`～`e18`，含 `e16b`、`e16c`）：** 今天全部符合 README 的期望列（验收报告 §11.1，本次重跑一致），本设计不改变它们的期望。其中 `e3`、`e4`、`e16`、`e16b`、`e16c` 今天靠 `canonChain` 得到结果，删除后由 §5.1 第 3 条的按键查找承接，实施时重点看这 5 个。

### 7.4 变异 N6、N10（按验收报告 §11.2 的定义）

**N6：去掉 `decl_check` 里两处 `pr0 === "external" && onResolvedModule(…) ? null : pr0`（第 3947、6131 行）。**

- **今天有没有程序走到守卫：有。** 在 `b41d9e1` 的导出副本上单独做这个变异，重跑两批探针，只有 `h5` 变了（`E0348` → 接受）。另外实测两个不在探针里的单元同样由拒绝变成接受：

  | 单元 | 基线 | N6 变异 |
  | :-- | :-- | :-- |
  | `import std.io`，`fn f() -> i64 { return io.println("x").nope }` | `E0348` | 接受 |
  | `import std.net`，`fn f() -> i64 { val x: i64 = net.connect_timeout("a", 1).fd catch { return 0 }; return x }` | `E0348` | 接受 |

- **D56 之后还走不走得到：走得到。** `h5` 会被 D58 提前在 resolver 报掉，但上表第一行不受 D56、D58 影响：已装载模块上的调用结果再取成员，检查器今天推不出类型，`probeRef` 按根名判成 `external`，靠守卫改回来。第二行还牵涉可失败结果上取成员和跨包私有字段（裁定项 5），不用它做用例。
- **用例与杀法：** 上表第一行进语料，`Tapestry.toml` 的 `allow_effects` 放开 `IO`（不放开会多一条 `E0204`）。
  - **期望码按规范写 `E0339`。** `println` 的签名是 `pub fn println(s: str)`，返回类型已知，在它的结果上取不存在的成员是“已知类型上访问不存在的成员”。今天实得 `E0348`，按语料现有的能力缺口机制（gap）登记，不把 `E0348` 写成期望。
  - **杀 N6 靠 E34，不靠码。** E34 的独立判定是“被接受的单元里，根在已装载模块上的 `external` 放行为 0”。单独做 N6 时这个单元变成接受并带一条这样的放行，E34 变红。实施方在批 1 里确认这个单元在 E34 的输入集里（不在就加进去），并实际做一次 N6 看到 E34 变红，结果写日志。
- **§5.1 第 5 条做完之后**，“是不是外部”直接来自解析结果，守卫理论上变成冗余。到时候实施方再做一次 N6：如果 E34 不再变红，说明守卫已不可达，在日志里写明，建议删除守卫或改成断言，由验收线判。设计阶段不预先下这个结论。

**N10：`ModulePaths.members` 的可见性过滤失效，私有成员也算可见。**

- 需要带私有成员的依赖包，`std` 里没有。用夹具 `lib.a` 的 `fn hidden`。
- **用例：** `import lib.a`，`fn go() -> i64 { return a.hidden() }`，期望 `E0347`（今天实测就是 `E0347`，文案“模块 `lib.a` 没有可见成员 `hidden`”）。建议 ID `E0347-N*`。
- 把第 107 行的过滤改成恒真，这条变成接受，语料变红。今天语料里没有它，所以 N10 存活。
- D57 再加一条 `pkg` 的：`a.inner()` 期望 `E0347`（今天接受）。它杀的是“`pkg` 不分包”这个变异，与 N10 分开记。

### 7.5 其余格

| 组 | 单元 | 期望 | 依据 |
| :-- | :-- | :-- | :-- |
| D48 余项 | 探针 `f11`、`f11b`、`h8` 的写法进语料 | 接受 / `E0347` / `E0347` | §7 第 7 条 |
| D48 余项 | `import std.{io}` 加 `import std.io` 同时出现，`io.println("x")`（今天实测接受） | 接受，不报 `E0350` | §7 第 3 条（同一路径重复导入不算冲突） |
| D57 | 探针 `g2` 的写法；`a.inner()`；同包内另一个模块引用 `pkg` 成员的正例（要一个两模块的本包夹具） | `E0347` / `E0347` / 接受 | surface/02 §1 |
| D57 | 探针 `g1` | 只有 `E0504` | §6.1 第 4 条 |
| D58 | 探针 `h5`、`f2`、`f6`、`f5` 的写法；本地函数 `fn g() { }` 后 `g.x()`（今天实测 `E0348`） | `E0347` ×3 / `E0339` ×2 | §7 第 7 条 |
| 未装载 | `import geo.shapes`，`fn f(p: shapes.Point) -> geo.shapes.Point { return p }` | 接受，且没有 `skip` 记录（键相同） | §3.4 |
| 运行期 | 单元自己声明 `error Msg { X, Y }`，`raise Msg.X` 进 `! AnyError`，`catch e` 里 `if e is Msg.X`，`mode: run`（今天实测 `run` 通过） | `jrt` 通过 | 对照：标签对本地类型不变 |
| 运行期 | 蓝图断言 `=> err(Msg)`，本地 `Msg`，`mode: run` | `jrt` 通过 | 同上 |
| 运行期（多模块） | 验收线 R2-M1 的夹具：同包 `case.a` 有 `pub struct Msg { pub v: i64 }`，`case.b` 有 `pub struct Msg { pub w: i64, pub v: i64 }`，入口两个都用；经 `jenny run` 的装载路径执行 | 检查接受；运行不混（`a.mk()` 造出的是 `case.a:Msg`，不报“缺字段 w”） | §5.3 第 1、2 条。今天检查误拒、运行混淆（验收线实测）。函数同名的部分取决于裁定项 2 |

合计：正例 39、反例 10、N6 1、N10 1、其余 15，共 66 格左右，实施时以实际落地数为准并写进日志。

---

## 8. 影响面与指标（设计问题 7、8）

### 8.1 哪些诊断会变

| 范围 | 预期 | 原因 |
| :-- | :-- | :-- |
| 只用本地类型和内建类型的单元（规范语料的绝大多数、35 号、seed_10、基准） | 零差异 | 本地键与内建键一一对应今天的裸名；发射结果逐字相同（§5.3） |
| `library/std` | 零差异 | 各模块只用自己的类型和内建类型；`std` 内部同包，`pkg` 仍可见 |
| 用模块限定类型的语料（D48 加的 16 条里的一部分） | 误拒的转为接受；`E0345` 文案两侧同名的改为带路径 | §5.1 |
| 值位置裸类型名 | 可能新增 `E0347` | §6.2，先红时查清 |
| 断言了 `E0311` / `E0348` 而按条文应为 `E0347` / `E0339` 的语料 | 码变化 | §6.2；逐条列进日志 |
| `typeid<T>()` 的值，`T` 用多段路径写 | 值变化（改为不随写法变），经 `typeQuery` 进运行期 | §3.1 第 5 条。只影响用多段路径写类型实参的 `typeid`；语料里有没有这样的单元，批 4 先查 |
| `jenny run` 多模块、有同名类型的程序 | 运行结果变化（不再混） | §5.3 |
| 效果推导 | 同名异源类型的方法效果不再互相并入；可能少报原来多报的 `E0204`，也可能新报原来漏掉的 | §5.2 |
| 引用外部模块里未在本模块可见作用域的裸变体名 | 可能由接受变为拒绝 | §5.1 第 1 条收紧裸变体兜底。实测 `match m { X -> 1 }`（`m: a.Msg`）今天接受；它由被匹配值的类型定变体，收紧后应仍接受，实施时确认 |

`zero_diff --base b41d9e1` 的每条差异按上表归类；归不进去的停下。

### 8.2 补丁指标

基线（`b41d9e1`，`python3 docs/tests/patch_census.py compiler`，本次实测）：S 47、F 21、T 6、R 263、W 99、K 34、G 9，与验收报告 §11.1 相同。

指标含义按[实施 SOP](../../rules/implementation_sop.md) §4.1 与脚本头注：S 按语法形状分派的行，F 这些分派散落的函数数，T 以 AST 节点为键的旁注表，R 轮次标记注释，W 对表达式种类做 `switch` 的遍历入口，K 类上的可变成员字段，G 读语法糖标记的行。

| 项 | 预计 | 理由 |
| :-- | :-- | :-- |
| S、F | 不变 | 不新增按 `IfExpr` / `MatchExpr` 等形状的分派 |
| T | 不变（脚本口径） | 新增的 `declKey` / `declSegs` 是节点字段，不是表；`typeKeys` 以字符串为键。`declRefs`、`hostRewrites` 都是以节点为键的表，只是值类型写成 `object`，脚本的正则不计，所以数字不动；性质上的交代见下 |
| K | 不变 | 不加类成员字段。`ModulePaths` 多存包信息是 `readonly`，且 `module_paths.ts` 不在脚本的文件清单里 |
| W | 不变或减少 | `stampTypes` 复用 resolver 现有的类型遍历（`walkType`），不新增 `switch (x.kind)` 入口 |
| R | 不增 | 新代码的注释不写轮次标记 |

脚本看不到、但性质上要交代的三样：

- **`TypeName.declKey` / `declSegs`：** 节点上的派生属性，与 `ty` 同类。它不是补丁：它是类型身份的唯一载体，替掉了 155 处按裸名的隐式约定。
- **`typeKeys`：** resolver 内的模块类型作用域，生命周期在一次 `stampTypes` 内，不外传。
- **`declRefs`（现名 `modRefs`）：** 本质上是以 AST 节点为键的旁注表（`Map<object, …>`），脚本因为键类型写的是 `object` 没有计入。本任务没有新增表，但把它的收录范围从“模块限定的链”扩到“首段是类型的链”。理由：值位置的宿主声明需要一个载体，放在已有的这张表里，比另开一张表或在表达式节点上再加字段少一个机制；同时删掉 `hostRewrites` 这张同类的表。净效果是同类旁注表 2 张变 1 张，那 1 张变大。
- **包信息：** `ModulePaths` 的构造参数，数据来自 `LoadedPackage`，没有第二份来源。

目标值都待实施后实测。

---

## 9. 分步与回退（设计问题 9）

每批先写用例跑红，再实现，`regress` 全绿后单独提交。任何一批出问题可以只回退那一批。

| 批 | 内容 | 先红 | 改动文件 |
| :-: | :-- | :-- | :-- |
| 1 | D48 余项、D57、D58，N6 / N10 用例 | §7.4 两条、§7.5 的 D48 / D57 / D58 各格。N6、N10 两条今天就是绿的，它们的“红”是做变异后变红，批内单独做一次变异确认 | `module_paths.ts`、`resolver.ts`、`check.ts`、`skip_gate.ts`、`decl_check.ts`（`E0311` 条件、`TypeFn` 分支） |
| 2 | 写键：`TypeName.declKey` / `declSegs`、`stampTypes`、首段是类型的链进 `declRefs`、覆盖断言 | 断言本身：先加断言跑红（外部模块和蓝图的节点没有键），再实现到全绿。这一批不改任何判定，诊断零差异 | `core/ast.ts`、`resolver.ts`、`check.ts` |
| 3 | 改名 `modRefs` → `declRefs`、`ModuleRef` → `DeclRef` | 无（纯改名，诊断零差异） | `module_paths.ts`、`resolver.ts`、`decl_check.ts`、`check.ts` |
| 4 | 检查器改用键：索引、`typeSame` / `compat`、变体与关联查找、`probeRef` 的外部判定、文案；删 `canonChain`、`hostRewrites`；`predicates.ts`、`effect_inferencer.ts`、`type_id.ts` 的 `ownerPkgMod` | §7.1 的 39 格、§7.2 的 10 格、第二批探针 D56 组、`typeid` 一条、效果推导一条（§5.2） | `decl_check.ts`、`predicates.ts`、`effect_inferencer.ts`、`type_id.ts` |
| 5 | 生成：按键建表、标签由键决定；`jenny run` 生成前写键 | §7.5 多模块那一格先红（今天运行期混淆）；两条单模块运行期格是对照；`zero_diff` 的 `run` 结果零差异是这一批的门 | `gen.ts`、`jenny.ts` |
| 6 | 四个文件之外的审计（§5.4）、N1～N10 变异复核、日志与汇总 | — | 视审计结果 |

第 4 批是主体，`decl_check.ts` 里约 140 处 `lastSeg` 一次切换。不能再拆的原因：索引的键与查索引的一方必须同时换。批内可以按“索引 + 判等”“变体与关联”“外部判定”三个提交走，但中间提交不保证 `regress` 全绿，只有批末那个提交算回退点。

---

## 10. 待用户裁定（设计问题 10）

> **裁定结果（用户 2026-11-10，“按建议裁定”，即按验收线意见）：**
>
> | 项 | 裁定 | 对实施的影响 |
> | :-: | :-- | :-- |
> | 1 | 选项 A：限定引用处跨包访问 `pkg` 成员报 `E0347`，不改条文 | 探针 `g2` 与 §7.5 的 D57 两格期望码为 `E0347` |
> | 2 | **并入本任务**：`decl_check` 的 `fns`、`constDecls`、`statics`，孤儿规则（`package.ts` 第 838 行），`gen.ts` 的 `this.fns` 一同改为按键 | 第 4 批同表同改，`this.fns` 放第 5 批。补先红用例：§2.4 的本地 `open` 被外部 `open` 覆盖（期望接受，返回本地的 `str`）；§5.4 的 `E0513` 误报（期望无 `E0513`）。§7.1 的 W1 一列可以带 `lib` 依赖；§7.5 的多模块运行格把同名函数 `mk`、`get` 也算进去 |
> | 3 | 选项 C：未装载类型与本地声明一定不同，报 `E0345`；与内建类型、其他外部类型证明不了，记 `skip("external")` 放行 | §3.4 的判等规则按此执行。§7.5 的“未装载”组补两格：`shapes.Point` 进本地 `struct Point` 位置、进本地 `struct Q` 位置，都期望 `E0345`（后一格今天接受）；进 `i64` 位置仍接受 |
> | 4 | 统一为只报 `E0504`：私有成员的成员导入（`import lib.a.{hidden}`）不再另报 `E0347` | 按 §6.1 第 4 条的“存在但不可见”实现；补一格 `import lib.a.{hidden}` 只报 `E0504`；`zero_diff` 中这类差异按此归类 |
> | 5 | 登记台账（D61），归规范，本任务不做 | 无 |
>
> 下面保留各项原文与意见，作为裁定的依据。

1. **限定引用处访问跨包 `pkg` 成员的码。**
   - 现行条文：§7 第 7 条第 2 款，引用处查不到报 `E0347`；附录 A 的 `E0504` 说的是导入。
   - 选项 A（设计默认）：`E0347`，不改条文。探针 `g2` 的 README 期望是“拒绝”，没有指定码。
   - 选项 B：与导入处统一为 `E0504`，要改 §7 第 7 条，走规范变更。
   - 验收线意见：同意选项 A。
2. **同根因但超出“类型”的两处，是否并入本任务。**
   - 函数、顶层常量、静态变量在 `decl_check` 索引里同样按裸名与外部混表（§2.4 实测：本地 `open` 被外部 `open` 盖掉）。
   - 孤儿规则 `E0513` 按裸名找类型属主（§2.4 实测误报）。
   - 建议：并入。第 4 批把索引改成按键时，这三张表（`fns`、`constDecls`、`statics`）同表同改最省事；值声明的键由 `declRefs` 和模块作用域给出，机制与类型相同。孤儿规则改为读 `impl` 目标节点的 `declKey`。
   - 如果不并入，这两处登记台账新条目，本任务的索引改造里把它们留作按裸名、并在日志里写明。
   - 并入时范围还包括 `gen.ts` 的 `this.fns`（多模块 VM 里同名函数互相覆盖，§5.3 第 2 条）。
   - 验收线意见：同意并入。
3. **未装载类型与本地同名类型。** `shapes.Point`（未装载）进本地 `struct Point` 位置今天报 `E0345`，进本地 `struct Q` 位置却接受（§3.4）。
   - 选项 A（设计默认）：未装载类型一律不判，两种都接受并记 `skip("external")`。与 §7 第 7 条“外部成员”的处理一致，但第一种由拒绝变接受。
   - 选项 B：未装载类型与本地声明、内建类型一定不同（依赖图无环，外部包不可能重导出本单元的声明），两种都报 `E0345`。更严，但第二种由接受变拒绝；而且外部包可以写 `pub type Point = i64`，把内建也判为不同会误拒。
   - 选项 C（验收线建议）：未装载类型与**本地声明**一定不同，报 `E0345`；与内建类型、其他外部类型证明不了，记 `skip` 放行。第二种（进本地 `struct Q`）由接受变拒绝，其余不变。
   - 设计方看法：选项 C 的推理成立，比 A、B 都准；三选一仍请用户定。
4. **私有成员的成员导入今天报两条**（`E0347` 加 `E0504`），跨包 `pkg` 成员只报 `E0504`。是否统一成只报 `E0504`（“存在但不可见”）。设计默认不动。验收线建议统一成只报 `E0504`：§6.1 第 4 条区分“不存在”和“存在但不可见”之后，私有成员自然落到后者，不需要额外改动。
5. **跨包读私有字段、跨包构造含私有字段的结构体今天接受**（§6.1 第 5 条）。规范里没有找到字段可见性的条文（surface/02 §4.3 只在门面重导出处提到“公开字段”）。是否登记台账、由哪个任务处理，请裁定。本任务不做。验收线意见：登记台账，归规范。

---

## 11. 没有做、没有核实的

- §7.1 的 39 格抽测了 13 格今天的红绿（已列表），其余在实施第 1 步跑。
- 夹具 `lib` 已实测可用（含门面 `mod.jni`）；同包两模块的夹具（§7.5 D57 正例）没有搭。
- `typeid` 随写法变（§3.1 第 5 条）是按代码阅读得出的，没有构造程序实测。
- `lastSeg` 155 行的逐行归类沿用 v1 的清单（行号集合已核对完整无重），没有逐行重新判类。
- `borrow_cfg`、`ownership_checker` 等文件（§5.4）只数了次数，没有分类。
- 效果推导按裸名覆盖的四张表（§5.2）今天会不会真的漏报 `E0204`，没有实测；先红用例留给第 4 批。
- **已知限制：两个依赖包用了相同的模块头。** 解析只看得到先登记的那个（§2.6），两个包里的声明会得到相同的键。本任务不处理，请验收线登记台账；根本解法是键里加 `pkg_id`。
- v3 的改动（§5.3 的标签规则、`gen` 按键建表、`effect_inferencer` 改键）没有新做实测；R2-M1 的多模块混淆是验收线实测的，本线没有重跑。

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

---

## 附录 A.v2：对附录 R 的修订回应（2026-11-10，claude-code 代 antigravity）

> 附录 R 原文保留未动。v2 重写了正文 §1～§10，新增 §11。下表“位置”指 v2 的章节。

### A.1 Major

| 评审项 | 回应 | 位置 |
| :-- | :-- | :-- |
| **R-M1** 现状与代码不符 | 评审表里的 8 行逐条核对，评审说的都对，v1 的对应描述全部删除重写。`hostRewrites` / `canonChain` 的位置、`checkTypeName` 没有按段数放行、`typeSame` 与 `compat` 的行号、`ModulePaths` 构造函数与 `members` 的真实代码、`NON_CHILD_KEYS` 的位置与内容、`ModuleRef` 的名字、两份规范的文件名，都按 `b41d9e1` 重写并给出行号。`std.io.NoSuchType` 与 `f3` 一类的实得按实测改正 | §2.1～§2.3、卷首 |
| **R-M2** 路由用错码、`PathResult` 种类是编的 | 删除。`checkTypeName` 的报错逻辑一条不改（歧义 `E0350`，`missing` / 整条是模块 / 成员不是类型都是 `E0347`），v2 只在它之外写键 | §2.1、§4.2 |
| **R-M3** 未装载的键按写法拼 | 改为按导入路径规范化；键相同才算同一类型，其余情形维持今天的外部放行，不新增拒绝。附今天的实测表和对应正例。有一处今天的行为自身不一致，列为裁定项 3 | §3.4、§7.5、§10 |
| **R-M4** N6、N10 被改义 | 按验收报告 §11.2 的原定义重写。N6：在导出副本上单独做变异，实测有程序走到守卫（`h5` 与另外两个单元），其中两个不受 D56 / D58 影响，给出语料。N10：用带私有成员的依赖包夹具，实测今天限定引用私有成员报 `E0347`，语料里缺这一条 | §7.4 |
| **R-M5** 运行期身份未分析 | 选第 1 条路：运行期类型名带身份（`rtTag`），本单元类型和内建类型的发射结果不变，`jrt.ts` 不改。逐项列了 `jrt` 与 `gen.ts` 里按类型名区分的位置。`jrt` 的类型健全性判定在 D56 之后仍然识别不了同名异源，原因和建议写明 | §2.5、§5.3 |

### A.2 Minor

| 评审项 | 回应 | 位置 |
| :-- | :-- | :-- |
| **R-m1** 探针 ID 与期望 | 按真实 ID（`e*`、`f*`、`g*`、`h*`）重列，期望列取自两份 README，“今天”列是在 `b41d9e1` 上重跑的 | §7.3 |
| **R-m2** 裁定项引错条文 | 重写。依据改为 §7 第 7 条第 2 款与附录 A 的 `E0504`（`E0504_UNEXPORTED_MODULE`）原文 | §6.1、§10 裁定项 1 |
| **R-m3** 指标含义 | 按实施 SOP §4.1 第 4 条与脚本头注改正；逐项说明 `declKey`、`typeKeys`、包信息算不算 T / K 及理由。v1 的预期按错的含义写的，作废 | §8.2 |
| **R-m4** 示例不是 Jenny | 全部改写。函数体用 `{ return … }`，`match` 臂用 `->`。夹具与抽测的 13 格、10 个反例里的 9 个都用 `jenny.ts check` 跑过（能解析并走到类型检查）。`Vec.new<…>()` 的写法不再使用 | §7 |
| **R-m5** 行数与繁体字 | 脚本核对：四类 21 / 69 / 52 / 13，合计 155，无重无漏。繁体字全部改掉 | §5.2 |
| **R-m6** 检查器里按裸名回查 | `localTypeKey` 删除。类型位置读节点的 `declKey`；值位置把“首段是类型”的链也登记进解析结果表；检查器合成用户类型节点统一经 `nominalTy`；加覆盖断言守住 | §4.3、§4.4、§5.1 第 7 条 |

### A.3 v2 另外改的（评审没有点到）

1. **键的形式。** v1 的 `<local>::X` 随“从哪个单元看”变化，同一个模块作为依赖时键不同。改为只由声明所在模块决定（`<模块路径>:<名字>`，无模块头取 `<main>`）。§3.1。
2. **外部模块与蓝图里的类型名也要写键。** 实测 `fn f() -> a.Msg { return a.mk() }` 误拒：`mk` 的签名在 `lib.a` 里写的是裸名 `Msg`，而 resolver 今天只遍历当前文件。v1 没有覆盖，按 v1 实施这一类仍然不通。§2.4、§4.4。
3. **v1 的“字段 / 方法可见性报 `E0504`”删去。** 没有条文依据，也不在交接范围里。现象（跨包读私有字段被接受）列为裁定项 5。
4. **新发现两处同根因的问题**（函数按裸名混表、孤儿规则按裸名），实测有误拒 / 误报，列为裁定项 2，由用户决定是否并入。
5. **`typeSame` 的“路径段数不等就不同”要去掉。** v1 只换了比较的名字，没有提这一条；不去掉的话 `io.IoError` 与 `std.io.IoError` 键相同仍会被判不同。§5.1 第 2 条。
6. **`typeid` 随写法变**（按代码阅读）。经 `ownerPkgMod` 接到键上。§3.1 第 5 条。
7. **分批从 4 批改为 6 批**：写键单独成批（不改判定、零差异），改名单独成批，生成单独成批。§9。

---

## 附录 R2：验收线复审 v2（2026-11-10，`claude-acceptance`）

> **对象：** `73b8e22`（本设计 v2）。代码基线 `b41d9e1`，编译器自 `36099d0` 起未改，本线复核过。
> **方式：**
> - 对照代码逐条核对 v2 引用的行号与代码，覆盖 `module_paths.ts`、`resolver.ts`、`decl_check.ts`、`check.ts`、`core/ast.ts`、`jrt.ts`、`gen.ts`、`run.ts`、`package.ts`、`type_id.ts`；
> - 自建夹具 `lib` 重跑 §2.4、§2.6、§7.1、§7.2 的 19 个单元；
> - 在导出副本上独立做变异 N6；
> - 重跑补丁指标。
>
> **结论：不通过，定点修订后定点复核。** 只需改 §2.5、§5.2、§5.3 和下面列出的几处，其余部分不再复审。

### R2.0 已核实属实的部分

- **R-M1～R-M5、R-m1～R-m6 都有对应的回应。**
- **§2 的代码引用全部属实。** 共抽查约 60 处：
  - `PathResult` 四种结果；
  - 别名表的 `continue`；
  - `members` 的过滤在第 107 行；
  - `checkTypeName` 没有按段数放行；
  - `classify` 在第 312–325 行写 `modRefs`；
  - 第 629 行只遍历当前文件；
  - `typeSame` 第 5669–5680 行；
  - `canonChain` 的 5 个调用点，`hostRewrites` 有 3 处；
  - 两处 N6 守卫；
  - `probeRef` 的三处按裸名判外部；
  - 合成 `TypeName` 共 90 处，其中 44 处是字面；
  - `NON_CHILD_KEYS`；
  - `jrt` 第 3761、2169、1228 行，`gen.ts` 第 1572 行；
  - 孤儿规则在 `package.ts` 第 838 行。
- **行为断言重跑一致。** 重跑的单元：
  - `a.hidden()` 报 `E0347`，`a.inner()` 接受；
  - `import lib.a.{hidden}` 报两条；
  - `a.mk()` 和 W3×P1 报 `E0345`；
  - W5×P2 报 `E0345`，W5×P6 接受；
  - X3、X5～X9 接受；
  - 本地 `open` 被外部 `open` 盖掉。
- **N6 独立复现。** 导出副本上去掉两处守卫后：
  - `h5` 由 `E0348` 变为接受；
  - `io.println("x").nope`、`net.connect_timeout("a", 1).fd` 两个单元的 `E0348` 消失。
- **补丁指标基线一致。** S 47、F 21、T 6、R 263、W 99、K 34、G 9。另核实了 T 的正则不计 `WeakMap<object, …>`，`module_paths.ts` 也不在脚本的文件清单里。
- **以下设计成立：**
  - 键只由声明所在模块决定（§3.1）；
  - 未装载类型按导入路径规范化（§3.4）；
  - 外部模块和蓝图也要写键（§4.4，`a.mk()` 一例实测误拒）；
  - 首段是类型的链进 `declRefs`；
  - 覆盖断言；
  - D57 区分“不存在”和“不可见”（§6.1 第 4 条）；
  - 6 个批次的拆法。

### R2.1 Major

**R2-M1 运行期标签和 `gen` 的表都以“本单元”为界，但 `jenny run` 会把多个模块装进同一个 VM。**

- **§2.5 的说法只对工具成立。** “参考执行只装载单元自己的文件”只对工具这条路属实：`spec_corpus.ts` 第 248–250 行、`zero_diff.ts` 第 62 行都只装载本单元。命令行 `jenny run`（`jenny.ts` 第 159–166 行）会把 `reachableModules` 找到的同包和依赖 `.jn` 一起交给 `generateJs`。
- **今天已有混淆（实测）。** 同一个包里，`case.a` 有 `pub struct Msg { pub v: i64 }`，`case.b` 有 `pub struct Msg { pub w: i64, pub v: i64 }`，入口导入这两个模块，运行 `jenny run --fn f`：
  - `a.mk()` 里的 `Msg { v: 1 }` 被当成 `b` 的 `Msg`，报“不可执行：mk：构造不完整：缺字段 w”；
  - `f` 被判为 `pass`。

  这个程序今天检查不通过（D56 误拒）。D56 之后它能通过检查，运行期却仍然混淆。
- **§5.3 的规则在多模块 VM 里没有定义。** “键属于本单元的模块就取声明名”“外部类型本来就不在表里”这两条，在多模块 VM 里都不成立。同一个声明在本单元和依赖两种视角下会得到两种标签，这与 §3.1 第 1 条“键不随视角变”相矛盾。
- **v2 须改为：**
  1. 标签只由键决定，与视角无关。例如：在一次 `generateJs` 的全部输入里，声明名唯一就取声明名，否则取完整键。这样既保住单单元程序的发射零差异，多模块时也不混。
  2. `gen` 的 `structs`、`variants`、`traits`、`typeAliases` 按键建表。
  3. 同名函数在 VM 里同样会混（上例的 `mk`、`get`）。写明随裁定项 2 一起处理，或者登记台账。
  4. 如果决定本任务不做多模块运行，就在 §1.2 里写明，在 §11 里列为已知限制，由本线登记台账。但 §5.3 的标签规则仍要与视角无关。

**R2-M2 §5.2 说 `effect_inferencer.ts` 的裸名“只会多算效果，不会少算”，代码不支持这个说法。**

- **并集只对一部分表成立。** `methodsByType`、`traitImplMethods` 用 `pushMap` 收全部候选（第 318–323 行），这部分确实是并集。
- **另有几张跨模块的表按裸名后者覆盖前者：**
  - `traitDecls`：第 198 行建表，第 344 行 `set`，第 1175 行按 `lastSeg(b.path)` 只取一个 trait 的默认方法；
  - `structFields`：第 199、209–214 行，同名结构体的字段表会合并到一起，同名字段被覆盖；
  - `structTypeParams`：第 200、209 行；
  - `typeAliases`：第 203 行。

  这些表取错声明时，接收者类型会推错，候选 `impl` 会漏掉，效果就会少算，`E0204` 随之漏报。这是健全性方向的问题，不能当“多报”的已知限制处理。
- **v2 须二选一：**
  1. 这几张表改按键建；
  2. 逐张证明不会少算，并给出实测。

  交接第 3 步的要求是“要么改用身份，要么写明为什么不会混淆”。

### R2.2 Minor

- **R2-m1 N6 用例把能力缺口码锁进了规范语料。**
  - `io.println` 的签名是 `pub fn println(s: str)`（`library/std/io/mod.jni` 第 14 行），返回类型已知。对它的结果取 `.nope`，按 next/08，`E0339` 才是“已知类型上访问不存在的成员”；`E0348` 是“检查器推不出”。语料期望要由规范推出（铁律 1），不能写 `E0348`。
  - 建议两种做法，选一种写进 §7.4：
    1. 用例放进 E34（`skip_gate`）的输入集。被接受的单元里，根在已装载模块上的 `external` 必须为 0，单独做 N6 时这条门禁会变红，不需要锁定码。
    2. 语料按规范写 `E0339`，今天的 `E0348` 登记为能力缺口。
  - 第二个单元 `net.connect_timeout(…).fd` 不要用：它还牵涉可失败结果上取成员和跨包私有字段（裁定项 5）。
  - 带包清单的单元要在 `allow_effects` 里放开 `IO`。本线不放开时实测还会多一条 `E0204`。
- **R2-m2 `ownerPkgMod` 的签名只收裸名。** 签名是 `(declName: string) => string | null`（`type_id.ts` 第 76 行）。照原样由 `decl_check` 提供，就是按裸名回查，与 R-m6 相同。要改为接收节点或键。另外：
  - `typeid` 的值经 `generateJs` 的 `typeQuery` 进入运行期（`run.ts` 第 104 行），§8.1 要加这一行；
  - 它目前只是按代码阅读的结论，第 4 批要给一条先红用例。
- **R2-m3 “一次构建里模块路径唯一”没有找到强制它的地方。**
  - `package.ts` 第 601–611 行的 `byPath` 是先登记者生效，还有按包名、文件名、依赖别名登记的多个键（第 673 行）；
  - `ModulePaths.byPath` 按模块头登记，同样先登记者生效（第 50 行）。

  要么指出重名在哪里被拒，要么把“两个依赖包用了相同的模块头”列入 §11 的已知限制。后一种情形下，键相同、声明不同，会造成混淆。
- **R2-m4 §8.2 的 `declRefs`。** 它本质上是以节点为键的旁注表（`Map<object, …>`），只是脚本的正则因为 `object` 没有计入。本任务还把它的收录范围扩到首段是类型的链。应列进“脚本看不到、但性质上要交代的”那一节，不要写成“改名，不计”。
- **R2-m5 §4.1 的伪代码用了 `addAlias`。** 现有代码里没有这个函数（R-M1 指出过）。要标明这是新增的辅助函数，或者改写成现有的 `aliases` 写法。

### R2.3 对 §10 裁定项的意见（供用户参考）

| 项 | 本线意见 |
| :-: | :-- |
| 1 | 同意选项 A（`E0347`），与现行 §7 第 7 条一致，不改条文 |
| 2 | 同意并入。函数混表已实测会把本地调用解析到外部函数；孤儿规则的误报让 W1 一列带不了依赖。两者都是同一张索引按裸名建造成的，第 4 批同表同改 |
| 3 | 建议第三种：**未装载类型与本地声明一定不同**（依赖图无环，外部包无法重导出本单元的声明），报 `E0345`；**与内建类型、其他外部类型证明不了**（外部包可以写 `pub type Point = i64`），记 `skip` 放行。选项 B 把内建也判为不同，会误拒这种别名 |
| 4 | 建议统一成只报 `E0504`。§6.1 第 4 条已经让 `checkImport` 区分“不存在”和“存在但不可见”，私有成员自然就落到后者，不需要额外的改动 |
| 5 | 登记台账，归规范（字段可见性没有条文），不进本任务 |

### R2.4 定点复核看什么

1. R2-M1、R2-M2 在附录 A.v3（或 A.v2 之后追加的回应）里有对应，§2.5、§5.2、§5.3 已改。
2. R2-m1～R2-m5 逐条有回应。
3. 用户对 §10 的 5 项作出裁定后，裁定结果写进 §10。

---

## 附录 A.v3：对附录 R2 的修订回应（2026-11-10，claude-code 代 antigravity）

> 附录 R2 原文未动。按 R2 的要求只做定点修订，改动的章节列在卷首状态行。

| 复审项 | 回应 | 位置 |
| :-- | :-- | :-- |
| **R2-M1** 运行期以“本单元”为界 | 属实：`jenny.ts` 第 159–166 行把可达模块并进同一个 VM，核对过。§2.5 改写装载范围。按 R2 给的方向改：标签只由键决定（一次生成里声明名只对应一个键就取声明名，否则取完整键）；`gen` 的类型表按键建、按键查；生成要求输入已写键，`jenny run` 生成前补写键（它不做语义检查，D59）。同名函数随裁定项 2 处理。多模块运行**在本任务内做**，加一格先红用例（R2-M1 的夹具） | §2.5、§4.4、§5.3、§7.5、§9 批 5 |
| **R2-M2** 效果推导“只会多算”不成立 | 属实：四张表按裸名覆盖，核对过行号。选第 1 条：全部改按键（并集表同改）；写键范围扩到 `pkg.modules`；第 4 批给先红用例 | §4.4、§5.2、§9 批 4 |
| **R2-m1** N6 用例锁了 `E0348` | 两种做法合用：语料期望按规范写 `E0339`，今天的 `E0348` 按 gap 登记；杀 N6 靠 E34 的独立判定。去掉 `connect_timeout` 那个单元；写明放开 `IO` | §7.4 |
| **R2-m2** `ownerPkgMod` 只收裸名 | 签名改为收 `TypeName` 节点；§8.1 加 `typeid` 一行；第 4 批加先红用例 | §3.1 第 5 条、§8.1、§9 |
| **R2-m3** 模块路径唯一没有强制 | 没有找到拒绝重名的地方，按 R2 的说法改写 §2.6、§3.1 第 4 条，列入 §11 已知限制 | §2.6、§3.1、§11 |
| **R2-m4** `declRefs` 是旁注表 | 移到“脚本看不到、但性质上要交代的”一节，写明它是节点为键的表、收录范围扩大、同类表 2 张变 1 张 | §8.2 |
| **R2-m5** `addAlias` | 标明是新增的辅助函数，写出它替代的现有三行 | §4.1 |
| **R2.3** 裁定项意见 | 逐项注在 §10。裁定项 3 加上验收线提的选项 C。5 项仍待用户裁定，设计没有代为决定 | §10 |


---

## 附录 R3：验收线定点复核 v3（2026-11-10，`claude-acceptance`）

> **对象：** `311874f`（本设计 v3）。只看 R2 点到的章节：§2.5、§2.6、§3.1、§4.1、§4.4、§5.2、§5.3、§7.4、§8、§9、§10、§11 与附录 A.v3。
> **结论：定点复核通过。** 设计可以交用户确认；§10 的 5 项裁定后写回 §10，`T-20261110-s2-1b-4-d56` 即可开工。

### R3.1 逐项核对

| 项 | 结论 | 核对 |
| :-- | :-- | :-- |
| R2-M1 | 已修 | §2.5 分清了工具路径和 `jenny run` 路径。标签改为“一次生成里，声明名只对应一个键就取声明名，否则取完整键”，只由键和本次生成的输入决定，与视角无关；同一 VM 里同一声明的标签一致。`gen` 的表按键建；没有键的用户类型名按 `Unsupported` 处理，不回退按裸名猜。多模块运行在本任务内做，用本线的夹具作先红用例；`this.fns` 随裁定项 2 一起处理 |
| R2-M2 | 已修 | 四张覆盖表和两张并集表都改为按键建，写键范围扩到 `pkg.modules`（`check.ts` 第 112 行的 `inferEffects(pkg)` 核对过）；第 4 批有先红用例，构造不出漏报时写进日志，由本线判 |
| R2-m1 | 已修，本线实测 | 单元是 `import std.io`，`fn f() -> i64 { return io.println("x").nope }`，包清单放开 `IO`。基线：只有 `E0348`，另有一条 `E0339/external` 放行记录。N6 变异副本上：变成接受，带 `E0345/external`、`E0339/external` 两条放行，根都是已装载的 `std.io`。E34 对被接受单元的“已装载模块上的 `external`”计为命中，所以单独做 N6 时 E34 变红。期望码按规范写 `E0339`，今天的 `E0348` 记为 gap，做法正确 |
| R2-m2 | 已修 | `ownerPkgMod` 改为收节点；`typeid` 进运行期已写进 §8.1；第 4 批有先红用例 |
| R2-m3 | 已修 | 改为“没有强制”，列为已知限制；本线登记台账 D60 |
| R2-m4 | 已修 | 交代了 `declRefs` 是旁注表，也说明了它扩大范围的理由：`hostRewrites` 删除后，同类表由 2 张变 1 张 |
| R2-m5 | 已修 | 标明 `addAlias` 是新增的辅助函数 |
| §10 | 未裁定，正常 | 各项下面已注明本线意见；裁定项 3 增加了选项 C |

### R3.2 实施时注意（不影响结论）

1. **`jenny run` 要在交给生成的那份节点上写键。** 节点是 `parseSource` 得到的 `inputs`（`gen.ts` 第 267 行对它们取 `coreOf`），不是 `loadPackage` 自己解析出来的副本（`package.ts` 第 348 行另读文件）。`loadPackage` 的模块只用来构造 `ModulePaths`。由于键只由声明所在模块决定，两份节点写出来的键相同。
2. **D59 的关系。** D59 修好后，`jenny run` 会先跑检查，那时“生成前补写键”可以并进检查流程。本任务先按 v3 做，不必等 D59。
3. **性能。** 写键范围扩到 `pkg.modules` 后，每个单元的检查都会遍历全部已装载模块。批 2 之后在 `regress --full` 的耗时里记一笔；明显变慢时，按模块缓存（键与视角无关，可以缓存）。
