/-
  JennyCore/ArenaBrand.lean — F3

  单槽 arena 表。相位是 `Active | DeferredFree | Freed | Retired`。
  胖指针只保存表项身份；`KR` 是绑定区间上的读者计数。
  品牌是 `(mintSite, ssaVersion)`，每次 `mint` / 形参实例化都取新版本。

  模型容量：一个表项、一条宿主、两份别名胖指针。
  转移按相位、代际、读者数和品牌是否相等走，不按探针名分叉。
  P-07 §3.3 仍是待合入提案：`arena []T` 与「`mut self` 改判 `E0325`」
  按该提案建模，不改写 `Predicates` 里已经证明的冻结 `Vec` 例外。
-/

import JennyCore.Predicates

namespace JennyCore.ArenaBrand

open JennyCore.Predicates

def u32Max : Nat := 4294967295

def satInc (g : Nat) : Nat :=
  if u32Max ≤ g then u32Max else g + 1

theorem satInc_le (g : Nat) (hg : g ≤ u32Max) : satInc g ≤ u32Max := by
  unfold satInc
  split
  · next h =>
      have _eq : g = u32Max := Nat.le_antisymm hg h
      exact Nat.le_refl _
  · next h => exact Nat.succ_le_of_lt (Nat.not_le.mp h)

theorem bool_not_true {b : Bool} (h : b = false) : ¬ (b = true) := by
  rw [h]
  exact Bool.false_ne_true

theorem nat_beq_true {a b : Nat} (h : a = b) : (a == b) = true := by
  rw [h]
  exact Nat.beq_refl b

theorem nat_bne {a b : Nat} (h : a ≠ b) : (a == b) = false := by
  cases hb : (a == b) with
  | false => rfl
  | true => exact absurd (Nat.eq_of_beq_eq_true hb) h

theorem and2 {a b : Bool} (h : (a && b) = true) : a = true ∧ b = true := by
  cases a <;> cases b <;> first | exact ⟨rfl, rfl⟩ | cases h

theorem and3 {a b c : Bool} (h : (a && b && c) = true) : a = true ∧ b = true ∧ c = true := by
  cases a <;> cases b <;> cases c <;> first | exact ⟨rfl, rfl, rfl⟩ | cases h

theorem and4 {a b c d : Bool} (h : (a && b && c && d) = true) :
    a = true ∧ b = true ∧ c = true ∧ d = true := by
  cases a <;> cases b <;> cases c <;> cases d <;> first | exact ⟨rfl, rfl, rfl, rfl⟩ | cases h

theorem bool_or_split {a b : Bool} (h : (a || b) = true) : a = true ∨ b = true := by
  cases a <;> cases b <;> first | exact Or.inl rfl | exact Or.inr rfl | cases h

inductive Phase where
  | Active
  | DeferredFree
  | Freed
  | Retired
  deriving DecidableEq, BEq, Repr

inductive SlotIx where
  | here
  | foreign
  | null
  deriving DecidableEq, BEq, Repr

inductive ObjKind where
  | trivial
  | arenaStr
  | slice
  deriving DecidableEq, BEq, Repr

inductive AErr where
  | invalid
  | brandMismatch
  | overflow
  | E0105
  | E0202
  | E0321
  | E0322
  | E0323
  | E0324
  | E0325
  | E0327
  | E0328
  | E0329
  | E0330
  | E0332
  | E0333
  | E0334
  | stuck
  deriving DecidableEq, BEq, Repr

structure Entry where
  gen : Nat
  readers : Nat
  cells : Option Nat
  phase : Phase
  dropCount : Nat
  deriving Repr

structure EInv (e : Entry) : Prop where
  gen_le : e.gen ≤ u32Max
  active_cells : e.phase = .Active → e.cells ≠ none ∧ e.dropCount = 0
  deferred_cells : e.phase = .DeferredFree → e.cells ≠ none ∧ e.readers > 0 ∧ e.dropCount = 0
  quiet : e.phase = .Freed ∨ e.phase = .Retired → e.cells = none ∧ e.readers = 0
  retired_gen : e.phase = .Retired → e.gen = u32Max
  no_double : e.dropCount ≤ 1

structure Brand where
  site : Nat
  ver : Nat
  deriving DecidableEq, BEq, Repr

inductive Payload where
  | obj (t : STy)
  | slice (elem : STy)
  deriving Repr

def checkPayload (mutable : Bool) : Payload → Option AErr
  | .slice elem =>
      if arenaStorable elem then none else some .E0327
  | .obj .arenaStr =>
      if mutable then some .E0323 else none
  | .obj t =>
      if mutable && !isTrivialCopy t then some .E0323
      else if !arenaStorable t then some .E0327
      else none

def kindOf : Payload → ObjKind
  | .slice _ => .slice
  | .obj .arenaStr => .arenaStr
  | .obj _ => .trivial

structure Fat where
  idx : SlotIx
  gen : Nat
  mutable : Bool
  brand : Option Brand
  kind : ObjKind
  deriving Repr

structure Host where
  alive : Bool
  branded : Bool
  brand : Brand
  writes : Nat
  fields : Nat
  ownerOutside : Bool
  deriving Repr

structure World where
  e : Entry
  host : Host
  ptr : Fat
  aliasPtr : Fat
  proven : Bool
  aliasProven : Bool
  kr : Nat
  serial : Nat
  typeConfused : Bool
  danglingView : Bool
  elisionDiverged : Bool
  lastRead : Nat
  paramBrand : Brand
  prevParam : Brand
  paramActive : Bool
  pathDepth : Nat
  deriving Repr

structure WInv (w : World) : Prop where
  ent : EInv w.e
  readers_sync : w.e.readers = w.kr
  no_confuse : w.typeConfused = false
  no_dangle : w.danglingView = false
  no_diverge : w.elisionDiverged = false
  proven_live : w.proven = true →
    w.e.phase = .Active ∧ w.e.gen = w.ptr.gen ∧ w.ptr.idx = .here ∧ w.e.cells ≠ none
  alias_live : w.aliasProven = true →
    w.e.phase = .Active ∧ w.e.gen = w.aliasPtr.gen ∧ w.aliasPtr.idx = .here ∧ w.e.cells ≠ none
  host_alive : w.host.alive = true → w.e.phase = .Active
  host_phase : w.e.phase = .Active → w.host.alive = true

def nullFat : Fat :=
  { idx := .null, gen := 0, mutable := false, brand := none, kind := .trivial }

def zeroBrand : Brand := { site := 0, ver := 0 }

def initEntry : Entry :=
  { gen := 0, readers := 0, cells := none, phase := .Freed, dropCount := 0 }

def initHost : Host :=
  { alive := false, branded := false, brand := zeroBrand, writes := 0, fields := 0, ownerOutside := false }

def init : World :=
  { e := initEntry
    host := initHost
    ptr := nullFat
    aliasPtr := nullFat
    proven := false
    aliasProven := false
    kr := 0
    serial := 0
    typeConfused := false
    danglingView := false
    elisionDiverged := false
    lastRead := 0
    paramBrand := zeroBrand
    prevParam := zeroBrand
    paramActive := false
    pathDepth := 0 }

theorem init_ent : EInv initEntry where
  gen_le := Nat.zero_le _
  active_cells := by intro h; cases h
  deferred_cells := by intro h; cases h
  quiet := by intro _; exact ⟨rfl, rfl⟩
  retired_gen := by intro h; cases h
  no_double := Nat.zero_le _

theorem init_inv : WInv init where
  ent := init_ent
  readers_sync := rfl
  no_confuse := rfl
  no_dangle := rfl
  no_diverge := rfl
  proven_live := by intro h; cases h
  alias_live := by intro h; cases h
  host_alive := by intro h; cases h
  host_phase := by intro h; cases h

inductive Op where
  | mint (branded : Bool) (site : Nat)
  | alloc (p : Payload) (mutable : Bool) (value : Nat)
  | copyAlias
  | get
  | getOpt
  | getMut
  | releaseKr
  | derefChecked
  | derefUnchecked
  | write (v : Nat)
  | writeAlias (v : Nat)
  | readCopy
  | takeView
  | mutSelf
  | escapeView
  | escapePtr
  | safeEscape
  | lexDrop
  | dynDrop
  | rebind (site : Nat)
  | overwriteField (depth : Nat)
  | joinBrand (same : Bool)
  | loopBrand (same : Bool)
  | mutPass
  | addBrandField
  | partialDestruct
  | enterCall (site : Nat)
  | retagParam
  | assignAcross
  | widen
  | narrowTo
  | implicitNarrow
  | loadForeign
  | saturate
  deriving Repr

inductive Trace where
  | ok (w : World)
  | err (e : AErr) (w : World)
  deriving Repr

def traceInv : Trace → Prop
  | .ok w => WInv w
  | .err _ w => WInv w

/-! ### 表项转移 -/

def killQuiet (e : Entry) : Entry :=
  { e with
    gen := satInc e.gen
    readers := 0
    cells := none
    phase := if e.gen == u32Max then .Retired else .Freed
    dropCount := e.dropCount + 1 }

def killDefer (e : Entry) : Entry :=
  { e with gen := satInc e.gen, phase := .DeferredFree }

