# 任务日志：T-20261206-p40-u32-hash-proposal

> **任务**：承接台账 [`D143`](../../ledger/compiler.md#d143)，在 `M0.2.3` C99 后端与 `std` Wave 1A `1A-4`（`std.hash`）开工前起草内建 `Hash` 特征统一 32 位契约短提案 [`P-40`](../../design/specs/proposal/u32_hash_contract_proposal.md)（`v1`）
> **分支与提交**：`develop`（提案与索引登记提交 `3eab88a4`）
> **状态**：📋 **自检通过，待独立评审与用户拍板**（`P40-Q1`～`Q3`；遵照铁律 3 拍板前不修改现行 `R01`–`R17` 规范卷、四大真值源或编译器代码）
> **关联台账**：[`D143`](../../ledger/compiler.md#d143)（状态轨迹已追加立项记录，待本提案拍板并由单一切片同批切流后关闭）

---

## 1. 交付清单与核心设计摘要

| 文件 | 变更性质 | 核心内容 |
| :--- | :--- | :--- |
| [`docs/design/specs/proposal/u32_hash_contract_proposal.md`](../../design/specs/proposal/u32_hash_contract_proposal.md) | 新建（`P-40 v1`） | 1. 将 `Hash.hash(self)` 与 `String`/`str`/`literal`/`gc T` 固有 `.hash(self)` 由 `-> u64` 统一改为 **`-> u32`**（`typeid<T>()` 与 `.dyn_type_id()` 维持 `u64` 不变），消除字符串 `ptr - 8` 头 32 位缓存高 32 位恒零错位，并依托 `R02 §1.2` `u32 ⪯ u64` 无损自动拓宽零改动兼容 `u64` 接收端；<br>2. 定义 5 条单周期 32 位指令的 Murmur3 `__jn_fmix32` / `__jn_hash_mix32` 雪崩原语：字符串三态维持非零 32 位 FNV-1a 直返 `h32: u32`，`<= 32` 位有符号/无符号标量在 32 位目标上全程 **0 条 `uint64_t` 指令**且与 64 位 `isize`/`usize` 及 `jrt` `BigInt.asUintN(64, v)` 逐位一致，`T?` 守恒 `null -> 0xFFFFFFFFu` 与非空直透（`D142`）；<br>3. 核出 `compiler/runtime/jrt.ts:1096` `enumVariants` 漏登内建 `SlotPut`（`Placed`/`Full`）的基线偏差并列入同批修复；<br>4. 划分 `std.hash` 双层职责（`Hasher.finish -> u32` + `Fnv1a32` 服务容器键，保留 `Fnv1a64` / `SipHasher13` 的 `finish_u64 -> u64` 服务指纹与防 HashDoS），列出全仓 5 个 `.jni`（29 处声明）+ 4 个 `.ts` 文件同批切换清单与 `P40-Q1`～`Q3`。 |
| [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) | 修改 | 在活跃提案总表新增 `P-40` 条目（活跃提案 19 → 20 份，总计 39 → 40 份） |
| [`docs/ledger/compiler.md`](../../ledger/compiler.md) | 修改 | 更新总览表 `D143` 状态/排期，并在 `### D143` `- **状态轨迹**：` 下按只追加规则登记 `P-40` 立项 |
| [`docs/plan/todo.md`](../../plan/todo.md) | 修改 | 在 §1 并行代码轨新增 `P-40` 独立评审与拍板后同批切流待办项 |

---

## 2. 基线探针与门禁实测结果

| 检查项 | 命令 | 提交态实测结果 |
| :--- | :--- | :--- |
| 基线探针 B1（字符串高 32 位恒零与 `null` 哈希） | `node compiler/src/jenny.ts run <p40_pos_baseline.jn>` | `1/1 pass`（实测 `(s.hash() >> 32) == 0` 且 `(null : i32?).hash() == 0xffffffff`） |
| 基线探针 B2（`u32` 返回位接收 `.hash()`） | `node compiler/src/jenny.ts check <p40_ret_u32.jn>` | `1 error`（`E0345_TYPE_MISMATCH`：`返回值：u64 不能进入 u32 位置`） |
| 基线探针 B3（用户 `impl Hash` 写 `-> u32`） | `node compiler/src/jenny.ts check <p40_impl_u32.jn>` | `1 error`（`E0511_IMPL_TRAIT_METHOD_MISSING`） |
| 四大机读真值源门禁 | `cd compiler && node src/jenny.ts {grammar,diag,attr,builtin}-check` | 全部退出码 `0`（零漂移） |
| 规范审计 | `node compiler/tools/spec_audit.ts` | 退出码 `0`（`D1 = 0, D2 = 0`） |
| 全仓文档链接与体积审计 | `node compiler/tools/docs_audit.ts --all` | 退出码 `0`（新增与修改文件失效链接 `0` 个） |

*注：提案中提及的 32 位目标指令吞吐收益与开放寻址哈希表每槽节省 `4B` 均为实现期**目标值（待实测）**。*

---

## 3. 下一步

- 交由独立评审线（`claude-acceptance`）评审 [`P-40`](../../design/specs/proposal/u32_hash_contract_proposal.md) `v1`，评审闭环并由用户拍板 `P40-Q1`～`Q3` 后：
  1. 以单一切片原子落地 `P-40`（关闭 `D143`）；
  2. 制定并启动 `M0.2.3` 首版 C99 后端（`C99-0`～`C99-3`）详细开发计划（本地 `develop` 提交未推送远端）。
