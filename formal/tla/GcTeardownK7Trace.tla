----------------------- MODULE GcTeardownK7Trace -----------------------
(***************************************************************************)
(* GcTeardownK7 轨迹诱捕薄壳：                                              *)
(*   - 通过 EXTENDS GcTeardownK7 直接复用主模型单一真值算子                 *)
(*     NextWith(RecordStep)，零第二份状态机逻辑。                           *)
(*   - 按常量 TargetTrace ("K7-V01".."K7-V16") 锁定目标策略与初始拓扑，     *)
(*     用不变式 NotReachedTarget 的 TLC 最短反例提取 16 条互异代表轨迹。    *)
(*   - 显式禁止经 TerminatedStutter 达成诱捕目标。                          *)
(***************************************************************************)
EXTENDS GcTeardownK7

CONSTANT TargetTrace

VARIABLES
    lastStep,     \* 本步动作与参数
    milestone,    \* 当前 TargetTrace 已达成的里程碑（0..TargetMilestone）
    usedStutter   \* 是否触发过终态空转 TerminatedStutter

traceVars == <<vars, lastStep, milestone, usedStutter>>

RecordStep(ev) == lastStep' = ev

TargetPolicy(tid) ==
    CASE tid = "K7-V15" -> "rc_only_debug"
      [] tid = "K7-V16" -> "rc_only_release"
      [] OTHER          -> "cyclic"

TargetTopo(tid) ==
    CASE tid \in {"K7-V08", "K7-V13"}           -> "deferred_guard"
      [] tid \in {"K7-V10", "K7-V11", "K7-V12"} -> "retained_cross_live"
      [] OTHER                                  -> "standard"

TargetMilestone(tid) ==
    CASE tid = "K7-V01" -> 1
      [] tid = "K7-V02" -> 2
      [] tid = "K7-V03" -> 2
      [] tid = "K7-V04" -> 2
      [] tid = "K7-V05" -> 2
      [] tid = "K7-V06" -> 2
      [] tid = "K7-V07" -> 3
      [] tid = "K7-V08" -> 3
      [] tid = "K7-V09" -> 4
      [] tid = "K7-V10" -> 3
      [] tid = "K7-V11" -> 2
      [] tid = "K7-V12" -> 3
      [] tid = "K7-V13" -> 2
      [] tid = "K7-V14" -> 3
      [] tid = "K7-V15" -> 2
      [] tid = "K7-V16" -> 1
      [] OTHER          -> 99

