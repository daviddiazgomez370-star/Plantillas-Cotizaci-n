import { query, generateUUID, transaction } from "./mysql"
import { ConflictError, ResourceNotFoundError } from "./errors"
import type { PoolConnection, RowDataPacket } from "mysql2/promise"

export type QuotationStatus = "pending" | "approved" | "converted" | "cancelled"

export interface Quotation {
  id: string
  created_at: string
  company_name: string
  company_nit: string
  company_address?: string
  company_phone?: string
  company_email?: string
  client_name: string
  client_nit?: string
  client_address?: string
  client_phone?: string
  client_email?: string
  products: any[]
  subtotal: number
  iva: number
  total: number
  delivery_time?: string
  warranty?: string
  observations?: string
  status: QuotationStatus
  work_start_date?: string
  work_end_date?: string
  pdf_url?: string
  updated_at: string
  job_id?: string
  has_job: boolean
}

export interface Invoice {
  id: string
  created_at: string
  quotation_id?: string
  free_document_id?: string
  company_name: string
  company_nit: string
  company_address?: string
  company_phone?: string
  company_email?: string
  client_name: string
  client_nit?: string
  client_address?: string
  client_phone?: string
  client_email?: string
  products: any[]
  subtotal: number
  iva: number
  total: number
  work_description?: string
  issue_date?: string
  work_start_date?: string
  work_end_date?: string
  payment_date?: string
  payment_method?: string
  pdf_url?: string
  updated_at: string
}

export async function saveQuotation(quotation: Omit<Quotation, "id" | "created_at" | "updated_at" | "job_id" | "has_job">) {
  const id = generateUUID()
  const productsJson = JSON.stringify(quotation.products)

  const sql = `
    INSERT INTO quotations (
      id, company_name, company_nit, company_address, company_phone, company_email,
      client_name, client_nit, client_address, client_phone, client_email,
      products, subtotal, iva, total, delivery_time, warranty, observations,
      status, work_start_date, work_end_date, pdf_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `

  await query(sql, [
    id,
    quotation.company_name,
    quotation.company_nit,
    quotation.company_address || null,
    quotation.company_phone || null,
    quotation.company_email || null,
    quotation.client_name,
    quotation.client_nit || null,
    quotation.client_address || null,
    quotation.client_phone || null,
    quotation.client_email || null,
    productsJson,
    quotation.subtotal,
    quotation.iva,
    quotation.total,
    quotation.delivery_time || null,
    quotation.warranty || null,
    quotation.observations || null,
    quotation.status,
    quotation.work_start_date || null,
    quotation.work_end_date || null,
    quotation.pdf_url || null,
  ])

  return getQuotationById(id)
}

export async function getQuotations() {
  const sql = `
    SELECT q.*, j.id AS job_id, CASE WHEN j.id IS NULL THEN 0 ELSE 1 END AS has_job
    FROM quotations q
    LEFT JOIN jobs j ON j.quotation_id = q.id
    ORDER BY q.created_at DESC
  `
  const results = await query<any[]>(sql)

  return results.map((row) => ({
    ...row,
    products: typeof row.products === "string" ? JSON.parse(row.products) : row.products,
    job_id: row.job_id || undefined,
    has_job: Boolean(row.has_job),
  })) as Quotation[]
}

export async function getQuotationById(id: string) {
  const sql = `
    SELECT q.*, j.id AS job_id, CASE WHEN j.id IS NULL THEN 0 ELSE 1 END AS has_job
    FROM quotations q
    LEFT JOIN jobs j ON j.quotation_id = q.id
    WHERE q.id = ?
  `
  const results = await query<any[]>(sql, [id])

  if (results.length === 0) {
    throw new Error("Cotización no encontrada")
  }

  const row = results[0]
  return {
    ...row,
    products: typeof row.products === "string" ? JSON.parse(row.products) : row.products,
    job_id: row.job_id || undefined,
    has_job: Boolean(row.has_job),
  } as Quotation
}

export async function updateQuotationStatus(id: string, status: QuotationStatus) {
  const sql = "UPDATE quotations SET status = ? WHERE id = ?"
  await query(sql, [status, id])
  return getQuotationById(id)
}

export async function saveInvoice(invoice: Omit<Invoice, "id" | "created_at" | "updated_at">) {
  const id = generateUUID()
  const productsJson = JSON.stringify(invoice.products)

  const sql = `
    INSERT INTO invoices (
      id, quotation_id, free_document_id, company_name, company_nit, company_address, company_phone, company_email,
      client_name, client_nit, client_address, client_phone, client_email,
      products, subtotal, iva, total, work_description, work_start_date, work_end_date,
      issue_date, payment_date, payment_method, pdf_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `

  await query(sql, [
    id,
    invoice.quotation_id || null,
    invoice.free_document_id || null,
    invoice.company_name,
    invoice.company_nit,
    invoice.company_address || null,
    invoice.company_phone || null,
    invoice.company_email || null,
    invoice.client_name,
    invoice.client_nit || null,
    invoice.client_address || null,
    invoice.client_phone || null,
    invoice.client_email || null,
    productsJson,
    invoice.subtotal,
    invoice.iva,
    invoice.total,
    invoice.work_description || null,
    invoice.work_start_date || null,
    invoice.work_end_date || null,
    invoice.issue_date || null,
    invoice.payment_date || null,
    invoice.payment_method || null,
    invoice.pdf_url || null,
  ])

  return getInvoiceById(id)
}

