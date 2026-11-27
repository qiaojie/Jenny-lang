/-
  JennyCore/Soundness.lean
  形式化对象（零 sorry、零自定义 axiom 机器检查证明）：
  - StoreInv 存储不变量：统一承载 Ω₁（所有权树 A1 + RC 守恒 + 零泄漏）、Ω₂（冻结与独占 A3/A5）、Ω₃（Origin 锚定 A4/A6）
  - verifyExpr_sound：全部 11 类核表达式的无故障进展性与不变量保持
  - verifyStmt_sound：全部 8 类核语句（含覆写三步、pushRealloc 重分配、φ-Join 分支合并、词法块出口）的安全性与保持性
  - compileFn_sound：端到端全称安全定理（零内存故障 + 跨函数返回视图锚定 + mut 去向视图锚定 + 独占资源零泄漏）
-/
import JennyCore.Static

namespace JennyCore

/-! ## 1. 引用计数统计与视图冻结辅助引理 -/

/-- 槽位是否为当前存活的 SharedValue（String）绑定 -/
def isLiveShared (info? : Option SlotInfo) : Bool :=
  match info? with
  | some info => info.ty == .sharedStr && info.state != .moved
  | none      => false

/-- 统计 [0, n) 内持有 `.vShared id` 的存活共享槽位数 -/
def countSharedUpTo : Nat → StaticCtx → (VarId → RVal) → AllocId → Nat
  | 0,     _, _, _  => 0
  | n + 1, Γ, ρ, id =>
      let rest := countSharedUpTo n Γ ρ id
      let here := if isLiveShared (Γ n) && ρ n == .vShared id then 1 else 0
      rest + here

/-- 若 x < n 是持有 `.vShared id` 的存活共享槽，则计数值至少为 1 -/
theorem countShared_pos_of_holder
    {n : Nat} {Γ : StaticCtx} {ρ : VarId → RVal} {x : VarId} {id : AllocId}
    (hx : x < n) (hLive : isLiveShared (Γ x) = true) (hVal : ρ x = .vShared id) :
    1 ≤ countSharedUpTo n Γ ρ id := by
  induction n with
  | zero => cases hx
  | succ n ih =>
      simp only [countSharedUpTo]
      by_cases hxn : x = n
      · subst hxn
        simp [hLive, hVal]
      · have hlt : x < n := Nat.lt_of_le_of_ne (Nat.le_of_lt_succ hx) hxn
        have hSub := ih hlt
        omega

