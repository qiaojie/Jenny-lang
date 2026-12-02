# `T-20261112-dropeff-inference` 独立验收报告（第 1 轮 G5）

- **任务 ID**：`T-20261112-dropeff-inference`（台账 `D133`：析构钩子效果 `DropEff` 计入效果推导）
- **分支 / 工作树**：`DropEff`（`/home/ubuntu/workspace/.worktrees/jenny/DropEff`）
- **对照基准 → 验收提交**：`cfec213f`（与 `develop` 的 merge-base）→ `008803fc`
- **验收方**：`agy-acceptance`（`Gemini 4 Carbon (High)`）
- **日期**：2026-12-02
- **验收结论**：**退回返工**（5 项阻断性根因问题 `B1`～`B5`：含 4 类健全性漏报/误报/跨包职责倒置缺陷与 5 刀撤回变异存活）

---

## 1. 确定性门禁与全量回归实测（导出副本 `/tmp` 隔离执行）

全部测试、扫描与变异实验均在 `git archive` 导出的临时副本（基准 `cfec213f`、当前 `008803fc`）上独立执行，验收后已清理全部 `/tmp` 副本。

| 门禁项 | 命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :-: |
| 预检门禁 | `node tools/preflight.ts --task T-20261112-dropeff-inference --base cfec213f` | `[PASS] 1`～`8` 全绿（`[SKIP] 9` 未触及 `formal/`），总耗时 95.1s | ✅ |
| 补丁指标普查 | `python3 docs/tests/patch_census.py <cur> <base>` | `S=67(+1) F=27(+0) T=9(+0) R=277(+0) W=125(+0) K=39(+0) G=10(+0)`；唯一增量为 `ownership_checker.ts:4978` 的 `e.op === "??"` 透传别名（与设计卡预测一致） | ✅ |
| 回测清单对账 | `node tools/regress.ts --catalog` | 出处 309 个 ID ↔ 清单 309 个 ID，一致 | ✅ |
| 全量回归 + CLI 双模 | `node tools/regress.ts --full --with-cli` | **44 / 44 项通过**（`E16` 2844 条：`run 2822/2822`、`gap 18`、`known 4`；`E16x` 2844 条 × 6 遍含 `--with-cli` 逐条起进程 **差异 0**，耗时 496.2s；总耗时 792.4s） | ✅ |
| 影响面扫描（默认） | `node tools/impact_scan.ts <base> <cur>` | 可比 6878 个文件：**相同 6878，新增拒绝 0，新增接受 0，其他变化 0**；仅当前有 159 个（本单新语料与基线探针） | ✅ |
| 影响面扫描（`--allow-vnext`） | `node tools/impact_scan.ts --allow-vnext <base> <cur>` | 可比 6878 个文件：**相同 6878，新增拒绝 0，新增接受 0，其他变化 0** | ✅ |
| 静默跳过对账 | `node tools/skip_gate.ts --census`（基准 vs 当前） | 单元 `2879 → 2928`（接受 `769 → 816`）；四类计数 **零新增**（`reported 144 / gated 37 / external 130 / capability 125`，被接受单元规则分布完全一致） | ✅ |
| 新种子差分模糊 | `node tools/fuzz.ts --n 3000 --seed 20280031 --show 0` | 语料种子 2488，变异体 2026（跳过 974），参考执行 438593 步；`R5b = 0`；接受 340（干净 242，未验证 98），**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0** | ✅ |

---

## 2. 设计偏离、用户裁定对齐与三件套核查

1. **用户裁定对齐**：
   - `Q1 = A`（栈闭包 `own` 捕获在构造点计入，`core/04` §5.4 第 6 行同批补“及栈闭包字面量”）：已按裁定落卷并实现，闭包体内环境盒绑定置 `mayLive = false` 不重复计入。
   - `Q2 = A`（尾逗号 `E0105` 提示另开小单）及 `D342`～`D346` 领号登记：与 `todo.md` §1、`docs/ledger/compiler.md` 一致，台账状态列满足只追加。
