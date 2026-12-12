/-
  JennyCore/Predicates.lean — F1

  阶段 2 类型构造、K-2 谓词（含 P-33 `NonView`/`Boxable`/`ArenaStorable`）、Send/Sync、
  next/00 §1.7–§1.7.1 组合矩阵（含 P-07 §3.3、P-20、P-35、S2.4-0 Q5 `E0353`）与 P-20 §3.4 `DropEff`。

  谓词闭合与 `predicates.ts` 对过账：`handle(own)` 行按已拍板的 P-20 §4，
  不沿用编译器里尚未拆分的单一 `handle` 行。差异见任务日志预警。
-/

namespace JennyCore.Predicates

inductive Scalar where
  | bool
  | i64
  | char
  deriving DecidableEq, Repr, Inhabited

inductive SharedMode where
  | readonly
  | rwlock
  | mutex
  | atomic
  deriving DecidableEq, Repr, Inhabited

inductive Effect where
  | io
  | net
  | fs
  | env_
  | process
  | effUnsafe
  deriving DecidableEq, Repr, Inhabited

/-- 阶段 2 类型树。聚合用二叉树 `prod`，避免 `List STy` 上的结构递归障碍。
    多参别名编码为右嵌套 `prod` 再经一元 `alias1` 代入（参数编号仍是 `param`）。 -/
inductive STy where
  | scalar (k : Scalar)
  | lit
  | unit
  | str
  | string
  | slice (t : STy)
  | mutSlice (t : STy)
  | opt (t : STy)
  | prod (a b : STy)
  | result (ok err : STy)
  | struct (hook : List Effect) (fields : STy)
  | enum (hook : List Effect) (payload : STy)
  | array (t : STy)
  | vec (t : STy)
  | inlineBuf (t : STy)
  | heap (t : STy)
  | heapOpt (t : STy)
  | handleOwn (t : STy)
  | handleOwnOpt (t : STy)
  | handle (t : STy)
  | borrow (t : STy)
  | borrowMut (t : STy)
  | arena (t : STy)
  | arenaMut (t : STy)
  | arenaStr
  | bumpArena
  | gc (t : STy)
  | gcOpt (t : STy)
  | gcWeak (t : STy)
  | dyn
  | mutDyn
  | fnTy
  | heapDyn
  | heapFn
  | gcDyn
  | gcFn
  | raw (t : STy)
  | rawMut (t : STy)
  | phantom (t : STy)
  | shared (m : SharedMode) (t : STy)
  | sharedWeak (m : SharedMode) (t : STy)
  | fiber
  | param (i : Nat)
  | alias0 (id : Nat)
  | alias1 (id : Nat) (arg : STy)
  deriving DecidableEq, Repr, Inhabited

def isScalar : STy → Bool
  | .scalar _ | .lit | .unit => true
  | _ => false

/-! ### K-2 与所有权三分 -/

def isView : STy → Bool
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy | .fiber => true
  | .prod a b | .result a b => isView a || isView b
  | .struct _ f | .enum _ f => isView f
  | .opt t | .array t => isView t
  | _ => false

/-- P-38 §1.3 / Q4 / Q10：独占视图谓词（`mut []T` 与 `mut dyn Trait` 及含其之聚合/可空/数组/容器）。
    与 `compiler/src/sema/predicates.ts` 的 `isExclusiveViewType` 一一对应。 -/
def isExclusiveView : STy → Bool
  | .mutSlice _ | .mutDyn => true
  | .prod a b | .result a b => isExclusiveView a || isExclusiveView b
  | .struct _ f | .enum _ f => isExclusiveView f
  | .opt t | .array t | .vec t | .inlineBuf t => isExclusiveView t
  | _ => false

/-- P-20 切断：`handle` / `handle(own)` / `handle(own)?` 的值是索引，本身不是 `TreeOnly`。
    载荷是否 `TreeOnly` 在 `new handle` 处另查（`E0335`）。 -/
def treeOnly : STy → Bool
  | .borrow _ | .borrowMut _ | .fnTy | .dyn | .mutDyn | .fiber => true
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .heapDyn | .heapFn | .gcDyn | .gcFn => false
  | .raw _ | .rawMut _ => false
  | .prod a b | .result a b => treeOnly a || treeOnly b
  | .struct _ f | .enum _ f => treeOnly f
  | .opt t | .array t | .vec t | .inlineBuf t | .heap t | .heapOpt t | .slice t | .mutSlice t
  | .gc t | .gcOpt t | .gcWeak t | .arena t | .arenaMut t
  | .phantom t | .shared _ t | .sharedWeak _ t => treeOnly t
  | _ => false

/-- 基例按 next/02 §5.1 与 `predicates.ts` 的 `domainBound`。
    `shared` 本身不绑定域（载荷另走 Send/Sync）。 -/
def domainBound : STy → Bool
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => true
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => true
  | .borrow _ | .borrowMut _ => true
  | .arena _ | .arenaMut _ | .arenaStr | .bumpArena => true
  | .fiber | .dyn | .mutDyn | .fnTy | .heapDyn | .heapFn => true
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .slice t | .mutSlice t | .phantom t => domainBound t
  | .prod a b | .result a b => domainBound a || domainBound b
  | .struct _ f | .enum _ f => domainBound f
  | .shared _ _ | .sharedWeak _ _ | .raw _ | .rawMut _ => false
  | _ => false

/-- 强 gc 边。`handle` / `arena` / `borrow` 值本身不持强边（句柄表是复合根）。 -/
def mayContainStrongGc : STy → Bool
  | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .heapDyn | .heapFn | .dyn | .mutDyn | .fnTy => true
  | .gcWeak _ | .handle _ | .handleOwn _ | .handleOwnOpt _
  | .arena _ | .arenaMut _ | .arenaStr | .borrow _ | .borrowMut _
  | .raw _ | .rawMut _ | .bumpArena | .fiber => false
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .slice t | .mutSlice t | .phantom t => mayContainStrongGc t
  | .prod a b | .result a b => mayContainStrongGc a || mayContainStrongGc b
  | .struct _ f | .enum _ f => mayContainStrongGc f
  | .shared _ t | .sharedWeak _ t => mayContainStrongGc t
  | _ => false

def hasHook : STy → Bool
  | .struct hook f | .enum hook f => !hook.isEmpty || hasHook f
  | .prod a b | .result a b => hasHook a || hasHook b
  | .opt t | .array t | .heap t | .heapOpt t | .vec t | .inlineBuf t | .phantom t => hasHook t
  | _ => false

def hasUnique : STy → Bool
  | .heap _ | .heapOpt _ | .vec _ | .inlineBuf _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .heapDyn | .heapFn | .fiber
  | .param _ => true
  | .prod a b | .result a b => hasUnique a || hasUnique b
  | .struct _ f | .enum _ f => hasUnique f
  | .opt t | .array t | .phantom t => hasUnique t
  | _ => false

def hasShared : STy → Bool
  | .string | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .shared _ _ | .sharedWeak _ _ => true
  | .prod a b | .result a b => hasShared a || hasShared b
  | .struct _ f | .enum _ f => hasShared f
  | .opt t | .array t | .vec t | .inlineBuf t | .heap t | .heapOpt t | .phantom t => hasShared t
  | _ => false

/-- 结构递归，使 `needsDrop (prod a b) = needsDrop a || needsDrop b` 是定义性等式。
    嵌套钩子与字段里的 `fn` 都算进去。别名节点不展开（答案在 `unfold` 之后）。 -/
def needsDrop : STy → Bool
  | .prod a b | .result a b => needsDrop a || needsDrop b
  | .struct hook f | .enum hook f => !hook.isEmpty || needsDrop f
  | .opt t | .array t | .phantom t => needsDrop t
  | .vec _ | .inlineBuf _ | .heap _ | .heapOpt _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .string
  | .gc _ | .gcOpt _ | .gcDyn | .gcFn
  | .shared _ _ | .sharedWeak _ _
  | .heapDyn | .heapFn | .fiber | .param _ | .fnTy => true
  | _ => false

/-- 谓词三态答案（对齐 `compiler/src/verify/predicates.ts` 的 `PredAnswer`）。 -/
inductive Pred3 where
  | yes
  | no
  | deferred
  deriving DecidableEq, Repr, Inhabited

namespace Pred3

def ofBool : Bool → Pred3
  | true => .yes
  | false => .no

def or3 : Pred3 → Pred3 → Pred3
  | .yes, _ | _, .yes => .yes
  | .deferred, _ | _, .deferred => .deferred
  | .no, .no => .no

def and3 : Pred3 → Pred3 → Pred3
  | .no, _ | _, .no => .no
  | .deferred, _ | _, .deferred => .deferred
  | .yes, .yes => .yes

def not3 : Pred3 → Pred3
  | .yes => .no
  | .no => .yes
  | .deferred => .deferred

end Pred3

/-- 泛型形参的自动标记约束（严格对齐 `library/builtin/marker.jni` 超特征层次）。 -/
inductive ParamBound where
  | bare
  | nonView
  | boxable
  | trivialCopy
  | arenaStorable
  | boxableArena
  | sharedValue
  | uniqueMove
  | send
  | sync
  | sendSync
  | ffiSafe
  deriving DecidableEq, Repr, Inhabited

namespace ParamBound

/-- `Boxable` / `TrivialCopy` / `ArenaStorable` / `SharedValue` / `Send` / `Sync` 均继承 `: NonView`；`UniqueMove` 不继承。 -/
def hasNonView : ParamBound → Bool
  | .bare | .uniqueMove => false
  | _ => true

def hasBoxable : ParamBound → Bool
  | .boxable | .boxableArena => true
  | _ => false

def hasTrivialCopy : ParamBound → Bool
  | .trivialCopy | .arenaStorable | .boxableArena | .ffiSafe => true
  | _ => false

def hasArenaStorable : ParamBound → Bool
  | .arenaStorable | .boxableArena => true
  | _ => false

def hasFfiSafe : ParamBound → Bool
  | .ffiSafe => true
  | _ => false

def hasSharedValue : ParamBound → Bool
  | .sharedValue => true
  | _ => false

def hasUniqueMove : ParamBound → Bool
  | .uniqueMove => true
  | _ => false

def hasSend : ParamBound → Bool
  | .send | .sendSync => true
  | _ => false

def hasSync : ParamBound → Bool
  | .sync | .sendSync => true
  | _ => false

end ParamBound

abbrev ParamEnv := Nat → ParamBound

/-- 五态存储格（对齐 `predicates.ts` `classifyStorage`，消除 `F1-B2` 混合类型误判）。
    合并优先级：`unique > paramUnknown > view > shared > trivial`。 -/
inductive Storage5 where
  | trivial
  | shared
  | view
  | paramUnknown
  | unique
  deriving DecidableEq, Repr, Inhabited

namespace Storage5

def combine : Storage5 → Storage5 → Storage5
  | .unique, _ | _, .unique => .unique
  | .paramUnknown, _ | _, .paramUnknown => .paramUnknown
  | .view, _ | _, .view => .view
  | .shared, _ | _, .shared => .shared
  | .trivial, .trivial => .trivial

end Storage5

def storage5 (γ : ParamEnv) : STy → Storage5
  | .scalar _ | .lit | .unit | .handle _ | .arena _ | .arenaMut _
  | .arenaStr | .gcWeak _ | .raw _ | .rawMut _ => .trivial
  | .string | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .shared _ _ | .sharedWeak _ _ => .shared
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy => .view
  | .vec _ | .inlineBuf _ | .heap _ | .heapOpt _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .heapDyn | .heapFn | .fiber => .unique
  | .prod a b | .result a b => Storage5.combine (storage5 γ a) (storage5 γ b)
  | .struct hook f | .enum hook f =>
      if !hook.isEmpty then .unique else storage5 γ f
  | .opt t | .array t | .phantom t => storage5 γ t
  | .param i =>
      let b := γ i
      if b.hasTrivialCopy then .trivial
      else if b.hasSharedValue then .shared
      else if b.hasUniqueMove then .unique
      else .paramUnknown
  | .alias0 _ | .alias1 _ _ => .paramUnknown

def isUniqueMove (t : STy) : Bool :=
  storage5 (fun _ => .bare) t == .unique

def isSharedValue (t : STy) : Bool :=
  storage5 (fun _ => .bare) t == .shared

def isTrivialCopy (t : STy) : Bool :=
  storage5 (fun _ => .bare) t == .trivial

/-- next/04 §6.2（P-07 §3.3.3 裁撤冻结 `Vec`、P-33 §9.2 `void` 非 `ArenaStorable`）：
    `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`。 -/
def arenaStorable : STy → Bool
  | .scalar _ | .lit => true
  | .arena _ | .arenaMut _ | .arenaStr => true
  | .handle _ | .gcWeak _ | .raw _ | .rawMut _ => true
  | .prod a b | .result a b => arenaStorable a && arenaStorable b
  | .struct hook f | .enum hook f => hook.isEmpty && arenaStorable f
  | .opt t | .array t | .phantom t => arenaStorable t
  | _ => false

/-- P-02 v3.2 §4.3：FFI-1 `FfiSafe` 纯类型谓词（数值标量、`raw`/`raw(mut)`/`raw?`/`raw(mut)?`、固定数组；不含 `bool`/`char`/`Phantom`/结构体）。 -/
def ffiSafe : STy → Bool
  | .scalar .i64 => true
  | .raw t | .rawMut t => t == .unit || ffiSafe t
  | .opt (.raw t) | .opt (.rawMut t) => t == .unit || ffiSafe t
  | .array t => ffiSafe t
  | _ => false

mutual
def send : STy → Bool
  | .scalar _ | .lit | .unit | .string => true
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy | .fiber => false
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .borrow _ | .borrowMut _ => false
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => false
  | .arena _ | .arenaMut _ | .arenaStr | .bumpArena | .raw _ | .rawMut _ => false
  | .heapDyn | .heapFn => false
  | .param _ | .alias0 _ | .alias1 _ _ => false
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .phantom t => send t
  | .prod a b | .result a b => send a && send b
  | .struct _ f | .enum _ f => send f
  | .shared .atomic t | .sharedWeak .atomic t => isScalar t
  | .shared .mutex t | .sharedWeak .mutex t => send t
  | .shared .readonly t | .shared .rwlock t
  | .sharedWeak .readonly t | .sharedWeak .rwlock t => send t && sync t

def sync : STy → Bool
  | .scalar _ | .lit | .unit | .string => true
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy | .fiber => false
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .borrow _ | .borrowMut _ => false
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => false
  | .arena _ | .arenaMut _ | .arenaStr | .bumpArena | .raw _ | .rawMut _ => false
  | .heapDyn | .heapFn => false
  | .param _ | .alias0 _ | .alias1 _ _ => false
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .phantom t => sync t
  | .prod a b | .result a b => sync a && sync b
  | .struct _ f | .enum _ f => sync f
  | .shared .atomic t | .sharedWeak .atomic t => isScalar t
  | .shared .mutex t | .sharedWeak .mutex t => send t
  | .shared .readonly t | .shared .rwlock t
  | .sharedWeak .readonly t | .sharedWeak .rwlock t => send t && sync t
end

def aliasFree : STy → Bool
  | .alias0 _ | .alias1 _ _ => false
  | .prod a b | .result a b => aliasFree a && aliasFree b
  | .struct _ f | .enum _ f => aliasFree f
  | .slice t | .mutSlice t | .opt t | .array t | .vec t | .inlineBuf t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .rawMut t | .phantom t | .shared _ t | .sharedWeak _ t => aliasFree t
  | _ => true

def paramFree : STy → Bool
  | .param _ => false
  | .prod a b | .result a b => paramFree a && paramFree b
  | .struct _ f | .enum _ f => paramFree f
  | .slice t | .mutSlice t | .opt t | .array t | .vec t | .inlineBuf t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .rawMut t | .phantom t | .shared _ t | .sharedWeak _ t | .alias1 _ t => paramFree t
  | _ => true

/-- 一元别名体只允许 0 号参数。外层自由参数先代入再展开。 -/
def onlyParam0 : STy → Bool
  | .param i => i == 0
  | .prod a b | .result a b => onlyParam0 a && onlyParam0 b
  | .struct _ f | .enum _ f => onlyParam0 f
  | .slice t | .mutSlice t | .opt t | .array t | .vec t | .inlineBuf t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .rawMut t | .phantom t | .shared _ t | .sharedWeak _ t | .alias1 _ t => onlyParam0 t
  | _ => true

/-! ### 蕴涵 -/

theorem view_not_arena (τ : STy) : isView τ = true → arenaStorable τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      simp only [isView, arenaStorable, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h
      simp only [isView, arenaStorable, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct hook f ih =>
      intro h
      simp only [isView] at h
      simp only [arenaStorable, ih h, Bool.and_false]
  | enum hook f ih =>
      intro h
      simp only [isView] at h
      simp only [arenaStorable, ih h, Bool.and_false]
  | opt t ih =>
      intro h
      simp only [isView] at h
      simp [arenaStorable, ih h]
  | array t ih =>
      intro h
      simp only [isView] at h
      simp [arenaStorable, ih h]
  | str => intro _; rfl
  | slice _ => intro _; rfl
  | mutSlice _ => intro _; rfl
  | dyn => intro _; rfl
  | mutDyn => intro _; rfl
  | fnTy => intro _; rfl
  | fiber => intro _; rfl
  | scalar _ => intro h; simp [isView] at h
  | lit => intro h; simp [isView] at h
  | unit => intro h; simp [isView] at h
  | string => intro h; simp [isView] at h
  | vec _ | inlineBuf _ => intro h; simp [isView] at h
  | heap _ => intro h; simp [isView] at h
  | heapOpt _ => intro h; simp [isView] at h
  | handleOwn _ => intro h; simp [isView] at h
  | handleOwnOpt _ => intro h; simp [isView] at h
  | handle _ => intro h; simp [isView] at h
  | borrow _ => intro h; simp [isView] at h
  | borrowMut _ => intro h; simp [isView] at h
  | arena _ => intro h; simp [isView] at h
  | arenaMut _ => intro h; simp [isView] at h
  | arenaStr => intro h; simp [isView] at h
  | bumpArena => intro h; simp [isView] at h
  | gc _ => intro h; simp [isView] at h
  | gcOpt _ => intro h; simp [isView] at h
  | gcWeak _ => intro h; simp [isView] at h
  | heapDyn => intro h; simp [isView] at h
  | heapFn => intro h; simp [isView] at h
  | gcDyn => intro h; simp [isView] at h
  | gcFn => intro h; simp [isView] at h
  | raw _ => intro h; simp [isView] at h
  | rawMut _ => intro h; simp [isView] at h
  | phantom _ => intro h; simp [isView] at h
  | shared _ _ => intro h; simp [isView] at h
  | sharedWeak _ _ => intro h; simp [isView] at h
  | param _ => intro h; simp [isView] at h
  | alias0 _ => intro h; simp [isView] at h
  | alias1 _ _ => intro h; simp [isView] at h

theorem treeOnly_not_scalar (τ : STy) : treeOnly τ = true → isScalar τ = false := by
  intro h
  cases τ <;> simp_all [treeOnly, isScalar]

theorem tree_not_send (τ : STy) : treeOnly τ = true → send τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      simp only [treeOnly, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h
      simp only [treeOnly, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih =>
      intro h
      simp only [treeOnly] at h
      simp [send, ih h]
  | enum _ f ih =>
      intro h
      simp only [treeOnly] at h
      simp [send, ih h]
  | opt t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | array t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | vec t ih | inlineBuf t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | heap t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | heapOpt t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | slice t ih => intro h; simp only [treeOnly] at h; simp [send]
  | mutSlice t ih => intro h; simp only [treeOnly] at h; simp [send]
  | gc t ih => intro h; simp only [treeOnly] at h; simp [send]
  | gcOpt t ih => intro h; simp only [treeOnly] at h; simp [send]
  | gcWeak t ih => intro h; simp only [treeOnly] at h; simp [send]
  | arena t ih => intro h; simp only [treeOnly] at h; simp [send]
  | arenaMut t ih => intro h; simp only [treeOnly] at h; simp [send]
  | raw _ => intro h; simp [treeOnly] at h
  | rawMut _ => intro h; simp [treeOnly] at h
  | phantom t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | shared m t ih =>
      intro h
      simp only [treeOnly] at h
      cases m with
      | atomic => simp [send, treeOnly_not_scalar t h]
      | mutex => simp [send, ih h]
      | readonly => simp [send, ih h]
      | rwlock => simp [send, ih h]
  | sharedWeak m t ih =>
      intro h
      simp only [treeOnly] at h
      cases m with
      | atomic => simp [send, treeOnly_not_scalar t h]
      | mutex => simp [send, ih h]
      | readonly => simp [send, ih h]
      | rwlock => simp [send, ih h]
  | borrow _ => intro _; rfl
  | borrowMut _ => intro _; rfl
  | fnTy => intro _; rfl
  | dyn => intro _; rfl
  | mutDyn => intro _; rfl
  | fiber => intro _; rfl
  | handle _ => intro h; simp [treeOnly] at h
  | handleOwn _ => intro h; simp [treeOnly] at h
  | handleOwnOpt _ => intro h; simp [treeOnly] at h
  | heapDyn => intro h; simp [treeOnly] at h
  | heapFn => intro h; simp [treeOnly] at h
  | gcDyn => intro h; simp [treeOnly] at h
  | gcFn => intro h; simp [treeOnly] at h
  | scalar _ => intro h; simp [treeOnly] at h
  | lit => intro h; simp [treeOnly] at h
  | unit => intro h; simp [treeOnly] at h
  | str => intro h; simp [treeOnly] at h
  | string => intro h; simp [treeOnly] at h
  | arenaStr => intro h; simp [treeOnly] at h
  | bumpArena => intro h; simp [treeOnly] at h
  | param _ => intro h; simp [treeOnly] at h
  | alias0 _ => intro h; simp [treeOnly] at h
  | alias1 _ _ => intro h; simp [treeOnly] at h

theorem arena_not_gc (τ : STy) : arenaStorable τ = true → mayContainStrongGc τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true, mayContainStrongGc] at h ⊢
      simp [iha h.1, ihb h.2]
  | result a b iha ihb =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true, mayContainStrongGc] at h ⊢
      simp [iha h.1, ihb h.2]
  | struct hook f ih =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true, mayContainStrongGc] at h ⊢
      simp [ih h.2]
  | enum hook f ih =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true, mayContainStrongGc] at h ⊢
      simp [ih h.2]
  | opt t ih => intro h; simp only [arenaStorable] at h; simp [mayContainStrongGc, ih h]
  | array t ih => intro h; simp only [arenaStorable] at h; simp [mayContainStrongGc, ih h]
  | vec _ | inlineBuf _ => intro h; simp [arenaStorable] at h
  | scalar _ => intro _; rfl
  | lit => intro _; rfl
  | unit => intro h; simp [arenaStorable] at h
  | arena _ => intro _; rfl
  | arenaMut _ => intro _; rfl
  | arenaStr => intro _; rfl
  | handle _ => intro _; rfl
  | gcWeak _ => intro _; rfl
  | str => intro h; simp [arenaStorable] at h
  | string => intro h; simp [arenaStorable] at h
  | slice _ => intro h; simp [arenaStorable] at h
  | mutSlice _ => intro h; simp [arenaStorable] at h
  | heap _ => intro h; simp [arenaStorable] at h
  | heapOpt _ => intro h; simp [arenaStorable] at h
  | handleOwn _ => intro h; simp [arenaStorable] at h
  | handleOwnOpt _ => intro h; simp [arenaStorable] at h
  | borrow _ => intro h; simp [arenaStorable] at h
  | borrowMut _ => intro h; simp [arenaStorable] at h
  | bumpArena => intro h; simp [arenaStorable] at h
  | gc _ => intro h; simp [arenaStorable] at h
  | gcOpt _ => intro h; simp [arenaStorable] at h
  | dyn => intro h; simp [arenaStorable] at h
  | mutDyn => intro h; simp [arenaStorable] at h
  | fnTy => intro h; simp [arenaStorable] at h
  | heapDyn => intro h; simp [arenaStorable] at h
  | heapFn => intro h; simp [arenaStorable] at h
  | gcDyn => intro h; simp [arenaStorable] at h
  | gcFn => intro h; simp [arenaStorable] at h
  | raw _ => intro _; rfl
  | rawMut _ => intro _; rfl
  | phantom t ih => intro h; simp only [arenaStorable] at h; simp [mayContainStrongGc, ih h]
  | shared _ _ => intro h; simp [arenaStorable] at h
  | sharedWeak _ _ => intro h; simp [arenaStorable] at h
  | fiber => intro h; simp [arenaStorable] at h
  | param _ => intro h; simp [arenaStorable] at h
  | alias0 _ => intro h; simp [arenaStorable] at h
  | alias1 _ _ => intro h; simp [arenaStorable] at h

theorem domain_not_send (τ : STy) : domainBound τ = true → send τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      simp only [domainBound, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h
      simp only [domainBound, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | enum _ f ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | opt t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | array t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | vec t ih | inlineBuf t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | heap t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | heapOpt t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | slice _ => intro _; rfl
  | mutSlice _ => intro _; rfl
  | gc _ => intro _; rfl
  | gcOpt _ => intro _; rfl
  | gcWeak _ => intro _; rfl
  | gcDyn => intro _; rfl
  | gcFn => intro _; rfl
  | handle _ => intro _; rfl
  | handleOwn _ => intro _; rfl
  | handleOwnOpt _ => intro _; rfl
  | borrow _ => intro _; rfl
  | borrowMut _ => intro _; rfl
  | arena _ => intro _; rfl
  | arenaMut _ => intro _; rfl
  | arenaStr => intro _; rfl
  | bumpArena => intro _; rfl
  | fiber => intro _; rfl
  | dyn => intro _; rfl
  | mutDyn => intro _; rfl
  | fnTy => intro _; rfl
  | heapDyn => intro _; rfl
  | heapFn => intro _; rfl
  | scalar _ => intro h; simp [domainBound] at h
  | lit => intro h; simp [domainBound] at h
  | unit => intro h; simp [domainBound] at h
  | str => intro h; simp [domainBound] at h
  | string => intro h; simp [domainBound] at h
  | raw _ => intro h; simp [domainBound] at h
  | rawMut _ => intro h; simp [domainBound] at h
  | phantom t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | shared _ _ => intro h; simp [domainBound] at h
  | sharedWeak _ _ => intro h; simp [domainBound] at h
  | param _ => intro h; simp [domainBound] at h
  | alias0 _ => intro h; simp [domainBound] at h
  | alias1 _ _ => intro h; simp [domainBound] at h

/-- P-07 §3.3.3 裁撤冻结 `Vec` 后，`NeedsDrop → ¬ArenaStorable` 无例外成立。 -/
theorem needsDrop_not_arena (τ : STy) :
    needsDrop τ = true → arenaStorable τ = false := by
  induction τ with
  | vec _ | inlineBuf _ => intro _; rfl
  | prod a b iha ihb =>
      intro h
      simp only [needsDrop, Bool.or_eq_true] at h
      cases h with
      | inl ha => simp [arenaStorable, iha ha]
      | inr hb => simp [arenaStorable, ihb hb]
  | result a b iha ihb =>
      intro h
      simp only [needsDrop, Bool.or_eq_true] at h
      cases h with
      | inl ha => simp [arenaStorable, iha ha]
      | inr hb => simp [arenaStorable, ihb hb]
  | struct hook f ih =>
      intro h
      cases he : hook.isEmpty with
      | false => simp [arenaStorable, he]
      | true =>
          cases hd : needsDrop f with
          | false => simp [needsDrop, he, hd] at h
          | true => simp [arenaStorable, he, ih hd]
  | enum hook f ih =>
      intro h
      cases he : hook.isEmpty with
      | false => simp [arenaStorable, he]
      | true =>
          cases hd : needsDrop f with
          | false => simp [needsDrop, he, hd] at h
          | true => simp [arenaStorable, he, ih hd]
  | opt t ih =>
      intro h
      simp only [needsDrop] at h
      simp [arenaStorable, ih h]
  | array t ih =>
      intro h
      simp only [needsDrop] at h
      simp [arenaStorable, ih h]
  | phantom t ih =>
      intro h
      simp only [needsDrop] at h
      simp [arenaStorable, ih h]
  | heap _ | heapOpt _ | handleOwn _ | handleOwnOpt _ | borrow _ | borrowMut _
  | bumpArena | fiber | heapDyn | heapFn | string | gc _ | gcOpt _ | gcDyn | gcFn
  | shared _ _ | sharedWeak _ _ | fnTy | param _ => intro _; rfl
  | scalar _ | lit | unit | str | slice _ | mutSlice _ | handle _ | arena _ | arenaMut _
  | arenaStr | gcWeak _ | dyn | mutDyn | raw _ | rawMut _ | alias0 _ | alias1 _ _ =>
      intro h; simp [needsDrop] at h

private theorem arenaStorable_implies_storage5_trivial (τ : STy) :
    arenaStorable τ = true → storage5 (fun _ => .bare) τ = .trivial := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true] at h
      simp [storage5, iha h.1, ihb h.2, Storage5.combine]
  | result a b iha ihb =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true] at h
      simp [storage5, iha h.1, ihb h.2, Storage5.combine]
  | struct hook f ih =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true] at h
      simp [storage5, h.1, ih h.2]
  | enum hook f ih =>
      intro h
      simp only [arenaStorable, Bool.and_eq_true] at h
      simp [storage5, h.1, ih h.2]
  | opt t ih =>
      intro h
      simp only [arenaStorable] at h
      simp [storage5, ih h]
  | array t ih =>
      intro h
      simp only [arenaStorable] at h
      simp [storage5, ih h]
  | phantom t ih =>
      intro h
      simp only [arenaStorable] at h
      simp [storage5, ih h]
  | scalar _ | lit | arena _ | arenaMut _ | arenaStr | handle _ | gcWeak _ | raw _ | rawMut _ =>
      intro _; rfl
  | unit | str | string | slice _ | mutSlice _ | vec _ | inlineBuf _ | heap _ | heapOpt _
  | handleOwn _ | handleOwnOpt _ | borrow _ | borrowMut _ | bumpArena
  | gc _ | gcOpt _ | dyn | mutDyn | fnTy | heapDyn | heapFn | gcDyn | gcFn
  | shared _ _ | sharedWeak _ _ | fiber | param _ | alias0 _ | alias1 _ _ =>
      intro h; simp [arenaStorable] at h

private theorem ffiSafe_implies_storage5_trivial (τ : STy) :
    ffiSafe τ = true → storage5 (fun _ => .bare) τ = .trivial := by
  induction τ with
  | scalar k => cases k <;> intro h <;> simp [ffiSafe, storage5] at h ⊢
  | raw _ | rawMut _ => intro _; rfl
  | array t ih => intro h; simp only [ffiSafe] at h; simp [storage5, ih h]
  | opt t _ =>
      cases t with
      | raw _ | rawMut _ => intro _; rfl
      | _ => intro h; simp [ffiSafe] at h
  | _ => intro h; simp [ffiSafe] at h

private theorem ffiSafe_implies_treeOnly_false (τ : STy) :
    ffiSafe τ = true → treeOnly τ = false := by
  induction τ with
  | scalar k => cases k <;> intro h <;> simp [ffiSafe, treeOnly] at h ⊢
  | raw _ | rawMut _ => intro _; rfl
  | array t ih => intro h; simp only [ffiSafe] at h; simp [treeOnly, ih h]
  | opt t _ =>
      cases t with
      | raw _ | rawMut _ => intro _; rfl
      | _ => intro h; simp [ffiSafe] at h
  | _ => intro h; simp [ffiSafe] at h

/-- next/04 §6.2 第 39 条：`ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`。 -/
theorem arenaStorable_implies_trivialCopy (τ : STy) :
    arenaStorable τ = true → isTrivialCopy τ = true := by
  intro ha
  simp [isTrivialCopy, arenaStorable_implies_storage5_trivial τ ha]

theorem handleOwn_row (t : STy) :
    isUniqueMove (.handleOwn t) = true ∧ needsDrop (.handleOwn t) = true ∧
    isView (.handleOwn t) = false ∧ treeOnly (.handleOwn t) = false ∧
    domainBound (.handleOwn t) = true ∧ arenaStorable (.handleOwn t) = false ∧
    mayContainStrongGc (.handleOwn t) = false ∧ send (.handleOwn t) = false ∧
    sync (.handleOwn t) = false := by
  refine ⟨rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl⟩

theorem handle_row (t : STy) :
    isTrivialCopy (.handle t) = true ∧ needsDrop (.handle t) = false ∧
    isView (.handle t) = false ∧ treeOnly (.handle t) = false ∧
    domainBound (.handle t) = true ∧ arenaStorable (.handle t) = true ∧
    mayContainStrongGc (.handle t) = false ∧ send (.handle t) = false ∧
    sync (.handle t) = false := by
  refine ⟨rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl⟩

/-- P-38 `mut []T` 行：在既有 15 槽位上与 `[]T` 完全一致，仅 `isExclusiveView` 为 `true`。 -/
theorem mutSlice_row (t : STy) :
    isView (.mutSlice t) = true ∧ isExclusiveView (.mutSlice t) = true ∧
    treeOnly (.mutSlice t) = treeOnly t ∧ domainBound (.mutSlice t) = domainBound t ∧
    mayContainStrongGc (.mutSlice t) = mayContainStrongGc t ∧
    needsDrop (.mutSlice t) = false ∧ arenaStorable (.mutSlice t) = false ∧
    send (.mutSlice t) = false ∧ sync (.mutSlice t) = false := by
  refine ⟨rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl⟩

/-- P-38 `mut dyn Trait` 行：在既有 15 槽位上与 `dyn Trait` 完全一致，仅 `isExclusiveView` 为 `true`。 -/
theorem mutDyn_row :
    isView .mutDyn = true ∧ isExclusiveView .mutDyn = true ∧
    treeOnly .mutDyn = true ∧ domainBound .mutDyn = true ∧
    mayContainStrongGc .mutDyn = true ∧ needsDrop .mutDyn = false ∧
    arenaStorable .mutDyn = false ∧ send .mutDyn = false ∧ sync .mutDyn = false := by
  refine ⟨rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl⟩