theorem killQuiet_inv (e : Entry) (h : EInv e) (ha : e.phase = .Active) : EInv (killQuiet e) := by
  have hd : e.dropCount = 0 := (h.active_cells ha).2
  have hgle := satInc_le e.gen h.gen_le
  by_cases hg : e.gen = u32Max
  · have hbe : (e.gen == u32Max) = true := nat_beq_true hg
    have hphase : (killQuiet e).phase = .Retired := by
      simp only [killQuiet]
      rw [ite_eq_left hbe]
    have hgen : (killQuiet e).gen = u32Max := by
      have hle : u32Max ≤ e.gen := by rw [hg]; exact Nat.le_refl _
      simp only [killQuiet, satInc]
      rw [ite_eq_left hle]
    exact {
      gen_le := by simpa [killQuiet] using hgle
      active_cells := by intro hp; rw [hphase] at hp; cases hp
      deferred_cells := by intro hp; rw [hphase] at hp; cases hp
      quiet := by intro _; exact ⟨by simp only [killQuiet], by simp only [killQuiet]⟩
      retired_gen := by intro _; exact hgen
      no_double := by
        have hc : (killQuiet e).dropCount = 1 := by simp only [killQuiet, hd]
        rw [hc]
        exact Nat.le_refl 1
    }
  · have hbe : (e.gen == u32Max) = false := nat_bne hg
    have hphase : (killQuiet e).phase = .Freed := by
      simp only [killQuiet]
      rw [ite_eq_right (bool_not_true hbe)]
    exact {
      gen_le := by simpa [killQuiet] using hgle
      active_cells := by intro hp; rw [hphase] at hp; cases hp
      deferred_cells := by intro hp; rw [hphase] at hp; cases hp
      quiet := by intro _; exact ⟨by simp only [killQuiet], by simp only [killQuiet]⟩
      retired_gen := by intro hp; rw [hphase] at hp; cases hp
      no_double := by
        have hc : (killQuiet e).dropCount = 1 := by simp only [killQuiet, hd]
        rw [hc]
        exact Nat.le_refl 1
    }

theorem killDefer_inv (e : Entry) (h : EInv e) (ha : e.phase = .Active) (hp : e.readers ≠ 0) :
    EInv (killDefer e) := by
  have hcells := (h.active_cells ha).1
  have hdrop := (h.active_cells ha).2
  have hpos : e.readers > 0 := Nat.zero_lt_of_ne_zero hp
  have hphase : (killDefer e).phase = .DeferredFree := by simp only [killDefer]
  have hread : (killDefer e).readers = e.readers := by simp only [killDefer]
  have hcell : (killDefer e).cells = e.cells := by simp only [killDefer]
  have hdc : (killDefer e).dropCount = e.dropCount := by simp only [killDefer]
  exact {
    gen_le := by simpa [killDefer] using satInc_le e.gen h.gen_le
    active_cells := by intro hpa; rw [hphase] at hpa; cases hpa
    deferred_cells := by
      intro _
      refine ⟨?_, ?_, ?_⟩
      · rw [hcell]; exact hcells
      · rw [hread]; exact hpos
      · rw [hdc]; exact hdrop
    quiet := by
      intro hq
      cases hq with
      | inl hf => rw [hphase] at hf; cases hf
      | inr hr => rw [hphase] at hr; cases hr
    retired_gen := by intro hr; rw [hphase] at hr; cases hr
    no_double := by simpa [killDefer] using h.no_double
  }

def destroy (e : Entry) : Entry :=
  match e.phase with
  | .Active => if e.readers == 0 then killQuiet e else killDefer e
  | .DeferredFree => e
  | .Freed => e
  | .Retired => e

theorem destroy_inv (e : Entry) (h : EInv e) (ha : e.phase = .Active) : EInv (destroy e) := by
  unfold destroy
  simp only [ha]
  cases hz : (e.readers == 0) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact killQuiet_inv e h ha
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact killDefer_inv e h ha (Nat.ne_of_beq_eq_false hz)

theorem destroy_readers (e : Entry) : (destroy e).readers = e.readers := by
  cases hp : e.phase with
  | Active =>
      unfold destroy
      simp only [hp]
      cases hz : (e.readers == 0) with
      | true =>
          rw [ite_eq_left (Eq.refl true), killQuiet]
          exact (Nat.eq_of_beq_eq_true hz).symm
      | false =>
          rw [ite_eq_right Bool.false_ne_true, killDefer]
  | DeferredFree =>
      unfold destroy
      simp only [hp]
  | Freed =>
      unfold destroy
      simp only [hp]
  | Retired =>
      unfold destroy
      simp only [hp]

theorem destroy_not_active (e : Entry) (ha : e.phase = .Active) : (destroy e).phase ≠ .Active := by
  unfold destroy
  simp only [ha]
  cases hz : (e.readers == 0) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      intro hp
      by_cases hg : e.gen = u32Max
      · have hphase : (killQuiet e).phase = .Retired := by
          simp only [killQuiet]
          rw [ite_eq_left (nat_beq_true hg)]
        rw [hphase] at hp
        cases hp
      · have hphase : (killQuiet e).phase = .Freed := by
          simp only [killQuiet]
          rw [ite_eq_right (bool_not_true (nat_bne hg))]
        rw [hphase] at hp
        cases hp
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      intro hp
      have hphase : (killDefer e).phase = .DeferredFree := by simp only [killDefer]
      rw [hphase] at hp
      cases hp

def finishEntry (e : Entry) : Entry :=
  { e with
    readers := 0
    cells := none
    dropCount := e.dropCount + 1
    phase := if e.gen == u32Max then .Retired else .Freed }

theorem finishEntry_inv (e : Entry) (h : EInv e) (hd : e.dropCount = 0) : EInv (finishEntry e) := by
  have hgle := h.gen_le
  by_cases hg : e.gen = u32Max
  · have hbe : (e.gen == u32Max) = true := nat_beq_true hg
    have hphase : (finishEntry e).phase = .Retired := by
      simp only [finishEntry]
      rw [ite_eq_left hbe]
    have hgen : (finishEntry e).gen = u32Max := by
      simp only [finishEntry]
      exact hg
    exact {
      gen_le := by simpa [finishEntry] using hgle
      active_cells := by intro hp; rw [hphase] at hp; cases hp
      deferred_cells := by intro hp; rw [hphase] at hp; cases hp
      quiet := by intro _; exact ⟨by simp only [finishEntry], by simp only [finishEntry]⟩
      retired_gen := by intro _; exact hgen
      no_double := by
        have hc : (finishEntry e).dropCount = 1 := by simp only [finishEntry, hd]
        rw [hc]
        exact Nat.le_refl 1
    }
  · have hbe : (e.gen == u32Max) = false := nat_bne hg
    have hphase : (finishEntry e).phase = .Freed := by
      simp only [finishEntry]
      rw [ite_eq_right (bool_not_true hbe)]
    exact {
      gen_le := by simpa [finishEntry] using hgle
      active_cells := by intro hp; rw [hphase] at hp; cases hp
      deferred_cells := by intro hp; rw [hphase] at hp; cases hp
      quiet := by intro _; exact ⟨by simp only [finishEntry], by simp only [finishEntry]⟩
      retired_gen := by intro hp; rw [hphase] at hp; cases hp
      no_double := by
        have hc : (finishEntry e).dropCount = 1 := by simp only [finishEntry, hd]
        rw [hc]
        exact Nat.le_refl 1
    }

def decEntry (e : Entry) : Entry :=
  { e with readers := e.readers - 1 }

theorem decEntry_active (e : Entry) (h : EInv e) (hp : e.phase = .Active) : EInv (decEntry e) := by
  have hc := h.active_cells hp
  exact {
    gen_le := h.gen_le
    active_cells := by
      intro _
      exact ⟨hc.1, hc.2⟩
    deferred_cells := by
      intro hd
      have : (decEntry e).phase = .Active := by simp only [decEntry]; exact hp
      rw [this] at hd
      cases hd
    quiet := by
      intro hq
      have hpe : (decEntry e).phase = .Active := by simp only [decEntry]; exact hp
      cases hq with
      | inl hf => rw [hpe] at hf; cases hf
      | inr hr => rw [hpe] at hr; cases hr
    retired_gen := by
      intro hr
      have hpe : (decEntry e).phase = .Active := by simp only [decEntry]; exact hp
      rw [hpe] at hr
      cases hr
    no_double := h.no_double
  }

theorem decEntry_deferred (e : Entry) (h : EInv e) (hp : e.phase = .DeferredFree)
    (_hr : e.readers ≠ 0) (hne : e.readers ≠ 1) : EInv (decEntry e) := by
  have hold := h.deferred_cells hp
  have hpos : e.readers - 1 > 0 := by
    have hgt : e.readers > 1 := by omega
    omega
  exact {
    gen_le := h.gen_le
    active_cells := by
      intro ha
      have : (decEntry e).phase = .DeferredFree := by simp only [decEntry]; exact hp
      rw [this] at ha
      cases ha
    deferred_cells := by
      intro _
      refine ⟨?_, ?_, ?_⟩
      · simpa [decEntry] using hold.1
      · simpa [decEntry] using hpos
      · simpa [decEntry] using hold.2.2
    quiet := by
      intro hq
      have hpe : (decEntry e).phase = .DeferredFree := by simp only [decEntry]; exact hp
      cases hq with
      | inl hf => rw [hpe] at hf; cases hf
      | inr hrr => rw [hpe] at hrr; cases hrr
    retired_gen := by
      intro hrr
      have hpe : (decEntry e).phase = .DeferredFree := by simp only [decEntry]; exact hp
      rw [hpe] at hrr
      cases hrr
    no_double := h.no_double
  }

def mintedEntry (e : Entry) : Entry :=
  { e with phase := .Active, cells := some 0, readers := 0, dropCount := 0 }

theorem minted_ent (e : Entry) (h : EInv e) : EInv (mintedEntry e) := by
  exact {
    gen_le := h.gen_le
    active_cells := by
      intro _
      refine ⟨?_, ?_⟩
      · intro hn; cases hn
      · rfl
    deferred_cells := by
      intro hp
      have : (mintedEntry e).phase = .Active := by simp only [mintedEntry]
      rw [this] at hp
      cases hp
    quiet := by
      intro hq
      have hpe : (mintedEntry e).phase = .Active := by simp only [mintedEntry]
      cases hq with
      | inl hf => rw [hpe] at hf; cases hf
      | inr hr => rw [hpe] at hr; cases hr
    retired_gen := by
      intro hr
      have hpe : (mintedEntry e).phase = .Active := by simp only [mintedEntry]
      rw [hpe] at hr
      cases hr
    no_double := Nat.zero_le _
  }

