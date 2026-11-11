import os, re, subprocess, json, sys, shutil
from concurrent.futures import ThreadPoolExecutor
S=os.path.abspath(os.environ.get("P20_OUT","./out"))  # 探针与结果的输出目录
CMP=os.path.abspath(os.environ.get("COMPILER_DIR","./compiler"))  # compiler/ 目录（在其中运行 node src/jenny.ts）
PRE="""module {mod}
struct Session {{ id: i64 }}
trait Tr {{ fn m(self) -> i64 }}
impl Tr for Session {{ fn m(self) -> i64 {{ return self.id }} }}
error E {{ X }}
struct W<T> {{ v: T }}
"""
# 形态：O=handle(own) T, W=handle T, ON=handle(own)? T, G=borrow T, GM=borrow(mut) T
FORMS={"O":"handle(own) Session","W":"handle Session","ON":"handle(own)? Session","G":"borrow Session","GM":"borrow(mut) Session"}
T={}
# --- 矩阵 1 ---
T["1a 只读形参"]="fn f(h: X) -> i64 { return 1 }"
T["1b mut 形参"]="fn f(mut h: X) -> i64 { return 1 }"
T["1c own 形参"]="fn f(own h: X) -> i64 { return 1 }"
T["1d own 两次移交"]="fn g(own h: X) -> i64 { return 1 }\nfn f(own h: X) -> i64 {\n  val a: i64 = g(own h)\n  val b: i64 = g(own h)\n  return a\n}"
T["1e 拷贝绑定"]="fn f(h: X) -> i64 {\n  val h2: X = h\n  return 1\n}"
T["1f 接收者调 Session 方法"]="fn f(h: X) -> i64 { return h.m() }"
T["1g 字段直读"]="fn f(h: X) -> i64 { return h.id }"
T["1h impl 目标为该构造器"]="impl X { fn t(self) -> i64 { return 1 } }"
T["1i 返回值 own 移出局部"]="fn f(own h: X) -> X { return h }"
# --- 矩阵 2 ---
T["2a 可空提升 T→T?"]="fn f(h: X) -> X? { return h }"
T["2b null 字面量"]="fn f() -> X { return null }"
T["2c 错误传播 ?"]="fn f(h: X) -> i64 ! HandleError {\n  val g: borrow Session = h.get()?\n  return g.id\n}"
T["2d 作错误载荷"]="error E2 { P(X) }"
T["2e 作 T!E 的 T"]="fn f(h: X) -> X ! E { return h }"
T["2f 擦除 heap dyn（持有者字段）"]="struct P { h: X }\nimpl Tr for P { fn m(self) -> i64 { return 1 } }\nfn f(own p: P) -> i64 {\n  val d: heap dyn Tr = new heap own p\n  return d.m()\n}"
T["2g 泛型恒等"]="fn id<T>(own x: T) -> T { return x }\nfn f(own h: X) -> X { return id(own h) }"
T["2h 泛型约束 TrivialCopy"]="fn c<T: TrivialCopy>(x: T) -> i64 { return 1 }\nfn f(h: X) -> i64 { return c(h) }"
T["2i 泛型约束 Send"]="fn c<T: Send>(x: T) -> i64 { return 1 }\nfn f(h: X) -> i64 { return c(h) }"
T["2j 特化 impl W<X>"]="impl W<X> { fn k(self) -> i64 { return 1 } }"
T["2k trait impl for X"]="impl Tr for X { fn m(self) -> i64 { return 1 } }"
T["2l 自动 Eq 合成"]="struct P { h: X }\nfn f(a: P, b: P) -> bool { return a == b }"
T["2m 容器元素 Vec<X>"]="fn f(v: Vec<X>) -> i64 { return 1 }"
# --- 矩阵 3 ---
T["3a null 比较与窄化"]="fn f(h: X) -> i64 {\n  if h == null { return 0 }\n  return 1\n}"
T["3b for 借用绑定元素"]="fn f(v: Vec<X>) -> i64 {\n  for x in v {\n    val y: i64 = 1\n  }\n  return 0\n}"
T["3c for 元素二次使用"]="fn f(v: Vec<X>) -> i64 {\n  for x in v {\n    val y: X = x\n  }\n  return 0\n}"
T["3d for own 消费"]="fn f(own v: Vec<X>) -> i64 {\n  for own x in own v {\n    val y: i64 = 1\n  }\n  return 0\n}"
T["3e match 解构字段含 X"]="struct P { h: X }\nfn f(p: P) -> i64 {\n  match p {\n    P { h: hh } -> { return 1 }\n  }\n}"
T["3f 块出口：局部 new handle 返回"]="fn f() -> X {\n  val h: X = new handle Session { id: 1 }\n  return h\n}"
T["3g 块内 guard 出块（if 块）"]="fn f(h: handle Session) -> i64 ! HandleError {\n  var total: i64 = 0\n  if true {\n    val g: borrow Session = h.get()?\n    total = g.id\n  }\n  return total\n}"
T["3h 返回 guard"]="fn f(h: handle Session) -> X ! HandleError { return h.get()? }"
T["3i 覆写被借主柄（仅 O 行有意义）"]="fn f(mut o: X) -> i64 ! HandleError {\n  val g: borrow Session = o.get()?\n  o = new handle Session { id: 2 }\n  return g.id\n}"
# --- 矩阵 4 单文件部分 ---
T["4b 类型别名展开"]="type HS = X\nfn f(h: HS) -> i64 { return 1 }"
T["4b2 别名后嵌套"]="type HS = X\nfn f(h: HS?) -> i64 { return 1 }"
res={}
def run(args):
    key,form,mode,src=args
    d=f"{S}/cases/{form}"; os.makedirs(d,exist_ok=True); os.makedirs(S,exist_ok=True)
    safe=re.sub(r'[^0-9A-Za-z]+','_',key)
    mod=f"c_{safe}_{mode.replace('-','')}"
    p=f"{d}/{mod}.jn"
    open(p,"w").write(PRE.format(mod=mod)+src.replace("X",FORMS[form]) +"\n")
    cmd=["node","src/jenny.ts","check",p]+(["--allow-vnext"] if mode=="vnext" else [])
    out=subprocess.run(cmd,cwd=CMP,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True).stdout
    codes=re.findall(r"\[(E\d{4}|W\d{4})_",out)
    ok="零诊断通过" in out
    return (key,form,mode,sorted(set(codes)) if codes else (["-"] if ok else ["?"]))
jobs=[]
for key,src in T.items():
    for form in FORMS:
        for mode in ("gate","vnext"):
            if form in ("O","ON") and mode=="vnext": continue
            jobs.append((key,form,mode,src))
with ThreadPoolExecutor(8) as ex:
    for key,form,mode,codes in ex.map(run,jobs):
        res.setdefault(key,{}).setdefault(form,{})[mode]=codes
json.dump(res,open(f"{S}/res.json","w"),ensure_ascii=False,indent=1)
print(len(jobs))
