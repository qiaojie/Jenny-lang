--------------------------- MODULE GcTeardownK7 ---------------------------
(***************************************************************************)
(* Spinning Jenny —— S2.7 域结束协议第 2～7 步故障恢复与策略分流模型（B3）  *)
(*                                                                         *)
(* 对标现行规范：                                                           *)
(*   - next/03 §12（域结束七步、三层续点、首次故障续做、二次故障升格）       *)
(*   - next/03 §6.2–§6.4（后备追踪、冻结白集合 W、弱项失效、拆边、逐对象提交）*)
(*   - next/03 §13.4–§13.5（rc_only Debug / Release 第 2.2 与第 5 步分流）  *)
(*   - next/05 §2.2.1（句柄表 Destroying -> Drained、Deferred 工作集、      *)
(*                     guard 归还不触发析构、级联析构、跨界强环兜底）        *)
(*   - next/02 §11.3 #4/#6/#7、core/04 §7.5–§7.6、runtime/04 §3–§4         *)
(*   - 35 号 A13-R 表（M5 8 条：R2, R3, R5, R6, R7, R9, R10, R11）          *)
(***************************************************************************)
EXTENDS Integers, FiniteSets, Sequences

\* -------------------------------------------------------------------------
\* 常量与小世界边界
\* -------------------------------------------------------------------------
Handles    == {1, 2, 3}
TlsIds     == {1, 2}
GcObjs     == {1, 2, 3, 4}
Policies   == {"cyclic", "rc_only_debug", "rc_only_release"}
Topologies == {"standard", "deferred_guard", "retained_cross_live"}

\* 每个句柄项与 gc 对象的字段数（多字段以真实刻画第 3 层字段展开续点）
HandleMaxFields(h) == IF h = 3 THEN 1 ELSE 2
GcMaxFields(o)     == IF o \in {1, 3} THEN 2 ELSE 1

\* -------------------------------------------------------------------------
\* 声明式撤回变异单点锚点（formal/tla/mutations.json K7-M1..K7-M7）
\* 每行锚点在整份文件中恰好出现 1 次
\* -------------------------------------------------------------------------
RESUME_FROM_CURSOR          == TRUE
GUARD_RELEASE_NO_DESTROY    == TRUE
ESCALATE_SECOND_FAULT       == TRUE
INCLUDE_DEFERRED_IN_WORKSET == TRUE
RC_ONLY_SKIP_S2_2           == TRUE
REPORT_RC_ONLY_CYCLE_LEAK   == TRUE
CLEAR_DETACHED_EDGE         == TRUE
DETACH_ONLY_DEC_LIVE        == TRUE
CHECK_DRAINED_BEFORE_ACCESS == TRUE
DRAINED_PROBE_RESULT        == "Invalid"

\* -------------------------------------------------------------------------
\* 状态变量
\* -------------------------------------------------------------------------
VARIABLES
    policy,             \* gc_policy 与构建档位
    initTopo,           \* 初始拓扑（standard 为合法初态；另两项为防御缺陷注入初态）
    h2ReachesArena,     \* 保留句柄 h2 是否可达 BumpArena（next/03 §12 #7）
    phase,              \* 第 1 层续点：S2_1..S7 / Done / Fatal
    subStep,            \* 清扫子阶段：None / Mark / WeakInval / Detach / Teardown / Reset
    itemCursor,         \* 第 2 层续点：当前工作项序号
    fieldCursor,        \* 第 3 层续点：当前字段或边序号
    teardownMode,       \* NormalEnd | FaultTeardown
    faultCount,         \* 累计可恢复故障次数（0..2）
    fatalCode,          \* NONE | FAULT_DURING_TEARDOWN
    claimedFullCleanup, \* 是否宣称完成全量语义清理
    lastActionPhase,    \* 上一步发起阶段
    hookExecTotal,      \* 单调递增的用户钩子执行总次数
    prevHookExecTotal,  \* 前一状态的 hookExecTotal（供 Inv_NoUserCodeInSteps3467 非空转校验）
    diags,              \* 有序诊断序列（每类至多 1 次）
    handleTableState,   \* Active | Destroying | Drained | MetadataReleased | MetadataRetained
    hSlot,              \* [Handles -> record]
    hWorkSet,           \* SUBSET Handles（Destroying 工作集）
    prevWorkSetSize,    \* 前一状态的工作集大小（供 Inv_WorkSetMonotone 非空转校验）
    extraOps,           \* 节流集合：级联析构 / 钩子临时 guard / 探测
    handleOpLog,        \* NONE | OK | Invalid | UAF_BUG
    tlsSlot,            \* [TlsIds -> record]
    rootsActive,        \* 普通根登记状态（第 3 步撤销）
    domainSealed,       \* 域入口封闭标志（第 4 步置 TRUE）
    gcObj,              \* [GcObjs -> record]
    whiteSet,           \* 当前清扫轮次的冻结白集合 W
    whiteRcSnap,        \* 冻结 W 时记录的各对象 rc 快照（用于锁死 W 内只清槽不动 rc）
    inFinalizer,        \* 域 in_finalizer 防重入标志
    pendingFree,        \* 待归还尸体队列（第 6 步排空）
    freedObjs,          \* 已物理归还的对象集合
    step22Ran,          \* 是否执行过第 2.2 步
    hadResidualAtS5,    \* 第 5 步入口是否存在非保留残余环
    arenaTableMeta      \* Active | Released | Retained

vars == <<
    policy, initTopo, h2ReachesArena, phase, subStep, itemCursor, fieldCursor,
    teardownMode, faultCount, fatalCode, claimedFullCleanup,
    lastActionPhase, hookExecTotal, prevHookExecTotal, diags,
    handleTableState, hSlot, hWorkSet, prevWorkSetSize, extraOps, handleOpLog,
    tlsSlot, rootsActive, domainSealed, gcObj, whiteSet, whiteRcSnap, inFinalizer,
    pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta
>>

\* -------------------------------------------------------------------------
\* 辅助算子
\* -------------------------------------------------------------------------
SeqRange(s) == { s[i] : i \in 1..Len(s) }

AppendDiagOnce(seq, d) ==
    IF d \in SeqRange(seq) THEN seq ELSE Append(seq, d)

ZeroFields == [f \in {1, 2} |-> 0]

InitHandleSlot(topo, h) ==
    IF h = 1 THEN
        [state |-> "Live", borrow |-> 0, genBumps |-> 0, destroys |-> 0,
         fieldExec |-> ZeroFields, edgeToGc |-> 0]
    ELSE IF h = 2 THEN
        IF topo = "standard" THEN
            [state |-> "Live", borrow |-> 0, genBumps |-> 0, destroys |-> 0,
             fieldExec |-> ZeroFields, edgeToGc |-> 1]
        ELSE
            \* deferred_guard / retained_cross_live：防御缺陷注入初态（主柄已析构，gen 已递增 1 次，仍有活 guard）
            [state |-> "Deferred", borrow |-> 1, genBumps |-> 1, destroys |-> 0,
             fieldExec |-> ZeroFields, edgeToGc |-> 1]
    ELSE
        [state |-> "Live", borrow |-> 0, genBumps |-> 0, destroys |-> 0,
         fieldExec |-> ZeroFields, edgeToGc |-> 0]

InitGcObj(topo, o) ==
    IF o = 1 THEN
        [alive |-> TRUE, dead |-> FALSE, marked |-> FALSE, weakAlive |-> TRUE,
         rc |-> IF topo = "retained_cross_live" THEN 3 ELSE 2,
         e1 |-> 2, e2 |-> 0, e1Rel |-> 0, e2Rel |-> 0,
         teardowns |-> 0, fieldExec |-> ZeroFields]
    ELSE IF o = 2 THEN
        [alive |-> TRUE, dead |-> FALSE, marked |-> FALSE, weakAlive |-> TRUE,
         rc |-> 1, e1 |-> 1, e2 |-> 0, e1Rel |-> 0, e2Rel |-> 0,
         teardowns |-> 0, fieldExec |-> ZeroFields]
    ELSE IF o = 3 THEN
        [alive |-> TRUE, dead |-> FALSE, marked |-> FALSE, weakAlive |-> TRUE,
         rc |-> 2, e1 |-> 4, e2 |-> IF topo = "retained_cross_live" THEN 1 ELSE 0,
         e1Rel |-> 0, e2Rel |-> 0, teardowns |-> 0, fieldExec |-> ZeroFields]
    ELSE
        [alive |-> TRUE, dead |-> FALSE, marked |-> FALSE, weakAlive |-> TRUE,
         rc |-> 1, e1 |-> 3, e2 |-> 0, e1Rel |-> 0, e2Rel |-> 0,
         teardowns |-> 0, fieldExec |-> ZeroFields]

InitTlsSlot(t) ==
    [state |-> "Live", destroys |-> 0, edgeToGc |-> IF t = 2 THEN 3 ELSE 0]

\* 从给定根对象集出发的精确可达闭包（4 对象有向图 3 步必收敛）
StepReach(gMap, S) ==
    S \cup { o \in GcObjs :
                /\ gMap[o].alive /\ ~gMap[o].dead
                /\ \E p \in S : gMap[p].e1 = o \/ gMap[p].e2 = o }

ReachClosure(gMap, R) ==
    LET R0 == { o \in R : o \in GcObjs /\ gMap[o].alive /\ ~gMap[o].dead }
        R1 == StepReach(gMap, R0)
        R2 == StepReach(gMap, R1)
    IN  StepReach(gMap, R2)

RetainedHandleRoots ==
    { hSlot[h].edgeToGc : h \in { k \in Handles : hSlot[k].state = "Retained" /\ hSlot[k].edgeToGc /= 0 } }

ActiveHandleRoots ==
    { hSlot[h].edgeToGc : h \in { k \in Handles : hSlot[k].state \in {"Live", "Deferred", "DestroyingItem", "Retained"} /\ hSlot[k].edgeToGc /= 0 } }

ActiveTlsRoots ==
    { tlsSlot[t].edgeToGc : t \in { k \in TlsIds : tlsSlot[k].state = "Live" /\ tlsSlot[k].edgeToGc /= 0 } }

\* 步进强引用入度（全部仍持边的活位置：未释放句柄、未释放 @tls、未提交 gc 对象出边）
ActualLiveInDeg(o) ==
      Cardinality({ h \in Handles : hSlot[h].edgeToGc = o })
    + Cardinality({ t \in TlsIds  : tlsSlot[t].edgeToGc = o })
    + Cardinality({ p \in GcObjs  : gcObj[p].alive /\ gcObj[p].e1 = o })
    + Cardinality({ p \in GcObjs  : gcObj[p].alive /\ gcObj[p].e2 = o })

\* 公共记账更新：更新 lastActionPhase、prevWorkSetSize、prevHookExecTotal
Bookkeep(fromPhase, newHookTotal) ==
    /\ lastActionPhase'   = fromPhase
    /\ prevWorkSetSize'   = Cardinality(hWorkSet)
    /\ prevHookExecTotal' = hookExecTotal
    /\ hookExecTotal'     = newHookTotal

\* -------------------------------------------------------------------------
\* 初始状态（第 1 步纤程终止后、进入第 2.1 步句柄表处理前）
\* -------------------------------------------------------------------------
Init ==
    /\ policy \in Policies
    /\ initTopo \in Topologies
    /\ h2ReachesArena     = (initTopo = "retained_cross_live")
    /\ phase              = "S2_1"
    /\ subStep            = "None"
    /\ itemCursor         = 0
    /\ fieldCursor        = 0
    /\ teardownMode       = "NormalEnd"
    /\ faultCount         = 0
    /\ fatalCode          = "NONE"
    /\ claimedFullCleanup = FALSE
    /\ lastActionPhase    = "Init"
    /\ hookExecTotal      = 0
    /\ prevHookExecTotal  = 0
    /\ diags              = << >>
    /\ handleTableState   = "Active"
    /\ hSlot              = [h \in Handles |-> InitHandleSlot(initTopo, h)]
    /\ hWorkSet           = {}
    /\ prevWorkSetSize    = Cardinality(Handles)
    /\ extraOps           = {}
    /\ handleOpLog        = "NONE"
    /\ tlsSlot            = [t \in TlsIds |-> InitTlsSlot(t)]
    /\ rootsActive        = TRUE
    /\ domainSealed       = FALSE
    /\ gcObj              = [o \in GcObjs |-> InitGcObj(initTopo, o)]
    /\ whiteSet           = {}
    /\ whiteRcSnap        = [o \in GcObjs |-> 0]
    /\ inFinalizer        = FALSE
    /\ pendingFree        = {}
    /\ freedObjs          = {}
    /\ step22Ran          = FALSE
    /\ hadResidualAtS5    = FALSE
    /\ arenaTableMeta     = "Active"

\* -------------------------------------------------------------------------
\* 第 2.1 步：句柄表 Destroying -> Drained（next/05 §2.2.1）
\* -------------------------------------------------------------------------
EnterS2_1(Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Active"
    /\ LET ws == { h \in Handles :
                     IF INCLUDE_DEFERRED_IN_WORKSET
                     THEN hSlot[h].state \in {"Live", "Deferred"}
                     ELSE hSlot[h].state = "Live" }
       IN /\ handleTableState' = "Destroying"
          /\ hWorkSet'         = ws
          /\ itemCursor'       = 1
          /\ fieldCursor'      = 0
          /\ lastActionPhase'  = "S2_1"
          /\ prevWorkSetSize'  = Cardinality(ws)
          /\ prevHookExecTotal' = hookExecTotal
          /\ hookExecTotal'    = hookExecTotal
          /\ Tag([op |-> "EnterS2_1"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, teardownMode,
                   faultCount, fatalCode, claimedFullCleanup, diags, hSlot, extraOps,
                   handleOpLog, tlsSlot, rootsActive, domainSealed, gcObj, whiteSet, whiteRcSnap,
                   inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

S2_1_StartItem(Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ itemCursor \in Handles
    /\ fieldCursor = 0
    /\ LET h == itemCursor
           s == hSlot[h]
       IN IF h \notin hWorkSet THEN
              \* 已被钩子内级联主柄析构处理：跳过不重做
              /\ itemCursor' = h + 1
              /\ Bookkeep("S2_1", hookExecTotal)
              /\ Tag([op |-> "S2_1_StartItem", handle |-> h])
              /\ UNCHANGED <<hSlot, hWorkSet, fieldCursor, diags>>
          ELSE IF s.borrow > 0 THEN
              \* 防御分支：借用计数非零，跳过定局并记录轻微级诊断
              /\ hSlot' = [hSlot EXCEPT ![h] =
                    [@ EXCEPT !.state    = "Retained",
                              !.genBumps = IF s.state = "Live" THEN @ + 1 ELSE @]]
              /\ hWorkSet'    = hWorkSet \ {h}
              /\ itemCursor'  = h + 1
              /\ fieldCursor' = 0
              /\ diags'       = AppendDiagOnce(diags, "HANDLE_DESTROY_WITH_LIVE_GUARD")
              /\ Bookkeep("S2_1", hookExecTotal)
              /\ Tag([op |-> "S2_1_StartItem", handle |-> h])
          ELSE
              \* 正常开始析构：Live 项 gen++，Deferred 不重复 gen++
              /\ hSlot' = [hSlot EXCEPT ![h] =
                    [@ EXCEPT !.state    = "DestroyingItem",
                              !.genBumps = IF s.state = "Live" THEN @ + 1 ELSE @]]
              /\ hWorkSet'    = hWorkSet \ {h}
              /\ fieldCursor' = 1
              /\ Bookkeep("S2_1", hookExecTotal)
              /\ Tag([op |-> "S2_1_StartItem", handle |-> h])
              /\ UNCHANGED <<itemCursor, diags>>
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, teardownMode,
                   faultCount, fatalCode, claimedFullCleanup, handleTableState, extraOps,
                   handleOpLog, tlsSlot, rootsActive, domainSealed, gcObj, whiteSet, whiteRcSnap,
                   inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

S2_1_DropField(injectFault, Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ itemCursor \in Handles
    /\ LET h == itemCursor
           f == fieldCursor
           s == hSlot[h]
       IN /\ s.state = "DestroyingItem"
          /\ f \in 1..HandleMaxFields(h)
          \* h2 字段 1 释放强 gc 边（合成释放非用户钩子），其余字段运行用户钩子可注入故障
          /\ LET isGcEdgeField == (h = 2 /\ f = 1)
                 dst           == s.edgeToGc
                 canFault      == ~isGcEdgeField /\ faultCount < 2
                 newHSlot      == [hSlot EXCEPT ![h] =
                                    [@ EXCEPT !.fieldExec[f] = @ + 1,
                                              !.edgeToGc     = IF isGcEdgeField THEN 0 ELSE @]]
                 newGcObj      == IF isGcEdgeField /\ dst /= 0
                                  THEN [gcObj EXCEPT ![dst].rc = @ - 1]
                                  ELSE gcObj
                 newHookCnt    == IF isGcEdgeField THEN hookExecTotal ELSE hookExecTotal + 1
             IN /\ (injectFault => canFault)
                /\ IF ~injectFault THEN
                       /\ hSlot'       = newHSlot
                       /\ gcObj'       = newGcObj
                       /\ fieldCursor' = f + 1
                       /\ Bookkeep("S2_1", newHookCnt)
                       /\ Tag([op |-> "S2_1_DropField", handle |-> h, field |-> f, injectFault |-> FALSE])
                       /\ UNCHANGED <<phase, itemCursor, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags>>
                   ELSE IF faultCount = 0 THEN
                       \* 首次可恢复故障：记首因并按三层续点推进（K7-M1 撤回则重置回起点）
                       /\ hSlot'        = newHSlot
                       /\ gcObj'        = newGcObj
                       /\ faultCount'   = 1
                       /\ teardownMode' = "FaultTeardown"
                       /\ itemCursor'   = IF RESUME_FROM_CURSOR THEN h ELSE 1
                       /\ fieldCursor'  = IF RESUME_FROM_CURSOR THEN f + 1 ELSE 1
                       /\ Bookkeep("S2_1", newHookCnt)
                       /\ Tag([op |-> "S2_1_DropField", handle |-> h, field |-> f, injectFault |-> TRUE])
                       /\ UNCHANGED <<phase, fatalCode, claimedFullCleanup, diags>>
                   ELSE
                       \* 二次可恢复故障：升格致命级 FAULT_DURING_TEARDOWN（K7-M3 撤回则继续）
                       /\ hSlot'      = newHSlot
                       /\ gcObj'      = newGcObj
                       /\ faultCount' = 2
                       /\ IF ESCALATE_SECOND_FAULT THEN
                              /\ phase'              = "Fatal"
                              /\ fatalCode'          = "FAULT_DURING_TEARDOWN"
                              /\ claimedFullCleanup' = FALSE
                              /\ diags'              = AppendDiagOnce(diags, "FAULT_DURING_TEARDOWN")
                              /\ fieldCursor'        = f + 1
                          ELSE
                              /\ fieldCursor'        = f + 1
                              /\ UNCHANGED <<phase, fatalCode, claimedFullCleanup, diags>>
                       /\ Bookkeep("S2_1", newHookCnt)
                       /\ Tag([op |-> "S2_1_DropField", handle |-> h, field |-> f, injectFault |-> TRUE])
                       /\ UNCHANGED <<itemCursor, teardownMode>>
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, subStep, handleTableState, hWorkSet,
                   extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed, whiteSet, whiteRcSnap,
                   inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

S2_1_CommitItem(Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ itemCursor \in Handles
    /\ LET h == itemCursor
        IN /\ hSlot[h].state = "DestroyingItem"
           /\ fieldCursor = HandleMaxFields(h) + 1
           \* 合法场景下 h1 钩子内的临时 guard（next/05 §5.3 树形局部）须在 h1 钩子返回提交前归还
           /\ (h = 1 => hSlot[3].borrow = 0)
           /\ hSlot' = [hSlot EXCEPT ![h] = [@ EXCEPT !.state = "Released", !.destroys = @ + 1]]
          /\ itemCursor'  = h + 1
          /\ fieldCursor' = 0
          /\ Bookkeep("S2_1", hookExecTotal)
          /\ Tag([op |-> "S2_1_CommitItem", handle |-> h])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, teardownMode,
                   faultCount, fatalCode, claimedFullCleanup, diags, handleTableState,
                   hWorkSet, extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed,
                   gcObj, whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran,
                   hadResidualAtS5, arenaTableMeta>>

\* 合法场景补充：h1 钩子内对未处理的 h3 调 get() 取临时 guard（next/05 §2.2.1 #2/#5）
S2_1_HookTempGuardGet(Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ initTopo = "standard"
    /\ itemCursor = 1 /\ hSlot[1].state = "DestroyingItem" /\ fieldCursor = 1
    /\ hSlot[3].state = "Live" /\ hSlot[3].borrow = 0
    /\ "temp_guard_h3" \notin extraOps
    /\ hSlot'    = [hSlot EXCEPT ![3].borrow = 1]
    /\ extraOps' = extraOps \cup {"temp_guard_h3"}
    /\ Bookkeep("S2_1", hookExecTotal)
    /\ Tag([op |-> "S2_1_HookTempGuardGet", handle |-> 3])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, claimedFullCleanup, diags,
                   handleTableState, hWorkSet, handleOpLog, tlsSlot, rootsActive, domainSealed,
                   gcObj, whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran,
                   hadResidualAtS5, arenaTableMeta>>

\* Destroying 期间 guard 归还：只减计数、绝不触发析构（next/05 §2.2.1 #3；K7-M2 撤回）
S2_1_GuardRelease(h, Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ h \in Handles
    /\ hSlot[h].borrow > 0
    /\ IF GUARD_RELEASE_NO_DESTROY THEN
           /\ hSlot' = [hSlot EXCEPT ![h].borrow = @ - 1]
           /\ Bookkeep("S2_1", hookExecTotal)
           /\ Tag([op |-> "S2_1_GuardRelease", handle |-> h])
           /\ UNCHANGED gcObj
       ELSE
           \* 变异 K7-M2：归零时仍触发析构（未从 hWorkSet 移出，后续工作集推进会二次析构）
           /\ LET dst == hSlot[h].edgeToGc
              IN /\ hSlot' = [hSlot EXCEPT ![h] =
                       [@ EXCEPT !.borrow = @ - 1, !.destroys = @ + 1, !.edgeToGc = 0]]
                 /\ gcObj' = IF dst /= 0 THEN [gcObj EXCEPT ![dst].rc = @ - 1] ELSE gcObj
                 /\ Bookkeep("S2_1", hookExecTotal + 1)
                 /\ Tag([op |-> "S2_1_GuardRelease", handle |-> h])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, claimedFullCleanup, diags,
                   handleTableState, hWorkSet, extraOps, handleOpLog, tlsSlot, rootsActive,
                   domainSealed, whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran,
                   hadResidualAtS5, arenaTableMeta>>

\* 钩子内级联主柄析构：在工作集且无活 guard 则立即析构移出；已处理则静默忽略（next/05 §2.2.1 #4）
S2_1_CascadeDropHandle(mode, Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ mode \in {"pending_h3", "done_h1"}
    /\ mode \notin extraOps
    /\ IF mode = "pending_h3" THEN
           /\ itemCursor = 1 /\ hSlot[1].state = "DestroyingItem" /\ fieldCursor = 1
           /\ 3 \in hWorkSet /\ hSlot[3].borrow = 0
           /\ hSlot' = [hSlot EXCEPT ![3] =
                 [@ EXCEPT !.state        = "Released",
                           !.genBumps     = IF hSlot[3].state = "Live" THEN @ + 1 ELSE @,
                           !.destroys     = @ + 1,
                           !.fieldExec[1] = @ + 1]]
           /\ hWorkSet' = hWorkSet \ {3}
           /\ extraOps' = extraOps \cup {"pending_h3"}
           /\ Bookkeep("S2_1", hookExecTotal + 1)
           /\ Tag([op |-> "S2_1_CascadeDropHandle", target |-> 3])
       ELSE
           \* h1 已处理（Released），级联析构静默忽略
           /\ hSlot[1].state = "Released"
           /\ itemCursor \in {2, 3} /\ hSlot[itemCursor].state = "DestroyingItem"
           /\ extraOps' = extraOps \cup {"done_h1"}
           /\ Bookkeep("S2_1", hookExecTotal)
           /\ Tag([op |-> "S2_1_CascadeDropHandle", target |-> 1])
           /\ UNCHANGED <<hSlot, hWorkSet>>
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, claimedFullCleanup, diags,
                   handleTableState, handleOpLog, tlsSlot, rootsActive, domainSealed,
                   gcObj, whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran,
                   hadResidualAtS5, arenaTableMeta>>

S2_1_FinishToDrained(Tag(_)) ==
    /\ phase = "S2_1"
    /\ handleTableState = "Destroying"
    /\ itemCursor = 4
    /\ fieldCursor = 0
    /\ handleTableState' = "Drained"
    /\ LET goS2_2 == (policy = "cyclic") \/ ~RC_ONLY_SKIP_S2_2
       IN IF goS2_2 THEN
              /\ phase'       = "S2_2"
              /\ subStep'     = "Mark"
              /\ itemCursor'  = 0
              /\ fieldCursor' = 0
          ELSE
              /\ phase'       = "S2_3"
              /\ subStep'     = "None"
              /\ itemCursor'  = 2
              /\ fieldCursor' = 0
    /\ Bookkeep("S2_1", hookExecTotal)
    /\ Tag([op |-> "S2_1_FinishToDrained"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, teardownMode, faultCount, fatalCode,
                   claimedFullCleanup, diags, hSlot, hWorkSet, extraOps, handleOpLog,
                   tlsSlot, rootsActive, domainSealed, gcObj, whiteSet, whiteRcSnap, inFinalizer,
                   pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

\* -------------------------------------------------------------------------
\* 第 2.2 步（封闭前后备追踪）与第 5 步（最终清扫）共用 K7 §5 清扫流水线
\* -------------------------------------------------------------------------
S2_2_MarkAndFreeze(Tag(_)) ==
    /\ phase = "S2_2"
    /\ subStep = "Mark"
    /\ LET M == ReachClosure(gcObj, RetainedHandleRoots \cup ActiveTlsRoots)
           W == { o \in GcObjs : gcObj[o].alive /\ ~gcObj[o].dead /\ o \notin M }
       IN /\ step22Ran' = TRUE
          /\ gcObj' = [o \in GcObjs |-> [gcObj[o] EXCEPT !.marked = (o \in M)]]
          /\ IF W /= {} THEN
                 /\ whiteSet'    = W
                 /\ whiteRcSnap' = [o \in GcObjs |-> gcObj[o].rc]
                 /\ inFinalizer' = TRUE
                 /\ subStep'     = "WeakInval"
                 /\ itemCursor'  = 0
                 /\ fieldCursor' = 0
             ELSE
                 /\ whiteSet'    = {}
                 /\ whiteRcSnap' = [o \in GcObjs |-> 0]
                 /\ inFinalizer' = TRUE
                 /\ subStep'     = "Reset"
                 /\ itemCursor'  = 0
                 /\ fieldCursor' = 0
    /\ Bookkeep("S2_2", hookExecTotal)
    /\ Tag([op |-> "S2_2_MarkAndFreeze"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, teardownMode, faultCount,
                   fatalCode, claimedFullCleanup, diags, handleTableState, hSlot, hWorkSet,
                   extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed, pendingFree,
                   freedObjs, hadResidualAtS5, arenaTableMeta>>

Sweep_InvalidateWeak(Tag(_)) ==
    /\ phase \in {"S2_2", "S5"}
    /\ subStep = "WeakInval"
    /\ gcObj' = [o \in GcObjs |->
                    IF o \in whiteSet THEN [gcObj[o] EXCEPT !.weakAlive = FALSE] ELSE gcObj[o]]
    /\ subStep'     = "Detach"
    /\ itemCursor'  = 1
    /\ fieldCursor' = 1
    /\ Bookkeep(phase, hookExecTotal)
    /\ Tag([op |-> "Sweep_InvalidateWeak"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, teardownMode, faultCount,
                   fatalCode, claimedFullCleanup, diags, handleTableState, hSlot, hWorkSet,
                   extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed, whiteSet, whiteRcSnap,
                   inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

\* 逐对象逐边拆边（不运行用户代码；允许抽象测试故障注入覆盖 A13-R3/R5/R9）
Sweep_DetachEdge(injectFault, Tag(_)) ==
    /\ phase \in {"S2_2", "S5"}
    /\ subStep = "Detach"
    /\ IF itemCursor = 5 THEN
           /\ ~injectFault
           /\ subStep'     = "Teardown"
           /\ itemCursor'  = 1
           /\ fieldCursor' = 1
           /\ Bookkeep(phase, hookExecTotal)
           /\ Tag([op |-> "Sweep_DetachEdge", obj |-> 0, edgeIdx |-> 0, injectFault |-> FALSE])
           /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags, gcObj>>
       ELSE
           /\ itemCursor \in GcObjs
           /\ UNCHANGED subStep
           /\ LET o == itemCursor
                  k == fieldCursor
              IN IF o \notin whiteSet THEN
                     /\ ~injectFault
                     /\ itemCursor'  = o + 1
                     /\ fieldCursor' = 1
                     /\ Bookkeep(phase, hookExecTotal)
                     /\ Tag([op |-> "Sweep_DetachEdge", obj |-> o, edgeIdx |-> 0, injectFault |-> FALSE])
                     /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags, gcObj>>
                 ELSE
                     /\ k \in {1, 2}
                     /\ LET dst     == IF k = 1 THEN gcObj[o].e1 ELSE gcObj[o].e2
                            isLive  == IF DETACH_ONLY_DEC_LIVE
                                       THEN (dst /= 0) /\ (dst \notin whiteSet) /\ gcObj[dst].marked
                                       ELSE (dst /= 0)
                            nextItem == IF k = 1 THEN o ELSE o + 1
                            nextFld  == IF k = 1 THEN 2 ELSE 1
                        IN IF dst = 0 THEN
                               /\ ~injectFault
                               /\ itemCursor'  = nextItem
                               /\ fieldCursor' = nextFld
                               /\ Bookkeep(phase, hookExecTotal)
                               /\ Tag([op |-> "Sweep_DetachEdge", obj |-> o, edgeIdx |-> k, injectFault |-> FALSE])
                               /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags, gcObj>>
                           ELSE
                               \* 有非空强出边：存活目标精确 rc-- 一次，白目标只清槽
                               /\ (injectFault => faultCount < 2)
                               /\ LET g1 == IF isLive THEN [gcObj EXCEPT ![dst].rc = @ - 1] ELSE gcObj
                                      g2 == IF k = 1 THEN
                                                [g1 EXCEPT ![o] = [@ EXCEPT
                                                    !.e1    = IF CLEAR_DETACHED_EDGE THEN 0 ELSE @,
                                                    !.e1Rel = IF isLive THEN @ + 1 ELSE @]]
                                            ELSE
                                                [g1 EXCEPT ![o] = [@ EXCEPT
                                                    !.e2    = IF CLEAR_DETACHED_EDGE THEN 0 ELSE @,
                                                    !.e2Rel = IF isLive THEN @ + 1 ELSE @]]
                                  IN /\ gcObj' = g2
                                     /\ IF ~injectFault THEN
                                            /\ itemCursor'  = nextItem
                                            /\ fieldCursor' = nextFld
                                            /\ Bookkeep(phase, hookExecTotal)
                                            /\ Tag([op |-> "Sweep_DetachEdge", obj |-> o, edgeIdx |-> k, injectFault |-> FALSE])
                                            /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags>>
                                        ELSE IF faultCount = 0 THEN
                                            /\ faultCount'   = 1
                                            /\ teardownMode' = "FaultTeardown"
                                            /\ itemCursor'   = IF RESUME_FROM_CURSOR /\ CLEAR_DETACHED_EDGE THEN nextItem ELSE o
                                            /\ fieldCursor'  = IF RESUME_FROM_CURSOR /\ CLEAR_DETACHED_EDGE THEN nextFld  ELSE k
                                            /\ Bookkeep(phase, hookExecTotal)
                                            /\ Tag([op |-> "Sweep_DetachEdge", obj |-> o, edgeIdx |-> k, injectFault |-> TRUE])
                                            /\ UNCHANGED <<phase, fatalCode, claimedFullCleanup, diags>>
                                        ELSE
                                            /\ faultCount' = 2
                                            /\ IF ESCALATE_SECOND_FAULT THEN
                                                   /\ phase'              = "Fatal"
                                                   /\ fatalCode'          = "FAULT_DURING_TEARDOWN"
                                                   /\ claimedFullCleanup' = FALSE
                                                   /\ diags'              = AppendDiagOnce(diags, "FAULT_DURING_TEARDOWN")
                                                   /\ itemCursor'         = nextItem
                                                   /\ fieldCursor'        = nextFld
                                               ELSE
                                                   /\ itemCursor'         = nextItem
                                                   /\ fieldCursor'        = nextFld
                                                   /\ UNCHANGED <<phase, fatalCode, claimedFullCleanup, diags>>
                                            /\ Bookkeep(phase, hookExecTotal)
                                            /\ Tag([op |-> "Sweep_DetachEdge", obj |-> o, edgeIdx |-> k, injectFault |-> TRUE])
                                            /\ UNCHANGED teardownMode
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, handleTableState, hSlot, hWorkSet,
                   extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed, whiteSet, whiteRcSnap,
                   inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

\* 逐对象逐字段原生 teardown，全部字段完成即提交置 DEAD 并入 pendingFree（next/03 §6.4 #5–#6, K7 §5.2）
Sweep_TeardownField(injectFault, Tag(_)) ==
    /\ phase \in {"S2_2", "S5"}
    /\ subStep = "Teardown"
    /\ IF itemCursor = 5 THEN
           /\ ~injectFault
           /\ subStep'     = "Reset"
           /\ itemCursor'  = 0
           /\ fieldCursor' = 0
           /\ Bookkeep(phase, hookExecTotal)
           /\ Tag([op |-> "Sweep_TeardownField", obj |-> 0, field |-> 0, injectFault |-> FALSE])
           /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags, gcObj, pendingFree>>
       ELSE
           /\ itemCursor \in GcObjs
           /\ UNCHANGED subStep
           /\ LET o == itemCursor
                  f == fieldCursor
              IN IF o \notin whiteSet THEN
                     /\ ~injectFault
                     /\ itemCursor'  = o + 1
                     /\ fieldCursor' = 1
                     /\ Bookkeep(phase, hookExecTotal)
                     /\ Tag([op |-> "Sweep_TeardownField", obj |-> o, field |-> 0, injectFault |-> FALSE])
                     /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags, gcObj, pendingFree>>
                 ELSE
                     /\ f \in 1..GcMaxFields(o)
                     /\ (injectFault => faultCount < 2)
                     /\ LET isLast   == (f = GcMaxFields(o))
                            gExec    == [gcObj EXCEPT ![o].fieldExec[f] = @ + 1]
                            gCommit  == [gExec EXCEPT ![o] = [@ EXCEPT !.alive = FALSE, !.dead = TRUE, !.teardowns = @ + 1]]
                        IN IF ~injectFault THEN
                               /\ IF isLast THEN
                                      /\ gcObj'       = gCommit
                                      /\ pendingFree' = pendingFree \cup {o}
                                      /\ itemCursor'  = o + 1
                                      /\ fieldCursor' = 1
                                  ELSE
                                      /\ gcObj'       = gExec
                                      /\ fieldCursor' = f + 1
                                      /\ UNCHANGED <<pendingFree, itemCursor>>
                               /\ Bookkeep(phase, hookExecTotal + 1)
                               /\ Tag([op |-> "Sweep_TeardownField", obj |-> o, field |-> f, injectFault |-> FALSE])
                               /\ UNCHANGED <<phase, teardownMode, faultCount, fatalCode, claimedFullCleanup, diags>>
                           ELSE IF faultCount = 0 THEN
                               \* 首次故障：完成当前对象剩余字段后再推进（K7-M1 撤回则重置回起点）
                               /\ faultCount'   = 1
                               /\ teardownMode' = "FaultTeardown"
                               /\ IF ~RESUME_FROM_CURSOR THEN
                                      /\ gcObj'       = gExec
                                      /\ itemCursor'  = o
                                      /\ fieldCursor' = 1
                                      /\ UNCHANGED pendingFree
                                  ELSE IF isLast THEN
                                      /\ gcObj'       = gCommit
                                      /\ pendingFree' = pendingFree \cup {o}
                                      /\ itemCursor'  = o + 1
                                      /\ fieldCursor' = 1
                                  ELSE
                                      /\ gcObj'       = gExec
                                      /\ itemCursor'  = o
                                      /\ fieldCursor' = f + 1
                                      /\ UNCHANGED pendingFree
                               /\ Bookkeep(phase, hookExecTotal + 1)
                               /\ Tag([op |-> "Sweep_TeardownField", obj |-> o, field |-> f, injectFault |-> TRUE])
                               /\ UNCHANGED <<phase, fatalCode, claimedFullCleanup, diags>>
                           ELSE
                               \* 二次故障：立即升格 FAULT_DURING_TEARDOWN（未完成对象保持未提交）
                               /\ faultCount' = 2
                               /\ IF ESCALATE_SECOND_FAULT THEN
                                      /\ gcObj'              = gExec
                                      /\ phase'              = "Fatal"
                                      /\ fatalCode'          = "FAULT_DURING_TEARDOWN"
                                      /\ claimedFullCleanup' = FALSE
                                      /\ diags'              = AppendDiagOnce(diags, "FAULT_DURING_TEARDOWN")
                                      /\ UNCHANGED <<pendingFree, itemCursor, fieldCursor>>
                                  ELSE
                                      /\ IF isLast THEN
                                             /\ gcObj'       = gCommit
                                             /\ pendingFree' = pendingFree \cup {o}
                                             /\ itemCursor'  = o + 1
                                             /\ fieldCursor' = 1
                                         ELSE
                                             /\ gcObj'       = gExec
                                             /\ fieldCursor' = f + 1
                                             /\ UNCHANGED <<pendingFree, itemCursor>>
                                      /\ UNCHANGED <<phase, fatalCode, claimedFullCleanup, diags>>
                               /\ Bookkeep(phase, hookExecTotal + 1)
                               /\ Tag([op |-> "Sweep_TeardownField", obj |-> o, field |-> f, injectFault |-> TRUE])
                               /\ UNCHANGED teardownMode
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, handleTableState, hSlot, hWorkSet,
                   extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed, whiteSet, whiteRcSnap,
                   inFinalizer, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

Sweep_ResetFlags(Tag(_)) ==
    /\ phase \in {"S2_2", "S5"}
    /\ subStep = "Reset"
    /\ gcObj'       = [o \in GcObjs |-> [gcObj[o] EXCEPT !.marked = FALSE]]
    /\ inFinalizer' = FALSE
    /\ whiteSet'    = {}
    /\ whiteRcSnap' = [o \in GcObjs |-> 0]
    /\ subStep'     = "None"
    /\ fieldCursor' = 0
    /\ IF phase = "S2_2" THEN
           /\ phase'      = "S2_3"
           /\ itemCursor' = 2
       ELSE
           /\ phase'      = "S6"
           /\ itemCursor' = 0
    /\ Bookkeep(phase, hookExecTotal)
    /\ Tag([op |-> "Sweep_ResetFlags"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, teardownMode, faultCount, fatalCode,
                   claimedFullCleanup, diags, handleTableState, hSlot, hWorkSet, extraOps,
                   handleOpLog, tlsSlot, rootsActive, domainSealed, pendingFree, freedObjs,
                   step22Ran, hadResidualAtS5, arenaTableMeta>>

\* -------------------------------------------------------------------------
\* 第 2.3 步：@tls static 逆初始化序先封闭再析构（2 -> 1）
\* -------------------------------------------------------------------------
S2_3_SealAndDropTls(injectFault, Tag(_)) ==
    /\ phase = "S2_3"
    /\ itemCursor \in TlsIds
    /\ LET t   == itemCursor
           dst == tlsSlot[t].edgeToGc
       IN /\ (injectFault => faultCount < 2)
          /\ LET newGc == IF dst /= 0 THEN [gcObj EXCEPT ![dst].rc = @ - 1] ELSE gcObj
                 newTlsDone == [tlsSlot EXCEPT ![t] =
                                 [@ EXCEPT !.state = "Destroyed", !.destroys = @ + 1, !.edgeToGc = 0]]
                 newTlsSeal == [tlsSlot EXCEPT ![t] =
                                 [@ EXCEPT !.state = "Sealed", !.edgeToGc = 0]]
             IN IF ~injectFault THEN
                    /\ tlsSlot' = newTlsDone
                    /\ gcObj'   = newGc
                    /\ IF t = 2 THEN /\ itemCursor' = 1 /\ UNCHANGED phase
                       ELSE /\ phase' = "S3" /\ itemCursor' = 0
                    /\ Bookkeep("S2_3", hookExecTotal + 1)
                    /\ Tag([op |-> "S2_3_SealAndDropTls", tlsId |-> t, injectFault |-> FALSE])
                    /\ UNCHANGED <<teardownMode, faultCount, fatalCode, claimedFullCleanup, diags>>
                ELSE IF faultCount = 0 THEN
                    /\ tlsSlot'      = newTlsDone
                    /\ gcObj'        = newGc
                    /\ faultCount'   = 1
                    /\ teardownMode' = "FaultTeardown"
                    /\ IF ~RESUME_FROM_CURSOR THEN
                           /\ itemCursor' = 2
                           /\ UNCHANGED phase
                       ELSE IF t = 2 THEN
                           /\ itemCursor' = 1
                           /\ UNCHANGED phase
                       ELSE
                           /\ phase' = "S3" /\ itemCursor' = 0
                    /\ Bookkeep("S2_3", hookExecTotal + 1)
                    /\ Tag([op |-> "S2_3_SealAndDropTls", tlsId |-> t, injectFault |-> TRUE])
                    /\ UNCHANGED <<fatalCode, claimedFullCleanup, diags>>
                ELSE
                    /\ faultCount' = 2
                    /\ gcObj'      = newGc
                    /\ IF ESCALATE_SECOND_FAULT THEN
                           /\ tlsSlot'            = newTlsSeal
                           /\ phase'              = "Fatal"
                           /\ fatalCode'          = "FAULT_DURING_TEARDOWN"
                           /\ claimedFullCleanup' = FALSE
                           /\ diags'              = AppendDiagOnce(diags, "FAULT_DURING_TEARDOWN")
                           /\ UNCHANGED itemCursor
                       ELSE
                           /\ tlsSlot' = newTlsDone
                           /\ IF t = 2 THEN /\ itemCursor' = 1 /\ UNCHANGED phase
                              ELSE /\ phase' = "S3" /\ itemCursor' = 0
                           /\ UNCHANGED <<fatalCode, claimedFullCleanup, diags>>
                    /\ Bookkeep("S2_3", hookExecTotal + 1)
                    /\ Tag([op |-> "S2_3_SealAndDropTls", tlsId |-> t, injectFault |-> TRUE])
                    /\ UNCHANGED teardownMode
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, subStep, fieldCursor, handleTableState,
                   hSlot, hWorkSet, extraOps, handleOpLog, rootsActive, domainSealed,
                   whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

\* -------------------------------------------------------------------------
\* 第 3、4、5、6、7 步（第 3、4、6、7 步绝不运行用户代码）
\* -------------------------------------------------------------------------
S3_UnregisterRoots(Tag(_)) ==
    /\ phase = "S3"
    /\ rootsActive' = FALSE
    /\ phase'       = "S4"
    /\ Bookkeep("S3", hookExecTotal)
    /\ Tag([op |-> "S3_UnregisterRoots"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, claimedFullCleanup, diags,
                   handleTableState, hSlot, hWorkSet, extraOps, handleOpLog, tlsSlot,
                   domainSealed, gcObj, whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs,
                   step22Ran, hadResidualAtS5, arenaTableMeta>>

S4_SealDomain(Tag(_)) ==
    /\ phase = "S4"
    /\ domainSealed' = TRUE
    /\ phase'        = "S5"
    /\ subStep'      = "None"
    /\ Bookkeep("S4", hookExecTotal)
    /\ Tag([op |-> "S4_SealDomain"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, itemCursor, fieldCursor, teardownMode,
                   faultCount, fatalCode, claimedFullCleanup, diags, handleTableState,
                   hSlot, hWorkSet, extraOps, handleOpLog, tlsSlot, rootsActive, gcObj,
                   whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5, arenaTableMeta>>

S5_Dispatch(Tag(_)) ==
    /\ phase = "S5"
    /\ subStep = "None"
    /\ LET M == ReachClosure(gcObj, RetainedHandleRoots)
           W == { o \in GcObjs : gcObj[o].alive /\ ~gcObj[o].dead /\ o \notin M }
       IN /\ hadResidualAtS5' = (W /= {})
          /\ IF policy = "rc_only_release" THEN
                 \* Release 空操作：不标记、不报诊断、不拆边、不析构（A10 受控例外）
                 /\ phase' = "S6"
                 /\ Bookkeep("S5", hookExecTotal)
                 /\ Tag([op |-> "S5_Dispatch"])
                 /\ UNCHANGED <<subStep, gcObj, whiteSet, whiteRcSnap, inFinalizer, diags>>
             ELSE IF policy = "rc_only_debug" THEN
                 IF W /= {} THEN
                     /\ gcObj'       = [o \in GcObjs |-> [gcObj[o] EXCEPT !.marked = (o \in M)]]
                     /\ whiteSet'    = W
                     /\ whiteRcSnap' = [o \in GcObjs |-> gcObj[o].rc]
                     /\ inFinalizer' = TRUE
                     /\ subStep'     = "WeakInval"
                     /\ diags'       = IF REPORT_RC_ONLY_CYCLE_LEAK
                                       THEN AppendDiagOnce(diags, "GC_CYCLE_LEAK_DETECTED")
                                       ELSE diags
                     /\ Bookkeep("S5", hookExecTotal)
                     /\ Tag([op |-> "S5_Dispatch"])
                     /\ UNCHANGED phase
                 ELSE
                     /\ phase' = "S6"
                     /\ Bookkeep("S5", hookExecTotal)
                     /\ Tag([op |-> "S5_Dispatch"])
                     /\ UNCHANGED <<subStep, gcObj, whiteSet, whiteRcSnap, inFinalizer, diags>>
             ELSE
                 \* cyclic 模式
                 IF W /= {} THEN
                     /\ gcObj'       = [o \in GcObjs |-> [gcObj[o] EXCEPT !.marked = (o \in M)]]
                     /\ whiteSet'    = W
                     /\ whiteRcSnap' = [o \in GcObjs |-> gcObj[o].rc]
                     /\ inFinalizer' = TRUE
                     /\ subStep'     = "WeakInval"
                     /\ Bookkeep("S5", hookExecTotal)
                     /\ Tag([op |-> "S5_Dispatch"])
                     /\ UNCHANGED <<phase, diags>>
                 ELSE
                     /\ phase' = "S6"
                     /\ Bookkeep("S5", hookExecTotal)
                     /\ Tag([op |-> "S5_Dispatch"])
                     /\ UNCHANGED <<subStep, gcObj, whiteSet, whiteRcSnap, inFinalizer, diags>>
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, itemCursor, fieldCursor, teardownMode,
                   faultCount, fatalCode, claimedFullCleanup, handleTableState, hSlot,
                   hWorkSet, extraOps, handleOpLog, tlsSlot, rootsActive, domainSealed,
                   pendingFree, freedObjs, step22Ran, arenaTableMeta>>

S6_DrainPendingFree(Tag(_)) ==
    /\ phase = "S6"
    /\ freedObjs'   = freedObjs \cup pendingFree
    /\ pendingFree' = {}
    /\ phase'       = "S7"
    /\ Bookkeep("S6", hookExecTotal)
    /\ Tag([op |-> "S6_DrainPendingFree"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, claimedFullCleanup, diags,
                   handleTableState, hSlot, hWorkSet, extraOps, handleOpLog, tlsSlot,
                   rootsActive, domainSealed, gcObj, whiteSet, whiteRcSnap, inFinalizer, step22Ran,
                   hadResidualAtS5, arenaTableMeta>>

S7_ReleaseMetadata(Tag(_)) ==
    /\ phase = "S7"
    /\ LET hasRetained == \E h \in Handles : hSlot[h].state = "Retained"
           retReachesArena == (hSlot[2].state = "Retained" /\ h2ReachesArena)
           anyLiveGc == \E o \in GcObjs : gcObj[o].alive /\ ~gcObj[o].dead
       IN /\ handleTableState'   = IF hasRetained THEN "MetadataRetained" ELSE "MetadataReleased"
          /\ arenaTableMeta'     = IF retReachesArena THEN "Retained" ELSE "Released"
          /\ claimedFullCleanup' = (~hasRetained /\ ~anyLiveGc)
          /\ phase'              = "Done"
    /\ Bookkeep("S7", hookExecTotal)
    /\ Tag([op |-> "S7_ReleaseMetadata"])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, diags, hSlot, hWorkSet, extraOps,
                   handleOpLog, tlsSlot, rootsActive, domainSealed, gcObj, whiteSet, whiteRcSnap,
                   inFinalizer, pendingFree, freedObjs, step22Ran, hadResidualAtS5>>

\* -------------------------------------------------------------------------
\* 句柄查询探针（检验 Destroying / Drained 语义与表头有效防 UAF）
\* -------------------------------------------------------------------------
ProbeHandleOp(h, Tag(_)) ==
    /\ h \in Handles
    /\ phase \in {"S2_1", "S2_2", "S2_3", "S5"}
    /\ LET tagKey == IF phase = "S2_1" THEN "probe_s21" ELSE "probe_drained"
       IN /\ tagKey \notin extraOps
          /\ (phase = "S2_1" => (handleTableState = "Destroying" /\ hSlot[1].state = "Released" /\ h = 1))
          /\ (phase /= "S2_1" => (h = 2))
          /\ extraOps' = extraOps \cup {tagKey}
          /\ handleOpLog' =
                IF handleTableState = "MetadataReleased" THEN "UAF_BUG"
                ELSE IF handleTableState = "Drained" THEN
                    IF CHECK_DRAINED_BEFORE_ACCESS THEN DRAINED_PROBE_RESULT
                    ELSE IF hSlot[h].state = "Released" THEN "UAF_BUG" ELSE "Invalid"
                ELSE IF hSlot[h].state = "Live" THEN "OK"
                ELSE IF ~CHECK_DRAINED_BEFORE_ACCESS /\ hSlot[h].state = "Released" THEN "UAF_BUG"
                ELSE "Invalid"
          /\ Bookkeep(phase, hookExecTotal)
          /\ Tag([op |-> "ProbeHandleOp", handle |-> h])
    /\ UNCHANGED <<policy, initTopo, h2ReachesArena, phase, subStep, itemCursor, fieldCursor,
                   teardownMode, faultCount, fatalCode, claimedFullCleanup, diags,
                   handleTableState, hSlot, hWorkSet, tlsSlot, rootsActive, domainSealed,
                   gcObj, whiteSet, whiteRcSnap, inFinalizer, pendingFree, freedObjs, step22Ran,
                   hadResidualAtS5, arenaTableMeta>>

TerminatedStutter(Tag(_)) ==
    /\ phase \in {"Done", "Fatal"}
    /\ Tag([op |-> "TerminatedStutter"])
    /\ UNCHANGED vars

\* -------------------------------------------------------------------------
\* 单一真值转移算子（基准 Spec 与 Trace 模块共用）
\* -------------------------------------------------------------------------
ProgressNextWith(Tag(_)) ==
    \/ EnterS2_1(Tag)
    \/ S2_1_StartItem(Tag)
    \/ \E f \in BOOLEAN : S2_1_DropField(f, Tag)
    \/ S2_1_CommitItem(Tag)
    \/ S2_1_HookTempGuardGet(Tag)
    \/ \E h \in Handles : S2_1_GuardRelease(h, Tag)
    \/ \E m \in {"pending_h3", "done_h1"} : S2_1_CascadeDropHandle(m, Tag)
    \/ S2_1_FinishToDrained(Tag)
    \/ S2_2_MarkAndFreeze(Tag)
    \/ Sweep_InvalidateWeak(Tag)
    \/ \E f \in BOOLEAN : Sweep_DetachEdge(f, Tag)
    \/ \E f \in BOOLEAN : Sweep_TeardownField(f, Tag)
    \/ Sweep_ResetFlags(Tag)
    \/ \E f \in BOOLEAN : S2_3_SealAndDropTls(f, Tag)
    \/ S3_UnregisterRoots(Tag)
    \/ S4_SealDomain(Tag)
    \/ S5_Dispatch(Tag)
    \/ S6_DrainPendingFree(Tag)
    \/ S7_ReleaseMetadata(Tag)
    \/ \E h \in Handles : ProbeHandleOp(h, Tag)

NextWith(Tag(_)) ==
    \/ ProgressNextWith(Tag)
    \/ TerminatedStutter(Tag)

NoTag(ev) == TRUE
ProgressNext == ProgressNextWith(NoTag)
Next         == NextWith(NoTag)

Spec == Init /\ [][Next]_vars /\ WF_vars(ProgressNext)

\* -------------------------------------------------------------------------
\* 11 条核心安全不变量 + TypeOK + 活性
\* -------------------------------------------------------------------------
Inv_NoDoubleDestroy ==
    /\ \A h \in Handles : hSlot[h].destroys <= 1 /\ hSlot[h].genBumps <= 1
    /\ \A t \in TlsIds  : tlsSlot[t].destroys <= 1
    /\ \A o \in GcObjs  : gcObj[o].teardowns <= 1

Inv_NoRedo ==
    /\ \A h \in Handles : \A f \in 1..HandleMaxFields(h) : hSlot[h].fieldExec[f] <= 1
    /\ \A o \in GcObjs  : \A f \in 1..GcMaxFields(o)     : gcObj[o].fieldExec[f] <= 1

Inv_NoSkip ==
    (phase /= "Fatal") =>
        /\ (handleTableState \in {"Drained", "MetadataReleased", "MetadataRetained"} =>
                \A h \in Handles :
                    /\ hSlot[h].state \in {"Released", "Retained"}
                    /\ (hSlot[h].state = "Released" =>
                            \A f \in 1..HandleMaxFields(h) : hSlot[h].fieldExec[f] = 1))
        /\ (phase \in {"S3", "S4", "S5", "S6", "S7", "Done"} =>
                \A t \in TlsIds : tlsSlot[t].state = "Destroyed")
        /\ ((phase \in {"S6", "S7", "Done"} /\ policy \in {"cyclic", "rc_only_debug"}) =>
                \A o \in GcObjs :
                    o \notin ReachClosure(gcObj, RetainedHandleRoots) =>
                        (\A f \in 1..GcMaxFields(o) : gcObj[o].fieldExec[f] = 1))

Inv_WorkSetMonotone ==
    /\ Cardinality(hWorkSet) <= prevWorkSetSize
    /\ \A h \in hWorkSet : hSlot[h].state \in {"Live", "Deferred"}
    /\ (handleTableState \in {"Drained", "MetadataReleased", "MetadataRetained"} => hWorkSet = {})

Inv_SecondFaultFatal ==
    /\ (faultCount = 2) <=> (phase = "Fatal" /\ fatalCode = "FAULT_DURING_TEARDOWN")
    /\ (phase = "Fatal" => (~claimedFullCleanup /\ "FAULT_DURING_TEARDOWN" \in SeqRange(diags)))
    /\ (faultCount = 1 => teardownMode = "FaultTeardown")

Inv_NoDoubleRelease ==
    /\ \A o \in GcObjs : gcObj[o].e1Rel <= 1 /\ gcObj[o].e2Rel <= 1
    \* 所有非白集合存活对象的步进 rc 恒等于实际活入度（清槽遗漏或重复 release 立即变红）
    /\ \A o \in GcObjs : (gcObj[o].alive /\ o \notin whiteSet) => gcObj[o].rc = ActualLiveInDeg(o)
    \* 拆边与原生 teardown 期间，半拆边/未提交的白对象对用户代码严格不可观察
    /\ (subStep \in {"Detach", "Teardown"} =>
            \A o \in whiteSet :
                /\ ~gcObj[o].weakAlive
                /\ o \notin ReachClosure(gcObj, ActiveHandleRoots \cup ActiveTlsRoots))

\* next/03 §6.4 #4 第 2 项：指向 W 中对象只清槽、不维护计数，且未提交对象 rc 恒正
Inv_WhiteRcUntouched ==
    /\ \A o \in GcObjs : (gcObj[o].alive /\ ~gcObj[o].dead) => gcObj[o].rc > 0
    /\ \A o \in whiteSet : (gcObj[o].alive /\ ~gcObj[o].dead) => gcObj[o].rc = whiteRcSnap[o]

Inv_SweepClean ==
    (phase /= "Fatal") =>
        /\ ((phase = "S2_3" \/ phase \in {"S6", "S7", "Done"}) =>
                /\ \A o \in GcObjs : ~gcObj[o].marked
                /\ ~inFinalizer
                /\ whiteSet = {})
        /\ ((phase \in {"S6", "S7", "Done"} /\ policy \in {"cyclic", "rc_only_debug"}) =>
                \A o \in GcObjs :
                    o \notin ReachClosure(gcObj, RetainedHandleRoots) =>
                        (gcObj[o].dead /\ ~gcObj[o].alive))

Inv_DrainedSafe ==
    /\ handleOpLog /= "UAF_BUG"
    /\ handleOpLog \in {"NONE", "Invalid"}
    /\ (phase \in {"S2_2", "S2_3", "S3", "S4", "S5", "S6"} => handleTableState = "Drained")

Inv_NoUserCodeInSteps3467 ==
    (lastActionPhase \in {"S3", "S4", "S6", "S7"}) => (hookExecTotal = prevHookExecTotal)

Inv_RetainedTable ==
    /\ ((\E h \in Handles : hSlot[h].state = "Retained") =>
            "HANDLE_DESTROY_WITH_LIVE_GUARD" \in SeqRange(diags))
    /\ (phase = "Done" =>
            LET hasRet == \E h \in Handles : hSlot[h].state = "Retained"
                retArena == (hSlot[2].state = "Retained" /\ h2ReachesArena)
            IN /\ (hasRet => handleTableState = "MetadataRetained" /\ ~claimedFullCleanup)
               /\ (~hasRet => handleTableState = "MetadataReleased")
               /\ (arenaTableMeta = IF retArena THEN "Retained" ELSE "Released"))

Inv_RcOnlyDispatch ==
    /\ (policy \in {"rc_only_debug", "rc_only_release"} => ~step22Ran)
    /\ ((policy = "rc_only_debug" /\ phase \in {"S6", "S7", "Done"} /\ hadResidualAtS5) =>
            "GC_CYCLE_LEAK_DETECTED" \in SeqRange(diags))
    /\ (policy = "rc_only_release" =>
            /\ "GC_CYCLE_LEAK_DETECTED" \notin SeqRange(diags)
            /\ \A o \in GcObjs : gcObj[o].teardowns = 0 /\ ~gcObj[o].dead)

TypeOK ==
    /\ policy \in Policies
    /\ initTopo \in Topologies
    /\ h2ReachesArena \in BOOLEAN
    /\ phase \in {"S2_1", "S2_2", "S2_3", "S3", "S4", "S5", "S6", "S7", "Done", "Fatal"}
    /\ subStep \in {"None", "Mark", "WeakInval", "Detach", "Teardown", "Reset"}
    /\ itemCursor \in 0..5
    /\ fieldCursor \in 0..3
    /\ teardownMode \in {"NormalEnd", "FaultTeardown"}
    /\ faultCount \in 0..2
    /\ fatalCode \in {"NONE", "FAULT_DURING_TEARDOWN"}
    /\ claimedFullCleanup \in BOOLEAN
    /\ lastActionPhase \in {"Init", "S2_1", "S2_2", "S2_3", "S3", "S4", "S5", "S6", "S7", "Done", "Fatal"}
    /\ hookExecTotal \in Nat
    /\ prevHookExecTotal \in Nat
    /\ handleTableState \in {"Active", "Destroying", "Drained", "MetadataReleased", "MetadataRetained"}
    /\ hWorkSet \subseteq Handles
    /\ prevWorkSetSize \in 0..3
    /\ handleOpLog \in {"NONE", "OK", "Invalid", "UAF_BUG"}
    /\ rootsActive \in BOOLEAN
    /\ domainSealed \in BOOLEAN
    /\ whiteSet \subseteq GcObjs
    /\ whiteRcSnap \in [GcObjs -> Nat]
    /\ inFinalizer \in BOOLEAN
    /\ pendingFree \subseteq GcObjs
    /\ freedObjs \subseteq GcObjs
    /\ step22Ran \in BOOLEAN
    /\ hadResidualAtS5 \in BOOLEAN
    /\ arenaTableMeta \in {"Active", "Released", "Retained"}

\* 活性：在弱公平性下必然终止（配合 Inv_SecondFaultFatal，0/1 次故障必然抵达第 7 步完成态 Done）
Prop_EventuallyTerminates == <>(phase \in {"Done", "Fatal"})

=============================================================================
