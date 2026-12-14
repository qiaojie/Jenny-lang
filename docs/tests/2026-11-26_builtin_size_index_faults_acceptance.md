# T-20261126-builtin-size-index-faults 独立验收报告

- **验收方：** `claude-acceptance`（手动单，2026-11-26）
- **验收对象：** 分支 `T-20261126-builtin-size-index-faults` @ `d6808c9b`（实现提交 `a033bd53` + 日志补全 `d6808c9b`），基线 `develop` @ `59a0b130`
- **交接单：** [`T-20261126-builtin-size-index-faults.md`](../handoff/T-20261126-builtin-size-index-faults.md)；任务日志：[`T-20261126-builtin-size-index-faults.md`](../log/tasks/T-20261126-builtin-size-index-faults.md)
- **留出探针：** [`2026-11-26_builtin_size_index_faults_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/README.md)
- **结论：** **退回返工**（1 项实现与设计卡不符，另有 2 项测试 / 文档小缺口；行为本身全部符合裁定，无健全性缺陷）

## 1. 门禁实测（导出副本 `git archive d6808c9b`）

| 项 | 命令 | 实测 |
| :-- | :-- | :-- |
| 全量回归 | `node tools/regress.ts --full` | **41 / 41 通过** + E16x 交叉校验 2213 条 × 5 遍差异 0（总 136.3 秒）；E18 94 passed、E20 96 passed、E23 / E24 健全性缺陷 0/0、E41 分歧 0 |
| 回测清单 | `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| 提交前查漏 | `node tools/preflight.ts --task T-20261126-builtin-size-index-faults --base develop`（实施 worktree） | 全部通过 |
| 补丁普查 | `patch_census.py <待验>/compiler <基线>/compiler` | `S=51 F=21 T=6 R=300(-1) W=108(+1) K=38 G=9`，与任务日志一致；语义检查器各文件 0 增减 |
| 影响面 | `impact_scan.ts <基线> <待验>` | 5184 文件；新增拒绝 1（`docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h08_faultcode_and_spin.jn`，`FaultCode.ArenaSliceBadLength` 退役报 `E0339` ×3，与 impact-predict 一致）；新增接受 0；其他变化 0 |
| 新种子 fuzz | `fuzz.ts --n 3000 --seed 20280027 --show 0` | 变异体 2214；健全性缺陷 **0（内存）/ 0（类型）**；R5b 0；种子已登记 `docs/tests/fuzz_seeds.json` |

## 2. 五维留出探针（实施前未公开）

详见探针目录 README。正例用 `chk(实际, 期望)` 断言取值，反例断言故障名；同一批探针也在基线副本上对照跑。

| 编号 | 维度 | 结果（待验） | 基线对照 |
| :-: | :-- | :-- | :-- |
| H01 | 1 本地：上限恰好 / +1、`reserve` 按 `len + additional`、`truncate` 无操作边界、`insert(len)` / `remove(len)`、二级切片、`slice(len,0)` / `slice(len+1,0)`、`SlotBuf.take` 越界、用户契约 | 21/21 符合 | 12 格不符（缺检查、`slice` 返回 `ok/err` 后 `res.len` 未定义、旧故障名） |
| H02 | 2 别名 / 泛型：`type IV = Vec<i64>` 静态方法、泛型体内 `with_capacity` / `[]T.slice`、`[]i64` 别名、闭包体 | 9/9 符合 | 8 格不符 |
| H03 | 3 接收者路径：字段、`mut` 形参、`heap Vec`、`Vec<Vec<_>>` 元素、方法链 | 9/9 符合 | 4 格不符 |
| H04 | 4 同名异源：用户类型 `Pool` 的 9 个同名方法传负数 | 符合（不误拦，取值 -37） | 符合 |
| H05 | 5 `.jni`/`.jn` 配对 + 成员导入 + 模块限定 + 导入别名 | 6/6 符合 | 5 格不符 |
| H06 | Arena：`new(上限)` 合法 / `new(上限+1)`、别名 `BA.new(-8)`、`alloc_slice_fill(上限+1)`、空切片 / 只读 / 可写 `at` 越界 | 9/9 符合 | `new(上限+1)` 钳位不报、负 cap `OUT_OF_MEMORY`、旧故障名 |

**行为结论：**
- 交接单清点表 10 行，加上实施方补的 `arena []T.at` 两行，运行期故障名与边界全部符合 `G-37` 裁定 ②③。
- 用户自写 `requires` 仍报 `CONTRACT_VIOLATION`（裁定 ④）。
- 清点完整性已另行核对：`library/builtin/*.jni` 里全部带 `isize` 形参的方法共 28 个（含匿名下标 / 切片算符，以及带错误通道或可空返回的接口），都在任务日志 0.1 表内。

## 3. 撤回变异（导出副本复制到 `/tmp`，测完删除）

实施方自报的 3 刀（撤 `checkBuiltinSize` / `checkBuiltinIndex` / `slice` 退回 `err`）不重复；验收另做 7 刀：

| 刀 | 撤回内容 | 结果 |
| :-: | :-- | :-- |
| M1 | 删 `callStatic` 里的统一入口调用（`jrt.ts` 约 3920 行） | ✅ `exec_tests` 变红（期望 `BAD_LENGTH`） |
| M2 | 删 `checkBuiltinSize` 的 `baseLen + n > 上限` 子句（`reserve` 按已有长度累计的上限） | ❌ **`exec_tests` 96/96 仍绿**——`neg_vec_reserve_huge` 用的 5000000 单独就超上限，累计子句没有锁住。验收探针 H01 `n_reserve_over` / `p_reserve_exact` 能抓到 |
| M3 | 删 `arenaPtrAt` 里的入口调用 | ✅ 变红（期望 `INDEX_OUT_OF_BOUNDS`） |
| M4 | 删 `insertVec` 故障前释放 `own item` | 仍绿。程序在故障处终止，`run` 不再报 LEAK，CLI 与 `exec_tests` 都观察不到，按程序级等价变异处理，不要求补锁 |
| M5 | `slice` 起点改成 `start < len`（`slice(len, 0)` 也报） | ✅ 变红（`pos_slice_method` 的 `s.slice(3, 0)`） |
| M6 | `slots.jni` 把 `requires cap >= 0` 改成 `cap > 0` 后跑 `builtin-sync` | ✅ 失败关闭：抛“含未识别的内建 requires 形态”，不生成 |
| M7 | 给实例方法 `Vec.get_opt` 加 `requires 0 <= i && i < self.len()` 后跑 `builtin-sync`，再运行 `v.get_opt(5)` | ❌ **表里生成了 `"Vec.get_opt"` 条目，但运行期不检查、静默通过**（见 §4 B1） |

## 4. 退回原因

### B1：实例方法的“单一入口”只做到了规则单一，没做到分派统一；任务日志的描述与代码不符

- **任务日志第 0 步 0.3 节写的设计：** “`Runtime.builtin` 在内建实例方法分派前统一调用 `checkBuiltinPreconditions(hostKey, name, args, selfLen, ...)`”，“新增内建接口在 `.jni` 写出 `requires` 并跑 `builtin-sync` 后，`jrt` 无需再手写检查”。交接单第 0 步第 3 项也要求“新增内建接口时不需要再手写检查”。
- **实际代码：**
  - 只有静态方法经 `callStatic` 统一调用（`jrt.ts` 约 3920 行）。
  - `Runtime.builtin()`（约 4298 行）**没有**入口调用。实例方法是在 7 个方法体里各手写一行带硬编码键的调用：`reserveVec` / `truncateVec` / `insertVec` / `removeVec`（键如 `"Vec", "reserve"`）、`Slice.slice` 分支、`arenaAllocSliceFill`、`arenaPtrAt`。
  - `arenaNew` 在 `callStatic` 之外又重复调了一次。
- **后果：**
  - 规则只在一处定义（由 `.jni` 生成的 `BUILTIN_PRECONDITIONS` 加 `checkBuiltinPreconditions`），这一点成立。
  - 但以后给实例方法加 `requires`，表里会多一条，运行期却不执行，也没有任何测试变红（M7 实测）。这是“失败开放”，正是交接单第 0 步第 3 项要防的情况。
  - 现有 11 个键已逐一核对，都已接上，当前行为没有缺陷。
- **修法性质：** 实施方自报“根本”。验收判定为**规则定义处是根本解决，实例方法分派仍按方法手写**。按 SOP §5 第 2 条退回，不静默改判。

### B2：`reserve` 的累计上限没有测试锁（M2）

### B3：文档小项

- 任务日志 0.3 节和“做了什么”第 2 项要按返工后的真实结构改写。
- 实施自检用的 fuzz 种子 `2026112601` 没登记进 `docs/tests/fuzz_seeds.json`（手动单应登记），而且它不在 `next_seed` 序列里。
- 故障文案 “`new stack` 长度 长度 4194305” 里“长度”重复了。

## 5. 修法性质独立结论

| 项 | 实施自报 | 验收判定 | 唯一定义处 |
| :-- | :-- | :-- | :-- |
| 1. 规范与真值源同批切换（`next/08` 登记 `BAD_LENGTH`、两个旧故障名退役；core/00、04、05，surface/02 §3、surface/03，next/04、07，`.jni`，生成物） | 根本 | **根本** | next/08 §4、`library/builtin/*.jni` |
| 2. `jrt` / `arena_rt` 单一入口（`D278`，退役 `T14`） | 根本 | **部分：规则定义是根本；实例方法分派按方法手写（B1）** | `builtin_sync.ts` `builtinPreconditionEntries` → `BUILTIN_PRECONDITIONS`；`jrt.ts` `checkBuiltinPreconditions` |
| 3. `[]T.slice` 与签名对齐（`D279`） | 根本 | **根本** | 同上 |
| 4. `SlotBuf.take` 越界返回 `null`（连带修复） | 根本 | **根本**（surface/03 §3 第 64 行明文“空槽或越界返回 `null`”；满足 SOP §4.3 四项门槛） | surface/03 §3 |

`TEMP(T14)` 已删（`git grep` 0 命中），没有新增 `TEMP`。

## 6. 返工清单（rework_assessment：`local_fix`，非同根因，可自动返工）

1. **R1（B1）：** 实例方法的前置条件改为在分派处统一执行。
   - 在 `Runtime.builtin()` 入口按接收者形态（`BumpArena` / arena 只读或可写切片 / `SlotBuf` / `Vec` / 视图切片）求出宿主键和 `selfLen`，只调用一次 `checkBuiltinPreconditions`。
   - 删掉 7 处按方法手写的调用，以及 `arenaNew` 的重复调用。
   - `insert` 故障前释放 `own` 实参这一步，改由入口在前置条件故障时统一释放本次调用的 `own` 实参，不按方法特判。
   - 不经 `builtin()` 的直调路径（如 `Runtime.arenaAt`）如果还保留，要在日志里写明原因，并让它走同一个“宿主键 + 长度”求值函数。
   - 补守卫测试：枚举 `BUILTIN_PRECONDITIONS` 的每个键，各驱动一个违例调用并断言故障名。新增键却没接上运行期时，这个测试必须变红（用 M7 的做法自验一次）。
   - 如果判断入口统一需要改内建分派主流程的结构，按交接单“需要停下来问”报 `NEED_HUMAN`。
2. **R2（B2）：** 补 `reserve` 累计上限的正反例：`len` 为 2 时 `reserve(上限-2)` 合法，`reserve(上限-1)` 报 `BAD_LENGTH`。可以直接搬验收探针 H01 的 `p_reserve_exact` / `n_reserve_over`。
3. **R3（B3）：** 改写任务日志 0.3 节与“做了什么”第 2 项；登记 fuzz 种子 `2026112601`；修正 `new stack` 故障文案里重复的“长度”。

## 需留意事项（告知）

- **新登记 `D282`（范围外，基线既有）：** `new heap Vec.new()`（next/01 正文示例写法）让 `check` 抛 `TyCoverageError`。基线 `59a0b130` 同样抛出，与 G-37 根因独立，不计入本单，已登记台账待排期。复现件 `d282_heap_vec_new.jn`。
- **建议（不阻塞）：** `builtin_sync.ts` 区分 `size_nonneg_unbounded` / `size_add_cap` 靠的是方法名（`truncate`、`reserve`）。
  - `reserve` 已经能由 `ensures self.cap() >= self.len() + additional` 识别，按名字的那一支可以去掉。
  - `truncate` 属于“非分配尺寸”，目前蓝图里没有能区分它的契约。以后再加同类接口时，建议在 `.jni` 里用属性或契约显式写明，不再按方法名分类。
- **合并顺序：** 本单与 `P-26` 都改 next/08（运行期故障表与诊断表），后合入的一方要手工解冲突，并重跑 `diag-sync`。
- 历史探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h08_faultcode_and_spin.jn` 因 `FaultCode.ArenaSliceBadLength` 退役而报 `E0339`，属预期内变化，历史证据不改。
- 台账 `D278`、`D279`、`T14`、`G-37` 本轮不追加“已验收”，返工复核通过后再追加。

## 流程摩擦

- 实施方在任务日志第 0 步写了“`Runtime.builtin` 统一调用”的设计，代码没按这个做，自检也没发现。手动单没有第 0 步独立核对，设计卡与实现的偏差要到验收才暴露。建议手动单的完成标准里加一条：“第 0 步设计卡写的入口 / 唯一定义处，在完成汇总里给出对应的代码行号”。
- 交接单完成标准第 2 条只列了 3 刀撤回变异，没有覆盖“新增接口免手写检查”这条设计原则，实施方的变异因此没测到 B1。以后交接单写“单一入口 / 免手写”这类要求时，建议同时写明对应的守卫测试（M7 这类）。
