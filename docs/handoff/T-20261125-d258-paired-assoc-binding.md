# T-20261125-d258-paired-assoc-binding：修复 D258——配对 `.jni` / `.jn` 的 `impl` 关联类型绑定不一致时报 `E0114`

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261125-s2-wave1b` 第 2 单。依赖第 1 单 [`T-20261125-assoc-proj-category`](./T-20261125-assoc-proj-category.md)（两单都动关联类型解析，串行避免冲突）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261125-d258-paired-assoc-binding`，起点含第 1 单。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** 规范澄清（见“用户已定”）：surface/02 §1“签名与声明一致”与 next/08 `E0114` 行补写“`impl` 关联类型绑定”这一比较成分，不新增诊断码。规范文字与编译器、语料同批切换。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。
- **落地的提案：** 无。

## 背景

`D258`（Major，类型健全，基线既有）是 `D247` + `D248` 复核轮留出探针查出的。配对 `.jni` 与 `.jn` 对同一个 `impl` 写了不同的关联类型绑定，蓝图一致性检查不报：

```jenny
// dep.jni
impl Gt for Holder { type Item = str; fn get(self) -> Self.Item }
// dep.jn
impl Gt for Holder { type Item = i64; fn get(self) -> i64 { return 42 } }
```

另一模块按蓝图把 `dep.via_gt(h)` 当 `str` 用。`jenny check dep.jn` 和 `jenny check case.jn` 都零诊断，`jenny run case.jn --fn f` 报 `illtyped`。`.jn` 侧写 `fn get(self) -> Self.Item { return 42 }` 时，`dep.jn` 经关联类型歧义失败关闭报 `E0345`，但位置和原因都不对。2026-11-25 在 `develop` @ `e433041b` 上复跑验收探针 `C10`，同模块配对仍只报 `E0345`。

台账线索：`frontend/blueprint_signature.ts` 的蓝图一致性比较没有覆盖 `AssocTypeBinding`，也没有按绑定展开 `Self.Item` 再与具体返回类型比较。第 0 步须实测核实。

## 必读

