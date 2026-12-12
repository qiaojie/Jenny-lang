# 独立验收报告：T-20261211-p39-1-inline-buf-d394-d395（P39-1 `InlineBuf<T, const N>` + `D394` + `D395`）

- **验收方**：`claude-acceptance`（2026-12-12）
- **验收对象**：`orch/T-20261211-p39-1-inline-buf-d394-d395` @ `b9019894`（相对 merge-base `eaad6d92`，改动 98 个文件；验收 worktree 起点 `681f41e3` 只多主控登记 fuzz 种子的一笔文档提交）
- **基线副本**：`/tmp/jenny_orch_export_5h88JW`（merge-base，只读）
- **结论**：**退回返工**（发现 1 处本单引入的 jrt ↔ C99 语义分歧 + 规范新增条文与内建真值源矛盾；3 处关键修复无测试锁住；无内存 / 类型健全性缺陷）

---

## 1. 门禁事实（主控在导出副本上实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 通过 50 / 50（复用 PREFLIGHT `180ada66` 实测，`E16x` 本次实跑：3332 条 × 2 遍 + CLI 壳 16 条差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `S=100 F=42 T=5 R=214 W=163 K=33(+1) G=13` |
| `impact_scan` | 可比文件 9398 个，预测外变化 0 处 |
| 新种子 fuzz | 种子 `805380001`：健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0；种子 `805380002`（`--gc-fault`）：同上全 0 |
| `formal_check` | 复用 `180ada66`：`--mode lean` X1–X5 ✅ |
| 关键分项 | `E16` run 3310/3310；`E18` 149 passed；`E20` 201 passed；`E23`/`E24` 健全性缺陷 0；`E26` 59 类 / 688 方法一致；`E42` `predicate 149/149, matrix 258/258 (compiler_lags=11, formal_lags=0)`；`E49` 18/18；`E50` `runtimeDiffPassed=77, failed=0` + GCC 档通过 |

**实施方数字核对**：任务日志 §12.5 所报 `regress 50/50`、`patch_census`、`impact_scan 0`、`E42`、`E49`、`E50` 与事实块一致；`K: 33(+1)` 对应 `jrt.ts` 的实例字段 `contractReadDepth`（实为实例状态，非模块级可变状态，`E37` 通过），口径可接受。实施方自报种子 `805380000`（`--gc-fault`）数字未复测，主控另以新种子 `805380001/2` 实跑全 0。

## 2. 撤回变异（`/tmp` 临时副本，测完删除）

| 刀 | 撤回内容 | 跑什么 | 结果 |
| :--- | :--- | :--- | :--- |
| MA | `jrt.ts:2052` 宿主载体分支的契约只读豁免 | `spec_corpus --only=E0106-P33`、探针 `d01` | ✅ 变红（`free_ms` / `d01` 报 `EXCLUSIVE_VIOLATION`） |
| **MA2** | `jrt.ts:2020` 标签分支（`accessTag !== null`）的契约只读豁免 | `jrt_tests.ts`（149 passed）、`E0106-P33`、`d01` | ❌ **全绿，漏测**；仅验收探针 `d03_tag_path.jn` 变红（基线同样报错，见 F3） |
| MB | `gen.ts:1289/1294` `raiseExit` 出口 invariant 的 `enterContractRead`/`exitContractRead` | `jrt_tests.ts` | ✅ 变红（#149 `d394_ensures_and_raise_inv` 报 `EXCLUSIVE_VIOLATION`） |
| **MC** | `borrow_cfg/build.ts:67` `constExprKey` 的 `evalConstInt` 归约 | `spec_corpus --only=E0202,E0106,E0339,E0317`（672/672）、探针 `k06`/`k10`～`k13` | ❌ **全绿，漏测**（`E0202-N159` 在基线上同样报 `E0202`，见 F4） |
| MD | `impl_pat.ts:80` `constKeyOf` 的 `evalConstInt` 归约 | `spec_corpus --only=E0202,E0106,E0339,E0317,E0344,E0515` | ✅ 变红 6 条（`E0106-N106/N107`、`E0202-N159`、`E0339-P67/P68` 多 `E0339`；`E0317-N33` 缺 `E0317`） |
| ME | `emit_gc.ts:234-235` C99 `InlineBuf` trace / detach 只扫 `[0, len)` → 扫满容量 | 探针 `h03`/`h07` C99 `--gc-audit=stress` 与 ASan/UBSan、`c99_diff --filter P39` | ⚪ 全绿（C99 在 `new`/`pop`/`remove`/`truncate`/`clear` 均把腾空槽清零，满扫等价于扫 NULL，观察上无差别；记告知，不判漏测） |
| **MF** | `emit_builtin.ts` C99 `insert` 先判满再判下标（反转“先界后满”） | `c99_diff --filter P39`（1/1）、`c99_abi_lower_tests`（18/18） | ❌ **全绿，漏测**；仅探针 `h02:insert_oob_when_full` 在 C99 上从 `INDEX_OUT_OF_BOUNDS` 变成 `BAD_LENGTH`（见 F2） |

