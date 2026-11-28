---------------------------- MODULE GcRcGuard ----------------------------
(***************************************************************************)
(* Jenny S2.4 / S2.5 托管堆协议形式化模型：                                   *)
(*   - 统一引用计数 rc、own 零计数移交、rc==0 迭代级联销毁（next/03 §2.2/§4） *)
(*   - RC_MAX 溢出原子回滚报 REFCOUNT_OVERFLOW（M-V4-01）                    *)
(*   - C15 按需弱侧表、内建 null、观测规范化与代际饱和退役（next/03 §5）      *)
(*   - 共享路径末个 gc 对象 O（引理 W）KA 保活 + KB 读写互斥与回滚（§8.6）   *)
(*   - 可空窄化 M-K3-06（W2-3）与 *g = rhs 原位整值覆写（core/02 §2.3.1）    *)
(*   - v0.2 实施口径 W2-2：一律执行 KA/KB，不做 E-2/E-3 静态消除             *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    ObjIds,         \* 有界托管对象逻辑 ID 集合（如 {1, 2}）
    Slots,          \* 栈根强引用槽位集合（如 {1, 2}）
    WeakEntries,    \* 按需弱侧表槽位集合（如 {1}）
    WeakSlots,      \* 弱引用局部槽位集合（如 {1, 2}）
    GenMax,         \* 弱表项最大代际号（饱和即退役，如 2）
    MaxGuards,      \* 隐式守卫栈最大深度（如 2）
    RC_MAX,         \* 小世界引用计数上限（如 4）
    KB_READ_MAX     \* 小世界 KB 读计数上限（如 2）

VARIABLES
    objState,       \* [ObjIds -> {"Free", "Alive", "Dead"}]
    rc,             \* [ObjIds -> Nat]（步进维护，不按公式派算）
    child,          \* [ObjIds -> ObjIds \cup {0}]（对象内强 gc? 子字段）
    optVal,         \* [ObjIds -> {0, 1}]（对象内可空非 gc 载荷，0=null, 1=some）
    slots,          \* [Slots -> ObjIds \cup {0}]（栈根强引用）
    weakTable,      \* [WeakEntries -> [obj, gen, retired]]
    weakSlots,      \* [WeakSlots -> [idx, gen, ghostObj, ghostAlive]]
    guards,         \* Seq([obj, mode, hasKa])（LIFO 隐式守卫栈）
    kbReaders,      \* [ObjIds -> 0..KB_READ_MAX]
    kbWriter,       \* [ObjIds -> BOOLEAN]
    lastFault,      \* "NONE" | "REFCOUNT_OVERFLOW" | "RUNTIME_BORROW_VIOLATION" | "BORROW_COUNT_OVERFLOW"
    rwConflict      \* BOOLEAN（基准恒为 FALSE；仅写检查点失守时置 TRUE）

vars == <<objState, rc, child, optVal, slots, weakTable, weakSlots,
          guards, kbReaders, kbWriter, lastFault, rwConflict>>

protoVars == <<objState, rc, child, optVal, slots, weakTable, weakSlots,
               guards, kbReaders, kbWriter>>

NULL_OBJ == 0
NULL_WEAK_IDX == 0
NULL_WEAK == [idx |-> 0, gen |-> 0, ghostObj |-> 0, ghostAlive |-> FALSE]

GuardModes == {"Read", "Write", "Narrow"}
FaultCodes == {"NONE", "REFCOUNT_OVERFLOW", "RUNTIME_BORROW_VIOLATION", "BORROW_COUNT_OVERFLOW"}

\* ---------------------------------------------------------------------------
\* 五刀撤回变异锚点（M1–M5，各在本文恰好出现 1 次，供 formal/tla/mutations.json 替换）
\* ---------------------------------------------------------------------------

\* [M1 锚点] 基准对齐 W2-2：v0.2 一律执行 KA 保活增计；M1 置 FALSE 撤回 KA
USE_KA_RETAIN == TRUE

\* [M2 锚点] KB 写路径冲突检查；M2 改为 TRUE 撤回写路径 KB 互斥
KbWriteAllowed(o) == ~kbWriter[o] /\ kbReaders[o] = 0

\* [M3 锚点] KB 冲突/溢出时回滚已递增的 KA 计数；M3 改为不回滚遗留幽灵 rc
RollbackKaOnKbFail(rcAfterKa, o) == [rcAfterKa EXCEPT ![o] = @ - 1]

\* [M4 锚点] Retain / 升级 / KA 增计的 RC_MAX 上限检查；M4 改为 TRUE 撤回上限保护
CanRetain(o) == rc[o] < RC_MAX

\* [M5 锚点] 对象销毁时弱表代际推进与饱和退役（M-V4-02）；M5 改为不推进 gen（引发 ABA）
NextWeakGen(g) == IF g < GenMax THEN [gen |-> g + 1, retired |-> FALSE] ELSE [gen |-> g, retired |-> TRUE]

\* ---------------------------------------------------------------------------
\* 辅助算子
\* ---------------------------------------------------------------------------

MinOf(S) == CHOOSE x \in S : \A y \in S : x <= y

WeakEntryValid(w) ==
    w.idx /= NULL_WEAK_IDX /\ weakTable[w.idx].obj /= NULL_OBJ /\ weakTable[w.idx].gen = w.gen

NormWeak(w) ==
    IF w.idx = NULL_WEAK_IDX \/ WeakEntryValid(w) THEN w ELSE NULL_WEAK

KbConflict(o, mode) ==
    IF mode = "Write" THEN ~KbWriteAllowed(o) ELSE kbWriter[o]

KbReadFull(o, mode) ==
    (mode \in {"Read", "Narrow"}) /\ ~kbWriter[o] /\ kbReaders[o] >= KB_READ_MAX

\* 归零与级联析构（next/03 §4.2–§4.3）：先失效弱表项与 ghostAlive，再置 Dead 并级联断子边
RECURSIVE CascadeStep(_, _, _, _, _, _, _)
CascadeStep(st, r, ch, ov, wt, ws, target) ==
    IF target = NULL_OBJ \/ st[target] /= "Alive" THEN
        [st |-> st, r |-> r, ch |-> ch, ov |-> ov, wt |-> wt, ws |-> ws]
    ELSE
        LET newRc == r[target] - 1 IN
        IF newRc > 0 THEN
            [st |-> st, r |-> [r EXCEPT ![target] = newRc], ch |-> ch, ov |-> ov, wt |-> wt, ws |-> ws]
        ELSE
            LET wt1 == [e \in WeakEntries |->
                          IF wt[e].obj = target
                          THEN LET ng == NextWeakGen(wt[e].gen)
                               IN  [obj |-> NULL_OBJ, gen |-> ng.gen, retired |-> ng.retired]
                          ELSE wt[e]]
                ws1 == [k \in WeakSlots |->
                          IF ws[k].ghostObj = target
                          THEN [ws[k] EXCEPT !.ghostObj = NULL_OBJ, !.ghostAlive = FALSE]
                          ELSE ws[k]]
                nextChild == ch[target]
                st1 == [st EXCEPT ![target] = "Dead"]
                r1  == [r  EXCEPT ![target] = 0]
                ch1 == [ch EXCEPT ![target] = NULL_OBJ]
                ov1 == [ov EXCEPT ![target] = 0]
            IN CascadeStep(st1, r1, ch1, ov1, wt1, ws1, nextChild)

\* 后备追踪白集合计算（next/03 §6.4，模型闭环用）
DirectRoots ==
    ({slots[s] : s \in Slots} \cup {guards[i].obj : i \in 1..Len(guards)}) \ {NULL_OBJ}

StepReach(S) ==
    S \cup ({child[o] : o \in S} \ {NULL_OBJ})

Reachable == StepReach(StepReach(DirectRoots))

WhiteSet == {o \in ObjIds : objState[o] = "Alive" /\ o \notin Reachable}

\* ---------------------------------------------------------------------------
\* 初始状态
\* ---------------------------------------------------------------------------

Init ==
    /\ objState   = [o \in ObjIds |-> "Free"]
    /\ rc         = [o \in ObjIds |-> 0]
    /\ child      = [o \in ObjIds |-> NULL_OBJ]
    /\ optVal     = [o \in ObjIds |-> 0]
    /\ slots      = [s \in Slots |-> NULL_OBJ]
    /\ weakTable  = [e \in WeakEntries |-> [obj |-> NULL_OBJ, gen |-> 1, retired |-> FALSE]]
    /\ weakSlots  = [w \in WeakSlots |-> NULL_WEAK]
    /\ guards     = <<>>
    /\ kbReaders  = [o \in ObjIds |-> 0]
    /\ kbWriter   = [o \in ObjIds |-> FALSE]
    /\ lastFault  = "NONE"
    /\ rwConflict = FALSE

\* ---------------------------------------------------------------------------
\* 原子动作（对应设计卡 §0.3.3 动作全集）
\* ---------------------------------------------------------------------------

\* 1. 分配托管对象：new gc Node { child: null, opt_val: 1 }（opt_val 可经 WriteInPlace 写为 0/1）
Alloc(s) ==
    /\ lastFault = "NONE"
    /\ slots[s] = NULL_OBJ
    /\ \E o \in ObjIds : objState[o] = "Free"
    /\ LET o == MinOf({x \in ObjIds : objState[x] = "Free"}) IN
       /\ objState' = [objState EXCEPT ![o] = "Alive"]
       /\ rc'       = [rc       EXCEPT ![o] = 1]
       /\ child'    = [child    EXCEPT ![o] = NULL_OBJ]
       /\ optVal'   = [optVal   EXCEPT ![o] = 1]
       /\ slots'    = [slots    EXCEPT ![s] = o]
       /\ lastFault' = "NONE"
       /\ UNCHANGED <<weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>

\* 2. 复制强引用（含 RC_MAX 溢出原子回滚）
Retain(src, dst) ==
    /\ lastFault = "NONE"
    /\ slots[src] /= NULL_OBJ
    /\ slots[dst] = NULL_OBJ
    /\ LET o == slots[src] IN
       IF CanRetain(o) THEN
           /\ rc'        = [rc    EXCEPT ![o] = @ + 1]
           /\ slots'     = [slots EXCEPT ![dst] = o]
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<objState, child, optVal, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>
       ELSE
           /\ lastFault' = "REFCOUNT_OVERFLOW"
           /\ UNCHANGED <<protoVars, rwConflict>>

\* 3. own 零计数移交（rc 净零变化）
MoveOwn(src, dst) ==
    /\ lastFault = "NONE"
    /\ src /= dst
    /\ slots[src] /= NULL_OBJ
    /\ slots[dst] = NULL_OBJ
    /\ slots'     = [slots EXCEPT ![dst] = slots[src], ![src] = NULL_OBJ]
    /\ lastFault' = "NONE"
    /\ UNCHANGED <<objState, rc, child, optVal, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>

\* 4. 释放栈槽（归零时先失效弱项再级联释放子边）
ReleaseSlot(s) ==
    /\ lastFault = "NONE"
    /\ slots[s] /= NULL_OBJ
    /\ LET o   == slots[s]
           res == CascadeStep(objState, rc, child, optVal, weakTable, weakSlots, o)
       IN  /\ slots'     = [slots EXCEPT ![s] = NULL_OBJ]
           /\ objState'  = res.st
           /\ rc'        = res.r
           /\ child'     = res.ch
           /\ optVal'    = res.ov
           /\ weakTable' = res.wt
           /\ weakSlots' = res.ws
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<guards, kbReaders, kbWriter, rwConflict>>

\* 5. 覆写强子字段（core/02 §3.1 #7 覆写三步：先 retain 右值 -> 左值 KB 检查失败回滚 -> 写入 -> release 旧值）
OverwriteChild(ownerS, srcS) ==
    /\ lastFault = "NONE"
    /\ slots[ownerS] /= NULL_OBJ
    /\ slots[srcS] /= NULL_OBJ
    /\ LET owner == slots[ownerS]
           newC  == slots[srcS]
           oldC  == child[owner]
       IN  IF ~CanRetain(newC) THEN
               /\ lastFault' = "REFCOUNT_OVERFLOW"
               /\ UNCHANGED <<protoVars, rwConflict>>
           ELSE IF ~KbWriteAllowed(owner) THEN
               \* 第 ① 步临时 retain 在左值 KB 检查失败时同步回滚，protoVars 零残留
               /\ lastFault' = "RUNTIME_BORROW_VIOLATION"
               /\ UNCHANGED <<protoVars, rwConflict>>
           ELSE
               LET rc1 == [rc    EXCEPT ![newC] = @ + 1]
                   ch1 == [child EXCEPT ![owner] = newC]
                   res == CascadeStep(objState, rc1, ch1, optVal, weakTable, weakSlots, oldC)
               IN  /\ objState'   = res.st
                   /\ rc'         = res.r
                   /\ child'      = res.ch
                   /\ optVal'     = res.ov
                   /\ weakTable'  = res.wt
                   /\ weakSlots'  = res.ws
                   /\ rwConflict' = (rwConflict \/ kbReaders[owner] > 0 \/ kbWriter[owner])
                   /\ lastFault'  = "NONE"
                   /\ UNCHANGED <<slots, guards, kbReaders, kbWriter>>

\* 6. 将强子字段置空（owner.child = null）
OverwriteChildNull(ownerS) ==
    /\ lastFault = "NONE"
    /\ slots[ownerS] /= NULL_OBJ
    /\ LET owner == slots[ownerS]
           oldC  == child[owner]
       IN  IF ~KbWriteAllowed(owner) THEN
               /\ lastFault' = "RUNTIME_BORROW_VIOLATION"
               /\ UNCHANGED <<protoVars, rwConflict>>
           ELSE
               LET ch1 == [child EXCEPT ![owner] = NULL_OBJ]
                   res == CascadeStep(objState, rc, ch1, optVal, weakTable, weakSlots, oldC)
               IN  /\ objState'   = res.st
                   /\ rc'         = res.r
                   /\ child'      = res.ch
                   /\ optVal'     = res.ov
                   /\ weakTable'  = res.wt
                   /\ weakSlots'  = res.ws
                   /\ rwConflict' = (rwConflict \/ kbReaders[owner] > 0 \/ kbWriter[owner])
                   /\ lastFault'  = "NONE"
                   /\ UNCHANGED <<slots, guards, kbReaders, kbWriter>>

\* 7. 原位整值/字段覆写（*g = rhs / g.opt_val = v，保地址、rc 与弱表项，走 KB 写检查点）
WriteInPlace(ownerS, newVal) ==
    /\ lastFault = "NONE"
    /\ slots[ownerS] /= NULL_OBJ
    /\ LET owner == slots[ownerS] IN
       IF ~KbWriteAllowed(owner) THEN
           /\ lastFault' = "RUNTIME_BORROW_VIOLATION"
           /\ UNCHANGED <<protoVars, rwConflict>>
       ELSE
           /\ optVal'     = [optVal EXCEPT ![owner] = newVal]
           /\ rwConflict' = (rwConflict \/ kbReaders[owner] > 0 \/ kbWriter[owner])
           /\ lastFault'  = "NONE"
           /\ UNCHANGED <<objState, rc, child, slots, weakTable, weakSlots, guards, kbReaders, kbWriter>>

\* 8. 持写守卫经自身借用写入（next/03 §8.6 #2：不算冲突）
WriteThroughMutGuard(gIdx, newVal) ==
    /\ lastFault = "NONE"
    /\ gIdx \in 1..Len(guards)
    /\ guards[gIdx].mode = "Write"
    /\ LET o == guards[gIdx].obj IN
       /\ objState[o] = "Alive"
       /\ optVal'    = [optVal EXCEPT ![o] = newVal]
       /\ lastFault' = "NONE"
       /\ UNCHANGED <<objState, rc, child, slots, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>

\* 9. 派生弱引用（1:1 复用已有表项或分配未退役空项，不动 rc；写入空弱槽且按序填充避免对称爆炸）
WeakCreate(ws, s) ==
    /\ lastFault = "NONE"
    /\ slots[s] /= NULL_OBJ
    /\ weakSlots[ws].idx = NULL_WEAK_IDX
    /\ (ws = 2 => weakSlots[1].idx /= NULL_WEAK_IDX)
    /\ LET o == slots[s] IN
       IF \E e \in WeakEntries : weakTable[e].obj = o THEN
           LET e == CHOOSE x \in WeakEntries : weakTable[x].obj = o IN
           /\ weakSlots' = [weakSlots EXCEPT ![ws] = [idx |-> e, gen |-> weakTable[e].gen, ghostObj |-> o, ghostAlive |-> TRUE]]
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<objState, rc, child, optVal, slots, weakTable, guards, kbReaders, kbWriter, rwConflict>>
       ELSE
           /\ \E e \in WeakEntries : weakTable[e].obj = NULL_OBJ /\ ~weakTable[e].retired
           /\ LET e == MinOf({x \in WeakEntries : weakTable[x].obj = NULL_OBJ /\ ~weakTable[x].retired}) IN
              /\ weakTable' = [weakTable EXCEPT ![e].obj = o]
              /\ weakSlots' = [weakSlots EXCEPT ![ws] = [idx |-> e, gen |-> weakTable[e].gen, ghostObj |-> o, ghostAlive |-> TRUE]]
              /\ lastFault' = "NONE"
              /\ UNCHANGED <<objState, rc, child, optVal, slots, guards, kbReaders, kbWriter, rwConflict>>

\* 10. 弱引用升级（C15 失效写回规范化；存活时 rc++，触顶 RC_MAX 原子回滚）
WeakUpgrade(ws, dst) ==
    /\ lastFault = "NONE"
    /\ slots[dst] = NULL_OBJ
    /\ LET w == weakSlots[ws] IN
       IF w.idx = NULL_WEAK_IDX THEN
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<protoVars, rwConflict>>
       ELSE IF ~WeakEntryValid(w) THEN
           /\ weakSlots' = [weakSlots EXCEPT ![ws] = NULL_WEAK]
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<objState, rc, child, optVal, slots, weakTable, guards, kbReaders, kbWriter, rwConflict>>
       ELSE
           LET o == weakTable[w.idx].obj IN
           IF CanRetain(o) THEN
               /\ rc'        = [rc    EXCEPT ![o] = @ + 1]
               /\ slots'     = [slots EXCEPT ![dst] = o]
               /\ lastFault' = "NONE"
               /\ UNCHANGED <<objState, child, optVal, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>
           ELSE
               /\ lastFault' = "REFCOUNT_OVERFLOW"
               /\ UNCHANGED <<protoVars, rwConflict>>

\* 11. 弱引用活性探测（只读，不动 rc，失效时执行 C15 规范化）
WeakIsAlive(ws) ==
    /\ lastFault = "NONE"
    /\ weakSlots' = [weakSlots EXCEPT ![ws] = NormWeak(@)]
    /\ lastFault' = "NONE"
    /\ UNCHANGED <<objState, rc, child, optVal, slots, weakTable, guards, kbReaders, kbWriter, rwConflict>>

\* 12. 弱引用 C15 规范化判等（w1 == w2，双方失效槽均写回 NULL_WEAK）
WeakEq(ws1, ws2) ==
    /\ lastFault = "NONE"
    /\ ws1 < ws2
    /\ weakSlots' = [k \in WeakSlots |-> IF k \in {ws1, ws2} THEN NormWeak(weakSlots[k]) ELSE weakSlots[k]]
    /\ lastFault' = "NONE"
    /\ UNCHANGED <<objState, rc, child, optVal, slots, weakTable, guards, kbReaders, kbWriter, rwConflict>>

\* 13 & 14 公共逻辑：在路径末个 gc 对象 o 上按 KA 先于 KB 获取隐式守卫，冲突/溢出回滚 KA
EnterGuardOn(o, mode) ==
    /\ lastFault = "NONE"
    /\ objState[o] = "Alive"
    /\ (mode = "Narrow" => optVal[o] = 1)
    /\ IF USE_KA_RETAIN /\ ~CanRetain(o) THEN
           /\ lastFault' = "REFCOUNT_OVERFLOW"
           /\ UNCHANGED <<protoVars, rwConflict>>
       ELSE IF KbConflict(o, mode) THEN
           LET rcAfterKa == IF USE_KA_RETAIN THEN [rc EXCEPT ![o] = @ + 1] ELSE rc IN
           /\ rc'        = IF USE_KA_RETAIN THEN RollbackKaOnKbFail(rcAfterKa, o) ELSE rcAfterKa
           /\ lastFault' = "RUNTIME_BORROW_VIOLATION"
           /\ UNCHANGED <<objState, child, optVal, slots, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>
       ELSE IF KbReadFull(o, mode) THEN
           LET rcAfterKa == IF USE_KA_RETAIN THEN [rc EXCEPT ![o] = @ + 1] ELSE rc IN
           /\ rc'        = IF USE_KA_RETAIN THEN RollbackKaOnKbFail(rcAfterKa, o) ELSE rcAfterKa
           /\ lastFault' = "BORROW_COUNT_OVERFLOW"
           /\ UNCHANGED <<objState, child, optVal, slots, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>
       ELSE
           /\ Len(guards) < MaxGuards
           /\ (mode = "Narrow" => \A i \in 1..Len(guards) : guards[i].mode /= "Narrow")
           /\ rc'        = IF USE_KA_RETAIN THEN [rc EXCEPT ![o] = @ + 1] ELSE rc
           /\ kbReaders' = IF mode \in {"Read", "Narrow"} THEN [kbReaders EXCEPT ![o] = @ + 1] ELSE kbReaders
           /\ kbWriter'  = IF mode = "Write" THEN [kbWriter EXCEPT ![o] = TRUE] ELSE kbWriter
           /\ guards'    = Append(guards, [obj |-> o, mode |-> mode, hasKa |-> USE_KA_RETAIN])
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<objState, child, optVal, slots, weakTable, weakSlots, rwConflict>>

\* 13. 直接从栈槽进入隐式守卫（单跳共享路径）
EnterGuardFromSlot(s, mode) ==
    /\ slots[s] /= NULL_OBJ
    /\ EnterGuardOn(slots[s], mode)

\* 14. 经两跳共享路径 owner.child 定位末个 gc 对象 O 进入隐式守卫（引理 W）
EnterGuardViaChild(ownerS, mode) ==
    /\ slots[ownerS] /= NULL_OBJ
    /\ child[slots[ownerS]] /= NULL_OBJ
    /\ EnterGuardOn(child[slots[ownerS]], mode)

\* 15. 守卫 LIFO 出栈：先释放 KB，再仅依据 g.hasKa 释放 KA（不另读 USE_KA_RETAIN）
ExitGuard ==
    /\ lastFault = "NONE"
    /\ Len(guards) > 0
    /\ LET g == guards[Len(guards)]
           o == g.obj
       IN  /\ kbReaders' = IF g.mode \in {"Read", "Narrow"} THEN [kbReaders EXCEPT ![o] = @ - 1] ELSE kbReaders
           /\ kbWriter'  = IF g.mode = "Write" THEN [kbWriter EXCEPT ![o] = FALSE] ELSE kbWriter
           /\ guards'    = SubSeq(guards, 1, Len(guards) - 1)
           /\ lastFault' = "NONE"
           /\ IF g.hasKa THEN
                  LET res == CascadeStep(objState, rc, child, optVal, weakTable, weakSlots, o) IN
                  /\ objState'  = res.st
                  /\ rc'        = res.r
                  /\ child'     = res.ch
                  /\ optVal'    = res.ov
                  /\ weakTable' = res.wt
                  /\ weakSlots' = res.ws
                  /\ UNCHANGED <<slots, rwConflict>>
              ELSE
                  /\ UNCHANGED <<objState, rc, child, optVal, slots, weakTable, weakSlots, rwConflict>>

\* 16. 排空 pending_free 物理归还全部尸体（模型内部动作；复用 ID 不复活旧弱槽 ghostAlive）
DrainPendingFree ==
    /\ lastFault = "NONE"
    /\ \E o \in ObjIds : objState[o] = "Dead"
    /\ objState'  = [o \in ObjIds |-> IF objState[o] = "Dead" THEN "Free" ELSE objState[o]]
    /\ lastFault' = "NONE"
    /\ UNCHANGED <<rc, child, optVal, slots, weakTable, weakSlots, guards, kbReaders, kbWriter, rwConflict>>

\* 17. 后备追踪回收不可达强环（模型内部闭环动作，严格按 next/03 §6.4 次序，不入 S2.4/S2.5 向量）
FallbackCollectCycles ==
    /\ lastFault = "NONE"
    /\ WhiteSet /= {}
    /\ LET wt1 == [e \in WeakEntries |->
                     IF weakTable[e].obj \in WhiteSet
                     THEN LET ng == NextWeakGen(weakTable[e].gen)
                          IN  [obj |-> NULL_OBJ, gen |-> ng.gen, retired |-> ng.retired]
                     ELSE weakTable[e]]
           ws1 == [k \in WeakSlots |->
                     IF weakSlots[k].ghostObj \in WhiteSet
                     THEN [weakSlots[k] EXCEPT !.ghostObj = NULL_OBJ, !.ghostAlive = FALSE]
                     ELSE weakSlots[k]]
       IN  /\ objState'  = [o \in ObjIds |-> IF o \in WhiteSet THEN "Dead" ELSE objState[o]]
           /\ rc'        = [o \in ObjIds |->
                              IF o \in WhiteSet THEN 0
                              ELSE rc[o] - Cardinality({w \in WhiteSet : child[w] = o})]
           /\ child'     = [o \in ObjIds |-> IF o \in WhiteSet THEN NULL_OBJ ELSE child[o]]
           /\ optVal'    = [o \in ObjIds |-> IF o \in WhiteSet THEN 0 ELSE optVal[o]]
           /\ weakTable' = wt1
           /\ weakSlots' = ws1
           /\ lastFault' = "NONE"
           /\ UNCHANGED <<slots, guards, kbReaders, kbWriter, rwConflict>>

