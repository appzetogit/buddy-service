import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import apiClient from "@food/api/axios";
import BuddyBillingView from "@/shared/components/BuddyBillingView";
import GstCard from "@/shared/components/GstCard";
import MyCommission from "@food/components/commission/MyCommission";

export default function RestaurantBilling() {
  const [period, setPeriod] = useState("30d");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchBilling = useCallback(async (selectedPeriod) => {
    try {
      setLoading(true);
      const res = await apiClient.get("/food/restaurant/billing", {
        contextModule: "restaurant",
        params: { period: selectedPeriod },
      });
      setData(res?.data?.data || res?.data?.result || null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load Restaurant Billing");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBilling(period);
  }, [period, fetchBilling]);

  return (
    <>
    <BuddyBillingView
      title="Restaurant Billing & Settlement"
      data={data}
      loading={loading}
      period={period}
      onPeriodChange={setPeriod}
      backPath="/food/restaurant/hub-finance"
      supportPath="/food/restaurant/help-centre/support"
    />
    <GstCard url="/food/restaurant" module="restaurant" goods="food" />
    <MyCommission />
    </>
  );
}
