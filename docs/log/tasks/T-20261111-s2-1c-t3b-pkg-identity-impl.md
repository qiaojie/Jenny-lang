# T-20261111-s2-1c-t3b-pkg-identity-impl：包身份键（台账 `D60`）

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收；**回归 `E24`（差分模糊，种子 1）红 1 条——与本任务无关的既有检查器缺陷，待用户裁定怎么处理（见“需要用户裁定”）**
- **来源：** [交接文档](../../handoff/T-20261111-s2-1c-t3b-pkg-identity-impl.md)；[设计卡 v2.2](../../plan/archive/s2_1c_t3_pkg_identity_design.md)（`R1`～`R5` 用户已裁定）
- **分支和起点：** `S2.1c`，`697f493`（T4 第 2 轮验收通过之后）。开工条件：设计卡评审 ✅、裁定 5/5 ✅、T4 ✅（`697f493`）、T5 已合入 ✅
- **提交：** `e45cf1f`（`feat(compiler)`，含规范回填）；本日志与交接汇总另一次 `docs(tasks)`

## 1. G0：开工核对（设计卡基准 `d1bc7799` → `697f493`）

按交接要求重新 grep，差异如下；没有改变设计结论的，没有停下来问。

| 设计卡的断言 | 现状（`697f493`） | 处理 |
| :-- | :-- | :-- |
| `LoadedPackage.byPath`、`depDirs` 在 `package.ts` L77、L546、L589… | 行号漂移；另有 `effect_inferencer.inferSingle` 手造的假 `LoadedPackage` 也带 `byPath` | 全部删除/改写；假包改带 `catalogs`、`moduleByKey` |
| `type_wellformed.ts` L109–L144 有 `assertTypeKeys`（`FC-5` ②） | **不在那里**：`assertTypeKeys` 在 `resolve/resolver.ts`，且只查“有没有键”，不查格式 | `FC-5` ② 的格式断言放进 `resolver.ts` 末尾的 `scan`（见 §4） |
| `unitHasUnloadedImport`（T2）按裸模块路径判断 | 存在，`skip_gate.ts:88` | 改为 `resolveImportInPkg`（`FC-6`） |
| `sema/check.ts` 的 `withSkipsMuted` 包裹依赖流摘要（T2） | 存在 | 保留，并改成与被检单元共用名字表 |
| `D66` 探针（T5）`d66_dep_assoc`、`d66_pkg_assoc` | 存在，E9 通过 | 沿用 |
| `hostNameOf`（`C2`）、`opaquePath`（`C3`） | 存在，`r.member.modPath` 各 1 处 | 改 `modKey` |
| 设计卡未列：`stampPackage` 之外的 `ModulePaths` 调用方 | `tools/skip_gate.ts`（`PackageInfo`）、`resolver.stampTypes` | 一并改成 `PackageScope` |
| 设计卡未列：隐式装载 | 旧 `scanEdges` 对“根目录下有 `Tapestry.toml` / `pkg.jni` / `mod.jni` 的同名目录”隐式 `loadPkgDir`，未声明也能 `import` | 删除（`FC-1` 的直接后果）；语料与单测无一依赖，全绿 |
| 设计卡未列：隐式 `byPath` 键的写法 | 旧 `registerModule` 同时登记头路径、`<包名>.<干>`、根包的裸干名、`[modules]` 键及 `<包名>.<键>` | 在每包 `ownByModPath` / `submodules` 里照原样登记，兼容既有写法 |

**R3 要求先实测的“错误码散列串”现行用什么：** `jrt.errorCode64(t, v)` 散列的是 `defineError` 登记的**唯一名**——不重名的错误类型就是声明名（如 `Err`），同名异源时是 `名字~模块`（模块里的 `.` 换成 `·`），代码注释写明“`pkg.mod` 限定名属 C ABI 层，此处不建模”。键里并入 `pkg_id` 之后，重名时的唯一名会带包标识，所以改成：登记时另给 `codeName`（`名字~<归一后的包级模块键>`，本地路径包用相对入口包根的路径，`std` 原样），`jrt` 只在有 `codeName` 时用它；不重名的照旧散列声明名，码值不变。

## 2. 修复表（根因 → 同类路径全集 → 修法 → 性质）

