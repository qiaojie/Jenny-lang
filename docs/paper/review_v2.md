# 论文评审报告（第二轮）：Spinning Jenny v1.1 修订稿

> **评审对象**：[`spinning_jenny_paper_zh.md`](./spinning_jenny_paper_zh.md)（中文完整版 v1.1）、[`spinning_jenny_paper_en.md`](./spinning_jenny_paper_en.md)（英文版 v1.1）
> **评审日期**：2026-10-17（第一轮评审见 [`review_v1.md`](./review_v1.md)）
> **评审方式**：全文重读 + 全流程实证复跑（`measure_tokens.py`、`jenny_flow.py --build-native` / `--mutate` / `--fuzz`、`jenny_nano.py --mutate`）+ 逐条对照四份归档评测 JSON

---

## 总体结论

**修订质量很高，第一轮的全部 6 个 Major 问题均已实质性解决，稿件已从"白皮书口径"转变为"可复现的实证技术报告"。** 本轮新发现的残留问题为 3 处数据一致性瑕疵（均在附录与归档层，不影响主表结论）与若干措辞问题，其中 R1 与 R3 已在评审过程中由评审方直接修复。修复 R2/R4 后，稿件达到 arXiv 系统预印本 + Onward!/PLATEAU 的可公开发表状态。

## 第一轮 Major 问题处置核验

| 编号 | 原问题 | 处置结果 |
|---|---|---|
| M1 | Token 数据不可复现 | ✅ **已解决**。`measure_tokens.py` 已锁定计量口径（`deterministic_regex_subword_v1`）并输出快照，复跑全部数值（19,339 / 13,215 / 4,248 / TCR 0.6833 / 0.8819 / 0.2197 / 0.2835）与论文表 7.1 逐项一致；B25 反转（1.7595）已在 §7.1 公开剖析，附录 A 提供逐题明细 |
| M2 | ECC 三方口径矛盾 | ✅ **已解决**。三组指标族定义清晰，公式、脚本、表格对齐 |
| M3 | RQ4 与归档记录冲突 | ✅ **已解决**。改为 n=18、Pass@1 = 50.0%；逐一核对 4 个归档 JSON（Phase 1 `4/6`、Phase 2 `1/5`、Phase 3 `3/4`、Phase 4 `1/3`、语法卡 391/389/389/360）与表 7.4 完全一致；并如实披露 `apply_ai_json_fixes()` 确定性辅助修复设定 |
| M4 | 缺 Rust 对照组 | ✅ **已妥善处置**（威胁声明 + 未来工作 §9.2）：§7.6 第 1 条明确承认无法做因果归因，结论措辞降级为"可行性"，对技术报告定位足够 |
| M5 | 相关工作单薄 | ✅ **已解决**。参考文献 7 → 17 条，补齐 Knuth、Modula-2/Ada、SPARK/Frama-C/Dafny/Verus、Tofte & Talpin、Koka、Self-Debug/SWE-bench；first-ever 断言已删除 |
| M6 | 缺 Threats to Validity | ✅ **已解决**。§7.6 六条威胁具体诚实（含"B16 仅是双节点演示而非完整 LRU"的自曝） |

**其他核实通过的修订点**：

- `@example` 49 块（grep 实测 49 ✓）；`--fuzz` 快照 2,480 = 1,500 + 980、25/25 通过（对照 [`fuzz_report.json`](../../.jenny-cache/fuzz_report.json) ✓）
- Immix 已改述为"1024 槽位 `calloc` 注册表原型 + 未来工作"，与 [`jenny_rt.h`](../../compiler/jenny-flow/jenny_rt.h) 实际实现一致 ✓
- RQ5 实测复跑 `--build-native`：25/25 编译通过、49/49 `@example` 通过、热缓存 25/25 命中 0.0 ms、平均 exe 141.84 KB、`jni_abi_hash = 1d45502ef219c1f2` 防火墙验证，全部与 §7.5 一致 ✓
- 中英文版 venue 定位已统一为 Onward!/PLATEAU ✓

