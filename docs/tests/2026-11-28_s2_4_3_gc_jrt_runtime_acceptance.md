# S2.4-3 `jrt` 托管堆运行时独立验收报告

- **任务**：`T-20261128-s2-4-3-gc-jrt-runtime`（批次 `B-20261128-s2-4-3-gc-jrt-runtime`）
- **验收线**：`claude-acceptance`，2026-11-28
- **验收对象**：`74ffd23d`（合并 `origin/develop` `0df61da3` 后的提交；实施提交 `4a5ecb02`；验收 worktree 起点 `7ff8d329` 只多一笔种子登记）
- **基线对照**：merge-base 只读副本 `/tmp/jenny_orch_export_bZKWDv`（`0df61da3`）
- **结论**：**退回返工**（一处漏测：FC-10 的回归测试锁不住改动；另附一条合并带入的语料注释整理。实现本身未发现健全性缺陷）

## 1. 门禁实测（主控在 `74ffd23d` 导出副本上跑，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 42/42 通过（`E16` 2750 条：run 2728/2728、gap 18、known 4；`E16x` 2750 条 × 6 遍差异 0；`E18` 106 passed；`E20` 113 passed；`E23` 健全性缺陷 0 / 0；`E24` 健全性缺陷 0 / 0；`E14` run 45/45） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=54 / F=22 / T=7 / R=282 / W=113 / K=39 / G=9`，与实施日志 §8.4 自报一致（`gen.ts` `K -1`，`jrt.ts` `K +1`） |
| `impact_scan` | 可比文件 6503 个，预测清单外变化 0 处 |
| 新种子 `fuzz` | 种子 `103122001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达变多 0 |
| `formal_check` | 未跑（合并后的改动没碰 `formal/` 的触发路径）；合并解冲突时验收线在 worktree 实跑 `formal_check` 全部通过（含 `gc_rc_guard_traces.json` 与导出脚本逐字节一致） |

**核对实施方自报数字**：`regress` 42/42、`E18` 106、`E20` 113、`E14` 45/45、`patch_census` 七列与主控实测一致；`impact_scan` 实施方报 6400 个可比文件，是合并前的数，合并后主控实测 6503（多出来的是基准新增文件），预测外变化都是 0。实施方的 fuzz 种子 `103122000` 已登记进批次 `fuzz_seeds.json`。

## 2. 合并解冲突清单

验收前由验收线把 `origin/develop` `0df61da3` 合进任务分支（Merge commit `74ffd23d`，只这一笔），冲突两处：

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `compiler/src/verify/gc/index.ts` | 本单退役 `T15`，删了 `gc_runtime_guard.ts` 及它的导出；基准的 `S2.4-2` 在同一位置后面加了 `gc_policy.ts` / `gc_cycle_graph.ts` 的导出 | 两边都保留：留基准新增的两组导出，按本单删掉 `gc_runtime_guard` 导出（该文件本单已删，全仓 `grep` 没有其他引用，只剩 `jrt_tests.ts` 里“禁止导入它”的守卫） |
| `docs/design/specs/tests/regression_catalog.md` `E16` 行 | 两边都改了这一行的表头计数：本单 2702 条（只改了 22 条 `exec:` 标注，条数没变），基准 `S2.4-2` 加了 48 条变成 2750 | 合并后实跑 `spec_corpus --strict`，用实测值改写表头：2750 条，run 2728/2728、gap 18、known 4，覆盖 128/128 码；两边的历史记述都留着 |

合并后在 worktree 实跑通过：compiler `tsc`、`grammar` / `diag` / `attr` / `builtin` 四个 `check`、`formal_check`、`sema`、`jrt_tests`（106）、`exec_tests`（113）、`diagnostics`（23）、`gc_policy_tests`、`spec_corpus --strict`。

## 3. 撤回变异

实施方在 `/tmp` 副本自报的 7 刀（M1 撤回 retain、M2 撤回溢出检查、M3 弱项失效挪到钩子后、M4 撤回 gen 递增、M5 改递归析构、M6 覆写前失效弱项、M7 `for` 退回 `iterView`）对应的断言验收线已逐条核对存在。验收线另选 5 刀实施方没做的，每刀只改一处，在 `/tmp` 副本跑 `jrt_tests` + `exec_tests`：

| 编号 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| X1 | `jrt.ts` `ownArg`：去掉 `st === "shared"`，SharedValue 具名位置不再复制（撤回 FC-10） | ❌ **存活**：`jrt_tests` 106 passed、`exec_tests` 113 passed；另跑 `spec_corpus --strict` 2728/2728、`k0_axiom_examples` 45/45、`ownership_tests` 15、`ref_exec`（E23 各项与未变异时完全一样）、`fuzz --n 300 --seed 7`（与未变异时一样），全部仍绿 |
| X2 | `gc_rt.ts` `gcRefEq` 去掉对两个操作数的 `gcCheckAlive`（核对补充 #8） | ✅ 变红：`jrt_tests` “应报 UAF，实际无违例” |
| X3 | `jrt.ts` `copy` 的 `rec` 分支：中途溢出时不回滚已 retain 的字段 | ✅ 变红：`jrt_tests` “复合结构体中途溢出必须回滚已递增的 a.rc” |
| X4 | `run.ts` `runOneInner`：异常出口不调 `closeGcDomain` | 存活，**不算漏测**：下一个 test 的 `beginGcDomain` 也会先关掉没关的旧域，跨 test 访问照样报 UAF；这是两层防线里的一层，语言层观测不到区别 |
| X5 | `gc_rt.ts` `gcWeakEq`：两个失效弱引用不再互判相等（C15） | ✅ 变红：轨迹回放 “T11#4 (WeakEq) 返回值不符”，`exec_tests` 同时变红 |

**X1 是漏测（SOP §4 第 3 条）。** FC-10 是实施方登记的“连带根本修复”，核对补充 #10 要求补一条能锁住它的 `String` 回归。现有两条都区分不了改没改：

- `jrt_tests` #106 直接调 `rt.ownArg(rt.place(s))`，然后 `dropValue` 返回值、退出作用域、断言零泄漏。撤回 FC-10 后 `ownArg` 返回的是 `Loc`，`dropValue(Loc)` 什么都不做，原绑定照样释放一次，断言全过。
- `exec_tests` #113 写的是 `consume_str(own s.clone())`，实参是临时值，根本不走 `ownArg` 的具名位置分支。

检查器对“省略 `own` 的具名 NeedsDrop 实参”报 `E0211`，所以这个分支只能经 `--unchecked`（或差分里执行被拒程序）到达。但效果是看得见的：验收线写了判别程序 [`x1_fc10_unchecked.jn`](./2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/x1_fc10_unchecked.jn)（被调方给自己的 `own s: String` 重新赋值，调用方随后读 `t.len()`），`--unchecked` 实测：本单 pass；merge-base 基线与 X1 变异体都在第 8 行 assert 失败（调用方的 `t` 被改写了）。

## 4. 五维留出探针

目录 [`2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/`](./2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/README.md)，`bash run.sh <compiler 目录>` 复跑。全部经真实 CLI `jenny run` 执行，`run` 内置前置 `check`，零诊断才执行（`x1` 一格按设计用 `--unchecked`）。每格以 `assert` 锁精确值或存活状态：弱引用 `is_alive()` 能直接看出计数对不对，多计一次会被 `T17` 域结束判 fail，少计一次会报 UAF / DOUBLE_DROP。验收线另做了自检：故意写错一条 `assert` 能变红；把析构钩子里的断言反过来也能变红，证明钩子确实执行了。

| 编号 | 维度 | 内容 | 结果 |
| :-- | :-- | :-- | :-- |
| H01（14 格） | 1 本作用域 | 别名复制 / `drop`、省略 `own` 的 clone 与 `own` 移交、字段覆写与自覆写 `h.child = h.child`、`Vec` 元素、枚举载荷 match 绑定、`*g = rhs` 保身份且弱引用 `upgrade` 拿回同一对象、C15（失效互等、同对象两次 `weak()` 相等）、`gc dyn` 下转型绑定是 retain 出的独立引用、`gc fn [copy g]`、§8.4（循环体经别名清空容器后当前元素仍活、每轮重读 `len` 遍历到新 push 的元素、`String` 按 char 含多字节、穿过非 gc 字段与下标 `arr[0].inner.vals` 的嵌套投影）、`gc?` 置 null 释放、2000 节点深链 | 14/14 符合 |
| H06（7 格） | 1 对抗 | 析构钩子里 `self.me.upgrade()` 为 null（归零先失效弱项）；`for` 的 `continue` / `break` / `return` 出口释放轮内 retain；`?` 传播路径释放局部 gc；`heap` 盒 / `[2]gc Node` / 元组里的 gc 复制与析构；`(*g).clone()` 走内层用户方法、`g.clone()` 走内建闭集；栈闭包捕获 gc；`*p = *q` 带 gc 子边 | 7/7 符合 |
| H02 | 2 成员导入与别名 | `import case.m.{Bag, Show, mk}`、`type GN = gc m.Node`、跨模块 `Vec<gc>` 容器与 `gc dyn Show` | 符合 |
| H03 | 3 模块限定 | `gc m.Node`、`m.weak_of`、`m.adder` 返回 `gc fn`、`gc dyn m.Show`、`is m.Btn(b)` | 符合 |
| H04 | 4 同名异源 | 本模块也声明 `Node` / `Btn`；局部变量名取 `weak` / `clone` / `hash`；用户方法 `get` 经 gc 自动脱壳 | 符合 |
| H04b（2 格） | 4 同名异源 | 本模块有同名 `Btn` 时，`d is m.Btn(x)` 对实际是 `m.Btn` 的 `gc dyn` / `heap dyn` 不命中 | **基线既有缺陷 → 新登 D319**（见 §6） |
| H05 | 5 配对 | `.jni` 里的 `invariant` 含 `Vec<gc Node>`，带 `gc(weak)` 字段，6 条 `jenny_test` 精确值（建树求和、C15、原位覆写、`gc dyn`、`gc fn`、§8.4 增长） | 6/6 符合 |
| H07（4 格） | 过渡窗口 | `T16`：借用目标本身是 gc 对象（`h1.child.read_after(kill)`，回调里经别名覆写 `child`），报 `violation [UAF]`；`T17`：三节点环、自环判 fail（提示含“残余”和 `S2.7`），断环后 pass | 4/4 符合 |
| x1 | 变异判别 | 见 §3 | 符合（本单 pass） |

合计 32 格，不符 0；另 2 格是 D319 已知项。

补充：实施方的 `T16` 锁死探针 1a 用的是 `heap? Child` 子对象，检出靠的是 heap 盒存活检查。验收线 H07-1 换成 `gc Child` 子对象，确认 gc 对象归零后经投影借用读取也报 UAF。

## 5. 修法性质（独立判定）

| 项 | 实施方自报 | 验收线判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `gc_rt.ts` 托管堆本体（统一 `rc`、`REFCOUNT_OVERFLOW` 原子回滚、按需弱侧表与 `gen` 退役、迭代析构队列、钩子故障四步、UAF / DOUBLE_DROP） | 根本 | **根本** | 状态集中在 `JnGcHeapDomain`，没有平行表；计数由 `copy` / `dropValue` 按值种类统一驱动（`gc` 归 `shared`、`gc(weak)` 归 `trivial`），不按语法点手写；`gc_rt.ts` 只导入 `./jrt.ts`，已纳入 `E18` 导入守卫 |
| `jrt.ts` 接线（`copy` / `dropValue` / `eq` / `valHash` / `valCmp` / `call` / `derefPlace` 等） | 根本 | **根本** | 每处都是给既有值种类分派补 `gc` / `gc_weak` 分支，复合值溢出回滚在 `copy` 一处 |
| `gen.ts`（`new gc`、`gc fn`、`gc dyn`、§8.4 `isGcPathExpr`） | 根本，`UniqueMove` 不挂 KB 标 `TEMP(T16)` | **根本 + 临时措施 `T16`** | 强 gc 判定复用 `verify/gc/gc_typing.ts` 的 `isStrongGc`（核对补充 #5）；§8.4 脱糖统一走 `forStmt` 一个入口，按迭代源路径类型判定，不按语法形状特判 |
| `run.ts` 每 test 独立域、残余强环判 fail | 根本，残余判 fail 标 `TEMP(T17)` | **根本 + 临时措施 `T17`** | 与用户 2026-11-28 定的窗口 2 一致 |
| FC-10 `ownArg` 对 SharedValue 具名位置复制 | 连带根本（SOP §4.3） | 修法是**根本**（与 `String` 同一套按类型生成的机制），但**没有锁住**（§3 X1） | 见 §3 |
| `Vec.push` / `reserve` / `insert` 按复制单元数计步 | 连带根本 | **根本** | 计步与实际复制量一致；`A16-N1` 改跑 `run` 后不再 O(N²) 卡死 |
| 退役 `T15` | — | 已退役 | `gen.ts` 里 `TEMP(T15)` 全删，`gc_runtime_guard.ts` 已删；台账 `T15` 改“用例”列有交接单 §8.1 授权 |

新增的 `// TEMP(T16)`（`gc_rt.ts` `gcPlaceLoc`、`gen.ts` `forStmt`）和 `// TEMP(T17)`（`gc_rt.ts` `endGcDomain`、`run.ts`）都已登记在 R15 台账“临时措施”表，退役切片分别写了 `S2.5` / `S2.7`，锁死用例也写了。

