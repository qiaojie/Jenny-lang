# T-20261126-paired-sig-closeout：配对 `.jni` / `.jn` 比较收口（`D263`、`D264`、`D265` + `D266`、`D271`）

- **Agent：** `agy-code`
- **批次：** `B-20261126-paired-sig-closeout`（单任务，无依赖）
- **状态：** ⏸ 第 0 步设计卡已落盘，挂起待用户裁定（`NEED_HUMAN` / `SPEC_RULING`：Q1 + Q2）
- **交接单：** [`T-20261126-paired-sig-closeout.md`](../../handoff/T-20261126-paired-sig-closeout.md)
- **分支与基准：** `orch/T-20261126-paired-sig-closeout`，基准 `HEAD` = `9bdcdffb`（对照基准 `origin/develop`）
- **日期：** 2026-11-26

---

## 1. 基准现状与实测证据（`HEAD = 9bdcdffb`）

### 1.1 基线静态指标

- `python3 docs/tests/patch_census.py compiler`：`S=51, F=21, T=6, R=300, W=108, K=38, G=9`（合计行）。
- 本批次 `docs/orchestrator/batches/B-20261126-paired-sig-closeout/fuzz_seeds.json` 尚未由编排器预创建；按 `tools/orchestrator/store.ts:batchSeedRange("B-20261126-paired-sig-closeout")` 确定性号段为 **`[198873000, 198874000)`**，实施期规划取首颗未用种子 `198873000` 并新建/追加进该批次表 `allocations`（`phase: "IMPLEMENTING"`），不触碰全局 `docs/tests/fuzz_seeds.json`。

### 1.2 五项问题在基准 `9bdcdffb` 上的实测复现

| 台账 | 复现件 / 探针 | 基准 `9bdcdffb` 实测 | 精确源码位置 |
| :--- | :--- | :--- | :--- |
| **`D263`** | `.jni` `impl<T: Eq> Tr for W<T>` vs `.jn` `impl<T> Tr for W<T>` | `check` 零诊断（漏报 `E0114`） | `compiler/src/frontend/blueprint_signature.ts:222-228`（`implKeyOf` 只比目标模式，不比 `typeParams` 约束）、`:674-705`（第 `1a` 节只比 `AssocTypeBinding`，未比 `ImplDecl.typeParams`） |
| **`D264`** | 1) `.jni` / `.jn` 重述 `const` / `static` / `impl` 关联常量；<br>2) 删掉 `E0704-N11/case.jn` 的 `pub static G_DOC`；<br>3) `.jni` 写 `pub const BAD: i64 = "hello"`、`.jn` 不重述直接 `return BAD` | 1) 零诊断（漏报 `E0317`）；<br>2) `check case.jni --allow-vnext` 报 `E0704`，**`check case.jn --allow-vnext` 零诊断通过**；<br>3) `check case.jni` 报 `E0345`，**`check case.jn` 零诊断通过，`run case.jn --fn f` 报 `illtyped`（`jrt：str 不能定型为 i64`）** | `blueprint_signature.ts:738-740, :787-822`（仅收进 `bpTopNames` 判 `E0115`，且 `:800-809` 漏检 `ImplDecl` 内未声明 `pub const`）；`check_file.ts:179-203`（`.jn` 入口只跑 `current.segs`，跳过 `jniSide.segs`） |
| **`D265`** | `L15_free_fn_conc_proj_vs_conc`（自由函数 `.jni` `-> Holder.Item` vs `.jn` `-> str`，唯一 `impl Gt for Holder { type Item = str }`） | `check` 报 `E0114`（误拒） | `blueprint_signature.ts:140-147`（`finishHost` 只对 `base === env.selfType` 调 `expandSelfAssoc`，其余具体投影仅字面保真） |
| **`D266`** | `R01`（配对）、`R01s`（单文件）、`R02`（跨模块使用方）、`s2`～`s7`、`u1`～`u4`（双 trait `Gt.Item=str` + `Gn.Item=i64`） | - **`R01`（配对）**：`check` 零诊断，`run` pass；<br>- **`R01s`（单文件）**：**声明处 `fn b(self) -> Holder.Item` 零诊断**（也不报 `E0511`），仅在值位 `return 7` 与 `return h.b()` 报 `E0345`；<br>- **`s3`（`pub fn g(x: Holder.Item) -> i64 { return 1 }`）/`s5`（`struct BoxH { pub x: Holder.Item }`）/`s7`/`u4`（`check case.jni`）**：**全部零诊断**；<br>- **`u4`（配对双侧均写 `-> Holder.Item`）**：`check case.jn` 在值位 `return 7` / `h.b()` 报 `E0345`，`check case.jni` 零诊断 | 1) `blueprint_signature.ts:142-145`（`D258` 返工分支将本 `impl` 内 `Holder.Item` 当 `Self.Item` 展开）；<br>2) `verify/decl_check/bounds.ts:1087-1312`（`walkTypes` 不检查未归一/歧义具体关联投影）；<br>3) `verify/decl_check/decl_rules.ts:100`（`keyNorm` 存在 `t.path[0] === selfName` 本地快捷展开，绕过 `resolveAssocChain` 歧义判定）；<br>4) `verify/decl_check/compat.ts:219`（仅在值位因 `isUnresolvedConcreteProj` 失败关闭报 `E0345`） |
| **`D271`** | `a5g_foo_sig`（测试区 `foo(true)`）、`a5h_private_foo`（测试区调 `.jn` 私有 `foo`） | - `a5g`：`check case.jn` exit=0、`check case.jni` `E0345`、`run case.jn` **`illtyped`**；<br>- `a5h`：`check case.jn` exit=0、`check case.jni` `E0347`、`run case.jn` **`illtyped`** | `compiler/src/check_file.ts:179-203`（`frontendRun` 仅循环 `current.segs`；`jenny.ts:108,181` 中 `check` 与 `run` 已共用 `frontendRun`） |

