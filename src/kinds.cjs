"use strict";
// 업무 종류와 위임 기준의 클라이언트 쪽 단일 표. 서버 apick_status 의 kind_guide 와 같은 이름을 쓴다.
const KIND_NOTES={
    inventory:'파일 목록·크기·해시만',
    outline:'구조 목차(제목·함수·클래스·라우트·테이블). 모델을 쓰지 않음',
    extract:'조건·수치·결정·예외 같은 사실 문장 추출',
    answer:'질문의 답과 조건·예외 근거',
    locate:'기능·함수·설정이 정의·사용되는 위치',
    triage:'긴 로그·테스트 출력에서 실패 원인 단서',
    scan:'체크리스트와 어긋날 수 있는 후보 줄(판정 아님)',
    changes:'diff·패치·변경 이력의 바뀐 부분',
    summarize:'자료별 핵심 문장 묶음',
    compare:'자료 간 같은 문구·고유 문구·충돌',
};
const KINDS=Object.keys(KIND_NOTES);
// 위임이 이득인 규모(서버 delegation_policy 와 같은 기준): 파일 5개 이상 또는 합계 30KB 이상.
const DELEGATE_MIN_FILES=5,DELEGATE_MIN_BYTES=30*1024,BYTES_PER_TOKEN=4;
function estimate(list){
    const files=list.length,bytes=list.reduce((n,f)=>n+Number(f.bytes.length),0);
    const delegate=files>=DELEGATE_MIN_FILES||bytes>=DELEGATE_MIN_BYTES;
    const largest=[...list].sort((a,b)=>b.bytes.length-a.bytes.length).slice(0,5).map(f=>({path:f.path,bytes:f.bytes.length}));
    return {files,bytes,estimated_tokens:Math.ceil(bytes/BYTES_PER_TOKEN),recommendation:delegate?'delegate':'local',
        reason:delegate?'파일 5개 이상 또는 합계 30KB 이상이라 원문을 직접 읽는 것보다 위임이 유리합니다. apick_dispatch 로 맡기고 결과의 파일·줄 근거만 확인하세요.':'규모가 작아 직접 읽는 편이 빠릅니다. 필요한 줄만 offset/limit 로 읽으세요.',
        largest_files:largest,note:'estimated_tokens 는 바이트÷4 로 잡은 추정치이며 실제 주 모델 청구량이 아닙니다.'};
}
module.exports={KINDS,KIND_NOTES,estimate,DELEGATE_MIN_FILES,DELEGATE_MIN_BYTES};
