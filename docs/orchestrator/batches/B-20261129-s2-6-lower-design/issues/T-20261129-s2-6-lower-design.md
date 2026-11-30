# T-20261129-s2-6-lower-design 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-11-30 22:05:58 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线评审要点”要求报告名为 docs/tests/<日期>_s2_6_lower_design_review.md，编排提示词指定 docs/tests/2026-11-30_s2_6_lower_design_acceptance.md，两者不一致；按编排提示词命名，并在报告中注明。

## P2：验收返工

- 发现于：ACCEPTING，2026-11-30 22:05:59 +09:00
- 现象：验收线退回：R1：§4.2.B 悬根条件 ② 改为“影子槽 / 复合根首层所指对象 ∉ TrueReachable”（对齐 B2 :5863/:6865 的 M' ⊆ Reachable 前提），并另给 jrt 侧按槽绑定 Cell 的死槽核对（真值不读 lower/）；同步修改 §4.2 注释、FC-8、FC-15 与 M3 变异预期。反例：a: gc A 时 f(a.b) 的借用形参槽装的是 t，t 可达但不在 TrueDirectRoots 中。；R2：§4.2.A 列全 jrt 侧所有可能跨审计点的途中持有者（gcAlloc 载荷 val（gc_rt.ts:301-315）、gcFn 的 env（jrt.ts:1358）、box / newHandle 载荷、返回值、own 实参转交窗口），逐类写明由 jrt 自己怎样纳入 TrueDirectRootEdges（例如审计入口显式接收 pending 值，或先停放进 jrt 拥有的临时 cell），并说明不读 lower/ 的 __ret_slot；§4.3 的压力审计点与这份清单对齐，确保 FC-14 步进守恒校验不误断言。；R3：§3.4 E43 规则矩阵与 runtime/arena_rt.ts:30 现有的 import type（../src/core/arena_access.ts）冲突；改为允许 import type 导入 src/core/** 或登记豁免，并同步 FC-1。；R4：§1.4 sema/type_subst.ts 搬迁清单补上 replaceProjHead（type_utils.ts:166）、intLitValue（:447）与 ProjTraitLookup；在引用点表和 S2.6-1 文件归属中补 decl_check/{check,bounds,patterns,ctfe,literals}.ts，并说明 tools/decl_split_manifest.ts:125-126、150 是否同步。；R5：§2.1 第 8 阶段和拆单表补 tools/ref_exec.ts，写明 GC_AUDIT_* 在 E23/E24/fuzz 差分里的归类：它表示降级实现缺陷，不能并进 CAPTURE_TAGS，否则会掩盖问题；同时把该文件归入某张实施单。；R6：§4.4 补写 B2 抽象映射——模型 totalInDeg 计入 shadowInDeg（GcCycleAudit.lean:338、354），对应 jrt 拥有 cell；W2-4 借用槽不持 rc、不在模型内，靠 M' ⊆ Reachable 保证不破坏定理 ②。§4.4.B 回放构图写明：向量 shadowRoots 要同时在 jrt 真值一侧建立对应的拥有 cell。；返工后在请验收线确认项第 3 项写明 jenny run CLI 是否也默认 normal。

## P3：返工上限

- 发现于：ACCEPTING，2026-11-30 22:25:17 +09:00
- 现象：第 2 轮验收仍要求返工，未满足自动续返工条件：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍要求返工：验收线退回。未自动续返工的原因：验收线判定不宜自动续返工（doc_fix）：R7 与上轮 R2 同根因（审计真值靠逐个列举途中窗口，第二次漏了析构途中这一

