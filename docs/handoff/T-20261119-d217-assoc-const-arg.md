# T-20261119-d217-assoc-const-arg：关联常量当常量泛型实参时 typeid 相撞（D217）

- **来自 / 交给：** claude-acceptance → 待用户指派（用户 2026-11-19 定：写单，排在 P-31 `P31-1` 之前）
- **分支和起点：** 分支 `fix-1118`，起点 `fe7bfe58` 或之后的最新提交，写进日志。
  - 不另拉分支，不直接提交在 `develop` 上，不改写已有提交。
- **必读：**
  - 台账 `D217`；
  - [类型集与常量实参小单验收报告](../tests/2026-11-19_typeset_const_acceptance.md) §6；
  - next/00 第 653 行（`<…>` 里的单名、点分常量由 TypeExpr 分支承载）；
  - next/01 §3.3 第 4 条（常量实参按 CTFE 值判同一实例）；
  - [实施 SOP](../rules/implementation_sop.md) §3～§5。
- **停点：** 逐条读完再开工。第 1 步的根因写进日志后直接实施，不必停；遇到需要改规范的地方再停下报告。

## 现象（错值，起点就有）

```jenny
struct Lim { x: i64 }
impl Lim {
  pub const A: i64 = 6
  pub const B: i64 = 7
}
```

- `typeid<Gn<Lim.A>>() == typeid<Gn<Lim.B>>()` 为真：两个不同的类型 typeid 相同。
- `typeid<Gn<Lim.A>>() == typeid<Gn<6>>()` 为假。
- `sizeof<Gn<Lim.A>>()`：检查器接受，`jrt` 报 unrunnable。
- `T: Gn<Lim.A> | Gn<Lim.B>`：后端两个候选合成了一个 `Gn<?>`。因为有 `D215`，这里报“候选失配”。

检查器一侧是对的：`Gn<6> = Gn<Lim.A>` 能接受，CTFE 能求出 6。问题出在 `type_id.ts` 和后端。

## 要做什么

1. **定位根因，写进日志。** 验收线的初步判断有两层，请核实：
   - 后端求不出关联常量的值。注意 `gen.ts` 的 `consts` 表已经按 `<唯一名>.<成员>` 登记了关联常量（约 `:528`），但实测仍求不出。要查清是没走到 `gen.ts` 的 `evalConstExpr`，还是 `evalConstTypeQuery` 对 `FieldExpr` 没有调用 `ctx.evalConstInt`，或者另有原因。
   - `sema/type_id.ts` 的 `canonicalTypeParts` 对求不出值的 `TypeConstArg` 统一给键 `"const"`（约 `:679`）。这是一个共享的兜底值，所有求不出值的常量实参都会撞在一起。
2. **修法：**
   - **后端能求关联常量的值。** 与检查器用同一条路径；如果做不到，日志里写明两边各走哪条路径，以及为什么一致。
   - **`canonicalTypeParts` 求不出值时失败关闭，不再给共享键。** 检查器报 `E0344`；后端报 unrunnable 或内部错误，具体选哪种在日志里说明。
3. **同类扫描：共享兜底键。** 逐处列出下面这些在“求不出、不认识”时给统一兜底值的地方，判断会不会让两个不同的类型撞在一起，会撞的一并改成失败关闭：
   - `type_id.ts` 的 `layoutInstKey`：带 `lenExpr` 的数组给 `"?"`，`TypeConstArg` 落到 `default` 给 `"TypeConstArg"`。它是递归检测用的键，撞车会被误判为递归；
   - `gen.ts` 的 `tsDictKeyOf`：非字面量 `TypeConstArg` 和 `default` 给 `"?"`；
   - `jrt.ts` 的 `dictName`：给 `"?"`；
   - 扫描中发现的其他同类处。

   不会撞的写明理由；改动超出本单范围的，登记台账。
4. **用例（先红后绿）：**
   - 留出探针 `2026-11-19_typeset_const_acceptance_probes/` 的 `s16_assoc_const`、`s17_assoc_const_typeid`、`s17b_assoc_const_typeid_collide`、`s18_assoc_const_typeset` 转为通过，收进语料，`mode: run` 断言具体值；
   - 补一条求不出值的常量实参的反例，确认按第 2 项失败关闭。
5. **补上一单的日志（上一单验收时记下的欠账）：** 在 [`T-20261119-typeset-const-minors` 任务日志](../log/tasks/T-20261119-typeset-const-minors.md)末尾追加一节“`D214` 返工”：
   - 判定位置（`resolver.ts` 的 `resolveTypeArgAsConstExpr`）、三方各自怎么读、返工提交号 `9fb7fcb4`；
   - §1.2 中 `D213` 对 `fn` 返回类型的读法，改为引用 next/00 第 628 行的文法作依据（追加更正，不改原文）。

## 不做什么

- 不碰 `D209`。
- 不改 `D214` 的判定位置。
- 不改规范。

## 完成标准