---

## 2. 全仓触点扫描与逐文件清理清单（同口径复核）

### 2.1 `D264`：配对 `.jni`/`.jn` 重述 `const` / `static` 扫描

- **实际检索目录：** `compiler/`、`library/`（含 `library/std/` 与 `library/archive/`）、`benchmarks/`、`docs/`（排除 `node_modules/`、`.git/`、`docs/design/archive/`）。
- **检索脚本与正则：** 遍历全部 `.jni` 并检查同茎 `.jn` 是否存在（共 **368** 对，排除 `archive` 为 **304** 对）；两侧均匹配正则 `/^\s*(?:@[\w()=",.\s]+\s+)*(?:pub\s+|pkg\s+)?(const|static)\s+([A-Za-z_][A-Za-z0-9_]*)/gm` 取 `(kind, name)` 交集；另检索 `compiler/tests/` 与 `compiler/tools/` 下 `.ts` 文件（`grep -rnE '(const|static)\s+[A-Z_a-z0-9]+\s*:'`）及 `docs/design/specs/`、`library/std/`、`benchmarks/`。
- **命中清单（全仓共 8 处配对文件；`library/` 0 处、`benchmarks/` 0 处、`docs/design/specs/` 0 处、`compiler/tests/**/*.ts` 内嵌配对 0 处）：**

| # | 文件路径 | 重述项 | 分类与处置 |
| :--- | :--- | :--- | :--- |
| 1 | `compiler/tests/spec_corpus/E0515/E0515-P14/a.jn` | `pub const K: i64 = 5` | **语料改写（交接单已列）**：删去 `a.jn` 中重述（隔离实测删后 `check`/`run` 仍 exit=0） |
| 2 | `compiler/tests/spec_corpus/E0704/E0704-N11/case.jn` | `pub static G_DOC: shared(mutex) Doc = ...` | **语料改写（交接单已列；依赖 Q2）**：删去 `case.jn` 中重述；**注意**：删后 `check case.jn --allow-vnext` 须依赖 Q2 检查 `case.jni` `jenny_decl` 才能继续报 `E0704` |
| 3 | `compiler/tests/spec_corpus/E0118/E0118-N7/case.jn` | `const HIDDEN: i64 = 1` | **语料改写（交接单已列）**：删去 `case.jn` 中重述（隔离实测删后 `check case.jn` 仍报 `E0118`） |
| 4 | **`compiler/tests/spec_corpus/E0118/E0118-N8/case.jn`** | **`@tls static HIDDEN: i64 = 1`** | **语料改写（本次扫描新增发现，交接单漏列因带 `@tls` 前缀）**：删去 `case.jn` 中重述（隔离实测删后 `check case.jn --allow-vnext` 仍报 `E0118`） |
| 5 | `docs/tests/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 5` | 历史验收探针，不改文件，纳入 `impact-predict` `expected_new_reject`（因包级检查 `a` 重述，三文件均由 0 错变为 `E0317`） |
| 6 | `docs/tests/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 5` | 同上，纳入 `impact-predict` `expected_new_reject` |
| 7 | `docs/tests/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 5` | 同上，纳入 `impact-predict` `expected_new_reject` |
| 8 | `docs/tests/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 4` | 同上，纳入 `impact-predict` `expected_new_reject` |

- **既有 `E0115` 语料核对：** `compiler/tests/spec_corpus/E0115/` 现有 5 条（`N1` `pub fn`、`N2` `pub struct`、`N3` `impl pub fn`、`N4` `pub type`、`P1` 私有项），**尚无** `.jn` 多出未声明 `pub const` / `pub static` / `impl pub const` 的 `E0115` 语料，本单按交接单 §2 第 4 条补齐。

### 2.2 `D263`：配对泛型 `impl<...>` 扫描

- **检索目录与正则：** 同 2.1 全仓 368 对配对文件，正则 `/impl\s*<[^>]+>[^{]+/g`。
- **结果：** 命中 7 对，仅 3 对文本不同（`E0114-N30`、`E0114-P13`、`E0114-P4`），全部为合法类型形参改名（`T` ↔ `U`），约束完全一致；全仓无现存约束不一致漏报文件。

### 2.3 `D265` + `D266`：具体关联类型投影与多绑定扫描

- **检索目录与正则：** `compiler/tests/spec_corpus/`、`library/std/`、`benchmarks/`、`docs/tests/`；正则 `/^\s*type\s+([A-Z]\w*)\s*=/gm` 结合 `/\b[A-Z]\w*\.[A-Z]\w*/`。
- **结果：**
  - 配对文件命中 27 对，均已有 `E0114`/`E0207`/`E0511` 或 `r12`/`r13` 既有结论，无预期外误拒或既有 `D265` 挂起文件（`L15` 内嵌在 `run_probes.mjs` 脚本中）。
  - 单文件/配对含多个同名 `type Name = ...` 绑定且含 `Type.Name` 写法的共 17 个文件，其中**仅 `compiler/tests/spec_corpus/E0345/E0345-N320.jn`** 存在真实歧义具体投影 `OwnedBuf.Item`（其余均为不同宿主实现同名关联类型或 `T.Item`/`Self.Item`）；`E0345-N320.jn` 期望码为 `E0345, E0211`，采用 Q1-A 报 `E0345` 时期望码集合保持不变。

