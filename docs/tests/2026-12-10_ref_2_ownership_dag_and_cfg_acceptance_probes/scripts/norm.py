import re,sys,os,difflib
B='/tmp/jenny_orch_export_jix10c/compiler/src/verify/ownership_checker.ts'
N='/home/ubuntu/workspace/.worktrees/jenny/orch-T-20261210-ref-2-ownership-dag-and-cfg-acc/compiler/src/verify/ownership/'
base=open(B).read().split('\n')
# extract class Checker methods
start=[i for i,l in enumerate(base) if l.startswith('class Checker')][0]
meths={}
i=start+1
hdr=re.compile(r'^  (?:private |public |protected )?(?:static )?(?:get )?([A-Za-z_]\w*)\s*[(<]')
while i<len(base):
    l=base[i]
    if l.startswith('}'): break
    m=hdr.match(l)
    if m and not l.strip().startswith('//'):
        name=m.group(1); j=i
        while not base[j].startswith('  }') or base[j].startswith('  }  '):
            if base[j]=='  }' or re.match(r'^  \}\s*$',base[j]): break
            j+=1
        meths[name]='\n'.join(base[i:j+1]); i=j+1; continue
    i+=1
newf={}
fh=re.compile(r'^(?:export )?function ([A-Za-z_]\w*)\s*[(<]')
for fn in os.listdir(N):
    L=open(N+fn).read().split('\n'); i=0
    while i<len(L):
        m=fh.match(L[i])
        if m:
            j=i
            while not re.match(r'^\}\s*$',L[j]): j+=1
            newf[m.group(1)]=(fn,'\n'.join(L[i:j+1])); i=j+1; continue
        i+=1
names=set(newf)|set(meths)
def nb(s):
    s=re.sub(r'^\s*//.*$','',s,flags=re.M)
    s=re.sub(r'\b(private|public|readonly) ','',s)
    s=re.sub(r'\s+',' ',s)
    return s.strip()
def nn(s,name):
    s=re.sub(r'^\s*//.*$','',s,flags=re.M)
    s=re.sub(r'^(export )?function ','',s)
    s=re.sub(r'\bctx: Ownership\w*Ctx,\s*','',s)
    s=re.sub(r'\bfs: FlowState,\s*','',s)
    s=re.sub(r',?\s*evalExpr: EvalExpr','',s)
    s=re.sub(r'\b(ctx|fctx)\.(state|fn|ledger|in)\.','this.',s)
    s=re.sub(r'\bfs\.','this.',s)
    s=re.sub(r'\bevalExpr\(','this.checkExpr(',s)
    s=re.sub(r',\s*evalExpr\b','',s)
    s=re.sub(r'\b([A-Za-z_]\w*)\((?:ctx|fctx)(?:, fs)?\)',lambda m:('this.'+m.group(1)+'()') if m.group(1) in names else m.group(0),s)
    s=re.sub(r'\b([A-Za-z_]\w*)\((?:ctx|fctx)(?:, fs)?,\s*',lambda m:('this.'+m.group(1)+'(') if m.group(1) in names else m.group(0),s)
    s=re.sub(r'\bthis\.this\.','this.',s)
    s=re.sub(r'\breadonly ','',s)
    s=re.sub(r'\(\s*,\s*','(',s)
    s=re.sub(r'\s+',' ',s)
    return s.strip()
same=0; diffs=[]
for n in sorted(meths):
    if n not in newf: print('MISSING-in-new', n); continue
    a=nb(meths[n]); b=nn(newf[n][1],n)
    if a==b: same+=1
    else: diffs.append(n)
print('same',same,'diff',len(diffs))
for n in sorted(set(newf)-set(meths)): print('NEW-only',newf[n][0],n)
os.makedirs('/tmp/acc_ref2/d',exist_ok=True)
for n in diffs:
    a=nb(meths[n]).replace(';',';\n').replace('{','{\n').split('\n'); b=nn(newf[n][1],n).replace(';',';\n').replace('{','{\n').split('\n')
    d=list(difflib.unified_diff(a,b,lineterm='',n=0))
    open('/tmp/acc_ref2/d/'+n+'.diff','w').write('\n'.join(d))
    print('DIFF',newf[n][0],n,len(d))
