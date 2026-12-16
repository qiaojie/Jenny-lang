# 任务交接单：`T-20261216-d494-alias-head-args`（`D494`：指向已实例化泛型的别名作类型头保留类型实参）

- **任务 ID**：`T-20261216-d494-alias-head-args`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（基线缺陷清债批第 1 单；**须在 `R0` 合入 `develop` 迁回台账与探针后启动**）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P1（🔴 Major 基线声音性缺陷，阻塞 `S3-Spin-4` 中 `T.C` 等类型头成员解析）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复类型头成员解析与双后端保留别名展开后类型实参）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D494`，以及相邻的 `D454`）
  - 复现探针：`docs/tests/2026-12-16_baseline_d493_d497_probes/b02_alias_head_drops_args/b02_alias_head_drops_args.jn`（由 `R0` 迁入）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与根因

当只有 `impl Bx<i64> { pub const C: i64 = 77; pub fn tg() -> i64 { ... } }` 而定义了类型别名 `type B = Bx<bool>` 时：
- 访问 `B.C`、`B.tg()` 应报成员不存在（`E0339`）；
- 实测 `decl_check` 丢掉了别名展开后的类型实参 `<bool>`，导致 `check` 零诊断，`B.C` 在 `jrt` 与 C99 静默返回错误值 `77`，`B.tg()` 在 `jrt` 通过而 C99 报 `UNKNOWN_STATIC_CALL`；
- 此外 `impl<T> Bx<T> { pub const C: ... }` 经别名 `B.C` 访问时 C99 正常，`jrt` 报“未定义的名字 `B`”。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. 新建任务日志 `docs/log/tasks/T-20261216-d494-alias-head-args.md`，梳理全仓类型头成员解析（`decl_check`、`jrt`、C99）触点表；先跑红 `b02_alias_head_drops_args` 及泛型 `impl` 别名常量用例。
2. **根本修复**：
   - 在 `compiler/src/verify/decl_check/` 类型头（关联常量 / 关联静态函数）解析处，完整保留类型别名展开后的具体类型实参（并支持嵌套别名与泛型别名实例化，顺手核查相邻 `D454` 是否同根可一并关闭）；
   - 按展开后的完整目标类型严格筛选匹配的 `impl` 块，无匹配时报 `E0339`，并将精确解析结果透传/复用于 `jrt` 与 C99（消除 `jrt` 访问 `B.C` 报“未定义的名字 `B`”和 C99 `UNKNOWN_STATIC_CALL`）。
3. **补齐双后端回归矩阵（符合 `D494` 台账关闭条件）**：
   - 唯一但不匹配的 `impl`（`impl Bx<i64>` 配 `type B = Bx<bool>` 访问 `B.C` 与 `B.tg()` → 静态报 `E0339`）；
   - 两个不相交 `impl`（`impl Bx<i64>` 与 `impl Bx<bool>` 各自提供 `C` 与 `tg()` → `B.C` / `B.tg()` 精准命中 `Bx<bool>`，`jrt` 与 C99 返回值一致）；
   - 泛型 `impl<T> Bx<T>` 的关联常量与关联静态函数经别名 `B.C` / `B.tg()` 访问（`jrt` 与 C99 一致通过）；
   - 跨模块别名（`dep.B.C`）与撤回变异自证 100% 击杀。
4. 更新 `docs/ledger/compiler.md` 中 `D494`（若顺手同根解决 `D454` 一并标注）为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts`（避免与 `R1-2` 冲突）；
- 不触碰 `D493`/`D495`/`D496`/`D497`。

---

## 4. 完成标准（实施方提交态实测）

1. `cd compiler && npm run typecheck`（`E19` 0 错误）；
2. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿（含新增 `E50` 双后端差分用例）；
3. `node compiler/tools/docs_audit.ts` 退出码 `0`；
4. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
5. `node tools/preflight.ts --task T-20261216-d494-alias-head-args --base develop` 退出码 `0`；
6. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
