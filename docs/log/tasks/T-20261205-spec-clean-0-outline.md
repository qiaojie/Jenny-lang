# 任务日志：T-20261205-spec-clean-0-outline（`Spec-Clean-0`——`v0.2` 正式规范新章节大纲、100% 旧→新映射总表与净版拆单方案）

- **任务 ID**：`T-20261205-spec-clean-0-outline`
- **执行方**：`agy-code`（手动文档线，独立 worktree `F:/projects/.worktrees/jenny/T-20261205-spec-clean-0-outline`）
- **分支与起点**：`T-20261205-spec-clean-0-outline`，起点 `develop` @ `2188ae5b`（`2188ae5b1da9043cf6af0d746e93eee38eab8992`）
- **日期**：2026-12-05
- **交接单**：[`docs/handoff/T-20261205-spec-clean-0-outline.md`](../../handoff/T-20261205-spec-clean-0-outline.md)
- **核心交付方案**：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)
- **状态**：🔎 自检通过，待独立验收
- **台账**：无需更新台账（本单为纯文档方案单，盘点确认无阻塞大纲划分的新跨卷实质语义矛盾，既有开放项 `G-05`/`G-38`/`G-47`/`G-53`/`G-54`/`G-55` 均已在方案中对账说明）
- **修法性质**：纯文档架构设计单（不修改规范卷、归档、编译器源码、语料或工具链，不适用代码补丁判定；无临时补丁）

---

## 1. 交付概要

