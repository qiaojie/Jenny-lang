# 任务日志：`T-20261204-p38-2-jrt-oracle-and-formal`（`P-38` 第 2 步收官：`P38-2`）

- **交接单：** [`docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md`](../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)
- **落地提案：** [`P-38 v2.2`](../../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)（第 2/2 步收官，落实 `P38-Q16=A`、§4.2、§5 四张微矩阵、附录 A.9 双轨探针与 §7.2 `P38-2`）
- **工作分支：** `orch/T-20261204-p38-2-jrt-oracle-and-formal`
- **基准 `HEAD`：** `a6f1c52b`（对照基准 `develop` @ `9fc3d58f`，已含 `P38-1` 合并提交 `039a3669`）
- **当前阶段：** 编码实现完成（🔎 自检通过，待独立验收）
- **关联台账与规划：** 清零 [`docs/ledger/formal.md#fm2`](../../ledger/formal.md#fm2)（已修，待独立验收）；新登记 [`D378`](../../ledger/compiler.md#d378) 与 [`G-54`](../../ledger/spec_gap_ledger.md)；同步完成 [`docs/plan/todo.md`](../../plan/todo.md) §4.2 `Phase 1.1-G4a`（编码知识包同步刷新，待独立验收）。
- **第 0 步基线实测（`a6f1c52b`，只读探针）：**
  - `node --version`：`v26.12.1`；`cd formal && PATH="$HOME/.elan/bin:$PATH" lake --version`：`Lake 5.0.0` / `Lean 4.35.0`；
  - `cd compiler && node tools/formal_diff.ts`：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
  - `node tools/formal_check.ts check --mode static`：`PASS`（12 个 `.lean` 文件，0 `sorry` / `axiom` / `native_decide`）；
  - `grep -rn "FaultCode" compiler/tests/spec_corpus/`：`0` 处命中；
  - `docs/orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json`：已占 `180747000`～`180747007`，号段 `[180747000, 180748000)`，与全局 `docs/tests/fuzz_seeds.json` 无交集。

---

## §0 结构设计卡（按 `implementation_sop.md` §4.2 与交接单 §0）

### 0.1 全触点扫描与零平行状态表 / 零模块级状态确认

按 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) 逐层扫描全部触点，**确认零新增平行状态表、零按裸名索引的第二张表、零新增模块级可变状态（`E37` `state_reset.ts` 无需新增复位条目；`jrt` 标签树状态全部挂在 `Runtime` 实例与各底层载体对象上）**：

| 工作流 | 触点文件与实测位置（`a6f1c52b`） | 改造要点 |
| :--- | :--- | :--- |
| **W1. 故障码登记与生成物** | `docs/design/specs/next/08_diagnostics_registry.md` §4、`library/builtin/marker.jni:102-119`、`compiler/src/sema/builtin_sync.ts:640`、`compiler/src/diagnostics/registry.gen.ts`、`compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts`、`docs/design/specs/next/10_builtins_index.md`、`compiler/tests/diagnostics/run_tests.ts:52`、`compiler/tests/builtins/run_tests.ts:770-820,1568` | ① 在 `next/08` §4 新增可恢复运行期故障 `EXCLUSIVE_VIOLATION`（26→27），跑 `diag-sync` 生成 `registry.gen.ts`；② 在 `marker.jni` `FaultCode` 新增 `ExclusiveViolation`（16→17），核对 `builtin_sync.ts:640` 映射，跑 `builtin-sync` 生成内建产物；③ `JN_GC_FATAL_FAULT_CODES` **不改**（`EXCLUSIVE_VIOLATION` 为可恢复级，`jrt_tests.ts:6059` 保持绿）；④ 更新 `diagnostics/run_tests.ts`（26→27 + `PANIC_LEVELS.EXCLUSIVE_VIOLATION === "可恢复"`）与 `builtins/run_tests.ts`（穷尽 `match` 增 `ExclusiveViolation` 分支、T30 计数 16→17） |
| **W1. `jrt` 独占标签树与后端** | `compiler/runtime/jrt.ts`、`compiler/runtime/arena_rt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/js/run.ts:350,405,995-1008`、`compiler/src/backend/js/corpus.ts:208-221`、`compiler/tools/ref_exec.ts:81-95`、`compiler/tests/runtime/{jrt_tests,exec_tests,fuzz_ops_tests}.ts` | 见 §0.2 详细设计卡（4 类载体、`ExclTagNode` 仙人掌栈、重挂父节点、`rt.demote`、`dynOf`、`stackFn`、`for x in m`、故障拆除全路径、`driveEx` 探针顺序修复、零泄漏审计、`corpus.ts#isBad` 与 `fuzz.ts` 接入） |
| **W2. 四微矩阵与 A.9 语料** | `compiler/tests/spec_corpus/{E0106,E0114,E0202,E0203,E0205,E0207,E0325,E0345,E0513,E0515,E0519,W0304}/`、`compiler/tests/runtime/exec_tests.ts`、`docs/design/specs/tests/35_k0_axiom_examples.md`、`docs/design/specs/tests/regression_catalog.md` | 见 §0.3 逐项缺口审计；所有新增 `spec_corpus` 文件保持单分支、单目的、可归因，更新 `35_k0_axiom_examples.md` 与 `regression_catalog.md` |
| **W3. 形式化预言机（`E42`）** | `formal/JennyCore/Predicates.lean`、`formal/Main.lean`、`formal/tools/audit_axioms.lean`、`formal/vectors/f1_predicates.json`、`compiler/tools/formal_diff.ts:50-120`、`docs/ledger/formal.md#fm2` | 见 §0.4 详细设计（`STy.mutSlice` / `STy.mutDyn`、第 16 槽位 `isExclusiveView`、新增矩阵格与定理、`audit_axioms.lean` 全量审计、`formal_check.ts sync` 重导、`formal_diff.ts` 16 槽位对齐、关闭 `FM2`） |
| **W4. 编码知识包与提案收尾** | `.agents/skills/jenny-coding/SKILL.md`、`.agents/skills/jenny-coding/references/memory_domains.md`、`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`、`benchmarks/eval/jenny_syntax_card.md`、`docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md`、`docs/design/specs/proposal/README.md`、`docs/plan/todo.md` §4.2 | 见 §0.5 清理清单；合并吸收 `Builtin-Prep-1`～`3` 与 `P-38` 全部定型规则，同步更新提案与 `todo.md` 状态 |

#### 知识包旧写法逐文件清理检索口径（供验收线同口径复核）

- **检索目录：** `.agents/skills/jenny-coding/`、`benchmarks/eval/jenny_syntax_card.md`
- **检索正则：**
  - `mut [a-zA-Z_][a-zA-Z0-9_]*:\s*\[\]`（旧 `mut s: []T` 可写切片形参）
  - `as_slice\(\)` / `new stack` / `split_at\b` / `SlotBuf` / `FaultCode` / `slice_mut` / `mut \[\]`（切片读写与内建方法变更点）
  - `\bi64\b.*(len|cap|index|count)` 或 `usize` / `isize`（`Builtin-Prep-1..3` 全线 `isize` 检查）
  - `var\s+[a-z_]+\s*=\s*.*\.as_slice\(`（旧切片写元素反模式）
  - 独立裸块 `{ val ... }`（确认无误导性裸块示例）
- **基线扫描命中（`a6f1c52b` 实测）：**
  - `.agents/skills/jenny-coding/SKILL.md`：需刷新切片规则、`mut`/`own` 前置、`isize`、内建方法、缩窄独占借用写法；
  - `.agents/skills/jenny-coding/references/memory_domains.md:13,18,27,109,114,117`：仍写 `[]T` 可借写、`new stack` 产 `[]T` 等旧口径；
  - `.agents/skills/jenny-coding/references/builtins_and_stdlib.md:9-60,92`：缺 `Builtin-Prep-1..3` 新方法与 `P-38` `mut []T` 方法（`as_mut_slice`/`slice_mut`/`split_at_mut`）及 `FaultCode.ExclusiveViolation`；
  - `benchmarks/eval/jenny_syntax_card.md:12,22,28,30`：仍含旧切片与参数写法。

---

### 0.2 `jrt` 独占借用标签树（Cactus Stack）预言机与故障拆除设计卡

#### 1. 核心数据模型（零模块级状态，`E37` 洁净）

传统线性标签栈在遇到“函数返回重借视图、`split_at_mut` 独立释放两个分量、`while` 游标步进 `cur = t`、外层先释放内层后释放”时会遇到 LIFO 失配或栈深度 O(N) 增长。本设计在 `jrt.ts` 中采用 **仙人掌栈（ExclTagNode 父子树 + 释放重挂父节点）**：

```ts
interface ExclCarrier {
  readonly kind: "buf" | "rec" | "arena_chunk" | "cell";
  roots: ExclTagNode[]; // 直接挂在本载体上的顶层存活借用标签（通常 0～2 个）
}

interface ExclTagNode {
  readonly id: number;              // Runtime.nextExclTagId 全局单调递增
  readonly carrier: ExclCarrier;    // 所属底层载体
  readonly kind: "mut" | "read";    // 独占标签 | 只读降级冻结标签
  readonly lo: number;              // 区间下界 [lo, hi)，整载体（如 mut dyn）用 [0, Infinity)
  readonly hi: number;              // 区间上界
  readonly wholeCarrier: boolean;   // mut dyn / 整宿主锁，恒与任意区间冲突
  parent: ExclTagNode | null;       // 父借用标签；null 表示直挂 carrier.roots
  children: ExclTagNode[];          // 从本标签派生出的子借用标签
  alive: boolean;                   // 释放后置 false（防悬垂标签滞留复用）
  readonly site: Site;
}
```

- **4 类底层载体懒初始化（`excl?: ExclCarrier`）**：
  1. `Buf`（`Vec` 堆缓冲 + `new stack` 帧缓冲）；
  2. `Rec`（定长数组 `[N]T` 栈槽）；
  3. `ArenaChunk`（`arena(mut) []T.get_mut()?` 指向的 arena 块缓冲）；
  4. `Cell`（被擦除为 `mut dyn` / `dyn` 的具体宿主绑定槽；**特例**：若被擦除对象本身已是 `View` 即 `mut []T`，直接挂到该 `View` 的底层 `ExclCarrier` 及对应 `[lo, hi)`，而非局部 `Cell`，从而 `val d: dyn Tr = m` 与 `m[0] = 1` 共享同一载体并精确报 `EXCLUSIVE_VIOLATION`）。
- **`Runtime` 实例级状态**：仅新增 `nextExclTagId = 1` 与 `activeExclTags = new Set<ExclTagNode>()`，不建任何模块级 `Map`/`Set`，保证多 `Runtime` 隔离且 `E37` 零新增复位项。
- **句柄携带点**：
  - `View` 对象新增 `exclTag?: ExclTagNode`（独占 `mut []T` 持有 `kind: "mut"` 标签；由独占视图降级而来的只读 `[]T` / `for x in m` 持有 `kind: "read"` 标签；普通只读 `v.as_slice()` / 字面量 `str` 的 `exclTag` 为 `undefined`，零额外开销）；
  - `Dyn` 对象新增 `exclTag?: ExclTagNode`（`mut dyn` 持有 `kind: "mut"` 标签；从 `mut []T` / `mut dyn` 降级而来的 `dyn` 持有 `kind: "read"` 标签）；
  - `Loc` 新增 `exclTag?: ExclTagNode`（用于 `mut dyn` 方法内 `self.f = 1` 及 `m[i].f = 1` 经 `subLoc` 透传当前活跃访问标签）。

