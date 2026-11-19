# 任务日志：T-20261119-d193-backend-typeset-cand

- **任务：** `T-20261119-d193-backend-typeset-cand`（后端类型集候选改为完整类型，台账 `D193`）
- **分支 / 起点：** `fix-1118` @ `efa7b322`
- **执行者：** `antigravity-noen`
- **提交：** `782e22d4`（`feat(compiler)`）
- **状态：** 自检通过，待独立验收

---

## 0. 第 0 步：设计说明（基准 `HEAD = efa7b322`）

### 0.1 候选表示与键的定义

当前 `compiler/src/backend/js/gen.ts:670-722` 的 `getTypeParamCandidates(tp)` 已调用 `sema/type_id.ts:663` 的 `canonicalTypeParts(c, qCtx)` 计算完整类型排序键 `sortKey = "${pkgModKey}::${canonicalKey}"` 并按它去重与排序（与检查器 `next/01 §3.3` / `P-17 §2.4 规则 4` 同一套键），但末尾（`:713-721`）丢弃了 `c: TypeExpr`，只返回头名 `string[]`，导致 `W<i64>` 与 `W<bool>` 在下游退化成两个 `"W"`，`TypeQueryExpr` 按头名重建无实参的 `W` 而使 `evalLayout` 返回 `null`（报 unrunnable）。

**改造方案：** 引入轻量只读结构 `TsCand`（仅在 `gen.ts` 内，不新增模块级状态或旁注表）：

```ts
interface TsCand {
  /** 排序与去重键：复用 sema/type_id.ts 的 canonicalTypeParts → `${pkgModKey}::${canonicalKey}`，不另造一套 */
  readonly sortKey: string;
  /** 展开类型别名后的完整 TypeExpr：直接送入 evalLayout / evalTypeId，不再按头名重建 */
  readonly type: TypeExpr;
  /** 运行期字典匹配名：与 gen.ts:dictCode + jrt.ts:dictOfInst 产出的 TypeDict.name 严格同构（如 "i64"、"W<i64>"、"W<bool>"、"[2]i64"） */
  readonly dictKey: string;
  /** 类型头名：用于按属主名/标量名分派的消费点（与改动前 string 候选值一致） */
  readonly head: string;
}
```

- `sortKey` 直接沿用现有 `canonicalTypeParts(c, qCtx)`，与检查器同一真值源，不另造键。
- `dictKey` 由 `gen.ts` 内纯函数 `tsDictKey(c: TypeExpr)` 生成，与 `dictCode`（`gen.ts:3256-3304`）和 `jrt.ts:dictOfInst`（`:1644-1664`）的 `TypeDict.name` 规则 1-to-1 对齐（标量 `isize`/`usize` 归一为 `i64`/`u64`；泛型 `TypeName` 为 `${nm}<${args.join(",")}>`；数组 `[len]elem`；切片 `[]<elem>`；可空 `T?<inner>`；元组 `tup<...>`；引用 `${head}<inner>`；`dyn ...`）。对所有非泛型类型，`dictKey === head`。

### 0.2 `gen.ts` 全部调用点逐一改法（共 14 处）

