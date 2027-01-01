"""Send a prepared question to one pinned Harness session without modifying project bindings."""
import argparse, json, os, re, subprocess, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from bridge import DATA, Refused, check, digest, host, js, project, read, MAX_PACKET

def discuss(a):
    who=os.environ.get('CODEX_THREAD_ID')
    check(who,'recipient-required')
    root=project(Path.cwd())
    check(re.fullmatch(r'session-[0-9a-f-]{36}',a.session) and
          re.fullmatch(r'[0-9a-f-]{36}',a.request_id),'invalid-id')
    check('::' not in a.prompt_file,'use-a-prompt-file')
    _,row=read(root,a.prompt_file)
    text='Codex → DeepSeek\nОтветь на вопрос по переданному материалу. Без инструментов, чтения файлов и изменений проекта.\n\n'+row['text']
    check(len(text.encode())<=MAX_PACKET,'packet-too-large')
    cmd=dict(caller=who,session=a.session,project=str(root),id=a.request_id,title=a.title,seconds=12)
    check(DATA.parent.is_dir() and not DATA.is_symlink() and not DATA.is_junction(),'install-required')
    DATA.mkdir(exist_ok=True)
    receipt=DATA/('dialog-'+a.request_id+'.json')
    meta=host(dict(cmd,action='inspect'))
    check(meta.get('state')=='identified' and meta['title']==a.title and
          meta['model'].startswith('deepseek-') and '/deepseek-' in meta['model'],'changed-session')
    cmd['model']=meta['model']
    key=digest(js([who,cmd,digest(text)]))
    checkpoint=DATA/('dialog-'+a.request_id+'.key')
    if checkpoint.exists():
        check(checkpoint.read_text(encoding='ascii')==key,'request-conflict')
        if not receipt.exists(): return {'state':'not-confirmed'}
        prev=json.loads(receipt.read_bytes())
        check(all(prev[k]==cmd[k] for k in ('session','id','model')),'receipt-conflict')
        cmd.update(action='wait',baseline=prev['baseline'])
    else:
        if meta['busy']:return {'state':'busy'}
        with checkpoint.open('x',encoding='ascii') as f:f.write(key)
        cmd.update(action='send',receipt=str(receipt),text=text)
    reply=host(cmd)
    if reply['state']!='completed':return {'state':reply['state']}
    check(all(reply[k]==cmd[k] for k in ('session','id','model')),'response-conflict')
    check(not reply.get('toolsObserved'),'tool-use')
    return {k:reply[k] for k in ('state','id','session','model','turn','text','usage')}

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for flag in ('session','title','prompt-file','request-id'):
        parser.add_argument('--'+flag,required=True)
    try:print(js(discuss(parser.parse_args())))
    except Refused as e: print(js({'state':str(e)}));sys.exit(2)
    except (OSError,ValueError,KeyError,subprocess.SubprocessError):
        print(js({'state':'unconfirmed'}));sys.exit(1)
