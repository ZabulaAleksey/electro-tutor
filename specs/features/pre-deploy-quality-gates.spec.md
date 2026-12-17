# Спецификация обязательных pre-deploy quality gates

Статус: Действует

## 1. Назначение

Production deployment Electro Tutor допускается только для artifact, который
создан и проверен единым воспроизводимым pipeline. Локальная full-verify команда
и GitHub Actions выполняют одинаковые существенные gates.

## 2. Требования

- `QG-001`: одна локальная команда выполняет frozen install, Git whitespace
  hygiene, static/type checks, lint, unit/integration/component tests,
  полный live Chromium E2E, production build, production-base E2E smoke и
  dependency audit.
- `QG-002`: полный browser suite проверяет транзитный root-artifact в каноническом
  `dist/` без изменения принятых тестов; root-artifact удаляется после suite,
  production artifact собирается ровно один раз и проходит живой base-path
  smoke, а deploy не выполняет повторную сборку.
- `QG-003`: upload и deploy недоступны при падении любого обязательного gate;
  retry, skip и failure suppression не используются.
- `QG-004`: deploy job зависит от verify job и получает только Pages artifact,
  загруженный verify job после успешных gates.
- `QG-005`: публикация возможна только вручную для принятого SHA main по отдельному разрешению владельца (SF-03).
- `QG-006`: verify получает только `contents: read` для checkout и `pages: read`
  для `actions/configure-pages`; checkout credentials не сохраняются.
  `pages: write` и `id-token: write` принадлежат только deploy job. Permissions
  задаются по job, без workflow-wide расширения.
- `QG-007`: сторонние GitHub Actions закреплены полными commit SHA, install
  использует frozen lockfile, cache является только ускорением, а stale workflow
  runs отменяются через concurrency.

## Staging First · ET-SF-01

- SF-01. По умолчанию новые страницы, функции и черновики доступны только в защищённом Staging. Полный каталог RU/UK и интерфейсы сервисов собираются отдельно. Доступ к production API, секретам, платежам и данным запрещён. Без отдельного backend состояние зависимых сценариев BLOCKED.
- SF-02. На staging.electrotutor.org авторизация предшествует выдаче HTML и ресурсов. Нет публичных preview, индексации, sitemap, общего кэша, проксирования или регистрации offline worker. Проверить анонимный отказ, успешный вход, deep links, запрет API и отсутствие внешних запросов с учётными данными.
- SF-02a. Только для staging.electrotutor.org на всех путях использовать отдельное приложение Cloudflare Access с существующей политикой ElectroTutor Admin Only (точный адрес владельца и обязательный One-time PIN). Исключить другие разрешения, Bypass, workers.dev и preview. До отключения Basic подтвердить вход владельца по PIN, отказ постороннему и анонимный отказ на HTML и ресурсах. После переключения Worker отклоняет неверный origin и запросы без действительного подписанного токена этого приложения, включая запросы только с паролем. Повторить проверки и сохранить возврат к защищённой версии без окна публичного доступа.
- SF-03. В каноническую сборку и зеркало допускается только явный список проверенных маршрутов. Неизвестный маршрут, заглушка или битая ссылка блокирует релиз. Полная приёмка SHA включает QG-001…007, проверки обоих профилей и ручное решение владельца для этого SHA. Ни push, ни merge, ни МДП, ни «разверни» не разрешают Production. Автосборки Pages выключены. Единственный workflow публикации зеркала требует ручного dispatch владельцем для точного SHA и защищённого environment.
- SF-03a. После сбоя выбора «Прямая» в Chromium траектоид остаётся только на Staging до повторной приёмки. До готовности обработчиков переключатели недоступны. Кандидат не содержит страницу, карточку и офлайн-копию. Полный лабораторный набор проверяется на Staging, ограничения и PWA — на кандидате.
- SF-04. Зафиксировать deployment и хеши Production до изменений. После обновления Staging подтвердить неизменность идентификатора и содержимого Production, проверить маршруты, SEO, отдельные версии и доступность предыдущих артефактов. Боевой откат тоже требует разрешения.
- Порядок: снимок → разделение CI и доступа → два артефакта → HTTP и браузер → приёмка → отдельное разрешение. При отказе провайдера прекратить зависимую операцию, не переключать трафик на другое окружение. Миграций и переноса данных нет.

## 3. Критерии приёмки

- `AC-QG-001`: `pnpm verify:full` проходит на поддерживаемой локальной среде.
- `AC-QG-002`: структурный workflow validator принимает production workflow и
  отклоняет варианты без full verification, deploy dependency или immutable SHA.
- `AC-QG-003`: негативные contract tests подтверждают, что удаление static,
  unit/component либо live E2E gate лишает workflow допустимого upload path.
- `AC-QG-004`: workflow перед upload `dist/` выполняет полный root E2E и smoke
  собранного production artifact; deploy job не содержит checkout, install или
  build steps.
- `AC-QG-005`: README документирует одну локальную full-verify команду и явно
  отделяет локальную проверку от разрешения на production deploy.

## 4. Вне области

- фактический push, merge или deploy;
- изменение product behavior, content, locale и URL-state contracts;
- добавление отдельного security scanner или внешнего SaaS.

## 5. Rollback

Откатить единый commit `TUTOR-06`; production configuration и внешний Pages
environment этим этапом не изменяются.

## 6. Проверяемая замена уязвимой build-зависимости

По прямому запросу владельца разрешена совместимая security-замена picomatch без ожидания официального upstream release. Это расширение не меняет QG-001..007, существующие сценарии, audit threshold или запрет failure suppression.

