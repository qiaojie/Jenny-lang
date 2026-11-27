/-
  JennyCore/Types.lean
  形式化对象：
  - core/01 类型构造（标量、独占缓冲、共享字符串、切片/字符串视图、heap 装箱、复合结构体）
  - core/02 §1 类型特征四分法（TrivialCopy / UniqueMove / SharedValue / NeedsDrop）与参数三态
  - core/02 §2.6 形参落点表（CallerPlace vs CalleeCopy vs CalleeOwned）
  - core/03 §1.1–§1.2 IsView 递归传染与 §3.1 heap 禁装视图（E0203 / 公理 A12）
-/

namespace JennyCore

/-- 变量标识符（局部槽位或形参槽位） -/
abbrev VarId := Nat

/-- 堆块分配标识符 -/
abbrev AllocId := Nat

/-- 核心类型语法（Featherweight Jenny） -/
inductive Ty where
  | int        -- i64 标量：纯位模式，TrivialCopy
  | uniqueBuf  -- Vec<i64> / 独占资源句柄：UniqueMove ∧ NeedsDrop
  | sharedStr  -- String（RC 不可变缓冲）：SharedValue ∧ NeedsDrop
  | viewSlice  -- []i64 / str：非拥有栈绑定借用投影，IsView
  | box (inner : Ty)      -- heap T：独占装箱（wf 要求 ¬inner.isView，对应 E0203）
  | pair (fst snd : Ty)   -- 二元复合 struct：递归推导特征与视图传染（core/03 §1.2）
  deriving DecidableEq, Repr

namespace Ty

/-- core/03 §1.1 & §1.2：视图谓词 IsView（含结构体字段传染） -/
def isView : Ty → Bool
  | .int       => false
  | .uniqueBuf => false
  | .sharedStr => false
  | .viewSlice => true
  | .box _     => false
  | .pair a b  => a.isView || b.isView

/-- 是否直接或递归含有唯一所有权资源 -/
def hasUnique : Ty → Bool
  | .int       => false
  | .uniqueBuf => true
  | .sharedStr => false
  | .viewSlice => false
  | .box _     => true
  | .pair a b  => a.hasUnique || b.hasUnique

/-- 是否直接或递归含有引用计数共享值资源 -/
def hasShared : Ty → Bool
  | .int       => false
  | .uniqueBuf => false
  | .sharedStr => true
  | .viewSlice => false
  | .box _     => false
  | .pair a b  => a.hasShared || b.hasShared

/-- core/02 §1：NeedsDrop(τ) -/
def needsDrop (τ : Ty) : Bool :=
  τ.hasUnique || τ.hasShared

/-- core/02 §1：UniqueMove(τ)（优先级高于 SharedValue） -/
def isUniqueMove (τ : Ty) : Bool :=
  τ.hasUnique

/-- core/02 §1：SharedValue(τ)（互斥优先级：不含唯一资源但含共享计数资源） -/
def isSharedValue (τ : Ty) : Bool :=
  !τ.hasUnique && τ.hasShared

/-- core/02 §1（含 Send/Sync Q5 视图正交条款）：非视图且免析构的纯平凡复制类型 -/
def isPlainTrivialCopy (τ : Ty) : Bool :=
  !τ.needsDrop && !τ.isView

/-- core/03 §3.1：类型良构性 wf（禁止 heap 装箱视图 `heap View`，对应 E0203 / 公理 A12） -/
def wf : Ty → Bool
  | .int        => true
  | .uniqueBuf  => true
  | .sharedStr  => true
  | .viewSlice  => true
  | .box inner  => !inner.isView && inner.wf
  | .pair a b   => a.wf && b.wf

end Ty

/-- core/02 §2.1：参数传递三态（意图维度） -/
inductive ParamMode where
  | readOnly   -- 默认只读借用 `x: T`
  | mutBorrow  -- 原地可变借用 `mut x: T`
  | ownMove    -- 所有权移交 `own x: T`
  deriving DecidableEq, Repr

/-- core/02 §2.6：同步函数形参落点表（决定 Place(p) 是否指向调用方位置） -/
inductive ParamLanding where
  | callerPlace  -- 落点在调用方位置（只读 UniqueMove/SharedValue、mut 形参）
  | calleeCopy   -- 落点在被调方栈副本（只读免析构值：标量、纯视图及视图+标量记录，D10）
  | calleeOwned  -- 落点归被调方所有并在出口析构（own 形参）
  deriving DecidableEq, Repr

/-- 按 core/02 §2.6 与 core/03 §3.1（台账 D10）计算形参落点 -/
def paramLanding (mode : ParamMode) (τ : Ty) : ParamLanding :=
  match mode with
  | .ownMove   => .calleeOwned
  | .mutBorrow => .callerPlace
  | .readOnly  =>
      if τ.needsDrop then .callerPlace else .calleeCopy

/-! ### 公理 A12（类型谓词封闭与互斥性质）机器检查证明 -/

/-- UniqueMove 与 SharedValue 严格互斥（core/02 §1 第 26 行） -/
theorem uniqueMove_disjoint_sharedValue (τ : Ty) :
    ¬(τ.isUniqueMove = true ∧ τ.isSharedValue = true) := by
  intro ⟨hU, hS⟩
  simp [Ty.isUniqueMove, Ty.isSharedValue] at hU hS
  simp_all

/-- NeedsDrop 当且仅当 UniqueMove 或 SharedValue（core/02 §1） -/
theorem needsDrop_iff_unique_or_shared (τ : Ty) :
    τ.needsDrop = true ↔ (τ.isUniqueMove = true ∨ τ.isSharedValue = true) := by
  simp [Ty.needsDrop, Ty.isUniqueMove, Ty.isSharedValue]
  cases hU : τ.hasUnique <;> cases hS : τ.hasShared <;> simp

/-- 纯平凡复制类型既无析构义务也不是视图（core/02 §1） -/
theorem plainTrivialCopy_disjoint (τ : Ty)
    (h : τ.isPlainTrivialCopy = true) :
    τ.needsDrop = false ∧ τ.isView = false := by
  simp [Ty.isPlainTrivialCopy] at h
  exact h

/-- A12 装箱封锁：良构的 `box inner`（`heap T`）自身不是视图，且内层绝不含视图（防视图上堆 E0203） -/
theorem box_wf_seals_view (inner : Ty)
    (hwf : (Ty.box inner).wf = true) :
    (Ty.box inner).isView = false ∧ inner.isView = false := by
  simp [Ty.wf, Ty.isView] at hwf ⊢
  exact hwf.1

end JennyCore
