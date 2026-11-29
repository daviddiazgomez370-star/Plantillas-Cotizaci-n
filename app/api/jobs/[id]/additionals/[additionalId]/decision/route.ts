import { NextResponse } from "next/server"
import { decideJobAdditional } from "@/lib/database"
import { badRequest, idSchema, invalidRequest, jobAdditionalDecisionSchema, knownRequestError, serverError } from "@/lib/validations"

type Context = { params: Promise<{ id: string; additionalId: string }> }

export async function POST(request: Request, { params }: Context) {
  const ids = await params
  const jobId = idSchema.safeParse(ids.id)
  if (!jobId.success) return invalidRequest(jobId.error)
  const id = idSchema.safeParse(ids.additionalId)
  if (!id.success) return invalidRequest(id.error)
  let body: unknown
  try { body = await request.json() } catch { return badRequest("El cuerpo de la solicitud debe ser JSON valido") }
  const input = jobAdditionalDecisionSchema.safeParse(body)
  if (!input.success) return invalidRequest(input.error)
  try { await decideJobAdditional(jobId.data, id.data, input.data.decision, input.data.decision_note); return NextResponse.json({ decided: true }) }
  catch (error) { return knownRequestError(error) || serverError("No se pudo decidir el adicional") }
}
