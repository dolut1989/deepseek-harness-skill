"""Independent Markdown sections, stable identities and explicit transitive dependencies."""
import re

def split(row, edges, check):
    lines=row['text'].split('\n')
    # Split on the outermost heading level, keeping nested material in the same unit.
    heads=[]
    fence=None
    for i,line in enumerate(lines):
        marker=re.match(r'^ {0,3}(\x60{3,}|~{3,})',line)
        if marker:
            name=marker[1]
            if not fence:fence=name
            elif name.startswith(fence) and not line[marker.end():].strip():fence=None
            continue
        if not fence:
            m=re.match(r'^ {0,3}(#{1,6})[ \t]+(.+?)\s*$',line)
            if m:heads.append((i,len(m[1]),m[2].strip()))
    check(not fence,'unclosed-fence')
    if heads:
        level=min(x[1] for x in heads)
        # A document title above multiple subsections becomes their common prerequisite.
        if sum(x[1]==level for x in heads)==1 and heads[0][1]==level and len(heads)>2:
            level=min(x[1] for x in heads[1:])
        starts=[(i,name) for i,depth,name in heads if depth==level]
    else:
        starts=[]
    if not starts:starts=[(0,'@document')]
    common=lines[:starts[0][0]]
    check(1<=len(starts)<=64,'section-count')
    blocks={}
    for n,(i,name) in enumerate(starts):
        end=starts[n+1][0] if n+1<len(starts) else len(lines)
        check(name and len(name)<=180 and name not in blocks,'ambiguous-heading')
        blocks[name]=dict(first=row['first']+i,text='\n'.join(lines[i:end]).rstrip('\n'))
    needs={name:[] for name in blocks}
    for edge in edges:
        target,sep,dep=edge.partition('=')
        check(sep and target in blocks and dep in blocks,'unknown-dependency')
        needs[target].append(dep)
    result={}
    for name in blocks:
        ordered=[]
        def visit(item,stack):
            check(item not in stack,'cyclic-dependency')
            if item in ordered:return
            for dep in needs[item]:visit(dep,stack+[item])
            ordered.append(item)
        visit(name,[])
        rows=[blocks[name]]+[blocks[n] for n in ordered[:-1]]
        if '\n'.join(common).strip():rows.append(dict(first=row['first'],text='\n'.join(common)))
        check(len(rows)<=12,'too-many-dependencies')
        result[name]=rows
    return result

def remap(answer,rows):
    return dict(answer=answer['answer'],citations=[
        dict(c,src=1,line=rows[c['src']-1]['first']+c['line']-1) for c in answer['citations']])
