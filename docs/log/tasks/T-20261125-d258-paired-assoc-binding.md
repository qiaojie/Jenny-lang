# T-20261125-d258-paired-assoc-binding：修复 D258——配对 `.jni` / `.jn` 的 `impl` 关联类型绑定不一致时报 `E0114`

- **Agent：** `agy-code`
- **批次：** `B-20261125-s2-wave1b`（第 2 单，依赖第 1 单 `T-20261125-assoc-proj-category`）
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [T-20261125-d258-paired-assoc-binding.md](../../handoff/T-20261125-d258-paired-assoc-binding.md)
- **分支和起点：** `orch/T-20261125-d258-paired-assoc-binding`，基准 `HEAD` = `68bf1e50`（对照基准 `origin/develop` = `d762e24b`，已含第 1 单与 `S2.3-2a`）
- **日期：** 2026-11-25

---

## 1. 基线复跑与实测现状（`HEAD = 68bf1e50`）

### 1.1 `C10`、跨模块变体与跨包变体基线复跑

| 复现场景 | 命令 | 起点实测（`68bf1e50`） | 隔离原型实测 |
| :--- | :--- | :--- | :--- |
| `C10`（同模块配对：`.jni` `Item=str` / `.jn` `Item=i64` + `via_gt(h)`） | `node docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs --only=C10` | `exit=1`，仅报 `E0345`（无 `E0114`；脚本因期望 `ANY_ERR` 记 `1/1`） | `exit=1`，报 `E0114,E0345`（`impl` 与 `fn get` 报 `E0114`，`via_gt` 保持失败关闭 `E0345`） |
| 报告 §4.3 跨模块变体（`dep.jni` `Item=str; fn get(self) -> Self.Item`，`dep.jn` `Item=i64; fn get(self) -> i64 { return 42 }`，`case.jn` 当 `str` 用） | `jenny check dep.jn` / `check dep.jni` / `check case.jn` / `run case.jn --fn f` | 三次 `check` 均 `exit=0`（0 诊断）；`run --fn f` `exit=1`，**`illtyped`：`jrt：未定义的方法 int.len`** | `check dep.jn` / `dep.jni` / `case.jn` 均 `exit=1` 报 **`E0114`**（在 `dep.jn` 的 `impl` 与 `fn get` 处） |
| 跨包变体（`app` 依赖本地路径包 `acme`，`acme/mod.jni` vs `acme/mod.jn` 同上） | `jenny check mod.jn` / `run mod.jn --fn f` | `check mod.jn` `exit=0`（0 诊断）；`run --fn f` `exit=1`，**`illtyped`：`jrt：未定义的方法 int.len`** | `check mod.jn` `exit=1` 报 **`E0114`**（落点 `deps/acme/mod.jn`） |

### 1.2 基线门禁与静态统计（`68bf1e50`）

- `cd compiler && npm run typecheck`：`exit=0`（0 错误）
- `cd compiler && node tools/state_guard.ts`：`exit=0`（自检 22/22；扫描 15 项模块级状态，登记 15 项：复位 12、豁免 3）
- `cd compiler && node tools/bound_entry_guard.ts`：`exit=0`（扫描 45 文件，0 处未登记绕过）
- `python3 docs/tests/patch_census.py compiler`：`S=51, F=21, T=6, R=302, W=106, K=38, G=9`

---

## 2. 台账扫描（坑 5）

- **检索目录：** `docs/ledger/`（`compiler.md`、`spec_gap_ledger.md`、`README.md`）
- **实际正则：** `grep -rnE 'E0114|蓝图|blueprint_signature|配对|关联类型|AssocTypeBinding' docs/ledger/`（另人工补核无上述关键字的同源配对条目 `D211`）
- **命中结果：** `compiler.md` 表格 35 条（另 `D211` 计 36 条）+ `spec_gap_ledger.md` 表格 1 条（`G-16`），逐条归属如下：

| 文件 | 编号 | 当前状态 | 简述 | 归属判定 |
| :--- | :--- | :--- | :--- | :--- |
| `compiler.md` | **D258** | 开放（Major，类型健全，已排单） | 配对 `.jni`/`.jn` 对同一 `impl` 写不同关联类型绑定不报 `E0114`，跨模块 `run` 报 `illtyped` | **本单处理** |
| `compiler.md` | **D46** | 开放（基准） | 多个基准 `.jni` 用 ```` ```jenny ```` 而非 ```` ```jenny_decl ```` | 不相关（基准围栏维护） |
| `compiler.md` | **D48** | 已关闭 | 已装载模块未知成员按外部放行 | 不相关 |
| `compiler.md` | **D63** | 已关闭 | 名字解析未走到的类型位置（含 `AssocTypeBinding` `E0347`） | 不相关（已完成前置：`resolver.ts:866` 已给 `AssocTypeBinding.bound` 写 `declKey`） |
| `compiler.md` | **D65** | 已关闭 | 蓝图测试断言引用同 `decl` 围栏函数崩溃 | 不相关 |
| `compiler.md` | **D68** | 已关闭 | 错误类型合成方法按外部成员放行 | 不相关 |
| `compiler.md` | **D75** | 已关闭 | 跨包类型别名绕过 `E0109` | 不相关 |
| `compiler.md` | **D77** | 已拍板待 P-26 | 配对 `.jni`/`.jn` 的 `struct` 可见性核对与 `.jni` 私有 `struct` 拦截 | 不相关（随 P-26 切片落地） |
| `compiler.md` | **D94** | 已关闭 | `implEntityKey` 与 `layoutInstKey` 后缀 `?` 碰撞 | 不相关 |
| `compiler.md` | **D125** | 已关闭 | `Boxable` 派生约束事实 | 不相关 |
| `compiler.md` | **D134** | 待 P-29 | 元组解构模式 | 不相关 |
| `compiler.md` | **D143** | 待评估 | `Hash` 改 `u32` 评估 | 不相关 |
| `compiler.md` | **D178** | 已验收 | 配对 `.jni`/`.jn` 方法签名不一致报 `E0114`（初版） | 不相关（历史已关，本单在其唯一入口 `blueprint_signature.ts` 补齐 `AssocTypeBinding` 与 `Self.Name`） |
| `compiler.md` | **D194**–**D198** | 已验收 | 配对可见性、声明属性、类型体（struct/enum/error）、未声明 `pub` 项 `E0115` | 不相关（历史已关） |
| `compiler.md` | **D199** | 已验收 | `E0114` 迁至名字解析与 `stampPackage` 之后按 `declKey` + 跨模块别名展开比较 | 不相关（前置基线；本单复用其 `declKey` 与 `AliasIndex`） |
| `compiler.md` | **D201** | 已验收 | 配对特化 `impl` 后端字典来源 | 不相关 |
| `compiler.md` | **D210** | 已验收 | 配对 `.jn` 导入与 `.jni` 本地声明重名报 `E0317` | 不相关 |
| `compiler.md` | **D211** | 已验收 | `.jn` 重述 `trait` / 类型别名不一致报 `E0114` | 不相关（历史已关） |
| `compiler.md` | **D212** / **D216** | 已验收 | 配对 `.jni` 解析期错误与围栏错误透传及免误报 `E0115` | 不相关 |
| `compiler.md` | **D219** / **D222** / **D226** | 已验收 | 用户超 trait 限制、关联类型约束检查 `E0515`、依赖 `.jni` 语法错透传 | 不相关 |
| `compiler.md` | **D228** | 开放（规范议题） | 无 `.jni` 模块公开签名引用更窄可见性声明 | 不相关 |
| `compiler.md` | **D247** / **D248** / **D257** | 已验收 | Trait 默认体 `FlowImpl`、关联类型投影来源、`projTrait` 归属与未归一具体投影失败关闭 | 不相关（前置基线；须保持 `E0207-P34`/`N79`、`E0345-P83` 及 65 格探针全部不回归） |
| `compiler.md` | **D252** | 开放（Minor） | `.jni` `jenny_test` 段与 `.jn` 对用户 `struct` 的 `typeid` 不一致 | 不相关（与 `blueprint_signature.ts` 无关） |
| `compiler.md` | **D254** / **D255** / **D256** | 已验收 | 抽象关联类型投影的类别与约束判定统一（本批第 1 单） | 不相关（已并入基线） |
| `compiler.md` | **D259** | 开放（Minor） | 借用层泛型类型字段投影缺失 `firstTrait` 导致双 trait 保守误报 `E0211` | 不相关（另单排期） |
| `spec_gap_ledger.md` | **G-16** | 已回填 | `AssocTypeBinding` 文法与投影归一规则 | 不相关（历史已闭环） |

