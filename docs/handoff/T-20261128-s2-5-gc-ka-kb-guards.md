# T-20261128-s2-5-gc-ka-kb-guards：S2.5 `gc` 隐式守卫 `KA` / `KB`——保活计数、访问独占侧表、全写路径检查点、§8.4 `UniqueMove` 元素 `for` 读登记与 10 条守卫轨迹回放（退役 `T16`）

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261128-s2-5-gc-ka-kb-guards`，一单。依赖 `S2.4` 三单（已于 2026-11-28 全部合入 `develop`，收口 `c784e17c`）。可与 `D301` 收口单（批次 `B-20261128-d301-tree-only-type-position`）并行：本单改 `compiler/runtime/`、`backend/js/`、`tests/runtime/`，`D301` 改 `verify/decl_check`、规范与静态语料；两边都会改回测清单与台账，后合入的一方解冲突。
- **所属波次：** Wave 2 `S2.5`（[S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §5）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261128-s2-5-gc-ka-kb-guards`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 必需（`gc_rt.ts` 新增访问侧表与守卫原语、`gen.ts` 新增守卫织入框架；实施 SOP §4.2）。
- **规范变更级别：** 不改规范（“开跑前待用户确认”第 1 项若选 A，同批在 next/08 补一句文字，见该项）。依据 next/03 §2.2 第 3、5 条、§4.1、§8.4、§8.6，core/05 §7 第 6、7 行与 §12.1，core/02 §3.1 第 7 条、§4.7，以及 [`formal/tla/README.md`](../../formal/tla/README.md) 必做防线 `GC-D5`（本单部分）～`GC-D10`。
- **落地的提案：** 无。

## 开跑前待用户确认

- [x] **`KB` 读计数上限取值**：next/03 §8.6 第 2 条只写“读计数满后再登记为 `BORROW_COUNT_OVERFLOW`”，第 5 条写明 `gc` 访问侧表“与 next/05 §7 载体 (a) 同一机制”（即普通对象通道）；next/08 `BORROW_COUNT_OVERFLOW` 行只列了 arena（`u32::MAX`）与 handle / 普通对象通道（`u32::MAX - 1`），没有点名 `gc`。推荐 **A**：按“同一机制”取 `u32::MAX - 1`，同批在 next/08 该行补一句“`gc` 访问侧表同普通对象通道”（只补措辞，不改语义；四个 `*-check` 须零漂移）。备选 **B**：取 `u32::MAX`（与 arena 同），同样补 next/08。两种取值语言层都观察不到差别，只影响上限边界；测试注入照 `S2.4-3` 的 `gcRcMax` / `gcGenMax` 做法加 `gcKbReadMax`（回放轨迹用 `smallWorld.kbReadMax = 2`）。
- [x] **守卫点位调试审计报告**（next/03 §8.6 第 10 条：“调试构建的审计报告列出全部隐式守卫点位（路径、能力、是否已消除）”）：推荐 **A**：本单不做，随 `S2.6` 四项独立审计一起排期；本单只保证 `jrt` 能枚举当前活跃守卫（供轨迹回放观测 `activeGuardCount` 与域结束断言）。备选 **B**：本单顺带做一个调试输出（列出 `gen.ts` 织入的全部守卫点位），工作量另计。

确认后把两项勾成 `[x]`（或写明改选），结论写进“用户已定”。

## 用户已定