实施方自报 `M1`～`M5` 中 `M3`（`borrow_cfg`）只观察到内部 `matchCorePattern` HIT→MISS，未有任何提交态测试变红，与本表 MC 一致。

## 3. 五维留出探针（目录 [`2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/`](./2026-12-12_p39_1_inline_buf_d394_d395_acceptance_probes/README.md)）

| 编号 | 维度 | 内容 | 实测 |
| :--- | :--- | :--- | :--- |
| H01 | ① / ⑤ | `InlineBuf<heap i64, 5>` push / insert / remove / swap / pop / for / enumerate / truncate / clear | jrt pass；C99 64 / 32 位、ASan/UBSan/LSan 均返回 `11001225` |
| H02 | ① / ⑤ | `try_push` 满容交回 heap 原物、`try_insert` 合法下标满容 `Full`、`InlineBuf<i64?, 0>` `try_push(null)`；6 个故障入口 | 主函数双后端 `1050921`；`insert(3)` 于满容 → 双后端 `INDEX_OUT_OF_BOUNDS`；`insert(2)` 于满容 → `BAD_LENGTH`；`b[1]` / `b[0..2]` 过活长度 → `INDEX_OUT_OF_BOUNDS`；`get`/`get_opt` 过活长度 → 77 / `null`；`N == 0` `push` → `BAD_LENGTH` |
| H03 | ① / ⑤ GC | `gc GN` 托管体字段内 `InlineBuf<gc GN, 3>` 成环 + remove / pop；嵌套 `InlineBuf<InlineBuf<heap i64,2>,2>`；`Vec<InlineBuf<…>>`；`own` 形参 / 返回 | jrt `--gc-audit=stress` pass；C99 stress / ASan / 32 位均 `10350` |
| H04 | ① / ⑤ | 元素形态：ZST、`String`、`Vec<heap i64>`、`i64?`、`u8`、struct 字段宿主；`Clone` 深拷贝隔离、`Default` | jrt pass；C99 64 / 32 位 / ASan `49723496`；`--rt-audit=alloc` 存活分配 0 |
| **H05** | ① / ⑤ | `truncate(3)` 于 `len == 1` | **jrt 返回 10（无操作）；C99 `BAD_LENGTH`——分歧（F1）**；同构 `Vec` 双后端均无操作返回 10 |
| H06 | ① / ⑤ | `pop` 空、`insert` 到 `len`、`try_insert` `Placed` 下标、`swap(i,i)`、`get(-1)`、`b[1..=2]`、`as_mut_slice` 写回、`truncate(len)` / `truncate(0)` | 双后端（含 32 位）`360257911` |
| H07 | ① / ⑤ GC | jrt_tests 四宿主程序改写 + `churn` 分配逼安全点 | jrt stress pass；C99 stress 64 / 32 位、ASan 均 `150` |
| H08 | Skill 核对 | Skill 推荐的 `b1.as_slice() == b2.as_slice()` | 双后端可用 |
| N01–N17 | ① 反例 | 视图元素 / 泛型缺 `NonView` → `E0515`；负具名常量 / 运行期 `n` → `E0344`；`own` 后用 → `E0201`；隐式拷贝 → `E0211`；`==` → `E0339`（同构 `Vec` 同码）；`as_mut_slice` 活跃期读宿主 → `E0106`（同构 `Vec` 同码）；返回局部切片 → `E0207`；元素非 `Clone` 调 `clone` → `E0515`；`into_iterate` → `E0339`；只读形参 `push` → `E0106`；`b.len` 字段 → `E0339`；无标注 → `E0311`；含 `InlineBuf` 字段的结构体进 Arena → `E0327`；`drop b` 后用 → `E0201`；包装器 `self.b.as_slice()` 返回（`T = i64`）零诊断且双后端 = 1 | 全部符合 |
| D01 | D394 ①⑤ | `struct invariant` 出口读宿主、`ensures` 调辅助函数 `count(self)`（其自身也带 `ensures`）、`InlineBuf` 字段 `as_mut_slice` 包装、自由函数 | 待验 jrt pass、C99 `51`；同构 `Vec` 版基线 jrt 在 invariant 处报 `EXCLUSIVE_VIOLATION` |
| D02 | D394 负例 | 契约返回后调用方在独占视图存活期读宿主（`--unchecked`） | 仍报 `EXCLUSIVE_VIOLATION`（豁免未泄漏） |
| D03 | D394 标签分支 | `first_half(s: mut []i64) -> mut []i64 ensures result.len() <= s.len()` 经 `split_at_mut` 返回子视图 | 待验 jrt pass、C99 `5`；基线 jrt 报“父独占标签…重叠读访问”；MA2 变异体变红 |
| K01 | D395 ① | `impl CB<T,4>` / `impl CB<T,5>` 同名 `tag`，经 `K4`、`K5`、`(K4 + 1)`、`Lim.FIVE`、`(10 - 6)` 分派 | 双后端（含 C99 32 位）`906`；基线 5 处 `E0339` |
| K02 / K03 | D395 × P39-1 | 用户 trait `impl Tag for InlineBuf<T, 4>` 经 `InlineBuf<i64, K>` / `(2 * 2)` 调用；`K == 5` 反例 | 正例双后端 `81`；反例 `E0339` |
| K04 / K04b | ④ 成对 | `impl<T, const K> CB<T, K>`（遮蔽模块 `const K`）与 `impl<T> CB<T, 4>` 同名方法 | 遮蔽版 `E0316 + E0317`，改名版 `E0317`，除 `E0316` 外一致 |
| K05 / K05b | ④ 成对 | 常量形参 `K` 遮蔽模块 `const K = 4`，`CB<i64, 7>.cap()` | 遮蔽版仅 `E0316`；改名版零诊断、双后端 `474` |
| K06 | D395 borrow | `CB<i64, Lim.SZ>`、`CB<i64, (1 + 3)>` 视图冻结期 `touch` | 2 × `E0202` |
| K07 | D395 反例 | `fn f<const M>(b: CB<i64, M>)` 调 `CB<T,4>` 专属方法 | `E0339` |
| K08 | `--target-bits` | `CB<i64, (sizeof<isize>().as<isize>())>` 对 `impl CB<T, 8>` | 64 位零诊断、双后端 `8`；`--target-bits=32` 报 `E0339`（C99 32 位入口同样被 check 拒） |
| K09 | ②③⑤ | `import case.m.{K}`、`type C4 = CB<i64, K>`、`type C4q = cb.CB<i64, m.K>`、`CB<i64, (m.K * 1)>`，impl 在配对 `cb.jni` / `cb.jn` | 零诊断，双后端 `132` |
| K10 | ②③⑤ 反例 | 别名 `C4` 视图冻结期 `touch`；`m.J`（5）调 `CB<T,4>` 方法 | `E0202` + `E0339` |
| K11–K13 | D395 borrow_cfg | 局部逃逸、移动后用、`pick(self, other)` 参数来源逃逸 | 待验与 MC 变异体诊断完全相同（F4） |
| K14 | D395 双求值器 | impl 侧 `(1 << 2)`、`K2 = (8 / 2)`、`sizeof`、`S.Q`、`((4).as<isize>())`；调用侧字面量 / `KN = -(-4)` / `(2 * 2)` | 零诊断，双后端 `31` |

