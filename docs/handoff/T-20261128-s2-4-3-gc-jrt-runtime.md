# T-20261128-s2-4-3-gc-jrt-runtime：S2.4-3 `jrt` 托管堆运行时——统一 `rc`、`REFCOUNT_OVERFLOW`、按需弱侧表、`gc fn` / `gc dyn`、§8.4 复制型 `for` 脱糖与形式化轨迹回放（退役 `T15`）

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261128-s2-4-3-gc-jrt-runtime`，一单。依赖 `S2.4-1`（已于 2026-11-28 合入 `develop`，`90dee1e8`）。与 `S2.4-2`（`gc_policy`）并行：本单改 `compiler/runtime/`、`backend/js/` 与 `tests/runtime/`，`S2.4-2` 改 `module/package.ts`、CLI 与 `verify/gc/`；两边都会改回测清单与台账，后合入的一方解冲突。
- **所属波次：** Wave 2 `S2.4` 第 3 单（用户 2026-11-28 确认拆三单）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261128-s2-4-3-gc-jrt-runtime`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 必需（新建 `compiler/runtime/gc_rt.ts`，Q9；实施 SOP §4.2）。
- **规范变更级别：** 不改规范。依据 next/03 §1.2、§2、§4、§5、§8.4，core/02 §2.3.1、§3.1 第 7 条，next/01 §2.3，以及 [`formal/tla/README.md`](../../formal/tla/README.md) 必做防线 `GC-D1`～`GC-D5`。
- **落地的提案：** 无（P-04 第 1 步由 `S2.4-2` 收尾）。

## 开跑前待用户确认

- [x] **`KA` / `KB` 守卫窗口（本单合入到 `S2.5` 合入之间）**：本单退役 `T15` 后，`S2.4-1` 任务日志 §4.2 列出的 8 类“经 `gc` 路径的借用”可以运行，但 `KA`（保活）/ `KB`（访问独占）随 `S2.5` 才织入。推荐 **A**：照常放开执行，靠 `jrt` 作为抽象机对 `DEAD` 对象访问的检出兜底（别名覆写导致的提前析构会报 UAF，不会静默）；语料正例避开“借用期间别名覆写”写法；登记一条临时措施（退役 `S2.5`），用一个锁定探针证明现在报 UAF、`S2.5` 后改报 `RUNTIME_BORROW_VIOLATION`。备选 B：`T15` 只收窄不退役，继续挡住这 8 类写法（需要本单先做 `S2.5` 的借用点识别，35 号 `A16-P1` 的 `root.children.push(...)` 也会被挡）。
- [x] **域结束残余对象（本单合入到 `S2.7` 合入之间）**：后备追踪与同步域结束第 2～7 步随 `S2.7`。推荐：每个 `test` 的域结束时，主帧 LIFO 析构后仍存活的 `gc` 对象（只可能来自强引用环）一律按失败报告（`jrt` 诊断写明“残余 `gc` 对象，后备追踪随 `S2.7`”），登记临时措施（退役 `S2.7`）；语料正例不构造强引用环。

确认后把两项勾成 `[x]`（或写明改选），结论写进“用户已定”。

## 用户已定

- **两个过渡窗口按推荐确认**（用户 2026-11-28）：① `KA` / `KB` 守卫窗口选 **A**——退役 `T15` 后照常放开执行，靠 `jrt` 检出对 `DEAD` 对象的访问（报 UAF）兜底，语料正例避开“借用期间别名覆写”，登记临时措施随 `S2.5` 退役并用锁定探针证明现在报 UAF；② 域结束残余对象——每个 `test` 域结束时主帧 LIFO 析构后仍存活的 `gc` 对象按失败报告，登记临时措施随 `S2.7` 退役，语料正例不构造强引用环。
- **Wave 2 排雷两批拍板**（[排雷文档](../plan/archive/2026-11-26_wave2_gc_readiness.md) §6、§9.2）：W2-1（v0.2 域结束：`jrt` 每个 `test` 各自一个 `JnGcHeapDomain`）、W2-2（v0.2 一律执行 `KA` / `KB`，不做静态消除，属 `S2.5`）、Q2（`*g = rhs` 原位整值覆写）、Q7（§8.4 复制型元素 `for` 脱糖随 `S2.4`，`UniqueMove` 元素的 `KB` 读登记随 `S2.5`）、Q8（`gc fn` / `gc dyn` 含向下转型 retain）、Q9（拆出 `compiler/runtime/gc_rt.ts`）。
- **`S2.4` 拆三单**（用户 2026-11-28）。
- **`B1` 验收告知**（[报告](../tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md)）：`gc_rc_guard_traces.json` 中 `targetSlice = S2.4` 的 10 条（`T01`～`T04`、`T08`～`T12`、`T15`）由本单回放；`T05`～`T07` 已改归 `S2.5`，因此本单另写“无守卫直达上限”的 `REFCOUNT_OVERFLOW` 单测；`gen` 退役按“`gen == u32::MAX` 时退役、不再递增”落地。

