# P-34 现状探针：带品牌参数的用户类型

- **用途：** 给 [P-34](../../design/archive/v0.2-working-specs/proposals/arena_brand_parameterized_types_proposal.md) §1.3 提供现状实测
- **运行：** `node docs/tests/2026-11-23_p34_brand_param_probes/run_probes.mjs`
- **基线：** `develop` = `7a65d07b`（含 `S2.3-1a`），2026-11-23 实跑

## 结果

```text
q01_implicit_node            默认=E0109  --allow-vnext=零诊断
q02_explicit_node            默认=E0105,E0109  --allow-vnext=E0105
q03_explicit_missing_arg     默认=E0105,E0109  --allow-vnext=E0105
q04_implicit_mix             默认=E0109  --allow-vnext=零诊断  run=◇ 不可执行：f：未定义的名字 BumpArena（local.jn:8） ✗ f：unrunnable f：未定义的名字 BumpArena（local.jn
q05_enum_explicit            默认=E0105,E0109  --allow-vnext=E0105
q06_fn_brand_param           默认=E0105  --allow-vnext=E0105
q07_brand_and_type_param     默认=E0105  --allow-vnext=E0105
q08_vec_brand_arg            默认=E0109,E0303  --allow-vnext=E0303
q09_host_with_explicit_node  默认=E0105,E0109  --allow-vnext=E0105
q10_field_brand_lost         默认=E0109,E0345  --allow-vnext=E0345
```

## 读法

- `q01`、`q04`：不带 `<'a>` 的节点结构体在 `--allow-vnext` 下零诊断，包括两个域的节点互换（`q04`）。`jrt` 还没有 `BumpArena`（随 `S2.3-2`），所以 `run` 报“未定义的名字”，运行期 UAF 暂时无法演示。
- `q10`：`n.text` 被定成无品牌 `arena str`，读字段时品牌被丢掉。
- `q02`、`q03`、`q05`～`q07`、`q09`：显式品牌形参目前在文法层报 `E0105`。
- `q08`：`Vec<'a>` 报 `E0303`，与提案 N14 一致。
