# T-20261116-d124-fill-trivial-copy 任务日志

- **来自 / 交给：** claude-acceptance → claude-code；**状态：自检通过，待独立验收**（只有验收线能写“已验收”）
- **分支：** `S2.2`，起点 `a4d797e4`（交接单所在提交之后的第一个提交；工作区干净开工）
- **交接文档：** [`docs/handoff/T-20261116-d124-fill-trivial-copy.md`](../../handoff/T-20261116-d124-fill-trivial-copy.md)
- **范围：** 台账 `D124`（数组 `fill` 元素需要析构，检查零诊断、运行 `DOUBLE_DROP`）报新码；顺带补 `D135` 的语料。不改 `fill` 语义，不碰 `D123` 其他构造写法、`D126`、`D129`，不碰 `S2.2-3` 的 `jrt` / `rcheck`，后端不改。

| 产物 | 位置 |
| :-- | :-- |
| 判定与点名 | `compiler/src/verify/predicates.ts`（`trivialCopyBlame`）、`compiler/src/verify/decl_check.ts`（`checkConstruct` 数组分支） |
| 规范与登记 | `core/01` §2.1；`next/08` 新增 `E0352`（130 码），`E0314` 行去掉 `D124` |
| 语料 | `spec_corpus/E0352/`（13 反 7 正）；`E0211-N31`～`N33`、`E0217-P2`（`D135`） |
| 单元测试 | `tests/predicates`（2 项）、`tests/diagnostics`（1 项：位置 / 文案 / 修法）、`tests/runtime/exec_tests.ts`（1 项：绕过检查器的 `DOUBLE_DROP` 区分格） |
| 探针与原样输出 | `docs/design/archive/v0.2-acceptance-probes/2026-11-16_d124_fill_probes/`（`results_base.txt`、`results_run_base.txt` 是起点；`results_after.txt`、`results_run_after.txt` 是终态） |

## 1. 第 1 步实测（起点 `a4d797e4`，`check` 与 `run --fn`）

填充值写法按交接单列：临时值、`own s`、不写 `own`、`new heap`、函数调用结果。**起点** = 未改编译器；**终态** = 本任务终态。

