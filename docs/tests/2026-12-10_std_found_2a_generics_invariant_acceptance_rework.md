# `T-20261210-std-found-2a-generics-invariant` 返工复核报告（第 1 轮返工）

- **验收线**：`claude-acceptance`（编排批次 `B-20261210-std-found-2`，返工复核）
- **验收对象**：`9433f7ed`（相对 merge-base `93d8445c` 改动 85 个文件，含首轮验收入库的报告与探针）；返工代码提交 `9d3027ca`；验收 worktree 起点 `812b8639` = `9433f7ed` + 主控登记 fuzz 种子
- **首轮报告**：[`2026-12-10_std_found_2a_generics_invariant_acceptance.md`](./2026-12-10_std_found_2a_generics_invariant_acceptance.md)（退回返工，返工清单 3 条）
- **留出探针**：沿用首轮 [`2026-12-10_std_found_2a_generics_invariant_probes/`](./2026-12-10_std_found_2a_generics_invariant_probes/)，复核轮未新增格，只改 README 中 H15 的期望说明
- **用户裁定**：`Q1 = A`（`jrt` 与 C99 默认只跑入口模块自身蓝图测试，保留全依赖开关），返工未改动这部分口径
- **结论**：**已验收**

---

## 1. 门禁事实（主控实测，照录不重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | ✅ 50 / 50（复用 `PREFLIGHT` 在 `8b7a1303` 的实测；`E16x --full` 本次实跑通过：3230 条 × 5 遍 + CLI 壳 16 条差异 0，50.4 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 98 / F 41 / T 5 / R 214 / W 161 / K 32（+1） / G 13`，与首轮相同（返工没有新增补丁标记） |
| `impact_scan` | 可比文件 8943 个；预测清单之外的变化 **0** 处 |
| 新种子 `fuzz` | 种子 `855662003`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `855662004`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`） |
| 关键分项 | `E19` tsc 0 错误；`E23` / `E24` 健全性 0/0；`E43` 0 违规；`E49` 15/15（`T15` 套件扩为 17 项）；`E50` runtime 75 + GCC 通过 |

### 1.1 实施方数字核对

| 实施方自报 | 核对 |
| :-- | :-- |
| `std_found_2a_tests` 17/17 | 验收副本实跑 **17 / 17**（ASan + UBSan） |
| 探针 `pkg5` 两端 −9496 | 验收副本 `run_probes.sh` 实测 `jrt=pass:-9496 | c99=0:-9496` |
| `patch_census` `S=98 F=41 T=5 R=214 W=161 K=32(+1) G=13` | 与主控事实一致 |
| `regress` 50/50、`impact_scan` 预期外 0 | 与主控事实一致 |
| 撤回变异 `M8` 变红 | 验收线独立重做同一刀（MR1），确认变红 |

---

## 2. 返工改动审阅（相对首轮验收提交 `004608ad`，代码只动 3 个源文件）

| 返工条目 | 改动 | 判定 |
| :-- | :-- | :-- |
| 1. C99 `invariant` 判定不再按裸函数名回退 | 中立层 `sema/type_subst.ts` 新增 `lookupMethodBlueprintDecl`：有宿主时只按 `宿主.方法名` 查，没有宿主时返回空；`c99/emit_stmt.ts#emitMonoFnDef` 与 `js/gen.ts#emitFn` 都改调它。`gen.ts` 自由函数仍按原来的 `contracts.get(dn)`，行为不变 | **根本**。“按什么键取蓝图声明”现在只有一个函数，两端共用，与首轮建议一致；`std_found_2a_tests` 新增常驻双端回归 `D418_private_method_no_bare_name_blueprint_collision` |
| 2. `Q1=A` 非入口模块条数锁 | `std_found_2a_tests` 新增 `D416_Q1A_pkg_non_entry_module_entry_only_parity`：`jenny test demo6.jni` 两端各 2 条、`jenny test sub/mod.jni` 两端各只跑 `sub twice` 1 条 | 测试锁到位；两处入口判定仍是两份计算，首轮已说明不强制合并 |
| 3. 文档台账 | 交接单追加 `## 完成情况汇总（返工）`；`D418` 状态轨迹只追加一行；任务日志补返工记录 | 只追加，合规 |

