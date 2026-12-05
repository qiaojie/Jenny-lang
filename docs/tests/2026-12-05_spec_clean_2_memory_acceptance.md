# 验收报告：T-20261205-spec-clean-2-memory（`Spec-Clean-2`：第二篇 `R06`–`R09` 净版誊写）

- **验收方**：`claude-acceptance`（独立验收线）
- **验收对象**：`orch/T-20261205-spec-clean-2-memory` @ `1a36afa5`（相对 merge-base `b59ddab0`，改动 9 个文件；规范提交 `abae72aa`）
- **交接单**：[`docs/handoff/T-20261205-spec-clean-2-memory.md`](../handoff/T-20261205-spec-clean-2-memory.md)
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-2-memory.md`](../log/tasks/T-20261205-spec-clean-2-memory.md)
- **基线副本**：`/tmp/jenny_orch_export_9JJroE`（merge-base，只读）
- **结论**：**退回返工**（1 处实质改义 + 1 处空洞反例 + 示例改写未披露；均为本单范围内的局部文字修正，无编译器健全性缺陷）

---

## 1. 主控实测事实（直接采用，未重跑）

- `regress --full --with-cli`：46/46 通过（E15 规范审计 178 条；E16 规范语料 run 3093/3093；E16x 交叉校验 3115 条 × 6 遍差异 0）
- `regress --catalog`：一致
- `impact_scan`：可比文件 8112 个，预测清单之外的变化 0 处
- `patch_census` / 新种子 `fuzz` / `formal_check`：按规则未跑（未触及 `compiler/`、`library/`、`formal/`）

实施方日志里的 `regress` 46/46、`--catalog` 314/314 与主控事实一致。

## 2. 验收线自测

### 2.1 单章零债机检（验收 worktree 重跑，工具只读）

| 章 | `--check-file --zero-debt` 退出码 | D1 / D2 / D3 / D3f / D4 / D5 |
| :--- | :---: | :--- |
| `R06` `06_memory_model_and_axioms.md` | 0 | 0 / 0 / 0 / 0 / 0 / 0 |
| `R07` `07_storage_classes.md` | 0 | 0 / 0 / 0 / 0 / 0 / 0 |
| `R08` `08_ownership_and_borrowing.md` | 0 | 0 / 0 / 0 / 0 / 0 / 0 |
| `R09` `09_views_and_origin.md` | 0 | 0 / 0 / 0 / 0 / 0 / 0 |

- 4 章 `~~` 删除线 0 处；回链 `archive/` / `memory/draft/` 0 处；`✅`/`❌` 只出现在 `R06 §4.1` 矩阵与附录 A 核对栏（表格图例，不是代码混写块）。
- 围栏统计：`R08` 2 个 `jenny` 正例 + 16 个 `expect=` 反例；`R09` 1 个正例 + 8 个反例；`R06` 仅 1 个 `text` 块；`R07` 无代码块。
- **覆盖面提醒**：现行 `spec_audit.ts` 的 D1 还不识别 `Rxx §y` / `Cxx §y` 新短代号（第 4 单 `§4.4` 才适配），D1=0 不代表新章跨章引用有效。验收线自写脚本补核：4 章共 416 处 `R06–R09 / R14–R17 / C01–C02 §y` 引用与 13 处 `[§y](./NN_*.md)` 链接式引用，命中目标文件真实标题 **416 + 13 处，失效 0**。

### 2.2 红线逐项核对

| 核查点 | 结果 | 依据 |
| :--- | :---: | :--- |
| `A1`–`A16` 零重编 | ✅ | `R06 §9` 标题序 `A1…A11, A16, A12…A15` 与 `core/00 §11` 完全一致；`A10` `rc_only` 例外保留 |
| `R06 附录 A` `A.0`–`A.6` 零漏行 | ✅ | 行数 5/7/4/7/6/6/6，对照 `D.0`–`D.6` 为 5/7/5/7/6/6/6；`A.2` 少的 1 行是源卷删除线废止行“出借帧固定区间”，其内容已改写为 `A.2` 节首正文（帧地址恒定、`(a′)` 次序保留于 `A.5`） |
| `R06 §10` 规则归属总表 | ✅ | `§10.1` 43 行（源 46 行）；少的 3 行是删除线 / 已退役码行（`E0303`/`E0321`/`E0332`–`E0334` 品牌码、`E0706`、`E0712`），在 `R15` 均为“退役”；`§10.2` 11 行、`§10.3` 19 行与源一致 |
| `R07` 17 行卡片行序 | ✅ | §1–§9、§9.1、§11 每卡 17 行（含表头计 18），§10 外来内存保持源卷 4 行骨架 |
| `R07 §7` `KA`/`KB` 不写反 | ✅ | 第 6 行 `KA`（保活），第 7 行 `KB`（访问登记） |
| `R07 §6` Arena 卡片按 `P-38` Q13 改写 | ✅（有依据） | 源卷 `core/05 §6` 第 6/7/8/15/17 行仍写“整段可写切片禁 `mut` 交出报 `E0325`”；`P-38` 已整案拍板（`Q13=A`）并两步已验收，真值源 `R15` 的 `E0325` 行明写“原整段 `arena(mut) []T` 禁 `mut` 交出规则已随 `P-38` Q13 退役”，`next/04 §4.2`/`§6.6` 已同步。按已拍板结论同步，不算自行择一；实施方已在日志“告知”第 1 条披露 |
| `R07` 第 15 行诊断码增补 | ✅（有依据，未披露） | 新增 `E0226`（§4、§7）、`E0335`（§7）、`W0201`/`E0327`（§8）、`E0211`（§9）、`E0714`（§11，替换“码待定”）；逐码核对 `R15` 登记描述均覆盖对应场景，不是新造归属 |
| `R09 附录 A` 保留 `from` 第二动机 | ✅ | `A.3` 第 2 条保留旧 `B.4` 的 L0/L1/L2 演进与三条非信任原则，并写明与 Arena 脱钩 |
| `R06 §6` 融合 `core/00 §7.1` + `next/02 §5.1`/`§5.2`/`§7.2` | ❌ **§6.2 改义** | 见 §3.1 |
| `R08 §5` 拆清 `core/02:430` | ✅ 拆清，⚠️ 改写未披露 | 15 个源反例逐码对应 16 个 `expect=` 块（源反例 8 拆成 `E0201` + `E0106` 两块），`impl heap Node` 报 `E0105` 与 `R15` `E0516` 行“固有 `impl` 在语法层先报 `E0105`”一致；但有 5 处示例被改写，见 §3.3 |
| `R09 §5.2` 拆清 `core/03:247` | ✅ 拆清，❌ 1 处空洞反例 | 见 §3.2 |
| 跨章链接口径（未落盘章写纯短代号） | ✅ | 4 章无指向 `./01`–`05`、`./10`–`13` 的相对路径 |

### 2.3 五维留出探针

本单是纯规范誊写，不改编译器和语料，五维（本地、成员导入、模块限定、同名异源、配对 `.jni`/`.jn`）没有可变的编译器行为可测，**不适用**。验收线改为对新章反例块做**撤回变异**（删掉反例的关键行，看诊断是否随之消失）和**源示例原样回放**（把源卷混写块中被改写的行原样喂给编译器）。探针源码见附录。

---

## 3. 发现

### 3.1 【退回】`R06 §6.2` 全局 `static` 分流改了语义（本单引入）

- **源卷**：`next/02 §5.2`（裁定 4，L0）表“全局共享 `static`”行：**仅允许** `shared(mode) T`、`FiberLocal<T>` 或 `ThreadLocal<T>`，违者 `E0704` / `E0713`，**“普通标量常量请改用 `const`”**。
- **新章**：`R06 §6.2` 同一行改为“同步基线允许 `ThreadLocal<T>` …… **与编译期常量静态**”，括注弱化为“普通标量常量**优先**使用 `const`”。
- **编译器实测**（待验树与基线副本一致）：`static LIMIT: i64 = 10` 报 `E0704_CROSS_DOMAIN_SEND`，提示“顶层 `static LIMIT` 的类型必须为 `shared(mode) T`、`FiberLocal<T>` 或 `ThreadLocal<T>`（编译期常量请改用 `const`）”。
- **成因**：`core/00`（§1 L25、§4.1 L116/L130、§7.1 L175）与 `core/05`（§5 L123、§9 L207/L217）都写“全局 `static` 限常量或 `shared(mode) T`”，和 `next/02 §5.2` 与编译器矛盾，属**基线既有的跨卷冲突**。实施方合并两处来源时选了 `core/00` 一侧写进 `R06 §6.2`，没有按铁律 1 与体例卡 §4.2 第 3 条登记、请用户裁定，日志还写了“誊写期间未发现新的跨卷实质语义矛盾”。
- **处置**：`R06 §6.2` 必须照 `next/02 §5.2` 原义誊写（与编译器一致）；冲突本身已由验收线登记 **[`G-56`](../ledger/spec_gap_ledger.md)**（待裁定），`R06 §1`/`§4.1`、`R07 §9` 第 1/11 行里照抄的“常量”措辞本轮**不改**，等 `G-56` 裁定后统一处理。
- **修法性质**：局部文字修正（根本：恢复誊写保真），不涉及结构。

### 3.2 【退回】`R09 §5.2.7` 反例是空洞的（本单引入）

- 标题“路径级冻结——覆盖根之下视图指向存储（`E0202`）”。示例把 `val sv = holder.ptr.as_str()` 与 `holder.ptr = null` 都写在 `if holder.ptr != null { … }` 窄化区内。
- **撤回变异**：删掉 `sv` 那行和对 `sv` 的使用，编译器**仍报同一条 `E0202`**，提示“位置 `holder.ptr` 被绑定 `__narrow_0` 冻结”——诊断来自 `R08 §4.3` 的**窄化锁**，不是本节要锁的视图路径冻结。`expect=E0202` 能过，但这块没有测到它声称的规则。
- **非空洞写法实测**：字段改为非空 `ptr: heap String`，不经窄化取 `sv = holder.ptr.as_str()` 后写 `holder.ptr = new heap String.from_str("x")` 再用 `sv`，报 `E0202`，提示“被绑定 `sv` 冻结”；删掉 `sv` 后零诊断。
- 其余 24 个反例块抽查撤回变异，诊断都来自声称的规则（`R08 §5.6` 本来就是窄化锁示例，不算空洞）。

### 3.3 【退回（文档）】`R08 §5` 改写源示例未披露，并绕开了一处规范与编译器的矛盾

把 `core/02 §5` 混写块中被改写的行原样回放（待验树与基线一致）：

| 源示例（`core/02` 行） | 源断言 | 编译器实测 | 新章写法 |
| :--- | :--- | :--- | :--- |
| `val n2: heap Node = p_opt ?? make_node()`（L491） | `heap? T` 空位特例：`p_opt` 置 `null` 后仍 `Alive` | 裸位置报 `E0211`（UniqueMove 需要 `own`）；写成 `(own p_opt) ?? …` 后 `p_opt` 整体 `Moved`，再用报 `E0201` | `p_opt.take() ?? make_node(6)` |
| `val q: String = s_opt ?? ""; use(s_opt)`（L487，反例 9） | `E0201` | `String` 是 `SharedValue`，按三分流走 retain，不报 `E0201`（源示例本身和 `core/01 §6` 第 4 条矛盾） | 改用 `enum` 的 `own` 模式解包后读宿主 |
| `val s: String = vs.get(i)` | `SharedValue` 下标 retain | `get` 现返回 `String ! BoundsError`，报 `E0345` | `vs[0]` |
| `p_opt = null`（窄化区内，反例 10） | `E0202` | `E0202` + `E0345`（窄化后类型为 `heap Node`） | 改写为赋新节点 |
| `Packet.Data(val payload)` | 借用绑定 | 可解析 | 去掉 `val` |

- 第 1 行暴露的是**基线既有的规范与编译器矛盾**：`core/01 §6` 第 4 条明文规定 `x ?? default` 对 `heap? T` / `handle(own)? T` 走“置 `null` 留合法空槽”特例，但编译器只在 `is some(own n)` 消费型模式上实现了这一特例，`??` 上没有。已由验收线登记 **[`G-57`](../ledger/spec_gap_ledger.md)**（待裁定；条文本体在 `core/01`，归 `Spec-Clean-1` 的 `R02 §6`）。
- 其余改写是在修源示例里过时或自相矛盾的地方，方向没问题；但交接单要求“反例块 `expect=` 精准覆盖原规则”，日志却完全没说改了哪些示例，还声称没发现矛盾。返工时须在日志“需留意事项（告知）”里逐条列出这些改写，并引用 `G-56`/`G-57`。

### 3.4 其余措辞增补（核对后接受，提醒披露）

- `R08 §1` 泛型形参判定表补了 `<T: ArenaStorable>`（`next/01` 已有 `ArenaStorable: TrivialCopy`，`TrivialCopy: NonView`，一致）。
- `R08 §4.3` 第 2 条“空位特例”从“`heap? T` 唯一”改为“`heap? T` 与 `handle(own)? T`”（与 `core/01 §6` 第 4 条和本章“`handle(own)? T` 与 `heap? T` 同构”一致）。
- `R06 §6.1` 判定表第 1 行补 `hash_cache` relaxed 原子（出自 `core/01 §3.2` 跨线程前提），第 2 行补 `mut []T`（`P-38`）。
- `R06 §6.1` 泛型约束段把违例码写成“`E0704`（或对应泛型约束错 `E0515`）”，用户手写报 `E0513`。实测 `post<T: Send>(own msg: T)` 喂 `str` 报 `E0515`；`E0513` 与 `R15` 一致。建议返工时把“`E0704`（或 `E0515`）”这种两可写法改成单一结论，或者回到源卷“违反报在实例化点”的不点码写法。

---

## 4. 修法性质判定

| 项 | 性质 | 说明 |
| :--- | :--- | :--- |
| 新建 `R06`–`R09` 净版誊写 | 根本（主体合格） | 结构、编号、零债、红线均达标 |
| `R07 §6` 按 `P-38` Q13 同步 | 根本 | 依据已拍板提案与 `R15` 真值源 |
| `R06 §6.2` `static` 行 | **改义，须撤回** | 见 §3.1 |
| `R09 §5.2.7` | **测试空洞，须替换** | 见 §3.2 |
| `R08 §5` 示例改写 | 方向正确，**须补披露** | 见 §3.3 |

`patch_census`：未触及 `compiler/`，Δ 0。

---

## 需留意事项（告知）

1. **新登记 `G-56`**（基线既有，跨卷冲突）：`core/00`/`core/05` 写“全局 `static` 限常量或 `shared(mode) T`”，与 `next/02 §5.2`（裁定 4）及编译器（`static` 标量报 `E0704`，提示改用 `const`）矛盾；`R06 §1`/`§4.1`、`R07 §9` 照抄了“常量”措辞，待用户裁定后统一。
2. **新登记 `G-57`**（基线既有，规范与编译器不一致）：`core/01 §6` 第 4 条与 `core/02 §5` 示例规定 `heap? T ?? default` 让宿主置 `null` 后仍 `Alive`，编译器裸位置报 `E0211`，写 `own` 则整体 `Moved`；只有 `is some(own n)` 实现了空位特例。归 `Spec-Clean-1`（`R02 §6`）誊写时一并处理。
3. **门禁覆盖面**：现行 `spec_audit.ts` 的 D1 不识别 `Rxx §y` 新短代号，第 4 单完成 `§4.4` 适配前，新章跨章引用只能靠人工或脚本核对（本轮补核 429 处，失效 0）。`--zero-debt` 也不查反例诊断是否来自声称的规则（`R09 §5.2.7` 即一例）。
4. **`R07 §6` 按 `P-38` Q13 同步**有依据；顺带发现 `next/04` 自身 L92 仍留旧的“整段可写切片禁 `mut` 交出报 `E0325`”，和同卷 L596/L701 矛盾。该卷将在第 4 单退役，本轮不登记。

## 流程摩擦

无。

---

## 附录：探针源码（`/tmp/acc_sc2/`，已删除）

```text
// P1 源 core/02 L491 原样回放（期望源断言：零诊断、p_opt 仍 Alive）→ 实得 E0211
struct Node { value: i64 }
fn make_node() -> heap Node { return new heap Node { value: 1 } }
fn ok() -> i64 {
    var p_opt: heap? Node = make_node()
    val n2: heap Node = p_opt ?? make_node()
    return n2.value
}