| 子问题 | 同类路径全集（逐条已验证） | 修法 | 修法性质 | 用例 |
| :-- | :-- | :-- | :-- | :-- |
| **(a1)** 模块键无 `pkg_id` | `moduleKeyOf`、`modKeyIn`、`declKeyOf`、`ModuleMember.modKey`、装载器 `LoadedModule`、被检文件与配对蓝图、`stampInputs`（gen 输入）、`effect_inferencer.inferSingle` 假包 | `Core.ModuleFile` 带 `pkgId` / `pkgModKey`（`NON_CHILD_KEYS`），唯一写入点 `stampModuleIdentity`（重复盖章异值抛内部错误）；`pkgModKeyOf` / `splitDeclKey` / `splitPkgModKey` 在 `core/ast.ts` | **根本**：身份随节点走，没有平行裸路径表 | `P1b`、`P1d`、组 1 |
| **(a2)** 全局 `byPath` 首包覆盖 | `package.ts` 构边、`declOwner`、`ModulePaths.byPath`、`facadeExports` 的路径字符串比对 | `LoadedPackage.catalogs`（每包 `PkgCatalog`）+ `moduleByKey`；`byPath` 与全局 `depDirs` 删除；`facadeExports` 改按模块节点比 | **根本** | `P5`、`E0513-N2` |
| **(a3)** `typeid` 硬编码 `<main>::` | `canonicalTypeParts`；`hashModKey`；`TypeQueryContext.pkgRootId`（decl_check、gen）；`typeQuery` 的叶子字典（`dictOf` 只给登记名，补回键）与复合字典的内层；`dictTmpl` | R3 选项 B：本地路径包标识换成相对入口包根的路径（入口 `path:.`）；叶子 / 内层字典按“唯一名 → 声明键”补键；`dictTmpl` 保留 `declKey`；运行期查询绑定本次生成的名字表 | **根本** | 组 2、`R3 typeid`、`C4 Vec` |
| **(a4)** `jenny run` 丢包图 | `cmdRun`、`generateJs` / `load`、`stampInputs`、`ref_exec`、`spec_corpus` 执行门禁；驱动按名造值（同名类型） | `load(inputs, budget, pkg)`；`stampInputIdentity` 按文件路径把输入对上 `LoadedModule`；`run.dependencyInputs` 供工具与 `jenny run` 同装载；驱动按唯一名造值（`driverTypeName`、`collectDecls`） | **根本** | 组 1、`P1b` |
| **(b1)(b2)** 依赖目录 / 别名全局共享 | 传递依赖泄漏、菱形局部别名冲突、绕过局部别名、已装载依赖降级成 `unloaded`、`import c` 别名的“有没有包”判定 | `resolveImportInPkg`（三支互斥：`std` / 本包 `[dependencies]` 别名 / 本包模块）装载器、`ModulePaths`、`skip_gate` 共用；`packageLoaded` 对“未声明根名”返回否（`import c` 别名走原路） | **根本** | `P1a_bogus`、`P3a`、`P3c`、组 8 |
| **(b3)** `FlowImpl` 按裸名建表 | 自由函数的签名表 / 摘要键、`a.mk()` 模块限定调用（`opaquePath`）、依赖流摘要与被检单元的名字表 | 自由函数按唯一名登记（`registerSig` / `pushFn`）；`opaquePath` 对函数成员换唯一名；依赖流摘要与被检单元用同一文件集建名字表（`nameFiles`、`pkgLabels`）；去掉 `shortMod.k`、`dep.module.k` 别名键 | **根本**（键由声明身份决定，不由调用处拼写决定） | 组 4、`E0207-N30` |
| **(c1)** 同包重复 `module` / `[modules]` 重复键 / 配对头 | `parseToml`（`[modules]`、`[dependencies]` 重复键、同文件）、`registerModule`（头路径重复）、`parsePairedModule`（配对头）、`[modules]` 键 vs 头、别名 vs 本包名、`std` 保留名两种、依赖路径无效 | 清单与登记处硬报 `E0514` / `E0501`（R1 选项 A），诊断并入 `manifestDiags` | **根本** | `P4a/b/c`、`E0501-N3～N5`、`E0514-N2～N6` |
| 连带：诊断显示 | `fullForm`、`displayName`、`installNameTable`（同名异源的唯一名）、`pkgLabelsFor` | 唯一名不含包身份；两个包在同一模块路径下同名才加包标签（入口包 `[dependencies]` 别名 > `[package].name` > 目录基名）；`displayName` 不泄漏本机路径 | **根本** | 组 1 反例 |
| 连带：效果推导 | `@tls` 静态变量按裸名记（跨包同名误染） | 按 `declKey` 记、按 `IdentExpr.declKey` 查 | **根本** | 组 3 |
| 连带：JS 名 | `ident` 非单射 | 逐字符可逆转义 + `claimJs` 重名断言（`FC-8`） | **根本** | `FC-8` 探针 |

