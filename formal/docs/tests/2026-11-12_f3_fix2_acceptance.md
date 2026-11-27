# `T-20261112-formal-f3-fix2` 独立验收报告

- **验收方：** claude-acceptance
- **被验收：** `antigravity` 的实现提交 `9acda009`、日志提交 `aba8d9a2`（`formal` 分支）
- **交接单：** [`T-20261112-formal-f3-fix2`](../handoff/T-20261112-formal-f3-fix2.md)
- **结论：** ✅ 通过，带 1 项 Major 遗留（`N1`，并入 [`T-20261112-formal-f3-layered`](../handoff/T-20261112-formal-f3-layered.md)）

## 1. 结论

独立评审的两项 Blocker 都已关闭，交接单的五条完成标准全部实测满足。

复验中另查出一条新的陈旧指针写入路径（`N1`）：经 `saturate` 操作，陈旧别名指针仍能写进新域，模型判为成功。它在本次修复之前就存在，独立评审时漏了，不是本次引入的回退。`N1` 不在本单的两项 Blocker 之内，定级 Major，处置见 §4。

## 2. 实测

全部在提交态 `aba8d9a2` 上跑。变异只在 `git archive` 导出的副本上做，做完与仓库文件逐字节比对一致。

| 项目 | 结果 |
| :--- | :--- |
| 导出副本从零 `lake build` | 退出码 0，23 个作业，日志 `warning` 行 0 |
| `lake exe jenny_proto` | 退出码 0，`F0 17/17 AND F1 64/64 F2 29/29 F3 74/74 PROBES PASSED` |
| `ArenaBrand` 全量公理审计 | 190 条 `theorem`：115 条不依赖公理，37 条只用 `propext`，38 条用 `propext` 与 `Quot.sound`；无其他公理 |
| 禁用词检索（`sorry`、`admit`、`axiom`、`native_decide`、`unsafe`、`implemented_by`、`extern`、`opaque`、`partial def`、`set_option`） | 只命中 `Soundness.lean` 第 3 行的注释 |
| 改动范围 `git diff --name-only 2ee19afc..HEAD` | 8 个文件，全在 `formal/` 下 |
| 必测探针 | `requiredF3` 21 项，含 `stale alias write with foreign KR = Invalid` |

### 2.1 Blocker-1：陈旧指针借 `KR` 写入

| 序列（从 `init` 起） | 结果 |
| :--- | :--- |
| 评审报告的九步序列 | `.err .invalid`，`e0 = (gen 1, cells some 0)`，写入被拒 |
| 新域上当前指针取 `KR`，陈旧别名写 | 被拒 |
| 延迟释放期间，没取 `KR` 的别名写 | `.err .invalid` |
| 延迟释放期间，持 `KR` 的指针写 | `.ok`，`cells = some 42` |
| 取 `KR` 后复制别名、归还、销毁、重铸，别名写 | `.err .invalid` |
| 带品牌宿主在同一 `site` 重铸后，陈旧别名写 | `.err .invalid` |
| 陈旧指针 `readCopy` | `.err .invalid` |

### 2.2 撤回变异

| 变异 | 结果 | 失败位置 |
| :--- | :--- | :--- |
| `arenaAccessAllowed` 改恒真（实施方记录的变异 1） | 构建失败 | `step_preserves` 第 6095～6099 行，五个裸操作分支 |
| `ptrKrAuth` 退回 `krAt w sid != 0`（实施方记录的变异 2） | 构建失败 | `ptrAccessAuth_implies_domMatch`（4511）、`surface_stale_alias_write_rejected`（6276）、`requiredF3_present`（6610）、`f3Probes_ok`（6612） |
| `ptrGenCheck` 去掉代际比较（验收线自加） | 构建失败 | `ptrAccessAuth_implies_domMatch`（4515）、6276、6610、6612 |

实施方日志 §4.2、§4.3 记录的失败定理名与行号和我实跑的一致。

### 2.3 Blocker-2：类型混淆出口