五维小结：① 本地、② 成员导入与别名、③ 模块限定、④ 同名遮蔽成对、⑤ 配对 `.jni`/`.jn` 与双后端全部覆盖；除 F1 外检查器结论与预期一致。

## 4. 发现

### F1（本单引入，必修）：`InlineBuf.truncate(new_len > len)` jrt 与 C99 语义分歧，`R05 §7.5` 新条文与内建真值源矛盾

- **实测**：探针 `h05_truncate_gt_len.jn`（`len == 1` 时 `truncate(3)`）jrt 无操作返回 10，C99 触发 `BAD_LENGTH`。
- **代码**：jrt `compiler/runtime/jrt.ts` `truncateInlineBuf`（`newLen >= len` 直接返回）；C99 `compiler/src/backend/c99/emit_builtin.ts` `_truncate`（`new_len < 0 || new_len > b->len` 即 `__jn_panic_bad_length`）。
- **口径**：内建真值源 `library/builtin/slots.jni` 只写 `requires len >= 0`，方法表写“若 `len < self.len()` 逆序析构；`len < 0` 报 `BAD_LENGTH`”；第 0 步核对补充明定 `truncate` 照 `Vec` 加 `requires`；`Vec.truncate` 现行 `R05 §7.1` 写“`len >= len()` 为无操作”；jrt_tests `p39_truncate_gt_len_noop` 也按无操作锁定。但本单新写的 `R05 §7.5` 写成“`0 <= new_len <= len`，越界报 `BAD_LENGTH`”，`jenny-coding` Skill `builtins_and_stdlib.md` 照抄同一句，C99 按这句实现。
- **定性**：本单范围内的局部实现 + 文档错误（C99 多报故障，失败关闭，**不是内存 / 类型健全性缺陷**）。已批设计（真值源 + 第 0 步 Vec 对齐）明确，按设计修正 C99 与两处文字即可，不需新裁定。
- **漏网原因**：`E50` 专项 `G5:P39-1-InlineBuf-D394-D395` 只覆盖正常路径，没有任何 `InlineBuf` 故障 / 边界路径进双后端对拍。

