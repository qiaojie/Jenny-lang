# 任务日志：T-20261119-typeset-const-minors

- **任务：** `T-20261119-typeset-const-minors`（追加：上一单补测 3 条 + `D216`；`D213` 约束位并集以数组/切片开头解析；`D214` 具名常量实参按值比较；`D215` `tsIndexOfName` 失配不再静默回落）
- **分支 / 起点：** `fix-1118` @ `fd783171`
- **执行者：** `antigravity-noen`
- **提交：** `d0b944a7`（`feat(compiler)`）
- **状态：** 自检通过，待独立验收

---

## 1. 追加项（上一单补测 + `D216`）与 `D213`（不受第 0 步停点影响，已先红后绿）

### 1.1 上一单补测（3 条）与 `D216`

- **补测语料：**
  1. `compiler/tests/spec_corpus/E0339/E0339-N163.jn`（`D208` 第一处 `TypeName` 分支：`var c: char = 'a'; c += 1`，`expect: E0339`；对应撤回变异 `mA` 将在 G4 验证转红）；
  2. `compiler/tests/spec_corpus/E0317/E0317-N22/`（`D210`：`.jni` 声明一次 `Foo`、`.jn` 重述两次 `Foo`，`expect: E0317`；对应撤回变异 `mB` 将在 G4 验证转红）；
  3. `compiler/tests/spec_corpus/E0105/E0105-N9/`（`D212` 围栏错误透传 + `D216`：`.jni` 围栏未闭合，`expect: E0105`）。
- **`D216` 跑红与修复：**
  - 基线 `fd783171` 跑红：`E0105-N9` 实报 `E0115, E0105`（❌ 多 `E0115`）；`q07_jni_fence_err` 同样报 `E0115 + E0105`。
  - 根因：`compiler/src/module/package.ts:453` `parseRawModuleFile` 只解构了 `{ segments }`，丢弃了 `extractSegments` 的 `diagnostics`（围栏错误），导致 `.jni` 围栏未闭合时 `segments = []` 且 `clean` 仍为 `true`，`pairClean = true` 从而在空蓝图上执行 `blueprintSignatureMismatches` 误报 `E0115`。
  - 改法：`parseRawModuleFile` 解构 `{ segments, diagnostics: fenceDiags }` 并设 `let clean = fenceDiags.length === 0;`。
  - **同类扫描与取舍（`q06` 语法错误能恢复的情形）：** 经查 `parseRawModuleFile:462` 在 `lx.diagnostics.length > 0 || pr.diagnostics.length > 0` 时**原本就已把 `clean` 置为 `false`**，因此 `q06` 这类语法错误本就跳过 `blueprintSignatureMismatches`（`E0114` / `E0115`）。本改动仅把围栏错误纳入同一条 `clean` 判定，使“围栏 / 词法 / 语法任一解析期出错 → 跳过依赖蓝图内容的配对一致性检查”完全统一，无行为分歧，无需另行裁定。
  - 实测转绿：`q07_jni_fence_err` 仅报 1 条 `E0105`；`E0105-N9` 通过。

### 1.2 `D213`：约束位并集以定长数组 / 切片开头解析错误

- **`parseTypeExpr()` 全量同类扫描（`compiler/src/frontend/rd_parser.ts` 与 `compiler/src/syntax/`）：**

| 位置 | 语境 | 是否改传 `allowPipeAfter = true` | 理由 |
| :--- | :--- | :-: | :--- |
| `rd_parser.ts:701` | `[]T` 切片元素类型 | **改** | 前缀构造器无右定界符；元素不吞 `\|`，交给外层决定（约束/别名收并集，值位由外层 `parseTypeExpr(false)` 报 `E0343`） |
| `rd_parser.ts:709` | `[N]T` 定长数组元素类型 | **改** | 同上 |
| `rd_parser.ts:925` | `RefCtor ["?"] T`（`heap` / `handle` / `borrow` / `arena` / `gc` / `shared`）内层类型 | **改** | 同上（前缀构造器无右定界符，如 `<T: heap i64 \| i64>`） |
| `rd_parser.ts:855` → `:1021` | `TypeFn` 的返回类型 `fn(...) -> ReturnSpec` | **改**（`parseReturnSpec(allowPipeAfter = false)`，仅 `parseTypeFn` 传 `true`） | 依据 `next/00` 第 628 行（`TypeUnionBound` 由多个 `TypeExpr` 用 `\|` 连接）与第 636 行（`TypeExpr` 本身不含 `\|`，`TypeFn` 返回值取不到 `\| bool`），约束位 `fn(i64) -> i64 \| bool` 按文法定死为 `(fn(i64) -> i64) \| bool`；函数头 `fn f() -> i64 \| bool` 与值位 `val f: fn(i64) -> i64 \| bool` 仍由外层 `allowPipeAfter = false` 报 `E0343` |
| `rd_parser.ts:725` | 元组项 `(T1, T2)` | 不改 | 有明确定界符 `,` / `)`；内部 `\|` 必为非法值并集，应报 `E0343` |
| `rd_parser.ts:785` | 泛型类型实参 `<T1, T2>` | 不改 | 有明确定界符 `,` / `>`；内部 `\|` 应报 `E0343` |
| `rd_parser.ts:847` | `fn(T1, T2)` 参数类型 | 不改 | 有明确定界符 `,` / `)`；内部 `\|` 应报 `E0343` |
| `rd_parser.ts:396,557,1061,1092` 与 `syntax/*` 其他值/声明位 | `val` 标注、`as` 强转、形参、字段、返回值等 | 不改 | 均为值位，禁止内联并集，须保持 `allowPipeAfter = false` 报 `E0343` |
| `rd_parser.ts:964,969`、`syntax/core_decl/index.ts:204,207` | 泛型约束位 `TypeUnionBound` 与 `type` 别名右侧 | 已有 `true` | 已是合法并集外层 |

