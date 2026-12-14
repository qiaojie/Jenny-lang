# 复核报告：T-20261201-s2-6-1-neutral-layer（返工轮 1）

- **验收方：** `claude-acceptance`（独立验收，返工复核，2026-12-01）
- **验收对象：** `3eade591`。返工实现提交 `59654fc0`，相对 merge-base `3ef3604e` 共改 59 个文件；期间合入过一次 develop，即 `17109601`。
- **首轮报告：** [`2026-11-30_s2_6_1_neutral_layer_acceptance.md`](./2026-11-30_s2_6_1_neutral_layer_acceptance.md)，结论为退回返工，原因是 E43 漏报 H04–H06。
- **留出探针：** 沿用首轮脚本 [`e43_bypass_probes.sh`](../design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh)，本轮在同一脚本末尾追加了 H10–H14。
- **结论：** **已验收**

---

## 1. 门禁事实

下表数字由主控代跑，本轮直接采用，未重跑。

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 43/43 通过。其中 42 项复用 PREFLIGHT 在 `17109601` 上的实测结果，`E16x` 本轮实跑：2795 条 × 6 遍，差异 0。`E43` 扫描 18 个文件，0 违规，白名单 2 项、命中 2 处，自检 29/29。 |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S 57 / F 23 / T 7 / R 277（-3）/ W 112（-2）/ K 39 / G 9`，与首轮相同。负数来自统计口径，原因见首轮报告“需留意事项”第 2 条。 |
| `impact_scan` | 可比文件 6777 个，预测之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `741851001`，退出码 0；健全性缺陷 0（内存）/ 0（类型）；R5b 不可达语句没有变多 |
| `formal_check` | 本轮未触及 `formal/`，复用 PREFLIGHT 的判定 |

**增量范围：** 相对首轮验收对象 `91f1925c`，本轮的代码改动只有 `compiler/tools/lower_import_guard.ts`，以及 `regression_catalog.md` 里 E43 那一行的描述。其余都是日志、交接单和编排文件，另有 1 份经 develop 合入带进来的计划文档。`compiler/src/`、`runtime/`、`library/` 都没有改。首轮对纯重构做的逐字核对结论因此继续有效。

**实施方自报数字核对：** 日志里写的“自检 29/29”“18 文件 0 违规，白名单命中 2”“`--catalog` 309/309”“`impact_scan` 6777 零差异”，与主控事实块及我实跑的输出一致。

## 2. 返工修法核对

代码上做了四处改动：

- **统一路径入口：** 新增 `resolveTarget`，作为唯一的路径解析入口。它把导入路径分成 5 类：`node`、`bare`、`inside`、`outside`、`invalid_url`。
  - 相对路径：按“compiler 根 + 导入方文件”所在的绝对目录来解析。
  - 绝对路径：直接使用。
  - `file:` URL：先经 `fileURLToPath` 转成绝对路径，前缀大小写都识别。
  - 以上三种解析完后，都对 compiler 根取 `relative`，再转成 POSIX 格式。
  - 查询串和片段（`?`、`#`）在解析前剥掉。
- **失败关闭：** `checkSingleImport` 遇到 `outside` 或 `invalid_url`，先于六类规则统一报违规，即“受管文件禁止导入 compiler 根之外的路径”。
- **白名单比对：** `BACKEND_JS_WHITELIST` 比对的是规范化之后的 `target`。
- **自检补格：** 新增 4 格：H04、H05、H06，以及“越根失败关闭”一格（相对、绝对、`file://` 三种写法各 1 处）。自检用的是固定假根 `/repo/compiler`。

**修法性质：根本。** 路径规范化收拢到一个入口，越根情况失败关闭，对六类规则同时生效。这不是只给规则 6 打的单点补丁。

## 3. 留出探针与撤回变异

做法：把整个仓库复制到 `/tmp/acc_s261r_*`，用待验树逐格跑，测完已删除。

