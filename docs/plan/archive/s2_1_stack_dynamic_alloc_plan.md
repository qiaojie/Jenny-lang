# S2.1 实施计划：栈动态分配与 `new` 选项（`next/07` §2、§3.1 同步部分、§4、§5）

> **状态（2026-11-10）：✅ 已完成**，与 S2.1b 一起验收通过（[S2.1b 阶段复验报告](../../tests/2026-11-10_s2_1b_stage_recheck.md) §2：S2.1 验收报告 §8 的反例按现行语法逐条复跑，全部符合）。下一行是 S2.1 当时的状态记录。
> 状态：验收修复已提交、待复验（2026-11-02 开工，分支 `S2.1`，基线 `S2.0` @a678710；同日首轮独立验收**不通过**——5 Blocker / 1 Major / 5 Minor，[验收报告](../../tests/2026-11-02_s2_1_acceptance.md)；全部发现项已按用户裁定在本片清零，修复记录见日志「验收修复」节）
> 总计划条目：[`./next_full_implementation_plan.md`](../next_full_implementation_plan.md) S2.1 行
> 规范依据：[`../design/specs/next/07_stack_dynamic_alloc.md`](../../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md)、[`../design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §3.3 / 附录 A、[`../design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)、`next/02` §6.4

## 1. 目标与范围

`new stack [n]T { fill: v }`（运行期尺寸的帧栈动态分配，结果 `[]T`、`Origin = {LocalFrame}`）端到端落地：语法门禁放开 → 静态诊断 → 类型/Origin → Core 脱糖与所有权检查 → JS 参考后端 → `jrt` 审计运行时生命周期/失效 → 语料与测试。

同时放开 `new(...)` 运行期选项的语法通道，按头白名单静态检查（`E0308`）。

### 范围边界（Non-goals）

- **不做** `new gc / shared / handle / arena` 的分配语义；这些头维持门禁 `E0109`（`E0308-P1/N2` 语料维持 `vnext: true`）。
- **不做** `async fn` / `.await`（S3.1）；跨 `.await` 的 `LocalFrame` 检查按 `next/07 §5.1` 属直接规则，本片只产出 Origin 令牌供该阶段消费。
- **不做** `new stack` 切片扩容（规范 §2.4 已裁定不可扩容）。
- **不做** `new heap` 的运行期长度收紧：`inNewConstruct` 对 heap 操作数同样放行非定长（既有行为，本片保留、日志登记）。
- `level` 选项的**值**仅做类型检查（`u16`）；`shared` 分配语义不落地，选项无运行期消费点。

## 2. 规范漂移处置（先登记、后实施）

| # | 发现 | 处置 |
| :-- | :--- | :--- |
| D1 | 总计划 S2.1 行写 `STACK_ALLOC_FAILED` | next/08 §4 已把该名**退役**拆为 `OUT_OF_MEMORY`（致命）与 `STACK_ALLOC_BAD_LENGTH`（可恢复：`n < 0` 或超单次上限）。本片按注册表落地 `STACK_ALLOC_BAD_LENGTH`，计划行在日志中说明 |
| D2 | next/00 附录 A `NewOption` 行尾注释 `deferred`、`NewHead` 注释把 `stack` 列入 deferred、§3.3 deferred 清单含 `new stack` / `new(level: n)` | 同批更新：`stack` 与选项括注改为"已实现（S2.1）"；`NewOption` 注释去 deferred；`NewHead` 注释改为 `heap / stack 为实现；gc / shared / handle / arena deferred` |
| D3 | next/07 卷首标注"候选 / MVP 准出前编译器不实现" | 卷首加注：S2.1 经总计划授权实现 §2、§3.1 同步函数部分、§4、§5 静态规则；§3.1 第 4 条 `async fn` 织入随 S3.1 |
| D4 | next/08 中 `E0308`–`E0310`、`W0303`、`STACK_ALLOC_BAD_LENGTH` 状态 `vnext` | 落地后改 `现行`，`diag-sync` 重生成 |

## 3. 架构方案（已定）

### 3.1 语法与门禁

- **ebnf_sync.ts**：`WHOLE_DEFERRED_PRODUCTIONS` 移除 `NewOption`（附录 A 注释同步去 deferred）；`PARTIAL_DEFERRED_PRODUCTIONS` 的 `NewHead` 理由文本更新。`grammar-sync` 重生成 `jenny_grammar.spec.ts` 与 `GRAMMAR_CHECKLIST`（`NewOption` tier `vnext`→`mvp`）。
- **syntax/new_expr/index.ts**：删除 `NewOption` 门禁规则；`NewHead` 非恢复头规则改为 `ctor !== "heap" && ctor !== "stack"`；恢复头（weak/borrow/raw）规则不动。