- **G2 跑红与转绿：**
  - 新增 `compiler/tests/spec_corpus/E0343/E0343-P2.jn`（覆盖 `[3]bool | [2]i64`、`[2]i64 | i64`、`type AS = [2]i64 | i64`、`[]i64 | i64`、`heap i64 | i64` 并断言 `sizeof` 值）与对照 `E0343-N2.jn`（值位 `x: [2]i64 | i64` 仍报 `E0343`）。
  - 基线跑红：`E0343-P2` 报 `E0343, E0515`（1 红；对照 `E0343-N2` 绿）。
  - 改后实测：`h08b`、`h13`、`h13c`、`h13d`、`E0343-P2` 全部 `run --fn good` pass；`E1`（grammar-check 零漂移）、`E8`（32/32）、`E16`（1668/1668）、`E19`（tsc 0 错）、`E35`（64/64）全部通过。

---

## 0. 第 0 步设计说明：`D214` 与 `D215`（停下待验收线核对）

### 0.1 `D214`：常量泛型实参写成具名常量，按 CTFE 求值后的值比较

#### 1) 根因定位
`rd_parser.ts:773-793` 解析 `<...>` 时，字面量（`<5>`）和括号表达式（`<(2 + 3)>`）产出 `TypeConstArg`，而**裸标识符（`<K>`）产出 `TypeName("K")`**。
检查器入口 `checkConstGenericArg`（`verify/decl_check/bounds.ts:568-602`）已能识别 `TypeName("K")` 是 `constDecl` 或内建常量并用 CTFE 校验（含 `E0344` 溢出/非法报错），但下游 5 处类型身份、布局与字典名消费点只认 `TypeConstArg`（或字面量），不把具名常量按 CTFE 值归一，导致 `Gn<K>` 与 `Gn<5>` 脱节。

#### 2) 全部消费点逐一盘点与统一改法

**统一 CTFE 入口：**
- 检查器侧：复用 `verify/decl_check/ctfe.ts` 现有唯一入口 `evalArrayLenExpr` / `evalConstVal` / `evalConstDeclByKey` / `evalBuiltinConst`（不另写一套求值）。
- 布局与 `typeid` 侧（`sema/type_id.ts`）：经 `TypeQueryContext.evalConstInt` 回调（检查器注入 `evalConstVal`、后端注入 `gen.ts:evalConstExpr`）。
- 后端侧（`backend/js/gen.ts`）：复用已有的 `this.evalConstExpr(e)`（`:980`），已支持 `LiteralExpr`、`IdentExpr`（查 `this.consts`）、一元/二元算术与 `TypeQueryExpr`。

