# T-20261215-p06-2-stringbuf-fmt-interp-literals · 决策单 Q1：规范裁定 · 完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/*

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-p06-2
- 任务：T-20261215-p06-2-stringbuf-fmt-interp-literals · 完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/*
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-p06-2-stringbuf-fmt-interp-literals @ 714e4ed3

## 2. 完整背景与具体现象

P06-2 第 0 步全链路触点扫描已完成并落盘设计卡（提交 4de5ad0c4），但在动工前查出两处硬冲突必须请负责人一次拍板：（1）物理边界冲突：交接单 §1 将 compiler/src/fv/** 列为同拍并行批 B-20261215-fvm-4 的严禁触碰区，但新增核心 AST 节点 InterpStringExpr 会导致 compiler/src/fv/vir_lower.ts 的穷尽 switch 在 tsc（E19）下直接编译失败（TS2366），且 call_graph.ts 会漏扫插值槽调用边；（2）口径矛盾：交接单 §2–§4 正文与已整案拍板的权威上位提案 P-06 v2.2（2026-12-11 P06-Q1～Q11 拍板）在浮点规范形、FmtError 变体、Display 方法名、StringBuf 位布局/API/truncate/收缩失败回退、Debug 域摘要与 error 输出共 8 处互相矛盾，其中浮点格式与收缩回退两项按交接单写法还会直接击穿现行 E50 基线与 rt_core.c 分配审计。

## 3. 实测证据与影响面

（1）fv/ 编译冲突实证：rg 扫描全仓 LiteralExpr 命中 43 个文件，其中 compiler/src/fv/vir_lower.ts:362-1264（lowerExpr 返回 VirExpr）对 core/ast.ts#Expr 做无 default 分支的穷尽 switch（另含 :1600-1687 collectTrustedWrites 与 compiler/src/fv/call_graph.ts:122-240 scanExprFacts），仅需 6 行极小失败关闭补齐即可闭合（vir_lower.ts :1257/:1680 共 2 行 + call_graph.ts :238 共 4 行）；（2）交接单与 P-06 v2.2 的 8 处矛盾：① 浮点 Display/to_string：交接单 §2.3/§4 写 1.0->"1.0"、-0.0->"-0.0"、"inf"/"-inf"，而 P-06 v2.2 §3.3.2（m-4）与现行 compiler/src/backend/c99/emit_decl.ts:299-349（__jn_str_to_string_f64）及 compiler/runtime/jrt.ts:11000 均为 1.0->"1"、+0.0/-0.0->"0"、"Infinity"/"-Infinity"/"NaN"；② FmtError：交接单写 Failed，P-06 v2.2 §3.3.1 为 CapacityExceeded / SinkFailed + impl Clone；③ Display 方法名：交接单写 fmt，P-06 v2.2 §3.3.1 依 R03 §1.5 IT-4(d) 定为 fmt_display；④ StringBuf 布局与方法：交接单写 is_ascii 置 cap 最高位并列 is_ascii/push_ascii_byte 且漏 5 个方法与 5 个 trait，P-06 v2.2 §3.2.1–§3.2.2 置 len_and_flags: usize 最高位、cap: isize 且完整列出 18 方法 + 8 trait；⑤ truncate 的 is_ascii：交接单允许非 ASCII 重扫，P-06 v2.2 §3.2.1 #2 规定 new_len==0 重置 1 其余单向保守绝不重扫；⑥ into_string 收缩失败回退：交接单 §2.1 写回退使用原 8+cap 块，而 runtime/c99/rt_core.c:526 audit_record_free 在 __jn_str_release 按 8+byte_len 释放时必因尺寸不匹配直接 abort，P-06 v2.2 §3.2.1 #4（P06-Q11=A）规定回退精确分配 8+byte_len 拷贝并释放旧块；⑦ Debug 域摘要与 heap T：交接单写 "<gc>" 等与 "heap(<inner>)"，P-06 v2.2 §3.3.3（P06-Q10=A）为 "gc(..)"/"handle(own)"/"arena(..)" 等与 heap T 透明输出 <inner>；⑧ error Display/Debug：交接单写 Display=message()、Debug=format()，P-06 v2.2 §3.3.2–§3.3.3（P06-Q3=A）为 Display 流式输出 format() 完整链、Debug 输出 <Error>.<Variant>("<chain>")。另实测 formal_diff 基线 149/149 + 258/258（formal_lags=0），批次 fuzz 号段 [783879000, 783880000) 零冲突。

## 4. 备选方案详细对比

- **（推荐）以已拍板 P-06 v2.2 为全部 8 处唯一口径，并放行 fv/ 6 行最小失败关闭补齐后直接开跑实现**（选项 A）：优点：严格遵守语言规则以规范为准的铁律，不破坏既有 f64 E50 基线与 rt_core.c 分配审计契约，6 行 fv/ 失败关闭改动与 B-20261215-fvm-4 冲突面极小且纯机械可合；缺点：会与 B-20261215-fvm-4 在 2 个文件上产生 6 行极轻重叠，合并时需按常规范例微调 rebase。
- **以已拍板 P-06 v2.2 为全部 8 处唯一口径，但死守 0 文件重叠——暂停本单等待 B-20261215-fvm-4 合入后再续跑**（选项 B）：优点：与 B-20261215-fvm-4 保持物理 0 文件重叠，合并零冲突；缺点：本批需暂停等待 fvm-4 验收合入后才能进入实施阶段，整体串行拉长工期。
- **放行 fv/ 微改，但部分或全部条款改按交接单口径覆盖 P-06 v2.2（需退回第 0 步重写规范修订与影响面预测）**（选项 C）：优点：可按交接单中的新想法调整部分细节；缺点：推翻 2026-12-11 已整案拍板的 P-06 v2.2，修改 f64.to_string 会牵动既有 E50 与语料基线，且 into_string 退回原块与 rt_core.c 尺寸审计直接冲突，需重开提案修订与第 0 步设计卡。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-p06-2/decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-p06-2/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-p06-2-stringbuf-fmt-interp-literals --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-15 14:11:08 +09:00
