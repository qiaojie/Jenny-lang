/-
  JennyCore/ArenaBrand.lean — F3

  两槽 arena 表。相位是 `Active | DeferredFree | Freed | Retired`。
  胖指针槽位是 `Option SlotId`（`none` 表示空指针）。
  品牌是 `(mintSite, ssaVersion)`。每次 `mint` / `enterCall` 用递增序号铸造，
  并记入 `brandTarget`。静态免检只读宿主是否仍在作用域、以及动态检查留下的
  `proven` 标记，不读表项的 `phase` / `gen` / `cells`。

  模型容量：两个槽、两条宿主、一个调用帧形参宿主、两份胖指针。
  第三块同时存活的域无法再 mint。转移不按探针名分叉。
  P-07 §3.3 仍是待合入提案：`mut self` 按该提案记 `E0325`。
  现行 next/04 的冻结 `Vec` 例外留在 `Predicates.arenaStorable`，本文件用
  `arenaStorableP07` 与 `SpecRegime` 把两套门禁拆开。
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

theorem not_or_bool {a b : Bool} (ha : (!a) = true) (hb : (!b) = true) : (!(a || b)) = true := by
  cases a with
  | false =>
      cases b with
      | false => rfl
      | true => cases hb
  | true => cases ha

theorem and_bool {a b : Bool} (ha : a = true) (hb : b = true) : (a && b) = true := by
  rw [ha, hb]
  rfl

inductive Phase where
  | Active
  | DeferredFree
  | Freed
  | Retired
  deriving DecidableEq, BEq, Repr

inductive SlotId where
  | s0
  | s1
  deriving DecidableEq, BEq, Repr, Inhabited

def otherSlot : SlotId → SlotId
  | .s0 => .s1
  | .s1 => .s0

inductive ObjKind where
  | trivial
  | arenaStr
  | slice
  deriving DecidableEq, BEq, Repr

inductive Fault where
  | typeConfusion
  | danglingView
  | staleAccess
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

inductive SpecRegime where
  | next04
  | p07
  deriving DecidableEq, BEq, Repr

inductive SumPayload where
  | intArm (n : Nat)
  | flagArm (b : Bool)
  deriving DecidableEq, BEq, Repr

structure Entry where
  gen : Nat
  birthGen : Nat
  readers : Nat
  cells : Option Nat
  phase : Phase
  dropCount : Nat
  optField : Option Nat
  sumField : SumPayload
  sliceData : List Nat
  deriving Repr

structure EInv (e : Entry) : Prop where
  gen_le : e.gen ≤ u32Max
  active_birth : e.phase = .Active → e.birthGen = e.gen
  active_cells : e.phase = .Active → e.cells ≠ none ∧ e.dropCount = 0
  deferred_cells : e.phase = .DeferredFree → e.cells ≠ none ∧ e.readers > 0 ∧ e.dropCount = 0
  quiet : e.phase = .Freed ∨ e.phase = .Retired → e.cells = none ∧ e.readers = 0
  retired_gen : e.phase = .Retired → e.gen = u32Max
  no_double : e.dropCount ≤ 1

structure Brand where
  site : Nat
  ver : Nat
  deriving DecidableEq, BEq, Repr

theorem brand_eq_of_beq {a b : Brand} (h : (a == b) = true) : a = b := by
  cases a with
  | mk s1 v1 =>
      cases b with
      | mk s2 v2 =>
          simp only [BEq.beq] at h
          have ⟨hs, hv⟩ := and2 h
          have hs' : s1 = s2 := Nat.eq_of_beq_eq_true hs
          have hv' : v1 = v2 := Nat.eq_of_beq_eq_true hv
          subst hs'
          subst hv'
          rfl

theorem brand_beq_refl (b : Brand) : (b == b) = true := by
  cases b with
  | mk s v =>
      show instBEqBrand.beq { site := s, ver := v } { site := s, ver := v } = true
      unfold instBEqBrand.beq
      dsimp
      have hs : (s == s) = true := by
        show decide (s = s) = true
        exact decide_eq_true rfl
      have hv : (v == v) = true := by
        show decide (v = v) = true
        exact decide_eq_true rfl
      rw [hs, hv]
      rfl

inductive Payload where
  | obj (t : STy)
  | slice (elem : STy)
  deriving Repr

/-! P-07 裁撤冻结 `Vec` 之后的存储谓词。裸 `.slice` 是视图，不在此列；
    `arena []U` 编码为 `.arena (.slice U)`。 -/
def arenaStorableP07 : STy → Bool
  | .scalar _ | .lit | .unit | .arenaStr => true
  | .handle _ | .gcWeak _ => true
  | .arena (.slice u) | .arenaMut (.slice u) | .arenaBrand (.slice u) => arenaStorableP07 u
  | .arena t | .arenaMut t | .arenaBrand t => arenaStorableP07 t
  | .prod a b => arenaStorableP07 a && arenaStorableP07 b
  | .result a b => arenaStorableP07 a && arenaStorableP07 b
  | .struct hook f | .enum hook f => hook.isEmpty && arenaStorableP07 f
  | .opt t | .array t => arenaStorableP07 t
  | _ => false

theorem arenaStorableP07_implies_trivialCopy (t : STy) :
    arenaStorableP07 t = true → isTrivialCopy t = true := by
  induction t with
  | scalar _ => intro _; rfl
  | lit => intro _; rfl
  | unit => intro _; rfl
  | arenaStr => intro _; rfl
  | handle _ => intro _; rfl
  | gcWeak _ => intro _; rfl
  | arena _ _ => intro _; rfl
  | arenaMut _ _ => intro _; rfl
  | arenaBrand _ _ => intro _; rfl
  | prod _ _ iha ihb =>
      intro h
      simp only [arenaStorableP07] at h
      have ⟨ha, hb⟩ := and2 h
      have ia := iha ha
      have ib := ihb hb
      simp only [isTrivialCopy, needsDrop, isView] at ia ib ⊢
      have ⟨hna, hia⟩ := and2 ia
      have ⟨hnb, hib⟩ := and2 ib
      exact and_bool (not_or_bool hna hnb) (not_or_bool hia hib)
  | result _ _ iha ihb =>
      intro h
      simp only [arenaStorableP07] at h
      have ⟨ha, hb⟩ := and2 h
      have ia := iha ha
      have ib := ihb hb
      simp only [isTrivialCopy, needsDrop, isView] at ia ib ⊢
      have ⟨hna, hia⟩ := and2 ia
      have ⟨hnb, hib⟩ := and2 ib
      exact and_bool (not_or_bool hna hnb) (not_or_bool hia hib)
  | struct hook _ ih =>
      intro h
      cases hook with
      | nil =>
          simp only [arenaStorableP07, List.isEmpty] at h
          exact ih h
      | cons _ _ =>
          simp only [arenaStorableP07, List.isEmpty] at h
          cases h
  | enum hook _ ih =>
      intro h
      cases hook with
      | nil =>
          simp only [arenaStorableP07, List.isEmpty] at h
          exact ih h
      | cons _ _ =>
          simp only [arenaStorableP07, List.isEmpty] at h
          cases h
  | opt _ ih =>
      intro h
      simp only [arenaStorableP07] at h
      exact ih h
  | array _ ih =>
      intro h
      simp only [arenaStorableP07] at h
      exact ih h
  | str => intro h; simp only [arenaStorableP07] at h; cases h
  | string => intro h; simp only [arenaStorableP07] at h; cases h
  | slice _ => intro h; simp only [arenaStorableP07] at h; cases h
  | vec _ => intro h; simp only [arenaStorableP07] at h; cases h
  | heap _ => intro h; simp only [arenaStorableP07] at h; cases h
  | heapOpt _ => intro h; simp only [arenaStorableP07] at h; cases h
  | handleOwn _ => intro h; simp only [arenaStorableP07] at h; cases h
  | handleOwnOpt _ => intro h; simp only [arenaStorableP07] at h; cases h
  | borrow _ => intro h; simp only [arenaStorableP07] at h; cases h
  | borrowMut _ => intro h; simp only [arenaStorableP07] at h; cases h
  | bumpArena => intro h; simp only [arenaStorableP07] at h; cases h
  | gc _ => intro h; simp only [arenaStorableP07] at h; cases h
  | gcOpt _ => intro h; simp only [arenaStorableP07] at h; cases h
  | dyn => intro h; simp only [arenaStorableP07] at h; cases h
  | fnTy => intro h; simp only [arenaStorableP07] at h; cases h
  | heapDyn => intro h; simp only [arenaStorableP07] at h; cases h
  | heapFn => intro h; simp only [arenaStorableP07] at h; cases h
  | gcDyn => intro h; simp only [arenaStorableP07] at h; cases h
  | gcFn => intro h; simp only [arenaStorableP07] at h; cases h
  | raw _ => intro h; simp only [arenaStorableP07] at h; cases h
  | shared _ _ => intro h; simp only [arenaStorableP07] at h; cases h
  | sharedWeak _ _ => intro h; simp only [arenaStorableP07] at h; cases h
  | fiber => intro h; simp only [arenaStorableP07] at h; cases h
  | param _ => intro h; simp only [arenaStorableP07] at h; cases h
  | alias0 _ => intro h; simp only [arenaStorableP07] at h; cases h
  | alias1 _ _ => intro h; simp only [arenaStorableP07] at h; cases h

def checkObj (regime : SpecRegime) (mutable : Bool) (t : STy) : Option AErr :=
  match regime with
  | .next04 =>
      if mutable && !isTrivialCopy t then some .E0323
      else if !arenaStorable t then some .E0327
      else none
  | .p07 =>
      if !arenaStorableP07 t then some .E0327
      else if mutable && !isTrivialCopy t then some .E0323
      else none

def checkPayload (regime : SpecRegime) (mutable : Bool) : Payload → Option AErr
  | .slice elem =>
      match regime with
      | .next04 => some .E0327
      | .p07 => if arenaStorableP07 elem then none else some .E0327
  | .obj .arenaStr => if mutable then some .E0323 else none
  | .obj t => checkObj regime mutable t

def kindOf : Payload → ObjKind
  | .slice _ => .slice
  | .obj .arenaStr => .arenaStr
  | .obj _ => .trivial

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
      active_birth := by intro hp; rw [hphase] at hp; cases hp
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
      active_birth := by intro hp; rw [hphase] at hp; cases hp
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
    active_birth := by intro hpa; rw [hphase] at hpa; cases hpa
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
  | DeferredFree => unfold destroy; simp only [hp]
  | Freed => unfold destroy; simp only [hp]
  | Retired => unfold destroy; simp only [hp]

