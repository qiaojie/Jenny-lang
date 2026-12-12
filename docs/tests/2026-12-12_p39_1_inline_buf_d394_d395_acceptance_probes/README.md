# T-20261211-p39-1-inline-buf-d394-d395 独立验收留出探针

验收报告：[`../2026-12-12_p39_1_inline_buf_d394_d395_acceptance.md`](../2026-12-12_p39_1_inline_buf_d394_d395_acceptance.md)。

复现（在待验提交 `b9019894` 的导出副本 `$T` 上；基线为 merge-base `eaad6d92` 导出副本 `$B`）：

```bash
J=$T/compiler/src/jenny.ts
node $J check <探针>
node $J run <探针> --fn main                      # jrt（程序内 assert 锁计算值）
node $J run <探针> --fn main --backend=c99        # C99，打印返回值
node $J run <探针> --fn main --backend=c99 --target-bits=32
node $J run <探针> --fn main --backend=c99 --sanitize=asan,ubsan,lsan
node $J run <探针> --fn main --gc-audit=stress    # jrt / C99 均可加
```

| 目录 / 文件 | 维度 | 期望 |
| :--- | :--- | :--- |
| `h01`～`h04`、`h06`～`h08` | ① 本地 + ⑤ 双后端 | `check` 零诊断；jrt pass；C99 64 / 32 位、ASan/UBSan/LSan、`--gc-audit=stress` 返回值与 jrt 一致 |
| `h05_truncate_gt_len.jn` | ① + ⑤ | **本单缺陷 F1**：jrt 通过（`truncate(3)` 在 `len == 1` 时无操作，返回 10），C99 报 `BAD_LENGTH`，两后端分歧 |
| `neg/n01`～`n17` | ① 反例矩阵 | 逐文件首行注释写期望码；`v_*.jn` 是同构 `Vec` 对照 |
| `d01_contract_obs.jn` / `d01v_contract_obs_vec.jn` | D394 ①⑤（`struct invariant` 出口、契约内调辅助函数） | 待验侧 jrt pass、C99 返回 51；`d01v` 基线 jrt 报 `EXCLUSIVE_VIOLATION`（证明命中 D394 路径） |
| `d02_contract_no_leak_unchecked.jn` | D394 负例 | `--unchecked` 送 jrt：契约返回后调用方在独占视图存活期读宿主仍报 `EXCLUSIVE_VIOLATION` |
| `d03_tag_path.jn` | D394 标签分支 | 待验侧 jrt pass、C99 返回 5；基线 jrt 报“父独占标签…重叠读访问”；撤回 `jrt.ts` 标签分支豁免后变红（**本单现有测试均不变红，见 F3**） |
| `k/k01`～`k08`、`k14` | D395 ①④（字面量 / 具名 / 表达式 / 关联常量分派、trait impl 于 `InlineBuf<T, 4>`、同名遮蔽成对、泛型形参不误匹配、`--target-bits=32`、双求值器写法） | 首行注释写期望；`k04` / `k05` 与改名版 `k04b` / `k05b` 除 `E0316` 外结论一致 |
| `k/k09_modules`、`k/k10_modules_neg` | D395 ②③⑤（成员导入、类型别名、模块限定 `m.K`、配对 `.jni` / `.jn` 跨模块 impl） | `k09` 零诊断、jrt / C99 返回 132；`k10` 报 `E0202` + `E0339` |
| `k/k11`～`k13` | D395 borrow_cfg 观察尝试 | 待验侧与撤回 `borrow_cfg/build.ts` 归一化的变异体诊断完全相同（**见 F4**） |

## 返工复核轮新增（2026-12-12，报告 [`../2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md`](../2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md)）

| 文件 | 维度 | 期望 |
| :--- | :--- | :--- |
| `rework/r01_truncate_heap.jn` | ① + ⑤（F1 复核） | `heap i64` / `String` 元素上 `truncate(9)`、`truncate(len)`、缩短后再推入、空缓冲 `truncate(1)`：jrt pass；C99 64 / 32 位、ASan/UBSan/LSan 均返回 `7120`，`--rt-audit=alloc` 存活分配 0 |
| `h05_truncate_gt_len.jn` | F1 | 返工后双后端一致返回 10（首轮 C99 报 `BAD_LENGTH`） |
