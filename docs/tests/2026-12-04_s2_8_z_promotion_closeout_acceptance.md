# `S2.8-Z` 汇合收官独立验收报告（`T-20261202-s2-8-z-promotion-closeout`）—— 阶段 2 / Wave 3 升格复验

- **验收线**：`claude-acceptance`（`opus-high`），2026-12-04
- **验收对象**：`orch/T-20261202-s2-8-z-promotion-closeout` 提交 `16720e84`（实现 `2923fbd9`，日志/汇总 `d7fe0801`，其后两笔为编排器 `plan.md` 同步）；验收 worktree 起点 `756feaca`（主控登记 fuzz 种子，与 `16720e84` 只差 `docs/orchestrator/` 种子表）
- **对照基准**：merge-base `87f14ba1`（只读导出副本 `/tmp/jenny_orch_export_2vFIRr`）
- **交接单**：[`T-20261202-s2-8-z-promotion-closeout.md`](../handoff/T-20261202-s2-8-z-promotion-closeout.md)；任务日志：[`T-20261202-s2-8-z-promotion-closeout.md`](../log/tasks/T-20261202-s2-8-z-promotion-closeout.md)
- **留出探针**：[`2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/)（`bash run.sh <仓库根>`）
- **结论**：**已验收**（`PASS_WITH_NOTES`）。`next/08` 19 项状态翻转无遗漏、无误翻，三卷 `next/07`、`next/05`、`next/04` 五条升格硬判据复核满足，**正式签发阶段 2（Wave 3 / `S2.8`）三卷升格“现行”准出结论**。验收中另检出 1 条**基线既有、范围外**的 🔴 健全性缺陷（新登记 `D381`，属 `gc` 域 `next/03`）与 1 条现行卷措辞残留（新登记 `G-55`），均不计入本单，详见 §5、§8。

---

## 1. 门禁实测（主控在导出副本上实测，直接采用事实块）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **46/46 通过**（42 项复用 `PREFLIGHT` 在 `01dfaa10` 上的实测，复用判据为其后改动全在回归不读路径；`E16x` 本次实跑：3115 条 × 6 遍差异 0，277.2 秒） |
| 关键分项 | `E2` 144 码 / 28 别名 / 27 panic 名一致；`E11` **24 项全部通过**；`E15` 178 条（D1 20、D2 0、D3 13、D3f 26、D4 69、D5 50）；`E16` 3115 条 run 3093/3093、gap 18、known 4；`E23` / `E24` 健全性缺陷 0/0、审计缺陷 0；`E34` capability 跳过 0；`E42` `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)` |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `78 / 28 / 9 / 264 / 128 / 45 / 11`（本单 `compiler/` 改动只有 `registry.gen.ts` 14 行 `status` 字符串与 `tests/diagnostics/run_tests.ts` 断言，无补丁计数来源） |
| `impact_scan` | 可比文件 8079 个，预测清单（全空）之外的变化 **0 处** |
| 新种子 `fuzz` | 种子 `1038332003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径，复用 `PREFLIGHT` 同提交判定） |
| `probes_script` | 无 |

验收线补充实测（验收 worktree，提交态 `756feaca`）：`cd compiler && node tools/formal_diff.ts` 摘要行 `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`，与 `E42` 一致；`E11` 单跑输出“24 项全部通过”。

## 2. 五条升格硬判据与 Wave 3 出口独立复核

