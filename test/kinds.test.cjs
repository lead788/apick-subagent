"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os');
const {install,uninstall}=require('../src/install.cjs'),{TOOLS,handlers}=require('../src/bridge.cjs'),{KINDS,estimate}=require('../src/kinds.cjs');
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'apick-package-test-'));t.after(()=>{const root=path.resolve(dir);if(root.startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(root).startsWith('apick-package-test-'))fs.rmSync(root,{recursive:true,force:true});});return dir;}
const SERVER_KINDS=['inventory','extract','summarize','compare','outline','answer','locate','triage','scan','changes'];

test('업무 종류가 서버 지원 종류와 같고 접수 도구의 enum 으로 노출된다',()=>{
    assert.deepEqual([...KINDS].sort(),[...SERVER_KINDS].sort());
    const dispatch=TOOLS.find(t=>t.name==='apick_dispatch');
    assert.deepEqual(dispatch.inputSchema.properties.kind.enum,KINDS);
    assert.match(dispatch.description,/직접 읽기 전에 먼저/);
    for(const kind of KINDS)assert.ok(dispatch.description.includes(kind),kind);
    assert.ok(TOOLS.find(t=>t.name==='apick_status').description.includes('delegation_policy'));
});

test('apick_estimate 는 파일 수·크기로 위임 여부를 권고하고 파일을 전송하지 않는다',async t=>{
    const root=temp(t);fs.mkdirSync(path.join(root,'docs'));
    fs.writeFileSync(path.join(root,'docs','a.md'),'작은 문서');
    let requests=0;const run=handlers({root,client:{request:async()=>{requests++;return {};}}});
    const small=await run('apick_estimate',{include:['docs/*.md']});
    assert.equal(small.recommendation,'local');assert.equal(small.files,1);
    for(let i=0;i<5;i++)fs.writeFileSync(path.join(root,'docs','f'+i+'.md'),'가나다 '+i);
    const many=await run('apick_estimate',{include:['docs/*.md']});
    assert.equal(many.recommendation,'delegate');assert.equal(many.files,6);assert.equal(requests,0);
    fs.writeFileSync(path.join(root,'docs','big.md'),'x'.repeat(40*1024));
    const big=await run('apick_estimate',{include:['docs/big.md']});
    assert.equal(big.recommendation,'delegate');assert.equal(big.largest_files[0].path,'docs/big.md');assert.ok(big.estimated_tokens>=10000);
    assert.match(big.note,/추정치/);
});

test('접수 도구는 알 수 없는 종류를 거절하고 새 종류는 받아들인다',async t=>{
    const root=temp(t);fs.writeFileSync(path.join(root,'a.md'),'자료');
    const calls=[];const client={scope:'kinds-fixture',upload:async()=>({file_id:'f1'}),request:async(method,route,body)=>{calls.push(body);return {job_id:'saj_'+'a'.repeat(32)};}};
    const run=handlers({root,client,home:temp(t)});
    await assert.rejects(run('apick_dispatch',{kind:'rewrite',goal:'목표',include:['a.md'],idempotency_key:'kinds-key-001'}));
    const out=await run('apick_dispatch',{kind:'outline',goal:'구조 파악',include:['a.md'],idempotency_key:'kinds-key-002'});
    assert.ok(out.job_id);assert.equal(calls.at(-1).kind,'outline');
});

test('설치는 Claude 에이전트를 넣고, 수정된 기존 에이전트는 보존하며, 제거는 자기 파일만 지운다',t=>{
    const home=temp(t),agent=path.join(home,'.claude','agents','apick-reader.md');
    const first=install({home});assert.equal(first.claude_agent,true);assert.equal(first.nudge_hook,false);assert.deepEqual(first.notes,[]);
    assert.match(fs.readFileSync(agent,'utf8'),/apick_estimate/);
    install({home});
    uninstall({home});assert.equal(fs.existsSync(agent),false);
    const other=temp(t),mine=path.join(other,'.claude','agents','apick-reader.md');fs.mkdirSync(path.dirname(mine),{recursive:true});fs.writeFileSync(mine,'내가 만든 에이전트');
    const result=install({home:other});assert.equal(fs.readFileSync(mine,'utf8'),'내가 만든 에이전트');assert.match(result.notes[0],/보존/);
    uninstall({home:other});assert.equal(fs.readFileSync(mine,'utf8'),'내가 만든 에이전트');
});

test('--nudge 훅은 기존 settings 를 보존해 등록하고 제거하면 자기 항목만 지운다',t=>{
    const home=temp(t),settings=path.join(home,'.claude','settings.json');fs.mkdirSync(path.dirname(settings),{recursive:true});
    const mine={theme:'keep',hooks:{PreToolUse:[{matcher:'Bash',hooks:[{type:'command',command:'echo keep'}]}],Stop:[{hooks:[{type:'command',command:'echo stop'}]}]}};
    fs.writeFileSync(settings,JSON.stringify(mine));
    const result=install({home,nudge:true});assert.equal(result.nudge_hook,true);
    install({home,nudge:true});
    const after=JSON.parse(fs.readFileSync(settings,'utf8'));
    assert.equal(after.theme,'keep');assert.deepEqual(after.hooks.Stop,mine.hooks.Stop);
    const ours=after.hooks.PreToolUse.filter(g=>g.hooks.some(h=>h.command.includes('apick-delegate-nudge.cjs')));
    assert.equal(ours.length,1);assert.equal(ours[0].matcher,'Read');assert.equal(after.hooks.PreToolUse.length,2);
    assert.ok(fs.existsSync(path.join(home,'.apick-subagent','hooks','apick-delegate-nudge.cjs')));
    uninstall({home});
    const restored=JSON.parse(fs.readFileSync(settings,'utf8'));
    assert.deepEqual(restored.hooks,mine.hooks);assert.equal(fs.existsSync(path.join(home,'.apick-subagent','hooks','apick-delegate-nudge.cjs')),false);
});

test('권고 훅은 큰 파일 통째 읽기에만 문구를 더하고 차단하지 않는다',t=>{
    const {spawnSync}=require('child_process'),dir=temp(t),big=path.join(dir,'big.md'),tiny=path.join(dir,'tiny.md');
    fs.writeFileSync(big,'x'.repeat(40*1024));fs.writeFileSync(tiny,'작음');
    const hook=path.resolve(__dirname,'../skill/hooks/apick-delegate-nudge.cjs');
    const run=input=>spawnSync(process.execPath,[hook],{input:JSON.stringify(input),encoding:'utf8',env:{...process.env,USER:'kinds-test-'+process.pid}});
    const bigRun=run({session_id:'k1',tool_name:'Read',tool_input:{file_path:big}});
    assert.equal(bigRun.status,0);assert.match(JSON.parse(bigRun.stdout).hookSpecificOutput.additionalContext,/apick_dispatch/);
    assert.equal(run({session_id:'k2',tool_name:'Read',tool_input:{file_path:tiny}}).stdout,'');
    assert.equal(run({session_id:'k3',tool_name:'Read',tool_input:{file_path:big,limit:50}}).stdout,'');
    assert.equal(run({session_id:'k4',tool_name:'Read',tool_input:{file_path:path.join(dir,'없음.md')}}).status,0);
});
