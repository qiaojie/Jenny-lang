/-
  JennyCore/Runtime.lean
  形式化对象：
  - core/00 §10.2 根公理 Ω₁（存在与守恒）、Ω₂（观测一致性）、Ω₃（引用锚定）的物理故障检测语义
  - core/02 §2.2 死槽置 NULL（vMoved）与 §3.1.7 覆写三步协议（先求右值、先写新值、后析构旧值）
  - 容器扩容重分配（pushRealloc 物理释放旧块并分配新块，使悬垂视图逃逸在运行期立即暴露为故障）
-/
import JennyCore.Types

namespace JennyCore

/-- 堆块物理状态 -/
inductive BlockState where
  | unallocated
  | liveUnique (payload : Int)          -- C = 1：独占堆块（Vec / heap T）
  | liveRC (rc : Nat) (payload : Int)   -- C = N：引用计数不可变块（String），合法存活要求 rc ≥ 1
  | freed                               -- 已物理释放（再次读写或释放即触发 Ω₁ / Ω₃ 违例）
  deriving DecidableEq, Repr

namespace BlockState

/-- 堆块当前是否物理存活 -/
def isLive : BlockState → Bool
  | .liveUnique _  => true
  | .liveRC rc _   => decide (rc ≥ 1)
  | .unallocated   => false
  | .freed         => false

end BlockState

/-- 运行期槽位值表示 -/
inductive RVal where
  | vInt (n : Int)
  | vUnique (id : AllocId)     -- 持有堆块 id 的唯一所有权
  | vShared (id : AllocId)     -- 持有堆块 id 的 1 份强引用计数
  | vViewHeap (id : AllocId)   -- 指向堆块 id 的非拥有地址视图（0 RC、0 所有权，纯地址锚定）
  | vViewStatic (lit : Int)    -- 指向静态只读池 .rodata 的视图（Origin = {Static}）
  | vMoved                     -- 已移交/已析构死槽（对应 core/02 §2.2 置 NULL）
  deriving DecidableEq, Repr

/-- 违反根公理 Ω₁ ~ Ω₃ 的物理内存故障（安全定理的目标即证明良型程序永不触发任何此类故障） -/
inductive MemoryFault where
  | useAfterMove (x : VarId)        -- 读取或重复释放已置 NULL 的 Moved 死槽（违反 Ω₁）
  | useAfterFree (id : AllocId)     -- 访问未分配或已物理释放的堆块（违反 Ω₁.1）
  | doubleFree (id : AllocId)       -- 二次释放独占块或释放零计数块（违反 Ω₁.3）
  | danglingViewRead (id : AllocId) -- 解引用目标已释放的悬垂视图（违反 Ω₃.1 Live(v) ⊆ Alive(S)）
  | typeConfusion                   -- 运行期表示与操作不匹配（违反 Ω₁.2）
  deriving DecidableEq, Repr

/-- 函数式堆更新 -/
def setHeap (h : AllocId → BlockState) (id : AllocId) (bs : BlockState) : AllocId → BlockState :=
  fun k => if k = id then bs else h k

/-- 函数式槽位更新 -/
def setSlot (ρ : VarId → RVal) (x : VarId) (v : RVal) : VarId → RVal :=
  fun y => if y = x then v else ρ y

@[simp] theorem setHeap_eq (h : AllocId → BlockState) (id : AllocId) (bs : BlockState) :
    setHeap h id bs id = bs := by
  simp [setHeap]

@[simp] theorem setHeap_ne (h : AllocId → BlockState) (id k : AllocId) (bs : BlockState) (hne : k ≠ id) :
    setHeap h id bs k = h k := by
  simp [setHeap, hne]

@[simp] theorem setSlot_eq (ρ : VarId → RVal) (x : VarId) (v : RVal) :
    setSlot ρ x v x = v := by
  simp [setSlot]

@[simp] theorem setSlot_ne (ρ : VarId → RVal) (x y : VarId) (v : RVal) (hne : y ≠ x) :
    setSlot ρ x v y = ρ y := by
  simp [setSlot, hne]

/-- 抽象存储机状态 -/
structure MState where
  heap   : AllocId → BlockState
  nextId : AllocId
  slots  : VarId → RVal

namespace MState

/-- 空机器状态（供独立函数测试使用） -/
def empty : MState where
  heap   := fun _ => .unallocated
  nextId := 0
  slots  := fun _ => .vMoved

/-- 导出 [0, nextId) 的堆块快照供 #eval 观察与泄漏核查 -/
def dumpHeap (st : MState) : List (AllocId × BlockState) :=
  (List.range st.nextId).map (fun id => (id, st.heap id))

/-- 导出 [0, n) 的槽位快照供 #eval 观察 -/
def dumpSlots (st : MState) (n : Nat) : List (VarId × RVal) :=
  (List.range n).map (fun x => (x, st.slots x))

end MState

