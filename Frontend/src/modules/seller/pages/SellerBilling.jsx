import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import axiosInstance from "@core/api/axios";
import BuddyBillingView from "@/shared/components/BuddyBillingView";
import GstCard from "@/shared/components/GstCard";

export default function SellerBilling() {
  const [period, setPeriod] = useState("30d");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchBilling = useCallback(async (selectedPeriod) => {
    try {
      setLoading(true);
      const res = await axiosInstance.get("/seller/billing", {
        params: { period: selectedPeriod },
      });
      setData(res?.data?.data || res?.data?.result || null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load Seller Billing");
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
      title="Seller Billing & Settlement"
      data={data}
      loading={loading}
      period={period}
      onPeriodChange={setPeriod}
      backPath="/seller/earnings"
      supportPath="/seller/support"
    />
    <GstCard url="/seller" module="seller" goods="products" />
    </>
  );
}