### F2（漏测）：C99 侧“先界后满”与故障路径无双后端锁

- 交接单 §4 第 2 条要求满槽 `push` / `try_push` / `insert` / `try_insert` 界检查优先“补齐双后端回归用例”。jrt 侧由 `jrt_tests` #148 锁住；C99 侧反转 `insert` 检查顺序（MF）后 `c99_diff` 与 `c99_abi_lower_tests` 全绿。

### F3（漏测）：`D394` jrt 标签分支豁免（`jrt.ts:2020`）无锁

- 撤回该行（MA2）后 `jrt_tests` 149 全过、`E0106-P33` 照过。这一分支对应“契约经形参 `mut` 视图观察、返回其派生子视图”的形态：探针 `d03_tag_path.jn` 在基线 jrt 上报“父独占标签 #2 在活跃独占子标签存活期发生重叠读访问”，待验侧通过，MA2 变异体复现失败。修复本身正确，缺回归锁。

### F4（漏测）：`D395` `borrow_cfg` 规范键归一化无可观察锁，`E0202-N159` 声称的证明不成立

- 撤回 `borrow_cfg/build.ts` 的 `evalConstInt` 归约（MC）后，`E0202`/`E0106`/`E0339`/`E0317` 全部语料与探针 `k06`、`k10`～`k13` 诊断不变；`E0202-N159` 在 merge-base 基线上同样报 `E0202`（另多 `E0339`）。即该语料不能证明交接单 §2 任务 C 反例 1 要求的“`borrow_cfg` 没有静默 `sig = null` 跳过”。改法方向（与 `impl_pat` 共用 `evalConstInt`）正确，但需要白盒锁：直接断言 `selectMethodSig` / `calleeSig` 对 `CB<i64, K>`、`CB<i64, (2 + 2)>`、`CB<i64, Lim.SZ>`、`CB<i64, m.K>` 命中 `impl<T> CB<T, 4>` 的签名，撤回归一化必须变红；`E0202-N159` 的 `spec:` 注释同步改成实际能证明的内容。

### F5（文字）：`R05 §2.2` `D394` 条文写“不触发 `RUNTIME_BORROW_VIOLATION`”

- jrt 实际豁免的是参考执行预言机故障 `EXCLUSIVE_VIOLATION`（`next/08 §4` 登记，仅 jrt 发射）；`RUNTIME_BORROW_VIOLATION` 是普通对象通道守卫计数故障，与本豁免无关。条文应改名对齐。

## 5. 修法性质独立判定