C99 契约查找（`collectFnContracts`）本身的裸名回退没有动，仍归首轮登记的 `D443`，与首轮约定一致。

---

## 3. 撤回变异（复核轮新增 2 刀；首轮 5 刀见首轮报告 §3；`/tmp/rw2a` 副本，测完还原并与 `git archive` 比对一致）

| 刀 | 撤回内容 | 变红实测 |
| :-- | :-- | :-- |
| MR1 | `lookupMethodBlueprintDecl` 恢复裸名回退（查不到 `宿主.方法名` 时再查 `方法名`） | `std_found_2a_tests` **16/17**，`D418_private_method_no_bare_name_blueprint_collision` 变红 |
| MR2 | `jenny_cli.ts#cmdRun` 不再把 `testEntryFiles` 传给 `jrt`（`jrt` 退回全依赖收集） | `std_found_2a_tests` **15/17**，`D416_jni_test_helper_struct_and_entry_only_default` 与新增 `D416_Q1A_pkg_non_entry_module_entry_only_parity` 变红 |

---

## 4. 五维留出探针复跑（`run_probes.sh`，与首轮同一批探针）

| 编号 | 首轮 | 复核轮 |
| :-- | :-- | :-- |
| H01、H01b、H03～H14、H16 | 符合预期 | 逐行复跑，返回值与首轮完全相同，两端一致 |
| H02 / H08 的 C99 列 | 分别归 `D443` / `D445`（基线既有） | 未变，仍开放 |
| **H15** `pkg5_d418_c99_private_method_regression` | ❌ jrt −9496 / C99 `CONTRACT_VIOLATION` | ✅ **jrt −9496 / C99 −9496**，与 merge-base 基线一致 |
| `D443`～`D446` 复现探针 | 基线既有、范围外 | 现象不变，仍开放 |

---

## 5. 修法性质（汇总）

8 项主体修复（`D414`～`D418`、`D421`、`D440`～`D442`）与 `T21` 退役均判 **根本**，依据见首轮报告 §2；返工条目 1 也是根本修法，`TEMP(T` 仍为 0。本单没有新增临时措施。

---

## 6. 结论与台账收尾

**结论：已验收。**

- `D414`、`D415`、`D416`、`D417`、`D418`、`D421`、`D440`、`D441`、`D442`：总览表状态改为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**”
- `T21`：临时措施表状态列末尾追加“→ **已验收（根本，报告 2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md）**”
- 提案：交接单写明“落地的提案：无”，不动提案状态
- `docs/plan/todo.md`：没有本单专属的 `- [ ]` 待办行（第 39 行是标准库地基清障的总条目，包含后续多个切片），不勾选

---

## 需留意事项（告知）

1. **首轮登记的 `D443`～`D446` 仍开放**（基线既有、范围外，不计入本单）：`D443` C99 契约按裸函数名跨模块串挂（与本单返工同源，但本单只修了 `invariant` 判定）、`D444` 类型实参位具体关联投影误拒 `E0347`、`D445` C99 `Vec<T.U>.push(x.to_u())` 报 `EXT_OPAQUE_UNSUPPORTED`、`D446` 单文件 `import std.*` 后固有 `impl` 误报 `E0513`。
2. **32 位覆盖面**：本机 arm64 没有 32 位 C 头文件，`--target-bits=32` 只核到 C99 生成代码（`isize.MAX` → `INT32_MAX`、`BITS` → `32u`），没有实跑 32 位二进制。
3. **入口判定仍是两份计算**：`entryFilePathsOf`（`jrt` 侧）与 `check_file.ts` 的 `entryBlueprintFiles`（C99 侧）现在有入口与非入口两条常驻测试锁住等价，但没有合并成一处定义；以后改其中一处时要同步。

## 流程摩擦

无（首轮已报的 `jenny run` 不输出返回值一项不重复上报）。