| 判据 / 前置 | 独立复核方法 | 结论 |
| :--- | :--- | :-: |
| `compiler.md` 开放 🔴 Major = 0（验收开始时） | 解析总览表：优先级列含 `Major` 且状态列不含“已验收”的行数为 **0** | ✅ |
| 在用 `Txx` = 0 | 临时措施表 `T12`/`T14`～`T19` 状态列末尾均为“已验收（退役 / 转正退役）”；`compiler/src`、`compiler/runtime`、`compiler/tools` 中 `TEMP(T` 0 命中 | ✅ |
| `formal_lags` = 0 | `formal_diff.ts` 实跑 `formal_lags=0`；`formal_diff.gaps.json` 16 条全为 `compiler_lags`（`D126` ② `shared`/`raw` 行与 `D95`） | ✅ |
| `G-36` / `G-46` / `G-49`～`G-52` 闭环 | `spec_gap_ledger.md` 各行末尾均有“已验收（根本，报告 …）” | ✅ |
| `G-05` | 目标四卷子项已验收（`2026-12-02_s2_8_3_…`、`2026-12-03_s2_8_4_…`），四卷之外旧卷余项按 `S2.8-4` 报告整条留后续专题；与任务日志告知项 1 一致 | ✅（四卷范围） |
| `D335` / `D337` / `D338` / `D339` / `D342`（`Q9 = B`） | `compiler.md` 无开放 🔴 行；前置合入提交由实施日志 §0.1 列出并与 `git log` 一致 | ✅ |
| 判据 2「全码正反例 run」 | 三卷归属码全部在 `E16` run 3093/3093 中通过，gap 18 条不含三卷码（`E16` 覆盖率锁 128/128）；本报告 §3 四域交叉探针再覆盖 14 码中的 13 码（`E0325` 由 `E16` 语料承担）与 5 个故障名中的 3 个（`HANDLE_POOL_DESTROYING` 发生在域销毁路径、`BORROW_COUNT_OVERFLOW` 需读者计数达上限，不宜在用户程序里构造，由既有 `jrt_tests.ts`（分别 3 处、9 处断言）与 `exec_tests.ts` 承担） | ✅ |
| 判据 4「示例即规范」 | `E15` 目标四卷 `ZERO_DEBT_VOLUMES` 五维全 0（`spec_audit` 退出 0） | ✅ |
| 判据 5「独立验收线复验落盘」 | 即本报告 | ✅ |

### 2.1 `next/08` 翻转表逐码核对

- **翻为“现行”的 14 码**：`E0227`、`E0326`、`W0201`（`next/05` 独有）；`E0322`、`E0323`、`E0324`、`E0325`、`E0327`、`E0328`、`E0329`、`E0331`、`W0306`（`next/04` 独有）；`E0335`、`W0308`（跨卷共享）。与交接单 `Q7 = A` 清单逐项一致，`registry.gen.ts` 恰 14 行 `status` 翻转（`diag-sync` 生成，`E2` 零漂移）。
- **翻为“现行”的 5 个故障名**：`HANDLE_POOL_DESTROYING`、`HANDLE_DESTROY_WITH_LIVE_GUARD`、`ARENA_STALE_ACCESS`（验收报告 §4.2 补入项已落实）、`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`。
- **无遗漏**：翻转后 `next/08` 仍为 `vnext` 的 17 码定义处只涉及 `next/03`、`next/02`、`core/02 §3.4`（`E0222` 随 `async fn`），无一引用 `next/04`/`05`/`07`；仍为 `vnext` 的 3 个故障名为 `FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS`、`GC_CYCLE_LEAK_DETECTED`（定义处 `core/04 §7.6`/`next/02`/`next/03`）。
- **无误翻**：`E0208`/`E0213`/`E0215`/`E0353`/`E0520`/`E0713`/`E0714` 等纯 `next/03`/`02` 码维持 `vnext`。
- **共享项补注**：`E0335`、`RUNTIME_BORROW_VIOLATION` 写“`next/03`/`next/02` 侧子分支随对应卷状态”，`W0308`、`BORROW_COUNT_OVERFLOW` 写“`next/03` 侧”，符合第 0 步核对补充第 4 条（`RUNTIME_BORROW_VIOLATION` 未漏 `E0714` 的 `next/02` 侧）。
- **三卷不再需要 `--allow-vnext`**：`E0227-N1`（语料头仍带 `// vnext: true`）不加 `--allow-vnext` 直接 `check`，照常报 `E0227`，无 `E0109` 门禁拦截；本报告全部探针均不带 `--allow-vnext` 运行。

