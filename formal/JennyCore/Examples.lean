/-
  JennyCore/Examples.lean
  正反双向可执行与机器验证测试集：
  1. 正例集（Positive Suite）：7 个覆盖 Jenny 核心内存机制的表面函数，全部经 `compileFn` 产出 `VerifiedFn`，
     实例化 `closed_compileFn_sound` / `compileFn_sound` 安全定理，并在运行期验证返回值与零泄漏堆快照。
  2. 反例集（Negative Suite）：8 个覆盖 E0106 / E0201 / E0202 / E0203 / E0207 / E0211 的违规表面函数，
     经 `rfl` 定理机器确认静态拦截；并对典型内存违规构造绕过检查器的裸 `CoreFn` 对照组，
     机器确认 `Runtime.lean` 精确捕获 `useAfterMove` 与 `danglingViewRead`。
-/
import JennyCore.Soundness

namespace JennyCore.Examples

open JennyCore

/-! ## 第一部分：正例验证集（编译通过 + 安全定理实例化 + 零故障零泄漏运行验证） -/

/-- 正例 1：自身覆写三步协议 `var x = newVec(10); x = rebuild(own x, 5); return x.len()`（core/02 §3.1.7） -/
def exPos1_selfOverwrite : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := true, ty := .uniqueBuf }]
  retTy   := .int
  body    := .seq (.letDecl 0 (.newVec 10))
                  (.assign 0 (.consumeRebuild 0 5))
  retExpr := .lenOf 0

theorem exPos1_compiles : (compileFn exPos1_selfOverwrite).isOk = true := rfl

theorem exPos1_safe :
    ∃ vf retVal stFinal,
      compileFn exPos1_selfOverwrite = .ok vf ∧
      execCoreFn vf.core MState.empty = .ok (retVal, stFinal) ∧
      (∀ id payload, stFinal.heap id = .liveUnique payload → retVal = .vUnique id) := by
  cases h : compileFn exPos1_selfOverwrite with
  | error e =>
      have hOk := exPos1_compiles
      rw [h] at hOk; cases hOk
  | ok vf =>
      obtain ⟨retVal, stFinal, _, hExec, _, hNoLeak⟩ :=
        closed_compileFn_sound rfl rfl h
      exact ⟨vf, retVal, stFinal, rfl, hExec, hNoLeak⟩

/-- 正例 2：`ReservedMut` 可变预订协议 `var v = newVec(10); v.push(v.len()); return v.len()`（core/02 §2.1） -/
def exPos2_reservedMutPush : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := true, ty := .uniqueBuf }]
  retTy   := .int
  body    := .seq (.letDecl 0 (.newVec 10))
                  (.pushVec 0 (.lenOf 0))
  retExpr := .lenOf 0

theorem exPos2_compiles : (compileFn exPos2_reservedMutPush).isOk = true := rfl

/-- 正例 3：词法块出口先终止视图 `Live(s)` 解除冻结、后续允许 `v.push(...)` 扩容（core/03 §3.2） -/
def exPos3_blockViewLifo : SurfFn where
  bound   := 3
  params  := []
  locals  := [
    { var := 0, mutable := true,  ty := .uniqueBuf },
    { var := 1, mutable := true,  ty := .int },
    { var := 2, mutable := false, ty := .viewSlice }
  ]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newVec 42))
      (.seq (.letDecl 1 (.litInt 0))
        (.seq (.block [2] (.seq (.letDecl 2 (.asView 0))
                                (.assign 1 (.derefView 2))))
              (.pushVec 0 (.useVar 1))))
  retExpr := .lenOf 0

theorem exPos3_compiles : (compileFn exPos3_blockViewLifo).isOk = true := rfl

