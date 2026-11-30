import JennyCore

open JennyCore
open JennyCore.Examples
open JennyCore.Predicates
open JennyCore.HandleBorrow
open JennyCore.GcCycleAudit

private def checkPos
    (name : String)
    (sf : SurfFn)
    (expectedRet : RVal)
    (expectedHeap : List (AllocId × BlockState))
    (initSt : MState := MState.empty) : IO Bool := do
  match runVerified sf initSt with
  | .error msg =>
      IO.println s!"[FAIL] {name}: {msg}"
      return false
  | .ok (rv, heapSnap) =>
      if rv == expectedRet && heapSnap == expectedHeap then
        IO.println s!"[PASS] {name}"
        IO.println s!"       ret  = {reprStr rv}"
        IO.println s!"       heap = {reprStr heapSnap}"
        return true
      else
        IO.println s!"[FAIL] {name}: expected ({reprStr expectedRet}, {reprStr expectedHeap}), got ({reprStr rv}, {reprStr heapSnap})"
        return false

private def checkNeg
    (name : String)
    (sf : SurfFn)
    (expectedDiag : DiagCode)
    (rawFaultOpt : Option (Except MemoryFault (RVal × MState) × MemoryFault) := none) : IO Bool := do
  match compileFn sf with
  | .ok _ =>
      IO.println s!"[FAIL] {name}: expected static rejection {reprStr expectedDiag}, but compiled!"
      return false
  | .error diag =>
      if diag != expectedDiag then
        IO.println s!"[FAIL] {name}: expected {reprStr expectedDiag}, got {reprStr diag}"
        return false
      else
        match rawFaultOpt with
        | none =>
            IO.println s!"[PASS] {name} -> rejected with {reprStr diag}"
            return true
        | some (rawRes, expectedFault) =>
            match rawRes with
            | .error f =>
                if f == expectedFault then
                  IO.println s!"[PASS] {name} -> rejected with {reprStr diag} (bypassed raw Core hits {reprStr f})"
                  return true
                else
                  IO.println s!"[FAIL] {name}: raw Core hit {reprStr f}, expected {reprStr expectedFault}"
                  return false
            | .ok _ =>
                IO.println s!"[FAIL] {name}: raw Core unexpectedly succeeded without fault!"
                return false

