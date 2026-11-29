import { z, type ZodError } from "zod"
import { NextResponse } from "next/server"
import { ConflictError, ResourceNotFoundError } from "@/lib/errors"

const optionalText = (maxLength = 1_000) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => value || undefined)

const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener el formato AAAA-MM-DD")
  .nullable()
  .optional()
  .transform((value) => value || undefined)

const requiredText = (label: string, maxLength = 255) =>
  z.string().trim().min(1, `${label} es obligatorio`).max(maxLength)

const money = z.coerce.number().finite().min(0, "El valor no puede ser negativo")
const uuid = z.string().uuid("El identificador no es válido")

const advancePercentage = z.coerce.number().finite().min(0).max(100)
  .refine((value) => Number.isInteger(value * 100), "El porcentaje admite maximo dos decimales")

export const idSchema = z.string().uuid("El identificador no es valido")

const optionalMoney = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.coerce.number().finite().min(0, "El valor no puede ser negativo").optional()
)

const itemSchema = z.object({
  id: optionalText(100),
  description: requiredText("La descripción", 5_000),
  quantity: z.coerce.number().finite().positive("La cantidad debe ser mayor que cero"),
  unitPrice: money,
})

const contactFields = {
  company_name: requiredText("El nombre de la empresa"),
  company_nit: optionalText(50),
  company_address: optionalText(5_000),
  company_phone: optionalText(50),
  company_email: optionalText(255),
  client_name: requiredText("El nombre del cliente"),
  client_nit: optionalText(50),
  client_address: optionalText(5_000),
  client_phone: optionalText(50),
  client_email: optionalText(255),
}

export const quotationSchema = z.object({
  ...contactFields,
  company_nit: requiredText("El NIT de la empresa", 50),
  products: z.array(z.record(z.string(), z.unknown())).min(1, "Agrega al menos un producto"),
  subtotal: money,
  iva: money,
  total: money,
  delivery_time: optionalText(255),
  warranty: optionalText(255),
  observations: optionalText(5_000),
  status: z.enum(["pending", "approved", "converted", "cancelled"]),
  work_start_date: optionalDate,
  work_end_date: optionalDate,
})

export const invoiceSchema = z.object({
  quotation_id: uuid.nullable().optional().transform((value) => value || undefined),
  free_document_id: uuid.nullable().optional().transform((value) => value || undefined),
  ...contactFields,
  company_nit: requiredText("El NIT de la empresa", 50),
  products: z.array(z.record(z.string(), z.unknown())).min(1, "Agrega al menos un ítem"),
  subtotal: money,
  iva: money,
  total: money,
  work_description: optionalText(5_000),
  issue_date: optionalDate,
  work_start_date: optionalDate,
  work_end_date: optionalDate,
  payment_date: optionalDate,
  payment_method: optionalText(100),
})

/**
 * La API de cuentas de cobro conserva los nombres históricos en snake_case,
 * pero también acepta el modelo del formulario/PDF en camelCase. Así los
 * clientes existentes no se rompen y todos los campos se validan y persisten
 * usando una única estructura interna.
 */
export function normalizeInvoiceRequest(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload

  const source = payload as Record<string, unknown>
  const field = (snakeCase: string, camelCase: string) => source[snakeCase] ?? source[camelCase]

  return {
    ...source,
    company_name: field("company_name", "companyName"),
    company_nit: field("company_nit", "companyId"),
    company_address: field("company_address", "companyAddress"),
    company_phone: field("company_phone", "companyPhone"),
    company_email: field("company_email", "companyEmail"),
    client_name: field("client_name", "clientName"),
    client_nit: field("client_nit", "clientId"),
    client_address: field("client_address", "clientAddress"),
    client_phone: field("client_phone", "clientPhone"),
    client_email: field("client_email", "clientEmail"),
    products: field("products", "items"),
    subtotal: source.subtotal ?? source.total,
    iva: source.iva ?? 0,
    total: source.total,
    issue_date: field("issue_date", "issueDate"),
    work_start_date: field("work_start_date", "startDate"),
    work_end_date: field("work_end_date", "endDate"),
    payment_date: field("payment_date", "paymentDate"),
    payment_method: field("payment_method", "paymentTerms"),
  }
}