- **开跑前两项按推荐确认**（用户 2026-11-28）：① `KB` 读计数上限选 **A**——取 `u32::MAX - 1`（与普通对象通道同一载体），同批在 next/08 `BORROW_COUNT_OVERFLOW` 行补“`gc` 访问侧表同普通对象通道”一句（只补措辞，四个 `*-check` 零漂移），测试注入加 `gcKbReadMax`；② 守卫点位调试审计报告选 **A**——本单不做，随 `S2.6` 四项独立审计排期，本单只保证 `jrt` 能枚举当前活跃守卫。
- **Wave 2 排雷两批拍板**（[排雷文档](../plan/archive/2026-11-26_wave2_gc_readiness.md) §6、§9.2）：
  - **W2-2**：v0.2 一律执行 `KA` `retain` / `release` 与 `KB` 登记，**不做 `E-2` / `E-3` 静态消除**；借用源是直接、具名 owning 局部时的零计数属 `E-3`，同样推后到 v0.3。唯一可观察差异：`rc` 临界上限处可能早一次报 `REFCOUNT_OVERFLOW`（next/03 §2.2 第 3 条加注已落卷）。
  - **W2-3**：经 `gc` 路径的可空窄化登记 `KA + KB(Read)` 是已定规则（M-K3-06；core/05 §7 第 16 行已删“候选”）。
  - **Q2**：`*g = rhs` / `*g op= rhs` 原位整值覆写合法，`S2.4-3` 已落地“保身份、先写后析构”，`KB` 写检查点随本单。
  - **Q7**：§8.4 `UniqueMove` 元素 `for` 遍历的每轮 `KB` 读登记随本单。
  - **Q9**：本单验收拆两条独立撤回变异——撤回 `KA` 触发 UAF；撤回 `KB` 漏报 `RUNTIME_BORROW_VIOLATION`。
- **`S2.4-3` 过渡窗口 1**（用户 2026-11-28）：`KA` / `KB` 未织入期间靠 `jrt` 检出 UAF 兜底，登记 `T16`，**随本单退役**；`T16` 的两条锁定探针在本单改为断言 `RUNTIME_BORROW_VIOLATION`（起草方已核对两条探针的前提，见 §8）。
- **`B1` 验收告知**（[报告](../tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md)）：`gc_rc_guard_traces.json` 中 `targetSlice = "S2.5"` 的 10 条（`T05`～`T07`、`T13`、`T14`、`T16`～`T20`）由本单回放。

## 要做什么

### 1. 结构

- 托管堆的守卫状态与原语全部放在 `compiler/runtime/gc_rt.ts`（`S2.4-3` 已建，零 `verify/` / `backend/` 导入、零模块级可变状态，`E18` 导入守卫照旧），`jrt.ts` 只做接线。
- **访问侧表**（next/03 §8.6 第 5 条、next/05 §7 载体 (a)）：域级侧表“对象 → 读计数 / 写标记”，只为当前有访问登记的对象存条目，计数回 0 即删；对象头 `JN_GC_FLAG_ACCESSED`（`gc_rt.ts` 已有常量）作写入路径的快速判断。
- **守卫原语**（第 0 步定名）：至少包括“进入守卫（读 / 写）”“退出守卫”“写检查点”三类；`jrt` 维护本域的活跃守卫栈，用于 LIFO 断言、轨迹回放观测 `activeGuardCount` 和域结束断言（§6）。
- 第 0 步结构设计卡写明：侧表与守卫栈的数据结构、原语清单与签名、守卫释放怎样挂到现有作用域出口机制、`gen.ts` 在哪些位置调用这些原语。

### 2. 守卫的获取、失败回滚与释放（next/03 §8.6 第 1 条；`GC-D6`、`GC-D7`）

1. **定位 O（引理 W）**：O 是借用路径上**最后一条共享边**进入的那个 `gc` 对象，即直接包含被借位置的 `gc` 对象；被借位置从 O 出发只经所有权边（内联字段、`heap`、容器元素等）。例：`a.b.c.m()`，`a: gc A`、`A.b: gc B`、`B.c: C`（内联）→ O 是 `a.b` 指向的 `B` 对象。O 的定位必须按类型统一推出（判强 `gc` 复用 `verify/gc/gc_typing.ts` 的 `isStrongGc` / `isGcWeak`，同 `S2.4-3` 核对补充），不得按语法点逐条手写。
2. **获取次序**：先 `KA`（对 O `retain`；将越过 `RC_MAX` 时报 `REFCOUNT_OVERFLOW`，此时尚未登记 `KB`），再 `KB`（读登记可叠加，写登记独占；冲突报 `RUNTIME_BORROW_VIOLATION`，读计数满报 `BORROW_COUNT_OVERFLOW`；两种失败都**立即回滚已做的 `KA`**）。
3. **v0.2 一律执行**（W2-2）：直接具名局部作源也做 `KA`，不做任何静态消除。
4. **释放**：与获取逆序（先注销 `KB`，再释放 `KA`，释放 `KA` 可能触发归零析构），在守卫的每个运行析构的出口**恰好一次**（core/02 §4.7）：正常结束、`return`、`break` / `continue`、`?` 传播、故障展开都要覆盖。
5. **赋值经 `gc` 路径**：写侧守卫 / 写检查点在右值求值之后、写入之前（core/02 §3.1 第 7 条、next/03 §8.6 第 1 条末项）；覆写强 `gc` 字段按 `GC-D5`：① `retain` 新值 → ①′ 左值宿主 `KB` 写检查点（失败则同步回滚第 ① 步）→ ② 写入 → ③ `release` 旧值。

