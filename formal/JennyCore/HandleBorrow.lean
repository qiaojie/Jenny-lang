/-
  JennyCore/HandleBorrow.lean — F2

  统一句柄表槽（Live | Deferred | Retired）、代际饱和退役、
  C15 弱柄写回、主柄词法路径锁、Deferred 延迟析构、rcheck 围栏、
  `?` / `raise` 把 guard 深度一次清零（同质 guard 的 LIFO 与“末次归还才析构”同观测）。
-/

namespace JennyCore.HandleBorrow

def u32Max : Nat := 4294967295
def nullIdx : Nat := 4294967295

def satInc (g : Nat) : Nat :=
  if u32Max ≤ g then u32Max else g + 1

inductive Slot where
  | live
  | deferred
  | retired
  deriving DecidableEq, BEq, Repr, Inhabited

inductive Mode where
  | strict
  | lax
  deriving DecidableEq, BEq, Repr

inductive Op where
  | bindLex
  | bindDyn
  | release
  | dropOwner
  | retEscape
  | question
  | raise
  | enterRcheck
  | leaveRcheck
  | rcheckMut
  | rcheckEscape
  | destroyRoot
  deriving DecidableEq, BEq, Repr

inductive HErr where
  | E0202
  | E0326
  | E0227
  | runtimeBorrowViolation
  | stuck
  deriving DecidableEq, BEq, Repr

structure HSt where
  slot : Slot
  gen : Nat
  guardDepth : Nat
  payload : Bool
  dropped : Bool
  dropCount : Nat
  owner : Bool
  locked : Bool
  destroyNoted : Bool
  writer : Bool
  readers : Nat
  fence : Bool
  deriving DecidableEq, Repr, Inhabited

inductive Trace where
  | ok (s : HSt)
  | err (e : HErr) (s : HSt)
  deriving DecidableEq, Repr

def init : HSt where
  slot := .live
  gen := 0
  guardDepth := 0
  payload := true
  dropped := false
  dropCount := 0
  owner := true
  locked := false
  destroyNoted := false
  writer := false
  readers := 0
  fence := false

def guardInv (s : HSt) : Prop :=
  0 < s.guardDepth → s.payload = true ∧ s.dropped = false

def countInv (s : HSt) : Prop :=
  s.dropCount = (if s.dropped then 1 else 0)

def doDrop (s : HSt) : HSt :=
  if s.dropped || !s.payload then s
  else
    { s with payload := false, dropped := true, dropCount := s.dropCount + 1,
             slot := .retired, owner := false }

def release1 (s : HSt) : HSt :=
  if s.guardDepth == 0 then s
  else if s.guardDepth - 1 == 0 && s.slot == .deferred then
    doDrop { s with guardDepth := 0, readers := 0, locked := false }
  else
    { s with
      guardDepth := s.guardDepth - 1
      readers := s.readers - 1
      locked := if s.guardDepth - 1 == 0 then false else s.locked }

def unlockAll (s : HSt) : HSt :=
  let cleared := { s with guardDepth := 0, readers := 0, locked := false, writer := false }
  if cleared.slot == .deferred then doDrop cleared else cleared

def step (mode : Mode) (op : Op) (s : HSt) : Trace :=
  match op with
  | .bindLex =>
      if s.slot != .live || !s.payload || s.dropped || s.writer then .err .stuck s
      else .ok { s with
        guardDepth := s.guardDepth + 1
        readers := s.readers + 1
        locked := mode == .strict || s.locked }
  | .bindDyn =>
      if s.slot == .retired || !s.payload || s.dropped || s.writer then .err .stuck s
      else .ok { s with guardDepth := s.guardDepth + 1, readers := s.readers + 1 }
  | .release =>
      if s.guardDepth == 0 then .err .stuck s else .ok (release1 s)
  | .dropOwner =>
      if mode == .strict && (s.locked || s.guardDepth != 0) then .err .E0202 s
      else if s.guardDepth != 0 then
        .ok { s with slot := .deferred, owner := false, gen := satInc s.gen,
                     destroyNoted := true }
      else
        .ok (doDrop { s with gen := satInc s.gen })
  | .retEscape =>
      if s.guardDepth != 0 && mode == .strict && s.locked then .err .E0202 s else .ok s
  | .question | .raise =>
      .ok (unlockAll s)
  | .enterRcheck => .ok { s with fence := true }
  | .leaveRcheck => .ok { s with fence := false }
  | .rcheckMut => if s.fence then .err .E0326 s else .err .stuck s
  | .rcheckEscape => if s.fence then .err .E0227 s else .err .stuck s
  | .destroyRoot =>
      if s.readers != 0 || s.writer || s.guardDepth != 0 then
        .err .runtimeBorrowViolation s
      else .ok (doDrop s)