| # | 位置（`gen.ts`） | 现状 | 改法 |
| :-: | :--- | :--- | :--- |
| 1 | `FnCtx.typeSetParams` (`:182`, `:1312`, `:1008`, `:1630`, `:1755`) | `ReadonlyMap<string, readonly string[]>` | 改为 `ReadonlyMap<string, readonly TsCand[]>` |
| 2 | `getTypeParamCandidates` (`:670-722`) | 算出 `sortKey` 后丢弃 `c`，返回 `string[] \| null` | 返回 `TsCand[] \| null`，保留 `{ sortKey, type: c, dictKey: this.tsDictKey(c), head }` |
| 3 | `emitTypeSetSwitch` (`:725-740`) | 接收 `cands: readonly string[]`，回调参数 `candType: string` | 接收 `cands: readonly TsCand[]`，回调参数 `cand: TsCand` |
| 4 | `coerce` 标量/数组元素收窄 (`:795-801`, `:813-819`) | `SCALARS.has(c)`、`rt.coerce(..., cand, ...)` | 改读 `cand.head`（泛型实例不在 `SCALARS`） |
| 5 | `defineMethod` / `defineOperator` (`:1228-1244`) | `tsCands` / `implTsCands` 下发 `string[]`（头名） | 下发 `cands.map((c) => c.dictKey)`（完整字典名，如 `["W<bool>", "W<i64>"]`） |
| 6 | `emitFn` 参数标量快路径 (`:1417-1418`) | `tsCands.every((c) => SCALARS.has(c))` | 改为 `tsCands.every((c) => SCALARS.has(c.head))` |
| 7 | `UnaryExpr` (`:2598-2600`) | `rt.unopForType(cand, ...)` | 改为 `cand.head` |
| 8 | `CastExpr` (`:2690-2692`) | `rt.cast(..., cand, ...)` | 改为 `cand.head` |
| 9 | **`TypeQueryExpr` (`:2721-2728`，D193 核心)** | 用头名重建 `{ kind: "TypeName", path: [cand], segArgs: [[]] }` 后调 `evalTypeId` / `evalLayout` | **直接传入 `cand.type`** 给 `evalTypeId(cand.type, qCtx)` 与 `evalLayout(cand.type, qCtx)`；`W<i64>` 与 `W<bool>` 各自求得真实 `size` / `align` / `typeid` |
| 10 | `BinaryExpr` (`:3026-3028`) | `rt.binopForType(cand, ...)` | 改为 `cand.head` |
| 11 | `staticPath` / `assocConstCodeForType` (`:3058`) | `assocConstCodeForType(cand, ...)` | 改为 `cand.head`（标量常量与非特化属主常量不变） |
| 12 | `tsIndexArg` (`:3360-3383`) | 子集转发表按 `cands.indexOf(c)` 比字符串；运行期折算 `rt.tsIndexOfName(dc.name, cands)` | 子集转发表改按 **`cands.findIndex((x) => x.sortKey === c.sortKey)`**（区分 `W<i64>` 与 `W<bool>`）；运行期折算传 `cands.map((c) => c.dictKey)` |
| 13 | `CallExpr` 静态关联函数 (`:3523-3525`) | `rt.callStatic(cand, ...)` | 改为 `cand.head` |
| 14 | `CallExpr` 方法调用 (`:3585-3587`) | `rt.callForType(cand, ...)` | 改为 `cand.head`（`jrt` 仍按接收者值的运行期 `RPat` 选 impl，行为不变） |

### 0.3 `jrt.ts` 一侧与 `evalLayout` / `evalTypeId` 入口

- **`evalLayout` / `evalTypeId` 入口：** 均位于 `compiler/src/sema/type_id.ts`，本就接收完整 `TypeExpr` 与 `qCtx = this.queryCtx()`（`gen.ts:2748-2753` 非类型集路径已直接这样调，可正确处理 `W<i64>`、`W<bool>` 等泛型实例的字段替换与布局/哈希计算），无需改动 `sema/type_id.ts`。
- **`jrt.ts` 一侧：**
  - `dictOfInst`（`jrt.ts:1652-1654`）产出的 `TypeDict.name` 已经是完整实例名（如 `"W<i64>"`、`"W<bool>"`）；`tsLead`（`jrt.ts:3429-3449`）直接把 `d.name` 交给 `tsIndexOfName(dn, c)`。
  - 仅需在 `jrt.ts:1703-1708` 的 `tsIndexOfName(name, candidates)` 中，把原先只对整串做的 `isize → i64` / `usize → u64` 归一扩成对串内独立词边界的归一（`name.replace(/\bisize\b/g, "i64").replace(/\busize\b/g, "u64")`），使嵌套形式如 `"W<usize>"` 也能精确命中 `"W<u64>"`。
  - `callForType` / `unopForType` / `binopForType` / `cast` / `callStatic` 均无需改动。

### 0.4 风险评估与候选序不变性证明

- **风险：** 若候选序改变，已生成的 `__ts_<T>` 下标、子集转发表 `__map_U_T` 与 `tsCands` / `implTsCands` 可能错位。
- **不变性证明：**
  1. `getTypeParamCandidates` 的去重键与排序键完全保持原有的 `sortKey = "${pkgModKey}::${canonicalKey}"`（`canonicalTypeParts(c, qCtx)`）与严格相同的字典序比较器（`gen.ts:711-720`）；
  2. 因此，对任意程序（包括标量集 `i32 | i64`、名义集 `A | B`、混合集 `W<i64> | i64`、同头多实例集 `W<i64> | W<bool>`），候选集合元素个数与每个候选的序号 `0..n-1` 与改动前**数学恒等**；
  3. 对所有不含泛型实参的既有候选，`cand.dictKey === cand.head === 旧 typeName`，生成的 `tsCands`、`implTsCands`、`__map_*` 与 `switch` 分支与改动前逐字一致；
  4. 对含同头多实例的候选（`W<i64> | W<bool>`），改动前 `candidates` 是两个 `"W"`，`tsIndexOfName("W<i64>", ["W", "W"])` 必然失配回退到 `0`；改动后 `candidates` 为 `["W<bool>", "W<i64>"]`，两个实例各自命中准确下标 `0` 与 `1`。

