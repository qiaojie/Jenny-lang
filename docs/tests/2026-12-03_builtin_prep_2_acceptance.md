# T-20261202-builtin-prep-2 独立验收报告（`Builtin-Prep-2`）

- **验收线：** `claude-acceptance`（2026-12-03）
- **任务：** [`T-20261202-builtin-prep-2`](../handoff/T-20261202-builtin-prep-2.md)：字符串 UTF-8 只读字节视图 `as_bytes`（`!ro`）与 `from_utf8*`、`BI1` 方案 C 第一层 9 项高频方法、`char` 编解码，根治 `D170`（含 `gen.ts` `forStmt` 与 `ArenaStr.len`）；关闭 `BG2`、`D170`
- **验收对象：** `af4376aa`（= 合并提交 `cdf898d4` + 主控登记 fuzz 种子），相对 merge-base `f9d426f6` 改动 46 个文件；实施提交 `6f936d36`、`89edd3e4`、`0a85868c`
- **基线对照副本：** `/tmp/jenny_orch_export_AbKUwX`（merge-base `f9d426f6`，只读）
- **结论：** **已验收**（`PASS_WITH_NOTES`：本单修复合格；验收中领号登记 1 条基线既有、与本单根因无关的词法缺陷 `D366`）

---

## 1. 门禁实测（主控在合并后提交上实测，按事实块直接采用）

| 项 | 实测 | 判定 |
| :--- | :--- | :---: |
| `regress --full --with-cli` | 45 / 45 通过（`E16` 2954 条，run 2932/2932，gap 18，known 4；`E18` 139；`E20` 175；`E23` 健全性缺陷 0/0、审计缺陷 0；`E24` 健全性缺陷 0/0；`E26` 56 类 / 3 错误 / 50 常量 / 544 方法；`E42` predicate 120/120、matrix 198/198；`E16x` 2954 条 × 6 遍，差异 0） | ✅ |
| `regress --catalog` | 一致 | ✅ |
| `patch_census` | 合计 `S 69 / F 27 / T 9 / R 276 / W 125 / K 41 / G 10`，与实施日志报的 `develop` 侧合计相同，7 列差量 0 | ✅ |
| `impact_scan` | 可比文件 7599 个；预测外变化 0 处（预测来源：任务日志 `impact-predict`，含用户决策 Q1 选 A 补入的 3 处 `otherChange`） | ✅ |
| 新种子 `fuzz` | 种子 `598707004`：退出码 0；健全性缺陷 0（内存）/ 0（类型）；GC 审计缺陷 0；R5b 0 | ✅ |
| `formal_check`（X1–X6） | 未跑（改动没有触及 `formal/` 触发路径） | — |
| 四项一致性检查 | `grammar-check` / `diag-check`（144 码）/ `attr-check`（11 属性）/ `builtin-check`（56 类 / 3 错误 / 50 常量 / 544 方法）零漂移 | ✅ |

**实施方数字核对（铁律 7）：** 实施方在合并前的 `6f936d36` 上报 `E16` 2949 / 2927、`E20` 165、`E18` 139。合并后主控实测 `E16` 2954 / 2932，正好等于基准 develop 侧的 2939 / 2917 加本单 15 条；`E20` 175 等于基准 173 加本单 2 条（#161、#162）；`E18` 139 一致。`patch_census` 7 列差量为 0，与实施日志一致。实施方的 fuzz 种子 `598707003`（3000 次，2032 个变异体）已登记在批次 `fuzz_seeds.json`；主控另用新种子 `598707004` 复测，0 缺陷。没有发现把未跑项写成实测的情况。

