import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  Plus,
  Send,
  Settings2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { apiFetch, formatBillingPeriodID, formatDateID, formatRp } from '../lib/api.ts';

interface VendorReminder {
  id: number;
  name: string;
  category: string;
  vendor_name: string;
  estimated_amount: number;
  due_day: number;
  remind_days_before: number;
  reminder_hour_wib: number;
  notes: string;
  is_active: number;
  last_paid_period: string;
  last_paid_at: string;
  last_reminded_date: string;
  current_period: string;
  is_paid_this_month: boolean;
  effective_due_date: string;
  days_until_due: number;
  due_status: 'LUNAS' | 'TERLAMBAT' | 'HARI_INI' | 'SEGERA' | 'AMAN' | 'NONAKTIF';
}

interface TelegramReminderMeta {
  enabled: boolean;
  hasToken: boolean;
  allowedChatIds: string[];
  reminderTopicId: string;
  expenseTopicId: string;
  incomeTopicId: string;
}

interface VendorRemindersPanelProps {
  onDueCountChange?: (count: number) => void;
  canManage: boolean;
}

const CATEGORIES = [
  'Bandwidth',
  'Listrik / PLN',
  'Kost / Sewa',
  'Internet / VPS',
  'Gaji',
  'Perizinan / Pajak',
  'Lainnya',
];

const QUICK_TEMPLATES: Array<{
  label: string;
  name: string;
  category: string;
  due_day: string;
  remind_days_before: string;
  notes: string;
}> = [
  {
    label: 'Listrik PLN',
    name: 'Listrik PLN Kantor',
    category: 'Listrik / PLN',
    due_day: '20',
    remind_days_before: '3',
    notes: 'Bayar sebelum tgl 20 untuk hindari denda PLN.',
  },
  {
    label: 'Kost / Sewa',
    name: 'Sewa Kost / Kantor',
    category: 'Kost / Sewa',
    due_day: '1',
    remind_days_before: '3',
    notes: 'Transfer ke pemilik tempat.',
  },
  {
    label: 'Bandwidth ISP',
    name: 'Tagihan Bandwidth ISP',
    category: 'Bandwidth',
    due_day: '10',
    remind_days_before: '4',
    notes: 'Cek invoice upstream bulanan.',
  },
  {
    label: 'VPS / Domain',
    name: 'Server VPS / Cloud',
    category: 'Internet / VPS',
    due_day: '15',
    remind_days_before: '3',
    notes: 'Perpanjangan server & domain.',
  },
  {
    label: 'Gaji',
    name: 'Gaji Karyawan / Teknisi',
    category: 'Gaji',
    due_day: '28',
    remind_days_before: '2',
    notes: 'Rekap absen & lembur sebelum transfer.',
  },
];