### 3.2 静态诊断（decl_check `NewExpr` 分支）

- `E0308`：选项名白名单 = 仅 `shared` 接受 `level`（next/02 §6.4，类型 `u16`）；其余头写选项、或 `shared` 写其他名 → `E0308`。接受的选项值按 `u16` 走 `checkLit`；拒绝的不深查（已报 E0308）。
- `E0309`：`new stack` 操作数不是 `ConstructExpr + ArrayHead + FillInit` → `E0309`（覆盖 `new stack Packet{}`、`new stack [n]u8 {1,2}`、非构造操作数）。
- `E0310`：`trivialCopyType(ix, T) === "yes" && isViewType(ix, T) === "no"` 之外 → `E0310`。`ix = { ...predIx, typeParams: ctx.typeParams }` 使泛型 `T: TrivialCopy` 正判；谓词返回 `deferred`（含未知片段）按 Q4 **不报**（等号判定即保守放行）。
- `W0303`：`h.len` 为编译期常量（int 字面量 / `evalConstTypeQuery` 命中 / `evalConstVal(..., ISIZE, ..., emitDiag=false)` 得 `int`）→ `W0303`。
- `typeOf(NewExpr)`：`stack` + ArrayHead → `TypeSlice{elem}`（非 ArrayHead 返回 `null`）；`heap` 维持 `TypeRef heap`。
- 操作数 `checkLit` 沿用 `inNewConstruct`（ArrayHead 长度非常量免检，§2.5 "动态长度只在此处允许"）。
- `drop s` → 已有 `E0221`（`own` 分支对视图类型的既有判定），无需改动。

### 3.3 Core 脱糖与 Origin

- **core_ast.ts**：新增 `CoreExpr` 变体 `stackalloc { len, fill, elem: CoreType, span }`。
- **desugar.ts**：`NewExpr` 且 `ctor === "stack"` 且操作数为 `ConstructExpr+ArrayHead+FillInit` → `stackalloc{len, fill, elem: coreType(elem)}`；畸形操作数（E0309 已报）按既有 `seq` 兜底。
- **sema/types.ts**：`inferType` 增 `stackalloc → { kind: "slice", elem }`（`isView` 天然为真）。
- **ownership_checker.ts**：
  - 新增 `frameScopeSeqs: number[]`（栈）；`checkFn` 复位为 `[0]`。
  - `collectOrigin` 增 `case "stackalloc": out.add(\`local:<stack>@${this.scopeSeq()}\`)`。`scopeSeq() = frameScopeSeqs.top`。
  - `checkExpr` 增 `case "stackalloc"`：对 `len`/`fill` 各自 `checkExpr`（其内部 own/借用照常检查）。
  - `checkLoop`：`while`（`iter === null`）在查 `cond` **前**压 `seqCounter`；`for`（`iter !== null`）在 `cond`（iter 表达式，只求值一次）**后**、`checkStmts(e.body)` **前**压 `seqCounter`；体查完即弹。令牌 `local:<stack>@N` 参与既有 `absorbDest` 序比较：循环内分配赋外层绑定（`b.seq < N`）→ `E0203`；返回经 `checkRetView` 的 `legalRet` 白名单 → `E0207`。
  - `island`：加 `freshFrame` 形参，仅闭包调用点传 `true` → 压 `seqCounter`（闭包分配死于其自身返回，逃逸到外层绑定必被序比较拒绝）；`mask`/`uncheck`/`rcheck` 岛同帧不压。

### 3.4 参考后端（gen.ts + jrt）

- **jrt.ts**：
  - `private readonly stackAllocs: { res: Res; cells: Cell[] }[] = []`；`stackMark(): number`；`stackRestore(mark, site)`（弹栈、逐 `Cell` 标 `dead`/`moved`/`gen++`、`release(res)` → 后续 `viewCells` 得 `STALE_REF`、元素 `Loc` 得 `UAF`、未释放即 `leaks()` 报 LEAK）。
  - `allocStack(n, fill, site): View`：`n` 非负整数否则 `Fault("STACK_ALLOC_BAD_LENGTH")`；`n > this.stackAllocLimit` 同码（上限字段 `stackAllocLimit = 1 << 20`，按元素数计量——jrt 元素为 JS 值无字节布局，上限语义以元素数近似 `n × size(T)`）；逐元素 `rt.copy(fill)` 建 `Cell`，`newRes("buf", "stackbuf")`，返回 `{ k:"view", sb:null, buf, cells, lo:0, hi:n }`。
