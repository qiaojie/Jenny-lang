# 任务日志：T-20261119-paired-attrs-d211

- **任务：** `T-20261119-paired-attrs-d211`（配对属性分为声明属性与实现属性 U1、`.jn` 重述 `trait` 和类型别名须一致 `D211`）
- **分支 / 起点：** `fix-1118` @ `49be1658`
- **实现提交：** `73d9ecc5`
- **执行者：** `antigravity-noen`
- **状态：** 自检通过，待独立验收

---

## 1. G0 开工检查

- 分支：`fix-1118`（起点 `49be1658`，接在交接单提交之后）。
- 工作区状态：仅 `jenny.code-workspace` 有工作区本地未暂存改动（未触碰、未暂存），其余干净。
- 起点基线：`373aaa41`（配对一致性单验收通过）刚实测 `regress --full --with-cli` **39 / 39**，E16 1703 条（run 1647/1647），`--catalog` 309/309 一致。

---

## 2. G1 修复表（改代码前写定）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增语料 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `U1`（配对属性分类，用户 2026-11-19 裁定取 B） | `next/09` 未区分声明属性与实现属性；`blueprint_signature.ts:attrDiffs` 把全部属性纳入比较，导致 `.jn` 单独写 `@safe` 误报 `E0114`；`mergePairedAst` 覆盖 `.jn` 的实现属性；`rd_parser.ts:checkAttributes` 未拦 `.jni` 上的实现属性 | 属性真值源 `next/09` → `registry_sync.ts` → `registry.gen.ts`；配对比较 `blueprint_signature.ts:attrDiffs`（函数、方法及重述类型上的声明属性）；配对合并 `package.ts:mergePairedAst`；解析期属性附着检查 `rd_parser.ts:checkAttributes`；`check_file.ts` 配对文件 `E0112` 透传 | `next/09` §2 新增“类别”列（`声明`/`实现`/`待定`/`—`），`attr-sync` 生成 `AttrSpec.category`；编译器只读 `ATTRIBUTES` 生成物，不硬编码属性名单。`attrDiffs` 仅比较 `category === "声明"` 的属性（函数、方法、重述类型同口径）；`mergePairedAst` 合并函数与方法时保留 `.jni` 声明属性 + `.jn` 实现属性；`rd_parser.ts:checkAttributes` 在 `.jni` 文件上遇到 `category === "实现"` 报 `E0112`；`check_file.ts` 透传配对文件解析期的 `E0112` | **根本**（分类源自单一真值源 `next/09` 生成物，各消费点均为唯一定义处，不硬编码属性名单） | `W0201-P6`（配对形态 `.jn` 单独写 `@safe("…")` 且函数体确有 guard 逃逸：零诊断且无 `W0201`，`mode: run` 断言值）；`E0112-N13`（`.jni` 写 `@safe("…")` 报 `E0112`）；既有 `E0114-P6`/`N15`/`N16` 保持不变；留出探针 `c01_safe_only_jn` 转零诊断 | 已关闭（待独立验收） |
| `D211`（`.jn` 重述 `trait` 与类型别名须一致，用户 2026-11-19 裁定取 A） | `blueprint_signature.ts` 的重述类型检查只覆盖 `StructDecl` / `EnumDecl` / `ErrorDecl`，漏掉 `TraitDecl` 与 `TypeAliasDecl` | 配对 `.jni` / `.jn` 中重述的 `StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl` | 在 `blueprint_signature.ts` 将 `TraitDecl`（可见性、声明属性、类型形参与约束、关联类型、全部方法签名复用 `fnDiffs` 口径）与 `TypeAliasDecl`（可见性、声明属性、类型形参与约束、目标类型，含类型集别名）纳入重述检查，按 `D199` 类型身份比较，不一致报 `E0114` | **根本**（归入 `blueprint_signature.ts` 唯一定义处） | `E0114-N21`（trait 方法返回类型不同）、`E0114-N22`（trait 多一个方法）、`E0114-N23`（类型别名目标不同）、`E0114-P8`（完全一致的 trait 与类型别名重述正例，`mode: run` 断言值）；留出探针 `e04_alias_restated_diff`、`e05_trait_restated_diff` 转 `E0114` | 已关闭（待独立验收） |