def run (mode : Mode) : List Op → HSt → Trace
  | [], s => .ok s
  | op :: rest, s =>
      match step mode op s with
      | .err e s' => .err e s'
      | .ok s' => run mode rest s'

theorem satInc_cap (g : Nat) (h : u32Max ≤ g) : satInc g = u32Max := by
  simp [satInc, h]

theorem satInc_step (g : Nat) (h : g < u32Max) : satInc g = g + 1 := by
  have hle : ¬ u32Max ≤ g := Nat.not_le_of_gt h
  simp [satInc, hle]

theorem doDrop_count (s : HSt) (h : countInv s) : countInv (doDrop s) := by
  simp only [countInv] at h
  cases hd : s.dropped <;> cases hp : s.payload <;>
    simp [doDrop, countInv, hd, hp, h, Bool.not_true, Bool.not_false]

theorem doDrop_guard_when_empty (s : HSt) (hz : s.guardDepth = 0) : guardInv (doDrop s) := by
  intro hlt
  cases hd : s.dropped <;> cases hp : s.payload <;>
    simp [doDrop, hd, hp, hz] at hlt

theorem release1_guard (s : HSt) (hg : guardInv s) : guardInv (release1 s) := by
  cases hz : s.guardDepth == 0 with
  | true =>
      simp [release1, hz, hg]
  | false =>
      cases hdef : (s.guardDepth - 1 == 0 && s.slot == .deferred) with
      | true =>
          simp [release1, hz, hdef]
          exact doDrop_guard_when_empty _ rfl
      | false =>
          simp [release1, hz, hdef, guardInv]
          intro hlt
          have hpos : 0 < s.guardDepth := by
            have hne : s.guardDepth ≠ 0 := by
              intro eq
              simp [eq] at hz
            exact Nat.pos_of_ne_zero hne
          exact hg hpos

theorem release1_count (s : HSt) (hc : countInv s) : countInv (release1 s) := by
  cases hz : s.guardDepth == 0 with
  | true => simp [release1, hz, hc]
  | false =>
      cases hdef : (s.guardDepth - 1 == 0 && s.slot == .deferred) with
      | true =>
          simp [release1, hz, hdef]
          exact doDrop_count { s with guardDepth := 0, readers := 0, locked := false }
            (by simpa [countInv] using hc)
      | false =>
          simp only [release1, hz, hdef]
          exact hc

theorem unlockAll_guard (s : HSt) : guardInv (unlockAll s) := by
  cases hs : s.slot == .deferred with
  | true =>
      simp [unlockAll, hs]
      exact doDrop_guard_when_empty _ rfl
  | false =>
      intro hlt
      simp [unlockAll, hs] at hlt

theorem unlockAll_count (s : HSt) (hc : countInv s) : countInv (unlockAll s) := by
  cases hs : s.slot == .deferred with
  | true =>
      simp [unlockAll, hs]
      exact doDrop_count _ (by simpa [countInv] using hc)
  | false =>
      simp only [unlockAll, hs]
      exact hc

