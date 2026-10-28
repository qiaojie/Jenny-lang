# M2 开发日志：视图、借用绑定与两层视图流摘要（C3 + K-1）

依据：[M2 计划](../plan/m2_view_borrow_plan.md)。前置：[规范语料补齐](../plan/spec_corpus_plan.md)（已完成）。

## 开工与裁定落盘（2026-10-28）

- **裁定**：用户裁定 §7 全部四项，均采纳建议：
  - **Q1**：C3 后端拆出 **M2b**。M2 只做静态检查（C3.0–C3.6）；`backend/` C99、`bounds_prover`、seed_10 端到端与 35 号 A2-P3 / A8-P2 归 C3b。同批对齐[编译器重构计划](../plan/compiler_rearchitecture_plan.md) §4（C3 行拆分）、§8（K-3 / K-5 依赖与承接表述改指 C3b）；35 号 §5.1 增 M2b 行。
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
