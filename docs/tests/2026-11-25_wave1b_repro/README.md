# 批次 `B-20261125-s2-wave1b` 复现探针

- **作者：** claude-acceptance，2026-11-25
- **复现基线：** `develop` @ `e433041b`（含 `D247` + `D248` 修复）
- **用法：** 在仓库根目录逐个执行

  ```bash
  node compiler/src/jenny.ts check docs/tests/2026-11-25_wave1b_repro/<名>.jn --allow-vnext
  node compiler/src/jenny.ts run docs/tests/2026-11-25_wave1b_repro/<名>.jn --unchecked --fn main
  ```

| 探针 | 台账 | 严重度 | 基线实测 | 修复后期望 |
| :-- | :-- | :-- | :-- | :-- |
| [`d256.jn`](./d256.jn) | `D256` | Major | 零诊断；run --unchecked 报 [READ_MOVED] | E0201（`T.Item` 无约束，按保守假设不可复制、`own` 后不可再用） |
| [`d255.jn`](./d255.jn) | `D255` | Minor | E0203（`T.Item` 截成末段名撞上 `struct Item`） | 零诊断（`type Item: Boxable` 已排除视图） |
| [`d254.jn`](./d254.jn) | `D254` | Minor | E0348（找不到 `next`） | 零诊断（`T.It` 的约束 `Iter` 提供 `next`） |
| [`d242.jn`](./d242.jn) | `D242` | Major（健全性红线计入） | 零诊断；run 报 unrunnable（变体 Node 没有字段 kind） | 拒绝（台账建议 `E0345`，第 0 步按规范核定） |
| [`d245_tls.jn`](./d245_tls.jn) | `D245 ②（B2）` | — | E0713（误报） | 零诊断（`E0713` 只管 `ThreadLocal<T>`，`@tls static` 可持域绑定值） |
| [`d245_tls_ro.jn`](./d245_tls_ro.jn) | `D245 ②（B3）` | — | E0348（误报；`jrt` 也报“未定义的名字 T_DOC”） | 零诊断（只读方法可经 `@tls static` 调用）；`jrt` 侧见交接单 |
| [`d245_shared.jn`](./d245_shared.jn) | `D245 ③（B4）` | — | 零诊断（漏报） | E0704（`BumpArena` 为 `!Send`，`shared(mutex) Doc` 不满足 `Send`） |
| D247/D248 验收探针 `run_probes.mjs --only=C10` | `D258` | Major | 同模块配对 `.jni` 写 `Item = str`、`.jn` 写 `Item = i64`：报 `E0345`（位置与原因都不对）；跨模块变体零诊断、run 报 `illtyped`（[报告](../2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md) §4.3） | `impl` 处报蓝图不一致 |

各探针只用于复现，修复单把它们改写成规范语料（一分支一文件）后再锁定。修复后期望一栏是验收线按现行规范给出的推定，第 0 步须逐条引条文核实。
