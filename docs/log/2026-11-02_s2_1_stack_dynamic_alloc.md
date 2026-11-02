# 开发日志：S2.1 栈动态分配与 `new` 选项（2026-11-02）

- **计划**：[`s2_1_stack_dynamic_alloc_plan.md`](../plan/s2_1_stack_dynamic_alloc_plan.md)
- **依据**：[总计划](./../plan/next_full_implementation_plan.md) S2.1 行；next/07 §2、§3.1 同步部分、§4、§5 静态规则
- **分支**：`S2.1`（基线 `S2.0` @a678710）

## 范围切片

- 放开：`new stack [n]T { fill: v }`（`[]T` 视图，`Origin = {LocalFrame}`）与 `new(...)` 选项括注。
- 未做：`gc` / `shared` / `handle` / `arena` 头（门禁维持 E0109）；`async` / `.await` 织入（S3.1）；切片扩容（规范已裁定不可扩容）；`level` 选项的运行期消费（`shared` 未实现，值仅按 `u16` 检查）。

## 实施轨迹

### 1. 语法与门禁

- `ebnf_sync.ts`：`NewOption` 移出 `WHOLE_DEFERRED_PRODUCTIONS`；`NewHead` 部分豁免理由改为「heap / stack 已实现」。`grammar-sync` 重生成，`NewOption` tier `vnext`→`mvp`。
- `syntax/new_expr/index.ts`：删 `NewOption` 门禁规则；非恢复头规则改为 `ctor ∉ {heap, stack}`。恢复头（weak/borrow/raw）不动。
- 牵连断言：`tests/c1_gate`（反例改 `new shared(mutex)`、正例增 `new stack` 与 `new(level)`）、`tests/grammar`（vnext 产生式清单去 `NewOption`）、`tests/surface`（门禁矩阵改写）、`tests/diagnostics`（全名计数 79→83）。

### 2. 静态诊断（decl_check `NewExpr` 分支）

- `E0308`：选项白名单仅 `shared` 头接受 `level`（值按 `u16` 走 `checkLit`）；其余一律报码不深查。
- `E0309`：`new stack` 操作数须为 `ConstructExpr + ArrayHead + FillInit`，否则报码。
- `E0310`：`trivialCopyType(ix, T) === yes ∧ isViewType(ix, T) === no` 之外报码；`ix` 带 `ctx.typeParams` 使受约束泛型正判，谓词 `deferred` 按 Q4 放行。
- `W0303`：int 字面量 / `evalConstTypeQuery` 命中 / `evalConstVal(..., ISIZE, emitDiag=false)` 得 int → 警告。
- `typeOf(NewExpr)`：`stack` + ArrayHead → `TypeSlice{elem}`；其余栈操作数返回 null（E0309 已报）。
- 登记：`E0308`–`E0310`、`W0303` 状态 `vnext`→`现行`；`STACK_ALLOC_BAD_LENGTH` 同转现行（next/08 §4）；`diag-sync` 重生成。

### 3. Core 脱糖与 Origin

- `core_ast.ts`：新增 `stackalloc { len, fill, elem: CoreType, span }`。
- `desugar.ts`：`stack` + `ArrayHead` + `FillInit` → `stackalloc`；畸形操作数走既有 `seq` 兜底（E0309 已报）。
- `types.ts`：`inferType(stackalloc) → slice{elem}`，`isView` 天然成立。
- `ownership_checker.ts`：新增 `frameScopeSeqs` 水位栈——`checkFn` 复位 `[0]`；`while` 循环在查 `cond` 前压水位（cond 属迭代级折叠域），`for` 在查完 `iter`（只求值一次）后压；`island` 增 `freshFrame` 形参，仅闭包岛压水位（闭包是独立执行帧）。`collectOrigin(stackalloc)` 发 `local:<stack>@<水位>` 令牌：返回走 `legalRet` 白名单 → `E0207`（语料 E0207-N14）；赋给低水位绑定走 `absorbDest` 序比较 → `E0203`（语料 E0203-N6）。

