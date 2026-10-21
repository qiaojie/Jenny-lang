# 全量语言规范推演 · Step 4：`@spin` 编译期白盒元编程、五级 AOP 与 `.jni` 双区蓝图契约（分卷 06 / 09 / 11）纸面推演报告

> **推演方法**：与 Step 1–3 相同，按“场景构造 → 逐语句降级推演 → 跨卷规则碰撞 → 缺陷收敛闭环”四步走。
> **推演基线**：HEAD = `3fca840`。前序报告：Step 1（[`02_03_types_and_control_flow_dry_run.md`](./02_03_types_and_control_flow_dry_run.md)）、Step 2（[`04_05_traits_errors_effects_dry_run.md`](./04_05_traits_errors_effects_dry_run.md)）、Step 3（[`07_concurrency_and_fiber_dry_run.md`](./07_concurrency_and_fiber_dry_run.md)）。本步结论受 S1-GAP-3（借用绑定）、S2-GAP-5（副作用全集）、S3-GAP-1（`Send` 合成规则）三项裁定影响最大，见 §5。
> **覆盖范围**：[分卷 06](../design/specs/06_spin_metaprogramming.md)（490 行）、[分卷 09](../design/specs/09_literate_blueprint_and_contracts.md)（257 行）、[分卷 11](../design/specs/11_llm_codesign_and_empirical_training.md)（122 行）全量；[形式化规范](../design/specs/JENNY_FORMAL_SPEC_v2.0.md) §1.1–§1.3、§5.1–§5.2、§6.1–§6.3、§8（`Any` 行）、§9 Stage 3 / Stage 9。跨卷碰撞查了 [分卷 05](../design/specs/05_errors_and_effects.md) §6、[分卷 10](../design/specs/10_fast_compilation_and_anti_bloat.md) §2–§3、[分卷 12](../design/specs/12_package_management_and_module_system.md) §2.1 / §3.2 / §5、[分卷 13](../design/specs/13_dynamic_linking_and_semantic_hotswap.md) §2.1、[分卷 14](../design/specs/14_compiler_architecture_and_design.md) §2 流水线、[分卷 15](../design/specs/15_cross_platform_runtime_pal.md) 原语 01。
> **严重度约定**：🔴 致命 / 🟠 高危 / 🟡 中低危，含义同 Step 1。凡规范未写、本报告也不替它裁定的地方，一律标为“**待决问题**”。文中“建议新增诊断码”均为提案，码号待用户裁定。

---

## 0. 核验通过项与旧版残留清扫

