# 任务日志：T-20261119-d217-assoc-const-arg

- **任务：** `T-20261119-d217-assoc-const-arg`（关联常量当常量泛型实参时 typeid 相撞，台账 `D217`；同类扫描共享兜底键；核对上一单日志欠账）
- **分支 / 起点：** `fix-1118` @ `fb8818b5`
- **执行者：** `antigravity-noen`
- **提交：** `18ab57b4`（`feat(compiler)`）
- **状态：** 自检通过，待独立验收

---

## 1. 根因定位（两层 + `dictCode` 发射层）

1. **后端求不出固有 `impl` 上的关联常量：**
   - `compiler/src/backend/js/gen.ts:524-530` 的 `this.consts` 只登记了写在 `StructDecl` 体内的 `ConstDecl`；
   - 写在 `impl Lim { pub const A: i64 = 6 }` 内的关联常量（`gen.ts:571-574`）只放进了 `this.implConstList`（未进 `this.consts`，避免与 `emitImplConst` 重复发射），而 `evalConstExpr`（`:1010-1031`）只查 `this.consts`，导致 `Lim.A` / `Lim.B` / `Lim.MAX` 全部返回 `null`。
   - 此外，`dictCode`（`gen.ts:3367`）对 `TypeConstArg` 直接调 `this.gp(t.expr)`，把 `Lim.MAX` 中的 `Lim` 当作运行期变量名求值，报 `unrunnable: 未定义的名字 Lim`。
2. **`sema/type_id.ts` 共享兜底键 `"const"` 致不同类型 `typeid` 相撞：**
   - `canonicalTypeParts`（`type_id.ts:677-681`）对 `evalConstTypeQuery` 返回 `null` 且非 `LiteralExpr` 的 `TypeConstArg` 统一返回 `{ pkgModKey: "builtin", canonicalKey: "const" }`；
   - 因此 `Gn<Lim.A>` 与 `Gn<Lim.B>` 均产出 `Gn<const>`，导致 `typeid<Gn<Lim.A>>() == typeid<Gn<Lim.B>>()`（错值）且类型集候选合并为一个 `Gn<?>`。

---

## 2. 同类扫描：共享兜底键全盘点

| 位置 | 原兜底值 | 是否会碰撞不同类型 | 处置 |
| :--- | :--- | :-: | :--- |
| `sema/type_id.ts:690` `canonicalTypeParts` (`TypeConstArg`) | `"const"` | **会**（不同求不出值的常量实参 `typeid` 相同、类型集候选合并） | **改为失败关闭：** 抛 `UnresolvedConstArgError`；检查器 `check.ts:606` / `ctfe.ts:194` 捕获报 `E0344`，后端 `gen.ts` 捕获发 `Unrunnable` |
| `sema/type_id.ts:447` `layoutInstKey` (`TypeConstArg` / `TypeArray`) | `"TypeConstArg"` / `"?"` | **会**（同一递归栈中不同常量实参被误判为无限递归，导致 `evalLayout` 误返 `null`） | **已修：** 传入 `ctx`，按 `evalConstTypeQuery` / `evalArrayLen` 求值；求不出时附带源位置 `${startLine}:${startCol}` 避免不同位点碰撞 |
| `backend/js/gen.ts:202,228` `tsDictKeyOf` (`TypeConstArg` / `default`) | `"?"` | **会**（两个不可求值候选产出同一 `"Gn<?>"`） | **改为失败关闭：** 抛 `UnresolvedConstArgError`，`getTypeParamCandidates` 捕获返回 `null` 使下游发 `Unrunnable` |
| `runtime/jrt.ts:1671,1688` `dictName` / `dictOfArr` | `"?"` | **会**（无名 `TypeDict` 或非法实参拼出共享 `"Gn<?>"`） | **改为失败关闭：** 抛 `Unrunnable` |
| `verify/decl_check/context.ts:303` `tyNoteKey` (`TypeConstArg`) | `C:${t.expr.kind}` | **不会影响类型身份/运行期**（仅用于 `recordCallInst` 与 `E36` `typeOf` 冲突审计，且输入已先经 `normalizeTy` 归一为字面量） | 不改 |

---

## 3. G2 先红后绿、G3 实施与修法性质