### 2.4 `D271`（及 Q2）：全仓 368 对配对文件 `.jni` vs `.jn` 检查差分扫描

- **检索方法：** 进程内逐对运行 `checkFile(jni, allowVnext)` 与 `checkFile(jn, allowVnext)`（跳过 `.jni` 含围栏或解析错误的对），收集 `.jni` 检出而 `.jn` 漏出的全部诊断码（区分 `jenny_decl` 与 `jenny_test`）。
- **结果：** 全仓 368 对中仅 **9 处** `.jni` 存在 `.jn` 漏出的诊断，**0 处误报**：
  - `jenny_test` 段（7 处）：
    1. `docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5g_foo_sig/case.jn`（`E0345`，`D271` 复现件）
    2. `docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5h_private_foo/case.jn`（`E0347`，`D271` 复现件）
    3. `docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5d_private_helper/case.jn`（`E0347`，既有负探针）
    4. `docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5f_pub_sig/case.jn`（`E0345`，既有负探针）
    5. `docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2_probes/d4b_decl_member_import_sig/case.jn`（`E0345`，既有负探针）
    6. `docs/tests/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d262/t4_paired/case.jn`（`E0201`，既有负探针）
    7. `library/std/mem/mod.jn`（`W0203` 警告，0 错误 → `expected_other_change`）
    8. `library/archive/v2.0_std/prim/limits.jn`（原 8 错增 1 条 `E0311` → `expected_other_change`）
  - `jenny_decl` 段（1 处，仅 Q2-A 命中）：
    9. `docs/tests/2026-11-19_p32_trait_alias_probes/cases/r7_04_pub_alias_private_member/a.jn`（`E0347`，既有 `P-32` 规则 7 负探针：`a.jni` 的 `pub type Leak` 引用 `a.jn` 私有 `trait PrivTr`）

### 2.5 AST 节点构造与浅拷贝触点清单

- **检索命令：** `grep -rnE 'kind:\s*"(ImplDecl|ConstDecl|StaticDecl|TypeName|BlueprintTestBlock|BlueprintAssert)"' compiler/src/`
- **核对结论：** 本单**不新增任何 AST 节点或 AST 字段**，不修改 `core/ast.ts` 或 `NON_CHILD_KEYS`，无浅拷贝丢键风险。

---

## 3. 结构设计卡（按 `implementation_sop.md` §4.2）

- **基准 `HEAD`：** `9bdcdffb`
- **修法性质总评：** 全部 5 项 + 1 项连带修复均为**根本解决**（规则回到各自唯一定义处，0 临时补丁、0 新增平行状态表、0 新增模块级可变状态）。

### 3.1 改什么

1. **`D263`（根本解决）—— `compiler/src/frontend/blueprint_signature.ts`（唯一配对比较定义处）：**
   - 在第 `1a` 节（配对 `ImplDecl` 比较）新增 `impl` 级 `typeParams` 比较：
     - **配对策略：** trait `impl` 按 `implKeyOf` 唯一配对 `bpBlocks[0]`（`next/01 §1.5 IT-4(b)` 保证至多一个）；固有 `impl` 当 `bpBlocks.length === 1` 且 `imBlk` 含至少一个 `.jni` 声明的方法（或双侧均无方法）时配对 `bpBlocks[0]`，当 `bpBlocks.length > 1` 时按共享方法名配对对应 `bpBlk`（避免误伤 `.jn` 单独开的纯私有辅助 `impl<T> W<T> { fn helper(...) }` 或同目标不同约束的多块固有 `impl`）。
     - **比较口径：** 比较 `bpBlk.decl.typeParams` 与 `imBlk.decl.typeParams` 的个数、顺序及每个形参经 `tpKey(tp, blk.env)` 规范化后的约束串（经 `verify/bound_alias.ts` 唯一入口展开约束别名、类型并集与内建/用户标记超 trait 闭包，含 `const` 泛型形参类型），不一致在 `imBlk.decl.span` 报 `E0114`。