theorem destroy_birthGen (e : Entry) : (destroy e).birthGen = e.birthGen := by
  cases hp : e.phase with
  | Active =>
      unfold destroy
      simp only [hp]
      cases hz : (e.readers == 0) with
      | true => rw [ite_eq_left (Eq.refl true)]; rfl
      | false => rw [ite_eq_right Bool.false_ne_true]; rfl
  | DeferredFree => unfold destroy; simp only [hp]
  | Freed => unfold destroy; simp only [hp]
  | Retired => unfold destroy; simp only [hp]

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
    have hgen : (finishEntry e).gen = u32Max := by simp only [finishEntry]; exact hg
    exact {
      gen_le := by simpa [finishEntry] using hgle
      active_birth := by intro hp; rw [hphase] at hp; cases hp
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
      active_birth := by intro hp; rw [hphase] at hp; cases hp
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
    active_birth := by intro _; exact h.active_birth hp
    active_cells := by intro _; exact ⟨hc.1, hc.2⟩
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
    active_birth := by
      intro ha
      have : (decEntry e).phase = .DeferredFree := by simp only [decEntry]; exact hp
      rw [this] at ha
      cases ha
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
  { e with
    birthGen := e.gen
    phase := .Active
    cells := some 0
    readers := 0
    dropCount := 0
    optField := some 1
    sumField := .intArm 1
    sliceData := [0] }

theorem minted_ent (e : Entry) (h : EInv e) : EInv (mintedEntry e) := by
  exact {
    gen_le := h.gen_le
    active_birth := by intro _; rfl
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
    active_birth := by intro hpa; rw [hphase] at hpa; exact h.active_birth hpa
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
    active_birth := by intro _; exact h.active_birth hp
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

theorem cells_if_readers (e : Entry) (h : EInv e) (hr : e.readers > 0) : e.cells ≠ none := by
  cases hp : e.phase with
  | Active => exact (h.active_cells hp).1
  | DeferredFree => exact (h.deferred_cells hp).1
  | Freed => exact absurd (h.quiet (Or.inl hp)).2 (Nat.ne_of_gt hr)
  | Retired => exact absurd (h.quiet (Or.inr hp)).2 (Nat.ne_of_gt hr)

theorem phase_if_readers (e : Entry) (h : EInv e) (hr : e.readers > 0) :
    e.phase = .Active ∨ e.phase = .DeferredFree := by
  cases hp : e.phase with
  | Active => exact Or.inl rfl
  | DeferredFree => exact Or.inr rfl
  | Freed => exact absurd (h.quiet (Or.inl hp)).2 (Nat.ne_of_gt hr)
  | Retired => exact absurd (h.quiet (Or.inr hp)).2 (Nat.ne_of_gt hr)

theorem phaseOfBeq {p q : Phase} (h : (p == q) = true) : p = q := by
  cases p <;> cases q <;> first | rfl | cases h

structure Fat where
  slot : Option SlotId
  gen : Nat
  mutable : Bool
  brand : Option Brand
  kind : ObjKind
  deriving Repr

structure Host where
  alive : Bool
  branded : Bool
  brand : Brand
  slot : Option SlotId
  boundGen : Nat
  ownerOutside : Bool
  fields : Nat
  deriving Repr

def zeroBrand : Brand := { site := 0, ver := 0 }

def nullFat : Fat :=
  { slot := none, gen := 0, mutable := false, brand := none, kind := .trivial }

def deadHost : Host :=
  { alive := false, branded := false, brand := zeroBrand, slot := none,
    boundGen := 0, ownerOutside := false, fields := 0 }

structure World where
  e0 : Entry
  e1 : Entry
  host0 : Host
  host1 : Host
  focus : SlotId
  ptr : Fat
  aliasPtr : Fat
  proven : Bool
  aliasProven : Bool
  ptrKr : Option (SlotId × Nat)
  aliasKr : Option (SlotId × Nat)
  kr0 : Nat
  kr1 : Nat
  serial : Nat
  lastRead : Nat
  paramHost : Host
  paramActive : Bool
  prevParam : Brand
  pathDepth : Nat
  localHeld : Bool
  localOpt : Option Nat
  localSum : Option SumPayload
  inPlaceOpt : Option (SlotId × Option Nat)
  inPlaceSum : Option (SlotId × SumPayload)
  viewOn : Option SlotId
  deriving Repr

def entryAt (w : World) : SlotId → Entry
  | .s0 => w.e0
  | .s1 => w.e1

@[simp] theorem entryAt_s0 (w : World) : entryAt w .s0 = w.e0 := rfl
@[simp] theorem entryAt_s1 (w : World) : entryAt w .s1 = w.e1 := rfl

def hostAt (w : World) : SlotId → Host
  | .s0 => w.host0
  | .s1 => w.host1

def krAt (w : World) : SlotId → Nat
  | .s0 => w.kr0
  | .s1 => w.kr1

def brandHit (h : Host) (b : Brand) : Bool :=
  h.alive && h.branded && (h.brand == b)

/-- 铸造记录。只读宿主字段里记下的 `(slot, boundGen)`，不读表项相位。 -/
def brandTarget (w : World) (b : Brand) : Option (SlotId × Nat) :=
  if brandHit w.host0 b then some (.s0, w.host0.boundGen)
  else if brandHit w.host1 b then some (.s1, w.host1.boundGen)
  else if w.paramActive && brandHit w.paramHost b then
    match w.paramHost.slot with
    | some sid => some (sid, w.paramHost.boundGen)
    | none => none
  else none

def HostOk (h : Host) (sid : SlotId) (e : Entry) : Prop :=
  h.alive = true →
    h.slot = some sid ∧ e.phase = .Active ∧
      (h.branded = true → e.gen = h.boundGen ∧ e.cells ≠ none)

def ParamOk (w : World) : Prop :=
  w.paramActive = true →
    w.paramHost.alive = true ∧ w.paramHost.branded = true ∧
      ∃ sid, w.paramHost.slot = some sid ∧
        (entryAt w sid).phase = .Active ∧
        (entryAt w sid).gen = w.paramHost.boundGen ∧
        (entryAt w sid).cells ≠ none

def Agrees (p : Fat) (h : Host) (sid : SlotId) : Prop :=
  p.brand = some h.brand → h.alive = true → h.branded = true →
    p.slot = some sid ∧ p.gen = h.boundGen

def ParamAgrees (w : World) (p : Fat) : Prop :=
  w.paramActive = true → p.brand = some w.paramHost.brand →
    ∃ sid, w.paramHost.slot = some sid ∧ p.slot = some sid ∧ p.gen = w.paramHost.boundGen

def PtrOk (w : World) (p : Fat) : Prop :=
  Agrees p w.host0 .s0 ∧ Agrees p w.host1 .s1 ∧ ParamAgrees w p

def LivePtr (w : World) (p : Fat) : Prop :=
  ∃ sid, p.slot = some sid ∧
    (entryAt w sid).phase = .Active ∧
    (entryAt w sid).gen = p.gen ∧
    (entryAt w sid).cells ≠ none

def brandVer : Option Brand → Nat
  | none => 0
  | some b => b.ver

def VerOk (w : World) : Prop :=
  w.host0.brand.ver ≤ w.serial ∧
  w.host1.brand.ver ≤ w.serial ∧
  w.paramHost.brand.ver ≤ w.serial ∧
  brandVer w.ptr.brand ≤ w.serial ∧
  brandVer w.aliasPtr.brand ≤ w.serial

def ViewOk (w : World) : Prop :=
  match w.viewOn with
  | none => True
  | some sid => (entryAt w sid).readers > 0

def KrBindOk (w : World) : Option (SlotId × Nat) → Prop
  | none => True
  | some (sid, g) => (entryAt w sid).readers > 0 ∧ (entryAt w sid).birthGen = g

def clearKrOn (sid : SlotId) : Option (SlotId × Nat) → Option (SlotId × Nat)
  | none => none
  | some (s, g) => if s == sid then none else some (s, g)

def bumpKr (sid : SlotId) : Option (SlotId × Nat) → Option (SlotId × Nat)
  | none => none
  | some (s, g) => if s == sid then some (s, u32Max) else some (s, g)

structure WInv (w : World) : Prop where
  e0 : EInv w.e0
  e1 : EInv w.e1
  sync0 : w.kr0 = w.e0.readers
  sync1 : w.kr1 = w.e1.readers
  h0 : HostOk w.host0 .s0 w.e0
  h1 : HostOk w.host1 .s1 w.e1
  param : ParamOk w
  ptr : PtrOk w w.ptr
  ali : PtrOk w w.aliasPtr
  proven : w.proven = true → LivePtr w w.ptr
  aliP : w.aliasProven = true → LivePtr w w.aliasPtr
  ptrKr : KrBindOk w w.ptrKr
  aliasKr : KrBindOk w w.aliasKr
  noInPlace : w.inPlaceOpt = none ∧ w.inPlaceSum = none
  ver : VerOk w
  view : ViewOk w
  distinct :
    (w.host0.alive = true → w.host1.alive = true →
      w.host0.branded = true → w.host1.branded = true → w.host0.brand ≠ w.host1.brand) ∧
    (w.paramActive = true → w.paramHost.brand ≠ w.host0.brand) ∧
    (w.paramActive = true → w.paramHost.brand ≠ w.host1.brand)

def initEntry : Entry :=
  { gen := 0, birthGen := 0, readers := 0, cells := none, phase := .Freed, dropCount := 0,
    optField := none, sumField := .intArm 0, sliceData := [] }

def init : World :=
  { e0 := initEntry, e1 := initEntry, host0 := deadHost, host1 := deadHost,
    focus := .s0, ptr := nullFat, aliasPtr := nullFat, proven := false,
    aliasProven := false, ptrKr := none, aliasKr := none,
    kr0 := 0, kr1 := 0, serial := 0, lastRead := 0,
    paramHost := deadHost, paramActive := false, prevParam := zeroBrand,
    pathDepth := 0, localHeld := false, localOpt := none, localSum := none,
    inPlaceOpt := none, inPlaceSum := none,
    viewOn := none }

theorem init_ent : EInv initEntry where
  gen_le := Nat.zero_le _
  active_birth := by intro h; cases h
  active_cells := by intro h; cases h
  deferred_cells := by intro h; cases h
  quiet := by intro _; exact ⟨rfl, rfl⟩
  retired_gen := by intro h; cases h
  no_double := Nat.zero_le _

theorem init_inv : WInv init where
  e0 := init_ent
  e1 := init_ent
  sync0 := rfl
  sync1 := rfl
  h0 := by intro h; cases h
  h1 := by intro h; cases h
  param := by intro h; cases h
  ptr := ⟨(by intro h; cases h), (by intro h; cases h), (by intro h; cases h)⟩
  ali := ⟨(by intro h; cases h), (by intro h; cases h), (by intro h; cases h)⟩
  proven := by intro h; cases h
  aliP := by intro h; cases h
  ptrKr := trivial
  aliasKr := trivial
  noInPlace := ⟨rfl, rfl⟩
  ver := ⟨Nat.zero_le _, Nat.zero_le _, Nat.zero_le _, Nat.zero_le _, Nat.zero_le _⟩
  view := trivial
  distinct := ⟨(by intro h; cases h), (by intro h; cases h), (by intro h; cases h)⟩

def ptrBrandElide (w : World) (p : Fat) : Bool :=
  match p.brand with
  | none => false
  | some b =>
      brandHit w.host0 b || brandHit w.host1 b ||
        (w.paramActive && brandHit w.paramHost b)

def brandElide (w : World) : Bool :=
  ptrBrandElide w w.ptr

/-- 静态免检。只读品牌、宿主是否存活、以及动态检查留下的标记。 -/
def canElideStatic (w : World) : Bool :=
  brandElide w || w.proven

theorem hit_alive (h : Host) (b : Brand) (hb : brandHit h b = true) :
    h.alive = true ∧ h.branded = true ∧ h.brand = b := by
  unfold brandHit at hb
  have h3 := and3 hb
  exact ⟨h3.1, h3.2.1, brand_eq_of_beq h3.2.2⟩

theorem cells_some (c : Option Nat) (h : c ≠ none) : ∃ n, c = some n := by
  cases c with
  | none => exact absurd rfl h
  | some n => exact ⟨n, rfl⟩

theorem ptr_brand_implies_live (w : World) (hw : WInv w) (p : Fat) (hpOk : PtrOk w p)
    (hb : ptrBrandElide w p = true) : LivePtr w p := by
  unfold ptrBrandElide at hb
  cases hbr : p.brand with
  | none => simp only [hbr] at hb; cases hb
  | some b =>
      simp only [hbr] at hb
      have hagree := hpOk.1
      cases h0 : brandHit w.host0 b with
      | true =>
          have hp := hit_alive w.host0 b h0
          have hs := hw.h0 hp.1
          have hg := hs.2.2 hp.2.1
          have hslot : p.slot = some .s0 ∧ p.gen = w.host0.boundGen := by
            have hb0 : p.brand = some w.host0.brand := by rw [hbr, hp.2.2]
            exact hagree hb0 hp.1 hp.2.1
          exact ⟨.s0, hslot.1, hs.2.1, by rw [hslot.2]; exact hg.1, hg.2⟩
      | false =>
          cases h1 : brandHit w.host1 b with
          | true =>
              have hp := hit_alive w.host1 b h1
              have hs := hw.h1 hp.1
              have hg := hs.2.2 hp.2.1
              have hslot : p.slot = some .s1 ∧ p.gen = w.host1.boundGen := by
                have hb1 : p.brand = some w.host1.brand := by rw [hbr, hp.2.2]
                exact hpOk.2.1 hb1 hp.1 hp.2.1
              exact ⟨.s1, hslot.1, hs.2.1, by rw [hslot.2]; exact hg.1, hg.2⟩
          | false =>
              have hparam : (w.paramActive && brandHit w.paramHost b) = true := by
                have hfalse : (brandHit w.host0 b || brandHit w.host1 b) = false := by
                  rw [h0, h1]; rfl
                rw [hfalse] at hb
                simp only [Bool.false_or] at hb
                exact hb
              have ⟨hact, hhit⟩ := and2 hparam
              have hp := hit_alive w.paramHost b hhit
              have hok := hw.param hact
              have hex := hok.2.2
              obtain ⟨sid, hs, hph, hgen, hcell⟩ := hex
              have hptr := hpOk.2.2 hact
              have hbP : p.brand = some w.paramHost.brand := by rw [hbr, hp.2.2]
              obtain ⟨sid', hs', hps, hpg⟩ := hptr hbP
              cases sid with
              | s0 =>
                  cases sid' with
                  | s0 => exact ⟨.s0, hps, hph, by rw [hpg]; exact hgen, hcell⟩
                  | s1 =>
                      have hbad : some SlotId.s0 = some SlotId.s1 := by rw [← hs, hs']
                      cases hbad
              | s1 =>
                  cases sid' with
                  | s1 => exact ⟨.s1, hps, hph, by rw [hpg]; exact hgen, hcell⟩
                  | s0 =>
                      have hbad : some SlotId.s1 = some SlotId.s0 := by rw [← hs, hs']
                      cases hbad

theorem static_brand_implies_slot_live (w : World) (hw : WInv w)
    (hb : brandElide w = true) : LivePtr w w.ptr :=
  ptr_brand_implies_live w hw w.ptr hw.ptr hb

def readViewPhys (cells : Option Nat) : Except Fault Nat :=
  match cells with
  | none => .error .danglingView
  | some n => .ok n

def readOptInPlace (marked current : Option Nat) : Except Fault Nat :=
  match marked, current with
  | some _, none => .error .typeConfusion
  | some n, some v => if n == v then .ok v else .error .typeConfusion
  | none, _ => .error .typeConfusion

def readCopied (copied : Option Nat) : Option Nat :=
  copied

def readSumInPlace (borrowed current : SumPayload) : Except Fault Nat :=
  match borrowed, current with
  | .intArm n, .intArm m => if n == m then .ok m else .error .typeConfusion
  | .intArm _, .flagArm _ => .error .typeConfusion
  | .flagArm b, .flagArm c => if b == c then .ok 0 else .error .typeConfusion
  | .flagArm _, .intArm _ => .error .typeConfusion

def readSumCopy (arm : SumPayload) : Nat :=
  match arm with
  | .intArm n => n
  | .flagArm _ => 0

def clearOptField (e : Entry) : Entry :=
  { e with optField := none }

def flipSum (e : Entry) : Entry :=
  { e with sumField := .flagArm true }

def demoEntry : Entry :=
  { gen := 0, birthGen := 0, readers := 1, cells := some 1, phase := .Active, dropCount := 0,
    optField := some 3, sumField := .intArm 4, sliceData := [4] }

theorem raw_opt_alias_type_confusion :
    readOptInPlace (some 3) (clearOptField demoEntry).optField = .error .typeConfusion := rfl

theorem raw_opt_copy_ignores_alias :
    readCopied (some 3) = some 3 := rfl

theorem raw_sum_alias_type_confusion :
    readSumInPlace (.intArm 4) (flipSum demoEntry).sumField = .error .typeConfusion := rfl

theorem raw_sum_copy_ignores_alias :
    readSumCopy (.intArm 4) = 4 := rfl

theorem raw_view_dangling_after_free :
    readViewPhys none = .error .danglingView := rfl

def joinBrands (b1 b2 : Option Brand) : Option Brand :=
  if b1 == b2 then b1 else none

theorem join_unequal_none {b1 b2 : Option Brand} (h : (b1 == b2) = false) :
    joinBrands b1 b2 = none := by
  unfold joinBrands
  rw [ite_eq_right (bool_not_true h)]

theorem slot_eq_of_beq {a b : SlotId} (h : (a == b) = true) : a = b := by
  cases a <;> cases b <;> first | rfl | cases h

theorem optSlot_eq {a b : Option SlotId} (h : (a == b) = true) : a = b := by
  cases a with
  | none =>
      cases b with
      | none => rfl
      | some _ => simp only [BEq.beq] at h; cases h
  | some sa =>
      cases b with
      | none => simp only [BEq.beq] at h; cases h
      | some sb =>
          simp only [BEq.beq] at h
          have hs : sa = sb := slot_eq_of_beq h
          subst hs
          rfl

theorem not_succ_le (n : Nat) : ¬ (n + 1 ≤ n) := by
  omega

theorem ver_bump_false {b : Option Brand} {n : Nat}
    (hv : brandVer b = n + 1) (hle : brandVer b ≤ n) : False := by
  omega

theorem ver_ne_succ (v n : Nat) (hv : v = n + 1) (hle : v ≤ n) : False := by
  omega

theorem einv_opt (e : Entry) (h : EInv e) : EInv (clearOptField e) := by
  exact {
    gen_le := h.gen_le
    active_birth := h.active_birth
    active_cells := h.active_cells
    deferred_cells := h.deferred_cells
    quiet := h.quiet
    retired_gen := h.retired_gen
    no_double := h.no_double
  }

theorem einv_flip (e : Entry) (h : EInv e) : EInv (flipSum e) := by
  exact {
    gen_le := h.gen_le
    active_birth := h.active_birth
    active_cells := h.active_cells
    deferred_cells := h.deferred_cells
    quiet := h.quiet
    retired_gen := h.retired_gen
    no_double := h.no_double
  }

theorem einv_slice (e : Entry) (h : EInv e) (v : Nat) (xs : List Nat)
    (hp : e.phase = .Active ∨ e.phase = .DeferredFree) :
    EInv { e with cells := some v, sliceData := xs } := by
  have h0 := setCells_inv e h v hp
  exact {
    gen_le := h0.gen_le
    active_birth := h0.active_birth
    active_cells := h0.active_cells
    deferred_cells := h0.deferred_cells
    quiet := h0.quiet
    retired_gen := h0.retired_gen
    no_double := h0.no_double
  }

theorem einv_seed (e : Entry) (h : EInv e) (v : Nat)
    (hp : e.phase = .Active ∨ e.phase = .DeferredFree) :
    EInv { e with cells := some v, sliceData := [v], optField := some v, sumField := .intArm v } := by
  have h0 := einv_slice e h v [v] hp
  exact {
    gen_le := h0.gen_le
    active_birth := h0.active_birth
    active_cells := h0.active_cells
    deferred_cells := h0.deferred_cells
    quiet := h0.quiet
    retired_gen := h0.retired_gen
    no_double := h0.no_double
  }

theorem einv_gen (e : Entry) (h : EInv e) :
    EInv { e with gen := u32Max, birthGen := u32Max } := by
  exact {
    gen_le := Nat.le_refl _
    active_birth := by intro _; rfl
    active_cells := h.active_cells
    deferred_cells := h.deferred_cells
    quiet := h.quiet
    retired_gen := by intro _; rfl
    no_double := h.no_double
  }

theorem krBind_frame (w w' : World) (kr : Option (SlotId × Nat))
    (hok : KrBindOk w kr)
    (hr0 : w'.e0.readers = w.e0.readers) (hb0 : w'.e0.birthGen = w.e0.birthGen)
    (hr1 : w'.e1.readers = w.e1.readers) (hb1 : w'.e1.birthGen = w.e1.birthGen) :
    KrBindOk w' kr := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok ⊢
              rw [hr0, hb0]
              exact hok
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok ⊢
              rw [hr1, hb1]
              exact hok

theorem clearKrOn_ok0 (w w' : World) (kr : Option (SlotId × Nat))
    (hok : KrBindOk w kr)
    (hr1 : w'.e1.readers = w.e1.readers) (hb1 : w'.e1.birthGen = w.e1.birthGen) :
    KrBindOk w' (clearKrOn .s0 kr) := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s0 => unfold clearKrOn; trivial
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              unfold clearKrOn
              change w'.e1.readers > 0 ∧ w'.e1.birthGen = g
              rw [hr1, hb1]
              exact hok

theorem clearKrOn_ok1 (w w' : World) (kr : Option (SlotId × Nat))
    (hok : KrBindOk w kr)
    (hr0 : w'.e0.readers = w.e0.readers) (hb0 : w'.e0.birthGen = w.e0.birthGen) :
    KrBindOk w' (clearKrOn .s1 kr) := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s1 => unfold clearKrOn; trivial
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              unfold clearKrOn
              change w'.e0.readers > 0 ∧ w'.e0.birthGen = g
              rw [hr0, hb0]
              exact hok

def focusEntry (w : World) : Entry :=
  entryAt w w.focus

def focusHost (w : World) : Host :=
  hostAt w w.focus

def doMint0 (w : World) (branded : Bool) (site : Nat) : World :=
  { w with
    e0 := mintedEntry w.e0
    host0 := {
      alive := true
      branded := branded
      brand := { site := site, ver := w.serial + 1 }
      slot := some .s0
      boundGen := w.e0.gen
      ownerOutside := false
      fields := if branded then 1 else 0 }
    focus := .s0
    kr0 := 0
    serial := w.serial + 1 }

def doMint1 (w : World) (branded : Bool) (site : Nat) : World :=
  { w with
    e1 := mintedEntry w.e1
    host1 := {
      alive := true
      branded := branded
      brand := { site := site, ver := w.serial + 1 }
      slot := some .s1
      boundGen := w.e1.gen
      ownerOutside := false
      fields := if branded then 1 else 0 }
    focus := .s1
    kr1 := 0
    serial := w.serial + 1 }

theorem krBind_mint0 (w : World) (branded : Bool) (site : Nat) (kr : Option (SlotId × Nat))
    (hok : KrBindOk w kr) (hr0 : w.e0.readers = 0) :
    KrBindOk (doMint0 w branded site) kr := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              exact absurd hr0 (Nat.ne_of_gt hok.1)
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              simp only [KrBindOk, entryAt_s1, doMint0]
              exact hok

theorem krBind_mint1 (w : World) (branded : Bool) (site : Nat) (kr : Option (SlotId × Nat))
    (hok : KrBindOk w kr) (hr1 : w.e1.readers = 0) :
    KrBindOk (doMint1 w branded site) kr := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              exact absurd hr1 (Nat.ne_of_gt hok.1)
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              simp only [KrBindOk, entryAt_s0, doMint1]
              exact hok

theorem doMint0_inv (w : World) (hw : WInv w) (hf : w.e0.phase = .Freed)
    (branded : Bool) (site : Nat) : WInv (doMint0 w branded site) := by
  have hquiet := hw.e0.quiet (Or.inl hf)
  refine {
    e0 := by simpa [doMint0] using minted_ent w.e0 hw.e0
    e1 := hw.e1
    sync0 := by simp only [doMint0, mintedEntry]
    sync1 := hw.sync1
    h0 := ?_
    h1 := hw.h1
    param := ?_
    ptr := ?_
    ali := ?_
    proven := ?_
    aliP := ?_
    ptrKr := krBind_mint0 w branded site w.ptrKr hw.ptrKr hquiet.2
    aliasKr := krBind_mint0 w branded site w.aliasKr hw.aliasKr hquiet.2
    noInPlace := hw.noInPlace
    ver := ?_
    view := ?_
    distinct := ?_
  }
  · intro _
    refine ⟨rfl, by simp only [doMint0, mintedEntry], ?_⟩
    intro _
    refine ⟨by simp only [doMint0, mintedEntry], ?_⟩
    intro hn
    simp only [doMint0, mintedEntry] at hn
    cases hn
  · intro hact
    have hold := hw.param hact
    obtain ⟨sid, hs, hph, hgen, hcell⟩ := hold.2.2
    cases sid with
    | s0 =>
        have : w.e0.phase = .Active := hph
        rw [hf] at this
        cases this
    | s1 =>
        simp only [doMint0]
        exact ⟨hold.1, hold.2.1, ⟨.s1, hs, hph, hgen, hcell⟩⟩
  · refine ⟨?_, hw.ptr.2.1, hw.ptr.2.2⟩
    intro hb _ _
    have hb' : w.ptr.brand = some { site := site, ver := w.serial + 1 } := by
      simpa [doMint0] using hb
    have hver : brandVer w.ptr.brand = w.serial + 1 := by
      rw [hb']
      rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.1)
  · refine ⟨?_, hw.ali.2.1, hw.ali.2.2⟩
    intro hb _ _
    have hb' : w.aliasPtr.brand = some { site := site, ver := w.serial + 1 } := by
      simpa [doMint0] using hb
    have hver : brandVer w.aliasPtr.brand = w.serial + 1 := by
      rw [hb']
      rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.2)
  · intro hp
    have hp0 : w.proven = true := by simpa [doMint0] using hp
    have live := hw.proven hp0
    obtain ⟨sid, hs, hph, hgen, hcell⟩ := live
    cases sid with
    | s0 =>
        have : w.e0.phase = .Active := hph
        rw [hf] at this
        cases this
    | s1 =>
        simp only [doMint0]
        exact ⟨.s1, hs, hph, hgen, hcell⟩
  · intro hp
    have hp0 : w.aliasProven = true := by simpa [doMint0] using hp
    have live := hw.aliP hp0
    obtain ⟨sid, hs, hph, hgen, hcell⟩ := live
    cases sid with
    | s0 =>
        have : w.e0.phase = .Active := hph
        rw [hf] at this
        cases this
    | s1 =>
        simp only [doMint0]
        exact ⟨.s1, hs, hph, hgen, hcell⟩
  · refine ⟨?_, ?_, ?_, ?_, ?_⟩
    · simp only [doMint0]
      omega
    · have h := hw.ver.2.1
      simp only [doMint0]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.1
      simp only [doMint0]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.2.1
      simp only [doMint0]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.2.2
      simp only [doMint0]
      exact Nat.le_trans h (Nat.le_succ _)
  · cases hv : w.viewOn with
    | none =>
        simp only [doMint0, ViewOk, hv]
    | some sid =>
        cases sid with
        | s0 =>
            have hr : w.e0.readers > 0 := by
              have hvw := hw.view
              simp only [ViewOk, entryAt_s0, hv] at hvw
              exact hvw
            exact absurd hquiet.2 (Nat.ne_of_gt hr)
        | s1 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s1, hv] at hvw
            simp only [doMint0, ViewOk, entryAt_s1, hv]
            exact hvw
  · refine ⟨?_, ?_, ?_⟩
    · intro _ _ _ _ heq
      have hv : (doMint0 w branded site).host0.brand.ver =
          (doMint0 w branded site).host1.brand.ver := congrArg Brand.ver heq
      simp only [doMint0] at hv
      exact ver_ne_succ w.host1.brand.ver w.serial hv.symm hw.ver.2.1
    · intro _ heq
      have hv : (doMint0 w branded site).paramHost.brand.ver =
          (doMint0 w branded site).host0.brand.ver := congrArg Brand.ver heq
      simp only [doMint0] at hv
      exact ver_ne_succ w.paramHost.brand.ver w.serial hv hw.ver.2.2.1
    · exact hw.distinct.2.2

theorem doMint1_inv (w : World) (hw : WInv w) (hf : w.e1.phase = .Freed)
    (branded : Bool) (site : Nat) : WInv (doMint1 w branded site) := by
  have hquiet := hw.e1.quiet (Or.inl hf)
  refine {
    e0 := hw.e0
    e1 := by simpa [doMint1] using minted_ent w.e1 hw.e1
    sync0 := hw.sync0
    sync1 := by simp only [doMint1, mintedEntry]
    h0 := hw.h0
    h1 := ?_
    param := ?_
    ptr := ?_
    ali := ?_
    proven := ?_
    aliP := ?_
    ptrKr := krBind_mint1 w branded site w.ptrKr hw.ptrKr hquiet.2
    aliasKr := krBind_mint1 w branded site w.aliasKr hw.aliasKr hquiet.2
    noInPlace := hw.noInPlace
    ver := ?_
    view := ?_
    distinct := ?_
  }
  · intro _
    refine ⟨rfl, by simp only [doMint1, mintedEntry], ?_⟩
    intro _
    refine ⟨by simp only [doMint1, mintedEntry], ?_⟩
    intro hn
    simp only [doMint1, mintedEntry] at hn
    cases hn
  · intro hact
    have hold := hw.param hact
    obtain ⟨sid, hs, hph, hgen, hcell⟩ := hold.2.2
    cases sid with
    | s1 =>
        have : w.e1.phase = .Active := hph
        rw [hf] at this
        cases this
    | s0 =>
        simp only [doMint1]
        exact ⟨hold.1, hold.2.1, ⟨.s0, hs, hph, hgen, hcell⟩⟩
  · refine ⟨hw.ptr.1, ?_, hw.ptr.2.2⟩
    intro hb _ _
    have hb' : w.ptr.brand = some { site := site, ver := w.serial + 1 } := by
      simpa [doMint1] using hb
    have hver : brandVer w.ptr.brand = w.serial + 1 := by rw [hb']; rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.1)
  · refine ⟨hw.ali.1, ?_, hw.ali.2.2⟩
    intro hb _ _
    have hb' : w.aliasPtr.brand = some { site := site, ver := w.serial + 1 } := by
      simpa [doMint1] using hb
    have hver : brandVer w.aliasPtr.brand = w.serial + 1 := by rw [hb']; rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.2)
  · intro hp
    have hp0 : w.proven = true := by simpa [doMint1] using hp
    obtain ⟨sid, hs, hph, hgen, hcell⟩ := hw.proven hp0
    cases sid with
    | s1 =>
        have : w.e1.phase = .Active := hph
        rw [hf] at this
        cases this
    | s0 =>
        simp only [doMint1]
        exact ⟨.s0, hs, hph, hgen, hcell⟩
  · intro hp
    have hp0 : w.aliasProven = true := by simpa [doMint1] using hp
    obtain ⟨sid, hs, hph, hgen, hcell⟩ := hw.aliP hp0
    cases sid with
    | s1 =>
        have : w.e1.phase = .Active := hph
        rw [hf] at this
        cases this
    | s0 =>
        simp only [doMint1]
        exact ⟨.s0, hs, hph, hgen, hcell⟩
  · refine ⟨?_, ?_, ?_, ?_, ?_⟩
    · have h := hw.ver.1
      simp only [doMint1]
      exact Nat.le_trans h (Nat.le_succ _)
    · simp only [doMint1]
      omega
    · have h := hw.ver.2.2.1
      simp only [doMint1]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.2.1
      simp only [doMint1]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.2.2
      simp only [doMint1]
      exact Nat.le_trans h (Nat.le_succ _)
  · cases hv : w.viewOn with
    | none =>
        simp only [doMint1, ViewOk, hv]
    | some sid =>
        cases sid with
        | s1 =>
            have hr : w.e1.readers > 0 := by
              have hvw := hw.view
              simp only [ViewOk, entryAt_s1, hv] at hvw
              exact hvw
            exact absurd hquiet.2 (Nat.ne_of_gt hr)
        | s0 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s0, hv] at hvw
            simp only [doMint1, ViewOk, entryAt_s0, hv]
            exact hvw
  · refine ⟨?_, hw.distinct.2.1, ?_⟩
    · intro _ _ _ _ heq
      have hv : (doMint1 w branded site).host0.brand.ver =
          (doMint1 w branded site).host1.brand.ver := congrArg Brand.ver heq
      simp only [doMint1] at hv
      exact ver_ne_succ w.host0.brand.ver w.serial hv hw.ver.1
    · intro _ heq
      have hv : (doMint1 w branded site).paramHost.brand.ver =
          (doMint1 w branded site).host1.brand.ver := congrArg Brand.ver heq
      simp only [doMint1] at hv
      exact ver_ne_succ w.paramHost.brand.ver w.serial hv hw.ver.2.2.1

def killHost0 (w : World) : World :=
  { w with
    e0 := destroy w.e0
    host0 := { w.host0 with alive := false }
    proven := false
    aliasProven := false
    paramActive := if w.paramHost.slot == some .s0 then false else w.paramActive }

def killHost1 (w : World) : World :=
  { w with
    e1 := destroy w.e1
    host1 := { w.host1 with alive := false }
    proven := false
    aliasProven := false
    paramActive := if w.paramHost.slot == some .s1 then false else w.paramActive }

private theorem kill0_pa (w : World) (hs : (w.paramHost.slot == some SlotId.s0) = true) :
    (killHost0 w).paramActive = false := by
  simp only [killHost0]
  rw [hs]
  rfl

private theorem kill0_pa_keep (w : World) (hs : (w.paramHost.slot == some SlotId.s0) = false) :
    (killHost0 w).paramActive = w.paramActive := by
  simp only [killHost0]
  rw [hs]
  rfl

theorem killHost0_inv (w : World) (hw : WInv w) (ha : w.host0.alive = true) :
    WInv (killHost0 w) := by
  have hp : w.e0.phase = .Active := (hw.h0 ha).2.1
  have he : EInv (destroy w.e0) := destroy_inv w.e0 hw.e0 hp
  refine {
    e0 := by simpa [killHost0] using he
    e1 := hw.e1
    sync0 := by
      simp only [killHost0]
      rw [destroy_readers w.e0, hw.sync0]
    sync1 := hw.sync1
    h0 := by
      intro hlive
      simp only [killHost0] at hlive
      cases hlive
    h1 := hw.h1
    param := ?_
    ptr := ?_
    ali := ?_
    proven := by intro hpr; simp only [killHost0] at hpr; cases hpr
    aliP := by intro hpr; simp only [killHost0] at hpr; cases hpr
    ptrKr := krBind_frame w (killHost0 w) w.ptrKr hw.ptrKr (destroy_readers w.e0) (destroy_birthGen w.e0) rfl rfl
    aliasKr := krBind_frame w (killHost0 w) w.aliasKr hw.aliasKr (destroy_readers w.e0) (destroy_birthGen w.e0) rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [killHost0] using hw.ver.1,
            by simpa [killHost0] using hw.ver.2.1,
            by simpa [killHost0] using hw.ver.2.2.1,
            by simpa [killHost0] using hw.ver.2.2.2.1,
            by simpa [killHost0] using hw.ver.2.2.2.2⟩
    view := ?_
    distinct := ?_
  }
  · intro hact
    cases hs : (w.paramHost.slot == some SlotId.s0) with
    | true =>
        rw [kill0_pa w hs] at hact
        cases hact
    | false =>
        rw [kill0_pa_keep w hs] at hact
        have hold := hw.param hact
        obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
        cases sid with
        | s0 =>
            have hbeq : (w.paramHost.slot == some SlotId.s0) = true := by rw [hsid]; rfl
            rw [hbeq] at hs
            cases hs
        | s1 =>
            simp only [killHost0]
            exact ⟨hold.1, hold.2.1, ⟨.s1, hsid, hph, hgen, hcell⟩⟩
  · refine ⟨?_, hw.ptr.2.1, ?_⟩
    · intro _ hlive _; simp only [killHost0] at hlive; cases hlive
    · intro hact hb
      cases hs : (w.paramHost.slot == some SlotId.s0) with
      | true => rw [kill0_pa w hs] at hact; cases hact
      | false =>
          rw [kill0_pa_keep w hs] at hact
          simpa [killHost0] using hw.ptr.2.2 hact hb
  · refine ⟨?_, hw.ali.2.1, ?_⟩
    · intro _ hlive _; simp only [killHost0] at hlive; cases hlive
    · intro hact hb
      cases hs : (w.paramHost.slot == some SlotId.s0) with
      | true => rw [kill0_pa w hs] at hact; cases hact
      | false =>
          rw [kill0_pa_keep w hs] at hact
          simpa [killHost0] using hw.ali.2.2 hact hb
  · cases hv : w.viewOn with
    | none => simp only [killHost0, ViewOk, hv]
    | some sid =>
        cases sid with
        | s0 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s0, hv] at hvw
            simp only [killHost0, ViewOk, entryAt_s0, hv, destroy_readers]
            exact hvw
        | s1 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s1, hv] at hvw
            simp only [killHost0, ViewOk, entryAt_s1, hv]
            exact hvw
  · refine ⟨?_, ?_, ?_⟩
    · intro hlive _ _ _ _; simp only [killHost0] at hlive; cases hlive
    · intro hact
      cases hs : (w.paramHost.slot == some SlotId.s0) with
      | true => rw [kill0_pa w hs] at hact; cases hact
      | false =>
          rw [kill0_pa_keep w hs] at hact
          simpa [killHost0] using hw.distinct.2.1 hact
    · intro hact
      cases hs : (w.paramHost.slot == some SlotId.s0) with
      | true => rw [kill0_pa w hs] at hact; cases hact
      | false =>
          rw [kill0_pa_keep w hs] at hact
          simpa [killHost0] using hw.distinct.2.2 hact

private theorem kill1_pa (w : World) (hs : (w.paramHost.slot == some SlotId.s1) = true) :
    (killHost1 w).paramActive = false := by
  simp only [killHost1]
  rw [hs]
  rfl

private theorem kill1_pa_keep (w : World) (hs : (w.paramHost.slot == some SlotId.s1) = false) :
    (killHost1 w).paramActive = w.paramActive := by
  simp only [killHost1]
  rw [hs]
  rfl

theorem killHost1_inv (w : World) (hw : WInv w) (ha : w.host1.alive = true) :
    WInv (killHost1 w) := by
  have hp : w.e1.phase = .Active := (hw.h1 ha).2.1
  have he : EInv (destroy w.e1) := destroy_inv w.e1 hw.e1 hp
  refine {
    e0 := hw.e0
    e1 := by simpa [killHost1] using he
    sync0 := hw.sync0
    sync1 := by
      simp only [killHost1]
      rw [destroy_readers w.e1, hw.sync1]
    h0 := hw.h0
    h1 := by intro hlive; simp only [killHost1] at hlive; cases hlive
    param := ?_
    ptr := ?_
    ali := ?_
    proven := by intro hpr; simp only [killHost1] at hpr; cases hpr
    aliP := by intro hpr; simp only [killHost1] at hpr; cases hpr
    ptrKr := krBind_frame w (killHost1 w) w.ptrKr hw.ptrKr rfl rfl (destroy_readers w.e1) (destroy_birthGen w.e1)
    aliasKr := krBind_frame w (killHost1 w) w.aliasKr hw.aliasKr rfl rfl (destroy_readers w.e1) (destroy_birthGen w.e1)
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [killHost1] using hw.ver.1, by simpa [killHost1] using hw.ver.2.1,
            by simpa [killHost1] using hw.ver.2.2.1, by simpa [killHost1] using hw.ver.2.2.2.1,
            by simpa [killHost1] using hw.ver.2.2.2.2⟩
    view := ?_
    distinct := ?_
  }
  · intro hact
    cases hs : (w.paramHost.slot == some SlotId.s1) with
    | true => rw [kill1_pa w hs] at hact; cases hact
    | false =>
        rw [kill1_pa_keep w hs] at hact
        have hold := hw.param hact
        obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
        cases sid with
        | s1 =>
            have hbeq : (w.paramHost.slot == some SlotId.s1) = true := by rw [hsid]; rfl
            rw [hbeq] at hs
            cases hs
        | s0 =>
            simp only [killHost1]
            exact ⟨hold.1, hold.2.1, ⟨.s0, hsid, hph, hgen, hcell⟩⟩
  · refine ⟨hw.ptr.1, ?_, ?_⟩
    · intro _ hlive _; simp only [killHost1] at hlive; cases hlive
    · intro hact hb
      cases hs : (w.paramHost.slot == some SlotId.s1) with
      | true => rw [kill1_pa w hs] at hact; cases hact
      | false => rw [kill1_pa_keep w hs] at hact; simpa [killHost1] using hw.ptr.2.2 hact hb
  · refine ⟨hw.ali.1, ?_, ?_⟩
    · intro _ hlive _; simp only [killHost1] at hlive; cases hlive
    · intro hact hb
      cases hs : (w.paramHost.slot == some SlotId.s1) with
      | true => rw [kill1_pa w hs] at hact; cases hact
      | false => rw [kill1_pa_keep w hs] at hact; simpa [killHost1] using hw.ali.2.2 hact hb
  · cases hv : w.viewOn with
    | none => simp only [killHost1, ViewOk, hv]
    | some sid =>
        cases sid with
        | s1 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s1, hv] at hvw
            simp only [killHost1, ViewOk, entryAt_s1, hv, destroy_readers]
            exact hvw
        | s0 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s0, hv] at hvw
            simp only [killHost1, ViewOk, entryAt_s0, hv]
            exact hvw
  · refine ⟨?_, ?_, ?_⟩
    · intro _ hlive _ _ _; simp only [killHost1] at hlive; cases hlive
    · intro hact
      cases hs : (w.paramHost.slot == some SlotId.s1) with
      | true => rw [kill1_pa w hs] at hact; cases hact
      | false => rw [kill1_pa_keep w hs] at hact; simpa [killHost1] using hw.distinct.2.1 hact
    · intro hact
      cases hs : (w.paramHost.slot == some SlotId.s1) with
      | true => rw [kill1_pa w hs] at hact; cases hact
      | false => rw [kill1_pa_keep w hs] at hact; simpa [killHost1] using hw.distinct.2.2 hact

def alloc0 (w : World) (mutable : Bool) (value : Nat) (k : ObjKind) : World :=
  { w with
    e0 := { w.e0 with cells := some value, sliceData := [value], optField := some value, sumField := .intArm value }
    focus := .s0
    ptr := { slot := some .s0, gen := w.e0.gen, mutable := mutable, brand := if w.host0.branded then some w.host0.brand else none, kind := k }
    proven := false, aliasProven := false, ptrKr := none, aliasKr := none, aliasPtr := nullFat, lastRead := value }

def alloc1 (w : World) (mutable : Bool) (value : Nat) (k : ObjKind) : World :=
  { w with
    e1 := { w.e1 with cells := some value, sliceData := [value], optField := some value, sumField := .intArm value }
    focus := .s1
    ptr := { slot := some .s1, gen := w.e1.gen, mutable := mutable, brand := if w.host1.branded then some w.host1.brand else none, kind := k }
    proven := false, aliasProven := false, ptrKr := none, aliasKr := none, aliasPtr := nullFat, lastRead := value }

theorem alloc0_inv (w : World) (hw : WInv w) (mutable : Bool) (value : Nat) (k : ObjKind)
    (ha : w.host0.alive = true) (hp : w.e0.phase = .Active) : WInv (alloc0 w mutable value k) := by
  refine {
    e0 := by simpa [alloc0] using einv_seed w.e0 hw.e0 value (Or.inl hp)
    e1 := hw.e1
    sync0 := by simp only [alloc0]; exact hw.sync0
    sync1 := hw.sync1
    h0 := ?_
    h1 := hw.h1
    param := ?_
    ptr := ?_
    ali := ?_
    proven := by intro hpr; simp only [alloc0] at hpr; cases hpr
    aliP := by intro hpr; simp only [alloc0] at hpr; cases hpr
    ptrKr := trivial
    aliasKr := trivial
    noInPlace := hw.noInPlace
    ver := ?_
    view := ?_
    distinct := ⟨hw.distinct.1, hw.distinct.2.1, hw.distinct.2.2⟩
  }
  · intro _
    have hs := hw.h0 ha
    refine ⟨by simpa [alloc0] using hs.1, by simpa [alloc0] using hp, ?_⟩
    intro hb
    have hg := hs.2.2 hb
    refine ⟨by simpa [alloc0] using hg.1, ?_⟩
    intro hn
    simp only [alloc0] at hn
    cases hn
  · intro hact
    have hold := hw.param hact
    obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
    cases sid with
    | s0 =>
        simp only [alloc0]
        exact ⟨hold.1, hold.2.1, ⟨.s0, hsid, hph, hgen, (by intro hn; cases hn)⟩⟩
    | s1 =>
        simp only [alloc0]
        exact ⟨hold.1, hold.2.1, ⟨.s1, hsid, hph, hgen, hcell⟩⟩
  · refine ⟨?_, ?_, ?_⟩
    · intro _ _ hbr
      simp only [alloc0]
      exact ⟨trivial, ((hw.h0 ha).2.2 hbr).1⟩
    · intro hb ha1 hbr1
      simp only [alloc0] at hb
      cases hbd : w.host0.branded with
      | false =>
          rw [hbd] at hb
          cases hb
      | true =>
          rw [hbd] at hb
          injection hb with heq
          exact absurd heq (hw.distinct.1 ha ha1 hbd hbr1)
    · intro hact hb
      simp only [alloc0] at hb
      cases hbd : w.host0.branded with
      | false =>
          rw [hbd] at hb
          cases hb
      | true =>
          rw [hbd] at hb
          injection hb with heq
          exact absurd heq.symm (hw.distinct.2.1 hact)
  · refine ⟨?_, ?_, ?_⟩
    · intro hb _ _; simp only [alloc0, nullFat] at hb; cases hb
    · intro hb _ _; simp only [alloc0, nullFat] at hb; cases hb
    · intro _ hb; simp only [alloc0, nullFat] at hb; cases hb
  · refine ⟨by simpa [alloc0] using hw.ver.1, by simpa [alloc0] using hw.ver.2.1,
          by simpa [alloc0] using hw.ver.2.2.1, ?_, by simp only [alloc0, nullFat, brandVer]; exact Nat.zero_le _⟩
    · cases hbd : w.host0.branded with
      | false =>
          simp only [alloc0, brandVer]
          rw [hbd]
          exact Nat.zero_le _
      | true =>
          simp only [alloc0, brandVer]
          rw [hbd]
          exact hw.ver.1
  · cases hv : w.viewOn with
    | none => simp only [alloc0, ViewOk, hv]
    | some sid =>
        cases sid with
        | s0 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s0, hv] at hvw
            simp only [alloc0, ViewOk, entryAt_s0, hv]
            exact hvw
        | s1 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s1, hv] at hvw
            simp only [alloc0, ViewOk, entryAt_s1, hv]
            exact hvw

theorem alloc1_inv (w : World) (hw : WInv w) (mutable : Bool) (value : Nat) (k : ObjKind)
    (ha : w.host1.alive = true) (hp : w.e1.phase = .Active) : WInv (alloc1 w mutable value k) := by
  refine {
    e0 := hw.e0
    e1 := by simpa [alloc1] using einv_seed w.e1 hw.e1 value (Or.inl hp)
    sync0 := hw.sync0
    sync1 := by simp only [alloc1]; exact hw.sync1
    h0 := hw.h0
    h1 := ?_
    param := ?_
    ptr := ?_
    ali := ?_
    proven := by intro hpr; simp only [alloc1] at hpr; cases hpr
    aliP := by intro hpr; simp only [alloc1] at hpr; cases hpr
    ptrKr := trivial
    aliasKr := trivial
    noInPlace := hw.noInPlace
    ver := ?_
    view := ?_
    distinct := ⟨hw.distinct.1, hw.distinct.2.1, hw.distinct.2.2⟩
  }
  · intro _
    have hs := hw.h1 ha
    refine ⟨by simpa [alloc1] using hs.1, by simpa [alloc1] using hp, ?_⟩
    intro hb
    have hg := hs.2.2 hb
    refine ⟨by simpa [alloc1] using hg.1, ?_⟩
    intro hn
    simp only [alloc1] at hn
    cases hn
  · intro hact
    have hold := hw.param hact
    obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
    cases sid with
    | s1 =>
        simp only [alloc1]
        exact ⟨hold.1, hold.2.1, ⟨.s1, hsid, hph, hgen, (by intro hn; cases hn)⟩⟩
    | s0 =>
        simp only [alloc1]
        exact ⟨hold.1, hold.2.1, ⟨.s0, hsid, hph, hgen, hcell⟩⟩
  · refine ⟨?_, ?_, ?_⟩
    · intro hb ha0 hbr0
      simp only [alloc1] at hb
      cases hbd : w.host1.branded with
      | false => rw [hbd] at hb; cases hb
      | true =>
          rw [hbd] at hb
          injection hb with heq
          exact absurd heq.symm (hw.distinct.1 ha0 ha hbr0 hbd)
    · intro _ _ hbr
      simp only [alloc1]
      exact ⟨trivial, ((hw.h1 ha).2.2 hbr).1⟩
    · intro hact hb
      simp only [alloc1] at hb
      cases hbd : w.host1.branded with
      | false => rw [hbd] at hb; cases hb
      | true =>
          rw [hbd] at hb
          injection hb with heq
          exact absurd heq.symm (hw.distinct.2.2 hact)
  · refine ⟨?_, ?_, ?_⟩
    · intro hb _ _; simp only [alloc1, nullFat] at hb; cases hb
    · intro hb _ _; simp only [alloc1, nullFat] at hb; cases hb
    · intro _ hb; simp only [alloc1, nullFat] at hb; cases hb
  · refine ⟨by simpa [alloc1] using hw.ver.1, by simpa [alloc1] using hw.ver.2.1,
          by simpa [alloc1] using hw.ver.2.2.1, ?_, by simp only [alloc1, nullFat, brandVer]; exact Nat.zero_le _⟩
    · cases hbd : w.host1.branded with
      | false =>
          simp only [alloc1, brandVer]
          rw [hbd]
          exact Nat.zero_le _
      | true =>
          simp only [alloc1, brandVer]
          rw [hbd]
          exact hw.ver.2.1
  · cases hv : w.viewOn with
    | none => simp only [alloc1, ViewOk, hv]
    | some sid =>
        cases sid with
        | s1 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s1, hv] at hvw
            simp only [alloc1, ViewOk, entryAt_s1, hv]
            exact hvw
        | s0 =>
            have hvw := hw.view
            simp only [ViewOk, entryAt_s0, hv] at hvw
            simp only [alloc1, ViewOk, entryAt_s0, hv]
            exact hvw