AdvanceMilestone(tid, m, ev) ==
    CASE tid = "K7-V01" ->
            \* 基线 + A13-R11（无保留）：cyclic 合法无故障全流程抵达 Done，释放表头与 arena 表
            IF m = 0 /\ phase' = "Done" /\ faultCount' = 0 /\ extraOps' = {}
                     /\ handleTableState' = "MetadataReleased" /\ arenaTableMeta' = "Released" THEN 1 ELSE m
      [] tid = "K7-V02" ->
            \* A13-R2：第 2.1 步 h1 字段 1 首次故障，续做完成并抵达 Done
            IF m = 0 /\ ev.op = "S2_1_DropField" /\ ev.handle = 1 /\ ev.field = 1 /\ ev.injectFault /\ faultCount' = 1 THEN 1
            ELSE IF m = 1 /\ phase' = "Done" /\ faultCount' = 1 /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V03" ->
            \* A13-R3：第 2.2 步 g1 teardown 字段 1 首次故障，续做并复位标志后抵达 Done
            IF m = 0 /\ phase = "S2_2" /\ ev.op = "Sweep_TeardownField" /\ ev.obj = 1 /\ ev.field = 1 /\ ev.injectFault /\ faultCount' = 1 THEN 1
            ELSE IF m = 1 /\ phase' = "Done" /\ faultCount' = 1 /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V04" ->
            \* A13-R5：第 5 步 g3 teardown 字段 1 首次故障，续做并抵达 Done
            IF m = 0 /\ phase = "S5" /\ ev.op = "Sweep_TeardownField" /\ ev.obj = 3 /\ ev.field = 1 /\ ev.injectFault /\ faultCount' = 1 THEN 1
            ELSE IF m = 1 /\ phase' = "Done" /\ faultCount' = 1 /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V05" ->
            \* A13-R6（跨阶段）：2.1 步 h1 首次故障 → 2.2 步 g1 二次故障升格 FAULT_DURING_TEARDOWN
            IF m = 0 /\ ev.op = "S2_1_DropField" /\ ev.handle = 1 /\ ev.field = 1 /\ ev.injectFault /\ faultCount' = 1 THEN 1
            ELSE IF m = 1 /\ phase = "S2_2" /\ ev.op = "Sweep_TeardownField" /\ ev.obj = 1 /\ ev.injectFault /\ phase' = "Fatal" /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V06" ->
            \* A13-R6（同阶段）：第 5 步 g3 字段 1 首次故障 → 字段 2 二次故障升格 FAULT_DURING_TEARDOWN
            IF m = 0 /\ phase = "S5" /\ ev.op = "Sweep_TeardownField" /\ ev.obj = 3 /\ ev.field = 1 /\ ev.injectFault /\ faultCount' = 1 THEN 1
            ELSE IF m = 1 /\ phase = "S5" /\ ev.op = "Sweep_TeardownField" /\ ev.obj = 3 /\ ev.field = 2 /\ ev.injectFault /\ phase' = "Fatal" /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V07" ->
            \* A13-R7：钩子内级联析构未处理 h3，再于 h2 字段 2 注入故障，抵达 Done
            IF m = 0 /\ ev.op = "S2_1_CascadeDropHandle" /\ ev.target = 3 THEN 1
            ELSE IF m = 1 /\ ev.op = "S2_1_DropField" /\ ev.handle = 2 /\ ev.field = 2 /\ ev.injectFault /\ faultCount' = 1 THEN 2
            ELSE IF m = 2 /\ phase' = "Done" /\ faultCount' = 1 /\ extraOps' = {"pending_h3"} THEN 3
            ELSE m
      [] tid = "K7-V08" ->
            \* A13-R7（防御初态 Deferred）：Destroying 期 GuardRelease(2) 只减计数不析构，工作集析构 h2 不重复 gen++，h3 故障后续做到 Done
            IF m = 0 /\ ev.op = "S2_1_GuardRelease" /\ ev.handle = 2 /\ hSlot'[2].state = "Deferred" /\ hSlot'[2].borrow = 0 THEN 1
            ELSE IF m = 1 /\ ev.op = "S2_1_DropField" /\ ev.handle = 3 /\ ev.injectFault /\ faultCount' = 1 THEN 2
            ELSE IF m = 2 /\ phase' = "Done" /\ faultCount' = 1 /\ hSlot'[2].state = "Released" /\ hSlot'[2].genBumps = 1 /\ extraOps' = {} THEN 3
            ELSE m
      [] tid = "K7-V09" ->
            \* A13-R7 + Inv_DrainedSafe：对已释放 h1 级联静默忽略 + S2_1/Drained 探针均得 Invalid + 干净释放元数据
            IF m = 0 /\ ev.op = "S2_1_CascadeDropHandle" /\ ev.target = 1 THEN 1
            ELSE IF m = 1 /\ ev.op = "ProbeHandleOp" /\ phase = "S2_1" /\ handleOpLog' = "Invalid" THEN 2
            ELSE IF m = 2 /\ ev.op = "ProbeHandleOp" /\ phase /= "S2_1" /\ handleTableState' = "Drained" /\ handleOpLog' = "Invalid" THEN 3
            ELSE IF m = 3 /\ phase' = "Done" /\ faultCount' = 0 /\ extraOps' = {"done_h1", "probe_s21", "probe_drained"} THEN 4
            ELSE m
      [] tid = "K7-V10" ->
            \* A13-R9 + A13-R10：retained_cross_live 第 5 步拆 g3 -> g1 精确 rc-- 一次（3->2）+ 清扫结束复位 MARKED=0/inFinalizer=FALSE/W 全 DEAD
            IF m = 0 /\ phase = "S5" /\ ev.op = "Sweep_DetachEdge" /\ ev.obj = 3 /\ ev.edgeIdx = 2 /\ ~ev.injectFault /\ gcObj'[1].rc = 2 /\ gcObj'[3].e2Rel = 1 THEN 1
            ELSE IF m = 1 /\ phase = "S5" /\ ev.op = "Sweep_ResetFlags" /\ ~inFinalizer' /\ gcObj'[3].dead /\ gcObj'[4].dead /\ ~gcObj'[1].marked /\ ~gcObj'[2].marked THEN 2
            ELSE IF m = 2 /\ phase' = "Done" /\ faultCount' = 0 /\ extraOps' = {} THEN 3
            ELSE m
      [] tid = "K7-V11" ->
            \* A13-R9 + A13-R5：第 5 步拆边 g3 -> g1 时注入首次测试故障，续做不重复 release（g1 rc=2, e2Rel=1），抵达 Done
            IF m = 0 /\ phase = "S5" /\ ev.op = "Sweep_DetachEdge" /\ ev.obj = 3 /\ ev.edgeIdx = 2 /\ ev.injectFault /\ faultCount' = 1 /\ gcObj'[1].rc = 2 /\ gcObj'[3].e2Rel = 1 THEN 1
            ELSE IF m = 1 /\ phase' = "Done" /\ faultCount' = 1 /\ gcObj'[1].rc = 2 /\ gcObj'[3].e2Rel = 1 /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V12" ->
            \* A13-R11（有保留且可达 arena + Drained 探针验证表头有效）：保留句柄表头与 arena 表
            IF m = 0 /\ ev.op = "S2_1_StartItem" /\ ev.handle = 2 /\ hSlot'[2].state = "Retained" THEN 1
            ELSE IF m = 1 /\ ev.op = "ProbeHandleOp" /\ phase /= "S2_1" /\ handleTableState' = "Drained" /\ handleOpLog' = "Invalid" THEN 2
            ELSE IF m = 2 /\ ev.op = "S7_ReleaseMetadata" /\ handleTableState' = "MetadataRetained" /\ arenaTableMeta' = "Retained" /\ faultCount' = 0 /\ extraOps' = {"probe_drained"} THEN 3
            ELSE m
      [] tid = "K7-V13" ->
            \* A13-R11（有保留但不可达 arena）：保留句柄表头 MetadataRetained，释放 arena 表 Released
            IF m = 0 /\ ev.op = "S2_1_StartItem" /\ ev.handle = 2 /\ hSlot'[2].state = "Retained" THEN 1
            ELSE IF m = 1 /\ ev.op = "S7_ReleaseMetadata" /\ handleTableState' = "MetadataRetained" /\ arenaTableMeta' = "Released" /\ faultCount' = 0 /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V14" ->
            \* A13-R7（合法场景临时 guard）：standard 下 h1 钩子内 get(h3)，Destroying 期 GuardRelease(3) 只减计数不析构，工作集正常析构 h3
            IF m = 0 /\ ev.op = "S2_1_HookTempGuardGet" /\ ev.handle = 3 THEN 1
            ELSE IF m = 1 /\ ev.op = "S2_1_GuardRelease" /\ ev.handle = 3 /\ hSlot'[3].state = "Live" /\ hSlot'[3].borrow = 0 THEN 2
            ELSE IF m = 2 /\ phase' = "Done" /\ faultCount' = 0 /\ hSlot'[3].state = "Released" /\ hSlot'[3].destroys = 1 /\ extraOps' = {"temp_guard_h3"} THEN 3
            ELSE m
      [] tid = "K7-V15" ->
            \* rc_only Debug：跳过 2.2，第 5 步报 GC_CYCLE_LEAK_DETECTED 后拆边 teardown，抵达 Done
            IF m = 0 /\ ev.op = "S5_Dispatch" /\ "GC_CYCLE_LEAK_DETECTED" \in SeqRange(diags') /\ ~step22Ran' THEN 1
            ELSE IF m = 1 /\ phase' = "Done" /\ faultCount' = 0 /\ extraOps' = {} THEN 2
            ELSE m
      [] tid = "K7-V16" ->
            \* rc_only Release：跳过 2.2，第 5 步空操作，抵达 Done 且 claimedFullCleanup=FALSE
            IF m = 0 /\ phase' = "Done" /\ ~step22Ran' /\ diags' = <<>> /\ ~claimedFullCleanup' /\ faultCount' = 0 /\ extraOps' = {} THEN 1
            ELSE m
      [] OTHER -> m

TraceInit ==
    /\ Init
    /\ policy      = TargetPolicy(TargetTrace)
    /\ initTopo    = TargetTopo(TargetTrace)
    /\ lastStep    = [op |-> "Init"]
    /\ milestone   = 0
    /\ usedStutter = FALSE

TraceNext ==
    /\ NextWith(RecordStep)
    /\ usedStutter' = (usedStutter \/ lastStep'.op = "TerminatedStutter")
    /\ milestone'   = AdvanceMilestone(TargetTrace, milestone, lastStep')

TraceSpec == TraceInit /\ [][TraceNext]_traceVars

NotReachedTarget == ~(~usedStutter /\ milestone = TargetMilestone(TargetTrace))

=============================================================================