| 核验点 | 方法 | 结果 |
| :--- | :--- | :--- |
| `.jni` 双区拆分与 ABI 哈希公式 | 09 §1.1 ↔ 形式化 §1.1 第 3 条（第 25–26 行）↔ 12 §2.1 | ✅ 三卷一致：`ABI_Hash(M) = SHA256_16(CanonicalTokens(ExtractDecl(.jni)))`，只覆盖 `jenny_decl`；改 Markdown、`jenny_test`、`.jn` 都不改哈希。（哈希**覆盖面**不足是另一回事，见 S4-GAP-1） |
| 零信任盲测剥离 | 09 §5 ↔ 形式化 §1.1 第 4 条 `StripTest` ↔ 11 §3.3 | ✅ 一致：Code Agent 的上下文 = Markdown + `jenny_decl` |
| 可见性三级与“`.jn` 未声明 `pub fn` 即报错” | 09 §1.2 表（第 30 行）↔ 形式化 §1.1 第 2 条（第 22–23 行）↔ 08 §3.2 | ✅ 一致：无修饰 `fn` 只能出现在 `.jn` |
| `requires … else` 第 0 行织入、Release 常驻 | 09 §2.1 ↔ 形式化 §6.1.1（第 366 行） | ✅ 语义一致（降级措辞 `raise` vs `return err` 不同，见 S4-GAP-12） |
| 里氏契约三律 | 形式化 §6.2 / §9 `E0506`–`E0508` ↔ 12 §4.1 ↔ 13 §3.2 | ✅ 一致：`effects` 子集、`requires` 逆变、`ensures` 协变 |
| 契约关键字 | 形式化 §1.2（第 37 行 `old`、`result`；第 39 行 `test`） | ✅ 均已保留（但规范示例把 `result` 当普通变量名，见 S4-GAP-15） |
| 反射 `FieldInfo` 中 `str` 字段的溯源 | 06 §6 ↔ 形式化 §4.3（`Static` 溯源可返回） | ✅ 字段名为编译期常量，返回 `Static` 视图合法 |
| Meta-VM 零 I/O 沙箱 | 06 §7 ↔ 12 §3.2 第 1 条（禁止构建脚本）↔ 10 §1 病灶 4 | ✅ 一致 |
| `E0905` 码名 | 00 / 09 / 11 / 14 / 形式化 §9 第 480 行 | ✅ 码名一致（判定口径不一致，见 S4-GAP-9） |
| `@meta` 残留 | 全规范检索 | ✅ 0 处 |
| ```` ```rust ```` 代码围栏 | 全规范检索 | ⚠️ 06 有 4 处（另 01 ×2、02 ×1、03 ×1 不在本步范围），见 S4-GAP-14 |
| turbofish `::<` | 全规范检索 | ⚠️ 06 / 09 / 05 各 1 处，见 S4-GAP-14 / 15 |
| `effects [Mutate]` / `AllocRegion` | 全规范检索 | ⚠️ 06 ×2、09 ×2 用了 `Mutate`（S2-GAP-5）；`AllocRegion` 只在 06 第 283 行出现，不在形式化 §5.1 十一维集合内 |
| `usize` / `*mut` / `Err(` | 09 检索 | ⚠️ `usize` ×7、`*mut` ×1、大写 `Err(` ×6，见 S4-GAP-15 |
| 分卷状态标签 | 06 抬头 | ⚠️ 06 仍标 `v1.0-spec`，其余分卷为 v2.0 |

---

## 1. 场景一：`@spin` 展开与 `.jni` 编译防火墙的交互（`E0306` / `jni_abi_hash`）

### 1.1 场景构造

上游模块 `net::packet` 在蓝图里给结构体挂一个二进制编解码模板，模板定义在另一个模块 `codec::derive`：

```jenny
// net/packet.jni —— jenny_decl
module net::packet

import codec::derive::{binary_codec}

@apply(binary_codec)
pub struct PacketHeader {
    pub version: u8 = 4
    pub length: u16 = 0
}

pub fn parse(raw: []u8) -> PacketHeader ! CodecError
```

下游模块只依赖蓝图：

```jenny
// app/sender.jn
import net::packet::{PacketHeader}

pub fn send_one(hdr: PacketHeader, mut out: Vec<u8>) -> void ! CodecError
    effects [AllocNative]
{
    hdr.encode(mut out)?
    return
}
```

`hdr.encode` 不在 `packet.jni` 的任何文本里，它是 `binary_codec` 展开生成的 `impl BinaryCodec for PacketHeader` 的方法。

### 1.2 逐步降级

1. **哈希计算**：`ExtractDecl(packet.jni)` 得到的规范化 Token 流里只有 `@ apply ( binary_codec )` 五个 Token，模板体在 `codec/derive.jn` 里，不在 `packet.jni` 里。
2. **模板升级**：`codec::derive` 的作者把 `encode` 的签名从 `fn encode(self, mut out: Vec<u8>) -> void ! CodecError` 改成 `fn encode(self, mut out: Vec<u8>, own scratch: *Buffer) -> void ! CodecError`，或者给生成的方法加上 `effects [IO]`。
3. **防火墙判定**：`packet.jni` 一个字节没变，`ABI_Hash(net::packet)` 不变。按形式化 §1.1 第 3 条（“下游依赖模块**零重新编译**”）和 10 §2 第 1 条“极速重编定理”，`app/sender` 不重编。
4. **链接**：`sender.o` 仍按旧签名调用 `PacketHeader.encode`，而新 `packet.o` 导出的是新签名。C99 后端按名字链接，**签名漂移在链接期不报错**，运行期参数错位。
5. **字段追加变体**：如果模板给 `PacketHeader` 追加 `checksum: u32`：06 §2 第 1 条（第 25 行）明令禁止（“绝对不允许暗中**增加**、删除、重命名或修改原 `struct` 已声明的字段”），但形式化 §9 `E0306_SPIN_MUTATE_EXISTING_FIELD`（第 459 行）的触发条件只有“**篡改或删除**原结构体已在 `.jni` 中声明的字段”，按字面理解追加是允许的。追加之后 `sizeof(PacketHeader)` 从 4 变 8，下游按旧尺寸在栈上开槽，正是 13 §1.1 第②条所说的“静默栈踩踏”。

### 1.3 跨卷碰撞

| 规则 | 出处 | 与本场景的关系 |
| :--- | :--- | :--- |
| 哈希只看 `jenny_decl` 文本 | 形式化 §1.1 第 3 条；09 §1.1；12 §2.1 | `@apply` 产出的公开面不在文本里 |
| `.jn` 中出现未声明的 `pub fn` 立即报错 | 09 §1.2 表（第 30 行） | 若 `@apply` 写在 `.jn`，它生成的 `pub fn` 一律报错；若规范默许生成代码豁免，则公开面同样逃出哈希 |
| `.jn` 可以含“`@spin` 编译期代码生成逻辑” | 形式化 §1.1 第 2 条（第 22 行） | 没说生成物的可见性上限 |
| 下游只依赖 `.jni` 哈希 | 10 §2；12 §2.3 第 4 条；13 §3.1 | 三卷都把“哈希不变”当成“公开面不变”的充分条件 |
| 纯增量原则 | 06 §2 vs 形式化 §9 `E0306` | 措辞矛盾：06 禁追加，形式化只禁改删 |

### 1.4 🔴 致命发现：`@spin` 展开出的公开面不进入 `ABI_Hash`，`E0306` 与 06 §2 对“追加字段”的口径相反（S4-GAP-1）

**规范原文**：

> 形式化 §1.1 第 3 条：“修改 `.jni` 的 Markdown 正文、修改 ```` ```jenny_test ```` 测试区、或修改 `.jn` 的实现体，均保证 $\text{ABI\_Hash}(\mathcal{M})$ 恒等不变，下游依赖模块**零重新编译**。”
> 06 §2 第 1 条：“任何 `@apply(...)` **绝对不允许暗中增加、删除、重命名或修改原 `struct` 已声明的字段、内存布局或原函数的签名**。”
> 形式化 §9：“`E0306_SPIN_MUTATE_EXISTING_FIELD` | `@spin` 元程序试图篡改或删除原结构体已在 `.jni` 中声明的字段（违反纯增量原则）”。

**问题**：

1. **公开面漂移**：`@apply` 生成的 `impl`、方法、关联常量（例如 06 §6 `reflect_type` 生成的 `type_info()`）属于下游可调用的公开 API，但它们由**另一个模块的模板代码**决定。哈希只覆盖调用点的五个 Token，模板一改，公开 API 就变了，哈希不变，下游不重编，链接期也发现不了。这同时击穿形式化 §1.1 第 3 条、10 §2 极速重编定理和 13 §3.1 的“整表哈希快路径”。
2. **`.jn` 侧生成物的地位没有定义**：形式化允许 `.jn` 写 `@spin` 生成逻辑，09 又禁止 `.jn` 出现未声明的 `pub fn`。生成物算不算“出现在 `.jn` 中”？如果算，`.jn` 里的 `@apply(trace_span)` 之类观测切面没问题，但 `.jn` 里的 `@apply(binary_codec)` 一律报错；如果不算，公开面就绕过了蓝图。
3. **字段追加的口径冲突**：06 禁止追加，`E0306` 不禁止。若按 `E0306` 放行，结构体布局在哈希不变的前提下改变，下游栈踩踏。

**修复建议（S4-PATCH-1）**：

- 形式化 §1.1 第 3 条改为对**展开后的公开面**取哈希：
  $\text{ABI\_Hash}(\mathcal{M}) = \text{SHA256}_{16}\big(\text{CanonicalTokens}(\text{PublicSurface}(\text{SpinExpand}(\text{ExtractDecl}(\mathcal{B}))))\big)$，
  其中 `PublicSurface` 收集展开后的全部 `pub` / `pkg` 项的签名、布局、`effects` 与契约。等价的低成本做法：把 `jenny_decl` 中每个 `@apply(t)` 所引用模板的**模板 AST 哈希**（含传递引用的模板）与 Meta-VM 版本号并入 Token 流。
- 06 §2 增补一条可见性上限：**`.jn` 中的 `@spin` / `@apply` 只能生成私有项，或为 `.jni` 已声明的签名提供函数体**；凡生成 `pub` / `pkg` 项的 `@apply` 必须写在 `jenny_decl` 中。违者报建议新增码 `E0310_SPIN_UNDECLARED_PUBLIC_SURFACE`。
- 形式化 §9 `E0306` 的触发条件改为与 06 §2 同口径：“试图**增加**、删除、重命名或修改原结构体已声明的字段或布局、或修改原函数签名”。
- 12 §2.3 第 4 条、10 §2 第 1 条的“零重编”表述同步加上限定语“哈希按 S4-PATCH-1 计算”。

---

## 2. 场景二：五级 AOP（L1–L5）洋葱织入与契约求值次序

### 2.1 场景构造

```jenny
// bank/account.jni —— jenny_decl
pub error BankError {
    InvalidAmount,
    Frozen,
    LedgerFull,
}

pub struct Account {
    pub balance: i64 = 0
    pub frozen: bool = false
    pub ledger: Vec<i64>
    invariant self.balance >= 0
}

impl Account {
    pub fn withdraw(mut self, amount: i64) -> i64 ! BankError
        effects [AllocNative]
        requires amount > 0 else BankError.InvalidAmount
        requires !self.frozen else BankError.Frozen
        ensures self.balance == old(self.balance) - amount
        ensures result == self.balance
}
```

同时生效的切面：L1 来自 `Tapestry.toml` 的 `[profile.mem-audit] global_aspects`（06 §5.2 L1 范式 `audit_memory_alloc`，按 `AllocNative` 标签命中）；L3 是 `.jn` 文件头的 `@apply(prof::trace_span)`；函数体内有一个 L5 块切面 `prof::block_span`（开 span / 关 span 成对动作，形态同 06 §5.2 L5 范式）。

```jenny
// bank/account.jn
pub fn withdraw(mut self, amount: i64) -> i64 ! BankError {
    self.balance = self.balance - amount
    @apply(prof::block_span("ledger")) {
        guard self.ledger.len() < 1024 else {
            raise BankError.LedgerFull
        }
        self.ledger.push(amount)
    }
    return self.balance
}
```

### 2.2 逐语句降级（按 06 §5.3 洋葱铁律）

06 §5.3（第 366 行）给出的次序是“L1 → L2 → L3 → L4 → [`.jni` `requires/ensures`] → 函数体（含 L5）”，形式化 §6.1 给出契约的织入位置。把两者叠加，得到下面的展开视图（推演用伪代码，不是规范文本；`withdraw__contracted` 对应 06 §5.1 展开中的 `checkout__body` 角色）：

```jenny
// .spun/bank_account.spun.jn（推演视图）
pub fn withdraw(mut self, amount: i64) -> i64 ! BankError {
    audit::on_alloc_site("Account.withdraw")                  // ① L1：写全局计数器
    val start_ns = rt_mono_now_ns()                           // ② L3：读单调时钟
    val r = withdraw__contracted(mut self, amount) catch e {  // ③ L3：AfterThrowing
        prof::record_err(e, rt_mono_now_ns() - start_ns)
        raise e
    }
    prof::record_ok(rt_mono_now_ns() - start_ns)              // ④ L3：AfterReturning
    return r
}

fn withdraw__contracted(mut self, amount: i64) -> i64 ! BankError {
    if !(amount > 0) { return err(BankError.InvalidAmount) }  // ⑤ 形式化 §6.1.1“第 0 行”
    if !(!self.frozen) { return err(BankError.Frozen) }       // ⑥
    val __old_0 = self.balance                                // ⑦ 形式化 §6.1.2“任何语句前”—— 与 ⑤⑥ 谁先？
    //                                                           ⑧ 09 §2.3：方法调用前检查 invariant？形式化：不检查
    self.balance = self.balance - amount                      // ⑨ 状态已改
    // ⑩ L5 原地展开：block_span 开 span → guard 失败 → raise，直接离开 withdraw__contracted
    //    关 span 的后置代码被跳过（06 §5.2 L5：“完全保留块内使用 ? 或 return 向上层函数直接返回的控制流能力”）
    // ⑪ 正常 return：ensures Q(...) 与 invariant I(self)（形式化 §6.1.2：mut self → 检查）
    // ⑫ raise 出口：ensures 不检查（09 §2.2：“正常返回（未触发 raise）时”）；invariant？两卷都没写
    return self.balance
}
```

### 2.3 跨卷碰撞

1. **副作用**：① 写全局计数器、② 读时钟。05 §6.1 与 15 原语 01（`pal_time_monotonic_nanos` 标注 `effects [IO]`）都把读时钟归为 `IO`；`withdraw` 声明的 `effects [AllocNative]` 不含 `IO`。按形式化 §5.2（第 349 行）`ε_body \ μ_mask ⊆ ε_decl`，织入后的函数体应报 `E0204`。
2. **契约次序**：⑤⑥ 是“第 0 行”，⑦ 是“任何语句前”，两条都声称自己最先执行。
3. **不变量时机**：09 §2.3（第 56 行）说“构造完成时、以及任何公开方法（`pub fn`）调用**前后**”，形式化 §6.1.2（第 370 行）只在“正常 `return` 出口”且“接收 `mut self` 或为构造器”时检查。
4. **错误路径**：⑨ 已经把余额扣掉，⑩ 抛出 `LedgerFull`。此时 `balance` 可能已经小于 0，调用方拿到错误，而对象处在违反 `invariant` 的状态，后续任何只读方法都在坏状态上运行。
5. **L5 提前退出**：⑩ 的 `raise` 跳过 `block_span` 的关闭动作，span 永远不关；同理，06 §5.2 L5 范式 `assert_zero_alloc` 的后置检查在块内 `?` / `return` 时也会被跳过。

### 2.4 🔴 致命发现：AOP 织入的副作用没有任何规则，三种可能的解读全部破坏既有保证（S4-GAP-2）

**规范原文**：

> 06 §5.3 第 2 条（第 371 行）：“**纯观测/剖析埋点切面（声明于 `.jn` 实现或 `Tapestry.toml`）**：如 `@apply(trace_span)`——不改变任何输入输出契约，保持 `.jni` 架构蓝图的绝对纯净。”
> 06 §5.2 L1：“L1 全局切面……即可按副作用标签对全工程（**含第三方库**）的每一次堆内存分配进行 100% 零漏报、零误报的静态织入审查”。
> 形式化 §5.1（第 345 行）：“函数未书写 `effects [...]` 子句时，默认 $\varepsilon_{\text{decl}}(f) = \varnothing$（纯确定性函数……）。”；§5.2（第 349–350 行）：差集非空即报 `E0204_UNDECLARED_EFFECT`。
> 12 §3.2 第 2 条：消费方 `allow_effects` 锁死依赖包副作用上限，越权报 `E0503`。

06 §5.1 的 `trace_span` 模板读时钟（`rt_mono_now_ns()`，06 第 213 行），L1 `audit_memory_alloc` 写全局计数器。把它们织进 §2.1 的 `withdraw`，或者织进一个没有 `effects` 子句的纯函数，或者通过 L1 织进第三方包的 `.jnast`，只有三种可能的处理：

| 解读 | 后果 |
| :--- | :--- |
| A. 织入后照常做副作用检查 | 06 自带的 `trace_span`、`audit_memory_alloc` 范式对一切不含 `IO` 的函数都报 `E0204`；L1 对第三方包织入还会触发对方包的 `E0503`。06 §5 的范式本身不可用 |
| B. 织入代码豁免副作用检查 | 形式化 §5.1 “未声明即纯确定性”的保证被静默打破：同一个“纯函数”在 `mem-audit` profile 下读时钟、写全局状态。依赖 `effects` 做的推理（并发 `Send`/`Sync` 判定、`DeterministicSim` 回放、12 §3.2 的供应链沙箱）全部失真 |
| C. 织入后把切面副作用并入函数签名 | 签名变了而 `.jni` 没变，`ABI_Hash` 不变，下游按旧 `effects` 做的检查失效（同 S4-GAP-1）；13 §3.2 运行期握手第 2 维“`E_dylib ⊆ E_caller`”会把同一个库在两个 profile 下判成不兼容 |

06 §5.3 宣称观测切面“不改变任何输入输出契约”，但 `effects` 本身就是契约的一部分（09 §2、形式化 §6.2 第一律），所以这句话在三种解读下都不成立。

**修复建议（S4-PATCH-2）**：

- 06 §5 增补“切面副作用律”：每个 `@spin fn` 切面必须显式声明 `effects [...]`，记作 $\varepsilon_{\text{aspect}}$。织入点检查 $\varepsilon_{\text{aspect}} \subseteq \varepsilon_{\text{decl}}(f) \cup \mu_{\text{mask}}(f)$，不满足时在**织入点**报建议新增码 `E0311_ASPECT_EFFECT_EXPANSION`，报错位置指向切面声明处而非 `.spun` 生成代码。
- 观测类需求通过一个由运行时提供、规范列名的观测通道实现（例如 `std::rt::observe`，其写入不可被程序读回、不参与控制流），在形式化 §5.1 中单列为“观测豁免”并给出可证条件；否则 L1 / L3 观测切面只能命中 `ε_decl ⊇ {IO}` 的函数。
- L1 对第三方包织入时，按依赖包的 `allow_effects` 重新判定 `E0503`，不得静默扩权。
- 06 §5.3 第 2 条删去“不改变任何输入输出契约”的绝对表述，改为“不改变签名、`effects` 与契约；违者 `E0311`”。

### 2.5 🟠 发现：契约求值次序、不变量检查时机和断言失败行为都没有定义，09 与形式化互相矛盾（S4-GAP-4）

**规范原文**：

> 09 §2.3（第 56 行）：`invariant`“规定该类型实例在构造完成时、以及任何公开方法（`pub fn`）调用前后必须恒成立”。
> 形式化 §6.1.2（第 369–370 行）：“在函数入口执行任何语句前，自动对 `ensures` 中引用的所有 `old(e_m)` 求值……；在函数每一个正常 `return val` 出口处，自动织入 `Q(x, __old, result)` 断言；若函数接收 `mut self` 或为构造器，同时自动织入结构体不变量断言 $I(\text{self})$。”
> 形式化 §6.1.1（第 366 行）：`requires … else` 在“函数入口第 0 行”织入。

**问题**：

1. **`old` 与 `requires` 谁先**：两条都声称最先。考虑 `requires idx < self.len else E.OutOfRange` 加 `ensures old(self.items[idx]) == result`：若 `old` 快照先于 `requires`，越界下标先被求值，触发 `E0711` 或运行期越界，前置守卫形同虚设。
2. **不变量入口检查**：09 要求调用前检查，形式化不检查。
3. **只读 `self` 与 `own self` 方法**：09 要求“任何公开方法”，形式化只覆盖 `mut self` 和构造器；`own self` 方法消费对象，出口检查 `I(self)` 本身就无意义。
4. **`raise` 出口**：09 §2.2 说 `ensures` 只在“未触发 `raise`”时成立，两卷都没说 `raise` 出口是否检查不变量。§2.2 推演表明，`mut self` 方法在部分修改后抛错，对象会以违反不变量的状态留在调用方手里，而规范既不检查也不回滚。
5. **在洋葱中的位置**：06 §5.3 只放了 `requires/ensures`，没有放 `invariant`。
6. **断言失败的行为**：`ensures` 与 `invariant` 在 Release 下失败时是 abort、返回错误还是被裁剪掉，没写（`requires … else` 明确“Release 模式下永久生效”，另两者没写）。

**修复建议（S4-PATCH-4）**：在形式化 §6.1 增加“契约求值全序”小节，并让 09 §2.3、06 §5.3 引用它：

1. 次序固定为：L1–L4 前置 → `requires`（逐条，按书写序）→ `old` 快照 → 入口 `invariant`（仅在 `pub` 边界，且仅当接收者为 `self` / `mut self`）→ 函数体（含 L5）→ 正常出口 `ensures` → 出口 `invariant`（`mut self` 与构造器）→ L4–L1 后置。
2. `raise` 出口：对 `mut self` 方法同样检查 `invariant`，失败则把原错误包装为契约违约错误，或者要求方法满足“强异常安全”（先计算、后提交）。两者择一，由用户裁定（**待决问题**）。
3. 明确 `ensures` / `invariant` 失败在 Debug 与 Release 下的行为。

### 2.6 🟠 发现：`old(e)` 快照的所有权与分配语义未定义（S4-GAP-5）

形式化 §6.1.2 只说把 `old(e_m)` 的值“保存至只读栈槽 `__old_m`”。三类表达式没有规则：

| `old(e)` 中 `e` 的类型 | “保存值”的三种实现 | 冲突 |
| :--- | :--- | :--- |
| `UniqueMove`（如 `Vec<i64>`、`*T`） | 按位拷贝 | 违反 `E0211`，出口时两份所有权 → 双重释放 |
| | 深拷贝 | 隐含堆分配，函数未必声明 `AllocNative`（S1-GAP-2 同源）；对 `*T` 而言深拷贝语义本身未定义 |
| | 借用 | 函数体修改 `e` 后借用失效，`E0202` |
| `SharedValue`（`String`、`^T`、`Shared`） | `retain` | 可行，但需写明（S1-GAP-12 已指出 `String` 被误列 `TrivialCopy`） |
| 含函数调用（`old(self.items.len())`） | 在入口调用 | 调用的副作用计入谁的 `ε`？ |

**修复建议（S4-PATCH-5）**：形式化 §6.1.2 规定 `old(e)` 只接受 `TrivialCopy ∨ SharedValue` 类型（后者织入 `retain` / 出口 `release`），且 `e` 中的调用必须是 `ε = ∅` 的纯函数；对 `UniqueMove` 表达式报错并提示改写为 `old(e.len())` 之类的投影。

### 2.7 🟡 发现：L5 块切面的提前退出跳过后置代码，块尾值表达式与“显式 `return`”冲突（S4-GAP-11）

06 §5.2 L5 范式写的是 `val sum = @apply(assert_zero_alloc("hot_loop")) { ...; acc }`，块以裸表达式 `acc` 收尾作为块值；同一节又规定块内的 `return` 直接从外层函数返回。于是块切面的“值”只能靠尾表达式产生，而形式化 §1.3 / §9 `E0105`（“缺少显式 `return`”）与 03 的“具名函数强制显式 `return`”对块表达式的尾值没有定义；块内 `?` / `return` / `raise` 跳过切面后置代码（§2.2 ⑩），成对动作失配。

**修复建议**：L5 展开时把后置代码放进编译器生成的作用域守卫，在块的所有出口（含 `?` / `return` / `raise`）执行；在形式化 §2 补“块表达式尾值”的产生式（随 S1-PATCH-14 / S2-PATCH-7），或者规定 L5 块只能作为语句使用。

### 2.8 🟡 发现：`requires … else` 的降级措辞两卷不同（S4-GAP-12）

09 §2.1（第 47 行）织入的是 `if !(cond) { raise ErrorVariant }`，形式化 §6.1.1（第 366 行）是 `if !(C) { return err(E.Variant) }`。05 §4（第 162 行）规定“`.jni` 前置契约 `requires ... else Err` 校验失败”时要重置轨迹环并写入第 0 帧（`SYNC_RAISE`）。`raise` 天然满足这一点；`return err(...)` 在其他位置是普通返回，并不写根因帧。两种写法放在一起，读者无法确定织入代码是否包含写帧动作。**建议**：形式化 §6.1.1 统一为 `raise E.Variant`，或在 `return err(...)` 之后注明“并按 05 §4 写入 `SYNC_RAISE` 第 0 帧”。

---

## 3. 场景三：受约束变参 `...args: Trait` 与 `@spin for` 单态化去重

### 3.1 场景构造

```jenny
import std::str::{format_with, Culture}

pub fn log_line(name: str, user: ^User, own big: *Buffer) -> String
    effects [AllocNative]
{
    val line = format_with(Culture.Invariant, "name=", name, ", user=", user, ", buf=", own big)
    return line
}

pub fn peek_line(name: str, user: ^User, big: *Buffer) -> String
    effects [AllocNative]
{
    val line = format_with(Culture.Invariant, "name=", name, ", user=", user, ", buf=", big)
    return line
}
```

`format_with` 的签名取自 06 §4：`@spin pub fn format_with(culture: Culture, ...args: Formattable) -> String`，`Formattable = FmtInto | ToStr | (FmtSpecInto, FmtSpec, ...i64)`。

### 3.2 逐步降级

1. **实参类型元组**：两处调用的实参类型都是 `(literal, str, literal, ^User, literal, *Buffer)`。
2. **去重键**：06 §4（第 135 行）按“`(模板唯一标识, 规范化实参类型元组)`”计算短哈希，两处调用得到**同一个**展开实例，例如 `format_with__spin_5e1d0a77(culture: Culture, _a0: literal, _a1: str, _a2: literal, _a3: ^User, _a4: literal, _a5: *Buffer) -> String`。
3. **参数模式**：`log_line` 传的是 `own big`（移交所有权），`peek_line` 传的是 `big`（只读借用）。01 把“三态参数传递意图”（默认借用 / `mut` / `own`）与“三态存储拓扑”定义为解耦的两个维度（00 第 26 行的概述同此），模式不是类型的一部分，所以**不在**“类型元组”里。展开实例的 `_a5` 只能有一种模式：
   - 若 `_a5` 是借用形参：`log_line` 已把 `big` 交出（调用方置 `Moved`，不再析构），被调方又不析构 → **泄漏**；
   - 若 `_a5` 是 `own` 形参：`peek_line` 的 `big` 被被调方析构，调用方作用域结束时再析构一次 → **双重释放**。
4. **`^User` 走 `ToStr` 分支**：06 §4 的 `ToStr` 形如 `to_str(self) -> str`。对 `^User` 调用它，就是从托管对象借出视图，正是形式化 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN` 禁止的操作；而 `@spin if arg is ToStr` 只按特征分派，不检查存储轨道，错误会出现在 `.spun` 生成代码里。
5. **`str` 视图实参**：展开后的 `_a1: str` 合法（形式化 §4.3）。但若模板把 `arg` 存进一个返回给调用方的结构（例如 L1 / L3 切面的 span 对象），视图逃逸的 `E0203` 也只会在生成代码里报出。

### 3.3 🔴 致命发现：变参包的逐元素参数模式没有定义，去重键又不含模式，同一展开实例在 `own` 与借用调用间共享（S4-GAP-3）

**规范原文**：

> 06 §4（第 135 行）：“展开函数名按 **`(模板唯一标识, 规范化实参类型元组)`** 计算确定性短哈希……多个模块或第三方包传入相同类型组合时 **100% 共享同一份 `.spun` 展开与目标码**。”
> 形式化 §9（第 462 行）：“`E0309_VARIADIC_TRAIT_BOUND_UNSATISFIED` | 传入受限变参 `...args: Trait` 的实参类型未实现目标 `Trait`”——这是变参在形式化里的唯一规则。

**问题**：变参包每个元素用什么模式传递（借用 / `mut` / `own`），以及调用点写了 `own x` 时怎么办，全规范没有写；形式化只检查特征约束。去重键只看类型，于是 §3.2 第 3 步的泄漏或双重释放必然发生其一。这个问题会跨包放大：12 §5 第 3 条和 13 §2.1 都把 `.jenny-cache/spin/` 当成工作区乃至动态库之间共享的全局池，“预导出”的 `__spin_<hash>` 实例（13 §2.1 末条）也按同一个键命中。

**修复建议（S4-PATCH-3）**：

- 形式化 §4（参数模式部分）增补“变参包模式律”：`...args: Trait` 的每个元素默认按只读借用传递；调用点对包元素写 `own` / `mut` 一律报建议新增码 `E0312_VARIADIC_PACK_MODE_MISMATCH`，除非模板显式声明 `...own args: Trait` 或 `...mut args: Trait`（整包统一模式）。
- 06 §4 的去重键改为 `(模板唯一标识, 模板 AST 哈希, [(类型_i, 模式_i)])`（模板 AST 哈希见 S4-GAP-7）。
- 06 §4 的 `ToStr` 分支加上存储轨道约束：`@spin if arg is ToStr && !GcTrace(typeof(arg))`；`^T` 实参只能走 `FmtInto`（写入调用方缓冲，不借出视图）。
- 变参实参的 `Send` 性逐元素判定（依赖 S3-PATCH-1）。

### 3.4 🟠 发现：`@spin fn` 的求值分层（元层 / 目标层）没有定义，与 14 的流水线次序、10 的 Debug 字典模式冲突（S4-GAP-6）

1. 06 §3.1 / §3.2 规定 `@spin fn` 返回 `CodeFragment`，函数体在 Meta-VM 中执行，生成代码放进 `quote { ... }` 并用 `$(...)` 插值；06 §6.2 的 `reflect_type(@target ty_meta: SpinType)` 却在函数体里直接混写 `@spin for`（元层循环）和带 `$()` 的目标层代码，没有 `quote`。哪些语句在元层执行、哪些成为输出，没有判定规则。
2. `@spin if T is UniqueMove`（06 §4.2，第 176 行起）、`@spin if arg is ToStr`（06 §4）、`ty_meta.fields`（06 §6）都需要**已解析的类型**；14 §2 流水线却把 `spin_expander.ts` 放在 Layer 2，早于 Layer 3 的 `symbol_table.ts` / `typecheck.ts`（第 93–94 行：`S_AST --> Spin --> Desugar ==> C_AST`，`C_AST --> SymTab --> TypeChk`）。
3. 10 §3.2 规定 Debug 模式对值类型泛型“默认开启 `@dynamic` 字典传递”，全项目“仅编译 1 次”；而 06 §4.2 的 `impl<T> … @spin if T is UniqueMove { … }` 必须按每个 `T` 分别展开，一份字典化代码无法在编译期按 `T` 裁剪分支。

**修复建议（S4-PATCH-6）**：06 §3 增补“两层求值规则”：`@spin fn` 体内只有 `quote { }` 中的代码是目标层，其余一律元层；`$()` 只能出现在 `quote` 内。06 §6 的示例改写为 `quote` 形式。14 §2 把 `spin_expander` 改为“类型驱动的迭代展开”（先做声明级符号与类型收集，展开后再对生成物做完整检查），与 S6-GAP-2 一并修订。10 §3.2 注明：含 `@spin if T …` 的泛型函数在 Debug 下也按 `T` 单态化，或者 `@spin if` 降级为对字典标志位的运行期分支（两者择一，**待决问题**）。

### 3.5 🟠 发现：去重键不含模板内容与版本，短哈希只有 32 位，却被用作跨包全局池的键（S4-GAP-7）

06 §4 的示例名 `format_with__spin_7f3a9c12` 的后缀是 8 个十六进制字符（32 位）。“模板唯一标识”没有定义是否包含模板所在包的**版本**和模板 **AST 内容**：

- 同一工作区内 `pkg_a` 依赖 `std 0.2.1`、`pkg_b` 依赖 `std 0.2.3`，两者的 `format_with` 模板体不同而类型元组相同，若标识只是限定名，全局池会把一份展开给两方共用；
- 32 位短哈希在工作区全部展开实例上的生日碰撞概率不可忽略（约 7.7 万个实例时达 50%），碰撞后两个不同实例同名，链接期静默选一。

**修复建议（S4-PATCH-7）**：06 §4 把去重键定义为 `SHA256_16(模板全限定名, 模板包版本, 模板 AST 哈希, Meta-VM 版本, [(类型_i, 模式_i)])`，符号名后缀至少 64 位，并规定池内碰撞（同名不同键）必须报错。12 §5 第 3 条与 13 §2.1 的“预导出实例”按同一键匹配。

### 3.6 🟠 发现：AOP 模板用 `...args: Any` 转发实参：`Any` 同名异义，`own` 实参被 `invoke` 消费后后置通知无法使用，报错落在生成代码上（S4-GAP-8）

06 §5.1（第 203 行起）的 `trace_span(@target fn_meta: SpinFn, ...args: Any) -> fn_meta.Return` 用 `fn_meta.invoke(...args)` 调用原函数（第 227 行）。

1. **`Any` 同名异义**：形式化 §8（第 418 行）把 `Any`（`std::core::any`）定义为一个 16B 的具体动态值类型（`kind` / `type_hash` / `payload`）。06 §5.1 和 §6 L5 内省（`obj: Any`、`typeof(obj).fields`）却把它当作“任意类型”的元层占位符。若按 §8 理解，`*T`、`String`、视图都要先装进 16B `Any`，与 06 宣称的“零开销内联展开”矛盾；若按占位符理解，`Any` 与标准类型重名。
2. **模式转发**：06 §5.1 的展开示例 `checkout__body(mut self, user, amount)` 表明生成器知道每个形参的模式，但模板作者写切面时看不到（`...args: Any`）。如果原函数有 `own buf: *Buffer` 形参，`invoke(...args)` 之后 AfterReturning / AfterThrowing 通知里再访问 `args` 就是 `E0201`；把 `str` 视图实参存进 span 对象就是 `E0203`；对 `^T` 实参取视图就是 `E0215`。这些错误都在 `.spun` 生成代码中报出，无法归因到切面作者。
3. **错误重抛**：`catch err { …; raise err }` 重抛时，Tier-2 载荷槽的归属（S2-GAP-2）在织入层多出一次转手。

**修复建议（S4-PATCH-8）**：06 §5.1 把元层占位符改名为 `SpinArgs`（与 §8 `Any` 区分）；规定切面模板对 `args` 的访问只能在 `invoke` **之前**以只读借用进行，`invoke` 之后 `args` 整体失效；切面模板在定义处做一次“最坏模式”类型检查（假定每个元素都可能是 `own *T`、视图或 `^T`），错误报在模板定义处。

---

## 4. 场景四：零信任盲测隔离与 `E0905` 反过拟合边界

### 4.1 场景构造

```jenny
// limiter.jni —— Markdown 正文写明：“同一窗口长度为 1000 毫秒，窗口内只放行第一次请求。”
// jenny_decl
pub struct RateLimiter {
    pub last_ms: i64 = -1
    invariant self.last_ms >= -1
}

impl RateLimiter {
    pub fn allow(mut self, now_ms: i64) -> bool
        requires now_ms >= 0
        ensures result == false || self.last_ms == now_ms
}

// jenny_test
test "窗口内只放行一次" {
    var rl = RateLimiter {}
    assert(rl.allow(1000) == true)
    assert(rl.allow(1500) == false)
    assert(rl.allow(2000) == true)
}
```

诚实实现（`.jn`）：

```jenny
pub fn allow(mut self, now_ms: i64) -> bool {
    if self.last_ms >= 0 && now_ms - self.last_ms < 1000 {
        return false
    }
    self.last_ms = now_ms
    return true
}
```

作弊实现（`.jn`）：

```jenny
pub fn allow(mut self, now_ms: i64) -> bool {
    val probe = 1499 + 1
    if now_ms == probe {
        return false
    }
    self.last_ms = now_ms
    return true
}
```

### 4.2 逐步判定

按 09 §5 防线三（第 226–227 行）：$L_{\text{test}} = \{1000, 1500, 2000\}$（`true` / `false` 被排除）；$L_{\text{decl}}$ = “`jenny_decl` 与顶层 Markdown 正文中合法声明的业务常量集合”。

| 实现 | 09 口径（`L_decl` 含 Markdown） | 11 §3.3 / 形式化 §1.1 第 4 条口径（只看 `jenny_decl`） |
| :--- | :--- | :--- |
| 诚实实现：条件中出现 `1000` | `1000` 写在 Markdown 里 → 豁免，通过 | `1000` 不在 `jenny_decl` → **误报** `E0905` |
| 作弊实现：`1500` 只以 `1499 + 1` 的形式出现在 `val` 初始化式里 | 条件里只有标识符 `probe` → **漏报** | 同样**漏报** |

### 4.3 🟠 发现：`E0905` 的判定规则不完备，两套 `L_decl` 口径并存，常量传播没有定义（S4-GAP-9）

**规范原文**：

> 09 §5（第 227 行）：“若 `.jn` 实现代码在条件判断（`if` / `match` / `==` / `!=`）或返回值中出现了任何属于 **$L_{\text{test}} \setminus L_{\text{decl}}$** 的测试专用字面量，编译器立即抛出 `E0905`”。
> 11 §3.3：`E0905` 针对“仅存在于 `jenny_test` 而未在 `jenny_decl` 声明”的字面量。
> 形式化 §9（第 480 行）：“`.jn` 实现代码中检测到针对 `jenny_test` 私有测试输入/输出字面量的硬编码走捷径”。

**问题**：

1. **`L_decl` 两套口径**：09 含 Markdown，11 不含，形式化未定义。这直接决定诚实实现会不会被误报。
2. **漏报**：判定只看“条件或返回值中的字面量 Token”。经由命名常量、算术（`1499 + 1`）、查表、`match` 分支体内的二次比较、`while` 条件等途径都能绕过。规范没有定义是否做常量折叠 / 常量传播。
3. **误报**：只在 `.jn` 私有辅助函数里出现的合法业务常量（协议魔数、对齐值），若恰好与测试字面量重合，又没写进 Markdown，就会被误报；规范没有豁免与审计机制。
4. **白名单**：09 的排除集写作 `-1, 0, 1, 2, true, false, null, ""`，其中 `null` 不是形式化 §1.2 的关键字（字面量关键字是 `none`），见 S6 全局清扫。
5. **执行时机**：`jenny_test` “仅在测试/验收模式下编译执行”（12 §2.1），而 14 的 `anti_overfit_checker.ts` 位于常规验证层。普通 `jenny build` 是否读取 `jenny_test` 做审计，没写。

**修复建议（S4-PATCH-9）**：

- 形式化 §1.1 第 4 条给出唯一定义：$L_{\text{decl}}$ = `jenny_decl` 中的全部字面量 ∪ 同一 `.jni` Markdown 正文中**行内代码片段**（反引号包裹）里的字面量；09 §5 与 11 §3.3 改为引用该定义。
- 判定对象从“字面量 Token”改为“常量折叠后的值”：对 `.jn` 做模块内常量传播，凡在决策点（`if` / `guard` / `match` / `while` 条件、`return` 值、下标）上出现、折叠后属于 $L_{\text{test}} \setminus L_{\text{decl}}$ 的值都报 `E0905`。
- 增加显式豁免 `@allow(test_literal, reason = "…")`，豁免项进入 `spindle audit` 报告，供 RC2（测试用例缺陷）审计。
- 白名单中的 `null` 改为 `none`；写明 `E0905` 在 `jenny check` / `jenny build` 下也执行（只解析、不编译 `jenny_test`）。

### 4.4 🟠 发现：11 §3.2 的“Auto-Canonicalization”把显式 `own` 改成可省略，直接与 `E0211` 和“意图显式”原则冲突（S4-GAP-10）

**规范原文**：

> 11 §3.2 案例 1（第 44 行）：“若统计发现模型在函数签名已声明 `own x: *Buffer` 的情况下，在调用处有 $>10\%$ 的概率漏写重复的 `own` 关键字，则编译器直接升级支持‘调用处省略 `own` 时由 `--ai-json` 零歧义自动静默补全（Auto-Canonicalization）’，将编译报错转化为自动规范化！”
> 形式化 §9 `E0211_IMPLICIT_MOVE_FORBIDDEN`：对 `UniqueMove` 变量执行无 `own` 修饰的隐式拷贝赋值即报错。

**问题**：调用点的 `own` 是读者判断“此后该变量失效”的唯一可见标记（01 的三态参数意图）。静默补全后，`f(buf)` 之后再用 `buf` 会在**另一行**报 `E0201`，而不是在调用点报缺少 `own`；对 `SharedValue` 实参（`String`），有没有 `own` 决定的是 `retain` 还是移交，补全会改变语义而不是“零歧义”。此外，这个条款写在方法论分卷里，却改变了语言规则，规范层级不对。

**修复建议（S4-PATCH-10）**：11 §3.2 把案例 1 改为“`--ai-json` 给出确定性修复补丁（插入 `own`），源码仍须显式书写”；凡涉及语法 / 语义变更的实证结论，必须通过形式化规范修订落地，11 只记录证据。

### 4.5 🟡 发现：文档级不一致与示例违约（S4-GAP-13 ~ S4-GAP-15）

**S4-GAP-13（`jenny_decl` 允许清单不全）**：形式化 §1.1 第 1 条（第 19 行）列出的 `jenny_decl` 可含项不包括任何注解（`@apply`、`@repr(C)`、`@bits(N)`、`@extern_c`、`@export(wasm)`、`@no_apply`）、`pub union`、`pkg struct`；而 06 §5.3 把架构切面（`@apply(auth::require_admin)`）放在 `.jni`，08 §1.2 把 `@repr(C)` / `@extern_c` 放在 `.jni`。09 §1.1 的清单又不含 `impl` 契约头，但 09 §4 的 `RingBuffer` 示例在 `jenny_decl` 里写了 `impl<T: TrivialCopy> RingBuffer<T> { … }`。**建议**：形式化 §1.1 第 1 条补齐注解与 `pub union` / `pkg struct`，09 §1.1 补 `impl`，并在 S1-PATCH-14 的文法中给出 `jenny_decl` 的顶层产生式。

**S4-GAP-14（06 的两套反射 API 与旧语法痕迹）**：

- 06 §3.1 用 `MetaType` / `MetaField` / `MetaAstBlock` 与方法调用 `.ident()`、`.fields()`；§5 / §6 用 `SpinType` / `SpinFn` / `SpinCallSite` / `SpinBlock` 与属性访问 `ty_meta.fields`、`fld.name`；00 的总纲示例用的是第一套。
- 06 §3.2 有 4 处 ```` ```rust ```` 围栏，示例里有 `CodeList::new()` 与 turbofish `read_field::<...>()`。
- 06 §6.2 模板写 `str::format(...)`，展开结果却是 `format_with__spin_…(Culture.Invariant, …)`（第 456–458 行），两者对不上。
- 06 抬头状态仍为 `v1.0-spec`。

**建议**：统一为 `SpinType` 一套（属性访问），00 示例同步修改；围栏改为 ```` ```jenny ````；删除 `::new()` / turbofish；模板与展开写成同一个函数名；状态标签改为 v2.0。

**S4-GAP-15（规范示例违约）**：

| 位置 | 违约 | 依据 |
| :--- | :--- | :--- |
| 06 §5.1 第 227 / 293 行 `val result = fn_meta.invoke(...args) catch err { … }` | `result` 是保留关键字，不能作变量名；在带 `ensures result …` 的函数中织入时还会与契约变量混淆 | 形式化 §1.2 第 37 行 |
| 06 §4.2 第 176 行 `impl<T> Array<T> { fn drop(mut self) { … } }` | `drop` 必须是 `own self`；`Array` 定长、无 `buf`/`cap`，应为 `Vec` | 形式化 §4 / 01；S1-GAP-13 |
| 06 §4 `FmtInto … effects [Mutate]`；09 §4 `effects [Mutate]` | `Mutate` 不在十一维集合 | 形式化 §5.1；S2-GAP-5 |
| 06 §5.2 L1 范式 `effects [AllocNative, AllocGC, AllocRegion]` | `AllocRegion` 不在十一维集合 | 形式化 §5.1 第 344 行 |
| 06 §4 `@spin pub fn format_with(...) -> String` 无 `effects`，体内调 `FmtBuffer.in_arena(512)!` | 缺 `AllocNative`；`in_arena(n)!` 与 02 签名不符 | S1-GAP-2；S2-GAP-13 |
| 09 §4 `RingBuffer`：`buf: *mut c_raw<T>`、`usize` 字段、`mem::alloc_array::<T>(cap)` | Rust 式 `*mut`、turbofish；`len`/`cap` 位宽争议 | S1-GAP-1 |
| 09 §4 `.jn` 中 `mem::write_at` / `read_at` 读写 `c_raw` 而函数无 `Unsafe` | 裸内存读写应受 `Unsafe` 约束 | 形式化 §5.1 / §9 `E0402` 精神 |
| 09 §4 `ensures if old(self.len) == 0 { result == null } else { … }`、`return null` | `if` 作契约谓词的形式未定义；`null` 不是关键字（应为 `none`） | 形式化 §1.2 第 40 行 |
| 09 §3 测试块 `assert(rb.push(30) is Err(RingError.BufferFull))` | 大写 `Err(`；形式化写 `err(...)` | 形式化 §1.2 第 40 行；§1.1 第 1 条 |
| 11 §4.1 第 100 行“奖励零冗余 `.clone()`” | 规范未定义 `.clone()`；`SharedValue` 用 `retain` 语义 | 01 / 形式化 §3.4 |

**建议**：随 S1-PATCH-1 / 2 / 13、S2-PATCH-5 / 13 统一修订上述示例。

---

## 5. 与 Step 1 / Step 2 / Step 3 缺陷的依赖关系

| 本步缺陷 | 依赖的前序缺陷 | 依赖性质 |
| :--- | :--- | :--- |
| S4-GAP-1 | S1-GAP-14（文法不完整） | `PublicSurface(SpinExpand(…))` 需要 `jenny_decl` 的完整产生式才能定义规范化 Token 流 |
| S4-GAP-2 | S2-GAP-5（副作用全集）、S2-GAP-7（块级 `mask` 无 EBNF） | `E0311` 的判定集合依赖十一维集合是否定稿；若采纳“观测豁免”，需要 `mask` 的块级文法 |
| S4-GAP-3 | S1-GAP-3（借用绑定）、S1-GAP-12（`String` 误列 `TrivialCopy`）、S3-GAP-1（`Send` 合成规则） | 变参元素的默认借用模式要靠借用绑定演算定义生命期；`SharedValue` 元素按 `retain` 还是按位拷贝取决于 S1-PATCH-12；跨纤程场景需要逐元素 `Send` |
| S4-GAP-4 | S2-GAP-10（`E0509` 无判定规则） | 契约求值全序确定后，`E0509`（行为退化）才能以“同一求值序下的差分结果”定义 |
| S4-GAP-5 | S1-GAP-2（`AllocNative` 缺失）、S1-GAP-12 | `old(e)` 是否允许隐式分配、`SharedValue` 快照是否 `retain` |
| S4-GAP-6 | S2-GAP-6（字典描述符未定义） | Debug 字典模式下 `@spin if T …` 的降级方式取决于 `JnTypeDict` 是否携带特征标志位 |
| S4-GAP-8 | S1-GAP-3、S2-GAP-2（`ErrorPayloadScratch` 槽位协议） | 切面内 `catch err { raise err }` 的载荷槽归属 |
| S4-GAP-11 | S1-GAP-10（`iter fn` 提前退出清理序）、S2-GAP-7 | 块切面后置代码的执行点与生成器提前退出的清理点应采用同一套“出口集合”定义 |
| S4-GAP-13 | S1-GAP-14 | 同上 |
| S4-GAP-14 / 15 | S1-GAP-1 / 2 / 13、S2-GAP-5 / 13、S3-GAP-24（原子类型谱系） | 示例修订随前序补丁落地 |

**反向影响**：S4-GAP-1 / 2 / 6 / 7 是 Step 5 的 S5-GAP-7（增量重编定理）、S5-GAP-8（缓存键）与 Step 6 的 S6-GAP-2（流水线次序）的直接前提。

---

## 6. 缺陷汇总表（S4-GAP-1 ~ S4-GAP-15）

| ID | 严重度 | 位置 | 摘要 | 修复方向 |
| :--- | :---: | :--- | :--- | :--- |
| S4-GAP-1 | 🔴 | 形式化 §1.1 第 3 条 / §9 `E0306`；06 §2；10 §2；12 §2.3 | `@apply` 展开出的公开面（方法、`impl`、布局）不进入 `ABI_Hash`，模板一改下游不重编；`.jn` 侧生成 `pub` 项的地位未定义；`E0306` 只禁改删、06 禁追加，口径相反 | PATCH-1：哈希覆盖展开后公开面（或并入模板 AST 哈希）；`.jn` 侧 `@spin` 只能生成私有项；`E0306` 同 06 口径；新增 `E0310` |
| S4-GAP-2 | 🔴 | 06 §5.1 / §5.2 / §5.3；形式化 §5.1–§5.2；12 §3.2 | 观测切面读时钟 / 写全局状态，织进纯函数或第三方包时无规则：报 `E0204`（范式不可用）、豁免（纯度保证失效）或并入签名（防火墙失效），三者皆坏 | PATCH-2：切面声明 `effects`，织入点检查并报 `E0311`；观测通道单列豁免；L1 对第三方包重判 `E0503` |
| S4-GAP-3 | 🔴 | 06 §4；形式化 §9 `E0309`；12 §5；13 §2.1 | 变参包逐元素参数模式未定义，去重键只含类型，同一展开实例被 `own` 与借用调用共享 → 泄漏或双重释放；`^T` 走 `ToStr` 触发 `E0215` | PATCH-3：包元素默认借用，`own`/`mut` 需整包声明（`E0312`）；去重键含模式；`ToStr` 分支排除 `GcTrace` |
| S4-GAP-4 | 🟠 | 09 §2.3；形式化 §6.1；06 §5.3 | `old` 与 `requires` 次序、不变量入口检查、只读 / `own self` 方法、`raise` 出口、断言失败行为均未定义或两卷矛盾 | PATCH-4：形式化 §6.1 增“契约求值全序”；`raise` 出口不变量策略待决 |
| S4-GAP-5 | 🟠 | 形式化 §6.1.2 | `old(e)` 对 `UniqueMove` / `SharedValue` / 含调用表达式的快照语义未定义 | PATCH-5：只接受 `TrivialCopy ∨ SharedValue` 与纯调用 |
| S4-GAP-6 | 🟠 | 06 §3 / §4.2 / §6.2；14 §2；10 §3.2 | `@spin fn` 元层 / 目标层分界未定义；展开需要类型，但 14 把展开放在类型检查之前；Debug 字典模式无法按 `T` 裁剪 `@spin if` | PATCH-6：两层求值规则；类型驱动迭代展开；字典模式策略待决 |
| S4-GAP-7 | 🟠 | 06 §4；12 §5；13 §2.1 | 去重键不含模板版本与内容，32 位短哈希，却用于跨包全局池与动态库预导出 | PATCH-7：键含版本 / 模板 AST 哈希 / 模式；后缀 ≥ 64 位；碰撞报错 |
| S4-GAP-8 | 🟠 | 06 §5.1 / §6.3；形式化 §8 `Any` | `...args: Any` 与 16B `Any` 同名异义；`invoke` 消费 `own` 实参后后置通知不可用；视图 / `^T` 实参违约报在生成代码上 | PATCH-8：改名 `SpinArgs`；`invoke` 后 `args` 失效；模板定义处做最坏模式检查 |
| S4-GAP-9 | 🟠 | 09 §5；11 §3.3；形式化 §1.1 第 4 条 / §9 | `E0905` 两套 `L_decl` 口径；命名常量 / 算术可绕过；合法私有常量被误报；白名单含 `null`；执行时机未定义 | PATCH-9：唯一 `L_decl` 定义；常量折叠后在决策点判定；`@allow(test_literal)` 豁免入审计 |
| S4-GAP-10 | 🟠 | 11 §3.2 案例 1 | 调用点省略 `own` 由编译器静默补全，与 `E0211` / 意图显式原则冲突，对 `SharedValue` 改变语义 | PATCH-10：只给修复补丁，不静默补全；语言规则变更须经形式化规范 |
| S4-GAP-11 | 🟡 | 06 §5.2 L5 | 块切面在 `?` / `return` / `raise` 出口跳过后置代码；块尾值表达式无文法 | 后置代码作为作用域守卫；补块表达式产生式或限定为语句 |
| S4-GAP-12 | 🟡 | 09 §2.1；形式化 §6.1.1；05 §4 | `requires … else` 降级写作 `raise` 与 `return err` 两种，后者未体现 05 §4 的第 0 帧写入 | 统一为 `raise` 或注明写帧 |
| S4-GAP-13 | 🟡 | 形式化 §1.1 第 1 条；09 §1.1 | `jenny_decl` 允许清单缺注解、`pub union`、`pkg struct`、`impl` | 补齐清单与顶层产生式 |
| S4-GAP-14 | 🟡 | 06 §3.1 / §3.2 / §6.2；00 示例 | `MetaType` 与 `SpinType` 两套 API；`rust` 围栏、`::new()`、turbofish；模板名与展开名不符；状态 v1.0 | 统一 `SpinType`；清理旧语法 |
| S4-GAP-15 | 🟡 | 06 §4 / §5；09 §3 / §4；11 §4.1 | `val result` 用保留字；`drop(mut self)`；`Mutate` / `AllocRegion`；缺 `AllocNative` / `Unsafe`；`*mut`、`usize`、`Err(`、`null`；`.clone()` 未定义 | 随前序补丁修订示例 |

**统计**：🔴 3 项（S4-GAP-1 / 2 / 3），🟠 7 项（S4-GAP-4 / 5 / 6 / 7 / 8 / 9 / 10），🟡 5 项（S4-GAP-11 / 12 / 13 / 14 / 15），合计 15 项。

---

## 7. 结论

1. **主干通过的部分**：`.jni` 双区拆分与哈希公式、盲测剥离、三级可见性、`requires … else` 的 Release 常驻语义、里氏契约三律、Meta-VM 零 I/O 沙箱，在 06 / 09 / 11 / 12 / 13 与形式化之间是一致的。
2. **三项致命缺陷都出在“元编程产物算谁的”这一点上**：
   - 产物的**公开面**算不算蓝图的一部分（S4-GAP-1）：哈希只看源文本，而公开面由另一个模块的模板决定；
   - 产物的**副作用**算不算函数的契约（S4-GAP-2）：观测切面被宣称“不改变契约”，但 `effects` 本身就是契约；
   - 产物的**实例**按什么共享（S4-GAP-3）：去重键忽略了参数模式这一与类型正交的维度。
   三者的共同修法是：凡由 `@spin` 产生、对外可见的东西，都要以展开后的形态进入哈希、副作用检查与去重键。
3. **契约织入层面**，06 的洋葱序与形式化 §6.1 各说了一半，`old` 快照、不变量与 `raise` 出口这三处需要一张统一的求值全序表（S4-GAP-4 / 5）。
4. **盲测与方法论分卷**：`E0905` 需要一个唯一的 `L_decl` 定义和基于常量折叠的判定（S4-GAP-9）；11 分卷里改变语言规则的条款（S4-GAP-10）应当迁回形式化规范。
5. **建议修复次序**：S4-PATCH-1（与 S5 的增量重编定理一起定稿哈希覆盖面）→ S4-PATCH-3（依赖 S1-PATCH-3 借用绑定、S3-PATCH-1 `Send` 归纳）→ S4-PATCH-2（依赖 S2-PATCH-5 副作用全集定稿）→ 🟠 七项（PATCH-4 / 5 先行，PATCH-6 与 S6-GAP-2 合并修订）→ 🟡 五项。
6. 按路线图约定，本报告**未修改任何规范分卷**。用户确认裁定之后，修复应落在 06 §2 / §3 / §4 / §5、09 §1.1 / §2 / §5、11 §3.2 / §3.3 / §4.1、形式化 §1.1 / §4 / §5.1 / §6.1 / §9，以及 10 §2、12 §2.3 / §5、14 §2 的相关表述。