- QG-008. Замена обязана устранять CVE-2026-112366 в исполняемом parser/matcher. Переименование пакета или версия без реального исправления недостаточны. Изолированные child-process evals воспроизводят исходный ReDoS и подтверждают ограниченное выполнение исправленного matcher, makeRe и compileRe/parse путей.
- QG-009. Сохраняются штатные полный/production pnpm audit и HIGH gate. Не допускаются ignore advisory/CVE, уменьшение scanned graph, подмена audit endpoint, override severity, выключение safeguards или удаление обязательных проверок. Все активные runtime resolution picomatch должны вести на проверенную реализацию; старый уязвимый parser не остаётся достижимым.
- QG-010. Артефакт замены закрепляется exact version и SRI в pnpm lockfile; локальный compatibility patch хранится в Git, применяется штатным pnpm и закрепляется patch hash. До установки проверяются registry origin, tarball integrity, полный список файлов, исходный diff, отсутствие новых runtime dependencies/lifecycle scripts и сохранение лицензии. Provenance и SHA файлов сохраняются в evidence. Дополнительный security regression входит в штатный Vitest, поэтому выполняется при каждом full verify и в CI.
- QG-011. CommonJS/ESM, posix entry, используемые matcher/scan/parse/regex APIs, Windows/POSIX paths и реальные Astro/Vite/anymatch consumers сохраняют совместимость. Редкие небезопасные extglobs могут безопасно сворачиваться или трактоваться буквально с явным описанием ограничения. Перед main обязательны frozen restore, полная регрессия, build, production smoke, независимый review и audit PASS; после push подтверждаются CI и точная hosted ревизия.
- QG-012. Dependency composition root остаётся pnpm-workspace.yaml; application/domain не получает fork-specific imports. В DEPENDENCIES фиксируются причина замены, pin/integrity, границы compatibility, риск нового maintainer и условие возврата на официальный patched release с теми же evals. Rollback возвращает текущий lockfile/overrides из Git; deployment не выполняется для непрошедшего gates rollback.

Приёмка: исходные `+(*a)`/`*(*)` с неблагоприятным хвостом не должны удерживать event loop исправленного matcher; нормальные glob/brace/extglob/ignore/onResult/scan/parse consumers проходят corpus. Полный audit без находок сам по себе не является evidence исправления.

## 7. Транспорт файловых Chromium-сценариев

- QG-013. Принятые E2E и их assertions не меняются ради browser transport. При remote endpoint client-local Chromium нужен только четырём существующим JSON round-trip cases из circuit-parallel.spec.ts, использующим Download.path. Точный allowlist полных titles задаётся вместе с file identity: `parallel section R previews, commits atomically and survives JSON reload`, `parallel section L previews, commits atomically and survives JSON reload`, `parallel section R-L previews, commits atomically and survives JSON reload`, `parallel section whole R-L-C previews, commits atomically and survives JSON reload`. Только они выполняются локальным Chromium той же закреплённой версии, установленным штатным Playwright install. Остальные три случая этого файла (palette drag, UK touch/keyboard, equivalent model), все screenshot goldens и весь прежний набор остаются в canonical immutable Noble remote profile. Без remote endpoint сохраняется исходный один Chromium project.

Discovery обязан доказать равенство полного множества baseline/transport logical IDs и уникальность каждого ID: 0 omission, 0 duplicate, 0 new skip. Для текущего root424 — ровно4 local и420 remote; local set равен точному allowlist, оставшиеся3 cases файла присутствуют remote. Education426 сохраняет тот же partition; MVP33 сохраняет один прежний remote profile. Gate, retry policy, workflow, Docker permissions/core-only readonly mount, версии и зависимости не меняются. Contract/discovery guards проверяют case-level partition, клиентский filesystem round-trip и прежние non-file gestures в canonical image. Координатный SVG drop regression является отдельным browser hardening; он не считается исправлением Linux host-native transport failure.

### ET-SF-02 · Класс

Только после авторизации на staging.electrotutor.org локализованная страница класса допускает загрузку Jitsi Meet External API и iframe meet.jit.si. Разрешение камеры и микрофона ограничено этим источником. На остальных маршрутах остаётся исходный запрет. Вход по приглашению в приложение не заменяет проверку прав участника у внешнего провайдера.

## ET-SF-02. Состав выпуска и язык

- SF-05. Список paired в accepted-routes разрешает главную, лабораторию, star-neutral, circular-diagram, board и справочные страницы. Только эти маршруты компилируются для публичного сайта. Новый инструмент закрыт по умолчанию. Staging содержит все лаборатории, включая вынесенный из учебника mesh-current, и класс Jitsi. Данные и права Production недоступны.
- SF-06. Учебник и решения выводятся из обоих профилей, их маршруты должны возвращать 404. Общие формулы и модели сохраняются. Удаление данных возможно только после сверки принадлежности, резервирования и отдельной приёмки выпуска. Обход от главной, проверка ссылок, SEO, недоступности исключённых URL и отсутствия сирот обязательны перед публикацией.
- SF-07. Явный uk/ru/en выше host-only cookie ручного выбора, затем Accept-Language с q и региональными кодами, затем en. Перенаправление временное без кеширования. Переключатель сохраняет состояние, URL, прокрутку. Каждый переведённый документ имеет lang, уникальные title и description, canonical, взаимные alternate и x-default. Неполная локализация блокирует выпуск.
- SF-07a. В Staging страницы micro и science, включая каталог /micro-labs/, используют те же ru/uk/en, переключение без сброса опыта и взаимные hreflang. Состав кандидата остаётся прежним. В английском интерфейсе эксперимента проверяются элементы управления и подписи графиков.
- SF-08. Разрешения Jitsi только в закрытом классе. Нужны два участника, проверка звука, видео, отключения и возврата. Варианты оформления только в Staging после получения образца. Приёмка на трёх ширинах в двух темах. Правка действующего Production исключена.
