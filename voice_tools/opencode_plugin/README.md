# opencode_plugin

Плагин OpenCode, который озвучивает события через динамик колонки
Capsula-mini. Он подписывается на поток событий сервера OpenCode
(`ctx.event.subscribe`) и проговаривает их через `say.sh`: piper
синтезирует WAV, по SSH он играется `paplay` на колонке.

События и фразы:

- `session.execution.succeeded` — «Задача выполнена», а если последнее
  сообщение ассистента заканчивается вопросом — «Ожидаю вашего ответа»;
- `session.execution.failed` — «Задача завершилась с ошибкой»;
- `session.execution.interrupted` — «Задача прервана»;
- `permission.asked` — «Ожидаю разрешения. …» (действие и ресурсы);
- `form.created` — «Ожидаю ответа на вопрос. …» (заголовок и тексты
  полей формы).

Озвучка идёт последовательно, фразы не накладываются. Плагин
инстанцируется для каждого location в одном процессе, а `event.location`
в событиях не передаётся, поэтому обработанные `event.id` и время старта
хранятся в общем `globalThis.__capsulaSay` — событие озвучивает только
первый экземпляр, дублей нет.

Событие озвучивается, только если с начала исполнения запроса
(`session.execution.started`) прошло больше 30 секунд — короткие ответы
остаются без звука. Порог меняется опцией `minSeconds`.

## Установка

Плагин подключается в глобальном `~/.config/opencode/opencode.json`:

```jsonc
{
  "plugins": [
    "opencode-mem",
    {
      "package": "/path/to/Capsula-mini-Tools-Lite/voice_tools/opencode_plugin",
      "options": {
        "script": "/path/to/Capsula-mini-Tools-Lite/voice_tools/say/say.sh"
      }
    }
  ]
}
```

Конфиг перезагружается на лету; для полной перезагрузки — `/reload`.

## Настройки

| Опция        | По умолчанию             | Смысл                                 |
|--------------|--------------------------|---------------------------------------|
| `script`     | `voice_tools/say/say.sh` | путь к скрипту озвучки                |
| `ip`         | —                        | адрес колонки (передаётся как `CAPSULA_IP`) |
| `enabled`    | `true`                   | выключить озвучку                     |
| `minSeconds` | `30`                     | порог длительности запроса, секунд    |
| `debug`      | `false`                  | лог в `/tmp/capsula-say-debug.log`    |

Адрес колонки, порт и пароль настраиваются переменными `CAPSULA_IP`,
`CAPSULA_PORT`, `CAPSULA_SSH_PASSWORD` (см. `say/README.md`) — их
наследует окружение сервера OpenCode.

## Отключение

Убрать запись из `plugins` в `opencode.json` или поставить
`"enabled": false`.