### 0.5 拟新增用例（核对通过后先红后绿）

1. `sizeof<T>()`：`T: W<i64> | W<bool>`，分别以 `W<i64>`（`size = 8`）与 `W<bool>`（`size = 1`）调用并断言各自值不等且精确等于 `sizeof<W<i64>>()` / `sizeof<W<bool>>()`；
2. `alignof<T>()`：同上，断言 `alignof` 分别得 `8` 与 `1`；
3. `typeid<T>()`：同上，断言 `id<W<i64>>() != id<W<bool>>()` 且分别等于 `typeid<W<i64>>()` / `typeid<W<bool>>()`；
4. 子集转发：`fn outer<U: W<i64> | W<bool>>()` 调用 `fn inner<T: W<bool> | W<i64> | i64>()`，断言 `__map_U_T` 转发后 `sizeof<T>()` 仍精确区分 `8` 与 `1`。


### 0.6 验收核对意见（2026-11-19）与 §0.4 修订

验收线核对通过核心定位与 14 处调用点，提出两项修改要求（均已落实）：

1. **M1（§0.4 第 3 条修正）：** 可空、切片、元组等复合候选原先的 `head` 记为 `opt<i64>` / `[]i64` 等，而 `jrt` 运行期字典名为 `T?<i64>` / `[]<i64>`，旧实现在运行期分派时失配并静默回落到 `0`；改为完整字典名后会命中真实分支。因此“既有候选名字不变”对复合候选不成立。要求：在导出副本上打点跑既有语料、`benchmarks/`、`library/`，列出前后分派不同的调用；补复合候选正例；若已有程序分派变化，先停下报告。
2. **M2（平行定义守卫）：** `tsDictKeyOf` 是 `jrt` 字典命名规则在后端的第二份平行定义；要求新增逐类型形态单元测试断言两边名字严格相等，并在修法性质表中如实写明。

---

## 1. G2 先红后绿（基准 `efa7b322` 跑红记录）

在未修改任何编译器代码前新增用例：
- `compiler/tests/spec_corpus/E0515/E0515-P10.jn`（`mode: run`，`// exec: driver 泛型函数驱动合成不出实参（good 已真执行）`）：覆盖同头多实例 `W<i64> | W<bool>` 的 `sizeof` / `alignof` / `typeid`、子集转发 `outer_sz<U: W<i64> | W<bool>>` → `inner_sz<T: W<bool> | W<i64> | i64>`，以及复合候选 `i64? | (i64, bool) | [2]i64`。
- `compiler/tests/runtime/exec_tests.ts`（第 80 项）：覆盖 `W<i64> | W<bool>`、`W<usize> | W<bool>`、子集转发与复合候选 `i64? | (i64, bool) | [2]i64`。

基线 `efa7b322` 实测跑红：
- `cd compiler && node src/jenny.ts check tests/spec_corpus/E0515/E0515-P10.jn`：0 诊断（检查器接受）；
- `cd compiler && node src/jenny.ts run tests/spec_corpus/E0515/E0515-P10.jn --fn good`：`✗ good：unrunnable  类型集候选无静态布局`；
- `cd compiler && node tests/runtime/exec_tests.ts`：第 80 项红 `Unrunnable: 类型集候选无静态布局`。

---

## 2. G3 实施、M1 打点对账与修法性质

### 2.1 代码改动（提交 `782e22d4`）

- `compiler/src/backend/js/gen.ts`：
  - 新增导出接口 `TsCand { sortKey, type, dictKey, head }` 与导出纯函数 `tsDictKeyOf(r, resolveName, evalArrLen)`；
  - `getTypeParamCandidates`、`FnCtx.typeSetParams`、`emitTypeSetSwitch` 及全部 14 处调用点改为 `TsCand`；
  - `TypeQueryExpr` 直接把 `cand.type` 传入 `evalLayout` / `evalTypeId`；
  - `tsIndexArg` 子集转发表改按 `sortKey` 匹配，运行期折算及 `defineMethod` / `defineOperator` 下发 `cands.map(c => c.dictKey)`。