2. **`D264`（根本解决，用户 2026-11-26 裁定）—— 规范同批 + `compiler/src/frontend/blueprint_signature.ts`：**
   - **规范与生成物（B 级同批切换）：**
     - `docs/design/specs/surface/02_modules_and_blueprint.md` §1 补一条 `const` / `static` 禁重述条款（注明台账 `D264`、用户 2026-11-26 裁定）；
     - `docs/design/specs/next/08_diagnostics_registry.md` `E0317` 行补一句“配对模块中 `.jn` 重述 `.jni` 已声明的 `const` / `static` / `impl` 关联常量”；
     - 运行 `cd compiler && node src/jenny.ts diag-sync` 同步 `compiler/src/diagnostics/registry.gen.ts`，四个 `*-check` 全过。
   - **编译器放置位置选型（`blueprint_signature.ts` 而非 `mergePairedAst` / `resolver.ts`）：**
     - `mergePairedAst` 不产出诊断且不覆盖 `pkg === null` 内存单元；`resolver.ts` 仅遍历入口单侧文件（`check .jni` 不跑 `.jn`）且不配对 `ImplDecl` 块；
     - `blueprint_signature.ts` 是 `sema/check.ts:214`（包模式全模块）与 `:228`（无包/内存单元）的唯一配对检查入口，`SigMismatch.code` 扩展包含 `E0317`（从 `resolve/resolver.ts` 或 `frontend/forbid.ts` 复用常量，补 `FIX_E0317`）。
     - 收集 `.jni` 的顶层 `ConstDecl`/`StaticDecl` 名集合 `bpTopConstStatic` 与每个 `implKey` 下的关联常量名集合 `bpImplConsts`；遍历 `.jn` 顶层 `ConstDecl`/`StaticDecl` 与配对 `ImplDecl` 内的 `ConstDecl`：
       - 若名字在 `.jni` 已声明（无论可见性为 `pub`/`pkg`/无修饰符，无论类型/属性/初值是否相同），一律在 `.jn` 声明处报 **`E0317_DUPLICATE_NAME`**，不做逐成分比较；
       - 若未在 `.jni` 声明且 `.jn` 写了 `pub`，继续由第 3 节报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**（与 `E0317` 严格互斥，绝不叠报）。
   - **连带修复项（满足 `implementation_sop.md` §4.3 全部 4 项门槛：同文件同循环、规范 surface/02 §1 明文、约 8 行 + 1 反例、边界可控）：**
     - `blueprint_signature.ts:800-809` 第 3 节的 `ImplDecl` 成员循环当前只检查 `m.kind === "FnDecl" && m.vis === "pub"`，同步补上 `m.kind === "ConstDecl" && m.vis === "pub" && !bpImplConsts.get(key)?.has(m.name)` 报 `E0115`，与顶层 `pub const` 口径一致。
   - **既有 4 处语料改写：** 删去 `E0515-P14/a.jn`、`E0704-N11/case.jn`、`E0118-N7/case.jn`、`E0118-N8/case.jn` 中的 `const`/`static` 重述（保持原测项不变）。
3. **`D265` + `D266`（根本解决，唯一入口，待 Q1 拍板细化）—— `verify/decl_check/decl_index.ts` + `frontend/blueprint_signature.ts`（+ Q1-A 时 `verify/decl_check/bounds.ts`、`decl_rules.ts`、`next/08`）：**
   - **唯一归一真值源：** 在 `compiler/src/verify/decl_check/decl_index.ts` 抽取 `resolveAssocBindingResult(idx, hostTy, assocName, traitKey?)` 返回三态 `{ kind: "ok"; type: TypeExpr } | { kind: "ambiguous"; count: number } | { kind: "missing" }`（`resolveAssocBinding` 改为其薄包装），供 `decl_check`、`borrow_cfg`、`blueprint_signature.ts` 全编译器共用，**零平行 `matchPat` 引擎**。
   - **`blueprint_signature.ts` 接入唯一入口并合并 `D258` 返工分支：**
     - 删除 `blueprint_signature.ts:142-145` 中 `if (env.selfType !== undefined && base === env.selfType) expandSelfAssoc(segs)` 特殊分支；
     - 在 `blueprintSignatureMismatches` 中用 `try { ... } finally { setActiveNames(savedNames); }` 保护 `verify/type_names.ts` 的 `activeNames`，复用同一名称表分别构建 `.jni` 侧 `bpIdx`（`[bp, ...otherModules]`）与 `.jn` 侧 `imIdx`（`[imWithBpFallback, ...otherModules]`，其中 `.jn` 显式写的绑定覆盖 `.jni`，仅缺失绑定名/未重述的 `impl` 与类型声明从 `.jni` 补齐）；
     - `ser()` 内统一处理两类投影：
       1. `Self.Name`（位于 `impl` 块内）：按本 `impl` 的 `env.selfAssoc`（显式知道所属 trait）展开，带 `seen` 环路保护；
       2. 具体投影 `Host.Name`（`declSegs < path.length` 或内建宿主如 `i64.Item`；含宿主别名、泛型实参如 `W<i64>.Item`、跨模块宿主 `d.Holder.Item`、多级投影 `Holder.Iter.Item`，无论出现在自由函数、本 `impl`、别的 `impl` 还是结构体字段中）：统一调 `resolveAssocChain(env.assocIdx, hostAst, tailSegs)`（不传 `traitKey`！），仅当存在**唯一**匹配 `impl` 绑定时归一为 `U` 再递归 `ser(U)`（带 `seen` 环路保护）；多匹配歧义（`ambiguous`）或缺失（`missing`）时不归一，保留规范宿主 + 尾段（绝不退化为宿主，也不借用本 `impl` 的 `Self` 绑定）。
   - **Q1-A 附加项（待用户拍板确认）：**
     - 在 `verify/decl_check/bounds.ts:walkTypes` 对非外部具体关联投影 `Host.Name` 调用 `resolveAssocBindingResult`（沿链逐跳），命中 `kind === "ambiguous"` 时在 `TypeExpr` 声明处直接报 **`E0345`**（`next/08` `E0345` 行补一句）；
     - 清理 `verify/decl_check/decl_rules.ts:100` `keyNorm` 中 `t.path[0] === selfName` 本地快捷展开分支，具体投影改走 `resolveAssocChain`（仅 `Self.Name` 走本 `impl` `assoc`）。