\* 18. 故障捕获复位（可恢复故障后继续执行下一动作；避免故障态扇出冗余子图）
ClearFault ==
    /\ lastFault /= "NONE"
    /\ lastFault' = "NONE"
    /\ UNCHANGED <<protoVars, rwConflict>>

\* ---------------------------------------------------------------------------
\* 单一真值转移算子（供主模型 Next 与 GcRcGuardTrace!TraceNext 共同复用，零脱节）
\* ---------------------------------------------------------------------------

IgnoreStep(ev) == TRUE

NextWith(Tag(_)) ==
    \/ \E s \in Slots : Alloc(s) /\ Tag([op |-> "Alloc", slot |-> s, initVal |-> 1])
    \/ \E src, dst \in Slots : Retain(src, dst) /\ Tag([op |-> "Retain", srcSlot |-> src, dstSlot |-> dst])
    \/ \E src, dst \in Slots : MoveOwn(src, dst) /\ Tag([op |-> "MoveOwn", srcSlot |-> src, dstSlot |-> dst])
    \/ \E s \in Slots : ReleaseSlot(s) /\ Tag([op |-> "ReleaseSlot", slot |-> s])
    \/ \E oS, sS \in Slots : OverwriteChild(oS, sS) /\ Tag([op |-> "OverwriteChild", ownerSlot |-> oS, srcSlot |-> sS])
    \/ \E oS \in Slots : OverwriteChildNull(oS) /\ Tag([op |-> "OverwriteChildNull", ownerSlot |-> oS])
    \/ \E oS \in Slots, v \in {0, 1} : WriteInPlace(oS, v) /\ Tag([op |-> "WriteInPlace", ownerSlot |-> oS, newVal |-> v])
    \/ \E gi \in 1..MaxGuards, v \in {0, 1} : WriteThroughMutGuard(gi, v) /\ Tag([op |-> "WriteThroughMutGuard", guardIdx |-> gi, newVal |-> v])
    \/ \E ws \in WeakSlots, s \in Slots : WeakCreate(ws, s) /\ Tag([op |-> "WeakCreate", wSlot |-> ws, srcSlot |-> s])
    \/ \E ws \in WeakSlots, dst \in Slots : WeakUpgrade(ws, dst) /\ Tag([op |-> "WeakUpgrade", wSlot |-> ws, dstSlot |-> dst])
    \/ \E ws \in WeakSlots : WeakIsAlive(ws) /\ Tag([op |-> "WeakIsAlive", wSlot |-> ws])
    \/ \E w1, w2 \in WeakSlots : WeakEq(w1, w2) /\ Tag([op |-> "WeakEq", wSlot1 |-> w1, wSlot2 |-> w2])
    \/ \E s \in Slots, m \in GuardModes : EnterGuardFromSlot(s, m) /\ Tag([op |-> "EnterGuardFromSlot", slot |-> s, mode |-> m])
    \/ \E oS \in Slots, m \in GuardModes : EnterGuardViaChild(oS, m) /\ Tag([op |-> "EnterGuardViaChild", ownerSlot |-> oS, mode |-> m])
    \/ (ExitGuard /\ Tag([op |-> "ExitGuard"]))
    \/ (DrainPendingFree /\ Tag([op |-> "DrainPendingFree"]))
    \/ (FallbackCollectCycles /\ Tag([op |-> "FallbackCollectCycles"]))
    \/ (ClearFault /\ Tag([op |-> "ClearFault"]))

