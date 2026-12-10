# P-35 落地计划：重排 Wave 1 `S2.3`（废除 Arena 品牌后）

- **日期：** 2026-11-24
- **起草：** claude-acceptance
- **状态：** 2026-11-24 用户确认第 5 节三项：拆成两单、终止旧 1b、`D236` 提前。已执行：
  - 旧 1b 已 `abort --cleanup`，远端分支已删除；
  - 保留的文档已拷入 `develop`；
  - `batch.json` / `plan.md` 已改，`validate` 通过；
  - 两张交接单已起草，待用户确认：[`T-20261124-s2-3-1b-brandless-cleanup`](../../handoff/T-20261124-s2-3-1b-brandless-cleanup.md)、[`T-20261124-s2-3-1d-safe-direct-access`](../../handoff/T-20261124-s2-3-1d-safe-direct-access.md)。
- **依据：**
  - [P-35](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)：附录 B 拍板结论（Q1～Q14）、§6 落地触点、§7 实施拆分；
  - [S2 收官计划](./s2_closure_execution_plan.md) §4；
  - 批次 [`B-20261122-s2-wave1`](../../orchestrator/batches/B-20261122-s2-wave1/plan.md)。

## 1. 现场

| 项 | 状态 |
| :--- | :--- |
| P-35 | 已拍板，`P35-v2` 已合入 `develop`（`ef45cee5`） |
| `D243`～`D245` | 已补登到 `develop` 台账（`3e6d5cd6`）。拍板后的去向：`D243` 随 P-35 第 1 步修复；`D244` 与 `D245` ① 随品牌废除不复存在；`D245` ②③ 另行排单 |
| 编排器 | 后台进程已停 |
| 旧 1b 单 `T-20261123-s2-3-1b-arena-brand-rules` | 停在 `BLOCKED_HUMAN`，决策单 Q2 未拍。工作分支 `orch/T-20261123-s2-3-1b-arena-brand-rules`（`592f3ddb`）只有文档改动：第 0 步设计卡、决策单、缺口报告。原定的“放开品牌、kill 点溯源”已被 P-35 取消，这一单不能续跑 |
| 第 4 单 `D236` | 依赖旧 1b，在排队 |
| `S2.3-1c`（P-34） | 已取消 |

**旧 1b 分支不能整条合入 `develop`。** 编排器发现分支已并入，会把旧 1b 判为 `MERGED`，接着自动拉起下一单。它的第 0 步任务日志里有现成的触点扫描，新单第 0 步可以直接读，不需要合入。

## 2. 工作量

在 `develop` @ `3e6d5cd6` 上统计：

- **编译器：** 38 个源文件提到品牌，约 200 处。集中在：
  - `frontend/`（`lexer`、`rd_parser`、`surface_ast`、打印、蓝图签名）；
  - `verify/decl_check/`（`compat`、`check`、`synth`、`call_sig`）；
  - `verify/predicates.ts`、`verify/arena/arena_typing.ts`、`sema/type_id.ts`。
- **规范：** next/04 全卷 932 行，提到品牌 201 处；另有 next/00、next/01、next/08、next/10、core/00、core/03 等 13 个卷和 `arena.jni` 提到品牌。
- **语料：** 待退役的 6 个品牌码共 12 个文件；`E0322`、`E0329`、`W0204` 共 15 个文件要改期望；`compiler/tests` 下另有 32 个文件写了品牌。
- **`@safe` 直访门控：** 涉及 `safe_attr.ts`、`verify/arena/`、`ownership_checker.ts` 等 8 个文件；同时要改 next/04 §4.1～§4.3、§4.7、§9.2 的语义，以及 next/09、core/02、core/04 和三个内建文件。

规模对照：1a 只放开无品牌门禁就用了约 3 小时，其中编码 1 小时 17 分。P-35 第 1 步的量明显更大，所以沿用 1a / 1b 的切法，按“删品牌”和“加 `@safe` 直访”这两条线拆成两单。

## 3. 推荐的拆单

| 新单 | 内容 | 依赖 | 完成后的行为 |
| :--- | :--- | :--- | :--- |
| **`S2.3-1b` 无品牌清理**（新任务 ID，取代旧 1b） | 见下方 | 1a | 一切品牌写法报 `E0105`；无品牌直访仍按临时措施 `T13` 报 `E0329`；`W0204` 暂留 |
| **`S2.3-1d` `@safe` 直访门控与局部溯源**（编号避开已取消的 1c） | 见下方 | 新 1b | `@safe` 下直访零诊断；运行期行为由 `S2.3-2` 实现，正例 `exec: skip` |
| **`S2.3-2` `jrt` 运行时**（交接单待起草，范围扩大） | 见下方 | 1d | P-35 的运行期语义全部可执行 |
| **`S2.3-3` 矩阵 / Fuzz / 语料收口**（原计划） | 见下方 | `S2.3-2` | — |

**`S2.3-1b` 无品牌清理：**