**修法性质汇总：** 根本 9 项，补丁 0，临时措施 0。

## 3. 防线 `FC-1`～`FC-8` 落地位置（`文件:行号`，`e45cf1f`）

| 防线 | 落地 |
| :-- | :-- |
| `FC-1` 有清单的包不得把未声明根名放行为 `unloaded` | `module/package.ts:679`（`resolveImportInPkg`）、`:708`（兜底 `missing` 带 `undeclaredRoot`）；`resolve/module_paths.ts:161`（`packageLoaded`）；非入口模块的导入由 `checkModuleGraph`（`package.ts:1278`）报 `E0347`，入口模块的由名字解析报 |
| `FC-2` 声明了本地 `path` 的依赖不得降级 | `package.ts:872`（路径不存在 `E0514`，且 `import` 它同样 `E0347`） |
| `FC-3` 跨包模块可见性先于成员查找 | 沿用 `checkModuleGraph` 的两级判定（`package.ts:1398`，按解析到的模块节点比，不再比路径字符串）；目标模块能解析，所以不级联 `E0347`（`E0504-N1～N3` 通过） |
| `FC-4` 同包唯一性与别名互斥 | `package.ts:335`（`[modules]` 重复键）、`:342`（两键同一文件）、`:357/:368`（`[dependencies]` 重复键）、`:910`（别名撞本包名 / 模块首段）、`:858`（`std` 绑到别的目录）、`:936`（用户包 `module std.*`）、`:569`（配对头不一致）、`:774`（同包重复 `module` 路径）、`:896`（`[modules]` 头不一致） |
| `FC-5` 盖章幂等断言与键格式断言 | `core/ast.ts:210`（`stampModuleIdentity` 异值抛错）；`resolve/resolver.ts:787`（有包的单元里已装载类型键必含 `::`）。**偏差：** 设计卡写在 `type_wellformed.ts`，实际 `assertTypeKeys` 在 `resolver.ts`，放在它的同一次遍历里 |
| `FC-6` `skip_gate` 全口径包作用域 | `tools/skip_gate.ts:54`（`externalOnLoadedModule`）、`:88`（`unitHasUnloadedImport`） |
| `FC-7` 孤儿规则精确 `PkgId` | `package.ts:1063`（`declOwner` 只查 `moduleByKey`）、`:1102`、`:1117`（按 `pkgId` 比） |
| `FC-8` JS 名单射与重名断言 | `backend/js/gen.ts:188`（`ident`）、`:860`（`claimJs`） |

`C1`～`C6`：`module_paths.ts:29/309`、`decl_check.ts:6026`、`borrow_cfg/build.ts:220`、`gen.ts:91`（`dictTmpl`）与 `:381`（叶子 / 内层字典补键）、`type_id.ts:778/791`、`package.ts:1063`。其余：`mintPkgId` `package.ts:527`；`scopeForPkg` `stamp_package.ts:22`；被检文件盖章 `sema/check.ts:84`；`displayName` `type_names.ts:56`；`@tls` `effect_inferencer.ts:214`；`jrt.errorCode64` `runtime/jrt.ts:4013`。

## 4. 与设计卡不同处、需要说明的取舍

1. **`FC-5` ② 位置**：见上，设计卡写错了文件。
2. **`dictTmpl` 保留 `declKey` 无法被单独撤回变异检出**：同一件事还有第二道——`typeQuery` 按“唯一名 → 声明键”给叶子和内层字典补键（`dictOf` 本来就只给登记名，必须补）。两道都留，撤回 `dictTmpl` 一道时所有用例仍绿（M9），撤回补键一道则红（M7）。没有跳过任何设计卡的防线。
3. **工具装载变更（设计卡没列）**：`ref_exec`（E23）、`spec_corpus` 执行门禁此前不装载依赖包，带依赖包的正例里依赖函数是未初始化的槽，E23 把它报成内存缺陷。改为与 `jenny run` 同装载（`run.dependencyInputs`）；驱动按唯一名造值（否则 `E0345-P18` 里本地 `Msg` 与 `lib.a.Msg` 同名时造错值）。`fuzz` 不以带路径依赖的目录单元作种子（变异体是内存单元，不带包）。
4. **E0501 / E0514 的新增触发**已回填 `next/08`，`diag-sync` 幂等、`diag-check` 126 码一致。
5. **T29 夹具**按 R1 选项 A 更正为 `module spoof.api`。
6. **`E0504` 仍由 `checkModuleGraph` 判**（设计 §2.3 把它写在解析函数里，实际两级可见性——`vis` 或门面 `pub import`——本来就在图检查里，解析函数只负责找到模块）。