def runDefaultSuite : IO Unit := do
  IO.println "========================================================================"
  IO.println "  Jenny Core Memory Model — Lean 4 Formal Verification Prototype Suite  "
  IO.println "========================================================================"
  IO.println ""
  IO.println "--- [1] Positive Suite (VerifiedFn + Fault-Free Execution + Heap Audit) ---"

  let p1 ← checkPos "exPos1_selfOverwrite (x = rebuild(own x, 5))"
    exPos1_selfOverwrite (.vInt 15) [(0, .freed), (1, .freed)]
  let p2 ← checkPos "exPos2_reservedMutPush (v.push(v.len()))"
    exPos2_reservedMutPush (.vInt 20) [(0, .freed), (1, .freed)]
  let p3 ← checkPos "exPos3_blockViewLifo ({ val s = v.as_slice() }; v.push(...))"
    exPos3_blockViewLifo (.vInt 84) [(0, .freed), (1, .freed)]
  let p4a ← checkPos "exPos4_phiJoinDrop (then-branch moves v)"
    (exPos4_phiJoinDrop 1) (.vInt 30) [(0, .freed)]
  let p4b ← checkPos "exPos4_phiJoinDrop (else-branch auto-weaves dropSlot v)"
    (exPos4_phiJoinDrop 0) (.vInt 99) [(0, .freed)]
  let p5 ← checkPos "exPos5_sharedStringRc (implicit retain + s2 = s2 + LIFO RC=0 free)"
    exPos5_sharedStringRc (.vInt 77) [(0, .freed)]
  let p6 ← checkPos "exPos6_legalRetCallerView (Place(p) in Legal(ret) returns live view)"
    exPos6_legalRetCallerView (.vViewHeap 0) [(0, .liveUnique 123)] callerVecState
  let p7 ← checkPos "exPos7_callDoubleRead (f(v, v) read-only borrow + post-call push)"
    exPos7_callDoubleRead (.vInt 70) [(0, .freed), (1, .freed)]

  IO.println ""
  IO.println "--- [2] Negative Suite (Static DiagCode Rejection vs Raw Core MemoryFault) ---"

  let n1 ← checkNeg "exNeg1_implicitMove (val v2 = v1 without own)"
    exNeg1_implicitMove .E0211_IMPLICIT_MOVE_FORBIDDEN
  let n2 ← checkNeg "exNeg2_useAfterOwn (val v2 = own v1; v1.len())"
    exNeg2_useAfterOwn .E0201_USE_AFTER_OWN
    (some (execCoreFn rawNeg2_useAfterOwn MState.empty, .useAfterMove 0))
  let n3 ← checkNeg "exNeg3_pushWhileFrozen (val s = v.as_slice(); v.push(5); *s)"
    exNeg3_pushWhileFrozen .E0202_VIEW_INVALIDATION
    (some (execCoreFn rawNeg3_pushWhileFrozen MState.empty, .danglingViewRead 0))
  let n4 ← checkNeg "exNeg4_returnLocalView (return local Vec.as_slice())"
    exNeg4_returnLocalView .E0207_LOCAL_VIEW_RETURN_ESCAPE
    (some (runRawNeg4AndCallerRead, .danglingViewRead 0))
  let n5a ← checkNeg "exNeg5a_boxView (heap ([]i64) view sealing)"
    exNeg5a_boxView .E0203_VIEW_ESCAPE
  let n5b ← checkNeg "exNeg5b_mutDestViewEscape (mut out = local.as_slice())"
    exNeg5b_mutDestViewEscape .E0203_VIEW_ESCAPE
  let n6a ← checkNeg "exNeg6a_callViewMutConflict (f(mut v, v.as_slice()))"
    exNeg6a_callViewMutConflict .E0202_VIEW_INVALIDATION
  let n6b ← checkNeg "exNeg6b_callDoubleMut (f(mut v, mut v))"
    exNeg6b_callDoubleMut .E0106_READONLY_OR_BORROW_CONFLICT
  let n6c ← checkNeg "exNeg6c_callReadThenOwn (f(v, own v))"
    exNeg6c_callReadThenOwn .E0201_USE_AFTER_OWN

  let allOk :=
    p1 && p2 && p3 && p4a && p4b && p5 && p6 && p7 &&
    n1 && n2 && n3 && n4 && n5a && n5b && n6a && n6b && n6c

  IO.println ""
  if allOk then
    IO.println "========================================================================"
    IO.println "  ALL 17 POSITIVE & NEGATIVE VERIFICATION CHECKS PASSED (0 LEAKS, 0 FAULTS)"
    IO.println "========================================================================"
  else
    IO.println "VERIFICATION SUITE FAILED!"

  IO.println ""
  IO.println "--- [3] F1 Predicate / Combination / DropEff Probes ---"
  let mut f1ok := true
  for (name, bit) in f1Probes do
    if bit then
      IO.println s!"[PASS] {name}"
    else
      IO.println s!"[FAIL] {name}"
      f1ok := false

  IO.println ""
  IO.println "--- [4] F2 Handle / Borrow / rcheck Probes ---"
  let mut f2ok := true
  for (name, bit) in f2Probes do
    if bit then
      IO.println s!"[PASS] {name}"
    else
      IO.println s!"[FAIL] {name}"
      f2ok := false

  IO.println ""
  IO.println "--- [5] Required probe names ---"
  let mut reqOk := true
  for name in requiredF1 do
    if f1Probes.any (fun p => p.1 == name && p.2) then
      IO.println s!"[PASS] required {name}"
    else
      IO.println s!"[MISSING] {name}"
      reqOk := false
  for name in requiredF2 do
    if f2Probes.any (fun p => p.1 == name && p.2) then
      IO.println s!"[PASS] required {name}"
    else
      IO.println s!"[MISSING] {name}"
      reqOk := false

  IO.println ""
  IO.println "--- [6] B2 GC Cycle Audit & Scope Exit Probes ---"
  let b2ok := gcCycleProbes
  for ev in gcCycleAuditVectorEvals do
    IO.println s!"[CASE] {ev.id} ({ev.category}) -> verdict={ev.expectedVerdict} balanced={ev.allBalanced} faults={ev.scopeFaults.length}"
  if b2ok then
    IO.println s!"[PASS] gcCycleProbes ({gcCycleAuditVectorEvals.length}/{gcCycleAuditVectorEvals.length} vectors verified)"
  else
    IO.println "[FAIL] gcCycleProbes"

  IO.println ""
  if allOk && f1ok && f2ok && reqOk && b2ok then
    IO.println "========================================================================"
    IO.println s!"  F0 17/17 AND F1 {f1Probes.length}/{f1Probes.length} F2 {f2Probes.length}/{f2Probes.length} B2 {gcCycleAuditVectorEvals.length}/{gcCycleAuditVectorEvals.length} PROBES PASSED"
    IO.println "========================================================================"
  else
    IO.println "VERIFICATION SUITE FAILED!"
    IO.Process.exit 1

def main (args : List String) : IO Unit := do
  match args with
  | [] => runDefaultSuite
  | ["--dump-f1-vectors"] =>
      match dumpF1VectorsJson with
      | .ok json => IO.println json
      | .error msg =>
          IO.eprintln s!"[jenny_proto] ERROR: {msg}"
          IO.Process.exit 1
  | ["--dump-gc-cycle-cases"] =>
      IO.println dumpGcCycleAuditCasesJson
  | _ =>
      IO.eprintln s!"[jenny_proto] 用法错误：未知参数 {args}（仅支持无参数、--dump-f1-vectors 或 --dump-gc-cycle-cases）"
      IO.Process.exit 1
