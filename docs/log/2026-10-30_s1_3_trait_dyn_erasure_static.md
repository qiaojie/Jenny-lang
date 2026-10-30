# S1.3 静态侧落地日志 —— Trait、`dyn`/`heap dyn`/`heap fn` 门禁放开与擦除入口

> 2026-10-30。对应计划 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) S1.3 行静态列；jrt 侧（类型字典、胖指针分发、`try_as`、heap fn 求值、m-2）与 §8.5 挂账项见文末。

## 1. 门禁放开（`E0109` 撤销，保留 gc 系）

| 位置 | 变更 |
| :--- | :--- |
| `src/syntax/types/index.ts` | 删 `TypeDyn`/`heap fn` 两条规则；`TypeRef` 规则改 `ctor !== "heap"` 一把抓——`gc dyn`/`gc fn`（托管擦除载体，next/03）随 gc 系继续拦截，`heap dyn`/`heap fn` 放行 |
| `src/syntax/closures/index.ts` | `CaptureItem` 规则删除：`own` 捕获随 `new heap fn[...]` 放开 |
| `src/syntax/new_expr/index.ts` | `NewExpr` ClosureExpr 规则删除：`new heap fn[...]` 放行；`NewHead`/`NewOption`/`NewHeadRecovery` 门禁保留 |

语法层零改动（产生式本为 mvp 层子形态门禁）。`gc dyn`/`gc fn` 仍报 E0109（C1 门禁测试两例新反例覆盖）。

## 2. `decl_check` trait 结构校验（`checkTraitImpl`）

- **索引**：`DeclIndex` 增 `traits`；`impl Trait for T` 的方法登记键由 trait 名改为**具体类型名**（与 desugar `implOwner` 同口径——顺带修复 `c.draw()` 对 impl-for 方法的解析盲区）。
- **覆盖（`E0511`）**：trait 每个抽象方法须由 impl 块内同名兼容签名方法或 `Type` 自身 `impl` 方法覆盖（空块盖章）；`delegate Trait to self.x`（块内或目标结构体内）视为整协议合成，覆盖豁免。`impl` 目标解析到非 trait 声明报"目标不是 trait"；**未知名按 Q4 不连坐**（B4 同口径，spec 示例里未声明的 `StorageEngine` 不再误报）。
- **签名兼容 `sigCompat`**：形参个数/三态/类型、`self` 三态、返回、typeParams 数逐一比对，`Self` 归一到实现类型名。
- **里氏（`E0507`/`E0508`）**：impl 未声明 requires/ensures = **继承** trait（不违例，trait ensures 自动织入返回路径，§1.4）；声明了才做蕴含比较。无证明器 → `keyOf` 规范化文本相等 + `relBound` 轻量关系域（`x >= 0`/`x <= K`/`x == K` 归一 `{lhs,dir,val}`，支持 `result >= 1 ⊃ result >= 0` 协变、`n >= -5 ⊂ n >= 0` 前置弱化）。
- **已知边界**：E0506 效果子集律依赖 S1.4 `effect_inferencer`（语料保 `gap`）；包级孤儿规则依赖 M4 模块图；`T.Item` 因 impl 文法无 `type` 绑定位不可实现（§8.5 S1-10 待裁定）。

## 3. 擦除入口（§4.3 封闭表应用）

- **`checkErasure`**（decl_check 嵌套）：`want` 为 `heap dyn`/`heap fn`（`TypeRef{heap, TypeDyn|TypeFn}`）且实参 `typeOf` 确定为视图（`predicates.isViewType`，`baseIndex(idx)`）→ `E0203`。挂点：调用实参、`return`、绑定标注三处。Q4：实参类型推不出不连坐。
- **`new heap fn` 捕获**：借用（默认）/`mut` 捕获 → `E0205`（`own`/`copy`/零捕获合法）。
- **`sigOf`**：`dyn`/`heap dyn` 接收者方法调用解析到 trait 成员签名（self 已剔除）；顺带修复 impl 方法签名未过滤 `self` 的实参位对齐错位（此前 args[i] 错位一格）。
- **`desugar` CoreType 落点**：`TypeDyn` → `name("dyn",[trait])`（trivial/视图位）；`heap dyn` → `star{name("dyn",…)}`（unique）；`heap fn` → `star{closure}`（unique）。
- **`ownership_checker`**：`E0216` 对 `heap T` → `dyn`/`heap dyn` 形参豁免（借用/装箱擦除非解引用，§2.1）；`star{closure}` 豁免"heap 视图禁构造"（`heap fn` 是合法擦除载体非借用视图）。

