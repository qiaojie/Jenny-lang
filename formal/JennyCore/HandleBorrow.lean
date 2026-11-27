/-
  JennyCore/HandleBorrow.lean — F2

  两槽句柄表。表项四态 `Free | Live | Deferred | Retired`，句柄是
  `(idx, gen, tyTag)`。容量固定为 2，是为了让转移可结构递归；
  分配、代际、互斥、延迟析构与写回规则不按探针分叉。

  `gen == u32Max` 的槽析构后进入 `Retired`，不再回到 `Free`。
  有守卫的属主退场只把槽推进到 `Deferred` 并增加代际，不再签发新守卫。
  C15 只改当前局部的 `idx`，不拷贝表内代际。
-/

namespace JennyCore.HandleBorrow

def u32Max : Nat := 4294967295
def nullIdx : Nat := 4294967295

def satInc (g : Nat) : Nat :=
  if u32Max ≤ g then u32Max else g + 1

inductive Slot where
  | free
  | live
  | deferred
  | retired
  deriving DecidableEq, BEq, Repr, Inhabited

inductive Ix where
  | i0
  | i1
  deriving DecidableEq, BEq, Repr

inductive Loc where
  | h1
  | h2
  deriving DecidableEq, BEq, Repr

inductive HErr where
  | invalid
  | borrowed
  | E0202
  | E0326
  | E0227
  | runtimeBorrowViolation
  | stuck
  deriving DecidableEq, BEq, Repr

structure Entry where
  slot : Slot
  gen : Nat
  tyTag : Nat
  payload : Bool
  dropped : Bool
  dropCount : Nat
  ownerAlive : Bool
  readers : Nat
  writer : Bool
  destroyNoted : Bool
  inst : Nat
  deriving DecidableEq, BEq, Repr, Inhabited

structure HVal where
  idx : Nat
  gen : Nat
  tyTag : Nat
  deriving DecidableEq, BEq, Repr, Inhabited

structure World where
  e0 : Entry
  e1 : Entry
  h1 : HVal
  h2 : HVal
  lockPair : Bool
  lockOwner : Bool
  lexDepth : Nat
  weakExported : Bool
  fence : Bool
  deriving DecidableEq, BEq, Repr, Inhabited

inductive Op where
  | allocOwn (ix : Ix) (tag : Nat)
  | snapshot
  | weakExport
  | get (loc : Loc)
  | getMut (loc : Loc)
  | releaseRead (ix : Ix)
  | releaseWrite (ix : Ix)
  | dropOwner (ix : Ix)
  | isNull (loc : Loc)
  | lexBind
  | lexRelease
  | ownPair
  | assignOwner
  | dropPath
  | escape
  | enterRcheck
  | leaveRcheck
  | rcheckMut
  | rcheckEscape
  | destroyRoot
  | question
  | raise
  deriving DecidableEq, BEq, Repr

inductive Trace where
  | ok (w : World)
  | err (e : HErr) (w : World)
  deriving DecidableEq, Repr

def emptyEntry : Entry where
  slot := .free
  gen := 0
  tyTag := 0
  payload := false
  dropped := false
  dropCount := 0
  ownerAlive := false
  readers := 0
  writer := false
  destroyNoted := false
  inst := 0

def nullH : HVal where
  idx := nullIdx
  gen := 0
  tyTag := 0

def init : World where
  e0 := emptyEntry
  e1 := emptyEntry
  h1 := nullH
  h2 := nullH
  lockPair := false
  lockOwner := false
  lexDepth := 0
  weakExported := false
  fence := false

def ixOf : Ix → Nat
  | .i0 => 0
  | .i1 => 1

def decode (idx : Nat) : Option Ix :=
  if idx == 0 then some .i0 else if idx == 1 then some .i1 else none

def entry (w : World) : Ix → Entry
  | .i0 => w.e0
  | .i1 => w.e1

def setEntry (w : World) : Ix → Entry → World
  | .i0, e => { w with e0 := e }
  | .i1, e => { w with e1 := e }

def getLocal (w : World) : Loc → HVal
  | .h1 => w.h1
  | .h2 => w.h2

def setLocal (w : World) : Loc → HVal → World
  | .h1, h => { w with h1 := h }
  | .h2, h => { w with h2 := h }

/-- C15：只把当前局部 `idx` 写成 `u32::MAX`，不读表内代际。 -/
def wipe (h : HVal) : HVal :=
  { h with idx := nullIdx }

def doDrop (e : Entry) : Entry :=
  if e.dropped || !e.payload then e
  else
    { e with
      payload := false
      dropped := true
      dropCount := e.dropCount + 1
      ownerAlive := false
      readers := 0
      writer := false }

def finishDrop (e : Entry) (retire : Bool) : Entry :=
  let d := doDrop e
  if retire then { d with slot := .retired } else { d with slot := .free }

def afterDrop (e : Entry) : Entry :=
  finishDrop e (e.gen == u32Max)

/-- 无守卫退场：先推进代际（饱和则停在 `u32Max`），再析构。是否退役看推进前的代际。 -/
def releaseSlot (e : Entry) : Entry :=
  finishDrop { e with gen := satInc e.gen, ownerAlive := false } (e.gen == u32Max)

def enterDeferred (e : Entry) : Entry :=
  { e with
    slot := .deferred
    gen := satInc e.gen
    ownerAlive := false
    destroyNoted := true }

def allocEntry (e : Entry) (tag : Nat) : Entry :=
  { e with
    slot := .live
    tyTag := tag
    payload := true
    dropped := false
    dropCount := 0
    ownerAlive := true
    readers := 0
    writer := false
    destroyNoted := false
    inst := e.inst + 1 }

def releaseReadEntry (e : Entry) : Entry :=
  let e' := { e with readers := e.readers - 1 }
  if e'.readers == 0 && e'.slot == .deferred && !e'.writer then afterDrop e' else e'

def releaseWriteEntry (e : Entry) : Entry :=
  let e' := { e with writer := false }
  if e'.readers == 0 && e'.slot == .deferred && !e'.writer then afterDrop e' else e'

def clearGuards (e : Entry) : Entry :=
  let e' := { e with readers := 0, writer := false }
  if e.slot == .deferred then afterDrop e' else e'

def placeHandle (w : World) (ix : Ix) (e : Entry) : World :=
  let h : HVal := { idx := ixOf ix, gen := e.gen, tyTag := e.tyTag }
  match ix with
  | .i0 => { w with e0 := e, h1 := h }
  | .i1 => { w with e1 := e, h2 := h }

def observeGet (w : World) (loc : Loc) (write : Bool) : Trace :=
  let h := getLocal w loc
  if h.idx == nullIdx then
    .err .invalid (setLocal w loc (wipe h))
  else
    match decode h.idx with
    | none => .err .invalid (setLocal w loc (wipe h))
    | some ix =>
      let e := entry w ix
      if e.slot != .live || h.gen != e.gen || h.tyTag != e.tyTag then
        .err .invalid (setLocal w loc (wipe h))
      else if write && (e.readers != 0 || e.writer) then
        .err .borrowed w
      else if !write && e.writer then
        .err .borrowed w
      else if write then
        .ok (setEntry w ix { e with writer := true })
      else
        .ok (setEntry w ix { e with readers := e.readers + 1 })

/-- `isNull` / `get` / `getMut` 对 null 与失效都返回 `Invalid`。有效句柄上 `isNull` 不借出守卫。 -/
def observeNull (w : World) (loc : Loc) : Trace :=
  let h := getLocal w loc
  if h.idx == nullIdx then
    .err .invalid (setLocal w loc (wipe h))
  else
    match decode h.idx with
    | none => .err .invalid (setLocal w loc (wipe h))
    | some ix =>
      let e := entry w ix
      if e.slot != .live || h.gen != e.gen || h.tyTag != e.tyTag then
        .err .invalid (setLocal w loc (wipe h))
      else
        .ok w

def stepAlloc (w : World) (ix : Ix) (tag : Nat) : Trace :=
  let e := entry w ix
  if e.slot != .free || e.readers != 0 || e.writer then
    .err .stuck w
  else
    .ok (placeHandle w ix (allocEntry e tag))

def stepDropOwner (w : World) (ix : Ix) : Trace :=
  let e := entry w ix
  if !e.ownerAlive then
    .err .stuck w
  else if e.readers == 0 && !e.writer then
    .ok (setEntry w ix (releaseSlot e))
  else
    .ok (setEntry w ix (enterDeferred e))

def stepReleaseRead (w : World) (ix : Ix) : Trace :=
  let e := entry w ix
  if e.readers == 0 || e.writer then
    .err .stuck w
  else
    .ok (setEntry w ix (releaseReadEntry e))

def stepReleaseWrite (w : World) (ix : Ix) : Trace :=
  let e := entry w ix
  if !e.writer then
    .err .stuck w
  else
    .ok (setEntry w ix (releaseWriteEntry e))

def stepLexBind (w : World) : Trace :=
  let e := w.e0
  if e.slot != .live then
    .err .invalid w
  else if e.writer then
    .err .borrowed w
  else
    .ok { w with
      e0 := { e with readers := e.readers + 1 }
      lockPair := true
      lockOwner := true
      lexDepth := w.lexDepth + 1 }

def stepLexRelease (w : World) : Trace :=
  if w.lexDepth == 0 then
    .err .stuck w
  else if w.e0.readers == 0 || w.e0.writer then
    .err .stuck w
  else
    let d := w.lexDepth - 1
    .ok { w with
      e0 := releaseReadEntry w.e0
      lexDepth := d
      lockPair := d != 0
      lockOwner := d != 0 }

def stepOwnOrAssign (w : World) : Trace :=
  if w.lockOwner || w.lockPair then .err .E0202 w else .ok w

def stepEscape (w : World) : Trace :=
  if w.lexDepth != 0 then .err .E0202 w else .ok w

