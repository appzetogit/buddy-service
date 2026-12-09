import DispatchWaitSettings from "@/shared/components/DispatchWaitSettings";
import { adminAPI } from "@food/api";

const api = { get: adminAPI.getDispatchWait, save: adminAPI.saveDispatchWait };

export default function FoodDriverSearchTime() {
  return <DispatchWaitSettings api={api} showFoodTime />;
}
