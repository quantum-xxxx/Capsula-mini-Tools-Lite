// Плагин OpenCode: озвучивает события через колонку Capsula-mini.
//
// Слушает события сервера OpenCode: завершение/ошибку хода, запрос
// разрешения, вопрос ассистента (form) — и проговаривает их через
// voice_tools/say: piper синтезирует WAV, по SSH он играется на колонке.
//
// Настройки — options в opencode.json:
//   script      путь к say.sh (по умолчанию
//               /path/to/Capsula-mini-Tools-Lite/voice_tools/say/say.sh
//               или $CAPSULA_SAY_SCRIPT)
//   ip          адрес колонки — передаётся say.sh как CAPSULA_IP
//   enabled     false — выключить озвучку
//   minSeconds  озвучивать, только если от начала запроса прошло
//               больше этого времени (по умолчанию 30)
//   debug       true — писать отладочный лог в /tmp/capsula-say-debug.log

const DEFAULT_SCRIPT =
  process.env.CAPSULA_SAY_SCRIPT ??
  "/path/to/Capsula-mini-Tools-Lite/voice_tools/say/say.sh"

const DEFAULT_DEBUG_FILE = "/tmp/capsula-say-debug.log"
let debugFile = process.env.CAPSULA_SAY_DEBUG ?? ""

const MAX_LEN = 400
const DEFAULT_MIN_SECONDS = 30

// Плагин инстанцируется для каждого location в одном процессе, а события
// приходят всем экземплярам без поля location. Поэтому состояние общее —
// через globalThis: событие озвучивает только первый увидевший его экземпляр.
const shared = (globalThis.__capsulaSay ??= {
  startedAt: new Map(),
  seen: new Set(),
  seenOrder: [],
})

// Отладочный лог: пишем, только если задан CAPSULA_SAY_DEBUG или
// опция debug: true.
import { appendFileSync } from "node:fs"

function debug(...args) {
  if (!debugFile) return
  try {
    appendFileSync(
      debugFile,
      `${new Date().toISOString()} pid=${process.pid} ${args.join(" ")}\n`,
    )
  } catch {}
}

const EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "permission.asked",
  "form.created",
]

// ID сессии из события (у форм он лежит внутри form).
function sessionIDOf(event) {
  const data = event.data ?? {}
  if (event.type === "form.created") return data.form?.sessionID
  return data.sessionID
}

// Готовим текст для озвучки: убираем разметку, схлопываем пробелы.
function clean(text) {
  return String(text ?? "")
    .replace(/```[\s\S]*?```/g, " [код] ")
    .replace(/[*_`#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LEN)
}

// Ждёт ли ассистент ответа: последнее его сообщение заканчивается
// вопросом (или есть форма с вопросом).
async function waitsForAnswer(ctx, sessionID) {
  try {
    const result = await ctx.session.context({ sessionID })
    const messages = Array.isArray(result) ? result : (result?.data ?? [])
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]
      if (!message || message.type !== "assistant") continue
      const text = (message.content ?? [])
        .filter((part) => part && part.type === "text" && typeof part.text === "string")
        .map((part) => part.text)
        .join(" ")
      const trimmed = text.replace(/[`*_>#\s]+$/g, "").trim()
      return /[?？]$/.test(trimmed)
    }
  } catch (error) {
    console.error("capsula-say: не удалось прочитать контекст", error)
  }
  return false
}

// Какое событие озвучивать и что сказать.
async function speechFor(ctx, event) {
  const data = event.data ?? {}
  switch (event.type) {
    case "session.execution.succeeded":
      return (await waitsForAnswer(ctx, data.sessionID))
        ? "Ожидаю вашего ответа."
        : "Задача выполнена."
    case "session.execution.failed":
      return "Задача завершилась с ошибкой."
    case "session.execution.interrupted":
      return "Задача прервана."
    case "permission.asked": {
      const details = clean(
        [data.message, data.action, ...(data.resources ?? [])].join(" "),
      )
      return details ? `Ожидаю разрешения. ${details}` : "Ожидаю разрешения."
    }
    case "form.created": {
      const form = data.form ?? {}
      const fields = (form.fields ?? [])
        .map((field) => field.title || field.description || field.key)
        .filter(Boolean)
      const parts = [form.title, ...fields].filter(Boolean)
      return parts.length
        ? `Ожидаю ответа на вопрос. ${clean(parts.join(". "))}`
        : "Ожидаю ответа на вопрос."
    }
    default:
      return null
  }
}

export default {
  id: "capsula-say",
  async setup(ctx) {
    const script = (ctx.options && ctx.options.script) || DEFAULT_SCRIPT
    const enabled = !(ctx.options && ctx.options.enabled === false)
    const ip = ctx.options && typeof ctx.options.ip === "string" ? ctx.options.ip : ""
    const env = ip ? { ...process.env, CAPSULA_IP: ip } : process.env
    if (ctx.options && ctx.options.debug === true) debugFile = DEFAULT_DEBUG_FILE
    debug("setup", "dir=" + ctx.location.directory, "enabled=" + enabled)
    const minMillis =
      (typeof (ctx.options && ctx.options.minSeconds) === "number"
        ? ctx.options.minSeconds
        : DEFAULT_MIN_SECONDS) * 1000

    // Последовательная очередь: не накладываем фразы друг на друга.
    let queue = Promise.resolve()
    const speak = (text) => {
      if (!enabled || !text) return
      queue = queue.then(async () => {
        try {
          if (typeof Bun !== "undefined") {
            const proc = Bun.spawn([script, text], {
              stdout: "ignore",
              stderr: "ignore",
              env,
            })
            await proc.exited
          } else {
            const { spawn } = await import("node:child_process")
            await new Promise((resolve, reject) => {
              const proc = spawn(script, [text], { stdio: "ignore", env })
              proc.on("exit", resolve)
              proc.on("error", reject)
            })
          }
        } catch (error) {
          console.error("capsula-say: не удалось озвучить", error)
        }
      })
    }

    const controller = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({
        types: EVENT_TYPES,
        signal: controller.signal,
      })) {
        // Один и тот же event.id видят все экземпляры плагина —
        // обрабатываем его только один раз.
        if (event.id) {
          if (shared.seen.has(event.id)) continue
          shared.seen.add(event.id)
          shared.seenOrder.push(event.id)
          if (shared.seenOrder.length > 1000) {
            shared.seen.delete(shared.seenOrder.shift())
          }
        }

        const sessionID = sessionIDOf(event)
        if (event.type === "session.execution.started") {
          if (sessionID) shared.startedAt.set(sessionID, Date.now())
          continue
        }

        // Озвучиваем, только если запрос выполнялся дольше minSeconds:
        // короткие ответы не стоит объявлять, пользователь ещё у экрана.
        const started = sessionID ? shared.startedAt.get(sessionID) : undefined
        const terminal =
          event.type === "session.execution.succeeded" ||
          event.type === "session.execution.failed" ||
          event.type === "session.execution.interrupted"
        if (terminal && sessionID) shared.startedAt.delete(sessionID)
        if (started === undefined || Date.now() - started <= minMillis) {
          debug("skip", event.type, "elapsed=" + (started === undefined ? "?" : Date.now() - started))
          continue
        }

        const text = await speechFor(ctx, event)
        debug("speak", event.type, JSON.stringify(text), "dir=" + ctx.location.directory)
        speak(text)
      }
    })().catch((error) => {
      if (!controller.signal.aborted) {
        console.error("capsula-say: поток событий оборвался", error)
      }
    })

    return () => controller.abort()
  },
}