## 2. 合并解冲突清单

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/design/specs/tests/regression_catalog.md` | 本单和基准 develop（`S2.8-2/3/4` 收口）都在 `E15`、`E16`、`E20`、`E23`、`E24` 行的状态栏开头追加了当天实测，落在同一行，git 无法自动合并 | `E15`：本单没改这一行，直接取基准版本。`E16`、`E20`、`E23`、`E24`：以基准行为底（基准一侧的历史记录一字不动），把本单条目作为最新一段放在最前，并标注“合入 develop `f9d426f6` 前分支实测”，不自行加总合并后的数字。合并后的实测以本报告 §1 为准（`E16` 2954 / 2932、`E20` 175、`E23` 接受且干净 619、`E24` 接受 117）。合并后四项一致性检查、`tsc`、`spec_audit` 及其测试、`s2_8_bypass_tests`、`exec_tests` 均通过。合并提交为 `cdf898d4` |

## 3. 五维留出探针

探针目录：[`2026-12-03_builtin_prep_2_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/)，一键复跑：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/run_probes.sh <仓库根>`。
- 静态格 `H*`：跑真实 CLI `jenny check`，把实际诊断码集合与 `// expect:` 精确比对。
- 运行格 `R01`：跑 `jenny run --fn`，正例要求 `pass`，故障格要求输出里出现指定故障码。

待验提交实测：**41 / 41 符合**（静态 30 格，运行 11 格），退出码 0。基线列是在 merge-base 副本上的实测结果。

