---
name: electrotutor-staging
description: Проверка и доставка изменений ElectroTutor на staging.electrotutor.org, включая команды МДП, deploy и «разверни».
---

Применяй [контракт SF-01…04](../../../specs/features/pre-deploy-quality-gates.spec.md) и [порядок доставки](../../../README.md#staging-first).
Сверь origin, выбранный stage и активный deployment Pages. Проверь конфигурацию Worker и отсутствие production bindings перед выгрузкой. В отчёте отдели приёмку Staging от разрешения на Production. При отсутствии разрешения завершай на Staging.
