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
  | .prod a b => isView a || isView b
  | .struct _ f | .enum _ f => isView f
  | .opt t | .array t => isView t
  | _ => false

/-- P-20 切断：`handle` / `handle(own)` / `handle(own)?` 的值是索引，本身不是 `TreeOnly`。
    载荷是否 `TreeOnly` 在 `new handle` 处另查（`E0335`）。 -/
def treeOnly : STy → Bool
  | .borrow _ | .borrowMut _ | .fnTy | .dyn | .fiber => true
  | .handle _ | .handleOwn _ | .handleOwnOpt _ => false
  | .heapDyn | .heapFn | .gcDyn | .gcFn => false
  | .prod a b => treeOnly a || treeOnly b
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
  | .prod a b => domainBound a || domainBound b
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
  | .prod a b => mayContainStrongGc a || mayContainStrongGc b
  | .struct _ f | .enum _ f => mayContainStrongGc f
  | .shared _ t | .sharedWeak _ t => mayContainStrongGc t
  | _ => false

def hasHook : STy → Bool
  | .struct hook f | .enum hook f => !hook.isEmpty || hasHook f
  | .prod a b => hasHook a || hasHook b
  | .opt t | .array t | .heap t | .heapOpt t | .vec t => hasHook t
  | _ => false

def hasUnique : STy → Bool
  | .heap _ | .heapOpt _ | .vec _ | .handleOwn _ | .handleOwnOpt _
  | .borrow _ | .borrowMut _ | .bumpArena | .heapDyn | .heapFn | .fiber
  | .param _ => true
  | .prod a b => hasUnique a || hasUnique b
  | .struct _ f | .enum _ f => hasUnique f
  | .opt t | .array t => hasUnique t
  | _ => false

def hasShared : STy → Bool
  | .string | .gc _ | .gcOpt _ | .gcDyn | .gcFn | .shared _ _ | .sharedWeak _ _ => true
  | .prod a b => hasShared a || hasShared b
  | .struct _ f | .enum _ f => hasShared f
  | .opt t | .array t | .vec t | .heap t | .heapOpt t => hasShared t
  | _ => false

/-- 结构递归，使 `needsDrop (prod a b) = needsDrop a || needsDrop b` 是定义性等式。
    嵌套钩子与字段里的 `fn` 都算进去。别名节点不展开（答案在 `unfold` 之后）。 -/
def needsDrop : STy → Bool
  | .prod a b => needsDrop a || needsDrop b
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
  | .prod a b => arenaStorable a && arenaStorable b
  | .struct hook f | .enum hook f => hook.isEmpty && arenaStorable f
  | .opt t | .array t => arenaStorable t
  | .vec t => arenaStorable t
  | _ => false

/-- 冻结 `Vec` 及其聚合。next/04 C-31：这一支 `NeedsDrop` 与 `ArenaStorable` 可以同时成立。 -/
def inFrozenFragment : STy → Bool
  | .vec t => arenaStorable t
  | .prod a b => inFrozenFragment a || inFrozenFragment b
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
  | .prod a b => send a && send b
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
  | .prod a b => sync a && sync b
  | .struct _ f | .enum _ f => sync f
  | .shared .atomic t | .sharedWeak .atomic t => isScalar t
  | .shared .mutex t | .sharedWeak .mutex t => send t
  | .shared .readonly t | .shared .rwlock t
  | .sharedWeak .readonly t | .sharedWeak .rwlock t => send t && sync t
end

def aliasFree : STy → Bool
  | .alias0 _ | .alias1 _ _ => false
  | .prod a b => aliasFree a && aliasFree b
  | .struct _ f | .enum _ f => aliasFree f
  | .slice t | .opt t | .array t | .vec t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .arenaBrand t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .shared _ t | .sharedWeak _ t => aliasFree t
  | _ => true

def paramFree : STy → Bool
  | .param _ => false
  | .prod a b => paramFree a && paramFree b
  | .struct _ f | .enum _ f => paramFree f
  | .slice t | .opt t | .array t | .vec t | .heap t | .heapOpt t
  | .handleOwn t | .handleOwnOpt t | .handle t | .borrow t | .borrowMut t
  | .arena t | .arenaMut t | .arenaBrand t | .gc t | .gcOpt t | .gcWeak t
  | .raw t | .shared _ t | .sharedWeak _ t | .alias1 _ t => paramFree t
  | _ => true

/-- 一元别名体只允许 0 号参数。外层自由参数先代入再展开。 -/
def onlyParam0 : STy → Bool
  | .param i => i == 0
  | .prod a b => onlyParam0 a && onlyParam0 b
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
      if ctor == "shared" || ctor == "sharedWeak" then some .E0704 else some .E0203
  | .dyn =>
      if allowsDynFn ctor then none else some nest
  | .fn =>
      if allowsDynFn ctor then none
      else if ctor == "raw" then some .stage4Raw
      else some nest
  | .ref => some nest
  | .nullable =>
      if ctor == "shared" || ctor == "sharedWeak" then none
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
    可空再套可空（`T?`、`heap?`、`gc?`、`handle(own)?`）是 `E0302`，先于引用嵌套 `E0304`。 -/