export async function saveInvoiceFromFreeDocument(
  invoice: Omit<Invoice, "id" | "created_at" | "updated_at">
) {
  if (!invoice.free_document_id) {
    throw new Error("Falta el documento libre de origen")
  }

  const id = generateUUID()
  const productsJson = JSON.stringify(invoice.products)

  await transaction(async (connection) => {
    const [documents] = await connection.execute<any[]>(
      "SELECT status FROM free_documents WHERE id = ? FOR UPDATE",
      [invoice.free_document_id]
    )
    const document = documents[0]

    if (!document) {
      throw new Error("El documento libre no existe")
    }
    if (document.status === "converted") {
      throw new Error("Este documento libre ya fue convertido en una cuenta de cobro")
    }

    await connection.execute(
      `INSERT INTO invoices (
        id, quotation_id, free_document_id, company_name, company_nit, company_address, company_phone, company_email,
        client_name, client_nit, client_address, client_phone, client_email,
        products, subtotal, iva, total, work_description, work_start_date, work_end_date,
        issue_date, payment_date, payment_method, pdf_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        invoice.quotation_id || null,
        invoice.free_document_id,
        invoice.company_name,
        invoice.company_nit,
        invoice.company_address || null,
        invoice.company_phone || null,
        invoice.company_email || null,
        invoice.client_name,
        invoice.client_nit || null,
        invoice.client_address || null,
        invoice.client_phone || null,
        invoice.client_email || null,
        productsJson,
        invoice.subtotal,
        invoice.iva,
        invoice.total,
        invoice.work_description || null,
        invoice.work_start_date || null,
        invoice.work_end_date || null,
        invoice.issue_date || null,
        invoice.payment_date || null,
        invoice.payment_method || null,
        invoice.pdf_url || null,
      ]
    )

    await connection.execute(
      "UPDATE free_documents SET status = 'converted', updated_at = NOW() WHERE id = ?",
      [invoice.free_document_id]
    )
  })

  return getInvoiceById(id)
}

export async function updateInvoice(id: string, invoice: Partial<Invoice>) {
  const productsJson = JSON.stringify(invoice.products ?? [])

  const sql = `
    UPDATE invoices SET
      company_name = ?, company_nit = ?, company_address = ?, company_phone = ?, company_email = ?,
      client_name = ?, client_nit = ?, client_address = ?, client_phone = ?, client_email = ?,
      products = ?, subtotal = ?, iva = ?, total = ?, work_description = ?, work_start_date = ?, work_end_date = ?,
      issue_date = ?, payment_date = ?, payment_method = ?,
      updated_at = NOW()
    WHERE id = ?
  `

  await query(sql, [
    invoice.company_name ?? "",
    invoice.company_nit ?? "",
    invoice.company_address ?? null,
    invoice.company_phone ?? null,
    invoice.company_email ?? null,
    invoice.client_name ?? "",
    invoice.client_nit ?? null,
    invoice.client_address ?? null,
    invoice.client_phone ?? null,
    invoice.client_email ?? null,
    productsJson,
    invoice.subtotal ?? 0,
    invoice.iva ?? 0,
    invoice.total ?? 0,
    invoice.work_description ?? null,
    invoice.work_start_date ?? null,
    invoice.work_end_date ?? null,
    invoice.issue_date ?? null,
    invoice.payment_date ?? null,
    invoice.payment_method ?? null,
    id,
  ])

  return getInvoiceById(id)
}

export async function getInvoices() {
  const sql = "SELECT * FROM invoices ORDER BY created_at DESC"
  const results = await query<any[]>(sql)

  return results.map((row) => ({
    ...row,
    products: typeof row.products === "string" ? JSON.parse(row.products) : row.products,
  })) as Invoice[]
}

export async function getInvoiceById(id: string) {
  const sql = "SELECT * FROM invoices WHERE id = ?"
  const results = await query<any[]>(sql, [id])

  if (results.length === 0) {
    throw new Error("Cuenta de cobro no encontrada")
  }

  const row = results[0]
  return {
    ...row,
    products: typeof row.products === "string" ? JSON.parse(row.products) : row.products,
  } as Invoice
}

export async function deleteQuotation(id: string) {
  try {
    const sql = "DELETE FROM quotations WHERE id = ?"
    await query(sql, [id])
  } catch (error: any) {
    if (error?.code === "ER_ROW_IS_REFERENCED_2" || error?.errno === 1451) {
      throw new ConflictError("No puedes eliminar una cotizacion que ya genero un trabajo")
    }
    throw error
  }
}

export async function deleteInvoice(id: string) {
  const sql = "DELETE FROM invoices WHERE id = ?"
  await query(sql, [id])
}

// ---- Documentos Libres ----

export type FreeDocumentStatus = "pending" | "converted"

export interface FreeDocument {
  id: string
  created_at: string
  document_title: string
  document_number?: string
  company_name: string
  company_nit?: string
  company_address?: string
  company_phone?: string
  company_email?: string
  client_name: string
  client_nit?: string
  client_address?: string
  client_phone?: string
  client_email?: string
  general_description?: string
  items: any[]
  total: number
  delivery_days?: number
  warranty_months?: number
  notes?: string
  document_date?: string
  status: FreeDocumentStatus
  updated_at: string
}

export async function saveFreeDocument(doc: Omit<FreeDocument, "id" | "created_at" | "updated_at" | "status">) {
  const id = generateUUID()
  const itemsJson = JSON.stringify(doc.items)

  const sql = `
    INSERT INTO free_documents (
      id, document_title, document_number,
      company_name, company_nit, company_address, company_phone, company_email,
      client_name, client_nit, client_address, client_phone, client_email,
      general_description, items, total,
      delivery_days, warranty_months, notes, document_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `

  await query(sql, [
    id,
    doc.document_title,
    doc.document_number || `DOC-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`,
    doc.company_name,
    doc.company_nit || null,
    doc.company_address || null,
    doc.company_phone || null,
    doc.company_email || null,
    doc.client_name,
    doc.client_nit || null,
    doc.client_address || null,
    doc.client_phone || null,
    doc.client_email || null,
    doc.general_description || null,
    itemsJson,
    doc.total,
    doc.delivery_days ?? 0,
    doc.warranty_months ?? 0,
    doc.notes || null,
    doc.document_date || null,
  ])

  return getFreeDocumentById(id)
}

export async function getFreeDocuments() {
  const sql = "SELECT * FROM free_documents ORDER BY created_at DESC"
  const results = await query<any[]>(sql)

  return results.map((row) => ({
    ...row,
    items: typeof row.items === "string" ? JSON.parse(row.items) : row.items,
    status: row.status || "pending",
  })) as FreeDocument[]
}

export async function getFreeDocumentById(id: string) {
  const sql = "SELECT * FROM free_documents WHERE id = ?"
  const results = await query<any[]>(sql, [id])

  if (results.length === 0) {
    throw new Error("Documento libre no encontrado")
  }

  const row = results[0]
  return {
    ...row,
    items: typeof row.items === "string" ? JSON.parse(row.items) : row.items,
    status: row.status || "pending",
  } as FreeDocument
}

export async function updateFreeDocument(id: string, doc: Partial<FreeDocument>) {
  const itemsJson = JSON.stringify(doc.items ?? [])

  const sql = `
    UPDATE free_documents SET
      document_title = ?, document_number = ?,
      company_name = ?, company_nit = ?, company_address = ?, company_phone = ?, company_email = ?,
      client_name = ?, client_nit = ?, client_address = ?, client_phone = ?, client_email = ?,
      general_description = ?, items = ?, total = ?,
      delivery_days = ?, warranty_months = ?, notes = ?, document_date = ?,
      updated_at = NOW()
    WHERE id = ?
  `

  await query(sql, [
    doc.document_title ?? "DOCUMENTO",
    doc.document_number ?? null,
    doc.company_name ?? "",
    doc.company_nit ?? null,
    doc.company_address ?? null,
    doc.company_phone ?? null,
    doc.company_email ?? null,
    doc.client_name ?? "",
    doc.client_nit ?? null,
    doc.client_address ?? null,
    doc.client_phone ?? null,
    doc.client_email ?? null,
    doc.general_description ?? null,
    itemsJson,
    doc.total ?? 0,
    doc.delivery_days ?? 0,
    doc.warranty_months ?? 0,
    doc.notes ?? null,
    doc.document_date ?? null,
    id,
  ])

  return getFreeDocumentById(id)
}

export async function deleteFreeDocument(id: string) {
  const sql = "DELETE FROM free_documents WHERE id = ?"
  await query(sql, [id])
}

// ---- Clientes ----

export interface Client {
  id: string
  created_at: string
  name: string
  nit?: string
  address?: string
  phone?: string
  email?: string
  notes?: string
  updated_at: string
}

export async function saveClient(client: Omit<Client, "id" | "created_at" | "updated_at">) {
  const id = generateUUID()

  const sql = `
    INSERT INTO clients (id, name, nit, address, phone, email, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `

  await query(sql, [
    id,
    client.name,
    client.nit || null,
    client.address || null,
    client.phone || null,
    client.email || null,
    client.notes || null,
  ])

  return getClientById(id)
}

export async function getClients() {
  const sql = "SELECT * FROM clients ORDER BY created_at DESC"
  return (await query<Client[]>(sql)) as Client[]
}

export async function getClientById(id: string) {
  const sql = "SELECT * FROM clients WHERE id = ?"
  const results = await query<Client[]>(sql, [id])

  if (results.length === 0) {
    throw new Error("Cliente no encontrado")
  }

  return results[0]
}

export async function updateClient(id: string, client: Partial<Client>) {
  const sql = `
    UPDATE clients SET
      name = ?, nit = ?, address = ?, phone = ?, email = ?, notes = ?,
      updated_at = NOW()
    WHERE id = ?
  `

  await query(sql, [
    client.name || "",
    client.nit || null,
    client.address || null,
    client.phone || null,
    client.email || null,
    client.notes || null,
    id,
  ])

  return getClientById(id)
}

export async function deleteClient(id: string) {
  const sql = "DELETE FROM clients WHERE id = ?"
  await query(sql, [id])
}

// ---- Trabajadores y trabajos (Fase 1) ----

export type WorkerCompensationType = "daily_rate" | "profit_share"
export type JobStatus = "accepted" | "in_progress" | "completed"
export type JobOrigin = "quotation" | "verbal_agreement" | "other"
export type JobBillingMode = "normal" | "by_cuts"

export interface Worker {
  id: string
  name: string
  job_title: string
  phone?: string
  compensation_type: WorkerCompensationType
  daily_rate?: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface JobWorker {
  id: string
  name: string
  job_title: string
  compensation_type: WorkerCompensationType
  daily_rate?: number
  is_active: boolean
  assigned_at: string
}

export interface JobStatusHistory {
  id: number
  previous_status?: JobStatus
  new_status: JobStatus
  changed_at: string
}

export interface Job {
  id: string
  name: string
  description?: string
  client_id?: string
  client_name?: string
  quotation_id?: string
  agreed_value: number
  origin: JobOrigin
  billing_mode: JobBillingMode
  advance_percentage?: number
  start_date?: string
  end_date?: string
  status: JobStatus
  notes?: string
  worker_count?: number
  created_at: string
  updated_at: string
  workers?: JobWorker[]
  status_history?: JobStatusHistory[]
}

export interface WorkerInput {
  name: string
  job_title: string
  phone?: string
  compensation_type: WorkerCompensationType
  daily_rate?: number
}

export interface JobInput {
  name: string
  description?: string
  client_id?: string
  agreed_value: number
  origin: JobOrigin
  billing_mode: JobBillingMode
  start_date?: string
  end_date?: string
  notes?: string
}

export interface QuotationJobInput {
  name: string
  description?: string
  client_id: string
  start_date?: string
  end_date?: string
  notes?: string
  advance_percentage: number
  billing_mode: JobBillingMode
  worker_ids?: string[]
}

function toDateInputValue(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return typeof value === "string" ? value.slice(0, 10) : value
}

function normalizeWorker(row: any): Worker {
  return {
    ...row,
    daily_rate: row.daily_rate === null || row.daily_rate === undefined ? undefined : Number(row.daily_rate),
    is_active: Boolean(row.is_active),
  }
}

function normalizeJob(row: any): Job {
  return {
    ...row,
    agreed_value: Number(row.agreed_value),
    advance_percentage: row.advance_percentage === undefined ? undefined : Number(row.advance_percentage),
    worker_count: row.worker_count === undefined ? undefined : Number(row.worker_count),
    start_date: toDateInputValue(row.start_date) as string | undefined,
    end_date: toDateInputValue(row.end_date) as string | undefined,
  }
}

async function assertOptionalReference(
  connection: PoolConnection,
  table: "clients" | "quotations",
  id: string | undefined,
  label: string
) {
  if (!id) return
  const [rows] = await connection.execute<any[]>(`SELECT id FROM ${table} WHERE id = ?`, [id])
  if (rows.length === 0) throw new ResourceNotFoundError(`${label} no encontrado`)
}

async function getWorkersForAssignment(connection: PoolConnection, workerIds: string[]) {
  if (workerIds.length === 0) return

  const placeholders = workerIds.map(() => "?").join(", ")
  const [workers] = await connection.execute<any[]>(
    `SELECT id, is_active FROM workers WHERE id IN (${placeholders}) FOR UPDATE`,
    workerIds
  )
  const foundIds = new Set(workers.map((worker: { id: string }) => worker.id))
  const missingId = workerIds.find((workerId) => !foundIds.has(workerId))
  if (missingId) throw new ResourceNotFoundError("Uno de los trabajadores seleccionados no existe")

  if (workers.some((worker: { is_active: number }) => !worker.is_active)) {
    throw new ConflictError("No puedes asignar trabajadores inactivos a un trabajo")
  }
}

async function assertJobExists(connection: PoolConnection, jobId: string, lock = false) {
  const [jobs] = await connection.execute<any[]>(
    `SELECT id, status, quotation_id FROM jobs WHERE id = ?${lock ? " FOR UPDATE" : ""}`,
    [jobId]
  )
  if (jobs.length === 0) throw new ResourceNotFoundError("Trabajo no encontrado")
  return jobs[0] as { id: string; status: JobStatus; quotation_id: string | null }
}

export async function saveWorker(worker: WorkerInput) {
  const id = generateUUID()
  await query(
    `INSERT INTO workers (id, name, job_title, phone, compensation_type, daily_rate)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      id,
      worker.name,
      worker.job_title,
      worker.phone || null,
      worker.compensation_type,
      worker.daily_rate ?? null,
    ]
  )
  return getWorkerById(id)
}

export async function getWorkers() {
  const workers = await query<any[]>("SELECT * FROM workers ORDER BY is_active DESC, name ASC")
  return workers.map(normalizeWorker)
}

export async function getWorkerById(id: string) {
  const workers = await query<any[]>("SELECT * FROM workers WHERE id = ?", [id])
  if (workers.length === 0) throw new ResourceNotFoundError("Trabajador no encontrado")
  return normalizeWorker(workers[0])
}

export async function updateWorker(id: string, worker: WorkerInput) {
  const result = await query<any>(
    `UPDATE workers SET
       name = ?, job_title = ?, phone = ?, compensation_type = ?, daily_rate = ?, updated_at = NOW()
     WHERE id = ?`,
    [
      worker.name,
      worker.job_title,
      worker.phone || null,
      worker.compensation_type,
      worker.daily_rate ?? null,
      id,
    ]
  )
  if (result.affectedRows === 0) throw new ResourceNotFoundError("Trabajador no encontrado")
  return getWorkerById(id)
}

export async function setWorkerActive(id: string, isActive: boolean) {
  const result = await query<any>(
    "UPDATE workers SET is_active = ?, updated_at = NOW() WHERE id = ?",
    [isActive, id]
  )
  if (result.affectedRows === 0) throw new ResourceNotFoundError("Trabajador no encontrado")
  return getWorkerById(id)
}

export async function saveJob(job: JobInput, workerIds: string[] = []) {
  const id = generateUUID()

  await transaction(async (connection) => {
    await assertOptionalReference(connection, "clients", job.client_id, "Cliente")
    await getWorkersForAssignment(connection, workerIds)

    await connection.execute(
      `INSERT INTO jobs (
        id, name, description, client_id, agreed_value, origin, billing_mode, start_date, end_date, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', ?)`,
      [
        id,
        job.name,
        job.description || null,
        job.client_id || null,
        job.agreed_value,
        job.origin,
        job.billing_mode,
        job.start_date || null,
        job.end_date || null,
        job.notes || null,
      ]
    )
    await connection.execute(
      "INSERT INTO job_status_history (job_id, previous_status, new_status) VALUES (?, NULL, 'accepted')",
      [id]
    )

    for (const workerId of workerIds) {
      await connection.execute("INSERT INTO job_workers (job_id, worker_id) VALUES (?, ?)", [id, workerId])
    }
  })

  return getJobById(id)
}

export async function getJobs() {
  const jobs = await query<any[]>(`
    SELECT j.*, c.name AS client_name,
      (SELECT COUNT(*) FROM job_workers jw WHERE jw.job_id = j.id) AS worker_count
    FROM jobs j
    LEFT JOIN clients c ON c.id = j.client_id
    ORDER BY j.created_at DESC
  `)
  return jobs.map(normalizeJob)
}

export async function getJobById(id: string) {
  const jobs = await query<any[]>(`
    SELECT j.*, c.name AS client_name
    FROM jobs j
    LEFT JOIN clients c ON c.id = j.client_id
    WHERE j.id = ?
  `, [id])
  if (jobs.length === 0) throw new ResourceNotFoundError("Trabajo no encontrado")

  const [workers, statusHistory] = await Promise.all([
    query<any[]>(`
      SELECT w.id, w.name, w.job_title, w.compensation_type, w.daily_rate, w.is_active, jw.assigned_at
      FROM job_workers jw
      INNER JOIN workers w ON w.id = jw.worker_id
      WHERE jw.job_id = ?
      ORDER BY w.name ASC
    `, [id]),
    query<any[]>(`
      SELECT id, previous_status, new_status, changed_at
      FROM job_status_history
      WHERE job_id = ?
      ORDER BY changed_at DESC, id DESC
    `, [id]),
  ])

  return {
    ...normalizeJob(jobs[0]),
    workers: workers.map((worker) => normalizeWorker(worker)),
    status_history: statusHistory,
  }
}

export async function updateJob(id: string, job: JobInput) {
  await transaction(async (connection) => {
    const existingJob = await assertJobExists(connection, id, true)
    await assertFinancialCloseOpen(connection, id)
    await assertOptionalReference(connection, "clients", job.client_id, "Cliente")

    if (existingJob.quotation_id) {
      if (job.origin !== "quotation") {
        throw new ConflictError("Un trabajo creado desde cotizacion debe conservar el origen quotation")
      }
    } else if (job.origin === "quotation") {
      throw new ConflictError("Un trabajo manual no puede tener origen quotation")
    }

    await connection.execute(
      `UPDATE jobs SET
        name = ?, description = ?, client_id = ?, agreed_value = ?,
        origin = ?, billing_mode = ?, start_date = ?, end_date = ?, notes = ?, updated_at = NOW()
      WHERE id = ?`,
      [
        job.name,
        job.description || null,
        job.client_id || null,
        job.agreed_value,
        job.origin,
        job.billing_mode,
        job.start_date || null,
        job.end_date || null,
        job.notes || null,
        id,
      ]
    )
  })
  return getJobById(id)
}

export async function createJobFromQuotation(quotationId: string, job: QuotationJobInput) {
  const id = generateUUID()
  const workerIds = job.worker_ids || []

  try {
    await transaction(async (connection) => {
      const [quotations] = await connection.execute<RowDataPacket[]>(
        "SELECT id, status, total FROM quotations WHERE id = ? FOR UPDATE",
        [quotationId]
      )
      const quotation = quotations[0]
      if (!quotation) throw new ResourceNotFoundError("Cotizacion no encontrada")
      if (quotation.status !== "approved") {
        throw new ConflictError("Solo una cotizacion aprobada puede crear un trabajo")
      }

      const [linkedJobs] = await connection.execute<RowDataPacket[]>(
        "SELECT id FROM jobs WHERE quotation_id = ? FOR UPDATE",
        [quotationId]
      )
      if (linkedJobs.length > 0) {
        throw new ConflictError("Esta cotizacion ya genero un trabajo")
      }

      const [clients] = await connection.execute<RowDataPacket[]>(
        "SELECT id FROM clients WHERE id = ? FOR UPDATE",
        [job.client_id]
      )
      if (clients.length === 0) throw new ResourceNotFoundError("Cliente no encontrado")

      await getWorkersForAssignment(connection, workerIds)

      await connection.execute(
        `INSERT INTO jobs (
          id, name, description, client_id, quotation_id, agreed_value, start_date, end_date,
          origin, billing_mode, status, notes, advance_percentage
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'quotation', ?, 'accepted', ?, ?)`,
        [
          id,
          job.name,
          job.description || null,
          job.client_id,
          quotationId,
          quotation.total,
          job.start_date || null,
          job.end_date || null,
          job.billing_mode,
          job.notes || null,
          job.advance_percentage,
        ]
      )
      await connection.execute(
        "INSERT INTO job_status_history (job_id, previous_status, new_status) VALUES (?, NULL, 'accepted')",
        [id]
      )

      for (const workerId of workerIds) {
        await connection.execute("INSERT INTO job_workers (job_id, worker_id) VALUES (?, ?)", [id, workerId])
      }
    })
  } catch (error: any) {
    if (error?.code === "ER_DUP_ENTRY" || error?.errno === 1062) {
      throw new ConflictError("Esta cotizacion ya genero un trabajo")
    }
    throw error
  }

  return getJobById(id)
}

const allowedJobTransitions: Record<JobStatus, JobStatus[]> = {
  accepted: ["in_progress"],
  in_progress: ["completed"],
  completed: [],
}

export async function updateJobStatus(id: string, nextStatus: JobStatus) {
  await transaction(async (connection) => {
    const job = await assertJobExists(connection, id, true)
    await assertFinancialCloseOpen(connection, id)
    if (job.status === nextStatus || !allowedJobTransitions[job.status].includes(nextStatus)) {
      throw new ConflictError("La transicion de estado solicitada no es valida")
    }

    await connection.execute("UPDATE jobs SET status = ?, updated_at = NOW() WHERE id = ?", [nextStatus, id])
    await connection.execute(
      "INSERT INTO job_status_history (job_id, previous_status, new_status) VALUES (?, ?, ?)",
      [id, job.status, nextStatus]
    )
  })
  return getJobById(id)
}

export async function assignWorkersToJob(jobId: string, workerIds: string[]) {
  await transaction(async (connection) => {
    await assertJobExists(connection, jobId, true)
    await getWorkersForAssignment(connection, workerIds)
    const placeholders = workerIds.map(() => "?").join(", ")
    const [existing] = await connection.execute<any[]>(
      `SELECT worker_id FROM job_workers WHERE job_id = ? AND worker_id IN (${placeholders}) FOR UPDATE`,
      [jobId, ...workerIds]
    )
    if (existing.length > 0) {
      throw new ConflictError("Uno de los trabajadores ya esta asignado a este trabajo")
    }

    for (const workerId of workerIds) {
      await connection.execute("INSERT INTO job_workers (job_id, worker_id) VALUES (?, ?)", [jobId, workerId])
    }
  })
  return getJobById(jobId)
}

export async function removeWorkerFromJob(jobId: string, workerId: string) {
  await transaction(async (connection) => {
    await assertJobExists(connection, jobId, true)
    const [result] = await connection.execute<any>(
      "DELETE FROM job_workers WHERE job_id = ? AND worker_id = ?",
      [jobId, workerId]
    )
    if (result.affectedRows === 0) {
      throw new ResourceNotFoundError("El trabajador no esta asignado a este trabajo")
    }
  })
  return getJobById(jobId)
}

// ---- Dias trabajados y asistencia (Fase 2) ----

export type AttendanceStatus = "worked" | "not_worked"

export interface WorkAttendance {
  id: string
  job_id: string
  job_name: string
  worker_id: string
  worker_name: string
  worker_job_title: string
  worker_is_active: boolean
  work_date: string
  status: AttendanceStatus
  note?: string
  created_at: string
  updated_at: string
}

export interface AttendanceCount {
  worker_id: string
  worker_name: string
  worker_job_title: string
  worker_is_active: boolean
  worked_days: number
}

type WorkAttendanceRow = Omit<WorkAttendance, "worker_is_active" | "note"> & {
  worker_is_active: number
  note: string | null
}

type AttendanceCountRow = Omit<AttendanceCount, "worker_is_active" | "worked_days"> & {
  worker_is_active: number
  worked_days: number | string
}

export interface AttendanceFilters {
  month?: string
  worker_id?: string
  status?: AttendanceStatus
}

export interface AttendanceInput {
  work_date: string
  records: Array<{
    worker_id: string
    status: AttendanceStatus
    note?: string
  }>
}

type AssignedWorkerRow = RowDataPacket & {
  worker_id: string
  is_active: number
}

type AttendanceIdRow = RowDataPacket & {
  id: string
}

function normalizeWorkAttendance(row: WorkAttendanceRow): WorkAttendance {
  return {
    ...row,
    worker_is_active: Boolean(row.worker_is_active),
    note: row.note || undefined,
  }
}

export async function getJobAttendance(jobId: string, filters: AttendanceFilters = {}) {
  const job = await getJobById(jobId)
  const where = ["wa.job_id = ?"]
  const params: Array<string> = [jobId]

  if (filters.month) {
    const firstDay = `${filters.month}-01`
    where.push("wa.work_date >= ?", "wa.work_date < DATE_ADD(?, INTERVAL 1 MONTH)")
    params.push(firstDay, firstDay)
  }
  if (filters.worker_id) {
    where.push("wa.worker_id = ?")
    params.push(filters.worker_id)
  }
  if (filters.status) {
    where.push("wa.status = ?")
    params.push(filters.status)
  }

  const attendance = await query<WorkAttendanceRow[]>(`
    SELECT
      wa.id, wa.job_id, j.name AS job_name, wa.worker_id, w.name AS worker_name,
      w.job_title AS worker_job_title, w.is_active AS worker_is_active,
      DATE_FORMAT(wa.work_date, '%Y-%m-%d') AS work_date, wa.status, wa.note,
      wa.created_at, wa.updated_at
    FROM work_attendance wa
    INNER JOIN jobs j ON j.id = wa.job_id
    INNER JOIN workers w ON w.id = wa.worker_id
    WHERE ${where.join(" AND ")}
    ORDER BY wa.work_date DESC, w.name ASC
  `, params)

  const counterParams: Array<string> = [jobId, jobId, jobId]
  const counterDateFilter = filters.month
    ? "AND wa.work_date >= ? AND wa.work_date < DATE_ADD(?, INTERVAL 1 MONTH)"
    : ""
  if (filters.month) {
    const firstDay = `${filters.month}-01`
    counterParams.push(firstDay, firstDay)
  }

  const counts = await query<AttendanceCountRow[]>(`
    SELECT
      participants.worker_id, w.name AS worker_name, w.job_title AS worker_job_title,
      w.is_active AS worker_is_active, COUNT(wa.id) AS worked_days
    FROM (
      SELECT worker_id FROM job_workers WHERE job_id = ?
      UNION
      SELECT worker_id FROM work_attendance WHERE job_id = ?
    ) AS participants
    INNER JOIN workers w ON w.id = participants.worker_id
    LEFT JOIN work_attendance wa
      ON wa.job_id = ?
      AND wa.worker_id = participants.worker_id
      AND wa.status = 'worked'
      ${counterDateFilter}
    GROUP BY participants.worker_id, w.name, w.job_title, w.is_active
    ORDER BY w.name ASC
  `, counterParams)

  return {
    job,
    records: attendance.map(normalizeWorkAttendance),
    counts: counts.map((count) => ({
      ...count,
      worker_is_active: Boolean(count.worker_is_active),
      worked_days: Number(count.worked_days),
    })),
  }
}

export async function saveJobAttendance(jobId: string, attendance: AttendanceInput) {
  let created = 0
  let updated = 0

  await transaction(async (connection) => {
    const job = await assertJobExists(connection, jobId, true)
    if (job.status === "accepted") {
      throw new ConflictError("La asistencia solo se puede registrar cuando el trabajo esta En proceso")
    }
    if (job.status === "completed") {
      throw new ConflictError("No se puede modificar la asistencia de un trabajo Finalizado")
    }

    const workerIds = attendance.records.map((record) => record.worker_id)
    const placeholders = workerIds.map(() => "?").join(", ")
    const [assignedWorkers] = await connection.execute<AssignedWorkerRow[]>(
      `SELECT jw.worker_id, w.is_active
       FROM job_workers jw
       INNER JOIN workers w ON w.id = jw.worker_id
       WHERE jw.job_id = ? AND jw.worker_id IN (${placeholders})
       FOR UPDATE`,
      [jobId, ...workerIds]
    )
    const assignedById = new Map(assignedWorkers.map((worker) => [worker.worker_id, worker]))
    const missingWorker = workerIds.find((workerId) => !assignedById.has(workerId))
    if (missingWorker) {
      throw new ConflictError("Solo puedes registrar asistencia para trabajadores asignados al trabajo")
    }
    if (assignedWorkers.some((worker) => !worker.is_active)) {
      throw new ConflictError("No puedes registrar asistencia nueva para trabajadores inactivos")
    }

    for (const record of attendance.records) {
      const [existing] = await connection.execute<AttendanceIdRow[]>(
        `SELECT id FROM work_attendance
         WHERE job_id = ? AND worker_id = ? AND work_date = ?
         FOR UPDATE`,
        [jobId, record.worker_id, attendance.work_date]
      )

      if (existing.length > 0) {
        const [paidDays] = await connection.execute<RowDataPacket[]>(
          "SELECT id FROM worker_payment_days WHERE attendance_id = ? FOR UPDATE",
          [existing[0].id]
        )
        if (paidDays.length > 0) {
          throw new ConflictError("No se puede modificar esta asistencia porque ya esta incluida en un pago al trabajador")
        }
        await connection.execute(
          `UPDATE work_attendance
           SET status = ?, note = ?, updated_at = NOW()
           WHERE id = ?`,
          [record.status, record.note || null, existing[0].id]
        )
        updated += 1
      } else {
        await connection.execute(
          `INSERT INTO work_attendance (id, job_id, worker_id, work_date, status, note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [generateUUID(), jobId, record.worker_id, attendance.work_date, record.status, record.note || null]
        )
        created += 1
      }
    }
  })

  return { created, updated }
}

// ---- Gastos por trabajo (Fase 3) ----

export type ExpenseCategory = "materials" | "transport" | "tools" | "food" | "services" | "other"

export interface JobExpense {
  id: string
  job_id: string
  expense_date: string
  category: ExpenseCategory
  description: string
  amount: number
  note?: string
  created_at: string
  updated_at: string
}

export interface JobExpenseInput {
  expense_date: string
  category: ExpenseCategory
  description: string
  amount: number
  note?: string
}

export interface ExpenseFilters {
  month?: string
  category?: ExpenseCategory
}

export interface ExpenseCategoryTotal {
  category: ExpenseCategory
  total: number
}

type JobExpenseRow = Omit<JobExpense, "amount" | "note"> & {
  amount: number | string
  note: string | null
}

type ExpenseSummaryRow = RowDataPacket & {
  expense_count: number | string
  total_expenses: number | string | null
}

type ExpenseCategoryTotalRow = RowDataPacket & {
  category: ExpenseCategory
  total: number | string
}

type ExpenseIdRow = RowDataPacket & {
  id: string
}

function normalizeJobExpense(row: JobExpenseRow): JobExpense {
  return {
    ...row,
    amount: Number(row.amount),
    note: row.note || undefined,
  }
}

function expenseWhere(jobId: string, filters: ExpenseFilters) {
  const where = ["job_id = ?"]
  const params: string[] = [jobId]

  if (filters.month) {
    const firstDay = `${filters.month}-01`
    where.push("expense_date >= ?", "expense_date < DATE_ADD(?, INTERVAL 1 MONTH)")
    params.push(firstDay, firstDay)
  }
  if (filters.category) {
    where.push("category = ?")
    params.push(filters.category)
  }
  return { where, params }
}

async function getJobExpenseById(jobId: string, expenseId: string) {
  const expenses = await query<JobExpenseRow[]>(`
    SELECT id, job_id, DATE_FORMAT(expense_date, '%Y-%m-%d') AS expense_date,
      category, description, amount, note, created_at, updated_at
    FROM job_expenses
    WHERE id = ? AND job_id = ?
  `, [expenseId, jobId])
  if (expenses.length === 0) throw new ResourceNotFoundError("Gasto no encontrado para este trabajo")
  return normalizeJobExpense(expenses[0])
}

function assertExpensesEditable(status: JobStatus) {
  if (status === "completed") {
    throw new ConflictError("No se pueden modificar los gastos de un trabajo Finalizado")
  }
}

export async function getJobExpenses(jobId: string, filters: ExpenseFilters = {}) {
  const job = await getJobById(jobId)
  const { where, params } = expenseWhere(jobId, filters)
  const condition = where.join(" AND ")

  const [expenses, summaries, categoryTotals] = await Promise.all([
    query<JobExpenseRow[]>(`
      SELECT id, job_id, DATE_FORMAT(expense_date, '%Y-%m-%d') AS expense_date,
        category, description, amount, note, created_at, updated_at
      FROM job_expenses
      WHERE ${condition}
      ORDER BY expense_date DESC, created_at DESC
    `, params),
    query<ExpenseSummaryRow[]>(`
      SELECT COUNT(*) AS expense_count, COALESCE(SUM(amount), 0) AS total_expenses
      FROM job_expenses
      WHERE ${condition}
    `, params),
    query<ExpenseCategoryTotalRow[]>(`
      SELECT category, SUM(amount) AS total
      FROM job_expenses
      WHERE ${condition}
      GROUP BY category
      ORDER BY category ASC
    `, params),
  ])

  const summary = summaries[0]
  return {
    job,
    expenses: expenses.map(normalizeJobExpense),
    summary: {
      expense_count: Number(summary?.expense_count || 0),
      total_expenses: Number(summary?.total_expenses || 0),
      by_category: categoryTotals.map((total) => ({ category: total.category, total: Number(total.total) })),
    },
  }
}

export async function saveJobExpense(jobId: string, expense: JobExpenseInput) {
  const id = generateUUID()
  await transaction(async (connection) => {
    const job = await assertJobExists(connection, jobId, true)
    await assertFinancialCloseOpen(connection, jobId)
    assertExpensesEditable(job.status)
    await connection.execute(
      `INSERT INTO job_expenses (id, job_id, expense_date, category, description, amount, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, jobId, expense.expense_date, expense.category, expense.description, expense.amount, expense.note || null]
    )
  })
  return getJobExpenseById(jobId, id)
}

export async function updateJobExpense(jobId: string, expenseId: string, expense: JobExpenseInput) {
  await transaction(async (connection) => {
    const job = await assertJobExists(connection, jobId, true)
    await assertFinancialCloseOpen(connection, jobId)
    assertExpensesEditable(job.status)
    const [existing] = await connection.execute<ExpenseIdRow[]>(
      "SELECT id FROM job_expenses WHERE id = ? AND job_id = ? FOR UPDATE",
      [expenseId, jobId]
    )
    if (existing.length === 0) throw new ResourceNotFoundError("Gasto no encontrado para este trabajo")
    await connection.execute(
      `UPDATE job_expenses
       SET expense_date = ?, category = ?, description = ?, amount = ?, note = ?, updated_at = NOW()
       WHERE id = ?`,
      [expense.expense_date, expense.category, expense.description, expense.amount, expense.note || null, expenseId]
    )
  })
  return getJobExpenseById(jobId, expenseId)
}

export async function deleteJobExpense(jobId: string, expenseId: string) {
  await transaction(async (connection) => {
    const job = await assertJobExists(connection, jobId, true)
    await assertFinancialCloseOpen(connection, jobId)
    assertExpensesEditable(job.status)
    const [existing] = await connection.execute<ExpenseIdRow[]>(
      "SELECT id FROM job_expenses WHERE id = ? AND job_id = ? FOR UPDATE",
      [expenseId, jobId]
    )
    if (existing.length === 0) throw new ResourceNotFoundError("Gasto no encontrado para este trabajo")
    await connection.execute("DELETE FROM job_expenses WHERE id = ?", [expenseId])
  })
}

// ---- Cobros del cliente (Fase 4) ----
export type PaymentType = "advance" | "installment" | "final" | "other"
export interface JobClientPayment { id: string; job_id: string; payment_date: string; payment_type: PaymentType; amount: number; note?: string; created_at: string; updated_at: string }
export interface JobClientPaymentInput { payment_date: string; payment_type: PaymentType; amount: number; note?: string }
type PaymentRow = Omit<JobClientPayment, "amount" | "note"> & { amount: number | string; note: string | null }
const normalizePayment = (row: PaymentRow): JobClientPayment => ({ ...row, amount: Number(row.amount), note: row.note || undefined })
const toMinorUnits = (amount: number) => Math.round(amount * 100)
const fromMinorUnits = (amount: number) => amount / 100

async function paymentSummary(connection: PoolConnection, jobId: string, excludeId?: string) {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT COALESCE(SUM(amount), 0) AS total FROM job_client_payments WHERE job_id = ?${excludeId ? " AND id <> ?" : ""}`, excludeId ? [jobId, excludeId] : [jobId])
  return toMinorUnits(Number(rows[0]?.total || 0))
}

async function lockJobForPayment(connection: PoolConnection, jobId: string) {
  const [jobs] = await connection.execute<RowDataPacket[]>("SELECT agreed_value FROM jobs WHERE id = ? FOR UPDATE", [jobId])
  if (!jobs.length) throw new ResourceNotFoundError("Trabajo no encontrado")
  return toMinorUnits(Number(jobs[0].agreed_value))
}

async function ensurePaymentFits(connection: PoolConnection, jobId: string, amount: number, excludeId?: string, agreedValue?: number) {
  const agreed = agreedValue ?? await lockJobForPayment(connection, jobId)
  const received = await paymentSummary(connection, jobId, excludeId)
  if (received + toMinorUnits(amount) > agreed) {
    throw new ConflictError(`El cobro supera el valor acordado. Saldo pendiente: ${fromMinorUnits(Math.max(0, agreed - received))}`)
  }
}
export async function getJobPayments(jobId: string) {
  const job = await getJobById(jobId)
  const rows = await query<PaymentRow[]>("SELECT id, job_id, DATE_FORMAT(payment_date, '%Y-%m-%d') AS payment_date, payment_type, amount, note, created_at, updated_at FROM job_client_payments WHERE job_id = ? ORDER BY payment_date DESC, created_at DESC", [jobId])
  const payments = rows.map(normalizePayment); const received = payments.reduce((sum, p) => sum + toMinorUnits(p.amount), 0); const agreed = toMinorUnits(job.agreed_value); const advance = job.advance_percentage ?? 50
  return { job, payments, summary: { advance_percentage: advance, advance_expected: job.agreed_value * advance / 100, total_received: fromMinorUnits(received), balance_due: fromMinorUnits(agreed - received), financial_status: received === 0 ? "no_payments" : received === agreed ? "paid" : "partial" } }
}
export async function saveJobPayment(jobId: string, payment: JobClientPaymentInput) { const id = generateUUID(); await transaction(async c => { const agreedValue = await lockJobForPayment(c, jobId); await assertFinancialCloseOpen(c, jobId); await ensurePaymentFits(c, jobId, payment.amount, undefined, agreedValue); await c.execute("INSERT INTO job_client_payments (id,job_id,payment_date,payment_type,amount,note) VALUES (?,?,?,?,?,?)", [id,jobId,payment.payment_date,payment.payment_type,payment.amount,payment.note||null]) }); return id }
export async function updateJobPayment(jobId: string, id: string, payment: JobClientPaymentInput) { await transaction(async c => { const agreedValue=await lockJobForPayment(c,jobId); await assertFinancialCloseOpen(c,jobId); const [found]=await c.execute<RowDataPacket[]>("SELECT id FROM job_client_payments WHERE id=? AND job_id=? FOR UPDATE",[id,jobId]); if(!found.length) throw new ResourceNotFoundError("Cobro no encontrado para este trabajo"); await ensurePaymentFits(c,jobId,payment.amount,id,agreedValue); await c.execute("UPDATE job_client_payments SET payment_date=?,payment_type=?,amount=?,note=?,updated_at=NOW() WHERE id=?",[payment.payment_date,payment.payment_type,payment.amount,payment.note||null,id]) }) }
export async function deleteJobPayment(jobId: string, id: string) { await transaction(async c => { await assertJobExists(c,jobId,true); await assertFinancialCloseOpen(c,jobId); const [found]=await c.execute<RowDataPacket[]>("SELECT id FROM job_client_payments WHERE id=? AND job_id=? FOR UPDATE",[id,jobId]); if(!found.length) throw new ResourceNotFoundError("Cobro no encontrado para este trabajo"); await c.execute("DELETE FROM job_client_payments WHERE id=?",[id]) }) }
export async function updateJobAdvancePercentage(jobId: string, percentage: number) { await transaction(async c => { const job=await assertJobExists(c,jobId,true); await c.execute("UPDATE jobs SET advance_percentage=?, updated_at=NOW() WHERE id=?",[percentage,job.id]) }); return getJobPayments(jobId) }

// ---- Pagos por dias trabajados a trabajadores (Fase 5) ----

export interface WorkerPaymentDay {
  id: string
  attendance_id: string
  work_date: string
  daily_rate_snapshot: number
  amount: number
  created_at: string
}

export interface WorkerPayment {
  id: string
  job_id: string
  worker_id: string
  worker_name: string
  worker_job_title: string
  payment_date: string
  total_amount: number
  note?: string
  created_at: string
  updated_at: string
  days: WorkerPaymentDay[]
}

export interface PendingWorkerPaymentDay {
  attendance_id: string
  worker_id: string
  worker_name: string
  worker_job_title: string
  work_date: string
}

export interface WorkerPaymentInput {
  worker_id: string
  payment_date: string
  attendance_ids: string[]
  note?: string
}

type WorkerPaymentRow = Omit<WorkerPayment, "total_amount" | "note" | "days"> & {
  total_amount: number | string
  note: string | null
}

type WorkerPaymentDayRow = Omit<WorkerPaymentDay, "daily_rate_snapshot" | "amount"> & {
  worker_payment_id: string
  daily_rate_snapshot: number | string
  amount: number | string
}

type PendingWorkerPaymentDayRow = PendingWorkerPaymentDay

type PaymentWorkerRow = RowDataPacket & {
  id: string
  compensation_type: WorkerCompensationType
  daily_rate: number | string | null
}

type PaymentAttendanceRow = RowDataPacket & {
  id: string
  job_id: string
  worker_id: string
  status: AttendanceStatus
}

function normalizeWorkerPaymentDay(row: WorkerPaymentDayRow): WorkerPaymentDay {
  return {
    id: row.id,
    attendance_id: row.attendance_id,
    work_date: row.work_date,
    daily_rate_snapshot: Number(row.daily_rate_snapshot),
    amount: Number(row.amount),
    created_at: row.created_at,
  }
}

function isDuplicateKeyError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ER_DUP_ENTRY"
}

export async function getJobWorkerPayments(jobId: string) {
  const job = await getJobById(jobId)
  const paymentRows = await query<WorkerPaymentRow[]>(`
    SELECT wp.id, wp.job_id, wp.worker_id, w.name AS worker_name, w.job_title AS worker_job_title,
      DATE_FORMAT(wp.payment_date, '%Y-%m-%d') AS payment_date,
      wp.total_amount, wp.note, wp.created_at, wp.updated_at
    FROM worker_payments wp
    INNER JOIN workers w ON w.id = wp.worker_id
    WHERE wp.job_id = ?
    ORDER BY wp.payment_date DESC, wp.created_at DESC
  `, [jobId])

  const paymentIds = paymentRows.map((payment) => payment.id)
  const daysByPayment = new Map<string, WorkerPaymentDay[]>()
  if (paymentIds.length > 0) {
    const placeholders = paymentIds.map(() => "?").join(", ")
    const dayRows = await query<WorkerPaymentDayRow[]>(`
      SELECT wpd.id, wpd.worker_payment_id, wpd.attendance_id,
        DATE_FORMAT(wa.work_date, '%Y-%m-%d') AS work_date,
        wpd.daily_rate_snapshot, wpd.amount, wpd.created_at
      FROM worker_payment_days wpd
      INNER JOIN work_attendance wa ON wa.id = wpd.attendance_id
      WHERE wpd.worker_payment_id IN (${placeholders})
      ORDER BY wa.work_date ASC, wpd.created_at ASC
    `, paymentIds)
    for (const day of dayRows) {
      const days = daysByPayment.get(day.worker_payment_id) || []
      days.push(normalizeWorkerPaymentDay(day))
      daysByPayment.set(day.worker_payment_id, days)
    }
  }

  const pendingDays = await query<PendingWorkerPaymentDayRow[]>(`
    SELECT wa.id AS attendance_id, wa.worker_id, w.name AS worker_name,
      w.job_title AS worker_job_title, DATE_FORMAT(wa.work_date, '%Y-%m-%d') AS work_date
    FROM work_attendance wa
    INNER JOIN workers w ON w.id = wa.worker_id
    LEFT JOIN worker_payment_days wpd ON wpd.attendance_id = wa.id
    WHERE wa.job_id = ? AND wa.status = 'worked' AND wpd.id IS NULL
    ORDER BY wa.work_date ASC, w.name ASC
  `, [jobId])

  const payments: WorkerPayment[] = paymentRows.map((payment) => ({
    ...payment,
    total_amount: Number(payment.total_amount),
    note: payment.note || undefined,
    days: daysByPayment.get(payment.id) || [],
  }))

  return { job, payments, pending_days: pendingDays }
}

export async function saveWorkerPayment(jobId: string, payment: WorkerPaymentInput) {
  const paymentId = generateUUID()

  try {
    await transaction(async (connection) => {
      // Serializa pagos del trabajo y coordina tambien con las correcciones de asistencia.
      await assertJobExists(connection, jobId, true)
      await assertFinancialCloseOpen(connection, jobId)

      const [workers] = await connection.execute<PaymentWorkerRow[]>(
        "SELECT id, compensation_type, daily_rate FROM workers WHERE id = ? FOR UPDATE",
        [payment.worker_id]
      )
      const worker = workers[0]
      if (!worker) throw new ResourceNotFoundError("Trabajador no encontrado")
      if (worker.compensation_type !== "daily_rate") {
        throw new ConflictError("Solo los trabajadores con tarifa diaria pueden recibir este pago")
      }

      const dailyRateMinor = toMinorUnits(Number(worker.daily_rate))
      if (!Number.isFinite(Number(worker.daily_rate)) || dailyRateMinor <= 0) {
        throw new ConflictError("El trabajador debe tener una tarifa diaria valida y mayor que cero")
      }

      const placeholders = payment.attendance_ids.map(() => "?").join(", ")
      const [attendance] = await connection.execute<PaymentAttendanceRow[]>(
        `SELECT id, job_id, worker_id, status
         FROM work_attendance
         WHERE id IN (${placeholders})
         ORDER BY id
         FOR UPDATE`,
        payment.attendance_ids
      )
      if (attendance.length !== payment.attendance_ids.length) {
        throw new ResourceNotFoundError("Una de las asistencias seleccionadas no existe")
      }
      if (attendance.some((record) => record.job_id !== jobId)) {
        throw new ConflictError("Todas las asistencias deben pertenecer al trabajo indicado")
      }
      if (attendance.some((record) => record.worker_id !== payment.worker_id)) {
        throw new ConflictError("Todas las asistencias deben pertenecer al trabajador indicado")
      }
      if (attendance.some((record) => record.status !== "worked")) {
        throw new ConflictError("Solo se pueden pagar asistencias marcadas como trabajado")
      }

      const [alreadyPaid] = await connection.execute<RowDataPacket[]>(
        `SELECT attendance_id FROM worker_payment_days WHERE attendance_id IN (${placeholders}) FOR UPDATE`,
        payment.attendance_ids
      )
      if (alreadyPaid.length > 0) {
        throw new ConflictError("Una de las asistencias seleccionadas ya esta incluida en un pago al trabajador")
      }

      const totalMinor = dailyRateMinor * attendance.length
      if (totalMinor > 99_999_999_999_999) {
        throw new ConflictError("El total del pago es demasiado alto")
      }
      const totalAmount = fromMinorUnits(totalMinor)
      const dailyRate = fromMinorUnits(dailyRateMinor)

      await connection.execute(
        `INSERT INTO worker_payments (id, job_id, worker_id, payment_date, total_amount, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [paymentId, jobId, payment.worker_id, payment.payment_date, totalAmount, payment.note || null]
      )
      for (const record of attendance) {
        await connection.execute(
          `INSERT INTO worker_payment_days
             (id, worker_payment_id, attendance_id, daily_rate_snapshot, amount)
           VALUES (?, ?, ?, ?, ?)`,
          [generateUUID(), paymentId, record.id, dailyRate, dailyRate]
        )
      }
    })
  } catch (error) {
    // La restriccion UNIQUE(attendance_id) es la ultima barrera ante carreras de concurrencia.
    if (isDuplicateKeyError(error)) {
      throw new ConflictError("Una de las asistencias seleccionadas ya esta incluida en un pago al trabajador")
    }
    throw error
  }

  return paymentId
}

export async function deleteWorkerPayment(jobId: string, paymentId: string) {
  await transaction(async (connection) => {
    await assertJobExists(connection, jobId, true)
    await assertFinancialCloseOpen(connection, jobId)
    const [payments] = await connection.execute<RowDataPacket[]>(
      "SELECT id FROM worker_payments WHERE id = ? AND job_id = ? FOR UPDATE",
      [paymentId, jobId]
    )
    if (payments.length === 0) throw new ResourceNotFoundError("Pago al trabajador no encontrado para este trabajo")

    // Se eliminan primero los detalles. El FK CASCADE cubre igualmente esta relacion
    // si el pago se eliminara por otra operacion explicita autorizada.
    await connection.execute("DELETE FROM worker_payment_days WHERE worker_payment_id = ?", [paymentId])
    await connection.execute("DELETE FROM worker_payments WHERE id = ?", [paymentId])
  })
}

// ---- Cierre financiero y reparto de utilidad (Fase 6A) ----

export interface JobProfitShare {
  id: string
  job_id: string
  worker_id: string
  worker_name: string
  worker_job_title: string
  percentage: number
}

export interface JobProfitShareInput {
  participants: Array<{ worker_id: string; percentage: number }>
}

export interface FinancialCloseShare {
  id: string
  worker_id: string
  worker_name_snapshot: string
  worker_job_title_snapshot: string
  percentage_snapshot: number
  amount_snapshot: number
}

export interface JobFinancialClose {
  id: string
  job_id: string
  agreed_value_snapshot: number
  client_collected_snapshot: number
  expenses_snapshot: number
  worker_payments_snapshot: number
  result_snapshot: number
  closed_at: string
  shares: FinancialCloseShare[]
}

type FinancialTotalsMinor = {
  agreed: number
  collected: number
  expenses: number
  workerPayments: number
  result: number
}

type ProfitShareRow = RowDataPacket & {
  id: string
  job_id: string
  worker_id: string
  worker_name: string
  worker_job_title: string
  compensation_type: WorkerCompensationType
  percentage: number | string
  assigned_worker_id: string | null
}

type FinancialCloseRow = RowDataPacket & {
  id: string
  job_id: string
  agreed_value_snapshot: number | string
  client_collected_snapshot: number | string
  expenses_snapshot: number | string
  worker_payments_snapshot: number | string
  result_snapshot: number | string
  closed_at: string
}

type FinancialCloseShareRow = RowDataPacket & {
  id: string
  financial_close_id: string
  worker_id: string
  worker_name_snapshot: string
  worker_job_title_snapshot: string
  percentage_snapshot: number | string
  amount_snapshot: number | string
}

type TotalRow = RowDataPacket & { total: number | string }

function percentageToMinor(percentage: number | string) {
  return Math.round(Number(percentage) * 100)
}

function normalizeProfitShare(row: ProfitShareRow): JobProfitShare {
  return {
    id: row.id,
    job_id: row.job_id,
    worker_id: row.worker_id,
    worker_name: row.worker_name,
    worker_job_title: row.worker_job_title,
    percentage: Number(row.percentage),
  }
}

function normalizeFinancialCloseShare(row: FinancialCloseShareRow): FinancialCloseShare {
  return {
    id: row.id,
    worker_id: row.worker_id,
    worker_name_snapshot: row.worker_name_snapshot,
    worker_job_title_snapshot: row.worker_job_title_snapshot,
    percentage_snapshot: Number(row.percentage_snapshot),
    amount_snapshot: Number(row.amount_snapshot),
  }
}

async function assertFinancialCloseOpen(connection: PoolConnection, jobId: string) {
  const [closes] = await connection.execute<RowDataPacket[]>(
    "SELECT id FROM job_financial_closes WHERE job_id = ? FOR UPDATE",
    [jobId]
  )
  if (closes.length > 0) {
    throw new ConflictError("No se puede modificar la información financiera porque el trabajo ya tiene un cierre financiero")
  }
}

export type JobAdditionalStatus = "pending" | "approved" | "rejected"
export interface JobAdditionalInput { description: string; amount: number; registered_date: string }

// Decimal strings preserve the exact result even when an aggregate exceeds JS safe integers.
export async function getJobContractTotals(jobId: string, connection?: PoolConnection) {
  const sql = `SELECT CAST(t.original AS CHAR) AS original_value, CAST(t.approved AS CHAR) AS approved_additionals,
    CAST(t.original + t.approved AS CHAR) AS recognized_value FROM (
      SELECT j.agreed_value AS original,
        COALESCE((SELECT SUM(a.amount) FROM job_additionals a WHERE a.job_id = j.id AND a.status = 'approved'), 0.00) AS approved
      FROM jobs j WHERE j.id = ?
    ) t`
  const rows = connection ? (await connection.execute<RowDataPacket[]>(sql, [jobId]))[0] : await query<RowDataPacket[]>(sql, [jobId])
  if (!rows.length) throw new ResourceNotFoundError("Trabajo no encontrado")
  return { original_value: rows[0].original_value as string, approved_additionals: rows[0].approved_additionals as string, recognized_value: rows[0].recognized_value as string }
}

async function lockPendingAdditional(connection: PoolConnection, jobId: string, additionalId: string) {
  const [rows] = await connection.execute<RowDataPacket[]>("SELECT id, status FROM job_additionals WHERE id = ? AND job_id = ? FOR UPDATE", [additionalId, jobId])
  if (!rows.length) throw new ResourceNotFoundError("Adicional no encontrado para este trabajo")
  if (rows[0].status !== "pending") throw new ConflictError("El adicional ya fue decidido y no puede modificarse")
}

async function lockAdditionalJob(connection: PoolConnection, jobId: string) {
  await assertJobExists(connection, jobId, true)
  await assertFinancialCloseOpen(connection, jobId)
}

export async function getJobAdditionals(jobId: string) {
  return transaction(async connection => {
    await assertJobExists(connection, jobId, true)
    const [additionals] = await connection.execute<RowDataPacket[]>(`SELECT id, job_id, description, CAST(amount AS CHAR) AS amount, status,
      DATE_FORMAT(registered_date, '%Y-%m-%d') AS registered_date, decided_at, decision_note, created_at, updated_at
      FROM job_additionals WHERE job_id = ? ORDER BY registered_date DESC, created_at DESC, id DESC`, [jobId])
    return { additionals, contract_totals: await getJobContractTotals(jobId, connection) }
  })
}

export async function saveJobAdditional(jobId: string, input: JobAdditionalInput) {
  const id = generateUUID()
  await transaction(async connection => {
    await lockAdditionalJob(connection, jobId)
    await connection.execute("INSERT INTO job_additionals (id, job_id, description, amount, registered_date) VALUES (?, ?, ?, ?, ?)", [id, jobId, input.description, input.amount, input.registered_date])
  })
  return id
}

export async function updateJobAdditional(jobId: string, id: string, input: JobAdditionalInput) {
  await transaction(async connection => {
    await lockAdditionalJob(connection, jobId)
    await lockPendingAdditional(connection, jobId, id)
    await connection.execute("UPDATE job_additionals SET description = ?, amount = ?, registered_date = ?, updated_at = NOW() WHERE id = ? AND job_id = ?", [input.description, input.amount, input.registered_date, id, jobId])
  })
}

export async function deleteJobAdditional(jobId: string, id: string) {
  await transaction(async connection => {
    await lockAdditionalJob(connection, jobId)
    await lockPendingAdditional(connection, jobId, id)
    await connection.execute("DELETE FROM job_additionals WHERE id = ? AND job_id = ?", [id, jobId])
  })
}

export async function decideJobAdditional(jobId: string, id: string, decision: "approved" | "rejected", note?: string) {
  await transaction(async connection => {
    await lockAdditionalJob(connection, jobId)
    await lockPendingAdditional(connection, jobId, id)
    await connection.execute("UPDATE job_additionals SET status = ?, decided_at = NOW(), decision_note = ?, updated_at = NOW() WHERE id = ? AND job_id = ?", [decision, note || null, id, jobId])
  })
}

async function getFinancialTotalsInTransaction(connection: PoolConnection, jobId: string, agreedValue: number | string): Promise<FinancialTotalsMinor> {
  const [[client], [expenses], [workerPayments]] = await Promise.all([
    connection.execute<TotalRow[]>("SELECT COALESCE(SUM(amount), 0) AS total FROM job_client_payments WHERE job_id = ?", [jobId]),
    connection.execute<TotalRow[]>("SELECT COALESCE(SUM(amount), 0) AS total FROM job_expenses WHERE job_id = ?", [jobId]),
    connection.execute<TotalRow[]>("SELECT COALESCE(SUM(total_amount), 0) AS total FROM worker_payments WHERE job_id = ?", [jobId]),
  ])
  const agreed = toMinorUnits(Number(agreedValue))
  const collected = toMinorUnits(Number(client[0]?.total || 0))
  const totalExpenses = toMinorUnits(Number(expenses[0]?.total || 0))
  const totalWorkerPayments = toMinorUnits(Number(workerPayments[0]?.total || 0))
  return { agreed, collected, expenses: totalExpenses, workerPayments: totalWorkerPayments, result: agreed - totalExpenses - totalWorkerPayments }
}

async function getFinancialTotals(jobId: string, agreedValue: number): Promise<FinancialTotalsMinor> {
  const [client, expenses, workerPayments] = await Promise.all([
    query<TotalRow[]>("SELECT COALESCE(SUM(amount), 0) AS total FROM job_client_payments WHERE job_id = ?", [jobId]),
    query<TotalRow[]>("SELECT COALESCE(SUM(amount), 0) AS total FROM job_expenses WHERE job_id = ?", [jobId]),
    query<TotalRow[]>("SELECT COALESCE(SUM(total_amount), 0) AS total FROM worker_payments WHERE job_id = ?", [jobId]),
  ])
  const agreed = toMinorUnits(agreedValue)
  const collected = toMinorUnits(Number(client[0]?.total || 0))
  const totalExpenses = toMinorUnits(Number(expenses[0]?.total || 0))
  const totalWorkerPayments = toMinorUnits(Number(workerPayments[0]?.total || 0))
  return { agreed, collected, expenses: totalExpenses, workerPayments: totalWorkerPayments, result: agreed - totalExpenses - totalWorkerPayments }
}

async function countPendingDailyRateAttendance(connection: PoolConnection, jobId: string) {
  const [rows] = await connection.execute<TotalRow[]>(`
    SELECT COUNT(*) AS total
    FROM work_attendance wa
    INNER JOIN workers w ON w.id = wa.worker_id
    LEFT JOIN worker_payment_days wpd ON wpd.attendance_id = wa.id
    WHERE wa.job_id = ?
      AND wa.status = 'worked'
      AND w.compensation_type = 'daily_rate'
      AND wpd.id IS NULL
  `, [jobId])
  return Number(rows[0]?.total || 0)
}

async function getPendingDailyRateAttendance(jobId: string) {
  const rows = await query<TotalRow[]>(`
    SELECT COUNT(*) AS total
    FROM work_attendance wa
    INNER JOIN workers w ON w.id = wa.worker_id
    LEFT JOIN worker_payment_days wpd ON wpd.attendance_id = wa.id
    WHERE wa.job_id = ?
      AND wa.status = 'worked'
      AND w.compensation_type = 'daily_rate'
      AND wpd.id IS NULL
  `, [jobId])
  return Number(rows[0]?.total || 0)
}

async function getJobProfitSharesRows(jobId: string) {
  return query<ProfitShareRow[]>(`
    SELECT jps.id, jps.job_id, jps.worker_id, w.name AS worker_name, w.job_title AS worker_job_title,
      w.compensation_type, jps.percentage, jw.worker_id AS assigned_worker_id
    FROM job_profit_shares jps
    INNER JOIN workers w ON w.id = jps.worker_id
    LEFT JOIN job_workers jw ON jw.job_id = jps.job_id AND jw.worker_id = jps.worker_id
    WHERE jps.job_id = ?
    ORDER BY w.name ASC, jps.id ASC
  `, [jobId])
}

async function getJobProfitSharesRowsForUpdate(connection: PoolConnection, jobId: string) {
  const [rows] = await connection.execute<ProfitShareRow[]>(`
    SELECT jps.id, jps.job_id, jps.worker_id, w.name AS worker_name, w.job_title AS worker_job_title,
      w.compensation_type, jps.percentage, jw.worker_id AS assigned_worker_id
    FROM job_profit_shares jps
    INNER JOIN workers w ON w.id = jps.worker_id
    LEFT JOIN job_workers jw ON jw.job_id = jps.job_id AND jw.worker_id = jps.worker_id
    WHERE jps.job_id = ?
    ORDER BY jps.worker_id ASC
    FOR UPDATE
  `, [jobId])
  return rows
}

function sharesAreValid(shares: ProfitShareRow[]) {
  return shares.length > 0
    && shares.every((share) => share.compensation_type === "profit_share" && Boolean(share.assigned_worker_id) && percentageToMinor(share.percentage) > 0)
    && shares.reduce((total, share) => total + percentageToMinor(share.percentage), 0) === 10_000
}

function assertValidProfitShares(shares: ProfitShareRow[]) {
  if (shares.length === 0) throw new ConflictError("Configura al menos un participante de reparto antes del cierre")
  if (shares.some((share) => share.compensation_type !== "profit_share")) {
    throw new ConflictError("Solo los trabajadores con reparto de utilidad pueden participar")
  }
  if (shares.some((share) => !share.assigned_worker_id)) {
    throw new ConflictError("Todos los participantes deben estar asignados al trabajo")
  }
  if (shares.some((share) => percentageToMinor(share.percentage) <= 0)) {
    throw new ConflictError("Cada porcentaje de reparto debe ser mayor que cero")
  }
  if (shares.reduce((total, share) => total + percentageToMinor(share.percentage), 0) !== 10_000) {
    throw new ConflictError("Los porcentajes de reparto deben sumar exactamente 100.00%")
  }
}

function allocateProfit(resultMinor: number, shares: ProfitShareRow[]) {
  const distributable = Math.max(0, resultMinor)
  if (distributable === 0) return shares.map((share) => ({ share, amountMinor: 0 }))

  const denominator = BigInt(10_000)
  const distributableBigInt = BigInt(distributable)
  const allocations = shares.map((share) => {
    const numerator = distributableBigInt * BigInt(percentageToMinor(share.percentage))
    return { share, amountMinor: Number(numerator / denominator), remainder: numerator % denominator }
  })
  let remaining = distributable - allocations.reduce((total, allocation) => total + allocation.amountMinor, 0)
  const recipients = [...allocations].sort((left, right) => {
    if (left.remainder === right.remainder) return left.share.worker_id.localeCompare(right.share.worker_id)
    return left.remainder > right.remainder ? -1 : 1
  })
  for (let index = 0; index < remaining; index += 1) recipients[index].amountMinor += 1
  return allocations.map(({ share, amountMinor }) => ({ share, amountMinor }))
}

async function getFinancialCloseSnapshot(jobId: string) {
  const closeRows = await query<FinancialCloseRow[]>(`
    SELECT id, job_id, agreed_value_snapshot, client_collected_snapshot, expenses_snapshot,
      worker_payments_snapshot, result_snapshot, DATE_FORMAT(closed_at, '%Y-%m-%d %H:%i:%s') AS closed_at
    FROM job_financial_closes
    WHERE job_id = ?
  `, [jobId])
  if (closeRows.length === 0) return null
  const close = closeRows[0]
  const shares = await query<FinancialCloseShareRow[]>(`
    SELECT id, financial_close_id, worker_id, worker_name_snapshot, worker_job_title_snapshot,
      percentage_snapshot, amount_snapshot
    FROM job_financial_close_shares
    WHERE financial_close_id = ?
    ORDER BY worker_name_snapshot ASC, id ASC
  `, [close.id])
  return {
    id: close.id,
    job_id: close.job_id,
    agreed_value_snapshot: Number(close.agreed_value_snapshot),
    client_collected_snapshot: Number(close.client_collected_snapshot),
    expenses_snapshot: Number(close.expenses_snapshot),
    worker_payments_snapshot: Number(close.worker_payments_snapshot),
    result_snapshot: Number(close.result_snapshot),
    closed_at: close.closed_at,
    shares: shares.map(normalizeFinancialCloseShare),
  } as JobFinancialClose
}

export async function getJobFinancialClose(jobId: string) {
  const job = await getJobById(jobId)
  const [totals, pendingDailyRateDays, shareRows, financialClose] = await Promise.all([
    getFinancialTotals(jobId, job.agreed_value),
    getPendingDailyRateAttendance(jobId),
    getJobProfitSharesRows(jobId),
    getFinancialCloseSnapshot(jobId),
  ])
  const validShares = sharesAreValid(shareRows)
  const projectedShares = validShares
    ? allocateProfit(totals.result, shareRows).map(({ share, amountMinor }) => ({
      worker_id: share.worker_id,
      worker_name: share.worker_name,
      worker_job_title: share.worker_job_title,
      percentage: Number(share.percentage),
      amount: fromMinorUnits(amountMinor),
    }))
    : []
  const clientBalance = totals.agreed - totals.collected
  const requirements = {
    work_completed: job.status === "completed",
    client_paid_in_full: totals.collected === totals.agreed && clientBalance === 0,
    no_pending_daily_rate_days: pendingDailyRateDays === 0,
    valid_profit_shares: validShares,
    not_closed: financialClose === null,
  }
  return {
    job,
    summary: {
      agreed_value: fromMinorUnits(totals.agreed),
      client_collected: fromMinorUnits(totals.collected),
      client_balance: fromMinorUnits(clientBalance),
      expenses: fromMinorUnits(totals.expenses),
      worker_payments: fromMinorUnits(totals.workerPayments),
      projected_result: fromMinorUnits(totals.result),
      distributable_profit: fromMinorUnits(Math.max(0, totals.result)),
      has_positive_profit: totals.result > 0,
    },
    profit_shares: shareRows.map(normalizeProfitShare),
    profit_share_total_percentage: shareRows.reduce((total, share) => total + percentageToMinor(share.percentage), 0) / 100,
    projected_shares: projectedShares,
    pending_daily_rate_days: pendingDailyRateDays,
    requirements,
    can_close: Object.values(requirements).every(Boolean),
    financial_close: financialClose,
  }
}

export async function replaceJobProfitShares(jobId: string, input: JobProfitShareInput) {
  await transaction(async (connection) => {
    await assertJobExists(connection, jobId, true)
    await assertFinancialCloseOpen(connection, jobId)
    const percentageTotal = input.participants.reduce((total, participant) => total + percentageToMinor(participant.percentage), 0)
    if (percentageTotal !== 10_000) throw new ConflictError("Los porcentajes de reparto deben sumar exactamente 100.00%")

    const workerIds = input.participants.map((participant) => participant.worker_id)
    const placeholders = workerIds.map(() => "?").join(", ")
    const [workers] = await connection.execute<RowDataPacket[]>(`
      SELECT w.id, w.compensation_type, jw.worker_id AS assigned_worker_id
      FROM workers w
      LEFT JOIN job_workers jw ON jw.job_id = ? AND jw.worker_id = w.id
      WHERE w.id IN (${placeholders})
      FOR UPDATE
    `, [jobId, ...workerIds])
    if (workers.length !== workerIds.length) throw new ResourceNotFoundError("Uno de los trabajadores seleccionados no existe")
    if (workers.some((worker) => worker.compensation_type !== "profit_share")) {
      throw new ConflictError("Solo los trabajadores con reparto de utilidad pueden participar")
    }
    if (workers.some((worker) => !worker.assigned_worker_id)) {
      throw new ConflictError("Todos los participantes deben estar asignados al trabajo")
    }

    await connection.execute("DELETE FROM job_profit_shares WHERE job_id = ?", [jobId])
    for (const participant of input.participants) {
      await connection.execute(
        "INSERT INTO job_profit_shares (id, job_id, worker_id, percentage) VALUES (?, ?, ?, ?)",
        [generateUUID(), jobId, participant.worker_id, participant.percentage]
      )
    }
  })
  return getJobFinancialClose(jobId)
}

export async function closeJobFinancially(jobId: string) {
  const closeId = generateUUID()
  try {
    await transaction(async (connection) => {
      const job = await assertJobExists(connection, jobId, true)
      if (job.status !== "completed") throw new ConflictError("El trabajo debe estar Finalizado para realizar el cierre financiero")
      await assertFinancialCloseOpen(connection, jobId)
      const [approvedAdditionals] = await connection.execute<RowDataPacket[]>("SELECT id FROM job_additionals WHERE job_id = ? AND status = 'approved' LIMIT 1", [jobId])
      if (approvedAdditionals.length) throw new ConflictError("No se puede realizar el cierre financiero porque el trabajo tiene adicionales aprobados pendientes de integracion financiera")
      const [jobRows] = await connection.execute<RowDataPacket[]>("SELECT agreed_value FROM jobs WHERE id = ?", [jobId])
      const totals = await getFinancialTotalsInTransaction(connection, jobId, jobRows[0].agreed_value)
      if (totals.collected !== totals.agreed) {
        throw new ConflictError("El cliente debe haber pagado el 100% del valor acordado antes del cierre")
      }
      if (await countPendingDailyRateAttendance(connection, jobId) > 0) {
        throw new ConflictError("No se puede cerrar mientras existan días trabajados pendientes de pago")
      }
      const shares = await getJobProfitSharesRowsForUpdate(connection, jobId)
      assertValidProfitShares(shares)
      const allocations = allocateProfit(totals.result, shares)

      await connection.execute(`
        INSERT INTO job_financial_closes (
          id, job_id, agreed_value_snapshot, client_collected_snapshot, expenses_snapshot,
          worker_payments_snapshot, result_snapshot
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [
        closeId,
        jobId,
        fromMinorUnits(totals.agreed),
        fromMinorUnits(totals.collected),
        fromMinorUnits(totals.expenses),
        fromMinorUnits(totals.workerPayments),
        fromMinorUnits(totals.result),
      ])
      for (const { share, amountMinor } of allocations) {
        await connection.execute(`
          INSERT INTO job_financial_close_shares (
            id, financial_close_id, worker_id, worker_name_snapshot, worker_job_title_snapshot,
            percentage_snapshot, amount_snapshot
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
          generateUUID(), closeId, share.worker_id, share.worker_name, share.worker_job_title,
          share.percentage, fromMinorUnits(amountMinor),
        ])
      }
    })
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new ConflictError("El trabajo ya tiene un cierre financiero")
    throw error
  }
  return getJobFinancialClose(jobId)
}