### 3. 适用的借用（next/03 §8.6 第 1 条；`S2.4-1` [任务日志](../log/tasks/T-20261128-s2-4-1-gc-gate-static.md) §4.2 第 1～7 类）

以经 `gc` 路径到达的位置为源发起以下借用时，由**借用点所在的代码**织入守卫：

1. 方法接收者（含对 pointee 整体、`gc dyn` 虚调用）：`g.m()` 读、`g.mut_m()` 写、`g.f.m()`；
2. 默认只读传参：`foo(*g)`、`foo(g.f)`；
3. `mut` 传参：`bar(mut *g)`、`bar(mut g.f)`（写登记）；
4. 模式借用绑定：`match *g { … }`、`if *g is …`、`guard *g is …` 产出的借用绑定（复制绑定、消费绑定不登记）；
5. 经 `gc` 路径的可空窄化：`if g.opt != null { … }`、`guard g.opt != null else { … }`，窄化区间即借用区间，`KA + KB(Read)`（`GC-D9`）；
6. 栈闭包借用捕获经 `gc` 路径到达的位置；
7. `for` 借用遍历：§8.4 脱糖中元素为 `UniqueMove` 时，每轮在容器所在的 `gc` 对象上登记读访问（Q7）；复制型元素（`TrivialCopy` / `SharedValue` / `gc U`）维持 `S2.4-3` 的做法，不登记。

**起草方对边界的读法，第 0 步核对：** 规则只针对“经 `gc` 路径到达的位置”。传 `gc` 引用本身（`foo(g)`，`foo(x: gc T)`）借用的是栈上的局部 `g`，不是托管对象内的位置，不织守卫（被调方内部的 `x.m()` 由被调方织）；窄化一个局部 `p: gc? T`（`if p != null { … }`）窄化的是栈局部，同理不织守卫，分支内的 `p.x = 1` 仍是经 `gc` 路径的写入，照常过写检查点。`S2.4-1` 任务日志 §4.2 第 5 类把 `if p != null { p.x = 1 }` 也列为窄化守卫写法，与这个读法不一致。第 0 步若认为规范另有所指，按 `NEED_HUMAN` 停下，不自行择一。

### 4. 写检查点封闭集（next/03 §8.6 第 2 条、core/05 §7 第 7 行与 §12.1；`GC-D8`）

经任何 `gc` 引用的以下操作，在破坏对象内容**之前**检查目标对象 O 的已登记访问（读对写、写对任意访问即 `RUNTIME_BORROW_VIOLATION`；`E-1`：这项检查永不消除）：

- 覆写 O 的字段（含强 `gc` 字段、写 `null`）；
- 经 O 写入其内联字段、定长数组、容器元素或独占 `heap` 子位置（`g[i] = v`、`g.f.x = v`、`*g op= v`）；
- `*g = rhs` 原位整值覆写；
- `take()`；
- 进入 `mut` 借用（`mut` 方法接收者、`mut` 传参，本身就是写登记）。

**持写守卫自身写入不冲突**：`mut self` 方法体内的 `self.x = …`、`mut` 形参上的写入都不经 `gc` 路径，不生成检查点；只有经某个 `gc` 引用（包括别名、闭包捕获的 `gc` 引用）的写入才过检查点。普通读出（按值复制出字段）不在第 2 条清单内，不得自行加检查。

### 5. 形式化轨迹回放（`E18`；`GC-D10`）

