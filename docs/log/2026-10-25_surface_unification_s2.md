# 2026-10-25 语言表面统一 S2：诊断码注册表

- 计划：[`../plan/surface_unification_migration_plan.md`](../plan/archive/surface_unification_migration_plan.md) §3；实现提交 `ecda8b4`。
- 交付：
  - 注册表卷 [`../design/next/specs/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)：§2 编译期 77 码、§3 变体名 / 退役名 5 个、§4 运行期 panic 名 4 个；状态六种（现行 / vnext / 已分配 / 待重定 / 预留 / 退役）；
  - `compiler/src/diagnostics/registry_sync.ts` + 生成物 `registry.gen.ts`；`jenny.ts diag-sync` / `diag-check`；
  - `compiler/tests/diagnostics/run_tests.ts` 13 项（正例 6、反例 7：篡改注册表五类、编译器样本、规范样本）；
  - `tools/spec_audit.ts` D2 改为复用注册表校验；next / mvp README 与 surface/02 附录 A 加指针。
- 关键决策：
  - 规范里只有裸码的 22 个码补全名：能对上 archive v2.0 旧全名且语义未变的沿用（`E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN`、`E0208_MOVE_OUT_OF_SHARED_GC`、`E0501`/`E0502`/`E0504`/`E0505`/`E0510`/`E0905`），语义已变的按现行定义新起（`E0213_FINALIZER_SIDE_EFFECT_FORBIDDEN`、`E0506_IMPL_EFFECT_EXCEEDS_TRAIT` 等）；
  - `E0105` 在编译器里按文件种类用 `E0105_JN_PARSE_ERROR` / `E0105_JNI_PARSE_ERROR` 两个名字，这是有意细分，不算一码多义：注册表以 `E0105_PARSE_ERROR` 为全名，两者登记为变体名；
  - 一码多义的旧名（`E0202_ARENA_INVALIDATION`、`E0209_*`）登记为退役名：规范正文叙述历史时可出现，编译器出现即报错；
  - 扫描函数接收文本输入而不是直接读盘，测试可以喂篡改样本，不必临时改仓库文件。
- 摩擦点：
  - 首跑 `diag-check` 即零问题，先用反例测试确认扫描器生效（编译器样本、规范样本均被点名），再信任正例；
  - naming 套件把 `next/specs/` 下所有 `.md` 纳入基线语料，新卷触发“基线中没有该文件”。按既有机制在 `accepted_diffs.json` 末尾登记一条（新卷无 jenny 围栏，不属命名迁移面），未改语料清单逻辑；
  - 测试初稿把编译器全名数写成 19（误把裸 `"E0105"` 计入），实为 18。
- 验收：c1_gate 6、grammar 11、lexer 28、naming 6、parser 24、sema 49、diagnostics 13 全过；`grammar-check`、`diag-check` 退出 0；seed_10 20/20；审计 D2 33 → 0（D1 8 条为既有深层引用提示，未变）。
- 未做：`compiler/README.md` 未加 `diag-*` 命令说明（按提交规范走单独的 `docs(compiler)`）；AGENTS.md §1 的真值源清单未加注册表（需 `docs(agents)`，待用户决定）。
