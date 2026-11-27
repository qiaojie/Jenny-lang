/-
  JennyCore/Static.lean
  形式化对象：
  - next/08 核心所有权与视图诊断码（E0106 / E0201 / E0202 / E0203 / E0207 / E0211 / E0345）
  - core/02 §2.1 从左到右求值即进入 + ReservedMut 预订 + 入口激活三步协议
  - core/02 §3 σ 五态自动机、φ-Join 自动补齐 drop、§3.1.7 覆写三步、LIFO 析构织入
  - core/03 §2 Origin(e) 令牌演算（Static / In(p) / Place(p) / {x} / Temp_stmt）
  - core/03 §3.2 块出口先结束视图 Live 再析构源 + P-25 块出口局部令牌拦截
  - core/03 §3.3 Legal(ret) 返回溯源与 §3.3a Legal(mut d) 可变去向封锁
-/
import JennyCore.Runtime

namespace JennyCore

/-- Jenny 规范真实诊断码子集（对齐 next/08） -/
inductive DiagCode where
  | E0106_READONLY_OR_BORROW_CONFLICT -- 只读绑定修改，或调用期 mut/借用预订冲突
  | E0201_USE_AFTER_OWN               -- own 移交/drop 后再使用，或调用内 own 命中已借用实参
  | E0202_VIEW_INVALIDATION           -- 视图活跃期内修改/移交/释放源，或块出口局部令牌外流
  | E0203_VIEW_ESCAPE                 -- 视图装箱上堆（heap View），或 Place/局部令牌写入 mut 去向
  | E0207_LOCAL_VIEW_RETURN_ESCAPE    -- 返回视图的 Origin 超出 Legal(ret)
  | E0211_IMPLICIT_MOVE_FORBIDDEN     -- UniqueMove 未写 own 隐式移动，或对非拥有形参写 own
  | E0345_TYPE_MISMATCH               -- 类型或声明不匹配
  deriving DecidableEq, Repr

/-- core/03 §2：视图来源令牌（Origin Token） -/
inductive OriginToken where
  | staticTok              -- Static：静态只读字面量池
  | inParam (p : VarId)    -- In(p)：形参 p 传入时已携带视图所引用的调用方外部存储
  | placeParam (p : VarId) -- Place(p)：形参 p 自身的存储位置（按落点表决定寿命）
  | localVar (x : VarId)   -- {x}：当前函数局部变量位置
  | tempStmt               -- Temp_stmt：语句级临时值
  deriving DecidableEq, Repr

/-- 函数形参声明规格 -/
structure ParamSpec where
  var  : VarId
  mode : ParamMode
  ty   : Ty
  deriving DecidableEq, Repr

/-- core/02 §3：槽位静态状态（FrozenByView 由当前活跃视图的 Origin 实时派生） -/
inductive SigmaState where
  | alive
  | borrowed
  | reservedMut
  | mutBorrowed
  | moved
  deriving DecidableEq, Repr

/-- 槽位静态元数据与当前状态 -/
structure SlotInfo where
  ty      : Ty
  mutable : Bool
  ownsVal : Bool
  landing : Option ParamLanding
  state   : SigmaState
  origins : List OriginToken
  deriving DecidableEq, Repr

abbrev StaticCtx := VarId → Option SlotInfo

def setCtx (Γ : StaticCtx) (x : VarId) (v : Option SlotInfo) : StaticCtx :=
  fun y => if y = x then v else Γ y

@[simp] theorem setCtx_eq (Γ : StaticCtx) (x : VarId) (v : Option SlotInfo) :
    setCtx Γ x v x = v := by
  simp [setCtx]

@[simp] theorem setCtx_ne (Γ : StaticCtx) (x y : VarId) (v : Option SlotInfo) (hne : y ≠ x) :
    setCtx Γ x v y = Γ y := by
  simp [setCtx, hne]

/-- 槽位作为视图宿主时对应的来源令牌（形参得 Place(p)，局部得 {x}） -/
def slotOriginToken (info : SlotInfo) (x : VarId) : OriginToken :=
  match info.landing with
  | some _ => .placeParam x
  | none   => .localVar x

/-- 检查 [0, bound) 内是否存在任何活跃视图持有令牌 tok（对应 σ = FrozenByView） -/
def isTokenFrozenUpTo : Nat → StaticCtx → OriginToken → Bool
  | 0,     _, _   => false
  | n + 1, Γ, tok =>
      let here :=
        match Γ n with
        | some info => info.ty.isView && info.state != .moved && info.origins.contains tok
        | none      => false
      isTokenFrozenUpTo n Γ tok || here