theorem setCells_inv (e : Entry) (h : EInv e) (v : Nat)
    (hp : e.phase = .Active ∨ e.phase = .DeferredFree) :
    EInv { e with cells := some v } := by
  have hphase : ({ e with cells := some v }).phase = e.phase := rfl
  have hdrop : ({ e with cells := some v }).dropCount = e.dropCount := rfl
  have hread : ({ e with cells := some v }).readers = e.readers := rfl
  have hcell : ({ e with cells := some v }).cells = some v := rfl
  exact {
    gen_le := h.gen_le
    active_cells := by
      intro hpa
      rw [hphase] at hpa
      refine ⟨?_, ?_⟩
      · rw [hcell]; intro hn; cases hn
      · rw [hdrop]; exact (h.active_cells hpa).2
    deferred_cells := by
      intro hpd
      rw [hphase] at hpd
      have hold := h.deferred_cells hpd
      refine ⟨?_, ?_, ?_⟩
      · rw [hcell]; intro hn; cases hn
      · rw [hread]; exact hold.2.1
      · rw [hdrop]; exact hold.2.2
    quiet := by
      intro hq
      cases hp with
      | inl ha =>
          cases hq with
          | inl hf => rw [hphase, ha] at hf; cases hf
          | inr hr => rw [hphase, ha] at hr; cases hr
      | inr hd =>
          cases hq with
          | inl hf => rw [hphase, hd] at hf; cases hf
          | inr hr => rw [hphase, hd] at hr; cases hr
    retired_gen := by
      intro hr
      cases hp with
      | inl ha => rw [hphase, ha] at hr; cases hr
      | inr hd => rw [hphase, hd] at hr; cases hr
    no_double := h.no_double
  }

theorem grant_ent (e : Entry) (h : EInv e) (hp : e.phase = .Active) :
    EInv { e with readers := e.readers + 1 } := by
  have hc := h.active_cells hp
  exact {
    gen_le := h.gen_le
    active_cells := by intro _; exact ⟨hc.1, hc.2⟩
    deferred_cells := by
      intro hd
      have hpe : ({ e with readers := e.readers + 1 }).phase = e.phase := rfl
      rw [hpe, hp] at hd
      cases hd
    quiet := by
      intro hq
      have hpe : ({ e with readers := e.readers + 1 }).phase = e.phase := rfl
      cases hq with
      | inl hf => rw [hpe, hp] at hf; cases hf
      | inr hr => rw [hpe, hp] at hr; cases hr
    retired_gen := by
      intro hr
      have hpe : ({ e with readers := e.readers + 1 }).phase = e.phase := rfl
      rw [hpe, hp] at hr
      cases hr
    no_double := h.no_double
  }

/-! ### 世界转移 -/

def applyKill (w : World) : World :=
  { w with
    e := destroy w.e
    host := { w.host with alive := false }
    proven := false
    aliasProven := false }

theorem applyKill_inv (w : World) (hw : WInv w) (ha : w.host.alive = true) : WInv (applyKill w) := by
  have hp : w.e.phase = .Active := hw.host_alive ha
  have he : EInv (destroy w.e) := destroy_inv w.e hw.ent hp
  refine {
    ent := by simpa [applyKill] using he
    readers_sync := ?_
    no_confuse := by simpa [applyKill] using hw.no_confuse
    no_dangle := by simpa [applyKill] using hw.no_dangle
    no_diverge := by simpa [applyKill] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := ?_
    host_phase := ?_
  }
  · have hr := destroy_readers w.e
    simp only [applyKill]
    rw [hr, hw.readers_sync]
  · intro hpr
    have : (applyKill w).proven = false := by simp only [applyKill]
    rw [this] at hpr
    cases hpr
  · intro hpr
    have : (applyKill w).aliasProven = false := by simp only [applyKill]
    rw [this] at hpr
    cases hpr
  · intro hlive
    have : (applyKill w).host.alive = false := by simp only [applyKill]
    rw [this] at hlive
    cases hlive
  · intro hpa
    have hne := destroy_not_active w.e hp
    have : (applyKill w).e.phase = (destroy w.e).phase := by simp only [applyKill]
    rw [this] at hpa
    exact absurd hpa hne

def doMint (w : World) (branded : Bool) (site : Nat) : World :=
  let ver := w.serial + 1
  { w with
    e := mintedEntry w.e
    host := {
      alive := true
      branded := branded
      brand := { site := site, ver := ver }
      writes := 1
      fields := if branded then 1 else 0
      ownerOutside := false }
    ptr := nullFat
    aliasPtr := nullFat
    proven := false
    aliasProven := false
    kr := 0
    serial := ver }

theorem doMint_inv (w : World) (hw : WInv w) (hf : w.e.phase = .Freed)
    (branded : Bool) (site : Nat) : WInv (doMint w branded site) := by
  have _quiet := hw.ent.quiet (Or.inl hf)
  have _b := branded
  have _s := site
  refine {
    ent := by simpa [doMint, mintedEntry] using minted_ent w.e hw.ent
    readers_sync := by simp only [doMint, mintedEntry]
    no_confuse := by simpa [doMint] using hw.no_confuse
    no_dangle := by simpa [doMint] using hw.no_dangle
    no_diverge := by simpa [doMint] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := ?_
    host_phase := ?_
  }
  · intro hp
    have : (doMint w branded site).proven = false := by simp only [doMint]
    rw [this] at hp
    cases hp
  · intro hp
    have : (doMint w branded site).aliasProven = false := by simp only [doMint]
    rw [this] at hp
    cases hp
  · intro _
    simp only [doMint, mintedEntry]
  · intro _
    simp only [doMint, mintedEntry]

def clearProof (w : World) : World :=
  { w with proven := false, aliasProven := false }

theorem clear_inv (w : World) (hw : WInv w) : WInv (clearProof w) := by
  refine {
    ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := hw.host_alive
    host_phase := hw.host_phase
  }
  · intro hp
    have : (clearProof w).proven = false := rfl
    rw [this] at hp
    cases hp
  · intro hp
    have : (clearProof w).aliasProven = false := rfl
    rw [this] at hp
    cases hp

def retarget (w : World) (p : Fat) : World :=
  { w with ptr := p, proven := false, aliasProven := false }

theorem retarget_inv (w : World) (hw : WInv w) (p : Fat) : WInv (retarget w p) := by
  refine {
    ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := hw.host_alive
    host_phase := hw.host_phase
  }
  · intro hp
    have : (retarget w p).proven = false := rfl
    rw [this] at hp
    cases hp
  · intro hp
    have : (retarget w p).aliasProven = false := rfl
    rw [this] at hp
    cases hp

def grant (w : World) : World :=
  { w with e := { w.e with readers := w.e.readers + 1 }, kr := w.kr + 1 }

theorem grant_inv (w : World) (hw : WInv w) (hp : w.e.phase = .Active) : WInv (grant w) := by
  refine {
    ent := by simpa [grant] using grant_ent w.e hw.ent hp
    readers_sync := ?_
    no_confuse := by simpa [grant] using hw.no_confuse
    no_dangle := by simpa [grant] using hw.no_dangle
    no_diverge := by simpa [grant] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := by simpa [grant] using hw.host_alive
    host_phase := by simpa [grant] using hw.host_phase
  }
  · simp only [grant]
    rw [hw.readers_sync]
  · intro hpr
    have hpr0 : w.proven = true := by simpa [grant] using hpr
    simpa [grant] using hw.proven_live hpr0
  · intro hpr
    have hpr0 : w.aliasProven = true := by simpa [grant] using hpr
    simpa [grant] using hw.alias_live hpr0

def hostBrand (w : World) : Option Brand :=
  if w.host.branded then some w.host.brand else none

def allocWorld (w : World) (mutable : Bool) (value : Nat) (k : ObjKind) : World :=
  { w with
    e := { w.e with cells := some value }
    ptr := { idx := .here, gen := w.e.gen, mutable := mutable, brand := hostBrand w, kind := k }
    proven := true
    aliasProven := false
    aliasPtr := nullFat
    lastRead := value }

theorem alloc_ok_inv (w : World) (hw : WInv w) (mutable : Bool) (value : Nat) (k : ObjKind)
    (hp : w.e.phase = .Active) : WInv (allocWorld w mutable value k) := by
  have _m := mutable
  have _k := k
  refine {
    ent := by simpa [allocWorld] using setCells_inv w.e hw.ent value (Or.inl hp)
    readers_sync := by simpa [allocWorld] using hw.readers_sync
    no_confuse := by simpa [allocWorld] using hw.no_confuse
    no_dangle := by simpa [allocWorld] using hw.no_dangle
    no_diverge := by simpa [allocWorld] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := by simpa [allocWorld] using hw.host_alive
    host_phase := by simpa [allocWorld] using hw.host_phase
  }
  · intro _
    refine ⟨?_, ?_, ?_, ?_⟩
    · simpa [allocWorld] using hp
    · simp only [allocWorld]
    · simp only [allocWorld]
    · intro hn
      simp only [allocWorld] at hn
      cases hn
  · intro hpr
    have : (allocWorld w mutable value k).aliasProven = false := by simp only [allocWorld]
    rw [this] at hpr
    cases hpr

def wrote (w : World) (v : Nat) : World :=
  { w with e := { w.e with cells := some v }, lastRead := v }

theorem wrote_inv (w : World) (hw : WInv w) (v : Nat)
    (hp : w.e.phase = .Active ∨ w.e.phase = .DeferredFree) : WInv (wrote w v) := by
  refine {
    ent := by simpa [wrote] using setCells_inv w.e hw.ent v hp
    readers_sync := by simpa [wrote] using hw.readers_sync
    no_confuse := by simpa [wrote] using hw.no_confuse
    no_dangle := by simpa [wrote] using hw.no_dangle
    no_diverge := by simpa [wrote] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := by simpa [wrote] using hw.host_alive
    host_phase := by simpa [wrote] using hw.host_phase
  }
  · intro hpr
    have hpr0 : w.proven = true := by simpa [wrote] using hpr
    have old := hw.proven_live hpr0
    refine ⟨?_, ?_, ?_, ?_⟩
    · simpa [wrote] using old.1
    · simpa [wrote] using old.2.1
    · simpa [wrote] using old.2.2.1
    · intro hn; simp only [wrote] at hn; cases hn
  · intro hpr
    have hpr0 : w.aliasProven = true := by simpa [wrote] using hpr
    have old := hw.alias_live hpr0
    refine ⟨?_, ?_, ?_, ?_⟩
    · simpa [wrote] using old.1
    · simpa [wrote] using old.2.1
    · simpa [wrote] using old.2.2.1
    · intro hn; simp only [wrote] at hn; cases hn

