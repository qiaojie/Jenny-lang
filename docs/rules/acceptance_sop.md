# 验收 SOP

> **何时读**：执行独立验收（G5）、核对第 0 步设计卡 / 影响面预测、编写盲测留出探针与验收报告时（含人工调度与编排器 `STEP0_REVIEW` / `ACCEPTING` 阶段）。
> **状态**：✅ 现行（2026-11-21 定稿，源自 [编排系统设计 v2](../design/tools/agent_orchestrator_design.md) 附录 A.3 第 2 条与历次验收复盘）。
> **关系**：实施流程看 [`implementation_sop.md`](./implementation_sop.md)；协作角色与交接单看 [`agent_collaboration.md`](./agent_collaboration.md)；提交格式看 [`git_commit.md`](./git_commit.md)。

---

## 1. 角色边界与铁律

1. **异构独立，严禁自验（铁律 6）**：实施线只写到 `🔎 自检通过，待独立验收`；只有独立验收线（`claude-acceptance`、`agy-acceptance`）能给出 `已验收` 结论。
2. **源码只读，导出副本复测（铁律 9）**：
   - 验收线**绝不修改** `compiler/`、`library/`、现行规范卷、生成物或台账既有内容；**台账收尾由验收线负责**：结论为“已验收”时，在本单点名的台账条目状态列末尾追加 ` → **已验收（根本/临时措施，报告 <文件名>）**`；验收中发现的、不是本单引入的问题，在台账新增条目并标明来源报告（范围外、经基线实测确认既有且根因独立的问题，登记台账并在报告与回执 `unexpected_notes` 醒目列出即可，不中断本单，见 §5 第 4 条）。编排模式下这些台账改动随验收产出回写到任务分支，与代码一起合入；改写既有内容的台账不回写；**提案与待办收尾同理**：本单落地的提案，结论为“已验收”时在提案卷首最新状态行和提案总表该提案一行末尾追加“已验收（报告 <文件名>）”，只改状态行，不改正文；若 `docs/plan/todo.md` 中存在本单对应的 `- [ ]` 待办行，结论为“已验收”时允许勾选为 `- [x]` 并在原条目末尾追加日期与报告名（或新增 `- [ ]` 后续待办行；严禁删除既有条目、改写原正文、改标题/顶部 `> **最后更新：**` 行或修改 `docs/plan/` 下其他文件）；
   - 一切回归、探针、变异实验均在 **`git archive <待验提交>` 解压的临时只读副本**上执行，测完销毁临时目录，不污染主工作区或实施 worktree；
   - 仅允许在目标分支回写两类常规产出：`docs/tests/<日期>_<短名>_acceptance.md`（及确需入库的回归探针）与 `docs/handoff/<任务 ID>.md` 末尾追加的 `## 验收结论` / `## 复核结论`（另加上述允许范围内的台账追加、提案状态行、`docs/plan/todo.md` 勾选及新建后续交接单，唯一定义见 `tools/orchestrator/accept_rules.ts`）。
3. **只认提交态实测（铁律 7）**：不采信实施方回执或口头叙述中的未核实数字；验收报告中的每一项数字必须是验收副本或主控确定性脚本在目标提交哈希上的实测值。

---

## 2. 事实层与判断层分工（门禁分档与导出副本规范）

按 [编排系统设计 v2](../design/tools/agent_orchestrator_design.md) §1.2 第 2～3 条与 [`implementation_sop.md`](./implementation_sop.md) §5 分档，机械事实优先由确定性脚本产出，验收线聚焦语义判断与对抗盲测：

