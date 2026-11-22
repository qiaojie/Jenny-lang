# M2 开发日志：视图、借用绑定与两层视图流摘要（C3 + K-1）

依据：[M2 计划](../plan/archive/m2_view_borrow_plan.md)。前置：[规范语料补齐](../plan/archive/spec_corpus_plan.md)（已完成）。

## 开工与裁定落盘（2026-10-28）

- **裁定**：用户裁定 §7 全部四项，均采纳建议：
  - **Q1**：C3 后端拆出 **M2b**。M2 只做静态检查（C3.0–C3.6）；`backend/` C99、`bounds_prover`、seed_10 端到端与 35 号 A2-P3 / A8-P2 归 C3b。同批对齐[编译器重构计划](../plan/archive/compiler_rearchitecture_plan.md) §4（C3 行拆分）、§8（K-3 / K-5 依赖与承接表述改指 C3b）；35 号 §5.1 增 M2b 行。
  - **Q2**：内建 API 缺口按建议落地（合并语料 F1 / F2）：surface/03 §4 补 `push_str(mut self, s: str) -> void`；35 号 A4-P1 改 `s.slice(0, n)?`；`len` 定为**方法** `len(self) -> i64`，surface/03 §2 / §4 对 `[]T` 与 `str` 定义；35 号 A6-N2 改 `keep` 返回 `f`（F1）；A4-N4 期望 `D-4` → `W0202`（已登记）。
  - **Q3**：`print` 按“未解析的被调”处理，不新增 API。
  - **Q4**：接受“未知类型不报”口径；每切片统计跳过点位数写入准出报告。
- **`len` 定形理由**：`String` / `Vec` / `SlotBuf` 既有 API 均为方法 `len(self)`，统一为方法拼写最少特例；字段形会把视图布局外泄为可写字段语义。统一改写：core/02（`payload.len`）、core/03（`v[v.len - 1]`）、core/04 §5.3（`buf.len` ×3）、next/00（`xs.len`、`self.len`）、next/02（`v.len` 已是 `v.len()`；`String.from` → `String.from_str`）、surface/01（`xs.len`）、35 号 9 处、`E0711-P1` 语料。
- **附带清理**（同批）：35 号正文残留的“待登记”标记随 B0–B7 落地核销——`D-4` → `W0202`、`D-8` → `REFCOUNT_OVERFLOW`（A16-N1 围栏标记同步）、D-7 / D-9 两处“待登记”改“待 M6”；A6 行期望 `D-1` → `E0226`。
- **语料裁定登记**：`spec_corpus_plan` §8 F1 / F2 与覆盖报告 §4 标记“已裁定落地”。

## C3.0 前置收口

- 范围：按 Q2 裁定修 surface/03 API 缺口与 35 号语料（见上）。
- 验证：`k0_axiom_examples.ts` 71 条（run 11/11、gap 24、parse 36）；`spec_corpus.ts --strict` 214 条 96/96 码；`grammar-sync` 后 `regress.ts` 16 / 16。
- 摩擦点：next/00 被改后 `grammar-check` 因真值源 sha 漂移失败，`grammar-sync` 重新生成即恢复（E1 / E4 / E5 同批修复）。

## C3.1 类型底座