2. **设计卡 §10.10 三处偏离复核**：
   - **入口模块按 `posKey` 对齐 σ + 补齐遍 `withStampRollback`**：架构合理，单测 `D133-7` 与探针 `H14a/b`（配对 `m.jni` / `m.jn` 分别从双侧入口执行 `check`）实测均正确检出 `m.jn` 内的 `DropEff` `E0204` 且不污染 `E0114` 身份戳。
   - **`backfillEntryInst` 副作用提醒**：仅对 `entry.module` 按位置回填 `CallInst` 掩盖了 `scanExpr` 在非入口模块里漏传 `x.inst?.call` 的缺陷（见下文 `B2-③` 探针 `H09c`）。
3. **新增正例夹具检查期零诊断核查**：`E0204-P10`～`P25` 共 16 条正例均在 `spec_corpus` 中先经 `jenny check` 校验零诊断（13 条同时走 `driver` 执行，3 条 `// exec:` 豁免理由属实的驱动器跨包私有构造/泛型实参限制）。

---

## 3. 五维留出探针实测（34 个探针，检出 `B1`～`B4`）

按 [`acceptance_sop.md`](../rules/acceptance_sop.md) §3 在 `/tmp` 构造 5 个维度的独立留出探针（全部排除无关语法/模块配对报错干扰，确保单点证人纯净）：

