# T-20261126-g41-literal-natural-type · 决策单 Q2：健全性红线 · 定位并证实主控 fuzz 种子 311762008 报出的 2 处内存健全性缺陷（Arena 切片守卫重绑定 DOUBL

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-wave1-tail
- 任务：T-20261126-g41-literal-natural-type · 定位并证实主控 fuzz 种子 311762008 报出的 2 处内存健全性缺陷（Arena 切片守卫重绑定 DOUBL
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261126-g41-literal-natural-type @ d4c26766

## 2. 完整背景与具体现象

主控在验收提交 267bf30a 上用新种子 311762008 跑差分模糊（3000 轮），报出 2 处内存健全性缺陷（类型 0）。经在导出基线 origin/develop（merge-base ec2eff7e）与当前分支双侧实测复现和逐行定位，两条缺陷均 100% 为 origin/develop 既有健全性缺陷，与本单 G-41（数值字面量自然型兜底，改 decl_check 与规范）零关联；因本单新增 16 条语料使 fuzz 种子池从 2140 增至 2156，导致同一伪随机种子 311762008 在本分支上恰好抽中未被本单触及的既有种子 E0325-P2.jn 与 E0201-N72.jn。按交接单“扫描里根因不同的问题登记台账，不顺手修”、设计卡 §2.3“不改 compiler/runtime/jrt.ts”及本轮提示词“属既有缺陷请返回 NEED_HUMAN 交用户裁定”，停下请用户拍板分流方式。

## 3. 实测证据与影响面

1. 缺陷 #1（DOUBLE_DROP，arena_slice_mut 守卫重复析构）：在当前分支 HEAD（e7341058）与基线 origin/develop（ec2eff7e）上对最小化复现程序（基于未改动的 E0325/E0325-P2.jn，val m: []i64 = s.get_mut()? 后在 if 块内做视图重绑定 val __bv: []i64 = m）实测结果完全一致——检查器均零诊断接受（accepted []），jrt 均抛同一违例 [DOUBLE_DROP] guard（arena_slice_mut）被重复析构。根因在既有运行时 compiler/runtime/jrt.ts:2156–2171 的 Runtime.copy：s.get_mut()? 产出由 compiler/runtime/arena_rt.ts:1146–1156 构造、持有唯一资源 res 的 ArenaGuardV（表面静态类型为可复制视图 []i64，next/04 §4.1/§4.2 允许派生重绑定，ownership_checker.ts:536 已按 Origin={m} 追踪），但 Runtime.copy 未处理 guard 分支而落入 default 直接返回同一 ArenaGuardV 对象；内层 if 块退出经 dropValue→dropGuard（jrt.ts:2281–2283）提前释放了 res 与活跃写借用登记，函数退出析构 m 时对同一 res 二次释放触发 DOUBLE_DROP（同类机制同样影响 arena_slice_read/arena_str/arena_obj 守卫复制）。
2. 缺陷 #2（READ_UNINIT，高阶函数值表达式调用漏检实参个数）：在当前分支 HEAD（e7341058）与基线 origin/develop（ec2eff7e）上对最小化复现程序（基于未改动的 E0201/E0201-N72.jn，val a: [1]heap fn(i64) -> i64 = ... 后调用 a[0]() 少传 1 个实参）实测结果完全一致——检查器均零诊断接受（accepted []），jrt 均抛同一违例 [READ_UNINIT] 槽 x 未初始化。根因在既有检查器 compiler/src/verify/decl_check/call_sig.ts:1428–1442 的 userCallee：虽然 sigOf（call_sig.ts:678–679）已能为任意 TypeFn 类型被调（IndexExpr 如 a[0]()、CallExpr 如 mkf()() 等）返回完整签名 { params, ret }，但 userCallee 第 1434 行对非 IdentExpr 且非 FieldExpr 的被调一律返回 false，致使 check.ts:1269 的 E0346 实参个数校验被整体跳过，调用进入 jrt 后形参槽未初始化触发 READ_UNINIT。
3. 零改动交叉确认：git diff ec2eff7e..267bf30a 在 compiler/tests/spec_corpus/E0325/、compiler/tests/spec_corpus/E0201/ 与 compiler/runtime/ 三个路径下改动均为 0 行；本单其余全部门禁（regress --full --with-cli 41/41、--catalog 309/309、impact_scan 预测外 0、patch_census R -10、本单自跑 fuzz 种子 311762007 3000 轮 0/0 缺陷）均已通过。

## 4. 备选方案详细对比

- **（推荐）确认两条为 origin/develop 既有缺陷，另登台账分单修复，直接放行本单进入独立验收**（选项 A）：优点：严格遵守本单范围边界与“不同根因另登台账、不顺手修”纪律，不把 jrt Arena 守卫复制与 userCallee 高阶调用混入 G-41 变更集，G-41 立即进入验收收尾；缺点：在两条既有缺陷独立修完前，主控 fuzz 种子 311762008 在当前种子池排布下仍会命这两条既有缺陷（需验收线记录豁免并追踪新台账）。
- **授权扩大本单范围，将两条既有缺陷一并纳入本单修复并重跑全套门禁与 fuzz 311762008**（选项 B）：优点：可在同一分支上直接让种子 311762008 归零（补齐 call_sig.ts:1434 userCallee 对任意 TypeFn 被调的 E0346 校验 + 修复 jrt.ts:2156 Runtime.copy 对 ArenaGuardV 的派生复制）；缺点：扩大本单范围并触及原设计卡禁改的 compiler/runtime/jrt.ts，且需额外确认 Arena 单对象/切片守卫派生复制的精确运行语义与新增成对语料。
- **暂停本单，先在独立分支修复两条基线缺陷合入 develop 后再恢复本单验收**（选项 C）：优点：既保持 G-41 提交纯粹，又能在合入前让主控 fuzz 种子 311762008 在干净基线上实测归零；缺点：会阻塞 G-41 合入直到独立修复单完成。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-wave1-tail/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-g41-literal-natural-type --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：（无）
- 拍板人：human，2026-11-27 12:15:25 +09:00
