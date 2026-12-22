# LocalKeys

[English](README.md) | **한국어**

LocalKeys는 로컬에서 시크릿(환경 변수)을 암호화해 저장하고, GUI로 관리하면서 CLI에서 승인 기반으로 안전하게 가져올 수 있는 Electron 데스크톱 앱입니다.

LocalKeys는 평생 업데이트가 포함된 무료 오픈소스 앱입니다.

- 제품 페이지: https://localkeys.privatestater.com

## 주요 기능

- 로컬 우선 암호화 Vault (AES-256-GCM)
- 완전 오프라인 동작
- 프로세스 승인(approval) 기반 접근 제어
- GUI 및 CLI 인터페이스 제공
- 기존 개발 워크플로우와 자연스러운 통합
- macOS 및 Windows 지원
- 무료 및 평생 업데이트

## CLI 사용법

CLI를 사용하려면 앱이 실행 중이어야 하며 금고가 잠금 해제된 상태여야 합니다. 기본적으로 요청 시 앱에서 승인 팝업이 표시됩니다. 대시보드의 프로젝트 메뉴에서 프로젝트별 자동 허용을 켜면 해당 프로젝트의 요청은 팝업 없이 처리됩니다.

대시보드 설정 메뉴에서 에이전트 스킬을 `~/.agents/skills/localkeys/SKILL.md`에 설치하면 AI 에이전트가 CLI를 사용할 수 있습니다.

```bash
# 프로젝트 목록
localkeys list

# 시크릿 저장 (쓰기 승인 필요)
localkeys set myapp API_KEY "sk-1234567890abcdef"

# 시크릿 조회 (읽기 승인 필요) - 출력: JSON `{ value, expiresAt }`
localkeys get myapp API_KEY

# 프로젝트의 모든 시크릿을 환경변수로 주입해 명령 실행 (읽기 승인 필요)
localkeys run --project=myapp -- npm start
```

## 네트워크 연결

설정/기능에 따라 앱에서 아래 인터넷 연결이 발생할 수 있습니다.

- 업데이트 체크: `https://localkeys.privatestater.com/api/version`

설정에서 자동 업데이트 체크를 끌 수 있습니다.
첫 설정을 완료한 뒤에는 방화벽으로 모든 인터넷 연결을 차단해도 됩니다.

## 빌드

```bash
npm run build
```

### 플랫폼별 빌드

```bash
npm run build:mac
npm run build:win
npm run build:linux # 빌드와 사용은 가능하지만 아직 정식으로 지원하지 않습니다
```