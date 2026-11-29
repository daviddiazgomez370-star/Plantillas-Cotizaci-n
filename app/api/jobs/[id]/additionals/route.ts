import { NextResponse } from "next/server"
import { getJobAdditionals, saveJobAdditional } from "@/lib/database"
import { badRequest, idSchema, invalidRequest, jobAdditionalSchema, knownRequestError, serverError } from "@/lib/validations"

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Context) {
  const id = idSchema.safeParse((await params).id)
  if (!id.success) return invalidRequest(id.error)
  try { return NextResponse.json(await getJobAdditionals(id.data)) }
  catch (error) { return knownRequestError(error) || serverError("No se pudieron obtener los adicionales") }
}

export async function POST(request: Request, { params }: Context) {
  const id = idSchema.safeParse((await params).id)
  if (!id.success) return invalidRequest(id.error)
  let body: unknown
  try { body = await request.json() } catch { return badRequest("El cuerpo de la solicitud debe ser JSON valido") }
  const input = jobAdditionalSchema.safeParse(body)
  if (!input.success) return invalidRequest(input.error)
  try {
    const additionalId = await saveJobAdditional(id.data, input.data)
    return NextResponse.json({ id: additionalId }, { status: 201 })
  } catch (error) { return knownRequestError(error) || serverError("No se pudo registrar el adicional") }
}