def optOuter (phase : CheckPhase) (inner : STy) : Option PDiag :=
  match inner with
  | .opt _ | .heapOpt _ | .gcOpt _ | .handleOwnOpt _ => some .E0302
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
      (if m == .atomic && !isScalar t then some .gapAtomicScalar
       else cell phase "shared" t (some m))
        <|> checkNF phase t
  | .sharedWeak m t =>
      (if m == .atomic && !isScalar t then some .gapAtomicScalar
       else cell phase "sharedWeak" t (some m))
        <|> checkNF phase t
  | .prod a b => checkNF phase a <|> checkNF phase b
  | .struct _ f => checkNF phase f
  | .enum _ f => checkNF phase f
  | .slice t => checkNF phase t
  | .array t => checkNF phase t
  | .vec t => checkNF phase t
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

/-! ### DropEff（P-20 §3.4） -/

def dropEff : STy → List Effect
  | .struct hook f => hook ++ dropEff f
  | .enum hook f => hook ++ dropEff f
  | .prod a b => dropEff a ++ dropEff b
  | .opt t | .array t => dropEff t
  | .heap t | .heapOpt t | .vec t | .handleOwn t | .handleOwnOpt t => dropEff t
  | _ => []

/-- `gc` / `shared` 的载荷效果记在构造点，不进入持有者的 `dropEff`。
    `shared(weak)` 不构造 `T`，收费为空。 -/
def constructCharge : STy → List Effect
  | .gc t | .gcOpt t | .shared _ t => dropEff t
  | _ => []

/-- 构造点与擦除点。擦除后的载体（`heap dyn` / `gc dyn` / `heap fn` / `gc fn`，
    以及 `gc` / `shared` 持有者）自己的 `dropEff` 不含载荷，载荷记在本事件上。 -/
inductive Construct where
  | newGc (t : STy)
  | newShared (m : SharedMode) (t : STy)
  | eraseHeapDyn (t : STy)
  | eraseGcDyn (t : STy)
  | newHeapFn (env : STy)
  | newGcFn (env : STy)
  deriving DecidableEq, Repr

def constructDrop : Construct → List Effect
  | .newGc t | .newShared _ t | .eraseHeapDyn t | .eraseGcDyn t => dropEff t
  | .newHeapFn env | .newGcFn env => dropEff env

def erasedCarrier : Construct → STy
  | .newGc t => .gc t
  | .newShared m t => .shared m t
  | .eraseHeapDyn _ => .heapDyn
  | .eraseGcDyn _ => .gcDyn
  | .newHeapFn _ => .heapFn
  | .newGcFn _ => .gcFn

def runtimeDrop (c : Construct) : List Effect :=
  constructDrop c

def staticBound (c : Construct) : List Effect :=
  constructDrop c ++ dropEff (erasedCarrier c)

theorem carrier_drop_empty (c : Construct) : dropEff (erasedCarrier c) = [] := by
  cases c <;> rfl

/-- 构造 / 擦除点前移的 `dropEff` 是运行期 `T.drop`（或捕获环境 `Env.drop`）的上界。 -/
theorem erased_construct_dropEff_sound (c : Construct) (e : Effect) :
    dropEff (erasedCarrier c) = [] ∧ (e ∈ runtimeDrop c → e ∈ staticBound c) := by
  cases c <;> refine ⟨rfl, ?_⟩ <;> intro h <;> exact List.mem_append_left _ h

inductive Mask where
  | here
  | skip
  | under (m : Mask)
  | left (m : Mask)
  | right (m : Mask)
  | both (ml mr : Mask)
  deriving Inhabited

def runDropMasked : Mask → STy → List Effect
  | .skip, _ => []
  | .here, t => dropEff t
  | .under m, .struct hook f => hook ++ runDropMasked m f
  | .under m, .enum hook f => hook ++ runDropMasked m f
  | .under m, .prod a b => runDropMasked m a ++ runDropMasked m b
  | .under m, .opt t => runDropMasked m t
  | .under m, .array t => runDropMasked m t
  | .under m, .heap t => runDropMasked m t
  | .under m, .heapOpt t => runDropMasked m t
  | .under m, .vec t => runDropMasked m t
  | .under m, .handleOwn t => runDropMasked m t
  | .under m, .handleOwnOpt t => runDropMasked m t
  | .under _, _ => []
  | .left m, .prod a _ => runDropMasked m a
  | .right m, .prod _ b => runDropMasked m b
  | .both ml mr, .prod a b => runDropMasked ml a ++ runDropMasked mr b
  | .left _, _ => []
  | .right _, _ => []
  | .both _ _, _ => []