`S2.4-3` 已在 `compiler/tests/runtime/` 回放 `targetSlice === "S2.4"` 的 10 条、显式跳过 `"S2.5"` 的 10 条。本单去掉跳过，回放 `T05`～`T07`、`T13`、`T14`、`T16`～`T20`：

- 按 `smallWorld` 配置测试域（从 JSON 读，不在测试里写死；`rcMax = 4`、`kbReadMax = 2` 经测试注入）；`maxGuards` 是模型的有界参数，不是运行期上限，第 0 步写明回放怎样处理；
- 新增步骤类型（`EnterGuardFromSlot`、`EnterGuardViaChild`、`ExitGuard`、`WriteThroughMutGuard`、`OverwriteChildNull` 等）映射到 `gc_rt` 原语，逐步断言公开观测（计数、存活、弱引用、`activeGuardCount`、故障名）；
- 回放后 20 条全部执行、0 条跳过。

### 6. 域结束断言

next/03 §12 第 1 步要求域结束后全部运行期借用计数为零。每个 `test` 正常出口时断言本域访问侧表为空、活跃守卫栈为空；不为空即判 `fail`（写明残留的守卫），不得静默。故障出口照 `S2.4-3` 的做法关闭本域。

### 7. Jenny 源码层用例

- 第 3 节 7 类借用与第 4 节写检查点：每类至少一条正例（无别名冲突，真实执行通过，守卫释放后 `rc` 回到借用前）和一条反例（别名写入或冲突登记，断言 `RUNTIME_BORROW_VIOLATION`）；读计数溢出借 `gcKbReadMax` 注入断言 `BORROW_COUNT_OVERFLOW`。
- **两跳 `KA` 保活正例**（`T13` 的源码版）：`owner.child` 是强 `gc`，经 `owner.child.m()` 借用，方法体内经别名把 `owner.child` 置 `null`；断言不报故障、方法读到的值正确、守卫退出后 `child` 恰好析构一次。这是“写的是 `owner`，守卫在 `child` 上”的情形，必须放行。
- **窄化后写同一对象其他字段**：`if g.opt != null { g.n = 1 }` 按整对象粒度（core/05 §7 第 7 行）会报 `RUNTIME_BORROW_VIOLATION`，补一条反例锁住，并在任务日志“需留意事项”写明这一用户可见行为。
- 运行期正例夹具照 `S2.4-3` 做法内置 `jenny check` 零诊断前置校验；语料放在哪（`spec_corpus` 的 `exec` 正例，或 `exec_tests` / `jrt_tests`）按现行 `E16` / `E18` / `E20` 惯例。

### 8. 退役 `T16`

1. 删除 `gc_rt.ts` `gcPlaceLoc` 与 `gen.ts` `forStmt` §8.4 分支的 `// TEMP(T16)`，换成真实守卫。
2. `exec_tests.ts` 的两条锁定探针改断言：
   - 窗口 1a `t16_window1a_alias_clear.jn`：`h1.child is some(c)` 是经 `gc` 路径的模式借用，O 是 `Holder` 对象（`child: heap? Child` 是所有权边）；闭包里 `h2.child = null` 写的正是 `Holder` 的字段，过写检查点即报 `RUNTIME_BORROW_VIOLATION`，不再走到 UAF；
   - 窗口 1b `t16_window1b_for_unique_clear.jn`：`Item` 是 `UniqueMove`，每轮在 `Bag` 上登记读访问；`b2.items.clear()` 是经 `gc` 路径进入 `mut` 借用，报 `RUNTIME_BORROW_VIOLATION`。