def stepUnlock (w : World) : Trace :=
  .ok { w with
    e0 := clearGuards w.e0
    e1 := clearGuards w.e1
    lockPair := false
    lockOwner := false
    lexDepth := 0 }

def step (op : Op) (w : World) : Trace :=
  match op with
  | .allocOwn ix tag => stepAlloc w ix tag
  | .snapshot => .ok { w with h2 := w.h1 }
  | .weakExport => .ok { w with weakExported := true, h2 := w.h1 }
  | .get loc => observeGet w loc false
  | .getMut loc => observeGet w loc true
  | .releaseRead ix => stepReleaseRead w ix
  | .releaseWrite ix => stepReleaseWrite w ix
  | .dropOwner ix => stepDropOwner w ix
  | .isNull loc => observeNull w loc
  | .lexBind => stepLexBind w
  | .lexRelease => stepLexRelease w
  | .ownPair => stepOwnOrAssign w
  | .assignOwner => stepOwnOrAssign w
  | .dropPath => if w.lockOwner || w.lockPair then .err .E0202 w else stepDropOwner w .i0
  | .escape => stepEscape w
  | .enterRcheck => .ok { w with fence := true }
  | .leaveRcheck => .ok { w with fence := false }
  | .rcheckMut => if w.fence then .err .E0326 w else .err .stuck w
  | .rcheckEscape => if w.fence then .err .E0227 w else .err .stuck w
  | .destroyRoot =>
      if w.e0.readers != 0 || w.e0.writer || w.lexDepth != 0 then
        .err .runtimeBorrowViolation w
      else
        .ok w
  | .question => stepUnlock w
  | .raise => stepUnlock w

def run : List Op → World → Trace
  | [], w => .ok w
  | op :: rest, w =>
      match step op w with
      | .err e w' => .err e w'
      | .ok w' => run rest w'

def isLex : Op → Bool
  | .allocOwn .i0 _ => true
  | .lexBind => true
  | .lexRelease => true
  | .ownPair => true
  | .assignOwner => true
  | .dropPath => true
  | .escape => true
  | _ => false

/-! ### 不变式 -/

structure EInv (e : Entry) : Prop where
  count : e.dropCount = if e.dropped then 1 else 0
  dropped_payload : e.dropped = true → e.payload = false
  excl_r : 0 < e.readers → e.writer = false
  excl_w : e.writer = true → e.readers = 0
  guard_live : (0 < e.readers ∨ e.writer = true) →
    (e.slot = .live ∨ e.slot = .deferred) ∧ e.payload = true ∧ e.dropped = false
  deferred_shape : e.slot = .deferred →
    e.ownerAlive = false ∧ e.payload = true ∧ e.dropped = false ∧
      (0 < e.readers ∨ e.writer = true)
  free_quiet : (e.slot = .free ∨ e.slot = .retired) →
    e.readers = 0 ∧ e.writer = false ∧ e.ownerAlive = false ∧ e.payload = false
  live_owned : e.slot = .live →
    e.ownerAlive = true ∧ e.payload = true ∧ e.dropped = false
  closed : 0 < e.inst → e.ownerAlive = false → e.readers = 0 → e.writer = false →
    e.dropped = true ∧ e.dropCount = 1
  gen_le : e.gen ≤ u32Max

structure WInv (w : World) : Prop where
  e0 : EInv w.e0
  e1 : EInv w.e1

def guardOk (e : Entry) : Prop :=
  ((0 < e.readers ∨ e.writer = true) →
    (e.slot = .live ∨ e.slot = .deferred) ∧ e.payload = true ∧ e.dropped = false) ∧
  (0 < e.readers → e.writer = false) ∧
  (e.writer = true → e.readers = 0)

def closedOnce (e : Entry) : Prop :=
  0 < e.inst → e.ownerAlive = false → e.readers = 0 → e.writer = false → e.dropCount = 1

def traceInv : Trace → Prop
  | .ok w => WInv w
  | .err _ w => WInv w

theorem not_eq_true {b : Bool} (h : (!b) = true) : b = false := by
  cases b <;> first | rfl | cases h

theorem not_eq_false {b : Bool} (h : (!b) = false) : b = true := by
  cases b <;> first | rfl | cases h

theorem and2_true {a b : Bool} (h : (a && b) = true) : a = true ∧ b = true := by
  cases a <;> cases b <;> first | exact ⟨rfl, rfl⟩ | cases h

theorem and3_true {a b c : Bool} (h : (a && b && c) = true) : a = true ∧ b = true ∧ c = true := by
  cases a <;> cases b <;> cases c <;> first | exact ⟨rfl, rfl, rfl⟩ | cases h

theorem or3_false {a b c : Bool} (h : (a || b || c) = false) : a = false ∧ b = false ∧ c = false := by
  cases a <;> cases b <;> cases c <;> first | exact ⟨rfl, rfl, rfl⟩ | cases h

theorem or2_false {a b : Bool} (h : (a || b) = false) : a = false ∧ b = false := by
  cases a <;> cases b <;> first | exact ⟨rfl, rfl⟩ | cases h

theorem Slot.eq_of_beq {a b : Slot} (h : (a == b) = true) : a = b := by
  cases a <;> cases b <;> first | rfl | cases h

theorem Slot.beq_of_eq {a b : Slot} (h : a = b) : (a == b) = true := by
  cases a <;> cases b <;> first | rfl | cases h

theorem slot_eq_of_ne_false {a b : Slot} (h : (a != b) = false) : a = b :=
  Slot.eq_of_beq (not_eq_false h)

theorem nat_eq_of_beq {a b : Nat} (h : (a == b) = true) : a = b :=
  LawfulBEq.eq_of_beq h

theorem nat_pos_of_beq_false {n : Nat} (h : (n == 0) = false) : 0 < n := by
  have hne : n ≠ 0 := by
    intro heq
    cases heq
    simp at h
  exact Nat.pos_of_ne_zero hne

theorem nat_beq_zero_false {n : Nat} (h : 0 < n) : (n == 0) = false := by
  cases n with
  | zero => exact absurd h (Nat.not_lt_zero _)
  | succ _ => rfl

theorem bne_zero_iff (n : Nat) : ((n != 0) = true) ↔ 0 < n := by
  cases n <;> simp

theorem not_quiet (n : Nat) (w : Bool) (h : ((n == 0) && !w) = false) :
    0 < n ∨ w = true := by
  cases hn : (n == 0) with
  | true =>
      cases hw : w with
      | false => simp [hn, hw] at h
      | true => exact Or.inr rfl
  | false => exact Or.inl (nat_pos_of_beq_false hn)

theorem bool_not_true {b : Bool} (h : b = false) : ¬ (b = true) := by
  rw [h]
  exact Bool.false_ne_true

theorem satInc_le (g : Nat) : satInc g ≤ u32Max := by
  by_cases hge : u32Max ≤ g
  · rw [satInc]; simp only [hge]; exact Nat.le_refl _
  · rw [satInc]; simp only [hge]; exact Nat.succ_le_of_lt (Nat.lt_of_not_ge hge)

theorem empty_inv : EInv emptyEntry where
  count := rfl
  dropped_payload := by intro h; cases h
  excl_r := by intro h; exact absurd h (Nat.not_lt_zero _)
  excl_w := by intro h; cases h
  guard_live := by
    intro hg
    cases hg with
    | inl h => exact absurd h (Nat.not_lt_zero _)
    | inr h => cases h
  deferred_shape := by intro h; cases h
  free_quiet := by intro _; exact ⟨rfl, rfl, rfl, rfl⟩
  live_owned := by intro h; cases h
  closed := by intro hi _ _ _; exact absurd hi (Nat.not_lt_zero _)
  gen_le := Nat.zero_le _

theorem init_inv : WInv init :=
  ⟨empty_inv, empty_inv⟩

theorem owner_live (e : Entry) (h : EInv e) (ho : e.ownerAlive = true) : e.slot = .live := by
  cases hs : e.slot with
  | live => rfl
  | deferred =>
      have ho0 := (h.deferred_shape hs).1
      rw [ho] at ho0
      cases ho0
  | free =>
      have ho0 := (h.free_quiet (Or.inl hs)).2.2.1
      rw [ho] at ho0
      cases ho0
  | retired =>
      have ho0 := (h.free_quiet (Or.inr hs)).2.2.1
      rw [ho] at ho0
      cases ho0

theorem doDrop_run (e : Entry) (hp : e.payload = true) (hd : e.dropped = false) :
    doDrop e =
      { e with payload := false, dropped := true, dropCount := e.dropCount + 1,
               ownerAlive := false, readers := 0, writer := false } := by
  rw [doDrop, hp, hd]
  rfl

def droppedEntry (e : Entry) (retire : Bool) : Entry :=
  { e with
    slot := if retire then .retired else .free
    payload := false
    dropped := true
    dropCount := e.dropCount + 1
    ownerAlive := false
    readers := 0
    writer := false }

theorem finishDrop_eq (e : Entry) (retire : Bool)
    (hp : e.payload = true) (hd : e.dropped = false) :
    finishDrop e retire = droppedEntry e retire := by
  cases retire with
  | false => simp [finishDrop, droppedEntry, doDrop_run e hp hd]
  | true => simp [finishDrop, droppedEntry, doDrop_run e hp hd]

theorem finishDrop_slot (e : Entry) (retire : Bool) :
    (finishDrop e retire).slot = .free ∨ (finishDrop e retire).slot = .retired := by
  cases retire with
  | false => exact Or.inl rfl
  | true => exact Or.inr rfl

