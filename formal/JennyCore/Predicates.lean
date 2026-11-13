/-
  JennyCore/Predicates.lean — F1

  阶段 2 类型构造、K-2 六谓词、Send/Sync、next/00 §1.7.1 组合矩阵
  （含 P20-R1 / R2 / R6 / R11）与 P-20 §3.4 `DropEff`。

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
  | opt (t : STy)
  | prod (a b : STy)
  | result (ok err : STy)
  | struct (hook : List Effect) (fields : STy)
  | enum (hook : List Effect) (payload : STy)
  | array (t : STy)
  | vec (t : STy)
  | heap (t : STy)
  | heapOpt (t : STy)
  | handleOwn (t : STy)
  | handleOwnOpt (t : STy)
  | handle (t : STy)
  | borrow (t : STy)
  | borrowMut (t : STy)
  | arena (t : STy)
  | arenaMut (t : STy)
  | arenaBrand (t : STy)
  | arenaStr
  | bumpArena
  | gc (t : STy)
  | gcOpt (t : STy)
  | gcWeak (t : STy)
  | dyn
  | fnTy
  | heapDyn
  | heapFn
  | gcDyn
  | gcFn
  | raw (t : STy)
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
  | .str | .slice _ | .dyn | .fnTy | .fiber => true
  | .prod a b | .result a b => isView a || isView b
  | .struct _ f | .enum _ f => isView f
  | .opt t | .array t => isView t
  | _ => false

/-- P-20 切断：`handle` / `handle(own)` / `handle(own)?` 的值是索引，本身不是 `TreeOnly`。
    载荷是否 `TreeOnly` 在 `new handle` 处另查（`E0335`）。 -/
def treeOnly : STy → Bool
  | .borrow _ | .borrowMut _ | .fnTy | .dyn | .fiber => true
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .heapDyn | .heapFn | .gcDyn | .gcFn => false
  | .prod a b | .result a b => treeOnly a || treeOnly b
  | .struct _ f | .enum _ f => treeOnly f
  | .opt t | .array t | .vec t | .heap t | .heapOpt t | .slice t
  | .gc t | .gcOpt t | .gcWeak t | .arena t | .arenaMut t | .arenaBrand t
  | .raw t | .shared _ t | .sharedWeak _ t => treeOnly t
  | _ => false

/-- 基例按 next/02 §5.1 与 `predicates.ts` 的 `domainBound`。
    `shared` 本身不绑定域（载荷另走 Send/Sync）。 -/
def domainBound : STy → Bool
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => true
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => true
  | .borrow _ | .borrowMut _ => true
  | .arena _ | .arenaMut _ | .arenaBrand _ | .arenaStr | .bumpArena => true
  | .fiber | .dyn | .fnTy | .heapDyn | .heapFn => true
  | .heap t | .heapOpt t | .vec t | .array t | .opt t | .slice t => domainBound t
  | .prod a b | .result a b => domainBound a || domainBound b
  | .struct _ f | .enum _ f => domainBound f
  | .shared _ _ | .sharedWeak _ _ | .raw _ => false
  | _ => false

/-- 强 gc 边。`handle` / `arena` / `borrow` 值本身不持强边（句柄表是复合根）。 -/
def mayContainStrongGc : STy → Bool
  | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .heapDyn | .heapFn | .dyn | .fnTy => true
  | .gcWeak _ | .handle _ | .handleOwn _ | .handleOwnOpt _
  | .arena _ | .arenaMut _ | .arenaBrand _ | .arenaStr | .borrow _ | .borrowMut _
  | .raw _ | .bumpArena | .fiber => false
  | .heap t | .heapOpt t | .vec t | .array t | .opt t | .slice t => mayContainStrongGc t
  | .prod a b | .result a b => mayContainStrongGc a || mayContainStrongGc b
  | .struct _ f | .enum _ f => mayContainStrongGc f
  | .shared _ t | .sharedWeak _ t => mayContainStrongGc t
  | _ => false

def hasHook : STy → Bool
  | .struct hook f | .enum hook f => !hook.isEmpty || hasHook f
  | .prod a b | .result a b => hasHook a || hasHook b
  | .opt t | .array t | .heap t | .heapOpt t | .vec t => hasHook t
  | _ => false

def hasUnique : STy → Bool
  | .heap _ | .heapOpt _ | .vec _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .heapDyn | .heapFn | .fiber
  | .param _ => true
  | .prod a b | .result a b => hasUnique a || hasUnique b
  | .struct _ f | .enum _ f => hasUnique f
  | .opt t | .array t => hasUnique t
  | _ => false

def hasShared : STy → Bool
  | .string | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .shared _ _ | .sharedWeak _ _ => true
  | .prod a b | .result a b => hasShared a || hasShared b
  | .struct _ f | .enum _ f => hasShared f
  | .opt t | .array t | .vec t | .heap t | .heapOpt t => hasShared t
  | _ => false

/-- 结构递归，使 `needsDrop (prod a b) = needsDrop a || needsDrop b` 是定义性等式。
    嵌套钩子与字段里的 `fn` 都算进去。别名节点不展开（答案在 `unfold` 之后）。 -/
def needsDrop : STy → Bool
  | .prod a b | .result a b => needsDrop a || needsDrop b
  | .struct hook f | .enum hook f => !hook.isEmpty || needsDrop f
  | .opt t | .array t => needsDrop t
  | .vec _ | .heap _ | .heapOpt _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .string
  | .gc _ | .gcOpt _ | .gcDyn | .gcFn
  | .shared _ _ | .sharedWeak _ _
  | .heapDyn | .heapFn | .fiber | .param _ | .fnTy => true
  | _ => false

def isUniqueMove (t : STy) : Bool :=
  (hasUnique t || hasHook t) && !hasShared t &&
    (match t with | .fnTy | .dyn | .str | .slice _ | .fiber => false | _ => true)

def isSharedValue (t : STy) : Bool :=
  hasShared t && !hasUnique t && !hasHook t

def isTrivialCopy (t : STy) : Bool :=
  !needsDrop t && !isView t

def arenaStorable : STy → Bool
  | .scalar _ | .lit | .unit => true
  | .arena _ | .arenaMut _ | .arenaBrand _ | .arenaStr => true
  | .handle _ | .gcWeak _ => true
  | .prod a b | .result a b => arenaStorable a && arenaStorable b
  | .struct hook f | .enum hook f => hook.isEmpty && arenaStorable f
  | .opt t | .array t => arenaStorable t
  | .vec t => arenaStorable t
  | _ => false

/-- 冻结 `Vec` 及其聚合。next/04 C-31：这一支 `NeedsDrop` 与 `ArenaStorable` 可以同时成立。 -/
def inFrozenFragment : STy → Bool
  | .vec t => arenaStorable t
  | .prod a b | .result a b => inFrozenFragment a || inFrozenFragment b
  | .struct hook f | .enum hook f => hook.isEmpty && inFrozenFragment f
  | .opt t | .array t => inFrozenFragment t
  | _ => false

mutual
def send : STy → Bool
  | .scalar _ | .lit | .unit | .string => true
  | .str | .slice _ | .dyn | .fnTy | .fiber => false
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .borrow _ | .borrowMut _ => false
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => false
  | .arena _ | .arenaMut _ | .arenaBrand _ | .arenaStr | .bumpArena | .raw _ => false
  | .heapDyn | .heapFn => false
  | .param _ | .alias0 _ | .alias1 _ _ => false
  | .heap t | .heapOpt t | .vec t | .array t | .opt t => send t
  | .prod a b | .result a b => send a && send b
  | .struct _ f | .enum _ f => send f
  | .shared .atomic t | .sharedWeak .atomic t => isScalar t
  | .shared .mutex t | .sharedWeak .mutex t => send t
  | .shared .readonly t | .shared .rwlock t
  | .sharedWeak .readonly t | .sharedWeak .rwlock t => send t && sync t

def sync : STy → Bool
  | .scalar _ | .lit | .unit | .string => true
  | .str | .slice _ | .dyn | .fnTy | .fiber => false
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .borrow _ | .borrowMut _ => false
  | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn => false
  | .arena _ | .arenaMut _ | .arenaBrand _ | .arenaStr | .bumpArena | .raw _ => false
  | .heapDyn | .heapFn => false
  | .param _ | .alias0 _ | .alias1 _ _ => false
  | .heap t | .heapOpt t | .vec t | .array t | .opt t => sync t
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
  | .slice t | .opt t | .array t | .vec t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .arenaBrand t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .shared _ t | .sharedWeak _ t => aliasFree t
  | _ => true

def paramFree : STy → Bool
  | .param _ => false
  | .prod a b | .result a b => paramFree a && paramFree b
  | .struct _ f | .enum _ f => paramFree f
  | .slice t | .opt t | .array t | .vec t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .arenaBrand t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .shared _ t | .sharedWeak _ t | .alias1 _ t => paramFree t
  | _ => true

