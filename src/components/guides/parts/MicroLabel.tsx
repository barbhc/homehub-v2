import { SUB } from "./tokens"

export function MicroLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: SUB }}>{children}</div>
}
