# Контекст проекта

## ET-UI-009 — навигация и оформление full и MVP

Full и MVP используют общий ContentHome и серверное представление каталога. Full публикует локализованные каталоги, MVP использует адресуемые секции действующей RU-главной и текущий public graph. Управление светлой темой в `src/theme-configuration.mjs`. Команды сборки, менеджер зависимостей и backend workflow прежние.

## ET-UI-007 — reference UI

Общий статический ReferenceHome и reference-ui.css переиспользуются full/MVP layouts. Зависимости, package manager, backend DX, API, схемы БД и runtime solver не изменены. Scope/evidence — STAGES ET-UI-007 и reference-ui SPEC.


## RUN6 — frontend delta

Добавлены derived learning navigation и shared Astro UI; owning curriculum/catalogue/manifest and package scripts reused. No dependency/backend command/config/schema/migration/OIDC changes. Full and MVP use same contents component but server-filtered data; standalone guest Jitsi remains external full-only and independent of protected media-less Session. Existing Backend DX Delta below remains unchanged; source commands from package.json, current execution from STAGES.

Electro Tutor — Astro 7 static site с React 19 islands, TypeScript и Content
Collections/MDX. Поддерживаются маршруты `ru` и `uk`.

## Источники истины

| Тип информации | Канонический источник |
|---|---|
| Product/system requirements | `../specs/` |
| Фактическая реализация | код repository и результаты проверок |
| Архитектура и существенные решения | `ARCHITECTURE.md`, `DECISIONS.md` |
| Порядок развития | `ROADMAP.md` |
| Current selector, stage status, `NEXT`, blockers и routing progression | `STAGES.md` |
| Retained migration evidence | `notes/legacy-ai-state-evidence.md` и Git parent — исторические SHA/facts, не active routing inputs |
| Глобальная методика | `~/.codex/AGENTS.md` и глобальный ДЕВ |
| Идеи и vision | Notion; не является evidence реализации |

Project overlay хранит только project-specific delta. Hooks, MCP, generic
agents, Skills и Git workflow наследуются; локальные копии без подтверждённого
пробела не создаются.

## Structured DEV bridge

- Global owner: `CODEX_HOME` (обычно `~/.codex`) владеет общим router,
  resolver, bootstrap и capability contracts. Корень продукта проверяет
  установленный resolver (`project electro-tutor --json`).
- Project owner: `${PROJECTS_ROOT}/electro-tutor` владеет product code, SPEC,
  `AGENTS.md`, выбранным `docs/STAGES.md`, pnpm/uv locks и Backend DX Delta.
- Граница наследования: `.codex/dev-project.toml` явно включает DEV;
  exact AGENTS declaration только поясняет его человеку. Проектные правила
  уточняют global contract без ослабления безопасности и утверждённой policy.
- Tools и исключения: Global DEV проверяет рабочие корни и подключение bridge.
  Проект сохраняет pinned pnpm/uv workflow, isolated Docker services, защищённые
  DB volumes, auth, lesson-session и release contracts. Bridge не меняет
  application architecture и не активирует product feature.

## Backend DX Delta

ET-SF-01. Hosted Staging проверяет статический клиент. Изолированный FastAPI, PostgreSQL, OIDC и уведомления к Worker не подключены. Действующие backend-команды и схемы сохраняются. Проверки с реальными серверными данными требуют отдельного тестового экземпляра.
ET-CI-001 browser parity2026-10-30: host backend commands/profiles unchanged. Full CI frontend gate uses Playwright1.62.1 Noble image pinned by digest, loopback49301 and only the already-locked playwright-core directory mounted read-only as pwuser; no new npm/runtime dependency or private repository/env mount. Unconditional cleanup removes only its own browser container. Default local browser remains unchanged; optional PW_TEST_CONNECT_WS_ENDPOINT selects this supported test transport. Export tests save actual SVG via saveAs, preserving file-content checks. Actual CI acceptance stays in STAGES/TESTING.

Maintenance closure reuses the canonical root and existing worktree-policy audit. Record exact
inactive refs/owned helpers and their recovery in selected STAGES; only an approved exact list
may be removed. Compare Docker volume names after disposable helpers; implicit image VOLUME
must be covered by bounded tmpfs. Local main integration never authorizes push/auto-deploy.