theorem droppedEntry_inv (e : Entry) (retire : Bool)
    (hc : e.dropCount = 0) (hg : e.gen ≤ u32Max) :
    EInv (droppedEntry e retire) := by
  refine {
    count := ?_
    dropped_payload := ?_
    excl_r := ?_
    excl_w := ?_
    guard_live := ?_
    deferred_shape := ?_
    free_quiet := ?_
    live_owned := ?_
    closed := ?_
    gen_le := ?_
  }
  · dsimp [droppedEntry]; rw [hc]
  · intro _; dsimp [droppedEntry]
  · intro h; dsimp [droppedEntry] at h; exact absurd h (Nat.not_lt_zero _)
  · intro h; dsimp [droppedEntry] at h; cases h
  · intro hg'
    dsimp [droppedEntry] at hg'
    cases hg' with
    | inl h => exact absurd h (Nat.not_lt_zero _)
    | inr h => cases h
  · intro h
    cases retire with
    | false => dsimp [droppedEntry] at h; cases h
    | true => dsimp [droppedEntry] at h; cases h
  · intro _
    dsimp [droppedEntry]
    exact ⟨rfl, rfl, rfl, rfl⟩
  · intro h
    cases retire with
    | false => dsimp [droppedEntry] at h; cases h
    | true => dsimp [droppedEntry] at h; cases h
  · intro _ _ _ _
    dsimp [droppedEntry]
    rw [hc]
    exact ⟨rfl, rfl⟩
  · dsimp [droppedEntry]; exact hg

theorem finishDrop_inv (e : Entry) (retire : Bool)
    (hp : e.payload = true) (hd : e.dropped = false)
    (hc : e.dropCount = 0) (hg : e.gen ≤ u32Max) :
    EInv (finishDrop e retire) := by
  rw [finishDrop_eq e retire hp hd]
  exact droppedEntry_inv e retire hc hg

theorem releaseSlot_inv (e : Entry) (h : EInv e) (ho : e.ownerAlive = true) :
    EInv (releaseSlot e) := by
  have hl := owner_live e h ho
  have owned := h.live_owned hl
  have hd : e.dropped = false := owned.2.2
  have hp : e.payload = true := owned.2.1
  have hc : e.dropCount = 0 := by
    have hc0 := h.count
    rw [hd] at hc0
    exact hc0
  have hg : satInc e.gen ≤ u32Max := satInc_le e.gen
  have hfin :=
    finishDrop_inv { e with gen := satInc e.gen, ownerAlive := false } (e.gen == u32Max)
      hp hd hc hg
  rw [releaseSlot]
  exact hfin

theorem enterDeferred_inv (e : Entry) (h : EInv e)
    (hl : e.slot = .live) (hg : 0 < e.readers ∨ e.writer = true) :
    EInv (enterDeferred e) := by
  have owned := h.live_owned hl
  refine {
    count := h.count
    dropped_payload := h.dropped_payload
    excl_r := h.excl_r
    excl_w := h.excl_w
    guard_live := by
      intro _
      exact ⟨Or.inr rfl, owned.2.1, owned.2.2⟩
    deferred_shape := by
      intro _
      exact ⟨rfl, owned.2.1, owned.2.2, hg⟩
    free_quiet := by
      intro hf
      dsimp [enterDeferred] at hf
      cases hf with
      | inl h' => cases h'
      | inr h' => cases h'
    live_owned := by
      intro hl'
      dsimp [enterDeferred] at hl'
      cases hl'
    closed := by
      intro _ _ hr hw
      dsimp [enterDeferred] at hr hw
      cases hg with
      | inl hpos =>
          rw [hr] at hpos
          exact absurd hpos (Nat.not_lt_zero _)
      | inr hwr =>
          rw [hw] at hwr
          cases hwr
    gen_le := satInc_le e.gen
  }

theorem alloc_inv (e : Entry) (_h : EInv e) (tag : Nat) (_hs : e.slot = .free) :
    EInv (allocEntry e tag) := by
  refine {
    count := by dsimp [allocEntry]
    dropped_payload := by
      intro hd
      dsimp [allocEntry] at hd
      cases hd
    excl_r := by
      intro hr
      dsimp [allocEntry] at hr
      exact absurd hr (Nat.not_lt_zero _)
    excl_w := by
      intro hw
      dsimp [allocEntry] at hw
      cases hw
    guard_live := by
      intro hg
      dsimp [allocEntry] at hg
      cases hg with
      | inl h' => exact absurd h' (Nat.not_lt_zero _)
      | inr h' => cases h'
    deferred_shape := by
      intro hd
      dsimp [allocEntry] at hd
      cases hd
    free_quiet := by
      intro hf
      dsimp [allocEntry] at hf
      cases hf with
      | inl h' => cases h'
      | inr h' => cases h'
    live_owned := by intro _; exact ⟨rfl, rfl, rfl⟩
    closed := by
      intro _ ho _ _
      dsimp [allocEntry] at ho
      cases ho
    gen_le := by
      dsimp [allocEntry]
      exact _h.gen_le
  }

theorem grantRead_inv (e : Entry) (h : EInv e) (hl : e.slot = .live) (hw : e.writer = false) :
    EInv { e with readers := e.readers + 1 } := by
  have owned := h.live_owned hl
  refine {
    count := h.count
    dropped_payload := h.dropped_payload
    excl_r := by intro _; exact hw
    excl_w := by
      intro hw'
      have hw'' : e.writer = true := hw'
      rw [hw] at hw''
      cases hw''
    guard_live := by intro _; exact ⟨Or.inl hl, owned.2.1, owned.2.2⟩
    deferred_shape := by
      intro hd
      have hd' : e.slot = .deferred := hd
      rw [hl] at hd'
      cases hd'
    free_quiet := by
      intro hf
      have hf' : e.slot = .free ∨ e.slot = .retired := hf
      rw [hl] at hf'
      cases hf' with
      | inl h' => cases h'
      | inr h' => cases h'
    live_owned := by intro _; exact owned
    closed := by
      intro _ _ hr _
      have hr' : e.readers + 1 = 0 := hr
      exact absurd hr' (Nat.succ_ne_zero _)
    gen_le := h.gen_le
  }

theorem grantWrite_inv (e : Entry) (h : EInv e) (hl : e.slot = .live)
    (hr : e.readers = 0) (_hw : e.writer = false) :
    EInv { e with writer := true } := by
  have owned := h.live_owned hl
  refine {
    count := h.count
    dropped_payload := h.dropped_payload
    excl_r := by
      intro hpos
      have hpos' : 0 < e.readers := hpos
      rw [hr] at hpos'
      exact absurd hpos' (Nat.not_lt_zero _)
    excl_w := by intro _; exact hr
    guard_live := by intro _; exact ⟨Or.inl hl, owned.2.1, owned.2.2⟩
    deferred_shape := by
      intro hd
      have hd' : e.slot = .deferred := hd
      rw [hl] at hd'
      cases hd'
    free_quiet := by
      intro hf
      have hf' : e.slot = .free ∨ e.slot = .retired := hf
      rw [hl] at hf'
      cases hf' with
      | inl h' => cases h'
      | inr h' => cases h'
    live_owned := by intro _; exact owned
    closed := by
      intro _ _ _ hw'
      cases hw'
    gen_le := h.gen_le
  }

