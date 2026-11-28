# S2.4-2 `gc_policy` 验收留出探针（claude-acceptance，2026-11-28）

> 权威结论见验收报告 [`2026-11-28_s2_4_2_gc_policy_acceptance.md`](../2026-11-28_s2_4_2_gc_policy_acceptance.md)。本目录是报告里“五维留出探针”一节的可复跑材料。

一键复跑：`bash run_probes.sh [jenny.ts 路径]`。每行打印期望、实得（诊断码计数和退出码，或诊断落点）以及 PASS / FAIL。

| 探针 | 维度 | 构造 | 期望 |
| :--- | :--- | :--- | :--- |
| `h01_generic_fn_only` | ① 本地 + 泛型函数单态化 | `Cell<T>` 只在泛型函数体内以 `gc Cell<T>` 出现，经 `mk(5)` 实例化 | `rc_only`：`W0308` 级别 2 ×1 |
| `h01b_generic_uncalled` | ① 对照 | 同上，泛型函数从未调用 | 零诊断 |
| `h02_alias_crossdomain` | ② 成员导入 + `type` 别名 + 跨包泛型 | `import lib.{HNode}`，`type HB = HNode<Boxed>`，`Boxed` 持 `gc? HB` | 默认 `cyclic`：`W0308` 跨界 ×1 |
| `h03_qualified_enum` | ③ 模块限定类型位 + `enum` 载荷 | `S` 持 `lib.Slot<gc S>` | `rc_only`：`W0308` 级别 1 ×1 |
| `h04a_samename_xpkg` / `h04b_samename_xpkg` | ④ 同名异源（成对） | 本包 `Peer` 持 `lib.Node`，`lib.Node` 持 `gc? lib.Peer`；`h04b` 改名 `Peer2` | 两者都零诊断 |
| `h05_entry_indep` | ⑤ 配对 `.jni/.jn` + 入口无关 | 跨界环声明在依赖包配对的 `.jni/.jn` 里，分别从 `case.jn`、`lib/mod.jn`、`lib/mod.jni` 和两文件联合入口检查 | 各入口都报在 `lib/mod.jni:3:20`，只报一次 |
| `h06_forbid_paired_jni` | ⑤ 配对 `.jni/.jn`（`forbid`） | `gc` 出现在 `.jni` 蓝图签名第 4 行 | 从 `.jn` 入口和 `.jni` 入口检查，`.jni` 一侧的 `E0520` 都报在 `m.jni:4:13` |
| `e01_toml_comment` | 清单 | `[build]` 键值带行尾 `#` 注释，加 `warn_gc_self_cycles = false` | 不报 `E0514`，静默开关生效 |
| `e02_cli_override` | CLI | 清单写 `cyclic`；`--gc-policy=forbid`，`--gc-policy rc_only`（空格形式，放在文件前或后） | 分别报 `E0520`、`W0308` |
| `e03_manifestless` | CLI / 单文件 | 无清单；`--gc-policy=forbid`、`=tracing`、缺取值 | `E0520` ×2；非法取值和缺取值都退出码 1 |
| `e04_forbid_positions` | `forbid` 类型位置 | `enum` 载荷、元组字段、`static`、`impl` 方法返回、闭包形参、泛型实参 | `E0520` ×6（`E0704` 是 `static` 的既有规则，与本单无关） |
| `e05_forbid_crossdomain` | `forbid` 不叠报 | 跨界环在 `forbid` 下 / `--gc-policy=cyclic` 下 | 只报 `E0520` / 只报 `W0308` |
| `r01_multiseg_forbid` | ⑤ 多段 `.jni`（复核轮新增） | `forbid` 下 `gc` 分别在第二个 `jenny_decl` 段（`m.jni:11:13`）与 `jenny_test` 段（`m.jni:16:10`） | `.jn`、`.jni`、联合三种入口各报一次，落点一致 |
| `r02_multiseg_nongc` | ⑤ 多段 `.jni`，非 gc 码对照（复核轮新增） | `jenny_test` 段里有未声明名字（`E0347`，`m.jni:16:16`） | 三种入口落点一致，与基线相同 |

首轮实测（待验提交 `9d3db401`）：共 25 格，22 格 PASS，3 格 FAIL（`H05-jn`、`H05-both`、`H06-jn`）。3 格同一根因，见报告 F1。

复核轮实测（待验提交 `d299cebf`，等同主控实测的 `22efcfd2`）：共 31 格（首轮 25 格 + 复核新增 R01 / R02 共 6 格），31 格全部 PASS。