- **范围**：表达式类型推导、`IsView` / `storageClass` / `needsDrop` 谓词、内建签名表、Core AST 扩展（闭包、`str` / `[]T` 定形、捕获表、借用绑定标记）。不做新诊断；未知类型跳过并计数（Q4）。
- **模块**：
  - `src/sema/types.ts`（新）：`storageClass` / `isView` / `needsDrop` / `elemType` / `fieldType`（含泛型实参代换）/ `selType`（借用绑定选择路径下钻）/ `inferType` / `placeCanEscape` / `typeEq` / `fnInferEnv`。`isView` 覆盖 str、`[]T`、`fn(A)->B`、结构体与枚举的视图字段传染、泛型代换；裸类型形参按“可能含视图”取真（core/03 §3.3a）。未知 → 返回 null，不计视图（Q4）。
  - `src/sema/builtins.ts`（新）：`BUILTIN_METHODS` / `BUILTIN_FUNCS` 签名表，每条带模态参数、返回类型、`retView`（`selfIn` / `selfPlace`，供 C3.2 取视图源）与规范出处。覆盖 surface/03 §2 Vec / []T、§3 SlotBuf、§4 String / str / literal、core/01 §3.1 标量 `.to_string()` / `.hash()`；`print` 不在表内（Q3）。`enumerate` 迭代器类型本片不建模（返回 unknown，双绑定下钻不受影响）。
  - `src/hir/core_ast.ts`：`CoreType` 增 `closure`（参数类型 / 模态 / 返回）；`CoreExpr` 增 `index` / `unwrap` / `closure`（携带捕获表 `CoreCapture[]`）与 `field.optional`（`x?.f`）、`opaque.path`（resolver 点分链保留，内建关联函数 `String.from_str` 定型靠它）；`literal` 带 `lit` 类别。`CoreStmt.bind` 增 `borrow`（`"borrow"` / `"consume"`）+ `host` + `sel` 标记借用绑定产生点（core/02 §4.3）；`loop` 增 `iter`（`for` 宿主表达式，迭代冻结锚点）。`StructInfo` / `EnumInfo` / `FnSig` / `CoreFn` 增 `typeParams`；`enums` 表改为 `EnumInfo`（变体名 + 负载类型 + record 字段名）。
  - `src/hir/desugar.ts`：两遍结构——第一遍收结构体 / 枚举变体 / 签名 / drop，第二遍脱糖函数体（变体构造头 `Packet.Data{...}` 按 `enumNames` 归宿主枚举名）。借用绑定产生点：`match` 臂、`if/guard` 的 `is` 测试（含 `&&` 链）、`for` 元素、`val` 解构全部脱糖为 `borrow` 标记 bind；`own` 模式 / `for own` 为 `consume`，并按 F3 在宿主被消费处置 `own` 语句（被匹配值整体 Moved）。`TypeFn` → `closure`；`TypeResult` 按 ok 侧取；`PropagateExpr` → `unwrap`；`IndexExpr` → `index`；`OptChainExpr` → `field.optional`；`impl` 体内 `Self` 解析为宿主名。
  - `src/verify/ownership_checker.ts`：存储归类 / 类型推导 / 路径助手删除，改调 `types.ts`（唯一实现）；方法解析经 `builtinSig`（用户签名优先、内建表兜底），`mut self` 实参检查对内建方法同样生效；`checkExpr` 新增 `index` / `unwrap` / `closure`（捕获先行求值：own 移交、mut 需可变位置、默认按读，函数体走岛）与 `field.optional`。借用绑定按 `borrow` 建非拥有绑定（不可 own、不可变、`return` 非平凡值报 E0211），`consume` 建拥有绑定（可变可移交）。`unknownSites` 计数推不出类型的绑定位置并经 `checkModuleReport` 上报。
  - `src/sema/check.ts`：新增 `checkModuleReport`（`diagnostics` + `unknownSites`）；`checkModule` 保持签名不变。
- **摩擦点与修复**：
  1. 内建表接入后 `Vec.push` 的 `mut self` 检查生效，`own` 形参 `v.push(own e)` 误报 E0106（A5-N1 / A5-N2）——`own` 形参与 consume 绑定改判 `mutable`（拥有值可出借 `mut` 并可重赋值）；
  2. `v[i].add(...)` 下标位置经 `Item.add` 用户签名误报 E0106（A3-P2）——`placeMutable` 沿 `field` / `index` / `unwrap` 下钻到绑定根；
  3. 上述两处修复后 E14 恢复零误报零命中（此前的“已命中”本身是级联误报）。
- **测试**：`tests/sema/type_tests.ts` 20 条（推导 / IsView / storageClass / selType / builtins 交叉核对 / 借用绑定标记 / mut self / unknownSites / 闭包捕获），经 `run_tests.ts` 末尾 import 并入 E9；E9 口径更新为“50 + 20 通过”（回测清单同步）。
- **验证**：`regress.ts` 16 / 16；E9 语义 50 + 20 通过；E14 K0 语料 gap 24 条（零误报零命中）；E13 seed_10 20/20。
- **未做**（按计划留给后续切片）：视图冻结与三禁忌诊断（C3.2 / C3.3）、`FlowImpl` / `FlowContract`（C3.4）、`Vec.enumerate` 迭代器定形、`dyn` 降型（deferred）。

