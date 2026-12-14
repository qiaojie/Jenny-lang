# T-20261126-paired-sig-closeout：配对 `.jni` / `.jn` 比较收口（`D263`、`D264`、`D265` + `D266`、`D271`）

- **Agent：** `agy-code`
- **批次：** `B-20261126-paired-sig-closeout`（单任务，无依赖）
- **状态：** 🔎 自检通过，待独立验收（第 0 步设计卡定稿 @ `c3c9a261` / 核对补充 @ `d234ca8f`；编码提交 `a65eebbe`、`145f7533`、`ec3e4371`、`63b56f4a`、`338d087b`）
- **交接单：** [`T-20261126-paired-sig-closeout.md`](../../handoff/T-20261126-paired-sig-closeout.md)
- **分支与基准：** `orch/T-20261126-paired-sig-closeout`，起点 `HEAD` = `9bdcdffb`，决策单提交 `c3c9a261`（[`T-20261126-paired-sig-closeout_Q1.md`](../../orchestrator/batches/B-20261126-paired-sig-closeout/decisions/T-20261126-paired-sig-closeout_Q1.md)）（对照基准 `origin/develop`）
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
| 5 | `docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 5` | 历史验收探针，不改文件，纳入 `impact-predict` `expected_new_reject`（因包级检查 `a` 重述，三文件均由 0 错变为 `E0317`） |
| 6 | `docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 5` | 同上，纳入 `impact-predict` `expected_new_reject` |
| 7 | `docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 5` | 同上，纳入 `impact-predict` `expected_new_reject` |
| 8 | `docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/{a.jn,a.jni,case.jn}` | `pub const K: i64 = 4` | 同上，纳入 `impact-predict` `expected_new_reject` |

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
    1. `docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5g_foo_sig/case.jn`（`E0345`，`D271` 复现件）
    2. `docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5h_private_foo/case.jn`（`E0347`，`D271` 复现件）
    3. `docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5d_private_helper/case.jn`（`E0347`，既有负探针）
    4. `docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5f_pub_sig/case.jn`（`E0345`，既有负探针）
    5. `docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2_probes/d4b_decl_member_import_sig/case.jn`（`E0345`，既有负探针）
    6. `docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d262/t4_paired/case.jn`（`E0201`，既有负探针）
    7. `library/std/mem/mod.jn`（`W0203` 警告，0 错误 → `expected_other_change`）
    8. `library/archive/v2.0_std/prim/limits.jn`（原 8 错增 1 条 `E0311` → `expected_other_change`）
  - `jenny_decl` 段（1 处，仅 Q2-A 命中）：
    9. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/cases/r7_04_pub_alias_private_member/a.jn`（`E0347`，既有 `P-32` 规则 7 负探针：`a.jni` 的 `pub type Leak` 引用 `a.jn` 私有 `trait PrivTr`）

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
3. **`D265` + `D266`（根本解决，唯一入口；按用户决策 Q1 选 A 定稿）—— `verify/decl_check/decl_index.ts` + `frontend/blueprint_signature.ts` + `verify/decl_check/bounds.ts` + `verify/decl_check/decl_rules.ts` + `next/08`：**
   - **唯一归一真值源：** 在 `compiler/src/verify/decl_check/decl_index.ts` 抽取 `resolveAssocBindingResult(idx, hostTy, assocName, traitKey?)` 与 `resolveAssocChainResult(idx, hostTy, assocSegs, traitKey?, depth = 0)`，返回三态 `{ kind: "ok"; type: TypeExpr } | { kind: "ambiguous"; assocName: string; count: number } | { kind: "missing" }`（`resolveAssocBinding` / `resolveAssocChain` 改为其薄包装），供 `decl_check`、`borrow_cfg`、`blueprint_signature.ts` 全编译器共用，**零平行 `matchPat` 引擎**。
   - **`blueprint_signature.ts` 接入唯一入口并合并 `D258` 返工分支：**
     - 删除 `blueprint_signature.ts:142-145` 中 `if (env.selfType !== undefined && base === env.selfType) expandSelfAssoc(segs)` 特殊分支；
     - 在 `blueprintSignatureMismatches` 中用 `try { ... } finally { setActiveNames(savedNames); }` 保护 `verify/type_names.ts` 的 `activeNames`，复用同一名称表分别构建 `.jni` 侧 `bpIdx`（`[bp, ...otherModules]`）与 `.jn` 侧 `imIdx`（`[imWithBpFallback, ...otherModules]`，其中 `.jn` 显式写的绑定覆盖 `.jni`，仅缺失绑定名/未重述的 `impl` 与类型声明从 `.jni` 补齐）；
     - `ser()` 内统一处理两类投影：
       1. `Self.Name`（位于 `impl` 块内）：按本 `impl` 的 `env.selfAssoc`（显式知道所属 trait）展开，带 `seen` 环路保护；
       2. 具体投影 `Host.Name`（`declSegs < path.length` 或内建宿主如 `i64.Item`；含宿主别名、泛型实参如 `W<i64>.Item`、跨模块宿主 `d.Holder.Item`、多级投影 `Holder.Iter.Item`，无论出现在自由函数、本 `impl`、别的 `impl` 还是结构体字段中）：统一调 `resolveAssocChain(env.assocIdx, hostAst, tailSegs)`（不传 `traitKey`！），仅当存在**唯一**匹配 `impl` 绑定时归一为 `U` 再递归 `ser(U)`（带 `seen` 环路保护）；多匹配歧义（`ambiguous`）或缺失（`missing`）时不归一，保留规范宿主 + 尾段（绝不退化为宿主，也不借用本 `impl` 的 `Self` 绑定）。
   - **声明处歧义统一拦截（用户决策 Q1 选 A）：**
     - 在 `verify/decl_check/bounds.ts:walkTypes` 对所有非未装载外部宿主的具体关联投影 `TypeName`（`isUnresolvedConcreteProj(t)` 且 `!t.declKey?.startsWith("?")`，含 `TypeAliasDecl` 右侧等全部 `TypeExpr` 消费位）调用 `resolveAssocChainResult` 逐跳核查；命中 `kind === "ambiguous"` 时在 `tSpan` 直接报 **`E0345`**（指明宿主类型与存在 `count` 个同名关联类型实现；未装载外部宿主跳过不误拒；保持 `E0345-N320.jn` 期望码 `{E0345, E0211}` 不变）；
     - 清理 `verify/decl_check/decl_rules.ts:100` `keyNorm` 中的 `t.path[0] === selfName` 本地快捷展开分支：仅 `t.path[0] === "Self"` 走本 `impl` 的 `assoc`，具体投影 `Host.Name` 统一走 `resolveAssocChain`；
     - 同步在 `docs/design/specs/next/08_diagnostics_registry.md` `E0345` 行补一句说明并跑 `diag-sync`。
4. **`D271`（根本解决；按用户决策 Q1 选 A 纳入 Q2 同循环）—— `compiler/src/check_file.ts:frontendRun`（`check` 与 `run` 已共用此唯一入口）：**
   - `compiler/src/jenny.ts` 的 `cmdFrontend`（`:108`）与 `cmdRun`（`:181`）均直接调用 `frontendRun(file, true, ...)`，无需在两个子命令各写一份，也无需改动 `module/package.ts` 包装载结构。
   - 在 `check_file.ts:frontendRun` 中，当 `file.endsWith(".jn") && !depParseBlocked && fileClean(jnSide) && jniSide !== null && jniSide.fenceDiags.length === 0 && jniSide.segs.every((s) => s.parseDiagnostics.length === 0)` 时：
     - 对 `jniSide.segs` 的全部段（`jenny_decl` 与 `jenny_test`）逐段调 `checkModule(seg.ast, segBps, fileStem, pkg, allowVnext)`（其中 `segBps = segBlueprints(jniSide.file, jniSegInputs, seg.ast, jniBlueprintAsts)`，与 `check case.jni` 100% 同口径：测试区仅可见 `jenny_decl` 与包公开导入，绝不看到 `.jn` 私有项）；
     - **坐标映射与去重（防双偏移/重报）：** 因 `current.segs`（`.jn`）已先跑过 `checkModule` 并将全部包级/跨文件文件坐标诊断写入 `seen`，遍历 `jniSide.segs` 结果时先按原始坐标键 `rawKey` 查 `seen`（命中即跳过，防将包级文件坐标误再加 `lineOffset`），未命中且 `resolve(s.span.file) === resolve(jniSide.file)` 时再经 `toFileSpan(s.span, seg.segment)` 转为 `.jni` 真实文件行号并按文件坐标去重写入 `paired`（使用 `jniSide.lines`）。

### 3.1.1 规范修订拟稿（B 级，随编码同批落地并跑 `diag-sync`）

1. **`docs/design/specs/surface/02_modules_and_blueprint.md` §1**（第 30 行之后新增一条）：
   > - **`const` / `static` 禁重述**（2026-11-26 用户裁定，台账 `D264`）：配对模块中 `.jn` 不得重述 `.jni` 已声明的顶层 `const` / `static` 或 `impl` 关联常量，违者一律在 `.jn` 重述处报 **`E0317_DUPLICATE_NAME`**（不做逐成分一致性比较）；`.jn` 中未在 `.jni` 声明的 `pub const` / `pub static`（含 `impl` 内 `pub const`）仍报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**，私有项留在 `.jn` 不报；
2. **`docs/design/specs/next/08_diagnostics_registry.md` `E0317` 行（L96 末尾追加）：**
   > ；配对模块中 `.jn` 重述 `.jni` 已声明的顶层 `const` / `static` 或 `impl` 关联常量同报本码（2026-11-26 用户裁定，台账 D264）
3. **`docs/design/specs/next/08_diagnostics_registry.md` `E0345` 行（L124 末尾追加）：**
   > ；具体关联类型投影 `Host.Name` 在存在多个同名关联类型 `impl` 产生歧义无法归一时，于声明/类型位同报本码（next/01 §1.1 第 3 条，2026-11-26 用户决策 Q1 选 A，台账 D266）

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
| **FC-5** | 歧义具体投影声明位（已由 Q1 选 A 定稿）与 `checkTraitImpl`（`decl_rules.ts:100`） | `bounds.ts:walkTypes` 遍历全部非外部 `TypeExpr` 消费点（函数参数/返回、结构体字段、枚举载荷、类型别名右侧、局部标注、`impl` 签名等），具体投影（含多级链任意一跳）命中 `ambiguous` 必在声明 `tSpan` 报 `E0345`（未装载外部宿主跳过不误拒）；`decl_rules.ts:100` 仅对 `Self.Name` 用本 `impl` `assoc`，具体投影统一走 `resolveAssocChain` |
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

无。

> **已拍板记录（2026-11-26，提交 `c3c9a261`，决策单 [`T-20261126-paired-sig-closeout_Q1.md`](../../orchestrator/batches/B-20261126-paired-sig-closeout/decisions/T-20261126-paired-sig-closeout_Q1.md)）：** 用户拍板 **选 A**——
> 1. **Q1（`D266` 声明处歧义口径与码号）：** 在 `decl_index.ts`（`resolveAssocBindingResult` / `resolveAssocChainResult` 三态）+ `bounds.ts:walkTypes` 对多 `impl` 歧义具体投影在声明/类型位统一报 **`E0345`**（`next/08` `E0345` 行补一句，不新增诊断码；`E0345-N320.jn` 期望码 `{E0345, E0211}` 零破坏），同步清理 `decl_rules.ts:100` 的 `t.path[0] === selfName` 快捷展开分支；`blueprint_signature.ts` 复用同一归一入口不归一歧义投影；
> 2. **Q2（`D264` × `D271` 联动）：** 在 `check_file.ts:frontendRun` 同一循环中，以 `.jn` 为入口且配对 `.jni` 无解析错误时，一并检查配对 `.jni` 的 `jenny_decl` 与 `jenny_test` 全部段（同口径解决 `D271`、`D264` 删重述后 `E0704-N11` 与 `.jni` 错型常量逃过 `check .jn` 报 `illtyped` 的漏洞，以及 Q1 在 `check case.jn` 下同步于 `.jni` 声明处报 `D266`；全仓 368 对文件 0 误报，不改 `module/package.ts`）。

---

## 5. 全仓影响面预测（`impact-predict`，按已拍板方案 A 与第 0 步核对补充 #1/#2 实测校准）

说明（常规门禁 vs `--allow-vnext` 两遍对照）：
- 6 个内容变更文件（`E0515-P14/a.jn`、`E0704-N11/case.jn`、`E0118-N7/case.jn`、`E0118-N8/case.jn`、`E0515-P16/a.jni`、`E0515-P16/a.jn`）由 `impact_scan` 归入 `contentDiffers`，不计入可比差；
- **`expected_new_reject`（34 文件，默认与 `--allow-vnext` 两遍逐项完全相同）：**
  - `s11`/`s12`/`s14`/`s15` × `{a.jn, a.jni, case.jn}`（12 文件）：`D264` `.jn` 重述 `const K` 报 `E0317`；
  - `s20`/`s20b`/`s20c`/`s20d`/`s26` × `{a.jn, a.jni, case.jn}`（15 文件）：`docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/` 历史探针中 `a.jn` 声明 `impl Lim { pub const A; pub const B }` 而 `a.jni` 未声明，被第 0 步纳入的同触点连带修复（`impl` 未声明 `pub const` → `E0115`）检出（历史探针不修改）；
  - `r7_04/a.jn`（1 文件）：Q2-A `.jn` 入口检 `a.jni` `jenny_decl` 新增既有 `E0347`；
  - `d262/t4_paired`、`d4b`、`a5d`/`a5f`/`a5g`/`a5h`（6 文件）：`D271` `.jn` 入口检配对 `jenny_test` 新增既有测试区错误；
- **`expected_other_change`（默认 8 文件；`--allow-vnext` 为其精确子集 6 文件，不含前 2 个门禁相关 `.jni`）：**
  - 仅默认门禁变化（2 文件）：`E0118-N8/case.jni`（错误 3→2，删去配对 `case.jn` 重述 `@tls static` 后不再叠加配对 `E0109`）、`E0704-N11/case.jni`（错误 5→3，删去配对 `case.jn` 重述 `static shared(mutex)` 后不再叠加 2 条配对 `E0109`）；`--allow-vnext` 放开门禁故两文件无变化；
  - 默认与 `--allow-vnext` 同变化（6 文件）：`E0345-N320.jn`（第 0 步核对补充 #1：`D266` Q1-A 于第 24 行 `OwnedBuf.Item` 新增声明位 `E0345`，错误 2→3）、`E0301-N4/case.jn`（Q2-A 补检 `case.jni` `E0301`，错误 1→2）、`h74/a.jn`（Q2-A 补检 `a.jni` `E0515`，错误 3→4）、`h21_five_dims/case.jn`（Q2-A 补检 `case.jni` 2 条 `E0515`，错误 5→7）、`library/archive/v2.0_std/prim/limits.jn`（`D271`+Q2-A 补检 `limits.jni` `E0501`/`E0311`，错误 8→10）、`library/std/mem/mod.jn`（`D271` 补检 `mod.jni` `W0203` 警告，0 错 0→1 警）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/cases/r7_04_pub_alias_private_member/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s11_imported_const/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s12_qualified_const/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s14_dep_sig_named_const/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s15_dep_struct_field_named_const/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20_assoc_const_other_module/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20_assoc_const_other_module/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20_assoc_const_other_module/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20b_other_module_typeid_only/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20b_other_module_typeid_only/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20b_other_module_typeid_only/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20c_other_module_collide/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20c_other_module_collide/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20c_other_module_collide/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20d_other_module_compat/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20d_other_module_compat/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s20d_other_module_compat/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s26_qualified_assoc/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s26_qualified_assoc/a.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/s26_qualified_assoc/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/d262/t4_paired/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2_probes/d4b_decl_member_import_sig/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5d_private_helper/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5f_pub_sig/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5g_foo_sig/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/a5h_private_foo/case.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0118/E0118-N8/case.jni",
    "compiler/tests/spec_corpus/E0301/E0301-N4/case.jn",
    "compiler/tests/spec_corpus/E0345/E0345-N320.jn",
    "compiler/tests/spec_corpus/E0704/E0704-N11/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h74/a.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h21_five_dims/case.jn",
    "library/archive/v2.0_std/prim/limits.jn",
    "library/std/mem/mod.jn"
  ]
}
```

