# 规范缺口台账（现行）

> **定位：** 本文件只记录**当前仍待裁定或待落地**的语言规范缺口、跨卷冲突与规范-编译器口径差（`G-xx`）。已回填、已验收或已关闭的条目见 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)。v2.0 推演缺陷见[缺陷销项台账](../design/specs/tests/defect_ledger.md)，不在此重复。
> **编号规则：** `G-xx` 在本文件与归档文件间统一连号，经 `node tools/ledger_seq.ts alloc G <数量> --task <TaskID>` 向远端孤儿分支 `origin/meta/ledger-seq` 原子取号；验收线在只读导出副本里填占位号 `G_NEW_1`（锚点 `#g_new_1`）。台账编号 `G-xx` 与历史计划 §7 的 G1 / G2（GC 实现路线）无关。
> **结构约定（与 `compiler.md` 统一卡片模式，2026-12-07 起）：**
> 1. **总览表（`## 总览`）**：按编号顺序排列，每条严格一行（7 列：`ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 / 下一步`），`ID` 链向下方详情卡片（`[#g-xx]`）。
> 2. **条目详情（`## 条目详情`）**：每条一张自包含 `### G-xx` 卡片，承载来源、类别、触及卷、缺口、待论证要点与**状态轨迹**。
> 3. **状态轨迹只追加（`tools/preflight.ts` 第 7 项守卫）**：卡片内 `- **状态轨迹**：` 下的既有历史行严禁删除或改写；推进状态时刷新总览行并在轨迹末尾追加新子项。总览表与条目详情编号须一一对应。
> 4. **归档方式**：条目回填并验收/关闭后，按 [归档 SOP](../rules/archive_sop.md) §4 将总览行与整张 `### G-xx` 卡片一并剪切并按编号顺序归并到 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)（状态轨迹原样保留）。
> 5. **状态短标签口径**：`待裁定` / `待落地` / `部分回填` / `暂行` / `已拍板` / `已回填` / `已验收` / `已关闭`。

## 总览

