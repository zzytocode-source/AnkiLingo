# AnkiLingo

Расширение для Google Chrome и Safari на Mac. Выделите слово, словосочетание, предложение или несколько абзацев. Выберите **Explain selection** в контекстном меню или нажмите иконку расширения. Для отдельного английского слова карточка показывает словарные значения. Для остальных выделений она показывает исходный текст.

Для отдельного слова карточка запрашивает определение в Free Dictionary API после согласия. Chrome-сборки используют DeepSeek для объяснений. [Архитектура и схемы C4](ARCHITECTURE.md#2-архитектура-c4)

## Сборки Chrome

```sh
npm ci
npm run check
npm run build
npm run build:personal
```

| Команда | Папка | Объяснения |
| --- | --- | --- |
| `npm run build` | `dist/chrome` | API AnkiLingo на VPS, токен AnkiLingo |
| `npm run build:personal` | `dist/chrome-personal` | Прямой запрос к DeepSeek, личный API-ключ |

Для личной сборки откройте `chrome://extensions`, включите режим разработчика и выберите **Загрузить распакованное расширение** → `dist/chrome-personal`. В параметрах **AnkiLingo Personal** введите ключ DeepSeek и включите облачные объяснения. Chrome хранит ключ в памяти до перезапуска браузера. Чтобы обновить личную версию, пересоберите её и нажмите **Обновить** на карточке расширения.

Для закрытой беты в магазине сохранена команда `npm run build:beta` с выводом в `dist/chrome-beta`.

## Локальный прототип с Ollama

```mermaid
flowchart LR
    U["Выделить слово или фрагмент текста"] --> A["ПКМ или иконка"]
    A -->|"Отдельное слово"| D["Значение из словаря"]
    A -->|"Фраза, предложение или абзацы"| T["Исходный текст"]
    D --> E["Explain more simply"]
    T --> F["Explain with local AI"]
    E --> M["Ollama на Mac"]
    F --> M
    M --> R["Объяснение"]
    R --> E
```

```sh
npm run build:local
```

- **Chrome.** Откройте `chrome://extensions`, включите режим разработчика и загрузите папку `dist/chrome-local` через **Load unpacked**.
- **Safari на Mac.** В настройках Safari откройте вкладку **Developer** и выберите **Add Temporary Extension…**, затем папку `dist/safari`. Вкладка появляется после включения функций веб-разработчика. [Инструкция Apple](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)

### Запуск Ollama для Chrome

Один раз скачайте модель в Ollama. Скопируйте ID загруженного AnkiLingo со страницы `chrome://extensions` и запустите локальный сервер с разрешением для этой сборки.

```sh
ollama pull qwen3:4b-instruct
OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NO_CLOUD=1 OLLAMA_ORIGINS="chrome-extension://<ID AnkiLingo>" ollama serve
```

Для пробного прохода выделите `hello` на обычной веб-странице. Откройте расширение, подтвердите первый словарный запрос и нажмите **Explain more simply**. Следующий клик передаёт модели предыдущий ответ.

Для фразы, предложения или нескольких абзацев нажмите **Explain with local AI**. Можно выделить любой английский фрагмент, например оба абзаца ниже. Карточка сохраняет исходный текст. Если выделение не помещается в контекст модели, можно выбрать фрагмент короче.

> She was reluctant to ask for help.
>
> She finally asked a friend.
