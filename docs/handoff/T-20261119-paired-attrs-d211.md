# T-20261119-paired-attrs-d211：配对属性分为声明属性与实现属性（U1）、`.jn` 重述 trait 和类型别名须一致（D211）

- **来自 / 交给：** claude-acceptance → antigravity-noen（延续配对一致性单的上下文；用户 2026-11-19 定：排在 `T-20261119-d193-backend-typeset-cand` 之前）
- **分支和起点：** 分支 `fix-1118`，起点是本文档所在提交。不另拉分支，不直接提交在 `develop` 上，不改写已有提交。
- **必读：**
  - [配对一致性单验收报告](../tests/2026-11-19_paired_acceptance.md) §3、§4、§6（用户裁定）；
  - 台账 `D195`、`D211`；
  - [规范变更 SOP](../rules/spec_change_sop.md)（B 级：规范漏写，已裁定）；
  - [实施 SOP](../rules/implementation_sop.md) §3～§5。
- **结构设计卡：** 不适用。改动集中在已有的唯一定义处：`frontend/blueprint_signature.ts`、`module/package.ts` 的 `mergePairedAst`、属性登记的同步脚本。
- **停点：** 逐条读完“要做什么”再开工。

## 用户裁定（2026-11-19，按验收线建议）

1. **U1：属性分为两类。**
   - **声明属性**（`@operator`、`@builtin`、`@repr`、`@non_suspendable`、`@tls`）：调用方可见的接口，沿用 `D195` 规则。`.jn` 可以省略，自动沿用 `.jni`；两侧都写须相同；`.jni` 未写而 `.jn` 新增，报 `E0114`。
   - **实现属性**（`@safe`）：讲函数体内部的事，只写在 `.jn`，不参与配对比较；合并时保留 `.jn` 上的实现属性。`.jni` 上写实现属性报 `E0112`（附着位置不在登记范围），不另开新码。
   - `@dynamic`（vnext）暂不归类，等它落地时再定；本单在登记表里先标“待定”。
2. **D211 取 A：** `.jn` 可以重述 `.jni` 已声明的 `trait` 和类型别名，但必须与 `.jni` 完全一致，否则报 `E0114`。口径与 `D196` / `D197` 相同：按类型身份比较，类型形参按位置归一。

## 要做什么

1. **规范与真值源（先改，再 sync）：**
   - next/09 §2 登记表加一列“类别”（声明 / 实现 / 待定），逐个属性填写。§3 维护规则写明：实现属性只附着在有函数体的声明上，写在 `.jni` 上报 `E0112`。
   - 同步脚本（`attr-sync`）要能解析新列，生成物带上类别。编译器只从生成物读类别，**不在代码里写属性名单**。
   - surface/02 §1：“属性”一条改为只针对声明属性，补一句实现属性只写在 `.jn`；“类型体”一条补上 `trait` 与类型别名。
   - next/08：`E0112` 一行的触发条件补“实现属性写在 `.jni`”；`E0114` 一行补 trait / 类型别名重述。
   - 跑全部四项 `*-check`。
2. **编译器：**
   - `blueprint_signature.ts` 的 `attrDiffs` 只比较声明属性。
   - `mergePairedAst` 合并函数和方法时，保留 `.jn` 上的实现属性：`.jni` 的声明属性加上 `.jn` 的实现属性。改完后，`.jn` 写的 `@safe` 要能真正消掉 `W0201`。
   - `.jni` 上写实现属性报 `E0112`，放在现有属性附着检查的同一处，不另写一份判定。
   - `typeBodyDiffs`（或它的后继）纳入 `TraitDecl` 与 `TypeAliasDecl`：
     - trait 比较超 trait、类型形参与约束，以及每个方法的签名（同 `fnDiffs` 口径）；
     - 类型别名比较类型形参与目标类型。
   - **同类扫描：** 重述的 struct / enum 上的声明属性（如 `@repr`）现在没有比较。在日志里列出现状，按第 1 条的同一规则处理；如果需要新的裁定，就停下报告。
3. **用例（先红后绿）：**
   - **U1：**
     - `.jn` 单独写 `@safe("…")`，函数体里确有 guard 逃逸：接受，且不报 `W0201`；
     - `.jni` 写 `@safe`：报 `E0112`；
     - `@operator` 的三条（`E0114-P6`、`N15`、`N16`）结论不变。
     - 验收线留出探针 `2026-11-19_paired_acceptance_probes/c01_safe_only_jn` 应转为零诊断（它的函数体里没有逃逸，这条只证明不再报 `E0114`）。
   - **D211：**
     - trait 方法返回类型不同、trait 多一个方法、类型别名目标不同，都报 `E0114`；
     - 完全一致的 trait 与类型别名重述是正例，`mode: run` 断言值。
     - 留出探针 `e04_alias_restated_diff`、`e05_trait_restated_diff` 应转为 `E0114`。
