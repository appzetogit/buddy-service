import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  AlertCircle,
  Car,
  CheckCircle2,
  ChevronRight,
  Eye,
  FileText,
  Mail,
  MapPin,
  Maximize2,
  MessageSquare,
  Phone,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useNavigate, useParams } from '@taxi/shared/router';
import { adminService } from '../../services/adminService';
import {
  flattenDriverDocumentFields,
  getDocumentPreviewUrl,
  normalizeDriverDocumentTemplates,
} from '../../../driver/utils/documentTemplates';

const DriverAudit = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const [driver, setDriver] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fetchDriverData = useCallback(async () => {
    setIsLoading(true);
    setError('');

    try {
      const [driverResponse, templateResponse] = await Promise.all([
        adminService.getDriver(id),
        adminService.getDriverNeededDocuments(),
      ]);

      setDriver(driverResponse?.data || null);
      setTemplates(
        normalizeDriverDocumentTemplates(templateResponse?.data?.results || []),
      );
    } catch (err) {
      setError(err?.message || 'Failed to fetch driver audit data');
      setDriver(null);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchDriverData();
  }, [fetchDriverData]);

  const handleUpdateStatus = async (status) => {
    if (!window.confirm(`Are you sure you want to ${status === 'approve' ? 'APPROVE' : 'REJECT'} this driver?`)) {
      return;
    }

    setIsSubmitting(true);
    try {
      await adminService.updateDriverStatus(id, {
        approve: status === 'approve',
        status: status === 'approve' ? 'approved' : 'inactive',
      });
      alert(status === 'approve' ? 'Driver Approved Successfully' : 'Driver Rejected');
      navigate('/admin/drivers/pending');
    } catch (err) {
      alert(err?.message || 'Operation failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const mappedDocs = useMemo(() => {
    const fields = flattenDriverDocumentFields(templates);

    return fields.map((doc) => {
      const value = driver?.documents?.[doc.key];
      const previewUrl = getDocumentPreviewUrl(value);

      return {
        id: doc.key,
        name: doc.label,
        number: value?.fileName || 'N/A',
        expiry: doc.hasExpiryDate ? 'Not captured' : 'N/A',
        status: previewUrl ? 'Verified' : 'Pending',
        comment: previewUrl ? `Uploaded under ${doc.templateName}` : 'Missing',
        image: previewUrl,
      };
    });
  }, [driver?.documents, templates]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="w-12 h-12 border-4 border-slate-100 border-t-black rounded-full animate-spin" />
        <p className="text-sm font-bold text-slate-400 uppercase tracking-wider">Accessing Verification Portal...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-6">
        <AlertCircle size={28} className="text-rose-500" />
        <p className="text-sm font-bold text-rose-500">{error}</p>
        <button onClick={fetchDriverData} className="px-5 py-2 rounded-xl bg-slate-950 text-white text-xs font-bold uppercase tracking-wider">
          Retry
        </button>
      </div>
    );
  }

  if (!driver) {
    return null;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700 max-w-7xl mx-auto pb-20 font-sans text-slate-950">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate('/admin/drivers/pending')} className="p-2 bg-white border border-slate-100 rounded-xl hover:bg-slate-50 text-slate-500 transition-all shadow-sm">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 uppercase">AUDIT DRIVER APPLICATION</h1>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-400 mt-1 uppercase tracking-wider leading-none">
              <span>Fleet Control</span>
              <ChevronRight size={12} />
              <span>Verification</span>
              <ChevronRight size={12} />
              <span className="text-green-600">Audit {driver.name}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled={isSubmitting}
            onClick={() => handleUpdateStatus('reject')}
            className="bg-rose-50 border border-rose-100 text-rose-600 px-6 py-2.5 rounded-xl text-sm font-bold hover:bg-rose-100 transition-all flex items-center gap-2 disabled:opacity-50"
          >
            <XCircle size={18} /> REJECT
          </button>
          <button
            disabled={isSubmitting}
            onClick={() => handleUpdateStatus('approve')}
            className="bg-blue-600 text-white px-8 py-2.5 rounded-xl text-sm font-bold hover:bg-blue-700 transition-all shadow-sm  flex items-center gap-2 uppercase tracking-wider disabled:opacity-50"
          >
            <ShieldCheck size={18} /> APPROVE DRIVER
          </button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-5 items-start">
        <div className="col-span-12 lg:col-span-3 space-y-6">
          <div className="bg-white rounded-xl border border-slate-100 p-5 shadow-sm text-center relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-6 opacity-5 grayscale -rotate-12 translate-x-4">
              <Car size={100} />
            </div>
            <div className="relative w-28 h-28 mx-auto mb-6 ring-4 ring-slate-50 rounded-full shadow-sm overflow-hidden group- transition-transform bg-slate-50 flex items-center justify-center">
              <ShieldCheck size={42} className="text-green-600" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 tracking-tight leading-none">{driver.name}</h3>
            <div className="mt-3 flex flex-col items-center gap-1.5">
              <span className="font-mono font-semibold text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded shadow-sm border border-green-100">
                {driver.driver_code || driver.referralCode || (driver.phone ? `DRV${String(driver.phone).slice(-4)}${String(driver._id || '').slice(-6).toUpperCase()}`.replace(/\W/g, '') : 'N/A')}
              </span>
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">ID: {driver._id}</p>
            </div>

            <div className="mt-8 space-y-4 text-left border-t border-slate-50 pt-8">
              {[
                { icon: Phone, label: 'Phone', val: driver.phone || 'N/A' },
                { icon: Mail, label: 'Email', val: driver.email || 'N/A' },
                { icon: MapPin, label: 'City', val: driver.city || 'N/A' },
                { icon: Car, label: 'Vehicle', val: `${driver.transport_type || 'N/A'} (${driver.vehicle_number || 'N/A'})` },
              ].map((item) => (
                <div key={item.label} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2 text-slate-400">
                    <item.icon size={13} />
                    <span className="text-[10px] font-bold uppercase tracking-wider">{item.label}</span>
                  </div>
                  <p className="text-sm font-bold text-slate-700 ml-5">{item.val}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-slate-950 rounded-xl p-5 text-white space-y-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Compliance Check</h4>
              <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            </div>
            <div className="space-y-4">
              {[
                { label: 'Documents', status: driver.approve ? 'Verified' : 'In Review', color: 'text-green-400' },
                { label: 'Account', status: driver.approve ? 'Approved' : 'Pending', color: driver.approve ? 'text-emerald-400' : 'text-green-400' },
                { label: 'Panel Access', status: driver.approve ? 'Allowed' : 'Blocked', color: driver.approve ? 'text-emerald-400' : 'text-rose-400' },
              ].map((step) => (
                <div key={step.label} className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-400">{step.label}</span>
                  <span className={`text-[10px] font-bold uppercase tracking-wider ${step.color}`}>{step.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-9 space-y-4">
          <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-50 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Document Audit Checklist</h3>
              <div className="flex items-center gap-2 px-3 py-1 bg-slate-50 border border-slate-100 rounded-lg text-[10px] font-bold uppercase text-slate-400">
                Total Items: {mappedDocs.length}
              </div>
            </div>
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-50">
                    <th className="px-6 py-5">Document Name</th>
                    <th className="px-5 py-5">Identify Number</th>
                    <th className="px-5 py-5">Expiry Date</th>
                    <th className="px-5 py-5 text-center">Status</th>
                    <th className="px-5 py-5">Comment</th>
                    <th className="px-5 py-5 text-center">Document</th>
                    <th className="px-6 py-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {mappedDocs.map((doc) => (
                    <tr key={doc.id} className="group hover:bg-slate-50/30 transition-all">
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${doc.image ? 'bg-emerald-50 text-emerald-500 border-emerald-100' : 'bg-slate-50 text-slate-500 border-slate-100'}`}>
                            <FileText size={14} />
                          </div>
                          <span className="text-sm font-bold text-slate-950 tracking-tight">{doc.name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-5 text-sm font-bold text-slate-500">{doc.number}</td>
                      <td className="px-5 py-5 text-sm font-bold text-slate-500">{doc.expiry}</td>
                      <td className="px-5 py-5 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border shadow-sm ${doc.status === 'Verified' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-green-50 text-green-600 border-green-100'}`}>
                          {doc.status}
                        </span>
                      </td>
                      <td className="px-5 py-5">
                        <p className="text-sm font-bold text-slate-400 italic truncate max-w-[150px]">{doc.comment}</p>
                      </td>
                      <td className="px-5 py-5 text-center">
                        {doc.image ? (
                          <div className="relative inline-block group/img">
                            <img src={doc.image} className="w-10 h-7 object-cover rounded shadow-sm border border-slate-200" alt="doc preview" />
                            <button className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center rounded">
                              <Maximize2 size={10} className="text-white" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">Missing</span>
                        )}
                      </td>
                      <td className="px-6 py-5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button className="p-2 text-slate-400 hover:text-green-600 hover:bg-white rounded-lg transition-all" title="View Details">
                            <Eye size={16} />
                          </button>
                          <button className="p-2 text-slate-400 hover:text-emerald-500 hover:bg-white rounded-lg transition-all" title="Quick Verify">
                            <CheckCircle2 size={16} />
                          </button>
                          <button className="p-2 text-slate-400 hover:text-rose-500 hover:bg-white rounded-lg transition-all" title="Add Note/Reject">
                            <MessageSquare size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-50/50 border border-dashed border-slate-200 rounded-xl p-5 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-white rounded-xl shadow-sm border border-slate-100 flex items-center justify-center text-green-500">
                <AlertCircle size={24} />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-950 uppercase tracking-wider">Batch Actions</p>
                <p className="text-sm font-bold text-slate-400">Use the approve button after checking uploaded documents.</p>
              </div>
            </div>
            <button className="px-6 py-3 bg-white border border-slate-100 text-slate-950 text-sm font-bold uppercase tracking-wider rounded-xl hover:bg-slate-50 transition-all shadow-sm">
              RE-AUDIT ALL DOCUMENTS
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DriverAudit;
