import PDFDocument from 'pdfkit';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { AuthUser } from '../auth/types.js';
import { getDb } from '../db/pool.js';
import {
  encounters,
  exports as exportsTable,
  noteVersionIcd10Codes,
  noteVersions,
  patients,
  users,
} from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';

interface ExportVisit {
  date: string;
  providerName: string;
  versionNumber: number;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  codes: { code: string; description: string }[];
}

interface ExportData {
  patient: { firstName: string; lastName: string; dob: string };
  visits: ExportVisit[];
}

/** Gather all finalized encounters for a patient the requester may see. */
async function gatherExportData(patientId: string, user: AuthUser): Promise<ExportData> {
  const db = getDb();
  const [patient] = await db.select().from(patients).where(eq(patients.id, patientId));
  if (!patient) throw notFound('Patient not found');

  const ownerFilter =
    user.role === 'admin' ? sql`true` : eq(encounters.providerId, user.id);

  const rows = await db
    .select({
      versionId: noteVersions.id,
      versionNumber: noteVersions.versionNumber,
      subjective: noteVersions.subjective,
      objective: noteVersions.objective,
      assessment: noteVersions.assessment,
      plan: noteVersions.plan,
      createdAt: noteVersions.createdAt,
      providerName: users.fullName,
    })
    .from(encounters)
    .innerJoin(noteVersions, eq(noteVersions.id, encounters.currentVersionId))
    .innerJoin(users, eq(users.id, encounters.providerId))
    .where(and(eq(encounters.patientId, patientId), ownerFilter))
    .orderBy(asc(noteVersions.createdAt));

  if (rows.length === 0) {
    throw forbidden('No accessible finalized encounters for this patient');
  }

  const visits: ExportVisit[] = [];
  for (const r of rows) {
    const codes = await db
      .select({
        code: noteVersionIcd10Codes.icd10Code,
        description: noteVersionIcd10Codes.descriptionSnapshot,
      })
      .from(noteVersionIcd10Codes)
      .where(eq(noteVersionIcd10Codes.noteVersionId, r.versionId))
      .orderBy(asc(noteVersionIcd10Codes.position));
    visits.push({
      date: r.createdAt.toISOString().slice(0, 10),
      providerName: r.providerName,
      versionNumber: r.versionNumber,
      subjective: r.subjective,
      objective: r.objective,
      assessment: r.assessment,
      plan: r.plan,
      codes: codes.map((c) => ({ code: c.code, description: c.description ?? '' })),
    });
  }

  return {
    patient: { firstName: patient.firstName, lastName: patient.lastName, dob: patient.dob },
    visits,
  };
}

function renderPdf(data: ExportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 54, size: 'LETTER' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const ink = '#0f172a';
    const muted = '#64748b';
    const accent = '#0d9488';

    // Header
    doc.fillColor(accent).fontSize(20).text('Kyron Medical', { continued: false });
    doc.fillColor(muted).fontSize(10).text('Patient Encounter Summary');
    doc.moveDown(0.5);
    doc
      .fillColor(ink)
      .fontSize(14)
      .text(`${data.patient.lastName}, ${data.patient.firstName}`);
    doc.fillColor(muted).fontSize(10).text(`DOB: ${data.patient.dob}   •   Visits: ${data.visits.length}`);
    doc
      .moveTo(54, doc.y + 6)
      .lineTo(558, doc.y + 6)
      .strokeColor('#e2e8f0')
      .stroke();
    doc.moveDown(1);

    const section = (label: string, body: string) => {
      doc.fillColor(accent).fontSize(10).text(label.toUpperCase());
      doc.fillColor(ink).fontSize(10).text(body || '—', { paragraphGap: 4 });
      doc.moveDown(0.4);
    };

    data.visits.forEach((v, i) => {
      if (i > 0) doc.addPage();
      doc.fillColor(ink).fontSize(13).text(`Visit ${i + 1} — ${v.date}`);
      doc.fillColor(muted).fontSize(9).text(`Provider: ${v.providerName} • Note v${v.versionNumber}`);
      doc.moveDown(0.5);
      section('Subjective', v.subjective);
      section('Objective', v.objective);
      section('Assessment', v.assessment);
      if (v.codes.length) {
        doc.fillColor(accent).fontSize(10).text('ICD-10 CODES');
        v.codes.forEach((c) =>
          doc.fillColor(ink).fontSize(10).text(`${c.code} — ${c.description}`),
        );
        doc.moveDown(0.4);
      }
      section('Plan', v.plan);
    });

    doc
      .fillColor(muted)
      .fontSize(8)
      .text(
        `Generated ${new Date().toISOString().slice(0, 10)} — AI-assisted documentation. For clinical record use.`,
        54,
        doc.page.height - 60,
        { align: 'center', width: 504 },
      );

    doc.end();
  });
}

export async function exportPatientPdf(
  patientId: string,
  user: AuthUser,
): Promise<{ buffer: Buffer; filename: string }> {
  const data = await gatherExportData(patientId, user);
  const buffer = await renderPdf(data);
  await getDb()
    .insert(exportsTable)
    .values({ patientId, requestedBy: user.id, status: 'completed' });
  const filename = `${data.patient.lastName}_${data.patient.firstName}_encounters.pdf`.replace(
    /[^A-Za-z0-9_.-]/g,
    '',
  );
  return { buffer, filename };
}
