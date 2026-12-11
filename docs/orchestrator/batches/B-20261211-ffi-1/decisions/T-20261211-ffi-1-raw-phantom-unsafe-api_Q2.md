# T-20261211-ffi-1-raw-phantom-unsafe-api · 决策单 Q2：范围变更 · FFI-1 返工内容已全部完成且本单范围 48 项门禁全绿，但主控 PREFLIGHT 被基准 develop 既有缺陷

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261211-ffi-1
- 任务：T-20261211-ffi-1-raw-phantom-unsafe-api · FFI-1 返工内容已全部完成且本单范围 48 项门禁全绿，但主控 PREFLIGHT 被基准 develop 既有缺陷
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261211-ffi-1-raw-phantom-unsafe-api @ 95793d56

## 2. 完整背景与具体现象

FFI-1 返工清单全部 4 项（F1 别名展开封堵 @unsafe_api 绕过、F2 非可空 raw/raw(mut) 判空报 E0345、G1 补齐 raw→raw(mut) 规范语料、文档对齐 Q1）均已在提交 fcd594f6 / c1f64499 完成，本单范围内 48 项回归门禁、preflight、impact_scan（0 预测外变化）、patch_census（全列 +0）、formal_check（X1–X5）、regress --catalog（314/314）、3 刀返工撤回变异（MR1–MR3 全杀）及 25 组留出探针（H01–H35，含 H02/H06/H06b/H22b）全部通过。但因验收轮合并最新基准 develop（c3fb906e，含 f062e498 给 library/std/mem/mod.jni 增加测试块）入本分支（7c138054），主控 PREFLIGHT 跑 regress 实测 48/50，被 develop 既有台账缺陷 D451（E20 与 E49 两处测试块计数写死过期）拦截退回。按协作铁律 9 与返工规则，不得擅自越界修改本单范围外的测试断言，现停单请项目负责人拍板处置路径。

## 3. 实测证据与影响面

1. 基准状态：git log develop 仍停在 c3fb906e（含 f062e498「feat(std): freeze Batch S0 English blueprints for std.mem and std.slice」），D451 尚未在 develop 修复；merge-base c3fb906e 基线副本已由验收线在 docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance.md §2.1 证实 1:1 复现同样 2 项失败并登记为台账 D451。
2. 失败精确位置（主控 PREFLIGHT 与实施方 verify 实测完全一致）：
   - E20（参考执行）：compiler/tests/runtime/exec_tests.ts:9504「D340 #3 std.mem CLI」断言输出含「通过 1，未通过 0」，实得「3 项，通过 3，未通过 0」（因 f062e498 将 std.mem/mod.jni 测试块从 1 增至 3）；
   - E49（C99-0 ABI 单测，15/16）：compiler/tests/c99/p1b_codegen_tests.ts T13「P2B_E0339-P54_blueprint_tests_parity_and_dedup」断言全依赖收集 2 条测试块，实得 4 条（46/47，多出 2 条即 std.mem 新增测试块）。
3. 本单范围实测（提交 fcd594f6 / c1f64499）：regress 其余 48/48 项全绿（E16 3289 条 run 3267/3267、E23/E24 健全性 0/0、E34 capability=0、E42 143/143 & 245/245 formal_lags=0、E48 13/13、E50 76/0）、regress --catalog 314/314 一致、preflight 全项 PASS、25 组验收留出探针全命中、MR1–MR3 撤回变异 3/3 全杀。

## 4. 备选方案详细对比

- **（推荐）授权本单顺带修复 D451（更新 exec_tests.ts 与 p1b_codegen_tests.ts 两处测试块计数并同步台账 D451），跑绿 50/50 后进复核验收**（选项 A）：优点：仅改 2 处测试计数断言（零编译器/语言语义改动），可立即通过 verify 与 PREFLIGHT 50/50 并顺利完成 FFI-1 复核验收，合回 develop 时同步消债 D451、不阻塞后续 FFI-2/P39-1 排期。缺点：轻微扩大本单改动范围（触及非 FFI 相关的 std.mem 测试断言文件）。
- **暂停本单（HOLD），先在 develop 单独开单修复 D451，待 develop 合入后再合并进本分支重跑 PREFLIGHT 与验收**（选项 B）：优点：严格保持本单改动范围零越界，职责边界最纯粹。缺点：阻塞 FFI-1 收口与下游切片排期，且需另走一轮 develop 修复、合并与复验流程。
- **人工特批豁免 D451 两项基线失败，跳过 PREFLIGHT 直接进入复核验收（ACCEPTING）**（选项 C）：优点：零额外改动，验收线可立即复核 F1/F2/G1。缺点：验收阶段仍受 regress --full 硬红线约束，需要再次人工特批合入，且 develop 自身 D451 仍未解决，后续其他批次还会反复撞红。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261211-ffi-1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261211-ffi-1-raw-phantom-unsafe-api --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-11 13:07:03 +09:00
