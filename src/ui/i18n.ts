// Locale columns follow languages. UI text is always rendered as plain text.
const VprokUI = (() => {
  const languages = ['ru','en'];
  const messages:Record<string,string[]> = {
    pool:['Общий кеш вкладок','Shared tab cache'],limitSite:['Лимит сайта','Site limit'],
    poolInfo:['Свободная память делится между видео с приоритетом активной вкладки.','Available space is shared across videos, prioritizing the active tab.'],
    noSpace:['Нет места','No space'],
    shared:['Доступный кеш ограничен общим лимитом вкладок.','The shared tab limit reduces the available cache.'],
    inactive:['Не подключено','Disconnected'],always:['Всегда на этом сайте','Always on this site'],
    automatic:['Автоподключение включено','Automatic connection enabled'],
    off:['Отключить на сайте','Disable on this site'],detach:['Отключить на странице','Disconnect on this page'],
    offFailed:['Не удалось отключить сайт. Проверь доступ в Chrome.','Could not disconnect this site. Check Chrome permissions.'],
    denied:['Доступ не выдан. Можно подключиться один раз.','Access declined. You can still connect once.'],
    brand:['Впрок','Vprok'],settings:['Настройки','Settings'],back:['Назад','Back'],
    theme:['Тема','Theme'],language:['Язык','Language'],system:['Системная','System'],browser:['Как в браузере','Browser default'],
    light:['Светлая','Light'],dark:['Тёмная','Dark'],
    private:['Инкогнито · настройки только для этой вкладки.','Incognito · Settings apply to this tab only.'],
    ahead:['Загружено вперёд','Buffered ahead'],inside:['В плеере {0}','Player {0}'],extra:['В кеше {0}','Cache {0}'],
    normal:['Как было','Default'],two:['2 мин','2 min'],five:['5 мин','5 min'],endMode:['До конца','To end'],auto:['Авто','Auto'],
    mode:['Сколько загружать вперёд','Buffer target'],native:['Предзагрузка {0}','Preload {0}'],
    limit:['Лимит кеша','Cache limit'],memory:['Заполнение кеша','Cache usage'],changeLimit:['Изменить лимит кеша','Change cache limit'],
    large:['При нехватке памяти выбери 256 или 512 МиБ.','If memory is low, choose 256 or 512 MiB.'],
    mb:['МиБ','MiB'],gb:['ГиБ','GiB'],kbps:['КиБ/с','KiB/s'],mbps:['МиБ/с','MiB/s'],
    rate:['Скорость подкачки','Prefetch speed'],eta:['Осталось ≈ {0}','Time left ≈ {0}'],hits:['Из кеша · {0}','Cache hits · {0}'],
    privacy:['Конфиденциальность','Privacy'],reset:['Сброс настроек сайтов','Reset site settings'],confirmReset:['Сбросить для всех сайтов?','Reset for all sites?'],
    saveFailed:['Не удалось сохранить настройку. Попробуй ещё раз.','Could not save this setting. Try again.'],
    resetFailed:['Не удалось сбросить настройки.','Could not reset settings.'],
    paused:['На паузе','Paused'],playing:['Просмотр','Playing'],none:['Нет видео','No video'],missing:['Нет связи','Disconnected'],
    connect:['Подключить один раз','Connect once'],again:['Найти плеер заново','Find player again'],
    failed:['Не удалось подключиться. Обнови страницу и попробуй ещё раз.','Could not connect. Reload the page and try again.'],
    https:['Открой страницу с видео по HTTPS.','Open a video page over HTTPS.'],
    search:['Запусти видео и повтори поиск. Плеер с другого сайта может быть недоступен.','Start the video and try again. A player from another site may be out of reach.'],
    permission:['Разовое подключение действует до обновления страницы. Для автоматического Chrome запросит доступ к этому сайту.','Connect once until reload. For automatic connections, Chrome will request access to this site.'],
    start:['Запусти видео, чтобы увидеть запас.','Start a video to see its buffer.'],
    live:['Прямой эфир. Можно только измерить запас.','Live stream. Only buffer measurement is available.'],
    protected:['Защищённое видео. Доступен только счётчик запаса.','Protected video. Only buffer measurement is available.'],
    unknown:['Плеер сам управляет загрузкой. Доступен только счётчик запаса.','This player manages loading itself. Only buffer measurement is available.'],
    nativeOn:['Предзагрузка запрошена. Размер запаса выбирает браузер.','Preloading requested. The browser controls the buffer size.'],
    nativeOff:['Выбери «Авто», чтобы запросить предзагрузку у браузера.','Choose Auto to request browser preloading.'],
    defaultHint:['Размер буфера выбирает плеер. Шкала показывает первую минуту запаса.','The player controls buffering. The bar shows the first minute.'],
    cannot:['Плеер не разрешил изменить размер буфера.','The player did not allow a buffer change.'],
    buffer:['Цель буфера {0}. Этот плеер не поддерживает отдельный кеш.','Buffer target {0}. This player does not support a separate cache.'],
    pause:['Приостановить подкачку','Pause prefetch'],restart:['Продолжить подкачку','Resume prefetch'],
    held:['Подкачка на паузе','Prefetch paused'],offline:['Нет сети','Offline'],saveData:['Экономия трафика','Data saver'],
    wait:['Загружается буфер','Buffering'],fetch:['Загружаю дальше','Prefetching'],full:['Кеш заполнен','Cache full'],end:['Загружено до конца','Fully buffered'],
    retry:['Повторю загрузку','Retrying'],gap:['Разрыв потока','Stream gap'],limited:['Только буфер','Player buffer only'],checking:['Проверяю плеер…','Checking player…'],
    offlineHint:['Продолжу, когда появится сеть.','Prefetch will resume when you reconnect.'],
    heldHint:['Запас сохранён. Плеер может его использовать.','The player can still use the existing cache.'],
    dataHint:['Подкачка продолжится после отключения экономии трафика.','Prefetch will resume when data saver is off.'],
    fullHint:['Загрузка продолжится по мере просмотра.','Loading will resume as you watch.'],
    retryHint:['Не удалось получить фрагмент. Плеер может продолжить загрузку.','Could not fetch a segment. The player can continue loading.'],
    gapHint:['Подкачка возобновится после разрыва.','Prefetch will resume after the gap.'],
    audio:['Звук идёт отдельной дорожкой. Загрузкой управляет плеер.','Audio is on a separate track. The player handles buffering.'],
    format:['Формат фрагментов не подходит для отдельного кеша.','This segment format cannot use the extra cache.'],
    source:['Источник не отдал фрагмент. Его загрузит сам плеер.','The source did not return a segment. The player will handle it.'],
    limitedHint:['Для этого потока доступен только буфер плеера.','This stream supports only the player buffer.'],
    suggest:['Чтобы вместить остаток, попробуй {0}.','Try {0} to fit the remaining video.'],
    tooBig:['Остаток видео может занять больше 4 ГиБ.','The remaining video may exceed 4 GiB.'],
    capped:['Плеер ограничил запас до {0}. Попробуй снизить качество.','The player limited buffering to {0}. Try lowering the quality.'],
    ready:['Запас набран. Можно продолжать просмотр.','Buffer ready. You can continue watching.'],
    ...globalThis.vprokLocale,
    filling:['Запас зависит от скорости сети и доступной памяти.','Buffering depends on your connection and available memory.']
  };
  let index=0;
  const callbacks=new Set<()=>void>();
  return {
    ready:Promise.resolve(),
    get language(){return languages[index]},
    set(value:string){
      const browser=chrome.i18n?.getUILanguage?.().split('-')[0].toLowerCase() || 'ru';
      const code=languages.includes(value)?value:browser;
      index=languages.includes(code)?languages.indexOf(code):languages.indexOf('en');
      for(const callback of callbacks) callback();
    },
    listen(fn:()=>void){callbacks.add(fn)},
    t(key:string,...args:unknown[]){
      const value=messages[key]?.[index] ?? messages[key]?.[0] ?? '';
      return value.replace(/\{(\d+)\}/g,(_,i)=>String(args[Number(i)]??''));
    }
  };
})();