| 编号 | 写法 | 期望 | 实测 |
| :-: | :--- | :-: | :--- |
| H00 | 不做变异 | 绿 | 18 个文件 0 违规，自检 29/29 ✅ |
| H01–H03 | 首轮已红的三格：`lower/` 下动态 `import()` 穿越、`jrt.ts` 的 `export *`、模板字面量动态 `import()` | 红 | 红 ✅ |
| **H04** | `gen.ts` 越出 compiler 根再折回：`../../../../compiler/src/verify/…` | 红 | **红** ✅（首轮漏报） |
| **H05** | `gen.ts` 用绝对路径 `<compiler>/src/verify/…` | 红 | **红** ✅（首轮漏报） |
| **H06** | `gen.ts` 用 `file://<compiler>/src/verify/…` | 红 | **红** ✅（首轮漏报） |
| H07、H08 | `import { type X }` 按值导入处理；`core/` 里用类型级 `import().T` | 红 | 红 ✅ |
| H11（新） | `gen.ts` 写 `../../verify/…?v=1`，带查询串 | 红 | 红 ✅ |
| H12（新） | `gen.ts` 写 `FILE://localhost<compiler>/src/verify/…`，大写协议名加 localhost 主机 | 红 | 红 ✅ |
| H13（新） | `run.ts` 借用 `gen.ts` 的白名单去导入 `verify/decl_check.ts` | 红 | 红 ✅（白名单确实精确到具体文件） |
| H14（告知） | `gen.ts` 把白名单目标改用越根折回的写法 | 绿，白名单命中 2 | 绿，命中 2 ✅（规范化后仍精确命中白名单，不误报） |
| H10（告知） | `gen.ts` 写 `../../verif%79/…`，用百分号编码 | — | E43 不解码这种写法，结果为绿。但 `tsc -p .` 报 `TS2307 Cannot find module`，会被 **E19 拦下**，整体回归仍然变红 |
| H09（告知） | `createRequire(...)("../../verify/…")` | — | 绿。这种写法不在设计卡 §3.4 的扫描形态内，首轮已告知 |

脚本最终输出“漏报格数：0”，退出码 0。

**M7 四刀复跑：** M7a（`lower/` 导入 `verify/`）、M7b（`gc_rt.ts` 写 `import type` 引入 `src/core/ast.ts`）、M7c（`arena_rt.ts` 改成值导入）、M7d（`core/gc_type.ts` 导入 `sema/`）四刀全部变红。每刀报出的规则文案都对得上被撤回的逻辑。

**`regress --only E43`：** 未变异树通过，自检 29/29。

## 4. 修法性质汇总

| 项 | 判定 |
| :--- | :--- |
| 中立层下沉：`core/gc_type.ts`、`sema/{type_names,bound_alias,predicates,type_subst}.ts` | 根本。首轮已核对逐字一致，本轮没有改动。 |
| `E37` / `E40` / `E42` 路径同步 | 根本。首轮各做一刀撤回变异，都变红；本轮没有改动。 |
| `E43` 导入方向守卫，含返工的路径锚定与越根失败关闭 | 根本 |

本轮补丁和临时措施都是 0；`patch_census` 合计与首轮相同。交接单没有点名台账条目或提案，所以本单没有需要收尾的台账或提案状态。本轮没有发现新的范围外缺陷，也没有新增台账。

## 5. 结论

**已验收。** 首轮退回的 H04–H06 三处漏报已经修复。新增的 H11–H13 对抗写法也都能抓到。M7 四刀与未变异树的结果都正常。本单引入的健全性缺陷为 0。

## 需留意事项（告知）

1. **E43 不解码百分号编码的路径（H10）：** 写 `../../verif%79/…` 时 E43 不报，但 tsc 无法解析这个模块，E19 会变红，整体门禁仍然是失败关闭的。以后如果有不经 tsc 检查的受管文件，比如 `.js`，就需要在 `resolveTarget` 里补上 URL 解码。
2. **首轮告知项仍然有效：**
   - `E40` 中 `remapHost` / `lookupDocRow` 两条豁免，实际覆盖的范围比函数名看上去的大。
   - `patch_census.py` 没有覆盖 `sema/type_subst.ts`，所以合计里出现 -3 / -2，属于统计口径问题。
   - 历史提案正文里还引用旧路径。
   - E43 不覆盖 `createRequire` 这类加载方式（H09）。
   - 编排器那边仍写“42 项”，留给后续的编排器单。
3. 本轮增量里有 1 份计划文档（`…_std_lightweight_test_and_jrt_profiler_plan.md`），来自预检前合入的 develop 基准，不是本单的改动。

## 流程摩擦

无。
