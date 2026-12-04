# 任务日志：`T-20261204-p38-2-jrt-oracle-and-formal`（`P-38` 第 2 步收官：`P38-2`）

- **交接单：** [`docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md`](../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)
- **落地提案：** [`P-38 v2.2`](../../design/specs/proposal/explicit_mut_slice_proposal.md)（第 2/2 步收官，落实 `P38-Q16=A`、§4.2、§5 四张微矩阵、附录 A.9 双轨探针与 §7.2 `P38-2`）
- **工作分支：** `orch/T-20261204-p38-2-jrt-oracle-and-formal`
- **基准 `HEAD`：** `a6f1c52b`（对照基准 `develop` @ `9fc3d58f`，已含 `P38-1` 合并提交 `039a3669`）
- **当前阶段：** 第 0 步（全触点扫描 + 结构设计卡 + `impact-predict`，核对线放行后进入实现）
- **关联台账与规划：** 清零 [`docs/ledger/formal.md#fm2`](../../ledger/formal.md#fm2)；同步完成 [`docs/plan/todo.md`](../../plan/todo.md) §4.2 `Phase 1.1-G4a`（编码知识包同步刷新）。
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
| **W4. 编码知识包与提案收尾** | `.agents/skills/jenny-coding/SKILL.md`、`.agents/skills/jenny-coding/references/memory_domains.md`、`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`、`benchmarks/eval/jenny_syntax_card.md`、`docs/design/specs/proposal/explicit_mut_slice_proposal.md`、`docs/design/specs/proposal/README.md`、`docs/plan/todo.md` §4.2 | 见 §0.5 清理清单；合并吸收 `Builtin-Prep-1`～`3` 与 `P-38` 全部定型规则，同步更新提案与 `todo.md` 状态 |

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

基线实测：`P38-1`（`039a3669`）已新增 42 条 `spec_corpus` 用例（`E0106-N87..N96/P27..P28`、`E0202-N135..N142/P32`、`E0203-N61..N67`、`E0325-P4..P5`、`E0327-N9..N10`、`E0340-N9`、`E0345-N426..N427`、`E0515-N80..N85`、`W0203-N8`）。对照 [`docs/tests/2026-12-03_p38_review_probes/`](../../tests/2026-12-03_p38_review_probes/) 16 个探针与提案 §5 四张微矩阵，精确缺口如下：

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
   - `docs/design/specs/proposal/explicit_mut_slice_proposal.md` 卷首状态与 `docs/design/specs/proposal/README.md`：`P-38` 标记为“全案实施完成，待独立验收”；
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

## 需留意事项（告知）

1. **发现并一并根治 `run.ts#driveEx` 返回独占视图探针顺序陷阱**：`compiler/src/backend/js/run.ts:995-1008` 当前在 `<驱动返回值>` `rCell` 存活期探查 `args`，一旦开启 `jrt` 独占标签栈，任何合法返回 `mut []T` 的函数（如 `fn head(s: mut []i64) -> mut []i64`）都会在 `driveEx` 中误报 `EXCLUSIVE_VIOLATION`。本单将把 `rCell` 包入内层作用域先释放再探查 `args`，并在 `NoDriver` 路径保证零标签泄漏。
2. **`FaultCode` 变体数 16→17 需同步既有穷尽匹配单测**：新增 `FaultCode.ExclusiveViolation` 后，全仓 `spec_corpus/` 0 处引用 `FaultCode`，但 `compiler/tests/builtins/run_tests.ts`（T16 穷尽 `match` 与 T30 计数）及 `compiler/tests/diagnostics/run_tests.ts`（`panics.length === 26` 快照）将同批同步更新。
3. **独立裸块 `{ ... }` 在现行语法中不存在**：CLI 实测 `a6f1c52b` 下裸块语句报 `E0105`，故 `Phase 1.1-G4a` 知识包（`SKILL.md` 与 `jenny_syntax_card.md`）中“缩窄独占借用作用域”的示例将统一采用合法语法 `if true { val m = v.as_mut_slice(); ... }` 或行内传参，并全部经编译器实测校验。
4. **知识包刷新范围顺延覆盖技能随附 `references/`**：`.agents/skills/jenny-coding/references/{memory_domains,builtins_and_stdlib}.md` 含旧 `[]T` 写元素与过时内建清单，将与 `SKILL.md`、`jenny_syntax_card.md` 同批刷新避免自相矛盾。

---

## 流程摩擦

1. **交接单台账路径与仓库实际文件名不一致**：`docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md` 多处引用 `docs/ledger/formal_lags.md`，但仓库中该文件不存在，实际形式化滞后台账路径为 `docs/ledger/formal.md`（内含 `FM2`）。本步设计卡已按实际路径 `docs/ledger/formal.md` 对账并登记。
2. **交接单 §4 #2 实施方门禁档位与 `implementation_sop.md` §5 冲突**：`implementation_sop.md` §5 规定交接单不得将实施方 G4 提升到 `--full` / `--with-cli`（除改动 `state_reset`/`spec_corpus`/`regress` 等例外，本单不触及三者），而交接单 §4 #2 写了 `regress.ts --full --with-cli`。已在“请验收线确认项 #4”提请核对线明确 `IMPLEMENTING` 阶段实跑档位。