| # | 位置 | 现状 | 统一改法 |
| :-: | :--- | :--- | :--- |
| 1 | `verify/decl_check/ctfe.ts:458-501` `normalizeTy` | `case "TypeConstArg"` 调 `evalArrayLenExpr` 归一十进制；`case "TypeName"` 只递归 `segArgs`，不把 `TypeName("K")` 归一 | 在 `TypeName` 的 `segArgs` 归一中，若实参 `a` 是无实参 `TypeName` 且位于该声明的 `const` 形参位（或本身是已知 `constDecl` / `BUILTIN_CONST_MAP` 且非 `constParams`），调用现有 `evalConstDeclByKey` / `evalBuiltinConst` 求值，求出整数值时归一为 `TypeConstArg(LiteralExpr(String(v)))` |
| 2 | `verify/decl_check/compat.ts:238-255` `typeArgCompat`、`compat.ts:275-289` `typeSame` | `if (w.kind !== "TypeConstArg" \|\| a.kind !== "TypeConstArg") return false;` 遇到 `Gn<K>`（`TypeName`）对 `Gn<5>`（`TypeConstArg`）直接判 `false` 报 `E0345` | 抽单一纯辅助 `evalConstArgKey(dc, t): string \| null`：对 `TypeConstArg` 调 `evalArrayLenExpr(dc, t.expr)`；对裸 `TypeName` 且非 `constParams` 若为 `constDecl` / `BUILTIN_CONST_MAP` 调 `evalConstDeclByKey` / `evalBuiltinConst`。`typeArgCompat` 与 `typeSame` 共用它：若任一侧是常量实参或具名常量，两边均求出值则按值相等比较（`wv === av`），否则仅当两侧都是同一未实例化常量形参名时相等 |
| 3 | `sema/type_id.ts:122-128` `substTypeExpr` | `TypeArray` 代入 `[N]u8` 时只认 `hit?.kind === "TypeConstArg"`，`Gn<K>` 的 `hit = TypeName("K")` 被跳过，导致 `evalLayout(Gn<K>)` 返回 `null`（检查器报 `E0340`、后端报 unrunnable） | 当 `hit?.kind === "TypeName"` 且 `hit.path.length === 1` 时，同样代入为 `lenExpr: { kind: "IdentExpr", name: hit.path[0]!, span: hit.span }, len: hit.path[0]!`；随后 `evalArrayLen` 经 `ctx.evalConstInt(lenExpr)` 求得 `K = 5` |
| 4 | `sema/type_id.ts:663-740` `canonicalTypeParts` | `TypeConstArg` 走 `evalConstTypeQuery` 得 `"5"`；`Gn<K>` 的 `K` 走 `TypeName` 得 `"mod:K"`，与 `Gn<5>` 的 `"5"` 不同（导致 `typeid<Gn<K>>() != typeid<Gn<5>>()`、类型集候选不去重） | 处理名义类型 `TypeName` 的 `segArgs` 时，查询 `ctx.structs` / `ctx.enums` / `ctx.errors`（以及对裸 `TypeName` 在 `tp.isConst` 位置），若 `arg` 为 `TypeName` 且 `ctx.evalConstInt({ kind: "IdentExpr", name })` 非空，序列化为 `{ pkgModKey: "builtin", canonicalKey: String(n) }`；对 `TypeConstArg` 继续走 `evalConstTypeQuery` |
| 5 | `backend/js/gen.ts:185-224` `tsDictKeyOf` 与 `gen.ts:3297-3320` `dictCode` | `tsDictKeyOf` 对非字面量 `TypeConstArg` 返回 `"?"`、对 `TypeName("K")` 返回 `"K"`；`dictCode` 对 `TypeName("K")` 发射 `rt.dictOfType("K")` 而非 `rt.int(5n, "isize")` | (a) `tsDictKeyOf` 新增可选参数 `evalConst?: (e: Expr) => string \| null`（`gen.ts` 传入 `this.evalConstExpr`）：`TypeConstArg` 优先取 `evalConst(r.expr)`；`TypeName` 在 `this.consts.has(nm)` 且无泛型实参时取 `evalConst(IdentExpr(nm))`；(b) `dictCode` 在 `r.kind === "TypeName"` 且 `r.path.length === 1 && targs.length === 0 && this.consts.has(r.path[0]!)` 时，按常量位发射 `rt.int(rt.val(${this.gp(IdentExpr).code}, ${st}).v, "isize")`（与 `TypeConstArg` 分支一致） |

#### 3) 求不出值时（非常量、溢出、循环依赖）的处理与 `E0344` 对齐
- **诊断唯一入口：** `checkConstGenericArg`（`bounds.ts:568-602`）已按 `next/01 §3.3` 在非常量、运行期变量、整数溢出（`fitConstInt`）、循环常量（`E0342`）时以 `emitDiag = true` 报 `E0344` / `E0342`。
- **下游求值静默失败关闭：** `normalizeTy`、`evalConstArgKey`、`evalLayout`、`canonicalTypeParts`、`tsDictKeyOf` 均以 `emitDiag = false` 调用 CTFE；求不出值时：
  - `typeArgCompat` / `typeSame`：不误判相等（仅同常量形参名相等）；
  - `evalLayout`：返回 `null`（检查器 `sizeof` 报 `E0340`，后端报 unrunnable）；
  - `tsDictKeyOf`：返回 `"?"`（配合 `D215` 失败关闭为 unrunnable，不会静默回落 0）。

