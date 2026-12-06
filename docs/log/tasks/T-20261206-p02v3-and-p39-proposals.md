# 任务日志：T-20261206-p02v3-and-p39-proposals

> **任务**：起草自定义容器扩展底座提案 `P-39 v1`，并对 C FFI 与域际边界提案 `P-02` 做全量规范对齐复盘与升级至 `v3`
> **分支与提交**：`develop`（提案提交 `c907221c`）
> **状态**：📋 提案初稿与 `v3` 修订已落盘，待独立评审与用户拍板
> **台账**：本单为规范提案起草与修订（拍板前不改现行规范、真值源或编译器实现）；基线实测检出的 `--allow-vnext` 下 `p: raw Node` 静默脱壳隐患（`FFI-P6`）已写入 `P-02 v3` §1.2 / §3.3 锁死为 `S4.1a` 必关门禁（当前默认模式由 `E0109` 门禁阻断，不构成现行 `v0.2` 运行违例）

---

## 1. 交付清单

| 文件 | 性质 | 变更说明 |
| :--- | :--- | :--- |
| [`docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md`](../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) | 新建（`P-39 v1`） | 补齐自定义容器扩展三块正交原语：`InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove` 前缀连续内联缓冲）、`into_iterate(own self)` 消费迭代协议（协同 `P-23`）、`Phantom<T>` 零字节全谓词穿透标记（协同 `P-02`，借既有 `E0213` 自动封死未登记裸内存藏匿 `gc` 引用）；列 `P39-Q1`～`Q7` |
| [`docs/design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md`](../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) | 修订（`P-02 v2 → v3`） | 对齐 `R01`–`R17` 净版规范升级：合并 `ptr<T>` 入 `RawPtr<T>`/`RawMutPtr<T>`，全文切至 `mask [Unsafe]`，拆分 `FfiLoan(root)` 与无源外源句柄指针，新增 `std.ffi.{borrow_slice, drop_in_place}` + `Unsafe` 门禁下的 `@safe_send`/`@safe_sync` 让 C 对象零 `@builtin` 融入内存模型，补齐 `CStr`/`WCStr`/`WCString`、`c_*` 透明别名、`extern struct`、`extern("C") fn` 异源线程隔离 `E0609`、SOP 四张零空白格微矩阵与 `jrt` `ForeignShadowArena` 预言机；列 `P02-Q1`～`Q13` 与附录 A 16 项对账 |
| [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) | 修改 | 登记 `P-39` 行（活跃提案 19 份 / 总计 39 份），同步刷新 `P-02` 行至 `v3` |
| [`docs/plan/todo.md`](../../plan/todo.md) | 修改 | 在 §5 文档线登记 `P-02 v3` 与 `P-39 v1` 待评审与待拍板项 |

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

- 等待对 `P-02 v3`（`P02-Q1`～`Q13`）与 `P-39 v1`（`P39-Q1`～`Q7`）进行独立评审与拍板（按宪章铁律 10，本地 `develop` 提交未推送远端）。
