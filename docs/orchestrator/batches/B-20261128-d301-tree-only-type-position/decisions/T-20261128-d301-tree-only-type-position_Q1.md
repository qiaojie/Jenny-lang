# T-20261128-d301-tree-only-type-position · 决策单 Q1：规范裁定 · 第 0 步核对补充第 6 条（未传 --allow-vnext 时不叠报 E0713）与基线行为及 run_tests.

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261128-d301-tree-only-type-position
- 任务：T-20261128-d301-tree-only-type-position · 第 0 步核对补充第 6 条（未传 --allow-vnext 时不叠报 E0713）与基线行为及 run_tests.
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261128-d301-tree-only-type-position @ 173b8e0a

## 2. 完整背景与具体现象

第 0 步核对补充（交接单 L122）要求：为 E0713 新增语料加 vnext 标记，同时“补一条不加 --allow-vnext 时只报 E0109、不叠报 E0713 的对照，确认门禁内不发生级联”。但核查基线（216905c9 / origin/develop）后发现，该要求与现行编译器基线行为和既有回归测试直接冲突：现行编译器在未传 --allow-vnext 时，E0713 对 static（decl_rules.ts:764）和泛型实例化（post_inst.ts:253）都会与 E0109 同时发射，且回归套件里的 compiler/tests/builtins/run_tests.ts:407–414 正是在默认 allowVnext=false 模式下断言必须报出 E0713。按交接单 L115 规定（核对补充若与基线行为冲突、疑似新增未裁定语义规则，不得照改，须停下报 NEED_HUMAN），特请裁定 E0713 在未传 --allow-vnext 时的门禁口径。

## 3. 实测证据与影响面

1) compiler/src/verify/decl_check/ 下全目录 grep allowVnext 结果显示，dc.in.allowVnext 仅传参存入上下文，未在任何语义规则中被读取；--allow-vnext 在现行编译器中仅用于过滤 E0109（type_wellformed.ts:185、check_file.ts:161、sema/check.ts:101）。2) 基线实测不带 --allow-vnext 运行：tests/spec_corpus/E0713/E0713-N1.jn 报 2 条错误（E0109 + E0713）；tests/spec_corpus/E0713/E0713-N4.jn 报 2 条错误（E0109 + E0713）。3) 既有回归单元测试 compiler/tests/builtins/run_tests.ts:58、407–414 调用 checkModule(file)（默认 allowVnext=false）检查 static BAD_H: ThreadLocal<handle(own) Node>，并显式断言诊断码包含 E0713_DOMAIN_BOUND_IN_THREAD_LOCAL；若在 !dc.in.allowVnext 下抑制 E0713，该单测会直接失败，且默认模式 impact_scan 中 E0713-N4.jn 会由 2 错误变为 1 错误（超出第 0 步 impact-predict 范围）。

## 4. 备选方案详细对比

- **保持基线口径：不按 allowVnext 抑制 E0713，新增 E0713 语料全部带 vnext 标记（推荐）**（选项 A）：优点：与现行 decl_rules.ts / post_inst.ts、全部 E0713-N1..N4 基线及 run_tests.ts 回归测试完全一致，零破坏、零超出第 0 步 impact-predict；门禁内纯 E0109 对照可测非 DomainBound 载荷（如 ThreadLocal<i64>），与 E0109-N2 / E0704-P1 口径统一。缺点：不带 --allow-vnext 写 ThreadLocal<handle S> 仍同时报 E0109 与 E0713。
- **按核对补充 #6 收紧口径：未传 --allow-vnext 时抑制 E0713（仅报 E0109），并同步改 run_tests.ts 与 impact-predict**（选项 B）：优点：MVP 门禁下使用 ThreadLocal<DomainBound> 不再级联报出 vNext 错误码 E0713，诊断更干净。缺点：改变了 E0713 在默认模式下的基线行为，须同步修改既有单测 compiler/tests/builtins/run_tests.ts:407–414 为传 allowVnext=true，并将 E0713-N4.jn 补入任务日志 impact-predict 的 expected_other_change。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/decisions/T-20261128-d301-tree-only-type-position_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261128-d301-tree-only-type-position --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：不按 allowVnext 抑制 E0713
- 拍板人：human，2026-11-28 23:54:53 +09:00