/-- core/03 §3.3：返回值合法来源令牌 Legal(ret) -/
def isLegalRetToken (params : List ParamSpec) : OriginToken → Bool
  | .staticTok    => true
  | .inParam p    => params.any (fun s => s.var == p && s.ty.isView)
  | .placeParam p => params.any (fun s => s.var == p && paramLanding s.mode s.ty == .callerPlace)
  | .localVar _   => false
  | .tempStmt     => false

/-- core/03 §3.3a：可变去向合法来源令牌 Legal(mut d)（严禁 Place 与局部令牌混入） -/
def isLegalMutDestToken (params : List ParamSpec) : OriginToken → Bool
  | .staticTok    => true
  | .inParam p    => params.any (fun s => s.var == p && s.ty.isView)
  | .placeParam _ => false
  | .localVar _   => false
  | .tempStmt     => false

/-- core/03 §3.4：允许存入局部绑定的令牌（禁止语句级临时值 Temp_stmt 被局部吸收） -/
def isLegalLocalToken : OriginToken → Bool
  | .tempStmt => false
  | _         => true

/-! ## 第一部分：Core IR 验证器（供机器检查健全性定理直接归纳） -/

/-- 验证 CoreExpr 并推导结果类型、Origin 令牌集与更新后的静态上下文 -/
def verifyExpr (bound : Nat) (Γ : StaticCtx) (e : CoreExpr) :
    Except DiagCode (Ty × List OriginToken × StaticCtx) :=
  match e with
  | .litInt _ =>
      .ok (.int, [], Γ)
  | .staticView _ =>
      .ok (.viewSlice, [.staticTok], Γ)
  | .allocUnique _ =>
      .ok (.uniqueBuf, [], Γ)
  | .allocShared _ =>
      .ok (.sharedStr, [], Γ)
  | .copyBitwise x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state == .mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info.ty == .int then .ok (.int, [], Γ)
            else if info.ty == .viewSlice then .ok (.viewSlice, info.origins, Γ)
            else .error .E0211_IMPLICIT_MOVE_FORBIDDEN
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .retainShared x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state == .mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info.ty == .sharedStr then .ok (.sharedStr, [], Γ)
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .moveSlot x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if !info.ownsVal then .error .E0211_IMPLICIT_MOVE_FORBIDDEN
            else if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state != .alive then .error .E0201_USE_AFTER_OWN
            else if isTokenFrozenUpTo bound Γ (slotOriginToken info x) then
              .error .E0202_VIEW_INVALIDATION
            else if info.ty == .uniqueBuf || info.ty == .sharedStr then
              .ok (info.ty, [], setCtx Γ x (some { info with state := .moved }))
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .bufLen x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            -- 注意：允许 .reservedMut（支撑 `v.push(v.len())`，core/02 §2.1）
            if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state == .mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info.ty == .uniqueBuf || info.ty == .sharedStr then
              .ok (.int, [], Γ)
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .mkView x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state == .mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info.ty == .uniqueBuf || info.ty == .sharedStr then
              .ok (.viewSlice, [slotOriginToken info x], Γ)
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .readView x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state == .mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info.ty == .viewSlice then .ok (.int, [], Γ)
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .consumeAndRebuild x _ =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if !info.ownsVal then .error .E0211_IMPLICIT_MOVE_FORBIDDEN
            else if info.state == .moved then .error .E0201_USE_AFTER_OWN
            else if info.state != .alive then .error .E0201_USE_AFTER_OWN
            else if isTokenFrozenUpTo bound Γ (slotOriginToken info x) then
              .error .E0202_VIEW_INVALIDATION
            else if info.ty == .uniqueBuf then
              .ok (.uniqueBuf, [], setCtx Γ x (some { info with state := .moved }))
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH

/-- 检查两个分支汇合后的静态上下文在 [0, n) 上元数据与 σ 状态全部对齐（φ-Join 后） -/
def ctxCompatibleUpTo : Nat → StaticCtx → StaticCtx → Bool
  | 0,     _,  _  => true
  | n + 1, Γ1, Γ2 =>
      let okHere :=
        match Γ1 n, Γ2 n with
        | some i1, some i2 =>
            i1.ty == i2.ty &&
            i1.mutable == i2.mutable &&
            i1.ownsVal == i2.ownsVal &&
            i1.landing == i2.landing &&
            i1.state == i2.state
        | none, none => true
        | _, _       => false
      ctxCompatibleUpTo n Γ1 Γ2 && okHere

