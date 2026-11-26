# T-20261126-d267-d268-closure-prop-assert 第 2 次复核留出探针

- **报告：** [`2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md`](../2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md)
- **对照：** 基线 = merge-base `dc451210` 导出副本；当前 = 验收对象 `0a47a0da` 导出副本。上一轮探针在 [`../2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/`](../2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/README.md)，本轮已全部复跑。
- 本目录专门对抗返工 R1 新写的单向配对（`stampInputs` 的 `isBlueprintTestSeg`）。

| 探针 | 场景 | 命令 | 基线 | 当前 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `d4_decl_member_import/` | `jenny_decl` 成员导入 `import case.util.{assert}`（用户函数体内越界），测试区 `assert(true)` | `check case.jni` / `run case.jni` | 零诊断 / **pass**（被劫持成内建） | 零诊断 / fault | ✅ 测试区经同文件 `jenny_decl` 看到导入，执行用户函数 |
| `d4b_decl_member_import_sig/` | 同上，导入的是 `assert(x: i64) -> i64` | `check case.jni` | `E0345` | `E0345` | ✅ 检查器与 `jrt` 都按导入的用户声明处理 |
| `d5_pub_and_private_type/` | 测试区用 `jenny_decl` 的 `pub struct Box`（类型身份）+ 单行断言 `mk().v => 3` | `run case.jni` | 2 pass | 2 pass | ✅ 单向配对不影响测试区类型身份 |
| `d6_local_closure_arity.jn` | 局部闭包 `val assert = fn(c: bool)` 传 2 个实参 | `check` | `E0346` | `E0346` | ✅（解释为什么撤回 `check.ts:1179` 是等价变异） |