**本轮第 0 步成分清扫新登记（明确不同根因，不扩大本单范围）：**
- **`D263`**（Minor）：配对 `.jni`/`.jn` 的 `ImplDecl.typeParams` 约束不一致漏报 `E0114`。
- **`D264`**（Minor）：配对 `.jni`/`.jn` 的 `ConstDecl`（`impl` 关联常量与顶层 `const`）及 `StaticDecl` 声明不一致漏报 `E0114`。

---

## 3. 根因定位

### 3.1 `blueprint_signature.ts` 跳过 `AssocTypeBinding` 与 `Self.Name` 未展开的精确位置

1. **完全跳过 `AssocTypeBinding`**：
   - `compiler/src/frontend/blueprint_signature.ts:187-200`（`collectFns`）遍历 `ImplDecl.members` 时只处理 `m.kind === "FnDecl"`，忽略 `m.kind === "AssocTypeBinding"`。
   - `blueprintSignatureMismatches`（`:534-661`）第 2 节（`:559-620`）只比对顶层 `StructDecl` / `EnumDecl` / `ErrorDecl` / `TraitDecl` / `TypeAliasDecl`，没有按 `implKeyOf` 配对并比较 `ImplDecl` 的关联类型绑定。
2. **`Self.Name` 未展开（及 `ser` 两处同源投影缺陷）**：
   - `blueprint_signature.ts:71-75`（`Env`）与 `:87-128`（`ser`）未携带当前 `impl` 的 `AssocTypeBinding` 表及 `Self` 目标类型串：
     - `Self.Item` 走 `:109-112` 被字面序列化为 `"Self.Item"`，与具体类型 `"str"` / `"i64"` 永远不等（写 `pub fn` 时合法配对如 `Self.Item` ↔ `str` 反而误报 `E0114`；两侧同写 `Self.Item` 而绑定不同时 `"Self.Item" === "Self.Item"` 又漏报）。
     - **同源缺陷 A（具体投影尾段丢失，`:106-108`）**：当 `TypeName` 为具体投影（如 `Holder.Item`、`dep.Holder.Item`、`W<i64>.Item`）时，`t.declKey` 是宿主键且 `t.declSegs < t.path.length`；`:106-108` 直接返回 `@${idKey}`（且 `args` 取末段丢掉宿主泛型实参），导致 `Holder.Item` 塌缩为 `@mod:Holder`（实测 `.jni` `-> Holder.Item` vs `.jn` `-> Holder` 漏报 `E0114`）。
     - **同源缺陷 B（抽象形参投影首段未归一，`:109-112`）**：当 `idKey === undefined` 且 `t.path.length >= 2`（如 `T.Item`）时未查 `env.bind.get(t.path[0])`，导致 `pub fn via<T: Gt>(t: T) -> T.Item` vs `pub fn via<U: Gt>(t: U) -> U.Item` 误报 `E0114`（实测确认）。
3. **关键同源漏检：trait `impl` 中省略 `pub`/`pkg` 的方法被 `:545` 整批跳过**：
   - `blueprint_signature.ts:545`：`if (b.fn.vis !== "pub" && b.fn.vis !== "pkg") continue;`。
   - Jenny 中 `impl Trait for Type` 的方法在 `.jni` 常规省略 `pub`/`pkg`（`b.fn.vis === null`，如交接单 `dep.jni`、`C10`、`E0207-P34`、`E0207-N79`、`E0114-P8`、`e07_trait_impl_method_sig`）。
   - 因为 `:545` 跳过 `vis === null`，**所有无 `pub`/`pkg` 的 trait `impl` 方法根本不进 `fnDiffs`**——即使给 `ser()` 加上 `Self.Name` 展开，对 `fn get(self) -> Self.Item` vs `fn get(self) -> i64` 也是死代码（实测 `R1_diff_C4_Conc_vs_Conc_novis` 与 `trait_novis param rename` 在起点均为零诊断）。
   - 改为 `if (b.fn.vis !== "pub" && b.fn.vis !== "pkg" && !b.isTraitImpl) continue;` 后，trait `impl` 方法全部进入 `fnDiffs`，且全仓 4,777 文件 `impact_scan` 仅命中 `e07_trait_impl_method_sig` 一处真实违例探针（见 §7）。

### 3.2 `resolveAssocBinding` 配对去重与本检查的先后关系

在 `compiler/src/sema/check.ts` 流水线中：
1. **名字解析与双侧独立写身份键**：`stampPackage(pkg)`（`sema/check.ts:114` → `resolve/stamp_package.ts:67-72`）分别对 `coreOf(m.bpFile)`（只用 `.jni` 自身导入）和 `coreOf(m.implFile)`（用 `.jn` 自身导入 + `pairedBpForImpl` 回退）运行 `resolveModule`；`resolver.ts:864-867` 经 `walkLooseTypes` 给 `AssocTypeBinding.bound` 与签名内全部 `TypeName` 写入 `declKey` / `declSegs`。
2. **声明定型与 `resolveAssocBinding` 去重**：`checkDeclRulesWithIndex`（`sema/check.ts:175`）构建 `DeclIndex`，其中 `decl_index.ts:534-538` 的配对去重键为 `` `${c.entity.modKey}|${c.entity.trait}|${assocBoundKey(ty, idx.typeAliases)}` ``——**只合并同一模块、同一 trait、绑定解析到同一类型的重复登记**；两侧绑定不一致时 `dedupKey` 不同，不合并，`resolved.length === 2` 返回 `null`（歧义失败关闭，报 `E0345`）。
3. **蓝图一致性检查**：`blueprintSignatureMismatches`（`sema/check.ts:210` 遍历 `pkg.modules` 全部配对模块，含跨模块与跨包依赖；`:221` 覆盖无包内存单元）**直接读取未合并的原始 `coreOf(m.bpFile)` 与 `coreOf(m.implFile)`**，既不依赖 `mergePairedAst` 的合并 AST，也不读取 `resolveAssocBinding` 的去重结果。
4. **结论**：`resolveAssocBinding` 的去重不会掩盖本检查，本单**不修改** `resolveAssocBinding` 的公共接口，也不改变 `mergePairedAst`“以 `.jni` 为准”的配对合并方向。

---

## 4. `ImplDecl` 比较成分清扫（对照 `surface/02 §1`）

对照 `compiler/src/core/ast.ts:928-935`（`ImplDecl` = `{ typeParams, target, forType, members: (DelegateClause | FnDecl | AssocTypeBinding | ConstDecl)[] }`）逐项清点：

