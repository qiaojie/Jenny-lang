# 开发日志：S2.1 栈动态分配与 `new` 选项（2026-11-02）

- **计划**：[`s2_1_stack_dynamic_alloc_plan.md`](../plan/archive/s2_1_stack_dynamic_alloc_plan.md)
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
- `E0310`：要求 `trivialCopyType(ix, T) === yes ∧ isViewType(ix, T) === no` **严格成立**才放行，其余（`no` / `deferred`）一律报码——`deferred` 即证不出，按保守口径拒绝而非放行（验收 Minor3 修正本行原措辞）；`ix` 带 `ctx.typeParams` 使 `T: TrivialCopy + Send` 这类完全约束形参正判通过，`T: TrivialCopy` 单独成立时仍报（T 可实例化为视图）。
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

- `inNewConstruct` 对 `new heap` 操作数同样放行运行期长度（既有行为，未收紧）。**→ 验收 B5 已收紧：`new heap [n]` 现报 `E0344`。**
- `async` 上下文中的 `new stack` 无特殊检查（async 未实现；S3.1 消费 `LocalFrame` 令牌做跨 `.await` 判定）。
- `level` 选项无运行期消费点（`shared` 头落地时接上）。

---

## 验收修复（2026-11-02；[验收报告](../tests/2026-11-02_s2_1_acceptance.md)：不通过 5B/1M/5m）

独立验收探针发现的长度类型缺口与 4 项现存缺陷，按用户裁定全部在 S2.1 清零。

### B1 `new stack` 长度类型 → `isize`（用户裁定）

- **规范**：next/07 §0 第 2 条、§2 第 1 条 `n: i64` → `n: isize`（与 `.len()` 返回类型、`[N]T` 的 `N: isize` 同口径；64 位目标 `i64` 等价放行）。
- **静态**：`decl_check` 在 `new stack` 分支对 `op.head.len` 调 `assertCompat(ISIZE, …)`——`bool` / `str` / `f64` / `u8` / `u64` 报 `E0345`；`isize` / `i64` / `.len()` 通过。
- **jrt**：`allocStack` 非整数长度改抛 `TypeConfusion`（原误报 `STACK_ALLOC_BAD_LENGTH`——类型错误伪装成可恢复故障，把 illtyped 藏进了「接受 ∧ fault」格）；`n<0` / 超上限仍为 `STACK_ALLOC_BAD_LENGTH`。
- **语料**：E0345-N7（bool/str/f64）、N8（u8/u64）、P6（isize/i64/`.len()`）；jrt_tests 增非整数 TypeConfusion 1 组（E18 35 组）。

### B2 块形态 `if` / `match` 臂丢视图来源（现存缺陷，用户裁定本片修）

- **根因**：`collectOrigin` 的 `branch` 与 `types.ts` 的 `branchValue` 都只认臂末 `kind:"expr"`；块形态臂经 `armStmts` 包成 `kind:"block"`，溯源与定型双双落空——`val s = if … { new stack } else { p }` 与 `return if …` 零诊断，jrt 报 `STALE_REF`。
- **修复**：`core_ast` 新增 `armTailExpr(stmts)`（末条 `expr` 取值、`block` 递归下钻）；`branchValue` 与 `collectOrigin` 的 `branch` 各调用一处。
- **语料**：E0207-N15（if 臂绑定后返回）、N16（`return if …`）、N17（match 臂）。

### B3 闭包体 `return` 不查视图逃逸（现存缺陷，用户裁定本片修）

- **根因**：闭包体内 `curFn` 置 `null`，`checkRetView` 首行即返回——返回路径根本走不到比较；`legalRet` 也被清空，机制上无从对拍。
- **修复**：引入 `curRet` 字段承载「当前返回位置的期望类型」（函数 `fn.ret` / 闭包 `e.ret`），`checkReturn` / `checkRetView` 改读 `curRet`；进入闭包时按闭包形参重建 `Legal(ret) = {Static} ∪ {In(p)} ∪ {Place(p)}`（与 `checkFn` 同规则）。
- **语料**：E0207-N18（`fn[n]() -> []u8 { return new stack … }` → E0207）。

