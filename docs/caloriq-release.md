# CaloriQ 1.1.0

## Для пользователей

- В CaloriQ теперь можно записать КБЖУ всей тарелки. Например, 400 г домашнего супа с 320 ккал запишутся как 320 ккал. Ввод на 100 г доступен в той же форме.
- В «Моих продуктах» можно сохранить КБЖУ одной штуки или порции, выбрать количество и добавить несколько продуктов одним действием.
- Дневник и «Повторить» показывают сохранённое количество. Записи прошлых дней сохраняют значения на момент добавления.
- «План питания» показывает цель и фактическое питание. Кнопка «Съедено» записывает выбранное количество в дневник.
- Для оценки ИИ можно сверить ссылку на карточку товара. Если магазин публикует варианты от нескольких производителей, нужно выбрать тот, который указан на упаковке.
- Светлая и тёмная темы используют нейтральные поверхности и зелёный цвет для главных действий. У CaloriQ новый значок с вилкой и ножом.

## Реализация

| Область     | Изменения                                                                                                                                                                                                                                                                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ручной ввод | Два режима с программным пересчётом по известной массе, дата, время, приём пищи, отдельное сохранение в каталог или дневник. Граммы, объём, штука и своя порция.                                                                                                                                                                                |
| Каталог     | Поиск, категории, популярность, недавние, избранное, предупреждение о дубле, количественные кнопки, набор продуктов с общим КБЖУ. Сохранение из базового каталога, результатов ИИ, истории и известных карточек.                                                                                                                                |
| История     | Количество и единица в снимке записи, редактирование, повторение, шаблоны и передача друзьям. Обновление КБЖУ ранее подтверждённого продукта требует редактирования его карточки.                                                                                                                                                               |
| Планировщик | Планирование продуктов и рецептов, текущая цель профиля, факт из дневника, компенсация тренировок, добровольный пересчёт оставшихся порций и список покупок. Повторное нажатие «Съедено» для того же блюда использует идентификатор одной фактической записи. Семейные порции рассчитываются пропорционально введённым целям других участников. |
| Источники   | Запрос Tavily можно сузить по домену магазина. Проверенные поля извлекаются из публичного JSON-LD карточки. Ссылка проходит проверку HTTPS, хоста и порта. Переход по перенаправлениям запрещён. Ответы ограничены по размеру и времени, есть суточная квота и кэш повторных запросов клиента.                                                  |
| ИИ          | Точное совпадение продукта для автоматической подстановки, отдельно показаны ссылки и приблизительные результаты. Сохраняется измеренная единица. Число ккал с этикетки сохраняется, формула по БЖУ даёт предупреждение. Если на этикетке указаны только кДж, пересчёт выполняет приложение. Числа на 100 мл остаются объёмными.                |
| Дизайн      | Общие поверхности, навигация, управление добавлением и верхние панели. Калории и дневная цель выше второстепенных показателей. SVG, favicon, 192/512 px, maskable, Apple Touch Icon, быстрые действия и экраны запуска с единым знаком.                                                                                                         |

### Данные и совместимость

База по-прежнему использует Dexie v1 и имя `dnevnik`. Поля `Food.portion`, `EntryItem.quantity`, `TemplateItem.quantity` и данные источника опциональны. Индексы, загрузку существующего профиля и прежние идентификаторы менять не потребовалось. Масса неизвестной штуки не показывается как измеренная. Планы записываются отдельными ключами `foodPlan:` в `settings` и входят в действующие механизмы резервного копирования и обмена. Резервный JSON со снимками порций проверен восстановлением в тесте. Для сохранения фото, публикации и аккаунтов используются прежние интеграции.

### Проверенные карточки

