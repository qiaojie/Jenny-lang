# T-20261207-p40-u32-hash 验收留出探针

报告：[`../2026-12-07_p40_u32_hash_acceptance.md`](../2026-12-07_p40_u32_hash_acceptance.md)

| 探针 | 维度 | 命令 | 期望 |
| :--- | :--- | :--- | :--- |
| `L01_exact_values_local.jn` | 1 本地 | `run --fn main` | 通过（42 条与 `oracle.c` 逐位一致的精确值断言：字符串含多字节 UTF-8、整数 32/64 位边界、`bool`/`char`、`struct`/元组/`[N]T`/`[]T`/`enum`/`Ordering`/空 `struct`/`T?`） |
| `L02_crosswidth_congruence.jn` | 1 本地 | `run --fn main` / `--fn n2` / `--fn n2w` | `main` 通过（跨宽度同值、混写判等同余、`T?` 直透、三态字符串、`gc` 身份同余与 `u32` 值域、`SlotPut.Placed/Full`、`typeid` 仍 `u64`）；`n2` 以 `INTEGER_OVERFLOW` 故障结束（提案 §4 N2）；`n2w` 通过 |
| `C06_reject.jn` | 1 本地 | `check` | `E0345` ×4（`u32` 进 `i32`/`u16`、`typeid` 进 `u32`、泛型返回 `u16`）+ `E0511` ×1（`impl Hash -> i32`）；`ok1` 零诊断 |
| `M02_member_import/` | 2 成员导入 | `run case.jn --fn main` | 通过 |
| `M03_module_qualified/` | 3 模块限定 | `run case.jn --fn main` | 通过 |
| `M04_same_name/` | 4 同名异源 | `run case.jn --fn main` | 通过（`case.a.Key` 手写 / `case.b.Key` 自动合成各走各的） |
| `M05_paired/` | 5 配对 | `run case.jn --fn main` | 通过（`.jni` 声明 `-> u32`，`.jn` 以 `wrapping_mul` 收尾） |
| `M05n_paired_u64/` | 5 配对反例 | `check case.jn` | `E0511` ×2 |
| `M05m_paired_mismatch/` | 5 配对反例 | `check case.jn` | `E0114` + `E0511` |

- `oracle.c`：按 `P-40 v1.1` §3.2 C 公式独立编写的期望值计算器（`clang -o oracle oracle.c && ./oracle`），字符串黄金值与 `runtime/c99/tests/test_rt_core.c` 一致。
- `runprobes.sh <树根>`：一次跑完上表（撤回变异时对 `/tmp` 副本执行）。

复现示例（仓库根目录）：

```
node compiler/src/jenny.ts run docs/tests/2026-12-07_p40_u32_hash_acceptance_probes/L01_exact_values_local.jn --fn main
node compiler/src/jenny.ts run docs/tests/2026-12-07_p40_u32_hash_acceptance_probes/M04_same_name/case.jn --fn main
```