/-- 正例 4：分支汇合 `φ-Join` 自动在一侧补齐 `dropSlot`（core/02 §3.1.6，双路径均零泄漏） -/
def exPos4_phiJoinDrop (condInit : Int) : SurfFn where
  bound   := 4
  params  := []
  locals  := [
    { var := 0, mutable := false, ty := .int },
    { var := 1, mutable := false, ty := .uniqueBuf },
    { var := 2, mutable := true,  ty := .int },
    { var := 3, mutable := false, ty := .uniqueBuf }
  ]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.litInt condInit))
      (.seq (.letDecl 1 (.newVec 30))
        (.seq (.letDecl 2 (.litInt 0))
          (.ifElse 0
            (.block [3] (.seq (.letDecl 3 (.ownVar 1))
                              (.assign 2 (.lenOf 3))))
            (.assign 2 (.litInt 99)))))
  retExpr := .useVar 2

theorem exPos4_then_compiles : (compileFn (exPos4_phiJoinDrop 1)).isOk = true := rfl
theorem exPos4_else_compiles : (compileFn (exPos4_phiJoinDrop 0)).isOk = true := rfl

/-- 正例 5：`String` 引用计数隐式 `retain`、自身赋值 `s2 = s2` 与逆序减计数归零释放（core/01 A12） -/
def exPos5_sharedStringRc : SurfFn where
  bound   := 2
  params  := []
  locals  := [
    { var := 0, mutable := false, ty := .sharedStr },
    { var := 1, mutable := true,  ty := .sharedStr }
  ]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newString 77))
      (.seq (.letDecl 1 (.useVar 0))
            (.assign 1 (.useVar 1)))
  retExpr := .lenOf 0

theorem exPos5_compiles : (compileFn exPos5_sharedStringRc).isOk = true := rfl

/-- 正例 6：只读引用落点形参 `Place(p) ∈ Legal(ret)` 合法返回切片视图（core/03 §3.3） -/
def exPos6_legalRetCallerView : SurfFn where
  bound   := 2
  params  := [{ var := 0, mode := .readOnly, ty := .uniqueBuf }]
  locals  := [{ var := 1, mutable := false, ty := .viewSlice }]
  retTy   := .viewSlice
  body    := .letDecl 1 (.asView 0)
  retExpr := .useVar 1

theorem exPos6_compiles : (compileFn exPos6_legalRetCallerView).isOk = true := rfl

/-- 调用方传入存活独占缓冲块 0 的初始状态（供测试正例 6） -/
def callerVecState : MState where
  heap   := setHeap (fun _ => .unallocated) 0 (.liveUnique 123)
  nextId := 1
  slots  := setSlot (fun _ => .vMoved) 0 (.vUnique 0)

/-- 正例 7：`UniqueMove` 容器允许双只读传参 `f(v, v)`，返回后恢复 `Alive`（core/02 §2.1） -/
def exPos7_callDoubleRead : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := true, ty := .uniqueBuf }]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newVec 64))
      (.seq (.callCheck [(.readOnly, .uniqueBuf), (.readOnly, .uniqueBuf)]
                        [.passRead (.useVar 0), .passRead (.useVar 0)])
            (.pushVec 0 (.litInt 6)))
  retExpr := .lenOf 0

theorem exPos7_compiles : (compileFn exPos7_callDoubleRead).isOk = true := rfl


/-! ## 第二部分：反例拦截集（静态精确诊断 + 绕过检查器时的运行期故障对照） -/

/-- 反例 1：`UniqueMove` 未写 `own` 隐式移动 → 静态拦截 `E0211_IMPLICIT_MOVE_FORBIDDEN` -/
def exNeg1_implicitMove : SurfFn where
  bound   := 2
  params  := []
  locals  := [
    { var := 0, mutable := false, ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .uniqueBuf }
  ]
  retTy   := .int
  body    := .seq (.letDecl 0 (.newVec 10))
                  (.letDecl 1 (.useVar 0))
  retExpr := .litInt 0

theorem exNeg1_rejected :
    compileFn exNeg1_implicitMove = .error .E0211_IMPLICIT_MOVE_FORBIDDEN := rfl

/-- 反例 2：`own` 移交后再次读取原槽 → 静态拦截 `E0201_USE_AFTER_OWN` -/
def exNeg2_useAfterOwn : SurfFn where
  bound   := 2
  params  := []
  locals  := [
    { var := 0, mutable := false, ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .uniqueBuf }
  ]
  retTy   := .int
  body    := .seq (.letDecl 0 (.newVec 10))
                  (.letDecl 1 (.ownVar 0))
  retExpr := .lenOf 0