- **gen.ts**：
  - `NewExpr`：`ctor === "stack"` → `rt.allocStack(${gv(len)}, ${gv(fill)}, st)`（实参左到右求值 = §2.5 次序）。
  - `LoopCtx` 加 `iterMark: string | null`；`FnCtx` 加 `stackMark: string | null`。
  - `hasNewStack(ast)` 静态扫描（跳过 `ClosureExpr` 体与 `span`）；`emitFn`/`closure()` 命中 → `rt.enter()` 后织 `const $sm = rt.stackMark()` 并记入 `FnCtx`。
  - 出口织入：`emitReturnCode`（`unwindTo` 前）、`RaiseStmt`、`PropagateExpr`、requires-else 故障边、`emitAssert` → `rt.stackRestore($sm)`。
  - 循环织入：`while`/`for`（range、借用迭代、enumerate、`for own`）体含 `new stack` → 迭代入口 `const $sm = rt.stackMark()`；`while` 的 mark 在 `cond` 求值**前**（cond 属迭代级折叠域）；`for` 在迭代体入口（iter 在循环外只求值一次，不属折叠域）。体尾、`continue`、`break`（含标签外跳，目标 loop 的 `iterMark` 单调覆盖内层）出边织 `rt.stackRestore($sm)`。

### 3.5 语料与测试

- **spec_corpus 翻转**（`mode: gap`→`run`、`milestone: M5`→`S2.1`；`vnext: true` 仅 `shared` 头用例保留）：`E0308-N1`（`level` 写 `heap`）、`E0309-N1/P1`、`E0310-N1/P1`、`W0303-N1/P1`。`E0308-N2`、`E0308-P1` 维持 `gap`/`vnext`（`shared` 头仍 deferred）。补 `E0308-N3`（`new(foo:1) stack` —— stack 头不接受选项）。
- **jrt_tests**：`allocStack` 正例（填充/下标/len/迭代）、`n < 0` → `STACK_ALLOC_BAD_LENGTH`、超上限同码、`stackRestore` 后视图访问 `STALE_REF` / 元素 `UAF`、泄漏稽核。
- **exec_tests**：`new stack` 端到端——函数内分配读回、`return`/`break`/`continue`/`raise`/`?` 出边失效、循环回边失效（迭代间视图访问违例）、`for` 迭代对象内分配不折叠。
- **文档**：`docs/log/2026-11-02_s2_1_stack_dynamic_alloc.md`、`docs/tests/` 验收记录、`MEMORY.md` 里程碑行、`next_full_implementation_plan.md` S2.1 行勾选。

## 4. 验证命令

```bash
cd compiler
node src/jenny.ts grammar-sync && node src/jenny.ts grammar-check
node src/jenny.ts diag-sync && node src/jenny.ts diag-check
node_modules/typescript/bin/tsc -p .  # 或仓库等效 tsc
node tools/spec_corpus.ts --strict
node tools/spec_corpus.ts --verbose | grep E03
node tests/runtime/jrt_tests.ts        # 视实际运行入口
node tests/runtime/exec_tests.ts
node tools/regress.ts && node tools/regress.ts --catalog
node tools/spec_audit.ts 2>/dev/null || true
```

## 5. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| `local:<stack>@N` 令牌被 `tokInfo` 解析后名字含 `<>` 影响冻结匹配 | 名 `<stack>` 只与同名绑定比较，`frozenHit` 按 `inf.name === b.name` 过滤，无实体名为 `<stack>` 的绑定 → 零干扰 |
| 循环外跳 `break 'outer` 只恢复目标 mark | mark 单调递增，恢复到目标 mark 即覆盖内层分配；已论证 |
| `hasNewStack` 漏检闭包内分配 | 闭包是独立执行帧：其 mark 由 `closure()` 自身织入；外层扫描跳过 `ClosureExpr` 正确 |
| `checkRetView`/`absorbDest` 对 `stackalloc` 未覆盖 | `collectOrigin` default 分支补 `stackalloc` case；`inferType` 返回 slice 后 `isViewTy` 为真，自动进入既有视图通道 |
| evalConstVal 对 `new stack` 长度触发诊断 | 第 5 参 `emitDiag=false`；W0303 只探测常量性 |