def finishPending (w : World) : World :=
  { w with e := finishEntry w.e, kr := 0 }

theorem finish_inv (w : World) (hw : WInv w) (hp : w.e.phase = .DeferredFree) :
    WInv (finishPending w) := by
  have hd := (hw.ent.deferred_cells hp).2.2
  refine {
    ent := by simpa [finishPending] using finishEntry_inv w.e hw.ent hd
    readers_sync := by simp only [finishPending, finishEntry]
    no_confuse := by simpa [finishPending] using hw.no_confuse
    no_dangle := by simpa [finishPending] using hw.no_dangle
    no_diverge := by simpa [finishPending] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := ?_
    host_phase := ?_
  }
  · intro hpr
    have hpr0 : w.proven = true := by simpa [finishPending] using hpr
    have old := hw.proven_live hpr0
    rw [hp] at old
    cases old.1
  · intro hpr
    have hpr0 : w.aliasProven = true := by simpa [finishPending] using hpr
    have old := hw.alias_live hpr0
    rw [hp] at old
    cases old.1
  · intro ha
    have : (finishPending w).host.alive = w.host.alive := by simp only [finishPending]
    rw [this] at ha
    have hold := hw.host_alive ha
    rw [hp] at hold
    cases hold
  · intro hpa
    by_cases hg : w.e.gen = u32Max
    · have hphase : (finishPending w).e.phase = .Retired := by
        simp only [finishPending, finishEntry]
        rw [ite_eq_left (nat_beq_true hg)]
      rw [hphase] at hpa
      cases hpa
    · have hphase : (finishPending w).e.phase = .Freed := by
        simp only [finishPending, finishEntry]
        rw [ite_eq_right (bool_not_true (nat_bne hg))]
      rw [hphase] at hpa
      cases hpa

def decReaders (w : World) : World :=
  { w with e := decEntry w.e, kr := w.kr - 1 }

theorem dec_inv (w : World) (hw : WInv w) (hr : w.e.readers ≠ 0)
    (hstay : w.e.phase = .DeferredFree → w.e.readers ≠ 1) : WInv (decReaders w) := by
  have hent : EInv (decEntry w.e) := by
    cases hp : w.e.phase with
    | Active => exact decEntry_active w.e hw.ent hp
    | DeferredFree => exact decEntry_deferred w.e hw.ent hp hr (hstay hp)
    | Freed => exact absurd (hw.ent.quiet (Or.inl hp)).2 hr
    | Retired => exact absurd (hw.ent.quiet (Or.inr hp)).2 hr
  refine {
    ent := by simpa [decReaders] using hent
    readers_sync := ?_
    no_confuse := by simpa [decReaders] using hw.no_confuse
    no_dangle := by simpa [decReaders] using hw.no_dangle
    no_diverge := by simpa [decReaders] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := by
      intro ha
      have ha0 : w.host.alive = true := by simpa [decReaders] using ha
      simpa [decReaders, decEntry] using hw.host_alive ha0
    host_phase := by
      intro hp
      have hp0 : w.e.phase = .Active := by simpa [decReaders, decEntry] using hp
      simpa [decReaders] using hw.host_phase hp0
  }
  · simp only [decReaders, decEntry]
    rw [hw.readers_sync]
  · intro hpr
    have hpr0 : w.proven = true := by simpa [decReaders] using hpr
    simpa [decReaders, decEntry] using hw.proven_live hpr0
  · intro hpr
    have hpr0 : w.aliasProven = true := by simpa [decReaders] using hpr
    simpa [decReaders, decEntry] using hw.alias_live hpr0

theorem phaseOfBeq {p q : Phase} (h : (p == q) = true) : p = q := by
  cases p <;> cases q <;> first | rfl | cases h

theorem phase_or_prop (e : Entry) (h : (e.phase == .Active || e.phase == .DeferredFree) = true) :
    e.phase = .Active ∨ e.phase = .DeferredFree := by
  cases bool_or_split h with
  | inl ha => exact Or.inl (phaseOfBeq ha)
  | inr hd => exact Or.inr (phaseOfBeq hd)

def copyAlias (w : World) : World :=
  { w with aliasPtr := w.ptr, aliasProven := w.proven }

theorem copy_inv (w : World) (hw : WInv w) : WInv (copyAlias w) := by
  refine {
    ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := hw.proven_live
    alias_live := ?_
    host_alive := hw.host_alive
    host_phase := hw.host_phase
  }
  · intro hp
    have hp0 : w.proven = true := by simpa [copyAlias] using hp
    simpa [copyAlias] using hw.proven_live hp0

def outsideHost (w : World) : World :=
  { w with host := { w.host with ownerOutside := true } }

theorem outside_inv (w : World) (hw : WInv w) : WInv (outsideHost w) :=
  { ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := hw.proven_live
    alias_live := hw.alias_live
    host_alive := hw.host_alive
    host_phase := hw.host_phase }

def withDepth (w : World) (d : Nat) : World :=
  { w with pathDepth := d }

theorem depth_inv (w : World) (hw : WInv w) (d : Nat) : WInv (withDepth w d) :=
  { ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := hw.proven_live
    alias_live := hw.alias_live
    host_alive := hw.host_alive
    host_phase := hw.host_phase }

def tagDepth (t : Trace) (d : Nat) : Trace :=
  match t with
  | .ok w => .ok (withDepth w d)
  | .err e w => .err e (withDepth w d)

theorem tag_inv (t : Trace) (ht : traceInv t) (d : Nat) : traceInv (tagDepth t d) := by
  cases t with
  | ok w =>
      simp only [tagDepth]
      exact depth_inv w ht d
  | err _ w =>
      simp only [tagDepth]
      exact depth_inv w ht d

def narrowOk (w : World) : World :=
  { w with ptr := { w.ptr with brand := some w.host.brand }, proven := true }

theorem narrow_inv (w : World) (hw : WInv w)
    (hidx : w.ptr.idx = .here) (hph : w.e.phase = .Active)
    (hgen : w.e.gen = w.ptr.gen) (hcell : w.e.cells ≠ none) : WInv (narrowOk w) := by
  refine {
    ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := hw.host_alive
    host_phase := hw.host_phase
  }
  · intro _
    refine ⟨?_, ?_, ?_, ?_⟩
    · simpa [narrowOk] using hph
    · simpa [narrowOk] using hgen
    · simpa [narrowOk] using hidx
    · exact hcell
  · intro hp
    have hp0 : w.aliasProven = true := by simpa [narrowOk] using hp
    simpa [narrowOk] using hw.alias_live hp0

def proveOnly (w : World) : World :=
  { w with proven := true }

theorem prove_inv (w : World) (hw : WInv w)
    (hidx : w.ptr.idx = .here) (hph : w.e.phase = .Active)
    (hgen : w.e.gen = w.ptr.gen) (hcell : w.e.cells ≠ none) : WInv (proveOnly w) := by
  refine {
    ent := hw.ent
    readers_sync := hw.readers_sync
    no_confuse := hw.no_confuse
    no_dangle := hw.no_dangle
    no_diverge := hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := hw.host_alive
    host_phase := hw.host_phase
  }
  · intro _
    exact ⟨hph, hgen, hidx, hcell⟩
  · intro hp
    have hp0 : w.aliasProven = true := by simpa [proveOnly] using hp
    simpa [proveOnly] using hw.alias_live hp0

def syncGen (p : Fat) : Fat :=
  if p.idx == .here then { p with gen := u32Max } else p

theorem sync_here (p : Fat) (h : p.idx = .here) :
    (syncGen p).idx = .here ∧ (syncGen p).gen = u32Max := by
  have hb : (p.idx == .here) = true := by
    cases hx : p.idx with
    | here => rfl
    | foreign => rw [hx] at h; cases h
    | null => rw [hx] at h; cases h
  refine ⟨?_, ?_⟩
  · simp only [syncGen]
    rw [ite_eq_left hb]
    exact h
  · simp only [syncGen]
    rw [ite_eq_left hb]

def saturated (w : World) : World :=
  { w with
    e := { w.e with gen := u32Max }
    ptr := syncGen w.ptr
    aliasPtr := syncGen w.aliasPtr }

theorem saturate_inv (w : World) (hw : WInv w) (hp : w.e.phase = .Active) : WInv (saturated w) := by
  have hc := hw.ent.active_cells hp
  have hent : EInv (saturated w).e := by
    refine {
      gen_le := ?_
      active_cells := ?_
      deferred_cells := ?_
      quiet := ?_
      retired_gen := ?_
      no_double := ?_
    }
    · simp only [saturated]
      exact Nat.le_refl _
    · intro _
      exact ⟨hc.1, hc.2⟩
    · intro hd
      have : (saturated w).e.phase = .Active := by simp only [saturated]; exact hp
      rw [this] at hd
      cases hd
    · intro hq
      have hpe : (saturated w).e.phase = .Active := by simp only [saturated]; exact hp
      cases hq with
      | inl hf => rw [hpe] at hf; cases hf
      | inr hr => rw [hpe] at hr; cases hr
    · intro hr
      have hpe : (saturated w).e.phase = .Active := by simp only [saturated]; exact hp
      rw [hpe] at hr
      cases hr
    · have hz : (saturated w).e.dropCount = 0 := by simpa [saturated] using hc.2
      rw [hz]
      exact Nat.zero_le _
  refine {
    ent := hent
    readers_sync := by simpa [saturated] using hw.readers_sync
    no_confuse := by simpa [saturated] using hw.no_confuse
    no_dangle := by simpa [saturated] using hw.no_dangle
    no_diverge := by simpa [saturated] using hw.no_diverge
    proven_live := ?_
    alias_live := ?_
    host_alive := by simpa [saturated] using hw.host_alive
    host_phase := by simpa [saturated] using hw.host_phase
  }
  · intro hpr
    have old := hw.proven_live hpr
    have hs := sync_here w.ptr old.2.2.1
    refine ⟨?_, ?_, ?_, ?_⟩
    · simpa [saturated] using old.1
    · have hg1 : (saturated w).e.gen = u32Max := by simp only [saturated]
      have hg2 : (saturated w).ptr.gen = u32Max := by simpa [saturated] using hs.2
      rw [hg1, hg2]
    · simpa [saturated] using hs.1
    · simpa [saturated] using old.2.2.2
  · intro hpr
    have old := hw.alias_live hpr
    have hs := sync_here w.aliasPtr old.2.2.1
    refine ⟨?_, ?_, ?_, ?_⟩
    · simpa [saturated] using old.1
    · have hg1 : (saturated w).e.gen = u32Max := by simp only [saturated]
      have hg2 : (saturated w).aliasPtr.gen = u32Max := by simpa [saturated] using hs.2
      rw [hg1, hg2]
    · simpa [saturated] using hs.1
    · simpa [saturated] using old.2.2.2