> **编排模式提示**：在编排器 `ACCEPTING` 阶段，主控先将任务分支与最新基准对齐（无冲突自动 `git merge --no-ff`，有冲突则交由验收线在验收 worktree `orch/<TaskID>-acc` 中以单独一笔 Merge commit 解完全部冲突；pre-commit 钩子对该笔授权合并放行文件白名单，仍拦截禁改路径、密钥、真值源漂移与 `tools` 类型错误，验收报告须单列 `## 合并解冲突清单`）。对齐后再由主控在导出副本上代跑唯一一次全量回归——常规单默认 **`regress --full --fast`**（`E16x` 跑进程内顺序+随机 2 遍与 CLI 壳 16 条代表性抽检），触及敏感入口（唯一触发定义见 [`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts) `E16X_FULL_TRIGGERS`）时自动升档为 **`regress --full`**（`E16x` 跑进程内 5 遍与 CLI 壳 16 条代表性抽检；`IMPLEMENTING` 经 `orchestrator.ts verify` 或 `PREFLIGHT` 全绿的那棵树与待验树之间只差回归不读的中性文档时，`PREFLIGHT` 跳过 47 项回归、`ACCEPTING` 复用分项只补跑对应档位 `E16x`；批次开关 `skip_regress` 见 §2.2）；同时代跑 `--catalog`、`patch_census`、`impact_scan`（`mergeBase` 相等或两基准间仅中性文档改动、且 `headCommit..tip` 全中性且未改本单任务日志 `docs/log/tasks/<id>.md` 时直接复用 `PREFLIGHT` 第 6 项结果 `impactCacheUsable`，否则带双树缓存与 2 核分片实跑）、新种子 `fuzz` 并以事实块注入提示词（多批次并行时，主控在 `VERIFY`、`PREFLIGHT` 与 `ACCEPTING` 重型门禁段通过仓库级排他锁 `.orchestrator/locks/heavy-gate.lock` 自动错峰排队）；**形式化门禁事实（`formal_check` `X1`–`X6`）由主控复用或代跑**：前序通过态实测提交（`verify` 或 `PREFLIGHT` 第 9 项）与目标提交之间的净差异全属中性文档路径（`formalCacheUsable`，含仅带入中性文档的基准合并提交）时直接复用（不重跑 `lake build` / TLC），引入任意非中性文件且触及 `formal/` 触发路径时主控按触点实跑一次，未触及时记“未跑”，验收线不再自行重跑（规则见 [编排设计](../design/tools/agent_orchestrator_design.md) §4.2）。常规验收提交的可写范围仍以 [`accept_rules.ts`](../../tools/orchestrator/accept_rules.ts) 为准，验收通过且主工作区干净处于本地 `develop` 时由编排器自动合入本地 `develop` 并提交 `plan.md` 关闭任务（只合入不推送）。审阅改动可直接 `diff -ru <基线副本> .`，撤回变异请在 `/tmp` 复制临时副本（跳过 `node_modules` 软链并补链 `compiler/node_modules`，可用 `node compiler/tools/spec_corpus.ts --only=<码或ID列表>` 精准加速），测完删除临时目录。

### 2.1 干净导出副本与 `GIT_DIR`

```bash
TMP=$(mktemp -d /tmp/jenny_accept_XXXXXX)
git -C <仓库或worktree> archive <COMMIT> | tar -x -C "$TMP"
ln -s /home/ubuntu/workspace/jenny/compiler/node_modules "$TMP/compiler/node_modules"
```

- **禁止在仓库原位跑会改写追踪文件的探针脚本**：例如 `P-32` 类提案探针 `run_probes.mjs` 会覆写 `results_current.txt`，必须在导出副本 `$TMP` 内执行；若脚本内部需要查询 git 历史而 `$TMP` 无 `.git` 目录，显式传入 `GIT_DIR=/home/ubuntu/workspace/jenny/.git`（同时设 `GIT_WORK_TREE="$TMP"` 或只读修订对象）。

- **直接在 `develop` 上返工的单（2026-12-09 补）**：复核时 `preflight` 以返工父提交为 `--base`；用首轮实现的基点会把中间夹着的他单验收提交当成本单提交核对（`G38` 返工先例）。

### 2.2 两级门禁分档（严禁层层加码浪费算力）

| 阶段 | 必跑命令 | 说明 |
| :--- | :--- | :--- |
| 实施自检（G4 / `PREFLIGHT`） | `preflight.ts` + 全量 `regress.ts` + `regress.ts --catalog` | 不跑 `--full` / `--fast`（除非触及敏感入口触发清单或新增模块级可变状态，见下方说明） |
| **独立验收（G5 / `ACCEPTING`）** | 与最新基准对齐后的导出副本跑唯一一次 **`node tools/regress.ts --full --fast`**（常规单）或 **`node tools/regress.ts --full`**（触及敏感入口自动升档）+ `node tools/regress.ts --catalog` | 常规单 `--full --fast` 跑进程内顺序+固定种子随机 2 遍交叉校验与 CLI 壳 16 条代表性抽检；触及敏感入口（`compiler/src/state_reset.ts`、`compiler/src/check_file.ts`、`compiler/src/jenny.ts`、`compiler/src/jenny_cli.ts`、`compiler/tools/spec_corpus.ts`、`compiler/tools/regress.ts`、`compiler/tools/corpus_bundle.ts`、`compiler/tools/corpus_bundle_lib.ts`、`compiler/tools/state_scan.ts`、`compiler/tools/state_guard.ts`，唯一触发定义见 `tools/orchestrator/gates.ts` 的 `E16X_FULL_TRIGGERS`）自动升档跑 **`regress --full`**（5 遍进程内 + CLI 壳 16 条抽检零差异）；事实块与 `measurements` 如实标注实际执行的模式；原 `MERGE_GATE` 已合并取消，验收通过且主工作区干净时直接合入本地 `develop` 并提交 `plan.md` 关闭任务（不推送） |
| **波次出口 / 里程碑复验（§7）** | 对当前 `develop` 导出副本跑 **`node tools/regress.ts --full`** + `node tools/regress.ts --catalog` | 5 遍进程内（顺序 / 倒序 / 3 固定随机种子）+ CLI 壳 16 条抽检兜底复验，弥补常规单降频到 `--fast` 的多序覆盖 |

**文档设计类任务可关闭主控回归（`skip_regress`，用户 2026-11-30 要求）：**

1. **怎么开：** 派单时在 `batch.json` 的 `defaults` 里写 `"skip_regress": true`（整批生效），或在单个任务的 `override` 里写（只对该单生效）。只给只改文档的任务开，例如设计卡、计划、交接单、验收报告类任务。
2. **开了以后主控跳过什么：**
   - `PREFLIGHT` 不跑全量 `regress.ts`，`ACCEPTING` 不跑 `regress --full --fast` / `--full`（含 `E16x`）。
   - `preflight.ts` 的 9 项与 `--catalog` 照跑。
   - 运行日志、`runs/` 的“主控实测”和事实块都写“未跑（批次开关 skip_regress）”。
3. **失败关闭：** 只有本单改动（相对 merge-base）的每个文件都在回归不读的路径里，开关才生效。
   - 中性路径的唯一来源是 `tools/orchestrator/gates.ts` 的 `isRegressNeutralPath`。目前是 `docs/` 下除 `docs/design/specs/`、`docs/design/memory/`、`docs/design/archive/`、`docs/ledger/` 之外的目录，`docs/tests/` 只算顶层 `.md`，另加根目录 `MEMORY.md`。
   - 只要有一个文件不在这个范围内（代码、规范、台账、探针语料、`.cases` / `.py` 等），开关自动失效，照常跑全量，并在日志和事实块写明触及了哪些文件。
4. **验收线自己决定要不要补测：** 开关生效时，主控不替验收线做回归。
   - 验收线读完改动后，自行判断本单是否需要额外测试（例如文档里给出的命令或数字要复现，或者要定点跑 `regress --only`、`spec_corpus`、探针）。
   - 需要就在验收 worktree 里自己跑，并在验收报告写明跑了什么、结果如何；不需要也在报告里写一句理由。

### 2.3 四项确定性事实指标（触及 `compiler/src/`、`library/` 或规范时必核）

1. **提交前查漏**：`node tools/preflight.ts --task <TaskID> --base develop`（核验 9 项：四大 `*-check`、三件套闭环、防越界与历史提交密钥扫描、`TEMP(` 登记、提交尾标、`impact_scan` 预测比对、R15 台账只追加、`patch_census` 双目录实跑、**形式化门禁**）。第 9 项形式化门禁：改动未触及 `formal/` 触发路径时 `SKIP`；触及时按命中路径跑 `node tools/formal_check.ts check --mode lean|tla|all`（Lean 轨 `X1`–`X5` 需 `lake`，TLA+ 轨 `X6` 需 TLC，缺工具判失败，不静默放行）。手动验收在导出副本上跑同一条命令；编排模式下这项事实由主控复用 `PREFLIGHT` 同提交结果或代跑（见上方编排模式提示）。`formal/README.md`、`formal/docs/`、`docs/ledger/formal.md`、`compiler/tools/formal_diff.gaps.json` 等纯文档或豁免表改动不触发。
2. **补丁普查（`patch_census`）**：必须传入**两个解压目录** `python3 docs/tests/patch_census.py <当前副本>/compiler <基准副本>/compiler`（严禁误传 git 提交区间导致 7 列假 `0`），核对 `S / F / T / R / W / K / G` 增减是否与实施日志一致。
3. **全仓诊断影响面（`impact_scan`）**：`node compiler/tools/impact_scan.ts <基准副本> <当前副本>`，与任务日志 ` ```json impact-predict ` 清单逐项核对；`library/`、`benchmarks/` 与既有规范语料出现**预测外**变化时立即拦截。**只有预测外变化才拦截**（2026-12-02 用户定，起因 `S2.4-1`）：实施方的预测写在合并基准之前，主控在合并后才跑 `impact_scan`；合并后由基准新带入的文件（merge-base 之后基准侧新增或改动的语料）受本单预期改动影响而变化的，验收线核实与设计卡意图一致后在报告补记预测、按 `PASS_WITH_NOTES` 放行，不按退回处理。
4. **新种子差分模糊（`fuzz`）**：改动检查器或 `jrt` 时，从 [`docs/tests/fuzz_seeds.json`](../tests/fuzz_seeds.json) 取**从未使用过的新种子**（单调递增 `next_seed` 并跳过 `historical_used_seeds`），在导出副本跑：
   ```bash
   node tools/fuzz.ts --n 3000 --seed <新种子> --show 0
   ```
   健全性缺陷（内存 / 类型）必须为 **`0 / 0`**，GC 审计缺陷（汇总行“审计缺陷 N。”）也须为 0 或经基线确认既有（编排模式下主控对审计缺陷另做一次独立的基线重放，`fuzz_replay.ts --kinds audit`；审计缺陷可来自被检查器拒绝的程序，未全部基线既有时列异常项交验收线判断，不进硬红线）（编排模式下主控 fuzz 带 `--out` 写出缺陷清单 `defects.json`，有缺陷时先在 merge-base 基线副本与待验副本上逐条重放缺陷程序：全部两侧复现的判为基线既有，不退回返工、不计返工轮次，事实块“主控基线重放”附逐条证据，验收线按 §5 第 4 条查台账登记或引用，不计入 `soundness_defects`；有任一条只在待验侧复现、待验侧不复现或重放失败时，照常按本单缺陷退回或熔断）；用过的种子登记进 `fuzz_seeds.json`（手动验收随验收报告一并更新；编排模式下由主控按 `batch_id` 派生的号段分配，登记进本批次 `docs/orchestrator/batches/<batch-id>/fuzz_seeds.json`，不改全局登记表）。

---

## 3. 五维盲测留出探针（Holdout Probes）

实施方已知交接单中的公开用例，容易无意写出“只覆盖自由函数或裸标识符”的窄路径代码（历史教训：`D224` 漏模块限定写法 `a.Tr`、`D217` 漏关联常量路径、`S2.1b` 泛型只在自由函数生效）。验收线针对语言/检查器改动**必须独立构造实施前未公开的五维留出探针**：

| 维度 | 必测构造形态 | 典型漏网点与断言要求 |
| :--- | :--- | :--- |
| **1. 本作用域直接声明** | 顶层自由函数、局部绑定、`struct`/`enum`/`trait` 直接引用 | 基线正反例（不能只断言“编译通过”，执行类正例须断言可区分对错的计算值或副作用次数） |
| **2. 成员导入与别名** | `import pkg.mod.{Item}` 成员导入、`type Alias = pkg.mod.Item` 别名（现行文法没有 `as` 重命名，`import a.b as c` 报 `E0105`；2026-12-09 按 `D342`、`Std-Prep-Frontend`、`v0.2` 出口三次摩擦改写） | 检查器按裸名查表而非按决议符号 `DefId` 查表时，别名常漏判或误报（如 `P32-1` 9A 别名追溯） |
| **3. 模块限定路径** | `pkg.Item`、`pkg.Type.assoc`、模式/枚举变体 `case.pkg.Enum.Var`、类型位 `pkg.Tr` | 只拦截 `IdentType` / `IdentExpr` 而漏掉 `MemberExpr` / 限定类型名（如 `D224` 漏 `a.Tr`） |
| **4. 同名异源与局部遮蔽** | 局部 `val`/`var`、形参、泛型形参或内层声明与外层 `trait`/类型/模块同名 | **成对同构探针**：局部遮蔽版 vs 改名无冲突版结论必须一致，严禁按名字字符串误杀合法局部绑定（Jenny 里遮蔽外层可见名可能本身报 `E0316`：此时比较遮蔽版除 `E0316` 之外的结论与改名版是否一致） |
| **5. `.jni` 蓝图与 `.jn` 配对边界** | `.jni` 签名 + `.jn` `impl` 方法/关联函数、`struct` 的 `invariant` 子句、闭包体、泛型类型集约束 `<T: A \| B>` | 多入口上下文切换是否全部同步（如 `D205`/`D209` 在 `visitFn`、`ClosureExpr`、`invariant`、`checkTraitImpl` 四处切换状态） |

> 纯工具或工程脚本任务（如 `preflight.ts`、`orchestrator.ts`）将上述五维映射为对应的**环境与边界盲测**：无 `.git` 纯导出目录、分支中间提交增删、多段空行尾标、未追踪子目录、异常/超时中断恢复等；**涉及 git 钩子或 CLI 入口的，至少经真实入口跑一次**（命令行入口，钩子经壳脚本触发真实 `git commit`），只以 `import` 方式调用函数不算（2026-11-26 用户定，见[协作规范](./agent_collaboration.md) §4 起草自查清单第 5 条）。需要 `.git` 仓库的真实 CLI 入口（如 `orchestrator.ts status` / `validate`）与 git 钩子实测，改用 `git clone --shared -b <分支> <仓库> <临时目录>` 临时克隆执行，不用无 `.git` 的 `git archive` 导出副本；克隆后补链 `compiler/node_modules`（并写进克隆的 `.git/info/exclude`）；要跑 `preflight --base develop` 时，克隆里没有本地 `develop`，先 `git branch -f develop origin/develop`。钩子实测的临时克隆须从**非 `-acc`** 分支建（如 `git clone --shared -b orch/<TaskID>`）：`-acc` 分支受验收线可写范围约束，钩子会先按可写范围拒掉，看不到目标报错（`B3` 实例）。这是 §1 第 2 条导出副本口径的例外，临时克隆同样测完即删、不推送。
>
> **非检查器任务的五维映射（2026-12-09 补）**：维度没有新触点的，在报告逐维写“不适用，因为…”，探针集中到下表对应类型：
>
> | 任务类型 | 五维映射 |
> | :--- | :--- |
> | 纯规范誊写 / 零语义切流 | ① 新旧卷规则集合差（每条可追溯到新卷位置）② 示例代码逐块 diff，抽样 `jenny check` ③ 引用存在性（链接、条款号、诊断名、文件路径）④ 跨卷同一规则口径一致 ⑤ 编译器行为与新条文一致（抽样语料）；撤回变异改为对新章文本做反向修改，确认门禁（`spec_audit`、`*-check`、`E15`）变红 |
> | 纯 C 运行时库（`runtime/c99/`） | ① 直接 API 正反例 ② 真实上限（容量、对齐、溢出边界）③ 跨模块重入与回调 ④ 构建配置矩阵（裁剪宏、32 / 64 位、消毒器）⑤ 失败关闭（子进程里触发中止，核对退出码与消息） |
> | C99 代码生成 | 语言五维照常构造；每个探针用 `node compiler/tools/c99_diff.ts`（`E50`）或 `jenny run --backend=c99` 与 `jrt` 对拍返回值与黄金事件流 |
>
> **返工复核轮留出探针归属**：复核轮新增的验证格直接追加到首轮同一 `docs/tests/<日期>_<短名>_probes/` 目录的脚本中，并在复核报告写明新增格编号与期望调整理由，不另开重复目录。
>
> **性能 / 压测类大探针规范（2026-12-07 起）**：`impact_scan` 默认扫描 `docs/tests/` 下全部常规留出探针以防历史边界回归；但性能基准、深链压测或会触发已知超线性耗时缺陷的大规模 `.jn` 文件**严禁静态提交到 `docs/tests/` 常规目录**（先例：`C-4` 静态入库 `N=900` 深链导致后续单全仓 `impact_scan` 撞 1800s 超时）。只入库生成器脚本（如 `gen_probes.mjs`）并在同目录 `README.md` 注明按需复现命令；若确需随仓库存档压测样例，必须放进 `perf_probes/` 子目录（`compiler/tools/impact_scan.ts` 与 `impactTreeKey` 自动排除）。

---

## 4. 撤回变异验证（Withdrawal Mutation）

门禁全绿不代表新增测试真正锁住了规则（先例：`P32-1` 撤回 9A 来源别名提示后全部测试仍绿，说明断言未锁住关键输出）。验收线必须在导出副本上执行 **2～4 刀撤回变异**：

1. 针对本单声称修复的核心判断分支、新增诊断分支或关键提示文案，在临时副本中逐一注释/反转（每次只动一处）；
2. 运行对应语料、单测或矩阵，**确认必须精准变红**（且报错位置/原因与被撤回逻辑吻合）；
3. 若撤回某分支后测试仍全绿，判定为**漏测**（退回补锁死断言）；
4. 变异实验全部在 `/tmp` 副本完成后立即删除，严禁在工作树原位改代码。

---

## 5. 五项强制核查（实测、修法性质、台账只追加、熔断红线、运行期夹具前置校验）

1. **实测核对（铁律 7）**：逐项核对实施日志所报回归数、红格数、`patch_census`、`impact_scan`、fuzz 种子与变异体数是否真实可复现，有无把未跑项写成实测或参数传反。
2. **修法性质独立判定（[`implementation_sop.md`](./implementation_sop.md) §4.1）**：
   - 逐条审阅 `git diff`，在验收报告中独立给出 **根本 / 补丁 / 临时措施** 判定，并指明规则唯一定义处；
   - 若实施方自报“根本”而验收线查实为“按语法形状特判 / 新增平行旁注表 / 只堵探针单点”（补丁），**不自行静默改判，写明证据退回或挂红请用户裁定**；
   - 新增 `// TEMP(Txx)` 必须已在 R15 台账「临时措施」表登记退役切片与锁死用例。
3. **台账状态轨迹只许追加**：
   - 核对 [`docs/ledger/`](../ledger/README.md) 下对应模块台账（编译器为 [`docs/ledger/compiler.md`](../ledger/compiler.md)）的改动：既有 `Dxxx` / `Txx` 条目严禁删除；卡片式台账（如 `compiler.md`）在总览表更新短状态并把历史追加到详情卡片的 `- **状态轨迹**：` 末尾（表格台账在末列末尾追加），依次追加 `→ **已修，待独立验收**`、验收通过时由验收线在同一次验收里追加 `→ **已验收（根本/临时措施，报告 <文件名>）**`，不抹除既有轨迹（合入后没有别的环节补这一步）。已关闭条目整卡或整行移到同目录归档台账（编译器为 [`compiler_archive.md`](../ledger/compiler_archive.md)）属归档整理，不算删除；`preflight` 第 7 项按编号跨文件核对并校验总览与详情编号一致。
4. **健全性底线、范围外既有缺陷分流与两轮返工熔断（铁律 5）**：
   - **特例优先于通则**：交接单针对本单明确写出的停单红线，优先于本条“范围外既有问题登记后继续”的一般放行规则；
   - **本单引入 / 范围内的健全性缺陷——绝不带病合入**：任何未清零的本单引入或本单声称覆盖范围内的健全性缺陷（`E23` / `E24` / 新种子 `fuzz` / `E27`～`E29` 或留出探针中的内存/类型健全性缺陷）**严禁给 `已验收` / `PASS`**；
   - **首轮放权自主返工 vs 挂红裁定**：首轮发现本单引入、根因清晰且范围明确的局部漏路径/健全性缺陷（含主控 `fuzz` 首次命中），可退回同分支做 **1 轮自动小返工**（`REWORK`，由实施线自主判断直接修复还是上抛 `NEED_HUMAN`）；若发现规范空白/矛盾、需缩小用户已确认范围（铁律 1、8）或结构性补丁，**立即挂红交用户裁定**（`NEED_HUMAN` + 完整 `human_gate`，各选项按实际去向填写 `next_stage`，避免“确认放行”类选项被误退回实施线空跑）；
   - **范围外的基线既有缺陷——登记放行、不中断本单**：留出探针新发现的缺陷，若经 `merge-base` 基线副本实测确认**基线同样存在、非本单引入、且与本单根因独立**（不在本单交接单声称修复的范围内，也不阻塞本单目标），**不再为它中断本单停单**：验收线在台账新增条目（标明来源报告、探针与基线对照实测）、在验收报告与回执 `unexpected_notes` 中醒目列出，**不计入本单 `soundness_defects`**；本单自身修复合格时直接给 **`PASS_WITH_NOTES`** 放行，新台账留待按模块簇打包清理或波次出口统一排期（**验收阶段不做临时连带扩单**；符合门槛的小问题仅在第 0 步纳入，见 [`implementation_sop.md`](./implementation_sop.md) §4.3）。**仅当“是否本单引入 / 是否同根因存疑”或“该既有缺陷直接影响本单声明关闭的路径”时，才挂 `NEED_HUMAN` 交用户裁定**；
   - **既有缺陷不重复熔断**：上一轮已登记台账并确认留后续单的既有缺陷，复核轮在报告注明仍开放即可，不重复计入 `soundness_defects`；
   - **返工轮次：基础 1 轮无条件自动，之后由验收线判定**：
     - **健全性与同根因仍是硬熔断**：复核轮仍有本单健全性缺陷，或同一根因连续两轮复发（铁律 5），必须红色熔断（`SOUNDNESS_REDLINE` / `REWORK_LIMIT`），不得以“再返工一轮”打连环补丁；
     - **其余退回由验收线先判断能否自动返工**：给 `REWORK` / `MINOR_FIX` 时必须在回执填 `rework_assessment`——`kind`（`test_gap` 只缺测试锁 / `doc_fix` 文档台账修正 / `local_fix` 根因清晰的范围内局部修复 / `structural` / `spec_gap` / `scope_change`）、`same_root_cause`、`auto_rework_ok`、`reason`。只有前三类、非同根因、返工清单明确到实施线照做即可时才判 `auto_rework_ok: true`；编排器据此在返工总上限（`max_rework_rounds`，默认 3 轮）内自动续返工，否则熔断交用户。照实判断，不为少打扰用户而放宽；
     - **复核轮若更宜收尾而非返工**（如新发现非健全性的本单保守误拒或范围瑕疵，适合登记新台账留后续单）：这等于缩小已确认范围（铁律 8），给 `NEED_HUMAN`（`gate_type: REWORK_LIMIT`），选项 A 登记新台账、本单直达 `ACCEPTING` 收尾，选项 B 退回 `IMPLEMENTING` 再返工一轮，由用户拍板。
5. **运行期对抗夹具前置校验**（与 [`implementation_sop.md`](./implementation_sop.md) §5 G2 ③ 对称）：凡本单新增 `jrt` / 差分 / 矩阵运行期对抗正例夹具，须核查脚本是否内置 `jenny check` 零诊断前置校验；确需绕过检查器测运行期防御的反例，须在显式豁免表逐条注明理由。缺校验或豁免没写理由的按漏测处理。

---

## 6. 结论分级与文档落盘格式

### 6.1 第 0 步核对（`STEP0_REVIEW`：设计卡与 `impact-predict` 评审）

- **`PASS`**：触点完整、无平行状态表、失败关闭防线（FC 清单）齐全、预测清单合理 → 直接进编码；
- **`PASS_WITH_NOTES`**：方向与结构正确，仅有少量明确补充点（如补 1～2 个下游消费点或探针维度） → 将补充点追加至交接单后**直接进编码**，不再空转折返重写第 0 步；
- **`MINOR_FIX`**：缺关键触点或预测清单格式有误（限退回重写 1 次）；第 2 轮复核发现首轮没指出的新偏差时：纯工程补正（不扩大报错、不涉规范）写进 `step0_notes`，按 `PASS_WITH_NOTES` 放行；涉及扩大报错或规范的转 `NEED_HUMAN`（2026-12-09 补，`C99-P1a` 先例）；
- **`NEED_HUMAN`**：方案实质为平行表补丁、触及规范未决问题、是否同根因存疑需用户定范围，或第 2 次仍不合格 → 停下请用户裁定。
- **确认项分两节处理**（[`implementation_sop.md`](./implementation_sop.md) §4.2）：`## 待用户裁定项` 非空（或交接单要求开跑前确认而没有记录确认结果）一律给 `NEED_HUMAN`；`## 请验收线确认项` 由核对线在 `step0_notes` 直接答复放行，不为此给 `NEED_HUMAN`，若判断某项实际涉及规范未决或扩大报错，仍转 `NEED_HUMAN`。缺 `## 待用户裁定项` 一节按 `MINOR_FIX` 退回补写。同一任务日志里追加的第二份设计卡（返工、第二阶段），在该卡所在节下写 `### 待用户裁定项`（没有写“无”）即可，不必另起二级标题。
- **交接单错漏的裁断**：核对发现交接单引用有误或内部条款自相矛盾时，按 **铁律 1（现行规范） > 更具体条文 > 泛泛概括** 裁断，通过 `step0_notes` 追加落盘并放行；仅涉及规范空白 / 新语义或需改动范围时才挂 `NEED_HUMAN`。规范卷之间、规范与编译器的矛盾不属交接单错漏，仍按铁律 1 交用户裁定。
- **特例优先于通则**：交接单针对本单明确写出的停单红线，优先于下一条“范围外既有问题登记后继续”的一般放行规则。
- **只读核对边界**：第 0 步核对只审设计卡的结构合理性、触点完整性与 `impact-predict` 是否明显遗漏（基于现行代码与规范），**不要求复现实施方在导出副本上跑出的原型实测数字或审阅原型 diff**；全仓 `impact_scan` 与门禁数字的确定性核验统一留待 `PREFLIGHT` / `ACCEPTING` 由主控执行。第 0 步扫描中若发现基线既有小问题，按 [`implementation_sop.md`](./implementation_sop.md) §4.3 分流：**同时满足同触点、规范明文、小改动（约 ≤ 30 行）、边界可控 4 项门槛的，允许实施方在设计卡“改什么”单列为连带修复项，核对线审验无误直接 `PASS` / `PASS_WITH_NOTES` 放行，不必为此发 `NEED_HUMAN`**；不满足门槛且属不同根因的既有问题，登记台账并写入设计卡“不改什么”与 `unexpected_notes` 后继续流转，不为此中断第 0 步停单。**编排模式只读说明**：编排器 `STEP0_REVIEW` 运行在只读导出副本且不回写任何文件（需要实测时可在 `/tmp` 自建临时目录写临时探针，用导出副本的编译器抽样复核，用完删除；设计卡“## 待用户裁定项”非空时一律给 `NEED_HUMAN` 汇总待用户裁定项），验收线不创建/修改报告或台账，核对结论与补充点均写入 JSON 回执（由编排器追加进交接单），发现的范围外既有问题记入 `unexpected_notes` 并通过 `step0_notes` / `rework_items` 交实施线登记台账。

### 6.2 正式验收（G5 / `ACCEPTING`）报告与交接单闭环

1. **验收报告**：写入 `docs/tests/<YYYY-MM-DD>_<短名>_acceptance.md`，必须包含：
   - 验收对象提交短哈希、导出副本门禁实测表（`regress --full`、`--catalog`、`patch_census`、`impact_scan`、新种子 `fuzz`）；
   - 撤回变异表（每刀变异内容与变红实测）与五维留出探针表（`H01`…）；
   - 每项修复的**修法性质独立结论**；
   - 明确结论（`已验收` / `退回返工` / `待用户裁定` / `不通过（待用户裁定）`）及必改清单（若退回）；
   - **`## 需留意事项（告知）` 与 `## 流程摩擦` 分节记录**：前者写合并或后续排期需知情的业务/技术事实（新登记台账、顺手同源修法、允许的已知漏报、门禁覆盖面提醒、业务裁定补记，对应回执 `unexpected_notes`）；后者**仅**写规则/SOP/交接单模板/提示词/编排器/工具本身的冲突、缺口径或受阻点（没有写“无”，对应回执 `process_friction`），不混写。
2. **交接单追加**：在 `docs/handoff/<任务 ID>.md` 末尾追加 `## 验收结论`（返工复核用 `## 复核结论`），第一行固定写 `- **结论：** 已验收`（或 `退回返工` / `待用户裁定` / `不通过（待用户裁定）`；当本单修复本身合格、仅因外部或范围裁定挂起时优先写 `待用户裁定`），供 `tickets.ts` 与编排器无歧义读取状态。结论为退回返工时，在退回节写明返工方须在文末追加 `## 完成情况汇总（返工）`（`preflight` 第 2 项按“完成情况汇总”二级标题识别，自造标题会被拦，2026-12-03 两次先例）。

## 7. 波次出口核对（每个波次结束时，验收线做一次）

编排单的台账与提案状态在各单验收时随分支收尾；汇总类文档不对应某一张单，在波次出口统一核对。验收线在主工作区的导出副本上完成以下各项，结果写进执行计划该波次的“出口门槛”一节：

1. **门禁实测：** 对当前 `develop` 的导出副本跑 **`node tools/regress.ts --full`** 与 `node tools/regress.ts --catalog`（含 `E16x` 5 遍进程内与 CLI 壳 16 条抽检兜底复验），记录通过数与 `E34` 能力缺口数。
2. **台账：** 本波次各单点名的条目都已追加“已验收”；验收报告里建议登记的问题都已登记（没登记的补登，并注明来源报告）。
3. **提案状态：** 本波次落地的提案，卷首状态（“> **状态”或“- **状态”两种写法）与提案总表都已是“已落地 / 已验收”；仍写“待开实施单”“待合入”“待独立验收”而验收报告已给结论的，补记“→ **已验收（报告 …）**”。
4. **汇总文档：** 更新 `MEMORY.md` §1（当前状态、下一步、开放项）、执行计划的波次状态，以及 `ROADMAP.md`、`docs/roadmap/roadmap_v*.md`、[`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) 的状态栏（2026-12-09 补：`v0.2` 出口时这三处还停在 `S2.2`～`S2.3`）。
5. **流程摩擦：** 汇总本波次各批次 `plan.md` 问题索引里的“流程摩擦”条目，整理成一张清单交用户，决定改哪些规则。
6. **形式化滞后清收（硬门槛）：** `compiler/tools/formal_diff.gaps.json` 里 `direction: "formal_lags"` 的条目必须清零（`cd compiler && node tools/formal_diff.ts` 摘要行打印 `formal_lags=N`，`--no-formal-lags` 可逐条列出）；确需跨波次延期的，逐条经用户批准，并在 [`docs/ledger/formal.md`](../ledger/formal.md) 对应 `FMxx` 的状态轨迹追加批准日期与目标波次。不满足这一条，不得宣布波次出口。权威来源：[`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §7 Q7。
7. **出口条款逐项有实测：** 路线图或计划出口条款点名的每种编译器、平台、档位（如“Clang / GCC”“Windows `x64` / `i686`”），要么报告里有验收线实测，要么写明“不覆盖”或“实施方自测”并交用户裁定，不得默认按已覆盖处理（2026-12-09 补，`v0.2` 出口 GCC 先例 [`D436`](../ledger/compiler.md#d436)）。