| 元素类型 | 探针 | 起点 `check` | 起点 `run` | 终态 `check` |
| :-- | :-- | :-- | :-- | :-- |
| `Vec<i64>`（临时值 `Vec.new()`） | `e01_vec` | 零诊断 | `DOUBLE_DROP`（Vec 缓冲区重复释放） | `E0352` |
| `Vec<i64>`（函数调用结果） | `e10_fn_result` | 零诊断 | `DOUBLE_DROP` | `E0352` |
| 含 `Vec` 字段的结构体 `S`（`own s`） | `e02_struct_own` | 零诊断 | `DOUBLE_DROP` | `E0352` |
| 同上（构造字面量） | `e02c_struct_lit` | 零诊断 | `DOUBLE_DROP` | `E0352` |
| 同上（具名值不写 `own`） | `e02b_struct_noown` | `E0211` | 不执行（check 拒绝） | `E0211` + `E0352`（两个独立问题，各报各的） |
| 结构体套结构体（`Out.i: In`，`In.v: Vec`） | `e12_struct_nested` | 零诊断 | `DOUBLE_DROP` | `E0352`（点名两层） |
| `heap i64`（`new heap i64 { 1 }`） | `e03_heap` | 零诊断 | `DOUBLE_DROP`（堆块重复释放） | `E0352` |
| `String`（`String.from_str("a")`） | `e04_string` | 零诊断 | **`LEAK`**（不是 `DOUBLE_DROP`：共享值按位复制不增计数） | `E0352` |
| `String`（字面量 `"a"`） | `e04b_string_lit` | 零诊断 | `pass` | 零诊断（见 §5 第 2 条） |
| 带 `drop` 钩子的类型 | `e05_drop_hook` | 零诊断 | `DOUBLE_DROP`（`D` 重复析构） | `E0352` |
| 带析构载荷的枚举（填充值 `E.A(Vec.new())`） | `e06b_enum_payload_live` | 零诊断 | `DOUBLE_DROP` | `E0352` |
| 同上（填充值 `E.B`，无载荷） | `e06_enum_payload` | 零诊断 | `pass`（值上无载荷，侥幸） | `E0352`（按类型判，不按值判） |
| 元组 `(i64, Vec<i64>)` | `e07_tuple` | 零诊断 | `DOUBLE_DROP` | `E0352` |
| 主柄 `handle(own) S`（`own o`） | `e08_handle_own` | 零诊断 | `DOUBLE_DROP`（主柄被复制后析构了两次） | `E0352` |
| 嵌套数组 `[2][2]Vec<i64>` | `e09_nested` | 零诊断 | `DOUBLE_DROP` | `E0352` |
| `Vec<i64>?`（`fill: null`） | `e11_nullable` | 零诊断 | `pass`（值是 `null`，侥幸） | `E0352`（可空对存储分类透明） |
| 泛型：`fn f<T>(own x: T) -> [2]T { … fill: own x }` | `g01_unbounded` | 零诊断 | 不可运行（泛型函数） | `E0352`（定义处，见 §5 第 6 条） |
| 泛型：`<T: TrivialCopy>`，实例化为 `i64` | `g02_trivialcopy` | 零诊断 | `pass` | 零诊断 |
| 泛型：`<T: TrivialCopy>`，实例化为 `Vec<i64>` | `g01b_generic_bounded_vec` | `E0515`（调用点，现行） | — | `E0515`（不变，`fill` 在定义处按约束放行） |
| 平凡对照：`i64`、`bool`、`f64`、纯标量结构体、`[4]u8`（嵌套数组）、`i64?`、弱柄 `handle S`、`(i64, bool)` | `p01`～`p08` | 零诊断 | 8 / 8 `pass` | 零诊断，8 / 8 `pass`（`results_run_after.txt`） |
| `new stack [n]Vec<i64> { fill: … }` | `s01_stack_vec` | **`E0310`**（现行） | 绕过检查器：`LEAK`（`--unchecked`） | `E0310`（不变） |
| `new stack [n]i64 { fill: 0 }` | `s02_stack_i64` | 零诊断 | — | 零诊断 |

**`new stack`：** 已被 `E0310`（`next/07` §2 第 5 条，要求 `TrivialCopy ∧ ¬IsView`）先拦下，同一要求由现行码报，不重复；`checkConstruct` 对 `new stack` 的数组操作数（`inNew`）不再报 `E0352`。按交接单“被别的码先拦下就在日志写明原因，不改”，`next/07` §2 第 59 行没有动。

## 2. 实现

**根因类：** `fill` 是按位复制的写法，规范写了“要求 `TrivialCopy(T)`”，检查器没有这一检查；`E0314` 只管初始化项种类 / 个数。

**修法性质：根本解决，没有新增判定。** `trivialCopyType` 已有的存储分类（`classifyStorage`）是唯一的“是否平凡”规则，`E0352` 复用它：

- `predicates.ts` 新增 `trivialCopyBlame(ix, t, allowViews)`：逐层展开类型的组成部分（结构体字段、枚举变体载荷、元组分量、数组元素、`Option` / `Result` 的类型实参、可空内层、别名目标），在**叶子**上问 `classifyStorage`，不平凡的叶子就是原因。展开用的 `namedPartsLabeled` 与原先谓词折叠用的 `namedParts` 共用一份枚举（`namedParts` 现在是 `namedPartsLabeled` 去掉称呼），不是第二份结构遍历。
- 原因分五类：`owned`（拥有存储，`Vec` / `heap T` / 主柄等）、`drop-hook`、`shared`（`String`、`gc` / `shared`）、`view`、`param`（没有 `TrivialCopy` 约束的类型形参）。
- `decl_check.ts` 数组分支新增 `FillInit` 判定：非 `new stack`（`inNew`）时调 `trivialCopyBlame(…, allowViews=true)`，非空就在 `e.init.value.span`（`fill:` 后面的值）报 `E0352`，消息点名位置链与原因，修复建议给逐元素写法。
- 无法下结论（外部类型、自递归）的 `deferred` 走 `skip("E0352", unkCat(h.elem), …)`，按 Q4 不透明不报，计入跳过审计。