Локальный maintenance2026-10-23 переиспользует Compose: json-file10m×3 для сервисов;
psql-only helper перекрывает image VOLUME временным16MiB tmpfs. PRE/during/POST
проверка реального no-network helper:0 новых томов, SQL/DB не запускались.
Менеджеры, ORM, schema и persistent data mounts не менялись.


- Applicability level: `BDX-L3` isolated verified — stateful FastAPI +
  PostgreSQL and ET-14.1 notification worker; isolated worker/DB acceptance passed.
- Supported local environments: Windows 11 PowerShell и CI Linux; Docker engine
  обязателен для integration/full gates.
- Canonical working directory: repository root `${PROJECTS_ROOT}/electro-tutor`.
- Toolchain/runtime versions: Node `>=22.23.4` (security maintenance baseline `22.23.4`), Python
  `3.12` (image `3.12.5`), uv `0.12.3`, Docker `29.7.2`, Compose `5.4.0`,
  PostgreSQL `17.6`.
- Package manager and lockfile: root `pnpm@11.23.0` + `pnpm-lock.yaml`; backend
  `uv` + `services/api/uv.lock`; competing lockfiles запрещены.
- Canonical commands:
  - bootstrap: `pnpm backend:bootstrap`.
  - doctor: `pnpm backend:doctor`.
  - dev: `pnpm backend:dev`.
  - isolated browser-E2E runtime: `pnpm backend:e2e` (non-destructive migrate/start
    against `electro_tutor_test`).
  - stop: `pnpm backend:stop`.
  - check: `pnpm backend:check`.
  - isolated ET-10.3 check: set `BACKEND_CLONE_CONTAINER` to a verified disposable `electro-tutor-et103-test-YYYYMMDD` or `electro-tutor-et103-clone-YYYYMMDD` container and `ET_TEST_POSTGRES_PORT` to its non-55432 loopback port; run `node scripts/backend.mjs check clone`. This opt-in mode verifies image, data mount, port and readiness before running quality, migration, catalog and HTTP gates against `electro_tutor_test`. It never starts/stops the original Compose project. A pre-existing catalog scratch DB makes the mode fail closed; it is not dropped.
  - test-fast: `pnpm backend:test:fast`.
  - test-integration: `pnpm backend:test:integration`.
  - build: `pnpm backend:build`.
  - logs: `pnpm backend:logs`.
  - IdP dev/provision: `pnpm backend:idp:dev`, `pnpm backend:idp:provision`.
  - auth/booking browser E2E: `pnpm test:e2e:auth`; runner always stops its
    test-profile Compose services without deleting named volumes.
  - preserved-volume ET-10.3 auth E2E on Windows: `pnpm test:e2e:auth:isolated`;
    PowerShell preflights and starts only the named disposable test PostgreSQL
    on loopback `55434` and a temporary Keycloak on `58081`, then runs local
    API and Playwright and stops those exact containers. It never invokes the
    original-bound Compose project.
- Required local services: Docker Compose `api` и `postgres`; ET-09.3 auth gate
  дополнительно поднимает isolated `keycloak` и выполняет idempotent provision.
- Readiness/status command: `pnpm backend:status`, `pnpm backend:doctor`,
  `pnpm backend:smoke`; `node scripts/backend.mjs smoke clone` performs an
  isolated API process check against a preflighted disposable test PostgreSQL.
  API `/live` отделён от DB/schema `/ready`.
- Ports and collision policy: API `127.0.0.1:8000`, PostgreSQL
  `127.0.0.1:55432`, Tutor DEV Keycloak `127.0.0.1:58081`; non-loopback bind отклоняется preflight, occupied port
  приводит к visible Compose failure без fallback.
- Config source, profiles and required variables: safe local defaults закреплены
  в `scripts/backend.mjs`/`compose.yaml`; `.env.example` перечисляет names как
  reference, а не поддерживаемый override surface;
  profiles `local`, `test`, `ci`; API получает раздельные обязательные
  `electro_tutor_runtime` и `electro_tutor_auth_runtime` DB URLs и non-secret
  exact OIDC contract; one-shot cluster-admin role reconciliation precedes migration and
  получает только local bootstrap/auth/provisioner credentials; one-shot migrator —
  migration DB credential; Keycloak/test passwords
  передаются только через local environment; unknown `ET_*` forbidden.
- Secret redaction/effective-config diagnostics: `pnpm backend:doctor` печатает
  profile/host/port и DB host/path без user/password; responses/log tests
  проверяют sentinel redaction.
