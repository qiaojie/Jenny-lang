# 任务日志：T-20261206-p02v3-and-p39-proposals

> **任务**：起草自定义容器扩展底座提案 `P-39 v1`，并对 C FFI 与域际边界提案 `P-02` 做全量规范对齐复盘与升级至 `v3`
> **分支与提交**：`develop`（首轮提案 `c907221c`，独立评审 `2fac4229`，首轮修订 `9407bd34`，定点复核 `23dbe008`，最终定稿与整案拍板 `a92a9894`，分阶段落地排期计划 `55072b1c`）
> **状态**：✅ **已完成闭环**——`P-02 v3.2`（`P02-Q1`～`Q15` 含 `R-1`～`R-5`、`R-2b=A`、`R-2c=(a)`）与 `P-39 v1.2`（`P39-Q1`～`Q7`）均已完成定点复核修订并经用户整案拍板定案，待对应阶段分步实施落地
> **台账**：本单为规范提案起草与修订（拍板前不改现行规范、真值源或编译器实现）；基线探针与修订实测发现的 3 项既有编译器缺陷已正式登记进 [`docs/ledger/compiler.md`](../../ledger/compiler.md)：`D385`（🟡 Minor，`FFI-P6` `--allow-vnext` 下 `raw Node` 成员访问 `p.x` 零诊断穿透，`S4.1a` 关闭）、`D386`（🔴 Major，用户 `const N` 泛型结构体实例方法在 `borrow_cfg/types.ts` `selectMethodSig` 未绑 `const N` 返回 `null` 致全量漏检 `mut self`/`own self`/`FlowImpl`，`jrt` 报 `[STALE_REF]`/`[READ_MOVED]`，须在 `C99-0` 及 `P39-1` 前清零）、`D387`（🟡 Minor，返回 `mut []T` 的函数带 `ensures` 时退出契约作用域提前弹出独占借用标签误报 `EXCLUSIVE_VIOLATION`）

---

## 1. 交付清单