消息样例（`e12_struct_nested`）：

```text
E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY `fill` 把填充值按位复制成 2 份，元素类型 `Out` 不满足 TrivialCopy：
`Out` 的字段 `i` → `In` 的字段 `v`：`Vec<i64>` 拥有存储，需要析构；各份副本出口各析构一次，同一份存储会被重复释放
修复建议：`fill` 把同一个值按位复制成 N 份，需要析构的元素会被析构 N 次：改成逐元素写法 `[2]S { S { … }, S { … } }`；
或先建空容器再逐个放入；或换成可平凡复制的元素类型（泛型元素在定义处写 `<T: TrivialCopy>`）。
```

**规范与登记（同批，`70e107ee` + `9a6091e7`）：** `core/01` §2.1 在“要求 `TrivialCopy(T)`”后写明违反时的码、位置、点名要求，引用用户 2026-11-16 裁定；`next/08` 登记 `E0352`（`diag-sync` 幂等，`diag-check` 130 码）；`E0314` 行去掉 `D124`、保留 `D123`。码号核对：起草时 `E03xx` 下一空号 `E0352`，`diag-check` 前后核对没有被占用（`P-28` 提案里出现过的 `E0352` 只是候选，它的 Q4 复用了 `E0345`）。

## 3. G2（先红）

| 项 | 起点红格 |
| :-- | :-- |
| `E0352` 语料 | 13 反例全红（`缺 E0352`）；7 个正例起点即绿（近邻正例，与反例只差元素类型） |
| `D135` 4 条语料 | 起点即绿 4 / 4（行为已对，是覆盖缺口，不是缺陷） |
| `predicates` 新测 2 项 | 起点无 `trivialCopyBlame`，导入即失败 |
| `diagnostics` 新测 1 项 | 起点 4 个场景都是 0 条 `E0352` |
| `exec_tests` 区分格 1 项 | 起点即绿（用 `compile()` 绕过检查器，直接证明反例拦的是真问题：Vec / 含 Vec 字段的结构体 / `heap i64` / 带钩子类型四种在 `jrt` 里全是 `DOUBLE_DROP`，`i64` 的 `fill` 通过） |

正例能区分对错：`E0352-N*` 与 `E0352-P*` 两两对照，反例按类型判（`N6` 枚举、`N12` 可空）、正例（`P1`～`P7`）覆盖标量、纯标量聚合、可空标量、弱柄、泛型 `<T: TrivialCopy>`、逐元素写法、字符串字面量。

## 4. G4（提交态导出副本：`git archive` 的 `6e151d67`；起点副本 `a4d797e4`；`node_modules` 链接到主检出）

| 项 | 结果 |
| :-- | :-- |
| `regress` | **38 / 38**（339.1 秒）；E19 `tsc` 0 错误；E16 规范语料 1232 条：`run` 1176 / 1176，`gap` 52（误报 0），`known` 4；E20 `exec_tests` 58；E25 谓词 20；E29 规则矩阵 760 组合、异常 0；E34 能力缺口 0 |
| `--catalog` | 309 / 309 |
| 四个 `*-check` | `grammar-check`（零漂移）、`diag-check`（130 码）、`attr-check`、`builtin-check` 全过 |
| 新种子 `fuzz --n 3000 --seed 20261303` | 终态：接受 473（干净 323，未验证 150），健全性缺陷 **0 / 0**；起点同种子：接受 486（干净 328，未验证 158），缺陷 0 / 0。种子语料不同（终态多 53 个文件），变异流不可逐条比，两边缺陷都是 0 |
| `patch_census`（起点 vs 终态） | S 51 / F 21 / T 6 / R 262 / W 101 / K 36 / G 9，**全为 0 变化** |
| `impact_scan`（门禁与 `--allow-vnext` 两遍） | 可比 2398：相同 2394；**新增拒绝 3**；新增接受 0；其他诊断变化 1；两遍一致 |