## 3. 四域交叉五维留出探针（Stage 2 升格终验）

全部探针在验收 worktree（`756feaca`）与 merge-base 基线副本各跑一遍，**输出逐行一致**（本单不改检查器逻辑，符合预期）；正例均断言可区分的组合值，且抽查把 `X01`、`X05` 的期望值改 1 后均判 `fail`，断言有区分力。`run.sh` 总计 **42 项 OK、0 MISMATCH、4 项 DEFECT-OPEN（`D381` 复现锁）**，退出码 0。

| 编号 | 维度 | 覆盖构造 | 期望 | 实测 |
| :-- | :-- | :-- | :-- | :-: |
| `X01` | 1 本地 | `new stack` 产出 `mut []T` + `split_at_mut`；`BumpArena` `arena(mut) []T.get_mut()` 写后 `@safe` 只读窄化；`handle(own)` → `.weak()` → `borrow`；`rcheck` 读 guard；`gc` 链 | 零诊断，`test` pass（组合值 33131785，各分量按位权可区分） | ✅ |
| `X02` | 2 成员导入 + 别名 | `import case.a.{S, sum_mut, mk, peek, Pt}`；`type AS = arena(mut) []i64`、`type HO = handle(own) S`、`type P2 = Pt`；导入函数同收 `new stack` 切片与 arena 独占切片 | 零诊断，pass | ✅ |
| `X03` | 3 模块限定 | `arena(mut) []a.Pt`、`mut []a.Pt`、`new handle a.S`、`a.sum_mut`、`a.peek`、`rcheck` 遍历 `Vec<a.S>` 取 `borrow a.S` | 零诊断，pass | ✅ |
| `X04` | 4 同名遮蔽（成对同构） | 局部名 `stack`、`BumpArena_`、`get_mut_s`、`S_` 与类型 / 自由函数 `get_mut` 同名 vs 改名版 | 两版零诊断、结果同为 5 | ✅ |
| `X05` | 5 `.jni`/`.jn` 配对 | 蓝图 `impl Acc` 四方法：方法内 `new stack` + 栈闭包 `fn[s]` 写；`arena(mut) []T` 形参 `get_mut` + `split_at_mut`；`own handle(own) S` + `borrow(mut)` 写；`rcheck` + `for` | 零诊断，pass | ✅ |
| `N01` | 1 | `handle` `borrow` guard 存入 `gc` 对象字段 | `E0335` | ✅ |
| `N02`/`N03` | 1 | 含 `handle(own)` / `gc` 字段结构体作 arena 对象 / 切片元素 | `E0327` | ✅ |
| `N04` | 1 | 返回溯源于局部 `BumpArena` 的 `arena(mut) []T` | `E0322` | ✅ |
| `N05` | 1 | 无 `@safe` 下标直访 `arena(mut) []T` | `E0329` | ✅ |
| `N06`/`N07` | 1 | `rcheck` 内 `borrow(mut)`；guard 经 `own` 存入围栏外 `Vec` | `E0326` / `E0227` | ✅ |
| `N10` | 1 | `arena(mut) str`；只读 `arena str` 当可写版用 | `E0323,E0324` | ✅ |
| `N11` | 1 | `arena(mut) []T` 窄化为只读后 `get_mut` | `E0324,W0306` | ✅ |
| `N12`/`N13`/`N14`/`N15` | 1 | arena 派生视图 `return`；`arena? T`；弱柄 guard `return`；`gc ↔ handle(own)` 跨界强环（cyclic 档） | `E0328` / `E0331` / `W0201` / `W0308` | ✅ |
| `N20` | 2 | 导入的 `Hs`（含 `handle(own)`）经别名进 `arena(mut)`；别名 `arena? S` | `E0327,E0331` | ✅ |
| `N21` | 3 | `arena(mut) []a.Hs`；无 `@safe` 读 `arena(mut) a.Pt` 字段 | `E0327,E0329` | ✅ |
| `N22` | 4 | 局部名 `get` / `stack` 绑定 `BumpArena` 后直访与返回，与改名版各报一次 | `E0322,E0329`（各 2 处） | ✅ |
| `N23` | 5 | 蓝图 `impl` 方法返回 arena 视图、guard 经 `own` 交给蓝图自由函数、围栏内 `borrow(mut)` | `E0227,E0326,E0328` | ✅ |
| `R01` | 运行期 | `@safe` 直访已 `drop` 的 arena 对象；只读 `get()` 借出期 `@safe` 直写（同函数 `new stack`）；`gc` 别名 `clear` 撞 `KB` 读登记；弱柄在主柄置空后 `get` / 默认轨 `get()` 失效 | `ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION` ×2、`HandleError.Invalid` → 42、`ArenaError.Invalid` → 43 | ✅ |
| `R02` | 运行期 | 纯 `gc` 强环：cyclic 零诊断并回收；`--gc-policy=rc_only` 报 `W0308`，`--strict-gc-cycles` 下域结束 `GC_CYCLE_LEAK_DETECTED` | 同左 | ✅ |
| `R03` | 运行期 | 弱柄 guard 经 `@safe` 逃出后主柄置空：默认 `pass`（轻微事件 1 条，`Deferred`），`--strict-handles` 报 `HANDLE_DESTROY_WITH_LIVE_GUARD` | 同左 | ✅ |
| `B01` | 绕检 | `new stack` 切片 / arena 独占切片 `split_at_mut` 子视图存活期写父切片：静态 `E0202`，`--unchecked` 下 `jrt` 报 `EXCLUSIVE_VIOLATION` | 同左 | ✅ |
| `D381` | 缺陷复现锁 | `new gc Box { s: <视图> }`（`Vec` 切片 drop、循环内 `new stack` 回拨、`Vec` 重分配三例） | 规范 `E0203`；实测零诊断 + 三例 `[STALE_REF]` | ❌（基线既有，见 §5） |