export const freeDocumentSchema = z.object({
  document_title: requiredText("El título del documento"),
  document_number: optionalText(100),
  ...contactFields,
  general_description: optionalText(5_000),
  items: z.array(itemSchema).min(1, "Agrega al menos un ítem"),
  total: money,
  delivery_days: z.coerce.number().int().min(0).max(36_500),
  warranty_months: z.coerce.number().int().min(0).max(1_200),
  notes: optionalText(5_000),
  document_date: optionalDate,
})

export const clientSchema = z.object({
  name: requiredText("El nombre del cliente"),
  nit: optionalText(50),
  address: optionalText(5_000),
  phone: optionalText(50),
  email: optionalText(255),
  notes: optionalText(5_000),
})

export const quotationStatusSchema = z.object({
  status: z.enum(["pending", "approved", "converted", "cancelled"]),
})

export const workerCompensationTypes = ["daily_rate", "profit_share"] as const
export const jobStatuses = ["accepted", "in_progress", "completed"] as const
export const jobOrigins = ["quotation", "verbal_agreement", "other"] as const
export const manualJobOrigins = ["verbal_agreement", "other"] as const
export const jobBillingModes = ["normal", "by_cuts"] as const

export const workerSchema = z
  .object({
    name: requiredText("El nombre del trabajador"),
    job_title: requiredText("El cargo", 100),
    phone: optionalText(50),
    compensation_type: z.enum(workerCompensationTypes),
    daily_rate: optionalMoney,
  })
  .superRefine((worker, context) => {
    if (worker.compensation_type === "daily_rate" && worker.daily_rate === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["daily_rate"],
        message: "La tarifa diaria es obligatoria para este tipo de remuneracion",
      })
    }

    if (worker.compensation_type !== "daily_rate" && worker.daily_rate !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["daily_rate"],
        message: "La tarifa diaria solo aplica a trabajadores con tarifa diaria",
      })
    }
  })

export const workerActivationSchema = z.object({
  is_active: z.boolean(),
})

const jobFields = {
  name: requiredText("El nombre del trabajo"),
  description: optionalText(5_000),
  client_id: idSchema.nullable().optional().transform((value) => value || undefined),
  agreed_value: money,
  origin: z.enum(jobOrigins),
  billing_mode: z.enum(jobBillingModes),
  start_date: optionalDate,
  end_date: optionalDate,
  notes: optionalText(5_000),
}

const { agreed_value: _agreedValue, origin: _origin, ...quotationJobFields } = jobFields

function validateJobDates(
  job: { start_date?: string; end_date?: string },
  context: z.RefinementCtx
) {
  if (job.start_date && job.end_date && job.end_date < job.start_date) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["end_date"],
      message: "La fecha de finalizacion no puede ser anterior a la fecha inicial",
    })
  }
}

export const jobSchema = z.object(jobFields).strict().superRefine(validateJobDates)

export const workerIdsSchema = z
  .array(idSchema)
  .min(1, "Selecciona al menos un trabajador")
  .superRefine((workerIds, context) => {
    if (new Set(workerIds).size !== workerIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "No repitas trabajadores en la asignacion",
      })
    }
  })

export const jobCreateSchema = z
  .object({ ...jobFields, origin: z.enum(manualJobOrigins), worker_ids: workerIdsSchema.optional() })
  .strict()
  .superRefine(validateJobDates)

export const quotationJobCreateSchema = z
  .object({
    ...quotationJobFields,
    client_id: idSchema,
    advance_percentage: advancePercentage,
    worker_ids: workerIdsSchema.optional(),
  })
  .strict()
  .superRefine(validateJobDates)

export const jobStatusSchema = z.object({
  status: z.enum(jobStatuses),
})

export const workerAssignmentSchema = z.object({
  worker_ids: workerIdsSchema,
})

export const attendanceStatuses = ["worked", "not_worked"] as const

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener el formato AAAA-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number)
    const date = new Date(Date.UTC(year, month - 1, day))
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  }, "La fecha no es valida")

const attendanceRecordSchema = z.object({
  worker_id: idSchema,
  status: z.enum(attendanceStatuses),
  note: optionalText(1_000),
})

