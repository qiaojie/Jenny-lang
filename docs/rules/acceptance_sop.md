# 验收 SOP

> **何时读**：执行独立验收（G5）、核对第 0 步设计卡 / 影响面预测、编写盲测留出探针与验收报告时（含人工调度与编排器 `STEP0_REVIEW` / `ACCEPTING` 阶段）。
> **状态**：✅ 现行（2026-11-21 定稿，源自 [编排系统设计 v2](../plan/agent_orchestrator_design.md) 附录 A.3 第 2 条与历次验收复盘）。
> **关系**：实施流程看 [`implementation_sop.md`](./implementation_sop.md)；协作角色与交接单看 [`agent_collaboration.md`](./agent_collaboration.md)；提交格式看 [`git_commit.md`](./git_commit.md)。

---

## 1. 角色边界与铁律

1. **异构独立，严禁自验（铁律 6）**：实施线只写到 `🔎 自检通过，待独立验收`；只有独立验收线（`claude-acceptance`、`agy-acceptance`）能给出 `已验收` 结论。
2. **源码只读，导出副本复测（铁律 9）**：
   - 验收线**绝不修改** `compiler/`、`library/`、现行规范卷、生成物或台账既有内容；**台账收尾由验收线负责**：结论为“已验收”时，在本单点名的台账条目状态列末尾追加 ` → **已验收（根本/临时措施，报告 <文件名>）**`；验收中发现的、不是本单引入的问题，在台账新增条目并标明来源报告（既有健全性缺陷照样熔断，同时登记）。编排模式下这些台账改动随验收产出回写到任务分支，与代码一起合入；改写既有内容的台账不回写；
   - 一切回归、探针、变异实验均在 **`git archive <待验提交>` 解压的临时只读副本**上执行，测完销毁临时目录，不污染主工作区或实施 worktree；
   - 仅允许在目标分支回写两处：`docs/tests/<日期>_<短名>_acceptance.md`（及确需入库的回归探针）与 `docs/handoff/<任务 ID>.md` 末尾追加的 `## 验收结论` / `## 复核结论`。
3. **只认提交态实测（铁律 7）**：不采信实施方回执或口头叙述中的未核实数字；验收报告中的每一项数字必须是验收副本或主控确定性脚本在目标提交哈希上的实测值。

---

## 2. 事实层与判断层分工（门禁分档与导出副本规范）

按 [编排系统设计 v2](../plan/agent_orchestrator_design.md) §1.2 第 2～3 条与 [`implementation_sop.md`](./implementation_sop.md) §5 分档，机械事实优先由确定性脚本产出，验收线聚焦语义判断与对抗盲测：

### 2.1 干净导出副本与 `GIT_DIR`

```bash
TMP=$(mktemp -d /tmp/jenny_accept_XXXXXX)
git -C <仓库或worktree> archive <COMMIT> | tar -x -C "$TMP"
ln -s /home/ubuntu/workspace/jenny/compiler/node_modules "$TMP/compiler/node_modules"
```

- **禁止在仓库原位跑会改写追踪文件的探针脚本**：例如 `P-32` 类提案探针 `run_probes.mjs` 会覆写 `results_current.txt`，必须在导出副本 `$TMP` 内执行；若脚本内部需要查询 git 历史而 `$TMP` 无 `.git` 目录，显式传入 `GIT_DIR=/home/ubuntu/workspace/jenny/.git`（同时设 `GIT_WORK_TREE="$TMP"` 或只读修订对象）。

### 2.2 三级门禁分档（严禁层层加码浪费算力）

| 阶段 | 必跑命令 | 说明 |
| :--- | :--- | :--- |
| 实施自检（G4 / `PREFLIGHT`） | `preflight.ts` + 全量 `regress.ts` + `regress.ts --catalog` | 不跑 `--full` 或 `--with-cli`（除非触及 `state_reset.ts`、`spec_corpus.ts`、`regress.ts`、`state_scan/guard.ts` 或新增模块级可变状态） |
| **独立验收（G5 / `ACCEPTING`）** | 导出副本跑 **`node tools/regress.ts --full`** + `node tools/regress.ts --catalog` | 含进程内 5 遍语料顺序/随机交叉校验（`E16x`）；**日常验收与返工复核不跑 `--with-cli`** |
| **合入前门禁（`MERGE_GATE`）** | 在 **目标分支与最新 `develop` 预演 `--no-ff` 合并后的临时副本**上跑唯一一次 **`node tools/regress.ts --full --with-cli`** | 验证合并后最新基线与逐条 CLI 子进程零差异 |