### B4 数组 `fill` 无类型检查（现存缺陷，用户裁定本片修）

- **根因**：`checkLit` 的 `FillInit` 分支只走 `checkErasure` + `checkLit`，跳过了 `PosInits`/`FieldInits` 都做的 `assertCompat`——`{ fill: true }` 进 `[2]u8` 零诊断，jrt 判 illtyped。
- **修复**：`FillInit` 分支补 `assertCompat(want, e.init.value, env, "填充值")`，`want` 复用既有计算（数组 `h.elem` / 记录 `fill` 字段类型 / OPAQUE 不查）。栈字面量、`new heap`、`new stack`、记录 fill 全路径生效。
- **语料**：E0345-N9（`[2]u8{fill:true}`、`new heap [3]u8{fill:true}`）、N10（`new stack` fill 类型）。

### B5 动态长度泄漏出 `new stack`（规则与规范不符）

- **根因**：`inNewConstruct` 布尔标志在进入任一 `new` 操作数时置真、整棵子树有效——`new heap [n]` 放行（规范 §2 第 5 条禁止），`new stack` 的 fill 内与长度表达式内的嵌套构造也放行。
- **修复**：标志改为存操作数引用 `newStackOperand: Expr | null`，仅 `stack` 头赋值；`checkConstruct(e, newStackOperand === e)` 引用相等判定，子表达式自然复位；`checkLit` 的 `ConstructExpr` 分支补 `checkLit(h.len, ISIZE, env)`，长度表达式内的构造同样受检。
- **语料**：E0344-N2（`new heap [n]`）、N3（fill 内 `[m]u8`）、N4（长度表达式内 `[n]u8{…}.len()`）。

### M1 回测清单基线漂移

- 修复后重测回填：E24 种子 1×1000 → 接受 187（干净 141 / 未验证 46）、拒绝 571（违例 97 / illtyped 102）、疑似误拒率 56.0%（102/182）、缺陷 0/0；E23 → 干净 131 / 未验证 46 / 违例 42 / illtyped 15 / 非内存 63。误拒率下降正是 B2/B4 修复的效应（原「接受 ∧ 违例/illtyped」变异体转归拒绝格）。

### Minor

1. `2026-11-XX` 占位日期 → `2026-11-02`（清单 §1 各行与计划文档项）。
2. **出口次序统一为先析构后恢复**：`emitReturnCode` / `RaiseStmt` / `PropagateExpr` / `requires else` / `emitAssert` / `break` / `continue` 七处 `stackRestore` 与 `unwindTo` 次序对调（A13：局部析构在前；E0226 禁视图类型带钩子，原次序不可观测，但统一后消除潜在次序敏感）。
3. 日志 §2 `E0310` 行措辞修正（见上）：谓词 `deferred` 是拒绝而非放行——`T: TrivialCopy` 单独成立报码（T 可实例化为视图），`T: TrivialCopy + Send` 全约束通过。
4. `W0303` 增 `const N: isize` 泛型形参识别（`op.head.len` 为 `IdentExpr` 且 `ctx.constParams.has` → 定长告警）；语料 W0303-N2。
5. `while` 条件位迭代级水位**登记为暂不可达**：`if` / `while` / `for` 头部解析器拒收构造表达式（`E0105`），条件位写不出 `new stack`，水位织入逻辑保留以待头部语法放开。

### 验收修复验证

- `tsc` 0 错误；`spec_corpus` 364 条：run 302/302（新增 13 例全过）、gap 62、误报 0、覆盖 112/112。
- `regress.ts` 26/26；E18 35（+1）、E23/E24 按修复后实测回填（见 M1）。
- 探针复核：B1 五类全拦且 isize/i64/`.len()` 放行；B2 三种形态均报 E0207；B3 闭包逃逸报 E0207；B4 四种 fill 错型报 E0345；B5 三形态报 E0344。
- 模糊种子补给：新增语料（含块形态臂、闭包返回、错型 fill、动态长度嵌套）自动进 fuzz 种子池，回应验收「算子或种子」建议的种子侧；变异算子扩充留作后续。
