# P-29 提案探针与数据（`v1` `claude-code` 2026-11-17；`v2` 重测 `agy-design` 2026-11-23）

提案：[`variadic_type_params_and_tuple_declaration_proposal.md`](../../design/archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md)。`v2` 重测基线：`develop` `ac8d0abe`（分支 `P29-v2`；原 `v1` 起点为分支 `S2.2` `5ca82b00`）。**只测不改**：本目录的东西都不进 `compiler/`。

| 文件 | 内容 | 怎么跑（在 `compiler/` 下） |
| :-- | :-- | :-- |
| `cases/*.jn` | 85 个 `v1` 探针。前缀：`a` 构造与传递、`b` 读分量、`c` `()`、`d` 比较与约束、`e` `...`、`f` 内部名、`g` 所有权与来源、`h` / `s` 结构体对照、`i` 用户 `@builtin`、`j` 补充、`k` 同名声明。文件头 `// run: f1 f2` 列出要在 `jrt` 上运行的零参函数 | — |
| `cases_v2/*.jn` | 6 个 `v2` 新增探针：`v01` P-33 自动标记、`v02` `Default`/`Clone` 与 8 元上限、`v03`/`v04` `D233` 视图字段只读（结构体与元组对照）、`v05`/`v06` M2 `own` 解构后重用宿主反例（结构体 `D167` 与元组） | — |
| `run_all.ts` | 对目录里每个 `.jn` 打印检查器结论（码、告警；检查器内部错误也捕获）和 `jrt` 运行结果 | `node ../docs/tests/2026-11-17_p29_probes/run_all.ts $PWD ../docs/tests/2026-11-17_p29_probes/cases`（及 `../docs/tests/2026-11-17_p29_review_probes/cases`、`../docs/tests/2026-11-17_p29_probes/cases_v2`） |
| `results_current.txt` | `ac8d0abe` 上全部 94 个探针（作者 85 + 评审留出 3 + `v2` 新增 6）的完整输出（已补齐 `v1` 缺失的 `j03`、`k01`、`s1`～`s11` 共 13 个探针） | — |
| `messages.txt` | 全部 94 个探针在 `ac8d0abe` 上的 `jenny check` 诊断文案（路径写成 `<repo>`） | `node src/jenny.ts check <文件>` |
| `usage_scan.ts`、`usage_scan_result.txt` | 全库元组用量（`ac8d0abe` 重扫）：用项目的词法 / 解析器数 `TypeTuple` / `TupleExpr`，逐处列源码行 | `node ../docs/tests/2026-11-17_p29_probes/usage_scan.ts --list` |
| `scan_spec_reads.ts`、`scan_spec_reads_result.txt` | 规范围栏里“读元组分量”的写法（`ac8d0abe` 重扫，解析不了，文本搜索）；输出里 `t.0 / t.1 访问` 的 6 行是误匹配 | `node ../docs/tests/2026-11-17_p29_probes/scan_spec_reads.ts` |
| `proto_parse.patch` | `v1` 文法层原型补丁（基于 `5ca82b00` 的 `rd_parser.ts`、`expr_core/index.ts`）：`.0` 专用诊断、元组 / 分组模式、`<...T>` | 在导出副本上 `patch -p0`（路径相对仓库根） |
| `proto_parse.ts`、`proto_parse2.ts`、`results_proto_parse.txt`、`results_proto_parse2.txt` | 在打了补丁的副本里解析 17 + 5 条片段，打印诊断数 | 复制进副本的 `compiler/` 后 `node proto_parse.ts` |

**两处与提案正文有关的提醒：**

- `d01_eq.jn`、`d08_cmp_literal.jn`：检查器内部错误（`TyCoverageError`），`run_all.ts` 捕获后打印；`jenny check` 直接以栈追踪退出（台账 `D164`），`ac8d0abe` 上仍复现。
- 原型**没有**改 `for` 绑定与字段声明（`for (a, b) in v`、`pub ...p: T` 在原型里仍报解析错误），提案 §1.6 与 §6 逐项写明。