| 格 | 维度 | 构造 | 期望 | 待验实测 | 基线实测 |
| :--- | :---: | :--- | :--- | :--- | :--- |
| H01 | 1 | `'A'.encode_utf8(mut b)`，其中 `b = s.as_bytes()`（借新增的 `mut []u8` 内建写回 `String` 字节） | `E0106` | `E0106` | `E0339` |
| H02 | 1 | 内联 `'A'.encode_utf8(mut s.as_bytes())` | `E0106` | `E0106` | `E0339` |
| H03 | 1 | `"hi".as_bytes()` 绑定后写元素（`literal`，`Static` 来源） | `E0106` | `E0106` | `E0106,E0339` |
| H04 | 1 | 函数值 `val g: fn(str) -> []u8 = wrap`，经 `g(..)` 得到的切片写元素（`FlowContract`） | `E0106` | `E0106` | `E0106,E0339` |
| H05 | 1 | 前向引用：调用方写在包装函数之前 | `E0106` | `E0106` | `E0106,E0339` |
| H06 | 1 | 闭包捕获 `b` 后在闭包体内写元素 | `E0106` | `E0106` | `E0106,E0339` |
| H07 | 4 | 类型别名 `type Txt = String` 作接收者 | `E0106` | `E0106` | `E0106,E0339` |
| H08 | 1 | `if` 壳合流：`s.as_bytes()` 与可写 `v.as_slice()` 二选一 | `E0106` | `E0106` | `E0106,E0339` |
| H09 | 1 | 结构体字段持有 `as_bytes()` 后经字段写入 | `E0106` | `E0106` | `E0106,E0339` |
| H10 | 4 | 别名接收者：`b` 存活期间 `t.push_str` | `E0202` | `E0202` | `E0339` |
| H11 | 1 | `trim()` 视图存活期间 `s.clear()` | `E0202` | `E0202` | `E0339` |
| H12 | 1 | 临时 `String.from_str("hi").as_bytes()` 作返回值 | `E0207` | `E0207` | `E0339` |
| H13 | 1 | `literal` 的 `as_bytes` / `trim` 与形参 `str` 的 `as_bytes` 合法返回 | `-` | `-` | `E0339` |
| H14 | 4 | 同名异源：用户方法 `Raw.as_bytes(mut self)`、`Raw.trim`，以及用户自由函数 `as_bytes(mut v)` 返回可写切片 | `-` | `-` | `-` |
| H15 | 1 | 字节先拷进 `Vec`，再用 `encode_utf8` 写入 `Vec` 切片 | `-` | `-` | `E0339` |
| H16 | 2 | 成员导入 `import case.a.{bytes_of}`，跨模块包装函数（`str` 只读形参） | `E0106` | `E0106` | `E0106` |
| H17 | 3 | 模块限定 `a.bytes_of(..)` | `E0106` | `E0106` | `E0106` |
| H18 | 3 | 模块限定包装函数，结果只读使用 | `-` | `-` | `-` |
| H19 | 5 | 配对 `.jni` 声明 + `.jn` 实现的 `Doc.raw(mut self) -> []u8 { self.s.as_bytes() }` | `E0106` | `E0106` | `E0106,E0339` |
| H20 | 1 | 经 `mut` 出参回写 `out = s.as_bytes()`（`destsRo`） | `E0106` | `E0106` | `E0339` |
| H21 | 1 | 泛型恒等函数 `id(s.as_bytes())` 透传 | `E0106` | `E0106` | `E0106,E0339` |
| H22 | 1 | `own` 裸视图形参 `sink(own b)` 在被调体内写入 | `E0106,W0203` | `E0106,W0203` | `E0106,E0339,W0203` |
| H23 | 1 | `[]? u8` 可空切片 `is some(x)` 解出后重绑写入 | `E0106` | `E0106` | `E0106,E0339` |
| H24 | 1 | 跨函数返回 `[]? u8`，`match some(x)` 解出后写入 | `E0106` | `E0106` | `E0106,E0339` |
| H25 | 1 | `Vec<[]u8>` 容器中转（MVP 先报 `E0203`） | `E0106,E0203` | `E0106,E0203` | `E0106,E0203,E0339` |
| H26 | 1 | `s.as_str().trim().as_bytes()[0..1]` 链式子切片 | `E0106` | `E0106` | `E0106,E0339` |
| H27 | 4 | 局部遮蔽：局部 `val as_bytes` / `val trim` 与方法同名 | `E0106` | `E0106` | `E0106,E0339` |
| H28 | 4 | 与 H27 成对的改名无冲突版（结论须与 H27 相同） | `E0106` | `E0106` | `E0106,E0339` |
| H29 | 3 | 模块限定 `a.box_bytes(mut bx)`，被调方返回 `b.s.as_bytes()`（`mut` 结构体形参，跨模块 `retRo`） | `E0106` | `E0106`（文案为“只读视图路径（来源 bx）”） | `E0106`（文案为“没有可证的可写来源”，属保守拒绝） |
| H30 | 2 | 成员导入 `bytes_of_mut(mut s)`（`mut String` 形参） | `E0106` | `E0106` | `E0106` |
| R01·four_carriers | 1 | `"a🦀b"` 在 `literal` / `str` / `String` / `arena str` 四种载体上：`.len() == 6`，`[1..5] == "🦀"`，`for` 计 3 个码点，`iterate()` 含 `continue` / `break`，`find` 字节偏移可直接作切片起点，空模式和空串的 `find` | pass | pass | `E0339` |
| R01·from_utf8_edges | 1 | RFC 3629 边界：接受 `C2 80`、`E0 A0 80`、`ED 9F BF`、`EE 80 80`、`EF BF BF`、`F0 90 80 80`、`F4 8F BF BF`、空串；拒绝 `C1 BF`、`E0 9F BF`、`F0 8F BF BF`、`F5..`、`FF`、`FE`、截断 `E4 BD`、`C2 41`、`F8..`、孤立续字节 | pass | pass | `E0339` |
| R01·lossy_counts | 1 | 最大非法子段替换：`61 F1 80 80` 得 4B、`ED A0 80` 得 3 个 U+FFFD（9B）、`E0 80` 得 6B、`F0 9F A6 41` 得 4B，合法输入原样保留 | pass | pass | `E0339` |
| R01·methods_edges | 1 | `trim` 空串 / 全空白 / 非 ASCII，`starts_with` / `ends_with` / `contains` 空模式，`find` 重叠匹配，`is_char_boundary`（-100、len、len+1），`byte_at`，`as_bytes` 子切片经 `from_utf8` 往返 | pass | pass | `E0339` |
| R01·char_edges | 1 | `from_u32(0x10FFFF / 0xFFFFFFFF / 0x7F)`，`len_utf8` 在 0x7FF、0x800、0xFFFF、0x10000 的分界，非 ASCII 字母和数字，U+3000，`encode_utf8` 只写前 2 字节不越写 | pass | pass | `E0339` |
| R01·fault_* ×6 | 1 | `literal[1..3]`、`String[2..5]`、`arena str[0..2]` 落在码点中间；`byte_at(-1)`；`encode_utf8` 目标缓冲不足；`String[0..3]` 越界 | `INDEX_OUT_OF_BOUNDS` | 6 / 6 命中 | `E0339` |

