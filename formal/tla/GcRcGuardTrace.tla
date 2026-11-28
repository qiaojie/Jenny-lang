------------------------- MODULE GcRcGuardTrace -------------------------
(***************************************************************************)
(* GcRcGuard 轨迹诱捕薄壳：                                                 *)
(*   - 通过 EXTENDS GcRcGuard 直接复用主模型单一真值算子 NextWith(Tag(_))， *)
(*     绝不另写第二份动作析取列表，确保导出轨迹 100% 是主模型的合法行为。     *)
(*   - 按常量 TargetTrace ("T01".."T20") 追踪最小阶段自动机 phase，         *)
(*     用不变式 NotReachedTarget 的 TLC 最短反例提取代表见证与边界故障轨迹。 *)
(*   - 显式禁止经由模型内部动作（FallbackCollectCycles / DrainPendingFree）  *)
(*     达成诱捕目标，保证导出轨迹仅含 S2.4 / S2.5 公开原语。                 *)
(***************************************************************************)
EXTENDS GcRcGuard

CONSTANT TargetTrace

VARIABLES
    lastStep,       \* 记录当前步由 NextWith 传入的精确动作与参数
    phase,          \* 当前 TargetTrace 已推进到的里程碑阶段（0..TargetPhase）
    usedInternal    \* 是否执行过模型内部动作（DrainPendingFree / FallbackCollectCycles）

traceVars == <<vars, lastStep, phase, usedInternal>>

RecordStep(ev) == lastStep' = ev

TargetPhase(tid) ==
    CASE tid = "T01" -> 2
      [] tid = "T02" -> 3
      [] tid = "T03" -> 2
      [] tid = "T04" -> 3
      [] tid = "T05" -> 1
      [] tid = "T06" -> 1
      [] tid = "T07" -> 1
      [] tid = "T08" -> 3
      [] tid = "T09" -> 3
      [] tid = "T10" -> 3
      [] tid = "T11" -> 3
      [] tid = "T12" -> 5
      [] tid = "T13" -> 4
      [] tid = "T14" -> 1
      [] tid = "T15" -> 3
      [] tid = "T16" -> 2
      [] tid = "T17" -> 4
      [] tid = "T18" -> 3
      [] tid = "T19" -> 5
      [] tid = "T20" -> 5
      [] OTHER       -> 99

