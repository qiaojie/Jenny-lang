# 验收报告：`T-20261214-p23b-p39-2-iter-fn-into-iterate`（`P-23b v1.2` + `P39-2`）

- **验收线**：`claude-acceptance`（编排模式 `ACCEPTING`，2026-12-14）
- **验收对象**：`673c5b5a`（merge-base `8cf01e03`，共改 119 个文件）。验收 worktree 起点是 `29ca9390`，它在 `673c5b5a` 之上只多了主控登记 fuzz 种子的那一笔
- **基线对照**：只读副本 `/tmp/jenny_orch_export_IQBZQx`（merge-base）
- **报告文件名**：按编排提示词定为 `2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md`
- **结论**：**退回返工**。总体实现扎实，本单健全性缺陷为 0。但查出 2 处本单引入的功能缺陷，都属于失败关闭：一处让 jrt 参考执行跑不了“iter fn 委托另一个单 yield iter fn”这种常见写法，另一处让 `run --all` 驱动和 `c99_diff --full` 全量档失败。另有 1 处撤回变异存活（漏测）。三项都是根因清晰的局部修复。

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50/50（复用 PREFLIGHT `9c25a797` 的分项；`E16x` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`，与实施日志 §8.4 一致 |
| `impact_scan` | 可比文件 9992 个，预测外变化 0 处 |
| 新种子 fuzz `372486002` | 退出码 0；健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `--gc-fault` `372486003` | 退出码 0；健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径）；回归内 `E42` 通过，`formal_lags=0` |

**验收线补测**（在导出副本 `/tmp/jacc_p23b` 与基线副本上实测）：

| 项 | 待验 `673c5b5a` | 基线 `8cf01e03` |
| :--- | :--- | :--- |
| `node tools/c99_diff.ts --full --filter E0 --jobs=4`（`E50` 全量准出档，过滤 `E0*` 语料） | ❌ **退出码 1**：runtime_pass 611，compile_only 94，exempt 7，**failed 2**（`E0114-P31`、`E0354-P1`，均为 `C_COMPILE_FAILED`） | ✅ 退出码 0：runtime_pass 608，compile_only 92，exempt 7，failed 0 |
| `jenny run <含自由 iter fn 的文件> --all`（jrt / C99） | 退出码 1 / 1（jrt 把 `iter fn` 列为 `unrunnable 未生成`；C99 编译报错 “undeclared function `jn_fn_gen_…`”） | 不适用（基线不支持 `iter fn`） |

实施日志里的数字（verify 50/50、fuzz `372486000` / `372486001`、4 项撤回变异）与主控事实块、本次复测都对得上，没有发现把没跑的项写成实测的情况。

## 2. 撤回变异（在 `/tmp/jacc_mut` 临时副本上做，做完已删）

| 编号 | 撤回内容 | 运行的检查 | 结果 |
| :--- | :--- | :--- | :--- |
| MA | `verify/ty_coverage.ts`：把只豁免显式 iter 调用的 `implicit !== true` 条件去掉，恢复成所有 `iterFn` 一律豁免（第 0 步核对补充 #1 要求修的正是这一处） | `tests/c99/p23b_p39_2_iter_fn_tests.ts`（T20 共 8 项）、`tests/core/typed_core_tests.ts`、`regress --only E31,E36` | ❌ **存活**：T20 8/8，E31 21 passed，E36 通过。T20_8 只断言 `fs.iter.ty !== undefined`，没有断言 `tyCoverageGaps` 仍覆盖隐式源节点，所以漏测 |
| MB | `frontend/blueprint_signature.ts`：去掉 `iter` 修饰符一致性检查（`E0114`） | `spec_corpus --only=E0114` | ✅ 击杀（`E0114-N52` 缺 `E0114`） |
| MC | `decl_check/check.ts`：不再报 `E0120`（普通 fn / 闭包里写 `yield`） | `spec_corpus --only=E0120` | ✅ 击杀（`E0120-N1`、`N2`） |
| MD | `ownership/move.ts`：消费 iter fn 对具名 UniqueMove 位置漏写 `yield own` 时不再报 `E0211` | `spec_corpus --only=E0211` | ✅ 击杀（`E0211-N132`、`N133`、`N134`） |
| ME | `backend/c99/emit_stmt.ts` `ensureOwnDrainHelper`：把剩余元素析构的循环下界从 `p->cur` 改成 `p->len`，等于撤回 D476 的修法 | T20 | ✅ 击杀（T20_3 在 ASan 下退出码 99；T20_4 报 `LIVE_ALLOCS=2`） |

实施方自报的 M1～M4（`KB` 守卫、`E0229`、`E0354`、嵌套控制码平移）这次没有重做。MB～ME 一共 4 刀被击杀，MA 存活。

## 3. 五维留出探针

探针目录：[`2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/`](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_probes/README.md)，运行器是同目录的 `run_probes.ts`。正例跑 jrt 与 C99 双端对拍，C99 开 ASan/UBSan/LSan 并审计活块。**实测 52 个，通过 48 个，失败 4 个。**

| 维度 | 探针 | 结果 |
| :--- | :--- | :--- |
| 1 本地·正例 | `h01` 卫生展开（与调用方同名的 `acc` / `n`）、`h02` 实参只求值一次、`h03` 带副作用的实参只求值一次、`h04` 多 yield 配合 break / continue / return 且两侧都有 String 局部量、`h05` 三层嵌套的 `continue :outer` / `break :outer` / `continue :mid`、`h06` 消费 iter fn 已移出部分后 break / return / `?`、`h07` 用解构 drain 两个 `Vec<U>` 字段后提前退出、`h09` drain 过程中故障拆栈、`h10` / `h11` 经 gc 边的实参或接收者被别名写入时报 `RUNTIME_BORROW_VIOLATION`、`h12` break / return 后 KB 守卫释放不误报、`h14` `YieldOrigin` 溯源 `In(s)` 后合法 return 视图、`h15` 泛型 String 实例配泛型调用方、`h16` `InlineBuf<String,4>` / `[3]String` 的 for own 三类提前退出 | ✅ 全部双端一致、零活块（返回值逐个手算核对） |
| 1 本地·正例（失败） | `h08` 多 yield 故障拆栈（`all_fns` 驱动）、`h13` 深度恰为 16 的委托链、`h17` 借用 iter fn 用隐式协议委托单 yield 的 `iterate`、`h18` 多 yield 外层包住单 yield 内层 | ❌ `h08`：C99 编译失败（F2）；`h13` / `h17` / `h18`：jrt 报 unrunnable（F1）。这几个用例 C99 单函数模式都能跑出正确结果 |
| 1 本地·反例 | `n01`～`n25`：E0214 / E0201 / E0211×3 / E0202×2 / E0354×4（含经隐式协议的自递归和互递归、深度 17）/ E0349×2 / E0120 / E0229（rcheck）/ E0105×2 / E0109×2 / E0345×2 / E0208 / E0215 / W0203 / E0207 | ✅ 25/25 |
| 2 成员导入 | `m01`：`import ring.{Ring, evens}`，含自由 iter fn、隐式 iterate、二元 pairs、消费 into_iterate | ✅ 双端都是 970 |
| 3 模块限定 / 别名 | `m02`：`ring.evens`、`ring.Ring.make`、限定类型位；`m03`：`type R = ring.Ring`；`m06`：限定调用场景下的冻结 E0202 与作值 E0349 | ✅ 两个正例都是 970；`m06` 两个码都报出 |
| 4 同名异源 / 遮蔽 | `m04`：`a.gen` 是 iter fn，`b.gen` 和本地 `gen` 是普通 fn，`a.S.items` 与 `b.S.items` 同理；`s01` / `s02` 成对 | ✅ `m04` 结果 151031，按决议符号分流；`s01` 与 `s02` 都是 10，结论一致 |
| 5 `.jni` / `.jn` 配对 | `m01`～`m03`：`ring.jni` 声明 `pub iter fn` 和 `into_iterate(own self)`；`m05`：`.jni` 写 `pub fn`、`.jn` 写 `pub iter fn`（与 E0114-N52 方向相反）；`m07`：跨模块多 yield 的 `pub iter fn` 引用私有 const、私有 fn、私有方法 | ✅ `m05` 报 E0114；`m07` 双端 1019。`--emit-c` 核实公开头 `lib.h` 不含 `scale` / `first_len`，这两个只出现在 `lib.iter.internal.h` |

## 4. 发现的问题（本单引入，均为失败关闭，不是健全性缺陷）

### F1（必改）jrt 的单 yield 直联路径不能处理“调用方本身是正在展开的 iter fn”

- **现象**：最小复现是 `iter fn leaf() -> i64 { yield 10 }` 加上 `iter fn wrap() -> i64 { for x in leaf() { yield x + 1 } }`，再 `for w in wrap() {…}`。jrt 报 `unrunnable：yield 不在 iter fn 展开上下文内`，C99 能正确得到 11。同样失败的还有：方法 `iterate(self)` 委托 `self.one()`；自由 iter fn 里写隐式协议 `for x in s { if … { yield x } }`（`h17`，C99 结果 412）；多 yield 的外层 iter fn 里嵌一个单 yield 内层（`h18`，C99 结果 16）；深度 1～16 的全部单 yield 委托链（`h13`）。只有最内层是多 yield、会被外提的情况（`T20_7`、`E0354-P1`）才碰巧能跑。
- **根因**：`compiler/src/backend/js/gen.ts` 里 `onYield` 走 m = 1 直联分支（约 4505～4565 行）时，会把文件、模块、scopes、loops 都切回调用方，但没有把 `iterExpandStack` 的栈顶切回调用方的展开上下文，反而把 `callerIterActive.inIterBody` 也置成了 `false`。于是调用方循环体里属于外层 iter fn 的 `YieldStmt` 在 3281 行查栈顶时，拿到的是被调方的上下文，直接失败关闭。C99 的同一路径没有这个问题。
- **影响**：jrt 是参考执行，也是 E23 / E24 / fuzz 和 `jenny run` / `jenny test` 默认用的后端。“iterate 委托另一个 iter fn”是标准库 `S2a` / `S2b` 一定会用到的写法。本单交接单 §2.3 #1 要求单 yield 原位内联要覆盖嵌套展开，这个缺陷就在本单范围内。
- **修法建议**：发射调用方循环体期间，让 `iterExpandStack` 的栈顶临时回到调用方层级（截断到调用方入栈时的长度，退出时恢复），保留调用方 `inIterBody = true`；与 scopes / loops 的切换方式保持一致。

### F2（必改）`all_fns` 驱动把 `iter fn` 当成可调用的自由函数

- **现象**：C99 的 `compiler/src/backend/c99/context.ts` 1012～1021 行，在 `all_fns` 模式下把所有“带体、非泛型的 `FnDecl`”都枚举成单态化种子和驱动入口，`iter fn` 也被算进去了。但 iter fn 不会作为独立函数发射，结果 `jn_entry.c` 调用了未声明的 `jn_fn_<iter>_…`，编译失败（`C_COMPILE_FAILED`）。jrt 的 `jenny run --all` 也把 iter fn 列成 `unrunnable 未生成`。两个后端只要文件里有自由 `iter fn`，`--all` 就退出码 1。
- **影响**：`c99_diff --full`（E50 全量准出档）在本单自己新增的语料 `E0114-P31`、`E0354-P1` 上失败 2 项，基线是 0 项；`jenny run --all` 用不了；留出探针 `h08` 失败。默认档 E50 只跑 85 个固定用例，所以 `regress --full` 没有暴露这个问题。
- **修法建议**：C99 的 `all_fns` 种子枚举和 `emitAllFnsEntry`、jrt 的 `--all` 驱动都要排除 `iter fn`。按 R01 §6.2.2 第 1 条，iter fn 调用不是值，本来就不该被当成可驱动的函数。同时补一个用例锁住：含自由 iter fn 的文件跑 `all_fns`，双端都要通过。

### F3（必补）ty_coverage 隐式源豁免缺少锁定（撤回变异 MA 存活）

- 第 0 步核对补充 #1 要求只豁免显式 iter 调用，并“补一个探针，证明隐式源表达式仍受 `assertTyCoverage` 覆盖”。代码已经改对了，但 T20_8 只断言隐式源节点的 `ty !== undefined`，没有经过 `tyCoverageGaps`，所以把改动撤回后所有门禁仍然全绿。
- **修法建议**：补一个直接调 `tyCoverageGaps` 的断言。例如构造隐式 for（`for x in s` / `for own x in own b`），人为清掉源节点的 `ty`，断言 `tyCoverageGaps` 能报出这个缺口；而显式 `for x in gen()` 的 CallExpr 仍被豁免。

## 5. 修法性质独立判定

| 项 | 判定 | 依据 |
| :--- | :--- | :--- |
| P-23b / P39-2 主体（真值源三件套 `*-sync`、`decl_check`、`ownership` / `borrow_cfg`、`lower/iter_inline.ts`、jrt / C99 两档展开、`.iter.internal.h`） | **根本**（有 F1 / F2 两处漏路径待补） | 规则落在 `decl_check` 与 `ownership` 的单一入口，展开放在共用降级层，没有发现平行旁注表或按语法形状特判。新增 3 个诊断码都已在 R15 登记并经 `diag-sync` 同步，E2 通过 |
| D476（C99 `for own` 提前退出时泄漏） | **根本** | 基线副本实测：`Vec<String>` 用 for own 提前 return，`LIVE_ALLOCS=2`；待验版本零活块。修法是把三类容器统一托管到 `__fr` 游标析构槽，撤回变异 ME 被击杀 |
| `emit_common.ts` 的 `consumeValOwnership` 漏解绑复合根 | **根本**（同源小修） | 与本单同一触点，由 T20_5 在 `--gc-audit=stress` 下锁定 |
| `for` 解构模式绑定按 `itemTy` 投影 | **根本** | 透传 `itemTy` 并用 `selType` 投影，E34 的 capability 跳过次数为 0 |
| `ty_coverage` 只豁免显式 iter 调用 | **根本**，但缺锁（F3） | 见撤回变异 MA |

本单没有新增 `TEMP(`。红线目录 `fv/**`、`library/std/**`、`docs/design/archive/**`、`formal/**` 都没有被改动（已按 diff 文件清单核对）。

## 6. 台账与提案

- `docs/ledger/compiler.md`：D476 是新增的总览行加详情卡片，状态轨迹按“开放 → 已修，待独立验收”追加，符合只追加规则。本轮结论是退回返工，所以**不追加“已验收”**。
- 提案状态：本轮不追加“已验收”。

## 7. 退回返工清单

1. **F1**：修 `backend/js/gen.ts` 的 m = 1 直联路径，让调用方循环体里的 `yield` 走调用方自己的展开上下文。把 `h13` / `h17` / `h18` 这三种形态（单 yield 委托链、iter fn 体内隐式协议 `for x in s`、多 yield 包单 yield）加进 T20，做双端对拍。
2. **F2**：C99 `all_fns` 种子枚举（`context.ts` 约 1012 行）、`emitAllFnsEntry`，以及 jrt `run --all` 驱动，都要排除 `iter fn`。修完后 `node tools/c99_diff.ts --full` 要 0 失败（至少 `E0114-P31`、`E0354-P1` 转绿），并补一个用例锁住。
3. **F3**：补 `tyCoverageGaps` 层面的断言，确保撤回 `implicit !== true` 后测试会变红。
4. 返工后按本报告 §3 重跑留出探针，`h08` / `h13` / `h17` / `h18` 应转绿。

## 需留意事项（告知）

1. **D476 是真实的基线缺陷，本单已修好**：验收线在基线副本上实测，`Vec<String>` 用 for own 提前 return 后 C99 报 `LIVE_ALLOCS=2`；待验版本为 0，撤回变异 ME 被击杀。复核通过时由验收线追加“已验收（根本）”。
2. **消费 iter fn 里对 String（SharedValue）字段 `yield own self.a` 写两次会被接受，这符合规范，不是缺陷**：R08 §3.3 写明 SharedValue 字段读取是 retain 拷贝，禁令只约束 UniqueMove 位置。基线上普通 `fn(own self)` 里写两次 `take(own self.a)` 的行为相同，ASan 也干净。换成 UniqueMove 字段会报 E0214（探针 `n01`）。
3. **`MAX_ITER_INLINE_DEPTH` 的计数口径**：实现把委托链上 iter fn 的个数算作深度，所以 `d0..d15` 共 16 层可以通过（只在 C99 上验证过，jrt 受 F1 影响），`d0..d16` 共 17 层报 E0354。R01 §6.2 没有写明从几开始计数，建议以后在规范里补一句。这不影响本单结论。
4. **提案总表 P-39 一行的状态栏被实施方整体改写了**：原来追加的“→ 本单部分已验收（报告 2026-12-12_p39_1_…_rework.md）”这条轨迹被替换成了汇总句。提案总表状态栏不属于台账只追加规则，但波次出口核对时需要知道。
5. **门禁覆盖面提醒**：E50 默认档只跑 85 个固定用例，`c99_diff --full` 不在 `regress --full` 里，所以 F2 这类“全量语料 × all_fns 驱动”的回归只有手动跑全量档才能发现。
6. 32 位只核对了代码生成（宿主是 aarch64，没有 `-m32`），口径与实施日志一致。

## 流程摩擦

1. **验收 SOP 要求基线副本只读，与 `c99_diff.ts` 默认往被测树里写缓存冲突**：在基线副本里跑 `node tools/c99_diff.ts` 时，工具默认在 `compiler/.jenny-cache/c99_diff/` 下写了 362 个运行时缓存文件。我核实这些文件全部是本次运行生成的，已经删掉，恢复了原状。以后在基线副本上对照，应显式传 `--cache-dir /tmp/...`，或由 SOP 写明这一点。