## C3.2 视图来源与逃逸（E0203 / E0205 / E0207）

- **范围**：core/03 §2 来源令牌（`In` / `Place` / `Static` / `local` / `temp`）与五条封锁公理中的静态部分——返回视图 §3.3、`mut` 去向 §3.3a、语句级临时值 §3.4、堆 / 容器驻留 §3.1、栈闭包逃逸 §3.5。冻结与借用区间（`FrozenByView`、E0202）归 C3.3；K-1 产物序列化与契约差分归 C3.5。
- **实现**：全部落在 `src/verify/ownership_checker.ts`（视图层与 σ 状态共用同一 CFG / 作用域机制，C3.3 在其上叠加）：
  - **令牌**：字符串编码 `static` / `in:p` / `place:p` / `env` / `local:x@seq` / `temp`；`Binding` 增 `origin` / `isParam` / `mode` / `seq`，分支汇合按 may 并集。
  - **路径规则**：`collectOrigin` 以最后一条视图边为准——视图字段 / 切片下标取宿主 Origin；`hostViewOrigin` 区分形参根（`in:p`）与局部绑定（并入其 Origin）；`placeRoot` 给 selfPlace 内建与 `Place(p)` 映射：`local:x@seq`（seq 为声明序，LIFO 寿命比较）或 `temp`。
  - **去向两档**：`Legal(ret) = Static ∪ In(p) ∪ Place(p: 落点调用方)`；`mut` 去向只收 `Static / In / env`（写入点在 `absorbDest` 按 `isParam && mode==="mut"` 判定，混入即 E0203）；局部去向拒 `temp`（E0207）与更短命的 `local` 令牌（E0203）；`raise` 视图载荷 E0203；`new heap` 视图类型 E0203；`Vec<视图>` / `heap<视图>` 注解位 E0203（§1.3 / §3.1）。
  - **两层摘要（轻量版）**：直接调用具名函数时若目标已被分析，用其 `FlowImpl`（ret / mut 去向的形参令牌边集，随函数体检查顺带产出）；未分析（前向引用、递归）回退 `FlowContract`（签名推导：`In(p)→ret/视图 mut 去向`、`Place(p)→ret` 按落点）；`fn` 值被调用 `FlowContract` 加 `env` 边。`pick(x, make_temp().as_str())` 直接调用按 `FlowImpl(pick)={in:a}` 不传染临时值（A4-P2 语义已满足，语料转 run 留待 C3.5 产物化）。
  - **闭包**：`fn` 形参只覆盖本次调用；借用捕获（默认 / `mut`）记被借位置根，`own` / `copy` 捕获的视图值并入其 Origin；零捕获字面量在 `return` 构造点豁免（F5）；返回类型为闭包时报 E0205。闭包体检查为内岛，`curFn / curImpl / legalRet` 保存恢复（闭包体内 return 不外溢）。
- **摩擦点**：
  1. `named(ty)` 是提取而非构造——alloc 检查改用 `{kind:"name",name,args:[]}`；
  2. E11 诊断计数测试硬编码 25 → 28（新增三码）。
- **测试**：`tests/sema/view_tests.ts` 20 条（E9 口径改“50 + 20 + 20 通过”）；35 号 **A4-P1 / A4-N1 / A4-N2 / A6-P1 / A6-N1 / A6-N2 转 run 并全过**；附带 A4-N3 命中 E0207（留 gap，C3.5 转正）。
- **验证**：`regress.ts` 16 / 16；E13 seed_10 20/20 退出码 0、**零诊断命中**（视图规则对真实代码零误报）；E14 run 17/17、gap 18（已命中 1、误报 0）；E16 无新误报。
- **已知口径（日志登记）**：前向引用 / 递归调用按 `FlowContract` 保守并集（可能误拒，不拒漏报方向安全）；`pipe` 与闭包体内 return 的视图检查本片不做（Q4 口径同）；`heap fn` 捕获逃逸属 vNext（`heap fn` 类型 MVP 未定形）。

## C3.3 视图冻结与同根预约（E0202 / E0106 / E0201）