## 6. 运行期夹具前置校验、台账

- **夹具前置校验（SOP §5 第 5 条）**：`exec_tests.ts` 新增的 gc 端到端用例都经 `compileChecked`（内置 `checkerVerdict`，要求 accepted 且没有 `unsupported`）；`jrt_tests.ts` 新增组是 TS 侧直接调原语的单测，不构造 Jenny 程序，不适用。合格。
- **台账只追加**：`T15` 状态列末尾追加了“已退役”；新增 `T16` / `T17` 两行，号码由 `ledger_seq.ts` 领取。合格。
- **本报告新登**：**D319**（`ledger_seq.ts alloc D 1` 领号）——本模块有同名类型时，模块限定下转型模式 `d is m.Btn(b)` 对实际是 `m.Btn` 的值不命中，`jrt` 不报错、直接走 else 分支。merge-base 基线上栈 `dyn` 与 `heap dyn` 同样复现（基线的 gc 运行时还没落地，`gc dyn` 没法对照）；删掉本地同名 `Btn` 后三族都能正确命中；反过来（实际值是本地 `Btn`、模式写 `m.Btn`）正确地不命中，没有类型混淆。属基线既有、与本单根因独立的 🟡 Minor，不计入本单 `soundness_defects`。
- 结论是退回返工，所以本单点名的台账条目（`T15` 退役、`T16` / `T17` 登记）**暂不追加“已验收”**，复核通过后再补。