### 2.1 同类扫描：重述类型（`struct` / `enum` / `error` / `trait` / `type`）上的声明属性

- **现状：** 起点 `49be1658` 上 `typeBodyDiffs` 未调用 `attrDiffs`，重述 `struct` / `enum` 上的声明属性（如 `@repr(C)`、`@non_suspendable`）未参与配对比较。
- **处理：** 按 U1 同一规则（声明属性在 `.jn` 可省略沿用 `.jni`，两侧都写须一致，`.jn` 不可新增），在 `typeBodyDiffs`、`traitDiffs`、`typeAliasDiffs` 统一调用 `attrDiffs(bp.attrs, im.attrs)`。无需新裁定。

### 2.2 规范变更触点清单（B 级，用户 2026-11-19 已裁定）

1. [x] `docs/design/specs/next/09_attributes_registry.md`：§2 增“类别”列（`声明`：`@tls`/`@operator`/`@builtin`/`@non_suspendable`/`@repr`；`实现`：`@safe`；`待定`：`@dynamic`；`—`：其余 4 项）；§3 写明七列格式与实现属性只附着在有函数体的 `.jn` 声明上、写在 `.jni` 报 `E0112`。
2. [x] `compiler/src/attributes/registry_sync.ts` 解析 7 列并生成 `AttrSpec.category`；跑 `attr-sync` 更新 `compiler/src/attributes/registry.gen.ts`。
3. [x] `docs/design/specs/surface/02_modules_and_blueprint.md` §1：“属性”改为只针对声明属性并补实现属性只写在 `.jn`（写在 `.jni` 报 `E0112`）；“类型体”补 `trait` 与类型别名。
4. [x] `docs/design/specs/next/08_diagnostics_registry.md`：`E0112` 补“实现属性写在 `.jni`”；`E0114` 补 `trait` / 类型别名重述与声明属性口径。
5. [x] 跑 `grammar-check`、`diag-check`、`attr-check`、`builtin-check` 四项校验全绿。

---

## 3. G2 先红实测（起点 `49be1658`）

在修改编译器逻辑之前运行新增 6 条语料，**5 条目标格全部跑红**（`E0114-P8` 正例通过）：
- `W0201-P6`：多 `E0114`（`.jn` 写 `@safe` 被误拦）；
- `E0112-N13`：缺 `E0112`（`.jni` 写 `@safe` 未拦）；
- `E0114-N21`、`E0114-N22`、`E0114-N23`：缺 `E0114`（重述 `trait` / 类型别名未比较）。

---

## 4. G3 实现与留出探针验证

- 改动文件：`docs/design/specs/next/09_attributes_registry.md`、`docs/design/specs/next/08_diagnostics_registry.md`、`docs/design/specs/surface/02_modules_and_blueprint.md`、`compiler/src/attributes/registry_sync.ts`、`compiler/src/attributes/registry.gen.ts`、`compiler/src/frontend/rd_parser.ts`、`compiler/src/frontend/blueprint_signature.ts`、`compiler/src/module/package.ts`、`compiler/src/check_file.ts`。
- 实测：
  - `W0201-P6`：`jenny check` 零诊断（既无 `E0114` 也无 `W0201`），`jenny run --fn good` `✓ good：pass`；
  - `E0114-P8`：`jenny run --fn good` `✓ good：pass`；
  - 留出探针：`c01_safe_only_jn` 转零诊断；`e04_alias_restated_diff`、`e05_trait_restated_diff` 转 `E0114`。

---

## 5. G4 提交态自检、影响面与撤回变异（基于 `git archive 73d9ecc5` 导出副本）

### 5.1 门禁实测

