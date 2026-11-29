import React from 'react';
import { cn } from '@/lib/utils';
import { TrendingUp, TrendingDown, MoreHorizontal } from 'lucide-react';
import { useLocation } from 'react-router-dom';

const LegacyStatCard = ({ 
    label, 
    value, 
    icon: Icon, 
    trend, 
    trendDirection = 'up',
    description,
    color = 'text-blue-600',
    bg = 'bg-blue-50',
    cardBg,
    onClick,
    compact = false,
    className 
}) => {
    const clickable = Boolean(onClick);

    const handleKeyDown = (e) => {
        if (!clickable) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick?.();
        }
    };

    if (compact) {
        return (
            <div 
                onClick={onClick}
                role={clickable ? 'button' : undefined}
                tabIndex={clickable ? 0 : undefined}
                onKeyDown={handleKeyDown}
                className={cn(
                    "rounded-xl sm:rounded-2xl border p-2.5 sm:p-3 shadow-xs hover:shadow-sm transition-all flex flex-col justify-between",
                    cardBg || "bg-white border-slate-100",
                    onClick && "cursor-pointer active:scale-[0.98]",
                    className
                )}
            >
                <div className="flex items-center justify-between gap-1.5">
                    <div className={cn("rounded-lg p-1.5 sm:p-2 shrink-0 flex items-center justify-center shadow-xs", bg)}>
                        {Icon && <Icon className={cn("h-3.5 w-3.5 sm:h-4 sm:w-4", color)} strokeWidth={2} />}
                    </div>
                    {trend && (
                        <div className={cn(
                            "flex items-center text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded-md shrink-0",
                            trendDirection === 'up' ? 'text-emerald-700 bg-emerald-100/80' : 'text-rose-700 bg-rose-100/80'
                        )}>
                            {trendDirection === 'up' ? (
                                <TrendingUp className="h-2.5 w-2.5 mr-0.5" strokeWidth={2.5} />
                            ) : (
                                <TrendingDown className="h-2.5 w-2.5 mr-0.5" strokeWidth={2.5} />
                            )}
                            {trend}
                        </div>
                    )}
                </div>

                <div className="mt-1.5">
                    <p className="text-[11px] sm:text-xs font-medium text-slate-600 truncate tracking-tight">{label}</p>
                    <div className="flex items-baseline justify-between gap-1 mt-0.5">
                        <p className="text-base sm:text-lg font-semibold tracking-tight text-[#1c1c1e] truncate">{value}</p>
                        {description && (
                            <p className="text-[10px] sm:text-[11px] font-normal text-slate-500 truncate shrink-0">{description}</p>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div 
            onClick={onClick}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onKeyDown={handleKeyDown}
            className={cn(
                "rounded-2xl border p-3.5 sm:p-4.5 shadow-xs transition-all hover:shadow-sm",
                cardBg || "bg-white border-slate-100",
                onClick && "cursor-pointer active:scale-[0.98]",
                className
            )}
        >
            <div className="flex flex-col h-full justify-between gap-2.5 sm:gap-3.5">
                <div className="flex items-start justify-between">
                    <div className={cn("rounded-xl p-2 sm:p-2.5 shadow-xs", bg)}>
                        {Icon && <Icon className={cn("h-4 w-4 sm:h-5 sm:w-5", color)} strokeWidth={2} />}
                    </div>
                    <button className="text-slate-400 hover:text-slate-600 rounded-full p-1 hover:bg-slate-100/50 transition-colors">
                        <MoreHorizontal className="h-4 w-4" />
                    </button>
                </div>
                
                <div className="flex flex-col gap-0.5 mt-1">
                    <p className="text-xs font-medium text-slate-600">{label}</p>
                    <p className="text-lg sm:text-xl font-semibold tracking-tight text-[#1c1c1e]">{value}</p>
                </div>
                
                <div className="flex items-center justify-between gap-1 mt-0.5">
                    {description ? (
                        <p className="text-[11px] sm:text-xs font-normal text-slate-500 truncate">{description}</p>
                    ) : (
                        <div />
                    )}
                    
                    {trend && (
                        <div className={cn(
                            "flex items-center text-[10px] sm:text-[11px] font-medium px-2 py-1 rounded-lg shrink-0",
                            trendDirection === 'up' ? 'text-emerald-700 bg-emerald-100/80' : 'text-rose-700 bg-rose-100/80'
                        )}>
                            {trendDirection === 'up' ? (
                                <TrendingUp className="h-3 w-3 mr-1" strokeWidth={2.5} />
                            ) : (
                                <TrendingDown className="h-3 w-3 mr-1" strokeWidth={2.5} />
                            )}
                            {trend}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// Admin screens use the same KPI tile as the Food admin dashboard; the seller panel keeps the card above.
const WASHES = [
    ['bg-emerald-200/40', 'text-emerald-600'], ['bg-indigo-200/40', 'text-indigo-600'],
    ['bg-amber-200/40', 'text-amber-600'], ['bg-purple-200/40', 'text-purple-600'],
    ['bg-blue-200/40', 'text-blue-600'], ['bg-rose-200/40', 'text-rose-600'],
    ['bg-orange-200/40', 'text-orange-600'], ['bg-cyan-200/40', 'text-cyan-600'],
];
const washFor = (key) => {
    let h = 0;
    for (const ch of String(key || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return WASHES[h % WASHES.length];
};

const FoodStatCard = ({ label, value, icon: Icon, trend, trendDirection = 'up', description, onClick, className }) => {
    const [wash, iconText] = washFor(label);
    return (
        <div
            onClick={onClick}
            role={onClick ? 'button' : undefined}
            tabIndex={onClick ? 0 : undefined}
            className={cn(
                'group relative overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition-all duration-300',
                onClick && 'cursor-pointer hover:shadow-xl hover:-translate-y-1 active:scale-[0.98]',
                className
            )}
        >
            <div className={cn('absolute inset-0 opacity-40 transition-opacity duration-300 group-hover:opacity-60', wash)} />
            <div className="relative z-10 flex items-center justify-between px-4 py-4">
                <div className="mr-2 min-w-0 flex-1">
                    <p className="mb-1 truncate text-[10px] font-bold uppercase tracking-[0.18em] text-neutral-500">{label}</p>
                    <p className="mb-1 truncate text-xl font-bold leading-tight text-neutral-900">{value}</p>
                    {description && <p className="line-clamp-1 text-[10px] font-medium text-neutral-500">{description}</p>}
                    {trend && (
                        <span className={cn('mt-1 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium', trendDirection === 'up' ? 'bg-emerald-100/80 text-emerald-700' : 'bg-rose-100/80 text-rose-700')}>
                            {trendDirection === 'up' ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                            {trend}
                        </span>
                    )}
                </div>
                {Icon && (
                    <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/90 shadow-sm ring-1 ring-neutral-200 transition-all duration-300 group-hover:rotate-6 group-hover:scale-110', iconText)}>
                        <Icon className="h-5 w-5" />
                    </div>
                )}
            </div>
        </div>
    );
};

const StatCard = (props) => {
    const { pathname } = useLocation();
    return pathname.startsWith('/admin') ? <FoodStatCard {...props} /> : <LegacyStatCard {...props} />;
};

export default StatCard;