## 要做什么

### 1. 结构（Q9）

- 新建 `compiler/runtime/gc_rt.ts`，托管堆的全部运行期状态与原语集中在这里，照 `arena_rt.ts` 的做法：`jrt.ts` 只做接线；`gc_rt.ts` 不导入 `verify/`、`backend/`；纳入 `E18` 的架构独立性导入守卫（与 `arena_rt.ts` / `arena_elide.ts` 同一守卫）。
- 第 0 步结构设计卡写明：对象表示（头部 `rc`、`flags`：`HAS_WEAK` / `DEAD` 等，对齐 next/03 §2.1）、`JnGcHeapDomain` 原型（next/03 §2.4）与 `test` 级生命周期、弱侧表、析构队列与待归还队列、对外原语清单（`alloc` / `retain` / `release` / `weak` / `upgrade` / `isAlive` / `eqWeak` / `overwriteInPlace` 等）、`gen.ts` 在哪些位置调用这些原语。

### 2. 统一引用计数（next/03 §2.2、§4.1；`GC-D1`、`GC-D3`）

1. 计数事件严格按 next/03 §4.1 表：创建初始 1；复制到任何持有位置 `retain`；`own` 移交零计数；借用源为直接、具名、借用期不变的 owning 局部时零计数；覆写按 core/02 §3.1 第 7 条三步（`retain` 新值 → 写入 → `release` 旧值，自覆写安全）；持有位置销毁 `release`；`upgrade` 成功 `retain`。复合值对每条 `gc` 子边逐个处理，计数按类型统一生成，不按语法点逐条手写（§2.2 第 1 条）。
2. **借用源为投影位置时的临时计数（`KA`）不在本单**，归 `S2.5`（§4.1 表第 5 行）。
3. `rc` 归零：先失效弱项，再进显式析构队列迭代级联（防深链爆栈）、置 `DEAD`、进待归还队列（§4.2、§4.3）。析构期间钩子故障按 §4.2 末段的四步处置。
4. `jrt` 作为抽象机：对 `DEAD` 对象的任何访问报 UAF；计数少一次导致的提前析构必须能被检出，不得静默。

### 3. `REFCOUNT_OVERFLOW` 原子回滚（next/03 §2.2 第 5 条；`GC-D2`）

`retain`、`upgrade`、覆写第 ① 步的递增在 `rc == RC_MAX` 时撤回本次递增：新持有位置不产生，目标槽与旧边零脏状态，报可恢复级 `REFCOUNT_OVERFLOW`；计数永不饱和、永不回绕。

- **测试注入**：`RC_MAX`（默认 `u32::MAX`）与弱表 `gen` 上限（默认 `u32::MAX`）可在**测试中**按域注入小值（例如回放轨迹的 `rcMax = 4`、`genMax = 2`），语言层不可见、默认值不变。注入办法写进结构设计卡，并列入“请验收线确认项”。
- **无守卫直达上限单测**（`B1` 告知 1）：`retain` 溢出、`upgrade` 溢出、覆写第 ① 步溢出三种，各断言故障后计数仍为上限、目标槽与弱引用状态不变。

### 4. 按需弱侧表（next/03 §5；`GC-D4`）

`obj.weak()` 同对象 1:1 复用表项、不动 `rc`；对象销毁时表项 `obj_ptr` 置空、`gen` 递增，`gen == u32::MAX`（或注入上限）时退役、不再复用；`upgrade()` / `is_alive()` / `==` 遇空或失效按 C15 规范化为内建 `null`（失效与 `null` 互判相等）；`gc(weak) T` 的 `Default` 为 `null`。