- 删除词法 `Brand`、`ArenaArgs` 及 `TypeArg` 的品牌分支；
- 词法层遇到 `'a` 时报 `E0105`，附迁移提示；
- 删除 `narrow_to`、`ArenaError.BrandMismatch` 与 `ContainsBrand`；
- 退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`，归档语料；
- 删除规范卷中的品牌条款：next/00、next/01、next/04 §4.4～§4.6 及各处品牌支、core/00、core/03 等；
- 修复 `D243`；关闭 `G-34`、`D244`；
- 跑 `grammar-sync`、`diag-sync`、`builtin-sync`。

**`S2.3-1d` `@safe` 直访门控与局部溯源：**

- **`@safe` 与运行期规范：**
  - `@safe` 放行 `E0329`，并计入 `W0307` 的判定；改 next/09 与 P-07 §3.4 的注记；
  - 规范层写入运行期语义：`ARENA_STALE_ACCESS` 恢复登记，`FaultCode` 增 `ArenaStaleAccess`，`ArenaError` 增 `Borrowed`。
- **R3 的静态部分：**
  - 接收者穿透（Q8）与同名解析（Q13）；
  - `E0216` 的边界；
  - next/04 §4.2 第 ① 类窄化禁令改码为 `E0345`；
  - `get()` 借用与复制位置的分类（Q12、Q14），供 `E0202` / `E0328` 溯源使用。
- **R4：**
  - 退役 `W0204`；
  - 局部域产物溯源，实现 `E0322`；
  - 保留 `E0202`。
- **修复与清理：**
  - 修复 `D246`；
  - 退役 `T13`；
  - 落实 P-35 附录 B“交给实施单”的第 1～3 条。
- **规范卷：** 改写 next/04 §3.1、§4.1～§4.3、§4.7、§9.2、core/02、core/04，跑 `diag-sync`、`attr-sync`、`builtin-sync`。

**`S2.3-2` `jrt` 运行时（范围扩大）：**

- **原计划部分：** `BumpArena`、`ArenaTable`、`KR`、`active_muts`、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`。
- **P-35 新增：**
  - `active_reads` / `active_slice_reads` 侧表；
  - 默认轨冲突返回 `ArenaError.Borrowed`，`@safe` 直访冲突触发故障；
  - `ARENA_STALE_ACCESS` 及其诊断事件；
  - P-35 §5 全部 `jrt` 正反例与 T1～T7、T12、T12b；
  - 开关优化差分测试，覆盖 `cx01`、`cx02`、`cx03` 与 `D244` 的泛型 `replace`。
- **需要结构设计卡。**

**`S2.3-3` 矩阵 / Fuzz / 语料收口：** 原计划，码表去掉已退役的 `E0321`、`E0330`。

**备选：** 1b 与 1d 合成一单，第 0 步做规模评估，超量就用 `NEED_HUMAN` 再拆。坏处是第 0 步之后多一次停顿，旧 1b 就是这样停下来的。

## 4. 编排操作（第 5 节确认后执行）

1. **撤销旧 1b：**

   ```bash
   node tools/orchestrator.ts abort T-20261123-s2-3-1b-arena-brand-rules --reason "P-35 拍板废除品牌，改由新 1b、1d 取代"
   ```

   不加 `--cleanup`，保留工作分支和工作树，供新单第 0 步读取第 0 步设计卡。新单验收合入后再清理。
2. **改 `batch.json` 与 `plan.md`：**
   - 新增新 1b、1d 两单，`step0_required: true`；超时沿用 1a 的 `5400` / `3600`；
   - `D236` 的 `depends_on` 见第 5 节第 3 项；
   - 改完跑 `node tools/orchestrator.ts validate B-20261122-s2-wave1`。
3. **起草两张交接单，交你确认。** 交接单要写明：
   - 第 0 步先读旧 1b 任务日志的触点扫描；
   - P-35 附录 B 第 1～3 条“交给实施单”的事项落在 1d；
   - 两单的失败关闭清单：1b 期间保留 `T13`。
4. **同步文档：** 改 [S2 收官计划](./s2_closure_execution_plan.md) §4 的 `S2.3-1`、`S2.3-1c`、`S2.3-2`、`S2.3-3` 四行，并更新待办表。
5. **推送并启动：** 新单交接单确认后，你推送 `develop`，再启动 `node tools/orchestrator.ts run B-20261122-s2-wave1`。编排器以 `origin/develop` 为基准，所以必须先推送。

## 5. 待用户确认

1. **拆单：** 按第 3 节拆成新 1b（无品牌清理）和 1d（`@safe` 直访门控），还是合成一单？**推荐拆。**
2. **撤销旧 1b：** 是否同意执行第 4 节第 1 步的 `abort`？按协作规范，编排器的 `abort` 要你明说才能执行。
3. **`D236` 排在哪里：** `D236` 是健全性 Major（临时值作实参时视图来源丢失），与 Arena 无关。批次是串行的，可选：
   - (a) 排在 1d 之后，保持原顺序；
   - (b) 改为只依赖 1a，排到新 1b 之前先做。
   
   **推荐 (b)：** 它不受 P-35 影响，交接单已经写好，先做可以早一点关闭健全性缺口，也不用等两张新交接单。