---

## 6. 编码实施、正交扫描与提交态 G4 自检

### 6.1 提交清单（均为根本解决，0 临时补丁）

| 切片 / 提交 | 范围与内容 | 修法性质 |
| :--- | :--- | :--- |
| **`a65eebbe`**（Slice 1 `D263`） | `compiler/src/frontend/blueprint_signature.ts` 新增 `implTypeParamDiffs` 比较配对 `impl` 级 `typeParams`（含约束别名/超 trait/类型并集/`const` 形参及跨多约束固有 `impl` 失败关闭）；新增 `E0114-N42`～`N45`、`E0114-P22` | 根本解决 |
| **`145f7533`**（Slice 2 `D271`+Q2-A） | `compiler/src/check_file.ts:frontendRun` 对 `.jn` 入口同循环检查配对 `.jni` 的 `jenny_decl` 与 `jenny_test` 全部段（段坐标映射 + 防双偏移去重，`check`/`run` 共用唯一入口）；新增 `E0345-N354`、`E0347-N44`、`E0345-N355` 及真实 CLI 测试 `compiler/tests/diagnostics/run_tests.ts` #23 | 根本解决 |
| **`ec3e4371`**（Slice 3 `D264`） | 同步 `docs/design/specs/surface/02_modules_and_blueprint.md` §1、`docs/design/specs/next/08_diagnostics_registry.md` `E0317`（出处补 `surface/02 §1`，`diag-sync` 幂等）；`blueprint_signature.ts` 对 `.jn` 重述 `.jni` 顶层 `const`/`static` 及 `impl` 关联常量报 `E0317`，连带补齐 `impl` 未声明 `pub const` 报 `E0115`；改写 4 处语料；新增 `E0317-N23`～`N26`、`P10`、`E0115-N5`～`N7` | 根本解决（含第 0 步纳入之连带修复） |
| **`63b56f4a`**（Slice 4 `D265`+`D266`） | 同步 `docs/design/specs/next/01_traits_and_generics.md` §1.1 第 3 条与 `next/08` `E0345`（出处补 `next/01 §1.1 第 3 条`）；`decl_index.ts` 提供三态 `resolveAssocBindingResult`/`resolveAssocChainResult`；`bounds.ts:walkTypes` 声明位歧义报 `E0345`；清理 `decl_rules.ts:100` `selfName` 捷径；`blueprint_signature.ts` 删除 `base === env.selfType -> expandSelfAssoc` 捷径，分侧建 `bpIdx`/`imIdx`（`try/finally` 恢复 `activeNames`）统一调 `resolveAssocChain`；新增 `E0114-P23`、`P24`、`E0345-N352`～`N353`、`N356`～`N357`、`P98` | 根本解决 |
| **`338d087b`**（全量回归对齐） | 对齐既有语料 `E0515-P16/{a.jni,a.jn}`（将 `impl Lim { pub const A; pub const B }` 迁入 `a.jni` 满足 `E0115`/`D264`）与 `compiler/tests/sema/flow_summary_tests.ts` `T55`（更新 `checkFile(.jn)` 对齐 Q2-A 双侧对称不翻倍，同时保留 `checkModule` 单层 `traitDefaultOnly` 隔离断言） | 既有测试对齐 |