4. **`D271`（根本解决，待 Q2 拍板确认范围）—— `compiler/src/check_file.ts:frontendRun`（`check` 与 `run` 已共用此唯一入口）：**
   - `compiler/src/jenny.ts` 的 `cmdFrontend`（`:108`）与 `cmdRun`（`:181`）均直接调用 `frontendRun(file, true, ...)`，无需在两个子命令各写一份，也无需改动 `module/package.ts` 包装载结构。
   - 在 `check_file.ts:frontendRun` 中，当 `file.endsWith(".jn") && !depParseBlocked && jniSide !== null && jniSide.fenceDiags.length === 0 && jniSide.segs.every((s) => s.parseDiagnostics.length === 0)` 时：
     - **Q2-A（推荐）：** 对 `jniSide.segs` 的全部段（`jenny_decl` + `jenny_test`）逐段调 `checkModule(seg.ast, segBps, fileStem, pkg, allowVnext)`（其中 `segBps = segBlueprints(jniSide.file, jniSegInputs, seg.ast, jniBlueprintAsts)`，与 `check case.jni` 100% 同口径：测试区仅可见 `jenny_decl` 与包公开导入，绝不看到 `.jn` 私有项）；
     - **坐标映射与去重：** 落点文件等于 `jniSide.file` 的段内诊断（未在 `seen` 中以文件坐标登记过的）经 `toFileSpan(s.span, seg.segment)` 转换为文件行号写入 `paired`（使用 `jniSide.lines`），跨文件/包级诊断复用 `seen` 按文件级坐标去重，防止与 `.jn` 侧或 `checkPrivateInBlueprint` 重复报告。

### 3.2 不改什么

- 不改配对 `struct` 的比较口径（`P-26` 已定：`E0114` / `E0115`，以 `.jni` 为准）。
- 不新增诊断码，不改文法，不改 `module/package.ts` 包装载结构与 `mergePairedAst` 合并方向。
- 不碰 `P-29` 的范围（元组、`val` 解构）。
- 不修改全局 `docs/tests/fuzz_seeds.json`。
- 不修改 `docs/tests/` 下的历史验收探针文件（`s11`/`s12`/`s14`/`s15`、`r7_04`、`a5d`～`a5h`、`d4b`、`d262/t4_paired`），其预期诊断变化如实写进 `impact-predict`。

### 3.3 流水线逐阶段核对（对照 `compiler_architecture_guide.md` §1）

1. **前端解析与门禁（`check_file.ts` / `rd_parser.ts` / `feature_gate.ts`）**：`check_file.ts:frontendRun` 是 `jenny check`、`jenny run`、`spec_corpus`、`impact_scan` 的唯一入口；本单在此单点补齐 `.jn` 入口对配对 `.jni` 段的检查，不改词法/语法解析与门禁规则。
2. **Core 去糖与名字解析（`core/lower.ts` / `resolve/resolver.ts` / `resolve/stamp_package.ts`）**：不改 AST、不改 `stampPackage` / `stampInputs`（`D268` 已使 `jenny_test` 单向配对 `jenny_decl`）；`blueprint_signature.ts` 仍在 `stampPackage` 之后消费 `declKey` / `declSegs`。
3. **类型、所有权与证明（`sema/check.ts` → `blueprint_signature.ts` / `decl_check` / `ownership_checker`）**：
   - `decl_index.ts` `resolveAssocBindingResult` 为具体关联投影归一的唯一真值源，消除 `blueprint_signature.ts` 与 `decl_rules.ts` 的平行/快捷分支；
   - `blueprint_signature.ts` 调用 `buildIndex` 时必须 `try/finally` 恢复 `verify/type_names.ts` 的 `activeNames`，不污染后续阶段，不新增模块级可变状态（`E37` 守卫 0 新增）；
   - `blueprint_signature.ts` 全部约束展开继续只走 `verify/bound_alias.ts`（`E40` 守卫 0 绕过）。
4. **参考后端（`backend/js/gen.ts` / `jrt`）**：无改动；被 `D271`（及 Q2-A）在 `check` 阶段拦下的错误测试区与 `.jni` 坏常量不再进入 `jrt` 报 `illtyped`。