#### 4) 风险分析与 `impact_scan` 预测
- **不会破坏既有程序的原因：**
  1. 合法的普通类型名不可能同时是本模块 `constDecl`（`E0317` 禁止同层类型与值/常量同名）；
  2. 对字面量常量实参（`Gn<5>`、`[2]i64`）与常量形参（`Gn<N>`），求值结果与原实现完全相同；
  3. 仅对此前被误拒/报 unrunnable 的“具名常量作常量实参（`Gn<K>`、`[K]bool`）”与“复合常量表达式实参（`Gn<(2 + 3)>`）”按规范求值为十进制整数；
- **`impact_scan` 预测：** `library/`、`benchmarks/`、既有语料应为 **0 变化**；`docs/design/archive/v0.2-acceptance-probes/2026-11-19_d193_acceptance_probes/` 下 `h07`、`h07b`、`h07c`、`h08` 4 个留出探针预计转为接受（新增接受 4）。

---

### 0.2 `D215`：`tsIndexOfName` 失配不再静默回落下标 0 + M2 发射侧守卫

#### 1) 为什么不能直接抛普通 `Error`，以及如何区分“检查器接受的程序”与“差分驱动执行的反例”
- 现状：`compiler/src/backend/js/run.ts:162,174` 的 `runOne` 只专门捕获 `TypeConfusion`（记 `illtyped`）与 `Unrunnable`（记 `unrunnable`）；抛出普通 `Error` 会让 `ref_exec` 未捕获崩溃。
- **方案（无须特设运行模式开关，直接复用 `Unrunnable` 异常通道）：**
  1. 将 `export class Unrunnable extends Error {}` 下沉定义在 `compiler/runtime/jrt.ts`（`run.ts` 改为直接 `import { ..., Unrunnable } from "../../runtime/jrt.ts"` 并继续 `export { Unrunnable }`，保持对外 API 零变化）；
  2. `jrt.ts:1703` `tsIndexOfName(name, candidates)` 失配时不再 `return 0`，改为：
     ```ts
     if (name === null) throw new Unrunnable(`类型集分派缺少运行期类型字典名（候选：[${candidates.join(", ")}]）`);
     const norm = name.replace(/\bisize\b/g, "i64").replace(/\busize\b/g, "u64");
     const i = candidates.indexOf(norm);
     if (i < 0) throw new Unrunnable(`类型集候选失配：字典名 \`${name}\` 不在候选 [${candidates.join(", ")}] 中`);
     return i;
     ```
  3. **两者自动区分机制：**
     - **检查器接受的程序**（`jenny run`、`spec_corpus --strict`、`exec_tests`）：`runOne` 捕获 `Unrunnable` 返回 `{ kind: "unrunnable", detail }` → **失败关闭（非零退出 / 测试变红）**，彻底杜绝静默回落 0 导致的 wrong-code（包括候选恰好在下标 0 时的漂移 `mF`）。
     - **差分驱动执行的反例**（`ref_exec` E23、`fuzz` E24，如 `E0515-N22` 把 `W<bool>` 传给 `T: W<i64> | i64`）：`runOne` 同样捕获 `Unrunnable` 返回 `kind: "unrunnable"`，不崩进程；在 `ref_exec.ts:173-184` 中 `unitOutcome` 归为 `"unverified"`：
       - 对 `E0515-N22` 这类非内存规则拒绝（`!MEMORY_CODES`），落入 `cell.nonMemoryReject`（照常计入差分）；
       - 对含内存规则码的拒绝变异体，落入 `cell.rejectedUnverified`（与其余不可执行反例口径一致）。

#### 2) E23、E24 计数变化预测
- **E23（`ref_exec`）：**
  - `acceptedClean` / `acceptedUnverified` / `soundness (0)` / `typeSoundness (0)`：**全部不变**（当前所有被接受程序的字典名与 `tsDictKeyOf` 均一致，失配数为 0）；
  - `rejectedBad` / `rejectedIlltyped` / `suspectedFalseReject` / `rejectedUnverified`：**预计不变**（`E0515-N22` 等为非内存规则拒绝，原先就归入 `nonMemoryReject`，改抛 `Unrunnable` 后仍归入 `nonMemoryReject`，只在内部 `kinds` 统计里由 `pass` 变为 `unrunnable`）。
- **E24（`fuzz`）：**
  - `soundness` 仍为 **0 / 0**；仅当随机变异体产生类型集越界调用时由原先静默走下标 0 变为 `unrunnable`（记入 `未验证`，不崩且不增加健全性缺陷）。

#### 3) `name === null` 路径（`jrt.ts:1704`）分析
- **何时走到：** 仅两处可能传入 `null`：(a) `dictOf` 对无类型占位值（`null` / `void` / 外部桩）产出 `name === null` 的字典；(b) `tsLead`（`jrt.ts:3439,3445`）中 `implDicts[i]` 或 `mdicts[i]` 槽位缺失或不是 `tdict`。
- **结论：** **同样必须失败关闭（抛 `Unrunnable`）**，不回落 0。合法的已检程序不会对 `TypeDict.name === null` 做类型集分派，若走到此处说明发射侧漏传字典或运行期字典破损，回落 0 会掩盖缺陷。

#### 4) M2 守卫补全方案（覆盖发射侧 `dictCode`）
- 改造 `compiler/tests/runtime/exec_tests.ts` 第 81 项 M2 单测：
  - 不再手写 `rt.dictOfInst("tup", ...)` 构造 `jrtName`；
  - 对 18 种类型形态（加上常量泛型形态 `Gn<5>`、`Gn<K>`），用 `parseSource` + `emit`（或直接编译 `fn probe<T: <ty> | u8>() -> i64 { return 1 }; fn main() -> i64 { return probe<<ty>>() }`）生成真实 JS 代码，通过轻量 spy 包装 `rt.tsIndexOfName` 或从发射的 `dictCode` 真实执行结果中捕获运行期 `TypeDict.name`；
  - 同时断言：(a) 发射侧真实产出的 `TypeDict.name`（词边界归一 `isize`/`usize` 后）`=== tsDictKeyOf(ty)`；(b) `rt.tsIndexOfName(emittedName, ["__dummy__", got]) === 1`；(c) 失配调用 `rt.tsIndexOfName("Other", ["A", "B"])` 与 `rt.tsIndexOfName(null, ["A", "B"])` 均抛 `Unrunnable`。
  - **防 `mF` 验证：** 若把 `gen.ts` `dictCode` 中的元组字典头 `"tup"` 改为 `"tuple"`（验收变异 `mF`），发射侧实际产出 `"tuple<i64,bool>"` 与 `tsDictKeyOf` 的 `"tup<i64,bool>"` 立即失配，M2 单测与 `h14_tuple_not_first` 双双变红。

#### 5) 核对通过后的拟新增用例（先红后绿）
- `D214`：收 `h07` / `h07b` / `h07c` / `h08` 形态进语料（`mode: run` 断言 `sizeof` 值），补反例 `Gn<K>` 与 `Gn<6>` 仍报 `E0345`，补表达式常量实参 `Gn<(2 + 3)>`（与 `Gn<5>` 互赋 + `sizeof` 断言 `5`）。
- `D215`：收 `h14_tuple_not_first` 进语料（`mode: run` 断言 `sizeof` 值 `8` 与 `2`）；在 `exec_tests.ts` 补失配抛 `Unrunnable`（含 `name === null`）单测与升级后的发射侧 M2 单测；在 G4 用变异 `mF` 验证 M2 单测转红。


---

## 2. `D214` / `D215` G2 先红后绿、G3 实施与修法性质（提交 `d0b944a7`）

### 2.1 `D214` 先红后绿与改动
- **G2 跑红（1 红 + 1 对照绿）：**
  - 新增 `compiler/tests/spec_corpus/E0515/E0515-P11.jn`（覆盖 `Gn<K>`、`Gn<(2 + 3)>`、`[M]bool` 与 `sizeof` / `typeid` / 类型集分派断言）：改前报 `E0345, E0340, E0515`（❌ 红）；
  - 对照 `compiler/tests/spec_corpus/E0345/E0345-N313.jn`（`Gn<K>` 进 `Gn<6>` 仍报 `E0345`）：改前绿。
- **G3 改动：** 按 §0.1 落实全部 5 处，另在 `verify/decl_check/bounds.ts:482` 将 `candNorm` 改为直接复用 `normalizeTy(dc, t)`（使类型集候选准入同步享受 `normalizeTy` 的常量实参与数组长度 CTFE 归一，不另写一套）。
- **转绿实测：** `h07`、`h07b`、`h07c`、`h08`、`E0515-P11` 全部 `run --fn good` pass，`E0345-N313` 绿。

### 2.2 `D215` 先红后绿与改动
- **G2 跑红（1 红）：**
  - 新增 `compiler/tests/spec_corpus/E0515/E0515-P12.jn`（`h14_tuple_not_first`：`V | (bool, bool)`）；
  - 升级 `compiler/tests/runtime/exec_tests.ts` 第 81 项 M2 单测（改为编译真实 Jenny 代码、执行并拦截发射侧 `dictCode` 产出的运行期 `TypeDict.name`，覆盖 21 种类型形态含 `Gn<5>`、`Gn<K>`、`Gn<(2 + 3)>`）；
  - 新增 `exec_tests.ts` 第 82 项（断言 `tsIndexOfName("Other", ["A", "B"])` 与 `tsIndexOfName(null, ["A", "B"])` 均抛 `Unrunnable`）：改前红（未抛异常，返回 `0`）。
- **G3 改动：** 导出 `compiler/runtime/jrt.ts` 既有的 `Unrunnable`（`run.ts` 复导出，消除重复定义），`tsIndexOfName` 对 `name === null` 与 `i < 0` 均抛 `Unrunnable`。
- **转绿实测：** `exec_tests.ts` 82/82 passed，`E23` / `E24` 无崩溃且健全性缺陷 0/0。

### 2.3 修法性质表

| 改动点 | 性质 | 说明 |
| :--- | :--- | :--- |
| `D216`：`module/package.ts` `parseRawModuleFile` 将围栏错误纳入 `clean` | **根本解决** | 与词法/语法错共用唯一 `clean` 判定，无特判 |
| `D213`：`frontend/rd_parser.ts` 前缀类型构造器与 `TypeFn` 返回值传 `allowPipeAfter = true` | **根本解决** | 复用既有 `allowPipeAfter` 参数，不改文法 |
| `D214`：`ctfe.ts`/`compat.ts`/`bounds.ts`/`type_id.ts`/`gen.ts` 常量实参按 CTFE 值归一 | **根本解决** | 全部复用既有 CTFE 入口，未另写求值器 |
| `D215`：`runtime/jrt.ts` `tsIndexOfName` 抛 `Unrunnable` + `exec_tests.ts` 发射侧 M2 守卫 | **根本解决** | 复用既有 `Unrunnable` 失败关闭通道，无需运行模式开关；M2 守卫覆盖发射侧 `dictCode` |

---

## 3. G4 导出副本全量验证（`git archive d0b944a7` vs 基线 `fd783171`）

以下全部数字均为提交态 `d0b944a7` 导出副本上的实测值：

1. **`node tools/regress.ts --full`：** **39 / 39** + `E16x` 全部通过（总耗时 98.3s）：
   - `E1` grammar-check ✅（四方一致，零漂移）
   - `E16` 规范语料 ✅（共 1727 条：run 1671/1671 通过；gap 52；known 4）
   - `E16x` 语料交叉校验（`--full`）✅（1727 条 × 5 遍差异 0，耗时 8.2s）
   - `E19` 类型检查 ✅（tsc 0 错误）
   - `E20` 参考执行 ✅（82 passed）
   - `E23` 参考执行·差分 ✅（接受且干净 376；接受但未验证 131；**健全性缺陷 0（内存）/ 0（类型）**；拒绝且违例 173；拒绝且 illtyped 228；非内存规则拒绝 621）
   - `E24` 差分模糊（seed=1, n=1000）✅（**健全性缺陷 0（内存）/ 0（类型）**）
   - `E35` 语法自检 ✅（64 passed）
   - `E39` 算符/方法成对同构矩阵 ✅（71 格，不符 0）
2. **`node tools/regress.ts --catalog`：** 出处 309 个 ID，清单 309 个 ID，一致。
3. **新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 20261201 --show 0`）：**
   - 种子 1626；变异体 2372（跳过 628）；参考执行累计 189207 步；R5b = **0**；
   - 差分：接受 404（干净 282，未验证 122，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 1968。