**说明：**
1. 基线大多报 `E0339`，是因为基线还没有这些方法。H16–H18 和 H30 在基线已经报 `E0106`（或零诊断）：经 `str` 只读形参或跨模块函数返回的视图，基线本来就不可写，所以这几格只说明“改后没有放松”，分辨不出 `retRo` 是否生效。真正能分辨跨函数 `retRo` 的是 H19、H29（文案已变为 `!ro` 路径）以及撤回变异 V1。
2. 交接单“验收线核查要点”点名的四项均已覆盖：4 字节 Emoji 在四种载体上的 `len`、区间切片、`for`、`find` 闭环（R01·four_carriers）；`as_bytes()` 的 `!ro` 加 `Place(self)` 双重保护（H01–H12、H19–H30）；RFC 3629 畸形序列边界（R01·from_utf8_edges / lossy_counts）。
3. 交接单原始 D170 探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/p3_utf8_d170.jn`：待验提交 `run` 1 / 1 pass，基线 `fail`（第 3 行 assert）。

## 4. 撤回变异（在 `/tmp/bp2_mut` 导出副本上做，每刀只改一处，测完复原并删除副本）

| 刀 | 撤回内容 | 跑什么 | 结果 |
| :--- | :--- | :--- | :--- |
| V1 | `ownership_checker.ts` `callApply` 中 `applyTok` 的 `const ro = forceRo \|\| inf.ro` 改为 `inf.ro`（不再消费 `FlowImpl.retRo` / `destsRo`） | `spec_corpus --only=E0106,E0202,E0207` + 探针 | **变红**：`E0106-N79 ❌ 失败（缺 E0106）`、`E0106-N81 ❌ 失败（缺 E0106）`（run 355/357）；探针 `H19_paired_jni_method expect=E0106 actual=- MISMATCH` |
| V2 | `checkOriginWritable` 中“解析落点为 `String` / `str` / `literal` 恒不可写”的纵深兜底条件前加 `false &&` | 同上 | **全绿**（run 357/357，探针 41/41）。这一层是 `!ro` 主防线之外的兜底：主防线生效时，源码层面造不出只有它能拦的写法。实施方的 M1（撤掉 `as_bytes` 的 `forceRo`）实测 `E0106-N75` 仍被这层兜底拦住，说明它确实在起作用。判为不阻塞，列入告知 |
| V3 | `jrt.ts` `decodeUtf8Lossy` 的 `off += badLen` 改为 `off += 1`（最大非法子段退化为逐字节替换） | `exec_tests.ts` + 探针 | **变红**：`AssertionError [ERR_ASSERTION]: fail: assert 失败 @builtin_prep2_methods.jn:52:3`；探针 `✗ lossy_counts：fail  assert 失败 @…/R01_runtime_utf8.jn:130:3` |
| V4 | `arena_rt.ts` `arenaSubSlice` 注释掉 `host.checkStrBoundary(sliceBytes, …)` | `exec_tests.ts` + 探针 | **变红**：`exec_tests.ts:9974` `fault_arena_mid_slice` 期望 `'INDEX_OUT_OF_BOUNDS'`，实得 `undefined`；探针 `fault_arena_hi_mid … rc=0 MISMATCH（✓ pass）` |

实施方自报的 M1–M4（撤 `as_bytes` `!ro`、撤 `forStmt` UTF-8 游标、放宽代理项拒绝、`ArenaStr.len` 回退 `.length`）与上面的 V1、V3、V4 不重复，合起来覆盖了检查器 `!ro` 的本地和跨函数两层、`jrt` 严格与宽松解码、`arena_rt` 长度与边界、`gen.ts` 游标。

## 5. 修法性质独立判定（逐条审阅 `git diff f9d426f6..af4376aa`）

| 项 | 规则唯一定义处 | 判定 | 依据 |
| :--- | :--- | :---: | :--- |
| `ret_view = "static"` 只对 `builtin_fn` 放开（FC-1） | `rd_parser.ts` `validateBuiltinAttrSchema`；`builtin_index.ts` 与 `builtin_sync.ts` 遇非法值抛错 | 根本 | 按 `kind` 分支放开，`method_meta` 仍只允许 `selfIn` / `selfPlace`；原来静默映射为 `null` 的两处改为抛错，做到失败关闭；`builtins` T32 锁定 |
| `as_bytes` 恒打 `!ro`（FC-2） | `ownership_checker.ts` `callApply` 中 `hit.builtin` 分支 | 根本 | 按已解析的内建命中判定（宿主取 `sig.params[0].ty`，为 `String` / `str` / `literal`），不只比方法名；H14 和 `E0106-P24` 的同名用户方法零诊断 |
| `FlowImpl.retRo` / `destsRo` 跨函数透传（FC-4） | `recordFlowImplEdge`（唯一写入处）+ `callApply` `applyTok`（唯一消费处） | 根本 | 挂在同一条 `FlowImpl` 记录上，不是另建的按名字索引的平行表；`ret` / `dests` 仍保持根形，兼容 `T54` 与 `.jnsum` v1；跨模块经 `externalImpls` 生效（H29 文案为证）；顺手堵住了 S4 包装函数洗白（`E0106-N81`，基线 0 诊断） |
| 字符串根类型兜底拒写 | `checkOriginWritable` | 纵深兜底（根本防线的补充） | 不是按语法形状特判，按解析出的源类型判断；没有独立的锁定用例（见 V2） |
| `D170` 四载体 UTF-8 字节真值（FC-8） | `jrt.ts` `StrBuf.bytes`（构造时编码一次）+ `textBytes` / `checkUtf8SliceBoundary`；`arena_rt.ts` `ArenaStrBuf.bytes` | 根本 | 长度、切片、`slice` / `sub_string`、`builtinLenForPrecond`、`ArenaStr` 统一走同一份字节缓冲，非码点边界一律报 `INDEX_OUT_OF_BOUNDS` / `StrError.InvalidUtf8Boundary` |
| `forStmt` 三路径 UTF-8 游标（FC-9） | `gen.ts` 三处 `for` 发射 + `jrt.ts` `strNextChar` | 根本 | 三条路径（`@safe arena`、`gc`、普通）都在循环体前推进游标，`continue` 安全；旧的字符串整数下标改为 `TypeConfusion` 失败关闭，不再并存码点与字节两套坐标 |
| `StrError` 由真值派生（FC-6） | `jrt.ts` 构造函数，从 `BUILTIN_ERRORS_ALL` 取变体 | 根本（变体）；文案为手抄 | 变体名从真值派生，删除了基线手写的 `OutOfRange` / `InvalidSyntax` / `Overflow` 等不在真值源里的变体；4 条 `declared_message` 文案仍是 `jrt` 本地手抄表（与 `ArenaError` 现状做法一致），`jrt_tests` #139 用字符串比对锁定，见告知 |
| `from_utf8` / `from_utf8_lossy`（FC-7） | `jrt.ts` `decodeUtf8ScalarAt` / `decodeUtf8Strict` / `decodeUtf8Lossy` | 根本 | 都是纯函数，没有模块级可变状态（`E37` 一致）；最大非法子段规则经 V3 和 R01 锁定 |
| `char` 前置条件进统一管线（FC-5） | `core/builtin_precond_hosts.ts` + `builtin_sync.ts` `slice_len_ge_self_utf8` | 根本 | 只认 `char` 宿主，其他宿主命中仍失败关闭；`G-37` / `D283` 全键守卫已同步 |
| 连带修复：`gen.ts` `unquote` | `gen.ts` `unquote` | 根本 | 转义集与 `lexer.ts` `ESCAPE_MAP` 加 `\u{…}` 逐项对齐（`\\ \" \' \n \t \r \0`），词法器拒绝的转义不会进到这里 |
| 连带修复：删除 `parse_int` / `parse_float` 死分支 | `jrt.ts` | 根本 | 按第 0 步核对补充 #4 执行 |

