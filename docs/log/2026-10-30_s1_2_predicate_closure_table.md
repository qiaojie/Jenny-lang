# 开发日志 2026-10-30 —— S1.2 谓词封闭表（K-2）

> 对应计划：`docs/plan/next_full_implementation_plan.md` §4.2 S1.2 行。
> 验收物：`compiler/src/verify/predicates.ts` + `compiler/tests/predicates/run_tests.ts`（E25，14 组）。

## 1. 交付

- **`compiler/src/verify/predicates.ts`**：K-2 谓词封闭表独立模块（约 550 行）。作用于 surface `TypeExpr` + 声明索引（`PredIndex`），不依赖 `verify/` 其它结论，供 `decl_check` 与后续阶段调用。
- **三态答案 `PredAnswer = yes | no | deferred`**：
  - `yes`：类型层为真（含 §4.3 D/V 策略的类型层保守答案——保守方向即规范答案，构造点收窄属调用方语境）；
  - `no`：类型层为假（含 R/P/E 策略——构造点拒绝或须构造点证明的类型层结论）；
  - `deferred`：裸类型形参按 K1 第 4 条归实例化；未解析名与自递归命中按未知处理（Q4 口径，不出结论）。
- **八个谓词**：`isView` / `treeOnly` / `domainBound` / `arenaStorable` / `mayContainStrongGc` / `needsDrop` / `send` / `sync`。
- **适配器**：`baseIndex(DeclIndexLike)`（`hasUserDrop` 与 desugar 同口径——`impl T { fn drop(own self) }`，非 `own self` 不算钩子）；`withTypeParams(ix, params)` 叠加泛型作用域（`TypeParam.bounds: TypeName[]` → 约束名集合）。
- **E25 套件**（`compiler/tools/regress.ts` 新增条目）：14 组全部通过；回测清单 §1 建基线、§2 反查表补 7 处规范落点。

## 2. 关键实现决策

### 2.1 两族归纳方向

谓词按归纳方向分两族：

- **OR 族**（`orAny`：含……即为真）——`IsView`、`TreeOnly`、`DomainBound`、`MayContainStrongGc`、`NeedsDrop`；
- **AND 族**（`andAll`：全体成员满足）——`ArenaStorable`、`Send`、`Sync`。

具名声明折叠统一走 `foldNamed`：`namedParts` 代换出成员/载荷类型后逐成员求值再合并。

### 2.2 自递归哨兵（本片中修复的一个真 bug）

`seen` 集最初贯穿整条求值路径且只增不减——`send(shared(rwlock) Vec3)` 的 Send 分支把 `Vec3` 记入 `seen` 后不释放，兄弟 Sync 分支再查同名即误命中 CYCLIC → `deferred`（期望 `yes`）。修：`seen` 只记**当前祖先链**，成员求值完毕后 `delete` 释放，供兄弟位置复用；命中 CYCLIC 与未知名同归 `deferred`（Q4）。

附带澄清一处测试期望：`isView(Node)`（`struct Node { next: heap Node }`）应为 `no` 而非 `deferred`——`heap` 引用不透视视图，递归在 `TypeRef` 分支即终止，不触及 CYCLIC。CYCLIC 只在谓词可穿透载体的路径上命中（如 `send(heap Node)` → `send(Node)`）。

### 2.3 类型层答案与构造点策略的边界

§4.3 六策略在类型层的答案映射：

| 策略 | 类型层答案 | 实现落点 |
| :--- | :--- | :--- |
| F（定值） | 直接给 yes/no | 各谓词具名/构造器分支 |
| R（构造点拒绝） | `no` | `isErased` → 视图/TreeOnly 拒答 |
| D（保守真+描述符） | `yes` | `heap dyn/fn` 的 `MayContainStrongGc`/`DomainBound` |
| P（构造点证明） | `no` | `heap dyn/fn` 与冷 `Fiber` 的 `Send` |
| V（值属性保守真） | `yes` | 冷 `Fiber` 的 `IsView`（core/03 §1.1 两分） |
| E（禁用形态） | `no` | `gc(weak) dyn` / `arena dyn` / `arena fn` 不出 yes |

**构造点收窄（D/V 的豁免、P 的放行、域局部事实并入）不在本模块**——本模块只给类型层结论，构造点语境由调用方（投递入口、擦除入口、`?`/`return` 检查）另行提供。这正对应 §4.3 注记「R/P/E 不是类型层正答案」。

### 2.4 内建名义型的封闭族答案

- `IsView` 是**封闭族**（§1.1：`str`/`[]T`/`fn` + 结构传染）——锁守卫、域属主、锁、通道端点、域槽、同步原语这些不透明内建名义型**不在族内 → `no`**（不递归实参）。锁守卫的逃逸约束另有 `E0709` 承担，不归 IsView；端点/槽是拥有句柄，载荷经缓冲流动、非成员传染。
- 具名错误（`ErrorDecl`）与内建错误枚举 `Send`/`Sync` 恒真（§5.1 第 11 行 + §1.5）；`AnyError` 同。
- `shared(m)` 模态：`atomic` → Send/Sync 恒真（`U` 限原子标量，第 7″ 行）；`mutex` → `Send(U)`；`readonly`/`rwlock`/裸 `shared` → `Send(U)∧Sync(U)`。