def clearPtrBrand (w : World) : World :=
  { w with ptr := { w.ptr with brand := none }, proven := false, aliasProven := false }

theorem clearPtr_inv (w : World) (hw : WInv w) : WInv (clearPtrBrand w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := ?_
    ali := hw.ali
    proven := by intro h; simp only [clearPtrBrand] at h; cases h
    aliP := by intro h; simp only [clearPtrBrand] at h; cases h
    ptrKr := krBind_frame w (clearPtrBrand w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (clearPtrBrand w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨hw.ver.1, hw.ver.2.1, hw.ver.2.2.1, by simp only [clearPtrBrand, brandVer]; exact Nat.zero_le _, hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }
  · refine ⟨?_, ?_, ?_⟩
    · intro hb _ _; simp only [clearPtrBrand] at hb; cases hb
    · intro hb _ _; simp only [clearPtrBrand] at hb; cases hb
    · intro _ hb; simp only [clearPtrBrand] at hb; cases hb

def copyAlias (w : World) : World :=
  { w with aliasPtr := w.ptr, aliasProven := w.proven, aliasKr := none }

theorem copyAlias_inv (w : World) (hw : WInv w) : WInv (copyAlias w) := by
  refine {
    e0 := hw.e0, e1 := hw.e1, sync0 := hw.sync0, sync1 := hw.sync1
    h0 := hw.h0, h1 := hw.h1, param := hw.param
    ptr := hw.ptr
    ali := by
      have h := hw.ptr
      simp only [copyAlias, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := hw.proven
    aliP := by
      intro h
      have hp : w.proven = true := by simpa [copyAlias] using h
      have live := hw.proven hp
      simp only [copyAlias, LivePtr]
      exact live
    ptrKr := krBind_frame w (copyAlias w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := trivial
    noInPlace := hw.noInPlace
    ver := ⟨hw.ver.1, hw.ver.2.1, hw.ver.2.2.1, hw.ver.2.2.2.1, by simpa [copyAlias] using hw.ver.2.2.2.1⟩
    view := hw.view
    distinct := hw.distinct
  }

def touch (w : World) (n : Nat) : World :=
  { w with lastRead := n }

theorem touch_inv (w : World) (hw : WInv w) (n : Nat) : WInv (touch w n) := by
  exact {
    e0 := hw.e0, e1 := hw.e1, sync0 := hw.sync0, sync1 := hw.sync1
    h0 := hw.h0, h1 := hw.h1, param := hw.param, ptr := hw.ptr, ali := hw.ali
    proven := hw.proven, aliP := hw.aliP
    ptrKr := krBind_frame w (touch w n) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (touch w n) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := hw.ver, view := hw.view, distinct := hw.distinct
  }

def withDepth (w : World) (d : Nat) : World :=
  { w with pathDepth := d }

theorem depth_inv (w : World) (hw : WInv w) (d : Nat) : WInv (withDepth w d) := by
  exact {
    e0 := hw.e0, e1 := hw.e1, sync0 := hw.sync0, sync1 := hw.sync1
    h0 := hw.h0, h1 := hw.h1, param := hw.param, ptr := hw.ptr, ali := hw.ali
    proven := hw.proven, aliP := hw.aliP
    ptrKr := krBind_frame w (withDepth w d) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (withDepth w d) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := hw.ver, view := hw.view, distinct := hw.distinct
  }

def grant0 (w : World) : World :=
  { w with
    e0 := { w.e0 with readers := w.e0.readers + 1 }
    kr0 := w.kr0 + 1
    proven := true
    ptrKr := some (.s0, w.ptr.gen) }

def grant1 (w : World) : World :=
  { w with
    e1 := { w.e1 with readers := w.e1.readers + 1 }
    kr1 := w.kr1 + 1
    proven := true
    ptrKr := some (.s1, w.ptr.gen) }

theorem krBind_grant0_keep (w : World) (kr : Option (SlotId × Nat)) (hok : KrBindOk w kr) :
    KrBindOk (grant0 w) kr := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              simp only [KrBindOk, entryAt_s0, grant0]
              exact ⟨by omega, hok.2⟩
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              simp only [KrBindOk, entryAt_s1, grant0]
              exact hok

theorem krBind_grant1_keep (w : World) (kr : Option (SlotId × Nat)) (hok : KrBindOk w kr) :
    KrBindOk (grant1 w) kr := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              simp only [KrBindOk, entryAt_s1, grant1]
              exact ⟨by omega, hok.2⟩
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              simp only [KrBindOk, entryAt_s0, grant1]
              exact hok

theorem grant0_inv (w : World) (hw : WInv w) (hp : w.e0.phase = .Active)
    (hs : w.ptr.slot = some .s0) (hg : w.ptr.gen = w.e0.gen) : WInv (grant0 w) := by
  have hc := (hw.e0.active_cells hp).1
  refine {
    e0 := by simpa [grant0] using grant_ent w.e0 hw.e0 hp
    e1 := hw.e1
    sync0 := by simp only [grant0]; rw [hw.sync0]
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hold := hw.h0 ha
      simp only [grant0]
      exact hold
    h1 := hw.h1
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, ⟨sid, hsid, ?_, ?_, ?_⟩⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant0]; exact hph
        | s1 => rw [entryAt_s1]; simp only [grant0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant0]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [grant0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant0]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [grant0]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [grant0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [grant0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro _
      unfold LivePtr
      refine ⟨.s0, hs, ?_, ?_, ?_⟩
      · rw [entryAt_s0]; simp only [grant0]; exact hp
      · rw [entryAt_s0]; simp only [grant0]; exact hg.symm
      · rw [entryAt_s0]; simp only [grant0]; exact hc
    aliP := by
      intro h
      have hp0 : w.aliasProven = true := by simpa [grant0] using h
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant0]; exact hph
        | s1 => rw [entryAt_s1]; simp only [grant0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant0]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [grant0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant0]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [grant0]; exact hcell
    ptrKr := by
      simp only [grant0, KrBindOk, entryAt_s0]
      exact ⟨by omega, by rw [hw.e0.active_birth hp, hg]⟩
    aliasKr := krBind_grant0_keep w w.aliasKr hw.aliasKr
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [grant0] using hw.ver.1, by simpa [grant0] using hw.ver.2.1,
            by simpa [grant0] using hw.ver.2.2.1, by simpa [grant0] using hw.ver.2.2.2.1,
            by simpa [grant0] using hw.ver.2.2.2.2⟩
    view := by
      cases hv : w.viewOn with
      | none => simp only [grant0, ViewOk, hv]
      | some sid =>
          cases sid with
          | s0 => simp only [grant0, ViewOk, entryAt_s0, hv]; omega
          | s1 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s1, hv] at hvw
              simp only [grant0, ViewOk, entryAt_s1, hv]
              exact hvw
    distinct := hw.distinct
  }

theorem grant1_inv (w : World) (hw : WInv w) (hp : w.e1.phase = .Active)
    (hs : w.ptr.slot = some .s1) (hg : w.ptr.gen = w.e1.gen) : WInv (grant1 w) := by
  have hc := (hw.e1.active_cells hp).1
  refine {
    e0 := hw.e0
    e1 := by simpa [grant1] using grant_ent w.e1 hw.e1 hp
    sync0 := hw.sync0
    sync1 := by simp only [grant1]; rw [hw.sync1]
    h0 := hw.h0
    h1 := by
      intro ha
      have hold := hw.h1 ha
      simp only [grant1]
      exact hold
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, ⟨sid, hsid, ?_, ?_, ?_⟩⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [grant1]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [grant1]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [grant1]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [grant1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [grant1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro _
      unfold LivePtr
      refine ⟨.s1, hs, ?_, ?_, ?_⟩
      · rw [entryAt_s1]; simp only [grant1]; exact hp
      · rw [entryAt_s1]; simp only [grant1]; exact hg.symm
      · rw [entryAt_s1]; simp only [grant1]; exact hc
    aliP := by
      intro h
      have hp0 : w.aliasProven = true := by simpa [grant1] using h
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [grant1]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [grant1]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [grant1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [grant1]; exact hcell
    ptrKr := by
      simp only [grant1, KrBindOk, entryAt_s1]
      exact ⟨by omega, by rw [hw.e1.active_birth hp, hg]⟩
    aliasKr := krBind_grant1_keep w w.aliasKr hw.aliasKr
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [grant1] using hw.ver.1, by simpa [grant1] using hw.ver.2.1,
            by simpa [grant1] using hw.ver.2.2.1, by simpa [grant1] using hw.ver.2.2.2.1,
            by simpa [grant1] using hw.ver.2.2.2.2⟩
    view := by
      cases hv : w.viewOn with
      | none => simp only [grant1, ViewOk, hv]
      | some sid =>
          cases sid with
          | s1 => simp only [grant1, ViewOk, entryAt_s1, hv]; omega
          | s0 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s0, hv] at hvw
              simp only [grant1, ViewOk, entryAt_s0, hv]
              exact hvw
    distinct := hw.distinct
  }

def write0 (w : World) (v : Nat) : World :=
  { w with e0 := { w.e0 with cells := some v, sliceData := [v] }, lastRead := v }

def write1 (w : World) (v : Nat) : World :=
  { w with e1 := { w.e1 with cells := some v, sliceData := [v] }, lastRead := v }

theorem write0_inv (w : World) (hw : WInv w) (v : Nat)
    (hp : w.e0.phase = .Active ∨ w.e0.phase = .DeferredFree) : WInv (write0 w v) := by
  refine {
    e0 := by simpa [write0] using einv_slice w.e0 hw.e0 v [v] hp
    e1 := hw.e1
    sync0 := by simp only [write0]; exact hw.sync0
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hold := hw.h0 ha
      simp only [write0]
      exact ⟨hold.1, hold.2.1, fun hb => ⟨(hold.2.2 hb).1, (by intro hn; cases hn)⟩⟩
    h1 := hw.h1
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, ⟨sid, hsid, ?_, ?_, ?_⟩⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; exact hph
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; intro hn; cases hn
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [write0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [write0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro hpr
      have hp0 : w.proven = true := by simpa [write0] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.proven hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; exact hph
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; intro hn; cases hn
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hcell
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [write0] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; exact hph
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write0]; intro hn; cases hn
        | s1 => rw [entryAt_s1]; simp only [write0]; exact hcell
    ptrKr := krBind_frame w (write0 w v) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (write0 w v) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [write0] using hw.ver.1, by simpa [write0] using hw.ver.2.1,
            by simpa [write0] using hw.ver.2.2.1, by simpa [write0] using hw.ver.2.2.2.1,
            by simpa [write0] using hw.ver.2.2.2.2⟩
    view := by
      cases hv : w.viewOn with
      | none => simp only [write0, ViewOk, hv]
      | some sid =>
          cases sid with
          | s0 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s0, hv] at hvw
              simp only [write0, ViewOk, entryAt_s0, hv]
              exact hvw
          | s1 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s1, hv] at hvw
              simp only [write0, ViewOk, entryAt_s1, hv]
              exact hvw
    distinct := hw.distinct
  }

theorem write1_inv (w : World) (hw : WInv w) (v : Nat)
    (hp : w.e1.phase = .Active ∨ w.e1.phase = .DeferredFree) : WInv (write1 w v) := by
  refine {
    e0 := hw.e0
    e1 := by simpa [write1] using einv_slice w.e1 hw.e1 v [v] hp
    sync0 := hw.sync0
    sync1 := by simp only [write1]; exact hw.sync1
    h0 := hw.h0
    h1 := by
      intro ha
      have hold := hw.h1 ha
      simp only [write1]
      exact ⟨hold.1, hold.2.1, fun hb => ⟨(hold.2.2 hb).1, (by intro hn; cases hn)⟩⟩
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, ⟨sid, hsid, ?_, ?_, ?_⟩⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [write1]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [write1]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [write1]; intro hn; cases hn
    ptr := by
      have h := hw.ptr
      simp only [write1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [write1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro hpr
      have hp0 : w.proven = true := by simpa [write1] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.proven hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [write1]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [write1]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [write1]; intro hn; cases hn
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [write1] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [write1]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [write1]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [write1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [write1]; intro hn; cases hn
    ptrKr := krBind_frame w (write1 w v) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (write1 w v) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [write1] using hw.ver.1, by simpa [write1] using hw.ver.2.1,
            by simpa [write1] using hw.ver.2.2.1, by simpa [write1] using hw.ver.2.2.2.1,
            by simpa [write1] using hw.ver.2.2.2.2⟩
    view := by
      cases hv : w.viewOn with
      | none => simp only [write1, ViewOk, hv]
      | some sid =>
          cases sid with
          | s0 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s0, hv] at hvw
              simp only [write1, ViewOk, entryAt_s0, hv]
              exact hvw
          | s1 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s1, hv] at hvw
              simp only [write1, ViewOk, entryAt_s1, hv]
              exact hvw
    distinct := hw.distinct
  }

def dec0 (w : World) : World :=
  { w with
    e0 := decEntry w.e0
    kr0 := w.kr0 - 1
    ptrKr := if (w.e0.readers - 1) == 0 then clearKrOn .s0 w.ptrKr else w.ptrKr
    aliasKr := if (w.e0.readers - 1) == 0 then clearKrOn .s0 w.aliasKr else w.aliasKr
    viewOn := none }

def dec1 (w : World) : World :=
  { w with
    e1 := decEntry w.e1
    kr1 := w.kr1 - 1
    ptrKr := if (w.e1.readers - 1) == 0 then clearKrOn .s1 w.ptrKr else w.ptrKr
    aliasKr := if (w.e1.readers - 1) == 0 then clearKrOn .s1 w.aliasKr else w.aliasKr
    viewOn := none }

theorem krBind_dec0 (w : World) (kr : Option (SlotId × Nat)) (hok : KrBindOk w kr) :
    KrBindOk (dec0 w) (if (w.e0.readers - 1) == 0 then clearKrOn .s0 kr else kr) := by
  cases hz : ((w.e0.readers - 1) == 0) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact clearKrOn_ok0 w (dec0 w) kr hok rfl rfl
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      have hpos : w.e0.readers - 1 > 0 := Nat.zero_lt_of_ne_zero (Nat.ne_of_beq_eq_false hz)
      cases kr with
      | none => trivial
      | some pair =>
          cases pair with
          | mk sid g =>
              cases sid with
              | s0 =>
                  simp only [KrBindOk, entryAt_s0] at hok
                  simp only [KrBindOk, entryAt_s0, dec0, decEntry]
                  exact ⟨hpos, hok.2⟩
              | s1 =>
                  simp only [KrBindOk, entryAt_s1] at hok
                  simp only [KrBindOk, entryAt_s1, dec0]
                  exact hok

theorem krBind_dec1 (w : World) (kr : Option (SlotId × Nat)) (hok : KrBindOk w kr) :
    KrBindOk (dec1 w) (if (w.e1.readers - 1) == 0 then clearKrOn .s1 kr else kr) := by
  cases hz : ((w.e1.readers - 1) == 0) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact clearKrOn_ok1 w (dec1 w) kr hok rfl rfl
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      have hpos : w.e1.readers - 1 > 0 := Nat.zero_lt_of_ne_zero (Nat.ne_of_beq_eq_false hz)
      cases kr with
      | none => trivial
      | some pair =>
          cases pair with
          | mk sid g =>
              cases sid with
              | s1 =>
                  simp only [KrBindOk, entryAt_s1] at hok
                  simp only [KrBindOk, entryAt_s1, dec1, decEntry]
                  exact ⟨hpos, hok.2⟩
              | s0 =>
                  simp only [KrBindOk, entryAt_s0] at hok
                  simp only [KrBindOk, entryAt_s0, dec1]
                  exact hok

theorem dec0_inv (w : World) (hw : WInv w) (hr : w.e0.readers ≠ 0)
    (hstay : w.e0.phase = .DeferredFree → w.e0.readers ≠ 1) : WInv (dec0 w) := by
  refine {
    e0 := ?_
    e1 := hw.e1
    sync0 := by simp only [dec0, decEntry]; rw [hw.sync0]
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hold := hw.h0 ha
      simp only [dec0, decEntry]
      exact hold
    h1 := hw.h1
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, ⟨sid, hsid, ?_, ?_, ?_⟩⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hph
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [dec0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [dec0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro hpr
      have hp0 : w.proven = true := by simpa [dec0] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.proven hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hph
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hcell
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [dec0] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hph
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec0, decEntry]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [dec0]; exact hcell
    ptrKr := krBind_dec0 w w.ptrKr hw.ptrKr
    aliasKr := krBind_dec0 w w.aliasKr hw.aliasKr
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [dec0] using hw.ver.1, by simpa [dec0] using hw.ver.2.1,
            by simpa [dec0] using hw.ver.2.2.1, by simpa [dec0] using hw.ver.2.2.2.1,
            by simpa [dec0] using hw.ver.2.2.2.2⟩
    view := by simp only [dec0, ViewOk]
    distinct := hw.distinct
  }
  · cases hp : w.e0.phase with
    | Active =>
        simpa [dec0] using decEntry_active w.e0 hw.e0 hp
    | DeferredFree =>
        simpa [dec0] using decEntry_deferred w.e0 hw.e0 hp hr (hstay hp)
    | Freed =>
        exact absurd (hw.e0.quiet (Or.inl hp)).2 hr
    | Retired =>
        exact absurd (hw.e0.quiet (Or.inr hp)).2 hr

theorem dec1_inv (w : World) (hw : WInv w) (hr : w.e1.readers ≠ 0)
    (hstay : w.e1.phase = .DeferredFree → w.e1.readers ≠ 1) : WInv (dec1 w) := by
  refine {
    e0 := hw.e0
    e1 := ?_
    sync0 := hw.sync0
    sync1 := by simp only [dec1, decEntry]; rw [hw.sync1]
    h0 := hw.h0
    h1 := by
      intro ha
      have hold := hw.h1 ha
      simp only [dec1, decEntry]
      exact hold
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, ⟨sid, hsid, ?_, ?_, ?_⟩⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [dec1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [dec1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro hpr
      have hp0 : w.proven = true := by simpa [dec1] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.proven hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hcell
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [dec1] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [dec1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [dec1, decEntry]; exact hcell
    ptrKr := krBind_dec1 w w.ptrKr hw.ptrKr
    aliasKr := krBind_dec1 w w.aliasKr hw.aliasKr
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [dec1] using hw.ver.1, by simpa [dec1] using hw.ver.2.1,
            by simpa [dec1] using hw.ver.2.2.1, by simpa [dec1] using hw.ver.2.2.2.1,
            by simpa [dec1] using hw.ver.2.2.2.2⟩
    view := by simp only [dec1, ViewOk]
    distinct := hw.distinct
  }
  · cases hp : w.e1.phase with
    | Active =>
        simpa [dec1] using decEntry_active w.e1 hw.e1 hp
    | DeferredFree =>
        simpa [dec1] using decEntry_deferred w.e1 hw.e1 hp hr (hstay hp)
    | Freed =>
        exact absurd (hw.e1.quiet (Or.inl hp)).2 hr
    | Retired =>
        exact absurd (hw.e1.quiet (Or.inr hp)).2 hr

def finish0 (w : World) : World :=
  { w with
    e0 := finishEntry w.e0
    kr0 := 0
    proven := false
    aliasProven := false
    ptrKr := clearKrOn .s0 w.ptrKr
    aliasKr := clearKrOn .s0 w.aliasKr
    viewOn := none }

def finish1 (w : World) : World :=
  { w with
    e1 := finishEntry w.e1
    kr1 := 0
    proven := false
    aliasProven := false
    ptrKr := clearKrOn .s1 w.ptrKr
    aliasKr := clearKrOn .s1 w.aliasKr
    viewOn := none }

theorem finish0_inv (w : World) (hw : WInv w) (hp : w.e0.phase = .DeferredFree) :
    WInv (finish0 w) := by
  have hd := (hw.e0.deferred_cells hp).2.2
  refine {
    e0 := by simpa [finish0] using finishEntry_inv w.e0 hw.e0 hd
    e1 := hw.e1
    sync0 := by simp only [finish0, finishEntry]
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hph := (hw.h0 ha).2.1
      rw [hp] at hph
      cases hph
    h1 := hw.h1
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      cases sid with
      | s0 =>
          rw [entryAt_s0] at hph
          rw [hp] at hph
          cases hph
      | s1 =>
          refine ⟨hold.1, hold.2.1, ⟨.s1, hsid, ?_, ?_, ?_⟩⟩
          · rw [entryAt_s1]; simp only [finish0]; exact hph
          · rw [entryAt_s1]; simp only [finish0]; exact hgen
          · rw [entryAt_s1]; simp only [finish0]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [finish0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [finish0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by intro h; simp only [finish0] at h; cases h
    aliP := by intro h; simp only [finish0] at h; cases h
    ptrKr := clearKrOn_ok0 w (finish0 w) w.ptrKr hw.ptrKr rfl rfl
    aliasKr := clearKrOn_ok0 w (finish0 w) w.aliasKr hw.aliasKr rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [finish0] using hw.ver.1, by simpa [finish0] using hw.ver.2.1,
            by simpa [finish0] using hw.ver.2.2.1, by simpa [finish0] using hw.ver.2.2.2.1,
            by simpa [finish0] using hw.ver.2.2.2.2⟩
    view := by simp only [finish0, ViewOk]
    distinct := hw.distinct
  }

theorem finish1_inv (w : World) (hw : WInv w) (hp : w.e1.phase = .DeferredFree) :
    WInv (finish1 w) := by
  have hd := (hw.e1.deferred_cells hp).2.2
  refine {
    e0 := hw.e0
    e1 := by simpa [finish1] using finishEntry_inv w.e1 hw.e1 hd
    sync0 := hw.sync0
    sync1 := by simp only [finish1, finishEntry]
    h0 := hw.h0
    h1 := by
      intro ha
      have hph := (hw.h1 ha).2.1
      rw [hp] at hph
      cases hph
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      cases sid with
      | s1 =>
          rw [entryAt_s1] at hph
          rw [hp] at hph
          cases hph
      | s0 =>
          refine ⟨hold.1, hold.2.1, ⟨.s0, hsid, ?_, ?_, ?_⟩⟩
          · rw [entryAt_s0]; simp only [finish1]; exact hph
          · rw [entryAt_s0]; simp only [finish1]; exact hgen
          · rw [entryAt_s0]; simp only [finish1]; exact hcell
    ptr := by
      have h := hw.ptr
      simp only [finish1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [finish1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by intro h; simp only [finish1] at h; cases h
    aliP := by intro h; simp only [finish1] at h; cases h
    ptrKr := clearKrOn_ok1 w (finish1 w) w.ptrKr hw.ptrKr rfl rfl
    aliasKr := clearKrOn_ok1 w (finish1 w) w.aliasKr hw.aliasKr rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [finish1] using hw.ver.1, by simpa [finish1] using hw.ver.2.1,
            by simpa [finish1] using hw.ver.2.2.1, by simpa [finish1] using hw.ver.2.2.2.1,
            by simpa [finish1] using hw.ver.2.2.2.2⟩
    view := by simp only [finish1, ViewOk]
    distinct := hw.distinct
  }

def outside0 (w : World) : World :=
  { w with host0 := { w.host0 with ownerOutside := true }, proven := false, aliasProven := false }

def outside1 (w : World) : World :=
  { w with host1 := { w.host1 with ownerOutside := true }, proven := false, aliasProven := false }

theorem outside0_inv (w : World) (hw : WInv w) : WInv (outside0 w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hold := hw.h0 ha
      simp only [outside0]
      exact hold
    h1 := hw.h1
    param := hw.param
    ptr := by
      have h := hw.ptr
      simp only [outside0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [outside0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by intro h; simp only [outside0] at h; cases h
    aliP := by intro h; simp only [outside0] at h; cases h
    ptrKr := krBind_frame w (outside0 w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (outside0 w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [outside0] using hw.ver.1, by simpa [outside0] using hw.ver.2.1,
            by simpa [outside0] using hw.ver.2.2.1, by simpa [outside0] using hw.ver.2.2.2.1,
            by simpa [outside0] using hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }

theorem outside1_inv (w : World) (hw : WInv w) : WInv (outside1 w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := by
      intro ha
      have hold := hw.h1 ha
      simp only [outside1]
      exact hold
    param := hw.param
    ptr := by
      have h := hw.ptr
      simp only [outside1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [outside1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by intro h; simp only [outside1] at h; cases h
    aliP := by intro h; simp only [outside1] at h; cases h
    ptrKr := krBind_frame w (outside1 w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (outside1 w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨by simpa [outside1] using hw.ver.1, by simpa [outside1] using hw.ver.2.1,
            by simpa [outside1] using hw.ver.2.2.1, by simpa [outside1] using hw.ver.2.2.2.1,
            by simpa [outside1] using hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }

def proveOnly (w : World) : World :=
  { w with proven := true }

theorem proveOnly_inv (w : World) (hw : WInv w) (hl : LivePtr w w.ptr) : WInv (proveOnly w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := hw.ptr
    ali := hw.ali
    proven := by
      intro _
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hl
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [proveOnly]; exact hph
        | s1 => rw [entryAt_s1]; simp only [proveOnly]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [proveOnly]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [proveOnly]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [proveOnly]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [proveOnly]; exact hcell
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [proveOnly] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [proveOnly]; exact hph
        | s1 => rw [entryAt_s1]; simp only [proveOnly]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [proveOnly]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [proveOnly]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [proveOnly]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [proveOnly]; exact hcell
    ptrKr := krBind_frame w (proveOnly w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (proveOnly w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := hw.ver
    view := hw.view
    distinct := hw.distinct
  }

def stamp0 (w : World) : World :=
  { w with ptr := { w.ptr with brand := some w.host0.brand }, proven := true }

def stamp1 (w : World) : World :=
  { w with ptr := { w.ptr with brand := some w.host1.brand }, proven := true }

theorem stamp0_inv (w : World) (hw : WInv w)
    (hs : w.ptr.slot = some .s0) (hp : w.e0.phase = .Active) (hg : w.ptr.gen = w.e0.gen)
    (hc : w.e0.cells ≠ none) (ha : w.host0.alive = true) (hb : w.host0.branded = true) :
    WInv (stamp0 w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := ?_
    ali := by
      have h := hw.ali
      simp only [stamp0, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro _
      unfold LivePtr
      refine ⟨.s0, ?_, ?_, ?_, ?_⟩
      · simpa [stamp0] using hs
      · rw [entryAt_s0]; simp only [stamp0]; exact hp
      · rw [entryAt_s0]; simp only [stamp0]; exact hg.symm
      · rw [entryAt_s0]; simp only [stamp0]; exact hc
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [stamp0] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [stamp0]; exact hph
        | s1 => rw [entryAt_s1]; simp only [stamp0]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [stamp0]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [stamp0]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [stamp0]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [stamp0]; exact hcell
    ptrKr := krBind_frame w (stamp0 w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (stamp0 w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨hw.ver.1, hw.ver.2.1, hw.ver.2.2.1, by simp only [stamp0, brandVer]; exact hw.ver.1, hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }
  · refine ⟨?_, ?_, ?_⟩
    · intro _ _ _
      simp only [stamp0]
      exact ⟨hs, by rw [hg]; exact ((hw.h0 ha).2.2 hb).1⟩
    · intro hbr ha1 hbd1
      simp only [stamp0] at hbr
      injection hbr with heq
      exact absurd heq (hw.distinct.1 ha ha1 hb hbd1)
    · intro hact hbr
      simp only [stamp0] at hbr
      injection hbr with heq
      exact absurd heq.symm (hw.distinct.2.1 hact)

theorem stamp1_inv (w : World) (hw : WInv w)
    (hs : w.ptr.slot = some .s1) (hp : w.e1.phase = .Active) (hg : w.ptr.gen = w.e1.gen)
    (hc : w.e1.cells ≠ none) (ha : w.host1.alive = true) (hb : w.host1.branded = true) :
    WInv (stamp1 w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := ?_
    ali := by
      have h := hw.ali
      simp only [stamp1, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro _
      unfold LivePtr
      refine ⟨.s1, ?_, ?_, ?_, ?_⟩
      · simpa [stamp1] using hs
      · rw [entryAt_s1]; simp only [stamp1]; exact hp
      · rw [entryAt_s1]; simp only [stamp1]; exact hg.symm
      · rw [entryAt_s1]; simp only [stamp1]; exact hc
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [stamp1] using hpr
      unfold LivePtr
      obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid, hslot, ?_, ?_, ?_⟩
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [stamp1]; exact hph
        | s1 => rw [entryAt_s1]; simp only [stamp1]; exact hph
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [stamp1]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [stamp1]; exact hgen
      · cases sid with
        | s0 => rw [entryAt_s0]; simp only [stamp1]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [stamp1]; exact hcell
    ptrKr := krBind_frame w (stamp1 w) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (stamp1 w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨hw.ver.1, hw.ver.2.1, hw.ver.2.2.1, by simp only [stamp1, brandVer]; exact hw.ver.2.1, hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }
  · refine ⟨?_, ?_, ?_⟩
    · intro hbr ha0 hbd0
      simp only [stamp1] at hbr
      injection hbr with heq
      exact absurd heq.symm (hw.distinct.1 ha0 ha hbd0 hb)
    · intro _ _ _
      simp only [stamp1]
      exact ⟨hs, by rw [hg]; exact ((hw.h1 ha).2.2 hb).1⟩
    · intro hact hbr
      simp only [stamp1] at hbr
      injection hbr with heq
      exact absurd heq.symm (hw.distinct.2.2 hact)

def loadOther (w : World) : World :=
  { w with
    ptr := { slot := some (otherSlot w.focus), gen := (entryAt w (otherSlot w.focus)).gen,
             mutable := false, brand := none, kind := .trivial }
    proven := false
    aliasProven := false
    ptrKr := none }

theorem loadOther_inv (w : World) (hw : WInv w) : WInv (loadOther w) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := ⟨(by intro hb; simp only [loadOther] at hb; cases hb),
            (by intro hb; simp only [loadOther] at hb; cases hb),
            (by intro _ hb; simp only [loadOther] at hb; cases hb)⟩
    ali := by
      have h := hw.ali
      simp only [loadOther, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by intro h; simp only [loadOther] at h; cases h
    aliP := by intro h; simp only [loadOther] at h; cases h
    ptrKr := trivial
    aliasKr := krBind_frame w (loadOther w) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨hw.ver.1, hw.ver.2.1, hw.ver.2.2.1, by simp only [loadOther, brandVer]; exact Nat.zero_le _,
            by simpa [loadOther] using hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }

def retagTo (w : World) (b : Brand) : World :=
  { w with ptr := { w.ptr with brand := some b }, proven := false }

theorem retag_inv (w : World) (hw : WInv w) (b : Brand)
    (hact : w.paramActive = true) (hb : b = w.paramHost.brand)
    (hs : w.ptr.slot = w.paramHost.slot) (hg : w.ptr.gen = w.paramHost.boundGen) :
    WInv (retagTo w b) := by
  obtain ⟨sid, hsid, _, _, _⟩ := (hw.param hact).2.2
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := ?_
    ali := by
      have h := hw.ali
      simp only [retagTo, PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by intro h; simp only [retagTo] at h; cases h
    aliP := by
      intro hpr
      have hp0 : w.aliasProven = true := by simpa [retagTo] using hpr
      unfold LivePtr
      obtain ⟨sid2, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
      refine ⟨sid2, ?_, ?_, ?_, ?_⟩
      · simpa [retagTo] using hslot
      · cases sid2 with
        | s0 => rw [entryAt_s0]; simp only [retagTo]; exact hph
        | s1 => rw [entryAt_s1]; simp only [retagTo]; exact hph
      · cases sid2 with
        | s0 => rw [entryAt_s0]; simp only [retagTo]; exact hgen
        | s1 => rw [entryAt_s1]; simp only [retagTo]; exact hgen
      · cases sid2 with
        | s0 => rw [entryAt_s0]; simp only [retagTo]; exact hcell
        | s1 => rw [entryAt_s1]; simp only [retagTo]; exact hcell
    ptrKr := krBind_frame w (retagTo w b) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (retagTo w b) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ⟨hw.ver.1, hw.ver.2.1, hw.ver.2.2.1, by simp only [retagTo, brandVer]; rw [hb]; exact hw.ver.2.2.1,
            hw.ver.2.2.2.2⟩
    view := hw.view
    distinct := hw.distinct
  }
  · refine ⟨?_, ?_, ?_⟩
    · intro hbr _ _
      simp only [retagTo] at hbr
      rw [hb] at hbr
      injection hbr with heq
      exact absurd heq (hw.distinct.2.1 hact)
    · intro hbr _ _
      simp only [retagTo] at hbr
      rw [hb] at hbr
      injection hbr with heq
      exact absurd heq (hw.distinct.2.2 hact)
    · intro _ _
      refine ⟨sid, hsid, ?_, ?_⟩
      · simp only [retagTo]; rw [hs]; exact hsid
      · simp only [retagTo]; exact hg

def enter0 (w : World) (site : Nat) : World :=
  { w with
    paramHost := {
      alive := true
      branded := true
      brand := { site := site, ver := w.serial + 1 }
      slot := some .s0
      boundGen := w.e0.gen
      ownerOutside := false
      fields := 1 }
    paramActive := true
    serial := w.serial + 1
    prevParam := w.paramHost.brand
    proven := false
    aliasProven := false }

def enter1 (w : World) (site : Nat) : World :=
  { w with
    paramHost := {
      alive := true
      branded := true
      brand := { site := site, ver := w.serial + 1 }
      slot := some .s1
      boundGen := w.e1.gen
      ownerOutside := false
      fields := 1 }
    paramActive := true
    serial := w.serial + 1
    prevParam := w.paramHost.brand
    proven := false
    aliasProven := false }

theorem enter0_inv (w : World) (hw : WInv w) (site : Nat) (ha : w.host0.alive = true) :
    WInv (enter0 w site) := by
  have hp := (hw.h0 ha).2.1
  have hc := (hw.e0.active_cells hp).1
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := by
      intro _
      refine ⟨rfl, rfl, ⟨.s0, rfl, ?_, ?_, ?_⟩⟩
      · rw [entryAt_s0]; simp only [enter0]; exact hp
      · rw [entryAt_s0]; rfl
      · rw [entryAt_s0]; simp only [enter0]; exact hc
    ptr := ?_
    ali := ?_
    proven := by intro h; simp only [enter0] at h; cases h
    aliP := by intro h; simp only [enter0] at h; cases h
    ptrKr := krBind_frame w (enter0 w site) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (enter0 w site) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ?_
    view := hw.view
    distinct := ?_
  }
  · refine ⟨hw.ptr.1, hw.ptr.2.1, ?_⟩
    intro _ hb
    simp only [enter0] at hb
    have hver : brandVer w.ptr.brand = w.serial + 1 := by rw [hb]; rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.1)
  · refine ⟨hw.ali.1, hw.ali.2.1, ?_⟩
    intro _ hb
    simp only [enter0] at hb
    have hver : brandVer w.aliasPtr.brand = w.serial + 1 := by rw [hb]; rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.2)
  · refine ⟨?_, ?_, ?_, ?_, ?_⟩
    · have h := hw.ver.1
      simp only [enter0]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.1
      simp only [enter0]
      exact Nat.le_trans h (Nat.le_succ _)
    · simp only [enter0]
      exact Nat.le_refl _
    · have h := hw.ver.2.2.2.1
      simp only [enter0]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.2.2
      simp only [enter0]
      exact Nat.le_trans h (Nat.le_succ _)
  · refine ⟨hw.distinct.1, ?_, ?_⟩
    · intro _ heq
      have hv : (enter0 w site).paramHost.brand.ver = (enter0 w site).host0.brand.ver :=
        congrArg Brand.ver heq
      simp only [enter0] at hv
      exact ver_ne_succ w.host0.brand.ver w.serial hv.symm hw.ver.1
    · intro _ heq
      have hv : (enter0 w site).paramHost.brand.ver = (enter0 w site).host1.brand.ver :=
        congrArg Brand.ver heq
      simp only [enter0] at hv
      exact ver_ne_succ w.host1.brand.ver w.serial hv.symm hw.ver.2.1

theorem enter1_inv (w : World) (hw : WInv w) (site : Nat) (ha : w.host1.alive = true) :
    WInv (enter1 w site) := by
  have hp := (hw.h1 ha).2.1
  have hc := (hw.e1.active_cells hp).1
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := by
      intro _
      refine ⟨rfl, rfl, ⟨.s1, rfl, ?_, ?_, ?_⟩⟩
      · rw [entryAt_s1]; simp only [enter1]; exact hp
      · rw [entryAt_s1]; rfl
      · rw [entryAt_s1]; simp only [enter1]; exact hc
    ptr := ?_
    ali := ?_
    proven := by intro h; simp only [enter1] at h; cases h
    aliP := by intro h; simp only [enter1] at h; cases h
    ptrKr := krBind_frame w (enter1 w site) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (enter1 w site) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := ?_
    view := hw.view
    distinct := ?_
  }
  · refine ⟨hw.ptr.1, hw.ptr.2.1, ?_⟩
    intro _ hb
    simp only [enter1] at hb
    have hver : brandVer w.ptr.brand = w.serial + 1 := by rw [hb]; rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.1)
  · refine ⟨hw.ali.1, hw.ali.2.1, ?_⟩
    intro _ hb
    simp only [enter1] at hb
    have hver : brandVer w.aliasPtr.brand = w.serial + 1 := by rw [hb]; rfl
    exact False.elim (ver_bump_false hver hw.ver.2.2.2.2)
  · refine ⟨?_, ?_, ?_, ?_, ?_⟩
    · have h := hw.ver.1
      simp only [enter1]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.1
      simp only [enter1]
      exact Nat.le_trans h (Nat.le_succ _)
    · simp only [enter1]
      exact Nat.le_refl _
    · have h := hw.ver.2.2.2.1
      simp only [enter1]
      exact Nat.le_trans h (Nat.le_succ _)
    · have h := hw.ver.2.2.2.2
      simp only [enter1]
      exact Nat.le_trans h (Nat.le_succ _)
  · refine ⟨hw.distinct.1, ?_, ?_⟩
    · intro _ heq
      have hv : (enter1 w site).paramHost.brand.ver = (enter1 w site).host0.brand.ver :=
        congrArg Brand.ver heq
      simp only [enter1] at hv
      exact ver_ne_succ w.host0.brand.ver w.serial hv.symm hw.ver.1
    · intro _ heq
      have hv : (enter1 w site).paramHost.brand.ver = (enter1 w site).host1.brand.ver :=
        congrArg Brand.ver heq
      simp only [enter1] at hv
      exact ver_ne_succ w.host1.brand.ver w.serial hv.symm hw.ver.2.1

def bumpFat (sid : SlotId) (p : Fat) : Fat :=
  if p.slot == some sid then { p with gen := u32Max } else p

def bumpHost (sid : SlotId) (h : Host) : Host :=
  if h.slot == some sid then { h with boundGen := u32Max } else h

theorem bumpFat_brand (sid : SlotId) (p : Fat) : (bumpFat sid p).brand = p.brand := by
  cases hb : (p.slot == some sid) with
  | true => simp only [bumpFat]; rw [ite_eq_left hb]
  | false => simp only [bumpFat]; rw [ite_eq_right (bool_not_true hb)]

theorem bumpFat_slot (sid : SlotId) (p : Fat) : (bumpFat sid p).slot = p.slot := by
  cases hb : (p.slot == some sid) with
  | true => simp only [bumpFat]; rw [ite_eq_left hb]
  | false => simp only [bumpFat]; rw [ite_eq_right (bool_not_true hb)]

theorem bumpFat_gen_eq (sid : SlotId) (p : Fat) (h : p.slot = some sid) :
    (bumpFat sid p).gen = u32Max := by
  have hb : (p.slot == some sid) = true := by rw [h]; cases sid <;> rfl
  simp only [bumpFat]
  rw [ite_eq_left hb]

theorem bumpFat_gen_ne (sid : SlotId) (p : Fat) (h : (p.slot == some sid) = false) :
    (bumpFat sid p).gen = p.gen := by
  simp only [bumpFat]
  rw [ite_eq_right (bool_not_true h)]

theorem bumpHost_brand (sid : SlotId) (h : Host) : (bumpHost sid h).brand = h.brand := by
  cases hb : (h.slot == some sid) with
  | true => simp only [bumpHost]; rw [ite_eq_left hb]
  | false => simp only [bumpHost]; rw [ite_eq_right (bool_not_true hb)]

theorem bumpHost_alive (sid : SlotId) (h : Host) : (bumpHost sid h).alive = h.alive := by
  cases hb : (h.slot == some sid) with
  | true => simp only [bumpHost]; rw [ite_eq_left hb]
  | false => simp only [bumpHost]; rw [ite_eq_right (bool_not_true hb)]

theorem bumpHost_branded (sid : SlotId) (h : Host) : (bumpHost sid h).branded = h.branded := by
  cases hb : (h.slot == some sid) with
  | true => simp only [bumpHost]; rw [ite_eq_left hb]
  | false => simp only [bumpHost]; rw [ite_eq_right (bool_not_true hb)]

theorem bumpHost_slot (sid : SlotId) (h : Host) : (bumpHost sid h).slot = h.slot := by
  cases hb : (h.slot == some sid) with
  | true => simp only [bumpHost]; rw [ite_eq_left hb]
  | false => simp only [bumpHost]; rw [ite_eq_right (bool_not_true hb)]

theorem bumpHost_bound_eq (sid : SlotId) (h : Host) (hs : h.slot = some sid) :
    (bumpHost sid h).boundGen = u32Max := by
  have hb : (h.slot == some sid) = true := by rw [hs]; cases sid <;> rfl
  simp only [bumpHost]
  rw [ite_eq_left hb]

theorem bumpHost_bound_ne (sid : SlotId) (h : Host) (hn : (h.slot == some sid) = false) :
    (bumpHost sid h).boundGen = h.boundGen := by
  simp only [bumpHost]
  rw [ite_eq_right (bool_not_true hn)]

def saturate0 (w : World) : World :=
  { w with
    e0 := { w.e0 with gen := u32Max, birthGen := u32Max }
    host0 := { w.host0 with boundGen := u32Max }
    ptr := bumpFat .s0 w.ptr
    aliasPtr := bumpFat .s0 w.aliasPtr
    ptrKr := bumpKr .s0 w.ptrKr
    aliasKr := bumpKr .s0 w.aliasKr
    paramHost := bumpHost .s0 w.paramHost }

def saturate1 (w : World) : World :=
  { w with
    e1 := { w.e1 with gen := u32Max, birthGen := u32Max }
    host1 := { w.host1 with boundGen := u32Max }
    ptr := bumpFat .s1 w.ptr
    aliasPtr := bumpFat .s1 w.aliasPtr
    ptrKr := bumpKr .s1 w.ptrKr
    aliasKr := bumpKr .s1 w.aliasKr
    paramHost := bumpHost .s1 w.paramHost }

theorem krBind_sat0 (w : World) (kr : Option (SlotId × Nat)) (hok : KrBindOk w kr) :
    KrBindOk (saturate0 w) (bumpKr .s0 kr) := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              unfold bumpKr
              change (saturate0 w).e0.readers > 0 ∧ (saturate0 w).e0.birthGen = u32Max
              exact ⟨hok.1, rfl⟩
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              unfold bumpKr
              change (saturate0 w).e1.readers > 0 ∧ (saturate0 w).e1.birthGen = g
              exact hok

theorem krBind_sat1 (w : World) (kr : Option (SlotId × Nat)) (hok : KrBindOk w kr) :
    KrBindOk (saturate1 w) (bumpKr .s1 kr) := by
  cases kr with
  | none => trivial
  | some pair =>
      cases pair with
      | mk sid g =>
          cases sid with
          | s1 =>
              simp only [KrBindOk, entryAt_s1] at hok
              unfold bumpKr
              change (saturate1 w).e1.readers > 0 ∧ (saturate1 w).e1.birthGen = u32Max
              exact ⟨hok.1, rfl⟩
          | s0 =>
              simp only [KrBindOk, entryAt_s0] at hok
              unfold bumpKr
              change (saturate1 w).e0.readers > 0 ∧ (saturate1 w).e0.birthGen = g
              exact hok

theorem saturate0_inv (w : World) (hw : WInv w) (hp : w.e0.phase = .Active) :
    WInv (saturate0 w) := by
  refine {
    e0 := by simpa [saturate0] using einv_gen w.e0 hw.e0
    e1 := hw.e1
    sync0 := by simp only [saturate0]; exact hw.sync0
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hold := hw.h0 ha
      simp only [saturate0]
      exact ⟨hold.1, hp, fun hb => ⟨trivial, (hold.2.2 hb).2⟩⟩
    h1 := hw.h1
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      cases sid with
      | s0 =>
          have hbeq : (w.paramHost.slot == some .s0) = true := by rw [hsid]; rfl
          refine ⟨?_, ?_, ⟨.s0, ?_, ?_, ?_, ?_⟩⟩
          · simpa [saturate0] using (by rw [bumpHost_alive]; exact hold.1)
          · simpa [saturate0] using (by rw [bumpHost_branded]; exact hold.2.1)
          · simp only [saturate0]; rw [bumpHost_slot]; exact hsid
          · rw [entryAt_s0]; simp only [saturate0]; exact hph
          · rw [entryAt_s0]; simp only [saturate0]; rw [bumpHost_bound_eq _ _ hsid]
          · rw [entryAt_s0]; simp only [saturate0]; exact hcell
      | s1 =>
          have hbeq : (w.paramHost.slot == some .s0) = false := by rw [hsid]; rfl
          refine ⟨?_, ?_, ⟨.s1, ?_, ?_, ?_, ?_⟩⟩
          · simpa [saturate0] using (by rw [bumpHost_alive]; exact hold.1)
          · simpa [saturate0] using (by rw [bumpHost_branded]; exact hold.2.1)
          · simp only [saturate0]; rw [bumpHost_slot]; exact hsid
          · rw [entryAt_s1]; simp only [saturate0]; exact hph
          · rw [entryAt_s1]; simp only [saturate0]; rw [bumpHost_bound_ne _ _ hbeq]; exact hgen
          · rw [entryAt_s1]; simp only [saturate0]; exact hcell
    ptr := ?_
    ali := ?_
    proven := ?_
    aliP := ?_
    ptrKr := krBind_sat0 w w.ptrKr hw.ptrKr
    aliasKr := krBind_sat0 w w.aliasKr hw.aliasKr
    noInPlace := hw.noInPlace
    ver := ?_
    view := by
      cases hv : w.viewOn with
      | none => simp only [saturate0, ViewOk, hv]
      | some sid =>
          cases sid with
          | s0 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s0, hv] at hvw
              simp only [saturate0, ViewOk, entryAt_s0, hv]
              exact hvw
          | s1 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s1, hv] at hvw
              simp only [saturate0, ViewOk, entryAt_s1, hv]
              exact hvw
    distinct := ?_
  }
  · refine ⟨?_, ?_, ?_⟩
    · intro hbr ha hbd
      have hbr0 : w.ptr.brand = some w.host0.brand := by
        simp only [saturate0] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      have hold := hw.ptr.1 hbr0 ha hbd
      simp only [saturate0]
      refine ⟨?_, ?_⟩
      · rw [bumpFat_slot]; exact hold.1
      · rw [bumpFat_gen_eq _ _ hold.1]
    · intro hbr ha1 hbd1
      have hbr1 : w.ptr.brand = some w.host1.brand := by
        simp only [saturate0] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      simp only [saturate0] at ha1 hbd1
      have hold := hw.ptr.2.1 hbr1 ha1 hbd1
      have hne : (w.ptr.slot == some .s0) = false := by rw [hold.1]; rfl
      simp only [saturate0]
      rw [bumpFat_slot, bumpFat_gen_ne _ _ hne]
      exact hold
    · intro hact hbr
      have hbrP : w.ptr.brand = some w.paramHost.brand := by
        simp only [saturate0] at hbr
        rw [bumpFat_brand, bumpHost_brand] at hbr
        exact hbr
      obtain ⟨sid, hsid, hps, hpg⟩ := hw.ptr.2.2 hact hbrP
      cases sid with
      | s0 =>
          simp only [saturate0]
          refine ⟨.s0, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_eq _ _ hps, bumpHost_bound_eq _ _ hsid]
      | s1 =>
          have hpb : (w.ptr.slot == some .s0) = false := by rw [hps]; rfl
          have hhb : (w.paramHost.slot == some .s0) = false := by rw [hsid]; rfl
          simp only [saturate0]
          refine ⟨.s1, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_ne _ _ hpb, bumpHost_bound_ne _ _ hhb]; exact hpg
  · refine ⟨?_, ?_, ?_⟩
    · intro hbr ha hbd
      have hbr0 : w.aliasPtr.brand = some w.host0.brand := by
        simp only [saturate0] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      have hold := hw.ali.1 hbr0 ha hbd
      simp only [saturate0]
      refine ⟨?_, ?_⟩
      · rw [bumpFat_slot]; exact hold.1
      · rw [bumpFat_gen_eq _ _ hold.1]
    · intro hbr ha1 hbd1
      have hbr1 : w.aliasPtr.brand = some w.host1.brand := by
        simp only [saturate0] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      simp only [saturate0] at ha1 hbd1
      have hold := hw.ali.2.1 hbr1 ha1 hbd1
      have hne : (w.aliasPtr.slot == some .s0) = false := by rw [hold.1]; rfl
      simp only [saturate0]
      rw [bumpFat_slot, bumpFat_gen_ne _ _ hne]
      exact hold
    · intro hact hbr
      have hbrP : w.aliasPtr.brand = some w.paramHost.brand := by
        simp only [saturate0] at hbr
        rw [bumpFat_brand, bumpHost_brand] at hbr
        exact hbr
      obtain ⟨sid, hsid, hps, hpg⟩ := hw.ali.2.2 hact hbrP
      cases sid with
      | s0 =>
          simp only [saturate0]
          refine ⟨.s0, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_eq _ _ hps, bumpHost_bound_eq _ _ hsid]
      | s1 =>
          have hpb : (w.aliasPtr.slot == some .s0) = false := by rw [hps]; rfl
          have hhb : (w.paramHost.slot == some .s0) = false := by rw [hsid]; rfl
          simp only [saturate0]
          refine ⟨.s1, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_ne _ _ hpb, bumpHost_bound_ne _ _ hhb]; exact hpg
  · intro hpr
    have hp0 : w.proven = true := by simpa [saturate0] using hpr
    unfold LivePtr
    obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.proven hp0
    cases sid with
    | s0 =>
        have hbeq : (w.ptr.slot == some .s0) = true := by rw [hslot]; rfl
        refine ⟨.s0, ?_, ?_, ?_, ?_⟩
        · simp only [saturate0]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s0]; simp only [saturate0]; exact hph
        · rw [entryAt_s0]; simp only [saturate0]; rw [bumpFat_gen_eq _ _ hslot]
        · rw [entryAt_s0]; simp only [saturate0]; exact hcell
    | s1 =>
        have hbeq : (w.ptr.slot == some .s0) = false := by rw [hslot]; rfl
        refine ⟨.s1, ?_, ?_, ?_, ?_⟩
        · simp only [saturate0]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s1]; simp only [saturate0]; exact hph
        · rw [entryAt_s1]; simp only [saturate0]; rw [bumpFat_gen_ne _ _ hbeq]; exact hgen
        · rw [entryAt_s1]; simp only [saturate0]; exact hcell
  · intro hpr
    have hp0 : w.aliasProven = true := by simpa [saturate0] using hpr
    unfold LivePtr
    obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
    cases sid with
    | s0 =>
        refine ⟨.s0, ?_, ?_, ?_, ?_⟩
        · simp only [saturate0]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s0]; simp only [saturate0]; exact hph
        · rw [entryAt_s0]; simp only [saturate0]; rw [bumpFat_gen_eq _ _ hslot]
        · rw [entryAt_s0]; simp only [saturate0]; exact hcell
    | s1 =>
        have hbeq : (w.aliasPtr.slot == some .s0) = false := by rw [hslot]; rfl
        refine ⟨.s1, ?_, ?_, ?_, ?_⟩
        · simp only [saturate0]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s1]; simp only [saturate0]; exact hph
        · rw [entryAt_s1]; simp only [saturate0]; rw [bumpFat_gen_ne _ _ hbeq]; exact hgen
        · rw [entryAt_s1]; simp only [saturate0]; exact hcell
  · refine ⟨by simp only [saturate0]; exact hw.ver.1, hw.ver.2.1, ?_, ?_, ?_⟩
    · cases hb : (w.paramHost.slot == some .s0) with
      | true =>
          simp only [saturate0]
          rw [bumpHost_brand]
          exact hw.ver.2.2.1
      | false =>
          simp only [saturate0]
          rw [bumpHost_brand]
          exact hw.ver.2.2.1
    · cases hb : (w.ptr.slot == some .s0) with
      | true =>
          simp only [saturate0, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.1
      | false =>
          simp only [saturate0, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.1
    · cases hb : (w.aliasPtr.slot == some .s0) with
      | true =>
          simp only [saturate0, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.2
      | false =>
          simp only [saturate0, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.2
  · refine ⟨?_, ?_, ?_⟩
    · intro ha0 ha1 hb0 hb1 heq
      simp only [saturate0] at ha0 ha1 hb0 hb1 heq
      exact hw.distinct.1 ha0 ha1 hb0 hb1 heq
    · intro hact heq
      simp only [saturate0] at hact heq
      rw [bumpHost_brand] at heq
      exact hw.distinct.2.1 hact heq
    · intro hact heq
      simp only [saturate0] at hact heq
      rw [bumpHost_brand] at heq
      exact hw.distinct.2.2 hact heq


theorem saturate1_inv (w : World) (hw : WInv w) (hp : w.e1.phase = .Active) :
    WInv (saturate1 w) := by
  refine {
    e0 := hw.e0
    e1 := by simpa [saturate1] using einv_gen w.e1 hw.e1
    sync0 := hw.sync0
    sync1 := by simp only [saturate1]; exact hw.sync1
    h0 := hw.h0
    h1 := by
      intro ha
      have hold := hw.h1 ha
      simp only [saturate1]
      exact ⟨hold.1, hp, fun hb => ⟨trivial, (hold.2.2 hb).2⟩⟩
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hph, hgen, hcell⟩ := hold.2.2
      cases sid with
      | s1 =>
          have hbeq : (w.paramHost.slot == some .s1) = true := by rw [hsid]; rfl
          refine ⟨?_, ?_, ⟨.s1, ?_, ?_, ?_, ?_⟩⟩
          · simpa [saturate1] using (by rw [bumpHost_alive]; exact hold.1)
          · simpa [saturate1] using (by rw [bumpHost_branded]; exact hold.2.1)
          · simp only [saturate1]; rw [bumpHost_slot]; exact hsid
          · rw [entryAt_s1]; simp only [saturate1]; exact hph
          · rw [entryAt_s1]; simp only [saturate1]; rw [bumpHost_bound_eq _ _ hsid]
          · rw [entryAt_s1]; simp only [saturate1]; exact hcell
      | s0 =>
          have hbeq : (w.paramHost.slot == some .s1) = false := by rw [hsid]; rfl
          refine ⟨?_, ?_, ⟨.s0, ?_, ?_, ?_, ?_⟩⟩
          · simpa [saturate1] using (by rw [bumpHost_alive]; exact hold.1)
          · simpa [saturate1] using (by rw [bumpHost_branded]; exact hold.2.1)
          · simp only [saturate1]; rw [bumpHost_slot]; exact hsid
          · rw [entryAt_s0]; simp only [saturate1]; exact hph
          · rw [entryAt_s0]; simp only [saturate1]; rw [bumpHost_bound_ne _ _ hbeq]; exact hgen
          · rw [entryAt_s0]; simp only [saturate1]; exact hcell
    ptr := ?_
    ali := ?_
    proven := ?_
    aliP := ?_
    ptrKr := krBind_sat1 w w.ptrKr hw.ptrKr
    aliasKr := krBind_sat1 w w.aliasKr hw.aliasKr
    noInPlace := hw.noInPlace
    ver := ?_
    view := by
      cases hv : w.viewOn with
      | none => simp only [saturate1, ViewOk, hv]
      | some sid =>
          cases sid with
          | s1 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s1, hv] at hvw
              simp only [saturate1, ViewOk, entryAt_s1, hv]
              exact hvw
          | s0 =>
              have hvw := hw.view
              simp only [ViewOk, entryAt_s0, hv] at hvw
              simp only [saturate1, ViewOk, entryAt_s0, hv]
              exact hvw
    distinct := ?_
  }
  · refine ⟨?_, ?_, ?_⟩
    · intro hbr ha hbd
      have hbr0 : w.ptr.brand = some w.host0.brand := by
        simp only [saturate1] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      simp only [saturate1] at ha hbd
      have hold := hw.ptr.1 hbr0 ha hbd
      have hne : (w.ptr.slot == some .s1) = false := by rw [hold.1]; rfl
      simp only [saturate1]
      rw [bumpFat_slot, bumpFat_gen_ne _ _ hne]
      exact hold
    · intro hbr ha1 hbd1
      have hbr1 : w.ptr.brand = some w.host1.brand := by
        simp only [saturate1] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      have hold := hw.ptr.2.1 hbr1 ha1 hbd1
      simp only [saturate1]
      refine ⟨?_, ?_⟩
      · rw [bumpFat_slot]; exact hold.1
      · rw [bumpFat_gen_eq _ _ hold.1]
    · intro hact hbr
      have hbrP : w.ptr.brand = some w.paramHost.brand := by
        simp only [saturate1] at hbr
        rw [bumpFat_brand, bumpHost_brand] at hbr
        exact hbr
      obtain ⟨sid, hsid, hps, hpg⟩ := hw.ptr.2.2 hact hbrP
      cases sid with
      | s1 =>
          simp only [saturate1]
          refine ⟨.s1, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_eq _ _ hps, bumpHost_bound_eq _ _ hsid]
      | s0 =>
          have hpb : (w.ptr.slot == some .s1) = false := by rw [hps]; rfl
          have hhb : (w.paramHost.slot == some .s1) = false := by rw [hsid]; rfl
          simp only [saturate1]
          refine ⟨.s0, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_ne _ _ hpb, bumpHost_bound_ne _ _ hhb]; exact hpg
  · refine ⟨?_, ?_, ?_⟩
    · intro hbr ha hbd
      have hbr0 : w.aliasPtr.brand = some w.host0.brand := by
        simp only [saturate1] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      simp only [saturate1] at ha hbd
      have hold := hw.ali.1 hbr0 ha hbd
      have hne : (w.aliasPtr.slot == some .s1) = false := by rw [hold.1]; rfl
      simp only [saturate1]
      rw [bumpFat_slot, bumpFat_gen_ne _ _ hne]
      exact hold
    · intro hbr ha1 hbd1
      have hbr1 : w.aliasPtr.brand = some w.host1.brand := by
        simp only [saturate1] at hbr
        rw [bumpFat_brand] at hbr
        exact hbr
      have hold := hw.ali.2.1 hbr1 ha1 hbd1
      simp only [saturate1]
      refine ⟨?_, ?_⟩
      · rw [bumpFat_slot]; exact hold.1
      · rw [bumpFat_gen_eq _ _ hold.1]
    · intro hact hbr
      have hbrP : w.aliasPtr.brand = some w.paramHost.brand := by
        simp only [saturate1] at hbr
        rw [bumpFat_brand, bumpHost_brand] at hbr
        exact hbr
      obtain ⟨sid, hsid, hps, hpg⟩ := hw.ali.2.2 hact hbrP
      cases sid with
      | s1 =>
          simp only [saturate1]
          refine ⟨.s1, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_eq _ _ hps, bumpHost_bound_eq _ _ hsid]
      | s0 =>
          have hpb : (w.aliasPtr.slot == some .s1) = false := by rw [hps]; rfl
          have hhb : (w.paramHost.slot == some .s1) = false := by rw [hsid]; rfl
          simp only [saturate1]
          refine ⟨.s0, ?_, ?_, ?_⟩
          · rw [bumpHost_slot]; exact hsid
          · rw [bumpFat_slot]; exact hps
          · rw [bumpFat_gen_ne _ _ hpb, bumpHost_bound_ne _ _ hhb]; exact hpg
  · intro hpr
    have hp0 : w.proven = true := by simpa [saturate1] using hpr
    unfold LivePtr
    obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.proven hp0
    cases sid with
    | s1 =>
        have hbeq : (w.ptr.slot == some .s1) = true := by rw [hslot]; rfl
        refine ⟨.s1, ?_, ?_, ?_, ?_⟩
        · simp only [saturate1]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s1]; simp only [saturate1]; exact hph
        · rw [entryAt_s1]; simp only [saturate1]; rw [bumpFat_gen_eq _ _ hslot]
        · rw [entryAt_s1]; simp only [saturate1]; exact hcell
    | s0 =>
        have hbeq : (w.ptr.slot == some .s1) = false := by rw [hslot]; rfl
        refine ⟨.s0, ?_, ?_, ?_, ?_⟩
        · simp only [saturate1]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s0]; simp only [saturate1]; exact hph
        · rw [entryAt_s0]; simp only [saturate1]; rw [bumpFat_gen_ne _ _ hbeq]; exact hgen
        · rw [entryAt_s0]; simp only [saturate1]; exact hcell
  · intro hpr
    have hp0 : w.aliasProven = true := by simpa [saturate1] using hpr
    unfold LivePtr
    obtain ⟨sid, hslot, hph, hgen, hcell⟩ := hw.aliP hp0
    cases sid with
    | s1 =>
        refine ⟨.s1, ?_, ?_, ?_, ?_⟩
        · simp only [saturate1]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s1]; simp only [saturate1]; exact hph
        · rw [entryAt_s1]; simp only [saturate1]; rw [bumpFat_gen_eq _ _ hslot]
        · rw [entryAt_s1]; simp only [saturate1]; exact hcell
    | s0 =>
        have hbeq : (w.aliasPtr.slot == some .s1) = false := by rw [hslot]; rfl
        refine ⟨.s0, ?_, ?_, ?_, ?_⟩
        · simp only [saturate1]; rw [bumpFat_slot]; exact hslot
        · rw [entryAt_s0]; simp only [saturate1]; exact hph
        · rw [entryAt_s0]; simp only [saturate1]; rw [bumpFat_gen_ne _ _ hbeq]; exact hgen
        · rw [entryAt_s0]; simp only [saturate1]; exact hcell
  · refine ⟨hw.ver.1, by simp only [saturate1]; exact hw.ver.2.1, ?_, ?_, ?_⟩
    · cases hb : (w.paramHost.slot == some .s1) with
      | true =>
          simp only [saturate1]
          rw [bumpHost_brand]
          exact hw.ver.2.2.1
      | false =>
          simp only [saturate1]
          rw [bumpHost_brand]
          exact hw.ver.2.2.1
    · cases hb : (w.ptr.slot == some .s1) with
      | true =>
          simp only [saturate1, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.1
      | false =>
          simp only [saturate1, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.1
    · cases hb : (w.aliasPtr.slot == some .s1) with
      | true =>
          simp only [saturate1, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.2
      | false =>
          simp only [saturate1, brandVer]
          rw [bumpFat_brand]
          exact hw.ver.2.2.2.2
  · refine ⟨?_, ?_, ?_⟩
    · intro ha0 ha1 hb0 hb1 heq
      simp only [saturate1] at ha0 ha1 hb0 hb1 heq
      exact hw.distinct.1 ha0 ha1 hb0 hb1 heq
    · intro hact heq
      simp only [saturate1] at hact heq
      rw [bumpHost_brand] at heq
      exact hw.distinct.2.1 hact heq
    · intro hact heq
      simp only [saturate1] at hact heq
      rw [bumpHost_brand] at heq
      exact hw.distinct.2.2 hact heq

def setView (w : World) (sid : SlotId) : World :=
  { w with viewOn := some sid }

theorem live_setView (w : World) (sid : SlotId) (p : Fat) (h : LivePtr w p) :
    LivePtr (setView w sid) p := by
  unfold LivePtr at h ⊢
  obtain ⟨s, hs, hph, hgen, hcell⟩ := h
  refine ⟨s, hs, ?_, ?_, ?_⟩
  · cases s with
    | s0 => rw [entryAt_s0]; simp only [setView]; exact hph
    | s1 => rw [entryAt_s1]; simp only [setView]; exact hph
  · cases s with
    | s0 => rw [entryAt_s0]; simp only [setView]; exact hgen
    | s1 => rw [entryAt_s1]; simp only [setView]; exact hgen
  · cases s with
    | s0 => rw [entryAt_s0]; simp only [setView]; exact hcell
    | s1 => rw [entryAt_s1]; simp only [setView]; exact hcell

theorem setView_inv (w : World) (hw : WInv w) (sid : SlotId)
    (hr : (entryAt w sid).readers > 0) : WInv (setView w sid) := by
  refine {
    e0 := hw.e0
    e1 := hw.e1
    sync0 := hw.sync0
    sync1 := hw.sync1
    h0 := hw.h0
    h1 := hw.h1
    param := hw.param
    ptr := hw.ptr
    ali := hw.ali
    proven := by
      intro h
      exact live_setView w sid w.ptr (hw.proven (by simpa [setView] using h))
    aliP := by
      intro h
      exact live_setView w sid w.aliasPtr (hw.aliP (by simpa [setView] using h))
    ptrKr := krBind_frame w (setView w sid) w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w (setView w sid) w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := hw.ver
    view := by
      cases sid with
      | s0 => simp only [setView, ViewOk, entryAt_s0]; exact hr
      | s1 => simp only [setView, ViewOk, entryAt_s1]; exact hr
    distinct := hw.distinct
  }

def clearOpt0 (w : World) : World :=
  { w with e0 := clearOptField w.e0 }

def clearOpt1 (w : World) : World :=
  { w with e1 := clearOptField w.e1 }

def flip0 (w : World) : World :=
  { w with e0 := flipSum w.e0 }

def flip1 (w : World) : World :=
  { w with e1 := flipSum w.e1 }

def copyOpt0 (w : World) : World :=
  { w with localOpt := w.e0.optField, localHeld := true }

def copyOpt1 (w : World) : World :=
  { w with localOpt := w.e1.optField, localHeld := true }

def readLocalOpt (w : World) : World :=
  { w with lastRead := w.localOpt.getD 0 }

def matchCopy0 (w : World) : World :=
  { w with localSum := some w.e0.sumField, localHeld := true }

def matchCopy1 (w : World) : World :=
  { w with localSum := some w.e1.sumField, localHeld := true }

def readLocalSum (w : World) : World :=
  { w with lastRead := match w.localSum with | some s => readSumCopy s | none => 0 }

theorem meta_inv (w : World) (hw : WInv w)
    (localHeld : Bool) (localOpt : Option Nat) (localSum : Option SumPayload) (lastRead : Nat) :
    WInv { w with localHeld := localHeld, localOpt := localOpt, localSum := localSum, lastRead := lastRead } := by
  exact {
    e0 := hw.e0, e1 := hw.e1, sync0 := hw.sync0, sync1 := hw.sync1
    h0 := hw.h0, h1 := hw.h1, param := hw.param, ptr := hw.ptr, ali := hw.ali
    proven := hw.proven, aliP := hw.aliP
    ptrKr := krBind_frame w { w with localHeld := localHeld, localOpt := localOpt, localSum := localSum, lastRead := lastRead } w.ptrKr hw.ptrKr rfl rfl rfl rfl
    aliasKr := krBind_frame w { w with localHeld := localHeld, localOpt := localOpt, localSum := localSum, lastRead := lastRead } w.aliasKr hw.aliasKr rfl rfl rfl rfl
    noInPlace := hw.noInPlace
    ver := hw.ver, view := hw.view, distinct := hw.distinct
  }

theorem copyOpt0_inv (w : World) (hw : WInv w) : WInv (copyOpt0 w) := by
  simpa [copyOpt0] using meta_inv w hw true w.e0.optField w.localSum w.lastRead

theorem copyOpt1_inv (w : World) (hw : WInv w) : WInv (copyOpt1 w) := by
  simpa [copyOpt1] using meta_inv w hw true w.e1.optField w.localSum w.lastRead

theorem readLocalOpt_inv (w : World) (hw : WInv w) : WInv (readLocalOpt w) := by
  simpa [readLocalOpt] using meta_inv w hw w.localHeld w.localOpt w.localSum (w.localOpt.getD 0)

theorem matchCopy0_inv (w : World) (hw : WInv w) : WInv (matchCopy0 w) := by
  simpa [matchCopy0] using meta_inv w hw true w.localOpt (some w.e0.sumField) w.lastRead

theorem matchCopy1_inv (w : World) (hw : WInv w) : WInv (matchCopy1 w) := by
  simpa [matchCopy1] using meta_inv w hw true w.localOpt (some w.e1.sumField) w.lastRead

theorem readLocalSum_inv (w : World) (hw : WInv w) : WInv (readLocalSum w) := by
  simpa [readLocalSum] using
    meta_inv w hw w.localHeld w.localOpt w.localSum
      (match w.localSum with | some s => readSumCopy s | none => 0)

theorem and5 {a b c d e : Bool} (h : (a && b && c && d && e) = true) :
    a = true ∧ b = true ∧ c = true ∧ d = true ∧ e = true := by
  cases a <;> cases b <;> cases c <;> cases d <;> cases e <;>
    first | exact ⟨rfl, rfl, rfl, rfl, rfl⟩ | cases h

theorem phase_or_prop {p : Phase} (h : (p == .Active || p == .DeferredFree) = true) :
    p = .Active ∨ p = .DeferredFree := by
  have hor := bool_or_split h
  cases hor with
  | inl ha => exact Or.inl (phaseOfBeq ha)
  | inr hd => exact Or.inr (phaseOfBeq hd)

theorem cells_ne_of_isSome {c : Option Nat} (h : c.isSome = true) : c ≠ none := by
  cases c with
  | none => cases h
  | some _ => intro hn; cases hn

theorem live_e0 (w : World) (p : Fat) (e0 : Entry) (h : LivePtr w p)
    (hph : e0.phase = w.e0.phase) (hgen : e0.gen = w.e0.gen) (hcell : e0.cells = w.e0.cells) :
    LivePtr { w with e0 := e0 } p := by
  unfold LivePtr at h ⊢
  obtain ⟨s, hs, hp, hg, hc⟩ := h
  refine ⟨s, hs, ?_, ?_, ?_⟩
  · cases s with
    | s0 =>
        rw [entryAt_s0] at hp
        rw [entryAt_s0, hph]
        exact hp
    | s1 =>
        rw [entryAt_s1] at hp
        rw [entryAt_s1]
        exact hp
  · cases s with
    | s0 =>
        rw [entryAt_s0] at hg
        rw [entryAt_s0, hgen]
        exact hg
    | s1 =>
        rw [entryAt_s1] at hg
        rw [entryAt_s1]
        exact hg
  · cases s with
    | s0 =>
        rw [entryAt_s0] at hc
        rw [entryAt_s0, hcell]
        exact hc
    | s1 =>
        rw [entryAt_s1] at hc
        rw [entryAt_s1]
        exact hc

theorem live_e1 (w : World) (p : Fat) (e1 : Entry) (h : LivePtr w p)
    (hph : e1.phase = w.e1.phase) (hgen : e1.gen = w.e1.gen) (hcell : e1.cells = w.e1.cells) :
    LivePtr { w with e1 := e1 } p := by
  unfold LivePtr at h ⊢
  obtain ⟨s, hs, hp, hg, hc⟩ := h
  refine ⟨s, hs, ?_, ?_, ?_⟩
  · cases s with
    | s0 =>
        rw [entryAt_s0] at hp
        rw [entryAt_s0]
        exact hp
    | s1 =>
        rw [entryAt_s1] at hp
        rw [entryAt_s1, hph]
        exact hp
  · cases s with
    | s0 =>
        rw [entryAt_s0] at hg
        rw [entryAt_s0]
        exact hg
    | s1 =>
        rw [entryAt_s1] at hg
        rw [entryAt_s1, hgen]
        exact hg
  · cases s with
    | s0 =>
        rw [entryAt_s0] at hc
        rw [entryAt_s0]
        exact hc
    | s1 =>
        rw [entryAt_s1] at hc
        rw [entryAt_s1, hcell]
        exact hc

theorem inv_e0 (w : World) (hw : WInv w) (e0 : Entry) (he : EInv e0)
    (hph : e0.phase = w.e0.phase) (hgen : e0.gen = w.e0.gen) (hbg : e0.birthGen = w.e0.birthGen)
    (hcell : e0.cells = w.e0.cells) (hrd : e0.readers = w.e0.readers) :
    WInv { w with e0 := e0 } := by
  refine {
    e0 := he
    e1 := hw.e1
    sync0 := by rw [hw.sync0, ← hrd]
    sync1 := hw.sync1
    h0 := by
      intro ha
      have hold := hw.h0 ha
      refine ⟨hold.1, by rw [hph]; exact hold.2.1, ?_⟩
      intro hb
      have hg0 := hold.2.2 hb
      exact ⟨by rw [hgen]; exact hg0.1, by rw [hcell]; exact hg0.2⟩
    h1 := hw.h1
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hphs, hgens, hcells⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, sid, hsid, ?_, ?_, ?_⟩
      · cases sid with
        | s0 =>
            rw [entryAt_s0] at hphs
            rw [entryAt_s0, hph]
            exact hphs
        | s1 =>
            rw [entryAt_s1] at hphs
            rw [entryAt_s1]
            exact hphs
      · cases sid with
        | s0 =>
            rw [entryAt_s0] at hgens
            rw [entryAt_s0, hgen]
            exact hgens
        | s1 =>
            rw [entryAt_s1] at hgens
            rw [entryAt_s1]
            exact hgens
      · cases sid with
        | s0 =>
            rw [entryAt_s0] at hcells
            rw [entryAt_s0, hcell]
            exact hcells
        | s1 =>
            rw [entryAt_s1] at hcells
            rw [entryAt_s1]
            exact hcells
    ptr := by
      have h := hw.ptr
      simp only [PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro hp
      exact live_e0 w w.ptr e0 (hw.proven hp) hph hgen hcell
    aliP := by
      intro hp
      exact live_e0 w w.aliasPtr e0 (hw.aliP hp) hph hgen hcell
    ptrKr := krBind_frame w { w with e0 := e0 } w.ptrKr hw.ptrKr hrd hbg rfl rfl
    aliasKr := krBind_frame w { w with e0 := e0 } w.aliasKr hw.aliasKr hrd hbg rfl rfl
    noInPlace := hw.noInPlace
    ver := by
      have h := hw.ver
      simp only [VerOk] at h ⊢
      exact h
    view := by
      have v := hw.view
      cases hv : w.viewOn with
      | none => simp only [ViewOk]
      | some sid =>
          cases sid with
          | s0 =>
              simp only [ViewOk, hv] at v
              simp only [ViewOk, entryAt_s0]
              rw [hrd]
              exact v
          | s1 =>
              simp only [ViewOk, hv] at v
              simp only [ViewOk, entryAt_s1]
              exact v
    distinct := hw.distinct
  }

theorem inv_e1 (w : World) (hw : WInv w) (e1 : Entry) (he : EInv e1)
    (hph : e1.phase = w.e1.phase) (hgen : e1.gen = w.e1.gen) (hbg : e1.birthGen = w.e1.birthGen)
    (hcell : e1.cells = w.e1.cells) (hrd : e1.readers = w.e1.readers) :
    WInv { w with e1 := e1 } := by
  refine {
    e0 := hw.e0
    e1 := he
    sync0 := hw.sync0
    sync1 := by rw [hw.sync1, ← hrd]
    h0 := hw.h0
    h1 := by
      intro ha
      have hold := hw.h1 ha
      refine ⟨hold.1, by rw [hph]; exact hold.2.1, ?_⟩
      intro hb
      have hg0 := hold.2.2 hb
      exact ⟨by rw [hgen]; exact hg0.1, by rw [hcell]; exact hg0.2⟩
    param := by
      intro hact
      have hold := hw.param hact
      obtain ⟨sid, hsid, hphs, hgens, hcells⟩ := hold.2.2
      refine ⟨hold.1, hold.2.1, sid, hsid, ?_, ?_, ?_⟩
      · cases sid with
        | s0 =>
            rw [entryAt_s0] at hphs
            rw [entryAt_s0]
            exact hphs
        | s1 =>
            rw [entryAt_s1] at hphs
            rw [entryAt_s1, hph]
            exact hphs
      · cases sid with
        | s0 =>
            rw [entryAt_s0] at hgens
            rw [entryAt_s0]
            exact hgens
        | s1 =>
            rw [entryAt_s1] at hgens
            rw [entryAt_s1, hgen]
            exact hgens
      · cases sid with
        | s0 =>
            rw [entryAt_s0] at hcells
            rw [entryAt_s0]
            exact hcells
        | s1 =>
            rw [entryAt_s1] at hcells
            rw [entryAt_s1, hcell]
            exact hcells
    ptr := by
      have h := hw.ptr
      simp only [PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    ali := by
      have h := hw.ali
      simp only [PtrOk, Agrees, ParamAgrees] at h ⊢
      exact h
    proven := by
      intro hp
      exact live_e1 w w.ptr e1 (hw.proven hp) hph hgen hcell
    aliP := by
      intro hp
      exact live_e1 w w.aliasPtr e1 (hw.aliP hp) hph hgen hcell
    ptrKr := krBind_frame w { w with e1 := e1 } w.ptrKr hw.ptrKr rfl rfl hrd hbg
    aliasKr := krBind_frame w { w with e1 := e1 } w.aliasKr hw.aliasKr rfl rfl hrd hbg
    noInPlace := hw.noInPlace
    ver := by
      have h := hw.ver
      simp only [VerOk] at h ⊢
      exact h
    view := by
      have v := hw.view
      cases hv : w.viewOn with
      | none => simp only [ViewOk]
      | some sid =>
          cases sid with
          | s0 =>
              simp only [ViewOk, hv] at v
              simp only [ViewOk, entryAt_s0]
              exact v
          | s1 =>
              simp only [ViewOk, hv] at v
              simp only [ViewOk, entryAt_s1]
              rw [hrd]
              exact v
    distinct := hw.distinct
  }

theorem clearOpt0_inv (w : World) (hw : WInv w) : WInv (clearOpt0 w) :=
  inv_e0 w hw (clearOptField w.e0) (einv_opt w.e0 hw.e0) rfl rfl rfl rfl rfl

theorem clearOpt1_inv (w : World) (hw : WInv w) : WInv (clearOpt1 w) :=
  inv_e1 w hw (clearOptField w.e1) (einv_opt w.e1 hw.e1) rfl rfl rfl rfl rfl

theorem flip0_inv (w : World) (hw : WInv w) : WInv (flip0 w) :=
  inv_e0 w hw (flipSum w.e0) (einv_flip w.e0 hw.e0) rfl rfl rfl rfl rfl

theorem flip1_inv (w : World) (hw : WInv w) : WInv (flip1 w) :=
  inv_e1 w hw (flipSum w.e1) (einv_flip w.e1 hw.e1) rfl rfl rfl rfl rfl

theorem brand_ne_hit {h : Host} {b : Brand} (hne : h.brand ≠ b) : brandHit h b = false := by
  unfold brandHit
  cases ha : h.alive with
  | false => rfl
  | true =>
      cases hb : h.branded with
      | false => rfl
      | true =>
          have hbeq : (h.brand == b) = false := by
            cases hq : (h.brand == b) with
            | false => rfl
            | true => exact absurd (brand_eq_of_beq hq) hne
          rw [hbeq]
          rfl

theorem host0_brand_target (w : World) (hw : WInv w)
    (ha : w.host0.alive = true) (hb : w.host0.branded = true) :
    w.host0.slot = some .s0 ∧ w.e0.phase = .Active ∧
      brandTarget w w.host0.brand = some (.s0, w.e0.gen) := by
  have hs := hw.h0 ha
  have hg := (hs.2.2 hb).1
  have hhit : brandHit w.host0 w.host0.brand = true := by
    unfold brandHit
    rw [ha, hb, brand_beq_refl w.host0.brand]
    rfl
  refine ⟨hs.1, hs.2.1, ?_⟩
  unfold brandTarget
  rw [hhit, ite_eq_left (Eq.refl true), hg]

theorem host1_brand_target (w : World) (hw : WInv w)
    (ha : w.host1.alive = true) (hb : w.host1.branded = true) :
    w.host1.slot = some .s1 ∧ w.e1.phase = .Active ∧
      brandTarget w w.host1.brand = some (.s1, w.e1.gen) := by
  have hs := hw.h1 ha
  have hg := (hs.2.2 hb).1
  have hskip : brandHit w.host0 w.host1.brand = false := by
    cases ha0 : w.host0.alive with
    | false =>
        unfold brandHit
        rw [ha0]
        rfl
    | true =>
        cases hb0 : w.host0.branded with
        | false =>
            unfold brandHit
            rw [ha0, hb0]
            rfl
        | true =>
            exact brand_ne_hit (hw.distinct.1 ha0 ha hb0 hb)
  have hhit : brandHit w.host1 w.host1.brand = true := by
    unfold brandHit
    rw [ha, hb, brand_beq_refl w.host1.brand]
    rfl
  refine ⟨hs.1, hs.2.1, ?_⟩
  unfold brandTarget
  rw [hskip, ite_eq_right Bool.false_ne_true, hhit, ite_eq_left (Eq.refl true), hg]

theorem param_brand_target (w : World) (hw : WInv w) (hact : w.paramActive = true) :
    ∃ sid, w.paramHost.slot = some sid ∧
      (entryAt w sid).phase = .Active ∧
      brandTarget w w.paramHost.brand = some (sid, (entryAt w sid).gen) := by
  have hok := hw.param hact
  obtain ⟨sid, hsid, hph, hgen, _⟩ := hok.2.2
  have h0f : brandHit w.host0 w.paramHost.brand = false :=
    brand_ne_hit (Ne.symm (hw.distinct.2.1 hact))
  have h1f : brandHit w.host1 w.paramHost.brand = false :=
    brand_ne_hit (Ne.symm (hw.distinct.2.2 hact))
  have hhit : brandHit w.paramHost w.paramHost.brand = true := by
    unfold brandHit
    rw [hok.1, hok.2.1, brand_beq_refl w.paramHost.brand]
    rfl
  have hgate : (w.paramActive && brandHit w.paramHost w.paramHost.brand) = true := by
    rw [hact, hhit]
    rfl
  refine ⟨sid, hsid, hph, ?_⟩
  unfold brandTarget
  rw [h0f, ite_eq_right Bool.false_ne_true, h1f, ite_eq_right Bool.false_ne_true, hgate,
    ite_eq_left (Eq.refl true), hsid, hgen]

theorem ptr_agrees_target (w : World) (hw : WInv w) (b : Brand) (sid : SlotId) (g : Nat)
    (hbr : w.ptr.brand = some b) (ht : brandTarget w b = some (sid, g)) :
    w.ptr.slot = some sid ∧ w.ptr.gen = g := by
  unfold brandTarget at ht
  cases h0 : brandHit w.host0 b with
  | true =>
      rw [h0, ite_eq_left (Eq.refl true)] at ht
      have hp := hit_alive w.host0 b h0
      have hslot := hw.ptr.1 (by rw [hbr, hp.2.2]) hp.1 hp.2.1
      have heq : ((.s0, w.host0.boundGen) : SlotId × Nat) = (sid, g) := Option.some.inj ht
      cases heq
      exact ⟨hslot.1, hslot.2⟩
  | false =>
      rw [h0, ite_eq_right Bool.false_ne_true] at ht
      cases h1 : brandHit w.host1 b with
      | true =>
          rw [h1, ite_eq_left (Eq.refl true)] at ht
          have hp := hit_alive w.host1 b h1
          have hslot := hw.ptr.2.1 (by rw [hbr, hp.2.2]) hp.1 hp.2.1
          have heq : ((.s1, w.host1.boundGen) : SlotId × Nat) = (sid, g) := Option.some.inj ht
          cases heq
          exact ⟨hslot.1, hslot.2⟩
      | false =>
          rw [h1, ite_eq_right Bool.false_ne_true] at ht
          cases hpa : (w.paramActive && brandHit w.paramHost b) with
          | false =>
              rw [hpa, ite_eq_right Bool.false_ne_true] at ht
              cases ht
          | true =>
              rw [hpa, ite_eq_left (Eq.refl true)] at ht
              have ⟨hact, hhit⟩ := and2 hpa
              have hp := hit_alive w.paramHost b hhit
              have hbP : w.ptr.brand = some w.paramHost.brand := by rw [hbr, hp.2.2]
              obtain ⟨sid', hsid, hps, hpg⟩ := hw.ptr.2.2 hact hbP
              cases hpslot : w.paramHost.slot with
              | none =>
                  rw [hpslot] at ht
                  cases ht
              | some s =>
                  rw [hpslot] at ht
                  have heq : ((s, w.paramHost.boundGen) : SlotId × Nat) = (sid, g) :=
                    Option.some.inj ht
                  cases heq
                  rw [hpslot] at hsid
                  cases hsid
                  exact ⟨hps, hpg⟩

theorem static_brand_implies_active_slot (w : World) (hw : WInv w)
    (hb : brandElide w = true) :
    ∃ sid, w.ptr.slot = some sid ∧ (entryAt w sid).phase = .Active ∧
      (entryAt w sid).gen = w.ptr.gen ∧ (entryAt w sid).cells ≠ none :=
  static_brand_implies_slot_live w hw hb

inductive Trace where
  | ok (w : World)
  | err (e : AErr) (w : World)
  | fault (f : Fault) (w : World)

def traceInv : Trace → Prop
  | .ok w => WInv w
  | .err _ w => WInv w
  | .fault _ _ => False

def noFault : Trace → Prop
  | .fault _ _ => False
  | .ok _ => True
  | .err _ _ => True

theorem trace_no_fault {t : Trace} (h : traceInv t) : noFault t := by
  cases t with
  | ok _ => trivial
  | err _ _ => trivial
  | fault _ _ => exact h

inductive Op where
  | mint (branded : Bool) (site : Nat)
  | alloc (regime : SpecRegime) (p : Payload) (mutable : Bool) (value : Nat)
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
  | readView
  | mutSelf
  | escapeView
  | escapePtr
  | safeEscape
  | lexDrop
  | dynDrop
  | rebind (site : Nat)
  | overwriteField (depth : Nat)
  | joinBrand (b1 b2 : Option Brand)
  | loopBrand
  | mutPass
  | addBrandField
  | partialDestruct
  | enterCall (site : Nat)
  | retagParam
  | assignAcross
  | widen
  | readViaGc
  | narrowTo
  | implicitNarrow
  | loadOther
  | saturate
  | copyOpt
  | readLocalOpt
  | matchCopy
  | readLocalSum
  | aliasClearOpt
  | aliasFlipSum
  | inPlaceOpt
  | rawWriteAlias (v : Nat)
  | rawNarrowOpt
  | rawReadOptInPlace
  | rawBorrowSum
  | rawReadSumInPlace

def domMatch (e : Entry) (p : Fat) : Bool :=
  (e.phase == .Active || e.phase == .DeferredFree) && e.cells.isSome && (p.gen == e.birthGen)

theorem domMatch_phase {e : Entry} {p : Fat} (h : domMatch e p = true) :
    e.phase = .Active ∨ e.phase = .DeferredFree :=
  phase_or_prop (and3 h).1

theorem domMatch_cells {e : Entry} {p : Fat} (h : domMatch e p = true) :
    e.cells ≠ none :=
  cells_ne_of_isSome (and3 h).2.1

theorem livePtr_domMatch (w : World) (hw : WInv w) (sid : SlotId) (p : Fat)
    (hslot : p.slot = some sid) (hl : LivePtr w p) :
    domMatch (entryAt w sid) p = true := by
  obtain ⟨s, hs, hph, hgen, hcell⟩ := hl
  have hse : s = sid := Option.some.inj (by rw [← hs, hslot])
  subst hse
  cases s with
  | s0 =>
      rw [entryAt_s0] at hph hgen hcell ⊢
      have hb : w.e0.birthGen = w.e0.gen := hw.e0.active_birth hph
      have hphb : (w.e0.phase == .Active || w.e0.phase == .DeferredFree) = true := by
        rw [hph]; rfl
      have hcb : w.e0.cells.isSome = true := by
        cases hc : w.e0.cells with
        | none => exact absurd hc hcell
        | some _ => rfl
      have hgb : (p.gen == w.e0.birthGen) = true := nat_beq_true (by rw [hb, hgen])
      simp only [domMatch, hphb, hcb, hgb]
      rfl
  | s1 =>
      rw [entryAt_s1] at hph hgen hcell ⊢
      have hb : w.e1.birthGen = w.e1.gen := hw.e1.active_birth hph
      have hphb : (w.e1.phase == .Active || w.e1.phase == .DeferredFree) = true := by
        rw [hph]; rfl
      have hcb : w.e1.cells.isSome = true := by
        cases hc : w.e1.cells with
        | none => exact absurd hc hcell
        | some _ => rfl
      have hgb : (p.gen == w.e1.birthGen) = true := nat_beq_true (by rw [hb, hgen])
      simp only [domMatch, hphb, hcb, hgb]
      rfl

def ptrKrAuth (sid : SlotId) (p : Fat) (pKr : Option (SlotId × Nat)) : Bool :=
  match pKr with
  | none => false
  | some (ks, kg) => (ks == sid) && (p.gen == kg)

def ptrGenCheck (e : Entry) (p : Fat) : Bool :=
  e.phase == .Active && e.cells.isSome && (p.gen == e.gen)

/-- 当前指针单步访问授权：动态已证 `proven`、静态品牌命中 `ptrBrandElide`、
    当前指针自身取得的 `KR`（绑定同槽位与诞生代际）、或当步动态代际校验 `ptrGenCheck`。
    别的指针持有的 `kr0` / `kr1` 不构成当前指针的授权。 -/
def ptrAccessAuth (w : World) (sid : SlotId) (p : Fat)
    (pProven : Bool) (pKr : Option (SlotId × Nat)) : Bool :=
  pProven || ptrBrandElide w p || ptrKrAuth sid p pKr || ptrGenCheck (entryAt w sid) p

theorem ptrAccessAuth_implies_domMatch (w : World) (hw : WInv w) (sid : SlotId) (p : Fat)
    (pProven : Bool) (pKr : Option (SlotId × Nat))
    (hslot : p.slot = some sid) (hpOk : PtrOk w p)
    (hProv : pProven = true → LivePtr w p)
    (hKr : KrBindOk w pKr)
    (hauth : ptrAccessAuth w sid p pProven pKr = true) :
    domMatch (entryAt w sid) p = true := by
  unfold ptrAccessAuth at hauth
  cases hp : pProven with
  | true => exact livePtr_domMatch w hw sid p hslot (hProv hp)
  | false =>
      cases hb : ptrBrandElide w p with
      | true => exact livePtr_domMatch w hw sid p hslot (ptr_brand_implies_live w hw p hpOk hb)
      | false =>
          cases hk : ptrKrAuth sid p pKr with
          | true =>
              unfold ptrKrAuth at hk
              cases hpkr : pKr with
              | none => simp only [hpkr] at hk; cases hk
              | some pair =>
                  obtain ⟨ks, kg⟩ := pair
                  simp only [hpkr] at hk hKr
                  have ⟨hks, hkg⟩ := and2 hk
                  have hkse : ks = sid := slot_eq_of_beq hks
                  subst hkse
                  have hpgen : p.gen = kg := Nat.eq_of_beq_eq_true hkg
                  obtain ⟨hrd, hbg⟩ := hKr
                  cases ks with
                  | s0 =>
                      rw [entryAt_s0] at hrd hbg ⊢
                      have hph := phase_if_readers w.e0 hw.e0 hrd
                      have hcell := cells_if_readers w.e0 hw.e0 hrd
                      have hphb : (w.e0.phase == .Active || w.e0.phase == .DeferredFree) = true := by
                        cases hph with
                        | inl ha => rw [ha]; rfl
                        | inr hd => rw [hd]; rfl
                      have hcb : w.e0.cells.isSome = true := by
                        cases hc : w.e0.cells with
                        | none => exact absurd hc hcell
                        | some _ => rfl
                      have hgb : (p.gen == w.e0.birthGen) = true := nat_beq_true (by rw [hpgen, hbg])
                      simp only [domMatch, hphb, hcb, hgb]
                      rfl
                  | s1 =>
                      rw [entryAt_s1] at hrd hbg ⊢
                      have hph := phase_if_readers w.e1 hw.e1 hrd
                      have hcell := cells_if_readers w.e1 hw.e1 hrd
                      have hphb : (w.e1.phase == .Active || w.e1.phase == .DeferredFree) = true := by
                        cases hph with
                        | inl ha => rw [ha]; rfl
                        | inr hd => rw [hd]; rfl
                      have hcb : w.e1.cells.isSome = true := by
                        cases hc : w.e1.cells with
                        | none => exact absurd hc hcell
                        | some _ => rfl
                      have hgb : (p.gen == w.e1.birthGen) = true := nat_beq_true (by rw [hpgen, hbg])
                      simp only [domMatch, hphb, hcb, hgb]
                      rfl
          | false =>
              have hgenCk : ptrGenCheck (entryAt w sid) p = true := by
                have hf0 : (pProven || ptrBrandElide w p || ptrKrAuth sid p pKr) = false := by
                  rw [hp, hb, hk]; rfl
                rw [hf0] at hauth
                simp only [Bool.false_or] at hauth
                exact hauth
              unfold ptrGenCheck at hgenCk
              have ⟨hph0, hcb, hgb0⟩ := and3 hgenCk
              have hph : (entryAt w sid).phase = .Active := phaseOfBeq hph0
              have hpgen : p.gen = (entryAt w sid).gen := Nat.eq_of_beq_eq_true hgb0
              cases sid with
              | s0 =>
                  rw [entryAt_s0] at hph hcb hpgen ⊢
                  have hb0 := hw.e0.active_birth hph
                  have hphb : (w.e0.phase == .Active || w.e0.phase == .DeferredFree) = true := by
                    rw [hph]; rfl
                  have hgb : (p.gen == w.e0.birthGen) = true := nat_beq_true (by rw [hb0, hpgen])
                  simp only [domMatch, hphb, hcb, hgb]
                  rfl
              | s1 =>
                  rw [entryAt_s1] at hph hcb hpgen ⊢
                  have hb1 := hw.e1.active_birth hph
                  have hphb : (w.e1.phase == .Active || w.e1.phase == .DeferredFree) = true := by
                    rw [hph]; rfl
                  have hgb : (p.gen == w.e1.birthGen) = true := nat_beq_true (by rw [hb1, hpgen])
                  simp only [domMatch, hphb, hcb, hgb]
                  rfl

def cellOf (w : World) : Nat :=
  match w.ptr.slot with
  | none => 0
  | some .s0 => w.e0.cells.getD 0
  | some .s1 => w.e1.cells.getD 0

def checkedLive (w : World) : Bool :=
  match w.ptr.slot with
  | none => false
  | some .s0 => w.e0.phase == .Active && w.e0.gen == w.ptr.gen && w.e0.cells.isSome
  | some .s1 => w.e1.phase == .Active && w.e1.gen == w.ptr.gen && w.e1.cells.isSome

def derefChecked (w : World) : Trace :=
  if checkedLive w then .ok (touch w (cellOf w)) else .err .invalid w

def derefUnchecked (w : World) : Trace :=
  if canElideStatic w then
    match w.ptr.slot with
    | none => .fault .danglingView w
    | some .s0 =>
        if domMatch w.e0 w.ptr then
          match w.e0.cells with
          | none => .fault .danglingView w
          | some n => .ok (touch w n)
        else
          .fault .staleAccess w
    | some .s1 =>
        if domMatch w.e1 w.ptr then
          match w.e1.cells with
          | none => .fault .danglingView w
          | some n => .ok (touch w n)
        else
          .fault .staleAccess w
  else
    .err .E0329 w

theorem elision_live (w : World) (hw : WInv w) (hc : canElideStatic w = true) :
    LivePtr w w.ptr := by
  unfold canElideStatic at hc
  cases hb : brandElide w with
  | true => exact static_brand_implies_slot_live w hw hb
  | false =>
      rw [hb] at hc
      simp only [Bool.false_or] at hc
      exact hw.proven hc

theorem checked_of_live (w : World) (hl : LivePtr w w.ptr) : checkedLive w = true := by
  obtain ⟨sid, hs, hph, hgen, hcell⟩ := hl
  cases sid with
  | s0 =>
      rw [entryAt_s0] at hph hgen hcell
      have hphb : (w.e0.phase == .Active) = true := by rw [hph]; rfl
      have hgb : (w.e0.gen == w.ptr.gen) = true := nat_beq_true hgen
      have hcb : w.e0.cells.isSome = true := by
        cases hc : w.e0.cells with
        | none => exact absurd hc hcell
        | some _ => rfl
      simp only [checkedLive, hs, hphb, hgb, hcb]
      rfl
  | s1 =>
      rw [entryAt_s1] at hph hgen hcell
      have hphb : (w.e1.phase == .Active) = true := by rw [hph]; rfl
      have hgb : (w.e1.gen == w.ptr.gen) = true := nat_beq_true hgen
      have hcb : w.e1.cells.isSome = true := by
        cases hc : w.e1.cells with
        | none => exact absurd hc hcell
        | some _ => rfl
      simp only [checkedLive, hs, hphb, hgb, hcb]
      rfl

theorem unchecked_of_live (w : World) (hw : WInv w) (hl : LivePtr w w.ptr)
    (hc : canElideStatic w = true) :
    derefUnchecked w = .ok (touch w (cellOf w)) := by
  obtain ⟨sid, hs, hph, hgen, hcell⟩ := hl
  have hdom := livePtr_domMatch w hw sid w.ptr hs ⟨sid, hs, hph, hgen, hcell⟩
  unfold derefUnchecked
  rw [ite_eq_left hc]
  cases sid with
  | s0 =>
      rw [entryAt_s0] at hcell hdom
      rw [hs, ite_eq_left hdom]
      cases hcells : w.e0.cells with
      | none => exact absurd hcells hcell
      | some n =>
          have hco : cellOf w = n := by
            unfold cellOf
            rw [hs, hcells]
            rfl
          rw [hco]
  | s1 =>
      rw [entryAt_s1] at hcell hdom
      rw [hs, ite_eq_left hdom]
      cases hcells : w.e1.cells with
      | none => exact absurd hcells hcell
      | some n =>
          have hco : cellOf w = n := by
            unfold cellOf
            rw [hs, hcells]
            rfl
          rw [hco]

theorem deref_eq (w : World) (hw : WInv w) (hc : canElideStatic w = true) :
    derefUnchecked w = derefChecked w := by
  have hl := elision_live w hw hc
  unfold derefChecked
  rw [ite_eq_left (checked_of_live w hl)]
  exact unchecked_of_live w hw hl hc

theorem stepUnchecked_inv (w : World) (hw : WInv w) : traceInv (derefUnchecked w) := by
  unfold derefUnchecked
  cases hc : canElideStatic w with
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      have hl := elision_live w hw hc
      obtain ⟨sid, hs, hph, hgen, hcell⟩ := hl
      have hdom := livePtr_domMatch w hw sid w.ptr hs ⟨sid, hs, hph, hgen, hcell⟩
      cases sid with
      | s0 =>
          rw [entryAt_s0] at hcell hdom
          rw [hs, ite_eq_left hdom]
          cases hcells : w.e0.cells with
          | none => exact absurd hcells hcell
          | some n => exact touch_inv w hw n
      | s1 =>
          rw [entryAt_s1] at hcell hdom
          rw [hs, ite_eq_left hdom]
          cases hcells : w.e1.cells with
          | none => exact absurd hcells hcell
          | some n => exact touch_inv w hw n

theorem stepChecked_inv (w : World) (hw : WInv w) : traceInv (derefChecked w) := by
  unfold derefChecked
  cases hc : checkedLive w with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact touch_inv w hw (cellOf w)
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

def lexBlocked (w : World) : Bool :=
  match w.focus with
  | .s0 => w.kr0 != 0 && w.host0.ownerOutside == false
  | .s1 => w.kr1 != 0 && w.host1.ownerOutside == false

def narrowGate (e : Entry) (gen : Nat) (alive : Bool) : Bool :=
  e.phase == .Active && gen == e.gen && e.cells.isSome && alive

def carriesArg (w : World) : Bool :=
  match w.ptr.brand with
  | none => false
  | some b => brandHit w.paramHost b

def pointsAtArg (w : World) : Bool :=
  match w.paramHost.slot with
  | none => false
  | some sid =>
      (w.ptr.slot == some sid) &&
      ((entryAt w sid).phase == .Active) &&
      (w.ptr.gen == (entryAt w sid).gen) &&
      ((entryAt w sid).cells.isSome) &&
      (w.ptr.gen == w.paramHost.boundGen)

def focusBrandHit (w : World) : Bool :=
  match w.focus, w.ptr.brand with
  | _, none => false
  | .s0, some b => brandHit w.host0 b
  | .s1, some b => brandHit w.host1 b

def mintFreed (w : World) (branded : Bool) (site : Nat) : World :=
  if w.e0.phase == .Freed then doMint0 w branded site
  else if w.e1.phase == .Freed then doMint1 w branded site
  else w

def stepMint (w : World) (branded : Bool) (site : Nat) : Trace :=
  if w.e0.phase == .Freed then .ok (doMint0 w branded site)
  else if w.e1.phase == .Freed then .ok (doMint1 w branded site)
  else .err .stuck w

def stepAlloc (w : World) (regime : SpecRegime) (p : Payload) (mutable : Bool) (value : Nat) : Trace :=
  match w.focus with
  | .s0 =>
      if w.host0.alive && w.e0.phase == .Active then
        match checkPayload regime mutable p with
        | some err => .err err w
        | none => .ok (alloc0 w mutable value (kindOf p))
      else
        .err .stuck w
  | .s1 =>
      if w.host1.alive && w.e1.phase == .Active then
        match checkPayload regime mutable p with
        | some err => .err err w
        | none => .ok (alloc1 w mutable value (kindOf p))
      else
        .err .stuck w

def stepGet (w : World) : Trace :=
  match w.ptr.slot with
  | none => .err .invalid w
  | some .s0 =>
      if w.e0.phase == .Active && w.ptr.gen == w.e0.gen then
        if u32Max ≤ w.e0.readers then .err .overflow w else .ok (grant0 w)
      else
        .err .invalid w
  | some .s1 =>
      if w.e1.phase == .Active && w.ptr.gen == w.e1.gen then
        if u32Max ≤ w.e1.readers then .err .overflow w else .ok (grant1 w)
      else
        .err .invalid w

def stepGetOpt (w : World) : Trace :=
  match w.ptr.slot with
  | none => .ok w
  | some .s0 =>
      if w.e0.phase == .Active && w.ptr.gen == w.e0.gen then
        if u32Max ≤ w.e0.readers then .err .overflow w else .ok (grant0 w)
      else
        .ok w
  | some .s1 =>
      if w.e1.phase == .Active && w.ptr.gen == w.e1.gen then
        if u32Max ≤ w.e1.readers then .err .overflow w else .ok (grant1 w)
      else
        .ok w

def stepGetMut (w : World) : Trace :=
  if w.ptr.mutable then stepGet w else .err .E0324 w

def stepRelease (w : World) : Trace :=
  match w.focus with
  | .s0 =>
      if w.kr0 == 0 then .err .stuck w
      else if (w.e0.readers - 1) == 0 && w.e0.phase == .DeferredFree then .ok (finish0 w)
      else .ok (dec0 w)
  | .s1 =>
      if w.kr1 == 0 then .err .stuck w
      else if (w.e1.readers - 1) == 0 && w.e1.phase == .DeferredFree then .ok (finish1 w)
      else .ok (dec1 w)

/-- 物理槽写入：不看表层授权，直接按槽位与诞生代际 `domMatch` 检查物理有效域；失配即产生 `.fault .staleAccess`。 -/
def physWrite (w : World) (p : Fat) (v : Nat) : Trace :=
  match p.slot with
  | none => .fault .staleAccess w
  | some .s0 =>
      if domMatch w.e0 p then .ok (write0 w v) else .fault .staleAccess w
  | some .s1 =>
      if domMatch w.e1 p then .ok (write1 w v) else .fault .staleAccess w

def stepWrite (w : World) (p : Fat) (pProven : Bool) (pKr : Option (SlotId × Nat)) (v : Nat) : Trace :=
  if p.mutable == false then
    .err .E0324 w
  else
    match p.slot with
    | none => .err .invalid w
    | some sid =>
        if ptrAccessAuth w sid p pProven pKr then physWrite w p v else .err .invalid w

def physRead (w : World) (p : Fat) : Trace :=
  match p.slot with
  | none => .fault .staleAccess w
  | some .s0 =>
      if domMatch w.e0 p then
        match w.e0.cells with
        | none => .fault .staleAccess w
        | some n => .ok (touch w n)
      else
        .fault .staleAccess w
  | some .s1 =>
      if domMatch w.e1 p then
        match w.e1.cells with
        | none => .fault .staleAccess w
        | some n => .ok (touch w n)
      else
        .fault .staleAccess w

def stepRead (w : World) : Trace :=
  match w.ptr.slot with
  | none => .err .invalid w
  | some sid =>
      if ptrAccessAuth w sid w.ptr w.proven w.ptrKr then physRead w w.ptr else .err .invalid w

def stepTake (w : World) : Trace :=
  if w.ptr.kind == .trivial && w.ptr.slot.isSome then
    .err .E0325 w
  else
    match w.ptr.slot with
    | none => .err .stuck w
    | some .s0 =>
        if w.e0.phase == .Active && w.ptr.gen == w.e0.gen then
          if u32Max ≤ w.e0.readers then .err .overflow w else .ok (setView (grant0 w) .s0)
        else
          .err .invalid w
    | some .s1 =>
        if w.e1.phase == .Active && w.ptr.gen == w.e1.gen then
          if u32Max ≤ w.e1.readers then .err .overflow w else .ok (setView (grant1 w) .s1)
        else
          .err .invalid w

def stepReadView (w : World) : Trace :=
  match w.viewOn with
  | none => .err .stuck w
  | some .s0 =>
      match readViewPhys w.e0.cells with
      | .ok n => .ok (touch w n)
      | .error f => .fault f w
  | some .s1 =>
      match readViewPhys w.e1.cells with
      | .ok n => .ok (touch w n)
      | .error f => .fault f w

def stepDyn (w : World) : Trace :=
  match w.focus with
  | .s0 => if w.host0.alive then .ok (killHost0 w) else .err .stuck w
  | .s1 => if w.host1.alive then .ok (killHost1 w) else .err .stuck w

def stepLex (w : World) : Trace :=
  if lexBlocked w then .err .E0202 w else stepDyn w

def stepRebind (w : World) (site : Nat) : Trace :=
  if lexBlocked w then
    .err .E0202 w
  else
    match w.focus with
    | .s0 =>
        if w.host0.alive then .ok (mintFreed (killHost0 w) w.host0.branded site)
        else .err .stuck w
    | .s1 =>
        if w.host1.alive then .ok (mintFreed (killHost1 w) w.host1.branded site)
        else .err .stuck w

def stepOverwrite (w : World) : Trace :=
  match w.focus with
  | .s0 => if w.host0.branded && w.host0.alive then .err .E0333 w else stepLex w
  | .s1 => if w.host1.branded && w.host1.alive then .err .E0333 w else stepLex w

def stepJoin (w : World) (b1 b2 : Option Brand) : Trace :=
  if (b1 == b2) && (b1 == w.ptr.brand) then .ok w else .ok (clearPtrBrand w)

def stepLoop (w : World) : Trace :=
  .ok (clearPtrBrand w)

def stepMut (w : World) : Trace :=
  match w.focus with
  | .s0 =>
      if w.host0.alive == false then .err .stuck w
      else if w.host0.branded then .err .E0105 w
      else .ok (outside0 w)
  | .s1 =>
      if w.host1.alive == false then .err .stuck w
      else if w.host1.branded then .err .E0105 w
      else .ok (outside1 w)

def stepAdd (w : World) : Trace :=
  match w.focus with
  | .s0 => if w.host0.branded && w.host0.fields != 0 then .err .E0332 w else .err .stuck w
  | .s1 => if w.host1.branded && w.host1.fields != 0 then .err .E0332 w else .err .stuck w

def stepPartial (w : World) : Trace :=
  match w.focus with
  | .s0 => if w.host0.branded && w.host0.alive then .err .E0334 w else .err .stuck w
  | .s1 => if w.host1.branded && w.host1.alive then .err .E0334 w else .err .stuck w

def stepEnter (w : World) (site : Nat) : Trace :=
  match w.focus with
  | .s0 => if w.host0.alive then .ok (enter0 w site) else .err .stuck w
  | .s1 => if w.host1.alive then .ok (enter1 w site) else .err .stuck w

def stepRetag (w : World) : Trace :=
  if w.paramActive == false then
    .err .stuck w
  else if w.ptr.slot == none then
    .err .invalid w
  else if carriesArg w || pointsAtArg w then
    .ok (retagTo w w.paramHost.brand)
  else
    .err .brandMismatch w

def stepAssign (w : World) : Trace :=
  if w.paramActive && w.ptr.brand.isSome && w.ptr.brand != some w.paramHost.brand then
    .err .E0321 w
  else if (focusHost w).branded && w.ptr.brand.isSome && w.ptr.brand != some (focusHost w).brand then
    .err .E0321 w
  else
    .ok w

def stepNarrow (w : World) : Trace :=
  match w.focus with
  | .s0 =>
      if w.host0.branded == false then
        .err .E0330 w
      else
        match w.ptr.slot with
        | none => .err .invalid w
        | some .s1 => .err .brandMismatch w
        | some .s0 =>
            if narrowGate w.e0 w.ptr.gen w.host0.alive then .ok (stamp0 w) else .err .invalid w
  | .s1 =>
      if w.host1.branded == false then
        .err .E0330 w
      else
        match w.ptr.slot with
        | none => .err .invalid w
        | some .s0 => .err .brandMismatch w
        | some .s1 =>
            if narrowGate w.e1 w.ptr.gen w.host1.alive then .ok (stamp1 w) else .err .invalid w

def stepImplicit (w : World) : Trace :=
  if focusBrandHit w then .ok (proveOnly w) else .err .E0330 w

def stepSat (w : World) : Trace :=
  match w.focus with
  | .s0 => if w.host0.alive && w.e0.phase == .Active then .ok (saturate0 w) else .err .stuck w
  | .s1 => if w.host1.alive && w.e1.phase == .Active then .ok (saturate1 w) else .err .stuck w

def physClearOpt (w : World) (p : Fat) : Trace :=
  match p.slot with
  | none => .fault .staleAccess w
  | some .s0 =>
      if domMatch w.e0 p then .ok (clearOpt0 w) else .fault .staleAccess w
  | some .s1 =>
      if domMatch w.e1 p then .ok (clearOpt1 w) else .fault .staleAccess w

def stepAliasClear (w : World) : Trace :=
  if w.aliasPtr.mutable == false then
    .err .E0324 w
  else
    match w.aliasPtr.slot with
    | none => .err .invalid w
    | some sid =>
        if ptrAccessAuth w sid w.aliasPtr w.aliasProven w.aliasKr then
          physClearOpt w w.aliasPtr
        else
          .err .invalid w

def physFlipSum (w : World) (p : Fat) : Trace :=
  match p.slot with
  | none => .fault .staleAccess w
  | some .s0 =>
      if domMatch w.e0 p then .ok (flip0 w) else .fault .staleAccess w
  | some .s1 =>
      if domMatch w.e1 p then .ok (flip1 w) else .fault .staleAccess w

def stepAliasFlip (w : World) : Trace :=
  if w.aliasPtr.mutable == false then
    .err .E0324 w
  else
    match w.aliasPtr.slot with
    | none => .err .invalid w
    | some sid =>
        if ptrAccessAuth w sid w.aliasPtr w.aliasProven w.aliasKr then
          physFlipSum w w.aliasPtr
        else
          .err .invalid w

def physCopyOpt (w : World) (p : Fat) : Trace :=
  match p.slot with
  | none => .fault .staleAccess w
  | some .s0 =>
      if domMatch w.e0 p then .ok (copyOpt0 w) else .fault .staleAccess w
  | some .s1 =>
      if domMatch w.e1 p then .ok (copyOpt1 w) else .fault .staleAccess w

def stepCopyOpt (w : World) : Trace :=
  match w.ptr.slot with
  | none => .err .invalid w
  | some sid =>
      if ptrAccessAuth w sid w.ptr w.proven w.ptrKr then
        physCopyOpt w w.ptr
      else
        .err .invalid w

def physMatchCopy (w : World) (p : Fat) : Trace :=
  match p.slot with
  | none => .fault .staleAccess w
  | some .s0 =>
      if domMatch w.e0 p then .ok (matchCopy0 w) else .fault .staleAccess w
  | some .s1 =>
      if domMatch w.e1 p then .ok (matchCopy1 w) else .fault .staleAccess w

def stepMatchCopy (w : World) : Trace :=
  match w.ptr.slot with
  | none => .err .invalid w
  | some sid =>
      if ptrAccessAuth w sid w.ptr w.proven w.ptrKr then
        physMatchCopy w w.ptr
      else
        .err .invalid w

/-- 绕过表层“先按值复制”规则的裸原位窄化：记录槽位与窄化时观测到的 `optField`。 -/
def stepRawNarrowOpt (w : World) : Trace :=
  match w.ptr.slot with
  | none => .err .invalid w
  | some sid =>
      if ptrAccessAuth w sid w.ptr w.proven w.ptrKr then
        if domMatch (entryAt w sid) w.ptr then
          .ok { w with inPlaceOpt := some (sid, (entryAt w sid).optField) }
        else
          .fault .staleAccess w
      else
        .err .invalid w

/-- 裸原位读窄化后的可选字段：真实调用 `readOptInPlace`，期间若被别名清空则产生 `.fault .typeConfusion`。 -/
def stepRawReadOptInPlace (w : World) : Trace :=
  match w.inPlaceOpt with
  | none => .err .stuck w
  | some (sid, marked) =>
      match readOptInPlace marked (entryAt w sid).optField with
      | .ok n => .ok (touch w n)
      | .error f => .fault f w

/-- 绕过表层“先按值复制”规则的裸原位和类型变体借用：记录槽位与匹配时观测到的 `sumField`。 -/
def stepRawBorrowSum (w : World) : Trace :=
  match w.ptr.slot with
  | none => .err .invalid w
  | some sid =>
      if ptrAccessAuth w sid w.ptr w.proven w.ptrKr then
        if domMatch (entryAt w sid) w.ptr then
          .ok { w with inPlaceSum := some (sid, (entryAt w sid).sumField) }
        else
          .fault .staleAccess w
      else
        .err .invalid w

/-- 裸原位读和类型变体：真实调用 `readSumInPlace`，期间若被别名改写变体则产生 `.fault .typeConfusion`。 -/
def stepRawReadSumInPlace (w : World) : Trace :=
  match w.inPlaceSum with
  | none => .err .stuck w
  | some (sid, borrowed) =>
      match readSumInPlace borrowed (entryAt w sid).sumField with
      | .ok n => .ok (touch w n)
      | .error f => .fault f w

def stepInPlace (w : World) : Trace :=
  if w.ptr.slot.isSome then .err .E0329 w else .err .stuck w

def stepEscapeView (w : World) : Trace :=
  if w.ptr.slot.isSome then .err .E0328 w else .err .stuck w

def stepEscapePtr (w : World) : Trace :=
  if w.ptr.slot.isSome then .err .E0322 w else .err .stuck w

def stepMutSelf (w : World) : Trace :=
  if w.ptr.slot.isSome then .err .E0325 w else .err .stuck w

def tagDepth (t : Trace) (d : Nat) : Trace :=
  match t with
  | .ok w => .ok (withDepth w d)
  | .err e w => .err e (withDepth w d)
  | .fault f w => .fault f (withDepth w d)

def step (op : Op) (w : World) : Trace :=
  match op with
  | .mint b s => stepMint w b s
  | .alloc r p m v => stepAlloc w r p m v
  | .copyAlias => .ok (copyAlias w)
  | .get => stepGet w
  | .getOpt => stepGetOpt w
  | .getMut => stepGetMut w
  | .releaseKr => stepRelease w
  | .derefChecked => derefChecked w
  | .derefUnchecked => derefUnchecked w
  | .write v => stepWrite w w.ptr w.proven w.ptrKr v
  | .writeAlias v => stepWrite w w.aliasPtr w.aliasProven w.aliasKr v
  | .readCopy => stepRead w
  | .takeView => stepTake w
  | .readView => stepReadView w
  | .mutSelf => stepMutSelf w
  | .escapeView => stepEscapeView w
  | .escapePtr => stepEscapePtr w
  | .safeEscape => stepEscapePtr w
  | .lexDrop => stepLex w
  | .dynDrop => stepDyn w
  | .rebind s => stepRebind w s
  | .overwriteField d => tagDepth (stepOverwrite w) d
  | .joinBrand b1 b2 => stepJoin w b1 b2
  | .loopBrand => stepLoop w
  | .mutPass => stepMut w
  | .addBrandField => stepAdd w
  | .partialDestruct => stepPartial w
  | .enterCall s => stepEnter w s
  | .retagParam => stepRetag w
  | .assignAcross => stepAssign w
  | .widen => .ok (clearPtrBrand w)
  | .readViaGc => .ok (clearPtrBrand w)
  | .narrowTo => stepNarrow w
  | .implicitNarrow => stepImplicit w
  | .loadOther => .ok (loadOther w)
  | .saturate => stepSat w
  | .copyOpt => stepCopyOpt w
  | .readLocalOpt => .ok (readLocalOpt w)
  | .matchCopy => stepMatchCopy w
  | .readLocalSum => .ok (readLocalSum w)
  | .aliasClearOpt => stepAliasClear w
  | .aliasFlipSum => stepAliasFlip w
  | .inPlaceOpt => stepInPlace w
  | .rawWriteAlias v => physWrite w w.aliasPtr v
  | .rawNarrowOpt => stepRawNarrowOpt w
  | .rawReadOptInPlace => stepRawReadOptInPlace w
  | .rawBorrowSum => stepRawBorrowSum w
  | .rawReadSumInPlace => stepRawReadSumInPlace w

theorem focus_hit_elide (w : World) (h : focusBrandHit w = true) : brandElide w = true := by
  cases hbr : w.ptr.brand with
  | none =>
      unfold focusBrandHit at h
      rw [hbr] at h
      cases hf : w.focus with
      | s0 =>
          rw [hf] at h
          cases h
      | s1 =>
          rw [hf] at h
          cases h
  | some b =>
      cases hf : w.focus with
      | s0 =>
          unfold focusBrandHit at h
          rw [hbr, hf] at h
          change (brandHit w.host0 b = true) at h
          unfold brandElide ptrBrandElide
          rw [hbr]
          change (brandHit w.host0 b || brandHit w.host1 b ||
            (w.paramActive && brandHit w.paramHost b)) = true
          rw [h]
          simp only [Bool.true_or]
      | s1 =>
          unfold focusBrandHit at h
          rw [hbr, hf] at h
          change (brandHit w.host1 b = true) at h
          unfold brandElide ptrBrandElide
          rw [hbr]
          change (brandHit w.host0 b || brandHit w.host1 b ||
            (w.paramActive && brandHit w.paramHost b)) = true
          rw [h]
          simp only [Bool.or_true, Bool.true_or]

theorem mintFreed_inv (w : World) (hw : WInv w) (b : Bool) (s : Nat) : WInv (mintFreed w b s) := by
  unfold mintFreed
  cases h0 : (w.e0.phase == .Freed) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact doMint0_inv w hw (phaseOfBeq h0) b s
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases h1 : (w.e1.phase == .Freed) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact doMint1_inv w hw (phaseOfBeq h1) b s
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepMint_inv (w : World) (b : Bool) (s : Nat) (hw : WInv w) : traceInv (stepMint w b s) := by
  unfold stepMint
  cases h0 : (w.e0.phase == .Freed) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact doMint0_inv w hw (phaseOfBeq h0) b s
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases h1 : (w.e1.phase == .Freed) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact doMint1_inv w hw (phaseOfBeq h1) b s
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepAlloc_inv (w : World) (regime : SpecRegime) (p : Payload) (mutable : Bool)
    (value : Nat) (hw : WInv w) : traceInv (stepAlloc w regime p mutable value) := by
  unfold stepAlloc
  cases w.focus with
  | s0 =>
      cases hg : (w.host0.alive && w.e0.phase == .Active) with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          cases herr : checkPayload regime mutable p with
          | some _ => exact hw
          | none =>
              have parts := and2 hg
              exact alloc0_inv w hw mutable value (kindOf p) parts.1 (phaseOfBeq parts.2)
  | s1 =>
      cases hg : (w.host1.alive && w.e1.phase == .Active) with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          cases herr : checkPayload regime mutable p with
          | some _ => exact hw
          | none =>
              have parts := and2 hg
              exact alloc1_inv w hw mutable value (kindOf p) parts.1 (phaseOfBeq parts.2)

theorem stepGet_inv (w : World) (hw : WInv w) : traceInv (stepGet w) := by
  unfold stepGet
  cases hs : w.ptr.slot with
  | none => exact hw
  | some sid =>
      cases sid with
      | s0 =>
          cases hl : (w.e0.phase == .Active && w.ptr.gen == w.e0.gen) with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have parts := and2 hl
              by_cases hle : u32Max ≤ w.e0.readers
              · rw [ite_eq_left hle]
                exact hw
              · rw [ite_eq_right hle]
                exact grant0_inv w hw (phaseOfBeq parts.1) hs (Nat.eq_of_beq_eq_true parts.2)
      | s1 =>
          cases hl : (w.e1.phase == .Active && w.ptr.gen == w.e1.gen) with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have parts := and2 hl
              by_cases hle : u32Max ≤ w.e1.readers
              · rw [ite_eq_left hle]
                exact hw
              · rw [ite_eq_right hle]
                exact grant1_inv w hw (phaseOfBeq parts.1) hs (Nat.eq_of_beq_eq_true parts.2)

theorem stepGetOpt_inv (w : World) (hw : WInv w) : traceInv (stepGetOpt w) := by
  unfold stepGetOpt
  cases hs : w.ptr.slot with
  | none => exact hw
  | some sid =>
      cases sid with
      | s0 =>
          cases hl : (w.e0.phase == .Active && w.ptr.gen == w.e0.gen) with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have parts := and2 hl
              by_cases hle : u32Max ≤ w.e0.readers
              · rw [ite_eq_left hle]
                exact hw
              · rw [ite_eq_right hle]
                exact grant0_inv w hw (phaseOfBeq parts.1) hs (Nat.eq_of_beq_eq_true parts.2)
      | s1 =>
          cases hl : (w.e1.phase == .Active && w.ptr.gen == w.e1.gen) with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have parts := and2 hl
              by_cases hle : u32Max ≤ w.e1.readers
              · rw [ite_eq_left hle]
                exact hw
              · rw [ite_eq_right hle]
                exact grant1_inv w hw (phaseOfBeq parts.1) hs (Nat.eq_of_beq_eq_true parts.2)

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
  cases w.focus with
  | s0 =>
      cases hk : (w.kr0 == 0) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          have hr : w.e0.readers ≠ 0 := by
            have hne : w.kr0 ≠ 0 := Nat.ne_of_beq_eq_false hk
            rw [hw.sync0] at hne
            exact hne
          cases hfin : ((w.e0.readers - 1) == 0 && w.e0.phase == .DeferredFree) with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have parts := and2 hfin
              exact finish0_inv w hw (phaseOfBeq parts.2)
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              have hstay : w.e0.phase = .DeferredFree → w.e0.readers ≠ 1 := by
                intro hp heq
                have hb : (w.e0.phase == .DeferredFree) = true := by rw [hp]; rfl
                have hz : ((w.e0.readers - 1) == 0) = true := by rw [heq]; rfl
                have hand : ((w.e0.readers - 1) == 0 && w.e0.phase == .DeferredFree) = true := by
                  rw [hz, hb]
                  rfl
                rw [hand] at hfin
                cases hfin
              exact dec0_inv w hw hr hstay
  | s1 =>
      cases hk : (w.kr1 == 0) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          have hr : w.e1.readers ≠ 0 := by
            have hne : w.kr1 ≠ 0 := Nat.ne_of_beq_eq_false hk
            rw [hw.sync1] at hne
            exact hne
          cases hfin : ((w.e1.readers - 1) == 0 && w.e1.phase == .DeferredFree) with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have parts := and2 hfin
              exact finish1_inv w hw (phaseOfBeq parts.2)
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              have hstay : w.e1.phase = .DeferredFree → w.e1.readers ≠ 1 := by
                intro hp heq
                have hb : (w.e1.phase == .DeferredFree) = true := by rw [hp]; rfl
                have hz : ((w.e1.readers - 1) == 0) = true := by rw [heq]; rfl
                have hand : ((w.e1.readers - 1) == 0 && w.e1.phase == .DeferredFree) = true := by
                  rw [hz, hb]
                  rfl
                rw [hand] at hfin
                cases hfin
              exact dec1_inv w hw hr hstay

theorem stepWrite_inv (w : World) (p : Fat) (pProven : Bool) (pKr : Option (SlotId × Nat))
    (v : Nat) (hw : WInv w) (hpOk : PtrOk w p) (hProv : pProven = true → LivePtr w p)
    (hKr : KrBindOk w pKr) :
    traceInv (stepWrite w p pProven pKr v) := by
  unfold stepWrite
  cases hm : (p.mutable == false) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hslot : p.slot with
      | none => exact hw
      | some sid =>
          dsimp only
          cases hauth : ptrAccessAuth w sid p pProven pKr with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have hdom := ptrAccessAuth_implies_domMatch w hw sid p pProven pKr hslot hpOk hProv hKr hauth
              unfold physWrite
              rw [hslot]
              cases sid with
              | s0 =>
                  rw [entryAt_s0] at hdom
                  rw [ite_eq_left hdom]
                  exact write0_inv w hw v (domMatch_phase hdom)
              | s1 =>
                  rw [entryAt_s1] at hdom
                  rw [ite_eq_left hdom]
                  exact write1_inv w hw v (domMatch_phase hdom)

theorem stepRead_inv (w : World) (hw : WInv w) : traceInv (stepRead w) := by
  unfold stepRead
  cases hslot : w.ptr.slot with
  | none => exact hw
  | some sid =>
      dsimp only
      cases hauth : ptrAccessAuth w sid w.ptr w.proven w.ptrKr with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          have hdom := ptrAccessAuth_implies_domMatch w hw sid w.ptr w.proven w.ptrKr
            hslot hw.ptr hw.proven hw.ptrKr hauth
          unfold physRead
          rw [hslot]
          cases sid with
          | s0 =>
              rw [entryAt_s0] at hdom
              rw [ite_eq_left hdom]
              cases hc : w.e0.cells with
              | none => exact absurd hc (domMatch_cells hdom)
              | some n => exact touch_inv w hw n
          | s1 =>
              rw [entryAt_s1] at hdom
              rw [ite_eq_left hdom]
              cases hc : w.e1.cells with
              | none => exact absurd hc (domMatch_cells hdom)
              | some n => exact touch_inv w hw n

theorem stepTake_inv (w : World) (hw : WInv w) : traceInv (stepTake w) := by
  unfold stepTake
  cases htr : (w.ptr.kind == .trivial && w.ptr.slot.isSome) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hs : w.ptr.slot with
      | none => exact hw
      | some sid =>
          cases sid with
          | s0 =>
              cases hl : (w.e0.phase == .Active && w.ptr.gen == w.e0.gen) with
              | false =>
                  rw [ite_eq_right Bool.false_ne_true]
                  exact hw
              | true =>
                  rw [ite_eq_left (Eq.refl true)]
                  have parts := and2 hl
                  by_cases hle : u32Max ≤ w.e0.readers
                  · rw [ite_eq_left hle]
                    exact hw
                  · rw [ite_eq_right hle]
                    have hg := grant0_inv w hw (phaseOfBeq parts.1) hs (Nat.eq_of_beq_eq_true parts.2)
                    have hr : (grant0 w).e0.readers > 0 := by
                      simp only [grant0]
                      omega
                    exact setView_inv (grant0 w) hg .s0 hr
          | s1 =>
              cases hl : (w.e1.phase == .Active && w.ptr.gen == w.e1.gen) with
              | false =>
                  rw [ite_eq_right Bool.false_ne_true]
                  exact hw
              | true =>
                  rw [ite_eq_left (Eq.refl true)]
                  have parts := and2 hl
                  by_cases hle : u32Max ≤ w.e1.readers
                  · rw [ite_eq_left hle]
                    exact hw
                  · rw [ite_eq_right hle]
                    have hg := grant1_inv w hw (phaseOfBeq parts.1) hs (Nat.eq_of_beq_eq_true parts.2)
                    have hr : (grant1 w).e1.readers > 0 := by
                      simp only [grant1]
                      omega
                    exact setView_inv (grant1 w) hg .s1 hr

theorem stepReadView_inv (w : World) (hw : WInv w) : traceInv (stepReadView w) := by
  cases hv : w.viewOn with
  | none =>
      simp only [stepReadView, hv]
      exact hw
  | some sid =>
      cases sid with
      | s0 =>
          have hr : w.e0.readers > 0 := by
            have v := hw.view
            simp only [ViewOk, hv, entryAt_s0] at v
            exact v
          have hc := cells_if_readers w.e0 hw.e0 hr
          cases hcell : w.e0.cells with
          | none => exact absurd hcell hc
          | some n =>
              simp only [stepReadView, hv, hcell, readViewPhys]
              exact touch_inv w hw n
      | s1 =>
          have hr : w.e1.readers > 0 := by
            have v := hw.view
            simp only [ViewOk, hv, entryAt_s1] at v
            exact v
          have hc := cells_if_readers w.e1 hw.e1 hr
          cases hcell : w.e1.cells with
          | none => exact absurd hcell hc
          | some n =>
              simp only [stepReadView, hv, hcell, readViewPhys]
              exact touch_inv w hw n

theorem stepDyn_inv (w : World) (hw : WInv w) : traceInv (stepDyn w) := by
  unfold stepDyn
  cases w.focus with
  | s0 =>
      cases ha : w.host0.alive with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact killHost0_inv w hw ha
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
  | s1 =>
      cases ha : w.host1.alive with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact killHost1_inv w hw ha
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
      exact stepDyn_inv w hw

theorem stepRebind_inv (w : World) (site : Nat) (hw : WInv w) : traceInv (stepRebind w site) := by
  unfold stepRebind
  cases hb : lexBlocked w with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases w.focus with
      | s0 =>
          cases ha : w.host0.alive with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              exact mintFreed_inv (killHost0 w) (killHost0_inv w hw ha) w.host0.branded site
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
      | s1 =>
          cases ha : w.host1.alive with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              exact mintFreed_inv (killHost1 w) (killHost1_inv w hw ha) w.host1.branded site
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw

theorem stepOverwrite_inv (w : World) (hw : WInv w) : traceInv (stepOverwrite w) := by
  unfold stepOverwrite
  cases w.focus with
  | s0 =>
      cases hb : (w.host0.branded && w.host0.alive) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact stepLex_inv w hw
  | s1 =>
      cases hb : (w.host1.branded && w.host1.alive) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact stepLex_inv w hw

theorem stepJoin_inv (w : World) (b1 b2 : Option Brand) (hw : WInv w) :
    traceInv (stepJoin w b1 b2) := by
  unfold stepJoin
  cases h : ((b1 == b2) && (b1 == w.ptr.brand)) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact clearPtr_inv w hw

theorem stepLoop_inv (w : World) (hw : WInv w) : traceInv (stepLoop w) :=
  clearPtr_inv w hw

theorem stepMut_inv (w : World) (hw : WInv w) : traceInv (stepMut w) := by
  unfold stepMut
  cases w.focus with
  | s0 =>
      cases ha : (w.host0.alive == false) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          cases hb : w.host0.branded with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              exact hw
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact outside0_inv w hw
  | s1 =>
      cases ha : (w.host1.alive == false) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          cases hb : w.host1.branded with
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              exact hw
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact outside1_inv w hw

theorem stepAdd_inv (w : World) (hw : WInv w) : traceInv (stepAdd w) := by
  unfold stepAdd
  cases w.focus with
  | s0 =>
      cases hb : (w.host0.branded && w.host0.fields != 0) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
  | s1 =>
      cases hb : (w.host1.branded && w.host1.fields != 0) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepPartial_inv (w : World) (hw : WInv w) : traceInv (stepPartial w) := by
  unfold stepPartial
  cases w.focus with
  | s0 =>
      cases hb : (w.host0.branded && w.host0.alive) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
  | s1 =>
      cases hb : (w.host1.branded && w.host1.alive) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepEnter_inv (w : World) (site : Nat) (hw : WInv w) : traceInv (stepEnter w site) := by
  unfold stepEnter
  cases w.focus with
  | s0 =>
      cases ha : w.host0.alive with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact enter0_inv w hw site ha
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
  | s1 =>
      cases ha : w.host1.alive with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact enter1_inv w hw site ha
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepRetag_inv (w : World) (hw : WInv w) : traceInv (stepRetag w) := by
  unfold stepRetag
  cases hactb : (w.paramActive == false) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      have hact : w.paramActive = true := by
        cases h : w.paramActive with
        | true => rfl
        | false => rw [h] at hactb; cases hactb
      cases hnull : (w.ptr.slot == none) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          cases hok : (carriesArg w || pointsAtArg w) with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have hor := bool_or_split hok
              cases hor with
              | inl hc =>
                  unfold carriesArg at hc
                  cases hbr : w.ptr.brand with
                  | none =>
                      simp only [hbr] at hc
                      cases hc
                  | some b =>
                      simp only [hbr] at hc
                      have hh := hit_alive w.paramHost b hc
                      have hbP : w.ptr.brand = some w.paramHost.brand := by rw [hbr, hh.2.2]
                      obtain ⟨_, hsid, hps, hpg⟩ := hw.ptr.2.2 hact hbP
                      have hs : w.ptr.slot = w.paramHost.slot := by rw [hps, hsid]
                      exact retag_inv w hw w.paramHost.brand hact rfl hs hpg
              | inr hp =>
                  unfold pointsAtArg at hp
                  cases hslot : w.paramHost.slot with
                  | none =>
                      simp only [hslot] at hp
                      cases hp
                  | some sid =>
                      simp only [hslot] at hp
                      have parts := and5 hp
                      have hps : w.ptr.slot = some sid := optSlot_eq parts.1
                      have hs : w.ptr.slot = w.paramHost.slot := by rw [hps, hslot]
                      have hg : w.ptr.gen = w.paramHost.boundGen := Nat.eq_of_beq_eq_true parts.2.2.2.2
                      exact retag_inv w hw w.paramHost.brand hact rfl hs hg

theorem stepAssign_inv (w : World) (hw : WInv w) : traceInv (stepAssign w) := by
  unfold stepAssign
  cases h1 : (w.paramActive && w.ptr.brand.isSome && w.ptr.brand != some w.paramHost.brand) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases h2 : ((focusHost w).branded && w.ptr.brand.isSome &&
          w.ptr.brand != some (focusHost w).brand) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw

theorem stepNarrow_inv (w : World) (hw : WInv w) : traceInv (stepNarrow w) := by
  unfold stepNarrow
  cases w.focus with
  | s0 =>
      cases hb : (w.host0.branded == false) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          have hbr : w.host0.branded = true := by
            cases h : w.host0.branded with
            | true => rfl
            | false => rw [h] at hb; cases hb
          cases hs : w.ptr.slot with
          | none => exact hw
          | some sid =>
              cases sid with
              | s1 => exact hw
              | s0 =>
                  cases hg : narrowGate w.e0 w.ptr.gen w.host0.alive with
                  | false =>
                      rw [ite_eq_right Bool.false_ne_true]
                      exact hw
                  | true =>
                      rw [ite_eq_left (Eq.refl true)]
                      have hgate : (w.e0.phase == .Active && w.ptr.gen == w.e0.gen &&
                          w.e0.cells.isSome && w.host0.alive) = true := by
                        simp only [narrowGate] at hg
                        exact hg
                      have parts := and4 hgate
                      exact stamp0_inv w hw hs (phaseOfBeq parts.1)
                        (Nat.eq_of_beq_eq_true parts.2.1) (cells_ne_of_isSome parts.2.2.1)
                        parts.2.2.2 hbr
  | s1 =>
      cases hb : (w.host1.branded == false) with
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact hw
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          have hbr : w.host1.branded = true := by
            cases h : w.host1.branded with
            | true => rfl
            | false => rw [h] at hb; cases hb
          cases hs : w.ptr.slot with
          | none => exact hw
          | some sid =>
              cases sid with
              | s0 => exact hw
              | s1 =>
                  cases hg : narrowGate w.e1 w.ptr.gen w.host1.alive with
                  | false =>
                      rw [ite_eq_right Bool.false_ne_true]
                      exact hw
                  | true =>
                      rw [ite_eq_left (Eq.refl true)]
                      have hgate : (w.e1.phase == .Active && w.ptr.gen == w.e1.gen &&
                          w.e1.cells.isSome && w.host1.alive) = true := by
                        simp only [narrowGate] at hg
                        exact hg
                      have parts := and4 hgate
                      exact stamp1_inv w hw hs (phaseOfBeq parts.1)
                        (Nat.eq_of_beq_eq_true parts.2.1) (cells_ne_of_isSome parts.2.2.1)
                        parts.2.2.2 hbr

theorem stepImplicit_inv (w : World) (hw : WInv w) : traceInv (stepImplicit w) := by
  unfold stepImplicit
  cases hb : focusBrandHit w with
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact proveOnly_inv w hw
        (static_brand_implies_slot_live w hw (focus_hit_elide w hb))

theorem stepSat_inv (w : World) (hw : WInv w) : traceInv (stepSat w) := by
  unfold stepSat
  cases w.focus with
  | s0 =>
      cases hg : (w.host0.alive && w.e0.phase == .Active) with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact saturate0_inv w hw (phaseOfBeq (and2 hg).2)
  | s1 =>
      cases hg : (w.host1.alive && w.e1.phase == .Active) with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          exact saturate1_inv w hw (phaseOfBeq (and2 hg).2)

theorem stepAliasClear_inv (w : World) (hw : WInv w) : traceInv (stepAliasClear w) := by
  unfold stepAliasClear
  cases hm : (w.aliasPtr.mutable == false) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hslot : w.aliasPtr.slot with
      | none => exact hw
      | some sid =>
          dsimp only
          cases hauth : ptrAccessAuth w sid w.aliasPtr w.aliasProven w.aliasKr with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have hdom := ptrAccessAuth_implies_domMatch w hw sid w.aliasPtr w.aliasProven w.aliasKr
                hslot hw.ali hw.aliP hw.aliasKr hauth
              unfold physClearOpt
              rw [hslot]
              cases sid with
              | s0 =>
                  rw [entryAt_s0] at hdom
                  rw [ite_eq_left hdom]
                  exact clearOpt0_inv w hw
              | s1 =>
                  rw [entryAt_s1] at hdom
                  rw [ite_eq_left hdom]
                  exact clearOpt1_inv w hw

theorem stepAliasFlip_inv (w : World) (hw : WInv w) : traceInv (stepAliasFlip w) := by
  unfold stepAliasFlip
  cases hm : (w.aliasPtr.mutable == false) with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      cases hslot : w.aliasPtr.slot with
      | none => exact hw
      | some sid =>
          dsimp only
          cases hauth : ptrAccessAuth w sid w.aliasPtr w.aliasProven w.aliasKr with
          | false =>
              rw [ite_eq_right Bool.false_ne_true]
              exact hw
          | true =>
              rw [ite_eq_left (Eq.refl true)]
              have hdom := ptrAccessAuth_implies_domMatch w hw sid w.aliasPtr w.aliasProven w.aliasKr
                hslot hw.ali hw.aliP hw.aliasKr hauth
              unfold physFlipSum
              rw [hslot]
              cases sid with
              | s0 =>
                  rw [entryAt_s0] at hdom
                  rw [ite_eq_left hdom]
                  exact flip0_inv w hw
              | s1 =>
                  rw [entryAt_s1] at hdom
                  rw [ite_eq_left hdom]
                  exact flip1_inv w hw

theorem stepCopyOpt_inv (w : World) (hw : WInv w) : traceInv (stepCopyOpt w) := by
  unfold stepCopyOpt
  cases hslot : w.ptr.slot with
  | none => exact hw
  | some sid =>
      dsimp only
      cases hauth : ptrAccessAuth w sid w.ptr w.proven w.ptrKr with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          have hdom := ptrAccessAuth_implies_domMatch w hw sid w.ptr w.proven w.ptrKr
            hslot hw.ptr hw.proven hw.ptrKr hauth
          unfold physCopyOpt
          rw [hslot]
          cases sid with
          | s0 =>
              rw [entryAt_s0] at hdom
              rw [ite_eq_left hdom]
              exact copyOpt0_inv w hw
          | s1 =>
              rw [entryAt_s1] at hdom
              rw [ite_eq_left hdom]
              exact copyOpt1_inv w hw

theorem stepMatchCopy_inv (w : World) (hw : WInv w) : traceInv (stepMatchCopy w) := by
  unfold stepMatchCopy
  cases hslot : w.ptr.slot with
  | none => exact hw
  | some sid =>
      dsimp only
      cases hauth : ptrAccessAuth w sid w.ptr w.proven w.ptrKr with
      | false =>
          rw [ite_eq_right Bool.false_ne_true]
          exact hw
      | true =>
          rw [ite_eq_left (Eq.refl true)]
          have hdom := ptrAccessAuth_implies_domMatch w hw sid w.ptr w.proven w.ptrKr
            hslot hw.ptr hw.proven hw.ptrKr hauth
          unfold physMatchCopy
          rw [hslot]
          cases sid with
          | s0 =>
              rw [entryAt_s0] at hdom
              rw [ite_eq_left hdom]
              exact matchCopy0_inv w hw
          | s1 =>
              rw [entryAt_s1] at hdom
              rw [ite_eq_left hdom]
              exact matchCopy1_inv w hw

theorem stepInPlace_inv (w : World) (hw : WInv w) : traceInv (stepInPlace w) := by
  unfold stepInPlace
  cases h : w.ptr.slot.isSome with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepEscapeView_inv (w : World) (hw : WInv w) : traceInv (stepEscapeView w) := by
  unfold stepEscapeView
  cases h : w.ptr.slot.isSome with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepEscapePtr_inv (w : World) (hw : WInv w) : traceInv (stepEscapePtr w) := by
  unfold stepEscapePtr
  cases h : w.ptr.slot.isSome with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem stepMutSelf_inv (w : World) (hw : WInv w) : traceInv (stepMutSelf w) := by
  unfold stepMutSelf
  cases h : w.ptr.slot.isSome with
  | true =>
      rw [ite_eq_left (Eq.refl true)]
      exact hw
  | false =>
      rw [ite_eq_right Bool.false_ne_true]
      exact hw

theorem tagDepth_inv (t : Trace) (d : Nat) (h : traceInv t) : traceInv (tagDepth t d) := by
  cases t with
  | ok w => exact depth_inv w h d
  | err _ w => exact depth_inv w h d
  | fault _ _ => exact h

/-- Arena 载荷访问模式：表层允许的直接受检访问或先按值复制快照 vs 原位可选窄化/原位变体借用/未鉴权裸写。 -/
inductive ArenaAccessMode where
  | directOrCopySnapshot
  | inPlaceOptNarrow
  | inPlaceSumBorrow
  | unauthRawWrite
  deriving DecidableEq, BEq, Repr

/-- 表层安全判定：窄化/匹配 Arena 载荷必须先按位复制到局部值，且禁止绕过当前指针代际鉴权的裸写。 -/
def arenaAccessAllowed : ArenaAccessMode → Bool
  | .directOrCopySnapshot => true
  | .inPlaceOptNarrow => false
  | .inPlaceSumBorrow => false
  | .unauthRawWrite => false

def opAccessMode : Op → ArenaAccessMode
  | .rawNarrowOpt => .inPlaceOptNarrow
  | .rawReadOptInPlace => .inPlaceOptNarrow
  | .rawBorrowSum => .inPlaceSumBorrow
  | .rawReadSumInPlace => .inPlaceSumBorrow
  | .rawWriteAlias _ => .unauthRawWrite
  | _ => .directOrCopySnapshot

def wfOp (op : Op) : Bool :=
  arenaAccessAllowed (opAccessMode op)

def wfOps : List Op → Bool
  | [] => true
  | op :: rest => wfOp op && wfOps rest

theorem step_preserves (op : Op) (hwf : wfOp op = true) (w : World) (hw : WInv w) :
    traceInv (step op w) := by
  cases op with
  | mint b s => exact stepMint_inv w b s hw
  | alloc r p m v => exact stepAlloc_inv w r p m v hw
  | copyAlias => exact copyAlias_inv w hw
  | get => exact stepGet_inv w hw
  | getOpt => exact stepGetOpt_inv w hw
  | getMut => exact stepGetMut_inv w hw
  | releaseKr => exact stepRelease_inv w hw
  | derefChecked => exact stepChecked_inv w hw
  | derefUnchecked => exact stepUnchecked_inv w hw
  | write v => exact stepWrite_inv w w.ptr w.proven w.ptrKr v hw hw.ptr hw.proven hw.ptrKr
  | writeAlias v => exact stepWrite_inv w w.aliasPtr w.aliasProven w.aliasKr v hw hw.ali hw.aliP hw.aliasKr
  | readCopy => exact stepRead_inv w hw
  | takeView => exact stepTake_inv w hw
  | readView => exact stepReadView_inv w hw
  | mutSelf => exact stepMutSelf_inv w hw
  | escapeView => exact stepEscapeView_inv w hw
  | escapePtr => exact stepEscapePtr_inv w hw
  | safeEscape => exact stepEscapePtr_inv w hw
  | lexDrop => exact stepLex_inv w hw
  | dynDrop => exact stepDyn_inv w hw
  | rebind s => exact stepRebind_inv w s hw
  | overwriteField d => exact tagDepth_inv (stepOverwrite w) d (stepOverwrite_inv w hw)
  | joinBrand b1 b2 => exact stepJoin_inv w b1 b2 hw
  | loopBrand => exact stepLoop_inv w hw
  | mutPass => exact stepMut_inv w hw
  | addBrandField => exact stepAdd_inv w hw
  | partialDestruct => exact stepPartial_inv w hw
  | enterCall s => exact stepEnter_inv w s hw
  | retagParam => exact stepRetag_inv w hw
  | assignAcross => exact stepAssign_inv w hw
  | widen => exact clearPtr_inv w hw
  | readViaGc => exact clearPtr_inv w hw
  | narrowTo => exact stepNarrow_inv w hw
  | implicitNarrow => exact stepImplicit_inv w hw
  | loadOther => exact loadOther_inv w hw
  | saturate => exact stepSat_inv w hw
  | copyOpt => exact stepCopyOpt_inv w hw
  | readLocalOpt => exact readLocalOpt_inv w hw
  | matchCopy => exact stepMatchCopy_inv w hw
  | readLocalSum => exact readLocalSum_inv w hw
  | aliasClearOpt => exact stepAliasClear_inv w hw
  | aliasFlipSum => exact stepAliasFlip_inv w hw
  | inPlaceOpt => exact stepInPlace_inv w hw
  | rawWriteAlias _ => cases hwf
  | rawNarrowOpt => cases hwf
  | rawReadOptInPlace => cases hwf
  | rawBorrowSum => cases hwf
  | rawReadSumInPlace => cases hwf

def run : List Op → World → Trace
  | [], w => .ok w
  | op :: rest, w =>
      match step op w with
      | .ok w' => run rest w'
      | .err e w' => .err e w'
      | .fault f w' => .fault f w'

theorem run_preserves (ops : List Op) (hwf : wfOps ops = true) (w : World) (hw : WInv w) :
    traceInv (run ops w) := by
  induction ops generalizing w with
  | nil =>
      simp only [run]
      exact hw
  | cons op rest ih =>
      have ⟨hop, hrest⟩ := and2 hwf
      have hstep := step_preserves op hop w hw
      cases hs : step op w with
      | fault _ _ =>
          simp only [run, hs]
          rw [hs] at hstep
          exact hstep
      | err _ w' =>
          simp only [run, hs]
          rw [hs] at hstep
          exact hstep
      | ok w' =>
          simp only [run, hs]
          rw [hs] at hstep
          exact ih hrest w' hstep

def entrySafe (e : Entry) : Prop :=
  (e.readers > 0 → e.cells ≠ none) ∧
  (e.phase = .DeferredFree → e.readers > 0 ∧ e.cells ≠ none ∧ e.dropCount = 0) ∧
  ((e.phase = .Freed ∨ e.phase = .Retired) → e.cells = none ∧ e.readers = 0) ∧
  e.dropCount ≤ 1 ∧
  (e.phase = .Retired → e.gen = u32Max)

def krSafe (w : World) : Prop :=
  entrySafe w.e0 ∧ entrySafe w.e1 ∧ w.kr0 = w.e0.readers ∧ w.kr1 = w.e1.readers

theorem entry_safe (e : Entry) (h : EInv e) : entrySafe e :=
  ⟨fun hr => cells_if_readers e h hr,
   fun hp =>
     let d := h.deferred_cells hp
     ⟨d.2.1, d.1, d.2.2⟩,
   h.quiet, h.no_double, h.retired_gen⟩

theorem kr_at_inv (w : World) (hw : WInv w) : krSafe w :=
  ⟨entry_safe w.e0 hw.e0, entry_safe w.e1 hw.e1, hw.sync0, hw.sync1⟩

theorem brand_check_elision_sound (ops : List Op) (hwf : wfOps ops = true)
    (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => canElideStatic w' = true →
        derefUnchecked w' = derefChecked w' ∧ LivePtr w' w'.ptr
    | .err _ w' => canElideStatic w' = true →
        derefUnchecked w' = derefChecked w' ∧ LivePtr w' w'.ptr
    | .fault _ _ => False := by
  have hrun := run_preserves ops hwf w hw
  cases hr : run ops w with
  | fault _ _ =>
      rw [hr] at hrun
      exact hrun
  | ok w' =>
      rw [hr] at hrun
      intro hc
      exact ⟨deref_eq w' hrun hc, elision_live w' hrun hc⟩
  | err _ w' =>
      rw [hr] at hrun
      intro hc
      exact ⟨deref_eq w' hrun hc, elision_live w' hrun hc⟩

theorem arena_kr_deferred_free_sound (ops : List Op) (hwf : wfOps ops = true)
    (w : World) (hw : WInv w) :
    match run ops w with
    | .ok w' => krSafe w'
    | .err _ w' => krSafe w'
    | .fault _ _ => False := by
  have hrun := run_preserves ops hwf w hw
  cases hr : run ops w with
  | fault _ _ =>
      rw [hr] at hrun
      exact hrun
  | ok w' =>
      rw [hr] at hrun
      exact kr_at_inv w' hrun
  | err _ w' =>
      rw [hr] at hrun
      exact kr_at_inv w' hrun

theorem arena_mut_alias_type_safe (ops : List Op) (hwf : wfOps ops = true)
    (w : World) (hw : WInv w) :
    noFault (run ops w) ∧
      (∀ f w', run ops w ≠ .fault f w') ∧
      match run ops w with
      | .ok w' => noFault (derefUnchecked w') ∧ noFault (stepReadView w')
      | .err _ w' => noFault (derefUnchecked w') ∧ noFault (stepReadView w')
      | .fault _ _ => False := by
  have hrun := run_preserves ops hwf w hw
  refine ⟨trace_no_fault hrun, ?_, ?_⟩
  · intro f w' hbad
    rw [hbad] at hrun
    exact hrun
  · cases hr : run ops w with
    | fault _ _ =>
        rw [hr] at hrun
        exact hrun
    | ok w' =>
        rw [hr] at hrun
        exact ⟨trace_no_fault (stepUnchecked_inv w' hrun), trace_no_fault (stepReadView_inv w' hrun)⟩
    | err _ w' =>
        rw [hr] at hrun
        exact ⟨trace_no_fault (stepUnchecked_inv w' hrun), trace_no_fault (stepReadView_inv w' hrun)⟩

theorem join_unequal_clears_elision (w : World) (b1 b2 : Option Brand) (hne : (b1 == b2) = false) :
    match step (.joinBrand b1 b2) w with
    | .ok w' => w'.proven = false ∧ w'.ptr.brand = none ∧ w'.e0 = w.e0 ∧ w'.e1 = w.e1
    | .err _ _ => False
    | .fault _ _ => False := by
  have hgate : ((b1 == b2) && (b1 == w.ptr.brand)) = false := by
    rw [hne]
    rfl
  simp only [step, stepJoin]
  rw [hgate, ite_eq_right Bool.false_ne_true, clearPtrBrand]
  exact ⟨rfl, rfl, rfl, rfl⟩

theorem loop_back_clears_elision (w : World) :
    match step .loopBrand w with
    | .ok w' => w'.proven = false ∧ w'.ptr.brand = none ∧ w'.aliasProven = false
    | .err _ _ => False
    | .fault _ _ => False := by
  simp only [step, stepLoop, clearPtrBrand]
  exact ⟨trivial, trivial, trivial⟩

/-! ### 配对反例序列与定理（Blocker-1 跨代裸写故障 / 表层拒绝；Blocker-2 原位窄化/借用类型混淆）。 -/

def payI64 : Payload := .obj (.scalar .i64)

def brand1 : Brand := { site := 1, ver := 1 }

def fresh (branded mutable : Bool) (value : Nat) : List Op :=
  [.mint branded 1, .alloc .p07 payI64 mutable value]

def staleAliasPrefix : List Op :=
  [.mint false 1, .alloc .p07 payI64 true 5, .copyAlias, .dynDrop,
   .mint false 2, .mint false 3, .loadOther, .get]

def staleAliasRawWriteSeq : List Op :=
  staleAliasPrefix ++ [.rawWriteAlias 99]

def staleAliasSurfaceWriteSeq : List Op :=
  staleAliasPrefix ++ [.writeAlias 99]

def rawOptTypeConfusionSeq : List Op :=
  fresh true true 7 ++ [.copyAlias, .rawNarrowOpt, .aliasClearOpt, .rawReadOptInPlace]

def rawSumTypeConfusionSeq : List Op :=
  fresh true true 7 ++ [.copyAlias, .rawBorrowSum, .aliasFlipSum, .rawReadSumInPlace]

theorem raw_stale_alias_write_run_fault :
    match run staleAliasRawWriteSeq init with
    | .fault .staleAccess w' => w'.e0.gen = 1 ∧ w'.e0.cells = some 0 ∧ w'.kr0 = 1
    | _ => False :=
  ⟨rfl, rfl, rfl⟩

theorem surface_stale_alias_write_rejected :
    wfOps staleAliasSurfaceWriteSeq = true ∧
      match run staleAliasSurfaceWriteSeq init with
      | .err .invalid w' => w'.e0.gen = 1 ∧ w'.e0.cells = some 0 ∧ w'.kr0 = 1
      | _ => False :=
  ⟨rfl, rfl, rfl, rfl⟩

theorem raw_opt_in_place_run_type_confusion :
    match run rawOptTypeConfusionSeq init with
    | .fault .typeConfusion w' => w'.e0.optField = none
    | _ => False :=
  rfl

theorem raw_sum_in_place_run_type_confusion :
    match run rawSumTypeConfusionSeq init with
    | .fault .typeConfusion w' => w'.e0.sumField = .flagArm true
    | _ => False :=
  rfl

theorem unfiltered_ops_not_type_safe :
    ¬ (∀ ops : List Op, noFault (run ops init)) := by
  intro hall
  have hf := hall rawOptTypeConfusionSeq
  have htc := raw_opt_in_place_run_type_confusion
  cases hr : run rawOptTypeConfusionSeq init with
  | ok _ => rw [hr] at htc; exact htc
  | err _ _ => rw [hr] at htc; exact htc
  | fault _ _ => rw [hr] at hf; exact hf

theorem unfiltered_raw_write_not_safe :
    ¬ noFault (run staleAliasRawWriteSeq init) := by
  intro hf
  have hst := raw_stale_alias_write_run_fault
  cases hr : run staleAliasRawWriteSeq init with
  | ok _ => rw [hr] at hst; exact hst
  | err _ _ => rw [hr] at hst; exact hst
  | fault _ _ => rw [hr] at hf; exact hf

/-! ### 可执行探针。失败即 `jenny_proto` 非零。 -/

def errIs (t : Trace) (e : AErr) : Bool :=
  match t with
  | .err e' _ => e' == e
  | .ok _ => false
  | .fault _ _ => false

def faultIs (t : Trace) (f : Fault) : Bool :=
  match t with
  | .fault f' _ => f' == f
  | .ok _ => false
  | .err _ _ => false

def onOk (t : Trace) (p : World → Bool) : Bool :=
  match t with
  | .ok w => p w
  | .err _ _ => false
  | .fault _ _ => false

def checkedRead (w : World) (n : Nat) : Bool :=
  onOk (step .derefChecked w) (fun r => r.lastRead == n)

def cellsNone (e : Entry) : Bool :=
  match e.cells with
  | none => true
  | some _ => false

def cellsIs (e : Entry) (n : Nat) : Bool :=
  match e.cells with
  | some v => v == n
  | none => false

def maxReadersWorld : World :=
  let entry : Entry :=
    { gen := 0, birthGen := 0, readers := u32Max, cells := some 1, phase := .Active, dropCount := 0,
      optField := none, sumField := .intArm 0, sliceData := [] }
  let ptr : Fat :=
    { slot := some SlotId.s0, gen := 0, mutable := true, brand := none, kind := .trivial }
  { init with e0 := entry, focus := .s0, ptr := ptr, kr0 := u32Max }

def f3Probes : List (String × Bool) := [
  ("unchecked fresh alloc matches checked",
    match run (fresh true true 7 ++ [.derefUnchecked]) init,
        run (fresh true true 7 ++ [.derefChecked]) init with
    | .ok a, .ok b =>
        a.lastRead == 7 && b.lastRead == 7 && a.e0.gen == a.ptr.gen &&
          a.e0.phase == .Active && a.ptr.slot == some SlotId.s0
    | _, _ => false),
  ("unbranded alloc rejects unchecked",
    errIs (run (fresh false true 7 ++ [.derefUnchecked]) init) .E0329),
  ("join different forbids unchecked",
    onOk (run (fresh true true 7 ++ [.joinBrand (some { site := 2, ver := 1 }) (some brand1)]) init)
      (fun w => w.proven == false && w.ptr.brand == none && w.e0.phase == .Active &&
        w.e0.gen == w.ptr.gen && errIs (step .derefUnchecked w) .E0329 && checkedRead w 7)),
  ("join same keeps unchecked",
    onOk (run (fresh true true 7 ++ [.joinBrand (some brand1) (some brand1), .derefUnchecked]) init)
      (fun w => w.lastRead == 7 && w.e0.phase == .Active && w.ptr.brand == some brand1)),
  ("loop back edge clears elision",
    onOk (run (fresh true true 7 ++ [.loopBrand]) init)
      (fun w => w.proven == false && w.ptr.brand == none && w.e0.phase == .Active &&
        w.e0.gen == w.ptr.gen && errIs (step .derefUnchecked w) .E0329 && checkedRead w 7)),
  ("dyn drop with KR defers",
    onOk (run (fresh false true 7 ++ [.get, .dynDrop]) init)
      (fun w => w.e0.phase == .DeferredFree && w.e0.readers == 1 && w.kr0 == 1 &&
        w.e0.dropCount == 0 && w.host0.alive == false && w.e0.gen == 1 && cellsIs w.e0 7)),
  ("release after deferred frees once",
    onOk (run (fresh false true 7 ++ [.get, .dynDrop, .releaseKr]) init)
      (fun w => w.e0.phase == .Freed && w.e0.dropCount == 1 && w.e0.readers == 0 &&
        w.kr0 == 0 && cellsNone w.e0)),
  ("deferred binding still reads",
    onOk (run (fresh false true 7 ++ [.get, .dynDrop, .readCopy]) init)
      (fun w => w.lastRead == 7 && w.e0.phase == .DeferredFree)),
  ("lex drop with KR = E0202",
    match run (fresh false true 7 ++ [.get, .lexDrop]) init with
    | .err .E0202 w => w.e0.phase == .Active && w.e0.readers == 1 && w.kr0 == 1 && w.e0.dropCount == 0
    | _ => false),
  ("zero KR drop frees once",
    onOk (run [.mint false 1, .lexDrop] init)
      (fun w => w.e0.phase == .Freed && w.e0.dropCount == 1 && w.e0.readers == 0 &&
        w.host0.alive == false && cellsNone w.e0 && w.e0.gen == 1)),
  ("nested field overwrite branded = E0333",
    match run [.mint true 1, .overwriteField 2] init with
    | .err .E0333 w => w.pathDepth == 2 && w.e0.phase == .Active && w.host0.alive == true
    | _ => false),
  ("unbranded field overwrite kills",
    onOk (run (fresh false true 7 ++ [.overwriteField 1]) init)
      (fun w => w.e0.phase == .Freed && w.proven == false && w.pathDepth == 1 &&
        w.e0.dropCount == 1 && cellsNone w.e0)),
  ("second brand field = E0332",
    errIs (run [.mint true 1, .addBrandField] init) .E0332),
  ("partial destruct = E0334",
    errIs (run [.mint true 1, .partialDestruct] init) .E0334),
  ("mut pass unbranded kills elision",
    onOk (run (fresh false true 7 ++ [.mutPass]) init)
      (fun w => w.proven == false && w.host0.ownerOutside == true && w.e0.phase == .Active &&
        w.host0.alive == true && w.e0.gen == w.ptr.gen)),
  ("mut pass branded = E0105",
    errIs (run [.mint true 1, .mutPass] init) .E0105),
  ("mut pass then callee drop defers",
    onOk (run (fresh false true 7 ++ [.get, .mutPass, .dynDrop]) init)
      (fun w => w.e0.phase == .DeferredFree && w.e0.readers == 1 && w.e0.dropCount == 0 &&
        cellsIs w.e0 7)),
  ("alias writes no typeConfusion",
    onOk (run (fresh true true 1 ++ [.copyAlias, .writeAlias 4, .readCopy]) init)
      (fun w => w.lastRead == 4 && cellsIs w.e0 4)),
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
    errIs (run [.mint false 1, .alloc .p07 (.slice .string) true 0] init) .E0327),
  ("slice elem i64 writable",
    onOk (run [.mint true 1, .alloc .p07 (.slice (.scalar .i64)) true 3, .write 8] init)
      (fun w => w.ptr.kind == .slice && w.ptr.mutable == true && cellsIs w.e0 8)),
  ("slice mut self = E0325",
    errIs (run [.mint false 1, .alloc .p07 (.slice (.scalar .i64)) true 3, .mutSelf] init) .E0325),
  ("readonly slice write = E0324",
    errIs (run [.mint false 1, .alloc .p07 (.slice (.scalar .i64)) false 3, .write 1] init) .E0324),
  ("arena(mut) string = E0323",
    errIs (run [.mint false 1, .alloc .next04 (.obj .string) true 0] init) .E0323),
  ("arena string = E0327",
    errIs (run [.mint false 1, .alloc .next04 (.obj .string) false 0] init) .E0327),
  ("arena(mut) str = E0323",
    errIs (run [.mint false 1, .alloc .p07 (.obj .arenaStr) true 0] init) .E0323),
  ("arena str view holds KR",
    onOk (run [.mint false 1, .alloc .p07 (.obj .arenaStr) false 0, .takeView] init)
      (fun w => w.kr0 == 1 && w.e0.readers == 1 && w.e0.phase == .Active &&
        w.ptr.kind == .arenaStr)),
  ("frozen vec immutable stores",
    onOk (run [.mint false 1, .alloc .next04 (.obj (.vec (.scalar .i64))) false 0] init)
      (fun w => w.e0.phase == .Active && w.proven == false)),
  ("frozen vec mutable = E0323",
    errIs (run [.mint false 1, .alloc .next04 (.obj (.vec (.scalar .i64))) true 0] init) .E0323),
  ("arena(mut) []Vec<i64> next04 = E0327",
    errIs (run [.mint true 1, .alloc .next04 (.slice (.vec (.scalar .i64))) true 0] init) .E0327),
  ("arena(mut) []Vec<i64> p07 = E0327",
    errIs (run [.mint true 1, .alloc .p07 (.slice (.vec (.scalar .i64))) true 0] init) .E0327),
  ("narrow foreign = BrandMismatch",
    errIs (run [.mint true 1, .alloc .p07 payI64 true 1, .mint true 2, .loadOther, .narrowTo] init)
      .brandMismatch),
  ("narrow stale = Invalid",
    errIs (run (fresh true true 7 ++ [.dynDrop, .narrowTo]) init) .invalid),
  ("narrow match sets proven",
    onOk (run (fresh true true 7 ++ [.widen, .narrowTo]) init)
      (fun w => w.proven == true && w.ptr.slot == some SlotId.s0 &&
        w.ptr.brand == some w.host0.brand && w.e0.phase == .Active)),
  ("implicit narrow mismatch = E0330",
    errIs (run (fresh true true 7 ++ [.enterCall 1, .retagParam, .implicitNarrow]) init) .E0330),
  ("retag to param keeps unchecked",
    onOk (run (fresh true true 7 ++ [.enterCall 1, .retagParam, .derefUnchecked]) init)
      (fun w => w.lastRead == 7)),
  ("cross brand assign = E0321",
    errIs (run (fresh true true 7 ++ [.enterCall 1, .assignAcross]) init) .E0321),
  ("call brands fresh per entry",
    onOk (run [.mint true 1, .enterCall 3, .enterCall 3] init)
      (fun w => w.prevParam.site == 3 && w.paramHost.brand.site == 3 &&
        w.prevParam.ver == 2 && w.paramHost.brand.ver == 3 &&
        w.prevParam.ver != w.paramHost.brand.ver)),
  ("rebind mints fresh brand",
    onOk (run [.mint true 1, .rebind 7] init)
      (fun w => w.host0.brand.site == 7 && w.host0.brand.ver == 2 && w.serial == 2 &&
        w.host0.alive == true && w.e0.phase == .Active && w.proven == false &&
        w.host0.branded == true && w.focus == SlotId.s0)),
  ("deferred rebind other slot stays alive",
    onOk (run [.mint false 1, .alloc .p07 (.obj .arenaStr) false 42, .get, .mutPass, .rebind 2] init)
      (fun w => w.e0.phase == .DeferredFree && w.host0.alive == false &&
        w.host1.alive == true && w.focus == SlotId.s1)),
  ("gen u32Max retires",
    onOk (run (fresh false true 7 ++ [.saturate, .lexDrop]) init)
      (fun w => w.e0.phase == .Retired && w.e0.gen == u32Max && w.e0.dropCount == 1 &&
        w.e0.readers == 0 && cellsNone w.e0)),
  ("deferred at u32Max releases to retired",
    onOk (run (fresh false true 7 ++ [.get, .saturate, .dynDrop]) init)
      (fun w => w.e0.phase == .DeferredFree && w.e0.gen == u32Max && w.e0.dropCount == 0 &&
        w.e0.readers == 1 &&
        onOk (step .releaseKr w)
          (fun w2 => w2.e0.phase == .Retired && w2.e0.dropCount == 1 && w2.e0.readers == 0 &&
            w2.kr0 == 0 && cellsNone w2.e0))),
  ("reader overflow sticks",
    match step .get maxReadersWorld with
    | .err .overflow w => w.e0.readers == u32Max && w.kr0 == u32Max && w.e0.phase == .Active
    | _ => false),
  ("getOpt stale acquires nothing",
    onOk (run (fresh false true 7 ++ [.dynDrop, .getOpt]) init)
      (fun w => w.e0.readers == 0 && w.kr0 == 0 && w.e0.phase == .Freed &&
        errIs (step .get w) .invalid)),
  ("widen drops elision keeps checked",
    onOk (run (fresh true true 7 ++ [.widen]) init)
      (fun w => w.proven == false && w.ptr.brand == none &&
        errIs (step .derefUnchecked w) .E0329 && checkedRead w 7)),
  ("gc path read widens brand",
    onOk (run (fresh true true 7 ++ [.readViaGc]) init)
      (fun w => w.proven == false && w.ptr.brand == none &&
        errIs (step .derefUnchecked w) .E0329 && checkedRead w 7)),
  ("direct unchecked without proof = E0329",
    errIs (step .derefUnchecked init) .E0329),
  ("proven write elides KR",
    onOk (run (fresh true true 1 ++ [.write 9]) init)
      (fun w => w.e0.readers == 0 && w.kr0 == 0 && cellsIs w.e0 9)),
  ("third mint without drop stuck",
    errIs (run [.mint false 1, .mint false 2, .mint false 3] init) .stuck),
  ("getMut readonly = E0324",
    errIs (run (fresh false false 1 ++ [.getMut]) init) .E0324),
  ("arena str getMut = E0324",
    errIs (run [.mint false 1, .alloc .p07 (.obj .arenaStr) false 0, .getMut] init) .E0324),
  ("enter on dead host does not stamp",
    match run [.enterCall 1, .retagParam] init with
    | .err .stuck w => w.ptr.brand == none && w.paramActive == false
    | _ => false),
  ("retagParam rejects null",
    match run [.mint true 1, .enterCall 1, .retagParam] init with
    | .err .invalid w => w.ptr.brand == none && w.paramActive == true
    | _ => false),
  ("retagParam rejects other slot",
    errIs (run [.mint true 1, .alloc .p07 payI64 true 1, .mint true 2, .enterCall 4, .retagParam] init)
      .brandMismatch),
  ("raw opt in place typeConfusion",
    match readOptInPlace (some 3) (clearOptField demoEntry).optField with
    | .error .typeConfusion => true
    | _ => false),
  ("copied opt ignores alias clear",
    onOk (run (fresh true true 7 ++ [.copyAlias, .copyOpt, .aliasClearOpt, .readLocalOpt]) init)
      (fun w => w.lastRead == 7 && w.e0.optField == none)),
  ("raw sum in place typeConfusion",
    match readSumInPlace (.intArm 4) (flipSum demoEntry).sumField with
    | .error .typeConfusion => true
    | _ => false),
  ("copied sum ignores alias flip",
    onOk (run (fresh true true 7 ++ [.copyAlias, .matchCopy, .aliasFlipSum, .readLocalSum]) init)
      (fun w => w.lastRead == 7 && w.e0.sumField == .flagArm true)),
  ("in place opt read = E0329",
    errIs (run (fresh true true 7 ++ [.inPlaceOpt]) init) .E0329),
  ("freed view is danglingView",
    faultIs (stepReadView { init with viewOn := some SlotId.s0 }) .danglingView),
  ("held view read is not dangling",
    onOk (run [.mint false 1, .alloc .p07 (.obj .arenaStr) false 5, .takeView, .readView] init)
      (fun w => w.lastRead == 5 && w.e0.readers == 1 && w.kr0 == 1)),
  ("release view clears before free",
    onOk (run [.mint false 1, .alloc .p07 (.obj .arenaStr) false 5, .takeView, .dynDrop, .releaseKr] init)
      (fun w => w.viewOn == none && w.e0.phase == .Freed && cellsNone w.e0 &&
        errIs (step .readView w) .stuck)),
  ("stale alias write with foreign KR = Invalid",
    match run staleAliasSurfaceWriteSeq init with
    | .err .invalid w => w.e0.gen == 1 && cellsIs w.e0 0 && w.kr0 == 1
    | _ => false),
  ("raw stale alias write = staleAccess",
    match run staleAliasRawWriteSeq init with
    | .fault .staleAccess w => w.e0.gen == 1 && cellsIs w.e0 0 && w.kr0 == 1
    | _ => false),
  ("deferred unheld alias write = Invalid",
    match run (fresh false true 7 ++ [.copyAlias, .get, .dynDrop, .writeAlias 99]) init with
    | .err .invalid w => w.e0.phase == .DeferredFree && cellsIs w.e0 7 && w.kr0 == 1
    | _ => false),
  ("deferred KR holder still writes",
    onOk (run (fresh false true 7 ++ [.get, .dynDrop, .write 11, .readCopy]) init)
      (fun w => w.e0.phase == .DeferredFree && cellsIs w.e0 11 && w.lastRead == 11)),
  ("stale alias clearOpt and flipSum = Invalid",
    errIs (run (staleAliasPrefix ++ [.aliasClearOpt]) init) .invalid &&
      errIs (run (staleAliasPrefix ++ [.aliasFlipSum]) init) .invalid),
  ("run raw opt in place = typeConfusion",
    faultIs (run rawOptTypeConfusionSeq init) .typeConfusion),
  ("run raw sum in place = typeConfusion",
    faultIs (run rawSumTypeConfusionSeq init) .typeConfusion)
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
  "rebind mints fresh brand",
  "stale alias write with foreign KR = Invalid"
]

def probeHas (ps : List (String × Bool)) (name : String) : Bool :=
  ps.any (fun p => p.1 == name && p.2)

theorem requiredF3_present : requiredF3.all (probeHas f3Probes) = true := rfl

theorem f3Probes_ok : f3Probes.all (fun p => p.2) = true := rfl

end JennyCore.ArenaBrand