| 维度 | 探针编号与场景 | 期望 | 实测诊断 | 结果 |
| :---: | :--- | :---: | :--- | :-: |
| **维 1（直接作用域）** | `H01a` 分支单侧移交（MaybeMoved） / `H01b` 双侧 `return own` | `E0204` / `[]` | `[E0204]` / `[]` | ✅ |
| **维 1（直接作用域）** | `H02a` `T ! E` 上 `?.` 失败出口边析构 `r` / `H02b` `T?` 上 `?.` 表达式内短路不误报 | `E0204` / `[]` | `[E0204]` / `[]` | ✅ |
| **维 1（直接作用域）** | `H03a` `mut v: Vec<Res>` 调 `v.clear()`（`drops(T)`） / `H03b` `v.push(own r)`（`drops(—)`） | `E0204` / `[]` | `[E0204]` / `[]` | ✅ |
| **维 1（直接作用域）** | `H04a` 栈闭包 `fn[own r]()` 构造点计入 / `H04b` 闭包内 `return` 不把外层 `r` 计入出口 | `E0204` / `[]` | `[E0204]` / `[]` | ✅ |
| **维 1（直接作用域）** | `H05a` `@tls static G: Res = mk()`（`--allow-vnext`） | `E0204` | `[E0204]` | ✅ |
| **维 1（消费丢弃）** | `H10d` 裸表达式语句 `own r`（`allow_effects = []`） | `E0204` | **`[]`（零诊断逃逸，`jenny run` 实跑输出 `drop`）** | ❌ **`B1`** |
| **维 1（消费丢弃）** | `H10e` 在 `own` 子表达式上只读投影 `return (own r).fd` | `E0204` | **`[]`（零诊断逃逸，`jenny run` 实跑输出 `drop`）** | ❌ **`B1`** |
| **维 1（消费解构）** | `M1` `val _: Res = own r` / `M3` `val (x, _) = own t`（`t: (i64, Res)`） / `M5` `val Box1 { v: _ } = own b` | `E0204` | **全部 `[]`（零诊断逃逸）** | ❌ **`B1`** |
| **维 2（成员导入/别名）** | `H06a` 泛型类型别名 `type MyAlias<U> = Box1<U>` 析构 / `H06b` `hold((1, mk()))` / `H06c` `hold((1, 2))` | `E0204` / `E0204` / `[]` | `[E0204]` / `[E0204]` / `[]` | ✅ |
| **维 3（泛型算符脱糖）** | `H07a` 对照 `a.eq(b)` vs **`H07b` `a == b`、`H07c` `a + b`、`H07d` `-a`、`H07e` `a[0]`、`H07f` `s[0] = own r`**（算符体内触发 `dropCalls: [T]`，`T = Res`） | 全部 `E0204` | `H07a` `[E0204]`；**`H07b`～`H07f` 5 种算符全部 `[]`（零诊断逃逸）** | ❌ **`B2`** |
| **维 2 vs 维 3（函数值）** | `H08a` 成员导入 `val cb: fn(own Res) -> void = hold` vs **`H08b` 模块限定 `val cb: fn(own lib.Res) -> void = lib.hold`** | `E0204` / `E0204` | `H08a` `[E0204]`；**`H08b` `[]`（零诊断逃逸）** | ❌ **`B2`** |
| **维 2 vs 维 3（关联调用）** | `H09a` `Holder.eat(123)` / `H09b` 入口 `lib.Holder.eat(123)` / **`H09c` 非入口子模块 `app/sub.jn` 调 `lib.Holder.eat(123)`**（纯 `i64`） | `[]` / `[]` / `[]` | `H09a` `[]`、`H09b` `[]`；**`H09c` 误报 `[E0204]`（拖入无关 `Res.drop`）** | ❌ **`B2`** |
| **维 3（限定名模式剩余）** | `H10b`/`H10c` `match p` 含 `own` 子绑定剩余 vs **`H10a` `if (own p) is lib.Pair.Two(n, _)` / `M6` `match own p { Pair.Two(x, _) -> ... }`** | `E0204`/`[]` vs `E0204` | `H10b`/`H10c` 正常；**`H10a` 与 `M6` 全部 `[]`（零诊断逃逸，`jenny run` 输出 `drop`）** | ❌ **`B1`** |
| **维 3（跨包 Gate 1b）** | `H11` 直接依赖 `mid` 定义公开类型 `mid.OuterWrap { inner: lib.Res }`（非重导出），`app` 授 `[package] IO` 但对 `mid` 边授 `[]` | `E0204` | **`[]`（Gate 1b 漏报）** | ❌ **`B4`** |
| **维 4（同名异源与遮蔽）** | `H12a` 本包纯 `struct Res` 与 `lib.Res` 并存用本包 `Res` / `H12b` 用 `lib.Res`；`M7a`～`M7c` 显式类型实参调用 | `[]` / `E0204` | `[]` / `[E0204]`；`M7a`/`M7b` `[]`、`M7c` `[E0204]` | ✅ |
| **维 5（`.jni`/`.jn` 与 Trait）** | `H14a`/`H14b` 配对单元从 `.jni` 与 `.jn` 双入口检查；`H15` `jenny_test` 对照；`H16a` 显式覆写 Trait 方法超界 `E0506` | `E0204` / `[]` / `E0506` | 全部符合预期 | ✅ |
| **维 5（Trait 默认体继承）** | **`H16b`** 上游纯包 `tr`（`allow_effects = []`）定义 `pub trait Sink { fn consume(own self) -> void {} }`，下游 `app`（`allow_effects = ["IO"]`）写 `impl Sink for WrapRes {}` | 在 `app` 的 `impl` 报 `E0506` | **未报 `E0506`，反而在上游纯包 `tr/pkg.jni:4` 错报 `E0204`！** | ❌ **`B3`** |

---

## 4. 独立撤回变异实验（6 刀，5 刀存活 `B5`）

按 [`acceptance_sop.md`](../rules/acceptance_sop.md) §4 在 `/tmp` 副本上对本单新增代码分支逐一单点撤回，每刀实跑 `node tests/sema/dropeff_tests.ts && node tools/spec_corpus.ts`（2844 条全量语料）后立即复原：