- `step` 里 `.rawReadOptInPlace`、`.rawReadSumInPlace` 确实调用 `readOptInPlace`、`readSumInPlace`。
- `raw_opt_in_place_run_type_confusion`、`raw_sum_in_place_run_type_confusion` 是 `run` 级定理，结论是 `.fault .typeConfusion`。
- `arena_mut_alias_type_safe` 现在带前提 `wfOps ops = true`；去掉过滤后的反定理 `unfiltered_ops_not_type_safe`、`unfiltered_raw_write_not_safe` 成立。

### 2.4 `m1` 对账

`gen = u32Max - 1` 时：`killQuiet` 得 `(Freed, 4294967295, dropCount 1)`，`killDefer` 加 `finishEntry` 得 `(Retired, 4294967295, dropCount 1)`。与实施方日志 §6 一致。只登记，待用户裁定。

## 3. 修复性质判定

| 发现 | 实施方自报 | 验收判定 | 理由 |
| :--- | :--- | :--- | :--- |
| Blocker-1 | 根本 | **根本** | 授权收到一个函数 `ptrAccessAuth`，六条表层读写路径都走它；物理层 `domMatch` 另有一道代际比较；没有按探针特判。遗漏的同类路径见 `N1` |
| Blocker-2 | 根本 | **满足交接单，结构上仍是过渡** | 出口真实可达，定理依赖过滤条件。但 `wfOps` 是按操作构造器打标签，等于“把会出故障的操作排除在外”，不是从程序推出的检查。真正的检查器在 `f3-layered` 做 |

## 4. 新发现

### N1（Major）：`saturate` 把陈旧指针改写成有效指针

- **位置：** [`ArenaBrand.lean`](../../JennyCore/ArenaBrand.lean) 的 `bumpFat`（第 3238 行）、`saturate0` / `saturate1`。
- **现象：** `bumpFat` 把指向该槽的**所有**指针的代际改成 `u32Max`，不管指针原来的代际是否等于当前域的代际。
- **实跑：** 序列 `[.mint false 1, .alloc .p07 payI64 true 5, .copyAlias, .dynDrop, .mint false 2, .saturate, .writeAlias 99]`：
  - `wfOps` 为 `true`；
  - `saturate` 之前，别名指针 `gen = 0`，新域 `gen = 1`，`cells = some 0`；
  - 结果 `.ok`，`e0.cells = some 99`，别名指针 `gen = 4294967295`；
  - 去掉 `.saturate` 时同一写入是 `.err .invalid`。
- **性质：** 与 Blocker-1 同类（旧域的指针写进新域，模型判为成功）。`saturate` 是把代际快进到上限的建模手段，不对应程序操作，所以定 Major 而不是 Blocker。
- **来历：** `bumpFat` 在 `f3b7b659` 就是这个定义，独立评审时漏了。
- **为什么定理没拦住：** 没有一条定理陈述“写入只落在指针自己所属的域”。`domMatch` 比的是 `birthGen`，而 `saturate` 同时改了 `birthGen` 和指针。
- **处置：** 不再开 `fix3`。`f3-layered` 要重写运行期，已在该交接单加一条：代际快进不得改写代际不符的指针，并要有轨迹级的“写入只落在自己的域”定理。是否改为先单独修，由用户定。

### 观察项（不计入结论）

1. `derefUnchecked` 内部现在多了一次 `domMatch` 判断。这加深了“免检解引用自带检查”的问题（评审 Major-1），`f3-layered` 要求它改成裸访问。
2. `KR` 归还按焦点槽计数，不按指针身份。指针上的令牌要等读者数归零才清。不影响安全性（不变式 `KrBindOk` 保证令牌在时域存活），但令牌不等于“这个指针取过 `KR`”。
3. `.inPlaceOpt`、`.mutSelf` 仍然恒返回固定错误码。

## 5. 需要用户确认

- 提交 `88d7d7a9` 把四份返工交接单的接手方从 `grok-impl` 改成 `antigravity`，索引里写的是“由用户改派”。我没有这条改派的直接记录，请确认。
- `antigravity` 同时是 `F3` 前两轮的验收方。后续返工由它实施时，验收仍由 `claude-acceptance` 做。
