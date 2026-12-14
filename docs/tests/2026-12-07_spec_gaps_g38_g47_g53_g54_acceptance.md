# 独立验收报告：T-20261207-spec-gaps-g38-g47-g53-g54（G-38 / G-47 / G-53 / G-54 规范缺口同批落地）

> **验收线**：`claude-acceptance`（手动验收，2026-12-07）
> **验收对象**：`develop` `cd84e9f8`（实现提交 `5cc386f1` + 任务日志 `cd84e9f8`）；基准 `928f1142`（导出副本取 `62824177`，两者只差一份 `docs/log/tasks/` 任务日志，对编译器、语料、规范零影响）
> **实施方**：`agy-code`
> **结论**：**退回返工**（2 项必改 + 1 项文档修正；`G-38`、`G-54` 分项核对通过）
> **留出探针**：[`2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_probes/run_probes.mjs)

---

## 0. 用户裁定核对

- 仓库内没有“用户 2026-12-07 拍板 4 项均取方案 A”的原始记录，只有实施方的转述。验收线当面向用户确认：**用户确认 4 项全部按方案 A 拍板**（2026-12-07）。
- 验收中发现 `G-53` 的 `arena str` 调 `get_mut()` 口径存在新的规范—编译器矛盾（见 §4 F2），按铁律 1 呈报用户：**用户 2026-12-07 裁定统一报 `E0323`**（任意位置；编译器位置调用前缀路径先判 `arena str`，`E0324-N16` 改为 `E0323` 语料，`R08 §3.5`、`R15` `E0323`/`E0324` 两行同步）。

## 1. 导出副本门禁实测

| 项 | 命令（导出副本 `/tmp/jenny_acc_g38_head`） | 实测结果 |
| :--- | :--- | :--- |
| 全量回归（常规单档，未触及 `E16X_FULL_TRIGGERS`） | `node compiler/tools/regress.ts --full --fast` | **48 / 48 通过** + `E16x` ✅（3189 条 × 2 遍 + CLI 壳 16 条，差异 0），总耗时 290.4 秒；`E16` run **3167 / 3167**，`E20` **200 passed**，`E23`/`E24` 健全性缺陷 0 / 0，`E34` 被接受单元 capability 跳过 0 |
| 回测清单覆盖 | `node compiler/tools/regress.ts --catalog` | 出处 314 个 ID，清单 314 个，一致 |
| 补丁普查 | `python3 docs/tests/patch_census.py <head>/compiler <base>/compiler` | 合计 `S=78 F=29 T=5 R=242(+2) W=123 K=47 G=12`；唯一增量 `decl_rules.ts` R `10(+2)`：两条新注释引用规范卷号 `R03 §1.1`、`R05 §2.1`，被 R 列“验收轮次标记”规则误计，不是补丁标记（见 §8 流程摩擦） |
| 全仓诊断影响面 | `node compiler/tools/impact_scan.ts <base> <head>` | 可比 8476 个文件全部相同；新增拒绝 0、新增接受 0、其他诊断变化 0；只在当前有 23 个（即本单新增语料） |
| 新种子差分模糊 | `node compiler/tools/fuzz.ts --n 3000 --seed 20280038 --show 0` | 变异体 2028；接受 284（干净 205，未验证 79），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0；R5b 不可达语句变多 0。种子已登记 `fuzz_seeds.json` |
| 提交前查漏 | `node tools/preflight.ts --task T-20261207-spec-gaps-g38-g47-g53-g54 --base develop`（`git clone --shared` 临时克隆，`develop` 置于 `928f1142`） | 1 ✅ 四大真值源零漂移；**2 ❌ 缺交接单 `docs/handoff/T-20261207-spec-gaps-g38-g47-g53-g54.md`**；3 ✅；4 ✅；5 ✅；6 ✅（任务日志无 `impact-predict` 块，按全空预测比对，诊断变化 0）；7 ✅；8 ✅；9 SKIP（未触及 `formal/`） |
| 形式化门禁 | — | 未跑（未触及 `formal/` 触发路径） |

实施日志所报 `E16` 3167/3167、`E20` 200/200、`regress --catalog` 314/314、四大 `*-check` 全 0 与验收实测一致。

## 2. 撤回变异（导出副本 `/tmp/jenny_acc_g38_mut`，测完删除）

| 刀 | 撤回内容（`decl_rules.ts`） | 实测 |
| :--- | :--- | :--- |
| M1 | `checkTraitImpl` 的 `!declaredAssoc.has(m.name)` 判断改 `false` | `E0511-N8`、`E0511-N9` 变红（缺 `E0511`），其余 `E0511` 语料不变 |
| M2 | `checkBlueprintAssertError` 的“变体不存在”判断改 `false` | `E0339-N215`、`E0339-N216` 变红；`exec_tests.ts` `G-47` 旁证断言变红（实得 `[E0345, E0339]`，期望 `[E0339, E0345, E0339]`） |
| M3 | “多余路径段”判断改 `false` | `E0339-N217` 变红 |
| M4 | “目标错误不在返回错误域”判断改 `false` | `E0345-N444` 变红 |
| M5 | 操作数别名展开 `expandTypeAlias(dc, headTn)` 去掉 | 正例 `E0345-P126` 变红（多 `E0345`） |

5 刀全部准确变红，新增规则都有语料锁住。

## 3. 五维留出探针（94 格，`node run_probes.mjs <副本根>`）

**待验副本：符合 81 / 不符 4 / 观察 9；基线副本：符合 42 / 不符 43 / 观察 9**（G-38 / G-47 的新增拒绝在基线上全部零诊断漏放，先红后绿属实）。

| 组 | 维度覆盖 | 结果 |
| :--- | :--- | :--- |
| `A01`–`A17`（G-38） | ① 泛型 `impl<T>`、两条额外绑定各报一次、两关联类型正例可执行、内建 trait `impl Eq` 多写绑定、泛型 trait；② 成员导入 `import case.t.{Gt}`；③ 模块限定 `impl t.Gt` 正反例；④ 额外绑定名与结构体 / 方法同名、`impl<Item>` 形参与关联类型同名正例、两个 trait 不串名；⑤ 只在 `.jni` 写、只在 `.jn` 写（原 `D258` 探针 `X02` 同构，现报 `E0511`）、`delegate` 门禁 | 全部符合。`A06` 第二条 `E0511` 来自既有 `D223`（泛型 trait `impl` 签名误拒，`A06b` 去掉额外绑定后基线同样报），与本单无关 |
| `B01`–`B63`（G-47） | ① `AnyError.X`、单错误域写 `err(AnyError)`、普通 `enum` / 别名到 `struct` / 标量作操作数、`void ! E`、二级别名、联合域内外、联合含 `AnyError`、`T!`、泛型调用左侧、值断言不受影响、未声明名不级联、三条非法断言各报一次；②③ 跨模块限定 `sub.SubErr.*`、成员导入 `{SubErr}`、跨模块别名 `type SE = sub.SubErr`（正例均 `run` pass）；④ 错误类型与另一错误的变体同名 / 改名成对 | **不符 3 格：`B06` `5 => err(MyErr)`、`B60` `true => err(MyErr)`、`B61` `"s" => err(MyErr)` 零诊断**（应报 `E0345`，见 F1）；`B62` `ok_only() + 1 => err(MyErr)` 正确报 `E0345` |
| `C01`–`C28`（G-53） | 只读 / 可写 Arena、切片下标前缀、类型别名指针、结构体字段指针、`get_opt`、未知方法、句柄 `get` / `weak`、`mut self` 接收者、值位置 `get_mut` | **不符 1 格：`C28` `arena str` 位置调用前缀 `s.get_mut()?[0] = 65` 实报 `E0324`**，按用户裁定应为 `E0323`（见 F2）；`C06`/`C23`/`C24` 值位置、语句、实参位置实报 `E0323` |
| `D01`–`D13`（G-54） | `impl<T> mut []T`、`impl []i64`、本包 trait `impl Tr for mut []i64` 正例、`impl Vec<i64>` 报 `E0513`；经类型别名写固有 `impl` | 符合；**观察 9 格（`D04`–`D09`、`D11`–`D13`）：经类型别名写固有 `impl` 零诊断，调用时 `jrt` 报 `illtyped`**，基线 1:1 复现，新登记 `D396`（见 §5） |

## 4. 发现

### F1（必改，本单范围内漏路径）：`=> err(...)` 左侧为字面量时漏报 `E0345`

- **现象**：`.jni` 测试区 `5 => err(MyErr)`、`true => err(MyErr)`、`"s" => err(MyErr)` 零诊断；`R05 §2.1` 第 3 条规定“左侧 `<expr>` 的静态类型不是可失败结果 `T ! E_ret` 报 `E0345`”，实施日志也声称覆盖“左侧不可失败”。
- **根因**：`synth.ts:957` 对 `LiteralExpr` 返回 `null`，`checkBlueprintAssertError` 遇 `lt === null` 直接返回（失败放行）。
- **影响**：运行期 `jrt` 仍判 `fail`，不涉及健全性；属于本单声称覆盖范围内的局部漏路径。
- **修法建议**：左侧为字面量时按自然型（`R01 §1.1` 规则二，`G-41`）定型后照常判，或直接按“不可失败”报 `E0345`；补反例语料（整数 / 布尔 / 字符串字面量各一条）。

### F2（必改，用户已裁定）：`arena str` 调 `get_mut()` 的诊断码规范与编译器矛盾

- **现象**：本单把 `R08 §3.5` 第 3 条和 `R15` `E0324` 行写成“只读 `arena str` 调 `get_mut()` 报 `E0324`”，依据只有 `E0324-N16`（位置调用前缀 `s.get_mut()?[0] = 65`）。实测编译器在值位置（`C06`）、表达式语句（`C23`）、实参（`C24`）都报 **`E0323`**（`arena_typing.ts:391` 专门的报错“`arena str` 恒只读，不支持 `.get_mut()`”）；只有位置调用前缀路径 `arenaPlaceCallType`（`arena_typing.ts:256`）因先判 `!isArenaMut`、提前报 `E0324`，其后的 `E0323` 分支（`:268`）对 `arena str` 走不到。`G-53` 原台账记录的也是“`arena str` 调 `.get_mut()?` 报 `E0323`”。规范现在与编译器多数路径相反。
- **用户裁定（2026-12-07）**：统一报 `E0323`。
- **返工内容**：`arenaPlaceCallType` 先判 `isArenaStr` 再判只读（约 3 行）；`E0324-N16` 改为 `E0323` 语料（改号或改期望，按语料命名规则）；`R08 §3.5` 第 3 条删去“`arena str`”并写明 `arena str` 调 `get_mut()` 任意位置报 `E0323`；`R15` `E0324` 行删去 `arena str` 与 `.get_mut()?` 的组合、`E0323` 行补“`arena str` 调 `.get_mut()`（任意位置）”，跑 `diag-sync`。

### F3（文档修正）：任务日志与三件套

- 任务日志写“实现提交 `35d65ae5`”，仓库无此对象，实际为 `5cc386f1`（`cd84e9f8` 提交主题同样写错）。
- 任务日志缺 ```json impact-predict``` 块（`preflight` 第 6 项按全空预测比对；本单诊断变化确为 0，不影响结论）。
- 缺交接单，`preflight` 第 2 项失败。验收线已新建 [`docs/handoff/T-20261207-spec-gaps-g38-g47-g53-g54.md`](../handoff/T-20261207-spec-gaps-g38-g47-g53-g54.md) 承载返工清单，返工完成后在文末写“完成情况汇总”。

### 告知（不必改）

- `R08 §3.5` 第 3 条改写后，Arena 侧“经 `.get()?` 作 `mut self` 接收者”（`p.get()?.bump()`）不再出现在本条；`R11 §4.2` 第 1 条已写明报 `E0106`，与编译器一致（`C03`、`C20`），不构成缺口。返工改 `R08 §3.5` 时可顺手补一句交叉引用。

## 5. 新登记台账（范围外，基线既有）

- **[`D396`](../ledger/compiler.md#d396)（🔴 Major，类型健全性）**：经类型别名写固有 `impl`（`type V = Vec<i64>; impl V { fn n }`、`type I = i64`、`type MS = mut []i64`、`type Sx = str`，以及用户结构体别名 `type A = S; impl A { fn n }`）`check` 零诊断，调用 `v.n()` 时 `jrt` 报 `illtyped`“未定义的方法 `vec.n` / `int.n` / `view.n` / `rec.n`”。直接写 `impl Vec<i64>` 报 `E0513`、`impl []i64` / `impl mut []T` 报 `E0105`。基线 `62824177` 1:1 复现，非本单引入，与本单根因独立；`G-54` 只定直接写法的诊断码，别名路径不在其范围。

## 6. 修法性质独立判定

| 项 | 实施方自报 | 验收判定 | 规则唯一定义处 |
| :--- | :-: | :-: | :--- |
| G-38 | 根本 | **根本**：按 trait 声明的 `AssocTypeDecl` 集合判定，不按名字形状特判；跨模块、成员导入、配对两侧同一入口生效 | `decl_rules.ts` `checkTraitImpl` |
| G-47 | 根本 | **根本，但有局部漏路径 F1**：单一入口 `checkBlueprintAssertError`，别名经 `expandTypeAlias`、跨模块经 `declSegs`，按声明身份比较；`"AnyError"` 名字比较对应规范第 3 条明文的擦除错误类型，非补丁 | `decl_rules.ts` `checkBlueprintAssertError` |
| G-53 | 根本（仅改规范） | **规范澄清方向正确，`arena str` 部分与编译器相反（F2）**，返工后为根本 | `arena_typing.ts` `arenaPlaceCallType` / `checkArenaMethodCall` |
| G-54 | 根本（仅改规范） | **根本**：规范与现行文法、编译器一致；别名绕行另登 `D396` | `R14` 附录 A `ImplDecl` |

`patch_census` 除 R 列误计 +2 外无变化；无新增 `TEMP(`。

## 7. 返工清单（`rework_assessment`：`kind = local_fix`，`same_root_cause = false`，`auto_rework_ok = true`）

1. **F1**：`=> err(...)` 左侧字面量按不可失败报 `E0345`；补整数 / 布尔 / 字符串字面量反例语料。
2. **F2**（用户 2026-12-07 裁定）：`arena str` 调 `get_mut()` 任意位置统一报 `E0323`；改 `arenaPlaceCallType` 判定顺序；`E0324-N16` 转 `E0323` 语料并补值位置一条；同步 `R08 §3.5`、`R15` `E0323`/`E0324`（`diag-sync`）。
3. **F3**：任务日志提交号更正为 `5cc386f1`，补 `impact-predict` 块；在交接单末尾写“完成情况汇总”。
4. 复核时重跑本报告探针：期望 `B06`/`B60`/`B61`/`C28` 转为符合，其余 81 格不变。

## 需留意事项（告知）

- 新登记 `D396`（🔴 Major，基线既有类型健全性漏洞：经类型别名写固有 `impl` 检查放行、`jrt` `illtyped`）。开放 🔴 Major 数加 1。
- `G-38`、`G-54` 分项核对通过，台账随本单复核一并追加“已验收”。
- `G-53` 增补用户裁定：`arena str` 调 `get_mut()` 统一 `E0323`（已追加到 `spec_gap_ledger.md` `G-53` 状态轨迹）。
- `A06` 显示既有 `D223`（泛型 trait `impl` 方法返回 `Self.Item` 误报 `E0511`）仍开放。

## 流程摩擦

- 本单没有交接单，“用户拍板”只有实施方转述，验收线须当面向用户确认；建议规范缺口落地单也走交接单，并在交接单里写明裁定原文与日期。
- `patch_census` R 列规则把规范卷短代号 `R01`–`R17`（如 `R03 §1.1`）误计为验收轮次标记；`v0.2` 切换到 `R` 卷号后，引用规范卷的注释都会被计入，建议把 `R\d{2} §` 形式排除。
- `acceptance_sop.md` §2 与 §2.2 写 `node tools/regress.ts`，实际入口是 `compiler/tools/regress.ts`（仓库根 `tools/` 下没有）。