/-- 分支汇合后的上下文：合并两侧活跃视图的 Origin 并集（core/03 多源联合） -/
def mergeBranchCtx (Γ1 Γ2 : StaticCtx) : StaticCtx :=
  fun x =>
    match Γ1 x, Γ2 x with
    | some i1, some i2 =>
        some { i1 with origins := if i1.ty.isView && i1.state != .moved then i1.origins ++ i2.origins else [] }
    | _, _ => none

/-- 验证 CoreStmt -/
def verifyStmt (bound : Nat) (params : List ParamSpec) (Γ : StaticCtx) (s : CoreStmt) :
    Except DiagCode StaticCtx :=
  match s with
  | .skip => .ok Γ
  | .seq s1 s2 => do
      let Γ1 ← verifyStmt bound params Γ s1
      verifyStmt bound params Γ1 s2
  | .letBind x mutable e => do
      let (τ, origins, Γ1) ← verifyExpr bound Γ e
      if _hx : x < bound then
        match Γ1 x with
        | some info =>
            -- 局部槽在初始化前须处于未激活态 .moved，且属于本函数局部拥有槽
            if info.landing.isNone && info.ownsVal && info.ty == τ && info.mutable == mutable && info.state == .moved then
              if origins.all isLegalLocalToken then
                let newOrigins := if τ == .viewSlice then origins else []
                .ok (setCtx Γ1 x (some { info with state := .alive, origins := newOrigins }))
              else .error .E0203_VIEW_ESCAPE
            else .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .overwrite x dropOld rhs => do
      let (τ, origins, Γ1) ← verifyExpr bound Γ rhs
      if _hx : x < bound then
        match Γ1 x with
        | some info =>
            if !info.mutable then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info.ty != τ then .error .E0345_TYPE_MISMATCH
            else if info.state != .alive && info.state != .moved then
              .error .E0106_READONLY_OR_BORROW_CONFLICT
            else
              -- core/03 §3.3a：若写入 mut 视图形参去向，严格校验 Legal(mut d)
              let mutDestOk :=
                if info.landing == some .callerPlace && τ == .viewSlice then
                  origins.all (isLegalMutDestToken params)
                else
                  origins.all isLegalLocalToken
              if !mutDestOk then
                .error .E0203_VIEW_ESCAPE
              else
                let mustDrop := info.ty.needsDrop && info.state == .alive
                if dropOld != mustDrop then
                  .error .E0345_TYPE_MISMATCH
                else if mustDrop && isTokenFrozenUpTo bound Γ1 (slotOriginToken info x) then
                  .error .E0202_VIEW_INVALIDATION
                else
                  let newOrigins := if τ == .viewSlice then origins else []
                  .ok (setCtx Γ1 x (some { info with state := .alive, origins := newOrigins }))
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .dropSlot x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if !info.ty.needsDrop then .error .E0345_TYPE_MISMATCH
            else if !info.ownsVal then .error .E0211_IMPLICIT_MOVE_FORBIDDEN
            else if info.state != .alive then .error .E0201_USE_AFTER_OWN
            else if isTokenFrozenUpTo bound Γ (slotOriginToken info x) then
              .error .E0202_VIEW_INVALIDATION
            else
              .ok (setCtx Γ x (some { info with state := .moved, origins := [] }))
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .endScope x =>
      if _hx : x < bound then
        match Γ x with
        | some info =>
            if info.ty.needsDrop || info.landing.isSome then .error .E0345_TYPE_MISMATCH
            else if info.state != .alive then .error .E0201_USE_AFTER_OWN
            else
              .ok (setCtx Γ x (some { info with state := .moved, origins := [] }))
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .pushRealloc x arg =>
      if _hx : x < bound then
        match Γ x with
        | some info0 =>
            if !info0.mutable then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if info0.ty != .uniqueBuf then .error .E0345_TYPE_MISMATCH
            else if info0.state != .alive then .error .E0201_USE_AFTER_OWN
            else if isTokenFrozenUpTo bound Γ (slotOriginToken info0 x) then
              .error .E0202_VIEW_INVALIDATION
            else do
              -- core/02 §2.1：先置 ReservedMut 求值实参，再恢复 Alive
              let ΓRes := setCtx Γ x (some { info0 with state := .reservedMut })
              let (argTy, _, ΓAfter) ← verifyExpr bound ΓRes arg
              if argTy != .int then .error .E0345_TYPE_MISMATCH
              else
                match ΓAfter x with
                | some infoAfter =>
                    if infoAfter.state == .reservedMut &&
                       !isTokenFrozenUpTo bound ΓAfter (slotOriginToken info0 x) then
                      .ok (setCtx ΓAfter x (some { infoAfter with state := .alive }))
                    else .error .E0202_VIEW_INVALIDATION
                | none => .error .E0345_TYPE_MISMATCH
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH
  | .ifPos condVar thenBr elseBr =>
      if _hc : condVar < bound then
        match Γ condVar with
        | some ic =>
            if ic.state == .moved then .error .E0201_USE_AFTER_OWN
            else if ic.state == .mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
            else if ic.ty != .int then .error .E0345_TYPE_MISMATCH
            else do
              let Γ1 ← verifyStmt bound params Γ thenBr
              let Γ2 ← verifyStmt bound params Γ elseBr
              if ctxCompatibleUpTo bound Γ1 Γ2 then
                .ok (mergeBranchCtx Γ1 Γ2)
              else
                .error .E0201_USE_AFTER_OWN
        | none => .error .E0345_TYPE_MISMATCH
      else .error .E0345_TYPE_MISMATCH