/-- P-38：独占视图不可存入 `arena`（`IsExclusiveView → ¬ArenaStorable`）。 -/
theorem exclusiveView_not_arena (τ : STy) :
    isExclusiveView τ = true → arenaStorable τ = false := by
  induction τ with
  | mutSlice _ | mutDyn | vec _ | inlineBuf _ => intro _; rfl
  | prod a b iha ihb | result a b iha ihb =>
      intro h
      simp only [isExclusiveView, arenaStorable, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct hook f ih | enum hook f ih =>
      intro h
      simp only [isExclusiveView] at h
      simp [arenaStorable, ih h]
  | opt t ih | array t ih =>
      intro h
      simp only [isExclusiveView] at h
      simp [arenaStorable, ih h]
  | _ => intro h; simp [isExclusiveView] at h

/-- 现行规范（含 P-07 §3.3.3 裁撤冻结 `Vec`）K-2 六条蕴涵与 `handle(own)` / `handle` 两行。 -/
theorem k2_implications_sound (τ : STy) :
    (isView τ = true → arenaStorable τ = false) ∧
    (treeOnly τ = true → send τ = false) ∧
    (arenaStorable τ = true → mayContainStrongGc τ = false) ∧
    (domainBound τ = true → send τ = false) ∧
    (needsDrop τ = true → arenaStorable τ = false) ∧
    (arenaStorable τ = true → isTrivialCopy τ = true) ∧
    (∀ t, τ = .handleOwn t →
      isUniqueMove τ = true ∧ needsDrop τ = true ∧ treeOnly τ = false ∧
      arenaStorable τ = false) ∧
    (∀ t, τ = .handle t →
      isTrivialCopy τ = true ∧ needsDrop τ = false ∧ arenaStorable τ = true) := by
  refine ⟨view_not_arena τ, tree_not_send τ, arena_not_gc τ, domain_not_send τ,
    needsDrop_not_arena τ, arenaStorable_implies_trivialCopy τ, ?_, ?_⟩
  · intro t h
    subst h
    exact ⟨(handleOwn_row t).1, (handleOwn_row t).2.1, (handleOwn_row t).2.2.2.1,
      (handleOwn_row t).2.2.2.2.2.1⟩
  · intro t h
    subst h
    exact ⟨(handle_row t).1, (handle_row t).2.1, (handle_row t).2.2.2.2.2.1⟩

theorem vec_i64_not_arenaStorable :
    needsDrop (.vec (.scalar .i64)) = true ∧
    arenaStorable (.vec (.scalar .i64)) = false :=
  ⟨rfl, rfl⟩

theorem ownership_disjoint (τ : STy) :
    ¬(isUniqueMove τ = true ∧ isSharedValue τ = true) := by
  intro h
  cases hs : storage5 (fun _ => .bare) τ <;> simp [isUniqueMove, isSharedValue, hs] at h

/-! ### 代入、别名展开、组合矩阵 -/

def subst (σ : Nat → STy) : STy → STy
  | .param i => σ i
  | .prod a b => .prod (subst σ a) (subst σ b)
  | .result a b => .result (subst σ a) (subst σ b)
  | .struct h f => .struct h (subst σ f)
  | .enum h f => .enum h (subst σ f)
  | .slice t => .slice (subst σ t)
  | .mutSlice t => .mutSlice (subst σ t)
  | .opt t => .opt (subst σ t)
  | .array t => .array (subst σ t)
  | .vec t => .vec (subst σ t)
  | .inlineBuf t => .inlineBuf (subst σ t)
  | .heap t => .heap (subst σ t)
  | .heapOpt t => .heapOpt (subst σ t)
  | .handleOwn t => .handleOwn (subst σ t)
  | .handleOwnOpt t => .handleOwnOpt (subst σ t)
  | .handle t => .handle (subst σ t)
  | .borrow t => .borrow (subst σ t)
  | .borrowMut t => .borrowMut (subst σ t)
  | .arena t => .arena (subst σ t)
  | .arenaMut t => .arenaMut (subst σ t)
  | .gc t => .gc (subst σ t)
  | .gcOpt t => .gcOpt (subst σ t)
  | .gcWeak t => .gcWeak (subst σ t)
  | .raw t => .raw (subst σ t)
  | .rawMut t => .rawMut (subst σ t)
  | .phantom t => .phantom (subst σ t)
  | .shared m t => .shared m (subst σ t)
  | .sharedWeak m t => .sharedWeak m (subst σ t)
  | .alias1 id arg => .alias1 id (subst σ arg)
  | t => t

/-- 单层别名。`nullary` 体须无别名且无参数；`unary` 体须无别名且只含 0 号参数。
    链式别名先展平后再送入（边界 B-F1-1）。 -/
structure AliasEnv where
  nullary : Nat → Option STy
  unary : Nat → Option STy

def envOk (env : AliasEnv) : Prop :=
  (∀ id body, env.nullary id = some body → aliasFree body = true ∧ paramFree body = true) ∧
  (∀ id body, env.unary id = some body → aliasFree body = true ∧ onlyParam0 body = true)

def unfold (env : AliasEnv) : STy → STy
  | .alias0 id =>
      match env.nullary id with
      | some body => body
      | none => .alias0 id
  | .alias1 id arg =>
      match env.unary id with
      | some body =>
          subst (fun i => if i = 0 then unfold env arg else .param i) body
      | none => .alias1 id (unfold env arg)
  | .prod a b => .prod (unfold env a) (unfold env b)
  | .result a b => .result (unfold env a) (unfold env b)
  | .struct h f => .struct h (unfold env f)
  | .enum h f => .enum h (unfold env f)
  | .slice t => .slice (unfold env t)
  | .mutSlice t => .mutSlice (unfold env t)
  | .opt t => .opt (unfold env t)
  | .array t => .array (unfold env t)
  | .vec t => .vec (unfold env t)
  | .inlineBuf t => .inlineBuf (unfold env t)
  | .heap t => .heap (unfold env t)
  | .heapOpt t => .heapOpt (unfold env t)
  | .handleOwn t => .handleOwn (unfold env t)
  | .handleOwnOpt t => .handleOwnOpt (unfold env t)
  | .handle t => .handle (unfold env t)
  | .borrow t => .borrow (unfold env t)
  | .borrowMut t => .borrowMut (unfold env t)
  | .arena t => .arena (unfold env t)
  | .arenaMut t => .arenaMut (unfold env t)
  | .gc t => .gc (unfold env t)
  | .gcOpt t => .gcOpt (unfold env t)
  | .gcWeak t => .gcWeak (unfold env t)
  | .raw t => .raw (unfold env t)
  | .rawMut t => .rawMut (unfold env t)
  | .phantom t => .phantom (unfold env t)
  | .shared m t => .shared m (unfold env t)
  | .sharedWeak m t => .sharedWeak m (unfold env t)
  | t => t

inductive PDiag where
  | E0202 | E0203 | E0211 | E0221 | E0227 | E0106
  | E0301 | E0302 | E0304 | E0305 | E0323 | E0326 | E0327 | E0331 | E0335 | E0339 | E0353
  | E0515 | E0516 | E0704
  | gapAtomicScalar
  deriving DecidableEq, Repr, Inhabited

inductive CheckPhase where
  | source
  | inst
  deriving DecidableEq, Repr, Inhabited

def nestDiag : CheckPhase → PDiag
  | .source => .E0304
  | .inst => .E0305

/-- S2.4-0 Q5：`gc(weak)? T` 源码与非泛型别名展开报 `E0353`，无约束泛型外层 `T?` 代入报 `E0305`。 -/
def gcWeakOptDiag : CheckPhase → PDiag
  | .source => .E0353
  | .inst => .E0305

/-- P-33 Q4-A1：通用视图载荷源码期报 `E0203`，无约束泛型实例化代入报 `E0305`。 -/
def viewDiag : CheckPhase → PDiag
  | .source => .E0203
  | .inst => .E0305

/-- P-33 Q4-A1 + 用户裁定 Q1=A：`arena` / `arena(mut)` 源码期非 `str`/非 `[]T` 视图载荷报 `E0327`（`ArenaStorable` 契约），无约束泛型实例化代入报 `E0305`（`Boxable` 边界）。 -/
def arenaViewDiag : CheckPhase → PDiag
  | .source => .E0327
  | .inst => .E0305

/-- `arena(mut) str` 源码期报 `E0323`，无约束泛型实例化代入 `AliasArenaMut1<str>` 报 `E0305`。 -/
def arenaMutStrDiag : CheckPhase → PDiag
  | .source => .E0323
  | .inst => .E0305

/-- 外层 `?` 源码期专用码与泛型实例化 `E0305`（P-33 Q4-A1）。 -/
def optDynDiag : CheckPhase → PDiag
  | .source => .E0302
  | .inst => .E0305

def optHandleDiag : CheckPhase → PDiag
  | .source => .E0301
  | .inst => .E0305

def optArenaDiag : CheckPhase → PDiag
  | .source => .E0331
  | .inst => .E0305

def isPlainOpt : STy → Bool
  | .opt _ => true
  | _ => false

def isResult : STy → Bool
  | .result _ _ => true
  | _ => false

def isOptDyn : STy → Bool
  | .opt .dyn | .opt .mutDyn => true
  | _ => false

def isRefCtor : STy → Bool
  | .heap _ | .heapOpt _ | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn
  | .heapDyn | .heapFn | .raw _ | .rawMut _ | .arena _ | .arenaMut _ | .arenaStr
  | .handle _ | .handleOwn _ | .handleOwnOpt _ | .borrow _ | .borrowMut _
  | .shared _ _ | .sharedWeak _ _ => true
  | _ => false

/-- P-33 内建自动标记特征：`NonView`（¬IsView）与 `Boxable: NonView`（¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable ∧ ¬Result）。 -/
def nonView (t : STy) : Bool := !isView t

def boxable (t : STy) : Bool :=
  !isView t && !isRefCtor t && !isPlainOpt t && !isResult t

theorem boxable_implies_nonView (τ : STy) : boxable τ = true → nonView τ = true := by
  intro h
  simp only [boxable, nonView, Bool.and_eq_true] at h ⊢
  exact h.1.1.1

def isContainer : STy → Bool
  | .vec _ | .inlineBuf _ | .string => true
  | _ => false

inductive InnerKind where
  | view | dyn | fn | container | ref | nullable | value
  deriving DecidableEq, Repr

def innerKind : STy → InnerKind
  | .str | .slice _ | .mutSlice _ => .view
  | .dyn | .mutDyn => .dyn
  | .fnTy => .fn
  | .vec _ | .inlineBuf _ | .string => .container
  | t =>
      if isRefCtor t then .ref
      else if isPlainOpt t then .nullable
      else if isView t then .view
      else .value

def allowsDynFn (ctor : String) : Bool :=
  ctor == "heap" || ctor == "gc"

/-- `D126` ①（2026-11-17）：`handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)`
    外层下 `dyn P` 与 `fn` 在源码阶段按视图列同报 `E0203`，泛型实例化阶段保持 `E0305`。 -/
def dynFnAsViewCtor (ctor : String) : Bool :=
  ctor == "handle" || ctor == "handleOwn" || ctor == "borrow" || ctor == "borrowMut"

/-- next/02 §5.1：`atomic` 仅标量；`mutex` 要 `Send`；`readonly` / `rwlock` 要 `Send ∧ Sync`。 -/
def sharedPayloadOk (m : SharedMode) (t : STy) : Bool :=
  match m with
  | .atomic => isScalar t
  | .mutex => send t
  | .readonly | .rwlock => send t && sync t

def cell (phase : CheckPhase) (ctor : String) (inner : STy)
    (mode : Option SharedMode := none) : Option PDiag :=
  let nest := nestDiag phase
  let sharedHere : Option PDiag :=
    match mode with
    | some m => if sharedPayloadOk m inner then none else some .E0704
    | none => if send inner && sync inner then none else some .E0704
  match innerKind inner with
  | .view =>
      if ctor == "shared" || ctor == "sharedWeak" then some .E0704
      else if ctor == "arena" then
        match inner with
        | .slice u => if arenaStorable u then none else some .E0327
        | _ => some (arenaViewDiag phase)
      else if ctor == "arenaMut" then
        match inner with
        | .slice u => if arenaStorable u then none else some .E0327
        | .str => some (arenaMutStrDiag phase)
        | _ => some (arenaViewDiag phase)
      else some (viewDiag phase)
  | .dyn =>
      if allowsDynFn ctor then none
      else if dynFnAsViewCtor ctor then some (viewDiag phase)
      else some nest
  | .fn =>
      if allowsDynFn ctor then none
      else if dynFnAsViewCtor ctor then some (viewDiag phase)
      else some nest
  | .ref =>
      if ctor == "raw" || ctor == "rawMut" then none
      else some nest
  | .nullable =>
      if isOptDyn inner || ctor == "shared" || ctor == "sharedWeak" || ctor == "raw" || ctor == "rawMut" then none
      else some nest
  | .container =>
      if ctor == "arena" || ctor == "arenaMut" then some .E0327
      else if ctor == "shared" || ctor == "sharedWeak" then
        match inner with
        | .string => sharedHere
        | .vec u | .inlineBuf u =>
            match mode with
            | some m => if sharedPayloadOk m u then none else some .E0704
            | none => if send u && sync u then none else some .E0704
        | _ => some .E0704
      else none
  | .value =>
      if ctor == "arena" || ctor == "arenaMut" then
        if arenaStorable inner then none else some .E0327
      else if ctor == "shared" || ctor == "sharedWeak" then sharedHere
      else none

/-- 外层 `?`。合法：`heap`、`gc`、`handle(own)`、`raw`、`heap dyn`/`heap fn`/`gc dyn`/`gc fn`（`F1-B3`）
    以及括号显式嵌套可空 `(T?)?` / `(heap? T)?` / `(gc? T)?` / `(handle(own)? T)?`（`F1-B4`，P-27 / D26）。
    `dyn P?` 源码期报 `E0302`（next/00 §1.7 `E0302`），无约束泛型实例化代入报 `E0305`（`F1-B6`）。
    `handle?` / `arena?` / `gc(weak)?` 源码期分别报 `E0301` / `E0331` / `E0353`，无约束泛型代入统一报 `E0305`。 -/
def optOuter (phase : CheckPhase) (inner : STy) : Option PDiag :=
  match inner with
  | .dyn | .mutDyn => some (optDynDiag phase)
  | .opt _ | .heapOpt _ | .gcOpt _ | .handleOwnOpt _ => none
  | .heap _ | .gc _ | .handleOwn _ | .raw _ | .rawMut _ | .heapDyn | .heapFn | .gcDyn | .gcFn => none
  | .handle _ => some (optHandleDiag phase)
  | .gcWeak _ => some (gcWeakOptDiag phase)
  | .arena _ | .arenaMut _ | .arenaStr => some (optArenaDiag phase)
  | .borrow _ | .borrowMut _ => some (nestDiag phase)
  | t => if isRefCtor t then some (nestDiag phase) else none

def checkNF (phase : CheckPhase) : STy → Option PDiag
  | .opt t => optOuter phase t <|> checkNF phase t
  | .heap t => cell phase "heap" t <|> checkNF phase t
  | .heapOpt t => cell phase "heap" t <|> checkNF phase t
  | .gc t => cell phase "gc" t <|> checkNF phase t
  | .gcOpt t => cell phase "gc" t <|> checkNF phase t
  | .gcWeak t => cell phase "gcWeak" t <|> checkNF phase t
  | .raw t => cell phase "raw" t <|> checkNF phase t
  | .rawMut t => cell phase "rawMut" t <|> checkNF phase t
  | .phantom t => checkNF phase t
  | .arena t => cell phase "arena" t <|> checkNF phase t
  | .arenaMut t => cell phase "arenaMut" t <|> checkNF phase t
  | .handle t => cell phase "handle" t <|> checkNF phase t
  | .handleOwn t => cell phase "handleOwn" t <|> checkNF phase t
  | .handleOwnOpt t => cell phase "handleOwn" t <|> checkNF phase t
  | .borrow t => cell phase "borrow" t <|> checkNF phase t
  | .borrowMut t => cell phase "borrowMut" t <|> checkNF phase t
  | .shared m t =>
      (if m == .atomic && !isScalar t && !isOptDyn t then some .gapAtomicScalar
       else cell phase "shared" t (some m))
        <|> checkNF phase t
  | .sharedWeak m t =>
      (if m == .atomic && !isScalar t && !isOptDyn t then some .gapAtomicScalar
       else cell phase "sharedWeak" t (some m))
        <|> checkNF phase t
  | .prod a b => checkNF phase a <|> checkNF phase b
  | .result a b => checkNF phase a <|> checkNF phase b
  | .struct _ f => checkNF phase f
  | .enum _ f => checkNF phase f
  | .slice t => checkNF phase t
  | .mutSlice t => checkNF phase t
  | .array t => checkNF phase t
  | .vec t => checkNF phase t
  | .inlineBuf t => checkNF phase t
  | .alias1 _ arg => checkNF phase arg
  | _ => none

def check (phase : CheckPhase) (env : AliasEnv) (t : STy) : Option PDiag :=
  checkNF phase (unfold env t)

def emptyEnv : AliasEnv :=
  { nullary := fun _ => none, unary := fun _ => none }

theorem subst_subst_closed (body : STy) (hf : aliasFree body = true)
    (arg : STy) (ρ : Nat → STy) :
    subst ρ (subst (fun i => if i = 0 then arg else .param i) body) =
      subst (fun i => if i = 0 then subst ρ arg else ρ i) body := by
  induction body with
  | param i =>
      cases i with
      | zero => simp [subst]
      | succ n => simp [subst]
  | prod a b iha ihb =>
      simp only [aliasFree, Bool.and_eq_true] at hf
      simp [subst, iha hf.1, ihb hf.2]
  | result a b iha ihb =>
      simp only [aliasFree, Bool.and_eq_true] at hf
      simp [subst, iha hf.1, ihb hf.2]
  | struct hook f ih =>
      simp only [aliasFree] at hf
      simp [subst, ih hf]
  | enum hook f ih =>
      simp only [aliasFree] at hf
      simp [subst, ih hf]
  | slice t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | mutSlice t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | opt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | array t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | vec t ih | inlineBuf t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | heap t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | heapOpt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | handleOwn t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | handleOwnOpt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | handle t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | borrow t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | borrowMut t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | arena t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | arenaMut t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | gc t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | gcOpt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | gcWeak t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | raw t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | rawMut t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | phantom t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | shared m t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | sharedWeak m t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | alias1 _ _ => simp [aliasFree] at hf
  | alias0 _ => simp [aliasFree] at hf
  | scalar _ => simp [subst]
  | lit => simp [subst]
  | unit => simp [subst]
  | str => simp [subst]
  | string => simp [subst]
  | arenaStr => simp [subst]
  | bumpArena => simp [subst]
  | dyn => simp [subst]
  | mutDyn => simp [subst]
  | fnTy => simp [subst]
  | heapDyn => simp [subst]
  | heapFn => simp [subst]
  | gcDyn => simp [subst]
  | gcFn => simp [subst]
  | fiber => simp [subst]

theorem subst_id_paramFree (σ : Nat → STy) (body : STy) (hf : paramFree body = true) :
    subst σ body = body := by
  induction body <;> simp_all [paramFree, subst, Bool.and_eq_true]

theorem subst_agree (body : STy) (h0 : onlyParam0 body = true)
    (σ1 σ2 : Nat → STy) (hagree : σ1 0 = σ2 0) :
    subst σ1 body = subst σ2 body := by
  induction body with
  | param i =>
      simp only [onlyParam0] at h0
      have hi : i = 0 := Nat.eq_of_beq_eq_true h0
      subst hi
      simp [subst, hagree]
  | prod a b iha ihb =>
      simp only [onlyParam0, Bool.and_eq_true] at h0
      simp [subst, iha h0.1, ihb h0.2]
  | result a b iha ihb =>
      simp only [onlyParam0, Bool.and_eq_true] at h0
      simp [subst, iha h0.1, ihb h0.2]
  | struct _ f ih =>
      simp only [onlyParam0] at h0
      simp [subst, ih h0]
  | enum _ f ih =>
      simp only [onlyParam0] at h0
      simp [subst, ih h0]
  | slice t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | mutSlice t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | opt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | array t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | vec t ih | inlineBuf t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | heap t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | heapOpt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | handleOwn t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | handleOwnOpt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | handle t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | borrow t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | borrowMut t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | arena t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | arenaMut t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | gc t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | gcOpt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | gcWeak t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | raw t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | rawMut t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | phantom t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | shared _ t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | sharedWeak _ t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | alias1 _ t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | alias0 _ => simp [subst]
  | scalar _ => simp [subst]
  | lit => simp [subst]
  | unit => simp [subst]
  | str => simp [subst]
  | string => simp [subst]
  | arenaStr => simp [subst]
  | bumpArena => simp [subst]
  | dyn => simp [subst]
  | mutDyn => simp [subst]
  | fnTy => simp [subst]
  | heapDyn => simp [subst]
  | heapFn => simp [subst]
  | gcDyn => simp [subst]
  | gcFn => simp [subst]
  | fiber => simp [subst]

theorem unfold_subst_comm (env : AliasEnv) (hEnv : envOk env)
    (σ : Nat → STy) (τ : STy) :
    unfold env (subst σ τ) = subst (fun i => unfold env (σ i)) (unfold env τ) := by
  induction τ with
  | param i => simp [subst, unfold]
  | alias0 id =>
      cases h : env.nullary id with
      | none => simp [subst, unfold, h]
      | some body =>
          have hf := hEnv.1 id body h
          have hL : unfold env (subst σ (.alias0 id)) = body := by simp [subst, unfold, h]
          have hR : subst (fun i => unfold env (σ i)) (unfold env (.alias0 id)) =
              subst (fun i => unfold env (σ i)) body := by simp [unfold, h]
          rw [hL, hR]
          exact (subst_id_paramFree (fun i => unfold env (σ i)) body hf.2).symm
  | alias1 id arg ih =>
      cases h : env.unary id with
      | none => simp [subst, unfold, h, ih]
      | some body =>
          have hf := hEnv.2 id body h
          have hL : unfold env (subst σ (.alias1 id arg)) =
              subst (fun i => if i = 0 then unfold env (subst σ arg) else .param i) body := by
            simp [subst, unfold, h]
          have hR : subst (fun i => unfold env (σ i)) (unfold env (.alias1 id arg)) =
              subst (fun i => unfold env (σ i))
                (subst (fun i => if i = 0 then unfold env arg else .param i) body) := by
            simp [unfold, h]
          rw [hL, hR]
          rw [subst_subst_closed body hf.1 (unfold env arg) (fun i => unfold env (σ i))]
          rw [← ih]
          exact subst_agree body hf.2
            (fun i => if i = 0 then unfold env (subst σ arg) else .param i)
            (fun i => if i = 0 then unfold env (subst σ arg) else unfold env (σ i))
            rfl
  | prod a b iha ihb => simp [subst, unfold, iha, ihb]
  | result a b iha ihb => simp [subst, unfold, iha, ihb]
  | struct hook f ih => simp [subst, unfold, ih]
  | enum hook f ih => simp [subst, unfold, ih]
  | slice t ih => simp [subst, unfold, ih]
  | mutSlice t ih => simp [subst, unfold, ih]
  | opt t ih => simp [subst, unfold, ih]
  | array t ih => simp [subst, unfold, ih]
  | vec t ih | inlineBuf t ih => simp [subst, unfold, ih]
  | heap t ih => simp [subst, unfold, ih]
  | heapOpt t ih => simp [subst, unfold, ih]
  | handleOwn t ih => simp [subst, unfold, ih]
  | handleOwnOpt t ih => simp [subst, unfold, ih]
  | handle t ih => simp [subst, unfold, ih]
  | borrow t ih => simp [subst, unfold, ih]
  | borrowMut t ih => simp [subst, unfold, ih]
  | arena t ih => simp [subst, unfold, ih]
  | arenaMut t ih => simp [subst, unfold, ih]
  | gc t ih => simp [subst, unfold, ih]
  | gcOpt t ih => simp [subst, unfold, ih]
  | gcWeak t ih => simp [subst, unfold, ih]
  | raw t ih => simp [subst, unfold, ih]
  | rawMut t ih => simp [subst, unfold, ih]
  | phantom t ih => simp [subst, unfold, ih]
  | shared m t ih => simp [subst, unfold, ih]
  | sharedWeak m t ih => simp [subst, unfold, ih]
  | scalar _ => simp [subst, unfold]
  | lit => simp [subst, unfold]
  | unit => simp [subst, unfold]
  | str => simp [subst, unfold]
  | string => simp [subst, unfold]
  | arenaStr => simp [subst, unfold]
  | bumpArena => simp [subst, unfold]
  | dyn => simp [subst, unfold]
  | mutDyn => simp [subst, unfold]
  | fnTy => simp [subst, unfold]
  | heapDyn => simp [subst, unfold]
  | heapFn => simp [subst, unfold]
  | gcDyn => simp [subst, unfold]
  | gcFn => simp [subst, unfold]
  | fiber => simp [subst, unfold]

/-- 别名展开与泛型代入交换后，组合矩阵结论相同（P20-R1 / R6 / R11）。 -/
theorem alias_subst_commutes_combination_check
    (env : AliasEnv) (hEnv : envOk env) (phase : CheckPhase) (σ : Nat → STy) (τ : STy) :
    checkNF phase (unfold env (subst σ τ)) =
      checkNF phase (subst (fun i => unfold env (σ i)) (unfold env τ)) :=
  congrArg (checkNF phase) (unfold_subst_comm env hEnv σ τ)

/-! ### 组合矩阵的独立规约、完备性与诊断码精确性（next/00 §1.7.1、P20-R1 / R2 / R6 / R11） -/

private theorem orElse_eq_none {a b : Option PDiag} (h : (a <|> b) = none) :
    a = none ∧ b = none := by
  cases a with
  | some _ => cases h
  | none => exact ⟨rfl, h⟩

private theorem orElse_eq_some {a b : Option PDiag} {d : PDiag} (h : (a <|> b) = some d) :
    a = some d ∨ (a = none ∧ b = some d) := by
  cases a with
  | some _ => cases h; exact Or.inl rfl
  | none => exact Or.inr ⟨rfl, h⟩

/-- 类型语法树的自反传递子项关系（含 `result` 与 `alias1` 实参）。 -/
inductive Subterm : STy → STy → Prop where
  | refl (t : STy) : Subterm t t
  | slice {s t : STy} : Subterm s t → Subterm s (.slice t)
  | mutSlice {s t : STy} : Subterm s t → Subterm s (.mutSlice t)
  | opt {s t : STy} : Subterm s t → Subterm s (.opt t)
  | prodL {s a b : STy} : Subterm s a → Subterm s (.prod a b)
  | prodR {s a b : STy} : Subterm s b → Subterm s (.prod a b)
  | resultOk {s ok err : STy} : Subterm s ok → Subterm s (.result ok err)
  | resultErr {s ok err : STy} : Subterm s err → Subterm s (.result ok err)
  | structField {s f : STy} (hook : List Effect) : Subterm s f → Subterm s (.struct hook f)
  | enumPayload {s f : STy} (hook : List Effect) : Subterm s f → Subterm s (.enum hook f)
  | array {s t : STy} : Subterm s t → Subterm s (.array t)
  | vec {s t : STy} : Subterm s t → Subterm s (.vec t)
  | inlineBuf {s t : STy} : Subterm s t → Subterm s (.inlineBuf t)
  | heap {s t : STy} : Subterm s t → Subterm s (.heap t)
  | heapOpt {s t : STy} : Subterm s t → Subterm s (.heapOpt t)
  | handleOwn {s t : STy} : Subterm s t → Subterm s (.handleOwn t)
  | handleOwnOpt {s t : STy} : Subterm s t → Subterm s (.handleOwnOpt t)
  | handle {s t : STy} : Subterm s t → Subterm s (.handle t)
  | borrow {s t : STy} : Subterm s t → Subterm s (.borrow t)
  | borrowMut {s t : STy} : Subterm s t → Subterm s (.borrowMut t)
  | arena {s t : STy} : Subterm s t → Subterm s (.arena t)
  | arenaMut {s t : STy} : Subterm s t → Subterm s (.arenaMut t)
  | gc {s t : STy} : Subterm s t → Subterm s (.gc t)
  | gcOpt {s t : STy} : Subterm s t → Subterm s (.gcOpt t)
  | gcWeak {s t : STy} : Subterm s t → Subterm s (.gcWeak t)
  | raw {s t : STy} : Subterm s t → Subterm s (.raw t)
  | rawMut {s t : STy} : Subterm s t → Subterm s (.rawMut t)
  | phantom {s t : STy} : Subterm s t → Subterm s (.phantom t)
  | shared {s t : STy} (m : SharedMode) : Subterm s t → Subterm s (.shared m t)
  | sharedWeak {s t : STy} (m : SharedMode) : Subterm s t → Subterm s (.sharedWeak m t)
  | alias1Arg {s arg : STy} (id : Nat) : Subterm s arg → Subterm s (.alias1 id arg)

/-- 引用构造器集合（`next/00` §1.7.1 第 1 条，与 `isRefCtor` 独立的归纳枚举）。 -/
inductive RefCtorTy : STy → Prop where
  | heap (t : STy) : RefCtorTy (.heap t)
  | heapOpt (t : STy) : RefCtorTy (.heapOpt t)
  | gc (t : STy) : RefCtorTy (.gc t)
  | gcOpt (t : STy) : RefCtorTy (.gcOpt t)
  | gcWeak (t : STy) : RefCtorTy (.gcWeak t)
  | gcDyn : RefCtorTy .gcDyn
  | gcFn : RefCtorTy .gcFn
  | heapDyn : RefCtorTy .heapDyn
  | heapFn : RefCtorTy .heapFn
  | raw (t : STy) : RefCtorTy (.raw t)
  | rawMut (t : STy) : RefCtorTy (.rawMut t)
  | arena (t : STy) : RefCtorTy (.arena t)
  | arenaMut (t : STy) : RefCtorTy (.arenaMut t)
  | arenaStr : RefCtorTy .arenaStr
  | handle (t : STy) : RefCtorTy (.handle t)
  | handleOwn (t : STy) : RefCtorTy (.handleOwn t)
  | handleOwnOpt (t : STy) : RefCtorTy (.handleOwnOpt t)
  | borrow (t : STy) : RefCtorTy (.borrow t)
  | borrowMut (t : STy) : RefCtorTy (.borrowMut t)
  | shared (m : SharedMode) (t : STy) : RefCtorTy (.shared m t)
  | sharedWeak (m : SharedMode) (t : STy) : RefCtorTy (.sharedWeak m t)

/-- `dyn Trait` 与 `mut dyn Trait` 均属动态特征对象（P-38）。 -/
def IsDynTy (t : STy) : Prop :=
  t = .dyn ∨ t = .mutDyn

/-- 携带视图的非可空、非 `dyn`/`fn` 类型（`next/00` §1.7.1“视图”列及其复合传染）。 -/
def ViewPayload (t : STy) : Prop :=
  isView t = true ∧ ¬ IsDynTy t ∧ t ≠ .fnTy ∧ (∀ u, t ≠ .opt u)

/-- 普通值类型直接内层（非视图、非引用构造器、非 `T?`、非 `Vec`/`String` 容器）。 -/
def ValuePayload (t : STy) : Prop :=
  isView t = false ∧ ¬ RefCtorTy t ∧ (∀ u, t ≠ .opt u) ∧ (∀ u, t ≠ .vec u) ∧ (∀ u, t ≠ .inlineBuf u) ∧ t ≠ .string

/-- 与 `checkNF` / `cell` / `optOuter` 独立的声明式组合矩阵禁止形态规约（附诊断码与条文出处）。 -/
inductive ForbiddenAt (phase : CheckPhase) : STy → PDiag → Prop where
  -- [1] next/00 §1.7 E0302_NULLABLE_DYN：`dyn P?` / `(mut dyn P)?` 源码报 E0302，无约束泛型外层 `T?` 代入报 E0305（F1-B6）
  | opt_dyn {d : STy} :
      IsDynTy d → ForbiddenAt phase (.opt d) (optDynDiag phase)
  -- [3] next/00 §1.7 E0301、P20-R1、F1-B6：弱句柄已内建 null，源码报 E0301，泛型代入报 E0305
  | opt_redundant_handle (u : STy) :
      ForbiddenAt phase (.opt (.handle u)) (optHandleDiag phase)
  -- [4] next/00 §1.7 E0331、next/04 §4.1、P20-R6、F1-B6：不带品牌 arena 指针已内建 null，源码报 E0331，泛型代入报 E0305
  | opt_redundant_arena (u : STy) :
      ForbiddenAt phase (.opt (.arena u)) (optArenaDiag phase)
  | opt_redundant_arenaMut (u : STy) :
      ForbiddenAt phase (.opt (.arenaMut u)) (optArenaDiag phase)
  | opt_redundant_arenaStr :
      ForbiddenAt phase (.opt .arenaStr) (optArenaDiag phase)
  -- [5] P20-R6：禁止可空守卫 `borrow? T`、`borrow(mut)? T`（源码 E0304，实例化 E0305）
  | opt_borrow (u : STy) :
      ForbiddenAt phase (.opt (.borrow u)) (nestDiag phase)
  | opt_borrowMut (u : STy) :
      ForbiddenAt phase (.opt (.borrowMut u)) (nestDiag phase)
  -- [6] P20-R6、S2.4-0 Q5、F1-B3：引用构造器外层 `?` 允许 `heap`/`gc`/`handle(own)`/`raw` 及 `heap dyn`/`heap fn`/`gc dyn`/`gc fn`；`gc(weak)? T` 报 `E0353`/`E0305`，`shared?`/`shared(weak)?` 报 `E0304`/`E0305`
  | opt_gcWeak (u : STy) :
      ForbiddenAt phase (.opt (.gcWeak u)) (gcWeakOptDiag phase)
  | opt_shared (m : SharedMode) (u : STy) :
      ForbiddenAt phase (.opt (.shared m u)) (nestDiag phase)
  | opt_sharedWeak (m : SharedMode) (u : STy) :
      ForbiddenAt phase (.opt (.sharedWeak m u)) (nestDiag phase)
  -- [7] core/03 E0203、next/00 §1.7.1 第 3 列、P-07 §3.3、Q1=A（F1-B5/B6）：
  --     `arena []T`/`arena(mut) []T` 合法（元素非 `ArenaStorable` 报 `E0327`），`arena(mut) str` 源码报 `E0323`/代入报 `E0305`，
  --     `arena`/`arena(mut)` 非切片复合视图载荷源码报 `E0327`/代入报 `E0305`，其余非 `shared` 视图内层源码报 `E0203`/代入报 `E0305`
  | view_in_heap {u : STy} : ViewPayload u → ForbiddenAt phase (.heap u) (viewDiag phase)
  | view_in_heapOpt {u : STy} : ViewPayload u → ForbiddenAt phase (.heapOpt u) (viewDiag phase)
  | view_in_gc {u : STy} : ViewPayload u → ForbiddenAt phase (.gc u) (viewDiag phase)
  | view_in_gcOpt {u : STy} : ViewPayload u → ForbiddenAt phase (.gcOpt u) (viewDiag phase)
  | view_in_gcWeak {u : STy} : ViewPayload u → ForbiddenAt phase (.gcWeak u) (viewDiag phase)
  | view_in_raw {u : STy} : ViewPayload u → ForbiddenAt phase (.raw u) (viewDiag phase)
  | view_in_rawMut {u : STy} : ViewPayload u → ForbiddenAt phase (.rawMut u) (viewDiag phase)
  | view_in_arena {u : STy} : ViewPayload u → (∀ w, u ≠ .slice w) → ForbiddenAt phase (.arena u) (arenaViewDiag phase)
  | arena_slice_not_storable {u : STy} : arenaStorable u = false → ForbiddenAt phase (.arena (.slice u)) .E0327
  | view_in_arenaMut {u : STy} : ViewPayload u → (∀ w, u ≠ .slice w) → u ≠ .str → ForbiddenAt phase (.arenaMut u) (arenaViewDiag phase)
  | arenaMut_slice_not_storable {u : STy} : arenaStorable u = false → ForbiddenAt phase (.arenaMut (.slice u)) .E0327
  | arenaMut_str : ForbiddenAt phase (.arenaMut .str) (arenaMutStrDiag phase)
  | view_in_handle {u : STy} : ViewPayload u → ForbiddenAt phase (.handle u) (viewDiag phase)
  | view_in_handleOwn {u : STy} : ViewPayload u → ForbiddenAt phase (.handleOwn u) (viewDiag phase)
  | view_in_handleOwnOpt {u : STy} : ViewPayload u → ForbiddenAt phase (.handleOwnOpt u) (viewDiag phase)
  | view_in_borrow {u : STy} : ViewPayload u → ForbiddenAt phase (.borrow u) (viewDiag phase)
  | view_in_borrowMut {u : STy} : ViewPayload u → ForbiddenAt phase (.borrowMut u) (viewDiag phase)
  -- [8] next/00 §1.7.1 第 4 列（K2）、P20-R2、D126 ①（2026-11-17）：`dyn` / `mut dyn` 仅允许在 `heap`/`gc` 之下；
  --     `handle`/`handle(own)`/`handle(own)?`/`borrow`/`borrow(mut)` 源码报 E0203 / 代入报 E0305，其余报 E0304/E0305
  | dyn_in_gcWeak {d : STy} : IsDynTy d → ForbiddenAt phase (.gcWeak d) (nestDiag phase)
  | dyn_in_raw {d : STy} : IsDynTy d → ForbiddenAt phase (.raw d) (nestDiag phase)
  | dyn_in_rawMut {d : STy} : IsDynTy d → ForbiddenAt phase (.rawMut d) (nestDiag phase)
  | dyn_in_arena {d : STy} : IsDynTy d → ForbiddenAt phase (.arena d) (nestDiag phase)
  | dyn_in_arenaMut {d : STy} : IsDynTy d → ForbiddenAt phase (.arenaMut d) (nestDiag phase)
  | dyn_in_handle {d : STy} : IsDynTy d → ForbiddenAt phase (.handle d) (viewDiag phase)
  | dyn_in_handleOwn {d : STy} : IsDynTy d → ForbiddenAt phase (.handleOwn d) (viewDiag phase)
  | dyn_in_handleOwnOpt {d : STy} : IsDynTy d → ForbiddenAt phase (.handleOwnOpt d) (viewDiag phase)
  | dyn_in_borrow {d : STy} : IsDynTy d → ForbiddenAt phase (.borrow d) (viewDiag phase)
  | dyn_in_borrowMut {d : STy} : IsDynTy d → ForbiddenAt phase (.borrowMut d) (viewDiag phase)
  | dyn_in_shared {m : SharedMode} {d : STy} : m ≠ .atomic → IsDynTy d → ForbiddenAt phase (.shared m d) (nestDiag phase)
  | dyn_in_sharedWeak {m : SharedMode} {d : STy} : m ≠ .atomic → IsDynTy d → ForbiddenAt phase (.sharedWeak m d) (nestDiag phase)
  -- [9] next/00 §1.7.1 第 5 列、P-02 §3.2、P20-R2、D126 ①：`fn` 仅允许在 `heap`/`gc` 之下；
  --     `raw fn`/`raw(mut) fn` 报 `E0304`/`E0305`，`handle`/`handle(own)`/`handle(own)?`/`borrow`/`borrow(mut)` 源码报 E0203 / 代入报 E0305，其余报 E0304/E0305
  | fn_in_raw : ForbiddenAt phase (.raw .fnTy) (nestDiag phase)
  | fn_in_rawMut : ForbiddenAt phase (.rawMut .fnTy) (nestDiag phase)
  | fn_in_gcWeak : ForbiddenAt phase (.gcWeak .fnTy) (nestDiag phase)
  | fn_in_arena : ForbiddenAt phase (.arena .fnTy) (nestDiag phase)
  | fn_in_arenaMut : ForbiddenAt phase (.arenaMut .fnTy) (nestDiag phase)
  | fn_in_handle : ForbiddenAt phase (.handle .fnTy) (viewDiag phase)
  | fn_in_handleOwn : ForbiddenAt phase (.handleOwn .fnTy) (viewDiag phase)
  | fn_in_handleOwnOpt : ForbiddenAt phase (.handleOwnOpt .fnTy) (viewDiag phase)
  | fn_in_borrow : ForbiddenAt phase (.borrow .fnTy) (viewDiag phase)
  | fn_in_borrowMut : ForbiddenAt phase (.borrowMut .fnTy) (viewDiag phase)
  | fn_in_shared {m : SharedMode} : m ≠ .atomic → ForbiddenAt phase (.shared m .fnTy) (nestDiag phase)
  | fn_in_sharedWeak {m : SharedMode} : m ≠ .atomic → ForbiddenAt phase (.sharedWeak m .fnTy) (nestDiag phase)
  -- [10] next/00 §1.7.1 第 1 条第 6 列、P20-R2：引用构造器不得直接嵌套另一引用构造器（E0304/E0305）
  | ref_in_heap {u : STy} : RefCtorTy u → ForbiddenAt phase (.heap u) (nestDiag phase)
  | ref_in_heapOpt {u : STy} : RefCtorTy u → ForbiddenAt phase (.heapOpt u) (nestDiag phase)
  | ref_in_gc {u : STy} : RefCtorTy u → ForbiddenAt phase (.gc u) (nestDiag phase)
  | ref_in_gcOpt {u : STy} : RefCtorTy u → ForbiddenAt phase (.gcOpt u) (nestDiag phase)
  | ref_in_gcWeak {u : STy} : RefCtorTy u → ForbiddenAt phase (.gcWeak u) (nestDiag phase)
  | ref_in_arena {u : STy} : RefCtorTy u → ForbiddenAt phase (.arena u) (nestDiag phase)
  | ref_in_arenaMut {u : STy} : RefCtorTy u → ForbiddenAt phase (.arenaMut u) (nestDiag phase)
  | ref_in_handle {u : STy} : RefCtorTy u → ForbiddenAt phase (.handle u) (nestDiag phase)
  | ref_in_handleOwn {u : STy} : RefCtorTy u → ForbiddenAt phase (.handleOwn u) (nestDiag phase)
  | ref_in_handleOwnOpt {u : STy} : RefCtorTy u → ForbiddenAt phase (.handleOwnOpt u) (nestDiag phase)
  | ref_in_borrow {u : STy} : RefCtorTy u → ForbiddenAt phase (.borrow u) (nestDiag phase)
  | ref_in_borrowMut {u : STy} : RefCtorTy u → ForbiddenAt phase (.borrowMut u) (nestDiag phase)
  | ref_in_shared {m : SharedMode} {u : STy} :
      m ≠ .atomic → RefCtorTy u → ForbiddenAt phase (.shared m u) (nestDiag phase)
  | ref_in_sharedWeak {m : SharedMode} {u : STy} :
      m ≠ .atomic → RefCtorTy u → ForbiddenAt phase (.sharedWeak m u) (nestDiag phase)
  -- [11] next/00 §1.7 / §1.7.1 第 1 条第 7 列（台账 D25）、P-02 §3.2、P20-R1/R2：引用构造器直接内层不得为 `T?`
  --      （内层恰为 `dyn P?` / `(mut dyn P)?` 时归 [1] `opt_dyn` 报 E0302；`shared` 与 `raw`/`raw(mut)` 豁免）
  | opt_in_heap {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.heap (.opt u)) (nestDiag phase)
  | opt_in_heapOpt {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.heapOpt (.opt u)) (nestDiag phase)
  | opt_in_gc {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.gc (.opt u)) (nestDiag phase)
  | opt_in_gcOpt {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.gcOpt (.opt u)) (nestDiag phase)
  | opt_in_gcWeak {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.gcWeak (.opt u)) (nestDiag phase)
  | opt_in_arena {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.arena (.opt u)) (nestDiag phase)
  | opt_in_arenaMut {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.arenaMut (.opt u)) (nestDiag phase)
  | opt_in_handle {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.handle (.opt u)) (nestDiag phase)
  | opt_in_handleOwn {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.handleOwn (.opt u)) (nestDiag phase)
  | opt_in_handleOwnOpt {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.handleOwnOpt (.opt u)) (nestDiag phase)
  | opt_in_borrow {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.borrow (.opt u)) (nestDiag phase)
  | opt_in_borrowMut {u : STy} : ¬ IsDynTy u → ForbiddenAt phase (.borrowMut (.opt u)) (nestDiag phase)
  -- [12] next/00 §1.7.1 第 2 列、P-07 §3.3.3：容器内层规则（`Vec` 冻结已裁撤，`arena`/`arena(mut)` 均报 `E0327`；`raw`/`raw(mut)` 允许任意 NonView）
  | arena_string : ForbiddenAt phase (.arena .string) .E0327
  | arena_vec (u : STy) : ForbiddenAt phase (.arena (.vec u)) .E0327
  | arena_inlineBuf (u : STy) : ForbiddenAt phase (.arena (.inlineBuf u)) .E0327
  | arenaMut_vec (u : STy) : ForbiddenAt phase (.arenaMut (.vec u)) .E0327
  | arenaMut_inlineBuf (u : STy) : ForbiddenAt phase (.arenaMut (.inlineBuf u)) .E0327
  | arenaMut_string : ForbiddenAt phase (.arenaMut .string) .E0327
  -- [13] next/04 §6.2 与 §4.2：P-07 §3.3.3 起 `arena` 与 `arena(mut)` 值内层统一须 `ArenaStorable`（否则 `E0327`）
  | arena_value_not_storable {u : STy} :
      ValuePayload u → arenaStorable u = false → ForbiddenAt phase (.arena u) .E0327
  | arenaMut_value_not_storable {u : STy} :
      ValuePayload u → arenaStorable u = false → ForbiddenAt phase (.arenaMut u) .E0327
  -- [14] next/00 §1.7.1 `shared` 行、next/02 §5.1：`shared(atomic)` 非标量待裁定缺口（gapAtomicScalar；`dyn P?` / `(mut dyn P)?` 归 [1] E0302），其余校验视图与 Send/Sync（E0704）
  | shared_atomic_non_scalar {u : STy} :
      (∀ d, IsDynTy d → u ≠ .opt d) → isScalar u = false → ForbiddenAt phase (.shared .atomic u) .gapAtomicScalar
  | sharedWeak_atomic_non_scalar {u : STy} :
      (∀ d, IsDynTy d → u ≠ .opt d) → isScalar u = false → ForbiddenAt phase (.sharedWeak .atomic u) .gapAtomicScalar
  | view_in_shared {m : SharedMode} {u : STy} :
      m ≠ .atomic → ViewPayload u → ForbiddenAt phase (.shared m u) .E0704
  | view_in_sharedWeak {m : SharedMode} {u : STy} :
      m ≠ .atomic → ViewPayload u → ForbiddenAt phase (.sharedWeak m u) .E0704
  | shared_vec_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → sharedPayloadOk m u = false →
      ForbiddenAt phase (.shared m (.vec u)) .E0704
  | shared_inlineBuf_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → sharedPayloadOk m u = false →
      ForbiddenAt phase (.shared m (.inlineBuf u)) .E0704
  | sharedWeak_vec_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → sharedPayloadOk m u = false →
      ForbiddenAt phase (.sharedWeak m (.vec u)) .E0704
  | sharedWeak_inlineBuf_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → sharedPayloadOk m u = false →
      ForbiddenAt phase (.sharedWeak m (.inlineBuf u)) .E0704
  | shared_value_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → ValuePayload u → sharedPayloadOk m u = false →
      ForbiddenAt phase (.shared m u) .E0704
  | sharedWeak_value_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → ValuePayload u → sharedPayloadOk m u = false →
      ForbiddenAt phase (.sharedWeak m u) .E0704

/-- 阶段无关的禁止形态规约谓词（源码与实例化阶段的禁止集合相同，仅嵌套诊断码区分 E0304/E0305）。 -/
def Forbidden (t : STy) : Prop :=
  ∃ d, ForbiddenAt .source t d

theorem refCtorTy_iff_isRefCtor (t : STy) :
    RefCtorTy t ↔ isRefCtor t = true := by
  cases t <;> simp [isRefCtor] <;>
    first | constructor | (intro h; cases h)

theorem innerKind_eq_ref_iff (t : STy) :
    innerKind t = .ref ↔ RefCtorTy t := by
  rw [refCtorTy_iff_isRefCtor]
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_view_iff (t : STy) :
    innerKind t = .view ↔ ViewPayload t := by
  cases t <;>
    simp [innerKind, ViewPayload, IsDynTy, isRefCtor, isPlainOpt] <;>
    try (simp [isView]) <;>
    try (split <;> simp_all)

theorem innerKind_eq_value_iff (t : STy) :
    innerKind t = .value ↔ ValuePayload t := by
  cases t <;>
    simp [innerKind, ValuePayload, refCtorTy_iff_isRefCtor, isRefCtor, isPlainOpt] <;>
    try (simp [isView]) <;>
    try (split <;> simp_all)

theorem innerKind_eq_dyn_iff (t : STy) :
    innerKind t = .dyn ↔ IsDynTy t := by
  cases t <;> simp [innerKind, IsDynTy, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_fn_iff (t : STy) :
    innerKind t = .fn ↔ t = .fnTy := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_nullable_iff (t : STy) :
    innerKind t = .nullable ↔ ∃ u, t = .opt u := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_container_iff (t : STy) :
    innerKind t = .container ↔ (∃ u, t = .vec u) ∨ (∃ u, t = .inlineBuf u) ∨ t = .string := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

private theorem mode_ne_atomic_beq {m : SharedMode} (hm : m ≠ .atomic) :
    (m == .atomic) = false := by
  cases m <;> simp_all

private theorem isOptDyn_opt_eq_false {u : STy} (hu : ¬ IsDynTy u) :
    isOptDyn (.opt u) = false := by
  cases u <;> simp_all [isOptDyn, IsDynTy]

private theorem isOptDyn_eq_false {t : STy} (ht : ∀ d, IsDynTy d → t ≠ .opt d) :
    isOptDyn t = false := by
  cases t with
  | opt u =>
      exact isOptDyn_opt_eq_false (fun h => ht u h rfl)
  | _ => rfl

theorem forbiddenAt_phase_transfer {p1 p2 : CheckPhase} {t : STy} {d : PDiag}
    (hf : ForbiddenAt p1 t d) :
    ∃ d', ForbiddenAt p2 t d' := by
  cases hf with
  | opt_dyn hd => exact ⟨_, .opt_dyn hd⟩
  | opt_redundant_handle u => exact ⟨_, .opt_redundant_handle u⟩
  | opt_redundant_arena u => exact ⟨_, .opt_redundant_arena u⟩
  | opt_redundant_arenaMut u => exact ⟨_, .opt_redundant_arenaMut u⟩
  | opt_redundant_arenaStr => exact ⟨_, .opt_redundant_arenaStr⟩
  | opt_borrow u => exact ⟨_, .opt_borrow u⟩
  | opt_borrowMut u => exact ⟨_, .opt_borrowMut u⟩
  | opt_gcWeak u => exact ⟨_, .opt_gcWeak u⟩
  | opt_shared m u => exact ⟨_, .opt_shared m u⟩
  | opt_sharedWeak m u => exact ⟨_, .opt_sharedWeak m u⟩
  | view_in_heap h => exact ⟨_, .view_in_heap h⟩
  | view_in_heapOpt h => exact ⟨_, .view_in_heapOpt h⟩
  | view_in_gc h => exact ⟨_, .view_in_gc h⟩
  | view_in_gcOpt h => exact ⟨_, .view_in_gcOpt h⟩
  | view_in_gcWeak h => exact ⟨_, .view_in_gcWeak h⟩
  | view_in_raw h => exact ⟨_, .view_in_raw h⟩
  | view_in_rawMut h => exact ⟨_, .view_in_rawMut h⟩
  | view_in_arena h hns => exact ⟨_, .view_in_arena h hns⟩
  | arena_slice_not_storable h => exact ⟨_, .arena_slice_not_storable h⟩
  | view_in_arenaMut h hns hstr => exact ⟨_, .view_in_arenaMut h hns hstr⟩
  | arenaMut_slice_not_storable h => exact ⟨_, .arenaMut_slice_not_storable h⟩
  | arenaMut_str => exact ⟨_, .arenaMut_str⟩
  | view_in_handle h => exact ⟨_, .view_in_handle h⟩
  | view_in_handleOwn h => exact ⟨_, .view_in_handleOwn h⟩
  | view_in_handleOwnOpt h => exact ⟨_, .view_in_handleOwnOpt h⟩
  | view_in_borrow h => exact ⟨_, .view_in_borrow h⟩
  | view_in_borrowMut h => exact ⟨_, .view_in_borrowMut h⟩
  | dyn_in_gcWeak hd => exact ⟨_, .dyn_in_gcWeak hd⟩
  | dyn_in_raw hd => exact ⟨_, .dyn_in_raw hd⟩
  | dyn_in_rawMut hd => exact ⟨_, .dyn_in_rawMut hd⟩
  | dyn_in_arena hd => exact ⟨_, .dyn_in_arena hd⟩
  | dyn_in_arenaMut hd => exact ⟨_, .dyn_in_arenaMut hd⟩
  | dyn_in_handle hd => exact ⟨_, .dyn_in_handle hd⟩
  | dyn_in_handleOwn hd => exact ⟨_, .dyn_in_handleOwn hd⟩
  | dyn_in_handleOwnOpt hd => exact ⟨_, .dyn_in_handleOwnOpt hd⟩
  | dyn_in_borrow hd => exact ⟨_, .dyn_in_borrow hd⟩
  | dyn_in_borrowMut hd => exact ⟨_, .dyn_in_borrowMut hd⟩
  | dyn_in_shared hm hd => exact ⟨_, .dyn_in_shared hm hd⟩
  | dyn_in_sharedWeak hm hd => exact ⟨_, .dyn_in_sharedWeak hm hd⟩
  | fn_in_raw => exact ⟨_, .fn_in_raw⟩
  | fn_in_rawMut => exact ⟨_, .fn_in_rawMut⟩
  | fn_in_gcWeak => exact ⟨_, .fn_in_gcWeak⟩
  | fn_in_arena => exact ⟨_, .fn_in_arena⟩
  | fn_in_arenaMut => exact ⟨_, .fn_in_arenaMut⟩
  | fn_in_handle => exact ⟨_, .fn_in_handle⟩
  | fn_in_handleOwn => exact ⟨_, .fn_in_handleOwn⟩
  | fn_in_handleOwnOpt => exact ⟨_, .fn_in_handleOwnOpt⟩
  | fn_in_borrow => exact ⟨_, .fn_in_borrow⟩
  | fn_in_borrowMut => exact ⟨_, .fn_in_borrowMut⟩
  | fn_in_shared hm => exact ⟨_, .fn_in_shared hm⟩
  | fn_in_sharedWeak hm => exact ⟨_, .fn_in_sharedWeak hm⟩
  | ref_in_heap h => exact ⟨_, .ref_in_heap h⟩
  | ref_in_heapOpt h => exact ⟨_, .ref_in_heapOpt h⟩
  | ref_in_gc h => exact ⟨_, .ref_in_gc h⟩
  | ref_in_gcOpt h => exact ⟨_, .ref_in_gcOpt h⟩
  | ref_in_gcWeak h => exact ⟨_, .ref_in_gcWeak h⟩
  | ref_in_arena h => exact ⟨_, .ref_in_arena h⟩
  | ref_in_arenaMut h => exact ⟨_, .ref_in_arenaMut h⟩
  | ref_in_handle h => exact ⟨_, .ref_in_handle h⟩
  | ref_in_handleOwn h => exact ⟨_, .ref_in_handleOwn h⟩
  | ref_in_handleOwnOpt h => exact ⟨_, .ref_in_handleOwnOpt h⟩
  | ref_in_borrow h => exact ⟨_, .ref_in_borrow h⟩
  | ref_in_borrowMut h => exact ⟨_, .ref_in_borrowMut h⟩
  | ref_in_shared hm h => exact ⟨_, .ref_in_shared hm h⟩
  | ref_in_sharedWeak hm h => exact ⟨_, .ref_in_sharedWeak hm h⟩
  | opt_in_heap u => exact ⟨_, .opt_in_heap u⟩
  | opt_in_heapOpt u => exact ⟨_, .opt_in_heapOpt u⟩
  | opt_in_gc u => exact ⟨_, .opt_in_gc u⟩
  | opt_in_gcOpt u => exact ⟨_, .opt_in_gcOpt u⟩
  | opt_in_gcWeak u => exact ⟨_, .opt_in_gcWeak u⟩
  | opt_in_arena u => exact ⟨_, .opt_in_arena u⟩
  | opt_in_arenaMut u => exact ⟨_, .opt_in_arenaMut u⟩
  | opt_in_handle u => exact ⟨_, .opt_in_handle u⟩
  | opt_in_handleOwn u => exact ⟨_, .opt_in_handleOwn u⟩
  | opt_in_handleOwnOpt u => exact ⟨_, .opt_in_handleOwnOpt u⟩
  | opt_in_borrow u => exact ⟨_, .opt_in_borrow u⟩
  | opt_in_borrowMut u => exact ⟨_, .opt_in_borrowMut u⟩
  | arena_string => exact ⟨_, .arena_string⟩
  | arena_vec u => exact ⟨_, .arena_vec u⟩
  | arena_inlineBuf u => exact ⟨_, .arena_inlineBuf u⟩
  | arenaMut_vec u => exact ⟨_, .arenaMut_vec u⟩
  | arenaMut_inlineBuf u => exact ⟨_, .arenaMut_inlineBuf u⟩
  | arenaMut_string => exact ⟨_, .arenaMut_string⟩
  | arena_value_not_storable hv ha => exact ⟨_, .arena_value_not_storable hv ha⟩
  | arenaMut_value_not_storable hv ha => exact ⟨_, .arenaMut_value_not_storable hv ha⟩
  | shared_atomic_non_scalar hu hs => exact ⟨_, .shared_atomic_non_scalar hu hs⟩
  | sharedWeak_atomic_non_scalar hu hs => exact ⟨_, .sharedWeak_atomic_non_scalar hu hs⟩
  | view_in_shared hm hv => exact ⟨_, .view_in_shared hm hv⟩
  | view_in_sharedWeak hm hv => exact ⟨_, .view_in_sharedWeak hm hv⟩
  | shared_vec_bad_payload hm hp => exact ⟨_, .shared_vec_bad_payload hm hp⟩
  | shared_inlineBuf_bad_payload hm hp => exact ⟨_, .shared_inlineBuf_bad_payload hm hp⟩
  | sharedWeak_vec_bad_payload hm hp => exact ⟨_, .sharedWeak_vec_bad_payload hm hp⟩
  | sharedWeak_inlineBuf_bad_payload hm hp => exact ⟨_, .sharedWeak_inlineBuf_bad_payload hm hp⟩
  | shared_value_bad_payload hm hv hp => exact ⟨_, .shared_value_bad_payload hm hv hp⟩
  | sharedWeak_value_bad_payload hm hv hp => exact ⟨_, .sharedWeak_value_bad_payload hm hv hp⟩

/-- 组合矩阵完备性（第 1 项核心定理）：若 `checkNF phase t = none`，则 `t` 的任意子项均不落入 `Forbidden`。
    对无别名、无自由参数的正规形（及任意展开后类型）均成立；从 `checkNF` 删掉任一禁止规则将直接破坏本定理。 -/
theorem checkNF_complete_no_forbidden (phase : CheckPhase) (t : STy)
    (hok : checkNF phase t = none) :
    ¬ ∃ s, Subterm s t ∧ Forbidden s := by
  have hroot : ∀ {s : STy} {d : PDiag}, ForbiddenAt phase s d → checkNF phase s = some d := by
    intro s d hf
    cases hf with
    | opt_dyn hd
    | dyn_in_gcWeak hd | dyn_in_raw hd | dyn_in_rawMut hd | dyn_in_arena hd | dyn_in_arenaMut hd
    | dyn_in_handle hd | dyn_in_handleOwn hd | dyn_in_handleOwnOpt hd
    | dyn_in_borrow hd | dyn_in_borrowMut hd =>
        rcases hd with rfl | rfl <;> rfl
    | opt_redundant_handle _ | opt_redundant_arena _
    | opt_redundant_arenaMut _ | opt_redundant_arenaStr | opt_borrow _ | opt_borrowMut _
    | opt_gcWeak _ | opt_shared _ _ | opt_sharedWeak _ _
    | fn_in_raw | fn_in_rawMut | fn_in_gcWeak | fn_in_arena | fn_in_arenaMut
    | fn_in_handle | fn_in_handleOwn | fn_in_handleOwnOpt | fn_in_borrow | fn_in_borrowMut
    | arena_string | arena_vec _ | arena_inlineBuf _
    | arenaMut_vec _ | arenaMut_inlineBuf _ | arenaMut_string | arenaMut_str => rfl
    | arena_slice_not_storable ha | arenaMut_slice_not_storable ha =>
        simp [checkNF, cell, innerKind, ha]
    | opt_in_heap hu | opt_in_heapOpt hu | opt_in_gc hu | opt_in_gcOpt hu
    | opt_in_gcWeak hu | opt_in_arena hu | opt_in_arenaMut hu
    | opt_in_handle hu | opt_in_handleOwn hu | opt_in_handleOwnOpt hu
    | opt_in_borrow hu | opt_in_borrowMut hu =>
        have hod := isOptDyn_opt_eq_false hu
        simp [checkNF, cell, innerKind, isRefCtor, isPlainOpt, hod]
    | view_in_heap hv | view_in_heapOpt hv | view_in_gc hv | view_in_gcOpt hv
    | view_in_gcWeak hv | view_in_raw hv | view_in_rawMut hv
    | view_in_handle hv | view_in_handleOwn hv
    | view_in_handleOwnOpt hv | view_in_borrow hv | view_in_borrowMut hv =>
        have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
        simp [checkNF, cell, hik]
    | @view_in_arena u hv hns =>
        have hik : innerKind u = .view := (innerKind_eq_view_iff u).mpr hv
        cases u with
        | slice w => exact absurd rfl (hns w)
        | _ => simp [checkNF, cell, hik]
    | @view_in_arenaMut u hv hns hstr =>
        have hik : innerKind u = .view := (innerKind_eq_view_iff u).mpr hv
        cases u with
        | slice w => exact absurd rfl (hns w)
        | str => exact absurd rfl hstr
        | _ => simp [checkNF, cell, hik]
    | dyn_in_shared hm hd | dyn_in_sharedWeak hm hd =>
        have hmb := mode_ne_atomic_beq hm
        rcases hd with rfl | rfl <;> simp [checkNF, hmb, cell, innerKind, allowsDynFn, dynFnAsViewCtor]
    | fn_in_shared hm | fn_in_sharedWeak hm =>
        have hmb := mode_ne_atomic_beq hm
        simp [checkNF, hmb, cell, innerKind, allowsDynFn, dynFnAsViewCtor]
    | ref_in_heap hr | ref_in_heapOpt hr | ref_in_gc hr | ref_in_gcOpt hr
    | ref_in_gcWeak hr | ref_in_arena hr | ref_in_arenaMut hr
    | ref_in_handle hr | ref_in_handleOwn hr
    | ref_in_handleOwnOpt hr | ref_in_borrow hr | ref_in_borrowMut hr =>
        have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
        simp [checkNF, cell, hik]
    | ref_in_shared hm hr | ref_in_sharedWeak hm hr =>
        have hmb := mode_ne_atomic_beq hm
        have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
        simp [checkNF, hmb, cell, hik]
    | arena_value_not_storable hval ha | arenaMut_value_not_storable hval ha =>
        have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
        simp [checkNF, cell, hik, ha]
    | shared_atomic_non_scalar hu hs | sharedWeak_atomic_non_scalar hu hs =>
        have hod := isOptDyn_eq_false hu
        simp [checkNF, hs, hod]
    | view_in_shared hm hv | view_in_sharedWeak hm hv =>
        have hmb := mode_ne_atomic_beq hm
        have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
        simp [checkNF, hmb, cell, hik]
    | shared_vec_bad_payload hm hp | shared_inlineBuf_bad_payload hm hp | sharedWeak_vec_bad_payload hm hp | sharedWeak_inlineBuf_bad_payload hm hp =>
        have hmb := mode_ne_atomic_beq hm
        simp [checkNF, hmb, cell, innerKind, hp]
    | shared_value_bad_payload hm hval hp | sharedWeak_value_bad_payload hm hval hp =>
        have hmb := mode_ne_atomic_beq hm
        have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
        simp [checkNF, hmb, cell, hik, hp]
  rintro ⟨s, hsub, d0, hf0⟩
  rcases forbiddenAt_phase_transfer (p2 := phase) hf0 with ⟨d, hf⟩
  have hsub_none : checkNF phase s = none := by
    induction hsub with
    | refl => exact hok
    | slice _ ih => exact ih hok
    | mutSlice _ ih => exact ih hok
    | opt _ ih => exact ih (orElse_eq_none hok).2
    | prodL _ ih => exact ih (orElse_eq_none hok).1
    | prodR _ ih => exact ih (orElse_eq_none hok).2
    | resultOk _ ih => exact ih (orElse_eq_none hok).1
    | resultErr _ ih => exact ih (orElse_eq_none hok).2
    | structField _ _ ih => exact ih hok
    | enumPayload _ _ ih => exact ih hok
    | array _ ih => exact ih hok
    | vec _ ih | inlineBuf _ ih => exact ih hok
    | heap _ ih => exact ih (orElse_eq_none hok).2
    | heapOpt _ ih => exact ih (orElse_eq_none hok).2
    | handleOwn _ ih => exact ih (orElse_eq_none hok).2
    | handleOwnOpt _ ih => exact ih (orElse_eq_none hok).2
    | handle _ ih => exact ih (orElse_eq_none hok).2
    | borrow _ ih => exact ih (orElse_eq_none hok).2
    | borrowMut _ ih => exact ih (orElse_eq_none hok).2
    | arena _ ih => exact ih (orElse_eq_none hok).2
    | arenaMut _ ih => exact ih (orElse_eq_none hok).2
    | gc _ ih => exact ih (orElse_eq_none hok).2
    | gcOpt _ ih => exact ih (orElse_eq_none hok).2
    | gcWeak _ ih => exact ih (orElse_eq_none hok).2
    | raw _ ih => exact ih (orElse_eq_none hok).2
    | rawMut _ ih => exact ih (orElse_eq_none hok).2
    | phantom _ ih => exact ih hok
    | shared _ _ ih => exact ih (orElse_eq_none hok).2
    | sharedWeak _ _ ih => exact ih (orElse_eq_none hok).2
    | alias1Arg _ _ ih => exact ih hok
  have hsome := hroot hf
  rw [hsub_none] at hsome
  cases hsome

/-- 正规形特化版完备性（显式携带 `aliasFree` 与 `paramFree` 前提）。 -/
theorem checkNF_nf_complete (phase : CheckPhase) (t : STy)
    (_hAf : aliasFree t = true) (_hPf : paramFree t = true)
    (hok : checkNF phase t = none) :
    ¬ ∃ s, Subterm s t ∧ Forbidden s :=
  checkNF_complete_no_forbidden phase t hok

/-- 代入 + 别名展开后的组合矩阵完备拦截（P20-R11、`next/00` §1.7.1 第 3 条）：
    利用 `alias_subst_commutes_combination_check`（`unfold_subst_comm`），`check phase env (subst σ τ) = none`
    推出先代入后展开与先展开后代入两种等价归一化结果均不含任何 `Forbidden` 子项。 -/
theorem check_subst_unfold_complete
    (env : AliasEnv) (hEnv : envOk env) (phase : CheckPhase)
    (σ : Nat → STy) (τ : STy)
    (hok : check phase env (subst σ τ) = none) :
    checkNF phase (subst (fun i => unfold env (σ i)) (unfold env τ)) = none ∧
    (¬ ∃ s, Subterm s (unfold env (subst σ τ)) ∧ Forbidden s) ∧
    (¬ ∃ s, Subterm s (subst (fun i => unfold env (σ i)) (unfold env τ)) ∧ Forbidden s) := by
  have hcomm := alias_subst_commutes_combination_check env hEnv phase σ τ
  have hok_unfold : checkNF phase (unfold env (subst σ τ)) = none := hok
  have hok_swapped : checkNF phase (subst (fun i => unfold env (σ i)) (unfold env τ)) = none := by
    rw [← hcomm]; exact hok_unfold
  exact ⟨hok_swapped,
    checkNF_complete_no_forbidden phase _ hok_unfold,
    checkNF_complete_no_forbidden phase _ hok_swapped⟩

/-- 诊断码精确性：每条根部禁止形态 `ForbiddenAt phase t d` 在 `checkNF phase t` 下精确返回 `some d`。 -/
theorem checkNF_diag_exact (phase : CheckPhase) (t : STy) (d : PDiag)
    (hf : ForbiddenAt phase t d) :
    checkNF phase t = some d := by
  cases hf with
  | opt_dyn hd
  | dyn_in_gcWeak hd | dyn_in_raw hd | dyn_in_rawMut hd | dyn_in_arena hd | dyn_in_arenaMut hd
  | dyn_in_handle hd | dyn_in_handleOwn hd | dyn_in_handleOwnOpt hd
  | dyn_in_borrow hd | dyn_in_borrowMut hd =>
      rcases hd with rfl | rfl <;> rfl
  | opt_redundant_handle _ | opt_redundant_arena _
  | opt_redundant_arenaMut _ | opt_redundant_arenaStr | opt_borrow _ | opt_borrowMut _
  | opt_gcWeak _ | opt_shared _ _ | opt_sharedWeak _ _
  | fn_in_raw | fn_in_rawMut | fn_in_gcWeak | fn_in_arena | fn_in_arenaMut
  | fn_in_handle | fn_in_handleOwn | fn_in_handleOwnOpt | fn_in_borrow | fn_in_borrowMut
  | arena_string | arena_vec _ | arena_inlineBuf _
  | arenaMut_vec _ | arenaMut_inlineBuf _ | arenaMut_string | arenaMut_str => rfl
  | arena_slice_not_storable ha | arenaMut_slice_not_storable ha =>
      simp [checkNF, cell, innerKind, ha]
  | opt_in_heap hu | opt_in_heapOpt hu | opt_in_gc hu | opt_in_gcOpt hu
  | opt_in_gcWeak hu | opt_in_arena hu | opt_in_arenaMut hu
  | opt_in_handle hu | opt_in_handleOwn hu | opt_in_handleOwnOpt hu
  | opt_in_borrow hu | opt_in_borrowMut hu =>
      have hod := isOptDyn_opt_eq_false hu
      simp [checkNF, cell, innerKind, isRefCtor, isPlainOpt, hod]
  | view_in_heap hv | view_in_heapOpt hv | view_in_gc hv | view_in_gcOpt hv
  | view_in_gcWeak hv | view_in_raw hv | view_in_rawMut hv
  | view_in_handle hv | view_in_handleOwn hv
  | view_in_handleOwnOpt hv | view_in_borrow hv | view_in_borrowMut hv =>
      have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
      simp [checkNF, cell, hik]
  | @view_in_arena u hv hns =>
      have hik : innerKind u = .view := (innerKind_eq_view_iff u).mpr hv
      cases u with
      | slice w => exact absurd rfl (hns w)
      | _ => simp [checkNF, cell, hik]
  | @view_in_arenaMut u hv hns hstr =>
      have hik : innerKind u = .view := (innerKind_eq_view_iff u).mpr hv
      cases u with
      | slice w => exact absurd rfl (hns w)
      | str => exact absurd rfl hstr
      | _ => simp [checkNF, cell, hik]
  | dyn_in_shared hm hd | dyn_in_sharedWeak hm hd =>
      have hmb := mode_ne_atomic_beq hm
      rcases hd with rfl | rfl <;> simp [checkNF, hmb, cell, innerKind, allowsDynFn, dynFnAsViewCtor]
  | fn_in_shared hm | fn_in_sharedWeak hm =>
      have hmb := mode_ne_atomic_beq hm
      simp [checkNF, hmb, cell, innerKind, allowsDynFn, dynFnAsViewCtor]
  | ref_in_heap hr | ref_in_heapOpt hr | ref_in_gc hr | ref_in_gcOpt hr
  | ref_in_gcWeak hr | ref_in_arena hr | ref_in_arenaMut hr
  | ref_in_handle hr | ref_in_handleOwn hr
  | ref_in_handleOwnOpt hr | ref_in_borrow hr | ref_in_borrowMut hr =>
      have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
      simp [checkNF, cell, hik]
  | ref_in_shared hm hr | ref_in_sharedWeak hm hr =>
      have hmb := mode_ne_atomic_beq hm
      have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
      simp [checkNF, hmb, cell, hik]
  | arena_value_not_storable hval ha | arenaMut_value_not_storable hval ha =>
      have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
      simp [checkNF, cell, hik, ha]
  | shared_atomic_non_scalar hu hs | sharedWeak_atomic_non_scalar hu hs =>
      have hod := isOptDyn_eq_false hu
      simp [checkNF, hs, hod]
  | view_in_shared hm hv | view_in_sharedWeak hm hv =>
      have hmb := mode_ne_atomic_beq hm
      have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
      simp [checkNF, hmb, cell, hik]
  | shared_vec_bad_payload hm hp | shared_inlineBuf_bad_payload hm hp | sharedWeak_vec_bad_payload hm hp | sharedWeak_inlineBuf_bad_payload hm hp =>
      have hmb := mode_ne_atomic_beq hm
      simp [checkNF, hmb, cell, innerKind, hp]
  | shared_value_bad_payload hm hval hp | sharedWeak_value_bad_payload hm hval hp =>
      have hmb := mode_ne_atomic_beq hm
      have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
      simp [checkNF, hmb, cell, hik, hp]

/-- 反向可靠性：`checkNF` 报出的任一诊断都对应某个真实存在的 `ForbiddenAt` 禁止子项。 -/
theorem checkNF_some_has_forbidden (phase : CheckPhase) (t : STy) (d : PDiag)
    (herr : checkNF phase t = some d) :
    ∃ s, Subterm s t ∧ ForbiddenAt phase s d := by
  induction t with
  | scalar _ | lit | unit | str | string | arenaStr | bumpArena
  | dyn | mutDyn | fnTy | heapDyn | heapFn | gcDyn | gcFn | fiber | param _ | alias0 _ =>
      cases herr
  | slice u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .slice hs, hf⟩
  | mutSlice u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .mutSlice hs, hf⟩
  | array u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .array hs, hf⟩
  | vec u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .vec hs, hf⟩
  | inlineBuf u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .inlineBuf hs, hf⟩
  | struct hk f ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .structField hk hs, hf⟩
  | enum hk f ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .enumPayload hk hs, hf⟩
  | alias1 id arg ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .alias1Arg id hs, hf⟩
  | prod a b iha ihb =>
      rcases orElse_eq_some herr with ha | ⟨_, hb⟩
      · rcases iha ha with ⟨s, hs, hf⟩; exact ⟨s, .prodL hs, hf⟩
      · rcases ihb hb with ⟨s, hs, hf⟩; exact ⟨s, .prodR hs, hf⟩
  | result a b iha ihb =>
      rcases orElse_eq_some herr with ha | ⟨_, hb⟩
      · rcases iha ha with ⟨s, hs, hf⟩; exact ⟨s, .resultOk hs, hf⟩
      · rcases ihb hb with ⟨s, hs, hf⟩; exact ⟨s, .resultErr hs, hf⟩
  | opt u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · cases u with
        | dyn => cases hroot; exact ⟨_, .refl _, .opt_dyn (Or.inl rfl)⟩
        | mutDyn => cases hroot; exact ⟨_, .refl _, .opt_dyn (Or.inr rfl)⟩
        | handle v => cases hroot; exact ⟨_, .refl _, .opt_redundant_handle v⟩
        | arena v => cases hroot; exact ⟨_, .refl _, .opt_redundant_arena v⟩
        | arenaMut v => cases hroot; exact ⟨_, .refl _, .opt_redundant_arenaMut v⟩
        | arenaStr => cases hroot; exact ⟨_, .refl _, .opt_redundant_arenaStr⟩
        | borrow v => cases hroot; exact ⟨_, .refl _, .opt_borrow v⟩
        | borrowMut v => cases hroot; exact ⟨_, .refl _, .opt_borrowMut v⟩
        | gcWeak v => cases hroot; exact ⟨_, .refl _, .opt_gcWeak v⟩
        | shared m v => cases hroot; exact ⟨_, .refl _, .opt_shared m v⟩
        | sharedWeak m v => cases hroot; exact ⟨_, .refl _, .opt_sharedWeak m v⟩
        | _ => simp [optOuter, isRefCtor] at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩
        exact ⟨s, .opt hs, hf⟩
  | heap u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_heap ((innerKind_eq_view_iff u).mp hik)⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_heap ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_heap hw⟩
        | dyn | fn | container | value => rw [hik] at hroot; simp [allowsDynFn] at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .heap hs, hf⟩
  | heapOpt u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_heapOpt ((innerKind_eq_view_iff u).mp hik)⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_heapOpt ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_heapOpt hw⟩
        | dyn | fn | container | value => rw [hik] at hroot; simp [allowsDynFn] at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .heapOpt hs, hf⟩
  | gc u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_gc ((innerKind_eq_view_iff u).mp hik)⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_gc ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_gc hw⟩
        | dyn | fn | container | value => rw [hik] at hroot; simp [allowsDynFn] at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .gc hs, hf⟩
  | gcOpt u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_gcOpt ((innerKind_eq_view_iff u).mp hik)⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_gcOpt ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_gcOpt hw⟩
        | dyn | fn | container | value => rw [hik] at hroot; simp [allowsDynFn] at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .gcOpt hs, hf⟩
  | gcWeak u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_gcWeak ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_gcWeak ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_gcWeak⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_gcWeak ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_gcWeak hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .gcWeak hs, hf⟩
  | raw u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_raw ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_raw ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_raw⟩
        | ref | nullable | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .raw hs, hf⟩
  | rawMut u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_rawMut ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_rawMut ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_rawMut⟩
        | ref | nullable | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .rawMut hs, hf⟩
  | phantom u ih =>
      rcases ih herr with ⟨s, hs, hf⟩; exact ⟨s, .phantom hs, hf⟩
  | arena u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view =>
            rw [hik] at hroot
            have hvp := (innerKind_eq_view_iff u).mp hik
            cases u with
            | slice w =>
                cases ha : arenaStorable w with
                | true => simp [ha] at hroot
                | false => simp [ha] at hroot; subst hroot; exact ⟨_, .refl _, .arena_slice_not_storable ha⟩
            | _ =>
                simp at hroot; subst hroot
                exact ⟨_, .refl _, .view_in_arena hvp (fun _ h => by cases h)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_arena ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_arena⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_arena ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_arena hw⟩
        | container =>
            rw [hik] at hroot; simp at hroot; subst hroot
            rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | ⟨w, rfl⟩ | rfl
            · exact ⟨_, .refl _, .arena_vec w⟩
            · exact ⟨_, .refl _, .arena_inlineBuf w⟩
            · exact ⟨_, .refl _, .arena_string⟩
        | value =>
            rw [hik] at hroot
            cases ha : arenaStorable u with
            | true => simp [ha] at hroot
            | false =>
                simp [ha] at hroot; subst hroot
                exact ⟨_, .refl _, .arena_value_not_storable ((innerKind_eq_value_iff u).mp hik) ha⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .arena hs, hf⟩
  | arenaMut u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view =>
            rw [hik] at hroot
            have hvp := (innerKind_eq_view_iff u).mp hik
            cases u with
            | slice w =>
                cases ha : arenaStorable w with
                | true => simp [ha] at hroot
                | false => simp [ha] at hroot; subst hroot; exact ⟨_, .refl _, .arenaMut_slice_not_storable ha⟩
            | str =>
                simp at hroot; subst hroot
                exact ⟨_, .refl _, .arenaMut_str⟩
            | _ =>
                simp at hroot; subst hroot
                exact ⟨_, .refl _, .view_in_arenaMut hvp (fun _ h => by cases h) (by intro h; cases h)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_arenaMut ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_arenaMut⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_arenaMut ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_arenaMut hw⟩
        | container =>
            rw [hik] at hroot; simp at hroot; subst hroot
            rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | ⟨w, rfl⟩ | rfl
            · exact ⟨_, .refl _, .arenaMut_vec w⟩
            · exact ⟨_, .refl _, .arenaMut_inlineBuf w⟩
            · exact ⟨_, .refl _, .arenaMut_string⟩
        | value =>
            rw [hik] at hroot
            cases ha : arenaStorable u with
            | true => simp [ha] at hroot
            | false =>
                simp [ha] at hroot; subst hroot
                exact ⟨_, .refl _, .arenaMut_value_not_storable ((innerKind_eq_value_iff u).mp hik) ha⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .arenaMut hs, hf⟩
  | handle u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_handle ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_handle ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_handle⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_handle ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_handle hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .handle hs, hf⟩
  | handleOwn u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_handleOwn ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_handleOwn ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_handleOwn⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_handleOwn ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_handleOwn hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .handleOwn hs, hf⟩
  | handleOwnOpt u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_handleOwnOpt ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_handleOwnOpt ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_handleOwnOpt⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_handleOwnOpt ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_handleOwnOpt hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .handleOwnOpt hs, hf⟩
  | borrow u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_borrow ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_borrow ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_borrow⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_borrow ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_borrow hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .borrow hs, hf⟩
  | borrowMut u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_borrowMut ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_borrowMut ((innerKind_eq_dyn_iff u).mp hik)⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_borrowMut⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_borrowMut ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : IsDynTy w
            · rcases hw with rfl | rfl <;> simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_borrowMut hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .borrowMut hs, hf⟩
  | shared m u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · by_cases hm : m = .atomic
        · subst hm
          by_cases hod : ∃ d, IsDynTy d ∧ u = .opt d
          · rcases hod with ⟨d, hd, rfl⟩
            rcases hd with rfl | rfl <;> simp [isOptDyn, cell, innerKind, isRefCtor, isPlainOpt] at hroot
          · have hne : ∀ d, IsDynTy d → u ≠ .opt d := fun d hd heq => hod ⟨d, hd, heq⟩
            have hodf := isOptDyn_eq_false hne
            cases hs : isScalar u with
            | false => simp [hs, hodf] at hroot; subst hroot; exact ⟨_, .refl _, .shared_atomic_non_scalar hne hs⟩
            | true =>
                cases u <;> simp [isScalar] at hs <;> simp [hodf, cell, innerKind, isRefCtor, isPlainOpt, isView, sharedPayloadOk, isScalar] at hroot
        · have hmb := mode_ne_atomic_beq hm
          simp only [hmb, Bool.false_and, cell] at hroot
          cases hik : innerKind u with
          | view => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .view_in_shared hm ((innerKind_eq_view_iff u).mp hik)⟩
          | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_shared hm ((innerKind_eq_dyn_iff u).mp hik)⟩
          | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_shared hm⟩
          | ref => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .ref_in_shared hm ((innerKind_eq_ref_iff u).mp hik)⟩
          | nullable => rw [hik] at hroot; simp at hroot
          | container =>
              rw [hik] at hroot
              rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | ⟨w, rfl⟩ | rfl
              · cases hp : sharedPayloadOk m w with
                | true => simp [hp] at hroot
                | false => simp [hp] at hroot; subst hroot; exact ⟨_, .refl _, .shared_vec_bad_payload hm hp⟩
              · cases hp : sharedPayloadOk m w with
                | true => simp [hp] at hroot
                | false => simp [hp] at hroot; subst hroot; exact ⟨_, .refl _, .shared_inlineBuf_bad_payload hm hp⟩
              · cases m <;> simp_all [sharedPayloadOk, send, sync]
          | value =>
              rw [hik] at hroot
              cases hp : sharedPayloadOk m u with
              | true => simp [hp] at hroot
              | false =>
                  simp [hp] at hroot; subst hroot
                  exact ⟨_, .refl _, .shared_value_bad_payload hm ((innerKind_eq_value_iff u).mp hik) hp⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .shared m hs, hf⟩
  | sharedWeak m u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · by_cases hm : m = .atomic
        · subst hm
          by_cases hod : ∃ d, IsDynTy d ∧ u = .opt d
          · rcases hod with ⟨d, hd, rfl⟩
            rcases hd with rfl | rfl <;> simp [isOptDyn, cell, innerKind, isRefCtor, isPlainOpt] at hroot
          · have hne : ∀ d, IsDynTy d → u ≠ .opt d := fun d hd heq => hod ⟨d, hd, heq⟩
            have hodf := isOptDyn_eq_false hne
            cases hs : isScalar u with
            | false => simp [hs, hodf] at hroot; subst hroot; exact ⟨_, .refl _, .sharedWeak_atomic_non_scalar hne hs⟩
            | true =>
                cases u <;> simp [isScalar] at hs <;> simp [hodf, cell, innerKind, isRefCtor, isPlainOpt, isView, sharedPayloadOk, isScalar] at hroot
        · have hmb := mode_ne_atomic_beq hm
          simp only [hmb, Bool.false_and, cell] at hroot
          cases hik : innerKind u with
          | view => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .view_in_sharedWeak hm ((innerKind_eq_view_iff u).mp hik)⟩
          | dyn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; exact ⟨_, .refl _, .dyn_in_sharedWeak hm ((innerKind_eq_dyn_iff u).mp hik)⟩
          | fn => rw [hik] at hroot; simp [allowsDynFn, dynFnAsViewCtor] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_sharedWeak hm⟩
          | ref => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .ref_in_sharedWeak hm ((innerKind_eq_ref_iff u).mp hik)⟩
          | nullable => rw [hik] at hroot; simp at hroot
          | container =>
              rw [hik] at hroot
              rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | ⟨w, rfl⟩ | rfl
              · cases hp : sharedPayloadOk m w with
                | true => simp [hp] at hroot
                | false => simp [hp] at hroot; subst hroot; exact ⟨_, .refl _, .sharedWeak_vec_bad_payload hm hp⟩
              · cases hp : sharedPayloadOk m w with
                | true => simp [hp] at hroot
                | false => simp [hp] at hroot; subst hroot; exact ⟨_, .refl _, .sharedWeak_inlineBuf_bad_payload hm hp⟩
              · cases m <;> simp_all [sharedPayloadOk, send, sync]
          | value =>
              rw [hik] at hroot
              cases hp : sharedPayloadOk m u with
              | true => simp [hp] at hroot
              | false =>
                  simp [hp] at hroot; subst hroot
                  exact ⟨_, .refl _, .sharedWeak_value_bad_payload hm ((innerKind_eq_value_iff u).mp hik) hp⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .sharedWeak m hs, hf⟩

/-- 双向完备等价：`checkNF phase t = none` 当且仅当 `t` 不含任何 `Forbidden` 子项。 -/
theorem checkNF_eq_none_iff_no_forbidden (phase : CheckPhase) (t : STy) :
    checkNF phase t = none ↔ ¬ ∃ s, Subterm s t ∧ Forbidden s := by
  constructor
  · exact checkNF_complete_no_forbidden phase t
  · intro hno
    cases hc : checkNF phase t with
    | none => rfl
    | some d =>
        rcases checkNF_some_has_forbidden phase t d hc with ⟨s, hs, hf⟩
        rcases forbiddenAt_phase_transfer (p2 := .source) hf with ⟨d0, hf0⟩
        exact False.elim (hno ⟨s, hs, d0, hf0⟩)

/-! ### DropEff（P-20 §3.4：值级析构语义、擦除点前移收费与六类受控出口）

    模型边界说明（不写成 `[] = []` 定理）：
    按 P-20 §3.4“不计入”条款，故障（`core/04` §7）与纤程取消（`next/02` §1.4）展开路径、
    守卫归还点的延迟析构（主柄析构点已计入）、域结束工作集（持有者已计入）属于模块级静态账目的
    显式豁免约定（根包经依赖边仍已授予程序级能力集），不进入函数级 `staticScopeDropEff`。 -/

def dropEff : STy → List Effect
  | .struct hook f => hook ++ dropEff f
  | .enum hook f => hook ++ dropEff f
  | .prod a b | .result a b => dropEff a ++ dropEff b
  | .opt t | .array t => dropEff t
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .handleOwn t | .handleOwnOpt t | .phantom t => dropEff t
  | _ => []

/-- `gc` / `shared` 的载荷效果记在构造点，不进入持有者的 `dropEff`。
    `shared(weak)` 不构造 `T`，收费为空。 -/
def constructCharge : STy → List Effect
  | .gc t | .gcOpt t | .shared _ t => dropEff t
  | _ => []

/-- 运行期值（不读取静态 `dropEff`）：
    - `moved`：已移走的绑定或元组半边，运行期析构跳过；
    - `triv`：无析构钩子的标量/视图/弱引用等原语值；
    - `prod` / `resOk` / `resErr` / `optNone` / `optSome`：按实际活跃分支析构（`optNone` 为空操作）；
    - `structVal` / `enumVal`：先执行该实例携带的析构钩子 `hook`，再递归析构成员或变体载荷；
    - `seqNil` / `seqCons`：独占序列（`[N]T` 或 `Vec<T>`）的运行期元素链；
    - `ownedBox`：独占装盒值（`heap T`、`handle(own) T`），离开作用域时级联析构载荷；
    - `gcBox` / `sharedBox` / `erasedHeapDyn` / `erasedGcDyn` / `erasedHeapFn` / `erasedGcFn`：
      释放点不可静态追踪或类型已擦除的载体，内部记着真实具体类型标签与真实载荷/捕获环境值 `DVal`。 -/
inductive DVal where
  | moved
  | triv
  | prod (l r : DVal)
  | resOk (v : DVal)
  | resErr (e : DVal)
  | optNone
  | optSome (v : DVal)
  | structVal (hook : List Effect) (fields : DVal)
  | enumVal (hook : List Effect) (payload : DVal)
  | seqNil
  | seqCons (head tail : DVal)
  | ownedBox (inner : DVal)
  | gcBox (concreteTy : STy) (payload : DVal)
  | sharedBox (m : SharedMode) (concreteTy : STy) (payload : DVal)
  | erasedHeapDyn (concreteTy : STy) (payload : DVal)
  | erasedGcDyn (concreteTy : STy) (payload : DVal)
  | erasedHeapFn (envTy : STy) (envVal : DVal)
  | erasedGcFn (envTy : STy) (envVal : DVal)
  deriving DecidableEq, Repr, Inhabited

/-- 词法绑定持有者离开作用域（或被覆写、显式 `drop`）时的运行期值级递归析构语义。
    纯值级递归，不读取 `STy` 或静态 `dropEff`。 -/
def execValDrop : DVal → List Effect
  | .moved | .triv | .optNone | .seqNil => []
  | .prod l r => execValDrop l ++ execValDrop r
  | .resOk v => execValDrop v
  | .resErr e => execValDrop e
  | .optSome v => execValDrop v
  | .structVal hook fields => hook ++ execValDrop fields
  | .enumVal hook payload => hook ++ execValDrop payload
  | .seqCons hd tl => execValDrop hd ++ execValDrop tl
  | .ownedBox inner => execValDrop inner
  | .gcBox _ _ | .sharedBox _ _ _
  | .erasedHeapDyn _ _ | .erasedGcDyn _ _
  | .erasedHeapFn _ _ | .erasedGcFn _ _ => []

/-- 释放点不可追踪或擦除后的载体对象最终被销毁（GC 回收、末个 `shared` 归零、擦除盒释放）时，
    实际跑出的真实载荷 `T.drop` 或闭包捕获环境 `Env.drop` 效果。 -/
def execCarrierDestroy : DVal → List Effect
  | .gcBox _ payload => execValDrop payload
  | .sharedBox _ _ payload => execValDrop payload
  | .erasedHeapDyn _ payload => execValDrop payload
  | .erasedGcDyn _ payload => execValDrop payload
  | .erasedHeapFn _ envVal => execValDrop envVal
  | .erasedGcFn _ envVal => execValDrop envVal
  | _ => []

/-- 运行期值与静态类型的归纳良型关系（不引用 `dropEff`）。 -/
inductive ValTyped : DVal → STy → Prop where
  | moved (τ : STy) : ValTyped .moved τ
  | scalar (k : Scalar) : ValTyped .triv (.scalar k)
  | lit : ValTyped .triv .lit
  | unit : ValTyped .triv .unit
  | str : ValTyped .triv .str
  | string : ValTyped .triv .string
  | slice (t : STy) : ValTyped .triv (.slice t)
  | mutSlice (t : STy) : ValTyped .triv (.mutSlice t)
  | handle (t : STy) : ValTyped .triv (.handle t)
  | borrow (t : STy) : ValTyped .triv (.borrow t)
  | borrowMut (t : STy) : ValTyped .triv (.borrowMut t)
  | arena (t : STy) : ValTyped .triv (.arena t)
  | arenaMut (t : STy) : ValTyped .triv (.arenaMut t)
  | arenaStr : ValTyped .triv .arenaStr
  | bumpArena : ValTyped .triv .bumpArena
  | gcWeak (t : STy) : ValTyped .triv (.gcWeak t)
  | sharedWeak (m : SharedMode) (t : STy) : ValTyped .triv (.sharedWeak m t)
  | raw (t : STy) : ValTyped .triv (.raw t)
  | rawMut (t : STy) : ValTyped .triv (.rawMut t)
  | phantom (t : STy) : ValTyped .triv (.phantom t)
  | dyn : ValTyped .triv .dyn
  | mutDyn : ValTyped .triv .mutDyn
  | fnTy : ValTyped .triv .fnTy
  | fiber : ValTyped .triv .fiber
  | prod {l r : DVal} {a b : STy} :
      ValTyped l a → ValTyped r b → ValTyped (.prod l r) (.prod a b)
  | resOk {v : DVal} {ok err : STy} :
      ValTyped v ok → ValTyped (.resOk v) (.result ok err)
  | resErr {e : DVal} {ok err : STy} :
      ValTyped e err → ValTyped (.resErr e) (.result ok err)
  | optNone (t : STy) : ValTyped .optNone (.opt t)
  | optSome {v : DVal} {t : STy} : ValTyped v t → ValTyped (.optSome v) (.opt t)
  | heapOptNone (t : STy) : ValTyped .optNone (.heapOpt t)
  | heapOptSome {v : DVal} {t : STy} : ValTyped v t → ValTyped (.optSome v) (.heapOpt t)
  | handleOwnOptNone (t : STy) : ValTyped .optNone (.handleOwnOpt t)
  | handleOwnOptSome {v : DVal} {t : STy} : ValTyped v t → ValTyped (.optSome v) (.handleOwnOpt t)
  | gcOptNone (t : STy) : ValTyped .optNone (.gcOpt t)
  | structVal {fields : DVal} {f : STy} (hook : List Effect) :
      ValTyped fields f → ValTyped (.structVal hook fields) (.struct hook f)
  | enumVal {payload : DVal} {f : STy} (hook : List Effect) :
      ValTyped payload f → ValTyped (.enumVal hook payload) (.enum hook f)
  | seqNil_array (t : STy) : ValTyped .seqNil (.array t)
  | seqCons_array {hd tl : DVal} {t : STy} :
      ValTyped hd t → ValTyped tl (.array t) → ValTyped (.seqCons hd tl) (.array t)
  | seqNil_vec (t : STy) : ValTyped .seqNil (.vec t)
  | seqCons_vec {hd tl : DVal} {t : STy} :
      ValTyped hd t → ValTyped tl (.vec t) → ValTyped (.seqCons hd tl) (.vec t)
  | seqNil_inlineBuf (t : STy) : ValTyped .seqNil (.inlineBuf t)
  | seqCons_inlineBuf {hd tl : DVal} {t : STy} :
      ValTyped hd t → ValTyped tl (.inlineBuf t) → ValTyped (.seqCons hd tl) (.inlineBuf t)
  | heapBox {v : DVal} {t : STy} :
      ValTyped v t → ValTyped (.ownedBox v) (.heap t)
  | handleOwnBox {v : DVal} {t : STy} :
      ValTyped v t → ValTyped (.ownedBox v) (.handleOwn t)
  | gcBox {v : DVal} {t : STy} :
      ValTyped v t → ValTyped (.gcBox t v) (.gc t)
  | gcOptBox {v : DVal} {t : STy} :
      ValTyped v t → ValTyped (.gcBox t v) (.gcOpt t)
  | sharedBox {v : DVal} {t : STy} (m : SharedMode) :
      ValTyped v t → ValTyped (.sharedBox m t v) (.shared m t)
  | erasedHeapDyn {v : DVal} {t : STy} :
      ValTyped v t → ValTyped (.erasedHeapDyn t v) .heapDyn
  | erasedGcDyn {v : DVal} {t : STy} :
      ValTyped v t → ValTyped (.erasedGcDyn t v) .gcDyn
  | erasedHeapFn {v : DVal} {env : STy} :
      ValTyped v env → ValTyped (.erasedHeapFn env v) .heapFn
  | erasedGcFn {v : DVal} {env : STy} :
      ValTyped v env → ValTyped (.erasedGcFn env v) .gcFn

/-- 值级递归析构健全性：良型值 `v : τ` 实际执行的析构效果恒为静态 `dropEff τ` 的子集。 -/
theorem val_dropEff_sound {v : DVal} {τ : STy} (ht : ValTyped v τ) :
    ∀ e, e ∈ execValDrop v → e ∈ dropEff τ := by
  induction ht with
  | moved _ | scalar _ | lit | unit | str | string | slice _ | mutSlice _ | handle _
  | borrow _ | borrowMut _ | arena _ | arenaMut _ | arenaStr | bumpArena
  | gcWeak _ | sharedWeak _ _ | raw _ | rawMut _ | phantom _ | dyn | mutDyn | fnTy | fiber
  | optNone _ | heapOptNone _ | handleOwnOptNone _ | gcOptNone _
  | seqNil_array _ | seqNil_vec _ | seqNil_inlineBuf _
  | gcBox _ | gcOptBox _ | sharedBox _ _
  | erasedHeapDyn _ | erasedGcDyn _ | erasedHeapFn _ | erasedGcFn _ =>
      intro _ h; cases h
  | prod _ _ ihl ihr =>
      intro e h
      simp only [execValDrop, dropEff, List.mem_append] at h ⊢
      cases h with
      | inl hl => exact Or.inl (ihl e hl)
      | inr hr => exact Or.inr (ihr e hr)
  | resOk _ ih =>
      intro e h
      simp only [execValDrop, dropEff, List.mem_append] at h ⊢
      exact Or.inl (ih e h)
  | resErr _ ih =>
      intro e h
      simp only [execValDrop, dropEff, List.mem_append] at h ⊢
      exact Or.inr (ih e h)
  | optSome _ ih | heapOptSome _ ih | handleOwnOptSome _ ih
  | heapBox _ ih | handleOwnBox _ ih =>
      intro e h
      exact ih e h
  | structVal _ _ ih | enumVal _ _ ih =>
      intro e h
      simp only [execValDrop, dropEff, List.mem_append] at h ⊢
      cases h with
      | inl hh => exact Or.inl hh
      | inr hf => exact Or.inr (ih e hf)
  | seqCons_array _ _ ih_hd ih_tl | seqCons_vec _ _ ih_hd ih_tl | seqCons_inlineBuf _ _ ih_hd ih_tl =>
      intro e h
      simp only [execValDrop, List.mem_append] at h
      cases h with
      | inl hh => exact ih_hd e hh
      | inr ht' => exact ih_tl e ht'

/-- 释放点不可追踪的构造与擦除事件（P-20 §3.4 第 6 行）。 -/
inductive Construct where
  | newGc (t : STy)
  | newShared (m : SharedMode) (t : STy)
  | eraseHeapDyn (t : STy)
  | eraseGcDyn (t : STy)
  | newHeapFn (env : STy)
  | newGcFn (env : STy)
  deriving DecidableEq, Repr

/-- 构造/擦除事件源载荷（或闭包捕获环境）的真实静态类型。 -/
def constructSourceTy : Construct → STy
  | .newGc t | .newShared _ t | .eraseHeapDyn t | .eraseGcDyn t => t
  | .newHeapFn env | .newGcFn env => env

/-- 构造/擦除点的静态前移收费。 -/
def constructDrop : Construct → List Effect
  | .newGc t | .newShared _ t | .eraseHeapDyn t | .eraseGcDyn t => dropEff t
  | .newHeapFn env | .newGcFn env => dropEff env

/-- 构造/擦除后对外暴露的载体静态类型。 -/
def erasedCarrier : Construct → STy
  | .newGc t => .gc t
  | .newShared m t => .shared m t
  | .eraseHeapDyn _ => .heapDyn
  | .eraseGcDyn _ => .gcDyn
  | .newHeapFn _ => .heapFn
  | .newGcFn _ => .gcFn

/-- 构造/擦除运行期值：把真实载荷/捕获环境装入对应运行期载体。 -/
def mkConstructVal : Construct → DVal → DVal
  | .newGc t, v => .gcBox t v
  | .newShared m t, v => .sharedBox m t v
  | .eraseHeapDyn t, v => .erasedHeapDyn t v
  | .eraseGcDyn t, v => .erasedGcDyn t v
  | .newHeapFn env, v => .erasedHeapFn env v
  | .newGcFn env, v => .erasedGcFn env v

def staticBound (c : Construct) : List Effect :=
  constructDrop c ++ dropEff (erasedCarrier c)

theorem carrier_drop_empty (c : Construct) : dropEff (erasedCarrier c) = [] := by
  cases c <;> rfl

/-- P-20 §3.4 第 6 行健全性（第 2 项核心定理）：对任意良型具体载荷/捕获环境 `v`，
    将其构造/擦除为运行期载体后，载体类型自身 `dropEff` 为空，且载体最终销毁时实际跑出的
    所有钩子效果均落在 `constructDrop c ++ dropEff (erasedCarrier c)` 之内。
    将 `constructDrop` 改成空列表将直接破坏本定理。 -/
theorem erased_construct_dropEff_sound
    (c : Construct) (v : DVal) (hv : ValTyped v (constructSourceTy c)) :
    ValTyped (mkConstructVal c v) (erasedCarrier c) ∧
    dropEff (erasedCarrier c) = [] ∧
    (∀ e, e ∈ execCarrierDestroy (mkConstructVal c v) →
      e ∈ constructDrop c ++ dropEff (erasedCarrier c)) := by
  cases c with
  | newGc t =>
      refine ⟨.gcBox hv, rfl, ?_⟩
      intro e he
      exact List.mem_append_left _ (val_dropEff_sound hv e he)
  | newShared m t =>
      refine ⟨.sharedBox m hv, rfl, ?_⟩
      intro e he
      exact List.mem_append_left _ (val_dropEff_sound hv e he)
  | eraseHeapDyn t =>
      refine ⟨.erasedHeapDyn hv, rfl, ?_⟩
      intro e he
      exact List.mem_append_left _ (val_dropEff_sound hv e he)
  | eraseGcDyn t =>
      refine ⟨.erasedGcDyn hv, rfl, ?_⟩
      intro e he
      exact List.mem_append_left _ (val_dropEff_sound hv e he)
  | newHeapFn env =>
      refine ⟨.erasedHeapFn hv, rfl, ?_⟩
      intro e he
      exact List.mem_append_left _ (val_dropEff_sound hv e he)
  | newGcFn env =>
      refine ⟨.erasedGcFn hv, rfl, ?_⟩
      intro e he
      exact List.mem_append_left _ (val_dropEff_sound hv e he)

/-- 构造点不收费时的对照上界：只计持有者类型本身的 `dropEff`。 -/
def unchargedCarrierBound (c : Construct) : List Effect :=
  dropEff (erasedCarrier c)

/-- 配对反例（P-20 §3.4 第 6 行）：若构造点不前移收费，将带 `.io` 钩子的 `struct`
    擦除为 `heap dyn` 后，载体销毁时实际跑出 `.io`，突破 `unchargedCarrierBound`。 -/
theorem erased_construct_uncharged_unsound :
    ∃ (c : Construct) (v : DVal) (e : Effect),
      ValTyped v (constructSourceTy c) ∧
      ValTyped (mkConstructVal c v) (erasedCarrier c) ∧
      e ∈ execCarrierDestroy (mkConstructVal c v) ∧
      e ∉ unchargedCarrierBound c := by
  refine ⟨.eraseHeapDyn (.struct [.io] .unit), .structVal [.io] .triv, .io, ?_, ?_, ?_, ?_⟩
  · exact .structVal [.io] .unit
  · exact .erasedHeapDyn (.structVal [.io] .unit)
  · simp [mkConstructVal, execCarrierDestroy, execValDrop]
  · simp [unchargedCarrierBound, erasedCarrier, dropEff]

/-- 词法作用域局部帧良型关系：运行期槽列表与静态类型上下文逐槽对齐。 -/
inductive FrameTyped : List DVal → List STy → Prop where
  | nil : FrameTyped [] []
  | cons {v : DVal} {τ : STy} {vs : List DVal} {τs : List STy} :
      ValTyped v τ → FrameTyped vs τs → FrameTyped (v :: vs) (τ :: τs)

def moveAt : List DVal → Nat → List DVal
  | [], _ => []
  | _ :: vs, 0 => .moved :: vs
  | v :: vs, n + 1 => v :: moveAt vs n

def slotAt : List DVal → Nat → DVal
  | [], _ => .moved
  | v :: _, 0 => v
  | _ :: vs, n + 1 => slotAt vs n

def execSeqDrop : List DVal → List Effect
  | [] => []
  | v :: vs => execValDrop v ++ execSeqDrop vs

/-- 词法块出口按声明逆序（LIFO，`core/02` §3.2）依次执行帧内各槽的析构。 -/
def execFrameLifo (frame : List DVal) : List Effect :=
  execSeqDrop frame.reverse

/-- 作用域静态累计计入的 `DropEff`（P-20 §3.4 计入表第 1～3 行）。 -/
def staticScopeDropEff : List STy → List Effect
  | [] => []
  | τ :: τs => dropEff τ ++ staticScopeDropEff τs

/-- 六类受控析构事件（P-20 §3.4 计入表第 1～3 行与附录 C/D/E R1）：
    1. `blockEnd`：块尾 LIFO 析构全部未移走局部绑定；
    2. `ret retSlot`：`return` 出口——若返回某局部槽 `some idx`，先移走该槽（不析构返回值本身），再 LIFO 析构其余存活局部；
    3. `question scrut`：`expr?` 分支出口——`optSome` / `resOk` 继续执行不退块（`[]`）；
       `optNone` / `resErr` 早退（错误值移交调用方错误通道不析构），LIFO 析构当前帧存活局部；
    4. `raise errSlot`：直接 `raise` 出口（附录 C/D/E R1）——若抛出局部错误槽 `some idx` 先移走该槽，再 LIFO 析构其余存活局部；
    5. `overwrite slot`：赋值覆写旧值——只析构目标槽 `slot` 的当前值，其余局部保持存活；
    6. `explicitDrop slot`：显式 `drop x`——立即析构目标槽 `slot` 的当前值（槽随后置 `.moved`）。 -/
inductive CtrlExit where
  | blockEnd
  | ret (retSlot : Option Nat)
  | question (scrut : DVal)
  | raise (errSlot : Option Nat)
  | overwrite (slot : Nat)
  | explicitDrop (slot : Nat)
  deriving DecidableEq, Repr

def execCtrlExit (x : CtrlExit) (frame : List DVal) : List Effect :=
  match x with
  | .blockEnd =>
      execFrameLifo frame
  | .ret none =>
      execFrameLifo frame
  | .ret (some idx) =>
      execFrameLifo (moveAt frame idx)
  | .question .optNone =>
      execFrameLifo frame
  | .question (.resErr _) =>
      execFrameLifo frame
  | .question _ =>
      []
  | .raise none =>
      execFrameLifo frame
  | .raise (some idx) =>
      execFrameLifo (moveAt frame idx)
  | .overwrite idx =>
      execValDrop (slotAt frame idx)
  | .explicitDrop idx =>
      execValDrop (slotAt frame idx)

theorem moveAt_preserves_typed (idx : Nat) {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    FrameTyped (moveAt frame idx) Γ := by
  induction hf generalizing idx with
  | nil => exact .nil
  | cons hv hrest ih =>
      cases idx with
      | zero => exact .cons (.moved _) hrest
      | succ n => exact .cons hv (ih n)

private theorem execSeqDrop_append (xs ys : List DVal) :
    execSeqDrop (xs ++ ys) = execSeqDrop xs ++ execSeqDrop ys := by
  induction xs with
  | nil => rfl
  | cons x xs ih => simp [execSeqDrop, ih, List.append_assoc]

theorem frameLifo_dropEff_sound {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    ∀ e, e ∈ execFrameLifo frame → e ∈ staticScopeDropEff Γ := by
  induction hf with
  | nil =>
      intro _ h; cases h
  | cons hv hrest ih =>
      intro e h
      simp only [execFrameLifo, List.reverse_cons, execSeqDrop_append, execSeqDrop,
        List.append_nil, List.mem_append] at h
      simp only [staticScopeDropEff, List.mem_append]
      cases h with
      | inl hrest_eff => exact Or.inr (ih e hrest_eff)
      | inr hv_eff => exact Or.inl (val_dropEff_sound hv e hv_eff)

theorem slotAt_dropEff_sound (idx : Nat) {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    ∀ e, e ∈ execValDrop (slotAt frame idx) → e ∈ staticScopeDropEff Γ := by
  induction hf generalizing idx with
  | nil =>
      intro _ h; cases h
  | cons hv hrest ih =>
      cases idx with
      | zero =>
          intro e h
          simp only [slotAt] at h
          exact List.mem_append_left _ (val_dropEff_sound hv e h)
      | succ n =>
          intro e h
          simp only [slotAt] at h
          exact List.mem_append_right _ (ih n e h)

/-- 六类受控出口健全性（第 3 项核心定理）：对任意良型运行期局部帧 `frame` 与受控出口 `x`，
    `execCtrlExit x frame` 实际跑出的效果恒落在静态计入的 `staticScopeDropEff Γ` 之内。 -/
theorem ctrl_exit_dropEff_sound
    (x : CtrlExit) {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    ∀ e, e ∈ execCtrlExit x frame → e ∈ staticScopeDropEff Γ := by
  cases x with
  | blockEnd =>
      exact frameLifo_dropEff_sound hf
  | ret retSlot =>
      cases retSlot with
      | none => exact frameLifo_dropEff_sound hf
      | some idx => exact frameLifo_dropEff_sound (moveAt_preserves_typed idx hf)
  | question scrut =>
      cases scrut <;>
        try (intro _ h; cases h)
      · exact frameLifo_dropEff_sound hf
      · exact frameLifo_dropEff_sound hf
  | raise errSlot =>
      cases errSlot with
      | none => exact frameLifo_dropEff_sound hf
      | some idx => exact frameLifo_dropEff_sound (moveAt_preserves_typed idx hf)
  | overwrite slot =>
      exact slotAt_dropEff_sound slot hf
  | explicitDrop slot =>
      exact slotAt_dropEff_sound slot hf

/-- 显式 `drop slot` 后接词法块尾 `blockEnd`：该槽置 `.moved` 不重复析构，
    两阶段累计运行期效果仍落在 `staticScopeDropEff Γ` 之内。 -/
theorem explicitDrop_then_blockEnd_sound
    (slot : Nat) {frame : List DVal} {Γ : List STy}
    (hf : FrameTyped frame Γ) :
    ∀ e, e ∈ (execCtrlExit (.explicitDrop slot) frame ++
              execCtrlExit .blockEnd (moveAt frame slot)) →
      e ∈ staticScopeDropEff Γ := by
  intro e h
  rcases List.mem_append.mp h with h1 | h2
  · exact ctrl_exit_dropEff_sound (.explicitDrop slot) hf e h1
  · exact ctrl_exit_dropEff_sound .blockEnd (moveAt_preserves_typed slot hf) e h2

/-- 总体计划锚点定理：汇总值级递归析构、六类非故障受控出口与显式 `drop` 后接块尾的 `DropEff` 单调上界健全性。 -/
theorem dropEff_monotone_sound :
    (∀ {v : DVal} {τ : STy}, ValTyped v τ → ∀ e, e ∈ execValDrop v → e ∈ dropEff τ) ∧
    (∀ (x : CtrlExit) {frame : List DVal} {Γ : List STy}, FrameTyped frame Γ →
      ∀ e, e ∈ execCtrlExit x frame → e ∈ staticScopeDropEff Γ) ∧
    (∀ (slot : Nat) {frame : List DVal} {Γ : List STy}, FrameTyped frame Γ →
      ∀ e, e ∈ (execCtrlExit (.explicitDrop slot) frame ++
                execCtrlExit .blockEnd (moveAt frame slot)) →
        e ∈ staticScopeDropEff Γ) :=
  ⟨@val_dropEff_sound, @ctrl_exit_dropEff_sound, @explicitDrop_then_blockEnd_sound⟩

/-! ### 投影、绑定、impl 目标（P20-R4 / R8） -/

inductive Access where
  | fieldRead
  | readMethod
  | fieldWrite
  | mutMethod
  | ownMethod
  deriving DecidableEq, Repr

/-- `borrow` 只读可过，可变访问 `E0106`，`own` 方法 `E0211`。
    `borrow(mut)` 只读与可变可过，`own` 方法 `E0211`。
    `handle` / `handle(own)` / `handle(own)?` 不自动脱壳，一律 `E0339`。 -/
def project (t : STy) (a : Access) : Option PDiag :=
  match t with
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => some .E0339
  | .borrow _ =>
      match a with
      | .fieldWrite | .mutMethod => some .E0106
      | .ownMethod => some .E0211
      | .fieldRead | .readMethod => none
  | .borrowMut _ =>
      match a with
      | .ownMethod => some .E0211
      | .fieldRead | .readMethod | .fieldWrite | .mutMethod => none
  | _ => none

inductive BindMode where
  | val | mut | own
  deriving DecidableEq, Repr

def bindBorrow (mode : BindMode) (t : STy) : Option PDiag :=
  match mode, t with
  | .mut, .borrow _ | .mut, .borrowMut _ => some .E0106
  | _, _ => none

def implTarget (t : STy) : Option PDiag :=
  if isRefCtor t then some .E0516 else none

/-- `new handle` 另查载荷 `TreeOnly`，违者 `E0335`。 -/
def newHandle (t : STy) : Option PDiag :=
  if treeOnly t then some .E0335 else checkNF .source (.handleOwn t)

def envHandle : AliasEnv :=
  { nullary := fun id => if id = 0 then some (.handle (.scalar .i64)) else none
    unary := fun _ => none }

def envHandleOpt : AliasEnv :=
  { nullary := fun id => if id = 1 then some (.handle (.opt (.scalar .i64))) else none
    unary := fun _ => none }

def envArena : AliasEnv :=
  { nullary := fun id => if id = 2 then some (.arena (.scalar .i64)) else none
    unary := fun _ => none }

def envGcWeak : AliasEnv :=
  { nullary := fun id => if id = 3 then some (.gcWeak (.scalar .i64)) else none
    unary := fun _ => none }

def envAlias1 : AliasEnv :=
  { nullary := fun _ => none
    unary := fun id => if id = 0 then some (.handle (.param 0)) else none }

private def probeFrame2 : List DVal :=
  [.structVal [.io] .triv, .structVal [.fs] .triv]

def f1Probes : List (String × Bool) := [
  ("P20-R1 handle? T = E0301",
    checkNF .source (.opt (.handle (.scalar .i64))) == some .E0301),
  ("P20-R1 handle T? = E0304",
    checkNF .source (.handle (.opt (.scalar .i64))) == some .E0304),
  ("P20-R1 inst handle(own) T? = E0305",
    checkNF .inst (.handleOwn (.opt (.scalar .i64))) == some .E0305),
  ("P20-R2 handle(own) i64 ok",
    checkNF .source (.handleOwn (.scalar .i64)) == none),
  ("P20-R2 handle(own) vec ok",
    checkNF .source (.handleOwn (.vec (.scalar .i64))) == none),
  ("P20-R2 handle(own) str = E0203",
    checkNF .source (.handleOwn .str) == some .E0203),
  ("D126-1 handle(own) dyn = E0203",
    checkNF .source (.handleOwn .dyn) == some .E0203),
  ("D126-1 handle(own) fn = E0203",
    checkNF .source (.handleOwn .fnTy) == some .E0203),
  ("P20-R2 handle(own) heap = E0304",
    checkNF .source (.handleOwn (.heap (.scalar .i64))) == some .E0304),
  ("P20-R6 handle(own)? ok",
    checkNF .source (.opt (.handleOwn (.scalar .i64))) == none),
  ("P20-R6 borrow? = E0304",
    checkNF .source (.opt (.borrow (.scalar .i64))) == some .E0304),
  ("P20-R6 borrow(mut)? inst = E0305",
    checkNF .inst (.opt (.borrowMut (.scalar .i64))) == some .E0305),
  ("P20-R6 arena? = E0331",
    checkNF .source (.opt (.arena (.scalar .i64))) == some .E0331),
  ("P20-R6 raw? ok",
    checkNF .source (.opt (.raw (.scalar .i64))) == none),
  ("nest heap gc = E0304",
    checkNF .source (.heap (.gc (.scalar .i64))) == some .E0304),
  ("heap dyn ok", checkNF .source (.heap .dyn) == none),
  ("heap fn ok", checkNF .source (.heap .fnTy) == none),
  ("arena vec i64 = E0327",
    checkNF .source (.arena (.vec (.scalar .i64))) == some .E0327),
  ("arena string = E0327",
    checkNF .source (.arena .string) == some .E0327),
  ("arena []i64 ok",
    checkNF .source (.arena (.slice (.scalar .i64))) == none),
  ("arena []String = E0327",
    checkNF .source (.arena (.slice .string)) == some .E0327),
  ("arena? []i64 = E0331",
    checkNF .source (.opt (.arena (.slice (.scalar .i64)))) == some .E0331),
  ("arena(mut) i64 ok",
    checkNF .source (.arenaMut (.scalar .i64)) == none),
  ("arena(mut) string = E0327",
    checkNF .source (.arenaMut .string) == some .E0327),
  ("arena(mut) vec i64 = E0327",
    checkNF .source (.arenaMut (.vec (.scalar .i64))) == some .E0327),
  ("arena(mut) []i64 ok",
    checkNF .source (.arenaMut (.slice (.scalar .i64))) == none),
  ("arena(mut) []String = E0327",
    checkNF .source (.arenaMut (.slice .string)) == some .E0327),
  ("arena(mut)? []i64 = E0331",
    checkNF .source (.opt (.arenaMut (.slice (.scalar .i64)))) == some .E0331),
  ("Q5 gc(weak)? source = E0353",
    checkNF .source (.opt (.gcWeak (.scalar .i64))) == some .E0353),
  ("Q5 gc(weak)? inst = E0305",
    checkNF .inst (.opt (.gcWeak (.scalar .i64))) == some .E0305),
  ("Q5 alias gc(weak)? = E0353",
    check .source envGcWeak (.opt (.alias0 3)) == some .E0353),
  ("P-33 boxable i64 and nonView",
    boxable (.scalar .i64) && nonView (.scalar .i64) && !boxable (.heap (.scalar .i64)) && !boxable (.opt (.scalar .i64)) && !boxable .str),
  ("arena handle direct = E0304",
    checkNF .source (.arena (.handle (.scalar .i64))) == some .E0304),
  ("handle field is ArenaStorable",
    arenaStorable (.struct [] (.handle (.scalar .i64))) == true),
  ("shared mutex i64 ok",
    checkNF .source (.shared .mutex (.scalar .i64)) == none),
  ("shared readonly i64 ok",
    checkNF .source (.shared .readonly (.scalar .i64)) == none),
  ("shared view = E0704",
    checkNF .source (.shared .mutex .str) == some .E0704),
  ("shared vec borrow = E0704",
    checkNF .source (.shared .mutex (.vec (.borrow (.scalar .i64)))) == some .E0704),
  ("shared atomic i64 ok",
    checkNF .source (.shared .atomic (.scalar .i64)) == none),
  ("shared atomic borrow = gapAtomicScalar",
    checkNF .source (.shared .atomic (.borrow (.scalar .i64))) == some .gapAtomicScalar),
  ("raw vec ok",
    checkNF .source (.raw (.vec (.scalar .i64))) == none),
  ("raw fn = E0304",
    checkNF .source (.raw .fnTy) == some .E0304),
  ("raw dyn = E0304",
    checkNF .source (.raw .dyn) == some .E0304),
  ("raw(mut) i64 ok",
    checkNF .source (.rawMut (.scalar .i64)) == none),
  ("raw(mut) str = E0203",
    checkNF .source (.rawMut .str) == some .E0203),
  ("raw(mut) fn = E0304",
    checkNF .source (.rawMut .fnTy) == some .E0304),
  ("raw(mut)? i64 ok",
    checkNF .source (.opt (.rawMut (.scalar .i64))) == none),
  ("raw(heap i64) ok",
    checkNF .source (.raw (.heap (.scalar .i64))) == none),
  ("raw arenaStorable = true",
    arenaStorable (.raw (.scalar .i64)) && arenaStorable (.rawMut (.scalar .i64))),
  ("ffiSafe i64 / raw void / bool / phantom",
    ffiSafe (.scalar .i64) && ffiSafe (.raw .unit) && ffiSafe (.opt (.rawMut (.scalar .i64))) &&
      !ffiSafe (.scalar .bool) && !ffiSafe (.phantom (.scalar .i64))),
  ("P20-R4 no auto unwrap",
    project (.handle (.scalar .i64)) .fieldRead == some .E0339),
  ("P20-R4 handle(own) field = E0339",
    project (.handleOwn (.scalar .i64)) .fieldRead == some .E0339),
  ("P20-R4 handle(own)? field = E0339",
    project (.handleOwnOpt (.scalar .i64)) .fieldRead == some .E0339),
  ("P20-R4 borrow own-method = E0211",
    project (.borrow (.scalar .i64)) .ownMethod == some .E0211),
  ("P20-R4 borrow(mut) own-method = E0211",
    project (.borrowMut (.scalar .i64)) .ownMethod == some .E0211),
  ("P20-R4 borrow(mut) method ok",
    project (.borrowMut (.scalar .i64)) .readMethod == none),
  ("borrow(mut) mut-method ok",
    project (.borrowMut (.scalar .i64)) .mutMethod == none),
  ("borrow(mut) fieldWrite ok",
    project (.borrowMut (.scalar .i64)) .fieldWrite == none),
  ("borrow T fieldRead ok",
    project (.borrow (.scalar .i64)) .fieldRead == none),
  ("borrow T fieldWrite = E0106",
    project (.borrow (.scalar .i64)) .fieldWrite == some .E0106),
  ("borrow T mut self = E0106",
    project (.borrow (.scalar .i64)) .mutMethod == some .E0106),
  ("opt dyn = E0302",
    checkNF .source (.opt .dyn) == some .E0302),
  ("F1-B4 opt opt ok",
    checkNF .source (.opt (.opt (.scalar .i64))) == none),
  ("F1-B4 opt heapOpt ok",
    checkNF .source (.opt (.heapOpt (.scalar .i64))) == none),
  ("F1-B4 opt gcOpt ok",
    checkNF .source (.opt (.gcOpt (.scalar .i64))) == none),
  ("F1-B4 opt handleOwnOpt ok",
    checkNF .source (.opt (.handleOwnOpt (.scalar .i64))) == none),
  ("F1-B3 opt heapDyn ok",
    checkNF .source (.opt .heapDyn) == none),
  ("F1-B3 opt heapFn ok",
    checkNF .source (.opt .heapFn) == none),
  ("F1-B3 opt gcDyn ok",
    checkNF .source (.opt .gcDyn) == none),
  ("F1-B3 opt gcFn ok",
    checkNF .source (.opt .gcFn) == none),
  ("F1-B1 unit not arenaStorable",
    arenaStorable .unit == false),
  ("F1-B2 heap String isUniqueMove",
    isUniqueMove (.heap .string) == true && isSharedValue (.heap .string) == false),
  ("F1-B2 prod heap String isUniqueMove",
    isUniqueMove (.prod (.heap (.scalar .i64)) .string) == true &&
      isSharedValue (.prod (.heap (.scalar .i64)) .string) == false),
  ("F1-B2 fiber isUniqueMove",
    isUniqueMove .fiber == true && isView .fiber == true),
  ("F1-B5 arena struct view = E0327",
    checkNF .source (.arena (.struct [] .str)) == some .E0327),
  ("F1-B5 arena prod view = E0327",
    checkNF .source (.arena (.prod (.scalar .i64) .str)) == some .E0327),
  ("F1-B6 inst arena struct view = E0305",
    checkNF .inst (.arena (.struct [] .str)) == some .E0305),
  ("F1-B6 inst arena str = E0305",
    checkNF .inst (.arena .str) == some .E0305),
  ("F1-B6 inst arenaMut str = E0305",
    checkNF .inst (.arenaMut .str) == some .E0305),
  ("F1-B6 inst opt handle = E0305",
    checkNF .inst (.opt (.handle (.scalar .i64))) == some .E0305),
  ("F1-B6 inst opt arena = E0305",
    checkNF .inst (.opt (.arena (.scalar .i64))) == some .E0305),
  ("F1-B6 inst opt dyn = E0305",
    checkNF .inst (.opt .dyn) == some .E0305),
  ("F1-B6 inst heap view = E0305",
    checkNF .inst (.heap (.struct [] .str)) == some .E0305),
  ("P20-R8 mut borrow = E0106",
    bindBorrow .mut (.borrow (.scalar .i64)) == some .E0106),
  ("P20-R8 impl handle = E0516",
    implTarget (.handle (.scalar .i64)) == some .E0516),
  ("P20-R11 alias handle? = E0301",
    check .source envHandle (.opt (.alias0 0)) == some .E0301),
  ("P20-R11 alias handle T? = E0304",
    check .source envHandleOpt (.alias0 1) == some .E0304),
  ("P20-R11 alias arena? = E0331",
    check .source envArena (.opt (.alias0 2)) == some .E0331),
  ("alias1 handle? = E0301",
    check .source envAlias1 (.opt (.alias1 0 (.scalar .i64))) == some .E0301),
  ("E0335 new handle of borrow",
    newHandle (.borrow (.scalar .i64)) == some .E0335),
  ("vec i64 needsDrop and not arenaStorable",
    needsDrop (.vec (.scalar .i64)) && !arenaStorable (.vec (.scalar .i64))),
  ("result T ! E predicates OR/AND",
    isView (.result .str (.scalar .i64)) &&
      needsDrop (.result (.scalar .i64) .string) &&
      arenaStorable (.result (.scalar .i64) (.scalar .bool)) &&
      !arenaStorable (.result (.scalar .i64) .string) &&
      send (.result (.scalar .i64) .string) &&
      !send (.result (.scalar .i64) (.handle (.scalar .i64)))),
  ("result T ! E combo matrix view/arena",
    checkNF .source (.heap (.result .str (.scalar .i64))) == some .E0203 &&
      checkNF .source (.arena (.result (.scalar .i64) (.scalar .bool))) == none &&
      checkNF .source (.arena (.result (.scalar .i64) .string)) == some .E0327),
  ("gc construct charges payload and carrier destroy runs hook",
    dropEff (.gc (.struct [.io] .unit)) == [] &&
      constructCharge (.gc (.struct [.io] .unit)) == [.io] &&
      constructDrop (.newGc (.struct [.io] .unit)) == [.io] &&
      execCarrierDestroy (mkConstructVal (.newGc (.struct [.io] .unit)) (.structVal [.io] .triv)) == [.io]),
  ("sharedWeak construct charges nothing",
    constructCharge (.sharedWeak .mutex (.struct [.io] .unit)) == []),
  ("new shared charges payload and destroy runs hook",
    constructDrop (.newShared .mutex (.struct [.io] .unit)) == [.io] &&
      dropEff (.shared .mutex (.struct [.io] .unit)) == [] &&
      execCarrierDestroy (mkConstructVal (.newShared .mutex (.struct [.io] .unit)) (.structVal [.io] .triv)) == [.io]),
  ("erase heap dyn charges payload",
    constructDrop (.eraseHeapDyn (.struct [.io] .unit)) == [.io] &&
      dropEff .heapDyn == [] &&
      execCarrierDestroy (mkConstructVal (.eraseHeapDyn (.struct [.io] .unit)) (.structVal [.io] .triv)) == [.io]),
  ("erase gc dyn charges payload",
    constructDrop (.eraseGcDyn (.struct [.io] .unit)) == [.io] &&
      dropEff .gcDyn == [] &&
      execCarrierDestroy (mkConstructVal (.eraseGcDyn (.struct [.io] .unit)) (.structVal [.io] .triv)) == [.io]),
  ("new heap fn charges env",
    constructDrop (.newHeapFn (.struct [.io] .unit)) == [.io] &&
      dropEff .heapFn == [] &&
      execCarrierDestroy (mkConstructVal (.newHeapFn (.struct [.io] .unit)) (.structVal [.io] .triv)) == [.io]),
  ("new gc fn charges env",
    constructDrop (.newGcFn (.struct [.io] .unit)) == [.io] &&
      dropEff .gcFn == [] &&
      execCarrierDestroy (mkConstructVal (.newGcFn (.struct [.io] .unit)) (.structVal [.io] .triv)) == [.io]),
  ("ctrlExit blockEnd LIFO vs ret skips moved return slot",
    execCtrlExit .blockEnd probeFrame2 == [.fs, .io] &&
      execCtrlExit (.ret (some 1)) probeFrame2 == [.io]),
  ("ctrlExit question ok continues vs err unwinds frame",
    execCtrlExit (.question (.resOk .triv)) probeFrame2 == [] &&
      execCtrlExit (.question (.resErr (.structVal [.net] .triv))) probeFrame2 == [.fs, .io]),
  ("ctrlExit raise unwinds remaining live slots",
    execCtrlExit (.raise (some 0)) probeFrame2 == [.fs]),
  ("ctrlExit overwrite and explicitDrop only drop target slot",
    execCtrlExit (.overwrite 0) probeFrame2 == [.io] &&
      execCtrlExit (.explicitDrop 1) probeFrame2 == [.fs] &&
      execCtrlExit .blockEnd (moveAt probeFrame2 1) == [.io]),
  ("moved value and partial prod skip dropped parts",
    execValDrop (.prod .moved (.structVal [.env_] .triv)) == [.env_] &&
      execValDrop .optNone == []),
  ("arena(mut) str = E0323",
    checkNF .source (.arenaMut .str) == some .E0323),
  ("arena(mut) struct view = E0327",
    checkNF .source (.arenaMut (.struct [] .str)) == some .E0327),
  ("heap dyn? = E0302",
    checkNF .source (.heap (.opt .dyn)) == some .E0302),
  ("gc dyn? = E0302",
    checkNF .source (.gc (.opt .dyn)) == some .E0302),
  ("other ref ctors dyn? = E0302",
    checkNF .source (.heapOpt (.opt .dyn)) == some .E0302 &&
      checkNF .source (.gcOpt (.opt .dyn)) == some .E0302 &&
      checkNF .source (.gcWeak (.opt .dyn)) == some .E0302 &&
      checkNF .source (.arena (.opt .dyn)) == some .E0302 &&
      checkNF .source (.arenaMut (.opt .dyn)) == some .E0302 &&
      checkNF .source (.handle (.opt .dyn)) == some .E0302 &&
      checkNF .source (.handleOwn (.opt .dyn)) == some .E0302 &&
      checkNF .source (.handleOwnOpt (.opt .dyn)) == some .E0302 &&
      checkNF .source (.borrow (.opt .dyn)) == some .E0302 &&
      checkNF .source (.borrowMut (.opt .dyn)) == some .E0302 &&
      checkNF .source (.shared .mutex (.opt .dyn)) == some .E0302 &&
      checkNF .source (.shared .atomic (.opt .dyn)) == some .E0302 &&
      checkNF .source (.sharedWeak .readonly (.opt .dyn)) == some .E0302 &&
      checkNF .source (.raw (.opt .dyn)) == some .E0302),
  ("P38 arena mut []i64 = E0327",
    checkNF .source (.arena (.mutSlice (.scalar .i64))) == some .E0327),
  ("P38 arena(mut) mut []i64 = E0327",
    checkNF .source (.arenaMut (.mutSlice (.scalar .i64))) == some .E0327),
  ("P38 heap mut []i64 = E0203",
    checkNF .source (.heap (.mutSlice (.scalar .i64))) == some .E0203),
  ("P38 opt mut dyn = E0302",
    checkNF .source (.opt .mutDyn) == some .E0302),
  ("P38 isExclusiveView ground and param",
    isExclusiveView (.mutSlice (.scalar .i64)) && isExclusiveView .mutDyn &&
      !isExclusiveView (.slice (.scalar .i64)) && !isExclusiveView (.param 0))
]

def requiredF1 : List String := [
  "borrow T mut self = E0106",
  "erase heap dyn charges payload",
  "F1-B1 unit not arenaStorable",
  "F1-B2 heap String isUniqueMove",
  "F1-B3 opt heapDyn ok",
  "F1-B4 opt opt ok",
  "F1-B4 opt heapOpt ok",
  "F1-B5 arena struct view = E0327",
  "F1-B6 inst arena struct view = E0305",
  "F1-B6 inst opt handle = E0305",
  "sharedWeak construct charges nothing",
  "arena(mut) str = E0323",
  "arena(mut) struct view = E0327",
  "arena vec i64 = E0327",
  "arena []i64 ok",
  "arena(mut) []i64 ok",
  "arena(mut) []String = E0327",
  "Q5 gc(weak)? source = E0353",
  "Q5 gc(weak)? inst = E0305",
  "Q5 alias gc(weak)? = E0353",
  "heap dyn? = E0302",
  "gc dyn? = E0302",
  "P38 arena mut []i64 = E0327",
  "P38 arena(mut) mut []i64 = E0327",
  "P38 heap mut []i64 = E0203",
  "P38 opt mut dyn = E0302",
  "P38 isExclusiveView ground and param"
]

def probeHas (ps : List (String × Bool)) (name : String) : Bool :=
  ps.any (fun p => p.1 == name && p.2)

set_option maxRecDepth 4096 in
theorem requiredF1_present : requiredF1.all (probeHas f1Probes) = true := rfl

set_option maxRecDepth 4096 in
theorem f1Probes_ok : f1Probes.all (fun p => p.2) = true := rfl

/-! ### 分极性三态谓词与泛型代入健全性（A1 核心定理） -/

/-- 与 `compiler/src/sema/predicates.ts` 及 `formal/vectors/f1_predicates.json` 1:1 对应的 16 槽位（含 P-38 `isExclusiveView`）。 -/
inductive SlotName where
  | isView
  | treeOnly
  | domainBound
  | arenaStorable
  | mayContainStrongGc
  | needsDrop
  | send
  | sync
  | trivialCopy
  | uniqueMove
  | sharedValue
  | nonView
  | nonViewStrict
  | boxable
  | boxableStrict
  | isExclusiveView
  | ffiSafe
  deriving DecidableEq, Repr, Inhabited

/-- 三类极性：
    - `must`：全称正性质，裸形参默认 `.no`，仅当 `.yes` 时对任意合法具体实例化成立；
    - `may`：保守上界性质（`needsDrop`），裸形参默认 `.yes`，仅当 `.no` 时对任意合法具体实例化必假；
    - `exact3`：完整三态性质，裸形参默认 `.deferred`（唯独 `isExclusiveView` 因 `P38-Q10` 隐式 `¬IsExclusiveView` 裸形参默认 `.no`），`.yes` / `.no` 双向对任意合法具体实例化成立。 -/
inductive SlotPolarity where
  | must
  | may
  | exact3
  deriving DecidableEq, Repr, Inhabited

def slotPolarity : SlotName → SlotPolarity
  | .arenaStorable | .send | .sync | .trivialCopy | .uniqueMove | .sharedValue
  | .nonViewStrict | .boxableStrict | .ffiSafe => .must
  | .needsDrop => .may
  | .isView | .treeOnly | .domainBound | .mayContainStrongGc | .nonView | .boxable
  | .isExclusiveView => .exact3

def slotPolarityDefault : SlotName → Pred3
  | .isExclusiveView => .no
  | s =>
      match slotPolarity s with
      | .must => .no
      | .may => .yes
      | .exact3 => .deferred

def isView3 (strict : Bool) (γ : ParamEnv) : STy → Pred3
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy | .fiber => .yes
  | .prod a b | .result a b => Pred3.or3 (isView3 strict γ a) (isView3 strict γ b)
  | .struct _ f | .enum _ f => isView3 strict γ f
  | .opt t | .array t => isView3 strict γ t
  | .param i =>
      if (γ i).hasNonView then .no
      else if strict then .yes else .deferred
  | _ => .no

/-- P-38 §1.3 / Q10：独占视图三态谓词（泛型形参因隐式 `¬IsExclusiveView` 恒答 `.no`）。 -/
def isExclusiveView3 (_γ : ParamEnv) : STy → Pred3
  | .mutSlice _ | .mutDyn => .yes
  | .prod a b | .result a b => Pred3.or3 (isExclusiveView3 _γ a) (isExclusiveView3 _γ b)
  | .struct _ f | .enum _ f => isExclusiveView3 _γ f
  | .opt t | .array t | .vec t | .inlineBuf t => isExclusiveView3 _γ t
  | .param _ => .no
  | _ => .no

def treeOnly3 (γ : ParamEnv) : STy → Pred3
  | .borrow _ | .borrowMut _ | .fnTy | .dyn | .mutDyn | .fiber => .yes
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => .no
  | .heapDyn | .heapFn | .gcDyn | .gcFn => .no
  | .raw _ | .rawMut _ => .no
  | .prod a b | .result a b => Pred3.or3 (treeOnly3 γ a) (treeOnly3 γ b)
  | .struct _ f | .enum _ f => treeOnly3 γ f
  | .opt t | .array t | .vec t | .inlineBuf t | .heap t | .heapOpt t | .slice t | .mutSlice t
  | .gc t | .gcOpt t | .gcWeak t | .arena t | .arenaMut t
  | .phantom t | .shared _ t | .sharedWeak _ t => treeOnly3 γ t
  | .param i =>
      let b := γ i
      if b.hasSend || b.hasSync || b.hasTrivialCopy then .no else .deferred
  | _ => .no

def domainBound3 (γ : ParamEnv) : STy → Pred3
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => .yes
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => .yes
  | .borrow _ | .borrowMut _ => .yes
  | .arena _ | .arenaMut _ | .arenaStr | .bumpArena => .yes
  | .fiber | .dyn | .mutDyn | .fnTy | .heapDyn | .heapFn => .yes
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .slice t | .mutSlice t | .phantom t => domainBound3 γ t
  | .prod a b | .result a b => Pred3.or3 (domainBound3 γ a) (domainBound3 γ b)
  | .struct _ f | .enum _ f => domainBound3 γ f
  | .shared _ _ | .sharedWeak _ _ | .raw _ | .rawMut _ => .no
  | .param i =>
      let b := γ i
      if b.hasSend || b.hasSync then .no else .deferred
  | _ => .no

def mayContainStrongGc3 (γ : ParamEnv) : STy → Pred3
  | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .heapDyn | .heapFn | .dyn | .mutDyn | .fnTy => .yes
  | .gcWeak _ | .handle _ | .handleOwn _ | .handleOwnOpt _
  | .arena _ | .arenaMut _ | .arenaStr | .borrow _ | .borrowMut _
  | .raw _ | .rawMut _ | .bumpArena | .fiber => .no
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .slice t | .mutSlice t | .phantom t => mayContainStrongGc3 γ t
  | .prod a b | .result a b => Pred3.or3 (mayContainStrongGc3 γ a) (mayContainStrongGc3 γ b)
  | .struct _ f | .enum _ f => mayContainStrongGc3 γ f
  | .shared _ t | .sharedWeak _ t => mayContainStrongGc3 γ t
  | .param i =>
      let b := γ i
      if b.hasTrivialCopy || b.hasSend || b.hasSync then .no else .deferred
  | _ => .no

def needsDrop3 (γ : ParamEnv) : STy → Pred3
  | .prod a b | .result a b => Pred3.or3 (needsDrop3 γ a) (needsDrop3 γ b)
  | .struct hook f | .enum hook f =>
      if !hook.isEmpty then .yes else needsDrop3 γ f
  | .opt t | .array t | .phantom t => needsDrop3 γ t
  | .vec _ | .inlineBuf _ | .heap _ | .heapOpt _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .string
  | .gc _ | .gcOpt _ | .gcDyn | .gcFn
  | .shared _ _ | .sharedWeak _ _
  | .heapDyn | .heapFn | .fiber | .fnTy => .yes
  | .param i => if (γ i).hasTrivialCopy then .no else .yes
  | _ => .no

def arenaStorable3 (γ : ParamEnv) : STy → Pred3
  | .scalar _ | .lit => .yes
  | .arena _ | .arenaMut _ | .arenaStr => .yes
  | .handle _ | .gcWeak _ | .raw _ | .rawMut _ => .yes
  | .prod a b | .result a b => Pred3.and3 (arenaStorable3 γ a) (arenaStorable3 γ b)
  | .struct hook f | .enum hook f =>
      if hook.isEmpty then arenaStorable3 γ f else .no
  | .opt t | .array t | .phantom t => arenaStorable3 γ t
  | .param i => if (γ i).hasArenaStorable then .yes else .no
  | _ => .no

def ffiSafe3 (γ : ParamEnv) : STy → Pred3
  | .scalar .i64 => .yes
  | .raw t | .rawMut t => if t == .unit then .yes else ffiSafe3 γ t
  | .opt (.raw t) | .opt (.rawMut t) => if t == .unit then .yes else ffiSafe3 γ t
  | .array t => ffiSafe3 γ t
  | .param i => if (γ i).hasFfiSafe then .yes else .no
  | _ => .no

mutual
def send3 (γ : ParamEnv) : STy → Pred3
  | .scalar _ | .lit | .unit | .string => .yes
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy | .fiber => .no
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => .no
  | .borrow _ | .borrowMut _ => .no
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => .no
  | .arena _ | .arenaMut _ | .arenaStr | .bumpArena | .raw _ | .rawMut _ => .no
  | .heapDyn | .heapFn => .no
  | .alias0 _ | .alias1 _ _ => .no
  | .param i => if (γ i).hasSend then .yes else .no
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .phantom t => send3 γ t
  | .prod a b | .result a b => Pred3.and3 (send3 γ a) (send3 γ b)
  | .struct _ f | .enum _ f => send3 γ f
  | .shared .atomic t | .sharedWeak .atomic t => Pred3.ofBool (isScalar t)
  | .shared .mutex t | .sharedWeak .mutex t => send3 γ t
  | .shared .readonly t | .shared .rwlock t
  | .sharedWeak .readonly t | .sharedWeak .rwlock t => Pred3.and3 (send3 γ t) (sync3 γ t)

def sync3 (γ : ParamEnv) : STy → Pred3
  | .scalar _ | .lit | .unit | .string => .yes
  | .str | .slice _ | .mutSlice _ | .dyn | .mutDyn | .fnTy | .fiber => .no
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => .no
  | .borrow _ | .borrowMut _ => .no
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => .no
  | .arena _ | .arenaMut _ | .arenaStr | .bumpArena | .raw _ | .rawMut _ => .no
  | .heapDyn | .heapFn => .no
  | .alias0 _ | .alias1 _ _ => .no
  | .param i => if (γ i).hasSync then .yes else .no
  | .heap t | .heapOpt t | .vec t | .inlineBuf t | .array t | .opt t | .phantom t => sync3 γ t
  | .prod a b | .result a b => Pred3.and3 (sync3 γ a) (sync3 γ b)
  | .struct _ f | .enum _ f => sync3 γ f
  | .shared .atomic t | .sharedWeak .atomic t => Pred3.ofBool (isScalar t)
  | .shared .mutex t | .sharedWeak .mutex t => send3 γ t
  | .shared .readonly t | .shared .rwlock t
  | .sharedWeak .readonly t | .sharedWeak .rwlock t => Pred3.and3 (send3 γ t) (sync3 γ t)
end

def nonView3 (strict : Bool) (γ : ParamEnv) (t : STy) : Pred3 :=
  Pred3.not3 (isView3 strict γ t)

def boxable3 (strict : Bool) (γ : ParamEnv) : STy → Pred3
  | .param i =>
      if (γ i).hasBoxable then .yes
      else if strict then .no else .deferred
  | t =>
      if isRefCtor t || isPlainOpt t || isResult t then .no
      else nonView3 strict γ t

def evalSlotGround : SlotName → STy → Bool
  | .isView, t => isView t
  | .treeOnly, t => treeOnly t
  | .domainBound, t => domainBound t
  | .arenaStorable, t => arenaStorable t
  | .mayContainStrongGc, t => mayContainStrongGc t
  | .needsDrop, t => needsDrop t
  | .send, t => send t
  | .sync, t => sync t
  | .trivialCopy, t => isTrivialCopy t
  | .uniqueMove, t => isUniqueMove t
  | .sharedValue, t => isSharedValue t
  | .nonView, t => nonView t
  | .nonViewStrict, t => nonView t
  | .boxable, t => boxable t
  | .boxableStrict, t => boxable t
  | .isExclusiveView, t => isExclusiveView t
  | .ffiSafe, t => ffiSafe t

def evalSlot3 (γ : ParamEnv) : SlotName → STy → Pred3
  | .isView, t => isView3 false γ t
  | .treeOnly, t => treeOnly3 γ t
  | .domainBound, t => domainBound3 γ t
  | .arenaStorable, t => arenaStorable3 γ t
  | .mayContainStrongGc, t => mayContainStrongGc3 γ t
  | .needsDrop, t => needsDrop3 γ t
  | .send, t => send3 γ t
  | .sync, t => sync3 γ t
  | .trivialCopy, t => Pred3.ofBool (storage5 γ t == .trivial)
  | .uniqueMove, t => Pred3.ofBool (storage5 γ t == .unique)
  | .sharedValue, t => Pred3.ofBool (storage5 γ t == .shared)
  | .nonView, t => nonView3 false γ t
  | .nonViewStrict, t => nonView3 true γ t
  | .boxable, t => boxable3 false γ t
  | .boxableStrict, t => boxable3 true γ t
  | .isExclusiveView, t => isExclusiveView3 γ t
  | .ffiSafe, t => ffiSafe3 γ t

/-- 具体类型 `t` 满足形参约束 `b` 的语义规约。
    注：`trivialCopy` / `arenaStorable` / `boxableArena` 携带 `treeOnly t = false`，
    忠实反映 `next/05 §5.3` `E0335` 良构前提（排除未良构 `gc(weak) (borrow i64)` 等反常宿主）。 -/
def SatBound (b : ParamBound) (t : STy) : Prop :=
  match b with
  | .bare => True
  | .nonView => nonView t = true
  | .boxable => boxable t = true
  | .trivialCopy => isTrivialCopy t = true ∧ treeOnly t = false
  | .arenaStorable => arenaStorable t = true ∧ treeOnly t = false
  | .boxableArena => boxable t = true ∧ arenaStorable t = true ∧ treeOnly t = false
  | .sharedValue => isSharedValue t = true
  | .uniqueMove => isUniqueMove t = true
  | .send => send t = true
  | .sync => sync t = true
  | .sendSync => send t = true ∧ sync t = true
  | .ffiSafe => ffiSafe t = true

/-- 合法基态实例化：每个类型参数都映射到无别名、无自由参数、满足约束 `γ i` 且非独占视图（`P38-Q10`）的具体类型。 -/
def GroundSubst (γ : ParamEnv) (σ : Nat → STy) : Prop :=
  ∀ i, aliasFree (σ i) = true ∧ paramFree (σ i) = true ∧ SatBound (γ i) (σ i) ∧ isExclusiveView (σ i) = false

def IsMustSlot (s : SlotName) : Prop := slotPolarity s = .must
def IsMaySlot (s : SlotName) : Prop := slotPolarity s = .may
def IsExact3Slot (s : SlotName) : Prop := slotPolarity s = .exact3

/-- 核心定理 1（锚定定理）：无约束裸类型形参在全部 15 个槽位上严格服从极性默认契约
    （`must → no`、`may → yes`、`exact3 → deferred`）。 -/
theorem bare_param_polarity_contract (s : SlotName) (i : Nat) :
    evalSlot3 (fun _ => .bare) s (.param i) = slotPolarityDefault s := by
  cases s <;> rfl

/-! #### 极性健全性支撑引理（均 `private`，零 `sorry`） -/

private theorem ofBool_or (a b : Bool) :
    Pred3.or3 (Pred3.ofBool a) (Pred3.ofBool b) = Pred3.ofBool (a || b) := by
  cases a <;> cases b <;> rfl

private theorem ofBool_and (a b : Bool) :
    Pred3.and3 (Pred3.ofBool a) (Pred3.ofBool b) = Pred3.ofBool (a && b) := by
  cases a <;> cases b <;> rfl

private theorem ofBool_not (a : Bool) :
    Pred3.not3 (Pred3.ofBool a) = Pred3.ofBool (!a) := by
  cases a <;> rfl

private theorem tree_not_sync (τ : STy) : treeOnly τ = true → sync τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h; simp only [treeOnly, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h; simp only [treeOnly, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih => intro h; simp only [treeOnly] at h; simp [sync, ih h]
  | enum _ f ih => intro h; simp only [treeOnly] at h; simp [sync, ih h]
  | opt t ih | array t ih | vec t ih | inlineBuf t ih | heap t ih | heapOpt t ih | phantom t ih =>
      intro h; simp only [treeOnly] at h; simp [sync, ih h]
  | slice _ | mutSlice _ | gc _ | gcOpt _ | gcWeak _ | arena _ | arenaMut _
  | borrow _ | borrowMut _ | fnTy | dyn | mutDyn | fiber => intro _; rfl
  | shared m t _ | sharedWeak m t _ =>
      intro h; simp only [treeOnly] at h
      cases m with
      | atomic => simp [sync, treeOnly_not_scalar t h]
      | mutex => simp [sync, tree_not_send t h]
      | readonly => simp [sync, tree_not_send t h]
      | rwlock => simp [sync, tree_not_send t h]
  | scalar _ | lit | unit | str | string | arenaStr | bumpArena
  | handle _ | handleOwn _ | handleOwnOpt _ | heapDyn | heapFn | gcDyn | gcFn
  | raw _ | rawMut _ | param _ | alias0 _ | alias1 _ _ =>
      intro h; simp [treeOnly] at h

private theorem domain_not_sync (τ : STy) : domainBound τ = true → sync τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h; simp only [domainBound, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h; simp only [domainBound, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih => intro h; simp only [domainBound] at h; simp [sync, ih h]
  | enum _ f ih => intro h; simp only [domainBound] at h; simp [sync, ih h]
  | opt t ih | array t ih | vec t ih | inlineBuf t ih | heap t ih | heapOpt t ih | phantom t ih =>
      intro h; simp only [domainBound] at h; simp [sync, ih h]
  | slice _ | mutSlice _ | gc _ | gcOpt _ | gcWeak _ | gcDyn | gcFn
  | handle _ | handleOwn _ | handleOwnOpt _ | borrow _ | borrowMut _
  | arena _ | arenaMut _ | arenaStr | bumpArena | fiber | dyn | mutDyn | fnTy | heapDyn | heapFn =>
      intro _; rfl
  | scalar _ | lit | unit | str | string | raw _ | rawMut _ | shared _ _ | sharedWeak _ _
  | param _ | alias0 _ | alias1 _ _ =>
      intro h; simp [domainBound] at h

private theorem view_not_send (τ : STy) : isView τ = true → send τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h; simp only [isView, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h; simp only [isView, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih =>
      intro h; simp only [isView] at h; simp [send, ih h]
  | str | slice _ | mutSlice _ | dyn | mutDyn | fnTy | fiber => intro _; rfl
  | _ => intro h; simp [isView] at h

private theorem view_not_sync (τ : STy) : isView τ = true → sync τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h; simp only [isView, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h; simp only [isView, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih =>
      intro h; simp only [isView] at h; simp [sync, ih h]
  | str | slice _ | mutSlice _ | dyn | mutDyn | fnTy | fiber => intro _; rfl
  | _ => intro h; simp [isView] at h

private theorem strongGc_not_scalar (τ : STy) : mayContainStrongGc τ = true → isScalar τ = false := by
  intro h; cases τ <;> simp_all [mayContainStrongGc, isScalar]

private theorem strongGc_not_send (τ : STy) : mayContainStrongGc τ = true → send τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h; simp only [mayContainStrongGc, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h; simp only [mayContainStrongGc, send, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih | heap f ih | heapOpt f ih | phantom f ih =>
      intro h; simp only [mayContainStrongGc] at h; simp [send, ih h]
  | shared m t ih | sharedWeak m t ih =>
      intro h; simp only [mayContainStrongGc] at h
      cases m with
      | atomic => simp [send, strongGc_not_scalar t h]
      | mutex => simp [send, ih h]
      | readonly => simp [send, ih h]
      | rwlock => simp [send, ih h]
  | slice _ | mutSlice _ | gc _ | gcOpt _ | gcDyn | gcFn | heapDyn | heapFn | dyn | mutDyn | fnTy => intro _; rfl
  | _ => intro h; simp [mayContainStrongGc] at h

private theorem strongGc_not_sync (τ : STy) : mayContainStrongGc τ = true → sync τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h; simp only [mayContainStrongGc, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | result a b iha ihb =>
      intro h; simp only [mayContainStrongGc, sync, Bool.or_eq_true] at h ⊢
      cases h with
      | inl ha => simp [iha ha]
      | inr hb => simp [ihb hb]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih | heap f ih | heapOpt f ih | phantom f ih =>
      intro h; simp only [mayContainStrongGc] at h; simp [sync, ih h]
  | shared m t _ | sharedWeak m t _ =>
      intro h; simp only [mayContainStrongGc] at h
      cases m with
      | atomic => simp [sync, strongGc_not_scalar t h]
      | mutex => simp [sync, strongGc_not_send t h]
      | readonly => simp [sync, strongGc_not_send t h]
      | rwlock => simp [sync, strongGc_not_send t h]
  | slice _ | mutSlice _ | gc _ | gcOpt _ | gcDyn | gcFn | heapDyn | heapFn | dyn | mutDyn | fnTy => intro _; rfl
  | _ => intro h; simp [mayContainStrongGc] at h

private theorem combine_eq_trivial {a b : Storage5} :
    Storage5.combine a b = .trivial ↔ a = .trivial ∧ b = .trivial := by
  cases a <;> cases b <;> simp [Storage5.combine]

private theorem combine_eq_shared {a b : Storage5} :
    Storage5.combine a b = .shared ↔
      (a = .shared ∧ b = .shared) ∨ (a = .shared ∧ b = .trivial) ∨ (a = .trivial ∧ b = .shared) := by
  cases a <;> cases b <;> simp [Storage5.combine]

private theorem combine_eq_unique {a b : Storage5} :
    Storage5.combine a b = .unique ↔ a = .unique ∨ b = .unique := by
  cases a <;> cases b <;> simp [Storage5.combine]

private theorem strongGc_not_storage5_trivial (τ : STy) :
    mayContainStrongGc τ = true → storage5 (fun _ => .bare) τ ≠ .trivial := by
  induction τ with
  | prod a b iha ihb =>
      intro h htr
      simp only [mayContainStrongGc, Bool.or_eq_true] at h
      have ⟨ha, hb⟩ := combine_eq_trivial.mp htr
      cases h with
      | inl h1 => exact iha h1 ha
      | inr h2 => exact ihb h2 hb
  | result a b iha ihb =>
      intro h htr
      simp only [mayContainStrongGc, Bool.or_eq_true] at h
      have ⟨ha, hb⟩ := combine_eq_trivial.mp htr
      cases h with
      | inl h1 => exact iha h1 ha
      | inr h2 => exact ihb h2 hb
  | struct hook f ih | enum hook f ih =>
      intro h htr
      simp only [mayContainStrongGc] at h
      simp only [storage5] at htr
      cases he : hook.isEmpty with
      | false => simp [he] at htr
      | true => simp [he] at htr; exact ih h htr
  | opt t ih | array t ih | phantom t ih =>
      intro h htr; simp only [mayContainStrongGc] at h; exact ih h htr
  | gc _ | gcOpt _ | gcDyn | gcFn | heapDyn | heapFn | dyn | mutDyn | fnTy
  | heap _ | heapOpt _ | vec _ | inlineBuf _ | slice _ | mutSlice _ | shared _ _ | sharedWeak _ _ =>
      intro _ htr; cases htr
  | _ => intro h _; simp [mayContainStrongGc] at h

private theorem storage5_trivial_not_needsDrop (τ : STy) :
    storage5 (fun _ => .bare) τ = .trivial → needsDrop τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      have ⟨ha, hb⟩ := combine_eq_trivial.mp h
      simp [needsDrop, iha ha, ihb hb]
  | result a b iha ihb =>
      intro h
      have ⟨ha, hb⟩ := combine_eq_trivial.mp h
      simp [needsDrop, iha ha, ihb hb]
  | struct hook f ih | enum hook f ih =>
      intro h
      simp only [storage5] at h
      cases he : hook.isEmpty with
      | false => simp [he] at h
      | true => simp [he] at h; simp [needsDrop, he, ih h]
  | opt t ih | array t ih | phantom t ih => intro h; simp [needsDrop, ih h]
  | scalar _ | lit | unit | handle _ | arena _ | arenaMut _ | arenaStr | gcWeak _ | raw _ | rawMut _ =>
      intro _; rfl
  | _ => intro h; cases h

private theorem storage5_trivial_not_view (τ : STy) :
    storage5 (fun _ => .bare) τ = .trivial → isView τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      have ⟨ha, hb⟩ := combine_eq_trivial.mp h
      simp [isView, iha ha, ihb hb]
  | result a b iha ihb =>
      intro h
      have ⟨ha, hb⟩ := combine_eq_trivial.mp h
      simp [isView, iha ha, ihb hb]
  | struct hook f ih | enum hook f ih =>
      intro h
      simp only [storage5] at h
      cases he : hook.isEmpty with
      | false => simp [he] at h
      | true => simp [he] at h; simp [isView, ih h]
  | opt t ih | array t ih => intro h; simp [isView, ih h]
  | scalar _ | lit | unit | handle _ | arena _ | arenaMut _ | arenaStr | gcWeak _ | raw _ | rawMut _ | phantom _ =>
      intro _; rfl
  | _ => intro h; cases h

private theorem storage5_shared_not_view (τ : STy) :
    storage5 (fun _ => .bare) τ = .shared → isView τ = false := by
  induction τ with
  | prod a b iha ihb =>
      intro h
      rcases combine_eq_shared.mp h with ⟨ha, hb⟩ | ⟨ha, hb⟩ | ⟨ha, hb⟩
      · simp [isView, iha ha, ihb hb]
      · simp [isView, iha ha, storage5_trivial_not_view b hb]
      · simp [isView, storage5_trivial_not_view a ha, ihb hb]
  | result a b iha ihb =>
      intro h
      rcases combine_eq_shared.mp h with ⟨ha, hb⟩ | ⟨ha, hb⟩ | ⟨ha, hb⟩
      · simp [isView, iha ha, ihb hb]
      · simp [isView, iha ha, storage5_trivial_not_view b hb]
      · simp [isView, storage5_trivial_not_view a ha, ihb hb]
  | struct hook f ih | enum hook f ih =>
      intro h
      simp only [storage5] at h
      cases he : hook.isEmpty with
      | false => simp [he] at h
      | true => simp [he] at h; simp [isView, ih h]
  | opt t ih | array t ih => intro h; simp [isView, ih h]
  | string | gc _ | gcOpt _ | gcDyn | gcFn | shared _ _ | sharedWeak _ _ | phantom _ => intro _; rfl
  | _ => intro h; cases h

private theorem satBound_nonView {b : ParamBound} {t : STy}
    (hb : b.hasNonView = true) (hs : SatBound b t) : isView t = false := by
  cases b with
  | bare | uniqueMove => simp [ParamBound.hasNonView] at hb
  | nonView => simp [SatBound, nonView] at hs; exact hs
  | boxable => have := boxable_implies_nonView t hs; simp [nonView] at this; exact this
  | trivialCopy =>
      have ht : storage5 (fun _ => .bare) t = .trivial := by
        have := hs.1; simp [isTrivialCopy] at this; exact this
      exact storage5_trivial_not_view t ht
  | arenaStorable =>
      exact storage5_trivial_not_view t (arenaStorable_implies_storage5_trivial t hs.1)
  | boxableArena =>
      exact storage5_trivial_not_view t (arenaStorable_implies_storage5_trivial t hs.2.1)
  | sharedValue =>
      have ht : storage5 (fun _ => .bare) t = .shared := by
        simp [SatBound, isSharedValue] at hs; exact hs
      exact storage5_shared_not_view t ht
  | send =>
      simp only [SatBound] at hs
      cases hv : isView t with
      | false => rfl
      | true => rw [view_not_send t hv] at hs; cases hs
  | sync =>
      simp only [SatBound] at hs
      cases hv : isView t with
      | false => rfl
      | true => rw [view_not_sync t hv] at hs; cases hs
  | sendSync =>
      cases hv : isView t with
      | false => rfl
      | true => have h1 := hs.1; rw [view_not_send t hv] at h1; cases h1
  | ffiSafe =>
      exact storage5_trivial_not_view t (ffiSafe_implies_storage5_trivial t hs)

private theorem satBound_treeOnly_false {b : ParamBound} {t : STy}
    (hb : (b.hasSend || b.hasSync || b.hasTrivialCopy) = true) (hs : SatBound b t) :
    treeOnly t = false := by
  cases b with
  | trivialCopy => exact hs.2
  | arenaStorable => exact hs.2
  | boxableArena => exact hs.2.2
  | send =>
      simp only [SatBound] at hs
      cases ht : treeOnly t with
      | false => rfl
      | true => rw [tree_not_send t ht] at hs; cases hs
  | sync =>
      simp only [SatBound] at hs
      cases ht : treeOnly t with
      | false => rfl
      | true => rw [tree_not_sync t ht] at hs; cases hs
  | sendSync =>
      cases ht : treeOnly t with
      | false => rfl
      | true => have h1 := hs.1; rw [tree_not_send t ht] at h1; cases h1
  | ffiSafe => exact ffiSafe_implies_treeOnly_false t hs
  | bare | nonView | boxable | sharedValue | uniqueMove =>
      simp [ParamBound.hasSend, ParamBound.hasSync, ParamBound.hasTrivialCopy] at hb

private theorem satBound_domainBound_false {b : ParamBound} {t : STy}
    (hb : (b.hasSend || b.hasSync) = true) (hs : SatBound b t) :
    domainBound t = false := by
  cases b with
  | send =>
      simp only [SatBound] at hs
      cases hd : domainBound t with
      | false => rfl
      | true => rw [domain_not_send t hd] at hs; cases hs
  | sync =>
      simp only [SatBound] at hs
      cases hd : domainBound t with
      | false => rfl
      | true => rw [domain_not_sync t hd] at hs; cases hs
  | sendSync =>
      cases hd : domainBound t with
      | false => rfl
      | true => have h1 := hs.1; rw [domain_not_send t hd] at h1; cases h1
  | bare | nonView | boxable | trivialCopy | arenaStorable | boxableArena | sharedValue | uniqueMove | ffiSafe =>
      simp [ParamBound.hasSend, ParamBound.hasSync] at hb

private theorem satBound_strongGc_false {b : ParamBound} {t : STy}
    (hb : (b.hasTrivialCopy || b.hasSend || b.hasSync) = true) (hs : SatBound b t) :
    mayContainStrongGc t = false := by
  cases b with
  | trivialCopy =>
      have ht : storage5 (fun _ => .bare) t = .trivial := by
        have := hs.1; simp [isTrivialCopy] at this; exact this
      cases hg : mayContainStrongGc t with
      | false => rfl
      | true => exact False.elim (strongGc_not_storage5_trivial t hg ht)
  | arenaStorable =>
      exact arena_not_gc t hs.1
  | boxableArena =>
      exact arena_not_gc t hs.2.1
  | send =>
      simp only [SatBound] at hs
      cases hg : mayContainStrongGc t with
      | false => rfl
      | true => rw [strongGc_not_send t hg] at hs; cases hs
  | sync =>
      simp only [SatBound] at hs
      cases hg : mayContainStrongGc t with
      | false => rfl
      | true => rw [strongGc_not_sync t hg] at hs; cases hs
  | sendSync =>
      cases hg : mayContainStrongGc t with
      | false => rfl
      | true => have h1 := hs.1; rw [strongGc_not_send t hg] at h1; cases h1
  | ffiSafe =>
      have ht := ffiSafe_implies_storage5_trivial t hs
      cases hg : mayContainStrongGc t with
      | false => rfl
      | true => exact False.elim (strongGc_not_storage5_trivial t hg ht)
  | bare | nonView | boxable | sharedValue | uniqueMove =>
      simp [ParamBound.hasTrivialCopy, ParamBound.hasSend, ParamBound.hasSync] at hb

private theorem satBound_trivialCopy {b : ParamBound} {t : STy}
    (hb : b.hasTrivialCopy = true) (hs : SatBound b t) :
    storage5 (fun _ => .bare) t = .trivial := by
  cases b with
  | trivialCopy => have := hs.1; simp [isTrivialCopy] at this; exact this
  | arenaStorable => exact arenaStorable_implies_storage5_trivial t hs.1
  | boxableArena => exact arenaStorable_implies_storage5_trivial t hs.2.1
  | ffiSafe => exact ffiSafe_implies_storage5_trivial t hs
  | _ => simp [ParamBound.hasTrivialCopy] at hb

private theorem satBound_sharedValue {b : ParamBound} {t : STy}
    (hb : b.hasSharedValue = true) (hs : SatBound b t) :
    storage5 (fun _ => .bare) t = .shared := by
  cases b with
  | sharedValue => simp [SatBound, isSharedValue] at hs; exact hs
  | _ => simp [ParamBound.hasSharedValue] at hb

private theorem satBound_uniqueMove {b : ParamBound} {t : STy}
    (hb : b.hasUniqueMove = true) (hs : SatBound b t) :
    storage5 (fun _ => .bare) t = .unique := by
  cases b with
  | uniqueMove => simp [SatBound, isUniqueMove] at hs; exact hs
  | _ => simp [ParamBound.hasUniqueMove] at hb

private theorem satBound_arenaStorable {b : ParamBound} {t : STy}
    (hb : b.hasArenaStorable = true) (hs : SatBound b t) :
    arenaStorable t = true := by
  cases b with
  | arenaStorable => exact hs.1
  | boxableArena => exact hs.2.1
  | _ => simp [ParamBound.hasArenaStorable] at hb

private theorem satBound_send {b : ParamBound} {t : STy}
    (hb : b.hasSend = true) (hs : SatBound b t) :
    send t = true := by
  cases b with
  | send => exact hs
  | sendSync => exact hs.1
  | _ => simp [ParamBound.hasSend] at hb

private theorem satBound_sync {b : ParamBound} {t : STy}
    (hb : b.hasSync = true) (hs : SatBound b t) :
    sync t = true := by
  cases b with
  | sync => exact hs
  | sendSync => exact hs.2
  | _ => simp [ParamBound.hasSync] at hb

private theorem satBound_boxable {b : ParamBound} {t : STy}
    (hb : b.hasBoxable = true) (hs : SatBound b t) :
    boxable t = true := by
  cases b with
  | boxable => exact hs
  | boxableArena => exact hs.1
  | _ => simp [ParamBound.hasBoxable] at hb

private theorem satBound_ffiSafe {b : ParamBound} {t : STy}
    (hb : b.hasFfiSafe = true) (hs : SatBound b t) :
    ffiSafe t = true := by
  cases b with
  | ffiSafe => exact hs
  | _ => simp [ParamBound.hasFfiSafe] at hb

private theorem storage5_ground_eq (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    storage5 γ τ = storage5 (fun _ => .bare) τ := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [storage5, iha hp.1, ihb hp.2]
  | struct hook f ih | enum hook f ih =>
      simp only [paramFree] at hp
      simp [storage5, ih hp]
  | opt t ih | array t ih | phantom t ih =>
      simp only [paramFree] at hp
      simp [storage5, ih hp]
  | _ => rfl

private theorem isView3_ground_exact (strict : Bool) (γ : ParamEnv) (τ : STy)
    (hp : paramFree τ = true) :
    isView3 strict γ τ = Pred3.ofBool (isView τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [isView3, isView, iha hp.1, ihb hp.2, ofBool_or]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih =>
      simp only [paramFree] at hp
      simp [isView3, isView, ih hp]
  | _ => rfl

private theorem isExclusiveView3_ground_exact (γ : ParamEnv) (τ : STy)
    (hp : paramFree τ = true) :
    isExclusiveView3 γ τ = Pred3.ofBool (isExclusiveView τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [isExclusiveView3, isExclusiveView, iha hp.1, ihb hp.2, ofBool_or]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih =>
      simp only [paramFree] at hp
      simp [isExclusiveView3, isExclusiveView, ih hp]
  | _ => rfl

private theorem treeOnly3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    treeOnly3 γ τ = Pred3.ofBool (treeOnly τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [treeOnly3, treeOnly, iha hp.1, ihb hp.2, ofBool_or]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih
  | heap f ih | heapOpt f ih | slice f ih | mutSlice f ih | gc f ih | gcOpt f ih | gcWeak f ih
  | arena f ih | arenaMut f ih | phantom f ih | shared _ f ih | sharedWeak _ f ih =>
      simp only [paramFree] at hp
      simp [treeOnly3, treeOnly, ih hp]
  | _ => rfl

private theorem domainBound3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    domainBound3 γ τ = Pred3.ofBool (domainBound τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [domainBound3, domainBound, iha hp.1, ihb hp.2, ofBool_or]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih
  | heap f ih | heapOpt f ih | slice f ih | mutSlice f ih | phantom f ih =>
      simp only [paramFree] at hp
      simp [domainBound3, domainBound, ih hp]
  | _ => rfl

private theorem mayContainStrongGc3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    mayContainStrongGc3 γ τ = Pred3.ofBool (mayContainStrongGc τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [mayContainStrongGc3, mayContainStrongGc, iha hp.1, ihb hp.2, ofBool_or]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih
  | heap f ih | heapOpt f ih | slice f ih | mutSlice f ih | phantom f ih | shared _ f ih | sharedWeak _ f ih =>
      simp only [paramFree] at hp
      simp [mayContainStrongGc3, mayContainStrongGc, ih hp]
  | _ => rfl

private theorem needsDrop3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    needsDrop3 γ τ = Pred3.ofBool (needsDrop τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [needsDrop3, needsDrop, iha hp.1, ihb hp.2, ofBool_or]
  | struct hook f ih | enum hook f ih =>
      simp only [paramFree] at hp
      cases he : hook.isEmpty with
      | false => simp [needsDrop3, needsDrop, he, Pred3.ofBool]
      | true => simp [needsDrop3, needsDrop, he, ih hp]
  | opt f ih | array f ih | phantom f ih =>
      simp only [paramFree] at hp
      simp [needsDrop3, needsDrop, ih hp]
  | _ => rfl

private theorem arenaStorable3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    arenaStorable3 γ τ = Pred3.ofBool (arenaStorable τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      simp [arenaStorable3, arenaStorable, iha hp.1, ihb hp.2, ofBool_and]
  | struct hook f ih | enum hook f ih =>
      simp only [paramFree] at hp
      cases he : hook.isEmpty with
      | false => simp [arenaStorable3, arenaStorable, he, Pred3.ofBool]
      | true => simp [arenaStorable3, arenaStorable, he, ih hp]
  | opt f ih | array f ih | phantom f ih =>
      simp only [paramFree] at hp
      simp [arenaStorable3, arenaStorable, ih hp]
  | _ => rfl

private theorem ffiSafe3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    ffiSafe3 γ τ = Pred3.ofBool (ffiSafe τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | scalar k => cases k <;> rfl
  | array t ih => simp only [paramFree] at hp; simp [ffiSafe3, ffiSafe, ih hp]
  | raw t ih | rawMut t ih =>
      simp only [paramFree] at hp
      cases hu : (t == .unit) <;> simp [ffiSafe3, ffiSafe, hu, ih hp, Pred3.ofBool]
  | opt t ih =>
      simp only [paramFree] at hp
      cases t with
      | raw _ | rawMut _ => exact ih hp
      | _ => rfl
  | _ => rfl

private theorem send3_sync3_ground_exact (γ : ParamEnv) (τ : STy) (hp : paramFree τ = true) :
    send3 γ τ = Pred3.ofBool (send τ) ∧ sync3 γ τ = Pred3.ofBool (sync τ) := by
  induction τ with
  | param _ => simp [paramFree] at hp
  | prod a b iha ihb | result a b iha ihb =>
      simp only [paramFree, Bool.and_eq_true] at hp
      have ha := iha hp.1; have hb := ihb hp.2
      exact ⟨by simp [send3, send, ha.1, hb.1, ofBool_and],
             by simp [sync3, sync, ha.2, hb.2, ofBool_and]⟩
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih | heap f ih | heapOpt f ih | phantom f ih =>
      simp only [paramFree] at hp
      have hf := ih hp
      exact ⟨by simp [send3, send, hf.1], by simp [sync3, sync, hf.2]⟩
  | shared m t ih | sharedWeak m t ih =>
      simp only [paramFree] at hp
      have ht := ih hp
      cases m with
      | atomic => exact ⟨rfl, rfl⟩
      | mutex => exact ⟨by simp [send3, send, ht.1], by simp [sync3, sync, ht.1]⟩
      | readonly =>
          exact ⟨by simp [send3, send, ht.1, ht.2, ofBool_and],
                 by simp [sync3, sync, ht.1, ht.2, ofBool_and]⟩
      | rwlock =>
          exact ⟨by simp [send3, send, ht.1, ht.2, ofBool_and],
                 by simp [sync3, sync, ht.1, ht.2, ofBool_and]⟩
  | _ => exact ⟨rfl, rfl⟩

private theorem boxable3_nonParam (strict : Bool) (γ : ParamEnv) (τ : STy)
    (hnp : ∀ i, τ ≠ .param i) :
    boxable3 strict γ τ =
      if isRefCtor τ || isPlainOpt τ || isResult τ then .no else nonView3 strict γ τ := by
  cases τ with
  | param i => exact absurd rfl (hnp i)
  | _ => rfl

private theorem boxable3_ground_exact (strict : Bool) (γ : ParamEnv) (τ : STy)
    (hpf : paramFree τ = true) :
    boxable3 strict γ τ = Pred3.ofBool (boxable τ) := by
  have hnp : ∀ i, τ ≠ .param i := by
    intro i h; subst h; simp [paramFree] at hpf
  rw [boxable3_nonParam strict γ τ hnp]
  simp only [boxable, nonView3]
  cases hr : isRefCtor τ <;> cases ho : isPlainOpt τ <;> cases hres : isResult τ
  · simp [isView3_ground_exact strict γ τ hpf, ofBool_not]
  all_goals simp [Pred3.ofBool]

/-- 核心定理 2（基态精确性）：对任意无自由参数且无别名的闭类型 `τ`，
    15 个槽位的三态求值 `evalSlot3 γ s τ` 与布尔真值 `Pred3.ofBool (evalSlotGround s τ)` 精确相等。 -/
theorem slot3_ground_exact (γ : ParamEnv) (s : SlotName) (τ : STy)
    (_haf : aliasFree τ = true) (hpf : paramFree τ = true) :
    evalSlot3 γ s τ = Pred3.ofBool (evalSlotGround s τ) := by
  cases s with
  | isView => exact isView3_ground_exact false γ τ hpf
  | treeOnly => exact treeOnly3_ground_exact γ τ hpf
  | domainBound => exact domainBound3_ground_exact γ τ hpf
  | arenaStorable => exact arenaStorable3_ground_exact γ τ hpf
  | mayContainStrongGc => exact mayContainStrongGc3_ground_exact γ τ hpf
  | needsDrop => exact needsDrop3_ground_exact γ τ hpf
  | send => exact (send3_sync3_ground_exact γ τ hpf).1
  | sync => exact (send3_sync3_ground_exact γ τ hpf).2
  | trivialCopy => simp [evalSlot3, evalSlotGround, isTrivialCopy, storage5_ground_eq γ τ hpf]
  | uniqueMove => simp [evalSlot3, evalSlotGround, isUniqueMove, storage5_ground_eq γ τ hpf]
  | sharedValue => simp [evalSlot3, evalSlotGround, isSharedValue, storage5_ground_eq γ τ hpf]
  | nonView =>
      simp only [evalSlot3, evalSlotGround, nonView3, nonView]
      rw [isView3_ground_exact false γ τ hpf, ofBool_not]
  | nonViewStrict =>
      simp only [evalSlot3, evalSlotGround, nonView3, nonView]
      rw [isView3_ground_exact true γ τ hpf, ofBool_not]
  | boxable => exact boxable3_ground_exact false γ τ hpf
  | boxableStrict => exact boxable3_ground_exact true γ τ hpf
  | isExclusiveView => exact isExclusiveView3_ground_exact γ τ hpf
  | ffiSafe => exact ffiSafe3_ground_exact γ τ hpf

/-! #### 代入健全性引理（按槽位归纳） -/

private theorem or3_eq_yes {a b : Pred3} : Pred3.or3 a b = .yes ↔ a = .yes ∨ b = .yes := by
  cases a <;> cases b <;> simp [Pred3.or3]

private theorem or3_eq_no {a b : Pred3} : Pred3.or3 a b = .no ↔ a = .no ∧ b = .no := by
  cases a <;> cases b <;> simp [Pred3.or3]

private theorem and3_eq_yes {a b : Pred3} : Pred3.and3 a b = .yes ↔ a = .yes ∧ b = .yes := by
  cases a <;> cases b <;> simp [Pred3.and3]

private theorem isView3_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (isView3 false γ τ = .yes → isView (subst σ τ) = true) ∧
    (isView3 false γ τ = .no → isView (subst σ τ) = false) := by
  induction τ with
  | param i =>
      constructor
      · intro h; simp only [isView3] at h
        cases hnv : (γ i).hasNonView <;> simp [hnv] at h
      · intro h; simp only [isView3] at h
        cases hnv : (γ i).hasNonView with
        | false => simp [hnv] at h
        | true => exact satBound_nonView hnv (hσ i).2.2.1
  | prod a b iha ihb | result a b iha ihb =>
      constructor
      · intro h
        simp only [isView3, or3_eq_yes] at h
        simp only [subst, isView, Bool.or_eq_true]
        cases h with
        | inl ha => exact Or.inl (iha.1 ha)
        | inr hb => exact Or.inr (ihb.1 hb)
      · intro h
        simp only [isView3, or3_eq_no] at h
        simp [subst, isView, iha.2 h.1, ihb.2 h.2]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih =>
      exact ⟨fun h => ih.1 h, fun h => ih.2 h⟩
  | _ => exact ⟨by intro h; simp [isView3] at h; try rfl, by intro h; simp [isView3] at h; try rfl⟩

private theorem isView3_strict_no_imp (γ : ParamEnv) (τ : STy) :
    isView3 true γ τ = .no → isView3 false γ τ = .no := by
  induction τ with
  | param i =>
      intro h; simp only [isView3] at h ⊢
      cases hnv : (γ i).hasNonView <;> simp [hnv] at h ⊢
  | prod a b iha ihb | result a b iha ihb =>
      intro h; simp only [isView3, or3_eq_no] at h ⊢
      exact ⟨iha h.1, ihb h.2⟩
  | struct _ f ih | enum _ f ih | opt f ih | array f ih => exact ih
  | _ => intro h; exact h

private theorem isExclusiveView3_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (isExclusiveView3 γ τ = .yes → isExclusiveView (subst σ τ) = true) ∧
    (isExclusiveView3 γ τ = .no → isExclusiveView (subst σ τ) = false) := by
  induction τ with
  | param i =>
      constructor
      · intro h; simp [isExclusiveView3] at h
      · intro _; exact (hσ i).2.2.2
  | prod a b iha ihb | result a b iha ihb =>
      constructor
      · intro h
        simp only [isExclusiveView3, or3_eq_yes] at h
        simp only [subst, isExclusiveView, Bool.or_eq_true]
        cases h with
        | inl ha => exact Or.inl (iha.1 ha)
        | inr hb => exact Or.inr (ihb.1 hb)
      · intro h
        simp only [isExclusiveView3, or3_eq_no] at h
        simp [subst, isExclusiveView, iha.2 h.1, ihb.2 h.2]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih =>
      exact ⟨fun h => ih.1 h, fun h => ih.2 h⟩
  | _ => exact ⟨by intro h; simp [isExclusiveView3] at h; try rfl, by intro h; simp [isExclusiveView3] at h; try rfl⟩

private theorem treeOnly3_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (treeOnly3 γ τ = .yes → treeOnly (subst σ τ) = true) ∧
    (treeOnly3 γ τ = .no → treeOnly (subst σ τ) = false) := by
  induction τ with
  | param i =>
      constructor
      · intro h; simp only [treeOnly3] at h
        cases hc : ((γ i).hasSend || (γ i).hasSync || (γ i).hasTrivialCopy) <;> simp [hc] at h
      · intro h; simp only [treeOnly3] at h
        cases hc : ((γ i).hasSend || (γ i).hasSync || (γ i).hasTrivialCopy) with
        | false => simp [hc] at h
        | true => exact satBound_treeOnly_false hc (hσ i).2.2.1
  | prod a b iha ihb | result a b iha ihb =>
      constructor
      · intro h; simp only [treeOnly3, or3_eq_yes] at h
        simp only [subst, treeOnly, Bool.or_eq_true]
        cases h with
        | inl ha => exact Or.inl (iha.1 ha)
        | inr hb => exact Or.inr (ihb.1 hb)
      · intro h; simp only [treeOnly3, or3_eq_no] at h
        simp [subst, treeOnly, iha.2 h.1, ihb.2 h.2]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih
  | heap f ih | heapOpt f ih | slice f ih | mutSlice f ih | gc f ih | gcOpt f ih | gcWeak f ih
  | arena f ih | arenaMut f ih | phantom f ih | shared _ f ih | sharedWeak _ f ih =>
      exact ⟨fun h => ih.1 h, fun h => ih.2 h⟩
  | _ => exact ⟨by intro h; simp [treeOnly3] at h; try rfl, by intro h; simp [treeOnly3] at h; try rfl⟩

private theorem domainBound3_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (domainBound3 γ τ = .yes → domainBound (subst σ τ) = true) ∧
    (domainBound3 γ τ = .no → domainBound (subst σ τ) = false) := by
  induction τ with
  | param i =>
      constructor
      · intro h; simp only [domainBound3] at h
        cases hc : ((γ i).hasSend || (γ i).hasSync) <;> simp [hc] at h
      · intro h; simp only [domainBound3] at h
        cases hc : ((γ i).hasSend || (γ i).hasSync) with
        | false => simp [hc] at h
        | true => exact satBound_domainBound_false hc (hσ i).2.2.1
  | prod a b iha ihb | result a b iha ihb =>
      constructor
      · intro h; simp only [domainBound3, or3_eq_yes] at h
        simp only [subst, domainBound, Bool.or_eq_true]
        cases h with
        | inl ha => exact Or.inl (iha.1 ha)
        | inr hb => exact Or.inr (ihb.1 hb)
      · intro h; simp only [domainBound3, or3_eq_no] at h
        simp [subst, domainBound, iha.2 h.1, ihb.2 h.2]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih
  | heap f ih | heapOpt f ih | slice f ih | mutSlice f ih | phantom f ih =>
      exact ⟨fun h => ih.1 h, fun h => ih.2 h⟩
  | _ => exact ⟨by intro h; simp [domainBound3] at h; try rfl, by intro h; simp [domainBound3] at h; try rfl⟩

private theorem mayContainStrongGc3_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (mayContainStrongGc3 γ τ = .yes → mayContainStrongGc (subst σ τ) = true) ∧
    (mayContainStrongGc3 γ τ = .no → mayContainStrongGc (subst σ τ) = false) := by
  induction τ with
  | param i =>
      constructor
      · intro h; simp only [mayContainStrongGc3] at h
        cases hc : ((γ i).hasTrivialCopy || (γ i).hasSend || (γ i).hasSync) <;> simp [hc] at h
      · intro h; simp only [mayContainStrongGc3] at h
        cases hc : ((γ i).hasTrivialCopy || (γ i).hasSend || (γ i).hasSync) with
        | false => simp [hc] at h
        | true => exact satBound_strongGc_false hc (hσ i).2.2.1
  | prod a b iha ihb | result a b iha ihb =>
      constructor
      · intro h; simp only [mayContainStrongGc3, or3_eq_yes] at h
        simp only [subst, mayContainStrongGc, Bool.or_eq_true]
        cases h with
        | inl ha => exact Or.inl (iha.1 ha)
        | inr hb => exact Or.inr (ihb.1 hb)
      · intro h; simp only [mayContainStrongGc3, or3_eq_no] at h
        simp [subst, mayContainStrongGc, iha.2 h.1, ihb.2 h.2]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih
  | heap f ih | heapOpt f ih | slice f ih | mutSlice f ih | phantom f ih | shared _ f ih | sharedWeak _ f ih =>
      exact ⟨fun h => ih.1 h, fun h => ih.2 h⟩
  | _ => exact ⟨by intro h; simp [mayContainStrongGc3] at h; try rfl, by intro h; simp [mayContainStrongGc3] at h; try rfl⟩

private theorem needsDrop3_subst_no (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    needsDrop3 γ τ = .no → needsDrop (subst σ τ) = false := by
  induction τ with
  | param i =>
      intro h; simp only [needsDrop3] at h
      cases ht : (γ i).hasTrivialCopy with
      | false => simp [ht] at h
      | true => exact storage5_trivial_not_needsDrop (σ i) (satBound_trivialCopy ht (hσ i).2.2.1)
  | prod a b iha ihb | result a b iha ihb =>
      intro h; simp only [needsDrop3, or3_eq_no] at h
      simp [subst, needsDrop, iha h.1, ihb h.2]
  | struct hook f ih | enum hook f ih =>
      intro h; simp only [needsDrop3] at h
      cases he : hook.isEmpty with
      | false => simp [he] at h
      | true => simp [he] at h; simp [subst, needsDrop, he, ih h]
  | opt f ih | array f ih | phantom f ih => intro h; exact ih h
  | _ => intro h; simp [needsDrop3] at h; try rfl

private theorem arenaStorable3_subst_yes (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    arenaStorable3 γ τ = .yes → arenaStorable (subst σ τ) = true := by
  induction τ with
  | param i =>
      intro h; simp only [arenaStorable3] at h
      cases ha : (γ i).hasArenaStorable with
      | false => simp [ha] at h
      | true => exact satBound_arenaStorable ha (hσ i).2.2.1
  | prod a b iha ihb | result a b iha ihb =>
      intro h; simp only [arenaStorable3, and3_eq_yes] at h
      simp [subst, arenaStorable, iha h.1, ihb h.2]
  | struct hook f ih | enum hook f ih =>
      intro h; simp only [arenaStorable3] at h
      cases he : hook.isEmpty with
      | false => simp [he] at h
      | true => simp [he] at h; simp [subst, arenaStorable, he, ih h]
  | opt f ih | array f ih | phantom f ih => intro h; exact ih h
  | _ => intro h; simp [arenaStorable3] at h; try rfl

private theorem ffiSafe3_subst_yes (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    ffiSafe3 γ τ = .yes → ffiSafe (subst σ τ) = true := by
  induction τ with
  | param i =>
      intro h; simp only [ffiSafe3] at h
      cases hf : (γ i).hasFfiSafe with
      | false => simp [hf] at h
      | true => exact satBound_ffiSafe hf (hσ i).2.2.1
  | scalar k => cases k <;> intro h <;> simp [ffiSafe3, ffiSafe, subst] at h ⊢
  | array t ih => intro h; simp only [ffiSafe3] at h; simp [subst, ffiSafe, ih h]
  | raw t ih | rawMut t ih =>
      intro h; simp only [ffiSafe3] at h
      cases hu : (t == .unit) with
      | true =>
          have ht : t = .unit := beq_iff_eq.mp hu
          subst ht; simp [subst, ffiSafe]
      | false =>
          simp [hu] at h
          simp [subst, ffiSafe, ih h]
  | opt t ih =>
      intro h
      cases t with
      | raw _ | rawMut _ => exact ih h
      | _ => simp [ffiSafe3] at h
  | _ => intro h; simp [ffiSafe3] at h

private theorem isScalar_subst_preserve (σ : Nat → STy) (t : STy) :
    isScalar t = true → isScalar (subst σ t) = true := by
  cases t <;> simp [isScalar, subst]

private theorem send3_sync3_subst_yes (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (send3 γ τ = .yes → send (subst σ τ) = true) ∧
    (sync3 γ τ = .yes → sync (subst σ τ) = true) := by
  induction τ with
  | param i =>
      constructor
      · intro h; simp only [send3] at h
        cases hs : (γ i).hasSend with
        | false => simp [hs] at h
        | true => exact satBound_send hs (hσ i).2.2.1
      · intro h; simp only [sync3] at h
        cases hs : (γ i).hasSync with
        | false => simp [hs] at h
        | true => exact satBound_sync hs (hσ i).2.2.1
  | prod a b iha ihb | result a b iha ihb =>
      constructor
      · intro h; simp only [send3, and3_eq_yes] at h; simp [subst, send, iha.1 h.1, ihb.1 h.2]
      · intro h; simp only [sync3, and3_eq_yes] at h; simp [subst, sync, iha.2 h.1, ihb.2 h.2]
  | struct _ f ih | enum _ f ih | opt f ih | array f ih | vec f ih | inlineBuf f ih | heap f ih | heapOpt f ih | phantom f ih =>
      exact ⟨fun h => ih.1 h, fun h => ih.2 h⟩
  | shared m t ih | sharedWeak m t ih =>
      cases m with
      | atomic =>
          constructor
          · intro h; simp only [send3] at h
            cases hs : isScalar t with
            | false => simp [hs, Pred3.ofBool] at h
            | true => simp [subst, send, isScalar_subst_preserve σ t hs]
          · intro h; simp only [sync3] at h
            cases hs : isScalar t with
            | false => simp [hs, Pred3.ofBool] at h
            | true => simp [subst, sync, isScalar_subst_preserve σ t hs]
      | mutex =>
          exact ⟨fun h => ih.1 h, fun h => ih.1 h⟩
      | readonly =>
          constructor
          · intro h; simp only [send3, and3_eq_yes] at h; simp [subst, send, ih.1 h.1, ih.2 h.2]
          · intro h; simp only [sync3, and3_eq_yes] at h; simp [subst, sync, ih.1 h.1, ih.2 h.2]
      | rwlock =>
          constructor
          · intro h; simp only [send3, and3_eq_yes] at h; simp [subst, send, ih.1 h.1, ih.2 h.2]
          · intro h; simp only [sync3, and3_eq_yes] at h; simp [subst, sync, ih.1 h.1, ih.2 h.2]
  | _ => exact ⟨by intro h; simp [send3] at h; try rfl, by intro h; simp [sync3] at h; try rfl⟩

private theorem storage5_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (storage5 γ τ = .trivial → storage5 (fun _ => .bare) (subst σ τ) = .trivial) ∧
    (storage5 γ τ = .shared → storage5 (fun _ => .bare) (subst σ τ) = .shared) ∧
    (storage5 γ τ = .unique → storage5 (fun _ => .bare) (subst σ τ) = .unique) := by
  induction τ with
  | param i =>
      refine ⟨?_, ?_, ?_⟩
      · intro h; simp only [storage5] at h
        cases h1 : (γ i).hasTrivialCopy with
        | true => exact satBound_trivialCopy h1 (hσ i).2.2.1
        | false =>
            cases h2 : (γ i).hasSharedValue <;> cases h3 : (γ i).hasUniqueMove <;>
              simp [h1, h2, h3] at h
      · intro h; simp only [storage5] at h
        cases h1 : (γ i).hasTrivialCopy with
        | true => simp [h1] at h
        | false =>
            cases h2 : (γ i).hasSharedValue with
            | true => exact satBound_sharedValue h2 (hσ i).2.2.1
            | false => cases h3 : (γ i).hasUniqueMove <;> simp [h1, h2, h3] at h
      · intro h; simp only [storage5] at h
        cases h1 : (γ i).hasTrivialCopy with
        | true => simp [h1] at h
        | false =>
            cases h2 : (γ i).hasSharedValue with
            | true => simp [h1, h2] at h
            | false =>
                cases h3 : (γ i).hasUniqueMove with
                | true => exact satBound_uniqueMove h3 (hσ i).2.2.1
                | false => simp [h1, h2, h3] at h
  | prod a b iha ihb | result a b iha ihb =>
      refine ⟨?_, ?_, ?_⟩
      · intro h; have ⟨ha, hb⟩ := combine_eq_trivial.mp h
        simp [subst, storage5, iha.1 ha, ihb.1 hb, Storage5.combine]
      · intro h
        rcases combine_eq_shared.mp h with ⟨ha, hb⟩ | ⟨ha, hb⟩ | ⟨ha, hb⟩
        · simp [subst, storage5, iha.2.1 ha, ihb.2.1 hb, Storage5.combine]
        · simp [subst, storage5, iha.2.1 ha, ihb.1 hb, Storage5.combine]
        · simp [subst, storage5, iha.1 ha, ihb.2.1 hb, Storage5.combine]
      · intro h
        rcases combine_eq_unique.mp h with ha | hb
        · simp [subst, storage5, iha.2.2 ha, Storage5.combine]
        · simp only [subst, storage5, ihb.2.2 hb]
          cases storage5 (fun _ => .bare) (subst σ a) <;> rfl
  | struct hook f ih | enum hook f ih =>
      refine ⟨?_, ?_, ?_⟩
      · intro h; simp only [storage5] at h
        cases he : hook.isEmpty with
        | false => simp [he] at h
        | true => simp [he] at h; simp [subst, storage5, he, ih.1 h]
      · intro h; simp only [storage5] at h
        cases he : hook.isEmpty with
        | false => simp [he] at h
        | true => simp [he] at h; simp [subst, storage5, he, ih.2.1 h]
      · intro h; simp only [storage5] at h
        cases he : hook.isEmpty with
        | false => simp [subst, storage5, he]
        | true => simp [he] at h; simp [subst, storage5, he, ih.2.2 h]
  | opt f ih | array f ih | phantom f ih => exact ih
  | _ =>
      refine ⟨?_, ?_, ?_⟩ <;> (intro h; simp [storage5] at h; try rfl)

private theorem subst_preserves_shape_flags (σ : Nat → STy) (τ : STy) (hnp : ∀ i, τ ≠ .param i) :
    isRefCtor (subst σ τ) = isRefCtor τ ∧
    isPlainOpt (subst σ τ) = isPlainOpt τ ∧
    isResult (subst σ τ) = isResult τ := by
  cases τ with
  | param i => exact absurd rfl (hnp i)
  | _ => exact ⟨rfl, rfl, rfl⟩

private theorem boxable3_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (τ : STy) :
    (boxable3 false γ τ = .yes → boxable (subst σ τ) = true) ∧
    (boxable3 false γ τ = .no → boxable (subst σ τ) = false) := by
  by_cases hp : ∃ i, τ = .param i
  · rcases hp with ⟨i, rfl⟩
    constructor
    · intro h; simp only [boxable3] at h
      cases hb : (γ i).hasBoxable with
      | false => simp [hb] at h
      | true => exact satBound_boxable hb (hσ i).2.2.1
    · intro h; simp only [boxable3] at h
      cases hb : (γ i).hasBoxable <;> simp [hb] at h
  · have hnp : ∀ i, τ ≠ .param i := fun i h => hp ⟨i, h⟩
    have hsh := subst_preserves_shape_flags σ τ hnp
    rw [boxable3_nonParam false γ τ hnp]
    simp only [nonView3]
    cases hr : isRefCtor τ <;> cases ho : isPlainOpt τ <;> cases hres : isResult τ
    · simp only [Bool.false_or, Bool.false_eq_true, ↓reduceIte]
      constructor
      · intro h
        have hno : isView3 false γ τ = .no := by
          cases hv : isView3 false γ τ <;> simp [Pred3.not3, hv] at h ⊢
        have hiv := (isView3_subst_sound γ σ hσ τ).2 hno
        simp [boxable, hsh.1, hsh.2.1, hsh.2.2, hr, ho, hres, hiv]
      · intro h
        have hyes : isView3 false γ τ = .yes := by
          cases hv : isView3 false γ τ <;> simp [Pred3.not3, hv] at h ⊢
        have hiv := (isView3_subst_sound γ σ hσ τ).1 hyes
        simp [boxable, hiv]
    all_goals
      simp only [Bool.or_true, Bool.true_or, ↓reduceIte]
      constructor
      · intro h; cases h
      · intro _; simp [boxable, hsh.1, hsh.2.1, hsh.2.2, hr, ho, hres]

private theorem boxable3_strict_yes_imp (γ : ParamEnv) (τ : STy) :
    boxable3 true γ τ = .yes → boxable3 false γ τ = .yes := by
  by_cases hp : ∃ i, τ = .param i
  · rcases hp with ⟨i, rfl⟩
    intro h; simp only [boxable3] at h ⊢
    cases hb : (γ i).hasBoxable <;> simp [hb] at h ⊢
  · have hnp : ∀ i, τ ≠ .param i := fun i h => hp ⟨i, h⟩
    rw [boxable3_nonParam true γ τ hnp, boxable3_nonParam false γ τ hnp]
    intro h
    cases hb : (isRefCtor τ || isPlainOpt τ || isResult τ) with
    | true => simp [hb] at h
    | false =>
        simp only [hb, Bool.false_eq_true, ↓reduceIte, nonView3] at h ⊢
        have hno : isView3 true γ τ = .no := by
          cases hv : isView3 true γ τ <;> simp [Pred3.not3, hv] at h ⊢
        rw [isView3_strict_no_imp γ τ hno]; rfl

/-- 核心定理 3（`must` 极性代入健全性）：
    对任意 `must` 槽位（`arenaStorable` / `send` / `sync` / `trivialCopy` / `uniqueMove` /
    `sharedValue` / `nonViewStrict` / `boxableStrict`），若开放求值得 `.yes`，
    则任意合法基态实例化 `σ` 下真值为 `true`。 -/
theorem must_slot_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (s : SlotName) (hpol : IsMustSlot s) (τ : STy)
    (_haf : aliasFree τ = true) (hyes : evalSlot3 γ s τ = .yes) :
    evalSlotGround s (subst σ τ) = true := by
  cases s with
  | arenaStorable => exact arenaStorable3_subst_yes γ σ hσ τ hyes
  | send => exact (send3_sync3_subst_yes γ σ hσ τ).1 hyes
  | sync => exact (send3_sync3_subst_yes γ σ hσ τ).2 hyes
  | trivialCopy =>
      simp only [evalSlot3] at hyes
      have hst : storage5 γ τ = .trivial := by
        cases h : storage5 γ τ <;> first | rfl | (rw [h] at hyes; cases hyes)
      simp [evalSlotGround, isTrivialCopy, (storage5_subst_sound γ σ hσ τ).1 hst]
  | uniqueMove =>
      simp only [evalSlot3] at hyes
      have hst : storage5 γ τ = .unique := by
        cases h : storage5 γ τ <;> first | rfl | (rw [h] at hyes; cases hyes)
      simp [evalSlotGround, isUniqueMove, (storage5_subst_sound γ σ hσ τ).2.2 hst]
  | sharedValue =>
      simp only [evalSlot3] at hyes
      have hst : storage5 γ τ = .shared := by
        cases h : storage5 γ τ <;> first | rfl | (rw [h] at hyes; cases hyes)
      simp [evalSlotGround, isSharedValue, (storage5_subst_sound γ σ hσ τ).2.1 hst]
  | nonViewStrict =>
      simp only [evalSlot3, nonView3] at hyes
      have hno : isView3 true γ τ = .no := by
        cases hv : isView3 true γ τ <;> simp [Pred3.not3, hv] at hyes ⊢
      have hiv := (isView3_subst_sound γ σ hσ τ).2 (isView3_strict_no_imp γ τ hno)
      simp [evalSlotGround, nonView, hiv]
  | boxableStrict =>
      exact (boxable3_subst_sound γ σ hσ τ).1 (boxable3_strict_yes_imp γ τ hyes)
  | ffiSafe => exact ffiSafe3_subst_yes γ σ hσ τ hyes
  | isView | treeOnly | domainBound | mayContainStrongGc | needsDrop | nonView | boxable | isExclusiveView =>
      simp [IsMustSlot, slotPolarity] at hpol

/-- 核心定理 4（`may` 极性代入健全性）：
    对 `may` 槽位（`needsDrop`），若开放求值得 `.no`，则任意合法基态实例化 `σ` 下必为 `false`。 -/
theorem may_slot_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (s : SlotName) (hpol : IsMaySlot s) (τ : STy)
    (_haf : aliasFree τ = true) (hno : evalSlot3 γ s τ = .no) :
    evalSlotGround s (subst σ τ) = false := by
  cases s with
  | needsDrop => exact needsDrop3_subst_no γ σ hσ τ hno
  | _ => simp [IsMaySlot, slotPolarity] at hpol

/-- 核心定理 5（`exact3` 极性代入健全性）：
    对任意 `exact3` 槽位（`isView` / `treeOnly` / `domainBound` / `mayContainStrongGc` /
    `nonView` / `boxable`），`.yes` 推出实例化必真，`.no` 推出实例化必假。 -/
theorem exact3_slot_subst_sound (γ : ParamEnv) (σ : Nat → STy)
    (hσ : GroundSubst γ σ) (s : SlotName) (hpol : IsExact3Slot s) (τ : STy)
    (_haf : aliasFree τ = true) :
    (evalSlot3 γ s τ = .yes → evalSlotGround s (subst σ τ) = true) ∧
    (evalSlot3 γ s τ = .no → evalSlotGround s (subst σ τ) = false) := by
  cases s with
  | isView => exact isView3_subst_sound γ σ hσ τ
  | treeOnly => exact treeOnly3_subst_sound γ σ hσ τ
  | domainBound => exact domainBound3_subst_sound γ σ hσ τ
  | mayContainStrongGc => exact mayContainStrongGc3_subst_sound γ σ hσ τ
  | nonView =>
      constructor
      · intro h; simp only [evalSlot3, nonView3] at h
        have hno : isView3 false γ τ = .no := by
          cases hv : isView3 false γ τ <;> simp [Pred3.not3, hv] at h ⊢
        simp [evalSlotGround, nonView, (isView3_subst_sound γ σ hσ τ).2 hno]
      · intro h; simp only [evalSlot3, nonView3] at h
        have hyes : isView3 false γ τ = .yes := by
          cases hv : isView3 false γ τ <;> simp [Pred3.not3, hv] at h ⊢
        simp [evalSlotGround, nonView, (isView3_subst_sound γ σ hσ τ).1 hyes]
  | boxable => exact boxable3_subst_sound γ σ hσ τ
  | isExclusiveView => exact isExclusiveView3_subst_sound γ σ hσ τ
  | _ => simp [IsExact3Slot, slotPolarity] at hpol

/-! ### 派生预言机向量导出（`formal/vectors/f1_predicates.json`，schemaVersion = 1） -/

/-- `FIXTURE_PRELUDE` 对应别名环境（与 `compiler/tools/formal_diff.ts` 严格 1:1 对齐）。 -/
def fixtureAliasEnv : AliasEnv where
  nullary
    | 0 => some (.handle (.scalar .i64))
    | 1 => some (.handle (.opt (.scalar .i64)))
    | 2 => some (.arena (.scalar .i64))
    | 3 => some (.gcWeak (.scalar .i64))
    | 4 => some (.scalar .i64)
    | _ => none
  unary
    | 0 => some (.handle (.param 0))
    | 1 => some (.heap (.param 0))
    | 2 => some (.opt (.param 0))
    | 3 => some (.arena (.param 0))
    | 4 => some (.arenaMut (.param 0))
    | 5 => some (.arena (.slice (.param 0)))
    | 6 => some (.borrow (.param 0))
    | 7 => some (.gcWeak (.param 0))
    | _ => none

private def needsParenForOpt : STy → Bool
  | .dyn | .mutDyn | .fnTy | .opt _ | .slice _ | .mutSlice _ | .array _ | .result _ _
  | .heap _ | .heapOpt _ | .gc _ | .gcOpt _ | .gcWeak _
  | .handle _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .arena _ | .arenaMut _ | .arenaStr
  | .raw _ | .rawMut _ | .shared _ _ | .sharedWeak _ _
  | .heapDyn | .heapFn | .gcDyn | .gcFn => true
  | _ => false

private def needsParenForRefInner : STy → Bool
  | .opt _ | .result _ _
  | .heap _ | .heapOpt _ | .gc _ | .gcOpt _ | .gcWeak _
  | .handle _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .arena _ | .arenaMut _ | .arenaStr
  | .raw _ | .rawMut _ | .shared _ _ | .sharedWeak _ _
  | .heapDyn | .heapFn | .gcDyn | .gcFn => true
  | _ => false

private def needsParenForElem : STy → Bool
  | .opt _ | .result _ _ | .dyn | .mutDyn | .mutSlice _ | .fnTy
  | .heap _ | .heapOpt _ | .gc _ | .gcOpt _ | .gcWeak _
  | .handle _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .arena _ | .arenaMut _ | .arenaStr
  | .raw _ | .rawMut _ | .shared _ _ | .sharedWeak _ _
  | .heapDyn | .heapFn | .gcDyn | .gcFn => true
  | _ => false

/-- 将 `STy` 确定性地渲染为 Jenny 类型写法；不在白名单内的构造返 `none`（失败关闭 FC-11）。 -/
def renderJennyType : STy → Option String
  | .scalar .bool => some "bool"
  | .scalar .i64 => some "i64"
  | .scalar .char => some "char"
  | .lit => some "literal"
  | .unit => some "void"
  | .str => some "str"
  | .string => some "String"
  | .slice t => do
      let s ← renderJennyType t
      let inner := if needsParenForElem t then s!"({s})" else s
      some s!"[]{inner}"
  | .mutSlice t => do
      let s ← renderJennyType t
      let inner := if needsParenForElem t then s!"({s})" else s
      some s!"mut []{inner}"
  | .opt t => do
      let s ← renderJennyType t
      let base := if needsParenForOpt t then s!"({s})" else s
      some s!"{base}?"
  | .prod a b => do
      let sa ← renderJennyType a
      let sb ← renderJennyType b
      some s!"({sa}, {sb})"
  | .result ok err =>
      if err == .enum [] (.scalar .i64) then do
        let sa ← renderJennyType ok
        some s!"{sa} ! Err"
      else none
  | .struct hook f =>
      if hook.isEmpty then
        if f == .str then some "ViewS"
        else if f == .prod (.scalar .i64) (.scalar .bool) then some "Plain2"
        else do
          let sf ← renderJennyType f
          some s!"PlainS<{sf}>"
      else do
        let sf ← renderJennyType f
        some s!"DropS<{sf}>"
  | .enum hook f =>
      if hook.isEmpty then do
        let sf ← renderJennyType f
        some s!"PlainE<{sf}>"
      else do
        let sf ← renderJennyType f
        some s!"DropE<{sf}>"
  | .array t => do
      let s ← renderJennyType t
      let inner := if needsParenForElem t then s!"({s})" else s
      some s!"[2]{inner}"
  | .vec t => do
      let s ← renderJennyType t
      some s!"Vec<{s}>"
  | .inlineBuf t => do
      let s ← renderJennyType t
      some s!"InlineBuf<{s}, 4>"
  | .heap t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"heap {inner}"
  | .heapOpt t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"heap? {inner}"
  | .handleOwn t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"handle(own) {inner}"
  | .handleOwnOpt t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"handle(own)? {inner}"
  | .handle t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"handle {inner}"
  | .borrow t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"borrow {inner}"
  | .borrowMut t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"borrow(mut) {inner}"
  | .arena t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"arena {inner}"
  | .arenaMut t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"arena(mut) {inner}"
  | .arenaStr => some "arena str"
  | .bumpArena => some "BumpArena"
  | .gc t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"gc {inner}"
  | .gcOpt t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"gc? {inner}"
  | .gcWeak t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"gc(weak) {inner}"
  | .dyn => some "dyn P"
  | .mutDyn => some "mut dyn P"
  | .fnTy => some "fn(i64) -> i64"
  | .heapDyn => some "heap dyn P"
  | .heapFn => some "heap fn(i64) -> i64"
  | .gcDyn => some "gc dyn P"
  | .gcFn => some "gc fn(i64) -> i64"
  | .raw t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"raw {inner}"
  | .rawMut t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"raw(mut) {inner}"
  | .phantom t => do
      let s ← renderJennyType t
      some s!"Phantom<{s}>"
  | .shared .readonly t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"shared(readonly) {inner}"
  | .shared .rwlock t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"shared(rwlock) {inner}"
  | .shared .mutex t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"shared(mutex) {inner}"
  | .shared .atomic t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"shared(atomic) {inner}"
  | .sharedWeak .readonly t => do
      let s ← renderJennyType t
      let inner := if needsParenForRefInner t then s!"({s})" else s
      some s!"shared(weak) {inner}"
  | .sharedWeak _ _ => none
  | .fiber => some "Fiber"
  | .param 0 => some "T"
  | .param 1 => some "U"
  | .param _ => none
  | .alias0 0 => some "AliasHandle"
  | .alias0 1 => some "AliasHandleOpt"
  | .alias0 2 => some "AliasArena"
  | .alias0 3 => some "AliasGcWeak"
  | .alias0 4 => some "AliasI64"
  | .alias0 _ => none
  | .alias1 id arg => do
      let sa ← renderJennyType arg
      match id with
      | 0 => some s!"AliasWrap<{sa}>"
      | 1 => some s!"AliasHeap<{sa}>"
      | 2 => some s!"AliasOpt<{sa}>"
      | 3 => some s!"AliasArena1<{sa}>"
      | 4 => some s!"AliasArenaMut1<{sa}>"
      | 5 => some s!"AliasArenaSlice1<{sa}>"
      | 6 => some s!"AliasBorrow1<{sa}>"
      | 7 => some s!"AliasGcWeak1<{sa}>"
      | _ => none

private def pred3Json : Pred3 → String
  | .yes => "yes"
  | .no => "no"
  | .deferred => "deferred"

private def pdiagStr : PDiag → String
  | .E0202 => "E0202" | .E0203 => "E0203" | .E0211 => "E0211" | .E0221 => "E0221"
  | .E0227 => "E0227" | .E0106 => "E0106" | .E0301 => "E0301" | .E0302 => "E0302"
  | .E0304 => "E0304" | .E0305 => "E0305" | .E0323 => "E0323" | .E0326 => "E0326"
  | .E0327 => "E0327" | .E0331 => "E0331" | .E0335 => "E0335" | .E0339 => "E0339"
  | .E0353 => "E0353" | .E0515 => "E0515" | .E0516 => "E0516" | .E0704 => "E0704"
  | .gapAtomicScalar => "gapAtomicScalar"

private def boundToTypeParam (name : String) : ParamBound → String
  | .bare => name
  | .nonView => s!"{name}: NonView"
  | .boxable => s!"{name}: Boxable"
  | .trivialCopy => s!"{name}: TrivialCopy"
  | .arenaStorable => s!"{name}: ArenaStorable"
  | .boxableArena => s!"{name}: Boxable + ArenaStorable"
  | .sharedValue => s!"{name}: SharedValue"
  | .uniqueMove => s!"{name}: UniqueMove"
  | .send => s!"{name}: Send"
  | .sync => s!"{name}: Sync"
  | .sendSync => s!"{name}: Send + Sync"
  | .ffiSafe => s!"{name}: FfiSafe"

private def mkEnv (bs : List ParamBound) : ParamEnv :=
  fun i => bs[i]?.getD .bare

private def mkTypeParams (bs : List ParamBound) : List String :=
  match bs with
  | [] => []
  | [b0] => [boundToTypeParam "T" b0]
  | b0 :: b1 :: _ => [boundToTypeParam "T" b0, boundToTypeParam "U" b1]

private def jsonEscape (s : String) : String :=
  s.foldl (fun acc c =>
    match c with
    | '\\' => acc ++ "\\\\"
    | '"' => acc ++ "\\\""
    | '\n' => acc ++ "\\n"
    | '\r' => acc ++ "\\r"
    | '\t' => acc ++ "\\t"
    | _ => acc.push c) ""

private def jsonStr (s : String) : String :=
  "\"" ++ jsonEscape s ++ "\""

private def jsonStrList (xs : List String) : String :=
  "[" ++ String.intercalate ", " (xs.map jsonStr) ++ "]"

private def dedupSorted (xs : List String) : List String :=
  let sorted := xs.mergeSort (· ≤ ·)
  sorted.foldr (fun x acc =>
    match acc with
    | y :: _ => if x == y then acc else x :: acc
    | [] => [x]) []

/-- 结构化检查 `Vec<T: NonView>` 约束（仅用于 R8 矩阵反例导出：具体视图报 `E0203`，裸形参缺 `NonView` 报 `E0515`）。 -/
private def checkVecNonView (γ : ParamEnv) : STy → Option PDiag
  | .vec u =>
      if evalSlot3 γ .isView u == .yes then some .E0203
      else if evalSlot3 γ .nonViewStrict u == .yes then checkVecNonView γ u
      else some .E0515
  | .inlineBuf u =>
      if evalSlot3 γ .nonViewStrict u == .yes then checkVecNonView γ u
      else some .E0515
  | .opt t | .slice t | .mutSlice t | .array t | .heap t | .heapOpt t
  | .gc t | .gcOpt t | .gcWeak t | .arena t | .arenaMut t
  | .handle t | .handleOwn t | .handleOwnOpt t | .borrow t | .borrowMut t
  | .raw t | .rawMut t | .phantom t | .shared _ t | .sharedWeak _ t => checkVecNonView γ t
  | .prod a b | .result a b => checkVecNonView γ a <|> checkVecNonView γ b
  | .struct _ f | .enum _ f => checkVecNonView γ f
  | _ => none

/-- P-38 Q10=A：任意泛型类型实参满足 `IsExclusiveView` 一律报 `E0515`（沿未展开语法树检查）。 -/
private def checkExclusiveGenericArg : STy → Option PDiag
  | .vec u | .inlineBuf u => if isExclusiveView u then some .E0515 else checkExclusiveGenericArg u
  | .struct _ f | .enum _ f => if isExclusiveView f then some .E0515 else checkExclusiveGenericArg f
  | .alias1 _ arg => if isExclusiveView arg then some .E0515 else checkExclusiveGenericArg arg
  | .opt t | .slice t | .mutSlice t | .array t | .heap t | .heapOpt t
  | .gc t | .gcOpt t | .gcWeak t | .arena t | .arenaMut t
  | .handle t | .handleOwn t | .handleOwnOpt t | .borrow t | .borrowMut t
  | .raw t | .rawMut t | .phantom t | .shared _ t | .sharedWeak _ t => checkExclusiveGenericArg t
  | .prod a b | .result a b => checkExclusiveGenericArg a <|> checkExclusiveGenericArg b
  | _ => none

/-- 导出矩阵用例的精确期望诊断码集合（按设计卡复核补充项 7：精确码集合相等，含 `<ctor> ((dyn P)?)` 级联双码与 P-38 Q4/Q10）。 -/
private def matrixExpectedDiags (phase : CheckPhase) (γ : ParamEnv) (t : STy) : List String :=
  let nf := unfold fixtureAliasEnv t
  let base : List String :=
    match checkNF phase nf with
    | some d => [pdiagStr d]
    | none => []
  let dynOptCascade : List String :=
    match phase, nf with
    | .source, .heap (.opt .dyn) | .source, .heapOpt (.opt .dyn)
    | .source, .gc (.opt .dyn) | .source, .gcOpt (.opt .dyn) | .source, .gcWeak (.opt .dyn)
    | .source, .handle (.opt .dyn) | .source, .handleOwn (.opt .dyn) | .source, .handleOwnOpt (.opt .dyn)
    | .source, .borrow (.opt .dyn) | .source, .borrowMut (.opt .dyn)
    | .source, .heap (.opt .mutDyn) | .source, .heapOpt (.opt .mutDyn)
    | .source, .gc (.opt .mutDyn) | .source, .gcOpt (.opt .mutDyn) | .source, .gcWeak (.opt .mutDyn)
    | .source, .handle (.opt .mutDyn) | .source, .handleOwn (.opt .mutDyn) | .source, .handleOwnOpt (.opt .mutDyn)
    | .source, .borrow (.opt .mutDyn) | .source, .borrowMut (.opt .mutDyn) => ["E0203"]
    | .source, .arena (.opt .dyn) | .source, .arenaMut (.opt .dyn)
    | .source, .arena (.opt .mutDyn) | .source, .arenaMut (.opt .mutDyn) => ["E0327"]
    | _, _ => []
  let vecBound : List String :=
    match checkVecNonView γ nf with
    | some d => [pdiagStr d]
    | none => []
  let exclField : List String :=
    if isExclusiveView nf then ["E0203"] else []
  let exclGeneric : List String :=
    match checkExclusiveGenericArg t with
    | some d => [pdiagStr d]
    | none => []
  dedupSorted (base ++ dynOptCascade ++ vecBound ++ exclField ++ exclGeneric)

structure PredVectorSpec where
  id : String
  sty : STy
  bounds : List ParamBound := []

structure MatrixVectorSpec where
  id : String
  sty : STy
  phase : CheckPhase := .source
  bounds : List ParamBound := []
  extraDecl : Option String := none

private def errTy : STy := .enum [] (.scalar .i64)
private def viewStructTy : STy := .struct [] .str
private def plain2Ty : STy := .struct [] (.prod (.scalar .i64) (.scalar .bool))

/-- 分层确定性谓词向量集合（覆盖 38 构造器、复合传染、P-33 标记、别名、裸与全约束形参）。 -/
def f1PredicateSpecs : List PredVectorSpec := [
  -- [L1] 原语与视图基例
  { id := "pred.scalar.i64", sty := .scalar .i64 },
  { id := "pred.scalar.bool", sty := .scalar .bool },
  { id := "pred.scalar.char", sty := .scalar .char },
  { id := "pred.lit", sty := .lit },
  { id := "pred.unit", sty := .unit },
  { id := "pred.str", sty := .str },
  { id := "pred.string", sty := .string },
  { id := "pred.slice.i64", sty := .slice (.scalar .i64) },
  { id := "pred.slice.string", sty := .slice .string },
  { id := "pred.slice.borrow", sty := .slice (.borrow (.scalar .i64)) },
  { id := "pred.dyn", sty := .dyn },
  { id := "pred.fn", sty := .fnTy },
  { id := "pred.fiber", sty := .fiber },
  { id := "pred.bumpArena", sty := .bumpArena },
  { id := "pred.arenaStr", sty := .arenaStr },
  -- [L2] 13 类引用构造器与擦除载体
  { id := "pred.heap.i64", sty := .heap (.scalar .i64) },
  { id := "pred.heap.string", sty := .heap .string },
  { id := "pred.heapOpt.i64", sty := .heapOpt (.scalar .i64) },
  { id := "pred.heap.handle", sty := .heap (.struct [] (.handle (.scalar .i64))) },
  { id := "pred.heap.gc", sty := .heap (.struct [] (.gc (.scalar .i64))) },
  { id := "pred.heapDyn", sty := .heapDyn },
  { id := "pred.heapFn", sty := .heapFn },
  { id := "pred.gc.i64", sty := .gc (.scalar .i64) },
  { id := "pred.gcOpt.i64", sty := .gcOpt (.scalar .i64) },
  { id := "pred.gcWeak.i64", sty := .gcWeak (.scalar .i64) },
  { id := "pred.gcDyn", sty := .gcDyn },
  { id := "pred.gcFn", sty := .gcFn },
  { id := "pred.handle.i64", sty := .handle (.scalar .i64) },
  { id := "pred.handleOwn.i64", sty := .handleOwn (.scalar .i64) },
  { id := "pred.handleOwnOpt.i64", sty := .handleOwnOpt (.scalar .i64) },
  { id := "pred.handleOwn.string", sty := .handleOwn .string },
  { id := "pred.borrow.i64", sty := .borrow (.scalar .i64) },
  { id := "pred.borrowMut.i64", sty := .borrowMut (.scalar .i64) },
  { id := "pred.arena.i64", sty := .arena (.scalar .i64) },
  { id := "pred.arenaMut.i64", sty := .arenaMut (.scalar .i64) },
  { id := "pred.arena.slice.i64", sty := .arena (.slice (.scalar .i64)) },
  { id := "pred.raw.i64", sty := .raw (.scalar .i64) },
  { id := "pred.raw.void", sty := .raw .unit },
  { id := "pred.rawMut.i64", sty := .rawMut (.scalar .i64) },
  { id := "pred.rawMut.void", sty := .rawMut .unit },
  { id := "pred.opt.raw.i64", sty := .opt (.raw (.scalar .i64)) },
  { id := "pred.opt.rawMut.i64", sty := .opt (.rawMut (.scalar .i64)) },
  { id := "pred.phantom.i64", sty := .phantom (.scalar .i64) },
  { id := "pred.phantom.string", sty := .phantom .string },
  { id := "pred.phantom.gc", sty := .phantom (.gc (.scalar .i64)) },
  { id := "pred.phantom.borrow", sty := .phantom (.borrow (.scalar .i64)) },
  { id := "pred.param.ffiSafe", sty := .param 0, bounds := [.ffiSafe] },
  { id := "pred.shared.readonly.i64", sty := .shared .readonly (.scalar .i64) },
  { id := "pred.shared.rwlock.i64", sty := .shared .rwlock (.scalar .i64) },
  { id := "pred.shared.mutex.i64", sty := .shared .mutex (.scalar .i64) },
  { id := "pred.shared.atomic.i64", sty := .shared .atomic (.scalar .i64) },
  { id := "pred.shared.atomic.bool", sty := .shared .atomic (.scalar .bool) },
  { id := "pred.sharedWeak.readonly.i64", sty := .sharedWeak .readonly (.scalar .i64) },
  { id := "pred.shared.mutex.string", sty := .shared .mutex .string },
  -- [L3] 容器、复合结构、析构钩子、T? 与 T ! E
  { id := "pred.vec.i64", sty := .vec (.scalar .i64) },
  { id := "pred.vec.string", sty := .vec .string },
  { id := "pred.vec.handle", sty := .vec (.handle (.scalar .i64)) },
  { id := "pred.vec.gc", sty := .vec (.gc (.scalar .i64)) },
  { id := "pred.inlineBuf.i64", sty := .inlineBuf (.scalar .i64) },
  { id := "pred.inlineBuf.string", sty := .inlineBuf .string },
  { id := "pred.inlineBuf.handle", sty := .inlineBuf (.handle (.scalar .i64)) },
  { id := "pred.inlineBuf.gc", sty := .inlineBuf (.gc (.scalar .i64)) },
  { id := "pred.array.i64", sty := .array (.scalar .i64) },
  { id := "pred.array.str", sty := .array .str },
  { id := "pred.array.string", sty := .array .string },
  { id := "pred.array.heap", sty := .array (.heap (.scalar .i64)) },
  { id := "pred.opt.i64", sty := .opt (.scalar .i64) },
  { id := "pred.opt.str", sty := .opt .str },
  { id := "pred.opt.string", sty := .opt .string },
  { id := "pred.opt.opt.i64", sty := .opt (.opt (.scalar .i64)) },
  { id := "pred.opt.heapDyn", sty := .opt .heapDyn },
  { id := "pred.opt.gcFn", sty := .opt .gcFn },
  { id := "pred.prod.i64.bool", sty := .prod (.scalar .i64) (.scalar .bool) },
  { id := "pred.prod.i64.str", sty := .prod (.scalar .i64) .str },
  { id := "pred.prod.string.str", sty := .prod .string .str },
  { id := "pred.prod.heap.string", sty := .prod (.heap (.scalar .i64)) .string },
  { id := "pred.prod.heap.str", sty := .prod (.heap (.scalar .i64)) .str },
  { id := "pred.prod.handle.gcWeak", sty := .prod (.handle (.scalar .i64)) (.gcWeak (.scalar .i64)) },
  { id := "pred.prod.i64.unit", sty := .prod (.scalar .i64) .unit },
  { id := "pred.result.i64.err", sty := .result (.scalar .i64) errTy },
  { id := "pred.result.str.err", sty := .result .str errTy },
  { id := "pred.result.string.err", sty := .result .string errTy },
  { id := "pred.result.heap.err", sty := .result (.heap (.scalar .i64)) errTy },
  { id := "pred.struct.plain2", sty := plain2Ty },
  { id := "pred.struct.viewS", sty := viewStructTy },
  { id := "pred.struct.plain.handle", sty := .struct [] (.handle (.scalar .i64)) },
  { id := "pred.struct.plain.string", sty := .struct [] .string },
  { id := "pred.struct.drop.i64", sty := .struct [.io] (.scalar .i64) },
  { id := "pred.struct.drop.string", sty := .struct [.io] .string },
  { id := "pred.enum.plain.i64", sty := .enum [] (.scalar .i64) },
  { id := "pred.enum.plain.str", sty := .enum [] .str },
  { id := "pred.enum.drop.i64", sty := .enum [.io] (.scalar .i64) },
  -- [L4] 别名展开与 Boxable/NonView 穿透
  { id := "pred.alias.i64", sty := .alias0 4 },
  { id := "pred.alias.handle", sty := .alias0 0 },
  { id := "pred.alias.arena", sty := .alias0 2 },
  { id := "pred.alias.gcWeak", sty := .alias0 3 },
  { id := "pred.alias1.wrap.i64", sty := .alias1 0 (.scalar .i64) },
  { id := "pred.alias1.heap.string", sty := .alias1 1 .string },
  { id := "pred.alias1.opt.i64", sty := .alias1 2 (.scalar .i64) },
  -- [L5] 开放泛型形参：裸形参 + 10 组自动标记约束 + 复合包装
  { id := "pred.param.bare", sty := .param 0, bounds := [.bare] },
  { id := "pred.param.nonView", sty := .param 0, bounds := [.nonView] },
  { id := "pred.param.boxable", sty := .param 0, bounds := [.boxable] },
  { id := "pred.param.trivialCopy", sty := .param 0, bounds := [.trivialCopy] },
  { id := "pred.param.arenaStorable", sty := .param 0, bounds := [.arenaStorable] },
  { id := "pred.param.boxableArena", sty := .param 0, bounds := [.boxableArena] },
  { id := "pred.param.sharedValue", sty := .param 0, bounds := [.sharedValue] },
  { id := "pred.param.uniqueMove", sty := .param 0, bounds := [.uniqueMove] },
  { id := "pred.param.send", sty := .param 0, bounds := [.send] },
  { id := "pred.param.sync", sty := .param 0, bounds := [.sync] },
  { id := "pred.param.sendSync", sty := .param 0, bounds := [.sendSync] },
  { id := "pred.open.opt.bare", sty := .opt (.param 0), bounds := [.bare] },
  { id := "pred.open.array.bare", sty := .array (.param 0), bounds := [.bare] },
  { id := "pred.open.prod.bare.i64", sty := .prod (.param 0) (.scalar .i64), bounds := [.bare] },
  { id := "pred.open.prod.bare.str", sty := .prod (.param 0) .str, bounds := [.bare] },
  { id := "pred.open.prod.bare.heap", sty := .prod (.param 0) (.heap (.scalar .i64)), bounds := [.bare] },
  { id := "pred.open.prod.bare.string", sty := .prod (.param 0) .string, bounds := [.bare] },
  { id := "pred.open.prod.nonView.i64", sty := .prod (.param 0) (.scalar .i64), bounds := [.nonView] },
  { id := "pred.open.prod.trivialCopy.i64", sty := .prod (.param 0) (.scalar .i64), bounds := [.trivialCopy] },
  { id := "pred.open.prod.arenaStorable.i64", sty := .prod (.param 0) (.scalar .i64), bounds := [.arenaStorable] },
  { id := "pred.open.prod.sharedValue.i64", sty := .prod (.param 0) (.scalar .i64), bounds := [.sharedValue] },
  { id := "pred.open.prod.uniqueMove.i64", sty := .prod (.param 0) (.scalar .i64), bounds := [.uniqueMove] },
  { id := "pred.open.struct.plain.bare", sty := .struct [] (.param 0), bounds := [.bare] },
  { id := "pred.open.struct.drop.bare", sty := .struct [.io] (.param 0), bounds := [.bare] },
  { id := "pred.open.struct.plain.trivialCopy", sty := .struct [] (.param 0), bounds := [.trivialCopy] },
  { id := "pred.open.vec.nonView", sty := .vec (.param 0), bounds := [.nonView] },
  { id := "pred.open.vec.send", sty := .vec (.param 0), bounds := [.send] },
  { id := "pred.open.inlineBuf.nonView", sty := .inlineBuf (.param 0), bounds := [.nonView] },
  { id := "pred.open.inlineBuf.send", sty := .inlineBuf (.param 0), bounds := [.send] },
  { id := "pred.open.heap.boxable", sty := .heap (.param 0), bounds := [.boxable] },
  { id := "pred.open.heap.send", sty := .heap (.param 0), bounds := [.send] },
  { id := "pred.open.shared.mutex.send", sty := .shared .mutex (.param 0), bounds := [.send] },
  { id := "pred.open.shared.readonly.sendSync", sty := .shared .readonly (.param 0), bounds := [.sendSync] },
  { id := "pred.open.result.bare.err", sty := .result (.param 0) errTy, bounds := [.bare] },
  { id := "pred.open.result.arena.err", sty := .result (.param 0) errTy, bounds := [.arenaStorable] },
  { id := "pred.open.twoParams.trivial.shared", sty := .prod (.param 0) (.param 1), bounds := [.trivialCopy, .sharedValue] },
  { id := "pred.open.twoParams.send.sync", sty := .prod (.param 0) (.param 1), bounds := [.send, .sync] },
  -- [L6] P-38 独占视图构造器（`mut []T` / `mut dyn P` 及其复合/开放泛型传染）
  { id := "pred.mutSlice.i64", sty := .mutSlice (.scalar .i64) },
  { id := "pred.mutSlice.string", sty := .mutSlice .string },
  { id := "pred.mutSlice.borrow", sty := .mutSlice (.borrow (.scalar .i64)) },
  { id := "pred.mutSlice.gc", sty := .mutSlice (.gc (.scalar .i64)) },
  { id := "pred.mutDyn", sty := .mutDyn },
  { id := "pred.opt.mutSlice.i64", sty := .opt (.mutSlice (.scalar .i64)) },
  { id := "pred.opt.mutDyn", sty := .opt .mutDyn },
  { id := "pred.prod.i64.mutSlice", sty := .prod (.scalar .i64) (.mutSlice (.scalar .i64)) },
  { id := "pred.prod.i64.mutDyn", sty := .prod (.scalar .i64) .mutDyn },
  { id := "pred.result.mutSlice.err", sty := .result (.mutSlice (.scalar .i64)) errTy },
  { id := "pred.array.mutSlice", sty := .array (.mutSlice (.scalar .i64)) },
  { id := "pred.open.mutSlice.bare", sty := .mutSlice (.param 0), bounds := [.bare] },
  { id := "pred.open.prod.bare.mutSlice", sty := .prod (.param 0) (.mutSlice (.scalar .i64)), bounds := [.bare] }
]

/-- 分层确定性组合矩阵向量集合（外层 `?`、13 类构造器 × 7 类内层、`source` vs `inst`、级联、R8 `Vec` 约束）。 -/
def f1MatrixSpecs : List MatrixVectorSpec := [
  -- [M1] 外层 `?`（source）
  { id := "mat.opt.i64", sty := .opt (.scalar .i64) },
  { id := "mat.opt.dyn", sty := .opt .dyn },
  { id := "mat.opt.opt", sty := .opt (.opt (.scalar .i64)) },
  { id := "mat.opt.heap", sty := .opt (.heap (.scalar .i64)) },
  { id := "mat.opt.heapOpt", sty := .opt (.heapOpt (.scalar .i64)) },
  { id := "mat.opt.heapDyn", sty := .opt .heapDyn },
  { id := "mat.opt.heapFn", sty := .opt .heapFn },
  { id := "mat.opt.gc", sty := .opt (.gc (.scalar .i64)) },
  { id := "mat.opt.gcOpt", sty := .opt (.gcOpt (.scalar .i64)) },
  { id := "mat.opt.gcDyn", sty := .opt .gcDyn },
  { id := "mat.opt.gcFn", sty := .opt .gcFn },
  { id := "mat.opt.gcWeak", sty := .opt (.gcWeak (.scalar .i64)) },
  { id := "mat.opt.handle", sty := .opt (.handle (.scalar .i64)) },
  { id := "mat.opt.handleOwn", sty := .opt (.handleOwn (.scalar .i64)) },
  { id := "mat.opt.handleOwnOpt", sty := .opt (.handleOwnOpt (.scalar .i64)) },
  { id := "mat.opt.borrow", sty := .opt (.borrow (.scalar .i64)) },
  { id := "mat.opt.borrowMut", sty := .opt (.borrowMut (.scalar .i64)) },
  { id := "mat.opt.arena", sty := .opt (.arena (.scalar .i64)) },
  { id := "mat.opt.arenaMut", sty := .opt (.arenaMut (.scalar .i64)) },
  { id := "mat.opt.arenaStr", sty := .opt .arenaStr },
  { id := "mat.opt.raw", sty := .opt (.raw (.scalar .i64)) },
  { id := "mat.opt.shared.mutex", sty := .opt (.shared .mutex (.scalar .i64)) },
  { id := "mat.opt.sharedWeak", sty := .opt (.sharedWeak .readonly (.scalar .i64)) },
  -- [M2] 别名外层 `?`（source，含 P20-R11 与 S2.4-0 Q5）
  { id := "mat.alias.opt.handle", sty := .opt (.alias0 0) },
  { id := "mat.alias.handleOpt.inner", sty := .alias0 1,
    extraDecl := some "pub type AliasHandleOpt = handle i64?" },
  { id := "mat.alias.opt.arena", sty := .opt (.alias0 2) },
  { id := "mat.alias.opt.gcWeak", sty := .opt (.alias0 3) },
  -- [M3] `heap` / `heap?` 行
  { id := "mat.heap.i64", sty := .heap (.scalar .i64) },
  { id := "mat.heap.string", sty := .heap .string },
  { id := "mat.heap.vec", sty := .heap (.vec (.scalar .i64)) },
  { id := "mat.heap.str", sty := .heap .str },
  { id := "mat.heap.slice", sty := .heap (.slice (.scalar .i64)) },
  { id := "mat.heap.viewS", sty := .heap viewStructTy },
  { id := "mat.heap.dyn", sty := .heap .dyn },
  { id := "mat.heap.fn", sty := .heap .fnTy },
  { id := "mat.heap.ref.gc", sty := .heap (.gc (.scalar .i64)) },
  { id := "mat.heap.opt.i64", sty := .heap (.opt (.scalar .i64)) },
  { id := "mat.heap.opt.dyn", sty := .heap (.opt .dyn) },
  { id := "mat.heapOpt.i64", sty := .heapOpt (.scalar .i64) },
  { id := "mat.heapOpt.str", sty := .heapOpt .str },
  { id := "mat.heapOpt.ref.heap", sty := .heapOpt (.heap (.scalar .i64)) },
  { id := "mat.heapOpt.opt.i64", sty := .heapOpt (.opt (.scalar .i64)) },
  { id := "mat.heapOpt.opt.dyn", sty := .heapOpt (.opt .dyn) },
  -- [M4] `gc` / `gc?` / `gc(weak)` 行
  { id := "mat.gc.i64", sty := .gc (.scalar .i64) },
  { id := "mat.gc.string", sty := .gc .string },
  { id := "mat.gc.vec", sty := .gc (.vec (.scalar .i64)) },
  { id := "mat.gc.str", sty := .gc .str },
  { id := "mat.gc.dyn", sty := .gc .dyn },
  { id := "mat.gc.fn", sty := .gc .fnTy },
  { id := "mat.gc.ref.heap", sty := .gc (.heap (.scalar .i64)) },
  { id := "mat.gc.opt.i64", sty := .gc (.opt (.scalar .i64)) },
  { id := "mat.gc.opt.dyn", sty := .gc (.opt .dyn) },
  { id := "mat.gcOpt.i64", sty := .gcOpt (.scalar .i64) },
  { id := "mat.gcOpt.opt.dyn", sty := .gcOpt (.opt .dyn) },
  { id := "mat.gcWeak.i64", sty := .gcWeak (.scalar .i64) },
  { id := "mat.gcWeak.string", sty := .gcWeak .string },
  { id := "mat.gcWeak.vec", sty := .gcWeak (.vec (.scalar .i64)) },
  { id := "mat.gcWeak.str", sty := .gcWeak .str },
  { id := "mat.gcWeak.dyn", sty := .gcWeak .dyn },
  { id := "mat.gcWeak.fn", sty := .gcWeak .fnTy },
  { id := "mat.gcWeak.ref.heap", sty := .gcWeak (.heap (.scalar .i64)) },
  { id := "mat.gcWeak.opt.i64", sty := .gcWeak (.opt (.scalar .i64)) },
  { id := "mat.gcWeak.opt.dyn", sty := .gcWeak (.opt .dyn) },
  -- [M5] `handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 行
  { id := "mat.handle.i64", sty := .handle (.scalar .i64) },
  { id := "mat.handle.vec", sty := .handle (.vec (.scalar .i64)) },
  { id := "mat.handle.str", sty := .handle .str },
  { id := "mat.handle.dyn", sty := .handle .dyn },
  { id := "mat.handle.fn", sty := .handle .fnTy },
  { id := "mat.handle.ref.heap", sty := .handle (.heap (.scalar .i64)) },
  { id := "mat.handle.opt.i64", sty := .handle (.opt (.scalar .i64)) },
  { id := "mat.handle.opt.dyn", sty := .handle (.opt .dyn) },
  { id := "mat.handleOwn.i64", sty := .handleOwn (.scalar .i64) },
  { id := "mat.handleOwn.vec", sty := .handleOwn (.vec (.scalar .i64)) },
  { id := "mat.handleOwn.str", sty := .handleOwn .str },
  { id := "mat.handleOwn.dyn", sty := .handleOwn .dyn },
  { id := "mat.handleOwn.fn", sty := .handleOwn .fnTy },
  { id := "mat.handleOwn.ref.heap", sty := .handleOwn (.heap (.scalar .i64)) },
  { id := "mat.handleOwn.opt.i64", sty := .handleOwn (.opt (.scalar .i64)) },
  { id := "mat.handleOwn.opt.dyn", sty := .handleOwn (.opt .dyn) },
  { id := "mat.handleOwnOpt.i64", sty := .handleOwnOpt (.scalar .i64) },
  { id := "mat.handleOwnOpt.dyn", sty := .handleOwnOpt .dyn },
  { id := "mat.handleOwnOpt.fn", sty := .handleOwnOpt .fnTy },
  { id := "mat.handleOwnOpt.opt.dyn", sty := .handleOwnOpt (.opt .dyn) },
  { id := "mat.borrow.i64", sty := .borrow (.scalar .i64) },
  { id := "mat.borrow.str", sty := .borrow .str },
  { id := "mat.borrow.dyn", sty := .borrow .dyn },
  { id := "mat.borrow.fn", sty := .borrow .fnTy },
  { id := "mat.borrow.ref.heap", sty := .borrow (.heap (.scalar .i64)) },
  { id := "mat.borrow.opt.i64", sty := .borrow (.opt (.scalar .i64)) },
  { id := "mat.borrow.opt.dyn", sty := .borrow (.opt .dyn) },
  { id := "mat.borrowMut.i64", sty := .borrowMut (.scalar .i64) },
  { id := "mat.borrowMut.str", sty := .borrowMut .str },
  { id := "mat.borrowMut.dyn", sty := .borrowMut .dyn },
  { id := "mat.borrowMut.fn", sty := .borrowMut .fnTy },
  { id := "mat.borrowMut.opt.dyn", sty := .borrowMut (.opt .dyn) },
  -- [M6] `arena` / `arena(mut)` 行（含 Q1=A 复合视图 E0327、P-07 §3.3 切片、arena(mut) str E0323）
  { id := "mat.arena.i64", sty := .arena (.scalar .i64) },
  { id := "mat.arena.plain2", sty := .arena plain2Ty },
  { id := "mat.arena.str.ok", sty := .arenaStr },
  { id := "mat.arena.slice.i64", sty := .arena (.slice (.scalar .i64)) },
  { id := "mat.arena.slice.string", sty := .arena (.slice .string) },
  { id := "mat.arena.slice.viewS", sty := .arena (.slice viewStructTy) },
  { id := "mat.arena.viewS", sty := .arena viewStructTy },
  { id := "mat.arena.prod.view", sty := .arena (.prod (.scalar .i64) .str) },
  { id := "mat.arena.string", sty := .arena .string },
  { id := "mat.arena.vec", sty := .arena (.vec (.scalar .i64)) },
  { id := "mat.arena.dropS", sty := .arena (.struct [.io] (.scalar .i64)) },
  { id := "mat.arena.dyn", sty := .arena .dyn },
  { id := "mat.arena.fn", sty := .arena .fnTy },
  { id := "mat.arena.ref.handle", sty := .arena (.handle (.scalar .i64)) },
  { id := "mat.arena.opt.i64", sty := .arena (.opt (.scalar .i64)) },
  { id := "mat.arena.opt.dyn", sty := .arena (.opt .dyn) },
  { id := "mat.arenaMut.i64", sty := .arenaMut (.scalar .i64) },
  { id := "mat.arenaMut.str", sty := .arenaMut .str },
  { id := "mat.arenaMut.slice.i64", sty := .arenaMut (.slice (.scalar .i64)) },
  { id := "mat.arenaMut.slice.string", sty := .arenaMut (.slice .string) },
  { id := "mat.arenaMut.slice.viewS", sty := .arenaMut (.slice viewStructTy) },
  { id := "mat.arenaMut.viewS", sty := .arenaMut viewStructTy },
  { id := "mat.arenaMut.prod.view", sty := .arenaMut (.prod (.scalar .i64) .str) },
  { id := "mat.arenaMut.string", sty := .arenaMut .string },
  { id := "mat.arenaMut.vec", sty := .arenaMut (.vec (.scalar .i64)) },
  { id := "mat.arenaMut.dyn", sty := .arenaMut .dyn },
  { id := "mat.arenaMut.fn", sty := .arenaMut .fnTy },
  { id := "mat.arenaMut.opt.dyn", sty := .arenaMut (.opt .dyn) },
  -- [M7] `shared` / `shared(weak)` / `raw` 行
  { id := "mat.shared.mutex.i64", sty := .shared .mutex (.scalar .i64) },
  { id := "mat.shared.mutex.string", sty := .shared .mutex .string },
  { id := "mat.shared.mutex.vec.i64", sty := .shared .mutex (.vec (.scalar .i64)) },
  { id := "mat.shared.mutex.vec.borrow", sty := .shared .mutex (.vec (.borrow (.scalar .i64))) },
  { id := "mat.shared.mutex.str", sty := .shared .mutex .str },
  { id := "mat.shared.mutex.dyn", sty := .shared .mutex .dyn },
  { id := "mat.shared.mutex.fn", sty := .shared .mutex .fnTy },
  { id := "mat.shared.mutex.ref.heap", sty := .shared .mutex (.heap (.scalar .i64)) },
  { id := "mat.shared.mutex.opt.i64", sty := .shared .mutex (.opt (.scalar .i64)) },
  { id := "mat.shared.mutex.opt.dyn", sty := .shared .mutex (.opt .dyn) },
  { id := "mat.shared.atomic.i64", sty := .shared .atomic (.scalar .i64) },
  { id := "mat.shared.atomic.string", sty := .shared .atomic .string },
  { id := "mat.shared.atomic.opt.dyn", sty := .shared .atomic (.opt .dyn) },
  { id := "mat.sharedWeak.i64", sty := .sharedWeak .readonly (.scalar .i64) },
  { id := "mat.sharedWeak.str", sty := .sharedWeak .readonly .str },
  { id := "mat.sharedWeak.dyn", sty := .sharedWeak .readonly .dyn },
  { id := "mat.sharedWeak.ref.heap", sty := .sharedWeak .readonly (.heap (.scalar .i64)) },
  { id := "mat.sharedWeak.opt.dyn", sty := .sharedWeak .readonly (.opt .dyn) },
  { id := "mat.raw.i64", sty := .raw (.scalar .i64) },
  { id := "mat.raw.str", sty := .raw .str },
  { id := "mat.raw.dyn", sty := .raw .dyn },
  { id := "mat.raw.fn", sty := .raw .fnTy },
  { id := "mat.raw.ref.heap", sty := .raw (.heap (.scalar .i64)) },
  { id := "mat.raw.opt.i64", sty := .raw (.opt (.scalar .i64)) },
  { id := "mat.raw.opt.dyn", sty := .raw (.opt .dyn) },
  { id := "mat.raw.vec", sty := .raw (.vec (.scalar .i64)) },
  { id := "mat.raw.string", sty := .raw .string },
  { id := "mat.rawMut.i64", sty := .rawMut (.scalar .i64) },
  { id := "mat.rawMut.str", sty := .rawMut .str },
  { id := "mat.rawMut.dyn", sty := .rawMut .dyn },
  { id := "mat.rawMut.fn", sty := .rawMut .fnTy },
  { id := "mat.rawMut.ref.heap", sty := .rawMut (.heap (.scalar .i64)) },
  { id := "mat.opt.rawMut", sty := .opt (.rawMut (.scalar .i64)) },
  { id := "mat.phantom.i64", sty := .phantom (.scalar .i64) },
  -- [M8] `inst` 阶段（P-33 Q4-A1 与 source/inst 非对称锁定）
  { id := "mat.inst.opt.dyn", sty := .alias1 2 .dyn, phase := .inst },
  { id := "mat.inst.opt.handle", sty := .alias1 2 (.handle (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.arena", sty := .alias1 2 (.arena (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.arenaMut", sty := .alias1 2 (.arenaMut (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.arenaStr", sty := .alias1 2 .arenaStr, phase := .inst },
  { id := "mat.inst.opt.gcWeak", sty := .alias1 2 (.gcWeak (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.borrow", sty := .alias1 2 (.borrow (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.borrowMut", sty := .alias1 2 (.borrowMut (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.shared.mutex", sty := .alias1 2 (.shared .mutex (.scalar .i64)), phase := .inst },
  { id := "mat.inst.opt.heapDyn", sty := .alias1 2 .heapDyn, phase := .inst },
  { id := "mat.inst.opt.opt", sty := .alias1 2 (.opt (.scalar .i64)), phase := .inst },
  { id := "mat.inst.heap.str", sty := .alias1 1 .str, phase := .inst },
  { id := "mat.inst.heap.viewS", sty := .alias1 1 viewStructTy, phase := .inst },
  { id := "mat.inst.heap.prod.view", sty := .alias1 1 (.prod (.scalar .i64) .str), phase := .inst },
  { id := "mat.inst.heap.slice", sty := .alias1 1 (.slice (.scalar .i64)), phase := .inst },
  { id := "mat.inst.heap.ref.gc", sty := .alias1 1 (.gc (.scalar .i64)), phase := .inst },
  { id := "mat.inst.heap.opt", sty := .alias1 1 (.opt (.scalar .i64)), phase := .inst },
  { id := "mat.inst.wrap.str", sty := .alias1 0 .str, phase := .inst },
  { id := "mat.inst.wrap.viewS", sty := .alias1 0 viewStructTy, phase := .inst },
  { id := "mat.inst.wrap.ref.heap", sty := .alias1 0 (.heap (.scalar .i64)), phase := .inst },
  { id := "mat.inst.wrap.opt", sty := .alias1 0 (.opt (.scalar .i64)), phase := .inst },
  { id := "mat.inst.arena1.str", sty := .alias1 3 .str, phase := .inst },
  { id := "mat.inst.arena1.viewS", sty := .alias1 3 viewStructTy, phase := .inst },
  { id := "mat.inst.arena1.prod.view", sty := .alias1 3 (.prod (.scalar .i64) .str), phase := .inst },
  { id := "mat.inst.arena1.string", sty := .alias1 3 .string, phase := .inst },
  { id := "mat.inst.arena1.slice.i64", sty := .alias1 3 (.slice (.scalar .i64)), phase := .inst },
  { id := "mat.inst.arena1.slice.string", sty := .alias1 3 (.slice .string), phase := .inst },
  { id := "mat.inst.arena1.dyn", sty := .alias1 3 .dyn, phase := .inst },
  { id := "mat.inst.arena1.fn", sty := .alias1 3 .fnTy, phase := .inst },
  { id := "mat.inst.arenaMut1.str", sty := .alias1 4 .str, phase := .inst },
  { id := "mat.inst.arenaMut1.viewS", sty := .alias1 4 viewStructTy, phase := .inst },
  { id := "mat.inst.arenaMut1.slice.i64", sty := .alias1 4 (.slice (.scalar .i64)), phase := .inst },
  { id := "mat.inst.arenaMut1.slice.string", sty := .alias1 4 (.slice .string), phase := .inst },
  { id := "mat.inst.arenaSlice1.i64", sty := .alias1 5 (.scalar .i64), phase := .inst },
  { id := "mat.inst.arenaSlice1.string", sty := .alias1 5 .string, phase := .inst },
  { id := "mat.inst.arenaSlice1.viewS", sty := .alias1 5 viewStructTy, phase := .inst },
  { id := "mat.inst.borrow1.str", sty := .alias1 6 .str, phase := .inst },
  { id := "mat.inst.borrow1.viewS", sty := .alias1 6 viewStructTy, phase := .inst },
  { id := "mat.inst.borrow1.dyn", sty := .alias1 6 .dyn, phase := .inst },
  { id := "mat.inst.borrow1.fn", sty := .alias1 6 .fnTy, phase := .inst },
  { id := "mat.inst.gcWeak1.str", sty := .alias1 7 .str, phase := .inst },
  { id := "mat.inst.gcWeak1.viewS", sty := .alias1 7 viewStructTy, phase := .inst },
  { id := "mat.inst.gcWeak1.dyn", sty := .alias1 7 .dyn, phase := .inst },
  { id := "mat.inst.gcWeak1.fn", sty := .alias1 7 .fnTy, phase := .inst },
  -- [M9] R8：`Vec<T: NonView>` 良构边界
  { id := "mat.vec.str.e0203", sty := .vec .str },
  { id := "mat.vec.slice.e0203", sty := .vec (.slice (.scalar .i64)) },
  { id := "mat.vec.bareParam.e0515", sty := .vec (.param 0), bounds := [.bare] },
  { id := "mat.vec.nonViewParam.ok", sty := .vec (.param 0), bounds := [.nonView] },
  -- [M10] P-38：`mut []T` / `mut dyn P` 组合矩阵、字段禁令（Q4）与泛型实参禁令（Q10）
  { id := "mat.p38.field.mutSlice", sty := .mutSlice (.scalar .i64) },
  { id := "mat.p38.field.mutDyn", sty := .mutDyn },
  { id := "mat.p38.opt.mutSlice", sty := .opt (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.opt.mutDyn", sty := .opt .mutDyn },
  { id := "mat.p38.heap.mutSlice", sty := .heap (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.heapOpt.mutSlice", sty := .heapOpt (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.gc.mutSlice", sty := .gc (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.gcWeak.mutSlice", sty := .gcWeak (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.handle.mutSlice", sty := .handle (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.handleOwn.mutSlice", sty := .handleOwn (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.borrow.mutSlice", sty := .borrow (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.borrowMut.mutSlice", sty := .borrowMut (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.arena.mutSlice", sty := .arena (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.arenaMut.mutSlice", sty := .arenaMut (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.heap.mutDyn", sty := .heap .mutDyn },
  { id := "mat.p38.gc.mutDyn", sty := .gc .mutDyn },
  { id := "mat.p38.gcWeak.mutDyn", sty := .gcWeak .mutDyn },
  { id := "mat.p38.handle.mutDyn", sty := .handle .mutDyn },
  { id := "mat.p38.handleOwn.mutDyn", sty := .handleOwn .mutDyn },
  { id := "mat.p38.borrow.mutDyn", sty := .borrow .mutDyn },
  { id := "mat.p38.borrowMut.mutDyn", sty := .borrowMut .mutDyn },
  { id := "mat.p38.arena.mutDyn", sty := .arena .mutDyn },
  { id := "mat.p38.arenaMut.mutDyn", sty := .arenaMut .mutDyn },
  { id := "mat.p38.heap.opt.mutDyn", sty := .heap (.opt .mutDyn) },
  { id := "mat.p38.arena.opt.mutDyn", sty := .arena (.opt .mutDyn) },
  { id := "mat.p38.vec.mutSlice", sty := .vec (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.vec.mutDyn", sty := .vec .mutDyn },
  -- [M12] P39-1：`InlineBuf<T: NonView, const N: isize>` 白盒容器良构边界与组合矩阵（视图实参走纯 NonView 约束报 E0515）
  { id := "mat.heap.inlineBuf", sty := .heap (.inlineBuf (.scalar .i64)) },
  { id := "mat.gc.inlineBuf", sty := .gc (.inlineBuf (.scalar .i64)) },
  { id := "mat.arena.inlineBuf", sty := .arena (.inlineBuf (.scalar .i64)) },
  { id := "mat.arenaMut.inlineBuf", sty := .arenaMut (.inlineBuf (.scalar .i64)) },
  { id := "mat.shared.mutex.inlineBuf.i64", sty := .shared .mutex (.inlineBuf (.scalar .i64)) },
  { id := "mat.shared.mutex.inlineBuf.borrow", sty := .shared .mutex (.inlineBuf (.borrow (.scalar .i64))) },
  { id := "mat.raw.inlineBuf", sty := .raw (.inlineBuf (.scalar .i64)) },
  { id := "mat.inlineBuf.str.e0515", sty := .inlineBuf .str },
  { id := "mat.inlineBuf.slice.e0515", sty := .inlineBuf (.slice (.scalar .i64)) },
  { id := "mat.inlineBuf.mutSlice.e0515", sty := .inlineBuf (.mutSlice (.scalar .i64)) },
  { id := "mat.inlineBuf.mutDyn.e0515", sty := .inlineBuf .mutDyn },
  { id := "mat.inlineBuf.bareParam.e0515", sty := .inlineBuf (.param 0), bounds := [.bare] },
  { id := "mat.inlineBuf.nonViewParam.ok", sty := .inlineBuf (.param 0), bounds := [.nonView] },
  { id := "mat.p38.plainS.mutSlice", sty := .struct [] (.mutSlice (.scalar .i64)) },
  { id := "mat.p38.plainS.mutDyn", sty := .struct [] .mutDyn },
  { id := "mat.p38.inst.opt.mutSlice", sty := .alias1 2 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.opt.mutDyn", sty := .alias1 2 .mutDyn, phase := .inst },
  { id := "mat.p38.inst.heap.mutSlice", sty := .alias1 1 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.heap.mutDyn", sty := .alias1 1 .mutDyn, phase := .inst },
  { id := "mat.p38.inst.arena1.mutSlice", sty := .alias1 3 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.arenaMut1.mutSlice", sty := .alias1 4 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.arena1.mutDyn", sty := .alias1 3 .mutDyn, phase := .inst },
  { id := "mat.p38.inst.arenaSlice1.mutSlice", sty := .alias1 5 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.wrap.mutSlice", sty := .alias1 0 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.borrow1.mutSlice", sty := .alias1 6 (.mutSlice (.scalar .i64)), phase := .inst },
  { id := "mat.p38.inst.gcWeak1.mutSlice", sty := .alias1 7 (.mutSlice (.scalar .i64)), phase := .inst }
]

private def renderPredCaseJson (spec : PredVectorSpec) : Except String String := do
  let jt ← match renderJennyType spec.sty with
    | some s => Except.ok s
    | none => Except.error s!"FC-11: predicateCase {spec.id} 无法渲染为 Jenny 类型：{reprStr spec.sty}"
  let γ := mkEnv spec.bounds
  let nf := unfold fixtureAliasEnv spec.sty
  let slots : List (String × SlotName) := [
    ("isView", .isView),
    ("treeOnly", .treeOnly),
    ("domainBound", .domainBound),
    ("arenaStorable", .arenaStorable),
    ("mayContainStrongGc", .mayContainStrongGc),
    ("needsDrop", .needsDrop),
    ("send", .send),
    ("sync", .sync),
    ("trivialCopy", .trivialCopy),
    ("uniqueMove", .uniqueMove),
    ("sharedValue", .sharedValue),
    ("nonView", .nonView),
    ("nonViewStrict", .nonViewStrict),
    ("boxable", .boxable),
    ("boxableStrict", .boxableStrict),
    ("isExclusiveView", .isExclusiveView),
    ("ffiSafe", .ffiSafe)
  ]
  let slotFields := slots.map (fun (k, sn) =>
    s!"        {jsonStr k}: {jsonStr (pred3Json (evalSlot3 γ sn nf))}")
  let tps := mkTypeParams spec.bounds
  Except.ok <|
    "    {\n" ++
    s!"      \"id\": {jsonStr spec.id},\n" ++
    s!"      \"sty\": {jsonStr (reprStr spec.sty)},\n" ++
    s!"      \"jennyType\": {jsonStr jt},\n" ++
    s!"      \"typeParams\": {jsonStrList tps},\n" ++
    "      \"predicates\": {\n" ++
    String.intercalate ",\n" slotFields ++ "\n" ++
    "      }\n" ++
    "    }"

private def renderMatrixCaseJson (spec : MatrixVectorSpec) : Except String String := do
  let jt ← match renderJennyType spec.sty with
    | some s => Except.ok s
    | none => Except.error s!"FC-11: matrixCase {spec.id} 无法渲染为 Jenny 类型：{reprStr spec.sty}"
  let γ := mkEnv spec.bounds
  let phaseStr := match spec.phase with | .source => "source" | .inst => "inst"
  let expected := matrixExpectedDiags spec.phase γ spec.sty
  let tps := mkTypeParams spec.bounds
  let extraField := match spec.extraDecl with
    | some ed => s!",\n      \"extraDecl\": {jsonStr ed}"
    | none => ""
  Except.ok <|
    "    {\n" ++
    s!"      \"id\": {jsonStr spec.id},\n" ++
    s!"      \"sty\": {jsonStr (reprStr spec.sty)},\n" ++
    s!"      \"jennyType\": {jsonStr jt},\n" ++
    s!"      \"typeParams\": {jsonStrList tps},\n" ++
    s!"      \"phase\": {jsonStr phaseStr},\n" ++
    s!"      \"expectedDiags\": {jsonStrList expected}" ++
    extraField ++ "\n" ++
    "    }"

/-- 导出 `formal/vectors/f1_predicates.json`（确定性 JSON；任何渲染失败立即 `Except.error` 失败关闭）。 -/
def dumpF1VectorsJson : Except String String := do
  let predJsons ← f1PredicateSpecs.mapM renderPredCaseJson
  let matJsons ← f1MatrixSpecs.mapM renderMatrixCaseJson
  Except.ok <|
    "{\n" ++
    "  \"schemaVersion\": 1,\n" ++
    "  \"source\": \"formal/JennyCore/Predicates.lean\",\n" ++
    "  \"predicateCases\": [\n" ++
    String.intercalate ",\n" predJsons ++ "\n" ++
    "  ],\n" ++
    "  \"matrixCases\": [\n" ++
    String.intercalate ",\n" matJsons ++ "\n" ++
    "  ]\n" ++
    "}"

end JennyCore.Predicates
