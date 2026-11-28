
# 留出探针：patch_census.py R 列“设计卡”条款号列表剔除正反例（claude-acceptance，2026-11-28）
# 运行：python3 -I docs/tests/2026-11-28_orch_wave1_friction_probes/probe_census.py [patch_census.py 路径]
import sys, os, importlib.util
path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "patch_census.py")
spec = importlib.util.spec_from_file_location("pc", path); pc = importlib.util.module_from_spec(spec)
sys.argv = [sys.argv[0]]
spec.loader.exec_module(pc)
def cnt(l): return 1 if pc.ROUND.search(pc.DESIGN_REF.sub("设计卡", l)) else 0
cases = [
 ("// 设计卡 §5.1、R3 处理", 0), ("// 设计卡 R1～R5", 0), ("// 设计卡（R1、R2）", 0), ("// 设计卡 §4.1 R1/R2", 0),
 ("// 设计卡§5.1、R3", 0), ("/* 设计卡 R1、R2 */", 0), ("// 设计卡 R1, R3 修复", 0), ("// 设计卡 3.2、R4", 0), ("// 设计卡 R1-R5", 0),
 ("// 设计卡 R3", 0), ("// 设计卡 FC3、R2", 0),
 ("// R3: fix", 1), ("// R15-B4 复核", 1), ("// 复验", 1), ("// 验收 B2", 1), ("// 验收修复", 1), ("/* R7 */", 1),
 ("// 设计卡 R2；R4 复核", 1), ("// 设计卡 R2 修复 R4", 1), ("// 设计卡 R2、复验", 1), ("// 设计卡（R1）R3: x", 1),
 ("// 见设计卡 R3、验收 B2", 1), ("// 设计卡 R1，R2 两轮后 R3: fix", 1), ("// 设计卡 R1 R3", 1), ("// P20-R1", 0),
 ("const x = 1; // R4 遗留", 1), ("// 设计卡 R1、R2；验收修复", 1),
]
bad = 0
for l, w in cases:
    g = cnt(l); ok = g == w; bad += (not ok)
    print(("ok  " if ok else "FAIL"), repr(l), g, "期望", w)
print("FAIL 数", bad)
sys.exit(1 if bad else 0)