- API docs/spec and generated-contract drift command: check via `pnpm backend:test:fast`
  проверяет generated OpenAPI component shape; versioned generated artifact
  `N/A — schema генерируется FastAPI и не хранится вторым source`; owner — `docs/API.md`.
  отдельный generated artifact не versioned.
- DB migration/status/seed/reset-local commands: `pnpm backend:db:migrate`,
  `pnpm backend:db:status`, seed `N/A — supported canonical seed command is
  not defined`, `pnpm backend:db:reset-local`; ADR-028 adds
  `pnpm backend:db:catalog:baseline test` on an owned disposable scratch DB
  and read-only `pnpm backend:db:catalog:diagnose` for a target DB.
- Destructive command guard: reset требует exact
  `ET_CONFIRM_RESET_LOCAL=electro-tutor-local` и удаляет весь named local
  volume, potentially shared across checkouts and containing product data;
  it is not an ET-10.3 drift recovery path. The observed dev DB has 2
  account rows. Do not reset without a separately approved backup/recovery
  decision. Migration lifecycle требует exact consent и database
  `electro_tutor_test`. Browser E2E also uses that isolated database through
  `compose.e2e.yaml`; it never resets or treats `electro_tutor` as test data.
- Worker/scheduler commands: ET-09.2 baseline had none; ET-14.1 introduced
  `pnpm backend:notifications:worker` and Compose `notification-worker`
  with bounded delivery/cleanup. BDX-L3 isolated acceptance passed with
  disposable PostgreSQL/Keycloak and 0013/0014 catalog evidence; preserved original DB still
  requires separate compatibility proof before any migration or worker start.
- External sandbox/stub/fallback modes: isolated Keycloak DEV — real provider
  evidence, не mock и не production; IdP/DB outage fail closed без local identity
  fallback.
- Clean-room smoke command or documented manual scenario: `pnpm backend:check`;
  затем `pnpm backend:dev`, `pnpm backend:doctor`, `pnpm backend:smoke`,
  `pnpm backend:stop` для ручного inspection.
- Project-specific quality gates: frozen uv lock, Ruff format/lint, strict mypy,
  fast и real-PostgreSQL tests, pip-audit, Compose config/image, Alembic current/check,
  live HTTP→DB smoke, cleanup; Pages CI вызывает тот же backend gate.
- Known limitations: production backend hosting/ingress/IAM/cookie topology не
  выбраны; exact credentialed CORS действует только для DEV/E2E. ET-14.1
  worker/catalog/live job verification passed on an isolated disposable stack.
  ET-14.2 reuses the same worker for due reminder jobs; final 0014 clean/upgrade/catalog, concurrent-worker and live browser acceptance passed on disposable 55437. Current Core head 0014 metadata covers 19 product tables (ADR-028 baseline: 15 at 0012) and a
  committed `pg_catalog` manifest for functions, triggers, CHECKs, indexes
  and private ACL. A newly migrated scratch DB passes Alembic check, catalog
  parity and 9 transactional drift negatives. The existing dev DB at head
  0012 genuinely diverges (10 expected functions missing, 3 changed, 9
  unexpected and 1 CHECK missing), so `backend:db:catalog:diagnose` exits 1.
  A scratch DB left by interrupted execution is never auto-dropped on the next
  run: first inspect exact `electro_tutor_catalog_baseline` existence/owner
  read-only via `docker compose exec -T postgres psql -X -U
  electro_tutor_bootstrap -d postgres -c "SELECT datname, pg_get_userbyid(datdba)
  FROM pg_database WHERE datname = 'electro_tutor_catalog_baseline'"`; resolve
  ownership and recovery before any manual drop. No live DB self-reflection,
  reset or automatic repair is allowed.
- Explicit deviations from global Backend DX Policy: `none`.

### Backend DX gate status