| 刀号 | 撤回位置与内容 | 对应设计/核对项 | `dropeff_tests` + 2844 条语料结果 | 判定 |
| :-: | :--- | :--- | :--- | :-: |
| `W1` | `ownership_checker.ts:1164`、`:4711`：删去 `T ! E` 上 `?.`（`OptChain`）失败出口边 `noteExitEdge` | 第 0 步 `R4`（`OptChain` 失败边） | **全绿存活（0 失败）** | ❌ **`B5`** |
| `W2` | `ownership_checker.ts:1855`：禁用句柄写借用 `st.placeCall`（`h.get_mut()?.f = v`）覆写旧值 `noteDrop` | 第 0 步 `R4`（`placeCall` 覆写） | **全绿存活（0 失败）** | ❌ **`B5`** |
| `W3` | `ownership_checker.ts:1325`：将 `CatchExpr` 临时值转发 `e.valueFromCond === true ? [e.cond, ...tails] : tails` 撤回为 `tails` | 第 0 步 `R5`（`CatchExpr` 临时值透传） | **全绿存活（0 失败）** | ❌ **`B5`** |
| `W4` | `effect_inferencer.ts:1945`：将 Gate 1b 析构边进 `std` 钩子的 `stdGrant` 回退撤回为 `undefined` | 第 0 步 `R2` / 设计卡 §10.3 | **全绿存活（0 失败）** | ❌ **`B5`** |
| `W5` | `ownership_checker.ts:2018`：删去解引用写穿 `*g = v`（`st.deref === true`）覆写路径上的 `{ kind: "deref" }` | 第 0 步 `R4`（`*deref` 写穿覆写） | **全绿存活（0 失败）** | ❌ **`B5`** |
| `W6`（对照） | `ownership_checker.ts:1302`：`phiMoved` 的 `mayLive` 由 `some` 改 `every` | 验证变异脚手架有效性 | **变红杀死**（`D133-3` + `E0204-N13` 失败） | ✅ |

---

## 5. 阻断性返工清单（按根因归并，禁逐形状打补丁）

### `B1` [Major / 健全性漏报]：未被移交接收位认领的 `own` 表达式与无 `own` 子绑定的消费解构静默清零 `mayLive`，漏计析构点

- **定位**：
  - `compiler/src/verify/ownership_checker.ts:4805-4818`（`case "own":`）
  - `compiler/src/verify/borrow_cfg/build.ts:459-466`（`ownHostStmt`）
- **根因**：
  1. `case "own":` 无条件执行 `this.ownPlace(e.inner)` → `this.markMoved(b)`（`b.mayLive = false`），但仅在 `e.drop === true` 或 `e.keep !== undefined` 时记 `noteDrop`。当 `own e` 位于非移交接收位（如裸语句 `own r`、只读字段/下标投影 `(own r).fd`、`if (own p) is ...` / `match own p` 被检值）时，无任何下游绑定接管所有权，值在当条语句/表达式出口运行期即被析构（`jenny run` 已实测触发 `Res.drop` 打印 `"drop"`），但静态推导因 `mayLive` 已置 `false` 而零记录。
  2. `ownHostStmt` 以 `keep.length > 0` 为生成条件：当消费解构（`val _: Res = own r`、`val (x, _) = own t`、`val Box1 { v: _ } = own b`、`if (own p) is Pair.Two(n, _)`、`match own p`）内没有任何 `own` 子绑定（仅含 `TrivialCopy` 绑定与 `_` 通配符）时，`keep` 为 `[]`，导致不产出剩余析构事实，被丢弃的 `Res` 分量完全漏计。
- **根本修法要求**：建立统一的“移出即须有去向（认领或析构）”不变量——凡经 `own` 移出的值（无论是左值绑定还是右值临时值），除被明确移交接收位认领的部分外，未被认领的整值或无 `own` 子绑定的消费解构剩余（`keep = []`）须统一记入析构点事实；禁止在 `IfExpr` / `ValStmt` / `FieldExpr` 上逐个拼语法形状特判。

### `B2` [Major / 健全性漏报 + 非入口误报]：`effect_inferencer.ts` 泛型算符脱糖、模块限定函数值、模块限定关联调用未统一走 `CallInst` / `genericCalls` 管道

- **定位**：
  - `compiler/src/verify/effect_inferencer.ts:824-845`（`recordOpOrMethodOnRecv`）及 `:995`、`:1003`、`:1010`、`:1160`、`:1162`
  - `compiler/src/verify/effect_inferencer.ts:1026-1029`（值位 `FieldExpr` 的 `a.kind === "mod"` 分支）
  - `compiler/src/verify/effect_inferencer.ts:941-983`（`CallExpr` 的关联函数分派与兜底分支）
