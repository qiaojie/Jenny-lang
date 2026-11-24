# T-20261124-s2-3-1b-brandless-cleanup · 决策单 Q2：健全性红线 · 已查明种子 20280017 的 2 处类型缺陷均为 compiler/tools/fuzz.ts 未过滤同包多 .jn

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-s2-wave1
- 任务：T-20261124-s2-3-1b-brandless-cleanup · 已查明种子 20280017 的 2 处类型缺陷均为 compiler/tools/fuzz.ts 未过滤同包多 .jn
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261124-s2-3-1b-brandless-cleanup @ 39a1aab4

## 2. 完整背景与具体现象

主控在复核轮对提交 709b4899 跑差分模糊种子 20280017 时报出“内存 0 / 类型 2”健全性缺陷，触发 Q1 熔断；用户选 A 要求先查明根因。经复现与基线对照，两处“类型健全性缺陷”均非编译器缺陷、与 Arena 无品牌清理无关，而是测试框架 compiler/tools/fuzz.ts 既有假阳性（合并基线 origin/develop b51630c7 上 100% 复现）。根因链如下：① 两个变异体都源自多模块目录语料 compiler/tests/spec_corpus/E0207/E0207-P23（含 Tapestry.toml、case.jn、dep.jn，由前置任务 D236 合入 develop）；② fuzz.ts 的 withMain（:816-820）为避免包级诊断读回磁盘原文而删去了 Unit.src，导致 src/backend/js/corpus.ts 的 checkerVerdict（:143）以 pkg = null 跑 checkModule，无法装载同包兄弟模块 dep.jn，按 surface/02 §7 第 7 条将 dep.Holder 与 dep.via_dyn 降级为“蓝图不可用的外部成员”而 0 诊断放行；③ 但 fuzz.ts:780 紧接着把 Unit.files 里全部文件（含 case.jn 与 dep.jn）一起传给 jrt 的 load(asts) 执行，jrt 看到了真实的 dep.Holder 与 1 形参 dep.via_dyn，对变异后的错误类型与 2 实参调用报 illtyped，从而把“检查器没加载 dep.jn vs jrt 加载了 dep.jn”的不对称误判为类型健全性缺陷；④ fuzz.ts:869-871 此前已因同一机制（提交 2e6b674b、e45cf1f7）过滤了含 lib/ 与 Tapestry.toml 含 path = 的目录种子，但漏掉了同包多 .jn 目录种子（当前 spec_corpus 共有 21 个此类目录，含 9 个正例包）。之所以 origin/develop b51630c7 跑同一种子 20280017 未撞上，仅因本单语料变动使种子总数从 1861 变为 1866，改变了伪随机抽样下标。

## 3. 实测证据与影响面

1. 真实编译器 jenny check 实测（b51630c7 与当前 HEAD 0e33a5b4 结果完全一致）：(a) 缺陷 #1（E0207-P23 变异“借用类型 borrow”，将 dep.Holder 构造结果赋给 borrow dep.Holder）在两边均被正确拒绝，报 4 条诊断 E0203_VIEW_STRUCT_ESCAPE、E0345_TYPE_MISMATCH×2、E0515_TRAIT_BOUND_UNSATISFIED；(b) 缺陷 #2（E0207-P23 变异“增加实参”，调用 dep.via_dyn(h, h)）在两边均被正确拒绝，报 1 条诊断 E0346_ARG_COUNT_MISMATCH。编译器健全性缺陷实为 0。2. origin/develop（b51630c7）只读导出副本复现证据：直接按 fuzz.ts withMain → corpus.ts checkerVerdict → run.ts load/drive 路径跑上述两例，b51630c7 输出与当前分支完全一致——两例均得 checkerVerdict = accepted（codes = []）且 jrt 报 illtyped（缺陷 #1 报 borrow 位置收到 rec 不是 guard；缺陷 #2 报调用实参 2 个形参 1 个）。3. 全仓受影响种子实扫：compiler/tests/spec_corpus 中绕过 fuzz.ts:869-871 过滤的同包多 .jn 目录共 21 个（含 E0207/E0207-P23 等 9 个正例目录），占种子池约 2.4%；3000 次抽样下复核轮新种子仍有较高概率再次撞上该假阳性。4. 本单全部返工（8aa8c6ff 补齐 next/04 supersede 注记、78b7294f 更新日志与交接汇总）已通过 regress 40/40、--catalog 309/309、spec_audit 219 条零新增、preflight 8/8（impact_scan 4474 可比文件 0 预期外）。

## 4. 备选方案详细对比

- **(推荐) 授权本单顺手修复 fuzz.ts 多 .jn 目录种子过滤并登记台账 D253，重跑门禁后送验收复核**（选项 A）：优点：参照既有提交 2e6b674b / e45cf1f7 在 compiler/tools/fuzz.ts:869-871 增加一条过滤同包多 .jn 目录种子的条件（仅 2 行），并登记 D253（注明长期可升级为内存多模块包装载），彻底消除本单验收复核与后续 S2.3-1d 等任务反复被此假阳性熔断的风险；缺点：稍微扩大本单范围并改动交叉校验工具，按实施 SOP 须本单自跑 regress --full 后再送审。
- **不改 fuzz.ts，确认本单编译器健全性缺陷为 0，直接放行进入验收复核（D253 另开单修）**（选项 B）：优点：严格守住本单范围边界，不改动交叉校验工具，由验收线在报告补登 D253；缺点：由于 spec_corpus 中仍有 21 个同包多 .jn 目录种子未过滤，验收复核分配的新种子（20280018）仍有明显概率再次撞上此既有假阳性导致二度熔断。
- **暂停本单，先独立开单彻底修复 fuzz.ts（如支持内存级多模块包检查）后再恢复本单验收**（选项 C）：优点：可一步到位让 fuzz.ts 支持多模块包差分模糊而不只是跳过多 .jn 种子；缺点：阻塞当前 S2.3-1b 合入及后续 S2.3-1d 排期。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1b-brandless-cleanup_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-s2-wave1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261124-s2-3-1b-brandless-cleanup --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：好的
- 拍板人：human，2026-11-24 20:31:38 +09:00
