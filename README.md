# 코스모의 노트 레거시 버전
## 왜 운영도 못하고 레거시가 되었는가.
- 원래는 Azure Functions 만 써서 간단하게 만들 예정이었음
- 동영상 다운로드 기능에 브라우저가 들어가면서 일이 꼬이기 시작
- puppeteer 써야하는데 headless: true 하면 LMS 가 영상 재생을 거부함. GUI 설치하고 headless: false 했음
- Azure Functions 에는 GUI와 브라우저를 배포할 방법이 없음 (사실 어디든 없을듯)
- video-downloader-service 를 만들고 이거는 가상머신에 배포하기로 함 << 왜 이제까지 Functions 를 고집했는가??
- 서버비는 서버비대로, Functions 쓰면서 생긴 기술부채는 부채대로 전손 100% 맞음
- 심지어 Functions 실행시간 10분 이내로 노트가 완성되지 않는 경우도 발생 (영상 길면 OCR 이나 이런곳에서 오래걸림)
- Queue 로 막 이것저것 쪼개다보니까 복잡도 까지 높아짐
- 결론: Functions 로 돈 아끼려 함 -> 브라우저 못띄워서 가상머신으로 대체 -> Functions 쓰는 이유 사라짐 + 더 복잡해지기만 함
- Nest 로 API 서버 만들고 Next 로 웹 사이트를 만들어 해결
- 그래도 이 코드들이 없었으면 완성하지 못했을 것.
- 끝