## 4. 语料与基线

- 新增：E0511-N1/N2/N3/P1、E0203-N5/P4、E0205-N3/P2（8 条）；E0507/E0508 各 N1/P1 `gap→run`；E0302-N1/P1 期望剔除门禁码 E0109。
- 套件基线：E16 239 条 run 152/152、覆盖 99/99；E23 322 单元缺陷 0/0；E24 种子 1·1000 缺陷 0/0、误拒率 67.6%；E15 200 条（D1 +13 为 plan 文档搬迁失效链接，基线漂移非本片引入；delegate 豁免落地后 next/01 L98 的 E0511 条目消解，D3=9）。
- C1 门禁测试：`own`/`dyn`/`heap fn`/`new heap fn` 反例移出，增 `gc dyn`/`gc fn` 反例；正例集扩 S1.3 合法构造。

## 5. 待办（下一切片 jrt 侧 + §8.5 挂账）

`gen.ts`/`jrt`：实例化类型字典（`type_id`+谓词）、`dyn`/`heap dyn` 胖指针动态分发、`.try_as<T>()`、`heap fn` 盒装闭包求值与 m-2 误报；`heap T`→`heap dyn` 的 impl 关系校验（S1-13 待裁定）。

---

# 第二轮：静态侧验收修复（2026-10-30，按验收报告 B1/B2/M1/M2/m1 + §8.5 拍板）

首轮独立验收不通过（[验收报告](../tests/2026-10-30_s1_3_static_acceptance.md)），裁定与修复同批落地：

## 1. B1 里氏契约改"可证明违例才报"

`E0507`/`E0508` 原实现把"证明不了蕴含"当违例——`requires true` 误判加严、`k >= 1` ≡ `k > 0`（整数域）误拒、`A && A` 不认为蕴含 `A`。按裁定改判定口径：

- `relBound`：整数域 `x > K ≡ x >= K+1`、`x < K ≡ x <= K-1` 折算归一；浮点严格序保留 `gt`/`lt`；`x >= K` / `K <= x` 双向归一 `{lhs, dir, val}`。
- `conjuncts`：顶层 `&&` 合取拆分；`clauseImplies(a, b)` 要求 b 的每个合取子句均被 a 覆盖；`isTrueLit`——`requires true` 恒不严于。
- E0507：impl 前置子句**不被** trait 前置集蕴含且非 `true` → 可证明加严才报（`k > 5` vs `k > 0` 仍拦）。
- E0508：trait 后置子句既不被 impl 蕴含、又有同 lhs 关系域界可证不蕴含（`provablyNotImplies`）→ 才报；证明不了不报错（`result != 0` vs `result >= 0` 放行，运行期兜底）。
- 回填 next/01 §1.4 第 3 条"判定口径"。语料：E0507-P2/P3/P4、E0508-P2/P3。

## 2. B2 + S1-13 裁定：`E0512_DYN_ERASURE_WITHOUT_IMPL`

- `DeclIndex.impls: Map<trait, Set<type>>` 登记 `impl Trait for Type` 关系。
- `checkErasure` 扩展：`want` 为 `dyn P`/`heap dyn P`、实参解析为具体类型 `T` 或 `heap T`（`typeOf` 新增 `NewExpr → TypeRef(heap, ·)`）→ 查 `impls[P] ∋ T`，缺失报 `E0512`；栈 dyn 与 heap dyn 同查，实参/绑定标注/return 三位同查。视图值进 `heap dyn`/`heap fn` 仍 `E0203`（优先）。dyn→dyn 传递与未决类型按 Q4 不连坐。
- next/01 §2.1 补"擦除的 impl 前置"条文。语料：E0512-N1/N2/P1。