| ID | 摘要 | 来源 | 类别 | 触及卷 | 状态 | 备注 / 下一步 |
| :-- | :-- | :-- | :-- | :-- | :-: | :-- |
| [**G-38**](#g-38) | `impl Trait` 块写 trait 未声明的关联类型绑定（如 `type Extra`） | `D258` 独立验收（2026-11-25） | 缺口 | `R03 §1.1`、`R15` | 已验收 | 2026-12-07 拍板 A：`E0511`；2026-12-07 返工复核已验收 |
| [**G-47**](#g-47) | `.jni` `jenny_test` 单行断言 `expr => err(...)` 操作数静态校验 | `std-prep-jrt-fixes`（2026-11-29） | 缺口（诊断规则） | `R05 §2`、`R01`、`R15` | 已验收 | 2026-12-07 拍板 A：`E0347`/`E0339`/`E0345`；F1 返工后 2026-12-07 复核已验收 |
| [**G-53**](#g-53) | Arena `p.get()?.f = v` 位置调用左值诊断码规范 vs 编译器不一致 | `S2.8-2` 第 0 步（2026-12-03） | 规范 vs 编译器 | `R08 §3.5`、`R11 §4.2`、`R15` | 已验收 | 2026-12-07 拍板 A + 补裁 `arena str` 调 `get_mut` 统一 `E0323`；F2 返工后 2026-12-07 复核已验收 |
| [**G-54**](#g-54) | 固有 `impl mut []i64` 期望诊断码 `P-38` 微矩阵 vs 文法/`R17` 不一致 | `P38-2` 第 0 步（2026-12-04） | 规范内部不一致 | `R01`、`R17`、`P-38` | 已验收 | 2026-12-07 拍板 A：维持 `E0105` 更正 `P-38`；2026-12-07 返工复核已验收 |

## 条目详情

### G-38

> **`impl Trait for Type` 块里写 trait 未声明的关联类型绑定（如 `type Extra = i64`）时规范未定**

- **来源**：2026-11-25 `T-20261125-d258-paired-assoc-binding` 独立验收（`claude-acceptance`，[报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) §4；探针 `X02_jn_writes_extra_binding_name`；merge-base `d762e24b` 基线副本与单文件写法实测同样零诊断）
- **类别**：缺口
- **触及卷**：`R03 §1.1`（原 `next/01 §1.1`）、`R15`（原 `next/08`）
- **缺口**：**`impl Trait for Type` 块里写 trait 未声明的关联类型绑定（如 `type Extra = i64`）时规范未定**：next/01 §1.1 第 2 条只规定“必须为 trait 声明的每个关联类型绑定”，缺失报 `E0511`，没有说多写一条 trait 未声明的绑定算不算错、报什么码；编译器现状零诊断（单文件与配对 `.jn` 均如此）
- **待论证要点**：是否按“`impl` 成员必须属于该 trait”报错（沿用 `E0511` 或另登记码），还是允许并规定其可见性与 `Type.Extra` 投影语义
- **状态轨迹**：
  - **待裁定**
  - → **已拍板并落地（根本，2026-12-07 `agy-code`，`T-20261207-spec-gaps-g38-g47-g53-g54`）**：用户拍板方案 A（沿用 `E0511`）；已同批修订 `R03 §1.1`、`R15` `E0511`（`diag-sync`）、在 `decl_rules.ts#checkTraitImpl` 校验额外未声明关联类型绑定，补语料 `E0511-N8`/`N9`/`P3`，🔎 自检通过，待独立验收
  - → 独立验收分项核对通过（2026-12-07 `claude-acceptance`，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md)）；本单因 `G-47`/`G-53` 退回返工，随本单复核一并追加“已验收”
  - → **已验收（根本，2026-12-07 `claude-acceptance` 返工复核，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md)）**

### G-47

> **`.jni` `jenny_test` 单行断言 `expr => err(...)` 操作数的静态校验规则与诊断码未在规范中定义**

- **来源**：2026-11-29 [`T-20261129-std-prep-jrt-fixes`](../handoff/T-20261129-std-prep-jrt-fixes.md) §3 第 4 条（[`D323`](./compiler_archive.md#d323) 旁证，第 0 步登记）
- **类别**：缺口（诊断规则未定）
- **触及卷**：`R05 §2`（原 `surface/02 §2`）、`R01` 附录 A `BlueprintTest`、`R15`
- **缺口**：**`.jni` `jenny_test` 单行断言 `expr => err(...)` 操作数的静态校验规则与诊断码未在规范中定义**：`surface/02 §2` 与 `next/00` 附录 A `BlueprintTest` 规定单行断言形态 `<expr> => err(E)` / `<expr> => err(E.Variant)`，但未规定当 `err(...)` 中写出：① 已有错误类型下不存在的变体（如 `err(ArenaError.Nope)`、`err(MyErr.Nope)`）、② 左侧函数签名不会抛出的错误类型（如 `i64 ! MyErr` 写 `err(ArenaError.Invalid)`）、③ 非错误类型或非可失败表达式、④ 多余路径段（如 `err(MyErr.Bad.Extra)`）时，静态检查应报错（及对应诊断码，如复用 `E0339` / `E0345` 或另设新码）还是仅交由运行期断言判 `fail`；现状 `decl_check/decl_rules.ts:765–772` 对 `d.errorType` 不做静态检查、`check` 零诊断
- **待论证要点**：裁定 `=> err(...)` 操作数静态校验口径（如不存在变体报 `E0339`、左侧不可失败或错误类型不在返回错误域报 `E0345`、非错误类型报 `E0345`），拍板后同步规范、检查器与语料
- **状态轨迹**：
  - **待裁定**（2026-11-29 `agy-code` 按 `T-20261129-std-prep-jrt-fixes` §3 第 4 条经 `ledger_seq.ts alloc` 领号登记；本单不新增静态诊断，仅在 `jrt` 保持 `fail`）
  - → **已拍板并落地（根本，2026-12-07 `agy-code`，`T-20261207-spec-gaps-g38-g47-g53-g54`）**：用户拍板方案 A（补全静态校验：未声明名 `E0347`、不存在变体/多余路径段 `E0339`、左侧不可失败/非错误类型/越出返回错误域 `E0345`）；已同批修订 `R05 §2.1`、`R15` `E0339`/`E0345`（`diag-sync`）、在 `decl_rules.ts#checkBlueprintAssertError` 实现校验并同步拆分 `exec_tests.ts` `D323` 旁证单测，补语料 `E0339-N215`～`N217`/`E0347-N45`/`E0345-N442`～`N444`/`E0345-P126`，🔎 自检通过，待独立验收
  - → **验收退回返工**（2026-12-07 `claude-acceptance`，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md) F1）：左侧为字面量（`5 => err(MyErr)`、`true`、`"s"`）零诊断，应报 `E0345`（`synth` 对 `LiteralExpr` 返回 `null` 后直接放行）
  - → **返工修复（根本，2026-12-07 `agy-code`，`T-20261207-spec-gaps-g38-g47-g53-g54`）**：`decl_rules.ts#checkBlueprintAssertError` 对 `synth` 返回 `null` 且无先报错误的左式改走 `resolveExprType(..., { allowFallback: true })` 自然型回退，整数/布尔/字符串字面量左式均报 `E0345`；补语料 `E0345-N445`～`N447`，留出探针 `B06`/`B60`/`B61` 转符合，🔎 返工自检通过，待独立验收复核
  - → **已验收（根本，2026-12-07 `claude-acceptance` 返工复核，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md)）**

### G-53

> **Arena 指针经 `.get()?` 作位置调用左值前缀（`p.get()?.f = v`）的诊断码在规范与编译器间不一致**

- **来源**：2026-12-03 `T-20261202-s2-8-2-next05-closeout`（`S2.8-2`）按第 0 步核对补充实测（基线 `a080bf4d`，经 `ledger_seq.ts alloc G 1` 领号登记）
- **类别**：规范与编译器不一致（诊断码）
- **触及卷**：`R08 §3.5`（原 `core/02 §3.5`）、`R11 §4.2`（原 `next/04 §4.2`）、`R15` `E0106`/`E0324`
- **缺口**：**Arena 指针经 `.get()?` 作位置调用左值前缀（`p.get()?.f = v`）的诊断码在规范与编译器间不一致**：[`core/02 §3.5`](../design/specs/reference/08_ownership_and_borrowing.md)（L297）写“经 `get()` 的只读借用不形成可写位置或 `mut self` 接收者（`E0106`）；经只读 `arena T` / `arena []T` 调 `get_mut()` 报 `E0324`”，而现行编译器 `compiler/src/verify/arena/arena_typing.ts:277–286`（`arenaPlaceCallType`）对 `p.get()?.f = 1`（无论 `p: arena(mut) S` 还是 `p: arena S`）均报 **`E0324_ARENA_WRITE_THROUGH_READONLY`**（另 `arena` 上其他非 `get_mut`/`get` 方法如 `p.get_opt()?.f = 1` 报 `E0339`、`arena str` 调 `.get_mut()?` 报 `E0323`，未写入 `core/02 §3.5`）
- **待论证要点**：裁定 Arena `p.get()?.f = v` 以 `E0324` 为准（同步更新 `core/02 §3.5` 与 `next/08` 说明区分句柄 `E0106` vs Arena `E0324`，并明确 `arena` 非白名单位置调用分流码）还是改编译器统一报 `E0106`
- **状态轨迹**：
  - **待裁定**（2026-12-03 `agy-code` 按 `S2.8-2` 第 0 步核对补充实测登记；超出 `Q2` 裁定范围，`S2.8-2` 不解决）
  - → **已拍板并落地（根本，2026-12-07 `agy-code`，`T-20261207-spec-gaps-g38-g47-g53-g54`）**：用户拍板方案 A（以现行编译器为准澄清规范：句柄 `h.get()?.f = v` 报 `E0106`，Arena 侧 `p.get()?.f = v` 及只读 `arena`/`arena []T`/`arena str` 调 `get_mut()` 统一报 `E0324`，非白名单位置调用报 `E0339`）；已同批修订 `R08 §3.5`、`R15` `E0324`/`E0339`（`diag-sync`），补语料 `E0324-N15`/`N16`、`E0339-N218`，🔎 自检通过，待独立验收
  - → **验收退回返工**（2026-12-07 `claude-acceptance`，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md) F2）：规范写“只读 `arena str` 调 `get_mut()` 报 `E0324`”，编译器值位置 / 语句 / 实参均报 `E0323`，仅位置调用前缀因判定顺序报 `E0324`；**用户 2026-12-07 裁定统一报 `E0323`**（编译器 `arenaPlaceCallType` 先判 `arena str`，`E0324-N16` 转 `E0323` 语料，`R08 §3.5`、`R15` `E0323`/`E0324` 同步）
  - → **返工修复（根本，2026-12-07 `agy-code`，`T-20261207-spec-gaps-g38-g47-g53-g54`）**：`arena_typing.ts#arenaPlaceCallType` 先判 `isArenaStr` 报 `E0323` 再判 `!isArenaMut` 报 `E0324`；移除 `E0324-N16.jn`，补 `E0323-N2.jn`（位置调用前缀）与 `E0323-N3.jn`（值位置）；同步 `R08 §3.5`（含 `R11 §4.2` 第 1 条 `p.get()?.m()` 报 `E0106` 交叉引用）与 `R15` `E0323`/`E0324`（`diag-sync`），留出探针 `C28` 转符合，🔎 返工自检通过，待独立验收复核
  - → **已验收（根本，2026-12-07 `claude-acceptance` 返工复核，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md)）**