### 6.2 失败关闭防线（FC-1～FC-8）落点核对

| 编号 | 代码落点（精确文件与行号） | 核对结论 |
| :--- | :--- | :--- |
| **FC-1** | `compiler/src/frontend/blueprint_signature.ts:376`（`implTypeParamDiffs`）、`:796-826`（配对 `impl` 含跨多约束固有块失败关闭） | 已落盘，经 `E0114-N42`～`N45`/`P22` 与 `M1` 锁定 |
| **FC-2** | `compiler/src/frontend/blueprint_signature.ts:868-891`（收集 `bpTopConstStatic`/`bpImplConsts`）、`:936-945`（顶层 `E0317`）、`:962-985`（`impl const` `E0317`/`E0115` 互斥） | 已落盘，经 `E0317-N23`～`N26`/`P10`、`E0115-N5`～`N7` 与 `M2` 锁定 |
| **FC-3** | `compiler/src/verify/decl_check/decl_index.ts:519,570`（唯一三态真值源）、`compiler/src/frontend/blueprint_signature.ts:154-175`（`resolveAssocChain` 统一归一 + 含宿主实参的 `concKey` 环路保护） | 已落盘，经 `E0114-P23`/`P24`、`L15` 与 `M3` 锁定 |
| **FC-4** | `compiler/src/frontend/blueprint_signature.ts:117-148`（`expandSelfAssoc` 仅限抽象 `Self.Name`，彻底删除 `base === env.selfType` 捷径） | 已落盘，经 `E0345-N352`/`N353` 与正交格锁定 |
| **FC-5** | `compiler/src/verify/decl_check/bounds.ts:1218-1235`（`walkTypes` 歧义具体投影声明位 `E0345`）、`compiler/src/verify/decl_check/decl_rules.ts:100`（仅 `t.path[0] === "Self"` 走本地 `assoc`，所有 `sigCompat` 调用点仅 `:339` 且已传 `idx`） | 已落盘，经 `E0345-N352`～`N353`、`N356`～`N357`/`P98` 与 `M4a`/`M4b` 锁定 |
| **FC-6** | `compiler/src/frontend/blueprint_signature.ts:725-783,999-1001`（`buildImAssocView` 分侧建 `bpIdx`/`imIdx`、`try/finally` 保存/恢复 `activeNames`） | 已落盘，E37 状态守卫 0 新增、`R03` 零串扰 |
| **FC-7** | `compiler/src/check_file.ts:212-233`（`frontendRun` 单点对 `.jn` 入口遍历 `jniSide.segs`，测试区仅传 `segBlueprints`） | 已落盘，经 `E0345-N354`/`N355`、`E0347-N44`、CLI #23 与 `M5` 锁定 |
| **FC-8** | `compiler/src/check_file.ts:221-229`（先查 `rawKey` 去重防包级坐标双偏移，再对 `.jni` 坐标调 `toFileSpan`） | 已落盘，`T55`（不翻倍）与 `E0345-N352`/`N353` 行号实测精确 |