## 3. M1（m-2）：`own`/`copy` 捕获在体内误报 E0201

根因：`island` 克隆全栈，`own` 捕获名在体内解析到外层已 Moved 绑定。修复：闭包岛在栈顶压"环境盒绑定"——`own`/`copy` 捕获名在体内重新绑定为闭包自有 `Alive` 值（mutable、继承类型/存储类/Origin）；`mut`/默认借用捕获仍解析外层位置。外侧在捕获后再用仍 `E0201`（移交语义未破坏）。语料：E0201-P2。

## 4. M2：E0507/E0508/E0511 回 `vnext`

规划 §3.3：卷升格时才把该卷码转现行。三码状态改 `vnext`（描述注明"S1.3 已实现，随卷升格转现行"）；`E0512` 同登记 `vnext`。next/08 登记后 `diag-sync`。

## 5. S1-10 裁定：关联类型绑定位 `type Name = TypeExpr`

- 附录 A：`ImplDecl` 成员增 `AssocTypeBinding`；`grammar-sync`；解析器 `p.at("type")` 分支；AST `AssocTypeBinding{name, bound}`；`ImplMember` 并项；`ast_printer` 补打印；parser 覆盖表补正例。
- `checkTraitImpl`：trait 的每个 `AssocTypeDecl` 须在 impl 有绑定（缺失 → `E0511`；`delegate` 合成协议整体豁免）；`sigKey` 把 `Self.X`/`Owner.X` 投影经绑定解析到具体类型——impl 写 `Self.Frame` 或直接写绑定类型均可对齐。
- next/01 §5 示例修正：`impl Codec for JsonCodec` 补 `type Frame = JsonFrame`（空块盖章不盖关联类型）。语料：E0511-N4/P2。

## 6. m1：139 处归档链接修复

`df2317a` 计划归档搬迁未改引用方。脚本按 basename 解析重写：`docs/plan/archive/` 优先、仓库唯一同名次之；**`docs/design/archive/` 与 `compiler/archive/` 只读证据区内的链接一律不改**（误改已还原）。净修 ~96 处（规范卷 13 处含 D1 失效项），剩余断链均为迁移无关历史项与只读区内部项。E15 D1 21 → 8（回旧基线）。

## 7. 基线

`regress.ts` 25/25 全绿前曾出现两处"接受∧illtyped"（E0512-P1 调用 `dyn` 方法——分发属 jrt 侧未落地）：P 例改为只验证静态判定不调用 `dyn` 方法后清零。E2 107 码；E5/E8 断言随 `AssocTypeBinding` 增 1 更新（134 产生式）；E11 断言 106→107、全名 57→58；E16 250 条 run 163/163、覆盖 100/100；E23 330 单元干净 92、缺陷 0/0、拒绝且 illtyped 3；E24 缺陷 0/0、误拒率 68.0%（187/275）。

---

# 第二轮验收修复（2026-10-30，`78a29a1` 之上）

## 8. B1′：E0507 前置侧"证明不了仍报"修复

第二轮验收发现 `E0507` 口径与回填的 next/01 §1.4 第 3 条不一致：实现把"impl 前置子句不被 trait 前置集蕴含"当违例，而 `ok(k)` 这类非关系域子句证明不了蕴含也证明不了加严。

**修法**（`decl_check.ts` `checkTraitImpl` 前置块）：与 `E0508` 的 `provablyNotImplies` 对称——impl 前置合取子句 `cj` 只在以下条件同时成立才报：

1. `relBound(cj)` 非空（落在关系域界 `lhs ≥/≤ c`）；
2. `cj` 不被 trait 前置集蕴含；
3. trait 对 `cj.lhs` 无更宽覆盖——同 lhs 上不存在满足 `boundImplies(bt, bcj)` 的 trait 界。trait 完全未约束该左值时 impl 加界 = 可构造反例（取违背 impl 界的值仍满足 trait 前置），亦报。

调用、析取 `||`、`!=`、跨变量关系等 `relBound` 为空的子句一律不报，由 `ensures` 织入与契约 fuzz 运行期兜底。

