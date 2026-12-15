# `P06-2` 独立验收留出探针（claude-acceptance，2026-12-15）

- **任务**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`
- **报告**：[`../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md`](../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md)
- **一键复跑**：仓库根执行 `bash docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/run_probes.sh`
- 本机缺 32 位 C 头文件（`bits/wordsize.h`），C99 32 位档在本机无法编译；脚本 32 位档改跑 `jrt --target-bits=32`。

| 目录 | 内容 | 期望 |
| :--- | :--- | :--- |
| `pos/` | `h01`～`h10`：插值基本形态、`{{`/`}}`、`f32` 独立最短往返、`pub`-only `Debug` 全矩阵（隐藏字段 `, ..`、私有 `enum` `(..)`、自引用 `Node`、显式 `impl Debug` 优先）、`error` 的 `Display`/`Debug`、`FmtWrite` 自定义实现与 `write_char` 默认体、`FORMAT_ERROR_IN_MEMORY`、`StringBuf` 全 API 与 `--rt-audit=alloc`、控制流壳视图临时量 | `check` 零诊断；`jrt` / `jrt32` / C99 64 位（审计）退出码 0；名字含 `fault` / `bad` 的函数期望可恢复故障（退出码 1） |
| `neg/` | 词法（`lex_*`）、定型与逃逸（`ty_*`）、诊断（`dg_*`）、`StringBuf` 冻结（`sb_*`） | 诊断码见报告 §3 表；`lex_n9`（`const` 初值写 `f"abc"`）规范要求 `E0105`，现报 `E0344`（返工项 R2） |
| `sound/` | `s01`～`s03`：插值槽内对同一调用中已预约实参的宿主做 `mut` / `own` 操作 | **修复前**：`s01`、`s02` 零诊断放行并在 `jrt` 报 `EXCLUSIVE_VIOLATION` / `STALE_REF`（`s01` 在 C99 ASan 下报 heap-use-after-free）；**修复后**：须与同形无插值写法同判（`E0106`）。`s03` 为成对同构对照 |
| `cross/x1_import_qualified_pair` | 维度 2/3/5：成员导入、类型别名、模块限定路径、`.jni` 蓝图 + `.jn` `impl Display` 配对、跨模块 `pkg enum` 载荷遮蔽 | `check` 零诊断，`jrt` / C99 断言全过 |
| `cross/x2_user_jni_std_fmt_sink` | 用户包 `.jni` 蓝图写 `@std_fmt_sink` | `run` 被 `E0112` 拒绝（与既有 `@operator` 误用同口径：入口 `check` 不汇报被导入模块的声明级诊断） |

## 返工复核轮新增（2026-12-15，验收对象 `49590246`）

- **复核报告**：[`../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md`](../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md)
- `run_probes.sh` 已加入 `rework/` 目录（只打印诊断码）；`sink_mock/` 单独运行。
- 返工后，上表 `sound/s01`～`s03` 已按期望拒绝，`neg/lex_n9` 已改报 `E0105`。

| 目录 / 文件 | 内容 | 当前期望 |
| :--- | :--- | :--- |
| `rework/r01_slot_variants.jn` | 插值槽里对同一调用已预约的宿主做 `mut` 操作，6 种写法：`if`、`match`、嵌套插值、方法接收者、字段、第二个槽；另有 3 个放行对照 | 6 × `E0106`，对照零诊断 |
| `rework/r02_field_sibling_pair.jn` | `mut hd.sb` 与读兄弟字段 `hd.n` 同调用，普通版与插值版各一 | 2 × `E0106`（既有字段不敏感保守规则，两版同判） |
| `rework/r03_slot_block_assign.jn` | 插值槽与普通实参中的单行块赋值 `if c { v = Vec.new(); 1 } else { 0 }` | 2 × `E0106` |
| `rework/r04_const_c1..c6.jn` | `const` 初值中的插值串：`.len()`、数组字面量、`impl` 关联常量、局部 `const`、数组长度位、`if` 表达式 | c1～c4、c6 报 `E0105`；c5 报 `E0344`（告知项） |
| `sound/s04_block_assign_in_arg.jn` | `D480`：普通调用实参块内对已借出位置赋值，分变量 / 字段 / 整体重绑 / `match` 臂四种；另有 `own` 对照 | 4 × `E0106` + 1 × `E0201`；基线只报 `E0201`，4 处赋值零诊断（UAF） |
| `sink_mock/run_sink_cases.sh` + `sink_cases.tsfrag` | 复用 `compiler/tests/c99/p06_2_fmt_interp_tests.ts` 的 `buildMockStdFmtPackage`，在 `/tmp` 镜像里跑 K1～K10 `@std_fmt_sink` 检查用例；K8 另跑 `jrt` 与 C99 64 位审计执行 | 输出逐条对照复核报告 §4.2；K3、K8 零诊断，其余拒绝；K8 执行结果为 8、`live=0` |

## 第 2 轮复核新增（2026-12-15，验收对象 `dad9c9d8`）

- **报告**：[`../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md`](../2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md)

| 文件 | 内容 | 当前期望 |
| :--- | :--- | :--- |
| `rework/r05_block_compound_index_assign.jn` | `D480` 的两种变体：实参块内复合赋值 `n += 1`、下标赋值 `v[0] = 5`；对照 `t_ok` 在块内给无关变量赋值 | 2 × `E0106`；`t_ok` 零诊断。基线三个函数全部零诊断 |