- **根因**：
  1. `decl_check/operators.ts:342` 已在 `UnaryExpr`、`BinaryExpr`、`IndexExpr`、`AssignStmt` 上统一写入 `node.inst.call`，但 `recordOpOrMethodOnRecv` 只做 `addFullEdge`，从未向 `node.genericCalls` 登记带 `inst?.call` 的泛型边，导致所有泛型 `@operator`（`==`、`!=`、`+`、`-`、`[]`、`[]=`、`+=` 等）体内的 `dropCalls`（及 `boundCalls`）全部漏计（`H07b`～`H07f`）。
  2. 值位 `FieldExpr` 在 `a.kind === "mod"`（如 `val cb: fn(own lib.Res) -> void = lib.hold`）只加了 `addFullEdge`，漏掉与 `:1038` / `:1050` 对称的 `target.typeParams.length > 0` 保守 `genericCalls` 登记（`H08b`）。
  3. `CallExpr` 的 `:941` 只识别 `cal.target.kind === "IdentExpr"`（`Holder.eat(123)`），不识别模块限定关联调用 `lib.Holder.eat(123)`（`cal.target` 为 `FieldExpr`），落入 `:979` `allMethods` 兜底且漏传 `x.inst?.call`；在入口模块被 `backfillEntryInst` 偶然掩盖，在任何非入口模块直接触发 FC-5 全钩子误报（`H09c`）。
- **根本修法要求**：收敛 `CallExpr`（含 `mod.Type.fn`）与 `recordOpOrMethodOnRecv` 到同一条带 `inst?.call` 的泛型调用登记入口（同时确认 `sema/check.ts:289-297` 的 `collectInst` 已覆盖入口模块算符节点的 `inst.call`），并补齐值位 `mod.fn` 的 `genericCalls` 登记，保证维度 2（成员导入）与维度 3（模块限定/算符）完全同构。

### `B3` [Major / 跨包职责倒置 + `E0506` 漏报]：Trait 默认方法体内 `Self` 析构直接污染上游 Trait 声明包节点，且未核对继承默认体的 `impl` `E0506`

- **定位**：
  - `compiler/src/verify/effect_inferencer.ts:1440-1449`（`selfTypesOf`）、`:1477-1481`、`:1984-2004`（`E0506` 检查）
- **根因**：`selfTypesOf` 在扫描 `TraitDecl` 默认方法体时，直接遍历全包图内所有下游 `impl` 目标并把下游具体类型的 `drop` 钩子边挂到**上游 Trait 声明包的默认方法节点**上。导致上游零依赖纯包 `tr`（`allow_effects = []`）因下游包写了 `impl Sink for WrapRes {}` 而在 `tr/pkg.jni` 上错报 Gate 2 `E0204`；同时 `impl Sink for WrapRes {}` 因未显式覆写 `consume`（不在 `impl.members` 中），反而漏报 `E0506`（`H16b`）。
- **根本修法要求**：`TraitDecl` 默认方法体内的 `Self`（及 `Self.Assoc`）按参数化析构依赖（`dropCalls`）建模，不向上游 Trait 声明节点直接注入下游 `impl` 的钩子边；在调用点按接收者具体类型或 `boundCalls` 传播实例化，并在 `E0506` 检查阶段对 `impl Trait for Target` 未覆写的默认方法代入 `Self = Target`（及该 `impl` 的关联类型绑定）核对是否超出 Trait 声明包的允许效果集，超界时报在该 `impl` 声明处。

### `B4` [Major / 规范符合度缺陷]：直接依赖包定义的复合类型含私有跨包成员钩子时，Gate 1b 错查内层钩子包导致漏报 `E0204`

- **定位**：
  - `compiler/src/verify/effect_inferencer.ts:1656-1679`、`:1942-1961`
  - 规范依据：`docs/design/specs/core/04_errors_and_effects.md:333`（“`DropEff` 中的能力标签适用 §5.1 的两道门禁，**门禁 1 取持有方到提供该类型的直接依赖的边。私有成员的钩子也算**”）