/-- 局部槽声明信息 -/
structure LocalDecl where
  var     : VarId
  mutable : Bool
  ty      : Ty
  deriving DecidableEq, Repr

/-- 降级后的完整核语言函数表示 -/
structure CoreFn where
  bound       : Nat
  params      : List ParamSpec
  locals      : List LocalDecl
  retTy       : Ty
  body        : CoreStmt      -- 函数主体（计算返回值存入 retSlot 之前或之中）
  retExpr     : CoreExpr      -- 返回值求值表达式（在出口清理前求值）
  exitCleanup : CoreStmt      -- 函数出口 LIFO 析构（清理全部存活局部槽与 own 形参）
  deriving Repr

/-- 根据形参与局部槽表构造初始静态上下文 Γ_init -/
def buildInitCtx (params : List ParamSpec) (locals : List LocalDecl) : StaticCtx :=
  fun x =>
    match params.find? (fun p => p.var == x) with
    | some p =>
        let land := paramLanding p.mode p.ty
        some {
          ty      := p.ty
          mutable := p.mode == .mutBorrow
          ownsVal := p.mode == .ownMove
          landing := some land
          state   := .alive
          origins := if p.ty.isView then [.inParam p.var] else []
        }
    | none =>
        match locals.find? (fun l => l.var == x) with
        | some l =>
            some {
              ty      := l.ty
              mutable := l.mutable
              ownsVal := true
              landing := none
              state   := .moved
              origins := []
            }
        | none => none

/-- 检查出口后所有拥有型槽位（局部 NeedsDrop 槽与 ownMove 形参）均已全部析构（防泄漏 Ω₁.3） -/
def allOwnedDroppedUpTo : Nat → StaticCtx → Bool
  | 0,     _ => true
  | n + 1, Γ =>
      let okHere :=
        match Γ n with
        | some info =>
            if info.ownsVal && info.ty.needsDrop then info.state == .moved else true
        | none => true
      allOwnedDroppedUpTo n Γ && okHere

/-- 检查出口清理语句仅由 skip / seq / dropSlot / endScope 组成（不触碰调用方持有的形参槽） -/
def isCleanupStmt : CoreStmt → Bool
  | .skip       => true
  | .seq s1 s2  => isCleanupStmt s1 && isCleanupStmt s2
  | .dropSlot _ => true
  | .endScope _ => true
  | _           => false

/-- 验证完整 CoreFn：主体 → 返回值求值与 Legal(ret) 检查 → 出口清理 → 零泄漏守恒检查 -/
def verifyCoreFn (fn : CoreFn) : Except DiagCode StaticCtx := do
  if !fn.retTy.wf || !(fn.params.all (fun p => p.ty.wf)) || !(fn.locals.all (fun l => l.ty.wf)) then
    .error .E0203_VIEW_ESCAPE
  else if !isCleanupStmt fn.exitCleanup then
    .error .E0345_TYPE_MISMATCH
  else
    let Γ0 := buildInitCtx fn.params fn.locals
    let ΓBody ← verifyStmt fn.bound fn.params Γ0 fn.body
    let (rTy, rOrigins, ΓAfterRet) ← verifyExpr fn.bound ΓBody fn.retExpr
    if rTy != fn.retTy then
      .error .E0345_TYPE_MISMATCH
    else if rTy == .viewSlice && !(rOrigins.all (isLegalRetToken fn.params)) then
      .error .E0207_LOCAL_VIEW_RETURN_ESCAPE
    else do
      let ΓFinal ← verifyStmt fn.bound fn.params ΓAfterRet fn.exitCleanup
      if !allOwnedDroppedUpTo fn.bound ΓFinal then
        .error .E0345_TYPE_MISMATCH
      else
        .ok ΓFinal