def cellVal (w : World) : Nat :=
  w.e.cells.getD 0

def checkedLive (w : World) : Bool :=
  w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen && w.e.cells.isSome

theorem checked_true (w : World)
    (hidx : w.ptr.idx = .here) (hph : w.e.phase = .Active)
    (hgen : w.e.gen = w.ptr.gen) (hcell : w.e.cells ≠ none) :
    checkedLive w = true := by
  have bidx : (w.ptr.idx == .here) = true := by
    cases h : w.ptr.idx with
    | here => rfl
    | foreign => rw [h] at hidx; cases hidx
    | null => rw [h] at hidx; cases hidx
  have bph : (w.e.phase == .Active) = true := by
    cases h : w.e.phase with
    | Active => rfl
    | DeferredFree => rw [h] at hph; cases hph
    | Freed => rw [h] at hph; cases hph
    | Retired => rw [h] at hph; cases hph
  have bgen : (w.e.gen == w.ptr.gen) = true := nat_beq_true hgen
  have bcell : w.e.cells.isSome = true := by
    cases hc : w.e.cells with
    | none => exact False.elim (hcell hc)
    | some _ => rfl
  unfold checkedLive
  rw [bidx, bph, bgen, bcell]
  rfl

def stepUnchecked (w : World) : Trace :=
  if w.proven then .ok { w with lastRead := cellVal w } else .err .E0329 w

def stepChecked (w : World) : Trace :=
  if checkedLive w then .ok { w with lastRead := cellVal w } else .err .invalid w

theorem elide_eq (w : World) (hp : w.proven = true) (hl : checkedLive w = true) :
    stepUnchecked w = stepChecked w := by
  simp only [stepUnchecked, stepChecked]
  rw [ite_eq_left hp, ite_eq_left hl]

theorem unchecked_eq_checked (w : World) (hw : WInv w) (hp : w.proven = true) :
    stepUnchecked w = stepChecked w := by
  have live := hw.proven_live hp
  exact elide_eq w hp (checked_true w live.2.2.1 live.1 live.2.1 live.2.2.2)

/-! ### 单步 -/

def lexBlocked (w : World) : Bool :=
  w.kr != 0 && w.host.ownerOutside == false

def writeGate (mutable auth : Bool) (w : World) : Bool :=
  mutable && (w.e.phase == .Active || w.e.phase == .DeferredFree) && w.e.cells.isSome && auth

def stepMint (w : World) (branded : Bool) (site : Nat) : Trace :=
  if w.e.phase == .Freed then .ok (doMint w branded site) else .err .stuck w

def stepAlloc (w : World) (p : Payload) (mutable : Bool) (value : Nat) : Trace :=
  if w.host.alive && w.e.phase == .Active then
    match checkPayload mutable p with
    | some err => .err err w
    | none => .ok (allocWorld w mutable value (kindOf p))
  else
    .err .stuck w

def stepGet (w : World) : Trace :=
  if w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen then
    if u32Max ≤ w.e.readers then .err .overflow w else .ok (grant w)
  else
    .err .invalid w

def stepGetOpt (w : World) : Trace :=
  if w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen then
    if u32Max ≤ w.e.readers then .err .overflow w else .ok (grant w)
  else
    .ok w

def stepGetMut (w : World) : Trace :=
  if w.ptr.mutable then stepGet w else .err .E0324 w

def stepRelease (w : World) : Trace :=
  if w.kr == 0 then
    .err .stuck w
  else if (w.e.readers - 1) == 0 && w.e.phase == .DeferredFree then
    .ok (finishPending w)
  else
    .ok (decReaders w)

def stepWrite (w : World) (mutable auth : Bool) (v : Nat) : Trace :=
  if writeGate mutable auth w then
    .ok (wrote w v)
  else if mutable == false then
    .err .E0324 w
  else
    .err .E0329 w

def stepRead (w : World) : Trace :=
  if w.e.cells.isSome && (w.proven || w.kr != 0) &&
      (w.e.phase == .Active || w.e.phase == .DeferredFree) then
    .ok { w with lastRead := cellVal w }
  else
    .err .invalid w

def stepLex (w : World) : Trace :=
  if lexBlocked w then .err .E0202 w
  else if w.host.alive then .ok (applyKill w)
  else .err .stuck w

def stepDyn (w : World) : Trace :=
  if w.host.alive then .ok (applyKill w) else .err .stuck w

def stepRebind (w : World) (site : Nat) : Trace :=
  if lexBlocked w then
    .err .E0202 w
  else if w.host.alive then
    let killed := applyKill w
    if killed.e.phase == .Freed then
      .ok (doMint killed w.host.branded site)
    else
      .ok killed
  else
    .err .stuck w

def stepOverwrite (w : World) : Trace :=
  if w.host.branded && w.host.alive then .err .E0333 w else stepLex w

def stepJoin (w : World) (same : Bool) : Trace :=
  if same then .ok w else .ok (clearProof w)

def stepLoop (w : World) (_same : Bool) : Trace :=
  .ok (clearProof w)

def stepMut (w : World) : Trace :=
  if w.host.alive == false then
    .err .stuck w
  else if w.host.branded then
    .err .E0105 w
  else
    .ok (clearProof (outsideHost w))

def stepTake (w : World) : Trace :=
  if w.ptr.idx == .here && w.ptr.kind == .trivial then
    .err .E0325 w
  else if w.ptr.idx == .here then
    stepGet w
  else
    .err .stuck w

def stepNarrow (w : World) : Trace :=
  if w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen &&
      w.e.cells.isSome && w.host.alive then
    .ok (narrowOk w)
  else if w.ptr.idx == .foreign then
    .err .brandMismatch w
  else
    .err .invalid w

def stepImplicit (w : World) : Trace :=
  if w.ptr.brand == some w.host.brand && w.host.alive && w.e.phase == .Active &&
      w.e.gen == w.ptr.gen && w.ptr.idx == .here && w.e.cells.isSome then
    .ok (proveOnly w)
  else
    .err .E0330 w

def step (op : Op) (w : World) : Trace :=
  match op with
  | .mint b s => stepMint w b s
  | .alloc p m v => stepAlloc w p m v
  | .copyAlias => .ok (copyAlias w)
  | .get => stepGet w
  | .getOpt => stepGetOpt w
  | .getMut => stepGetMut w
  | .releaseKr => stepRelease w
  | .derefChecked => stepChecked w
  | .derefUnchecked => stepUnchecked w
  | .write v => stepWrite w w.ptr.mutable (w.proven || w.kr != 0) v
  | .writeAlias v => stepWrite w w.aliasPtr.mutable (w.aliasProven || w.kr != 0) v
  | .readCopy => stepRead w
  | .takeView => stepTake w
  | .mutSelf => if w.ptr.idx == .here then .err .E0325 w else .err .stuck w
  | .escapeView => if w.proven || w.kr != 0 then .err .E0328 w else .err .stuck w
  | .escapePtr => if w.ptr.idx == .here then .err .E0322 w else .err .stuck w
  | .safeEscape => if w.ptr.idx == .here then .err .E0322 w else .err .stuck w
  | .lexDrop => stepLex w
  | .dynDrop => stepDyn w
  | .rebind site => stepRebind w site
  | .overwriteField depth => tagDepth (stepOverwrite w) depth
  | .joinBrand same => stepJoin w same
  | .loopBrand same => stepLoop w same
  | .mutPass => stepMut w
  | .addBrandField =>
      if w.host.branded && w.host.fields != 0 then .err .E0332 w else .err .stuck w
  | .partialDestruct =>
      if w.host.branded && w.host.alive then .err .E0334 w else .err .stuck w
  | .enterCall site =>
      .ok { w with
        prevParam := w.paramBrand
        paramBrand := { site := site, ver := w.serial + 1 }
        paramActive := true
        serial := w.serial + 1 }
  | .retagParam =>
      if w.paramActive then .ok (retarget w { w.ptr with brand := some w.paramBrand })
      else .err .stuck w
  | .assignAcross =>
      if w.paramActive && w.ptr.brand.isSome && w.ptr.brand != some w.paramBrand then
        .err .E0321 w
      else if w.host.branded && w.ptr.brand.isSome && w.ptr.brand != some w.host.brand then
        .err .E0321 w
      else
        .ok w
  | .widen => .ok (retarget w { w.ptr with brand := none })
  | .narrowTo => stepNarrow w
  | .implicitNarrow => stepImplicit w
  | .loadForeign => .ok (retarget w { w.ptr with idx := .foreign, brand := none })
  | .saturate =>
      if w.host.alive && w.e.phase == .Active then .ok (saturated w) else .err .stuck w

def run : List Op → World → Trace
  | [], w => .ok w
  | op :: rest, w =>
      match step op w with
      | .ok w' => run rest w'
      | .err e w' => .err e w'

/-! ### 单步保持不变式 -/