| # | `ImplDecl` 成分 | `surface/02 §1` 口径 | 起点 `blueprint_signature.ts` 状态 | 起点实测证据 | 本单处置 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `target` + `forType`（trait 维度 + 目标类型模式，含别名展开、`declKey`、形参位置归一） | `impl` 配对按实体目标模式 | **已比较**（作为配对键 `implKeyOf` `:171-177`） | `E0114-P4`/`N12` | 保持不变 |
| 2 | `typeParams`（个数、顺序） | 类型形参与常量形参（个数、顺序、约束） | 部分间接覆盖（经 `implKeyOf` 按位置 `?i` 体现在目标模式中） | `E0114-P4` | 保持不变 |
| 3 | **`typeParams` 约束**（`bounds` / `unionBounds` / `constType` / 约束别名） | 类型形参与常量形参（个数、顺序、约束） | **未比较** | `AUDIT_impl_tparam_bound_diff`（`impl<T: Eq> Tr for W<T>` vs `impl<T> Tr for W<T>`）：**`check=0`** | **不顺手修**；新登记台账 **`D263`** 报用户 |
| 4 | **`AssocTypeBinding`**（`type Name = TypeExpr`） | 本单澄清纳入 `E0114`（`D258`） | **未比较** | `C10`、跨模块/跨包变体、`R1_diff_no_method_using_assoc` 漏报 `E0114` | **本单修复（`D258`）** |
| 5 | `FnDecl` 签名（方法名、方法级 `typeParams`、接收者、形参名/模态/类型、可变参、返回、错误域、声明属性、可见性） | 函数与方法签名、属性、可见性 | **部分已比较**：仅 `vis === "pub" \|\| vis === "pkg"` 进入 `fnDiffs`（`:545`），省略 `pub`/`pkg` 的 trait `impl` 方法被跳过；且 `Self`/`Self.Name` 未展开、具体投影丢尾段、抽象形参投影未归一首段 | `R0_same_Self_vs_Conc_pub` 误报 `E0114`；`R1_diff_C2_Self_vs_Conc`、`R1_diff_C4_Conc_vs_Conc_novis`、`trait_novis param rename` 漏报 | **本单修复**：`!b.isTraitImpl` 纳入 `fnDiffs`；`ser()` 展开 `Self.Name`/`Self`、保真具体投影尾段、归一抽象形参投影首段 |
| 6 | `FnDecl` 未声明 `pub` 方法（`E0115`） | 未在蓝图声明的 `pub` 项 | **已比较**（`:633-645`） | `E0115-N1`～`N3` | 保持不变 |
| 7 | **`ConstDecl`**（`impl` 内关联常量；顶层 `ConstDecl`/`StaticDecl` 同源） | 声明一致（`E0115` 已列 `const`/`static`） | **未比较**（仅入 `bpTopNames` 判 `E0115`） | `AUDIT_impl_const_diff`（`i64=1` vs `i32=2`）、`AUDIT_top_const_diff`：**`check=0`** | **不顺手修**；新登记台账 **`D264`** 报用户 |
| 8 | `DelegateClause`（`delegate Tr to self.f`） | `next/01 §1.3` deferred（`E0109` 门禁内） | **未比较**（特性门禁内） | — | 不顺手修；待 `delegate` 放开时补 |

---

## 5. 正交扫描矩阵（规范期望 vs 起点 `68bf1e50` vs 隔离原型）

在独立导出的 `/tmp/d258-base`（`68bf1e50`）与 `/tmp/d258-proto`（测完已清理，工作树零改动）上完成全矩阵实测：

### 5.1 行（不一致/等价形态）× 列（签名写法）× 形态

| 维度 / 探针 | 场景描述 | 规范期望 | 起点实测 (`68bf1e50`) | 隔离原型实测 |
| :--- | :--- | :--- | :--- | :--- |
| **行 1 × 列 1** (`R1_diff_C1_Self_vs_Self`) | 绑定不同（`str` vs `i64`）；`.jni` `-> Self.Item`，`.jn` `-> Self.Item` | 拒 `E0114`（`impl` + `fn`，体不符可叠 `E0345`） | `E0345`（缺 `E0114`） | **`E0114,E0345`** |
| **行 1 × 列 2** (`R1_diff_C2_Self_vs_Conc`) | 绑定不同（`str` vs `i64`）；`.jni` `-> Self.Item`，`.jn` `-> i64`（无 `pub`） | 拒 `E0114`（`impl` + `fn`） | **`-`（健全性漏报）** | **`E0114`** |
| **行 1 × 列 3** (`R1_diff_C3_Conc_vs_Self`) | 绑定不同（`str` vs `i64`）；`.jni` `-> str`，`.jn` `-> Self.Item` | 拒 `E0114`（可叠 `E0345`） | `E0345`（缺 `E0114`） | **`E0114,E0345`** |
| **行 1 × 列 4** (`R1_diff_C4_Conc_vs_Conc`) | 绑定不同（`str` vs `i64`）；`.jni` `-> str`，`.jn` `-> i64`（无 `pub`） | 拒 `E0114`（`impl` + `fn`） | **`-`（漏报）** | **`E0114`** |
| **行 1 × 无投影方法** (`R1_diff_no_method_using_assoc`) | 绑定不同（`str` vs `i64`）；方法签名不引用 `Self.Item`（`fn tag(self) -> i64`） | 拒 `E0114`（在 `impl` 处） | **`-`（漏报）** | **`E0114`** |
| **行 1 × 同绑定错返回** (`R1_same_bind_wrong_ret_novis`) | 绑定同 `str`；`.jni` `fn get(self) -> Self.Item`，`.jn` `fn get(self) -> i64` | 拒 `E0114`（叠加 `E0511`） | `E0511`（缺 `E0114`） | **`E0114,E0511`** |
| **正例 × 4 列（形参+返回）** (`P0_Self_Self` / `Self_Conc` / `Conc_Self` / `Conc_Conc`) | 同绑定 `str`；`fn id(self, x: …) -> …` 四种 `Self.Item`/具体组合 | `-`（零诊断 + `jrt` 通过） | `-`（仅因 `:545` 跳过） | **`-` + `jrt PASS`** |
| **正例 × `pub` 混写** (`P0_Mixed_Pub`) | 同绑定 `str`；`.jni` `pub fn id(self, x: Self.Item) -> str`，`.jn` `pub fn id(self, x: str) -> Self.Item` | `-`（零诊断 + `jrt` 通过） | **`E0114`（误拒）** | **`-` + `jrt PASS`** |
| **行 2（本模块别名）** (`R2_alias_local_ok`) | `.jni` `type Item = MyStr; pub fn get() -> Self.Item`，`.jn` `type Item = str; pub fn get() -> str` | `-`（零诊断 + `jrt` 通过） | **`E0114`（误拒）** | **`-` + `jrt PASS`** |
| **行 2（跨模块别名）** (`R2_alias_crossmod_ok`) | `.jni` `type Item = a.MyStr; pub fn get() -> a.MyStr`，`.jn` `type Item = str; pub fn get() -> Self.Item` | `-`（零诊断 + `jrt` 通过） | **`E0114`（误拒）** | **`-` + `jrt PASS`** |
| **行 3（模块限定同名异源）** (`R3_same_name_diff_mod_qual`) | `.jni` `type Item = a.Foo; fn get() -> Self.Item`，`.jn` `type Item = b.Foo; fn get() -> b.Foo` | 拒 `E0114` | **`-`（漏报）** | **`E0114`** |
| **行 3（成员导入同名异源）** (`R3_same_name_diff_mod_member`) | `.jni` `import case.a.{Foo}; type Item = Foo`，`.jn` `import case.b.{Foo}; type Item = Foo` | 拒 `E0114`（叠加 D210 `E0317`） | `E0314,E0317`（缺 `E0114`） | **`E0114,E0314,E0317`** |
| **行 4（泛型 `impl` 改名一致）** (`R4_gen_impl_renamed_ok`) | `.jni` `impl<T: NonView> Gt for W<T> { type Item = Vec<T>; pub fn make() -> Self.Item }`，`.jn` `impl<U: NonView> Gt for W<U> { type Item = Vec<U>; pub fn make() -> Vec<U> }` | `-`（零诊断 + `jrt` 通过） | **`E0114`（误拒）** | **`-` + `jrt PASS`** |
| **行 4（泛型 `impl` 绑定不一致）** (`R4_gen_impl_mismatch`) | `.jni` `type Item = Vec<T>`，`.jn` `type Item = Vec<i64>` | 拒 `E0114`（`impl` + `fn`） | `E0114`（仅 `fn`，`impl` 漏报） | **`E0114`（`impl` + `fn`）** |
| **行 5（`.jn` 省略绑定）** (`R5_jn_omits_binding_conc` / `R5_jn_omits_binding_self_self`) | `.jni` 写 `type Item = str`（方法写 `str` 或 `Self.Item`），`.jn` 省略 `type Item` | 仅 `E0511`（不重复报 `E0114`） | `E0511` | **`E0511`**（无重复 `E0114`） |
| **形态：同模块配对** (`C10`) | `run_probes.mjs --only=C10` | 拒 `E0114`（可叠 `E0345`） | `E0345` | **`E0114,E0345`** |
| **形态：跨模块使用** (`S_cross_mod_dep_jn` / `S_cross_mod_case_jn`) | `dep.jni`/`dep.jn` 绑定不一致，分别检 `dep.jn` 与导入方 `case.jn` | 均拒 `E0114` | **`-` / `-`（`run` 报 `illtyped`）** | **`E0114` / `E0114`** |
| **形态：跨包使用** (`S_cross_pkg_mismatch`) | `app` 依赖路径包 `acme`（`acme/mod.jni` vs `mod.jn` 绑定不一致），检 `app/mod.jn` | 拒 `E0114` | **`-`（`run` 报 `illtyped`）** | **`E0114`** |
| **形态：多 trait 同名关联类型** (`S_two_traits_one_mismatch` / `S_two_traits_both_ok`) | `Holder` 同时实现 `Gt`/`Gn` 均含 `Item`：一个错配 vs 两者均一致 | 拒 `E0114` / `-` | `-`（漏报） / `E0114`（误拒） | **`E0114`** / **`-` + `jrt PASS`** |

