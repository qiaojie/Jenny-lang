# 可空切片写法：探针与测量复现件（P-27 附录 A）

基线：`S2.1c` 分支 `0d25ad1`。提案：[`nullable_slice_syntax_proposal.md`](../../design/specs/proposal/nullable_slice_syntax_proposal.md)。

| 文件 | 用途 |
| :-- | :-- |
| `cases/` | 现状探针（提案 §1.2、§5）：每个文件一种写法，`a*` 切片、`b*` 定长数组、`c*` `str?`、`d*` 泛型代入、`e*` 别名、`f*` `T??`、`g*` 表达式里的类型位置、`h*` `heap?` 对照、`k*` 诊断显示、`r*` 跑 `jrt` 取值 |
| `proto/` | 新写法 `[]? T` / `[N]? T` 的探针（提案 §3.2）：`p1`～`p7`、`p10`～`p13` 用新写法（现状是解析错误）；`p8`、`p9` 是写成可空的构造头；`p14` 是 `[]??`；`p15`～`p17` 是用 `([]T)?` 写的对照。原型下的结果见 `results_proto.txt` |
| `run_probes.sh` | 对 `cases/`、`proto/` 每个文件跑 `jenny check`，打印诊断码与首条报文 |
| `probe_ret.ts` | 跑入口函数并打印返回值（`jenny run` 只报 pass / fail）；`r*`、`p2`、`p4` 用它取值 |
| `results_current.txt` | `run_probes.sh` 在 `0d25ad1` 上的输出 |
| `results_proto.txt` | 同一批探针在原型（`0d25ad1` + `proto_parser.patch`）上的输出 |
| `results_run.txt` | `probe_ret.ts` 的取值结果（现状与原型） |
| `proto_parser.patch` | 原型补丁：`parseBaseType` 的 `[` 分支在 `]` 后接受 `?`，包成 `TypeNullable`。**只用于导出副本，不进仓库源码** |
| `ns_impact.ts` | 影响面的类型 AST 统计：语料（`compiler/tests`）、`library/`、`benchmarks/`、规范围栏，按“裸写元素可空 / 括号元素可空 / 引用构造器自带可空 / 整体可空”四类计数，`--list` 列出每处；另有一组 `probes`（本目录 `cases/`）用来核对分类器 |
| `ns_grep.py` | 文本补扫：围栏解析失败的片段和正文散文里的写法 AST 看不到，按文本找（只做定位，原意逐处人读） |

复现：

```bash
# 现状
cd compiler
bash ../docs/tests/2026-11-11_nullable_slice_probes/run_probes.sh .
node ../docs/tests/2026-11-11_nullable_slice_probes/probe_ret.ts ../docs/tests/2026-11-11_nullable_slice_probes/cases/r3_sizeof.jn arr
node ../docs/tests/2026-11-11_nullable_slice_probes/ns_impact.ts --list
cd .. && python3 docs/tests/2026-11-11_nullable_slice_probes/ns_grep.py

# 原型（导出副本；/tmp 配额小，副本放在家目录）
P=$PWD/docs/tests/2026-11-11_nullable_slice_probes
X=$(mktemp -d ~/jenny-export-XXXXXX)
git archive 0d25ad1 compiler library benchmarks docs/design/specs docs/tests | tar -x -C $X
ln -s $PWD/compiler/node_modules $X/compiler/node_modules
(cd $X && patch -p1 < $P/proto_parser.patch)
(cd $X/compiler && node tools/regress.ts)        # 36/36，摘要与回测清单 §1 基线一致
bash $P/run_probes.sh $X/compiler
mkdir -p $X/docs/tests/2026-11-11_nullable_slice_probes && cp $P/probe_ret.ts $X/docs/tests/2026-11-11_nullable_slice_probes/
(cd $X/compiler && node ../docs/tests/2026-11-11_nullable_slice_probes/probe_ret.ts $P/proto/p4_sizeof.jn)
rm -rf $X
```

`probe_ret.ts` 按自身位置的相对路径装载编译器，所以取原型的值要先把它拷进副本（上面倒数第 3 行）。