- `compiler/runtime/jrt.ts`：
  - `tsIndexOfName`（`:1703`）将 `isize`→`i64`、`usize`→`u64` 归一扩至词边界（`/\bisize\b/g`、`/\busize\b/g`），支持 `W<usize>` 等嵌套实例。
- `compiler/tests/runtime/exec_tests.ts`：
  - 新增第 81 项（M2 守卫单测）：逐一构造 18 种类型形态（`i64`、`isize`、`usize`、`S`、`W<i64>`、`W<bool>`、`W<usize>`、`[2]i64`、`[]i64`、`(i64, bool)`、`i64?`、`fn(i64) -> bool`、`dyn Tr`、`heap i64`、`handle S`、`handle(own) S`、`borrow S`、`borrow(mut) S`），断言 `tsDictKeyOf` 与 `jrt` 实际 `TypeDict.name` 逐字一致，且 `rt.tsIndexOfName(name, ["__dummy__", got]) === 1`。

### 2.2 M1 导出副本打点对账结果（已停下报告并获用户 2026-11-19 放行）

在临时导出副本（基线 `efa7b322` vs 现实现 `gen.ts` + `jrt.ts`）中对 `jrt.ts` 的 `tsIndexOfName` 与 `tsIndexOf` 打点，全量运行 `spec_corpus --strict`、`jrt_tests`、`exec_tests`（基线用例）、`ownership_tests`、`view_tests`、`ref_exec`、`op_method_parity`、`benchmarks/` 与 `library/`：

| 范围 | `tsIndexOfName` 调用数（BASE / CUR） | `tsIndexOf` 调用数 | 候选串变化数 | 分派序号（`res`）变化数 |
| :--- | :---: | :---: | :---: | :---: |
| `spec_corpus --strict` | 132 / 132 | 0 | 102（含 `ref_exec`） | **8** |
| `ref_exec` | 35 / 35 | 0 | （计入上行） | **2** |
| `jrt_tests` / `exec_tests`（基线）/ `ownership_tests` / `view_tests` / `op_method_parity` | 0 / 0 | 0 | 0 | **0** |
| `benchmarks/` + `library/` | 0 / 0 | 0 | 0 | **0** |
| **合计** | **167 / 167** | **0** | **102** | **10** |

**10 次分派序号变化明细：**
- `compiler/tests/spec_corpus/E0339/E0339-P39.jn`（`fn g<T: W<i64> | V>`，`spec_corpus` 4 次 + `ref_exec` 1 次 = 5 次）：BASE `tsIndexOfName("W<i64>", ["V", "W"]) -> 0`（失配静默回落 `V`）→ CUR `tsIndexOfName("W<i64>", ["V", "W<i64>"]) -> 1`（正确命中 `W<i64>`）；
- `compiler/tests/spec_corpus/E0339/E0339-P40.jn`（`fn f<T: W<i64> | V2>`，`spec_corpus` 4 次 + `ref_exec` 1 次 = 5 次）：BASE `tsIndexOfName("W<i64>", ["V2", "W"]) -> 0`（失配静默回落 `V2`）→ CUR `tsIndexOfName("W<i64>", ["V2", "W<i64>"]) -> 1`（正确命中 `W<i64>`）；
- 两条用例在 CUR 下的最终返回值与断言均不变（仍 pass）；已有程序中无复合候选触发分派变化。已按 M1 要求停下向用户报告，用户于 2026-11-19 确认放行。

### 2.3 修法性质表

| 改动点 | 性质 | 说明 / 退役或守卫条件 |
| :--- | :--- | :--- |
| `gen.ts` `getTypeParamCandidates` / `FnCtx.typeSetParams` / `emitTypeSetSwitch` / `TypeQueryExpr` / `tsIndexArg` 改为保留完整 `TypeExpr` 的 `TsCand` | **根本解决** | 彻底消除后端把类型集候选截断为头名导致的布局丢失与同头多实例冲突，与检查器 `D189` 同根收口 |
| `jrt.ts` `tsIndexOfName` 词边界归一 `isize`/`usize` | **根本解决** | 使嵌套泛型实例 `W<usize>` 与 `W<u64>` 在运行期字典匹配一致 |
| `gen.ts` `tsDictKeyOf` 生成运行期字典名 | **平行定义（M2 明确登记）** | 与 `jrt.ts` 的 `TypeDict.name` 命名规则为两端平行定义（后端编译期产出静态候选表，不直接实例化 `jrt` 运行时）；已由 `exec_tests.ts` 第 81 项（18 种类型形态逐一比对）锁定同构防漂移；后续若抽公共命名模块可统一收口 |