### 5.2 复合类型消费点与失败关闭边界实测

| 探针 | 场景 | 规范期望 | 起点 (`68bf1e50`) | 隔离原型 |
| :--- | :--- | :--- | :--- | :--- |
| `FC_compound_positions_ok` | `Self.Item?`、`(Self.Item, i64)`、`[]Self.Item`、`[2]Self.Item`、`Vec<Self.Item> ! E`、`heap Self.Item`、`fn(Self.Item) -> Self.Item` 与具体类型混写 | `-` | `E0114`（误拒） | **`-`** |
| `FC_concrete_proj_no_collapse` | `.jni` `pub fn bad(h: Holder) -> Holder.Item`，`.jn` `-> Holder` | 拒 `E0114` | **`-`（塌缩漏报）** | **`E0114`** |
| `FC_tparam_proj_rename_ok` | `.jni` `pub fn via<T: Gt>(t: T) -> T.Item`，`.jn` `pub fn via<U: Gt>(t: U) -> U.Item` | `-` | `E0114`（误拒） | **`-`** |
| `FC1_self_vs_concrete_ok` | `.jni` `type Item = Self; fn me() -> Self.Item` vs `.jn` `type Item = H; fn me() -> H` | `-` | `E0114` | **`-`** |
| `FC2_chained_assoc_ok` / `FC3_chained_assoc_mismatch` | 同 `impl` 链式绑定 `type A = str; type B = Self.A` 一致 / 错配 | `-` / `E0114` | 漏报/误拒 | **`-` / `E0114`** |
| `FC4_cyclic_assoc_no_crash` | 自引用 `type A = Self.A` vs `type A = i64` | 报 `E0114`、不栈溢出 | — | **`E0114`（无崩溃）** |
| `FC6_gen_impl_swapped_mismatch` | `impl<A, B> Gt for P<A, B> { type Item = (A, B) }` vs `impl<X, Y> ... { type Item = (Y, X) }` | 拒 `E0114` | — | **`E0114`（含 `E0211`）** |
| `FC7_gen_impl_alias_bound_ok` | 泛型别名 `type MyVec<E: NonView> = Vec<E>` 与 `Vec<U>` 在 `impl<T>` 绑定中混写 | `-` | — | **`-`** |

### 5.3 原型回归校验

- `D247` + `D248` 留出探针全集 65 格：**65/65 全部通过**（`C10` 报 `E0114,E0345`，其余 64 格与基线逐格一致）。
- `spec_corpus` 相关码族：`E0114` **34/34**、`E0207` **110/110**（含 `E0207-P34`、`N79`）、`E0345` **384/384**（含 `E0345-P83`）全部通过。
- `patch_census.py /tmp/d258-proto/compiler /tmp/d258-base/compiler`：**7 列全部 `+0`**（`S=51, F=21, T=6, R=302, W=106, K=38, G=9`）。
- `bound_entry_guard.ts`：45 文件 **0 绕过**；`state_guard.ts`：**15/15 一致**；`tsc`：**0 错误**。

---

## 6. 结构设计卡（按 `implementation_sop.md` §4.2）

- **基准 `HEAD`：** `68bf1e50`

### 6.1 改什么（全部属根本解决，0 临时补丁、0 平行表）

1. **`compiler/src/frontend/blueprint_signature.ts`**（蓝图配对一致性的唯一定义处）：
   - `Env` 扩展只读可选字段 `selfType?: string` 与 `selfAssoc?: ReadonlyMap<string, SelfAssocEntry>`（`{ bound: TypeExpr; env: Env }`），不新增模块级或平行状态表；
   - `ser()` 唯一入口四点统一：
     1. `Self`（单段）在 `impl` 内按 `env.selfType` 归一；`Self.Name`（含多段 `Self.A.B`）按 `env.selfAssoc` 递归展开并带 `seen` 循环保护（`selfAssoc:<name>`），展开结果保留多段尾路径；
     2. `idKey !== undefined && segs < t.path.length` 的具体关联类型投影（`Holder.Item`、`dep.Holder.Item`、`W<i64>.Item`、`Alias.Item`）先规范化宿主前缀（含别名展开与 `hostArgs`），再拼回 `.` + 投影尾段，绝不塌缩为宿主类型；
     3. `idKey === undefined` 的多段路径首段查 `env.bind`（`T.Item` / `U.Item` 按位置归一为 `?0.Item` / `!0.Item`）；
     4. 全部复合 `TypeExpr`（`TypeNullable`/`TypeRef`/`TypeConstArg`/`TypeArray`/`TypeSlice`/`TypeDyn`/`TypeTuple`/`TypeFn`/`TypeResult`）与 `ErrorSpec` 均递归经 `ser()` 自动继承上述展开。
   - 新增 `collectDecls` 同步收集 `fns` 与按 `implKeyOf` 分组的 `impls`（`ImplBlockInfo` 携带 `isTraitImpl`、`selfType`、`env`、`assocs`）；
   - `blueprintSignatureMismatches` 新增第 `1a` 节：对两侧同 `implKey` 的 `ImplDecl`，当两侧都写了同一 `AssocTypeBinding.name` 时，按各自 `impl` 的 `env` 调 `ser()` 比较，不一致则在 `.jn` 的 `impl` 处（`imBlk.decl.span`）报 `E0114`；`.jn` 省略绑定时不报 `E0114`（由 `E0511` 报告）；
   - 第 `1` 节 `fnDiffs` 放行 trait `impl` 中省略 `pub`/`pkg` 的方法（`if (b.fn.vis !== "pub" && b.fn.vis !== "pkg" && !b.isTraitImpl) continue;`）；当 `.jn` 省略 `AssocTypeBinding` 时，`.jn` 侧 `envOf` 仅对缺失绑定名回退 `.jni` 的 `selfAssoc`，防止 `.jn` 写 `-> Self.Item` 在 `E0511` 之外叠报虚假 `E0114`（`.jn` 显式写了绑定时严格使用 `.jn` 自身绑定，绝不回退）。