AdvancePhase(tid, p, ev) ==
    CASE tid = "T01" ->
            IF p = 0 /\ ev.op = "Alloc" THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 2
            ELSE p
      [] tid = "T02" ->
            IF p = 0 /\ ev.op = "Retain" /\ lastFault' = "NONE" THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Alive" THEN 2
            ELSE IF p = 2 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 3
            ELSE p
      [] tid = "T03" ->
            IF p = 0 /\ ev.op = "MoveOwn" /\ objState'[1] = "Alive" THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 2
            ELSE p
      [] tid = "T04" ->
            IF p = 0 /\ ev.op = "OverwriteChild" /\ lastFault' = "NONE" /\ child'[1] = 2 THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[2] = "Alive" /\ slots'[1] = 1 /\ slots'[2] = 0 THEN 2
            ELSE IF p = 2 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" /\ objState'[2] = "Dead" THEN 3
            ELSE p
      [] tid = "T05" ->
            IF p = 0 /\ ev.op = "Retain" /\ lastFault' = "REFCOUNT_OVERFLOW" THEN 1
            ELSE p
      [] tid = "T06" ->
            IF p = 0 /\ ev.op = "WeakUpgrade" /\ lastFault' = "REFCOUNT_OVERFLOW" THEN 1
            ELSE p
      [] tid = "T07" ->
            IF p = 0 /\ ev.op = "OverwriteChild" /\ lastFault' = "REFCOUNT_OVERFLOW" THEN 1
            ELSE p
      [] tid = "T08" ->
            IF p = 0 /\ ev.op = "WeakCreate" /\ ev.wSlot = 1 THEN 1
            ELSE IF p = 1 /\ ev.op = "WeakCreate" /\ ev.wSlot = 2 /\ weakSlots'[1].idx = weakSlots'[2].idx /\ weakSlots'[1].gen = weakSlots'[2].gen THEN 2
            ELSE IF p = 2 /\ ev.op = "WeakUpgrade" /\ lastFault' = "NONE" /\ slots'[ev.dstSlot] /= NULL_OBJ THEN 3
            ELSE p
      [] tid = "T09" ->
            IF p = 0 /\ ev.op = "WeakCreate" /\ ev.wSlot = 1 THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 2
            ELSE IF p = 2 /\ ev.op = "WeakUpgrade" /\ ev.wSlot = 1 /\ weakSlots'[1].idx = NULL_WEAK_IDX /\ slots'[ev.dstSlot] = NULL_OBJ THEN 3
            ELSE p
      [] tid = "T10" ->
            IF p = 0 /\ ev.op = "WeakIsAlive" /\ ev.wSlot = 1 /\ weakSlots'[1].idx /= NULL_WEAK_IDX THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 2
            ELSE IF p = 2 /\ ev.op = "WeakIsAlive" /\ ev.wSlot = 1 /\ weakSlots'[1].idx = NULL_WEAK_IDX THEN 3
            ELSE p
      [] tid = "T11" ->
            IF p = 0 /\ ev.op = "WeakCreate" /\ ev.wSlot = 1 /\ weakSlots'[2].idx = NULL_WEAK_IDX THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 2
            ELSE IF p = 2 /\ ev.op = "WeakEq" /\ weakSlots'[1].idx = NULL_WEAK_IDX /\ weakSlots'[2].idx = NULL_WEAK_IDX THEN 3
            ELSE p
      [] tid = "T12" ->
            IF p = 0 /\ ev.op = "WeakCreate" /\ ev.wSlot = 1 /\ weakTable'[1].obj = 1 /\ weakTable'[1].gen = 1 THEN 1
            ELSE IF p = 1 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" /\ weakTable'[1].gen = 2 THEN 2
            ELSE IF p = 2 /\ ev.op = "WeakCreate" /\ weakTable'[1].obj = 2 /\ weakTable'[1].gen = 2 /\ weakSlots'[1].gen = 1 THEN 3
            ELSE IF p = 3 /\ ev.op = "WeakUpgrade" /\ ev.wSlot = 1 /\ weakSlots'[1].idx = NULL_WEAK_IDX /\ objState'[2] = "Alive" THEN 4
            ELSE IF p = 4 /\ ev.op = "ReleaseSlot" /\ objState'[2] = "Dead" /\ weakTable'[1].retired = TRUE THEN 5
            ELSE p
      [] tid = "T13" ->
            IF p = 0 /\ ev.op = "OverwriteChild" /\ lastFault' = "NONE" /\ child'[1] = 2 THEN 1
            ELSE IF p = 1 /\ ev.op = "EnterGuardViaChild" /\ lastFault' = "NONE" /\ Len(guards') = 1 /\ guards'[1].obj = 2 /\ slots'[1] = 1 /\ slots'[2] = NULL_OBJ THEN 2
            ELSE IF p = 2 /\ ev.op = "OverwriteChildNull" /\ lastFault' = "NONE" /\ child'[1] = NULL_OBJ /\ objState'[2] = "Alive" THEN 3
            ELSE IF p = 3 /\ ev.op = "ExitGuard" /\ objState'[2] = "Dead" THEN 4
            ELSE p
      [] tid = "T14" ->
            IF p = 0 /\ ev.op \in {"EnterGuardFromSlot", "EnterGuardViaChild"} /\ lastFault' = "REFCOUNT_OVERFLOW" THEN 1
            ELSE p
      [] tid = "T15" ->
            IF p = 0 /\ ev.op = "WeakCreate" /\ ev.wSlot = 1 /\ optVal'[1] = 1 THEN 1
            ELSE IF p = 1 /\ ev.op = "WriteInPlace" /\ lastFault' = "NONE" /\ optVal'[1] = 0 THEN 2
            ELSE IF p = 2 /\ ev.op = "WeakUpgrade" /\ lastFault' = "NONE" /\ slots'[ev.dstSlot] = 1 THEN 3
            ELSE p
      [] tid = "T16" ->
            IF p = 0 /\ ev.op = "EnterGuardFromSlot" /\ lastFault' = "NONE" /\ kbReaders'[1] = 2 THEN 1
            ELSE IF p = 1 /\ ev.op = "EnterGuardFromSlot" /\ lastFault' = "BORROW_COUNT_OVERFLOW" THEN 2
            ELSE p
      [] tid = "T17" ->
            IF p = 0 /\ ev.op = "EnterGuardFromSlot" /\ lastFault' = "NONE" /\ kbReaders'[1] = 1 THEN 1
            ELSE IF p = 1 /\ ev.op = "EnterGuardFromSlot" /\ ev.mode = "Write" /\ lastFault' = "RUNTIME_BORROW_VIOLATION" THEN 2
            ELSE IF p = 2 /\ ev.op = "ExitGuard" /\ Len(guards') = 0 THEN 3
            ELSE IF p = 3 /\ ev.op = "ReleaseSlot" /\ objState'[1] = "Dead" THEN 4
            ELSE p
      [] tid = "T18" ->
            IF p = 0 /\ ev.op = "EnterGuardFromSlot" /\ lastFault' = "NONE" /\ kbReaders'[1] = 1 /\ objState'[2] = "Alive" THEN 1
            ELSE IF p = 1 /\ ev.op = "OverwriteChild" /\ lastFault' = "RUNTIME_BORROW_VIOLATION" /\ slots[ev.ownerSlot] = 1 /\ slots[ev.srcSlot] = 2 THEN 2
            ELSE IF p = 2 /\ ev.op = "ReleaseSlot" /\ objState'[2] = "Dead" THEN 3
            ELSE p
      [] tid = "T19" ->
            IF p = 0 /\ ev.op = "EnterGuardFromSlot" /\ ev.mode = "Write" /\ lastFault' = "NONE" THEN 1
            ELSE IF p = 1 /\ ev.op = "WriteThroughMutGuard" /\ optVal'[1] = 0 THEN 2
            ELSE IF p = 2 /\ ev.op = "EnterGuardFromSlot" /\ ev.mode = "Read" /\ lastFault' = "RUNTIME_BORROW_VIOLATION" THEN 3
            ELSE IF p = 3 /\ ev.op = "ExitGuard" /\ Len(guards') = 0 THEN 4
            ELSE IF p = 4 /\ ev.op = "WriteInPlace" /\ lastFault' = "NONE" /\ optVal'[1] = 1 THEN 5
            ELSE p
      [] tid = "T20" ->
            IF p = 0 /\ ev.op = "EnterGuardViaChild" /\ ev.mode = "Narrow" /\ lastFault' = "NONE" /\ Len(guards') = 1 /\ guards'[1].obj = 2 /\ slots'[1] = 1 /\ slots'[2] = 2 THEN 1
            ELSE IF p = 1 /\ ev.op = "WriteInPlace" /\ lastFault' = "RUNTIME_BORROW_VIOLATION" /\ slots[ev.ownerSlot] = 2 /\ optVal'[2] = 1 THEN 2
            ELSE IF p = 2 /\ ev.op = "ReleaseSlot" /\ slots'[2] = NULL_OBJ /\ objState'[2] = "Alive" THEN 3
            ELSE IF p = 3 /\ ev.op = "OverwriteChildNull" /\ lastFault' = "NONE" /\ child'[1] = NULL_OBJ /\ objState'[2] = "Alive" /\ optVal'[2] = 1 THEN 4
            ELSE IF p = 4 /\ ev.op = "ExitGuard" /\ objState'[2] = "Dead" THEN 5
            ELSE p
      [] OTHER -> p

TraceInit ==
    /\ Init
    /\ lastStep     = [op |-> "Init"]
    /\ phase        = 0
    /\ usedInternal = FALSE

TraceNext ==
    /\ NextWith(RecordStep)
    /\ usedInternal' = (usedInternal \/ lastStep'.op \in {"FallbackCollectCycles", "DrainPendingFree"})
    /\ phase' = AdvancePhase(TargetTrace, phase, lastStep')

TraceSpec == TraceInit /\ [][TraceNext]_traceVars

NotReachedTarget == ~(~usedInternal /\ phase = TargetPhase(TargetTrace))

=============================================================================