Next == NextWith(IgnoreStep)

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* 核心安全不变量与动作性质
\* ---------------------------------------------------------------------------

SlotRefCount(o)  == Cardinality({s \in Slots : slots[s] = o})
ChildEdgeCount(o) == Cardinality({p \in ObjIds : objState[p] = "Alive" /\ child[p] = o})
KaGuardCount(o)  == Cardinality({i \in 1..Len(guards) : guards[i].obj = o /\ guards[i].hasKa})

Inv_GuardNeverDangles ==
    /\ \A i \in 1..Len(guards) : objState[guards[i].obj] = "Alive"
    /\ \A o \in ObjIds : (kbReaders[o] > 0 \/ kbWriter[o]) => objState[o] = "Alive"

Inv_ReadWriteExclusion ==
    /\ ~rwConflict
    /\ \A o \in ObjIds : ~(kbWriter[o] /\ kbReaders[o] > 0)
    /\ \A o \in ObjIds : Cardinality({i \in 1..Len(guards) : guards[i].obj = o /\ guards[i].mode = "Write"}) <= 1
    /\ \A o \in ObjIds : kbReaders[o] = Cardinality({i \in 1..Len(guards) : guards[i].obj = o /\ guards[i].mode \in {"Read", "Narrow"}})
    /\ \A o \in ObjIds : kbWriter[o] <=> (\E i \in 1..Len(guards) : guards[i].obj = o /\ guards[i].mode = "Write")

