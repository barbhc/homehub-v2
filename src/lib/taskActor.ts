import type { TaskTemplateWithSchedule } from "@/modules/care"
import { classifyTaskFields, type TaskActor } from "../../shared/tasks/taskActor"

// The rules live in shared/ so the server (the guide worker) applies the same
// ones; this file keeps the one helper that needs the client's task row type.
export * from "../../shared/tasks/taskActor"

/**
 * Classify who should do a task, using signals already present on existing
 * rows (title/instructions/justification text + risk_level) — so this works on
 * already-parsed tasks with no re-parse. A future parser change can set this
 * authoritatively at the source.
 */
export function classifyTaskActor(task: TaskTemplateWithSchedule): TaskActor {
  const t = task as unknown as {
    title?: string
    instructions_override?: string | null
    description?: string | null
    justification?: string | null
  }
  return classifyTaskFields({
    title: t.title,
    instructions: t.instructions_override,
    description: t.description,
    justification: t.justification,
  })
}