### 6.3 G2 先红记录、语料改写与第 0 步补充核查

- **G2 先红基线实测（`c5863d1f` 上新增 23 条语料）：** `run 5/23` 通过（5 条防回归正/反锁：`E0114-P22`、`E0317-P10`、`E0115-N5`、`E0115-N7`、`E0345-P98`），**18/23 跑红**（`E0114-N42`～`N45`、`E0114-P23`～`P24`、`E0115-N6`、`E0317-N23`～`N26`、`E0345-N352`～`N357`、`E0347-N44`）；实现后全部 **23/23 通过**，且 `E0114-P22`/`P23`/`P24`、`E0317-P10`、`E0345-P98` 经 `jenny run --fn good` 实跑 `pass`。
- **语料改写（共 5 处，不计入新增拒绝）：**
  1. `compiler/tests/spec_corpus/E0515/E0515-P14/a.jn`：删重述 `pub const K: i64 = 5`（改后 `check`/`run` 仍零诊断通过）；
  2. `compiler/tests/spec_corpus/E0704/E0704-N11/case.jn`：删重述 `pub static G_DOC`（改后靠 Q2-A 检 `case.jni` 仍报 `E0704`）；
  3. `compiler/tests/spec_corpus/E0118/E0118-N7/case.jn`：删重述 `const HIDDEN`（改后仍报 `E0118`）；
  4. `compiler/tests/spec_corpus/E0118/E0118-N8/case.jn`：删重述 `@tls static HIDDEN`（改后仍报 `E0118`）；
  5. `compiler/tests/spec_corpus/E0515/E0515-P16/{a.jni,a.jn}`：原 `a.jn` 含 `impl Lim { pub const A; pub const B }` 而 `a.jni` 漏声明，按 `surface/02 §1`（`E0115` 连带修复 + `D264`）迁至 `a.jni`，改后 `E0515-P16` `check`/`run --fn good` 零诊断通过。
