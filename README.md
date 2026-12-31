# 차량 도주 포위망 도구 (CCTV Tracker)

도주 차량을 어느 팀이, 어디서, 몇 시까지 막아야 하는지 계산하고, 도로 CCTV에서 닮은 차를 찾아 포위망을 고치는 훈련용 도구입니다. 전남·광주와 주변 지역 도로망을 씁니다.

## 웹에서 바로 쓰기 (휴대폰 가능)

https://thswlsgud0423.github.io/CCTV_Tracker/

- 포위망 계산, 포착 반영, 시뮬레이션은 모두 브라우저 안에서 계산합니다. 입력한 내용은 그 기기에만 저장됩니다.
- 실시간 CCTV는 전용 링크로 열거나, 오른쪽 위 "ITS 키"에 본인 키를 넣어야 나옵니다. 키는 그 기기에만 저장됩니다. (`tools/seal_key.js` 참고)
- 교통은 저장된 자료를 씁니다. 자동 추적과 영상 되감기는 아래처럼 PC에서 실행할 때만 됩니다.
- 다시 만들기: `python tools/build_pages.py 만들폴더 카메라목록.json`을 돌려 `gh-pages` 가지에 올립니다.

## 준비 (PC에서 실행)

1. Python 3.11 이상과 필요한 패키지를 설치합니다.
   ```
   pip install numpy scipy av pillow torch torchvision
   ```
2. [ITS 국가교통정보센터](https://www.its.go.kr/opendata/)에서 받은 키를 이 폴더의 `its_key.txt`에 넣습니다. 이 파일은 저장소에 올라가지 않습니다.
3. (선택) 차종 구분 AI를 쓰려면 아래 파일을 받아 `model` 폴더에 넣습니다. 없어도 추적은 됩니다.
   https://download.pytorch.org/models/fasterrcnn_mobilenet_v3_large_fpn-fb6a3cc7.pth

## 실행

- 이 컴퓨터에서만: `시작.bat` 또는 `python server.py`, 주소는 http://127.0.0.1:8765
- 휴대폰에서도: `시작_휴대폰.bat` 또는 `python server.py --phone`. 화면에 나온 접속 코드가 든 링크를 휴대폰에서 엽니다.
  - 통신은 HTTPS로 암호화됩니다. 인증서를 이 컴퓨터에서 직접 만들기 때문에 휴대폰에 처음 한 번 경고가 뜹니다. 화면에 나온 지문과 같은지 확인하고 넘어가세요.
  - 인증서를 만들 때 openssl(Git for Windows에 포함)이 필요합니다.
  - 링크를 바꾸려면 `data/saved/phone_code.txt`를 지우고 다시 실행합니다.

## 훈련 중 팀 위치 고치기, 지난 훈련 다시 보기

- "팀 위치" 탭에서 지도의 팀 표시를 끌거나 `1중대 3팀, 35.24, 126.70`처럼 여러 줄을 붙여 넣고 "지금 위치로 적용"을 누릅니다. 명령은 그대로 두고 도착 시각만 다시 계산합니다. 줄 끝에 `대기`를 적으면 그 자리에 머무는 것으로 봅니다.
- 뚫린 길목이 생기면 "뚫린 곳에 남는 팀 보내기"로 제시간에 닿는 남는 팀만 보냅니다.
- 팀 표시는 어느 탭에서나 끌 수 있습니다. 한 자리에 모인 팀은 함께 움직이고, Shift를 누르고 끌면 한 팀만 움직입니다.
- 실제 훈련에서는 도착 칸에 시각을 직접 적을 수 있습니다(`0940`). 비우면 계산한 시각을 씁니다. 지난 시각을 적으면 그때 도착한 것으로 봅니다.
- 기록은 자동으로 남지 않습니다. "기록 저장"이나 "저장하고 끝내기"를 눌러야 남습니다. 진행 중인 훈련은 이어하기용으로 임시 보관했다가 끝내면 지웁니다.
- "지난 훈련"에서 저장한 훈련과 진행 중인 훈련을 다시 볼 수 있습니다. 시뮬레이션은 저장하지 않으며, 끝난 직후 "다시 보기"로 봅니다.

## 훈련 전 부대 대기 위치 추천

"상황 입력"의 "훈련 전: 부대 대기 위치 추천"에 지킬 곳을 적으면(5곳까지), 같은 부대와 팀 수로 더 많이, 더 일찍 막는 자리를 찾아 지금 위치와 비교합니다. 가상 도주자로 잰 값이며 실제 검거율이 아닙니다.

## 참고한 연구

- van Droffelaar, Kwakkel, Mense, Verbraeck (2025), The Effect of Models of Fugitive Behavior on Police Interception Strategies. 침착한 도주자와 당황한 도주자를 섞어 경로를 뽑습니다. https://doi.org/10.1007/978-3-031-91782-0_5
- Berman, Larson, Fouska (1992), Optimal location of discretionary service facilities. 대기 위치 추천이 쓰는 흐름 차단 문제입니다. https://doi.org/10.1287/trsc.26.3.201
- 효과는 `tools/cross.js`(도주자 성향별)와 `tools/standby.js`(대기 위치)로 잽니다.

## 알아둘 점

- 같은 차인지는 사람이 확인해야 합니다. 번호판은 읽지 않습니다.
- 국도 CCTV는 최근 약 15분을 되돌려 볼 수 있고, 고속도로 CCTV는 실시간만 됩니다.
- 부대 명단, 진행 중인 훈련, 훈련 기록은 실행한 컴퓨터에만 저장됩니다.

## 시험

`node tools/test.js 광주` (광주, 여수, 목포, 순천)

## 자료

도로망 © OpenStreetMap 기여자 (ODbL). 교통·CCTV: ITS 국가교통정보센터. 위성사진: Esri, Maxar, Earthstar Geographics.
