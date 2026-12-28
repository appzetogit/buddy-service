import React, { useEffect, useState } from "react";
import BulkFileCheck from "@/shared/components/BulkFileCheck";
import ExcelFilePicker from "@/shared/components/ExcelFilePicker";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { adminAPI } from "@food/api";
import BulkImportButton, { useUploadProgress } from "@/shared/components/BulkImportButton";

// Mirrors the restaurant self-service bulk upload (Frontend/src/modules/Food/pages/restaurant/BulkUploadFoods.jsx),
// pointed at the admin endpoints. The excel's "Restaurant Name" column assigns each row to a restaurant.
export default function AdminBulkUploadFoods() {
  const navigate = useNavigate();
  const [excelFile, setExcelFile] = useState(null);
  const [imageFiles, setImageFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const progress = useUploadProgress();
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  const [restaurants, setRestaurants] = useState([]);
  const [restaurantId, setRestaurantId] = useState("");

  useEffect(() => {
    adminAPI
      .getRestaurants({ status: "approved" })
      .then((res) => {
        const list = res?.data?.data?.restaurants || res?.data?.data || [];
        setRestaurants(
          (Array.isArray(list) ? list : [])
            .map((r) => ({ id: String(r._id || r.id), label: `${r.restaurantName || r.name || "Restaurant"}${r.publicCode ? ` (${r.publicCode})` : ""}` }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        );
      })
      .catch(() => toast.error("Failed to load restaurants"));
  }, []);

  const downloadTemplate = async (existing = false) => {
    if (downloadingTemplate) return;
    if (existing && !restaurantId) {
      toast.error("Select a restaurant to download its existing items");
      return;
    }
    try {
      setDownloadingTemplate(existing ? 'existing' : 'template');
      const response = await (existing ? adminAPI.getFoodBulkExport(restaurantId) : adminAPI.getFoodBulkTemplate(restaurantId));
      const blob = new Blob([response.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${existing ? "current-" : ""}food-${restaurants.find((r) => r.id === restaurantId)?.label || "all-restaurants"}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error("Failed to download template");
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleBulkUpload = async (e) => {
    e.preventDefault();
    if (!excelFile) {
      toast.error("Please select the filled excel file first");
      return;
    }

    setIsUploading(true);
    progress.begin();
    setBulkResult(null);

    try {
      const data = new FormData();
      if (restaurantId) data.append("restaurantId", restaurantId);
      data.append("file", excelFile);
      imageFiles.forEach((file) => data.append("images", file));

      const res = await adminAPI.bulkUploadFoodsExcel(data, { onUploadProgress: progress.onUploadProgress, onJobProgress: progress.onJobProgress });
      progress.done();
      const result = res?.data?.data || {};
      setBulkResult(result);
      if ((result.created || []).length > 0) {
        toast.success(`${result.created.length} food item(s) created`);
      }
      if ((result.updated || []).length > 0) {
        toast.success(`${result.updated.length} food item(s) updated`);
      }
      if ((result.deleted || []).length > 0) {
        toast.success(`${result.deleted.length} item(s) deleted`);
      }
      if ((result.failed || []).length > 0) {
        toast.error(`${result.failed.length} row(s) failed — see details below`);
      }
    } catch (error) {
      progress.reset();
      toast.error(error.response?.data?.message || "Failed to upload and import food items");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-4 pb-20 px-3.5 md:px-4 pt-4">
      <div className="flex items-center justify-between pb-2 border-b border-gray-200">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900"
        >
          ← Back
        </button>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-3.5 sm:p-5 space-y-4">
        <div>
          <h3 className="text-base sm:text-lg font-semibold text-gray-900 tracking-tight">Bulk Food Upload</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Use one common excel for every restaurant: write each row's Restaurant ID in the first column. Or pick a restaurant below to get its own file.
          </p>
        </div>

        <form onSubmit={handleBulkUpload} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Restaurant (optional)</label>
            <select
              value={restaurantId}
              onChange={(e) => { setRestaurantId(e.target.value); setBulkResult(null); }}
              disabled={isUploading}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-xs bg-white"
            >
              <option value="">All restaurants (common file with Restaurant ID)</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </div>

          <ol className="text-xs text-gray-600 list-decimal list-inside space-y-1 bg-gray-50 rounded-xl p-3.5 border border-gray-200">
            <li>Download the template and fill one row per food item. With no restaurant selected, copy each row's Restaurant ID from the Restaurants sheet of the file.</li>
            <li>Pick Food Type from the dropdown, write the Category name (a restaurant's own file has a Category dropdown), and paste each picture's link in Image URL.</li>
            <li>Upload the filled excel. Items with the same name are updated.</li>
            <li>To change items already added (price etc.), download the existing items, edit and upload it back. Rows are matched by Item ID, so keep that column. To remove an item choose Delete in its Action cell; the file check shows it first.</li>
          </ol>

          <button
            type="button"
            onClick={() => downloadTemplate()}
            disabled={downloadingTemplate === 'template'}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-green-600 text-white rounded-lg text-xs font-semibold hover:bg-green-700 transition-all disabled:opacity-50"
          >
            {downloadingTemplate === 'template' ? "Downloading…" : "Download Excel Template"}
          </button>

          <button
            type="button"
            onClick={() => downloadTemplate(true)}
            disabled={downloadingTemplate === 'existing'}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-indigo-600 text-white rounded-lg text-xs font-semibold hover:bg-indigo-700 transition-all disabled:opacity-50"
          >
            {downloadingTemplate === 'existing' ? "Downloading…" : "Download Existing Items (to update)"}
          </button>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Excel File (.xlsx)</label>
            <ExcelFilePicker file={excelFile} onSelect={setExcelFile} disabled={isUploading} />
          </div>

          <BulkFileCheck file={excelFile} upload={adminAPI.bulkUploadFoodsExcel} field={restaurantId ? "restaurantId" : undefined} value={restaurantId} />

          {/* Folder upload hidden: images now come from the Image URL column in the excel.
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Images Folder ({imageFiles.length} selected)
            </label>
            <input
              type="file"
              accept="image/*"
              multiple
              webkitdirectory=""
              directory=""
              onChange={(e) => setImageFiles(Array.from(e.target.files || []))}
              className="text-xs w-full"
              disabled={isUploading}
            />
            <p className="text-[10px] text-gray-400 mt-1">
              Pick the whole folder that has every image the excel refers to — all images inside are picked up automatically.
            </p>
          </div>
          */}

          {bulkResult && (
            <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 text-xs">
              <div className="px-3 py-2 flex items-center justify-between bg-gray-50">
                <span className="font-medium text-gray-700">
                  {bulkResult.created?.length || 0} created, {bulkResult.updated?.length || 0} updated{bulkResult.deleted?.length ? `, ${bulkResult.deleted.length} deleted` : ""} of {bulkResult.totalRows || 0}
                </span>
              </div>
              {(bulkResult.updated || []).length > 0 && (
                <div className="px-3 py-2 bg-blue-50 text-blue-800">
                  <b>Note:</b> {bulkResult.updated.length} row(s) matched an existing item or a duplicate row in the Excel (same Name + Category) and updated it instead of creating a duplicate.
                </div>
              )}
              {(bulkResult.created || []).map((row) => (
                <div key={row.id} className="px-3 py-2 text-green-700">
                  Row {row.row}: {row.name}
                </div>
              ))}
              {(bulkResult.updated || []).map((row) => (
                <div key={`u-${row.row}`} className="px-3 py-2 text-blue-700">
                  Row {row.row}: {row.name} ({row.reason || "updated"})
                </div>
              ))}
              {(bulkResult.deleted || []).map((row) => (
                <div key={`d-${row.row}`} className="px-3 py-2 text-orange-700">
                  Row {row.row}: {row.name} (deleted)
                </div>
              ))}
              {(bulkResult.failed || []).map((row, i) => (
                <div key={i} className="px-3 py-2 text-red-600">
                  Row {row.row}: {row.name || "—"} — {row.reason}
                </div>
              ))}
            </div>
          )}

          <BulkImportButton
            progress={progress}
            disabled={isUploading || !excelFile}
            className="w-full px-3 py-2.5 bg-gray-900 text-white rounded-lg text-xs font-semibold hover:bg-gray-800 transition-all disabled:opacity-50"
          />
        </form>
      </div>
    </div>
  );
}