- **范围**：core/03 §3.2 冻结五条（`own` / `mut` / 重赋值 / 字段覆写 / 析构）、core/02 §4.1 宿主锁、§4.3 F8 窄化锁、§4.4 `for` 迭代冻结、§5 调用点同根借用冲突。`Live(v)` 词法区间 = 绑定作用域本身；出口时序天然满足（绑定先出域、源后析构）。
- **实现**：
  - **冻结是动态判定而非 σ 位**：`Binding` 增 `lockSrc`（宿主锁令牌集）；`frozenHit(b, path)` 扫描栈上全部绑定的 `origin ∪ lockSrc`，凡 `place:`/`local:` 令牌与写入位置同根（`local` 比声明序）且路径互为前缀即报 E0202。视图绑定天然经 `origin` 冻结其源——存活视图在栈上即冻结在。
  - **令牌携带路径**：`placeRoot` 升级为 `place:p[:f1.f2]` / `local:x@seq[:f1.f2]`（下标折回根级，元素级精度归 R3）；`tokInfo` 解析四元组；`tokRootForm` 供去向合法性按根判定（`absorbDest` 的 `local` 寿命比较与 `checkRetView` / `impl.ret` 同步改造）。
  - **借用绑定宿主锁**（`hostLockTokens`）：位置宿主记位置根；视图宿主并入其 Origin（`for x in v.as_slice()` 锁 v）；调用宿主再并 `mut self` 接收者根（`v.enumerate()` 锁 v）。`for` 元素（sel `elem`）与窄化绑定（sel `whole`）恒锁；模式载荷仅 `unique` 类锁（§4.1 表：平凡复制 / 共享 retain 不锁）；`consume` 绑定不加锁。
  - **挂钩点**：`checkAssign`（`frozenPlace`）、`ownPlace`（冻结禁 own → E0202）、`checkArg` mut 分支、`checkReceiver` mut、`checkPipe` 首参 mut → `checkFrozen`。
  - **窄化锁经脱糖合成**：`narrowHosts` 按 `!=`/`==` null + `&&`/`||`/`!` 极性规则分侧收集位置事实；`if` / `guard` / `while` 条件真侧（else 臂假侧）前置 `__narrow_N` 借用绑定（sel `whole`）——锁随绑定作用域生灭，续行 / 臂内天然生效。`&&` 假侧取交集、`||` 真侧取交集，均为欠近似（少锁不少报安全类诊断；登记为口径）。
  - **同根预约三档**（`CallReserve` 链式作用域）：`mut`（mut 实参的全借用，挡一切）、`read`（接收者 / 只读实参占位，挡 mut / own）、`reservedMut`（接收者 mut **预订**——两阶段语义：挡 mut / own / 存活借用读，放行瞬时读）。`borrowRoots`：位置实参一根；只读实参为视图调用时并入接收者根（`v.as_str()` 借 v）。冲突按序判定：own 撞任何档 → E0201；mut 撞任何档 → E0106；read 撞全借用或**本层** reservedMut → E0106（嵌套调用内的瞬时读不撞外层预订，`v[i].add(v.len())` 合法）。
- **摩擦点与修复**：
  1. A3-N6 漏报：`rootPath` 不下钻 `index`——`v[i]` 返 null，预订落空。修复：`rootPath` 下钻 `field` / `index` / `unwrap`，下标折回当前路径根（与 `placeMutable` 对齐）；
  2. A3-P2 误报：读接收者查冲突使 `v.len()` 瞬时读撞预订——引入 `reservedMut` 与 `mut` 分档后消除（预订挡存活借用，不挡瞬时读）；
  3. `copyPlace` 按根归类把 `v[i]` 误报为“复制 v”——改按 `inferType` 位置类型归类（元素 Session → E0211 语义正确）；`borrow Session` 注解脱糖为 `unknown`，按 Q4 口径跳过移动归类（E16 四条 M5 误报清零，`unknownSites` 计数）；
  4. E11 计数 28 → 29（E0202 入列）。