### 3.4 编号必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 场景 | 必做失败关闭行为 |
| :--- | :--- | :--- |
| **FC-1** | `ImplDecl.typeParams`（含 `bounds`、`unionBounds`、`BoundAlias`、超 trait 闭包、`const` 泛型形参） | 配对 `impl`（trait `impl` 与共享方法的固有 `impl`）必经 `tpKey`（走 `bound_alias.ts`）比较个数、顺序与规范约束集合；不一致必在 `imBlk.decl.span` 报 `E0114`；`.jn` 纯私有辅助固有 `impl` 不误报 |
| **FC-2** | 顶层 `ConstDecl`、`StaticDecl`（含 `@tls static`）及 `ImplDecl.members` 中的 `ConstDecl` | `.jn` 重述 `.jni` 同名 `const`/`static`（含 `const`↔`static` 撞名、任意可见性 `pub`/`pkg`/私有、任意同/异类型或初值）一律在 `.jn` 声明处报 `E0317`；未在 `.jni` 声明的 `pub const`/`pub static`（含 `impl` 内 `pub const`）报 `E0115`，与 `E0317` 严格互斥；`.jn` 私有未声明 `const`/`static` 合法放行 |
| **FC-3** | `TypeName` 具体关联类型投影（`declSegs < path.length` 及内建宿主如 `i64.Item`；含别名宿主、泛型宿主 `W<i64>.Item`、跨模块宿主 `d.Holder.Item`、多级链 `H.Iter.Item`）在全部 `TypeExpr` 消费位（自由函数参数/返回/错误域、本 `impl` 方法、他 `impl` 方法、结构体字段、枚举/错误载荷、类型别名、复合包装 `T?`/`[]T`/`[N]T`/`(T,)`/`heap T`/`fn()->T`/`T!E`） | 全编译器仅经 `decl_index.ts` `resolveAssocBindingResult` / `resolveAssocChain` 唯一入口归一；仅 `kind === "ok"` 时归一并递归展开（带 `seen` 环路保护防自引用栈溢出）；`ambiguous` 或 `missing` 时绝不归一、绝不退化为宿主、绝不借用本 `impl` 的 `Self` 绑定 |
| **FC-4** | `TypeName` 中 `Self.Name`（位于 `impl Trait for Target` 内部）与抽象形参投影 `T.Name` | `Self.Name` 仍按本 `impl` 的 `env.selfAssoc` 展开（即使宿主实现多 trait，本 `impl` 内 `Self.Item` 无歧义）；`T.Name` 仍按形参位置归一；`D258` 返工的 `base === env.selfType` 快捷分支彻底删除 |
| **FC-5** | 歧义具体投影声明位（Q1-A 适用）与 `checkTraitImpl`（`decl_rules.ts:100`） | `bounds.ts:walkTypes` 遍历全部非外部 `TypeExpr` 消费点（函数参数/返回、结构体字段、枚举载荷、局部标注、`impl` 签名等），具体投影命中 `ambiguous` 必在声明 `TypeExpr.span` 报 `E0345`（未装载外部宿主跳过不误拒）；`decl_rules.ts:100` 仅对 `Self.Name` 用本 `impl` `assoc`，具体投影统一走 `resolveAssocChain` |
| **FC-6** | `blueprint_signature.ts` 侧别隔离与全局状态保护 | `bpIdx` 与 `imIdx` 按侧分离（防止 `.jni` 与 `.jn` 绑定不一致时互相污染判成歧义掩盖 `fnDiffs`）；调用 `buildIndex` 全程 `try/finally` 保存并恢复 `verify/type_names.ts` 的 `activeNames`，不引入模块级可变状态（`E37` 通过） |
| **FC-7** | `check_file.ts:frontendRun` `.jn` 入口配对 `.jni` 检查范围与可见性隔离 | `check` 与 `run` 共用 `frontendRun` 唯一入口；`.jn` 入口检查 `jniSide` 段时，`jenny_test` 段严格以 `segBlueprints(jniSide.file, ...)`（仅 `jenny_decl`）为蓝图，绝不暴露 `.jn` 私有项；`jenny_test` 含解析错误或 `jniSide` 含解析错误时仍由既有 `parseDiagnostics` 透传拦截，不级联假诊断 |
| **FC-8** | 跨文件诊断行号映射与去重（`frontendRun` + `frontendRunAll`） | 来自 `jniSide` 段的段内诊断必经 `toFileSpan(s.span, seg.segment)` 映射为 `.jni` 真实文件行号再进 `paired`；包级/跨文件诊断（已为文件坐标）不得重复加 `lineOffset`，且按 `seen` 去重避免重复报 `E0114`/`E0115`/`E0118`/`E0317` |

### 3.5 正交扫描设计（覆盖交接单 §6 #2 全部维度）

1. **`D263`（约束写法 × 位置 × `impl` 种类）：**
   - 约束写法：无约束 / 单约束（`Eq`）/ 多约束（`Eq + Hash` 换序）/ 约束别名（`type EH = Eq + Hash` vs `Eq + Hash`）/ 超 trait 闭包后相同（`Ord` vs `Eq + Ord`、`Boxable` vs `Boxable + NonView`）/ 候选类型集并集（`i32 | i64`）/ `const` 泛型形参类型（`const N: isize` vs `const N: i32`）；
   - 位置：`impl` 级 / 方法级 / 二者组合；
   - `impl` 种类：trait `impl`（含空块盖章与有方法）/ 固有 `impl`（含单块、多块不同约束、`.jn` 额外私有辅助块）。
2. **`D264`（声明种类 × 可见性 × 重述内容）：**
   - 声明种类：顶层 `const` / 顶层 `static` / `@tls static` / `impl` 关联常量；
   - 可见性：`.jni` `pub` + `.jn` `pub` / `.jni` `pub` + `.jn` `pkg` / `.jni` `pub` + `.jn` 无修饰符 / `.jni` `pkg` + `.jn` `pkg` / `.jni` 未声明 + `.jn` `pub`（须报 `E0115`）/ `.jni` 未声明 + `.jn` 私有（须接受）；
   - 重述内容：完全相同 / 类型不同 / 初值不同 / 属性不同 / `const` 与 `static` 交叉重述；另加 `.jn` 只使用不重述正例（顶层 `const`、顶层 `@tls static`、`impl` 关联常量）。
3. **`D265` / `D266`（宿主 × 同名关联类型个数 × 投影出现位置 × 单文件/配对）：**
   - 宿主：本模块非泛型 / 本模块泛型实例化（`W<i64>.Item`）/ 宿主类型别名（`HH.Item`）/ 跨模块宿主（`d.Holder.Item`）/ 双 trait 歧义宿主；
   - 同名关联类型个数：1（唯一归一）/ 2（歧义不归一）；
   - 投影出现位置：自由函数签名（形参/返回）/ 本 `impl` 方法（与 `Self.Item` 混写）/ 别的 `impl` 方法 / 结构体字段类型 / 复合类型内层（`Holder.Item?`、`Vec<Holder.Item>`）；
   - 形态：单文件 vs 配对（`check case.jn`、`check case.jni`、跨模块消费方）。