### 3.1 G2 跑红（基准 `fb8818b5`）
- 新增 `compiler/tests/spec_corpus/E0515/E0515-P15/`（合并覆盖 `s16`、`s17`、`s17b`、`s18`：`sizeof<Gn<Lim.MAX>>() == 6`、`typeid<Gn<Lim.MAX>>() == typeid<Gn<6>>()`、`typeid<Gn<Lim.A>>() != typeid<Gn<Lim.B>>()`、`T: Gn<Lim.A> | Gn<Lim.B>` 的 `sizeof<T>()` 断言 `2` 与 `3`）：基线跑红 `✗ good：unrunnable good：sizeof 目标无静态布局`。
- 新增反例 `compiler/tests/spec_corpus/E0344/E0344-N5.jn`（`typeid<Gn<(1 / 0)>>()`，`expect: E0344`）。
- 新增 `compiler/tests/runtime/exec_tests.ts` 第 83 项（直接断言 `canonicalTypeParts`、`tsDictKeyOf` 抛 `UnresolvedConstArgError`，`jrt.dictOfInst` 非法实参抛 `Unrunnable`，`layoutInstKey` 不碰撞）。

### 3.2 G3 改动（提交 `18ab57b4`）与路径一致性说明
- **后端关联常量求值：** `gen.ts:evalConstExpr` 在 `FieldExpr` 分支查完 `this.consts` 后，按唯一属主名查 `this.implConstList`（仅非泛型固有 `impl`），复用 `this.evalConstExpr(ic.decl.value, seen)`；`dictCode` 对 `TypeConstArg` 优先用 `this.evalConstExpr` 直接发 `rt.int(${cv}n, "isize")`。
  - **两端路径说明：** 检查器走 `decl_check/ctfe.ts:evalConstVal`（`FieldExpr` → `${host}.${e.name}` 查 `idx.constDecls`），后端走 `gen.ts:evalConstExpr`（`FieldExpr` → 查 `this.consts` 与 `this.implConstList`）。二者都从同一 Core AST 的 `ConstDecl.value` 做精确 `BigInt` 整数算术求值，对所有非泛型固有 `impl` 关联常量结论完全一致。
- **失败关闭：**
  - 检查器：`check.ts:606`、`ctfe.ts:194` 捕获 `UnresolvedConstArgError` 报 `E0344`（若 `checkConstGenericArg` 已在同行报 `E0344` 则不叠报）；`decl_rules.ts:369` 跳过不可求值项。
  - 后端：`gen.ts` 所有 `evalTypeId` / `canonicalTypeParts` / `tsDictKeyOf` 消费点捕获 `UnresolvedConstArgError` 转为 `Unrunnable`（选择 `Unrunnable` 而非内部错误，保证 `ref_exec`/`fuzz` 跑被拒反例时照常归入未验证，不崩进程）。

### 3.3 修法性质表

| 改动点 | 性质 | 说明 |
| :--- | :--- | :--- |
| `gen.ts` `evalConstExpr` 支持 `implConstList` 关联常量 + `dictCode` 优先编译期求值 | **根本解决** | 补全固有 `impl` 关联常量的后端 CTFE 求值与常量实参发射 |
| `type_id.ts` `canonicalTypeParts` 抛 `UnresolvedConstArgError` + 检查器/后端失败关闭 | **根本解决** | 彻底消除共享兜底键 `"const"` 导致的 `typeid` 错值碰撞 |
| `type_id.ts` `layoutInstKey`、`gen.ts` `tsDictKeyOf`、`jrt.ts` `dictName`/`dictOfArr` 去共享兜底键 | **根本解决** | 同类扫描全部收口，消除共享 `"?"` / `"TypeConstArg"` 碰撞面 |

### 3.4 上一单（`T-20261119-typeset-const-minors`）日志欠账核对
- 交接单第 5 项要求的上一单日志补记（`D214` 返工判定位置 `resolver.ts:resolveTypeArgAsConstExpr`、三方读法、提交号 `9fb7fcb4`，以及 §1.2 `D213` `fn` 返回类型改引 `next/00` 第 628/636 行文法）已由本线在提交 `ec962d11` 中完整写入 `docs/log/tasks/T-20261119-typeset-const-minors.md`（§1.2 与 §5）、交接汇总及台账；本次核对确认齐全，无遗漏。

---

## 4. G4 导出副本全量验证（`git archive 18ab57b4` vs 基线 `fb8818b5`）