| 文件 | 性质 | 变更说明 |
| :--- | :--- | :--- |
| [`docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md`](../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) | 新建（`P-39 v1`） | 补齐自定义容器扩展三块正交原语：`InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove` 前缀连续内联缓冲）、`into_iterate(own self)` 消费迭代协议（协同 `P-23`）、`Phantom<T>` 零字节全谓词穿透标记（协同 `P-02`，借既有 `E0213` 自动封死未登记裸内存藏匿 `gc` 引用）；列 `P39-Q1`～`Q7` |
| [`docs/design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md`](../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) | 修订（`P-02 v2 → v3`） | 对齐 `R01`–`R17` 净版规范升级：合并 `ptr<T>` 入 `RawPtr<T>`/`RawMutPtr<T>`，全文切至 `mask [Unsafe]`，拆分 `FfiLoan(root)` 与无源外源句柄指针，新增 `std.ffi.{borrow_slice, drop_in_place}` + `Unsafe` 门禁下的 `@safe_send`/`@safe_sync` 让 C 对象零 `@builtin` 融入内存模型，补齐 `CStr`/`WCStr`/`WCString`、`c_*` 透明别名、`extern struct`、`extern("C") fn` 异源线程隔离 `E0609`、SOP 四张零空白格微矩阵与 `jrt` `ForeignShadowArena` 预言机；列 `P02-Q1`～`Q13` 与附录 A 16 项对账 |
| [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) | 修改 | 登记 `P-39` 行（活跃提案 19 份 / 总计 39 份），同步刷新 `P-02` 行至 `v3` |
| [`docs/plan/todo.md`](../../plan/todo.md) | 修改 | 在 §5 文档线登记 `P-02 v3.1` 与 `P-39 v1.1` 待定点复核及新登基线台账 `D385`～`D387` |
| [`docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md) | 新建（`55072b1c`） | 按用户确认节奏制定 `P-02 v3.2` 与 `P-39 v1.2` 分阶段落地排期：`Slice C` 后、`C99-0` 前先清零 🔴 `D381` + 🔴 `D386`（顺带 `D387`），`M0.2.3` C99 v1 准出后在 `v0.3` 入口 `M0.3.1` 按 `FFI-1`～`4` + `P39-1`～`2` 共 6 切片集中落地，并同步 `roadmap_v0.3.md`、`next_full_implementation_plan.md`、`todo.md` 与 `MEMORY.md` §1 |
| [`docs/ledger/compiler.md`](../../ledger/compiler.md) | 修改（`9407bd34`） | 核对当前最大号（`D384`）后新增 `D385`（`FFI-P6`）、`D386`（`const N` 实例方法漏检 🔴 Major）与 `D387`（`ensures` + `mut []T` 提前弹标签 🟡 Minor） |

### 1.2 第二轮：独立评审（`2fac4229`）处置与用户 `R-1`～`R-6` 裁定闭环（`9407bd34`）

- **用户裁定（2026-12-06）**：`R-1`～`R-6` 全部按推荐方案（`A`）定稿：
  1. `R-1 = A`：`raw` 内层统一为 `NonView`（外加 `void` 与 `@repr(C) extern struct`；未加括号源码 `raw U?` 复用 `W0304` 告警），打通 `ptr<T>` 合并、C 多级指针 `raw(mut) raw? T` 与 `P-39` `RawVec<T: NonView>`；
  2. `R-2 = A`：块级词法 `mask [Unsafe] { ... }` 强制（块外报 `E0611_UNMASKED_UNSAFE_OP`，不设函数头 `mask [Unsafe]`）+ 包授权核验（`E0204`），并在 `P-02` §10.3 写出 `R04 §5.2/§5.3` 逐句修订文本；
  3. `R-3 = A`：`CStr`/`WCStr` 改为持私有只读切片 `[]u8`/`[]u16`（结构归纳天然 `IsView = true`），`.as_ptr` 去函数头 `mask` 改为调用方 `mask [Unsafe]` 块内取址；`FfiLoan` 诚实定位为直接求值链防呆检查 + `jrt` 动态校验；
  4. `R-4 = A`：`bool` 移出 `FfiSafe`（保全位模式合法），`FfiSafe([N]U) ⇔ FfiSafe(U)` 定为无位置依赖纯谓词，“FFI 函数形参/返回禁按值写 `[N]U`”独立为签名形态检查（含泛型代入后复查）；
  5. `R-5 = A`：`std.ffi.ptr_write_own` / `ptr_read_own` 增加 `¬MayContainStrongGc(T)` 硬门禁（`E0613`）+ `jrt` `[FFI_UNTRACED_GC_REF]`，与 `Phantom<T: NonView>` 容器级 `E0213` 构成双层防线；
  6. `R-6 = A`：`InlineBuf` 拆分为 `push`/`insert -> void`（满容报 `BAD_LENGTH` 防无声丢元素）与复用 `SlotPut<T>` 的 `try_push`/`try_insert`（先查下标越界再判满容）。
- **逐项对账表**：已分别写入 `P-02 v3.1` 附录 C（覆盖 `B-1`、`B-2`、`M-1`～`M-5`、`Minor 1`～`6`）与 `P-39 v1.1` 附录 B（覆盖 `M-1`～`M-3`、`Minor 1`～`4`，其中 §3.1.3 结构体版 `SmallVec` 经同构 `heap i64` 探针实测 `check` 0 诊断、`run` pass、活跃切片期修改报 `E0202`）。

### 1.3 第三轮：定点复核（`23dbe008`）尾项修订与用户整案拍板落锤（`a92a9894`）

- **`R-2b` / `R-2c` 评估与整案拍板（2026-12-06）**：
  1. **`R-2b = A`（`P02-Q14`）**：新增声明属性 **`@unsafe_api("前置条件说明")`**（登记入 `R16`，所在包须含 `"Unsafe"` 否则 `E0612`，直接调用受 `E0611` 约束，体内不安全操作仍须写块级 `mask`），并补齐三条红队边界细则：① 严禁退化为普通函数值防间接调用绕过（`E0611`）；② 仅限自由 `fn` 与固有 `impl` 方法，禁 `trait` 方法（`E0112`）；③ 允许返回满足 `roots ⊆ Legal(ret)` 的 `FfiLoan`（经 `FlowImpl.ffiLoanRet` 移交调用方 `mask` 块，被调栈局部根仍报 `E0207`）——零白盒内建特判闭合 `CString`/`CStr`/`WCString`/`WCStr.as_ptr` 与 `std.ffi`（`D.2`）；
  2. **`R-2c = (a)`（`P02-Q15`）**：保留 `R14` `FnHeader` 的通用 `MaskClause` 产生式（供 `C01 §8.2` `mask [Lock]` 等使用），仅语义层拒绝函数头出现 `Unsafe`（报 `E0611`）；
  3. **全通道强 `gc` 裸内存门禁（`D.3` + `P-39 C.2 #1`）**：将 `¬MayContainStrongGc(T)`（`E0613`）统一覆盖 `std.ffi` 全部 **6 个**裸槽/裸切片原语（`ptr_write_own`、`ptr_read_own`、`slice_from`、`mut_slice_from`、`borrow_slice`、`borrow_mut_slice`），`jrt` `[FFI_UNTRACED_GC_REF]` 同步覆盖经视图写入；
  4. **其余尾项与整案定案**：补入 `R15` `E0304`/`E0305` 的 `raw` 例外说明（`D.4 #2`）；将 `P-39` §3.1.3 `SmallVec.push` 的恒真契约替换为经实测通过的 `ensures self.len() >= 1`（`P-39 C.2 #2`）；将 `P02-Q1`～`Q15` 与 `P39-Q1`～`Q7` 全项标记为已拍板，分别在 `P-02 v3.2` 附录 E 与 `P-39 v1.2` 附录 D 封存对账。

---

## 2. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 基线探针实测（容器扩展 7 组 + FFI 6 组） | `node compiler/src/jenny.ts check / run`（临时探针） | 实测验证用户容器 `FlowImpl` 视图返回已平权、`[8](i64?)` 体积 `128B` vs `[8]i64` `64B`、`for own` 报 `E0345`、`raw(mut)` 解析报 `E0105`、`--allow-vnext` 下 `raw Node` 成员访问静默放行（`FFI-P6`） |
| 四大机读真值源门禁 | `cd compiler && node src/jenny.ts {grammar,diag,attr,builtin}-check` | 全部退出码 `0`（零漂移） |
| 规范审计 | `node compiler/tools/spec_audit.ts` | 退出码 `0` |
| 全仓核心文档链接审计 | `node compiler/tools/docs_audit.ts --all` | 退出码 `0`（核心文档 239 文件失效链接 `0` 个） |

---

## 3. 下一步

- 按已落盘的 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md) 执行：① 当前继续推进 `Slice C-2`～`C-4` $\rightarrow$ `C99-0` 前红牌清零单（关 🔴 `D381` + 🔴 `D386` + 🟡 `D387`） $\rightarrow$ `M0.2.3` C99 v1，并行推进 `Orch-Std-4` Pilot $\rightarrow$ `Wave 1A`；② 在 `v0.3` 入口 `M0.3.1` 按 `FFI-1`～`4` + `P39-1`～`2` 六切片集中落地并升格 `C02 → R18`（按宪章铁律 10，本地 `develop` 提交未推送远端）。