### 2.3 四项确定性事实指标（触及 `compiler/src/`、`library/` 或规范时必核）

1. **提交前查漏**：`node tools/preflight.ts --task <TaskID> --base develop`（核验 8 项：四大 `*-check`、三件套闭环、防越界与历史提交密钥扫描、`TEMP(` 登记、提交尾标、`impact_scan` 预测比对、R15 台账只追加、`patch_census` 双目录实跑）。
2. **补丁普查（`patch_census`）**：必须传入**两个解压目录** `python3 docs/tests/patch_census.py <当前副本>/compiler <基准副本>/compiler`（严禁误传 git 提交区间导致 7 列假 `0`），核对 `S / F / T / R / W / K / G` 增减是否与实施日志一致。
3. **全仓诊断影响面（`impact_scan`）**：`node compiler/tools/impact_scan.ts <基准副本> <当前副本>`，与任务日志 ` ```json impact-predict ` 清单逐项核对；`library/`、`benchmarks/` 与既有规范语料出现任何未预测变化时立即拦截。
4. **新种子差分模糊（`fuzz`）**：改动检查器或 `jrt` 时，从 [`docs/tests/fuzz_seeds.json`](../tests/fuzz_seeds.json) 取**从未使用过的新种子**（单调递增 `next_seed` 并跳过 `historical_used_seeds`），在导出副本跑：
   ```bash
   node tools/fuzz.ts --n 3000 --seed <新种子> --show 0
   ```
   健全性缺陷（内存 / 类型）必须为 **`0 / 0`**；用过的种子登记进 `fuzz_seeds.json`（手动验收随验收报告一并更新，编排模式下由主控分配登记）。

---

## 3. 五维盲测留出探针（Holdout Probes）

实施方已知交接单中的公开用例，容易无意写出“只覆盖自由函数或裸标识符”的窄路径代码（历史教训：`D224` 漏模块限定写法 `a.Tr`、`D217` 漏关联常量路径、`S2.1b` 泛型只在自由函数生效）。验收线针对语言/检查器改动**必须独立构造实施前未公开的五维留出探针**：

| 维度 | 必测构造形态 | 典型漏网点与断言要求 |
| :--- | :--- | :--- |
| **1. 本作用域直接声明** | 顶层自由函数、局部绑定、`struct`/`enum`/`trait` 直接引用 | 基线正反例（不能只断言“编译通过”，执行类正例须断言可区分对错的计算值或副作用次数） |
| **2. 成员导入与重命名** | `use pkg.{Item}`、`use pkg.{Item as Alias}`、`type Alias = ...` | 检查器按裸名查表而非按决议符号 `DefId` 查表时，重命名别名常漏判或误报（如 `P32-1` 9A 别名追溯） |
| **3. 模块限定路径** | `pkg.Item`、`pkg.Type.assoc`、模式/枚举变体 `case.pkg.Enum.Var`、类型位 `pkg.Tr` | 只拦截 `IdentType` / `IdentExpr` 而漏掉 `MemberExpr` / 限定类型名（如 `D224` 漏 `a.Tr`） |
| **4. 同名异源与局部遮蔽** | 局部 `val`/`var`、形参、泛型形参或内层声明与外层 `trait`/类型/模块同名 | **成对同构探针**：局部遮蔽版 vs 改名无冲突版结论必须一致，严禁按名字字符串误杀合法局部绑定 |
| **5. `.jni` 蓝图与 `.jn` 配对边界** | `.jni` 签名 + `.jn` `impl` 方法/关联函数、`struct` 的 `invariant` 子句、闭包体、泛型类型集约束 `<T: A \| B>` | 多入口上下文切换是否全部同步（如 `D205`/`D209` 在 `visitFn`、`ClosureExpr`、`invariant`、`checkTraitImpl` 四处切换状态） |

> 纯工具或工程脚本任务（如 `preflight.ts`、`orchestrator.ts`）将上述五维映射为对应的**环境与边界盲测**：无 `.git` 纯导出目录、分支中间提交增删、多段空行尾标、未追踪子目录、异常/超时中断恢复等。

---

## 4. 撤回变异验证（Withdrawal Mutation）

门禁全绿不代表新增测试真正锁住了规则（先例：`P32-1` 撤回 9A 来源别名提示后全部测试仍绿，说明断言未锁住关键输出）。验收线必须在导出副本上执行 **2～4 刀撤回变异**：

1. 针对本单声称修复的核心判断分支、新增诊断分支或关键提示文案，在临时副本中逐一注释/反转（每次只动一处）；
2. 运行对应语料、单测或矩阵，**确认必须精准变红**（且报错位置/原因与被撤回逻辑吻合）；
3. 若撤回某分支后测试仍全绿，判定为**漏测**（退回补锁死断言）；
4. 变异实验全部在 `/tmp` 副本完成后立即删除，严禁在工作树原位改代码。

---

## 5. 四项强制核查（实测、修法性质、台账只追加、熔断红线）

1. **实测核对（铁律 7）**：逐项核对实施日志所报回归数、红格数、`patch_census`、`impact_scan`、fuzz 种子与变异体数是否真实可复现，有无把未跑项写成实测或参数传反。
2. **修法性质独立判定（[`implementation_sop.md`](./implementation_sop.md) §4.1）**：
   - 逐条审阅 `git diff`，在验收报告中独立给出 **根本 / 补丁 / 临时措施** 判定，并指明规则唯一定义处；
   - 若实施方自报“根本”而验收线查实为“按语法形状特判 / 新增平行旁注表 / 只堵探针单点”（补丁），**不自行静默改判，写明证据退回或挂红请用户裁定**；
   - 新增 `// TEMP(Txx)` 必须已在 R15 台账「临时措施」表登记退役切片与锁死用例。
