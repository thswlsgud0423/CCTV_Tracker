# 차량 도주 포위망 도구 (CCTV Tracker)

도주 차량을 어느 팀이, 어디서, 몇 시까지 막아야 하는지 계산하고, 도로 CCTV에서 닮은 차를 찾아 포위망을 고치는 훈련용 도구입니다. 전남·광주와 주변 지역 도로망을 씁니다.

## 준비

1. Python 3.11 이상과 필요한 패키지를 설치합니다.
   ```
   pip install numpy scipy av pillow torch torchvision
   ```
2. [ITS 국가교통정보센터](https://www.its.go.kr/opendata/)에서 받은 키를 이 폴더의 `its_key.txt`에 넣습니다. 이 파일은 저장소에 올라가지 않습니다.
3. (선택) 차종 구분 AI를 쓰려면 아래 파일을 받아 `model` 폴더에 넣습니다. 없어도 추적은 됩니다.
   https://download.pytorch.org/models/fasterrcnn_mobilenet_v3_large_fpn-fb6a3cc7.pth

## 실행

- 이 컴퓨터에서만: `시작.bat` 또는 `python server.py`, 주소는 http://127.0.0.1:8765
- 휴대폰에서도: `python server.py --phone 이컴퓨터주소`. 화면에 나온 접속 코드가 든 링크를 휴대폰에서 엽니다.
  - 접속 자체는 암호화되지 않습니다. 인터넷 주소로 바로 열지 말고 Tailscale 같은 VPN 주소를 쓰세요.
  - 링크를 바꾸려면 `data/saved/phone_code.txt`를 지우고 다시 실행합니다.

## 알아둘 점

- 같은 차인지는 사람이 확인해야 합니다. 번호판은 읽지 않습니다.
- 국도 CCTV는 최근 약 15분을 되돌려 볼 수 있고, 고속도로 CCTV는 실시간만 됩니다.
- 부대 명단, 진행 중인 훈련, 훈련 기록은 실행한 컴퓨터에만 저장됩니다.

## 시험

`node tools/test.js 광주` (광주, 여수, 목포, 순천)

## 자료

도로망 © OpenStreetMap 기여자 (ODbL). 교통·CCTV: ITS 국가교통정보센터. 위성사진: Esri, Maxar, Earthstar Geographics.