#### 2. 精确访问校验与区间冲突判定（`checkExclAccess`）

对任一载体 `carrier` 上的访问 `(accessTag: ExclTagNode | null, mode: "read" | "write", lo: number, hi: number, wholeCarrier: boolean, site: Site)`：

1. **失效标签检查**：若 `accessTag !== null && !accessTag.alive`，立即 `throw new Fault("EXCLUSIVE_VIOLATION", ...)`（精确抓出“父标签或已释放标签滞留访问”）。
2. **只读标签禁写检查**：若 `accessTag !== null && accessTag.kind === "read" && mode === "write"`，立即 `throw new Fault("EXCLUSIVE_VIOLATION", ...)`（精确抓出绕检写只读降级视图）。
3. **直接子代冲突检查**：令 `kids = accessTag ? accessTag.children : carrier.roots`。区间重叠定义为 `overlap(a, b) := a.wholeCarrier || b.wholeCarrier || (a.lo < b.hi && b.lo < a.hi)`（注意零长度切片 `[k, k)` 不与任何非重叠区间碰撞，但同点重借 `[k, k)` 仍按标签父子挂接：当 `mode === "write"` 且 `c.lo === c.hi && lo === hi && lo === c.lo` 不影响元素读写，而整宿主写入如 `Vec.push`/`clear` 设 `wholeCarrier = true`，故仍被零长度 `mut []T` 子标签拦住，杜绝悬垂或并发修改底层容量）：
   - `mode === "write"`：存在任意存活直接子代 `c ∈ kids` 与访问区间重叠 → `throw new Fault("EXCLUSIVE_VIOLATION", ...)`（既拦子独占重借，也拦只读降级子标签 `FrozenByView`）；
   - `mode === "read"`：存在任意存活直接子代 `c ∈ kids` 满足 `c.kind === "mut"` 且与访问区间重叠 → `throw new Fault("EXCLUSIVE_VIOLATION", ...)`（允许直接子代为 `"read"`，因此 `val r1: []i64 = m; val r2: []i64 = m` 合法并发只读零误报）。
4. **传递精确性保证**：构造不变量保证：① 每个子标签区间恒为父标签区间的子集；② `"read"` 标签下绝不会创建 `"mut"` 子标签（派生前先跑 `checkExclAccess`）。因此检查直接子代 `kids` 在 O(degree) 内严格等价于检查整棵子树。

#### 3. 创建、重借、`split_at_mut`、降级与释放重挂规则

| 操作 | 校验 | 压栈 / 变更 |
| :--- | :--- | :--- |
| **宿主根创建独占视图**（`Vec.as_mut_slice`、`[N]T.as_mut_slice`、`new stack`、`arena(mut) []T.get_mut()?`、`mut dyn` 擦除具体宿主） | 对宿主载体调 `checkExclAccess(null, "write", 0, len, whole, site)` | 分配 `tag(kind="mut", parent=null)` 挂入 `carrier.roots` 与 `activeExclTags` |
| **宿主根读写**（`Vec` 读写/扩容/drop、`[N]T` 读写、`Cell` 直接读写、宿主再借 `as_slice`） | 写操作查 `checkExclAccess(null, "write", ...)`；读操作查 `checkExclAccess(null, "read", ...)` | 若仍有活跃独占子标签（读/写）或活跃读冻结子标签（写），立即 `EXCLUSIVE_VIOLATION` |
| **独占重借**（`val m2 = m`、传参 `f(m)`、`m.slice_mut(a, b)`、`val d2: mut dyn Tr = d`、闭包 `fn[m]`/`fn[d]` 环境槽） | 以 `parentTag = src.exclTag` 调 `checkExclAccess(parentTag, "write", subLo, subHi, whole, site)` | 分配子标签 `child(kind="mut", parent=parentTag)` 挂入 `parentTag.children`；原 `m` 仍持 `parentTag`，一旦绕检读/写 `m` 即因 `parentTag.children` 含活跃 `"mut"` 子标签而立报 `EXCLUSIVE_VIOLATION` |
| **`split_at_mut(mid)`** | 以 `parentTag = src.exclTag` 调 `checkExclAccess(parentTag, "write", lo, hi, false, site)` | 在 `parentTag.children` 下原子压入两个**互不相交**子标签：`left [lo, lo+mid)` 与 `right [lo+mid, hi)`。`left` 与 `right` 互不为对方祖先，彼此读写完全并发无冲突；父 `src` 的 `parentTag` 仍因拥有两个子标签而被冻结，父标签滞留读/写立报 `EXCLUSIVE_VIOLATION`；`left` 再 `split_at_mut` 挂在 `left.children` 下，递归拆分自然成立 |
| **共享只读降级**（`val r: []T = m`、`val d: dyn Tr = m`、`for x in m`、`m[i..j]`、`m.as_slice()`、`mut []? T ⪯ []? T`） | 以 `parentTag = src.exclTag` 调 `checkExclAccess(parentTag, "read", subLo, subHi, whole, site)` | 分配子标签 `child(kind="read", parent=parentTag)` 挂入 `parentTag.children`。允许连续降级 `r1`, `r2`（均读校验通过）；若降级存活期间绕检写 `m` 或宿主，立报 `EXCLUSIVE_VIOLATION` |
| **标签释放与重挂父节点**（`releaseExclTag(node)`） | 幂等：若 `!node.alive` 直接返回，绝不抛异常 | 置 `node.alive = false`，从 `activeExclTags` 删除，从 `node.parent.children`（或 `carrier.roots`）摘除；将其仍存活的 `node.children` 全部重挂到 `node.parent`（或 `carrier.roots`）并更新其 `parent` 指针 |

**释放重挂解决的 6 类高难场景纸面验证：**
1. **函数返回重借视图**（`fn first_half(m: mut []i64) -> mut []i64 { return m.slice_mut(0, 1) }`）：形参 `m`（`T_param`，父为调用者 `T_caller`）在函数出口释放，返回值持有 `T_ret`（原父 `T_param`）被重挂到 `T_caller.children`，继续冻结调用者实参直至返回值离开调用者作用域，随后释放 `T_ret`，0 泄漏。
2. **纯库包装 `split_first_mut`**（`fn split_first_mut(m: mut []i64) -> (mut []i64, mut []i64)`）：形参 `T_param` 退出时，`T_l` 与 `T_r` 重挂到 `T_caller.children`，保持互不相交且持续冻结 `T_caller`。
3. **`while` 游标步进**（`var cur = v.as_mut_slice(); while cur.len() > 0 { val (h, t) = cur.split_at_mut(1); cur = t }`）：每轮覆盖 `cur` 先释放旧 `T_cur`（此时 `T_h`、`T_t` 重挂到 `v.roots`），轮末 `h` 退出释放 `T_h`，只剩 `T_t` 直挂 `v.roots`——标签树深度恒为 **O(1)**，千次循环零累积。
4. **`var m = v.as_mut_slice(); val r: []i64 = m; m = w.as_mut_slice()`**：重赋 `m` 释放 `T_m(v)`，把 `T_r(v)` 重挂到 `v.roots` 继续冻结 `v`，同时 `m` 绑定新 `T_m2(w)`，后续 `r` 退出释放 `T_r(v)`，0 泄漏且 `v` 在 `r` 存活期间仍受保护。
5. **`if` / `match` 块表达式返回独占视图**：分支内局部视图出块释放，产物标签重挂到外层父标签或载体根。
6. **绕检静态检查的 `Q01d` 直接运行期测试**：手工或绕过检查器从同一 `m` 创建两个同源 `mut` 子标签（或直接持父标签与子标签并发写），必在第二次重借或父写时精准抛 `Fault("EXCLUSIVE_VIOLATION")`。

#### 4. `gen.ts` / `jrt.ts` / `run.ts` / `corpus.ts` 关键陷阱与落点

1. **只读降级禁走写路径（`gen.ts` + `jrt.ts`）**：
   - 在 `gen.ts` 中，当目标类型为只读 `[]T` / `[]? T` / `dyn Tr` 而源表达式为独占 `mut []T` / `mut []? T` / `mut dyn Tr`（包含 `val r: []i64 = m`、实参传递、返回值、`for x in m`、`m[i..j]`）时，发出 `rt.demote(srcValOrPlace, site, nullable)`（内部调 `checkExclAccess(parent, "read", ...)` 并创建 `"read"` 子标签），**禁止**先走 `rt.use`/`rt.copy`（后者对独占视图做 `"write"` 重借校验，会导致 `val r1: []i64 = m; val r2: []i64 = m` 在 `r2` 处误报 `EXCLUSIVE_VIOLATION`）。
2. **`mut dyn` 与 `subLoc` 透传（`gen.ts` + `jrt.ts`）**：
   - `gen.ts` 调用 `rt.dynOf(v, ..., isMutDyn)` 传入目标是否为 `mut dyn`；
   - `subLoc` 派生子字段/元素 `Loc` 时完整透传 `exclTag`，确保 `mut dyn` 方法内 `self.f = 1` 与 `m[i].f = 1` 通过当前活跃子标签校验而非误当宿主根写入。
3. **栈闭包独占捕获（`fn[m]` / `fn[d]`，`gen.ts:2409` + `jrt.ts`）**：
   - 当前 `gen.ts:2409` 的栈闭包直接闭合外层 `rt.place($src)`，不建独立借用标签。
   - 改造方案：当栈闭包显式捕获 `IsExclusiveView` 绑定（`mut []T` / `mut dyn` / 含其元组或可空）时，通过 `rt.stackFn(fnImpl, envCells)` 构造闭包值，在 `envCells` 中以 `rt.envCell(rt.reborrowExcl(src, site))` 持有子标签；闭包体内读捕获绑定走对应 `envCell`（因此 `cb(); cb()` 连续调用合法），闭包存活期间外层访问原 `m`/`d` 因父标签挂有 `envCell` 的活跃子标签而立报 `EXCLUSIVE_VIOLATION`，闭包离开作用域或故障拆除时释放 `envCells` 自动弹栈。
4. **`for x in m` 词法读冻结作用域（`gen.ts:3487`）**：
   - 对 `mut []T` 迭代时，在循环外包一层 `rt.enter(); try { const $it = rt.decl("<for slice>", rt.demote(src, site, false), true, site); ... } finally { rt.exit(); }`，保证循环体内写 `m[0] = 1` 触发 `EXCLUSIVE_VIOLATION`，且 `break` / `return` / `?` / 可恢复故障退出循环时 `finally` 确定性弹栈。