**探针复核**（trait `requires k > 0`）：

| impl requires | 期望 | 实测 |
| :--- | :-: | :-: |
| `k > 0 && ok(k)`（验收探针） | 放行 | ✅ 0 诊断 |
| `ok(k)`（验收探针） | 放行 | ✅ 0 诊断 |
| `k > 0 && k < 10` | `E0507` | ✅ 拦 |
| `k > 5` | `E0507` | ✅ 拦 |
| `k >= 1` ≡ `k > 0` | 放行 | ✅ |
| `k >= 0`（更弱） | 放行 | ✅ |
| `m > 0`（trait 未约束的左值） | `E0507` | ✅ 拦（trait 允许任意 m，impl 加下界 = 反例可构造） |

**语料**：`E0507-P5`（`k > 0 && ok(k)` 放行）、`E0507-P6`（仅 `ok(k)` 放行），E16 250 → 252、run 165/165。

## 9. 基线（B1′ 修复后）

`regress.ts` **25/25 全绿**；E16 252 条 run 165/165、覆盖 100/100；E23 336 单元（干净 94、未验证 35、缺陷 0/0、违例 19、拒绝且 illtyped 3、非内存 38）；E24 种子 1×1000：接受 306（干净 206、未验证 100）、拒绝 438、缺陷 0/0、疑似误拒率 64.9%（168/259）。

**m2 挂账**（第二轮 Minor，随 S1.3 jrt 侧）：参考执行不支持的 `dyn` 方法调用 / `heap fn` 调用当前归 `illtyped`（类型健全性缺陷格），应改抛 `Unrunnable` 归"接受但未验证"；jrt 侧落地后恢复 `E0512-P1` 的 `dyn` 调用形态。E23 未验证 27→35、fuzz 未验证升至 ~36% 的主要来源即此。

---

# S1.3 jrt 侧落地（2026-10-30，`0e39e8b` 之上）

## 10. 泛型实例化类型字典（next/01 §3.2）

- **`gen.ts` `emitFn`**：每个类型形参注入隐藏前导形参 `__td0..__td{n-1}`。
- **调用点**（`call`）：`T` 以裸类型名出现在第 i 个形参时由实参值推导 `rt.dictOf(args[i])`；其余位置（无实参可推导）给 `dictOf(undefined)`（name=null，谓词位全假）。
- **`jrt.dictOf`**：`{ k:"tdict", name, id: typeId(name), trivialCopy, needsDrop }`——`type_id` 为 FNV-1a 64 位名字指纹，谓词位按值的存储类推出（`trivialCopy = storage==="trivial"`、`needsDrop = unique||shared`）。`valueTypeName` 位置与堆壳透明穿透。

## 11. dyn / heap dyn 动态分发与下转型

- **栈 `dyn Trait`**：`val d: dyn Show = g` 绑定为 `g` 的非拥有位置引用（`rt.decl(…, rt.place(…), false)`）——借用胖指针 {宿主位置, 具体类型}，零堆分配。
- **`heap dyn Trait`**：`val d: heap dyn Fin = w` 处生成 `rt.take(rt.place(w))`——`heap T → heap dyn` 是**移交**不是复制（原 box 句柄直接被 dyn 绑定拥有，不复制壳，杜绝 DOUBLE_DROP）。
- **方法表**：`impl Trait for T` 的方法按**具体类型名**注册（`implOwner` 取 `forType`），trait 默认体在无 impl 覆写时注册为兜底——`d.show()` 按接收者值的具体类型分派，`own self` 解壳消费、`mut self` 经堆块原地写、只读 `self` 借用三种模式沿用既有 `rt.call` 三态。
- **下转型**：`d is W(w)` 在 `matchAt` 中对 `loc`/`box` 值先解引用比对具体类型名——命中时 `w` 绑定为 pointee 借用位（栈 dyn）或堆壳内位（heap dyn，`own` 消费时 `rt.unbox` 复用壳）。`d.try_as<T>()` 合成 `ok(借用位)`/`err(…)` 错误值通道，不抛异常。