| 项 | 结果 |
| :--- | :--- |
| `node tools/regress.ts`（导出副本） | **39 / 39 项通过**（总耗时 128.8 秒） |
| `node tools/regress.ts --catalog`（导出副本） | 出处 309 个 ID，清单 309 个 ID，一致 |
| 四项真值源校验 | `grammar-check`、`diag-check`（134 码）、`attr-check`（11 属性）、`builtin-check`（27 类 / 352 方法）全部通过 |
| E16（规范语料） | 1709 条：run 1653/1653、gap 52、known 4，覆盖 126 / 126 码 |
| E19（类型检查） | `tsc 0 错误` |
| E23（参考执行·差分） | 接受且干净 375（+2），**健全性缺陷 0（内存）/ 0（类型）** |
| E24（差分模糊） | 接受 133（干净 100，未验证 33），**健全性缺陷 0（内存）/ 0（类型）** |
| E37（模块级状态登记守卫） | 15 项一致 |
| E39（算符 / 方法成对同构矩阵） | 71 格，已登记差异 0，不符 0 |
| 新 fuzz 种子（`--n 3000 --seed 20261196 --show 0`） | 变异体 2387（种子 1611）；接受 399（干净 304，未验证 95），**健全性缺陷 0（内存）/ 0（类型）**；R5b 0 |

### 5.2 全仓 `impact_scan`（`49be1658` ↔ `73d9ecc5` 导出副本）

- 文件：当前树 3635 个；可比 3623 个；只在当前有 12 个（新增 6 条语料）；内容不同 0。
- 结果：**相同 3616；新增拒绝 4；新增接受 2；其他诊断变化 1**。`library/builtin/`、`library/std/`、`benchmarks/`、既有语料零变化。
- 逐条对账：
  - 新增拒绝（4）：`docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e04_alias_restated_diff/case.{jn,jni}`、`e05_trait_restated_diff/case.{jn,jni}`（均报 `E0114`，对应 `D211`）。
  - 新增接受（2）：`docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/c01_safe_only_jn/case.{jn,jni}`（原 `E0114` 消失，对应 `U1`）。
  - 其他诊断变化（1）：归档文件 `library/archive/v2.0_std/ffi/c_abi.jn`（原有 54 错 → 61 错，新增 7 条 `E0112` 为配对 `c_abi.jni` 上旧 v2.0 `@bits` / `@extern_c` 由 `check_file.ts` 透传所致，非新增拒绝）。

### 5.3 补丁指标（`patch_census.py`：`73d9ecc5` vs `49be1658` 导出副本）

| 指标 | S | F | T | R | W | K | G |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| 起点 `49be1658` | 51 | 22 | 6 | 271 | 103 | 36 | 9 |
| 当前 `73d9ecc5` | 51 | 22 | 6 | 271 | 103 | 36 | 9 |
| 增减 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

7 列全部 +0，未新增属性名单常量、按语法形状分派或旁注表。

### 5.4 撤回变异（导出副本上执行，4 刀全红）

1. **M1（`U1`：撤回 `blueprint_signature.ts:attrMap` 的 `DECL_ATTR_NAMES` 过滤）：** `W0201-P6` `check` 退出码 1（误报 `E0114`）→ 红。
2. **M2（`U1`：撤回 `rd_parser.ts` 对 `.jni` 实现属性的 `E0112` 检查）：** `E0112-N13` `check` 退出码 0（漏报 `E0112`）→ 红。
3. **M3（`D211`：绕过 `traitDiffs`）：** `E0114-N21` `check` 退出码 0（漏报 `E0114`）→ 红。
4. **M4（`D211`：绕过 `typeAliasDiffs`）：** `E0114-N23` `check` 退出码 0（漏报 `E0114`）→ 红。

---

## 6. 没做 / 交接

- **实现提交：** `73d9ecc5`（分支 `fix-1118`）。
- **声称关闭项：** `U1`（`D195` 属性分类返工）、`D211`。
- **G2 / G4 摘要：** G2 先红 5 条语料；G4 导出副本 `regress` 39/39、`--catalog` 309/309 一致、四项 `*-check` 全过、新种子 `20261196` 缺陷 0/0、`impact_scan` 逐条对账无越界、4 刀撤回变异全红。
- **修法性质汇总：** 根本 2 项、补丁 0 项、临时措施 0 项；`patch_census` 7 列全部 +0；无新登记/退役临时措施。
- **已知未做：** 无（不碰 `D210`、`D208`、`D209`、`D193`，不给 `@dynamic` 定类别）。
- **状态：** 自检通过，待独立验收（下一步交 `claude-acceptance`）。
