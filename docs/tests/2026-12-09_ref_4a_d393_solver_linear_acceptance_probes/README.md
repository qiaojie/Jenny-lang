# Ref-4a（D393）独立验收留出探针

报告：[`../2026-12-09_ref_4a_d393_solver_linear_acceptance.md`](../2026-12-09_ref_4a_d393_solver_linear_acceptance.md)

| 文件 | 维度 | 内容 |
| :--- | :--- | :--- |
| `H01_local_lit_chains.jn` | 1 本作用域 | 字面量链进 `u8`/`i8`/`f32`/`f64`/`i32`/`[3]u8`、`-128` vs `-(128)`、比较两侧、移位、错型叶、`null` 叶 |
| `H02_local_shell_new_field.jn` | 1 本作用域 | `if`/`match`/`??` 壳嵌套、字段错链、窄化后字段链、`new heap` 操作数链、闭包体链 |
| `H03_pkg/` | 2 成员导入与别名 + 3 模块限定 | 依赖包 `libq`：`import libq.{Byte, Q, idb}` 与 `libq.Byte`、`libq.K`、`libq.idb(...)`、`libq.Q` 字段链 |
| `H04a_shadow.jn` / `H04b_noshadow.jn` | 4 同名遮蔽成对 | 局部 `val n` / 形参 `n` 遮蔽顶层 `fn n` vs 改名版，除 `E0316` 外结论一致 |
| `H05_generic_typeset.jn` | 5 泛型类型集 | `<T: u8 \| u16>`、`<T: f32 \| f64>`、`<T: i8 \| i16>`、泛型实参链、`invariant` 子句 |
| `H06_pair/` | 5 `.jni`/`.jn` 配对 | 蓝图 + 实现：trait impl 方法体、固有方法、类型集函数、闭包体链 |
| `H07_hint_dep.jn` | 对抗（摘要缓存 hint 键） | 同一二元节点先无 hint 再以对侧类型为 hint 重探（比较两侧、`??`、`match`） |
| `H08_probe_ref.jn` | 对抗（`probeRef` 记忆化） | 左子树判定为 `null`、右操作数为导入但不可解析名的链（`r6`/`r7` 用于锁 FC-R4A-8 右侧分支） |
| `gen_perf.sh` | 性能 | 按需生成 `N=200/900` 深链（不入库静态大文件） |

复现（逐节点对拍）：把本目录拷进基线与待验两份 `/tmp` 副本的 `compiler/tests/spec_corpus/ZZACC/`，在待验副本 `compiler/` 下运行
`node tools/solver_diff.ts --base <基线副本> --cur <待验副本> --sets spec_corpus`。