- **测试**：`tests/sema/freeze_tests.ts` 22 条（E9 口径“50 + 20 + 20 + 22”）；35 号 **A3-P2 / A3-N3–N7 / A5-P1 / A5-N1 / A5-N2 共 9 条转 run 并全过**（run 17 → 26）。
- **验证**：`regress.ts` 16 / 16；E14 run 26/26、gap 9（已命中 1 = A4-N3 待 C3.5，误报 0）；E13 seed_10 20/20；E16 误报 0；E15 审计 185 条（◐ 标记核销减 1）。
- **已知口径**：`&&` 假侧 / `||` 真侧窄化取交集（欠近似）；`??` 续行、`match` 臂内条件窄化未建模；`pipe` 尾参不做模态与预约（沿用既有缺口）；`for own` 宿主消费绑定不加锁（宿主已 Moved）；`x.f[i]` 下标位置折回 `x.f` 路径级。

## C3.5 剩余诊断码 + K-1 两层摘要产物化（E0212 / E0216 / E0219–E0221 / E0225 / E0226 / W0202）

- **范围**：闭包捕获边界（next/00 §6.1）、隐式存储解引用（core/02 §2.3）、drop 三则（core/02 §3.4）、copy 捕获（core/02 §4.6）、视图类型 drop 钩子（core/02 §3.4 第 9 条）；K-1 `FlowImpl` 产物序列化、契约自检与相邻构建差分（core/03 §3.6–§3.7、K1 §7 第 8 条）。
- **实现**（`ownership_checker.ts`）：
  - **E0212 闭包捕获边界**：`Checker.capture` 栈帧（`depth` / `allowed` / `reported`）；`rootPath` / `placeRoot` / `collectOrigin` 统一经 `captureGuard`——深度 > 0 时按名字层数查外层绑定，未列捕获即报 E0212（每闭包每名只报一次）；闭包体内层绑定遮蔽外层不报。
  - **E0216 隐式解引用**：`checkArg` 对 `ro` / `mut` 形参加 `implicitStorageDeref`——实参类型剥 `?` 后为 `heap T`、形参类型为非 `heap`（且不未知、非 `T` 形参代换目标）即报；heap→heap、heap 接收者调方法（自动解引用属调用协议）合法。
  - **drop 三则**：`checkFn` 检 `userDrop` 宿主 `isView` → E0226；drop 钩子体内 `ownPlace(self)` → E0219、整体覆写 `self` → E0219；`checkCallModes` 检出用户 `drop` 方法的直接调用 → E0220（`drop x` 语句走 AST `own{drop:true}`，不误伤）；`checkExpr` `own{drop:true}` 对 `TrivialCopy` / 视图 / `SharedValue` 报 E0221（`hasUnknown` 结构含 unknown 字段时按 Q4 免报，E0333-P1 级联消除）。
  - **E0225 copy 捕获**：闭包捕获表 `copy` 项要求 `TrivialCopy | SharedValue`；视图与 Unique（`Vec` 等）均报 E0225。
  - **契约注明（K1 §5.4）**：`viewOrigin` 改 `viewOriginTracked`（`{org, via}`），`callApply` 返回 `viaContract`；契约来源令牌入 `contractToks`，`absorbDest` / `checkBind` / `absorbAssign` / `checkRetView` 对含契约令牌的诊断追加“此处使用签名契约”。
  - **`FlowImpl` 产物**：`OwnershipReport.flowImpls` 暴露，`checkModuleReport` 透传。
  - **E0205 收紧**：`checkRetView` 对 `fn` 返回类型，非零捕获值（含 `fn` 形参）一律 E0205——`in:` 令牌承诺只覆盖本次调用，参数值本身不得当返回值（35 号 A6-N2 / E0205-N2）；零捕获字面量构造点豁免保留。
- **`src/verify/flow_summary.ts`（新）**：`contractEdges`（签名契约边集）、`implWithinContract`（实现 ⊆ 契约自检，发布校验）、`sigKey`（模式 + 类型形状规范化文本，作缓存依赖键）、`buildSummaries`（产物表 + 越界清单）、`serializeSummaries` / `parseSummaries`（JSON 产物往返）、`diffSummaries`（同函数边集扩大 → W0202；新增 / 收窄 / 不变不报）。
- **摩擦点与修复**：
  1. `f(...)` 闭包值被调 `inferType` 推不出返回类型 → `callSig` 补 `closure` 形参 fallback（A4-N3 漏报根因）；
  2. E0333-P1 级联误报：`Doc` 含 `BumpArena<'a>`（M5 未脱糖）字段判 `NeedsDrop` → `drop d` 误报 E0221；修 `types.ts` 增 `hasUnknown` 结构扫描，E0221 按其门控（Q4 口径）；
  3. E0205-N2 漏报：`return f`（fn 形参）原走 `in:` 令牌合法路径 → 按 §1.1(b) 收紧见上；
  4. B1 旧用例 `fn() { take(own p) }` 隐式捕获撞上 E0212 → 改 `fn[p]` 显式借用捕获保岛语义；
  5. `both(mut v, mut v)` 同调用双 mut 同根、match payload `fill(mut payload)`、`b.merge(own b)` own 撞 reservedMut 均由 C3.3 预约机制自然命中（E0106 / E0201）；
  6. E11 计数 29 → 37（新增 7 码 + W0202 入列）。