运行期对抗夹具前置校验（SOP §5 第 5 条）：`run.sh` 对每个 `run:` 正例先比对 `// expect:` 静态结果；`R01`～`R03` 均先断言零诊断（或指定选项下仅 `W0308`）再跑运行期；`B01` 与 `D381` 是有意绕检 / 缺陷复现，分别在 `byp:` / `defect:` 头注明理由。

## 4. 撤回变异（导出临时副本 `/tmp/s28z_mut`，测后删除）

| 刀 | 变异（每次只动一处，`next/08`） | `E2` `diag-check` | `E11` `diagnostics/run_tests.ts` | 判定 |
| :-: | :-- | :-: | :-- | :-: |
| M1 | 跨卷共享码 `E0335` 改回 `vnext`，不跑 `diag-sync` | 退出 1（生成物漂移） | 退出 1（`AssertionError: E0335`） | ✅ 双红 |
| M2 | 跨卷共享故障 `BORROW_COUNT_OVERFLOW` 改回 `vnext` | 退出 0（生成物不含故障状态列，符合预期） | 退出 1（`AssertionError: BORROW_COUNT_OVERFLOW`） | ✅ |
| M3 | 纯 `next/03` 码 `E0208` 误翻“现行”并跑 `diag-sync`（生成物一致） | 退出 0 | 退出 1（`AssertionError: E0208`，未升格对照组锁） | ✅ |
| M4 | 纯 `next/03` 故障 `DOMAIN_SEALED_ACCESS` 误翻“现行” | 退出 0 | 退出 1（`AssertionError: DOMAIN_SEALED_ACCESS`） | ✅ |
| M5 | `docs/design/specs/README.md` §2 三行与 `next/04` 卷首成熟度改回“候选” | 退出 0 | —（`spec_audit` 0、`docs_audit` 0、`--catalog` 0） | ⚠️ 无门禁锁（覆盖面提醒，见 §7） |

M1～M4 覆盖了实施方双刀（`E0329`、`ARENA_STALE_ACCESS`）之外的共享码、共享故障名与两类“误翻未升格码”方向，全部精准变红；变异后复原核对 `E2`/`E11` 恢复退出 0。