Inv_NarrowedStillSome ==
    \A i \in 1..Len(guards) :
        guards[i].mode = "Narrow" => (objState[guards[i].obj] = "Alive" /\ optVal[guards[i].obj] = 1)

Inv_RcConservation ==
    \A o \in ObjIds :
        IF objState[o] = "Alive" THEN
            /\ rc[o] = SlotRefCount(o) + ChildEdgeCount(o) + KaGuardCount(o)
            /\ rc[o] >= 1
        ELSE
            /\ rc[o] = 0
            /\ child[o] = NULL_OBJ
            /\ SlotRefCount(o) = 0
            /\ ChildEdgeCount(o) = 0

Inv_RcBounded ==
    \A o \in ObjIds : rc[o] <= RC_MAX

\* 汇总性不变量（真正独立检验故障回滚原子性的是下方动作性质 Prop_FaultAtomic）
Inv_RollbackClean ==
    lastFault /= "NONE" =>
        (Inv_RcConservation /\ Inv_RcBounded /\ Inv_GuardNeverDangles /\ Inv_ReadWriteExclusion)

Inv_WeakUpgradeSafe ==
    \A ws \in WeakSlots :
        LET w == weakSlots[ws] IN
        (w.idx /= NULL_WEAK_IDX /\ WeakEntryValid(w)) =>
            /\ objState[weakTable[w.idx].obj] = "Alive"
            /\ w.ghostAlive
            /\ weakTable[w.idx].obj = w.ghostObj