/-- 一元别名体只允许 0 号参数。外层自由参数先代入再展开。 -/
def onlyParam0 : STy → Bool
  | .param i => i == 0
  | .prod a b | .result a b => onlyParam0 a && onlyParam0 b
  | .struct _ f | .enum _ f => onlyParam0 f
  | .slice t | .opt t | .array t | .vec t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .arenaBrand t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .shared _ t | .sharedWeak _ t | .alias1 _ t => onlyParam0 t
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
  | dyn => intro _; rfl
  | fnTy => intro _; rfl
  | fiber => intro _; rfl
  | scalar _ => intro h; simp [isView] at h
  | lit => intro h; simp [isView] at h
  | unit => intro h; simp [isView] at h
  | string => intro h; simp [isView] at h
  | vec _ => intro h; simp [isView] at h
  | heap _ => intro h; simp [isView] at h
  | heapOpt _ => intro h; simp [isView] at h
  | handleOwn _ => intro h; simp [isView] at h
  | handleOwnOpt _ => intro h; simp [isView] at h
  | handle _ => intro h; simp [isView] at h
  | borrow _ => intro h; simp [isView] at h
  | borrowMut _ => intro h; simp [isView] at h
  | arena _ => intro h; simp [isView] at h
  | arenaMut _ => intro h; simp [isView] at h
  | arenaBrand _ => intro h; simp [isView] at h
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
  | vec t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | heap t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | heapOpt t ih => intro h; simp only [treeOnly] at h; simp [send, ih h]
  | slice t ih => intro h; simp only [treeOnly] at h; simp [send]
  | gc t ih => intro h; simp only [treeOnly] at h; simp [send]
  | gcOpt t ih => intro h; simp only [treeOnly] at h; simp [send]
  | gcWeak t ih => intro h; simp only [treeOnly] at h; simp [send]
  | arena t ih => intro h; simp only [treeOnly] at h; simp [send]
  | arenaMut t ih => intro h; simp only [treeOnly] at h; simp [send]
  | arenaBrand t ih => intro h; simp only [treeOnly] at h; simp [send]
  | raw t ih => intro h; simp only [treeOnly] at h; simp [send]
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
  | vec t ih => intro h; simp only [arenaStorable] at h; simp [mayContainStrongGc, ih h]
  | scalar _ => intro _; rfl
  | lit => intro _; rfl
  | unit => intro _; rfl
  | arena _ => intro _; rfl
  | arenaMut _ => intro _; rfl
  | arenaBrand _ => intro _; rfl
  | arenaStr => intro _; rfl
  | handle _ => intro _; rfl
  | gcWeak _ => intro _; rfl
  | str => intro h; simp [arenaStorable] at h
  | string => intro h; simp [arenaStorable] at h
  | slice _ => intro h; simp [arenaStorable] at h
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
  | fnTy => intro h; simp [arenaStorable] at h
  | heapDyn => intro h; simp [arenaStorable] at h
  | heapFn => intro h; simp [arenaStorable] at h
  | gcDyn => intro h; simp [arenaStorable] at h
  | gcFn => intro h; simp [arenaStorable] at h
  | raw _ => intro h; simp [arenaStorable] at h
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
  | vec t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | heap t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | heapOpt t ih => intro h; simp only [domainBound] at h; simp [send, ih h]
  | slice _ => intro _; rfl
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
  | arenaBrand _ => intro _; rfl
  | arenaStr => intro _; rfl
  | bumpArena => intro _; rfl
  | fiber => intro _; rfl
  | dyn => intro _; rfl
  | fnTy => intro _; rfl
  | heapDyn => intro _; rfl
  | heapFn => intro _; rfl
  | scalar _ => intro h; simp [domainBound] at h
  | lit => intro h; simp [domainBound] at h
  | unit => intro h; simp [domainBound] at h
  | str => intro h; simp [domainBound] at h
  | string => intro h; simp [domainBound] at h
  | raw _ => intro h; simp [domainBound] at h
  | shared _ _ => intro h; simp [domainBound] at h
  | sharedWeak _ _ => intro h; simp [domainBound] at h
  | param _ => intro h; simp [domainBound] at h
  | alias0 _ => intro h; simp [domainBound] at h
  | alias1 _ _ => intro h; simp [domainBound] at h

theorem needs_arena_or_frozen (τ : STy) :
    needsDrop τ = true → arenaStorable τ = false ∨ inFrozenFragment τ = true := by
  induction τ with
  | vec t _ih =>
      intro _
      by_cases h : arenaStorable t = true
      · exact Or.inr (by simp [inFrozenFragment, h])
      · have hn : arenaStorable t = false := by cases ht : arenaStorable t <;> simp_all
        exact Or.inl (by simp [arenaStorable, hn])
  | prod a b iha ihb =>
      intro h
      simp only [needsDrop, Bool.or_eq_true] at h
      cases h with
      | inl ha =>
          cases iha ha with
          | inl hna => exact Or.inl (by simp [arenaStorable, hna])
          | inr hf => exact Or.inr (by simp [inFrozenFragment, hf])
      | inr hb =>
          cases ihb hb with
          | inl hnb => exact Or.inl (by simp [arenaStorable, hnb])
          | inr hf => exact Or.inr (by simp [inFrozenFragment, hf])
  | result a b iha ihb =>
      intro h
      simp only [needsDrop, Bool.or_eq_true] at h
      cases h with
      | inl ha =>
          cases iha ha with
          | inl hna => exact Or.inl (by simp [arenaStorable, hna])
          | inr hf => exact Or.inr (by simp [inFrozenFragment, hf])
      | inr hb =>
          cases ihb hb with
          | inl hnb => exact Or.inl (by simp [arenaStorable, hnb])
          | inr hf => exact Or.inr (by simp [inFrozenFragment, hf])
  | struct hook f ih =>
      intro h
      cases he : hook.isEmpty with
      | false => exact Or.inl (by simp [arenaStorable, he])
      | true =>
          cases hd : needsDrop f with
          | false => simp [needsDrop, he, hd] at h
          | true =>
              cases ih hd with
              | inl hna => exact Or.inl (by simp [arenaStorable, he, hna])
              | inr hfr => exact Or.inr (by simp [inFrozenFragment, he, hfr])
  | enum hook f ih =>
      intro h
      cases he : hook.isEmpty with
      | false => exact Or.inl (by simp [arenaStorable, he])
      | true =>
          cases hd : needsDrop f with
          | false => simp [needsDrop, he, hd] at h
          | true =>
              cases ih hd with
              | inl hna => exact Or.inl (by simp [arenaStorable, he, hna])
              | inr hfr => exact Or.inr (by simp [inFrozenFragment, he, hfr])
  | opt t ih =>
      intro h
      simp only [needsDrop] at h
      cases ih h with
      | inl hn => exact Or.inl (by simp [arenaStorable, hn])
      | inr hf => exact Or.inr (by simp [inFrozenFragment, hf])
  | array t ih =>
      intro h
      simp only [needsDrop] at h
      cases ih h with
      | inl hn => exact Or.inl (by simp [arenaStorable, hn])
      | inr hf => exact Or.inr (by simp [inFrozenFragment, hf])
  | heap _ => intro _; exact Or.inl rfl
  | heapOpt _ => intro _; exact Or.inl rfl
  | handleOwn _ => intro _; exact Or.inl rfl
  | handleOwnOpt _ => intro _; exact Or.inl rfl
  | borrow _ => intro _; exact Or.inl rfl
  | borrowMut _ => intro _; exact Or.inl rfl
  | bumpArena => intro _; exact Or.inl rfl
  | fiber => intro _; exact Or.inl rfl
  | heapDyn => intro _; exact Or.inl rfl
  | heapFn => intro _; exact Or.inl rfl
  | string => intro _; exact Or.inl rfl
  | gc _ => intro _; exact Or.inl rfl
  | gcOpt _ => intro _; exact Or.inl rfl
  | gcDyn => intro _; exact Or.inl rfl
  | gcFn => intro _; exact Or.inl rfl
  | shared _ _ => intro _; exact Or.inl rfl
  | sharedWeak _ _ => intro _; exact Or.inl rfl
  | fnTy => intro _; exact Or.inl rfl
  | param _ => intro _; exact Or.inl rfl
  | scalar _ => intro h; simp [needsDrop] at h
  | lit => intro h; simp [needsDrop] at h
  | unit => intro h; simp [needsDrop] at h
  | str => intro h; simp [needsDrop] at h
  | slice _ => intro h; simp [needsDrop] at h
  | handle _ => intro h; simp [needsDrop] at h
  | arena _ => intro h; simp [needsDrop] at h
  | arenaMut _ => intro h; simp [needsDrop] at h
  | arenaBrand _ => intro h; simp [needsDrop] at h
  | arenaStr => intro h; simp [needsDrop] at h
  | gcWeak _ => intro h; simp [needsDrop] at h
  | dyn => intro h; simp [needsDrop] at h
  | raw _ => intro h; simp [needsDrop] at h
  | alias0 _ => intro h; simp [needsDrop] at h
  | alias1 _ _ => intro h; simp [needsDrop] at h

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

/-- 计划 §3.1 的全称 `NeedsDrop → ¬ArenaStorable` 与 next/04 C-31 不一致。
    这里证明规范侧实际成立的五条蕴涵，并附上 `handle(own)` / `handle` 两行。 -/
theorem k2_implications_sound (τ : STy) :
    (isView τ = true → arenaStorable τ = false) ∧
    (treeOnly τ = true → send τ = false) ∧
    (arenaStorable τ = true → mayContainStrongGc τ = false) ∧
    (domainBound τ = true → send τ = false) ∧
    (needsDrop τ = true → arenaStorable τ = false ∨ inFrozenFragment τ = true) ∧
    (∀ t, τ = .handleOwn t →
      isUniqueMove τ = true ∧ needsDrop τ = true ∧ treeOnly τ = false ∧
      arenaStorable τ = false) ∧
    (∀ t, τ = .handle t →
      isTrivialCopy τ = true ∧ needsDrop τ = false ∧ arenaStorable τ = true) := by
  refine ⟨view_not_arena τ, tree_not_send τ, arena_not_gc τ, domain_not_send τ,
    needs_arena_or_frozen τ, ?_, ?_⟩
  · intro t h
    subst h
    exact ⟨(handleOwn_row t).1, (handleOwn_row t).2.1, (handleOwn_row t).2.2.2.1,
      (handleOwn_row t).2.2.2.2.2.1⟩
  · intro t h
    subst h
    exact ⟨(handle_row t).1, (handle_row t).2.1, (handle_row t).2.2.2.2.2.1⟩

theorem vec_i64_needsDrop_and_arena :
    needsDrop (.vec (.scalar .i64)) = true ∧
    arenaStorable (.vec (.scalar .i64)) = true :=
  ⟨rfl, rfl⟩

theorem ownership_disjoint (τ : STy) :
    ¬(isUniqueMove τ = true ∧ isSharedValue τ = true) := by
  intro h
  cases hsh : hasShared τ with
  | true => simp [isUniqueMove, hsh] at h
  | false => simp [isSharedValue, hsh] at h

/-! ### 代入、别名展开、组合矩阵 -/

