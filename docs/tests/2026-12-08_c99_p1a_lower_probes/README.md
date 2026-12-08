# C99-P1a 独立验收留出探针（`T-20261208-c99-p1a-lower`）

验收报告：[`../2026-12-08_c99_p1a_lower_acceptance.md`](../2026-12-08_c99_p1a_lower_acceptance.md)。

复现：`bash run3.sh <入口> main`（依次跑待验树 `jrt`、待验树 C99、基线 C99；`NOBASE=1` 跳过基线，`NEW` / `BASE` 环境变量可改编译器入口）。

| 编号 | 入口 | 维度 | 期望（待验树） | 基线 C99 |
| :--- | :--- | :--- | :--- | :--- |
| H02 | `h02/case.jn` | 同名异源（两模块同名 `trait Tr` / `struct Holder`，`Item` 分别为 `u8` / `i64`）+ 类型别名 `type AH = a.Holder` + 模块限定 `b.Holder.Item` / `b.Tr` | `jrt` pass，C99 返回 0 | `ABI_UNRESOLVED_TYPE` |
| H03 | `h03_ctor.jn` | 泛型结构体字面量上下文推断：方法实参、赋值、结构体字段、类型别名注解、函数实参、`match` 臂 | `jrt` pass，C99 返回 0 | `C_COMPILE_FAILED` |
| H04 | `h04/case.jn` | 跨模块 `[]i64` / `mut []i64` / `[3]i64` 三个 impl 并存；`dyn Hd` 与模块限定 `dyn t.Hd`；泛型 `[N]` 调用 | `jrt` pass，C99 返回 0 | `MISSING_EXPR_TYPE` |
| H05 | `h05/case.jn` | 常量泛型：本模块 / 依赖模块同名常量、成员导入 `Lim.A`、模块限定 `a.Lim.A`、别名 `AL.A`、`const M` 形参转发、算术实参 | `jrt` pass，C99 返回 0 | `MONO_UNRESOLVED_CONST_ARG` |
| H05e | `h05e/case.jn` | 同名异源 `const K` 被两侧 `impl` 关联常量引用 | 基线与待验树都误报 `E0344`（登记 `D419`） | 同左 |
| H06 | `h06/case.jn`（对照 `h06_builtin_tl.jn`） | 用户同名 `ThreadLocal<T>` / `Atomic`：成员导入、模块限定、别名；对照真内建 `ThreadLocal<i64>` | `jrt` pass，C99 返回 0；对照文件 verify 报 `E0109` | `DOMAIN_DEFERRED_TO_V0_4` |
| H07 | `h07/case.jn` + `case.jni` | `.jni` 声明带 `invariant` 与字段默认值的 `struct W<T: A \| B>`，`.jn` 给 `impl` | `jrt` pass，C99 返回 0 | `MONO_FN_NOT_FOUND` |
| H08 / H08b | `h08_inv_fail.jn` / `h08b_inv_plain.jn` | 构造违反 `invariant` 的值 | C99 报 `CONTRACT_VIOLATION`；`jrt` 判 pass（基线 `jrt` 同样，登记 `D418`） | `MONO_FN_NOT_FOUND` |
| H09 | `h09_mono_refine.jn` | 类型集约束 `W<T: i32 \| u8>` + `invariant` + 整数字面量在 `W<i32>` / `W<u8>` 注解下构造 | `jrt` pass，C99 返回 0；撤回 `mono.ts#refineExpectedNominal` 后 C99 报 `MISSING_EXPR_TYPE`（单测未锁，见报告 V2） | — |

`perf_probes/`（`impact_scan` 自动排除，按验收 SOP §3 大探针规范放这里）：

| 编号 | 入口 | 现象（基线与待验树一致，登记 `D420`） |
| :--- | :--- | :--- |
| H01 | `perf_probes/h01_polyrec.jn` | 三分支多态递归，`jenny check` 超 120 秒 |
| H01b | `perf_probes/h01b_polyrec1.jn` | 单分支无 `Boxable` 约束：约 15 秒后报 `E0515` |
| H01c | `perf_probes/h01c_polyrec_ok.jn` | 单分支：`jrt` 约 18 秒 pass；`--backend=c99` 超 120 秒 |
