# T-20261126-d267-d268-closure-prop-assert 复核轮留出探针

- **报告：** [`2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md`](../2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md)
- **对照：** 基线 = merge-base `dc451210` 导出副本；当前 = 验收对象 `d4927c0d` 导出副本。
- **复跑：** 在本目录执行 `node <副本>/compiler/src/jenny.ts <子命令> <文件>`；“故障体”统一为越界下标 `x[5]`（`INDEX_OUT_OF_BOUNDS`），用来判断执行的是用户函数体还是内建断言。

## D268 五维探针（用户 `assert` 分派）

| 探针 | 维度 | 命令 | 基线 | 当前 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `a1_local_closure.jn` | 本地（局部闭包 `val assert = fn…`） | `run --fn run` | fault | fault | ✅ 执行用户闭包 |
| `a2_member_import/` | 成员导入 `import case.util.{assert}` | `run case.jn --fn run` | **pass**（被劫持） | fault | ✅ 修好 |
| `a3_module_qualified/` | 模块限定 `util.assert(true)` | `run case.jn --fn run` | fault | fault | ✅ 不受影响 |
| `a4_same_name_diff_source/` | 同名异源（同模块裸 `assert` 走内建，`util.assert` 走用户） | `run case.jn --all` | bare pass / qual fault | 同左 | ✅ |
| `a5_paired/` | 配对 `.jni`/`.jn`：`jenny_decl` 声明 `pub fn assert`，测试区调用 | `run case.jni` | **pass**（被劫持） | fault | ✅ 修好 |
| `a5f_pub_sig/` | 配对 + 签名不符（`pub fn assert(x: i64)`，测试区 `assert(true)`） | `check case.jni` | `E0345` | `E0345` | ✅ 按用户签名检查 |
| `a5c_paired_private_test/` | 配对：`.jn` **私有** `fn assert(c: bool)`（未在 `.jni` 声明），测试区 `assert(true)` | `check case.jni` / `run case.jni` | 零诊断 / pass | 零诊断 / **fault** | ❌ 检查器按内建、`jrt` 调私有用户函数，两边分派不一致（本单引入） |
| `a5e_private_sig/` | 同上，私有 `fn assert(x: i64) -> i64`，测试区 `assert(true)` | `check case.jni` / `run case.jni` | 零诊断 / pass | 零诊断 / **illtyped**（`boolean 不能定型为 i64`） | ❌ **类型健全性缺陷**：检查器放行、`jrt` 报 `illtyped`（本单引入） |
| `a5d_private_helper/` | 对照：测试区调 `.jn` 私有 `helper()` | `check case.jni` | `E0347` | `E0347` | 说明检查器口径下测试区看不到 `.jn` 私有项 |
| `a6_test_local.jn/.jni` | 测试区局部闭包 `val assert = fn…` | `run a6_test_local.jn` | fault | fault | ✅ |
| `a7_user_sig_mismatch.jn` | `.jn` 用户 `fn assert(x: i64)` 传 `bool` | `check` | `E0345` | `E0345` | ✅ |
| `a8_user_arity.jn` | `.jn` 用户 `fn assert(x: i64)` 传 2 个实参 | `check` | `E0346` | `E0346` | ✅ |
| `a9_builtin_still.jn` | 无用户声明：内建 `assert(1)` | `check` | `E0345` | `E0345` | ✅ 内建照旧 |
| `c1_local_nonfn.jn` | 局部非函数 `val assert: i64` 被调用 | `check` | `E0345`（不能调用） | 同左 | ✅ |
| `c2_unloaded_import.jn` | 未装载外部成员导入 `import extpkg.m.{assert}` 后 `assert(1)` | `check` | `E0501` + 误套内建签名的 `E0345` | 只剩 `E0501` | ✅ 行为改善，但无语料 / 测试锁（撤回 `call_sig.ts` 改动不转红） |

## 基线既有、根因独立（登记 `D271`）

| 探针 | 命令 | 基线 = 当前 | 说明 |
| :--- | :--- | :--- | :--- |
| `a5g_foo_sig/` | `check case.jn` / `run case.jn` | 零诊断 / `illtyped` | 以 `.jn` 为入口时不检查配对 `.jni` 的 `jenny_test` 区，测试区类型错误直通 `jrt`；`check case.jni` 正确报 `E0345` |
| `a5h_private_foo/` | `check case.jn` / `run case.jn` | 零诊断 / `illtyped` | 同上；`check case.jni` 报 `E0347`（测试区看不到私有 `foo`），而 `run case.jn` 照样执行 |

## D267 留出探针（闭包体 `expr?` 语句）

| 探针 | 命令 | 基线 | 当前 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| `b1_method_closure.jn` | `run --all`（`impl` 方法体内闭包） | `TyCoverageError` | pass | ✅ |
| `b2_err_propagates.jn` | `run --fn run`（错误经 `?` 传出闭包，调用方 `catch` 置 `hit = 7`；反转条件对照转 fault） | `TyCoverageError` | pass | ✅ 错误真传出 |
| `b3_nonvoid_tail_mismatch.jn` | `check`（`-> i64` 闭包块尾 `true`） | `E0336` | `E0336` | ✅ 非 void 闭包口径不变 |
| `b4_nonvoid_tail_prop.jn` | `check`（`-> i64 ! E` 闭包块尾 `expr?`） | `E0336` | `E0336` | ✅ |
| `b5_void_tail_value.jn` | `run --all`（`-> void` 闭包块尾丢弃非 void 调用） | pass | pass | ✅ |
| `b6_test_closure.jni/.jn` | `run b6_test_closure.jni`（测试区内闭包） | `TyCoverageError` | pass | ✅ |