theorem stepMint_inv (w : World) (b : Bool) (s : Nat) (hw : WInv w) : traceInv (stepMint w b s) := by
  unfold stepMint
  cases hf : (w.e.phase == .Freed) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact doMint_inv w hw (phaseOfBeq hf) b s
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepAlloc_inv (w : World) (p : Payload) (mutable : Bool) (value : Nat) (hw : WInv w) :
    traceInv (stepAlloc w p mutable value) := by
  unfold stepAlloc
  cases hg : (w.host.alive && w.e.phase == .Active) with
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      cases herr : checkPayload mutable p with
      | some err =>
          exact hw
      | none =>
          have parts := and2 hg
          exact alloc_ok_inv w hw mutable value (kindOf p) (phaseOfBeq parts.2)

theorem stepGet_inv (w : World) (hw : WInv w) : traceInv (stepGet w) := by
  unfold stepGet
  cases hl : (w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen) with
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      have parts := and3 hl
      by_cases hle : u32Max ≤ w.e.readers
      · rw [ite_eq_left hle]
        exact hw
      · rw [ite_eq_right hle]
        exact grant_inv w hw (phaseOfBeq parts.2.1)

theorem stepGetOpt_inv (w : World) (hw : WInv w) : traceInv (stepGetOpt w) := by
  unfold stepGetOpt
  cases hl : (w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen) with
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      have parts := and3 hl
      by_cases hle : u32Max ≤ w.e.readers
      · rw [ite_eq_left hle]
        exact hw
      · rw [ite_eq_right hle]
        exact grant_inv w hw (phaseOfBeq parts.2.1)

theorem stepGetMut_inv (w : World) (hw : WInv w) : traceInv (stepGetMut w) := by
  unfold stepGetMut
  cases hm : w.ptr.mutable with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact stepGet_inv w hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepRelease_inv (w : World) (hw : WInv w) : traceInv (stepRelease w) := by
  unfold stepRelease
  cases hk : (w.kr == 0) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      have hr : w.e.readers ≠ 0 := by
        have hne : w.kr ≠ 0 := Nat.ne_of_beq_eq_false hk
        rw [← hw.readers_sync] at hne
        exact hne
      cases hfin : ((w.e.readers - 1) == 0 && w.e.phase == .DeferredFree) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          have parts := and2 hfin
          exact finish_inv w hw (phaseOfBeq parts.2)
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          have hstay : w.e.phase = .DeferredFree → w.e.readers ≠ 1 := by
            intro hp
            have hb : (w.e.phase == .DeferredFree) = true := by
              cases h : w.e.phase with
              | Active => rw [h] at hp; cases hp
              | DeferredFree => rfl
              | Freed => rw [h] at hp; cases hp
              | Retired => rw [h] at hp; cases hp
            have hn : ((w.e.readers - 1) == 0) = false := by
              cases hz : ((w.e.readers - 1) == 0) with
              | false => rfl
              | true =>
                  have hand : ((w.e.readers - 1) == 0 && w.e.phase == .DeferredFree) = true := by
                    rw [hz, hb]
                    rfl
                  rw [hand] at hfin
                  cases hfin
            have hsub : w.e.readers - 1 ≠ 0 := Nat.ne_of_beq_eq_false hn
            intro heq
            rw [heq] at hsub
            exact hsub rfl
          exact dec_inv w hw hr hstay

theorem stepWrite_inv (w : World) (mutable auth : Bool) (v : Nat) (hw : WInv w) :
    traceInv (stepWrite w mutable auth v) := by
  unfold stepWrite
  cases hg : writeGate mutable auth w with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      have hgate : (mutable && (w.e.phase == .Active || w.e.phase == .DeferredFree) &&
          w.e.cells.isSome && auth) = true := by
        simp only [writeGate] at hg
        exact hg
      have parts := and4 hgate
      exact wrote_inv w hw v (phase_or_prop w.e parts.2.1)
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hm : (mutable == false) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepRead_inv (w : World) (hw : WInv w) : traceInv (stepRead w) := by
  unfold stepRead
  cases hr : (w.e.cells.isSome && (w.proven || w.kr != 0) &&
      (w.e.phase == .Active || w.e.phase == .DeferredFree)) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact { hw with
        ent := hw.ent
        readers_sync := hw.readers_sync
        no_confuse := hw.no_confuse
        no_dangle := hw.no_dangle
        no_diverge := hw.no_diverge
        proven_live := hw.proven_live
        alias_live := hw.alias_live
        host_alive := hw.host_alive
        host_phase := hw.host_phase }
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepLex_inv (w : World) (hw : WInv w) : traceInv (stepLex w) := by
  unfold stepLex
  cases hb : lexBlocked w with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases ha : w.host.alive with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact applyKill_inv w hw ha
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepDyn_inv (w : World) (hw : WInv w) : traceInv (stepDyn w) := by
  unfold stepDyn
  cases ha : w.host.alive with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact applyKill_inv w hw ha
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepRebind_inv (w : World) (site : Nat) (hw : WInv w) : traceInv (stepRebind w site) := by
  unfold stepRebind
  cases hb : lexBlocked w with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases ha : w.host.alive with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          have hk := applyKill_inv w hw ha
          dsimp only
          cases hf : ((applyKill w).e.phase == .Freed) with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              exact doMint_inv (applyKill w) hk (phaseOfBeq hf) w.host.branded site
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hk

theorem stepOverwrite_inv (w : World) (hw : WInv w) : traceInv (stepOverwrite w) := by
  unfold stepOverwrite
  cases hb : (w.host.branded && w.host.alive) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact stepLex_inv w hw

theorem stepJoin_inv (w : World) (same : Bool) (hw : WInv w) : traceInv (stepJoin w same) := by
  unfold stepJoin
  cases hs : same with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact clear_inv w hw

theorem stepLoop_inv (w : World) (_same : Bool) (hw : WInv w) : traceInv (stepLoop w _same) := by
  unfold stepLoop
  exact clear_inv w hw

theorem stepMut_inv (w : World) (hw : WInv w) : traceInv (stepMut w) := by
  unfold stepMut
  cases ha : (w.host.alive == false) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hb : w.host.branded with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact clear_inv (outsideHost w) (outside_inv w hw)

theorem stepTake_inv (w : World) (hw : WInv w) : traceInv (stepTake w) := by
  unfold stepTake
  cases ht : (w.ptr.idx == .here && w.ptr.kind == .trivial) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hi : (w.ptr.idx == .here) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact stepGet_inv w hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem slot_of_beq {a b : SlotIx} (h : (a == b) = true) : a = b := by
  cases a <;> cases b <;> first | rfl | cases h

theorem stepNarrow_inv (w : World) (hw : WInv w) : traceInv (stepNarrow w) := by
  unfold stepNarrow
  cases hg : (w.ptr.idx == .here && w.e.phase == .Active && w.e.gen == w.ptr.gen &&
      w.e.cells.isSome && w.host.alive) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      have outer := and2 hg
      have p4 := and4 outer.1
      have hcell : w.e.cells ≠ none := by
        cases hc : w.e.cells with
        | some _ => intro hn; cases hn
        | none =>
            have : w.e.cells.isSome = false := by simp only [hc]; rfl
            have hs : w.e.cells.isSome = true := p4.2.2.2
            rw [this] at hs
            cases hs
      exact narrow_inv w hw (slot_of_beq p4.1) (phaseOfBeq p4.2.1)
        (Nat.eq_of_beq_eq_true p4.2.2.1) hcell
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hf : (w.ptr.idx == .foreign) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepImplicit_inv (w : World) (hw : WInv w) : traceInv (stepImplicit w) := by
  unfold stepImplicit
  cases hg : (w.ptr.brand == some w.host.brand && w.host.alive && w.e.phase == .Active &&
      w.e.gen == w.ptr.gen && w.ptr.idx == .here && w.e.cells.isSome) with
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      have outer := and2 hg
      have mid := and2 outer.1
      have head := and4 mid.1
      have hph := phaseOfBeq head.2.2.1
      have hgen := Nat.eq_of_beq_eq_true head.2.2.2
      have hidx := slot_of_beq mid.2
      have hcell : w.e.cells ≠ none := by
        cases hc : w.e.cells with
        | some _ => intro hn; cases hn
        | none =>
            have : w.e.cells.isSome = false := by simp only [hc]; rfl
            have hs : w.e.cells.isSome = true := outer.2
            rw [this] at hs
            cases hs
      exact prove_inv w hw hidx hph hgen hcell

theorem boolGate (b : Bool) : (b || b) = b := by cases b <;> rfl