4. **`patch_census.py`（7 列全报，`d0b944a7` vs `fd783171`）：**
   - 全部已改动文件与总计：**7 列均为 +0**（总计 `S 51 / F 22 / T 6 / R 271 / W 104 / K 36 / G 9`）。
5. **全仓 `impact_scan.ts`（`fd783171` vs `d0b944a7`）：**
   - 当前树 3745 个；可比 3735 个；只在当前有 10 个（本单新增语料）；只在基准有 0；内容不同 0；
   - 结果：**相同 3725；新增拒绝 0；新增接受 9；其他诊断变化 1**；
   - **`library/`（含 `archive/`）、`benchmarks/`、既有语料：全部 0 变化**；
   - **新增接受（9，全部对应本单台账留出探针）：** `q07_jni_fence_err/{a.jn,a.jni}`（`D216`）、`h07_const_named` / `h07c_const_named_plain`（`D214`）、`h08_arr_named_len`（`D213` + `D214`）、`h08b_arr_lit_len` / `h13_arr_first_union` / `h13c_arr_first_alias` / `h13d_slice_first`（`D213`）；
   - **其他诊断变化（1）：** `q07_jni_fence_err/case.jn`（错误 `2→1`，`D216` 消除误报 `E0115`）。
6. **撤回变异验证（8 刀全部在临时 `git archive d0b944a7` 副本上执行，全部变红）：**
   - **mA（`D208` 补测）：** `check.ts` 第一处 `TypeName` 分支不置 `compoundLeftBad` → `E0339-N163` 红（`❌ 失败（多 E0345）`）；
   - **mB（`D210` 补测）：** `resolver.ts` 认领后不清 `fromBlueprint` → `E0317-N22` 红（`❌ 失败（缺 E0317）`）；
   - **mD（`D212` 补测）：** `check_file.ts` 不透传 `sibling.fenceDiags` → `E0105-N9` 红（`❌ 失败（缺 E0105）`）；
   - **M_D216：** `package.ts` `let clean = true;` → `E0105-N9` 红（`❌ 失败（多 E0115）`）；
   - **M_D213：** `rd_parser.ts` 切片/数组元素回退 `parseTypeExpr()` → `E0343-P2` 红（`❌ 失败（多 E0343, E0515）`）；
   - **M_D214：** `ctfe.ts` `evalConstArgKey` 跳过 `constDecls` → `E0515-P11` 红（`❌ 失败（多 E0345, E0515）`）；
   - **M_D215：** `jrt.ts` `tsIndexOfName` 失配改回 `return 0` → `exec_tests.ts` 第 82 项红（`Missing expected exception (Unrunnable)`）；
   - **mF（`D215` M2 发射侧守卫）：** `gen.ts` `dictCode` 元组头 `"tup"` → `"tuple"` → `exec_tests.ts` 第 80/81 项与 `E0515-P12` 全部红（`Unrunnable: 类型集候选失配：字典名 tuple<...> 不在候选 [...] 中`）。