/-- 携带机器验证证书的已编译核函数 -/
structure VerifiedFn where
  core     : CoreFn
  finalCtx : StaticCtx
  valid    : verifyCoreFn core = .ok finalCtx

/-- 执行 CoreFn：主体 → 求值返回值 → 执行出口 LIFO 析构（销毁局部绑定与未移交的 own 形参） -/
def execCoreFn (fn : CoreFn) (st0 : MState) : Except MemoryFault (RVal × MState) := do
  let st1 ← execStmt fn.body st0
  let (retVal, st2) ← evalExpr fn.retExpr st1
  let st3 ← execStmt fn.exitCleanup st2
  .ok (retVal, st3)

/-! ## 第二部分：Surface 语言前端检查与自动织入器（Elaborator） -/

/-- 表面语言表达式 -/
inductive SurfExpr where
  | litInt (n : Int)
  | staticStr (lit : Int)
  | newVec (init : Int)
  | newString (init : Int)
  | useVar (x : VarId)               -- 普通变量引用（自动按类型特征分流，UniqueMove 漏写 own 报 E0211）
  | ownVar (x : VarId)               -- 显式 `own x` 移交
  | lenOf (x : VarId)                -- `x.len()`
  | asView (x : VarId)               -- `x.as_slice()` / `s.as_str()`
  | derefView (x : VarId)            -- 读取视图元素
  | consumeRebuild (x : VarId) (delta : Int) -- `rebuild(own x, delta)`
  deriving DecidableEq, Repr

/-- 多实参函数调用的单个调用点实参（用于验证 core/02 §2.1 从左到右求值即进入与激活冲突） -/
inductive SurfCallArg where
  | passRead (e : SurfExpr)          -- 默认只读实参 `e`
  | passMut (x : VarId)              -- 显式可变实参 `mut x`
  | passOwn (x : VarId)              -- 显式移交实参 `own x`
  deriving DecidableEq, Repr

/-- 表面语言语句（用户不手写 φ-Join drop 与作用域出口 drop，由编译器自动织入） -/
inductive SurfStmt where
  | skip
  | seq (s1 s2 : SurfStmt)
  | letDecl (x : VarId) (e : SurfExpr)
  | assign (x : VarId) (rhs : SurfExpr)
  | explicitDrop (x : VarId)
  | pushVec (x : VarId) (arg : SurfExpr)
  | callCheck (sig : List (ParamMode × Ty)) (args : List SurfCallArg) -- 多参数调用三态协议检查
  | block (scopeVars : List VarId) (body : SurfStmt)                  -- 词法块（出口自动织入视图终止 + LIFO drop）
  | ifElse (condVar : VarId) (thenBr elseBr : SurfStmt)               -- 分支（自动织入 φ-Join drop）
  deriving DecidableEq, Repr

/-- 表面语言函数定义 -/
structure SurfFn where
  bound   : Nat
  params  : List ParamSpec
  locals  : List LocalDecl
  retTy   : Ty
  body    : SurfStmt
  retExpr : SurfExpr
  deriving Repr

/-- 将 SurfExpr 降级为 CoreExpr 并做精确诊断 -/
def elaborateExpr (bound : Nat) (Γ : StaticCtx) (se : SurfExpr) :
    Except DiagCode (CoreExpr × Ty × List OriginToken × StaticCtx) := do
  let ce : CoreExpr ←
    match se with
    | .litInt n               => .ok (.litInt n)
    | .staticStr lit          => .ok (.staticView lit)
    | .newVec init            => .ok (.allocUnique init)
    | .newString init         => .ok (.allocShared init)
    | .useVar x =>
        match Γ x with
        | some info =>
            if info.ty.isUniqueMove then .error .E0211_IMPLICIT_MOVE_FORBIDDEN
            else if info.ty.isSharedValue then .ok (.retainShared x)
            else .ok (.copyBitwise x)
        | none => .error .E0345_TYPE_MISMATCH
    | .ownVar x               => .ok (.moveSlot x)
    | .lenOf x                => .ok (.bufLen x)
    | .asView x               => .ok (.mkView x)
    | .derefView x            => .ok (.readView x)
    | .consumeRebuild x delta => .ok (.consumeAndRebuild x delta)
  let (τ, origins, Γ1) ← verifyExpr bound Γ ce
  .ok (ce, τ, origins, Γ1)