5. **故障拆除全路径 100% 确定性释放（含 `owned = false` 的 `dynBinds`）**：
   - 在 `jrt.ts` 新增幂等、永不抛异常的递归辅助 `releaseExclTagsInValue(v)`（遍历 `View`、`Dyn`、元组、`Some`/`Ok`/`Err`、栈闭包 `envCells`；对无标签的普通值与 `Loc` 为 O(1) 空操作）；
   - 在全部 7 条值销毁 / 覆盖 / 故障拆除路径的 `finally` 块中无条件调用 `releaseExclTagsInValue`（即使 `c.owned === false` 如 `dynBinds` 也必须释放其独占标签）：
     `exit()`、`tend()`、`assign()`（覆盖旧值）、`dropCell()`、`discardValuesOnRecoverableFault()`、`abortReturnOnFault()`、`discardScopesAndTempsTo()`。
6. **`run.ts` `driveEx` 驱动顺序修复（关键防误报！）与零泄漏审计**：
   - **现状陷阱**（`compiler/src/backend/js/run.ts:995-1008`）：`driveEx` 将驱动返回值存进 `rCell = rt.decl("<驱动返回值>", r, true, DS)`，随后在 `rCell` 仍存活时执行 `args.forEach(a => rt.probe(a, DS))`。若被测函数为合法的 `fn head(s: mut []i64) -> mut []i64`，`rCell` 仍持有 `args[0]` 的独占子标签，此时探查 `args[0]` 会把合法函数误报为 `EXCLUSIVE_VIOLATION`！
   - **根治**：将 `rCell` 声明与 `rt.probe(rCell, DS)` 放入独立内层 `rt.enter(); try { ... } finally { rt.exit(); }`，确保返回视图的借用标签释放后再探查 `args`；同时保护 `driveEx` 构造 `own` 实参失败抛 `NoDriver` 时外层 `finally` 清理已分配标签。
   - **零泄漏审计**（`run.ts:350,405`）：在 `runOne` / `driveEx` 进入前记录 `const exclId0 = rt.exclWatermark()`，于**正常域结束**与**可恢复故障拆除后**两条路径都调用 `rt.leakedExclusiveTags(exclId0)`，任何大于 0 的残余标签均报 `violation`（`EXCLUSIVE_TAG_LEAK`）。
7. **`corpus.ts` / `fuzz.ts` / `ref_exec.ts` 健全性升级**：
   - `compiler/src/backend/js/corpus.ts:208` `isBad(o)`：除 `BAD.has(o.kind)` 外，新增 `o.kind === "fault" && o.fault === "EXCLUSIVE_VIOLATION"` 返回 `true`（`viaExtern !== true` 且非 `GC_AUDIT_*`）；**严禁**将 `EXCLUSIVE_VIOLATION` 加入 `EXPECTED_INJECTED_FAULTS`。
   - 效果：`fuzz.ts`（常规 / `--gc-audit=stress` / `--gc-fault` 三档）与 `ref_exec.ts` 均复用 `isBad` / `unitOutcome`，任何通过静态检查的程序一旦触发 `EXCLUSIVE_VIOLATION` 自动归类为最高优先级内存健全性缺陷（`"bad"`），而 `runOne` 仍忠实返回 `{ kind: "fault", fault: "EXCLUSIVE_VIOLATION" }` 供定向负例/单测精确断言。
   - `compiler/tools/ref_exec.ts:81,86`：`CAPTURE_TAGS` 与 `ARENA_CAPTURE_TAGS` 增列 `"EXCLUSIVE_VIOLATION"`，供 `--neg` 模式归类。

---

### 0.3 四张微矩阵与附录 A.9 双轨探针覆盖缺口审计

