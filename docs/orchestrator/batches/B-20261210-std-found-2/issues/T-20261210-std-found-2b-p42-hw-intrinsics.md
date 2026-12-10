# T-20261210-std-found-2b-p42-hw-intrinsics 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：第 0 步退回

- 发现于：STEP0_REVIEW，2026-12-10 17:38:45 +09:00
- 现象：补触点：§5.2 触点矩阵和 §4 都要加上 compiler/src/backend/c99/emit_decl.ts，它是现行标量 C 辅助函数的定义处，包括 L60–L180 的零 UB 安全算术、wrap/sat 原语，L214–L234 的位计数与循环移位辅助，以及 L393–L420 的 __jn_{s,u}64_{add,sub,mul}_checked。§5.1 再补一条检索命令，按 C 辅助函数名搜 compiler/src 和 runtime/c99，例如 __jn_(popcount|clz|ctz|rot|bswap|ovf|[su]64_(add|sub|mul)_checked|sat_mul) 一类模式。；定单一定义处并解决同名冲突：设计卡要么把 RT 硬件原语写进 emit_decl 前导段，替换掉现有软件循环；要么留在 rt_core.h，同时删除 emit_decl 里无调用者的 __jn_popcount64 / __jn_clz_n / __jn_ctz_n / __jn_rotl_n / __jn_rotr_n。注意 __jn_popcount64 与 rt_core.h 计划新增的函数同名、返回类型不同（jn_isize_t 对 uint32_t），而 rt_core.h 会经 jn_rt.h 进入同一编译单元，不处理就是 C 重定义错误。__jn_{s,u}64_{add,sub,mul}_checked 也要明确去留：删除无调用者的 add/sub 版本，saturating_mul 的 i64/u64 分支改走 __jn_ovf_mul_* 或委托给它，确保只有一套溢出判定。§5.2 里“无平行状态表”的声明要按此改写。；FC-12 的核验范围写明包含 jn_common.c 前导段；改完后生成的 .c 里不应再有任何逐位 while/for 循环辅助函数（包括这些目前没人调用的旧函数）。；把 rt_core.h 新节的 RT-05 改名，换一个不与运行时规范编号冲突的标签（RT-05 已是 rt_stack.h 旁路帧栈的编号），同时更新 rt_core.h 文件头的覆盖范围注释。；口径答复/补充：答复确认项 1（落点与测试钩子）：交接单允许把辅助函数放在 rt_core.h，这一点同意；宏名 JN_FORCE_PORTABLE_ARITH 也同意。前提是先按返工第 2 条消除与 emit_decl 前导段的同名和双定义。另需两点：一是 __has_builtin 先用 #if defined(__has_builtin) 判断是否存在再使用，兼容老版本 GCC；二是 E48 的 prod_all 档会用 -Werror -Wall -Wextra 编译，硬件路径和便携回退路径两档都要在这些参数下零告警通过。；口径答复/补充：答复确认项 2（连带修复 wrapping_shr / checked_shr 窄负数右移）：同意纳入本单，满足 implementation_sop §4.3 全部 4 项门槛。修法对齐 emit_decl.ts:107 __jn_shr_* 的现行写法；新增的 overflowing_shr 也用同一写法；E50 要覆盖 i8 和 i16 负数的右移。；口径答复/补充：答复确认项 3（gen.ts 两处收口）：exprTypeSetParam 排除元组返回，同意。declareMatches 被 match、if is、for、val 解构等所有模式绑定共用，影响面比设计卡写的大，因此必须先写一条能跑红的 jrt 用例证明确有需要，再动这里。登记范围只限 n.ty 为标量、裸类型集形参或裸类型形参的绑定，并跑 E16 和 E50 全量确认现有程序行为不变；跑不出红用例就不改这一处。；口径答复/补充：E50 补一个对照探针：普通表达式 (a*b)+(-1.0)，其中 a=1+ε、b=1-ε，在 Clang -O2 和 GCC 下都应与 jrt 一样得 0.0，用来锁住发射器的拆临时变量策略不被 clang 默认的 -ffp-contract=on 融合成 FMA。核对线在 aarch64 上实测：同一 C 表达式经 clang 编译得 -4.93e-32，gcc 得 0。同时检查 rt_core.h 新增的 C 代码里不要出现浮点 a*b+c 单表达式。

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-10 18:47:09 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求不要 cd 离开验收 worktree，但 Bash 工具在附加工作目录（只读基线副本）和 worktree 子目录里 cd 之后会保留当前目录，验收中有两次落在基线副本和语料子目录（没有写入任何文件）；之后一律改用子 shell ( cd … && … ) 绕开。