def subst (σ : Nat → STy) : STy → STy
  | .param i => σ i
  | .prod a b => .prod (subst σ a) (subst σ b)
  | .result a b => .result (subst σ a) (subst σ b)
  | .struct h f => .struct h (subst σ f)
  | .enum h f => .enum h (subst σ f)
  | .slice t => .slice (subst σ t)
  | .opt t => .opt (subst σ t)
  | .array t => .array (subst σ t)
  | .vec t => .vec (subst σ t)
  | .heap t => .heap (subst σ t)
  | .heapOpt t => .heapOpt (subst σ t)
  | .handleOwn t => .handleOwn (subst σ t)
  | .handleOwnOpt t => .handleOwnOpt (subst σ t)
  | .handle t => .handle (subst σ t)
  | .borrow t => .borrow (subst σ t)
  | .borrowMut t => .borrowMut (subst σ t)
  | .arena t => .arena (subst σ t)
  | .arenaMut t => .arenaMut (subst σ t)
  | .arenaBrand t => .arenaBrand (subst σ t)
  | .gc t => .gc (subst σ t)
  | .gcOpt t => .gcOpt (subst σ t)
  | .gcWeak t => .gcWeak (subst σ t)
  | .raw t => .raw (subst σ t)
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
  | .opt t => .opt (unfold env t)
  | .array t => .array (unfold env t)
  | .vec t => .vec (unfold env t)
  | .heap t => .heap (unfold env t)
  | .heapOpt t => .heapOpt (unfold env t)
  | .handleOwn t => .handleOwn (unfold env t)
  | .handleOwnOpt t => .handleOwnOpt (unfold env t)
  | .handle t => .handle (unfold env t)
  | .borrow t => .borrow (unfold env t)
  | .borrowMut t => .borrowMut (unfold env t)
  | .arena t => .arena (unfold env t)
  | .arenaMut t => .arenaMut (unfold env t)
  | .arenaBrand t => .arenaBrand (unfold env t)
  | .gc t => .gc (unfold env t)
  | .gcOpt t => .gcOpt (unfold env t)
  | .gcWeak t => .gcWeak (unfold env t)
  | .raw t => .raw (unfold env t)
  | .shared m t => .shared m (unfold env t)
  | .sharedWeak m t => .sharedWeak m (unfold env t)
  | t => t

inductive PDiag where
  | E0202 | E0203 | E0211 | E0221 | E0227 | E0106
  | E0301 | E0302 | E0304 | E0305 | E0323 | E0326 | E0327 | E0331 | E0335 | E0339 | E0516 | E0704
  | stage4Raw
  | gapAtomicScalar
  deriving DecidableEq, Repr, Inhabited

inductive CheckPhase where
  | source
  | inst
  deriving DecidableEq, Repr, Inhabited

def nestDiag : CheckPhase → PDiag
  | .source => .E0304
  | .inst => .E0305

def isPlainOpt : STy → Bool
  | .opt _ => true
  | _ => false

def isOptDyn : STy → Bool
  | .opt .dyn => true
  | _ => false

def isRefCtor : STy → Bool
  | .heap _ | .heapOpt _ | .gc _ | .gcOpt _ | .gcWeak _ | .gcDyn | .gcFn
  | .heapDyn | .heapFn | .raw _ | .arena _ | .arenaMut _ | .arenaBrand _ | .arenaStr
  | .handle _ | .handleOwn _ | .handleOwnOpt _ | .borrow _ | .borrowMut _
  | .shared _ _ | .sharedWeak _ _ => true
  | _ => false

def isContainer : STy → Bool
  | .vec _ | .string => true
  | _ => false

inductive InnerKind where
  | view | dyn | fn | container | ref | nullable | value
  deriving DecidableEq, Repr

def innerKind : STy → InnerKind
  | .str | .slice _ => .view
  | .dyn => .dyn
  | .fnTy => .fn
  | .vec _ | .string => .container
  | t =>
      if isRefCtor t then .ref
      else if isPlainOpt t then .nullable
      else if isView t then .view
      else .value

def allowsDynFn (ctor : String) : Bool :=
  ctor == "heap" || ctor == "gc"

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
      else if ctor == "arenaMut" then some .E0323
      else some .E0203
  | .dyn =>
      if allowsDynFn ctor then none else some nest
  | .fn =>
      if allowsDynFn ctor then none
      else if ctor == "raw" then some .stage4Raw
      else some nest
  | .ref => some nest
  | .nullable =>
      if isOptDyn inner || ctor == "shared" || ctor == "sharedWeak" then none
      else if ctor == "raw" then some .stage4Raw
      else some nest
  | .container =>
      if ctor == "arena" || ctor == "arenaBrand" then
        match inner with
        | .vec u => if arenaStorable u then none else some .E0327
        | .string => some .E0327
        | _ => some .E0327
      else if ctor == "arenaMut" then some .E0323
      else if ctor == "raw" then some .stage4Raw
      else if ctor == "shared" || ctor == "sharedWeak" then
        match inner with
        | .string => sharedHere
        | .vec u =>
            match mode with
            | some m => if sharedPayloadOk m u then none else some .E0704
            | none => if send u && sync u then none else some .E0704
        | _ => some .E0704
      else none
  | .value =>
      if ctor == "arena" || ctor == "arenaBrand" then
        if arenaStorable inner then none else some .E0327
      else if ctor == "arenaMut" then
        if isTrivialCopy inner && arenaStorable inner then none else some .E0323
      else if ctor == "shared" || ctor == "sharedWeak" then sharedHere
      else none

/-- 外层 `?`。合法：`heap`、`gc`、`arena('a)`、`handle(own)`、`raw`（P20-R6）。
    `dyn P?`（next/00 §1.7 `E0302`）与可空再套可空（`T?`、`heap?`、`gc?`、`handle(own)?`）报 `E0302`，
    先于引用嵌套 `E0304`。 -/
def optOuter (phase : CheckPhase) (inner : STy) : Option PDiag :=
  match inner with
  | .dyn | .opt _ | .heapOpt _ | .gcOpt _ | .handleOwnOpt _ => some .E0302
  | .heap _ | .gc _ | .arenaBrand _ | .handleOwn _ | .raw _ => none
  | .handle _ => some .E0301
  | .arena _ | .arenaMut _ | .arenaStr => some .E0331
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
  | .arena t => cell phase "arena" t <|> checkNF phase t
  | .arenaMut t => cell phase "arenaMut" t <|> checkNF phase t
  | .arenaBrand t => cell phase "arenaBrand" t <|> checkNF phase t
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
  | .array t => checkNF phase t
  | .vec t => checkNF phase t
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
  | opt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | array t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | vec t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | heap t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | heapOpt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | handleOwn t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | handleOwnOpt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | handle t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | borrow t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | borrowMut t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | arena t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | arenaMut t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | arenaBrand t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | gc t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | gcOpt t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | gcWeak t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
  | raw t ih => simp only [aliasFree] at hf; simp [subst, ih hf]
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
  | opt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | array t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | vec t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | heap t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | heapOpt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | handleOwn t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | handleOwnOpt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | handle t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | borrow t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | borrowMut t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | arena t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | arenaMut t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | arenaBrand t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | gc t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | gcOpt t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | gcWeak t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
  | raw t ih => simp only [onlyParam0] at h0; simp [subst, ih h0]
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
  | opt t ih => simp [subst, unfold, ih]
  | array t ih => simp [subst, unfold, ih]
  | vec t ih => simp [subst, unfold, ih]
  | heap t ih => simp [subst, unfold, ih]
  | heapOpt t ih => simp [subst, unfold, ih]
  | handleOwn t ih => simp [subst, unfold, ih]
  | handleOwnOpt t ih => simp [subst, unfold, ih]
  | handle t ih => simp [subst, unfold, ih]
  | borrow t ih => simp [subst, unfold, ih]
  | borrowMut t ih => simp [subst, unfold, ih]
  | arena t ih => simp [subst, unfold, ih]
  | arenaMut t ih => simp [subst, unfold, ih]
  | arenaBrand t ih => simp [subst, unfold, ih]
  | gc t ih => simp [subst, unfold, ih]
  | gcOpt t ih => simp [subst, unfold, ih]
  | gcWeak t ih => simp [subst, unfold, ih]
  | raw t ih => simp [subst, unfold, ih]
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
  | opt {s t : STy} : Subterm s t → Subterm s (.opt t)
  | prodL {s a b : STy} : Subterm s a → Subterm s (.prod a b)
  | prodR {s a b : STy} : Subterm s b → Subterm s (.prod a b)
  | resultOk {s ok err : STy} : Subterm s ok → Subterm s (.result ok err)
  | resultErr {s ok err : STy} : Subterm s err → Subterm s (.result ok err)
  | structField {s f : STy} (hook : List Effect) : Subterm s f → Subterm s (.struct hook f)
  | enumPayload {s f : STy} (hook : List Effect) : Subterm s f → Subterm s (.enum hook f)
  | array {s t : STy} : Subterm s t → Subterm s (.array t)
  | vec {s t : STy} : Subterm s t → Subterm s (.vec t)
  | heap {s t : STy} : Subterm s t → Subterm s (.heap t)
  | heapOpt {s t : STy} : Subterm s t → Subterm s (.heapOpt t)
  | handleOwn {s t : STy} : Subterm s t → Subterm s (.handleOwn t)
  | handleOwnOpt {s t : STy} : Subterm s t → Subterm s (.handleOwnOpt t)
  | handle {s t : STy} : Subterm s t → Subterm s (.handle t)
  | borrow {s t : STy} : Subterm s t → Subterm s (.borrow t)
  | borrowMut {s t : STy} : Subterm s t → Subterm s (.borrowMut t)
  | arena {s t : STy} : Subterm s t → Subterm s (.arena t)
  | arenaMut {s t : STy} : Subterm s t → Subterm s (.arenaMut t)
  | arenaBrand {s t : STy} : Subterm s t → Subterm s (.arenaBrand t)
  | gc {s t : STy} : Subterm s t → Subterm s (.gc t)
  | gcOpt {s t : STy} : Subterm s t → Subterm s (.gcOpt t)
  | gcWeak {s t : STy} : Subterm s t → Subterm s (.gcWeak t)
  | raw {s t : STy} : Subterm s t → Subterm s (.raw t)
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
  | arena (t : STy) : RefCtorTy (.arena t)
  | arenaMut (t : STy) : RefCtorTy (.arenaMut t)
  | arenaBrand (t : STy) : RefCtorTy (.arenaBrand t)
  | arenaStr : RefCtorTy .arenaStr
  | handle (t : STy) : RefCtorTy (.handle t)
  | handleOwn (t : STy) : RefCtorTy (.handleOwn t)
  | handleOwnOpt (t : STy) : RefCtorTy (.handleOwnOpt t)
  | borrow (t : STy) : RefCtorTy (.borrow t)
  | borrowMut (t : STy) : RefCtorTy (.borrowMut t)
  | shared (m : SharedMode) (t : STy) : RefCtorTy (.shared m t)
  | sharedWeak (m : SharedMode) (t : STy) : RefCtorTy (.sharedWeak m t)

/-- 携带视图的非可空、非 `dyn`/`fn` 类型（`next/00` §1.7.1“视图”列及其复合传染）。 -/
def ViewPayload (t : STy) : Prop :=
  isView t = true ∧ t ≠ .dyn ∧ t ≠ .fnTy ∧ (∀ u, t ≠ .opt u)