| Публичная карточка                                                                                                                     | Результат извлечения                                |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [Борщ с говядиной, ВкусВилл](https://vkusvill.ru/goods/borshch-s-govyadinoy-42530/)                                                    | 6 отдельных наборов на 100 г, от 40,5 до 71,3 ккал. |
| [Капуста квашеная, ВкусВилл](https://vkusvill.ru/goods/kapusta-kvashenaya-29812/)                                                      | 3 набора на 100 г, от 22,9 до 34,1 ккал.            |
| [Курица с картофельным хашбрауном в тортилье, ВкусВилл](https://vkusvill.ru/goods/kuritsa-s-kartofelnym-khashbraunom-v-tortile-79662/) | 3 набора на 100 г, от 238,7 до 260,5 ккал.          |

Действующий `/api/search` возвращал HTTP 503 `search_unavailable` для Goodmix, «Даёшь», хачапури Пятёрочки, Яндекс Еды, Яндекс Лавки, Магнита и Перекрёстка. Секрет `SEARCH_API_KEY` отсутствует в привязках рабочего Worker. Обращение к Open Food Facts по
Goodmix вернуло HTTP 503, по «Даёшь» истекло время ожидания. По этим запросам нет подтверждённых значений. На публичной странице Яндекс Лавки открывается витрина. Фактическое извлечение КБЖУ конкретного товара Яндекс Лавки и Яндекс Еды остаётся непроверенным. Другие торговые сети входят в правила доменного поиска, а их данные принимаются при наличии читаемых структурированных полей. Open Food Facts продолжает работать через существующий поиск и штрихкод.

### Сборки и состояние публикации

- Исходный код сборок: `757e996d6d85` в ветке `caloriq-modernization`. В PWA и Android номер релиза `1.1.0`.
- `npm run lint` и `tsc -b` прошли. В рабочем `npm audit --omit=dev` после обновлений 0 известных
  уязвимостей.
- Production Web прошла сборку и проверку бюджета 209,3 из 300 КБ gzip. Android — 208,9 из 300 КБ gzip.
- Контраст подписей БЖУ и клетчатки в светлой теме на основном фоне составил 5,54:1–5,91:1. Проверка
  охватывает четыре цвета подписей.
- APK подписан тем же сертификатом, что и опубликованный 1.0.5. Идентификатор `dev.andrikm12345.eat`
  сохранён, `versionCode` увеличен с 10005 до 10100. Контрольная сумма APK SHA-256
  `101b2c555106727344742a763c8615803caa4fdfa22ced572bf6c6c45ec97fa0`.
- Контрольная сумма архива веб-сборки SHA-256
  `8853045f87e4fd0e4b732305cee07899943acfd1ba3042a891f1b436cfcfd6ba`.
- Первый полный прогон: 829 из 832. Три обнаруженных расхождения исправлены, повторный прогон по
  затронутым файлам: 31 из 31. Следующий полный прогон: 828 из 832. В четырёх UI-тестах проверки
  ожидали элементы штрихкода, тренировок, взвешивания и пересчёта цели. Повтор этих четырёх файлов
  с одним воркером — 30 из 30. Целевые проверки порций, планировщика, истории и источников — 29 из 29.
- При продолжении полный прогон `npm test -- --maxWorkers=2 --testTimeout=15000 --coverage.reportOnFailure`
  завершил все 847 тестов успешно. Порог покрытия остановил команду на одной ветви `microAdvice.ts`
  (99,91%). После добавления одного регрессионного теста в этом модуле прошли 6 из 6 тестов, включая
  новый. Объединение отчётов V8 для неизменившегося рабочего кода дало 100% для инструкций, ветвей,
  функций и строк доменного слоя: 1536/1536, 1216/1216, 350/350 и 1237/1237 соответственно.
  Пороги и настройки проверки покрытия сохранены.
- Chromium: порция 400 г с 320 ккал, набор продуктов и перенос половины порции в дневник на 320 px.
  Отдельно проверены имя и идентификатор PWA, иконки, зарегистрированный Service Worker и загрузка
  дневника без сети. При обновлении PWA 1.0.5 → 1.1.0 на одном адресе старая запись IndexedDB
  сохранилась и читалась офлайн. Превью фотографии сохранилось после браузерной имитации возврата.
- Wrangler 4.170.0 успешно упаковал Worker с существующей конфигурацией Better Stack в режиме
  `deploy --dry-run`. Better Stack не вернул ошибок за последние 24 часа при фильтре по точной активной
  версии. Отдельно отправлено синтетическое событие `CaloriQReleaseSmokeCheck` в окружение
  `caloriq-verification`. Приём вернул HTTP 200, событие найдено в журнале приложения `dnevnik`.
- Активный веб-релиз — `1.0.5+2026-12-04.58eee6f`, `/api/health` отвечает `{"ok":true}`.
  Активный файл обновлений Android — 1.0.5. Публикацию блокируют отсутствие ключа Tavily и оставшиеся проверки на устройствах. Канал обновлений Android продолжает выдавать 1.0.5.
- Точка отката — существующий рабочий релиз 1.0.5, версия Worker
  `f7bcd915-a4e0-4eba-85cf-bac2dc913eb2` и Git-коммит `58eee6f981ff04e4bb4c2b554104533bb4ceaab4`.
  При публикации через существующий Wrangler перед переключением следует ещё раз сверить активный Worker.
  Откат веб-версии возможен на зафиксированный Worker. Android принимает выпуск с большим
  `versionCode`, поэтому при откате поведения нужна новая подписанная сборка с увеличенным номером
  или действующая процедура отката обновлений без сброса данных.

### Дополнено при продолжении

- Участники семейного рациона записываются отдельными ключами. Параллельное добавление двух участников
  на разных устройствах сохраняет обоих. Удаление старого участника переносится через синхронизацию.
- Текстовый ввод использует подтверждённые личные порции. Например, 300 мл напитка с КБЖУ на 200 мл
  рассчитываются по объёму и сохраняются без вымышленного веса. Для старой карточки на 100 г экран
  показывает использованное допущение при пересчёте объёма.
- В Chromium запись из текста «Тестовый нектар 0,3 л» дала 141 ккал и 300 мл. Отдельно через
  интерфейс проверены добавление участника, сохранение после перезапуска и удаление.
- Авторизованная проверка прямой ссылки работает с отключённым Tavily в интеграционном тесте.
  Для поиска по названию Tavily отвечает HTTP 401 без ключа. В рабочем Worker и Cloud-среде ключ
  отсутствует. Доступ к перечню секретов GitHub Actions отклонён с HTTP 403.

### Оставшаяся проверка

- Полный сценарий доступности Tavily и сопоставления запроса с карточкой через рабочий Cloudflare Worker.
- Установка и обновление с ранее установленной версии на физических iOS и Android, включая системную галерею. Исчезновение фото после возврата из Android PWA не воспроизведено в браузерном сценарии с доступной эмуляцией.
- Проверка одновременного изменения одной и той же цели профиля на двух физических устройствах.
  Конкурентные изменения списка участников проверены с двумя базами IndexedDB и действующим
  форматом синхронизации. Цели других участников вводятся из их дневников вручную.
- Сравнение HTML-языков и методов маркировки всех торговых площадок. Произвольные сайты производителей не загружаются сервером.
- Уточнение по несовместимым значениям после смены рецептуры. Автоматический поиск не пересматривает вручную подтверждённую карточку.

### Проверка поиска и сборок от 10 декабря

- Серверный обработчик CaloriQ с тестовой учётной записью и реальным Tavily вернул HTTP 200
  на запросы Goodmix, «Даёшь», хачапури Пятёрочки, Яндекс Еды, Яндекс Лавки, Магнита и
  ВкусВилла. В исходной выдаче для артикула 42530 нужная карточка была пятой. Результаты
  поиска сами по себе не подтвердили КБЖУ этих продуктов.
- В ревизии `1d2c55d` проверка карточек учитывает точный артикул. Для ВкусВилла индексируемые
  адреса одного товара приводятся к каноническому адресу, повторная загрузка исключается.
  На экране уточнения сохраняются все варианты КБЖУ из прочитанной карточки. Модель получает
  указание запросить производителя. Переход по перенаправлениям остаётся запрещён.
- Для [борща с говядиной, артикул 42530](https://vkusvill.ru/goods/borshch-s-govyadinoy-42530/)
  HTML канонической карточки вернул HTTP 200. Парсер извлёк шесть отдельных наборов пищевой
  ценности на 100 г. Извлечение на рабочем Cloudflare Worker ещё не проверено.
- Веб и APK собраны из `1d2c55d` как `1.1.0+2026-12-10.1d2c55d`. Бюджет начальной
  загрузки составил 209,4 КБ gzip для веба и 208,9 КБ для APK при лимите 300 КБ.
  Упаковка Worker через `wrangler deploy --dry-run` завершилась успешно. Веб-сборка
  использует тот же адрес приёма ошибок Better Stack, что и предыдущая сборка.
- APK `dev.andrikm12345.eat`, `versionCode=10100`, подписан тем же сертификатом, что и
  1.0.5. SHA-256 APK `89383828977f468b80a826bbc0bc411e54f9bf50f6a2f8e75b318288824bddd5`.
  SHA-256 веб-архива `dbbb316138a0ca63fdad6390ae7b00013bba5a0163ae72834a17e424d1360b74`.
  Обновление не опубликовано.
- Полный прогон прошёл с кодом 0. Пройден 851 тест в 122 файлах, ошибок нет.
  Покрытие доменного слоя — 100% по всем четырём метрикам. TypeScript, ESLint и
  форматирование проверены. Три регрессионных теста проверяют выбор артикула,
  канонический адрес карточки и сохранение вариантов производителя.

### Публикация 10 декабря

- Веб-версия `1.1.0+2026-12-10.1d2c55d` опубликована на [CaloriQ](https://eat.andrikm12345.workers.dev).
  Активная версия Worker — `1e10c5d6-b546-43da-bf17-58351aebbb25`. Точка отката с подключённым
  Tavily — `acd3952f-38c7-4912-8679-3487f6305de7`.
- [Публичная ссылка APK](https://eat.andrikm12345.workers.dev/apk) и канал Android выдают 1.1.0.
  Проверены контрольная сумма фактически скачанного APK, ответ `/api/health` и имя CaloriQ в
  публичном манифесте PWA. Запросы без входа к поиску, ИИ и синхронизации отклоняются с HTTP 401.
- Физические Android и iPhone и авторизованный вызов Tavily на рабочем сайте остаются непроверенными.

### Скриншоты

| Экран                   | До                                                    | После                                                |
| ----------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| «Сегодня», светлая тема | [Открыть](caloriq-screenshots/before-light-today.png) | [Открыть](caloriq-screenshots/after-light-today.png) |
| «Сегодня», тёмная тема  | [Открыть](caloriq-screenshots/before-dark-today.png)  | [Открыть](caloriq-screenshots/after-dark-today.png)  |
| «Ещё»                   | [Открыть](caloriq-screenshots/before-light-more.png)  | [Открыть](caloriq-screenshots/after-light-more.png)  |
| Каталог                 | [Открыть](caloriq-screenshots/before-light-foods.png) | [Открыть](caloriq-screenshots/after-light-foods.png) |

[Ручной ввод](caloriq-screenshots/after-light-manual.png) · [Выбранные продукты](caloriq-screenshots/after-light-cart.png) · [План питания](caloriq-screenshots/after-light-planner.png) · [Проверка КБЖУ](caloriq-screenshots/after-dark-review.png).

### Модули и файлы

Новые рабочие модули: `server/retailEvidence.ts`, `src/services/portions.ts`, `src/services/planner.ts`,
`src/features/planner/PlannerPage.tsx`. Из оформления удалены `src/features/today/SeasonLayer.tsx` и
`src/features/today/season.module.css`. Список файлов ниже относится к исходной ревизии рабочего
приложения `58eee6f981ff04e4bb4c2b554104533bb4ceaab4`.

```text
M	README.md
M	android/app/src/main/AndroidManifest.xml
M	android/app/src/main/java/dev/andrikm12345/eat/MainActivity.java
M	index.html
M	package-lock.json
M	package.json
M	public/boot-check.js
M	public/favicon.svg
M	public/icons/apple-touch-icon.png
A	public/icons/caloriq.svg
M	public/icons/icon-192.png
M	public/icons/icon-512.png
M	public/icons/icon-maskable-512.png
M	public/icons/shortcut-add-96.png
M	public/icons/shortcut-scan-96.png
M	public/icons/shortcut-weight-96.png
M	public/splash/dark-1125x2436.png
M	public/splash/dark-1170x2532.png
M	public/splash/dark-1179x2556.png
M	public/splash/dark-1290x2796.png
M	public/splash/dark-750x1334.png
M	public/splash/dark-828x1792.png
M	public/splash/light-1125x2436.png
M	public/splash/light-1170x2532.png
M	public/splash/light-1179x2556.png
M	public/splash/light-1290x2796.png
M	public/splash/light-750x1334.png
M	public/splash/light-828x1792.png
M	scripts/gen-brand.cjs
A	server/retailEvidence.test.ts
A	server/retailEvidence.ts
M	server/sharedItem.ts
M	server/webSearch.test.ts
M	server/webSearch.ts
M	src/ai/ai.test.ts
M	src/ai/labelMicros.test.ts
M	src/ai/prompts.ts
M	src/ai/validators.ts
M	src/domain/cook.test.ts
M	src/domain/macros.test.ts
M	src/domain/mealText.ts
M	src/domain/microAdvice.test.ts
M	src/domain/microAdvice.ts
M	src/domain/off.ts
M	src/domain/price.test.ts
M	src/domain/search.test.ts
M	src/domain/search.ts
M	src/domain/topUp.test.ts
M	src/domain/topUp.ts
M	src/domain/types.ts
M	src/features/add/AddSheet.module.css
M	src/features/add/AddSheet.tsx
M	src/features/add/FoodRow.tsx
M	src/features/add/PerPiece.test.tsx
M	src/features/add/PortionPage.tsx
M	src/features/add/RepeatPage.tsx
M	src/features/add/SearchPage.tsx
M	src/features/add/add.module.css
M	src/features/add/addTiles.ts
M	src/features/ai/Ai.test.tsx
M	src/features/ai/AiPhotoPage.tsx
M	src/features/barcode/BarcodePage.tsx
M	src/features/entry/EntryPage.tsx
M	src/features/foods/FoodEditPage.tsx
M	src/features/foods/FoodForm.tsx
M	src/features/foods/FoodsPage.tsx
A	src/features/foods/ManualPortion.test.tsx
M	src/features/friends/sharedItem.ts
M	src/features/more/menu.ts
A	src/features/planner/PlannerPage.tsx
M	src/features/recipes/RecipeEditPage.tsx
M	src/features/review/ReviewPage.tsx
M	src/features/today/DayFlow.tsx
M	src/features/today/DayHero.tsx
D	src/features/today/SeasonLayer.tsx
M	src/features/today/dayHero.module.css
D	src/features/today/season.module.css
M	src/i18n/ru.ts
M	src/routes.tsx
M	src/services/aiClarify.ts
M	src/services/aiFood.ts
M	src/services/barcodeWeb.ts
M	src/services/cook.ts
M	src/services/drinkAdditions.ts
M	src/services/entries.ts
M	src/services/localMeal.ts
M	src/services/mealParts.test.ts
M	src/services/mealParts.ts
M	src/services/pieces.test.ts
A	src/services/planner.test.ts
A	src/services/planner.ts
A	src/services/portions.test.ts
A	src/services/portions.ts
M	src/services/recipes.ts
M	src/services/review.test.ts
M	src/services/review.ts
M	src/services/sharedItems.ts
M	src/services/webSearch.ts
M	src/state/review.ts
M	src/styles/tokens.css
M	src/ui/BackBar.module.css
M	src/ui/BackBar.tsx
M	src/ui/BottomNav.module.css
M	src/ui/BottomNav.tsx
M	src/ui/BottomSheet.module.css
M	src/ui/BottomSheet.tsx
M	src/ui/Fab.module.css
M	src/ui/ToastHost.module.css
M	src/ui/sky/SkyHeader.tsx
M	src/ui/sky/sky.module.css
M	src/ui/sky/useSky.ts
M	vite.config.ts
A	docs/caloriq-release.md
A	docs/caloriq-screenshots/after-dark-review.png
A	docs/caloriq-screenshots/after-dark-today.png
A	docs/caloriq-screenshots/after-light-cart.png
A	docs/caloriq-screenshots/after-light-foods.png
A	docs/caloriq-screenshots/after-light-manual.png
A	docs/caloriq-screenshots/after-light-more.png
A	docs/caloriq-screenshots/after-light-planner.png
A	docs/caloriq-screenshots/after-light-today.png
A	docs/caloriq-screenshots/before-dark-today.png
A	docs/caloriq-screenshots/before-light-foods.png
A	docs/caloriq-screenshots/before-light-more.png
A	docs/caloriq-screenshots/before-light-today.png
```