theorem decr_inv (e : Entry) (h : EInv e) (hw : e.writer = false) (hr : 0 < e.readers)
    (hkeep : e.slot = .live ∨ (e.slot = .deferred ∧ 0 < e.readers - 1)) :
    EInv { e with readers := e.readers - 1 } := by
  have gl := h.guard_live (Or.inl hr)
  cases hkeep with
  | inl hl =>
      have owned := h.live_owned hl
      refine {
        count := h.count
        dropped_payload := h.dropped_payload
        excl_r := by intro _; exact hw
        excl_w := by
          intro hw'
          have hw'' : e.writer = true := hw'
          rw [hw] at hw''
          cases hw''
        guard_live := by
          intro hg
          cases hg with
          | inl _ => exact ⟨Or.inl hl, owned.2.1, owned.2.2⟩
          | inr hw' =>
              have hw'' : e.writer = true := hw'
              rw [hw] at hw''
              cases hw''
        deferred_shape := by
          intro hd
          have hd' : e.slot = .deferred := hd
          rw [hl] at hd'
          cases hd'
        free_quiet := by
          intro hf
          have hf' : e.slot = .free ∨ e.slot = .retired := hf
          rw [hl] at hf'
          cases hf' with
          | inl h' => cases h'
          | inr h' => cases h'
        live_owned := by intro _; exact owned
        closed := by
          intro _ ho _ _
          have ho' : e.ownerAlive = false := ho
          rw [owned.1] at ho'
          cases ho'
        gen_le := h.gen_le
      }
  | inr hdef =>
      have hsl := hdef.1
      have hpos := hdef.2
      have shape := h.deferred_shape hsl
      refine {
        count := h.count
        dropped_payload := h.dropped_payload
        excl_r := by intro _; exact hw
        excl_w := by
          intro hw'
          have hw'' : e.writer = true := hw'
          rw [hw] at hw''
          cases hw''
        guard_live := by
          intro hg
          cases hg with
          | inl _ => exact ⟨Or.inr hsl, shape.2.1, shape.2.2.1⟩
          | inr hw' =>
              have hw'' : e.writer = true := hw'
              rw [hw] at hw''
              cases hw''
        deferred_shape := by
          intro _
          exact ⟨shape.1, shape.2.1, shape.2.2.1, Or.inl hpos⟩
        free_quiet := by
          intro hf
          have hf' : e.slot = .free ∨ e.slot = .retired := hf
          rw [hsl] at hf'
          cases hf' with
          | inl h' => cases h'
          | inr h' => cases h'
        live_owned := by
          intro hlk
          have hl' : e.slot = .live := hlk
          rw [hsl] at hl'
          cases hl'
        closed := by
          intro _ _ hr0 _
          have hr0' : e.readers - 1 = 0 := hr0
          rw [hr0'] at hpos
          exact absurd hpos (Nat.not_lt_zero _)
        gen_le := h.gen_le
      }

theorem releaseRead_live_eq (e : Entry) (hl : e.slot = .live) (_hw : e.writer = false) :
    releaseReadEntry e = { e with readers := e.readers - 1 } := by
  rw [releaseReadEntry]
  dsimp
  have hslot : (({ e with readers := e.readers - 1 }).slot == .deferred) = false := by
    have hs : ({ e with readers := e.readers - 1 }).slot = .live := hl
    rw [hs]
    rfl
  rw [hslot]
  cases hq : (({ e with readers := e.readers - 1 }).readers == 0) <;> rfl

theorem releaseRead_inv (e : Entry) (h : EInv e) (hr : 0 < e.readers) (hw : e.writer = false) :
    EInv (releaseReadEntry e) := by
  have gl := h.guard_live (Or.inl hr)
  cases hcond : ((({ e with readers := e.readers - 1 }).readers == 0) &&
      (({ e with readers := e.readers - 1 }).slot == .deferred) &&
      !({ e with readers := e.readers - 1 }).writer) with
  | true =>
      have parts := and3_true hcond
      have hsl : e.slot = .deferred := Slot.eq_of_beq parts.2.1
      have shape := h.deferred_shape hsl
      have hc : e.dropCount = 0 := by
        have hc0 := h.count
        rw [shape.2.2.1] at hc0
        exact hc0
      let e' := { e with readers := e.readers - 1 }
      have hfin := finishDrop_inv e' (e'.gen == u32Max)
        (show e'.payload = true from shape.2.1)
        (show e'.dropped = false from shape.2.2.1)
        (show e'.dropCount = 0 from hc)
        (show e'.gen ≤ u32Max from h.gen_le)
      rw [releaseReadEntry]
      simp only [hcond]
      rw [afterDrop]
      exact hfin
  | false =>
      have hkeep : e.slot = .live ∨ (e.slot = .deferred ∧ 0 < e.readers - 1) := by
        cases gl.1 with
        | inl hl => exact Or.inl hl
        | inr hd =>
            have hpos : 0 < e.readers - 1 := by
              cases hz : (({ e with readers := e.readers - 1 }).readers == 0) with
              | true =>
                  have hsbeq : (({ e with readers := e.readers - 1 }).slot == .deferred) = true :=
                    Slot.beq_of_eq hd
                  have hwb : (!({ e with readers := e.readers - 1 }).writer) = true := by
                    have hw' : ({ e with readers := e.readers - 1 }).writer = false := hw
                    rw [hw']
                    rfl
                  have htrue :
                      ((({ e with readers := e.readers - 1 }).readers == 0) &&
                        (({ e with readers := e.readers - 1 }).slot == .deferred) &&
                        !({ e with readers := e.readers - 1 }).writer) = true := by
                    rw [hz, hsbeq, hwb]
                    rfl
                  have contra : true = false := htrue.symm.trans hcond
                  cases contra
              | false =>
                  exact nat_pos_of_beq_false hz
            exact Or.inr ⟨hd, hpos⟩
      have hinv := decr_inv e h hw hr hkeep
      rw [releaseReadEntry]
      simp only [hcond]
      exact hinv

theorem releaseWrite_inv (e : Entry) (h : EInv e) (hw : e.writer = true) :
    EInv (releaseWriteEntry e) := by
  have hr0 : e.readers = 0 := h.excl_w hw
  have gl := h.guard_live (Or.inr hw)
  cases hcond : ((({ e with writer := false }).readers == 0) &&
      (({ e with writer := false }).slot == .deferred) &&
      !({ e with writer := false }).writer) with
  | true =>
      have parts := and3_true hcond
      have hsl : e.slot = .deferred := Slot.eq_of_beq parts.2.1
      have shape := h.deferred_shape hsl
      have hc : e.dropCount = 0 := by
        have hc0 := h.count
        rw [shape.2.2.1] at hc0
        exact hc0
      let e' := { e with writer := false }
      have hfin := finishDrop_inv e' (e'.gen == u32Max)
        (show e'.payload = true from shape.2.1)
        (show e'.dropped = false from shape.2.2.1)
        (show e'.dropCount = 0 from hc)
        (show e'.gen ≤ u32Max from h.gen_le)
      rw [releaseWriteEntry]
      simp only [hcond]
      rw [afterDrop]
      exact hfin
  | false =>
      cases gl.1 with
      | inl hl =>
          have owned := h.live_owned hl
          have hinv : EInv { e with writer := false } := by
            refine {
              count := h.count
              dropped_payload := h.dropped_payload
              excl_r := by
                intro hpos
                have hpos' : 0 < e.readers := hpos
                rw [hr0] at hpos'
              excl_w := by
                intro hw'
                cases hw'
              guard_live := by
                intro hg
                have hg' : 0 < e.readers ∨ false = true := hg
                cases hg' with
                | inl hpos =>
                    rw [hr0] at hpos
                    exact absurd hpos (Nat.not_lt_zero _)
                | inr h => cases h
              deferred_shape := by
                intro hd
                have hd' : e.slot = .deferred := hd
                rw [hl] at hd'
                cases hd'
              free_quiet := by
                intro hf
                have hf' : e.slot = .free ∨ e.slot = .retired := hf
                rw [hl] at hf'
                cases hf' with
                | inl h' => cases h'
                | inr h' => cases h'
              live_owned := by intro _; exact owned
              closed := by
                intro _ ho _ _
                have ho' : e.ownerAlive = false := ho
                rw [owned.1] at ho'
                cases ho'
              gen_le := h.gen_le
            }
          rw [releaseWriteEntry]
          simp only [hcond]
          exact hinv
      | inr hd =>
          have hrbeq : (({ e with writer := false }).readers == 0) = true := by
            have hr' : ({ e with writer := false }).readers = 0 := hr0
            rw [hr']
            rfl
          have hsbeq : (({ e with writer := false }).slot == .deferred) = true :=
            Slot.beq_of_eq hd
          have htrue :
              ((({ e with writer := false }).readers == 0) &&
                (({ e with writer := false }).slot == .deferred) &&
                !({ e with writer := false }).writer) = true := by
            rw [hrbeq, hsbeq]
            rfl
          have contra : true = false := htrue.symm.trans hcond
          cases contra

theorem silence_live_inv (e : Entry) (h : EInv e) (hl : e.slot = .live) :
    EInv { e with readers := 0, writer := false } := by
  have owned := h.live_owned hl
  refine {
    count := h.count
    dropped_payload := h.dropped_payload
    excl_r := by
      intro hpos
      exact absurd hpos (Nat.not_lt_zero _)
    excl_w := by
      intro hw
      cases hw
    guard_live := by
      intro hg
      dsimp at hg
      cases hg with
      | inl h' => exact absurd h' (Nat.not_lt_zero _)
      | inr h' => cases h'
    deferred_shape := by
      intro hd
      have hd' : e.slot = .deferred := hd
      rw [hl] at hd'
      cases hd'
    free_quiet := by
      intro hf
      have hf' : e.slot = .free ∨ e.slot = .retired := hf
      rw [hl] at hf'
      cases hf' with
      | inl h' => cases h'
      | inr h' => cases h'
    live_owned := by intro _; exact owned
    closed := by
      intro _ ho _ _
      have ho' : e.ownerAlive = false := ho
      rw [owned.1] at ho'
      cases ho'
    gen_le := h.gen_le
  }

theorem silence_quiet_inv (e : Entry) (h : EInv e)
    (hs : e.slot = .free ∨ e.slot = .retired) :
    EInv { e with readers := 0, writer := false } := by
  have q := h.free_quiet hs
  refine {
    count := h.count
    dropped_payload := h.dropped_payload
    excl_r := by
      intro hpos
      exact absurd hpos (Nat.not_lt_zero _)
    excl_w := by
      intro hw
      cases hw
    guard_live := by
      intro hg
      dsimp at hg
      cases hg with
      | inl h' => exact absurd h' (Nat.not_lt_zero _)
      | inr h' => cases h'
    deferred_shape := by
      intro hd
      cases hs with
      | inl hf =>
          have hd' : e.slot = .deferred := hd
          rw [hf] at hd'
          cases hd'
      | inr hret =>
          have hd' : e.slot = .deferred := hd
          rw [hret] at hd'
          cases hd'
    free_quiet := by intro _; exact ⟨rfl, rfl, q.2.2.1, q.2.2.2⟩
    live_owned := by
      intro hl
      cases hs with
      | inl hf =>
          have hl' : e.slot = .live := hl
          rw [hf] at hl'
          cases hl'
      | inr hret =>
          have hl' : e.slot = .live := hl
          rw [hret] at hl'
          cases hl'
    closed := by
      intro hi ho _ _
      exact h.closed hi (show e.ownerAlive = false from ho) q.1 q.2.1
    gen_le := h.gen_le
  }

theorem clearGuards_inv (e : Entry) (h : EInv e) : EInv (clearGuards e) := by
  cases hs : (e.slot == .deferred) with
  | true =>
      have hsl : e.slot = .deferred := Slot.eq_of_beq hs
      have shape := h.deferred_shape hsl
      have hc : e.dropCount = 0 := by
        have hc0 := h.count
        rw [shape.2.2.1] at hc0
        exact hc0
      let e' := { e with readers := 0, writer := false }
      have hfin := finishDrop_inv e' (e'.gen == u32Max)
        (show e'.payload = true from shape.2.1)
        (show e'.dropped = false from shape.2.2.1)
        (show e'.dropCount = 0 from hc)
        (show e'.gen ≤ u32Max from h.gen_le)
      rw [clearGuards]
      simp only [hs]
      rw [afterDrop]
      exact hfin
  | false =>
      cases hsl : e.slot with
      | deferred =>
          have hb : (e.slot == .deferred) = true := Slot.beq_of_eq hsl
          rw [hb] at hs
          cases hs
      | live =>
          rw [clearGuards]
          simp only [hs]
          exact silence_live_inv e h hsl
      | free =>
          rw [clearGuards]
          simp only [hs]
          exact silence_quiet_inv e h (Or.inl hsl)
      | retired =>
          rw [clearGuards]
          simp only [hs]
          exact silence_quiet_inv e h (Or.inr hsl)

theorem entry_inv (w : World) (hw : WInv w) (ix : Ix) : EInv (entry w ix) := by
  cases ix with
  | i0 => exact hw.e0
  | i1 => exact hw.e1

theorem setEntry_inv (w : World) (hw : WInv w) (ix : Ix) (e : Entry) (he : EInv e) :
    WInv (setEntry w ix e) := by
  cases ix with
  | i0 =>
      simp only [setEntry]
      exact { e0 := he, e1 := hw.e1 }
  | i1 =>
      simp only [setEntry]
      exact { e0 := hw.e0, e1 := he }

theorem setLocal_inv (w : World) (hw : WInv w) (loc : Loc) (_h : HVal) :
    WInv (setLocal w loc _h) := by
  cases loc with
  | h1 =>
      simp only [setLocal]
      exact { e0 := hw.e0, e1 := hw.e1 }
  | h2 =>
      simp only [setLocal]
      exact { e0 := hw.e0, e1 := hw.e1 }

theorem place_inv (w : World) (hw : WInv w) (ix : Ix) (e : Entry) (he : EInv e) :
    WInv (placeHandle w ix e) := by
  cases ix with
  | i0 =>
      simp only [placeHandle, ixOf]
      exact { e0 := he, e1 := hw.e1 }
  | i1 =>
      simp only [placeHandle, ixOf]
      exact { e0 := hw.e0, e1 := he }

theorem observeGet_inv (w : World) (loc : Loc) (write : Bool) (hw : WInv w) :
    traceInv (observeGet w loc write) := by
  cases hnull : ((getLocal w loc).idx == nullIdx) with
  | true =>
      rw [observeGet, ite_eq_left hnull]
      exact setLocal_inv w hw loc (wipe (getLocal w loc))
  | false =>
      rw [observeGet, ite_eq_right (bool_not_true hnull)]
      cases hdec : decode (getLocal w loc).idx with
      | none =>
          exact setLocal_inv w hw loc (wipe (getLocal w loc))
      | some ix =>
          cases hbad : ((entry w ix).slot != .live || (getLocal w loc).gen != (entry w ix).gen ||
              (getLocal w loc).tyTag != (entry w ix).tyTag) with
          | true =>
              dsimp
              rw [ite_eq_left hbad]
              exact setLocal_inv w hw loc (wipe (getLocal w loc))
          | false =>
              dsimp
              rw [ite_eq_right (bool_not_true hbad)]
              have parts := or3_false hbad
              have hl : (entry w ix).slot = .live := slot_eq_of_ne_false parts.1
              have he := entry_inv w hw ix
              cases write with
              | true =>
                  cases hmutex : ((entry w ix).readers != 0 || (entry w ix).writer) with
                  | true =>
                      rw [ite_eq_left (show (true && true) = true from rfl)]
                      exact hw
                  | false =>
                      rw [ite_eq_right (bool_not_true (show (true && false) = false from rfl))]
                      rw [ite_eq_right (bool_not_true
                        (show (!true && (entry w ix).writer) = false from rfl))]
                      rw [ite_eq_left (Eq.refl true)]
                      have hq := or2_false hmutex
                      have hr : (entry w ix).readers = 0 := nat_eq_of_beq (not_eq_false hq.1)
                      have hwrt : (entry w ix).writer = false := hq.2
                      exact setEntry_inv w hw ix { entry w ix with writer := true }
                        (grantWrite_inv (entry w ix) he hl hr hwrt)
              | false =>
                  rw [ite_eq_right (bool_not_true
                    (show (false && ((entry w ix).readers != 0 || (entry w ix).writer)) = false from rfl))]
                  cases hwrt : (entry w ix).writer with
                  | true =>
                      rw [ite_eq_left (show (!false && true) = true from rfl)]
                      exact hw
                  | false =>
                      rw [ite_eq_right (bool_not_true (show (!false && false) = false from rfl))]
                      rw [ite_eq_right (bool_not_true (Eq.refl false))]
                      have hset := setEntry_inv w hw ix
                        { entry w ix with readers := (entry w ix).readers + 1 }
                        (grantRead_inv (entry w ix) he hl hwrt)
                      dsimp at hset
                      rw [hwrt] at hset
                      exact hset

theorem observeNull_inv (w : World) (loc : Loc) (hw : WInv w) : traceInv (observeNull w loc) := by
  cases hnull : ((getLocal w loc).idx == nullIdx) with
  | true =>
      rw [observeNull, ite_eq_left hnull]
      exact setLocal_inv w hw loc (wipe (getLocal w loc))
  | false =>
      rw [observeNull, ite_eq_right (bool_not_true hnull)]
      cases hdec : decode (getLocal w loc).idx with
      | none =>
          exact setLocal_inv w hw loc (wipe (getLocal w loc))
      | some ix =>
          cases hbad : ((entry w ix).slot != .live || (getLocal w loc).gen != (entry w ix).gen ||
              (getLocal w loc).tyTag != (entry w ix).tyTag) with
          | true =>
              dsimp
              rw [ite_eq_left hbad]
              exact setLocal_inv w hw loc (wipe (getLocal w loc))
          | false =>
              dsimp
              rw [ite_eq_right (bool_not_true hbad)]
              exact hw

theorem stepAlloc_inv (w : World) (ix : Ix) (tag : Nat) (hw : WInv w) :
    traceInv (stepAlloc w ix tag) := by
  simp only [stepAlloc]
  cases hbad : ((entry w ix).slot != .free || (entry w ix).readers != 0 || (entry w ix).writer) with
  | true => exact hw
  | false =>
      have hs : (entry w ix).slot = .free := slot_eq_of_ne_false (or3_false hbad).1
      have hnew := alloc_inv (entry w ix) (entry_inv w hw ix) tag hs
      exact place_inv w hw ix (allocEntry (entry w ix) tag) hnew

theorem stepDropOwner_inv (w : World) (ix : Ix) (hw : WInv w) :
    traceInv (stepDropOwner w ix) := by
  simp only [stepDropOwner]
  have he := entry_inv w hw ix
  cases ho : (!(entry w ix).ownerAlive) with
  | true => exact hw
  | false =>
      have ho' : (entry w ix).ownerAlive = true := not_eq_false ho
      cases hquiet : ((entry w ix).readers == 0 && !(entry w ix).writer) with
      | true =>
          have parts := and2_true hquiet
          have hr : (entry w ix).readers = 0 := nat_eq_of_beq parts.1
          have hwrt : (entry w ix).writer = false := not_eq_true parts.2
          exact setEntry_inv w hw ix (releaseSlot (entry w ix))
            (releaseSlot_inv (entry w ix) he ho' )
      | false =>
          have hg := not_quiet (entry w ix).readers (entry w ix).writer hquiet
          have hl := owner_live (entry w ix) he ho'
          exact setEntry_inv w hw ix (enterDeferred (entry w ix))
            (enterDeferred_inv (entry w ix) he hl hg)

theorem stepReleaseRead_inv (w : World) (ix : Ix) (hw : WInv w) :
    traceInv (stepReleaseRead w ix) := by
  simp only [stepReleaseRead]
  have he := entry_inv w hw ix
  cases hbad : ((entry w ix).readers == 0 || (entry w ix).writer) with
  | true => exact hw
  | false =>
      have parts := or2_false hbad
      have hr : 0 < (entry w ix).readers := nat_pos_of_beq_false parts.1
      have hwrt : (entry w ix).writer = false := parts.2
      exact setEntry_inv w hw ix (releaseReadEntry (entry w ix))
        (releaseRead_inv (entry w ix) he hr hwrt)

theorem stepReleaseWrite_inv (w : World) (ix : Ix) (hw : WInv w) :
    traceInv (stepReleaseWrite w ix) := by
  simp only [stepReleaseWrite]
  have he := entry_inv w hw ix
  cases ho : (!(entry w ix).writer) with
  | true => exact hw
  | false =>
      have hwrt : (entry w ix).writer = true := not_eq_false ho
      exact setEntry_inv w hw ix (releaseWriteEntry (entry w ix))
        (releaseWrite_inv (entry w ix) he hwrt)

theorem stepLexBind_inv (w : World) (hw : WInv w) : traceInv (stepLexBind w) := by
  cases hl : (w.e0.slot != .live) with
  | true =>
      rw [stepLexBind, ite_eq_left hl]
      exact hw
  | false =>
      rw [stepLexBind, ite_eq_right (bool_not_true hl)]
      cases hwrt : w.e0.writer with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right (bool_not_true (Eq.refl false))]
          have hs : w.e0.slot = .live := slot_eq_of_ne_false hl
          have hgrant := grantRead_inv w.e0 hw.e0 hs hwrt
          rw [hwrt] at hgrant
          exact { e0 := hgrant, e1 := hw.e1 }

theorem stepLexRelease_inv (w : World) (hw : WInv w) : traceInv (stepLexRelease w) := by
  simp only [stepLexRelease]
  cases hd : (w.lexDepth == 0) with
  | true => exact hw
  | false =>
      cases hbad : (w.e0.readers == 0 || w.e0.writer) with
      | true => exact hw
      | false =>
          have parts := or2_false hbad
          have hr : 0 < w.e0.readers := nat_pos_of_beq_false parts.1
          have hwrt : w.e0.writer = false := parts.2
          exact {
            e0 := releaseRead_inv w.e0 hw.e0 hr hwrt
            e1 := hw.e1
          }

theorem stepUnlock_inv (w : World) (hw : WInv w) : traceInv (stepUnlock w) := by
  simp only [stepUnlock]
  exact { e0 := clearGuards_inv w.e0 hw.e0, e1 := clearGuards_inv w.e1 hw.e1 }

theorem step_preserves (op : Op) (w : World) (hw : WInv w) :
    match step op w with
    | .ok w' => WInv w'
    | .err _ w' => WInv w' := by
  cases op with
  | allocOwn ix tag =>
      simp only [step]
      exact stepAlloc_inv w ix tag hw
  | snapshot =>
      simp only [step]
      exact { e0 := hw.e0, e1 := hw.e1 }
  | weakExport =>
      simp only [step]
      exact { e0 := hw.e0, e1 := hw.e1 }
  | get loc =>
      simp only [step]
      exact observeGet_inv w loc false hw
  | getMut loc =>
      simp only [step]
      exact observeGet_inv w loc true hw
  | releaseRead ix =>
      simp only [step]
      exact stepReleaseRead_inv w ix hw
  | releaseWrite ix =>
      simp only [step]
      exact stepReleaseWrite_inv w ix hw
  | dropOwner ix =>
      simp only [step]
      exact stepDropOwner_inv w ix hw
  | isNull loc =>
      simp only [step]
      exact observeNull_inv w loc hw
  | lexBind =>
      simp only [step]
      exact stepLexBind_inv w hw
  | lexRelease =>
      simp only [step]
      exact stepLexRelease_inv w hw
  | ownPair =>
      simp only [step, stepOwnOrAssign]
      cases hlock : (w.lockOwner || w.lockPair) with
      | true => exact hw
      | false => exact hw
  | assignOwner =>
      simp only [step, stepOwnOrAssign]
      cases hlock : (w.lockOwner || w.lockPair) with
      | true => exact hw
      | false => exact hw
  | dropPath =>
      simp only [step]
      cases hlock : (w.lockOwner || w.lockPair) with
      | true => exact hw
      | false => exact stepDropOwner_inv w .i0 hw
  | escape =>
      simp only [step, stepEscape]
      cases hd : (w.lexDepth != 0) with
      | true => exact hw
      | false => exact hw
  | enterRcheck =>
      simp only [step]
      exact { e0 := hw.e0, e1 := hw.e1 }
  | leaveRcheck =>
      simp only [step]
      exact { e0 := hw.e0, e1 := hw.e1 }
  | rcheckMut =>
      simp only [step]
      cases hf : w.fence with
      | true => exact hw
      | false => exact hw
  | rcheckEscape =>
      simp only [step]
      cases hf : w.fence with
      | true => exact hw
      | false => exact hw
  | destroyRoot =>
      simp only [step]
      cases hbad : (w.e0.readers != 0 || w.e0.writer || w.lexDepth != 0) with
      | true => exact hw
      | false => exact hw
  | question =>
      simp only [step]
      exact stepUnlock_inv w hw
  | raise =>
      simp only [step]
      exact stepUnlock_inv w hw

theorem run_preserves (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => WInv w'
    | .err _ w' => WInv w' := by
  induction ops generalizing w with
  | nil =>
      simp only [run]
      exact hw
  | cons op rest ih =>
      have hstep := step_preserves op w hw
      cases hs : step op w with
      | err _ w' =>
          simp only [run, hs]
          rw [hs] at hstep
          exact hstep
      | ok w' =>
          simp only [run, hs]
          rw [hs] at hstep
          exact ih w' hstep

theorem einv_guard (e : Entry) (h : EInv e) : guardOk e :=
  ⟨h.guard_live, h.excl_r, h.excl_w⟩

theorem handle_guard_never_dangles (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => guardOk w'.e0 ∧ guardOk w'.e1
    | .err _ w' => guardOk w'.e0 ∧ guardOk w'.e1 := by
  have hrun := run_preserves ops w hw
  cases hr : run ops w with
  | ok w' =>
      have hw' : WInv w' := by
        rw [hr] at hrun
        exact hrun
      exact ⟨einv_guard _ hw'.e0, einv_guard _ hw'.e1⟩
  | err _ w' =>
      have hw' : WInv w' := by
        rw [hr] at hrun
        exact hrun
      exact ⟨einv_guard _ hw'.e0, einv_guard _ hw'.e1⟩

theorem dropCount_le (e : Entry) (h : EInv e) : e.dropCount ≤ 1 := by
  cases hd : e.dropped with
  | false =>
      have hc0 := h.count
      rw [hd] at hc0
      rw [hc0]
      exact Nat.zero_le _
  | true =>
      have hc0 := h.count
      rw [hd] at hc0
      rw [hc0]
      exact Nat.le_refl _

theorem handle_payload_dropped_at_most_once (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => w'.e0.dropCount ≤ 1 ∧ w'.e1.dropCount ≤ 1
    | .err _ w' => w'.e0.dropCount ≤ 1 ∧ w'.e1.dropCount ≤ 1 := by
  have hrun := run_preserves ops w hw
  cases hr : run ops w with
  | ok w' =>
      have hw' : WInv w' := by
        rw [hr] at hrun
        exact hrun
      exact ⟨dropCount_le _ hw'.e0, dropCount_le _ hw'.e1⟩
  | err _ w' =>
      have hw' : WInv w' := by
        rw [hr] at hrun
        exact hrun
      exact ⟨dropCount_le _ hw'.e0, dropCount_le _ hw'.e1⟩

theorem einv_closed_once (e : Entry) (h : EInv e) : closedOnce e := by
  intro hi ho hr hw
  exact (h.closed hi ho hr hw).2

theorem handle_closed_run_exact_once_drop (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => closedOnce w'.e0 ∧ closedOnce w'.e1
    | .err _ w' => closedOnce w'.e0 ∧ closedOnce w'.e1 := by
  have hrun := run_preserves ops w hw
  cases hr : run ops w with
  | ok w' =>
      have hw' : WInv w' := by
        rw [hr] at hrun
        exact hrun
      exact ⟨einv_closed_once _ hw'.e0, einv_closed_once _ hw'.e1⟩
  | err _ w' =>
      have hw' : WInv w' := by
        rw [hr] at hrun
        exact hrun
      exact ⟨einv_closed_once _ hw'.e0, einv_closed_once _ hw'.e1⟩

theorem dropOwner_requires_live_token (w : World) (ix : Ix)
    (hdead : (entry w ix).ownerAlive = false) :
    stepDropOwner w ix = .err .stuck w := by
  simp only [stepDropOwner, hdead]
  rfl

theorem handle_aba_generation_safe (w : World) (loc : Loc) (ix : Ix) (write : Bool)
    (hdec : decode (getLocal w loc).idx = some ix)
    (hnn : (getLocal w loc).idx ≠ nullIdx)
    (hm : (getLocal w loc).gen ≠ (entry w ix).gen) :
    match observeGet w loc write with
    | .err .invalid w' => w'.e0 = w.e0 ∧ w'.e1 = w.e1
    | _ => False := by
  have hnull : ((getLocal w loc).idx == nullIdx) = false := by
    cases hbeq : ((getLocal w loc).idx == nullIdx) with
    | false => rfl
    | true => exact absurd (nat_eq_of_beq hbeq) hnn
  have hgen : ((getLocal w loc).gen != (entry w ix).gen) = true := by
    cases hbeq : ((getLocal w loc).gen == (entry w ix).gen) with
    | false =>
        change (!((getLocal w loc).gen == (entry w ix).gen)) = true
        rw [hbeq]
        rfl
    | true => exact absurd (nat_eq_of_beq hbeq) hm
  have hbad : ((entry w ix).slot != .live || (getLocal w loc).gen != (entry w ix).gen ||
      (getLocal w loc).tyTag != (entry w ix).tyTag) = true := by
    rw [hgen]
    cases ((entry w ix).slot != .live) <;>
      cases ((getLocal w loc).tyTag != (entry w ix).tyTag) <;> rfl
  rw [observeGet, ite_eq_right (bool_not_true hnull)]
  rw [hdec]
  dsimp
  rw [ite_eq_left hbad]
  cases loc <;> exact ⟨rfl, rfl⟩

/-! ### 词法路径锁 -/

structure LexSync (w : World) : Prop where
  readers_depth : w.e0.readers = w.lexDepth
  depth_locks : 0 < w.lexDepth ↔ (w.lockPair = true ∧ w.lockOwner = true)
  no_writer : w.e0.writer = false
  no_weak : w.weakExported = false
  locks_eq : w.lockPair = w.lockOwner
  not_def : w.e0.slot ≠ .deferred
  inv : EInv w.e0

theorem locks_down (w : World) (hs : LexSync w) (hd : w.lexDepth = 0) :
    w.lockPair = false ∧ w.lockOwner = false := by
  have hnot : ¬ (0 < w.lexDepth) := by
    rw [hd]
    exact Nat.not_lt_zero _
  have hboth : ¬ (w.lockPair = true ∧ w.lockOwner = true) := by
    intro hb
    exact hnot (hs.depth_locks.2 hb)
  cases hp : w.lockPair <;> cases ho : w.lockOwner
  · exact ⟨rfl, rfl⟩
  · have heq := hs.locks_eq
    rw [hp, ho] at heq
    cases heq
  · have heq := hs.locks_eq
    rw [hp, ho] at heq
    cases heq
  · exact absurd ⟨hp, ho⟩ hboth

theorem lex_step (op : Op) (w : World) (hs : LexSync w) (hop : isLex op = true) :
    match step op w with
    | .ok w' => LexSync w'
    | .err _ w' => LexSync w' := by
  cases op with
  | allocOwn ix tag =>
      cases ix with
      | i1 =>
          simp only [isLex] at hop
          cases hop
      | i0 =>
          cases hbad : (w.e0.slot != .free || w.e0.readers != 0 || w.e0.writer) with
          | true =>
              rw [step, stepAlloc]
              rw (config := { transparency := .default }) [ite_eq_left hbad]
              exact hs
          | false =>
              rw [step, stepAlloc]
              rw (config := { transparency := .default }) [ite_eq_right (bool_not_true hbad)]
              have parts := or3_false hbad
              have hslot : w.e0.slot = .free := slot_eq_of_ne_false parts.1
              have hr : w.e0.readers = 0 := nat_eq_of_beq (not_eq_false parts.2.1)
              have hd : w.lexDepth = 0 := by
                have hrd := hs.readers_depth
                rw [hr] at hrd
                exact hrd.symm
              have hl := locks_down w hs hd
              have hnew := alloc_inv w.e0 hs.inv tag hslot
              refine {
                readers_depth := by
                  simp only [placeHandle, allocEntry, hd]
                depth_locks := by
                  simp only [placeHandle]
                  rw [hd]
                  refine Iff.intro ?_ ?_
                  · intro hp
                    exact absurd hp (Nat.not_lt_zero _)
                  · intro hb
                    rw [hl.1] at hb
                    cases hb.1
                no_writer := by
                  simp only [placeHandle, allocEntry]
                no_weak := by
                  simp only [placeHandle]
                  exact hs.no_weak
                locks_eq := by
                  simp only [placeHandle]
                  rw [hl.1, hl.2]
                not_def := by
                  intro h
                  simp only [placeHandle, allocEntry] at h
                  cases h
                inv := by
                  simp only [placeHandle]
                  exact hnew
              }
  | lexBind =>
      cases hlive : (w.e0.slot != .live) with
      | true =>
          rw [step, stepLexBind, ite_eq_left hlive]
          exact hs
      | false =>
          rw [step, stepLexBind, ite_eq_right (bool_not_true hlive)]
          have hslot : w.e0.slot = .live := slot_eq_of_ne_false hlive
          cases hw : w.e0.writer with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              exact hs
          | false =>
              rw [ite_eq_right (bool_not_true (Eq.refl false))]
              have hgrant := grantRead_inv w.e0 hs.inv hslot hw
              rw [hw] at hgrant
              refine {
                readers_depth := by
                  rw [hs.readers_depth]
                depth_locks := by
                  refine Iff.intro ?_ ?_
                  · intro _; exact ⟨rfl, rfl⟩
                  · intro _; exact Nat.succ_pos _
                no_writer := rfl
                no_weak := hs.no_weak
                locks_eq := rfl
                not_def := by
                  intro h
                  have h' : w.e0.slot = .deferred := h
                  rw [hslot] at h'
                  cases h'
                inv := hgrant
              }
  | lexRelease =>
      simp only [step, stepLexRelease]
      cases hd0 : (w.lexDepth == 0) with
      | true => exact hs
      | false =>
          have hpos : 0 < w.lexDepth := nat_pos_of_beq_false hd0
          have hrpos : 0 < w.e0.readers := by
            rw [hs.readers_depth]
            exact hpos
          have hslot : w.e0.slot = .live := by
            cases (hs.inv.guard_live (Or.inl hrpos)).1 with
            | inl h => exact h
            | inr h => exact absurd h hs.not_def
          have hbad : (w.e0.readers == 0 || w.e0.writer) = false := by
            rw [nat_beq_zero_false hrpos, hs.no_writer]
            rfl
          have hrel := releaseRead_live_eq w.e0 hslot hs.no_writer
          simp only [hbad, hrel]
          refine {
            readers_depth := by
              rw [hs.readers_depth]
            depth_locks := by
              have hiff := bne_zero_iff (w.lexDepth - 1)
              refine Iff.intro ?_ ?_
              · intro hp
                have ht : ((w.lexDepth - 1) != 0) = true := hiff.2 hp
                exact ⟨ht, ht⟩
              · intro hb
                exact hiff.1 hb.1
            no_writer := hs.no_writer
            no_weak := hs.no_weak
            locks_eq := rfl
            not_def := by
              intro h
              have h' : w.e0.slot = .deferred := h
              rw [hslot] at h'
              cases h'
            inv := decr_inv w.e0 hs.inv hs.no_writer hrpos (Or.inl hslot)
          }
  | ownPair =>
      simp only [step, stepOwnOrAssign]
      cases hlock : (w.lockOwner || w.lockPair) with
      | true => exact hs
      | false => exact hs
  | assignOwner =>
      simp only [step, stepOwnOrAssign]
      cases hlock : (w.lockOwner || w.lockPair) with
      | true => exact hs
      | false => exact hs
  | dropPath =>
      cases hlock : (w.lockOwner || w.lockPair) with
      | true =>
          rw [step, ite_eq_left hlock]
          exact hs
      | false =>
          rw [step, ite_eq_right (bool_not_true hlock)]
          have hd0 : w.lexDepth = 0 := by
            cases hdepth : w.lexDepth with
            | zero => rfl
            | succ n =>
                have hp : 0 < w.lexDepth := by
                  rw [hdepth]
                  exact Nat.succ_pos n
                have hlocks := hs.depth_locks.1 hp
                have ht : (w.lockOwner || w.lockPair) = true := by
                  rw [hlocks.1, hlocks.2]
                  rfl
                rw [ht] at hlock
                cases hlock
          have hl := locks_down w hs hd0
          have hr : w.e0.readers = 0 := by
            have hrd := hs.readers_depth
            rw [hd0] at hrd
            exact hrd
          cases ho : (!w.e0.ownerAlive) with
          | true =>
              rw [stepDropOwner]
              rw (config := { transparency := .default }) [ite_eq_left ho]
              exact hs
          | false =>
              rw [stepDropOwner]
              rw (config := { transparency := .default }) [ite_eq_right (bool_not_true ho)]
              have ho' : w.e0.ownerAlive = true := not_eq_false ho
              have hquiet : (w.e0.readers == 0 && !w.e0.writer) = true := by
                have hz : (w.e0.readers == 0) = true := by rw [hr]; rfl
                have hw0 : (!w.e0.writer) = true := by rw [hs.no_writer]; rfl
                rw [hz, hw0]
                rfl
              rw (config := { transparency := .default }) [ite_eq_left hquiet]
              have hinv := releaseSlot_inv w.e0 hs.inv ho'
              have hsot := finishDrop_slot
                { w.e0 with gen := satInc w.e0.gen, ownerAlive := false } (w.e0.gen == u32Max)
              have hsot' : (releaseSlot w.e0).slot = .free ∨ (releaseSlot w.e0).slot = .retired := by
                rw [releaseSlot]
                exact hsot
              have hq := hinv.free_quiet hsot'
              refine {
                readers_depth := by
                  simp only [setEntry, entry]
                  rw [hq.1, hd0]
                depth_locks := by
                  simp only [setEntry]
                  rw [hd0]
                  refine Iff.intro ?_ ?_
                  · intro hp
                    exact absurd hp (Nat.not_lt_zero _)
                  · intro hb
                    rw [hl.1] at hb
                    cases hb.1
                no_writer := by
                  simp only [setEntry]
                  exact hq.2.1
                no_weak := by
                  simp only [setEntry]
                  exact hs.no_weak
                locks_eq := by
                  simp only [setEntry]
                  rw [hl.1, hl.2]
                not_def := by
                  intro hd
                  have hd' : (releaseSlot w.e0).slot = .deferred := hd
                  cases hsot' with
                  | inl h => rw [h] at hd'; cases hd'
                  | inr h => rw [h] at hd'; cases hd'
                inv := by
                  simp only [setEntry]
                  exact hinv
              }
  | escape =>
      simp only [step, stepEscape]
      cases hd : (w.lexDepth != 0) with
      | true => exact hs
      | false => exact hs
  | snapshot =>
      simp only [isLex] at hop
      cases hop
  | weakExport =>
      simp only [isLex] at hop
      cases hop
  | get _ =>
      simp only [isLex] at hop
      cases hop
  | getMut _ =>
      simp only [isLex] at hop
      cases hop
  | releaseRead _ =>
      simp only [isLex] at hop
      cases hop
  | releaseWrite _ =>
      simp only [isLex] at hop
      cases hop
  | dropOwner _ =>
      simp only [isLex] at hop
      cases hop
  | isNull _ =>
      simp only [isLex] at hop
      cases hop
  | enterRcheck =>
      simp only [isLex] at hop
      cases hop
  | leaveRcheck =>
      simp only [isLex] at hop
      cases hop
  | rcheckMut =>
      simp only [isLex] at hop
      cases hop
  | rcheckEscape =>
      simp only [isLex] at hop
      cases hop
  | destroyRoot =>
      simp only [isLex] at hop
      cases hop
  | question =>
      simp only [isLex] at hop
      cases hop
  | raise =>
      simp only [isLex] at hop
      cases hop

theorem run_lex (ops : List Op) (w : World) (hs : LexSync w) (hops : ops.all isLex = true) :
    match run ops w with
    | .ok w' => LexSync w'
    | .err _ w' => LexSync w' := by
  induction ops generalizing w with
  | nil =>
      simp only [run]
      exact hs
  | cons op rest ih =>
      have hsplit : isLex op = true ∧ rest.all isLex = true := by
        simpa [Bool.and_eq_true] using hops
      have hstep := lex_step op w hs hsplit.1
      cases hst : step op w with
      | err _ w' =>
          simp only [run, hst]
          rw [hst] at hstep
          exact hstep
      | ok w' =>
          simp only [run, hst]
          rw [hst] at hstep
          exact ih w' hstep hsplit.2

theorem owner_path_lock_eliminates_deferred (ops : List Op) (w : World)
    (hs : LexSync w) (hops : ops.all isLex = true) :
    match run ops w with
    | .ok w' => w'.e0.slot ≠ .deferred
    | .err _ w' => w'.e0.slot ≠ .deferred := by
  have hrun := run_lex ops w hs hops
  cases hr : run ops w with
  | ok w' =>
      have hsync : LexSync w' := by
        rw [hr] at hrun
        exact hrun
      exact hsync.not_def
  | err _ w' =>
      have hsync : LexSync w' := by
        rw [hr] at hrun
        exact hrun
      exact hsync.not_def

/-! ### 代际失配与 C15 的可执行场景 -/

def abaScenario : Bool :=
  match run [.allocOwn .i0 1, .snapshot, .dropOwner .i0, .allocOwn .i0 7, .get .h2] init with
  | .err .invalid w =>
      w.e0.slot == .live && w.e0.gen == 1 && w.e0.tyTag == 7 && w.e0.dropCount == 0 &&
        w.h1.gen == 1 && w.h2.gen == 0 && w.h2.idx == nullIdx
  | _ => false

def abaMutScenario : Bool :=
  match run [.allocOwn .i0 1, .snapshot, .dropOwner .i0, .allocOwn .i0 7, .getMut .h2] init with
  | .err .invalid w => w.e0.slot == .live && w.e0.gen == 1 && w.e0.dropCount == 0 && w.h2.gen == 0
  | _ => false

def c15Scenario : Bool :=
  match run [.allocOwn .i0 1, .snapshot, .dropOwner .i0, .get .h1] init with
  | .err .invalid w =>
      w.h1.idx == nullIdx && w.h2.idx == 0 && w.h2.gen == 0 && w.h2.tyTag == 1 &&
        w.e0.dropCount == 1 && w.e0.slot == .free && w.e1 == emptyEntry &&
        match step (.get .h2) w with
        | .err .invalid wg =>
            wg.e0 == w.e0 && wg.e1 == w.e1 &&
              match step (.getMut .h2) w with
              | .err .invalid wm =>
                  wm.e0 == w.e0 && wm.e1 == w.e1 &&
                    match step (.isNull .h2) w with
                    | .err .invalid wn =>
                        wn.e0 == w.e0 && wn.e1 == w.e1 &&
                          match step (.isNull .h1) w with
                          | .err .invalid wh => wh.e0 == w.e0 && wh.h2 == w.h2
                          | _ => false
                    | _ => false
              | _ => false
        | _ => false
  | _ => false

theorem c15_writeback_observational_equiv : c15Scenario = true := rfl

/-! ### P20-R3 与 `@safe` -/

structure OwnOpt where
  occupied : Bool
  narrowed : Bool
  deriving DecidableEq, BEq, Repr

def takeOwn (o : OwnOpt) : OwnOpt :=
  if o.occupied then { o with occupied := false } else o

inductive NarrowAct where
  | own
  | mutAssign
  | weak
  | get
  deriving DecidableEq, BEq, Repr

def narrowAct (o : OwnOpt) : NarrowAct → Option HErr
  | .own | .mutAssign => if o.narrowed then some .E0202 else none
  | .weak | .get => if o.narrowed && o.occupied then none else some .stuck

def rcheckEscapeSafe (_safe : Bool) (w : World) : Trace :=
  if w.fence then .err .E0227 w else .err .stuck w

def weakNullIsBool (idx : Nat) : Bool :=
  idx != nullIdx

def liveMax : World :=
  { init with
    e0 := { emptyEntry with
      slot := .live
      gen := u32Max
      tyTag := 1
      payload := true
      ownerAlive := true
      inst := 1 } }

def f2Probes : List (String × Bool) := [
  ("bindRead dropOwner bindRead = Invalid",
    match run [.allocOwn .i0 1, .get .h1, .dropOwner .i0, .get .h1] init with
    | .err .invalid w =>
        w.e0.slot == .deferred && w.e0.gen == 1 && w.e0.dropCount == 0 &&
          w.e0.payload == true && w.e0.dropped == false && w.h1.idx == nullIdx
    | _ => false),
  ("get then getMut = Borrowed",
    match run [.allocOwn .i0 1, .get .h1, .getMut .h1] init with
    | .err .borrowed w => w.e0.readers == 1 && w.e0.writer == false && w.e0.slot == .live
    | _ => false),
  ("getMut then get = Borrowed",
    match run [.allocOwn .i0 1, .getMut .h1, .get .h1] init with
    | .err .borrowed w => w.e0.writer == true && w.e0.readers == 0 && w.e0.slot == .live
    | _ => false),
  ("aba realloc blocks old handle", abaScenario),
  ("aba old getMut also invalid", abaMutScenario),
  ("zero-guard drop frees once",
    match run [.allocOwn .i0 1, .dropOwner .i0] init with
    | .ok w =>
        w.e0.slot == .free && w.e0.gen == 1 && w.e0.dropCount == 1 &&
          w.e0.ownerAlive == false && w.e0.payload == false && w.e0.slot != .deferred
    | _ => false),
  ("second dropOwner stuck keeps count",
    match run [.allocOwn .i0 1, .dropOwner .i0, .dropOwner .i0] init with
    | .err .stuck w => w.e0.dropCount == 1 && w.e0.gen == 1 && w.e0.slot == .free
    | _ => false),
  ("gen u32Max retires and stays retired",
    match step (.dropOwner .i0) liveMax with
    | .ok w =>
        w.e0.slot == .retired && w.e0.gen == u32Max && w.e0.dropCount == 1 &&
          w.e0.payload == false &&
          match step (.allocOwn .i0 3) w with
          | .err .stuck w2 => w2.e0.slot == .retired && w2.e0.gen == u32Max
          | _ => false
    | _ => false),
  ("lex drop while guard = E0202",
    match run [.allocOwn .i0 1, .lexBind, .dropPath] init with
    | .err .E0202 w => w.e0.slot == .live && w.e0.readers == 1 && w.e0.dropCount == 0
    | _ => false),
  ("lex own while guard = E0202",
    match run [.allocOwn .i0 1, .lexBind, .ownPair] init with
    | .err .E0202 w => w.e0.slot == .live && w.e0.readers == 1
    | _ => false),
  ("lex assign while guard = E0202",
    match run [.allocOwn .i0 1, .lexBind, .assignOwner] init with
    | .err .E0202 w => w.e0.slot == .live && w.lockOwner == true && w.lockPair == true
    | _ => false),
  ("lex escape = E0202",
    match run [.allocOwn .i0 1, .lexBind, .escape] init with
    | .err .E0202 w => w.e0.readers == 1 && w.lexDepth == 1 && w.e0.slot == .live
    | _ => false),
  ("lex release then drop frees once",
    match run [.allocOwn .i0 1, .lexBind, .lexRelease, .dropPath] init with
    | .ok w => w.e0.slot == .free && w.e0.dropCount == 1 && w.e0.slot != .deferred && w.lexDepth == 0
    | _ => false),
  ("dyn drop while guard defers",
    match run [.allocOwn .i0 1, .get .h1, .dropOwner .i0] init with
    | .ok w =>
        w.e0.slot == .deferred && w.e0.destroyNoted == true && w.e0.dropped == false &&
          w.e0.payload == true && w.e0.gen == 1
    | _ => false),
  ("dyn release drops deferred once",
    match run [.allocOwn .i0 1, .get .h1, .dropOwner .i0, .releaseRead .i0] init with
    | .ok w => w.e0.slot == .free && w.e0.dropped == true && w.e0.dropCount == 1 && w.e0.readers == 0
    | _ => false),
  ("question drops deferred once",
    match run [.allocOwn .i0 1, .get .h1, .dropOwner .i0, .question] init with
    | .ok w => w.e0.dropped == true && w.e0.dropCount == 1 && w.e0.readers == 0 && w.e0.slot == .free
    | _ => false),
  ("raise drops deferred once",
    match run [.allocOwn .i0 1, .get .h1, .get .h1, .dropOwner .i0, .raise] init with
    | .ok w => w.e0.dropped == true && w.e0.dropCount == 1 && w.e0.readers == 0
    | _ => false),
  ("dyn escape keeps guard",
    match run [.allocOwn .i0 1, .get .h1, .escape] init with
    | .ok w => w.e0.readers == 1 && w.e0.payload == true && w.e0.dropped == false && w.e0.slot == .live
    | _ => false),
  ("rcheck mut = E0326",
    match run [.enterRcheck, .rcheckMut] init with
    | .err .E0326 _ => true
    | _ => false),
  ("rcheck escape = E0227",
    match run [.enterRcheck, .rcheckEscape] init with
    | .err .E0227 _ => true
    | _ => false),
  ("@safe does not exempt E0227",
    match rcheckEscapeSafe true { init with fence := true } with
    | .err .E0227 _ => true
    | _ => false),
  ("destroy while borrowed = RUNTIME_BORROW_VIOLATION",
    match run [.allocOwn .i0 1, .get .h1, .destroyRoot] init with
    | .err .runtimeBorrowViolation _ => true
    | _ => false),
  ("c15 h1 h2 observational invalid", c15Scenario),
  ("weak bit stays true before isNull",
    match run [.allocOwn .i0 1, .snapshot, .dropOwner .i0] init with
    | .ok w =>
        weakNullIsBool w.h2.idx == true &&
          match step (.isNull .h2) w with
          | .err .invalid _ => true
          | _ => false
    | _ => false),
  ("P20-R3 take empty is noop",
    takeOwn { occupied := false, narrowed := false } ==
      { occupied := false, narrowed := false }),
  ("P20-R3 take occupied clears",
    takeOwn { occupied := true, narrowed := true } ==
      { occupied := false, narrowed := true }),
  ("P20-R3 narrow own = E0202",
    narrowAct { occupied := true, narrowed := true } .own == some .E0202),
  ("P20-R3 narrow get ok",
    narrowAct { occupied := true, narrowed := true } .get == none),
  ("weak null is boolean",
    weakNullIsBool nullIdx == false && weakNullIsBool 0 == true)
]

def requiredF2 : List String := [
  "bindRead dropOwner bindRead = Invalid",
  "get then getMut = Borrowed",
  "getMut then get = Borrowed",
  "aba realloc blocks old handle",
  "gen u32Max retires and stays retired",
  "c15 h1 h2 observational invalid"
]

def probeHas (ps : List (String × Bool)) (name : String) : Bool :=
  ps.any (fun p => p.1 == name && p.2)

theorem requiredF2_present : requiredF2.all (probeHas f2Probes) = true := rfl

theorem f2Probes_ok : f2Probes.all (fun p => p.2) = true := rfl

end JennyCore.HandleBorrow