theorem step_guard (mode : Mode) (op : Op) (s : HSt) (hg : guardInv s) :
    match step mode op s with
    | .ok s' => guardInv s'
    | .err _ s' => guardInv s' := by
  cases op with
  | bindLex =>
      cases hbad : (s.slot != .live || !s.payload || s.dropped || s.writer) with
      | true =>
          dsimp [step]; rw [hbad]; exact hg
      | false =>
          have hbad' := hbad
          simp only [Bool.or_eq_false_iff] at hbad'
          have hdr : s.dropped = false := hbad'.1.2
          have hnot : (!s.payload) = false := hbad'.1.1.2
          cases hp : s.payload with
          | false => simp [hp] at hnot
          | true =>
              dsimp [step]; rw [hbad]
              intro _
              exact ⟨hp, hdr⟩
  | bindDyn =>
      cases hbad : (s.slot == .retired || !s.payload || s.dropped || s.writer) with
      | true =>
          dsimp [step]; rw [hbad]; exact hg
      | false =>
          have hbad' := hbad
          simp only [Bool.or_eq_false_iff] at hbad'
          have hdr : s.dropped = false := hbad'.1.2
          have hnot : (!s.payload) = false := hbad'.1.1.2
          cases hp : s.payload with
          | false => simp [hp] at hnot
          | true =>
              dsimp [step]; rw [hbad]
              intro _
              exact ⟨hp, hdr⟩
  | release =>
      cases hz : s.guardDepth == 0 with
      | true =>
          dsimp [step]; rw [hz]; exact hg
      | false =>
          dsimp [step]; rw [hz]; exact release1_guard s hg
  | dropOwner =>
      cases hlock : (mode == .strict && (s.locked || s.guardDepth != 0)) with
      | true =>
          dsimp [step]; rw [hlock]; exact hg
      | false =>
          cases hdepth : s.guardDepth != 0 with
          | true =>
              dsimp [step]; rw [hlock, hdepth]
              intro hlt
              exact hg hlt
          | false =>
              have hz : s.guardDepth = 0 := by
                cases hd : s.guardDepth with
                | zero => rfl
                | succ n => simp [hd] at hdepth
              dsimp [step]; rw [hlock, hdepth]
              exact doDrop_guard_when_empty { s with gen := satInc s.gen } hz
  | retEscape =>
      cases he : (s.guardDepth != 0 && mode == .strict && s.locked) with
      | true => dsimp [step]; rw [he]; exact hg
      | false => dsimp [step]; rw [he]; exact hg
  | question =>
      dsimp [step]; exact unlockAll_guard s
  | raise =>
      dsimp [step]; exact unlockAll_guard s
  | enterRcheck =>
      dsimp [step]; intro hlt; exact hg hlt
  | leaveRcheck =>
      dsimp [step]; intro hlt; exact hg hlt
  | rcheckMut =>
      cases hf : s.fence with
      | true => dsimp [step]; rw [hf]; exact hg
      | false => dsimp [step]; rw [hf]; exact hg
  | rcheckEscape =>
      cases hf : s.fence with
      | true => dsimp [step]; rw [hf]; exact hg
      | false => dsimp [step]; rw [hf]; exact hg
  | destroyRoot =>
      cases hbad : (s.readers != 0 || s.writer || s.guardDepth != 0) with
      | true =>
          dsimp [step]; rw [hbad]; exact hg
      | false =>
          have hz : s.guardDepth = 0 := by
            cases hd : s.guardDepth with
            | zero => rfl
            | succ n => simp [hd] at hbad
          dsimp [step]; rw [hbad]
          exact doDrop_guard_when_empty s hz

theorem step_count (mode : Mode) (op : Op) (s : HSt) (hc : countInv s) :
    match step mode op s with
    | .ok s' => countInv s'
    | .err _ s' => countInv s' := by
  cases op with
  | bindLex =>
      cases hbad : (s.slot != .live || !s.payload || s.dropped || s.writer) with
      | true => dsimp [step]; rw [hbad]; exact hc
      | false => dsimp [step]; rw [hbad]; exact hc
  | bindDyn =>
      cases hbad : (s.slot == .retired || !s.payload || s.dropped || s.writer) with
      | true => dsimp [step]; rw [hbad]; exact hc
      | false => dsimp [step]; rw [hbad]; exact hc
  | release =>
      cases hz : s.guardDepth == 0 with
      | true => dsimp [step]; rw [hz]; exact hc
      | false => dsimp [step]; rw [hz]; exact release1_count s hc
  | dropOwner =>
      cases hlock : (mode == .strict && (s.locked || s.guardDepth != 0)) with
      | true => dsimp [step]; rw [hlock]; exact hc
      | false =>
          cases hdepth : s.guardDepth != 0 with
          | true => dsimp [step]; rw [hlock, hdepth]; exact hc
          | false =>
              dsimp [step]; rw [hlock, hdepth]
              exact doDrop_count { s with gen := satInc s.gen } (by simpa [countInv] using hc)
  | retEscape =>
      cases he : (s.guardDepth != 0 && mode == .strict && s.locked) with
      | true => dsimp [step]; rw [he]; exact hc
      | false => dsimp [step]; rw [he]; exact hc
  | question =>
      dsimp [step]; exact unlockAll_count s hc
  | raise =>
      dsimp [step]; exact unlockAll_count s hc
  | enterRcheck =>
      dsimp [step]; exact hc
  | leaveRcheck =>
      dsimp [step]; exact hc
  | rcheckMut =>
      cases hf : s.fence with
      | true => dsimp [step]; rw [hf]; exact hc
      | false => dsimp [step]; rw [hf]; exact hc
  | rcheckEscape =>
      cases hf : s.fence with
      | true => dsimp [step]; rw [hf]; exact hc
      | false => dsimp [step]; rw [hf]; exact hc
  | destroyRoot =>
      cases hbad : (s.readers != 0 || s.writer || s.guardDepth != 0) with
      | true => dsimp [step]; rw [hbad]; exact hc
      | false =>
          dsimp [step]; rw [hbad]
          exact doDrop_count s hc