/-- 普通值类型直接内层（非视图、非引用构造器、非 `T?`、非 `Vec`/`String` 容器）。 -/
def ValuePayload (t : STy) : Prop :=
  isView t = false ∧ ¬ RefCtorTy t ∧ (∀ u, t ≠ .opt u) ∧ (∀ u, t ≠ .vec u) ∧ t ≠ .string

/-- 与 `checkNF` / `cell` / `optOuter` 独立的声明式组合矩阵禁止形态规约（附诊断码与条文出处）。 -/
inductive ForbiddenAt (phase : CheckPhase) : STy → PDiag → Prop where
  -- [1] next/00 §1.7 E0302_NULLABLE_DYN：`dyn P?` 不定长 trait 对象不能作 Option 载荷
  | opt_dyn :
      ForbiddenAt phase (.opt .dyn) .E0302
  -- [2] core/01 §6、P20-R1：可空之上再套 `?`（`T??`、`heap??`、`gc??`、`handle(own)??`）
  | opt_double_opt (u : STy) :
      ForbiddenAt phase (.opt (.opt u)) .E0302
  | opt_double_heapOpt (u : STy) :
      ForbiddenAt phase (.opt (.heapOpt u)) .E0302
  | opt_double_gcOpt (u : STy) :
      ForbiddenAt phase (.opt (.gcOpt u)) .E0302
  | opt_double_handleOwnOpt (u : STy) :
      ForbiddenAt phase (.opt (.handleOwnOpt u)) .E0302
  -- [3] next/00 §1.7 E0301、P20-R1：弱句柄已内建 null，禁止冗余 `handle? T`
  | opt_redundant_handle (u : STy) :
      ForbiddenAt phase (.opt (.handle u)) .E0301
  -- [4] next/00 §1.7 E0331、next/04 §4.1、P20-R6：不带品牌 arena 指针已内建 null，禁止 `arena?` / `arena(mut)?` / `arena str?`
  | opt_redundant_arena (u : STy) :
      ForbiddenAt phase (.opt (.arena u)) .E0331
  | opt_redundant_arenaMut (u : STy) :
      ForbiddenAt phase (.opt (.arenaMut u)) .E0331
  | opt_redundant_arenaStr :
      ForbiddenAt phase (.opt .arenaStr) .E0331
  -- [5] P20-R6：禁止可空守卫 `borrow? T`、`borrow(mut)? T`（源码 E0304，实例化 E0305）
  | opt_borrow (u : STy) :
      ForbiddenAt phase (.opt (.borrow u)) (nestDiag phase)
  | opt_borrowMut (u : STy) :
      ForbiddenAt phase (.opt (.borrowMut u)) (nestDiag phase)
  -- [6] P20-R6：引用构造器外层 `?` 仅限 `heap`/`gc`/`arena('a)`/`handle(own)`/`raw`，其余报 E0304/E0305
  | opt_gcWeak (u : STy) :
      ForbiddenAt phase (.opt (.gcWeak u)) (nestDiag phase)
  | opt_heapDyn :
      ForbiddenAt phase (.opt .heapDyn) (nestDiag phase)
  | opt_heapFn :
      ForbiddenAt phase (.opt .heapFn) (nestDiag phase)
  | opt_gcDyn :
      ForbiddenAt phase (.opt .gcDyn) (nestDiag phase)
  | opt_gcFn :
      ForbiddenAt phase (.opt .gcFn) (nestDiag phase)
  | opt_shared (m : SharedMode) (u : STy) :
      ForbiddenAt phase (.opt (.shared m u)) (nestDiag phase)
  | opt_sharedWeak (m : SharedMode) (u : STy) :
      ForbiddenAt phase (.opt (.sharedWeak m u)) (nestDiag phase)
  -- [7] core/03 E0203、next/00 §1.7.1 第 3 列、P20-R2：引用构造器直接内层为视图（`arena(mut)` 专码 E0323，其余非 `shared` 报 E0203）
  | view_in_heap {u : STy} : ViewPayload u → ForbiddenAt phase (.heap u) .E0203
  | view_in_heapOpt {u : STy} : ViewPayload u → ForbiddenAt phase (.heapOpt u) .E0203
  | view_in_gc {u : STy} : ViewPayload u → ForbiddenAt phase (.gc u) .E0203
  | view_in_gcOpt {u : STy} : ViewPayload u → ForbiddenAt phase (.gcOpt u) .E0203
  | view_in_gcWeak {u : STy} : ViewPayload u → ForbiddenAt phase (.gcWeak u) .E0203
  | view_in_raw {u : STy} : ViewPayload u → ForbiddenAt phase (.raw u) .E0203
  | view_in_arena {u : STy} : ViewPayload u → ForbiddenAt phase (.arena u) .E0203
  | view_in_arenaMut {u : STy} : ViewPayload u → ForbiddenAt phase (.arenaMut u) .E0323
  | view_in_arenaBrand {u : STy} : ViewPayload u → ForbiddenAt phase (.arenaBrand u) .E0203
  | view_in_handle {u : STy} : ViewPayload u → ForbiddenAt phase (.handle u) .E0203
  | view_in_handleOwn {u : STy} : ViewPayload u → ForbiddenAt phase (.handleOwn u) .E0203
  | view_in_handleOwnOpt {u : STy} : ViewPayload u → ForbiddenAt phase (.handleOwnOpt u) .E0203
  | view_in_borrow {u : STy} : ViewPayload u → ForbiddenAt phase (.borrow u) .E0203
  | view_in_borrowMut {u : STy} : ViewPayload u → ForbiddenAt phase (.borrowMut u) .E0203
  -- [8] next/00 §1.7.1 第 4 列（K2）、P20-R2：`dyn` 仅允许在 `heap`/`gc` 之下，其余报 E0304/E0305
  | dyn_in_gcWeak : ForbiddenAt phase (.gcWeak .dyn) (nestDiag phase)
  | dyn_in_raw : ForbiddenAt phase (.raw .dyn) (nestDiag phase)
  | dyn_in_arena : ForbiddenAt phase (.arena .dyn) (nestDiag phase)
  | dyn_in_arenaMut : ForbiddenAt phase (.arenaMut .dyn) (nestDiag phase)
  | dyn_in_arenaBrand : ForbiddenAt phase (.arenaBrand .dyn) (nestDiag phase)
  | dyn_in_handle : ForbiddenAt phase (.handle .dyn) (nestDiag phase)
  | dyn_in_handleOwn : ForbiddenAt phase (.handleOwn .dyn) (nestDiag phase)
  | dyn_in_handleOwnOpt : ForbiddenAt phase (.handleOwnOpt .dyn) (nestDiag phase)
  | dyn_in_borrow : ForbiddenAt phase (.borrow .dyn) (nestDiag phase)
  | dyn_in_borrowMut : ForbiddenAt phase (.borrowMut .dyn) (nestDiag phase)
  | dyn_in_shared {m : SharedMode} : m ≠ .atomic → ForbiddenAt phase (.shared m .dyn) (nestDiag phase)
  | dyn_in_sharedWeak {m : SharedMode} : m ≠ .atomic → ForbiddenAt phase (.sharedWeak m .dyn) (nestDiag phase)
  -- [9] next/00 §1.7.1 第 5 列、P20-R2：`fn` 仅允许在 `heap`/`gc` 之下；`raw fn` 为阶段 4（stage4Raw），其余报 E0304/E0305
  | fn_in_raw : ForbiddenAt phase (.raw .fnTy) .stage4Raw
  | fn_in_gcWeak : ForbiddenAt phase (.gcWeak .fnTy) (nestDiag phase)
  | fn_in_arena : ForbiddenAt phase (.arena .fnTy) (nestDiag phase)
  | fn_in_arenaMut : ForbiddenAt phase (.arenaMut .fnTy) (nestDiag phase)
  | fn_in_arenaBrand : ForbiddenAt phase (.arenaBrand .fnTy) (nestDiag phase)
  | fn_in_handle : ForbiddenAt phase (.handle .fnTy) (nestDiag phase)
  | fn_in_handleOwn : ForbiddenAt phase (.handleOwn .fnTy) (nestDiag phase)
  | fn_in_handleOwnOpt : ForbiddenAt phase (.handleOwnOpt .fnTy) (nestDiag phase)
  | fn_in_borrow : ForbiddenAt phase (.borrow .fnTy) (nestDiag phase)
  | fn_in_borrowMut : ForbiddenAt phase (.borrowMut .fnTy) (nestDiag phase)
  | fn_in_shared {m : SharedMode} : m ≠ .atomic → ForbiddenAt phase (.shared m .fnTy) (nestDiag phase)
  | fn_in_sharedWeak {m : SharedMode} : m ≠ .atomic → ForbiddenAt phase (.sharedWeak m .fnTy) (nestDiag phase)
  -- [10] next/00 §1.7.1 第 1 条第 6 列、P20-R2：引用构造器不得直接嵌套另一引用构造器（E0304/E0305）
  | ref_in_heap {u : STy} : RefCtorTy u → ForbiddenAt phase (.heap u) (nestDiag phase)
  | ref_in_heapOpt {u : STy} : RefCtorTy u → ForbiddenAt phase (.heapOpt u) (nestDiag phase)
  | ref_in_gc {u : STy} : RefCtorTy u → ForbiddenAt phase (.gc u) (nestDiag phase)
  | ref_in_gcOpt {u : STy} : RefCtorTy u → ForbiddenAt phase (.gcOpt u) (nestDiag phase)
  | ref_in_gcWeak {u : STy} : RefCtorTy u → ForbiddenAt phase (.gcWeak u) (nestDiag phase)
  | ref_in_raw {u : STy} : RefCtorTy u → ForbiddenAt phase (.raw u) (nestDiag phase)
  | ref_in_arena {u : STy} : RefCtorTy u → ForbiddenAt phase (.arena u) (nestDiag phase)
  | ref_in_arenaMut {u : STy} : RefCtorTy u → ForbiddenAt phase (.arenaMut u) (nestDiag phase)
  | ref_in_arenaBrand {u : STy} : RefCtorTy u → ForbiddenAt phase (.arenaBrand u) (nestDiag phase)
  | ref_in_handle {u : STy} : RefCtorTy u → ForbiddenAt phase (.handle u) (nestDiag phase)
  | ref_in_handleOwn {u : STy} : RefCtorTy u → ForbiddenAt phase (.handleOwn u) (nestDiag phase)
  | ref_in_handleOwnOpt {u : STy} : RefCtorTy u → ForbiddenAt phase (.handleOwnOpt u) (nestDiag phase)
  | ref_in_borrow {u : STy} : RefCtorTy u → ForbiddenAt phase (.borrow u) (nestDiag phase)
  | ref_in_borrowMut {u : STy} : RefCtorTy u → ForbiddenAt phase (.borrowMut u) (nestDiag phase)
  | ref_in_shared {m : SharedMode} {u : STy} :
      m ≠ .atomic → RefCtorTy u → ForbiddenAt phase (.shared m u) (nestDiag phase)
  | ref_in_sharedWeak {m : SharedMode} {u : STy} :
      m ≠ .atomic → RefCtorTy u → ForbiddenAt phase (.sharedWeak m u) (nestDiag phase)
  -- [11] next/00 §1.7 / §1.7.1 第 1 条第 7 列（台账 D25）、P20-R1/R2：引用构造器直接内层不得为 `T?`
  --      （内层恰为 `dyn P?` 时归 [1] `opt_dyn` 报 E0302；`shared` 豁免，`raw` 阶段 4）
  | opt_in_raw {u : STy} : u ≠ .dyn → ForbiddenAt phase (.raw (.opt u)) .stage4Raw
  | opt_in_heap {u : STy} : u ≠ .dyn → ForbiddenAt phase (.heap (.opt u)) (nestDiag phase)
  | opt_in_heapOpt {u : STy} : u ≠ .dyn → ForbiddenAt phase (.heapOpt (.opt u)) (nestDiag phase)
  | opt_in_gc {u : STy} : u ≠ .dyn → ForbiddenAt phase (.gc (.opt u)) (nestDiag phase)
  | opt_in_gcOpt {u : STy} : u ≠ .dyn → ForbiddenAt phase (.gcOpt (.opt u)) (nestDiag phase)
  | opt_in_gcWeak {u : STy} : u ≠ .dyn → ForbiddenAt phase (.gcWeak (.opt u)) (nestDiag phase)
  | opt_in_arena {u : STy} : u ≠ .dyn → ForbiddenAt phase (.arena (.opt u)) (nestDiag phase)
  | opt_in_arenaMut {u : STy} : u ≠ .dyn → ForbiddenAt phase (.arenaMut (.opt u)) (nestDiag phase)
  | opt_in_arenaBrand {u : STy} : u ≠ .dyn → ForbiddenAt phase (.arenaBrand (.opt u)) (nestDiag phase)
  | opt_in_handle {u : STy} : u ≠ .dyn → ForbiddenAt phase (.handle (.opt u)) (nestDiag phase)
  | opt_in_handleOwn {u : STy} : u ≠ .dyn → ForbiddenAt phase (.handleOwn (.opt u)) (nestDiag phase)
  | opt_in_handleOwnOpt {u : STy} : u ≠ .dyn → ForbiddenAt phase (.handleOwnOpt (.opt u)) (nestDiag phase)
  | opt_in_borrow {u : STy} : u ≠ .dyn → ForbiddenAt phase (.borrow (.opt u)) (nestDiag phase)
  | opt_in_borrowMut {u : STy} : u ≠ .dyn → ForbiddenAt phase (.borrowMut (.opt u)) (nestDiag phase)
  -- [12] next/00 §1.7.1 第 2 列、next/04 §4.2 / §6.2 / §8.2：容器内层规则
  | raw_vec (u : STy) : ForbiddenAt phase (.raw (.vec u)) .stage4Raw
  | raw_string : ForbiddenAt phase (.raw .string) .stage4Raw
  | arena_string : ForbiddenAt phase (.arena .string) .E0327
  | arenaBrand_string : ForbiddenAt phase (.arenaBrand .string) .E0327
  | arena_vec_not_storable {u : STy} :
      arenaStorable u = false → ForbiddenAt phase (.arena (.vec u)) .E0327
  | arenaBrand_vec_not_storable {u : STy} :
      arenaStorable u = false → ForbiddenAt phase (.arenaBrand (.vec u)) .E0327
  | arenaMut_vec (u : STy) : ForbiddenAt phase (.arenaMut (.vec u)) .E0323
  | arenaMut_string : ForbiddenAt phase (.arenaMut .string) .E0323
  -- [13] next/04 §6.2 与 §4.2：`arena` 值内层须 ArenaStorable（E0327）；`arena(mut)` 须 TrivialCopy ∧ ArenaStorable（E0323）
  | arena_value_not_storable {u : STy} :
      ValuePayload u → arenaStorable u = false → ForbiddenAt phase (.arena u) .E0327
  | arenaBrand_value_not_storable {u : STy} :
      ValuePayload u → arenaStorable u = false → ForbiddenAt phase (.arenaBrand u) .E0327
  | arenaMut_value_non_trivial {u : STy} :
      ValuePayload u → (isTrivialCopy u && arenaStorable u) = false →
      ForbiddenAt phase (.arenaMut u) .E0323
  -- [14] next/00 §1.7.1 `shared` 行、next/02 §5.1：`shared(atomic)` 非标量待裁定缺口（gapAtomicScalar；`dyn P?` 归 [1] E0302），其余校验视图与 Send/Sync（E0704）
  | shared_atomic_non_scalar {u : STy} :
      u ≠ .opt .dyn → isScalar u = false → ForbiddenAt phase (.shared .atomic u) .gapAtomicScalar
  | sharedWeak_atomic_non_scalar {u : STy} :
      u ≠ .opt .dyn → isScalar u = false → ForbiddenAt phase (.sharedWeak .atomic u) .gapAtomicScalar
  | view_in_shared {m : SharedMode} {u : STy} :
      m ≠ .atomic → ViewPayload u → ForbiddenAt phase (.shared m u) .E0704
  | view_in_sharedWeak {m : SharedMode} {u : STy} :
      m ≠ .atomic → ViewPayload u → ForbiddenAt phase (.sharedWeak m u) .E0704
  | shared_vec_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → sharedPayloadOk m u = false →
      ForbiddenAt phase (.shared m (.vec u)) .E0704
  | sharedWeak_vec_bad_payload {m : SharedMode} {u : STy} :
      m ≠ .atomic → sharedPayloadOk m u = false →
      ForbiddenAt phase (.sharedWeak m (.vec u)) .E0704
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
    simp [innerKind, ViewPayload, isRefCtor, isPlainOpt] <;>
    try (simp [isView]) <;>
    try (split <;> simp_all)