3. 台账 `T16` 按临时措施表格式标退役，用例列改指新断言。`T17`（随 `S2.7`）不动。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md` 交：

1. **结构设计卡**（§1）：含侧表与守卫栈、原语清单、测试注入办法（`gcKbReadMax`）、守卫释放挂接方式（逐一说明正常结束、`return`、`break` / `continue`、`?`、故障展开怎样保证恰好一次）、必做防线清单（逐条对照 `GC-D5`（本单部分）～`GC-D10`，写明落地位置）。
2. **O 定位算法**：按类型推出“最后一条共享边”的规则，覆盖单跳、多跳、经 `heap` / 内联 / 容器元素的所有权边、`gc dyn`、`gc? T` 窄化后；附 6 个以上路径例子与各自的 O。
3. **织入点对照表**：§3 七类借用与 §4 写检查点逐项对应到 `gen.ts` 的生成点；写明 §3 末段边界读法的核对结论。
4. **轨迹回放设计**（§5）：新步骤类型到原语的映射，`maxGuards` 的处理。
5. **`impact-predict`**：现有 `gc` 正例（`S2.4-1` / `S2.4-3` 语料、`exec_tests`、35 号 `A16-P1`）在织入守卫后是否仍通过；任何现有正例会转为 `RUNTIME_BORROW_VIOLATION` 的，逐条写规范依据。`library/`、`benchmarks/` 不应有变化。
6. **确认项分两节写**：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选）。

## 必读

- next/03 §2.2（第 3、5 条）、§4.1、§8.4、§8.6（全节）、§12 第 1 步；core/05 §7 第 6、7、8、16 行与 §12.1～§12.3；core/02 §3.1 第 7 条、§4.7；next/05 §7（载体 (a)）；next/08 `RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW` 两行；
- [`formal/tla/README.md`](../../formal/tla/README.md) `GC-D5`～`GC-D10`；`formal/vectors/gc_rc_guard_traces.json`（`S2.5` 的 10 条）；
- `S2.4-3` [交接单](./T-20261128-s2-4-3-gc-jrt-runtime.md)（含第 0 步核对补充）与任务日志、[验收报告](../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md)；`S2.4-1` 任务日志 §4.2；
- 先例：[`T-20261125-s2-3-2a-arena-jrt-runtime`](./T-20261125-s2-3-2a-arena-jrt-runtime.md)（arena 读写侧表 `active_reads` / `active_muts`、`KR` 与写检查点）；`jrt.ts` 的 `rcheck` 围栏计数与 `writeGate`；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5。

## 不做什么

- `E-2` / `E-3` 静态消除与零计数借用优化（v0.3）；编译期“必然冲突直接拒绝”（core/00 A15）不在本单新增；
- 影子帧根布局、`trace_fn` / `detach_fn`、四项独立审计（`S2.6`）；后备追踪、同步域结束第 2～7 步、`rc_only` 环检出、退役 `T17`（`S2.7`）；
- 守卫点位调试审计报告按“开跑前待用户确认”第 2 项的结论；
- 不改静态规则；`fuzz` 生成器加 `gc` 算子不在本单（写进“需留意事项”）。

## 需要停下来问（`NEED_HUMAN`）

- O 的定位或某类借用是否织守卫，规范读不出唯一答案（含 §3 末段的边界读法）；
- 守卫释放无法保证“每个出口恰好一次”，只能按语法点逐条补；
- 现有正例在织入守卫后转为故障，且规范依据不明；
- `impact_scan` 出现第 0 步预测之外的变化，或 `library/`、`benchmarks/` 有变化；
- 规模评估认为需要拆单。

## 完成标准

1. `npm run typecheck` 0 错误；四个 `*-check` 通过。
2. `gc_rc_guard_traces.json` 20 条轨迹全部回放通过、0 跳过；§7 每类正反例通过；两跳 `KA` 保活正例通过；`T16` 两条探针改断言 `RUNTIME_BORROW_VIOLATION` 通过；`S2.4-1` / `S2.4-3` 既有 `gc` 正例与 35 号 `A16-P1` / `A16-N1` 仍通过（第 0 步预测内的变化除外）。
3. 撤回变异（每刀只动一处，在导出副本上做，必须变红，写进任务日志）：
   - **M1 撤回 `KA`**（保留 `KB`）：`T13` 回放与两跳保活正例报 UAF；
   - **M2 撤回 `KB`**（保留 `KA`）：`T18` / `T20` 回放与 `T16` 两条探针不再报 `RUNTIME_BORROW_VIOLATION`；
   - 撤回 `KB` 失败时回滚 `KA`：`T16` / `T17` 回放计数不符；
   - 撤回 `*g = rhs` 的写检查点：对应反例漏报；
   - 撤回可空窄化守卫：`T20` 回放与窗口 1a 探针漏报；
   - 撤回 `UniqueMove` 元素 `for` 的读登记：窗口 1b 探针漏报；
   - 撤回某一非正常出口（如 `break` 或 `?`）的守卫释放：§6 域结束断言判 `fail`。
4. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E18` 新增组、`E23` / `E24` 健全性缺陷 0）；`node tools/preflight.ts --task T-20261128-s2-5-gc-ka-kb-guards --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261128-s2-5-gc-ka-kb-guards/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。
5. `impact_scan` 符合第 0 步预测，逐条说明；`patch_census` 增减逐项说明（`T16` 退役）；修法性质逐项标注。
6. 台账：`T16` 退役；新发现另登。回测清单相关行（`E18` 等）按提交态实测更新；若“开跑前待用户确认”第 1 项改了 next/08，四个 `*-check` 零漂移；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261128-s2-5-gc-ka-kb-guards`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261128-s2-5-gc-ka-kb-guards` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【对齐规范·窄化守卫范围】窄化守卫只织在静态检查真正窄化的位置上，即 decl_check 的 placeKey 能表示的路径：IdentExpr / SelfExpr / FieldExpr 链。`X?.f != null`、`p?.f != null` 这类比较只是普通的判空读取，不形成窄化区间，不挂守卫。实测依据：分支内 `g.opt?.f` 仍是 `i64?`，赋给 `i64` 报 E0345；规范依据是 core/02 §4.3 窄化锁和§4.7"循环/窄化区域"。请把 FC-9 中的 `OptChainExpr 如 p?.f != null、g.opt?.f != null` 删掉，把 §4.2 第 11、13 例里的 `if …?.f != null` 删掉（只保留"作借用实参"那一半，它与静态报 E0106 的口径一致）。§8 的 OptChainExpr 专项改为两条：①正例 `if g.opt?.f != null { g.n = 2 }`，断言不报故障；②`foo(g.opt?.f)` 和 `foo(p?.f)` 作借用实参的正例与别名反例各一条。
- 【口径统一·take】算法 2 写的是 `T?.take()` "模式固定 Write"，而 gcEnterGuard 的说明里也把 `T?.take()` 列为直接写登记；但 §4.2 第 9 例写的是 Reserve → Write。take 是 mut self 接收者，按 core/02 §2.1 第 2、3 条统一走"先预订、入口升级"。直接写登记只用于没有预订阶段的 `fn[mut x = g.f]` 闭包捕获和轨迹回放的 `EnterGuardFromSlot(Write)`。
- 【需留意事项补记】任务日志的"需留意事项（告知）"补两条用户可见行为，并各配一条反例锁住：①访问登记按整个对象计，同一 gc 对象在一次调用里借两个字段（`mem.swap(mut g.a, mut g.b)`、`f(mut g.a, g.b)`）会报 RUNTIME_BORROW_VIOLATION；②默认只读标量实参也登记，别名写法 `g1.set_val(g2.x)` 会报 RUNTIME_BORROW_VIOLATION。
- 【请验收线确认项复核】第 1、3、4、5、6 项维持上轮"同意"。第 2 项修订后的时序（只读求值即进入 Read；mut 在位置形成时进入 Reserve，按读登记；入口由 gcUpgradeGuard 在 reads === 1 且无写登记时原地升级；升级失败不动状态，由 finally 按 LIFO 释放）符合 core/02 §2.1 第 2、3 条与 §4.7，放行。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行方：** `agy-code`（2026-11-29）
- **实现提交：** `7be2dd26`（分支 `orch/T-20261128-s2-5-gc-ka-kb-guards`，未推送）
- **任务日志：** [`docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md`](../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md)
- **完成项：**
  1. **托管堆守卫运行时（`gc_rt.ts` / `jrt.ts` / `run.ts`）**：落地稀疏访问侧表 `accessTable`（`JN_GC_FLAG_ACCESSED` 快路径）、活跃守卫 LIFO 栈 `activeGuards`、`gcEnterGuard` / `gcUpgradeGuard` / `gcExitGuard` / `gcWriteCheck` 原语、`gcKbReadMax` 测试注入（默认 `0xffff_fffe`）与 `runOneInner` 域结束残留守卫/侧表 `fail` 断言；`gc_rt.ts` 零 `verify/`/`sema/`/`backend/` 依赖、零模块级可变状态，`jrt.ts` `FC-16` 源码扫描通过。
  2. **代码生成守卫织入（`gen.ts`）**：统一引理 W O 定位（`peelLastGcEdge` / `peelLastGcEdgeInLValue` / `emitGcSuffixFromObj`）与 `resolveMethodSelfMode`；覆盖全部 7 类借用（求值即入 `Read`/`Reserve` + 入口升级 `Write`、全 6 条调用路径、`T?.take()` 统一 `Reserve → Write`、模式臂守卫与 `&&` 链先退守卫再走 `else`、可空窄化对齐 `decl_check placeKey` 排除 `OptChainExpr`、栈闭包借用捕获、`for` §8.4 `UniqueMove` 每轮读登记并顺修 `forStmt` `continue` 内层深度）与 5 类写检查点（含 `GC-D5` 右值临时回滚与 `*g = rhs`）。
  3. **退役 `T16` 与 `next/08` 措辞同步**：删除 `gc_rt.ts` 与 `gen.ts` 全部 `// TEMP(T16)`，切换 `T16` 双探针为断言 `RUNTIME_BORROW_VIOLATION`，更新 `docs/ledger/compiler.md` `T16` 为已退役（不动 `T17`）；`next/08` `BORROW_COUNT_OVERFLOW` 行按用户选 A 补 `next/03 §8.6` 与 `gc` 访问侧表措辞，`diag-sync` 幂等、四 `*-check` 零漂移。
  4. **验证与 8 刀撤回变异**：`npm run typecheck` 0 错误；`regress.ts` **42 / 42 通过**（`E18` 107 通过、20/20 形式化轨迹全回放 0 跳过；`E20` 121 通过；`E23` 健全性缺陷 0/0；`E24` 默认 0/0）；`--catalog` 309/309 一致；批次 fuzz 种子 `343377000` × 3000 缺陷 **0 / 0**（已记入批次 `fuzz_seeds.json`）；`impact_scan.ts` 6606/6606 相同（0 新增拒绝 / 0 新增接受 / 0 其他变化）；`/tmp` 导出副本 G4 通过且 M1～M8 全部变红。