## 5. 验证

**G2 先红（改动前 `697f493` 导出副本 + 新用例）：**
- `tests/sema/pkg_identity_tests.ts`（33 个探针，含 §1.2 的 `P1a_bogus`/`P1b`/`P1d`/`P3a`/`P3c`/`P4a`/`P4b`/`P4c`/`P5` 与 §6.2 八组控制组 / 碰撞组配对）：**32 红、1 绿**（绿的是 `P3a` 对照组，本来就该绿）。
- 语料 +24 条：746 条，run 659/682，**23 红**（`E0207-N30` 在旧实现下恰好报同码，不算红）。

**G4 提交态（`e45cf1f` 导出副本）：** `regress --full` **35/36**（`cross-check`：746 条 × 3 方式差异 0，135.7 秒；总 291.3 秒）；`--catalog` 309 = 309。基线（`697f493`）为 36/36、722 条、236.1 秒。唯一红是 `E24`，见下。`tsc` 0 错误。

**fuzz：** 新种子 `20261211`，`--n 3000`：接受 523（干净 369、未验证 154），缺陷 **0 / 0**。

**撤回变异（导出副本，每刀单独做，还原后 0 红）：**

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| M1 | `FC-1`（未声明根名放行为 `unloaded`） | E16 红 3（`E0347-N32`、`N33`、`E0514-N6`），探针红 3，E23 红 |
| M2 | `FC-7`（`declOwner` 按裸模块路径查） | E16 红 3（`E0513-N2`、`E0204-N10`、`P9`），探针红 2 |
| M3 | 键里不带 `pkg_id`（`keyOfMember`） | E16 红 66，探针红 18，`type_identity` 红 7，`flow_summary` 红 2，E23 红 |
| M4 | 装载器模块键不带 `pkg_id` | E16 红 115，探针红 22，`type_identity` 红 8，`flow_summary` 红 5，E23 红 |
| M5 | 依赖流摘要不共用名字表 | E16 红 1（`E0207-P15`），探针红 2 |
| M6 | `ident` 回到非单射写法 | 探针红 1（`FC-8`） |
| M7 | `typeQuery` 不补键 | E16 红 1（`E0345-P40`），探针红 3 |
| M8 | `FC-4` 同包重复 `module` | E16 红 1（`E0501-N3`），探针红 1 |
| M9 | `dictTmpl` 不保留 `declKey` | 全绿（被 M7 的补键兜住，见 §4.2） |

**补丁指标**（`patch_census.py`）：S 47、F 21、T 6、R 263、W 99、K 34、G 9，**七项与基线全部相同**（中途 R 曾 +3，是我写的注释里带了 `R3` / `R4`，改成自足的文字）。

**`skip()` 四类（`skip_gate --census`，830 单元、接受 268）：** reported 46 / 1、gated 35 / 1、external 121 / 77、capability 59 / 0。与 T4 返工时（806 单元）相比：单元 +24，external 全部单元 111 → 121（+10，来自新增单元，**未逐条对账**），被接受单元里 external 77、capability **0** 不变。`E34` 通过。

## 6. 需要用户裁定

**`E24`（`fuzz.ts --n 1000 --seed 1`）红 1 条，不是本任务引入。** 语料增加 24 条后种子流变了，撞出一个既有缺陷：

```
fn id<T>(x: T) -> T { return true }      // check 零诊断通过；jrt：boolean 不能定型为 i64（illtyped）
```

泛型函数返回类型是形参 `T` 时，`return true` / `return 1` / `return "s"` 都被接受（`val y: T = true` 也是）。在 `697f493` 上同样零诊断（已实测），所以是检查器既有的类型缺口，台账未登记。选项：① 登记为新台账项，E24 红先带着，由后续切片修；② 本任务顺手修（改动在 `decl_check` 的字面量兼容判定，超出 `D60` 范围）；③ 把 `E24` 的回归种子换一个。我倾向 ①，但按“拍板前不改”的原则等你定。

## 7. 没做 / 交接

- 台账 `D60` 的关闭条件：成对探针、先红、撤回变异、`regress --full`（`E24` 例外）、补丁指标已满足，待验收线核对。
- 方法摘要键（`implId#方法名`）里仍含类型唯一名，跨构建一致靠“依赖流摘要与被检单元共用同一张名字表”这个不变量（M5 覆盖），不是由声明键直接决定。
- 隐式装载（同名目录无声明也能 `import`）已删除，属行为变化；语料 / 单测无一依赖，但外部工程若依赖它会得到 `E0347`。
- 下一步交 `claude-acceptance` 验收。