---

## 4. G5 交接

- **状态：** **自检通过，待独立验收**（下一棒：`claude-acceptance`）。
- **已更新文档：** 本日志、交接单 [`docs/handoff/T-20261119-typeset-const-minors.md`](../handoff/T-20261119-typeset-const-minors.md)（文末“完成情况汇总”）、台账 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)（`D213`、`D214`、`D215`、`D216` 均改为“已修，待独立验收”）。
- **未触碰工作区既有修改：** `jenny.code-workspace` 保持原样未暂存；未推送远端。


---

## 5. `D214` 返工记录（2026-11-19，回应第 0 步核对 N1～N3 与验收报告退回意见，提交 `9fb7fcb4`）

### 5.1 N1：单一判定点收口至 `resolve/resolver.ts`

- **判定位置：** `compiler/src/resolve/resolver.ts` 的 `resolveTypeArgAsConstExpr(stack, a)` + `walkTypeArgList(stack, args)`（在 `checkTypeName` 的 `t.segArgs` 与 `CallExpr` 的 `e.typeArgs` 两处类型实参表入口调用，且对重复运行幂等）。
- **判定逻辑（完整感知作用域与遮蔽）：**
  1. `a.path.length === 1`（如 `Gn<K>`）：经 `lookupWithOwner(stack, head)` 查找绑定所在作用域——仅当 `owner === moduleScope && kind === "value-decl" && constNames.has(head)`（本模块 `ConstDecl` 或成员导入 `const`）时，将 `args[i]` 归一为 `{ kind: "TypeConstArg", expr: IdentExpr(head), span }` 并走 `walkExpr` 写入 `declKey`。内层类型形参（`fn f<K>`、`struct S<K>`）、外层常量形参（`const N`）或局部遮蔽（`val K`）的 `owner !== moduleScope`，均返回 `null`，保持原节点不被误当模块常量。
  2. `a.path.length === 2` 且 `kind === "type"`（`owner === prelude || owner === moduleScope`，如 `Gn<i8.MAX>`、`Gn<Limits.MAX>`）：查 `BUILTIN_CONST_MAP` 或 `assocConstNames`，命中即归一为 `TypeConstArg(FieldExpr(IdentExpr(head), member))`。
  3. `hit.kind === "module"` 且无歧义（如 `Gn<a.K>`、`Gn<case.a.K>`）：经 `paths.resolve(a.path)` 查得 `member.kind === "const"` 且 `rest.length === 0`，归一为左结合 `FieldExpr` 链并经 `walkExpr` → `classify` 写入 `declKey` 与 `declRefs`。