/-- core/02 §2.1：多实参调用从左到右“求值即进入 + 入口激活”检查器 -/
def checkCallProtocol (bound : Nat) (Γ0 : StaticCtx)
    (sig : List (ParamMode × Ty)) (args : List SurfCallArg) :
    Except DiagCode (CoreStmt × StaticCtx) := do
  if sig.length != args.length then
    .error .E0345_TYPE_MISMATCH
  else
    let rec stepArgs
        (pairs : List ((ParamMode × Ty) × SurfCallArg))
        (ΓCur : StaticCtx)
        (mutVars : List VarId)
        (borrowedVars : List VarId)
        (argViewOrigins : List OriginToken)
        (accStmt : CoreStmt) :
        Except DiagCode (CoreStmt × StaticCtx) := do
      match pairs with
      | [] =>
          -- 第 3 步：入口激活（把所有 ReservedMut 升级为 MutBorrowed，检查是否与传入视图的 Origin 冲突！）
          let conflict := mutVars.any (fun mx =>
            match ΓCur mx with
            | some info => argViewOrigins.contains (slotOriginToken info mx)
            | none      => false)
          if conflict then
            .error .E0202_VIEW_INVALIDATION
          else
            -- 调用同步返回后：恢复 Borrowed 与 MutBorrowed 绑定为调用前 Alive 状态（Moved 保持 Moved）
            let ΓRestored := (mutVars ++ borrowedVars).foldl (fun g v =>
              match g v with
              | some info =>
                  if info.state == .moved then g
                  else setCtx g v (some { info with state := .alive })
              | none => g) ΓCur
            .ok (accStmt, ΓRestored)
      | ((mode, expectedTy), arg) :: rest =>
          match mode, arg with
          | .mutBorrow, .passMut x =>
              if _hx : x < bound then
                match ΓCur x with
                | some info =>
                    if !info.mutable then .error .E0106_READONLY_OR_BORROW_CONFLICT
                    else if info.ty != expectedTy then .error .E0345_TYPE_MISMATCH
                    else if info.state == .moved then .error .E0201_USE_AFTER_OWN
                    else if info.state != .alive then .error .E0106_READONLY_OR_BORROW_CONFLICT
                    else if isTokenFrozenUpTo bound ΓCur (slotOriginToken info x) then
                      .error .E0202_VIEW_INVALIDATION
                    else
                      -- 进入可变预订 ReservedMut（允许后续实参只读，拒绝后续 mut / own）
                      let ΓNext := setCtx ΓCur x (some { info with state := .reservedMut })
                      stepArgs rest ΓNext (x :: mutVars) borrowedVars argViewOrigins accStmt
                | none => .error .E0345_TYPE_MISMATCH
              else .error .E0345_TYPE_MISMATCH
          | .ownMove, .passOwn x =>
              if _hx : x < bound then
                match ΓCur x with
                | some info =>
                    if !info.ownsVal then .error .E0211_IMPLICIT_MOVE_FORBIDDEN
                    else if info.ty != expectedTy then .error .E0345_TYPE_MISMATCH
                    else if info.state != .alive then .error .E0201_USE_AFTER_OWN
                    else if isTokenFrozenUpTo bound ΓCur (slotOriginToken info x) then
                      .error .E0202_VIEW_INVALIDATION
                    else
                      -- own 实参立即移交并在被调方内消费析构（对调用方等价于 dropSlot x）
                      let ΓNext := setCtx ΓCur x (some { info with state := .moved, origins := [] })
                      stepArgs rest ΓNext mutVars borrowedVars argViewOrigins (.seq accStmt (.dropSlot x))
                | none => .error .E0345_TYPE_MISMATCH
              else .error .E0345_TYPE_MISMATCH
          | .readOnly, .passRead se => do
              match se with
              | .useVar y =>
                  if _hy : y < bound then
                    match ΓCur y with
                    | some iy =>
                        if iy.state == SigmaState.moved then .error .E0201_USE_AFTER_OWN
                        else if iy.state == SigmaState.mutBorrowed then .error .E0106_READONLY_OR_BORROW_CONFLICT
                        else if iy.ty != expectedTy then .error .E0345_TYPE_MISMATCH
                        else
                          -- 只读传参进入 Borrowed（支持 UniqueMove 双只读 `f(a, a)`，拦截后续 `own a` / `mut a`）
                          let (Γ2, bs2) :=
                            if iy.state == SigmaState.alive then
                              (setCtx ΓCur y (some { iy with state := .borrowed }), y :: borrowedVars)
                            else (ΓCur, borrowedVars)
                          let origins : List OriginToken := if iy.ty.isView then iy.origins else []
                          let (Γ3, bs3) := origins.foldl (fun ((g, bs) : StaticCtx × List VarId) (tok : OriginToken) =>
                            match tok with
                            | .localVar z | .placeParam z =>
                                match g z with
                                | some iz =>
                                    if iz.state == SigmaState.alive then
                                      (setCtx g z (some { iz with state := .borrowed }), z :: bs)
                                    else (g, bs)
                                | none => (g, bs)
                            | _ => (g, bs)) (Γ2, bs2)
                          stepArgs rest Γ3 mutVars bs3 (argViewOrigins ++ origins) accStmt
                    | none => .error .E0345_TYPE_MISMATCH
                  else .error .E0345_TYPE_MISMATCH
              | _ => do
                  let (ce, τ, origins, Γ1) ← elaborateExpr bound ΓCur se
                  if τ != expectedTy then .error .E0345_TYPE_MISMATCH
                  else
                    -- R13：临时实参（如 `v.as_slice()`）含视图时，其 Origin 的根也进入 Borrowed
                    let (Γ2, bs2) := origins.foldl (fun ((g, bs) : StaticCtx × List VarId) (tok : OriginToken) =>
                      match tok with
                      | .localVar z | .placeParam z =>
                          match g z with
                          | some iz =>
                              if iz.state == SigmaState.alive then
                                (setCtx g z (some { iz with state := .borrowed }), z :: bs)
                              else (g, bs)
                          | none => (g, bs)
                      | _ => (g, bs)) (Γ1, borrowedVars)
                    let _ := ce
                    stepArgs rest Γ2 mutVars bs2 (argViewOrigins ++ origins) accStmt
          | _, _ => .error .E0345_TYPE_MISMATCH
    stepArgs (sig.zip args) Γ0 [] [] [] .skip