## 12. heap fn 装箱闭包与 own 捕获

- **`new heap fn[…]`**：捕获求值进独立环境盒 `rt.envCell(name, v, owned)` 数组（own `rt.take` 移出、copy `rt.use` 复制、借用存位非拥有），`rt.boxFn(fn, env)` 挂进 `hfn` 堆块值。
- **闭包体**：捕获名经 `rt.loc($env[i])` 绑定为环境盒位置——own 名在体内是闭包自有活值（m-2 静态口径的运行镜像）。
- **析构**：`dropValue` 对 `hfn` 逐个 `dropCell` 环境盒（own/copy 拥有单元析构值、借用单元仅释位）；`callFn` 解 `Box→hfn` 后调用。
- **驱动器**：`run.ts sampleValue` 对 `heap fn` 形参造 `rt.boxFn` 装箱样本，此前走裸函数路径会被 `callFn` 判 TypeConfusion。

## 13. m-2 归类

`dyn`/`heap dyn`/`heap fn` 形参位驱动器构造不出实参 → `unrunnable`（接受但未验证），不归 `illtyped`。`E0512-P1` 恢复完整形态：`take(b: heap dyn Show)`、`val b: dyn Show = g; b.show()`。

## 14. 过程中修复

- **trait 默认方法**：`checkTraitImpl` 原把带默认体的 trait 方法当缺失拦 E0511。改 `cand === undefined && (delegated || mem.body !== null) → continue`——默认体兜底不强制覆盖；impl 有覆写仍走签名/契约校验。
- **M3**（第三轮验收遗留）：`trUninterp`——trait 前置含任一不可解释子句（非 `true` 且 `relBound` 空）时对该 impl 前置关系比较整体不报。语料 `E0507-P7`。
- **E0201-P2 用例修正**：原 `val s: String = str_new()`——extern 参考执行返回 `undefined`，`s` 为 uninit，`own s` 读即 READ_UNINIT（非健全性缺陷，是用例写法不可运行）。改 `own s: String` 形参由驱动采样。

## 15. 基线（jrt 侧落地后）

`regress.ts` **25/25 全绿**；E16 253 条 run 166/166；E20 31 通过（+6 组：栈/堆 dyn 分发、下转型/try_as、默认方法、环境盒、泛型字典）；E23 337 单元（干净 97、未验证 33、缺陷 0/0、unrunnable 26）；E24 缺陷 0/0、误拒率 66.9%（182/272）。A10-N1/A12-N1 宿主在 M5 存储域，保持 gap；spec_audit D3 稳定 8，无 heap fn 误报。

## 16. jrt 侧验收修复（B1 擦除边视图化 + M1 单求值）

第四轮验收 2 项发现全部修复：

### B1（Blocker）：栈 `dyn` 未按视图溯源——擦除边 Origin 补齐

**缺陷**：`val d: dyn Show = g` 后 `g = x`/`own g`/`drop g`/`use(mut g)` 均零诊断，参考执行 UAF/DOUBLE_DROP；`fn mk() -> dyn { val g; return g }`、`val d: dyn = Good{…}`/`own g`/`mkc()` 也零诊断。根因：`desugar` 已把栈 dyn 落 `name("dyn")`，但 `isView` 不认它，擦除边（`concrete → dyn`）不进 Origin，M2 冻结/逃逸机制完全不生效。

**修复**（`types.ts`/`desugar.ts`/`ownership_checker.ts`）：