**`impact_scan` 逐条：** 新增拒绝 3 与“其他变化”1 全是上两单留下的 `D124` 探针，都是非平凡 `fill`，全库其余文件（`library/`、`benchmarks/`、`seed_10`、语料、其他探针）0 变化：

- `2026-11-15_spec_pending_markers_census_probes/a4_fill_nontriv.jn`：`[2]Vec<i64> { fill: Vec.new() }`，`0 → E0352`；
- 同目录 `a4_fill_run.jn`：同一写法，`0 → E0352`；
- `2026-11-16_census_acceptance_probes/v01_fill_own_heap.jn`：`[2]S { fill: own s }`、`[3]heap i64 { fill: new heap … }`，`0 → 2 × E0352`；
- 其他变化：同目录 `a4_fill_struct.jn`（`fill: s` 不写 `own`），起点就是 `E0211`，终态多一条 `E0352`；
- 新增接受 0。

**撤回变异（导出副本 `git archive` 的 `6e151d67`，两刀）：**

| 变异 | 红格 |
| :-- | :-- |
| A. 去掉检查（`E0352` 不再报） | 语料 `E0352-N1`～`N13` **13 / 13 红**；`diagnostics` 位置 / 文案测试红；P 类仍绿 |
| B. 判定退回只看顶层类型（不下钻字段 / 载荷 / 分量 / 元素） | 语料 `N2`、`N5`、`N6`、`N7`、`N9`、`N10`、`N12` **7 红**（结构体、带钩子类型、枚举、元组、嵌套数组、套结构体、可空）；`diagnostics` 红；`predicates` 同源测试红 |
| C.（G4 过程中已现场发生）去掉字符串字面量例外 | 第一次 G4 导出（`93d822be`）实测 E29 规则矩阵 12 格新拒绝（见 §5 第 2 条）；同次 `regress` 34 / 38，另 3 项红（E1 / E4 / E5）是起点遗留的 `grammar-check` 漂移（§5 第 7 条） |


## 5. 偏离与需要验收线 / 用户确认的点