- **第 0 步核对补充 #2（全仓 `D266` 增补扫描）：** 补扫 `library/archive/` 与 `compiler/tests/` 下 `spec_corpus` 之外全部 `.jn`/`.jni`（共 151 个文件），多同名 `type Name = ...` 绑定宿主命中 **0 处**。
- **第 0 步核对补充 #3（`R01s` 与 `R01` 完整诊断码集合与位置实测）：**
  - **单文件 `R01s`（`E0345-N357.jn`）：** 共 4 错误——`12:53 E0345`（`Holder.Item` 歧义声明位）、`12:74 E0345`（`return 7` 值位）、`12:1 E0511`（`impl Gn for Holder` 未满足 `b`，因清理 `keyNorm` `selfName` 捷径后 `Holder.Item` 不再归一）、`15:10 E0345`（`return h.b()` 值位）；
  - **配对 `R01`（`E0345-N352`）：**
    - `check case.jn`：共 3 错误——`case.jn:15:3 E0114`（`fn Holder.b` 返回类型 `.jni Holder.Item` vs `.jn i64`）、`case.jni:18:17 E0345`（`Holder.Item` 歧义声明位）、`case.jni:16:1 E0511`（`impl Gn for Holder` 未满足 `b`）；
    - `check case.jni`：共 3 错误——`case.jni:18:17 E0345`、`case.jni:16:1 E0511`、`case.jn:15:3 E0114`（与 `check case.jn` **完全对称**，且与单文件 `R01s` 在 `.jni` 声明处报同码 `E0345`、同位置 `Holder.Item`）；
  - **配对自由函数 `E0345-N353`：** `check case.jn` 报 `case.jn:11:13 E0345` + `case.jni:8:13 E0345`（无 `E0114`/`E0511`）；`check case.jni` 报 `case.jni:8:13 E0345`。