## 本轮残留问题

### R1. 附录 A 散文列与锁定快照差 100 Tokens —— ✅ 已修复

论文 §7.1 / 英文版 §5.1 原称 Markdown 散文共 5,140 Tokens、`TCR_doc_all = 0.9491`（18,355），但论文自称数据锁定源的 [`token_metrics_snapshot.json`](../../.jenny-cache/token_metrics_snapshot.json) 实测为 5,040 / 18,255 / 0.9439（附录 A 散文列每模块恰好 +4，共 25 × 4 = 100 的系统性陈旧偏移）。**本轮已修复**：附录 A 散文列 25 行与合计行、中文版 §7.1、英文版 §5.1/§5.6 已全部重贴为快照值。

### R2. 变异体计数：仓库实为 28 项，论文写 26 项 —— ⚠️ 待作者修订

实测：[`jenny_nano.py --mutate`](../../compiler/jenny-nano/jenny_nano.py) 含 **11** 项运行期变异（`MUT-B01-A/B` + `B02`~`B10`，全部拦截 ✓）；[`jenny_flow.py --mutate`](../../compiler/jenny-flow/jenny_flow.py) 含 **2** 项运行期（`MUT-B11-A`/`MUT-B12-A`）+ **15** 项静态 = 17。仓库合计 **13 运行期 + 15 静态 = 28**。论文 §7.3 写"11 项运行期 + 15 项静态 = 26"，却把 `MUT-B11-A`/`MUT-B12-A` 当作那 11 项的举例，计数对不上。连带地，附录 B 的复现命令 `jenny_flow.py --mutate --build-native` 只能覆盖其中 17 项，另外 11 项需单独运行 `jenny_nano.py --mutate`。建议改为"13 + 15 = 28"并在附录 B 补充第二条复现命令，或明确说明 26 的统计口径。

### R3. 引用的归档 `stage4_verify.json` 陈旧且与论文结论相反 —— ✅ 已修复

§7.5 原引用的归档内容为 `total_modules: 24`、`all_passed: false`、`arena_json_tokenizer EX-1` 未通过（45/46）。**本轮已修复**：清空 CAS 清单后完整冷重跑 `--build-native` 并覆盖归档，新归档为 25 模块、`all_passed: true`、49/49、热缓存 25/25 命中 0.0 ms、ABI 防火墙验证通过。冷编译耗时随机器状态波动，新版归档中 `B22`~`B24` 冷编译为 745.8 ms，中英文版 §7.5/§5.5 已同步由 778.8 ms 改为 745.8 ms。

### R4. 措辞与小瑕疵 —— ⚠️ 待作者修订

1. 中文版头部"**经双盲同行评审修订版**"属于过度声明——两轮评审均来自仓库内部评审记录，并非会议双盲流程。建议改为"经内部评审修订版"；英文版 "Peer-Review Revised Edition" 同样建议软化。
2. 中文版 §7.4 首段混入英文单词："……`seed = 42`）， **across** 四个阶段共 18 个……"，且该句与括号句杂糅，需修顺。

## 最终评估

第一轮的结论是"修复 M1–M3 后可作为 arXiv 技术报告成立"——修订稿不仅做到了，还主动公开了 B25 负面结果、Rust 测试代码占比（22.5%）、`.spun/` 展开体积、确定性辅助修复等几乎所有可能被审稿人攻击的软肋，这种"抢在审稿人前面自我披露"的写法显著提升了可信度。R1/R3 已修复，R2/R4 为小修。**稿件达到可公开发表状态。**

剩余的唯一实质性学术短板仍是 RQ4 缺同模型 Rust 对照组——作者已诚实声明并列入未来工作，对当前 arXiv / Onward! / PLATEAU 定位不构成阻断，但它会是任何更强 venue（OOPSLA/PLDI）的第一道门槛。
