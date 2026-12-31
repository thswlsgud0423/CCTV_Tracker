// 카메라가 비추는 구간과 대수(최대 4)를 data/places.json 의 shy 에 고정해 둔다. 침착한 도주자가 카메라를 피하는 계산에 쓴다.
// 훈련 중에 받은 카메라 목록을 쓰면 새로고침이나 다시 보기에서 배치가 달라지므로, 도로 자료처럼 고정된 값을 쓴다.
// 사용법: node tools/build_shy.js 카메라목록.json   (이름·좌표·주소는 저장하지 않는다)
const fs = require('fs'), path = require('path'), f = path.join(__dirname, '../data/places.json'), J = n => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', n), 'utf8')), P = J('places.json'); delete P.shy;
const e = require('../static/engine.js')(J('graph.json'), P, J('narrow.json')); e.setCams(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).map(c => c.slice(0, 3)));
P.shy = e.camEdges(); fs.writeFileSync(f, JSON.stringify(P)); console.log('구간', P.shy.length / 2);