/-- 降级后的核语言表达式（Core IR Expr） -/
inductive CoreExpr where
  | litInt (n : Int)                    -- 整数字面量
  | staticView (lit : Int)              -- 静态字符串字面量视图（Origin = {Static}）
  | allocUnique (init : Int)            -- 构造独占缓冲 Vec/heap Buf
  | allocShared (init : Int)            -- 构造引用计数字符串 String
  | copyBitwise (x : VarId)             -- 按位复制标量或视图（视图复制不增 RC）
  | retainShared (x : VarId)            -- SharedValue 赋值隐式 retain（RC + 1）
  | moveSlot (x : VarId)                -- 显式 `own x` 移交（原槽立即置 vMoved / NULL）
  | bufLen (x : VarId)                  -- 只读读取容器负载 `x.len()`
  | mkView (x : VarId)                  -- 派生切片/字符串视图 `x.as_slice()` / `s.as_str()`（0 RC）
  | readView (x : VarId)                -- 解引用视图读取内容（校验目标块未释放，测 Ω₃）
  | consumeAndRebuild (x : VarId) (delta : Int) -- 消费 `own x` 并返回新独占缓冲（测 `x = f(own x)`）
  deriving DecidableEq, Repr

/-- 降级后的核语言语句（已由静态检查器织入 φ-Join 补齐 drop、覆写三步标志与作用域出口 LIFO drop） -/
inductive CoreStmt where
  | skip
  | seq (s1 s2 : CoreStmt)
  | letBind (x : VarId) (mutable : Bool) (e : CoreExpr)
  | overwrite (x : VarId) (dropOld : Bool) (rhs : CoreExpr) -- core/02 §3.1.7 覆写三步
  | dropSlot (x : VarId)                                    -- 显式 `drop x` 或自动织入的 NeedsDrop 出口析构
  | endScope (x : VarId)                                    -- 词法块出口结束非析构绑定（含视图 Live(v)，core/03 §3.2，零运行期开销）
  | pushRealloc (x : VarId) (arg : CoreExpr)                -- `x.push(arg)`：求实参后重分配缓冲（释放旧块）
  | ifPos (condVar : VarId) (thenBr elseBr : CoreStmt)      -- 条件分支
  deriving DecidableEq, Repr

/-- 释放一个需要析构（NeedsDrop）的运行期值 -/
def dropValue (v : RVal) (st : MState) : Except MemoryFault MState :=
  match v with
  | .vUnique id =>
      match st.heap id with
      | .liveUnique _ => .ok { st with heap := setHeap st.heap id .freed }
      | .freed        => .error (.doubleFree id)
      | _             => .error (.useAfterFree id)
  | .vShared id =>
      match st.heap id with
      | .liveRC rc payload =>
          if rc == 0 then
            .error (.doubleFree id)
          else if rc == 1 then
            .ok { st with heap := setHeap st.heap id .freed }
          else
            .ok { st with heap := setHeap st.heap id (.liveRC (rc - 1) payload) }
      | .freed => .error (.doubleFree id)
      | _      => .error (.useAfterFree id)
  | _ => .error .typeConfusion

