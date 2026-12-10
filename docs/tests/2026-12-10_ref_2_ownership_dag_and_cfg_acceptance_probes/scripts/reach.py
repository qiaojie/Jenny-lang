import re,os
N='compiler/src/verify/ownership/'
funcs={}
for fn in os.listdir(N):
    L=open(N+fn).read().split('\n'); i=0
    while i<len(L):
        m=re.match(r'^(?:export )?function ([A-Za-z_]\w*)\s*[(<]',L[i])
        if m:
            j=i
            while not re.match(r'^\}\s*$',L[j]): j+=1
            funcs[m.group(1)]=(fn,i+1,'\n'.join(L[i:j+1])); i=j+1; continue
        i+=1
names=set(funcs)
calls={n:set(x for x in re.findall(r'\b([A-Za-z_]\w*)\(',b[2]) if x in names and x!=n) for n,b in funcs.items()}
start=['originSet','erasedOrigin']
seen=set(start); st=list(start)
while st:
    n=st.pop()
    for c in calls[n]:
        if c not in seen: seen.add(c); st.append(c)
print('reach', sorted((funcs[n][0],n) for n in seen))
W={'originOf','originOfCore','loanOf','placeRoots','placeRootsOrTemp','callApply','erasedOrigin','originSet','loanSet'}
for n in sorted(seen):
    fn,line,b=funcs[n]
    for k,l in enumerate(b.split('\n')):
        for m in re.finditer(r'\b('+'|'.join(W)+r')\(ctx,([^;]*)',l):
            if 'walk' not in m.group(2) and m.group(1)!=n:
                print(fn,line+k,n,'->',l.strip()[:160])