/-- 为作用域内声明的变量列表生成“先结束视图/非析构局部、再逆序 LIFO 析构拥有者”的退出语句（core/03 §3.2） -/
def buildScopeExit (Γ : StaticCtx) (scopeVars : List VarId) : CoreStmt :=
  -- 1. 先结束全部存活的非 NeedsDrop 局部绑定（尤其是视图，解除对同块源的冻结！）
  let phase1 := scopeVars.foldl (fun acc v =>
    match Γ v with
    | some info =>
        if !info.ty.needsDrop && info.landing.isNone && info.state == .alive then
          .seq acc (.endScope v)
        else acc
    | none => acc) CoreStmt.skip
  -- 2. 按声明逆序（LIFO）析构全部仍处于 Alive 的 NeedsDrop 拥有绑定
  let phase2 := scopeVars.reverse.foldl (fun acc x =>
    match Γ x with
    | some info =>
        if info.ty.needsDrop && info.ownsVal && info.state == .alive then
          .seq acc (.dropSlot x)
        else acc
    | none => acc) phase1
  phase2

/-- 检查词法块出口是否存在局部令牌流入块外活跃视图（P-25 / core/03 §3.2 第 144 行） -/
def hasEscapedBlockOrigin (bound : Nat) (Γ : StaticCtx) (scopeVars : List VarId) : Bool :=
  (List.range bound).any (fun z =>
    if scopeVars.contains z then false
    else
      match Γ z with
      | some iz =>
          iz.ty.isView && iz.state != .moved &&
          scopeVars.any (fun loc => iz.origins.contains (.localVar loc))
      | none => false)

/-- core/02 §3.1.6：为分支汇合（φ-Join）在一侧仍 Alive、另一侧已 Moved 的变量上补齐 dropSlot -/
def buildPhiJoinDrops (bound : Nat) (ΓThis ΓOther : StaticCtx) : CoreStmt :=
  (List.range bound).reverse.foldl (fun acc x =>
    match ΓThis x, ΓOther x with
    | some i1, some i2 =>
        if i1.ty.needsDrop && i1.ownsVal && i1.state == .alive && i2.state == .moved then
          .seq acc (.dropSlot x)
        else acc
    | _, _ => acc) CoreStmt.skip