| Gate | Status и evidence |
|---|---|
| `BDX-GATE-01 Context integrity` | `PASS` — context/overlay validators |
| `BDX-GATE-02 Command discoverability` | `PASS` — root catalog contract test |
| `BDX-GATE-03 Clean bootstrap` | `PASS` — frozen pnpm/uv restore и build-on-dev |
| `BDX-GATE-04 Config safety` | `PASS` — exact roles/targets, redaction negatives |
| `BDX-GATE-05 Service readiness` | `PASS` — Compose health + root doctor/ready/stop |
| `BDX-GATE-06 API contract` | `PASS` — OpenAPI/component/error/request tests |
| `BDX-GATE-07 Database lifecycle` | `FAIL` for original DB — UA-15 clone-only forward/reverse restored exact catalog/function inventory and second forward passed catalog/Alembic. At UA-16 preflight original volume was already rw-mounted by a running container; this run did not use it. External-caller compatibility for the original 8→9-column reader remains unknown, so repair is forbidden. |
| `BDX-GATE-08 Test feedback` | `PASS` for isolated tiers — `backend:check clone` completed 196 fast, 74 real PostgreSQL integration without skip, 9 catalog negatives, Ruff/mypy and HTTP readiness on disposable test DB. |
| `BDX-GATE-09 Diagnostics and observability` | `PASS` — request ID, structured logs, redaction |
| `BDX-GATE-10 CI parity` | `BLOCKED` for default original-bound Compose command on this host. `backend:check clone` passed equivalent backend constituents on disposable PostgreSQL; built Chromium 94 PASS/5 expected auth-phase skips and isolated live Keycloak/API/Session E2E 1 PASS. Prior user-accepted manual RU/UK voice/screen-reader acceptance is PASS (TESTING/ET-10.3-UA-19); no repository-wide original-bound terminal PASS is claimed. |
| `BDX-GATE-11 Documentation impact` | `PASS` — README/contracts/state synchronized |
| `BDX-GATE-12 No overengineering` | `PASS` — один monolith + PostgreSQL, future systems deferred |

## Переносимое продолжение

Critical context восстанавливается из Git clone/branch и глобального ДЕВ. Перед
командой `Продолжай Electro Tutor` исполнитель проверяет dirty/untracked work,
явно переключается на выбранную ветку, получает её через fast-forward без
destructive reset, выполняет `pnpm install --frozen-lockfile`, запускает
`pnpm check:context`, валидирует project overlay, затем читает единственный
selector и выбранный record в `docs/STAGES.md`. Его status, `NEXT`, blockers
и dependencies определяют дальнейшее действие; retained legacy artifacts в
normal bootstrap не читаются.

## RC1 product context

Локальный Web/PWA release candidate собирает уже реализованный продукт:1 опубликованный урок RU/UK,3 практических labs, реальный student signup/account, profiles/Booking/Session, inbox/reminders, device-only learning history/resume. STAGES ET-RC1 — current execution/status owner; derived product report — notes/productization-report.md. Manual Narrator/voice PASS и reminder policy ACCEPTED сохранены; manual remaining NONE. Production hosting/HTTPS IAM/original DB repair остаются отдельным ET-18.2 scope. No native wrapper/cloud progress/large course added.


DEV-LDC: две исходные `test_same_version_accept_cancel_has_one_atomic_winner`
проверки (`accept`, `cancel`) выполнены отдельно на доказанно новой disposable
БД контейнера/volume `electro-tutor-et103-test-20261008`, loopback `55434`,
исходный readonly init SQL, Alembic `20260928_0014`: **2 passed, 0 skipped,
28.40 s**. Это закрывает два skip-сценария предыдущего native integration
запуска (81 PASS/2 SKIP), сохраняя его исходный результат; повтор полной suite
не выполнялся. Новый контейнер остановлен, данные/volume сохранены; SSH
освобождён, прежние 19 ресурсов и source/config/default/ledger POST неизменны.
Evidence: `ELECTRO_DISPOSABLE_RACES_TERMINAL_V1` в текущей DEV-LDC Task.
V23 потерявшая token BACKUP/session остаётся UNKNOWN_HOLD; GER-15 неизменён.
Frontend/auth/cold acceptance и весь infrastructure MASTER остаются partial.

## ET-BEAM-001 delta

Самостоятельный frontend/numerical scope, BDX-L0 для нового компонента: существующий
backend developer workflow не меняется. Нет новых dependencies/lockfile changes.
ENV-01: по явному ответу владельца эта задача использует текущий CODEX_HOME несмотря
на local resolver namespace conflict; конфигурация/runtime не переносились.
Численное ядро/JSON parser, общий SVG слой и тесты размещены внутри ElectroTutor.
Spec execution route: dev-karkas/project.framework.governance; placement project;
Automation Promotion Review → existing project validator/test, без global Skill/hook.
Существующие API/DATA backend/dependency owners проверяются при final docs gate.