### 5. 原位覆写、`gc fn` / `gc dyn`

1. **`*g = rhs` / `*g op= rhs`**（core/02 §2.3.1，Q2；`GC-D5` 本单部分）：保持托管对象地址、`rc` 与弱表项不变，先写后析构旧值；`KB` 写检查点随 `S2.5`。
2. **`gc fn`**：`new gc fn[copy x, own v](...)` 的闭包环境是托管对象，`[copy x]` 捕获 `gc` 时 `retain`，环境销毁时 `release` 全部捕获；调用经环境分派。
3. **`gc dyn`**：`gc T` 擦除为 `gc dyn Trait` 不改计数归属；虚调用；`if d is Button(b)`（`d: gc dyn P`）中 `b` 是 `retain` 出的独立 `gc Button`（next/03 §8.6 第 7 条、next/01 §2.3）。

### 6. §8.4 槽位索引 `for` 脱糖：复制型元素（Q7）

`gc` 路径上的 `GcTrace` 容器（`for child in gc_obj.items`、`for k, v in gc_obj.table`），元素为 `TrivialCopy` / `SharedValue`（含 `gc U`）时按 next/03 §8.4 在降级阶段做槽位索引脱糖：每轮重读 `len()` / 槽位容量，当轮元素提取即建立词法根（`gc` 元素 `retain`），轮末释放；不产生视图、不引入错误通道。`UniqueMove` 元素的 `for` 遍历本单的处置按“开跑前待用户确认”第 1 项执行，第 0 步写明。

### 7. 形式化轨迹回放（`E18`）

在 `compiler/tests/runtime/`（`E18`）里读入 `formal/vectors/gc_rc_guard_traces.json`，回放 `targetSlice === "S2.4"` 的 10 条轨迹：按 `smallWorld`（从 JSON 读取，不在测试里写死常量；`B1` 告知 3）配置测试域，逐步执行 `steps`，逐步断言公开观测（计数、存活、弱引用状态、故障）与轨迹一致。`targetSlice === "S2.5"` 的 10 条显式跳过并计数，留给 `S2.5`。

### 8. 退役 `T15`、正例转真跑

1. 删除 `backend/js/gen.ts` 的 `TEMP(T15)` 守卫及其专用判定（`verify/gc/gc_runtime_guard.ts` 若只服务于它，一并删除）；`run.ts` 对 `gc` 构造器抛 `NoDriver` 的分支改为真实驱动；`exec_tests.ts` #108 的锁定用例改为断言真实执行结果；台账 `T15` 按临时措施表格式标退役（锁定用例改指向新断言）。
2. `S2.4-1` 写成 `exec: skip` 的 `gc` 正例全部去掉 `skip`，改为真实执行并断言可区分对错的值或析构次数。
3. 35 号 `A16-P1`（每一步计数等于活着的强持有位置数，出口后两对象各析构 1 次）、`A16-N1`（`REFCOUNT_OVERFLOW`，故障后计数仍为上限）由 `mode=parse` 改 `mode=run`。`A16-N1` 的死循环要借 §3 的测试注入到达上限，具体接法写进第 0 步。同步 35 号覆盖矩阵与实测表。

### 9. 两个窗口的临时措施