### 6.4 正交扫描与 `D258` 探针实测

- **`D258` 既有探针集实测：** `run_probes.mjs` 25/25 通过（原误拒探针 **`L15_free_fn_conc_proj_vs_conc` 翻绿 `expect=- got=-`**；仅 `X02` 为已知 `G-38` 观察项）；`run_probes_rework.mjs` 全部 9 条 `R01`～`R08` 符合预期（`R01`/`R01s`/`R02` 均 `run=1` 拒绝执行，`R05`/`R06`/`R07` 均 `run=0 pass`）。
- **正交矩阵 12 格（导出副本隔离目录实测）：**
  - `D263`：`o_d263_bound_alias_eq`（`-`）、`o_d263_supertrait_eq`（`-`）、`o_d263_union_diff`（`E0114`）、`o_d263_priv_helper_impl_ok`（`-`）；
  - `D264`：`o_d264_pub_vs_pkg_restate`（`E0317`）、`o_d264_const_vs_static_cross`（`E0317,E0704`，非 `@tls static` 同步检出 `E0704`）、`o_d264_priv_const_ok`（`-`）、`o_d264_impl_priv_const_ok`（`-`）；
  - `D265`/`D266`：`o_d265_alias_host_nullable`（`-`）、`o_d266_struct_field_ambig`（`E0345`）、`o_d266_self_item_unambig_in_two_traits`（`-`）；
  - `D271`+Q2-A：`o_d271_q2_bad_const_in_jni`（`E0345`）。

