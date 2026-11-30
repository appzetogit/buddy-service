import React from 'react';
import { 
  IndianRupee, 
  TrendingUp, 
  TrendingDown, 
  Download, 
  Search, 
  Filter, 
  MoreHorizontal, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  Briefcase,
  BarChart4,
  Wallet,
  ShieldCheck
} from 'lucide-react';

import { adminService } from '../../services/adminService';

const Finance = () => {
  const [settlements, setSettlements] = React.useState([]);
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    const fetchFinance = async () => {
      try {
        const response = await adminService.getWithdrawals();
        const results = response?.data?.results || [];
        
        const mapped = results.map(w => ({
          id: w.transactionId || `#WTH${Math.floor(Math.random()*1000)}`,
          driver: w.driver_id?.name || 'Unknown Driver',
          amount: `₹${w.amount || 0}`,
          method: w.payment_method || 'Bank Transfer',
          status: w.status ? w.status.charAt(0).toUpperCase() + w.status.slice(1) : 'Pending',
          date: w.createdAt ? new Date(w.createdAt).toLocaleDateString() : 'N/A'
        }));
        
        setSettlements(mapped);
      } catch (error) {
        console.error('Failed to load withdrawals', error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchFinance();
  }, []);


  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Financial Management</h1>
          <p className="text-slate-400 font-bold text-xs mt-1 uppercase tracking-wider leading-none">Net Revenue, Commissions & Payouts</p>
        </div>
        <div className="flex items-center gap-3">
           <button className="bg-slate-50 border border-slate-200 text-slate-600 px-4 py-2 rounded-lg text-sm font-bold hover:bg-slate-100 flex items-center gap-2">
             <Download size={16} /> Tax Reports
           </button>
           <button className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-blue-700 flex items-center gap-2">
             <Wallet size={16} /> Process Payouts
           </button>
        </div>
      </div>

      {/* Financial Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
         <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Net Revenue</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">₹12.4L</p>
            <div className="flex items-center gap-1 text-green-500 text-xs font-bold mt-2">
               <TrendingUp size={14} /> +12.4% <span className="text-slate-300">vs last month</span>
            </div>
         </div>
         <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Platform Commission</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">₹2.8L</p>
            <div className="flex items-center gap-1 text-green-500 text-xs font-bold mt-2">
               <TrendingUp size={14} /> +5.2% <span className="text-slate-300">avg 15%</span>
            </div>
         </div>
         <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Driver Earnings</p>
            <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">₹9.6L</p>
            <div className="flex items-center gap-1 text-blue-500 text-xs font-bold mt-2 font-bold">
               84.2% <span className="text-slate-300 font-bold ml-1">of GTV</span>
            </div>
         </div>
         <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Pending Payouts</p>
            <p className="text-2xl font-bold text-blue-600 mt-1.5 tabular-nums">₹42.5k</p>
            <div className="flex items-center gap-1 text-green-500 text-xs font-bold mt-2">
               <Clock size={14} /> 12 Requests <span className="text-slate-300 ml-1">unprocessed</span>
            </div>
         </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
         {/* Monthly Trend Chart Placeholder */}
         <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-8">
               <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <BarChart4 size={20} className="text-primary" /> Revenue Trending
               </h3>
               <div className="flex gap-2">
                  <button className="bg-slate-50 text-xs font-bold px-3 py-1 rounded-lg">30 Days</button>
                  <button className="text-xs font-bold px-3 py-1 rounded-lg">90 Days</button>
               </div>
            </div>
            {/* Visual Placeholder for a Chart */}
            <div className="h-64 w-full flex items-end gap-3 px-4">
               {[40, 60, 45, 90, 65, 80, 50, 70, 85, 40, 55, 95].map((h, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center gap-2 group">
                     <div 
                        className={`w-full rounded-t-lg transition-all cursor-pointer ${i === 11 ? 'bg-primary' : 'bg-slate-100 hover:bg-slate-200'}`} 
                        style={{ height: `${h}%` }}
                     ></div>
                     <span className="text-xs font-bold text-slate-400 uppercase tracking-tighter">{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i]}</span>
                  </div>
               ))}
            </div>
         </div>

         {/* Payout Channels Breakdown */}
         <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
            <div>
               <h3 className="text-lg font-bold text-slate-900 mb-6 flex items-center gap-2">
                 <ShieldCheck size={20} className="text-green-500" /> Settlement Quality
               </h3>
               <div className="space-y-6">
                  {[
                    { label: 'UPI Instant', value: 82, color: 'bg-primary' },
                    { label: 'Bank Transfer', value: 15, color: 'bg-blue-500' },
                    { label: 'Cash Remittance', value: 3, color: 'bg-green-500' },
                  ].map((chan, i) => (
                    <div key={i} className="space-y-2">
                       <div className="flex justify-between text-xs font-bold">
                          <span className="text-slate-500">{chan.label}</span>
                          <span className="text-slate-900">{chan.value}%</span>
                       </div>
                       <div className="h-1.5 w-full bg-slate-50 rounded-full overflow-hidden">
                          <div className={`${chan.color} h-full rounded-full`} style={{ width: `${chan.value}%` }}></div>
                       </div>
                    </div>
                  ))}
               </div>
            </div>
            <div className="mt-8 p-4 bg-slate-50 rounded-xl border border-slate-100 border-dashed">
               <p className="text-[10px] font-bold text-slate-500 uppercase leading-relaxed">System Health: All financial gateways are operational. Next batch settlement in 4h 22m.</p>
            </div>
         </div>
      </div>

      {/* Recent Settlements Table */}
      <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
         <div className="p-6 border-b border-slate-50 flex items-center justify-between">
            <h3 className="text-lg font-bold text-slate-900">Recent Settlements</h3>
            <button className="text-xs font-bold text-primary uppercase tracking-wider hover:underline">Full Statement</button>
         </div>
         <table className="w-full text-left">
            <thead>
               <tr className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase border-b border-slate-50">
                  <th className="px-6 py-4">Transaction ID</th>
                  <th className="px-6 py-4">Driver</th>
                  <th className="px-6 py-4">Amount</th>
                  <th className="px-6 py-4 text-center">Status</th>
                  <th className="px-6 py-4 text-right">Processed On</th>
               </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
               {settlements.map((st, i) => (
                  <tr key={i} className="hover:bg-slate-50/50 transition-all cursor-pointer">
                     <td className="px-6 py-4 text-xs font-bold text-slate-900">{st.id}</td>
                     <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                           <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500 uppercase">{st.driver[0]}</div>
                           <span className="text-xs font-bold text-slate-700">{st.driver}</span>
                        </div>
                     </td>
                     <td className="px-6 py-4 text-sm font-bold text-slate-900">{st.amount}</td>
                     <td className="px-6 py-4">
                        <div className="flex justify-center">
                           <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${
                              st.status === 'Completed' ? 'bg-green-50 text-green-600 border-green-100' :
                              st.status === 'Pending' ? 'bg-green-50 text-green-600 border-green-100' : 'bg-red-50 text-red-600 border-red-100'
                           }`}>
                              {st.status}
                           </span>
                        </div>
                     </td>
                     <td className="px-6 py-4 text-right text-xs font-bold text-slate-400">{st.date}</td>
                  </tr>
               ))}
            </tbody>
         </table>
      </div>
    </div>
  );
};

export default Finance;