**台账只追加核对：** `compiler.md` `D170`、`builtin_gaps.md` `BG2`、`builtin_inherent_impl.md` `BI1` 的既有状态轨迹都没有被删改，实施方只追加了“已修，待验收线关闭”或第一层落地记录；总览表只改了短状态（`D170` 的“排期”列由“C99 后端前（挂账）”改为 `Builtin-Prep-2`，属于允许直接更新的短标签）。本单没有新增 `TEMP(`。

**运行期夹具前置校验：** `exec_tests` #161、#162 都用 `compileChecked`（先跑 `jenny check`，要求零诊断）；`jrt_tests` #139 是运行时单元级直调，不经过检查器，属于测运行期防御的用法。

## 6. 台账与提案收尾

- `BG2`（`builtin_gaps.md`）：总览改为“已验收”，状态轨迹追加“→ **已验收（根本，报告 2026-12-03_builtin_prep_2_acceptance.md）**”。
- `D170`（`compiler.md`）：总览改为“已验收”，状态轨迹追加同上。
- `BI1`（`builtin_inherent_impl.md`）：只追加“第一层 9 项已验收”，整条仍开放（交接单只要求推进第一层）。
- **新登记 `D366`**（`compiler.md`，🟡 Minor，开放）：非 BMP 裸字符字面量 `'🦀'` 被 `lexer.ts` `scanChar` 按 UTF-16 码元计数，误报 `E0105`。基线 `f9d426f6` 与待验提交都能复现，与本单根因无关，不计入 `soundness_defects`。实施日志在告知项第 3 条已经提到这个问题，但没有登记台账；本次领号 `D366` 补登。
- 提案 `P-37` / `P-36`：交接单写明全案状态翻转留给第 3 单，本单不改提案状态行。