// P2 显式 own 版本 → 实得 E0201（p_opt 已移交）
    val n2: heap Node = (own p_opt) ?? make_node()
    val alive: bool = p_opt == null

// P3 static 标量常量 → 实得 E0704（编译期常量请改用 const）
static LIMIT: i64 = 10
fn f() -> i64 { return LIMIT }

// P4 R09 §5.2.7 撤回变异（删去 sv）→ 仍得 E0202（__narrow_0 冻结）
struct BoxHolder { ptr: heap? String, }
fn bad_path_freeze() -> i64 {
    var holder: BoxHolder = BoxHolder { ptr: new heap String.from_str("hi") }
    if holder.ptr != null {
        holder.ptr = null
        return 0
    }
    return 0
}

// P5 非空洞路径冻结写法 → E0202（被绑定 sv 冻结）；删去 sv 行与使用后零诊断
struct BoxHolder { ptr: heap String, }
fn bad_path_freeze() -> i64 {
    var holder: BoxHolder = BoxHolder { ptr: new heap String.from_str("hi") }
    val sv: str = holder.ptr.as_str()
    holder.ptr = new heap String.from_str("x")
    return sv.len()
}

// P6 泛型 Send 约束实例化违例 → E0515（报的是 T: NonView 约束）
fn post<T: Send>(own msg: T) -> void {}
fn f() -> void { val s: str = "abc"; post(s) }
```

P1–P5 在基线副本 `/tmp/jenny_orch_export_9JJroE` 上回放，结果与待验树逐条一致（P1 `E0211`、P2 `E0201`、P3 `E0704`、P4/P5 `E0202`）。