- `isView` 认 `name("dyn")`/`name("mutdyn")`；`TypeDyn.mode === "mut"` 解糖为 `name("mutdyn")`（独占借用语义，mut 写在类型里）。
- `dynEraseOrigin`：非视图源表达式的 Origin = `placeRoot`（`local:x@seq`/`place:p`，`heap` 源亦溯源到堆句柄绑定）；`own` 移出与非位置源（字面量、拥有值调用返回）→ `temp`。
- `destViewOrigin` 包装：dyn 去向 + 非视图源走擦除边，其余走既有 `viewOriginTracked`。接进绑定、赋值 `d = h`、`return` 三位。
- `checkReturn`：视图返回（含 `T→dyn` 隐式擦除）跳过拥有值消费路径——`return p`（`String` 借用形参 → `dyn`）原被 E0211 误拦为"借用当拥有值返回"。
- `mut dyn`：`paramEffMode`（形参有效 mode）+ 绑定 `mutable |= mutdyn` + `placeCanEscape` 视 mutdyn 为调用方位；`val d: mut dyn = g` 要求 `placeMutable(g)`（E0106），`d.bump()` mut-self 分发放行，`use(mut g)`/`own g` 在 d 存活期 E0202。
- `callApply.mapTok("in")`：dyn 形参的 `in:` 令牌改走擦除边——`use_dyn(g)`（`g` 具体类型）产生 `local:g`/`place:g`/`temp`，impl 路径与 FlowContract 路径同享。
- `checkViewContainer` `star` 分支豁免 `peelNullable` 后的 `dyn`（`heap dyn`/`heap dyn?` 是拥有型擦除载体非栈视图，`star{closure}` 同理既有）。
- `implicitStorageDeref`：`heap T` → `mut dyn` 同 dyn 豁免。

**结果**：E0202-N4/N5/N6/N7（写/mut 出借/own/mut dyn）+ E0207-N4…N8（temp 字面量/`own` temp/调用 temp/局部返回/TrivialCopy 形参——`Good` 按值传参是被调方副本，不可作 dyn 源）全部拦截；P 例（双共享借用、mut dyn 自 var、`mut p → mut dyn` 返回、共享形参 → dyn 返回、heap dyn `own` 移交）全过。E23 原「接受∧未验证」的 dyn UAF 面转静态拒绝，缺陷仍 0/0。

**已知简化**：`mut dyn` 冻结只拦写/mut/own/drop（与既有视图冻结模型一致），冻结期对源的只读访问不拦——读不检查冻结位是 M2 冻结模型的既有边界，登记备查。

### M1（Major）：泛型字典注入使实参二次求值

`id(own b)` 生成 `id(rt.dictOf(rt.take(…)), rt.take(…))`——`rt.take` 在 `dictOf` 与调用位各执行一次，第二次报 READ_MOVED（堆壳 DOUBLE_DROP）。修复：字典推导命中的实参先吊 `this.tmp` 临时量，`dictOf` 与调用位共用临时名。E20 增用例：`id(own s)`/`id(own h)` 堆壳各一次 take 通过。

### 验收探针复核

| 形态 | 实测 |
| :--- | :-: |
| `val d: dyn = g; g = x / drop g / use(mut g) / own g` | E0202 ×4（drop 先于 E0221 TrivialCopy 拦截） |
| `fn mk() -> dyn { return local }`、`= own g`、`= Good{…}`、`= mkc()` | E0207 ×4 |
| `val d: mut dyn = val g`、`use(mut g)` while mut-dyn alive | E0106 / E0202 |
| `heap dyn = own g`、`mut p → mut dyn`、`p: String → dyn` 返回、`use_dyn(d)` | 放行（`Good` 为 TrivialCopy 按值副本 → E0207 正确拒绝） |
| `E0302-N1`（`heap dyn Show?`） | 多报的 E0203 消除，只留 E0302 |

### 基线（验收修复后）

`regress.ts` **25/25 全绿**；E16 266 条 run 179/179、覆盖 100/100；E20 32 通过；E23 350 单元（干净 100、未验证 34、缺陷 0/0、unrunnable 27）；E24 接受 298/拒绝 445、缺陷 0/0、误拒率 71.6%（197/275）。

## 17. jrt 侧第二轮验收修复（B3/B4/M3/M4/M5）

第五轮验收（jrt 侧第二轮）5 项发现全部修复，`regress.ts` 25/25 全绿：

### B3：构造式 / 变体载荷 / 容器元素位擦除未视图化 + 表示缺陷

**缺陷**：`Pair { d: g }`（字段位 `dyn` 声明）对 `g` 的借用不进 Origin——`g = x` 零诊断；运行侧字段位 dyn 存的是临时槽指针非源 Loc。根因：`collectOrigin` 只认绑定/实参/返回三个去向，构造字段、变体载荷、元组数组元素位没有擦除边。