## 需留意事项（告知）

1. **新登记 `D366`**：非 BMP 裸字符字面量 `'🦀'` 被词法误拒（`E0105`），基线既有，与本单无关；目前绕行写法是 `'\u{1F980}'`。
2. **纵深兜底没有独立锁定（V2 全绿）**：`checkOriginWritable` 里“字符串根类型恒不可写”这一层，主防线 `!ro` 生效时无法单独构造用例；它的作用由实施方的 M1（撤 `forceRo` 后 `E0106-N75` 仍红）间接证明。以后如果有人删掉这一层，现有测试发现不了。
3. **`StrError` 文案仍是手抄**：变体名已从 `BUILTIN_ERRORS_ALL` 派生，但 4 条 `declared_message` 文案在 `jrt.ts` 里是手抄的（生成物不带文案，`ArenaError` 也是这样做的）。`string.jni` 改文案时需要同步改 `jrt.ts` 和 `jrt_tests` #139，否则会漂移。
4. **回归目录里本单的数字是合并前的**：`regression_catalog.md` 中 `E16`、`E20`、`E23`、`E24` 的本单条目标注为“合入 develop `f9d426f6` 前分支实测”（2949 / 165 / 618 / 103）。合并后实测为 2954 / 175 / 619 / 117（§1）。验收线可写范围不含规范目录，留给后续收口或波次出口时刷新。
5. **测试写法偏弱的一处**：`exec_tests` #162 里 `if vt_opt is some(vt) { assert(...) }` 这种写法，如果 `from_u32(0x0B)` 意外返回 `null`，测试会静默通过。本报告 R01·char_edges 用 `hit` 标记补了一格同类断言，不阻塞。
6. **`jrt` 迭代性能**：`strNextChar` 每步都要解码一次。`String` 在构造时已经缓存了字节，所以不是平方级；`E38` 耗时守卫在阈值内。

## 流程摩擦

无。

## 结论

- **结论：已验收**（`PASS_WITH_NOTES`）
- 本单引入或范围内的健全性缺陷：0；预测外影响：0；台账已收尾（`BG2`、`D170` 已验收，`BI1` 第一层已验收，新登记 `D366`）。