2. **规范澄清与诊断生成物同批切换**：
   - 修订 `docs/design/specs/surface/02_modules_and_blueprint.md` §1 与 `docs/design/specs/next/08_diagnostics_registry.md` `E0114` 行（草案见 §6.5）；
   - 运行 `cd compiler && node src/jenny.ts diag-sync && node src/jenny.ts diag-check` 同步 `compiler/src/diagnostics/registry.gen.ts`（不手改生成物）。
3. **语料与台账**：
   - 在 `compiler/tests/spec_corpus/E0114/` 新增配对目录语料锁定反例与近邻正例（覆盖：同模块/跨模块/跨包、4 种 `Self.Item`/具体组合、无 `Self.Item` 方法的纯绑定错配、本地与跨模块别名、同名异源、泛型 `impl<T>`/`impl<U>`、双 trait 同名 `Item`、复合 `TypeExpr` 消费点、`Holder.Item` 尾段保真、`T.Item` 改名、`.jn` 省略绑定不叠报 `E0114`）；
   - `docs/ledger/compiler.md` 的 `D258` 状态列末尾只追加处理结果；`D263`、`D264` 已于本第 0 步登记。

### 6.2 不改什么

- 不新增诊断码，不改除 §6.5 澄清外的任何规范条款；
- 不修改配对合并方向（`module/package.ts#mergePairedAst` 保持以 `.jni` 为准），不修改 `decl_index.ts#resolveAssocBinding` 的公共接口与去重逻辑；
- 不顺手修本轮成分清扫查出的范围外既有项 **`D263`**（`impl` 形参约束）、**`D264`**（`const`/`static` 配对比较）以及门禁内的 `DelegateClause`；
- 不碰第 1 单（`D254`～`D256`）、第 3 单（`D242`/`D245`）、`D249`～`D252`、`D259`、Arena、`jrt` 与编排器/钩子脚本。

### 6.3 流水线逐阶段核对与 AST 触点检索清单

- **流水线核对（对照 `compiler_architecture_guide.md` §1）：**
  1. **前端解析与门禁（`check_file.ts` / `rd_parser.ts` / `syntax/core_decl/index.ts`）**：`AssocTypeBinding` 已解析并进入 `ImplDecl.members`，无需改动；解析失败时 `pairClean === false`，跳过 `blueprintSignatureMismatches`（`E0114-N13` 守住）。
  2. **Core 去糖与名字解析（`core/lower.ts` / `resolve/resolver.ts` / `resolve/stamp_package.ts`）**：`coreOf` 零拷贝复用 `ImplDecl`/`AssocTypeBinding`；`stampPackage` 对 `.jni`/`.jn` 各自按本文件导入独立运行 `resolveModule`，`resolver.ts:866` 已对 `AssocTypeBinding.bound` 写入 `declKey` / `declSegs`，无需改动。
  3. **类型、所有权与证明（`sema/check.ts` → `blueprint_signature.ts` / `decl_check` / `ownership_checker`）**：唯一调用点为 `sema/check.ts:210`（包模式，覆盖 `pkg.modules` 全部配对模块含跨模块与跨包依赖）和 `:221`（无包模式）；`blueprint_signature.ts` 不产生新的平行表，不改 `DeclIndex` / `BcModule` / `FlowImpl`，不增模块级可变状态。
  4. **参考后端（`backend/js/gen.ts` / `jrt`）**：无改动；被 `E0114` 拦截的错配程序在 `check` 阶段即被拒绝，不再进入 `jrt` 报 `illtyped`。
- **实际检索目录与正则（供验收线同口径复核）：**
  - `ImplDecl` / `AssocTypeBinding` 构造与浅拷贝：`grep -rnE 'kind:\s*"(ImplDecl|AssocTypeBinding)"|\.\.\.[a-zA-Z0-9_]+.*members' compiler/src/`
    - 全部命中：`surface_ast.ts:779,785`、`core/ast.ts:924,930`、`syntax/core_decl/index.ts:438,466`、`module/package.ts:573`（仅增补 `.jn` 函数体与私有方法，保留 `.jni` `AssocTypeBinding`）、`sema/builtins_ast.gen.ts`（生成物）。本单不新增任何 AST 字段，无浅拷贝丢键风险。
  - `blueprint_signature` 调用点：`grep -rn 'blueprint_signature\|blueprintSignature' compiler/src/ compiler/tools/ compiler/tests/`
    - 仅 `sema/check.ts:210,221` 两处调用点与 `tools/bound_entry_guard.ts:83` 守卫目标。

### 6.4 编号必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点清点）

| 编号 | AST 消费点 / 场景 | 必做失败关闭行为 |
| :--- | :--- | :--- |
| **FC-1** | `ImplDecl.members` 中的全部 `AssocTypeBinding` 节点（含同 `impl` 多条绑定、泛型 `impl<T>`、多 trait 同名 `Item`、跨模块/跨包 `pkg.modules`） | 两侧按 `implKeyOf` 配对；对 `.jn` 中每一条 `AssocTypeBinding`，若 `.jni` 同 `implKey` 存在同名绑定，必按各自 `implEnv` 经 `ser()` 比较；不等必在 `.jn` `impl` 处报 `E0114`，绝不静默跳过或依赖 `resolveAssocBinding` 去重 |
| **FC-2** | `FnDecl` 全部类型消费位：`params[].type`、`variadic.type`、`ret.type`、`ret.error`（`ErrorSingle`/`ErrorUnion`）、`typeParams` 约束（`tpKey`） | 全部经统一 `ser()` 消费 `env.selfAssoc` 与 `env.selfType`；`FnDecl` 在 `impl Trait for Type` 中省略 `pub`/`pkg`（`vis === null`）时不得被 `:545` 过滤，必须进入 `fnDiffs` |
| **FC-3** | `TypeExpr` 全部 10 种形态递归消费：`TypeName`、`TypeNullable`、`TypeRef`、`TypeConstArg`、`TypeArray`、`TypeSlice`、`TypeDyn`、`TypeTuple`、`TypeFn`、`TypeResult` | `Self.Name` 出现在任意复合类型内层（如 `Vec<Self.Item>`、`Self.Item?`、`(Self.Item, i64)`、`[]Self.Item`、`[N]Self.Item`、`heap Self.Item`、`fn(Self.Item)->Self.Item`、`Self.Item ! E`）均通过递归 `ser()` 一致展开；无任何按外层形状特判 |
| **FC-4** | `TypeName` 具体关联类型投影（`t.declKey !== undefined && t.declSegs < t.path.length`，如 `Holder.Item`、`dep.Holder.Item`、`W<i64>.Item`、`Alias.Item`） | 必须先规范化宿主前缀（含别名展开与 `segArgs[declSegs - 1]`），再拼回 `.` + 尾段 `path.slice(declSegs)`；**禁止**丢弃尾段塌缩成宿主 `@${declKey}` |
| **FC-5** | `TypeName` 抽象形参关联类型投影（`t.declKey === undefined && t.path.length >= 2`，如 `T.Item`、`T.It.Item`） | 首段无实参时必查 `env.bind.get(path[0])`，使泛型形参改名（`T.Item` ↔ `U.Item`）按位置归一，不误报 `E0114`，不同位置形参（`?0.Item` vs `?1.Item`）必报 `E0114` |
| **FC-6** | `Self.Name` 绑定缺失与自引用循环（如 `type A = Self.A`、`.jni` 缺绑定、`.jn` 省略绑定） | `seen` 集携带 `selfAssoc:<name>` 阻断循环递归（防栈溢出），落回字面 `"Self.<name>"` 失败关闭；`.jn` 显式写绑定时绝不回退 `.jni` 绑定；仅当 `.jn` 省略该绑定名（已由 `E0511` 报告）时，`fnDiffs` 的 `.jn` 侧对缺失名回退 `.jni` 绑定，避免在 `E0511` 外叠报虚假 `E0114` |
| **FC-7** | 同名异源类型与跨模块别名（`.jni` 导入 `case.a.Foo` vs `.jn` 导入 `case.b.Foo`；`.jni` 写 `a.MyStr` vs `.jn` 写 `str`） | 依赖 `stampPackage` 写就的 `declKey`（含 `pkg_id` 与模块键）与 `aliases.byKey` 展开；同名异源因 `@pkg::case.a:Foo !== @pkg::case.b:Foo` 必报 `E0114`；跨模块别名展开后同为 `str` 零误拒 |
| **FC-8** | 语法损坏文件（`pairClean === false`）与多段 `Self.It.Item` 边界 | `pairClean === false` 时由 `sema/check.ts:209` 跳过配对比较，不级联假 `E0114`（`E0114-N13` 守住）；多段 `Self.It.Item` 将 `Self.It` 替换为 `ser(bound)` 并保留 `.Item` 尾段（注：不另建平行 `matchPat` 引擎，故 `.jni` 写多段 `Self.It.Item` 而 `.jn` 写最终具体类型 `str` 暂按失败关闭报 `E0114`，在设计卡明示） |

