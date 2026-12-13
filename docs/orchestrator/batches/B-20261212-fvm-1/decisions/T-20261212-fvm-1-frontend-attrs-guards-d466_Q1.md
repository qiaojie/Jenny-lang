# T-20261212-fvm-1-frontend-attrs-guards-d466 · 决策单 Q1：规范裁定 · 完成 FVM-1 第 0 步全仓触点扫描与设计卡并提交任务日志（473ab8eb8），因全仓实扫检出 D466 块结尾 

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261212-fvm-1
- 任务：T-20261212-fvm-1-frontend-attrs-guards-d466 · 完成 FVM-1 第 0 步全仓触点扫描与设计卡并提交任务日志（473ab8eb8），因全仓实扫检出 D466 块结尾 
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261212-fvm-1-frontend-attrs-guards-d466 @ 503ac9e9

## 2. 完整背景与具体现象

本单需同步闭环已拍板选 A 的 D466（R14 §1.4 正文要求同一行书写多条语句时须使用 ; 分隔，但附录 A Block 产生式不含分隔记号、rd_parser.ts#parseBlock 宽松放行同行无 ; 语句如 x17）。第 0 步对全仓做了实扫，发现标准库、基准与规范正文均无依赖同行省 ; 的写法，但仓库门禁测试与历史探针中高频存在“以 } 结尾的块语句（if/for/while/match/guard/mask/uncheck/rcheck）在同一行后接下一条语句时省略 ;”的写法（例如 var s: i64 = 0; for i in 0..=2 { ... } return s），而普通非块语句同行漏 ; 仅属极少数历史笔误。现请拍板 D466 选 A 的精确边界：块结尾 } 语句是否自终结免 ;，还是连同 } 之后也一律强制报 E0105。

## 3. 实测证据与影响面

在 develop @ 1564c1362 上实测：① 5 个基线探针复现一致（b2 报 5 条 E0105、b3 报 1 条 E0112、x1 报 4 条 E0105、x2 零诊断、x17 零诊断）；② 递归实扫全仓 9,533 个 .jn/.jni 文件、docs/design/specs 下 146 个代码块及全部 compiler/tools 与 compiler/tests TS 源码，library/（std+builtin）、benchmarks/、docs/design/specs/ 均为 0 命中；③ “块结尾 } 后同行无 ;”共命中 compiler/tools/soundness_matrix.ts 52 处（普通语句间均有 ;，唯独 } 后省略）、compiler/tests/sema/pkg_identity_tests.ts 1 处、compiler/tests/spec_corpus/ 11 个文件（9 个 simd/mod.jn + E0345-N41/N45）及 docs/tests/*_probes/ 104 个历史探针（59 个基线零错、45 个基线有错）；④ “非块语句同行无 ;”仅命中 compiler/tests/spec_corpus/ 17 个明显笔误文件（E0345-N269/N270/N271/N275~N282/N284/N286/N289~N291/P78）、TS 门禁 0 处及 docs/tests/*_probes/ 36 个历史探针（12 个基线零错含 x17、24 个基线有错）；⑤ 另实测发现括号内多行闭包（depth > 0，如 library/std/slice/ops.jni）与换行接 mask（LINE_START_CONTINUE 含 mask）共 37 处跨行无 ASI semi，parseBlock 将按 newlineBefore/行号正确放行。

## 4. 备选方案详细对比

- **推荐：块结尾 } 语句自终结免 ;，非块语句同行无 ; 严报 E0105（对齐 Rust/C/Go/JS，直接按已定稿设计卡进入实现）**（选项 B）：优点：100% 封堵 x17 及所有普通语句（val/var/赋值/return/raise/drop/表达式）同行漏分号或续行吞行风险；soundness_matrix.ts 52 处、pkg_identity_tests.ts 1 处、11 个块语句 spec_corpus 与 104 个历史探针零改动零误拒，仅需补修 17 个明显笔误的 E0345 语料，设计卡与 impact-predict 已按本案完整落盘。缺点：R14 §1.4 与附录 A Block 产生式须明文区分块结尾语句与普通语句。
- **严格全语句一致：含块结尾 } 在内的所有同行相邻语句无 ; 一律报 E0105（零例外）**（选项 A）：优点：与 R14 §1.4 现行字面 100% 一致，Block 产生式最简、零块语句特判。缺点：须同步给 28 个 spec_corpus 文件、52 处 soundness_matrix.ts 与 1 处 pkg_identity_tests.ts 补 ;，且 docs/tests/*_probes/ 在 impact_scan 中将产生 71 个新增拒绝与 69 个其他诊断变化，需先回到第 0 步补全设计卡清理清单与 impact-predict 再进实现。
- **暂缓本单，留待后续再定**（选项 H）：暂停本单执行，不影响其他并行批次，但会延后 FVM-1 及后续 FVM-2~FVM-4 排期。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261212-fvm-1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261212-fvm-1-frontend-attrs-guards-d466 --choice B --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：按推荐
- 拍板人：human，2026-12-13 12:11:51 +09:00