4. **`D271`（入口 × 测试区错误种类）：**
   - 入口：`node compiler/src/jenny.ts check case.jn` / `check case.jni` / `run case.jn` / 包模式（含 `Tapestry.toml`）/ 无清单直检；
   - 测试区错误种类：参数类型不符（`E0345`）/ 调用 `.jn` 私有项（`E0347`）/ 未定义名字（`E0347`）/ 合法测试（`check` 零诊断且 `run` pass）/ `.jni` 声明区错误常量（Q2-A 验证 `check case.jn` 与 `run case.jn` 一致拦截）。

### 3.6 撤回变异预案（G4 实施阶段在导出副本上每刀独立验证）

1. **M1（`D263`）**：撤掉 `impl` 级 `typeParams` 约束比较，约束不一致反例转红；
2. **M2（`D264`）**：撤掉 `const`/`static`/`impl const` 重述报 `E0317` 分支，三条 `E0317` 反例转红；
3. **M3（`D265`）**：具体投影归一退回仅字面保真，`D265` 自由函数/跨模块正例转红；
4. **M4（`D266`）**：恢复 `base === env.selfType` 走 `expandSelfAssoc` 分支（及 Q1-A 时撤掉声明位歧义拦截），`D266` 配对与单文件反例转红；
5. **M5（`D271`）**：撤掉 `check_file.ts:frontendRun` 对 `.jn` 入口配对 `.jni` 测试区的检查，真实命令行入口用例（`check case.jn` / `run case.jn`）转红。

---

## 4. 待裁定项

本单第 0 步实测触发交接单明确指定的停单条件（“单文件写法对歧义投影的口径与 next/01 §1.1 不符”），并同时查出 `D264` 删重述与 `D271` 入口范围的直接耦合，合并以下两项一次请用户拍板：

### Q1（`SPEC_RULING`）：`D266` 歧义具体投影 `Host.Name` 在单文件与配对 `.jni` 声明处的口径与诊断码

- **现状实测（`HEAD = 9bdcdffb`）：**
  - 单文件探针 `R01s`（`Holder` 实现 `Gt.Item=str` 与 `Gn.Item=i64`，`impl Gn for Holder { fn b(self) -> Holder.Item { return 7 } }`）：**声明处 `fn b(self) -> Holder.Item` 零诊断**（且 `decl_rules.ts:100` `keyNorm` 将 `t.path[0] === selfName` 当成本 `impl` 绑定展开，未报 `E0511`）；仅在值位 `return 7` 与 `return h.b()` 由 `compat.ts:219` `isUnresolvedConcreteProj` 失败关闭报 `E0345`。
  - 单文件与纯 `.jni` 中无值流经的歧义具体投影（`pub fn g(x: Holder.Item) -> i64 { return 1 }`、`pub struct BoxH { pub x: Holder.Item }`、`check case.jni`）**全部零诊断**。
  - `next/01 §1.1` 第 3 条只规定存在唯一匹配 `impl` 时自动归一，未指定声明处歧义具体投影的专用诊断码；`next/08` 中 `E0345` 定义为值类型不兼容、`E0518` 定义为裸类型头关联函数/常量调用歧义。
- **候选方案：**
  - **方案 A（推荐）：** 在 `decl_index.ts`（`resolveAssocBindingResult` 三态）+ `bounds.ts:walkTypes` 对多 `impl` 歧义具体投影（`count >= 2`）在声明/类型位直接报 **`E0345`**（`next/08` `E0345` 行补一句，不新增码；现有 `E0345-N320.jn` 期望码 `{E0345, E0211}` 零破坏），同步清理 `decl_rules.ts:100` 的 `t.path[0] === selfName` 快捷展开；`blueprint_signature.ts` 复用同一归一入口，歧义时不归一。配合 Q2-A，单文件与配对 `check .jn`/`check .jni` 均在声明 `Holder.Item` 处报同码 `E0345`（`R01` 另在 `.jn` `fn b` 报 `E0114`）。
  - **方案 B：** 维持单文件“声明处不报、值位报 `E0345`”的现行口径，仅改 `blueprint_signature.ts` 统一走 `resolveAssocChain` 归一：`D265` 全归一通过，配对 `R01`（`.jni -> Holder.Item` vs `.jn -> i64`）在 `.jn` `fn b` 报 `E0114`，双侧均写 `-> Holder.Item` 时在 `.jn` 值位报 `E0345`；单文件与 `.jni` 声明处歧义漏报另登台账。
  - **方案 C：** 同 A，但声明处歧义码选用 **`E0518`**（扩展 `next/08` `E0518` 说明并同步更新 `E0345-N320.jn` 期望码增加 `E0518`）。

### Q2（`SCOPE_CHANGE` / 同根因联动）：`check_file.ts:frontendRun` 对 `.jn` 入口是否同步检查配对 `.jni` 的 `jenny_decl` 与 `jenny_test` 全部段

- **现状实测（`HEAD = 9bdcdffb`）：**
  - 按 `D264` 删去 `compiler/tests/spec_corpus/E0704/E0704-N11/case.jn` 的 `pub static G_DOC` 重述后，`check case.jni --allow-vnext` 报 `E0704`，但 `check case.jn --allow-vnext` **零诊断通过**，直接导致 `E0704-N11` 语料变红；
  - 更严重的是，`.jni` 写 `pub const BAD: i64 = "hello"`、`.jn` 按 `D264` 不重述直接使用 `BAD` 时，`check case.jn` **零诊断通过**、`run case.jn --fn f` 报 **`illtyped`**（类型健全性漏洞）；
  - 与 `D271` 根因完全一致：`check_file.ts:frontendRun` 对 `.jn` 入口跳过配对 `jniSide.segs`（而 `backend/js/corpus.ts:checkerVerdict` 早已检查双侧全部段）。全仓 368 对 `.jni`/`.jn` 实测：同时检查无解析错误的 `jenny_decl` 与 `jenny_test` 段 **0 处误报**（`jenny_decl` 仅多抓 1 处既有 `P-32` 负探针 `r7_04_pub_alias_private_member/a.jn` 的 `E0347`），不改 `module/package.ts`。