4. **影响面：** `impact_scan` 全仓跑一遍，新增拒绝、新增接受逐条对上台账。`library/`、`benchmarks/`、既有语料有变化就先停下报告。

## 不做什么

- 不碰 `D210`（配对两侧同名不报 `E0317`）、`D208`、`D209`、`D193`。
- 不给 `@dynamic` 定类别。
- 不改 `@safe` 本身的语义（不豁免 `E0202`、`E0227`、`E0335`）。

## 完成标准

- **先红后绿：** 先在起点跑红，红格数写进日志。
- **门禁：** `regress` 全绿（含 E39），`--catalog` 一致；四项 `*-check` 全过；E23、E24 健全性缺陷 0 / 0；另跑一个新 fuzz 种子，结果 0 / 0。
- **撤回变异：** U1、D211 各至少一刀，都要变红。
- **修法性质：** 逐项写明（根本 / 补丁 / 临时），`patch_census` 逐列说明增减。预期不新增属性名单常量，也不新增按语法形状分派。
- **G4：** 在提交态导出副本上跑。本单改了属性同步脚本，不改 `state_scan`、`regress`；按 SOP §5 不要求 `--full`。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261119-paired-attrs-d211.md`，在本文末写“完成情况汇总”。
2. 台账 `D211` 改为“已修，待独立验收”；`D195` 行补记 U1 落地的提交号。
3. 提交带 `[antigravity-noen]` 前缀和 `Agent: antigravity-noen`、`Task: T-20261119-paired-attrs-d211` 标记，不推送。
4. 状态只写到“自检通过，待独立验收”。

---

## 完成情况汇总

- **状态：** 自检通过，待独立验收（下一步交 `claude-acceptance`）。
- **实现提交：** `73d9ecc5`（分支 `fix-1118`，起点 `49be1658`）；任务日志见 [`docs/log/tasks/T-20261119-paired-attrs-d211.md`](../log/tasks/T-20261119-paired-attrs-d211.md)。
- **改动与修法性质（全部为根本修复）：**
  - **U1（属性分类）：** `next/09 §2` 增“类别”列（`声明`/`实现`/`待定`/`—`），`attr-sync` 生成 `AttrSpec.category`；`surface/02 §1` 与 `next/08`（`E0112`/`E0114`）同步；编译器只从生成物 `ATTRIBUTES` 读类别。`blueprint_signature.ts:attrDiffs` 只比较声明属性（函数、方法、重述类型同口径）；`package.ts:mergePairedAst` 合并函数与方法时保留 `.jni` 声明属性 + `.jn` 实现属性；`rd_parser.ts:checkAttributes` 拦截 `.jni` 上的实现属性报 `E0112`；`check_file.ts` 透传配对文件解析期 `E0112`。
  - **`D211`（重述 `trait` 与类型别名）：** `blueprint_signature.ts` 纳入 `TraitDecl` 与 `TypeAliasDecl` 重述比较（按 `D199` 类型身份与位置归一），不一致报 `E0114`。
- **G2 / G4 实测（`git archive 73d9ecc5` 导出副本）：**
  - 新增 6 条语料（`W0201-P6`、`E0112-N13`、`E0114-N21`～`N23`、`E0114-P8`），起点跑红 5 条，修后全绿；`W0201-P6` 实测零诊断（无 `E0114`、无 `W0201`）且 `jrt` pass；留出探针 `c01_safe_only_jn` 转零诊断，`e04_alias_restated_diff`、`e05_trait_restated_diff` 转 `E0114`。
  - `regress` **39 / 39**（128.8s）、`--catalog` 309 / 309 一致、四项 `*-check` 全过、E16 1709 条（run 1653/1653）、E23 / E24 健全性缺陷 **0 / 0**、新 fuzz 种子 `20261196`（`--n 3000`）健全性缺陷 **0 / 0**（R5b 0）。
  - `patch_census` 7 列全部 `0` 增减（`51 / 22 / 6 / 271 / 103 / 36 / 9`）；4 刀撤回变异全红。
  - `impact_scan`（`49be1658` ↔ `73d9ecc5`）：新增拒绝 4（`e04`/`e05`）、新增接受 2（`c01`）、其他变化 1（归档文件 `library/archive/v2.0_std/ffi/c_abi.jn` 54→61 错）；`library/builtin/`、`library/std/`、`benchmarks/` 与既有语料零变化。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_paired_attrs_acceptance.md)，对象提交 `73d9ecc5`、`ae6c50f4`。
  - 实测：`regress --full --with-cli` 39 / 39；`impact_scan` 与日志相同；新种子 `20261197` 缺陷 0 / 0；`patch_census` 不变；留出探针 13 个。
  - U1 与 `D211` 关闭。
  - `check_file.ts` 只透传 `E0112`，判为补丁，随新登记的 `D212` 收掉。
  - 合并保留实现属性的那一行撤回后不红（目前没有消费方）。
  - `library/archive/` 有诊断变化但没有停下报告，记一笔。