按“开跑前待用户确认”的结论落实：用 `node tools/ledger_seq.ts alloc T <数量> --task T-20261128-s2-4-3-gc-jrt-runtime` 领号，在 R15 台账“临时措施”表登记退役切片（`S2.5` / `S2.7`）与锁定用例，代码处标 `// TEMP(Txx)`。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md` 交：

1. **结构设计卡**（§1）：含测试注入办法、`gen.ts` 调用点清单、必做防线清单（逐条对照 `GC-D1`～`GC-D5` 中归本单的部分）。
2. **触点清单**：`jrt.ts`、`gc_rt.ts`、`backend/js/gen.ts`、`backend/js/run.ts`、`verify/gc/gc_runtime_guard.ts`、`tests/runtime/*`、35 号运行器，逐处写“改 / 不改 / 归 `S2.5` / 归 `S2.7`”。
3. **计数织入点对照表**：next/03 §4.1 每一行对应到 `gen.ts` / `jrt` 的哪个生成点或原语。
4. **轨迹回放设计**（§7）：步骤类型到 `gc_rt` 原语的映射，跳过 `S2.5` 轨迹的方式。
5. **两个窗口的落实方案**（按开跑前确认的结论）与锁定探针。
6. **`impact-predict`**：`gc` 正例由 `unrunnable` 变为真实执行；`library/`、`benchmarks/` 不应有变化。
7. **确认项分两节写**：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选）。

## 必读

- next/03 §1.2、§2（全节）、§4（全节）、§5（全节）、§8.4、§8.6 第 7 条、§12 页首“v0.2 单线程触发点”；core/02 §2.3.1、§3.1 第 7 条、§3.2（构造事务）；next/01 §2.3；runtime/04（草案 v2，参照）；
- [`formal/tla/README.md`](../../formal/tla/README.md) `GC-D1`～`GC-D10`；`formal/vectors/gc_rc_guard_traces.json`；
- `S2.4-1` [交接单](./T-20261128-s2-4-1-gc-gate-static.md)与任务日志（§4.2 的 8 类守卫写法、`T15`）；
- 先例：[`T-20261125-s2-3-2a-arena-jrt-runtime`](./T-20261125-s2-3-2a-arena-jrt-runtime.md)（`arena_rt.ts` 拆分与导入守卫）；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5（G2 ③：运行期正例夹具内置 `jenny check` 零诊断前置校验）。

## 不做什么

- `KA` / `KB` 隐式守卫、`RUNTIME_BORROW_VIOLATION`、`UniqueMove` 元素 `for` 的 `KB` 读登记、`T05`～`T07` 与其余 `S2.5` 轨迹（`S2.5`）。
- 影子帧根布局、`trace_fn` / `detach_fn`、四项独立审计（`S2.6`）；后备追踪、两遍清扫、同步域结束第 2～7 步、`rc_only` 第 5 步环检出（`S2.7`）。
- `gc_policy`（`S2.4-2`）；不改规范、不改静态规则；`fuzz` 生成器加 `gc` 算子不在本单（写进“需留意事项”）。

## 需要停下来问（`NEED_HUMAN`）

- 计数织入无法按类型统一生成，只能按语法点逐条手写；
- 某个计数事件规范没写清（例如某类持有位置是否计数）；
- 测试注入 `RC_MAX` / `gen` 上限需要改语言层或规范；
- `impact_scan` 门禁一遍出现任何变化，或 `library/`、`benchmarks/` 出现预测外变化；
- 规模评估认为需要拆单。

## 完成标准

1. `npm run typecheck` 0 错误；四个 `*-check` 通过。
2. 10 条 `S2.4` 轨迹回放全部通过；无守卫溢出单测 3 种全部通过；35 号 `A16-P1` / `A16-N1` 以 `run` 通过；`S2.4-1` 的 `gc` 正例全部真实执行通过；运行期正例夹具内置 `jenny check` 零诊断前置校验。
3. 撤回变异（每刀只动一处，必须变红）至少：撤回 `retain`（少计 → 回放与语料报 UAF）；撤回溢出回滚（计数回绕或越界）；撤回“归零先失效弱项”（`upgrade` 复活已入队对象）；撤回 `gen` 递增（陈旧弱引用解析到新对象，`T12`）；撤回迭代析构队列改递归（深链用例爆栈）；撤回原位覆写保身份（`T15` 弱引用失效）。
4. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E18` 新增组、`E23` / `E24` 健全性缺陷 0）；`node tools/preflight.ts --task T-20261128-s2-4-3-gc-jrt-runtime --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261128-s2-4-3-gc-jrt-runtime/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。
5. `impact_scan` 符合第 0 步预测，逐条说明；`patch_census` 增减逐项说明（`T15` 退役应使 `K` 回落）；修法性质逐项标注。
6. 台账：`T15` 退役；两个窗口的临时措施已登记；新发现另登。回测清单相关行按提交态实测更新；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261128-s2-4-3-gc-jrt-runtime`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261128-s2-4-3-gc-jrt-runtime` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行】测试注入沿用 RuntimeOptions 的 gcRcMax / gcGenMax，与已有的 genCap / arenaGenCap 同构，语言层、CLI 与普通语料都不可见，可以。A16-N1 按 run.ts 现行签名注入：load(inputs, 50_000, null, { gcRcMax: 8 })；k0_axiom_examples.ts 扩展 Harness 时，原有驱动仍要求 pass，不受影响。
- 【确认项 2 答复：放行（附 1 处调整）】E0106-P20（D274）与 E0215-P3（M6）保留 skip 并刷新理由，其余 22 条转真跑。E0515-P42 的文件头声明 Unbound 不需要实现任何 trait，所以驱动构造 gc dyn Show 所需的 impl 请加在新增的具体类型上（如 struct Btn），不要加在 Unbound 上；E0335-P2 给 Node 补 impl Show 可以。E0515-P45 在 .jni 与 .jn 两边同步补非泛型入口。所有改动不得改变各用例原有的静态检验目标，并经 jenny check 零诊断前置校验。
- 【确认项 3 答复：放行】已核对：library/builtin 现行无 HashMap / Map（只在 library/archive/v2.0_std 里有），§8.4 脱糖只覆盖线性容器、关联容器留同一入口待 v0.3，可以。附带要求：String.iterate 按 UTF-8 标量值产出 char（string.jni:38），gc 路径上 String 的 for 不得改用按字节的 rt.index 取元素，必须保持逐 char 解码语义；另须写明 `for x in g.items.iterate()` 显式写法与双变量写法（若该容器支持）是否走同一脱糖，不走的要写明原因，并保证不会静默落到 iterView 视图路径。
- 【确认项 4 答复：放行】残余 gc 对象归 TestOutcome.kind = "fail"，诊断写明“残余 gc 对象，后备追踪随 S2.7”，与用户 2026-11-28 已定结论一致，不混记为 leak。附带要求：runOneInner 在 fault / violation 等所有出口都要关闭本 test 的域（置 closed，残余检查只在正常返回路径做），确保跨 test 残留的 gc 引用再访问时报 UAF。
- 【单一真值源】gen.ts 新增的 isGcPathExpr，以及 emitGenericMethodCall / callArgParamType 里判断“强 gc / 弱 gc”的地方，请复用 verify/gc/gc_typing.ts 已导出的 isStrongGc / isGcWeak（对 TypeExpr 的纯判定），不要手写 ctor === "gc" && !params.includes("weak")。gen.ts 现已导入多个 verify/ 模块，架构上允许这样做。相应地，FC-14 导入守卫只禁止 gen.ts 导入已删除的 verify/gc/gc_runtime_guard，不要禁止全部 verify/gc/。设计卡补一句：脱糖放在 gen.ts 是因为 core/lower.ts 运行在定型之前、拿不到类型信息。
- 【UniqueMove 元素 for 的处置须写明（交接单 §6 要求）】按 next/03 §8.4，gc 路径上的 for 一律走免视图的槽位索引脱糖：复制型元素经 bindPayload 复制或 retain；UniqueMove 元素每轮以借用位置绑定，本单不登记 KB（归 S2.5，纳入窗口 1 的 TEMP 标注）。窗口 1 的锁定探针补一条 UniqueMove 元素 for 用例：循环体内经别名清空或覆写该容器，断言 jrt 报 UAF 或 STALE_REF，不得静默读到旧值。
- 【窗口 1 锁定探针构造】借用源必须真正经过 gc 投影：用两个指向同一对象的别名（val h2 = h1，类型 gc Holder），经 h1.child 发起方法接收者或只读传参借用，在被调方或闭包里经 h2.child = null 使目标对象归零，再读 self.v，断言报 UAF。不要用栈上结构体做宿主（那样会先被静态冻结规则拦下）；用户结构体不要叫 Box，避免与内建 Box 同名。用例须先通过 jenny check 零诊断。
- 【失败分类】gcRelease 遇到已 DEAD 的对象（计数少算导致的重复释放）是程序层面的计数缺陷，应报 Violation("DOUBLE_DROP")（jrt 已有这个类别），不要走 host.assertion（会让运行器直接中止、无法归类，撤回 retain 的变异 M1 就无法可靠变红）；internal assertion 只留给 rc < 0 这类内部不变量破坏。gcRefEq 对两个非 null 操作数同样先 gcCheckAlive，与 gcRefHash 保持一致，使抽象机能检出对 DEAD 对象的身份比较。
- 【A16-P1 分步计数的观测办法须落实】Jenny 源码读不到 rc，“每一步计数等于活着的强持有位置数”须在 TS 侧完成：在 jrt_tests 里按 A16-P1 的步骤调用原语，并用 gcDomainSnapshot 逐步断言 rc；或者给 harness 增加 postCheck，在驱动返回后读 rt.gcDomain。两种做法选一种写进设计卡，不要只在语料驱动里写注释。
- 【ownArg 改动的影响面】FC-10 把 storage === "shared" 的具名实参改为 copy，属于按类型统一的改法（符合 next/03 §2.2 第 1 条“与 String 同一套生成机制”）。但它同时改变 String（以及含 String 的记录）省略 own 传给用户 own 形参时的行为，须按实施 SOP §4.3 作为连带修复登记、标注修法性质，补一条 String 回归探针（调用后调用方仍可使用、被调方副本恰好释放一次、无泄漏 / 无重复析构），并在 impact_scan 与回测说明里单列。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-11-28）
- **主要提交**：`4a5ecb02`（运行时本体、代码生成、自动驱动、轨迹回放、单测/端到端、35 号公理、24 条语料、台账与回测清单）及随后的任务日志/交接汇总文档提交
- **任务日志**：[`docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md`](../log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md)
- **核心产出**：
  1. 新建 [`compiler/runtime/gc_rt.ts`](../../compiler/runtime/gc_rt.ts) 托管堆运行时（统一 `rc`、`REFCOUNT_OVERFLOW` 原子回滚与复合值中途回滚、按需弱侧表 1:1 复用/代际推进/GenMax 永久退役/C15 规范化、迭代式级联销毁与 4 步钩子故障拆除/升格、`DEAD` 对象 `DOUBLE_DROP`/`UAF` 护栏），零 `verify/`/`backend/`/`sema/` 导入、零模块级可变状态；
  2. 接线 `compiler/runtime/jrt.ts`、`compiler/src/backend/js/gen.ts`（复用 `verify/gc/gc_typing.ts` `isStrongGc` 实现 `next/03 §8.4` 线性容器免视图槽位索引 `for` 脱糖，支持 `gc fn`、`gc dyn`、`*g = rhs` / `*g op= rhs`）与 `compiler/src/backend/js/run.ts`（per-test 独立托管堆域、异常出口关闭域、正常出口残余强环归 `fail`、全族自动驱动）；
  3. 退役 **`T15`**（删除 `compiler/src/verify/gc/gc_runtime_guard.ts` 与 `gen.ts` 全部 `// TEMP(T15)`，`gen.ts` `K` 回落 `-1`），经 `ledger_seq.ts` 新登记过渡窗口 **`T16`**（KA/KB 归 `S2.5`）与 **`T17`**（域结束残余强环归 `S2.7`）；
  4. 落成 10 条 `S2.4` 形式化轨迹回放（`formal/vectors/gc_rc_guard_traces.json`，显式跳过 10 条 `S2.5` 轨迹）、无守卫 `REFCOUNT_OVERFLOW` 三路 + 复合回滚、万级深链与钩子故障拆除、`A16-P1`/`A16-N1` 转 `run`（`E14` 45/45，M5 14/14 全部实跑）、22 条 `S2.4-1` 正例转真跑、`T16`/`T17` 窗口锁死探针与 `ownArg` `String` 回归；7 刀撤回变异（M1–M7）在 `/tmp` 导出副本全部抓获。
- **验证摘要（实测）**：
  - `npm run typecheck` 0 错误；四真值源零漂移；`node tools/regress.ts` **42 / 42 通过**，`--catalog` 309 / 309 一致；
  - 批次 fuzz 种子 `103122000`（`--n 3000`，登记于批次 `fuzz_seeds.json`）：2022 变异体、285,873 步，**健全性缺陷 0（内存）/ 0（类型）**；
  - `impact_scan`：6,400 可比文件 **0 个预测外变化**；`patch_census`：`S=54 / F=22 / T=7 / R=282 / W=113 / K=39 / G=9`（`gen.ts` `K -1`，`jrt.ts` `K +1`）；`docs_audit` 失效链接 0。
- **未做 / 交接**：`KA`/`KB` 隐式守卫与 10 条 `S2.5` 轨迹归 `S2.5`（退役 `T16`）；影子帧/追踪与完整域结束归 `S2.6`/`S2.7`（退役 `T17`）；`gc_policy` 归 `S2.4-2`；`fuzz.ts` 暂不新增 `gc` 算子。

## 验收结论

- **结论：** 退回返工
- **验收线**：`claude-acceptance`（2026-11-28），验收对象 `74ffd23d`（已合入 `origin/develop` `0df61da3`，合并解冲突清单见报告 §2）
- **报告**：[`2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md`](../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md)；留出探针 [`2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/`](../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/README.md)（32 格不符 0，另 2 格为基线既有 D319）
- **门禁**：`regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `103122001` fuzz 健全性缺陷 0 / 0；未发现本单健全性缺陷
- **退回原因**：撤回变异 X1（撤回 FC-10，`ownArg` 不再复制 SharedValue 具名位置）后全部测试仍绿，核对补充 #10 要求的 `String` 回归锁不住改动（SOP §4 第 3 条，漏测）
- **必改**：
  1. 补一条撤回 FC-10 即变红的断言（`jrt_tests` #106 断言 `ownArg` 返回值不是 `Loc` 且 `String` 计数加一；或 `exec_tests` 加 `--unchecked` 端到端用例并在豁免表写理由，写法可参考探针 `x1_fc10_unchecked.jn`），在 `/tmp` 副本做撤回变异确认变红并写进任务日志；
  2. 合并带入的 5 条 `exec: skip`（`W0308-P2` / `P3` / `P4` / `P5`、`E0520-P2`，理由写“随 S2.4-3”）按报告 §7 第 2 条刷新：`P2` / `P4` / `E0520-P2` 去掉 skip 真跑，`W0308-P3` 理由改指 `T17` / `S2.7`，`W0308-P5` 写明无入口原因或补入口；同步回测清单 `E16` 行。
- **新登台账**：D319（范围外基线既有，🟡 Minor，不阻塞本单）

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-11-28，返工第 1 轮）
- **返工处理**：
  1. **锁住 FC-10**：收紧 `compiler/tests/runtime/jrt_tests.ts` #106，断言 `rt.ownArg(rt.place(s))` 对 `String` 与 `gc` 具名位置均返回独立副本（非 `Loc`）、底层引用计数递增 `1 → 2`、被调方重赋 `own` 形参释放副本且不改写调用方原绑定；在 `/tmp` 副本撤回 `jrt.ts` `ownArg` `st === "shared"` 分支，实测 #106 立即变红（`FC-10：ownArg 对 shared String 具名位置不得原样返回 Loc`），已记入任务日志 §8.3 与 §8.6；
  2. **清理合并 `S2.4-2` 带入的 5 条过期 `exec: skip`**：`W0308-P2` / `W0308-P4` / `E0520-P2` 去 `skip` 真跑、`W0308-P5` 补入口 `ok()` 去 `skip` 真跑、`W0308-P3`（闭包捕获强环）理由改指 `T17` / `S2.7`，全仓语料不再残留过期 `S2.4-3` `skip`；同步更新 `regression_catalog.md` `E16` / `E18` 行与任务日志。
- **验证摘要（实测）**：`npm run typecheck` 0 错误；`node tools/regress.ts` **42 / 42 通过**（`E16` 2750 条 run 2728/2728、`E18` 106 passed、`E20` 113 passed、`E23`/`E24` 健全性缺陷 0/0、`E34` capability 跳过 0 次）；`node tools/regress.ts --catalog` 309 / 309 一致。

## 复核结论

- **结论：** 已验收
- **验收线**：`claude-acceptance`（2026-11-28 返工复核），验收对象 `ec16b988`（返工实施提交 `a5e3f807`）
- **报告**：[`2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md`](../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md)
- **门禁**：`regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `103122002` fuzz 健全性缺陷 0 / 0
- **返工两项均合格**：撤回 FC-10 后 `jrt_tests` #106 立即变红；合并带入的 5 条过期 `exec: skip` 已刷新（`spec_corpus --only=` 5/5 通过，语料里已无 `S2.4-3` 引用）；首轮留出探针复跑 32 格不符 0
- **台账**：`T15`（退役）、`T16` / `T17`（临时措施）已追加“已验收”；首轮新登的 D319（基线既有、范围外）仍开放
