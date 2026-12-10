# 任务日志：T-20261206-p40-u32-hash-proposal

> **任务**：承接台账 [`D143`](../../ledger/compiler.md#d143)，在 `M0.2.3` C99 后端与 `std` Wave 1A `1A-4`（`std.hash`）开工前起草并修订内建 `Hash` 特征统一 32 位契约短提案 [`P-40`](../../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md)（`v1 → v1.1`）
> **分支与提交**：`develop`（`v1` 初稿 `3eab88a4`，首轮独立评审 `ec64464b`，`v1.1` 评审闭环修订 `a8b290b5`）
> **状态**：✅ **已整案拍板（2026-12-07）**——`claude-acceptance` 定点复核通过（提案附录 C），用户确认 `A.1 = 方案 1a` 并拍板 `P40-Q1`～`Q3` 全项 `A`；规范与实现待单一落地切片同批切换
> **关联台账**：[`D143`](../../ledger/compiler.md#d143)（状态轨迹已追加立项记录，待本提案拍板并由单一切片同批切流后关闭）

---

## 1. 交付清单与核心设计摘要

| 文件 | 变更性质 | 核心内容 |
| :--- | :--- | :--- |
| [`docs/design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md`](../../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md) | 新建并升级（`P-40 v1 → v1.1`） | 1. 将 `Hash.hash(self)` 与 `String`/`str`/`literal`/`gc T` 固有 `.hash(self)` 由 `-> u64` 统一改为 **`-> u32`**（`typeid<T>()` 与 `.dyn_type_id()` 维持 `u64` 不变），消除字符串 `ptr - 8` 头 32 位缓存高 32 位恒零错位，并依托 `R02 §1.2` `u32 ⪯ u64` 无损自动拓宽零改动兼容 `u64` 接收端；<br>2. 统一承诺**全 32 位雪崩输出契约**（`HashMap` 直接取 `h & mask`）：字符串采纳缓存前终混 `h32 = non_zero(__jn_fmix32(fnv1a32(bytes)))` 直接存入 `[ptr - 4]`（守住 `literal`/已缓存 `String` 单指令加载并消除 `"a"`/`"q"` 低位碰撞），`<= 32` 位有符号/无符号标量在 32 位目标上全程 **0 条 `uint64_t` 指令**，除 `gc` 地址身份哈希外全值语义类型在 `jrt` 与 C99 逐位一致，`T?` 守恒 `null -> 0xFFFFFFFFu` 与非空直透（`D142`）；<br>3. 核出 `compiler/runtime/jrt.ts:1096` `enumVariants` 漏登内建 `SlotPut`（`Placed`/`Full`）的基线偏差并列入同批修复；<br>4. 划分 `std.hash` 双层职责（`Hasher.finish -> u32` + `Fnv1a32` 服务容器键，保留 `Fnv1a64` / `SipHasher13` 的 `finish_u64 -> u64` 服务指纹与防 HashDoS），列出全仓 5 个 `.jni`（27 处声明）+ 4 个 `.ts` 文件同批切换清单、`P40-Q1`～`Q3` 与附录 B 对账表。 |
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
| 字符串 `fmix32(fnv1a32)` 低位碰撞消除验证 | `node <test_str_fmix.mjs>` | `"a"`/`"q"` 裸 FNV-1a `0xe40c292c`/`0xf40c425c` 低 4 位同为 `12`，终混后为 `0x1a80b1b3`/`0x5d088f3a`（低 4 位 `3` vs `10`）；`"xa"`/`"xq"` 低 4 位由同为 `2` 变为 `11` vs `3` |
| 四大机读真值源门禁 | `cd compiler && node src/jenny.ts {grammar,diag,attr,builtin}-check` | 全部退出码 `0`（零漂移） |
| 规范审计 | `node compiler/tools/spec_audit.ts` | 退出码 `0`（`D1 = 0, D2 = 0`） |
| 全仓文档链接与体积审计 | `node compiler/tools/docs_audit.ts --all` | 退出码 `0`（新增与修改文件失效链接 `0` 个） |

*注：提案中提及的 32 位目标指令吞吐收益与开放寻址哈希表每槽节省 `4B` 均为实现期**目标值（待实测）**。*

---

## 3. 首轮独立评审（`ec64464b`）与 `v1.1` 全项闭环记录（`a8b290b5`）

1. **Major 闭环（根本解决）**：
   - **`A.1 = 方案 1a`（缓存前终混，2026-12-06 用户确认）**：确立内建 `Hash` 统一输出全 32 位雪崩散列值（`HashMap` 直接取 `h & mask` 无需二次混淆）；字符串在字节 FNV-1a 扫描后立即执行双射 `__jn_fmix32` 再做 `0 → 1u` 归一化存入 `[ptr - 4]`（`__jn_str_hash32_nonzero`），零熵损消除 `"a"`/`"q"` 低 `k` 位碰撞并守住 `literal`/已缓存 `String` 单条 32 位加载指令；`std.hash.Fnv1a32` 的 `Hasher.finish` 同步含 `fmix32` 终混（另供 `finish_raw` 与纯函数 `fnv1a_32` 标准向量），并明示 `jrt.ts` 严禁改动 `typeid`/`errorCode64` 共用的裸 `fnv1a32`。
2. **Minor 5 项逐条闭环（全部根本解决，详见 `P-40` 附录 B）**：
   - **`A.2 #1`**：修正内建 `.jni` 声明处计数为 `scalars.jni` **15** 处、5 个文件共 **27** 处；
   - **`A.2 #2`**：校准回归套件编号为 `E9`（`tests/sema`，带起 `tests/mem_and_traits`）、`E18`（`jrt_tests.ts`）、`E20`（`exec_tests.ts`）；
   - **`A.2 #3`**：明确将 `gc` 对象地址身份哈希排除在 `jrt` ↔ C99 跨后端逐位恒等承诺之外，并说明 `C99-3` 13 类黄金事件流不输出裸哈希值；
   - **`A.2 #4`**：要求落地切片将 `P-12` 升版 `v2.1 → v2.2`、`RT-Vol.1` 升版 `v2 → v2.1` 并在卷首显式登记“随 `P-40` 拍板同步修订”；
   - **`A.2 #5`**：新增 §4 `N2` 行与知识包提示——无 `u64` 期望类型下对 `.hash()` 直接算术改按 `u32` 求值，超界报 `INTEGER_OVERFLOW`（存量扫描 `0` 处；手写算术应使用 `wrapping_mul` 或 `std.hash.mix32`）。

---

## 4. 下一步

- 交由独立评审线（`claude-acceptance`）对 [`P-40`](../../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md) `v1.1` 做定点复核（用户已预确认 `A.1 = 1a` 与 `P40-Q1`～`Q3` 全选 `A`，复核通过即可正式落锤拍板）；拍板后：
  1. 以单一切片原子落地 `P-40`（关闭 `D143`）；
  2. 制定并启动 `M0.2.3` 首版 C99 后端（`C99-0`～`C99-3`）详细开发计划（本地 `develop` 提交未推送远端）。

## 5. 定点复核与拍板（claude-acceptance，2026-12-07）

- 定点复核：附录 A 的 Major 1 / Minor 5 全部闭合；新发现 Minor 1 项（手写 `impl Hash` 分布质量措辞），不阻塞拍板，转入落地切片，见提案附录 C。
- 用户拍板：`A.1 = 方案 1a`，`P40-Q1`～`Q3` 全项 `A`（提案 §8.1）。
- 后续：按 §5 触点清单起单一落地切片，同批切换规范、真值源、编译器、`jrt` 与语料，验收后关闭 `D143`；拍板不代表已实现。