export default function VendorRemindersPanel({ onDueCountChange, canManage }: VendorRemindersPanelProps) {
  const [reminders, setReminders] = useState<VendorReminder[]>([]);
  const [currentPeriod, setCurrentPeriod] = useState('');
  const [tgMeta, setTgMeta] = useState<TelegramReminderMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sendingNow, setSendingNow] = useState(false);

  const [showTopicSettings, setShowTopicSettings] = useState(false);
  const [topicInput, setTopicInput] = useState('');
  const [savingTopic, setSavingTopic] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<VendorReminder | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: 'Bandwidth',
    vendor_name: '',
    estimated_amount: '',
    due_day: '10',
    remind_days_before: '3',
    reminder_hour_wib: '8',
    notes: '',
    is_active: true,
  });

  const loadData = async () => {
    try {
      const res = await apiFetch('/api/vendor-reminders');
      const list = Array.isArray(res?.reminders) ? (res.reminders as VendorReminder[]) : [];
      setReminders(list);
      setCurrentPeriod(String(res?.currentPeriod || ''));
      setTgMeta(res?.telegram || null);
      setTopicInput(String(res?.telegram?.reminderTopicId || ''));
      const dueCount = list.filter(
        (r) => r.due_status === 'TERLAMBAT' || r.due_status === 'HARI_INI' || r.due_status === 'SEGERA',
      ).length;
      onDueCountChange?.(dueCount);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Gagal memuat jadwal pengingat vendor.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const stats = useMemo(() => {
    const active = reminders.filter((r) => r.is_active === 1);
    const overdue = active.filter((r) => r.due_status === 'TERLAMBAT').length;
    const dueSoon = active.filter((r) => r.due_status === 'HARI_INI' || r.due_status === 'SEGERA').length;
    const paid = active.filter((r) => r.due_status === 'LUNAS').length;
    const unpaidEst = active
      .filter((r) => !r.is_paid_this_month)
      .reduce((s, r) => s + Number(r.estimated_amount || 0), 0);
    return { total: active.length, overdue, dueSoon, paid, unpaidEst };
  }, [reminders]);

  const effectiveTopicLabel = useMemo(() => {
    if (!tgMeta) return '-';
    if (tgMeta.reminderTopicId) return `Topic Pengingat (${tgMeta.reminderTopicId})`;
    if (tgMeta.expenseTopicId) return `Topic bot_pengeluaran (${tgMeta.expenseTopicId})`;
    if (tgMeta.incomeTopicId) return `Topic bot_pemasukan (${tgMeta.incomeTopicId})`;
    return 'Chat Utama / Grup';
  }, [tgMeta]);

  const openCreateModal = (tpl?: (typeof QUICK_TEMPLATES)[number]) => {
    setEditing(null);
    setForm({
      name: tpl?.name || '',
      category: tpl?.category || 'Bandwidth',
      vendor_name: '',
      estimated_amount: '',
      due_day: tpl?.due_day || '10',
      remind_days_before: tpl?.remind_days_before || '3',
      reminder_hour_wib: '8',
      notes: tpl?.notes || '',
      is_active: true,
    });
    setShowModal(true);
  };

  const openEditModal = (r: VendorReminder) => {
    setEditing(r);
    setForm({
      name: r.name,
      category: r.category,
      vendor_name: r.vendor_name || '',
      estimated_amount: r.estimated_amount > 0 ? String(Math.round(r.estimated_amount)) : '',
      due_day: String(r.due_day),
      remind_days_before: String(r.remind_days_before),
      reminder_hour_wib: String(r.reminder_hour_wib),
      notes: r.notes || '',
      is_active: r.is_active === 1,
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        vendor_name: form.vendor_name.trim(),
        estimated_amount: Number(form.estimated_amount || 0),
        due_day: Number(form.due_day),
        remind_days_before: Number(form.remind_days_before),
        reminder_hour_wib: Number(form.reminder_hour_wib),
        notes: form.notes.trim(),
        is_active: form.is_active,
      };
      if (editing) {
        await apiFetch(`/api/vendor-reminders/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'ok', text: `Jadwal "${payload.name}" berhasil diperbarui.` });
      } else {
        await apiFetch('/api/vendor-reminders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'ok', text: `Jadwal pengingat "${payload.name}" berhasil ditambahkan.` });
      }
      setShowModal(false);
      await loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Gagal menyimpan jadwal.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePaid = async (r: VendorReminder) => {
    setFeedback(null);
    try {
      const nextPaid = !r.is_paid_this_month;
      await apiFetch(`/api/vendor-reminders/${r.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({ paid: nextPaid }),
      });
      setFeedback({
        type: 'ok',
        text: nextPaid
          ? `"${r.name}" ditandai LUNAS untuk ${currentPeriod}. Pengingat bulan ini dihentikan.`
          : `Tanda lunas "${r.name}" dibatalkan. Pengingat akan aktif kembali sesuai jadwal.`,
      });
      await loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Gagal memperbarui status bayar.' });
    }
  };

  const handleDelete = async (r: VendorReminder) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/vendor-reminders/${r.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Jadwal "${r.name}" dihapus.` });
      await loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Gagal menghapus jadwal.' });
    }
  };

  const handleSendNow = async (includeAllUnpaid: boolean) => {
    if (sendingNow) return;
    setSendingNow(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/vendor-reminders/send-now', {
        method: 'POST',
        body: JSON.stringify({ includeAllUnpaid }),
      });
      if (res?.sent) {
        setFeedback({
          type: 'ok',
          text: `Berhasil mengirim pengingat ${res.count} tagihan vendor ke Telegram (${effectiveTopicLabel}).`,
        });
      } else {
        setFeedback({
          type: 'err',
          text: res?.reason || 'Tidak ada pengingat yang dikirim.',
        });
      }
      await loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Gagal mengirim ke Telegram.' });
    } finally {
      setSendingNow(false);
    }
  };

  const handleSaveTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingTopic) return;
    setSavingTopic(true);
    setFeedback(null);
    try {
      await apiFetch('/api/vendor-reminders/settings', {
        method: 'PATCH',
        body: JSON.stringify({ reminder_topic_id: topicInput.trim() }),
      });
      setFeedback({ type: 'ok', text: 'Target Topic Telegram pengingat vendor disimpan.' });
      setShowTopicSettings(false);
      await loadData();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Gagal menyimpan pengaturan topic.' });
    } finally {
      setSavingTopic(false);
    }
  };

  const renderStatusBadge = (r: VendorReminder) => {
    switch (r.due_status) {
      case 'LUNAS':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-100 text-emerald-800">
            <CheckCircle2 className="w-3 h-3" />
            Lunas {currentPeriod}
          </span>
        );
      case 'TERLAMBAT':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-100 text-rose-800">
            <AlertCircle className="w-3 h-3" />
            Terlambat {Math.abs(r.days_until_due)} hr
          </span>
        );
      case 'HARI_INI':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800">
            <Bell className="w-3 h-3" />
            Hari Ini
          </span>
        );
      case 'SEGERA':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-sky-100 text-sky-800">
            <Bell className="w-3 h-3" />
            H-{r.days_until_due}
          </span>
        );
      case 'NONAKTIF':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-500">
            Nonaktif
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700">
            Aman (H-{r.days_until_due})
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-medium underline">
            Tutup
          </button>
        </div>
      )}

      {/* Status Telegram & Kontrol */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Bell className="w-4 h-4 text-sky-700" />
            Pengingat Pembayaran Vendor Tetap via Telegram
          </div>
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Bot Telegram:{' '}
              <strong className={tgMeta?.hasToken && tgMeta?.allowedChatIds?.length ? 'text-emerald-700' : 'text-rose-700'}>
                {tgMeta?.hasToken && tgMeta?.allowedChatIds?.length ? 'Siap Kirim' : 'Belum Dikonfigurasi'}
              </strong>
            </span>
            <span>·</span>
            <span>
              Tujuan: <strong className="text-slate-900">{effectiveTopicLabel}</strong>
            </span>
            <span>·</span>
            <span>
              Perintah bot: <code className="px-1 py-0.5 bg-slate-100 rounded">/vendor</code> &amp;{' '}
              <code className="px-1 py-0.5 bg-slate-100 rounded">/set_pengingat</code>
            </span>
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTopicSettings((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Atur Topic
            </button>
            <button
              type="button"
              disabled={sendingNow}
              onClick={() => handleSendNow(true)}
              className="px-3 py-1.5 text-xs font-medium bg-sky-700 text-white rounded-lg hover:bg-sky-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingNow ? 'Mengirim...' : 'Kirim Rekap ke Tele'}
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Jadwal Vendor
            </button>
          </div>
        )}
      </div>

      {showTopicSettings && canManage && (
        <form
          onSubmit={handleSaveTopic}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Thread ID Topic Pengingat (opsional)
            </label>
            <input
              type="text"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              placeholder="Kosongkan untuk pakai bot_pengeluaran, atau ketik /set_pengingat di grup"
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={savingTopic}
            className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            {savingTopic ? 'Menyimpan...' : 'Simpan Topic'}
          </button>
        </form>
      )}

      {/* Mini Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Jadwal Aktif</div>
          <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">{stats.total}</div>
          <div className="text-[11px] text-slate-500">
            {currentPeriod ? formatBillingPeriodID(currentPeriod) : '-'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-rose-700">Terlambat / Perlu Bayar</div>
          <div className="text-lg font-bold text-rose-700 font-mono tabular-nums mt-0.5">
            {stats.overdue} / {stats.dueSoon}
          </div>
          <div className="text-[11px] text-slate-500">Terlambat / H-X segera</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-emerald-700">Sudah Lunas Bulan Ini</div>
          <div className="text-lg font-bold text-emerald-700 font-mono tabular-nums mt-0.5">{stats.paid}</div>
          <div className="text-[11px] text-slate-500">Berhenti diingatkan otomatis</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Estimasi Belum Dibayar</div>
          <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
            {formatRp(stats.unpaidEst)}
          </div>
          <div className="text-[11px] text-slate-500">Total tagihan aktif tersisa</div>
        </div>
      </div>

      {/* Template Cepat */}
      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-slate-500">Tambah cepat:</span>
          {QUICK_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => openCreateModal(tpl)}
              className="px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:border-sky-400 hover:text-sky-800 inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              {tpl.label}
            </button>
          ))}
        </div>
      )}

      {/* Tabel Jadwal */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 text-left">
                <th className="py-2.5 px-4 font-medium whitespace-nowrap">Tagihan & Vendor</th>
                <th className="py-2.5 px-4 font-medium whitespace-nowrap">Kategori</th>
                <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Estimasi Nominal</th>
                <th className="py-2.5 px-4 font-medium whitespace-nowrap">Jatuh Tempo</th>
                <th className="py-2.5 px-4 font-medium whitespace-nowrap">Jadwal Notif Tele</th>
                <th className="py-2.5 px-4 font-medium whitespace-nowrap">Status Bulan Ini</th>
                <th className="py-2.5 px-4 font-medium whitespace-nowrap">Notif Terakhir</th>
                {canManage && <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="py-10 text-center text-slate-400">
                    Memuat jadwal tagihan vendor...
                  </td>
                </tr>
              ) : reminders.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="py-10 text-center text-slate-500">
                    <Calendar className="w-7 h-7 mx-auto text-slate-300 mb-2" />
                    Belum ada jadwal pengingat vendor tetap. Gunakan tombol <strong>Tambah cepat</strong> di atas untuk PLN, kost, bandwidth, dan lainnya.
                  </td>
                </tr>
              ) : (
                reminders.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{r.name}</div>
                      {(r.vendor_name || r.notes) && (
                        <div className="text-[11px] text-slate-500">
                          {r.vendor_name}
                          {r.vendor_name && r.notes ? ' · ' : ''}
                          {r.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-700">{r.category}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {r.estimated_amount > 0 ? formatRp(r.estimated_amount) : '-'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-900">Tiap tgl {r.due_day}</div>
                      <div className="text-[11px] text-slate-500">{formatDateID(r.effective_due_date)}</div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-700">
                      Mulai H-{r.remind_days_before} · {String(r.reminder_hour_wib).padStart(2, '0')}:00 WIB
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">{renderStatusBadge(r)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-500">
                      {r.last_reminded_date ? formatDateID(r.last_reminded_date) : '-'}
                    </td>
                    {canManage && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTogglePaid(r)}
                            className={`px-2 py-1 text-[11px] font-medium rounded-md inline-flex items-center gap-1 ${
                              r.is_paid_this_month
                                ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                : 'bg-emerald-700 text-white hover:bg-emerald-800'
                            }`}
                          >
                            {r.is_paid_this_month ? (
                              <>
                                <Undo2 className="w-3 h-3" />
                                Batal Lunas
                              </>
                            ) : (
                              <>
                                <Check className="w-3 h-3" />
                                Lunas
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(r)}
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                            title="Edit jadwal"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(r)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                            title="Hapus jadwal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Edit */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {editing ? 'Edit Pengingat Tagihan Vendor' : 'Tambah Pengingat Tagihan Vendor'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nama Tagihan *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Contoh: Listrik PLN Kantor / Bandwidth ION"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Kategori</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Nama Vendor / Penerima</label>
                  <input
                    type="text"
                    value={form.vendor_name}
                    onChange={(e) => setForm({ ...form, vendor_name: e.target.value })}
                    placeholder="Mis. PT PLN / Nama Pemilik Kost"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Estimasi Nominal (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.estimated_amount}
                    onChange={(e) => setForm({ ...form, estimated_amount: e.target.value })}
                    placeholder="0 jika nominal berubah-ubah"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tanggal Jatuh Tempo Tiap Bulan (1–31) *</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={form.due_day}
                    onChange={(e) => setForm({ ...form, due_day: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mulai Ingatkan (H- berapa hari)</label>
                  <input
                    type="number"
                    min="0"
                    max="15"
                    required
                    value={form.remind_days_before}
                    onChange={(e) => setForm({ ...form, remind_days_before: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Jam Kirim Telegram (WIB 0–23)</label>
                  <input
                    type="number"
                    min="0"
                    max="23"
                    required
                    value={form.reminder_hour_wib}
                    onChange={(e) => setForm({ ...form, reminder_hour_wib: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Catatan / No. Rekening / ID Pelanggan</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Contoh: ID PLN 531234567890 / BCA a.n. Budi"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                />
                Aktifkan pengingat otomatis setiap bulan
              </label>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 font-medium"
                >
                  {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Tambah Jadwal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