## 7. 必改清单（退回返工）

1. **【漏测，必改】锁住 FC-10**：补一条撤回 FC-10 就会变红的断言。两种写法任选：
   - 改 `jrt_tests` #106：断言 `rt.ownArg(rt.place(s))` 返回的不是 `Loc`，且 `String` 底层计数加了一；
   - 或在 `exec_tests` 加 `--unchecked` 端到端用例（可直接用验收探针 `x1_fc10_unchecked.jn` 的写法）：被调方给自己的 `own s: String` 重新赋值后，调用方的 `t` 不变。这个用例按设计绕过检查器，要在豁免表里写明理由（SOP §5 第 5 条）。

   在 `/tmp` 副本做一次撤回 FC-10 的变异，确认新断言变红，写进任务日志 §8.3。
2. **【合并带入，顺手整理】** 合进来的基准 `S2.4-2` 有 5 条正例的 `exec: skip` 理由写着“运行期断言随 S2.4-3”：`W0308-P2`、`W0308-P3`、`W0308-P4`、`W0308-P5`、`E0520-P2`。本单落地后这些理由已过期。验收线在 `/tmp` 副本去掉 skip 实测：`W0308-P2` / `P4` 与 `E0520-P2` 可以直接真跑通过；`W0308-P3` 正例本身构造了强环（闭包捕获），按窗口 2 会被判残余 fail，应把理由改成指向 `T17` / `S2.7`；`W0308-P5` 没有可执行入口，应写明原因（或补入口）。只改注释与入口，不改静态检验目标；同步回测清单 `E16` 行。