### 6.5 六刀独立撤回变异实测（导出副本 `338d087b`）

| 变异刀 | 撤回目标 | 实测转红结果 |
| :--- | :--- | :--- |
| **M1（`D263`）** | 跳过 `implTypeParamDiffs` | `E0114-N42`～`N45` **0/4 全部转红**（均缺 `E0114`） |
| **M2（`D264`）** | 禁用顶层与 `impl` `const`/`static` `E0317` 分支 | `E0317-N23`～`N26` **0/4 全部转红**（均缺 `E0317`） |
| **M3（`D265`）** | 禁用 `blueprint_signature.ts` 具体投影 `resolveAssocChain` | `E0114-P23`、`E0114-P24` **0/2 全部转红**（均多 `E0114`） |
| **M4a（`D266` 声明位）** | 禁用 `bounds.ts:walkTypes` `ar.kind === "ambiguous"` | `E0345-N356`、`N352`、`N353` **3 条转红**（均缺 `E0345`） |
| **M4b（`D266` `keyNorm`，补充 #4）** | 恢复 `decl_rules.ts:100` `t.path[0] === selfName` 捷径 | `E0345-N357`、`E0345-N352` **0/2 全部转红**（均缺 `E0511`） |
| **M5（`D271`）** | 禁用 `check_file.ts:frontendRun` `.jn` 入口 `jniSide.segs` 循环 | `E0345-N354`、`E0347-N44`、`E0345-N355` **0/3 转红**；真实 CLI 套件 `tests/diagnostics/run_tests.ts` 失败（`a5g check 应退出 1，实际 0`） |

### 6.6 提交态全量 G4 实测（导出副本 `338d087b`，对照 `9bdcdffb`）

- **`patch_census.py`：** `S=51, F=21, T=6, R=300, W=108, K=38, G=9`（相对基准 `9bdcdffb` **全部 7 项 0 增量**）。
- **`docs_audit.ts`：** `AGENTS.md` 5.0 KB、`MEMORY.md` 36.7 KB（§1 6.4 KB），核心文档失效链接 **0 个**（153 文件）。
- **全量 `node tools/regress.ts`：** **41 / 41 全部通过**（总耗时 268.5s）：
  - E1 `grammar-check` / E2 `diag-check`（139 码 / 28 别名 / 25 panic 名）/ E3 `attr-check`（11 属性）/ E26 `builtin-check`（56 类 / 3 错误 / 50 常量 / 352 方法）全绿；
  - E9 语义全绿；E11 诊断格式 **23 项通过**（含 #23 真实 CLI 入口测试）；E16 规范语料 **2311 条**（`run 2282/2282`、gap `25`、known `4`）；E19 `tsc` 0 错误；E23/E24 健全性缺陷 `0/0`；E34 能力跳过 `0`；E36 `typeOf` 冲突 `0`；E37 模块状态守卫 15/15；E40 约束唯一入口守卫 0 绕过；
  - **`node tools/regress.ts --catalog`：** 出处 309 个 ID，清单 309 个 ID，一致。
- **`impact_scan.ts`（`9bdcdffb` vs `338d087b`）：**
  - 默认门禁：可比 5356，相同 5314，新增拒绝 34，新增接受 0，其他变化 8（相对 §5 `impact-predict` **预测外差异 0**）；
  - `--allow-vnext`：可比 5356，相同 5316，新增拒绝 34，新增接受 0，其他变化 6（相对 §5 `impact-predict` **预测外差异 0**）。
