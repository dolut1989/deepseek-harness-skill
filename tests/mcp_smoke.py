"""MCP stdio conversation with an isolated state directory and no desktop credentials."""
import asyncio, json, os, sys, tempfile
from pathlib import Path
from mcp import ClientSession
from mcp.client.stdio import stdio_client, StdioServerParameters

scripts=Path(__file__).resolve().parents[1]/'skills/deepseek-harness/scripts'
sys.path.insert(0,str(scripts))

async def main():
    home=Path(tempfile.mkdtemp(prefix='isolated-harness-'))
    project=home/'Example folder'
    project.mkdir()
    (project/'demo.md').write_text('Synthetic value 17.',encoding='utf-8')
    state=home/'.codex/deepseek-harness'
    state.mkdir(parents=True)
    env={k:os.environ[k] for k in ('SYSTEMROOT','WINDIR','TEMP','TMP','PATH') if k in os.environ}
    env.update(USERPROFILE=str(home),LOCALAPPDATA=str(home/'Local'),APPDATA=str(home/'Roaming'))
    os.environ.update(env)
    import bridge
    assert bridge.DATA==state/'documents'
    jobs=bridge.Store()
    job=jobs.prepare(root=project,recipient='demo-caller',session='session-'+'a'*36,title='demo',
                     role='analyst',model='test',question='How many?',sources=['demo.md'])
    opts=StdioServerParameters(command=sys.executable,args=['-I','-B','-X','utf8',str(scripts/'server.py')],env=env,cwd=project)
    async with stdio_client(opts) as (read,write):
        async with ClientSession(read,write) as session:
            await session.initialize()
            assert sorted(x.name for x in (await session.list_tools()).tools)==['analyze','status']
            async def call(who,handle=job):
                r=await session.call_tool('analyze',{'ticket':handle['ticket'],'cache_only':True},meta={'threadId':who} if who else {})
                assert not r.is_error
                return r.structured_content or json.loads(r.content[0].text)
            assert (await call(None))['state']=='recipient-required'
            assert (await call('another-caller'))['state']=='denied'
            suggestion=await session.call_tool('analyze',{'ticket':job['ticket'],'similar':True},meta={'threadId':'demo-caller'})
            assert not suggestion.is_error
            data=suggestion.structured_content or json.loads(suggestion.content[0].text)
            assert data['remote_calls']==0 and data['matches']==[]
            assert await call('demo-caller')==dict(state='cache-miss',remote_calls=0)
            def fake(req):
                Path(req['receipt']).write_text('fixture')
                return dict(state='completed',session=req['session'],model=req['model'],id=req['id'],
                    turn=1,text=json.dumps(dict(answer='17',citations=[dict(src=1,line=1,quote='value 17')])))
            jobs.transport=fake
            jobs.call(job['ticket'],project,'demo-caller')
            peer=jobs.prepare(root=project,recipient='another-caller',session='session-'+'a'*36,title='demo',
                     role='analyst',model='test',question='How many?',sources=['demo.md'])
            hit=await call('another-caller',peer)
            assert hit['state']=='cached' and hit['remote_calls']==0 and hit['data']['answer']=='17'
            assert (await call('demo-caller',peer))['state']=='denied'
            print('OK - MCP stdio, scoped identity, shared result, cache-only miss, no provider calls')

if __name__=='__main__':asyncio.run(main())