- **三方读法（全部只读 `TypeConstArg`，删光 5 处各自判定）：**
  1. **检查器（`decl_check/ctfe.ts`、`compat.ts`）：** 删掉 `evalConstArgKey` 与 `normalizeTy` 中 `case "TypeName"` 里的常量判断，`typeArgCompat` / `typeSame` 只看 `TypeConstArg`；`evalConstVal` 补全 `IdentExpr` 按 `identName(e)` 查表与 `FieldExpr` 按 `e.declKey` 查表以求值 `a.K`。
  2. **`sema/type_id.ts`：** 删掉 `substTypeExpr` 中 `hit?.kind === "TypeName"` 与 `canonicalTypeParts` 中 `case "TypeName"` 的常量判断，全部由既有 `TypeConstArg` 分支处理。
  3. **后端（`backend/js/gen.ts`）：** 删掉 `tsDictKeyOf` 与 `dictCode` 中 `case "TypeName"` 的常量判断，全部由既有 `TypeConstArg` 分支处理；`evalConstExpr` 补全 `identName(e)` 与 `FieldExpr.declKey` 查 `this.consts`。
- **修法性质：** **根本解决**（类型实参位是否常量只在 `resolver.ts` 判一次，下游零平行判据）。

### 5.2 N2 / N3 与 `D213` 补测