theorem run_guard (mode : Mode) (ops : List Op) (s : HSt) (hg : guardInv s) :
    match run mode ops s with
    | .ok s' => guardInv s'
    | .err _ s' => guardInv s' := by
  induction ops generalizing s with
  | nil => simpa [run] using hg
  | cons op rest ih =>
      have hstep := step_guard mode op s hg
      cases hs : step mode op s with
      | err e s' =>
          simp [run, hs]
          simpa [hs] using hstep
      | ok s' =>
          simp [run, hs]
          exact ih s' (by simpa [hs] using hstep)

theorem run_count (mode : Mode) (ops : List Op) (s : HSt) (hc : countInv s) :
    match run mode ops s with
    | .ok s' => countInv s'
    | .err _ s' => countInv s' := by
  induction ops generalizing s with
  | nil => simpa [run] using hc
  | cons op rest ih =>
      have hstep := step_count mode op s hc
      cases hs : step mode op s with
      | err e s' =>
          simp [run, hs]
          simpa [hs] using hstep
      | ok s' =>
          simp [run, hs]
          exact ih s' (by simpa [hs] using hstep)

theorem init_guard : guardInv init := by
  intro h
  simp [init] at h

theorem init_count : countInv init := by
  simp [countInv, init]

theorem count_le_one (s : HSt) (h : countInv s) : s.dropCount ≤ 1 := by
  simp only [countInv] at h
  cases hd : s.dropped with
  | false =>
      have : s.dropCount = 0 := by simpa [hd] using h
      simp [this]
  | true =>
      have : s.dropCount = 1 := by simpa [hd] using h
      simp [this]

theorem handle_guard_never_dangles (mode : Mode) (ops : List Op) (s : HSt)
    (hg : guardInv s) :
    match run mode ops s with
    | .ok s' => guardInv s'
    | .err _ s' => guardInv s' :=
  run_guard mode ops s hg

theorem handle_payload_dropped_at_most_once (mode : Mode) (ops : List Op) (s : HSt)
    (hc : countInv s) :
    match run mode ops s with
    | .ok s' => s'.dropCount ≤ 1
    | .err _ s' => s'.dropCount ≤ 1 := by
  have hrun := run_count mode ops s hc
  cases hr : run mode ops s with
  | ok s' =>
      exact count_le_one s' (by simpa [hr] using hrun)
  | err _ s' =>
      exact count_le_one s' (by simpa [hr] using hrun)

theorem mode_strict_beq : (Mode.strict == .strict) = true := rfl

theorem slot_live_deferred : (Slot.live == .deferred) = false := rfl

theorem slot_retired_deferred : (Slot.retired == .deferred) = false := rfl

theorem doDrop_slot (s : HSt) (h : s.slot ≠ .deferred) : (doDrop s).slot ≠ .deferred := by
  cases hd : s.dropped with
  | true =>
      simp [doDrop, hd]
      exact h
  | false =>
      cases hp : s.payload with
      | false =>
          simp [doDrop, hd, hp]
          exact h
      | true =>
          simp [doDrop, hd, hp]