- **建议：** 与 Q1-A 合并拍板——在 `check_file.ts:frontendRun` 同一循环中将配对 `.jni` 无解析错误的 `jenny_decl` 与 `jenny_test` 段一并纳入检查（一举解决 `D271`、`D264` 的 `E0704-N11`/坏常量健全性漏洞以及 Q1-A 的 `.jni` 声明处同步报错）。若只希望 `D271` 限定在 `jenny_test` 段，则需同时说明 `E0704-N11` 的处置方式（如改为测试 `.jni` 入口或将 `.jni` 坏常量漏检另登 Major 台账）。

---

## 5. 全仓影响面预测（`impact-predict`，按推荐方案 Q1-A + Q2-A）

说明：
- 4 处拟改写语料（`E0515-P14/a.jn`、`E0704-N11/case.jn`、`E0118-N7/case.jn`、`E0118-N8/case.jn`）因内容相对基准变化，由 `impact_scan` 归入 `contentDiffers` 不计可比差；
- 下方 `impact-predict` 覆盖常规门禁与 `--allow-vnext` 两遍（`s11`/`s12`/`s14`/`s15`、7 处既有负探针与 `std/mem/mod.jn`、`archive/v2.0_std/prim/limits.jn` 在两遍中同口径命中；若用户选 Q1-B 或仅查 `jenny_test`，第 0 步返写时再按最终拍板更新去掉 `r7_04_pub_alias_private_member/a.jn`）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/a.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/a.jni",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/case.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/a.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/a.jni",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/case.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/a.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/a.jni",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/case.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/a.jn",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/a.jni",
    "docs/tests/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/case.jn",
    "docs/tests/2026-11-19_p32_trait_alias_probes/cases/r7_04_pub_alias_private_member/a.jn",
    "docs/tests/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d262/t4_paired/case.jn",
    "docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2_probes/d4b_decl_member_import_sig/case.jn",
    "docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5d_private_helper/case.jn",
    "docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5f_pub_sig/case.jn",
    "docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5g_foo_sig/case.jn",
    "docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5h_private_foo/case.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "library/std/mem/mod.jn",
    "library/archive/v2.0_std/prim/limits.jn"
  ]
}
```

---

## 需留意事项（告知）

1. **`D264` 扫出 4 处需改写语料（比交接单多 1 处）及 4 处历史验收探针：** 除交接单列出的 `E0515-P14/a.jn`、`E0704-N11/case.jn`、`E0118-N7/case.jn` 外，全仓扫描另检出带 `@tls` 前缀的 `compiler/tests/spec_corpus/E0118/E0118-N8/case.jn`（重述 `@tls static HIDDEN`），实施期需一并删去重述；另有 4 处历史验收探针 `docs/tests/2026-11-19_typeset_const_acceptance_probes/{s11,s12,s14,s15}/a.jn` 维持原样并列入 `impact-predict`。
2. **`D264` 删重述揭露出 `.jn` 入口漏检 `.jni` 声明段的类型健全性缺口：** 删去 `E0704-N11/case.jn` 的 `pub static G_DOC` 后 `check case.jn --allow-vnext` 零诊断（漏报 `E0704`），且 `.jni` 写 `pub const BAD: i64 = "hello"`、`.jn` 不重述直接使用时 `check case.jn` 零诊断通过而 `run case.jn --fn f` 报 `illtyped`；该问题与 `D271` 同源（`check_file.ts:frontendRun` 跳过 `jniSide.segs`），已写入 Q2 建议与 `D271` 同循环一并根治。
3. **同触点连带修复纳入（满足 SOP §4.3 4 项门槛）：** `frontend/blueprint_signature.ts:800-809` 第 3 节 `ImplDecl` 成员循环漏检 `.jn` 中未在 `.jni` 声明的 `pub const` 报 `E0115`，已单列为连带修复项纳入设计卡（约 8 行 + 1 反例）。
4. **`D266` 查出 `verify/decl_check/decl_rules.ts:100` 同源快捷分支：** `keyNorm`（`sigCompat`）仍将 `t.path[0] === selfName` 当作本 `impl` 的 `Self` 展开，导致单文件 `R01s` 在 `checkTraitImpl` 阶段也未发现歧义，已写入 Q1-A 同步清理。

## 流程摩擦

1. 第 0 步提示词 4b 与交接单 §完成标准 4 要求从本批次 `docs/orchestrator/batches/B-20261126-paired-sig-closeout/fuzz_seeds.json` 号段顺序取未用种子并规划追加，但该文件在 `STEP0_IMPL` 阶段尚未由编排器预创建（延迟至首次 `allocateFuzzSeed` 建表）；已按 `tools/orchestrator/store.ts:batchSeedRange("B-20261126-paired-sig-closeout")` 算出确定性号段 `[198873000, 198874000)`，规划实施期创建/追加登记 `198873000`，未改动全局 `docs/tests/fuzz_seeds.json`。