基线实测：`P38-1`（`039a3669`）已新增 42 条 `spec_corpus` 用例（`E0106-N87..N96/P27..P28`、`E0202-N135..N142/P32`、`E0203-N61..N67`、`E0325-P4..P5`、`E0327-N9..N10`、`E0340-N9`、`E0345-N426..N427`、`E0515-N80..N85`、`W0203-N8`）。对照 [`docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/) 16 个探针与提案 §5 四张微矩阵，精确缺口如下：

#### 1. 附录 A.9 16 探针双轨锁死审计

| 探针 | 覆盖目标 | `P38-1` 已有 | `P38-2` 补齐项（双轨全锁） |
| :--- | :--- | :--- | :--- |
| `Q01` | `val m2 = m; val r = m; m2[0]` | `E0106-N90`（`mut dyn` 版） | 补 `mut []T` 版（`E0106`） |
| `Q01c` | `ev = m[0].as_slice(); m[0] = own e` | `E0202-N138`（`mut dyn` 版） | 补 `mut []T` 版（`E0202`） |
| `Q01d` | `val m2 = m; m[0] = 1; m2[0] = 2`（无只读视图双独占写） | `E0202-N139`（单轨） | 补齐 `mut []T` 版 + `mut dyn` 独立版（`E0202`）+ `jrt` 绕检运行期预言机单测 |
| `Q02` | `twice(both, m)` 经高阶函数传两份同源独占 | `E0515-N80`（`mut dyn` 版） | 补 `mut []T` 经泛型/同源多参双轨（`E0515` + `E0202`） |
| `Q03` | `mut` 形参调用点（`Q3=3A` `mut []T` / `mut dyn` 不写 `mut`） | `E0106-P27`/`P28` + `E0202-P32` | 已齐，补 `exec_tests.ts` 运行期端到端断言 |
| `Q04` | 函数返回后借用打平（`ret = keep(m); m[0] = 1`） | `E0202-N140` / `E0106-N91` | 核对 `mut []T` 与 `mut dyn` 双轨齐全（缺哪轨补哪轨） |
| `Q05` | 闭包捕获 `fn[m]` / `fn[d]` 外层读写 | `E0202-N141`（`mut dyn` 版） | 补 `mut []T` 版 `fn[m]` 外层写（`E0202`）+ 外层读（`E0106`）+ `cb(); cb()` 合法执行正例 |
| `Q06` | `val (l, r) = m.split_at_mut(k)` 解构并发可写 | 隐含于部分正例 | 补独立 `spec_corpus` 正例 + `exec_tests.ts` 实测 `l[0] = 10; r[0] = 20` 写回原 `Vec` 验证 |
| `Q07` / `Q07b` | `fn(mut []T)` LL(3) 解析与开区间 `m[..]` 只读 | `P38-1` 解析/类型单测 | 补 `spec_corpus` 正反例锁（`fn(mut []i64) -> void` 正例、`m[..][0] = 1` `E0106`） |
| `Q08` / `Q09` / `Q10` | 显式泛型 `id<mut []T>` / 结构体含 `mut []T` / `swap_len` 两阶段 | `E0515-N81..N85`、`E0203-N61..N67`、`E0202-P32` | 已覆盖核心 |
| `Q11` | `id(d)` 隐式泛型推断 `mut dyn` / `mut []T` | `E0515-N81`（`mut []T`） | 补 `mut dyn` 独立版 `E0515` |
| `Q12` | `(m, m)` / `(d, d)` 元组字面量重复独占视图 | `E0202-N142`（`mut []T`） | 补 `mut dyn` 独立版 `E0202` |
| `Q13` | `dup<U>(x: U) -> (U, U)` | 泛型禁令覆盖 | 补 `mut []T` + `mut dyn` 双轨 `E0515` 锁 |

#### 2. §5 四张微矩阵剩余空白组合补齐清单

- **M1（语法、类型、子类型与扩展 Trait）**：
  - 非 `mut` 形参 `s: mut []i64` 头部重绑 `s = other` 报 `E0106`（区别于元素可写 `s[0] = 1`）；
  - `impl Ext for []T` 的 `mut self` 方法在 `mut []T` 上**绝不回退**（报 `E0312` / 不可调用反例），只读 `self` 方法可回退（正例）；
  - `impl Ext for mut []T` 优先于 `impl Ext for []T` 派发（`exec_tests.ts` 运行期返回值实测验证）；
  - 固有 `impl mut []T` 报 `E0513`；
  - 字符串字面量赋给 `mut []u8` 报 `E0345`。
- **M2（所有权、借用、可空、擦除与闭包）**：
  - `mut []? T` 窄化锁：`if opt is some(m)` 块内读 `opt` 报 `E0106`、写 `opt` 报 `E0202`；
  - `mut []? T ⪯ []? T` 协变降级正例 + 未窄化直接 `opt[0]` 拒收；
  - 裸写 `mut []i64?` 触发 `W0304`；
  - `if` / `match` / `??` 合流产出 `mut []T` 同时锁定 `m1` 与 `m2`（任一分支源写报 `E0202`）；
  - `val d: dyn Tr = m` 只读擦除冻结 `m`（写 `m` 报 `E0202`，读 `m` 合法）；
  - `val d: mut dyn Tr = m` 独占擦除锁定 `m`（读 `m` 报 `E0106`，写 `m` 报 `E0202`）；
  - `fn[m]` 闭包逃逸（`return` 栈闭包报 `E0205`）、`fn[r, m]` 捕获冲突（报 `E0202`）、闭包多跳转发与 `cb(); cb()` 合法执行。
- **M3（循环、`split_at_mut` 与 `new stack`）**：
  - `for x in m` 循环体内写 `m[0] = 1` 报 `E0202`（+ 运行期 `jrt` 绕检测试）；
  - `split_at_mut` 递归再拆（`val (l, r) = m.split_at_mut(2); val (l1, l2) = l.split_at_mut(1)` 合法执行）+ 纯库包装函数 `split_first_mut(m: mut []i64) -> (mut []i64, mut []i64)?`（`exec_tests.ts` 运行期实测）；
  - `new stack [4]i64 { fill: 0 }` 返回逃逸报 `E0207`。
- **M4（跨模块、`FlowContract`、`type` 别名与可见性）**：
  - 跨模块同名异源：`mut []a.Item` 与 `mut []b.Item` 不兼容（`E0345`），且 `mut []a.Item` 不可降级为 `[]b.Item`（`E0345`）；
  - 跨模块 `FlowContract` `reborrowRet` / `reborrowDests`：`val m2 = a.keep(m); m[0] = 1` 与 `a.stash(m, mut out); m[0] = 1` 均报 `E0202`；
  - `type` 别名穿透：`type MutBytes = mut []u8`、`type MutSliceOf<T> = mut []T` 的 `.jni`/`.jn` 一致正例与不一致 `E0114`、`heap MutBytes`（`E0203`）、`id<MutBytes>`（`E0515`）、`MutBytes? ≡ mut []? u8`、`MutBytes ⪯ []u8` 降级与重借 `E0202`；
  - 跨模块字段可见性：`m: mut []sub.Boxed` 写私有字段 `m[0].secret = 1` 报 `E0519`。
- **规范测试卷与目录同步**：
  - `docs/design/specs/tests/35_k0_axiom_examples.md`：新增 `mut []T` `k0` 正反例（`as_mut_slice`、`split_at_mut`、独占重借禁同时读写、泛型实参禁 `mut []T`）；
  - `docs/design/specs/tests/regression_catalog.md`：更新 §1 门禁基线数字与 §3 新增 `35` 号 ID 索引。

---

### 0.4 形式化预言机（`formal/` + `E42` + `FM2`）增量设计

1. **`formal/JennyCore/Predicates.lean` 扩展**：
   - `inductive STy` 新增两个构造子：
     - `| mutSlice (t : STy)`（对应 Jenny `mut []T`）
     - `| mutDyn`（对应 Jenny `mut dyn P`）
   - 新增基谓词与三值抽象谓词：
     - `isExclusiveView : STy → Bool`（`.mutSlice _` 与 `.mutDyn` 为 `true`；`.tuple ts` / `.nullable t` / `.result ok _` / 透明别名递归向下传播；其余为 `false`）；
     - `isExclusiveView3 : ParamEnv → STy → Pred3`（`.param _ => .no` —— 落实 `P38-Q10` 泛型形参隐含 `¬IsExclusiveView`，与 `GroundSubst` 携带不变量 `∀ i, isExclusiveView (σ i) = false` 严格闭合，无 `sorry`/公理）；
     - 既有基谓词对 `.mutSlice t` / `.mutDyn` 的精确定义：`isView = true`、`treeOnly = false`、`domainBound = true`、`arenaStorable = false`、`mayContainStrongGc = mayContainStrongGc t`（`.mutDyn` 为 `false`，与现行 `predicates.ts` `.dyn` 一致）、`needsDrop = false`、`send = false`、`sync = false`。
   - `SlotName` 从 15 槽位升级为 **16 槽位**：新增 `SlotName.isExclusiveView`（`exact3` 极性），补齐 `sound_slot` / `complete_slot` 与相关引理证明。
   - **打印括号规则实测校验（避免 `E0105`）**：已在基线 `a6f1c52b` 跑 CLI 探针实测，Jenny `RefCtor` 后跟 `(` 会被解析为引用构造器选项（`heap (mut []i64)` 报 `E0105`），正确无括号写法为 `heap mut []i64`（报 `E0203`）、`arena mut []i64`（报 `E0327`）、`arena mut dyn P`（报 `E0304`）、`Vec<mut []i64>`（报 `E0203` + `E0515`）、`PlainS<mut []i64>`（报 `E0203` + `E0515`）、`AliasHeap<mut []i64>`（报 `E0305` + `E0515`）。因此 `needsParenForRefInner` 对 `.mutSlice` 与 `.mutDyn` **必须返回 `false`**。
   - 矩阵生成（`formal/Main.lean` / `Predicates.lean`）：新增 `.mutSlice .i64`（`mut []i64`）、`.mutDyn`（`mut dyn P`）、`.nullable (.mutSlice .i64)`（`mut []? i64`）、`.tuple [.mutSlice .i64, .i64]` 等代表性 `f1` 向量与全套组合矩阵格（字段、数组元素、`heap`/`gc`/`handle`/`borrow`/`arena`/`arena(mut)`、`Vec<T>`、`PlainS<T>`、`AliasHeap<T>` 等）。
2. **`formal/tools/audit_axioms.lean`**：将所有新增公开定理名加入 `#print axioms` 列表，确保 `formal_check.ts` 静态+动态双模式 0 `sorry` / 0 额外公理。
3. **向量同步与 `E42` 对齐**：
   - 运行 `node tools/formal_check.ts sync` 重新导出 `formal/vectors/f1_predicates.json`；
   - 更新 `compiler/tools/formal_diff.ts`：`PRED_SLOT_NAMES` 从 15 扩为 16（追加 `"isExclusiveView"`），对接 `compiler/src/sema/predicates.ts` 的 `isExclusiveViewType(ix, t)`；
   - 核实 `formal_diff.gaps.json` 无需新增任何豁免，`formal_lags = 0`；
   - 更新 `docs/ledger/formal.md#fm2` 状态轨迹为“已修，待独立验收”（不手改既有 `compiler_lags=16`）。

---

### 0.5 编码知识包同步刷新（`Phase 1.1-G4a`）与提案收尾

1. **刷新 4 个知识包文件**：
   - `.agents/skills/jenny-coding/SKILL.md`
   - `.agents/skills/jenny-coding/references/memory_domains.md`
   - `.agents/skills/jenny-coding/references/builtins_and_stdlib.md`
   - `benchmarks/eval/jenny_syntax_card.md`
2. **合并写入的核心新规则**：
   - `Builtin-Prep-1`～`3`：全线 `isize`（`.len()`、数组/切片下标、`new stack [n]T` 等）、参数修饰符前置（`mut x: T` / `own x: T`）、`val`/`var` 禁作标识符、新增核心内建方法；
   - `P-38`：`[]T` 恒只读不可写元素、`mut []T` 独占可写切片、`as_mut_slice()` / `slice_mut(a, b)` / `split_at_mut(mid)` / `new stack [n]T { fill: v }` 返回 `mut []T`、`m[i..j]` 区间下标恒产只读 `[]T`、`Q3=3A` 调用点传 `mut []T` / `mut dyn` 不写 `mut`（仅重绑切片头 `mut s: mut []T` 写 `mut`）、`mut []? T` 可空写法与 `W0304`、`IsExclusiveView` 禁作结构体/枚举字段与泛型实参（`E0203`/`E0515`）、`FaultCode.ExclusiveViolation`（`EXCLUSIVE_VIOLATION` 可恢复运行期故障）；
   - **词法块缩窄独占借用作用域的准确写法（CLI 实测纠偏）**：在 `a6f1c52b` 上 CLI 实测确认 Jenny 现行语法**不支持独立裸块语句 `{ val m = ... }`（报 `E0105`）**；知识包中推荐缩窄独占借用生命周期的写法一律使用合法语法 `if true { val m = v.as_mut_slice(); sort(m) }` 或行内直接传参 `sort(v.as_mut_slice())`，并对编写的所有示例代码做编译器实测零错误校验。
3. **提案与规划收尾（实施阶段标记“待独立验收”，由验收线收口为“已验收”）**：
   - `docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md` 卷首状态与 `docs/design/specs/proposal/README.md`：`P-38` 标记为“全案实施完成，待独立验收”；
   - `docs/plan/todo.md` §4.2 `Phase 1.1-G4a`：注明“已刷新，待独立验收”（复选框留给验收线勾 `[x]`）。

---

### 0.6 改什么 / 不改什么 与 Fuzz 取号规划

#### 改什么
1. `docs/design/specs/next/08_diagnostics_registry.md` + `library/builtin/marker.jni` + `diag-sync` / `builtin-sync` 生成物 + `compiler/tests/{diagnostics,builtins}/run_tests.ts`；
2. `compiler/runtime/jrt.ts`、`compiler/runtime/arena_rt.ts`、`compiler/src/backend/js/{gen,run,corpus}.ts`、`compiler/tools/ref_exec.ts`、`compiler/tests/runtime/{jrt_tests,exec_tests,fuzz_ops_tests}.ts`；
3. `compiler/tests/spec_corpus/` 四微矩阵与 A.9 双轨新用例、`docs/design/specs/tests/{35_k0_axiom_examples,regression_catalog}.md`；
4. `formal/JennyCore/Predicates.lean`、`formal/Main.lean`、`formal/tools/audit_axioms.lean`、`formal/vectors/f1_predicates.json`、`compiler/tools/formal_diff.ts`、`docs/ledger/formal.md`（`FM2`）；
5. `.agents/skills/jenny-coding/{SKILL.md,references/memory_domains.md,references/builtins_and_stdlib.md}`、`benchmarks/eval/jenny_syntax_card.md`、`docs/design/specs/proposal/{explicit_mut_slice_proposal.md,README.md}`、`docs/plan/todo.md`；
6. 本批次 `docs/orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json` 追加 3 个新种子（绝不修改全局 `docs/tests/fuzz_seeds.json`）。

#### 不改什么
- 不修改 `P38-1` 已定型的静态语法、类型检查与双轨借用检查器语义（若实测中发现残余缺陷，登记台账或停单报 `NEED_HUMAN`）；
- 不修改阶段 4 C99 原生后端；
- 不修改全局 `docs/tests/fuzz_seeds.json`；
- 不修改 `formal_diff.gaps.json` 中既有的 16 条历史 `compiler_lags`。

#### Fuzz 种子取号规划（`B-20261204-p38-mut-slice`）
- 批次号段：`[180747000, 180748000)`；已用 `180747000`～`180747007`；已核实全局 `docs/tests/fuzz_seeds.json` 无冲突；
- 计划在 `IMPLEMENTING` 阶段往 `docs/orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json` 追加：
  - `180747008`：`fuzz.ts --n 3000` 常规档（`phase: "IMPLEMENTING"`）
  - `180747009`：`fuzz.ts --n 3000 --gc-audit=stress` 档（`phase: "IMPLEMENTING"`）
  - `180747010`：`fuzz.ts --n 3000 --gc-fault` 档（`phase: "IMPLEMENTING"`）
- 目标值（待实测）：三档均 0 健全性缺陷、0 审计缺陷、0 R5b、0 意外 `EXCLUSIVE_VIOLATION`。

---

### 0.7 必做失败关闭防线清单（Fail-Closed Checklist）

按 AST 消费点、运行时入口与工具链路系统清点：

| 编号 | 防线消费点 | 必须守住的不变量 |
| :--- | :--- | :--- |
| **FC-1** | `next/08` + `marker.jni` 生成链路 | `EXCLUSIVE_VIOLATION` 为可恢复级（绝不进 `JN_GC_FATAL_FAULT_CODES`），`diag-check` / `builtin-check` / `spec-check` / `grammar-check` 均 0 漂移 |
| **FC-2** | `jrt.ts` 4 类载体根读写（`Buf`/`Rec`/`ArenaChunk`/`Cell`） | 任何宿主读写/扩容/drop 均先过 `checkExclAccess(null, ...)`，活跃独占子标签存在时读/写皆立报 `EXCLUSIVE_VIOLATION`，活跃读冻结子标签存在时写立报 `EXCLUSIVE_VIOLATION` |
| **FC-3** | `jrt.ts` `View` 读写与 `subLoc` 透传 | `View` 索引读写、切片派生、`m[i].f = 1` 及 `mut dyn` `self.f = 1` 均通过当前活跃 `exclTag` 校验，失效标签或只读标签写入立报 `EXCLUSIVE_VIOLATION` |
| **FC-4** | `jrt.ts` `split_at_mut` 原子拆分 | 两个子标签 `[lo, lo+mid)` / `[lo+mid, hi)` 互不相交并发读写零误报；父标签在两子标签全释放前持续受阻，父标签读/写立报 `EXCLUSIVE_VIOLATION`；递归二次拆分保持同样不变量 |
| **FC-5** | `gen.ts` + `jrt.ts` 只读降级 `rt.demote` | `mut []T → []T`、`mut []? T → []? T`、`mut dyn → dyn`、`m[i..j]`、`m.as_slice()`、`for x in m` 均发 `"read"` 子标签而非 `"write"` 重借，确保多重只读降级不误报、降级期写入必报 `EXCLUSIVE_VIOLATION` |
| **FC-6** | `gen.ts` + `jrt.ts` 栈闭包捕获 `stackFn` | `fn[m]` / `fn[d]` 持独立 `envCell` 独占子标签：存活期外层访问原绑定必报 `EXCLUSIVE_VIOLATION`、`cb(); cb()` 连续调用不误报、闭包退出/故障拆除确定性释放 |
| **FC-7** | `jrt.ts` 全部 7 条值销毁与故障拆除路径 | `exit` / `tend` / `assign` / `dropCell` / `discardValuesOnRecoverableFault` / `abortReturnOnFault` / `discardScopesAndTempsTo`（含 `owned=false` 的 `dynBinds`）均在 `finally` 中幂等释放独占标签，绝不在拆除期二次抛异常 |
| **FC-8** | `jrt.ts` 释放重挂与 O(1) 深度 | `releaseExclTag` 将活跃子标签重挂到 `parent`（或 `carrier.roots`），确保函数返回视图、`split_first_mut` 包装、以及 `while` `cur = t` 循环既零误报又零标签积压 |
| **FC-9** | `run.ts` `driveEx` 驱动顺序与零泄漏水印 | `rCell` 先出内层块再 `probe(args)`（防止合法返回 `mut []T` 的函数被驱动器误杀）；正常域结束与可恢复故障拆除后双路径断言 `leakedExclusiveTags(exclId0) === 0` |
| **FC-10** | `corpus.ts#isBad` 与 `fuzz.ts` 健全性归类 | `EXCLUSIVE_VIOLATION` 在 `isBad` 中恒判 `true` 且绝不入 `EXPECTED_INJECTED_FAULTS`，确保常规 / `--gc-audit=stress` / `--gc-fault` 三档 fuzz 均将其判为最高优先级健全性缺陷 |
| **FC-11** | `formal/JennyCore/Predicates.lean` 括号与 16 槽位 | `needsParenForRefInner` 对 `.mutSlice` / `.mutDyn` 为 `false`（规避 `heap (mut []i64)` `E0105`）；`GroundSubst` 携带 `¬IsExclusiveView`（`P38-Q10`）；`formal_diff.ts` 16 槽位全匹配且 `formal_lags = 0` |
| **FC-12** | `formal/tools/audit_axioms.lean` 公理防线 | 所有新增公开定理纳入审计，0 `sorry` / 0 额外 `axiom` / 0 `native_decide` |
| **FC-13** | 编码知识包示例代码编译验证 | `SKILL.md`、`references/*.md`、`jenny_syntax_card.md` 中所有新/改示例代码均无 `mut s: []T` 写元素或非法裸 `{ ... }` 块，经编译器实测无语法/语义错误 |
| **FC-14** | 模块级状态洁净（`E37`） | `jrt.ts` / `arena_rt.ts` / `gen.ts` / `run.ts` 零新增模块级可变状态，避免跨 `Runtime` 或跨调用串味 |

---

### 0.8 探针维度与撤回变异计划（M1～M4）

#### 核心探针维度
1. **运行期预言机正反双探**：绕检静态检查的 `Q01d` 双独占写、父标签滞留读/写、只读降级存活期写、宿主绕检 `push`/写、`mut dyn` 绕检写、`fn[m]` 存活期外层访问均精确报 `EXCLUSIVE_VIOLATION`；合法 `split_at_mut` 并发写、递归再拆、`while cur = t` 游标步进、多重只读降级、`cb(); cb()`、函数返回 `mut []T`、以及可恢复故障（如 `INDEX_OUT_OF_BOUNDS` / `DIVIDE_BY_ZERO`）拆除后对原 `Vec`/`[N]T`/`arena` 立即复借均 0 误报、0 泄漏。
2. **`fuzz_ops_tests.ts` 健全性探针**：断言 `unitOutcome([{ kind: "fault", fault: "EXCLUSIVE_VIOLATION", ... }]) === "bad"`，且在 `{ acceptExpectedFaults: true }` 下仍为 `"bad"`。
3. **四微矩阵与 A.9 静态+运行期双轨探针**：逐条覆盖 §0.3 全部缺口项。
4. **形式化差分探针**：`formal_check.ts` 全模式 + `formal_diff.ts --no-formal-lags` 0 差异、`formal_lags = 0`。

#### 4 刀必红撤回变异计划（在干净导出副本上执行，结果记实测输出行）
- **M1**：关闭 `jrt.ts` `checkExclAccess` 对已压栈子标签的父访问校验 → `Q01d` 绕检双独占写与父标签滞留写预言机单测漏报 `EXCLUSIVE_VIOLATION` 变红；
- **M2**：关闭可恢复故障拆除路径上的 `releaseExclTagsInValue` 弹栈 → 故障恢复后复借单测误报 `EXCLUSIVE_VIOLATION` 且零泄漏守卫变红；
- **M3**：关闭 `jrt.ts` `split_at_mut` 不相交子标签拆分（改为两分量共享完整父区间互斥） → `l[0] = 10; r[0] = 20` 合法执行单测误报 `EXCLUSIVE_VIOLATION` 变红；
- **M4**：撤回 `formal/JennyCore/Predicates.lean` 或 `f1_predicates.json` 中 `mut []T` / `isExclusiveView` 谓词行 → `E42`（`formal_diff.ts`）或 `formal_check.ts` 变红。

---

### 0.9 `impact-predict`

本单**不更改任何静态解析/类型/所有权检查规则**（仅在 `next/08` 与 `marker.jni` 新增可恢复运行期故障码 `EXCLUSIVE_VIOLATION` / `FaultCode.ExclusiveViolation`，且基线全仓 `spec_corpus/` 中 `FaultCode` 出现次数实测为 `0`），同时 `jrt` 独占标签栈预言机在合法程序上零误报。因此预期既有语料文件无一改变状态：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

以下 4 项均在现行规范、提案或交接单中有明确依据，请核对线直接确认工程口径（不构成停单裁定）：

1. **`formal/JennyCore/Predicates.lean` 与 `formal_diff.ts` 槽位升级（15 → 16 槽位）**：按 `FM2` 与交接单 §2 #3“补齐 `mut []T` / `IsExclusiveView` 谓词行与组合矩阵格”，计划将 `SlotName` / `PRED_SLOT_NAMES` 从 15 槽位升级为 16 槽位（新增 `isExclusiveView`，`exact3` 极性，`.param _ => .no` 配合 `GroundSubst` `¬IsExclusiveView` 不变量），并与 `predicates.ts#isExclusiveViewType` 1:1 差分。请确认采用 16 槽位方案。
2. **知识包刷新涵盖 `.agents/skills/jenny-coding/references/{memory_domains,builtins_and_stdlib}.md`**：交接单点名了 `SKILL.md` 与 `jenny_syntax_card.md`，但基线扫描发现 `jenny-coding` 技能包下的两份随附参考文档 `references/memory_domains.md`（多处仍写 `[]T` 可写与 `new stack` 产 `[]T`）和 `references/builtins_and_stdlib.md`（缺 `Builtin-Prep-1..3` 与 `P-38` 方法及 `FaultCode.ExclusiveViolation`）会直接被 AI 编码代理加载。计划同批一并刷新以保证 `Phase 1.1-G4a` 知识包口径一致，请确认。
3. **`corpus.ts#isBad(o)` 将 `EXCLUSIVE_VIOLATION` 判为 `"bad"`**：为落实交接单 §2 #1“将意外触发 `EXCLUSIVE_VIOLATION` 归类为最高优先健全性缺陷”并覆盖 `fuzz.ts` 全部三档，计划在 `corpus.ts#isBad(o)` 中把 `o.kind === "fault" && o.fault === "EXCLUSIVE_VIOLATION"` 判为 `true`（同时不加入 `EXPECTED_INJECTED_FAULTS`），而 `runOne` 仍如实产出 `{ kind: "fault", fault: "EXCLUSIVE_VIOLATION" }` 供定向单测断言。请确认该口径。
4. **`IMPLEMENTING` 阶段的回归门禁命令口径**：交接单 §4 #2 要求实施方在导出副本跑 `regress.ts --full --with-cli`，但 `docs/rules/implementation_sop.md` §5 明确规定“交接单不得把实施方门禁提升到 `--full` / `--with-cli`（仅改了 `state_reset`/`spec_corpus`/`regress` 例外，本单未改三者）”。请核对线确认 `IMPLEMENTING` 阶段应按 SOP §5 跑 `regress.ts` + `--catalog`（把 `--full --with-cli` 留给验收线/合入前），还是按交接单原文直接跑 `--full --with-cli`。

---

### 第 0 步留记：需留意事项与流程摩擦

- 第 0 步需留意事项：已全部在实施阶段落地（含 `driveEx` 探针顺序修复、`FaultCode` 16→17 同步、知识包规避裸块与同步随附 `references/`）。
- 第 0 步已报流程摩擦（本阶段不重复上报）：① 交接单误写 `docs/ledger/formal_lags.md`（实际路径 `docs/ledger/formal.md`）；② 交接单 §4 #2 门禁档位与 `implementation_sop.md` §5 冲突（核对线答复确认项 4 已明确按 SOP §5 跑 `regress.ts` + `--catalog`）。

---

## §1 实施阶段总结（IMPLEMENTING，全部为根本解决，零临时补丁）

### 1.1 工作流 1：登记 `EXCLUSIVE_VIOLATION` 与 `jrt` 独占标签树预言机（`P38-Q16=A`）

1. **规范与内建真值源同步（根本解决）**：
   - `docs/design/specs/next/08_diagnostics_registry.md` §4：在运行期故障表追加 `EXCLUSIVE_VIOLATION`（级别 `可恢复`，落地 `现行`，来源 `P-38 §4.2 / Q16`，注明仅 `jrt` 参考执行发射、C99 后端不发射），运行 `node src/jenny.ts diag-sync` 生成 `compiler/src/diagnostics/registry.gen.ts`（26→27 故障名）。
   - `docs/design/specs/core/04_errors_and_effects.md`：同步将 `FaultCode` 非退役故障名计数由 16 改为 17 并补列 `ExclusiveViolation`。
   - `library/builtin/marker.jni`：在 `FaultCode` 末尾（`GcCycleLeakDetected` 之后）追加 `ExclusiveViolation`（不打乱既有判别值）；`compiler/src/sema/builtin_sync.ts:655` 在 `FAULT_CODE_NAME_MAP` 新增 `ExclusiveViolation: "EXCLUSIVE_VIOLATION"`（注：基线既有 `GcCycleLeakDetected` 未在 `FAULT_CODE_NAME_MAP` 中，按核对补充说明不顺手扩改，仅在此记录）；运行 `node src/jenny.ts builtin-sync` 同步 `builtins.gen.ts`、`builtins_ast.gen.ts`、`docs/design/specs/next/10_builtins_registry.md`。
   - 同步单测：`compiler/tests/diagnostics/run_tests.ts`（`panics.length === 27`、`PANIC_LEVELS.EXCLUSIVE_VIOLATION === "可恢复"`）与 `compiler/tests/builtins/run_tests.ts`（T16 穷尽 `match` + `.name()`、T30 计数 16→17）。
2. **`jrt` 独占借用标签树（仙人掌栈）预言机（根本解决）**：
   - `compiler/runtime/jrt.ts`：
     - 实现 `ExclCarrier` / `ExclTagNode` 标签树结构（全部挂在 `Runtime` 实例与载体对象上，0 模块级可变状态，通过 `E37`）；覆盖 4 类载体（`Vec` 堆缓冲、`[N]T` 栈槽、`new stack` 帧缓冲、`mut dyn` 宿主 `Cell`）。
     - **标签唯一持有不变量**：每个存活 `ExclTagNode` 仅由一个值槽持有；`use`/`copy`/`lread`/`tmp`/`stabilize`/`ownArg`/`dynOf`/元组与可空包装/模式窄化（`if opt is some(m)`、`match` 窄化为 `m` 建 `mut` 子标签）均通过“转移”或“新建子标签”维护单持有者，`if`/`match`/`??` 块出口释放父标签时经 `releaseExclTag` 将活跃子标签重挂到 `parent`（或 `carrier.roots`），确保 `while cur = t` 游标步进 O(1) 深度零积压。
     - **`checkExclAccess` 双向冲突校验**：既拦截活跃子标签（`accessTag.children`）的区间重叠，也拦截同层兄弟标签（`accessTag.parent ? accessTag.parent.children : accessTag.carrier.roots`）的区间重叠（精确守卫 `split_at_mut` 互不相交区间不变式，杀伤 M3 变异），同时放行并发 `"read"` 标签与互不相交区间写。
     - **拆除期与内部读者豁免**：通过 `exclTeardownDepth` 覆盖全部 7 条销毁/故障拆除路径（`exit`、`tend`、`assign`、`dropCell`、`discardValuesOnRecoverableFault`、`abortReturnOnFault`、`discardScopesAndTempsTo` 含 `owned=false` 的 `dynBinds`），在 `finally` 中幂等弹栈且不二次抛 `EXCLUSIVE_VIOLATION` 升格 `FAULT_DURING_TEARDOWN`；`probe` 等内部只读观察路径经 `internalReadDepth` 豁免。
   - `compiler/runtime/arena_rt.ts`：落实核对补充“arena 载体口径”——`ArenaChunk` **不建**重复宿主根检查表，保留 `next/04 §4.2` `active_slice_muts` / `ArenaError.Borrowed` / `RUNTIME_BORROW_VIOLATION` 既有判定；仅通过 `ArenaHost.attachArenaMutViewTag` 在 `makeSliceView(isMut=true)` 产出 `mut []T` 视图上挂载标签以支持视图间重借、`split_at_mut` 与只读降级校验。
   - **`demote` 既有与新增调用点逐一归类（按核对补充要求）**：在原有 `rt.demote(place, site, mutable = false)` 内按“源是否带标签 × 目标 `mutable`”统一分派，避免 `{...v, mutable: false}` 浅拷贝泄漏标签：
     1. `compiler/src/backend/js/gen.ts:1455`（`coerce` 只读 `TypeSlice`）：**只读降级**（`mutable = false`，创建 `"read"` 子标签）；
     2. `compiler/src/backend/js/gen.ts:2161`（函数切片形参入槽）：按形参类型 `mutable` 分派——`true` 为**独占重借**（建 `"mut"` 子标签），`false` 为**只读降级**（建 `"read"` 子标签）；
     3. `compiler/src/backend/js/gen.ts:4617`（`gv` 只读切片位置值）与 `gen.ts:4788`（`retValue` 只读切片返回）：**只读降级**（`mutable = false`）；
     4. `compiler/src/backend/js/run.ts:88`（`J.iterView` `for x in m` 遍历 `mut []T`）：**只读降级**（`mutable = false`）；
     5. `compiler/runtime/jrt.ts:6748`（`demote` 内部解包 `mut []? T` → `[]? T`）：**只读降级**（`mutable = false`）；
     6. `compiler/runtime/jrt.ts:8023`（`sliceRange` `m[i..j]` 区间下标）：**只读降级**（`mutable = false`）；
     7. `compiler/runtime/jrt.ts:9807`（`.as_slice()`）：对容器**建根只读视图** / 对 `mut []T` **只读降级**（`mutable = false`）；`jrt.ts:9808`（`.as_mut_slice()`）：对容器**建根独占视图** / 对已有 `mut []T` **独占重借**（`mutable = true`）。
   - `compiler/src/backend/js/gen.ts` & `run.ts`：
     - `dynOf` / `dynOfOwn` 透传第 4 参数 `isMutDyn` 并以 `rt.tmp` 托住临时实参；`forStmt` 外层加 `rt.enter()` 托管 `<for view>`；非装箱栈闭包 `fn[m]` 经 `rt.capExcl` + `rt.stackFn` 持有独立独占子标签；
     - `J.fillArr`（`run.ts`）以 `rt.tmp(v, site)` 持有填充源右值 `v` 并在 `catch` 中经 `rt.discard` 清理半成品元素，根治 `new stack` 数组填充源右值标签泄漏（E27 实测发现并根治）；
     - `driveEx`（`run.ts`）将 `rCell` 与 `probe(r)` 包入内层 `rt.enter()...rt.exit()` 先释放返回视图标签再 `probe(args)`，并在 `NoDriver` 路径确定性释放 `own` 实参标签；`runOneInner` 开启 `leakedExclusiveTags` 零泄漏后置审计。
   - `compiler/src/backend/js/corpus.ts` & `compiler/tools/ref_exec.ts`：`isBad` 将 `fault === "EXCLUSIVE_VIOLATION"` 恒判 `true`（且不入 `EXPECTED_INJECTED_FAULTS`）；`ref_exec.ts` 的 `CAPTURE_TAGS` / `ARENA_CAPTURE_TAGS` 增列 `"EXCLUSIVE_VIOLATION"`。
   - 新增运行期预言机单测：`jrt_tests.ts`（#141～#142，含 M1/M2/M3 靶标与 arena 载体不抢占验证）、`exec_tests.ts`（+8 组，含绕检 `--unchecked` 触发 `EXCLUSIVE_VIOLATION` 与合法递归拆分/`while cur = t`/闭包/故障复借矩阵）、`fuzz_ops_tests.ts`（+2 组，总 21/21，断言 `unitOutcome` 默认与 `acceptExpectedFaults: true` 双模式均判 `"bad"`）。

### 1.2 工作流 2：四微矩阵双轨语料、`35_k0_axiom_examples.md` 与 `regression_catalog.md`

- 新增 **33 条**独立单分支 `spec_corpus` 语料（均先在基线实测诊断码，一分支一文件）：
  - `E0106`：`N97`～`N103`、`P29`（8 条：`Q01`/`Q01c`/`Q01d`/`Q02` 双轨、`mut []? T` 窄化读 `opt`、`Q06` `split_at_mut` 解构可写正例）
  - `E0114`：`N47/`（配对 `.jni`/`.jn` 切片可变性失配）
  - `E0202`：`N143`～`N154`（12 条：双轨冻结算子、`type MutBytes` 别名、`mut []? T` 窄化写 `opt`、跨模块 `FlowContract` 等）
  - `E0203`：`N68`（`mut []T` / `mut dyn` 禁作结构体字段与容器元素）
  - `E0205`：`N13`（栈闭包捕获 `mut []T` / `mut dyn` 逃逸）
  - `E0207`：`N88`（局部根派生 `mut []T` 逃逸）
  - `E0339`：`N205`（`mut []T` 调用 `[]T` 的 `mut self` 扩展方法不回退，实测报 `E0339`）
  - `E0345`：`N428`、`N429/`、`N430/`（3 条：跨模块同名异源 `mut []a.Item` vs `mut []b.Item`、不可协变 `[]T → mut []T` 等）
  - `E0515`：`N86`～`N89`（4 条：`IsExclusiveView` 禁作泛型实参、`Q11` 双轨）
  - `E0519`：`N43/`（跨模块私有字段经 `mut []T` 访问）
  - `W0304`：`N15`（`mut []T?` 歧义提示 `mut []? T`）
- `docs/design/specs/tests/35_k0_axiom_examples.md`：新增 `A3-P5`、`A3-N10`、`A3-N11`、`A3-N12` 共 4 条 `k0` `run` 用例（E14 共 79 条，run 50/50）；同步登记至 `docs/design/specs/tests/regression_catalog.md` §3 `A3` 与 §1 全项最新基线。

### 1.3 工作流 3：形式化预言机（Lean 4 `Predicates.lean` + 16 槽位 `E42` + `FM2`）

- `formal/JennyCore/Predicates.lean`（按核对补充“形式化取值更正”严格对齐 `compiler/src/sema/predicates.ts`）：
  - 新增 `STy.mutSlice`、`STy.mutDyn`；全部 15 个既有谓词槽上 `.mutSlice t` 严格等于 `.slice t`、`.mutDyn` 严格等于 `.dyn`；
  - 新增 `isExclusiveView` / `isExclusiveView3`（按真实 `STy` 构造子 `.prod`/`.opt`/`.result`/`.array`/`.vec`/结构性内建/`.struct`/`.enum` 折叠为“或”，引用构造器为 `false`；`.param _ => .no`），并将 `SlotName` 从 15 槽升级为 **16 槽**（新增 `SlotName.isExclusiveView`，`exact3` 极性），`GroundSubst` 补第 4 合取项 `isExclusiveView (σ i) = false`（落实 `P38-Q10`）；
  - 新增 3 条公开定理（`mutSlice_row`、`mutDyn_row`、`exclusiveView_not_arena`）、5 条 `f1Probes`（108/108）、13 条谓词规格 `L6`（133 条）与 40 条矩阵规格 `M10`（238 条）；`needsParenForRefInner` 对 `.mutSlice`/`.mutDyn` 返回 `false` 规避 `E0105`；
- `formal/tools/audit_axioms.lean`：`Predicates.lean` 审计定理数 50 → 53（总 226/226，零 `sorry`/公理）；
- `compiler/tools/formal_diff.ts`：`PRED_SLOT_NAMES` 15 → 16（追加 `"isExclusiveView"` 调 `isExclusiveViewType(ix, t)`）；运行 `formal_check.ts sync` 重导 `formal/vectors/f1_predicates.json`；
- `docs/ledger/formal.md#fm2`：状态更新为 `已修，待独立验收` 并追加状态轨迹。

### 1.4 工作流 4：编码知识包刷新（`Phase 1.1-G4a`）、新台账与提案/规划状态

- 刷新全部 4 份知识包文件（合并 `Builtin-Prep-1..3` 与 `P-38` 全部新规则，缩窄独占借用优先推荐行内临时传参或抽小函数，`if true { ... }` 仅作兜底写法；新增 `fill_inc` + `new stack` 示例经 `jenny check` 零错零警且 `jenny run` 实跑通过）：
  - `.agents/skills/jenny-coding/SKILL.md`
  - `.agents/skills/jenny-coding/references/memory_domains.md`
  - `.agents/skills/jenny-coding/references/builtins_and_stdlib.md`
  - `benchmarks/eval/jenny_syntax_card.md`
- 通过 `node tools/ledger_seq.ts alloc` 取号并新增 2 条台账（按核对补充要求）：
  - **`D378`**（`docs/ledger/compiler.md`）：`ownership_checker.ts:140,142,3357,3668` 的 `E0106`/`E0202` 修复建议推荐不存在的裸块 `{ ... }`（关联 `P38-Q14`）；
  - **`G-54`**（`docs/ledger/spec_gap_ledger.md`）：`P-38` §2.5 微矩阵 2 对 `impl mut []i64` 写 `E0513` 与 `next/00` `ImplDecl` 文法仅收 `TypePath`（实报 `E0105`）的规范内部不一致（待用户裁定）。
- 提案与规划状态同步：
  - `docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md` 卷首与 `docs/design/specs/proposal/README.md`：`P-38` 标记为“全案实施完成（`P38-2` 自检通过，待独立验收）”；
  - `docs/plan/todo.md` §4.2 `Phase 1.1-G4a`：注明已同步刷新，`🔎 自检通过，待独立验收`（复选框保持 `[ ]` 留待验收线收口）。

---

## §2 运行期影响核对（按核对补充“运行期影响预测”）

启用 `jrt` 独占标签树后，对全量既有运行期套件（`jrt_tests`、`exec_tests`、`fuzz_ops_tests`、`E21`/`E22`、`E23` `ref_exec`、`E27`～`E29`、`E32`～`E33`）逐一实测核对，**仅 2 处 P-38 之前书写的既有运行期单测**存在“独占切片存活期直接访问宿主”或“对只读 `[]i64` 写元素”的旧写法，其余全部既有运行期用例零误报通过：

| 文件与位置 | 原基线写法与触发原因 | 处置口径 |
| :--- | :--- | :--- |
| `compiler/tests/runtime/jrt_tests.ts:8238-8246`（`D336` `[N]T` 双向同步单测） | `sa = a.as_mut_slice()` 仍存活时直接读写宿主 `a[0]`/`a[1]` 并再读 `sa[1]`，按 `P-38 §4.2` 宿主直访覆盖区间立报 `EXCLUSIVE_VIOLATION` | 将 `sa` 写入段包入内层 `rt.enter()...rt.exit()`，退出后直访 `a[0]==99`、写 `a[1]=88` 再以 `as_slice()` 观测 `88`，保留双向内存同步断言且遵守 `P-38` 独占语义 |
| `compiler/tests/runtime/exec_tests.ts:956`（`S2.1` `new stack` 帧栈分配单测） | 写 `val s: []i64 = new stack [n]i64 { fill: 0 }` 后执行 `s[i] = ...`，开启只读降级标签后对只读 `[]i64` 写元素立报 `EXCLUSIVE_VIOLATION` | 按 `P-38` 语义改写为 `val s: mut []i64 = new stack [n]i64 { fill: 0 }`，保持原 `new stack` 动态分配与写后求和验证意图 |

---

## §3 实测验证结果

### 3.1 静态门禁、类型检查、文档审计与全量回归（`regress.ts` + `--catalog`）

- `npm --prefix tools run typecheck`：**0 错误**；
- `cd compiler && npm run typecheck`：**0 错误**；
- `cd compiler && node tools/docs_audit.ts`：**退出码 0**（核心文档 222 文件失效链接 0 个；`AGENTS.md` 5.3 KB、`MEMORY.md` 37.0 KB、§1 4.3 KB）；
- 四项 `*-check`：**全部零漂移**（`diag-check` 144 码 / 28 别名 / 27 panic 名；`builtin-check` 57 类 / 3 错误 / 50 常量 / 564 方法；`attr-check` 11 属性；`grammar-check` 四方一致）；
- `cd compiler && node tools/regress.ts --catalog`：**出处 314 个 ID，清单 314 个 ID，一致**；
- `cd compiler && node tools/regress.ts`（按核对线确认项 4 执行标准实施门禁）：**46 / 46 项全部通过**（总耗时 205.3s）：
  - `E14` K0 公理语料：共 79 条，run 50/50，gap 3，parse 26；
  - `E15` 规范审计：178 条（D1 20、D2 0、D3 13、D3f 26、D4 69、D5 50）；
  - `E16` 规范语料：共 3105 条，run 3083/3083，gap 18，known 4；
  - `E18` 参考执行运行时：142 passed；
  - `E19` 类型检查：tsc 0 错误；
  - `E20` 参考执行：188 passed；
  - `E23` 参考执行·差分：接受且干净 642、接受但未验证 249、**健全性缺陷 0/0、审计缺陷 0**、拒绝且违例 362、拒绝且 illtyped 336、疑似误拒 235、内存未验证 115、非内存 1094；
  - `E24` 差分模糊（默认种子 1 × 1000）：接受 115（干净 88/未验证 27）、拒绝 578、**健全性缺陷 0/0、审计缺陷 0**；
  - `E27` 视图逃逸矩阵：1206 组合（接受 386、异常 0）；`E28` 类型矩阵通过；`E29` 规则矩阵：960 组合（接受 371、异常 0）；
  - `E32` 转换网格 v2：3143 格（正向 2483/2483、负向 660/660）；`E33` R15 探针：1145/1145 符合；
  - `E34` 能力缺口门禁：3194 单元，接受 891，capability 0；`E36` typeOf 冲突：7695 单元，758650 次求值，冲突 0；
  - `E37` 模块级状态登记守卫：`src` 16/16、`runtime` 0/0，一致；`E41` Arena 检查消除差分：79 例分歧 0；
  - `E42` 形式化预言机差分：`predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`；
  - `E43` 导入方向守卫：25 文件 0 违规，自检 30/30；`E46` GC 与故障算子单测：21 passed, 0 failed。

### 3.2 形式化工具链全模式验证（Lean 4 + TLA+）

- `PATH="$HOME/.elan/bin:$PATH" node tools/formal_check.ts check --mode all`：**全部通过**（X1: 0 `sorry`/`axiom`/`native_decide`；X2: `lake build` 23 jobs 0 warnings；X3: F0 17/17、F1 108/108、F2 29/29、B2 24/24；X4: 226/226 定理全在白名单内；X5: 派生向量 0 漂移；X6: TLA+ 与 14 条变异全杀）；
- `cd compiler && node tools/formal_diff.ts --no-formal-lags`：**PASS**（`predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`）。

### 3.3 三档差分模糊验证（批次 `fuzz_seeds.json` 新取号，全开 `EXCLUSIVE_VIOLATION` 守卫）

已在 `docs/orchestrator/batches/B-20261204-p38-mut-slice/fuzz_seeds.json` 登记种子 `180747008`～`180747011`（`phase: "IMPLEMENTING"`）：

| 种子 | 档位与命令 | 实测结果 |
| :--- | :--- | :--- |
| `180747008` | 常规档：`fuzz.ts --n 3000 --seed 180747008` | **EXIT 0**：2,053 变异体、141,906 步，接受 326（干净 233 / 未验证 93），拒绝 1,727，**健全性缺陷 0/0、审计缺陷 0、R5b 0** |
| `180747009` | `--gc-audit=stress` 档：`fuzz.ts --n 3000 --seed 180747009 --gc-audit=stress` | 1,996 变异体、255,601 步，**健全性缺陷 0/0、R5b 0**；命中 1 例**既有基线已登记台账缺陷 `D377`**（`W0308/W0308-N16` `make_cb(own c)`，与 P-38 无关） |
| `180747011` | `--gc-audit=stress` 补跑新种子：`fuzz.ts --n 3000 --seed 180747011 --gc-audit=stress` | **EXIT 0**：2,043 变异体、357,301 步，接受 303（干净 222 / 未验证 81），拒绝 1,740，**健全性缺陷 0/0、审计缺陷 0、R5b 0** |
| `180747010` | `--gc-fault` 档：`fuzz.ts --n 3000 --seed 180747010 --gc-fault` | **EXIT 0**：1,616 变异体、1,512,548 步，接受 1,405（干净 1,188 / 未验证 217），拒绝 211，`rc_only` 144 次（检出预期残余强环 11 次），**健全性缺陷 0/0、审计缺陷 0、R5b 0** |

### 3.4 四刀撤回变异实测（在干净导出副本 `/tmp/jenny_mut_p38_2` 上执行，执行完毕自动清理）

| 变异 | 撤回内容 | 实测变红输出行 |
| :--- | :--- | :--- |
| **M1** | 在副本 `compiler/runtime/jrt.ts` 中禁用 `checkExclAccess` 冲突校验 | `jrt_tests.ts` 失败：`AssertionError [ERR_ASSERTION]: Missing expected exception: 同源第二次 as_mut_slice 应抛 EXCLUSIVE_VIOLATION` |
| **M2** | 在副本 `compiler/runtime/jrt.ts` 中禁用可恢复故障拆除路径上的 `releaseExclTagsInValue` 弹栈 | `jrt_tests.ts:8532` 失败：`Fault { fault: 'EXCLUSIVE_VIOLATION', site: 't' }`（故障恢复后复借误报并暴露标签残留） |
| **M3** | 在副本 `compiler/runtime/jrt.ts` 中令 `splitAtMut` 两子标签共享父完整区间 `[w.lo, w.hi)` | `jrt_tests.ts:8475` 失败：`Fault { fault: 'EXCLUSIVE_VIOLATION', site: 't' }`（兄弟区间重叠校验立即捕获） |
| **M4** | 在副本 `formal/vectors/f1_predicates.json` 中翻转 `pred.mutSlice.i64` 的 `isExclusiveView` 预期值 | `formal_diff.ts --no-formal-lags` 失败：`predicate pred.mutSlice.i64 失配：isExclusiveView: expected=no, actual=yes (predicate 132/133)` |

---

## §4 没做 / 交接给验收线事项

1. **未做项**：无（交接单 §2 全部 4 项、第 0 步核对补充全部 13 条及返工清单全部 4 项均已完成；按核对线确认项 4，`regress.ts --full` 留由验收线跑、`--with-cli` 留合入 `develop` 前跑）。
2. **交接验收线收口**：独立验收通过后，请将 `P-38` 提案卷首与 `docs/design/specs/proposal/README.md` 状态由“自检通过，待独立验收”更新为“已验收”，关闭 `docs/ledger/formal.md#fm2`，并勾选 `docs/plan/todo.md` §4.2 `Phase 1.1-G4a`。

---

## §5 返工轮修复与实测记录（2026-12-04，全部为根本解决，零临时补丁）

针对独立验收退回报告（`docs/tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md`）列出的 4 项返工清单，逐项按根本方案落地并完成全量复测：

### 5.1 返工项 1：临时独占/读冻结标签借用区间统一对齐（根本解决）

- **根因诊断**：首轮将所有语句级临时槽（含 `dyn`/`mut dyn` 实参擦除、被消费的右值切片/重借视图、`if`/`match`/`guard` 条件与被匹配表达式求值临时值）统一托在 `rt.temps` 直到整条语句 `rt.tend` 才释放，导致运行时标签寿命严格长于静态检查器的调用级/操作数级/条件级借用区间，从而在同语句后续操作数或条件体访问原宿主时误报 `EXCLUSIVE_VIOLATION`（验收探针 `F01`–`F10`、`K02`、`K04` 共 12 例）。同时 `jrt.ts` `copy()` 未处理 `exclOwned === true` 的 `Loc` 转移，`mut dyn` 复制时需守住单持有者不变量。
- **架构级根治方案（零按句型特判）**：
  1. **`compiler/runtime/jrt.ts`**：
     - 扩展 `releaseExclTagsInValue(v, seen, skipTags)` 支持跳过需要保留的返回值/绑定标签集合；
     - 新增 `hasExclTagInValue(v)`、`hasLiveTempExclFrom(mark)`、`releaseTempExclCells(ls, keep)`、`releaseTempExclFrom(mark, keep)` 与 `evalOperand(p, mark, site)`；
     - 核心不变量：**仅在借用区间边界释放 `[mark, temps.length)` 中挂在临时槽上的 `ExclTagNode`（绝不提前销毁 `Vec`/`String`/`heap`/`gc`/`arena` 等拥有容器，后者仍严格归语句末 `rt.tend` 管辖）**；凡随返回值或绑定（如 `keep(m)`、`id_dyn(mut c)`、`split_at_mut`、`if opt is some(m)`、`match` 臂绑定）转移出去的存活子标签，由 `releaseExclTag` 自动重挂至 `parent` 或 `carrier.roots`，使返回重借与原宿主互斥关系完整保留；
     - `evalOperand` 对纯原始值（`int`/`char`/`bool`/`float`/`null`）零成本做值快照，对非原始 `TrivialCopy`/`SharedValue` 仅在 `hasLiveTempExclFrom(mark)` 为真时快照（使既有黄金 GC 事件流与 `profiler_tests` 14/14 零扰动），对 `UniqueMove` 与带独占标签值保留原 `Loc`；
     - 在 `copy()` 补齐 `case "loc"` 对 `exclOwned === true` 的单持有者转移。
  2. **`compiler/src/backend/js/gen.ts`**：
     - 新增 `emitExclMark()`（`const $emN = rt.tmark()`）与 `emitReleaseExclFrom(mark, keepCells)`；
     - 将 `exclMark` 统一接入全部调用路径的 `wrapCallWithGuards` / `wrapEmittedLinesWithGuards` / `wrapActionWithGuards`（普通调用、泛型函数/方法、成员方法、静态/关联函数、类型集/类型形参分发、`std.mem.{swap,replace,take}`、`extern`、函数值调用、`assert`），在 `finally` 中执行 `rt.releaseTempExclFrom(exclMark, $r)`；
     - 将 `argByParam` 与 `arg` 中 `dyn`/`mut dyn` 实参擦除统一用 `rt.tmp(..., st)` 托管，使调用返前即经 `exclMark` 释放、若后续实参抛故障则经 `tend` 零泄漏清理；
     - 在实参求值（`arg`）、二元左右操作数（`binary`）、下标与切片基址/索引（`IndexExpr`）、普通与复合赋值（`AssignStmt`）、`gv`、`dynOfExpr`、`UnaryExpr`、`CastExpr`、`OptChainExpr` 统一接入 `tmark` + `evalOperand` + `releaseTempExclFrom`；
     - 在控制流条件与模式匹配（`condP` 含普通条件/`IsTestExpr` `then`+`else`+延迟 `&&`/`nullable_narrow`，`matchExpr` 选中臂 `body()` 内在守卫通过后释放被匹配临时标签并保留臂绑定、`guardStmt` 全三路）统一释放条件/被匹配表达式上的临时标签；`declareMatches` 返回绑定 `Cell` 变量名列表供 `keep` 透传。
  - **修法性质**：**根本解决**（零临时补丁，零 `R<n>` 标注，零新增模块级状态，未改动任何 `P38-1` 静态检查器语义）。

### 5.2 返工项 2：回归锁补齐（`exec_tests.ts` #189～#191）

- **`compiler/tests/runtime/exec_tests.ts`**（188 → **191 通过**）：
  - **#189**：逐一以 `compileChecked`（断言 0 诊断）编译并运行全部 11 份单文件验收探针（`F01`–`F10`、`K02`），断言 `pass`、精确计算返回值（`15n`/`16n`/`17n`/`14n`/`6n`/`8n`/`8n`/`9n`/`2n`/`3n`/`479188n`）及 `leakedExclusiveTags(0) === 0`；
  - **#190**：以真实 CLI 驱动多模块探针 `K04_mod_qualified`（`check` 0 错 + `run` `pass == 1008`），并新增正交变体套件覆盖 `match` 被匹配表达式（含 `guard` 与 `some(m)` 绑定）、`if ... is`、`guard` 语句、`.len()` 方法接收者、反向求值序 `v[0] + v.as_mut_slice()[0]`、赋值与复合赋值 `v[0] = v.as_mut_slice()[0]` / `v[0] += v.as_mut_slice()[0]`、元组/多实参/一元 `-`/`.as<i32>()`、`keep(m).len() + m[0]`、`id_dyn(mut cnt).peek() + cnt.x`、`once(id_dyn(mut cnt)) + cnt.x`，全部 `compileChecked` 0 错、`pass`、精确值断言且 `leakedExclusiveTags(0) === 0`；
  - **#191**：补锁 4 组防回归与 V1 绕检反例（`b_ro_view_write` 镜像 `B02_ro_write.jn`、`b_keep_ret_protects_host`、`b_id_dyn_ret_protects_host`、`b_same_call_double_mut_slice`），均断言精确触发 `EXCLUSIVE_VIOLATION` 且 `leakedExclusiveTags(0) === 0`。

### 5.3 返工项 3：V1 只读降级禁写分支直接单测与撤回变异双杀

- **`compiler/tests/runtime/jrt_tests.ts`**（142 → **143 通过**）：新增 #143 直测 `jrt.ts:1934`（`accessTag.kind === "read" && mode === "write"`）：对 `m = v.as_mut_slice()` 经 `r = rt.demote(m, S, false)` 降级后强制写 `r[0]`（`rt.indexSet`）及经 `rt.lwrite` 写入均断言抛 `EXCLUSIVE_VIOLATION`（消息含 `经只读降级标签`），并验证 `releaseTempExclCells` 对无子标签临时槽立即解锁宿主、对含 `keep` 子标签临时槽重挂子标签持续护住宿主。
- **V1 撤回变异实测（干净导出副本 `/tmp/jenny_rework_v1_*`，执行后自动清理）**：在副本中把 `jrt.ts:1934` 的 `if (accessTag.kind === "read" && mode === "write")` 替换为 `if (false && accessTag.kind === "read" && mode === "write")`：
  - `jrt_tests.ts` **变红（EXIT 1）**：`AssertionError [ERR_ASSERTION]: Missing expected exception: P38-2 V1: rt.indexSet 经只读降级标签写入必须抛 EXCLUSIVE_VIOLATION`；
  - `exec_tests.ts` **变红（EXIT 1）**：`AssertionError [ERR_ASSERTION]: b_ro_view_write 经只读降级视图绕检写入必须抛 EXCLUSIVE_VIOLATION (actual: 'pass', expected: 'fault')`。

### 5.4 返工项 4：干净导出副本探针脚本与全量门禁复测

- **代码提交**：`56bfbb4e`（`[agy-code] fix(jrt): 对齐临时独占标签借用区间并补齐 P38-2 返工锁`）；
- **干净导出副本验收探针（`git archive 56bfbb4e` → `/tmp/jenny_p38_2_rework_export_*`）**：
  - `bash docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/run.sh "$TMPDIR"`：**EXIT 0，51 / 51 项（33 组探针）全部 OK**（`K01`–`K08` check+run 全 OK、`F01`–`F10` check+run 全 OK、`B01` × 14 全 `want=EXCLUSIVE_VIOLATION OK`、`B02` `want=EXCLUSIVE_VIOLATION OK`）；
- **类型检查、性能剖析与文档审计**：
  - `npm --prefix tools run typecheck`：**0 错误**；`cd compiler && npm run typecheck`：**0 错误**；
  - `cd compiler && node tests/runtime/profiler_tests.ts`：**14 / 14 passed**；
  - `cd compiler && node tools/docs_audit.ts`：**退出码 0**（222 文件失效链接 0 个）；
- **全量回归与目录一致性**：
  - `cd compiler && node tools/regress.ts --catalog`：**出处 314 个 ID，清单 314 个 ID，一致**；
  - `cd compiler && node tools/regress.ts`：**46 / 46 项全部通过**（总耗时 206.4s）：
    - `E18` `jrt_tests.ts`：**143 passed**；
    - `E20` `exec_tests.ts`：**191 passed**；
    - `E23` `ref_exec.ts`：接受且干净 642、接受但未验证 249、**健全性缺陷 0/0、审计缺陷 0**、拒绝且违例 **361**、拒绝且 illtyped 336、疑似误拒 235、内存未验证 115、非内存 **1095**；
    - `E24` `fuzz.ts`（默认种子 1 × 1000）：接受 115（干净 88 / 未验证 27）、拒绝 578、**健全性缺陷 0/0、审计缺陷 0**；
    - `E37` 模块级状态守卫：`src 16/16, runtime 0/0`；
    - `E42` 形式化预言机差分：`predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`；
    - `E45` `profiler_tests.ts`：14/14 通过；`E46` `fuzz_ops_tests.ts`：21/21 通过。

---

## 需留意事项（告知）

1. **新登记 2 条台账（按核对补充要求）**：① `docs/ledger/compiler.md` 新登记 `D378`（`ownership_checker.ts` `E0106`/`E0202` 修复建议推荐不存在的裸块 `{ ... }`，关联 `P38-Q14`）；② `docs/ledger/spec_gap_ledger.md` 新登记 `G-54`（`P-38` §2.5 微矩阵 2 `impl mut []i64` 写 `E0513` 与 `next/00` `ImplDecl` 文法仅收 `TypePath` 实报 `E0105` 不一致，待用户裁定）。
2. **`docs/ledger/formal.md#fm2` 已修待验收**：Lean 4 `Predicates.lean` 与 `formal_diff.ts` 已升级为 16 槽位（新增 `isExclusiveView`），`predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`，`FM2` 待独立验收关闭。
3. **两处 P-38 前既有运行期单测按独占语义同步调整**：`compiler/tests/runtime/jrt_tests.ts:8238-8246`（`D336` `[N]T` 双向同步单测将 `sa` 放入内层作用域后再直访宿主）与 `compiler/tests/runtime/exec_tests.ts:956`（`S2.1` `new stack` 单测标注由 `[]i64` 改为 `mut []i64`）。
4. **`compiler/src/sema/builtin_sync.ts` `FAULT_CODE_NAME_MAP` 基线既有缺项**：本单已补入 `ExclusiveViolation: "EXCLUSIVE_VIOLATION"`；既有 `GcCycleLeakDetected` 仍不在该映射中（按核对补充说明未顺手扩改）。
5. **Fuzz `--gc-audit=stress` 种子 `180747009` 命中既有基线已登记缺陷 `D377`**：`180747009` 在 `W0308/W0308-N16`（`make_cb(own c)`）触发基线已登记审计缺陷 `D377`（0 健全性缺陷，与 P-38 无关）；已另取新种子 `180747011` 重跑 `--gc-audit=stress` 3000 轮 EXIT 0（0 健全性缺陷、0 审计缺陷、0 R5b），两颗种子均已如实登记于批次 `fuzz_seeds.json`。
6. **返工轮 `E23` 差分归类收敛（`拒绝且违例 362→361`、`非内存规则拒绝 1094→1095`）**：对齐临时独占标签借用区间后，既有 1 条原因临时视图寿命过长误报 `EXCLUSIVE_VIOLATION` 的非内存被拒语料单元不再误报，回归正常非内存归类，`健全性缺陷` 保持 `0/0`。
7. **`P-38` 提案与 `Phase 1.1-G4a` 待验收收口**：提案卷首、`proposal/README.md` 与 `docs/plan/todo.md` §4.2 均按规程标至“自检通过，待独立验收”，待验收线收口为“已验收”并勾 `[x]`。

---

## 流程摩擦

无（实施与返工阶段均无新增流程摩擦；第 0 步已报两项不再重复上报）。