1. 新建 [`docs/plan/archive/spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)（完整包含 §1～§6 六节）：
   - **§1 源卷全量盘点与结构痛点诊断**：基于 `HEAD 2188ae5b` 实测全部 20 份规范源卷（9,692 行 / 1,415,664 B / 183 个顶层 `##` 节与附录 / 321 个 `###` 节 / 67 个 `jenny` 块 / 91 行删除线 / `spec_audit` `D1=20, D2=0, D3=13, D3f=26, D4=68, D5=49`）与总索引 `README.md`；逐文件逐行号核对 4 个 `*-sync`、`spec_audit.ts` 及 5 份测试/语料文件的机读契约（`MC-1`–`MC-6`）；诊断 5 大跨卷重叠与历史病灶（含 `G-55`、`G-05` 四卷外实测 5 处混写块、以及 `next/02 §5`/`§7.2` 现行条款错位）。
   - **§2 新版目录布局与章节大纲**：设计 `docs/design/specs/reference/`（4 篇 17 章正式语言参考 `R01`–`R17`，其中 `R14`–`R17` 为 4 份独立机读真值源）+ `docs/design/specs/candidate/`（2 卷远期候选 `C01`–`C02`）；逐项核证并存期对 `spec_audit.ts:57,65`、`registry_sync.ts:13`、`ebnf_sync.ts:37`、`builtin_sync.ts:25`、`docs_audit.ts` 的零干扰性质，并给出新版 `README.md` 总索引草图。
   - **§3《旧卷每节 → 新章每节 100% 覆盖映射总表》**：逐卷逐节建立全部 20 卷 + 总索引的 187 个顶层 `##` 节与附录的映射（另展开 44 条涉及拆分/切分/局部剥离的 `###` 子节，共 231 行），经脚本复测 **100.0% 覆盖、0 遗漏、0 虚构、0 悬空目标、0 空章**。
   - **§4 净版正式规范写作体例卡**：统一卷首模板、铁律 11 活规范零回链、清洗与扶正红线（公理号 `A1`–`A16` / 17 行卡片 / `KA`/`KB`/`KR` / `K1`–`K5` / L2“目标值（待实测）”）、四类代码围栏与零债门禁、以及 `Rxx §y.z` 跨章引用与 `spec_audit.ts` D1 适配约定。
   - **§5 第 3 批与第 4 单拆单方案**：对比 3 单 vs 4 单并推荐按四大篇拆 **4 单**（`Spec-Clean-1`～`4`，文件 100% 互斥、每单源卷 325–374 KB）；详列第 4 单 `Spec-Clean-Cutover` 全部编译器/测试/工具/形式化硬依赖路径与全仓 **794 处**剩余外部旧规范链接（A 类活入口 470 处 + B 类第 1 单遗留目录 324 处，含 3 处起点坏链）的目录级分流清单。
   - **§6 待用户裁定项**：集中 7 项拍板议题（`SC0-Q1`～`SC0-Q7`），每项给出出处、候选方案与推荐理由。
2. 补齐本任务日志并在交接单末尾追加 `## 完成情况汇总`。

---

## 2. 实测盘点与覆盖校验可复现命令（基线 `2188ae5b`）

以下只读命令均在独立 worktree（`F:/projects/.worktrees/jenny/T-20261205-spec-clean-0-outline`）中执行，临时分析脚本存放于会话 scratch 目录，未污染工作区：

1. **源卷 20 卷 + `README.md` 量化盘点、`spec_audit --json` 采集与全仓链接扫描**：
   ```powershell
   # 1) 实时运行 spec_audit --json 获取 D1–D5 全量明细（退出码 0）
   Set-Location compiler; node tools/spec_audit.ts --json

   # 2) 全仓代码对 docs/design/specs 路径硬依赖扫描（排除 JSON 基线与 spec_corpus）
   Select-String -Path (Get-ChildItem compiler,tools,formal -Recurse -File -Include *.ts,*.js,*.py,*.sh,*.ps1 | Where-Object { $_.FullName -notmatch 'node_modules|\\baseline\\|spec_corpus' }) -Pattern 'docs/design/specs|design/next/specs|design/mvp/specs|00_syntax_and_control_flow|08_diagnostics_registry|09_attributes_registry|10_builtins_registry|ZERO_DEBT_VOLUMES'

   # 3) 只读 Node 脚本逐卷统计行数/字节/##/###/附录/jenny 围栏/删除线/补丁密度/✅❌混写块，并扫描全仓非归档 .md 指向 specs/{README,core,surface,next} 的相对链接
   # 实测结果：20 卷合计 9,692 行 / 1,415,664 B (1,382.5 KB)，152 正文 ## + 31 附录 = 183 顶层节，321 ### 节，67 jenny 块，91 删除线行
   # D1=20 / D2=0 / D3=13 / D3f=26 / D4=68 / D5=49（README 另 D4=1 / D5=1）；四卷外 ✅/❌ 混写块 5 处（core/02:430, core/03:247, core/04:348, next/02:632, next/06:98）
   # 全仓外部链接 794 处（A 类活入口 470 + B 类遗留 324 含 3 处起点坏链；另旧卷内部互链 406 处）
   ```
2. **§3 映射表 100% 机械覆盖校验**（提取 20 卷 + `README.md` 全部非代码块 `##`/`###` 标题，与 `docs/plan/archive/spec_clean_outline_and_mapping.md` §3 表格逐字做双向集合差，并与 §2.2 定义的 19 份新章代号做闭合校验）：
   ```text
   Source H2 total (20 vols + README): 187 (20 vols = 183, README = 4)
   Mapped H2 rows: 187, expanded H3 rows: 44, total rows: 231
   Defined chapters in §2: 19 (C01, C02, R01..R17)
   Missing source H2: 0
   Fabricated/mismatched H2: 0
   Fabricated/mismatched expanded H3: 0
   Dangling target chapters: 0
   Empty chapters in §2: 0
   ALL CHECKS PASSED: 100% COVERAGE, 0 MISSING, 0 FABRICATED, 0 DANGLING, 0 EMPTY.
   ```

---

## 3. 提交态门禁自检实测

- **设计方案提交**：`0b994a4f`（`[agy-code] docs(plan): 起草 Spec-Clean-0 正式规范大纲、100% 旧→新映射总表与拆单方案——20 卷+总索引 187 顶层节+44 展开子节 100% 覆盖、0 遗漏、0 悬空`，697 行）
- **改动范围核查**：`git diff --name-only develop` 严格仅含 `docs/plan/archive/spec_clean_outline_and_mapping.md`、`docs/log/tasks/T-20261205-spec-clean-0-outline.md`、`docs/handoff/T-20261205-spec-clean-0-outline.md` 3 份文档；`docs/design/specs/`、`docs/design/archive/`、`compiler/`、`library/`、`tools/` 零改动。
- **`node compiler/tools/docs_audit.ts --all`**（提交前预检）：退出码 `0`；核心文档失效链接 `0` 个（224 文件）；全仓非归档失效链接 `179` 个（与 `develop` 基线一致，本单 `0` 新增失效链接）。
- **`node tools/preflight.ts --task T-20261205-spec-clean-0-outline --base develop`**：将于本日志提交后在最终提交态复跑确认退出码 `0` 并在汇报中给出完整输出。

---

## 需留意事项（告知）

1. **`next/02` 现行条款错位（已写入 `SC0-Q2`）**：`next/02` 虽整体标为 `v0.4` 候选，但其 `§5.1`（`Send`/`Sync` 封闭判定）、`§5.2`（`static` `E0704`）与 `§7.2`（`ThreadLocal` `E0713`）已在 `v0.2` 编译器落地现行并被多卷引用。方案推荐将同步部分提炼迁入正式章 `R06 §6`，消除正式规范反向依赖候选卷的结构倒挂。
2. **`spec_audit.ts --check-file` 单文件模式不跑 D2**：实测核对 `compiler/tools/spec_audit.ts:371-374`，`--check-file` 仅运行 `d1/d3/d4/d5`，不运行 `d2`（诊断码校验）且 `d1` 仅能校验相对链接与旧 `core|surface|next` 正则。因此第 3 批撰写新章时须配合轻量 `scanSpecDocs` / `scanSpecAttributes` 扫检补盲（已写入方案 §2.1 与 §5.1）。
3. **第 4 单切流隐藏测试与形式化依赖**：除 4 个 `*-sync` 与 `spec_audit.ts` 外，实测发现 `compiler/tests/diagnostics/run_tests.ts:121-123`、`compiler/tests/builtins/run_tests.ts:902,924,1081,1151`、`compiler/tests/surface/spec_audit_tests.ts:226-272` 直接硬编码旧规范路径，另 `formal/tla/export_{teardown_vectors,traces}.ts` 及 `formal/vectors/*.json` 含旧规范 `specRef`，已全部列入方案 §5.2 A 表，避免切流时漏改导致门禁变红。
4. **`next/07 §2` 第 4 条（`G-55`）与 `next/08:120` 失效章节引用 `surface/01 §7`**：均已登记至 §3 对应映射行“誊写要点与防漏备忘”，待第 3 批顺手收口。

## 流程摩擦

1. **PowerShell 5.1 内联 `node -e` 正则反引号转义坑**：在 Windows PowerShell 5.1 中用双引号包裹 `node -e` 且代码内含 Markdown 反引号与正则时，PowerShell 会提前解释反引号导致语法错误；通过将一次性只读盘点脚本写入会话 `scratch/` 目录并用 `node <script.mjs>` 执行彻底规避，工作区保持零临时文件残留。