**修复**：

- `ownership_checker`：新增 `collectOriginIn(e, destTy)` 递归把擦除边打进容器内层——`struct` 按 `model.structs` 字段序对位、`call(opaque)` 按 `model.enums` 变体载荷型对位、`seq` 按元组/数组元素型对位；`destViewOrigin` 改为统一入口（顶层 + 内层全走）。`checkErasure`（decl_check）同步补字段位与元组/数组元素位递归——`Pair { d: b }`（`Bad` 无 impl）→ E0512。
- `gen`：`variants` 表项补 `tupleTypes`/`recordTypes` 载荷类型元数据；`gv`/`gp` 接受 `want` 去向类型（`TypeDyn` 时走 `rt.dynOf` 保留源位置）；`elemWant` 推导元组/数组元素去向；`fieldValue`/`argOwned` 按声明字段型/载荷型发射。
- `jrt`：新增 `dynOf`（栈 dyn 归一到被借位置）、`storeDyn`（dyn 绑定赋值 = 重借胖指针非写透旧宿主）、`lwriteDyn`（路径位同语义）。`gen` 跟踪 `dynBinds`，根位 dyn 赋值走 `storeDyn`。

**验证**：`Pair{d:g}` 借用进 Origin（`g = x` → E0202 语料 N8）；`Pair{d:b}` → E0512（语料 N3）；`d = h` 重借后 `d.show()` 派到新宿主、`h` 可继续用；`mut dyn` `d.bump()` 写透到 `g`；枚举载荷借用与 `is` 下转型绑定全通。

### B4：`drop dyn` 未拦

`drop d`（栈 dyn）零诊断——`hasUnknown(mutdyn)` 因 trait 名不在 `model.types` 返真触发 Q4 豁免，`ownPlace` 对 TrivialCopy 又早退未记 Moved。修复：`isDynTy` 判定独立于 trait 解析态，`drop` 视图/平凡值统一 E0221（上轮已随 `isDynTy` 修复生效，本轮复核确认）。

### M3：trait impl `self` 定型误报

`impl Bump for C` 内 `self.v` 报 E0312——`check.ts` 把 impl 自型定成 `d.target`（trait 名）而非 `d.forType`（具体类型）。修正为 `forType`，探针零诊断 + 运行通过。

### M4：jrt dyn 形参返回假 UAF

`fn pick(x: dyn Show) -> dyn Show { return x }` 生成 `rt.retBinding($a_8)`——返回形参槽位置，槽随帧释放后 `d.show()` 报 `violation [UAF] 位置 <临时>`。修复：`retValue` 认 `TypeDyn` 返回型，走 `gv(e, TypeDyn)` → `rt.dynOf` 取回被借源 Loc 而非槽指针；同型实参位与 `use_dyn(g)` 隐式擦除共享此路径。探针端到端通过无违例。

### M5：`mut dyn` 独占借用期源读未拦

`val md: mut dyn = g` 后读 `g`/`g.v`、以 `g` 作只读实参与只读接收者均零诊断；共享借用期再取 `mut dyn` 也未拦。修复（`ownership_checker`）：`exclusiveHit`/`exclusivePlace`（溯源命中 mutdyn Origin 即独占冲突）接入 `checkExpr` ident/field 读、`copyPlace`、`checkReceiver` 只读接收者 → E0106；`mutdyn` 绑定初始化对源 `checkFrozen` → 已冻结源报 E0202。探针：存活期读源 E0106、再取 mut dyn E0202 + 读 E0106。

### 基线（第二轮修复后）

E16 **269 条**（+3：E0512-N3/P2 字段位 impl 正反、E0202-N8 字段位冻结源写）run 182/182；E23 **353 单元**缺陷 0/0（干净 101、拒绝且违例 25、拒绝且 illtyped 4、疑似误拒 28）；E24 接受 312/拒绝 452、缺陷 0/0、误拒率 **63.2%**（177/280，违例 105）——容器位 Origin 与 mut dyn 双向拦截把更多变异体正确归违例桶。