### 4. jrt 帧栈分配

- `ResKind` 增 `"stackbuf"`；`private stackAllocs: Buf[]`；`stackMark()` / `stackRestore(mark, site)`（逆序弹栈：单元 `dead`+`moved`+`gen++`、`release(res)` → 视图访问 `STALE_REF`、元素 Loc `UAF`、未恢复即 `LEAK`）；`allocStack(nv, fill, site)` 逐元素 `copy(fill)`，返回整段切片 `View`。
- `STACK_ALLOC_CAP = 1 << 22`（元素数）：`n < 0` 或超上限 → 可恢复级 `STACK_ALLOC_BAD_LENGTH`。**近似**：规范上限按 `n × size(T)` 字节计，jrt 元素是 JS 值无字节布局，按元素数近似；内存耗尽的 `OUT_OF_MEMORY` 由 JS 宿主自然表现，不设独立检查。

### 5. gen.ts 水位织入

- `FnCtx.smark` / `LoopCtx.smark`：`emitFn` / `closure` / `emitAssert` 在 `rt.depth` 后织 `const $sm = rt.stackMark()`；`loopCtx` 在循环入口织 `$sl`。
- 出口恢复：`emitReturnCode`（`unwindTo` 前）、`RaiseStmt`、`PropagateExpr`、`requires else` 错误边、`emitAssert` 末各织 `rt.stackRestore($sm)`。
- 迭代回边：`while` 体尾与「cond 为假」边织 `stackRestore($sl)`（cond 属迭代级域）；三个 `for` 形态（range、借用/enumerate、`for own`）在迭代体 `rt.exit` 后织；`break`/`continue` 织 `stackRestore(lp.smark)`——恢复目标循环水位即覆盖全部内层迭代分配（mark 单调）。
- `NewExpr` codegen：`stack` → `rt.allocStack(gv(len), gv(fill), st)`，`gv` 发射次序保证 §2.5 的 n → v 求值序；畸形操作数抛 `Unsupported`（防御 E0309 漏网）。

## 摩擦与裁定

- **D1（计划表）**：总计划 S2.1 行写 `STACK_ALLOC_FAILED`——该名 2026-10-26 已退役拆为 `OUT_OF_MEMORY` + `STACK_ALLOC_BAD_LENGTH`；按注册表落地后者，计划行以本日志为准。
- **D2**：`E0308` 的「未知选项」包含「对不接受选项的头写选项」：`new(level:3) heap` 报 E0308 而非只报未知名。
- **D3**：`while` 的 `cond` 每次迭代求值，按 next/07 §4「迭代入口」口径划入迭代级折叠域——静态水位与运行期 mark 都在 cond 求值前。
- **D4**：jrt `stackbuf` 资源与值作用域解耦：块作用域 `exit` 不触碰栈缓冲，只有 `stackRestore` 失效——对应规范「帧/迭代域」而非词法块。

## 验证

- `tsc` 0 错误；`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全过。
- `spec_corpus` 351 条：run 289/289（E0308–E0310 / W0303 转正 9 例 + 新增 E0308-N3 / E0203-N6 / E0207-N14）；gap 62。
- `jrt_tests` 34、`exec_tests` 39、`ownership_tests` 15、`view_tests` 17 全过。
- `regress.ts` 26/26 通过；基线已回填回测清单 §1（E16/E18/E20/E23/E24）并增 §2 next/07 行。

## 遗留

- `inNewConstruct` 对 `new heap` 操作数同样放行运行期长度（既有行为，未收紧）。
- `async` 上下文中的 `new stack` 无特殊检查（async 未实现；S3.1 消费 `LocalFrame` 令牌做跨 `.await` 判定）。
- `level` 选项无运行期消费点（`shared` 头落地时接上）。
