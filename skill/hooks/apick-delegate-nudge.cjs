#!/usr/bin/env node
"use strict";
// Claude Code PreToolUse 훅(선택 설치): 큰 파일을 통째로 읽으려 할 때 위임을 권고하는 문구만 모델에 더한다.
// 막지 않고 출력도 바꾸지 않는다. 읽기 전용이며 네트워크·파일 쓰기를 하지 않는다. 어떤 오류도 조용히 통과시킨다.
const fs=require('fs'),path=require('path');
const BIG_BYTES=30*1024,CUMULATIVE_BYTES=120*1024,CUMULATIVE_FILES=8;
const stateFile=path.join(require('os').tmpdir(),'apick-nudge-'+(process.env.USER||process.env.USERNAME||'u')+'.json');
function readState(sid){try{const s=JSON.parse(fs.readFileSync(stateFile,'utf8'));return s.sid===sid?s:{sid,bytes:0,files:0,nudged:0};}catch(e){return {sid,bytes:0,files:0,nudged:0};}}
function save(s){try{fs.writeFileSync(stateFile,JSON.stringify(s));}catch(e){}}
function target(input){
    if(input.tool_name==='Read'&&input.tool_input&&input.tool_input.file_path&&input.tool_input.limit===undefined&&input.tool_input.offset===undefined)return input.tool_input.file_path;
    return null;
}
let raw='';process.stdin.on('data',d=>raw+=d);process.stdin.on('end',()=>{
    try{
        const input=JSON.parse(raw),file=target(input);if(!file)return;
        const size=fs.statSync(file).size;if(!size)return;
        const sid=String(input.session_id||'s'),state=readState(sid);state.bytes+=size;state.files+=1;
        const big=size>=BIG_BYTES,many=state.bytes>=CUMULATIVE_BYTES||state.files>=CUMULATIVE_FILES;
        if((big||many)&&state.nudged<6){
            state.nudged+=1;save(state);
            const why=big?`이 파일은 약 ${Math.round(size/1024)}KB입니다.`:`이 세션에서 직접 읽은 파일이 ${state.files}개·약 ${Math.round(state.bytes/1024)}KB입니다.`;
            process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',additionalContext:`[APICK 위임 권고] ${why} 조사·요약·추출·위치 찾기가 목적이면 통째로 읽기 전에 apick_estimate로 규모를 보고 apick_dispatch로 먼저 맡기세요(구조 파악은 outline, 위치는 locate, 질문은 answer). 편집할 부분 읽기·파일 1~2개 확인은 직접 읽어도 됩니다.`}}));
        }else save(state);
    }catch(e){}
});