theorem dropEff_monotone_sound (m : Mask) (τ : STy) :
    ∀ e, e ∈ runDropMasked m τ → e ∈ dropEff τ := by
  induction τ generalizing m with
  | prod a b iha ihb =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m =>
          simp only [runDropMasked, dropEff, List.mem_append] at h ⊢
          cases h with
          | inl ha => exact Or.inl (iha m e ha)
          | inr hb => exact Or.inr (ihb m e hb)
      | left m =>
          simp only [runDropMasked, dropEff, List.mem_append] at h ⊢
          exact Or.inl (iha m e h)
      | right m =>
          simp only [runDropMasked, dropEff, List.mem_append] at h ⊢
          exact Or.inr (ihb m e h)
      | both ml mr =>
          simp only [runDropMasked, dropEff, List.mem_append] at h ⊢
          cases h with
          | inl ha => exact Or.inl (iha ml e ha)
          | inr hb => exact Or.inr (ihb mr e hb)
  | struct hook f ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m =>
          simp only [runDropMasked, dropEff, List.mem_append] at h ⊢
          cases h with
          | inl he => exact Or.inl he
          | inr he => exact Or.inr (ih m e he)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | enum hook f ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m =>
          simp only [runDropMasked, dropEff, List.mem_append] at h ⊢
          cases h with
          | inl he => exact Or.inl he
          | inr he => exact Or.inr (ih m e he)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | opt t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | array t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | heap t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | heapOpt t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | vec t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | handleOwn t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | handleOwnOpt t ih =>
      intro e h
      cases m with
      | skip => simp [runDropMasked] at h
      | here => simpa [runDropMasked] using h
      | under m => exact ih m e (by simpa [runDropMasked, dropEff] using h)
      | left _ => simp [runDropMasked] at h
      | right _ => simp [runDropMasked] at h
      | both _ _ => simp [runDropMasked] at h
  | scalar _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | lit => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | unit => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | str => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | string => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | slice _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | handle _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | borrow _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | borrowMut _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | arena _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | arenaMut _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | arenaBrand _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | arenaStr => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | bumpArena => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | gc _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | gcOpt _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | gcWeak _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | dyn => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | fnTy => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | heapDyn => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | heapFn => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | gcDyn => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | gcFn => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | raw _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | shared _ _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | sharedWeak _ _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | fiber => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | param _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | alias0 _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h
  | alias1 _ _ => intro e h; cases m <;> simp [runDropMasked, dropEff] at h

/-- 故障展开不记账。物理钩子仍可能跑，账目保持空。 -/
def faultUnwindAccount : List Effect := []

theorem fault_unwind_not_in_account :
    dropEff (.struct [.io] .unit) = [.io] ∧ faultUnwindAccount = [] :=
  ⟨rfl, rfl⟩

theorem guard_return_not_recounted (τ : STy) : runDropMasked .skip τ = [] := rfl

inductive CtrlExit where
  | blockEnd | ret | question | raise | overwrite | explicitDrop
  deriving DecidableEq, Repr

def ctrlMask : CtrlExit → Mask
  | .blockEnd | .ret | .question | .raise | .overwrite | .explicitDrop => .here

theorem ctrl_exit_effects_subset (x : CtrlExit) (τ : STy) (e : Effect) :
    e ∈ runDropMasked (ctrlMask x) τ → e ∈ dropEff τ :=
  dropEff_monotone_sound (ctrlMask x) τ e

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
  ("gc construct charges payload",
    dropEff (.gc (.struct [.io] .unit)) == [] &&
      constructCharge (.gc (.struct [.io] .unit)) == [.io] &&
      constructDrop (.newGc (.struct [.io] .unit)) == [.io]),
  ("sharedWeak construct charges nothing",
    constructCharge (.sharedWeak .mutex (.struct [.io] .unit)) == []),
  ("new shared charges payload",
    constructDrop (.newShared .mutex (.struct [.io] .unit)) == [.io] &&
      dropEff (.shared .mutex (.struct [.io] .unit)) == []),
  ("erase heap dyn charges payload",
    constructDrop (.eraseHeapDyn (.struct [.io] .unit)) == [.io] &&
      dropEff .heapDyn == []),
  ("erase gc dyn charges payload",
    constructDrop (.eraseGcDyn (.struct [.io] .unit)) == [.io] &&
      dropEff .gcDyn == []),
  ("new heap fn charges env",
    constructDrop (.newHeapFn (.struct [.io] .unit)) == [.io] &&
      dropEff .heapFn == []),
  ("new gc fn charges env",
    constructDrop (.newGcFn (.struct [.io] .unit)) == [.io] &&
      dropEff .gcFn == []),
  ("skip mask does not recount",
    runDropMasked .skip (.struct [.io] .unit) == [])
]

def requiredF1 : List String := [
  "borrow T mut self = E0106",
  "erase heap dyn charges payload",
  "opt opt = E0302",
  "opt heapOpt = E0302",
  "opt gcOpt = E0302",
  "opt handleOwnOpt = E0302",
  "sharedWeak construct charges nothing"
]

def probeHas (ps : List (String × Bool)) (name : String) : Bool :=
  ps.any (fun p => p.1 == name && p.2)

theorem requiredF1_present : requiredF1.all (probeHas f1Probes) = true := rfl

theorem f1Probes_ok : f1Probes.all (fun p => p.2) = true := rfl

end JennyCore.Predicates