- **待确认 / 留意事项：** 详见任务日志 `## 需留意事项（告知）`（整对象粒度窄化与多字段冲突、默认只读标量实参冲突、`forStmt` `continue` 同源修复、`T17` 留待 `S2.7`）。

## 验收结论

- **结论：** 退回返工
- **验收线：** `claude-acceptance`（2026-11-29，`ACCEPTING` 首轮，验收对象 `86569582`）
- **报告：** [`2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md`](../tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance.md)；留出探针 [`2026-11-28_s2_5_gc_ka_kb_guards_probes/`](../tests/2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md)
- **门禁（主控实测）：** `regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `343377001` 缺陷 0 / 0。撤回变异 4 刀：撤回 `KA`、撤回字段写检查点、撤回 `guard` 窄化守卫 3 刀变红；撤回 gc `for` 的 `continue` 深度修复全绿（漏测）。
- **返工清单：**
  1. **D-1（健全性，本单引入）**：`gen.ts` `forStmt` gc 借用遍历分支在循环外锚定 O 一次且不持 `KA`。两跳路径 `for x in o.child.items` 在循环体经别名替换 `o.child` 后，下一轮报 `UAF`：复制型元素基线 pass（`s == 221`），属回归；`UniqueMove` 元素仍是 `T16` 窗口 1b 同类悬垂。须按 next/03 §8.4 脱糖改为每轮从循环稳定根重读路径（重新锚定 O 与容器位置），当轮读守卫挂在当轮 O 上；探针 H14 / H15 转为 `exec_tests` 用例（`H15` 断言 `s == 221`），并补一刀撤回变异。
  2. **D-2（出口释放）**：区间 `for i in a..b` 与 `@safe` arena 切片 `for` 分支的 `continue` 目标深度仍为 `outer + 1`，本轮作用域内的守卫（如 `guard g.opt != null else …`）在 `continue` 时不释放，循环后写入误报 `RUNTIME_BORROW_VIOLATION`（探针 H01）。改为 `lp.outer`（区间循环保留 `cont` 步），并加用例锁住。
  3. **T-1（漏测）**：给 gc 借用 `for` 的 `continue` 深度修复补锁死用例（探针 H06 `p_gcfor_continue`：`continue` 后循环外写同一对象须 pass），撤回该修复须变红。
  4. 修后重跑 `regress`、`--catalog`、批次新种子 `fuzz`，任务日志按提交态更新，并在“需留意事项”写明 D-1 的行为口径。
- **台账：** `T16` 本轮不追加“已验收”；无新登记条目。

## 完成情况汇总（返工）

- **实施方：** `agy-code`（返工轮 1，2026-11-29）
- **状态：** 🔎 自检通过，待独立验收
- **返工实现提交：** `b558eed9`、`6785c753`、`a94dd809`（分支 `orch/T-20261128-s2-5-gc-ka-kb-guards`，未推送）
- **任务日志：** [`docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md`](../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md)（§10）
- **返工闭环项：**
  1. **D-1（健全性）**：`gen.ts` `forStmt` `gc` 借用遍历分支按 `next/03 §8.4` 脱糖改写为外围单次求值稳定根（非位置根放进 `<gc for root>` 拥有槽；简单局部/`self` 根免外围空作用域）与静态下标，每轮重走 `gc` 边路径重新锚定当轮 `O` 与容器位置，`UniqueMove` 读守卫挂在当轮 `O` 上；留出探针 H14（`p_two_hop_for`）与 H15（`p_two_hop_for_copy`，`s == 221`）全部 pass 并转入 `exec_tests.ts` #122（含非位置根单求值与当轮 `O` 读锁反例）。
  2. **D-2（出口释放）**：`forStmt` 区间 `for`（保留 `cont` 步进）、`@safe` arena 切片 `for` 与 `forOwn` 的 `continue` 目标深度统一改为 `lp.outer`；留出探针 H01（`range_continue_guard`）pass 并转入 `exec_tests.ts` #123（另覆盖闭区间 `..=`、`for own` 与 `@safe` arena `for` 循环后 `sl[0].kind = 9`）。
  3. **T-1（锁测）**：留出探针 H06（`p_gcfor_continue`）转入 `exec_tests.ts` #123，彻底锁死验收变异 A-4。
  4. **全量验证与 4 刀撤回变异**：`npm run typecheck` 0 错误；`regress.ts` **42 / 42 通过**（`E18` 107、`E20` **123**、`E23` 0/0、`E24` 默认 0/0）；`--catalog` **309/309 一致**；批次新种子 `fuzz` `343377002` × 3000 缺陷 **0 / 0**（`R5b = 0`，已记入批次 `fuzz_seeds.json`）；`patch_census` `R 282 → 281`（其余不变）；`/tmp` 导出副本 G4 全绿且 M-D1 / M-D2-range / M-D2-arena / M-T1（A-4）四刀全部变红。
- **需留意事项：** 详见任务日志 `## 需留意事项（告知）`（已补写 D-1 每轮重读路径行为口径）。

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-11-29，返工复核轮 1，验收对象 `4a301605`）
- **报告：** [`2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md`](../tests/2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md)
- **门禁（主控实测）：** `regress --full --with-cli` 42/42（`E20` 123）、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `343377003` 缺陷 0 / 0。
- **返工项：** D-1（gc `for` 改为按 next/03 §8.4 每轮从稳定根重读路径）、D-2（区间 / arena 切片 `for` 的 `continue` 释放本轮守卫）、T-1（gc `for` `continue` 锁测）全部关闭，修法均为根本；首轮 18 组探针加本轮 9 组新探针符合期望；本轮撤回变异 5 刀，4 刀变红，`for own` `continue` 一致化那一刀全绿（这处改动没有可观察效果，属非阻塞提醒）。
- **台账：** `T16` 状态列追加“已验收（根本，报告 2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md）”。