- **根因**：当直接依赖包 `mid` 定义公开类型 `pub struct OuterWrap { inner: lib.Res }`（非门面重导出，`OuterWrap` 的 `declKey` 归属 `mid`）时，`app` 析构 `mid.OuterWrap` 只把最内层钩子 `lib.Res.drop`（`target.package = lib`）记入 `crossCallSites` / `dropEdges`；`app` 的 `[dependencies]` 只有 `mid = { allow_effects = [] }` 而无 `lib`，`edgeMap.get(lib)` 返回 `undefined` 直接放行（`H11`）。（若内层私有字段钩子在 `std` 且 `app` 授了 `std` 未授 `mid`，同样会错查 `std` 配额放行。）
- **根本修法要求**：在析构边元数据中保留该析构点所析构外层名义类型的提供包（及泛型实参各自分量的提供包），Gate 1b 对析构点引入的能力按“持有方 → 提供该被析构类型的直接依赖包”核对配额（门面 `pub import` 重导出仍归已登记的 `D344`）。

### `B5` [Major / 撤回变异存活]：补齐杀死 `W1`～`W5` 及 `B1`～`B4` 的独立证人用例

- **要求**：
  1. 为第 4 节存活的 5 刀（`W1` `T ! E` 上 `?.` 失败出口边及 `T?` 上 `?.` 正例对照、`W2` 句柄 `get_mut()?.f = v` 覆写、`W3` `CatchExpr` 成功值 `valueFromCond` 临时值认领正例、`W4` Gate 1b 析构边进 `std` 钩子的 `stdGrant` 配额拒绝、`W5` `*g = v` 解引用写穿覆写）逐一补齐语料或 `dropeff_tests.ts` 单测证人；
  2. 为 `B1`～`B4` 各补正反例证人（含维 2 vs 维 3 成对同构用例）；
  3. 返工自检时在导出副本上逐刀复跑撤回变异，确保 `W1`～`W5` 与 `B1`～`B4` 新增分支撤回均变红。

---

## 需留意事项（告知）

1. **任务日志行号与描述微调（返工更新日志时顺手修正）**：
   - [`T-20261112-dropeff-inference.md`](../log/tasks/T-20261112-dropeff-inference.md) 防线表 `FC-10` 标 `ownership_checker.ts:1290`（函数头），实际 `slot.mayLive = alts.some(...)` 在 `:1302`；
   - `FC-15` 说明写“投影路径选不中成员即 gap”，实际 `effect_inferencer.ts:1595` 为退回整个基类型 `t` 保守多计（代码实现合理，日志措辞对齐即可）。
2. **后续合入 `develop` 的单行统计冲突预告**：当前主仓 `develop`（`9ec7f5e6`）已合入 `S2.7`，与本分支在 `docs/design/specs/tests/regression_catalog.md` 的 `E16` 语料总数行存在 1 行计数冲突，未来验收通过合流时按实测总数合并即可，无源码冲突。

---

## 流程摩擦

1. **`tools/preflight.ts` 工作目录敏感**：在主工作区目录下以绝对路径执行 `node /path/to/worktree/tools/preflight.ts` 时，`preflight.ts` 按 `process.cwd()` 读取 `git` 仓库而非脚本所在工作树，导致误扫主工作区 `develop` 提交；切入目标工作树目录执行后一次通过。
2. **实施线自检模糊测试种子未登记 `fuzz_seeds.json`**：实施线在任务日志中使用了自选种子 `1202133`，但未从 `docs/tests/fuzz_seeds.json` 的 `next_seed` 递增分配登记。本轮验收已使用规范分配种子 `20280031` 登记入 `allocations`（推进 `next_seed` 至 `20280032`），并顺手将 `1202133` 记入 `historical_used_seeds` 防止后续复用撞号；返工复验自检请从 `fuzz_seeds.json` 的 `next_seed` 规范领号。