### G-54

> **固有 `impl mut []i64 { ... }` 的期望诊断码在 `P-38` 微矩阵 2 与 `next/00` `ImplDecl` 文法 / `next/10` 间不一致**

- **来源**：2026-12-04 `T-20261204-p38-2-jrt-oracle-and-formal` 第 0 步核对补充（`claude-acceptance`，经 `ledger_seq.ts alloc G 1 --task T-20261204-p38-2-jrt-oracle-and-formal` 领号登记）
- **类别**：规范内部不一致（文法 vs 提案微矩阵）
- **触及卷**：`R01` 附录 A `ImplDecl`、`R17`（`scalars.jni`）、`P-38 §2.5` 微矩阵 2
- **缺口**：**固有 `impl mut []i64 { ... }` 的期望诊断码在 `P-38` 微矩阵 2 与 `next/00` `ImplDecl` 文法 / `next/10` 间不一致**：[`P-38` 提案](../design/specs/proposal/explicit_mut_slice_proposal.md) §2.5 微矩阵 2 写对 `mut []T` 写固有 `impl` 报 `E0513`，而现行 `next/00` 附录 A `ImplDecl` 固有目标位只收 `TypePath`（且 `library/builtin/scalars.jni` / `next/10` 已注明 `[]T` 与 `mut []T` 禁固有 `impl` 报 `E0105`），编译器解析层实测 `impl mut []i64 { ... }` 亦报 **`E0105`**（与 `impl []i64`、`impl str` 一致）
- **待论证要点**：裁定维持现行文法与 `next/10` 口径（`impl []T` / `impl mut []T` 统一报 `E0105`，并更正 `P-38` 微矩阵 2 历史注记），还是扩展 `ImplDecl` 语法收 `TypeExpr` 并在语义层报 `E0513`
- **状态轨迹**：
  - **待裁定**（2026-12-04 `agy-code` 按 `P38-2` 第 0 步核对补充实测登记；`P38-2` 不锁 `E0513` 亦不改静态检查器）
  - → **已拍板并落地（根本，2026-12-07 `agy-code`，`T-20261207-spec-gaps-g38-g47-g53-g54`）**：用户拍板方案 A（维持现行文法与编译器口径报 `E0105`）；已同批补全 `R03 §1.1` 切片列举（含 `mut []T`）、更正 `P-38 §2.5` 微矩阵 2 笔误注记，补语料 `E0105-N34`，🔎 自检通过，待独立验收
  - → 独立验收分项核对通过（2026-12-07 `claude-acceptance`，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance.md)）；经类型别名写固有 `impl` 的绕行属基线既有、根因独立，另登 `D396`；随本单复核一并追加“已验收”
  - → **已验收（根本，2026-12-07 `claude-acceptance` 返工复核，报告 [`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md`](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md)）**