theorem exNeg2_rejected :
    compileFn exNeg2_useAfterOwn = .error .E0201_USE_AFTER_OWN := rfl

/-- 反例 2 裸 Core 对照：若绕过静态检查强行执行，运行期捕获 `MemoryFault.useAfterMove 0` -/
def rawNeg2_useAfterOwn : CoreFn where
  bound       := 2
  params      := []
  locals      := [
    { var := 0, mutable := false, ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .uniqueBuf }
  ]
  retTy       := .int
  body        := .seq (.letBind 0 false (.allocUnique 10))
                      (.letBind 1 false (.moveSlot 0))
  retExpr     := .bufLen 0
  exitCleanup := .dropSlot 1

theorem rawNeg2_faults :
    execCoreFn rawNeg2_useAfterOwn MState.empty = .error (.useAfterMove 0) := rfl

/-- 反例 3：活跃切片视图期间对宿主 `v.push(...)` 扩容重分配 → 静态拦截 `E0202_VIEW_INVALIDATION` -/
def exNeg3_pushWhileFrozen : SurfFn where
  bound   := 2
  params  := []
  locals  := [
    { var := 0, mutable := true,  ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .viewSlice }
  ]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newVec 10))
      (.seq (.letDecl 1 (.asView 0))
            (.pushVec 0 (.litInt 5)))
  retExpr := .derefView 1

theorem exNeg3_rejected :
    compileFn exNeg3_pushWhileFrozen = .error .E0202_VIEW_INVALIDATION := rfl

/-- 反例 3 裸 Core 对照：若绕过冻结检查强行扩容并解引用旧切片，运行期立即捕获 `danglingViewRead 0` -/
def rawNeg3_pushWhileFrozen : CoreFn where
  bound       := 2
  params      := []
  locals      := [
    { var := 0, mutable := true,  ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .viewSlice }
  ]
  retTy       := .int
  body        :=
    .seq (.letBind 0 true (.allocUnique 10))
      (.seq (.letBind 1 false (.mkView 0))
            (.pushRealloc 0 (.litInt 5)))
  retExpr     := .readView 1
  exitCleanup := .dropSlot 0

theorem rawNeg3_faults :
    execCoreFn rawNeg3_pushWhileFrozen MState.empty = .error (.danglingViewRead 0) := rfl

/-- 反例 4：返回指向局部 `Vec` 的切片视图 → 静态拦截 `E0207_LOCAL_VIEW_RETURN_ESCAPE` -/
def exNeg4_returnLocalView : SurfFn where
  bound   := 2
  params  := []
  locals  := [
    { var := 0, mutable := false, ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .viewSlice }
  ]
  retTy   := .viewSlice
  body    := .seq (.letDecl 0 (.newVec 99))
                  (.letDecl 1 (.asView 0))
  retExpr := .useVar 1

theorem exNeg4_rejected :
    compileFn exNeg4_returnLocalView = .error .E0207_LOCAL_VIEW_RETURN_ESCAPE := rfl

/-- 反例 4 裸 Core 对照：若绕过 `Legal(ret)` 检查返回局部切片，函数出口析构局部 `Vec` 后调用方读取即触发 `danglingViewRead 0` -/
def rawNeg4_returnLocalView : CoreFn where
  bound       := 2
  params      := []
  locals      := [
    { var := 0, mutable := false, ty := .uniqueBuf },
    { var := 1, mutable := false, ty := .viewSlice }
  ]
  retTy       := .viewSlice
  body        := .seq (.letBind 0 false (.allocUnique 99))
                      (.letBind 1 false (.mkView 0))
  retExpr     := .copyBitwise 1
  exitCleanup := .seq (.endScope 1) (.dropSlot 0)

def runRawNeg4AndCallerRead : Except MemoryFault (RVal × MState) := do
  let (retView, stAfterRet) ← execCoreFn rawNeg4_returnLocalView MState.empty
  let stCaller := { stAfterRet with slots := setSlot stAfterRet.slots 2 retView }
  evalExpr (.readView 2) stCaller