theorem release1_slot (s : HSt) (h : s.slot ≠ .deferred) : (release1 s).slot ≠ .deferred := by
  cases hs : s.slot with
  | deferred => exact absurd hs h
  | live =>
      cases hz : s.guardDepth == 0 with
      | true =>
          simp [release1, hz]
          exact h
      | false =>
          simp [release1, hz, hs, slot_live_deferred]
  | retired =>
      cases hz : s.guardDepth == 0 with
      | true =>
          simp [release1, hz]
          exact h
      | false =>
          simp [release1, hz, hs, slot_retired_deferred]

theorem unlockAll_slot (s : HSt) (h : s.slot ≠ .deferred) : (unlockAll s).slot ≠ .deferred := by
  cases hs : s.slot with
  | deferred => exact absurd hs h
  | live =>
      simp [unlockAll, hs, slot_live_deferred]
  | retired =>
      simp [unlockAll, hs, slot_retired_deferred]

theorem step_strict_no_defer (op : Op) (s : HSt) (h : s.slot ≠ .deferred) :
    match step .strict op s with
    | .ok s' => s'.slot ≠ .deferred
    | .err _ s' => s'.slot ≠ .deferred := by
  cases op with
  | bindLex =>
      cases hbad : (s.slot != .live || !s.payload || s.dropped || s.writer) with
      | true => dsimp [step]; rw [hbad]; exact h
      | false => dsimp [step]; rw [hbad]; exact h
  | bindDyn =>
      cases hbad : (s.slot == .retired || !s.payload || s.dropped || s.writer) with
      | true => dsimp [step]; rw [hbad]; exact h
      | false => dsimp [step]; rw [hbad]; exact h
  | release =>
      cases hz : s.guardDepth == 0 with
      | true => dsimp [step]; rw [hz]; exact h
      | false => dsimp [step]; rw [hz]; exact release1_slot s h
  | dropOwner =>
      cases hdepth : s.guardDepth != 0 with
      | true =>
          dsimp [step]
          simp [hdepth, mode_strict_beq]
          exact h
      | false =>
          cases hlock : s.locked with
          | true =>
              dsimp [step]
              simp [hdepth, hlock, mode_strict_beq]
              exact h
          | false =>
              dsimp [step]
              simp [hdepth, hlock, mode_strict_beq]
              exact doDrop_slot { s with gen := satInc s.gen, locked := false } h
  | retEscape =>
      cases he : (s.guardDepth != 0 && Mode.strict == .strict && s.locked) with
      | true => dsimp [step]; rw [he]; exact h
      | false => dsimp [step]; rw [he]; exact h
  | question =>
      dsimp [step]
      exact unlockAll_slot s h
  | raise =>
      dsimp [step]
      exact unlockAll_slot s h
  | enterRcheck =>
      dsimp [step]; exact h
  | leaveRcheck =>
      dsimp [step]; exact h
  | rcheckMut =>
      cases hf : s.fence with
      | true => dsimp [step]; rw [hf]; exact h
      | false => dsimp [step]; rw [hf]; exact h
  | rcheckEscape =>
      cases hf : s.fence with
      | true => dsimp [step]; rw [hf]; exact h
      | false => dsimp [step]; rw [hf]; exact h
  | destroyRoot =>
      cases hbad : (s.readers != 0 || s.writer || s.guardDepth != 0) with
      | true => dsimp [step]; rw [hbad]; exact h
      | false =>
          dsimp [step]; rw [hbad]
          exact doDrop_slot s h

theorem owner_path_lock_eliminates_deferred (ops : List Op) (s : HSt)
    (h : s.slot ≠ .deferred) :
    match run .strict ops s with
    | .ok s' => s'.slot ≠ .deferred
    | .err _ s' => s'.slot ≠ .deferred := by
  induction ops generalizing s with
  | nil => simpa [run] using h
  | cons op rest ih =>
      have hstep := step_strict_no_defer op s h
      cases hs : step .strict op s with
      | err e s' =>
          simp [run, hs]
          simpa [hs] using hstep
      | ok s' =>
          simp [run, hs]
          exact ih s' (by simpa [hs] using hstep)

/-! ### C15 -/

structure C15 where
  tableGen : Nat
  primaryGen : Nat
  userValid : Bool
  idx : Nat
  gen : Nat
  deriving DecidableEq, Repr

def observe (c : C15) : Bool :=
  c.idx != nullIdx && c.gen == c.tableGen && decide (c.tableGen < u32Max)

def writeback (c : C15) : C15 :=
  { c with idx := nullIdx, gen := c.tableGen }

