// Плагин OpenCode: озвучивает события через колонку Capsula-mini.
//
// Слушает события сервера OpenCode: завершение/ошибку хода, запрос
// разрешения, вопрос ассистента (form) — и проговаривает их через
// voice_tools/say: piper синтезирует WAV, по SSH он играется на колонке.
//
// Настройки — options в opencode.json:
//   script  путь к say.sh (по умолчанию
//           /path/to/Capsula-mini-Tools-Lite/voice_tools/say/say.sh
//           или $CAPSULA_SAY_SCRIPT)
//   enabled false — выключить озвучку

const DEFAULT_SCRIPT =
  process.env.CAPSULA_SAY_SCRIPT ??
  "/path/to/Capsula-mini-Tools-Lite/voice_tools/say/say.sh"

const MAX_LEN = 400

const EVENT_TYPES = [
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "permission.asked",
  "form.created",
]

// Готовим текст для озвучки: убираем разметку, схлопываем пробелы.
function clean(text) {
  return String(text ?? "")
    .replace(/```[\s\S]*?```/g, " [код] ")
    .replace(/[*_`#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LEN)
}

// Какое событие озвучивать и что сказать.
function speechFor(event) {
  const data = event.data ?? {}
  switch (event.type) {
    case "session.execution.succeeded":
      return "Задача выполнена."
    case "session.execution.failed":
      return "Задача завершилась с ошибкой."
    case "session.execution.interrupted":
      return "Задача прервана."
    case "permission.asked": {
      const details = clean(
        [data.message, data.action, ...(data.resources ?? [])].join(" "),
      )
      return details ? `Нужно разрешение. ${details}` : "Нужно разрешение."
    }
    case "form.created": {
      const form = data.form ?? {}
      const fields = (form.fields ?? [])
        .map((field) => field.title || field.description || field.key)
        .filter(Boolean)
      const parts = [form.title, ...fields].filter(Boolean)
      return parts.length ? `Вопрос. ${clean(parts.join(". "))}` : "Вопрос."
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
            })
            await proc.exited
          } else {
            const { spawn } = await import("node:child_process")
            await new Promise((resolve, reject) => {
              const proc = spawn(script, [text], { stdio: "ignore" })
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
        // Плагин грузится для каждого location — озвучиваем только свои.
        const location = event.location
        if (location && location.directory !== ctx.location.directory) continue
        speak(speechFor(event))
      }
    })().catch((error) => {
      if (!controller.signal.aborted) {
        console.error("capsula-say: поток событий оборвался", error)
      }
    })

    return () => controller.abort()
  },
}
