[Русский](#политика-конфиденциальности) · [English](#privacy-policy)

# Политика конфиденциальности

«Впрок» работает локально без регистрации и аналитики. Расширение не записывает историю просмотров и не передаёт видео или настройки разработчику.

## Доступ к сайтам

При установке постоянного доступа к сайтам нет. При открытии окна на обычной HTTPS-странице «Впрок» ищет возможные встроенные плееры по видимым элементам страницы. В окно передаются только источники (протокол, хост и порт) без путей и параметров. «Подключить один раз» действует на странице и в доступных фреймах того же источника до перезагрузки. «Всегда на этом сайте» в настройках запрашивает постоянное разрешение для хоста сайта.

«Подключить плеер» запрашивает доступ к сайту и выбранному HTTPS-хосту плеера. Разрешения Chrome охватывают все порты хоста. Chrome хранит правила автоподключения локально. Расширение сохраняет выбранные хосты и пары источников для восстановления правил после обновления. Для встроенного плеера расширение сверяет оба источника, включая порты. Служебный скрипт на хосте плеера проверяет контекст встраивания. Буферизация запускается только для разрешённой пары. В настройках можно отключить плеер отдельно или весь сайт. Расширение снимает ненужные разрешения, сохраняя используемые другими правилами.

## Видео и сеть

Для подкачки расширение использует адреса из плейлиста. Серверы видео получают обычные запросы с IP-адресом и адресом фрагмента. Сайт может видеть изменения буфера. Подкачка расходует трафик даже на паузе. Фрагменты запрашиваются без HTTP-кеширования. В режиме «До конца» по умолчанию ближайшие фрагменты хранятся в оперативной памяти, дальние могут временно записываться в закрытое хранилище расширения (OPFS) в профиле браузера. В именах файлов нет адресов, названий видео или сайтов. Данные фрагментов передаются между плеером и расширением в пределах документа.

Загруженные фрагменты сохраняются для перемотки назад в пределах лимита кеша. Когда нужно место, первыми удаляются самые ранние фрагменты за текущей позицией. При закрытии или перезагрузке страницы, отключении режима или переходе на «Только память» расширение очищает дисковую очередь. Если очистка прервана, остатки могут сохраниться на диске до следующего запуска расширения. В инкогнито и при выборе «Только память» расширение не записывает видео на диск. Сам браузер и сайт могут кешировать данные отдельно.

## Настройки

Язык, тема, общий лимит кеша и настройки сайтов хранятся локально без синхронизации. Ключ настроек сайта содержит протокол, хост и порт без пути и параметров. Сброс настроек сайтов удаляет режимы и лимиты сайтов. Разрешения отключаются отдельно. В инкогнито доступно только разовое подключение. Изменения настроек вкладки хранятся в памяти сессии до закрытия вкладки или перезапуска расширения.

## Локальные обновления

Для распакованной установки таймер Chrome запускает проверку при старте браузера и затем каждые пять минут. Расширение читает файлы своей сборки без сетевых запросов. Оно хранит локально идентификаторы сборок для защиты от повторных перезапусков. Если найдена новая сборка, «Впрок» проверяет, заняты ли подключённые плееры. Ответ о занятости не сохраняется.

# Privacy policy

Vprok works locally without accounts or analytics. It keeps no watch history and sends no video or preferences to the developer.

## Site access

Installation grants no permanent site access. Opening the popup on a regular HTTPS page checks visible elements for possible embedded players. Only origins (scheme, host and port) reach the popup, without paths or query strings. Connect once covers the current page and accessible same-origin frames until reload. Always on this site in Settings requests persistent permission for the site host.

Connect player requests access to the site and the selected HTTPS player host. Chrome grants host access across all ports and saves automatic connection rules locally. Vprok stores chosen hosts and origin pairs locally to restore rules after an update. A small script on the player host checks the embedding context. Buffering an embedded player requires an approved pair of exact origins, including ports. Disconnect a player or the whole site in Settings. Vprok releases permissions when no other rule needs them.

## Video and network

Prefetching uses playlist URLs. Video servers receive normal requests with your IP address and the segment URL. The site may observe buffer changes. Prefetching uses bandwidth even while paused. Extra segments are requested without HTTP caching. By default, To end keeps nearby segments in RAM and may temporarily write later segments to the extension’s private storage (OPFS) in the browser profile. File names contain no URLs, video titles or site names. The player and extension exchange segment data within the document.

Downloaded segments remain available for rewinding within the cache limit. When space is needed, the oldest segments behind the playhead are removed first. Closing or reloading the page, leaving To end or switching to RAM only clears the disk queue. Interrupted cleanup may leave data on disk until the extension next starts. In incognito and RAM only mode the extension never writes video to disk. The browser and site may cache data separately.

## Settings

Language, theme, shared cache limit and site settings are stored locally without sync. Site keys contain the scheme, host and port without paths or parameters. Reset site settings removes site modes and limits. Revoke permissions separately. In incognito only manual connection is available. Tab preferences are kept in session memory until the tab closes or the extension restarts.

## Local updates

An unpacked installation checks its own files at browser startup and every five minutes using a Chrome alarm. No network requests are made for updates. Vprok stores build identifiers locally to avoid repeated restarts. When a new build is found, Vprok asks connected players whether they are busy. These responses are never stored.
