# T-20261219-front-r2a-post-provider-debt-design：提供者结构债梳理与 `ImplProviderTable` 设计

- **Agent：** claude-code
- **状态：** ⏸ 暂停，等用户拍板
- **来源：** [交接单](../../handoff/T-20261219-front-r2a-post-provider-debt-design.md)
- **分支和起点：** `develop`，`2dc06308e`

## 做了什么

1. 盘点各处自行推算提供者的代码，写成[设计文档](../../plan/2026-12-19_impl_provider_table_design.md) §2。
2. 设计 `ImplProviderTable`：数据结构、稳定键、结算时机、切换与删除清单（§3）。
3. 整理 5 项待拍板问题及证据（§1），给出 `D521`～`D531` 等台账的归属（§5）。
4. 更正 `D477`、`D522` 的现状，给 `D478`、`D528`、`G-66` 补证据。
5. 把 `V15` 加进 `canonical_module_tests.ts` 第 33 项⑥。

## 验证

| 项 | 结果 |
| :-- | :-- |
| `canonical_module_tests`（含 `V15`） | 34/34 通过 |
| 撤回变异：对外类型只认本模块蓝图（导出副本） | 在 `V15` 断言处变红 |
| 本单探针 `2026-12-19_impl_provider_table_probes/cases.jnp` | 49 格，不符 0，其中 21 格为已登记的开放问题 |
| `R2a` 之前的基线 `dbb629e5` 对照 | `D477` 的 `CA1`～`CA4`、`CA6` 基线双端通过，当前 `jrt` 不可执行；`GA1`、`GA3`、`GA7`～`GA9`、`BA1`、`BA4`、`CA5`、`OA3`～`OA5` 两侧都不符合建议口径 |
| `G-66` 选 A 的单行试改（导出副本） | `GA3` 通过，`GA2` 得 42；专项套件停在第 26 项（锁的是现状），后续项没有跑到 |
| `fv_h2` | 依赖包 `verify` 为 `verified`；下游 `check` 零诊断，运行报 `CONTRACT_VIOLATION: ensures` |

没有跑全量 `regress`：本单没改 `compiler/src`，只给一个测试文件加了一条断言。

## 没做 / 交接

- 规范、编译器源码、`R2b`/`R2c` 交接单和 `R2b` 门禁都没动，等拍板。
- 结算点上全部 `impl` 头部是否都带 `declKey` 没有实测，列为实施单第 0 步的核实项。

## 需留意事项（告知）

- `D477` 的 `jrt` 回归由 `R2a` 引入，当时的验收没有覆盖到。它失败关闭，不会给出错误结果。

## 流程摩擦

无
