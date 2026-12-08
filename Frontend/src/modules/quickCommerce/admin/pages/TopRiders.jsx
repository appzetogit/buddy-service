import TopRidersManager from "@/shared/components/TopRidersManager";
import { adminApi } from "../services/adminApi";

const api = { get: adminApi.getTopRiders, saveSettings: adminApi.saveTopRiderSettings, setRider: adminApi.setTopRider };

export default function QuickTopRiders() {
  return <TopRidersManager api={api} />;
}