### 6.5 规范澄清稿（待用户确认后与编码同批落地）

1. **`docs/design/specs/surface/02_modules_and_blueprint.md` §1**：
   - 在第 23 行“函数与方法签名”末尾追加一句：
     > `impl` 块的方法签名中，`Self` 与 `Self.Name` 关联类型投影按本 `impl` 的目标类型与关联类型绑定展开后再比较；trait `impl` 中省略 `pub`/`pkg` 的方法同样参与签名一致性比较；
   - 在第 26 行“类型体与特征 / 别名”之后新增一条子项：
     > - **`impl` 关联类型绑定**（2026-11-25 澄清，台账 `D258`）：配对 `impl` 实体中，`type Name = Type` 属于该 `impl` 的声明成分；`.jni` 与 `.jn` 两侧都写了同一关联类型绑定时，必须按上述类型身份口径（展开别名、按 `declKey` 区分同名异源、`impl` 形参按位置归一）解析到同一类型，否则在 `.jn` 的 `impl` 处报 `E0114`（`.jn` 省略绑定由 `E0511` 报告，不重复报 `E0114`）；
2. **`docs/design/specs/next/08_diagnostics_registry.md` `E0114` 行（第 52 行）**：
   - 在“重述的类型体与声明（`struct` 字段 / `enum` 变体 / `error` 变体 / `trait` 成员与签名 / `type` 类型别名）”后追加：
     > 、配对 `impl` 的关联类型绑定（两侧都写须解析到同一类型；方法签名中的 `Self.Name` 按本 `impl` 绑定展开后再比较，台账 D258）

### 6.6 撤回变异预案（G4 实施阶段在导出副本执行）

1. **M1（撤掉 `AssocTypeBinding` 比较循环）**：无 `Self.Item` 方法的纯关联类型绑定错配语料（`R1_diff_no_method_using_assoc` 形态）变红（漏报 `E0114`）。
2. **M2（撤掉 `ser()` 中的 `Self.Name` 展开分支）**：`pub fn` 混写 `Self.Item` 与具体类型的正例语料（`P0_Mixed_Pub` / `R2_alias_local_ok` / `R4_gen_impl_renamed_ok`）变红（误报 `E0114`）。
3. **M3（撤掉 `:545` 的 `!b.isTraitImpl` 放行）**：无 `pub` 的 trait `impl` 方法签名错配语料（同绑定但 `.jni` `-> Self.Item` vs `.jn` `-> i64`）变红（漏报 `E0114`）。
4. **M4（撤掉 `ser()` 具体投影尾段保真）**：`Holder.Item` vs `Holder` 语料变红（漏报 `E0114`）。

---

## 7. 全仓影响面预扫与 `impact-predict`

在独立导出副本上执行 `node compiler/tools/impact_scan.ts /tmp/d258-base /tmp/d258-proto --report-only`（耗时 200.5 秒）：
- **可比文件：** `4777` 个（全仓全部 `.jn` / `.jni`，`library/`、`benchmarks/`、`compiler/tests/spec_corpus/` 均含在内）；
- **相同：** `4775` 个；
- **新增拒绝：** `1` 个 —— `docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e07_trait_impl_method_sig/case.jni`（`0 → 1`，新增 `E0114`：`.jni` 声明 `impl Tr for K { fn t(self) -> i64 }`、`.jn` 实现 `impl Tr for K { fn t(mut self) -> i64 }`，基线因 `:545` 跳过无 `pub` 的 trait `impl` 方法而漏检）；
- **新增接受：** `0` 个；
- **其他诊断变化：** `1` 个 —— `docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e07_trait_impl_method_sig/case.jn`（`1 → 2`，在原有 `E0511` 上补报真实违例 `E0114`）；
- **结论：** 全仓 **0 处规范合法程序被误拒**。

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e07_trait_impl_method_sig/case.jni"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e07_trait_impl_method_sig/case.jn"
  ]
}
```

---

## 需留意事项（告知）

1. **新登记 2 条基线既有 Minor 台账（不扩大本单范围）**：`ImplDecl` 比较成分清扫发现 `blueprint_signature.ts` 尚未比较 **`D263`**（`ImplDecl.typeParams` 约束，如 `impl<T: Eq> Tr for W<T>` vs `impl<T> Tr for W<T>` 零诊断）与 **`D264`**（`impl` 关联常量与顶层 `const`/`static` 声明，如 `pub const K: i64 = 1` vs `pub const K: i32 = 2` 零诊断），均已登记到 `docs/ledger/compiler.md` 留后续单处理。
2. **顺带同源收口 `blueprint_signature.ts` 的 3 处关联类型投影/trait 方法缺口**：① `:545` 放行 trait `impl` 中省略 `pub`/`pkg` 的方法进入 `fnDiffs`（否则交接单示例 `fn get(self) -> Self.Item`、`C10`、`E0207-P34` 等均绕过 `Self.Name` 签名比对；全仓 4,777 文件仅使历史反例探针 `e07_trait_impl_method_sig/{case.jni,case.jn}` 补报 `E0114`）；② `:106-108` 修复具体投影 `Holder.Item` 丢尾段塌缩成 `Holder` 的漏报；③ `:109-112` 修复抽象形参投影 `T.Item` vs `U.Item` 改名误报 `E0114`。
3. **多级 `Self.It.Item` 边界明示**：不另建平行 `matchPat` 引擎，`Self.It.Item` 展开首跳为 `<Host>.Item`（可与 `<Host>.Item` 匹配），暂不跨其他 `impl` 将多级投影进一步折叠成具体类型（失败关闭报 `E0114`，无健全性风险）。

## 流程摩擦

- （第 0 步已报，本编码阶段无新增流程摩擦）`docs/handoff/T-20261125-d258-paired-assoc-binding.md` §“用户已定”（第 38 行）要求规范口径开跑前请用户确认并由验收线补记在该节，且 §“需要停下来问”（第 77 行）要求用户未确认时发 `NEED_HUMAN`；但编排器在确认结果未落盘交接单前已启动 `STEP0_IMPL`（且 `docs/rules/agent_collaboration.md` §4 禁止验收线回改交接单前文）。第 0 步已通过 Q1 决策单（`483ef90d`）闭环。

---

## 8. 编码实施与提交态自检（`IMPLEMENTING`）

### 8.1 做了什么与提交清单

依据用户决策 Q1 选 A（[`T-20261125-d258-paired-assoc-binding_Q1.md`](../../orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d258-paired-assoc-binding_Q1.md)，提交 `483ef90d`），按 `plan → log → tests` 顺序完成编码落地：

| 提交 | 类型 | 摘要 |
| :--- | :--- | :--- |
| `93dec2bc` | `docs(tasks)` | 第 0 步根因定位、正交扫描、结构设计卡、`impact-predict` 及范围外台账 `D263`/`D264` 登记 |
| `483ef90d` | `docs(orchestrator)` | 用户决策 Q1 拍板（选 A：确认规范澄清稿，同意将省略 `pub`/`pkg` 的 trait `impl` 方法纳入 `fnDiffs`） |
| `10241205` | `feat(spec+compiler)` | 落地 `surface/02 §1` 与 `next/08` `E0114` 规范澄清、`frontend/blueprint_signature.ts` 根本修复与 19 条配对目录语料 |
| 本提交 | `docs(tasks)` | 回填任务日志提交态验证数据、追加 `D258` 台账状态与交接单 `## 完成情况汇总` |