/-- CoreExpr 小步/大步求值语义（任何悬垂解引用或死槽读取均立即返回 MemoryFault） -/
def evalExpr (e : CoreExpr) (st : MState) : Except MemoryFault (RVal × MState) :=
  match e with
  | .litInt n =>
      .ok (.vInt n, st)
  | .staticView lit =>
      .ok (.vViewStatic lit, st)
  | .allocUnique init =>
      let id := st.nextId
      .ok (.vUnique id, { st with heap := setHeap st.heap id (.liveUnique init), nextId := id + 1 })
  | .allocShared init =>
      let id := st.nextId
      .ok (.vShared id, { st with heap := setHeap st.heap id (.liveRC 1 init), nextId := id + 1 })
  | .copyBitwise x =>
      match st.slots x with
      | .vInt n          => .ok (.vInt n, st)
      | .vViewHeap id    => .ok (.vViewHeap id, st)
      | .vViewStatic lit => .ok (.vViewStatic lit, st)
      | .vMoved          => .error (.useAfterMove x)
      | _                => .error .typeConfusion
  | .retainShared x =>
      match st.slots x with
      | .vShared id =>
          match st.heap id with
          | .liveRC rc payload =>
              if rc ≥ 1 then
                .ok (.vShared id, { st with heap := setHeap st.heap id (.liveRC (rc + 1) payload) })
              else
                .error (.useAfterFree id)
          | _ => .error (.useAfterFree id)
      | .vMoved => .error (.useAfterMove x)
      | _       => .error .typeConfusion
  | .moveSlot x =>
      match st.slots x with
      | .vUnique id =>
          match st.heap id with
          | .liveUnique _ =>
              .ok (.vUnique id, { st with slots := setSlot st.slots x .vMoved })
          | _ => .error (.useAfterFree id)
      | .vShared id =>
          match st.heap id with
          | .liveRC rc _ =>
              if rc ≥ 1 then
                .ok (.vShared id, { st with slots := setSlot st.slots x .vMoved })
              else
                .error (.useAfterFree id)
          | _ => .error (.useAfterFree id)
      | .vMoved => .error (.useAfterMove x)
      | _       => .error .typeConfusion
  | .bufLen x =>
      match st.slots x with
      | .vUnique id =>
          match st.heap id with
          | .liveUnique payload => .ok (.vInt payload, st)
          | _                   => .error (.useAfterFree id)
      | .vShared id =>
          match st.heap id with
          | .liveRC rc payload =>
              if rc ≥ 1 then .ok (.vInt payload, st) else .error (.useAfterFree id)
          | _ => .error (.useAfterFree id)
      | .vMoved => .error (.useAfterMove x)
      | _       => .error .typeConfusion
  | .mkView x =>
      match st.slots x with
      | .vUnique id =>
          match st.heap id with
          | .liveUnique _ => .ok (.vViewHeap id, st)
          | _             => .error (.useAfterFree id)
      | .vShared id =>
          match st.heap id with
          | .liveRC rc _ =>
              if rc ≥ 1 then .ok (.vViewHeap id, st) else .error (.useAfterFree id)
          | _ => .error (.useAfterFree id)
      | .vMoved => .error (.useAfterMove x)
      | _       => .error .typeConfusion
  | .readView x =>
      match st.slots x with
      | .vViewHeap id =>
          match st.heap id with
          | .liveUnique payload => .ok (.vInt payload, st)
          | .liveRC rc payload  =>
              if rc ≥ 1 then .ok (.vInt payload, st) else .error (.danglingViewRead id)
          | _                   => .error (.danglingViewRead id)
      | .vViewStatic lit => .ok (.vInt lit, st)
      | .vMoved          => .error (.useAfterMove x)
      | _                => .error .typeConfusion
  | .consumeAndRebuild x delta =>
      match st.slots x with
      | .vUnique oldId =>
          match st.heap oldId with
          | .liveUnique oldPayload =>
              let h1 := setHeap st.heap oldId .freed
              let newId := st.nextId
              let h2 := setHeap h1 newId (.liveUnique (oldPayload + delta))
              .ok (.vUnique newId, { heap := h2, nextId := newId + 1, slots := setSlot st.slots x .vMoved })
          | .freed => .error (.doubleFree oldId)
          | _      => .error (.useAfterFree oldId)
      | .vMoved => .error (.useAfterMove x)
      | _       => .error .typeConfusion

/-- CoreStmt 操作语义 -/
def execStmt : CoreStmt → MState → Except MemoryFault MState
  | .skip, st => .ok st
  | .seq s1 s2, st => do
      let st1 ← execStmt s1 st
      execStmt s2 st1
  | .letBind x _ e, st => do
      let (v, st1) ← evalExpr e st
      .ok { st1 with slots := setSlot st1.slots x v }
  | .overwrite x dropOld rhs, st => do
      -- core/02 §3.1.7：
      -- ① 先求值右值 rhs（允许 `x = consumeAndRebuild(own x)` 或 `v = sub_view(v)`）
      let (newVal, st1) ← evalExpr rhs st
      -- ② 先将新值写入位置 x，再析构旧值（守恒公理 A2：旧值析构期间位置已持完整新值）
      if dropOld then
        let oldVal := st1.slots x
        let stWritten := { st1 with slots := setSlot st1.slots x newVal }
        dropValue oldVal stWritten
      else
        .ok { st1 with slots := setSlot st1.slots x newVal }
  | .dropSlot x, st =>
      match st.slots x with
      | .vMoved => .error (.useAfterMove x)
      | v => do
          let stCleared := { st with slots := setSlot st.slots x .vMoved }
          dropValue v stCleared
  | .endScope _, st => .ok st
  | .pushRealloc x arg, st => do
      -- core/02 §2.1：预订态求值实参 arg，激活 MutBorrowed 后扩容重分配缓冲（释放旧块！）
      let (argVal, st1) ← evalExpr arg st
      match argVal with
      | .vInt delta =>
          match st1.slots x with
          | .vUnique oldId =>
              match st1.heap oldId with
              | .liveUnique oldPayload =>
                  let h1 := setHeap st1.heap oldId .freed
                  let newId := st1.nextId
                  let h2 := setHeap h1 newId (.liveUnique (oldPayload + delta))
                  .ok { heap := h2, nextId := newId + 1, slots := setSlot st1.slots x (.vUnique newId) }
              | .freed => .error (.doubleFree oldId)
              | _      => .error (.useAfterFree oldId)
          | .vMoved => .error (.useAfterMove x)
          | _       => .error .typeConfusion
      | _ => .error .typeConfusion
  | .ifPos condVar thenBr elseBr, st =>
      match st.slots condVar with
      | .vInt n =>
          if n > 0 then execStmt thenBr st else execStmt elseBr st
      | .vMoved => .error (.useAfterMove condVar)
      | _       => .error .typeConfusion

end JennyCore