## 5. 范围外新发现（基线既有，已登记，不计入本单）

### 5.1 🔴 `D381`：`new gc` 构造 / 局部 `gc` 标注内层为视图结构体漏报 `E0203`（运行期 `[STALE_REF]`）

- **现象**：`next/00 §1.7.1` 矩阵 `gc` 行 × 视图列为 ❌ `E0203`（含视图字段的记录本身是视图，`core/03`）。签名位 `gc Box` / `gc []i64` 与 `new heap Box { … }` 都正确报 `E0203`，但 `new gc Box { s: v.as_slice() }` 与函数体内 `val b: gc Box`、`var k: gc? Box` 标注零诊断；三种场景（`Vec` 源 `drop`、循环迭代级 `new stack` 回拨、`Vec` `clear` 后重分配）运行期均报 `[STALE_REF]`。
- **基线对照**：merge-base `87f14ba1` 导出副本 1:1 复现（检查零诊断、三例 `STALE_REF`），与本单根因独立（本单不改检查器逻辑）。
- **范围判断**：缺口在 `gc` 构造器检查入口（`next/03` 维持候选，`E0203` 为 `core/03` 现行码），不属 `next/07`/`05`/`04` 归属码，也不改变三卷判据结论；`new stack` 切片只是被泄出的视图来源之一（`Vec` 切片同样可泄出）。`formal_diff.gaps.json` 未登记该格（形式化矩阵只覆盖签名类型位），`D126` ② 现存描述也只列 `shared`/`raw` 行，故新开条目。
- **处置**：`ledger_seq.ts` 领号 **`D381`**（🔴 Major，开放），登记于 [`compiler.md`](../ledger/compiler.md#d381)，复现锁 `defect/D381_gc_view_struct.jn`。**提醒**：本条登记后 `compiler.md` 又有 1 条开放 🔴 Major，Wave 3 出口文书与 `MEMORY.md` §1 “全仓开放 🔴 Major 归零”的表述在合入后需按此更正，并建议在 `M0.2.3` C99 后端开工前清零。

### 5.2 `G-55`：`next/07 §2` 第 4 条措辞残留

- 第 4 条仍写“结果 `[]T` 定长，需要变长用堆上 `Vec` 或 arena 内 `Vec`（next/04 §8.2）”，而同卷第 1、2、5、6 条已按 `P-38` Q1 写结果 `mut []T`，`next/04 §8.2` 冻结 `Vec` 已于 2026-11-22 废止。规则含义以同卷第 2、5 条为准，编译器不受影响；`spec_audit` 五维不覆盖此类交叉引用陈旧。基线既有。
- 处置：领号 **`G-55`** 登记于 [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md)，建议随 `T-20261202-spec-archive-v02` / `Spec-Clean` 净版重排改正。

## 6. 修法性质独立判定

| 改动 | 判定 | 依据 |
| :-- | :-- | :-- |
| `next/08` 14 码 + 5 故障名状态翻转与共享项补注 | **根本** | 唯一真值源在 `next/08`，`registry.gen.ts` 由 `diag-sync` 生成（`E2` 零漂移，M1 证明手改即红），无平行表 |
| `tests/diagnostics/run_tests.ts` `landing` 表补齐 + 新增 `reg.panics` 状态锁 | **根本（测试锁）** | 正向 14 码 + 5 故障名、反向 7 码 + 3 故障名双向锁死；M1～M4 四个方向均精准变红；未改 `registry_sync.ts` schema（符合核对补充第 3 条） |
| 三卷卷首、`specs/README.md` §2、计划三卷与 `MEMORY.md` §1/§3.3 | 文书同步 | 实施方处处写“🔎 自检通过，待独立验收”，无越权自写“已验收”（铁律 6）；`MEMORY.md` 37.2 KB / §1 4.3 KB 由主控 `docs_audit` 路径复核 |
| `regression_catalog.md` §1 `E2`/`E11` | 文书同步 | 与 `E11` 实测 24 项一致 |

本单无新增 `TEMP(`、无补丁、无临时措施。

## 7. 需留意事项（告知）

1. **新登记 🔴 `D381`（基线既有、范围外）**：`new gc` 构造与局部 `gc` 标注内层为视图结构体漏报 `E0203`，运行期可读悬垂视图（`STALE_REF`）；归属 `gc` 域，不影响三卷升格结论，但合入后“全仓开放 🔴 Major = 0”不再成立，Wave 3 出口文书与 `MEMORY.md` §1 需据此更正，建议排在 `M0.2.3` C99 后端开工前。
2. **新登记 `G-55`**：`next/07 §2` 第 4 条措辞残留（`[]T`、arena 内 `Vec` → 已废止的 `next/04 §8.2`），建议随 `v0.2` 净版重排一并修订。
3. **计划状态行留给波次出口**：交接单要求验收线把 `s2_closure_execution_plan.md` §6.1 与 `s2_8_promotion_plan.md` 状态更新为“✅ 已验收”，但 `docs/plan/` 不在验收线可写范围，本报告即为正式准出依据，两处状态行请在合入后的 Wave 3 出口核对（或主控收口提交）时改为“✅ 已验收（报告 2026-12-04_s2_8_z_promotion_closeout_acceptance.md）”；`MEMORY.md` §1 “🔎 自检通过，待独立验收”同步更新。
4. **门禁覆盖面提醒**：卷首“成熟度”与 `specs/README.md` §2 状态栏回退为“候选”不会让任何门禁变红（M5）；它们是纯文档标签，编译器不消费。若希望锁死，可让 `spec_audit` 或 `docs_audit` 核对“`next/08` 码状态为现行 ⇒ 其归属卷 §2 状态为现行”的一致性（留后续工具单，不阻塞本单）。
5. **`next/10` Arena 族条目仍标 `vnext`**（实施方告知项 4）：本单按范围护栏未改，确认仍需另开后续单处理 `@builtin` stage 与 `builtin-sync`。
6. **交接单点名的台账条目**（`G-05`、`G-36`、`G-46`、`G-49`～`G-52`、`D335`/`D337`/`D338`/`D339`/`D342`）在本单只做核验、非本单修复，均已由各自报告写过“已验收”，本次不重复追加状态轨迹；本单无落地提案，不改提案状态行。
7. **语料头 `// vnext: true` 的历史遗留**：三卷码的大量 `spec_corpus` 用例仍带 `// vnext: true`（即以 `--allow-vnext` 运行）；升格后这些特性已无 `E0109` 门禁（实测不加该选项照常检查），标记无害但已名不副实，可在净版重排或语料整理时清理。

## 8. 流程摩擦

1. **交接单“验收线核查要点”第 3 条与验收线可写范围冲突**：交接单要求验收通过时由验收线把 `s2_closure_execution_plan.md` §6 与 `s2_8_promotion_plan.md` 状态更新为“✅ 已验收”，但编排提示词与 `accept_rules.ts` 规定验收线只可写 `docs/tests/**`、本交接单末尾、台账追加与提案状态行，`docs/plan/` 越界会被钩子拒绝；处理：不改 `docs/plan/`，在报告 §7 第 3 条与交接单验收结论写明由波次出口 / 主控收口补改。

## 9. 结论

- **结论：已验收**（`PASS_WITH_NOTES`）。
- **正式签发**：阶段 2 Wave 3 / `S2.8` 升格复验通过，**`next/07`（栈动态分配）、`next/05`（Handle 与运行期借用）、`next/04`（Arena）三卷正式升格为“现行（v0.2 S2.8 升格）”**；`next/03`、`next/02`、`next/06` 维持候选。本单合入即解锁 [`T-20261202-spec-archive-v02`](../handoff/T-20261202-spec-archive-v02.md) 与 `M0.2.3` C99 后端（C99 开工前建议先清 `D381`）。
- 本单健全性缺陷 **0**；范围外基线既有新登记 `D381`（🔴）、`G-55`。
