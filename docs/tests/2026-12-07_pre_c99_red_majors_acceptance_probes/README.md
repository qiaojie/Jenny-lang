# T-20261207-pre-c99-red-majors 验收留出探针

报告：[`../2026-12-07_pre_c99_red_majors_acceptance.md`](../2026-12-07_pre_c99_red_majors_acceptance.md)

- `d381/`：`D381` 留出探针 H01–H19（单文件直接 `check`；子目录是多模块包，对其中的 `case.jn` 执行 `check`）
- `d386/`：`D386` 留出探针 K01–K17（K10b/K10c 用于复现基线既有缺陷 `D395`）
- `d387/`：`D387` 运行探针 R01–R03（R01 用 `run --all`，R02 用 `run --fn dup --unchecked`，R03 用于复现基线既有缺陷 `D394`）

复现示例（仓库根目录）：

```
node compiler/src/jenny.ts check docs/tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d381/H01_nested_view_struct.jn
node compiler/src/jenny.ts run docs/tests/2026-12-07_pre_c99_red_majors_acceptance_probes/d387/R01_ensures_excl.jn --all
```