1. **视图元素放行（条文字面与现行语料的出入，写进了规范）：** `core/01` §2.1 原文是“要求 `TrivialCopy(T)`”，而 `core/02` §1 写明视图与四特征正交、“不属于 `TrivialCopy`”；若严格按字面，`[2][]u8 { fill: p }` 也该报。但 `E0207-N22`、`E0207-N23`、`E0207-P10`（`S2.1b-2` 复验 R1）把视图数组的 `fill` 当合法写法，实测视图按位复制得到同源新视图，没有析构义务；交接单对象也是“需要析构的元素”。所以 `E0352` 不拦视图（`trivialCopyBlame` 的 `allowViews`），`core/01` §2.1 与 `next/08` 的说明里写了“视图元素不在此限，来源由视图规则管”。第一版曾按字面拦视图，G4 的 `regress` 里 `E0207` 三条语料红，才发现。**请用户确认：** 视图元素放行是否符合意图。（`trivialCopyBlame` 自身仍支持 `allowViews=false`，`new stack` 的 `E0310` 判定本来就是“`TrivialCopy ∧ ¬IsView`”。）
2. **字符串字面量填充 `String` 元素放行：** 第二版按类型判，`[2]String { fill: "a" }` 也报；G4 的 E29 规则矩阵出 12 格新拒绝（`SC/body_for/*`、`SC/blk_for_*` 等，矩阵里就是这个写法），起点 0 异常。字面量是静态文本、不带计数（`literal <: String`），按位复制是独立的零成本值，实测 `pass`；而 `String.from_str("a")`（堆串）起点是 `LEAK`，仍报。所以只在**填充值是字符串字面量**时放过（`E0352-P7` 正例，`E0352-N4` 反例），规范与登记同批写明。**请用户确认：** 这个例外按值判（字面量）而不是按类型判，是否可接受；备选是 `String` 元素一律拒绝并改 E29 矩阵里的写法。
3. **`String` 元素的后果是 `LEAK`，不是 `DOUBLE_DROP`：** 交接单写的是“出口各析构一次”；共享值按位复制不增计数，起点实测报 `LEAK`（`strbuf String` 结束时仍存活）。判定不受影响（`shared` 照样拦），`E0352` 对 `shared` 原因的文案写成“按位复制不增加引用计数，计数与持有者个数失配”，没有写“重复释放”（`6e151d67` 改过一次措辞，第一版写了“减成负数”，与抽象机实测不符）。
4. **按类型判，不按值判：** `e06_enum_payload`（填充值 `E.B`）、`e11_nullable`（填充值 `null`）起点 `run` 是 `pass`（值上恰好没有需要析构的东西），终态仍报 `E0352`。规范写的是对元素类型 `T` 的要求，与交接单一致；没有按值放宽（唯一例外是第 2 条的字符串字面量）。
5. **`e02b`（具名值不写 `own`）：** 起点就是 `E0211`，终态是 `E0211` + `E0352` 两条，位置相同、问题不同（隐式复制 `s`；元素不平凡），没有互相抑制。
6. **泛型：条文已写清，没有停下来问。** `core/02` §1“泛型形参”写明定义处对没有约束的 `T` 按最保守假设（`UniqueMove ∧ NeedsDrop`）判定，内建标记约束 `<T: TrivialCopy>` 放行对应操作（`next/01` §4.1 K1）；所以定义处无约束的 `T` 报 `E0352`、写了 `<T: TrivialCopy>` 放行，调用点实例化为 `Vec` 由现行的 `E0515` 拦。“实例化后复检”未实现是 `D127`，不属本任务。
7. **起点 `grammar-check` 就是红的，是上一单（清点单）留下的：** `5cf84660` 改了 `next/00` §1.7.1 的状态标注，没有重新 `grammar-sync`，真值源 sha 漂移，`regress` 的 E1 / E4 / E5 三项红。已在 `82592be7` 单独补跑 `grammar-sync`（三份生成物各只改 sha 一行）。清点单当时只跑了 `diag-check`，没有跑 `grammar-check`，是我的遗漏。
8. **`deferred` 跳过路径没有语料：** 元素类型是无法解析的外部类型时，`E0352` 按 Q4 不透明不报（`skip`）。这条路径写了，但没有造出能触发的语料（需要多包夹具），在 `skip_gate`（E34）里没有新增能力缺口；验收线若要求，补一条外部类型夹具。

## 6. 提交

| 提交 | 内容 |
| :-- | :-- |
| `70e107ee` `docs(spec)` | `core/01` §2.1、`next/08` 登记 `E0352`、`registry.gen.ts`（`diag-sync`） |
| `4a14d73a` `feat(compiler)` | `trivialCopyBlame`、`decl_check` 判定与文案、`E0352` 语料 13 反 6 正、三类单元测试、探针 |
| `93d822be` `test(corpus)` | `D135` 4 条语料 |
| `82592be7` `docs(spec)` | 补跑 `grammar-sync`（上一单遗漏） |
| `9a6091e7` `feat(spec+compiler)` | 字符串字面量填充 `String` 元素放行、`E0352-P7`、规范与登记同批 |
| `6e151d67` `feat(compiler)` | `shared` 原因文案改成与抽象机一致（只改消息文字） |
| `docs(tasks)` | 本日志、交接单完成汇总、台账 `D124`、`D135` 改“已修，待验收线关闭” |

没有推送。

## 7. 没做

- 没有改 `fill` 的语义（没有逐元素克隆，没有 `Clone`）。
- 没有碰 `D123` 的其他构造写法、`D126`、`D129`、`S2.2-3` 的 `jrt` / `rcheck`；后端没有改。
- `next/07` §2 第 59 行没有补句（`new stack` 已由 `E0310` 报，见 §1）。
- `D135` ③ 的 `parent` 字段属 `vNext` 门禁内，没有补。