## 需留意事项（告知）

- **新登台账 D319**（🟡 Minor，基线既有、范围外）：本模块有同名类型时，模块限定向下转型模式 `d is m.Btn(b)` 不命中；栈 / `heap` / `gc` 三族都受影响。
- **FC-10 只能经 `--unchecked` 到达**：检查器对省略 `own` 的具名 NeedsDrop 实参报 `E0211`，这个修复在通过检查的程序里不会触发，影响面只在 `--unchecked` 与差分里执行被拒程序；它修掉的基线行为是“被调方重赋 `own` 形参会改写调用方变量”。
- **合并带入 5 条过期 `exec: skip`**（理由写“随 S2.4-3”，来自 `S2.4-2`），已列进必改清单第 2 条。
- **X4 冗余防线**：异常出口关域与下一个 test 开域时关旧域是两层，撤回任意一层在语言层都观测不到，不算漏测。
- **`impact_scan` 口径**：实施方报 6400 个可比文件是合并前的数，合并后主控实测 6503，预测外变化都是 0。
- **`fuzz` 仍没有 gc 算子**（交接单“不做什么”），差分模糊对托管堆运行时的覆盖只来自语料与 35 号公理里的 gc 程序。

## 流程摩擦

无（合并解冲突步已报过的“`*-check` 命令位置无口径”不在本步重复上报）。