### 8.2 修复性质与设计卡防线（FC-1～FC-8）逐号回填

| 编号 | 落点（文件:行号） | 修法性质 | 理由 / 实测验证 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `compiler/src/frontend/blueprint_signature.ts:232-247`（`implBlockInfoOf`）、`:260-291`（`collectDecls`）、`:643-675`（第 `1a` 节） | **根本** | 唯一蓝图一致性定义处按 `implKeyOf` 配对比较两侧 `AssocTypeBinding`，不建平行状态表、不改 `resolveAssocBinding`；锁 `E0114-N25`～`N31`、`N34`、`N35` 与 M1 |
| **FC-2** | `compiler/src/frontend/blueprint_signature.ts:294-307`（`envOf`）、`:358-408`（`fnDiffs`）、`:677-691`（`:679` `!b.isTraitImpl` 放行） | **根本** | 全部方法签名位与错误域统一经 `ser()` 消费 `env.selfAssoc` / `env.selfType`，trait `impl` 中省略 `pub`/`pkg` 的方法不再被跳过；锁 `E0114-N26`/`N27`/`N28`/`N32`、`P11`～`P17` 与 M3 |
| **FC-3** | `compiler/src/frontend/blueprint_signature.ts:98-171`（`ser`）、`:174-180`（`errKey`） | **根本** | `TypeName` 首段展开 `Self` / `Self.Name`，其余 9 种 `TypeExpr` 与 `ErrorSpec` 递归复用 `ser()`，零外层特判；锁 `E0114-P15` 与 M2 |
| **FC-4** | `compiler/src/frontend/blueprint_signature.ts:126-149`（`segs`、`isConcreteProj`、`hostArgs`、`renderTail`） | **根本** | `declSegs < path.length` 时规范化宿主前缀与宿主泛型实参后拼回尾段，消除具体投影塌缩为宿主的同源漏报；锁 `E0114-N33` 与 M4 |
| **FC-5** | `compiler/src/frontend/blueprint_signature.ts:150-155` | **根本** | 未解析多段路径首段查 `env.bind`，抽象形参投影按位置归一（`T.Item` ↔ `U.Item`）；锁 `E0114-P16` |
| **FC-6** | `compiler/src/frontend/blueprint_signature.ts:109-119`（`seen` 集 `selfAssoc:${assocName}`）、`:294-307` / `:360`（`fallbackAssoc`） | **根本** | 自引用环路阻断不栈溢出；`.jn` 显式写绑定时不回退，仅对 `.jn` 省略的绑定名回退 `.jni` 以免在 `E0511` 外叠报 `E0114`；锁 `E0511-N7` |
| **FC-7** | `compiler/src/frontend/blueprint_signature.ts:126-149`、`:192-211`（`buildAliases`） | **根本** | 复用 `stampPackage` 写入的 `declKey` 与跨模块 `aliases.byKey`；锁 `E0114-N29`（同名异源）、`E0114-P12`/`P17`（本地与跨模块/跨包别名） |
| **FC-8** | `compiler/src/sema/check.ts:209-211`（`pairClean` 守卫）、`compiler/src/frontend/blueprint_signature.ts:113-118` | **根本** | 语法损坏文件由现有 `pairClean` 守住（`E0114-N13`）；多段 `Self.A.B` 展开首跳并保留尾段，不建平行引擎、按失败关闭处理 |