/-- 将 SurfStmt 检查并降级为 CoreStmt -/
def elaborateStmt (bound : Nat) (params : List ParamSpec) (Γ : StaticCtx) (ss : SurfStmt) :
    Except DiagCode (CoreStmt × StaticCtx) :=
  match ss with
  | .skip => .ok (.skip, Γ)
  | .seq s1 s2 => do
      let (cs1, Γ1) ← elaborateStmt bound params Γ s1
      let (cs2, Γ2) ← elaborateStmt bound params Γ1 s2
      .ok (.seq cs1 cs2, Γ2)
  | .letDecl x se => do
      let (ce, _, _, _) ← elaborateExpr bound Γ se
      match Γ x with
      | some info =>
          let cs := CoreStmt.letBind x info.mutable ce
          let ΓOut ← verifyStmt bound params Γ cs
          .ok (cs, ΓOut)
      | none => .error .E0345_TYPE_MISMATCH
  | .assign x rhs => do
      let (ce, _, _, ΓAfterRhs) ← elaborateExpr bound Γ rhs
      match ΓAfterRhs x with
      | some infoAfter =>
          let dropOld := infoAfter.ty.needsDrop && infoAfter.state == .alive
          let cs := CoreStmt.overwrite x dropOld ce
          let ΓOut ← verifyStmt bound params Γ cs
          .ok (cs, ΓOut)
      | none => .error .E0345_TYPE_MISMATCH
  | .explicitDrop x => do
      let cs := CoreStmt.dropSlot x
      let ΓOut ← verifyStmt bound params Γ cs
      .ok (cs, ΓOut)
  | .pushVec x arg => do
      match Γ x with
      | some info0 =>
          if !info0.mutable then .error .E0106_READONLY_OR_BORROW_CONFLICT
          else if info0.ty != .uniqueBuf then .error .E0345_TYPE_MISMATCH
          else if info0.state != .alive then .error .E0201_USE_AFTER_OWN
          else if isTokenFrozenUpTo bound Γ (slotOriginToken info0 x) then
            .error .E0202_VIEW_INVALIDATION
          else do
            let ΓRes := setCtx Γ x (some { info0 with state := .reservedMut })
            let (ceArg, _, _, _) ← elaborateExpr bound ΓRes arg
            let cs := CoreStmt.pushRealloc x ceArg
            let ΓOut ← verifyStmt bound params Γ cs
            .ok (cs, ΓOut)
      | none => .error .E0345_TYPE_MISMATCH
  | .callCheck sig args => do
      let (cs, _) ← checkCallProtocol bound Γ sig args
      let ΓOut ← verifyStmt bound params Γ cs
      .ok (cs, ΓOut)
  | .block scopeVars body => do
      let (csBody, ΓBody) ← elaborateStmt bound params Γ body
      if hasEscapedBlockOrigin bound ΓBody scopeVars then
        .error .E0202_VIEW_INVALIDATION
      else do
        let exitStmt := buildScopeExit ΓBody scopeVars
        let ΓOut ← verifyStmt bound params ΓBody exitStmt
        .ok (.seq csBody exitStmt, ΓOut)
  | .ifElse condVar thenBr elseBr => do
      let (csThen0, ΓThen0) ← elaborateStmt bound params Γ thenBr
      let (csElse0, ΓElse0) ← elaborateStmt bound params Γ elseBr
      let dropThen := buildPhiJoinDrops bound ΓThen0 ΓElse0
      let dropElse := buildPhiJoinDrops bound ΓElse0 ΓThen0
      let fullStmt := CoreStmt.ifPos condVar (.seq csThen0 dropThen) (.seq csElse0 dropElse)
      let ΓOut ← verifyStmt bound params Γ fullStmt
      .ok (fullStmt, ΓOut)

/-- 编译并验证完整表面函数，成功则产出携带形式验证证书的 VerifiedFn -/
def compileFn (sf : SurfFn) : Except DiagCode VerifiedFn := do
  if !sf.retTy.wf || !(sf.params.all (fun p => p.ty.wf)) || !(sf.locals.all (fun l => l.ty.wf)) then
    .error .E0203_VIEW_ESCAPE
  else do
    let Γ0 := buildInitCtx sf.params sf.locals
    let (coreBody, ΓBody) ← elaborateStmt sf.bound sf.params Γ0 sf.body
    let (coreRet, rTy, rOrigins, ΓAfterRet) ← elaborateExpr sf.bound ΓBody sf.retExpr
    if rTy != sf.retTy then
      .error .E0345_TYPE_MISMATCH
    else if rTy == .viewSlice && !(rOrigins.all (isLegalRetToken sf.params)) then
      .error .E0207_LOCAL_VIEW_RETURN_ESCAPE
    else do
      -- 函数出口：先结束局部非析构槽（视图等），再按 LIFO 逆序析构剩余存活局部槽与未移交的 own 形参
      let allLocalIds := sf.locals.map (·.var)
      let ownParamIds := (sf.params.filter (fun p => p.mode == .ownMove)).map (·.var)
      let exitStmt := buildScopeExit ΓAfterRet (ownParamIds ++ allLocalIds)
      let coreFn : CoreFn := {
        bound       := sf.bound
        params      := sf.params
        locals      := sf.locals
        retTy       := sf.retTy
        body        := coreBody
        retExpr     := coreRet
        exitCleanup := exitStmt
      }
      match h : verifyCoreFn coreFn with
      | .ok finalCtx => .ok { core := coreFn, finalCtx := finalCtx, valid := h }
      | .error diag  => .error diag

end JennyCore