- **N2 覆盖：** `Gn<i8.MAX>`（点分内建常量）与 `Gn<a.K>`（模块限定常量）均由上述同一判定点完整支持，无不支持写法需另登台账；`s05`、`s11`、`s12` 全部 `run --fn good` pass。
- **新增语料：**
  - `compiler/tests/spec_corpus/E0515/E0515-P13.jn`：点分内建常量 `Gn<i8.MAX>`（`sizeof == 127`、`typeid == typeid<Gn<127>>()`、与 `Gn<127>` 互传）、类型形参遮蔽模块常量（`s01`/`s09`/`s10`）、类型集去重 `Gn<5> | Gn<K> | Gn<2>`（N3/`s06`）；
  - `compiler/tests/spec_corpus/E0515/E0515-P14/`：成员导入常量 `import case.a.{K, Gn}` 与模块限定常量 `a.K`（`s11`/`s12`），无 `// exec:` 豁免真执行（同步 `grammar-sync` 使 `GRAMMAR_CHECKLIST.md` 中 `ConstGenericParam`、`ConstArgExpr` 的 `jrt` 列升为 ✅）；
  - `compiler/tests/spec_corpus/E0343/E0343-P3.jn`：`D213` 约束位 `fn(i64) -> i64 | bool` 正例（`s13`）。

### 5.3 返工 G4 导出副本实测（`git archive 9fb7fcb4` vs `10ee04b7`）

1. **`node tools/regress.ts --full`：** **39 / 39** + `E16x`（1730 条 × 5 遍差异 0）全部通过（总耗时 98.3s）；`E23` / `E24` 健全性缺陷 0 / 0。
2. **`node tools/regress.ts --catalog`：** 出处 309 / 清单 309，一致。
3. **新种子 fuzz（`--n 3000 --seed 20261203 --show 0`）：** 种子 1630，变异体 2390，接受 381（干净 272），**健全性缺陷 0（内存）/ 0（类型）**，R5b = **0**。
4. **`patch_census.py`（vs `10ee04b7`）：** 7 列全 `+0`（总计 `S 51 / F 22 / T 6 / R 271 / W 104 / K 36 / G 9`）。
5. **`impact_scan.ts`（vs `10ee04b7`）：**
   - `library/`（含 `archive/`）、`benchmarks/`、既有语料：**0 变化**；
   - 新增接受（2）：`s05_dotted_builtin_const.jn`（`1→0`）、`s12_qualified_const/case.jn`（`4→0`）；
   - 新增拒绝（1）：`s05b_dotted_compat.jn`（`0→1`，`mk()` 中 `Gn<i8.MAX> { d: [] }` 的空数组长度 0 进入 `[127]u8` 字段 `d`，此前因 `i8.MAX` 未代入 `[N]u8` 漏检，现正确报 `E0345`；`take(mk())` 本身零诊断）；
   - 其他变化（1）：`s04_local_shadows_const.jn`（`1→2`，局部 `val K` 遮蔽模块常量 `K` 后不再误把 `Gn<K>` 当 `Gn<5>`）。
6. **撤回变异（4 刀全红）：**
   - **T1（`D213` `parseTypeFn` 改回 `parseReturnSpec()`）：** `E0343-P3` 红（`多 E0343, E0515`）；
   - **M_N1（`resolver.ts` 禁用 `resolveTypeArgAsConstExpr`）：** `E0515-P11`、`E0515-P13`、`E0515-P14` 全部转红；
   - **M_N2_dotted（`resolver.ts` 禁用点分内建/关联常量分支）：** `E0515-P13` 红（`多 E0345, E0340`）；
   - **M_N2_qual（`resolver.ts` 禁用模块限定常量分支）：** `E0515-P14` 红（`多 E0347, E0344, E0345`）。

- **状态：** **自检通过，待独立验收**（下一棒：`claude-acceptance`）。