3. **台账状态列只许追加**：
   - 核对 [`docs/ledger/`](../ledger/README.md) 下对应模块台账（编译器为 [`docs/ledger/compiler.md`](../ledger/compiler.md)）的改动：既有 `Dxxx` / `Txx` 等条目行严禁删除，状态列必须在保留原状态文本的基础上追加 ` → **已修，待独立验收**`（验收通过时由验收线在同一次验收里追加 ` → **已验收（根本/临时措施，报告 <文件名>）**`，不抹除历史轨迹；合入后没有别的环节补这一步）。
4. **健全性零容忍与两轮返工熔断（铁律 5）**：
   - 出现任何**健全性缺陷**（`E23` / `E24` / 新种子 `fuzz` / `E27`～`E29` 中内存或类型健全性缺陷 `> 0`）→ **立即挂红熔断，交用户裁定**；
   - 发现规范条文空白、规范间矛盾或需缩小用户已确认范围（铁律 1、8）→ **立即挂红交用户裁定**；
   - **最多 1 轮自动小返工**：仅当首轮问题纯属机械疏漏、局部漏路径或漏测且根因清晰时，退回同分支小返工；**第 2 轮复核仍未收口，或同一根因连续两轮复发，必须直接挂红叫停（`NEED_HUMAN` / `REWORK_LIMIT`）**，严禁开启第 3 轮连环打补丁。

---

## 6. 结论分级与文档落盘格式

### 6.1 第 0 步核对（`STEP0_REVIEW`：设计卡与 `impact-predict` 评审）

- **`PASS`**：触点完整、无平行状态表、失败关闭防线（FC 清单）齐全、预测清单合理 → 直接进编码；
- **`PASS_WITH_NOTES`**：方向与结构正确，仅有少量明确补充点（如补 1～2 个下游消费点或探针维度） → 将补充点追加至交接单后**直接进编码**，不再空转折返重写第 0 步；
- **`MINOR_FIX`**：缺关键触点或预测清单格式有误（限退回重写 1 次）；
- **`NEED_HUMAN`**：方案实质为平行表补丁、触及规范未决问题或第 2 次仍不合格 → 停下请用户裁定。

### 6.2 正式验收（G5 / `ACCEPTING`）报告与交接单闭环

1. **验收报告**：写入 `docs/tests/<YYYY-MM-DD>_<短名>_acceptance.md`，必须包含：
   - 验收对象提交短哈希、导出副本门禁实测表（`regress --full`、`--catalog`、`patch_census`、`impact_scan`、新种子 `fuzz`）；
   - 撤回变异表（每刀变异内容与变红实测）与五维留出探针表（`H01`…）；
   - 每项修复的**修法性质独立结论**；
   - 明确结论（`已验收` / `退回返工` / `挂红待用户裁定`）及必改清单（若退回）。
2. **交接单追加**：在 `docs/handoff/<任务 ID>.md` 末尾追加 `## 验收结论`（返工复核用 `## 复核结论`），第一行固定写 `- **结论：** 已验收`（或 `退回返工` / `不通过（待用户裁定）`），供 `tickets.ts` 与编排器无歧义读取状态。