### 2.5 形参抽象判定（K1）

`paramAnswer` 按约束名集合合取。要点：

- 裸形参：良构谓词 `deferred`（K1 第 4 条归实例化），`NeedsDrop` 取 `yes`（默认 `UniqueMove∧NeedsDrop`），`Send`/`Sync` 取 `no`（§5.1 第 12 行约束放行制）；
- `TrivialCopy`：`NeedsDrop`/`TreeOnly`/`MayContainStrongGc` → `no`，`IsView` 仍 `deferred`（`str` 满足 TrivialCopy）；
- `SharedValue`：`NeedsDrop` → `yes`（retain/release 即析构义务），`IsView`/`ArenaStorable` → `no`；
- `Send`/`Sync`：`IsView`/`TreeOnly`/`DomainBound` → `no`；`MayContainStrongGc` → `no`（Send/Sync 类型在封闭表下不含可达强 gc——`Atomic`/`WaitGroup` 无用户载荷、`shared` 载荷受 Send 条件约束、通道端点透传实参）。

### 2.6 `T ! E` 结果分解

`resultParts` 把 `TypeResult` 拆为 `[ok, 各错误目标]`：裸 `!` 与 `! AnyError` 合成 `AnyError` 名；合取方向随谓词族（`Send(T ! E)` ⇔ Send(ok) ∧ Send(各错误)）。

## 3. 摩擦点与修法

- `T ! E` 只在 TypeArg 位合法（S1-5 裁定）——测试 `parseType` 对含 `!` 的源码包 `Box<…>` 取实参节点；`Fiber<i64 ! E1>` 同类。
- 夹具改走真实适配器 `baseIndex`（含 `impl WithDrop { fn drop(own self) }` + `impl Node { fn release(self) }` 反例——`release` 非 `own self` 不是钩子，`needsDrop(Node)` 仍按字段 `heap Node` 归纳得 `yes`）。
- 元组变体载荷须写位置形 `Timeout(i64)`（具名 `Timeout(ms: i64)` 是 record 语法 `Timeout { ms: i64 }`）。

## 4. 测试与回归

- **E25** `node tests/predicates/run_tests.ts`：14 组全绿——§4.3 五载体 × 八谓词逐格、§5.1 判定表逐行、六谓词基例与归纳、E0304 禁用形态、泛型形参抽象、实例化代换/自定义 drop/自递归 DEF、未知名 Q4。
- `tsc --noEmit`：0 错误。
- **回测清单**：§1 新增 E25 行；§2 反查表 `core/03 §1.1`/`core/04 §5.1`/`next/01 §4.1+§4.3`/`next/02 §2+§5`/`next/03 §2.2+§3+§6+§7`/`next/04 §4.4-§4.5+§6.2`/`next/05 §5-§7` 七处补 E25。

## 5. 验收修复（2026-10-30，[S1.2 验收报告](../tests/2026-10-30_s1_2_acceptance.md)）

- **M1（Major）**：`NeedsDrop(gc(weak) T)` 误为真。`gc(weak) T` 是 `TrivialCopy`（8B `{entry_idx, gen}`、拷贝/销毁 0 指令、0 RC，next/03 §5.1；`NeedsDrop` 不含 TrivialCopy）。修：`needsDrop` 的 `gc` 分支按 `weak` 参数分流；测试把 `gc(weak)` 移入 no 组，补 `WeakRef { p: gc(weak) Vec3 }` 字段归纳与 `gc(weak)?` 可空用例；`gc?`（强 gc 可空）保留 yes——可空强引用仍要 RC 释放。
- **m1（Minor）**：`fuzz.ts` 误拒率分母「内存规则拒绝 − 未验证」仍含被单列的 illtyped 单元（`ill` 非空时 `unverified=false` 进分母）。修：新增 `memRejectedIlltyped` 计数从分母出列（285→281，误拒率 66.0%→66.9%）；按码统计由三元组扩为四元组补 illtyped 列（`E0211 3、E0203 1`）。

## 6. 边界与遗留

- 依赖谓词的诊断码（`E0213`/`E0327`/`E0335` 等）**不在本片翻转**，随宿主卷在阶段 2/3 落地（计划 S1.2 验收列）。
- 域局部推导事实（`AllocGC`/`AllocHandle`/`AccessDomainLocal`）是函数推导集机制（core/04 §5.1 + M-K5-06 并入），归 S1.4 effect_inferencer；本模块只保证 `DomainBound`/`Send` 等类型层谓词供其查询。
- 品牌参数 `'a`（`TypeBrand`）不参与结构归纳——`lastArgs` 过滤；擦除即展宽为不带品牌（§4.3 品牌行 F）由擦除入口保证。
- `Node { fn release(self) }` 类非钩子方法不改变谓词——`hasUserDrop` 只认 `drop(own self)`。