## 不入台账的已裁定项

以下项是实现策略或编译器修复，不改语言规则：

- F4（`.*` 报 `E0501`，解析器修复）；
- R6-F2（随类型推断收口）；
- G1（`jrt` GC 审计模式）、G2（首版不做 GC 静态消除）——历史计划 §7 的实现路线决定；
- M-S1、M-S2（内存简化）——走完整提案流程，见历史计划 §8.4。

## 统计（全口径：现行 + 归档）

> 仅在阶段准出报告或归档整理时按实际条目汇总刷新，平时新增 `G-xx` 无需逐条手改本表；按计划 §5 第 5 条作为阶段准出“规范成熟度”统计输入。

| 状态 | 条数 | 位置 |
| :--- | :-: | :--- |
| 已回填 / 已验收 / 已关闭 | 55 | [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md) |
| 待裁定 | 0 | 本文件 |
| 待验收（已回填落地） | 4 | 本文件（`G-38`、`G-47`、`G-53`、`G-54`） |
| **合计** | **59** | `G-01`～`G-59` |

## 变更记录

- 2026-12-07：台账卡片化与首次归档（`agy-code`，[任务日志](../log/tasks/T-20261207-spec-gap-ledger-archive.md)）：将本文件升级为与 `compiler.md` 一致的“7 列总览表 + `### G-xx` 详情卡片”格式（同步扩展 `tools/lib/ledger_rules.ts` 支持带连字符编号 `G-xx` 纳入 `preflight` 第 7 项守卫）；修复 `G-03` 历史未转义 `|` 导致的列错位；为已于 `P-12 v2.1` / `C99-1` 对齐 `RT-Vol.3` v2.2 的 `G-35` 追加已回填轨迹；将全部 55 条已回填/已验收/已关闭条目归档至 [`spec_gap_ledger_archive.md`](./spec_gap_ledger_archive.md)，本文件仅留 4 条开放待裁定项（`G-38`、`G-47`、`G-53`、`G-54`）并刷新统计表。