- **先红后绿：** 红格数写进日志；正例断言能区分对错的值。
- **门禁：**
  - `regress` 全绿（含 E39），`--catalog` 一致；
  - E23、E24 健全性缺陷 0 / 0；另跑一个**没用过的** fuzz 种子，结果 0 / 0。
- **另跑 `regress --full`：** 本单改后端与 `type_id.ts`。
- **`impact_scan`（全仓）：** `library/`、`benchmarks/`、既有语料有变化先停下报告。
- **撤回变异：** 第 2 项的两处各至少一刀；第 3 项每处改动各一刀。
- **修法性质：** 逐项写明（根本 / 补丁 / 临时），`patch_census` 逐列说明增减。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261119-d217-assoc-const-arg.md`，在本文末写“完成情况汇总”。
2. 台账 `D217` 改为“已修，待独立验收”。
3. 提交带 `[<Agent 标识>]` 前缀和 `Agent:`、`Task: T-20261119-d217-assoc-const-arg` 标记，不推送。
4. 状态只写到“自检通过，待独立验收”。**日志、交接汇总、台账三样都要更新后再报完成。**

---

## 完成情况汇总

- **执行者：** `antigravity-noen`（2026-11-19）
- **分支 / 基线 / 提交：** `fix-1118`（基线 `fb8818b5`）→ `feat(compiler)` 提交 `18ab57b4`
- **状态：** 自检通过，待独立验收（下一棒：`claude-acceptance`）
- **根因与改动（全部根本解决）：**
  1. `compiler/src/backend/js/gen.ts`：`evalConstExpr` 在 `FieldExpr` 补查 `implConstList`（非泛型固有 `impl` 关联常量），`dictCode` 对 `TypeConstArg` 优先用 `evalConstExpr` 发整数字面量；`tsDictKeyOf` 不再返回共享 `"?"`，改抛 `UnresolvedConstArgError`。
  2. `compiler/src/sema/type_id.ts`：`canonicalTypeParts` 对不可求值常量实参不再返回共享 `"const"`，改抛 `UnresolvedConstArgError`（检查器 `check.ts`/`ctfe.ts` 报 `E0344`，后端 `gen.ts` 发 `Unrunnable`）；`layoutInstKey` 改按 CTFE 求值并附源位置防假递归碰撞。
  3. `compiler/runtime/jrt.ts`：`dictName` 与 `dictOfArr` 不再返回共享 `"?"`，改抛 `Unrunnable`。
  4. 用例：新增 `E0515-P15/`（覆盖 `s16`～`s18` 全部断言）、`E0344-N5.jn` 与 `exec_tests.ts` 第 83 项；`s16`、`s17`、`s17b`、`s18` 全部 `run --fn good` pass。
  5. 上一单日志欠账（`D214` 返工与 `D213` 文法依据）已核对确认在 `ec962d11` 写入 `docs/log/tasks/T-20261119-typeset-const-minors.md`（§1.2、§5）。
- **G4 导出副本实测（`git archive 18ab57b4`）：**
  - `regress --full`：**39 / 39** + `E16x`（1732 条 × 5 遍差异 0）；`--catalog`：309 / 309；
  - 新种子 fuzz（`--n 3000 --seed 20261205`）：变异体 2359，健全性缺陷 0/0，R5b = 0；
  - `patch_census`：7 列全 `+0`；`impact_scan`：可比 3787 个全部相同（新增拒绝 0 / 新增接受 0 / 其他变化 0）；
  - 撤回变异 4 刀（`M1_implConstList`、`M2_canonical_const`、`M3_tsDictKeyOf_q`、`M4_jrt_dictName_q`）全部转红。
- **详细记录：** 见 [`docs/log/tasks/T-20261119-d217-assoc-const-arg.md`](../log/tasks/T-20261119-d217-assoc-const-arg.md)。

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_d217_acceptance.md)，对象提交 `18ab57b4`、`3ff18dc5`。
  - 门禁全绿：`regress --full --with-cli` 39 / 39，`impact_scan` 零变化，新种子 `20261206` 缺陷 0 / 0。
  - 本模块的关联常量已修好。但关联常量定义在依赖模块时，typeid 仍然相撞（`s20b`、`s20c`），是错值。

## 返工（claude-acceptance，2026-11-19）

**先读：** [验收报告](../tests/2026-11-19_d217_acceptance.md) §2。

1. **依赖模块的关联常量：**
   - 核实根因：`resolver.ts` 的 `assocConstNames` 只收集本模块与配对蓝图的 `impl`；
   - 让依赖模块（成员导入、模块限定）类型上的关联常量也认成常量，与 `D214` 的判定放在同一处；
   - 检查器（`s20d` 现在报 `E0345`）、`type_id.ts`、后端三方都要按值处理。
2. **认不出来本身要失败关闭：** 两段及以上的 `TypeName`（`X.Y`）出现在类型实参位，既解析不成类型、也解析不成常量时，检查器报错（`E0344` 或现有的未知名字诊断，二选一，写进日志），不能落到“当类型路径”往下走。
   - 补一条反例：`Gn<Lim.NOPE>`（不存在的成员）。
3. **关联常量链导致后端崩溃（`s21`、`s21b`）：**
   - `impl Lim { pub const B: i64 = Lim.A * 2 }` 当值用时，后端抛未捕获的 `Unsupported: 未定义的名字 Lim`，起点就有；
   - 修好后，`s21b` 断言 `Lim.B == 8`，`s21` 断言 `sizeof` 与 typeid；
   - 同类扫描：后端还有没有别处会把未捕获的 `Unsupported` 抛到进程外，列出来。
4. **用例：** `s20`、`s20b`、`s20c`、`s20d`、`s21`、`s21b` 收进语料（包目录照搬探针），正例断言具体值；第 1、2、3 项各一刀撤回变异。
5. **门禁与完成后：** 同本单“完成标准”“完成后”。fuzz 用没用过的种子；台账 `D217` 改回“已修，待独立验收”。

---

## 返工完成情况汇总

- **执行者：** `antigravity-noen`（2026-11-19）
- **分支 / 基线 / 提交：** `fix-1118`（返工基线 `75a1e36b`）→ 返工提交 `3c570597`
- **状态：** 自检通过，待独立验收（下一棒：`claude-acceptance`）
- **改动摘要（全部根本解决）：**
  1. `compiler/src/resolve/resolver.ts`：`assocConstByKey` 按属主类型 `declKey` 统一收集本模块与 `loaded` 依赖模块的可见关联常量，`resolveTypeArgAsConstExpr` 同步支持成员导入（`Lim.A`）与模块限定（`a.Lim.A`）；类型实参位两段及以上 `TypeName` 既不是类型也不是已知关联常量时立即报 `E0347` 且不再盖 `declKey`。
  2. `compiler/src/verify/decl_check/bounds.ts` + `compiler/src/sema/type_id.ts`：`checkConstGenericArg` 避免在 `E0347` 同位置重复连带报 `E0344`；`canonicalTypeParts` 对 `declSegs < path.length` 的尾段 `TypeName` 抛 `UnresolvedConstArgError` 纵深防御。
  3. `compiler/src/backend/js/gen.ts`：就地定型（`checkDeclRules`）与 `implConstJs` 预登记均提前到 `emitConst`/`emitImplConst` 之前；`evalConstExpr` 复用 `staticOwnerOf` 支持 `a.Lim.A` 且 `finally` 清理 `seen`；`emitImplConst` 补齐 `Unsupported` 捕获（扫描确认 `gen.ts` 其余顶层发射入口均已安全）。
  4. 用例：新增 `E0515-P16/`、`E0515-P17.jn`、`E0347-N43.jn` 与 `exec_tests` 第 83 项尾段断言；6 个留出探针（`s20`、`s20b`、`s20c`、`s20d`、`s21`、`s21b`）全部 `check` 零诊断且 `run --fn good` **pass**。
- **G4 导出副本实测（`git archive 3c570597`）：**
  - `regress --full`：**39 / 39** + `E16x`（1735 条 × 5 遍差异 0）；`--catalog`：309 / 309；
  - 新种子 fuzz（`--n 3000 --seed 20261207`）：变异体 2401，健全性缺陷 0/0，R5b = 0；
  - `patch_census`：7 列全 `+0`；`impact_scan`（`75a1e36b` vs `3c570597`）：`library/`、`benchmarks/`、既有语料 0 变化，仅留出探针 `s20`/`s20d` 新增接受、`s22` 提前报 `E0347`；
  - 撤回变异 3 刀（`R1_dep_loaded`、`R2_multi_seg`、`R3_impl_const`）全部转红。
- **详细记录：** 见 [`docs/log/tasks/T-20261119-d217-assoc-const-arg.md`](../log/tasks/T-20261119-d217-assoc-const-arg.md) §6。

## 返工验收结论

- **结论：** 通过。`D217` 关闭。
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_d217_acceptance.md) §5，对象提交 `3c570597`、`fccf9aa1`。
  - `regress --full --with-cli` 39 / 39；`impact_scan` 与日志相同；新种子 `20261208` 缺陷 0 / 0；
  - 留出探针 `s20`～`s21b`、`s26` 通过；`s22`、`s25` 一致拒绝。
- **新登记：** `D218`（Minor：不可见 / 暂不支持的关联常量都报 `E0347`“不是已知的关联常量”，诊断不准）。

## 复核结论（关闭记录，2026-11-30，claude-code）

- **结论：** ✅ 已关闭——文中最后一轮验收已判通过（`D217` 关闭）；本节只为让 `tickets.ts` 识别。这是关闭记录，不是新的验收。
- **依据：** 同上：`tickets.ts` 不认“## 返工验收结论”标题。
- **来由：** 用户 2026-11-30 要求清理 `tickets.ts` 里过期未关的单。