/-- 若所有 < n 的槽位在 `isLiveShared` 与对应值上一致，则计数不变 -/
theorem countShared_congr
    {n : Nat} {Γ Γ' : StaticCtx} {ρ ρ' : VarId → RVal} {id : AllocId}
    (hEq : ∀ z < n, isLiveShared (Γ' z) = isLiveShared (Γ z) ∧
      (isLiveShared (Γ z) = true → ρ' z = ρ z)) :
    countSharedUpTo n Γ' ρ' id = countSharedUpTo n Γ ρ id := by
  induction n with
  | zero => rfl
  | succ n ih =>
      simp only [countSharedUpTo]
      have hRest := ih (fun z hz => hEq z (Nat.lt_succ_of_lt hz))
      have ⟨hL, hV⟩ := hEq n (Nat.lt_succ_self n)
      have hHere :
          (if isLiveShared (Γ' n) && ρ' n == .vShared id then 1 else 0) =
          (if isLiveShared (Γ n) && ρ n == .vShared id then 1 else 0) := by
        cases hgn : isLiveShared (Γ n)
        · rw [hL, hgn]; simp
        · rw [hL, hgn, hV hgn]
      omega

/-- 激活一个原先非存活共享槽 x 为持有 `.vShared id` 的存活共享槽时：对 id 计数 +1，对其余块不变 -/
theorem countShared_activate
    {n : Nat} {Γ Γ' : StaticCtx} {ρ ρ' : VarId → RVal} {x : VarId} {id k : AllocId}
    (hx : x < n)
    (hOld : isLiveShared (Γ x) = false)
    (hNew : isLiveShared (Γ' x) = true)
    (hVal : ρ' x = .vShared id)
    (hOther : ∀ z < n, z ≠ x → Γ' z = Γ z ∧ ρ' z = ρ z) :
    countSharedUpTo n Γ' ρ' k = countSharedUpTo n Γ ρ k + (if k = id then 1 else 0) := by
  induction n with
  | zero => cases hx
  | succ n ih =>
      simp only [countSharedUpTo]
      by_cases hxn : x = n
      · subst hxn
        have hRest : countSharedUpTo x Γ' ρ' k = countSharedUpTo x Γ ρ k := by
          apply countShared_congr
          intro z hz
          have ⟨hG, hR⟩ := hOther z (Nat.lt_succ_of_lt hz) (Nat.ne_of_lt hz)
          exact ⟨by rw [hG], fun _ => hR⟩
        rw [hRest, hOld, hNew, hVal]
        by_cases hkid : k = id
        · subst hkid; simp
        · have hne : (RVal.vShared id == RVal.vShared k) = false := by
            cases h : (RVal.vShared id == RVal.vShared k)
            · rfl
            · simp [BEq.beq] at h; exact absurd h.symm hkid
          simp [hkid, hne]
      · have hlt : x < n := Nat.lt_of_le_of_ne (Nat.le_of_lt_succ hx) hxn
        have hSub := ih hlt (fun z hz hzx => hOther z (Nat.lt_succ_of_lt hz) hzx)
        have hnx : n ≠ x := fun h => hxn h.symm
        have ⟨hGn, hRn⟩ := hOther n (Nat.lt_succ_self n) hnx
        rw [hGn, hRn, hSub]
        omega

/-- 将一个持有 `.vShared id` 的存活共享槽 x 置为非存活（Moved）时：原计数 = 新计数 + (if k = id then 1 else 0) -/
theorem countShared_deactivate
    {n : Nat} {Γ Γ' : StaticCtx} {ρ ρ' : VarId → RVal} {x : VarId} {id k : AllocId}
    (hx : x < n)
    (hOld : isLiveShared (Γ x) = true)
    (hVal : ρ x = .vShared id)
    (hNew : isLiveShared (Γ' x) = false)
    (hOther : ∀ z < n, z ≠ x → Γ' z = Γ z ∧ ρ' z = ρ z) :
    countSharedUpTo n Γ ρ k = countSharedUpTo n Γ' ρ' k + (if k = id then 1 else 0) :=
  countShared_activate (Γ := Γ') (Γ' := Γ) (ρ := ρ') (ρ' := ρ) hx hNew hOld hVal
    (fun z hz hzx => ⟨(hOther z hz hzx).1.symm, (hOther z hz hzx).2.symm⟩)

/-- 视图冻结反演引理：若 `isTokenFrozenUpTo n Γ tok = false`，则不存在任何 < n 的活跃视图包含 tok -/
theorem not_frozen_no_live_view
    {n : Nat} {Γ : StaticCtx} {tok : OriginToken} {v : VarId} {iv : SlotInfo}
    (hNotF : isTokenFrozenUpTo n Γ tok = false)
    (hv : v < n)
    (hGv : Γ v = some iv)
    (hView : iv.ty.isView = true)
    (hNotMoved : iv.state ≠ .moved) :
    tok ∉ iv.origins := by
  induction n with
  | zero => cases hv
  | succ n ih =>
      simp only [isTokenFrozenUpTo, Bool.or_eq_false_iff] at hNotF
      by_cases hvn : v = n
      · subst hvn
        have hHere := hNotF.2
        have hStateB : (iv.state != .moved) = true := by
          cases hs : iv.state <;> simp_all
        simp [hGv, hView, hStateB] at hHere
        exact hHere
      · have hlt : v < n := Nat.lt_of_le_of_ne (Nat.le_of_lt_succ hv) hvn
        exact ih hNotF.1 hlt

/-- 在某个槽位 x 上改变非视图或将视图置为 moved 不会使原本未冻结的令牌变为冻结 -/
theorem not_frozen_preserved_nonview_or_clear :
    ∀ {n : Nat} {Γ : StaticCtx} {x : VarId} {info' : SlotInfo} {tok : OriginToken},
      isTokenFrozenUpTo n Γ tok = false →
      (info'.ty.isView = false ∨ info'.state = .moved) →
      isTokenFrozenUpTo n (setCtx Γ x (some info')) tok = false
  | 0, _, _, _, _, _, _ => rfl
  | n + 1, Γ, x, info', tok, hNotF, hSafe => by
      simp only [isTokenFrozenUpTo, Bool.or_eq_false_iff] at hNotF ⊢
      refine ⟨not_frozen_preserved_nonview_or_clear hNotF.1 hSafe, ?_⟩
      by_cases hnx : n = x
      · subst hnx
        rcases hSafe with hNV | hMv
        · simp [hNV]
        · simp [hMv]
      · simp [setCtx_ne _ _ _ _ hnx]
        exact hNotF.2

/-! ## 2. 外部环境、令牌锚定关系与全局存储不变量 StoreInv -/

/-- 调用方外部环境：刻画跨函数边界由调用方保活的外部块与外部 RC 份额 -/
structure ExtEnv where
  extUnique : AllocId → Bool
  extRC     : AllocId → Nat

/-- 来源令牌 tok 在当前状态 (Γ, st) 下物理锚定堆块 id（对应公理 A4 ~ A6） -/
def TokenAnchors (bound : Nat) (ext : ExtEnv) (Γ : StaticCtx) (st : MState)
    (tok : OriginToken) (id : AllocId) : Prop :=
  match tok with
  | .staticTok    => False
  | .tempStmt     => False
  | .inParam p    =>
      p < bound ∧
      (∃ info, Γ p = some info ∧ info.landing.isSome = true ∧ info.ty.isView = true) ∧
      (ext.extUnique id = true ∨ 1 ≤ ext.extRC id)
  | .placeParam p =>
      p < bound ∧
      ∃ info, Γ p = some info ∧ info.landing.isSome = true ∧ info.state ≠ .moved ∧
        ((info.ty = .uniqueBuf ∧ st.slots p = .vUnique id) ∨
         (info.ty = .sharedStr ∧ st.slots p = .vShared id))
  | .localVar z   =>
      z < bound ∧
      ∃ info, Γ z = some info ∧ info.landing.isNone = true ∧ info.state ≠ .moved ∧
        ((info.ty = .uniqueBuf ∧ st.slots z = .vUnique id) ∨
         (info.ty = .sharedStr ∧ st.slots z = .vShared id))

/-- 当前原型的四种可实例化值类型 -/
def SupportedTy (τ : Ty) : Prop :=
  τ = .int ∨ τ = .uniqueBuf ∨ τ = .sharedStr ∨ τ = .viewSlice

/-- 存活槽位（state ≠ .moved）的运行期表示约束 -/
def SlotActiveWF (bound : Nat) (ext : ExtEnv) (Γ : StaticCtx) (st : MState)
    (x : VarId) (ty : Ty) (origins : List OriginToken) : Prop :=
  match ty with
  | .int       => ∃ n, st.slots x = .vInt n
  | .uniqueBuf => ∃ id payload, id < st.nextId ∧ st.slots x = .vUnique id ∧ st.heap id = .liveUnique payload
  | .sharedStr => ∃ id rc payload, id < st.nextId ∧ st.slots x = .vShared id ∧ st.heap id = .liveRC rc payload ∧ 1 ≤ rc
  | .viewSlice =>
      (∃ lit, st.slots x = .vViewStatic lit) ∨
      (∃ id, st.slots x = .vViewHeap id ∧ ∃ tok ∈ origins, TokenAnchors bound ext Γ st tok id)
  | _          => False

/-- 单个槽位的值良构性 -/
def SlotValueWF (bound : Nat) (ext : ExtEnv) (Γ : StaticCtx) (st : MState)
    (x : VarId) (info : SlotInfo) : Prop :=
  SupportedTy info.ty ∧
  (info.state = .moved → info.ty.needsDrop = true → st.slots x = .vMoved) ∧
  (info.state ≠ .moved → SlotActiveWF bound ext Γ st x info.ty info.origins)

/-- 存活槽位良构性的通用迁移引理 -/
theorem slotActiveWF_transfer
    {bound : Nat} {ext : ExtEnv} {Γ Γ' : StaticCtx} {st st' : MState}
    {z : VarId} {ty : Ty} {origins origins' : List OriginToken}
    (hSup : SupportedTy ty)
    (hBody : SlotActiveWF bound ext Γ st z ty origins)
    (hSlotEq : st'.slots z = st.slots z)
    (hNextLe : st.nextId ≤ st'.nextId)
    (hUnique : ∀ k pl, ty = .uniqueBuf → st.slots z = .vUnique k → st.heap k = .liveUnique pl →
      st'.heap k = .liveUnique pl)
    (hShared : ∀ k rc pl, ty = .sharedStr → st.slots z = .vShared k → st.heap k = .liveRC rc pl → 1 ≤ rc →
      ∃ rc', st'.heap k = .liveRC rc' pl ∧ 1 ≤ rc')
    (hView : ∀ k tok, ty = .viewSlice → tok ∈ origins → TokenAnchors bound ext Γ st tok k →
      tok ∈ origins' ∧ TokenAnchors bound ext Γ' st' tok k) :
    SlotActiveWF bound ext Γ' st' z ty origins' := by
  rcases hSup with hTy | hTy | hTy | hTy
  · subst hTy
    rcases hBody with ⟨n, hS⟩
    exact ⟨n, hSlotEq.trans hS⟩
  · subst hTy
    rcases hBody with ⟨k, pl, hklt, hS, hH⟩
    exact ⟨k, pl, Nat.lt_of_lt_of_le hklt hNextLe, hSlotEq.trans hS, hUnique k pl rfl hS hH⟩
  · subst hTy
    rcases hBody with ⟨k, rc, pl, hklt, hS, hH, hrc1⟩
    obtain ⟨rc', hH', hrc1'⟩ := hShared k rc pl rfl hS hH hrc1
    exact ⟨k, rc', pl, Nat.lt_of_lt_of_le hklt hNextLe, hSlotEq.trans hS, hH', hrc1'⟩
  · subst hTy
    rcases hBody with ⟨lit, hS⟩ | ⟨k, hS, tok, hMem, hA⟩
    · exact .inl ⟨lit, hSlotEq.trans hS⟩
    · obtain ⟨hMem', hA'⟩ := hView k tok rfl hMem hA
      exact .inr ⟨k, hSlotEq.trans hS, tok, hMem', hA'⟩

/-- 全局存储机不变量 StoreInv（inFlight 用于追踪求值刚产出、尚未落槽或正在返回的唯一所有权块） -/
structure StoreInv (bound : Nat) (ext : ExtEnv) (inFlight : Option AllocId)
    (Γ : StaticCtx) (st : MState) : Prop where
  /-- 1. [nextId, ∞) 全部处于 unallocated -/
  unalloc_above : ∀ id, st.nextId ≤ id → st.heap id = .unallocated
  /-- 2. 调用方外部独占块存活且与帧内活跃独占槽不相交 -/
  ext_unique_ok : ∀ id, ext.extUnique id = true →
    id < st.nextId ∧ (∃ payload, st.heap id = .liveUnique payload) ∧
    inFlight ≠ some id ∧
    (∀ x < bound, ∀ info, Γ x = some info → info.state ≠ .moved → info.ty = .uniqueBuf → st.slots x ≠ .vUnique id)
  /-- 3. 调用方外部 RC 份额对应存活 RC 块 -/
  ext_rc_ok : ∀ id, 1 ≤ ext.extRC id →
    id < st.nextId ∧ (∃ rc payload, st.heap id = .liveRC rc payload)
  /-- 4. 在途唯一块（若存在）存活且与全部活跃独占槽互斥 -/
  flight_ok : ∀ id, inFlight = some id →
    id < st.nextId ∧ (∃ payload, st.heap id = .liveUnique payload) ∧
    ext.extUnique id = false ∧
    (∀ x < bound, ∀ info, Γ x = some info → info.state ≠ .moved → info.ty = .uniqueBuf → st.slots x ≠ .vUnique id)
  /-- 5. RC 引用计数守恒下界（Ω₁） -/
  rc_inv : ∀ id rc payload, st.heap id = .liveRC rc payload →
    1 ≤ rc ∧ ext.extRC id + countSharedUpTo bound Γ st.slots id ≤ rc
  /-- 6. 公理 A1 所有权树互斥：任意两个不同活跃独占槽不共享同一 AllocId -/
  unique_disjoint : ∀ x y, x < bound → y < bound → x ≠ y →
    ∀ ix iy, Γ x = some ix → Γ y = some iy →
    ix.state ≠ .moved → iy.state ≠ .moved →
    ix.ty = .uniqueBuf → iy.ty = .uniqueBuf →
    st.slots x ≠ st.slots y
  /-- 7. 公理 Ω₁.3 唯一块守恒完备（防泄漏）：每个存活独占块必归属外部、在途返回值或某一活跃独占槽 -/
  unique_accounted : ∀ id payload, st.heap id = .liveUnique payload →
    ext.extUnique id = true ∨
    inFlight = some id ∨
    ∃ x < bound, ∃ info, Γ x = some info ∧ info.state ≠ .moved ∧ info.ty = .uniqueBuf ∧ st.slots x = .vUnique id
  /-- 8. 帧内各槽位良构 -/
  slots_wf : ∀ x < bound, ∀ info, Γ x = some info → SlotValueWF bound ext Γ st x info

/-- 核心引理（Ω₃ 视图锚定）：任何满足 TokenAnchors 的堆块 id 在当前堆中必定物理存活（绝非 freed / unallocated） -/
theorem tokenAnchors_implies_live
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {tok : OriginToken} {id : AllocId}
    (hInv : StoreInv bound ext inFlight Γ st)
    (hAnc : TokenAnchors bound ext Γ st tok id) :
    id < st.nextId ∧
    ((∃ payload, st.heap id = .liveUnique payload) ∨
     (∃ rc payload, st.heap id = .liveRC rc payload ∧ 1 ≤ rc)) := by
  cases tok with
  | staticTok => cases hAnc
  | tempStmt  => cases hAnc
  | inParam p =>
      rcases hAnc with ⟨_, _, hExt⟩
      rcases hExt with hU | hR
      · obtain ⟨hlt, ⟨pl, hHeap⟩, _, _⟩ := hInv.ext_unique_ok id hU
        exact ⟨hlt, .inl ⟨pl, hHeap⟩⟩
      · obtain ⟨hlt, ⟨rc, pl, hHeap⟩⟩ := hInv.ext_rc_ok id hR
        obtain ⟨hrc1, _⟩ := hInv.rc_inv id rc pl hHeap
        exact ⟨hlt, .inr ⟨rc, pl, hHeap, hrc1⟩⟩
  | placeParam p =>
      rcases hAnc with ⟨hp, info, hGp, _, hNotMv, hKind⟩
      have hSlot := (hInv.slots_wf p hp info hGp).2.2 hNotMv
      rcases hKind with ⟨hTy, hVal⟩ | ⟨hTy, hVal⟩
      · rw [hTy] at hSlot
        rcases hSlot with ⟨id', pl, hlt, hS, hH⟩
        rw [hVal] at hS; injection hS with hEq; subst hEq
        exact ⟨hlt, .inl ⟨pl, hH⟩⟩
      · rw [hTy] at hSlot
        rcases hSlot with ⟨id', rc, pl, hlt, hS, hH, hrc1⟩
        rw [hVal] at hS; injection hS with hEq; subst hEq
        exact ⟨hlt, .inr ⟨rc, pl, hH, hrc1⟩⟩
  | localVar z =>
      rcases hAnc with ⟨hz, info, hGz, _, hNotMv, hKind⟩
      have hSlot := (hInv.slots_wf z hz info hGz).2.2 hNotMv
      rcases hKind with ⟨hTy, hVal⟩ | ⟨hTy, hVal⟩
      · rw [hTy] at hSlot
        rcases hSlot with ⟨id', pl, hlt, hS, hH⟩
        rw [hVal] at hS; injection hS with hEq; subst hEq
        exact ⟨hlt, .inl ⟨pl, hH⟩⟩
      · rw [hTy] at hSlot
        rcases hSlot with ⟨id', rc, pl, hlt, hS, hH, hrc1⟩
        rw [hVal] at hS; injection hS with hEq; subst hEq
        exact ⟨hlt, .inr ⟨rc, pl, hH, hrc1⟩⟩

/-- 表达式求值结果值的良构谓词 -/
def ExprValWF (bound : Nat) (ext : ExtEnv) (Γ : StaticCtx) (st : MState)
    (τ : Ty) (origins : List OriginToken) (v : RVal)
    (prevFlight newFlight : Option AllocId) : Prop :=
  match τ with
  | .int       => newFlight = prevFlight ∧ ∃ n, v = .vInt n
  | .uniqueBuf => prevFlight = none ∧ ∃ id, v = .vUnique id ∧ newFlight = some id
  | .sharedStr =>
      newFlight = prevFlight ∧
      ∃ id rc payload, id < st.nextId ∧ v = .vShared id ∧ st.heap id = .liveRC rc payload ∧
        1 ≤ rc ∧ ext.extRC id + countSharedUpTo bound Γ st.slots id + 1 ≤ rc
  | .viewSlice =>
      newFlight = prevFlight ∧
      ((∃ lit, v = .vViewStatic lit) ∨
       (∃ id, v = .vViewHeap id ∧ ∃ tok ∈ origins, TokenAnchors bound ext Γ st tok id))
  | _          => False

/-! ## 3. 核心原子状态转移保持引理（Composable Micro-Transitions） -/

theorem setSlot_idem (ρ : VarId → RVal) (x : VarId) (v1 v2 : RVal) :
    setSlot (setSlot ρ x v1) x v2 = setSlot ρ x v2 := by
  funext y
  by_cases h : y = x <;> simp [setSlot, h]

theorem setCtx_idem (Γ : StaticCtx) (x : VarId) (v1 v2 : Option SlotInfo) :
    setCtx (setCtx Γ x v1) x v2 = setCtx Γ x v2 := by
  funext y
  by_cases h : y = x <;> simp [setCtx, h]

theorem bne_moved_true {s : SigmaState} (h : s ≠ .moved) : (s != .moved) = true := by
  cases s <;> simp_all <;> rfl

/-- 核心解耦引理：若槽位 x 不是视图，且令牌 tok ≠ slotOriginToken info x，
    则修改槽位 x 的上下文与运行期值不会影响 tok 的锚定关系 -/
theorem tokenAnchors_preserved_other_slot
    {bound : Nat} {ext : ExtEnv} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} {info' : Option SlotInfo} {v' : RVal} {h' : AllocId → BlockState} {n' : AllocId}
    {tok : OriginToken} {k : AllocId}
    (hGx : Γ x = some info)
    (hNotView : info.ty.isView = false)
    (hNeTok : tok ≠ slotOriginToken info x)
    (hAnc : TokenAnchors bound ext Γ st tok k) :
    TokenAnchors bound ext (setCtx Γ x info') { heap := h', nextId := n', slots := setSlot st.slots x v' } tok k := by
  cases tok with
  | staticTok => cases hAnc
  | tempStmt  => cases hAnc
  | inParam p =>
      rcases hAnc with ⟨hp, ⟨ip, hGp, hL, hV⟩, hE⟩
      have hpx : p ≠ x := by
        intro hEq; subst hEq; rw [hGx] at hGp; injection hGp with hI; subst hI
        rw [hNotView] at hV; cases hV
      exact ⟨hp, ⟨ip, by simp [setCtx_ne _ _ _ _ hpx, hGp], hL, hV⟩, hE⟩
  | placeParam p =>
      rcases hAnc with ⟨hp, ip, hGp, hL, hNM, hK⟩
      have hpx : p ≠ x := by
        intro hEq; subst hEq; rw [hGx] at hGp; injection hGp with hI; subst hI
        cases hLand : info.landing with
        | none => simp [hLand] at hL
        | some l => exact hNeTok (by simp [slotOriginToken, hLand])
      exact ⟨hp, ip, by simp [setCtx_ne _ _ _ _ hpx, hGp], hL, hNM, by simp [setSlot_ne _ _ _ _ hpx]; exact hK⟩
  | localVar z =>
      rcases hAnc with ⟨hz, iz, hGz, hL, hNM, hK⟩
      have hzx : z ≠ x := by
        intro hEq; subst hEq; rw [hGx] at hGz; injection hGz with hI; subst hI
        cases hLand : info.landing with
        | none => exact hNeTok (by simp [slotOriginToken, hLand])
        | some l => simp [hLand] at hL
      exact ⟨hz, iz, by simp [setCtx_ne _ _ _ _ hzx, hGz], hL, hNM, by simp [setSlot_ne _ _ _ _ hzx]; exact hK⟩

/-- 辅助引理：同一槽位在两个非 `.moved` 状态间切换（如 Alive ↔ ReservedMut）且 origins/ty/landing 不变时保持 StoreInv -/
theorem storeInv_change_nonmoved_state
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} {newState : SigmaState}
    (hInv : StoreInv bound ext inFlight Γ st)
    (_hx : x < bound)
    (hGx : Γ x = some info)
    (hOld : info.state ≠ .moved)
    (hNew : newState ≠ .moved) :
    StoreInv bound ext inFlight (setCtx Γ x (some { info with state := newState })) st := by
  let info' : SlotInfo := { info with state := newState }
  let Γ' := setCtx Γ x (some info')
  change StoreInv bound ext inFlight Γ' st
  have hCountEq : ∀ id, countSharedUpTo bound Γ' st.slots id = countSharedUpTo bound Γ st.slots id := by
    intro id
    apply countShared_congr
    intro z _hz
    by_cases hzx : z = x
    · subst hzx
      dsimp only [Γ']
      simp [info', setCtx_eq, hGx, isLiveShared, bne_moved_true hOld, bne_moved_true hNew]
    · dsimp only [Γ']
      simp [setCtx_ne _ _ _ _ hzx]
  have hAnc : ∀ tok id, TokenAnchors bound ext Γ st tok id → TokenAnchors bound ext Γ' st tok id := by
    intro tok id hA
    cases tok with
    | staticTok => cases hA
    | tempStmt  => cases hA
    | inParam p =>
        rcases hA with ⟨hp, ⟨ip, hGp, hL, hV⟩, hE⟩
        by_cases hpx : p = x
        · subst hpx; rw [hGx] at hGp; injection hGp with hEq; subst hEq
          exact ⟨hp, ⟨info', by dsimp only [Γ']; simp, hL, hV⟩, hE⟩
        · exact ⟨hp, ⟨ip, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hpx, hGp], hL, hV⟩, hE⟩
    | placeParam p =>
        rcases hA with ⟨hp, ip, hGp, hL, hNM, hK⟩
        by_cases hpx : p = x
        · subst hpx; rw [hGx] at hGp; injection hGp with hEq; subst hEq
          exact ⟨hp, info', by dsimp only [Γ']; simp, hL, hNew, hK⟩
        · exact ⟨hp, ip, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hpx, hGp], hL, hNM, hK⟩
    | localVar z =>
        rcases hA with ⟨hz, iz, hGz, hL, hNM, hK⟩
        by_cases hzx : z = x
        · subst hzx; rw [hGx] at hGz; injection hGz with hEq; subst hEq
          exact ⟨hz, info', by dsimp only [Γ']; simp, hL, hNew, hK⟩
        · exact ⟨hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hL, hNM, hK⟩
  refine {
    unalloc_above := hInv.unalloc_above
    ext_unique_ok := by
      intro id hExt
      obtain ⟨hlt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok id hExt
      refine ⟨hlt, hLive, hFl, ?_⟩
      intro z hz iz hGz hNM hTy
      by_cases hzx : z = x
      · subst hzx
        dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hEq; subst hEq
        exact hNoSlot z hz info hGx hOld hTy
      · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        exact hNoSlot z hz iz hGz hNM hTy
    ext_rc_ok := hInv.ext_rc_ok
    flight_ok := by
      intro id hFl
      obtain ⟨hlt, hLive, hNoExt, hNoSlot⟩ := hInv.flight_ok id hFl
      refine ⟨hlt, hLive, hNoExt, ?_⟩
      intro z hz iz hGz hNM hTy
      by_cases hzx : z = x
      · subst hzx
        dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hEq; subst hEq
        exact hNoSlot z hz info hGx hOld hTy
      · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        exact hNoSlot z hz iz hGz hNM hTy
    rc_inv := by
      intro id rc pl hH
      rw [hCountEq id]
      exact hInv.rc_inv id rc pl hH
    unique_disjoint := by
      intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      have hGa0 : ∃ ia0, Γ a = some ia0 ∧ ia0.state ≠ .moved ∧ ia0.ty = .uniqueBuf := by
        by_cases hax : a = x
        · subst hax
          dsimp only [Γ'] at hGa; rw [setCtx_eq] at hGa; injection hGa with hEq; subst hEq
          exact ⟨info, hGx, hOld, hTya⟩
        · dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
          exact ⟨ia, hGa, hNMa, hTya⟩
      have hGb0 : ∃ ib0, Γ b = some ib0 ∧ ib0.state ≠ .moved ∧ ib0.ty = .uniqueBuf := by
        by_cases hbx : b = x
        · subst hbx
          dsimp only [Γ'] at hGb; rw [setCtx_eq] at hGb; injection hGb with hEq; subst hEq
          exact ⟨info, hGx, hOld, hTyb⟩
        · dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
          exact ⟨ib, hGb, hNMb, hTyb⟩
      rcases hGa0 with ⟨ia0, h1, h2, h3⟩
      rcases hGb0 with ⟨ib0, h4, h5, h6⟩
      exact hInv.unique_disjoint a b ha hb hab ia0 ib0 h1 h4 h2 h5 h3 h6
    unique_accounted := by
      intro id pl hH
      rcases hInv.unique_accounted id pl hH with hE | hF | ⟨z, hz, iz, hGz, hNM, hTy, hS⟩
      · exact .inl hE
      · exact .inr (.inl hF)
      · refine .inr (.inr ?_)
        by_cases hzx : z = x
        · subst hzx; rw [hGx] at hGz; injection hGz with hEq; subst hEq
          exact ⟨z, hz, info', by dsimp only [Γ']; simp, hNew, hTy, hS⟩
        · exact ⟨z, hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hNM, hTy, hS⟩
    slots_wf := by
      intro z hz iz hGz
      by_cases hzx : z = x
      · subst hzx
        dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hEq; subst hEq
        have wf0 := hInv.slots_wf z hz info hGx
        refine ⟨wf0.1, fun hMv => absurd hMv hNew, fun _ => ?_⟩
        exact slotActiveWF_transfer wf0.1 (wf0.2.2 hOld) rfl (Nat.le_refl _)
          (fun _ _ _ _ hH => hH)
          (fun _ rc _ _ _ hH h1 => ⟨rc, hH, h1⟩)
          (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
      · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        have wf0 := hInv.slots_wf z hz iz hGz
        refine ⟨wf0.1, wf0.2.1, fun hNM => ?_⟩
        exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) rfl (Nat.le_refl _)
          (fun _ _ _ _ hH => hH)
          (fun _ rc _ _ _ hH h1 => ⟨rc, hH, h1⟩)
          (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
  }

/-- 原子转移 1：分配全新独占块 `st.nextId` 进入在途状态 `some st.nextId` -/
theorem alloc_unique_step
    {bound : Nat} {ext : ExtEnv} {Γ : StaticCtx} {st : MState} (init : Int)
    (hInv : StoreInv bound ext none Γ st) :
    StoreInv bound ext (some st.nextId) Γ
      { st with heap := setHeap st.heap st.nextId (.liveUnique init), nextId := st.nextId + 1 } := by
  let st' : MState := { st with heap := setHeap st.heap st.nextId (.liveUnique init), nextId := st.nextId + 1 }
  change StoreInv bound ext (some st.nextId) Γ st'
  have hNext : st'.nextId = st.nextId + 1 := rfl
  have hAnc : ∀ tok k, TokenAnchors bound ext Γ st tok k → TokenAnchors bound ext Γ st' tok k := by
    intro tok k hA
    cases tok <;> exact hA
  refine {
    unalloc_above := by
      intro k hk
      rw [hNext] at hk
      have hne : k ≠ st.nextId := Nat.ne_of_gt hk
      dsimp only [st']
      rw [setHeap_ne _ _ _ _ hne]
      exact hInv.unalloc_above k (Nat.le_of_succ_le hk)
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hlt, ⟨pl, hH⟩, _, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
      refine ⟨by rw [hNext]; exact Nat.lt_succ_of_lt hlt,
        ⟨pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, ?_, hNoSlot⟩
      intro hEq; injection hEq with hEq'; exact hne hEq'.symm
    ext_rc_ok := by
      intro k hExt
      obtain ⟨hlt, rc, pl, hH⟩ := hInv.ext_rc_ok k hExt
      have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
      exact ⟨by rw [hNext]; exact Nat.lt_succ_of_lt hlt,
        rc, pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩
    flight_ok := by
      intro k hFl
      injection hFl with hEq; subst hEq
      refine ⟨by rw [hNext]; exact Nat.lt_succ_self _, ⟨init, by dsimp only [st']; simp⟩, ?_, ?_⟩
      · cases hE : ext.extUnique st.nextId
        · rfl
        · obtain ⟨hlt, _⟩ := hInv.ext_unique_ok st.nextId hE
          exact absurd hlt (Nat.lt_irrefl _)
      · intro z hz iz hGz hNM hTy hVal
        have wf := (hInv.slots_wf z hz iz hGz).2.2 hNM
        simp only [SlotActiveWF, hTy] at wf
        rcases wf with ⟨id', _, hlt, hS, _⟩
        change st.slots z = .vUnique st.nextId at hVal
        rw [hVal] at hS; injection hS with hEq
        exact Nat.ne_of_lt hlt hEq.symm
    rc_inv := by
      intro k rc pl hH
      by_cases hkid : k = st.nextId
      · subst hkid; dsimp only [st'] at hH; simp at hH
      · dsimp only [st'] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
        exact hInv.rc_inv k rc pl hH
    unique_disjoint := hInv.unique_disjoint
    unique_accounted := by
      intro k pl hH
      by_cases hkid : k = st.nextId
      · subst hkid; exact .inr (.inl rfl)
      · dsimp only [st'] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
        rcases hInv.unique_accounted k pl hH with hE | hF | hS
        · exact .inl hE
        · cases hF
        · exact .inr (.inr hS)
    slots_wf := by
      intro z hz iz hGz
      have wf0 := hInv.slots_wf z hz iz hGz
      refine ⟨wf0.1, wf0.2.1, fun hNM => ?_⟩
      have body0 := wf0.2.2 hNM
      exact slotActiveWF_transfer wf0.1 body0 rfl (by rw [hNext]; exact Nat.le_succ _)
        (fun k pl hTy hS hH => by
          simp only [SlotActiveWF, hTy] at body0
          rcases body0 with ⟨k', _, hlt, hS', _⟩
          rw [hS] at hS'; injection hS' with hEq; subst hEq
          have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
          dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH)
        (fun k rc pl hTy hS hH hrc1 => by
          simp only [SlotActiveWF, hTy] at body0
          rcases body0 with ⟨k', _, _, hlt, hS', _, _⟩
          rw [hS] at hS'; injection hS' with hEq; subst hEq
          have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
          exact ⟨rc, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH, hrc1⟩)
        (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
  }

/-- 原子转移 2：分配全新 RC 共享字符串块 `st.nextId`（初始 rc = 1） -/
theorem alloc_shared_step
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState} (init : Int)
    (hInv : StoreInv bound ext inFlight Γ st) :
    StoreInv bound ext inFlight Γ
      { st with heap := setHeap st.heap st.nextId (.liveRC 1 init), nextId := st.nextId + 1 } ∧
    ExprValWF bound ext Γ
      { st with heap := setHeap st.heap st.nextId (.liveRC 1 init), nextId := st.nextId + 1 }
      .sharedStr [] (.vShared st.nextId) inFlight inFlight := by
  let st' : MState := { st with heap := setHeap st.heap st.nextId (.liveRC 1 init), nextId := st.nextId + 1 }
  change StoreInv bound ext inFlight Γ st' ∧
    ExprValWF bound ext Γ st' .sharedStr [] (.vShared st.nextId) inFlight inFlight
  have hNext : st'.nextId = st.nextId + 1 := rfl
  have hExtRC0 : ext.extRC st.nextId = 0 := by
    by_cases hPos : 1 ≤ ext.extRC st.nextId
    · obtain ⟨hlt, _⟩ := hInv.ext_rc_ok st.nextId hPos
      exact absurd hlt (Nat.lt_irrefl _)
    · omega
  have hCount0 : countSharedUpTo bound Γ st.slots st.nextId = 0 := by
    have hImpossible : ∀ n ≤ bound, countSharedUpTo n Γ st.slots st.nextId = 0 := by
      intro n hn
      induction n with
      | zero => rfl
      | succ n ih =>
          simp only [countSharedUpTo, ih (by omega)]
          cases hGn : Γ n with
          | none => simp [isLiveShared]
          | some inf =>
              by_cases hLS : isLiveShared (some inf) = true
              · simp only [isLiveShared, Bool.and_eq_true, beq_iff_eq, bne_iff_ne] at hLS
                have wf := (hInv.slots_wf n (by omega) inf hGn).2.2 hLS.2
                simp only [SlotActiveWF, hLS.1] at wf
                rcases wf with ⟨k, _, _, hlt, hS, _⟩
                have hneId : k ≠ st.nextId := Nat.ne_of_lt hlt
                have hne : (st.slots n == RVal.vShared st.nextId) = false := by
                  rw [hS]
                  cases hB : (RVal.vShared k == RVal.vShared st.nextId)
                  · rfl
                  · simp [BEq.beq] at hB; exact absurd hB hneId
                simp [hne]
              · simp [hLS]
    exact hImpossible bound (Nat.le_refl _)
  have hStore : StoreInv bound ext inFlight Γ st' := {
    unalloc_above := by
      intro k hk
      rw [hNext] at hk
      have hne : k ≠ st.nextId := Nat.ne_of_gt hk
      dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]
      exact hInv.unalloc_above k (Nat.le_of_succ_le hk)
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hlt, ⟨pl, hH⟩, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
      exact ⟨by rw [hNext]; exact Nat.lt_succ_of_lt hlt,
        ⟨pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hFl, hNoSlot⟩
    ext_rc_ok := by
      intro k hExt
      obtain ⟨hlt, rc, pl, hH⟩ := hInv.ext_rc_ok k hExt
      have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
      exact ⟨by rw [hNext]; exact Nat.lt_succ_of_lt hlt,
        rc, pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩
    flight_ok := by
      intro k hFl
      obtain ⟨hlt, ⟨pl, hH⟩, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
      have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
      exact ⟨by rw [hNext]; exact Nat.lt_succ_of_lt hlt,
        ⟨pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hNoExt, hNoSlot⟩
    rc_inv := by
      intro k rc pl hH
      by_cases hkid : k = st.nextId
      · subst hkid
        dsimp only [st'] at hH; simp at hH
        rcases hH with ⟨rfl, rfl⟩
        change 1 ≤ 1 ∧ ext.extRC st.nextId + countSharedUpTo bound Γ st.slots st.nextId ≤ 1
        omega
      · dsimp only [st'] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
        exact hInv.rc_inv k rc pl hH
    unique_disjoint := hInv.unique_disjoint
    unique_accounted := by
      intro k pl hH
      by_cases hkid : k = st.nextId
      · subst hkid; dsimp only [st'] at hH; simp at hH
      · dsimp only [st'] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
        exact hInv.unique_accounted k pl hH
    slots_wf := by
      intro z hz iz hGz
      have wf0 := hInv.slots_wf z hz iz hGz
      refine ⟨wf0.1, wf0.2.1, fun hNM => ?_⟩
      have body0 := wf0.2.2 hNM
      exact slotActiveWF_transfer wf0.1 body0 rfl (by rw [hNext]; exact Nat.le_succ _)
        (fun k pl hTy hS hH => by
          simp only [SlotActiveWF, hTy] at body0
          rcases body0 with ⟨k', _, hlt, hS', _⟩
          rw [hS] at hS'; injection hS' with hEq; subst hEq
          have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
          dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH)
        (fun k rc pl hTy hS hH hrc1 => by
          simp only [SlotActiveWF, hTy] at body0
          rcases body0 with ⟨k', _, _, hlt, hS', _, _⟩
          rw [hS] at hS'; injection hS' with hEq; subst hEq
          have hne : k ≠ st.nextId := Nat.ne_of_lt hlt
          exact ⟨rc, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH, hrc1⟩)
        (fun k tok _ hMem hA => ⟨hMem, by cases tok <;> exact hA⟩)
  }
  refine ⟨hStore, rfl, st.nextId, 1, init, by rw [hNext]; exact Nat.lt_succ_self _,
    rfl, by dsimp only [st']; simp, by omega, ?_⟩
  change ext.extRC st.nextId + countSharedUpTo bound Γ st.slots st.nextId + 1 ≤ 1
  omega

/-- 原子转移 3：SharedValue 赋值隐式 retain（rc := rc + 1） -/
theorem retain_shared_step
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {id : AllocId} {rc : Nat} {payload : Int}
    (hInv : StoreInv bound ext inFlight Γ st)
    (hlt : id < st.nextId)
    (hHeap : st.heap id = .liveRC rc payload) :
    StoreInv bound ext inFlight Γ { st with heap := setHeap st.heap id (.liveRC (rc + 1) payload) } ∧
    ExprValWF bound ext Γ { st with heap := setHeap st.heap id (.liveRC (rc + 1) payload) }
      .sharedStr [] (.vShared id) inFlight inFlight := by
  let st' : MState := { st with heap := setHeap st.heap id (.liveRC (rc + 1) payload) }
  change StoreInv bound ext inFlight Γ st' ∧ ExprValWF bound ext Γ st' .sharedStr [] (.vShared id) inFlight inFlight
  obtain ⟨hrc1, hBound⟩ := hInv.rc_inv id rc payload hHeap
  have hStore : StoreInv bound ext inFlight Γ st' := {
    unalloc_above := by
      intro k hk
      change st.nextId ≤ k at hk
      have hne : k ≠ id := Nat.ne_of_gt (Nat.lt_of_lt_of_le hlt hk)
      dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]
      exact hInv.unalloc_above k hk
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hklt, ⟨pl, hH⟩, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      have hne : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
      exact ⟨hklt, ⟨pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hFl, hNoSlot⟩
    ext_rc_ok := by
      intro k hExt
      obtain ⟨hklt, rc0, pl0, hH⟩ := hInv.ext_rc_ok k hExt
      by_cases hkid : k = id
      · subst hkid; exact ⟨hklt, rc + 1, payload, by dsimp only [st']; simp⟩
      · exact ⟨hklt, rc0, pl0, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hkid]; exact hH⟩
    flight_ok := by
      intro k hFl
      obtain ⟨hklt, ⟨pl, hH⟩, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
      have hne : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
      exact ⟨hklt, ⟨pl, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hNoExt, hNoSlot⟩
    rc_inv := by
      intro k rc0 pl0 hH
      by_cases hkid : k = id
      · subst hkid; dsimp only [st'] at hH; simp at hH; rcases hH with ⟨rfl, rfl⟩
        change 1 ≤ rc + 1 ∧ ext.extRC k + countSharedUpTo bound Γ st.slots k ≤ rc + 1
        omega
      · dsimp only [st'] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
        exact hInv.rc_inv k rc0 pl0 hH
    unique_disjoint := hInv.unique_disjoint
    unique_accounted := by
      intro k pl hH
      by_cases hkid : k = id
      · subst hkid; dsimp only [st'] at hH; simp at hH
      · dsimp only [st'] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
        exact hInv.unique_accounted k pl hH
    slots_wf := by
      intro z hz iz hGz
      have wf0 := hInv.slots_wf z hz iz hGz
      refine ⟨wf0.1, wf0.2.1, fun hNM => ?_⟩
      exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) rfl (Nat.le_refl _)
        (fun k pl _ _ hH => by
          have hne : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
          dsimp only [st']; rw [setHeap_ne _ _ _ _ hne]; exact hH)
        (fun k rc0 pl0 _ _ hH hrc0 => by
          by_cases hkid : k = id
          · subst hkid; rw [hHeap] at hH; injection hH with h1 h2; subst h1; subst h2
            exact ⟨rc + 1, by dsimp only [st']; simp, by omega⟩
          · exact ⟨rc0, by dsimp only [st']; rw [setHeap_ne _ _ _ _ hkid]; exact hH, hrc0⟩)
        (fun k tok _ hMem hA => ⟨hMem, by cases tok <;> exact hA⟩)
  }
  refine ⟨hStore, rfl, id, rc + 1, payload, hlt, rfl, by dsimp only [st']; simp, by omega, ?_⟩
  change ext.extRC id + countSharedUpTo bound Γ st.slots id + 1 ≤ rc + 1
  omega

/-- 原子转移 4：从未冻结独占槽 x 抽出值进入在途状态 `some id`（对应 `moveSlot x` 的 UniqueMove 分支） -/
theorem extract_unique_slot
    {bound : Nat} {ext : ExtEnv} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} {id : AllocId} {payload : Int}
    (hInv : StoreInv bound ext none Γ st)
    (hx : x < bound)
    (hGx : Γ x = some info)
    (hTy : info.ty = .uniqueBuf)
    (hAlive : info.state = .alive)
    (hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false)
    (hlt : id < st.nextId)
    (hSlot : st.slots x = .vUnique id)
    (hHeap : st.heap id = .liveUnique payload) :
    StoreInv bound ext (some id)
      (setCtx Γ x (some { info with state := .moved }))
      { st with slots := setSlot st.slots x .vMoved } := by
  let info' : SlotInfo := { info with state := .moved }
  let Γ' := setCtx Γ x (some info')
  let st' : MState := { st with slots := setSlot st.slots x .vMoved }
  change StoreInv bound ext (some id) Γ' st'
  have hNotMv : info.state ≠ .moved := by rw [hAlive]; decide
  have hNotView : info.ty.isView = false := by rw [hTy]; rfl
  have hCountEq : ∀ k, countSharedUpTo bound Γ' st'.slots k = countSharedUpTo bound Γ st.slots k := by
    intro k
    apply countShared_congr
    intro z hz
    by_cases hzx : z = x
    · subst hzx; simp [Γ', info', hGx, hTy, isLiveShared]
    · simp [Γ', st', setCtx_ne _ _ _ _ hzx, setSlot_ne _ _ _ _ hzx]
  refine {
    unalloc_above := hInv.unalloc_above
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hklt, hLive, _, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      have hkid : k ≠ id := by
        intro hEq; subst hEq
        exact hNoSlot x hx info hGx hNotMv hTy hSlot
      refine ⟨hklt, hLive, ?_, ?_⟩
      · intro hEq; injection hEq with hEq'; exact hkid hEq'.symm
      · intro z hz iz hGz hNMz hTyz
        by_cases hzx : z = x
        · subst hzx; simp [Γ', info'] at hGz; subst hGz; exact absurd rfl hNMz
        · simp [Γ', setCtx_ne _ _ _ _ hzx] at hGz
          simp only [st', setSlot_ne _ _ _ _ hzx]
          exact hNoSlot z hz iz hGz hNMz hTyz
    ext_rc_ok := hInv.ext_rc_ok
    flight_ok := by
      intro k hFl
      injection hFl with hEq; subst hEq
      refine ⟨hlt, ⟨payload, hHeap⟩, ?_, ?_⟩
      · cases hE : ext.extUnique id
        · rfl
        · obtain ⟨_, _, _, hNoSlot⟩ := hInv.ext_unique_ok id hE
          exact absurd hSlot (hNoSlot x hx info hGx hNotMv hTy)
      · intro z hz iz hGz hNMz hTyz hVal
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          exact absurd rfl hNMz
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          dsimp only [st'] at hVal; rw [setSlot_ne _ _ _ _ hzx] at hVal
          have hDisj := hInv.unique_disjoint x z hx hz (Ne.symm hzx) info iz hGx hGz hNotMv hNMz hTy hTyz
          exact hDisj (hSlot.trans hVal.symm)
    rc_inv := by
      intro k rc pl hH
      rw [hCountEq k]
      exact hInv.rc_inv k rc pl hH
    unique_disjoint := by
      intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      have hax : a ≠ x := by intro h; subst h; simp [Γ', info'] at hGa; subst hGa; exact hNMa rfl
      have hbx : b ≠ x := by intro h; subst h; simp [Γ', info'] at hGb; subst hGb; exact hNMb rfl
      simp [Γ', setCtx_ne _ _ _ _ hax] at hGa
      simp [Γ', setCtx_ne _ _ _ _ hbx] at hGb
      simp only [st', setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
      exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
    unique_accounted := by
      intro k pl hH
      by_cases hkid : k = id
      · subst hkid; exact .inr (.inl rfl)
      · rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
        · exact .inl hE
        · cases hF
        · have hzx : z ≠ x := by
            intro hEq; subst hEq; rw [hSlot] at hSz; injection hSz with hEq'; exact hkid hEq'.symm
          exact .inr (.inr ⟨z, hz, iz, by simp [Γ', setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
            by simp [st', setSlot_ne _ _ _ _ hzx, hSz]⟩)
    slots_wf := by
      intro z hz iz hGz
      by_cases hzx : z = x
      · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
        refine ⟨.inr (.inl hTy), fun _ _ => by dsimp only [st']; simp, fun hNM => absurd rfl hNM⟩
      · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        have wf0 := hInv.slots_wf z hz iz hGz
        refine ⟨wf0.1, fun hMv hND => by dsimp only [st']; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hND, fun hNM => ?_⟩
        exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [st']; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
          (fun _ _ _ _ hH => hH)
          (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
          (fun k tok hTyz hMem hA => by
            have hNotTok := not_frozen_no_live_view hNotF hz hGz (by rw [hTyz]; rfl) hNM
            have hNeTok : tok ≠ slotOriginToken info x := fun hEq => hNotTok (hEq ▸ hMem)
            exact ⟨hMem, tokenAnchors_preserved_other_slot hGx hNotView hNeTok hA⟩)
  }

/-- 原子转移 5：从未冻结共享槽 x 抽出值（对应 `moveSlot x` 的 SharedValue 分支，RC 不变但活跃槽计数 -1） -/
theorem extract_shared_slot
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} {id : AllocId} {rc : Nat} {payload : Int}
    (hInv : StoreInv bound ext inFlight Γ st)
    (hx : x < bound)
    (hGx : Γ x = some info)
    (hTy : info.ty = .sharedStr)
    (hAlive : info.state = .alive)
    (hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false)
    (hlt : id < st.nextId)
    (hSlot : st.slots x = .vShared id)
    (hHeap : st.heap id = .liveRC rc payload) :
    StoreInv bound ext inFlight
      (setCtx Γ x (some { info with state := .moved }))
      { st with slots := setSlot st.slots x .vMoved } ∧
    ExprValWF bound ext
      (setCtx Γ x (some { info with state := .moved }))
      { st with slots := setSlot st.slots x .vMoved }
      .sharedStr [] (.vShared id) inFlight inFlight := by
  let info' : SlotInfo := { info with state := .moved }
  let Γ' := setCtx Γ x (some info')
  let st' : MState := { st with slots := setSlot st.slots x .vMoved }
  change StoreInv bound ext inFlight Γ' st' ∧ ExprValWF bound ext Γ' st' .sharedStr [] (.vShared id) inFlight inFlight
  have hNotView : info.ty.isView = false := by rw [hTy]; rfl
  have hOldLS : isLiveShared (Γ x) = true := by simp [isLiveShared, hGx, hTy, hAlive]
  have hNewLS : isLiveShared (Γ' x) = false := by simp [Γ', info', isLiveShared]
  have hDeact : ∀ k, countSharedUpTo bound Γ st.slots k =
      countSharedUpTo bound Γ' st'.slots k + (if k = id then 1 else 0) := by
    intro k
    exact countShared_deactivate hx hOldLS hSlot hNewLS (fun z _ hzx =>
      ⟨by simp [Γ', setCtx_ne _ _ _ _ hzx], by simp [st', setSlot_ne _ _ _ _ hzx]⟩)
  obtain ⟨hrc1, hBound0⟩ := hInv.rc_inv id rc payload hHeap
  have hStore : StoreInv bound ext inFlight Γ' st' := {
    unalloc_above := hInv.unalloc_above
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hklt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      refine ⟨hklt, hLive, hFl, ?_⟩
      intro z hz iz hGz hNMz hTyz
      have hzx : z ≠ x := by intro h; subst h; simp [Γ', info'] at hGz; subst hGz; exact hNMz rfl
      simp [Γ', setCtx_ne _ _ _ _ hzx] at hGz
      simp only [st', setSlot_ne _ _ _ _ hzx]
      exact hNoSlot z hz iz hGz hNMz hTyz
    ext_rc_ok := hInv.ext_rc_ok
    flight_ok := by
      intro k hFl
      obtain ⟨hklt, hLive, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
      refine ⟨hklt, hLive, hNoExt, ?_⟩
      intro z hz iz hGz hNMz hTyz
      have hzx : z ≠ x := by intro h; subst h; simp [Γ', info'] at hGz; subst hGz; exact hNMz rfl
      simp [Γ', setCtx_ne _ _ _ _ hzx] at hGz
      simp only [st', setSlot_ne _ _ _ _ hzx]
      exact hNoSlot z hz iz hGz hNMz hTyz
    rc_inv := by
      intro k rc0 pl0 hH
      obtain ⟨h1, hB⟩ := hInv.rc_inv k rc0 pl0 hH
      have hD := hDeact k
      exact ⟨h1, by omega⟩
    unique_disjoint := by
      intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      have hax : a ≠ x := by intro h; subst h; simp [Γ', info'] at hGa; subst hGa; exact hNMa rfl
      have hbx : b ≠ x := by intro h; subst h; simp [Γ', info'] at hGb; subst hGb; exact hNMb rfl
      simp [Γ', setCtx_ne _ _ _ _ hax] at hGa
      simp [Γ', setCtx_ne _ _ _ _ hbx] at hGb
      simp only [st', setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
      exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
    unique_accounted := by
      intro k pl hH
      rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
      · exact .inl hE
      · exact .inr (.inl hF)
      · have hzx : z ≠ x := by intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; rw [hTy] at hTyz; cases hTyz
        exact .inr (.inr ⟨z, hz, iz, by simp [Γ', setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
          by simp [st', setSlot_ne _ _ _ _ hzx, hSz]⟩)
    slots_wf := by
      intro z hz iz hGz
      by_cases hzx : z = x
      · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
        refine ⟨.inr (.inr (.inl hTy)), fun _ _ => by dsimp only [st']; simp, fun hNM => absurd rfl hNM⟩
      · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        have wf0 := hInv.slots_wf z hz iz hGz
        refine ⟨wf0.1, fun hMv hND => by dsimp only [st']; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hND, fun hNM => ?_⟩
        exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [st']; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
          (fun _ _ _ _ hH => hH)
          (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
          (fun k tok hTyz hMem hA => by
            have hNotTok := not_frozen_no_live_view hNotF hz hGz (by rw [hTyz]; rfl) hNM
            have hNeTok : tok ≠ slotOriginToken info x := fun hEq => hNotTok (hEq ▸ hMem)
            exact ⟨hMem, tokenAnchors_preserved_other_slot hGx hNotView hNeTok hA⟩)
  }
  have hDid := hDeact id
  simp only [ ↓reduceIte ] at hDid
  refine ⟨hStore, rfl, id, rc, payload, hlt, rfl, hHeap, hrc1, ?_⟩
  omega

/-- 原子转移 6：析构一个未冻结的 Alive NeedsDrop 槽位 x（支持任意 `inFlight`，涵盖 dropSlot、覆写旧值析构、pushRealloc 与出口清理） -/
theorem extract_and_drop_slot
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} (newOrigins : List OriginToken)
    (hInv : StoreInv bound ext inFlight Γ st)
    (hx : x < bound)
    (hGx : Γ x = some info)
    (hND : info.ty.needsDrop = true)
    (hAlive : info.state = .alive)
    (hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false) :
    ∃ stDropped,
      st.slots x ≠ .vMoved ∧
      dropValue (st.slots x) { st with slots := setSlot st.slots x .vMoved } = .ok stDropped ∧
      stDropped.slots = setSlot st.slots x .vMoved ∧
      stDropped.nextId = st.nextId ∧
      StoreInv bound ext inFlight (setCtx Γ x (some { info with state := .moved, origins := newOrigins })) stDropped := by
  have wfX := hInv.slots_wf x hx info hGx
  have hNotMv : info.state ≠ .moved := by rw [hAlive]; decide
  let info' : SlotInfo := { info with state := .moved, origins := newOrigins }
  let Γ' := setCtx Γ x (some info')
  change ∃ stDropped,
    st.slots x ≠ .vMoved ∧
    dropValue (st.slots x) { st with slots := setSlot st.slots x .vMoved } = .ok stDropped ∧
    stDropped.slots = setSlot st.slots x .vMoved ∧
    stDropped.nextId = st.nextId ∧
    StoreInv bound ext inFlight Γ' stDropped
  rcases wfX.1 with hTy | hTy | hTy | hTy
  · rw [hTy] at hND; cases hND
  · -- 分支 A：独占缓冲 uniqueBuf → 堆块物理置 .freed
    have bodyX := wfX.2.2 hNotMv
    simp only [SlotActiveWF, hTy] at bodyX
    rcases bodyX with ⟨id, payload, hlt, hSlot, hHeap⟩
    let stDropped : MState := {
      heap   := setHeap st.heap id .freed
      nextId := st.nextId
      slots  := setSlot st.slots x .vMoved
    }
    have hDrop : dropValue (st.slots x) { st with slots := setSlot st.slots x .vMoved } = .ok stDropped := by
      simp [hSlot, dropValue, hHeap, stDropped]
    have hNotView : info.ty.isView = false := by rw [hTy]; rfl
    have hCountEq : ∀ k, countSharedUpTo bound Γ' stDropped.slots k = countSharedUpTo bound Γ st.slots k := by
      intro k; apply countShared_congr; intro z _hz
      by_cases hzx : z = x
      · subst hzx; dsimp only [Γ']; simp [info', hGx, hTy, isLiveShared]
      · dsimp only [Γ', stDropped]; simp [setCtx_ne _ _ _ _ hzx, setSlot_ne _ _ _ _ hzx]
    have hSlotNe : st.slots x ≠ .vMoved := by intro h; rw [hSlot] at h; cases h
    refine ⟨stDropped, hSlotNe, hDrop, rfl, rfl, {
      unalloc_above := by
        intro k hk
        change st.nextId ≤ k at hk
        have hne : k ≠ id := Nat.ne_of_gt (Nat.lt_of_lt_of_le hlt hk)
        dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]
        exact hInv.unalloc_above k hk
      ext_unique_ok := by
        intro k hExt
        obtain ⟨hklt, ⟨pl, hH⟩, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
        have hne : k ≠ id := by
          intro hEq; subst hEq; exact hNoSlot x hx info hGx hNotMv hTy hSlot
        refine ⟨hklt, ⟨pl, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hFl, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          exact hNMz rfl
        dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      ext_rc_ok := by
        intro k hExt
        obtain ⟨hklt, rc0, pl0, hH⟩ := hInv.ext_rc_ok k hExt
        have hne : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
        exact ⟨hklt, rc0, pl0, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩
      flight_ok := by
        intro k hFl
        obtain ⟨hklt, ⟨pl, hH⟩, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
        have hne : k ≠ id := by
          intro hEq; subst hEq; exact hNoSlot x hx info hGx hNotMv hTy hSlot
        refine ⟨hklt, ⟨pl, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hNoExt, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          exact hNMz rfl
        dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      rc_inv := by
        intro k rc0 pl0 hH
        by_cases hkid : k = id
        · subst hkid; dsimp only [stDropped] at hH; simp at hH
        · dsimp only [stDropped] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
          rw [hCountEq k]
          exact hInv.rc_inv k rc0 pl0 hH
      unique_disjoint := by
        intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
        have hax : a ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGa; rw [setCtx_eq] at hGa; injection hGa with hI; subst hI; exact hNMa rfl
        have hbx : b ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGb; rw [setCtx_eq] at hGb; injection hGb with hI; subst hI; exact hNMb rfl
        dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
        dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
        dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
        exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      unique_accounted := by
        intro k pl hH
        by_cases hkid : k = id
        · subst hkid; dsimp only [stDropped] at hH; simp at hH
        · dsimp only [stDropped] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
          rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
          · exact .inl hE
          · exact .inr (.inl hF)
          · have hzx : z ≠ x := by
              intro hEq; subst hEq; rw [hSlot] at hSz; injection hSz with hEq'; exact hkid hEq'.symm
            exact .inr (.inr ⟨z, hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
              by dsimp only [stDropped]; simp [setSlot_ne _ _ _ _ hzx, hSz]⟩)
      slots_wf := by
        intro z hz iz hGz
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          refine ⟨.inr (.inl hTy), fun _ _ => by dsimp only [stDropped]; simp, fun hNM => absurd rfl hNM⟩
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          have wf0 := hInv.slots_wf z hz iz hGz
          refine ⟨wf0.1, fun hMv hNDz => by dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hNDz, fun hNM => ?_⟩
          exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [stDropped]; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
            (fun k pl hTyz hS hH => by
              have hkid : k ≠ id := by
                intro hEq; subst hEq
                have hDisj := hInv.unique_disjoint x z hx hz (Ne.symm hzx) info iz hGx hGz hNotMv hNM hTy hTyz
                exact hDisj (hSlot.trans hS.symm)
              dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hkid]; exact hH)
            (fun k rc0 pl0 _ _ hH hrc0 => by
              have hkid : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
              exact ⟨rc0, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hkid]; exact hH, hrc0⟩)
            (fun k tok hTyz hMem hA => by
              have hNotTok := not_frozen_no_live_view hNotF hz hGz (by rw [hTyz]; rfl) hNM
              have hNeTok : tok ≠ slotOriginToken info x := fun hEq => hNotTok (hEq ▸ hMem)
              exact ⟨hMem, tokenAnchors_preserved_other_slot hGx hNotView hNeTok hA⟩)
    }⟩
  · -- 分支 B：引用计数字符串 sharedStr → rc = 1 时置 .freed，rc ≥ 2 时置 .liveRC (rc - 1)
    have bodyX := wfX.2.2 hNotMv
    simp only [SlotActiveWF, hTy] at bodyX
    rcases bodyX with ⟨id, rc, payload, hlt, hSlot, hHeap, hrc1⟩
    let newBs : BlockState := if rc == 1 then .freed else .liveRC (rc - 1) payload
    let stDropped : MState := {
      heap   := setHeap st.heap id newBs
      nextId := st.nextId
      slots  := setSlot st.slots x .vMoved
    }
    have hrcNe0 : (rc == 0) = false := by simp [BEq.beq]; omega
    have hDrop : dropValue (st.slots x) { st with slots := setSlot st.slots x .vMoved } = .ok stDropped := by
      simp only [hSlot, dropValue, hHeap, hrcNe0]
      by_cases h1 : (rc == 1) = true
      · simp [h1, stDropped, newBs]
      · simp [h1, stDropped, newBs]
    have hNotView : info.ty.isView = false := by rw [hTy]; rfl
    have hOldLS : isLiveShared (Γ x) = true := by simp [isLiveShared, hGx, hTy, hAlive]
    have hNewLS : isLiveShared (Γ' x) = false := by dsimp only [Γ']; simp [info', isLiveShared]
    have hDeact : ∀ k, countSharedUpTo bound Γ st.slots k =
        countSharedUpTo bound Γ' stDropped.slots k + (if k = id then 1 else 0) := by
      intro k
      exact countShared_deactivate hx hOldLS hSlot hNewLS (fun z _ hzx =>
        ⟨by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx],
         by dsimp only [stDropped]; simp [setSlot_ne _ _ _ _ hzx]⟩)
    obtain ⟨_, hBoundId⟩ := hInv.rc_inv id rc payload hHeap
    have hDid : countSharedUpTo bound Γ st.slots id = countSharedUpTo bound Γ' stDropped.slots id + 1 := by
      have h0 := hDeact id
      simp at h0
      exact h0
    -- 关键引理：若 rc = 1，则其余存活共享槽与外部 extRC 对 id 的计数必全为 0！
    have hOtherZero_of_rc1 : rc = 1 → ext.extRC id = 0 ∧ countSharedUpTo bound Γ' stDropped.slots id = 0 := by
      intro hrcEq1; omega
    have hSlotNe : st.slots x ≠ .vMoved := by intro h; rw [hSlot] at h; cases h
    refine ⟨stDropped, hSlotNe, hDrop, rfl, rfl, {
      unalloc_above := by
        intro k hk
        change st.nextId ≤ k at hk
        have hne : k ≠ id := Nat.ne_of_gt (Nat.lt_of_lt_of_le hlt hk)
        dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]
        exact hInv.unalloc_above k hk
      ext_unique_ok := by
        intro k hExt
        obtain ⟨hklt, ⟨pl, hH⟩, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
        have hne : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
        refine ⟨hklt, ⟨pl, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hFl, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI; exact hNMz rfl
        dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      ext_rc_ok := by
        intro k hExt
        obtain ⟨hklt, rc0, pl0, hH⟩ := hInv.ext_rc_ok k hExt
        by_cases hkid : k = id
        · subst hkid
          have hrcGt1 : rc ≠ 1 := fun h1 => by have := (hOtherZero_of_rc1 h1).1; omega
          have hB1 : (rc == 1) = false := by simp [BEq.beq]; exact hrcGt1
          exact ⟨hklt, rc - 1, payload, by dsimp only [stDropped, newBs]; simp [hB1]⟩
        · exact ⟨hklt, rc0, pl0, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hkid]; exact hH⟩
      flight_ok := by
        intro k hFl
        obtain ⟨hklt, ⟨pl, hH⟩, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
        have hne : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
        refine ⟨hklt, ⟨pl, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hne]; exact hH⟩, hNoExt, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI; exact hNMz rfl
        dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      rc_inv := by
        intro k rc0 pl0 hH
        by_cases hkid : k = id
        · subst hkid
          by_cases h1 : rc = 1
          · subst h1; dsimp only [stDropped, newBs] at hH; simp at hH
          · have hB1 : (rc == 1) = false := by simp [BEq.beq]; exact h1
            dsimp only [stDropped, newBs] at hH; simp [hB1] at hH
            rcases hH with ⟨rfl, rfl⟩
            change 1 ≤ rc - 1 ∧ ext.extRC k + countSharedUpTo bound Γ' stDropped.slots k ≤ rc - 1
            omega
        · dsimp only [stDropped] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
          obtain ⟨h1, hB⟩ := hInv.rc_inv k rc0 pl0 hH
          have hDk : countSharedUpTo bound Γ st.slots k = countSharedUpTo bound Γ' stDropped.slots k := by
            have h0 := hDeact k
            simp [hkid] at h0
            exact h0
          change 1 ≤ rc0 ∧ ext.extRC k + countSharedUpTo bound Γ' stDropped.slots k ≤ rc0
          omega
      unique_disjoint := by
        intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
        have hax : a ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGa; rw [setCtx_eq] at hGa; injection hGa with hI; subst hI; exact hNMa rfl
        have hbx : b ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGb; rw [setCtx_eq] at hGb; injection hGb with hI; subst hI; exact hNMb rfl
        dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
        dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
        dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
        exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      unique_accounted := by
        intro k pl hH
        by_cases hkid : k = id
        · subst hkid
          by_cases h1 : rc = 1
          · subst h1; dsimp only [stDropped, newBs] at hH; simp at hH
          · have hB1 : (rc == 1) = false := by simp [BEq.beq]; exact h1
            dsimp only [stDropped, newBs] at hH; simp [hB1] at hH
        · dsimp only [stDropped] at hH; rw [setHeap_ne _ _ _ _ hkid] at hH
          rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
          · exact .inl hE
          · exact .inr (.inl hF)
          · have hzx : z ≠ x := by
              intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; rw [hTy] at hTyz; cases hTyz
            exact .inr (.inr ⟨z, hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
              by dsimp only [stDropped]; simp [setSlot_ne _ _ _ _ hzx, hSz]⟩)
      slots_wf := by
        intro z hz iz hGz
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          refine ⟨.inr (.inr (.inl hTy)), fun _ _ => by dsimp only [stDropped]; simp, fun hNM => absurd rfl hNM⟩
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          have wf0 := hInv.slots_wf z hz iz hGz
          refine ⟨wf0.1, fun hMv hNDz => by dsimp only [stDropped]; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hNDz, fun hNM => ?_⟩
          exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [stDropped]; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
            (fun k pl _ _ hH => by
              have hkid : k ≠ id := by intro hEq; subst hEq; rw [hHeap] at hH; cases hH
              dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hkid]; exact hH)
            (fun k rc0 pl0 hTyz hS hH hrc0 => by
              by_cases hkid : k = id
              · subst hkid
                rw [hHeap] at hH; injection hH with h1 h2; subst h1; subst h2
                have hZLS : isLiveShared (Γ' z) = true := by
                  dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz, isLiveShared, hTyz, bne_moved_true hNM]
                have hZVal : stDropped.slots z = .vShared k := by
                  dsimp only [stDropped]; simp [setSlot_ne _ _ _ _ hzx, hS]
                have hPos := countShared_pos_of_holder hz hZLS hZVal
                have hrcGt1 : rc ≠ 1 := fun h1 => by have := (hOtherZero_of_rc1 h1).2; omega
                exact ⟨rc - 1, by dsimp only [stDropped, newBs]; simp [hrcGt1], by omega⟩
              · exact ⟨rc0, by dsimp only [stDropped]; rw [setHeap_ne _ _ _ _ hkid]; exact hH, hrc0⟩)
            (fun k tok hTyz hMem hA => by
              have hNotTok := not_frozen_no_live_view hNotF hz hGz (by rw [hTyz]; rfl) hNM
              have hNeTok : tok ≠ slotOriginToken info x := fun hEq => hNotTok (hEq ▸ hMem)
              exact ⟨hMem, tokenAnchors_preserved_other_slot hGx hNotView hNeTok hA⟩)
    }⟩
  · rw [hTy] at hND; cases hND

/-- 原子转移 7：将非 NeedsDrop 槽位（int / viewSlice）置为 `.moved`（用于 endScope 及非析构覆写前置步骤，不改变物理内存） -/
theorem clear_non_drop_slot
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo}
    (hInv : StoreInv bound ext inFlight Γ st)
    (hx : x < bound)
    (hGx : Γ x = some info)
    (hNoDrop : info.ty.needsDrop = false) :
    StoreInv bound ext inFlight (setCtx Γ x (some { info with state := .moved, origins := [] })) st := by
  let info' : SlotInfo := { info with state := .moved, origins := [] }
  let Γ' := setCtx Γ x (some info')
  change StoreInv bound ext inFlight Γ' st
  have wfX := hInv.slots_wf x hx info hGx
  have hNotOwnerTy : info.ty ≠ .uniqueBuf ∧ info.ty ≠ .sharedStr := by
    rcases wfX.1 with h | h | h | h <;> simp [h, Ty.needsDrop, Ty.hasUnique, Ty.hasShared] at hNoDrop ⊢
  have hCountEq : ∀ k, countSharedUpTo bound Γ' st.slots k = countSharedUpTo bound Γ st.slots k := by
    intro k; apply countShared_congr; intro z hz
    by_cases hzx : z = x
    · subst hzx; simp [Γ', info', hGx, isLiveShared, hNotOwnerTy.2]
    · simp [Γ', setCtx_ne _ _ _ _ hzx]
  have hAnc : ∀ tok k, TokenAnchors bound ext Γ st tok k → TokenAnchors bound ext Γ' st tok k := by
    intro tok k hA
    cases tok with
    | staticTok => cases hA
    | tempStmt  => cases hA
    | inParam p =>
        rcases hA with ⟨hp, ⟨ip, hGp, hL, hV⟩, hE⟩
        by_cases hpx : p = x
        · subst hpx; rw [hGx] at hGp; injection hGp with hI; subst hI
          exact ⟨hp, ⟨info', by simp [Γ'], hL, hV⟩, hE⟩
        · exact ⟨hp, ⟨ip, by simp [Γ', setCtx_ne _ _ _ _ hpx, hGp], hL, hV⟩, hE⟩
    | placeParam p =>
        rcases hA with ⟨hp, ip, hGp, hL, hNM, hK⟩
        have hpx : p ≠ x := by
          intro h; subst h; rw [hGx] at hGp; injection hGp with hI; subst hI
          rcases hK with ⟨h1, _⟩ | ⟨h2, _⟩
          · exact hNotOwnerTy.1 h1
          · exact hNotOwnerTy.2 h2
        exact ⟨hp, ip, by simp [Γ', setCtx_ne _ _ _ _ hpx, hGp], hL, hNM, hK⟩
    | localVar z =>
        rcases hA with ⟨hz, iz, hGz, hL, hNM, hK⟩
        have hzx : z ≠ x := by
          intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI
          rcases hK with ⟨h1, _⟩ | ⟨h2, _⟩
          · exact hNotOwnerTy.1 h1
          · exact hNotOwnerTy.2 h2
        exact ⟨hz, iz, by simp [Γ', setCtx_ne _ _ _ _ hzx, hGz], hL, hNM, hK⟩
  refine {
    unalloc_above := hInv.unalloc_above
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hklt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      refine ⟨hklt, hLive, hFl, ?_⟩
      intro z hz iz hGz hNMz hTyz
      have hzx : z ≠ x := by intro h; subst h; simp [Γ', info'] at hGz; subst hGz; exact hNMz rfl
      simp [Γ', setCtx_ne _ _ _ _ hzx] at hGz
      exact hNoSlot z hz iz hGz hNMz hTyz
    ext_rc_ok := hInv.ext_rc_ok
    flight_ok := by
      intro k hFl
      obtain ⟨hklt, hLive, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
      refine ⟨hklt, hLive, hNoExt, ?_⟩
      intro z hz iz hGz hNMz hTyz
      have hzx : z ≠ x := by intro h; subst h; simp [Γ', info'] at hGz; subst hGz; exact hNMz rfl
      simp [Γ', setCtx_ne _ _ _ _ hzx] at hGz
      exact hNoSlot z hz iz hGz hNMz hTyz
    rc_inv := by
      intro k rc0 pl0 hH
      rw [hCountEq k]
      exact hInv.rc_inv k rc0 pl0 hH
    unique_disjoint := by
      intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      have hax : a ≠ x := by intro h; subst h; simp [Γ', info'] at hGa; subst hGa; exact hNMa rfl
      have hbx : b ≠ x := by intro h; subst h; simp [Γ', info'] at hGb; subst hGb; exact hNMb rfl
      simp [Γ', setCtx_ne _ _ _ _ hax] at hGa
      simp [Γ', setCtx_ne _ _ _ _ hbx] at hGb
      exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
    unique_accounted := by
      intro k pl hH
      rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
      · exact .inl hE
      · exact .inr (.inl hF)
      · have hzx : z ≠ x := by
          intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI
          exact hNotOwnerTy.1 hTyz
        exact .inr (.inr ⟨z, hz, iz, by simp [Γ', setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz, hSz⟩)
    slots_wf := by
      intro z hz iz hGz
      by_cases hzx : z = x
      · subst hzx
        dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hEq; subst hEq
        refine ⟨wfX.1, ?_, fun hNM => absurd rfl hNM⟩
        intro _ hND
        dsimp only [info'] at hND
        rw [hNoDrop] at hND; cases hND
      · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        have wf0 := hInv.slots_wf z hz iz hGz
        refine ⟨wf0.1, wf0.2.1, fun hNM => ?_⟩
        exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) rfl (Nat.le_refl _)
          (fun _ _ _ _ hH => hH)
          (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
          (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
  }

/-- 原子转移 8：将求值得到的良构值 v 写入一个当前处于 `.moved` 的目标槽位 x，消化在途所有权回到 `none` -/
theorem store_slot_step
    {bound : Nat} {ext : ExtEnv} {newFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} {origins newOrigins : List OriginToken} {v : RVal}
    (hInv : StoreInv bound ext newFlight Γ st)
    (hx : x < bound)
    (hGx : Γ x = some info)
    (hMoved : info.state = .moved)
    (hOrigEq : info.ty = .viewSlice → newOrigins = origins)
    (hValWF : ExprValWF bound ext Γ st info.ty origins v none newFlight) :
    StoreInv bound ext none
      (setCtx Γ x (some { info with state := .alive, origins := newOrigins }))
      { st with slots := setSlot st.slots x v } := by
  let info' : SlotInfo := { info with state := .alive, origins := newOrigins }
  let Γ' := setCtx Γ x (some info')
  let st' : MState := { st with slots := setSlot st.slots x v }
  change StoreInv bound ext none Γ' st'
  have wfX := hInv.slots_wf x hx info hGx
  have hAnc : ∀ tok k, TokenAnchors bound ext Γ st tok k → TokenAnchors bound ext Γ' st' tok k := by
    intro tok k hA
    cases tok with
    | staticTok => cases hA
    | tempStmt  => cases hA
    | inParam p =>
        rcases hA with ⟨hp, ⟨ip, hGp, hL, hV⟩, hE⟩
        by_cases hpx : p = x
        · subst hpx; rw [hGx] at hGp; injection hGp with hI; subst hI
          exact ⟨hp, ⟨info', by simp [Γ'], hL, hV⟩, hE⟩
        · exact ⟨hp, ⟨ip, by simp [Γ', setCtx_ne _ _ _ _ hpx, hGp], hL, hV⟩, hE⟩
    | placeParam p =>
        rcases hA with ⟨hp, ip, hGp, hL, hNM, hK⟩
        have hpx : p ≠ x := by
          intro h; subst h; rw [hGx] at hGp; injection hGp with hI; subst hI; exact hNM hMoved
        exact ⟨hp, ip, by simp [Γ', setCtx_ne _ _ _ _ hpx, hGp], hL, hNM,
          by simp [st', setSlot_ne _ _ _ _ hpx]; exact hK⟩
    | localVar z =>
        rcases hA with ⟨hz, iz, hGz, hL, hNM, hK⟩
        have hzx : z ≠ x := by
          intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; exact hNM hMoved
        exact ⟨hz, iz, by simp [Γ', setCtx_ne _ _ _ _ hzx, hGz], hL, hNM,
          by simp [st', setSlot_ne _ _ _ _ hzx]; exact hK⟩
  rcases wfX.1 with hTy | hTy | hTy | hTy
  · -- 情况 1：写入 .int
    simp only [ExprValWF, hTy] at hValWF
    rcases hValWF with ⟨rfl, n, rfl⟩
    have hCountEq : ∀ k, countSharedUpTo bound Γ' st'.slots k = countSharedUpTo bound Γ st.slots k := by
      intro k; apply countShared_congr; intro z _hz
      by_cases hzx : z = x
      · subst hzx
        have hNotSh : (Ty.int == Ty.sharedStr) = false := rfl
        simp [Γ', info', hGx, hTy, isLiveShared, hNotSh]
      · simp [Γ', st', setCtx_ne _ _ _ _ hzx, setSlot_ne _ _ _ _ hzx]
    refine {
      unalloc_above := hInv.unalloc_above
      ext_unique_ok := by
        intro k hExt
        obtain ⟨hklt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
        refine ⟨hklt, hLive, hFl, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; simp [Γ', info'] at hGz; subst hGz; rw [hTy] at hTyz; cases hTyz
        simp [Γ', setCtx_ne _ _ _ _ hzx] at hGz
        simp only [st', setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      ext_rc_ok := hInv.ext_rc_ok
      flight_ok := fun _ h => by cases h
      rc_inv := fun k rc0 pl0 hH => by rw [hCountEq k]; exact hInv.rc_inv k rc0 pl0 hH
      unique_disjoint := by
        intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
        have hax : a ≠ x := by intro h; subst h; simp [Γ', info'] at hGa; subst hGa; rw [hTy] at hTya; cases hTya
        have hbx : b ≠ x := by intro h; subst h; simp [Γ', info'] at hGb; subst hGb; rw [hTy] at hTyb; cases hTyb
        simp [Γ', setCtx_ne _ _ _ _ hax] at hGa
        simp [Γ', setCtx_ne _ _ _ _ hbx] at hGb
        simp only [st', setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
        exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      unique_accounted := by
        intro k pl hH
        rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
        · exact .inl hE
        · cases hF
        · have hzx : z ≠ x := by intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; exact hNMz hMoved
          exact .inr (.inr ⟨z, hz, iz, by simp [Γ', setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
            by simp [st', setSlot_ne _ _ _ _ hzx, hSz]⟩)
      slots_wf := by
        intro z hz iz hGz
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          refine ⟨.inl hTy, fun hMv _ => SigmaState.noConfusion hMv, fun _ => ?_⟩
          simp only [SlotActiveWF, info', hTy]
          exact ⟨n, by dsimp only [st']; simp⟩
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          have wf0 := hInv.slots_wf z hz iz hGz
          refine ⟨wf0.1, fun hMv hND => by dsimp only [st']; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hND, fun hNM => ?_⟩
          exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [st']; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
            (fun _ _ _ _ hH => hH)
            (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
            (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
    }
  · -- 情况 2：写入 .uniqueBuf（消化 newFlight = some id 落入槽位 x！）
    simp only [ExprValWF, hTy] at hValWF
    rcases hValWF with ⟨_, id, rfl, rfl⟩
    obtain ⟨hlt, ⟨payload, hHeap⟩, hNoExt, hNoSlotFl⟩ := hInv.flight_ok id rfl
    have hCountEq : ∀ k, countSharedUpTo bound Γ' st'.slots k = countSharedUpTo bound Γ st.slots k := by
      intro k; apply countShared_congr; intro z _hz
      by_cases hzx : z = x
      · subst hzx
        have hNotSh : (Ty.uniqueBuf == Ty.sharedStr) = false := rfl
        simp [Γ', info', hGx, hTy, isLiveShared, hNotSh]
      · simp [Γ', st', setCtx_ne _ _ _ _ hzx, setSlot_ne _ _ _ _ hzx]
    refine {
      unalloc_above := hInv.unalloc_above
      ext_unique_ok := by
        intro k hExt
        obtain ⟨hklt, hLive, _, hNoSlot⟩ := hInv.ext_unique_ok k hExt
        have hkid : k ≠ id := by intro hEq; subst hEq; rw [hNoExt] at hExt; cases hExt
        refine ⟨hklt, hLive, (by intro h; cases h), ?_⟩
        intro z hz iz hGz hNMz hTyz
        by_cases hzx : z = x
        · subst hzx; simp [st']
          intro hEq; exact hkid hEq.symm
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          simp only [st', setSlot_ne _ _ _ _ hzx]
          exact hNoSlot z hz iz hGz hNMz hTyz
      ext_rc_ok := hInv.ext_rc_ok
      flight_ok := fun _ h => by cases h
      rc_inv := fun k rc0 pl0 hH => by rw [hCountEq k]; exact hInv.rc_inv k rc0 pl0 hH
      unique_disjoint := by
        intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
        by_cases hax : a = x
        · subst hax
          have hbx : b ≠ a := Ne.symm hab
          dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
          simp only [st', setSlot_eq, setSlot_ne _ _ _ _ hbx]
          intro hEq
          exact hNoSlotFl b hb ib hGb hNMb hTyb hEq.symm
        · by_cases hbx : b = x
          · subst hbx
            dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
            simp only [st', setSlot_eq, setSlot_ne _ _ _ _ hax]
            exact hNoSlotFl a ha ia hGa hNMa hTya
          · dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
            dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
            simp only [st', setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
            exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      unique_accounted := by
        intro k pl hH
        rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
        · exact .inl hE
        · injection hF with hEq; subst hEq
          exact .inr (.inr ⟨x, hx, info', by dsimp only [Γ']; simp, by simp [info'], hTy, by simp [st']⟩)
        · have hzx : z ≠ x := by intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; exact hNMz hMoved
          exact .inr (.inr ⟨z, hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
            by simp [st', setSlot_ne _ _ _ _ hzx, hSz]⟩)
      slots_wf := by
        intro z hz iz hGz
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          refine ⟨.inr (.inl hTy), fun hMv _ => SigmaState.noConfusion hMv, fun _ => ?_⟩
          simp only [SlotActiveWF, info', hTy]
          exact ⟨id, payload, hlt, by dsimp only [st']; simp, hHeap⟩
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          have wf0 := hInv.slots_wf z hz iz hGz
          refine ⟨wf0.1, fun hMv hND => by dsimp only [st']; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hND, fun hNM => ?_⟩
          exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [st']; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
            (fun _ _ _ _ hH => hH)
            (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
            (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
    }
  · -- 情况 3：写入 .sharedStr（激活共享槽 x，计数 +1 恰好由 ExprValWF 吸收）
    simp only [ExprValWF, hTy] at hValWF
    rcases hValWF with ⟨rfl, id, rc, payload, hlt, rfl, hHeap, hrc1, hBound⟩
    have hOldLS : isLiveShared (Γ x) = false := by simp [isLiveShared, hGx, hMoved]
    have hNewLS : isLiveShared (Γ' x) = true := by simp [Γ', info', isLiveShared, hTy]
    have hAct : ∀ k, countSharedUpTo bound Γ' st'.slots k =
        countSharedUpTo bound Γ st.slots k + (if k = id then 1 else 0) := by
      intro k
      exact countShared_activate hx hOldLS hNewLS (by simp [st']) (fun z _ hzx =>
        ⟨by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx], by simp [st', setSlot_ne _ _ _ _ hzx]⟩)
    refine {
      unalloc_above := hInv.unalloc_above
      ext_unique_ok := by
        intro k hExt
        obtain ⟨hklt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
        refine ⟨hklt, hLive, hFl, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI; rw [hTy] at hTyz; cases hTyz
        dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        simp only [st', setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      ext_rc_ok := hInv.ext_rc_ok
      flight_ok := fun _ h => by cases h
      rc_inv := by
        intro k rc0 pl0 hH
        have hAk := hAct k
        by_cases hkid : k = id
        · subst hkid; rw [hHeap] at hH; injection hH with h1 _; subst h1
          simp at hAk
          exact ⟨hrc1, by omega⟩
        · obtain ⟨h1, hB⟩ := hInv.rc_inv k rc0 pl0 hH
          simp [hkid] at hAk
          exact ⟨h1, by omega⟩
      unique_disjoint := by
        intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
        have hax : a ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGa; rw [setCtx_eq] at hGa; injection hGa with hI; subst hI; rw [hTy] at hTya; cases hTya
        have hbx : b ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGb; rw [setCtx_eq] at hGb; injection hGb with hI; subst hI; rw [hTy] at hTyb; cases hTyb
        dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
        dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
        simp only [st', setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
        exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      unique_accounted := by
        intro k pl hH
        rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
        · exact .inl hE
        · cases hF
        · have hzx : z ≠ x := by intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; exact hNMz hMoved
          exact .inr (.inr ⟨z, hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
            by simp [st', setSlot_ne _ _ _ _ hzx, hSz]⟩)
      slots_wf := by
        intro z hz iz hGz
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          refine ⟨.inr (.inr (.inl hTy)), fun hMv _ => SigmaState.noConfusion hMv, fun _ => ?_⟩
          simp only [SlotActiveWF, info', hTy]
          exact ⟨id, rc, payload, hlt, by dsimp only [st']; simp, hHeap, hrc1⟩
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          have wf0 := hInv.slots_wf z hz iz hGz
          refine ⟨wf0.1, fun hMv hND => by dsimp only [st']; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hND, fun hNM => ?_⟩
          exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [st']; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
            (fun _ _ _ _ hH => hH)
            (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
            (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
    }
  · -- 情况 4：写入 .viewSlice（Origin 锚定直接传递至 info'.origins）
    simp only [ExprValWF, hTy] at hValWF
    rcases hValWF with ⟨rfl, hViewVal⟩
    have hNOEq := hOrigEq hTy
    have hCountEq : ∀ k, countSharedUpTo bound Γ' st'.slots k = countSharedUpTo bound Γ st.slots k := by
      intro k; apply countShared_congr; intro z _hz
      by_cases hzx : z = x
      · subst hzx
        have hNotSh : (Ty.viewSlice == Ty.sharedStr) = false := rfl
        simp [Γ', info', hGx, hTy, isLiveShared, hNotSh]
      · simp [Γ', st', setCtx_ne _ _ _ _ hzx, setSlot_ne _ _ _ _ hzx]
    refine {
      unalloc_above := hInv.unalloc_above
      ext_unique_ok := by
        intro k hExt
        obtain ⟨hklt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
        refine ⟨hklt, hLive, hFl, ?_⟩
        intro z hz iz hGz hNMz hTyz
        have hzx : z ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI; rw [hTy] at hTyz; cases hTyz
        dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
        simp only [st', setSlot_ne _ _ _ _ hzx]
        exact hNoSlot z hz iz hGz hNMz hTyz
      ext_rc_ok := hInv.ext_rc_ok
      flight_ok := fun _ h => by cases h
      rc_inv := fun k rc0 pl0 hH => by rw [hCountEq k]; exact hInv.rc_inv k rc0 pl0 hH
      unique_disjoint := by
        intro a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
        have hax : a ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGa; rw [setCtx_eq] at hGa; injection hGa with hI; subst hI; rw [hTy] at hTya; cases hTya
        have hbx : b ≠ x := by
          intro h; subst h; dsimp only [Γ'] at hGb; rw [setCtx_eq] at hGb; injection hGb with hI; subst hI; rw [hTy] at hTyb; cases hTyb
        dsimp only [Γ'] at hGa; rw [setCtx_ne _ _ _ _ hax] at hGa
        dsimp only [Γ'] at hGb; rw [setCtx_ne _ _ _ _ hbx] at hGb
        simp only [st', setSlot_ne _ _ _ _ hax, setSlot_ne _ _ _ _ hbx]
        exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb hNMa hNMb hTya hTyb
      unique_accounted := by
        intro k pl hH
        rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
        · exact .inl hE
        · cases hF
        · have hzx : z ≠ x := by intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI; exact hNMz hMoved
          exact .inr (.inr ⟨z, hz, iz, by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx, hGz], hNMz, hTyz,
            by simp [st', setSlot_ne _ _ _ _ hzx, hSz]⟩)
      slots_wf := by
        intro z hz iz hGz
        by_cases hzx : z = x
        · subst hzx; dsimp only [Γ'] at hGz; rw [setCtx_eq] at hGz; injection hGz with hI; subst hI
          refine ⟨.inr (.inr (.inr hTy)), fun hMv _ => SigmaState.noConfusion hMv, fun _ => ?_⟩
          simp only [SlotActiveWF, info', hTy]
          rcases hViewVal with ⟨lit, rfl⟩ | ⟨id, rfl, tok, hMem, hA⟩
          · exact .inl ⟨lit, by dsimp only [st']; simp⟩
          · exact .inr ⟨id, by dsimp only [st']; simp, tok, by simp [hNOEq, hMem], hAnc tok id hA⟩
        · dsimp only [Γ'] at hGz; rw [setCtx_ne _ _ _ _ hzx] at hGz
          have wf0 := hInv.slots_wf z hz iz hGz
          refine ⟨wf0.1, fun hMv hND => by dsimp only [st']; rw [setSlot_ne _ _ _ _ hzx]; exact wf0.2.1 hMv hND, fun hNM => ?_⟩
          exact slotActiveWF_transfer wf0.1 (wf0.2.2 hNM) (by dsimp only [st']; simp [setSlot_ne _ _ _ _ hzx]) (Nat.le_refl _)
            (fun _ _ _ _ hH => hH)
            (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
            (fun k tok _ hMem hA => ⟨hMem, hAnc tok k hA⟩)
    }

/-- 原子转移 9：静态上下文 Origin 超集包含保持引理（用于 φ-Join 分支合并 mergeBranchCtx） -/
def CtxSubsumes (bound : Nat) (Γ Γ' : StaticCtx) : Prop :=
  ∀ z < bound,
    (Γ z = none ↔ Γ' z = none) ∧
    (∀ iz, Γ z = some iz → ∃ iz', Γ' z = some iz' ∧
      iz'.ty = iz.ty ∧ iz'.landing = iz.landing ∧ iz'.state = iz.state ∧
      (iz.ty.isView = true → iz.state ≠ .moved → ∀ tok ∈ iz.origins, tok ∈ iz'.origins))

theorem storeInv_subsumes
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {Γ Γ' : StaticCtx} {st : MState}
    (hSub : CtxSubsumes bound Γ Γ')
    (hInv : StoreInv bound ext inFlight Γ st) :
    StoreInv bound ext inFlight Γ' st := by
  have hFromPrime : ∀ z < bound, ∀ iz', Γ' z = some iz' →
      ∃ iz, Γ z = some iz ∧ iz'.ty = iz.ty ∧ iz'.landing = iz.landing ∧ iz'.state = iz.state := by
    intro z hz iz' hGz'
    cases hGz : Γ z with
    | none =>
        have hNone := (hSub z hz).1.mp hGz
        rw [hGz'] at hNone; cases hNone
    | some iz =>
        obtain ⟨iz2, hGz2, hTy, hL, hS, _⟩ := (hSub z hz).2 iz hGz
        rw [hGz'] at hGz2; injection hGz2 with hEq; subst hEq
        exact ⟨iz, rfl, hTy, hL, hS⟩
  have hCountEq : ∀ k, countSharedUpTo bound Γ' st.slots k = countSharedUpTo bound Γ st.slots k := by
    intro k; apply countShared_congr; intro z hz
    cases hGz : Γ z with
    | none =>
        have hNone := (hSub z hz).1.mp hGz
        simp [hNone, isLiveShared]
    | some iz =>
        obtain ⟨iz', hGz', hTy, _, hS, _⟩ := (hSub z hz).2 iz hGz
        simp [hGz', isLiveShared, hTy, hS]
  have hAnc : ∀ tok k, TokenAnchors bound ext Γ st tok k → TokenAnchors bound ext Γ' st tok k := by
    intro tok k hA
    cases tok with
    | staticTok => cases hA
    | tempStmt  => cases hA
    | inParam p =>
        rcases hA with ⟨hp, ⟨ip, hGp, hL, hV⟩, hE⟩
        obtain ⟨ip', hGp', hTy, hL', _, _⟩ := (hSub p hp).2 ip hGp
        exact ⟨hp, ⟨ip', hGp', by rw [hL']; exact hL, by rw [hTy]; exact hV⟩, hE⟩
    | placeParam p =>
        rcases hA with ⟨hp, ip, hGp, hL, hNM, hK⟩
        obtain ⟨ip', hGp', hTy, hL', hS, _⟩ := (hSub p hp).2 ip hGp
        exact ⟨hp, ip', hGp', by rw [hL']; exact hL, by rw [hS]; exact hNM, by rw [hTy]; exact hK⟩
    | localVar z =>
        rcases hA with ⟨hz, iz, hGz, hL, hNM, hK⟩
        obtain ⟨iz', hGz', hTy, hL', hS, _⟩ := (hSub z hz).2 iz hGz
        exact ⟨hz, iz', hGz', by rw [hL']; exact hL, by rw [hS]; exact hNM, by rw [hTy]; exact hK⟩
  refine {
    unalloc_above := hInv.unalloc_above
    ext_unique_ok := by
      intro k hExt
      obtain ⟨hklt, hLive, hFl, hNoSlot⟩ := hInv.ext_unique_ok k hExt
      refine ⟨hklt, hLive, hFl, ?_⟩
      intro z hz iz' hGz' hNM' hTy'
      obtain ⟨iz, hGz, hTy, _, hS⟩ := hFromPrime z hz iz' hGz'
      exact hNoSlot z hz iz hGz (hS ▸ hNM') (hTy ▸ hTy')
    ext_rc_ok := hInv.ext_rc_ok
    flight_ok := by
      intro k hFl
      obtain ⟨hklt, hLive, hNoExt, hNoSlot⟩ := hInv.flight_ok k hFl
      refine ⟨hklt, hLive, hNoExt, ?_⟩
      intro z hz iz' hGz' hNM' hTy'
      obtain ⟨iz, hGz, hTy, _, hS⟩ := hFromPrime z hz iz' hGz'
      exact hNoSlot z hz iz hGz (hS ▸ hNM') (hTy ▸ hTy')
    rc_inv := fun k rc0 pl0 hH => by rw [hCountEq k]; exact hInv.rc_inv k rc0 pl0 hH
    unique_disjoint := by
      intro a b ha hb hab ia' ib' hGa' hGb' hNMa' hNMb' hTya' hTyb'
      obtain ⟨ia, hGa, hTya, _, hSa⟩ := hFromPrime a ha ia' hGa'
      obtain ⟨ib, hGb, hTyb, _, hSb⟩ := hFromPrime b hb ib' hGb'
      exact hInv.unique_disjoint a b ha hb hab ia ib hGa hGb (hSa ▸ hNMa') (hSb ▸ hNMb') (hTya ▸ hTya') (hTyb ▸ hTyb')
    unique_accounted := by
      intro k pl hH
      rcases hInv.unique_accounted k pl hH with hE | hF | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
      · exact .inl hE
      · exact .inr (.inl hF)
      · obtain ⟨iz', hGz', hTy, _, hS, _⟩ := (hSub z hz).2 iz hGz
        exact .inr (.inr ⟨z, hz, iz', hGz', hS.symm ▸ hNMz, hTy.symm ▸ hTyz, hSz⟩)
    slots_wf := by
      intro z hz iz' hGz'
      obtain ⟨iz, hGz, hTy, _, hS⟩ := hFromPrime z hz iz' hGz'
      obtain ⟨iz2, hGz2, _, _, _, hOrigSub⟩ := (hSub z hz).2 iz hGz
      rw [hGz'] at hGz2; injection hGz2 with hEq; subst hEq
      have wf0 := hInv.slots_wf z hz iz hGz
      refine ⟨hTy.symm ▸ wf0.1, fun hMv' hND' => wf0.2.1 (hS ▸ hMv') (hTy ▸ hND'), fun hNM' => ?_⟩
      rw [hTy]
      exact slotActiveWF_transfer wf0.1 (wf0.2.2 (hS ▸ hNM')) rfl (Nat.le_refl _)
        (fun _ _ _ _ hH => hH)
        (fun _ rc0 _ _ _ hH h1 => ⟨rc0, hH, h1⟩)
        (fun k tok hTyz hMem hA =>
          ⟨hOrigSub (by rw [hTyz]; rfl) (hS ▸ hNM') tok hMem, hAnc tok k hA⟩)
  }

/-! ## 4. 表达式、语句与完整函数的机器检查健全性主定理 -/

/-- `verifyExpr` 对静态上下文 Γ 的结构作用：要么 Γ 不变，要么仅将某个 Alive 槽位置为 Moved -/
theorem verifyExpr_ctx_shape
    {bound : Nat} {Γ Γ1 : StaticCtx} {e : CoreExpr} {τ : Ty} {origins : List OriginToken}
    (hVer : verifyExpr bound Γ e = .ok (τ, origins, Γ1)) :
    Γ1 = Γ ∨ ∃ w iw, w < bound ∧ Γ w = some iw ∧ iw.state = .alive ∧
      Γ1 = setCtx Γ w (some { iw with state := .moved }) := by
  cases e with
  | litInt _ | staticView _ | allocUnique _ | allocShared _ =>
      simp [verifyExpr] at hVer
      exact .inl hVer.2.2.symm
  | copyBitwise x =>
      simp only [verifyExpr] at hVer
      split at hVer
      · cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · injection hVer with hEq; rcases hEq with ⟨_, _, rfl⟩; exact .inl rfl
                · split at hVer
                  · injection hVer with hEq; rcases hEq with ⟨_, _, rfl⟩; exact .inl rfl
                  · cases hVer
      · cases hVer
  | retainShared x | bufLen x | mkView x | readView x =>
      simp only [verifyExpr] at hVer
      split at hVer
      · cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · injection hVer with hEq; rcases hEq with ⟨_, _, rfl⟩; exact .inl rfl
                · cases hVer
      · cases hVer
  | moveSlot x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive : info.state = .alive := by
                    cases hs : info.state <;> simp [hs] at hNotNeAlive ⊢
                  split at hVer
                  · cases hVer
                  · split at hVer
                    · injection hVer with hEq; rcases hEq with ⟨_, _, rfl⟩
                      exact .inr ⟨x, info, hx, hGx, hAlive, rfl⟩
                    · cases hVer
      case isFalse => cases hVer
  | consumeAndRebuild x _ =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive : info.state = .alive := by
                    cases hs : info.state <;> simp [hs] at hNotNeAlive ⊢
                  split at hVer
                  · cases hVer
                  · split at hVer
                    · injection hVer with hEq; rcases hEq with ⟨_, _, rfl⟩
                      exact .inr ⟨x, info, hx, hGx, hAlive, rfl⟩
                    · cases hVer
      case isFalse => cases hVer

/-- 定理 1（`verifyExpr_sound`）：全部 11 类 CoreExpr 的求值无故障进展性与 StoreInv 保持 -/
theorem verifyExpr_sound
    {bound : Nat} {ext : ExtEnv} {Γ Γ1 : StaticCtx} {st : MState}
    {e : CoreExpr} {τ : Ty} {origins : List OriginToken}
    (hInv : StoreInv bound ext none Γ st)
    (hVer : verifyExpr bound Γ e = .ok (τ, origins, Γ1)) :
    ∃ v st1 newFlight,
      evalExpr e st = .ok (v, st1) ∧
      SupportedTy τ ∧
      StoreInv bound ext newFlight Γ1 st1 ∧
      ExprValWF bound ext Γ1 st1 τ origins v none newFlight := by
  cases e with
  | litInt n =>
      simp only [verifyExpr] at hVer
      injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
      exact ⟨.vInt n, st, none, rfl, .inl rfl, hInv, rfl, n, rfl⟩
  | staticView lit =>
      simp only [verifyExpr] at hVer
      injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
      exact ⟨.vViewStatic lit, st, none, rfl, .inr (.inr (.inr rfl)), hInv, rfl, .inl ⟨lit, rfl⟩⟩
  | allocUnique init =>
      simp only [verifyExpr] at hVer
      injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
      refine ⟨.vUnique st.nextId,
        { st with heap := setHeap st.heap st.nextId (.liveUnique init), nextId := st.nextId + 1 },
        some st.nextId, rfl, .inr (.inl rfl), alloc_unique_step init hInv, rfl, st.nextId, rfl, rfl⟩
  | allocShared init =>
      simp only [verifyExpr] at hVer
      injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
      obtain ⟨hStore, hVal⟩ := alloc_shared_step init hInv
      exact ⟨.vShared st.nextId,
        { st with heap := setHeap st.heap st.nextId (.liveRC 1 init), nextId := st.nextId + 1 },
        none, rfl, .inr (.inr (.inl rfl)), hStore, hVal⟩
  | copyBitwise x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotMvB
              have hNotMv : info.state ≠ .moved := by
                intro h; simp [h] at hNotMvB
              split at hVer
              · cases hVer
              · split at hVer
                · rename_i hTyB
                  have hTy : info.ty = .int := by simpa using hTyB
                  injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                  have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                  simp only [SlotActiveWF, hTy] at wf
                  rcases wf with ⟨n, hSlot⟩
                  exact ⟨.vInt n, st, none, by simp [evalExpr, hSlot], .inl rfl, hInv, rfl, n, rfl⟩
                · split at hVer
                  · rename_i hTyB
                    have hTy : info.ty = .viewSlice := by simpa using hTyB
                    injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                    have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                    simp only [SlotActiveWF, hTy] at wf
                    rcases wf with ⟨lit, hSlot⟩ | ⟨id, hSlot, tok, hMem, hAnc⟩
                    · exact ⟨.vViewStatic lit, st, none, by simp [evalExpr, hSlot],
                        .inr (.inr (.inr rfl)), hInv, rfl, .inl ⟨lit, rfl⟩⟩
                    · exact ⟨.vViewHeap id, st, none, by simp [evalExpr, hSlot],
                        .inr (.inr (.inr rfl)), hInv, rfl, .inr ⟨id, rfl, tok, hMem, hAnc⟩⟩
                  · cases hVer
      case isFalse => cases hVer
  | retainShared x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotMvB
              have hNotMv : info.state ≠ .moved := by intro h; simp [h] at hNotMvB
              split at hVer
              · cases hVer
              · split at hVer
                · rename_i hTyB
                  have hTy : info.ty = .sharedStr := by simpa using hTyB
                  injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                  have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                  simp only [SlotActiveWF, hTy] at wf
                  rcases wf with ⟨id, rc, payload, hlt, hSlot, hHeap, hrc1⟩
                  obtain ⟨hStore, hVal⟩ := retain_shared_step hInv hlt hHeap
                  exact ⟨.vShared id,
                    { st with heap := setHeap st.heap id (.liveRC (rc + 1) payload) },
                    none, by simp [evalExpr, hSlot, hHeap, hrc1],
                    .inr (.inr (.inl rfl)), hStore, hVal⟩
                · cases hVer
      case isFalse => cases hVer
  | moveSlot x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive : info.state = .alive := by
                    cases hs : info.state <;> simp [hs] at hNotNeAlive ⊢
                  have hNotMv : info.state ≠ .moved := by rw [hAlive]; decide
                  split at hVer
                  · cases hVer
                  · rename_i hNotFB
                    have hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false := by
                      cases hF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) <;> simp [hF] at hNotFB ⊢
                    split at hVer
                    · rename_i hTyOr
                      injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                      have hTyCases : info.ty = .uniqueBuf ∨ info.ty = .sharedStr := by
                        simpa [Bool.or_eq_true, beq_iff_eq] using hTyOr
                      have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                      rcases hTyCases with hTy | hTy
                      · simp only [SlotActiveWF, hTy] at wf
                        rcases wf with ⟨id, payload, hlt, hSlot, hHeap⟩
                        have hStore := extract_unique_slot hInv hx hGx hTy hAlive hNotF hlt hSlot hHeap
                        refine ⟨.vUnique id, { st with slots := setSlot st.slots x .vMoved }, some id,
                          by simp [evalExpr, hSlot, hHeap], .inr (.inl hTy), hStore, ?_⟩
                        simp [ExprValWF, hTy]
                      · simp only [SlotActiveWF, hTy] at wf
                        rcases wf with ⟨id, rc, payload, hlt, hSlot, hHeap, hrc1⟩
                        obtain ⟨hStore, hVal⟩ := extract_shared_slot hInv hx hGx hTy hAlive hNotF hlt hSlot hHeap
                        refine ⟨.vShared id, { st with slots := setSlot st.slots x .vMoved }, none,
                          by simp [evalExpr, hSlot, hHeap, hrc1], .inr (.inr (.inl hTy)), hStore, ?_⟩
                        simpa [hTy] using hVal
                    · cases hVer
      case isFalse => cases hVer
  | bufLen x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotMvB
              have hNotMv : info.state ≠ .moved := by intro h; simp [h] at hNotMvB
              split at hVer
              · cases hVer
              · split at hVer
                · rename_i hTyOr
                  injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                  have hTyCases : info.ty = .uniqueBuf ∨ info.ty = .sharedStr := by
                    simpa [Bool.or_eq_true, beq_iff_eq] using hTyOr
                  have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                  rcases hTyCases with hTy | hTy
                  · simp only [SlotActiveWF, hTy] at wf
                    rcases wf with ⟨id, payload, _, hSlot, hHeap⟩
                    exact ⟨.vInt payload, st, none, by simp [evalExpr, hSlot, hHeap],
                      .inl rfl, hInv, rfl, payload, rfl⟩
                  · simp only [SlotActiveWF, hTy] at wf
                    rcases wf with ⟨id, rc, payload, _, hSlot, hHeap, hrc1⟩
                    exact ⟨.vInt payload, st, none, by simp [evalExpr, hSlot, hHeap, hrc1],
                      .inl rfl, hInv, rfl, payload, rfl⟩
                · cases hVer
      case isFalse => cases hVer
  | mkView x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotMvB
              have hNotMv : info.state ≠ .moved := by intro h; simp [h] at hNotMvB
              split at hVer
              · cases hVer
              · split at hVer
                · rename_i hTyOr
                  injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                  have hTyCases : info.ty = .uniqueBuf ∨ info.ty = .sharedStr := by
                    simpa [Bool.or_eq_true, beq_iff_eq] using hTyOr
                  have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                  rcases hTyCases with hTy | hTy
                  · simp only [SlotActiveWF, hTy] at wf
                    rcases wf with ⟨id, payload, _, hSlot, hHeap⟩
                    have hAnc : TokenAnchors bound ext Γ st (slotOriginToken info x) id := by
                      cases hLand : info.landing with
                      | none =>
                          simp [slotOriginToken, hLand, TokenAnchors]
                          exact ⟨hx, info, hGx, hLand, hNotMv, .inl ⟨hTy, hSlot⟩⟩
                      | some l =>
                          simp [slotOriginToken, hLand, TokenAnchors]
                          exact ⟨hx, info, hGx, by simp [hLand], hNotMv, .inl ⟨hTy, hSlot⟩⟩
                    exact ⟨.vViewHeap id, st, none, by simp [evalExpr, hSlot, hHeap],
                      .inr (.inr (.inr rfl)), hInv, rfl, .inr ⟨id, rfl, slotOriginToken info x, by simp, hAnc⟩⟩
                  · simp only [SlotActiveWF, hTy] at wf
                    rcases wf with ⟨id, rc, payload, _, hSlot, hHeap, hrc1⟩
                    have hAnc : TokenAnchors bound ext Γ st (slotOriginToken info x) id := by
                      cases hLand : info.landing with
                      | none =>
                          simp [slotOriginToken, hLand, TokenAnchors]
                          exact ⟨hx, info, hGx, hLand, hNotMv, .inr ⟨hTy, hSlot⟩⟩
                      | some l =>
                          simp [slotOriginToken, hLand, TokenAnchors]
                          exact ⟨hx, info, hGx, by simp [hLand], hNotMv, .inr ⟨hTy, hSlot⟩⟩
                    exact ⟨.vViewHeap id, st, none, by simp [evalExpr, hSlot, hHeap, hrc1],
                      .inr (.inr (.inr rfl)), hInv, rfl, .inr ⟨id, rfl, slotOriginToken info x, by simp, hAnc⟩⟩
                · cases hVer
      case isFalse => cases hVer
  | readView x =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotMvB
              have hNotMv : info.state ≠ .moved := by intro h; simp [h] at hNotMvB
              split at hVer
              · cases hVer
              · split at hVer
                · rename_i hTyB
                  have hTy : info.ty = .viewSlice := by simpa using hTyB
                  injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                  have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                  simp only [SlotActiveWF, hTy] at wf
                  rcases wf with ⟨lit, hSlot⟩ | ⟨id, hSlot, tok, _, hAnc⟩
                  · exact ⟨.vInt lit, st, none, by simp [evalExpr, hSlot],
                      .inl rfl, hInv, rfl, lit, rfl⟩
                  · -- Ω₃ 锚定生效：任何合法视图必指向物理存活块，绝不触发 danglingViewRead！
                    obtain ⟨_, hLive⟩ := tokenAnchors_implies_live hInv hAnc
                    rcases hLive with ⟨pl, hHeap⟩ | ⟨rc, pl, hHeap, hrc1⟩
                    · exact ⟨.vInt pl, st, none, by simp [evalExpr, hSlot, hHeap],
                        .inl rfl, hInv, rfl, pl, rfl⟩
                    · exact ⟨.vInt pl, st, none, by simp [evalExpr, hSlot, hHeap, hrc1],
                        .inl rfl, hInv, rfl, pl, rfl⟩
                · cases hVer
      case isFalse => cases hVer
  | consumeAndRebuild x delta =>
      simp only [verifyExpr] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive : info.state = .alive := by
                    cases hs : info.state <;> simp [hs] at hNotNeAlive ⊢
                  have hNotMv : info.state ≠ .moved := by rw [hAlive]; decide
                  split at hVer
                  · cases hVer
                  · rename_i hNotFB
                    have hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false := by
                      cases hF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) <;> simp [hF] at hNotFB ⊢
                    split at hVer
                    · rename_i hTyB
                      have hTy : info.ty = .uniqueBuf := by simpa using hTyB
                      injection hVer with hEq; rcases hEq with ⟨rfl, rfl, rfl⟩
                      have wf := (hInv.slots_wf x hx info hGx).2.2 hNotMv
                      simp only [SlotActiveWF, hTy] at wf
                      rcases wf with ⟨oldId, oldPayload, _, hSlot, hHeap⟩
                      obtain ⟨stDropped, _, hDrop, _, _, hInvDrop⟩ :=
                        extract_and_drop_slot info.origins hInv hx hGx (by rw [hTy]; rfl) hAlive hNotF
                      simp [hSlot, dropValue, hHeap] at hDrop
                      subst hDrop
                      have hInfoEq : ({ info with state := .moved, origins := info.origins } : SlotInfo) =
                          { info with state := .moved } := rfl
                      rw [hInfoEq] at hInvDrop
                      have hInvAlloc := alloc_unique_step (oldPayload + delta) hInvDrop
                      refine ⟨.vUnique st.nextId,
                        { heap := setHeap (setHeap st.heap oldId .freed) st.nextId (.liveUnique (oldPayload + delta)),
                          nextId := st.nextId + 1,
                          slots := setSlot st.slots x .vMoved },
                        some st.nextId,
                        by simp [evalExpr, hSlot, hHeap],
                        .inr (.inl rfl),
                        hInvAlloc,
                        rfl, st.nextId, rfl, rfl⟩
                    · cases hVer
      case isFalse => cases hVer

/-- 辅助引理：`dropValue` 仅读写 `heap` 而不观测 `slots`，故槽位映射可自由替换 -/
theorem dropValue_slots_swap
    {v : RVal} {h : AllocId → BlockState} {n : AllocId}
    {ρ1 ρ2 : VarId → RVal} {stOut : MState}
    (hOk : dropValue v { heap := h, nextId := n, slots := ρ1 } = .ok stOut) :
    dropValue v { heap := h, nextId := n, slots := ρ2 } = .ok { stOut with slots := ρ2 } := by
  cases v with
  | vUnique id =>
      simp only [dropValue] at hOk ⊢
      cases hH : h id <;> simp only [hH] at hOk ⊢
      · cases hOk
      · injection hOk with hEq; subst hEq; rfl
      · cases hOk
      · cases hOk
  | vShared id =>
      simp only [dropValue] at hOk ⊢
      cases hH : h id <;> simp only [hH] at hOk ⊢
      · cases hOk
      · cases hOk
      · split at hOk
        · cases hOk
        · rename_i h0
          split at hOk
          · rename_i h1; injection hOk with hEq; subst hEq; simp [h0, h1]
          · rename_i h1; injection hOk with hEq; subst hEq; simp [h0, h1]
      · cases hOk
  | _ => simp [dropValue] at hOk

/-- 辅助引理：清除非析构旧槽（int / viewSlice）后，右值求值结果的 ExprValWF 保持成立 -/
theorem exprValWF_after_clear_non_drop
    {bound : Nat} {ext : ExtEnv} {newFlight : Option AllocId} {Γ : StaticCtx} {st : MState}
    {x : VarId} {info : SlotInfo} {origins : List OriginToken} {v : RVal}
    (hSup : SupportedTy info.ty)
    (hGx : Γ x = some info)
    (hNoDrop : info.ty.needsDrop = false)
    (hVal : ExprValWF bound ext Γ st info.ty origins v none newFlight) :
    ExprValWF bound ext (setCtx Γ x (some { info with state := .moved, origins := [] })) st
      info.ty origins v none newFlight := by
  let info' : SlotInfo := { info with state := .moved, origins := [] }
  rcases hSup with hTy | hTy | hTy | hTy
  · simp only [ExprValWF, hTy] at hVal ⊢; exact hVal
  · rw [hTy] at hNoDrop; cases hNoDrop
  · rw [hTy] at hNoDrop; cases hNoDrop
  · simp only [ExprValWF, hTy] at hVal ⊢
    rcases hVal with ⟨hFl, hV⟩
    refine ⟨hFl, ?_⟩
    rcases hV with ⟨lit, hEq⟩ | ⟨id, hEq, tok, hMem, hAnc⟩
    · exact .inl ⟨lit, hEq⟩
    · refine .inr ⟨id, hEq, tok, hMem, ?_⟩
      cases tok with
      | staticTok => cases hAnc
      | tempStmt  => cases hAnc
      | inParam p =>
          rcases hAnc with ⟨hp, ⟨ip, hGp, hL, hVw⟩, hE⟩
          by_cases hpx : p = x
          · subst hpx; rw [hGx] at hGp; injection hGp with hI; subst hI
            exact ⟨hp, ⟨info', by simp [info', hTy], hL, hVw⟩, hE⟩
          · exact ⟨hp, ⟨ip, by simp [setCtx_ne _ _ _ _ hpx, hGp], hL, hVw⟩, hE⟩
      | placeParam p =>
          rcases hAnc with ⟨hp, ip, hGp, hL, hNM, hK⟩
          have hpx : p ≠ x := by
            intro h; subst h; rw [hGx] at hGp; injection hGp with hI; subst hI
            rcases hK with ⟨h1, _⟩ | ⟨h2, _⟩
            · rw [hTy] at h1; cases h1
            · rw [hTy] at h2; cases h2
          exact ⟨hp, ip, by simp [setCtx_ne _ _ _ _ hpx, hGp], hL, hNM, hK⟩
      | localVar z =>
          rcases hAnc with ⟨hz, iz, hGz, hL, hNM, hK⟩
          have hzx : z ≠ x := by
            intro h; subst h; rw [hGx] at hGz; injection hGz with hI; subst hI
            rcases hK with ⟨h1, _⟩ | ⟨h2, _⟩
            · rw [hTy] at h1; cases h1
            · rw [hTy] at h2; cases h2
          exact ⟨hz, iz, by simp [setCtx_ne _ _ _ _ hzx, hGz], hL, hNM, hK⟩

/-- 辅助引理：覆写语句析构旧 NeedsDrop 值（含 String 自赋值 s = s）后，新值的 ExprValWF 保持成立 -/
theorem exprValWF_after_drop_old
    {bound : Nat} {ext : ExtEnv} {newFlight : Option AllocId} {Γ stDroppedCtx : StaticCtx} {st stDropped : MState}
    {x : VarId} {info : SlotInfo} {origins : List OriginToken} {newVal : RVal}
    (hInv : StoreInv bound ext newFlight Γ st)
    (hx : x < bound)
    (hGx : Γ x = some info)
    (hND : info.ty.needsDrop = true)
    (hAlive : info.state = .alive)
    (hCtxEq : stDroppedCtx = setCtx Γ x (some { info with state := .moved, origins := [] }))
    (hDrop : dropValue (st.slots x) { st with slots := setSlot st.slots x .vMoved } = .ok stDropped)
    (hVal : ExprValWF bound ext Γ st info.ty origins newVal none newFlight) :
    ExprValWF bound ext stDroppedCtx stDropped info.ty origins newVal none newFlight := by
  subst hCtxEq
  have wfX := hInv.slots_wf x hx info hGx
  have hNotMv : info.state ≠ .moved := by rw [hAlive]; decide
  rcases wfX.1 with hTy | hTy | hTy | hTy
  · rw [hTy] at hND; cases hND
  · -- uniqueBuf：ExprValWF 仅依赖在途凭证 newFlight = some newId，与 Γ / st 完全正交
    simp only [ExprValWF, hTy] at hVal ⊢
    exact hVal
  · -- sharedStr：处理异块覆写与自赋值（s = s 时旧槽持 1 份、右值 retain 持 +1 份，故 oldRc ≥ 2）
    let info' : SlotInfo := { info with state := .moved, origins := [] }
    let Γ' := setCtx Γ x (some info')
    change ExprValWF bound ext Γ' stDropped info.ty origins newVal none newFlight
    simp only [ExprValWF, hTy] at hVal ⊢
    rcases hVal with ⟨rfl, newId, newRc, newPl, hNewLt, rfl, hNewHeap, hNewRc1, hNewBound⟩
    have bodyX := wfX.2.2 hNotMv
    simp only [SlotActiveWF, hTy] at bodyX
    rcases bodyX with ⟨oldId, oldRc, oldPl, _, hOldSlot, hOldHeap, hOldRc1⟩
    have hOldRcNe0 : (oldRc == 0) = false := by simp [BEq.beq]; omega
    have hOldLS : isLiveShared (Γ x) = true := by simp [isLiveShared, hGx, hTy, hAlive]
    have hNewLS : isLiveShared (Γ' x) = false := by dsimp only [Γ']; simp [info', isLiveShared]
    by_cases hSame : newId = oldId
    · subst hSame
      rw [hOldHeap] at hNewHeap; injection hNewHeap with h1 h2; subst h1; subst h2
      have hPosHolder := countShared_pos_of_holder hx hOldLS hOldSlot
      have hNe1 : oldRc ≠ 1 := by omega
      simp only [hOldSlot, dropValue, hOldHeap, hOldRcNe0] at hDrop
      have hB1 : (oldRc == 1) = false := by simp [BEq.beq]; exact hNe1
      simp only [hB1] at hDrop
      injection hDrop with hDropEq; subst hDropEq
      have hDeact := countShared_deactivate (k := newId) (Γ' := Γ')
        (ρ' := setSlot st.slots x .vMoved) hx hOldLS hOldSlot hNewLS
        (fun z _ hzx => ⟨by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx], by simp [setSlot_ne _ _ _ _ hzx]⟩)
      simp at hDeact
      refine ⟨rfl, newId, oldRc - 1, oldPl, hNewLt, rfl, by simp, by omega, ?_⟩
      dsimp only
      omega
    · simp only [hOldSlot, dropValue, hOldHeap, hOldRcNe0] at hDrop
      cases hB1 : (oldRc == 1)
      · simp only [hB1] at hDrop
        injection hDrop with hDropEq; subst hDropEq
        have hDeact := countShared_deactivate (k := newId) (Γ' := Γ')
          (ρ' := setSlot st.slots x .vMoved) hx hOldLS hOldSlot hNewLS
          (fun z _ hzx => ⟨by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx], by simp [setSlot_ne _ _ _ _ hzx]⟩)
        simp [hSame] at hDeact
        refine ⟨rfl, newId, newRc, newPl, hNewLt, rfl,
          by dsimp only; rw [setHeap_ne _ _ _ _ hSame]; exact hNewHeap, hNewRc1, ?_⟩
        dsimp only
        omega
      · simp only [hB1] at hDrop
        injection hDrop with hDropEq; subst hDropEq
        have hDeact := countShared_deactivate (k := newId) (Γ' := Γ')
          (ρ' := setSlot st.slots x .vMoved) hx hOldLS hOldSlot hNewLS
          (fun z _ hzx => ⟨by dsimp only [Γ']; simp [setCtx_ne _ _ _ _ hzx], by simp [setSlot_ne _ _ _ _ hzx]⟩)
        simp [hSame] at hDeact
        refine ⟨rfl, newId, newRc, newPl, hNewLt, rfl,
          by dsimp only; rw [setHeap_ne _ _ _ _ hSame]; exact hNewHeap, hNewRc1, ?_⟩
        dsimp only
        omega
  · rw [hTy] at hND; cases hND

/-- φ-Join 分支上下文兼容性的逐点展开引理 -/
theorem ctxCompatibleUpTo_spec
    {n : Nat} {Γ1 Γ2 : StaticCtx}
    (hCompat : ctxCompatibleUpTo n Γ1 Γ2 = true) :
    ∀ z < n,
      (Γ1 z = none ∧ Γ2 z = none) ∨
      ∃ i1 i2, Γ1 z = some i1 ∧ Γ2 z = some i2 ∧
        i1.ty = i2.ty ∧ i1.mutable = i2.mutable ∧ i1.ownsVal = i2.ownsVal ∧
        i1.landing = i2.landing ∧ i1.state = i2.state := by
  induction n with
  | zero => intro z hz; cases hz
  | succ n ih =>
      simp only [ctxCompatibleUpTo, Bool.and_eq_true] at hCompat
      intro z hz
      by_cases hzn : z = n
      · subst hzn
        have hHere := hCompat.2
        cases h1 : Γ1 z <;> cases h2 : Γ2 z <;> simp [h1, h2] at hHere
        · exact .inl ⟨rfl, rfl⟩
        · rename_i i1 i2
          rcases hHere with ⟨⟨⟨⟨hTy, hMut⟩, hOwn⟩, hLand⟩, hSt⟩
          exact .inr ⟨i1, i2, rfl, rfl, hTy, hMut, hOwn, hLand, hSt⟩
      · exact ih hCompat.1 z (Nat.lt_of_le_of_ne (Nat.le_of_lt_succ hz) hzn)

theorem ctxCompatible_subsumes_left
    {bound : Nat} {Γ1 Γ2 : StaticCtx}
    (hCompat : ctxCompatibleUpTo bound Γ1 Γ2 = true) :
    CtxSubsumes bound Γ1 (mergeBranchCtx Γ1 Γ2) := by
  have hSpec := ctxCompatibleUpTo_spec hCompat
  intro z hz
  rcases hSpec z hz with ⟨hN1, hN2⟩ | ⟨i1, i2, hG1, hG2, _, _, _, _, _⟩
  · refine ⟨by simp [mergeBranchCtx, hN1, hN2], fun iz h => by rw [hN1] at h; cases h⟩
  · refine ⟨by simp [mergeBranchCtx, hG1, hG2], fun iz h => ?_⟩
    rw [hG1] at h; injection h with hEq; subst hEq
    refine ⟨{ i1 with origins := if i1.ty.isView && i1.state != .moved then i1.origins ++ i2.origins else [] },
      by simp [mergeBranchCtx, hG1, hG2], rfl, rfl, rfl, ?_⟩
    intro hVw hNM tok hMem
    simp [hVw, bne_moved_true hNM]
    exact .inl hMem

theorem ctxCompatible_subsumes_right
    {bound : Nat} {Γ1 Γ2 : StaticCtx}
    (hCompat : ctxCompatibleUpTo bound Γ1 Γ2 = true) :
    CtxSubsumes bound Γ2 (mergeBranchCtx Γ1 Γ2) := by
  have hSpec := ctxCompatibleUpTo_spec hCompat
  intro z hz
  rcases hSpec z hz with ⟨hN1, hN2⟩ | ⟨i1, i2, hG1, hG2, hTy, _, _, hLand, hSt⟩
  · refine ⟨by simp [mergeBranchCtx, hN1, hN2], fun iz h => by rw [hN2] at h; cases h⟩
  · refine ⟨by simp [mergeBranchCtx, hG1, hG2], fun iz h => ?_⟩
    rw [hG2] at h; injection h with hEq; subst hEq
    refine ⟨{ i1 with origins := if i1.ty.isView && i1.state != .moved then i1.origins ++ i2.origins else [] },
      by simp [mergeBranchCtx, hG1, hG2], hTy, hLand, hSt, ?_⟩
    intro hVw hNM tok hMem
    have hVw1 : i1.ty.isView = true := by rw [hTy]; exact hVw
    have hNM1 : i1.state ≠ .moved := by rw [hSt]; exact hNM
    simp [hVw1, bne_moved_true hNM1]
    exact .inr hMem

/-- 定理 2（`verifyStmt_sound`）：全部 8 类 CoreStmt 的无故障执行进展性与 StoreInv 保持 -/
theorem verifyStmt_sound
    {bound : Nat} {ext : ExtEnv} {params : List ParamSpec} {Γ Γ' : StaticCtx} {st : MState}
    {s : CoreStmt}
    (hInv : StoreInv bound ext none Γ st)
    (hVer : verifyStmt bound params Γ s = .ok Γ') :
    ∃ st', execStmt s st = .ok st' ∧ StoreInv bound ext none Γ' st' := by
  induction s generalizing Γ Γ' st with
  | skip =>
      simp only [verifyStmt] at hVer
      injection hVer with hEq; subst hEq
      exact ⟨st, rfl, hInv⟩
  | seq s1 s2 ih1 ih2 =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hV1 : verifyStmt bound params Γ s1 with
      | error e => simp [hV1] at hVer
      | ok Γ1 =>
          simp only [hV1] at hVer
          obtain ⟨st1, hEx1, hInv1⟩ := ih1 hInv hV1
          obtain ⟨st2, hEx2, hInv2⟩ := ih2 hInv1 hVer
          exact ⟨st2, by simp [execStmt, bind, Except.bind, hEx1, hEx2], hInv2⟩
  | letBind x mutable e =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hVE : verifyExpr bound Γ e with
      | error diag => simp [hVE] at hVer
      | ok res =>
          rcases res with ⟨τ, origins, Γ1⟩
          simp only [hVE] at hVer
          obtain ⟨v, st1, newFlight, hEv, _, hInv1, hValWF⟩ := verifyExpr_sound hInv hVE
          split at hVer
          case isTrue hx =>
            cases hG1x : Γ1 x with
            | none => simp [hG1x] at hVer
            | some info =>
                simp only [hG1x] at hVer
                split at hVer
                · rename_i hCond
                  simp only [Bool.and_eq_true, beq_iff_eq] at hCond
                  rcases hCond with ⟨⟨⟨⟨_, _⟩, hTyEq⟩, _⟩, hMoved⟩
                  subst hTyEq
                  split at hVer
                  · injection hVer with hOut; subst hOut
                    have hStore := store_slot_step hInv1 hx hG1x hMoved
                      (newOrigins := if info.ty == .viewSlice then origins else [])
                      (fun hV => by simp [hV]) hValWF
                    exact ⟨{ st1 with slots := setSlot st1.slots x v },
                      by simp [execStmt, bind, Except.bind, hEv], hStore⟩
                  · cases hVer
                · cases hVer
          case isFalse => cases hVer
  | overwrite x dropOld rhs =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hVE : verifyExpr bound Γ rhs with
      | error diag => simp [hVE] at hVer
      | ok res =>
          rcases res with ⟨τ, origins, Γ1⟩
          simp only [hVE] at hVer
          obtain ⟨newVal, st1, newFlight, hEv, _, hInv1, hValWF⟩ := verifyExpr_sound hInv hVE
          split at hVer
          case isTrue hx =>
            cases hG1x : Γ1 x with
            | none => simp [hG1x] at hVer
            | some info =>
                simp only [hG1x] at hVer
                split at hVer
                · cases hVer
                · split at hVer
                  · cases hVer
                  · rename_i hNotTyNe
                    have hTyEq : info.ty = τ := by simpa [bne_iff_ne] using hNotTyNe
                    subst hTyEq
                    split at hVer
                    · cases hVer
                    · rename_i hStateOk
                      have hAliveOrMoved : info.state = .alive ∨ info.state = .moved := by
                        cases hs : info.state <;> simp [hs] at hStateOk ⊢
                      let mutDestOk : Bool :=
                        if info.landing == some .callerPlace && info.ty == .viewSlice then
                          origins.all (isLegalMutDestToken params)
                        else
                          origins.all isLegalLocalToken
                      let mustDrop : Bool := info.ty.needsDrop && info.state == .alive
                      let newOrigins : List OriginToken := if info.ty == .viewSlice then origins else []
                      let infoNext : SlotInfo := { info with state := .alive, origins := newOrigins }
                      change (if !mutDestOk then Except.error DiagCode.E0203_VIEW_ESCAPE
                        else if dropOld != mustDrop then Except.error DiagCode.E0345_TYPE_MISMATCH
                        else if mustDrop && isTokenFrozenUpTo bound Γ1 (slotOriginToken info x) then
                          Except.error DiagCode.E0202_VIEW_INVALIDATION
                        else Except.ok (setCtx Γ1 x (some infoNext))) = Except.ok Γ' at hVer
                      cases hMDOk : mutDestOk
                      · simp [hMDOk] at hVer
                      · simp only [hMDOk, Bool.not_true, Bool.false_eq_true, ↓reduceIte] at hVer
                        split at hVer
                        · cases hVer
                        · rename_i hDropEqB
                          have hDropEq : dropOld = mustDrop := by simpa [bne_iff_ne] using hDropEqB
                          split at hVer
                          · cases hVer
                          · rename_i hFreezeOk
                            injection hVer with hOut; subst hOut
                            cases hDO : dropOld with
                            | false =>
                                rw [hDO] at hDropEq
                                rcases hAliveOrMoved with hAlive | hMoved
                                · have hNoDrop : info.ty.needsDrop = false := by
                                    dsimp only [mustDrop] at hDropEq
                                    cases hND : info.ty.needsDrop <;> simp [hND, hAlive] at hDropEq ⊢
                                  have wfX := hInv1.slots_wf x hx info hG1x
                                  have hInvClear := clear_non_drop_slot hInv1 hx hG1x hNoDrop
                                  have hValClear := exprValWF_after_clear_non_drop wfX.1 hG1x hNoDrop hValWF
                                  let infoCleared : SlotInfo := { info with state := .moved, origins := [] }
                                  have hGClear : setCtx Γ1 x (some infoCleared) x = some infoCleared := setCtx_eq _ _ _
                                  have hStore := store_slot_step hInvClear hx hGClear rfl
                                    (newOrigins := newOrigins)
                                    (fun hV => by dsimp only [infoCleared] at hV; simp [newOrigins, hV])
                                    hValClear
                                  have hCtxIdem :
                                      setCtx (setCtx Γ1 x (some infoCleared)) x
                                        (some { infoCleared with state := .alive, origins := newOrigins }) =
                                      setCtx Γ1 x (some { info with state := .alive, origins := newOrigins }) := by
                                    rw [setCtx_idem]
                                  rw [hCtxIdem] at hStore
                                  exact ⟨{ st1 with slots := setSlot st1.slots x newVal },
                                    by simp [execStmt, bind, Except.bind, hEv], hStore⟩
                                · have hStore := store_slot_step hInv1 hx hG1x hMoved
                                    (newOrigins := newOrigins)
                                    (fun hV => by simp [newOrigins, hV]) hValWF
                                  exact ⟨{ st1 with slots := setSlot st1.slots x newVal },
                                    by simp [execStmt, bind, Except.bind, hEv], hStore⟩
                            | true =>
                                rw [hDO] at hDropEq
                                have hDropTrue : (info.ty.needsDrop && info.state == .alive) = true := hDropEq.symm
                                simp only [Bool.and_eq_true, beq_iff_eq] at hDropTrue
                                rcases hDropTrue with ⟨hND, hAlive⟩
                                have hNotF : isTokenFrozenUpTo bound Γ1 (slotOriginToken info x) = false := by
                                  dsimp only [mustDrop] at hFreezeOk
                                  cases hF : isTokenFrozenUpTo bound Γ1 (slotOriginToken info x) <;>
                                    simp [hND, hAlive, hF] at hFreezeOk ⊢
                                -- 覆写三步核心：先抽出并析构旧值，再将新值落槽，物理上与 Runtime 先写新值再调 dropValue 完全等价！
                                obtain ⟨stDropped, _, hDropOld, hDroppedSlots, _, hInvDropped⟩ :=
                                  extract_and_drop_slot [] hInv1 hx hG1x hND hAlive hNotF
                                have hValDropped := exprValWF_after_drop_old hInv1 hx hG1x hND hAlive rfl hDropOld hValWF
                                let infoDropped : SlotInfo := { info with state := .moved, origins := [] }
                                have hGDropped : setCtx Γ1 x (some infoDropped) x = some infoDropped := setCtx_eq _ _ _
                                have hStore := store_slot_step hInvDropped hx hGDropped rfl
                                  (newOrigins := newOrigins)
                                  (fun hV => by dsimp only [infoDropped] at hV; simp [newOrigins, hV])
                                  hValDropped
                                have hCtxIdem :
                                    setCtx (setCtx Γ1 x (some infoDropped)) x
                                      (some { infoDropped with state := .alive, origins := newOrigins }) =
                                    setCtx Γ1 x (some { info with state := .alive, origins := newOrigins }) := by
                                  rw [setCtx_idem]
                                rw [hCtxIdem] at hStore
                                have hDropSwap := dropValue_slots_swap (ρ2 := setSlot st1.slots x newVal) hDropOld
                                have hSlotsIdem :
                                    ({ stDropped with slots := setSlot stDropped.slots x newVal } : MState) =
                                    { stDropped with slots := setSlot st1.slots x newVal } := by
                                  rw [hDroppedSlots, setSlot_idem]
                                rw [hSlotsIdem] at hStore
                                exact ⟨{ stDropped with slots := setSlot st1.slots x newVal },
                                  by simp [execStmt, bind, Except.bind, hEv, hDropSwap], hStore⟩
          case isFalse => cases hVer
  | dropSlot x =>
      simp only [verifyStmt] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotNoDrop
              have hND : info.ty.needsDrop = true := by
                cases h : info.ty.needsDrop <;> simp [h] at hNotNoDrop ⊢
              split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive : info.state = .alive := by
                    cases hs : info.state <;> simp [hs] at hNotNeAlive ⊢
                  split at hVer
                  · cases hVer
                  · rename_i hNotFB
                    have hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false := by
                      cases hF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) <;> simp [hF] at hNotFB ⊢
                    injection hVer with hOut; subst hOut
                    obtain ⟨stDropped, hSlotNe, hDrop, _, _, hInvDrop⟩ :=
                      extract_and_drop_slot [] hInv hx hGx hND hAlive hNotF
                    have hExec : execStmt (.dropSlot x) st = .ok stDropped := by
                      simp only [execStmt]
                      cases hS : st.slots x <;> simp [hS] at hSlotNe hDrop ⊢ <;> exact hDrop
                    exact ⟨stDropped, hExec, hInvDrop⟩
      case isFalse => cases hVer
  | endScope x =>
      simp only [verifyStmt] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hCond
              have hNoDrop : info.ty.needsDrop = false := by
                cases h : info.ty.needsDrop <;> simp [h] at hCond ⊢
              split at hVer
              · cases hVer
              · injection hVer with hOut; subst hOut
                exact ⟨st, rfl, clear_non_drop_slot hInv hx hGx hNoDrop⟩
      case isFalse => cases hVer
  | pushRealloc x arg =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info0 =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · rename_i hNotTyNe
                have hTy0 : info0.ty = .uniqueBuf := by simpa [bne_iff_ne] using hNotTyNe
                split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive0 : info0.state = .alive := by
                    cases hs : info0.state <;> simp [hs] at hNotNeAlive ⊢
                  split at hVer
                  · cases hVer
                  · let ΓRes := setCtx Γ x (some { info0 with state := .reservedMut })
                    have hInvRes : StoreInv bound ext none ΓRes st :=
                      storeInv_change_nonmoved_state hInv hx hGx
                        (by rw [hAlive0]; exact SigmaState.noConfusion) SigmaState.noConfusion
                    cases hVE : verifyExpr bound ΓRes arg with
                    | error diag => simp [ΓRes, hVE] at hVer
                    | ok res =>
                        rcases res with ⟨argTy, argOrigins, ΓAfter⟩
                        simp only [ΓRes, hVE] at hVer
                        obtain ⟨argVal, st1, argFlight, hEvArg, _, hInvAfter, hArgWF⟩ :=
                          verifyExpr_sound hInvRes hVE
                        split at hVer
                        · cases hVer
                        · rename_i hNotArgNe
                          have hArgInt : argTy = .int := by simpa [bne_iff_ne] using hNotArgNe
                          subst hArgInt
                          simp only [ExprValWF] at hArgWF
                          rcases hArgWF with ⟨rfl, delta, rfl⟩
                          -- 由 verifyExpr_ctx_shape 知 ΓAfter 在 x 处仍等于 { info0 with state := .reservedMut }
                          have hAfterX : ΓAfter x = some { info0 with state := .reservedMut } := by
                            rcases verifyExpr_ctx_shape hVE with rfl | ⟨w, iw, _, hGw, hIwAlive, rfl⟩
                            · exact setCtx_eq _ _ _
                            · have hxw : x ≠ w := by
                                intro hEq; subst hEq
                                dsimp only [ΓRes] at hGw; rw [setCtx_eq] at hGw
                                injection hGw with hI; subst hI
                                cases hIwAlive
                              rw [setCtx_ne _ _ _ _ hxw]
                              exact setCtx_eq _ _ _
                          simp only [hAfterX] at hVer
                          split at hVer
                          · rename_i hAfterCond
                            simp only [Bool.and_eq_true, Bool.not_eq_true'] at hAfterCond
                            have hNotFAfter : isTokenFrozenUpTo bound ΓAfter (slotOriginToken info0 x) = false :=
                              hAfterCond.2
                            injection hVer with hOut; subst hOut
                            let infoAfter : SlotInfo := { info0 with state := .reservedMut }
                            let infoAlive : SlotInfo := { infoAfter with state := .alive }
                            let ΓAlive := setCtx ΓAfter x (some infoAlive)
                            have hInvAlive : StoreInv bound ext none ΓAlive st1 :=
                              storeInv_change_nonmoved_state hInvAfter hx hAfterX
                                SigmaState.noConfusion SigmaState.noConfusion
                            have hTokEq : slotOriginToken infoAlive x = slotOriginToken info0 x := rfl
                            have hNotFAlive : isTokenFrozenUpTo bound ΓAlive (slotOriginToken infoAlive x) = false := by
                              rw [hTokEq]
                              exact not_frozen_preserved_nonview_or_clear hNotFAfter
                                (.inl (by dsimp only [infoAlive, infoAfter]; rw [hTy0]; rfl))
                            have hGAliveX : ΓAlive x = some infoAlive := setCtx_eq _ _ _
                            have hTyAlive : infoAlive.ty = .uniqueBuf := hTy0
                            have wf1 := (hInvAlive.slots_wf x hx infoAlive hGAliveX).2.2 SigmaState.noConfusion
                            simp only [SlotActiveWF, hTyAlive] at wf1
                            rcases wf1 with ⟨oldId, oldPayload, _, hSlot1, hHeap1⟩
                            obtain ⟨stDropped, _, hDrop1, _, _, hInvDropped⟩ :=
                              extract_and_drop_slot infoAlive.origins hInvAlive hx hGAliveX
                                (by rw [hTyAlive]; rfl) rfl hNotFAlive
                            simp [hSlot1, dropValue, hHeap1] at hDrop1
                            subst hDrop1
                            have hInvAlloc := alloc_unique_step (oldPayload + delta) hInvDropped
                            let infoDropped : SlotInfo := { infoAlive with state := .moved, origins := infoAlive.origins }
                            have hGDroppedX : setCtx ΓAlive x (some infoDropped) x = some infoDropped := setCtx_eq _ _ _
                            have hStore := store_slot_step (v := .vUnique st1.nextId)
                              hInvAlloc hx hGDroppedX rfl
                              (origins := []) (newOrigins := infoAlive.origins)
                              (fun hV => by dsimp only [infoDropped] at hV; rw [hTyAlive] at hV; cases hV)
                              (by simp [ExprValWF, infoDropped, hTyAlive])
                            have hCtxFinal :
                                setCtx (setCtx ΓAlive x (some infoDropped)) x
                                  (some { infoDropped with state := .alive, origins := infoAlive.origins }) =
                                ΓAlive := by
                              dsimp only [ΓAlive]; rw [setCtx_idem, setCtx_idem]
                            rw [hCtxFinal] at hStore
                            have hStateFinal :
                                ({ heap := setHeap (setHeap st1.heap oldId .freed) st1.nextId (.liveUnique (oldPayload + delta)),
                                   nextId := st1.nextId + 1,
                                   slots := setSlot (setSlot st1.slots x .vMoved) x (.vUnique st1.nextId) } : MState) =
                                { heap := setHeap (setHeap st1.heap oldId .freed) st1.nextId (.liveUnique (oldPayload + delta)),
                                  nextId := st1.nextId + 1,
                                  slots := setSlot st1.slots x (.vUnique st1.nextId) } := by
                              rw [setSlot_idem]
                            rw [hStateFinal] at hStore
                            exact ⟨_, by simp [execStmt, bind, Except.bind, hEvArg, hSlot1, hHeap1], hStore⟩
                          · cases hVer
      case isFalse => cases hVer
  | ifPos condVar thenBr elseBr ihThen ihElse =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      split at hVer
      case isTrue hc =>
        cases hGc : Γ condVar with
        | none => simp [hGc] at hVer
        | some ic =>
            simp only [hGc] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotMvB
              have hNotMv : ic.state ≠ .moved := by intro h; simp [h] at hNotMvB
              split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · rename_i hNotTyNe
                  have hTyInt : ic.ty = .int := by simpa [bne_iff_ne] using hNotTyNe
                  cases hV1 : verifyStmt bound params Γ thenBr with
                  | error e => simp [hV1] at hVer
                  | ok Γ1 =>
                      cases hV2 : verifyStmt bound params Γ elseBr with
                      | error e => simp [hV1, hV2] at hVer
                      | ok Γ2 =>
                          simp only [hV1, hV2] at hVer
                          split at hVer
                          · rename_i hCompat
                            injection hVer with hOut; subst hOut
                            have wfC := (hInv.slots_wf condVar hc ic hGc).2.2 hNotMv
                            simp only [SlotActiveWF, hTyInt] at wfC
                            rcases wfC with ⟨n, hSlotC⟩
                            by_cases hPos : n > 0
                            · obtain ⟨st1, hEx1, hInv1⟩ := ihThen hInv hV1
                              exact ⟨st1, by simp [execStmt, hSlotC, hPos, hEx1],
                                storeInv_subsumes (ctxCompatible_subsumes_left hCompat) hInv1⟩
                            · obtain ⟨st2, hEx2, hInv2⟩ := ihElse hInv hV2
                              exact ⟨st2, by simp [execStmt, hSlotC, hPos, hEx2],
                                storeInv_subsumes (ctxCompatible_subsumes_right hCompat) hInv2⟩
                          · cases hVer
      case isFalse => cases hVer

/-! ## 5. 出口清理、跨函数边界锚定与端到端全称健全性定理（`compileFn_sound`） -/

/-- 槽位静态元数据等价（类型、可变性、拥有标志、形参落点在全函数生命周期内恒定不变） -/
def CtxSameMeta (Γ Γ' : StaticCtx) : Prop :=
  ∀ z,
    (Γ z = none ↔ Γ' z = none) ∧
    (∀ iz, Γ z = some iz → ∃ iz', Γ' z = some iz' ∧
      iz'.ty = iz.ty ∧ iz'.mutable = iz.mutable ∧ iz'.ownsVal = iz.ownsVal ∧ iz'.landing = iz.landing)

theorem ctxSameMeta_refl (Γ : StaticCtx) : CtxSameMeta Γ Γ :=
  fun _ => ⟨Iff.rfl, fun iz h => ⟨iz, h, rfl, rfl, rfl, rfl⟩⟩

theorem ctxSameMeta_trans {Γ1 Γ2 Γ3 : StaticCtx}
    (h12 : CtxSameMeta Γ1 Γ2) (h23 : CtxSameMeta Γ2 Γ3) :
    CtxSameMeta Γ1 Γ3 := by
  intro z
  refine ⟨(h12 z).1.trans (h23 z).1, fun iz1 hG1 => ?_⟩
  obtain ⟨iz2, hG2, hTy1, hM1, hO1, hL1⟩ := (h12 z).2 iz1 hG1
  obtain ⟨iz3, hG3, hTy2, hM2, hO2, hL2⟩ := (h23 z).2 iz2 hG2
  exact ⟨iz3, hG3, hTy2.trans hTy1, hM2.trans hM1, hO2.trans hO1, hL2.trans hL1⟩

theorem ctxSameMeta_setCtx {Γ : StaticCtx} {x : VarId} {info info' : SlotInfo}
    (hGx : Γ x = some info)
    (hTy : info'.ty = info.ty) (hM : info'.mutable = info.mutable)
    (hO : info'.ownsVal = info.ownsVal) (hL : info'.landing = info.landing) :
    CtxSameMeta Γ (setCtx Γ x (some info')) := by
  intro z
  by_cases hzx : z = x
  · subst hzx
    refine ⟨by simp [hGx], fun iz h => ?_⟩
    rw [hGx] at h; injection h with hEq; subst hEq
    exact ⟨info', setCtx_eq _ _ _, hTy, hM, hO, hL⟩
  · refine ⟨by simp [setCtx_ne _ _ _ _ hzx], fun iz h => ?_⟩
    exact ⟨iz, by simp [setCtx_ne _ _ _ _ hzx, h], rfl, rfl, rfl, rfl⟩

theorem verifyExpr_same_meta
    {bound : Nat} {Γ Γ1 : StaticCtx} {e : CoreExpr} {τ : Ty} {origins : List OriginToken}
    (hVer : verifyExpr bound Γ e = .ok (τ, origins, Γ1)) :
    CtxSameMeta Γ Γ1 := by
  rcases verifyExpr_ctx_shape hVer with rfl | ⟨w, iw, _, hGw, _, rfl⟩
  · exact ctxSameMeta_refl _
  · exact ctxSameMeta_setCtx hGw rfl rfl rfl rfl

theorem verifyStmt_same_meta
    {bound : Nat} {params : List ParamSpec} {Γ Γ' : StaticCtx} {s : CoreStmt}
    (hVer : verifyStmt bound params Γ s = .ok Γ') :
    CtxSameMeta Γ Γ' := by
  induction s generalizing Γ Γ' with
  | skip =>
      simp only [verifyStmt] at hVer
      injection hVer with hEq; subst hEq
      exact ctxSameMeta_refl Γ
  | seq s1 s2 ih1 ih2 =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hV1 : verifyStmt bound params Γ s1 with
      | error e => simp [hV1] at hVer
      | ok Γ1 =>
          simp only [hV1] at hVer
          exact ctxSameMeta_trans (ih1 hV1) (ih2 hVer)
  | letBind x mutable e =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hVE : verifyExpr bound Γ e with
      | error e => simp [hVE] at hVer
      | ok res =>
          rcases res with ⟨τ, origins, Γ1⟩
          simp only [hVE] at hVer
          have hM1 := verifyExpr_same_meta hVE
          split at hVer
          · cases hG1x : Γ1 x with
            | none => simp [hG1x] at hVer
            | some info =>
                simp only [hG1x] at hVer
                split at hVer
                · split at hVer
                  · injection hVer with hOut; subst hOut
                    exact ctxSameMeta_trans hM1 (ctxSameMeta_setCtx hG1x rfl rfl rfl rfl)
                  · cases hVer
                · cases hVer
          · cases hVer
  | overwrite x dropOld rhs =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hVE : verifyExpr bound Γ rhs with
      | error e => simp [hVE] at hVer
      | ok res =>
          rcases res with ⟨τ, origins, Γ1⟩
          simp only [hVE] at hVer
          have hM1 := verifyExpr_same_meta hVE
          split at hVer
          · cases hG1x : Γ1 x with
            | none => simp [hG1x] at hVer
            | some info =>
                simp only [hG1x] at hVer
                split at hVer
                · cases hVer
                · split at hVer
                  · cases hVer
                  · split at hVer
                    · cases hVer
                    · let mutDestOk : Bool :=
                        if info.landing == some .callerPlace && τ == .viewSlice then
                          origins.all (isLegalMutDestToken params)
                        else
                          origins.all isLegalLocalToken
                      let mustDrop : Bool := info.ty.needsDrop && info.state == .alive
                      let newOrigins : List OriginToken := if τ == .viewSlice then origins else []
                      let infoNext : SlotInfo := { info with state := .alive, origins := newOrigins }
                      change (if !mutDestOk then Except.error DiagCode.E0203_VIEW_ESCAPE
                        else if dropOld != mustDrop then Except.error DiagCode.E0345_TYPE_MISMATCH
                        else if mustDrop && isTokenFrozenUpTo bound Γ1 (slotOriginToken info x) then
                          Except.error DiagCode.E0202_VIEW_INVALIDATION
                        else Except.ok (setCtx Γ1 x (some infoNext))) = Except.ok Γ' at hVer
                      cases hMDOk : mutDestOk
                      · simp [hMDOk] at hVer
                      · simp only [hMDOk, Bool.not_true, Bool.false_eq_true, ↓reduceIte] at hVer
                        split at hVer
                        · cases hVer
                        · split at hVer
                          · cases hVer
                          · injection hVer with hOut; subst hOut
                            exact ctxSameMeta_trans hM1 (ctxSameMeta_setCtx hG1x rfl rfl rfl rfl)
          · cases hVer
  | dropSlot x =>
      simp only [verifyStmt] at hVer
      split at hVer
      · cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · split at hVer
                  · cases hVer
                  · injection hVer with hOut; subst hOut
                    exact ctxSameMeta_setCtx hGx rfl rfl rfl rfl
      · cases hVer
  | endScope x =>
      simp only [verifyStmt] at hVer
      split at hVer
      · cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · injection hVer with hOut; subst hOut
                exact ctxSameMeta_setCtx hGx rfl rfl rfl rfl
      · cases hVer
  | pushRealloc x arg =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      split at hVer
      · cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info0 =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · split at hVer
                  · cases hVer
                  · let ΓRes := setCtx Γ x (some { info0 with state := .reservedMut })
                    have hMRes : CtxSameMeta Γ ΓRes := ctxSameMeta_setCtx hGx rfl rfl rfl rfl
                    cases hVE : verifyExpr bound ΓRes arg with
                    | error e => simp [ΓRes, hVE] at hVer
                    | ok res =>
                        rcases res with ⟨argTy, argOrigins, ΓAfter⟩
                        simp only [ΓRes, hVE] at hVer
                        have hMAfter := verifyExpr_same_meta hVE
                        split at hVer
                        · cases hVer
                        · cases hGAfterX : ΓAfter x with
                          | none => simp [hGAfterX] at hVer
                          | some infoAfter =>
                              simp only [hGAfterX] at hVer
                              split at hVer
                              · injection hVer with hOut; subst hOut
                                exact ctxSameMeta_trans hMRes
                                  (ctxSameMeta_trans hMAfter (ctxSameMeta_setCtx hGAfterX rfl rfl rfl rfl))
                              · cases hVer
      · cases hVer
  | ifPos condVar thenBr elseBr ihThen ihElse =>
      simp only [verifyStmt, bind, Except.bind] at hVer
      split at hVer
      · cases hGc : Γ condVar with
        | none => simp [hGc] at hVer
        | some ic =>
            simp only [hGc] at hVer
            split at hVer
            · cases hVer
            · split at hVer
              · cases hVer
              · split at hVer
                · cases hVer
                · cases hV1 : verifyStmt bound params Γ thenBr with
                  | error e => simp [hV1] at hVer
                  | ok Γ1 =>
                      cases hV2 : verifyStmt bound params Γ elseBr with
                      | error e => simp [hV1, hV2] at hVer
                      | ok Γ2 =>
                          simp only [hV1, hV2] at hVer
                          split at hVer
                          · injection hVer with hOut; subst hOut
                            have hM1 := ihThen hV1
                            have hM2 := ihElse hV2
                            intro z
                            cases hGz : Γ z with
                            | none =>
                                have hN1 := (hM1 z).1.mp hGz
                                have hN2 := (hM2 z).1.mp hGz
                                refine ⟨by simp [mergeBranchCtx, hN1, hN2], fun iz h => by cases h⟩
                            | some iz =>
                                obtain ⟨i1, hG1, hTy1, hMut1, hOwn1, hLand1⟩ := (hM1 z).2 iz hGz
                                obtain ⟨i2, hG2, _, _, _, _⟩ := (hM2 z).2 iz hGz
                                refine ⟨by simp [mergeBranchCtx, hG1, hG2], fun iz0 h => ?_⟩
                                injection h with hEq; subst hEq
                                exact ⟨{ i1 with origins := if i1.ty.isView && i1.state != .moved then i1.origins ++ i2.origins else [] },
                                  by simp [mergeBranchCtx, hG1, hG2], hTy1, hMut1, hOwn1, hLand1⟩
                          · cases hVer
      · cases hVer

/-- 出口清理健全性引理（支持任意在途返回值 `inFlight`，且绝不改动调用方持有的非拥有形参槽） -/
theorem verifyCleanup_sound
    {bound : Nat} {ext : ExtEnv} {inFlight : Option AllocId} {params : List ParamSpec}
    {Γ Γ' : StaticCtx} {st : MState} {s : CoreStmt}
    (hClean : isCleanupStmt s = true)
    (hInv : StoreInv bound ext inFlight Γ st)
    (hVer : verifyStmt bound params Γ s = .ok Γ') :
    ∃ st',
      execStmt s st = .ok st' ∧
      StoreInv bound ext inFlight Γ' st' ∧
      (∀ z iz, Γ z = some iz → iz.ownsVal = false → iz.landing.isSome = true →
        Γ' z = some iz ∧ st'.slots z = st.slots z) := by
  induction s generalizing Γ Γ' st with
  | skip =>
      simp only [verifyStmt] at hVer
      injection hVer with hEq; subst hEq
      exact ⟨st, rfl, hInv, fun _ _ hGz _ _ => ⟨hGz, rfl⟩⟩
  | seq s1 s2 ih1 ih2 =>
      simp only [isCleanupStmt, Bool.and_eq_true] at hClean
      simp only [verifyStmt, bind, Except.bind] at hVer
      cases hV1 : verifyStmt bound params Γ s1 with
      | error e => simp [hV1] at hVer
      | ok Γ1 =>
          simp only [hV1] at hVer
          obtain ⟨st1, hEx1, hInv1, hPres1⟩ := ih1 hClean.1 hInv hV1
          obtain ⟨st2, hEx2, hInv2, hPres2⟩ := ih2 hClean.2 hInv1 hVer
          refine ⟨st2, by simp [execStmt, bind, Except.bind, hEx1, hEx2], hInv2, ?_⟩
          intro z iz hGz hOwnF hLandS
          obtain ⟨hG1z, hS1z⟩ := hPres1 z iz hGz hOwnF hLandS
          obtain ⟨hG2z, hS2z⟩ := hPres2 z iz hG1z hOwnF hLandS
          exact ⟨hG2z, hS2z.trans hS1z⟩
  | dropSlot x =>
      simp only [verifyStmt] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hNotNoDrop
              have hND : info.ty.needsDrop = true := by
                cases h : info.ty.needsDrop <;> simp [h] at hNotNoDrop ⊢
              split at hVer
              · cases hVer
              · rename_i hNotUnowned
                have hOwns : info.ownsVal = true := by
                  cases h : info.ownsVal <;> simp [h] at hNotUnowned ⊢
                split at hVer
                · cases hVer
                · rename_i hNotNeAlive
                  have hAlive : info.state = .alive := by
                    cases hs : info.state <;> simp [hs] at hNotNeAlive ⊢
                  split at hVer
                  · cases hVer
                  · rename_i hNotFB
                    have hNotF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) = false := by
                      cases hF : isTokenFrozenUpTo bound Γ (slotOriginToken info x) <;> simp [hF] at hNotFB ⊢
                    injection hVer with hOut; subst hOut
                    obtain ⟨stDropped, hSlotNe, hDrop, hDroppedSlots, _, hInvDrop⟩ :=
                      extract_and_drop_slot [] hInv hx hGx hND hAlive hNotF
                    have hExec : execStmt (.dropSlot x) st = .ok stDropped := by
                      simp only [execStmt]
                      cases hS : st.slots x <;> simp [hS] at hSlotNe hDrop ⊢ <;> exact hDrop
                    refine ⟨stDropped, hExec, hInvDrop, ?_⟩
                    intro z iz hGz hOwnF _
                    have hzx : z ≠ x := by
                      intro hEq; subst hEq; rw [hGx] at hGz; injection hGz with hI; subst hI
                      rw [hOwns] at hOwnF; cases hOwnF
                    exact ⟨by simp [setCtx_ne _ _ _ _ hzx, hGz],
                      by rw [hDroppedSlots, setSlot_ne _ _ _ _ hzx]⟩
      case isFalse => cases hVer
  | endScope x =>
      simp only [verifyStmt] at hVer
      split at hVer
      case isTrue hx =>
        cases hGx : Γ x with
        | none => simp [hGx] at hVer
        | some info =>
            simp only [hGx] at hVer
            split at hVer
            · cases hVer
            · rename_i hCond
              have hNoDrop : info.ty.needsDrop = false := by
                cases h : info.ty.needsDrop <;> simp [h] at hCond ⊢
              have hLandNone : info.landing.isSome = false := by
                cases h : info.landing.isSome <;> simp [h] at hCond ⊢
              split at hVer
              · cases hVer
              · injection hVer with hOut; subst hOut
                refine ⟨st, rfl, clear_non_drop_slot hInv hx hGx hNoDrop, ?_⟩
                intro z iz hGz _ hLandS
                have hzx : z ≠ x := by
                  intro hEq; subst hEq; rw [hGx] at hGz; injection hGz with hI; subst hI
                  rw [hLandNone] at hLandS; cases hLandS
                exact ⟨by simp [setCtx_ne _ _ _ _ hzx, hGz], rfl⟩
      case isFalse => cases hVer
  | letBind _ _ _ | overwrite _ _ _ | pushRealloc _ _ | ifPos _ _ _ =>
      simp [isCleanupStmt] at hClean

/-- 幽灵环境折叠辅助定义：将即将返回的 SharedValue 的 +1 RC 份额临时折叠进外部环境，以穿透 exitCleanup -/
def bumpExtRC (ext : ExtEnv) (retId : AllocId) : ExtEnv where
  extUnique := ext.extUnique
  extRC     := fun k => if k = retId then ext.extRC k + 1 else ext.extRC k

theorem storeInv_bump_extRC
    {bound : Nat} {ext : ExtEnv} {Γ : StaticCtx} {st : MState}
    {retId : AllocId} {rc : Nat} {payload : Int}
    (hInv : StoreInv bound ext none Γ st)
    (hlt : retId < st.nextId)
    (hHeap : st.heap retId = .liveRC rc payload)
    (hBound : ext.extRC retId + countSharedUpTo bound Γ st.slots retId + 1 ≤ rc) :
    StoreInv bound (bumpExtRC ext retId) none Γ st := by
  have hAnc : ∀ tok k, TokenAnchors bound ext Γ st tok k →
      TokenAnchors bound (bumpExtRC ext retId) Γ st tok k := by
    intro tok k hA
    cases tok with
    | staticTok => cases hA
    | tempStmt  => cases hA
    | inParam p =>
        rcases hA with ⟨hp, hInfo, hE⟩
        refine ⟨hp, hInfo, ?_⟩
        rcases hE with hU | hR
        · exact .inl hU
        · refine .inr ?_
          simp only [bumpExtRC]
          by_cases hk : k = retId <;> simp [hk] <;> omega
    | placeParam _ => exact hA
    | localVar _   => exact hA
  refine {
    unalloc_above := hInv.unalloc_above
    ext_unique_ok := hInv.ext_unique_ok
    ext_rc_ok := by
      intro k hR
      simp only [bumpExtRC] at hR
      by_cases hk : k = retId
      · subst hk; exact ⟨hlt, rc, payload, hHeap⟩
      · simp [hk] at hR; exact hInv.ext_rc_ok k hR
    flight_ok := hInv.flight_ok
    rc_inv := by
      intro k rc0 pl0 hH
      obtain ⟨h1, hB⟩ := hInv.rc_inv k rc0 pl0 hH
      refine ⟨h1, ?_⟩
      simp only [bumpExtRC]
      by_cases hk : k = retId
      · subst hk; rw [hHeap] at hH; injection hH with hEq _; subst hEq
        simp; omega
      · simp [hk]; exact hB
    unique_disjoint := hInv.unique_disjoint
    unique_accounted := hInv.unique_accounted
    slots_wf := by
      intro z hz iz hGz
      have wf0 := hInv.slots_wf z hz iz hGz
      refine ⟨wf0.1, wf0.2.1, fun hNM => ?_⟩
      have body0 := wf0.2.2 hNM
      rcases wf0.1 with hTy | hTy | hTy | hTy
      · simp only [SlotActiveWF, hTy] at body0 ⊢; exact body0
      · simp only [SlotActiveWF, hTy] at body0 ⊢; exact body0
      · simp only [SlotActiveWF, hTy] at body0 ⊢; exact body0
      · simp only [SlotActiveWF, hTy] at body0 ⊢
        rcases body0 with ⟨lit, hS⟩ | ⟨k, hS, tok, hMem, hA⟩
        · exact .inl ⟨lit, hS⟩
        · exact .inr ⟨k, hS, tok, hMem, hAnc tok k hA⟩
  }

/-- 无重复形参名列表中的成员精确命中 `find?` -/
theorem find_param_of_nodup {params : List ParamSpec} {s : ParamSpec}
    (hNodup : (params.map (·.var)).Nodup)
    (hMem : s ∈ params) :
    params.find? (fun q => q.var == s.var) = some s := by
  induction params with
  | nil => cases hMem
  | cons hd tl ih =>
      simp only [List.map, List.nodup_cons] at hNodup
      rcases List.mem_cons.mp hMem with rfl | hTl
      · simp [List.find?]
      · have hNe : (hd.var == s.var) = false := by
          cases hB : (hd.var == s.var)
          · rfl
          · simp [beq_iff_eq] at hB
            exact absurd (hB ▸ List.mem_map_of_mem (f := ParamSpec.var) hTl) hNodup.1
        simp [List.find?, hNe, ih hNodup.2 hTl]

/-- 零泄漏检查器 `allOwnedDroppedUpTo` 的逐点语义展开 -/
theorem allOwnedDroppedUpTo_spec
    {n : Nat} {Γ : StaticCtx}
    (hAll : allOwnedDroppedUpTo n Γ = true) :
    ∀ z < n, ∀ iz, Γ z = some iz → iz.ownsVal = true → iz.ty.needsDrop = true → iz.state = .moved := by
  induction n with
  | zero => intro z hz; cases hz
  | succ n ih =>
      simp only [allOwnedDroppedUpTo, Bool.and_eq_true] at hAll
      intro z hz iz hGz hOwn hND
      by_cases hzn : z = n
      · subst hzn
        have hHere := hAll.2
        simp [hGz, hOwn, hND] at hHere
        exact hHere
      · exact ih hAll.1 z (Nat.lt_of_le_of_ne (Nat.le_of_lt_succ hz) hzn) iz hGz hOwn hND

/-- 函数出口返回值的全分派安全契约（涵盖独占转移、RC 守恒与返回视图物理存活锚定 Ω₃） -/
def RetValSafe (bound : Nat) (ext : ExtEnv) (ΓFinal : StaticCtx) (stFinal : MState)
    (retTy : Ty) (retVal : RVal) (retFlight : Option AllocId) : Prop :=
  match retTy with
  | .int =>
      retFlight = none ∧ ∃ n, retVal = .vInt n
  | .uniqueBuf =>
      ∃ id payload,
        retVal = .vUnique id ∧
        retFlight = some id ∧
        id < stFinal.nextId ∧
        stFinal.heap id = .liveUnique payload ∧
        ext.extUnique id = false
  | .sharedStr =>
      retFlight = none ∧
      ∃ id rc payload,
        retVal = .vShared id ∧
        id < stFinal.nextId ∧
        stFinal.heap id = .liveRC rc payload ∧
        1 ≤ rc ∧
        ext.extRC id + countSharedUpTo bound ΓFinal stFinal.slots id + 1 ≤ rc
  | .viewSlice =>
      retFlight = none ∧
      ((∃ lit, retVal = .vViewStatic lit) ∨
       (∃ id, retVal = .vViewHeap id ∧ id < stFinal.nextId ∧ (stFinal.heap id).isLive = true))
  | _ => False

/-- 定理 3（`verifyCoreFn_sound`）：核函数端到端机器检查安全定理
    证明：
    1. 进展与零内存故障：`execCoreFn fn st0` 必定正常返回 `.ok (retVal, stFinal)`，永不触发任何 `MemoryFault`；
    2. 存储不变量保持：`StoreInv fn.bound ext retFlight ΓFinal stFinal` 在出口后严格成立；
    3. 返回值安全与视图锚定（Ω₃）：`RetValSafe` 成立，尤其是返回的任何视图在清理完全部局部槽与 `own` 形参后仍指向存活堆块；
    4. `mut` 视图形参去向锚定（Ω₃ / Legal(mut d)）：所有存活视图槽在出口后仍指向存活存储；
    5. 拥有型独占资源零泄漏（Ω₁.3）：出口堆中每个存活独占块必归属调用方外部、返回值自身，或调用方借入的非拥有形参槽，所有局部变量与 `own` 形参均无泄漏！ -/
theorem verifyCoreFn_sound
    {fn : CoreFn} {ΓFinal : StaticCtx} {ext : ExtEnv} {st0 : MState}
    (hNodup : (fn.params.map (·.var)).Nodup)
    (hVer : verifyCoreFn fn = .ok ΓFinal)
    (hInit : StoreInv fn.bound ext none (buildInitCtx fn.params fn.locals) st0) :
    ∃ retVal stFinal retFlight,
      execCoreFn fn st0 = .ok (retVal, stFinal) ∧
      StoreInv fn.bound ext retFlight ΓFinal stFinal ∧
      RetValSafe fn.bound ext ΓFinal stFinal fn.retTy retVal retFlight ∧
      (∀ p < fn.bound, ∀ info, ΓFinal p = some info → info.state ≠ .moved → info.ty = .viewSlice →
        (∃ lit, stFinal.slots p = .vViewStatic lit) ∨
        (∃ id, stFinal.slots p = .vViewHeap id ∧ id < stFinal.nextId ∧ (stFinal.heap id).isLive = true)) ∧
      (∀ id payload, stFinal.heap id = .liveUnique payload →
        ext.extUnique id = true ∨
        (retFlight = some id ∧ retVal = .vUnique id) ∨
        (∃ p < fn.bound, ∃ info, ΓFinal p = some info ∧
          info.ownsVal = false ∧ info.landing.isSome = true ∧
          info.state ≠ .moved ∧ info.ty = .uniqueBuf ∧ stFinal.slots p = .vUnique id)) := by
  simp only [verifyCoreFn, bind, Except.bind] at hVer
  split at hVer
  · cases hVer
  · split at hVer
    · cases hVer
    · rename_i _ hNotNotClean
      have hClean : isCleanupStmt fn.exitCleanup = true := by
        cases h : isCleanupStmt fn.exitCleanup <;> simp [h] at hNotNotClean ⊢
      let Γ0 := buildInitCtx fn.params fn.locals
      cases hVB : verifyStmt fn.bound fn.params Γ0 fn.body with
      | error e => simp [Γ0, hVB] at hVer
      | ok ΓBody =>
          simp only [Γ0, hVB] at hVer
          cases hVR : verifyExpr fn.bound ΓBody fn.retExpr with
          | error e => simp [hVR] at hVer
          | ok resR =>
              rcases resR with ⟨rTy, rOrigins, ΓAfterRet⟩
              simp only [hVR] at hVer
              split at hVer
              · cases hVer
              · rename_i hNotRetNe
                have hRetTyEq : rTy = fn.retTy := by simpa [bne_iff_ne] using hNotRetNe
                subst hRetTyEq
                split at hVer
                · cases hVer
                · rename_i hLegalRetRaw
                  cases hVC : verifyStmt fn.bound fn.params ΓAfterRet fn.exitCleanup with
                  | error e => simp [hVC] at hVer
                  | ok ΓFinal0 =>
                      simp only [hVC] at hVer
                      split at hVer
                      · cases hVer
                      · rename_i hNotNotDropped
                        have hAllDropped : allOwnedDroppedUpTo fn.bound ΓFinal0 = true := by
                          cases h : allOwnedDroppedUpTo fn.bound ΓFinal0 <;> simp [h] at hNotNotDropped ⊢
                        injection hVer with hFinalEq; subst hFinalEq
                        -- 第 1 步：主体语句求值无故障
                        obtain ⟨st1, hExBody, hInv1⟩ := verifyStmt_sound hInit hVB
                        -- 第 2 步：返回值表达式求值无故障
                        obtain ⟨retVal, st2, retFlight, hExRet, hSupRet, hInv2, hVal2⟩ :=
                          verifyExpr_sound hInv1 hVR
                        -- 第 3 步：出口清理语句求值无故障（在任意 retFlight 下保持 StoreInv，并保护非拥有形参槽）
                        obtain ⟨st3, hExClean, hInv3, hPresCaller⟩ :=
                          verifyCleanup_sound hClean hInv2 hVC
                        -- 元数据全程恒定关系 Γ0 ~ ΓBody ~ ΓAfterRet ~ ΓFinal0
                        have hMeta0After : CtxSameMeta Γ0 ΓAfterRet :=
                          ctxSameMeta_trans (verifyStmt_same_meta hVB) (verifyExpr_same_meta hVR)
                        have hMeta0Final : CtxSameMeta Γ0 ΓFinal0 :=
                          ctxSameMeta_trans hMeta0After (verifyStmt_same_meta hVC)
                        have hExecFn : execCoreFn fn st0 = .ok (retVal, st3) := by
                          simp [execCoreFn, bind, Except.bind, hExBody, hExRet, hExClean]
                        -- 证明返回契约 RetValSafe
                        have hRetSafe : RetValSafe fn.bound ext ΓFinal0 st3 fn.retTy retVal retFlight := by
                          rcases hSupRet with hTy | hTy | hTy | hTy
                          · -- 返回 i64
                            simp only [ExprValWF, RetValSafe, hTy] at hVal2 ⊢
                            exact hVal2
                          · -- 返回独占缓冲 Vec / heap T
                            simp only [ExprValWF, RetValSafe, hTy] at hVal2 ⊢
                            rcases hVal2 with ⟨_, id, rfl, rfl⟩
                            obtain ⟨hlt3, ⟨pl3, hH3⟩, hNoExt3, _⟩ := hInv3.flight_ok id rfl
                            exact ⟨id, pl3, rfl, rfl, hlt3, hH3, hNoExt3⟩
                          · -- 返回引用计数字符串 String：使用幽灵环境折叠 bumpExtRC 穿透 exitCleanup！
                            simp only [ExprValWF, RetValSafe, hTy] at hVal2 ⊢
                            rcases hVal2 with ⟨rfl, retId, rc2, pl2, hlt2, rfl, hH2, _, hB2⟩
                            have hInv2Bump := storeInv_bump_extRC hInv2 hlt2 hH2 hB2
                            obtain ⟨st3', hExClean', hInv3Bump, _⟩ :=
                              verifyCleanup_sound hClean hInv2Bump hVC
                            rw [hExClean] at hExClean'; injection hExClean' with hStEq; subst hStEq
                            obtain ⟨hlt3, rc3, pl3, hH3⟩ :=
                              hInv3Bump.ext_rc_ok retId (by simp [bumpExtRC])
                            obtain ⟨hrc3_1, hB3⟩ := hInv3Bump.rc_inv retId rc3 pl3 hH3
                            simp only [bumpExtRC, ↓reduceIte] at hB3
                            exact ⟨rfl, retId, rc3, pl3, rfl, hlt3, hH3, hrc3_1, by omega⟩
                          · -- 返回视图 []T / str：证明在局部与 own 形参全部清理完毕后仍物理锚定存活！
                            have hLegalAll : rOrigins.all (isLegalRetToken fn.params) = true := by
                              cases h : rOrigins.all (isLegalRetToken fn.params) <;>
                                simp [hTy, h] at hLegalRetRaw ⊢
                            simp only [ExprValWF, RetValSafe, hTy] at hVal2 ⊢
                            rcases hVal2 with ⟨rfl, hViewVal⟩
                            refine ⟨rfl, ?_⟩
                            rcases hViewVal with ⟨lit, rfl⟩ | ⟨id, rfl, tok, hMemTok, hAnc2⟩
                            · exact .inl ⟨lit, rfl⟩
                            · refine .inr ⟨id, rfl, ?_⟩
                              have hTokLegal : isLegalRetToken fn.params tok = true :=
                                List.all_eq_true.mp hLegalAll tok hMemTok
                              cases tok with
                              | staticTok => cases hAnc2
                              | localVar _ => simp [isLegalRetToken] at hTokLegal
                              | tempStmt => simp [isLegalRetToken] at hTokLegal
                              | inParam p =>
                                  rcases hAnc2 with ⟨_, _, hExt2⟩
                                  rcases hExt2 with hExtU | hExtR
                                  · obtain ⟨hlt3, ⟨pl3, hH3⟩, _, _⟩ := hInv3.ext_unique_ok id hExtU
                                    exact ⟨hlt3, by simp [BlockState.isLive, hH3]⟩
                                  · obtain ⟨hlt3, rc3, pl3, hH3⟩ := hInv3.ext_rc_ok id hExtR
                                    obtain ⟨hrc3, _⟩ := hInv3.rc_inv id rc3 pl3 hH3
                                    exact ⟨hlt3, by simp [BlockState.isLive, hH3, hrc3]⟩
                              | placeParam p =>
                                  -- Place(p) ∈ Legal(ret) 意味着 p 的落点必为 callerPlace（故非 ownMove，ownsVal = false）
                                  simp only [isLegalRetToken, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hTokLegal
                                  rcases hTokLegal with ⟨spec, hSpecMem, rfl, hCallerPlace⟩
                                  have hFind := find_param_of_nodup hNodup hSpecMem
                                  have hModeNotOwn : (spec.mode == .ownMove) = false := by
                                    cases hm : spec.mode <;> simp [hm, paramLanding] at hCallerPlace ⊢
                                  have hG0p : Γ0 spec.var = some {
                                      ty      := spec.ty
                                      mutable := spec.mode == .mutBorrow
                                      ownsVal := false
                                      landing := some .callerPlace
                                      state   := .alive
                                      origins := if spec.ty.isView then [.inParam spec.var] else []
                                    } := by
                                    simp [Γ0, buildInitCtx, hFind, hModeNotOwn, hCallerPlace]
                                  rcases hAnc2 with ⟨hp, ip2, hG2p, hLand2, hNM2, hKind2⟩
                                  obtain ⟨ip2', hG2p', _, _, hOwnEq, _⟩ := (hMeta0After spec.var).2 _ hG0p
                                  rw [hG2p] at hG2p'; injection hG2p' with hIpEq; subst hIpEq
                                  -- 由 verifyCleanup_sound，exitCleanup 绝不触碰 ownsVal = false ∧ landing.isSome 的调用方位置槽！
                                  obtain ⟨hG3p, hSlot3p⟩ := hPresCaller spec.var ip2 hG2p hOwnEq hLand2
                                  have hAnc3 : TokenAnchors fn.bound ext ΓFinal0 st3 (.placeParam spec.var) id := by
                                    refine ⟨hp, ip2, hG3p, hLand2, hNM2, ?_⟩
                                    rw [hSlot3p]
                                    exact hKind2
                                  obtain ⟨hlt3, hLive3⟩ := tokenAnchors_implies_live hInv3 hAnc3
                                  rcases hLive3 with ⟨pl3, hH3⟩ | ⟨rc3, pl3, hH3, hrc3⟩
                                  · exact ⟨hlt3, by simp [BlockState.isLive, hH3]⟩
                                  · exact ⟨hlt3, by simp [BlockState.isLive, hH3, hrc3]⟩
                        -- 证明出口存活存活视图槽（含 mut 视图形参去向）全部指向存活存储
                        have hMutViewsLive :
                            ∀ p < fn.bound, ∀ info, ΓFinal0 p = some info → info.state ≠ .moved → info.ty = .viewSlice →
                              (∃ lit, st3.slots p = .vViewStatic lit) ∨
                              (∃ id, st3.slots p = .vViewHeap id ∧ id < st3.nextId ∧ (st3.heap id).isLive = true) := by
                          intro p hp info hGp hNM hTyV
                          have wf := (hInv3.slots_wf p hp info hGp).2.2 hNM
                          simp only [SlotActiveWF, hTyV] at wf
                          rcases wf with ⟨lit, hS⟩ | ⟨id, hS, _, _, hAnc⟩
                          · exact .inl ⟨lit, hS⟩
                          · obtain ⟨hlt3, hLive3⟩ := tokenAnchors_implies_live hInv3 hAnc
                            rcases hLive3 with ⟨pl3, hH3⟩ | ⟨rc3, pl3, hH3, hrc3⟩
                            · exact .inr ⟨id, hS, hlt3, by simp [BlockState.isLive, hH3]⟩
                            · exact .inr ⟨id, hS, hlt3, by simp [BlockState.isLive, hH3, hrc3]⟩
                        -- 证明拥有型独占资源零泄漏（Ω₁.3）
                        have hZeroLeak :
                            ∀ id payload, st3.heap id = .liveUnique payload →
                              ext.extUnique id = true ∨
                              (retFlight = some id ∧ retVal = .vUnique id) ∨
                              (∃ p < fn.bound, ∃ info, ΓFinal0 p = some info ∧
                                info.ownsVal = false ∧ info.landing.isSome = true ∧
                                info.state ≠ .moved ∧ info.ty = .uniqueBuf ∧ st3.slots p = .vUnique id) := by
                          intro id payload hH3
                          rcases hInv3.unique_accounted id payload hH3 with hExtU | hFl | ⟨z, hz, iz, hGz, hNMz, hTyz, hSz⟩
                          · exact .inl hExtU
                          · refine .inr (.inl ⟨hFl, ?_⟩)
                            -- 若 retFlight = some id，则返回值必为 .vUnique id
                            rcases hSupRet with hTy | hTy | hTy | hTy
                            · simp [RetValSafe, hTy] at hRetSafe; rw [hRetSafe.1] at hFl; cases hFl
                            · simp only [RetValSafe, hTy] at hRetSafe
                              rcases hRetSafe with ⟨id', _, rfl, hFl', _⟩
                              rw [hFl] at hFl'; injection hFl' with hEq; subst hEq; rfl
                            · simp [RetValSafe, hTy] at hRetSafe; rw [hRetSafe.1] at hFl; cases hFl
                            · simp [RetValSafe, hTy] at hRetSafe; rw [hRetSafe.1] at hFl; cases hFl
                          · -- 若在帧内槽 z 中存活，则由 allOwnedDroppedUpTo 必有 iz.ownsVal = false，且由 Γ0 结构必有 landing.isSome = true
                            have hOwnFalse : iz.ownsVal = false := by
                              cases hO : iz.ownsVal
                              · rfl
                              · have hMv := allOwnedDroppedUpTo_spec hAllDropped z hz iz hGz hO (by rw [hTyz]; rfl)
                                exact absurd hMv hNMz
                            have hLandSome : iz.landing.isSome = true := by
                              cases hG0z : Γ0 z with
                              | none =>
                                  have hN := (hMeta0Final z).1.mp hG0z
                                  rw [hGz] at hN; cases hN
                              | some iz0 =>
                                  obtain ⟨iz', hGz', _, _, hOwnEq, hLandEq⟩ := (hMeta0Final z).2 iz0 hG0z
                                  rw [hGz] at hGz'; injection hGz' with hEq; subst hEq
                                  dsimp only [Γ0, buildInitCtx] at hG0z
                                  cases hFp : fn.params.find? (fun p => p.var == z) with
                                  | some p =>
                                      simp [hFp] at hG0z
                                      subst hG0z
                                      simp [hLandEq]
                                  | none =>
                                      simp [hFp] at hG0z
                                      cases hFloc : fn.locals.find? (fun l => l.var == z) with
                                      | none => simp [hFloc] at hG0z
                                      | some l =>
                                          simp [hFloc] at hG0z
                                          subst hG0z
                                          rw [hOwnFalse] at hOwnEq; cases hOwnEq
                            exact .inr (.inr ⟨z, hz, iz, hGz, hOwnFalse, hLandSome, hNMz, hTyz, hSz⟩)
                        exact ⟨retVal, st3, retFlight, hExecFn, hInv3, hRetSafe, hMutViewsLive, hZeroLeak⟩

/-- 定理 4（`compileFn_sound`）：表面语言前端编译与自动织入器的端到端全称安全定理 -/
theorem compileFn_sound
    {sf : SurfFn} {vf : VerifiedFn} {ext : ExtEnv} {st0 : MState}
    (hNodup : (sf.params.map (·.var)).Nodup)
    (hComp : compileFn sf = .ok vf)
    (hInit : StoreInv vf.core.bound ext none (buildInitCtx vf.core.params vf.core.locals) st0) :
    ∃ retVal stFinal retFlight,
      execCoreFn vf.core st0 = .ok (retVal, stFinal) ∧
      StoreInv vf.core.bound ext retFlight vf.finalCtx stFinal ∧
      RetValSafe vf.core.bound ext vf.finalCtx stFinal vf.core.retTy retVal retFlight ∧
      (∀ p < vf.core.bound, ∀ info, vf.finalCtx p = some info → info.state ≠ .moved → info.ty = .viewSlice →
        (∃ lit, stFinal.slots p = .vViewStatic lit) ∨
        (∃ id, stFinal.slots p = .vViewHeap id ∧ id < stFinal.nextId ∧ (stFinal.heap id).isLive = true)) ∧
      (∀ id payload, stFinal.heap id = .liveUnique payload →
        ext.extUnique id = true ∨
        (retFlight = some id ∧ retVal = .vUnique id) ∨
        (∃ p < vf.core.bound, ∃ info, vf.finalCtx p = some info ∧
          info.ownsVal = false ∧ info.landing.isSome = true ∧
          info.state ≠ .moved ∧ info.ty = .uniqueBuf ∧ stFinal.slots p = .vUnique id)) := by
  have hParamsEq : vf.core.params = sf.params := by
    simp only [compileFn, bind, Except.bind] at hComp
    split at hComp
    · cases hComp
    · cases h1 : elaborateStmt sf.bound sf.params (buildInitCtx sf.params sf.locals) sf.body with
      | error e => simp [h1] at hComp
      | ok bRes =>
          rcases bRes with ⟨coreBody, ΓBody⟩
          simp only [h1] at hComp
          cases h2 : elaborateExpr sf.bound ΓBody sf.retExpr with
          | error e => simp [h2] at hComp
          | ok rRes =>
              rcases rRes with ⟨coreRet, rTy, rOrigins, ΓAfterRet⟩
              simp only [h2] at hComp
              split at hComp
              · cases hComp
              · split at hComp
                · cases hComp
                · split at hComp
                  · injection hComp with hVf; subst hVf; rfl
                  · cases hComp
  exact verifyCoreFn_sound (hParamsEq ▸ hNodup) vf.valid hInit

/-- 可判定的运行期支持类型谓词（用于闭合函数零前置条件推论） -/
def isSupportedBool : Ty → Bool
  | .int | .uniqueBuf | .sharedStr | .viewSlice => true
  | _ => false

theorem empty_state_satisfies_init
    (bound : Nat) (locals : List LocalDecl)
    (hSup : locals.all (fun l => isSupportedBool l.ty) = true) :
    StoreInv bound { extUnique := fun _ => false, extRC := fun _ => 0 } none
      (buildInitCtx [] locals) MState.empty := by
  refine {
    unalloc_above := fun _ _ => rfl
    ext_unique_ok := fun _ h => by cases h
    ext_rc_ok := fun _ h => by simp at h
    flight_ok := fun _ h => by cases h
    rc_inv := fun _ _ _ h => by simp [MState.empty] at h
    unique_disjoint := by
      intro x _ _ _ _ ix _ hGx _ hNMx _ _ _
      simp only [buildInitCtx, List.find?] at hGx
      cases hFl : locals.find? (fun l => l.var == x) with
      | none => simp [hFl] at hGx
      | some l => simp [hFl] at hGx; subst hGx; exact absurd rfl hNMx
    unique_accounted := fun _ _ h => by simp [MState.empty] at h
    slots_wf := by
      intro x _ info hGx
      simp only [buildInitCtx, List.find?] at hGx
      cases hFl : locals.find? (fun l => l.var == x) with
      | none => simp [hFl] at hGx
      | some l =>
          simp [hFl] at hGx; subst hGx
          have hMem := List.mem_of_find?_eq_some hFl
          have hB := List.all_eq_true.mp hSup l hMem
          have hSupTy : SupportedTy l.ty := by
            cases ht : l.ty <;> simp [ht, isSupportedBool] at hB <;>
              simp [SupportedTy]
          exact ⟨hSupTy, fun _ _ => rfl, fun hNM => absurd rfl hNM⟩
  }

/-- 推论（`closed_compileFn_sound`）：任意无参表面函数一旦通过 `compileFn`，在空机器 `MState.empty` 上执行必零故障且零独占泄漏！ -/
theorem closed_compileFn_sound
    {sf : SurfFn} {vf : VerifiedFn}
    (hNoParams : sf.params = [])
    (hLocalsSup : sf.locals.all (fun l => isSupportedBool l.ty) = true)
    (hComp : compileFn sf = .ok vf) :
    ∃ retVal stFinal retFlight,
      execCoreFn vf.core MState.empty = .ok (retVal, stFinal) ∧
      RetValSafe vf.core.bound { extUnique := fun _ => false, extRC := fun _ => 0 }
        vf.finalCtx stFinal vf.core.retTy retVal retFlight ∧
      (∀ id payload, stFinal.heap id = .liveUnique payload → retVal = .vUnique id) := by
  have hShape : vf.core.params = sf.params ∧ vf.core.locals = sf.locals := by
    simp only [compileFn, bind, Except.bind] at hComp
    split at hComp
    · cases hComp
    · cases h1 : elaborateStmt sf.bound sf.params (buildInitCtx sf.params sf.locals) sf.body with
      | error e => simp [h1] at hComp
      | ok bRes =>
          rcases bRes with ⟨coreBody, ΓBody⟩
          simp only [h1] at hComp
          cases h2 : elaborateExpr sf.bound ΓBody sf.retExpr with
          | error e => simp [h2] at hComp
          | ok rRes =>
              rcases rRes with ⟨coreRet, rTy, rOrigins, ΓAfterRet⟩
              simp only [h2] at hComp
              split at hComp
              · cases hComp
              · split at hComp
                · cases hComp
                · split at hComp
                  · injection hComp with hVf; subst hVf; exact ⟨rfl, rfl⟩
                  · cases hComp
  have hInit : StoreInv vf.core.bound { extUnique := fun _ => false, extRC := fun _ => 0 } none
      (buildInitCtx vf.core.params vf.core.locals) MState.empty := by
    rw [hShape.1, hNoParams, hShape.2]
    exact empty_state_satisfies_init vf.core.bound sf.locals hLocalsSup
  have hNodup : (sf.params.map (·.var)).Nodup := by rw [hNoParams]; exact List.nodup_nil
  obtain ⟨retVal, stFinal, retFlight, hExec, hInvF, hRetSafe, _, hZeroLeak⟩ :=
    compileFn_sound hNodup hComp hInit
  refine ⟨retVal, stFinal, retFlight, hExec, hRetSafe, ?_⟩
  intro id payload hLiveU
  rcases hZeroLeak id payload hLiveU with hExt | ⟨_, hRetEq⟩ | ⟨p, _, info, hGp, _, hLandSome, _⟩
  · cases hExt
  · exact hRetEq
  · -- 无参函数中不存在 landing.isSome = true 的形参槽
    have hMeta : CtxSameMeta (buildInitCtx vf.core.params vf.core.locals) vf.finalCtx := by
      have hVer := vf.valid
      simp only [verifyCoreFn, bind, Except.bind] at hVer
      split at hVer
      · cases hVer
      · split at hVer
        · cases hVer
        · cases hVB : verifyStmt vf.core.bound vf.core.params (buildInitCtx vf.core.params vf.core.locals) vf.core.body with
          | error e => simp [hVB] at hVer
          | ok ΓB =>
              simp only [hVB] at hVer
              cases hVR : verifyExpr vf.core.bound ΓB vf.core.retExpr with
              | error e => simp [hVR] at hVer
              | ok rRes =>
                  rcases rRes with ⟨rTy, rOrig, ΓAR⟩
                  simp only [hVR] at hVer
                  split at hVer
                  · cases hVer
                  · split at hVer
                    · cases hVer
                    · cases hVC : verifyStmt vf.core.bound vf.core.params ΓAR vf.core.exitCleanup with
                      | error e => simp [hVC] at hVer
                      | ok ΓF =>
                          simp only [hVC] at hVer
                          split at hVer
                          · cases hVer
                          · injection hVer with hEq; subst hEq
                            exact ctxSameMeta_trans (verifyStmt_same_meta hVB)
                              (ctxSameMeta_trans (verifyExpr_same_meta hVR) (verifyStmt_same_meta hVC))
    rw [hShape.1, hNoParams] at hMeta
    cases hG0p : buildInitCtx [] vf.core.locals p with
    | none =>
        have hN := (hMeta p).1.mp hG0p
        rw [hGp] at hN; cases hN
    | some ip0 =>
        obtain ⟨ipF, hGpF, _, _, _, hLandEq⟩ := (hMeta p).2 ip0 hG0p
        rw [hGp] at hGpF; injection hGpF with hEq; subst hEq
        simp only [buildInitCtx, List.find?] at hG0p
        cases hFl : vf.core.locals.find? (fun l => l.var == p) with
        | none => simp [hFl] at hG0p
        | some l =>
            simp [hFl] at hG0p; subst hG0p
            rw [hLandEq] at hLandSome; cases hLandSome

end JennyCore
