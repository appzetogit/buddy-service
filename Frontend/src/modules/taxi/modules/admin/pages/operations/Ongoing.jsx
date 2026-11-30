import React, { useState, useEffect, useRef } from 'react';
import { Filter, MoreVertical, Search, Loader2, ChevronRight, CheckCircle, MapPin, XCircle, Eye, UserPlus, FileText, User, Truck, CreditCard, X } from 'lucide-react';
import { adminService } from '../../services/adminService';
import toast from 'react-hot-toast';
import { useSearchParams } from '@taxi/shared/router';
import FloatingMenu from '@/shared/components/admin/FloatingMenu';

const STATUS_STYLES = {
  ACCEPTED: 'bg-green-100 text-green-700 border border-green-200',
  UPCOMING: 'bg-yellow-100 text-yellow-700 border border-yellow-200',
  ONGOING: 'bg-blue-100 text-blue-700 border border-blue-200',
  ON_TRIP: 'bg-blue-100 text-blue-700 border border-blue-200',
  COMPLETED: 'bg-green-100 text-green-700 border border-green-200',
  CANCELLED: 'bg-red-100 text-red-700 border border-red-200',
};

const PAYMENT_STYLES = {
  CASH: 'bg-slate-100 text-slate-700 border border-slate-200',
  ONLINE: 'bg-blue-50 text-blue-600 border border-blue-100',
  UPI: 'bg-green-50 text-green-600 border border-green-100',
  CARD: 'bg-blue-50 text-blue-600 border border-blue-100',
  WALLET: 'bg-teal-50 text-teal-600 border border-teal-100',
  COD: 'bg-amber-50 text-amber-700 border border-amber-100',
};

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const optionsDate = { day: '2-digit', month: 'short', year: 'numeric' };
  const optionsTime = { hour: '2-digit', minute: '2-digit', hour12: true };
  const dPart = d.toLocaleDateString('en-GB', optionsDate);
  const tPart = d.toLocaleTimeString('en-US', optionsTime);
  return `${dPart} • ${tPart}`;
};

const RequestDetailsModal = ({ request, onClose }) => {
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-blue-600/40 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-md shadow-xl flex flex-col rounded-xl overflow-hidden max-h-[90vh] animate-in slide-in-from-bottom-4">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Request Details</h2>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-full transition-colors">
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-slate-400 mb-1">Request ID</p>
              <p className="text-sm font-bold text-slate-900 font-mono">{request.requestId || 'N/A'}</p>
            </div>
            <span className={`inline-flex items-center px-3 py-1 text-xs font-bold rounded-full capitalize tracking-wide ${STATUS_STYLES[request.tripStatus] || 'bg-slate-100 text-slate-600'}`}>
              {String(request.tripStatus || '').toLowerCase()}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-y-6 gap-x-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-slate-400 mb-1">Date & Time</p>
              <p className="text-sm font-bold text-slate-900">{formatDate(request.date)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-slate-400 mb-1">Transport</p>
              <p className="text-sm font-bold text-slate-900 capitalize flex items-center gap-1">
                <Truck size={14} className="text-slate-400"/>
                {String(request.transportType || '').toLowerCase()}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-slate-400 mb-1">Customer</p>
              <p className="text-sm font-bold text-slate-900 flex items-center gap-1">
                <User size={14} className="text-slate-400"/>
                {request.userName || 'N/A'}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-slate-400 mb-1">Driver</p>
              <p className="text-sm font-bold text-slate-900 flex items-center gap-1">
                <User size={14} className="text-slate-400"/>
                {request.driverName || 'N/A'}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider font-bold text-slate-400 mb-1">Payment Option</p>
              <span className={`inline-flex items-center px-2 py-0.5 text-xs font-bold rounded capitalize tracking-wide ${PAYMENT_STYLES[request.paymentOption] || 'bg-slate-100 text-slate-600'}`}>
                {String(request.paymentOption || '').toLowerCase()}
              </span>
            </div>
          </div>
          
        </div>
        <div className="border-t border-slate-100 p-5 bg-white flex justify-end gap-3">
          <button onClick={onClose} className="px-5 py-2 text-sm font-bold text-white bg-blue-600 rounded-lg shadow-sm hover:bg-blue-700 transition-colors">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

const ActionMenu = ({ row, onViewDetails, onDelete }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleNotImplemented = (action) => {
    toast.error(`Backend API for '${action}' is not implemented yet.`);
    setIsOpen(false);
  };

  const isCompleted = row.tripStatus === 'COMPLETED';
  const isCancelled = row.tripStatus === 'CANCELLED';
  const isOngoing = row.tripStatus === 'ON_TRIP' || row.tripStatus === 'ONGOING';
  const hasDriver = row.driverName && row.driverName !== '--' && row.driverName !== 'N/A';

  return (
    <div className="relative" ref={menuRef}>
      <button 
        onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); }}
        className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/30"
      >
        <MoreVertical size={18} />
      </button>

      {isOpen && (
        <FloatingMenu className="absolute right-0 top-full mt-1 w-48 bg-white rounded-xl shadow-sm border border-slate-100 py-1.5 z-50">
          <button 
            onClick={() => { setIsOpen(false); onViewDetails(); }}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-yellow-900 flex items-center gap-2"
          >
            <Eye size={14} /> View Details
          </button>
          <button 
            disabled={isCompleted || isCancelled || isOngoing || hasDriver}
            onClick={() => handleNotImplemented('Assign Driver')}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-yellow-900 flex items-center gap-2 disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-slate-700"
          >
            <UserPlus size={14} /> Assign Driver
          </button>
          <button 
            onClick={() => handleNotImplemented('Change Status')}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-yellow-900 flex items-center gap-2"
          >
            <CheckCircle size={14} /> Change Status
          </button>
          <button 
            disabled={!isOngoing}
            onClick={() => handleNotImplemented('Track Request')}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-yellow-900 flex items-center gap-2 disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-slate-700"
          >
            <MapPin size={14} /> Track Request
          </button>
          <div className="h-px bg-slate-100 my-1"></div>
          <button 
            disabled={isCompleted || isCancelled}
            onClick={() => handleNotImplemented('Cancel Request')}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2 disabled:opacity-40 disabled:hover:bg-white"
          >
            <XCircle size={14} /> Cancel Request
          </button>
          <button 
            onClick={() => { setIsOpen(false); onDelete(row); }}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2"
          >
            <XCircle size={14} /> Delete Request
          </button>
        </FloatingMenu>
      )}
    </div>
  );
};

