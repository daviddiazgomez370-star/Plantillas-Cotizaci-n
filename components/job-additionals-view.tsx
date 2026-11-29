"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/hooks/use-toast"

type Additional = {
  id: string
  description: string
  amount: string
  registered_date: string
  status: "pending" | "approved" | "rejected"
  decided_at: string | null
  decision_note: string | null
}
type Data = { additionals: Additional[]; contract_totals: { original_value: string; approved_additionals: string; recognized_value: string } }
type Form = { description: string; amount: string; registered_date: string }
type Confirmation = { item: Additional; action: "approved" | "rejected" | "delete" }
type CloseState = "loading" | "open" | "closed" | "error"
const emptyForm: Form = { description: "", amount: "", registered_date: "" }
const statusLabels = { pending: "Pendiente", approved: "Aprobado", rejected: "Rechazado" } as const

// Format the decimal strings directly: converting large totals to Number loses cents.
function money(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value)
  if (!match) return "—"
  const whole = new Intl.NumberFormat("es-CO").format(BigInt(match[1]))
  const cents = (match[2] || "").padEnd(2, "0")
  return `$ ${whole}${cents === "00" ? "" : `,${cents}`}`
}

function date(value: string) {
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00`)
  return Number.isNaN(parsed.getTime()) ? "—" : new Intl.DateTimeFormat("es-CO").format(parsed)
}

async function responseError(response: Response) {
  try { const data = await response.json(); return typeof data.error === "string" ? data.error : "No se pudo completar la operación." }
  catch { return "No se pudo completar la operación." }
}

export function JobAdditionalsView({ jobId }: { jobId: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [closeState, setCloseState] = useState<CloseState>("loading")
  const [form, setForm] = useState<Form>(emptyForm)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [decisionNote, setDecisionNote] = useState("")
  const [saving, setSaving] = useState(false)
  const active = useRef(false)
  const listRequest = useRef(0)
  const closeRequest = useRef(0)
  const busy = useRef(false)

  const loadList = useCallback(async (signal?: AbortSignal) => {
    const request = ++listRequest.current
    setLoading(true); setLoadError("")
    try {
      const response = await fetch(`/api/jobs/${jobId}/additionals`, { signal })
      if (!response.ok) throw new Error(await responseError(response))
      const result = await response.json() as Data
      if (active.current && request === listRequest.current) setData(result)
    } catch (error) {
      if (active.current && !signal?.aborted && request === listRequest.current) {
        setData(null); setLoadError(error instanceof Error ? error.message : "No se pudieron consultar los adicionales.")
      }
    } finally { if (active.current && request === listRequest.current) setLoading(false) }
  }, [jobId])

  const loadClose = useCallback(async (signal?: AbortSignal) => {
    const request = ++closeRequest.current
    setCloseState("loading")
    try {
      const response = await fetch(`/api/jobs/${jobId}/financial-close`, { signal })
      if (!response.ok) throw new Error("No se pudo verificar el cierre financiero.")
      const result = await response.json() as { financial_close: unknown | null }
      if (active.current && request === closeRequest.current) setCloseState(result.financial_close ? "closed" : "open")
    } catch {
      if (active.current && !signal?.aborted && request === closeRequest.current) setCloseState("error")
    }
  }, [jobId])

  useEffect(() => {
    const controller = new AbortController()
    active.current = true
    setData(null); setLoadError(""); setForm(emptyForm); setFormOpen(false); setEditingId(null); setConfirmation(null); setDecisionNote(""); setSaving(false); busy.current = false
    void loadList(controller.signal); void loadClose(controller.signal)
    return () => { active.current = false; controller.abort(); listRequest.current++; closeRequest.current++ }
  }, [jobId, loadList, loadClose])

  const resetForm = () => { setForm(emptyForm); setEditingId(null); setFormOpen(false) }
  const mutate = async (url: string, method: string, body: unknown, success: string) => {
    if (busy.current || closeState !== "open") return
    busy.current = true; setSaving(true)
    try {
      const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) })
      if (!response.ok) {
        const message = await responseError(response)
        if (!active.current) return
        toast({ title: "No se pudo completar la operación", description: message, variant: "destructive" })
        if (response.status === 409) { setConfirmation(null); resetForm(); await Promise.all([loadList(), loadClose()]) }
        return
      }
      if (!active.current) return
      resetForm(); setConfirmation(null); setDecisionNote("")
      toast({ title: success })
      await loadList()
    } catch (error) {
      if (active.current) toast({ title: "No se pudo completar la operación", description: error instanceof Error ? error.message : "Intenta nuevamente.", variant: "destructive" })
    } finally { if (active.current) { busy.current = false; setSaving(false) } }
  }

  const save = () => {
    const amount = form.amount.trim()
    if (!form.description.trim() || !form.registered_date || !/^\d+(?:\.\d{1,2})?$/.test(amount) || !/[1-9]/.test(amount)) {
      toast({ title: "Completa descripción, fecha y valor mayor que cero", description: "El valor admite hasta dos decimales.", variant: "destructive" }); return
    }
    void mutate(`/api/jobs/${jobId}/additionals${editingId ? `/${editingId}` : ""}`, editingId ? "PUT" : "POST", { description: form.description.trim(), amount, registered_date: form.registered_date }, editingId ? "Adicional actualizado" : "Adicional registrado")
  }

  const confirm = () => {
    if (!confirmation) return
    const { item, action } = confirmation
    const url = `/api/jobs/${jobId}/additionals/${item.id}`
    if (action === "delete") void mutate(url, "DELETE", undefined, "Adicional eliminado")
    else void mutate(`${url}/decision`, "POST", { decision: action, decision_note: decisionNote.trim() || undefined }, action === "approved" ? "Adicional aprobado" : "Adicional rechazado")
  }

  const canEdit = closeState === "open" && !saving
  return <section className="space-y-4 border-t border-border pt-5" aria-labelledby="additionals-title">
    <div><h3 id="additionals-title" className="font-semibold">Adicionales</h3><p className="text-sm text-muted-foreground">Trabajos o servicios fuera del valor original acordado.</p></div>
    {loading && !data && <p className="text-sm text-muted-foreground">Cargando adicionales...</p>}
    {loadError && <div role="alert" className="space-y-2 text-sm text-destructive"><p>No se pudieron cargar los adicionales: {loadError}</p><Button variant="outline" size="sm" onClick={() => void loadList()}>Reintentar</Button></div>}
    {data && <>
      <div className="grid gap-3 rounded-lg border border-border p-4 text-sm sm:grid-cols-3" aria-label="Resumen contractual">
        <div><p className="text-muted-foreground">Valor original</p><p className="font-medium">{money(data.contract_totals.original_value)}</p></div>
        <div><p className="text-muted-foreground">Adicionales aprobados</p><p className="font-medium">{money(data.contract_totals.approved_additionals)}</p></div>
        <div><p className="text-muted-foreground">Valor reconocido</p><p className="font-semibold">{money(data.contract_totals.recognized_value)}</p></div>
      </div>
      {/[1-9]/.test(data.contract_totals.approved_additionals) && <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">El valor reconocido incluye adicionales aprobados. La integración de estos valores con cobros y cierre financiero se completará en una fase posterior.</p>}
      {closeState === "loading" && <p className="text-sm text-muted-foreground">Verificando estado financiero...</p>}
      {closeState === "closed" && <p className="rounded-md border border-border bg-muted/40 p-3 text-sm">El trabajo está cerrado financieramente. Los adicionales son solo de consulta.</p>}
      {closeState === "error" && <div className="space-y-2 rounded-md border border-border p-3 text-sm"><p>No fue posible verificar el estado financiero. Las acciones están deshabilitadas.</p><Button variant="outline" size="sm" onClick={() => void loadClose()}>Reintentar</Button></div>}
      {closeState === "open" && !formOpen && <Button variant="outline" disabled={!canEdit} onClick={() => { setForm(emptyForm); setEditingId(null); setFormOpen(true) }}>Registrar adicional</Button>}
      {formOpen && closeState === "open" && <div className="space-y-3 rounded-lg border border-border p-4">
        <h4 className="font-medium">{editingId ? "Editar adicional pendiente" : "Registrar adicional"}</h4>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="additional-description">Descripción / concepto</Label><Input id="additional-description" maxLength={500} value={form.description} disabled={saving} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="additional-amount">Valor (COP)</Label><Input id="additional-amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} disabled={saving} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="additional-date">Fecha de registro</Label><Input id="additional-date" type="date" value={form.registered_date} disabled={saving} onChange={e => setForm({ ...form, registered_date: e.target.value })} /></div>
        </div>
        <div className="flex gap-2"><Button disabled={!canEdit} onClick={save}>{saving ? "Guardando..." : "Guardar"}</Button><Button variant="outline" disabled={saving} onClick={resetForm}>Cancelar</Button></div>
      </div>}
      {data.additionals.length === 0 ? <p className="rounded-md border border-border p-4 text-sm text-muted-foreground">Este trabajo todavía no tiene adicionales registrados.</p> : <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Descripción</TableHead><TableHead>Fecha</TableHead><TableHead>Valor</TableHead><TableHead>Estado y decisión</TableHead><TableHead>Acciones</TableHead></TableRow></TableHeader><TableBody>
        {data.additionals.map(item => <TableRow key={item.id}><TableCell className="min-w-40 whitespace-normal">{item.description}</TableCell><TableCell>{date(item.registered_date)}</TableCell><TableCell className="whitespace-nowrap">{money(item.amount)}</TableCell><TableCell className="min-w-48 whitespace-normal"><Badge variant={item.status === "pending" ? "outline" : "secondary"}>{statusLabels[item.status]}</Badge>{item.decided_at && <p className="mt-1 text-xs text-muted-foreground">Decisión: {new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.decided_at))}</p>}{item.status !== "pending" && <p className="text-xs text-muted-foreground">Registro definitivo</p>}{item.decision_note && <p className="mt-1 text-sm">{item.decision_note}</p>}</TableCell><TableCell>{item.status === "pending" && closeState === "open" && <div className="flex min-w-48 flex-wrap gap-1"><Button size="sm" variant="outline" disabled={!canEdit} onClick={() => { setEditingId(item.id); setForm({ description: item.description, amount: item.amount, registered_date: item.registered_date }); setFormOpen(true) }}>Editar</Button><Button size="sm" variant="outline" disabled={!canEdit} onClick={() => { setDecisionNote(""); setConfirmation({ item, action: "approved" }) }}>Aprobar</Button><Button size="sm" variant="outline" disabled={!canEdit} onClick={() => { setDecisionNote(""); setConfirmation({ item, action: "rejected" }) }}>Rechazar</Button><Button size="sm" variant="outline" disabled={!canEdit} onClick={() => setConfirmation({ item, action: "delete" })}>Eliminar</Button></div>}</TableCell></TableRow>)}
      </TableBody></Table></div>}
    </>}
    <AlertDialog open={Boolean(confirmation)} onOpenChange={open => { if (!open && !saving) { setConfirmation(null); setDecisionNote("") } }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirmation?.action === "approved" ? "¿Aprobar adicional?" : confirmation?.action === "rejected" ? "¿Rechazar adicional?" : "¿Eliminar adicional?"}</AlertDialogTitle><AlertDialogDescription>{confirmation?.item.description} · {confirmation && money(confirmation.item.amount)}. {confirmation?.action === "approved" ? "La decisión será definitiva. El adicional formará parte del valor reconocido y no podrá editarse ni eliminarse." : confirmation?.action === "rejected" ? "La decisión será definitiva. El adicional no aumentará el valor reconocido y no podrá editarse ni eliminarse." : "Esta acción eliminará el adicional pendiente."}</AlertDialogDescription></AlertDialogHeader>{confirmation?.action !== "delete" && <div className="space-y-2"><Label htmlFor="additional-decision-note">Nota o evidencia (opcional)</Label><Textarea id="additional-decision-note" maxLength={1000} value={decisionNote} disabled={saving} onChange={e => setDecisionNote(e.target.value)} /></div>}<AlertDialogFooter><AlertDialogCancel disabled={saving}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={saving || closeState !== "open"} onClick={e => { e.preventDefault(); confirm() }}>{saving ? "Procesando..." : "Confirmar"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>
}