---

## 3. G4 导出副本全量验证（`git archive 782e22d4` vs 基线 `efa7b322`）

以下全部数字均为提交态 `782e22d4` 导出副本上的实测值：

1. **`node tools/regress.ts --full`：** **39 / 39** + `E16x` 全部通过（总耗时 96.1s）：
   - `E1` grammar-check ✅（四方一致，零漂移）
   - `E16` spec_corpus ✅（共 1710 条：run 1654/1654 通过；gap 52；known 4）
   - `E16x` cross-check ✅（1710 条 × 5 遍差异 0）
   - `E19` typecheck ✅（tsc 0 错误）
   - `E20` exec_tests ✅（81 passed）
   - `E23` ref_exec ✅（健全性缺陷 0/0）
   - `E24` fuzz（seed=1, n=1000）✅（健全性缺陷 0/0）
   - `E27`/`E28`/`E29` 健全性矩阵 ✅（异常 0）
   - `E32` 转换网格 v2 ✅（3143 格：正向 2483/2483，负向 660/660）
   - `E33` R15 探针 ✅（计分 1145 条：符合 1145，不符 0）
   - `E34` 能力缺口门禁 ✅（新发现 0）
   - `E36` typeOf 写入冲突 ✅（冲突 0）
   - `E37` 状态登记守卫 ✅（15 项一致）
2. **`node tools/regress.ts --catalog`：** 覆盖校验：出处 309 个 ID，清单 309 个 ID，一致。
3. **新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 20261198 --show 0`）：**
   - 种子 1612；变异体 2368（跳过 632）；参考执行累计 367218 步；
   - 变异后不可达语句变多的变异体 **0**（R5b）；
   - 差分：接受 351（干净 258，未验证 93，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 2017。
4. **`patch_census.py`（7 列全报，`782e22d4` vs `efa7b322`）：**
   - `../runtime/jrt.ts`：`S 0 / F 0 / T 0 / R 58 / W 0 / K 4 / G 0`（全列 +0）
   - `backend/js/gen.ts`：`S 9 / F 4 / T 0 / R 54 / W 13（+1） / K 10 / G 1`（`W +1` 为新增 `tsDictKeyOf` 对 `TypeExpr.kind` 的静态分派 `switch`）
   - **合计：** `S 51 / F 22 / T 6 / R 271 / W 104（+1） / K 36 / G 9`
5. **`impact_scan.ts`（`efa7b322` vs `782e22d4`）：**
   - 当前树 3662 个文件；可比 3661 个；只在当前有 1（`compiler/tests/spec_corpus/E0515/E0515-P10.jn`）；只在基准有 0；内容不同 0；
   - 结果：**相同 3661；新增拒绝 0；新增接受 0；其他诊断变化 0**。
6. **回退变异验证（均在临时 `git archive 782e22d4` 副本上执行）：**
   - **变异 1（回退 `TypeQueryExpr` 传完整 `cand.type`）：** 将 `gen.ts:2784` `evalLayout(cand.type, qCtx)` 改为头名重建 `evalLayout({ kind: "TypeName", path: [cand.head], segArgs: [[]], span: cand.type.span }, qCtx)` → 运行 `E0515-P10.jn --fn good` 转红：`✗ good：unrunnable  类型集候选无静态布局`。
   - **变异 2（回退 `tsIndexArg` 下发 `dictKey`）：** 将 `gen.ts` 中 `cands.map((c) => c.dictKey)` 改为 `cands.map((c) => c.head)` → 运行 `E0515-P10.jn --fn good` 转红：`✗ good：fail  assert 失败 @tests/spec_corpus/E0515/E0515-P10.jn:21:3`；`exec_tests.ts` 同步在 `F_t__sz` 转红。

---

## 4. G5 交接

- **状态：** **自检通过，待独立验收**（下一棒：`claude-acceptance`）。
- **已更新文档：** 本日志、交接单 [`docs/handoff/T-20261119-d193-backend-typeset-cand.md`](../handoff/T-20261119-d193-backend-typeset-cand.md)（文末“完成情况汇总”）、台账 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)（`D193` 标为“已修，待独立验收”）。
- **未触碰工作区既有修改：** `jenny.code-workspace` 保持原样未暂存；未推送远端。