theorem step_preserves (op : Op) (w : World) (hw : WInv w) :
    match step op w with
    | .ok w' => WInv w'
    | .err _ w' => WInv w' := by
  cases op with
  | mint b s =>
      simp only [step]
      exact stepMint_inv w b s hw
  | alloc p m v =>
      simp only [step]
      exact stepAlloc_inv w p m v hw
  | copyAlias =>
      simp only [step]
      exact copy_inv w hw
  | get =>
      simp only [step]
      exact stepGet_inv w hw
  | getOpt =>
      simp only [step]
      exact stepGetOpt_inv w hw
  | getMut =>
      simp only [step]
      exact stepGetMut_inv w hw
  | releaseKr =>
      simp only [step]
      exact stepRelease_inv w hw
  | derefChecked =>
      simp only [step, stepChecked]
      cases hl : checkedLive w with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact { hw with
            ent := hw.ent, readers_sync := hw.readers_sync, no_confuse := hw.no_confuse,
            no_dangle := hw.no_dangle, no_diverge := hw.no_diverge, proven_live := hw.proven_live,
            alias_live := hw.alias_live, host_alive := hw.host_alive, host_phase := hw.host_phase }
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
  | derefUnchecked =>
      simp only [step, stepUnchecked]
      by_cases hp : w.proven = true
      · rw [ite_eq_left hp]
        exact { hw with
            ent := hw.ent, readers_sync := hw.readers_sync, no_confuse := hw.no_confuse,
            no_dangle := hw.no_dangle, no_diverge := hw.no_diverge, proven_live := hw.proven_live,
            alias_live := hw.alias_live, host_alive := hw.host_alive, host_phase := hw.host_phase }
      · rw [ite_eq_right hp]
        exact hw
  | write v =>
      simp only [step]
      exact stepWrite_inv w w.ptr.mutable (w.proven || w.kr != 0) v hw
  | writeAlias v =>
      simp only [step]
      exact stepWrite_inv w w.aliasPtr.mutable (w.aliasProven || w.kr != 0) v hw
  | readCopy =>
      simp only [step]
      exact stepRead_inv w hw
  | takeView =>
      simp only [step]
      exact stepTake_inv w hw
  | mutSelf =>
      simp only [step]
      cases hi : (w.ptr.idx == .here) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | escapeView =>
      simp only [step]
      cases he : (w.proven || w.kr != 0) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | escapePtr =>
      simp only [step]
      cases hi : (w.ptr.idx == .here) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | safeEscape =>
      simp only [step]
      cases hi : (w.ptr.idx == .here) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | lexDrop =>
      simp only [step]
      exact stepLex_inv w hw
  | dynDrop =>
      simp only [step]
      exact stepDyn_inv w hw
  | rebind site =>
      simp only [step]
      exact stepRebind_inv w site hw
  | overwriteField depth =>
      simp only [step]
      exact tag_inv (stepOverwrite w) (stepOverwrite_inv w hw) depth
  | joinBrand same =>
      simp only [step]
      exact stepJoin_inv w same hw
  | loopBrand same =>
      simp only [step]
      exact stepLoop_inv w same hw
  | mutPass =>
      simp only [step]
      exact stepMut_inv w hw
  | addBrandField =>
      simp only [step]
      cases hb : (w.host.branded && w.host.fields != 0) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | partialDestruct =>
      simp only [step]
      cases hb : (w.host.branded && w.host.alive) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | enterCall site =>
      simp only [step]
      exact { hw with
        ent := hw.ent, readers_sync := hw.readers_sync, no_confuse := hw.no_confuse,
        no_dangle := hw.no_dangle, no_diverge := hw.no_diverge, proven_live := hw.proven_live,
        alias_live := hw.alias_live, host_alive := hw.host_alive, host_phase := hw.host_phase }
  | retagParam =>
      simp only [step]
      cases hp : w.paramActive with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact retarget_inv w hw { w.ptr with brand := some w.paramBrand }
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
  | assignAcross =>
      simp only [step]
      cases h1 : (w.paramActive && w.ptr.brand.isSome && w.ptr.brand != some w.paramBrand) with
      | true => rw [ite_eq_left (Eq.refl true)]; exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          cases h2 : (w.host.branded && w.ptr.brand.isSome && w.ptr.brand != some w.host.brand) with
          | true => rw [ite_eq_left (Eq.refl true)]; exact hw
          | false => rw [ite_eq_right Bool.false_ne_true]; exact hw
  | widen =>
      simp only [step]
      exact retarget_inv w hw { w.ptr with brand := none }
  | narrowTo =>
      simp only [step]
      exact stepNarrow_inv w hw
  | implicitNarrow =>
      simp only [step]
      exact stepImplicit_inv w hw
  | loadForeign =>
      simp only [step]
      exact retarget_inv w hw { w.ptr with idx := .foreign, brand := none }
  | saturate =>
      simp only [step]
      cases hs : (w.host.alive && w.e.phase == .Active) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact saturate_inv w hw (phaseOfBeq (and2 hs).2)
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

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

def elisionAt (w : World) : Prop :=
  (w.proven = true → step (.derefUnchecked) w = step (.derefChecked) w) ∧
  w.elisionDiverged = false ∧
  (w.proven = true → w.e.phase = .Active ∧ w.e.gen = w.ptr.gen ∧ w.ptr.idx = .here ∧ w.e.cells ≠ none)

theorem elision_at_inv (w : World) (hw : WInv w) : elisionAt w := by
  refine ⟨?_, hw.no_diverge, hw.proven_live⟩
  intro hp
  simp only [step]
  exact unchecked_eq_checked w hw hp

def krSafe (w : World) : Prop :=
  (w.e.readers > 0 → w.e.cells ≠ none) ∧
  (w.e.phase = .DeferredFree → w.e.readers > 0 ∧ w.e.cells ≠ none ∧ w.e.dropCount = 0) ∧
  ((w.e.phase = .Freed ∨ w.e.phase = .Retired) → w.e.cells = none ∧ w.e.readers = 0) ∧
  w.e.dropCount ≤ 1

theorem cells_if_readers (e : Entry) (h : EInv e) (hr : e.readers > 0) : e.cells ≠ none := by
  cases hp : e.phase with
  | Active => exact (h.active_cells hp).1
  | DeferredFree => exact (h.deferred_cells hp).1
  | Freed => exact absurd (h.quiet (Or.inl hp)).2 (Nat.ne_of_gt hr)
  | Retired => exact absurd (h.quiet (Or.inr hp)).2 (Nat.ne_of_gt hr)

theorem kr_at_inv (w : World) (hw : WInv w) : krSafe w :=
  ⟨fun hr => cells_if_readers w.e hw.ent hr,
   fun hp =>
     let d := hw.ent.deferred_cells hp
     ⟨d.2.1, d.1, d.2.2⟩,
   hw.ent.quiet, hw.ent.no_double⟩

def aliasSafe (w : World) : Prop :=
  w.typeConfused = false ∧ w.danglingView = false

