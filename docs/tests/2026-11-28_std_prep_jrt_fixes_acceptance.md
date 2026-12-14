# `T-20261129-std-prep-jrt-fixes` 独立验收报告（首轮）

- **验收线：** `claude-acceptance`（2026-11-29）
- **验收对象：** `3b80b5bd`（代码提交 `6132f759`；相对 merge-base `395aa38a` 改动 13 个文件）；验收 worktree 起点 `d3994408`（其后只有主控 fuzz 种子登记）
- **交接单：** [`T-20261129-std-prep-jrt-fixes`](../handoff/T-20261129-std-prep-jrt-fixes.md) · **任务日志：** [`docs/log/tasks/T-20261129-std-prep-jrt-fixes.md`](../log/tasks/T-20261129-std-prep-jrt-fixes.md)
- **台账：** [`D321`](../ledger/compiler.md#d321)、[`D322`](../ledger/compiler.md#d322)、[`D323`](../ledger/compiler.md#d323)；本轮新登 [`D324`](../ledger/compiler.md#d324)
- **结论：** **退回返工**（三处修复实现正确、留出探针全部符合预期；但 `D321` 新增的失败关闭防线 `!v.res.live → UAF` 撤回后全部测试仍绿，实施日志 FC-2 所称“#108 已锁住”不成立，按 SOP §4 第 3 条判漏测，退回补锁死断言）

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 42/42（`E18` 109 passed、`E20` 126 passed、`E23` 健全性缺陷 0/0、`E24` 健全性缺陷 0/0、`E28` 通过、`E16x` 2780 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `57 / 23 / 7 / 281 / 114 / 39 / 9`，与实施日志所报基准、本单数字一致（净增减 7 项全 0） |
| `impact_scan` | 可比文件 6617 个，预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `1018516001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（未触及 `formal/` 触发路径，复用 `PREFLIGHT` 同提交 `56d7790b` 判定） |

实施日志所报 `E18` 109、`E20` 126、`patch_census` 7 项净 0、`impact_scan` 0 变化、批次种子 `1018516000` 0/0，与事实块一致或无矛盾。

## 2. 代码审阅与修法性质独立判定

| 项 | 改动 | 判定 | 依据 |
| :-- | :-- | :-: | :-- |
| `D321` | `jrt.ts` 新增 `Runtime.unwrapArenaGuard`（只认 `chan === "arena"` 的守卫；校验守卫存活与底层块未释放；视图守卫返回视图，单对象守卫 `lread(v.at)`），`deref` 原内联分支改调它，`eq` / `ltVal` / `truth` / `cast` / `valClone` / `binopForType` / `unopForType` / `isArenaPtr.eq` 共用 | **根本** | 规则唯一定义处是 `unwrapArenaGuard`；`val()` 未改，`arenaGuardAt` / `call` / `callForType` 取 `v.at` 不受影响；`HandleGuardV` / `FenceGuardV` / `ArenaPtrV` 不解包，B2a/B2b 跨族检查未放松（#124 `--unchecked` 4 条反例仍 `illtyped`） |
| `D322` | `gen.ts` `dictCode` 放行 `arena`；`jrt.ts` `valueStorage` 补 `isArenaPtr → trivial`、`nameStorage` 显式列 `arena` 族、`typeId` / `layoutOfName` 无 `typeQuery` 兜底补 `arena` | **根本** | 字典头与 `tsDictKeyOf` / `type_id.ts` 同构；兜底布局 16B/24B 与 `sema/type_id.ts` `evalLayout` 一致，#109 与 #125 `sizeof` 双向锁住 |
| `D323` | `emitAssert`：多余路径段运行期判 `fail`；`=> err(E.Variant)` 构造 `PatternErr(PatternVariant)` 复用 `pat()` + `rt.match()`；`=> err(E)` 走 `resolveOwnerName(nomName(...))` | **根本** | 与 `is err(E.Variant)` 同一判定路径，不另写一份；路径拆分走全仓唯一 `variantPathOf` |
| `D323` 连带 | `gp` → `gplace`，`unwindTo` / `stackRestore` 移到 `TestFail` 之前 | **根本**（SOP §4.3 连带，第 0 步已放行） | 通过 / 失败两路径都析构语句临时值；`catch (Unsupported)` 路径直接抛 `Unrunnable`，不需要回卷 |

零 `TEMP`，无平行状态表，无按语法形状特判。

## 3. 撤回变异（`/tmp/acc_jrt/mut` 导出副本，每刀一处，跑 `tests/runtime/jrt_tests.ts` 与 `exec_tests.ts`，测完已删）

| 刀 | 撤回内容 | `jrt_tests` | `exec_tests` | 结论 |
| :-: | :-- | :-- | :-- | :-: |
| MA | `eq` 两侧 `unwrapArenaGuard` 撤回为 `this.val` | 红：`TypeConfusion: jrt：跨族比较 guard == str @t` | 红：`str_ops 须正常运行通过，实得 illtyped: jrt：跨族比较 guard == str` | 锁住 |
| MB | `unwrapArenaGuard` 中 `if (!v.res.live) throw UAF` 改为 `if (false)` | **绿（exit 0）** | **绿（exit 0）** | **漏测** |
| MC | `dictCode` 撤回 `r.ctor !== "arena"` | 绿 | 红：`形态 arena S：发射侧运行应 pass，实际 unrunnable: 泛型函数 probe 的第 1 个泛型实参无法发射字典` | 锁住 |
| MD | `emitAssert` 变体分支 `pv.owner !== null` 改 `false`（退回只比类型名） | 绿 | 红：`断言 #3（case.jni:24）期望 fail，实得 pass` | 锁住 |
| ME | `valueStorage` 撤回 `isArenaPtr → trivial` | 红：`ArenaPtrV 值字典须为 trivialCopy` | 绿 | 锁住 |
| MF | FC-8 多余路径段 `if (extraSegs)` 改 `false` | 绿 | 红：`断言 #16（case.jni:37）期望 fail，实得 pass` | 锁住 |

**MB 分析：** #108 第 4 段先 `dropCell(aCell)` 让 arena 进入 pending，再退出作用域；守卫释放时 arena 随之真正释放，`rt.eq(gStr, …)` 的 UAF 是由**底层块已释放**那道校验抛出的，`!v.res.live` 这道新防线没有被单独覆盖。留出探针 `H06`（arena 保持存活、只释放守卫）实测：有这道防线时 `rt.eq` 报 `Violation UAF [UAF] Arena 读/写守卫（分配于 t）已释放`；撤回后**静默返回 `true`**（读已释放守卫成功）。这道防线是本单新增的失败关闭路径（第 0 步核对答复 1 明确要求“不得放宽”），实施日志 FC-2 行写“#108：已析构守卫调 `rt.eq` 抛 `Violation("UAF")`”作为它的验证，与实测不符。

## 4. 五维留出探针

探针入库：[`docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/)，`bash run.sh [<根目录>]` 一键复跑。全部正例都过 `check`（`run` 先跑 `check`）。

| 编号 | 维度 | 内容 | 待验 `3b80b5bd` | 基线 `395aa38a` |
| :-: | :-- | :-- | :-- | :-- |
| H01 | 1 本地 / 5 配对 | 配对 `.jni`/`.jn`：`arena Node` 读出字段比较、`arena str` 读出值传给 `gen_eq<T: Eq>` 泛型判等（等 / 不等）、`.jn` `impl Holder` 方法内判等、`while` 条件里 `!=`、`arena []i64` 读出切片下标与 `len`、`>` / `>=` / `<=`、大小写不同的反例；`h01_scalar() => 255` 与 `=> 254` | `:12 pass`、`:13 fail`（计算值可区分对错） | `illtyped: 跨族比较 guard == str` |
| H02 | 2 成员导入 / 3 模块限定 / 4 同名异源 | 包内 `sub` 模块：`import sub.{SubErr}` 后 `=> err(SubErr.Oops / .Other / SubErr)`；`type SE = sub.SubErr` 后 `=> err(SE.Code / SE.Oops)`；`=> err(sub.SubErr.Code)`；`ok` 时 `=> err(...)`；**同名异类型**：`sub.Invalid { Invalid, Borrowed }` 与内建 `ArenaError.Invalid / .Borrowed` 交叉断言；`Vec<arena sub.Node>` 嵌套 `Vec<Vec<arena sub.Node>>`、`Vec<arena str?>` | 17 项全部符合预期（10 pass / 7 fail，fail 正好是 `:13 :16 :18 :21 :23 :25 :27` 七条反例） | 5 项错：`:13`（`SubErr.Other` 假阳性）、`:25`（`ci(3)` 抛 `sub.Invalid.Invalid` 却 `=> err(ArenaError.Invalid)` 假阳性）、`:15`（别名 `SE.Code`）与 `:22`（内建 `ArenaError.Borrowed`）假阴性、`:28` `unrunnable` |
| H03 | 1 本地（字典消费方） | `Vec<arena Node>.clone()` 后遍历、`SlotBuf<arena Node>` `put/take`、泛型函数 `pick<T: NonView + Clone>(Vec<T>, usize)` 以 `arena Node` 实例化；`arena str` 复制后 `.eq` | 2/2 pass（`=> 111`，零泄漏） | `:9 unrunnable: 泛型构造注解实参无法发射字典` |
| H06 | `jrt` 防御（FC-2） | 直接驱动 `Runtime`：arena 存活、守卫退出作用域后 `rt.eq(guard, "item")` | `Violation UAF`；撤回 `!v.res.live` 后返回 `true`（见 §3 MB） | 基线 `eq` 不解包，报 `jrt：跨族比较 guard == str`（实测） |
| H07 | 入口边界（范围外） | `mv.jni` + `mv.jn`（`.jn` 里对同一 `String` 两次 `own`） | `check mv.jn` 报 `E0201`；`check mv.jni` 零诊断；`run mv.jni` 执行并报 `violation [READ_MOVED]` | 同左（基线既有，登记 `D324`） |

## 5. 五项强制核查

1. **实测核对：** 门禁数字与事实块一致；撤回变异 M1/M3/M4（本报告 MA/MC/MD 同位）独立复现变红。**不符一处**：FC-2 所称 #108 锁住 `!v.res.live`，实测未锁（§3 MB）。
2. **修法性质：** 四项均为根本（§2），与实施方自报一致。
3. **台账只追加：** `D321`～`D323` 总览行只改短状态与排单列，详情卡片只在状态轨迹末尾追加；`G-47` 新增一行；无删除。本轮结论为退回，不追加“已验收”。
4. **健全性：** 本单范围内健全性缺陷 0（fuzz 0/0、`E23`/`E24` 0/0、留出探针无本单引入缺陷）；MB 是防线未锁测，不是现存缺陷。H07 为基线既有、根因独立的范围外缺陷，已登 `D324`，不计入 `soundness_defects`。
5. **运行期夹具前置校验：** #124～#126 都有 `checkFile(...).totalDiags === 0` 前置。但 #126 跨模块段只检了 `main.jni`，受 `D324` 影响，这一检查实际没覆盖 `main.jn` / `sub.jn` 的实现体（当前实现体本身合法，结论不变），一并列入返工。

## 6. 退回返工清单

1. **补锁 FC-2（必改）：** 在 `jrt_tests.ts` #108（或新增一条）构造“arena 保持存活、只让守卫退出作用域”的场景（可参照 `H06`），断言 `rt.eq(<已释放守卫>, "item")` 抛 `Violation("UAF")`、消息含“读/写守卫”；单对象守卫（`view === null`）补一条同类断言。实测撤回 `unwrapArenaGuard` 里的 `!v.res.live` 分支后该用例必须变红，并在任务日志撤回变异表补记这一刀。
2. **夹具前置校验补齐（必改，小）：** `exec_tests.ts` `D323` 跨模块段除 `checkFile(mainJni)` 外再加 `checkFile(mainJn)`（`.jn` 入口按 `D271` 会同时检查配对 `.jni` 测试区），保证前置校验真正覆盖实现体。
3. **任务日志：** 更正 FC-2 行的验证覆盖描述，按提交态实测重报 `E18` / `E20` 数字。

## 需留意事项（告知）

1. **新登台账 [`D324`](../ledger/compiler.md#d324)（🔴 Major，基线既有，范围外）：** 以 `.jni` 为入口的 `check` / `run` 不检查配对 `.jn` 的函数体（`D271` 的反方向），`.jn` 里的所有权 / 类型错误零诊断通过后直通 `jrt`；merge-base `395aa38a` 实测同样存在，与 `D321`～`D323` 根因独立，不计入本单 `soundness_defects`，待排期。依赖 `checkFile(<x>.jni)` 做前置校验的既有夹具可能有同样的覆盖缺口。
2. `D323` 修复同时根治了基线上用户错误类型 `=> err(E.OtherVariant)` 的**假阳性**（基线 H02 `:13` 误 pass），这类历史断言在新口径下可能由 pass 变 fail，属纠正。
3. `G-47`（`err(...)` 操作数静态校验规则未定）仍开放，多余路径段目前只在运行期判 `fail`。

## 流程摩擦

无