const Ongoing = () => {
  const [selectedRequest, setSelectedRequest] = useState(null);
  // "Track Trip" on the Trips page links here with ?ride=<id>.
  const [searchParams] = useSearchParams();
  const trackRideId = searchParams.get('ride') || '';
  const trackedOpened = useRef(false);
  const [activeTab, setActiveTab] = useState('All');
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [draftFilters, setDraftFilters] = useState({
    status: '',
    transportType: '',
    paymentType: '',
    driverAssigned: '',
    dateFrom: '',
    dateTo: ''
  });
  
  const [activeFilters, setActiveFilters] = useState({
    status: '',
    transportType: '',
    paymentType: '',
    driverAssigned: '',
    dateFrom: '',
    dateTo: ''
  });

  useEffect(() => {
    if (!trackRideId || trackedOpened.current || rows.length === 0) return;
    const match = rows.find((row) => String(row.id || row._id || '') === trackRideId);
    if (match) {
      trackedOpened.current = true;
      setSelectedRequest(match);
    }
  }, [rows, trackRideId]);

  const loadRows = React.useCallback(async () => {
    let active = true;
    setLoading(true);
    setError('');
    try {
      const response = await adminService.getOngoingRides({
        limit,
        tab: activeTab.toLowerCase(),
        search,
        ...activeFilters
      });
      const data = response?.data?.data || response?.data || response;
      if (!active) return;
      setRows(data?.results || []);
    } catch (err) {
      if (active) {
        setError(err?.message || 'Failed to load ongoing rides');
        setRows([]);
      }
    } finally {
      if (active) setLoading(false);
    }
    return () => { active = false; };
  }, [activeTab, limit, search, activeFilters]);

  useEffect(() => {
    const cleanup = loadRows();
    return () => { if(typeof cleanup === 'function') cleanup(); };
  }, [loadRows]);

  const handleDelete = async (request) => {
    const confirmed = window.confirm(`Delete request ${request.requestId}? This will remove it for both rider and driver.`);
    if (!confirmed) return;
    try {
      await adminService.deleteOngoingRide(request.id);
      toast.success("Request deleted successfully");
      setRows((prev) => prev.filter((row) => row.id !== request.id));
    } catch (err) {
      toast.error(err?.message || 'Failed to delete request');
    }
  };

  const applyFilters = () => {
    setActiveFilters(draftFilters);
    setShowFilters(false);
  };

  const resetFilters = () => {
    const emptyFilters = { status: '', transportType: '', paymentType: '', driverAssigned: '', dateFrom: '', dateTo: '' };
    setDraftFilters(emptyFilters);
    setActiveFilters(emptyFilters);
    setShowFilters(false);
  };

  const activeFilterCount = Object.values(activeFilters).filter(Boolean).length;

  return (
    <div className="bg-slate-50 flex flex-col font-sans">
      <div className="px-4 py-2 md:px-6 md:pt-2 md:pb-6 space-y-3 max-w-full">
        
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-white rounded-xl shadow-sm border border-slate-100">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">Ongoing Requests</h1>
            <p className="text-xs text-slate-500 mt-0.5 font-medium">Manage and track active rides and deliveries.</p>
          </div>
          <div className="hidden md:flex items-center gap-2 text-xs font-medium text-slate-400">
            <span>Operations</span>
            <ChevronRight size={14} className="text-slate-300" />
            <span className="text-slate-600">Ongoing Requests</span>
          </div>
        </div>

        {/* Main Content Box */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col relative">
          
          {/* Controls Bar */}
          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-2.5 lg:flex-row lg:items-center">
            
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 shrink-0">
              <span>Show</span>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="h-8 w-14 border border-slate-200 rounded-md bg-slate-50 px-1.5 outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-slate-700 font-bold text-xs"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
              <span>Entries</span>
            </div>

            {/* Tabs */}
            <div className="flex flex-1 items-center gap-1 overflow-x-auto no-scrollbar border-b border-slate-100 lg:border-b-0 pb-1 lg:pb-0 lg:justify-center">
              {['All', 'Accepted', 'Upcoming', 'Ongoing'].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`relative px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap rounded-t-md lg:rounded-md ${
                    activeTab === tab ? 'text-slate-900 bg-yellow-50 lg:bg-transparent' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab}
                  {activeTab === tab && (
                    <div className="absolute -bottom-1 lg:-bottom-2 left-0 right-0 h-0.5 bg-blue-600 rounded-t-full hidden lg:block" />
                  )}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="relative w-full sm:w-40">
                <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search requests..."
                  className="h-7 w-full rounded-md border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 transition-all font-medium"
                />
              </div>
              <button 
                onClick={() => setShowFilters(!showFilters)}
                className={`flex h-7 items-center gap-1 px-2.5 rounded-md text-xs font-bold transition-colors border relative ${activeFilterCount > 0 ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}
              >
                <Filter size={12} /> Filters
                {activeFilterCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-blue-600 text-white text-[8px] rounded-full flex items-center justify-center font-bold">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Filter Dropdown */}
          {showFilters && (
            <div className="absolute right-0 top-[110px] lg:top-[60px] z-40 bg-white border border-slate-200 shadow-xl rounded-xl p-4 w-[400px] max-w-[calc(100vw-2rem)] mr-4 lg:mr-6 animate-in slide-in-from-top-2">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-900 border-l-2 border-blue-600 pl-2">Advanced Filters</h3>
                <button onClick={() => setShowFilters(false)} className="text-slate-400 hover:text-slate-800"><X size={16}/></button>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Status</label>
                  <select 
                    value={draftFilters.status} 
                    onChange={e => setDraftFilters({...draftFilters, status: e.target.value})}
                    className="w-full h-8 border border-slate-200 rounded-md bg-slate-50 px-2 text-xs outline-none focus:border-blue-500 font-medium"
                  >
                    <option value="">All Statuses</option>
                    <option value="accepted">Accepted</option>
                    <option value="upcoming">Upcoming</option>
                    <option value="ongoing">Ongoing</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Transport Type</label>
                  <select 
                    value={draftFilters.transportType} 
                    onChange={e => setDraftFilters({...draftFilters, transportType: e.target.value})}
                    className="w-full h-8 border border-slate-200 rounded-md bg-slate-50 px-2 text-xs outline-none focus:border-blue-500 font-medium"
                  >
                    <option value="">All Types</option>
                    <option value="taxi">Taxi</option>
                    <option value="bike">Bike</option>
                    <option value="auto">Auto</option>
                  </select>
                </div>
                
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Payment Type</label>
                  <select 
                    value={draftFilters.paymentType} 
                    onChange={e => setDraftFilters({...draftFilters, paymentType: e.target.value})}
                    className="w-full h-8 border border-slate-200 rounded-md bg-slate-50 px-2 text-xs outline-none focus:border-blue-500 font-medium"
                  >
                    <option value="">All Methods</option>
                    <option value="cash">Cash</option>
                    <option value="online">Online</option>
                    <option value="wallet">Wallet</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Driver Assignment</label>
                  <div className="flex bg-slate-50 p-1 rounded-md border border-slate-200 h-8 items-center">
                    <button onClick={() => setDraftFilters({...draftFilters, driverAssigned: ''})} className={`flex-1 py-1 text-xs font-bold rounded ${draftFilters.driverAssigned === '' ? 'bg-white shadow-sm text-slate-900 border border-slate-100' : 'text-slate-500'}`}>All</button>
                    <button onClick={() => setDraftFilters({...draftFilters, driverAssigned: 'assigned'})} className={`flex-1 py-1 text-xs font-bold rounded ${draftFilters.driverAssigned === 'assigned' ? 'bg-white shadow-sm text-slate-900 border border-slate-100' : 'text-slate-500'}`}>Assigned</button>
                    <button onClick={() => setDraftFilters({...draftFilters, driverAssigned: 'unassigned'})} className={`flex-1 py-1 text-xs font-bold rounded ${draftFilters.driverAssigned === 'unassigned' ? 'bg-white shadow-sm text-slate-900 border border-slate-100' : 'text-slate-500'}`}>Unassigned</button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Date From</label>
                  <input type="date" value={draftFilters.dateFrom} onChange={e => setDraftFilters({...draftFilters, dateFrom: e.target.value})} className="w-full h-8 border border-slate-200 rounded-md bg-slate-50 px-2 text-xs outline-none focus:border-blue-500 font-medium" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Date To</label>
                  <input type="date" value={draftFilters.dateTo} onChange={e => setDraftFilters({...draftFilters, dateTo: e.target.value})} className="w-full h-8 border border-slate-200 rounded-md bg-slate-50 px-2 text-xs outline-none focus:border-blue-500 font-medium" />
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button onClick={resetFilters} className="flex-1 py-1 bg-slate-100 text-slate-700 rounded text-xs font-bold hover:bg-slate-200 transition-colors">Clear Filters</button>
                <button onClick={applyFilters} className="flex-1 py-1 bg-blue-600 text-white rounded text-xs font-bold hover:bg-blue-700 transition-colors shadow-sm">Apply Filters</button>
              </div>
            </div>
          )}

          {/* Table Container */}
          <div className="overflow-x-auto min-h-[400px]">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="sticky top-0 z-10 bg-white">
                <tr className="bg-slate-50/80 border-b border-slate-100">
                  {['Request ID', 'Date', 'User Name', 'Driver Name', 'Transport Type', 'Trip Status', 'Payment Option', 'Action'].map((heading, i) => (
                    <th key={heading} className={`px-4 py-2.5 text-xs font-bold text-slate-600 tracking-wide ${i === 7 ? 'text-right pr-6' : ''}`}>
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-24 text-center">
                      <Loader2 className="animate-spin text-blue-600 mx-auto" size={32} />
                      <p className="mt-3 text-xs font-bold text-slate-400 uppercase tracking-wider">Loading Requests...</p>
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={8} className="py-24 text-center">
                      <div className="bg-red-50 text-red-500 p-4 rounded-lg inline-block border border-red-100">
                        <XCircle size={24} className="mx-auto mb-2" />
                        <p className="text-sm font-bold">{error}</p>
                        <button onClick={loadRows} className="mt-3 px-4 py-1.5 bg-red-100 text-red-700 rounded text-xs font-bold hover:bg-red-200">
                          Retry
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-24 text-center">
                      <div className="mx-auto flex flex-col items-center justify-center opacity-50">
                        <Truck size={48} className="text-slate-300 mb-3" />
                        <p className="text-sm font-bold text-slate-500">No Ongoing Requests Found</p>
                        <p className="text-xs text-slate-400 font-medium mt-1">Try adjusting your filters or search term.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id || row.requestId || Math.random()} className="hover:bg-slate-50 transition-colors group cursor-pointer" onClick={() => setSelectedRequest(row)}>
                      <td className="px-4 py-2 text-sm font-bold text-slate-900 font-mono">{row.requestId || '-'}</td>
                      <td className="px-4 py-2 text-xs font-medium text-slate-600">{formatDate(row.date)}</td>
                      <td className="px-4 py-2 text-sm font-bold text-slate-800">{row.userName || '-'}</td>
                      <td className="px-4 py-2 text-sm font-medium text-slate-700">{row.driverName || '--'}</td>
                      <td className="px-4 py-2 text-sm font-bold text-slate-700 capitalize">{String(row.transportType || '').toLowerCase()}</td>
                      <td className="px-4 py-2">
                        <span className={`inline-flex items-center px-2 py-0.5 text-xs font-bold rounded capitalize tracking-wide ${STATUS_STYLES[row.tripStatus] || 'bg-slate-100 text-slate-600 border border-slate-200'}`}>
                          {row.tripStatus ? String(row.tripStatus).replace('_', ' ').toLowerCase() : 'Unknown'}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <span className={`inline-flex items-center px-2 py-0.5 text-xs font-bold rounded capitalize tracking-wide ${PAYMENT_STYLES[row.paymentOption] || 'bg-slate-100 text-slate-600 border border-slate-200'}`}>
                          {row.paymentOption ? String(row.paymentOption).toLowerCase() : 'Cash'}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <ActionMenu 
                          row={row} 
                          onViewDetails={() => setSelectedRequest(row)} 
                          onDelete={handleDelete}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <RequestDetailsModal 
        request={selectedRequest} 
        onClose={() => setSelectedRequest(null)} 
      />
    </div>
  );
};

export default Ongoing;
