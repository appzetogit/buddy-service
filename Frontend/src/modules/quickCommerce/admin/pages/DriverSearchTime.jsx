import DispatchWaitSettings from "@/shared/components/DispatchWaitSettings";
import { adminApi } from "../services/adminApi";

const api = { get: adminApi.getDispatchWait, save: adminApi.saveDispatchWait };

export default function QuickDriverSearchTime() {
  return <DispatchWaitSettings api={api} />;
}
