# Дорожная карта Electro Tutor

## ET-SF-02 · Локализация и отбор инструментов

[Текущий этап](STAGES.md) охватывает сборки с разными каталогами, вывод учебника и решений, английский интерфейс, проверку навигации и защищённый класс. Закрытая приёмка предшествует отдельному решению по боевому выпуску.


## Staging First · ET-SF-01

[Контракт](../specs/features/pre-deploy-quality-gates.spec.md) · [границы окружений](ARCHITECTURE.md#staging-first--et-sf-01) · [приёмка и открытые условия](STAGES.md).

## Графовое редактирование и расчёт схем · ET-CG

[Контракт и зависимости](../specs/features/circuit-point-editing.spec.md) и [состояние исполнения](STAGES.md#et-cg-01--графовое-редактирование-и-расчёт-схем).

## Исправления электротехнических лабораторий · ET-LABC

[Контракт](../specs/features/laboratory-corrections.spec.md) и [ход исполнения](STAGES.md#et-labc-master--исправления-электротехнических-лабораторий).
Порядок: исходный аудит, звезда, составляющие, годограф, переходная линия, LC, системные инварианты редакторов, генеративная приёмка и релиз.

## Витрина и расчётные лаборатории · ET-2511

[Контракт от 25.11.2026](../specs/features/electrotutor-20261125.spec.md) и [ход исполнения](STAGES.md).
Порядок работ: исходные проверки, каталог, карусель главной, топология и компоновка, переходная линия, LC-синтез, трёхфазная несимметрия, качение, интеграционная и релизная проверка.

## Реконструкция лабораторий · ET-LABR

[Проект требований](../specs/features/lab-reconstruction.spec.md) и [checkpoint ET-LABR-013](STAGES.md#et-labr-013--конструктор-схем-несимметричная-звезда-и-математические-лаборатории).
Этап ET-LABR-013 опубликован в ревизии `1df69c50`. Проверены общий редактор, звезда и объединение эпициклов с аппроксимацией контура по 17 визуальным референсам. [Проверки выпуска](TESTING.md#et-labr-013--визуальные-референсы-117).

Этап ET-LABR-012 опубликован на Cloudflare и GitHub Pages в ревизии `abcb6a8`. [Проверки выпуска](TESTING.md#et-labr-012--каталог-схемы-и-воспроизведение).

Порядок: исходный аудит → harness → топологическое ядро → SVG/UX → переходная линия →
синусоидальная линия → LC → архитектура и эксперимент переменной линии → базисы →
многоугольные движения → feasibility и 3D траектоида → интеграционная приёмка.
Этапы 0–11, ADR-064 и карта E3 приняты. ElectroTutor `ed8a737f` опубликован на
Cloudflare и GitHub Pages. [Локальная и размещённая проверка](TESTING.md#et-labr-011--интеграционная-и-релизная-проверка).
После каждого этапа требуется отдельное принятие владельцем.

## ET-UNIVERSAL-V3 — Пользовательская приёмка четырёх лабораторий

Сверка опубликованных артефактов и требований → первый экран и управление → ветвление → переходный опыт → синусоидальный опыт → LC-представления → однолинейная схема и расчётные режимы сети → приёмка на обоих хостах. Этапы Phase 0–8 проверены. Итоговый runtime `ff267aa` опубликован на обеих площадках. [STAGES](STAGES.md) · [Опубликованная приёмка](evidence/universal-labs-v3-phase6-8.md).

## Универсальные электрические лаборатории

В треке ET-UNIVERSAL один CircuitEditor поддерживает переходную и синусоидальную линию, LC-граф и электрические сети. Сетевой режим включает каталоги оборудования, схемы замещения, радиальный и кольцевой расчёты, узловой AC-решатель, покомпонентные показания и физическую коммутацию. Производственные подтверждения и текущий статус находятся в [STAGES.md](STAGES.md).

## Универсальные электрические лаборатории и сети

Stage 0 фиксирует исходные измерения и активные маршруты. Stage 1 описывает CircuitEditor, два пути адаптации линии и LC-дерево в [ARCHITECTURE](ARCHITECTURE.md#инвентаризация-stage-1--универсальные-лаборатории). Контракт топологии Stage 2 уточнён в [Circuit Engine SPEC](../specs/features/circuit-engine.spec.md). Stage 3 проверяет рекурсивное ветвление, поперечную вставку и документ со 100 компонентами. Stage 4 нормализует возможности лабораторных режимов вокруг общего редактора. Stage 5 добавляет стартовый опыт с входным ключом и три варианта окончания линии. Stage 6 проводит редукцию однородных групп RLC, Stage 7 связывает её с Worker, Stage 8 компактизирует пространственные эпюры. Stage 9 вводит расчёт одного однородного участка в частотной области. Текущий статус и условия перехода в [STAGES](STAGES.md).

## ET-CIRCUIT-001 — Universal Circuit Engine

Электрический граф → независимый редактор → соединения → оптимизация → расширенное редактирование → JSON и адаптер → интеграция с линиями и миграция архивов → квалификация. Требования в `specs/features/circuit-engine.spec.md`, текущее состояние в `docs/STAGES.md`.

## ET-LAB-022 — Рукописный ввод схемы

- Локальное распознавание и монтаж на общей доске CircuitEditor. Дальнейшие срезы покрывают независимую выборку реальных рисунков, физические устройства и расширение топологий.

## ET-LAB-021 — Надёжная компоновка и упрощение лабораторий

- Сначала трассировка концевой нагрузки, затем составные нагрузки, другие ветви и общий граф выводов. Далее отдельные срезы для витрины, управления длинной линией, графиков, Fourier и общего форматирования.

- Витрина пяти направлений и отдельная доска реализованы локально. Остальные эксперименты доступны по собственным маршрутам.

- Общий формат чисел реализован и проверен на пяти основных лабораториях. Эталонные снимки контурных токов приняты и повторно проверены в Windows Chromium.

## ET-LAB-020 — Контекстный монтаж и длинный эксперимент

- Контекстный выбор выводов, поворот, подтверждаемая очистка, история и независимый бюджет отображения.
- Обобщение графа проводов и размещения источников, кольцевые буферы с отдельным архивом результатов и тяжёлые серверные расчёты относятся к следующим этапам.

## Программа инженерных лабораторий

| Порядок | Лаборатория | Уже реализовано | Следующий самостоятельный результат |
|---|---|---|---|
| 1 | Реактивный двухполюсник | Имеется отдельный опыт резонанса RLC | ET-LAB-015. LC-дерево, Z(s), полюса/нули, схема, график и сохранение |
| 2 | Круговая диаграмма | Годограф, интерактивные параметры, геометрия, формулы и URL-состояние | ET-LAB-016. Эталонные примеры и пошаговое построение с проверенной геометрией |
| 3 | Трёхфазная система | Несимметричная звезда, комплексные сопротивления, фазоры, три режима нейтрали | ET-LAB-017. Y/Δ, независимый источник и построение с проверкой; далее расширение упражнений |
| 4 | Фурье | Свободный контур, открытая/замкнутая траектория, DFT, 1D-примеры, Haar, DCT и Walsh, локальное сохранение | ET-LAB-018. Пресеты, правка точек, сравнение и взвешенный QR; далее дополнительные типы функций |
| 5 | Длинные линии | Потери равны нулю, многосекционная модель, измерения, 2D/3D, коммутация, сравнение, JSON и отдельный WASM-эталон | ET-LAB-019. Стационарное затухание по Хевисайду; далее независимые R′/G′, переменные профили и движущиеся границы |

Интерфейс, сериализация, графики и схема переиспользуют инженерные компоненты. Специализированные решатели сохраняют собственные модели и размерности. Для фиксированного LC-дерева пригодна точная рациональная свёртка, для произвольных сосредоточенных графов отдельным этапом сравниваются MNA и ngspice, для пространственно-временной динамики сохраняются специализированные характеристические и Rust-WASM ядра. Синтез LC и MCP относятся к последующим этапам после проверенной прямой задачи.

Следующие отдельные этапы: универсальная геометрия редактора (поворот, копирование, сетка, ортогональные трассы), синтез Фостера/Кауэра, затем дисперсионная линия с независимыми R′/G′ и проверкой сходимости. Пространственно-временные профили, движущиеся контакты и MCP зависят от соответствующих физических моделей.

## ET-LAB-014 — Свободная компоновка и промежуточные двухполюсники

- Свободное размещение, явный выбор выводов, промежуточные L/C и диоды Шокли. Статус приёмки ведётся в [STAGES](STAGES.md).

## ET-LAB-013 — Единая палитра и нелинейный диод

- Единая палитра, геометрические жесты, концевой диод Шокли и ВАХ.
- Текущая приёмка и границы топологий приведены в [STAGES](STAGES.md).

## ET-LAB-012 — Управление опытом и коммутация

- Отдельный транспорт, контекстная правка, резистивные связи и запланированные ключи.
- Граф распределённых ответвлений и проверка коммутации с реактивными элементами имеют отдельный физический scope.
- Evidence и ручная приёмка ведутся в [STAGES](STAGES.md).

## ET-LAB-011 — Каталог лабораторий и визуальный конструктор линий

- Каталог ведёт непосредственно к экспериментам. Теория и решения доступны как справочные материалы.
- Конструктор опирается на характеристическое ядро V2 и сохраняет численный эталон. Приёмка охватывает сенсорное взаимодействие и физические регрессии.
- Текущее состояние и evidence ведутся в [STAGES](STAGES.md).

## ET-UI-010 — презентационная главная и три раздела

Учебный сайт RU/UK с новой главной и тремя разделами опубликован на Cloudflare Pages и GitHub Pages. Служебные маршруты закрыты. Аудит материалов и результаты проверок записаны в STAGES и TESTING.


## ET-UI-009 — навигация и временный светлый режим

Каталоги и страницы тем строятся из доступного контента. Навигация и фиксированный светлый режим прошли Windows/Linux-регрессию. Публичный RU MVP развёрнут на Cloudflare Pages и GitHub Pages. Результаты локальной и публичной проверки зафиксированы в STAGES и TESTING.

## ET-UI-007 — макет владельца

ET-UI-007 интегрирован и опубликован 2026-11-09: electrotutor-ui.zip перенесён на общую главную и оболочку, реальные учебные маршруты сохранены. Требования — `specs/features/reference-ui.spec.md`; актуальные проверки, ограничения и интеграция — выбранный record `docs/STAGES.md`. Публичная доставка выполнена отдельным явным разрешением владельца; старые media/manual/CI follow-ups сохранены.


## RUN6 — навигационный scope и отдельный media follow-up

Owner-accepted ET-NAV-006 (source1f591a2 fast-forward integrated locally; Git publication/temporary-ref cleanup explicitly authorized separately, subsequently owner-authorized public MVP deployment7ba2859a-4b84-449a-8550-ba7084b9f3ef/source3267948 verified): one derived contents, three independent stage links, full31tools/20definitions/line variants retained, public7route policy unchanged. Текущая проверяемая готовность принадлежит STAGES, не этому roadmap. RTC diagnosis proves first anonymous host refused by Jitsi moderator policy; controlled Session media remains future scoped work. Public index remains seven RU pages; no infrastructure/auth migration. Manual publication was separately owner-authorized after integration; the preserved full catalogue is not publicly exposed. Existing Linux CI golden gap/manual release gates remain separate from the navigation implementation.

## Публичный CDN-блокер закрыт

REL5-CACHE CLOSED / verified2026-11-05: production 41affa11-3f56-4193-baa9-aebb40b79ec9 (https://electrotutor.pages.dev/), sourcea56fcaa; generated bounded Pages404 handler for /uk and /ru/interactive trees, four non-overlapping invocation rules. Primary24raw GET/HEAD/query/index/nested/oldETag/Range checks404/no Location/no old body, marker v1/no-store/noindex/all5security headers; six bot/browserUA+oldETag checks404;35historic hidden routes404. Public7pages200/CSP/SEO and87served assets exact-match checked direct artifact;2HTML only Astro uid and sw.js only VERSION differ (exact normalized equality). Current automatic deployment:3targeted accepted Playwright PASS (route/lab/PWA). Earlier direct-upload13/13+preview13/13,16independent math and actual worker activation remain prior source-equivalent evidence, not fresh reruns for41affa11. Unit458/59files, Astro3180errors0warnings3oldhints, ESLint/build/guards PASS. No push/DNS/kernel/backend/dependency/full-source or billing-plan changes; owner explicitly approved preview+production fail_open=false and GET confirmed only2fields changed. Physical devices/native install/Narrator/legal remain outside this cache fix; quota exhaustion may affect project availability and was not forced. Code integration a56fcaa is merged and pushed to main; local working fix branch deleted; earlier source branches retained. Следующий выпускной шаг — оставшиеся owner legal/device gates, а интеграция fix-ветки в main требует отдельного разрешения.


Owner explicit merge/push/delete instruction2026-11-05 completed: clean ff main373f5b8→a56fcaa, normal origin/main48c3fef→a56fcaa confirmed by ls-remote; local fix/mvp-cdn-hidden-routes safely deleted after reachability/push checks, no remote fix branch existed. Other source branches/root worktree/files preserved. Push-triggered Cloudflare Git deployment41affa11/sourcea56fcaa success/canonical confirmed, no manual redeploy/settings/DNS/kernel change. Post-push primary24HTTP hidden404/7public200/CSP/SEO and3accepted browser lab/route/PWA scenarios PASS. Strict byte comparator found3different files:87exact served matches; two HTML only Astro uid differ and sw.js only VERSION, exact normalized equality proved. No numerical/content/client-JS/CSS difference. Previous detailed458unit/16math evidence retained, not unnecessarily rerun. GitHub Actions41938077938 completed FAILURE on2026-11-05T00:15:16Z: production MVP visual suite lacks48Linux golden files,12visual scenarios FAIL;13functional PASS/2conditional skips. Backend gates/types/lint/458unit/full root264PASS+6skips and both builds PASS. GitHub Pages deploy skipped; independent Cloudflare41affa11 remains live. Documentation-only328c812 [skip ci] receipt was merged/pushed, transient branches removed and remote SHA verified; this CI-status audit is separate/local, no new push/deploy.

## Первый public RUN5 deploy — 2026-11-05

По явному разрешению владельца принятой91file RUN5 сборкой опубликован https://electrotutor.pages.dev/ru/ — существующий Pages electrotutor/main, ad_hoc deployment8e96428d-7051-4c23-bdaf-9b350f1afb49, metadata source373f5b8. Никакого push/DNS/изменения build/branch controls. Main373f5b8/sourcebranch сохранены; docs receipts отдельно, не слиты.

Hosted acceptance **PARTIAL**:7RU pages/90served-file SHA bytes/CSP/security/cache/SEO/botUA PASS;16independent browser math cases/zero unexpected CSP/errors/external requests/theme/invalid input/current worker offline PASS;16real390/1280light/dark captures viewed. Accepted primary browser suite12/13: единственный FAIL — old /uk/200 from CDN cache. Дополнительный HTTP probe также нашёл /ru/interactive/200, оба noindex;7других checked hidden URLs404. Unique deployment URL тот же route test1/1PASS. Cloudflare documented asset retention up to one week matches HIT/Age/s-maxage evidence; exact cache expiry not promised. Current source artifact contains neither hidden page. No test weakened, no second deploy/unsupported purge/Functions/Worker/DNS workaround applied. REL5-CACHE follow-up in STAGES; public complete-release claim not made. Subsequent local-preparation/auth statements below are historical receipts.

ET-REL-005 / RUN5: локальная статическая релизная подготовка для выбранного владельцем https://electrotutor.pages.dev/ (свой домен позже). RUN4 принят и clean ff merged main d3da1b9, sourcebranch сохранена; RUN5 принят владельцем и clean ff merged main373f5b8; release/electrotutor-mvp-run5 сохранена, без push/deploy/DNS. После owner-authorized installation/login доступ восстановлен: Wrangler4.157.0/whoami и authenticated GET200; подтверждён существующий electrotutor/main/GitHub auto production+preview all, build pnpm build→dist, Node22.23.1/pnpm11.23.0, custom domains/zones0. Auth gate закрыт; deploy/push/DNS/settings не менялись; существующий dist — старый full artifact и не пригоден для upload. Принятый отдельный91file artifact SHA/route/SEO/CSP guards повторно PASS, без повторения unit/browser suites. Добавлены Open Graph/описания, автоматически вычисляемая CSP/Pages headers, release:build/check/preview и негативные guards. 449unit/57files, Astro314files0errors0warnings3oldhints, ESLint, release91files/10HTML/7indexable RU и full190files PASS. Enforced HTTP/CSP browser27/27; штатный Astro preview26PASS/1ожидаемый policy-only skip; 48старых golden comparisons без обновлений,48новых capture/6width×2theme просмотрены. Independent16sets/72zero residuals; full artifact190/190 побайтно равен проверенному RUN4. Audit4LOW/6MODERATE0HIGH/CRITICAL, ничего не объявлено patched. Исходный preflight фиксировал403/старый hosted scope; после отдельно разрешённого OAuth authenticated inventory PASS, physical/native/Narrator/legal/hosted new-MVP acceptance остаются открытыми. Публикация остаётся условной; команды, стоимость, manual gates/rollback — docs/notes/public-mvp-release.md и STAGES.

Первый публичный release scope — качество одного завершённого русского модуля. Последующие темы/инструменты остаются в full source и проходят отдельные component runs. RUN4 уже интегрирован по явному разрешению; RUN5 тоже интегрирован по явному разрешению; следующая граница — восстановление Cloudflare login/проверка проекта и внешних release gates, затем отдельное разрешение публикации; не автоматический деплой. Исторические этапы ниже не заменяют selected STAGES.

ET-MESH-003D / RUN3D acceptance2026-11-04: реальная RU лаборатория4схем RUN3C, мгновенное изменение R/E/J и знаков источников, mesh/branch currents/voltages/matrix/signed power/nodal-KCL/KVL/constraint/residuals. Компактный редактор рядом с SVG и показаниями; нет фиктивного запуска/динамики. Независимый exact nodal oracle16cases (4исходных+12изменённых),72zero residuals;439unit,264Chromium PASS/6oldlive-auth skips,273-file types/lint/build41pages PASS.6width×2themes/48states просмотрены:144newPNG,390oldPNG+193protected files unchanged. RUN3C99b9302 принят и ff merged main, ветка сохранена; RUN3D56e314c принят владельцем и ff merged local main, sourcebranch сохранена; no push/deploy. Учебник→примеры→лаборатория доступен обычными ссылками. RUN4 horizontal UI/release visibility проверены локально в ET-MVP-004; hosted/manual acceptance и публикация — отдельные будущие gates. Полный MVP PARTIAL. Evidence: specs/features/mesh-laboratory.spec.md, STAGES, TESTING, current chat outputs/ElectroTutor_run3d_evidence.zip.

ET-MESH-003C / RUN3C acceptance 2026-11-04: отдельный RU этап примеров решений доступен из учебника и обратно:4схемы с полным KVL/решением/ветвями/напряжениями/балансом,129строгих формул. Независимый Fraction nodal→mesh расчёт:26нулевых невязок, включая поглощение20/3W источником тока. 395unit,244Chromium PASS/6ожидаемых unrelated live-auth skips; Astro/check/lint/build PASS. Шесть ширин320..1920 в обеих темах,144новых просмотренных PNG;246старых PNG и191protected files SHA-256 unchanged. RUN3B принят владельцем и ff merged main186013d, sourcebranch сохранена. RUN3C99b9302 впоследствии принят и ff merged local main по разрешению владельца; sourcebranch сохранена, push/deploy не выполнялись. Лаборатория завершена локально отдельным RUN3D; горизонтальный маршрут/release visibility остаются будущими блоками, полный MVP PARTIAL. Evidence: mesh-worked-examples SPEC, STAGES, TESTING и outputs/ElectroTutor_run3c_evidence.zip текущего чата.

ET-MESH-003B / RUN3B acceptance 2026-11-04: подробный RU textbook slice проверен локально,11глав без уровней, статический MDX и небольшой progress/practice island. RUN3A ff merged main=e743df5; RUN3B впоследствии принят/ff merged main186013d, не опубликован. RUN3C завершил отдельные примеры локально; следующие отдельные блоки: mesh laboratory, затем единый горизонтальный маршрут и аккуратная release visibility/SEO. Подробная теория больше не является незавершённым prerequisite этих следующих блоков. UK/остальные19тем/31tools сохранены; full MVP остаётся PARTIAL. Execution facts — selected STAGES.

ET-MESH-003A / RUN3A acceptance 2026-11-04: visual/engineering slice проверен локально: math CSS, компактная схема с полярностями E1/E2 и I3, шесть ширин в двух темах, reviewed goldens. Ядра/API/DB/auth/infra не изменены, merge/push/deploy не выполнялись. Новый публичный MVP владельца — один завершённый русский модуль «Метод контурных токов»; UK/остальные темы/31 инструмент сохраняются. Следующий отдельный блок: подробный математический учебник и полностью проверенные решения; затем лаборатория и единый маршрут. Три уровня объяснения больше не являются требованием; их существующий переключатель не удаляется в визуальном RUN3A. Release visibility/SEO выполняется отдельно после определения доступного каталога. Live execution state — selected STAGES.

ET-PAN-004: web slice published/verified2026-10-30. Approved ordinary main push c5ac7b8, Cloudflare41ad6330-241f-4ffd-9f53-58560167b806 SUCCESS;61/61primary HTTPS browser PASS/47.1s. Панорамы4тем, каталог31инструмента, общие карточки/навигация, частичный ластик. Independent controlled video BLOCKED_BY_PROVIDER remains future work; overall master status/scope in selected STAGES. Cleanup only integrated task feature, no worktree.

ET-BEAM-001: completed/published: sourcea942ace, Cloudflare479fd3f8-95de-48a9-8c65-420f22d0b3f4 SUCCESS,35/35primary-domain browser PASS/46.3s; main safely merged/pushed по прямому разрешению владельца; одобренная синхронизация тестового контракта выполнена,35/35канонических affected browser PASS. Сопротивление материалов и общие SVG-символы — specs/features/beam-laboratory.spec.md; живой статус/gates — docs/STAGES.md. Поздний пользовательский master явно разрешает эту библиотеку, отложенную предыдущим UI master. Local merge и ordinary origin/main push выполнены; primary Cloudflare publication проверена. Отдельный GitHub Pages CI FAIL на неизменённом backend certifi audit; details в STAGES/TESTING.

ET-UX-003: completed/published: source9ed98f5, Cloudflare19537dec SUCCESS49s,30primary-domain browser PASS, signed debug APK/native emulator PASS. Отдельная библиотека инженерных компонентов отложена по UI master; MathMorph остаётся неподключённой настройкой.

ET-LABS-002: первый релиз опубликован и проверен2026-10-29 — длинные линии V2, Fourier Sketch,12научных Micro Labs и общая тема.283unit/18public-browser PASS; source64a6ba0, Cloudflarebc8455b3 SUCCESS72s. Точный scope/receipt и будущие возможности — docs/STAGES.md. Исторические релизы ниже сохранены.

ET-VIS-001 / ET-PANORAMA-001: verified publicly2026-10-29. Source26985b6, Cloudflare12ca3006 SUCCESS;231unit/41local-browser и15public-browser PASS. Общие nice axes/SI/локаль/Bode/фазоры/сечения; ранний ввод защищён до hydration. Точный receipt — STAGES/TESTING. Исторические релизы ниже сохранены.

ET-MICRO-001: verified publicly2026-10-29 —14 Micro Labs/8групп,213 unit PASS,7 новых и11 существующих browser scenarios PASS; approved main merge/push и Cloudflare76b3eaf7 SUCCESS, public14controls/reset/time/filter/hash/RU-UK/mobile PASS.105 тем сохранены в source-only каталоге,91 — planned. Advanced Labs/editor/3D не блокируют этот релиз.

ET-SHOWCASE-001: verified publicly 2026-10-29 — инженерная главная8сюжетов/3dynamic, catalog12/
5templates, software/занятия/запись. main merged/pushed, Cloudflare deployment bb3428b1 SUCCESS и public Chrome PASS;185будущих сюжетов — backlog.

MVP NOW (2026-10-28): существующий статический учебный сценарий опубликован на
https://electrotutor.pages.dev/ и проверен в обычном Chrome. Для урока backend не нужен;
полный ET-18.2 rollout остаётся отдельным scope. Текущий evidence — `STAGES.md` / ET-MVP-NOW.

Local main `7d63a28` now includes the approved consolidation;15 inactive refs removed.
RC1 product/manual acceptance retained. NEXT remains bounded ET-18.2 planning, with the
scope/prerequisite conflict explicitly held in selected `docs/STAGES.md`; no rollout assumed.

Roadmap задаёт порядок развития, но не заменяет SPEC. Детали ближайшей работы
и подтверждённые status/`NEXT`/blockers находятся в выбранном record
`STAGES.md`.

Статусы: `DONE`, `CURRENT`, `PLANNED`, `BLOCKED`, `OPTIONAL`.

## ET-STAR-001 — Несимметричная звезда с нейтралью

Статус: `DONE` (verified locally, 2026-09-28). Он использует завершённые
интерактивный, RU/UK и base-path контракты, сохраняя verified ET-10.3.
Локальное слияние product code в `main` выполнено на `c19882e`; terminal
status/evidence интегрированы в canonical local `main@a7b198f` 2026-09-28.
Ручной повторный PASS получен 2026-10-01 для исторического `c19882e`; его source уже совпадает с текущим main. Recovery verification checkpoint merged/pushed в main@ab3a942 с remote read-back PASS, временный worktree удалён после guarded preflight; source сохранён. Актуальное evidence находится в `STAGES.md`. Production deploy не запускался.

## ET-LINE-001 — Численный интерактив длинной линии

Статус: `DONE` (verified locally, 2026-09-28). Product implementation уже
в local `main`; Rust/WASM Worker solver, отдельный RU/UK route круговой
диаграммы и все physics/browser gates прошли. Test/evidence checkpoint
интегрирован fast-forward в canonical local `main@fefe168`. Push/deploy не
выполнялись.

## Tutor stabilization track — 2026

Этот track принят поверх существующей ET-карты для доказательной стабилизации
нынешнего production-контура. Он не разблокирует старые product stages без их
входных решений.

### TUTOR-00 — Инвентаризация и reconciliation

Статус: `DONE` (validated locally, 2026-08-27)

- brownfield repository, приложения, routes, content, tests и deployment
  entrypoints классифицированы;
- baseline checks выполнены;
- findings `T0-APP-001..T0-DEP-001` сохранены в
  `notes/stage-0-baseline.md`;
- product defects намеренно не исправлялись.

### TUTOR-01 — Канонический локальный контекст

Статус: `DONE` (validated locally, 2026-08-27)

- устранить зависимость продолжения от отсутствующего `STAGED_PROMPTS.md`;
- согласовать локальные status/plan/roadmap/SPEC/decisions/compatibility links;
- зафиксировать portable continuation contract и проверить overlay.

Зависимость: `TUTOR-00`.

### TUTOR-02 — Production boundary и Vite SPA

Статус: `DONE` (validated locally, 2026-08-27)

- оформить evidence-based ADR для Astro production и legacy Vite contour;
- удалить доказанно мёртвый SPA либо изолировать его с отдельной ролью;
- сохранить используемый `MeshLesson` seam до отдельной миграции;
- привести scripts/docs/config к одному production build path.

Зависимость: `TUTOR-01`.

### TUTOR-03 — Версионированный URL/state круговой диаграммы

Статус: `DONE` (validated locally, 2026-08-27)

- определить типизированную версионированную схему URL-state и единые domain limits;
- реализовать pure parse/validate/normalize/canonicalize pipeline;
- синхронизировать UI, URL и browser history без обхода инвариантов;
- покрыть boundary/property, component и живые browser-сценарии.

Зависимость: `TUTOR-02`.

### TUTOR-04 — Реальный production-контракт RU/UK

Статус: `DONE` (validated locally, 2026-08-27)

- определить locale source of truth, fallback и production route/SEO contract;
- инвентаризировать UI, metadata, ошибки, aria-labels и CircularDiagram;
- зафиксировать предметный glossary для терминов, обозначений и единиц;
- добавить build-time parity validation, fallback tests и RU/UK E2E.

Зависимость: `TUTOR-03`.

### TUTOR-05 — Base-path portability и project-site artifact

Статус: `DONE` (validated locally, 2026-08-27)

- инвентаризировать root-absolute routes/assets/redirects и service worker paths;
- ввести один build-time base/site URL contract и route/asset helpers;
- проверить root и непустой project base, deep links, locale/share URLs и 404;
- добавить artifact smoke и broken internal link/asset audit.

Зависимость: `TUTOR-04`.

### TUTOR-06 — Обязательные quality gates перед публикацией

Статус: `DONE` (validated locally, 2026-08-31)

- свести локальную full-verify command и CI к одному существенному порядку gates;
- блокировать upload/deploy при ошибке static, unit/integration/component, build
  или live E2E проверки;
- передавать deploy job именно проверенный artifact без повторной сборки;
- проверить frozen install, cache, concurrency cancellation, permissions и
  доступные dependency/security checks.

Результат: `pnpm run verify:full` объединяет frozen install, hygiene, static,
lint, unit/integration/component, полный root-artifact Chromium E2E, production
build, project-base smoke и dependency audit. Verify передаёт deploy только
проверенный `dist/`; job permissions разделены, manual path ограничен `main`,
Actions закреплены full SHA. Push/merge/deploy не выполнялись.

Зависимость: `TUTOR-05`.

## ET-00 — Канонический контекст

Статус: `DONE` (2026-08-13)

- разделить требования, архитектуру, решения, дизайн, безопасность, план и
  фактический статус;
- удалить корневые документы-дубли после переноса уникальной информации;
- добавить одну команду продолжения и протокол одного подэтапа;
- зафиксировать аудит совместимости project overlay.

Критерий: `features/context-automation.spec.md` выполнена.

## ET-01 — Надёжная инженерная база

Статус: `DONE` (2026-08-14)

### ET-01.1 — Восстановить штатные проверки

Статус: `DONE` (2026-08-14)

- добавить отсутствующую зависимость для `astro check`;
- добавить совместимую конфигурацию ESLint 9;
- добиться успешных `check`, `lint`, `build` без интерактивной установки.

### ET-01.2 — Минимальная тестовая стратегия

Статус: `DONE` (2026-08-14)

- выбрать минимальный test runner без дублирования возможностей стека;
- покрыть чистую математическую модель круговой диаграммы;
- добавить проверку парности локалей и уникальности опубликованных уроков;
- зафиксировать команды и связь тестов с требованиями.

Зависимость: `ET-01.1`.

### ET-01.3 — Обновить уязвимые зависимости

Статус: `DONE` (2026-08-14)

- обновить транзитивный `js-yaml` до исправленной версии без нарушения
  совместимости Astro/MDX;
- обновить dev/tooling chains `brace-expansion` и
  `wrangler`/`miniflare`/`undici`;
- сравнить lockfile, повторить полный quality pipeline и `pnpm audit`;
- не применять принудительные dependency fixes без анализа breaking changes.

Зависимость: `ET-01.2`. Обнаруженные уязвимости относятся к build/tooling
цепочкам и не являются удалённо вызываемыми endpoint статического сайта, но
должны быть устранены до production-релиза.

Историческая запись `wrangler`/`miniflare`/`undici` сохранена как evidence
выполненного на тот момент dependency remediation. Позднее Cloudflare deployment
был выведен из эксплуатации, а Wrangler и связанные deployment dependencies
удалены; текущий production provider — GitHub Pages.

## ET-02 — Единая модель публикации уроков

Статус: `DONE` (2026-08-14)

- вывести доступность каталога из опубликованного Content Collection либо
  ввести один явно проверяемый manifest;
- прекратить жёсткую отправку нескольких карточек на `mesh-current-method`;
- заменить обязательный `MeshLessonIsland` универсальной границей урока;
- сохранить существующий урок и три уровня без регрессии;
- добавить contract-тесты соответствия каталога опубликованным урокам и
  маршрутам RU/UK.

Зависимости: `ET-01`.

Критерий: требования FR-002 и FR-003 системной SPEC проверяются автоматически.

## ET-03 — Расширение учебного контента

Статус: `BLOCKED`

- пользователь выбирает следующую тему и предоставляет/подтверждает исходный
  материал;
- тема публикуется парой RU/UK по `CONTENT_GUIDE.md`;
- формулы, схема, SEO и три уровня проверяются отдельно;
- каждая тема выполняется отдельным ограниченным подэтапом.

Зависимость: `ET-02`.

Не выбирать тему и не достраивать учебные исходные данные без пользователя.

Блокер: выбранная пользователем следующая тема и подтверждённые исходные материалы.

## ET-04 — Browser-проверка интерактива

Статус: `DONE` (2026-08-14)

- добавить browser/integration проверки восстановления query state;
- проверить клавиатуру, accessibility, мобильный layout и обе темы;
- проверить согласованность UI с unit-tested математической моделью;
- только после этого добавлять новые инструменты по отдельным feature-SPEC.

Результат: добавлены воспроизводимые Chromium-проверки RU/UK-маршрутов, query/hash,
темы, клавиатуры, accessible names, live region и mobile layout 390×844. Скриншоты
прикладываются к test-results и не хранятся в Git.

### ET-04.2 — Неблокирующая загрузка web-font

Статус: `DONE` (2026-08-14)

Блокирующий Google Fonts `@import` удалён из критического CSS. DM Sans и Manrope
подключаются из `BaseLayout` как progressive enhancement, а детерминированный
Playwright-тест удерживает запрос Google CSS и подтверждает быстрый первый рендер
на системных fallback-шрифтах.

Зависимость: `ET-01.2`.

### ET-04.3 — Service worker update и offline-контракт

Статус: `DONE` (2026-08-14)

- проверить получение новой версией service worker контроля над открытым клиентом;
- проверить offline-reload ранее открытого маршрута;
- проверить offline fallback для неизвестного маршрута;
- исключить 404/private/API из кэша и сохранить чужие cache namespaces;
- при подтверждённом изменении стратегии обновить cache key.

Зависимость: `ET-04`.

## ET-05 — Production-модель кабинета

Статус: `BLOCKED`

Сначала пользователь выбирает допустимую модель: оставить публичный Jitsi для
несекретных занятий, настроить защищённый Jitsi либо проектировать собственный
backend/доступ. После решения нужны feature-SPEC, privacy/security review и
проверки входа/повторного подключения.

Блокер: требования доступа, хранения и провайдер видеосвязи.

## ET-06 — Расписание консультаций

Статус: `BLOCKED`

- получить рабочий публичный URL Cal.com либо выбрать альтернативу;
- проверить `https` URL, локализованный fallback и мобильный переход;
- OAuth/sync добавлять только при подтверждённой необходимости и минимальных
  scopes.

Блокер: аккаунт и публичный booking URL пользователя.

## ET-07 — Платежи

Статус: `BLOCKED`

Выполняется только по `../specs/features/payments-and-booking.spec.md` после
закрытия всех предусловий: юридическая модель, страны, валюты, возвраты, тип
услуги и провайдер. Реализация включает hosted checkout, idempotent backend,
проверенный webhook, RU/UK состояния и security review.

## ET-08 — Завершение public release hardening

Статус: `COMPLETED` (`deployed`, 2026-08-31)

- GitHub Pages verify/deploy run `33387890612` на SHA `d22b597` успешно
  опубликовал checked artifact по адресу
  `https://zabulaaleksey.github.io/electro-tutor/` с base `/electro-tutor/`;
- обязательные pre-deploy quality gates этапа `TUTOR-06` выполнены локально и в CI;
- quality/security/responsive/PWA live checklist выполнен в Chromium;
- accepted versioned E2E подтвердил update уже контролируемого клиента, а live
  update-check подтвердил activated production controller и cache namespace;
- любые следующие production changes/deploy выполнять только по явной команде
  пользователя.

Зависимость: `TUTOR-06`; прежний внешний blocker выбора provider/domain снят
миграцией на GitHub Pages 2026-08-28.

## AI-native platform track — после stabilization/public release

Новый track детализирует дальнейшее развитие; после закрытия `TUTOR-06`, `ET-08`,
`ET-09.1..4`, `ET-10.1..2` и независимый bounded sidecar `ET-RTC-001`
завершены. Sidecar изолировал существующий public Jitsi за сменной границей,
не переупорядочивая platform-track. Текущий selector задан в docs/STAGES.md: независимый ET-14.1 verified и уже интегрирован в main после real DB/worker/browser acceptance; ET-14.2 policy ACCEPTED; implementation integrated in local main19c6ea2 and live-verified. ET-10.3 verified: ранее принятая manual RU/UK voice acceptance PASS
восстановлена в TESTING/UA-19 2026-10-02; ET-03 и внешние решения
ET-05..07 также не закрыты.
Канонические инварианты и открытые решения находятся в
`../specs/features/ai-native-tutoring-platform.spec.md`; detailed stage
contracts — в `STAGES.md`.

### Dependency graph

```text
TUTOR-06 → ET-08 → ET-09.1 → ET-09.2 → ET-09.3 → ET-09.4
                     └→ ET-RTC-001 (bounded replaceability sidecar)
                                            ↓
ET-10.1 → ET-10.2 → ET-10.3 → ET-11.1 → ET-11.2
                                            ├→ ET-11.3 → ET-11.4 → ET-11.5
                                            └→ ET-12.1 → ET-12.2 → ET-12.3
                                                               → ET-12.4 → ET-12.5 → ET-12.6

ET-12.2 + ET-11.1 → ET-13.1
ET-13.1 + ET-11.4 + ET-11.5 → ET-13.2 → ET-13.3

ET-10.1 + ET-09.2 → ET-14.1 → ET-14.2 → ET-14.3
                                          └→ ET-14.4

ET-10.1 + external decisions → ET-15.1 → ET-15.2 → ET-15.3 → ET-15.4
                                                         → ET-15.5 → ET-15.6
ET-13.3 + ET-14.1 → ET-16.1 → ET-16.2
ET-13.3 + ET-11.2 + ET-16.1 → ET-16.3

ET-12.6 + ET-10.3 → ET-17.1
ET-13.3 → ET-17.2 → selected integration stages ET-17.3 or ET-17.4
ET-12.6 + ET-13.2 + ET-14.2 → ET-18.1 → ET-18.2
```

Стрелка показывает prerequisite на момент запуска, а не разрешение начать
несколько будущих stages сейчас. Перед переводом любого record в `in_progress`
его dependencies должны иметь terminal evidence.

### ET-09 — Platform foundations (`FOUNDATION_NOW`)

- **ET-09.1 — Architecture/reuse audit и platform contract.** Статус:
  `COMPLETED (validated locally, 2026-08-31)`. Gap/reuse/conflict audit, target
  modular monolith, data/security/integration boundaries, ADR-019/020/021 и
  traceability зафиксированы; backend не реализован.
- **ET-09.2 — Backend/API/DB walking skeleton.** Статус:
  `COMPLETED (validated locally, 2026-08-31)`. Один
  reproducible client/command → `/api/v1` → PostgreSQL 17 path, Alembic,
  separate roles, diagnostics и local/CI parity по ADR-019.
- **ET-09.3 — Identity/OIDC vertical slice.** Статус:
  `COMPLETED (validated locally, 2026-09-08)`. Отдельные Tutor DEV realm/public
  client, Authorization Code + PKCE S256, opaque server session, stable
  `(issuer, subject)`, protected `/me` и logout подтверждены real Keycloak /
  PostgreSQL / Chromium evidence без mutation MathMorph.
- **ET-09.4 — Profiles, capabilities и audit baseline.** Статус:
  `COMPLETED (validated locally, 2026-09-14)`.
  Approved feature-SPEC/ADR-023 фиксируют private composable Student/Tutor
  profiles, trusted account grant, server-side capability calculation и atomic
  audit. Runtime order: audit foundation → internal Account boundary →
  grant/evaluator → profiles → HTTP → RU/UK E2E; `ET-09.4a` и prerequisite
  `ET-09.4b0` и trusted grant/evaluator `ET-09.4b` verified. Profiles
  `ET-09.4c` session-bound DB principal и `ET-09.4d` Application/HTTP ownership
  paths completed/verified; `ET-09.4e` RU/UK UI + exact two-user AUTHZ E2E
  подтверждён manual secret-bearing terminal run с exit `0`.

### ET-10 — Booking, access и LessonSession (`FOUNDATION_NOW`)

- **ET-10.1 — TutorOffer и Booking для `FREE`/`EXTERNAL`.** Статус:
  `COMPLETED (validated locally, 2026-09-14)`; provider-independent
  SPEC/ADR-025, domain/PostgreSQL, private HTTP и RU/UK browser UI verified.
  Exact two-user Keycloak → API → PostgreSQL terminal phases passed with
  cleanup confirmation and exit `0`.
  Independent night same-version accept/cancel criterion:2 actual lock-contention cases PASS with atomic ledger/audit/grant/outbox/replay checks; ET-14.2 policy now ACCEPTED; selected integration tail is separate.
- **ET-10.2 — LessonAccessGrant.** Статус: `COMPLETED (validated locally,
  2026-09-15)`; time-bounded FREE/EXTERNAL grant, real PostgreSQL/HTTP
  authorization negatives and RU/UK three-identity Keycloak/browser terminal
  phase passed; runner cleanup and shell exit `0`, without payment provider.
- **ET-10.3 — LessonSession lifecycle и reload.** Статус:
  `VERIFIED`; Session v1/ADR-027 и ADR-028 tooling
  реализованы. UA-15 clone-only migration forward/reverse и archive/catalog
  parity сохраняют силу. UA-18 isolated `backend:check clone` на новой test DB
  закрыл 196 fast, 74 real integration, 9 catalog negatives, image build и
  `/live`/`/ready`, не затронув original volume. UA-18 reconciliation
  подтвердил public lesson shell и отдельную authorization boundary для
  Access/Session: пять access-only fixtures уточнены, RU/UK join-401
  regressions добавлены. Built Chromium 94 PASS/5 expected auth-phase skips;
  isolated Keycloak→API→disposable PostgreSQL Session E2E 1 PASS без skip,
  profile phase 7 PASS/3 expected skips. Objective RU/UK two-tab/keyboard/
  mobile/ARIA checks прошли; manual RU/UK voice/screen-reader acceptance
  PASS по ранее выполненной и принятой пользователем проверке (TESTING/UA-19).
  Внешние SQL callers legacy `read_booking_operation(uuid)` неизвестны, поэтому
  original DB replacement запрещён. UA-19 больше не блокирует ET-11.1;
  execution требует отдельного выбора и сверки остальных SPEC/DAG prerequisites.

### ET-11 — Timeline и persistent learning surface (`FOUNDATION_NOW/NEXT`)

- **ET-11.1 — Canonical time и versioned LessonEvent.** Статус: `PLANNED`.
- **ET-11.2 — LessonTopic, LessonAnchor и Navigator.** Статус: `PLANNED`.
- **ET-11.3 — Persistent lesson chat.** Статус: `PLANNED`.
- **ET-11.4 — Recoverable whiteboard collaboration.** Статус: `PLANNED`;
  CRDT/checkpoints только после отдельного evidence/ADR.
- **ET-11.5 — Circuit/formula semantic anchors.** Статус: `PLANNED`; текущий
  интерактив связывается с lesson domain без MathMorph compile-time dependency.

### ET-12 — Native realtime (`FEATURE_NEXT`)

Проект live tutoring в
`../specs/features/live-tutoring-session.spec.md` является
**draft reconciliation**, не approval и не новый execution selector.
Он переиспользует Booking → LessonAccessGrant → LessonSession и отделяет
scoped invite credential от общей application session. Media-путь нельзя
строить на публичной комнате `meet.jit.si`; ET-12.1 обязан доказать
provider-enforced room/role access и прямой bypass-negative. Текущий
dependency graph через ET-11.1/11.2 сохраняется, пока отдельное решение
не изменит prerequisites.

- **ET-12.1 — Realtime provider POC и ADR.** Статус: `PLANNED`; LiveKit —
  кандидат, а не заранее объявленный production choice. Jitsi допускается
  как кандидат только на контролируемом token-required deployment после
  реального room/role/bypass proof; provider, region, privacy/cost и
  revoke/kick capability остаются открытыми решениями.
- **ET-12.2 — Authorized media room.** Статус: `PLANNED`; backend-issued
  short-lived token и real browser → API → provider path. Предлагаемая
  декомпозиция: `ET-12.2a` authenticated tutor/student + minimal embedded
  video, затем `ET-12.2b` opaque invite → scoped student access → тот же
  защищённый media path; каждый slice имеет собственный живой E2E и
  негативные authorization tests. Не менять `LESSON_SHELL_V1` молча.
- **ET-12.3 — Device management и screen share.** Статус: `PLANNED`;
  endpoint отделён от participant Account и может быть deferred из первого
  live tutoring MVP.
- **ET-12.4 — Reconnect и full session restoration.** Статус: `PLANNED`;
  проверять свежий grant и не превращать disconnect в Session END.
- **ET-12.5 — TURN, adaptive media и quality telemetry.** Статус: `PLANNED`;
  production topology/cost требует решения.
- **ET-12.6 — Waiting room, presence и moderation.** Статус: `PLANNED`;
  trusted provider events → endpoint observations → tutor status и
  attendance history; iframe events подтверждают только локальный UI.
  Hosted student/tutor acceptance после этих slices остаётся отдельным
  terminal gate; draft ET-12.7 из feature-SPEC не вводится в DAG до
  решения о production topology.

### ET-13 — Recording, replay и search (`FEATURE_NEXT/LATER`)

- **ET-13.1 — Recording consent/provider/object storage.** Статус:
  `BLOCKED` до legal/retention/storage decisions.
- **ET-13.2 — Synchronized replay foundation.** Статус: `PLANNED` после real
  recording и recoverable collaboration.
- **ET-13.3 — Transcript и searchable lesson.** Статус: `BLOCKED`; provider,
  privacy и cost являются незакрытыми входными решениями.

### ET-14 — Notifications и background jobs (`FEATURE_NEXT`)

- **ET-14.1 — Domain events, jobs/outbox и in-app inbox.** Статус: VERIFIED
  на локальной feature-ветке после clean/upgrade/rollback DB и live browser
  acceptance; feature commits теперь достижимы из local `main` (проверено при recovery audit на `main@f25214e`). Production deploy не подтверждён.
- **ET-14.2 — Preferences, timezone и reminders.** Policy ACCEPTED (ADR-033); implementation and terminal isolated tests VERIFIED; integrated in local main19c6ea2 after explicit approval, no manual blocker. Exact account routes/evidence/NEXT — docs/STAGES.md.
- **ET-14.3 — Secure Telegram linking и delivery adapter.** Статус:
  `BLOCKED` до bot/test-channel credentials и privacy decision.
- **ET-14.4 — Calendar/email/Web Push adapters.** Статус: `OPTIONAL`; каждый
  channel запускается отдельным bounded slice после выбора provider.

### ET-15 — Platform payments и marketplace (`FEATURE_LATER`)

- **ET-15.1 — Legal/provider/funds-flow decision.** Статус: `BLOCKED`; закрывает
  решения `ET-07`, но не имитирует их наличие.
- **ET-15.2 — Hosted checkout, verified webhook и paid grant.** Статус:
  `PLANNED` после `ET-15.1`.
- **ET-15.3 — Stripe Connect, append-oriented ledger и reconciliation.**
  Статус: `PLANNED` после basic payment evidence.
- **ET-15.4 — Payout policy и idempotent release.** Статус: `PLANNED`.
- **ET-15.5 — Cancellation и refund policies.** Статус: `PLANNED`.
- **ET-15.6 — Dispute hold и resolution.** Статус: `BLOCKED` до отдельного
  compliance/operator policy approval.

### ET-16 — Post-lesson AI (`FEATURE_LATER`)

- **ET-16.1 — Bounded AI context и anchored summary.** Статус: `BLOCKED` до
  provider/privacy/cost decisions.
- **ET-16.2 — Homework/assessment proposals.** Статус: `PLANNED`; AI не
  переписывает authoritative state silently.
- **ET-16.3 — Search Assistant / «покажи где».** Статус: `PLANNED`; ответ
  приводит Navigator к transcript/timeline/anchor evidence.

### ET-17 — Scale и explicit integrations (`FEATURE/INTEGRATION_LATER`)

- **ET-17.1 — Group lesson и observer capabilities.** Статус: `BLOCKED` до
  capacity/cost/moderation decisions.
- **ET-17.2 — Versioned lesson export/Application API.** Статус: `PLANNED`.
- **ET-17.3 — MathMorph formula interchange adapter.** Статус: `OPTIONAL`;
  отдельные repositories/identity/database сохраняются.
- **ET-17.4 — Shared identity integration.** Статус: `OPTIONAL`, сейчас
  `BLOCKED` до межпроектного решения; не изменяет MathMorph realm/client автоматически.

### ET-18 — Production operations (`FEATURE_LATER`)

- **ET-18.1 — Core platform threat/privacy/retention hardening.** Статус:
  `PLANNED` для первого release bundle через `ET-12.6`, `ET-13.2` и
  `ET-14.2`; это не замена security reviews предыдущих slices.
- **ET-18.2 — Core backend/realtime production rollout и recovery.** Статус:
  `BLOCKED` до hosting, backup/restore, SLO, cost budget и operator decisions.

## Candidate directions после planned track

- Course/Module/LessonMaterial, self-study и Personal Learning Memory;
- платные цифровые материалы, subscriptions и content commerce;
- дополнительные интерактивные лаборатории и FieldLab/Multiphysics;
- Chronicle, Evidence Ledger и Coursework Foundry adapters;
- external video fallback, offline/local-first и Wi-Fi/Home Mesh;
- local models, LangGraph/CrewAI и advanced learning orchestration;
- product analytics только с отдельным privacy/consent contract.

Эти направления классифицированы как `INTEGRATION_LATER` или `EXPERIMENTAL` и
не являются launchable stages. Для каждого сначала нужен отдельный refinement,
SPEC/ADR, dependency check и явное одобрение.

## ET-RC1 — Productization / Release Candidate 1

Статус: DONE / RC1_READY, validated locally 2026-10-02. Approved bounded consolidation campaign completed; detailed derived report — docs/notes/productization-report.md, receipt — docs/evidence/rc1/readiness.json. Следующий конкретный этап — ET-18.2 bounded staging/hosting/runtime plan. No production deployment or release publication.  ET-14.2 is locally merged in main19c6ea2 with fresh live reminders/inbox PASS; closed UA-19/voice/policy gates retained. Current stage/automatic findings/NEXT — STAGES ET-RC1; requirements — productization-rc1.spec.md. No new large course/media/payments/native wrapper.

ET-CI-001 verified2026-10-30: source `c9a43fbe0149aae5072b02cd04d7268bc743397a`, [GitHub Actions](https://github.com/ZabulaAleksey/electro-tutor/actions/runs/41025558068) verify/deploy SUCCESS; Cloudflare `a1db51d3-6979-4112-a33e-a007055ef99b` SUCCESS. Backend/full frontend gates и primary HTTPS acceptance PASS. CI-01 закрыт;9LOW/MODERATE остаются вне обязательного HIGH threshold. Подробности — выбранный STAGES record.

ET-UI-008: local icon menu/persistent RU-UK preference and real worker status implemented. Targeted9E2E and public MVP16PASS/2conditional skips; four full-home failures resolved with56/56 full consumer checks. Sourcef38b069 merged/pushed; Cloudflare production00eee74a verified with18hosted functional PASS/2conditional skips. Historical visual baselines remain separate; see STAGES.

ET-UI-008 visual follow-up completed2026-11-09:96reviewed platform references; MVP30PASS/2existing skips perOS and on final primary HTTPS. Source d62d271 merged/pushed; GitHub42607491526 verify/deploy SUCCESS (root284PASS/6SKIP, production MVP30PASS/2SKIP), Cloudflare production082fc435 verified. Prior12visual cases,3old CI setup failures and2production base-path test failures resolved without weakened assertions. Exact evidence and manual limits in STAGES.

## Продолжение конструктора — ET-CE-PARALLEL-001

После завершённого мастера универсальных лабораторий добавлен независимый slice выбора двухполюсного участка: элемент, группа и вся ветвь используют одну операцию parallel attachment. Математическое RLC-представление отдельно от исходного документа. Этап завершён и выпущен вместе с проверенной security-remediation DEP-PICOMATCH-001: полный verify/CI и оба production hosts PASS. Точный source/receipt — в STAGES; прежний master не возобновляется.