theorem innerKind_eq_value_iff (t : STy) :
    innerKind t = .value ↔ ValuePayload t := by
  cases t <;>
    simp [innerKind, ValuePayload, refCtorTy_iff_isRefCtor, isRefCtor, isPlainOpt] <;>
    try (simp [isView]) <;>
    try (split <;> simp_all)

theorem innerKind_eq_dyn_iff (t : STy) :
    innerKind t = .dyn ↔ t = .dyn := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_fn_iff (t : STy) :
    innerKind t = .fn ↔ t = .fnTy := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_nullable_iff (t : STy) :
    innerKind t = .nullable ↔ ∃ u, t = .opt u := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

theorem innerKind_eq_container_iff (t : STy) :
    innerKind t = .container ↔ (∃ u, t = .vec u) ∨ t = .string := by
  cases t <;> simp [innerKind, isRefCtor, isPlainOpt] <;> try (split <;> simp_all)

private theorem mode_ne_atomic_beq {m : SharedMode} (hm : m ≠ .atomic) :
    (m == .atomic) = false := by
  cases m <;> simp_all

private theorem isOptDyn_opt_eq_false {u : STy} (hu : u ≠ .dyn) :
    isOptDyn (.opt u) = false := by
  cases u <;> simp_all [isOptDyn]

private theorem isOptDyn_eq_false {t : STy} (ht : t ≠ .opt .dyn) :
    isOptDyn t = false := by
  cases t with
  | opt u => exact isOptDyn_opt_eq_false (fun h => ht (congrArg STy.opt h))
  | _ => rfl