规范同步落点（均属**根本**）：
- [`docs/design/specs/surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §1（L23、L27）
- [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0114` 行（L52）；`diag-sync` 幂等，`compiler/src/diagnostics/registry.gen.ts` 无需变更，`diag-check` 通过。

### 8.3 G2 先红记录与新增语料清单

在修改编译器代码前（`HEAD = 483ef90d`）新增 19 条配对目录语料（一分支一文件），执行 `cd compiler && node tools/spec_corpus.ts --only=E0114,E0511`：
- **修复前（先红实测）：** `44/61` 通过 —— **17/19 条新增语料变红**：
  - 11 条反例全部变红（缺 `E0114`）：`E0114-N25`（无 `Self.Item` 方法纯绑定错配）、`E0114-N26`（同模块 `Self.Item` vs `i64` 无 `pub`）、`E0114-N27`（跨模块报告 §4.3 变体）、`E0114-N28`（跨包 `acme` 变体）、`E0114-N29`（模块限定同名异源 `a.Foo` vs `b.Foo`）、`E0114-N30`（泛型 `impl<T>` 绑定错配）、`E0114-N31`（双 trait 同名 `Item` 一对一错）、`E0114-N32`（同绑定无 `pub` 方法形参改名）、`E0114-N33`（具体投影 `Holder.Item` vs `Holder`）、`E0114-N34`（链式 `type B = Self.A` 错配）、`E0114-N35`（两侧同写 `-> Self.Item` 但绑定不同）；
  - 6 条正例全部变红（误报 `E0114`）：`E0114-P11`（`pub fn` 混写 `Self.Item` 与 `str`）、`E0114-P12`（本地与跨模块别名）、`E0114-P13`（泛型 `impl<T>`/`impl<U>` 改名）、`E0114-P14`（双 trait 同名 `Item` 均一致）、`E0114-P15`（7 种复合 `TypeExpr` 消费位）、`E0114-P16`（泛型函数 `T.Item` ↔ `U.Item` 改名）；
  - 2 条不退化锁：`E0114-P17`（跨包一致正例）、`E0511-N7`（`.jn` 省略 `type Item` 仅报 `E0511`、不叠报 `E0114`）。
- **修复后（`10241205`）：** `61/61` 全部通过；7 条新增正例 `E0114-P11`～`P17` 经 `jenny run --fn good` 逐条真执行断言 **7/7 通过**；`E0114-N27` 的 `dep.jn`、`dep.jni`、`case.jn` 三入口均在 `dep.jn:3:1`（`impl Gt for Holder`）与 `dep.jn:5:3`（`fn Holder.get`）报 `E0114`。

### 8.4 提交态验证汇总（G4 独立导出副本，基准 `10241205`）

以下数字全部来自 `git archive 10241205` 解包至临时隔离目录后的提交态实测：

| 检查项 | 命令 / 条件 | 提交态实测结果 |
| :--- | :--- | :--- |
| TypeScript 类型检查 | `npm run typecheck` | `0` 错误 |
| 四个真值源门禁 | `grammar-check` / `diag-check` / `attr-check` / `builtin-check` | 4/4 通过（137 码 / 11 属性 / 56 类 352 方法零漂移） |
| 实施期全量回归 | `cd compiler && node tools/regress.ts` | **40/40 通过**（238.7s；E16 规范语料 `2107` 条 `run 2078/2078` 通过、`gap 25`、`known 4`；E23 差分 0/0；E24 模糊 0/0；E27/E28/E29 0 异常；E36 冲突 0；E37 状态守卫 15/15；E40 约束入口守卫 0 绕过） |
| 回测清单覆盖 | `cd compiler && node tools/regress.ts --catalog` | **309/309 一致** |
| 新种子模糊测试 | `node tools/fuzz.ts --n 3000 --seed 2026112588 --show 0` | 语料种子 1954、变异体 2409、接受 357（干净 257，未验证 100）、**健全性缺陷 0（内存）/ 0（类型）**、R5b 0 |
| `patch_census` | `python3 docs/tests/patch_census.py compiler` | `S=51, F=21, T=6, R=302, W=106, K=38, G=9`（对起点 `68bf1e50` **7 列全部 `+0`**） |
| `D247/D248` 留出探针 | `node docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs` | **65/65 与期望一致**（`C10` 报 `E0114,E0345`；其余 64 格结论不变） |
| 撤回变异 M1 | 撤掉 `1a` 节 `AssocTypeBinding` 比对（`if (bt !== mt)`） | **红**（`58/61`：`E0114-N25`、`N30`、`N34` 缺 `E0114`） |
| 撤回变异 M2 | 撤掉 `ser()` 中 `Self.Name` 展开分支 | **红**（`55/61`：`E0114-P11`、`P12`、`P13`、`P14`、`P15`、`P17` 多 `E0114`） |
| 撤回变异 M3 | 撤掉第 `1` 节 `!b.isTraitImpl` 放行 | **红**（`60/61`：`E0114-N32` 缺 `E0114`） |
| 撤回变异 M4 | 撤掉 `ser()` 具体投影尾段保真（`isConcreteProj`） | **红**（`60/61`：`E0114-N33` 缺 `E0114`） |

### 8.5 没做 / 交接

- **未做（明确范围外，不顺手修）：** `D263`（配对 `impl` 级 `typeParams` 约束）、`D264`（配对 `const`/`static` 声明）、`D265`（自由函数或其他 `impl` 宿主的具体投影归一，基线既有）、`G-38`（`impl` 写 trait 未声明的关联类型绑定，规范未定）、门禁内 `DelegateClause`，以及多级 `Self.It.Item` 跨其他 `impl` 折叠为最终具体类型（当前按 FC-8 失败关闭，无健全性风险）。
- **交接下一环：** 交由 `claude-acceptance` 按交接单执行独立验收复核。

### 8.6 返工修复与提交态自检（验收报告 §7，实现提交 `87fa839b`）

- **退回根因：** 独立验收报告（[`2026-11-25_d258_paired_assoc_binding_acceptance.md`](../../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) §4.2、§7）指出，无 `pub` 的 trait `impl` 方法纳入 `fnDiffs` 后，`ser()` 对本 `impl` 宿主的具体投影（`Holder.Item`）只保留字面未按 `env.selfAssoc` 归一，导致同一 `impl` 内 `Holder.Item` 与 `str` / `Self.Item` 混写（探针 `L01`、`L02`、`L14`）误报 `E0114`。
- **修复落点与性质（根本，0 补丁、0 平行表）：**
  - `compiler/src/frontend/blueprint_signature.ts:103-160`（提交 `87fa839b`）：在 `ser()` 内抽取共用辅助 `expandSelfAssoc(tailStart)` 与 `finishHost(base)`；`Self.Name`（`:120-128`）与具体投影宿主规范化后等于当前 `impl` 的 `env.selfType`（`:142-149`）共用同一展开逻辑与同一 `seen` 环路保护（`selfAssoc:<name>`），绝不复制代码；自由函数与其他 `impl` 宿主因 `env.selfType` 缺失或不等仍保留字面尾段（`E0114-N33` 保持 `E0114`，不触碰范围外 `D265`）。
- **G2 先红与新增语料：**
  - 新增 3 条配对目录正例语料：`E0114-P18`（无 `pub`，返回与形参位混写 `Holder.Item` 与 `str`，锁 `L01`）、`E0114-P19`（无 `pub`，返回与形参位混写 `Self.Item` 与 `Holder.Item`，锁 `L02`）、`E0114-P20`（`pub` 方法，返回与形参位混写 `Self.Item`、`Holder.Item` 与 `str`，锁 `L14`）。
  - 修改代码前（`dfd15f5c`）跑 `spec_corpus --only=E0114,E0511`：`61/64`（`P18`/`P19`/`P20` 3/3 变红，均多 `E0114`）；修复后 `64/64` 全部通过，且 `P18`/`P19`/`P20` 经 `jenny run --fn good` 真执行断言 **3/3 通过**，`E0114-N33` 保持 `E0114`。
- **提交态验证汇总（`git archive 87fa839b` 独立导出副本）：**

| 检查项 | 命令 / 条件 | 提交态实测结果 |
| :--- | :--- | :--- |
| TypeScript 与四大真值源 | `npm run typecheck` + 4 个 `*-check` | `tsc` 0 错误，4/4 通过 |
| 全量回归（含 `--full`） | `cd compiler && node tools/regress.ts --full` | **41/41 通过**（E16 `2110` 条 `run 2081/2081`、`gap 25`、`known 4`；E16x `2110 × 5` 遍差异 0；E23/E24 健全性 0/0；E27/E28/E29 0 异常；E36 冲突 0；E37 15/15；E40 0 绕过） |
| 回测清单覆盖 | `cd compiler && node tools/regress.ts --catalog` | **309/309 一致** |
| 新种子模糊测试 | `node tools/fuzz.ts --n 3000 --seed 2026112589 --show 0` | 语料种子 1957、变异体 2393、接受 391（干净 267，未验证 124）、**健全性缺陷 0（内存）/ 0（类型）**、R5b 0 |
| 独立验收留出探针 | `node docs/design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs` | **符合 24 / 不符 2**：`L01`、`L02`、`L14` 全部转为 `OK`（零诊断 + `run=0`）；仅范围外 `L15`（`D265`）与 `X02`（`G-38`）保持不符，其余 21 格结论不变 |
| `patch_census` | `python3 docs/tests/patch_census.py compiler` | `S=51, F=21, T=6, R=302, W=106, K=38, G=9`（7 列全 `+0`） |
| 撤回变异 M1～M5 | M1～M4 同 §8.4；新增 **M5**（撤掉 `base === env.selfType` 走 `expandSelfAssoc`） | **5/5 全红**：M1 `61/64`（`N25`/`N30`/`N34` 缺 `E0114`）、M2 `55/64`（`P11`～`P15`/`P17`～`P20` 多 `E0114`）、M3 `63/64`（`N32` 缺 `E0114`）、M4 `60/64`（`N33` 缺 `E0114`、`P18`～`P20` 多 `E0114`）、**M5 `61/64`（`P18`/`P19`/`P20` 多 `E0114`）** |
