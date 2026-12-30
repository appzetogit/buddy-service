import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Target } from 'lucide-react';
import { deliveryAPI } from '@food/api';

const PERIOD_TITLE = { daily: "Today's target", weekly: "This week's target", once: 'Order target' };
const SERVICE_LABEL = { food: 'Food', quickCommerce: 'Marketplace', taxi: 'Taxi' };
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

/** Order-target bonuses: every running ladder with its steps. Renders nothing when there is no offer. */
export default function OrderTargetCard() {
  const [ladders, setLadders] = useState([]);

  useEffect(() => {
    let active = true;
    deliveryAPI
      .getActiveEarningAddons()
      .then((res) => {
        if (active) setLadders(res?.data?.data?.ladders || []);
      })
      .catch(() => {}); // the pocket works without it
    return () => {
      active = false;
    };
  }, []);

  return ladders.map((ladder) => {
    const goal = ladder.steps[ladder.steps.length - 1].targetOrders;
    return (
      <div key={ladder.key} className="bg-white rounded-3xl p-6 shadow-[0_4px_20px_rgba(0,0,0,0.03)] border border-gray-100">
        <div className="flex items-center justify-between">
          <div>
            <p className="flex items-center gap-2 text-sm font-bold text-gray-900">
              <Target className="w-4 h-4 text-green-600" /> {PERIOD_TITLE[ladder.period]}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              {ladder.currentOrders} delivered · {ladder.services.map((s) => SERVICE_LABEL[s]).join(', ')}
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold text-green-600">{rupees(ladder.earnedAmount)}</p>
            <p className="text-xs text-gray-500">of {rupees(ladder.maxAmount)}</p>
          </div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-green-600" style={{ width: `${Math.min(100, (ladder.currentOrders / goal) * 100)}%` }} />
        </div>
        <ul className="mt-4 space-y-2">
          {ladder.steps.map((step) => {
            const done = step.status !== 'in_progress';
            return (
              <li key={step.id} className="flex items-center justify-between text-sm">
                <span className={`flex items-center gap-2 ${done ? 'text-gray-900 font-semibold' : 'text-gray-600'}`}>
                  {done ? <CheckCircle2 className="w-4 h-4 text-green-600" /> : <Circle className="w-4 h-4 text-gray-300" />}
                  {step.targetOrders} orders
                </span>
                <span className="text-right text-gray-700">
                  {rupees(step.targetAmount)}
                  <span className="ml-2 text-xs text-gray-500">{done ? 'Added' : `${step.remainingOrders} more`}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  });
}