theorem forbiddenAt_phase_transfer {p1 p2 : CheckPhase} {t : STy} {d : PDiag}
    (hf : ForbiddenAt p1 t d) :
    ∃ d', ForbiddenAt p2 t d' := by
  cases hf with
  | opt_dyn => exact ⟨_, .opt_dyn⟩
  | opt_double_opt u => exact ⟨_, .opt_double_opt u⟩
  | opt_double_heapOpt u => exact ⟨_, .opt_double_heapOpt u⟩
  | opt_double_gcOpt u => exact ⟨_, .opt_double_gcOpt u⟩
  | opt_double_handleOwnOpt u => exact ⟨_, .opt_double_handleOwnOpt u⟩
  | opt_redundant_handle u => exact ⟨_, .opt_redundant_handle u⟩
  | opt_redundant_arena u => exact ⟨_, .opt_redundant_arena u⟩
  | opt_redundant_arenaMut u => exact ⟨_, .opt_redundant_arenaMut u⟩
  | opt_redundant_arenaStr => exact ⟨_, .opt_redundant_arenaStr⟩
  | opt_borrow u => exact ⟨_, .opt_borrow u⟩
  | opt_borrowMut u => exact ⟨_, .opt_borrowMut u⟩
  | opt_gcWeak u => exact ⟨_, .opt_gcWeak u⟩
  | opt_heapDyn => exact ⟨_, .opt_heapDyn⟩
  | opt_heapFn => exact ⟨_, .opt_heapFn⟩
  | opt_gcDyn => exact ⟨_, .opt_gcDyn⟩
  | opt_gcFn => exact ⟨_, .opt_gcFn⟩
  | opt_shared m u => exact ⟨_, .opt_shared m u⟩
  | opt_sharedWeak m u => exact ⟨_, .opt_sharedWeak m u⟩
  | view_in_heap h => exact ⟨_, .view_in_heap h⟩
  | view_in_heapOpt h => exact ⟨_, .view_in_heapOpt h⟩
  | view_in_gc h => exact ⟨_, .view_in_gc h⟩
  | view_in_gcOpt h => exact ⟨_, .view_in_gcOpt h⟩
  | view_in_gcWeak h => exact ⟨_, .view_in_gcWeak h⟩
  | view_in_raw h => exact ⟨_, .view_in_raw h⟩
  | view_in_arena h => exact ⟨_, .view_in_arena h⟩
  | view_in_arenaMut h => exact ⟨_, .view_in_arenaMut h⟩
  | view_in_arenaBrand h => exact ⟨_, .view_in_arenaBrand h⟩
  | view_in_handle h => exact ⟨_, .view_in_handle h⟩
  | view_in_handleOwn h => exact ⟨_, .view_in_handleOwn h⟩
  | view_in_handleOwnOpt h => exact ⟨_, .view_in_handleOwnOpt h⟩
  | view_in_borrow h => exact ⟨_, .view_in_borrow h⟩
  | view_in_borrowMut h => exact ⟨_, .view_in_borrowMut h⟩
  | dyn_in_gcWeak => exact ⟨_, .dyn_in_gcWeak⟩
  | dyn_in_raw => exact ⟨_, .dyn_in_raw⟩
  | dyn_in_arena => exact ⟨_, .dyn_in_arena⟩
  | dyn_in_arenaMut => exact ⟨_, .dyn_in_arenaMut⟩
  | dyn_in_arenaBrand => exact ⟨_, .dyn_in_arenaBrand⟩
  | dyn_in_handle => exact ⟨_, .dyn_in_handle⟩
  | dyn_in_handleOwn => exact ⟨_, .dyn_in_handleOwn⟩
  | dyn_in_handleOwnOpt => exact ⟨_, .dyn_in_handleOwnOpt⟩
  | dyn_in_borrow => exact ⟨_, .dyn_in_borrow⟩
  | dyn_in_borrowMut => exact ⟨_, .dyn_in_borrowMut⟩
  | dyn_in_shared hm => exact ⟨_, .dyn_in_shared hm⟩
  | dyn_in_sharedWeak hm => exact ⟨_, .dyn_in_sharedWeak hm⟩
  | fn_in_raw => exact ⟨_, .fn_in_raw⟩
  | fn_in_gcWeak => exact ⟨_, .fn_in_gcWeak⟩
  | fn_in_arena => exact ⟨_, .fn_in_arena⟩
  | fn_in_arenaMut => exact ⟨_, .fn_in_arenaMut⟩
  | fn_in_arenaBrand => exact ⟨_, .fn_in_arenaBrand⟩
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
  | ref_in_raw h => exact ⟨_, .ref_in_raw h⟩
  | ref_in_arena h => exact ⟨_, .ref_in_arena h⟩
  | ref_in_arenaMut h => exact ⟨_, .ref_in_arenaMut h⟩
  | ref_in_arenaBrand h => exact ⟨_, .ref_in_arenaBrand h⟩
  | ref_in_handle h => exact ⟨_, .ref_in_handle h⟩
  | ref_in_handleOwn h => exact ⟨_, .ref_in_handleOwn h⟩
  | ref_in_handleOwnOpt h => exact ⟨_, .ref_in_handleOwnOpt h⟩
  | ref_in_borrow h => exact ⟨_, .ref_in_borrow h⟩
  | ref_in_borrowMut h => exact ⟨_, .ref_in_borrowMut h⟩
  | ref_in_shared hm h => exact ⟨_, .ref_in_shared hm h⟩
  | ref_in_sharedWeak hm h => exact ⟨_, .ref_in_sharedWeak hm h⟩
  | opt_in_raw u => exact ⟨_, .opt_in_raw u⟩
  | opt_in_heap u => exact ⟨_, .opt_in_heap u⟩
  | opt_in_heapOpt u => exact ⟨_, .opt_in_heapOpt u⟩
  | opt_in_gc u => exact ⟨_, .opt_in_gc u⟩
  | opt_in_gcOpt u => exact ⟨_, .opt_in_gcOpt u⟩
  | opt_in_gcWeak u => exact ⟨_, .opt_in_gcWeak u⟩
  | opt_in_arena u => exact ⟨_, .opt_in_arena u⟩
  | opt_in_arenaMut u => exact ⟨_, .opt_in_arenaMut u⟩
  | opt_in_arenaBrand u => exact ⟨_, .opt_in_arenaBrand u⟩
  | opt_in_handle u => exact ⟨_, .opt_in_handle u⟩
  | opt_in_handleOwn u => exact ⟨_, .opt_in_handleOwn u⟩
  | opt_in_handleOwnOpt u => exact ⟨_, .opt_in_handleOwnOpt u⟩
  | opt_in_borrow u => exact ⟨_, .opt_in_borrow u⟩
  | opt_in_borrowMut u => exact ⟨_, .opt_in_borrowMut u⟩
  | raw_vec u => exact ⟨_, .raw_vec u⟩
  | raw_string => exact ⟨_, .raw_string⟩
  | arena_string => exact ⟨_, .arena_string⟩
  | arenaBrand_string => exact ⟨_, .arenaBrand_string⟩
  | arena_vec_not_storable h => exact ⟨_, .arena_vec_not_storable h⟩
  | arenaBrand_vec_not_storable h => exact ⟨_, .arenaBrand_vec_not_storable h⟩
  | arenaMut_vec u => exact ⟨_, .arenaMut_vec u⟩
  | arenaMut_string => exact ⟨_, .arenaMut_string⟩
  | arena_value_not_storable hv ha => exact ⟨_, .arena_value_not_storable hv ha⟩
  | arenaBrand_value_not_storable hv ha => exact ⟨_, .arenaBrand_value_not_storable hv ha⟩
  | arenaMut_value_non_trivial hv ha => exact ⟨_, .arenaMut_value_non_trivial hv ha⟩
  | shared_atomic_non_scalar hu hs => exact ⟨_, .shared_atomic_non_scalar hu hs⟩
  | sharedWeak_atomic_non_scalar hu hs => exact ⟨_, .sharedWeak_atomic_non_scalar hu hs⟩
  | view_in_shared hm hv => exact ⟨_, .view_in_shared hm hv⟩
  | view_in_sharedWeak hm hv => exact ⟨_, .view_in_sharedWeak hm hv⟩
  | shared_vec_bad_payload hm hp => exact ⟨_, .shared_vec_bad_payload hm hp⟩
  | sharedWeak_vec_bad_payload hm hp => exact ⟨_, .sharedWeak_vec_bad_payload hm hp⟩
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
    | opt_dyn | opt_double_opt _ | opt_double_heapOpt _ | opt_double_gcOpt _
    | opt_double_handleOwnOpt _ | opt_redundant_handle _ | opt_redundant_arena _
    | opt_redundant_arenaMut _ | opt_redundant_arenaStr | opt_borrow _ | opt_borrowMut _
    | opt_gcWeak _ | opt_heapDyn | opt_heapFn | opt_gcDyn | opt_gcFn
    | opt_shared _ _ | opt_sharedWeak _ _
    | dyn_in_gcWeak | dyn_in_raw | dyn_in_arena | dyn_in_arenaMut | dyn_in_arenaBrand
    | dyn_in_handle | dyn_in_handleOwn | dyn_in_handleOwnOpt | dyn_in_borrow | dyn_in_borrowMut
    | fn_in_raw | fn_in_gcWeak | fn_in_arena | fn_in_arenaMut | fn_in_arenaBrand
    | fn_in_handle | fn_in_handleOwn | fn_in_handleOwnOpt | fn_in_borrow | fn_in_borrowMut
    | raw_vec _ | raw_string | arena_string | arenaBrand_string
    | arenaMut_vec _ | arenaMut_string => rfl
    | opt_in_raw hu | opt_in_heap hu | opt_in_heapOpt hu | opt_in_gc hu | opt_in_gcOpt hu
    | opt_in_gcWeak hu | opt_in_arena hu | opt_in_arenaMut hu | opt_in_arenaBrand hu
    | opt_in_handle hu | opt_in_handleOwn hu | opt_in_handleOwnOpt hu
    | opt_in_borrow hu | opt_in_borrowMut hu =>
        have hod := isOptDyn_opt_eq_false hu
        simp [checkNF, cell, innerKind, isRefCtor, isPlainOpt, hod]
    | view_in_heap hv | view_in_heapOpt hv | view_in_gc hv | view_in_gcOpt hv
    | view_in_gcWeak hv | view_in_raw hv | view_in_arena hv | view_in_arenaMut hv
    | view_in_arenaBrand hv | view_in_handle hv | view_in_handleOwn hv
    | view_in_handleOwnOpt hv | view_in_borrow hv | view_in_borrowMut hv =>
        have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
        simp [checkNF, cell, hik]
    | dyn_in_shared hm | dyn_in_sharedWeak hm =>
        have hmb := mode_ne_atomic_beq hm
        simp [checkNF, hmb, cell, innerKind, allowsDynFn]
    | fn_in_shared hm | fn_in_sharedWeak hm =>
        have hmb := mode_ne_atomic_beq hm
        simp [checkNF, hmb, cell, innerKind, allowsDynFn]
    | ref_in_heap hr | ref_in_heapOpt hr | ref_in_gc hr | ref_in_gcOpt hr
    | ref_in_gcWeak hr | ref_in_raw hr | ref_in_arena hr | ref_in_arenaMut hr
    | ref_in_arenaBrand hr | ref_in_handle hr | ref_in_handleOwn hr
    | ref_in_handleOwnOpt hr | ref_in_borrow hr | ref_in_borrowMut hr =>
        have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
        simp [checkNF, cell, hik]
    | ref_in_shared hm hr | ref_in_sharedWeak hm hr =>
        have hmb := mode_ne_atomic_beq hm
        have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
        simp [checkNF, hmb, cell, hik]
    | arena_vec_not_storable ha | arenaBrand_vec_not_storable ha =>
        simp [checkNF, cell, innerKind, ha]
    | arena_value_not_storable hval ha | arenaBrand_value_not_storable hval ha =>
        have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
        simp [checkNF, cell, hik, ha]
    | arenaMut_value_non_trivial hval ha =>
        have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
        simp only [Bool.and_eq_false_iff] at ha
        rcases ha with h | h <;> simp [checkNF, cell, hik, h]
    | shared_atomic_non_scalar hu hs | sharedWeak_atomic_non_scalar hu hs =>
        have hod := isOptDyn_eq_false hu
        simp [checkNF, hs, hod]
    | view_in_shared hm hv | view_in_sharedWeak hm hv =>
        have hmb := mode_ne_atomic_beq hm
        have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
        simp [checkNF, hmb, cell, hik]
    | shared_vec_bad_payload hm hp | sharedWeak_vec_bad_payload hm hp =>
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
    | opt _ ih => exact ih (orElse_eq_none hok).2
    | prodL _ ih => exact ih (orElse_eq_none hok).1
    | prodR _ ih => exact ih (orElse_eq_none hok).2
    | resultOk _ ih => exact ih (orElse_eq_none hok).1
    | resultErr _ ih => exact ih (orElse_eq_none hok).2
    | structField _ _ ih => exact ih hok
    | enumPayload _ _ ih => exact ih hok
    | array _ ih => exact ih hok
    | vec _ ih => exact ih hok
    | heap _ ih => exact ih (orElse_eq_none hok).2
    | heapOpt _ ih => exact ih (orElse_eq_none hok).2
    | handleOwn _ ih => exact ih (orElse_eq_none hok).2
    | handleOwnOpt _ ih => exact ih (orElse_eq_none hok).2
    | handle _ ih => exact ih (orElse_eq_none hok).2
    | borrow _ ih => exact ih (orElse_eq_none hok).2
    | borrowMut _ ih => exact ih (orElse_eq_none hok).2
    | arena _ ih => exact ih (orElse_eq_none hok).2
    | arenaMut _ ih => exact ih (orElse_eq_none hok).2
    | arenaBrand _ ih => exact ih (orElse_eq_none hok).2
    | gc _ ih => exact ih (orElse_eq_none hok).2
    | gcOpt _ ih => exact ih (orElse_eq_none hok).2
    | gcWeak _ ih => exact ih (orElse_eq_none hok).2
    | raw _ ih => exact ih (orElse_eq_none hok).2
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
  | opt_dyn | opt_double_opt _ | opt_double_heapOpt _ | opt_double_gcOpt _
  | opt_double_handleOwnOpt _ | opt_redundant_handle _ | opt_redundant_arena _
  | opt_redundant_arenaMut _ | opt_redundant_arenaStr | opt_borrow _ | opt_borrowMut _
  | opt_gcWeak _ | opt_heapDyn | opt_heapFn | opt_gcDyn | opt_gcFn
  | opt_shared _ _ | opt_sharedWeak _ _
  | dyn_in_gcWeak | dyn_in_raw | dyn_in_arena | dyn_in_arenaMut | dyn_in_arenaBrand
  | dyn_in_handle | dyn_in_handleOwn | dyn_in_handleOwnOpt | dyn_in_borrow | dyn_in_borrowMut
  | fn_in_raw | fn_in_gcWeak | fn_in_arena | fn_in_arenaMut | fn_in_arenaBrand
  | fn_in_handle | fn_in_handleOwn | fn_in_handleOwnOpt | fn_in_borrow | fn_in_borrowMut
  | raw_vec _ | raw_string | arena_string | arenaBrand_string
  | arenaMut_vec _ | arenaMut_string => rfl
  | opt_in_raw hu | opt_in_heap hu | opt_in_heapOpt hu | opt_in_gc hu | opt_in_gcOpt hu
  | opt_in_gcWeak hu | opt_in_arena hu | opt_in_arenaMut hu | opt_in_arenaBrand hu
  | opt_in_handle hu | opt_in_handleOwn hu | opt_in_handleOwnOpt hu
  | opt_in_borrow hu | opt_in_borrowMut hu =>
      have hod := isOptDyn_opt_eq_false hu
      simp [checkNF, cell, innerKind, isRefCtor, isPlainOpt, hod]
  | view_in_heap hv | view_in_heapOpt hv | view_in_gc hv | view_in_gcOpt hv
  | view_in_gcWeak hv | view_in_raw hv | view_in_arena hv | view_in_arenaMut hv
  | view_in_arenaBrand hv | view_in_handle hv | view_in_handleOwn hv
  | view_in_handleOwnOpt hv | view_in_borrow hv | view_in_borrowMut hv =>
      have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
      simp [checkNF, cell, hik]
  | dyn_in_shared hm | dyn_in_sharedWeak hm =>
      have hmb := mode_ne_atomic_beq hm
      simp [checkNF, hmb, cell, innerKind, allowsDynFn]
  | fn_in_shared hm | fn_in_sharedWeak hm =>
      have hmb := mode_ne_atomic_beq hm
      simp [checkNF, hmb, cell, innerKind, allowsDynFn]
  | ref_in_heap hr | ref_in_heapOpt hr | ref_in_gc hr | ref_in_gcOpt hr
  | ref_in_gcWeak hr | ref_in_raw hr | ref_in_arena hr | ref_in_arenaMut hr
  | ref_in_arenaBrand hr | ref_in_handle hr | ref_in_handleOwn hr
  | ref_in_handleOwnOpt hr | ref_in_borrow hr | ref_in_borrowMut hr =>
      have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
      simp [checkNF, cell, hik]
  | ref_in_shared hm hr | ref_in_sharedWeak hm hr =>
      have hmb := mode_ne_atomic_beq hm
      have hik : innerKind _ = .ref := (innerKind_eq_ref_iff _).mpr hr
      simp [checkNF, hmb, cell, hik]
  | arena_vec_not_storable ha | arenaBrand_vec_not_storable ha =>
      simp [checkNF, cell, innerKind, ha]
  | arena_value_not_storable hval ha | arenaBrand_value_not_storable hval ha =>
      have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
      simp [checkNF, cell, hik, ha]
  | arenaMut_value_non_trivial hval ha =>
      have hik : innerKind _ = .value := (innerKind_eq_value_iff _).mpr hval
      simp only [Bool.and_eq_false_iff] at ha
      rcases ha with h | h <;> simp [checkNF, cell, hik, h]
  | shared_atomic_non_scalar hu hs | sharedWeak_atomic_non_scalar hu hs =>
      have hod := isOptDyn_eq_false hu
      simp [checkNF, hs, hod]
  | view_in_shared hm hv | view_in_sharedWeak hm hv =>
      have hmb := mode_ne_atomic_beq hm
      have hik : innerKind _ = .view := (innerKind_eq_view_iff _).mpr hv
      simp [checkNF, hmb, cell, hik]
  | shared_vec_bad_payload hm hp | sharedWeak_vec_bad_payload hm hp =>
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
  | dyn | fnTy | heapDyn | heapFn | gcDyn | gcFn | fiber | param _ | alias0 _ =>
      cases herr
  | slice u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .slice hs, hf⟩
  | array u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .array hs, hf⟩
  | vec u ih =>
      rcases ih herr with ⟨s, hs, hf⟩
      exact ⟨s, .vec hs, hf⟩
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
        | dyn => cases hroot; exact ⟨_, .refl _, .opt_dyn⟩
        | opt v => cases hroot; exact ⟨_, .refl _, .opt_double_opt v⟩
        | heapOpt v => cases hroot; exact ⟨_, .refl _, .opt_double_heapOpt v⟩
        | gcOpt v => cases hroot; exact ⟨_, .refl _, .opt_double_gcOpt v⟩
        | handleOwnOpt v => cases hroot; exact ⟨_, .refl _, .opt_double_handleOwnOpt v⟩
        | handle v => cases hroot; exact ⟨_, .refl _, .opt_redundant_handle v⟩
        | arena v => cases hroot; exact ⟨_, .refl _, .opt_redundant_arena v⟩
        | arenaMut v => cases hroot; exact ⟨_, .refl _, .opt_redundant_arenaMut v⟩
        | arenaStr => cases hroot; exact ⟨_, .refl _, .opt_redundant_arenaStr⟩
        | borrow v => cases hroot; exact ⟨_, .refl _, .opt_borrow v⟩
        | borrowMut v => cases hroot; exact ⟨_, .refl _, .opt_borrowMut v⟩
        | gcWeak v => cases hroot; exact ⟨_, .refl _, .opt_gcWeak v⟩
        | heapDyn => cases hroot; exact ⟨_, .refl _, .opt_heapDyn⟩
        | heapFn => cases hroot; exact ⟨_, .refl _, .opt_heapFn⟩
        | gcDyn => cases hroot; exact ⟨_, .refl _, .opt_gcDyn⟩
        | gcFn => cases hroot; exact ⟨_, .refl _, .opt_gcFn⟩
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
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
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
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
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
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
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
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_gcOpt hw⟩
        | dyn | fn | container | value => rw [hik] at hroot; simp [allowsDynFn] at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .gcOpt hs, hf⟩
  | gcWeak u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_gcWeak ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_gcWeak⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_gcWeak⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_gcWeak ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_gcWeak hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .gcWeak hs, hf⟩
  | raw u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_raw ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_raw⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_raw⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_raw ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_raw hw⟩
        | container =>
            rw [hik] at hroot; simp at hroot; subst hroot
            rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | rfl
            · exact ⟨_, .refl _, .raw_vec w⟩
            · exact ⟨_, .refl _, .raw_string⟩
        | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .raw hs, hf⟩
  | arena u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_arena ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_arena⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_arena⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_arena ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_arena hw⟩
        | container =>
            rw [hik] at hroot
            rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | rfl
            · cases ha : arenaStorable w with
              | true => simp [ha] at hroot
              | false => simp [ha] at hroot; subst hroot; exact ⟨_, .refl _, .arena_vec_not_storable ha⟩
            · simp at hroot; subst hroot; exact ⟨_, .refl _, .arena_string⟩
        | value =>
            rw [hik] at hroot
            cases ha : arenaStorable u with
            | true => simp [ha] at hroot
            | false =>
                simp [ha] at hroot; subst hroot
                exact ⟨_, .refl _, .arena_value_not_storable ((innerKind_eq_value_iff u).mp hik) ha⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .arena hs, hf⟩
  | arenaBrand u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_arenaBrand ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_arenaBrand⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_arenaBrand⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_arenaBrand ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_arenaBrand hw⟩
        | container =>
            rw [hik] at hroot
            rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | rfl
            · cases ha : arenaStorable w with
              | true => simp [ha] at hroot
              | false => simp [ha] at hroot; subst hroot; exact ⟨_, .refl _, .arenaBrand_vec_not_storable ha⟩
            · simp at hroot; subst hroot; exact ⟨_, .refl _, .arenaBrand_string⟩
        | value =>
            rw [hik] at hroot
            cases ha : arenaStorable u with
            | true => simp [ha] at hroot
            | false =>
                simp [ha] at hroot; subst hroot
                exact ⟨_, .refl _, .arenaBrand_value_not_storable ((innerKind_eq_value_iff u).mp hik) ha⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .arenaBrand hs, hf⟩
  | arenaMut u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_arenaMut ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_arenaMut⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_arenaMut⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_arenaMut ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_arenaMut hw⟩
        | container =>
            rw [hik] at hroot; simp at hroot; subst hroot
            rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | rfl
            · exact ⟨_, .refl _, .arenaMut_vec w⟩
            · exact ⟨_, .refl _, .arenaMut_string⟩
        | value =>
            rw [hik] at hroot
            cases ha : (isTrivialCopy u && arenaStorable u) with
            | true =>
                have ha' := Bool.and_eq_true _ _ |>.mp ha
                simp [ha'.1, ha'.2] at hroot
            | false =>
                have hnot : ¬(isTrivialCopy u = true ∧ arenaStorable u = true) := by
                  intro hc; simp [hc.1, hc.2] at ha
                simp [hnot] at hroot; subst hroot
                exact ⟨_, .refl _, .arenaMut_value_non_trivial ((innerKind_eq_value_iff u).mp hik) ha⟩
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .arenaMut hs, hf⟩
  | handle u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_handle ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_handle⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_handle⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_handle ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_handle hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .handle hs, hf⟩
  | handleOwn u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_handleOwn ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_handleOwn⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_handleOwn⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_handleOwn ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_handleOwn hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .handleOwn hs, hf⟩
  | handleOwnOpt u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_handleOwnOpt ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_handleOwnOpt⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_handleOwnOpt⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_handleOwnOpt ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_handleOwnOpt hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .handleOwnOpt hs, hf⟩
  | borrow u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_borrow ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_borrow⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_borrow⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_borrow ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_borrow hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .borrow hs, hf⟩
  | borrowMut u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · simp only [cell] at hroot
        cases hik : innerKind u with
        | view => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .view_in_borrowMut ((innerKind_eq_view_iff u).mp hik)⟩
        | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_borrowMut⟩
        | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_borrowMut⟩
        | ref => rw [hik] at hroot; cases hroot; exact ⟨_, .refl _, .ref_in_borrowMut ((innerKind_eq_ref_iff u).mp hik)⟩
        | nullable =>
            rw [hik] at hroot
            rcases (innerKind_eq_nullable_iff u).mp hik with ⟨w, rfl⟩
            by_cases hw : w = .dyn
            · subst hw; simp [isOptDyn] at hroot
            · simp [isOptDyn_opt_eq_false hw] at hroot; subst hroot
              exact ⟨_, .refl _, .opt_in_borrowMut hw⟩
        | container | value => rw [hik] at hroot; simp at hroot
      · rcases ih hchild with ⟨s, hs, hf⟩; exact ⟨s, .borrowMut hs, hf⟩
  | shared m u ih =>
      rcases orElse_eq_some herr with hroot | ⟨_, hchild⟩
      · by_cases hm : m = .atomic
        · subst hm
          by_cases hod : u = .opt .dyn
          · subst hod
            simp [isOptDyn, cell, innerKind, isRefCtor, isPlainOpt] at hroot
          · have hodf := isOptDyn_eq_false hod
            cases hs : isScalar u with
            | false => simp [hs, hodf] at hroot; subst hroot; exact ⟨_, .refl _, .shared_atomic_non_scalar hod hs⟩
            | true =>
                cases u <;> simp [isScalar] at hs <;> simp [hodf, cell, innerKind, isRefCtor, isPlainOpt, isView, sharedPayloadOk, isScalar] at hroot
        · have hmb := mode_ne_atomic_beq hm
          simp only [hmb, Bool.false_and, cell] at hroot
          cases hik : innerKind u with
          | view => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .view_in_shared hm ((innerKind_eq_view_iff u).mp hik)⟩
          | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_shared hm⟩
          | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_shared hm⟩
          | ref => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .ref_in_shared hm ((innerKind_eq_ref_iff u).mp hik)⟩
          | nullable => rw [hik] at hroot; simp at hroot
          | container =>
              rw [hik] at hroot
              rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | rfl
              · cases hp : sharedPayloadOk m w with
                | true => simp [hp] at hroot
                | false => simp [hp] at hroot; subst hroot; exact ⟨_, .refl _, .shared_vec_bad_payload hm hp⟩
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
          by_cases hod : u = .opt .dyn
          · subst hod
            simp [isOptDyn, cell, innerKind, isRefCtor, isPlainOpt] at hroot
          · have hodf := isOptDyn_eq_false hod
            cases hs : isScalar u with
            | false => simp [hs, hodf] at hroot; subst hroot; exact ⟨_, .refl _, .sharedWeak_atomic_non_scalar hod hs⟩
            | true =>
                cases u <;> simp [isScalar] at hs <;> simp [hodf, cell, innerKind, isRefCtor, isPlainOpt, isView, sharedPayloadOk, isScalar] at hroot
        · have hmb := mode_ne_atomic_beq hm
          simp only [hmb, Bool.false_and, cell] at hroot
          cases hik : innerKind u with
          | view => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .view_in_sharedWeak hm ((innerKind_eq_view_iff u).mp hik)⟩
          | dyn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_dyn_iff u).mp hik; exact ⟨_, .refl _, .dyn_in_sharedWeak hm⟩
          | fn => rw [hik] at hroot; simp [allowsDynFn] at hroot; subst hroot; cases (innerKind_eq_fn_iff u).mp hik; exact ⟨_, .refl _, .fn_in_sharedWeak hm⟩
          | ref => rw [hik] at hroot; simp at hroot; subst hroot; exact ⟨_, .refl _, .ref_in_sharedWeak hm ((innerKind_eq_ref_iff u).mp hik)⟩
          | nullable => rw [hik] at hroot; simp at hroot
          | container =>
              rw [hik] at hroot
              rcases (innerKind_eq_container_iff u).mp hik with ⟨w, rfl⟩ | rfl
              · cases hp : sharedPayloadOk m w with
                | true => simp [hp] at hroot
                | false => simp [hp] at hroot; subst hroot; exact ⟨_, .refl _, .sharedWeak_vec_bad_payload hm hp⟩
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
  | .heap t | .heapOpt t | .vec t | .handleOwn t | .handleOwnOpt t => dropEff t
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
  | handle (t : STy) : ValTyped .triv (.handle t)
  | borrow (t : STy) : ValTyped .triv (.borrow t)
  | borrowMut (t : STy) : ValTyped .triv (.borrowMut t)
  | arena (t : STy) : ValTyped .triv (.arena t)
  | arenaMut (t : STy) : ValTyped .triv (.arenaMut t)
  | arenaBrand (t : STy) : ValTyped .triv (.arenaBrand t)
  | arenaStr : ValTyped .triv .arenaStr
  | bumpArena : ValTyped .triv .bumpArena
  | gcWeak (t : STy) : ValTyped .triv (.gcWeak t)
  | sharedWeak (m : SharedMode) (t : STy) : ValTyped .triv (.sharedWeak m t)
  | raw (t : STy) : ValTyped .triv (.raw t)
  | dyn : ValTyped .triv .dyn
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
  | moved _ | scalar _ | lit | unit | str | string | slice _ | handle _
  | borrow _ | borrowMut _ | arena _ | arenaMut _ | arenaBrand _ | arenaStr | bumpArena
  | gcWeak _ | sharedWeak _ _ | raw _ | dyn | fnTy | fiber
  | optNone _ | heapOptNone _ | handleOwnOptNone _ | gcOptNone _
  | seqNil_array _ | seqNil_vec _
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
  | seqCons_array _ _ ih_hd ih_tl | seqCons_vec _ _ ih_hd ih_tl =>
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
  ("P20-R2 handle(own) dyn = E0304",
    checkNF .source (.handleOwn .dyn) == some .E0304),
  ("P20-R2 handle(own) fn = E0304",
    checkNF .source (.handleOwn .fnTy) == some .E0304),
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
  ("P20-R6 arena('a)? ok",
    checkNF .source (.opt (.arenaBrand (.scalar .i64))) == none),
  ("P20-R6 raw? ok",
    checkNF .source (.opt (.raw (.scalar .i64))) == none),
  ("nest heap gc = E0304",
    checkNF .source (.heap (.gc (.scalar .i64))) == some .E0304),
  ("heap dyn ok", checkNF .source (.heap .dyn) == none),
  ("heap fn ok", checkNF .source (.heap .fnTy) == none),
  ("arena vec i64 ok",
    checkNF .source (.arena (.vec (.scalar .i64))) == none),
  ("arena string = E0327",
    checkNF .source (.arena .string) == some .E0327),
  ("arena(mut) i64 ok",
    checkNF .source (.arenaMut (.scalar .i64)) == none),
  ("arena(mut) string = E0323",
    checkNF .source (.arenaMut .string) == some .E0323),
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
  ("raw vec = stage4Raw",
    checkNF .source (.raw (.vec (.scalar .i64))) == some .stage4Raw),
  ("raw fn = stage4Raw",
    checkNF .source (.raw .fnTy) == some .stage4Raw),
  ("raw dyn = E0304",
    checkNF .source (.raw .dyn) == some .E0304),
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
  ("opt opt = E0302",
    checkNF .source (.opt (.opt (.scalar .i64))) == some .E0302),
  ("opt heapOpt = E0302",
    checkNF .source (.opt (.heapOpt (.scalar .i64))) == some .E0302),
  ("opt gcOpt = E0302",
    checkNF .source (.opt (.gcOpt (.scalar .i64))) == some .E0302),
  ("opt handleOwnOpt = E0302",
    checkNF .source (.opt (.handleOwnOpt (.scalar .i64))) == some .E0302),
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
  ("vec i64 needsDrop and arena",
    needsDrop (.vec (.scalar .i64)) && arenaStorable (.vec (.scalar .i64))),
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
  ("arena(mut) []i64 = E0323",
    checkNF .source (.arenaMut (.slice (.scalar .i64))) == some .E0323),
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
      checkNF .source (.arenaBrand (.opt .dyn)) == some .E0302 &&
      checkNF .source (.handle (.opt .dyn)) == some .E0302 &&
      checkNF .source (.handleOwn (.opt .dyn)) == some .E0302 &&
      checkNF .source (.handleOwnOpt (.opt .dyn)) == some .E0302 &&
      checkNF .source (.borrow (.opt .dyn)) == some .E0302 &&
      checkNF .source (.borrowMut (.opt .dyn)) == some .E0302 &&
      checkNF .source (.shared .mutex (.opt .dyn)) == some .E0302 &&
      checkNF .source (.shared .atomic (.opt .dyn)) == some .E0302 &&
      checkNF .source (.sharedWeak .readonly (.opt .dyn)) == some .E0302 &&
      checkNF .source (.raw (.opt .dyn)) == some .E0302)
]

def requiredF1 : List String := [
  "borrow T mut self = E0106",
  "erase heap dyn charges payload",
  "opt opt = E0302",
  "opt heapOpt = E0302",
  "opt gcOpt = E0302",
  "opt handleOwnOpt = E0302",
  "sharedWeak construct charges nothing",
  "arena(mut) str = E0323",
  "arena(mut) []i64 = E0323",
  "heap dyn? = E0302",
  "gc dyn? = E0302"
]

def probeHas (ps : List (String × Bool)) (name : String) : Bool :=
  ps.any (fun p => p.1 == name && p.2)

theorem requiredF1_present : requiredF1.all (probeHas f1Probes) = true := rfl

theorem f1Probes_ok : f1Probes.all (fun p => p.2) = true := rfl

end JennyCore.Predicates