| 修复 | 判定 | 依据 |
| :--- | :--- | :--- |
| `P39-1` `InlineBuf` 全栈 | **根本**（F1 除外） | 内建真值源 `slots.jni` → `builtin-sync` 生成；谓词经 `predicates.ts` 白盒转发并同步 `E42` Lean；布局 `type_id.ts` `evalInlineBufLayoutDetail` 单点供 `lower/layout.ts` 与 `_Static_assert` 共用；各处 `"Vec" \|\| "SlotBuf"` 名单并入 `InlineBuf` 属既有白盒容器同构扩展，非新平行表 |
| `D394` | **根本** | 规范 `R05 §2.2` 写明规则；jrt 独立计数器 `contractReadDepth` 只在 `!alive` 与只读降级写检查之后豁免读冲突；`gen.ts` 出口与 `raiseExit` 两处 `try/finally` 成对；未并入 `isExclCheckSuppressed()` |
| `D395` | **根本** | `impl_pat` / `decl_index` / `call_sig` / `solver` / `post_inst` / `gc_cycle_graph` / `borrow_cfg` / `gen` 统一经 `typeQueryContext.evalConstInt` 归约，形参遮蔽优先；`buildIndex` 内中立 `const_eval` 与 `ctfe.initCtfe` 两个求值器先后注入，探针 `k14` 多种写法两侧一致，未发现分歧 |
| 顺带 `decl_rules.ts:typeConstExpr` 补 `CastExpr`（`D439` 两条探针转为接受） | **根本**（同触点小改） | 见告知第 1 条 |

`patch_census`：`K +1`（实例字段），其余 6 列 `+0`；无新增 `TEMP(`。

## 6. 返工清单

1. **F1**：`compiler/src/backend/c99/emit_builtin.ts` `InlineBuf` `_truncate` 改为与 `slots.jni` / jrt / `Vec` 一致——`new_len < 0` 报 `BAD_LENGTH`，`new_len >= len` 无操作；同步改 `R05 §7.5` 的 `truncate` 一句与 `.agents/skills/jenny-coding/references/builtins_and_stdlib.md` 同句；补双后端回归（`truncate(new_len > len)` 进 `E50` 对拍或等价 C99 运行锁）。
2. **F2**：给 C99 补 `InlineBuf` 故障路径双后端锁：满容 `insert(len+1)` / `try_insert(len+1)` → `INDEX_OUT_OF_BOUNDS`（先界后满）、满容 `push` → `BAD_LENGTH`、`truncate(-1)` → `BAD_LENGTH`、下标 / 区间越过活长度 → `INDEX_OUT_OF_BOUNDS`；撤回 C99 `insert` 检查顺序必须变红。
3. **F3**：补 `D394` 标签分支回归（可直接采用探针 `d03_tag_path.jn` 形态进语料或 `jrt_tests`），撤回 `jrt.ts` 标签分支的契约只读豁免必须变红。
4. **F4**：补 `borrow_cfg` 方法签名选择白盒锁（见 F4），撤回 `borrow_cfg/build.ts` 归一化必须变红；修正 `E0202-N159` 的 `spec:` 注释。
5. **F5**：`R05 §2.2` `D394` 条文的故障名改为 `EXCLUSIVE_VIOLATION`（jrt 参考执行预言机故障）。
6. 返工方在交接单文末追加 `## 完成情况汇总（返工）`，任务日志补返工节并实测报数。

## 需留意事项（告知）

1. **`D439` 被顺带修好但台账仍开放**：`decl_rules.ts:typeConstExpr` 补 `CastExpr` 后，`D439` 两条探针由内部错误变为接受（实施方已列入 `impact-predict`）；`D439` 不在本单点名范围，台账状态未动，待后续单或波次出口核对后关单。
2. **C99 `InlineBuf` 的 `[0, len)` 前缀扫描在观察上不可区分**：C99 腾空槽一律清零，trace / detach 满扫容量与前缀扫描结果相同（ME 全绿）；规则 5 的“绝不接触未初始化尾部”目前靠清零不变量保证，不是靠测试锁住。
3. **D394 豁免范围**：契约求值期间，豁免覆盖所有活跃独占标签的只读冲突（含契约内调用的辅助函数体），与第 0 步核对放行口径一致；只影响 `--unchecked` 送入的非法程序在契约内的运行期检出面。
4. **`E0202-N159` 与基线无差别**：该语料在基线上同样报 `E0202`，在补上 F4 白盒锁之前不能当 `borrow_cfg` 对齐的证据。
5. 本轮未发现基线既有的新缺陷，未新增台账。

## 流程摩擦

无。