theorem c15_writeback_observational_equiv (c : C15) (h : observe c = false) :
    observe (writeback c) = observe c ∧
    (writeback c).userValid = c.userValid ∧
    (writeback c).primaryGen = c.primaryGen ∧
    (writeback c).idx = nullIdx := by
  have hw : observe (writeback c) = false := by
    simp [observe, writeback, nullIdx]
  refine ⟨?_, rfl, rfl, rfl⟩
  rw [hw, h]

theorem gen_saturated_stays : satInc u32Max = u32Max := by
  simp [satInc]

/-! ### P20-R3：`handle(own)?` 空槽与窄化锁 -/

structure OwnOpt where
  occupied : Bool
  narrowed : Bool
  deriving DecidableEq, Repr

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

/-- `@safe` 不豁免 `E0227`。 -/
def rcheckEscapeSafe (_safe : Bool) (s : HSt) : Trace :=
  if s.fence then .err .E0227 s else .err .stuck s

def weakNullIsBool (idx : Nat) : Bool :=
  idx != nullIdx

def f2Probes : List (String × Bool) := [
  ("strict drop while guard = E0202",
    match run .strict [.bindLex, .dropOwner] init with
    | .err .E0202 _ => true
    | _ => false),
  ("P20-R5 strict return escape = E0202",
    match run .strict [.bindLex, .retEscape] init with
    | .err .E0202 _ => true
    | _ => false),
  ("lex release then drop retires once",
    match run .strict [.bindLex, .release, .dropOwner] init with
    | .ok s => s.slot == .retired && s.dropped && s.dropCount == 1 && s.slot != .deferred
    | _ => false),
  ("lax drop while guard defers",
    match run .lax [.bindDyn, .dropOwner] init with
    | .ok s => s.slot == .deferred && s.destroyNoted && !s.dropped && s.payload
    | _ => false),
  ("lax release drops deferred once",
    match run .lax [.bindDyn, .dropOwner, .release] init with
    | .ok s => s.slot == .retired && s.dropped && s.dropCount == 1 && s.guardDepth == 0
    | _ => false),
  ("question drops deferred once",
    match run .lax [.bindDyn, .dropOwner, .question] init with
    | .ok s => s.dropped && s.dropCount == 1 && s.guardDepth == 0 && s.slot == .retired
    | _ => false),
  ("raise drops deferred once",
    match run .lax [.bindDyn, .bindDyn, .dropOwner, .raise] init with
    | .ok s => s.dropped && s.dropCount == 1 && s.guardDepth == 0
    | _ => false),
  ("second drop does not recount",
    match run .lax [.bindDyn, .dropOwner, .release, .dropOwner] init with
    | .ok s => s.dropCount == 1
    | _ => false),
  ("P20-R5 lax escape keeps guard",
    match run .lax [.bindDyn, .retEscape] init with
    | .ok s => s.guardDepth == 1 && s.payload && !s.dropped && s.slot == .live
    | _ => false),
  ("rcheck mut = E0326",
    match run .strict [.enterRcheck, .rcheckMut] init with
    | .err .E0326 _ => true
    | _ => false),
  ("rcheck escape = E0227",
    match run .strict [.enterRcheck, .rcheckEscape] init with
    | .err .E0227 _ => true
    | _ => false),
  ("@safe does not exempt E0227",
    match rcheckEscapeSafe true { init with fence := true } with
    | .err .E0227 _ => true
    | _ => false),
  ("destroy while borrowed = RUNTIME_BORROW_VIOLATION",
    match run .lax [.bindDyn, .destroyRoot] init with
    | .err .runtimeBorrowViolation _ => true
    | _ => false),
  ("gen saturates at u32 max",
    match step .lax .dropOwner { init with gen := u32Max } with
    | .ok s => s.gen == u32Max && s.dropped && s.slot == .retired && s.dropCount == 1
    | _ => false),
  ("c15 stale writeback keeps user bit",
    let c : C15 := { tableGen := 4, primaryGen := 7, userValid := true, idx := 1, gen := 2 }
    let w := writeback c
    observe c == false && observe w == false && w.userValid == c.userValid &&
      w.primaryGen == c.primaryGen && w.idx == nullIdx),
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

theorem f2Probes_ok : f2Probes.all (fun p => p.2) = true := rfl

end JennyCore.HandleBorrow
