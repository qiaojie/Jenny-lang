# T-20261216-front-r0-ledger-stdmath · 决策单 Q1：范围变更 · R0 本单改动（std.math max_i64 契约修复、D493–D497 台账与 5 个复现探针迁回）已提交于 e

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261216-front-r0-r1
- 任务：T-20261216-front-r0-ledger-stdmath · R0 本单改动（std.math max_i64 契约修复、D493–D497 台账与 5 个复现探针迁回）已提交于 e
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261216-front-r0-ledger-stdmath @ ca0febc5

## 2. 完整背景与具体现象

本单 T-20261216-front-r0-ledger-stdmath（前端重构 R0）范围内的全部工作——修复 library/std/math/mod.jn:24 的 max_i64 契约缺陷并补齐边界断言（先红后绿、jrt/c99 双端通过）、从暂停分支迁回 D493–D497 台账卡片与 5 个最小复现探针至 docs/tests/2026-12-16_baseline_d493_d497_probes/ 并逐一实测复现、以及 docs_audit 0 失效链接——均已干净完成并提交于 ef8dbc93c。但在执行 node tools/orchestrator.ts verify 时，regress 跑出 51/52，唯一失败项为 E50（compiler/tools/c99_diff.ts）里的 G5:D491-const-recv-method。经在 develop @ 98c15314b 导出副本上复测确认，该失败是 develop 主干在 x86_64 宿主（bits32_native=NATIVE_OK）上的既有基线问题，与本单修改完全无关：D491（合入提交 be7549c6f）在 compiler/tools/c99_diff.ts:3395 将 G5:D491-const-recv-method 设为 alsoBits32Native: has32，其用例第 51 行（L3388）调用了 isize.mk(isize { 6 })（32 位下路由至 impl Mk for i32），命中开放台账 D488（32 位 jrt 未按目标字长建模 isize/usize）。此前 T-20261216-temp-d487-bits32-gate（47f925750）登记临时措施 T25 时仅将 G5:D487-isize-usize-headkey（L3312）暂改为 alsoBits32Native: false，遗漏了同源的 G5:D491-const-recv-method。修改 compiler/tools/c99_diff.ts 或处理 D488 超出 R0 交接单范围，按规则停下请用户拍板。

## 3. 实测证据与影响面

1. 本单提交 ef8dbc93c：library/std/math/mod.jni 新增 max_i64(9,3)/(5,5)/(-3,-9)/(-9,-3) 断言后 G2 先红（jrt 与 c99 均报 CONTRACT_VIOLATION，退出码 1）；修复 mod.jn:24 后 jrt 1/1、c99 1/1 全绿；cd compiler && node tools/c99_diff.ts --filter G2:std.math 退出码 0（runtimeDiffPassed=2, failed=0, 9.61s）；b01–b05 5 个探针全部在当前基线 1:1 复现；node compiler/tools/docs_audit.ts 退出码 0（311 文件 0 失效链接）。2. node tools/orchestrator.ts verify（提交 ef8dbc93c，耗时 1962.4s）：regress 51/52 通过（E5–E49、E51–E52 全绿，含 E16 3531/3531、E19 tsc 0 错、E42 149/149+258/258、E48 18/18、E49 23/23、E51 30/30、E52 75/75）；仅 E50 失败（Clang 主档 runtimeDiffPassed=87, compileOnlyDriverLimitPassed=4, exempt=0, failed=1；GCC 档退出码 1）。3. 在 develop @ 98c15314b 导出副本（x86_64，bits32_native=NATIVE_OK）独立运行 cd compiler && node tools/c99_diff.ts --filter D491 1:1 复现同一失败（退出码 1，耗时 1.76s）：FAIL [G5:D491-const-recv-method] jrt 运行 .../g5_d491_const_recv_method.jn::main 异常状态 kind=illtyped: jrt：整数 isize 不能隐式进入 i32 @...:51:29；在当前分支 ef8dbc93c 复跑同一命令输出完全一致（退出码 1，耗时 1.94s）。

## 4. 备选方案详细对比

- **授权在 R0 本单顺手将 G5:D491-const-recv-method 纳入临时措施 T25（或新领号登记临时措施），把 compiler/tools/c99_diff.ts:3395 的 alsoBits32Native 暂改为 false 并绑定 D488 退役，随后重跑 verify 完成本单**（选项 A）：优点：最小改动、立即可解除 x86_64 宿主 E50 基线阻塞并放行整个 B-20261216-front-r0-r1 批次，64 位 jrt↔C99 黄金差分与 E49 T23 32 位代码生成门禁继续有效；缺点：需扩大 R0 修改范围触碰 compiler/tools/c99_diff.ts，且在 D488 修复前暂跳过 G5:D491 的 32 位原生 jrt 双端运行。
- **暂停 R0 本单，先在 develop 主线单开基线修单（补 T25 覆盖 G5:D491 或优先修复 D488 32 位 jrt 字长建模）合入后再对齐基线恢复 R0**（选项 B）：优点：严格保持 R0 范围零扩散，不碰 compiler/tools/；缺点：需额外派发前置基线修复单并等待合入后重新跑一次完整 verify。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r0-ledger-stdmath_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261216-front-r0-r1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261216-front-r0-ledger-stdmath --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-16 18:43:16 +09:00
