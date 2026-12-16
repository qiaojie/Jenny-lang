# T-20261216-front-r1-1-pkg-jni-stubs · 决策单 Q1：预测外影响 · 前端重构 R1-1 已机械迁移全部包内测试夹具（新增 623 个 .jni、43 个入口去 pub、2 处 Q8 补齐，

- **卡点类型：** UNEXPECTED_IMPACT（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261216-front-r0-r1
- 任务：T-20261216-front-r1-1-pkg-jni-stubs · 前端重构 R1-1 已机械迁移全部包内测试夹具（新增 623 个 .jni、43 个入口去 pub、2 处 Q8 补齐，
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261216-front-r1-1-pkg-jni-stubs @ 306ee27a

## 2. 完整背景与具体现象

本单 T-20261216-front-r1-1-pkg-jni-stubs（前端重构 R1-1）要求在不修改任何 compiler/src/** 源码的前提下，为 compiler/tests/ 下所有包模式（存在 Tapestry.toml）导出 pub/pkg 或被跨模块 import 的无 .jni 测试夹具机械补齐 .jni 存根并逐例对拍零漂移，以解除 R1-2 开启 Q6（6A+6A-2：包内无 .jni 禁导出报 E0115、禁被 import 报 E0501）的前置阻断。已完成全部夹具机械迁移（新增 623 个 .jni、43 个未导入入口/兄弟 .jn 改私有、2 处 Q8 配对 .jni 补齐），525/525 条包模式与 sema 夹具诊断码集合与 jrt 执行零漂移，且包内无 .jni 导出/被导入文件数已清零。但在提交态运行 node tools/orchestrator.ts verify 时，regress 51/52 唯一失败于 E49（c99_abi_lower_tests 22/23 → T12 p1a_lower_tests 62/63 → E0204-P32），暴露出一处 compiler/src/ 基线缺陷：compiler/src/check_file.ts#checkPairedSide（L362-425）在检查已配对的 .jn 文件时，会紧接着以 .jni 作为 core、coreBps = [] 再跑一次 checkModuleReport；此时 compiler/src/sema/check.ts（L354-377）从 [core, ...coreBps] 收集的 instByPos 为空（缺失 .jn 实现体里的调用/算符实例化标注 inst.call / inst.opCall），却仍以含 .jn 函数体的 pkg.entry 调用 inferEffects(pkg, sigma)；compiler/src/verify/effect_inferencer.ts#backfillEntryInst（L1773-1782）查不到 entry.instAt(gc.span) 后，instantiateDropCalls（L1797-1798）退化为 FC-5 保守展开，把同包依赖 lib.io.Res.drop 的 IO 副作用错误归罪到纯整数运算上，从而在 E0204-P32/sub.jn:7:24（Cell<i64> 的 a + b）假报 E0204_EFFECT_GRANT_VIOLATION。此前未触发仅因 sub.jn 原先无 sub.jni（sibling === null 跳过 checkPairedSide）；同类缺陷也在 E0506-P2/case.jn 配对 case.jni 时于 w.consume()（WP 无析构钩子）复现。E0506-P2/case.jn 未被其他模块导入，改私有 fn root() 即可合规绕过；但 E0204-P32/sub.jn 被同包 case.jn 执行 import sub 并调用 sub.go()，按 Q6=6A 必须具备 sub.jni，无法改私有绕过；而本单范围红线严禁修改 compiler/src/**，因此按预测外影响（UNEXPECTED_IMPACT）停单请裁定。

## 3. 实测证据与影响面

1. 迁移前后全量对拍（525 条：518 条包模式 spec_corpus + E0203-N36/E0207-P27 + 5 组 sema/fixtures）：诊断码集合差异 0/525、jrt 执行差异 0/525；包内无 .jni 且含 pub/pkg/pub import 文件数 659 → 0；包内被 import 的无 .jni 文件数 372 → 0；全仓配对 Q8 缺口 2 → 0。
2. 独立控制变量隔离实测：对 E0204-P32 运行 jenny check case.jn 零诊断通过（sub 作依赖模块时 depImpl 直接带 inst.opCall）；运行 jenny check sub.jn 稳定报 1 条 E0204_EFFECT_GRANT_VIOLATION（sub.jn:7:24 `a + b`，“经析构点引入：泛型实例化，钩子 Res.drop，由包 lib 提供”）；移去 sub.jni 后 jenny check sub.jn 立即恢复零诊断；保留 sub.jni 仅移去 util.jni 或 case.jni 仍复现同条 E0204；向 sub.jni 补齐 import 仍复现同条 E0204。确认直接诱因就是 sub.jn 配对 sub.jni 触发 check_file.ts:424 checkPairedSide(sub.jni) 空 instByPos 跑 inferEffects。
3. E0506-P2 同根因复现：为 E0506-P2/case.jn 生成 case.jni 后，jenny check case.jn 在 line 15 `w.consume()` 报同款假 E0204（Res.drop）；移去 case.jni 改为私有 fn root() 后立即零诊断且 spec_corpus 1/1 通过。
4. 提交 bc92a8873 的 node tools/orchestrator.ts verify 实测：regress 51/52 通过（E1–E48、E50 clang 88/88 + GCC、E51 30/30、E52 Z3 75/75、E16 spec_corpus run 3531/3531 全部通过），唯一失败为 E49 c99_abi_lower_tests 22/23 → T12 p1a_lower_tests 62/63 → spec_corpus 目标项 E0204-P32（prepareCheckedCoreProgram 逐模块调用 checkFile 触发 sub.jn 假 E0204）。

## 4. 备选方案详细对比

- **（推荐）允许 R1-1 小幅扩单根治 check_file.ts / check.ts 配对侧空 instByPos 假报 E0204，并登记台账与回归锁**（选项 A）：优点：不留 Q6 豁免，彻底消除所有配对模块直检（jenny check <mod>.jn 与 C99 prepareCheckedCoreProgram）下的假 E0204，E0204-P32/sub.jni 保留不动，R1-1 一次实现 100% 夹具配齐与 regress 52/52 全绿，也为 R1-2/R2a 清障。缺点：突破 R1-1 原先“零改 compiler/src/**”范围边界（改动集中于 check_file.ts / check.ts 约 15～30 行，需配新台账号与复现回归单测）。
- **严守 R1-1 零改 compiler/src/** 边界，暂撤 E0204-P32/sub.jni 列入显式豁免并登记台账，推迟到 R1-2 一并修复补齐**（选项 B）：优点：严格保持 R1-1 为纯测试夹具提交（0 源码改动），撤回 E0204-P32/sub.jni 1 个文件即可立刻通过 regress 52/52 并合入。缺点：留下 1 个跨模块无 .jni 例外，R1-2 开启 Q6 门禁时 E0204-P32/sub.jn 会立刻撞 E0115/E0501，仍须在 R1-2 内修此缺陷并补回 sub.jni。
- **暂停 R1-1（HOLD），先在 develop 单开独立小修复单关闭此 checkPairedSide 假 E0204 缺陷后再恢复 R1-1**（选项 C）：优点：编译器缺陷修复与纯夹具机械迁移职责完全分离、各自独立验收，R1-1 恢复后零豁免且零源码改动。缺点：增加一轮派单、实施与验收的串行时间开销。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261216-front-r0-r1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261216-front-r1-1-pkg-jni-stubs --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-16 21:21:59 +09:00
