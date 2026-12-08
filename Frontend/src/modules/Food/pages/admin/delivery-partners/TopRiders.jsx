import TopRidersManager from "@/shared/components/TopRidersManager";
import { adminAPI } from "@food/api";

const api = { get: adminAPI.getTopRiders, saveSettings: adminAPI.saveTopRiderSettings, setRider: adminAPI.setTopRider };

export default function FoodTopRiders() {
  return <TopRidersManager api={api} />;
}