- **新种子 fuzz：** 从本批次 [`fuzz_seeds.json`](../../orchestrator/batches/B-20261126-paired-sig-closeout/fuzz_seeds.json)（号段 `[198873000, 198874000)`）登记首颗种子 **`198873000`**（`phase: "IMPLEMENTING"`），实跑 `node tools/fuzz.ts --n 3000 --seed 198873000 --show 0`：语料种子 2043、变异体 2203（跳过 797）、累计 207387 步、R5b 不可达变多 `0`、健全性缺陷 **0（内存）/ 0（类型）**。

### 6.7 没做 / 交接

- 未修范围外基线内部崩溃 [`D290`](../../ledger/compiler.md#d290)（`.jn` 调 `.jni` 声明的无 `self` 关联函数 `Lim.get()` 抛 `TyCoverageError`），已按 `ledger_seq.ts alloc` 领号登记开放，待另行排期。
- 未触碰历史验收探针目录 `docs/tests/` 中的旧文件（`s11`～`s15`、`s20`～`s20d`/`s26`、`r7_04`、`h74`、`h21`、`d262`/`d4b`/`a5d`～`a5h`），其预期诊断变化已逐条纳入 §5 `impact-predict`。

---

## 需留意事项（告知）

1. **新登记范围外基线崩溃 [`D290`](../../ledger/compiler.md#d290)（第 0 步核对补充 #7）：** 配对 `.jn` 调用 `.jni` 声明的无 `self` 关联函数（如 `impl Lim { pub fn get() -> i64 }` → `Lim.get()`）时 `jenny check` 抛 `TyCoverageError`（`CallExpr` 无类型），已按 `node tools/ledger_seq.ts alloc D 1` 领号登记为 `D290`（开放），本单未修；`D264` 语料已避开该写法。
2. **`D266` 清理 `keyNorm` 与配对失败关闭的连带诊断（第 0 步核对补充 #3）：** 按 Q1-A 与补充 #3，歧义 `Holder.Item` 不再归一后，在 `R01s`（单文件）除声明位 `E0345` 外会连带报 `E0511`（`impl Gn for Holder` 与 trait `Self.Item` 签名不匹配），在 `R01`（配对，`.jni` 写 `Holder.Item`、`.jn` 写 `i64`）除 `.jni` 声明位 `E0345` 与 `E0511` 外会连带在 `.jn` 处报 `E0114`；未新增任何未裁定的抑制规则，`check case.jn` 与 `check case.jni` 结论完全对称。
3. **`next/01 §1.1 第 3 条` 同步补句（第 0 步核对补充 #6）：** 除 `next/08` `E0317`/`E0345` 出处列与说明外，已按 `spec_change_sop` §3 第 3 步与补充 #6 在 `docs/design/specs/next/01_traits_and_generics.md` §1.1 第 3 条正文同步补一句“若宿主存在多个提供同名关联类型的 `impl` 产生歧义，则不归一并在声明/类型位报 `E0345_TYPE_MISMATCH`（用户 2026-11-26 Q1-A，台账 D266）”，措辞与决策单 Q1-A 完全一致，交验收线核对。
4. **连带修复 `impl` 未声明 `pub const` → `E0115` 检出 1 条语料与 15 个历史探针文件：** `E0515-P16/a.jn` 与 `docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/{s20,s20b,s20c,s20d,s26}/a.jn` 均存在 `a.jn` 写 `impl Lim { pub const A; pub const B }` 而 `a.jni` 漏声明的既有问题；本单已将 `E0515-P16` 迁至 `a.jni`（`check`/`run` 全绿），5 个历史探针目录（15 文件）维持只读并补录进 §5 `impact-predict`。
5. **既有单测 `T55`（`flow_summary_tests.ts`）对齐 Q2-A：** `T55` 原断言 `checkFile(.jn)` 不检查 `.jni` 声明区 `BadS`；按用户决策 Q2-A，`checkFile(.jn)` 与 `checkFile(.jni)` 对 `.jni` `jenny_decl` 结论现已对称（均恰报 2 条 `E0203` 不翻倍），同时新增 `checkModule(.jn, [bp])` 断言（恰报 1 条 `E0203`）继续锁死 `D247-C` 单层 `traitDefaultOnly` 隔离不变式。

## 流程摩擦

无（编码阶段无新增流程摩擦；第 0 步首轮关于批次 `fuzz_seeds.json` 尚未预建的摩擦已在第 0 步上报，不重复上报）。