以下全部数字均为提交态 `18ab57b4` 导出副本上的实测值：

1. **`node tools/regress.ts --full`：** **39 / 39** + `E16x`（1732 条 × 5 遍差异 0）全部通过（总耗时 98.2s）：
   - `E1` grammar-check ✅；`E16` spec_corpus ✅（1676/1676）；`E19` typecheck ✅（tsc 0 错）；`E20` exec_tests ✅（83 passed）；`E23` ref_exec ✅（健全性缺陷 0/0）；`E24` fuzz ✅（健全性缺陷 0/0）；`E39` ✅（71 格，不符 0）。
   - 留出探针 `s16_assoc_const`、`s17_assoc_const_typeid`、`s17b_assoc_const_typeid_collide`、`s18_assoc_const_typeset` 全部 `run --fn good` **pass**。
2. **`node tools/regress.ts --catalog`：** 出处 309 / 清单 309，一致。
3. **新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 20261205 --show 0`）：**
   - 种子 1633；变异体 2359（跳过 641）；参考执行累计 215982 步；R5b = **0**；
   - 差分：接受 390（干净 287，未验证 103，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 1969。
4. **`patch_census.py`（7 列全报，`18ab57b4` vs `fb8818b5`）：**
   - 全部 7 列均为 **+0**（总计 `S 51 / F 22 / T 6 / R 271 / W 104 / K 36 / G 9`）。
5. **全仓 `impact_scan.ts`（`fb8818b5` vs `18ab57b4`）：**
   - 当前树 3791 个；可比 3787 个；只在当前有 4 个（本单新增语料）；只在基准有 0；内容不同 0；
   - 结果：**相同 3787；新增拒绝 0；新增接受 0；其他诊断变化 0**（`library/`、`benchmarks/`、既有语料全部零变化）。
6. **撤回变异验证（4 刀均在临时 `git archive 18ab57b4` 副本上执行，全部变红）：**
   - **M1（`gen.ts` 禁用 `implConstList` 查找）：** `E0515-P15` 红（`unrunnable: sizeof 目标无静态布局`）；
   - **M2（`type_id.ts` `canonicalTypeParts` 恢复 `"const"`）：** `exec_tests.ts` 第 83 项红（`Missing expected exception (UnresolvedConstArgError)`）；
   - **M3（`gen.ts` `tsDictKeyOf` 恢复 `"?"`）：** `exec_tests.ts` 第 83 项红（`Missing expected exception (UnresolvedConstArgError)`）；
   - **M4（`jrt.ts` `dictName` 恢复 `"?"`）：** `exec_tests.ts` 第 83 项红（`Missing expected exception (Unrunnable)`）。

---

## 5. G5 交接

- **状态：** **自检通过，待独立验收**（下一棒：`claude-acceptance`）。
- **已更新文档：** 本日志、交接单 [`docs/handoff/T-20261119-d217-assoc-const-arg.md`](../handoff/T-20261119-d217-assoc-const-arg.md)（文末“完成情况汇总”）、台账 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)（`D217` 改为“已修，待独立验收”）。
- **未触碰工作区既有修改：** `jenny.code-workspace` 保持原样未暂存；未推送远端。

---

## 6. 返工记录（2026-11-19，基线 `75a1e36b` → 提交 `3c570597`）

### 6.1 根因核实

1. **依赖模块关联常量（`s20`～`s20d`）：**
   - `compiler/src/resolve/resolver.ts` 的 `assocConstNames` 原先只扫描 `[...blueprints, file]` 且按裸属主名索引，未扫描 `loaded`（已装载依赖模块，如 `case.a` 的合并 AST）。结果依赖模块上的 `Lim.A` / `Lim.B`（成员导入）与 `a.Lim.A` / `a.Lim.B`（模块限定）都未被 `resolveTypeArgAsConstExpr` 归一为 `TypeConstArg`，仍留作两段/三段 `TypeName`。
   - 随后 `checkTypeName` 未拦截类型实参位上多余尾段的 `TypeName`，`stampTypeName` 把 `Lim.A` 与 `Lim.B` 均打上 `declKey = "case.a::Lim", declSegs = 1`；`bounds.ts` 的 `checkConstGenericArg` 又因 `idx.constDecls.has("Lim.A")` 放行；最终 `type_id.ts` 的 `canonicalTypeParts` 只看 `declKey` 而忽略尾段 `.A`/`.B`，导致 `typeid<Gn<Lim.A>>() == typeid<Gn<Lim.B>>()` 相撞。
   - 后端 `gen.ts` 的 `evalConstExpr` 在 `FieldExpr` 分支此前要求 `e.target.kind === "IdentExpr"`，未复用 `this.staticOwnerOf(e.target)`，导致模块限定关联常量 `a.Lim.A` 无法求值。
2. **类型实参位未识别多段 `TypeName` 未失败关闭（`Gn<Lim.NOPE>`）：**
   - `resolver.ts` 的 `checkTypeName` 仅检查 `head` 是否可见以及模块路径本身，对“类型实参位两段及以上 `TypeName`（如 `Lim.NOPE`、`a.Lim.NOPE`）既不是类型也不是已知关联常量”的情形未报错，反而把 `declKey` 盖到属主类型上。
3. **关联常量链致后端崩溃（`s21`、`s21b`）与同类 `Unsupported` 逃逸扫描：**
   - `gen.ts` 主发射流程原先在 `checkDeclRules` 就地定型循环**之前**就调用了 `emitConst` 与 `emitImplConst`，且 `implConstJs` 边发射边登记，导致 `pub const B: i64 = Lim.A * 2` 发射时 `Lim.A` 尚未拿到 `e.inst.call.implId`，落入普通标识符路径抛出 `Unsupported("未定义的名字 Lim")`。
   - 同时 `emitImplConst` 缺少 `catch (e) { if (!(e instanceof Unsupported)) throw e; ... }`，未捕获的 `Unsupported` 直接逃逸导致进程崩溃。
   - **后端未捕获 `Unsupported` 同类扫描（`gen.ts` 全部顶层发射入口）：**
     | 入口 | 是否调 `gv`/`gp` | 是否捕获 `Unsupported` | 结论 |
     | :--- | :---: | :---: | :--- |
     | `emitType` / `emitEnum` / `emitError` | 否 | 不适用（不抛 `Unsupported`） | 安全 |
     | `emitConst` | 是 | ✅（`:1159` 转 `J.Unrunnable` 桩） | 安全 |
     | `emitImplConst` | 是 | ❌ **缺失（本单补齐）** | **已修（转 `J.Unrunnable` 桩并回滚缓冲）** |
     | `emitFn` / `emitImpl` / `emitTest` | 是 | ✅（`:1491` 转 `J.Unrunnable` 桩） | 安全 |
     | `emitAssert` | 是 | ✅（`:1889` 转 `J.Unrunnable` 桩） | 安全 |

### 6.2 改动与修法性质（全部根本解决）

1. **`compiler/src/resolve/resolver.ts`（根本解决）：**
   - `assocConstNames` 升级为 `assocConstByKey`（按属主类型 `declKey` 索引），统一收集 `[...blueprints, file]` 与 `loaded` 中 `StructDecl` 及非泛型固有 `ImplDecl` 上的可见关联常量（依赖模块校验 `pub` / 同包 `pub(pkg)`）。
   - `resolveTypeArgAsConstExpr`（`D214` 单一判定点）统一支持本模块、成员导入（`Lim.A`）与模块限定（`a.Lim.A`）的关联常量。
   - `walkTypeArgList` 向 `checkTypeName(..., inTypeArg = true)` 传参；类型实参位两段及以上 `TypeName` 未解析为常量且落在具体类型/值/带尾段模块类型上时，立即报 `E0347`（选现有未知名字诊断，且因 `diagCount > d0` 不再盖 `declKey`）。
2. **`compiler/src/verify/decl_check/bounds.ts`（根本解决）：**
   - `checkConstGenericArg` 兜底报 `E0344` 前检查 `errReportedAt(dc, span)`，避免在 `resolver` 已报 `E0347` 的同一位置连带重复报 `E0344`。
3. **`compiler/src/sema/type_id.ts`（根本解决，纵深防御）：**
   - `canonicalTypeParts` 在 `TypeName` 分支增加 `t.declKey !== undefined && t.declSegs !== undefined && t.declSegs < t.path.length` 守卫，直接抛 `UnresolvedConstArgError`，杜绝静默丢弃尾段导致 `typeid` 相撞。
4. **`compiler/src/backend/js/gen.ts`（根本解决）：**
   - 将未定型输入的 `checkDeclRules` 定型循环提前到 `emitConst` / `emitImplConst` 之前，并先预登记全部 `implConstJs` 名称，再发射顶层常量与 impl 常量。
   - `evalConstExpr` 复用 `staticOwnerOf(e.target)` 支持模块限定关联常量 `a.Lim.A`，并在递归求值后 `finally { seen.delete(key) }` 防 DAG 引用误判循环。
   - `emitImplConst` 补齐 `Unsupported` 捕获与行缓冲回滚，转为 `J.Unrunnable` 桩，不再崩溃进程。
5. **用例（先红后绿）：**
   - 新增 [`E0515-P16/`](../../../compiler/tests/spec_corpus/E0515/E0515-P16/)（覆盖 `s20`/`s20b`/`s20c`/`s20d` 与模块限定 `a.Lim.A`/`a.Lim.B`，`mode: run` 断言具体值）、[`E0515-P17.jn`](../../../compiler/tests/spec_corpus/E0515/E0515-P17.jn)（覆盖 `s21`/`s21b`，断言 `Lim.B == 8`、`sizeof` 与 `typeid`）、[`E0347-N43.jn`](../../../compiler/tests/spec_corpus/E0347/E0347-N43.jn)（`Gn<Lim.NOPE>` 报 `E0347`）以及 `exec_tests.ts` 第 83 项追加尾段 `TypeName` 抛 `UnresolvedConstArgError` 断言。
   - G2 红测（基线 `75a1e36b`）：`E0515-P16` 6 错（`E0340`/`E0345`/`E0344`）；`E0515-P17` 进程崩溃（`Unsupported: 未定义的名字 Lim`）；`E0347-N43` 未报 `E0347`（仅误当 `Lim` 报 `E0344`）。
   - G3 绿测（`3c570597`）：上述 3 条语料与 6 个留出探针（`s20`、`s20b`、`s20c`、`s20d`、`s21`、`s21b`）全部 `check` 零诊断且 `run --fn good` **pass**。

### 6.3 G4 导出副本全量验证（`git archive 3c570597` vs 基线 `75a1e36b`）

1. **`node compiler/tools/regress.ts --full`：** **39 / 39** + `E16x`（1735 条 × 5 遍差异 **0**，总耗时 99.5s；`E16` 1679/1679，`E19` tsc 0 错，`E20` 83 passed，`E23` 0/0，`E24` 0/0，`E39` 71/71）。
2. **`node compiler/tools/regress.ts --catalog`：** 出处 309 / 清单 309，一致。
3. **新种子差分模糊（`node compiler/tools/fuzz.ts --n 3000 --seed 20261207 --show 0`）：**
   - 种子 1637；变异体 2401（跳过 599）；参考执行累计 426525 步；R5b = **0**；
   - 差分：接受 397（干净 289，未验证 108，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 2004。
4. **`patch_census.py`（`3c570597` vs `75a1e36b`）：** 全部 7 列均为 **+0**（总计 `S 51 / F 22 / T 6 / R 271 / W 104 / K 36 / G 9`）。
5. **全仓 `impact_scan.ts`（`75a1e36b` vs `3c570597`）：**
   - 可比 3808 个：相同 3805，新增拒绝 **0**，新增接受 **2**（`s20`、`s20d` 留出探针转绿），其他诊断变化 **1**（`s22_generic_impl_assoc.jn` 从 `E0340` 提前失败关闭为 `E0347`）；`library/`、`benchmarks/`、既有语料全部 **0 变化**。
6. **撤回变异验证（3 刀均在临时 `git archive 3c570597` 副本上执行，全部变红）：**
   - **R1（`resolver.ts` 禁用 `loaded` 关联常量收集）：** `E0515-P16` 红（10 错：`E0347` + `E0345`）；
   - **R2（`resolver.ts` `walkTypeArgList` 关闭 `inTypeArg = true`）：** `E0347-N43` 红（不再报 `E0347`，落回 `E0344`）；
   - **R3（`gen.ts` 跳过 `emitImplConst` 前的就地定型）：** `E0515-P17` 红（`unrunnable: 未定义的名字 Lim`，且 `emitImplConst` 捕获 `Unsupported` 未崩溃）。

### 6.4 返工交接

- **状态：** **自检通过，待独立验收**（下一棒：`claude-acceptance`，未推送）。
