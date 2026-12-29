import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, QrCode, Search, Trash2, Upload, X } from 'lucide-react';
import { api, DEFAULT_BARCODE_PREFIX, expandDeptBarcode } from '../api';
import { QrCardModal } from '../components/QrCardModal';
import type { CsvImportResult, Student } from '../types';

const SAMPLE_CSV = `roll_no,name,department,semester,barcode_value
621524205001,Priya Menon,IT,4,224UIT001
621524205002,Arjun Reddy,IT,4,224UIT002`;

const EMPTY_FORM = {
  rollNo: '',
  name: '',
  department: 'IT',
  semester: 4,
  barcodeValue: DEFAULT_BARCODE_PREFIX,
  active: true,
};

export function StudentsPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [modalStudent, setModalStudent] = useState<Student | null>(null);

  // Add/Edit form
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  // CSV Import
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await api.listStudents({ q: search.trim() || undefined });
      setStudents(list);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedBarcode = form.barcodeValue.trim();
    const resolvedBarcode =
      !trimmedBarcode || trimmedBarcode.toUpperCase() === DEFAULT_BARCODE_PREFIX
        ? undefined
        : expandDeptBarcode(trimmedBarcode);
    try {
      if (editingId) {
        await api.updateStudent(editingId, {
          rollNo: form.rollNo,
          name: form.name,
          department: form.department,
          semester: form.semester,
          barcodeValue: resolvedBarcode || form.rollNo,
          active: form.active,
        });
      } else {
        await api.createStudent({
          rollNo: form.rollNo,
          name: form.name,
          department: form.department,
          semester: form.semester,
          barcodeValue: resolvedBarcode,
          active: form.active,
        });
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (s: Student) => {
    if (!window.confirm(`Delete ${s.name} (${s.rollNo}) and all their attendance records?`)) return;
    try {
      await api.deleteStudent(s.id);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleActive = async (s: Student) => {
    try {
      await api.updateStudent(s.id, { active: !s.active });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvText(await file.text());
  };

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setImportResult(null);
    try {
      const res = await api.importStudentsCsv(csvText);
      setImportResult(res);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Students &amp; Credentials</h2>
          <p className="text-xs text-slate-400">
            Manage ID barcodes, signed QR tokens, and bulk CSV imports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowImport((v) => !v);
              setImportResult(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700"
          >
            <Upload className="h-4 w-4" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setForm(EMPTY_FORM);
              setShowForm(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            Add Student
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showImport && (
        <form onSubmit={handleImport} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Bulk CSV Import</h3>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setCsvText(SAMPLE_CSV)}
                className="text-indigo-400 hover:underline"
              >
                Load sample CSV
              </button>
              <label className="cursor-pointer text-slate-300 hover:text-white">
                <span>Upload .csv file</span>
                <input type="file" accept=".csv,text/csv" onChange={handleFilePick} className="hidden" />
              </label>
            </div>
          </div>
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={5}
            placeholder="roll_no,name,department,semester,barcode_value"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs"
            required
          />
          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Run Import
            </button>
            {importResult && (
              <span className="text-xs text-slate-300">
                Imported <strong className="text-emerald-300">{importResult.imported}</strong>, skipped{' '}
                <strong className="text-amber-300">{importResult.skipped}</strong>.
              </span>
            )}
          </div>
          {importResult && importResult.errors.length > 0 && (
            <ul className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
              {importResult.errors.map((er, i) => (
                <li key={i}>
                  Row {er.row}: {er.reason}
                </li>
              ))}
            </ul>
          )}
        </form>
      )}

      {showForm && (
        <form onSubmit={handleSave} className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:grid-cols-6">
          <input
            value={form.rollNo}
            onChange={(e) => setForm((f) => ({ ...f, rollNo: e.target.value }))}
            placeholder="Roll No *"
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Full Name *"
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm sm:col-span-2"
          />
          <input
            value={form.department}
            onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
            placeholder="Department *"
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            type="number"
            min={1}
            max={12}
            value={form.semester}
            onChange={(e) => setForm((f) => ({ ...f, semester: Number(e.target.value) }))}
            placeholder="Sem"
            required
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={form.barcodeValue}
            onChange={(e) => setForm((f) => ({ ...f, barcodeValue: e.target.value }))}
            placeholder={`Barcode (e.g. ${DEFAULT_BARCODE_PREFIX}055 or last 3 digits)`}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm sm:col-span-3"
          />
          <label className="flex items-center gap-2 text-sm text-slate-300 sm:col-span-1">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
              className="accent-indigo-500"
            />
            Active
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              {editingId ? 'Update' : 'Create'}
            </button>
          </div>
        </form>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search roll no, name, or barcode…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2.5 pr-3">Roll No</th>
                <th className="py-2.5 pr-3">Name</th>
                <th className="py-2.5 pr-3">Dept / Sem</th>
                <th className="py-2.5 pr-3">1D Barcode</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {students.map((s) => (
                <tr key={s.id} className="hover:bg-slate-800/40">
                  <td className="py-2.5 pr-3 font-mono text-xs">{s.rollNo}</td>
                  <td className="py-2.5 pr-3 font-medium text-slate-100">{s.name}</td>
                  <td className="py-2.5 pr-3 text-slate-400">
                    {s.department} · S{s.semester}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs text-slate-300">{s.barcodeValue}</td>
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(s)}
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                        s.active
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-600 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {s.active ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setModalStudent(s)}
                      className="mr-1.5 inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-200 hover:bg-indigo-500/20"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      ID / QR
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(s.id);
                        setForm({
                          rollNo: s.rollNo,
                          name: s.name,
                          department: s.department,
                          semester: s.semester,
                          barcodeValue: s.barcodeValue,
                          active: s.active,
                        });
                        setShowForm(true);
                      }}
                      aria-label={`Edit ${s.name}`}
                      className="mr-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(s)}
                      aria-label={`Delete ${s.name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {students.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No students found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {modalStudent && (
        <QrCardModal
          student={modalStudent}
          onClose={() => setModalStudent(null)}
          onUpdated={(updated) => {
            setModalStudent(updated);
            setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          }}
        />
      )}
    </div>
  );
}