- [surface/02](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §1“签名与声明一致”（第 22～27 行）与“`impl` 配对按实体目标模式”；
- [next/01](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.1（关联类型绑定、`Self.Name` 投影与归一）、§1.5（`impl` 目标模式）；
- [next/08](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0114` 行；
- 台账 [`D258`](../ledger/compiler.md)；[D247/D248 返工复核报告](../tests/2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md) §4.3；[留出探针](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs) `C10`；
- `D247` + `D248` 返工在 `decl_index.ts` `resolveAssocBinding` 里对配对重复登记做了合并去重。本单的检查要在去重**之前**发现不一致，不能被去重掩盖；
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[规范变更 SOP](../rules/spec_change_sop.md)（改 next/08 后跑 `diag-sync` / `diag-check`）。

## 用户已定

- 2026-11-25：`D258` 开修复单，进新批次 `B-20261125-s2-wave1b`。
- **规范口径（开跑前请用户确认，确认结果由验收线补记在本节）：** surface/02 §1 规定配对两侧“逐成分一致，任一成分不同报 `E0114`”，但列举的成分里没有点名 `impl` 的关联类型绑定。本单按“`impl` 关联类型绑定是 `impl` 实体的成分，两侧都写时必须解析到同一类型，否则在 `impl` 处报 `E0114`；方法签名里的 `Self.Name` 按本 `impl` 的绑定展开后再比较”执行，并在 surface/02 §1 与 next/08 `E0114` 行补写这一成分。用户若不同意，本单停下。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261125-d258-paired-assoc-binding.md` 交以下内容：

1. **复跑**：在起点提交上跑 `run_probes.mjs --only=C10` 与报告 §4.3 的跨模块变体，记录结果。
2. **台账扫描（坑 5）：** 用 `E0114`、`蓝图`、`blueprint_signature`、`配对`、`关联类型`、`AssocTypeBinding` 检索 `docs/ledger/`，逐条标出“本单处理 / 不相关”。
3. **根因定位**：写明蓝图一致性比较在哪一处跳过了关联类型绑定、`Self.Name` 在比较前为何没有展开；`resolveAssocBinding` 的配对合并去重与本检查的先后关系。
4. **比较成分清扫**：列出 `blueprint_signature.ts` 对 `impl` 实体比较的全部成分，对照 surface/02 §1 逐项写“已比较 / 未比较”。只修关联类型绑定这一项；发现其他未比较的成分，登记台账后报用户，不顺手修。
5. **正交扫描**：
   - **行（不一致形态）**：两侧绑定不同具体类型；一侧写别名、另一侧写原类型（应视为一致）；两侧导入不同模块的同名类型（应不一致）；泛型 `impl<T>` 的绑定 `type Item = Vec<T>` 与 `Vec<U>`（形参按位置归一，应一致）；`.jn` 省略绑定（缺失绑定已由 `E0511` 管，核实不重复报）；
   - **列（签名写法）**：方法返回 / 形参写 `Self.Item` 与写具体类型的四种组合；
   - **形态**：同模块配对、跨模块使用、跨包、多 trait 同名关联类型。
   - 每格写规范期望与起点实测。
6. **规范澄清稿**：写出 surface/02 §1 与 next/08 `E0114` 行准备补的原文（一两句），放进设计卡，供第 0 步核对。
7. **```json impact-predict``` 清单**：`impact_scan` 预扫全仓，列出预期新增拒绝文件；出现规范本该接受的被拒就停下问。

### 编码实现（`IMPLEMENTING`）

1. **先红**：漏报格落为 `E0114` 反例语料（同模块配对用目录语料），任务日志记下修复前结果。
2. **根本修复**：在蓝图一致性比较里纳入关联类型绑定，并在比较方法签名前按绑定展开 `Self.Name`；修法性质逐项标注。
3. **规范澄清同批落地**：改 surface/02 §1 与 next/08 `E0114` 行，跑 `diag-sync` / `diag-check`。
4. **近邻正例锁定**：别名与原类型、形参改名、`Self.Item` 与具体类型混写但解析一致的写法零诊断；`D247` / `D248` 语料（`E0207-P34`、`E0345-P83` 等）结论不变。
5. **跨包与配对两维手写语料**（fuzz 不覆盖同包多 `.jn`）。
6. **台账**：`D258` 状态列末尾追加处理结果（只追加）；新问题新增条目（先核对最大 D 号与最近提交）。

## 不做什么

- 不新增诊断码；除上述澄清外不改规范。
- 不做第 1 单（`D254`～`D256`）与第 3 单（`D242`、`D245`）的内容，不做 `D249`～`D252`。
- 不碰 Arena 与 `jrt`；不改编排器与钩子脚本。

## 需要停下来问（`NEED_HUMAN`）

- 用户对规范口径没有确认，或某格规范期望不明确；
- `impact_scan` 出现预测之外的变化；
- 修法需要改配对合并方向（surface/02 §1“以 `.jni` 为准”）或 `resolveAssocBinding` 的公共接口；
- 同一根因类修一处破一处。

与本单根因不同的既有问题：登记台账后继续，写进回执 `unexpected_notes`。

## 完成标准

1. `C10` 与跨模块变体在 `impl` 处报 `E0114`，不再只报 `E0345`；跨模块使用方不再出现 `check` 通过、`run` 报 `illtyped`。
2. 正交扫描漏报格全部修复并有语料锁定；近邻正例零误拒。
3. 撤回变异：撤掉关联类型绑定比较、撤掉 `Self.Name` 展开，各至少一刀，新增反例语料变红。
4. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261125-d258-paired-assoc-binding --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；新种子 `fuzz.ts --n 3000` 健全性缺陷 0。
5. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明。
6. 文档闭环：任务日志（含“## 流程摩擦”）；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261125-d258-paired-assoc-binding`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261125-d258-paired-assoc-binding` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：完成 T-20261125-d258-paired-assoc-binding 第 0 步设计卡、ImplDecl 成分）

- **选择：** A（（推荐）确认规范澄清稿，并同意把省略 pub/pkg 的 trait impl 方法纳入签名比较，直接进入编码实施）；动作：resume（→ IMPLEMENTING）
- **说明：** 确认规范澄清稿
- **拍板人与时间：** human，2026-11-25 22:29:19 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d258-paired-assoc-binding_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施 Agent 与日期：** `agy-code`，2026-11-25
- **实现与规范提交：** `10241205`（前置第 0 步：`93dec2bc`；用户决策 Q1 选 A：`483ef90d`）
- **改动结果（均为根本解决，0 临时补丁、0 平行表）：**
  1. 按用户决策 Q1 选 A 落地规范澄清：[surface/02 §1](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) 与 [next/08 `E0114` 行](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)，通过 `diag-sync` / `diag-check`。
  2. 在配对蓝图一致性的唯一定义处 `compiler/src/frontend/blueprint_signature.ts` 补齐 `impl` 关联类型绑定比对（第 `1a` 节，在 `.jn` 的 `impl` 处报 `E0114`）、`ser()` 统一展开 `Self` / `Self.Name`（含环路保护与全部 10 种 `TypeExpr`）、放行省略 `pub`/`pkg` 的 trait `impl` 方法进入 `fnDiffs`、保真具体投影尾段（`Holder.Item`）并归一抽象形参投影首段（`T.Item` ↔ `U.Item`）；未修改 `mergePairedAst` 合并方向与 `resolveAssocBinding` 公共接口。
  3. 新增 19 条配对目录语料（`E0114-N25`～`N35`、`E0114-P11`～`P17`、`E0511-N7`；修复前 17/19 变红、修复后 61/61 通过且 `P11`～`P17` `jrt` 7/7 通过），同步更新台账 `D258` 状态并保留第 0 步登记的范围外 Minor 台账 `D263` / `D264`。
- **提交态验证（`git archive 10241205` 独立导出副本）：**
  - `npm run typecheck`：0 错误；四项 `*-check`（`grammar` / `diag` / `attr` / `builtin`）：4/4 通过；
  - `node tools/regress.ts`：**40/40 通过**（E16 `2107` 条 `run 2078/2078` 通过）；`node tools/regress.ts --catalog`：**309/309 一致**；
  - `node tools/fuzz.ts --n 3000 --seed 2026112588 --show 0`：2409 变异体，**健全性缺陷 0（内存）/ 0（类型）**，R5b 0；
  - `patch_census.py compiler`：`S=51, F=21, T=6, R=302, W=106, K=38, G=9`（7 列全 `+0`）；
  - `D247/D248` 留出探针：`65/65` 与期望一致（`C10` 报 `E0114,E0345`）；`E0114-N27`（`dep.jn` / `dep.jni` / `case.jn`）三入口均报 `E0114`；
  - 撤回变异 M1～M4（撤 `AssocTypeBinding` 比对 / `Self.Name` 展开 / `!b.isTraitImpl` / 具体投影尾段）：4/4 变红。
- **没做 / 留后续单：** 范围外 `D263`（配对 `impl` 形参约束）、`D264`（配对 `const`/`static` 声明）、门禁内 `DelegateClause`、以及多级 `Self.It.Item` 跨其他 `impl` 折叠（按设计卡 FC-8 失败关闭）。
- **下一步：** 交由 `claude-acceptance` 独立验收。详情见任务日志 [T-20261125-d258-paired-assoc-binding.md](../log/tasks/T-20261125-d258-paired-assoc-binding.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线与日期：** `claude-acceptance`，2026-11-25；验收对象 `8044e0a8`（实现 `10241205`）；报告 [2026-11-25_d258_paired_assoc_binding_acceptance.md](../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md)
- **用户裁定补记：** 2026-11-25 决策 Q1 选 A（确认规范澄清稿，并同意把省略 `pub`/`pkg` 的 trait `impl` 方法纳入签名比较）。
- **通过的部分：** 规范澄清与 Q1 稿逐字一致；绑定比较、`Self.Name` 展开、`T.Item` 归一均为根本修法；26 条五维留出探针中，基线漏报的 15 格全部改报 `E0114`；撤回变异 M1、M2 复跑与自报一致；健全性缺陷 0。
- **退回原因（本单引入，误拒）：** 同一 `impl` 内 `Holder.Item` 与 `str` / `Self.Item` 混写（两侧绑定一致）被误报 `E0114`（探针 `L01`、`L02`；基线零诊断且 `run` 通过）。原因是无 `pub` 的 trait 方法纳入比较后，`ser()` 对具体投影只保留字面，没有按 next/01 §1.1 归一。
- **返工条目：** 见报告 §7（宿主即本 `impl` 的 `Self` 时，具体投影与 `Self.Name` 共用展开入口；补 `L01`/`L02`/`L14` 正例语料与变异；`E0114-N33` 结论不变；`D265` 不在本轮范围）。
- **新登记：** `D265`（自由函数 / 其他 `impl` 宿主的具体投影误拒，基线既有）、`G-38`（`impl` 写 trait 未声明的关联类型绑定，规范未定）。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施 Agent 与日期：** `agy-code`，2026-11-25
- **返工实现提交：** `87fa839b`（对照首轮实现 `10241205` 与验收报告 [2026-11-25_d258_paired_assoc_binding_acceptance.md](../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) §7）
- **改动结果（均为根本解决，0 补丁、0 平行表）：**
  1. 在 `compiler/src/frontend/blueprint_signature.ts` `ser()` 内抽取共用辅助 `expandSelfAssoc` 与 `finishHost`，让具体投影宿主规范化后等于当前 `impl` 的 `env.selfType` 且尾段首名在 `env.selfAssoc` 中时，与 `Self.Name` 共用同一展开入口与同一 `seen` 环路保护；自由函数及其他 `impl` 宿主行为保持不变（`E0114-N33` 维持 `E0114`，未顺手做范围外 `D265`）。
  2. 新增 3 条配对目录正例语料 `E0114-P18`（无 `pub`，返回与形参位 `Holder.Item` ↔ `str`，锁 `L01`）、`E0114-P19`（无 `pub`，返回与形参位 `Self.Item` ↔ `Holder.Item`，锁 `L02`）、`E0114-P20`（`pub` 方法，返回与形参位混写 `Self.Item`/`Holder.Item`/`str`，锁 `L14`）；修改代码前 3/3 变红（`61/64`），修复后 `64/64` 通过且 `P18`～`P20` 经 `jenny run --fn good` 实跑断言 3/3 通过。
  3. 同步追加更新台账 `D258` 状态与任务日志 §8.6。
- **提交态验证（`git archive 87fa839b` 独立导出副本）：**
  - `npm run typecheck`：0 错误；四项 `*-check`：4/4 通过；
  - `node tools/regress.ts --full`：**41/41 通过**（E16 `2110` 条 `run 2081/2081`，E16x 5 遍差异 0）；`node tools/regress.ts --catalog`：**309/309 一致**；
  - `node tools/fuzz.ts --n 3000 --seed 2026112589 --show 0`：2393 变异体，**健全性缺陷 0（内存）/ 0（类型）**，R5b 0；
  - `run_probes.mjs`（26 格独立验收留出探针）：**符合 24 / 不符 2**，`L01`/`L02`/`L14` 全部转为 `OK`（零诊断且 `run=0`），仅范围外 `L15`（`D265`）与 `X02`（`G-38`）保持原样；
  - `patch_census.py compiler`：`S=51, F=21, T=6, R=302, W=106, K=38, G=9`（7 列全 `+0`）；
  - 撤回变异 M1～M5：5/5 变红（其中新增 M5 撤掉 `base === env.selfType` 走 `expandSelfAssoc` 致 `E0114-P18`/`P19`/`P20` 3/3 变红，`61/64`）。
- **没做 / 留后续单：** 范围外 `D263`、`D264`、`D265`（自由函数 / 其他 `impl` 宿主具体投影归一）、`G-38`、门禁内 `DelegateClause` 及多级 `Self.It.Item` 跨 `impl` 折叠。
- **下一步：** 交由 `claude-acceptance` 复核验收。详情见任务日志 [T-20261125-d258-paired-assoc-binding.md](../log/tasks/T-20261125-d258-paired-assoc-binding.md) §8.6。

---

## 复核结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-11-25；复核对象 `bad27194`（返工实现 `87fa839b`）；报告 [2026-11-25_d258_paired_assoc_binding_acceptance_rework.md](../tests/2026-11-25_d258_paired_assoc_binding_acceptance_rework.md)
- **用户裁定补记：** 2026-11-25 决策 Q1 选 A（确认规范澄清稿，并同意把省略 `pub`/`pkg` 的 trait `impl` 方法纳入签名比较）。
- **核对结果：** 返工把 `Self.Name` 与“宿主即本 `impl` 的 `Self`”的具体投影收进同一个展开入口，属根本解决。首轮 26 条留出探针复跑 24 条符合，首轮退回的 `L01`/`L02`/`L14` 已零诊断且 `run` 通过，剩下 2 条是已登记的 `D265`、`G-38`。本轮 9 条对抗探针没有发现新的漏报或误拒。撤回变异 M5（61/64）、M2b（56/64）都变红。健全性缺陷 0。
- **台账：** `D258` 状态列已追加“已验收（根本）”；新登记 `D266`（基线既有、范围外，建议与 `D265` 同单处理）。
