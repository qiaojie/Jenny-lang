# T-20261205-spec-clean-4-registries-candidates · 决策单 Q1：范围变更 · 开工核查发现交接单对 R17 的单文件零债门禁与不改 library/builtin/*.jni 字节级回填要求互斥（实

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261205-spec-clean-rewrite
- 任务：T-20261205-spec-clean-4-registries-candidates · 开工核查发现交接单对 R17 的单文件零债门禁与不改 library/builtin/*.jni 字节级回填要求互斥（实
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261205-spec-clean-4-registries-candidates @ 35d8bbb4

## 2. 完整背景与具体现象

任务 T-20261205-spec-clean-4-registries-candidates 的交接单完成标准存在两项互斥约束，导致 R17（docs/design/specs/reference/17_builtins_registry.md）在当前范围内无解：
1) 交接单「用户已定」第 4 条与 §4.1 要求：新建的 4 份正式章（R14–R17）必须逐章通过 `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/<章>.md --zero-debt`，退出码均为 0（D1=D3=D3f=D5=0）。
2) 交接单 §2 第 4 条、§3 与 §4.2 同时要求：本单严禁修改 library/builtin/*.jni 与 compiler/（含 compiler/tools/spec_audit.ts），按用户已拍板的 SC0-Q7 = A 将 library/builtin/*.jni 中 `spec = "..."` 元数据刷新留待第 4 单 Spec-Clean-Cutover；且 R17 中 4 对 `<!-- BUILTIN_*_START/END -->` 标记内的表格必须与当前 `backfillNext10Doc(R17, parseBuiltinJniFiles(root))` 输出字节级完全一致。
3) 冲突根因：当前 `library/builtin/*.jni` 的 `spec = "..."` 字段全部填写旧卷代号（core/0x §y、surface/0x §y、next/xx §y），经 `backfillNext10Doc` 回填到 R17 标记内 4 张表后共产生 805 处旧卷 § 引用（且其中 4 处为 `next/01 §3.2.1` 深层引用，即使全仓模式亦报 D1）。而 `compiler/tools/spec_audit.ts` 在 `--check-file` 模式下仅加载当前单文件（byKey 仅有 README），其 `d1()` 对这 805 处旧卷引用全部报 `[D1] 引用不存在的卷 <旧卷>`，导致 `--zero-debt` 必然以退出码 1 失败。
4) 顺带一并确认 R14 口径：旧 `next/00` §1.5 优先级表第 5 列「说明」含 3 处旧卷引用（其中第 4 级含相对链接 `[next/01 §1.2](./01_traits_and_generics.md)`，在 `reference/` 下直接指向不存在文件），且附录 A EBNF 块的 `(* ... *)` 注释含 14 处旧卷引用。按 R14 过 `--check-file --zero-debt`（D1=0）要求，需将这些说明与注释里的旧卷号改写为新短代号 `Rxx §y` / `C01 §y`（49 关键字、14 级优先级/结合律/算符及 deferred 标记、144 条产生式文法与 tier/deferredAnnotated 100% 保持不变，仅 `OPERATOR_LEVELS[2,3,9].note` 文本与 EBNF 注释串更新引用号，与 R15/R16 更新「定义处」列同口径）。

## 3. 实测证据与影响面

在基线提交 dfdaaa0b 上执行只读实测：
1) 对现行 `docs/design/specs/next/10_builtins_registry.md` 运行 `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/next/10_builtins_registry.md`：报 D1 共 810 条，均为 `引用不存在的卷 <core/surface/next>`；脚本拆分统计显示其中 5 条位于标记外散文（本单可清洗），其余 805 条全部位于 4 对 `<!-- BUILTIN_*_START/END -->` 自动回填表内。
2) 对现行仓库运行 `cd compiler && node tools/spec_audit.ts --json` 全仓模式过滤 `10_builtins_registry.md`：即便加载全部旧卷，标记内表格仍存在 4 条 D1 深层引用违例（L203、L735、L736、L737 均指向 `next/01 §3.2.1`，与 `spec_clean_outline_and_mapping.md` §3.21 所记完全一致）。
3) 验证 `backfillNext10Doc(next/10, parseBuiltinJniFiles(".."))`：与现行 `next/10` 字节级一致（72 类型、5 错误、44 常量、551 方法，0 违规），证实该 805 处旧卷引用均直接来源于未修改的 `library/builtin/*.jni`。
4) 检查 `next/00` §1.2/§1.5 与附录 A：`analyzeSpec` 产 49 关键字 / 14 级 / 144 产生式（0 违规）；§1.5「说明」列含 3 处旧卷引用（含 1 处 `./01_traits_and_generics.md` 相对链接），附录 A 产生式注释含 14 处旧卷引用。
5) 检查 `next/08`（144 码 / 28 别名 / 27 故障）、`next/09`（11 属性）及 `scanSpecDocs`/`scanSpecAttributes` 扫源卷：均 0 违规、0 未登记诊断码、0 未登记属性。

## 4. 备选方案详细对比

- **(推荐) 维持 SC0-Q7=A 与零改源码/蓝图隔离，微调本单 R17 零债验真口径并明确 R14 说明/注释引文更新口径**（选项 A）：优点：严格遵守本单不碰 compiler/、library/builtin/*.jni 与旧规范卷的隔离边界，与用户已拍板的 SC0-Q7=A 完全一致；R14/R15/R16 照常逐章通过 `--check-file --zero-debt`（退出码 0，R14 允许更新 §1.5 说明列与 EBNF 注释中的旧卷号为 Rxx §y，机读结构 100% 等价）；R17 改验 `--check-file --json` 满足 D3=D3f=D5=0 且标记外散文 D1=0（所有 D1 均 100% 来自 4 对自动回填标记内的 `spec` 溯源串），同时保证 `backfillNext10Doc` 字节级一致，待第 4 单按 SC0-Q7=A 统一刷新 `.jni` `spec` 字段后全仓零债归零。缺点：R17 在本单并存期无法直接以无豁免 `--check-file --zero-debt` 退出码 0 通过。
- **扩围修改 compiler/tools/spec_audit.ts，使 --check-file 模式跳过 BUILTIN_* 自动回填标记内的旧卷 D1 检查**（选项 B）：优点：不动 library/builtin/*.jni，同时能让 R17 原命令 `--check-file --zero-debt` 直接返回退出码 0。缺点：打破本单「严禁修改编译器与工具源码」的纯文档范围隔离，且需新增单测并降低 `--check-file` 对旧卷残留的检查严格度。
- **将 SC0-Q7=A 的 library/builtin/*.jni `spec` 字段刷新提前到本单执行，并同步生成 builtins*.gen.ts 与 next/10**（选项 C）：优点：R17 标记内 805 处旧卷引用立即清零，原命令 `--check-file --zero-debt` 可直接退出码 0。缺点：推翻 SC0-Q7=A 既定排期，打破本单不碰 library/、compiler/ 生成物与旧 next/10 的并存期隔离原则，且在 R01–R13 尚未落盘前即写入全部 Rxx §y 溯源串，增加后续纠偏成本。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261205-spec-clean-rewrite/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261205-spec-clean-4-registries-candidates --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-05 11:53:17 +09:00
