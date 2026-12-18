import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import apiClient from "@/services/api/axios";
import BuddyBillingView from "@/shared/components/BuddyBillingView";

export default function RestaurantBilling() {
  const [period, setPeriod] = useState("30d");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchBilling = useCallback(async (selectedPeriod) => {
    try {
      setLoading(true);
      const res = await apiClient.get("/food/restaurant/billing", {
        params: { period: selectedPeriod },
      });
      setData(res?.data?.data || null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load Buddy Billing");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBilling(period);
  }, [period, fetchBilling]);

  return (
    <BuddyBillingView
      data={data}
      loading={loading}
      period={period}
      onPeriodChange={setPeriod}
      backPath="/restaurant/hub-finance"
      supportPath="/restaurant/help-centre/support"
    />
  );
}