Inv_WeakTable1to1 ==
    /\ \A e \in WeakEntries :
         weakTable[e].obj /= NULL_OBJ => (~weakTable[e].retired /\ objState[weakTable[e].obj] = "Alive")
    /\ \A o \in ObjIds :
         Cardinality({e \in WeakEntries : weakTable[e].obj = o}) <= 1

TypeOK ==
    /\ objState   \in [ObjIds -> {"Free", "Alive", "Dead"}]
    /\ rc         \in [ObjIds -> Nat]
    /\ child      \in [ObjIds -> ObjIds \cup {NULL_OBJ}]
    /\ optVal     \in [ObjIds -> {0, 1}]
    /\ slots      \in [Slots -> ObjIds \cup {NULL_OBJ}]
    /\ weakTable  \in [WeakEntries -> [obj : ObjIds \cup {NULL_OBJ}, gen : 1..GenMax, retired : BOOLEAN]]
    /\ weakSlots  \in [WeakSlots -> [idx : WeakEntries \cup {NULL_WEAK_IDX}, gen : 0..GenMax, ghostObj : ObjIds \cup {NULL_OBJ}, ghostAlive : BOOLEAN]]
    /\ Len(guards) <= MaxGuards
    /\ \A i \in 1..Len(guards) : guards[i] \in [obj : ObjIds, mode : GuardModes, hasKa : BOOLEAN]
    /\ kbReaders  \in [ObjIds -> 0..KB_READ_MAX]
    /\ kbWriter   \in [ObjIds -> BOOLEAN]
    /\ lastFault  \in FaultCodes
    /\ rwConflict \in BOOLEAN

\* 独立动作性质：任何故障回滚步均必须保持全部协议变量严格 UNCHANGED（零半途脏状态）
Prop_FaultAtomic ==
    [][lastFault' /= "NONE" => UNCHANGED protoVars]_vars

=============================================================================
