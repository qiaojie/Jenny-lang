/-
  formal/JennyCore/GcCycleAudit.lean — S2.6 形式化先行（切片 B2）

  对应规范与设计：
  - next/03 §2.2（统一 rc 语义与五类强引用持有位置）、§3.1（影子帧、安全点活跃集、逐变量先析构后摘根）、
    §3.2（第 1 类同步栈复合局部 + 栈闭包环境、第 5 类句柄表含 Live/Deferred 域级复合根）、
    §4.2–§4.3（归零迭代析构与 DEAD 位）、§6.2–§6.4（白集合 W、拆边与 teardown）、
    §7（trace_fn 规则 1–5/7，heap B 盒穿透）、§11（MayContainStrongGc、E0213、in_finalizer）、
    §13.3（gc ↔ handle(own) 跨界强环在域存续期由句柄表根保活）
  - next/05 §2.2（句柄表项 Free → Live → Deferred → Free）
  - runtime/04 §3（cyclic 模式根枚举与两遍清扫）；core/00 A16（强共享边守恒）
  - formal_pipeline_integration_design.md §5、§6 B2、附录 A M7

  关键建模口径与显式前提：
  1. 【非同义反复（M7）】GcObj.rcField 是独立维护的可变 Nat 状态字段，仅由各步进动作执行局部
     +1 / -1（或分配初始化 1），绝不按入度定义。rcField = totalInDeg 由定理 ① 对全部原子步进动作
     归纳证出；即使代入 ①，定理 ② 右式仍是跨三类节点（GcObj / 任意深度 UniqueBox 链 / Live+Deferred
     HandleSlot）的多跳图论可达性，实质依赖前提 M' ⊆ Reach(真实根)。
  2. 【句柄表域级根与 internalInDeg】整张句柄表（Live 与 Deferred 表项及其所独占的 UniqueBox）
     是域级复合根（next/03 §3.2 第 5 类），因此计算 internalInDeg 时，句柄载荷边（即使其主柄
     owner 是 U' 中的 GcObj）一律不算 U' 的内部边。
  3. 【合成析构清槽前提（供 S2.6 对齐）】栈复合局部内逐字段析构时，已释放的 gc 字段槽须立即从
     复合根的 trace 视图移除（next/03 §3.2 第 1 条“宿主清空内容，trace_fn 见空即返”、§2.2 持有位置销毁），
     再执行后续字段析构钩子或摘根。
  4. 【不建模项（v0.2 范围边界）】① 第 2 类异步帧（§3.3）、第 4 类 @tls static（依赖 D274）、
     第 6 类纤程局部区（v0.4 并发）及已移除的第 3 类 BumpArena 不建模（与 S2.6 B.3 一致）；
     ② rcField : Nat 抽象掉 u32 上限（REFCOUNT_OVERFLOW 已由 B1 GcRcGuard.tla 覆盖，§2.2 第 5 条）；
     ③ 域结束第 2–7 步协议由 B3 GcTeardownK7.tla 覆盖。
  5. 【清扫单一真值与 in_finalizer】Step.fallbackSweep 与 runScopeExit 内钩子触发的收集共用同一
     清扫函数 doFallbackSweep（内部拆分为 detachWhiteEdges + teardownWhiteHandles）。
     DestroyQueueEmpty（∀ g, ¬g.dead → g.rcField > 0）对应 next/03 §4.2 / §6.1 第 2 条 / §11 第 6 条
     “in_finalizer 期间分配不触发收集”；作用域出口中仅不含 gc 的栈局部钩子与栈复合局部的不含 gc
     字段钩子可触发收集，每次释放边后均先排空级联再运行下一个钩子。
  6. 【向量 verdict 四值纯函数判定表（供 S2.6 消费方对照）】
     classifyVerdict (allBalanced unreachableClean uEmpty allMarkedReachable : Bool):
       - allBalanced = false                                                → "AUDIT_IMBALANCE_DETECTED"
       - allBalanced = true, allMarkedReachable = false                     → "OVERMARK_MASKED_CYCLE"
       - allBalanced = true, allMarkedReachable = true, unreachableClean=F  → "AUDIT_IMBALANCE_DETECTED" (失败关闭兜底)
       - allBalanced = true, allMarkedReachable = true, uEmpty = true       → "ALL_REACHABLE"
       - allBalanced = true, allMarkedReachable = true, uEmpty = false      → "UNREACHABLE_CYCLE_CLEAN"
  7. 【非同义反复自证（入库反例 + 导出副本临时变异实测）】
     - 6 条带 ReachableState 见证的反例定理均纳入 X4 公理审计：
       counterexample_omit_deferred_handle_imbalance / counterexample_omit_box_penetration_imbalance /
       counterexample_omit_root_imbalance / counterexample_overmark_breaks_audit_iff /
       unroot_after_drop_necessary_bulk / unroot_after_drop_necessary_single
     - 临时变异结果见 formal/README.md 与任务日志（导出副本上篡改 copyEdge 与 fallbackSweep 的 rcField
       增量后，lake build 在 step_preserves_heapInv 对应分支直接失败）。
-/

namespace JennyCore.GcCycleAudit

-- ============================================================================
-- 1. 节点、持有位置与堆状态
-- ============================================================================

abbrev GcId := Nat
abbrev BoxId := Nat
abbrev HandleId := Nat
abbrev SlotId := Nat
abbrev CompId := Nat

structure GcObj where
  dead : Bool
  rcField : Nat
  gcEdges : List GcId
  deriving DecidableEq, BEq, Repr, Inhabited

inductive BoxOwner where
  | stackComp (cid : CompId)
  | gcObj (gid : GcId)
  | box (bid : BoxId)
  | handle (hid : HandleId)
  deriving DecidableEq, Repr, Inhabited

structure UniqueBox where
  alive : Bool
  owner : BoxOwner
  gcEdges : List GcId
  deriving DecidableEq, Repr, Inhabited

inductive HandleState where
  | free
  | live
  | deferred
  deriving DecidableEq, Repr, Inhabited

inductive HandleOwner where
  | stackComp (cid : CompId)
  | gcObj (gid : GcId)
  | box (bid : BoxId)
  deriving DecidableEq, Repr, Inhabited

structure HandleSlot where
  state : HandleState
  owner : Option HandleOwner
  guardCount : Nat
  gcEdges : List GcId
  deriving DecidableEq, Repr, Inhabited

structure ShadowSlot where
  target : Option GcId
  rooted : Bool
  deriving DecidableEq, Repr, Inhabited

structure StackComp where
  alive : Bool
  rooted : Bool
  gcEdges : List GcId
  deriving DecidableEq, Repr, Inhabited

structure HeapState where
  gcObjs : List GcObj
  boxes : List UniqueBox
  handles : List HandleSlot
  shadowSlots : List ShadowSlot
  stackComps : List StackComp
  deriving DecidableEq, Repr, Inhabited

def HeapState.empty : HeapState := ⟨[], [], [], [], []⟩

inductive PlaceLoc where
  | shadow (sid : SlotId)
  | stackComp (cid : CompId)
  | gcObj (gid : GcId)
  | box (bid : BoxId)
  | handle (hid : HandleId)
  deriving DecidableEq, BEq, Repr

inductive UltimateHost where
  | stackComp (cid : CompId)
  | gcObj (gid : GcId)
  | handle (hid : HandleId)
  deriving DecidableEq, Repr

instance : BEq BoxOwner := ⟨fun a b => decide (a = b)⟩
instance : LawfulBEq BoxOwner where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

instance : BEq HandleState := ⟨fun a b => decide (a = b)⟩
instance : LawfulBEq HandleState where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

instance : BEq HandleOwner := ⟨fun a b => decide (a = b)⟩
instance : LawfulBEq HandleOwner where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

instance : BEq UltimateHost := ⟨fun a b => decide (a = b)⟩
instance : LawfulBEq UltimateHost where
  eq_of_beq h := of_decide_eq_true h
  rfl := decide_eq_true rfl

-- ============================================================================
-- 2. 基础列表求和与局部更新工具
-- ============================================================================

def sumBy {α : Type} (f : α → Nat) : List α → Nat
  | [] => 0
  | x :: xs => f x + sumBy f xs

def enumFrom {α : Type} : Nat → List α → List (Nat × α)
  | _, [] => []
  | i, x :: xs => (i, x) :: enumFrom (i + 1) xs

def enumList {α : Type} (xs : List α) : List (Nat × α) := enumFrom 0 xs

def removeFirst (o : GcId) : List GcId → Option (List GcId)
  | [] => none
  | x :: xs =>
      if x == o then some xs
      else (removeFirst o xs).map (x :: ·)

private theorem sumBy_append {α : Type} (f : α → Nat) (xs ys : List α) :
    sumBy f (xs ++ ys) = sumBy f xs + sumBy f ys := by
  induction xs with
  | nil => simp [sumBy]
  | cons x xs ih => simp [sumBy, ih, Nat.add_assoc]

private theorem sumBy_congr {α : Type} {f g : α → Nat} {xs : List α}
    (h : ∀ x ∈ xs, f x = g x) : sumBy f xs = sumBy g xs := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
      simp only [sumBy]
      rw [h x (by simp), ih (fun y hy => h y (by simp [hy]))]

private theorem sumBy_zero_iff {α : Type} (f : α → Nat) (xs : List α) :
    sumBy f xs = 0 ↔ ∀ x ∈ xs, f x = 0 := by
  induction xs with
  | nil => simp [sumBy]
  | cons x xs ih =>
      simp only [sumBy, Nat.add_eq_zero_iff, ih, List.mem_cons, forall_eq_or_imp]

private theorem sumBy_partition {α : Type} (f : α → Nat) (p : α → Bool) (xs : List α) :
    sumBy f xs = sumBy (fun x => if p x then f x else 0) xs +
                 sumBy (fun x => if !p x then f x else 0) xs := by
  induction xs with
  | nil => simp [sumBy]
  | cons x xs ih =>
      simp only [sumBy]
      cases hpx : p x
      · simp only [Bool.false_eq_true, ↓reduceIte, Bool.not_false]; omega
      · simp only [↓reduceIte, Bool.not_true, Bool.false_eq_true]; omega

private theorem sumBy_set {α : Type} (f : α → Nat) (xs : List α) (i : Nat) (v : α)
    (hi : i < xs.length) :
    sumBy f (xs.set i v) + f xs[i] = sumBy f xs + f v := by
  induction xs generalizing i with
  | nil => cases hi
  | cons x xs ih =>
      cases i with
      | zero => simp [sumBy]; omega
      | succ i =>
          simp only [List.set_cons_succ, sumBy, List.getElem_cons_succ]
          have hi' : i < xs.length := Nat.lt_of_succ_lt_succ hi
          have h := ih i hi'
          omega

private theorem sumBy_enumFrom_map {α : Type} (f : α → Nat) (k : Nat) (xs : List α) :
    sumBy (fun p : Nat × α => f p.2) (enumFrom k xs) = sumBy f xs := by
  induction xs generalizing k with
  | nil => rfl
  | cons x xs ih => simp [enumFrom, sumBy, ih]

private theorem mem_enumFrom_iff {α : Type} {k i : Nat} {x : α} {xs : List α} :
    (i, x) ∈ enumFrom k xs ↔ k ≤ i ∧ xs[i - k]? = some x := by
  induction xs generalizing k with
  | nil => simp [enumFrom]
  | cons y ys ih =>
      simp only [enumFrom, List.mem_cons, Prod.mk.injEq, ih]
      constructor
      · rintro (⟨rfl, rfl⟩ | ⟨hle, hget⟩)
        · simp
        · have hne : i - k ≠ 0 := by omega
          have hsub : i - k = (i - (k + 1)) + 1 := by omega
          refine ⟨by omega, ?_⟩
          rw [hsub]; simpa using hget
      · rintro ⟨hle, hget⟩
        by_cases heq : i = k
        · subst heq; simp at hget; left; exact ⟨rfl, hget.symm⟩
        · right
          have hsub : i - k = (i - (k + 1)) + 1 := by omega
          rw [hsub] at hget
          exact ⟨by omega, by simpa using hget⟩

private theorem mem_enumList_iff {α : Type} {i : Nat} {x : α} {xs : List α} :
    (i, x) ∈ enumList xs ↔ xs[i]? = some x := by
  simp [enumList, mem_enumFrom_iff]

private theorem removeFirst_count_eq {o : GcId} {xs xs' : List GcId}
    (h : removeFirst o xs = some xs') : xs'.count o + 1 = xs.count o := by
  induction xs generalizing xs' with
  | nil => simp [removeFirst] at h
  | cons x xs ih =>
      simp only [removeFirst] at h
      by_cases hxo : x == o
      · simp [hxo] at h; subst h
        have : x = o := beq_iff_eq.mp hxo
        subst this; simp
      · simp [hxo] at h
        obtain ⟨ys, hy, rfl⟩ := h
        have hne : x ≠ o := fun heq => hxo (beq_iff_eq.mpr heq)
        simp [List.count_cons, beq_false_of_ne hne, ih hy]

private theorem removeFirst_count_ne {o y : GcId} {xs xs' : List GcId}
    (h : removeFirst o xs = some xs') (hne : y ≠ o) : xs'.count y = xs.count y := by
  induction xs generalizing xs' with
  | nil => simp [removeFirst] at h
  | cons x xs ih =>
      simp only [removeFirst] at h
      by_cases hxo : x == o
      · simp [hxo] at h; subst h
        have : x = o := beq_iff_eq.mp hxo
        subst this
        have hne' : x ≠ y := hne.symm
        simp [List.count_cons, beq_false_of_ne hne']
      · simp [hxo] at h
        obtain ⟨ys, hy, rfl⟩ := h
        simp [List.count_cons, ih hy]

private theorem removeFirst_mem_sub {o y : GcId} {xs xs' : List GcId}
    (h : removeFirst o xs = some xs') (hy : y ∈ xs') : y ∈ xs := by
  induction xs generalizing xs' with
  | nil => simp [removeFirst] at h
  | cons x xs ih =>
      simp only [removeFirst] at h
      by_cases hxo : x == o
      · simp [hxo] at h; subst h; exact List.mem_cons_of_mem _ hy
      · simp [hxo] at h
        obtain ⟨ys, hys, rfl⟩ := h
        cases List.mem_cons.mp hy with
        | inl hxy => subst hxy; exact List.mem_cons_self
        | inr hys' => exact List.mem_cons_of_mem _ (ih hys hys')

private theorem removeFirst_mem_target {o : GcId} {xs xs' : List GcId}
    (h : removeFirst o xs = some xs') : o ∈ xs := by
  have hc := removeFirst_count_eq h
  have hpos : 0 < xs.count o := by omega
  exact List.count_pos_iff.mp hpos

-- ============================================================================
-- 3. 状态查询、入度分解与盒宿主解析
-- ============================================================================

def isLiveGcB (s : HeapState) (o : GcId) : Bool :=
  match s.gcObjs[o]? with
  | some obj => !obj.dead
  | none => false

def isLiveGc (s : HeapState) (o : GcId) : Prop :=
  isLiveGcB s o = true

def isLiveBoxB (s : HeapState) (b : BoxId) : Bool :=
  match s.boxes[b]? with
  | some bx => bx.alive
  | none => false

def isActiveHandleB (s : HeapState) (h : HandleId) : Bool :=
  match s.handles[h]? with
  | some hs => hs.state != .free
  | none => false

def isLiveCompB (s : HeapState) (c : CompId) : Bool :=
  match s.stackComps[c]? with
  | some sc => sc.alive
  | none => false

def rcFieldOf (s : HeapState) (o : GcId) : Nat :=
  match s.gcObjs[o]? with
  | some obj => obj.rcField
  | none => 0

def countOpt (x : Option GcId) (o : GcId) : Nat :=
  if x == some o then 1 else 0

def shadowInDeg (s : HeapState) (o : GcId) : Nat :=
  sumBy (fun sl => countOpt sl.target o) s.shadowSlots

def stackCompInDeg (s : HeapState) (o : GcId) : Nat :=
  sumBy (fun sc => if sc.alive then sc.gcEdges.count o else 0) s.stackComps

def gcObjInDeg (s : HeapState) (o : GcId) : Nat :=
  sumBy (fun obj => if !obj.dead then obj.gcEdges.count o else 0) s.gcObjs

def boxInDeg (s : HeapState) (o : GcId) : Nat :=
  sumBy (fun bx => if bx.alive then bx.gcEdges.count o else 0) s.boxes

def handleInDeg (s : HeapState) (o : GcId) : Nat :=
  sumBy (fun hs => if hs.state != .free then hs.gcEdges.count o else 0) s.handles

/-- 五类活持有位置（next/03 §2.2）指向 o 的强入边总数。 -/
def totalInDeg (s : HeapState) (o : GcId) : Nat :=
  shadowInDeg s o + stackCompInDeg s o + gcObjInDeg s o + boxInDeg s o + handleInDeg s o

/-- 沿独占盒唯一父指针解析最终宿主（fuel 步内终止即无环）。 -/
def resolveBoxHost (s : HeapState) : Nat → BoxOwner → Option UltimateHost
  | 0, _ => none
  | _ + 1, .stackComp cid => if isLiveCompB s cid then some (.stackComp cid) else none
  | _ + 1, .gcObj gid => if isLiveGcB s gid then some (.gcObj gid) else none
  | _ + 1, .handle hid => if isActiveHandleB s hid then some (.handle hid) else none
  | n + 1, .box bid =>
      match s.boxes[bid]? with
      | some bx => if bx.alive then resolveBoxHost s n bx.owner else none
      | none => none

def boxUltimateHost (s : HeapState) (b : BoxId) : Option UltimateHost :=
  match s.boxes[b]? with
  | some bx => if bx.alive then resolveBoxHost s s.boxes.length bx.owner else none
  | none => none

/-- 活盒是否最终归属于 GcObj 集合 U（句柄表所属盒一律不算 U 内部，因整张句柄表是域级根）。 -/
def isBoxOwnedBySet (s : HeapState) (U : GcId → Bool) (b : BoxId) : Bool :=
  match boxUltimateHost s b with
  | some (.gcObj g) => U g
  | _ => false

/-- 来自 U 内部持有位置（U 中活 GcObj 及最终宿主落在 U 的活 UniqueBox）的强入边数。 -/
def internalInDeg (s : HeapState) (U : GcId → Bool) (o : GcId) : Nat :=
  sumBy (fun p : Nat × GcObj => if !p.2.dead && U p.1 then p.2.gcEdges.count o else 0) (enumList s.gcObjs) +
  sumBy (fun p : Nat × UniqueBox => if p.2.alive && isBoxOwnedBySet s U p.1 then p.2.gcEdges.count o else 0) (enumList s.boxes)

/-- 来自 U 外部持有位置的强入边数（含全部影子槽、栈复合、Live/Deferred 句柄及其盒、以及 U 外 GcObj 及其盒）。 -/
def externalInDeg (s : HeapState) (U : GcId → Bool) (o : GcId) : Nat :=
  shadowInDeg s o +
  stackCompInDeg s o +
  handleInDeg s o +
  sumBy (fun p : Nat × GcObj => if !p.2.dead && !(U p.1) then p.2.gcEdges.count o else 0) (enumList s.gcObjs) +
  sumBy (fun p : Nat × UniqueBox => if p.2.alive && !(isBoxOwnedBySet s U p.1) then p.2.gcEdges.count o else 0) (enumList s.boxes)

private theorem totalInDeg_eq_ext_add_int (s : HeapState) (U : GcId → Bool) (o : GcId) :
    totalInDeg s o = externalInDeg s U o + internalInDeg s U o := by
  unfold totalInDeg externalInDeg internalInDeg gcObjInDeg boxInDeg
  have hgc :
      sumBy (fun obj : GcObj => if !obj.dead then obj.gcEdges.count o else 0) s.gcObjs =
      sumBy (fun p : Nat × GcObj => if !p.2.dead && U p.1 then p.2.gcEdges.count o else 0) (enumList s.gcObjs) +
      sumBy (fun p : Nat × GcObj => if !p.2.dead && !(U p.1) then p.2.gcEdges.count o else 0) (enumList s.gcObjs) := by
    rw [← sumBy_enumFrom_map (k := 0)]
    rw [sumBy_partition (p := fun p : Nat × GcObj => U p.1)]
    congr 1
    · apply sumBy_congr; intro p _; cases p.2.dead <;> cases U p.1 <;> rfl
    · apply sumBy_congr; intro p _; cases p.2.dead <;> cases U p.1 <;> rfl
  have hbx :
      sumBy (fun bx : UniqueBox => if bx.alive then bx.gcEdges.count o else 0) s.boxes =
      sumBy (fun p : Nat × UniqueBox => if p.2.alive && isBoxOwnedBySet s U p.1 then p.2.gcEdges.count o else 0) (enumList s.boxes) +
      sumBy (fun p : Nat × UniqueBox => if p.2.alive && !(isBoxOwnedBySet s U p.1) then p.2.gcEdges.count o else 0) (enumList s.boxes) := by
    rw [← sumBy_enumFrom_map (k := 0)]
    rw [sumBy_partition (p := fun p : Nat × UniqueBox => isBoxOwnedBySet s U p.1)]
    congr 1
    · apply sumBy_congr; intro p _; cases p.2.alive <;> cases isBoxOwnedBySet s U p.1 <;> rfl
    · apply sumBy_congr; intro p _; cases p.2.alive <;> cases isBoxOwnedBySet s U p.1 <;> rfl
  unfold enumList at hgc hbx ⊢
  omega

-- ============================================================================
-- 4. 堆不变式（HeapInv）与静止/全入根谓词
-- ============================================================================

def RcConserved (s : HeapState) : Prop :=
  ∀ o, isLiveGc s o → rcFieldOf s o = totalInDeg s o

def EdgesWellFormed (s : HeapState) : Prop :=
  (∀ sl ∈ s.shadowSlots, ∀ o, sl.target = some o → isLiveGc s o) ∧
  (∀ sc ∈ s.stackComps, sc.alive = true → ∀ o ∈ sc.gcEdges, isLiveGc s o) ∧
  (∀ sc ∈ s.stackComps, sc.alive = false → sc.gcEdges = []) ∧
  (∀ g ∈ s.gcObjs, g.dead = false → ∀ o ∈ g.gcEdges, isLiveGc s o) ∧
  (∀ g ∈ s.gcObjs, g.dead = true → g.gcEdges = []) ∧
  (∀ bx ∈ s.boxes, bx.alive = true → ∀ o ∈ bx.gcEdges, isLiveGc s o) ∧
  (∀ bx ∈ s.boxes, bx.alive = false → bx.gcEdges = []) ∧
  (∀ hs ∈ s.handles, hs.state ≠ .free → ∀ o ∈ hs.gcEdges, isLiveGc s o) ∧
  (∀ hs ∈ s.handles, hs.state = .free → hs.gcEdges = [] ∧ hs.owner = none ∧ hs.guardCount = 0)

def BoxOwnerAlive (s : HeapState) : Prop :=
  ∀ (b : BoxId) (bx : UniqueBox), s.boxes[b]? = some bx → bx.alive = true →
    match bx.owner with
    | .stackComp cid => isLiveCompB s cid = true
    | .gcObj gid => isLiveGcB s gid = true
    | .box bid => isLiveBoxB s bid = true ∧ bid ≠ b
    | .handle hid => isActiveHandleB s hid = true

def HandleOwner.toBoxOwner : HandleOwner → BoxOwner
  | .stackComp cid => .stackComp cid
  | .gcObj gid => .gcObj gid
  | .box bid => .box bid

/-- 联合所有权父指针：沿活盒与 Live 主柄向上追溯（止于 Deferred/Free 句柄、GcObj、StackComp）。 -/
def ownerParent (s : HeapState) : BoxOwner → Option BoxOwner
  | .box b =>
      match s.boxes[b]? with
      | some bx => if bx.alive then some bx.owner else none
      | none => none
  | .handle h =>
      match s.handles[h]? with
      | some hs =>
          if hs.state == .live then hs.owner.map HandleOwner.toBoxOwner else none
      | none => none
  | _ => none

def ownerStepsToNone (s : HeapState) : Nat → BoxOwner → Bool
  | 0, _ => false
  | n + 1, node =>
      match ownerParent s node with
      | none => true
      | some p => ownerStepsToNone s n p

def OwnAcyclic (s : HeapState) : Prop :=
  ∀ node : BoxOwner, ownerStepsToNone s (s.boxes.length + s.handles.length + 1) node = true

def BoxAcyclic (s : HeapState) : Prop :=
  ∀ (b : BoxId) (bx : UniqueBox), s.boxes[b]? = some bx → bx.alive = true →
    ∃ h, resolveBoxHost s s.boxes.length bx.owner = some h

def HandleInv (s : HeapState) : Prop :=
  ∀ (h : HandleId) (hs : HandleSlot), s.handles[h]? = some hs →
    match hs.state with
    | .free => hs.owner = none ∧ hs.guardCount = 0 ∧ hs.gcEdges = []
    | .deferred => hs.owner = none
    | .live =>
        match hs.owner with
        | some (.stackComp cid) => isLiveCompB s cid = true
        | some (.gcObj gid) => isLiveGcB s gid = true
        | some (.box bid) => isLiveBoxB s bid = true
        | none => False

structure HeapInv (s : HeapState) : Prop where
  rc : RcConserved s
  edges : EdgesWellFormed s
  boxOwner : BoxOwnerAlive s
  boxAcyclic : BoxAcyclic s
  ownAcyclic : OwnAcyclic s
  handleInv : HandleInv s

/-- 静止安全点前提之一：所有活栈槽与活栈复合均已登记为根（next/03 §3.1 第 6 条）。 -/
def AllLiveRooted (s : HeapState) : Prop :=
  (∀ sl ∈ s.shadowSlots, sl.target ≠ none → sl.rooted = true) ∧
  (∀ sc ∈ s.stackComps, sc.alive = true → sc.rooted = true)

/-- 静止安全点前提之二：析构队列为空（对应 in_finalizer = 0，next/03 §4.2、§6.1 第 2 条、§11 第 6 条）。 -/
def DestroyQueueEmpty (s : HeapState) : Prop :=
  ∀ o, isLiveGc s o → 0 < rcFieldOf s o

-- ============================================================================
-- 5. 追踪配置（单点开关）、归纳可达性与可执行标记器
-- ============================================================================

structure TraceCfg where
  omitShadow : Option SlotId := none
  omitComp : Option CompId := none
  traceLiveHandles : Bool := true
  traceDeferredHandles : Bool := true
  penetrateBoxes : Bool := true
  deriving DecidableEq, BEq, Repr

def TraceCfg.full : TraceCfg := {}
def TraceCfg.noDeferred : TraceCfg := { traceDeferredHandles := false }
def TraceCfg.noHandles : TraceCfg := { traceLiveHandles := false, traceDeferredHandles := false }
def TraceCfg.noBoxes : TraceCfg := { penetrateBoxes := false }
def TraceCfg.omitShadowRoot (sid : SlotId) : TraceCfg := { omitShadow := some sid }
def TraceCfg.omitCompRoot (cid : CompId) : TraceCfg := { omitComp := some cid }

def isShadowRootB (s : HeapState) (cfg : TraceCfg) (sid : SlotId) (o : GcId) : Bool :=
  cfg.omitShadow != some sid &&
  match s.shadowSlots[sid]? with
  | some sl => sl.rooted && (sl.target == some o)
  | none => false

def isCompRootB (s : HeapState) (cfg : TraceCfg) (cid : CompId) : Bool :=
  cfg.omitComp != some cid &&
  match s.stackComps[cid]? with
  | some sc => sc.alive && sc.rooted
  | none => false

def isHandleRootB (s : HeapState) (cfg : TraceCfg) (hid : HandleId) : Bool :=
  match s.handles[hid]? with
  | some hs =>
      match hs.state with
      | .live => cfg.traceLiveHandles
      | .deferred => cfg.traceDeferredHandles
      | .free => false
  | none => false

def boxDirectToGcB (s : HeapState) (cfg : TraceCfg) (host : UltimateHost) (o : GcId) : Bool :=
  cfg.penetrateBoxes &&
  (enumList s.boxes).any (fun p =>
    p.2.alive && (boxUltimateHost s p.1 == some host) && p.2.gcEdges.contains o)

def directRootB (s : HeapState) (cfg : TraceCfg) (o : GcId) : Bool :=
  isLiveGcB s o &&
  ( (List.range s.shadowSlots.length).any (fun sid => isShadowRootB s cfg sid o) ||
    (enumList s.stackComps).any (fun p =>
      isCompRootB s cfg p.1 && (p.2.gcEdges.contains o || boxDirectToGcB s cfg (.stackComp p.1) o)) ||
    (enumList s.handles).any (fun p =>
      isHandleRootB s cfg p.1 && (p.2.gcEdges.contains o || boxDirectToGcB s cfg (.handle p.1) o)) )

def gcStepEdgeB (s : HeapState) (cfg : TraceCfg) (g o : GcId) : Bool :=
  isLiveGcB s g && isLiveGcB s o &&
  match s.gcObjs[g]? with
  | some obj => obj.gcEdges.contains o || boxDirectToGcB s cfg (.gcObj g) o
  | none => false

inductive ReachableUnder (s : HeapState) (cfg : TraceCfg) : GcId → Prop where
  | root {o} : directRootB s cfg o = true → ReachableUnder s cfg o
  | step {g o} : ReachableUnder s cfg g → gcStepEdgeB s cfg g o = true → ReachableUnder s cfg o

abbrev Reachable (s : HeapState) (o : GcId) : Prop := ReachableUnder s .full o

def stepMarkFn (s : HeapState) (cfg : TraceCfg) (m : GcId → Bool) : GcId → Bool :=
  fun o => m o || (List.range s.gcObjs.length).any (fun g => m g && gcStepEdgeB s cfg g o)

def markIter (s : HeapState) (cfg : TraceCfg) : Nat → (GcId → Bool) → (GcId → Bool)
  | 0, m => m
  | k + 1, m => markIter s cfg k (stepMarkFn s cfg m)

/-- 可执行标记集（与定理同源）：从 directRootB 出发沿 gcStepEdgeB 迭代至不动点。 -/
def computeMarkSet (s : HeapState) (cfg : TraceCfg) : GcId → Bool :=
  markIter s cfg s.gcObjs.length (directRootB s cfg)

def isUnmarkedLiveB (s : HeapState) (M' : GcId → Bool) (o : GcId) : Bool :=
  isLiveGcB s o && !(M' o)

def isUnmarkedLive (s : HeapState) (M' : GcId → Bool) (o : GcId) : Prop :=
  isUnmarkedLiveB s M' o = true

-- ----------------------------------------------------------------------------
-- 5.1 computeMarkSet 健全性与完备性证明（countTrue 不动点论证）
-- ----------------------------------------------------------------------------

private theorem isLiveGcB_lt {s : HeapState} {o : GcId} (h : isLiveGcB s o = true) :
    o < s.gcObjs.length := by
  unfold isLiveGcB at h
  cases hget : s.gcObjs[o]? with
  | none => rw [hget] at h; cases h
  | some obj => exact (List.getElem?_eq_some_iff.mp hget).1

private theorem markIter_sound {s : HeapState} {cfg : TraceCfg} {k : Nat} {m : GcId → Bool}
    (hm : ∀ o, m o = true → ReachableUnder s cfg o) :
    ∀ o, markIter s cfg k m o = true → ReachableUnder s cfg o := by
  induction k generalizing m with
  | zero => exact hm
  | succ k ih =>
      apply ih
      intro o ho
      unfold stepMarkFn at ho
      simp only [Bool.or_eq_true, List.any_eq_true, List.mem_range, Bool.and_eq_true] at ho
      rcases ho with hmo | ⟨g, _, hmg, hedge⟩
      · exact hm o hmo
      · exact ReachableUnder.step (hm g hmg) hedge

theorem computeMarkSet_sound (s : HeapState) (cfg : TraceCfg) (o : GcId) :
    computeMarkSet s cfg o = true → ReachableUnder s cfg o :=
  markIter_sound (fun _ h => ReachableUnder.root h) o

private theorem markIter_mono {s : HeapState} {cfg : TraceCfg} {k : Nat} {m : GcId → Bool} {o : GcId}
    (h : m o = true) : markIter s cfg k m o = true := by
  induction k generalizing m with
  | zero => exact h
  | succ k ih =>
      apply ih
      unfold stepMarkFn
      simp [h]

private def countMarked (n : Nat) (m : GcId → Bool) : Nat :=
  ((List.range n).filter m).length

private theorem filter_length_le {α : Type} (p : α → Bool) (xs : List α) :
    (xs.filter p).length ≤ xs.length := by
  induction xs with
  | nil => simp
  | cons x xs ih =>
      simp only [List.filter_cons]
      cases p x <;> simp <;> omega

private theorem filter_length_mono {α : Type} {p q : α → Bool} {xs : List α}
    (hsub : ∀ x ∈ xs, p x = true → q x = true) :
    (xs.filter p).length ≤ (xs.filter q).length := by
  induction xs with
  | nil => simp
  | cons y ys ih =>
      simp only [List.filter_cons]
      have hys := ih (fun z hz => hsub z (by simp [hz]))
      cases hpy : p y
      · cases q y <;> simp <;> omega
      · rw [hsub y (by simp) hpy]; simp; omega

private theorem filter_length_lt_of_strict {α : Type} {p q : α → Bool} {xs : List α} {a : α}
    (hsub : ∀ x ∈ xs, p x = true → q x = true)
    (ha : a ∈ xs) (hpa : p a = false) (hqa : q a = true) :
    (xs.filter p).length < (xs.filter q).length := by
  induction xs with
  | nil => cases ha
  | cons x xs ih =>
      simp only [List.filter_cons]
      cases List.mem_cons.mp ha with
      | inl hax =>
          subst hax
          rw [hpa, hqa]
          simp only [Bool.false_eq_true, ↓reduceIte, List.length_cons]
          have hle : (xs.filter p).length ≤ (xs.filter q).length :=
            filter_length_mono (xs := xs) (fun z hz => hsub z (List.mem_cons_of_mem _ hz))
          omega
      | inr haxs =>
          have hih := ih (fun z hz => hsub z (by simp [hz])) haxs
          have hx := hsub x (by simp)
          cases hpx : p x
          · cases q x <;> simp <;> omega
          · rw [hx hpx]; simp; omega

private theorem filter_const_true {α : Type} (xs : List α) :
    xs.filter (fun _ => true) = xs := by
  induction xs with
  | nil => rfl
  | cons x xs ih => simp [ih]

private theorem any_congr_mem {α : Type} {xs : List α} {p q : α → Bool}
    (h : ∀ x ∈ xs, p x = q x) : xs.any p = xs.any q := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
      simp only [List.any_cons]
      rw [h x (by simp), ih (fun y hy => h y (by simp [hy]))]

private theorem stepMarkFn_ext {s : HeapState} {cfg : TraceCfg} {m1 m2 : GcId → Bool}
    (heq : ∀ x < s.gcObjs.length, m1 x = m2 x) :
    ∀ x < s.gcObjs.length, stepMarkFn s cfg m1 x = stepMarkFn s cfg m2 x := by
  intro x hx
  unfold stepMarkFn
  rw [heq x hx]
  congr 1
  apply any_congr_mem
  intro g hg
  rw [heq g (List.mem_range.mp hg)]

private theorem markIter_ext {s : HeapState} {cfg : TraceCfg} {k : Nat} {m1 m2 : GcId → Bool}
    (heq : ∀ x < s.gcObjs.length, m1 x = m2 x) :
    ∀ x < s.gcObjs.length, markIter s cfg k m1 x = markIter s cfg k m2 x := by
  induction k generalizing m1 m2 with
  | zero => exact heq
  | succ k ih => exact ih (stepMarkFn_ext heq)

private theorem markIter_closed_of_budget {s : HeapState} {cfg : TraceCfg} :
    ∀ k m, s.gcObjs.length ≤ k + countMarked s.gcObjs.length m →
      ∀ g o, markIter s cfg k m g = true → gcStepEdgeB s cfg g o = true →
        markIter s cfg k m o = true := by
  intro k
  induction k with
  | zero =>
      intro m hbud g o _ hedge
      have ho_lt : o < s.gcObjs.length := by
        unfold gcStepEdgeB at hedge
        simp only [Bool.and_eq_true] at hedge
        exact isLiveGcB_lt hedge.1.2
      cases hmo : m o with
      | true => exact hmo
      | false =>
          have hlt : countMarked s.gcObjs.length m < ((List.range s.gcObjs.length).filter (fun _ => true)).length := by
            unfold countMarked
            exact filter_length_lt_of_strict (fun _ _ _ => rfl) (List.mem_range.mpr ho_lt) hmo rfl
          rw [filter_const_true, List.length_range] at hlt
          omega
  | succ k ih =>
      intro m hbud g o hmg hedge
      by_cases hfix : ∀ x < s.gcObjs.length, stepMarkFn s cfg m x = m x
      · have heq : ∀ x < s.gcObjs.length, markIter s cfg (k + 1) m x = m x := by
          intro x hx
          show markIter s cfg k (stepMarkFn s cfg m) x = m x
          rw [markIter_ext hfix x hx]
          clear hmg hedge ih hbud
          induction k with
          | zero => rfl
          | succ k' ihk =>
              show markIter s cfg k' (stepMarkFn s cfg m) x = m x
              rw [markIter_ext hfix x hx]
              exact ihk
        have hg_lt : g < s.gcObjs.length := by
          unfold gcStepEdgeB at hedge; simp only [Bool.and_eq_true] at hedge
          exact isLiveGcB_lt hedge.1.1
        have ho_lt : o < s.gcObjs.length := by
          unfold gcStepEdgeB at hedge; simp only [Bool.and_eq_true] at hedge
          exact isLiveGcB_lt hedge.1.2
        rw [heq g hg_lt] at hmg
        rw [heq o ho_lt]
        rw [← hfix o ho_lt]
        unfold stepMarkFn
        simp only [Bool.or_eq_true, List.any_eq_true, List.mem_range, Bool.and_eq_true]
        right; exact ⟨g, hg_lt, hmg, hedge⟩
      · have hex : ∃ x ∈ List.range s.gcObjs.length, m x = false ∧ stepMarkFn s cfg m x = true := by
          apply Classical.byContradiction
          intro hnone
          apply hfix
          intro x hx
          cases hmx : m x with
          | true => unfold stepMarkFn; simp [hmx]
          | false =>
              cases hst : stepMarkFn s cfg m x with
              | false => rfl
              | true => exact False.elim (hnone ⟨x, List.mem_range.mpr hx, hmx, hst⟩)
        obtain ⟨x, hxmem, hmx, hstx⟩ := hex
        have hinc : countMarked s.gcObjs.length m < countMarked s.gcObjs.length (stepMarkFn s cfg m) := by
          unfold countMarked
          exact filter_length_lt_of_strict
            (fun y _ hmy => by unfold stepMarkFn; simp [hmy]) hxmem hmx hstx
        exact ih (stepMarkFn s cfg m) (by omega) g o hmg hedge

theorem computeMarkSet_complete (s : HeapState) (cfg : TraceCfg) (o : GcId)
    (h : ReachableUnder s cfg o) : computeMarkSet s cfg o = true := by
  induction h with
  | root hroot => exact markIter_mono hroot
  | step _ hedge ih =>
      exact markIter_closed_of_budget s.gcObjs.length (directRootB s cfg) (by omega) _ _ ih hedge

private theorem directRootB_mono_full {s : HeapState} {cfg : TraceCfg} {o : GcId}
    (h : directRootB s cfg o = true) : directRootB s .full o = true := by
  unfold directRootB at h ⊢
  simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true, List.mem_range] at h ⊢
  refine ⟨h.1, ?_⟩
  rcases h.2 with (⟨sid, hsid, hs⟩ | ⟨p, hp, hc, hce⟩) | ⟨p, hp, hh, hhe⟩
  · left; left
    refine ⟨sid, hsid, ?_⟩
    unfold isShadowRootB at hs ⊢
    simp only [TraceCfg.full, Bool.and_eq_true] at hs ⊢
    exact ⟨rfl, hs.2⟩
  · left; right
    refine ⟨p, hp, ?_, ?_⟩
    · unfold isCompRootB at hc ⊢
      simp only [TraceCfg.full, Bool.and_eq_true] at hc ⊢
      exact ⟨rfl, hc.2⟩
    · rcases hce with h1 | h2
      · left; exact h1
      · right
        unfold boxDirectToGcB at h2 ⊢
        simp only [TraceCfg.full, Bool.and_eq_true] at h2 ⊢
        exact ⟨trivial, h2.2⟩
  · right
    refine ⟨p, hp, ?_, ?_⟩
    · unfold isHandleRootB at hh ⊢
      cases hget : s.handles[p.1]? with
      | none => rw [hget] at hh; cases hh
      | some hs =>
          rw [hget] at hh
          cases hst : hs.state <;> simp [hst, TraceCfg.full] at hh ⊢
    · rcases hhe with h1 | h2
      · left; exact h1
      · right
        unfold boxDirectToGcB at h2 ⊢
        simp only [TraceCfg.full, Bool.and_eq_true] at h2 ⊢
        exact ⟨trivial, h2.2⟩

private theorem gcStepEdgeB_mono_full {s : HeapState} {cfg : TraceCfg} {g o : GcId}
    (h : gcStepEdgeB s cfg g o = true) : gcStepEdgeB s .full g o = true := by
  unfold gcStepEdgeB at h ⊢
  simp only [Bool.and_eq_true] at h ⊢
  refine ⟨h.1, ?_⟩
  cases hget : s.gcObjs[g]? with
  | none => rw [hget] at h; cases h.2
  | some obj =>
      rw [hget] at h
      simp only [Bool.or_eq_true] at h ⊢
      rcases h.2 with h1 | h2
      · left; exact h1
      · right
        unfold boxDirectToGcB at h2 ⊢
        simp only [TraceCfg.full, Bool.and_eq_true] at h2 ⊢
        exact ⟨trivial, h2.2⟩

private theorem reachableUnder_mono_full {s : HeapState} {cfg : TraceCfg} {o : GcId}
    (h : ReachableUnder s cfg o) : Reachable s o := by
  induction h with
  | root hr => exact ReachableUnder.root (directRootB_mono_full hr)
  | step _ he ih => exact ReachableUnder.step ih (gcStepEdgeB_mono_full he)

theorem computeMarkSet_sub_reachable (s : HeapState) (cfg : TraceCfg) (o : GcId) :
    computeMarkSet s cfg o = true → Reachable s o :=
  fun h => reachableUnder_mono_full (computeMarkSet_sound s cfg o h)

-- ============================================================================
-- 6. 统一清扫函数（doFallbackSweep = teardownWhiteHandles ∘ detachWhiteEdges）
--    与原子步进语义（Step）
-- ============================================================================

def isBoxInWhite (s : HeapState) (W : GcId → Bool) (b : BoxId) : Bool :=
  isLiveBoxB s b && isBoxOwnedBySet s W b

/-- 阶段三第 4 步（next/03 §6.4）：仅拆 W 及其所属盒的强边并置 W 为 DEAD；
    对存活 u ∈ M 局部减计一次/边；尚未处理 W 对象名下 Live 句柄主柄的原生 teardown。 -/
def detachWhiteEdges (s : HeapState) (M W : GcId → Bool) : HeapState :=
  let gcObjs' := (enumList s.gcObjs).map (fun p =>
    if W p.1 then { dead := true, rcField := 0, gcEdges := [] }
    else if !p.2.dead && M p.1 then { p.2 with rcField := p.2.rcField - internalInDeg s W p.1 }
    else p.2)
  let boxes' := (enumList s.boxes).map (fun p =>
    if isBoxInWhite s W p.1 then { p.2 with alive := false, gcEdges := [] }
    else p.2)
  { s with gcObjs := gcObjs', boxes := boxes' }

/-- 局部调整某个 GcObj 的 rcField（只加不重算入度）。 -/
def incRc (s : HeapState) (o : GcId) : HeapState :=
  match s.gcObjs[o]? with
  | some obj => { s with gcObjs := s.gcObjs.set o { obj with rcField := obj.rcField + 1 } }
  | none => s

/-- 局部减 1 某个 GcObj 的 rcField（只减不重算入度）。 -/
def decRc (s : HeapState) (o : GcId) : HeapState :=
  match s.gcObjs[o]? with
  | some obj => { s with gcObjs := s.gcObjs.set o { obj with rcField := obj.rcField - 1 } }
  | none => s

def decRcList (s : HeapState) : List GcId → HeapState
  | [] => s
  | o :: os => decRcList (decRc s o) os

def hasLiveChildBox (s : HeapState) (ow : BoxOwner) : Bool :=
  s.boxes.any (fun bx => bx.alive && bx.owner == ow)

def hasLiveChildHandle (s : HeapState) (ow : HandleOwner) : Bool :=
  s.handles.any (fun hs => hs.state == .live && hs.owner == some ow)

def reachesTarget (s : HeapState) (target : BoxOwner → Bool) : Nat → BoxOwner → Bool
  | 0, _ => false
  | n + 1, node =>
      if target node then true
      else match ownerParent s node with
        | none => false
        | some p => reachesTarget s target n p

/-- 在所有权子树中执行单步拆卸（由 drainOneZeroStep 与 teardownOneWhiteHandle 严格共用）：
    1. 若子树内有 guardCount > 0 的 Live 主柄，先转为 Deferred 并脱钩 owner；
    2. 否则拆叶子活盒（先逐条减计其 gcEdges，再置 alive := false）；
    3. 否则拆叶子 Live 主柄（先逐条减计其 gcEdges，再置 free）；
    每步严格使 stateMeasure 减 1。 -/
def teardownSubtreeStep (s : HeapState) (target : BoxOwner → Bool) : Option HeapState :=
  let fuel := s.boxes.length + s.handles.length + 1
  let inSub : BoxOwner → Bool := fun node => !target node && reachesTarget s target fuel node
  match (enumList s.handles).find? (fun hp =>
      hp.2.state == .live && hp.2.guardCount > 0 && inSub (.handle hp.1)) with
  | some (h, hs) =>
      some { s with handles := s.handles.set h { hs with state := .deferred, owner := none } }
  | none =>
      match (enumList s.boxes).find? (fun bp =>
          bp.2.alive && inSub (.box bp.1) &&
          !hasLiveChildBox s (.box bp.1) && !hasLiveChildHandle s (.box bp.1)) with
      | some (b, bx) =>
          match bx.gcEdges with
          | c :: rest =>
              let s1 := { s with boxes := s.boxes.set b { bx with gcEdges := rest } }
              some (decRc s1 c)
          | [] =>
              some { s with boxes := s.boxes.set b { bx with alive := false, gcEdges := [] } }
      | none =>
          match (enumList s.handles).find? (fun hp =>
              hp.2.state == .live && hp.2.guardCount == 0 && inSub (.handle hp.1) &&
              !hasLiveChildBox s (.handle hp.1)) with
          | some (h, hs) =>
              match hs.gcEdges with
              | c :: rest =>
                  let s1 := { s with handles := s.handles.set h { hs with gcEdges := rest } }
                  some (decRc s1 c)
              | [] =>
                  some { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
          | none => none

/-- 排空 rcField == 0 的待析构队列（单步燃料迭代，供统一清扫与作用域出口复用）。 -/
def drainOneZeroStep (s : HeapState) : Option HeapState :=
  match (enumList s.gcObjs).find? (fun p => !p.2.dead && p.2.rcField == 0) with
  | none => none
  | some (g, obj) =>
      match obj.gcEdges with
      | c :: rest =>
          let s1 := { s with gcObjs := s.gcObjs.set g { obj with gcEdges := rest } }
          some (decRc s1 c)
      | [] =>
          match teardownSubtreeStep s (fun node => node == .gcObj g) with
          | some s' => some s'
          | none => some { s with gcObjs := s.gcObjs.set g { obj with dead := true, gcEdges := [] } }

def drainCascadeFuel : Nat → HeapState → HeapState
  | 0, s => s
  | k + 1, s =>
      match drainOneZeroStep s with
      | some s' => drainCascadeFuel k s'
      | none => s

def stateMeasure (s : HeapState) : Nat :=
  sumBy (fun g => if !g.dead then g.gcEdges.length + 1 else 0) s.gcObjs +
  sumBy (fun b => if b.alive then b.gcEdges.length + 1 else 0) s.boxes +
  sumBy (fun h => if h.state != .free then h.gcEdges.length + (if h.state == .live then 1 else 0) else 0) s.handles

def cascadeBudget (s : HeapState) : Nat :=
  stateMeasure s + 1

def drainCascade (s : HeapState) : HeapState :=
  drainCascadeFuel (cascadeBudget s) s

def whiteDanglingTarget (s : HeapState) (W : GcId → Bool) : BoxOwner → Bool
  | .gcObj g => W g
  | .box b => !isLiveBoxB s b
  | _ => false

/-- 阶段三第 5 步（原生 teardown 中对原属 W 对象/W 盒名下 Live 主柄及其子树的处置）：
    无存活 guard 则释放其载荷并置 free，有存活 guard 则转 deferred，随后排空级联。 -/
def teardownOneWhiteHandle (s : HeapState) (W : GcId → Bool) : Option HeapState :=
  teardownSubtreeStep s (whiteDanglingTarget s W)

def teardownWhiteHandlesFuel (W : GcId → Bool) : Nat → HeapState → HeapState
  | 0, s => s
  | k + 1, s =>
      match teardownOneWhiteHandle s W with
      | some s' => teardownWhiteHandlesFuel W k s'
      | none => s

/-- 唯一后备清扫变换函数（Step.fallbackSweep 与 runScopeExit 钩子触发收集严格共用本定义）。 -/
def doFallbackSweep (s : HeapState) : HeapState :=
  let M := computeMarkSet s .full
  let W := fun o => isLiveGcB s o && !M o
  let s1 := detachWhiteEdges s M W
  let s2 := teardownWhiteHandlesFuel W (cascadeBudget s1) s1
  drainCascade s2

-- ============================================================================
-- 6.1 持有位置单边写入/移除辅助函数
-- ============================================================================

def addEdgeToLoc (s : HeapState) (loc : PlaceLoc) (o : GcId) : Option HeapState :=
  match loc with
  | .shadow sid =>
      match s.shadowSlots[sid]? with
      | some sl =>
          if sl.target == none then
            some { s with shadowSlots := s.shadowSlots.set sid { sl with target := some o } }
          else none
      | none => none
  | .stackComp cid =>
      match s.stackComps[cid]? with
      | some sc =>
          if sc.alive then
            some { s with stackComps := s.stackComps.set cid { sc with gcEdges := o :: sc.gcEdges } }
          else none
      | none => none
  | .gcObj gid =>
      match s.gcObjs[gid]? with
      | some obj =>
          if !obj.dead then
            some { s with gcObjs := s.gcObjs.set gid { obj with gcEdges := o :: obj.gcEdges } }
          else none
      | none => none
  | .box bid =>
      match s.boxes[bid]? with
      | some bx =>
          if bx.alive then
            some { s with boxes := s.boxes.set bid { bx with gcEdges := o :: bx.gcEdges } }
          else none
      | none => none
  | .handle hid =>
      match s.handles[hid]? with
      | some hs =>
          if hs.state != .free then
            some { s with handles := s.handles.set hid { hs with gcEdges := o :: hs.gcEdges } }
          else none
      | none => none

def removeEdgeFromLoc (s : HeapState) (loc : PlaceLoc) (o : GcId) : Option HeapState :=
  match loc with
  | .shadow sid =>
      match s.shadowSlots[sid]? with
      | some sl =>
          if sl.target == some o then
            some { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } }
          else none
      | none => none
  | .stackComp cid =>
      match s.stackComps[cid]? with
      | some sc =>
          if sc.alive then
            (removeFirst o sc.gcEdges).map (fun rest =>
              { s with stackComps := s.stackComps.set cid { sc with gcEdges := rest } })
          else none
      | none => none
  | .gcObj gid =>
      match s.gcObjs[gid]? with
      | some obj =>
          if !obj.dead then
            (removeFirst o obj.gcEdges).map (fun rest =>
              { s with gcObjs := s.gcObjs.set gid { obj with gcEdges := rest } })
          else none
      | none => none
  | .box bid =>
      match s.boxes[bid]? with
      | some bx =>
          if bx.alive then
            (removeFirst o bx.gcEdges).map (fun rest =>
              { s with boxes := s.boxes.set bid { bx with gcEdges := rest } })
          else none
      | none => none
  | .handle hid =>
      match s.handles[hid]? with
      | some hs =>
          if hs.state != .free then
            (removeFirst o hs.gcEdges).map (fun rest =>
              { s with handles := s.handles.set hid { hs with gcEdges := rest } })
          else none
      | none => none

def isLiveBoxOwnerB (s : HeapState) : BoxOwner → Bool
  | .stackComp cid => isLiveCompB s cid
  | .gcObj gid => isLiveGcB s gid
  | .box bid => isLiveBoxB s bid
  | .handle hid => isActiveHandleB s hid

def isLiveHandleOwnerB (s : HeapState) : HandleOwner → Bool
  | .stackComp cid => isLiveCompB s cid
  | .gcObj gid => isLiveGcB s gid
  | .box bid => isLiveBoxB s bid

/-- 检查某盒 b 是否位于 owner 沿联合所有权父指针的祖先链中（用于 moveBox 保无环）。 -/
def boxInAncestorChain (s : HeapState) (b : BoxId) : Nat → BoxOwner → Bool
  | 0, _ => true
  | n + 1, node =>
      if node == .box b then true
      else match ownerParent s node with
        | none => false
        | some p => boxInAncestorChain s b n p

-- ============================================================================
-- 6.2 原子步进动作全集（每个动作只做局部 rcField 增量）
-- ============================================================================

inductive Action where
  | allocShadowSlot
  | allocStackComp
  | allocGc (loc : PlaceLoc)
  | copyEdge (o : GcId) (loc : PlaceLoc)
  | destroyEdge (loc : PlaceLoc) (o : GcId)
  | cascadeDrainGcEdge (g c : GcId)
  | finishDeadGc (g : GcId)
  | moveOwnEdge (src dst : PlaceLoc) (o : GcId)
  | overwriteEdge (loc : PlaceLoc) (oldO newO : GcId)
  | allocBox (owner : BoxOwner)
  | moveBox (b : BoxId) (newOwner : BoxOwner)
  | drainBoxGcEdge (b : BoxId) (c : GcId)
  | freeEmptyBox (b : BoxId)
  | allocHandle (owner : HandleOwner)
  | acquireGuard (h : HandleId)
  | releaseGuardLive (h : HandleId)
  | dropHandlePrimaryToDeferred (h : HandleId)
  | dropHandlePrimaryDirect (h : HandleId)
  | releaseLastGuardDeferred (h : HandleId)
  | drainHandleGcEdge (h : HandleId) (c : GcId)
  | freeEmptyHandle (h : HandleId)
  | fallbackSweep
  | scopeDropShadow (sid : SlotId)
  | scopeUnrootShadow (sid : SlotId)
  | scopeDropCompEdge (cid : CompId) (o : GcId)
  | scopeFinishComp (cid : CompId)
  | scopeUnrootComp (cid : CompId)
  deriving DecidableEq, BEq, Repr

/-- 原子步进转移关系：所有 rcField 更新均为局部 +1 / -1 / 初始化 1。 -/
inductive Step : HeapState → Action → HeapState → Prop where
  | allocShadowSlot {s} :
      Step s .allocShadowSlot
        { s with shadowSlots := s.shadowSlots ++ [{ target := none, rooted := true }] }
  | allocStackComp {s} :
      Step s .allocStackComp
        { s with stackComps := s.stackComps ++ [{ alive := true, rooted := true, gcEdges := [] }] }
  | allocGc {s loc s1} :
      addEdgeToLoc
        { s with gcObjs := s.gcObjs ++ [{ dead := false, rcField := 1, gcEdges := [] }] }
        loc s.gcObjs.length = some s1 →
      Step s (.allocGc loc) s1
  | copyEdge {s o loc s1} :
      isLiveGc s o →
      addEdgeToLoc s loc o = some s1 →
      Step s (.copyEdge o loc) (incRc s1 o)
  | destroyEdge {s loc o s1} :
      removeEdgeFromLoc s loc o = some s1 →
      Step s (.destroyEdge loc o) (decRc s1 o)
  | cascadeDrainGcEdge {s g obj c rest} :
      s.gcObjs[g]? = some obj →
      obj.dead = false →
      obj.rcField = 0 →
      removeFirst c obj.gcEdges = some rest →
      Step s (.cascadeDrainGcEdge g c)
        (decRc { s with gcObjs := s.gcObjs.set g { obj with gcEdges := rest } } c)
  | finishDeadGc {s g obj} :
      s.gcObjs[g]? = some obj →
      obj.dead = false →
      obj.rcField = 0 →
      obj.gcEdges = [] →
      hasLiveChildBox s (.gcObj g) = false →
      hasLiveChildHandle s (.gcObj g) = false →
      Step s (.finishDeadGc g)
        { s with gcObjs := s.gcObjs.set g { obj with dead := true, gcEdges := [] } }
  | moveOwnEdge {s src dst o s1 s2} :
      removeEdgeFromLoc s src o = some s1 →
      addEdgeToLoc s1 dst o = some s2 →
      Step s (.moveOwnEdge src dst o) s2
  | overwriteEdge {s loc oldO newO s1 s2} :
      isLiveGc s newO →
      removeEdgeFromLoc (incRc s newO) loc oldO = some s1 →
      addEdgeToLoc s1 loc newO = some s2 →
      Step s (.overwriteEdge loc oldO newO) (decRc s2 oldO)
  | allocBox {s owner} :
      isLiveBoxOwnerB s owner = true →
      Step s (.allocBox owner)
        { s with boxes := s.boxes ++ [{ alive := true, owner := owner, gcEdges := [] }] }
  | moveBox {s b bx newOwner} :
      s.boxes[b]? = some bx →
      bx.alive = true →
      isLiveBoxOwnerB s newOwner = true →
      boxInAncestorChain s b (s.boxes.length + s.handles.length + 1) newOwner = false →
      Step s (.moveBox b newOwner)
        { s with boxes := s.boxes.set b { bx with owner := newOwner } }
  | drainBoxGcEdge {s b bx c rest} :
      s.boxes[b]? = some bx →
      bx.alive = true →
      removeFirst c bx.gcEdges = some rest →
      Step s (.drainBoxGcEdge b c)
        (decRc { s with boxes := s.boxes.set b { bx with gcEdges := rest } } c)
  | freeEmptyBox {s b bx} :
      s.boxes[b]? = some bx →
      bx.alive = true →
      bx.gcEdges = [] →
      hasLiveChildBox s (.box b) = false →
      hasLiveChildHandle s (.box b) = false →
      Step s (.freeEmptyBox b)
        { s with boxes := s.boxes.set b { bx with alive := false, gcEdges := [] } }
  | allocHandle {s owner} :
      isLiveHandleOwnerB s owner = true →
      Step s (.allocHandle owner)
        { s with handles := s.handles ++ [{ state := .live, owner := some owner, guardCount := 0, gcEdges := [] }] }
  | acquireGuard {s h hs} :
      s.handles[h]? = some hs →
      hs.state = .live →
      Step s (.acquireGuard h)
        { s with handles := s.handles.set h { hs with guardCount := hs.guardCount + 1 } }
  | releaseGuardLive {s h hs n} :
      s.handles[h]? = some hs →
      hs.state = .live →
      hs.guardCount = n + 1 →
      Step s (.releaseGuardLive h)
        { s with handles := s.handles.set h { hs with guardCount := n } }
  | dropHandlePrimaryToDeferred {s h hs} :
      s.handles[h]? = some hs →
      hs.state = .live →
      0 < hs.guardCount →
      Step s (.dropHandlePrimaryToDeferred h)
        { s with handles := s.handles.set h { hs with state := .deferred, owner := none } }
  | dropHandlePrimaryDirect {s h hs} :
      s.handles[h]? = some hs →
      hs.state = .live →
      hs.guardCount = 0 →
      hs.gcEdges = [] →
      hasLiveChildBox s (.handle h) = false →
      Step s (.dropHandlePrimaryDirect h)
        { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
  | releaseLastGuardDeferred {s h hs} :
      s.handles[h]? = some hs →
      hs.state = .deferred →
      hs.guardCount = 1 →
      hs.gcEdges = [] →
      hasLiveChildBox s (.handle h) = false →
      Step s (.releaseLastGuardDeferred h)
        { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
  | drainHandleGcEdge {s h hs c rest} :
      s.handles[h]? = some hs →
      hs.state ≠ .free →
      removeFirst c hs.gcEdges = some rest →
      Step s (.drainHandleGcEdge h c)
        (decRc { s with handles := s.handles.set h { hs with gcEdges := rest } } c)
  | freeEmptyHandle {s h hs} :
      s.handles[h]? = some hs →
      hs.state ≠ .free →
      hs.gcEdges = [] →
      hasLiveChildBox s (.handle h) = false →
      Step s (.freeEmptyHandle h)
        { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
  | fallbackSweep {s} :
      AllLiveRooted s →
      DestroyQueueEmpty s →
      Step s .fallbackSweep (doFallbackSweep s)
  | scopeDropShadow {s sid sl o} :
      s.shadowSlots[sid]? = some sl →
      sl.target = some o →
      Step s (.scopeDropShadow sid)
        (decRc { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } } o)
  | scopeUnrootShadow {s sid sl} :
      s.shadowSlots[sid]? = some sl →
      Step s (.scopeUnrootShadow sid)
        { s with shadowSlots := s.shadowSlots.set sid { sl with rooted := false } }
  | scopeDropCompEdge {s cid sc o rest} :
      s.stackComps[cid]? = some sc →
      sc.alive = true →
      removeFirst o sc.gcEdges = some rest →
      Step s (.scopeDropCompEdge cid o)
        (decRc { s with stackComps := s.stackComps.set cid { sc with gcEdges := rest } } o)
  | scopeFinishComp {s cid sc} :
      s.stackComps[cid]? = some sc →
      sc.alive = true →
      sc.gcEdges = [] →
      hasLiveChildBox s (.stackComp cid) = false →
      hasLiveChildHandle s (.stackComp cid) = false →
      Step s (.scopeFinishComp cid)
        { s with stackComps := s.stackComps.set cid { sc with alive := false, gcEdges := [] } }
  | scopeUnrootComp {s cid sc} :
      s.stackComps[cid]? = some sc →
      Step s (.scopeUnrootComp cid)
        { s with stackComps := s.stackComps.set cid { sc with rooted := false } }

inductive ReachableState : HeapState → Prop where
  | init : ReachableState HeapState.empty
  | step {s a s'} : ReachableState s → Step s a s' → ReachableState s'

-- ============================================================================
-- 7. 定理 ② 核心图论证明（基于 HeapInv + AllLiveRooted，供 ① 清扫分支与 ② 共用）
-- ============================================================================

private theorem sumBy_pos_of_mem {α : Type} {f : α → Nat} {xs : List α} {x : α}
    (hx : x ∈ xs) (hf : 0 < f x) : 0 < sumBy f xs := by
  induction xs with
  | nil => cases hx
  | cons y ys ih =>
      simp only [sumBy]
      cases List.mem_cons.mp hx with
      | inl hxy => subst hxy; omega
      | inr hys => have := ih hys; omega

private theorem resolveBoxHost_live {s : HeapState} :
    ∀ {k ow host}, resolveBoxHost s k ow = some host →
      match host with
      | .stackComp cid => isLiveCompB s cid = true
      | .gcObj gid => isLiveGcB s gid = true
      | .handle hid => isActiveHandleB s hid = true := by
  intro k
  induction k with
  | zero => intro _ _ h; cases h
  | succ k ih =>
      intro ow host h
      cases ow with
      | stackComp cid =>
          simp only [resolveBoxHost] at h
          split at h
          · cases h; assumption
          · cases h
      | gcObj gid =>
          simp only [resolveBoxHost] at h
          split at h
          · cases h; assumption
          · cases h
      | handle hid =>
          simp only [resolveBoxHost] at h
          split at h
          · cases h; assumption
          · cases h
      | box bid =>
          simp only [resolveBoxHost] at h
          cases hget : s.boxes[bid]? with
          | none => rw [hget] at h; cases h
          | some bx =>
              rw [hget] at h
              cases hal : bx.alive with
              | false => simp [hal] at h
              | true => simp [hal] at h; exact ih h

private theorem externalInDeg_eq_zero_of_unreach
    {s : HeapState} (hInv : HeapInv s) (hRoot : AllLiveRooted s)
    (M' : GcId → Bool)
    (hSub : ∀ g, M' g = true → Reachable s g)
    {o : GcId} (hoLive : isLiveGc s o) (hoUnreach : ¬ Reachable s o) :
    externalInDeg s (isUnmarkedLiveB s M') o = 0 := by
  unfold externalInDeg
  -- 1. shadowInDeg = 0
  have hSh : shadowInDeg s o = 0 := by
    unfold shadowInDeg
    rw [sumBy_zero_iff]
    intro sl hsl
    unfold countOpt
    cases ht : sl.target with
    | none => rfl
    | some x =>
        by_cases hxo : x = o
        · subst hxo
          exfalso; apply hoUnreach
          obtain ⟨sid, hsid_lt, hsid_get⟩ := List.getElem_of_mem hsl
          have hrooted : sl.rooted = true := hRoot.1 sl hsl (by simp [ht])
          apply ReachableUnder.root
          unfold directRootB
          simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true, List.mem_range]
          refine ⟨hoLive, Or.inl (Or.inl ⟨sid, hsid_lt, ?_⟩)⟩
          unfold isShadowRootB
          simp [TraceCfg.full, List.getElem?_eq_getElem hsid_lt, hsid_get, hrooted, ht]
        · simp [hxo]
  -- 2. stackCompInDeg = 0
  have hSc : stackCompInDeg s o = 0 := by
    unfold stackCompInDeg
    rw [sumBy_zero_iff]
    intro sc hsc
    cases hal : sc.alive with
    | false => rfl
    | true =>
        simp only [↓reduceIte]
        apply Classical.byContradiction
        intro hne
        have hpos : 0 < sc.gcEdges.count o := Nat.pos_of_ne_zero hne
        have hmem : o ∈ sc.gcEdges := List.count_pos_iff.mp hpos
        apply hoUnreach
        obtain ⟨cid, hcid_lt, hcid_get⟩ := List.getElem_of_mem hsc
        have hrooted : sc.rooted = true := hRoot.2 sc hsc hal
        apply ReachableUnder.root
        unfold directRootB
        simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true]
        refine ⟨hoLive, Or.inl (Or.inr ⟨(cid, sc), ?_, ?_, Or.inl ?_⟩)⟩
        · rw [mem_enumList_iff, List.getElem?_eq_getElem hcid_lt, hcid_get]
        · unfold isCompRootB
          simp [TraceCfg.full, List.getElem?_eq_getElem hcid_lt, hcid_get, hal, hrooted]
        · exact List.contains_iff_mem.mpr hmem
  -- 3. handleInDeg = 0
  have hHd : handleInDeg s o = 0 := by
    unfold handleInDeg
    rw [sumBy_zero_iff]
    intro hs hhs
    cases hst : hs.state with
    | free => rfl
    | live =>
        simp only [bne_iff_ne, ne_eq, reduceCtorEq, not_false_eq_true, ↓reduceIte]
        apply Classical.byContradiction
        intro hne
        have hmem : o ∈ hs.gcEdges := List.count_pos_iff.mp (Nat.pos_of_ne_zero hne)
        apply hoUnreach
        obtain ⟨hid, hhid_lt, hhid_get⟩ := List.getElem_of_mem hhs
        apply ReachableUnder.root
        unfold directRootB
        simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true]
        refine ⟨hoLive, Or.inr ⟨(hid, hs), ?_, ?_, Or.inl ?_⟩⟩
        · rw [mem_enumList_iff, List.getElem?_eq_getElem hhid_lt, hhid_get]
        · unfold isHandleRootB
          simp [TraceCfg.full, List.getElem?_eq_getElem hhid_lt, hhid_get, hst]
        · exact List.contains_iff_mem.mpr hmem
    | deferred =>
        simp only [bne_iff_ne, ne_eq, reduceCtorEq, not_false_eq_true, ↓reduceIte]
        apply Classical.byContradiction
        intro hne
        have hmem : o ∈ hs.gcEdges := List.count_pos_iff.mp (Nat.pos_of_ne_zero hne)
        apply hoUnreach
        obtain ⟨hid, hhid_lt, hhid_get⟩ := List.getElem_of_mem hhs
        apply ReachableUnder.root
        unfold directRootB
        simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true]
        refine ⟨hoLive, Or.inr ⟨(hid, hs), ?_, ?_, Or.inl ?_⟩⟩
        · rw [mem_enumList_iff, List.getElem?_eq_getElem hhid_lt, hhid_get]
        · unfold isHandleRootB
          simp [TraceCfg.full, List.getElem?_eq_getElem hhid_lt, hhid_get, hst]
        · exact List.contains_iff_mem.mpr hmem
  -- 4. marked GcObj edges = 0 (USES hSub: M' ⊆ Reach!)
  have hGc : sumBy (fun p : Nat × GcObj =>
      if !p.2.dead && !(isUnmarkedLiveB s M' p.1) then p.2.gcEdges.count o else 0) (enumList s.gcObjs) = 0 := by
    rw [sumBy_zero_iff]
    intro p hp
    have hget : s.gcObjs[p.1]? = some p.2 := mem_enumList_iff.mp hp
    cases hdead : p.2.dead with
    | true => rfl
    | false =>
        have hpLive : isLiveGcB s p.1 = true := by unfold isLiveGcB; simp [hget, hdead]
        cases hmp : M' p.1 with
        | false =>
            have hu : isUnmarkedLiveB s M' p.1 = true := by
              unfold isUnmarkedLiveB; rw [hpLive, hmp]; rfl
            simp [hu]
        | true =>
            have hu : isUnmarkedLiveB s M' p.1 = false := by
              unfold isUnmarkedLiveB; rw [hpLive, hmp]; rfl
            simp only [hu, Bool.not_false, Bool.and_self, ↓reduceIte]
            apply Classical.byContradiction
            intro hne
            have hmem : o ∈ p.2.gcEdges := List.count_pos_iff.mp (Nat.pos_of_ne_zero hne)
            apply hoUnreach
            apply ReachableUnder.step (hSub p.1 hmp)
            have hoLiveB : isLiveGcB s o = true := hoLive
            unfold gcStepEdgeB
            simp [hpLive, hoLiveB, hget, hmem]
  -- 5. boxes not owned by U' = 0 (owned by stackComp / handle / marked GcObj)
  have hBx : sumBy (fun p : Nat × UniqueBox =>
      if p.2.alive && !(isBoxOwnedBySet s (isUnmarkedLiveB s M') p.1) then p.2.gcEdges.count o else 0) (enumList s.boxes) = 0 := by
    rw [sumBy_zero_iff]
    intro p hp
    have hget : s.boxes[p.1]? = some p.2 := mem_enumList_iff.mp hp
    cases hal : p.2.alive with
    | false => rfl
    | true =>
        cases hown : isBoxOwnedBySet s (isUnmarkedLiveB s M') p.1 with
        | true => simp
        | false =>
            simp only [Bool.not_false, Bool.and_self, ↓reduceIte]
            apply Classical.byContradiction
            intro hne
            have hmem : o ∈ p.2.gcEdges := List.count_pos_iff.mp (Nat.pos_of_ne_zero hne)
            obtain ⟨host, hhost_res⟩ := hInv.boxAcyclic p.1 p.2 hget hal
            have hult : boxUltimateHost s p.1 = some host := by
              unfold boxUltimateHost; simp [hget, hal, hhost_res]
            have hhost_live := resolveBoxHost_live hhost_res
            have hboxDir : boxDirectToGcB s .full host o = true := by
              unfold boxDirectToGcB
              simp only [TraceCfg.full, Bool.true_and, List.any_eq_true]
              exact ⟨p, hp, by simp [hal, hult, hmem]⟩
            apply hoUnreach
            cases host with
            | stackComp cid =>
                simp only at hhost_live
                unfold isLiveCompB at hhost_live
                cases hsc_get : s.stackComps[cid]? with
                | none => rw [hsc_get] at hhost_live; cases hhost_live
                | some sc =>
                    rw [hsc_get] at hhost_live
                    have hsc_mem : sc ∈ s.stackComps := List.mem_of_getElem? hsc_get
                    have hrooted : sc.rooted = true := hRoot.2 sc hsc_mem hhost_live
                    apply ReachableUnder.root
                    unfold directRootB
                    simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true]
                    refine ⟨hoLive, Or.inl (Or.inr ⟨(cid, sc), mem_enumList_iff.mpr hsc_get, ?_, Or.inr hboxDir⟩)⟩
                    unfold isCompRootB; simp [TraceCfg.full, hsc_get, hhost_live, hrooted]
            | handle hid =>
                simp only at hhost_live
                unfold isActiveHandleB at hhost_live
                cases hhs_get : s.handles[hid]? with
                | none => rw [hhs_get] at hhost_live; cases hhost_live
                | some hs =>
                    rw [hhs_get] at hhost_live
                    apply ReachableUnder.root
                    unfold directRootB
                    simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true]
                    refine ⟨hoLive, Or.inr ⟨(hid, hs), mem_enumList_iff.mpr hhs_get, ?_, Or.inr hboxDir⟩⟩
                    unfold isHandleRootB; rw [hhs_get]
                    cases hst : hs.state <;> simp [hst, TraceCfg.full] at hhost_live ⊢
            | gcObj gid =>
                simp only at hhost_live
                unfold isBoxOwnedBySet at hown
                rw [hult] at hown
                have hmg : M' gid = true := by
                  simp only [isUnmarkedLiveB, hhost_live, Bool.true_and] at hown
                  cases hmg' : M' gid <;> simp [hmg'] at hown ⊢
                have hgLive : isLiveGcB s gid = true := hhost_live
                unfold isLiveGcB at hhost_live
                cases hgc_get : s.gcObjs[gid]? with
                | none => rw [hgc_get] at hhost_live; cases hhost_live
                | some gobj =>
                    have hoLiveB : isLiveGcB s o = true := hoLive
                    apply ReachableUnder.step (hSub gid hmg)
                    unfold gcStepEdgeB
                    simp [hgLive, hoLiveB, hgc_get, hboxDir]
  omega

private theorem externalInDeg_pos_of_directRoot
    {s : HeapState} (U : GcId → Bool) {o : GcId}
    (hr : directRootB s .full o = true) :
    0 < externalInDeg s U o := by
  unfold directRootB at hr
  simp only [Bool.and_eq_true, Bool.or_eq_true, List.any_eq_true, List.mem_range] at hr
  unfold externalInDeg
  rcases hr.2 with (⟨sid, hsid_lt, hsh⟩ | ⟨p, hp, hc, hce⟩) | ⟨p, hp, hh, hhe⟩
  · -- shadow root
    unfold isShadowRootB at hsh
    simp only [TraceCfg.full, Bool.and_eq_true] at hsh
    cases hget : s.shadowSlots[sid]? with
    | none => rw [hget] at hsh; cases hsh.2
    | some sl =>
        rw [hget] at hsh
        simp only [Bool.and_eq_true] at hsh
        have hmem : sl ∈ s.shadowSlots := List.mem_of_getElem? hget
        have hpos : 0 < shadowInDeg s o :=
          sumBy_pos_of_mem hmem (by unfold countOpt; rw [hsh.2.2]; decide)
        omega
  · -- stackComp root (direct or via box)
    unfold isCompRootB at hc
    simp only [TraceCfg.full, Bool.and_eq_true] at hc
    cases hget : s.stackComps[p.1]? with
    | none => rw [hget] at hc; cases hc.2
    | some sc =>
        rw [hget] at hc
        have hpeq : p.2 = sc := by
          have := mem_enumList_iff.mp hp
          rw [hget] at this; cases this; rfl
        rcases hce with hdir | hbx
        · have hmem : o ∈ sc.gcEdges := List.contains_iff_mem.mp (hpeq ▸ hdir)
          have hsc_mem : sc ∈ s.stackComps := List.mem_of_getElem? hget
          have hcnt : 0 < sc.gcEdges.count o := List.count_pos_iff.mpr hmem
          have hal : sc.alive = true := (Bool.and_eq_true _ _).mp hc.2 |>.1
          have hpos : 0 < stackCompInDeg s o :=
            sumBy_pos_of_mem hsc_mem (by simp [hal, hcnt])
          omega
        · unfold boxDirectToGcB at hbx
          simp only [TraceCfg.full, Bool.true_and, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hbx
          obtain ⟨bp, hbp, ⟨hbal, hult⟩, hbmem⟩ := hbx
          have hcnt : 0 < bp.2.gcEdges.count o := List.count_pos_iff.mpr (List.contains_iff_mem.mp hbmem)
          have hnotU : isBoxOwnedBySet s U bp.1 = false := by
            unfold isBoxOwnedBySet; rw [hult]
          have hpos : 0 < sumBy (fun q : Nat × UniqueBox =>
              if q.2.alive && !(isBoxOwnedBySet s U q.1) then q.2.gcEdges.count o else 0) (enumList s.boxes) :=
            sumBy_pos_of_mem hbp (by simp [hbal, hnotU, hcnt])
          omega
  · -- handle root (Live or Deferred, direct or via box)
    unfold isHandleRootB at hh
    cases hget : s.handles[p.1]? with
    | none => rw [hget] at hh; cases hh
    | some hs =>
        rw [hget] at hh
        have hpeq : p.2 = hs := by
          have := mem_enumList_iff.mp hp
          rw [hget] at this; cases this; rfl
        have hne_free : (hs.state != .free) = true := by
          cases hst : hs.state <;> simp [hst] at hh ⊢
        rcases hhe with hdir | hbx
        · have hmem : o ∈ hs.gcEdges := List.contains_iff_mem.mp (hpeq ▸ hdir)
          have hhs_mem : hs ∈ s.handles := List.mem_of_getElem? hget
          have hcnt : 0 < hs.gcEdges.count o := List.count_pos_iff.mpr hmem
          have hpos : 0 < handleInDeg s o :=
            sumBy_pos_of_mem hhs_mem (by simp [hne_free, hcnt])
          omega
        · unfold boxDirectToGcB at hbx
          simp only [TraceCfg.full, Bool.true_and, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hbx
          obtain ⟨bp, hbp, ⟨hbal, hult⟩, hbmem⟩ := hbx
          have hcnt : 0 < bp.2.gcEdges.count o := List.count_pos_iff.mpr (List.contains_iff_mem.mp hbmem)
          have hnotU : isBoxOwnedBySet s U bp.1 = false := by
            unfold isBoxOwnedBySet; rw [hult]
          have hpos : 0 < sumBy (fun q : Nat × UniqueBox =>
              if q.2.alive && !(isBoxOwnedBySet s U q.1) then q.2.gcEdges.count o else 0) (enumList s.boxes) :=
            sumBy_pos_of_mem hbp (by simp [hbal, hnotU, hcnt])
          omega

private theorem externalInDeg_pos_of_gcStep
    {s : HeapState} (U : GcId → Bool) {g o : GcId}
    (hgNotU : U g = false) (hedge : gcStepEdgeB s .full g o = true) :
    0 < externalInDeg s U o := by
  unfold gcStepEdgeB at hedge
  simp only [Bool.and_eq_true] at hedge
  cases hget : s.gcObjs[g]? with
  | none => rw [hget] at hedge; cases hedge.2
  | some gobj =>
      rw [hget] at hedge
      have hgDead : gobj.dead = false := by
        have h1 := hedge.1.1; unfold isLiveGcB at h1; rw [hget] at h1
        cases hd : gobj.dead <;> simp [hd] at h1 ⊢
      simp only [Bool.or_eq_true] at hedge
      unfold externalInDeg
      rcases hedge.2 with hdir | hbx
      · have hcnt : 0 < gobj.gcEdges.count o := List.count_pos_iff.mpr (List.contains_iff_mem.mp hdir)
        have hpos : 0 < sumBy (fun p : Nat × GcObj =>
            if !p.2.dead && !(U p.1) then p.2.gcEdges.count o else 0) (enumList s.gcObjs) :=
          sumBy_pos_of_mem (mem_enumList_iff.mpr hget) (by simp [hgDead, hgNotU, hcnt])
        omega
      · unfold boxDirectToGcB at hbx
        simp only [TraceCfg.full, Bool.true_and, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hbx
        obtain ⟨bp, hbp, ⟨hbal, hult⟩, hbmem⟩ := hbx
        have hcnt : 0 < bp.2.gcEdges.count o := List.count_pos_iff.mpr (List.contains_iff_mem.mp hbmem)
        have hnotU : isBoxOwnedBySet s U bp.1 = false := by
          unfold isBoxOwnedBySet; rw [hult]; exact hgNotU
        have hpos : 0 < sumBy (fun q : Nat × UniqueBox =>
            if q.2.alive && !(isBoxOwnedBySet s U q.1) then q.2.gcEdges.count o else 0) (enumList s.boxes) :=
          sumBy_pos_of_mem hbp (by simp [hbal, hnotU, hcnt])
        omega

/-- 沿可达路径定位首个进入 U' 的跨界节点，证其外部入边严格为正。 -/
private theorem exists_strict_imbalance_of_reachable_in_U
    {s : HeapState} (hInv : HeapInv s)
    (M' : GcId → Bool) {x : GcId}
    (hxReach : Reachable s x) (hxU : isUnmarkedLive s M' x) :
    ∃ o, isUnmarkedLive s M' o ∧ internalInDeg s (isUnmarkedLiveB s M') o < rcFieldOf s o := by
  induction hxReach with
  | @root o hr =>
      have hpos := externalInDeg_pos_of_directRoot (isUnmarkedLiveB s M') hr
      have hoLive : isLiveGc s o := by
        unfold isUnmarkedLive isUnmarkedLiveB at hxU
        exact (Bool.and_eq_true _ _).mp hxU |>.1
      have hrc := hInv.rc o hoLive
      have hpart := totalInDeg_eq_ext_add_int s (isUnmarkedLiveB s M') o
      exact ⟨o, hxU, by omega⟩
  | @step g o hgReach hedge ih =>
      cases hgU : isUnmarkedLiveB s M' g with
      | true => exact ih hgU
      | false =>
          have hpos := externalInDeg_pos_of_gcStep (isUnmarkedLiveB s M') hgU hedge
          have hoLive : isLiveGc s o := by
            unfold isUnmarkedLive isUnmarkedLiveB at hxU
            exact (Bool.and_eq_true _ _).mp hxU |>.1
          have hrc := hInv.rc o hoLive
          have hpart := totalInDeg_eq_ext_add_int s (isUnmarkedLiveB s M') o
          exact ⟨o, hxU, by omega⟩

private theorem audit_equation_of_heapInv
    {s : HeapState} (hInv : HeapInv s) (hRoot : AllLiveRooted s)
    (M' : GcId → Bool)
    (hSub : ∀ g, M' g = true → Reachable s g) :
    (∀ o, isUnmarkedLive s M' o →
        rcFieldOf s o = internalInDeg s (isUnmarkedLiveB s M') o)
      ↔ (∀ o, isUnmarkedLive s M' o → ¬ Reachable s o) := by
  constructor
  · intro hbal o hoU hoReach
    obtain ⟨w, hwU, hwLt⟩ := exists_strict_imbalance_of_reachable_in_U hInv M' hoReach hoU
    have heq := hbal w hwU
    omega
  · intro hunreach o hoU
    have hoLive : isLiveGc s o := by
      unfold isUnmarkedLive isUnmarkedLiveB at hoU
      exact (Bool.and_eq_true _ _).mp hoU |>.1
    have hrc := hInv.rc o hoLive
    have hpart := totalInDeg_eq_ext_add_int s (isUnmarkedLiveB s M') o
    have hext := externalInDeg_eq_zero_of_unreach hInv hRoot M' hSub hoLive (hunreach o hoU)
    omega

/-- 拆完 W 边后（处理 W 对象名下 Live 句柄主柄之前），任一存活 u ∈ M 仍有 rc ≥ 1（next/03 §6.4 第 4 条）。 -/
private theorem detachWhiteEdges_surviving_rc_pos_of_heapInv
    {s : HeapState} (hInv : HeapInv s) {u : GcId}
    (huReach : Reachable s u) :
    let M := computeMarkSet s .full
    let W := fun o => isLiveGcB s o && !M o
    0 < rcFieldOf (detachWhiteEdges s M W) u := by
  intro M W
  have huM : M u = true := computeMarkSet_complete s .full u huReach
  have huLive : isLiveGcB s u = true := by
    cases huReach with
    | root hr => unfold directRootB at hr; exact (Bool.and_eq_true _ _).mp hr |>.1
    | step _ he => unfold gcStepEdgeB at he; exact (Bool.and_eq_true _ _).mp ((Bool.and_eq_true _ _).mp he).1 |>.2
  have huW : W u = false := by simp [W, huLive, huM]
  have hextPos : 0 < externalInDeg s W u := by
    cases huReach with
    | root hr => exact externalInDeg_pos_of_directRoot W hr
    | @step g _ hgReach hedge =>
        have hgM : M g = true := computeMarkSet_complete s .full g hgReach
        have hgW : W g = false := by simp [W, hgM]
        exact externalInDeg_pos_of_gcStep W hgW hedge
  have hrc := hInv.rc u huLive
  have hpart := totalInDeg_eq_ext_add_int s W u
  have hu_lt : u < s.gcObjs.length := isLiveGcB_lt huLive
  cases hget : s.gcObjs[u]? with
  | none => rw [List.getElem?_eq_getElem hu_lt] at hget; cases hget
  | some uobj =>
      have huDead : uobj.dead = false := by
        unfold isLiveGcB at huLive; rw [hget] at huLive
        cases hd : uobj.dead <;> simp [hd] at huLive ⊢
      have hrc_u : rcFieldOf s u = uobj.rcField := by unfold rcFieldOf; rw [hget]
      -- Show (detachWhiteEdges s M W).gcObjs[u]? = some { uobj with rcField := uobj.rcField - internalInDeg s W u }
      have henum_get : (enumList s.gcObjs)[u]? = some (u, uobj) := by
        have hlen : (enumList s.gcObjs).length = s.gcObjs.length := by
          have : ∀ k (xs : List GcObj), (enumFrom k xs).length = xs.length := by
            intro k xs; induction xs generalizing k with
            | nil => rfl | cons _ _ ih => simp [enumFrom, ih]
          exact this 0 s.gcObjs
        have hgetE : ∀ k (xs : List GcObj) i, (enumFrom k xs)[i]? = (xs[i]?).map (fun x => (k + i, x)) := by
          intro k xs; induction xs generalizing k with
          | nil => intro i; simp [enumFrom]
          | cons y ys ih =>
              intro i; cases i with
              | zero => simp [enumFrom]
              | succ i =>
                  simp only [enumFrom, List.getElem?_cons_succ, ih (k + 1) i]
                  have : k + 1 + i = k + (i + 1) := by omega
                  rw [this]
        have := hgetE 0 s.gcObjs u
        rw [hget] at this; simpa [enumList] using this
      unfold rcFieldOf detachWhiteEdges
      simp only [List.getElem?_map, henum_get, Option.map_some, huW, Bool.false_eq_true, ↓reduceIte,
        huDead, Bool.not_false, huM, Bool.and_self]
      omega

-- ============================================================================
-- 8. 定理 ①：步进守恒（step_preserves_heapInv 与 rc_step_preserves_cross_domain_indegree）
-- ============================================================================

private theorem enumFrom_getElem? {α : Type} (k : Nat) (xs : List α) (i : Nat) :
    (enumFrom k xs)[i]? = (xs[i]?).map (fun x => (k + i, x)) := by
  induction xs generalizing k i with
  | nil => simp [enumFrom]
  | cons y ys ih =>
      cases i with
      | zero => simp [enumFrom]
      | succ i =>
          simp only [enumFrom, List.getElem?_cons_succ, ih (k + 1) i]
          have : k + 1 + i = k + (i + 1) := by omega
          rw [this]

private theorem enumList_getElem? {α : Type} (xs : List α) (i : Nat) :
    (enumList xs)[i]? = (xs[i]?).map (fun x => (i, x)) := by
  simpa [enumList] using enumFrom_getElem? 0 xs i

private theorem enumFrom_length {α : Type} (k : Nat) (xs : List α) :
    (enumFrom k xs).length = xs.length := by
  induction xs generalizing k with
  | nil => rfl
  | cons _ _ ih => simp [enumFrom, ih]

private theorem enumList_length {α : Type} (xs : List α) :
    (enumList xs).length = xs.length :=
  enumFrom_length 0 xs

private theorem mem_of_set {α : Type} {xs : List α} {i : Nat} {v x : α}
    (hx : x ∈ xs.set i v) : x = v ∨ x ∈ xs := by
  induction xs generalizing i with
  | nil => simp at hx
  | cons y ys ih =>
      cases i with
      | zero =>
          simp only [List.set_cons_zero, List.mem_cons] at hx
          rcases hx with rfl | hys
          · exact Or.inl rfl
          · exact Or.inr (List.mem_cons_of_mem _ hys)
      | succ i =>
          simp only [List.set_cons_succ, List.mem_cons] at hx
          rcases hx with rfl | hys
          · exact Or.inr List.mem_cons_self
          · rcases ih hys with rfl | hmem
            · exact Or.inl rfl
            · exact Or.inr (List.mem_cons_of_mem _ hmem)

private theorem getElem?_set_eq {α : Type} {xs : List α} {i : Nat} {v : α}
    (hi : i < xs.length) : (xs.set i v)[i]? = some v := by
  rw [List.getElem?_set_self hi]

private theorem getElem?_set_ne {α : Type} {xs : List α} {i j : Nat} {v : α}
    (hne : j ≠ i) : (xs.set i v)[j]? = xs[j]? := by
  rw [List.getElem?_set_ne (Ne.symm hne)]

private theorem resolveBoxHost_congr {s1 s2 : HeapState}
    (hComp : ∀ c, isLiveCompB s1 c = isLiveCompB s2 c)
    (hGc : ∀ g, isLiveGcB s1 g = isLiveGcB s2 g)
    (hHd : ∀ h, isActiveHandleB s1 h = isActiveHandleB s2 h)
    (hBx : ∀ b : BoxId, s1.boxes[b]? = s2.boxes[b]?) :
    ∀ k ow, resolveBoxHost s1 k ow = resolveBoxHost s2 k ow := by
  intro k
  induction k with
  | zero => intro _; rfl
  | succ k ih =>
      intro ow
      cases ow with
      | stackComp cid => simp [resolveBoxHost, hComp]
      | gcObj gid => simp [resolveBoxHost, hGc]
      | handle hid => simp [resolveBoxHost, hHd]
      | box bid =>
          simp only [resolveBoxHost, hBx]
          cases s2.boxes[bid]? with
          | none => rfl
          | some bx =>
              simp only
              cases bx.alive with
              | false => rfl
              | true => simp [ih bx.owner]

private theorem resolveBoxHost_mono_fuel {s : HeapState} :
    ∀ {k1 k2 ow host}, k1 ≤ k2 →
      resolveBoxHost s k1 ow = some host → resolveBoxHost s k2 ow = some host := by
  intro k1
  induction k1 with
  | zero => intro _ _ _ _ h; cases h
  | succ k1 ih =>
      intro k2 ow host hle h
      cases k2 with
      | zero => omega
      | succ k2 =>
          cases ow with
          | stackComp cid => simpa [resolveBoxHost] using h
          | gcObj gid => simpa [resolveBoxHost] using h
          | handle hid => simpa [resolveBoxHost] using h
          | box bid =>
              simp only [resolveBoxHost] at h ⊢
              cases hget : s.boxes[bid]? with
              | none => rw [hget] at h; cases h
              | some bx =>
                  rw [hget] at h
                  cases hal : bx.alive with
                  | false => simp [hal] at h
                  | true => simp [hal] at h ⊢; exact ih (by omega) h

/-- 当两个堆状态的四类节点活性与盒表/句柄表完全一致时，BoxOwnerAlive / BoxAcyclic / HandleInv 保持。 -/
private theorem box_handle_inv_of_same_meta {s1 s2 : HeapState}
    (hComp : ∀ c, isLiveCompB s1 c = isLiveCompB s2 c)
    (hGc : ∀ g, isLiveGcB s1 g = isLiveGcB s2 g)
    (hHd : ∀ h, isActiveHandleB s1 h = isActiveHandleB s2 h)
    (hBxEq : s1.boxes = s2.boxes)
    (hHdEq : s1.handles = s2.handles) :
    (BoxOwnerAlive s2 → BoxOwnerAlive s1) ∧
    (BoxAcyclic s2 → BoxAcyclic s1) ∧
    (HandleInv s2 → HandleInv s1) := by
  have hBxLive : ∀ b, isLiveBoxB s1 b = isLiveBoxB s2 b := fun b => by unfold isLiveBoxB; rw [hBxEq]
  refine ⟨?_, ?_, ?_⟩
  · intro hbo b bx hbg hal
    rw [hBxEq] at hbg
    have h := hbo b bx hbg hal
    cases how : bx.owner <;> simp only [how] at h ⊢
    · rw [hComp]; exact h
    · rw [hGc]; exact h
    · rw [hBxLive]; exact h
    · rw [hHd]; exact h
  · intro hba b bx hbg hal
    rw [hBxEq] at hbg ⊢
    obtain ⟨host, hres⟩ := hba b bx hbg hal
    refine ⟨host, ?_⟩
    rw [resolveBoxHost_congr hComp hGc hHd (fun x => by rw [hBxEq])]
    exact hres
  · intro hhi h hs hhg
    rw [hHdEq] at hhg
    have h' := hhi h hs hhg
    cases hst : hs.state with
    | free => simp only [hst] at h' ⊢; exact h'
    | deferred => simp only [hst] at h' ⊢; exact h'
    | live =>
        simp only [hst] at h' ⊢
        cases how : hs.owner with
        | none => simp only [how] at h' ⊢
        | some ow =>
            cases ow with
            | stackComp _ => simp only [how] at h' ⊢; rw [hComp]; exact h'
            | gcObj _ => simp only [how] at h' ⊢; rw [hGc]; exact h'
            | box _ => simp only [how] at h' ⊢; rw [hBxLive]; exact h'

-- ----------------------------------------------------------------------------
-- 8.1 统一局部计数更新引理（同时覆盖 incRc / decRc）
-- ----------------------------------------------------------------------------

private def mapGcRc (s : HeapState) (o : GcId) (f : Nat → Nat) : HeapState :=
  match s.gcObjs[o]? with
  | some obj => { s with gcObjs := s.gcObjs.set o { obj with rcField := f obj.rcField } }
  | none => s

private theorem mapGcRc_struct (s : HeapState) (o : GcId) (f : Nat → Nat) :
    (∀ x, isLiveGcB (mapGcRc s o f) x = isLiveGcB s x) ∧
    (∀ x, totalInDeg (mapGcRc s o f) x = totalInDeg s x) ∧
    (∀ x, rcFieldOf (mapGcRc s o f) x = if x = o ∧ o < s.gcObjs.length then f (rcFieldOf s x) else rcFieldOf s x) ∧
    (EdgesWellFormed s → EdgesWellFormed (mapGcRc s o f)) ∧
    (BoxOwnerAlive s → BoxOwnerAlive (mapGcRc s o f)) ∧
    (BoxAcyclic s → BoxAcyclic (mapGcRc s o f)) ∧
    (HandleInv s → HandleInv (mapGcRc s o f)) ∧
    (AllLiveRooted s → AllLiveRooted (mapGcRc s o f)) := by
  unfold mapGcRc
  cases hget : s.gcObjs[o]? with
  | none =>
      have hge : ¬ o < s.gcObjs.length := by
        intro hlt; rw [List.getElem?_eq_getElem hlt] at hget; cases hget
      refine ⟨fun _ => rfl, fun _ => rfl, fun x => ?_, id, id, id, id, id⟩
      by_cases hxo : x = o <;> simp [hxo, hge]
  | some obj =>
      have ho_lt : o < s.gcObjs.length := (List.getElem?_eq_some_iff.mp hget).1
      have hobj : s.gcObjs[o] = obj := (List.getElem?_eq_some_iff.mp hget).2
      let s1 : HeapState := { s with gcObjs := s.gcObjs.set o { obj with rcField := f obj.rcField } }
      have hlive : ∀ x, isLiveGcB s1 x = isLiveGcB s x := by
        intro x; unfold isLiveGcB
        by_cases hxo : x = o
        · subst hxo; simp [s1, getElem?_set_eq ho_lt, hget]
        · simp [s1, getElem?_set_ne hxo]
      have hgcIn : ∀ x, gcObjInDeg s1 x = gcObjInDeg s x := by
        intro x; unfold gcObjInDeg
        have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.count x else 0)
          s.gcObjs o { obj with rcField := f obj.rcField } ho_lt
        rw [hobj] at hset
        simpa [s1] using hset
      have hmeta := box_handle_inv_of_same_meta (s1 := s1) (s2 := s)
        (fun _ => rfl) hlive (fun _ => rfl) rfl rfl
      refine ⟨hlive, fun x => by unfold totalInDeg shadowInDeg stackCompInDeg boxInDeg handleInDeg; rw [hgcIn], ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2, id⟩
      · intro x; unfold rcFieldOf
        by_cases hxo : x = o
        · subst hxo
          have hs1get : s1.gcObjs[x]? = some { obj with rcField := f obj.rcField } := getElem?_set_eq ho_lt
          change (match s1.gcObjs[x]? with | some g => g.rcField | none => 0) = _
          rw [hs1get, hget]; simp [ho_lt]
        · have hs1get : s1.gcObjs[x]? = s.gcObjs[x]? := getElem?_set_ne hxo
          change (match s1.gcObjs[x]? with | some g => g.rcField | none => 0) = _
          rw [hs1get]; simp [hxo]
      · intro hew
        rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
        refine ⟨fun sl hsl x hx => by unfold isLiveGc; rw [hlive]; exact h1 sl hsl x hx,
                fun sc hsc hal x hx => by unfold isLiveGc; rw [hlive]; exact h2 sc hsc hal x hx,
                h3, ?_, ?_,
                fun bx hbx hal x hx => by unfold isLiveGc; rw [hlive]; exact h6 bx hbx hal x hx,
                h7,
                fun hs hhs hne x hx => by unfold isLiveGc; rw [hlive]; exact h8 hs hhs hne x hx,
                h9⟩
        · intro g hg hd x hx
          unfold isLiveGc; rw [hlive]
          rcases mem_of_set hg with rfl | hmem
          · exact h4 obj (List.mem_of_getElem? hget) hd x hx
          · exact h4 g hmem hd x hx
        · intro g hg hd
          rcases mem_of_set hg with rfl | hmem
          · exact h5 obj (List.mem_of_getElem? hget) hd
          · exact h5 g hmem hd

private theorem incRc_eq_map (s : HeapState) (o : GcId) : incRc s o = mapGcRc s o (· + 1) := rfl
private theorem decRc_eq_map (s : HeapState) (o : GcId) : decRc s o = mapGcRc s o (· - 1) := rfl

-- ----------------------------------------------------------------------------
-- 8.2 addEdgeToLoc / removeEdgeFromLoc 通用结构引理（覆盖全部五类位置）
-- ----------------------------------------------------------------------------

private theorem addEdgeToLoc_struct {s s1 : HeapState} {loc : PlaceLoc} {o : GcId}
    (hoLive : isLiveGc s o) (h : addEdgeToLoc s loc o = some s1) :
    (∀ x, isLiveGcB s1 x = isLiveGcB s x) ∧
    (∀ x, rcFieldOf s1 x = rcFieldOf s x) ∧
    (s1.gcObjs.length = s.gcObjs.length) ∧
    (∀ x, totalInDeg s1 x = if x = o then totalInDeg s x + 1 else totalInDeg s x) ∧
    (EdgesWellFormed s → EdgesWellFormed s1) ∧
    (BoxOwnerAlive s → BoxOwnerAlive s1) ∧
    (BoxAcyclic s → BoxAcyclic s1) ∧
    (HandleInv s → HandleInv s1) := by
  cases loc with
  | shadow sid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.shadowSlots[sid]? with
      | none => rw [hget] at h; cases h
      | some sl =>
          rw [hget] at h
          cases ht : sl.target with
          | some _ => simp [ht] at h
          | none =>
              have hs1 : s1 = { s with shadowSlots := s.shadowSlots.set sid { sl with target := some o } } := by
                simp only [ht, beq_self_eq_true, ↓reduceIte, Option.some.injEq] at h; exact h.symm
              subst hs1
              have hlt : sid < s.shadowSlots.length := (List.getElem?_eq_some_iff.mp hget).1
              have hsl_eq : s.shadowSlots[sid] = sl := (List.getElem?_eq_some_iff.mp hget).2
              have hmeta := box_handle_inv_of_same_meta
                (s1 := { s with shadowSlots := s.shadowSlots.set sid { sl with target := some o } }) (s2 := s)
                (fun _ => rfl) (fun _ => rfl) (fun _ => rfl) rfl rfl
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun sl' : ShadowSlot => countOpt sl'.target x) s.shadowSlots sid { sl with target := some o } hlt
                rw [hsl_eq] at hset
                have hco1 : countOpt sl.target x = 0 := by rw [ht]; rfl
                have hco2 : countOpt (some o) x = if x = o then 1 else 0 := by
                  unfold countOpt; by_cases hxo : x = o
                  · subst hxo; simp
                  · have hne : ¬ (o = x) := Ne.symm hxo; simp [hxo, hne]
                rw [hco1, hco2] at hset
                by_cases hxo : x = o <;> simp only [hxo, ↓reduceIte] at hset ⊢ <;> omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨?_, h2, h3, h4, h5, h6, h7, h8, h9⟩
                intro sl' hsl' x hx
                rcases mem_of_set hsl' with rfl | hmem
                · simp at hx; subst hx; exact hoLive
                · exact h1 sl' hmem x hx
  | stackComp cid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.stackComps[cid]? with
      | none => rw [hget] at h; cases h
      | some sc =>
          rw [hget] at h
          cases hal : sc.alive with
          | false => simp [hal] at h
          | true =>
              have hs1 : s1 = { s with stackComps := s.stackComps.set cid { sc with gcEdges := o :: sc.gcEdges } } := by
                cases sc; simp only at hal; subst hal
                simp only [↓reduceIte, Option.some.injEq] at h; exact h.symm
              subst hs1
              have hlt : cid < s.stackComps.length := (List.getElem?_eq_some_iff.mp hget).1
              have hsc_eq : s.stackComps[cid] = sc := (List.getElem?_eq_some_iff.mp hget).2
              have hcomp : ∀ c, isLiveCompB { s with stackComps := s.stackComps.set cid { sc with gcEdges := o :: sc.gcEdges } } c = isLiveCompB s c := by
                intro c; unfold isLiveCompB
                by_cases hcc : c = cid
                · subst hcc; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hcc]
              have hmeta := box_handle_inv_of_same_meta
                (s1 := { s with stackComps := s.stackComps.set cid { sc with gcEdges := o :: sc.gcEdges } }) (s2 := s)
                hcomp (fun _ => rfl) (fun _ => rfl) rfl rfl
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0) s.stackComps cid { sc with gcEdges := o :: sc.gcEdges } hlt
                rw [hsc_eq] at hset
                by_cases hxo : x = o
                · subst hxo; simp only [hal, ↓reduceIte, List.count_cons_self] at hset ⊢; omega
                · simp only [hal, ↓reduceIte, List.count_cons, beq_false_of_ne (Ne.symm hxo), Bool.false_eq_true, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h1, ?_, ?_, h4, h5, h6, h7, h8, h9⟩
                · intro sc' hsc' hal' x hx
                  rcases mem_of_set hsc' with rfl | hmem
                  · simp only [List.mem_cons] at hx
                    rcases hx with rfl | hx'
                    · exact hoLive
                    · exact h2 sc (List.mem_of_getElem? hget) hal x hx'
                  · exact h2 sc' hmem hal' x hx
                · intro sc' hsc' hal'
                  rcases mem_of_set hsc' with rfl | hmem
                  · exfalso; dsimp only at hal'; rw [hal] at hal'; cases hal'
                  · exact h3 sc' hmem hal'
  | gcObj gid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.gcObjs[gid]? with
      | none => rw [hget] at h; cases h
      | some gobj =>
          rw [hget] at h
          cases hdead : gobj.dead with
          | true => simp [hdead] at h
          | false =>
              have hs1 : s1 = { s with gcObjs := s.gcObjs.set gid { gobj with gcEdges := o :: gobj.gcEdges } } := by
                cases gobj; simp only at hdead; subst hdead
                simp only [Bool.not_false, ↓reduceIte, Option.some.injEq] at h; exact h.symm
              subst hs1
              have hlt : gid < s.gcObjs.length := (List.getElem?_eq_some_iff.mp hget).1
              have hg_eq : s.gcObjs[gid] = gobj := (List.getElem?_eq_some_iff.mp hget).2
              have hlive : ∀ x, isLiveGcB { s with gcObjs := s.gcObjs.set gid { gobj with gcEdges := o :: gobj.gcEdges } } x = isLiveGcB s x := by
                intro x; unfold isLiveGcB
                by_cases hxg : x = gid
                · subst hxg; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hxg]
              have hrc : ∀ x, rcFieldOf { s with gcObjs := s.gcObjs.set gid { gobj with gcEdges := o :: gobj.gcEdges } } x = rcFieldOf s x := by
                intro x; unfold rcFieldOf
                by_cases hxg : x = gid
                · subst hxg; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hxg]
              have hmeta := box_handle_inv_of_same_meta
                (s1 := { s with gcObjs := s.gcObjs.set gid { gobj with gcEdges := o :: gobj.gcEdges } }) (s2 := s)
                (fun _ => rfl) hlive (fun _ => rfl) rfl rfl
              refine ⟨hlive, hrc, List.length_set, ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.count x else 0) s.gcObjs gid { gobj with gcEdges := o :: gobj.gcEdges } hlt
                rw [hg_eq] at hset
                by_cases hxo : x = o
                · subst hxo; simp only [hdead, Bool.not_false, ↓reduceIte, List.count_cons_self] at hset ⊢; omega
                · simp only [hdead, Bool.not_false, ↓reduceIte, List.count_cons, beq_false_of_ne (Ne.symm hxo), Bool.false_eq_true, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨fun sl hsl x hx => by unfold isLiveGc; rw [hlive]; exact h1 sl hsl x hx,
                        fun sc hsc hal x hx => by unfold isLiveGc; rw [hlive]; exact h2 sc hsc hal x hx,
                        h3, ?_, ?_,
                        fun bx hbx hal x hx => by unfold isLiveGc; rw [hlive]; exact h6 bx hbx hal x hx,
                        h7,
                        fun hs hhs hne x hx => by unfold isLiveGc; rw [hlive]; exact h8 hs hhs hne x hx,
                        h9⟩
                · intro g hg hd x hx
                  unfold isLiveGc; rw [hlive]
                  rcases mem_of_set hg with rfl | hmem
                  · simp only [List.mem_cons] at hx
                    rcases hx with rfl | hx'
                    · exact hoLive
                    · exact h4 gobj (List.mem_of_getElem? hget) hdead x hx'
                  · exact h4 g hmem hd x hx
                · intro g hg hd
                  rcases mem_of_set hg with rfl | hmem
                  · exfalso; dsimp only at hd; rw [hdead] at hd; cases hd
                  · exact h5 g hmem hd
  | box bid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.boxes[bid]? with
      | none => rw [hget] at h; cases h
      | some bx =>
          rw [hget] at h
          cases hal : bx.alive with
          | false => simp [hal] at h
          | true =>
              have hs1 : s1 = { s with boxes := s.boxes.set bid { bx with gcEdges := o :: bx.gcEdges } } := by
                cases bx; simp only at hal; subst hal
                simp only [↓reduceIte, Option.some.injEq] at h; exact h.symm
              subst hs1
              have hlt : bid < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
              have hbx_eq : s.boxes[bid] = bx := (List.getElem?_eq_some_iff.mp hget).2
              have hbxLive : ∀ b, isLiveBoxB { s with boxes := s.boxes.set bid { bx with gcEdges := o :: bx.gcEdges } } b = isLiveBoxB s b := by
                intro b; unfold isLiveBoxB
                by_cases hbb : b = bid
                · subst hbb; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hbb]
              have hresEq : ∀ k ow, resolveBoxHost { s with boxes := s.boxes.set bid { bx with gcEdges := o :: bx.gcEdges } } k ow = resolveBoxHost s k ow := by
                intro k; induction k with
                | zero => intro _; rfl
                | succ k ih =>
                    intro ow; cases ow with
                    | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
                    | box b =>
                        simp only [resolveBoxHost]
                        by_cases hbb : b = bid
                        · subst hbb; simp only [getElem?_set_eq hlt, hget, hal, ↓reduceIte]; simpa [hal] using ih bx.owner
                        · simp only [getElem?_set_ne hbb]
                          cases s.boxes[b]? with
                          | none => rfl
                          | some bx2 => simp only; cases bx2.alive <;> simp [ih]
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, ?_, ?_, ?_⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0) s.boxes bid { bx with gcEdges := o :: bx.gcEdges } hlt
                rw [hbx_eq] at hset
                by_cases hxo : x = o
                · subst hxo; simp only [hal, ↓reduceIte, List.count_cons_self] at hset ⊢; omega
                · simp only [hal, ↓reduceIte, List.count_cons, beq_false_of_ne (Ne.symm hxo), Bool.false_eq_true, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h1, h2, h3, h4, h5, ?_, ?_, h8, h9⟩
                · intro bx' hbx' hal' x hx
                  rcases mem_of_set hbx' with rfl | hmem
                  · simp only [List.mem_cons] at hx
                    rcases hx with rfl | hx'
                    · exact hoLive
                    · exact h6 bx (List.mem_of_getElem? hget) hal x hx'
                  · exact h6 bx' hmem hal' x hx
                · intro bx' hbx' hal'
                  rcases mem_of_set hbx' with rfl | hmem
                  · exfalso; dsimp only at hal'; rw [hal] at hal'; cases hal'
                  · exact h7 bx' hmem hal'
              · intro hbo b bx' hbg hbal
                by_cases hbb : b = bid
                · subst hbb; simp only [getElem?_set_eq hlt, Option.some.injEq] at hbg; subst hbg
                  have h' := hbo b bx hget hal
                  cases how : bx.owner <;> simp only [how] at h' ⊢
                  · exact h'
                  · exact h'
                  · rw [← how, hbxLive]; exact h'
                  · exact h'
                · simp only [getElem?_set_ne hbb] at hbg
                  have h' := hbo b bx' hbg hbal
                  cases how : bx'.owner <;> simp only [how] at h' ⊢
                  · exact h'
                  · exact h'
                  · rw [hbxLive]; exact h'
                  · exact h'
              · intro hba b bx' hbg hbal
                simp only [List.length_set]
                by_cases hbb : b = bid
                · subst hbb; simp only [getElem?_set_eq hlt, Option.some.injEq] at hbg; subst hbg
                  obtain ⟨host, hres⟩ := hba b bx hget hal
                  exact ⟨host, by rw [hresEq]; exact hres⟩
                · simp only [getElem?_set_ne hbb] at hbg
                  obtain ⟨host, hres⟩ := hba b bx' hbg hbal
                  exact ⟨host, by rw [hresEq]; exact hres⟩
              · intro hhi hd hs hhg
                have h' := hhi hd hs hhg
                cases hst : hs.state with
                | free => simp only [hst] at h' ⊢; exact h'
                | deferred => simp only [hst] at h' ⊢; exact h'
                | live =>
                    simp only [hst] at h' ⊢
                    cases how : hs.owner with
                    | none => simp only [how] at h' ⊢
                    | some ow =>
                        cases ow with
                        | stackComp _ => simp only [how] at h' ⊢; exact h'
                        | gcObj _ => simp only [how] at h' ⊢; exact h'
                        | box _ => simp only [how] at h' ⊢; rw [hbxLive]; exact h'
  | handle hid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.handles[hid]? with
      | none => rw [hget] at h; cases h
      | some hs =>
          rw [hget] at h
          cases hne : (hs.state != .free) with
          | false => simp [hne] at h
          | true =>
              have hs1 : s1 = { s with handles := s.handles.set hid { hs with gcEdges := o :: hs.gcEdges } } := by
                simp only [hne, ↓reduceIte, Option.some.injEq] at h; exact h.symm
              subst hs1
              have hlt : hid < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
              have hhs_eq : s.handles[hid] = hs := (List.getElem?_eq_some_iff.mp hget).2
              have hhdAct : ∀ hd, isActiveHandleB { s with handles := s.handles.set hid { hs with gcEdges := o :: hs.gcEdges } } hd = isActiveHandleB s hd := by
                intro hd; unfold isActiveHandleB
                by_cases hhh : hd = hid
                · subst hhh; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hhh]
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, ?_, ?_, ?_⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0) s.handles hid { hs with gcEdges := o :: hs.gcEdges } hlt
                rw [hhs_eq] at hset
                by_cases hxo : x = o
                · subst hxo; simp only [hne, ↓reduceIte, List.count_cons_self] at hset ⊢; omega
                · simp only [hne, ↓reduceIte, List.count_cons, beq_false_of_ne (Ne.symm hxo), Bool.false_eq_true, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h1, h2, h3, h4, h5, h6, h7, ?_, ?_⟩
                · intro hs' hhs' hne' x hx
                  rcases mem_of_set hhs' with rfl | hmem
                  · simp only [List.mem_cons] at hx
                    rcases hx with rfl | hx'
                    · exact hoLive
                    · exact h8 hs (List.mem_of_getElem? hget) hne' x hx'
                  · exact h8 hs' hmem hne' x hx
                · intro hs' hhs' hfree
                  rcases mem_of_set hhs' with rfl | hmem
                  · exfalso; dsimp only at hfree; rw [hfree] at hne; cases hne
                  · exact h9 hs' hmem hfree
              · intro hbo b bx hbg hbal
                have h' := hbo b bx hbg hbal
                cases how : bx.owner <;> simp only [how] at h' ⊢
                · exact h'
                · exact h'
                · exact h'
                · rw [hhdAct]; exact h'
              · intro hba b bx hbg hbal
                obtain ⟨host, hres⟩ := hba b bx hbg hbal
                refine ⟨host, ?_⟩
                rw [resolveBoxHost_congr (s1 := { s with handles := s.handles.set hid { hs with gcEdges := o :: hs.gcEdges } }) (s2 := s) (fun _ => rfl) (fun _ => rfl) hhdAct (fun _ => rfl)]
                exact hres
              · intro hhi hd hs' hhg
                by_cases hhh : hd = hid
                · subst hhh; simp only [getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg
                  have h' := hhi hd hs hget
                  cases hst : hs.state with
                  | free => exfalso; rw [hst] at hne; cases hne
                  | deferred => simp only [hst] at h' ⊢; exact h'
                  | live => simp only [hst] at h' ⊢; exact h'
                · simp only [getElem?_set_ne hhh] at hhg; exact hhi hd hs' hhg

private theorem removeEdgeFromLoc_struct {s s1 : HeapState} {loc : PlaceLoc} {o : GcId}
    (h : removeEdgeFromLoc s loc o = some s1) :
    (∀ x, isLiveGcB s1 x = isLiveGcB s x) ∧
    (∀ x, rcFieldOf s1 x = rcFieldOf s x) ∧
    (s1.gcObjs.length = s.gcObjs.length) ∧
    (∀ x, totalInDeg s1 x + (if x = o then 1 else 0) = totalInDeg s x) ∧
    (EdgesWellFormed s → isLiveGc s o ∧ EdgesWellFormed s1) ∧
    (BoxOwnerAlive s → BoxOwnerAlive s1) ∧
    (BoxAcyclic s → BoxAcyclic s1) ∧
    (HandleInv s → HandleInv s1) := by
  cases loc with
  | shadow sid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.shadowSlots[sid]? with
      | none => rw [hget] at h; cases h
      | some sl =>
          rw [hget] at h
          cases ht : sl.target with
          | none => simp [ht] at h
          | some x0 =>
              by_cases hxo0 : x0 = o
              · subst hxo0
                have hs1 : s1 = { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } } := by
                  simp only [ht, beq_self_eq_true, ↓reduceIte, Option.some.injEq] at h; exact h.symm
                subst hs1
                have hlt : sid < s.shadowSlots.length := (List.getElem?_eq_some_iff.mp hget).1
                have hsl_eq : s.shadowSlots[sid] = sl := (List.getElem?_eq_some_iff.mp hget).2
                have hmeta := box_handle_inv_of_same_meta
                  (s1 := { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } }) (s2 := s)
                  (fun _ => rfl) (fun _ => rfl) (fun _ => rfl) rfl rfl
                refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2⟩
                · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                  have hset := sumBy_set (fun sl' : ShadowSlot => countOpt sl'.target x) s.shadowSlots sid { sl with target := none } hlt
                  rw [hsl_eq] at hset
                  have hco1 : countOpt sl.target x = if x = x0 then 1 else 0 := by
                    rw [ht]; unfold countOpt; by_cases hxo : x = x0
                    · subst hxo; simp
                    · have hne : ¬ (x0 = x) := Ne.symm hxo; simp [hxo, hne]
                  have hco2 : countOpt none x = 0 := rfl
                  rw [hco1, hco2] at hset
                  by_cases hxo : x = x0 <;> simp only [hxo, ↓reduceIte] at hset ⊢ <;> omega
                · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                  refine ⟨h1 sl (List.mem_of_getElem? hget) x0 ht, ?_, h2, h3, h4, h5, h6, h7, h8, h9⟩
                  intro sl' hsl' x hx
                  rcases mem_of_set hsl' with rfl | hmem
                  · simp at hx
                  · exact h1 sl' hmem x hx
              · have : (some x0 == some o) = false := by simp [hxo0]
                simp [ht, this] at h
  | stackComp cid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.stackComps[cid]? with
      | none => rw [hget] at h; cases h
      | some sc =>
          rw [hget] at h
          cases hal : sc.alive with
          | false => simp [hal] at h
          | true =>
              rcases sc with ⟨al, rt, eds⟩
              simp only at hal; subst hal
              simp only [↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨rest, hrem, rfl⟩ := h
              have hlt : cid < s.stackComps.length := (List.getElem?_eq_some_iff.mp hget).1
              have hsc_eq : s.stackComps[cid] = { alive := true, rooted := rt, gcEdges := eds } := (List.getElem?_eq_some_iff.mp hget).2
              have hcomp : ∀ c, isLiveCompB { s with stackComps := s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } } c = isLiveCompB s c := by
                intro c; unfold isLiveCompB
                by_cases hcc : c = cid
                · subst hcc; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hcc]
              have hmeta := box_handle_inv_of_same_meta
                (s1 := { s with stackComps := s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } }) (s2 := s)
                hcomp (fun _ => rfl) (fun _ => rfl) rfl rfl
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0) s.stackComps cid { alive := true, rooted := rt, gcEdges := rest } hlt
                rw [hsc_eq] at hset
                by_cases hxo : x = o
                · subst hxo
                  have hc := removeFirst_count_eq hrem
                  simp only [↓reduceIte] at hset ⊢; omega
                · have hc := removeFirst_count_ne hrem hxo
                  simp only [↓reduceIte, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h2 { alive := true, rooted := rt, gcEdges := eds } (List.mem_of_getElem? hget) rfl o (removeFirst_mem_target hrem), h1, ?_, ?_, h4, h5, h6, h7, h8, h9⟩
                · intro sc' hsc' hal' x hx
                  rcases mem_of_set hsc' with rfl | hmem
                  · exact h2 { alive := true, rooted := rt, gcEdges := eds } (List.mem_of_getElem? hget) rfl x (removeFirst_mem_sub hrem hx)
                  · exact h2 sc' hmem hal' x hx
                · intro sc' hsc' hal'
                  rcases mem_of_set hsc' with rfl | hmem
                  · cases hal'
                  · exact h3 sc' hmem hal'
  | gcObj gid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.gcObjs[gid]? with
      | none => rw [hget] at h; cases h
      | some gobj =>
          rw [hget] at h
          cases hdead : gobj.dead with
          | true => simp [hdead] at h
          | false =>
              rcases gobj with ⟨dd, rcf, eds⟩
              simp only at hdead; subst hdead
              simp only [Bool.not_false, ↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨rest, hrem, rfl⟩ := h
              have hlt : gid < s.gcObjs.length := (List.getElem?_eq_some_iff.mp hget).1
              have hg_eq : s.gcObjs[gid] = { dead := false, rcField := rcf, gcEdges := eds } := (List.getElem?_eq_some_iff.mp hget).2
              have hlive : ∀ x, isLiveGcB { s with gcObjs := s.gcObjs.set gid { dead := false, rcField := rcf, gcEdges := rest } } x = isLiveGcB s x := by
                intro x; unfold isLiveGcB
                by_cases hxg : x = gid
                · subst hxg; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hxg]
              have hrc : ∀ x, rcFieldOf { s with gcObjs := s.gcObjs.set gid { dead := false, rcField := rcf, gcEdges := rest } } x = rcFieldOf s x := by
                intro x; unfold rcFieldOf
                by_cases hxg : x = gid
                · subst hxg; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hxg]
              have hmeta := box_handle_inv_of_same_meta
                (s1 := { s with gcObjs := s.gcObjs.set gid { dead := false, rcField := rcf, gcEdges := rest } }) (s2 := s)
                (fun _ => rfl) hlive (fun _ => rfl) rfl rfl
              refine ⟨hlive, hrc, List.length_set, ?_, ?_, hmeta.1, hmeta.2.1, hmeta.2.2⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.count x else 0) s.gcObjs gid { dead := false, rcField := rcf, gcEdges := rest } hlt
                rw [hg_eq] at hset
                by_cases hxo : x = o
                · subst hxo
                  have hc := removeFirst_count_eq hrem
                  simp only [Bool.not_false, ↓reduceIte] at hset ⊢; omega
                · have hc := removeFirst_count_ne hrem hxo
                  simp only [Bool.not_false, ↓reduceIte, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h4 { dead := false, rcField := rcf, gcEdges := eds } (List.mem_of_getElem? hget) rfl o (removeFirst_mem_target hrem),
                        fun sl hsl x hx => by unfold isLiveGc; rw [hlive]; exact h1 sl hsl x hx,
                        fun sc hsc hal x hx => by unfold isLiveGc; rw [hlive]; exact h2 sc hsc hal x hx,
                        h3, ?_, ?_,
                        fun bx hbx hal x hx => by unfold isLiveGc; rw [hlive]; exact h6 bx hbx hal x hx,
                        h7,
                        fun hs hhs hne x hx => by unfold isLiveGc; rw [hlive]; exact h8 hs hhs hne x hx,
                        h9⟩
                · intro g hg hd x hx
                  unfold isLiveGc; rw [hlive]
                  rcases mem_of_set hg with rfl | hmem
                  · exact h4 { dead := false, rcField := rcf, gcEdges := eds } (List.mem_of_getElem? hget) rfl x (removeFirst_mem_sub hrem hx)
                  · exact h4 g hmem hd x hx
                · intro g hg hd
                  rcases mem_of_set hg with rfl | hmem
                  · cases hd
                  · exact h5 g hmem hd
  | box bid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.boxes[bid]? with
      | none => rw [hget] at h; cases h
      | some bx =>
          rw [hget] at h
          cases hal : bx.alive with
          | false => simp [hal] at h
          | true =>
              rcases bx with ⟨al, bow, eds⟩
              simp only at hal; subst hal
              simp only [↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨rest, hrem, rfl⟩ := h
              have hlt : bid < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
              have hbx_eq : s.boxes[bid] = { alive := true, owner := bow, gcEdges := eds } := (List.getElem?_eq_some_iff.mp hget).2
              have hbxLive : ∀ b, isLiveBoxB { s with boxes := s.boxes.set bid { alive := true, owner := bow, gcEdges := rest } } b = isLiveBoxB s b := by
                intro b; unfold isLiveBoxB
                by_cases hbb : b = bid
                · subst hbb; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hbb]
              have hresEq : ∀ k ow, resolveBoxHost { s with boxes := s.boxes.set bid { alive := true, owner := bow, gcEdges := rest } } k ow = resolveBoxHost s k ow := by
                intro k; induction k with
                | zero => intro _; rfl
                | succ k ih =>
                    intro ow; cases ow with
                    | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
                    | box b =>
                        simp only [resolveBoxHost]
                        by_cases hbb : b = bid
                        · subst hbb; simp only [getElem?_set_eq hlt, hget, ↓reduceIte]; exact ih bow
                        · simp only [getElem?_set_ne hbb]
                          cases s.boxes[b]? with
                          | none => rfl
                          | some bx2 => simp only; cases bx2.alive <;> simp [ih]
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, ?_, ?_, ?_⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0) s.boxes bid { alive := true, owner := bow, gcEdges := rest } hlt
                rw [hbx_eq] at hset
                by_cases hxo : x = o
                · subst hxo
                  have hc := removeFirst_count_eq hrem
                  simp only [↓reduceIte] at hset ⊢; omega
                · have hc := removeFirst_count_ne hrem hxo
                  simp only [↓reduceIte, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h6 { alive := true, owner := bow, gcEdges := eds } (List.mem_of_getElem? hget) rfl o (removeFirst_mem_target hrem), h1, h2, h3, h4, h5, ?_, ?_, h8, h9⟩
                · intro bx' hbx' hal' x hx
                  rcases mem_of_set hbx' with rfl | hmem
                  · exact h6 { alive := true, owner := bow, gcEdges := eds } (List.mem_of_getElem? hget) rfl x (removeFirst_mem_sub hrem hx)
                  · exact h6 bx' hmem hal' x hx
                · intro bx' hbx' hal'
                  rcases mem_of_set hbx' with rfl | hmem
                  · cases hal'
                  · exact h7 bx' hmem hal'
              · intro hbo b bx' hbg hbal
                by_cases hbb : b = bid
                · subst hbb; simp only [getElem?_set_eq hlt, Option.some.injEq] at hbg; subst hbg
                  have h' := hbo b { alive := true, owner := bow, gcEdges := eds } hget rfl
                  cases how : bow <;> simp only [how] at h' ⊢
                  · exact h'
                  · exact h'
                  · rw [← how, hbxLive]; exact h'
                  · exact h'
                · simp only [getElem?_set_ne hbb] at hbg
                  have h' := hbo b bx' hbg hbal
                  cases how : bx'.owner <;> simp only [how] at h' ⊢
                  · exact h'
                  · exact h'
                  · rw [hbxLive]; exact h'
                  · exact h'
              · intro hba b bx' hbg hbal
                simp only [List.length_set]
                by_cases hbb : b = bid
                · subst hbb; simp only [getElem?_set_eq hlt, Option.some.injEq] at hbg; subst hbg
                  obtain ⟨host, hres⟩ := hba b { alive := true, owner := bow, gcEdges := eds } hget rfl
                  exact ⟨host, by rw [hresEq]; exact hres⟩
                · simp only [getElem?_set_ne hbb] at hbg
                  obtain ⟨host, hres⟩ := hba b bx' hbg hbal
                  exact ⟨host, by rw [hresEq]; exact hres⟩
              · intro hhi hd hs hhg
                have h' := hhi hd hs hhg
                cases hst : hs.state with
                | free => simp only [hst] at h' ⊢; exact h'
                | deferred => simp only [hst] at h' ⊢; exact h'
                | live =>
                    simp only [hst] at h' ⊢
                    cases how : hs.owner with
                    | none => simp only [how] at h' ⊢
                    | some ow =>
                        cases ow with
                        | stackComp _ => simp only [how] at h' ⊢; exact h'
                        | gcObj _ => simp only [how] at h' ⊢; exact h'
                        | box _ => simp only [how] at h' ⊢; rw [hbxLive]; exact h'
  | handle hid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.handles[hid]? with
      | none => rw [hget] at h; cases h
      | some hs =>
          rw [hget] at h
          cases hne : (hs.state != .free) with
          | false => simp [hne] at h
          | true =>
              simp only [hne, ↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨rest, hrem, rfl⟩ := h
              have hlt : hid < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
              have hhs_eq : s.handles[hid] = hs := (List.getElem?_eq_some_iff.mp hget).2
              have hhdAct : ∀ hd, isActiveHandleB { s with handles := s.handles.set hid { hs with gcEdges := rest } } hd = isActiveHandleB s hd := by
                intro hd; unfold isActiveHandleB
                by_cases hhh : hd = hid
                · subst hhh; simp [getElem?_set_eq hlt, hget]
                · simp [getElem?_set_ne hhh]
              have hneP : hs.state ≠ .free := by intro hf; simp [hf] at hne
              refine ⟨fun _ => rfl, fun _ => rfl, rfl, ?_, ?_, ?_, ?_, ?_⟩
              · intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0) s.handles hid { hs with gcEdges := rest } hlt
                rw [hhs_eq] at hset
                by_cases hxo : x = o
                · subst hxo
                  have hc := removeFirst_count_eq hrem
                  simp only [hne, ↓reduceIte] at hset ⊢; omega
                · have hc := removeFirst_count_ne hrem hxo
                  simp only [hne, ↓reduceIte, hxo] at hset ⊢; omega
              · intro hew; rcases hew with ⟨h1, h2, h3, h4, h5, h6, h7, h8, h9⟩
                refine ⟨h8 hs (List.mem_of_getElem? hget) hneP o (removeFirst_mem_target hrem), h1, h2, h3, h4, h5, h6, h7, ?_, ?_⟩
                · intro hs' hhs' hne' x hx
                  rcases mem_of_set hhs' with rfl | hmem
                  · exact h8 hs (List.mem_of_getElem? hget) hne' x (removeFirst_mem_sub hrem hx)
                  · exact h8 hs' hmem hne' x hx
                · intro hs' hhs' hfree
                  rcases mem_of_set hhs' with rfl | hmem
                  · exfalso; dsimp only at hfree; rw [hfree] at hne; cases hne
                  · exact h9 hs' hmem hfree
              · intro hbo b bx hbg hbal
                have h' := hbo b bx hbg hbal
                cases how : bx.owner <;> simp only [how] at h' ⊢
                · exact h'
                · exact h'
                · exact h'
                · rw [hhdAct]; exact h'
              · intro hba b bx hbg hbal
                obtain ⟨host, hres⟩ := hba b bx hbg hbal
                refine ⟨host, ?_⟩
                rw [resolveBoxHost_congr (s1 := { s with handles := s.handles.set hid { hs with gcEdges := rest } }) (s2 := s) (fun _ => rfl) (fun _ => rfl) hhdAct (fun _ => rfl)]
                exact hres
              · intro hhi hd hs' hhg
                by_cases hhh : hd = hid
                · subst hhh; simp only [getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg
                  have h' := hhi hd hs hget
                  cases hst : hs.state with
                  | free => exfalso; rw [hst] at hne; cases hne
                  | deferred => simp only [hst] at h' ⊢; exact h'
                  | live => simp only [hst] at h' ⊢; exact h'
                · simp only [getElem?_set_ne hhh] at hhg; exact hhi hd hs' hhg

-- ----------------------------------------------------------------------------
-- 8.3 所有权无环（OwnAcyclic / BoxAcyclic）与子树拆卸完备性引理
-- ----------------------------------------------------------------------------

private theorem nodup_nat_lt_length : ∀ (N : Nat) (xs : List Nat),
    xs.Nodup → (∀ x ∈ xs, x < N) → xs.length ≤ N
  | 0, [], _, _ => Nat.zero_le 0
  | 0, x :: _, _, hlt => absurd (hlt x (List.mem_cons_self ..)) (Nat.not_lt_zero _)
  | N + 1, xs, hnd, hlt => by
      by_cases hmem : N ∈ xs
      · let ys := xs.erase N
        have hnd' : ys.Nodup := hnd.erase N
        have hlt' : ∀ x ∈ ys, x < N := by
          intro x hx
          have hmemx : x ∈ xs := List.mem_of_mem_erase hx
          have hne : x ≠ N := by
            intro heq; subst heq
            exact (List.Nodup.not_mem_erase hnd) hx
          have := hlt x hmemx
          omega
        have hlen := nodup_nat_lt_length N ys hnd' hlt'
        have herase : ys.length + 1 = xs.length := by
          dsimp only [ys]
          rw [List.length_erase_of_mem hmem]
          have hpos : 0 < xs.length := List.length_pos_of_mem hmem
          omega
        omega
      · have hlt' : ∀ x ∈ xs, x < N := by
          intro x hx
          have hne : x ≠ N := fun heq => hmem (heq ▸ hx)
          have := hlt x hx
          omega
        have hlen := nodup_nat_lt_length N xs hnd hlt'
        omega

private def ownerNodeIdx (s : HeapState) : BoxOwner → Option Nat
  | .box b => if b < s.boxes.length then some b else none
  | .handle h => if h < s.handles.length then some (s.boxes.length + h) else none
  | _ => none

private theorem ownerNodeIdx_inj {s : HeapState} {u v : BoxOwner} {i : Nat}
    (hu : ownerNodeIdx s u = some i) (hv : ownerNodeIdx s v = some i) : u = v := by
  cases u with
  | stackComp _ => simp [ownerNodeIdx] at hu
  | gcObj _ => simp [ownerNodeIdx] at hu
  | box b1 =>
      by_cases h1 : b1 < s.boxes.length
      · have hu' : b1 = i := by simpa [ownerNodeIdx, h1] using hu
        subst hu'
        cases v with
        | stackComp _ => simp [ownerNodeIdx] at hv
        | gcObj _ => simp [ownerNodeIdx] at hv
        | box b2 =>
            by_cases h2 : b2 < s.boxes.length
            · have hv' : b2 = b1 := by simpa [ownerNodeIdx, h2] using hv
              subst hv'; rfl
            · simp [ownerNodeIdx, h2] at hv
        | handle hd2 =>
            by_cases h2 : hd2 < s.handles.length
            · have hv' : s.boxes.length + hd2 = b1 := by simpa [ownerNodeIdx, h2] using hv
              exact absurd (hv' ▸ h1) (Nat.not_lt.mpr (Nat.le_add_right _ _))
            · simp [ownerNodeIdx, h2] at hv
      · simp [ownerNodeIdx, h1] at hu
  | handle hd1 =>
      by_cases h1 : hd1 < s.handles.length
      · have hu' : s.boxes.length + hd1 = i := by simpa [ownerNodeIdx, h1] using hu
        subst hu'
        cases v with
        | stackComp _ => simp [ownerNodeIdx] at hv
        | gcObj _ => simp [ownerNodeIdx] at hv
        | box b2 =>
            by_cases h2 : b2 < s.boxes.length
            · have hv' : b2 = s.boxes.length + hd1 := by simpa [ownerNodeIdx, h2] using hv
              exact absurd (hv' ▸ h2) (Nat.not_lt.mpr (Nat.le_add_right _ _))
            · simp [ownerNodeIdx, h2] at hv
        | handle hd2 =>
            by_cases h2 : hd2 < s.handles.length
            · have hv' : s.boxes.length + hd2 = s.boxes.length + hd1 := by simpa [ownerNodeIdx, h2] using hv
              have heq : hd2 = hd1 := Nat.add_left_cancel hv'
              subst heq; rfl
            · simp [ownerNodeIdx, h2] at hv
      · simp [ownerNodeIdx, h1] at hu

private theorem ownerNodeIdx_lt {s : HeapState} {u : BoxOwner} {i : Nat}
    (hu : ownerNodeIdx s u = some i) : i < s.boxes.length + s.handles.length := by
  cases u with
  | stackComp _ => simp [ownerNodeIdx] at hu
  | gcObj _ => simp [ownerNodeIdx] at hu
  | box b =>
      by_cases h : b < s.boxes.length
      · have hu' : b = i := by simpa [ownerNodeIdx, h] using hu
        subst hu'
        exact Nat.lt_of_lt_of_le h (Nat.le_add_right _ _)
      · simp [ownerNodeIdx, h] at hu
  | handle hd =>
      by_cases h : hd < s.handles.length
      · have hu' : s.boxes.length + hd = i := by simpa [ownerNodeIdx, h] using hu
        subst hu'
        exact Nat.add_lt_add_left h _
      · simp [ownerNodeIdx, h] at hu

private theorem ownerNodeIdx_of_parent_some {s : HeapState} {u p : BoxOwner}
    (h : ownerParent s u = some p) : ∃ i, ownerNodeIdx s u = some i := by
  cases u with
  | stackComp _ => simp [ownerParent] at h
  | gcObj _ => simp [ownerParent] at h
  | box b =>
      simp only [ownerParent] at h
      cases hget : s.boxes[b]? with
      | none => rw [hget] at h; cases h
      | some bx =>
          have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
          exact ⟨b, by simp [ownerNodeIdx, hlt]⟩
  | handle hd =>
      simp only [ownerParent] at h
      cases hget : s.handles[hd]? with
      | none => rw [hget] at h; cases h
      | some hs =>
          have hlt : hd < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
          exact ⟨s.boxes.length + hd, by simp [ownerNodeIdx, hlt]⟩

private def ownerIter (s : HeapState) : Nat → BoxOwner → Option BoxOwner
  | 0, u => some u
  | k + 1, u => match ownerParent s u with | none => none | some p => ownerIter s k p

private theorem ownerIter_add (s : HeapState) (a b : Nat) (u v : BoxOwner)
    (ha : ownerIter s a u = some v) : ownerIter s (a + b) u = ownerIter s b v := by
  induction a generalizing u with
  | zero => simp only [ownerIter, Option.some.injEq] at ha; subst ha; simp
  | succ a ih =>
      simp only [ownerIter] at ha
      cases hp : ownerParent s u with
      | none => rw [hp] at ha; cases ha
      | some p =>
          rw [hp] at ha
          rw [Nat.succ_add]
          simp only [ownerIter, hp]
          exact ih p ha

private theorem ownerStepsToNone_mono_fuel {s : HeapState} {m n : Nat} {u : BoxOwner}
    (hmn : m ≤ n) (h : ownerStepsToNone s m u = true) : ownerStepsToNone s n u = true := by
  induction m generalizing n u with
  | zero => cases h
  | succ m ih =>
      cases n with
      | zero => omega
      | succ n =>
          simp only [ownerStepsToNone] at h ⊢
          cases hp : ownerParent s u with
          | none => rfl
          | some p => rw [hp] at h; exact ih (by omega) h

private theorem ownerStepsToNone_mono_sub {s1 s2 : HeapState} {n : Nat} {u : BoxOwner}
    (hsub : ∀ x, ownerParent s1 x = none ∨ ownerParent s1 x = ownerParent s2 x)
    (h : ownerStepsToNone s2 n u = true) : ownerStepsToNone s1 n u = true := by
  induction n generalizing u with
  | zero => cases h
  | succ n ih =>
      simp only [ownerStepsToNone] at h ⊢
      rcases hsub u with hnone | heq
      · rw [hnone]
      · rw [heq]
        cases hp : ownerParent s2 u with
        | none => rfl
        | some p => rw [hp] at h; exact ih h

private theorem ownerStepsToNone_false_iff_iter {s : HeapState} {n : Nat} {u : BoxOwner} :
    ownerStepsToNone s n u = false ↔ ∃ v, ownerIter s n u = some v := by
  induction n generalizing u with
  | zero => simp [ownerStepsToNone, ownerIter]
  | succ n ih =>
      simp only [ownerStepsToNone, ownerIter]
      cases hp : ownerParent s u with
      | none => simp
      | some p => exact ih

private theorem ownerStepsToNone_false_of_cycle {s : HeapState} {u : BoxOwner} {k : Nat}
    (hk : 0 < k) (hcyc : ownerIter s k u = some u) : ∀ n, ownerStepsToNone s n u = false := by
  intro n
  rw [ownerStepsToNone_false_iff_iter]
  have hmul : ∀ m, ownerIter s (m * k) u = some u := by
    intro m; induction m with
    | zero => simp [ownerIter]
    | succ m ih =>
        rw [Nat.succ_mul]
        rw [ownerIter_add s (m * k) k u u ih]
        exact hcyc
  have hle : n ≤ n * k := Nat.le_mul_of_pos_right n hk
  have hsplit : n * k = n + (n * k - n) := by omega
  have hmk := hmul n
  rw [hsplit] at hmk
  cases hit : ownerIter s n u with
  | none =>
      have : ∀ a b x, ownerIter s a x = none → ownerIter s (a + b) x = none := by
        intro a b; induction a with
        | zero => intro x h; cases h
        | succ a iha =>
            intro x h; simp only [ownerIter] at h
            rw [Nat.succ_add]; simp only [ownerIter]
            cases hp : ownerParent s x with
            | none => rfl
            | some p => rw [hp] at h; exact iha p h
      rw [this n (n * k - n) u hit] at hmk; cases hmk
  | some v => exact ⟨v, rfl⟩

private def ownerChainIdxs (s : HeapState) : Nat → BoxOwner → List Nat
  | 0, _ => []
  | n + 1, u =>
      match ownerParent s u, ownerNodeIdx s u with
      | some p, some i => i :: ownerChainIdxs s n p
      | _, _ => []

private theorem ownerChainIdxs_len_and_lt {s : HeapState} {n : Nat} {u : BoxOwner}
    (hf : ownerStepsToNone s (n + 1) u = false) :
    (ownerChainIdxs s (n + 1) u).length = n + 1 ∧
    (∀ i ∈ ownerChainIdxs s (n + 1) u, i < s.boxes.length + s.handles.length) ∧
    (∀ idx, idx < n + 1 → ∃ v, ownerIter s idx u = some v ∧ ownerNodeIdx s v = (ownerChainIdxs s (n + 1) u)[idx]?) := by
  induction n generalizing u with
  | zero =>
      simp only [ownerStepsToNone] at hf
      cases hp : ownerParent s u with
      | none => rw [hp] at hf; cases hf
      | some p =>
          obtain ⟨i, hi⟩ := ownerNodeIdx_of_parent_some hp
          simp only [ownerChainIdxs, hp, hi]
          refine ⟨rfl, fun j hj => ?_, fun idx hidx => ?_⟩
          · simp only [List.mem_singleton] at hj; subst hj; exact ownerNodeIdx_lt hi
          · have : idx = 0 := by omega
            subst this; exact ⟨u, rfl, by simp [hi]⟩
  | succ n ih =>
      rw [ownerStepsToNone] at hf
      cases hp : ownerParent s u with
      | none => rw [hp] at hf; cases hf
      | some p =>
          rw [hp] at hf
          obtain ⟨i, hi⟩ := ownerNodeIdx_of_parent_some hp
          obtain ⟨hlen, hlt, hget⟩ := ih hf
          rw [ownerChainIdxs, hp, hi]
          refine ⟨by simp [hlen], fun j hj => ?_, fun idx hidx => ?_⟩
          · simp only [List.mem_cons] at hj
            rcases hj with rfl | hj'
            · exact ownerNodeIdx_lt hi
            · exact hlt j hj'
          · cases idx with
            | zero => exact ⟨u, rfl, by simp [hi]⟩
            | succ idx' =>
                obtain ⟨v, hit, hv⟩ := hget idx' (by omega)
                exact ⟨v, by simp [ownerIter, hp, hit], by simpa using hv⟩

private theorem list_not_nodup_exists_dup {α : Type} : ∀ {xs : List α}, ¬ xs.Nodup →
    ∃ i j, i < j ∧ j < xs.length ∧ xs[i]? = xs[j]? ∧ xs[i]?.isSome
  | [], h => absurd List.nodup_nil h
  | x :: xs, h => by
      rw [List.nodup_cons] at h
      by_cases hmem : x ∈ xs
      · obtain ⟨k, hk, hxk⟩ := List.getElem_of_mem hmem
        refine ⟨0, k + 1, Nat.zero_lt_succ _, by simp; omega, ?_, by simp⟩
        simp [List.getElem?_eq_getElem hk, hxk]
      · have hnd' : ¬ xs.Nodup := fun hnd => h ⟨hmem, hnd⟩
        obtain ⟨i, j, hij, hj, heq, hsome⟩ := list_not_nodup_exists_dup hnd'
        exact ⟨i + 1, j + 1, by omega, by simp; omega, by simpa using heq, by simpa using hsome⟩

private theorem exists_cycle_of_ownerSteps_false {s : HeapState} {u : BoxOwner}
    (hf : ownerStepsToNone s (s.boxes.length + s.handles.length + 1) u = false) :
    ∃ v k, 0 < k ∧ ownerIter s k v = some v := by
  let N := s.boxes.length + s.handles.length
  obtain ⟨hlen, hlt, hget⟩ := ownerChainIdxs_len_and_lt hf
  have hnotnd : ¬ (ownerChainIdxs s (N + 1) u).Nodup := by
    intro hnd
    have := nodup_nat_lt_length N (ownerChainIdxs s (N + 1) u) hnd hlt
    dsimp only [N] at *
    omega
  obtain ⟨i, j, hij, hj, heq, hsome⟩ := list_not_nodup_exists_dup hnotnd
  rw [hlen] at hj
  obtain ⟨vi, hiti, hni⟩ := hget i (by omega)
  obtain ⟨vj, hitj, hnj⟩ := hget j hj
  rw [← hni, ← hnj] at heq
  rw [← hni] at hsome
  cases hxi : ownerNodeIdx s vi with
  | none => rw [hxi] at hsome; cases hsome
  | some idx =>
      rw [hxi] at heq
      have hv : vi = vj := ownerNodeIdx_inj hxi heq.symm
      subst hv
      have hsplit : j = i + (j - i) := by omega
      rw [hsplit, ownerIter_add s i (j - i) u vi hiti] at hitj
      exact ⟨vi, j - i, by omega, hitj⟩

private theorem ownAcyclic_of_no_cycle {s : HeapState}
    (hnocyc : ∀ v k, 0 < k → ownerIter s k v ≠ some v) : OwnAcyclic s := by
  intro u
  cases h : ownerStepsToNone s (s.boxes.length + s.handles.length + 1) u with
  | true => rfl
  | false =>
      obtain ⟨v, k, hk, hcyc⟩ := exists_cycle_of_ownerSteps_false h
      exact absurd hcyc (hnocyc v k hk)

private theorem ownerIter_eq_of_boxInAncestorChain_false {s s' : HeapState} {b : BoxId} {n : Nat} {u : BoxOwner}
    (hother : ∀ x, x ≠ .box b → ownerParent s' x = ownerParent s x)
    (hanc : boxInAncestorChain s b n u = false) :
    ∀ k v, ownerIter s' k u = some v → v ≠ .box b ∧ ownerIter s k u = some v := by
  intro k
  induction k generalizing u n with
  | zero =>
      intro v hv
      simp only [ownerIter, Option.some.injEq] at hv; subst hv
      cases n with
      | zero => cases hanc
      | succ n =>
          simp only [boxInAncestorChain] at hanc
          split at hanc
          · cases hanc
          · rename_i hne
            exact ⟨by intro heq; simp [heq] at hne, rfl⟩
  | succ k ih =>
      intro v hv
      cases n with
      | zero => cases hanc
      | succ n =>
          simp only [boxInAncestorChain] at hanc
          split at hanc
          · cases hanc
          · rename_i hne
            have hne' : u ≠ .box b := by intro heq; simp [heq] at hne
            simp only [ownerIter, hother u hne'] at hv
            cases hp : ownerParent s u with
            | none => rw [hp] at hv; cases hv
            | some p =>
                rw [hp] at hv hanc
                obtain ⟨hvb, hit⟩ := ih hanc v hv
                exact ⟨hvb, by simp [ownerIter, hp, hit]⟩

private theorem moveBox_preserves_ownAcyclic {s : HeapState} {b : BoxId} {bx : UniqueBox} {newOwner : BoxOwner}
    (hown : OwnAcyclic s)
    (hget : s.boxes[b]? = some bx) (hal : bx.alive = true)
    (hanc : boxInAncestorChain s b (s.boxes.length + s.handles.length + 1) newOwner = false) :
    OwnAcyclic { s with boxes := s.boxes.set b { bx with owner := newOwner } } := by
  let s' : HeapState := { s with boxes := s.boxes.set b { bx with owner := newOwner } }
  have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
  have hother : ∀ x, x ≠ .box b → ownerParent s' x = ownerParent s x := by
    intro x hx
    cases x with
    | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
    | box bid =>
        have hne : bid ≠ b := fun heq => hx (heq ▸ rfl)
        simp [ownerParent, s', getElem?_set_ne hne]
  have hb_par : ownerParent s' (.box b) = some newOwner := by
    simp [ownerParent, s', getElem?_set_eq hlt, hal]
  apply ownAcyclic_of_no_cycle
  intro v k hk hcyc
  -- 拆出循环是否经过 .box b
  have hvisit : (∀ j < k, ∀ w, ownerIter s' j v = some w → w ≠ .box b) ∨
                (∃ j < k, ownerIter s' j v = some (.box b)) := by
    apply Classical.byContradiction
    intro hne
    have h1 : ¬ ∀ j < k, ∀ w, ownerIter s' j v = some w → w ≠ .box b := fun h => hne (Or.inl h)
    have h2 : ¬ ∃ j < k, ownerIter s' j v = some (.box b) := fun h => hne (Or.inr h)
    apply h1; intro j hj w hw hwb; subst hwb; exact h2 ⟨j, hj, hw⟩
  rcases hvisit with hno | ⟨j, hj, hjb⟩
  · -- 循环不经过 .box b → 亦是 s 中的循环，矛盾于 OwnAcyclic s
    have hsame : ∀ m, m ≤ k → ∀ w, ownerIter s' m v = some w → ownerIter s m v = some w := by
      intro m; induction m with
      | zero => intro _ w hw; exact hw
      | succ m ihm =>
          intro hmk w hw
          cases hit : ownerIter s' m v with
          | none =>
              have hnone : ownerIter s' (m + 1) v = none := by
                have := ownerIter_add s' m 1 v
                cases m with
                | zero => cases hit
                | succ _ =>
                    -- direct induction
                    have haux : ∀ a x, ownerIter s' a x = none → ownerIter s' (a + 1) x = none := by
                      intro a; induction a with
                      | zero => intro x h; cases h
                      | succ a iha =>
                          intro x h; simp only [ownerIter] at h
                          rw [Nat.succ_add]; simp only [ownerIter]
                          cases hp : ownerParent s' x with
                          | none => rfl
                          | some p => rw [hp] at h; exact iha p h
                    exact haux _ _ hit
              rw [hnone] at hw; cases hw
          | some u =>
              have hu_s := ihm (by omega) u hit
              have hne : u ≠ .box b := hno m (by omega) u hit
              have h1 := ownerIter_add s' m 1 v u hit
              rw [h1] at hw
              simp only [ownerIter] at hw
              cases hp : ownerParent s' u with
              | none => rw [hp] at hw; cases hw
              | some p =>
                  rw [hp] at hw
                  simp only [Option.some.injEq] at hw; subst hw
                  rw [hother u hne] at hp
                  rw [ownerIter_add s m 1 v u hu_s]
                  simp [ownerIter, hp]
    have hcyc_s := hsame k (Nat.le_refl _) v hcyc
    have hf := ownerStepsToNone_false_of_cycle hk hcyc_s (s.boxes.length + s.handles.length + 1)
    rw [hown v] at hf; cases hf
  · -- 循环经过 .box b → 从 .box b 走 k 步回到 .box b，即从 newOwner 走 k-1 步到达 .box b
    have hrot : ownerIter s' k (.box b) = some (.box b) := by
      have h1 : ownerIter s' (j + (k - j)) v = some v := by
        have : j + (k - j) = k := by omega
        rw [this]; exact hcyc
      rw [ownerIter_add s' j (k - j) v (.box b) hjb] at h1
      have h2 : ownerIter s' ((k - j) + j) (.box b) = some (.box b) := by
        rw [ownerIter_add s' (k - j) j (.box b) v h1]; exact hjb
      have : (k - j) + j = k := by omega
      rwa [this] at h2
    cases k with
    | zero => omega
    | succ k' =>
        simp only [ownerIter, hb_par] at hrot
        have ⟨hne, _⟩ := ownerIter_eq_of_boxInAncestorChain_false hother hanc k' (.box b) hrot
        exact hne rfl

private def boxIterIds (s : HeapState) (b : BoxId) : Nat → List Nat
  | 0 => []
  | m + 1 =>
      match ownerIter s m (.box b) with
      | some (.box bid) => boxIterIds s b m ++ [bid]
      | _ => boxIterIds s b m

private theorem ownAcyclic_implies_boxAcyclic {s : HeapState}
    (hbo : BoxOwnerAlive s) (hown : OwnAcyclic s) : BoxAcyclic s := by
  -- 若某活盒 resolveBoxHost 返回 none，则沿父盒走 s.boxes.length 步全在活盒内，必有重复盒构成 ownerParent 环
  have hres_some : ∀ (b : BoxId) (bx : UniqueBox), s.boxes[b]? = some bx → bx.alive = true →
      ∃ h, resolveBoxHost s s.boxes.length bx.owner = some h := by
    intro b bx hget hal
    cases hres : resolveBoxHost s s.boxes.length bx.owner with
    | some h => exact ⟨h, rfl⟩
    | none =>
        exfalso
        -- 从 .box b 出发沿 resolveBoxHost 走 s.boxes.length + 1 步都在活盒内
        have hstep_box : ∀ n cur, resolveBoxHost s n cur = none →
            isLiveBoxOwnerB s cur = true →
            ∀ k < n, ∃ bid', ownerIter s k cur = some (.box bid') ∧ isLiveBoxB s bid' = true := by
          intro n; induction n with
          | zero => intro _ _ _ k hk; omega
          | succ n ih =>
              intro cur hnone hlive k hk
              cases cur with
              | stackComp _ => simp [resolveBoxHost, isLiveBoxOwnerB] at hnone hlive; rw [hlive] at hnone; cases hnone
              | gcObj _ => simp [resolveBoxHost, isLiveBoxOwnerB] at hnone hlive; rw [hlive] at hnone; cases hnone
              | handle _ => simp [resolveBoxHost, isLiveBoxOwnerB] at hnone hlive; rw [hlive] at hnone; cases hnone
              | box bid =>
                  cases k with
                  | zero => exact ⟨bid, rfl, hlive⟩
                  | succ k' =>
                      simp only [resolveBoxHost] at hnone
                      cases hbg : s.boxes[bid]? with
                      | none => simp only [isLiveBoxOwnerB, isLiveBoxB, hbg] at hlive; cases hlive
                      | some bx' =>
                          have hal' : bx'.alive = true := by simp only [isLiveBoxOwnerB, isLiveBoxB, hbg] at hlive; exact hlive
                          simp only [hbg, hal', ↓reduceIte] at hnone
                          have hbo' : isLiveBoxOwnerB s bx'.owner = true := by
                            have := hbo bid bx' hbg hal'
                            cases how : bx'.owner <;> simp [how, isLiveBoxOwnerB] at this ⊢ <;> first | exact this | exact this.1
                          obtain ⟨bid', hit, hlb'⟩ := ih bx'.owner hnone hbo' k' (by omega)
                          refine ⟨bid', ?_, hlb'⟩
                          simp only [ownerIter, ownerParent, hbg, hal', ↓reduceIte]
                          exact hit
        have hstep0 : ∀ k ≤ s.boxes.length, ∃ bid', ownerIter s k (.box b) = some (.box bid') ∧ isLiveBoxB s bid' = true := by
          intro k hk
          cases k with
          | zero => exact ⟨b, rfl, by unfold isLiveBoxB; rw [hget]; exact hal⟩
          | succ k' =>
              have hbo0 : isLiveBoxOwnerB s bx.owner = true := by
                have := hbo b bx hget hal
                cases how : bx.owner <;> simp [how, isLiveBoxOwnerB] at this ⊢ <;> first | exact this | exact this.1
              obtain ⟨bid', hit, hlb'⟩ := hstep_box s.boxes.length bx.owner hres hbo0 k' (by omega)
              refine ⟨bid', ?_, hlb'⟩
              simp only [ownerIter, ownerParent, hget, hal, ↓reduceIte]
              exact hit
        -- 构造长度为 s.boxes.length + 1 的盒索引表，全 < s.boxes.length
        have hbuild : ∀ m ≤ s.boxes.length + 1,
            (boxIterIds s b m).length = m ∧
            (∀ x ∈ boxIterIds s b m, x < s.boxes.length) ∧
            (∀ i < m, ∃ bid, ownerIter s i (.box b) = some (.box bid) ∧ (boxIterIds s b m)[i]? = some bid) := by
          intro m; induction m with
          | zero => intro _; exact ⟨rfl, fun _ h => by simp [boxIterIds] at h, fun _ h => by omega⟩
          | succ m ihm =>
              intro hm
              obtain ⟨hlen, hlt, hget'⟩ := ihm (by omega)
              obtain ⟨bid, hit, hlb⟩ := hstep0 m (by omega)
              have hbid_lt : bid < s.boxes.length := by
                unfold isLiveBoxB at hlb
                cases hbg : s.boxes[bid]? with
                | none => rw [hbg] at hlb; cases hlb
                | some _ => exact (List.getElem?_eq_some_iff.mp hbg).1
              simp only [boxIterIds, hit]
              refine ⟨by simp [hlen], fun x hx => ?_, fun i hi => ?_⟩
              · simp only [List.mem_append, List.mem_singleton] at hx
                rcases hx with hx' | rfl
                · exact hlt x hx'
                · exact hbid_lt
              · by_cases him : i < m
                · obtain ⟨bi, hiti, hgi⟩ := hget' i him
                  refine ⟨bi, hiti, ?_⟩
                  rw [List.getElem?_append_left (by omega)]
                  exact hgi
                · have hieq : i = m := by omega
                  subst hieq
                  refine ⟨bid, hit, ?_⟩
                  rw [List.getElem?_append_right (by omega)]
                  simp [hlen]
        obtain ⟨hlen, hlt, hget'⟩ := hbuild (s.boxes.length + 1) (Nat.le_refl _)
        have hnotnd : ¬ (boxIterIds s b (s.boxes.length + 1)).Nodup := by
          intro hnd
          have := nodup_nat_lt_length s.boxes.length (boxIterIds s b (s.boxes.length + 1)) hnd hlt
          omega
        obtain ⟨i, j, hij, hj, heq, _⟩ := list_not_nodup_exists_dup hnotnd
        rw [hlen] at hj
        obtain ⟨bi, hiti, hgi⟩ := hget' i (by omega)
        obtain ⟨bj, hitj, hgj⟩ := hget' j hj
        rw [hgi, hgj, Option.some.injEq] at heq; subst heq
        have hsplit : j = i + (j - i) := by omega
        rw [hsplit, ownerIter_add s i (j - i) (.box b) (.box bi) hiti] at hitj
        have hf := ownerStepsToNone_false_of_cycle (by omega) hitj (s.boxes.length + s.handles.length + 1)
        rw [hown (.box bi)] at hf; cases hf
  exact hres_some

private def isLiveOwnNodeB (s : HeapState) : BoxOwner → Bool
  | .box b => isLiveBoxB s b
  | .handle h =>
      match s.handles[h]? with
      | some hs => hs.state == .live
      | none => false
  | _ => false

private def distToTarget (s : HeapState) (target : BoxOwner → Bool) : Nat → BoxOwner → Option Nat
  | 0, _ => none
  | n + 1, node =>
      if target node then some 0
      else match ownerParent s node with
        | none => none
        | some p => (distToTarget s target n p).map (· + 1)

private theorem distToTarget_some_iff_reaches {s : HeapState} {target : BoxOwner → Bool} :
    ∀ {n : Nat} {u : BoxOwner},
      (∃ d, distToTarget s target n u = some d) ↔ reachesTarget s target n u = true := by
  intro n; induction n with
  | zero => intro u; simp [distToTarget, reachesTarget]
  | succ n ih =>
      intro u
      simp only [distToTarget, reachesTarget]
      split
      · simp
      · cases ownerParent s u with
        | none => simp
        | some p =>
            constructor
            · rintro ⟨d, hd⟩
              simp only [Option.map_eq_some_iff] at hd
              obtain ⟨d', hd', _⟩ := hd
              exact ih.mp ⟨d', hd'⟩
            · intro hr
              obtain ⟨d', hd'⟩ := ih.mpr hr
              exact ⟨d' + 1, by simp [hd']⟩

private theorem distToTarget_lt_of_ownAcyclic {s : HeapState} {target : BoxOwner → Bool}
    (hown : OwnAcyclic s) :
    ∀ {n u d}, distToTarget s target n u = some d →
      d < s.boxes.length + s.handles.length + 1 := by
  -- 路径上所有非 target 节点都是 ownerParent = some _ 的节点，共 d 步不重复
  have hiter : ∀ n u d, distToTarget s target n u = some d →
      ownerStepsToNone s d u = false := by
    intro n; induction n with
    | zero => intro _ _ h; cases h
    | succ n ih =>
        intro u d h
        simp only [distToTarget] at h
        split at h
        · simp only [Option.some.injEq] at h; subst h; rfl
        · cases hp : ownerParent s u with
          | none => rw [hp] at h; cases h
          | some p =>
              rw [hp] at h
              simp only [Option.map_eq_some_iff] at h
              obtain ⟨d', hd', rfl⟩ := h
              simp only [ownerStepsToNone, hp]
              exact ih p d' hd'
  intro n u d hd
  have hf := hiter n u d hd
  have ht := hown u
  apply Classical.byContradiction
  intro hge
  have hle : s.boxes.length + s.handles.length + 1 ≤ d := by omega
  have ht' := ownerStepsToNone_mono_fuel hle ht
  rw [hf] at ht'; cases ht'

private theorem distToTarget_mono {s : HeapState} {target : BoxOwner → Bool} :
    ∀ {m n u d}, m ≤ n → distToTarget s target m u = some d → distToTarget s target n u = some d := by
  intro m; induction m with
  | zero => intro _ _ _ _ h; cases h
  | succ m ih =>
      intro n u d hmn h
      cases n with
      | zero => omega
      | succ n =>
          simp only [distToTarget] at h ⊢
          split at h
          · simp_all
          · rename_i hnt
            simp only [hnt, Bool.false_eq_true, ↓reduceIte]
            cases hp : ownerParent s u with
            | none => rw [hp] at h; cases h
            | some p =>
                rw [hp] at h
                simp only [Option.map_eq_some_iff] at h
                obtain ⟨d', hd', rfl⟩ := h
                simp [ih (n := n) (by omega) hd']

private theorem distToTarget_step_child {s : HeapState} {target : BoxOwner → Bool}
    (hown : OwnAcyclic s)
    (htarg : ∀ u, isLiveOwnNodeB s u = true → target u = false)
    {v u : BoxOwner} {d : Nat}
    (hvLive : isLiveOwnNodeB s v = true)
    (hpar : ownerParent s v = some u)
    (hu : distToTarget s target (s.boxes.length + s.handles.length + 1) u = some d) :
    distToTarget s target (s.boxes.length + s.handles.length + 1) v = some (d + 1) := by
  let K := s.boxes.length + s.handles.length + 1
  have htv : target v = false := htarg v hvLive
  have hdk : distToTarget s target (K + 1) v = some (d + 1) := by
    rw [distToTarget]
    simp only [htv, Bool.false_eq_true, ↓reduceIte, hpar]
    dsimp only [K]
    rw [hu]; rfl
  have hd1_lt : d + 1 < K := distToTarget_lt_of_ownAcyclic hown hdk
  -- distToTarget 在步数 d + 2 ≤ K 内即已得出 some (d + 1)
  have hexact : ∀ m x dx, distToTarget s target m x = some dx → distToTarget s target (dx + 1) x = some dx := by
    intro m; induction m with
    | zero => intro _ _ h; cases h
    | succ m ih =>
        intro x dx h
        simp only [distToTarget] at h
        split at h
        · rename_i ht; simp only [Option.some.injEq] at h; subst h; simp [distToTarget, ht]
        · rename_i hnt
          cases hp : ownerParent s x with
          | none => rw [hp] at h; cases h
          | some p =>
              rw [hp] at h
              simp only [Option.map_eq_some_iff] at h
              obtain ⟨dx', hdx', rfl⟩ := h
              rw [distToTarget]
              simp only [hnt, Bool.false_eq_true, ↓reduceIte, hp, ih p dx' hdx', Option.map_some]
  have hsmall := hexact (K + 1) v (d + 1) hdk
  exact distToTarget_mono (by omega) hsmall

private theorem teardownSubtreeStep_none_empty {s : HeapState} {target : BoxOwner → Bool}
    (hown : OwnAcyclic s)
    (htarg : ∀ u, isLiveOwnNodeB s u = true → target u = false)
    (hnone : teardownSubtreeStep s target = none) :
    ∀ u, isLiveOwnNodeB s u = true →
      reachesTarget s target (s.boxes.length + s.handles.length + 1) u = false := by
  let K := s.boxes.length + s.handles.length + 1
  -- 先分解 hnone 得出三条无人匹配的否定命题
  simp only [teardownSubtreeStep] at hnone
  cases h1 : (enumList s.handles).find? (fun hp => hp.2.state == .live && hp.2.guardCount > 0 && (!target (.handle hp.1) && reachesTarget s target K (.handle hp.1))) with
  | some p => rw [h1] at hnone; cases hnone
  | none =>
      rw [h1] at hnone
      cases h2 : (enumList s.boxes).find? (fun bp => bp.2.alive && (!target (.box bp.1) && reachesTarget s target K (.box bp.1)) && !hasLiveChildBox s (.box bp.1) && !hasLiveChildHandle s (.box bp.1)) with
      | some p =>
          rw [h2] at hnone
          rcases p with ⟨b, bx⟩
          dsimp only at hnone
          cases he : bx.gcEdges <;> rw [he] at hnone <;> cases hnone
      | none =>
          rw [h2] at hnone
          cases h3 : (enumList s.handles).find? (fun hp => hp.2.state == .live && hp.2.guardCount == 0 && (!target (.handle hp.1) && reachesTarget s target K (.handle hp.1)) && !hasLiveChildBox s (.handle hp.1)) with
          | some p =>
              rw [h3] at hnone
              rcases p with ⟨h, hs⟩
              dsimp only at hnone
              cases he : hs.gcEdges <;> rw [he] at hnone <;> cases hnone
          | none =>
              have hno1 : ∀ h hs, s.handles[h]? = some hs → hs.state = .live → 0 < hs.guardCount →
                  reachesTarget s target K (.handle h) = true → False := by
                intro h hs hget hst hgc hreach
                have hmem := mem_enumList_iff.mpr hget
                have hpred : (hs.state == .live && decide (hs.guardCount > 0) && (!target (.handle h) && reachesTarget s target K (.handle h))) = true := by
                  have hlv : isLiveOwnNodeB s (.handle h) = true := by simp [isLiveOwnNodeB, hget, hst]
                  simp [hst, hgc, htarg _ hlv, hreach]
                have hf := List.find?_eq_none.mp h1 (h, hs) hmem
                simp [hpred] at hf
              have hno2 : ∀ b bx, s.boxes[b]? = some bx → bx.alive = true →
                  reachesTarget s target K (.box b) = true →
                  hasLiveChildBox s (.box b) = false → hasLiveChildHandle s (.box b) = false → False := by
                intro b bx hget hal hreach hcb hch
                have hmem := mem_enumList_iff.mpr hget
                have hlv : isLiveOwnNodeB s (.box b) = true := by simp [isLiveOwnNodeB, isLiveBoxB, hget, hal]
                have hpred : (bx.alive && (!target (.box b) && reachesTarget s target K (.box b)) && !hasLiveChildBox s (.box b) && !hasLiveChildHandle s (.box b)) = true := by
                  simp [hal, htarg _ hlv, hreach, hcb, hch]
                have hf := List.find?_eq_none.mp h2 (b, bx) hmem
                simp [hpred] at hf
              have hno3 : ∀ h hs, s.handles[h]? = some hs → hs.state = .live → hs.guardCount = 0 →
                  reachesTarget s target K (.handle h) = true →
                  hasLiveChildBox s (.handle h) = false → False := by
                intro h hs hget hst hgc hreach hcb
                have hmem := mem_enumList_iff.mpr hget
                have hlv : isLiveOwnNodeB s (.handle h) = true := by simp [isLiveOwnNodeB, hget, hst]
                have hpred : (hs.state == .live && (hs.guardCount == 0) && (!target (.handle h) && reachesTarget s target K (.handle h)) && !hasLiveChildBox s (.handle h)) = true := by
                  simp [hst, hgc, htarg _ hlv, hreach, hcb]
                have hf := List.find?_eq_none.mp h3 (h, hs) hmem
                simp [hpred] at hf
              -- 对剩余高度 m ≥ K - d 归纳证无活节点可达 target
              have hmain : ∀ m u d, isLiveOwnNodeB s u = true →
                  distToTarget s target K u = some d → K - d ≤ m → False := by
                intro m; induction m with
                | zero =>
                    intro u d hlv hd hle
                    have := distToTarget_lt_of_ownAcyclic hown hd
                    omega
                | succ m ih =>
                    intro u d hlv hd hle
                    have hreach : reachesTarget s target K u = true := distToTarget_some_iff_reaches.mp ⟨d, hd⟩
                    have hdk : d < K := distToTarget_lt_of_ownAcyclic hown hd
                    cases u with
                    | stackComp _ => cases hlv
                    | gcObj _ => cases hlv
                    | box b =>
                        cases hcb : hasLiveChildBox s (.box b) with
                        | true =>
                            simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hcb
                            obtain ⟨bx', hmem', hal', how'⟩ := hcb
                            obtain ⟨b', hlt', hget'⟩ := List.getElem_of_mem hmem'
                            have hgetq : s.boxes[b']? = some bx' := by rw [List.getElem?_eq_getElem hlt', hget']
                            have hlv' : isLiveOwnNodeB s (.box b') = true := by simp [isLiveOwnNodeB, isLiveBoxB, hgetq, hal']
                            have hpar' : ownerParent s (.box b') = some (.box b) := by simp [ownerParent, hgetq, hal', how']
                            have hd' := distToTarget_step_child hown htarg hlv' hpar' hd
                            exact ih (.box b') (d + 1) hlv' hd' (by omega)
                        | false =>
                            cases hch : hasLiveChildHandle s (.box b) with
                            | true =>
                                simp only [hasLiveChildHandle, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hch
                                obtain ⟨hs', hmem', hst', how'⟩ := hch
                                obtain ⟨h', hlt', hget'⟩ := List.getElem_of_mem hmem'
                                have hgetq : s.handles[h']? = some hs' := by rw [List.getElem?_eq_getElem hlt', hget']
                                have hlv' : isLiveOwnNodeB s (.handle h') = true := by simp [isLiveOwnNodeB, hgetq, hst']
                                have hpar' : ownerParent s (.handle h') = some (.box b) := by
                                  simp [ownerParent, hgetq, hst', how', HandleOwner.toBoxOwner]
                                have hd' := distToTarget_step_child hown htarg hlv' hpar' hd
                                exact ih (.handle h') (d + 1) hlv' hd' (by omega)
                            | false =>
                                simp only [isLiveOwnNodeB, isLiveBoxB] at hlv
                                cases hget : s.boxes[b]? with
                                | none => rw [hget] at hlv; cases hlv
                                | some bx =>
                                    rw [hget] at hlv
                                    exact hno2 b bx hget hlv hreach hcb hch
                    | handle h =>
                        simp only [isLiveOwnNodeB] at hlv
                        cases hget : s.handles[h]? with
                        | none => rw [hget] at hlv; cases hlv
                        | some hs =>
                            rw [hget] at hlv
                            have hst : hs.state = .live := beq_iff_eq.mp hlv
                            by_cases hgc : 0 < hs.guardCount
                            · exact hno1 h hs hget hst hgc hreach
                            · have hgc0 : hs.guardCount = 0 := by omega
                              cases hcb : hasLiveChildBox s (.handle h) with
                              | true =>
                                  simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hcb
                                  obtain ⟨bx', hmem', hal', how'⟩ := hcb
                                  obtain ⟨b', hlt', hget'⟩ := List.getElem_of_mem hmem'
                                  have hgetq : s.boxes[b']? = some bx' := by rw [List.getElem?_eq_getElem hlt', hget']
                                  have hlv' : isLiveOwnNodeB s (.box b') = true := by simp [isLiveOwnNodeB, isLiveBoxB, hgetq, hal']
                                  have hpar' : ownerParent s (.box b') = some (.handle h) := by simp [ownerParent, hgetq, hal', how']
                                  have hd' := distToTarget_step_child hown htarg hlv' hpar' hd
                                  exact ih (.box b') (d + 1) hlv' hd' (by omega)
                              | false =>
                                  exact hno3 h hs hget hst hgc0 hreach hcb
              intro u hlv
              cases hr : reachesTarget s target K u with
              | false => rfl
              | true =>
                  obtain ⟨d, hd⟩ := distToTarget_some_iff_reaches.mpr hr
                  exact (hmain K u d hlv hd (by omega)).elim

-- ----------------------------------------------------------------------------
-- 8.4 后备清扫与级联排空不变式保持（detachWhiteEdges / teardown / drainCascade）
-- ----------------------------------------------------------------------------

private def HandleInvExcept (s : HeapState) (dangling : BoxOwner → Bool) : Prop :=
  ∀ (h : HandleId) (hs : HandleSlot), s.handles[h]? = some hs →
    match hs.state with
    | .free => hs.owner = none ∧ hs.guardCount = 0 ∧ hs.gcEdges = []
    | .deferred => hs.owner = none
    | .live =>
        match hs.owner with
        | some ow => isLiveHandleOwnerB s ow = true ∨ dangling ow.toBoxOwner = true
        | none => False

private theorem handleInv_iff_except_false (s : HeapState) :
    HandleInv s ↔ HandleInvExcept s (fun _ => false) := by
  constructor
  · intro hhi h hs hget
    have h' := hhi h hs hget
    cases hst : hs.state <;> simp only [hst] at h' ⊢
    · exact h'
    · cases how : hs.owner with
      | none => simp [how] at h'
      | some ow =>
          simp only [how] at h' ⊢
          left; cases ow <;> exact h'
    · exact h'
  · intro hhi h hs hget
    have h' := hhi h hs hget
    cases hst : hs.state <;> simp only [hst] at h' ⊢
    · exact h'
    · cases how : hs.owner with
      | none => simp [how] at h'
      | some ow =>
          simp only [how, Bool.false_eq_true, or_false] at h' ⊢
          cases ow <;> exact h'
    · exact h'

private theorem decRc_preserves_after_drop {s s1 : HeapState} {c : GcId} {dangling : BoxOwner → Bool}
    (hrc : RcConserved s)
    (hcLive : isLiveGc s c)
    (hlive : ∀ x, isLiveGcB s1 x = isLiveGcB s x)
    (hrcf : ∀ x, rcFieldOf s1 x = rcFieldOf s x)
    (hlen : s1.gcObjs.length = s.gcObjs.length)
    (hdeg : ∀ x, totalInDeg s1 x + (if x = c then 1 else 0) = totalInDeg s x)
    (hew1 : EdgesWellFormed s1) (hbo1 : BoxOwnerAlive s1) (hown1 : OwnAcyclic s1)
    (hhi1 : HandleInvExcept s1 dangling) :
    RcConserved (decRc s1 c) ∧ EdgesWellFormed (decRc s1 c) ∧ BoxOwnerAlive (decRc s1 c) ∧
    OwnAcyclic (decRc s1 c) ∧ HandleInvExcept (decRc s1 c) dangling := by
  have hmap := mapGcRc_struct s1 c (· - 1)
  rw [decRc_eq_map]
  have hc_lt : c < s1.gcObjs.length := by
    rw [hlen]
    unfold isLiveGc isLiveGcB at hcLive
    cases hget : s.gcObjs[c]? with
    | none => rw [hget] at hcLive; cases hcLive
    | some _ => exact (List.getElem?_eq_some_iff.mp hget).1
  have hpar_eq : ∀ x, ownerParent (mapGcRc s1 c (· - 1)) x = ownerParent s1 x := by
    intro x; cases x <;> simp [ownerParent, mapGcRc] <;> cases s1.gcObjs[c]? <;> rfl
  have hown2 : OwnAcyclic (mapGcRc s1 c (· - 1)) := by
    intro u
    have hlen_b : (mapGcRc s1 c (· - 1)).boxes.length = s1.boxes.length := by
      unfold mapGcRc; cases s1.gcObjs[c]? <;> rfl
    have hlen_h : (mapGcRc s1 c (· - 1)).handles.length = s1.handles.length := by
      unfold mapGcRc; cases s1.gcObjs[c]? <;> rfl
    rw [hlen_b, hlen_h]
    exact ownerStepsToNone_mono_sub (fun x => Or.inr (hpar_eq x)) (hown1 u)
  have hhi2 : HandleInvExcept (mapGcRc s1 c (· - 1)) dangling := by
    intro h hs hget
    have hhd_eq : (mapGcRc s1 c (· - 1)).handles = s1.handles := by unfold mapGcRc; cases s1.gcObjs[c]? <;> rfl
    rw [hhd_eq] at hget
    have h' := hhi1 h hs hget
    cases hst : hs.state <;> simp only [hst] at h' ⊢
    · exact h'
    · cases how : hs.owner with
      | none => simp [how] at h'
      | some ow =>
          simp only [how] at h' ⊢
          rcases h' with hliveOw | hdang
          · left
            cases ow with
            | stackComp cid =>
                simp only [isLiveHandleOwnerB] at hliveOw ⊢
                unfold mapGcRc; cases s1.gcObjs[c]? <;> exact hliveOw
            | gcObj gid =>
                simp only [isLiveHandleOwnerB] at hliveOw ⊢
                rw [hmap.1]; exact hliveOw
            | box bid =>
                simp only [isLiveHandleOwnerB] at hliveOw ⊢
                unfold mapGcRc; cases s1.gcObjs[c]? <;> exact hliveOw
          · right; exact hdang
    · exact h'
  refine ⟨?_, hmap.2.2.2.1 hew1, hmap.2.2.2.2.1 hbo1, hown2, hhi2⟩
  intro x hxLive
  have hxLive1 : isLiveGc s1 x := by unfold isLiveGc at hxLive ⊢; rw [hmap.1] at hxLive; exact hxLive
  have hxLive0 : isLiveGc s x := by unfold isLiveGc at hxLive1 ⊢; rw [hlive] at hxLive1; exact hxLive1
  have hrc0 := hrc x hxLive0
  have hdegx := hdeg x
  rw [hmap.2.1 x, hmap.2.2.1 x, hrcf x]
  by_cases hxc : x = c
  · subst hxc; simp only [hc_lt, and_self, ↓reduceIte] at hdegx ⊢; omega
  · simp only [hxc, false_and, ↓reduceIte] at hdegx ⊢; omega

private theorem stateMeasure_mapGcRc (s : HeapState) (o : GcId) (f : Nat → Nat) :
    stateMeasure (mapGcRc s o f) = stateMeasure s := by
  unfold mapGcRc
  cases hget : s.gcObjs[o]? with
  | none => rfl
  | some obj =>
      have hlt : o < s.gcObjs.length := (List.getElem?_eq_some_iff.mp hget).1
      have hobj : s.gcObjs[o] = obj := (List.getElem?_eq_some_iff.mp hget).2
      unfold stateMeasure
      have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.length + 1 else 0)
        s.gcObjs o { obj with rcField := f obj.rcField } hlt
      rw [hobj] at hset
      dsimp only at hset ⊢
      omega

private theorem teardownSubtreeStep_preserves {s s' : HeapState} {target : BoxOwner → Bool}
    (hrc : RcConserved s) (hew : EdgesWellFormed s) (hbo : BoxOwnerAlive s)
    (hown : OwnAcyclic s) (hhi : HandleInvExcept s target)
    (hstep : teardownSubtreeStep s target = some s') :
    RcConserved s' ∧ EdgesWellFormed s' ∧ BoxOwnerAlive s' ∧ OwnAcyclic s' ∧
    HandleInvExcept s' target ∧
    (∀ b, isLiveBoxB s' b = true → isLiveBoxB s b = true) ∧
    (∀ g, isLiveGcB s' g = isLiveGcB s g) ∧
    (s'.shadowSlots = s.shadowSlots ∧ s'.stackComps = s.stackComps) ∧
    stateMeasure s' + 1 = stateMeasure s := by
  let K := s.boxes.length + s.handles.length + 1
  simp only [teardownSubtreeStep] at hstep
  cases h1 : (enumList s.handles).find? (fun hp => hp.2.state == .live && hp.2.guardCount > 0 && (!target (.handle hp.1) && reachesTarget s target K (.handle hp.1))) with
  | some p =>
      rw [h1] at hstep
      rcases p with ⟨hid, hs⟩
      simp only [Option.some.injEq] at hstep; subst hstep
      have hmem := List.mem_of_find?_eq_some h1
      have hpred := List.find?_some h1
      have hget : s.handles[hid]? = some hs := mem_enumList_iff.mp hmem
      have hlt : hid < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[hid] = hs := (List.getElem?_eq_some_iff.mp hget).2
      have hst : hs.state = .live := by
        simp only [Bool.and_eq_true, beq_iff_eq] at hpred; exact hpred.1.1
      have hact : ∀ h, isActiveHandleB { s with handles := s.handles.set hid { hs with state := .deferred, owner := none } } h = isActiveHandleB s h := by
        intro h; unfold isActiveHandleB
        by_cases hh : h = hid
        · subst hh; simp only [getElem?_set_eq hlt, hget, hst]; rfl
        · simp [getElem?_set_ne hh]
      have hdeg : ∀ x, totalInDeg { s with handles := s.handles.set hid { hs with state := .deferred, owner := none } } x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles hid { hs with state := .deferred, owner := none } hlt
        rw [hhs_eq] at hset
        have hd1 : (HandleState.deferred != HandleState.free) = true := rfl
        have hl1 : (HandleState.live != HandleState.free) = true := rfl
        simp only [hst, hd1, hl1, ↓reduceIte] at hset ⊢; omega
      have hpar : ∀ x, ownerParent { s with handles := s.handles.set hid { hs with state := .deferred, owner := none } } x = none ∨
                       ownerParent { s with handles := s.handles.set hid { hs with state := .deferred, owner := none } } x = ownerParent s x := by
        intro x; cases x with
        | stackComp _ => exact Or.inr rfl
        | gcObj _ => exact Or.inr rfl
        | box _ => exact Or.inr rfl
        | handle h =>
            by_cases hh : h = hid
            · subst hh; left; simp [ownerParent, getElem?_set_eq hlt]
            · right; simp [ownerParent, getElem?_set_ne hh]
      refine ⟨fun x hx => by rw [hdeg]; exact hrc x hx, ?_, ?_, ?_, ?_, fun _ hb => hb, fun _ => rfl, ⟨rfl, rfl⟩, ?_⟩
      · rcases hew with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
        refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
        · intro hs' hhs' hne x hx
          rcases mem_of_set hhs' with rfl | hm
          · exact e8 hs (List.mem_of_getElem? hget) (by simp [hst]) x hx
          · exact e8 hs' hm hne x hx
        · intro hs' hhs' hfree
          rcases mem_of_set hhs' with rfl | hm
          · cases hfree
          · exact e9 hs' hm hfree
      · intro b bx hbg hal
        have h' := hbo b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rw [hact]; exact h'
      · intro u; simp only [List.length_set]
        exact ownerStepsToNone_mono_sub hpar (hown u)
      · intro h hs' hhg
        by_cases hh : h = hid
        · subst hh; simp only [getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg; rfl
        · simp only [getElem?_set_ne hh] at hhg; exact hhi h hs' hhg
      · unfold stateMeasure
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.length + (if hs'.state == .live then 1 else 0) else 0)
          s.handles hid { hs with state := .deferred, owner := none } hlt
        rw [hhs_eq] at hset
        have hd1 : (HandleState.deferred != HandleState.free) = true := rfl
        have hl1 : (HandleState.live != HandleState.free) = true := rfl
        have hd2 : (HandleState.deferred == HandleState.live) = false := rfl
        have hl2 : (HandleState.live == HandleState.live) = true := rfl
        simp only [hst, hd1, hl1, hd2, hl2, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
  | none =>
      rw [h1] at hstep
      cases h2 : (enumList s.boxes).find? (fun bp => bp.2.alive && (!target (.box bp.1) && reachesTarget s target K (.box bp.1)) && !hasLiveChildBox s (.box bp.1) && !hasLiveChildHandle s (.box bp.1)) with
      | some p =>
          rw [h2] at hstep
          rcases p with ⟨bid, bx⟩
          dsimp only at hstep
          have hmem := List.mem_of_find?_eq_some h2
          have hpred := List.find?_some h2
          have hget : s.boxes[bid]? = some bx := mem_enumList_iff.mp hmem
          have hlt : bid < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
          have hbx_eq : s.boxes[bid] = bx := (List.getElem?_eq_some_iff.mp hget).2
          simp only [Bool.and_eq_true, Bool.not_eq_true'] at hpred
          obtain ⟨⟨⟨hal, _⟩, hnocb⟩, hnoch⟩ := hpred
          cases hedges : bx.gcEdges with
          | cons c rest =>
              rw [hedges] at hstep
              simp only [Option.some.injEq] at hstep; subst hstep
              let s1 : HeapState := { s with boxes := s.boxes.set bid { bx with gcEdges := rest } }
              have hrem : removeEdgeFromLoc s (.box bid) c = some s1 := by
                simp [removeEdgeFromLoc, hget, hal, hedges, removeFirst, s1]
              have hr := removeEdgeFromLoc_struct hrem
              obtain ⟨hcLive, hew1⟩ := hr.2.2.2.2.1 hew
              have hbxLive1 : ∀ b, isLiveBoxB s1 b = isLiveBoxB s b := by
                intro b; unfold isLiveBoxB
                by_cases hb : b = bid
                · subst hb; simp [s1, getElem?_set_eq hlt, hget]
                · simp [s1, getElem?_set_ne hb]
              have hown1 : OwnAcyclic s1 := by
                intro u; simp only [s1, List.length_set]
                apply ownerStepsToNone_mono_sub _ (hown u)
                intro x; right; cases x with
                | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
                | box b =>
                    by_cases hb : b = bid
                    · subst hb; simp [ownerParent, getElem?_set_eq hlt, hget]
                    · simp [ownerParent, getElem?_set_ne hb]
              have hhi1 : HandleInvExcept s1 target := by
                intro h hs hhg
                have h' := hhi h hs hhg
                cases hst : hs.state <;> simp only [hst] at h' ⊢
                · exact h'
                · cases how : hs.owner with
                  | none => simp [how] at h'
                  | some ow =>
                      simp only [how] at h' ⊢
                      rcases h' with hl | hd
                      · left; cases ow with
                        | stackComp _ => exact hl
                        | gcObj _ => exact hl
                        | box b => simp only [isLiveHandleOwnerB]; rw [hbxLive1]; exact hl
                      · right; exact hd
                · exact h'
              have hdec := decRc_preserves_after_drop hrc hcLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1 (hr.2.2.2.2.2.1 hbo) hown1 hhi1
              refine ⟨hdec.1, hdec.2.1, hdec.2.2.1, hdec.2.2.2.1, hdec.2.2.2.2, ?_, ?_, ?_, ?_⟩
              · intro b hb
                rw [← hbxLive1 b]
                have hbeq : (decRc s1 c).boxes = s1.boxes := by unfold decRc; cases s1.gcObjs[c]? <;> rfl
                unfold isLiveBoxB at hb ⊢; rw [hbeq] at hb; exact hb
              · intro g
                rw [decRc_eq_map, (mapGcRc_struct s1 c (· - 1)).1, hr.1]
              · unfold decRc; cases s1.gcObjs[c]? <;> exact ⟨rfl, rfl⟩
              · rw [decRc_eq_map, stateMeasure_mapGcRc]
                unfold stateMeasure
                have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.length + 1 else 0)
                  s.boxes bid { bx with gcEdges := rest } hlt
                rw [hbx_eq] at hset
                simp only [hal, ↓reduceIte, hedges, List.length_cons] at hset ⊢; omega
          | nil =>
              rw [hedges] at hstep
              simp only [Option.some.injEq] at hstep; subst hstep
              let s' : HeapState := { s with boxes := s.boxes.set bid { bx with alive := false, gcEdges := [] } }
              have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
                intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0)
                  s.boxes bid { bx with alive := false, gcEdges := [] } hlt
                rw [hbx_eq] at hset
                simp only [s', hal, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
              have hpar : ∀ x, ownerParent s' x = none ∨ ownerParent s' x = ownerParent s x := by
                intro x; cases x with
                | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | handle _ => exact Or.inr rfl
                | box b =>
                    by_cases hb : b = bid
                    · subst hb; left; simp [ownerParent, s', getElem?_set_eq hlt]
                    · right; simp [ownerParent, s', getElem?_set_ne hb]
              have hbxLive_sub : ∀ b, isLiveBoxB s' b = true → isLiveBoxB s b = true := by
                intro b hb; unfold isLiveBoxB at hb ⊢
                by_cases hbb : b = bid
                · subst hbb; simp [s', getElem?_set_eq hlt] at hb
                · simpa [s', getElem?_set_ne hbb] using hb
              refine ⟨fun x hx => by rw [hdeg]; exact hrc x hx, ?_, ?_, ?_, ?_, hbxLive_sub, fun _ => rfl, ⟨rfl, rfl⟩, ?_⟩
              · rcases hew with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
                refine ⟨e1, e2, e3, e4, e5, ?_, ?_, e8, e9⟩
                · intro bx' hbx' hal' x hx
                  rcases mem_of_set hbx' with rfl | hm
                  · cases hal'
                  · exact e6 bx' hm hal' x hx
                · intro bx' hbx' hal'
                  rcases mem_of_set hbx' with rfl | hm
                  · rfl
                  · exact e7 bx' hm hal'
              · intro b bx' hbg hal'
                by_cases hbb : b = bid
                · subst hbb; simp [getElem?_set_eq hlt] at hbg; subst hbg; cases hal'
                · simp only [getElem?_set_ne hbb] at hbg
                  have h' := hbo b bx' hbg hal'
                  cases how : bx'.owner <;> simp only [how] at h' ⊢
                  · exact h'
                  · exact h'
                  · rename_i pbid
                    have hne : pbid ≠ bid := by
                      intro heq; subst heq
                      have hany : hasLiveChildBox s (.box pbid) = true := by
                        simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                        exact ⟨bx', List.mem_of_getElem? hbg, hal', how⟩
                      rw [hany] at hnocb; cases hnocb
                    refine ⟨?_, h'.2⟩
                    unfold isLiveBoxB; simp only [getElem?_set_ne hne]; exact h'.1
                  · exact h'
              · intro u; simp only [List.length_set]
                exact ownerStepsToNone_mono_sub hpar (hown u)
              · intro h hs hhg
                have h' := hhi h hs hhg
                cases hst : hs.state <;> simp only [hst] at h' ⊢
                · exact h'
                · cases how : hs.owner with
                  | none => simp [how] at h'
                  | some ow =>
                      simp only [how] at h' ⊢
                      rcases h' with hl | hd
                      · left; cases ow with
                        | stackComp _ => exact hl
                        | gcObj _ => exact hl
                        | box pbid =>
                            have hne : pbid ≠ bid := by
                              intro heq; subst heq
                              have hany : hasLiveChildHandle s (.box pbid) = true := by
                                simp only [hasLiveChildHandle, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                                exact ⟨hs, List.mem_of_getElem? hhg, hst, how⟩
                              rw [hany] at hnoch; cases hnoch
                            simp only [isLiveHandleOwnerB, isLiveBoxB, getElem?_set_ne hne]; exact hl
                      · right; exact hd
                · exact h'
              · unfold stateMeasure
                have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.length + 1 else 0)
                  s.boxes bid { bx with alive := false, gcEdges := [] } hlt
                rw [hbx_eq] at hset
                simp only [hal, hedges, List.length_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      | none =>
          rw [h2] at hstep
          cases h3 : (enumList s.handles).find? (fun hp => hp.2.state == .live && hp.2.guardCount == 0 && (!target (.handle hp.1) && reachesTarget s target K (.handle hp.1)) && !hasLiveChildBox s (.handle hp.1)) with
          | none => rw [h3] at hstep; cases hstep
          | some p =>
              rw [h3] at hstep
              rcases p with ⟨hid, hs⟩
              dsimp only at hstep
              have hmem := List.mem_of_find?_eq_some h3
              have hpred := List.find?_some h3
              have hget : s.handles[hid]? = some hs := mem_enumList_iff.mp hmem
              have hlt : hid < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
              have hhs_eq : s.handles[hid] = hs := (List.getElem?_eq_some_iff.mp hget).2
              simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hpred
              obtain ⟨⟨⟨hst, _⟩, _⟩, hnocb⟩ := hpred
              cases hedges : hs.gcEdges with
              | cons c rest =>
                  rw [hedges] at hstep
                  simp only [Option.some.injEq] at hstep; subst hstep
                  let s1 : HeapState := { s with handles := s.handles.set hid { hs with gcEdges := rest } }
                  have hrem : removeEdgeFromLoc s (.handle hid) c = some s1 := by
                    simp [removeEdgeFromLoc, hget, hst, hedges, removeFirst, s1]
                  have hr := removeEdgeFromLoc_struct hrem
                  obtain ⟨hcLive, hew1⟩ := hr.2.2.2.2.1 hew
                  have hown1 : OwnAcyclic s1 := by
                    intro u; simp only [s1, List.length_set]
                    apply ownerStepsToNone_mono_sub _ (hown u)
                    intro x; right; cases x with
                    | stackComp _ => rfl | gcObj _ => rfl | box _ => rfl
                    | handle h =>
                        by_cases hh : h = hid
                        · subst hh; simp [ownerParent, getElem?_set_eq hlt, hget]
                        · simp [ownerParent, getElem?_set_ne hh]
                  have hhi1 : HandleInvExcept s1 target := by
                    intro h hs' hhg
                    by_cases hh : h = hid
                    · subst hh; simp only [s1, getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg
                      have h' := hhi h hs hget
                      dsimp only [s1]
                      simpa [hst, isLiveHandleOwnerB, isLiveCompB, isLiveGcB, isLiveBoxB] using h'
                    · simp only [s1, getElem?_set_ne hh] at hhg; exact hhi h hs' hhg
                  have hdec := decRc_preserves_after_drop hrc hcLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1 (hr.2.2.2.2.2.1 hbo) hown1 hhi1
                  refine ⟨hdec.1, hdec.2.1, hdec.2.2.1, hdec.2.2.2.1, hdec.2.2.2.2, ?_, ?_, ?_, ?_⟩
                  · intro b hb
                    have hbeq : (decRc s1 c).boxes = s1.boxes := by unfold decRc; cases s1.gcObjs[c]? <;> rfl
                    unfold isLiveBoxB at hb ⊢; rw [hbeq] at hb; exact hb
                  · intro g; rw [decRc_eq_map, (mapGcRc_struct s1 c (· - 1)).1, hr.1]
                  · unfold decRc; cases s1.gcObjs[c]? <;> exact ⟨rfl, rfl⟩
                  · rw [decRc_eq_map, stateMeasure_mapGcRc]
                    unfold stateMeasure
                    have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.length + (if hs'.state == .live then 1 else 0) else 0)
                      s.handles hid { hs with gcEdges := rest } hlt
                    rw [hhs_eq] at hset
                    have hl1 : (HandleState.live != HandleState.free) = true := rfl
                    have hl2 : (HandleState.live == HandleState.live) = true := rfl
                    simp only [hst, hl1, hl2, hedges, List.length_cons, ↓reduceIte] at hset ⊢; omega
              | nil =>
                  rw [hedges] at hstep
                  simp only [Option.some.injEq] at hstep; subst hstep
                  let s' : HeapState := { s with handles := s.handles.set hid { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
                  have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
                    intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                    have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
                      s.handles hid { state := .free, owner := none, guardCount := 0, gcEdges := [] } hlt
                    rw [hhs_eq] at hset
                    have hl1 : (HandleState.live != HandleState.free) = true := rfl
                    have hf1 : (HandleState.free != HandleState.free) = false := rfl
                    dsimp only [s']
                    simp only [hst, hl1, hf1, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
                  have hpar : ∀ x, ownerParent s' x = none ∨ ownerParent s' x = ownerParent s x := by
                    intro x; cases x with
                    | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | box _ => exact Or.inr rfl
                    | handle h =>
                        by_cases hh : h = hid
                        · subst hh; left; simp [ownerParent, s', getElem?_set_eq hlt]
                        · right; simp [ownerParent, s', getElem?_set_ne hh]
                  refine ⟨fun x hx => by rw [hdeg]; exact hrc x hx, ?_, ?_, ?_, ?_, fun _ hb => hb, fun _ => rfl, ⟨rfl, rfl⟩, ?_⟩
                  · rcases hew with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
                    refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
                    · intro hs' hhs' hne x hx
                      rcases mem_of_set hhs' with rfl | hm
                      · exact absurd rfl hne
                      · exact e8 hs' hm hne x hx
                    · intro hs' hhs' hfree
                      rcases mem_of_set hhs' with rfl | hm
                      · simp
                      · exact e9 hs' hm hfree
                  · intro b bx hbg hal
                    have h' := hbo b bx hbg hal
                    cases how : bx.owner <;> simp only [how] at h' ⊢
                    · exact h'
                    · exact h'
                    · exact h'
                    · rename_i phid
                      have hne : phid ≠ hid := by
                        intro heq; subst heq
                        have hany : hasLiveChildBox s (.handle phid) = true := by
                          simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                          exact ⟨bx, List.mem_of_getElem? hbg, hal, how⟩
                        rw [hany] at hnocb; cases hnocb
                      unfold isActiveHandleB; simp only [getElem?_set_ne hne]; exact h'
                  · intro u; simp only [List.length_set]
                    exact ownerStepsToNone_mono_sub hpar (hown u)
                  · intro h hs' hhg
                    by_cases hh : h = hid
                    · subst hh; simp only [getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg; exact ⟨rfl, rfl, rfl⟩
                    · simp only [getElem?_set_ne hh] at hhg; exact hhi h hs' hhg
                  · unfold stateMeasure
                    have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.length + (if hs'.state == .live then 1 else 0) else 0)
                      s.handles hid { state := .free, owner := none, guardCount := 0, gcEdges := [] } hlt
                    rw [hhs_eq] at hset
                    have hl1 : (HandleState.live != HandleState.free) = true := rfl
                    have hl2 : (HandleState.live == HandleState.live) = true := rfl
                    have hf1 : (HandleState.free != HandleState.free) = false := rfl
                    simp only [hst, hl1, hl2, hf1, hedges, List.length_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega

private theorem getElem?_enumFrom {α : Type} (xs : List α) :
    ∀ (k i : Nat), (enumFrom k xs)[i]? = xs[i]?.map (fun x => (k + i, x)) := by
  induction xs with
  | nil => intro _ _; simp [enumFrom]
  | cons x xs ih =>
      intro k i
      cases i with
      | zero => simp [enumFrom]
      | succ i' =>
          simp only [enumFrom, List.getElem?_cons_succ]
          rw [ih (k + 1) i']
          cases xs[i']? with
          | none => rfl
          | some v => simp [Nat.add_assoc, Nat.add_comm 1]

private theorem getElem?_map_enumList {α β : Type} (xs : List α) (f : Nat × α → β) (i : Nat) :
    ((enumList xs).map f)[i]? = xs[i]?.map (fun x => f (i, x)) := by
  rw [List.getElem?_map, enumList, getElem?_enumFrom]
  cases xs[i]? <;> simp

private theorem length_enumFrom {α : Type} (xs : List α) : ∀ k, (enumFrom k xs).length = xs.length := by
  induction xs with
  | nil => intro _; rfl
  | cons _ xs ih => intro k; simp [enumFrom, ih]

private theorem length_enumList {α : Type} (xs : List α) : (enumList xs).length = xs.length :=
  length_enumFrom xs 0

private theorem sumBy_map {α β : Type} (f : β → Nat) (g : α → β) (xs : List α) :
    sumBy f (xs.map g) = sumBy (fun x => f (g x)) xs := by
  induction xs with
  | nil => rfl
  | cons x xs ih => simp [sumBy, ih]

private theorem resolveBoxHost_mono {s : HeapState} :
    ∀ {m n : Nat} {ow : BoxOwner} {h : UltimateHost},
      m ≤ n → resolveBoxHost s m ow = some h → resolveBoxHost s n ow = some h := by
  intro m; induction m with
  | zero => intro _ _ _ _ h; cases h
  | succ m ih =>
      intro n ow h hmn hres
      cases n with
      | zero => omega
      | succ n =>
          cases ow with
          | stackComp _ => exact hres
          | gcObj _ => exact hres
          | handle _ => exact hres
          | box bid =>
              simp only [resolveBoxHost] at hres ⊢
              cases hget : s.boxes[bid]? with
              | none => rw [hget] at hres; cases hres
              | some bx =>
                  rw [hget] at hres
                  cases hal : bx.alive with
                  | false => simp [hal] at hres
                  | true =>
                      simp only [hal, ↓reduceIte] at hres ⊢
                      exact ih (by omega) hres

private theorem boxUltimateHost_parent_eq {s : HeapState}
    (hba : BoxAcyclic s) {b p : BoxId} {bx : UniqueBox}
    (hget : s.boxes[b]? = some bx) (hal : bx.alive = true) (how : bx.owner = .box p)
    (hpLive : isLiveBoxB s p = true) :
    boxUltimateHost s b = boxUltimateHost s p := by
  unfold boxUltimateHost
  simp only [hget, hal, ↓reduceIte, how]
  unfold isLiveBoxB at hpLive
  cases hpg : s.boxes[p]? with
  | none => rw [hpg] at hpLive; cases hpLive
  | some bxP =>
      rw [hpg] at hpLive
      simp only [hpLive, ↓reduceIte]
      have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
      cases hlen : s.boxes.length with
      | zero => rw [hlen] at hlt; exact absurd hlt (Nat.not_lt_zero _)
      | succ m =>
          obtain ⟨hb, hresb⟩ := hba b bx hget hal
          rw [how, hlen] at hresb
          have hstep : resolveBoxHost s (m + 1) (.box p) = resolveBoxHost s m bxP.owner := by
            simp [resolveBoxHost, hpg, hpLive]
          rw [hstep] at hresb ⊢
          have hmono := resolveBoxHost_mono (Nat.le_succ m) hresb
          rw [hresb, hmono]

private theorem detachWhiteEdges_preserves {s : HeapState}
    (hInv : HeapInv s) (hRoot : AllLiveRooted s) :
    let M := computeMarkSet s .full
    let W := fun o => isLiveGcB s o && !M o
    let s1 := detachWhiteEdges s M W
    RcConserved s1 ∧ EdgesWellFormed s1 ∧ BoxOwnerAlive s1 ∧ OwnAcyclic s1 ∧
    HandleInvExcept s1 (whiteDanglingTarget s1 W) ∧
    AllLiveRooted s1 ∧
    (∀ o, isLiveGcB s1 o = (isLiveGcB s o && M o)) ∧
    (∀ o, isLiveGcB s1 o = true → W o = false) := by
  intro M W s1
  have hMsub : ∀ x, M x = true → Reachable s x := computeMarkSet_sub_reachable s .full
  have hMcomp : ∀ x, Reachable s x → M x = true := computeMarkSet_complete s .full
  have hWunreach : ∀ x, W x = true → ¬ Reachable s x := by
    intro x hW hr
    have hMx := hMcomp x hr
    simp only [W, hMx, Bool.not_true, Bool.and_false] at hW
    cases hW
  have hlive1 : ∀ x, isLiveGcB s1 x = (isLiveGcB s x && M x) := by
    intro x; unfold isLiveGcB
    simp only [s1, detachWhiteEdges, getElem?_map_enumList]
    cases hget : s.gcObjs[x]? with
    | none => simp
    | some obj =>
        simp only [Option.map_some]
        cases hd : obj.dead with
        | true =>
            have hW0 : W x = false := by simp [W, isLiveGcB, hget, hd]
            simp [hW0, hd]
        | false =>
            cases hMx : M x with
            | true =>
                have hW0 : W x = false := by simp [W, isLiveGcB, hget, hd, hMx]
                simp [hW0]
            | false =>
                have hW1 : W x = true := by simp [W, isLiveGcB, hget, hd, hMx]
                simp [hW1]
  have hbx1 : ∀ b, isLiveBoxB s1 b = (isLiveBoxB s b && !isBoxOwnedBySet s W b) := by
    intro b; unfold isLiveBoxB
    simp only [s1, detachWhiteEdges, getElem?_map_enumList]
    cases hget : s.boxes[b]? with
    | none => simp
    | some bx =>
        simp only [Option.map_some]
        cases hal : bx.alive with
        | false =>
            have hbw : isBoxInWhite s W b = false := by simp [isBoxInWhite, isLiveBoxB, hget, hal]
            simp [hbw, hal]
        | true =>
            cases how : isBoxOwnedBySet s W b with
            | true =>
                have hbw : isBoxInWhite s W b = true := by simp [isBoxInWhite, isLiveBoxB, hget, hal, how]
                simp [hbw]
            | false =>
                have hbw : isBoxInWhite s W b = false := by simp [isBoxInWhite, isLiveBoxB, hget, hal, how]
                simp [hbw, hal]
  have hdeg1 : ∀ x, totalInDeg s1 x = externalInDeg s W x := by
    intro x; unfold totalInDeg externalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
    have hgc : sumBy (fun obj : GcObj => if !obj.dead then obj.gcEdges.count x else 0) s1.gcObjs =
               sumBy (fun p : Nat × GcObj => if !p.2.dead && !W p.1 then p.2.gcEdges.count x else 0) (enumList s.gcObjs) := by
      simp only [s1, detachWhiteEdges, sumBy_map]
      apply sumBy_congr
      intro p _
      cases hW : W p.1 with
      | true => simp
      | false =>
          cases hd : p.2.dead with
          | true => simp [hd]
          | false => cases M p.1 <;> simp [hd]
    have hbx : sumBy (fun bx : UniqueBox => if bx.alive then bx.gcEdges.count x else 0) s1.boxes =
               sumBy (fun p : Nat × UniqueBox => if p.2.alive && !isBoxOwnedBySet s W p.1 then p.2.gcEdges.count x else 0) (enumList s.boxes) := by
      simp only [s1, detachWhiteEdges, sumBy_map]
      apply sumBy_congr
      intro p hp
      have hget : s.boxes[p.1]? = some p.2 := mem_enumList_iff.mp hp
      cases hal : p.2.alive with
      | false =>
          have hbw : isBoxInWhite s W p.1 = false := by simp [isBoxInWhite, isLiveBoxB, hget, hal]
          simp [hbw, hal]
      | true =>
          cases how : isBoxOwnedBySet s W p.1 with
          | true =>
              have hbw : isBoxInWhite s W p.1 = true := by simp [isBoxInWhite, isLiveBoxB, hget, hal, how]
              simp [hbw]
          | false =>
              have hbw : isBoxInWhite s W p.1 = false := by simp [isBoxInWhite, isLiveBoxB, hget, hal, how]
              simp [hbw, hal]
    simp only [s1, detachWhiteEdges] at hgc hbx ⊢
    omega
  have hW_ext0 : ∀ x, W x = true → externalInDeg s W x = 0 := by
    intro x hW
    have hlive : isLiveGc s x := by
      simp only [W, Bool.and_eq_true] at hW; exact hW.1
    have hW_eq : W = isUnmarkedLiveB s M := by
      funext o; simp [W, isUnmarkedLiveB]
    rw [hW_eq]
    exact externalInDeg_eq_zero_of_unreach hInv hRoot M hMsub hlive (hWunreach x hW)
  have htarget_live : ∀ x, isLiveGc s x → 0 < totalInDeg s1 x → isLiveGc s1 x := by
    intro x hxLive hpos
    unfold isLiveGc at hxLive ⊢
    rw [hlive1, hxLive, Bool.true_and]
    cases hMx : M x with
    | true => rfl
    | false =>
        have hW : W x = true := by simp [W, hxLive, hMx]
        have h0 := hW_ext0 x hW
        rw [hdeg1 x] at hpos
        omega
  refine ⟨?_, ?_, ?_, ?_, ?_, hRoot, hlive1, ?_⟩
  · -- RcConserved s1
    intro o hoLive1
    unfold isLiveGc at hoLive1
    rw [hlive1, Bool.and_eq_true] at hoLive1
    obtain ⟨hoLive, hMo⟩ := hoLive1
    have hWo : W o = false := by simp [W, hoLive, hMo]
    have hrc0 := hInv.rc o hoLive
    have hsplit := totalInDeg_eq_ext_add_int s W o
    have hrc1 : rcFieldOf s1 o = rcFieldOf s o - internalInDeg s W o := by
      unfold rcFieldOf
      simp only [s1, detachWhiteEdges, getElem?_map_enumList]
      unfold isLiveGcB at hoLive
      cases hget : s.gcObjs[o]? with
      | none => rw [hget] at hoLive; cases hoLive
      | some obj =>
          rw [hget] at hoLive
          have hd : obj.dead = false := by simp only [Bool.not_eq_true'] at hoLive; exact hoLive
          simp [hWo, hd, hMo]
    rw [hrc1, hdeg1 o]
    omega
  · -- EdgesWellFormed s1
    rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
    refine ⟨?_, ?_, e3, ?_, ?_, ?_, ?_, ?_, e9⟩
    · intro sl hsl x hx
      apply htarget_live x (e1 sl hsl x hx)
      unfold totalInDeg shadowInDeg
      have hpos : 0 < sumBy (fun sl' : ShadowSlot => countOpt sl'.target x) s.shadowSlots :=
        sumBy_pos_of_mem hsl (by simp [countOpt, hx])
      simp only [s1, detachWhiteEdges]; omega
    · intro sc hsc hal x hx
      apply htarget_live x (e2 sc hsc hal x hx)
      unfold totalInDeg stackCompInDeg
      have hpos : 0 < sumBy (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0) s.stackComps :=
        sumBy_pos_of_mem hsc (by simp [hal, List.count_pos_iff.mpr hx])
      simp only [s1, detachWhiteEdges]; omega
    · intro g hg hd x hx
      have hpos : 0 < totalInDeg s1 x := by
        unfold totalInDeg gcObjInDeg
        have hp : 0 < sumBy (fun obj : GcObj => if !obj.dead then obj.gcEdges.count x else 0) s1.gcObjs :=
          sumBy_pos_of_mem hg (by simp [hd, List.count_pos_iff.mpr hx])
        omega
      simp only [s1, detachWhiteEdges, List.mem_map] at hg
      obtain ⟨⟨gid, obj⟩, hmem, heq⟩ := hg
      have hobj_mem : obj ∈ s.gcObjs := List.mem_of_getElem? (mem_enumList_iff.mp hmem)
      cases hW : W gid with
      | true => simp [hW] at heq; subst heq; cases hd
      | false =>
          simp only [hW, Bool.false_eq_true, ↓reduceIte] at heq
          cases hdead : obj.dead with
          | true => simp [hdead] at heq; subst heq; rw [hdead] at hd; cases hd
          | false =>
              have hx' : x ∈ obj.gcEdges := by
                cases hM : M gid <;> simp [hdead, hM] at heq <;> subst heq <;> exact hx
              exact htarget_live x (e4 obj hobj_mem hdead x hx') hpos
    · intro g hg hd
      simp only [s1, detachWhiteEdges, List.mem_map] at hg
      obtain ⟨⟨gid, obj⟩, hmem, heq⟩ := hg
      have hobj_mem : obj ∈ s.gcObjs := List.mem_of_getElem? (mem_enumList_iff.mp hmem)
      cases hW : W gid with
      | true => simp [hW] at heq; subst heq; rfl
      | false =>
          simp only [hW, Bool.false_eq_true, ↓reduceIte] at heq
          cases hdead : obj.dead with
          | true => simp [hdead] at heq; subst heq; exact e5 obj hobj_mem hdead
          | false =>
              cases hM : M gid with
              | true => simp [hdead, hM] at heq; subst heq; cases hd
              | false => simp [hdead, hM] at heq; subst heq; rw [hdead] at hd; cases hd
    · intro bx hbx hal x hx
      have hpos : 0 < totalInDeg s1 x := by
        unfold totalInDeg boxInDeg
        have hp : 0 < sumBy (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0) s1.boxes :=
          sumBy_pos_of_mem hbx (by simp [hal, List.count_pos_iff.mpr hx])
        omega
      simp only [s1, detachWhiteEdges, List.mem_map] at hbx
      obtain ⟨⟨bid, bx0⟩, hmem, heq⟩ := hbx
      have hbx_mem : bx0 ∈ s.boxes := List.mem_of_getElem? (mem_enumList_iff.mp hmem)
      cases hbw : isBoxInWhite s W bid with
      | true => simp [hbw] at heq; subst heq; cases hal
      | false =>
          simp only [hbw, Bool.false_eq_true, ↓reduceIte] at heq; subst heq
          exact htarget_live x (e6 bx0 hbx_mem hal x hx) hpos
    · intro bx hbx hal
      simp only [s1, detachWhiteEdges, List.mem_map] at hbx
      obtain ⟨⟨bid, bx0⟩, hmem, heq⟩ := hbx
      have hbx_mem : bx0 ∈ s.boxes := List.mem_of_getElem? (mem_enumList_iff.mp hmem)
      cases hbw : isBoxInWhite s W bid with
      | true => simp [hbw] at heq; subst heq; rfl
      | false =>
          simp only [hbw, Bool.false_eq_true, ↓reduceIte] at heq; subst heq
          exact e7 bx0 hbx_mem hal
    · intro hs hhs hne x hx
      apply htarget_live x (e8 hs hhs hne x hx)
      unfold totalInDeg handleInDeg
      have hpos : 0 < sumBy (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0) s.handles :=
        sumBy_pos_of_mem hhs (by
          have hneb : (hs.state != .free) = true := by cases hst : hs.state <;> simp_all
          simp [hneb, List.count_pos_iff.mpr hx])
      simp only [s1, detachWhiteEdges]; omega
  · -- BoxOwnerAlive s1
    intro b bx1 hbg hal1
    simp only [s1, detachWhiteEdges, getElem?_map_enumList, Option.map_eq_some_iff] at hbg
    obtain ⟨bx, hget, heq⟩ := hbg
    cases hbw : isBoxInWhite s W b with
    | true => simp [hbw] at heq; subst heq; cases hal1
    | false =>
        simp only [hbw, Bool.false_eq_true, ↓reduceIte] at heq; subst heq
        have hnotW : isBoxOwnedBySet s W b = false := by
          unfold isBoxInWhite isLiveBoxB at hbw
          simp [hget, hal1] at hbw; exact hbw
        have h' := hInv.boxOwner b bx hget hal1
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · rename_i gid
          have hhost : boxUltimateHost s b = some (.gcObj gid) := by
            unfold boxUltimateHost
            have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
            cases hlen : s.boxes.length with
            | zero => rw [hlen] at hlt; exact absurd hlt (Nat.not_lt_zero _)
            | succ m => simp [resolveBoxHost, hget, hal1, how, h']
          have hWg : W gid = false := by
            unfold isBoxOwnedBySet at hnotW
            rw [hhost] at hnotW; exact hnotW
          have hMg : M gid = true := by
            simp only [W, h', Bool.true_and, Bool.not_eq_false'] at hWg; exact hWg
          rw [hlive1, h', hMg]; rfl
        · rename_i pbid
          have hhost : boxUltimateHost s b = boxUltimateHost s pbid :=
            boxUltimateHost_parent_eq hInv.boxAcyclic hget hal1 how h'.1
          have hnotWp : isBoxOwnedBySet s W pbid = false := by
            unfold isBoxOwnedBySet at hnotW ⊢; rw [← hhost]; exact hnotW
          refine ⟨?_, h'.2⟩
          rw [hbx1, h'.1, hnotWp]; rfl
        · exact h'
  · -- OwnAcyclic s1
    intro u
    have hlen_b : s1.boxes.length = s.boxes.length := by
      simp [s1, detachWhiteEdges, length_enumList]
    have hlen_h : s1.handles.length = s.handles.length := rfl
    rw [hlen_b, hlen_h]
    apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
    intro x; cases x with
    | stackComp _ => exact Or.inr rfl
    | gcObj _ => exact Or.inr rfl
    | handle _ => exact Or.inr rfl
    | box b =>
        simp only [ownerParent, s1, detachWhiteEdges, getElem?_map_enumList]
        cases hget : s.boxes[b]? with
        | none => exact Or.inr rfl
        | some bx =>
            simp only [Option.map_some]
            cases isBoxInWhite s W b with
            | true => left; simp
            | false => right; rfl
  · -- HandleInvExcept s1 (whiteDanglingTarget s1 W)
    intro h hs hhg
    have h' := hInv.handleInv h hs hhg
    cases hst : hs.state <;> simp only [hst] at h' ⊢
    · exact h'
    · cases how : hs.owner with
      | none => simp [how] at h'
      | some ow =>
          simp only [how] at h' ⊢
          cases ow with
          | stackComp cid => left; exact h'
          | gcObj gid =>
              cases hWg : W gid with
              | true => right; simp [whiteDanglingTarget, HandleOwner.toBoxOwner, hWg]
              | false =>
                  left; simp only [isLiveHandleOwnerB]
                  have hMg : M gid = true := by
                    simp only [W, h', Bool.true_and, Bool.not_eq_false'] at hWg; exact hWg
                  rw [hlive1, h', hMg]; rfl
          | box bid =>
              cases hlb : isLiveBoxB s1 bid with
              | true => left; exact hlb
              | false => right; simp [whiteDanglingTarget, HandleOwner.toBoxOwner, hlb]
    · exact h'
  · -- ∀ o, isLiveGcB s1 o = true → W o = false
    intro o ho
    rw [hlive1, Bool.and_eq_true] at ho
    simp [W, ho.2]

private theorem teardownWhiteHandlesFuel_preserves (W : GcId → Bool) :
    ∀ (k : Nat) (s : HeapState),
      stateMeasure s < k →
      RcConserved s → EdgesWellFormed s → BoxOwnerAlive s → OwnAcyclic s →
      HandleInvExcept s (whiteDanglingTarget s W) →
      AllLiveRooted s →
      (∀ o, isLiveGcB s o = true → W o = false) →
      let s' := teardownWhiteHandlesFuel W k s
      HeapInv s' ∧ AllLiveRooted s' := by
  intro k; induction k with
  | zero => intro _ hlt; omega
  | succ k ih =>
      intro s hlt hrc hew hbo hown hhi hroot hnoW
      simp only [teardownWhiteHandlesFuel]
      cases hstep : teardownOneWhiteHandle s W with
      | none =>
          have htarg : ∀ u, isLiveOwnNodeB s u = true → whiteDanglingTarget s W u = false := by
            intro u hlv
            cases u with
            | stackComp _ => rfl | gcObj _ => cases hlv
            | box b => simp [whiteDanglingTarget, isLiveOwnNodeB] at hlv ⊢; exact hlv
            | handle _ => rfl
          have hempty := teardownSubtreeStep_none_empty hown htarg hstep
          have hhi_full : HandleInv s := by
            intro h hs hhg
            have h' := hhi h hs hhg
            cases hst : hs.state <;> simp only [hst] at h' ⊢
            · exact h'
            · cases how : hs.owner with
              | none => simp [how] at h'
              | some ow =>
                  simp only [how] at h' ⊢
                  rcases h' with hliveOw | hdang
                  · cases ow <;> exact hliveOw
                  · exfalso
                    have hlv : isLiveOwnNodeB s (.handle h) = true := by simp [isLiveOwnNodeB, hhg, hst]
                    have hreach := hempty (.handle h) hlv
                    have hpar : ownerParent s (.handle h) = some ow.toBoxOwner := by
                      simp [ownerParent, hhg, hst, how]
                    have hrt : reachesTarget s (whiteDanglingTarget s W) (s.boxes.length + s.handles.length + 1) (.handle h) = true := by
                      rw [reachesTarget]
                      simp only [whiteDanglingTarget, Bool.false_eq_true, ↓reduceIte, hpar]
                      cases hsum : s.boxes.length + s.handles.length with
                      | zero =>
                          have hlt_h : h < s.handles.length := (List.getElem?_eq_some_iff.mp hhg).1
                          have hlt_sum := Nat.lt_of_lt_of_le hlt_h (Nat.le_add_left s.handles.length s.boxes.length)
                          rw [hsum] at hlt_sum; exact absurd hlt_sum (Nat.not_lt_zero _)
                      | succ m =>
                          rw [reachesTarget]; simp [hdang]
                    rw [hrt] at hreach; cases hreach
            · exact h'
          exact ⟨⟨hrc, hew, hbo, ownAcyclic_implies_boxAcyclic hbo hown, hown, hhi_full⟩, hroot⟩
      | some s' =>
          have hp := teardownSubtreeStep_preserves hrc hew hbo hown hhi hstep
          have hhi' : HandleInvExcept s' (whiteDanglingTarget s' W) := by
            intro h hs hhg
            have h' := hp.2.2.2.2.1 h hs hhg
            cases hst : hs.state <;> simp only [hst] at h' ⊢
            · exact h'
            · cases how : hs.owner with
              | none => simp [how] at h'
              | some ow =>
                  simp only [how] at h' ⊢
                  rcases h' with hl | hd
                  · left; exact hl
                  · right
                    cases ow with
                    | stackComp _ => exact hd
                    | gcObj _ => exact hd
                    | box b =>
                        simp only [whiteDanglingTarget, HandleOwner.toBoxOwner, Bool.not_eq_true'] at hd ⊢
                        cases hlb : isLiveBoxB s' b with
                        | false => rfl
                        | true => have := hp.2.2.2.2.2.1 b hlb; rw [hd] at this; cases this
            · exact h'
          have hroot' : AllLiveRooted s' := by
            unfold AllLiveRooted at hroot ⊢
            rw [hp.2.2.2.2.2.2.2.1.1, hp.2.2.2.2.2.2.2.1.2]; exact hroot
          have hnoW' : ∀ o, isLiveGcB s' o = true → W o = false := by
            intro o ho; rw [hp.2.2.2.2.2.2.1] at ho; exact hnoW o ho
          exact ih s' (by omega) hp.1 hp.2.1 hp.2.2.1 hp.2.2.2.1 hhi' hroot' hnoW'

private theorem drainOneZeroStep_preserves {s s' : HeapState}
    (hInv : HeapInv s) (hstep : drainOneZeroStep s = some s') :
    HeapInv s' ∧ (AllLiveRooted s → AllLiveRooted s') ∧ stateMeasure s' + 1 = stateMeasure s := by
  simp only [drainOneZeroStep] at hstep
  cases hfind : (enumList s.gcObjs).find? (fun p => !p.2.dead && p.2.rcField == 0) with
  | none => rw [hfind] at hstep; cases hstep
  | some p =>
      rw [hfind] at hstep
      rcases p with ⟨gid, obj⟩
      dsimp only at hstep
      have hmem := List.mem_of_find?_eq_some hfind
      have hpred := List.find?_some hfind
      have hget : s.gcObjs[gid]? = some obj := mem_enumList_iff.mp hmem
      have hlt : gid < s.gcObjs.length := (List.getElem?_eq_some_iff.mp hget).1
      have hg_eq : s.gcObjs[gid] = obj := (List.getElem?_eq_some_iff.mp hget).2
      simp only [Bool.and_eq_true, Bool.not_eq_true', beq_iff_eq] at hpred
      obtain ⟨hdead, hrc0⟩ := hpred
      cases hedges : obj.gcEdges with
      | cons c rest =>
          rw [hedges] at hstep
          simp only [Option.some.injEq] at hstep; subst hstep
          let s1 : HeapState := { s with gcObjs := s.gcObjs.set gid { obj with gcEdges := rest } }
          have hrem : removeEdgeFromLoc s (.gcObj gid) c = some s1 := by
            simp [removeEdgeFromLoc, hget, hdead, hedges, removeFirst, s1]
          have hr := removeEdgeFromLoc_struct hrem
          obtain ⟨hcLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
          have hown1 : OwnAcyclic s1 := by
            intro u
            apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
            intro x; right; cases x <;> rfl
          have hhi1 : HandleInvExcept s1 (fun _ => false) :=
            (handleInv_iff_except_false s1).mp (hr.2.2.2.2.2.2.2 hInv.handleInv)
          have hdec := decRc_preserves_after_drop hInv.rc hcLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1 (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 hhi1
          refine ⟨⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩, ?_, ?_⟩
          · intro hroot; unfold AllLiveRooted at hroot ⊢
            have hsh : (decRc s1 c).shadowSlots = s.shadowSlots := by unfold decRc; cases s1.gcObjs[c]? <;> rfl
            have hsc : (decRc s1 c).stackComps = s.stackComps := by unfold decRc; cases s1.gcObjs[c]? <;> rfl
            rw [hsh, hsc]; exact hroot
          · rw [decRc_eq_map, stateMeasure_mapGcRc]
            unfold stateMeasure
            have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.length + 1 else 0)
              s.gcObjs gid { obj with gcEdges := rest } hlt
            rw [hg_eq] at hset
            simp only [hdead, Bool.not_false, ↓reduceIte, hedges, List.length_cons] at hset ⊢; omega
      | nil =>
          rw [hedges] at hstep
          cases hsub : teardownSubtreeStep s (fun node => node == .gcObj gid) with
          | some s'' =>
              rw [hsub] at hstep
              simp only [Option.some.injEq] at hstep; subst hstep
              have hhi_ex : HandleInvExcept s (fun node => node == .gcObj gid) := by
                intro h hs hhg
                have h' := (handleInv_iff_except_false s).mp hInv.handleInv h hs hhg
                cases hst : hs.state <;> simp only [hst] at h' ⊢
                · exact h'
                · cases how : hs.owner with
                  | none => simp [how] at h'
                  | some ow => simp only [how, Bool.false_eq_true, or_false] at h' ⊢; left; exact h'
                · exact h'
              have hp := teardownSubtreeStep_preserves hInv.rc hInv.edges hInv.boxOwner hInv.ownAcyclic hhi_ex hsub
              -- 实际上 teardownSubtreeStep 不杀死 GcObj，因此原来所有 LiveHandle 的 owner 依然存活，直接得 HandleInv s''
              -- Wait: teardownSubtreeStep preserves HandleInvExcept s'' (fun _ => false) directly!
              have hhi0 : HandleInvExcept s (fun _ => false) := (handleInv_iff_except_false s).mp hInv.handleInv
              have hp0 : HandleInv s'' := by
                -- Re-check: if hs.state == .live, its owner in s was live (by hInv.handleInv).
                -- Since teardownSubtreeStep only kills a leaf box with !hasLiveChildHandle and never kills gcObj/stackComp,
                -- any remaining live handle in s'' STILL has a live owner!
                intro h hs hhg
                have h' := hp.2.2.2.2.1 h hs hhg
                cases hst : hs.state <;> simp only [hst] at h' ⊢
                · exact h'
                · cases how : hs.owner with
                  | none => simp [how] at h'
                  | some ow =>
                      simp only [how] at h' ⊢
                      rcases h' with hl | hd
                      · cases ow <;> exact hl
                      · cases ow with
                        | stackComp _ => simp [HandleOwner.toBoxOwner] at hd
                        | box _ => simp [HandleOwner.toBoxOwner] at hd
                        | gcObj g0 =>
                            have heqg : g0 = gid := by simpa [HandleOwner.toBoxOwner] using hd
                            subst heqg
                            dsimp only
                            rw [hp.2.2.2.2.2.2.1]
                            simp [isLiveGcB, hget, hdead]
                · exact h'
              refine ⟨⟨hp.1, hp.2.1, hp.2.2.1, ownAcyclic_implies_boxAcyclic hp.2.2.1 hp.2.2.2.1, hp.2.2.2.1, hp0⟩, ?_, hp.2.2.2.2.2.2.2.2⟩
              intro hroot; unfold AllLiveRooted at hroot ⊢
              rw [hp.2.2.2.2.2.2.2.1.1, hp.2.2.2.2.2.2.2.1.2]; exact hroot
          | none =>
              rw [hsub] at hstep
              simp only [Option.some.injEq] at hstep; subst hstep
              have htarg : ∀ u, isLiveOwnNodeB s u = true → (u == .gcObj gid) = false := by
                intro u hlv; cases u <;> first | rfl | cases hlv
              have hempty := teardownSubtreeStep_none_empty hInv.ownAcyclic htarg hsub
              let s' : HeapState := { s with gcObjs := s.gcObjs.set gid { obj with dead := true, gcEdges := [] } }
              have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
                intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
                have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.count x else 0)
                  s.gcObjs gid { obj with dead := true, gcEdges := [] } hlt
                rw [hg_eq] at hset
                dsimp only [s']
                simp only [hdead, Bool.not_false, Bool.not_true, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
              have hrc_zero : totalInDeg s gid = 0 := by
                have hliveg : isLiveGc s gid := by simp [isLiveGc, isLiveGcB, hget, hdead]
                have h := hInv.rc gid hliveg
                simp only [rcFieldOf, hget, hrc0] at h; exact h.symm
              have hlive_sub : ∀ x, isLiveGc s x → 0 < totalInDeg s x → isLiveGc s' x := by
                intro x hx hpos
                have hne : x ≠ gid := by intro heq; subst heq; omega
                unfold isLiveGc isLiveGcB at hx ⊢
                simp only [s', getElem?_set_ne hne]; exact hx
              have hbox_no_gid : ∀ (b : BoxId) (bx : UniqueBox), s.boxes[b]? = some bx → bx.alive = true → bx.owner ≠ .gcObj gid := by
                intro b bx hbg hal how
                have hlv : isLiveOwnNodeB s (.box b) = true := by simp [isLiveOwnNodeB, isLiveBoxB, hbg, hal]
                have hf := hempty (.box b) hlv
                have hrt : reachesTarget s (fun node => node == .gcObj gid) (s.boxes.length + s.handles.length + 1) (.box b) = true := by
                  rw [reachesTarget]
                  have hpar : ownerParent s (.box b) = some (.gcObj gid) := by simp [ownerParent, hbg, hal, how]
                  simp only [reduceCtorEq, beq_iff_eq, ↓reduceIte, hpar]
                  cases hsum : s.boxes.length + s.handles.length with
                  | zero =>
                      have hlt_b : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hbg).1
                      have hlt_sum := Nat.lt_of_lt_of_le hlt_b (Nat.le_add_right s.boxes.length s.handles.length)
                      rw [hsum] at hlt_sum; exact absurd hlt_sum (Nat.not_lt_zero _)
                  | succ _ => rw [reachesTarget]; simp
                rw [hrt] at hf; cases hf
              have hhd_no_gid : ∀ (h : HandleId) (hs : HandleSlot), s.handles[h]? = some hs → hs.state = .live → hs.owner ≠ some (.gcObj gid) := by
                intro h hs hhg hst how
                have hlv : isLiveOwnNodeB s (.handle h) = true := by simp [isLiveOwnNodeB, hhg, hst]
                have hf := hempty (.handle h) hlv
                have hrt : reachesTarget s (fun node => node == .gcObj gid) (s.boxes.length + s.handles.length + 1) (.handle h) = true := by
                  rw [reachesTarget]
                  have hpar : ownerParent s (.handle h) = some (.gcObj gid) := by
                    simp [ownerParent, hhg, hst, how, HandleOwner.toBoxOwner]
                  simp only [reduceCtorEq, beq_iff_eq, ↓reduceIte, hpar]
                  cases hsum : s.boxes.length + s.handles.length with
                  | zero =>
                      have hlt_h : h < s.handles.length := (List.getElem?_eq_some_iff.mp hhg).1
                      have hlt_sum := Nat.lt_of_lt_of_le hlt_h (Nat.le_add_left s.handles.length s.boxes.length)
                      rw [hsum] at hlt_sum; exact absurd hlt_sum (Nat.not_lt_zero _)
                  | succ _ => rw [reachesTarget]; simp
                rw [hrt] at hf; cases hf
              have hbo' : BoxOwnerAlive s' := by
                intro b bx hbg hal
                have h' := hInv.boxOwner b bx hbg hal
                cases how : bx.owner <;> simp only [how] at h' ⊢
                · exact h'
                · rename_i g0
                  have hne : g0 ≠ gid := fun heq => hbox_no_gid b bx hbg hal (heq ▸ how)
                  unfold isLiveGcB; simp only [s', getElem?_set_ne hne]; exact h'
                · exact h'
                · exact h'
              have hown' : OwnAcyclic s' := by
                intro u
                apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
                intro x; right; cases x <;> rfl
              have hhi' : HandleInv s' := by
                intro h hs hhg
                have h' := hInv.handleInv h hs hhg
                cases hst : hs.state <;> simp only [hst] at h' ⊢
                · exact h'
                · cases how : hs.owner with
                  | none => simp [how] at h'
                  | some ow =>
                      simp only [how] at h' ⊢
                      cases ow with
                      | stackComp _ => exact h'
                      | box _ => exact h'
                      | gcObj g0 =>
                          have hne : g0 ≠ gid := fun heq => hhd_no_gid h hs hhg hst (heq ▸ how)
                          unfold isLiveGcB; simp only [s', getElem?_set_ne hne]; exact h'
                · exact h'
              refine ⟨⟨?_, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩, id, ?_⟩
              · intro x hxLive
                have hne : x ≠ gid := by
                  intro heq; subst heq; unfold isLiveGc isLiveGcB at hxLive
                  simp [getElem?_set_eq hlt] at hxLive
                have hx0 : isLiveGc s x := by
                  unfold isLiveGc isLiveGcB at hxLive ⊢; simp only [getElem?_set_ne hne] at hxLive; exact hxLive
                have hrcf : rcFieldOf s' x = rcFieldOf s x := by
                  unfold rcFieldOf; simp [s', getElem?_set_ne hne]
                rw [hrcf, hdeg]; exact hInv.rc x hx0
              · rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
                refine ⟨?_, ?_, e3, ?_, ?_, ?_, e7, ?_, e9⟩
                · intro sl hsl x hx
                  apply hlive_sub x (e1 sl hsl x hx)
                  unfold totalInDeg shadowInDeg
                  have hpos : 0 < sumBy (fun sl' : ShadowSlot => countOpt sl'.target x) s.shadowSlots :=
                    sumBy_pos_of_mem hsl (by simp [countOpt, hx])
                  omega
                · intro sc hsc hal x hx
                  apply hlive_sub x (e2 sc hsc hal x hx)
                  unfold totalInDeg stackCompInDeg
                  have hpos : 0 < sumBy (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0) s.stackComps :=
                    sumBy_pos_of_mem hsc (by simp [hal, List.count_pos_iff.mpr hx])
                  omega
                · intro g hg hd x hx
                  rcases mem_of_set hg with rfl | hm
                  · cases hd
                  · apply hlive_sub x (e4 g hm hd x hx)
                    unfold totalInDeg gcObjInDeg
                    have hpos : 0 < sumBy (fun obj : GcObj => if !obj.dead then obj.gcEdges.count x else 0) s.gcObjs :=
                      sumBy_pos_of_mem hm (by simp [hd, List.count_pos_iff.mpr hx])
                    omega
                · intro g hg hd
                  rcases mem_of_set hg with rfl | hm
                  · rfl
                  · exact e5 g hm hd
                · intro bx hbx hal x hx
                  apply hlive_sub x (e6 bx hbx hal x hx)
                  unfold totalInDeg boxInDeg
                  have hpos : 0 < sumBy (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0) s.boxes :=
                    sumBy_pos_of_mem hbx (by simp [hal, List.count_pos_iff.mpr hx])
                  omega
                · intro hs hhs hne x hx
                  apply hlive_sub x (e8 hs hhs hne x hx)
                  unfold totalInDeg handleInDeg
                  have hneb : (hs.state != .free) = true := by cases hst : hs.state <;> simp_all
                  have hpos : 0 < sumBy (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0) s.handles :=
                    sumBy_pos_of_mem hhs (by simp [hneb, List.count_pos_iff.mpr hx])
                  omega
              · unfold stateMeasure
                have hset := sumBy_set (fun g : GcObj => if !g.dead then g.gcEdges.length + 1 else 0)
                  s.gcObjs gid { obj with dead := true, gcEdges := [] } hlt
                rw [hg_eq] at hset
                dsimp only [s']
                simp only [hdead, Bool.not_false, Bool.not_true, hedges, List.length_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega

private theorem drainCascadeFuel_preserves :
    ∀ (k : Nat) (s : HeapState),
      stateMeasure s < k → HeapInv s →
      HeapInv (drainCascadeFuel k s) ∧
      DestroyQueueEmpty (drainCascadeFuel k s) ∧
      (AllLiveRooted s → AllLiveRooted (drainCascadeFuel k s)) := by
  intro k; induction k with
  | zero => intro _ hlt; omega
  | succ k ih =>
      intro s hlt hInv
      simp only [drainCascadeFuel]
      cases hstep : drainOneZeroStep s with
      | none =>
          refine ⟨hInv, ?_, id⟩
          intro o hoLive
          unfold isLiveGc isLiveGcB at hoLive
          cases hget : s.gcObjs[o]? with
          | none => rw [hget] at hoLive; cases hoLive
          | some obj =>
              rw [hget] at hoLive
              have hd : obj.dead = false := by simp only [Bool.not_eq_true'] at hoLive; exact hoLive
              unfold rcFieldOf; rw [hget]; dsimp only
              cases hrc : obj.rcField with
              | succ _ => exact Nat.zero_lt_succ _
              | zero =>
                  exfalso
                  simp only [drainOneZeroStep] at hstep
                  cases hfind : (enumList s.gcObjs).find? (fun p => !p.2.dead && p.2.rcField == 0) with
                  | some p =>
                      rw [hfind] at hstep
                      rcases p with ⟨g, ob⟩; dsimp only at hstep
                      cases he : ob.gcEdges with
                      | cons _ _ => rw [he] at hstep; cases hstep
                      | nil =>
                          rw [he] at hstep
                          cases hs : teardownSubtreeStep s (fun node => node == .gcObj g) <;> rw [hs] at hstep <;> cases hstep
                  | none =>
                      have hf := List.find?_eq_none.mp hfind (o, obj) (mem_enumList_iff.mpr hget)
                      simp [hd, hrc] at hf
      | some s' =>
          have ⟨hInv', hroot', hm⟩ := drainOneZeroStep_preserves hInv hstep
          have ⟨hInvF, hdqF, hrootF⟩ := ih s' (by omega) hInv'
          exact ⟨hInvF, hdqF, fun hr => hrootF (hroot' hr)⟩

private theorem drainCascade_preserves {s : HeapState} (hInv : HeapInv s) :
    HeapInv (drainCascade s) ∧ DestroyQueueEmpty (drainCascade s) ∧
    (AllLiveRooted s → AllLiveRooted (drainCascade s)) :=
  drainCascadeFuel_preserves (cascadeBudget s) s (Nat.lt_succ_self _) hInv

private theorem doFallbackSweep_preserves {s : HeapState}
    (hInv : HeapInv s) (hRoot : AllLiveRooted s) :
    HeapInv (doFallbackSweep s) ∧ DestroyQueueEmpty (doFallbackSweep s) ∧
    AllLiveRooted (doFallbackSweep s) := by
  unfold doFallbackSweep
  let M := computeMarkSet s .full
  let W := fun o => isLiveGcB s o && !M o
  let s1 := detachWhiteEdges s M W
  have hd := detachWhiteEdges_preserves hInv hRoot
  have ht := teardownWhiteHandlesFuel_preserves W (cascadeBudget s1) s1 (Nat.lt_succ_self _)
    hd.1 hd.2.1 hd.2.2.1 hd.2.2.2.1 hd.2.2.2.2.1 hd.2.2.2.2.2.1 hd.2.2.2.2.2.2.2
  have ⟨hInv3, hdq3, hroot3⟩ := drainCascade_preserves ht.1
  exact ⟨hInv3, hdq3, hroot3 ht.2⟩

-- ----------------------------------------------------------------------------
-- 8.5 公共定理 ①（step_preserves_heapInv / rc_step_preserves_cross_domain_indegree）
--     与公共定理 ②（audit_equation_characterizes_unreachable_cycles 及 5 条推论）
-- ----------------------------------------------------------------------------

private theorem sumBy_append_singleton {α : Type} (f : α → Nat) (xs : List α) (a : α) :
    sumBy f (xs ++ [a]) = sumBy f xs + f a := by
  induction xs with
  | nil => simp [sumBy]
  | cons x xs ih => simp [sumBy, ih, Nat.add_assoc]

private theorem ownAcyclic_of_same_boxes_handles {s1 s2 : HeapState}
    (hown : OwnAcyclic s2) (hb : s1.boxes = s2.boxes) (hh : s1.handles = s2.handles) : OwnAcyclic s1 := by
  intro u; rw [hb, hh]
  exact ownerStepsToNone_mono_sub (fun x => Or.inr (by cases x <;> simp [ownerParent, hb, hh])) (hown u)

private theorem addEdgeToLoc_preserves_ownAcyclic {s s1 : HeapState} {loc : PlaceLoc} {o : GcId}
    (hown : OwnAcyclic s) (h : addEdgeToLoc s loc o = some s1) : OwnAcyclic s1 := by
  cases loc with
  | shadow sid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.shadowSlots[sid]? with
      | none => rw [hget] at h; cases h
      | some sl =>
          rw [hget] at h; cases ht : sl.target with
          | some _ => simp [ht] at h
          | none =>
              simp only [ht, beq_self_eq_true, ↓reduceIte, Option.some.injEq] at h; subst h
              exact ownAcyclic_of_same_boxes_handles hown rfl rfl
  | stackComp cid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.stackComps[cid]? with
      | none => rw [hget] at h; cases h
      | some sc =>
          rw [hget] at h; cases hal : sc.alive with
          | false => simp [hal] at h
          | true =>
              simp only [hal, ↓reduceIte, Option.some.injEq] at h; subst h
              exact ownAcyclic_of_same_boxes_handles hown rfl rfl
  | gcObj gid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.gcObjs[gid]? with
      | none => rw [hget] at h; cases h
      | some gobj =>
          rw [hget] at h; cases hd : gobj.dead with
          | true => simp [hd] at h
          | false =>
              simp only [hd, Bool.not_false, ↓reduceIte, Option.some.injEq] at h; subst h
              exact ownAcyclic_of_same_boxes_handles hown rfl rfl
  | box bid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.boxes[bid]? with
      | none => rw [hget] at h; cases h
      | some bx =>
          rw [hget] at h; cases hal : bx.alive with
          | false => simp [hal] at h
          | true =>
              rcases bx with ⟨al, ow, eds⟩; simp only at hal; subst hal
              simp only [↓reduceIte, Option.some.injEq] at h; subst h
              have hlt : bid < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
              intro u; simp only [List.length_set]
              apply ownerStepsToNone_mono_sub _ (hown u)
              intro x; right; cases x with
              | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
              | box b =>
                  by_cases hb : b = bid
                  · subst hb; simp [ownerParent, getElem?_set_eq hlt, hget]
                  · simp [ownerParent, getElem?_set_ne hb]
  | handle hid =>
      simp only [addEdgeToLoc] at h
      cases hget : s.handles[hid]? with
      | none => rw [hget] at h; cases h
      | some hs =>
          rw [hget] at h; cases hne : (hs.state != .free) with
          | false => simp [hne] at h
          | true =>
              simp only [hne, ↓reduceIte, Option.some.injEq] at h; subst h
              have hlt : hid < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
              intro u; simp only [List.length_set]
              apply ownerStepsToNone_mono_sub _ (hown u)
              intro x; right; cases x with
              | stackComp _ => rfl | gcObj _ => rfl | box _ => rfl
              | handle hd =>
                  by_cases hh : hd = hid
                  · subst hh; simp [ownerParent, getElem?_set_eq hlt, hget]
                  · simp [ownerParent, getElem?_set_ne hh]

private theorem removeEdgeFromLoc_preserves_ownAcyclic {s s1 : HeapState} {loc : PlaceLoc} {o : GcId}
    (hown : OwnAcyclic s) (h : removeEdgeFromLoc s loc o = some s1) : OwnAcyclic s1 := by
  cases loc with
  | shadow sid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.shadowSlots[sid]? with
      | none => rw [hget] at h; cases h
      | some sl =>
          rw [hget] at h
          cases ht : (sl.target == some o) with
          | false => simp [ht] at h
          | true => simp only [ht, ↓reduceIte, Option.some.injEq] at h; subst h; exact ownAcyclic_of_same_boxes_handles hown rfl rfl
  | stackComp cid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.stackComps[cid]? with
      | none => rw [hget] at h; cases h
      | some sc =>
          rw [hget] at h; cases hal : sc.alive with
          | false => simp [hal] at h
          | true =>
              simp only [hal, ↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨_, _, rfl⟩ := h; exact ownAcyclic_of_same_boxes_handles hown rfl rfl
  | gcObj gid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.gcObjs[gid]? with
      | none => rw [hget] at h; cases h
      | some gobj =>
          rw [hget] at h; cases hd : gobj.dead with
          | true => simp [hd] at h
          | false =>
              simp only [hd, Bool.not_false, ↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨_, _, rfl⟩ := h; exact ownAcyclic_of_same_boxes_handles hown rfl rfl
  | box bid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.boxes[bid]? with
      | none => rw [hget] at h; cases h
      | some bx =>
          rw [hget] at h; cases hal : bx.alive with
          | false => simp [hal] at h
          | true =>
              rcases bx with ⟨al, ow, eds⟩; simp only at hal; subst hal
              simp only [↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨rest, _, rfl⟩ := h
              have hlt : bid < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
              intro u; simp only [List.length_set]
              apply ownerStepsToNone_mono_sub _ (hown u)
              intro x; right; cases x with
              | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
              | box b =>
                  by_cases hb : b = bid
                  · subst hb; simp [ownerParent, getElem?_set_eq hlt, hget]
                  · simp [ownerParent, getElem?_set_ne hb]
  | handle hid =>
      simp only [removeEdgeFromLoc] at h
      cases hget : s.handles[hid]? with
      | none => rw [hget] at h; cases h
      | some hs =>
          rw [hget] at h; cases hne : (hs.state != .free) with
          | false => simp [hne] at h
          | true =>
              simp only [hne, ↓reduceIte, Option.map_eq_some_iff] at h
              obtain ⟨rest, _, rfl⟩ := h
              have hlt : hid < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
              intro u; simp only [List.length_set]
              apply ownerStepsToNone_mono_sub _ (hown u)
              intro x; right; cases x with
              | stackComp _ => rfl | gcObj _ => rfl | box _ => rfl
              | handle hd =>
                  by_cases hh : hd = hid
                  · subst hh; simp [ownerParent, getElem?_set_eq hlt, hget]
                  · simp [ownerParent, getElem?_set_ne hh]

private theorem mapGcRc_preserves_ownAcyclic {s : HeapState} (hown : OwnAcyclic s) (o : GcId) (f : Nat → Nat) :
    OwnAcyclic (mapGcRc s o f) := by
  unfold mapGcRc
  cases s.gcObjs[o]?
  · exact hown
  · exact ownAcyclic_of_same_boxes_handles hown rfl rfl

private theorem append_fresh_node_ownAcyclic {s s' : HeapState} {fresh : BoxOwner} {p0 : BoxOwner}
    (hown : OwnAcyclic s)
    (hlen : s'.boxes.length + s'.handles.length = s.boxes.length + s.handles.length + 1)
    (hpar_fresh : ownerParent s' fresh = some p0)
    (hpar_other : ∀ x, x ≠ fresh → ownerParent s' x = ownerParent s x)
    (hp0_ne : p0 ≠ fresh)
    (hclosed : ∀ x p, x ≠ fresh → ownerParent s x = some p → p ≠ fresh) :
    OwnAcyclic s' := by
  have hsteps_other : ∀ n x, x ≠ fresh → ownerStepsToNone s n x = true → ownerStepsToNone s' n x = true := by
    intro n; induction n with
    | zero => intro _ _ h; cases h
    | succ n ih =>
        intro x hne h
        simp only [ownerStepsToNone] at h ⊢
        rw [hpar_other x hne]
        cases hp : ownerParent s x with
        | none => rfl
        | some p =>
            rw [hp] at h
            exact ih p (hclosed x p hne hp) h
  intro u
  rw [hlen]
  by_cases huf : u = fresh
  · subst huf
    rw [ownerStepsToNone, hpar_fresh]
    exact hsteps_other (s.boxes.length + s.handles.length + 1) p0 hp0_ne (hown p0)
  · exact ownerStepsToNone_mono_fuel (Nat.le_succ _) (hsteps_other _ u huf (hown u))

/-- 定理 ① 单步引理：所有 27 类原子步进（含跨堆复制/覆盖/析构/盒迁移/句柄延迟回收/后备清扫）保持 HeapInv。 -/
theorem step_preserves_heapInv {s s' : HeapState} {a : Action}
    (hInv : HeapInv s) (hStep : Step s a s') : HeapInv s' := by
  cases hStep with
  | allocShadowSlot =>
      let s' : HeapState := { s with shadowSlots := s.shadowSlots ++ [{ target := none, rooted := true }] }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        simp [s', sumBy_append_singleton, countOpt]
      have hown' : OwnAcyclic s' := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      have hmeta := box_handle_inv_of_same_meta (s1 := s') (s2 := s) (fun _ => rfl) (fun _ => rfl) (fun _ => rfl) rfl rfl
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hmeta.1 hInv.boxOwner, hmeta.2.1 hInv.boxAcyclic, hown', hmeta.2.2 hInv.handleInv⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨?_, e2, e3, e4, e5, e6, e7, e8, e9⟩
      intro sl hsl x hx
      simp only [List.mem_append, List.mem_singleton] at hsl
      rcases hsl with hm | rfl
      · exact e1 sl hm x hx
      · simp at hx
  | allocStackComp =>
      let s' : HeapState := { s with stackComps := s.stackComps ++ [{ alive := true, rooted := true, gcEdges := [] }] }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        simp [s', sumBy_append_singleton]
      have hcomp_sub : ∀ c, isLiveCompB s c = true → isLiveCompB s' c = true := by
        intro c hc; unfold isLiveCompB at hc ⊢
        cases hget : s.stackComps[c]? with
        | none => rw [hget] at hc; cases hc
        | some sc =>
            have hlt : c < s.stackComps.length := (List.getElem?_eq_some_iff.mp hget).1
            simp [s', List.getElem?_append_left hlt, hget] at hc ⊢; exact hc
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal
        have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact hcomp_sub _ h'
        · exact h'
        · exact h'
        · exact h'
      have hhi' : HandleInv s' := by
        intro h hs hhg
        have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp c => exact hcomp_sub c h'
              | gcObj _ => exact h'
              | box _ => exact h'
        · exact h'
      have hown' : OwnAcyclic s' := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, ?_, ?_, e4, e5, e6, e7, e8, e9⟩
      · intro sc hsc hal x hx
        simp only [List.mem_append, List.mem_singleton] at hsc
        rcases hsc with hm | rfl
        · exact e2 sc hm hal x hx
        · simp at hx
      · intro sc hsc hal
        simp only [List.mem_append, List.mem_singleton] at hsc
        rcases hsc with hm | rfl
        · exact e3 sc hm hal
        · cases hal
  | @allocGc loc s1 hadd =>
      let n := s.gcObjs.length
      let s0 : HeapState := { s with gcObjs := s.gcObjs ++ [{ dead := false, rcField := 1, gcEdges := [] }] }
      have hlive0 : ∀ x, isLiveGcB s0 x = if x = n then true else isLiveGcB s x := by
        intro x; unfold isLiveGcB
        by_cases hxn : x = n
        · subst hxn; simp [s0, n]
        · by_cases hlt : x < n
          · simp [s0, List.getElem?_append_left hlt, hxn]
          · have hge1 : s.gcObjs.length ≤ x := Nat.le_of_not_lt hlt
            have hge2 : (s.gcObjs ++ ([{ dead := false, rcField := 1, gcEdges := [] }] : List GcObj)).length ≤ x := by rw [List.length_append, List.length_singleton]; exact Nat.succ_le_of_lt (Nat.lt_of_le_of_ne hge1 (Ne.symm hxn))
            simp [s0, List.getElem?_eq_none hge1, List.getElem?_eq_none hge2, hxn]
      have hlive_sub : ∀ x, isLiveGc s x → isLiveGc s0 x := by
        intro x hx; unfold isLiveGc at hx ⊢; rw [hlive0]
        by_cases hxn : x = n <;> simp [hxn, hx]
      have hnLive0 : isLiveGc s0 n := by unfold isLiveGc; rw [hlive0]; simp
      have hdeg0 : ∀ x, totalInDeg s0 x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        simp [s0, sumBy_append_singleton]
      have hdeg_n0 : totalInDeg s n = 0 := by
        -- 任何活边指向的目标都在 s 中存活，而 n = s.gcObjs.length 在 s 中不存活
        have hnotlive : ¬ isLiveGc s n := by
          unfold isLiveGc isLiveGcB; rw [List.getElem?_eq_none (Nat.le_refl n)]; simp
        rcases hInv.edges with ⟨e1, e2, _, e4, _, e6, _, e8, _⟩
        unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have z1 : sumBy (fun sl : ShadowSlot => countOpt sl.target n) s.shadowSlots = 0 := by
          apply (sumBy_zero_iff _ _).mpr; intro sl hsl; unfold countOpt
          cases ht : sl.target with
          | none => rfl
          | some t =>
              by_cases htn : t = n
              · subst htn; exact absurd (e1 sl hsl n ht) hnotlive
              · simp [htn]
        have z2 : sumBy (fun sc : StackComp => if sc.alive then sc.gcEdges.count n else 0) s.stackComps = 0 := by
          apply (sumBy_zero_iff _ _).mpr; intro sc hsc
          cases hal : sc.alive with
          | false => rfl
          | true =>
              simp only [↓reduceIte]
              exact List.count_eq_zero.mpr (fun hmem => hnotlive (e2 sc hsc hal n hmem))
        have z3 : sumBy (fun obj : GcObj => if !obj.dead then obj.gcEdges.count n else 0) s.gcObjs = 0 := by
          apply (sumBy_zero_iff _ _).mpr; intro obj hobj
          cases hd : obj.dead with
          | true => rfl
          | false =>
              simp only [Bool.not_false, ↓reduceIte]
              exact List.count_eq_zero.mpr (fun hmem => hnotlive (e4 obj hobj hd n hmem))
        have z4 : sumBy (fun bx : UniqueBox => if bx.alive then bx.gcEdges.count n else 0) s.boxes = 0 := by
          apply (sumBy_zero_iff _ _).mpr; intro bx hbx
          cases hal : bx.alive with
          | false => rfl
          | true =>
              simp only [↓reduceIte]
              exact List.count_eq_zero.mpr (fun hmem => hnotlive (e6 bx hbx hal n hmem))
        have z5 : sumBy (fun hs : HandleSlot => if hs.state != .free then hs.gcEdges.count n else 0) s.handles = 0 := by
          apply (sumBy_zero_iff _ _).mpr; intro hs hhs
          cases hst : hs.state with
          | free => rfl
          | live => simp only [bne_iff_ne, ne_eq, reduceCtorEq, not_false_eq_true, ↓reduceIte]; exact List.count_eq_zero.mpr (fun hmem => hnotlive (e8 hs hhs (by simp [hst]) n hmem))
          | deferred => simp only [bne_iff_ne, ne_eq, reduceCtorEq, not_false_eq_true, ↓reduceIte]; exact List.count_eq_zero.mpr (fun hmem => hnotlive (e8 hs hhs (by simp [hst]) n hmem))
        omega
      have hew0 : EdgesWellFormed s0 := by
        rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
        refine ⟨fun sl hsl x hx => hlive_sub x (e1 sl hsl x hx),
                fun sc hsc hal x hx => hlive_sub x (e2 sc hsc hal x hx), e3, ?_, ?_,
                fun bx hbx hal x hx => hlive_sub x (e6 bx hbx hal x hx), e7,
                fun hs hhs hne x hx => hlive_sub x (e8 hs hhs hne x hx), e9⟩
        · intro g hg hd x hx
          simp only [s0, List.mem_append, List.mem_singleton] at hg
          rcases hg with hm | rfl
          · exact hlive_sub x (e4 g hm hd x hx)
          · simp at hx
        · intro g hg hd
          simp only [s0, List.mem_append, List.mem_singleton] at hg
          rcases hg with hm | rfl
          · exact e5 g hm hd
          · cases hd
      have hbo0 : BoxOwnerAlive s0 := by
        intro b bx hbg hal
        have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact hlive_sub _ h'
        · exact h'
        · exact h'
      have hhi0 : HandleInv s0 := by
        intro h hs hhg
        have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp _ => exact h'
              | gcObj g => exact hlive_sub g h'
              | box _ => exact h'
        · exact h'
      have ha := addEdgeToLoc_struct hnLive0 hadd
      have hown0 : OwnAcyclic s0 := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      have hown1 := addEdgeToLoc_preserves_ownAcyclic hown0 hadd
      have hbo1 := ha.2.2.2.2.2.1 hbo0
      refine ⟨?_, ha.2.2.2.2.1 hew0, hbo1, ownAcyclic_implies_boxAcyclic hbo1 hown1, hown1, ha.2.2.2.2.2.2.2 hhi0⟩
      intro x hxLive
      rw [ha.2.1 x, ha.2.2.2.1 x, hdeg0 x]
      unfold isLiveGc at hxLive; rw [ha.1, hlive0] at hxLive
      by_cases hxn : x = n
      · subst hxn; simp [rcFieldOf, s0, n, hdeg_n0]
      · simp only [hxn, ↓reduceIte] at hxLive ⊢
        have hrc0 : rcFieldOf s0 x = rcFieldOf s x := by
          unfold rcFieldOf; by_cases hlt : x < n
          · simp [s0, List.getElem?_append_left hlt]
          · have hge1 : s.gcObjs.length ≤ x := Nat.le_of_not_lt hlt
            have hge2 : (s.gcObjs ++ ([{ dead := false, rcField := 1, gcEdges := [] }] : List GcObj)).length ≤ x := by rw [List.length_append, List.length_singleton]; exact Nat.succ_le_of_lt (Nat.lt_of_le_of_ne hge1 (Ne.symm hxn))
            simp [s0, List.getElem?_eq_none hge1, List.getElem?_eq_none hge2]
        rw [hrc0]; exact hInv.rc x hxLive
  | @copyEdge o loc s1 hoLive hadd =>
      have ha := addEdgeToLoc_struct hoLive hadd
      have hown1 := addEdgeToLoc_preserves_ownAcyclic hInv.ownAcyclic hadd
      have hmap := mapGcRc_struct s1 o (· + 1)
      rw [incRc_eq_map]
      have hown2 := mapGcRc_preserves_ownAcyclic hown1 o (· + 1)
      have hbo2 := hmap.2.2.2.2.1 (ha.2.2.2.2.2.1 hInv.boxOwner)
      have ho_lt : o < s1.gcObjs.length := by
        rw [ha.2.2.1]; unfold isLiveGc isLiveGcB at hoLive
        cases hget : s.gcObjs[o]? with
        | none => rw [hget] at hoLive; cases hoLive
        | some _ => exact (List.getElem?_eq_some_iff.mp hget).1
      refine ⟨?_, hmap.2.2.2.1 (ha.2.2.2.2.1 hInv.edges), hbo2, ownAcyclic_implies_boxAcyclic hbo2 hown2, hown2, hmap.2.2.2.2.2.2.1 (ha.2.2.2.2.2.2.2 hInv.handleInv)⟩
      intro x hxLive
      have hx0 : isLiveGc s x := by unfold isLiveGc at hxLive ⊢; rw [hmap.1, ha.1] at hxLive; exact hxLive
      rw [hmap.2.1, hmap.2.2.1, ha.2.1, ha.2.2.2.1]
      have hrc0 := hInv.rc x hx0
      by_cases hxo : x = o
      · subst hxo; simp [ho_lt, hrc0]
      · simp [hxo, hrc0]
  | @destroyEdge loc o s1 hrem =>
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hoLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hdec := decRc_preserves_after_drop hInv.rc hoLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1
        (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 ((handleInv_iff_except_false s1).mp (hr.2.2.2.2.2.2.2 hInv.handleInv))
      exact ⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩
  | @cascadeDrainGcEdge g obj c rest hget hdead _ hremFirst =>
      have hrem : removeEdgeFromLoc s (.gcObj g) c = some { s with gcObjs := s.gcObjs.set g { obj with gcEdges := rest } } := by
        simp [removeEdgeFromLoc, hget, hdead, hremFirst]
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hcLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hdec := decRc_preserves_after_drop hInv.rc hcLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1
        (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 ((handleInv_iff_except_false _).mp (hr.2.2.2.2.2.2.2 hInv.handleInv))
      exact ⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩
  | @finishDeadGc g obj hget hdead hrc0 hedges hnocb hnoch =>
      have hlt : g < s.gcObjs.length := (List.getElem?_eq_some_iff.mp hget).1
      have hg_eq : s.gcObjs[g] = obj := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with gcObjs := s.gcObjs.set g { obj with dead := true, gcEdges := [] } }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun ob : GcObj => if !ob.dead then ob.gcEdges.count x else 0)
          s.gcObjs g { obj with dead := true, gcEdges := [] } hlt
        rw [hg_eq] at hset; dsimp only [s']
        simp only [hdead, Bool.not_false, Bool.not_true, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      have hrc_zero : totalInDeg s g = 0 := by
        have hliveg : isLiveGc s g := by simp [isLiveGc, isLiveGcB, hget, hdead]
        have h := hInv.rc g hliveg; simp only [rcFieldOf, hget, hrc0] at h; exact h.symm
      have hlive_sub : ∀ x, isLiveGc s x → 0 < totalInDeg s x → isLiveGc s' x := by
        intro x hx hpos; have hne : x ≠ g := by intro heq; subst heq; omega
        unfold isLiveGc isLiveGcB at hx ⊢; simp only [s', getElem?_set_ne hne]; exact hx
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · rename_i g0
          have hne : g0 ≠ g := by
            intro heq; subst heq
            have hany : hasLiveChildBox s (.gcObj g0) = true := by
              simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
              exact ⟨bx, List.mem_of_getElem? hbg, hal, how⟩
            rw [hany] at hnocb; cases hnocb
          unfold isLiveGcB; simp only [s', getElem?_set_ne hne]; exact h'
        · exact h'
        · exact h'
      have hhi' : HandleInv s' := by
        intro h hs hhg; have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp _ => exact h' | box _ => exact h'
              | gcObj g0 =>
                  have hne : g0 ≠ g := by
                    intro heq; subst heq
                    have hany : hasLiveChildHandle s (.gcObj g0) = true := by
                      simp only [hasLiveChildHandle, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                      exact ⟨hs, List.mem_of_getElem? hhg, hst, how⟩
                    rw [hany] at hnoch; cases hnoch
                  unfold isLiveGcB; simp only [s', getElem?_set_ne hne]; exact h'
        · exact h'
      have hown' : OwnAcyclic s' := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      refine ⟨?_, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      · intro x hxLive
        have hne : x ≠ g := by intro heq; subst heq; unfold isLiveGc isLiveGcB at hxLive; simp [getElem?_set_eq hlt] at hxLive
        have hx0 : isLiveGc s x := by unfold isLiveGc isLiveGcB at hxLive ⊢; simp only [getElem?_set_ne hne] at hxLive; exact hxLive
        have hrcf : rcFieldOf s' x = rcFieldOf s x := by unfold rcFieldOf; simp [s', getElem?_set_ne hne]
        rw [hrcf, hdeg]; exact hInv.rc x hx0
      · rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
        refine ⟨?_, ?_, e3, ?_, ?_, ?_, e7, ?_, e9⟩
        · intro sl hsl x hx; apply hlive_sub x (e1 sl hsl x hx); unfold totalInDeg shadowInDeg
          have hpos : 0 < sumBy (fun sl' : ShadowSlot => countOpt sl'.target x) s.shadowSlots := sumBy_pos_of_mem hsl (by simp [countOpt, hx]); omega
        · intro sc hsc hal x hx; apply hlive_sub x (e2 sc hsc hal x hx); unfold totalInDeg stackCompInDeg
          have hpos : 0 < sumBy (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0) s.stackComps := sumBy_pos_of_mem hsc (by simp [hal, List.count_pos_iff.mpr hx]); omega
        · intro ob hob hd x hx
          rcases mem_of_set hob with rfl | hm
          · cases hd
          · apply hlive_sub x (e4 ob hm hd x hx); unfold totalInDeg gcObjInDeg
            have hpos : 0 < sumBy (fun ob' : GcObj => if !ob'.dead then ob'.gcEdges.count x else 0) s.gcObjs := sumBy_pos_of_mem hm (by simp [hd, List.count_pos_iff.mpr hx]); omega
        · intro ob hob hd; rcases mem_of_set hob with rfl | hm
          · rfl
          · exact e5 ob hm hd
        · intro bx hbx hal x hx; apply hlive_sub x (e6 bx hbx hal x hx); unfold totalInDeg boxInDeg
          have hpos : 0 < sumBy (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0) s.boxes := sumBy_pos_of_mem hbx (by simp [hal, List.count_pos_iff.mpr hx]); omega
        · intro hs hhs hne x hx; apply hlive_sub x (e8 hs hhs hne x hx); unfold totalInDeg handleInDeg
          have hneb : (hs.state != .free) = true := by cases hst : hs.state <;> simp_all
          have hpos : 0 < sumBy (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0) s.handles := sumBy_pos_of_mem hhs (by simp [hneb, List.count_pos_iff.mpr hx]); omega
  | @moveOwnEdge src dst o s1 s2 hrem hadd =>
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hoLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hoLive1 : isLiveGc s1 o := by unfold isLiveGc at hoLive ⊢; rw [hr.1]; exact hoLive
      have ha := addEdgeToLoc_struct hoLive1 hadd
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hown2 := addEdgeToLoc_preserves_ownAcyclic hown1 hadd
      have hbo2 := ha.2.2.2.2.2.1 (hr.2.2.2.2.2.1 hInv.boxOwner)
      refine ⟨?_, ha.2.2.2.2.1 hew1, hbo2, ownAcyclic_implies_boxAcyclic hbo2 hown2, hown2, ha.2.2.2.2.2.2.2 (hr.2.2.2.2.2.2.2 hInv.handleInv)⟩
      intro x hxLive
      have hx0 : isLiveGc s x := by unfold isLiveGc at hxLive ⊢; rw [ha.1, hr.1] at hxLive; exact hxLive
      have hrc0 := hInv.rc x hx0
      have hdeg1 := hr.2.2.2.1 x
      have hdeg2 := ha.2.2.2.1 x
      rw [ha.2.1, hr.2.1, hdeg2]
      by_cases hxo : x = o <;> simp [hxo] at hdeg1 hrc0 ⊢ <;> omega
  | @overwriteEdge loc oldO newO s1 s2 hnewLive hrem hadd =>
      have hmapI := mapGcRc_struct s newO (· + 1)
      have hnew_lt : newO < s.gcObjs.length := by
        unfold isLiveGc isLiveGcB at hnewLive
        cases hget : s.gcObjs[newO]? with
        | none => rw [hget] at hnewLive; cases hnewLive
        | some _ => exact (List.getElem?_eq_some_iff.mp hget).1
      rw [incRc_eq_map] at hrem
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨holdLive1, hew1⟩ := hr.2.2.2.2.1 (hmapI.2.2.2.1 hInv.edges)
      have hnewLive1 : isLiveGc s1 newO := by
        unfold isLiveGc at hnewLive ⊢; rw [hr.1, hmapI.1]; exact hnewLive
      have ha := addEdgeToLoc_struct hnewLive1 hadd
      have hmapD := mapGcRc_struct s2 oldO (· - 1)
      rw [decRc_eq_map]
      have hown0 := mapGcRc_preserves_ownAcyclic hInv.ownAcyclic newO (· + 1)
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hown0 hrem
      have hown2 := addEdgeToLoc_preserves_ownAcyclic hown1 hadd
      have hown3 := mapGcRc_preserves_ownAcyclic hown2 oldO (· - 1)
      have hbo3 := hmapD.2.2.2.2.1 (ha.2.2.2.2.2.1 (hr.2.2.2.2.2.1 (hmapI.2.2.2.2.1 hInv.boxOwner)))
      have hold_lt2 : oldO < s2.gcObjs.length := by
        rw [ha.2.2.1]; unfold isLiveGc isLiveGcB at holdLive1
        cases hget : (mapGcRc s newO (· + 1)).gcObjs[oldO]? with
        | none => rw [hget] at holdLive1; cases holdLive1
        | some _ => rw [hr.2.2.1]; exact (List.getElem?_eq_some_iff.mp hget).1
      refine ⟨?_, hmapD.2.2.2.1 (ha.2.2.2.2.1 hew1), hbo3, ownAcyclic_implies_boxAcyclic hbo3 hown3, hown3,
              hmapD.2.2.2.2.2.2.1 (ha.2.2.2.2.2.2.2 (hr.2.2.2.2.2.2.2 (hmapI.2.2.2.2.2.2.1 hInv.handleInv)))⟩
      intro x hxLive
      have hx0 : isLiveGc s x := by
        unfold isLiveGc at hxLive ⊢; rw [hmapD.1, ha.1, hr.1, hmapI.1] at hxLive; exact hxLive
      have hrc0 := hInv.rc x hx0
      have hdeg1 := hr.2.2.2.1 x
      have hdeg2 := ha.2.2.2.1 x
      rw [hmapD.2.1, hmapD.2.2.1, ha.2.1, hr.2.1, hmapI.2.2.1, hdeg2]
      rw [hmapI.2.1] at hdeg1
      by_cases hxo : x = oldO
      · subst hxo
        by_cases hxn : x = newO
        · subst hxn; simp [hnew_lt, hold_lt2] at hdeg1 ⊢; omega
        · simp [hxn, hold_lt2] at hdeg1 ⊢; omega
      · by_cases hxn : x = newO
        · subst hxn; simp [hxo, hnew_lt] at hdeg1 ⊢; omega
        · simp [hxo, hxn] at hdeg1 ⊢; omega
  | @allocBox owner hliveOw =>
      let n := s.boxes.length
      let s' : HeapState := { s with boxes := s.boxes ++ [{ alive := true, owner := owner, gcEdges := [] }] }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        simp [s', sumBy_append_singleton]
      have hbx_sub : ∀ b, isLiveBoxB s b = true → isLiveBoxB s' b = true := by
        intro b hb; unfold isLiveBoxB at hb ⊢
        cases hget : s.boxes[b]? with
        | none => rw [hget] at hb; cases hb
        | some bx =>
            have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
            simp [s', List.getElem?_append_left hlt, hget] at hb ⊢; exact hb
      have how_ne : owner ≠ .box n := by
        intro heq; subst heq; simp [isLiveBoxOwnerB, isLiveBoxB, n] at hliveOw
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal
        by_cases hlt : b < n
        · rw [List.getElem?_append_left hlt] at hbg
          have h' := hInv.boxOwner b bx hbg hal
          cases how : bx.owner <;> simp only [how] at h' ⊢
          · exact h'
          · exact h'
          · exact ⟨hbx_sub _ h'.1, h'.2⟩
          · exact h'
        · by_cases hbn : b = n
          · subst hbn
            have hgetn : (s.boxes ++ [{ alive := true, owner := owner, gcEdges := [] }])[n]? = some { alive := true, owner := owner, gcEdges := [] } := by simp [n]
            rw [hgetn, Option.some.injEq] at hbg; subst hbg
            cases how : owner with
            | stackComp _ => rw [how] at hliveOw; exact hliveOw
            | gcObj _ => rw [how] at hliveOw; exact hliveOw
            | handle _ => rw [how] at hliveOw; exact hliveOw
            | box pb =>
                rw [how] at hliveOw
                have hne : pb ≠ n := fun heq => how_ne (heq ▸ how)
                exact ⟨hbx_sub pb hliveOw, hne⟩
          · have hge : (s.boxes ++ ([{ alive := true, owner := owner, gcEdges := [] }] : List UniqueBox)).length ≤ b := by rw [List.length_append, List.length_singleton]; exact Nat.succ_le_of_lt (Nat.lt_of_le_of_ne (Nat.le_of_not_lt hlt) (Ne.symm hbn))
            rw [List.getElem?_eq_none hge] at hbg; cases hbg
      have hown' : OwnAcyclic s' := by
        apply append_fresh_node_ownAcyclic (fresh := .box n) (p0 := owner) hInv.ownAcyclic
        · simp [s', Nat.add_right_comm]
        · simp [ownerParent, s', n]
        · intro x hne; cases x with
          | stackComp _ => rfl | gcObj _ => rfl | handle _ => rfl
          | box b =>
              have hbn : b ≠ n := fun heq => hne (heq ▸ rfl)
              by_cases hlt : b < n
              · simp [ownerParent, s', List.getElem?_append_left hlt]
              · have hge1 : s.boxes.length ≤ b := Nat.le_of_not_lt hlt
                have hge2 : (s.boxes ++ ([{ alive := true, owner := owner, gcEdges := [] }] : List UniqueBox)).length ≤ b := by rw [List.length_append, List.length_singleton]; exact Nat.succ_le_of_lt (Nat.lt_of_le_of_ne hge1 (Ne.symm hbn))
                simp [ownerParent, s', List.getElem?_eq_none hge1, List.getElem?_eq_none hge2]
        · exact how_ne
        · intro x p _ hp heq; subst heq
          cases x with
          | stackComp _ => simp [ownerParent] at hp
          | gcObj _ => simp [ownerParent] at hp
          | box b =>
              simp only [ownerParent] at hp
              cases hget : s.boxes[b]? with
              | none => rw [hget] at hp; cases hp
              | some bx =>
                  rw [hget] at hp; cases hal : bx.alive with
                  | false => simp [hal] at hp
                  | true =>
                      simp only [hal, ↓reduceIte, Option.some.injEq] at hp
                      have h' := hInv.boxOwner b bx hget hal; rw [hp] at h'
                      simp [isLiveBoxB, n] at h'
          | handle hd =>
              simp only [ownerParent] at hp
              cases hget : s.handles[hd]? with
              | none => rw [hget] at hp; cases hp
              | some hs =>
                  rw [hget] at hp; cases hst : hs.state with
                  | free => simp [hst] at hp | deferred => simp [hst] at hp
                  | live =>
                      simp only [hst, beq_self_eq_true, ↓reduceIte, Option.map_eq_some_iff] at hp
                      obtain ⟨ow, how, hto⟩ := hp
                      have h' := hInv.handleInv hd hs hget; simp only [hst, how] at h'
                      cases ow with
                      | stackComp _ => cases hto | gcObj _ => cases hto
                      | box pb =>
                          cases hto; simp [isLiveBoxB, n] at h'
      have hhi' : HandleInv s' := by
        intro h hs hhg; have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp _ => exact h' | gcObj _ => exact h' | box pb => exact hbx_sub pb h'
        · exact h'
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, ?_, ?_, e8, e9⟩
      · intro bx hbx hal x hx
        simp only [List.mem_append, List.mem_singleton] at hbx
        rcases hbx with hm | rfl
        · exact e6 bx hm hal x hx
        · simp at hx
      · intro bx hbx hal
        simp only [List.mem_append, List.mem_singleton] at hbx
        rcases hbx with hm | rfl
        · exact e7 bx hm hal
        · cases hal
  | @moveBox b bx newOwner hget hal hliveOw hanc =>
      have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
      have hbx_eq : s.boxes[b] = bx := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with boxes := s.boxes.set b { bx with owner := newOwner } }
      have hbxLive : ∀ b0, isLiveBoxB s' b0 = isLiveBoxB s b0 := by
        intro b0; unfold isLiveBoxB
        by_cases hbb : b0 = b
        · subst hbb; simp [s', getElem?_set_eq hlt, hget]
        · simp [s', getElem?_set_ne hbb]
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0)
          s.boxes b { bx with owner := newOwner } hlt
        rw [hbx_eq] at hset; dsimp only [s'] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b0 bx0 hbg hal0
        by_cases hbb : b0 = b
        · subst hbb; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hbg; subst hbg
          cases how : newOwner with
          | stackComp _ => rw [how] at hliveOw; exact hliveOw
          | gcObj _ => rw [how] at hliveOw; exact hliveOw
          | handle _ => rw [how] at hliveOw; exact hliveOw
          | box pb =>
              rw [how] at hliveOw hanc
              have hne : pb ≠ b0 := by
                intro heq; subst heq; rw [boxInAncestorChain] at hanc; simp at hanc
              exact ⟨by rw [hbxLive]; exact hliveOw, hne⟩
        · simp only [s', getElem?_set_ne hbb] at hbg
          have h' := hInv.boxOwner b0 bx0 hbg hal0
          cases how : bx0.owner <;> simp only [how] at h' ⊢
          · exact h'
          · exact h'
          · exact ⟨by rw [hbxLive]; exact h'.1, h'.2⟩
          · exact h'
      have hown' : OwnAcyclic s' := moveBox_preserves_ownAcyclic hInv.ownAcyclic hget hal hanc
      have hhi' : HandleInv s' := by
        intro h hs hhg; have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp _ => exact h' | gcObj _ => exact h' | box pb => change isLiveBoxB s' pb = true; rw [hbxLive]; exact h'
        · exact h'
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, ?_, ?_, e8, e9⟩
      · intro bx' hbx' hal' x hx
        rcases mem_of_set hbx' with rfl | hm
        · exact e6 bx (List.mem_of_getElem? hget) hal x hx
        · exact e6 bx' hm hal' x hx
      · intro bx' hbx' hal'
        rcases mem_of_set hbx' with rfl | hm
        · exfalso; dsimp only at hal'; rw [hal] at hal'; cases hal'
        · exact e7 bx' hm hal'
  | @drainBoxGcEdge b bx c rest hget hal hremFirst =>
      have hrem : removeEdgeFromLoc s (.box b) c = some { s with boxes := s.boxes.set b { bx with gcEdges := rest } } := by
        simp [removeEdgeFromLoc, hget, hal, hremFirst]
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hcLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hdec := decRc_preserves_after_drop hInv.rc hcLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1
        (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 ((handleInv_iff_except_false _).mp (hr.2.2.2.2.2.2.2 hInv.handleInv))
      exact ⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩
  | @freeEmptyBox b bx hget hal hedges hnocb hnoch =>
      have hlt : b < s.boxes.length := (List.getElem?_eq_some_iff.mp hget).1
      have hbx_eq : s.boxes[b] = bx := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with boxes := s.boxes.set b { bx with alive := false, gcEdges := [] } }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun bx' : UniqueBox => if bx'.alive then bx'.gcEdges.count x else 0)
          s.boxes b { bx with alive := false, gcEdges := [] } hlt
        rw [hbx_eq] at hset; dsimp only [s']
        simp only [hal, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b0 bx0 hbg hal0
        by_cases hbb : b0 = b
        · subst hbb; simp [s', getElem?_set_eq hlt] at hbg; subst hbg; cases hal0
        · simp only [s', getElem?_set_ne hbb] at hbg
          have h' := hInv.boxOwner b0 bx0 hbg hal0
          cases how : bx0.owner <;> simp only [how] at h' ⊢
          · exact h'
          · exact h'
          · rename_i pbid
            have hne : pbid ≠ b := by
              intro heq; subst heq
              have hany : hasLiveChildBox s (.box pbid) = true := by
                simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                exact ⟨bx0, List.mem_of_getElem? hbg, hal0, how⟩
              rw [hany] at hnocb; cases hnocb
            exact ⟨by unfold isLiveBoxB; simp only [s', getElem?_set_ne hne]; exact h'.1, h'.2⟩
          · exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; cases x with
        | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | handle _ => exact Or.inr rfl
        | box b0 =>
            by_cases hbb : b0 = b
            · subst hbb; left; simp [ownerParent, getElem?_set_eq hlt]
            · right; simp [ownerParent, getElem?_set_ne hbb]
      have hhi' : HandleInv s' := by
        intro h hs hhg; have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp _ => exact h' | gcObj _ => exact h'
              | box pbid =>
                  have hne : pbid ≠ b := by
                    intro heq; subst heq
                    have hany : hasLiveChildHandle s (.box pbid) = true := by
                      simp only [hasLiveChildHandle, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                      exact ⟨hs, List.mem_of_getElem? hhg, hst, how⟩
                    rw [hany] at hnoch; cases hnoch
                  unfold isLiveBoxB; simp only [s', getElem?_set_ne hne]; exact h'
        · exact h'
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, ?_, ?_, e8, e9⟩
      · intro bx' hbx' hal' x hx; rcases mem_of_set hbx' with rfl | hm
        · cases hal'
        · exact e6 bx' hm hal' x hx
      · intro bx' hbx' hal'; rcases mem_of_set hbx' with rfl | hm
        · rfl
        · exact e7 bx' hm hal'
  | @allocHandle owner hliveOw =>
      let n := s.handles.length
      let s' : HeapState := { s with handles := s.handles ++ [{ state := .live, owner := some owner, guardCount := 0, gcEdges := [] }] }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        simp [s', sumBy_append_singleton]
      have hact_sub : ∀ h, isActiveHandleB s h = true → isActiveHandleB s' h = true := by
        intro h hh; unfold isActiveHandleB at hh ⊢
        cases hget : s.handles[h]? with
        | none => rw [hget] at hh; cases hh
        | some hs =>
            have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
            simp [s', List.getElem?_append_left hlt, hget] at hh ⊢; exact hh
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · exact hact_sub _ h'
      have hown' : OwnAcyclic s' := by
        apply append_fresh_node_ownAcyclic (fresh := .handle n) (p0 := owner.toBoxOwner) hInv.ownAcyclic
        · simp [s', Nat.add_assoc]
        · simp [ownerParent, s', n]
        · intro x hne; cases x with
          | stackComp _ => rfl | gcObj _ => rfl | box _ => rfl
          | handle hd =>
              have hhn : hd ≠ n := fun heq => hne (heq ▸ rfl)
              by_cases hlt : hd < n
              · simp [ownerParent, s', List.getElem?_append_left hlt]
              · have hge1 : s.handles.length ≤ hd := Nat.le_of_not_lt hlt
                have hge2 : (s.handles ++ ([{ state := .live, owner := some owner, guardCount := 0, gcEdges := [] }] : List HandleSlot)).length ≤ hd := by rw [List.length_append, List.length_singleton]; exact Nat.succ_le_of_lt (Nat.lt_of_le_of_ne hge1 (Ne.symm hhn))
                simp [ownerParent, s', List.getElem?_eq_none hge1, List.getElem?_eq_none hge2]
        · cases owner <;> simp [HandleOwner.toBoxOwner]
        · intro x p _ hp heq; subst heq
          cases x with
          | stackComp _ => simp [ownerParent] at hp
          | gcObj _ => simp [ownerParent] at hp
          | handle hd =>
              simp only [ownerParent] at hp
              cases hget : s.handles[hd]? with
              | none => rw [hget] at hp; cases hp
              | some hs =>
                  rw [hget] at hp; cases hst : hs.state with
                  | free => simp [hst] at hp | deferred => simp [hst] at hp
                  | live =>
                      simp only [hst, beq_self_eq_true, ↓reduceIte, Option.map_eq_some_iff] at hp
                      obtain ⟨ow, _, hto⟩ := hp
                      cases ow <;> cases hto
          | box b =>
              simp only [ownerParent] at hp
              cases hget : s.boxes[b]? with
              | none => rw [hget] at hp; cases hp
              | some bx =>
                  rw [hget] at hp; cases hal : bx.alive with
                  | false => simp [hal] at hp
                  | true =>
                      simp only [hal, ↓reduceIte, Option.some.injEq] at hp
                      have h' := hInv.boxOwner b bx hget hal; rw [hp] at h'
                      simp [isActiveHandleB, n] at h'
      have hhi' : HandleInv s' := by
        intro h hs hhg
        by_cases hlt : h < n
        · rw [List.getElem?_append_left hlt] at hhg; exact hInv.handleInv h hs hhg
        · by_cases hhn : h = n
          · subst hhn
            have hgetn : (s.handles ++ [{ state := .live, owner := some owner, guardCount := 0, gcEdges := [] }])[n]? = some { state := .live, owner := some owner, guardCount := 0, gcEdges := [] } := by simp [n]
            rw [hgetn, Option.some.injEq] at hhg; subst hhg
            cases owner <;> exact hliveOw
          · have hge : (s.handles ++ ([{ state := .live, owner := some owner, guardCount := 0, gcEdges := [] }] : List HandleSlot)).length ≤ h := by rw [List.length_append, List.length_singleton]; exact Nat.succ_le_of_lt (Nat.lt_of_le_of_ne (Nat.le_of_not_lt hlt) (Ne.symm hhn))
            rw [List.getElem?_eq_none hge] at hhg; cases hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs hhs hne x hx
        simp only [List.mem_append, List.mem_singleton] at hhs
        rcases hhs with hm | rfl
        · exact e8 hs hm hne x hx
        · simp at hx
      · intro hs hhs hfree
        simp only [List.mem_append, List.mem_singleton] at hhs
        rcases hhs with hm | rfl
        · exact e9 hs hm hfree
        · cases hfree
  | @acquireGuard h hs hget hst =>
      have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[h] = hs := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with handles := s.handles.set h { hs with guardCount := hs.guardCount + 1 } }
      have hact : ∀ hd, isActiveHandleB s' hd = isActiveHandleB s hd := by
        intro hd; unfold isActiveHandleB; by_cases hh : hd = h
        · subst hh; simp [s', getElem?_set_eq hlt, hget]
        · simp [s', getElem?_set_ne hh]
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles h { hs with guardCount := hs.guardCount + 1 } hlt
        rw [hhs_eq] at hset; dsimp only [s'] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rw [hact]; exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; right; cases x with
        | stackComp _ => rfl | gcObj _ => rfl | box _ => rfl
        | handle hd =>
            by_cases hh : hd = h
            · subst hh; simp [ownerParent, getElem?_set_eq hlt, hget]
            · simp [ownerParent, getElem?_set_ne hh]
      have hhi' : HandleInv s' := by
        intro hd hs' hhg
        by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg
          have h' := hInv.handleInv hd hs hget; dsimp only [s']; simpa [hst, isLiveCompB, isLiveGcB, isLiveBoxB] using h'
        · simp only [s', getElem?_set_ne hh] at hhg; exact hInv.handleInv hd hs' hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs' hhs' hne x hx; rcases mem_of_set hhs' with rfl | hm
        · exact e8 hs (List.mem_of_getElem? hget) hne x hx
        · exact e8 hs' hm hne x hx
      · intro hs' hhs' hfree; rcases mem_of_set hhs' with rfl | hm
        · exfalso; dsimp only at hfree; rw [hst] at hfree; cases hfree
        · exact e9 hs' hm hfree
  | @releaseGuardLive h hs n hget hst _ =>
      have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[h] = hs := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with handles := s.handles.set h { hs with guardCount := n } }
      have hact : ∀ hd, isActiveHandleB s' hd = isActiveHandleB s hd := by
        intro hd; unfold isActiveHandleB; by_cases hh : hd = h
        · subst hh; simp [s', getElem?_set_eq hlt, hget]
        · simp [s', getElem?_set_ne hh]
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles h { hs with guardCount := n } hlt
        rw [hhs_eq] at hset; dsimp only [s'] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rw [hact]; exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; right; cases x with
        | stackComp _ => rfl | gcObj _ => rfl | box _ => rfl
        | handle hd =>
            by_cases hh : hd = h
            · subst hh; simp [ownerParent, getElem?_set_eq hlt, hget]
            · simp [ownerParent, getElem?_set_ne hh]
      have hhi' : HandleInv s' := by
        intro hd hs' hhg
        by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg
          have h' := hInv.handleInv hd hs hget; dsimp only [s']; simpa [hst, isLiveCompB, isLiveGcB, isLiveBoxB] using h'
        · simp only [s', getElem?_set_ne hh] at hhg; exact hInv.handleInv hd hs' hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs' hhs' hne x hx; rcases mem_of_set hhs' with rfl | hm
        · exact e8 hs (List.mem_of_getElem? hget) hne x hx
        · exact e8 hs' hm hne x hx
      · intro hs' hhs' hfree; rcases mem_of_set hhs' with rfl | hm
        · exfalso; dsimp only at hfree; rw [hst] at hfree; cases hfree
        · exact e9 hs' hm hfree
  | @dropHandlePrimaryToDeferred h hs hget hst _ =>
      have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[h] = hs := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with handles := s.handles.set h { hs with state := .deferred, owner := none } }
      have hact : ∀ hd, isActiveHandleB s' hd = isActiveHandleB s hd := by
        intro hd; unfold isActiveHandleB; by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, hget, hst]; rfl
        · simp [s', getElem?_set_ne hh]
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles h { hs with state := .deferred, owner := none } hlt
        rw [hhs_eq] at hset; dsimp only [s']
        have hd1 : (HandleState.deferred != HandleState.free) = true := rfl
        have hl1 : (HandleState.live != HandleState.free) = true := rfl
        simp only [hst, hd1, hl1, ↓reduceIte] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rw [hact]; exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; cases x with
        | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | box _ => exact Or.inr rfl
        | handle hd =>
            by_cases hh : hd = h
            · subst hh; left; simp [ownerParent, getElem?_set_eq hlt]
            · right; simp [ownerParent, getElem?_set_ne hh]
      have hhi' : HandleInv s' := by
        intro hd hs' hhg
        by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg; rfl
        · simp only [s', getElem?_set_ne hh] at hhg; exact hInv.handleInv hd hs' hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs' hhs' hne x hx; rcases mem_of_set hhs' with rfl | hm
        · exact e8 hs (List.mem_of_getElem? hget) (by simp [hst]) x hx
        · exact e8 hs' hm hne x hx
      · intro hs' hhs' hfree; rcases mem_of_set hhs' with rfl | hm
        · cases hfree
        · exact e9 hs' hm hfree
  | @dropHandlePrimaryDirect h hs hget hst _ hedges hnocb =>
      have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[h] = hs := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles h { state := .free, owner := none, guardCount := 0, gcEdges := [] } hlt
        rw [hhs_eq] at hset; dsimp only [s']
        have hl1 : (HandleState.live != HandleState.free) = true := rfl
        have hf1 : (HandleState.free != HandleState.free) = false := rfl
        simp only [hst, hl1, hf1, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rename_i phid
          have hne : phid ≠ h := by
            intro heq; subst heq
            have hany : hasLiveChildBox s (.handle phid) = true := by
              simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
              exact ⟨bx, List.mem_of_getElem? hbg, hal, how⟩
            rw [hany] at hnocb; cases hnocb
          unfold isActiveHandleB; simp only [s', getElem?_set_ne hne]; exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; cases x with
        | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | box _ => exact Or.inr rfl
        | handle hd =>
            by_cases hh : hd = h
            · subst hh; left; simp [ownerParent, getElem?_set_eq hlt]
            · right; simp [ownerParent, getElem?_set_ne hh]
      have hhi' : HandleInv s' := by
        intro hd hs' hhg
        by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg; exact ⟨rfl, rfl, rfl⟩
        · simp only [s', getElem?_set_ne hh] at hhg; exact hInv.handleInv hd hs' hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs' hhs' hne x hx; rcases mem_of_set hhs' with rfl | hm
        · exact absurd rfl hne
        · exact e8 hs' hm hne x hx
      · intro hs' hhs' hfree; rcases mem_of_set hhs' with rfl | hm
        · simp
        · exact e9 hs' hm hfree
  | @releaseLastGuardDeferred h hs hget hst _ hedges hnocb =>
      have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[h] = hs := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles h { state := .free, owner := none, guardCount := 0, gcEdges := [] } hlt
        rw [hhs_eq] at hset; dsimp only [s']
        have hd1 : (HandleState.deferred != HandleState.free) = true := rfl
        have hf1 : (HandleState.free != HandleState.free) = false := rfl
        simp only [hst, hd1, hf1, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rename_i phid
          have hne : phid ≠ h := by
            intro heq; subst heq
            have hany : hasLiveChildBox s (.handle phid) = true := by
              simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
              exact ⟨bx, List.mem_of_getElem? hbg, hal, how⟩
            rw [hany] at hnocb; cases hnocb
          unfold isActiveHandleB; simp only [s', getElem?_set_ne hne]; exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; cases x with
        | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | box _ => exact Or.inr rfl
        | handle hd =>
            by_cases hh : hd = h
            · subst hh; left; simp [ownerParent, getElem?_set_eq hlt]
            · right; simp [ownerParent, getElem?_set_ne hh]
      have hhi' : HandleInv s' := by
        intro hd hs' hhg
        by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg; exact ⟨rfl, rfl, rfl⟩
        · simp only [s', getElem?_set_ne hh] at hhg; exact hInv.handleInv hd hs' hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs' hhs' hne x hx; rcases mem_of_set hhs' with rfl | hm
        · exact absurd rfl hne
        · exact e8 hs' hm hne x hx
      · intro hs' hhs' hfree; rcases mem_of_set hhs' with rfl | hm
        · simp
        · exact e9 hs' hm hfree
  | @drainHandleGcEdge h hs c rest hget hne hremFirst =>
      have hneb : (hs.state != .free) = true := by cases hst : hs.state <;> simp_all
      have hrem : removeEdgeFromLoc s (.handle h) c = some { s with handles := s.handles.set h { hs with gcEdges := rest } } := by
        simp [removeEdgeFromLoc, hget, hneb, hremFirst]
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hcLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hdec := decRc_preserves_after_drop hInv.rc hcLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1
        (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 ((handleInv_iff_except_false _).mp (hr.2.2.2.2.2.2.2 hInv.handleInv))
      exact ⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩
  | @freeEmptyHandle h hs hget hne hedges hnocb =>
      have hlt : h < s.handles.length := (List.getElem?_eq_some_iff.mp hget).1
      have hhs_eq : s.handles[h] = hs := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with handles := s.handles.set h { state := .free, owner := none, guardCount := 0, gcEdges := [] } }
      have hneb : (hs.state != .free) = true := by cases hst : hs.state <;> simp_all
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun hs' : HandleSlot => if hs'.state != .free then hs'.gcEdges.count x else 0)
          s.handles h { state := .free, owner := none, guardCount := 0, gcEdges := [] } hlt
        rw [hhs_eq] at hset; dsimp only [s']
        have hf1 : (HandleState.free != HandleState.free) = false := rfl
        simp only [hneb, hf1, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · exact h'
        · exact h'
        · exact h'
        · rename_i phid
          have hne' : phid ≠ h := by
            intro heq; subst heq
            have hany : hasLiveChildBox s (.handle phid) = true := by
              simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
              exact ⟨bx, List.mem_of_getElem? hbg, hal, how⟩
            rw [hany] at hnocb; cases hnocb
          unfold isActiveHandleB; simp only [s', getElem?_set_ne hne']; exact h'
      have hown' : OwnAcyclic s' := by
        intro u; simp only [s', List.length_set]
        apply ownerStepsToNone_mono_sub _ (hInv.ownAcyclic u)
        intro x; cases x with
        | stackComp _ => exact Or.inr rfl | gcObj _ => exact Or.inr rfl | box _ => exact Or.inr rfl
        | handle hd =>
            by_cases hh : hd = h
            · subst hh; left; simp [ownerParent, getElem?_set_eq hlt]
            · right; simp [ownerParent, getElem?_set_ne hh]
      have hhi' : HandleInv s' := by
        intro hd hs' hhg
        by_cases hh : hd = h
        · subst hh; simp only [s', getElem?_set_eq hlt, Option.some.injEq] at hhg; subst hhg; exact ⟨rfl, rfl, rfl⟩
        · simp only [s', getElem?_set_ne hh] at hhg; exact hInv.handleInv hd hs' hhg
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, e2, e3, e4, e5, e6, e7, ?_, ?_⟩
      · intro hs' hhs' hne' x hx; rcases mem_of_set hhs' with rfl | hm
        · exact absurd rfl hne'
        · exact e8 hs' hm hne' x hx
      · intro hs' hhs' hfree; rcases mem_of_set hhs' with rfl | hm
        · simp
        · exact e9 hs' hm hfree
  | fallbackSweep hRoot _ =>
      exact (doFallbackSweep_preserves hInv hRoot).1
  | @scopeDropShadow sid sl o hget ht =>
      have hrem : removeEdgeFromLoc s (.shadow sid) o = some { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } } := by
        simp [removeEdgeFromLoc, hget, ht]
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hoLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hdec := decRc_preserves_after_drop hInv.rc hoLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1
        (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 ((handleInv_iff_except_false _).mp (hr.2.2.2.2.2.2.2 hInv.handleInv))
      exact ⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩
  | @scopeUnrootShadow sid sl hget =>
      have hlt : sid < s.shadowSlots.length := (List.getElem?_eq_some_iff.mp hget).1
      have hsl_eq : s.shadowSlots[sid] = sl := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with shadowSlots := s.shadowSlots.set sid { sl with rooted := false } }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun sl' : ShadowSlot => countOpt sl'.target x)
          s.shadowSlots sid { sl with rooted := false } hlt
        rw [hsl_eq] at hset; dsimp only [s'] at hset ⊢; omega
      have hown' : OwnAcyclic s' := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      have hmeta := box_handle_inv_of_same_meta (s1 := s') (s2 := s) (fun _ => rfl) (fun _ => rfl) (fun _ => rfl) rfl rfl
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hmeta.1 hInv.boxOwner, hmeta.2.1 hInv.boxAcyclic, hown', hmeta.2.2 hInv.handleInv⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨?_, e2, e3, e4, e5, e6, e7, e8, e9⟩
      intro sl' hsl' x hx; rcases mem_of_set hsl' with rfl | hm
      · exact e1 sl (List.mem_of_getElem? hget) x hx
      · exact e1 sl' hm x hx
  | @scopeDropCompEdge cid sc o rest hget hal hremFirst =>
      have hrem : removeEdgeFromLoc s (.stackComp cid) o = some { s with stackComps := s.stackComps.set cid { sc with gcEdges := rest } } := by
        simp [removeEdgeFromLoc, hget, hal, hremFirst]
      have hr := removeEdgeFromLoc_struct hrem
      obtain ⟨hoLive, hew1⟩ := hr.2.2.2.2.1 hInv.edges
      have hown1 := removeEdgeFromLoc_preserves_ownAcyclic hInv.ownAcyclic hrem
      have hdec := decRc_preserves_after_drop hInv.rc hoLive hr.1 hr.2.1 hr.2.2.1 hr.2.2.2.1 hew1
        (hr.2.2.2.2.2.1 hInv.boxOwner) hown1 ((handleInv_iff_except_false _).mp (hr.2.2.2.2.2.2.2 hInv.handleInv))
      exact ⟨hdec.1, hdec.2.1, hdec.2.2.1, ownAcyclic_implies_boxAcyclic hdec.2.2.1 hdec.2.2.2.1, hdec.2.2.2.1, (handleInv_iff_except_false _).mpr hdec.2.2.2.2⟩
  | @scopeFinishComp cid sc hget hal hedges hnocb hnoch =>
      have hlt : cid < s.stackComps.length := (List.getElem?_eq_some_iff.mp hget).1
      have hsc_eq : s.stackComps[cid] = sc := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with stackComps := s.stackComps.set cid { sc with alive := false, gcEdges := [] } }
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0)
          s.stackComps cid { sc with alive := false, gcEdges := [] } hlt
        rw [hsc_eq] at hset; dsimp only [s']
        simp only [hal, hedges, List.count_nil, ↓reduceIte, Bool.false_eq_true] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal0; have h' := hInv.boxOwner b bx hbg hal0
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · rename_i pcid
          have hne : pcid ≠ cid := by
            intro heq; subst heq
            have hany : hasLiveChildBox s (.stackComp pcid) = true := by
              simp only [hasLiveChildBox, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
              exact ⟨bx, List.mem_of_getElem? hbg, hal0, how⟩
            rw [hany] at hnocb; cases hnocb
          unfold isLiveCompB; simp only [s', getElem?_set_ne hne]; exact h'
        · exact h'
        · exact h'
        · exact h'
      have hhi' : HandleInv s' := by
        intro h hs hhg; have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | gcObj _ => exact h' | box _ => exact h'
              | stackComp pcid =>
                  have hne : pcid ≠ cid := by
                    intro heq; subst heq
                    have hany : hasLiveChildHandle s (.stackComp pcid) = true := by
                      simp only [hasLiveChildHandle, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
                      exact ⟨hs, List.mem_of_getElem? hhg, hst, how⟩
                    rw [hany] at hnoch; cases hnoch
                  unfold isLiveCompB; simp only [s', getElem?_set_ne hne]; exact h'
        · exact h'
      have hown' : OwnAcyclic s' := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, ?_, ?_, e4, e5, e6, e7, e8, e9⟩
      · intro sc' hsc' hal' x hx; rcases mem_of_set hsc' with rfl | hm
        · cases hal'
        · exact e2 sc' hm hal' x hx
      · intro sc' hsc' hal'; rcases mem_of_set hsc' with rfl | hm
        · rfl
        · exact e3 sc' hm hal'
  | @scopeUnrootComp cid sc hget =>
      have hlt : cid < s.stackComps.length := (List.getElem?_eq_some_iff.mp hget).1
      have hsc_eq : s.stackComps[cid] = sc := (List.getElem?_eq_some_iff.mp hget).2
      let s' : HeapState := { s with stackComps := s.stackComps.set cid { sc with rooted := false } }
      have hcomp : ∀ c, isLiveCompB s' c = isLiveCompB s c := by
        intro c; unfold isLiveCompB; by_cases hc : c = cid
        · subst hc; simp [s', getElem?_set_eq hlt, hget]
        · simp [s', getElem?_set_ne hc]
      have hdeg : ∀ x, totalInDeg s' x = totalInDeg s x := by
        intro x; unfold totalInDeg shadowInDeg stackCompInDeg gcObjInDeg boxInDeg handleInDeg
        have hset := sumBy_set (fun sc' : StackComp => if sc'.alive then sc'.gcEdges.count x else 0)
          s.stackComps cid { sc with rooted := false } hlt
        rw [hsc_eq] at hset; dsimp only [s'] at hset ⊢; omega
      have hbo' : BoxOwnerAlive s' := by
        intro b bx hbg hal; have h' := hInv.boxOwner b bx hbg hal
        cases how : bx.owner <;> simp only [how] at h' ⊢
        · rw [hcomp]; exact h'
        · exact h'
        · exact h'
        · exact h'
      have hhi' : HandleInv s' := by
        intro h hs hhg; have h' := hInv.handleInv h hs hhg
        cases hst : hs.state <;> simp only [hst] at h' ⊢
        · exact h'
        · cases how : hs.owner with
          | none => simp [how] at h'
          | some ow =>
              simp only [how] at h' ⊢
              cases ow with
              | stackComp c => change isLiveCompB s' c = true; rw [hcomp]; exact h' | gcObj _ => exact h' | box _ => exact h'
        · exact h'
      have hown' : OwnAcyclic s' := ownAcyclic_of_same_boxes_handles hInv.ownAcyclic rfl rfl
      refine ⟨fun x hx => by rw [hdeg]; exact hInv.rc x hx, ?_, hbo', ownAcyclic_implies_boxAcyclic hbo' hown', hown', hhi'⟩
      rcases hInv.edges with ⟨e1, e2, e3, e4, e5, e6, e7, e8, e9⟩
      refine ⟨e1, ?_, ?_, e4, e5, e6, e7, e8, e9⟩
      · intro sc' hsc' hal' x hx; rcases mem_of_set hsc' with rfl | hm
        · exact e2 sc (List.mem_of_getElem? hget) hal' x hx
        · exact e2 sc' hm hal' x hx
      · intro sc' hsc' hal'; rcases mem_of_set hsc' with rfl | hm
        · exact e3 sc (List.mem_of_getElem? hget) hal'
        · exact e3 sc' hm hal'

/-- 空堆满足完整堆不变式。 -/
theorem heapInv_empty : HeapInv HeapState.empty := by
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro o ho; simp [isLiveGc, isLiveGcB, HeapState.empty] at ho
  · refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩ <;> simp [HeapState.empty]
  · intro _ _ hget; simp [HeapState.empty] at hget
  · intro _ _ hget; simp [HeapState.empty] at hget
  · intro u; simp [HeapState.empty, ownerStepsToNone, ownerParent]; cases u <;> rfl
  · intro _ _ hget; simp [HeapState.empty] at hget

/-- 可达堆状态满足完整堆不变式。 -/
theorem reachableState_heapInv {s : HeapState} (hReach : ReachableState s) : HeapInv s := by
  induction hReach with
  | init => exact heapInv_empty
  | step _ hStep ih => exact step_preserves_heapInv ih hStep

/-- 定理 ① 主定理：从空堆出发沿任意合法步进序列到达的状态，每个存活 GcObj 的 rcField 恒等于五类持有位置的跨堆强入边总数。 -/
theorem rc_step_preserves_cross_domain_indegree {s : HeapState} (hReach : ReachableState s) :
    ∀ o, isLiveGc s o → rcFieldOf s o = totalInDeg s o :=
  (reachableState_heapInv hReach).rc

/-- 定理 ② 主定理（S2.6 跨堆环审计判据）：
    在可达且全入根的堆状态下，对任意欠标记子集 M' ⊆ Reachable(s) 及其未标记活集 U' = Live \ M'，
    审计守恒方程（∀ o ∈ U', rc(o) = internalInDeg(U', o)）成立当且仅当 U' 全不可达。 -/
theorem audit_equation_characterizes_unreachable_cycles
    {s : HeapState} (hReach : ReachableState s) (hRoot : AllLiveRooted s)
    (M' : GcId → Bool) (hSub : ∀ g, M' g = true → Reachable s g) :
    (∀ o, isUnmarkedLiveB s M' o = true → rcFieldOf s o = internalInDeg s (isUnmarkedLiveB s M') o) ↔
    (∀ o, isUnmarkedLiveB s M' o = true → ¬ Reachable s o) :=
  audit_equation_of_heapInv (reachableState_heapInv hReach) hRoot M' hSub

/-- 定理 ② 推论 1：只要存在可达对象落入 U'，必存在某个 u ∈ U' 满足严格失衡 internalInDeg(U', u) < rc(u)。 -/
theorem audit_imbalance_of_missed_reachable
    {s : HeapState} (hReach : ReachableState s) (_hRoot : AllLiveRooted s)
    (M' : GcId → Bool) (_hSub : ∀ g, M' g = true → Reachable s g)
    {o : GcId} (hoU : isUnmarkedLiveB s M' o = true) (hoReach : Reachable s o) :
    ∃ u, isUnmarkedLiveB s M' u = true ∧ internalInDeg s (isUnmarkedLiveB s M') u < rcFieldOf s u :=
  exists_strict_imbalance_of_reachable_in_U (reachableState_heapInv hReach) M' hoReach hoU

/-- 定理 ② 推论 2：遗漏任何直接根（影子槽/栈复合/活跃句柄或其直属盒）进入 U'，该对象本身即严格失衡。 -/
theorem missed_root_implies_strict_imbalance
    {s : HeapState} (hReach : ReachableState s) (_hRoot : AllLiveRooted s)
    (M' : GcId → Bool) (_hSub : ∀ g, M' g = true → Reachable s g)
    {o : GcId} (hoU : isUnmarkedLiveB s M' o = true) (hDir : directRootB s .full o = true) :
    internalInDeg s (isUnmarkedLiveB s M') o < rcFieldOf s o := by
  have hInv := reachableState_heapInv hReach
  have hoLive : isLiveGc s o := by
    unfold isUnmarkedLiveB at hoU; simp only [Bool.and_eq_true] at hoU; exact hoU.1
  have hpos := externalInDeg_pos_of_directRoot (isUnmarkedLiveB s M') hDir
  have hrc := hInv.rc o hoLive
  have hsplit := totalInDeg_eq_ext_add_int s (isUnmarkedLiveB s M') o
  omega

/-- 定理 ② 推论 3：遗漏 Deferred 句柄槽（直接边或句柄所属独占盒载荷边）必导致严格失衡。 -/
theorem missed_deferred_handle_implies_strict_imbalance
    {s : HeapState} (hReach : ReachableState s) (hRoot : AllLiveRooted s)
    (M' : GcId → Bool) (hSub : ∀ g, M' g = true → Reachable s g)
    {hid : HandleId} {hs : HandleSlot} {o : GcId}
    (hget : s.handles[hid]? = some hs) (hdef : hs.state = .deferred)
    (hedge : o ∈ hs.gcEdges ∨ ∃ b bx, s.boxes[b]? = some bx ∧ bx.alive = true ∧
        boxUltimateHost s b = some (.handle hid) ∧ o ∈ bx.gcEdges)
    (hoU : isUnmarkedLiveB s M' o = true) :
    internalInDeg s (isUnmarkedLiveB s M') o < rcFieldOf s o := by
  have hoLive : isLiveGc s o := by
    unfold isUnmarkedLiveB at hoU; simp only [Bool.and_eq_true] at hoU; exact hoU.1
  have hDir : directRootB s .full o = true := by
    unfold directRootB
    simp only [Bool.and_eq_true, Bool.or_eq_true]
    refine ⟨hoLive, Or.inr ?_⟩
    rw [List.any_eq_true]
    refine ⟨(hid, hs), mem_enumList_iff.mpr hget, ?_⟩
    simp only [Bool.and_eq_true, Bool.or_eq_true]
    refine ⟨by simp [isHandleRootB, hget, hdef, TraceCfg.full], ?_⟩
    rcases hedge with h1 | ⟨b, bx, hbg, hal, hhost, hbmem⟩
    · left; exact List.contains_iff_mem.mpr h1
    · right
      unfold boxDirectToGcB
      simp only [TraceCfg.full, Bool.true_and, List.any_eq_true]
      refine ⟨(b, bx), mem_enumList_iff.mpr hbg, ?_⟩
      simp only [Bool.and_eq_true, beq_iff_eq]
      exact ⟨⟨hal, hhost⟩, List.contains_iff_mem.mpr hbmem⟩
  exact missed_root_implies_strict_imbalance hReach hRoot M' hSub hoU hDir

/-- 定理 ② 推论 4：遗漏穿透活独占盒（宿主为栈复合 / 活跃句柄 / 可达 GcObj）必导致 U' 存在严格失衡对象。 -/
theorem missed_box_penetration_implies_strict_imbalance
    {s : HeapState} (hReach : ReachableState s) (hRoot : AllLiveRooted s)
    (M' : GcId → Bool) (hSub : ∀ g, M' g = true → Reachable s g)
    {b : BoxId} {bx : UniqueBox} {o : GcId}
    (hget : s.boxes[b]? = some bx) (hal : bx.alive = true) (hedge : o ∈ bx.gcEdges)
    (hhost : (∃ c, boxUltimateHost s b = some (.stackComp c)) ∨
             (∃ h, boxUltimateHost s b = some (.handle h)) ∨
             (∃ g, boxUltimateHost s b = some (.gcObj g) ∧ Reachable s g))
    (hoU : isUnmarkedLiveB s M' o = true) :
    ∃ u, isUnmarkedLiveB s M' u = true ∧ internalInDeg s (isUnmarkedLiveB s M') u < rcFieldOf s u := by
  have hoLive : isLiveGc s o := by
    unfold isUnmarkedLiveB at hoU; simp only [Bool.and_eq_true] at hoU; exact hoU.1
  have hBoxDir : ∀ uh, boxUltimateHost s b = some uh → boxDirectToGcB s .full uh o = true := by
    intro uh huh
    unfold boxDirectToGcB
    simp only [TraceCfg.full, Bool.true_and, List.any_eq_true]
    refine ⟨(b, bx), mem_enumList_iff.mpr hget, ?_⟩
    simp only [Bool.and_eq_true, beq_iff_eq]
    exact ⟨⟨hal, huh⟩, List.contains_iff_mem.mpr hedge⟩
  have hoReach : Reachable s o := by
    rcases hhost with ⟨c, hc⟩ | ⟨h, hh⟩ | ⟨g, hg, hgReach⟩
    · apply ReachableUnder.root
      have hcLive : isLiveCompB s c = true := by
        unfold boxUltimateHost at hc; simp only [hget, hal, ↓reduceIte] at hc
        exact resolveBoxHost_live hc
      unfold isLiveCompB at hcLive
      cases hcg : s.stackComps[c]? with
      | none => rw [hcg] at hcLive; cases hcLive
      | some sc =>
          rw [hcg] at hcLive
          have hrt : sc.rooted = true := hRoot.2 sc (List.mem_of_getElem? hcg) hcLive
          unfold directRootB; simp only [Bool.and_eq_true, Bool.or_eq_true]
          refine ⟨hoLive, Or.inl (Or.inr ?_)⟩
          rw [List.any_eq_true]
          refine ⟨(c, sc), mem_enumList_iff.mpr hcg, ?_⟩
          simp only [Bool.and_eq_true, Bool.or_eq_true]
          exact ⟨by simp [isCompRootB, hcg, hcLive, hrt, TraceCfg.full], Or.inr (hBoxDir (.stackComp c) hc)⟩
    · apply ReachableUnder.root
      have hhAct : isActiveHandleB s h = true := by
        unfold boxUltimateHost at hh; simp only [hget, hal, ↓reduceIte] at hh
        exact resolveBoxHost_live hh
      unfold isActiveHandleB at hhAct
      cases hhg : s.handles[h]? with
      | none => rw [hhg] at hhAct; cases hhAct
      | some hs =>
          rw [hhg] at hhAct
          unfold directRootB; simp only [Bool.and_eq_true, Bool.or_eq_true]
          refine ⟨hoLive, Or.inr ?_⟩
          rw [List.any_eq_true]
          refine ⟨(h, hs), mem_enumList_iff.mpr hhg, ?_⟩
          simp only [Bool.and_eq_true, Bool.or_eq_true]
          refine ⟨?_, Or.inr (hBoxDir (.handle h) hh)⟩
          cases hst : hs.state <;> simp [isHandleRootB, hhg, hst, TraceCfg.full] at hhAct ⊢
    · apply ReachableUnder.step hgReach
      have hgLive : isLiveGcB s g = true := by
        unfold boxUltimateHost at hg; simp only [hget, hal, ↓reduceIte] at hg
        exact resolveBoxHost_live hg
      have hgg_some : ∃ obj, s.gcObjs[g]? = some obj := by
        unfold isLiveGcB at hgLive
        cases hgg : s.gcObjs[g]? with
        | none => rw [hgg] at hgLive; cases hgLive
        | some obj => exact ⟨obj, rfl⟩
      obtain ⟨obj, hgg⟩ := hgg_some
      unfold gcStepEdgeB
      have hoLiveB : isLiveGcB s o = true := hoLive
      simp only [hgLive, hoLiveB, hgg, Bool.true_and, Bool.or_eq_true]
      exact Or.inr (hBoxDir (.gcObj g) hg)
  exact audit_imbalance_of_missed_reachable hReach hRoot M' hSub hoU hoReach

/-- 定理 ② 推论 5（后备清扫边界保正定理）：
    在静止全入根安全点（HeapInv ∧ AllLiveRooted ∧ DestroyQueueEmpty），
    阶段三第 4 步 detachWhiteEdges 拆完白集 W 及其所属盒强边之后、
    进入 W 名下 Live 句柄原生 teardown 之前，所有存活黑集 u ∈ M 仍严格满足 rcField > 0。 -/
theorem fallback_sweep_surviving_rc_pos
    {s : HeapState} (hReach : ReachableState s) (_hRoot : AllLiveRooted s) (_hDQ : DestroyQueueEmpty s) :
    let M := computeMarkSet s .full
    let W := fun o => isLiveGcB s o && !M o
    ∀ u, isLiveGc s u → M u = true → 0 < rcFieldOf (detachWhiteEdges s M W) u :=
  fun u _ hMu =>
    detachWhiteEdges_surviving_rc_pos_of_heapInv (reachableState_heapInv hReach)
      (computeMarkSet_sub_reachable s .full u hMu)

-- ============================================================================
-- 9. 定理 ③：作用域退出“先析构后摘根”充分性与必要性
--    - 严格复用 doFallbackSweep 与 drainCascade（零平行清扫逻辑）
--    - ExitFault 同时区分 doubleFree 与 useAfterFree
--    - ExitOrder 单点开关：dropThenUnroot / bulkUnrootThenDrop / unrootBeforeDrop
--    - NoPrematureWhiteSweep 检查每次清扫白集 W 与所有未析构变量/字段所持有对象不交
--    - 单变量反例采用复合局部 {g: gc T, f: Res} 按声明逆序先析构 f（触发清扫）后析构 g
-- ============================================================================

inductive ExitFault where
  | doubleFree (o : GcId)
  | useAfterFree (o : GcId)
  deriving DecidableEq, BEq, Repr

inductive ExitOrder where
  | dropThenUnroot
  | bulkUnrootThenDrop
  | unrootBeforeDrop
  deriving DecidableEq, BEq, Repr

/-- 栈上复合局部变量的单个字段退出项（按 core/02 §3.2 声明逆序排列）。 -/
inductive CompFieldExit where
  | gcField (o : GcId)
  | hookField (triggersSweep : Bool) (readTarget : Option GcId := none)
  deriving DecidableEq, BEq, Repr

/-- 作用域单个局部变量的退出项（按 core/02 §3.2 声明逆序排列；
    仅非 gc 局部资源与复合局部的非 gc 字段拥有可触发清扫的自定义析构钩子）。 -/
inductive ScopeVarExit where
  | shadowVar (sid : SlotId)
  | resHook (triggersSweep : Bool) (readTarget : Option GcId := none)
  | compVar (cid : CompId) (fields : List CompFieldExit)
  deriving DecidableEq, BEq, Repr

abbrev ScopeExitPlan := List ScopeVarExit

/-- 检查对象 o 是否仍由任意活影子槽或活栈复合持有（未析构完的栈侧强边）。 -/
def isHeldByStackB (s : HeapState) (o : GcId) : Bool :=
  s.shadowSlots.any (fun sl => sl.target == some o) ||
  s.stackComps.any (fun sc => sc.alive && sc.gcEdges.contains o)

/-- 计划读目标良构性：析构钩子读取的 gc 对象必须是当前仍由未析构栈变量/字段持有的对象。 -/
def CompFieldExit.readTargetsHeld (s : HeapState) : CompFieldExit → Prop
  | .gcField _ => True
  | .hookField _ none => True
  | .hookField _ (some o) => isHeldByStackB s o = true

def ScopeVarExit.hooksReadOnlyStackHeld : ScopeVarExit → Prop
  | .shadowVar _ => True
  | .resHook _ none => True
  | .resHook _ (some _) => True
  | .compVar _ _ => True

/-- 钩子在执行时，其 readTarget（若有）必须指向当前栈上某活槽/活复合仍持有的对象。
    为避免静态依赖运行期状态，我们将“不提前漂白”与“钩子只读未析构对象”统一刻画为：
    对当前尚未析构完毕的剩余栈持有对象，清扫白集 W 必须全部为 false。 -/
def whiteDisjointFromStackHeld (s : HeapState) : Bool :=
  let M := computeMarkSet s .full
  let W := fun o => isLiveGcB s o && !M o
  !(List.range s.gcObjs.length).any (fun o => isHeldByStackB s o && W o)

structure ScopeExitResult where
  state : HeapState
  faults : List ExitFault
  noPrematureWhiteSweep : Bool
  deriving DecidableEq, Repr

/-- 批量摘除计划中所有影子槽与栈复合的栈根（bulkUnrootThenDrop 错序专用）。 -/
def bulkUnrootPlan (s : HeapState) : ScopeExitPlan → HeapState
  | [] => s
  | .shadowVar sid :: rest =>
      let s1 := match s.shadowSlots[sid]? with
        | some sl => { s with shadowSlots := s.shadowSlots.set sid { sl with rooted := false } }
        | none => s
      bulkUnrootPlan s1 rest
  | .resHook _ _ :: rest => bulkUnrootPlan s rest
  | .compVar cid _ :: rest =>
      let s1 := match s.stackComps[cid]? with
        | some sc => { s with stackComps := s.stackComps.set cid { sc with rooted := false } }
        | none => s
      bulkUnrootPlan s1 rest

/-- 执行一次析构钩子（若 triggersSweep = true 则直接复用 doFallbackSweep，
    并检查 whiteDisjointFromStackHeld 与可选的 readTarget 存活读）。 -/
def runHookStep (s : HeapState) (triggersSweep : Bool) (readTarget : Option GcId) : ScopeExitResult :=
  let (s1, okSweep) :=
    if triggersSweep then (doFallbackSweep s, whiteDisjointFromStackHeld s)
    else (s, true)
  let faults := match readTarget with
    | none => []
    | some o => if isLiveGcB s1 o then [] else [.useAfterFree o]
  { state := s1, faults := faults, noPrematureWhiteSweep := okSweep }

/-- 执行单条复合字段析构。 -/
def runCompField (s : HeapState) (cid : CompId) : CompFieldExit → ScopeExitResult
  | .gcField o =>
      match s.stackComps[cid]? with
      | some sc =>
          if sc.alive then
            match removeFirst o sc.gcEdges with
            | some rest =>
                let s1 := { s with stackComps := s.stackComps.set cid { sc with gcEdges := rest } }
                if isLiveGcB s o then
                  { state := drainCascade (decRc s1 o), faults := [], noPrematureWhiteSweep := true }
                else
                  { state := s1, faults := [.doubleFree o], noPrematureWhiteSweep := true }
            | none => { state := s, faults := [], noPrematureWhiteSweep := true }
          else { state := s, faults := [], noPrematureWhiteSweep := true }
      | none => { state := s, faults := [], noPrematureWhiteSweep := true }
  | .hookField triggersSweep readTarget =>
      runHookStep s triggersSweep readTarget

def runCompFields (s : HeapState) (cid : CompId) : List CompFieldExit → ScopeExitResult
  | [] => { state := s, faults := [], noPrematureWhiteSweep := true }
  | f :: fs =>
      let r1 := runCompField s cid f
      let r2 := runCompFields r1.state cid fs
      { state := r2.state, faults := r1.faults ++ r2.faults,
        noPrematureWhiteSweep := r1.noPrematureWhiteSweep && r2.noPrematureWhiteSweep }

def unrootShadow (s : HeapState) (sid : SlotId) : HeapState :=
  match s.shadowSlots[sid]? with
  | some sl => { s with shadowSlots := s.shadowSlots.set sid { sl with rooted := false } }
  | none => s

def unrootComp (s : HeapState) (cid : CompId) : HeapState :=
  match s.stackComps[cid]? with
  | some sc => { s with stackComps := s.stackComps.set cid { sc with rooted := false } }
  | none => s

def finishCompIfEmpty (s : HeapState) (cid : CompId) : HeapState :=
  match s.stackComps[cid]? with
  | some sc =>
      if sc.alive && sc.gcEdges.isEmpty && !hasLiveChildBox s (.stackComp cid) && !hasLiveChildHandle s (.stackComp cid) then
        { s with stackComps := s.stackComps.set cid { sc with alive := false, gcEdges := [] } }
      else s
  | none => s

/-- 按指定 ExitOrder 执行单个局部变量的退出步骤。 -/
def runScopeVar (order : ExitOrder) (s : HeapState) : ScopeVarExit → ScopeExitResult
  | .shadowVar sid =>
      let s0 := match order with
        | .unrootBeforeDrop => unrootShadow s sid
        | _ => s
      let rDrop : ScopeExitResult :=
        match s0.shadowSlots[sid]? with
        | some sl =>
            match sl.target with
            | some o =>
                let s1 := { s0 with shadowSlots := s0.shadowSlots.set sid { sl with target := none } }
                if isLiveGcB s0 o then
                  { state := drainCascade (decRc s1 o), faults := [], noPrematureWhiteSweep := true }
                else
                  { state := s1, faults := [.doubleFree o], noPrematureWhiteSweep := true }
            | none => { state := s0, faults := [], noPrematureWhiteSweep := true }
        | none => { state := s0, faults := [], noPrematureWhiteSweep := true }
      let sFinal := match order with
        | .dropThenUnroot => unrootShadow rDrop.state sid
        | _ => rDrop.state
      { rDrop with state := sFinal }
  | .resHook triggersSweep readTarget =>
      runHookStep s triggersSweep readTarget
  | .compVar cid fields =>
      let s0 := match order with
        | .unrootBeforeDrop => unrootComp s cid
        | _ => s
      let rFields := runCompFields s0 cid fields
      let sFin := finishCompIfEmpty rFields.state cid
      let sFinal := match order with
        | .dropThenUnroot =>
            match sFin.stackComps[cid]? with
            | some sc => if !sc.alive then unrootComp sFin cid else sFin
            | none => sFin
        | _ => sFin
      { rFields with state := sFinal }

def runScopeVars (order : ExitOrder) (s : HeapState) : ScopeExitPlan → ScopeExitResult
  | [] => { state := s, faults := [], noPrematureWhiteSweep := true }
  | v :: vs =>
      let r1 := runScopeVar order s v
      let r2 := runScopeVars order r1.state vs
      { state := r2.state, faults := r1.faults ++ r2.faults,
        noPrematureWhiteSweep := r1.noPrematureWhiteSweep && r2.noPrematureWhiteSweep }

/-- 作用域退出执行器（单点开关 order 控制三种顺序）。 -/
def runScopeExit (order : ExitOrder) (s : HeapState) (plan : ScopeExitPlan) : ScopeExitResult :=
  match order with
  | .bulkUnrootThenDrop => runScopeVars .bulkUnrootThenDrop (bulkUnrootPlan s plan) plan
  | .dropThenUnroot => runScopeVars .dropThenUnroot s plan
  | .unrootBeforeDrop => runScopeVars .unrootBeforeDrop s plan

def compFieldsReadsSafe (cid : CompId) (sCur : HeapState) : List CompFieldExit → Prop
  | [] => True
  | .gcField o :: fs =>
      compFieldsReadsSafe cid (runCompField sCur cid (.gcField o)).state fs
  | .hookField tr rt :: fs =>
      (∀ o, rt = some o → isHeldByStackB sCur o = true) ∧
      compFieldsReadsSafe cid (runHookStep sCur tr rt).state fs

/-- 静态检查：计划中所有钩子若声明了 readTarget = some o，则在钩子触发点该对象仍被栈槽或活栈复合持有。 -/
def PlanReadsSafe (s : HeapState) : ScopeExitPlan → Prop
  | [] => True
  | .shadowVar sid :: rest =>
      let r1 := runScopeVar .dropThenUnroot s (.shadowVar sid)
      PlanReadsSafe r1.state rest
  | .resHook triggersSweep readTarget :: rest =>
      (∀ o, readTarget = some o → isHeldByStackB s o = true) ∧
      let r1 := runHookStep s triggersSweep readTarget
      PlanReadsSafe r1.state rest
  | .compVar cid fields :: rest =>
      compFieldsReadsSafe cid s fields ∧
      let r1 := runScopeVar .dropThenUnroot s (.compVar cid fields)
      PlanReadsSafe r1.state rest

private theorem isHeldByStackB_implies_live_and_directRoot {s : HeapState} {o : GcId}
    (hInv : HeapInv s) (hRoot : AllLiveRooted s) (hHeld : isHeldByStackB s o = true) :
    isLiveGc s o ∧ directRootB s .full o = true := by
  unfold isHeldByStackB at hHeld
  simp only [Bool.or_eq_true, List.any_eq_true, beq_iff_eq, Bool.and_eq_true] at hHeld
  rcases hHeld with ⟨sl, hsl, ht⟩ | ⟨sc, hsc, hal, hmem⟩
  · have hoLive : isLiveGc s o := hInv.edges.1 sl hsl o ht
    have hrt : sl.rooted = true := hRoot.1 sl hsl (by simp [ht])
    obtain ⟨sid, hlt, hget⟩ := List.getElem_of_mem hsl
    have hgetq : s.shadowSlots[sid]? = some sl := by rw [List.getElem?_eq_getElem hlt, hget]
    refine ⟨hoLive, ?_⟩
    unfold directRootB; simp only [Bool.and_eq_true, Bool.or_eq_true]
    refine ⟨hoLive, Or.inl (Or.inl ?_)⟩
    rw [List.any_eq_true]
    refine ⟨sid, List.mem_range.mpr hlt, ?_⟩
    simp [isShadowRootB, hgetq, hrt, ht, TraceCfg.full]
  · have hmem' : o ∈ sc.gcEdges := List.contains_iff_mem.mp hmem
    have hoLive : isLiveGc s o := hInv.edges.2.1 sc hsc hal o hmem'
    have hrt : sc.rooted = true := hRoot.2 sc hsc hal
    obtain ⟨cid, hlt, hget⟩ := List.getElem_of_mem hsc
    have hgetq : s.stackComps[cid]? = some sc := by rw [List.getElem?_eq_getElem hlt, hget]
    refine ⟨hoLive, ?_⟩
    unfold directRootB; simp only [Bool.and_eq_true, Bool.or_eq_true]
    refine ⟨hoLive, Or.inl (Or.inr ?_)⟩
    rw [List.any_eq_true]
    refine ⟨(cid, sc), mem_enumList_iff.mpr hgetq, ?_⟩
    simp only [Bool.and_eq_true, Bool.or_eq_true]
    exact ⟨by simp [isCompRootB, hgetq, hal, hrt, TraceCfg.full], Or.inl hmem⟩

private theorem whiteDisjointFromStackHeld_of_inv {s : HeapState}
    (hInv : HeapInv s) (hRoot : AllLiveRooted s) :
    whiteDisjointFromStackHeld s = true := by
  unfold whiteDisjointFromStackHeld
  simp only [Bool.not_eq_true', List.any_eq_false, Bool.and_eq_true, not_and]
  intro o _ hHeld
  have ⟨_, hDir⟩ := isHeldByStackB_implies_live_and_directRoot hInv hRoot hHeld
  have hM : computeMarkSet s .full o = true := computeMarkSet_complete s .full o (ReachableUnder.root hDir)
  simp [hM]

private theorem teardownSubtreeStep_keeps_stack {s s' : HeapState} {target : BoxOwner → Bool}
    (h : teardownSubtreeStep s target = some s') :
    s'.shadowSlots = s.shadowSlots ∧ s'.stackComps = s.stackComps := by
  unfold teardownSubtreeStep at h
  dsimp only at h
  split at h
  · simp only [Option.some.injEq] at h; subst h; exact ⟨rfl, rfl⟩
  · split at h
    · split at h
      · rename_i c rest _
        simp only [Option.some.injEq] at h; subst h
        unfold decRc; cases s.gcObjs[c]? <;> exact ⟨rfl, rfl⟩
      · simp only [Option.some.injEq] at h; subst h; exact ⟨rfl, rfl⟩
    · split at h
      · split at h
        · rename_i c rest _
          simp only [Option.some.injEq] at h; subst h
          unfold decRc; cases s.gcObjs[c]? <;> exact ⟨rfl, rfl⟩
        · simp only [Option.some.injEq] at h; subst h; exact ⟨rfl, rfl⟩
      · cases h

private theorem drainOneZeroStep_keeps_stack {s s' : HeapState}
    (h : drainOneZeroStep s = some s') :
    s'.shadowSlots = s.shadowSlots ∧ s'.stackComps = s.stackComps := by
  unfold drainOneZeroStep at h
  split at h
  · cases h
  · rename_i g obj _
    split at h
    · rename_i c rest _
      simp only [Option.some.injEq] at h; subst h
      unfold decRc; cases (s.gcObjs.set g { obj with gcEdges := rest })[c]? <;> exact ⟨rfl, rfl⟩
    · cases hsub : teardownSubtreeStep s (fun node => node == .gcObj g) with
      | some st'' =>
          rw [hsub] at h; simp only [Option.some.injEq] at h; subst h
          exact teardownSubtreeStep_keeps_stack hsub
      | none =>
          rw [hsub] at h; simp only [Option.some.injEq] at h; subst h; exact ⟨rfl, rfl⟩

private theorem drainCascadeFuel_keeps_stack :
    ∀ (k : Nat) (st : HeapState),
      (drainCascadeFuel k st).shadowSlots = st.shadowSlots ∧
      (drainCascadeFuel k st).stackComps = st.stackComps := by
  intro k; induction k with
  | zero => intro _; exact ⟨rfl, rfl⟩
  | succ k ih =>
      intro st; simp only [drainCascadeFuel]
      cases hst : drainOneZeroStep st with
      | none => exact ⟨rfl, rfl⟩
      | some st' =>
          have h1 := drainOneZeroStep_keeps_stack hst
          have h2 := ih st'
          exact ⟨h2.1.trans h1.1, h2.2.trans h1.2⟩

private theorem doFallbackSweep_keeps_stack_slots_and_comps (s : HeapState) :
    (doFallbackSweep s).shadowSlots = s.shadowSlots ∧ (doFallbackSweep s).stackComps = s.stackComps := by
  unfold doFallbackSweep
  let M := computeMarkSet s .full
  let W := fun o => isLiveGcB s o && !M o
  let s1 := detachWhiteEdges s M W
  have h1 : s1.shadowSlots = s.shadowSlots ∧ s1.stackComps = s.stackComps := ⟨rfl, rfl⟩
  have hteard : ∀ k st, (teardownWhiteHandlesFuel W k st).shadowSlots = st.shadowSlots ∧
                        (teardownWhiteHandlesFuel W k st).stackComps = st.stackComps := by
    intro k; induction k with
    | zero => intro _; exact ⟨rfl, rfl⟩
    | succ k ih =>
        intro st; simp only [teardownWhiteHandlesFuel]
        cases hst : teardownOneWhiteHandle st W with
        | none => exact ⟨rfl, rfl⟩
        | some st' =>
            have hsc := teardownSubtreeStep_keeps_stack hst
            have hih := ih st'
            exact ⟨hih.1.trans hsc.1, hih.2.trans hsc.2⟩
  have h2 := hteard (cascadeBudget s1) s1
  have h3 := drainCascadeFuel_keeps_stack (cascadeBudget (teardownWhiteHandlesFuel W (cascadeBudget s1) s1))
    (teardownWhiteHandlesFuel W (cascadeBudget s1) s1)
  exact ⟨h3.1.trans (h2.1.trans h1.1), h3.2.trans (h2.2.trans h1.2)⟩

private theorem runHookStep_sound {s : HeapState} {triggersSweep : Bool} {readTarget : Option GcId}
    (hInv : HeapInv s) (hRoot : AllLiveRooted s) (hDQ : DestroyQueueEmpty s)
    (hRead : ∀ o, readTarget = some o → isHeldByStackB s o = true) :
    let r := runHookStep s triggersSweep readTarget
    HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
    r.faults = [] ∧ r.noPrematureWhiteSweep = true := by
  unfold runHookStep
  cases triggersSweep with
  | false =>
      dsimp only
      refine ⟨hInv, hRoot, hDQ, ?_, rfl⟩
      cases hrt : readTarget with
      | none => rfl
      | some o =>
          have ⟨hoLive, _⟩ := isHeldByStackB_implies_live_and_directRoot hInv hRoot (hRead o hrt)
          have hoLiveB : isLiveGcB s o = true := hoLive
          simp [hoLiveB]
  | true =>
      dsimp only
      have ⟨hInv1, hDQ1, hRoot1⟩ := doFallbackSweep_preserves hInv hRoot
      have hDisj : whiteDisjointFromStackHeld s = true := whiteDisjointFromStackHeld_of_inv hInv hRoot
      refine ⟨hInv1, hRoot1, hDQ1, ?_, hDisj⟩
      cases hrt : readTarget with
      | none => rfl
      | some o =>
          have hHeld0 : isHeldByStackB s o = true := hRead o hrt
          have hsc := doFallbackSweep_keeps_stack_slots_and_comps s
          have hHeld1 : isHeldByStackB (doFallbackSweep s) o = true := by
            unfold isHeldByStackB at hHeld0 ⊢; rw [hsc.1, hsc.2]; exact hHeld0
          have ⟨hoLive1, _⟩ := isHeldByStackB_implies_live_and_directRoot hInv1 hRoot1 hHeld1
          have hoLiveB : isLiveGcB (doFallbackSweep s) o = true := hoLive1
          simp [hoLiveB]

private theorem runCompField_sound {s : HeapState} {cid : CompId} {f : CompFieldExit}
    (hInv : HeapInv s) (hRoot : AllLiveRooted s) (hDQ : DestroyQueueEmpty s)
    (hRead : match f with
      | .gcField _ => True
      | .hookField _ rt => ∀ o, rt = some o → isHeldByStackB s o = true) :
    let r := runCompField s cid f
    HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
    r.faults = [] ∧ r.noPrematureWhiteSweep = true := by
  cases f with
  | hookField tr rt => exact runHookStep_sound hInv hRoot hDQ hRead
  | gcField o =>
      dsimp only; unfold runCompField
      cases hget : s.stackComps[cid]? with
      | none => dsimp only; exact ⟨hInv, hRoot, hDQ, rfl, rfl⟩
      | some sc =>
          dsimp only
          cases hal : sc.alive with
          | false => simp only [Bool.false_eq_true, ↓reduceIte]; exact ⟨hInv, hRoot, hDQ, trivial, trivial⟩
          | true =>
              rcases sc with ⟨al, rt, eds⟩; simp only at hal; subst hal
              simp only [↓reduceIte]
              cases hrem : removeFirst o eds with
              | none => dsimp only; exact ⟨hInv, hRoot, hDQ, rfl, rfl⟩
              | some rest =>
                  dsimp only
                  have hmem : o ∈ eds := removeFirst_mem_target hrem
                  have hoLive : isLiveGc s o := hInv.edges.2.1 { alive := true, rooted := rt, gcEdges := eds } (List.mem_of_getElem? hget) rfl o hmem
                  have hoLiveB : isLiveGcB s o = true := hoLive
                  simp only [hoLiveB, ↓reduceIte]
                  have hStep : Step s (.scopeDropCompEdge cid o) (decRc { s with stackComps := s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } } o) :=
                    Step.scopeDropCompEdge hget rfl hrem
                  have hInv1 := step_preserves_heapInv hInv hStep
                  have hRoot1 : AllLiveRooted (decRc { s with stackComps := s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } } o) := by
                    have hsh : (decRc { s with stackComps := s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } } o).shadowSlots = s.shadowSlots := by
                      unfold decRc; cases s.gcObjs[o]? <;> rfl
                    have hsc : (decRc { s with stackComps := s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } } o).stackComps = s.stackComps.set cid { alive := true, rooted := rt, gcEdges := rest } := by
                      unfold decRc; cases s.gcObjs[o]? <;> rfl
                    refine ⟨by rw [hsh]; exact hRoot.1, ?_⟩
                    rw [hsc]
                    intro sc' hsc' hal'
                    rcases mem_of_set hsc' with rfl | hm
                    · exact hRoot.2 { alive := true, rooted := rt, gcEdges := eds } (List.mem_of_getElem? hget) rfl
                    · exact hRoot.2 sc' hm hal'
                  have ⟨hInv2, hDQ2, hRoot2⟩ := drainCascade_preserves hInv1
                  exact ⟨hInv2, hRoot2 hRoot1, hDQ2, trivial, trivial⟩

private theorem runCompFields_sound (cid : CompId) :
    ∀ (fields : List CompFieldExit) (s : HeapState),
      HeapInv s → AllLiveRooted s → DestroyQueueEmpty s →
      compFieldsReadsSafe cid s fields →
      let r := runCompFields s cid fields
      HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
      r.faults = [] ∧ r.noPrematureWhiteSweep = true := by
  intro fields; induction fields with
  | nil => intro s hInv hRoot hDQ _; exact ⟨hInv, hRoot, hDQ, rfl, rfl⟩
  | cons f fs ih =>
      intro s hInv hRoot hDQ hSafe
      cases f with
      | gcField o =>
          have r1 := runCompField_sound (cid := cid) (f := .gcField o) hInv hRoot hDQ trivial
          have r2 := ih (runCompField s cid (.gcField o)).state r1.1 r1.2.1 r1.2.2.1 hSafe
          dsimp only; unfold runCompFields
          dsimp only
          rw [r1.2.2.2.1, r1.2.2.2.2]
          simpa using r2
      | hookField tr rt =>
          have r1 := runCompField_sound (cid := cid) (f := .hookField tr rt) hInv hRoot hDQ hSafe.1
          have r2 := ih (runHookStep s tr rt).state r1.1 r1.2.1 r1.2.2.1 hSafe.2
          dsimp only; unfold runCompFields
          dsimp only
          have hrf : (runCompField s cid (.hookField tr rt)) = runHookStep s tr rt := rfl
          rw [hrf] at r1 ⊢
          rw [r1.2.2.2.1, r1.2.2.2.2]
          simpa using r2

private theorem runScopeVars_sound :
    ∀ (plan : ScopeExitPlan) (s : HeapState),
      HeapInv s → AllLiveRooted s → DestroyQueueEmpty s → PlanReadsSafe s plan →
      let r := runScopeVars .dropThenUnroot s plan
      HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
      r.faults = [] ∧ r.noPrematureWhiteSweep = true := by
  intro plan; induction plan with
  | nil => intro s hInv hRoot hDQ _; exact ⟨hInv, hRoot, hDQ, rfl, rfl⟩
  | cons v vs ih =>
      intro s hInv hRoot hDQ hSafe
      cases v with
      | shadowVar sid =>
          have hStepVar :
              let r1 := runScopeVar .dropThenUnroot s (.shadowVar sid)
              HeapInv r1.state ∧ AllLiveRooted r1.state ∧ DestroyQueueEmpty r1.state ∧
              r1.faults = [] ∧ r1.noPrematureWhiteSweep = true := by
            dsimp only; unfold runScopeVar
            dsimp only
            cases hget : s.shadowSlots[sid]? with
            | none =>
                dsimp only
                have hunr : unrootShadow s sid = s := by simp [unrootShadow, hget]
                simp only [hunr]; exact ⟨hInv, hRoot, hDQ, trivial, trivial⟩
            | some sl =>
                dsimp only
                cases ht : sl.target with
                | none =>
                    dsimp only
                    have hStepU : Step s (.scopeUnrootShadow sid) (unrootShadow s sid) := by
                      simp only [unrootShadow, hget]; exact Step.scopeUnrootShadow hget
                    have hInvU := step_preserves_heapInv hInv hStepU
                    have hRootU : AllLiveRooted (unrootShadow s sid) := by
                      simp only [unrootShadow, hget]
                      refine ⟨?_, hRoot.2⟩
                      intro sl' hsl' hne
                      rcases mem_of_set hsl' with rfl | hm
                      · simp only at hne; exact absurd ht hne
                      · exact hRoot.1 sl' hm hne
                    have hDQU : DestroyQueueEmpty (unrootShadow s sid) := by
                      intro o ho; simp only [unrootShadow, hget] at ho ⊢; exact hDQ o ho
                    exact ⟨hInvU, hRootU, hDQU, rfl, rfl⟩
                | some o =>
                    dsimp only
                    have hoLive : isLiveGc s o := hInv.edges.1 sl (List.mem_of_getElem? hget) o ht
                    have hoLiveB : isLiveGcB s o = true := hoLive
                    simp only [hoLiveB, ↓reduceIte]
                    let s1 : HeapState := decRc { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } } o
                    have hStepD : Step s (.scopeDropShadow sid) s1 := Step.scopeDropShadow hget ht
                    have hInv1 := step_preserves_heapInv hInv hStepD
                    have hRoot1 : AllLiveRooted s1 := by
                      have hsh : s1.shadowSlots = s.shadowSlots.set sid { sl with target := none } := by
                        dsimp only [s1]; unfold decRc; cases s.gcObjs[o]? <;> rfl
                      have hsc : s1.stackComps = s.stackComps := by
                        dsimp only [s1]; unfold decRc; cases s.gcObjs[o]? <;> rfl
                      refine ⟨?_, by rw [hsc]; exact hRoot.2⟩
                      rw [hsh]; intro sl' hsl' hne
                      rcases mem_of_set hsl' with rfl | hm
                      · exact absurd rfl hne
                      · exact hRoot.1 sl' hm hne
                    have ⟨hInv2, hDQ2, hRoot2⟩ := drainCascade_preserves hInv1
                    have hRoot2' : AllLiveRooted (drainCascade s1) := hRoot2 hRoot1
                    have hlt : sid < s.shadowSlots.length := (List.getElem?_eq_some_iff.mp hget).1
                    have hsh2 : (drainCascade s1).shadowSlots = s.shadowSlots.set sid { sl with target := none } := by
                      have hs1_sh : s1.shadowSlots = s.shadowSlots.set sid { sl with target := none } := by
                        dsimp only [s1]; unfold decRc; cases s.gcObjs[o]? <;> rfl
                      exact (drainCascadeFuel_keeps_stack (cascadeBudget s1) s1).1.trans hs1_sh
                    have hget2 : (drainCascade s1).shadowSlots[sid]? = some { sl with target := none } := by
                      rw [hsh2, getElem?_set_eq hlt]
                    have hStepU : Step (drainCascade s1) (.scopeUnrootShadow sid) (unrootShadow (drainCascade s1) sid) := by
                      simp only [unrootShadow, hget2]; exact Step.scopeUnrootShadow hget2
                    have hInvU := step_preserves_heapInv hInv2 hStepU
                    have hRootU : AllLiveRooted (unrootShadow (drainCascade s1) sid) := by
                      simp only [unrootShadow, hget2]
                      refine ⟨?_, hRoot2'.2⟩
                      intro sl' hsl' hne
                      rcases mem_of_set hsl' with rfl | hm
                      · exact absurd rfl hne
                      · exact hRoot2'.1 sl' hm hne
                    have hDQU : DestroyQueueEmpty (unrootShadow (drainCascade s1) sid) := by
                      intro x hx; simp only [unrootShadow, hget2] at hx ⊢; exact hDQ2 x hx
                    exact ⟨hInvU, hRootU, hDQU, trivial, trivial⟩
          have r2 := ih (runScopeVar .dropThenUnroot s (.shadowVar sid)).state
            hStepVar.1 hStepVar.2.1 hStepVar.2.2.1 hSafe
          dsimp only; unfold runScopeVars; dsimp only
          rw [hStepVar.2.2.2.1, hStepVar.2.2.2.2]
          simpa using r2
      | resHook tr rt =>
          have h1 := runHookStep_sound (triggersSweep := tr) hInv hRoot hDQ hSafe.1
          have r2 := ih (runHookStep s tr rt).state h1.1 h1.2.1 h1.2.2.1 hSafe.2
          dsimp only; unfold runScopeVars; dsimp only
          have hrv : runScopeVar .dropThenUnroot s (.resHook tr rt) = runHookStep s tr rt := rfl
          rw [hrv, h1.2.2.2.1, h1.2.2.2.2]
          simpa using r2
      | compVar cid fields =>
          have rF := runCompFields_sound cid fields s hInv hRoot hDQ hSafe.1
          let sF := (runCompFields s cid fields).state
          let sFin := finishCompIfEmpty sF cid
          have hFin : HeapInv sFin ∧ AllLiveRooted sFin ∧ DestroyQueueEmpty sFin := by
            dsimp only [sFin]; unfold finishCompIfEmpty
            cases hget : sF.stackComps[cid]? with
            | none => dsimp only; exact ⟨rF.1, rF.2.1, rF.2.2.1⟩
            | some sc =>
                dsimp only
                by_cases hcond : (sc.alive && sc.gcEdges.isEmpty && !hasLiveChildBox sF (.stackComp cid) && !hasLiveChildHandle sF (.stackComp cid)) = true
                · simp only [hcond, ↓reduceIte]
                  simp only [Bool.and_eq_true, Bool.not_eq_true', List.isEmpty_iff] at hcond
                  obtain ⟨⟨⟨hal, hempty⟩, hnocb⟩, hnoch⟩ := hcond
                  have hStepF : Step sF (.scopeFinishComp cid) { sF with stackComps := sF.stackComps.set cid { sc with alive := false, gcEdges := [] } } :=
                    Step.scopeFinishComp hget hal hempty hnocb hnoch
                  have hInvF := step_preserves_heapInv rF.1 hStepF
                  have hRootF : AllLiveRooted { sF with stackComps := sF.stackComps.set cid { sc with alive := false, gcEdges := [] } } := by
                    refine ⟨rF.2.1.1, ?_⟩
                    intro sc' hsc' hal'
                    rcases mem_of_set hsc' with rfl | hm
                    · cases hal'
                    · exact rF.2.1.2 sc' hm hal'
                  exact ⟨hInvF, hRootF, rF.2.2.1⟩
                · simp only [hcond]; exact ⟨rF.1, rF.2.1, rF.2.2.1⟩
          let sFinal := match sFin.stackComps[cid]? with
            | some sc => if !sc.alive then unrootComp sFin cid else sFin
            | none => sFin
          have hUnr : HeapInv sFinal ∧ AllLiveRooted sFinal ∧ DestroyQueueEmpty sFinal := by
            dsimp only [sFinal]
            cases hget : sFin.stackComps[cid]? with
            | none => dsimp only; exact hFin
            | some sc =>
                dsimp only
                cases hal : sc.alive with
                | true => simp only [Bool.not_true, Bool.false_eq_true, ↓reduceIte]; exact hFin
                | false =>
                    simp only [Bool.not_false, ↓reduceIte]
                    have hStepU : Step sFin (.scopeUnrootComp cid) (unrootComp sFin cid) := by
                      simp only [unrootComp, hget]; exact Step.scopeUnrootComp hget
                    have hInvU := step_preserves_heapInv hFin.1 hStepU
                    have hRootU : AllLiveRooted (unrootComp sFin cid) := by
                      simp only [unrootComp, hget]
                      refine ⟨hFin.2.1.1, ?_⟩
                      intro sc' hsc' hal'
                      rcases mem_of_set hsc' with rfl | hm
                      · simp only at hal'; rw [hal] at hal'; cases hal'
                      · exact hFin.2.1.2 sc' hm hal'
                    have hDQU : DestroyQueueEmpty (unrootComp sFin cid) := by
                      intro x hx; simp only [unrootComp, hget] at hx ⊢; exact hFin.2.2 x hx
                    exact ⟨hInvU, hRootU, hDQU⟩
          have hStEq : (runScopeVar .dropThenUnroot s (.compVar cid fields)).state = sFinal := rfl
          have hSafe2 : PlanReadsSafe sFinal vs := hStEq ▸ hSafe.2
          have r2 := ih sFinal hUnr.1 hUnr.2.1 hUnr.2.2 hSafe2
          dsimp only; unfold runScopeVars; dsimp only
          change HeapInv (runScopeVars .dropThenUnroot sFinal vs).state ∧
                 AllLiveRooted (runScopeVars .dropThenUnroot sFinal vs).state ∧
                 DestroyQueueEmpty (runScopeVars .dropThenUnroot sFinal vs).state ∧
                 (runCompFields s cid fields).faults ++ (runScopeVars .dropThenUnroot sFinal vs).faults = [] ∧
                 ((runCompFields s cid fields).noPrematureWhiteSweep && (runScopeVars .dropThenUnroot sFinal vs).noPrematureWhiteSweep) = true
          rw [rF.2.2.2.1, rF.2.2.2.2]
          simpa using r2

/-- 定理 ③ 正向（充分性）：严格遵循“先析构后摘根”（dropThenUnroot）时，
    对任意规模与任意钩子数量的作用域退出计划：
    - 每个析构钩子触发点均满足 HeapInv ∧ AllLiveRooted ∧ DestroyQueueEmpty（由归纳证明，非假设）；
    - 退出全程零 doubleFree、零 useAfterFree；
    - 每次清扫均满足 NoPrematureWhiteSweep（不提前漂白任何未析构变量/字段所持有对象）；
    - 退出终态保持 HeapInv ∧ AllLiveRooted ∧ DestroyQueueEmpty。 -/
theorem unroot_after_drop_sound {s : HeapState} (hReach : ReachableState s)
    (hRoot : AllLiveRooted s) (hDQ : DestroyQueueEmpty s)
    (plan : ScopeExitPlan) (hSafe : PlanReadsSafe s plan) :
    let r := runScopeExit .dropThenUnroot s plan
    HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
    r.faults = [] ∧ r.noPrematureWhiteSweep = true :=
  runScopeVars_sound plan s (reachableState_heapInv hReach) hRoot hDQ hSafe

/-- 见证 1（批量先摘根反例）的初始可达堆状态：
    shadowSlot 0 (rooted := true) 持有存活 GcObj 0 (rcField := 1, gcEdges := [])。 -/
def scopeBulkWitnessState : HeapState :=
  { gcObjs := [{ dead := false, rcField := 1, gcEdges := [] }]
  , boxes := []
  , handles := []
  , shadowSlots := [{ target := some 0, rooted := true }]
  , stackComps := [] }

theorem scopeBulkWitness_reachable : ReachableState scopeBulkWitnessState := by
  have s1 : ReachableState { HeapState.empty with shadowSlots := [{ target := none, rooted := true }] } :=
    ReachableState.step ReachableState.init Step.allocShadowSlot
  have hadd : addEdgeToLoc
      { gcObjs := [{ dead := false, rcField := 1, gcEdges := [] }]
      , boxes := []
      , handles := []
      , shadowSlots := [{ target := none, rooted := true }]
      , stackComps := [] } (.shadow 0) 0 = some scopeBulkWitnessState := rfl
  exact ReachableState.step s1 (Step.allocGc hadd)

/-- 定理 ③ 必要方向（反例 1：批量先摘根）：
    在合法可达安全点 scopeBulkWitnessState 上，若块头先批量摘除全部栈根再逆序析构
    [resHook (triggersSweep := true) (readTarget := some 0), shadowVar 0]，
    则钩子清扫会提前漂白仍在作用域内的对象 0（noPrematureWhiteSweep = false），
    触发 useAfterFree 0 与后续析构 shadowVar 0 时的 doubleFree 0。 -/
theorem unroot_after_drop_necessary_bulk :
    ∃ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s ∧ AllLiveRooted s ∧ DestroyQueueEmpty s ∧
      let rBad := runScopeExit .bulkUnrootThenDrop s plan
      let rGood := runScopeExit .dropThenUnroot s plan
      ExitFault.doubleFree 0 ∈ rBad.faults ∧
      ExitFault.useAfterFree 0 ∈ rBad.faults ∧
      rBad.noPrematureWhiteSweep = false ∧
      rGood.faults = [] ∧ rGood.noPrematureWhiteSweep = true := by
  refine ⟨scopeBulkWitnessState, [.resHook true (some 0), .shadowVar 0],
          scopeBulkWitness_reachable, ?_, ?_, ?_⟩
  · constructor <;> simp [scopeBulkWitnessState]
  · intro o ho; simp [isLiveGc, isLiveGcB, scopeBulkWitnessState] at ho
    cases o with
    | zero => simp [rcFieldOf, scopeBulkWitnessState]
    | succ _ => simp at ho
  · dsimp only
    have hf : (runScopeExit .bulkUnrootThenDrop scopeBulkWitnessState [.resHook true (some 0), .shadowVar 0]).faults =
        [ExitFault.useAfterFree 0, ExitFault.doubleFree 0] := rfl
    exact ⟨by rw [hf]; simp, by rw [hf]; simp, rfl, rfl, rfl⟩

/-- 见证 2（单复合局部变量先摘根反例）的初始可达堆状态：
    单个栈复合局部变量 c = {g: gc T, f: Res}（stackComp 0, alive := true, rooted := true）
    持有存活 GcObj 0 (rcField := 1)。 -/
def scopeSingleCompWitnessState : HeapState :=
  { gcObjs := [{ dead := false, rcField := 1, gcEdges := [] }]
  , boxes := []
  , handles := []
  , shadowSlots := []
  , stackComps := [{ alive := true, rooted := true, gcEdges := [0] }] }

theorem scopeSingleCompWitness_reachable : ReachableState scopeSingleCompWitnessState := by
  have s1 : ReachableState { HeapState.empty with stackComps := [{ alive := true, rooted := true, gcEdges := [] }] } :=
    ReachableState.step ReachableState.init Step.allocStackComp
  have hadd : addEdgeToLoc
      { gcObjs := [{ dead := false, rcField := 1, gcEdges := [] }]
      , boxes := []
      , handles := []
      , shadowSlots := []
      , stackComps := [{ alive := true, rooted := true, gcEdges := [] }] } (.stackComp 0) 0 =
      some scopeSingleCompWitnessState := rfl
  exact ReachableState.step s1 (Step.allocGc hadd)

/-- 定理 ③ 必要方向（反例 2：单变量先摘根后析构）：
    单个栈上复合局部变量 c = {g: gc T, f: Res} 按 core/02 §3.2 声明逆序先析构 f（触发后备清扫）
    后析构 g（释放 gcEdges 中对象 0）。若进入 c 析构前先摘根（unrootBeforeDrop），
    f 的钩子清扫会提前漂白并释放尚未析构的同对象字段 g 所持 GcObj 0，
    导致 noPrematureWhiteSweep = false、useAfterFree 0 与 g 析构时的 doubleFree 0。 -/
theorem unroot_after_drop_necessary_single :
    ∃ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s ∧ AllLiveRooted s ∧ DestroyQueueEmpty s ∧
      let rBad := runScopeExit .unrootBeforeDrop s plan
      let rGood := runScopeExit .dropThenUnroot s plan
      ExitFault.doubleFree 0 ∈ rBad.faults ∧
      ExitFault.useAfterFree 0 ∈ rBad.faults ∧
      rBad.noPrematureWhiteSweep = false ∧
      rGood.faults = [] ∧ rGood.noPrematureWhiteSweep = true := by
  refine ⟨scopeSingleCompWitnessState, [.compVar 0 [.hookField true (some 0), .gcField 0]],
          scopeSingleCompWitness_reachable, ?_, ?_, ?_⟩
  · constructor <;> simp [scopeSingleCompWitnessState]
  · intro o ho; simp [isLiveGc, isLiveGcB, scopeSingleCompWitnessState] at ho
    cases o with
    | zero => simp [rcFieldOf, scopeSingleCompWitnessState]
    | succ _ => simp at ho
  · dsimp only
    have hf : (runScopeExit .unrootBeforeDrop scopeSingleCompWitnessState [.compVar 0 [.hookField true (some 0), .gcField 0]]).faults =
        [ExitFault.useAfterFree 0, ExitFault.doubleFree 0] := rfl
    exact ⟨by rw [hf]; simp, by rw [hf]; simp, rfl, rfl, rfl⟩

/-- 定理 ③ 总定理（先析构后摘根的充分性与必要性合一）：
    1. 充分性：dropThenUnroot 对任意可达安全点与良构作用域退出计划零故障、不提前漂白且保持全套堆不变式；
    2. 必要性（批量反例）：bulkUnrootThenDrop 存在可达见证触发提前漂白、useAfterFree 与 doubleFree；
    3. 必要性（单复合变量反例）：unrootBeforeDrop 对单复合局部变量 {g: gc T, f: Res} 存在可达见证触发提前漂白、useAfterFree 与 doubleFree。 -/
theorem unroot_after_drop_necessary_and_sound :
    (∀ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s → AllLiveRooted s → DestroyQueueEmpty s → PlanReadsSafe s plan →
      let r := runScopeExit .dropThenUnroot s plan
      HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
      r.faults = [] ∧ r.noPrematureWhiteSweep = true) ∧
    (∃ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s ∧ AllLiveRooted s ∧ DestroyQueueEmpty s ∧
      let rBad := runScopeExit .bulkUnrootThenDrop s plan
      let rGood := runScopeExit .dropThenUnroot s plan
      ExitFault.doubleFree 0 ∈ rBad.faults ∧
      ExitFault.useAfterFree 0 ∈ rBad.faults ∧
      rBad.noPrematureWhiteSweep = false ∧
      rGood.faults = [] ∧ rGood.noPrematureWhiteSweep = true) ∧
    (∃ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s ∧ AllLiveRooted s ∧ DestroyQueueEmpty s ∧
      let rBad := runScopeExit .unrootBeforeDrop s plan
      let rGood := runScopeExit .dropThenUnroot s plan
      ExitFault.doubleFree 0 ∈ rBad.faults ∧
      ExitFault.useAfterFree 0 ∈ rBad.faults ∧
      rBad.noPrematureWhiteSweep = false ∧
      rGood.faults = [] ∧ rGood.noPrematureWhiteSweep = true) :=
  ⟨fun _ plan hReach hRoot hDQ hSafe => unroot_after_drop_sound hReach hRoot hDQ plan hSafe,
   unroot_after_drop_necessary_bulk,
   unroot_after_drop_necessary_single⟩

-- ============================================================================
-- 10. 其余 4 条反例定理（均带 ReachableState 见证）、20 条审计测试向量（GCA-01..GCA-20）、
--     可执行探针（gcCycleProbes / gcCycleProbes_ok）与确定性 JSON 导出
-- ============================================================================

/-- 见证 3（遗漏 Deferred 句柄槽反例）：
    Handle 0 为 Deferred（guardCount = 1, owner = none），持有存活 GcObj 0（rcField = 1）。 -/
def deferredHandleWitnessState : HeapState :=
  { gcObjs := [{ dead := false, rcField := 1, gcEdges := [] }]
  , boxes := []
  , handles := [{ state := .deferred, owner := none, guardCount := 1, gcEdges := [0] }]
  , shadowSlots := []
  , stackComps := [{ alive := false, rooted := false, gcEdges := [] }] }

theorem deferredHandleWitness_reachable : ReachableState deferredHandleWitnessState := by
  let s1 : HeapState := HeapState.mk [] [] [] [] [{ alive := true, rooted := true, gcEdges := [] }]
  let s2 : HeapState := HeapState.mk [] [] [{ state := .live, owner := some (.stackComp 0), guardCount := 0, gcEdges := [] }] [] [{ alive := true, rooted := true, gcEdges := [] }]
  let s3 : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [{ state := .live, owner := some (.stackComp 0), guardCount := 0, gcEdges := [0] }] [] [{ alive := true, rooted := true, gcEdges := [] }]
  have r1 : ReachableState s1 := ReachableState.step ReachableState.init Step.allocStackComp
  have r2 : ReachableState s2 := ReachableState.step r1 (Step.allocHandle (owner := .stackComp 0) rfl)
  have hadd : addEdgeToLoc
      (HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [{ state := .live, owner := some (.stackComp 0), guardCount := 0, gcEdges := [] }] [] [{ alive := true, rooted := true, gcEdges := [] }])
      (.handle 0) 0 = some s3 := rfl
  let s4 : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [{ state := .live, owner := some (.stackComp 0), guardCount := 1, gcEdges := [0] }] [] [{ alive := true, rooted := true, gcEdges := [] }]
  let s5 : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [{ state := .deferred, owner := none, guardCount := 1, gcEdges := [0] }] [] [{ alive := true, rooted := true, gcEdges := [] }]
  let s6 : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [{ state := .deferred, owner := none, guardCount := 1, gcEdges := [0] }] [] [{ alive := false, rooted := true, gcEdges := [] }]
  have r3 : ReachableState s3 := ReachableState.step r2 (Step.allocGc hadd)
  have r4 : ReachableState s4 := ReachableState.step r3
    (Step.acquireGuard (s := s3) (h := 0) (hs := { state := .live, owner := some (.stackComp 0), guardCount := 0, gcEdges := [0] }) rfl rfl)
  have r5 : ReachableState s5 := ReachableState.step r4
    (Step.dropHandlePrimaryToDeferred (s := s4) (h := 0) (hs := { state := .live, owner := some (.stackComp 0), guardCount := 1, gcEdges := [0] }) rfl rfl (Nat.zero_lt_one))
  have r6 : ReachableState s6 := ReachableState.step r5
    (Step.scopeFinishComp (s := s5) (cid := 0) (sc := { alive := true, rooted := true, gcEdges := [] }) rfl rfl rfl rfl rfl)
  exact ReachableState.step r6
    (Step.scopeUnrootComp (s := s6) (cid := 0) (sc := { alive := false, rooted := true, gcEdges := [] }) rfl)

/-- 反例定理 3（遗漏 Deferred 句柄槽必导致严格失衡）：
    将单点开关 traceDeferredHandles 置 false 后，对象 0 落入 U' 且 internalInDeg(U', 0) = 0 < 1 = rc(0)。 -/
theorem counterexample_omit_deferred_handle_imbalance :
    ∃ (s : HeapState),
      ReachableState s ∧ AllLiveRooted s ∧
      let cfg : TraceCfg := { TraceCfg.full with traceDeferredHandles := false }
      let M' := computeMarkSet s cfg
      isUnmarkedLiveB s M' 0 = true ∧
      internalInDeg s (isUnmarkedLiveB s M') 0 < rcFieldOf s 0 ∧
      computeMarkSet s .full 0 = true := by
  refine ⟨deferredHandleWitnessState, deferredHandleWitness_reachable, ?_, ?_⟩
  · constructor <;> simp [deferredHandleWitnessState]
  · dsimp only; exact ⟨rfl, by decide, rfl⟩

/-- 见证 4（遗漏穿透独占盒反例）：
    stackComp 0 拥有活盒 Box 0，Box 0 持有存活 GcObj 0（rcField = 1）。 -/
def boxPenetrationWitnessState : HeapState :=
  { gcObjs := [{ dead := false, rcField := 1, gcEdges := [] }]
  , boxes := [{ alive := true, owner := .stackComp 0, gcEdges := [0] }]
  , handles := []
  , shadowSlots := []
  , stackComps := [{ alive := true, rooted := true, gcEdges := [] }] }

theorem boxPenetrationWitness_reachable : ReachableState boxPenetrationWitnessState := by
  let s1 : HeapState := HeapState.mk [] [] [] [] [{ alive := true, rooted := true, gcEdges := [] }]
  let s2 : HeapState := HeapState.mk [] [{ alive := true, owner := .stackComp 0, gcEdges := [] }] [] [] [{ alive := true, rooted := true, gcEdges := [] }]
  have r1 : ReachableState s1 := ReachableState.step ReachableState.init Step.allocStackComp
  have r2 : ReachableState s2 := ReachableState.step r1 (Step.allocBox (owner := .stackComp 0) rfl)
  have hadd : addEdgeToLoc
      (HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [{ alive := true, owner := .stackComp 0, gcEdges := [] }] [] [] [{ alive := true, rooted := true, gcEdges := [] }])
      (.box 0) 0 = some boxPenetrationWitnessState := rfl
  exact ReachableState.step r2 (Step.allocGc hadd)

/-- 反例定理 4（遗漏穿透独占盒必导致严格失衡）：
    将单点开关 penetrateBoxes 置 false 后，对象 0 落入 U' 且 internalInDeg(U', 0) = 0 < 1 = rc(0)。 -/
theorem counterexample_omit_box_penetration_imbalance :
    ∃ (s : HeapState),
      ReachableState s ∧ AllLiveRooted s ∧
      let cfg : TraceCfg := { TraceCfg.full with penetrateBoxes := false }
      let M' := computeMarkSet s cfg
      isUnmarkedLiveB s M' 0 = true ∧
      internalInDeg s (isUnmarkedLiveB s M') 0 < rcFieldOf s 0 ∧
      computeMarkSet s .full 0 = true := by
  refine ⟨boxPenetrationWitnessState, boxPenetrationWitness_reachable, ?_, ?_⟩
  · constructor <;> simp [boxPenetrationWitnessState]
  · dsimp only; exact ⟨rfl, by decide, rfl⟩

/-- 反例定理 5（遗漏栈影子根必导致严格失衡）：
    在可达堆 scopeBulkWitnessState 上将 omitShadow := some 0，
    对象 0 落入 U' 且 internalInDeg(U', 0) = 0 < 1 = rc(0)。 -/
theorem counterexample_omit_root_imbalance :
    ∃ (s : HeapState),
      ReachableState s ∧ AllLiveRooted s ∧
      let cfg : TraceCfg := { TraceCfg.full with omitShadow := some 0 }
      let M' := computeMarkSet s cfg
      isUnmarkedLiveB s M' 0 = true ∧
      internalInDeg s (isUnmarkedLiveB s M') 0 < rcFieldOf s 0 ∧
      computeMarkSet s .full 0 = true := by
  refine ⟨scopeBulkWitnessState, scopeBulkWitness_reachable, ?_, ?_⟩
  · constructor <;> simp [scopeBulkWitnessState]
  · dsimp only; exact ⟨rfl, by decide, rfl⟩

/-- 见证 6（纯不可达 2 节点 GC 环）：
    GcObj 0 ↔ GcObj 1，各自 rcField = 1，无任何外部栈/句柄根。 -/
def unreachableTwoCycleState : HeapState :=
  { gcObjs := [{ dead := false, rcField := 1, gcEdges := [1] },
               { dead := false, rcField := 1, gcEdges := [0] }]
  , boxes := []
  , handles := []
  , shadowSlots := [{ target := none, rooted := true }]
  , stackComps := [] }

theorem unreachableTwoCycle_reachable : ReachableState unreachableTwoCycleState := by
  let s1 : HeapState := HeapState.mk [] [] [] [{ target := none, rooted := true }] []
  let s2 : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [] [{ target := some 0, rooted := true }] []
  let s3 : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [1] }, { dead := false, rcField := 1, gcEdges := [] }] [] [] [{ target := some 0, rooted := true }] []
  let s4a : HeapState := HeapState.mk [{ dead := false, rcField := 1, gcEdges := [1] }, { dead := false, rcField := 1, gcEdges := [0] }] [] [] [{ target := some 0, rooted := true }] []
  have r1 : ReachableState s1 := ReachableState.step ReachableState.init Step.allocShadowSlot
  have h1 : addEdgeToLoc (HeapState.mk [{ dead := false, rcField := 1, gcEdges := [] }] [] [] [{ target := none, rooted := true }] []) (.shadow 0) 0 = some s2 := rfl
  have r2 : ReachableState s2 := ReachableState.step r1 (Step.allocGc h1)
  have h2 : addEdgeToLoc (HeapState.mk (s2.gcObjs ++ [{ dead := false, rcField := 1, gcEdges := [] }]) [] [] [{ target := some 0, rooted := true }] []) (.gcObj 0) 1 = some s3 := rfl
  have r3 : ReachableState s3 := ReachableState.step r2 (Step.allocGc h2)
  let s4 : HeapState := HeapState.mk [{ dead := false, rcField := 2, gcEdges := [1] }, { dead := false, rcField := 1, gcEdges := [0] }] [] [] [{ target := some 0, rooted := true }] []
  have h3 : addEdgeToLoc s3 (.gcObj 1) 0 = some s4a := rfl
  have r4 : ReachableState s4 := ReachableState.step r3 (Step.copyEdge (s := s3) (o := 0) (loc := .gcObj 1) (s1 := s4a) rfl h3)
  exact ReachableState.step r4 (Step.scopeDropShadow (s := s4) (sid := 0) (sl := { target := some 0, rooted := true }) (o := 0) rfl rfl)

/-- 反例定理 6（过标记破坏审计充要性）：
    在纯不可达双节点环 unreachableTwoCycleState 上，若过标记 M' = {0}（破坏 M' ⊆ Reachable(s)），
    则 U' = {1} 全不可达，但审计方程在对象 1 上失败（internalInDeg(U', 1) = 0 < 1 = rc(1)），
    证明定理 ② 的声音前提 M' ⊆ Reachable(s) 不可或缺。 -/
theorem counterexample_overmark_breaks_audit_iff :
    ∃ (s : HeapState) (M' : GcId → Bool),
      ReachableState s ∧ AllLiveRooted s ∧
      (∀ o, isUnmarkedLiveB s M' o = true → ¬ Reachable s o) ∧
      isUnmarkedLiveB s M' 1 = true ∧
      internalInDeg s (isUnmarkedLiveB s M') 1 < rcFieldOf s 1 := by
  refine ⟨unreachableTwoCycleState, fun o => o == 0, unreachableTwoCycle_reachable, ?_, ?_, rfl, by decide⟩
  · constructor <;> simp [unreachableTwoCycleState]
  · intro o ho hr
    have hcomp := computeMarkSet_complete unreachableTwoCycleState .full o hr
    have hnone : ∀ x, computeMarkSet unreachableTwoCycleState .full x = false := by
      intro x
      have hx_lt : x < 2 ∨ 2 ≤ x := Nat.lt_or_ge x 2
      rcases hx_lt with hlt | hge
      · match x with
        | 0 => rfl
        | 1 => rfl
      · cases h : computeMarkSet unreachableTwoCycleState .full x with
        | false => rfl
        | true =>
            have hlive : isLiveGcB unreachableTwoCycleState x = true := by
              have hr' := computeMarkSet_sub_reachable unreachableTwoCycleState .full x h
              cases hr' with
              | root hd => unfold directRootB at hd; exact (Bool.and_eq_true _ _).mp hd |>.1
              | step _ he => unfold gcStepEdgeB at he; exact (Bool.and_eq_true _ _).mp ((Bool.and_eq_true _ _).mp he).1 |>.2
            unfold isLiveGcB unreachableTwoCycleState at hlive
            rw [List.getElem?_eq_none hge] at hlive; cases hlive
    rw [hnone o] at hcomp; cases hcomp

-- ----------------------------------------------------------------------------
-- 10.1 24 条审计测试向量（GCA-01 .. GCA-24）、步进构造器、纯判定函数与确定性 JSON 导出
-- ----------------------------------------------------------------------------

/-- 审计判定标签纯函数（与文件头第 6 条、formal/README.md、JSON verdictRules 完全一致）。 -/
def classifyVerdict (allBalanced unreachableClean uEmpty allMarkedReachable : Bool) : String :=
  if !allBalanced then "AUDIT_IMBALANCE_DETECTED"
  else if !allMarkedReachable then "OVERMARK_MASKED_CYCLE"
  else if !unreachableClean then "AUDIT_IMBALANCE_DETECTED"
  else if uEmpty then "ALL_REACHABLE"
  else "UNREACHABLE_CYCLE_CLEAN"

/-- 审计器变体（单一真值：同时驱动 evalMarkFn 与 JSON auditorVariant 导出）。 -/
inductive AuditorVariant where
  | full
  | omitShadowRoot (sid : SlotId)
  | omitCompositeRoot (cid : CompId)
  | omitDeferredHandles
  | omitAllHandles
  | omitBoxPenetration
  | overmark (extraMarked : List GcId)
  deriving DecidableEq, Repr

/-- 向量堆状态步进构造指令（全部一一对应 Step 构造器，严禁手填 rcField 绕过步进守恒）。 -/
private inductive BuildOp where
  | allocShadow
  | allocComp
  | allocGc (loc : PlaceLoc)
  | copyEdge (o : GcId) (loc : PlaceLoc)
  | allocBox (owner : BoxOwner)
  | allocHandle (owner : HandleOwner)
  | acquireGuard (h : HandleId)
  | dropHandleToDeferred (h : HandleId)
  | dropShadow (sid : SlotId)
  | finishComp (cid : CompId)
  | unrootComp (cid : CompId)

private def execBuildOp (s : HeapState) : BuildOp → Option HeapState
  | .allocShadow =>
      some { s with shadowSlots := s.shadowSlots ++ [{ target := none, rooted := true }] }
  | .allocComp =>
      some { s with stackComps := s.stackComps ++ [{ alive := true, rooted := true, gcEdges := [] }] }
  | .allocGc loc =>
      addEdgeToLoc
        { s with gcObjs := s.gcObjs ++ [{ dead := false, rcField := 1, gcEdges := [] }] }
        loc s.gcObjs.length
  | .copyEdge o loc =>
      if isLiveGcB s o then
        match addEdgeToLoc s loc o with
        | some s1 => some (incRc s1 o)
        | none => none
      else none
  | .allocBox owner =>
      if isLiveBoxOwnerB s owner then
        some { s with boxes := s.boxes ++ [{ alive := true, owner := owner, gcEdges := [] }] }
      else none
  | .allocHandle owner =>
      if isLiveHandleOwnerB s owner then
        some { s with handles := s.handles ++ [{ state := .live, owner := some owner, guardCount := 0, gcEdges := [] }] }
      else none
  | .acquireGuard h =>
      match s.handles[h]? with
      | some hs =>
          if hs.state == .live then
            some { s with handles := s.handles.set h { hs with guardCount := hs.guardCount + 1 } }
          else none
      | none => none
  | .dropHandleToDeferred h =>
      match s.handles[h]? with
      | some hs =>
          if hs.state == .live && 0 < hs.guardCount then
            some { s with handles := s.handles.set h { hs with state := .deferred, owner := none } }
          else none
      | none => none
  | .dropShadow sid =>
      match s.shadowSlots[sid]? with
      | some sl =>
          match sl.target with
          | some o =>
              some (decRc { s with shadowSlots := s.shadowSlots.set sid { sl with target := none } } o)
          | none => none
      | none => none
  | .finishComp cid =>
      match s.stackComps[cid]? with
      | some sc =>
          if sc.alive && sc.gcEdges.isEmpty && !hasLiveChildBox s (.stackComp cid) && !hasLiveChildHandle s (.stackComp cid) then
            some { s with stackComps := s.stackComps.set cid { sc with alive := false, gcEdges := [] } }
          else none
      | none => none
  | .unrootComp cid =>
      match s.stackComps[cid]? with
      | some sc =>
          some { s with stackComps := s.stackComps.set cid { sc with rooted := false } }
      | none => none

private theorem execBuildOp_step {s s' : HeapState} {op : BuildOp}
    (h : execBuildOp s op = some s') : ∃ a, Step s a s' := by
  cases op with
  | allocShadow =>
      simp only [execBuildOp, Option.some.injEq] at h; subst h
      exact ⟨.allocShadowSlot, Step.allocShadowSlot⟩
  | allocComp =>
      simp only [execBuildOp, Option.some.injEq] at h; subst h
      exact ⟨.allocStackComp, Step.allocStackComp⟩
  | allocGc loc =>
      simp only [execBuildOp] at h
      exact ⟨.allocGc loc, Step.allocGc h⟩
  | copyEdge o loc =>
      simp only [execBuildOp] at h
      split at h
      · rename_i hlive
        split at h
        · rename_i s1 hadd
          simp only [Option.some.injEq] at h; subst h
          exact ⟨.copyEdge o loc, Step.copyEdge hlive hadd⟩
        · cases h
      · cases h
  | allocBox owner =>
      simp only [execBuildOp] at h
      split at h
      · rename_i hown
        simp only [Option.some.injEq] at h; subst h
        exact ⟨.allocBox owner, Step.allocBox hown⟩
      · cases h
  | allocHandle owner =>
      simp only [execBuildOp] at h
      split at h
      · rename_i hown
        simp only [Option.some.injEq] at h; subst h
        exact ⟨.allocHandle owner, Step.allocHandle hown⟩
      · cases h
  | acquireGuard hid =>
      simp only [execBuildOp] at h
      split at h
      · rename_i hs hget
        split at h
        · rename_i hst
          simp only [beq_iff_eq] at hst
          simp only [Option.some.injEq] at h; subst h
          exact ⟨.acquireGuard hid, Step.acquireGuard hget hst⟩
        · cases h
      · cases h
  | dropHandleToDeferred hid =>
      simp only [execBuildOp] at h
      split at h
      · rename_i hs hget
        split at h
        · rename_i hcond
          simp only [Bool.and_eq_true, beq_iff_eq, decide_eq_true_eq] at hcond
          simp only [Option.some.injEq] at h; subst h
          exact ⟨.dropHandlePrimaryToDeferred hid, Step.dropHandlePrimaryToDeferred hget hcond.1 hcond.2⟩
        · cases h
      · cases h
  | dropShadow sid =>
      simp only [execBuildOp] at h
      split at h
      · rename_i sl hget
        split at h
        · rename_i o htar
          simp only [Option.some.injEq] at h; subst h
          exact ⟨.scopeDropShadow sid, Step.scopeDropShadow hget htar⟩
        · cases h
      · cases h
  | finishComp cid =>
      simp only [execBuildOp] at h
      split at h
      · rename_i sc hget
        split at h
        · rename_i hcond
          simp only [Bool.and_eq_true, Bool.not_eq_true', List.isEmpty_iff] at hcond
          simp only [Option.some.injEq] at h; subst h
          exact ⟨.scopeFinishComp cid, Step.scopeFinishComp hget hcond.1.1.1 hcond.1.1.2 hcond.1.2 hcond.2⟩
        · cases h
      · cases h
  | unrootComp cid =>
      simp only [execBuildOp] at h
      split at h
      · rename_i sc hget
        simp only [Option.some.injEq] at h; subst h
        exact ⟨.scopeUnrootComp cid, Step.scopeUnrootComp hget⟩
      · cases h

private def runBuildOps (s : HeapState) : List BuildOp → Option HeapState
  | [] => some s
  | op :: ops =>
      match execBuildOp s op with
      | some s1 => runBuildOps s1 ops
      | none => none

private theorem runBuildOps_reachable :
    ∀ (ops : List BuildOp) (s s' : HeapState),
      runBuildOps s ops = some s' → ReachableState s → ReachableState s'
  | [], s, s', h, hR => by
      simp only [runBuildOps, Option.some.injEq] at h; subst h; exact hR
  | op :: ops, s, s', h, hR => by
      simp only [runBuildOps] at h
      cases hex : execBuildOp s op with
      | none => rw [hex] at h; cases h
      | some s1 =>
          rw [hex] at h
          obtain ⟨a, hStep⟩ := execBuildOp_step hex
          exact runBuildOps_reachable ops s1 s' h (ReachableState.step hR hStep)

private def buildState (ops : List BuildOp) : HeapState :=
  (runBuildOps HeapState.empty ops).getD HeapState.empty

private theorem buildState_reachable (ops : List BuildOp) (s : HeapState)
    (h : runBuildOps HeapState.empty ops = some s) :
    ReachableState (buildState ops) := by
  have heq : buildState ops = s := by unfold buildState; rw [h]; rfl
  rw [heq]
  exact runBuildOps_reachable ops HeapState.empty s h ReachableState.init

/-- 可判定的 HeapInv + 安全点前提检查（供 gcCycleProbes 内核归约全量复核全部向量状态）。 -/
def checkHeapInvB (s : HeapState) : Bool :=
  let rcOk := (List.range s.gcObjs.length).all fun o =>
    if isLiveGcB s o then rcFieldOf s o == totalInDeg s o else true
  let shadowOk := s.shadowSlots.all fun sl =>
    match sl.target with
    | none => true
    | some o => isLiveGcB s o
  let compOk := s.stackComps.all fun sc =>
    if sc.alive then sc.gcEdges.all (isLiveGcB s) else sc.gcEdges.isEmpty
  let gcOk := s.gcObjs.all fun g =>
    if !g.dead then g.gcEdges.all (isLiveGcB s) else g.gcEdges.isEmpty
  let boxOk := (enumList s.boxes).all fun (b, bx) =>
    if bx.alive then
      bx.gcEdges.all (isLiveGcB s) &&
      (match bx.owner with
       | .stackComp cid => isLiveCompB s cid
       | .gcObj gid => isLiveGcB s gid
       | .box bid => isLiveBoxB s bid && bid != b
       | .handle hid => isActiveHandleB s hid) &&
      (resolveBoxHost s s.boxes.length bx.owner).isSome &&
      ownerStepsToNone s (s.boxes.length + s.handles.length + 1) (.box b)
    else bx.gcEdges.isEmpty
  let handleOk := (enumList s.handles).all fun (h, hs) =>
    match hs.state with
    | .free => hs.owner.isNone && hs.guardCount == 0 && hs.gcEdges.isEmpty
    | .deferred => hs.owner.isNone && hs.gcEdges.all (isLiveGcB s)
    | .live =>
        hs.gcEdges.all (isLiveGcB s) &&
        (match hs.owner with
         | some (.stackComp cid) => isLiveCompB s cid
         | some (.gcObj gid) => isLiveGcB s gid
         | some (.box bid) => isLiveBoxB s bid
         | none => false) &&
        ownerStepsToNone s (s.boxes.length + s.handles.length + 1) (.handle h)
  rcOk && shadowOk && compOk && gcOk && boxOk && handleOk

def checkAllLiveRootedB (s : HeapState) : Bool :=
  s.shadowSlots.all (fun sl => sl.target.isNone || sl.rooted) &&
  s.stackComps.all (fun sc => !sc.alive || sc.rooted)

def checkDestroyQueueEmptyB (s : HeapState) : Bool :=
  (List.range s.gcObjs.length).all fun o =>
    if isLiveGcB s o then 0 < rcFieldOf s o else true

/-- 单条审计测试向量（支持全部审计器变体与作用域出口计划）。 -/
structure AuditVectorSpec where
  id : String
  category : String
  description : String
  state : HeapState
  variant : AuditorVariant := .full
  exitOrder : Option ExitOrder := none
  exitPlan : ScopeExitPlan := []

def evalMarkFn (spec : AuditVectorSpec) : GcId → Bool :=
  match spec.variant with
  | .full => computeMarkSet spec.state .full
  | .omitShadowRoot sid => computeMarkSet spec.state (TraceCfg.omitShadowRoot sid)
  | .omitCompositeRoot cid => computeMarkSet spec.state (TraceCfg.omitCompRoot cid)
  | .omitDeferredHandles => computeMarkSet spec.state .noDeferred
  | .omitAllHandles => computeMarkSet spec.state .noHandles
  | .omitBoxPenetration => computeMarkSet spec.state .noBoxes
  | .overmark extras =>
      let m := computeMarkSet spec.state .full
      fun o => m o || extras.contains o

def evalVectorIds (n : Nat) (p : GcId → Bool) : List GcId :=
  (List.range n).filter p

def evalSurvivingMinRcAfterDetach (s : HeapState) : Nat :=
  let M := computeMarkSet s .full
  let W := fun o => isLiveGcB s o && !M o
  let s1 := detachWhiteEdges s M W
  let liveM := (List.range s.gcObjs.length).filter (fun o => isLiveGcB s o && M o)
  match liveM with
  | [] => 0
  | o :: os => os.foldl (fun acc x => Nat.min acc (rcFieldOf s1 x)) (rcFieldOf s1 o)

def exitOrderToString : Option ExitOrder → String
  | none => "none"
  | some .dropThenUnroot => "dropThenUnroot"
  | some .bulkUnrootThenDrop => "bulkUnrootThenDrop"
  | some .unrootBeforeDrop => "unrootBeforeDrop"

private def gcIdStr (o : GcId) : String := s!"gc{o}"
private def boxIdStr (b : BoxId) : String := s!"box{b}"
private def handleIdStr (h : HandleId) : String := s!"h{h}"
private def slotIdStr (sid : SlotId) : String := s!"s{sid}"
private def compIdStr (cid : CompId) : String := s!"c{cid}"

def exitFaultToString : ExitFault → String
  | .doubleFree o => s!"double_free:{gcIdStr o}"
  | .useAfterFree o => s!"use_after_free:{gcIdStr o}"

/-- 逐托管对象的审计观测结果（供 JSON expected.objects 导出）。 -/
structure AuditObjectEval where
  id : GcId
  marked : Bool
  rc : Nat
  internalInDeg : Nat
  balanced : Bool
  deriving DecidableEq, Repr

structure AuditVectorEval where
  id : String
  category : String
  description : String
  state : HeapState
  variant : AuditorVariant
  gcObjCount : Nat
  boxCount : Nat
  handleCount : Nat
  shadowSlotCount : Nat
  stackCompCount : Nat
  markedIds : List GcId
  unmarkedLiveIds : List GcId
  objects : List AuditObjectEval
  allBalanced : Bool
  unreachableClean : Bool
  uEmpty : Bool
  allMarkedReachable : Bool
  expectedVerdict : String
  imbalancedIds : List GcId
  survivingMinRcAfterDetach : Nat
  exitOrder : String
  exitPlan : ScopeExitPlan
  scopeFaults : List String
  noPrematureWhiteSweep : Bool
  deriving DecidableEq, Repr

def evalAuditVector (spec : AuditVectorSpec) : AuditVectorEval :=
  let s := spec.state
  let n := s.gcObjs.length
  let mFull := computeMarkSet s .full
  let mUsed := evalMarkFn spec
  let uFn := isUnmarkedLiveB s mUsed
  let liveIds := evalVectorIds n (isLiveGcB s)
  let markedIds := evalVectorIds n (fun o => isLiveGcB s o && mUsed o)
  let unmarkedLiveIds := evalVectorIds n uFn
  let objects : List AuditObjectEval := liveIds.map fun o =>
    let mk := mUsed o
    let rc := rcFieldOf s o
    let iDeg := internalInDeg s uFn o
    let bal := if mk then true else rc == iDeg
    { id := o, marked := mk, rc := rc, internalInDeg := iDeg, balanced := bal }
  let imbalancedIds := unmarkedLiveIds.filter (fun o => rcFieldOf s o != internalInDeg s uFn o)
  let allBalanced := imbalancedIds.isEmpty
  let unreachableClean := unmarkedLiveIds.all (fun o => !mFull o)
  let uEmpty := unmarkedLiveIds.isEmpty
  let allMarkedReachable := markedIds.all (fun o => mFull o)
  let verdict := classifyVerdict allBalanced unreachableClean uEmpty allMarkedReachable
  let (scopeFaults, sweepOk) := match spec.exitOrder with
    | none => ([], true)
    | some ord =>
        let r := runScopeExit ord s spec.exitPlan
        (r.faults.map exitFaultToString, r.noPrematureWhiteSweep)
  { id := spec.id
  , category := spec.category
  , description := spec.description
  , state := s
  , variant := spec.variant
  , gcObjCount := s.gcObjs.length
  , boxCount := s.boxes.length
  , handleCount := s.handles.length
  , shadowSlotCount := s.shadowSlots.length
  , stackCompCount := s.stackComps.length
  , markedIds := markedIds
  , unmarkedLiveIds := unmarkedLiveIds
  , objects := objects
  , allBalanced := allBalanced
  , unreachableClean := unreachableClean
  , uEmpty := uEmpty
  , allMarkedReachable := allMarkedReachable
  , expectedVerdict := verdict
  , imbalancedIds := imbalancedIds
  , survivingMinRcAfterDetach := evalSurvivingMinRcAfterDetach s
  , exitOrder := exitOrderToString spec.exitOrder
  , exitPlan := spec.exitPlan
  , scopeFaults := scopeFaults
  , noPrematureWhiteSweep := sweepOk }

-- 全部向量堆状态均由 BuildOp 步进序列从 HeapState.empty 合法构造（或复用已证 ReachableState 见证）
private def selfLoopUnreachOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .copyEdge 0 (.gcObj 0), .dropShadow 0]
private def selfLoopUnreachState : HeapState := buildState selfLoopUnreachOps

private def cycleWithWtoMEdgeOps : List BuildOp :=
  [.allocShadow, .allocShadow, .allocGc (.shadow 1), .allocGc (.gcObj 0),
   .copyEdge 0 (.gcObj 1), .allocGc (.shadow 0), .copyEdge 2 (.gcObj 1), .dropShadow 1]
private def cycleWithWtoMEdgeState : HeapState := buildState cycleWithWtoMEdgeOps

private def cycleWithTailUnreachOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocGc (.gcObj 0),
   .copyEdge 0 (.gcObj 1), .allocGc (.gcObj 1), .dropShadow 0]
private def cycleWithTailUnreachState : HeapState := buildState cycleWithTailUnreachOps

private def rootedTwoCycleOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocGc (.gcObj 0), .copyEdge 0 (.gcObj 1)]
private def rootedTwoCycleState : HeapState := buildState rootedTwoCycleOps

private def compMultiEdgeOps : List BuildOp :=
  [.allocComp, .allocGc (.stackComp 0), .copyEdge 0 (.stackComp 0), .allocGc (.gcObj 0)]
private def compMultiEdgeState : HeapState := buildState compMultiEdgeOps

private def gcBoxGcSelfCycleOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocBox (.gcObj 0), .copyEdge 0 (.box 0), .dropShadow 0]
private def gcBoxGcSelfCycleState : HeapState := buildState gcBoxGcSelfCycleOps

private def nestedBoxTwoGcCycleOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocBox (.gcObj 0), .allocBox (.box 0),
   .allocGc (.box 1), .copyEdge 0 (.gcObj 1), .dropShadow 0]
private def nestedBoxTwoGcCycleState : HeapState := buildState nestedBoxTwoGcCycleOps

private def gcOwnedBoxBridgeOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocBox (.gcObj 0), .allocGc (.box 0)]
private def gcOwnedBoxBridgeState : HeapState := buildState gcOwnedBoxBridgeOps

private def liveHandleCrossCycleOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocHandle (.gcObj 0), .copyEdge 0 (.handle 0), .dropShadow 0]
private def liveHandleCrossCycleState : HeapState := buildState liveHandleCrossCycleOps

private def deferredHandleCycleOps : List BuildOp :=
  [.allocComp, .allocHandle (.stackComp 0), .allocGc (.handle 0), .allocGc (.gcObj 0),
   .copyEdge 0 (.gcObj 1), .acquireGuard 0, .dropHandleToDeferred 0, .finishComp 0, .unrootComp 0]
private def deferredHandleCycleState : HeapState := buildState deferredHandleCycleOps

private def deferredHandleBoxOps : List BuildOp :=
  [.allocComp, .allocHandle (.stackComp 0), .allocBox (.handle 0), .allocGc (.box 0),
   .acquireGuard 0, .dropHandleToDeferred 0, .finishComp 0, .unrootComp 0]
private def deferredHandleBoxState : HeapState := buildState deferredHandleBoxOps

private def compRootCycleOps : List BuildOp :=
  [.allocComp, .allocGc (.stackComp 0), .allocGc (.gcObj 0), .copyEdge 0 (.gcObj 1)]
private def compRootCycleState : HeapState := buildState compRootCycleOps

private def gcBoxSelfLoopTargetOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .allocBox (.gcObj 0), .allocGc (.box 0), .copyEdge 1 (.gcObj 1)]
private def gcBoxSelfLoopTargetState : HeapState := buildState gcBoxSelfLoopTargetOps

private def whiteOwnedLiveHandleOps : List BuildOp :=
  [.allocShadow, .allocGc (.shadow 0), .copyEdge 0 (.gcObj 0),
   .allocHandle (.gcObj 0), .allocGc (.handle 0), .dropShadow 0]
private def whiteOwnedLiveHandleState : HeapState := buildState whiteOwnedLiveHandleOps

/-- 24 条规范对齐的 S2.6 审计与作用域退出测试向量（GCA-01 .. GCA-20 逐条对齐第 0 步 §0.6；
    GCA-21 .. GCA-23 覆盖定理 ③ 作用域退出三序；GCA-24 覆盖白对象所属 Live 句柄的 internalInDeg 排除）。 -/
def gcCycleAuditVectorSpecs : List AuditVectorSpec :=
  [ { id := "GCA-01", category := "pure_gc_cycle"
    , description := "Unreachable self-loop gc0 -> gc0 (no roots): full audit balanced and clean."
    , state := selfLoopUnreachState
    , variant := .full }
  , { id := "GCA-02", category := "pure_gc_cycle"
    , description := "Unreachable 2-node GC cycle gc0 <-> gc1 (no roots): full audit balanced and clean."
    , state := unreachableTwoCycleState
    , variant := .full }
  , { id := "GCA-03", category := "pure_gc_cycle"
    , description := "Unreachable 2-cycle gc0 <-> gc1 with W->M edge gc1 -> gc2 and s0 -> gc2: U'={gc0,gc1} balanced; surviving gc2 rc drops 2 -> 1 > 0."
    , state := cycleWithWtoMEdgeState
    , variant := .full }
  , { id := "GCA-04", category := "pure_gc_cycle"
    , description := "Unreachable 2-cycle gc0 <-> gc1 with tail gc1 -> gc2 (no roots): U'={gc0,gc1,gc2} balanced and clean."
    , state := cycleWithTailUnreachState
    , variant := .full }
  , { id := "GCA-05", category := "pure_gc_cycle"
    , description := "Reachable GC cycle s0 -> gc0 <-> gc1: full trace marks all objects."
    , state := rootedTwoCycleState
    , variant := .full }
  , { id := "GCA-06", category := "pure_gc_cycle"
    , description := "Composite root with duplicate edges c0 -> [gc0, gc0] and gc0 -> gc1 (gc0 rc=2): full trace marks all objects."
    , state := compMultiEdgeState
    , variant := .full }
  , { id := "GCA-07", category := "cross_heap_box"
    , description := "Unreachable cross-heap cycle gc0 -> box0 -> gc0 (no roots, box0 owned by gc0 in U'): balanced and clean."
    , state := gcBoxGcSelfCycleState
    , variant := .full }
  , { id := "GCA-08", category := "cross_heap_box"
    , description := "Unreachable nested-box cross-heap cycle gc0 -> box0 -> box1 -> gc1 -> gc0 (no roots): balanced and clean."
    , state := nestedBoxTwoGcCycleState
    , variant := .full }
  , { id := "GCA-09", category := "cross_heap_box"
    , description := "Reachable cross-heap chain s0 -> gc0 -> box0 -> gc1: box penetration marks gc1."
    , state := gcOwnedBoxBridgeState
    , variant := .full }
  , { id := "GCA-10", category := "cross_heap_box"
    , description := "Reachable via StackComp-owned box c0 -> box0 -> gc0: full trace marks gc0."
    , state := boxPenetrationWitnessState
    , variant := .full }
  , { id := "GCA-11", category := "handle_root_bridge"
    , description := "next/03 §13.3 cross-boundary cycle: gc0 owns Live h0 with h0 -> gc0 (no stack root); handle table is domain-level root so gc0 is reachable."
    , state := liveHandleCrossCycleState
    , variant := .full }
  , { id := "GCA-12", category := "handle_root_bridge"
    , description := "Deferred handle cycle: Deferred h0 (guardCount=1) -> gc0 <-> gc1 (no stack root); Deferred slot must be traced so all objects are reachable."
    , state := deferredHandleCycleState
    , variant := .full }
  , { id := "GCA-13", category := "handle_root_bridge"
    , description := "Deferred handle via UniqueBox: Deferred h0 (guardCount=1) -> box0 -> gc0 (no stack root); box penetration under Deferred root marks gc0."
    , state := deferredHandleBoxState
    , variant := .full }
  , { id := "GCA-14", category := "missed_root_or_trace"
    , description := "Fault injection (omit shadow root s0): s0 -> gc0 yields gc0 in U' with strict imbalance (internal=0 < rc=1)."
    , state := scopeBulkWitnessState
    , variant := .omitShadowRoot 0 }
  , { id := "GCA-15", category := "missed_root_or_trace"
    , description := "Fault injection (omit composite root c0): c0 -> gc0 <-> gc1 yields gc0 in U' with strict imbalance (internal=1 < rc=2)."
    , state := compRootCycleState
    , variant := .omitCompositeRoot 0 }
  , { id := "GCA-16", category := "missed_root_or_trace"
    , description := "Fault injection (omit Deferred handles): Deferred h0 -> gc0 <-> gc1 yields gc0 in U' with strict imbalance (internal=1 < rc=2)."
    , state := deferredHandleCycleState
    , variant := .omitDeferredHandles }
  , { id := "GCA-17", category := "missed_root_or_trace"
    , description := "Fault injection (omit all handles): gc0 owns Live h0 -> gc0 yields gc0 in U' with strict imbalance (internal=0 < rc=1, handle edge excluded from internalInDeg)."
    , state := liveHandleCrossCycleState
    , variant := .omitAllHandles }
  , { id := "GCA-18", category := "missed_root_or_trace"
    , description := "Fault injection (omit box penetration): s0 -> gc0 -> box0 -> gc1 <-> gc1 misses gc1 with strict imbalance (internal=1 < rc=2)."
    , state := gcBoxSelfLoopTargetState
    , variant := .omitBoxPenetration }
  , { id := "GCA-19", category := "overmark_necessity"
    , description := "Over-marking necessity (half-cycle): unreachable gc0 <-> gc1 with overmark([gc0]) makes U'={gc1} unreachable yet imbalanced (internal=0 < rc=1)."
    , state := unreachableTwoCycleState
    , variant := .overmark [0] }
  , { id := "GCA-20", category := "overmark_necessity"
    , description := "Over-marking necessity (full-cycle): unreachable gc0 <-> gc1 with overmark([gc0, gc1]) makes U'=[] trivially balanced while masking garbage cycle."
    , state := unreachableTwoCycleState
    , variant := .overmark [0, 1] }
  , { id := "GCA-21", category := "scope_exit"
    , description := "Scope exit legal order dropThenUnroot on {s0: gc T, r: Res}: zero faults and noPrematureWhiteSweep = true."
    , state := scopeBulkWitnessState
    , variant := .full
    , exitOrder := some .dropThenUnroot
    , exitPlan := [.resHook true (some 0), .shadowVar 0] }
  , { id := "GCA-22", category := "scope_exit"
    , description := "Scope exit illegal bulkUnrootThenDrop on {s0: gc T, r: Res}: premature white sweep, use_after_free:gc0 and double_free:gc0."
    , state := scopeBulkWitnessState
    , variant := .full
    , exitOrder := some .bulkUnrootThenDrop
    , exitPlan := [.resHook true (some 0), .shadowVar 0] }
  , { id := "GCA-23", category := "scope_exit"
    , description := "Scope exit illegal unrootBeforeDrop on single composite c0={g: gc T, f: Res} (reverse drop order f then g): premature white sweep, use_after_free:gc0 and double_free:gc0."
    , state := scopeSingleCompWitnessState
    , variant := .full
    , exitOrder := some .unrootBeforeDrop
    , exitPlan := [.compVar 0 [.hookField true (some 0), .gcField 0]] }
  , { id := "GCA-24", category := "handle_root_bridge"
    , description := "White-owned Live handle exclusion: unreachable self-loop gc0 -> gc0 owns Live h0 -> gc1; handle table marks gc1 and excludes h0 payload edge from internalInDeg(U')."
    , state := whiteOwnedLiveHandleState
    , variant := .full }
  ]

/-- 机器锁定设计卡 FC3：全部 24 条导出向量的底层堆状态均由合法 Step 序列从空堆可达（进而全满足 HeapInv / RcConserved）。 -/
theorem all_vector_states_reachable :
    ∀ spec ∈ gcCycleAuditVectorSpecs, ReachableState spec.state := by
  intro spec hmem
  simp only [gcCycleAuditVectorSpecs, List.mem_cons, List.not_mem_nil, or_false] at hmem
  rcases hmem with rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl |
    rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl
  · exact buildState_reachable selfLoopUnreachOps _ rfl
  · exact unreachableTwoCycle_reachable
  · exact buildState_reachable cycleWithWtoMEdgeOps _ rfl
  · exact buildState_reachable cycleWithTailUnreachOps _ rfl
  · exact buildState_reachable rootedTwoCycleOps _ rfl
  · exact buildState_reachable compMultiEdgeOps _ rfl
  · exact buildState_reachable gcBoxGcSelfCycleOps _ rfl
  · exact buildState_reachable nestedBoxTwoGcCycleOps _ rfl
  · exact buildState_reachable gcOwnedBoxBridgeOps _ rfl
  · exact boxPenetrationWitness_reachable
  · exact buildState_reachable liveHandleCrossCycleOps _ rfl
  · exact buildState_reachable deferredHandleCycleOps _ rfl
  · exact buildState_reachable deferredHandleBoxOps _ rfl
  · exact scopeBulkWitness_reachable
  · exact buildState_reachable compRootCycleOps _ rfl
  · exact buildState_reachable deferredHandleCycleOps _ rfl
  · exact buildState_reachable liveHandleCrossCycleOps _ rfl
  · exact buildState_reachable gcBoxSelfLoopTargetOps _ rfl
  · exact unreachableTwoCycle_reachable
  · exact unreachableTwoCycle_reachable
  · exact scopeBulkWitness_reachable
  · exact scopeBulkWitness_reachable
  · exact scopeSingleCompWitness_reachable
  · exact buildState_reachable whiteOwnedLiveHandleOps _ rfl

def gcCycleAuditVectorEvals : List AuditVectorEval :=
  gcCycleAuditVectorSpecs.map evalAuditVector

/-- 可执行探针汇总（供 Main.lean 与 gcCycleProbes_ok 共用，零 native_decide；
    包含全部 24 条向量状态的可判定 HeapInv / AllLiveRooted / DestroyQueueEmpty 核验）。 -/
def gcCycleProbes : Bool :=
  let evs := gcCycleAuditVectorEvals
  let findV (cid : String) : Option AuditVectorEval := evs.find? (fun e => e.id == cid)
  let checkVerdict (cid expected : String) : Bool :=
    match findV cid with | some e => e.expectedVerdict == expected | none => false
  let allStatesValid := gcCycleAuditVectorSpecs.all fun sp =>
    checkHeapInvB sp.state && checkAllLiveRootedB sp.state && checkDestroyQueueEmptyB sp.state
  evs.length == 24 &&
  allStatesValid &&
  checkVerdict "GCA-01" "UNREACHABLE_CYCLE_CLEAN" &&
  checkVerdict "GCA-02" "UNREACHABLE_CYCLE_CLEAN" &&
  checkVerdict "GCA-03" "UNREACHABLE_CYCLE_CLEAN" &&
  (match findV "GCA-03" with | some e => e.survivingMinRcAfterDetach == 1 | none => false) &&
  checkVerdict "GCA-04" "UNREACHABLE_CYCLE_CLEAN" &&
  checkVerdict "GCA-05" "ALL_REACHABLE" &&
  checkVerdict "GCA-06" "ALL_REACHABLE" &&
  checkVerdict "GCA-07" "UNREACHABLE_CYCLE_CLEAN" &&
  checkVerdict "GCA-08" "UNREACHABLE_CYCLE_CLEAN" &&
  checkVerdict "GCA-09" "ALL_REACHABLE" &&
  checkVerdict "GCA-10" "ALL_REACHABLE" &&
  checkVerdict "GCA-11" "ALL_REACHABLE" &&
  checkVerdict "GCA-12" "ALL_REACHABLE" &&
  checkVerdict "GCA-13" "ALL_REACHABLE" &&
  checkVerdict "GCA-14" "AUDIT_IMBALANCE_DETECTED" &&
  checkVerdict "GCA-15" "AUDIT_IMBALANCE_DETECTED" &&
  checkVerdict "GCA-16" "AUDIT_IMBALANCE_DETECTED" &&
  checkVerdict "GCA-17" "AUDIT_IMBALANCE_DETECTED" &&
  checkVerdict "GCA-18" "AUDIT_IMBALANCE_DETECTED" &&
  checkVerdict "GCA-19" "AUDIT_IMBALANCE_DETECTED" &&
  (match findV "GCA-19" with | some e => !e.allBalanced && e.unreachableClean && !e.allMarkedReachable | none => false) &&
  checkVerdict "GCA-20" "OVERMARK_MASKED_CYCLE" &&
  (match findV "GCA-20" with | some e => e.allBalanced && e.uEmpty && !e.allMarkedReachable | none => false) &&
  (match findV "GCA-21" with
    | some e => e.expectedVerdict == "ALL_REACHABLE" && e.scopeFaults == [] && e.noPrematureWhiteSweep
    | none => false) &&
  (match findV "GCA-22" with
    | some e => e.scopeFaults == ["use_after_free:gc0", "double_free:gc0"] && !e.noPrematureWhiteSweep
    | none => false) &&
  (match findV "GCA-23" with
    | some e => e.scopeFaults == ["use_after_free:gc0", "double_free:gc0"] && !e.noPrematureWhiteSweep
    | none => false) &&
  checkVerdict "GCA-24" "UNREACHABLE_CYCLE_CLEAN" &&
  (match findV "GCA-24" with | some e => e.markedIds == [1] && e.unmarkedLiveIds == [0] | none => false)

/-- 探针内核归约自证（纯 rfl，不依赖 native_decide）。 -/
theorem gcCycleProbes_ok : gcCycleProbes = true := rfl

-- ----------------------------------------------------------------------------
-- 10.2 确定性 JSON 序列化（不含时间戳/耗时/本机路径，供 --dump-gc-cycle-cases 输出）
-- ----------------------------------------------------------------------------

private def jsonEscape (s : String) : String :=
  s.foldl (fun acc c =>
    match c with
    | '"' => acc ++ "\\\""
    | '\\' => acc ++ "\\\\"
    | '\n' => acc ++ "\\n"
    | '\r' => acc ++ "\\r"
    | '\t' => acc ++ "\\t"
    | _ => acc.push c) ""

private def jsonStr (s : String) : String :=
  "\"" ++ jsonEscape s ++ "\""

private def jsonBool (b : Bool) : String :=
  if b then "true" else "false"

private def jsonStrList (xs : List String) : String :=
  "[" ++ String.intercalate ", " (xs.map jsonStr) ++ "]"

private def jsonGcIdList (xs : List GcId) : String :=
  jsonStrList (xs.map gcIdStr)

private def formatBoxOwnerJson : BoxOwner → String
  | .stackComp cid => s!"\{\"kind\": \"stackComp\", \"id\": {jsonStr (compIdStr cid)}}"
  | .gcObj gid => s!"\{\"kind\": \"gcObj\", \"id\": {jsonStr (gcIdStr gid)}}"
  | .box bid => s!"\{\"kind\": \"box\", \"id\": {jsonStr (boxIdStr bid)}}"
  | .handle hid => s!"\{\"kind\": \"handle\", \"id\": {jsonStr (handleIdStr hid)}}"

private def formatHandleOwnerOptJson : Option HandleOwner → String
  | none => "null"
  | some (.stackComp cid) => s!"\{\"kind\": \"stackComp\", \"id\": {jsonStr (compIdStr cid)}}"
  | some (.gcObj gid) => s!"\{\"kind\": \"gcObj\", \"id\": {jsonStr (gcIdStr gid)}}"
  | some (.box bid) => s!"\{\"kind\": \"box\", \"id\": {jsonStr (boxIdStr bid)}}"

private def formatHandleStateStr : HandleState → String
  | .free => "free"
  | .live => "live"
  | .deferred => "deferred"

private def formatJsonArray (indent : String) (items : List String) : String :=
  if items.isEmpty then "[]"
  else "[\n" ++ String.intercalate ",\n" (items.map (fun it => indent ++ "  " ++ it)) ++ "\n" ++ indent ++ "]"

private def formatGraphJson (s : HeapState) : String :=
  let gcItems := ((enumList s.gcObjs).filter (fun p => !p.2.dead)).map fun (gid, obj) =>
    s!"\{\"id\": {jsonStr (gcIdStr gid)}, \"rc\": {obj.rcField}, \"gcEdges\": {jsonGcIdList obj.gcEdges}}"
  let boxItems := ((enumList s.boxes).filter (fun p => p.2.alive)).map fun (bid, bx) =>
    s!"\{\"id\": {jsonStr (boxIdStr bid)}, \"owner\": {formatBoxOwnerJson bx.owner}, \"gcEdges\": {jsonGcIdList bx.gcEdges}}"
  let handleItems := ((enumList s.handles).filter (fun p => p.2.state != .free)).map fun (hid, hs) =>
    s!"\{\"id\": {jsonStr (handleIdStr hid)}, \"state\": {jsonStr (formatHandleStateStr hs.state)}, \"owner\": {formatHandleOwnerOptJson hs.owner}, \"guardCount\": {hs.guardCount}, \"gcEdges\": {jsonGcIdList hs.gcEdges}}"
  let shadowItems := (enumList s.shadowSlots).filterMap fun (sid, sl) =>
    match sl.target with
    | some o => some s!"\{\"id\": {jsonStr (slotIdStr sid)}, \"target\": {jsonStr (gcIdStr o)}, \"rooted\": {jsonBool sl.rooted}}"
    | none => none
  let compItems := ((enumList s.stackComps).filter (fun p => p.2.alive)).map fun (cid, sc) =>
    s!"\{\"id\": {jsonStr (compIdStr cid)}, \"rooted\": {jsonBool sc.rooted}, \"gcEdges\": {jsonGcIdList sc.gcEdges}}"
  String.intercalate "\n"
    [ "{"
    , s!"        \"gcObjs\": {formatJsonArray "        " gcItems},"
    , s!"        \"uniqueBoxes\": {formatJsonArray "        " boxItems},"
    , s!"        \"handleSlots\": {formatJsonArray "        " handleItems},"
    , s!"        \"shadowRoots\": {formatJsonArray "        " shadowItems},"
    , s!"        \"compositeRoots\": {formatJsonArray "        " compItems}"
    , "      }"
    ]

private def formatAuditorVariantJson : AuditorVariant → String
  | .full => "{\"kind\": \"full\"}"
  | .omitShadowRoot sid => s!"\{\"kind\": \"omit_shadow_root\", \"targetId\": {jsonStr (slotIdStr sid)}}"
  | .omitCompositeRoot cid => s!"\{\"kind\": \"omit_composite_root\", \"targetId\": {jsonStr (compIdStr cid)}}"
  | .omitDeferredHandles => "{\"kind\": \"omit_deferred_handles\"}"
  | .omitAllHandles => "{\"kind\": \"omit_all_handles\"}"
  | .omitBoxPenetration => "{\"kind\": \"omit_box_penetration\"}"
  | .overmark extras => s!"\{\"kind\": \"overmark\", \"extraMarked\": {jsonGcIdList extras}}"

private def formatOptGcIdJson : Option GcId → String
  | none => "null"
  | some o => jsonStr (gcIdStr o)

private def formatCompFieldExitJson : CompFieldExit → String
  | .gcField o => s!"\{\"kind\": \"gc_field\", \"target\": {jsonStr (gcIdStr o)}}"
  | .hookField trig rt => s!"\{\"kind\": \"hook_field\", \"triggersSweep\": {jsonBool trig}, \"readTarget\": {formatOptGcIdJson rt}}"

private def formatScopeVarExitJson : ScopeVarExit → String
  | .shadowVar sid => s!"\{\"kind\": \"shadow_var\", \"slotId\": {jsonStr (slotIdStr sid)}}"
  | .resHook trig rt => s!"\{\"kind\": \"res_hook\", \"triggersSweep\": {jsonBool trig}, \"readTarget\": {formatOptGcIdJson rt}}"
  | .compVar cid fields =>
      let fStr := "[" ++ String.intercalate ", " (fields.map formatCompFieldExitJson) ++ "]"
      s!"\{\"kind\": \"comp_var\", \"compId\": {jsonStr (compIdStr cid)}, \"fields\": {fStr}}"

private def formatObjectEvalJson (ob : AuditObjectEval) : String :=
  s!"\{\"id\": {jsonStr (gcIdStr ob.id)}, \"marked\": {jsonBool ob.marked}, \"rc\": {ob.rc}, \"internalInDeg\": {ob.internalInDeg}, \"balanced\": {jsonBool ob.balanced}}"

private def formatAuditVectorJson (e : AuditVectorEval) : String :=
  let objItems := e.objects.map formatObjectEvalJson
  let planItems := e.exitPlan.map formatScopeVarExitJson
  String.intercalate "\n"
    [ "    {"
    , s!"      \"id\": {jsonStr e.id},"
    , s!"      \"category\": {jsonStr e.category},"
    , s!"      \"description\": {jsonStr e.description},"
    , s!"      \"graph\": {formatGraphJson e.state},"
    , s!"      \"auditorVariant\": {formatAuditorVariantJson e.variant},"
    , s!"      \"exitOrder\": {jsonStr e.exitOrder},"
    , s!"      \"exitPlan\": {formatJsonArray "      " planItems},"
    , "      \"expected\": {"
    , s!"        \"marked\": {jsonGcIdList e.markedIds},"
    , s!"        \"unmarked\": {jsonGcIdList e.unmarkedLiveIds},"
    , s!"        \"objects\": {formatJsonArray "        " objItems},"
    , s!"        \"allBalanced\": {jsonBool e.allBalanced},"
    , s!"        \"unreachableClean\": {jsonBool e.unreachableClean},"
    , s!"        \"uEmpty\": {jsonBool e.uEmpty},"
    , s!"        \"allMarkedReachable\": {jsonBool e.allMarkedReachable},"
    , s!"        \"verdict\": {jsonStr e.expectedVerdict},"
    , s!"        \"imbalanced\": {jsonGcIdList e.imbalancedIds},"
    , s!"        \"survivingMinRcAfterDetach\": {e.survivingMinRcAfterDetach},"
    , s!"        \"scopeFaults\": {jsonStrList e.scopeFaults},"
    , s!"        \"noPrematureWhiteSweep\": {jsonBool e.noPrematureWhiteSweep}"
    , "      }"
    , "    }"
    ]

/-- 确定性导出 S2.6 跨堆环审计测试向量 JSON（与 formal/vectors/gc_cycle_audit_cases.json 逐字节一致）。 -/
def dumpGcCycleAuditCasesJson : String :=
  let evs := gcCycleAuditVectorEvals
  let body := String.intercalate ",\n" (evs.map formatAuditVectorJson)
  String.intercalate "\n"
    [ "{"
    , "  \"schemaVersion\": 1,"
    , "  \"source\": \"formal/JennyCore/GcCycleAudit.lean\","
    , "  \"specRef\": \"docs/design/specs/reference/13_gc_and_managed_heap.md#S2.6\","
    , "  \"verdictRules\": {"
    , "    \"AUDIT_IMBALANCE_DETECTED\": \"allBalanced == false || (allMarkedReachable == true && unreachableClean == false)\","
    , "    \"OVERMARK_MASKED_CYCLE\": \"allBalanced == true && allMarkedReachable == false\","
    , "    \"ALL_REACHABLE\": \"allBalanced == true && allMarkedReachable == true && unreachableClean == true && uEmpty == true\","
    , "    \"UNREACHABLE_CYCLE_CLEAN\": \"allBalanced == true && allMarkedReachable == true && unreachableClean == true && uEmpty == false\""
    , "  },"
    , s!"  \"caseCount\": {evs.length},"
    , "  \"cases\": ["
    , body
    , "  ]"
    , "}"
    ]

end JennyCore.GcCycleAudit
