import { NextResponse } from "next/server"
import { deleteJobAdditional, updateJobAdditional } from "@/lib/database"
import { badRequest, idSchema, invalidRequest, jobAdditionalSchema, knownRequestError, serverError } from "@/lib/validations"

type Context = { params: Promise<{ id: string; additionalId: string }> }

export async function PUT(request: Request, { params }: Context) {
  const ids = await params
  const jobId = idSchema.safeParse(ids.id)
  if (!jobId.success) return invalidRequest(jobId.error)
  const id = idSchema.safeParse(ids.additionalId)
  if (!id.success) return invalidRequest(id.error)
  let body: unknown
  try { body = await request.json() } catch { return badRequest("El cuerpo de la solicitud debe ser JSON valido") }
  const input = jobAdditionalSchema.safeParse(body)
  if (!input.success) return invalidRequest(input.error)
  try { await updateJobAdditional(jobId.data, id.data, input.data); return NextResponse.json({ updated: true }) }
  catch (error) { return knownRequestError(error) || serverError("No se pudo actualizar el adicional") }
}

export async function DELETE(_request: Request, { params }: Context) {
  const ids = await params
  const jobId = idSchema.safeParse(ids.id)
  if (!jobId.success) return invalidRequest(jobId.error)
  const id = idSchema.safeParse(ids.additionalId)
  if (!id.success) return invalidRequest(id.error)
  try { await deleteJobAdditional(jobId.data, id.data); return NextResponse.json({ deleted: true }) }
  catch (error) { return knownRequestError(error) || serverError("No se pudo eliminar el adicional") }
}