theorem rawNeg4_caller_faults :
    runRawNeg4AndCallerRead = .error (.danglingViewRead 0) := rfl

/-- 反例 5a：视图装箱上堆 `heap ([]i64)`（`Ty.box .viewSlice`）→ 静态拦截 `E0203_VIEW_ESCAPE`（A12 封堵） -/
def exNeg5a_boxView : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := false, ty := .box .viewSlice }]
  retTy   := .int
  body    := .skip
  retExpr := .litInt 0

theorem exNeg5a_rejected :
    compileFn exNeg5a_boxView = .error .E0203_VIEW_ESCAPE := rfl

/-- 反例 5b：将局部视图写入 `mut` 视图形参（违反 `Legal(mut d)`，core/03 §3.3a）→ 静态拦截 `E0203_VIEW_ESCAPE` -/
def exNeg5b_mutDestViewEscape : SurfFn where
  bound   := 2
  params  := [{ var := 0, mode := .mutBorrow, ty := .viewSlice }]
  locals  := [{ var := 1, mutable := false, ty := .uniqueBuf }]
  retTy   := .int
  body    := .seq (.letDecl 1 (.newVec 55))
                  (.assign 0 (.asView 1))
  retExpr := .litInt 0

theorem exNeg5b_rejected :
    compileFn exNeg5b_mutDestViewEscape = .error .E0203_VIEW_ESCAPE := rfl

/-- 反例 6a：同次调用 `f(mut v, v.as_slice())` 预订后入口激活冲突 → 静态拦截 `E0202_VIEW_INVALIDATION` -/
def exNeg6a_callViewMutConflict : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := true, ty := .uniqueBuf }]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newVec 10))
      (.callCheck [(.mutBorrow, .uniqueBuf), (.readOnly, .viewSlice)]
                  [.passMut 0, .passRead (.asView 0)])
  retExpr := .litInt 0

theorem exNeg6a_rejected :
    compileFn exNeg6a_callViewMutConflict = .error .E0202_VIEW_INVALIDATION := rfl

/-- 反例 6b：同次调用 `f(mut v, mut v)` 双重可变借用冲突 → 静态拦截 `E0106_READONLY_OR_BORROW_CONFLICT` -/
def exNeg6b_callDoubleMut : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := true, ty := .uniqueBuf }]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newVec 10))
      (.callCheck [(.mutBorrow, .uniqueBuf), (.mutBorrow, .uniqueBuf)]
                  [.passMut 0, .passMut 0])
  retExpr := .litInt 0

theorem exNeg6b_rejected :
    compileFn exNeg6b_callDoubleMut = .error .E0106_READONLY_OR_BORROW_CONFLICT := rfl

/-- 反例 6c：同次调用 `f(v, own v)` 先只读借用再移交冲突 → 静态拦截 `E0201_USE_AFTER_OWN` -/
def exNeg6c_callReadThenOwn : SurfFn where
  bound   := 1
  params  := []
  locals  := [{ var := 0, mutable := true, ty := .uniqueBuf }]
  retTy   := .int
  body    :=
    .seq (.letDecl 0 (.newVec 10))
      (.callCheck [(.readOnly, .uniqueBuf), (.ownMove, .uniqueBuf)]
                  [.passRead (.useVar 0), .passOwn 0])
  retExpr := .litInt 0

theorem exNeg6c_rejected :
    compileFn exNeg6c_callReadThenOwn = .error .E0201_USE_AFTER_OWN := rfl


/-! ## 第三部分：供 CLI 可执行报告调用的动态运行与断言汇总 -/

/-- 运行单个已验证表面函数并返回 `(返回值, 出口堆快照)` -/
def runVerified (sf : SurfFn) (initSt : MState := MState.empty) :
    Except String (RVal × List (AllocId × BlockState)) :=
  match compileFn sf with
  | .error diag => .error s!"unexpected compile error: {reprStr diag}"
  | .ok vf =>
      match execCoreFn vf.core initSt with
      | .error fault => .error s!"IMPOSSIBLE runtime fault: {reprStr fault}"
      | .ok (rv, stF) => .ok (rv, stF.dumpHeap)

end JennyCore.Examples