export const attendanceBatchSchema = z
  .object({
    work_date: calendarDateSchema,
    records: z.array(attendanceRecordSchema).min(1, "Registra al menos un trabajador"),
  })
  .superRefine((attendance, context) => {
    const workerIds = attendance.records.map((record) => record.worker_id)
    if (new Set(workerIds).size !== workerIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["records"],
        message: "No repitas trabajadores para la misma fecha",
      })
    }
  })

export const attendanceFiltersSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener el formato AAAA-MM").optional(),
  worker_id: idSchema.optional(),
  status: z.enum(attendanceStatuses).optional(),
})

export const expenseCategories = ["materials", "transport", "tools", "food", "services", "other"] as const

export const jobAdditionalStatuses = ["pending", "approved", "rejected"] as const
export const jobAdditionalSchema = z.object({
  description: requiredText("La descripcion", 500),
  amount: z.union([z.string(), z.number()])
    .refine((value) => /^\d+(?:\.\d{1,2})?$/.test(String(value)), "El valor admite maximo dos decimales")
    .transform(Number).pipe(z.number().finite().positive("El valor debe ser mayor que cero").max(999_999_999_999.99)),
  registered_date: calendarDateSchema,
}).strict()

export const jobAdditionalDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decision_note: optionalText(1_000),
}).strict()

const expenseAmount = z.coerce
  .number()
  .finite()
  .positive("El valor del gasto debe ser mayor que cero")
  .max(999_999_999_999.99, "El valor del gasto es demasiado alto")

export const jobExpenseSchema = z.object({
  expense_date: calendarDateSchema,
  category: z.enum(expenseCategories),
  description: requiredText("La descripcion", 500),
  amount: expenseAmount,
  note: optionalText(1_000),
})

export const expenseFiltersSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener el formato AAAA-MM").optional(),
  category: z.enum(expenseCategories).optional(),
})

export const paymentTypes = ["advance", "installment", "final", "other"] as const
export const jobClientPaymentSchema = z.object({
  payment_date: calendarDateSchema,
  payment_type: z.enum(paymentTypes),
  amount: z.coerce.number().finite().positive("El valor del cobro debe ser mayor que cero").max(999_999_999_999.99)
    .refine((value) => Number.isInteger(value * 100), "El valor del cobro admite maximo dos decimales"),
  note: optionalText(1_000),
})
export const advancePercentageSchema = z.object({
  advance_percentage: advancePercentage,
})

export const workerPaymentSchema = z
  .object({
    worker_id: idSchema,
    payment_date: calendarDateSchema,
    attendance_ids: z.array(idSchema).min(1, "Selecciona al menos un dia trabajado"),
    note: optionalText(1_000),
  })
  .superRefine((payment, context) => {
    if (new Set(payment.attendance_ids).size !== payment.attendance_ids.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["attendance_ids"],
        message: "No repitas asistencias en el mismo pago",
      })
    }
  })

const profitSharePercentage = z.coerce
  .number()
  .finite()
  .positive("El porcentaje debe ser mayor que cero")
  .max(100, "El porcentaje no puede superar 100")
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.000_001, "El porcentaje admite maximo dos decimales")

export const jobProfitSharesSchema = z
  .object({
    participants: z.array(z.object({
      worker_id: idSchema,
      percentage: profitSharePercentage,
    })).min(1, "Configura al menos un participante de reparto"),
  })
  .superRefine((value, context) => {
    const workerIds = value.participants.map((participant) => participant.worker_id)
    if (new Set(workerIds).size !== workerIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["participants"],
        message: "No repitas trabajadores en el reparto",
      })
    }
    const totalMinor = value.participants.reduce((total, participant) => total + Math.round(participant.percentage * 100), 0)
    if (totalMinor !== 10_000) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["participants"],
        message: "Los porcentajes de reparto deben sumar exactamente 100.00%",
      })
    }
  })

export function invalidRequest(error: ZodError) {
  const firstMessage = error.issues[0]?.message

  return NextResponse.json(
    {
      error: firstMessage || "Los datos enviados no son válidos",
      fields: error.flatten().fieldErrors,
    },
    { status: 400 }
  )
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

export function knownRequestError(error: unknown) {
  if (error instanceof ResourceNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 })
  }

  if (error instanceof ConflictError) {
    return NextResponse.json({ error: error.message }, { status: 409 })
  }

  return null
}

export function serverError(message: string) {
  return NextResponse.json({ error: message }, { status: 500 })
}