- **测试**：`tests/sema/flow_summary_tests.ts` 25 条（产物序列化 / 依赖键 / implWithinContract / A4-P3→A4-N4 差分 W0202 / 契约注明 / 新码正反例）；E9 口径“50 + 20 + 20 + 22 + 25”。
- **语料**：spec_corpus M2 里程碑 40 条 `gap→run`（41 条中除构建级 `W0202-N1`，由 flow_summary_tests T3 / m2_gate 承接）；35 号 A4-P2 / A4-N3 / A6-N3 转 run，A4-P3 / A4-N4 保 gap 但注明构建级承接；E14 run 29/29、gap 6。
- **验证**：`regress.ts` 17 / 17（新增 E17 = m2_gate）；E16 run 89/89、误报 0；E13 seed_10 20/20、`unknownSites` 合计 17。

## C3.6 M2 准出

- **门禁**：`tests/sema/m2_gate.ts`（照 `m1_gate.ts`）——14 个 M2 准出码各一条反例命中 + 近邻正例不误报（与 spec_corpus M2 用例同构）；W0202 构建级差分正反（扩大命中、收窄 / 不变 / 新增不报）；契约注明断言；A4-P2 直接调用零诊断；`unknownSites` 计数器在数。5/5 通过，回测清单 E17。
- **准出核对**：规范语料 M2 里程碑 41 条 → 40 条 run 全过 + 1 条构建级承接；35 号 M2/C3、M2/K-1 条目全部落地（run 29/29 + A4-P3/N4 构建级）；core/02 §5、core/03 §4 规范例覆盖见测试文件；seed_10 零新诊断、`unknownSites` 17（准出报告公开）。
- **报告**：`docs/tests/2026-10-28_m2_exit_report.md`。

## C3.7 复验修复（2026-10-28）

依据：[独立复验报告](../tests/2026-10-28_m2_independent_review.md)；用户：“好的，直接修”。

- **M2-1 根因**：`desugar` 按语法位置把载荷绑定标为候选 `borrow`（core_ast 注释：“载荷是否真借用由类型判定”），检查器 `checkBind` 的宿主锁已按 `storageClass` 分流，但 `owned` 只看 `consume`，于是 `TrivialCopy` / `SharedValue` / 未知载荷都成了不可 `own` 的借用。改为 `owned = consume || storage !== "unique"`。`mutable` 不变：独立值绑定仍是 `val` 形态，`f(mut x)` 照旧要求可变。
- **m-1 根因**：`seq()` 对单元素直接返回元素本身，`new gc DomNode { … }`（无选项）脱糖后只剩记录构造，类型被推成 `DomNode` 值，`push` 的 `mut self` 于是要求 `var`。非 `heap` 类型头改为显式 `seq` 节点，类型按 Q4 为未知。`new heap` 非记录操作数（`new heap own p`）仍走折叠，结果类型取操作数类型，不在本次范围，留给 M3 `E0306` 一并处理。
- **M2-2**：next/02 两处 `if slot.take() is some(p)` 改为 `some(own p)`。这是规范示例修复（AGENTS.md §4 第 9 条），规则本身不变；与编译器修复同一切片提交。
- **测试**：T21–T23；规范语料 `E0211-P2` / `P3`。
- **基线变化**：E9 137 → 140；E15 185 → 182（D3 7 → 4，剩余新增 1 条为 m-2）；E16 214 → 216 条，run 89 → 91。回测清单 §1 同步，并补记了 M2 期间 E15 由 181 增至 185 未说明的原因（复验 P1）。