theorem brand_check_elision_sound (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => elisionAt w'
    | .err _ w' => elisionAt w' := by
  have hrun := run_preserves ops w hw
  cases hr : run ops w with
  | ok w' =>
      rw [hr] at hrun
      exact elision_at_inv w' hrun
  | err _ w' =>
      rw [hr] at hrun
      exact elision_at_inv w' hrun

theorem arena_kr_deferred_free_sound (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => krSafe w'
    | .err _ w' => krSafe w' := by
  have hrun := run_preserves ops w hw
  cases hr : run ops w with
  | ok w' =>
      rw [hr] at hrun
      exact kr_at_inv w' hrun
  | err _ w' =>
      rw [hr] at hrun
      exact kr_at_inv w' hrun

theorem arena_mut_alias_type_safe (ops : List Op) (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => aliasSafe w'
    | .err _ w' => aliasSafe w' := by
  have hrun := run_preserves ops w hw
  cases hr : run ops w with
  | ok w' =>
      rw [hr] at hrun
      exact ⟨hrun.no_confuse, hrun.no_dangle⟩
  | err _ w' =>
      rw [hr] at hrun
      exact ⟨hrun.no_confuse, hrun.no_dangle⟩

theorem join_unequal_clears_elision (w : World) :
    match step (.joinBrand false) w with
    | .ok w' => w'.proven = false ∧ w'.aliasProven = false ∧ w'.e = w.e
    | .err _ _ => False := by
  simp only [step, stepJoin]
  rw [ite_eq_right Bool.false_ne_true, clearProof]
  exact ⟨rfl, rfl, rfl⟩

theorem loop_back_clears_elision (w : World) :
    match step (.loopBrand true) w with
    | .ok w' => w'.proven = false ∧ w'.aliasProven = false ∧ w'.e = w.e
    | .err _ _ => False := by
  simp only [step, stepLoop, clearProof]
  exact ⟨trivial, trivial, trivial⟩

/-! ### 可执行探针。名字给 S2.3 直接当清单用。 -/

def errIs (t : Trace) (e : AErr) : Bool :=
  match t with
  | .err e' _ => e' == e
  | _ => false

def payI64 : Payload := .obj (.scalar .i64)

def fresh (branded : Bool) (mutable : Bool) (value : Nat) : List Op :=
  [.mint branded 1, .alloc payI64 mutable value]

def cellsNone (w : World) : Bool :=
  match w.e.cells with
  | none => true
  | some _ => false

def maxReadersWorld : World :=
  let entry : Entry :=
    { gen := 0, readers := u32Max, cells := some 1, phase := .Active, dropCount := 0 }
  let brand : Brand := { site := 1, ver := 1 }
  let host : Host :=
    { alive := true, branded := false, brand := brand, writes := 1, fields := 0, ownerOutside := false }
  let ptr : Fat :=
    { idx := .here, gen := 0, mutable := true, brand := none, kind := .trivial }
  { init with e := entry, host := host, ptr := ptr, proven := true, kr := u32Max }

def f3Probes : List (String × Bool) := [
  ("unchecked fresh alloc matches checked",
    match run (fresh true true 7 ++ [.derefUnchecked]) init,
        run (fresh true true 7 ++ [.derefChecked]) init with
    | .ok a, .ok b =>
        a.lastRead == 7 && b.lastRead == 7 && a.e.gen == a.ptr.gen && a.e.phase == .Active &&
          a.ptr.idx == .here && a.elisionDiverged == false
    | _, _ => false),
  ("join different forbids unchecked",
    match run (fresh true true 7 ++ [.joinBrand false]) init with
    | .ok w =>
        w.proven == false && w.e.phase == .Active && w.e.gen == w.ptr.gen &&
          errIs (step .derefUnchecked w) .E0329 &&
          match step .derefChecked w with
          | .ok r => r.lastRead == 7
          | _ => false
    | _ => false),
  ("join same keeps unchecked",
    match run (fresh true true 7 ++ [.joinBrand true, .derefUnchecked]) init with
    | .ok w => w.lastRead == 7 && w.proven == true && w.e.phase == .Active
    | _ => false),
  ("loop back edge clears elision",
    match run (fresh true true 7 ++ [.loopBrand true]) init with
    | .ok w =>
        w.proven == false && w.e.phase == .Active && w.e.gen == w.ptr.gen &&
          errIs (step .derefUnchecked w) .E0329 &&
          match step .derefChecked w with
          | .ok r => r.lastRead == 7
          | _ => false
    | _ => false),
  ("dyn drop with KR defers",
    match run (fresh false true 7 ++ [.get, .dynDrop]) init with
    | .ok w =>
        w.e.phase == .DeferredFree && w.e.readers == 1 && w.kr == 1 && w.e.dropCount == 0 &&
          w.host.alive == false && w.e.gen == 1 &&
          match w.e.cells with
          | some 7 => true
          | _ => false
    | _ => false),
  ("release after deferred frees once",
    match run (fresh false true 7 ++ [.get, .dynDrop, .releaseKr]) init with
    | .ok w =>
        w.e.phase == .Freed && w.e.dropCount == 1 && w.e.readers == 0 && w.kr == 0 && cellsNone w
    | _ => false),
  ("deferred binding still reads",
    match run (fresh false true 7 ++ [.get, .dynDrop, .readCopy]) init with
    | .ok w => w.lastRead == 7 && w.e.phase == .DeferredFree && w.danglingView == false
    | _ => false),
  ("lex drop with KR = E0202",
    match run (fresh false true 7 ++ [.get, .lexDrop]) init with
    | .err .E0202 w => w.e.phase == .Active && w.e.readers == 1 && w.kr == 1 && w.e.dropCount == 0
    | _ => false),
  ("zero KR drop frees once",
    match run [.mint false 1, .lexDrop] init with
    | .ok w => w.e.phase == .Freed && w.e.dropCount == 1 && w.e.readers == 0 &&
        w.host.alive == false && cellsNone w && w.e.gen == 1
    | _ => false),
  ("nested field overwrite branded = E0333",
    match run [.mint true 1, .overwriteField 2] init with
    | .err .E0333 w => w.pathDepth == 2 && w.e.phase == .Active && w.host.alive == true
    | _ => false),
  ("unbranded field overwrite kills",
    match run (fresh false true 7 ++ [.overwriteField 1]) init with
    | .ok w => w.e.phase == .Freed && w.proven == false && w.pathDepth == 1 && w.e.dropCount == 1 &&
        cellsNone w
    | _ => false),
  ("second brand field = E0332",
    errIs (run [.mint true 1, .addBrandField] init) .E0332),
  ("partial destruct = E0334",
    errIs (run [.mint true 1, .partialDestruct] init) .E0334),
  ("mut pass unbranded kills elision",
    match run (fresh false true 7 ++ [.mutPass]) init with
    | .ok w => w.proven == false && w.host.ownerOutside == true && w.e.phase == .Active &&
        w.host.alive == true && w.e.gen == w.ptr.gen
    | _ => false),
  ("mut pass branded = E0105",
    errIs (run [.mint true 1, .mutPass] init) .E0105),
  ("mut pass then callee drop defers",
    match run (fresh false true 7 ++ [.get, .mutPass, .dynDrop]) init with
    | .ok w => w.e.phase == .DeferredFree && w.e.readers == 1 && w.e.dropCount == 0 &&
        match w.e.cells with
        | some 7 => true
        | _ => false
    | _ => false),
  ("alias writes no typeConfusion",
    match run (fresh false true 1 ++ [.copyAlias, .writeAlias 4, .readCopy]) init with
    | .ok w => w.lastRead == 4 && w.typeConfused == false && w.danglingView == false &&
        w.elisionDiverged == false
    | _ => false),
  ("readonly write = E0324",
    errIs (run (fresh false false 1 ++ [.write 3]) init) .E0324),
  ("trivial takeView = E0325",
    errIs (run (fresh false true 1 ++ [.takeView]) init) .E0325),
  ("mut self = E0325",
    errIs (run (fresh false true 1 ++ [.mutSelf]) init) .E0325),
  ("escape view = E0328",
    errIs (run (fresh false true 1 ++ [.escapeView]) init) .E0328),
  ("local escape ptr = E0322",
    errIs (run (fresh false true 1 ++ [.escapePtr]) init) .E0322),
  ("safe escape still E0322",
    errIs (run (fresh false true 1 ++ [.safeEscape]) init) .E0322),
  ("slice elem string = E0327",
    errIs (run [.mint false 1, .alloc (.slice .string) true 0] init) .E0327),
  ("slice elem i64 writable",
    match run [.mint false 1, .alloc (.slice (.scalar .i64)) true 3, .write 8] init with
    | .ok w => w.ptr.kind == .slice && w.ptr.mutable == true &&
        match w.e.cells with
        | some 8 => true
        | _ => false
    | _ => false),
  ("slice mut self = E0325",
    errIs (run [.mint false 1, .alloc (.slice (.scalar .i64)) true 3, .mutSelf] init) .E0325),
  ("readonly slice write = E0324",
    errIs (run [.mint false 1, .alloc (.slice (.scalar .i64)) false 3, .write 1] init) .E0324),
  ("arena(mut) string = E0323",
    errIs (run [.mint false 1, .alloc (.obj .string) true 0] init) .E0323),
  ("arena string = E0327",
    errIs (run [.mint false 1, .alloc (.obj .string) false 0] init) .E0327),
  ("arena(mut) str = E0323",
    errIs (run [.mint false 1, .alloc (.obj .arenaStr) true 0] init) .E0323),
  ("arena str view holds KR",
    match run [.mint false 1, .alloc (.obj .arenaStr) false 0, .takeView] init with
    | .ok w => w.kr == 1 && w.e.readers == 1 && w.e.phase == .Active && w.ptr.kind == .arenaStr
    | _ => false),
  ("frozen vec immutable stores",
    match run [.mint false 1, .alloc (.obj (.vec (.scalar .i64))) false 0] init with
    | .ok w => w.e.phase == .Active && w.proven == true
    | _ => false),
  ("frozen vec mutable = E0323",
    errIs (run [.mint false 1, .alloc (.obj (.vec (.scalar .i64))) true 0] init) .E0323),
  ("narrow foreign = BrandMismatch",
    errIs (run (fresh true true 7 ++ [.loadForeign, .narrowTo]) init) .brandMismatch),
  ("narrow stale = Invalid",
    errIs (run (fresh true true 7 ++ [.dynDrop, .narrowTo]) init) .invalid),
  ("narrow match sets proven",
    match run (fresh true true 7 ++ [.widen, .narrowTo]) init with
    | .ok w => w.proven == true && w.ptr.idx == .here && w.ptr.brand == some w.host.brand &&
        w.e.phase == .Active
    | _ => false),
  ("implicit narrow mismatch = E0330",
    errIs (run (fresh true true 7 ++ [.enterCall 1, .retagParam, .implicitNarrow]) init) .E0330),
  ("cross brand assign = E0321",
    errIs (run (fresh true true 7 ++ [.enterCall 1, .assignAcross]) init) .E0321),
  ("call brands fresh per entry",
    match run [.enterCall 3, .enterCall 3] init with
    | .ok w => w.prevParam.site == 3 && w.paramBrand.site == 3 && w.prevParam.ver == 1 &&
        w.paramBrand.ver == 2 && w.prevParam.ver != w.paramBrand.ver
    | _ => false),
  ("rebind mints fresh brand",
    match run [.mint true 1, .rebind 7] init with
    | .ok w => w.host.brand.site == 7 && w.host.brand.ver == 2 && w.serial == 2 &&
        w.host.alive == true && w.e.phase == .Active && w.proven == false && w.host.branded == true
    | _ => false),
  ("gen u32Max retires",
    match run (fresh false true 7 ++ [.saturate, .lexDrop]) init with
    | .ok w => w.e.phase == .Retired && w.e.gen == u32Max && w.e.dropCount == 1 &&
        w.e.readers == 0 && cellsNone w && errIs (step (.mint false 1) w) .stuck
    | _ => false),
  ("deferred at u32Max releases to retired",
    match run (fresh false true 7 ++ [.get, .saturate, .dynDrop]) init with
    | .ok w =>
        w.e.phase == .DeferredFree && w.e.gen == u32Max && w.e.dropCount == 0 && w.e.readers == 1 &&
          match step .releaseKr w with
          | .ok w2 => w2.e.phase == .Retired && w2.e.dropCount == 1 && w2.e.readers == 0 &&
              w2.kr == 0 && cellsNone w2
          | _ => false
    | _ => false),
  ("reader overflow sticks",
    match step .get maxReadersWorld with
    | .err .overflow w => w.e.readers == u32Max && w.kr == u32Max && w.e.phase == .Active
    | _ => false),
  ("getOpt stale acquires nothing",
    match run (fresh false true 7 ++ [.dynDrop, .getOpt]) init with
    | .ok w => w.e.readers == 0 && w.kr == 0 && w.e.phase == .Freed &&
        errIs (step .get w) .invalid
    | _ => false),
  ("widen drops elision keeps checked",
    match run (fresh true true 7 ++ [.widen]) init with
    | .ok w => w.proven == false && errIs (step .derefUnchecked w) .E0329 &&
        match step .derefChecked w with
        | .ok r => r.lastRead == 7
        | _ => false
    | _ => false),
  ("direct unchecked without proof = E0329",
    errIs (step .derefUnchecked init) .E0329),
  ("proven write elides KR",
    match run (fresh false true 1 ++ [.write 9]) init with
    | .ok w => w.e.readers == 0 && w.kr == 0 && w.typeConfused == false &&
        match w.e.cells with
        | some 9 => true
        | _ => false
    | _ => false),
  ("double mint without drop stuck",
    errIs (run [.mint false 1, .mint false 1] init) .stuck),
  ("getMut readonly = E0324",
    errIs (run (fresh false false 1 ++ [.getMut]) init) .E0324),
  ("arena str getMut = E0324",
    errIs (run [.mint false 1, .alloc (.obj .arenaStr) false 0, .getMut] init) .E0324)
]

def requiredF3 : List String := [
  "unchecked fresh alloc matches checked",
  "join different forbids unchecked",
  "join same keeps unchecked",
  "loop back edge clears elision",
  "dyn drop with KR defers",
  "release after deferred frees once",
  "lex drop with KR = E0202",
  "nested field overwrite branded = E0333",
  "second brand field = E0332",
  "partial destruct = E0334",
  "mut pass unbranded kills elision",
  "mut pass branded = E0105",
  "alias writes no typeConfusion",
  "trivial takeView = E0325",
  "escape view = E0328",
  "local escape ptr = E0322",
  "safe escape still E0322",
  "slice elem string = E0327",
  "gen u32Max retires",
  "rebind mints fresh brand"
]

def probeHas (ps : List (String × Bool)) (name : String) : Bool :=
  ps.any (fun p => p.1 == name && p.2)

theorem requiredF3_present : requiredF3.all (probeHas f3Probes) = true := rfl

theorem f3Probes_ok : f3Probes.all (fun p => p.2) = true := rfl

end JennyCore.ArenaBrand
